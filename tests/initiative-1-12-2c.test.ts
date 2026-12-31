// 1.12, paso 2c: los nombres de los campos, encima (P17); la ventana de encuentros, con volver, deshacer y rehacer en la
// cabecera y las acciones en un pie; y las opciones de cargar, debajo de su modo.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dom } from "./jsdom-dom";
import { AbstractInputSuggest, Component, MarkdownRenderer, Modal, Setting, TFile } from "obsidian";
import { buildAddForm, renderCombatantRow } from "../src/initiative/combatantRows";
import { renderEntryDetails } from "../src/initiative/conditionDetails";
import { allConditions, combatantConditions, isDefeatedEnemy } from "../src/initiative/conditions";
import { readStatblock } from "../src/statblock/data";
import { EncountersPanel } from "../src/initiative/EncountersPanel";
import { InitiativeTracker } from "../src/initiative/tracker";
import { DEFAULT_SETTINGS, Encounter } from "../src/types";
import { fakePlugin, setLocale } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.setCssStyles ??= function (this: HTMLElement, s: object) { Object.assign(this.style, s); };
P.addClass = function (this: HTMLElement, ...c: string[]) { this.classList.add(...c); };
P.removeClass = function (this: HTMLElement, ...c: string[]) { this.classList.remove(...c); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
Object.assign(Component.prototype, { load() {}, unload() {}, register() {}, registerEvent() {}, registerDomEvent() {} });
(MarkdownRenderer as unknown as { render: unknown }).render = async () => {};
Object.assign(globalThis, { NodeFilter: dom.window.NodeFilter });
const doc = dom.window.document;
if (!("doc" in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, "doc", { get: () => doc });
if (!("win" in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, "win", { get: () => dom.window });

// Los títulos de grupo, como los de Obsidian (O12).
Object.assign(Setting.prototype, {
	setName(this: { containerEl: HTMLElement; el: HTMLElement }, name: string) { this.el = this.containerEl.createDiv({ cls: "setting-item", text: name }); return this; },
	setHeading(this: { el: HTMLElement }) { this.el.classList.add("setting-item-heading"); return this; },
	addButton() { return this; },
});

const ORC = { statblock: "dnd5e-2024", name: "Orco", dex: 14, hp: 15, ac: 13 };
const file = Object.assign(new TFile(), { path: "S/Orco.md", basename: "Orco" });
function plugin() {
	const p = fakePlugin();
	p.settings = { ...structuredClone(DEFAULT_SETTINGS), ...p.settings, statblockPrefix: "", pcPrefix: "", statblockSuffix: "" };
	Object.assign(p.app, { vault: { on: () => ({}), getAbstractFileByPath: (k: string) => (k === file.path ? file : null), getMarkdownFiles: () => [], adapter: { exists: async () => false, list: async () => ({ files: [], folders: [] }) } } });
	Object.assign(p.app.metadataCache, { getFileCache: () => ({ frontmatter: ORC }) });
	Object.assign(p.events, { on: () => ({}) });
	Object.assign(p, { manifest: { dir: "plugin", id: "strakes-ttrpg" }, noteUses: { keepHp() {}, inNote: () => false }, tracker: new InitiativeTracker(p) });
	return p;
}
/** Los campos de una caja: su nombre y lo que se ve en gris. */
const fields = (el: ParentNode) => [...el.querySelectorAll("label.strakes-f-field")].map((l) => [l.querySelector(".strakes-f-label")?.textContent, l.querySelector("input")?.placeholder ?? ""]);

void test("añadir combatiente: nombres encima y, en gris, solo lo que se tomará", () => {
	const p = plugin();
	const el = doc.createElement("div");
	el.className = "strakes-init-add";
	buildAddForm(el, { plugin: p, tracker: p.tracker } as never);
	assert.deepEqual(fields(el), [["Nombre", ""], ["Iniciativa", "1d20"], ["Cantidad", "1"], ["PG", ""], ["CA", ""]]);
	(AbstractInputSuggest as unknown as { last: { onPick: (c: unknown) => void } }).last.onPick({ file, name: "" });
	assert.deepEqual(fields(el), [["Nombre", "Orco"], ["Iniciativa", "1d20 + 2"], ["Cantidad", "1"], ["PG", "15"], ["CA", "13"]]);
	const qty = el.querySelector<HTMLInputElement>(".strakes-init-qty")!;
	assert.equal(qty.closest("label")!.control, qty);
});

void test("filas del tracker: sin nombres dentro de los campos", () => {
	const p = plugin();
	const c = p.tracker.add({ name: "Bruno" });
	const list = doc.createElement("div");
	renderCombatantRow(list, { plugin: p, tracker: p.tracker } as never, c);
	assert.deepEqual([...list.querySelectorAll("input")].map((i) => i.placeholder).filter(Boolean), []);
	p.tracker.update(c.id, { statblock: file.path });
	list.replaceChildren();
	renderCombatantRow(list, { plugin: p, tracker: p.tracker } as never, p.tracker.combatants[0]);
	assert.equal(list.querySelector<HTMLInputElement>(".strakes-init-ac")!.placeholder, "13");
});

void test("ficha de condición: «opcional» en el nombre, y el orden de una concentración", () => {
	const p = plugin();
	const tr = p.tracker;
	const mago = tr.add({ name: "Mago", initiative: 10 });
	const c = tr.add({ name: "Goblin", initiative: 5 });
	tr.setCurrent(mago.id);
	tr.addCondition(c.id, "paralyzed");
	const info = allConditions(p.settings).find((x) => x.id === "paralyzed")!;
	const live = () => tr.combatants.find((x) => x.id === c.id)!;
	const el = doc.createElement("div");
	const draw = () => {
		el.replaceChildren();
		renderEntryDetails(el, tr, live(), live().conditions[0], info, draw);
	};
	draw();
	const button = (text: string) => [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
	button("Duración").click();
	button("Concentración").click();
	assert.deepEqual(fields(el).map((f) => f[0]), ["Termina", "Lanzador", "Rondas máx. (opcional)", "Conjuro (opcional)"]);
	assert.equal(fields(el).some((f) => f[1]), false);
	// El lanzador y las rondas, en la misma fila.
	assert.deepEqual(fields(el.querySelector(".strakes-cond-editor-row")!).map((f) => f[0]), ["Lanzador", "Rondas máx. (opcional)"]);
	button("Salvación").click();
	assert.deepEqual(fields(el).map((f) => f[0]), ["Característica", "CD (opcional)", "Momento"]);
});

void test("PG vacíos con statblock: en gris, y valen de verdad", () => {
	const p = plugin();
	const tr = p.tracker;
	tr.statblockOf = (x) => (x.statblock ? readStatblock(ORC, "Orco") : null);
	const id = tr.add({ name: "Orco", initiative: 5, statblock: file.path }).id;
	const c = () => tr.combatants.find((x) => x.id === id)!;
	const hp = () => [c().hp, c().maxHp];
	const row = () => {
		const list = doc.createElement("div");
		renderCombatantRow(list, { plugin: p, tracker: tr } as never, c());
		return [...list.querySelectorAll<HTMLInputElement>(".strakes-init-hp input")];
	};
	const type = (i: number, v: string) => {
		const input = row()[i];
		input.value = v;
		input.dispatchEvent(new dom.window.Event("change"));
	};
	const auto = () => combatantConditions(tr.withHp(c()), p.settings).filter((a) => a.auto).map((a) => a.info.id);
	assert.deepEqual(row().map((i) => [i.value, i.placeholder]), [["", "15"], ["", "15"]]);
	tr.damage(id, 5);
	assert.deepEqual(hp(), [10, 15]);
	// Vaciarlos devuelve el gris; «−5» daña desde él y un número deja los máximos en gris.
	type(0, "");
	type(1, "");
	assert.deepEqual(hp(), [null, null]);
	type(0, "-5");
	assert.deepEqual(hp(), [10, 15]);
	type(1, "");
	type(0, "7");
	assert.deepEqual([hp(), row()[1].placeholder, auto()], [[7, null], "15", ["bloodied"]]);
	tr.heal(id, 50);
	assert.deepEqual(hp(), [15, 15]);
	// Más de lo que tiene su statblock: también es su máximo. Con solo el máximo, los actuales salen a tope.
	type(1, "");
	type(0, "30");
	assert.deepEqual(hp(), [30, 30]);
	type(0, "");
	assert.equal(row()[0].placeholder, "30");
	// Los temporales no los tocan.
	tr.update(id, { hp: null, maxHp: null, tempHp: 5 });
	tr.damage(id, 5);
	assert.deepEqual(hp(), [null, null]);
	tr.damage(id, 15);
	assert.equal(isDefeatedEnemy(tr.withHp(c()), p.settings), true);
	// Sin statblock, como siempre: vacío es sin PG. La iniciativa vacía no lleva nada en gris.
	const other = tr.add({ name: "Ana", initiative: null }).id;
	tr.damage(other, 5);
	assert.equal(tr.combatants.find((x) => x.id === other)!.hp, null);
});

const flush = () => new Promise((r) => setTimeout(r, 5));
const footer = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>(":scope > .strakes-enc-panel-foot > button")].map((b) => [b.textContent, b.classList.contains("mod-cta"), b.disabled]);
const headIcons = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(":scope > .strakes-enc-panel-head > :not(.strakes-enc-panel-title)")].map((b) => !b.classList.contains("is-hidden"));

const encounter = (p: ReturnType<typeof plugin>): Encounter => {
	const tr = new InitiativeTracker(p, { state: () => state, save() {}, editing: true });
	const state = { round: 3, currentId: null as string | null, combatants: [] };
	tr.add({ name: "Goblin arquero", initiative: null, hp: 10, maxHp: 10, statblock: file.path });
	const strahd = tr.add({ name: "Strahd von Zarovich 12", initiative: 18, hp: 144, maxHp: 144 });
	tr.add({ name: "Bruno", initiative: 12, hp: 31, maxHp: 38, isPlayer: true });
	state.currentId = strahd.id;
	const marks = { hp: true, maxHp: true, tempHp: false, initiative: true, conditions: true, used: true, turn: true };
	return { ...state, name: "Cripta", marks } as unknown as Encounter;
};

void test("ventana de encuentros: el pie y la cabecera de la lista y del editor", async () => {
	const p = plugin();
	const panel = new EncountersPanel(p, doc);
	await panel.show();
	await flush();
	assert.equal(panel.el.querySelector(".mod-warning"), null);
	// Icono, volver, deshacer, rehacer y cerrar.
	assert.deepEqual(headIcons(panel.el), [true, false, false, false, true]);
	assert.deepEqual(footer(panel.el), [["Nuevo encuentro", true, false], ["Guardar como encuentro…", false, false]]);
	panel.el.querySelector<HTMLElement>(".strakes-enc-panel-foot .mod-cta")!.click();
	await flush();
	assert.deepEqual(headIcons(panel.el), [false, true, true, true, true]);
	assert.deepEqual(footer(panel.el), [["Guardar", true, false]]);
	// Sin el título «Encuentro» ni la frase de ayuda: el nombre y, después, los combatientes.
	assert.deepEqual([...panel.el.querySelectorAll(".setting-item-heading")].map((h) => h.textContent), ["Combatientes", "Del combate", "Notas y mapas"]);
	assert.deepEqual(fields(panel.el), [["Nombre", ""]]);
	const add = () => [...panel.el.querySelectorAll<HTMLInputElement>("tfoot input")].map((i) => [i.dataset.focusKey, i.placeholder]);
	assert.deepEqual(Object.fromEntries(add()), { "add:name": "", "add:init": "1d20", "add:count": "1", "add:hp": "", "add:maxHp": "", "add:tempHp": "0", "add:ac": "" });
	const back = panel.el.querySelectorAll<HTMLElement>(".strakes-enc-panel-head > button")[0];
	back.click();
	await flush();
	assert.deepEqual(headIcons(panel.el), [true, false, false, false, true]);
	assert.equal(footer(panel.el).length, 2);
	await panel.close(false);
});

void test("un encuentro guardado: Guardar, solo con cambios, y Cargar…; deshacer sigue en su sitio", async () => {
	const p = plugin();
	const panel = new EncountersPanel(p, doc);
	(panel as unknown as { edit(path: string, e: Encounter): void }).edit("Encuentros/Cripta.md", encounter(p));
	assert.deepEqual(footer(panel.el), [["Guardar", true, true], ["Cargar…", false, false]]);
	const [undo, redo] = [...panel.el.querySelectorAll<HTMLButtonElement>(".strakes-enc-panel-head > button")].slice(1, 3);
	assert.deepEqual([undo.disabled, redo.disabled], [true, true]);
	const name = panel.el.querySelector<HTMLInputElement>("tbody .strakes-name-input")!;
	name.value = "Goblin jefe";
	name.dispatchEvent(new dom.window.Event("change"));
	await flush();
	assert.deepEqual([undo.disabled, redo.disabled, footer(panel.el)[0][2]], [false, true, false]);
	undo.click();
	await flush();
	assert.deepEqual([undo.disabled, redo.disabled, footer(panel.el)[0][2]], [true, false, true]);
	await panel.close(false);
});

void test("cargar: la opción de cada modo, entre los botones y la tabla", async () => {
	const p = plugin();
	const { loadEncounterDialog } = await import("../src/initiative/encounterUi");
	let modal: Modal | undefined;
	const open = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) { modal = this; };
	loadEncounterDialog(p, encounter(p));
	Modal.prototype.open = open;
	const m = modal as Modal & { contentEl: HTMLElement; modalEl: HTMLElement; titleEl: HTMLElement };
	const el = doc.createElement("div");
	m.contentEl = el;
	m.modalEl ??= doc.createElement("div");
	m.titleEl ??= doc.createElement("div");
	P.setCssProps ??= function () {};
	try { m.onOpen(); } catch { /* el pie, con el Setting del sustituto: se prueba en dialogs-1-12-1a */ }
	const what = () => [...el.querySelectorAll<HTMLElement>(":scope > .strakes-enc-what:not(.is-hidden)")].map((w) => w.querySelector("label span span")?.textContent);
	const kinds = [...el.children].map((c) => c.className.split(" ").find((x) => /^strakes-(enc-mode|enc-what|enc-hint)$/.test(x)) ?? c.tagName);
	assert.deepEqual(kinds, ["strakes-enc-hint", "strakes-enc-mode", "strakes-enc-what", "strakes-enc-what", "DIV", "DIV", "strakes-enc-hint"]);
	const before = what();
	assert.equal(before.length, 1);
	assert.match(before[0]!, /Omitir/);
	el.querySelectorAll<HTMLElement>(".strakes-enc-mode button")[1].click();
	assert.match(what()[0]!, /ronda/);
});

void test("notas y mapas de un encuentro (1.12, paso 5): se añaden y se quitan, con deshacer", async () => {
	const p = plugin();
	const panel = new EncountersPanel(p, doc);
	const enc = { ...encounter(p), links: ["Lugares/Cripta.md", "Mapas/Cripta.smap"] };
	(panel as unknown as { edit(path: string, e: Encounter): void }).edit("Encuentros/Cripta.md", enc);
	const chips = () => [...panel.el.querySelectorAll(".strakes-sb-tag")].map((c) => c.querySelector("a")?.getAttribute("data-href"));
	const redraw = () => (panel as unknown as { renderEditor(): void }).renderEditor();
	assert.deepEqual(chips(), ["Lugares/Cripta", "Mapas/Cripta.smap"]);
	const box = panel.el.querySelector(".strakes-sb-tags")!;
	assert.equal(box.closest("label"), null);
	box.querySelector<HTMLElement>(".strakes-sb-tag-remove")!.click();
	redraw();
	assert.deepEqual([chips(), footer(panel.el)[0][2]], [["Mapas/Cripta.smap"], false]);
	await flush();
	panel.stepHistory(true);
	assert.deepEqual([chips().length, footer(panel.el)[0][2]], [2, true]);
	// El buscador del campo (el último que se crea es el de la fila de añadir).
	const inner = panel as unknown as { open: unknown; linksField(parent: HTMLElement, o: unknown): void };
	inner.linksField(doc.createElement("div"), inner.open);
	Object.assign(globalThis, { Event: dom.window.Event });
	(AbstractInputSuggest as unknown as { last: { selectSuggestion(f: unknown): void } }).last.selectSuggestion({ path: "Otra.md", extension: "md" });
	redraw();
	assert.deepEqual([chips().at(-1), panel.el.querySelector<HTMLInputElement>(".strakes-sb-tag-input")!.value], ["Otra", ""]);
	await panel.close(false);
});
