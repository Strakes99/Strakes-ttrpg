// 1.11, paso 5: los fallos comprobados del tracker y los encuentros (2.1 a 2.8 de «Comprobación para la 1.11»).
import assert from "node:assert/strict";
import { test } from "node:test";
import { dom } from "./jsdom-dom";
import { Menu } from "obsidian";
import { T } from "../src/i18n";
import { buildAddForm, renderCombatantRow, rowMenu } from "../src/initiative/combatantRows";
import { loadEncounterFrom } from "../src/initiative/encounterUi";
import { rememberPortrait } from "../src/initiative/portrait";
import { InitiativeTracker, lastNumber } from "../src/initiative/tracker";
import { Combatant, DEFAULT_SETTINGS } from "../src/types";
import { clearNotices, fakePlugin, notices, setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.setCssStyles ??= function (this: HTMLElement, s: object) { Object.assign(this.style, s); };
P.removeClass ??= function (this: HTMLElement, ...c: string[]) { this.classList.remove(...c); };
P.addClass = function (this: HTMLElement, ...c: string[]) { this.classList.add(...c); };

function setup() {
	const p = fakePlugin();
	p.settings = { ...structuredClone(DEFAULT_SETTINGS), ...p.settings };
	Object.assign(p.app, { vault: { getAbstractFileByPath: () => null, adapter: { read: () => Promise.resolve("{ roto") } } });
	Object.assign(p.app.metadataCache, { getFileCache: () => null });
	Object.assign(p, { noteUses: { keepHp: () => {} } });
	return { p, tracker: new InitiativeTracker(p) };
}

t("El mayor número de una base", [lastNumber("Goblin", ["Goblin 1", "goblin 4", "Goblin jefe 9"]), lastNumber("Goblin", ["Goblin"]), lastNumber("Goblin", [])], [4, 1, 0]);

// ---------- La fila ----------
{
	const { p, tracker } = setup();
	const id = tracker.add({ name: "Goblin", initiative: 5, hp: 7, maxHp: 10 }).id;
	const now = () => tracker.combatants.find((c) => c.id === id)!;
	const type = (field: "hp" | "max", text: string) => {
		const host = dom.window.document.createElement("div");
		renderCombatantRow(host, { plugin: p, tracker }, now());
		const el = host.querySelector(`[data-focus-key="${id}:${field}"]`) as HTMLInputElement;
		clearNotices();
		el.value = text;
		el.dispatchEvent(new dom.window.Event("change"));
		return [now().hp, now().maxHp, el.value, [...notices()]];
	};
	const bad = [T("initiativeView.invalidHp")];
	t("PG: «15t», «T15» y letras avisan y vuelve lo de antes", ["15t", "T15", "x"].map((x) => type("hp", x)), Array(3).fill([7, 10, "7", bad]));
	t("PG: daño y curación, también con el signo «−»", [type("hp", "-2")[0], type("hp", "+3")[0], type("hp", "−1")[0]], [5, 8, 7]);
	t("PG: un número y vacío, como siempre", [type("hp", "9").slice(0, 2), type("hp", "").slice(0, 2)], [[9, 10], [null, 10]]);
	t("Máximo: letras avisan y no lo borran", type("max", "abc"), [null, 10, "10", [T("encounters.invalidNumber")]]);
	t("Máximo: un número y vacío, como siempre", [type("max", "12")[1], type("max", "")[1]], [12, null]);
}

// ---------- El formulario de alta ----------
{
	const { p, tracker } = setup();
	const form = dom.window.document.createElement("div");
	buildAddForm(form, { plugin: p, tracker });
	const field = (cls: string) => form.querySelector(`.strakes-init-${cls}`) as HTMLInputElement;
	const enter = (el: HTMLElement) => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" }));
	const names = () => tracker.combatants.map((c) => c.name).sort();
	field("name").value = "Orco";
	field("num").value = "5";
	field("add-hp").value = "abc";
	clearNotices();
	enter(field("qty"));
	t("Alta con PG mal escritos: avisa, no añade y conserva lo escrito", [names(), [...notices()], field("name").value], [[], [T("encounters.invalidNumber")], "Orco"]);
	field("add-hp").value = "15";
	field("add-ac").value = "13";
	enter(field("add-ac"));
	t("Intro en la CA añade", tracker.combatants.map((c) => [c.name, c.hp, c.ac]), [["Orco", 15, 13]]);
	t("Duplicar copia la CA escrita", tracker.duplicate(tracker.combatants[0].id)?.ac, 13);
	const group = (name: string) => {
		field("name").value = name;
		field("num").value = "5";
		field("qty").value = "2";
		enter(field("qty"));
	};
	group("Goblin");
	group("Goblin");
	t("Dos veces «Goblin» ×2: sigue la numeración", names(), ["Goblin 1", "Goblin 2", "Goblin 3", "Goblin 4", "Orco", "Orco 2"]);
}

// ---------- Encuentros ----------
void test("Cargar un encuentro ilegible avisa", async () => {
	const { p } = setup();
	clearNotices();
	await loadEncounterFrom(p, "x.json");
	assert.deepEqual(notices(), [T("encounters.cantRead")]);
});
{
	const { p } = setup();
	const c = { id: "a", name: "Lobo", conditions: [] } as unknown as Combatant;
	const title = (tracker: object, x = c) => {
		rowMenu({} as MouseEvent, { plugin: p, tracker: tracker as InitiativeTracker }, x);
		return (Menu as unknown as { last: { items: { title: string }[] } }).last.items[1].title;
	};
	const add = T("initiativeView.addPortrait");
	const change = T("initiativeView.frameOrChangePortrait");
	const before = title({ isEncounter: true });
	rememberPortrait(p, c, { path: "lobo.png", x: 0, y: 0, zoom: 1 } as never);
	t("«⋯» de un encuentro: el retrato recordado, como la miniatura", [before, title({ isEncounter: true })], [add, change]);
	t("En el tracker, el del combatiente", title({ isEncounter: false }), add);
}
