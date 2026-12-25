// 1.10, paso 11c.7a (maqueta del 11c.7, §1): «En la tabla de armas» en cada ataque, «Ataques» y «Trucos» en la tabla,
// las propiedades de cada ataque y la maestría del arma al añadirla.
import assert from "node:assert/strict";
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { attackInTableByDefault, statblockLayout } from "../src/statblock/layout";
import { cleanValue } from "../src/statblock/notes";
import { equipmentOf } from "../src/statblock/equipment";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { fillAttackFrom, WEAPONS } from "../src/statblock/weapons";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const scores = { str: 16, dex: 14 };
const weapon = (id: string, extra: Record<string, unknown> = {}) => {
	const a: Record<string, unknown> = {};
	fillAttackFrom(a, WEAPONS[id], scores, true);
	return { ...a, ...extra };
};
const claw = (extra: Record<string, unknown> = {}) => ({ kind: "melee", ability: "str", damage: [{ parts: [{ dice: "1d4", mod: true, type: "slashing" }] }], ...extra });
const layoutOf = (entries: unknown[], table: Record<string, unknown> = {}) =>
	statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", str: 16, dex: 14, pb: 2, entries }, "X"), {
		template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "actions" }, { type: "section", field: "legendary_actions" }, { type: "weaponTable", ...table }] as StatblockTemplate["blocks"] },
		catalog,
	});
const tableNames = (l: ReturnType<typeof layoutOf>) => l.weaponTable?.filter((r) => r.kind !== "cantrip").map((r) => r.name);
const sectionNames = (l: ReturnType<typeof layoutOf>, key = "actions") => l.sections.find((s) => s.key === key)?.entries.map((e) => e.name);

// ---------- «En la tabla de armas» ----------
{
	const entries = [
		{ name: "{@weapon Lanza}", kind: "actions", attack: weapon("spear") },
		{ name: "{@weapon Daga}", kind: "actions", attack: weapon("dagger", { weapon_table: false }) },
		{ name: "Garra", kind: "actions", attack: claw() },
		{ name: "Mordisco", kind: "actions", attack: claw({ weapon_table: true }) },
		{ name: "Coletazo", kind: "legendary_actions", attack: claw({ weapon_table: true }) },
		{ name: "Golpe sin armas", kind: "actions", attack: claw() },
	];
	const l = layoutOf(entries);
	t("sin marcar, las armas y el Golpe sin armas; marcados, también los demás (y los legendarios)", tableNames(l), ["{@weapon Lanza}", "Mordisco", "Coletazo", "Golpe sin armas"]);
	t("desmarcada, el arma se queda en su sección; los demás dejan la suya", [sectionNames(l), sectionNames(l, "legendary_actions")], [["{@weapon Daga}", "Garra"], undefined]);
	const read = readStatblock({ statblock: "dnd5e-2024", name: "X", entries }, "X").entries;
	t("lo que sale sin cambiarla (para la casilla del formulario)", read.map((e) => attackInTableByDefault(e, equipmentOf(catalog))), [true, true, false, false, false, true]);
	t("se lee `weapon_table` (también `false`)", read.map((e) => e.attack?.weapon_table), [undefined, false, undefined, true, true, undefined]);
}

// ---------- «Ataques» y «Trucos» en la plantilla ----------
{
	const entries = [{ name: "{@weapon Lanza}", kind: "actions", attack: weapon("spear") }];
	const off = layoutOf(entries, { attacks: false, cantrips: true });
	t("con «Ataques» apagado, ningún ataque sale de su sección", sectionNames(off), ["{@weapon Lanza}"]);
	t("plantilla: «Ataques» se guarda apagado; «Otros ataques» ya no se lee", normalizeTemplate({ name: "T", blocks: [{ type: "weaponTable", attacks: false, otherAttacks: true }] })?.blocks, [{ type: "weaponTable", attacks: false }]);
	const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("editor: «Ataques», encendido por defecto, y sin «Otros ataques»", [options.includes('toggle(opt("weaponTableAttacks"), "attacks", true, opt("weaponTableAttacksDesc"));'), options.includes("otherAttacks")], [true, false]);
	const render = readFileSync("src/statblock/render.ts", "utf8");
	t("dibujo: los ataques con «Ataques»; los trucos con «Trucos»", render.includes('(r.kind !== "cantrip" && b.attacks !== false) || (r.kind === "cantrip" && b.cantrips)'), true);
}

// ---------- Propiedades de cada ataque ----------
{
	const notes = (attack: Record<string, unknown>, name = "{@weapon Bastón}") =>
		layoutOf([{ name, kind: "actions", attack }]).weaponTable?.[0].notes.filter((n) => n.key === "properties").map((n) => n.text);
	t("sin escribir, las del arma", notes(weapon("quarterstaff")), ["{@property versatile|Versátil} (1d8)"]);
	t("vacías, ninguna (Danavar: el Bastón con Shillelagh, sin Versátil)", notes(weapon("quarterstaff", { properties: [] })), []);
	t("otras, con el detalle solo si el arma la tiene; un texto propio, tal cual", notes(weapon("quarterstaff", { properties: ["light", "versatile", "Mágica"] })), [
		"{@property light|Ligera}, {@property versatile|Versátil} (1d8), Mágica",
	]);
	// El detalle, del ataque (pedido al probarlo): el rango y el dado «a dos manos»; sin ellos, del arma.
	t("munición: el rango del ataque, con la munición del arma", notes(weapon("longbow", { range: "200/800" }), "{@weapon Arco largo}")?.[0]?.split(", ")[0], "{@property ammunition|Munición} (200/800; flecha)");
	t("arrojadiza: el rango tras el alcance («5, 30/90»)", notes(weapon("spear", { range: "5, 30/90" }), "{@weapon Lanza}")?.[0]?.split(", ")[0], "{@property thrown|Arrojadiza} (30/90)");
	t("arrojadiza en un ataque que no es un arma: su rango", notes(claw({ kind: "both", range: "5, 30/120", properties: ["thrown"], weapon_table: true }), "Hacha de fuego"), ["{@property thrown|Arrojadiza} (30/120)"]);
	t("arrojadiza cuerpo a cuerpo: la del arma", notes(weapon("spear", { kind: "melee", range: "5" }), "{@weapon Lanza}")?.[0]?.split(", ")[0], "{@property thrown|Arrojadiza} (20/60)");
	const staff = (damage: unknown[]) => notes(weapon("quarterstaff", { damage }));
	const part = (dice: string, text?: string) => ({ parts: [{ dice, mod: true, type: "bludgeoning", ...(text ? { text } : {}) }] });
	t("versátil: el dado «a dos manos» del ataque", staff([part("1d6"), part("1d10", "a dos manos")]), ["{@property versatile|Versátil} (1d10)"]);
	t("versátil: con más daños alternativos, el que dice «a dos manos»", staff([part("1d6"), part("2d6", "si arde"), part("1d12", "A dos manos")]), ["{@property versatile|Versátil} (1d12)"]);
	t("versátil: en inglés también", staff([part("1d6"), part("1d10", "if used with two hands")]), ["{@property versatile|Versátil} (1d10)"]);
	t("versátil: sin daño «a dos manos», el del arma", staff([part("1d6")]), ["{@property versatile|Versátil} (1d8)"]);
	t("versátil en un ataque que no es un arma, sin daño «a dos manos»: sin detalle", notes(claw({ properties: ["versatile"], weapon_table: true }), "Garra"), ["{@property versatile|Versátil}"]);
	const read = readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ name: "B", kind: "actions", attack: { kind: "melee", properties: [] } }] }, "X").entries[0].attack;
	t("se lee `properties: []`", read?.properties, []);
	t("al guardar, se quedan `weapon_table: false` y `properties: []`", cleanValue({ attack: { kind: "melee", weapon_table: false, properties: [], spell: false } }), { attack: { kind: "melee", weapon_table: false, properties: [] } });
}

// ---------- Las notas en la plantilla (pedido al probarlo: como «Efecto» de la tabla de conjuros) ----------
{
	const norm = (notes: unknown) => (normalizeTemplate({ name: "T", blocks: [{ type: "weaponTable", notes }] })?.blocks[0] as { notes?: unknown }).notes;
	t("por defecto, nada", norm([]), undefined);
	t("en otro orden y con «No»: la lista entera; las desconocidas, no; las que faltan, detrás", norm([{ key: "text", show: "always" }, { key: "x", show: "always" }, { key: "before", show: "never" }, { key: "properties", show: "fallback" }, { key: "text", show: "never" }]), [
		{ key: "text", show: "always" },
		{ key: "before", show: "never" },
		{ key: "properties", show: "fallback" },
		...["altBonus", "distance", "targets", "save", "and"].map((key) => ({ key, show: "always" })),
	]);
	const draw = async (notes?: unknown[]) => {
		const el = dom.window.document.createElement("div");
		const entries = [{ name: "{@weapon Lanza}", kind: "actions", text: "Detrás.", attack: weapon("spear", { before: "Antes:" }) }];
		await renderStatblock({} as never, el, layoutOf(entries, notes ? { notes: norm(notes) } : {}), "x.md", {} as never, 1);
		return el.querySelector(".strakes-stat-weapon-table td.is-notes")?.textContent;
	};
	void (async () => {
		t("dibujo: todas, en su orden", await draw(), "Antes:; {@property thrown|Arrojadiza} (20/60), {@property versatile|Versátil} (1d8); Detrás.");
		t("dibujo: en otro orden, sin las de «No»", await draw([{ key: "text", show: "always" }, { key: "before", show: "never" }]), "Detrás.; {@property thrown|Arrojadiza} (20/60), {@property versatile|Versátil} (1d8)");
		t("dibujo: «Si no hay nada antes», solo si no salió otra", [await draw([{ key: "text", show: "always" }, { key: "properties", show: "fallback" }]), await draw([{ key: "and", show: "always" }, { key: "properties", show: "fallback" }, { key: "text", show: "fallback" }, { key: "before", show: "never" }])], [
			"Detrás.; Antes:",
			"{@property thrown|Arrojadiza} (20/60), {@property versatile|Versátil} (1d8)",
		]);
	})();
	const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("editor: la misma lista que «Salvación» y «Efecto»", options.includes("showList(weaponNoteItems(b), WEAPON_NOTE_ITEMS,") && options.includes("showList(cellItems(b, c), TABLE_CELLS[c],"), true);
}

// ---------- Formulario ----------
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("la casilla, en la fila de Sección y Origen, solo en un ataque", form.includes('if (!intro && type === "attack") weaponTableCheck(where, e);'), true);
	t("solo se guarda si se cambia", form.includes("(v) => (v === byDefault() ? delete a.weapon_table : (a.weapon_table = v)),"), true);
	t("sin una tabla de armas con «Ataques» en la plantilla, ni la casilla ni las propiedades", /if \(!tableShowsAttacks \|\| !isObj\(a\)\) return;/.test(form) && form.includes("if (inTable && !Array.isArray(a.properties))"), true);
	t("«Añadir propiedades», con las del arma", form.includes("a.properties = (weapon?.properties ?? []).filter((p) => visible.has(p));"), true);
	t("«Añadir maestría», con la del arma si no está oculta (punto 12)", form.includes("a.mastery = own && allMasteries(settings).some((m) => m.id === own) ? [own] : [];"), true);
	const css = readFileSync("src/styles.css", "utf8");
	t("pegada a la derecha", css.includes(".strakes-f-where > .strakes-f-push-end {\n\tmargin-inline-start: auto;"), true);
}

void test("12b: la tabla de armas, sin las columnas que quite la plantilla", async () => {
	const draw = async (table: Record<string, unknown>) => {
		const el = dom.window.document.createElement("div");
		await renderStatblock({} as never, el, layoutOf([{ name: "{@weapon Lanza}", kind: "actions", attack: weapon("spear", { mastery: ["sap"] }) }], table), "x.md", {} as never, 1);
		const tb = el.querySelector(".strakes-stat-weapon-table") as Element;
		return [[...tb.querySelectorAll("th")].map((x) => x.className), tb.querySelectorAll("tbody td").length, tb.className.replace("strakes-stat-data-table strakes-stat-weapon-table", "").trim()];
	};
	assert.deepEqual(await draw({}), [["is-name", "is-bonus", "is-damage", "is-notes", "is-mastery"], 5, ""]);
	assert.deepEqual(await draw({ hide: ["mastery"] }), [["is-name", "is-bonus", "is-damage", "is-notes"], 4, ""]);
	assert.deepEqual(await draw({ hide: ["notes", "mastery"] }), [["is-name", "is-bonus", "is-damage"], 3, "is-damage-free"]);
	assert.deepEqual(await draw({ hide: ["bonus", "damage", "notes", "mastery"] }), [["is-name"], 1, "is-name-free"]);
});
