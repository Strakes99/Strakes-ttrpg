// 1.12, paso 3a: los modos Visualización y Edición de los mapas. Con los métodos de verdad de `MapView` sobre una vista sin
// dibujar, como en `map-1-11-5.test.ts`.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { Menu } from "obsidian";
import { T } from "../src/i18n";
import { emptyMap, MapData, MapPin, MapRoute, MapZone } from "../src/map/mapData";
import { setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");

type View = Record<string, unknown> & { mapData: MapData; undoStack: string[]; redoStack: string[]; mode: string; editing: boolean; opened: unknown[] };
function view(editing: boolean) {
	const data = emptyMap("a.png", 100, 100, "km");
	data.layers.push({ id: "l", name: "Piso", visible: true });
	data.nodes.push({ id: "n1", x: 1, y: 1 }, { id: "n2", x: 9, y: 9 });
	data.pins.push({ id: "p", name: "Portal", x: 1, y: 1, layerId: "l", portal: true, link: "[[Nota]]" } as unknown as MapPin);
	data.routes.push({ id: "r", name: "Ruta", layerId: null, color: "#fff", nodeIds: ["n1", "n2"], segments: [null], bends: [[]] } as unknown as MapRoute);
	const square = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }];
	data.zones.push({ id: "z", name: "Zona", points: square, layerId: null, color: "#fff", borderColor: "#fff" } as unknown as MapZone);
	const opened: unknown[] = [];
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
		pendingBends: [],
		measurePoints: [],
		pickTargetPin: null,
		activeRouteId: null,
		selectedRouteId: null,
		selectedZoneId: null,
		currentLayerId: null,
		map: { getZoom: () => 0, doubleClickZoom: { enable() {}, disable() {} }, dragging: { enable() {}, disable() {} } },
		requestSave: () => {},
		renderAll: () => {},
		refresh: () => Promise.resolve(),
		opened,
		openRouteModal: () => opened.push("ruta"),
		openZoneModal: () => opened.push("zona"),
		openPinModal: () => opened.push("marcador"),
		openPinLink: (x: { link?: string }) => x.link && opened.push(x.link),
	}) as unknown as View;
	const call = (name: string, ...args: unknown[]) => (v[name] as (...a: unknown[]) => unknown).apply(v, args);
	const menu = (name: string, ...args: unknown[]) => {
		(Menu as unknown as { last: unknown }).last = null;
		call(name, ...args);
		return (Menu as unknown as { last: { items: { title: string; click?: () => void }[] } | null }).last?.items ?? [];
	};
	return { v, call, menu, titles: (name: string, ...args: unknown[]) => menu(name, ...args).map((i) => i.title) };
}
const evt = {} as MouseEvent;
const TOOLS = ["navigate", "pin", "route", "zone", "measure", "fog", "laser", "pen", "eraser", "calibrate", "pick-target"];

// ---------- Herramientas ----------
for (const [editing, expected] of [
	[false, ["navigate", "measure", "fog", "laser", "pen", "eraser"]],
	[true, ["navigate", "pin", "route", "zone", "measure", "fog", "calibrate", "pick-target"]],
] as const)
	t(`Herramientas en ${editing ? "Edición" : "Visualización"}`, TOOLS.filter((m) => {
		const { v, call } = view(editing);
		call("setMode", m);
		return v.mode === m;
	}), expected);

// ---------- Cambiar de modo ----------
{
	const { v, call } = view(false);
	call("setMode", "pen");
	call("toggleEditing");
	t("De Visualización a Edición: se deja el lápiz", [v.editing, v.mode], [true, "navigate"]);
	call("setMode", "fog");
	call("toggleEditing");
	t("La niebla sigue en los dos", [v.editing, v.mode], [false, "fog"]);
}
{
	const { v, call } = view(true);
	v.selectedRouteId = "r";
	v.selectedZoneId = "z";
	call("toggleEditing");
	t("Al salir de Edición no queda nada seleccionado", [v.selectedRouteId, v.selectedZoneId], [null, null]);
}
{
	const { v, call } = view(true);
	call("setMode", "route");
	call("addRoutePoint", { x: 1, y: 1 });
	call("addRoutePoint", { x: 9, y: 9 });
	call("toggleEditing");
	t("Una ruta a medias se termina", [v.editing, v.mode, v.mapData.routes.length, v.opened], [false, "navigate", 2, ["ruta"]]);
}
{
	const { v, call } = view(true);
	call("setMode", "zone");
	v.draftZone = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }];
	call("toggleEditing");
	t("Una zona a medias, también", [v.editing, v.mode, v.opened], [false, "navigate", ["zona"]]);
}
{
	const { v, call } = view(false);
	(v as { mapData: unknown }).mapData = null;
	call("toggleEditing");
	t("Sin mapa (archivo dañado), nada", v.editing, false);
}

// ---------- Clics ----------
for (const editing of [false, true]) {
	const { v, call } = view(editing);
	const [pin] = v.mapData.pins;
	call("onPinClick", pin, evt);
	call("onPinClick", { ...pin, link: undefined }, evt);
	t(`Clic en un marcador, con nota y sin ella: ${editing ? "su diálogo" : "la nota o nada"}`, v.opened, editing ? ["marcador", "marcador"] : ["[[Nota]]"]);
}
for (const editing of [false, true]) {
	const { v, call } = view(editing);
	v.zonesAt = () => v.mapData.zones;
	const click = () => call("onZoneClick", { latlng: { lat: 1, lng: 1 }, originalEvent: evt });
	click();
	const plain = [v.selectedZoneId, v.opened.length];
	v.selectedZoneId = null;
	v.mapData.zones[0].link = "[[Nota]]";
	click();
	t(`Clic en una zona sin nota y con ella: ${editing ? "la selecciona" : "nada, o la nota"}`, [plain, [v.selectedZoneId, v.opened]], editing ? [["z", 0], ["z", []]] : [[null, 0], [null, ["[[Nota]]"]]]);
}

// ---------- Menús ----------
{
	const { v, titles } = view(false);
	const d = v.mapData;
	const show = T("mapView.showToPlayers");
	const note = [T("mapView.openNote"), T("mapView.sendNoteToPlayerScreen")];
	t("Visualización: menú de un marcador", titles("pinMenu", d.pins[0], evt), [T("mapView.usePortalStairs"), ...note, show]);
	t("Visualización: menús de ruta y zona", [titles("routeMenu", { ...d.routes[0], link: "[[Nota]]" }, evt, { x: 1, y: 1 }), titles("zoneMenu", d.zones[0], evt)], [[...note, show], [show]]);
	t("Visualización: menú de un nodo", titles("nodeMenu", d.nodes[0], evt), [T("mapView.measureFromHere")]);
	t("Visualización: menú de una capa", titles("layerMenu", "l", evt), ["Ocultar capa", "Mostrar solo esta capa", "Mostrar todas"]);
	t("Visualización: el fondo no abre menú", titles("onMapContextMenu", { latlng: { lat: 1, lng: 1 }, originalEvent: evt }), []);
}
{
	const { v, titles, menu } = view(true);
	const d = v.mapData;
	t("Edición: menú de un marcador", titles("pinMenu", d.pins[0], evt), ["usePortalStairs", "openNote", "sendNoteToPlayerScreen", "edit", "showToPlayers", "moveToLayer", "duplicate", "delete"].map((k) => T(`mapView.${k}` as "mapView.edit")));
	t("Edición: los demás, enteros", [titles("routeMenu", d.routes[0], evt, { x: 1, y: 1 }).length, titles("zoneMenu", d.zones[0], evt).length, titles("nodeMenu", d.nodes[0], evt).length, titles("onMapContextMenu", { latlng: { lat: 1, lng: 1 }, originalEvent: evt }).length], [10, 5, 3, 3]);
	t("Edición: menú de una capa", titles("layerMenu", "l", evt), ["Renombrar…", "Ocultar capa", "Mostrar solo esta capa", "Mostrar todas", "Eliminar capa"]);
	menu("layerMenu", "l", evt)[1].click?.();
	t("«Ocultar capa» la oculta, y el menú pasa a decir «Mostrar capa»", [d.layers[0].visible, titles("layerMenu", "l", evt)[1], v.undoStack.length], [false, "Mostrar capa", 1]);
}

// ---------- Deshacer y rehacer ----------
{
	const { v, call } = view(true);
	const change = (name: string) => {
		v.mapData.layers[0].name = name;
		call("persist");
	};
	const name = () => v.mapData.layers[0].name;
	change("A");
	change("B");
	call("undo");
	call("toggleEditing");
	call("undo");
	const back = name();
	call("redo");
	t("En Visualización no se deshace ni se rehace lo de Edición", [back, name(), call("canRedo")], ["A", "A", false]);
	call("toggleEditing");
	call("redo");
	t("De vuelta en Edición, sí", name(), "B");
	call("toggleEditing");
	v.mapData.showPins = !v.mapData.showPins;
	call("persist");
	const shown = v.mapData.showPins;
	call("undo");
	const undone = v.mapData.showPins !== shown;
	call("undo");
	const kept = name();
	call("redo");
	t("Lo hecho en Visualización se deshace y se rehace, y nada más", [undone, kept, v.mapData.showPins === shown], [true, "B", true]);
	// El diálogo que se abrió al terminar una ruta se acepta ya en Visualización.
	v.mapData.layers[0].name = "C";
	call("persistDialog");
	call("undo");
	t("Lo aceptado en un diálogo de edición tampoco se deshace en Visualización", name(), "C");
	call("toggleEditing");
	call("undo");
	t("En Edición, sí", name(), "B");
}
{
	// Con el historial lleno, el límite se desplaza con los pasos que se pierden.
	const { v, call } = view(true);
	for (let i = 0; i < 100; i++) {
		v.mapData.layers[0].name = `n${i}`;
		call("persist");
	}
	call("toggleEditing");
	v.mapData.layers[0].name = "último";
	call("persist");
	call("undo");
	call("undo");
	t("Con 100 pasos, en Visualización solo se deshace el suyo", v.mapData.layers[0].name, "n99");
}

// ---------- Ctrl+E ----------
t("Ctrl+E está registrado en la vista", /scope\.register\(\["Mod"\], "e"/.test(readFileSync("src/map/MapView.ts", "utf8")), true);
