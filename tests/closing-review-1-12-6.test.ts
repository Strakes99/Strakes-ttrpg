// 1.12, paso 6: los arreglos de la revisión de cierre (docs/revision-1.12.md). Con los métodos de verdad de `MapView`, como
// en `map-1-12-3b.test.ts`.
import { dom } from "./jsdom-dom";
import { Modal, Setting } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { applyRenames, normalizeEncounter } from "../src/initiative/encounters";
import { InitiativeTracker } from "../src/initiative/tracker";
import { emptyMap, MapData } from "../src/map/mapData";
import { revealedBy } from "../src/map/panelData";
import { activeOptions, readSpell } from "../src/spells/data";
import { autoHigherLevel } from "../src/spells/layout";
import { afterPress } from "../src/ui/pressed";
import { fakePlugin, setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);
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

// require (no import): Leaflet lee el DOM al cargarse.
const { revealedLines } = require("../src/map/MapPanel") as typeof import("../src/map/MapPanel");
const doc = dom.window.document;
const tick = () => new Promise((r) => setTimeout(r, 5));

// ---------- M1: «Descartar» devuelve la ruta con los nodos que se eliminaron mientras tanto ----------
{
	const { v, call } = view();
	const d = v.mapData;
	const node = (id: string, x: number) => ({ id, x, y: 1 });
	d.nodes = [node("n1", 1), node("n2", 5), node("n3", 9)] as MapData["nodes"];
	d.routes = [{ id: "r", name: "Camino", nodeIds: ["n1", "n2", "n3"], layerId: null, color: "#ffffff" }] as unknown as MapData["routes"];
	v.lastSnapshot = JSON.stringify(d);
	v.activeRouteId = "r";
	v.mode = "route";
	call("rememberRoute", d.routes[0]);
	d.routes[0].nodeIds = ["n1", "n2"];
	d.nodes = d.nodes.filter((n) => n.id !== "n3");
	call("persist");
	call("discardRoute");
	t("Descartar: la ruta y todos sus nodos", [v.mapData.routes[0].nodeIds, v.mapData.nodes.map((n) => n.id).sort()], [["n1", "n2", "n3"], ["n1", "n2", "n3"]]);
}

// ---------- M2: preguntar solo si los jugadores fueran a ver algo ----------
{
	const layered = () => {
		const d = emptyMap("a.png", 100, 100, "km");
		d.layers = [{ id: "off", name: "Oculta", visible: true }, { id: "on", name: "A la vista", visible: true, players: true }];
		d.playerPins = true;
		const pin = (id: string, layerId: string, players: boolean) => ({ id, name: id, x: 1, y: 1, layerId, portal: false, color: "#ffffff", icon: "", players: players || undefined });
		d.pins = [pin("p", "off", true), pin("q", "off", false), pin("r", "on", true)] as MapData["pins"];
		return d;
	};
	const d = layered();
	const loose = (id: string) => (m: MapData) => void m.pins.filter((p) => p.layerId === id).forEach((p) => (p.layerId = null));
	t("Lo que verían: al sacarlo de una capa oculta, sí; de una a la vista, no", [revealedLines(revealedBy(d, loose("off"))), revealedBy(d, loose("on")), d.pins[0].layerId], [[{ icon: "map-pin", text: "p" }], [], "off"]);
	const { v, call } = view();
	v.mapData = layered();
	const asked: string[] = [];
	Object.assign(Modal.prototype, { titleEl: { setText: (x: string) => void asked.push(x) }, modalEl: { addClass() {} }, contentEl: { createEl: () => doc.createElement("div") }, open() {} });
	Object.assign(Setting.prototype, { addButton() { return this; } });
	call("moveToLayer", "pins", "r", null);
	call("moveToLayer", "pins", "q", "on");
	const quiet = [asked.length, v.mapData.pins[2].layerId, v.mapData.pins[1].layerId];
	call("moveToLayer", "pins", "p", "on");
	t("Mover de capa: sin nada nuevo a la vista, al momento; si no, pregunta y espera", [quiet, asked, v.mapData.pins[0].layerId], [[0, null, "on"], ["Mover a capa"], "off"]);
}

// ---------- M7: lo que se va a editar se ve ----------
{
	const { v, call } = view();
	const d = v.mapData;
	d.layers = [{ id: "a", name: "A", visible: false }];
	d.showZones = false;
	d.zones = [{ id: "z", name: "Z", points: [], layerId: "a", color: "#ffffff", borderColor: "#ffffff", hidden: true }];
	call("showForEditing", "zones", d.zones[0]);
	const undo = v.undoStack.length;
	call("showForEditing", "zones", d.zones[0]);
	t("Se enciende su capa, su tipo y ella; lo que ya se ve, sin otro paso de deshacer", [d.layers[0].visible, d.showZones, d.zones[0].hidden ?? false, undo, v.undoStack.length - undo], [true, true, false, 1, 0]);
}

// ---------- T2 y T4: el tracker ----------
{
	const tr = new InitiativeTracker(fakePlugin());
	const copy = tr.copyForCard(() => {});
	const c = tr.add({ name: "Orco", initiative: 10 } as never);
	const seen: unknown[] = [];
	tr.withHp = (x) => (seen.push(x.id), x);
	copy.withHp(c);
	t("La copia de la ficha cuenta los PG como el combate", seen, [c.id]);
}
{
	const p = fakePlugin();
	const tr = new InitiativeTracker(p);
	const [a, b] = [tr.add({ name: "Ana", initiative: 20, isPlayer: true } as never), tr.add({ name: "Orco", initiative: 5 } as never)];
	tr.next();
	tr.next();
	const round = () => (tr as unknown as { state: { round: number } }).state.round;
	const before = [tr.current?.id === b.id, round()];
	(tr as unknown as { skipsTurn: (c: { id: string }) => boolean }).skipsTurn = (c) => c.id === b.id;
	tr.removeDefeated();
	t("Quitar al último, derrotado y con el turno: pasa al primero y sube la ronda", [before, tr.combatants.map((c) => c.name), tr.current?.id === a.id, round()], [[true, 1], ["Ana"], true, 2]);
}

// ---------- T5: renombrados encadenados ----------
{
	const e = normalizeEncounter({ name: "E", combatants: [{ name: "Orco", statblock: "A.md" }], links: ["A.md", "B.md"] }, "E")!;
	applyRenames(e, [["A.md", "B2.md"], ["B2.md", "C.md"]]);
	t("A → B y B → C: el statblock y las notas llegan a C", [e.combatants[0].statblock, e.links], ["C.md", ["C.md", "B.md"]]);
}

// ---------- T3: redibujar sin perder el clic ----------
async function press(): Promise<void> {
	const { document, Event } = dom.window;
	const el = document.body.appendChild(document.createElement("div"));
	if (!("win" in el)) Object.defineProperty(el, "win", { value: dom.window });
	const free = afterPress(el);
	const done: string[] = [];
	free(() => done.push("suelto"));
	el.dispatchEvent(new Event("pointerdown"));
	free(() => done.push("uno"));
	free(() => done.push("dos"));
	const held = [...done];
	dom.window.dispatchEvent(new Event("pointerup"));
	const atUp = [...done];
	await tick();
	free(() => done.push("después"));
	t("Con el ratón pulsado, espera a después del clic, y una sola vez", [held, atUp, done], [["suelto"], ["suelto"], ["suelto", "dos", "después"]]);
}
void press();

// ---------- D3 a D5: daño y curación por nivel ----------
{
	const sp = (fm: Record<string, unknown>) => readSpell({ spell: "dnd5e-2024", level: 0, ...fm }, "X");
	const opt = (dice: string | undefined, from?: number, more: Record<string, unknown> = {}) => ({ parts: [{ dice, type: "fire", ...(from ? { per_level: `level ${from}` } : {}), ...more }] });
	t("A nivel 0 vale lo del 1", activeOptions([{ from: 1, x: 1 }, { from: 5, x: 5 }], 0).map((o) => o.x), [1]);
	t("Un nivel sin dados aún no se dice", autoHigherLevel(sp({ damage: [opt("1d8", 1), opt("1d10", 5), opt(undefined, 11)] })), autoHigherLevel(sp({ damage: [opt("1d8", 1), opt("1d10", 5)] })));
	t("Ni el que deja lo mismo", autoHigherLevel(sp({ damage: [opt("1d8", 1), opt("1d8", 5), opt("2d6", 11)] })), "El daño pasa a ser 2d6 en el nivel 11.");
	const heal = (type?: string) => ({ type });
	t("Si cambia lo que da la curación, ninguna frase", autoHigherLevel(sp({ healing: [opt("1d8", 1, heal()), opt("1d8", 5, heal("temp"))] })), "");
}
