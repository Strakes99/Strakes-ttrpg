// 1.10, paso 11c.5 (maqueta «Características con sus habilidades», aprobada el 2026-12-20): un recuadro por característica
// con su nombre, el número grande y el pequeño, la salvación y sus habilidades, con ○ ● ◉ (H1); en 1, 2 o 3 columnas (H2);
// con poco sitio, una (H5); con los estilos que ya hay (H6); las marcas no se pulsan (H7); solo en las de statblock (H8).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { AbilitySkillsBlock, Block, BUILTIN_TEMPLATE, normalizeTemplate } from "../src/statblock/template";
import { templateUsage } from "../src/statblock/formVisibility";
import { newBlock } from "../src/statblock/templateEdit";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createElement("p")).textContent = text;
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
// VD 2: BC +2. Int y Sab con competencia en la salvación; Naturaleza con competencia, Religión con pericia y Sigilo escrito.
const note = {
	statblock: "dnd5e-2024",
	name: "Druida",
	cr: "2",
	str: 10,
	dex: 14,
	con: 14,
	int: 12,
	wis: 16,
	cha: 8,
	save_proficiencies: ["int", "wis"],
	skill_proficiencies: { nature: "proficient", religion: "expertise" },
	skills: { stealth: 7 },
};
const tpl = (b: Partial<AbilitySkillsBlock> = {}) => ({ ...BUILTIN_TEMPLATE, blocks: [{ type: "abilitySkills", ...b } as Block] });
const layoutOf = (b: Partial<AbilitySkillsBlock> = {}, fm: Record<string, unknown> = note) => statblockLayout(readStatblock(fm, "Druida"), { template: tpl(b), catalog });

async function draw(b: Partial<AbilitySkillsBlock> = {}, fm: Record<string, unknown> = note): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layoutOf(b, fm), "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const text = (el: Element | null | undefined) => el?.textContent ?? null;
const boxes = (sb: Element) => [...sb.querySelectorAll(".strakes-stat-ability-box")];
/** Las filas de un recuadro: [marca, valor, nombre]. */
const rowsOf = (box: Element) => [...box.querySelectorAll(".strakes-stat-ability-row")].map((r) => [...r.children].map(text));

// ---------- Formato ----------
{
	const read = normalizeTemplate({ name: "T", blocks: [{ type: "abilitySkills", saves: false, skills: "proficient", layout: 3, big: "score", fullNames: false, marks: false, boxed: false, scores: false }, { type: "abilitySkills", skills: "x", layout: 4, big: "mod" }] })?.blocks;
	t("se lee de la plantilla; lo que no se entiende, no", read, [
		{ type: "abilitySkills", saves: false, scores: false, fullNames: false, marks: false, boxed: false, skills: "proficient", big: "score", layout: 3 },
		{ type: "abilitySkills" },
	]);
	t("nuevo, sin nada escrito (todo por defecto)", newBlock("abilitySkills", []), { type: "abilitySkills" });
}

// ---------- Datos ----------
{
	const l = layoutOf();
	const box = (a: string) => l.abilitySkills?.find((x) => x.ability === a);
	t("la salvación: con competencia, la marcada", ["str", "int", "wis"].map((a) => [box(a)?.save, box(a)?.saveProf]), [["+0", "none"], ["+3", "proficient"], ["+5", "proficient"]]);
	t("las habilidades de Inteligencia, en orden alfabético y con su competencia", box("int")?.skills.map((s) => [s.name, s.value, s.prof]), [
		["Arcanos", "+1", "none"],
		["Historia", "+1", "none"],
		["Investigación", "+1", "none"],
		["Naturaleza", "+3", "proficient"],
		["Religión", "+5", "expertise"],
	]);
	// 11c.6 (punto 10 de la lista del 11d): la marca lee solo las casillas; un valor escrito ya no cuenta como competencia.
	t("un valor escrito no cuenta como competencia", box("dex")?.skills.map((s) => [s.name, s.value, s.prof, s.written]), [
		["Acrobacias", "+2", "none", false],
		["Juego de Manos", "+2", "none", false],
		["Sigilo", "+7", "none", true],
	]);
	t("Constitución no tiene habilidades", box("con")?.skills, []);
	t("una salvación escrita, tampoco", layoutOf({}, { ...note, saves: { cha: 4 } }).abilitySkills?.find((x) => x.ability === "cha")?.saveProf, "none");
	t("una salvación escrita y marcada, con competencia", layoutOf({}, { ...note, saves: { cha: 4 }, save_proficiencies: ["cha"] }).abilitySkills?.find((x) => x.ability === "cha")?.saveProf, "proficient");
	t("pericia en una salvación", layoutOf({}, { ...note, save_expertise: ["wis"] }).abilitySkills?.find((x) => x.ability === "wis")?.saveProf, "expertise");
	t("sin el bloque, sin calcularlo", statblockLayout(readStatblock(note, "Druida"), { template: BUILTIN_TEMPLATE, catalog }).abilitySkills, undefined);
	t("sin características, nada", layoutOf({}, { statblock: "dnd5e-2024", name: "X" }).abilitySkills, null);
	t("la línea de habilidades de la plantilla sigue igual (solo con competencia)", layoutOf().values.skills?.value, "Naturaleza +3, Religión +5, Sigilo +7");
}

// ---------- Dibujo ----------
void test("en dos columnas: Fue/Des/Con | Int/Sab/Car, cada una con su alto", async () => {
	const sb = await draw();
	const wrap = sb.querySelector(".strakes-stat-ability-skills") as Element;
	assert.equal(wrap.className, "strakes-stat-ability-skills is-cols-2");
	const columns = [...wrap.querySelectorAll(".strakes-stat-ability-column")];
	assert.deepEqual(columns.map((c) => [...c.querySelectorAll(".strakes-stat-boxed-label")].map(text)), [
		["Fuerza", "Destreza", "Constitución"],
		["Inteligencia", "Sabiduría", "Carisma"],
	]);
});

void test("cada recuadro: nombre, número grande y pequeño, salvación y habilidades (H1: ○ ● ◉)", async () => {
	const [str, , con, int] = boxes(await draw());
	assert.equal(str.className, "strakes-stat-ability-box is-boxed");
	assert.deepEqual([...str.querySelector(".strakes-stat-ability-numbers")!.children].map((x) => [x.className, text(x)]), [
		["strakes-stat-large strakes-stat-ability-big", "+0"],
		["strakes-stat-ability-small", "10"],
	]);
	assert.deepEqual(rowsOf(str), [
		["○", "+0", "Salvación"],
		["○", "+0", "Atletismo"],
	]);
	assert.deepEqual(rowsOf(int), [
		["●", "+3", "Salvación"],
		["○", "+1", "Arcanos"],
		["○", "+1", "Historia"],
		["○", "+1", "Investigación"],
		["●", "+3", "Naturaleza"],
		["◉", "+5", "Religión"],
	]);
	// La línea entre la salvación y las habilidades; Constitución, sin lista.
	assert.equal(int.querySelector(".strakes-stat-ability-skill-list")?.className, "strakes-stat-ability-skill-list has-line");
	assert.equal(con.querySelector(".strakes-stat-ability-skill-list"), null);
});

void test("H2: en una y en tres columnas, los recuadros por filas", async () => {
	for (const layout of [1, 3] as const) {
		const sb = await draw({ layout });
		const grid = sb.querySelector(".strakes-stat-ability-skills-grid") as Element;
		assert.equal(grid.parentElement?.className, `strakes-stat-ability-skills is-cols-${layout}`);
		assert.deepEqual([...grid.children].map((c) => c.className), Array(6).fill("strakes-stat-ability-box is-boxed"));
	}
});

void test("Habilidades: solo con competencia (o con valor escrito, sin marca desde el 11c.6), o ninguna", async () => {
	const [, dex, , int] = boxes(await draw({ skills: "proficient" }));
	assert.deepEqual(rowsOf(dex), [
		["○", "+2", "Salvación"],
		["○", "+7", "Sigilo"],
	]);
	assert.deepEqual(rowsOf(int).slice(1), [
		["●", "+3", "Naturaleza"],
		["◉", "+5", "Religión"],
	]);
	const none = await draw({ skills: "none", saves: false });
	assert.equal(none.querySelectorAll(".strakes-stat-ability-row").length, 0);
	assert.equal(boxes(none).length, 6);
});

void test("sin salvación, sin la línea; sin marcas, sin recuadro y abreviadas", async () => {
	const [str] = boxes(await draw({ saves: false, marks: false, boxed: false, fullNames: false }));
	assert.equal(str.className, "strakes-stat-ability-box");
	assert.equal(text(str.querySelector(".strakes-stat-boxed-label")), "Fue");
	assert.deepEqual(rowsOf(str), [["+0", "Atletismo"]]);
	assert.equal(str.querySelector(".strakes-stat-ability-skill-list")?.className, "strakes-stat-ability-skill-list");
});

void test("Número grande: la puntuación (2014); sin puntuaciones, solo el modificador", async () => {
	const [str] = boxes(await draw({ big: "score" }));
	assert.deepEqual([...str.querySelector(".strakes-stat-ability-numbers")!.children].map(text), ["10", "+0"]);
	const [noScore] = boxes(await draw({ big: "score", scores: false }));
	assert.deepEqual([...noScore.querySelector(".strakes-stat-ability-numbers")!.children].map(text), ["+0"]);
});

void test("sin características, no se dibuja", async () => {
	const sb = await draw({}, { statblock: "dnd5e-2024", name: "X" });
	assert.equal(sb.querySelector(".strakes-stat-ability-skills"), null);
});

// ---------- Formulario ----------
{
	const use = (b: Partial<AbilitySkillsBlock>) => {
		const u = templateUsage({ blocks: [{ type: "abilitySkills", ...b } as Block] });
		return [u.abilities, u.fields.has("skills")];
	};
	t("el formulario muestra las puntuaciones, las salvaciones y las habilidades", use({}), [{ scores: true, saves: true, style: "2024" }, true]);
	t("sin lo que no dibuja", use({ scores: false, saves: false, skills: "none" }), [{ scores: false, saves: false, style: "2024" }, false]);
}

// ---------- Estilos, código y textos ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	const look = readFileSync("src/statblock/lookPick.ts", "utf8");
	const render = readFileSync("src/statblock/render.ts", "utf8");
	const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	const edit = readFileSync("src/statblock/templateEdit.ts", "utf8");
	const es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
	const en = JSON.parse(readFileSync("src/i18n/locales/en.json", "utf8")) as Record<string, string>;
	// Desde el 11c.8c (W11), con «Valores», como las filas de las tablas de todas.
	t("H6: las filas y el número pequeño, con «Valores» (también al pulsar en la vista previa)", [/\.strakes-stat-ability-row,\n\.strakes-stat-ability-small \{\n\tfont-family: var\(--sb-value-font\);/.test(css), look.includes(".strakes-stat-ability-row, .strakes-stat-ability-small\",\n\t],")], [true, true]);
	t("H6: el recuadro, como los grupos en recuadro", /\.strakes-stat-lines\.is-boxed,\n\.strakes-stat-ability-box\.is-boxed,\n\.strakes-stat-ability-card\.is-boxed \{/.test(css), true);
	// Con poco sitio: 12 em por columna y 1 em de hueco; sin salvación ni habilidades, 7 em. Una fila pasa a 3, 2 y 1.
	// Desde el 11d (Y2), un solo @container por ancho, con las reglas de ese ancho juntas.
	const q = (w: number, sel: string, n: number) => [...css.matchAll(new RegExp(`@container strakes-ability-skills \\(max-width: ${w}em\\) \\{\\n([\\s\\S]*?)\\n\\}\\n`, "g"))].some((c) =>
		[...c[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)].some((r) => r[1].split(",").map((x) => x.trim()).includes(`.strakes-stat-ability-skills.${sel} > .strakes-stat-ability-skills-grid`) && r[2].includes(`--strakes-ability-cols: ${n};`)));
	t("H5: con poco sitio, una columna; una fila, 3, 2 y 1", [
		/\.strakes-stat-ability-skills \{\n\tcontainer: strakes-ability-skills \/ inline-size;/.test(css),
		q(25, "is-cols-2:not(.is-compact)", 1),
		q(38, "is-cols-3:not(.is-compact)", 1),
		q(77, "is-cols-6:not(.is-compact)", 3),
		q(38, "is-cols-6:not(.is-compact)", 2),
		q(25, "is-cols-6:not(.is-compact)", 1),
		q(15, "is-cols-2.is-compact", 1),
		q(23, "is-cols-3.is-compact", 1),
		q(47, "is-cols-6.is-compact", 3),
		q(23, "is-cols-6.is-compact", 2),
		q(15, "is-cols-6.is-compact", 1),
	], Array(11).fill(true));
	t("H7: las marcas no se pulsan (sin is-action)", /strakes-stat-mark-symbol is-action/.test(render.slice(render.indexOf("function renderAbilitySkills"), render.indexOf("function renderAllSkills"))), false);
	t("un clic en la vista previa del formulario lleva a su campo", ["`ability:${a.ability}`", "\"saves\", a.saveAdv)", "target: \"skills\""].map((x) => render.slice(render.indexOf("function renderAbilitySkills"), render.indexOf("function renderAllSkills")).includes(x)), [true, true, true]);
	t("H3, H4 y H8: en «Datos» de las de statblock, con su icono", [/\["templateEditor\.addData", \["property", "abilities", "abilitySkills", "section"/.test(view), /abilitySkills: "clipboard-list"/.test(edit), (view.match(/"abilitySkills"/g) ?? []).length], [true, true, 1]);
	t("textos", [es["templateEditor.block.abilitySkills"], en["templateEditor.block.abilitySkills"], es["statblock.saveFull"], en["statblock.saveFull"], es["templateEditor.opt.profMarksDesc"]], [
		"Características con habilidades",
		"Abilities with skills",
		"Salvación",
		"Saving Throw",
		"○ sin competencia, ● con competencia y ◉ con pericia.",
	]);
}

// ---------- Pedido al probarlo (2026-12-20): «Una fila», la «Ficha» de la tabla y la tabla de todas las salvaciones ----------
{
	t("«Una fila» se lee de la plantilla", normalizeTemplate({ name: "T", blocks: [{ type: "abilitySkills", layout: 6 }, { type: "abilities", style: "cards" }] })?.blocks, [
		{ type: "abilitySkills", layout: 6 },
		{ type: "abilities", style: "cards" },
	]);
}

void test("«Una fila»: los seis recuadros en una fila; sin salvación ni habilidades, compacta", async () => {
	const sb = await draw({ layout: 6 });
	const grid = sb.querySelector(".strakes-stat-ability-skills-grid") as Element;
	assert.equal(grid.parentElement?.className, "strakes-stat-ability-skills is-cols-6");
	assert.equal(grid.children.length, 6);
	const compact = await draw({ layout: 6, saves: false, skills: "none" });
	assert.equal(compact.querySelector(".strakes-stat-ability-skills")?.className, "strakes-stat-ability-skills is-cols-6 is-compact");
});

async function drawBlocks(blocks: Block[], fm: Record<string, unknown> = note): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, statblockLayout(readStatblock(fm, "Druida"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog }), "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}

void test("«Ficha»: el nombre, el modificador grande, la salvación y la puntuación en su pestaña", async () => {
	const sb = await drawBlocks([{ type: "abilities", style: "cards", fullNames: true }]);
	const cards = [...sb.querySelectorAll(".strakes-stat-abilities.is-cards > .strakes-stat-ability-cards > .strakes-stat-ability-card")];
	assert.equal(cards.length, 6);
	assert.equal(cards[0].className, "strakes-stat-ability-card is-boxed has-tab");
	assert.deepEqual([...cards[0].children].map((c) => [c.className, text(c)]), [
		["strakes-stat-boxed-label", "Fuerza"],
		["strakes-stat-large", "+0"],
		["strakes-stat-ability-card-save", "Salv +0"],
		["strakes-stat-ability-card-score", "10"],
	]);
	const bare = await drawBlocks([{ type: "abilities", style: "cards", saves: false, scores: false }]);
	const first = bare.querySelector(".strakes-stat-ability-card") as Element;
	assert.equal(first.className, "strakes-stat-ability-card is-boxed");
	assert.deepEqual([...first.children].map(text), ["Fue", "+0"]);
});

{
	const l = statblockLayout(readStatblock({ ...note, save_expertise: ["wis"] }, "Druida"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "property", field: "saves", all: true }] }, catalog });
	t("todas las salvaciones: las seis, en su orden, con el nombre entero y su competencia", l.allSaves, [
		{ label: "Fuerza", value: "+0", prof: "none" },
		{ label: "Destreza", value: "+2", prof: "none" },
		{ label: "Constitución", value: "+2", prof: "none" },
		{ label: "Inteligencia", value: "+3", prof: "proficient" },
		{ label: "Sabiduría", value: "+7", prof: "expertise" },
		{ label: "Carisma", value: "−1", prof: "none" },
	]);
	t("y sin la línea", l.values.saves, undefined);
	t("sin «Todas las salvaciones», la línea de siempre", statblockLayout(readStatblock(note, "Druida"), { template: BUILTIN_TEMPLATE, catalog }).values.saves?.value, "Int +3, Sab +5");
}

void test("la tabla de salvaciones, como la de habilidades; con marcas, ○ ● ◉ delante", async () => {
	const sb = await drawBlocks([{ type: "group", blocks: [{ type: "property", field: "saves", all: true, marks: true }] }], { ...note, save_expertise: ["wis"] });
	const table = sb.querySelector(".strakes-stat-all-saves") as Element;
	assert.equal(table.className, "strakes-stat-all-skills strakes-stat-all-saves");
	assert.deepEqual([...table.children].slice(0, 6).map(text), ["Salvación", "Mod", "Salvación", "Mod", "○Fuerza", "+0"]);
	assert.deepEqual([...table.children].slice(6, 8).map(text), ["●Inteligencia", "+3"]);
	assert.deepEqual([...table.children].slice(10, 12).map(text), ["◉Sabiduría", "+7"]);
	const skills = await drawBlocks([{ type: "group", blocks: [{ type: "property", field: "skills", all: true, marks: true, allColumns: 1 }] }]);
	const rows = [...(skills.querySelector(".strakes-stat-all-skills.is-one-col") as Element).children].map(text);
	assert.deepEqual(rows.slice(0, 4), ["Habilidad", "Mod", "○Acrobacias", "+2"]);
	assert.equal(rows.includes("◉Religión"), true);
	const plain = await drawBlocks([{ type: "group", blocks: [{ type: "property", field: "skills", all: true }] }]);
	assert.equal(plain.querySelectorAll(".strakes-stat-all-skills .strakes-stat-mark-symbol").length, 0);
});

void test("12b: el cuadro de la hoja de 2014: marca, modificador y nombre, sin cabecera; el título debajo; dentro del recuadro", async () => {
	const table = { type: "property", field: "saves", all: true, marks: true, allColumns: 1, modFirst: true, labelAt: "below", align: "center" } as const;
	const sb = await drawBlocks([{ type: "group", boxed: true, blocks: [table] }]);
	const box = sb.querySelector(".strakes-stat-lines.is-boxed") as Element;
	const [grid, label] = [...(box.querySelector(":scope > .strakes-stat-all-table") as Element).children];
	assert.equal(grid.className, "strakes-stat-all-skills strakes-stat-all-saves is-one-col is-mod-first");
	assert.equal(grid.querySelectorAll(".strakes-stat-row-label").length, 0);
	assert.deepEqual([...grid.children].map((r) => [...r.children].map(text)).slice(2, 4), [["○", "+2", "Constitución"], ["●", "+3", "Inteligencia"]]);
	assert.deepEqual([label.className, text(label)], ["strakes-stat-all-label strakes-stat-as-boxLabel is-center", "Salvaciones"]);
	// Dos recuadros seguidos, cada uno con su marco; también con uno sin tabla al lado.
	const three = await drawBlocks([{ type: "group", boxed: true, blocks: [table] }, { type: "group", boxed: true, blocks: [{ ...table, field: "skills" }] }, { type: "group", boxed: true, blocks: [{ type: "property", field: "pb" }] }]);
	assert.equal(three.querySelectorAll(".strakes-stat-lines.is-boxed").length, 3);
	// En dos columnas, se leen por columnas; encima y con su texto; sin recuadro, suelta como siempre.
	const two = await drawBlocks([{ type: "group", blocks: [{ type: "property", field: "skills", all: true, modFirst: true, labelAt: "above", label: "Pericias" }] }]);
	const outer = two.querySelector(".strakes-stat-all-table") as Element;
	assert.equal(outer.closest(".strakes-stat-lines"), null);
	assert.equal(text(outer.children[0]), "Pericias");
	assert.deepEqual([...outer.children[1].children].slice(0, 2).map((r) => text(r.children[1])), ["Acrobacias", "Medicina"]);
	// Una posición que la tabla no tiene («Detrás») no pone título.
	const none = await drawBlocks([{ type: "property", field: "skills", all: true, labelAt: "after" }]);
	assert.equal(none.querySelectorAll(".strakes-stat-all-table, .strakes-stat-all-label").length, 0);
});

void test("12b: la etiqueta detrás del valor, suelta y en una rejilla", async () => {
	const pb = { type: "property", field: "pb", labelAt: "after" } as const;
	const sb = await drawBlocks([{ type: "group", blocks: [pb] }, { type: "grid", columns: 1, blocks: [{ ...pb, large: true, label: "de BC" }] }]);
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-cell")].map(text), ["+2 BC", "+2 de BC"]);
	assert.deepEqual(normalizeTemplate({ name: "T", blocks: [pb, { type: "property", field: "saves", all: true, modFirst: true }] })?.blocks, [pb, { type: "property", field: "saves", all: true, modFirst: true }]);
});

void test("arreglo: la tabla sale también suelta y en una casilla de rejilla (antes, solo en un grupo)", async () => {
	const loose = await drawBlocks([{ type: "property", field: "skills", all: true }]);
	assert.equal(loose.querySelectorAll(".strakes-stat-all-skills").length, 1);
	const cell = await drawBlocks([{ type: "grid", columns: 2, blocks: [{ type: "property", field: "saves", all: true }, { type: "property", field: "skills", all: true }] }]);
	assert.equal(cell.querySelectorAll(".strakes-stat-top-cell > .strakes-stat-all-skills").length, 2);
});

{
	const es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
	t("textos nuevos", [es["templateEditor.opt.abilitiesCards"], es["templateEditor.opt.oneRow"], es["templateEditor.opt.allSaves"], es["templateEditor.opt.allSavesOneColumn"]], ["Ficha", "Una fila", "Todas las salvaciones", "Todas las salvaciones en una columna"]);
	const css = readFileSync("src/styles.css", "utf8");
	const q = (w: number, n: number) => css.includes(`@container strakes-ability-cards (max-width: ${w}em) {\n\t.strakes-stat-abilities.is-cards > .strakes-stat-ability-cards {\n\t\t--strakes-card-cols: ${n};`);
	t("«Ficha» con poco sitio: 3, 2 y 1 por fila (7 em por ficha)", [q(47, 3), q(23, 2), q(15, 1)], [true, true, true]);
}

// ---------- Al probarlo, 2.ª vez (2026-12-20) ----------
void test("la Ficha con «Dato principal: Puntuación»: la puntuación grande y el modificador en la pestaña", async () => {
	const sb = await drawBlocks([{ type: "abilities", style: "cards", saves: false, big: "score" }]);
	assert.deepEqual([...(sb.querySelector(".strakes-stat-ability-card") as Element).children].map(text), ["Fue", "10", "+0"]);
	const noScores = await drawBlocks([{ type: "abilities", style: "cards", saves: false, scores: false, big: "score" }]);
	assert.deepEqual([...(noScores.querySelector(".strakes-stat-ability-card") as Element).children].map(text), ["Fue", "+0"]);
});
{
	t("«Dato principal» de la Ficha, en la plantilla", normalizeTemplate({ name: "T", blocks: [{ type: "abilities", style: "cards", big: "score" }] })?.blocks, [{ type: "abilities", style: "cards", big: "score" }]);
	const es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
	t("«Dato principal», sin el año", [es["templateEditor.opt.mainData"], es["templateEditor.opt.mainMod"], es["templateEditor.opt.mainScore"]], ["Dato principal", "Modificador", "Puntuación"]);
	const render = readFileSync("src/statblock/render.ts", "utf8");
	const css = readFileSync("src/styles.css", "utf8");
	// Desde el 11c.6 (punto 3 de la lista del 11d), la caja es la de todas las marcas.
	t("las marcas de competencia, en una caja del mismo ancho y alto (en em): el texto no se mueve", [
		(render.match(/strakes-stat-mark-symbol is-prof/g) ?? []).length,
		css.includes(".strakes-stat-mark-symbol {\n\tfont-style: normal;\n\tfont-weight: var(--font-normal);\n\tdisplay: inline-flex;\n\talign-items: center;\n\tjustify-content: center;\n\twidth: 1.2em;\n\theight: 1.2em;\n\tline-height: 1;\n\tvertical-align: middle;"),
		css.includes(".strakes-stat-ability-row > .strakes-stat-mark-symbol.is-prof {\n\talign-self: center;"),
		css.includes(".strakes-stat-all-skills .strakes-stat-mark-symbol.is-prof {\n\tmargin-inline-end: 0.3em;"),
	], [4, true, true, true]);
}
