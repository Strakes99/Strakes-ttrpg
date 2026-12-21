// 1.10, paso 11b: «Tabla de armas» (maqueta 15.3): plantilla, filas, fuera de su sección y dibujo.
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { templateUsage } from "../src/statblock/formVisibility";
import { newBlock } from "../src/statblock/templateEdit";
import { fillAttackFrom, WEAPONS } from "../src/statblock/weapons";
import { splitLinkTags } from "../src/links/linkTags";
import { readSpell, Spell } from "../src/spells/data";
import { spellRowFor } from "../src/spells/layout";
import { setMark } from "../src/statblock/prepare";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
// El símbolo de una marca va unido a su nombre con U+2060 (sin anchura; 11c.6): aquí, como el espacio que se ve.
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\s\u2060]+/g, " ").trim() ?? null;

// Magnus King (maqueta 15): Fue 17, Des 12, nivel 5 (BC +3).
const scores = { str: 17, dex: 12 };
const weaponAttack = (id: string, extra: Record<string, unknown> = {}) => {
	const a: Record<string, unknown> = {};
	fillAttackFrom(a, WEAPONS[id], scores, true);
	return { ...a, ...extra };
};
const entries = [
	{ name: "{@weapon Espada Corta}", kind: "actions", attack: weaponAttack("shortsword", { mastery: ["vex"], mastery_ready: true }) },
	{ name: "{@weapon Lanza}", kind: "actions", attack: weaponAttack("spear", { mastery: ["sap"], mastery_ready: true }) },
	{ name: "{@weapon Arco Corto}", kind: "actions", attack: weaponAttack("shortbow", { mastery: ["vex"], mastery_ready: true }) },
	{ name: "{@weapon Dagger|Daga de Plata}", kind: "actions", attack: weaponAttack("dagger", { magic: 1, mastery: ["nick"] }), text: "Plata: ==vs. licántropos==." },
	{ name: "Golpe sin armas", kind: "actions", attack: { kind: "melee", ability: "str", range: "5", damage: [{ parts: [{ dice: "1", mod: true, type: "bludgeoning" }] }] } },
	{ name: "Garra", kind: "actions", attack: { kind: "melee", ability: "str", damage: [{ parts: [{ dice: "1d4", mod: true, type: "slashing" }] }] } },
	{ name: "Golpe sin armas", kind: "bonus_actions", attack: { kind: "melee", ability: "str", damage: [{ parts: [{ dice: "1d4", type: "bludgeoning" }] }] } },
	{ name: "Mordisco legendario", kind: "legendary_actions", attack: { kind: "melee", ability: "str", damage: [{ parts: [{ dice: "1d6", type: "piercing" }] }] } },
	{ name: "Furia", kind: "bonus_actions", text: "Entra en furia." },
];
const notes: Record<string, Record<string, unknown>> = {
	"Descarga de Fuego": { spell: "dnd5e-2024", level: 0, attack: "ranged", casting_time: { unit: "action" }, range: { type: "distance", amount: 120 }, damage: [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d10" }] }] },
	Guía: { spell: "dnd5e-2024", level: 0, casting_time: { unit: "action" }, range: { type: "touch" } },
};
const spellRow = spellRowFor({ read: (name: string): Spell | undefined => (notes[name] ? readSpell(notes[name], name) : undefined) });
const caster = { name: "Conjuros", ability: "int", levels: [{ level: 0, spells: [{ spell: "{@spell Descarga de Fuego}", prepared: true }, { spell: "{@spell Guía}", prepared: true }, "{@spell Rayo de Escarcha}"] }] };
const note = { statblock: "dnd5e-2024", name: "Magnus", pc: true, classes: [{ class: "Guerrero", level: 5 }], str: 17, dex: 12, int: 14, entries, spellcasting: [caster] };
const sections = [
	{ type: "section", field: "actions" },
	{ type: "section", field: "bonus_actions" },
	{ type: "section", field: "legendary_actions" },
];
const layoutOf = (table: Record<string, unknown> = {}, more: unknown[] = []) =>
	statblockLayout(readStatblock(note, "Magnus"), { template: { ...BUILTIN_TEMPLATE, blocks: [...sections, { type: "weaponTable", ...table }, ...more] as StatblockTemplate["blocks"] }, catalog, spellRow });
async function draw(table: Record<string, unknown> = {}): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layoutOf(table), "x.md", {} as never, 1, undefined, true);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const rows = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-weapon-table tbody tr")).map((r) => Array.from(r.querySelectorAll("td")).map(text));

void (async () => {
	// Plantilla.
	t("plantilla: opciones", normalizeTemplate({ name: "T", blocks: [{ type: "weaponTable", title: "Armas", otherAttacks: true, cantrips: true, x: 1 }, { type: "weaponTable", cantrips: "sí" }] })?.blocks, [
		{ type: "weaponTable", otherAttacks: true, cantrips: true, title: "Armas" },
		{ type: "weaponTable" },
	]);
	t("plantilla: bloque nuevo", newBlock("weaponTable", []), { type: "weaponTable" });
	t("plantilla: con los trucos, muestra los conjuros en el formulario", [templateUsage({ blocks: [{ type: "weaponTable" }] }).sections.has("spellcasting"), templateUsage({ blocks: [{ type: "weaponTable", cantrips: true }] }).sections.has("spellcasting")], [false, true]);
	t("{@property} es una marca de enlace", splitLinkTags("{@property thrown|Arrojadiza} (20/60)"), [{ kind: "property", name: "thrown", display: "Arrojadiza", raw: "{@property thrown|Arrojadiza}" }, " (20/60)"]);

	// Filas.
	const lay = layoutOf();
	const byName = (n: string) => lay.weaponTable?.find((r) => r.name === n);
	t("filas: las armas, los demás ataques de Acciones y los trucos con ataque, en orden", lay.weaponTable?.map((r) => [r.kind, r.name]), [
		["weapon", "{@weapon Espada Corta}"],
		["weapon", "{@weapon Lanza}"],
		["weapon", "{@weapon Arco Corto}"],
		["weapon", "{@weapon Dagger|Daga de Plata}"],
		["unarmed", "Golpe sin armas"],
		["other", "Garra"],
		["cantrip", "{@spell Descarga de Fuego}"],
	]);
	t("fila: bonificador", lay.weaponTable?.map((r) => r.bonus), ["+6", "+6", "+4", "+7", "+6", "+6", "+5"]);
	t("fila: daño con el modificador y el tipo; el versátil sin repetir el tipo", byName("{@weapon Lanza}")?.damage, [
		{ text: "1d6 + 3 perforante", damage: "physical" },
		{ text: " o " },
		{ text: "1d8 + 3 a dos manos", damage: "physical" },
	]);
	t("fila: mágico en el daño; dados fijos", [byName("{@weapon Dagger|Daga de Plata}")?.damage[0].text, byName("Golpe sin armas")?.damage[0].text], ["1d4 + 4 perforante", "4 contundente"]);
	const joined = (name: string) => byName(name)?.notes.map((x) => x.text).join("; ");
	t("fila: propiedades con su detalle y el texto de la entrada", [joined("{@weapon Lanza}"), joined("{@weapon Arco Corto}"), joined("{@weapon Dagger|Daga de Plata}")], [
		"{@property thrown|Arrojadiza} (20/60), {@property versatile|Versátil} (1d8)",
		"{@property ammunition|Munición} (80/320; flecha), {@property two_handed|A dos manos}",
		"{@property finesse|Sutil}, {@property light|Ligera}, {@property thrown|Arrojadiza} (20/60); Plata: ==vs. licántropos==.",
	]);
	t("fila: maestría de cada ataque, preparada o no, con dónde se marca (11c.3h2: la del ataque)", [byName("{@weapon Lanza}")?.mastery, byName("{@weapon Dagger|Daga de Plata}")?.mastery, byName("Golpe sin armas")?.mastery], [
		{ link: "{@mastery sap|Debilitar}", on: true, ref: { kind: "mastery", list: "entries", entry: 1 } },
		{ link: "{@mastery nick|Mellar}", on: false, ref: { kind: "mastery", list: "entries", entry: 3 } },
		undefined,
	]);
	t("fila: en una criatura, sin «Preparada» (11c.3h2)", statblockLayout(readStatblock({ ...note, pc: false }, "M"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable" }] }, catalog }).weaponTable?.find((r) => r.name === "{@weapon Lanza}")?.mastery, { link: "{@mastery sap|Debilitar}", ref: { kind: "mastery", list: "entries", entry: 1 } });
	const fm = { entries: [{ name: "{@weapon Lanza}", attack: { kind: "melee" } }, { name: "Nota" }] };
	t("nota: marcar la maestría de un ataque", [setMark(fm, { kind: "mastery", list: "entries", entry: 0 }, true), fm.entries[0].attack], [true, { kind: "melee", mastery_ready: true }]);
	t("nota: quitarla borra la clave", [setMark(fm, { kind: "mastery", list: "entries", entry: 0 }, false), fm.entries[0].attack], [true, { kind: "melee" }]);
	t("nota: sin cambios o sin ataque, nada", [setMark(fm, { kind: "mastery", list: "entries", entry: 0 }, false), setMark(fm, { kind: "mastery", list: "entries", entry: 1 }, true)], [false, false]);
	t("fila: el truco sube al nivel 5, con el alcance en notas", [byName("{@spell Descarga de Fuego}")?.damage, byName("{@spell Descarga de Fuego}")?.notes], [[{ text: "2d10 de fuego", damage: "fire" }], [{ key: "distance", text: "Alcance: 120 pies" }]]);
	// Una lista sin característica (la de un PJ) usa la del primer bloque que la tenga; el truco repetido va una vez.
	const list = { name: "Lista de Hechizos", levels: [{ level: 0, spells: [{ spell: "{@spell Descarga de Fuego}", prepared: true }] }] };
	const withList = (blocks: unknown[]) =>
		statblockLayout(readStatblock({ ...note, spellcasting: blocks }, "Magnus"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable", cantrips: true }] as StatblockTemplate["blocks"] }, catalog, spellRow }).weaponTable?.filter((r) => r.kind === "cantrip").map((r) => [r.name, r.bonus]);
	t("truco: la lista sin característica usa la del primer bloque, y el repetido va una vez", withList([list, caster]), [["{@spell Descarga de Fuego}", "+5"]]);
	t("truco: también con la lista después", withList([caster, list]), [["{@spell Descarga de Fuego}", "+5"]]);
	t("truco: con otra característica en otro bloque, los dos", withList([caster, { ...list, ability: "dex" }]), [
		["{@spell Descarga de Fuego}", "+5"],
		["{@spell Descarga de Fuego}", "+4"],
	]);
	t("truco: sin ninguna característica, «—»", withList([list]), [["{@spell Descarga de Fuego}", "—"]]);
	t("fila: campo del formulario", [byName("{@weapon Lanza}")?.target, byName("{@spell Descarga de Fuego}")?.target], ["entry:entries:1", "spell:0:level:0"]);

	// Fuera de su sección: las armas siempre; los demás ataques, solo si un bloque los pide.
	const actions = (l: ReturnType<typeof layoutOf>) => l.sections.find((s) => s.key === "actions")?.entries.map((e) => e.name);
	t("sección: sin las armas ni el Golpe sin armas", actions(lay), ["Garra"]);
	t("sección: el Golpe sin armas de otra sección se queda", layoutOf().sections.find((s) => s.key === "bonus_actions")?.entries.map((e) => e.name), ["Golpe sin armas", "Furia"]);
	t("Golpe sin armas: también en inglés", statblockLayout(readStatblock({ ...note, entries: [{ ...entries[4], name: "Unarmed Strike" }] }, "M"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable" }] }, catalog }).weaponTable?.map((r) => r.kind), ["unarmed"]);
	t("sección: con «También los demás ataques», tampoco el resto", actions(layoutOf({ otherAttacks: true })), undefined);
	t("sección: los legendarios se quedan", layoutOf({ otherAttacks: true }).sections.find((s) => s.key === "legendary_actions")?.entries.length, 1);
	t("sin el bloque, todo como siempre", statblockLayout(readStatblock(note, "Magnus"), { template: BUILTIN_TEMPLATE, catalog, spellRow }).weaponTable, undefined);

	// Dibujo.
	const sheet = await draw();
	t("dibujo: cabecera, con Maestría", Array.from(sheet.querySelectorAll(".strakes-stat-weapon-table th")).map(text), ["Arma", "Ataque", "Daño", "Notas", "Maestría"]);
	t("dibujo: por defecto, las armas y el Golpe sin armas", rows(sheet).map((r) => r[0]), ["{@weapon Espada Corta}", "{@weapon Lanza}", "{@weapon Arco Corto}", "{@weapon Dagger|Daga de Plata}", "Golpe sin armas"]);
	t("dibujo: una fila", rows(sheet)[1], ["{@weapon Lanza}", "+6", "1d6 + 3 perforante o 1d8 + 3 a dos manos", "{@property thrown|Arrojadiza} (20/60), {@property versatile|Versátil} (1d8)", "● {@mastery sap|Debilitar}"]);
	// 11c.3c (D1): ○ / ● delante, en vez de una casilla; sin onMark, solo el símbolo.
	const symbols = Array.from(sheet.querySelectorAll(".strakes-stat-weapon-table td.is-mastery .strakes-stat-mark-symbol"));
	t("dibujo: el símbolo de cada arma, marcada o no; sin onMark, no se pulsa", [symbols.map(text), symbols.every((b) => b.tagName === "SPAN")], [["●", "●", "●", "○"], true]);
	t("dibujo: sin marcar, en gris", Array.from(sheet.querySelectorAll(".strakes-stat-weapon-table td.is-mastery span:not(.strakes-stat-mark-symbol)")).map((s) => s.className), ["", "", "", "strakes-stat-mastery-off"]);
	t("dibujo: un ataque sin maestría, «—»", rows(sheet)[4][4], "—");
	t("dibujo: el daño con su color", sheet.querySelector(".strakes-stat-weapon-table td.is-damage span")?.className.includes("is-physical"), true);
	t("dibujo: cada fila lleva a su entrada", Array.from(sheet.querySelectorAll(".strakes-stat-weapon-table tbody tr")).map((r) => r.getAttribute("data-sb-target")), ["entry:entries:0", "entry:entries:1", "entry:entries:2", "entry:entries:3", "entry:entries:4"]);
	const all = await draw({ otherAttacks: true, cantrips: true, title: "Armas" });
	t("dibujo: con las opciones, todas las filas; el título", [rows(all).length, text(all.querySelector(".strakes-stat-weapon-tables > .strakes-stat-section-title"))], [7, "Armas"]);
	const noMastery = await draw({});
	t("dibujo: comparte el estilo de tabla", noMastery.querySelector("table")?.className, "strakes-stat-data-table strakes-stat-weapon-table");
	const plain = dom.window.document.createElement("div");
	const unmarked = { ...note, entries: [{ name: "{@weapon Lanza}", kind: "actions", attack: weaponAttack("spear") }] };
	await renderStatblock({} as never, plain, statblockLayout(readStatblock(unmarked, "M"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable" }] }, catalog }), "x.md", {} as never, 1);
	t("dibujo: sin maestría en ningún ataque, sin su columna", Array.from(plain.querySelectorAll("th")).map(text), ["Arma", "Ataque", "Daño", "Notas"]);
})();
