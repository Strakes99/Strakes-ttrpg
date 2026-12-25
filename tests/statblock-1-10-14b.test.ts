// 1.10, revisión del paso 14b: lo que se arregló y se puede probar sin Obsidian.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { TFile } from "obsidian";
import { NoteProps } from "../src/initiative/noteProps";
import { CreatureIndex } from "../src/links/linkResolve";
import type StrakesTTRPG from "../src/main";
import { readSpell, SPELL_KEYS } from "../src/spells/data";
import { readStatblock } from "../src/statblock/data";
import { allWeapons, findWeapon } from "../src/statblock/equipment";
import { statblockLayout } from "../src/statblock/layout";
import { cleanDraft, draftFromFrontmatter, migrateNotes, STATBLOCK_KEYS } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE, normalizeUserTemplates, StatblockTemplate } from "../src/statblock/template";
import { removeMove, replayMoves, reverseMove, swapMove, UsedMove } from "../src/statblock/uses";
import { setLocale, t } from "./helpers";

const { keepTyped } = require("../src/initiative/InitiativeView") as typeof import("../src/initiative/InitiativeView");

setLocale("es");
Object.defineProperty(globalThis, "Event", { value: dom.window.Event, configurable: true, writable: true });

// ---------- F1: el formulario guarda todo lo que lee la hoja ----------
{
	const readBy = (read: (fm: Record<string, unknown>) => unknown) => {
		const keys = new Set<string>();
		read(new Proxy({}, { get: (_o, k) => (typeof k === "string" && keys.add(k), undefined) }));
		return [...keys];
	};
	const missing = (keys: string[], known: readonly string[]) => keys.filter((k) => !known.includes(k));
	t("F1: ninguna propiedad que lea la hoja falta en el formulario", missing(readBy((fm) => readStatblock(fm, "X")), STATBLOCK_KEYS), []);
	t("F1: ni en el de los conjuros", missing(readBy((fm) => readSpell(fm, "X")), SPELL_KEYS), []);
	const fm = { statblock: "dnd5e-2024", saves_bonus: 1, save_advantage: { con: "advantage" }, concentration_shown: false, skill_bonus: { stealth: "wis" }, initiative_advantage: "advantage" };
	t("F1: ida y vuelta, también la concentración sin mostrar", Object.keys(cleanDraft(draftFromFrontmatter(fm))).sort(), Object.keys(fm).sort());
	t("F1: lo demás a `false` se sigue quitando", cleanDraft({ statblock: "x", lair: false }), { statblock: "x" });
}

// ---------- F4: deshacer un movimiento de lo gastado, con lo marcado después ----------
{
	const map = (o: Record<string, number>) => new Map(Object.entries(o));
	const obj = (m: Map<string, number>) => Object.fromEntries([...m].sort(([a], [b]) => a.localeCompare(b)));
	const removed: UsedMove = { list: "entries", move: removeMove(1), before: "entries.0: 1\nentries.1: 3\nentries.2: 1\nhp: 40", after: "" };
	// Después de quitar la entrada 1: daño, y otra casilla en la que ahora es la 1.
	const now = map({ "entries.0": 1, "entries.1": 2, hp: 25, inspiration: 1 });
	const undone = replayMoves(now, [removed], true);
	t("F4: deshacer devuelve lo de la entrada quitada, y lo marcado después sigue, en su entrada", obj(undone), { "entries.0": 1, "entries.1": 3, "entries.2": 2, hp: 25, inspiration: 1 });
	t("F4: rehacer, igual", obj(replayMoves(undone, [removed], false)), obj(now));
	const swap: UsedMove = { list: "entries", move: swapMove(0, 1), before: "", after: "" };
	t("F4: varios movimientos en un paso, del último al primero", obj(replayMoves(replayMoves(map({ "entries.0": 1, "entries.2": 2 }), [swap, removed], false), [swap, { ...removed, before: "entries.1: 1\nentries.2: 2" }], true)), { "entries.0": 1, "entries.2": 2 });
	t("F4: lo contrario de añadir dos en la 1", [0, 1, 2, 3].map(reverseMove((x) => (x >= 1 ? x + 2 : x))), [0, null, null, 1]);
}

// ---------- F8 y F9: la tabla de armas y el texto de las opciones ----------
{
	const entries = [
		{ name: "Garra", kind: "actions", attack: { kind: "melee", ability: "str", range: "5", before: "Si {@name} ve,", and: ", y el objetivo ve a {@name}", weapon_table: true, damage: [{ parts: [{ dice: "1d4", mod: true, type: "slashing" }] }] } },
		{ name: "Maniobras", kind: "actions", text: "X", options: { title: "Maniobras", items: [{ name: "Finta", chosen: true, text: "La finta de {@name}." }] } },
	];
	const l = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "Ogro", str: 16, pb: 2, entries }, "X"), {
		template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "actions" }, { type: "weaponTable" }] as StatblockTemplate["blocks"] },
		catalog: { customConditions: [], conditionOverrides: {} },
	});
	const notes = l.weaponTable?.[0].notes.filter((n) => n.key === "before" || n.key === "and").map((n) => n.text);
	t("F8, F9: las notas de la tabla de armas, con el nombre y sin puntuación suelta", notes, ["Si el ogro ve,", "y el objetivo ve al ogro"]);
	t("F8: el texto de una opción, con el nombre", [JSON.stringify(l).includes("La finta del ogro."), JSON.stringify(l).includes("{@name}")], [true, false]);
}

// ---------- V1: lo escrito a medias en el tracker, y cuándo se redibuja ----------
{
	const doc = dom.window.document;
	const make = () => {
		const el = doc.body.appendChild(doc.createElement("input"));
		const saved: string[] = [];
		el.addEventListener("change", () => {
			delete el.dataset.typing;
			saved.push(el.value);
		});
		keepTyped(el, "31");
		return { el, saved };
	};
	const a = make();
	a.el.dispatchEvent(new dom.window.Event("blur"));
	a.el.dispatchEvent(new dom.window.Event("blur"));
	t("V1: lo escrito se conserva y, al salir del campo, se guarda una vez", [a.el.value, a.saved], ["31", ["31"]]);
	const b = make();
	b.el.dispatchEvent(new dom.window.Event("change"));
	b.el.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "Enter" }));
	t("V1: si ya lo guardó el navegador, no se repite", b.saved, ["31"]);
	const c = make();
	c.el.remove();
	c.el.dispatchEvent(new dom.window.Event("blur"));
	t("V1: ni al quitarlo para redibujar", c.saved, []);

	const file = Object.assign(new TFile(), { path: "a.md" });
	const props = new NoteProps({ metadataCache: { getCache: () => ({ frontmatter: { hp: 10 } }) } } as never);
	props.learn([{ statblock: "a.md" } as never]);
	t("V1: solo cuentan las propiedades: el bloque, no", [props.changed(file, { hp: 10 }), props.changed(file, { hp: 12 }), props.changed(file, { hp: 12 })], [false, true, false]);
}

// ---------- V3: los índices ----------
{
	const make = (path: string, fm: Record<string, unknown>) => ({ file: Object.assign(new TFile(), { path, basename: path.replace(".md", "") }), fm });
	const notes = [make("Zorro.md", { statblock: "x", name: "Zorro" }), make("Diario.md", {}), make("Ogro.md", { statblock: "x", name: "Ogro" })];
	let reads = 0;
	const settings = { statblockPrefix: "", pcPrefix: "", statblockSuffix: "", spellPrefix: "", spellSuffix: "" };
	const app = {
		vault: { getMarkdownFiles: () => (reads++, notes.map((n) => n.file)) },
		metadataCache: { getFileCache: (f: TFile) => ({ frontmatter: notes.find((n) => n.file === f)?.fm }) },
	};
	const index = new CreatureIndex({ app, settings } as unknown as StrakesTTRPG);
	const names = () => index.notes().map((n) => n.name);
	const change = (i: number, fm: Record<string, unknown>) => {
		notes[i].fm = fm;
		index.noteChanged(notes[i].file, fm);
		return [names(), reads];
	};
	t("V3: por orden de ruta", names(), ["Ogro", "Zorro"]);
	t("V3: otra nota, o la misma sin cambiar su nombre: no se rehace", [change(1, { tags: "x" }), change(2, { statblock: "x", name: "Ogro", hp: 3 })], [[["Ogro", "Zorro"], 1], [["Ogro", "Zorro"], 1]]);
	t("V3: otro nombre, una que empieza a serlo y una que deja de serlo", [change(2, { statblock: "x", name: "Oni" }), change(1, { statblock: "x", name: "Drow" }), change(0, {})], [[["Oni", "Zorro"], 2], [["Drow", "Oni", "Zorro"], 3], [["Drow", "Oni"], 4]]);
	const drow = notes.splice(1, 1)[0];
	index.noteMoved(notes[0].file);
	index.notes();
	const same = reads;
	index.noteMoved(drow.file);
	t("V3: borrar una de las suyas, sí; una que no lo es, no", [same, names(), reads], [4, ["Oni"], 5]);
	settings.statblockPrefix = "O";
	t("V3: con otro prefijo, los nombres de las notas cambian", [index.find("gro")?.path, reads], ["Ogro.md", 6]);
}

// ---------- V6: buscar un arma sin copiar el catálogo ----------
{
	const catalog = {
		weaponOverrides: { longsword: { name: "Tizona" }, club: { hidden: true }, dagger: { data: { ...allWeapons(empty()).find((w) => w.id === "dagger")!, damage: "1d6" } } },
		customWeapons: [{ ...allWeapons(empty())[0], id: "custom-1", name: "Garrote" }],
		armorOverrides: {}, customArmors: [], masteryOverrides: {}, customMasteries: [], propertyOverrides: {}, customProperties: [],
	} as unknown as Parameters<typeof findWeapon>[1];
	const hit = (n: string) => ((h) => h && [h.info.id, h.info.name, h.info.custom, h.info.hidden, h.plural])(findWeapon(n, catalog));
	t("V6: renombrada (por el nombre nuevo y por el suyo), en plural, oculta y con una propia de su nombre, por id", [hit("tizona"), hit("Longsword"), hit("Espadas Largas"), hit("Garrote"), hit("club"), hit("CUSTOM-1"), hit("nada")], [
		["longsword", "Tizona", false, false, false],
		["longsword", "Tizona", false, false, false],
		["longsword", "Tizona", false, false, true],
		["custom-1", "Garrote", true, false, false],
		["club", "Garrote", false, true, false],
		["custom-1", "Garrote", true, false, false],
		null,
	]);
	t("V6: con sus datos cambiados, como en el catálogo", findWeapon("Daga", catalog)?.info, allWeapons(catalog).find((w) => w.id === "dagger"));
}
function empty() {
	return { weaponOverrides: {}, customWeapons: [], armorOverrides: {}, customArmors: [], masteryOverrides: {}, customMasteries: [], propertyOverrides: {}, customProperties: [] };
}

// ---------- C1 y C2: las plantillas de la 1.9.3 ----------
{
	const [old, chosen] = normalizeUserTemplates([
		{ id: "a", name: "A", kind: "spell", columns: 1, metric: true, blocks: [{ type: "property", field: "range", withArea: false }, { type: "property", field: "duration", withArea: false }] },
		{ id: "b", name: "B", columns: 1, metric: true, distanceUnit: "meters", alsoUnits: ["feet"], blocks: [] },
	]);
	t("C1, C2: «También en metros» y «Área» apagada, con las opciones de ahora", [old.alsoUnits, old.blocks, "metric" in old], [["meters"], [{ type: "property", field: "range", rangeArea: "none" }, { type: "property", field: "duration" }], false]);
	t("C1: lo elegido en la 1.10 manda", [chosen.distanceUnit, chosen.alsoUnits], ["meters", ["feet"]]);
	t("C1: sin ella, solo pies", normalizeUserTemplates([{ id: "a", name: "A", columns: 1, metric: false, blocks: [] }])[0].alsoUnits, undefined);
}

// ---------- V7: las notas de antes, de una vez ----------
void (async () => {
	const old = { statblock: "dnd5e-2024", entries: [{ name: "A", kind: "actions", uses: 4 }, { name: "B", kind: "legendary_actions" }], legendary_uses: 2 };
	const notes = [old, { statblock: "dnd5e-2024", entries: [{ name: "A", kind: "actions" }] }, { tags: ["x"] }].map((fm, i) => ({ file: Object.assign(new TFile(), { path: `${i}.md` }), fm: structuredClone(fm) as Record<string, unknown> }));
	const of = (f: TFile) => notes.find((n) => n.file === f)!;
	let writes = 0;
	let body = "legendary: 1";
	const app = {
		vault: { getMarkdownFiles: () => notes.map((n) => n.file), process: (_f: unknown, fn: (s: string) => string) => Promise.resolve((body = fn(`\`\`\`strakes-statblock\n${body}\n\`\`\``).split("\n")[1])) },
		workspace: { getLeavesOfType: () => [] },
		metadataCache: { getFileCache: (f: TFile) => ({ frontmatter: of(f).fm }) },
		fileManager: { processFrontMatter: (f: TFile, fn: (fm: unknown) => void) => Promise.resolve((writes++, fn(of(f).fm))) },
	};
	const changed = await migrateNotes({ app } as unknown as StrakesTTRPG, { recovery: true, intro: true });
	t("V7: las dos partes en una sola escritura, y solo en las que lo necesitan", [changed, writes, notes[0].fm.entries, body], [
		{ recovery: 1, intro: 1 },
		1,
		[{ name: "A", kind: "actions", uses: 4, recovery: ["day"] }, { name: "B", kind: "legendary_actions" }, { kind: "legendary_actions", intro: true, uses: 2 }],
		"entries.2: 1",
	]);
})();

// ---------- Tienda ----------
{
	const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[^]*?\*\//g, "");
	t("T6: sin `:has()` en los estilos", css.includes(":has("), false);
}
