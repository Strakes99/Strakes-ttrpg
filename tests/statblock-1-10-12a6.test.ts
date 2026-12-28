// 1.10, paso 12a, punto 6: los usos de un PJ o de una criatura con «Nombre propio», una sola cuenta en su nota.
import { dom } from "./jsdom-dom";
import { readFileSync } from "fs";
import { Modal, TFile } from "obsidian";
import { trackerHp } from "../src/initiative/combatantStatblock";
import { encounterCombatants, EncounterLoadOptions } from "../src/initiative/encounters";
import { NoteUses } from "../src/initiative/noteUses";
import { changeCombatantStatblock } from "../src/initiative/changeStatblock";
import { InitiativeTracker } from "../src/initiative/tracker";
import type StrakesTTRPG from "../src/main";
import { readStatblock } from "../src/statblock/data";
import { findStatblockBlock, parseUsed, resetUses, savedHp, setUsed, UseRef, useKey, useRef } from "../src/statblock/uses";
import type { Combatant } from "../src/types";
import { fakePlugin, setLocale, t } from "./helpers";

setLocale("es");
const notices = () => ((globalThis as unknown as { __NOTICES?: string[] }).__NOTICES ??= []);
const taken = () => notices().splice(0);
/** Deja terminar las lecturas y escrituras. */
const settle = async () => {
	for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

const entries = [
	{ section: "actions", name: "Aliento", uses: 3 },
	{ section: "actions", name: "Parada", uses: 1, recovery: ["round"] },
];
const pc = { statblock: "dnd5e-2024", name: "Muriel", pc: true, entries };
const block = (body = "") => `Texto\n\n\`\`\`strakes-statblock\n${body ? `${body}\n` : ""}\`\`\`\n`;

type Fn = (...a: unknown[]) => void;
const emitter = () => {
	const fns: [string, Fn][] = [];
	return { on: (e: string, f: Fn) => void fns.push([e, f]), trigger: (e: string, ...a: unknown[]) => fns.filter(([x]) => x === e).forEach(([, f]) => f(...a)) };
};

function setup(notes: Record<string, { fm: object; text: string }>, combat: Partial<Combatant>[] = []) {
	const plugin = fakePlugin() as unknown as Record<string, unknown> & StrakesTTRPG;
	const files = new Map(Object.keys(notes).map((path) => [path, Object.assign(new TFile(), { path, basename: path })]));
	const events = emitter();
	const vault = emitter();
	const meta = emitter();
	const text = (path: string) => notes[path].text;
	let writes = 0;
	const process = async (f: TFile, fn: (s: string) => string) => {
		await Promise.resolve();
		notes[f.path].text = fn(notes[f.path].text);
		writes++;
		vault.trigger("modify", f);
	};
	Object.assign(plugin, {
		events,
		registerEvent: () => {},
		app: {
			vault: { ...vault, getAbstractFileByPath: (p: string) => files.get(p) ?? null, cachedRead: (f: TFile) => Promise.resolve(text(f.path)), process },
			metadataCache: { ...meta, getFileCache: (f: TFile) => ({ frontmatter: notes[f.path].fm }), getCache: () => null },
			workspace: { onLayoutReady: (f: () => void) => f(), getLeavesOfType: () => [] },
		},
	});
	Object.assign(plugin.settings, { statblockPrefix: "", pcPrefix: "", statblockSuffix: "" });
	combat.forEach((c, i) => plugin.settings.combat.combatants.push({ id: `c${i}`, name: "X", initiative: 10 - i, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], ...c }));
	const tr = new InitiativeTracker(plugin);
	tr.stepped = (back, was, now) => plugin.noteUses.stepped(back, was, now);
	tr.arrive = (list) => plugin.noteUses.arrive(list);
	tr.statblockOf = (c) => (c.statblock && notes[c.statblock] ? readStatblock(notes[c.statblock].fm as Record<string, unknown>, "X") : null);
	const uses = new NoteUses(plugin);
	Object.assign(plugin, { tracker: tr, noteUses: uses });
	uses.start();
	return {
		plugin,
		tr,
		uses,
		body: (path = "m.md") => findStatblockBlock(text(path))?.body.trim(),
		mark: (key: string, n: number, path = "m.md") => setUsed(plugin.app, files.get(path)!, useRef(key)!, n),
		writes: () => writes,
		file: () => files.get("m.md")!,
		fm: () => notes["m.md"].fm as Record<string, unknown>,
	};
}
const add = (s: ReturnType<typeof setup>, statblock = "m.md", name = "Muriel") => s.tr.add({ name, initiative: 10, statblock });

const refs: UseRef[] = [
	{ kind: "entry", list: "entries", index: 2 },
	{ kind: "counter", list: "entries", index: 2, counter: 1 },
	{ kind: "option", list: "entries", index: 0, option: 3 },
	{ kind: "block", block: 1 },
	{ kind: "perDay", block: 0, index: 1 },
	{ kind: "perDay", block: 0, index: 1, spell: "Bola de fuego" },
	{ kind: "level", block: 0, index: 3 },
	{ kind: "hitDice", index: 0 },
	{ kind: "inspiration" },
	{ kind: "deathSaves", failure: true },
	{ kind: "deathSaves", failure: false },
];
t("useRef: lo contrario de useKey", refs.map((r) => useKey(useRef(useKey(r))!)), refs.map(useKey));
// El panel del turno, con el ancho de la nota (2026-12-24).
{
	const css = readFileSync("src/styles.css", "utf8");
	const turn = readFileSync("src/initiative/turnStatblock.ts", "utf8");
	t("panel del turno: la regla de ancho de las vistas previas, sin límites suyos", [css.includes(".strakes-init-sbpanel .strakes-statblock.is-preview-fit"), /sbpanel[^{]*is-cols-\d/.test(css)], [true, false]);
	t("panel del turno: mide como en la nota", turn.includes('fitPreviewWidth(el, body.clientWidth, this.fit, "note")'), true);
}
t("useRef: ninguna casilla", useRef("otra cosa"), null);

void (async () => {
	taken();
	{
		const s = setup({ "m.md": { fm: pc, text: block("entries.0: 1") } });
		const c = add(s);
		await settle();
		t("al entrar, lo de la nota", c.used, { "entries.0": 1 });
		s.tr.setUsed(c.id, "entries.0", 2, false);
		await settle();
		t("marcar en el tracker cambia la nota", s.body(), "entries.0: 2");
		await s.mark("entries.0", 3);
		await settle();
		t("marcar en la nota cambia el tracker", s.tr.combatants[0].used, { "entries.0": 3 });
		s.tr.undo();
		await settle();
		t("deshacer: lo del tracker, no lo de la nota", [s.tr.combatants.length, s.body()], [0, "entries.0: 3"]);
		s.tr.redo();
		await settle();
		t("rehacer: vuelve con lo de la nota", s.tr.combatants[0].used, { "entries.0": 3 });
	}
	{
		const s = setup({ "m.md": { fm: pc, text: block() } });
		const c = add(s);
		await settle();
		s.tr.setUsed(c.id, "entries.0", 1, false);
		await settle();
		await s.mark("spellcasting.0.levels.0", 2);
		await settle();
		s.tr.undo();
		await settle();
		t("deshacer en el tracker lo devuelve en la nota, sin tocar lo marcado en ella", [s.tr.combatants[0].used, s.body()], [{ "spellcasting.0.levels.0": 2 }, "spellcasting.0.levels.0: 2"]);
		s.tr.redo();
		await settle();
		t("rehacer, también en la nota", s.body()?.split("\n").sort(), ["entries.0: 1", "spellcasting.0.levels.0: 2"]);
		for (let n = 1; n <= 3; n++) s.tr.setUsed(c.id, "entries.0", n, false);
		s.tr.setUsed(c.id, "inspiration", 1, false);
		await settle();
		t("varias seguidas, ninguna se pierde", s.body()?.split("\n").sort(), ["entries.0: 3", "inspiration: 1", "spellcasting.0.levels.0: 2"]);
	}
	{
		const s = setup({ "m.md": { fm: pc, text: block() } });
		s.tr.add({ name: "Otro", initiative: 20 });
		const c = add(s);
		await settle();
		await s.mark("entries.1", 1);
		await s.mark("entries.0", 1);
		await settle();
		t("por ronda, marcado en la nota: apuntado", s.tr.combatants.find((x) => x.id === c.id)?.roundUses, ["entries.1"]);
		taken();
		s.tr.next();
		s.tr.next();
		await settle();
		t("al empezar su turno se vacía en la nota", s.body(), "entries.0: 1");
		t("con su aviso", taken().some((x) => x.includes("Muriel recupera: Parada")), true);
	}
	{
		const s = setup({ "m.md": { fm: pc, text: block("entries.0: 1") } });
		const a = add(s);
		await settle();
		taken();
		const b = s.tr.duplicate(a.id)!;
		await settle();
		t("dos copias: aviso", taken(), ["Muriel sigue con los PG y los usos de su nota; con los suyos propios: Muriel 2."]);
		t("la primera sigue con lo de la nota; la otra, sin gastar", s.tr.combatants.map((x) => x.used ?? null), [{ "entries.0": 1 }, null]);
		s.tr.setUsed(b.id, "entries.0", 3, false);
		await s.mark("entries.0", 2);
		await settle();
		t("la primera sigue con su nota; la copia, por su lado", [s.tr.combatants.map((x) => x.used), s.body()], [[{ "entries.0": 2 }, { "entries.0": 3 }], "entries.0: 2"]);
		t("un solo aviso", taken(), []);
		s.tr.remove(a.id);
		await settle();
		s.tr.setUsed(b.id, "entries.0", 1, false);
		await settle();
		t("sin la primera, la copia sigue por su cuenta y la nota no cambia", [s.tr.combatants[0].used, s.body(), taken()], [{ "entries.0": 1 }, "entries.0: 2", []]);
		s.tr.undo();
		s.tr.undo();
		await settle();
		const back = s.tr.combatants.find((x) => x.id === a.id)!;
		s.tr.setUsed(back.id, "entries.0", 3, false);
		await settle();
		t("deshacer: vuelve la primera, con su nota", [back.ownUses ?? false, s.body()], [false, "entries.0: 3"]);
		s.tr.remove(a.id);
		add(s, "m.md", "Muriel 9");
		await settle();
		t("otra que entra después, con la nota", s.tr.combatants.map((x) => [x.name, x.ownUses ?? false]).sort(), [["Muriel 2", true], ["Muriel 9", false]]);
	}
	{
		const s = setup({ "g.md": { fm: { ...pc, pc: undefined }, text: block("entries.0: 1") }, "n.md": { fm: { ...pc, pc: undefined, named: true }, text: block("entries.0: 1") }, "s.md": { fm: pc, text: "Sin bloque" } });
		const g = add(s, "g.md", "Goblin");
		const n = add(s, "n.md", "Strahd");
		const x = add(s, "s.md", "Sin");
		await settle();
		t("solo en las de «Nombre propio» y con bloque", [g.used ?? null, n.used, x.used ?? null], [null, { "entries.0": 1 }, null]);
		for (const c of [g, n, x]) s.tr.setUsed(c.id, "entries.0", 2, false);
		await settle();
		t("las demás, su cuenta; sin crear el bloque", [s.body("g.md"), s.body("n.md"), s.body("s.md") ?? null, g.used, x.used], ["entries.0: 1", "entries.0: 2", null, { "entries.0": 2 }, { "entries.0": 2 }]);
	}
	{
		taken();
		const s = setup({ "m.md": { fm: pc, text: block("entries.0: 1") } }, [{ name: "Muriel", statblock: "m.md", used: { "entries.0": 3, inspiration: 1 } }]);
		await settle();
		t("combate en curso al actualizar: manda la nota, sin preguntar", [s.tr.combatants[0].used, s.body(), s.writes(), s.tr.canUndo, taken()], [{ "entries.0": 1 }, "entries.0: 1", 0, false, []]);
	}
	{
		const s = setup({ "m.md": { fm: pc, text: block("entries.0: 1") } });
		s.tr.insert([1, 2].map((i) => ({ id: `n${i}`, name: `M${i}`, initiative: i, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], statblock: "m.md" })), { replace: true, round: 1, currentId: null });
		await settle();
		t("dos a la vez: la primera que entra, no la de más iniciativa, con lo de la nota", s.tr.combatants.map((x) => [x.name, x.used ?? null]), [["M2", null], ["M1", { "entries.0": 1 }]]);
	}
	// Los PG, también en la nota.
	const pg = { ...pc, hp: 44 };
	const full = { name: "Muriel", initiative: 10, statblock: "m.md", hp: 44, maxHp: 44 };
	const hpOf = (s: ReturnType<typeof setup>) => s.tr.combatants.map((c) => [c.hp, c.tempHp, c.maxHp]);
	const lines = (s: ReturnType<typeof setup>) => s.body()?.split("\n").sort().join(" ");
	{
		const s = setup({ "m.md": { fm: { ...pg }, text: block() } });
		const c = s.tr.add({ ...full });
		await settle();
		t("PG: sin guardar en la nota, los del tracker pasan a ella", s.body(), "hp: 44");
		s.tr.damage(c.id, 13);
		s.tr.setTempHp(c.id, 5);
		await settle();
		t("PG: cada cambio, en la nota", lines(s), "hp: 31 hp_temp: 5");
		s.tr.undo();
		await settle();
		t("PG: deshacer, también en la nota", s.body(), "hp: 44");
		s.tr.redo();
		await settle();
		s.tr.remove(c.id);
		await settle();
		t("PG: al quitarlo, se quedan en la nota", lines(s), "hp: 31 hp_temp: 5");
		const again = s.tr.add({ ...full });
		await settle();
		t("PG: al volver, los de la nota", hpOf(s), [[31, 5, 44]]);
		await s.uses.setHp(s.file(), "hp", 40);
		await settle();
		t("PG: cambiados desde la nota, en los dos", [hpOf(s), lines(s)], [[[40, 5, 44]], "hp: 40 hp_temp: 5"]);
		s.tr.undo();
		await settle();
		t("PG: y se puede deshacer", [hpOf(s), lines(s)], [[[31, 5, 44]], "hp: 31 hp_temp: 5"]);
		s.tr.damage(again.id, 36);
		await settle();
		t("PG: 0 se guarda", [hpOf(s), lines(s)], [[[0, null, 44]], "hp: 0"]);
		s.tr.setUsed(again.id, "entries.0", 2, false);
		s.tr.update(again.id, { maxHp: 50 });
		await settle();
		t("PG: el máximo, solo si no es el de la ficha", lines(s), "entries.0: 2 hp: 0 hp_max: 50");
		await resetUses(s.plugin.app, s.file(), 44);
		await settle();
		t("restablecer: todos los PG y los usos, también en el tracker", [hpOf(s), s.tr.combatants[0].used ?? null, s.body()], [[[44, null, 44]], null, "hp: 44"]);
		s.fm().hp = 52;
		s.plugin.events.trigger("combat");
		await settle();
		t("sube de nivel: el máximo del combatiente, también, sin guardarlo aparte", [hpOf(s), s.body()], [[[44, null, 52]], "hp: 44"]);
	}
	{
		const s = setup({ "m.md": { fm: { ...pg }, text: block("hp: 20") } });
		const c = s.tr.add({ ...full, hp: 31, maxHp: 31 });
		s.uses.keepHp(c.id);
		await settle();
		t("PG escritos al añadirlo: valen ellos, de los de su ficha", [hpOf(s), s.body()], [[[31, null, 44]], "hp: 31"]);
		const b = s.tr.duplicate(c.id)!;
		await settle();
		s.tr.damage(b.id, 10);
		s.tr.damage(c.id, 1);
		await settle();
		t("dos copias: la nota, con la primera", [s.tr.combatants.map((x) => x.hp), s.body(), trackerHp(s.plugin, "m.md")?.current], [[30, b.hp], "hp: 30", 30]);
		const copy = s.tr.combatants[1].hp;
		s.tr.remove(c.id);
		await settle();
		t("al quedar la copia, no salta nada", [s.tr.combatants[0].hp, s.body(), trackerHp(s.plugin, "m.md") ?? null], [copy, "hp: 30", null]);
		s.tr.clearAll();
		await settle();
		await s.uses.setHp(s.file(), "tempHp", 7);
		await s.uses.setHp(s.file(), "hp", null);
		t("fuera del tracker, un clic los cambia en la nota", s.body(), "hp_temp: 7");
	}
	{
		const s = setup({ "m.md": { fm: { ...pg }, text: block("hp: 20") } }, [{ ...full, hp: 9 }]);
		await settle();
		t("al arrancar, los de la nota", hpOf(s), [[20, null, 44]]);
		const s2 = setup({ "m.md": { fm: { ...pg }, text: block("entries.0: 1") } }, [{ ...full, hp: 9 }]);
		await settle();
		t("combate en curso al actualizar: los del tracker pasan a la nota", [hpOf(s2), lines(s2)], [[[9, null, 44]], "entries.0: 1 hp: 9"]);
	}
	// Revisión del 14b.
	{
		const s = setup({ "m.md": { fm: { ...pg }, text: block() } });
		s.tr.add({ ...full });
		await settle();
		delete s.fm().hp;
		s.plugin.events.trigger("combat");
		await settle();
		s.fm().hp = 52;
		s.plugin.events.trigger("combat");
		await settle();
		t("F3: los PG de la hoja, vacíos un momento: el máximo sigue a los nuevos", [hpOf(s), s.body()], [[[44, null, 52]], "hp: 44"]);
	}
	{
		const s = setup({ "m.md": { fm: { ...pg }, text: block("entries.0: 2\nhp: 20\nhp_temp: 3") } });
		await resetUses(s.plugin.app, s.file());
		t("F2: «Restablecer usos» sin PG en número: los PG se quedan", lines(s), "hp: 20 hp_temp: 3");
	}
	{
		const notes: Parameters<typeof setup>[0] = { "m.md": { fm: { ...pg }, text: block() } };
		const s = setup(notes);
		const c = s.tr.add({ ...full });
		await settle();
		const file = s.file();
		const vault = s.plugin.app.vault as unknown as { getAbstractFileByPath: (p: string) => unknown; trigger: (e: string, ...a: unknown[]) => void };
		s.tr.damage(c.id, 10);
		// El cambio ya está en marcha y sin escribir cuando la nota cambia de nombre.
		await new Promise<void>((r) => queueMicrotask(r));
		notes["n.md"] = notes["m.md"];
		file.path = "n.md";
		vault.getAbstractFileByPath = (p) => (p === file.path ? file : null);
		vault.trigger("rename", file, "m.md");
		s.tr.combatants[0].statblock = "n.md";
		await settle();
		t("F7: renombrar la nota mientras se escribe no pierde el cambio", [s.body("n.md"), s.tr.combatants[0].hp], ["hp: 34", 34]);
		s.tr.damage(c.id, 4);
		await settle();
		t("F7: y después se sigue guardando", s.body("n.md"), "hp: 30");
	}
	// Cambiar de statblock (punto 7): la ventana, las dos notas y deshacer.
	{
		type Win = { title: string; rows: { name: string; options: Record<string, string>; value: string; set: (v: string) => void }[]; accept: () => void };
		const opened: Win[] = [];
		Modal.prototype.open = function (this: unknown) {
			opened.push(this as Win);
		} as never;
		const beast = { ...pc, name: "Bestia", hp: 60, entries: [entries[1], entries[0]] };
		const s = setup({ "m.md": { fm: { ...pg }, text: block() }, "b.md": { fm: beast, text: block("entries.0: 1 \nhp: 12") }, "g.md": { fm: { ...pg, pc: undefined }, text: block() } });
		const c = s.tr.add({ ...full });
		await settle();
		s.tr.damage(c.id, 14);
		await settle();
		s.tr.setUsed(c.id, "entries.0", 2, false);
		s.tr.addCondition(c.id, "prone");
		await settle();
		const before = [s.body("m.md"), s.body("b.md")];
		await changeCombatantStatblock(s.plugin, s.tr, c.id, "b.md");
		const w = opened[0];
		t("ventana: título y filas", [w.title, w.rows.map((r) => [r.name, r.value, Object.values(r.options)])], [
			"Cambiar a «Bestia»",
			[
				["Puntos de golpe", "keep", ["Conservar (30/44)", "Los de la nueva forma (60)", "Los guardados en su nota (12/60)"]],
				["Usos", "keep", ["Conservar los gastados", "Todos disponibles"]],
				["Condiciones", "keep", ["Conservar", "Quitar todas"]],
			],
		]);
		t("sin aceptar, nada cambia", [s.tr.combatants[0].statblock, s.body("b.md")], ["m.md", before[1]]);
		w.accept();
		await settle();
		const lines = (path: string) => s.body(path)?.split("\n").sort().join(" ");
		t("conservar: va a la nota nueva; la de antes, como estaba", [lines("b.md"), s.body("m.md")], ["entries.1: 2 hp: 30 hp_max: 44", before[0]]);
		s.tr.damage(c.id, 5);
		await settle();
		s.tr.undo();
		await settle();
		s.tr.undo();
		await settle();
		t("deshacer: la forma de antes, y la nota nueva como estaba", [s.tr.combatants[0].statblock, s.tr.combatants[0].hp, s.tr.combatants[0].used, s.body("m.md"), lines("b.md")], ["m.md", 30, { "entries.0": 2 }, before[0], "entries.0: 1 hp: 12"]);
		s.tr.redo();
		await settle();
		t("rehacer: otra vez lo elegido", [s.tr.combatants[0].statblock, s.tr.combatants[0].hp, lines("b.md")], ["b.md", 30, "entries.1: 2 hp: 30 hp_max: 44"]);
		s.tr.damage(c.id, 30);
		await settle();
		await changeCombatantStatblock(s.plugin, s.tr, c.id, "m.md");
		t("a 0 PG: la nueva forma entera", opened[1].rows.map((r) => r.value), ["new", "full", "keep"]);
		taken();
		opened[1].accept();
		await settle();
		const now = s.tr.combatants[0];
		t("segunda fase: todos sus PG y usos, con sus condiciones", [now.hp, now.maxHp, now.used ?? null, now.conditions.map((x) => x.id), s.body("m.md"), lines("b.md")], [44, 44, null, ["prone"], "hp: 44", "entries.1: 2 hp: 0 hp_max: 44"]);
		opened.length = 0;
		await changeCombatantStatblock(s.plugin, s.tr, c.id, "m.md");
		t("el mismo statblock: nada", opened.length, 0);
		const g = s.tr.add({ name: "Otro", initiative: 1, hp: 9, maxHp: 20 });
		const h = s.tr.add({ name: "Vacío", initiative: 1 });
		await changeCombatantStatblock(s.plugin, s.tr, g.id, "g.md");
		await changeCombatantStatblock(s.plugin, s.tr, h.id, "g.md");
		await settle();
		t("el primer statblock: sin ventana; PG, solo a quien no tenía", [opened.length, ...[g, h].map((x) => s.tr.combatants.find((y) => y.id === x.id)!).map((x) => [x.hp, x.maxHp])], [0, [9, 20], [44, 44]]);
		s.tr.update(c.id, { hp: 0 });
		s.tr.update(c.id, { isPlayer: true, conditions: [] });
		s.tr.changeStatblock(c.id, "b.md", { hp: 60, maxHp: 60 });
		t("de 0 a otros PG: Inconsciente se va sin dejar Derribado", s.tr.combatants.find((x) => x.id === c.id)!.conditions, []);
	}
	t("savedHp: 0 y negativos, sí; sin nada, undefined", [savedHp(parseUsed("hp: 0")), savedHp(parseUsed("hp: -3\nhp_temp: 0\nhp:")), savedHp(parseUsed("entries.0: 1")) ?? null], [{ current: 0, temp: null, max: null }, { current: -3, temp: null, max: null }, null]);
	{
		const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
		const { statblockLayout } = require("../src/statblock/layout") as typeof import("../src/statblock/layout");
		const { BUILTIN_TEMPLATE } = require("../src/statblock/template") as typeof import("../src/statblock/template");
		const template = { ...BUILTIN_TEMPLATE, blocks: [{ type: "property" as const, field: "hp" as const, currentHp: true }] };
		const layout = statblockLayout(readStatblock(pg, "X"), { template, catalog: { customConditions: [], conditionOverrides: {} }, hpNow: { current: 31, temp: null, max: null } });
		const draw = async (onHp?: (k: string, n: number | null) => void) => {
			const el = dom.window.document.body.appendChild(dom.window.document.createElement("div"));
			await renderStatblock({} as never, el, layout, "x.md", {} as never, 1, undefined, false, undefined, undefined, undefined, onHp);
			return el;
		};
		t("sin onHp, no se pueden cambiar", (await draw()).querySelector(".strakes-stat-hp-value"), null);
		const got: unknown[] = [];
		const el = await draw((k, n) => got.push([k, n]));
		const type = (i: number, text: string, key: string) => {
			el.querySelectorAll<HTMLElement>(".strakes-stat-hp-value")[i].click();
			const input = el.querySelector<HTMLInputElement>(".strakes-stat-hp-input")!;
			got.push(input.value);
			input.value = text;
			input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true }));
		};
		type(0, "38", "Enter");
		type(1, "6", "Enter");
		type(0, "9", "Escape");
		type(0, "x", "Enter");
		type(0, "", "Enter");
		t("clic: Intro guarda, Escape no; vacío, sin PG", got, ["31", ["hp", 38], "", ["tempHp", 6], "31", "31", "31", ["hp", null]]);
	}
	{
		const s = setup({ "m.md": { fm: pc, text: block("entries.0: 1") }, "s.md": { fm: pc, text: "Sin bloque" } });
		const c = (id: string, statblock: string, o: object = {}): Combatant => ({ id, name: id, initiative: 1, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], statblock, used: { "entries.0": 2 }, ...o });
		const list = [c("a", "m.md"), c("b", "s.md")];
		await s.uses.load(list);
		t("encuentro guardado: en la nota, si tiene bloque", list.map((x) => s.uses.inNote(x, list)), [true, false]);
		const twice = [list[0], c("d", "m.md")];
		t("con cantidad, los suyos; repetido, el primero en la nota", [s.uses.inNote(c("a", "m.md", { count: 3 }), []), ...twice.map((x) => s.uses.inNote(x, twice))], [false, true, false]);
		const use = { hp: true, maxHp: true, tempHp: true, conditions: true, notes: true, initiative: true, used: true };
		const enc = { name: "E", round: 1, currentId: null, marks: use, combatants: list };
		const r = encounterCombatants(enc as never, [], { use, replace: true } as unknown as EncounterLoadOptions, { statsOf: () => null, usesInNote: (x) => s.uses.inNote(x, list) });
		t("al cargar, los del encuentro no se usan", r.combatants.map((x) => x.used ?? null), [null, { "entries.0": 2 }]);
	}
})();
