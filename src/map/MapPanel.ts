import { setIcon, setTooltip } from "obsidian";
import { T } from "../i18n";
import { isLightColor } from "../links/conditionColors";
import { segmented, Segmented } from "../ui/controls";
import type { ItemType, MapData, MapLayer, MapPin, MapRoute } from "./mapData";
import { DEFAULT_PIN_COLOR, formatTotal, nodeMap, routeTotal } from "./mapData";
import { Container, hiddenBy, MapItem, moveLayer, sortedItems, Who } from "./panelData";
import { defaultPinIcon, renderPinIconInto } from "./render";
import { displayArea, zoneArea } from "./zones";

export type PanelView = "layers" | "types";

/** Lo que el panel pide al editor de mapas. */
export interface PanelHost {
	data(): MapData | null;
	isEditing(): boolean;
	currentLayer(): string | null;
	setCurrentLayer(id: string | null): void;
	isSelected(type: ItemType, item: MapItem): boolean;
	/** Guarda lo cambiado en el mapa y lo redibuja. */
	changed(): void;
	goTo(type: ItemType, item: MapItem): void;
	toggleItem(type: ItemType, id: string, who: Who): void;
	moveToLayer(type: ItemType, id: string, layerId: string | null): void;
	itemMenu(type: ItemType, item: MapItem, evt: MouseEvent): void;
	layerMenu(id: string, evt: MouseEvent): void;
	addLayer(): void;
	/** Lo que se recuerda entre sesiones, común a todos los mapas. */
	settings(): { collapsedMapSections: string[]; mapPanelView: PanelView };
	saveSettings(): void;
}

const TYPE_ICON: Record<ItemType, string> = { pins: "map-pin", routes: "route", zones: "pentagon" };
/** El orden dentro de una capa y el de los títulos de «Por tipo». */
const IN_LAYER: readonly ItemType[] = ["zones", "pins", "routes"];
const BY_TYPE: readonly ItemType[] = ["pins", "routes", "zones"];
/** Clave de plegado de «Sin capa»; la de una capa, `layerKey`; las de «Por tipo», el tipo. */
const LOOSE_KEY = "layer:";
export const layerKey = (id: string): string => `layer:${id}`;

export const typeName = (type: ItemType): string => (type === "pins" ? T("mapView.markers") : type === "routes" ? T("mapView.routes") : T("mapView.zones"));
const itemName = (item: MapItem): string => item.name.trim() || T("mapView.unnamed");

/** «capa «Primer Piso», Marcadores»: lo que oculta un elemento, o lo que se enciende al mostrarlo. */
export function containerText(around: Container, type: ItemType): string {
	const parts: string[] = [];
	if (around.layer) parts.push(T("mapView.layerQuoted", { name: around.layer.name }));
	if (around.type) parts.push(typeName(type));
	return parts.join(", ");
}

/** Los elementos que se revelan, para el aviso: uno por línea, por tipo (con su icono) y por nombre. */
export function revealedLines(revealed: [ItemType, MapItem][]): { icon: string; text: string }[] {
	return BY_TYPE.flatMap((type) =>
		revealed
			.filter(([t]) => t === type)
			.map(([, x]) => ({ icon: TYPE_ICON[type], text: itemName(x) }))
			.sort((a, b) => a.text.localeCompare(b.text, undefined, { numeric: true })),
	);
}

/** Lo que el panel no enseña: sitio y forma de los elementos (las distancias y las áreas de «Por tipo» van aparte) y la niebla. */
const NOT_SHOWN = new Set(["x", "y", "points", "nodes", "nodeIds", "nodeId", "bends", "segments", "times", "target", "targetPinId", "fog", "image"]);

/** El panel de los mapas (1.12, paso 3c): sobre el mapa, a la derecha, con sus elementos por capas o por tipo. */
export class MapPanel {
	private readonly views: Segmented<PanelView>;
	private readonly body: HTMLElement;
	private filter = "";
	/** Vista elegida en un mapa sin capas, que se abre en «Por tipo» sea cual sea la recordada. */
	private looseView: PanelView = "types";
	/** Lo último dibujado: su contenido (`contentKey`) y los objetos del mapa que usan sus botones. */
	private drawn: { key: string; objects: object[] } | null = null;
	private rows: { el: HTMLElement; type: ItemType; item: MapItem }[] = [];
	private drag: { type: ItemType; item: MapItem } | { layer: string } | null = null;

	constructor(
		private readonly el: HTMLElement,
		private readonly host: PanelHost,
	) {
		// El buscador y los botones quedan fuera de lo que se redibuja, para no perder el foco.
		const search = el.createEl("input", { type: "search", cls: "strakes-panel-filter", attr: { placeholder: T("mapView.search"), "aria-label": T("mapView.search") } });
		search.addEventListener("input", () => {
			this.filter = search.value;
			this.render();
		});
		this.views = segmented<PanelView>(
			el,
			[
				{ value: "layers", label: T("mapView.byLayer") },
				{ value: "types", label: T("mapView.byType") },
			],
			"layers",
			(v) => this.setView(v),
			"strakes-panel-views",
		);
		this.body = el.createDiv("strakes-panel-content");
	}

	/** Otro mapa: uno sin capas vuelve a empezar en «Por tipo». */
	reset(): void {
		this.looseView = "types";
	}

	setView(view: PanelView): void {
		const s = this.host.settings();
		if (!this.host.data()?.layers.length) this.looseView = view;
		else if (s.mapPanelView !== view) {
			s.mapPanelView = view;
			this.host.saveSettings();
		}
		this.render();
	}

	/** La próxima vez se rehace entero, aunque el mapa sea igual (otros iconos u otro idioma). */
	invalidate(): void {
		this.drawn = null;
	}

	/**
	 * Todo lo que se ve en el panel, salvo lo seleccionado. Cada cambio del mapa llama a `render`, y rehacer cientos de filas
	 * costaba más que el propio mapa (1.12, 3e): si esto no cambia, se dejan las que hay. Lo que no se conozca cuenta como visible.
	 */
	private contentKey(data: MapData, view: PanelView): string {
		const nodes = nodeMap(data);
		const meta = view === "types" ? [...data.routes.map((r) => formatTotal(routeTotal(data, r, nodes), data.unit)), ...data.zones.map((z) => this.areaText(data, z))] : [];
		const state = [view, this.host.isEditing(), this.filter, this.host.currentLayer(), this.host.settings().collapsedMapSections, meta];
		return JSON.stringify([state, data], (k: string, v: unknown) => (NOT_SHOWN.has(k) ? undefined : v));
	}

	private markSelected(): void {
		for (const { el, type, item } of this.rows) el.toggleClass("is-current", this.host.isSelected(type, item));
	}

	render(): void {
		const data = this.host.data();
		const view = data?.layers.length ? this.host.settings().mapPanelView : this.looseView;
		if (data) {
			const key = this.contentKey(data, view);
			// Sus botones actúan sobre estos objetos: con otros (deshacer, un cambio desde fuera), se rehace aunque se vea igual.
			const objects = [data, ...data.layers, ...data.pins, ...data.routes, ...data.zones];
			const last = this.drawn;
			if (last?.key === key && last.objects.length === objects.length && objects.every((x, i) => x === last.objects[i])) return this.markSelected();
			this.drawn = { key, objects };
		} else this.drawn = null;
		this.rows = [];
		// Al redibujar se conservan el desplazamiento y el foco (con el teclado, se sigue en el mismo botón).
		const scroll = this.body.scrollTop;
		const active = this.body.doc.activeElement;
		const focus = active && this.body.contains(active) ? (active as HTMLElement).dataset.focus : undefined;
		this.body.empty();
		if (!data) return;
		this.views.select(view);
		if (view === "layers") this.renderLayers(data);
		else this.renderTypes(data);
		this.markSelected();
		this.body.scrollTop = scroll;
		if (focus) Array.from(this.body.querySelectorAll<HTMLElement>("[data-focus]")).find((x) => x.dataset.focus === focus)?.focus({ preventScroll: true });
	}

	// ---------- Las dos vistas ----------

	private query(): string {
		return this.filter.trim().toLowerCase();
	}

	private matches(item: MapItem): boolean {
		return itemName(item).toLowerCase().includes(this.query());
	}

	private renderLayers(data: MapData): void {
		const editing = this.host.isEditing();
		const q = this.query();
		if (!data.layers.length && !q) this.note(this.body, editing ? T("mapView.noLayersCreateOneWith") : T("mapView.noLayers"));
		let shown = 0;
		for (const layer of [...data.layers, null]) {
			const all = IN_LAYER.flatMap((type) => sortedItems(data, type).filter((x) => (x.layerId ?? null) === (layer?.id ?? null)).map((item) => ({ type, item })));
			// Una capa que coincide por su nombre sale entera.
			const found = !q || layer?.name.toLowerCase().includes(q) ? all : all.filter(({ item }) => this.matches(item));
			// «Sin capa», solo si tiene algo.
			if ((!layer || q) && !found.length && !(layer && q && layer.name.toLowerCase().includes(q))) continue;
			shown++;
			const group = this.group(layer ? layerKey(layer.id) : LOOSE_KEY, found.length, all.length, (head) => this.layerHead(head, layer));
			if (editing) this.dropTarget(group.el, layer);
			if (!all.length) this.note(group.body, T("mapView.emptyLayer"));
			for (const { type, item } of found) this.row(group.body, data, type, item);
		}
		if (q && !shown) this.note(this.body, T("mapView.noResults"));
		if (editing) {
			const add = this.body.createEl("button", { cls: "clickable-icon strakes-panel-new", attr: { "data-focus": "new" } });
			setIcon(add.createSpan(), "plus");
			add.createSpan({ text: T("mapView.newLayer") });
			add.addEventListener("click", () => this.host.addLayer());
		}
	}

	private renderTypes(data: MapData): void {
		const q = this.query();
		const nodes = nodeMap(data);
		let shown = 0;
		for (const type of BY_TYPE) {
			const all = sortedItems(data, type);
			const found = q ? all.filter((x) => this.matches(x)) : all;
			if (q && !found.length) continue;
			shown++;
			const group = this.group(type, found.length, all.length, (head, fold) => {
				const name = head.createDiv({ cls: "strakes-panel-name", text: typeName(type) });
				name.addEventListener("click", fold);
			});
			if (!all.length) this.note(group.body, this.emptyText(type));
			for (const item of found) {
				const meta =
					type === "pins"
						? (data.layers.find((l) => l.id === item.layerId)?.name ?? "")
						: type === "routes"
							? formatTotal(routeTotal(data, item as MapRoute, nodes), data.unit)
							: this.areaText(data, item);
				this.row(group.body, data, type, item, meta);
			}
		}
		if (!shown) this.note(this.body, T("mapView.noResults"));
	}

	private areaText(data: MapData, item: MapItem): string {
		const zone = data.zones.find((z) => z.id === item.id);
		const area = zone && zoneArea(data, zone);
		return area ? displayArea(area.value, data.unit) : "";
	}

	private emptyText(type: ItemType): string {
		const editing = this.host.isEditing();
		if (type === "pins") return editing ? T("mapView.noMarkersPickTool") : T("mapView.noMarkers");
		if (type === "routes") return editing ? T("mapView.noRoutesPickTool") : T("mapView.noRoutes");
		return editing ? T("mapView.noZonesPickTool") : T("mapView.noZones");
	}

	private note(parent: HTMLElement, text: string): void {
		parent.createDiv({ cls: "strakes-panel-empty", text });
	}

	// ---------- Grupos ----------

	/** Un título que se pliega, con la flecha delante, lo suyo (`fill`) y su número. Buscando, todos salen desplegados. */
	private group(key: string, found: number, total: number, fill: (head: HTMLElement, fold: () => void) => void): { el: HTMLElement; body: HTMLElement } {
		const searching = this.query() !== "";
		const folded = this.host.settings().collapsedMapSections;
		const collapsed = !searching && folded.includes(key);
		const el = this.body.createDiv("strakes-panel-group");
		const head = el.createDiv("strakes-panel-head");
		const fold = () => {
			if (searching) return;
			const i = folded.indexOf(key);
			if (i >= 0) folded.splice(i, 1);
			else folded.push(key);
			this.host.saveSettings();
			this.render();
		};
		const arrow = this.button(head, collapsed ? "chevron-right" : "chevron-down", collapsed ? T("mapView.expand") : T("mapView.collapse"), `${key}:fold`, fold);
		arrow.addClass("strakes-panel-fold");
		arrow.setAttr("aria-expanded", String(!collapsed));
		(arrow as HTMLButtonElement).disabled = searching;
		const count = createSpan({ cls: "strakes-panel-meta", text: found === total ? String(total) : T("mapView.foundOf", { found, total }) });
		fill(head, fold);
		// Detrás del nombre y delante de «⋯».
		head.insertBefore(count, head.querySelector(".strakes-panel-more"));
		const body = el.createDiv("strakes-panel-body");
		body.toggleClass("is-collapsed", collapsed);
		return { el, body };
	}

	private layerHead(head: HTMLElement, layer: MapLayer | null): void {
		if (!layer) {
			head.createDiv({ cls: "strakes-panel-name is-loose", text: T("mapView.noLayer") });
			return;
		}
		const key = layerKey(layer.id);
		head.toggleClass("is-dimmed", !layer.visible);
		this.eye(head, "dm", layer.visible, false, layer.visible ? T("mapView.visibleInYourViewClick") : T("mapView.hiddenInYourViewClick"), `${key}:dm`, () => {
			layer.visible = !layer.visible;
			this.host.changed();
		});
		const players = layer.players === true;
		this.eye(head, "players", players, false, players ? T("mapView.visibleToPlayersClickTo") : T("mapView.hiddenFromPlayersClickTo"), `${key}:players`, () => {
			layer.players = players ? undefined : true;
			this.host.changed();
		});
		const current = layer.id === this.host.currentLayer();
		const name = this.pressable(head.createDiv("strakes-panel-name"), `${key}:name`, () => {
			this.host.setCurrentLayer(current ? null : layer.id);
			this.render();
		});
		name.createSpan({ text: layer.name });
		if (current) name.createSpan({ cls: "strakes-panel-current", text: `● ${T("mapView.activeLayer")}` });
		name.setAttr("aria-pressed", String(current));
		setTooltip(name, current ? T("mapView.stopUsingLayer") : T("mapView.clickToMakeItActive"));
		this.more(head, `${key}:more`, (evt) => this.host.layerMenu(layer.id, evt));
		if (!this.host.isEditing()) return;
		head.draggable = true;
		this.dragSource(head, layer.name, () => ({ layer: layer.id }));
	}

	// ---------- Elementos ----------

	private row(parent: HTMLElement, data: MapData, type: ItemType, item: MapItem, meta = ""): void {
		const key = `${type}:${item.id}`;
		const row = parent.createDiv("strakes-panel-row");
		this.rows.push({ el: row, type, item });
		row.toggleClass("is-dimmed", hiddenBy(data, type, item, "dm") !== null);
		for (const who of ["dm", "players"] as const) {
			const why = hiddenBy(data, type, item, who);
			this.eye(row, who, !why?.own, !!why && (why.layer !== null || why.type), this.eyeTip(type, who, why), `${key}:${who}`, () => this.host.toggleItem(type, item.id, who));
		}
		this.icon(row, type, item);
		const name = this.pressable(row.createDiv({ cls: "strakes-panel-name", text: itemName(item) }), `${key}:name`, () => this.host.goTo(type, item));
		setTooltip(name, itemName(item));
		if (meta) row.createDiv({ cls: "strakes-panel-meta", text: meta });
		this.more(row, `${key}:more`, (evt) => this.host.itemMenu(type, item, evt));
		row.addEventListener("click", () => this.host.goTo(type, item));
		// Atajo del «⋯».
		row.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			this.host.itemMenu(type, item, evt);
		});
		if (!this.host.isEditing()) return;
		row.draggable = true;
		this.dragSource(row, itemName(item), () => ({ type, item }));
	}

	/** Lo que hará el clic y, si lo oculta su capa o su tipo, cuál. */
	private eyeTip(type: ItemType, who: Who, why: ReturnType<typeof hiddenBy>): string {
		if (!why) return who === "dm" ? T("mapView.visibleInYourViewClick") : T("mapView.visibleToPlayersClickTo");
		const show = who === "dm" ? T("mapView.hiddenInYourViewClick") : T("mapView.hiddenFromPlayersClickTo");
		const what = containerText(why, type);
		if (!what) return show;
		return why.own ? T("mapView.hiddenItselfAndBy", { show, what }) : T("mapView.hiddenByWhat", { show, what });
	}

	/** Qué es, con su color; en un marcador, su propio icono. */
	private icon(row: HTMLElement, type: ItemType, item: MapItem): void {
		const color = item.color || DEFAULT_PIN_COLOR;
		const el = row.createSpan(`strakes-panel-icon is-${type}`);
		el.setCssProps({ "--strakes-item-color": color });
		el.toggleClass("is-light", isLightColor(color));
		if (type === "pins") {
			const pin = item as MapPin;
			renderPinIconInto(el, pin.icon ?? "", pin.iconColor, defaultPinIcon(pin));
		} else setIcon(el, TYPE_ICON[type]);
	}

	// ---------- Piezas ----------

	private button(parent: HTMLElement, icon: string, tip: string, focus: string, onClick: (evt: MouseEvent) => void): HTMLElement {
		const b = parent.createEl("button", { cls: "clickable-icon", attr: { "data-focus": focus } });
		setIcon(b, icon);
		setTooltip(b, tip);
		b.addEventListener("click", (evt) => {
			evt.stopPropagation();
			onClick(evt);
		});
		return b;
	}

	/** Ojo (tu vista) o pantalla (jugadores): tachado si está apagado; atenuado si lo oculta su capa o su tipo. */
	private eye(parent: HTMLElement, who: Who, on: boolean, inherited: boolean, tip: string, focus: string, onClick: () => void): void {
		const b = this.button(parent, who === "dm" ? (on ? "eye" : "eye-off") : on ? "monitor" : "monitor-off", tip, focus, onClick);
		b.addClass("strakes-vis-toggle");
		b.toggleClass("is-off", !on);
		b.toggleClass("is-inherited", inherited);
	}

	private more(parent: HTMLElement, focus: string, onClick: (evt: MouseEvent) => void): void {
		this.button(parent, "more-horizontal", T("mapView.moreOptions"), focus, onClick).addClass("strakes-panel-more");
	}

	/** Un nombre que se pulsa: también con Intro o Espacio. */
	private pressable(el: HTMLElement, focus: string, run: () => void): HTMLElement {
		el.setAttr("role", "button");
		el.setAttr("tabindex", "0");
		el.setAttr("data-focus", focus);
		el.addEventListener("click", (evt) => {
			evt.stopPropagation();
			run();
		});
		el.addEventListener("keydown", (evt) => {
			if (evt.key !== "Enter" && evt.key !== " ") return;
			evt.preventDefault();
			run();
		});
		return el;
	}

	// ---------- Arrastrar (Edición) ----------

	private dragSource(el: HTMLElement, text: string, what: () => NonNullable<MapPanel["drag"]>): void {
		el.addEventListener("dragstart", (evt) => {
			this.drag = what();
			evt.dataTransfer?.setData("text/plain", text);
			if (evt.dataTransfer) evt.dataTransfer.effectAllowed = "move";
		});
		el.addEventListener("dragend", () => (this.drag = null));
	}

	/** Soltar en una capa: un elemento pasa a ella; otra capa se pone delante o detrás. */
	private dropTarget(el: HTMLElement, layer: MapLayer | null): void {
		const marks = ["is-drop-before", "is-drop-after", "is-drop-inside"];
		const zone = (evt: DragEvent): string | null => {
			const d = this.drag;
			if (!d) return null;
			if ("item" in d) return (d.item.layerId ?? null) === (layer?.id ?? null) ? null : "is-drop-inside";
			if (!layer || d.layer === layer.id) return null;
			const r = el.getBoundingClientRect();
			return evt.clientY < r.top + r.height / 2 ? "is-drop-before" : "is-drop-after";
		};
		el.addEventListener("dragover", (evt) => {
			const z = zone(evt);
			el.removeClasses(marks);
			if (!z) return;
			evt.preventDefault();
			if (evt.dataTransfer) evt.dataTransfer.dropEffect = "move";
			el.addClass(z);
		});
		el.addEventListener("dragleave", (evt) => {
			if (!el.contains(evt.relatedTarget as Node | null)) el.removeClasses(marks);
		});
		el.addEventListener("drop", (evt) => {
			const z = zone(evt);
			const d = this.drag;
			const data = this.host.data();
			el.removeClasses(marks);
			this.drag = null;
			if (!z || !d || !data) return;
			evt.preventDefault();
			if ("item" in d) {
				this.host.moveToLayer(d.type, d.item.id, layer?.id ?? null);
				return;
			}
			if (!layer || !moveLayer(data, d.layer, layer.id, z === "is-drop-after")) return;
			this.host.changed();
		});
	}
}

