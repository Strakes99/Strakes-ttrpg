// 1.12, paso 3b: la barra, las opciones de cada herramienta y dibujar rutas y zonas con «Terminar» y «Descartar». Con los
// métodos de verdad de `MapView`, como en `map-1-12-3a.test.ts`; la barra y las opciones, en un DOM de verdad.
import { dom } from "./jsdom-dom";
import { T } from "../src/i18n";
import { emptyMap, MapData } from "../src/map/mapData";
import { clearNotices, notices, setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");

type View = Record<string, unknown> & { mapData: MapData; undoStack: string[]; redoStack: string[]; mode: string; draftZone: { x: number; y: number }[]; opened: string[]; optionsEl: HTMLElement; toolbarEl: HTMLElement };
function view(editing = true) {
	const data = emptyMap("a.png", 100, 100, "km");
	const opened: string[] = [];
	const div = () => dom.window.document.body.appendChild(dom.window.document.createElement("div"));
	const settings = { travelPace: "normal", fogBrushMode: "reveal", fogBrushSize: 20, laserColor: "#ff0000" };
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
		autoAnchor: true,
		labels: { pins: false, routes: false, zones: false },
		draftZone: [],
		pendingBends: [],
		routeBefore: null,
		measurePoints: [],
		measureMessage: "",
		lastMeasure: null,
		pickTargetPin: null,
		activeRouteId: null,
		activeRouteIsNew: false,
		selectedRouteId: null,
		selectedZoneId: null,
		currentLayerId: null,
		panelOpen: true,
		map: { getZoom: () => 0, doubleClickZoom: { enable() {}, disable() {} }, dragging: { enable() {}, disable() {} } },
		plugin: { settings, saveSettings: () => Promise.resolve(), playerLabels: () => ({ pins: false, routes: false, zones: false }), playerContent: null, penColor: null, laserFor: () => ({ pointer: null, strokes: [] }), events: { trigger: () => {} } },
		optionsEl: div(),
		toolbarEl: div(),
		requestSave: () => {},
		renderAll: () => {},
		refresh: () => Promise.resolve(),
		opened,
		openRouteModal: () => opened.push("ruta"),
		openZoneModal: () => opened.push("zona"),
	}) as unknown as View;
	const call = (name: string, ...args: unknown[]) => (v[name] as (...a: unknown[]) => unknown).apply(v, args);
	const text = (el: HTMLElement, sel: string) => [...el.querySelectorAll(sel)].map((x) => x.textContent);
	const options = () => {
		call("renderOptions");
		return { hint: text(v.optionsEl, ".strakes-options-hint"), buttons: text(v.optionsEl, ".strakes-options-box > button"), box: v.optionsEl.childElementCount };
	};
	return { v, call, options, text };
}
const P = [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }];

// ---------- Zonas, como las rutas (Z10) ----------
for (const [how, act] of [["Esc", "escape"], ["Intro", "finishZone"]] as const) {
	const { v, call } = view();
	call("setMode", "zone");
	v.draftZone = [...P];
	call(act);
	t(`${how} con 3 vértices termina la zona, que ya está en el mapa, y abre su diálogo`, [v.mode, v.mapData.zones.length, v.draftZone.length, v.opened, v.undoStack.length], ["navigate", 1, 0, ["zona"], 1]);
}
{
	const { v, call } = view();
	call("setMode", "zone");
	v.draftZone = [...P];
	call("setMode", "route");
	t("Cambiar de herramienta también, y entra en la nueva", [v.mode, v.mapData.zones.length, v.opened], ["route", 1, ["zona"]]);
}
{
	const { v, call } = view();
	call("setMode", "zone");
	v.draftZone = P.slice(0, 2);
	clearNotices();
	call("escape");
	t("Con 2 vértices aún no es una zona: se descarta y lo dice", [v.mode, v.mapData.zones.length, v.opened, v.undoStack.length, [...notices()]], ["navigate", 0, [], 0, [T("mapView.aZoneNeedsAtLeast")]]);
}
{
	const { v, call } = view();
	call("setMode", "zone");
	v.draftZone = [...P];
	clearNotices();
	call("discardZone");
	const after = [v.mode, v.mapData.zones.length, v.opened.length, notices().length];
	call("undo");
	const back = v.mapData.zones.map((z) => z.points);
	call("undo");
	t("Descartar una zona: sin diálogo; Deshacer la trae cerrada, y otra vez la quita", [after, back, v.mapData.zones.length], [["navigate", 0, 0, 0], [P], 0]);
	call("setMode", "zone");
	v.draftZone = P.slice(0, 2);
	const steps = v.undoStack.length;
	call("discardZone");
	t("Con 2 vértices, sin rastro ni aviso", [v.mapData.zones.length, v.undoStack.length - steps, notices().length], [0, 0, 0]);
}

// ---------- Descartar una ruta ----------
{
	const { v, call } = view();
	call("setMode", "route");
	for (const p of P) call("addRoutePoint", p);
	call("discardRoute");
	const after = [v.mode, v.mapData.routes.length, v.mapData.nodes.length, v.opened.length];
	call("undo");
	t("Descartar una ruta nueva la quita con sus nodos; Deshacer la trae entera", [after, v.mapData.routes[0]?.nodeIds.length], [["navigate", 0, 0, 0], 3]);
}
{
	const { v, call } = view();
	call("setMode", "route");
	call("addRoutePoint", P[0]);
	call("discardRoute");
	t("Con un solo nodo, sin rastro en el historial", [v.mapData.routes.length, v.mapData.nodes.length, v.undoStack.length, v.redoStack.length], [0, 0, 0, 0]);
}
{
	const { v, call } = view();
	call("setMode", "route");
	call("addRoutePoint", P[0]);
	call("addRoutePoint", P[1]);
	call("finishRoute");
	const route = v.mapData.routes[0];
	const before = JSON.stringify(route);
	// Lo que hace «Extender desde el final».
	call("startRouteMode");
	Object.assign(v, { activeRouteId: route.id, activeRouteIsNew: false, extendAtStart: false, routeBefore: structuredClone(route) });
	call("addRoutePoint", P[2]);
	call("discardRoute");
	t("Al extender, quita solo lo añadido", [JSON.stringify(v.mapData.routes[0]) === before, v.mapData.nodes.length, v.mapData.routes.length], [true, 2, 1]);
	call("undo");
	t("Y se deshace", v.mapData.routes[0].nodeIds.length, 3);
	call("setMode", "route");
	call("addRoutePoint", P[0]);
	call("addRoutePoint", P[2]);
	t("Una ruta nueva no se acuerda de la que se extendió", v.routeBefore, null);
}

// ---------- Opciones ----------
{
	const { v, call, options } = view();
	t("Navegar, sin nada seleccionado: ninguna", options().box, 0);
	call("setMode", "route");
	const empty = options();
	const disabled = () => [...v.optionsEl.querySelectorAll("button")].map((b) => (b as HTMLButtonElement).disabled);
	t("Ruta: la ayuda y, al final, Terminar y Descartar (desactivado sin nada dibujado)", [empty.hint, empty.buttons, disabled()], [[T("mapView.routeKeys")], ["Terminar", "Descartar"], [false, true]]);
	call("addRoutePoint", P[0]);
	options();
	t("Con algo dibujado, activado", disabled(), [false, false]);
	call("finishRoute");
	v.mapData.layers.push({ id: "l", name: "Piso", visible: true });
	v.currentLayerId = "l";
	call("setMode", "pin");
	t("Marcador: dónde se crea", options().hint, ["Clic en el mapa para colocarlo", "Capa: Piso"]);
}
{
	const { v, call, options } = view(false);
	v.mapData.fog = { enabled: true, color: "#000", strokes: [] };
	v.mapData.scale = 0.5;
	call("setMode", "fog");
	t("Niebla: los dos botones del mapa entero, al final", options().buttons, ["Descubrir todo", "Cubrir todo"]);
	t("Niebla: en estrecho sobran «Tamaño» y, después, el deslizador y las unidades", [...v.optionsEl.querySelectorAll(".strakes-options-size, .strakes-options-extra")].map((x) => (x.tagName === "INPUT" ? (x as HTMLInputElement).type : x.textContent)), ["Tamaño", "range", "px", "(≈ 10 km)"]);
	([...v.optionsEl.querySelectorAll("button")].at(-2) as HTMLButtonElement).click();
	const revealed = v.mapData.fog?.strokes.length;
	([...v.optionsEl.querySelectorAll("button")].at(-1) as HTMLButtonElement).click();
	t("Descubrir todo y Cubrir todo", [revealed, v.mapData.fog?.strokes.length, v.undoStack.length], [1, 0, 2]);
	call("setMode", "pen");
	t("Lápiz y borrador: borrar todo, a la vista", [options().buttons, (call("setMode", "eraser"), options().buttons)], [["Borrar todos los dibujos"], ["Borrar todos los dibujos"]]);
}

// ---------- Barra ----------
{
	const { v, call, text } = view(false);
	call("renderToolbar");
	const count = () => v.toolbarEl.querySelectorAll("button").length;
	const viewing = count();
	v.editing = true;
	call("renderToolbar");
	t("Botones de la barra en Visualización y en Edición", [viewing, count()], [15, 17]);
	t("Sin niebla, el botón de ocultarla sale desactivado", v.toolbarEl.querySelectorAll("[aria-disabled=true]").length, 1);
}

// ---------- Lo que ves tú y lo que ven los jugadores ----------
{
	const { v, call, text } = view(false);
	const players = { pins: false, routes: false, zones: false };
	Object.assign(v, { file: { path: "m.smap" }, renderAll: () => call("renderToolbar") });
	Object.assign(v.plugin as object, { playerLabels: () => players, setPlayerLabels: (_: string, s: object) => (Object.assign(players, s), call("renderToolbar")) });
	Object.assign(v.mapData, { playerPins: true, playerRoutes: false, playerZones: false });
	call("renderToolbar");
	const button = (i: number) => v.toolbarEl.querySelectorAll<HTMLButtonElement>(".strakes-see > button")[i];
	const boxes = () => [...v.toolbarEl.querySelectorAll<HTMLInputElement>(".strakes-see-menu input")];
	const open = () => v.toolbarEl.querySelectorAll(".strakes-see-menu").length;
	const press = (el: Element) => el.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
	button(0).click();
	t("Tu cuadro: cada tipo con su nombre", [text(v.toolbarEl, ".strakes-see-title"), text(v.toolbarEl, ".strakes-see-check")], [["Lo que ves tú"], ["Marcadores", "con nombre", "Rutas", "con nombre", "Zonas", "con nombre"]]);
	boxes()[1].click();
	t("El nombre: no se guarda en el mapa, y el cuadro sigue abierto con el foco en su casilla", [v.labels, v.undoStack.length, open(), dom.window.document.activeElement === boxes()[1]], [{ pins: true, routes: false, zones: false }, 0, 1, true]);
	boxes()[0].click();
	t("El tipo: se guarda, y su nombre se desactiva sin perder lo elegido", [v.mapData.showPins, v.undoStack.length, boxes()[1].disabled, boxes()[1].checked], [false, 1, true, true]);
	press(boxes()[2]);
	t("Un clic dentro no lo cierra", open(), 1);
	const eraser = v.toolbarEl.querySelectorAll("button")[5];
	press(eraser);
	t("Un clic fuera lo cierra sin rehacer la barra, para que ese clic cuente", [open(), eraser.isConnected], [0, true]);
	button(1).click();
	t("El de los jugadores, con lo suyo y su aclaración", [boxes().map((b) => [b.checked, b.disabled]), text(v.toolbarEl, ".strakes-see-note")], [[[true, false], [false, false], [false, false], [false, true], [false, false], [false, true]], [T("mapView.theyOnlySeeWhatIs")]]);
	boxes()[1].click();
	boxes()[2].click();
	t("Cambia solo lo de los jugadores", [players.pins, v.mapData.playerRoutes, v.mapData.showRoutes], [true, true, true]);
	button(0).click();
	t("Solo uno abierto a la vez", text(v.toolbarEl, ".strakes-see-title"), ["Lo que ves tú"]);
	call("setMode", "measure");
	t("Elegir una herramienta lo cierra", [open(), v.mode], [0, "measure"]);
	button(0).click();
	call("escape");
	const mode = v.mode;
	call("escape");
	t("Esc cierra primero el cuadro y después deja la herramienta", [open(), mode, v.mode], [0, "measure", "navigate"]);
}

// ---------- Escala, en la barra ----------
{
	const { v, call, text } = view();
	call("setMode", "calibrate");
	const line = () => (call("renderOptions"), text(v.optionsEl, ".strakes-options-value"));
	const none = line();
	v.mapData.scale = 0.5;
	t("Escala: su valor, o que no hay", [none, line()], [["Sin escala"], ["100 px = 50 km"]]);
	const select = v.optionsEl.querySelector("select") as HTMLSelectElement;
	select.value = "m";
	select.dispatchEvent(new dom.window.Event("change"));
	t("Cambiar la unidad convierte la escala, sin dejar la herramienta", [v.mapData.unit, v.mapData.scale, v.mode, line()], ["m", 500, "calibrate", ["100 px = 50.000 m"]]);
	v.editing = false;
	call("setMode", "navigate");
	call("setMode", "calibrate");
	t("Solo en Edición", v.mode, "navigate");
}
