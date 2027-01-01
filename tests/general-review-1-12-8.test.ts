// 1.12, revisión general: lo que se ve de los mapas y del tracker. Dejar un mapa a medio dibujar, una sola cosa seleccionada, el
// teclado en las barras y en la rejilla de condiciones, la nota de un diálogo con Intro y los datos de una condición.
import { dom } from "./jsdom-dom";
import { Component, MarkdownRenderer, Setting } from "obsidian";
import { fogCovers } from "../src/map/fogData";
import { emptyMap, MapData } from "../src/map/mapData";
import { closeConditionCard, refreshConditionCard, renderConditionChips } from "../src/initiative/conditionUi";
import { renderEncounterLinks } from "../src/initiative/encounterLinks";
import { applyRenames } from "../src/initiative/encounters";
import { InitiativeTracker } from "../src/initiative/tracker";
import { DEFAULT_SETTINGS } from "../src/types";
import { showGridMenu } from "../src/ui/gridMenu";
import { holdButton } from "../src/ui/typing";
import { fakePlugin, setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
const proto = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
proto.setCssStyles ??= function (this: HTMLElement, s: object) { Object.assign(this.style, s); };
proto.addClass = function (this: HTMLElement, ...c: string[]) { this.classList.add(...c); };
proto.getAttr ??= function (this: HTMLElement, k: string) { return this.getAttribute(k); };
Object.assign(Component.prototype, { load() {}, unload() {} });
(MarkdownRenderer as unknown as { render: unknown }).render = async () => {};
Object.assign(globalThis, { Event: dom.window.Event, NodeFilter: dom.window.NodeFilter, createFragment: () => dom.window.document.createDocumentFragment() });
const fragment = dom.window.DocumentFragment.prototype as unknown as Record<string, unknown>;
for (const k of ["createDiv", "createEl", "createSpan"]) fragment[k] = proto[k];
const doc = dom.window.document;
for (const [k, v] of [["doc", doc], ["win", dom.window]] as const) if (!(k in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, k, { get: () => v });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");
const { ZoneModal, MapPropsModal, mapProps } = require("../src/map/mapModals") as typeof import("../src/map/mapModals");

const key = (el: EventTarget, k: string) => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
const later = () => new Promise((r) => setTimeout(r, 5));
const P = [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }];

type View = Record<string, unknown> & { mapData: MapData; mode: string; selectedRouteId: string | null; selectedZoneId: string | null; opened: string[]; sent: string[] };
function view(data = emptyMap("a.png", 100, 100, "km")) {
	const opened: string[] = [];
	const sent: string[] = [];
	const laser = { pointer: null as object | null, strokes: [] };
	const v = Object.assign(Object.create(MapView.prototype) as object, {
		file: { path: "M.smap" },
		mapData: data,
		lastSnapshot: JSON.stringify(data),
		brokenText: null,
		undoStack: [], redoStack: [], undoFloor: 0, redoFloor: 0,
		mode: "navigate", editing: true, autoAnchor: true,
		draftZone: [], pendingBends: [], routeBefore: null, measurePoints: [], measureMessage: "", lastMeasure: null,
		pickTargetPin: null, activeRouteId: null, activeRouteIsNew: false, selectedRouteId: null, selectedZoneId: null, currentLayerId: null,
		map: { getZoom: () => 0, doubleClickZoom: { enable() {}, disable() {} }, dragging: { enable() {}, disable() {} } },
		plugin: { settings: {}, laserFor: () => laser, events: { trigger: (k: string, p: string) => sent.push(`${k} ${p}`) } },
		requestSave: () => {}, renderAll: () => {}, refresh: () => Promise.resolve(), closeSee: () => {}, showBrush: () => {},
		openRouteModal: () => opened.push("ruta"), openZoneModal: () => opened.push("zona"),
		opened, sent, laser,
	}) as unknown as View;
	const call = (name: string, ...args: unknown[]) => (v[name] as (...a: unknown[]) => unknown).apply(v, args);
	return { v, call, laser };
}

void (async () => {
	// ---------- Mapas: dejarlo a medias ----------
	{
		const { v, call, laser } = view();
		call("setMode", "route");
		call("addRoutePoint", P[0]);
		laser.pointer = P[0];
		await call("onUnloadFile", v.file);
		t("Cerrar con un solo nodo: la ruta no se guarda", [v.mapData.routes.length, v.mapData.nodes.length, v.mode], [0, 0, "navigate"]);
		t("El punto del láser se quita del mapa que se deja", [laser.pointer, v.sent.includes("map-laser M.smap")], [null, true]);
	}
	{
		const { v, call } = view();
		call("setMode", "route");
		call("addRoutePoint", P[0]);
		call("addRoutePoint", P[1]);
		await call("onUnloadFile", v.file);
		t("Con dos nodos, sí", v.mapData.routes.length, 1);
	}
	for (const [n, want] of [[3, 1], [2, 0]] as const) {
		const { v, call } = view();
		call("setMode", "zone");
		v.draftZone = P.slice(0, n);
		await call("onUnloadFile", v.file);
		t(`Una zona con ${n} vértices, ${want ? "terminada y sin diálogo" : "fuera"}`, [v.mapData.zones.length, v.opened], [want, []]);
	}

	// ---------- Mapas: selección, niebla y nombres ----------
	{
		const { v, call } = view();
		call("select", "routes", "r");
		call("select", "zones", "z");
		t("Seleccionar una zona deja la ruta", [v.selectedRouteId, v.selectedZoneId], [null, "z"]);
		call("select", "zones", null);
		t("Y se puede dejar sin nada", [v.selectedRouteId, v.selectedZoneId], [null, null]);
	}
	{
		const { v, call } = view();
		v.mapData.fog = { enabled: true, color: "#000", strokes: [] };
		call("persist");
		v.mode = "fog";
		call("undo");
		t("Deshacer que se encendió la niebla deja su pincel", [v.mapData.fog?.enabled ?? false, v.mode], [false, "navigate"]);
		let cleared = 0;
		v.overlay = { clearLayers: () => cleared++ };
		v.mode = "calibrate";
		v.calibrateFrom = P[0];
		call("setMode", "measure");
		t("De calibrar a medir, el punto de calibrar se quita", [cleared > 0, v.calibrateFrom], [true, null]);
		v.calibrateFrom = P[0];
		v.undoStack = [v.lastSnapshot as string];
		call("undo");
		t("Al deshacer, también", v.calibrateFrom, null);
		t("Un marcador sin nombre, en los avisos", [call("pinName", { name: " " }), call("pinName", { name: "Torre" })], ["(sin nombre)", "Torre"]);
	}
	{
		const stroke = (mode: "reveal" | "cover", x: number) => ({ mode, width: 4, points: [{ x, y: 0 }] });
		const fog = { enabled: true, color: "#000", strokes: [stroke("reveal", 0), stroke("cover", 0), stroke("reveal", 1), stroke("cover", 50)] };
		t("Niebla: cuenta el último trazo que pasa", [fogCovers(fog, { x: 0, y: 0 }), fogCovers(fog, { x: 50, y: 0 }), fogCovers(fog, { x: 20, y: 0 })], [false, true, true]);
		t("Niebla: y una zona protegida, antes que todo", fogCovers(fog, { x: 0, y: 0 }, [{ points: [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 0, y: 5 }], fog: true } as never]), true);
	}

	// ---------- Mapas: el diálogo de propiedades ----------
	{
		const data = { ...emptyMap("a.png", 100, 100, "km"), scale: 2 };
		t("Las propiedades, como las enseña el diálogo", mapProps(data), { image: "a.png", unit: "km", scale: 2, fogEnabled: false, fogColor: mapProps(data).fogColor });

		const opened: { props: ReturnType<typeof mapProps>; onSave(p: object): void }[] = [];
		(MapPropsModal.prototype as unknown as { open(): void }).open = function (this: never) { opened.push(this); };
		const { v, call } = view(data);
		call("openProps");
		// Con el diálogo abierto, el archivo cambia desde fuera: otra imagen y otra escala.
		v.mapData = { ...structuredClone(data), image: "b.png", scale: 5 };
		opened[0].onSave({ ...opened[0].props, fogColor: "#123456" });
		t("Guardar las propiedades cambia solo lo que se tocó", [v.mapData.image, v.mapData.scale, v.mapData.fog?.color, v.mapData.fog?.enabled], ["b.png", 5, "#123456", false]);
		call("openProps");
		opened[1].onSave({ ...opened[1].props, unit: "m", scale: 5000 });
		t("Otra unidad convierte la escala que hay", [v.mapData.unit, Math.round(v.mapData.scale!)], ["m", 5000]);
		call("openProps");
		opened[2].onSave({ ...opened[2].props, unit: "km", scale: 7, scaleTyped: true });
		t("Y una escrita a mano va en la unidad nueva", [v.mapData.unit, v.mapData.scale], ["km", 7]);
		v.app = {};
		v.mapData = null as never;
		opened[2].onSave({ ...opened[2].props });
		t("Con el archivo dañado, se avisa y no falla", v.mapData, null);
	}

	// ---------- Mapas: la nota de un diálogo, con Intro ----------
	{
		type Row = Record<string, unknown>;
		const fields: HTMLInputElement[] = [];
		const selects: { options: [string, string][]; value: string }[] = [];
		const chain: Row = new Proxy({} as Row, { get: (_, k) => (k === "controlEl" || k === "descEl" ? doc.createElement("div") : () => chain) });
		const text = () => {
			const inputEl = doc.createElement("input");
			fields.push(inputEl);
			const api = { inputEl, setValue: (s: string) => ((inputEl.value = s), api), getValue: () => inputEl.value, setPlaceholder: () => api, onChange: (f: (s: string) => void) => (inputEl.addEventListener("input", () => f(inputEl.value)), api) };
			return api;
		};
		const saved = Object.getOwnPropertyDescriptors(Setting.prototype);
		Object.assign(Setting.prototype, {
			setName(this: Row) { return this; }, setDesc(this: Row) { return this; }, setHeading(this: Row) { return this; }, addToggle(this: Row) { return this; }, addButton(this: Row) { return this; },
			addText(this: Row, f: (x: unknown) => void) { f(text()); return this; },
			addDropdown(this: Row, f: (x: unknown) => void) {
				const d = { options: [] as [string, string][], value: "" };
				selects.push(d);
				const api: Row = { selectEl: doc.createElement("select"), addOption: (v: string, s: string) => (d.options.push([v, s.trim()]), api), setValue: (v: string) => ((d.value = v), api), onChange: () => api };
				f(api);
				return this;
			},
		});
		Object.defineProperty(Setting.prototype, "controlEl", { configurable: true, get: () => doc.createElement("div") });
		const headings = [{ heading: "Sala #3", level: 1 }, { heading: "Patio", level: 2 }];
		const note = { path: "Cripta.md", basename: "Cripta", extension: "md" };
		const app = { metadataCache: { getFirstLinkpathDest: (p: string) => (p === "Cripta" ? note : null), getFileCache: () => ({ headings }), fileToLinktext: () => "Cripta" } };
		const done: { zone: { link?: string; name: string } }[] = [];
		const data = emptyMap("a.png", 100, 100, "km");
		const zone = { id: "z", name: "", autoName: true, points: P, layerId: null, color: "#fff", borderColor: "#fff" };
		const modal = new ZoneModal(app as never, data, zone as never, false, "", (r) => done.push(r as never)) as unknown as Row & { fields: { render(el: HTMLElement, f: boolean): void }; finish(a: string): void };
		modal.contentEl = doc.body.appendChild(doc.createElement("div"));
		modal.close = () => {};
		modal.fields.render(modal.contentEl as HTMLElement, false);
		const noteField = fields[1];
		noteField.value = "Cripta#Sala #3";
		modal.finish("save");
		t("Intro con la nota recién escrita: se guarda, y da el nombre", [done[0].zone.link, done[0].zone.name !== ""], ["[[Cripta#Sala #3]]", true]);
		t("Los encabezados, sin los signos que cortan el enlace", selects[0].options.slice(1).map(([v]) => v), ["#Sala 3", "#Patio"]);
		t("Uno guardado con ellos también sale elegido", selects[0].value, "#Sala 3");
		noteField.value = "";
		modal.finish("save");
		t("Y vacía, se quita", done[1].zone.link, undefined);
		for (const k of Object.keys(Setting.prototype)) if (!(k in saved)) delete (Setting.prototype as unknown as Row)[k];
		delete (Setting.prototype as unknown as Row).controlEl;
	}

	// ---------- El teclado en una barra que se rehace ----------
	{
		const bar = doc.body.appendChild(doc.createElement("div"));
		const draw = (names: string[]) => bar.replaceChildren(...names.map((x) => Object.assign(doc.createElement("button"), { textContent: x })));
		draw(["a", "b", "c"]);
		const second = bar.children[1] as HTMLElement & { matches: unknown };
		second.focus();
		second.matches = () => true;
		const back = holdButton(bar);
		draw(["a", "b2", "c"]);
		back();
		t("El foco vuelve al botón que ocupa su sitio", doc.activeElement?.textContent, "b2");
		(doc.activeElement as HTMLElement & { matches: unknown }).matches = () => false;
		const mouse = holdButton(bar);
		draw(["a", "b", "c"]);
		mouse();
		t("Con el ratón, no", bar.contains(doc.activeElement), false);
		bar.remove();
	}

	// ---------- La rejilla de condiciones ----------
	{
		const button = doc.body.appendChild(doc.createElement("button"));
		button.getBoundingClientRect = () => ({ left: 40, bottom: 60 }) as DOMRect;
		const chosen: string[] = [];
		const open = (detail: number) => {
			button.onclick = (evt) => showGridMenu(evt, ["a", "b", "c", "d", "e"].map((x) => ({ title: x, onClick: () => chosen.push(x) })), [{ title: "nueva", onClick: () => chosen.push("nueva") }], 2);
			button.dispatchEvent(new dom.window.MouseEvent("click", { detail, bubbles: true, clientX: 200, clientY: 300 }));
			return doc.querySelector<HTMLElement>(".strakes-grid-menu")!;
		};
		const on = () => doc.querySelector(".strakes-grid-menu .selected .menu-item-title")?.textContent ?? "";
		const press = (...ks: string[]) => ks.map((k) => (key(doc, k), on()));
		const menu = open(0);
		t("Con el teclado, bajo su botón y con la primera marcada", [menu.style.left, menu.style.top, on()], ["40px", "60px", "a"]);
		t("Las flechas", press("ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowUp", "ArrowUp", "ArrowLeft"), ["b", "d", "e", "e", "nueva", "nueva", "a", "nueva", "e", "c"]);
		press("Enter");
		t("Intro elige y cierra", [chosen, doc.querySelector(".strakes-grid-menu")], [["c"], null]);
		const mouse = open(1);
		t("Con el ratón, donde se hizo clic y sin nada marcado", [mouse.style.left, mouse.style.top, on()], ["200px", "300px", ""]);
		press("Escape");
		t("Escape cierra", doc.querySelector(".strakes-grid-menu"), null);
		button.remove();
	}

	// ---------- Tracker: la ficha de una condición ----------
	const combat = () => {
		const p = fakePlugin();
		p.settings = { ...structuredClone(DEFAULT_SETTINGS), ...p.settings };
		Object.assign(p, { spells: { notes: () => [], find: () => null } });
		const tr = new InitiativeTracker(p);
		const ana = tr.add({ name: "Ana", initiative: 20, hp: 5, maxHp: 10 }).id;
		const orc = tr.add({ name: "Orco", initiative: 10, hp: 5, maxHp: 10 }).id;
		tr.setCurrent(ana);
		const of = (id: string) => tr.combatants.find((c) => c.id === id)!;
		const host = doc.body.appendChild(doc.createElement("div"));
		const open = (id: string, cond: string) => {
			host.replaceChildren();
			renderConditionChips(host, of(id), { interactive: true, plugin: p, tracker: tr });
			host.querySelector<HTMLElement>(`[data-cond="${cond}"]`)!.click();
		};
		return { tr, ana, orc, of, host, open };
	};
	const card = () => doc.querySelector<HTMLElement>(".strakes-cond-card")!;
	const q = <E extends HTMLElement>(sel: string) => card().querySelector<E>(sel)!;
	{
		const { tr, orc, of, open } = combat();
		tr.addCondition(orc, "paralyzed");
		tr.setEntrySave(orc, "paralyzed", { ability: "Sabiduría", dc: 15, when: "end" });
		const save = () => of(orc).conditions.find((e) => e.id === "paralyzed")?.save;
		open(orc, "paralyzed");
		const rows = () => [...card().querySelectorAll<HTMLElement>('[data-focus-key="row:save"]')];
		rows()[0].click();
		rows()[1].click();
		await later();
		rows()[0].click();
		t("Quitada con ×, al volver a abrirla sale vacía", [q<HTMLSelectElement>('[data-focus-key="Característica"]').value, q<HTMLInputElement>('[data-focus-key="dc"]').value], ["", ""]);
		closeConditionCard();
		t("Y queda quitada", save(), undefined);

		tr.setEntrySave(orc, "paralyzed", { ability: "Sabiduría", dc: 15, when: "end" });
		open(orc, "paralyzed");
		rows()[0].click();
		const ability = q<HTMLSelectElement>('[data-focus-key="Característica"]');
		ability.focus();
		ability.value = "";
		ability.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
		await later();
		t("El foco sigue en el desplegable al rehacerse la ficha", [(doc.activeElement as HTMLElement).dataset.focusKey, doc.activeElement === ability], ["Característica", false]);
		closeConditionCard();
		t("«—» la quita", save(), undefined);
	}
	{
		const { tr, orc, of, host, open } = combat();
		tr.addCondition(orc, "paralyzed");
		tr.setEntrySave(orc, "paralyzed", { ability: "Sabiduría", when: "end" });
		open(orc, "paralyzed");
		q('[data-focus-key="row:save"]').click();
		const dc = q<HTMLInputElement>('[data-focus-key="dc"]');
		dc.focus();
		dc.value = "17";
		dc.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
		refreshConditionCard(host, tr);
		const after = q<HTMLInputElement>('[data-focus-key="dc"]');
		t("Lo escrito a medias se conserva si el tracker se redibuja", [after === dc, after.value, doc.activeElement === after], [false, "17", true]);
		closeConditionCard();
		t("Y se guarda al cerrar", of(orc).conditions[0].save?.dc, 17);
	}

	// ---------- Tracker: el aviso de la salvación ----------
	{
		const { tr, ana, orc, of } = combat();
		tr.addCondition(orc, "paralyzed");
		tr.setEntryCaster(orc, "paralyzed", { id: ana });
		tr.setEntryDuration(orc, "paralyzed", { kind: "concentration" });
		tr.setEntrySave(orc, "paralyzed", { ability: "Sabiduría", when: "end" });
		const buttons: HTMLButtonElement[] = [];
		const create = (globalThis as unknown as { createFragment: () => DocumentFragment }).createFragment;
		Object.assign(globalThis, { createFragment: () => { const f = create(); setTimeout(() => buttons.push(...f.querySelectorAll("button")), 0); return f; } });
		const e = of(orc).conditions[0];
		(tr as unknown as { saveNotice(...a: unknown[]): void }).saveNotice(of(orc), e, e.save);
		await later();
		// La ficha la cambia por otra: el botón tiene que encontrarla.
		of(orc).conditions[0] = structuredClone(e);
		buttons[0].click();
		t("«Superada» la quita aunque se haya editado con el aviso abierto", [of(orc).conditions.length, of(ana).conditions.length], [0, 0]);
		Object.assign(globalThis, { createFragment: create });
	}

	// ---------- Tracker: enlaces y renombrados ----------
	{
		const list = doc.createElement("div");
		const removed: string[] = [];
		const app = { vault: { getAbstractFileByPath: () => null } } as never;
		renderEncounterLinks(app, list, ["A.md", "B.smap"], { wrap: () => list.appendChild(doc.createElement("span")), remove: (p) => removed.push(p) });
		const xs = [...list.querySelectorAll<HTMLElement>(".strakes-sb-tag-remove")];
		xs[1].click();
		t("Cada enlace con su ×, al final", [xs.length, xs[0] === list.children[0].lastElementChild, removed], [2, true, ["B.smap"]]);
		renderEncounterLinks(app, list, ["C.md"], { wrap: () => list.appendChild(doc.createElement("span")) });
		t("Con el candado cerrado, sin ella", list.querySelectorAll(".strakes-sb-tag-remove").length, 2);
		const draft = { statblock: "A.md" };
		t("Al renombrar, también el statblock elegido para añadir", [applyRenames({ combatants: [draft] }, [["A.md", "Z.md"]]), draft.statblock], [true, "Z.md"]);
	}
})();
