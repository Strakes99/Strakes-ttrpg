// 1.10, paso 12a, punto 6: los usos de un PJ o de una criatura con «Nombre propio», una sola cuenta en su nota.
import { readFileSync } from "fs";
import { TFile } from "obsidian";
import { encounterCombatants, EncounterLoadOptions } from "../src/initiative/encounters";
import { NoteUses } from "../src/initiative/noteUses";
import { InitiativeTracker } from "../src/initiative/tracker";
import type StrakesTTRPG from "../src/main";
import { readStatblock } from "../src/statblock/data";
import { findStatblockBlock, setUsed, UseRef, useKey, useRef } from "../src/statblock/uses";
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
	const files = new Map(Object.keys(notes).map((path) => [path, Object.assign(new TFile(), { path })]));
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
	combat.forEach((c, i) => plugin.settings.combat.combatants.push({ id: `c${i}`, name: "X", initiative: 10 - i, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], ...c }));
	const tr = new InitiativeTracker(plugin);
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
		t("dos copias: aviso", taken(), ["Hay varios «Muriel» en el tracker: cada uno lleva sus usos y la nota deja de cambiar"]);
		t("la primera sigue con lo de la nota; la otra, sin gastar", s.tr.combatants.map((x) => x.used ?? null), [{ "entries.0": 1 }, null]);
		s.tr.setUsed(b.id, "entries.0", 3, false);
		await s.mark("entries.0", 2);
		await settle();
		t("cada una por su lado", [s.tr.combatants.map((x) => x.used), s.body()], [[{ "entries.0": 1 }, { "entries.0": 3 }], "entries.0: 2"]);
		t("un solo aviso", taken(), []);
		s.tr.remove(a.id);
		await settle();
		t("al quedar una, manda la nota", [s.tr.combatants[0].used, s.body()], [{ "entries.0": 2 }, "entries.0: 2"]);
		t("con aviso", taken().filter((x) => x.includes("nota")), ["Muriel 2 vuelve a usar los usos de su nota"]);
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
		s.tr.insert([1, 2].map((i) => ({ id: `n${i}`, name: `M${i}`, initiative: 1, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], statblock: "m.md" })), { replace: true, round: 1, currentId: null });
		await settle();
		t("dos a la vez: la primera empieza con lo de la nota", s.tr.combatants.map((x) => x.used ?? null), [{ "entries.0": 1 }, null]);
	}
	{
		const s = setup({ "m.md": { fm: pc, text: block("entries.0: 1") }, "s.md": { fm: pc, text: "Sin bloque" } });
		const c = (id: string, statblock: string, o: object = {}): Combatant => ({ id, name: id, initiative: 1, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], statblock, used: { "entries.0": 2 }, ...o });
		const list = [c("a", "m.md"), c("b", "s.md")];
		await s.uses.load(list);
		t("encuentro guardado: en la nota, si tiene bloque", list.map((x) => s.uses.inNote(x, list)), [true, false]);
		t("con cantidad o repetido, los suyos", [s.uses.inNote(c("a", "m.md", { count: 3 }), []), s.uses.inNote(list[0], [list[0], c("d", "m.md")])], [false, false]);
		const use = { hp: true, maxHp: true, tempHp: true, conditions: true, notes: true, initiative: true, used: true };
		const enc = { name: "E", round: 1, currentId: null, marks: use, combatants: list };
		const r = encounterCombatants(enc as never, [], { use, replace: true } as unknown as EncounterLoadOptions, { statsOf: () => null, usesInNote: (x) => s.uses.inNote(x, list) });
		t("al cargar, los del encuentro no se usan", r.combatants.map((x) => x.used ?? null), [null, { "entries.0": 2 }]);
	}
})();
