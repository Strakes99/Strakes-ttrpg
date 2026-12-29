// 1.11, paso 5b: los fallos comprobados de los mapas (3.1 a 3.6 de «Comprobación para la 1.11»). El historial y las
// herramientas se prueban con los métodos de verdad de `MapView` sobre una vista sin dibujar.
import { dom } from "./jsdom-dom";
import type { TextComponent } from "obsidian";
import { T } from "../src/i18n";
import { emptyMap, MapData, MapPin, parseDistanceInput } from "../src/map/mapData";
import { clearNotices, notices, setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");
const { fieldsOk, numberField } = require("../src/map/mapModals") as typeof import("../src/map/mapModals");

// ---------- 3.1: calibrar ----------
const read = (s: string) => {
	const r = parseDistanceInput(s);
	return r ? `${r.value}|${r.unit}` : null;
};
t("Calibrar: miles con los dos separadores o con espacio", ["1.234,5 km", "1,234.5 km", "1 234,5 km", "1.234.567 m", "12 000"].map(read), ["1234.5|km", "1234.5|km", "1234.5|km", "1234567|m", "12000|"]);
t("Calibrar: lo de siempre", ["10", "10 km", "3,5 días", "1.234 km", "5ft"].map(read), ["10|", "10|km", "3.5|días", "1.234|km", "5|ft"]);
t("Calibrar: lo que no se entiende entero, nada", ["1.23,5 km", "1,2,3 km", "1.234.5 km", "12.3456,7", "3 2 km", "km", ""].map(read), [null, null, null, null, null, null, null]);

// ---------- 3.2: distancias, áreas y escala ----------
{
	const el = dom.window.document.createElement("div");
	const input = el.appendChild(dom.window.document.createElement("input"));
	let change = (_v: string) => {};
	let value: number | null = 7;
	numberField({ inputEl: input, onChange: (f: (v: string) => void) => (change = f) } as unknown as TextComponent, (n) => n > 0, (n) => (value = n));
	const type = (v: string) => {
		clearNotices();
		change(v);
		return [value, input.classList.contains("is-invalid"), fieldsOk(el), notices().length];
	};
	t("Distancia no válida: en rojo, no cambia el valor y no se guarda", ["10 km", "-2"].map(type), [[7, true, false, 1], [7, true, false, 1]]);
	t("El aviso dice qué hacer", [...notices()], [T("mapModals.fixInvalid")]);
	t("Válida o vacía, como siempre", ["2,5", ""].map(type), [[2.5, false, true, 0], [null, false, true, 0]]);
}

// ---------- 3.3 a 3.6: historial y herramientas ----------
type View = Record<string, unknown> & { mapData: MapData; undoStack: string[]; redoStack: string[]; mode: string };
function view(data: MapData) {
	const zoom = { on: true };
	const v = Object.assign(Object.create(MapView.prototype) as object, {
		mapData: data,
		lastSnapshot: JSON.stringify(data),
		brokenText: null,
		undoStack: [],
		redoStack: [],
		mode: "navigate",
		editing: true,
		undoFloor: 0,
		redoFloor: 0,
		draftZone: [],
		pendingBends: [],
		measurePoints: [],
		pickTargetPin: null,
		activeRouteId: null,
		selectedRouteId: null,
		currentLayerId: null,
		map: { getZoom: () => 0, doubleClickZoom: { enable: () => (zoom.on = true), disable: () => (zoom.on = false) }, dragging: { enable() {}, disable() {} } },
		requestSave: () => {},
		renderAll: () => {},
		refresh: () => Promise.resolve(),
		openRouteModal: () => {},
	}) as unknown as View;
	const call = (name: string, ...args: unknown[]) => (v[name] as (...a: unknown[]) => unknown).apply(v, args);
	return { v, call, zoom };
}
{
	const data = emptyMap("a.png", 100, 100, "km");
	data.pins.push({ id: "p", name: "Portal", x: 1, y: 1, layerId: null, portal: true } as unknown as MapPin);
	const { v, call } = view(data);
	data.pins[0].color = "#fff";
	call("persist");
	v.pickTargetPin = data.pins[0];
	call("setMode", "pick-target");
	call("undo");
	clearNotices();
	call("setPortalTarget", { x: 5, y: 5 });
	t("Deshacer al elegir el destino de un portal: deja de elegir, sin decir que se guardó", [v.mode, v.pickTargetPin, notices().length], ["navigate", null, 0]);
}
{
	const { v, call } = view(emptyMap("a.png", 100, 100, "km"));
	const before = JSON.stringify(v.mapData);
	call("setMode", "route");
	call("addRoutePoint", { x: 1, y: 1 });
	const steps = v.undoStack.length;
	call("escape");
	t("Ruta de un nodo cancelada con Esc: sin pasos en el historial", [steps, v.undoStack.length, v.redoStack.length, JSON.stringify(v.mapData) === before], [1, 0, 0, true]);
	// Con otro cambio por medio, ese se queda.
	call("setMode", "route");
	call("addRoutePoint", { x: 1, y: 1 });
	v.mapData.showPins = !v.mapData.showPins;
	call("persist");
	call("escape");
	call("undo");
	t("Lo cambiado mientras tanto se deshace aparte, sin la ruta", [v.undoStack.length, JSON.stringify(v.mapData) === before], [0, true]);
	// Dos nodos: deshacer uno y cancelar tampoco la deja en «Rehacer».
	call("setMode", "route");
	call("addRoutePoint", { x: 1, y: 1 });
	call("addRoutePoint", { x: 9, y: 9 });
	call("undo");
	call("escape");
	t("Ni en Rehacer", [v.undoStack.length, v.redoStack.length, v.mapData.routes.length], [0, 0, 0]);
	call("setMode", "route");
	call("addRoutePoint", { x: 1, y: 1 });
	call("addRoutePoint", { x: 9, y: 9 });
	call("escape");
	t("Una ruta de dos nodos se queda", [v.undoStack.length, v.mapData.routes.length], [1, 1]);
	call("undo");
	const undone = [v.mapData.routes.length, v.mapData.nodes.length];
	call("redo");
	t("Al deshacerla y rehacerla, entera: nunca con un solo nodo", [undone, v.mapData.routes[0].nodeIds.length], [[0, 0], 2]);
	// Un tercer nodo: ese paso sí se deshace solo.
	call("undo");
	call("setMode", "route");
	for (const x of [1, 5, 9]) call("addRoutePoint", { x, y: x });
	call("escape");
	const sizes = [v.mapData.routes[0].nodeIds.length];
	call("undo");
	sizes.push(v.mapData.routes[0].nodeIds.length);
	call("undo");
	t("Los demás nodos, de uno en uno", [...sizes, v.mapData.routes.length], [3, 2, 0]);
}
{
	const { v, call } = view(emptyMap("a.png", 100, 100, "km"));
	v.mapData.showPins = !v.mapData.showPins;
	call("persist");
	call("undo");
	call("setMode", "zone");
	const draft = [{ x: 1, y: 1 }, { x: 2, y: 2 }];
	v.draftZone = [...draft];
	call("redo");
	t("Rehacer con una zona a medias: no hace nada", [v.draftZone, v.redoStack.length, call("canRedo")], [draft, 1, false]);
	v.draftZone = [];
	t("Sin vértices, vuelve", call("canRedo"), true);
}
{
	const { v, call, zoom } = view(emptyMap("a.png", 100, 100, "km"));
	call("setMode", "route");
	call("addRoutePoint", { x: 1, y: 1 });
	const during = zoom.on;
	call("undo");
	t("Deshacer el primer nodo devuelve el zoom con doble clic", [during, v.mode, zoom.on], [false, "navigate", true]);
	t("Y descarta la ruta, como una zona: Rehacer no la trae", [v.redoStack.length, call("canRedo"), v.mapData.routes.length], [0, false, 0]);
}
