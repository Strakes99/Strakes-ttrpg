// 1.10, paso 13 (maqueta de hojas de personaje, sección 9): un PJ con su hoja en el tracker. PJ/Aliado sigue a la hoja
// elegida y su iniciativa entra vacía, para escribir la tirada del jugador, o tirada, según el ajuste.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dom } from "./jsdom-dom";
import { AbstractInputSuggest, TFile } from "obsidian";
import { buildAddForm, statblockStatsAt } from "../src/initiative/combatantRows";
import { encounterCombatants } from "../src/initiative/encounters";
import { addedInitiative, statblockStats } from "../src/initiative/statblockLink";
import { InitiativeTracker } from "../src/initiative/tracker";
import { Encounter, EncounterLoadOptions } from "../src/types";
import { fakePlugin, setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) {
	this.replaceChildren();
};
P.toggleClass ??= function (this: HTMLElement, c: string, on: boolean) {
	this.classList.toggle(c, on);
};
P.removeClass ??= function (this: HTMLElement, ...c: string[]) {
	this.classList.remove(...c);
};

const PC = { statblock: "dnd5e-2024", pc: true, name: "Magnus", dex: 14, hp: 44, ac: 16 };
const ORC = { statblock: "dnd5e-2024", name: "Orco", dex: 12, hp: 15, ac: 13 };
const fms: Record<string, Record<string, unknown>> = { "PJ/Magnus.md": PC, "S/Orco.md": ORC };
const fileOf = (path: string) => Object.assign(new TFile(), { path, basename: path.replace(/^.*\/|\.md$/g, "") });
function plugin(pcInitiative: "empty" | "roll") {
	const p = fakePlugin();
	const files = Object.fromEntries(Object.keys(fms).map((k) => [k, fileOf(k)]));
	Object.assign(p.settings, { pcInitiative, statblockPrefix: "", pcPrefix: "", statblockSuffix: "" });
	Object.assign(p.app, { vault: { getAbstractFileByPath: (k: string) => files[k] ?? null } });
	Object.assign(p.app.metadataCache, { getFileCache: (f: TFile) => ({ frontmatter: fms[f.path] }) });
	Object.assign(p, { noteUses: { keepHp: () => {} } });
	return { p, files };
}

t("la hoja dice que es un PJ; una criatura, no", [statblockStats(PC, "x"), statblockStats(ORC, "x")], [
	{ name: "Magnus", hp: 44, initiative: 2, ac: 16, pc: true },
	{ name: "Orco", hp: 15, initiative: 1, ac: 13 },
]);
t("ajuste: solo un PJ espera su tirada, y solo con «Vacía»", (["empty", "roll"] as const).flatMap((v) => Object.keys(fms).map((k) => statblockStatsAt(plugin(v).p, k)?.waits === true)), [true, false, false, false]);
t("al añadir: vacía espera; lo escrito manda", [addedInitiative("", { initiative: 2, waits: true }), addedInitiative("17", { initiative: 2, waits: true }), addedInitiative("+2", { waits: true }), addedInitiative("", { initiative: 2 })], [null, "17", "+2", "+2"]);

// ---------- El formulario ----------
function form(v: "empty" | "roll") {
	const { p, files } = plugin(v);
	const tracker = new InitiativeTracker(p);
	const el = dom.window.document.createElement("div");
	buildAddForm(el, { plugin: p, tracker } as never);
	const suggest = (AbstractInputSuggest as unknown as { last: { onPick: (c: unknown) => void } }).last;
	const init = el.querySelector(".strakes-init-num") as HTMLInputElement;
	const pj = el.querySelector(".strakes-init-pj") as HTMLElement;
	return {
		tracker,
		init,
		pj,
		pick: (path: string) => suggest.onPick({ file: files[path], name: "" }),
		isPc: () => pj.classList.contains("is-active"),
		add: () => (el.querySelector(".mod-cta") as HTMLElement).click(),
	};
}

void test("formulario: el PJ se marca solo y entra sin iniciativa, al final", () => {
	const f = form("empty");
	f.tracker.add({ name: "Goblin", initiative: 3 });
	f.pick("PJ/Magnus.md");
	assert.deepEqual([f.isPc(), f.init.placeholder.includes("2")], [true, false]);
	f.add();
	const c = f.tracker.combatants[1];
	assert.deepEqual([c.name, c.initiative, c.hp, c.maxHp, c.isPlayer, c.statblock], ["Magnus", null, 44, 44, true, "PJ/Magnus.md"]);
	assert.equal(f.isPc(), false);
	// Al escribir su tirada, a su sitio.
	f.tracker.update(c.id, { initiative: 18 }, true);
	assert.deepEqual(f.tracker.combatants.map((x) => x.name), ["Magnus", "Goblin"]);
	// Lo escrito al añadirlo manda.
	f.pick("PJ/Magnus.md");
	f.init.value = "12";
	f.add();
	assert.equal(f.tracker.combatants[1].initiative, 12);
});

void test("formulario: por una criatura, se desmarca; tocado a mano, se queda hasta añadir", () => {
	const f = form("empty");
	f.pick("PJ/Magnus.md");
	f.pick("S/Orco.md");
	assert.equal(f.isPc(), false);
	f.pj.click();
	f.pick("S/Orco.md");
	assert.equal(f.isPc(), true);
	f.add();
	const orc = f.tracker.combatants[0];
	assert.deepEqual([orc.isPlayer, orc.initiative !== null], [true, true]);
	f.pick("S/Orco.md");
	assert.equal(f.isPc(), false);
});

void test("formulario: con «Tirada con el modificador», se tira", () => {
	const f = form("roll");
	f.pick("PJ/Magnus.md");
	assert.equal(f.init.placeholder, "1d20 + 2");
	f.add();
	const n = f.tracker.combatants[0].initiative ?? 0;
	assert.equal(n >= 3 && n <= 22, true);
});

// ---------- Encuentros guardados ----------
{
	const row = (id: string, statblock: string, extra: Record<string, unknown> = {}) => ({ id, name: id, initiative: null, hp: null, maxHp: null, tempHp: null, isPlayer: true, hidden: false, conditions: [], statblock, ...extra });
	const enc = { name: "E", round: 1, currentId: null, marks: {}, combatants: [row("a", "PJ/Magnus.md"), row("b", "PJ/Magnus.md", { initiative: 14 }), row("c", "PJ/Magnus.md", { initiativeMod: 5 }), row("d", "S/Orco.md")] } as unknown as Encounter;
	const load = (v: "empty" | "roll", initiative = true) => {
		const { p } = plugin(v);
		const use = { hp: true, maxHp: true, tempHp: true, initiative, conditions: true, used: true };
		const r = encounterCombatants(enc, [], { replace: true, skipExisting: true, restoreTurn: false, use } as EncounterLoadOptions, { statsOf: (x) => statblockStatsAt(p, x) });
		return [r.combatants.filter((c) => c.initiative === null).map((c) => c.name), r.rolls.map((x) => x[0])];
	};
	t("cargar: el PJ sin iniciativa, vacío; la guardada y el modificador escrito, valen", load("empty"), [["a"], ["c", "d"]]);
	t("cargar sin la columna Iniciativa: los PJ, vacíos", load("empty", false), [["a", "b", "c"], ["d"]]);
	t("cargar con «Tirada»: todos", load("roll"), [[], ["a", "c", "d"]]);
}
