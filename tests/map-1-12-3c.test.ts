// 1.12, paso 3c: el panel de los mapas (por capas y por tipo), qué se ve y por qué no, y mostrarlo con un clic.
import { dom } from "./jsdom-dom";
import { T } from "../src/i18n";
import { emptyMap, isPlayerVisible, MapData, MapPin } from "../src/map/mapData";
import { alsoRevealed, hiddenBy, moveLayer, setItemShown, showAround } from "../src/map/panelData";
import { Modal, Setting } from "obsidian";
import { clearNotices, notices, setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");

const pin = (id: string, name: string, layerId: string | null, more: Partial<MapPin> = {}): MapPin => ({ id, name, x: 1, y: 1, layerId, portal: false, color: "#ffffff", icon: "", ...more });
function sample(): MapData {
	const d = emptyMap("a.png", 100, 100, "km");
	d.layers = [{ id: "a", name: "Primer Piso", visible: true, players: true }, { id: "b", name: "Segundo Piso", visible: false }];
	d.pins = [pin("p10", "Sala 10", "a", { players: true }), pin("p2", "Sala 2", "a"), pin("q", "Trampa", "b", { players: true }), pin("r", "Cofre", "b", { players: true, hidden: true }), pin("s", "Suelto", null)];
	d.zones = [{ id: "z", name: "Capilla", points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }], layerId: "a", color: "#3f9a3f", borderColor: "#3f9a3f" }];
	d.playerPins = d.playerRoutes = d.playerZones = true;
	return d;
}
const by = (d: MapData, id: string) => d.pins.find((p) => p.id === id)!;

// ---------- Por qué no se ve ----------
{
	const d = sample();
	const why = (id: string, who: "dm" | "players") => {
		const w = hiddenBy(d, "pins", by(d, id), who);
		return w && [w.own, w.layer?.id ?? null, w.type];
	};
	t("Se ve; lo oculta su capa; él mismo y su capa", [why("p2", "dm"), why("q", "dm"), why("r", "dm")], [null, [false, "b", false], [true, "b", false]]);
	t("Jugadores, por separado", [why("p10", "players"), why("p2", "players"), why("q", "players")], [null, [true, null, false], [false, "b", false]]);
	d.showPins = false;
	t("Lo oculta su tipo, también sin capa", why("s", "dm"), [false, null, true]);
	t("Mostrar uno revelaría otro de su capa", alsoRevealed(d, "pins", by(d, "q")).map(([, x]) => x.name), ["Cofre"]);
	t("…y no cambia el mapa al contarlo", d.layers[1].players, undefined);
	d.playerPins = false;
	t("Encender el tipo revela también los de las otras capas", alsoRevealed(d, "pins", by(d, "q")).length, 2);
	const opened = showAround(d, "pins", "b", "players");
	setItemShown(by(d, "q"), "players", true);
	t("Mostrar enciende todo lo que faltaba", [opened.layer?.id, opened.type, isPlayerVisible(d, "pins", by(d, "q"))], ["b", true, true]);
}
{
	const d = sample();
	d.layers.push({ id: "c", name: "Sótano", visible: true });
	const order = () => d.layers.map((l) => l.id).join("");
	const moves = [moveLayer(d, "a", "b", false), order(), moveLayer(d, "a", "c", true), order(), moveLayer(d, "a", "b", false), order(), moveLayer(d, "a", "a", true)];
	t("Mover una capa delante o detrás de otra; a su mismo sitio, nada", moves, [false, "abc", true, "bca", true, "abc", false]);
}

// ---------- El panel ----------
type View = Record<string, unknown> & { mapData: MapData; undoStack: string[]; currentLayerId: string | null; selectedZoneId: string | null; panelEl: HTMLElement; stageEl: HTMLElement };
function view(data: MapData, editing = false) {
	const settings = { collapsedMapSections: [] as string[], mapPanelOpen: true, mapPanelView: "layers", travelPace: "normal" };
	let saved = 0;
	const flown: string[] = [];
	const spots: string[] = [];
	const menus: string[] = [];
	const div = () => dom.window.document.body.appendChild(dom.window.document.createElement("div"));
	const v = Object.assign(Object.create(MapView.prototype) as object, {
		mapData: data,
		lastSnapshot: JSON.stringify(data),
		brokenText: null,
		undoStack: [],
		redoStack: [],
		undoFloor: 0,
		redoFloor: 0,
		mode: "navigate",
		editing,
		draftZone: [],
		panelOpen: true,
		currentLayerId: null,
		selectedRouteId: null,
		selectedZoneId: null,
		map: { getZoom: () => 0, getSize: () => ({ x: 800, y: 600 }), doubleClickZoom: { enable() {}, disable() {} }, dragging: { enable() {}, disable() {} }, flyTo: () => flown.push("punto"), flyToBounds: () => flown.push("área") },
		plugin: { settings, saveSettings: () => (saved++, Promise.resolve()), events: { trigger: () => {} } },
		stageEl: div(),
		panelEl: div(),
		requestSave: () => {},
		renderOptions: () => {},
		refresh: () => (v.renderAll as () => void)(),
		pointOut: (type: string) => spots.push(type),
		pinMenu: (p: MapPin) => menus.push(p.id),
		layerMenu: (id: string) => menus.push(id),
	}) as unknown as View;
	(v.panelEl as unknown as { toggle: (on: boolean) => void }).toggle = () => {};
	const call = (name: string, ...args: unknown[]) => (v[name] as (...a: unknown[]) => unknown).apply(v, args);
	v.panel = call("createPanel", v.panelEl);
	v.renderAll = () => call("renderPanel");
	call("renderPanel");
	const all = (sel: string) => [...v.panelEl.querySelectorAll<HTMLElement>(sel)];
	const names = () => all(".strakes-panel-row > .strakes-panel-name").map((x) => x.textContent);
	const heads = () => all(".strakes-panel-head").map((h) => `${h.querySelector(".strakes-panel-name")?.textContent} ${h.querySelector(".strakes-panel-meta")?.textContent}`);
	const at = (key: string) => all("[data-focus]").find((x) => x.dataset.focus === key)!;
	const search = (text: string) => {
		const box = v.panelEl.querySelector<HTMLInputElement>("input")!;
		box.value = text;
		box.dispatchEvent(new dom.window.Event("input"));
	};
	const views = () => all(".strakes-panel-views button");
	return { v, call, all, names, heads, at, search, views, settings, flown, spots, menus, saved: () => saved };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

{
	const { names, heads, all, at, views, search, settings, menus } = view(sample());
	t("Por capas: cada capa con su número, y «Sin capa»", heads(), ["Primer Piso 3", "Segundo Piso 2", "Sin capa 1"]);
	t("Dentro, zonas, marcadores y rutas, y por nombre", names(), ["Capilla", "Sala 2", "Sala 10", "Cofre", "Trampa", "Suelto"]);
	t("Las filas de lo que no se ve, atenuadas", all(".strakes-panel-row.is-dimmed").length, 2);
	const eye = (k: string) => [at(k).classList.contains("is-off"), at(k).classList.contains("is-inherited")];
	t("Ojo normal, atenuado, y tachado y atenuado", [eye("pins:p2:dm"), eye("pins:q:dm"), eye("pins:r:dm")], [[false, false], [false, true], [true, true]]);
	t("Sin «Nueva capa» ni arrastrar en Visualización", [all(".strakes-panel-new").length, all("[draggable=true]").length], [0, 0]);
	at("pins:p2:more").click();
	at("layer:a:more").click();
	t("«⋯» abre el menú del elemento y el de la capa", menus, ["p2", "a"]);
	search("sala");
	t("Buscar: solo las capas con resultados, y cuántos", [heads(), names()], [["Primer Piso 2 de 3"], ["Sala 2", "Sala 10"]]);
	search("segundo");
	t("Buscar una capa la saca entera", [heads(), names()], [["Segundo Piso 2"], ["Cofre", "Trampa"]]);
	search("xyz");
	t("Sin resultados", all(".strakes-panel-empty").map((x) => x.textContent), ["Sin resultados."]);
	search("");
	at("layer:a:fold").click();
	t("Plegar se recuerda", [settings.collapsedMapSections, all(".strakes-panel-body.is-collapsed").length], [["layer:a"], 1]);
	search("sala");
	t("Buscando, sale desplegada", all(".strakes-panel-body.is-collapsed").length, 0);
	search("");
	views()[1].click();
	t("Por tipo, y se recuerda", [heads(), settings.mapPanelView], [["Marcadores 5", "Rutas 0", "Zonas 1"], "types"]);
	t("Vacío, en Visualización", all(".strakes-panel-empty").map((x) => x.textContent), ["Sin rutas. Pasa a Edición para añadirlas."]);
}
{
	const { heads, views, settings, all } = view(emptyMap("a.png", 100, 100, "km"), true);
	t("Sin capas, se abre en «Por tipo»", heads(), ["Marcadores 0", "Rutas 0", "Zonas 0"]);
	views()[0].click();
	t("Se puede pasar a «Por capas», sin cambiar lo recordado", [heads(), all(".strakes-panel-new").length, settings.mapPanelView], [[], 1, "layers"]);
}
{
	const { v, at } = view(sample(), true);
	at("layer:b:name").focus();
	at("layer:b:name").dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	t("Intro en una capa la activa y conserva el foco", [v.currentLayerId, (dom.window.document.activeElement as HTMLElement).dataset.focus], ["b", "layer:b:name"]);
	at("layer:b:name").click();
	t("Otro clic la deja", v.currentLayerId, null);
}
{
	const { v, at, flown, spots } = view(sample(), true);
	at("zones:z:name").click();
	t("Clic en una fila: va y, en Edición, selecciona", [flown, spots, v.selectedZoneId], [["área"], [], "z"]);
	at("pins:q:name").click();
	t("Uno oculto: va y lo señala, sin mostrarlo", [flown.length, spots, v.mapData.layers[1].visible], [2, ["pins"], false]);
}

// ---------- Arrastrar ----------
{
	const { v, at, all } = view(sample(), true);
	const fire = (el: Element, type: string) => el.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientY: 5 }));
	fire(at("pins:p2:name").closest(".strakes-panel-row")!, "dragstart");
	const groups = all(".strakes-panel-group");
	fire(groups[0], "dragover");
	const own = groups[0].classList.contains("is-drop-inside");
	fire(groups[1], "dragover");
	const other = groups[1].classList.contains("is-drop-inside");
	fire(groups[1], "drop");
	t("Soltar un elemento en otra capa lo pasa a ella", [own, other, by(v.mapData, "p2").layerId, v.undoStack.length], [false, true, "b", 1]);
	fire(at("layer:a:name").closest(".strakes-panel-head")!, "dragstart");
	fire(all(".strakes-panel-group")[1], "drop");
	t("Una capa cambia de sitio", v.mapData.layers.map((l) => l.id), ["b", "a"]);
}

// ---------- Un clic lo muestra ----------
void (async () => {
	{
		const { v, at, call } = view(sample());
		clearNotices();
		at("pins:r:dm").click();
		await tick();
		t("Tu vista: enciende el elemento y su capa, y lo dice", [hiddenBy(v.mapData, "pins", by(v.mapData, "r"), "dm"), [...notices()]], [null, ["También se muestra: capa «Segundo Piso»."]]);
		at("pins:r:dm").click();
		await tick();
		t("Otro clic oculta solo el elemento", [by(v.mapData, "r").hidden, v.mapData.layers[1].visible], [true, true]);
		call("undo");
		call("undo");
		t("Y se deshace entero", [by(v.mapData, "r").hidden, v.mapData.layers[1].visible], [true, false]);
	}
	{
		const { v, at } = view(sample());
		clearNotices();
		at("pins:p2:players").click();
		await tick();
		t("Jugadores: si no se revela nada más, sin preguntar ni avisar", [by(v.mapData, "p2").players, notices().length], [true, 0]);
	}
	{
		// El diálogo, lo justo: sus textos y sus botones.
		let said = "";
		let buttons: { text: string; run: () => void }[] = [];
		let modal: { onClose(): void } | null = null;
		const M = Modal.prototype as unknown as Record<string, unknown>;
		M.titleEl = { setText: (x: string) => (said = x) };
		const el = { createEl: (_: string, o?: { text?: string }) => (o?.text && (said += ` | ${o.text}`), el), createSpan: (o?: { text?: string }) => el.createEl("", o) } as { createEl(t: string, o?: { text?: string }): unknown; createSpan(o?: { text?: string }): unknown };
		M.contentEl = el;
		M.modalEl = { addClass: () => {} };
		M.open = function (this: { onClose(): void }) {
			modal = this;
		};
		M.close = () => modal?.onClose();
		(Setting.prototype as unknown as Record<string, unknown>).addButton = function (this: unknown, make: (b: unknown) => void) {
			const b = { text: "", run: () => {} };
			const api = { setButtonText: (x: string) => ((b.text = x), api), onClick: (f: () => void) => ((b.run = f), api), setCta: () => api };
			make(api);
			buttons.push(b);
			return this;
		};
		const { v, at } = view(sample());
		const shown = () => v.mapData.pins.filter((p) => isPlayerVisible(v.mapData, "pins", p)).map((p) => p.id);
		clearNotices();
		at("pins:q:players").click();
		await tick();
		t("Jugadores: si se revela algo más, pregunta antes", [said, buttons.map((b) => b.text), shown()], ["Mostrar a los jugadores | También se mostrará: capa «Segundo Piso». Los jugadores verán 1 elemento más: | Cofre", ["Mostrar", "Cancelar"], ["p10"]]);
		buttons[1].run();
		await tick();
		t("Cancelar no enseña nada", [shown(), v.undoStack.length], [["p10"], 0]);
		buttons = [];
		at("pins:q:players").click();
		await tick();
		buttons[0].run();
		await tick();
		t("Aceptar lo enseña, en un solo paso y sin otro aviso", [shown(), v.undoStack.length, notices().length], [["p10", "q", "r"], 1, 0]);
	}
	{
		const { v, call } = view(sample(), true);
		Object.assign(v, { currentLayerId: "b", openZoneModal: () => {}, mode: "zone", syncMapHandlers: () => {}, showSnap: () => {}, draftZone: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }] });
		call("finishZone");
		t("Crear una zona en una capa oculta la enciende", [v.mapData.zones.length, v.mapData.layers[1].visible], [2, true]);
	}
})();
