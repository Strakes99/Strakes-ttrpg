import * as L from "leaflet";
import { notify } from "../ui/notify";
import { App, Component, Keymap, Menu, setIcon, setTooltip, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { resizeObserverFor } from "../ui/dom";
import { setIconDisabled } from "../ui/controls";
import { showMenu } from "../ui/menu";
import { loadImageSize } from "../ui/modals";
import { onMiddleClick, PinHoverParent } from "./hover";
import { inPlayerScreen, openWhere } from "../links/noteLinks";
import { linktextOf } from "./links";
import { isItemVisible, ItemType, MapData, MapPin, MapZone, nodeMap, normalizeMap, portalLinks, ROUTE_COLORS, routePath } from "./mapData";
import { LabelState } from "../types";
import { ensureZonePane, mapBounds, nodeMarker, pinIcon, portalArrowLayers, pinTooltipOptions, routeNameLabel, toLatLng, tooltipText, zoneNameLabel, zoneStyle } from "./render";
import { FogLayer } from "./fogLayer";
import { mapSettingsChanged } from "./mapSettings";
import { addZoomButtons } from "./zoomButtons";
import { pointInPolygon } from "./geometry";

/** Lo que Obsidian pasa a quien crea un embed (API interna `app.embedRegistry`). */
export interface EmbedContext {
	app: App;
	containerEl: HTMLElement;
	linktext: string;
	sourcePath: string;
}

const DEFAULT_HEIGHT = 400;

/**
 * Mapa incrustado en una nota con ![[mapa.smap]]: vista interactiva de solo lectura.
 *  - ![[mapa.smap|300]]      → alto 300 px
 *  - ![[mapa.smap|800x300]]  → ancho 800 px y alto 300 px
 *  - ![[mapa.smap#Pin]]      → centrado en el pin con ese nombre
 */
export class MapEmbed extends Component {
	private data: MapData | null = null;
	private map: L.Map | null = null;
	private wrapper: HTMLElement | null = null;
	private mapEl: HTMLElement | null = null;
	private imageOverlay: L.ImageOverlay | null = null;
	private loadedImage = "";
	/** El tamaño de la última imagen dibujada. */
	private loadedSize = "";
	private content: L.LayerGroup | null = null;
	/** Visibilidad de tipos y capas solo para este embed (no modifica el archivo). */
	private layerOverride = new Map<string, boolean>();
	private typeOverride: Partial<Record<ItemType, boolean>> = {};
	private fitted = false;
	/** Tamaño escrito en el enlace (|alto o |anchoxalto). null = se ajusta a la proporción del mapa. */
	private explicitSize: { width: number | null; height: number } | null = null;
	/** true mientras se ve el mapa completo encuadrado: al cambiar el tamaño, se re-encuadra. */
	private showingWhole = false;
	private fitting = false;
	/** Lo que hay que deshacer al quitar el mapa construido (observador de tamaño, rueda). */
	private domCleanup: (() => void)[] = [];
	private pinHover = new PinHoverParent(() => this.plugin.settings.pinPreviewTitle);
	/** Etiquetas de este mapa (no se guardan: al volver a dibujar la nota, apagadas). */
	private labels: LabelState = { pins: false, routes: false, zones: false };
	/** Flechas de los portales encendidas (botón de la barra). No se recuerdan. */
	private portalArrows = false;
	/** Niebla de guerra, semitransparente (vista del DM), y si está oculta (botón de la nube; no se recuerda). */
	private fogLayer: FogLayer | null = null;
	private fogHidden = false;
	/** Candado de este mapa (no se recuerda: al volver a dibujar la nota, abierto). */
	private locked = false;
	private toolbarEl: HTMLElement | null = null;
	/** Pone al día los botones + y − (y los quita con `false`). */
	private zoomButtons: ((shown?: boolean) => void) | null = null;

	constructor(
		private plugin: StrakesTTRPG,
		private ctx: EmbedContext,
		private file: TFile,
		private subpath: string,
	) {
		super();
	}

	private get app(): App {
		return this.ctx.app;
	}

	onload(): void {
		this.registerEvent(this.plugin.events.on("icons", () => this.render()));
		// Ajuste «Bloquear los mapas incrustados»: bloquea y quita (o devuelve) el candado.
		const changed = mapSettingsChanged(() => this.plugin.settings);
		this.registerEvent(
			this.plugin.events.on("settings", () => {
				if (!changed()) return;
				// También redibuja: la transparencia del relleno de las zonas es un ajuste.
				this.render();
				this.applyLock();
				if (this.wrapper) this.buildToolbar(this.wrapper);
			}),
		);
		// Si la imagen del mapa aparece después (se crea, se mueve o se renombra a esa ruta),
		// se carga en ese momento.
		const imageAppeared = (path: string) => {
			if (this.data && path === this.data.image && !this.imageOverlay) this.render();
		};
		this.registerEvent(this.app.vault.on("create", (f) => imageAppeared(f.path)));
		this.registerEvent(this.app.vault.on("rename", (f) => imageAppeared(f.path)));
		// Si se edita el mapa (en su vista de edición u otro sitio), el embed se refresca.
		this.registerEvent(
			this.app.vault.on("modify", (f) => {
				if (f === this.file) void this.loadFile();
			}),
		);
	}

	/** Cerrado: lo que se estaba leyendo ya no construye el mapa (1.12, punto 41). */
	private unloaded = false;

	onunload(): void {
		this.unloaded = true;
		this.teardown();
	}

	/** Quita el mapa construido: así, si el archivo vuelve a ser válido, buildDom lo crea de nuevo. */
	private teardown(): void {
		for (const fn of this.domCleanup.splice(0)) fn();
		this.map?.remove();
		this.map = null;
		this.wrapper = null;
		this.toolbarEl = null;
		this.mapEl = null;
		this.content = null;
		this.imageOverlay = null;
		this.loadedImage = "";
		this.loadedSize = "";
		this.fitted = false;
	}

	/** Obsidian lo llama tras crear el embed. */
	async loadFile(): Promise<void> {
		try {
			const text = await this.app.vault.cachedRead(this.file);
			if (this.unloaded) return;
			this.data = normalizeMap(JSON.parse(text), this.plugin.settings.displayUnit);
		} catch {
			if (this.unloaded) return;
			this.data = null;
			this.teardown();
			this.ctx.containerEl.empty();
			this.ctx.containerEl.createDiv({ cls: "strakes-warning", text: T("mapEmbed.couldntReadTheMap", { basename: this.file.basename }) });
			return;
		}
		this.buildDom();
		// La barra depende del archivo (p. ej. el botón de la niebla): se rehace al cambiar.
		if (this.wrapper) this.buildToolbar(this.wrapper);
		this.render();
	}

	// ---------- DOM y Leaflet ----------

	private buildDom(): void {
		if (this.wrapper && this.map) return;
		const host = this.ctx.containerEl;
		host.empty();
		host.addClass("strakes-map-embed-host");

		this.explicitSize = this.parseSize();
		const wrapper = host.createDiv("strakes-map-embed");
		if (this.explicitSize) {
			wrapper.setCssStyles({ height: `${this.explicitSize.height}px` });
			if (this.explicitSize.width) wrapper.setCssStyles({ width: `${this.explicitSize.width}px` });
		} else {
			wrapper.setCssStyles({ height: `${DEFAULT_HEIGHT}px` }); // provisional hasta medir el ancho disponible
		}
		this.wrapper = wrapper;

		// Que los clics dentro del mapa no muevan el cursor del editor (Live Preview)
		// ni abran el enlace del embed.
		for (const type of ["mousedown", "pointerdown", "click", "dblclick", "auxclick", "contextmenu", "touchstart"])
			wrapper.addEventListener(type, (e) => e.stopPropagation());

		this.mapEl = wrapper.createDiv("strakes-map-embed-canvas");
		this.buildToolbar(wrapper);

		const map = L.map(this.mapEl, {
			crs: L.CRS.Simple,
			minZoom: -6,
			maxZoom: 5,
			// Sin redondeo del zoom: el encuadre se ajusta exacto al recuadro, sin bordes.
			zoomSnap: 0,
			zoomDelta: 0.5,
			wheelPxPerZoomLevel: 100,
			attributionControl: false,
			boxZoom: false,
			// La rueda la gestionamos nosotros (ver captureWheel).
			scrollWheelZoom: false,
			// Los nuestros (`addZoomButtons`).
			zoomControl: false,
		});
		this.map = map;
		this.zoomButtons = addZoomButtons(map, () => (this.isLocked() ? T("mapEmbed.unlockToUse") : null));
		this.content = L.layerGroup().addTo(map);
		ensureZonePane(map);
		this.fogLayer = new FogLayer(map, 0.5);
		this.domCleanup.push(() => {
			this.fogLayer?.remove();
			this.fogLayer = null;
		});
		this.captureWheel(wrapper);
		this.applyLock();
		map.on("zoomstart movestart", () => {
			if (!this.fitting) this.showingWhole = false;
		});

		// El embed puede crearse con tamaño 0 (aún no visible) y el panel puede cambiar de ancho:
		// recalculamos el alto según la proporción y re-encuadramos si se veía el mapa completo.
		const ro = resizeObserverFor(this.mapEl, () => {
			this.applyAutoSize();
			if (!this.map || !this.mapEl?.clientWidth) return;
			this.map.invalidateSize();
			if (!this.fitted) this.initialView();
			else if (this.showingWhole) this.fitWhole(false);
		});
		ro.observe(host);
		ro.observe(this.mapEl);
		this.domCleanup.push(() => ro.disconnect());
	}

	/**
	 * Sin tamaño explícito, el recuadro toma la proporción de la imagen: todo el ancho
	 * disponible y el alto que corresponda. Si el mapa es muy alto (vertical), se limita
	 * al 70 % de la ventana y se estrecha, centrado, para conservar la proporción.
	 */
	private applyAutoSize(): void {
		const data = this.data;
		const wrapper = this.wrapper;
		if (this.explicitSize || !wrapper || !data?.width || !data.height) return;
		const avail = this.ctx.containerEl.clientWidth;
		if (!avail) return;
		const border = wrapper.offsetWidth - wrapper.clientWidth; // ambos bordes
		const ratio = data.height / data.width;
		const maxH = Math.max(200, wrapper.win.innerHeight * 0.7);
		let innerW = avail - border;
		let innerH = innerW * ratio;
		if (innerH > maxH) {
			innerH = maxH;
			innerW = innerH / ratio;
		}
		const w = Math.round(innerW + border);
		const h = `${Math.round(innerH + border)}px`;
		const width = w < avail - 1 ? `${w}px` : "";
		if (wrapper.style.height !== h) wrapper.setCssStyles({ height: h });
		if (wrapper.style.width !== width) wrapper.setCssStyles({ width });
	}

	private fitWhole(animate: boolean): void {
		const map = this.map;
		const data = this.data;
		if (!map || !data) return;
		this.fitting = true;
		if (animate) {
			map.flyToBounds(mapBounds(data), { duration: 0.5 });
			map.once("moveend", () => {
				this.fitting = false;
				this.showingWhole = true;
			});
		} else {
			map.fitBounds(mapBounds(data), { animate: false });
			this.fitting = false;
			this.showingWhole = true;
		}
	}

	/**
	 * Zoom con la rueda en cuanto el puntero está sobre el mapa, sin hacer clic.
	 * Dentro de una nota la rueda no siempre llega al mapa: Obsidian puede interceptarla,
	 * o Chromium la mantiene «enganchada» a la nota mientras se desplaza. Por eso
	 * escuchamos en la ventana en fase de captura (antes que nadie) y comprobamos
	 * qué hay realmente bajo el puntero.
	 */
	private captureWheel(wrapper: HTMLElement): void {
		const win = wrapper.win;
		let delta = 0;
		let timer = 0;
		let around: L.Point | null = null;

		const perform = () => {
			timer = 0;
			const map = this.map;
			if (!map || !delta || !around) return;
			// Misma curva de aceleración que usa Leaflet para la rueda, redondeada hacia arriba al
			// incremento del zoom de los ajustes: cada paso de la rueda da un incremento.
			const step = this.plugin.settings.mapZoomStep > 0 ? this.plugin.settings.mapZoomStep : 0.5;
			const d2 = delta / ((100 / step) * 4);
			const d3 = (4 * Math.log(2 / (1 + Math.exp(-Math.abs(d2))))) / Math.LN2;
			const d4 = Math.ceil(d3 / step) * step;
			const zoom = map.getZoom();
			const target = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom + (delta > 0 ? d4 : -d4)));
			delta = 0;
			if (target !== zoom) map.setZoomAround(around, target);
		};

		const onWheel = (e: WheelEvent) => {
			const map = this.map;
			// Bloqueado: la rueda desplaza la nota.
			if (!map || !wrapper.isConnected || this.isLocked()) return;
			const under = wrapper.doc.elementFromPoint(e.clientX, e.clientY);
			if (!under || !wrapper.contains(under)) return;
			if (under.closest(".strakes-map-embed-toolbar")) return;
			e.preventDefault();
			e.stopPropagation();
			delta += L.DomEvent.getWheelDelta(e);
			around = map.mouseEventToContainerPoint(e);
			if (timer) win.clearTimeout(timer);
			timer = win.setTimeout(perform, 40);
		};

		win.addEventListener("wheel", onWheel, { capture: true, passive: false });
		this.domCleanup.push(() => {
			win.removeEventListener("wheel", onWheel, { capture: true });
			if (timer) win.clearTimeout(timer);
		});
	}

	/** Bloqueado por su candado o por el ajuste «Bloquear los mapas incrustados». */
	private isLocked(): boolean {
		return this.locked || this.plugin.settings.lockAllEmbeds;
	}

	/**
	 * Bloqueado: la vista no se mueve (la rueda la gestiona captureWheel; los portales, goPortal). Los demás clics siguen
	 * funcionando. Con el ajuste de bloquear todos no hay candado que abrir: + y − no salen.
	 */
	private applyLock(): void {
		const map = this.map;
		if (!map) return;
		const on = !this.isLocked();
		for (const handler of [map.dragging, map.touchZoom, map.doubleClickZoom, map.keyboard]) {
			if (on) handler.enable();
			else handler.disable();
		}
		this.wrapper?.toggleClass("is-locked", !on);
		this.zoomButtons?.(!this.plugin.settings.lockAllEmbeds);
	}

	private buildToolbar(parent: HTMLElement): void {
		this.toolbarEl?.remove();
		const tb = parent.createDiv("strakes-map-embed-toolbar");
		this.toolbarEl = tb;
		const button = (icon: string, tip: string, onClick: (evt: MouseEvent) => void) => {
			const b = tb.createEl("button", { cls: "clickable-icon" });
			setIcon(b, icon);
			setTooltip(b, tip);
			b.onclick = (evt) => {
				evt.stopPropagation();
				onClick(evt);
			};
			return b;
		};
		button("layers", T("mapEmbed.layers"), (evt) => this.layersMenu(evt));
		// Etiquetas, todas a la vez; por tipo, en el menú de las capas. Resaltado si hay alguna encendida.
		const anyLabel = this.labels.pins || this.labels.routes || this.labels.zones;
		const tag = button("tag", anyLabel ? T("mapEmbed.hideLabels") : T("mapEmbed.labelsRightClickToChoose"), () => {
			const on = !anyLabel;
			this.setLabels({ pins: on, routes: on, zones: on });
		});
		tag.toggleClass("is-active", anyLabel);
		// Flechas de los portales: hacia dónde lleva cada uno. No se recuerdan.
		button(
			"signpost",
			this.portalArrows
				? T("mapEmbed.portalAndStairsArrowsShown")
				: T("mapEmbed.showWherePortalsAndStairs"),
			() => {
				this.portalArrows = !this.portalArrows;
				this.render();
				if (this.wrapper) this.buildToolbar(this.wrapper);
			},
		).toggleClass("is-active", this.portalArrows);
		// Ocultar la niebla (solo si el mapa la tiene activada): no la borra.
		if (this.data?.fog?.enabled)
			button(
				this.fogHidden ? "cloud-off" : "cloud",
				this.fogHidden ? T("mapEmbed.fogHiddenClickToShow") : T("mapEmbed.hideTheFog"),
				() => {
					this.fogHidden = !this.fogHidden;
					this.render();
					if (this.wrapper) this.buildToolbar(this.wrapper);
				},
			).toggleClass("is-active", this.fogHidden);
		// Encuadrar y el candado, que bloquea la vista. Con el ajuste de bloquear todos, no aparecen.
		if (!this.plugin.settings.lockAllEmbeds) {
			const fit = button("fullscreen", this.locked ? T("mapEmbed.unlockToUse") : T("mapView.fitTheWholeMap"), () => {
				if (!this.locked) this.fitWhole(true);
			});
			setIconDisabled(fit, this.locked);
			button(
				this.locked ? "lock" : "lock-open",
				this.locked
					? T("mapEmbed.lockedNoZoomOrDragging")
					: T("mapEmbed.lockZoomAndDragging"),
				() => {
					this.locked = !this.locked;
					this.applyLock();
					if (this.wrapper) this.buildToolbar(this.wrapper);
				},
			);
		}
		button("external-link", T("mapEmbed.openTheMapToEdit"), (evt) => {
			void this.app.workspace.getLeaf(Keymap.isModEvent(evt) ? "split" : "tab").openFile(this.file);
		});
	}

	/** Lee el tamaño de ![[mapa.smap|alto]] o ![[mapa.smap|anchoxalto]]. */
	private parseSize(): { width: number | null; height: number } | null {
		const host = this.ctx.containerEl;
		const attrW = parseInt(host.getAttribute("width") ?? "", 10);
		const attrH = parseInt(host.getAttribute("height") ?? "", 10);
		const alt = (host.getAttribute("alt") ?? "").trim();
		const m = alt.match(/^(\d+)\s*(?:x\s*(\d+))?$/i);
		if (m && m[2]) return { width: parseInt(m[1], 10), height: Math.max(120, parseInt(m[2], 10)) };
		if (m) return { width: null, height: Math.max(120, parseInt(m[1], 10)) };
		if (!isNaN(attrH)) return { width: isNaN(attrW) ? null : attrW, height: Math.max(120, attrH) };
		return null;
	}

	private isVisible(type: ItemType, layerId: string | null): boolean {
		if (!this.data) return false;
		return isItemVisible(this.data, type, layerId, { types: this.typeOverride, layers: this.layerOverride });
	}

	private setLabels(labels: LabelState): void {
		this.labels = labels;
		this.render();
		if (this.wrapper) this.buildToolbar(this.wrapper);
	}

	/** Los nombres por tipo, en el menú de las capas. */
	private addLabelItems(m: Menu): void {
		const item = (key: keyof LabelState, title: string, icon: string) =>
			m.addItem((i) =>
				i
					.setTitle(title)
					.setIcon(icon)
					.setChecked(this.labels[key])
					.onClick(() => this.setLabels({ ...this.labels, [key]: !this.labels[key] })),
			);
		item("pins", T("mapEmbed.markerNames"), "map-pin");
		item("routes", T("mapEmbed.routeNames"), "route");
		item("zones", T("mapEmbed.zoneNames"), "pentagon");
	}

	private layersMenu(evt: MouseEvent): void {
		const data = this.data;
		if (!data) return;
		const m = new Menu();
		const typeItem = (type: ItemType, label: string, icon: string) => {
			const on = this.typeOverride[type] ?? (type === "pins" ? data.showPins : type === "routes" ? data.showRoutes : data.showZones);
			m.addItem((i) =>
				i
					.setTitle(label)
					.setIcon(icon)
					.setChecked(on)
					.onClick(() => {
						this.typeOverride[type] = !on;
						this.render();
					}),
			);
		};
		typeItem("pins", T("mapEmbed.markers"), "map-pin");
		typeItem("routes", T("mapEmbed.routes"), "route");
		typeItem("zones", T("mapEmbed.zones"), "pentagon");
		m.addSeparator();
		this.addLabelItems(m);
		if (data.layers.length) m.addSeparator();
		for (const layer of data.layers) {
			const on = this.layerOverride.get(layer.id) ?? layer.visible;
			m.addItem((i) =>
				i
					.setTitle(layer.name)
					.setIcon("layers")
					.setChecked(on)
					.onClick(() => {
						this.layerOverride.set(layer.id, !on);
						this.render();
					}),
			);
		}
		showMenu(m, evt);
	}

	// ---------- Contenido ----------

	private render(): void {
		const data = this.data;
		const map = this.map;
		const content = this.content;
		if (!data || !map || !content) return;

		// Se reintenta mientras no haya imagen (como en el editor): si no existía o no se
		// conocía su tamaño, se carga en cuanto sea posible. Con otro tamaño, se encuadra de nuevo.
		const imageKey = `${data.image}|${data.width}x${data.height}`;
		if (imageKey !== this.loadedImage || !this.imageOverlay) {
			this.imageOverlay?.remove();
			this.imageOverlay = null;
			this.loadedImage = imageKey;
			const size = `${data.width}x${data.height}`;
			if (data.width && data.height && size !== this.loadedSize) {
				this.loadedSize = size;
				this.fitted = false;
			}
			const img = this.app.vault.getAbstractFileByPath(data.image);
			if (img instanceof TFile) {
				const src = this.app.vault.getResourcePath(img);
				if (data.width && data.height) {
					// La imagen va en el panel más bajo de Leaflet: por encima quedan zonas, rutas y marcadores.
					this.imageOverlay = L.imageOverlay(src, mapBounds(data), { interactive: false, pane: "tilePane" }).addTo(map);
					this.imageOverlay.bringToBack();
					map.setMaxBounds(mapBounds(data).pad(0.5));
				} else this.measureImage(data, src);
			}
		}

		content.clearLayers();
		this.fogLayer?.set(this.fogHidden ? undefined : data.fog, mapBounds(data), data.zones);
		// Zonas (vista del DM), por debajo de rutas y marcadores.
		for (const zone of data.zones) if (!zone.hidden && this.isVisible("zones", zone.layerId)) this.addZone(zone, content);
		const nodes = nodeMap(data);
		for (const route of data.routes) {
			if (route.hidden || !this.isVisible("routes", route.layerId)) continue;
			// La línea muestra su nombre al pasar el cursor (salvo con las etiquetas de ruta, que ya lo
			// muestran) y, con nota enlazada, clic para abrirla y Ctrl+cursor para la vista previa.
			const line = L.polyline(
				routePath(route, nodes).map((p) => toLatLng(p)),
				{ color: route.color || ROUTE_COLORS[0], weight: 4, opacity: 0.9, bubblingMouseEvents: false },
			);
			if (!this.labels.routes && route.name.trim()) line.bindTooltip(tooltipText(route.name), { sticky: true, className: "strakes-map-tooltip" });
			if (route.link) {
				const link = route.link;
				line.on("click", (e: L.LeafletMouseEvent) => this.openNote(link, e.originalEvent));
				onMiddleClick(line, (e) => this.openNote(link, e));
				line.on("mouseover", (e: L.LeafletMouseEvent) => this.previewNote(route, e.originalEvent));
			}
			content.addLayer(line);
			// Como en la pantalla de jugadores: el nombre de la ruta una vez, sin tramos.
			if (this.labels.routes) {
				const label = routeNameLabel(route, nodes);
				if (label) content.addLayer(label);
			}
			for (const id of route.nodeIds) {
				const n = nodes.get(id);
				if (n) content.addLayer(nodeMarker(n, route.color, { draggable: false, interactive: false }));
			}
		}
		const pinVisible = (pin: MapPin) => !pin.hidden && this.isVisible("pins", pin.layerId);
		for (const pin of data.pins) if (pinVisible(pin)) content.addLayer(this.pinMarker(pin));
		if (this.portalArrows) for (const l of portalArrowLayers(portalLinks(data.pins, pinVisible))) content.addLayer(l);

		// Primero el tamaño según la proporción, luego el encuadre.
		this.applyAutoSize();
		if (!this.fitted && this.mapEl?.clientWidth) {
			map.invalidateSize();
			this.initialView();
		}
	}

	/** Zona del incrustado: clic abre su nota; Ctrl+cursor, la vista previa; su nombre al pasar o en su centro. */
	private addZone(zone: MapZone, content: L.LayerGroup): void {
		const poly = L.polygon(
			zone.points.map((p) => toLatLng(p)),
			{ ...zoneStyle(zone, this.plugin.settings.zoneFillTransparency), bubblingMouseEvents: false },
		);
		if (this.labels.zones) {
			const label = zoneNameLabel(zone);
			if (label) content.addLayer(label);
		} else if (zone.name.trim()) poly.bindTooltip(tooltipText(zone.name), { sticky: true, className: "strakes-map-tooltip" });
		// Con zonas solapadas en el punto, un menú para elegir cuál abrir (como en el editor).
		const pick = (at: L.LatLng, evt: MouseEvent) => {
			const p = { x: at.lng, y: at.lat };
			const zones = (this.data?.zones ?? []).filter((z) => !z.hidden && this.isVisible("zones", z.layerId) && pointInPolygon(p, z.points)).reverse();
			const open = (z: MapZone) => {
				if (z.link) this.openNote(z.link, evt);
			};
			if (zones.length <= 1) return open(zones[0] ?? zone);
			const m = new Menu();
			for (const z of zones) m.addItem((i) => i.setTitle(z.name.trim() || T("mapEmbed.unnamedZone")).setIcon("pentagon").onClick(() => open(z)));
			showMenu(m, evt);
		};
		poly.on("click", (e: L.LeafletMouseEvent) => pick(e.latlng, e.originalEvent));
		onMiddleClick(poly, (e) => this.map && pick(this.map.mouseEventToLatLng(e), e));
		poly.on("mouseover", (e: L.LeafletMouseEvent) => this.previewNote(zone, e.originalEvent));
		content.addLayer(poly);
	}

	/**
	 * Abre la nota enlazada de un marcador, una zona o una ruta, como un `[[enlace]]` (1.11): si no existe, la crea; con
	 * Ctrl/Cmd o el botón central, en otra pestaña. En la pantalla de jugadores, nada.
	 */
	private openNote(link: string, evt: MouseEvent): void {
		if (!this.mapEl || inPlayerScreen(this.mapEl)) return;
		void this.app.workspace.openLinkText(linktextOf(link), this.file.path, openWhere(this.app, this.mapEl, evt));
	}

	/** La vista previa de Obsidian de esa nota. */
	private previewNote(x: { link?: string }, evt: MouseEvent, targetEl?: HTMLElement): void {
		if (this.mapEl && !inPlayerScreen(this.mapEl)) this.pinHover.show(this.app, x, evt, targetEl, this.file.path);
	}

	private pinMarker(pin: MapPin): L.Marker {
		const marker = L.marker(toLatLng(pin), { icon: pinIcon(pin), keyboard: false, riseOnHover: true });
		marker.bindTooltip(tooltipText(pin.name), pinTooltipOptions(pin, this.labels.pins));
		// Clic principal: abrir la nota enlazada; sin nota, usar el portal / escalera.
		marker.on("click", (e: L.LeafletMouseEvent) => {
			if (pin.link) this.openNote(pin.link, e.originalEvent);
			else if (pin.portal) this.goPortal(pin);
		});
		onMiddleClick(marker, (e) => pin.link && this.openNote(pin.link, e));
		// Clic derecho: si es portal / escalera, teletransporta directamente.
		marker.on("contextmenu", (e: L.LeafletMouseEvent) => {
			L.DomEvent.stop(e.originalEvent);
			if (pin.portal) this.goPortal(pin);
		});
		marker.on("mouseover", (e: L.LeafletMouseEvent) => this.previewNote(pin, e.originalEvent, marker.getElement()));
		return marker;
	}

	private goPortal(pin: MapPin): void {
		const data = this.data;
		const map = this.map;
		if (!data || !map) return;
		const target = pin.targetPinId ? data.pins.find((p) => p.id === pin.targetPinId) : null;
		const dest = target ?? pin.target;
		if (!dest) {
			notify(T("mapEmbed.thisPortalStairsHasNo"));
			return;
		}
		if (this.isLocked()) {
			notify(T(this.plugin.settings.lockAllEmbeds ? "mapEmbed.allLockedNoPortals" : "mapEmbed.lockedNoPortals"));
			return;
		}
		map.flyTo(toLatLng(dest), target ? map.getZoom() : pin.target!.zoom, { duration: 0.9 });
		// Pulso visual en el destino, como en el editor.
		const ring = L.circleMarker(toLatLng(dest), { radius: 30, className: "strakes-pulse", interactive: false }).addTo(map);
		window.setTimeout(() => ring.remove(), 2200);
	}

	private measuring = false;
	/**
	 * Mapa sin tamaño guardado (p. ej. editado a mano o aún no abierto en el editor): se mide
	 * la imagen aquí. El tamaño queda solo en memoria, porque el embed nunca escribe el archivo.
	 */
	private measureImage(data: MapData, src: string): void {
		if (this.measuring) return;
		this.measuring = true;
		loadImageSize(src)
			.then(({ width, height }) => {
				this.measuring = false;
				if (this.data !== data || !width || !height) return;
				data.width = width;
				data.height = height;
				this.render();
			})
			.catch(() => {
				this.measuring = false;
			});
	}

	/** Encuadre inicial: el pin indicado en #subpath o el mapa completo. */
	private initialView(): void {
		const data = this.data;
		const map = this.map;
		if (!data || !map || !data.width || !data.height) return;
		this.fitted = true;
		map.invalidateSize();
		const name = safeDecode(this.subpath.replace(/^#/, "")).trim();
		const wanted = name.toLowerCase();
		const pin = wanted ? data.pins.find((p) => p.name.trim().toLowerCase() === wanted) : undefined;
		if (pin) {
			map.fitBounds(mapBounds(data), { animate: false });
			map.setView(toLatLng(pin), Math.min(map.getZoom() + 2, map.getMaxZoom()), { animate: false });
		} else {
			if (wanted) notify(T("mapEmbed.mapTheresNoMarkerNamed", { basename: this.file.basename, wanted: name }));
			this.fitWhole(false);
		}
	}
}

/** decodeURIComponent sin lanzar con un «%» suelto (p. ej. ![[mapa.smap#50%]]): se usa el texto tal cual. */
function safeDecode(text: string): string {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
}
