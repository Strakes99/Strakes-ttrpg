// 1.6, paso 2: dibujar cualquier plantilla. Bloques nuevos (fila, línea, texto fijo, plegable), opciones nuevas
// (etiqueta y título propios, línea detrás, ocultar si está vacío, tamaño del título, tabla sin puntuaciones) y el
// campo de las salvaciones en una línea. Se dibuja en jsdom.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { AnyFieldId, Block, BUILTIN_TEMPLATE, FieldId, templateFor } from "../src/statblock/template";
import { setLocale } from "./helpers";

type JsdomModule = { JSDOM: new (html: string) => { window: Window & typeof globalThis } };
const { JSDOM } = require("jsdom") as JsdomModule;
const dom = new JSDOM("<!doctype html><html><body></body></html>");
for (const k of ["window", "document", "HTMLElement", "Node"] as const)
	Object.defineProperty(globalThis, k, { value: (dom.window as unknown as Record<string, unknown>)[k], configurable: true, writable: true });

// Las ayudas de Obsidian para el DOM que usa el dibujo.
type Opts = string | { cls?: string; text?: string; type?: string };
const withOpts = <E extends HTMLElement>(el: E, o?: Opts): E => {
	const x = typeof o === "string" ? { cls: o } : (o ?? {});
	if (x.cls) el.className = x.cls;
	if (x.text !== undefined) el.textContent = x.text;
	if (x.type) el.setAttribute("type", x.type);
	return el;
};
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.createEl = function (this: HTMLElement, tag: string, o?: Opts) {
	return this.appendChild(withOpts(dom.window.document.createElement(tag), o));
};
P.createDiv = function (this: HTMLElement & { createEl: (t: string, o?: Opts) => HTMLElement }, o?: Opts) {
	return this.createEl("div", o);
};
P.createSpan = function (this: HTMLElement & { createEl: (t: string, o?: Opts) => HTMLElement }, o?: Opts) {
	return this.createEl("span", o);
};
P.appendText = function (this: HTMLElement, text: string) {
	this.appendChild(dom.window.document.createTextNode(text));
};
P.setAttr = function (this: HTMLElement, k: string, v: string) {
	this.setAttribute(k, v);
};
P.addClass = function (this: HTMLElement, c: string) {
	this.classList.add(c);
};
P.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
	for (const [k, v] of Object.entries(props)) this.style.setProperty(k, v);
};
(globalThis as Record<string, unknown>).createSpan = (o?: Opts) => withOpts(dom.window.document.createElement("span"), o);
// El Markdown, como un párrafo con el texto tal cual.
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(withOpts(dom.window.document.createElement("p"), { text }));
	return Promise.resolve();
};
// `render.ts` se carga después de preparar el DOM.
const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

const base = {
	statblock: "dnd5e-2024",
	name: "Guardia",
	size: "medium",
	type: "humanoid",
	ac: 16,
	hp: 11,
	str: 13,
	dex: 12,
	con: 12,
	int: 10,
	wis: 11,
	cha: 10,
	cr: "1/8",
	save_proficiencies: ["dex", "con"],
	actions: [{ name: "Lanza", text: "Ataque." }],
	traits: [{ name: "Alerta", text: "No se le sorprende." }],
};

async function draw(blocks: Block[], fm: Record<string, unknown> = base): Promise<HTMLElement> {
	const layout = statblockLayout(readStatblock(fm, "Guardia"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog: { customConditions: [], conditionOverrides: {} } });
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
/** Las clases (o etiquetas) de los hijos de un elemento, y su texto. */
const kids = (el: Element) => [...el.children].map((c) => `${c.tagName === "DIV" ? "" : c.tagName.toLowerCase()}${c.className ? `.${c.className.replace(/ /g, ".")}` : ""}`);
const text = (el: Element | null) => el?.textContent ?? null;

void test("fila: los bloques, uno al lado del otro, en su capa", async () => {
	const sb = await draw([{ type: "inline", blocks: [{ type: "property", field: "ac" }, { type: "property", field: "hp" }, { type: "property", field: "vulnerabilities" }] }]);
	const row = sb.querySelector(".strakes-stat-inline");
	assert.deepEqual(kids(sb), [".strakes-stat-lines"]);
	assert.deepEqual([...(row?.children ?? [])].map(text), ["CA 16", "PG 11"]);
});

void test("fila sin nada: no deja capa", async () => {
	const sb = await draw([{ type: "inline", blocks: [{ type: "property", field: "vulnerabilities" }] }]);
	assert.equal(sb.children.length, 0);
});

void test("línea y texto fijo sueltos, entre secciones", async () => {
	const sb = await draw([{ type: "section", field: "traits" }, { type: "line" }, { type: "text", text: "*Notas del DM*" }, { type: "section", field: "actions" }]);
	assert.deepEqual(kids(sb), [".strakes-stat-section", ".strakes-stat-rule", ".strakes-stat-text", ".strakes-stat-section"]);
	assert.equal(text(sb.querySelector(".strakes-stat-text")), "*Notas del DM*");
});

void test("texto fijo vacío: no se dibuja", async () => {
	const sb = await draw([{ type: "text", text: "  " }]);
	assert.equal(sb.children.length, 0);
});

void test("línea dentro de un grupo: en su capa", async () => {
	const sb = await draw([{ type: "group", blocks: [{ type: "property", field: "ac" }, { type: "line" }, { type: "property", field: "hp" }] }]);
	assert.deepEqual(kids(sb.children[0]), [".strakes-stat-line", ".strakes-stat-rule", ".strakes-stat-line"]);
});

void test("plegable: título, abierto por defecto, y sus bloques dentro", async () => {
	const sb = await draw([{ type: "collapsible", title: "Detalles", blocks: [{ type: "property", field: "ac" }, { type: "section", field: "actions" }] }]);
	const d = sb.querySelector("details.strakes-stat-collapsible") as HTMLDetailsElement;
	assert.equal(d.open, true);
	assert.deepEqual(kids(d), ["summary.strakes-stat-section-title", ".strakes-stat-lines", ".strakes-stat-section"]);
	assert.equal(text(d.querySelector("summary")), "Detalles");
});

void test("plegable con collapsed: plegado", async () => {
	const sb = await draw([{ type: "collapsible", title: "Detalles", collapsed: true, blocks: [{ type: "property", field: "ac" }] }]);
	assert.equal((sb.querySelector("details") as HTMLDetailsElement).open, false);
});

void test("plegable entre dos grupos de líneas: no se juntan las capas", async () => {
	const sb = await draw([
		{ type: "group", blocks: [{ type: "property", field: "ac" }] },
		{ type: "collapsible", title: "X", blocks: [{ type: "property", field: "hp" }] },
		{ type: "group", blocks: [{ type: "property", field: "challenge" }] },
	]);
	assert.deepEqual(kids(sb), [".strakes-stat-lines", "details.strakes-stat-collapsible.strakes-fold", ".strakes-stat-lines"]);
});

void test("etiqueta propia, sin traducir; también en una rejilla", async () => {
	const sb = await draw([
		{ type: "property", field: "ac", label: "Armadura" },
		{ type: "grid", columns: 2, blocks: [{ type: "property", field: "hp", label: "Vida" }, { type: "space" }] },
	]);
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-key")].map(text), ["Armadura", "Vida"]);
});

void test("línea detrás de una propiedad (y no si está vacía)", async () => {
	const sb = await draw([{ type: "group", blocks: [{ type: "property", field: "ac", lineAfter: true }, { type: "property", field: "gear", lineAfter: true }] }]);
	assert.deepEqual(kids(sb.children[0]), [".strakes-stat-line", ".strakes-stat-rule"]);
});

void test("ocultar si está vacío desactivado: la etiqueta y «—»", async () => {
	const sb = await draw([{ type: "property", field: "gear", hideEmpty: false }]);
	assert.equal(text(sb.querySelector(".strakes-stat-line")), "Equipo —");
});

void test("texto si falta: gana a ocultar si está vacío", async () => {
	const sb = await draw([{ type: "property", field: "gear", hideEmpty: false, ifMissing: "ninguno" }]);
	assert.equal(text(sb.querySelector(".strakes-stat-line")), "Equipo ninguno");
});

void test("sección con título propio y línea detrás", async () => {
	const sb = await draw([{ type: "section", field: "actions", label: "Lo que hace", lineAfter: true }]);
	assert.deepEqual(kids(sb), [".strakes-stat-section", ".strakes-stat-rule"]);
	assert.equal(text(sb.querySelector(".strakes-stat-section-title")), "Lo que hace");
});

/** Las filas de la tabla de características: la primera celda de cada una (abreviatura, puntuación, mod., salv.). */
async function abilityRows(b: Block): Promise<string[]> {
	const sb = await draw([b]);
	const cells = [...(sb.querySelector(".strakes-stat-abilities")?.children ?? [])];
	const rows: string[] = [];
	for (let i = 0; i < cells.length; i += 7) rows.push(`${text(cells[i])}…${text(cells[i + 6])}`);
	return rows;
}

void test("tabla de características: las tres variantes", async () => {
	assert.deepEqual(await abilityRows({ type: "abilities" }), ["Fue…", "13…", "+1…Mod", "+1…Salv"]);
	assert.deepEqual(await abilityRows({ type: "abilities", saves: false }), ["Fue…", "13…", "+1…Mod"]);
	assert.deepEqual(await abilityRows({ type: "abilities", saves: false, scores: false }), ["Fue…", "+1…Mod"]);
});

void test("salvaciones en una línea: las de competencia y las escritas, en orden", async () => {
	const sb = await draw([{ type: "property", field: "saves" }], { ...base, saves: { wis: 5 } });
	assert.equal(text(sb.querySelector(".strakes-stat-line")), "Salvaciones Des +3, Con +3, Sab +5");
});

void test("salvaciones en una línea: sin ninguna, no se dibuja", async () => {
	const sb = await draw([{ type: "property", field: "saves" }], { ...base, save_proficiencies: [] });
	assert.equal(sb.children.length, 0);
});

// 1.6, paso 3: la apariencia de la plantilla, en el statblock.
void test("apariencia: variables y clases en el statblock", async () => {
	const layout = statblockLayout(readStatblock(base, "Guardia"), {
		template: { ...BUILTIN_TEMPLATE, appearance: { title: { color: "red" }, icons: true } },
		catalog: { customConditions: [], conditionOverrides: {} },
	});
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	const sb = parent.querySelector(".strakes-statblock") as HTMLElement;
	assert.equal(sb.className, "strakes-statblock is-cols-1 has-icons");
	assert.equal(sb.style.getPropertyValue("--sb-title-color"), "var(--color-red)");
});

void test("sin apariencia: sin estilo ni clases de más", async () => {
	const sb = await draw([{ type: "title", field: "name" }]);
	assert.equal(sb.className, "strakes-statblock is-cols-1");
	assert.equal(sb.getAttribute("style"), null);
});

// 1.6, paso 4a: estilos de tarjeta.
void test("propiedad en cuadro: etiqueta encima y valor en su cuadro; alineada al final", async () => {
	const sb = await draw([{ type: "inline", blocks: [{ type: "property", field: "ac", labelAt: "above", inBox: true, subAt: "below", subDim: true }, { type: "property", field: "size", labelAt: "above", inBox: true, align: "end" }] }]);
	const boxes = [...sb.querySelectorAll(".strakes-stat-boxed")];
	assert.deepEqual(boxes.map((b) => b.className), ["strakes-stat-boxed", "strakes-stat-boxed is-end"]);
	assert.deepEqual(boxes.map((b) => kids(b)), [
		[".strakes-stat-boxed-label", ".strakes-stat-boxed-value"],
		[".strakes-stat-boxed-label", ".strakes-stat-boxed-value"],
	]);
	assert.deepEqual(boxes.map((b) => [text(b.children[0]), text(b.children[1])]), [
		["CA", "16"],
		["Tamaño", "Mediano"],
	]);
});

void test("texto grande con línea vertical: el VD sin PX, al final (como la tarjeta)", async () => {
	const sb = await draw([{ type: "inline", blocks: [{ type: "title", field: "name" }, { type: "vline" }, { type: "property", field: "challenge", labelAt: "none", large: true, align: "end", xp: false, xpLair: false }] }]);
	assert.deepEqual(kids(sb.querySelector(".strakes-stat-inline") as Element), [".strakes-stat-name", ".strakes-stat-vrule.is-before-end", ".strakes-stat-large.is-end"]);
	assert.equal(text(sb.querySelector(".strakes-stat-large")), "1/8");
});

void test("texto grande: el texto de detrás debajo, pequeño; con detail: false, no (2026-12-04)", async () => {
	const fm = { ...base, ac: 17, ac_note: "natural armor" };
	const big = await draw([{ type: "property", field: "ac", labelAt: "none", large: true, subAt: "below", subDim: true }], fm);
	assert.deepEqual(kids(big.querySelector(".strakes-stat-large") as Element), [".strakes-stat-large-sub"]);
	assert.equal(big.querySelector(".strakes-stat-large.is-end"), null);
	const plain = await draw([{ type: "property", field: "ac", labelAt: "none", large: true, subAt: "below", subDim: true, detail: false }], fm);
	assert.equal(text(plain.querySelector(".strakes-stat-large")), "17");
});

void test("tamaño: en masculino aunque el tipo sea femenino, y varios con «o»", async () => {
	const sb = await draw([{ type: "property", field: "size" }], { ...base, size: ["medium", "small"], type: "aberration" });
	assert.equal(text(sb.querySelector(".strakes-stat-line")), "Tamaño Mediano o Pequeño");
});

void test("tabla de características sin «Mod» y «Salv.» (rowLabels: false): sin la columna de los indicadores (2026-12-04)", async () => {
	const sb = await draw([{ type: "abilities", rowLabels: false, saves: false }]);
	const grid = sb.querySelector(".strakes-stat-abilities") as Element;
	assert.equal(grid.className, "strakes-stat-abilities is-no-labels");
	assert.deepEqual([...grid.children].map(text), ["Fue", "Des", "Con", "Int", "Sab", "Car", "13", "12", "12", "10", "11", "10", "+1", "+1", "+1", "+0", "+0", "+0"]);
	const withLabels = await draw([{ type: "abilities", saves: false }]);
	assert.equal(withLabels.querySelector(".strakes-stat-abilities")?.children.length, 21);
});

/** Un statblock con una plantilla entera (columnas, pies, apariencia). */
async function drawWith(template: Partial<typeof BUILTIN_TEMPLATE>, fm: Record<string, unknown> = base): Promise<HTMLElement> {
	const layout = statblockLayout(readStatblock(fm, "Guardia"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog: { customConditions: [], conditionOverrides: {} } });
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}

void test("pies como «'» y como «ft»: velocidad y sentidos", async () => {
	const fm = { ...base, speed: { walk: 5, swim: 30 }, senses: { blindsight: 30 } };
	const blocks: Block[] = [{ type: "property", field: "speed" }, { type: "property", field: "senses" }];
	const lines = async (feet: "symbol" | "ft") => [...(await drawWith({ feet, blocks }, fm)).querySelectorAll(".strakes-stat-line")].map(text);
	assert.deepEqual(await lines("symbol"), ["Velocidad 5', Nadar 30'", "Sentidos Vista ciega 30'; Percepción pasiva 10"]);
	assert.deepEqual(await lines("ft"), ["Velocidad 5 ft, Nadar 30 ft", "Sentidos Vista ciega 30 ft; Percepción pasiva 10"]);
});

void test("iconos de acción: solo si la plantilla los muestra, y no en Rasgos", async () => {
	const blocks: Block[] = [{ type: "section", field: "traits" }, { type: "section", field: "actions" }];
	const icons = async (on: boolean) => [...(await drawWith({ blocks, appearance: { icons: on } })).querySelectorAll(".strakes-stat-icon")].map((x) => x.className);
	assert.deepEqual(await icons(true), ["strakes-stat-icon is-actions"]);
	assert.deepEqual(await icons(false), []);
});

void test("sección pegada al pie: su clase y la del statblock", async () => {
	const sb = await draw([{ type: "section", field: "traits" }, { type: "section", field: "actions", atBottom: true }]);
	assert.equal(sb.className, "strakes-statblock is-cols-1 has-bottom");
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-section")].map((x) => x.className), ["strakes-stat-section", "strakes-stat-section is-bottom"]);
});

void test("pies como «'» y como «ft»: también el tamaño de las áreas", async () => {
	const fm = { ...base, actions: [{ name: "Aliento", save: { ability: "dex", dc: 13, targets: { count: "each", what: "creature", area: { shape: "cone", size: 30 } }, success: "half" } }] };
	const area = async (feet: "symbol" | "ft" | "word") => text((await drawWith({ feet, blocks: [{ type: "section", field: "actions" }] }, fm)).querySelector(".strakes-stat-entry p"));
	assert.ok(((await area("symbol")) ?? "").includes(`cono de 30'</span>`));
	assert.ok(((await area("ft")) ?? "").includes("cono de 30 ft</span>"));
	assert.ok(((await area("word")) ?? "").includes("cono de 30 pies</span>"));
});

// 1.6, paso 4b: entradas sueltas y en tarjetas, valores en partes y círculos.
const withUses = { ...base, actions: [{ name: "Lanza", text: "Ataque." }, { name: "Grito (Solo de día)", uses: 2, recovery: ["day"], text: "Asusta." }] };

void test("entrada suelta: se coloca donde dice el bloque y sale de su sección", async () => {
	const sb = await draw([{ type: "entry", section: "actions", name: "lanza" }, { type: "section", field: "actions" }], withUses);
	const all = [...sb.querySelectorAll(".strakes-stat-entry")].map(text);
	assert.deepEqual(all, ["***Lanza:*** Ataque.", "***Grito (Solo de día; 2/día):*** Asusta."]);
	assert.equal(sb.querySelectorAll(".strakes-stat-section .strakes-stat-entry").length, 1);
});

void test("entrada suelta: vale el nombre sin su paréntesis", async () => {
	const sb = await draw([{ type: "entry", section: "actions", name: "Grito" }], withUses);
	assert.equal(text(sb.querySelector(".strakes-stat-entry")), "***Grito (Solo de día; 2/día):*** Asusta.");
});

void test("entrada suelta que no existe: nada, y la sección sigue entera", async () => {
	const sb = await draw([{ type: "entry", section: "actions", name: "Mordisco" }, { type: "section", field: "actions" }], withUses);
	assert.equal(sb.querySelectorAll(".strakes-stat-entry").length, 2);
});

void test("la única entrada de una sección, suelta: la sección desaparece", async () => {
	const sb = await draw([{ type: "entry", section: "traits", name: "Alerta" }, { type: "section", field: "traits" }]);
	assert.equal(sb.querySelectorAll(".strakes-stat-section").length, 0);
	assert.equal(sb.querySelectorAll(".strakes-stat-entry").length, 1);
});

void test("tarjetas: nombre arriba con sus casillas e icono, y el texto sin el nombre", async () => {
	const sb = await drawWith({ blocks: [{ type: "section", field: "actions", cards: true }], appearance: { icons: true } }, withUses);
	const cards = [...sb.querySelectorAll(".strakes-stat-card")];
	assert.equal(cards.length, 2);
	const title = cards[1].querySelector(".strakes-stat-card-title") as Element;
	assert.equal(title.className, "strakes-stat-card-title has-icon");
	assert.equal(text(title), "Grito (Solo de día; 2/día)");
	assert.equal(title.querySelectorAll(".strakes-stat-box").length, 2);
	assert.equal(title.querySelectorAll(".strakes-stat-icon").length, 1);
	assert.equal(text(cards[1].querySelector(".strakes-stat-entry")), "Asusta.");
});

void test("entrada suelta como tarjeta", async () => {
	const sb = await draw([{ type: "entry", section: "actions", name: "Grito", card: true }], withUses);
	assert.equal(text(sb.querySelector(".strakes-stat-card-title")), "Grito (Solo de día; 2/día)");
});

void test("cuadro con partes: lo principal en el cuadro y lo de detrás debajo", async () => {
	const sb = await draw([{ type: "property", field: "hp", labelAt: "above", inBox: true, subAt: "below", subDim: true }], { ...base, hp: 11, hp_formula: "2d8 + 2" });
	assert.deepEqual(kids(sb.querySelector(".strakes-stat-boxed") as Element), [".strakes-stat-boxed-label", ".strakes-stat-boxed-value", ".strakes-stat-boxed-sub"]);
	assert.deepEqual([...(sb.querySelector(".strakes-stat-boxed")?.children ?? [])].map(text), ["PG", "11", "2d8 + 2"]);
});

void test("círculos: clase del statblock", async () => {
	const sb = await drawWith({ blocks: [{ type: "section", field: "actions" }], appearance: { counters: "circle" } }, withUses);
	assert.equal(sb.className, "strakes-statblock is-cols-1 has-circles");
});

// 1.6, paso 4c: «D&D 2014».
const dragon = { ...base, immunities: ["fire"], condition_immunities: ["frightened"], cr: "10", saves: { wis: 5 } };

void test("etiquetas largas: las que tienen forma larga; las demás, las de siempre", async () => {
	const blocks: Block[] = ["ac", "hp", "speed", "saves", "challenge", "pb"].map((f) => ({ type: "property", field: f as FieldId }));
	const sb = await drawWith({ longLabels: true, blocks }, { ...dragon, speed: { walk: 30 } });
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-key")].map(text), ["Clase de Armadura", "Puntos de golpe", "Velocidad", "Tiradas de salvación", "Desafío", "Bonificador por competencia"]);
});

void test("inmunidades al daño y a condiciones, por separado", async () => {
	const sb = await draw([{ type: "property", field: "damageImmunities" }, { type: "property", field: "conditionImmunities" }], dragon);
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-line")].map(text), ["Inmunidades al daño Fuego", "Inmunidades a condiciones {@condition frightened|Asustado}"]);
});

void test("PX como en 2014: detrás de su número", async () => {
	const sb = await draw([{ type: "property", field: "challenge", xpStyle: "2014" }], dragon);
	assert.equal(text(sb.querySelector(".strakes-stat-line")), "VD 10 (5900 PX)");
});

void test("tabla de características de 2014: abreviatura y «10 (+0)»", async () => {
	const sb = await draw([{ type: "abilities", style: "2014" }]);
	const grid = sb.querySelector(".strakes-stat-abilities") as Element;
	assert.equal(grid.className, "strakes-stat-abilities is-2014");
	assert.deepEqual([...grid.children].map(text), ["Fue", "Des", "Con", "Int", "Sab", "Car", "13 (+1)", "12 (+1)", "12 (+1)", "10 (+0)", "11 (+0)", "10 (+0)"]);
});

void test("sección sin título", async () => {
	const sb = await draw([{ type: "section", field: "traits", showTitle: false }]);
	assert.equal(sb.querySelectorAll(".strakes-stat-section-title").length, 0);
	assert.equal(sb.querySelectorAll(".strakes-stat-entry").length, 1);
});

void test("plantilla «D&D 2014»: se elige por nombre", () => {
	assert.equal(templateFor({ statblockTemplate: "dnd5e-2024", statblockTemplates: [] }, "d&d 2014").id, "dnd5e-2014");
});

void test("rejilla: una propiedad con estilo de cuadro se dibuja como cuadro (2026-12-04)", async () => {
	const sb = await draw([{ type: "grid", columns: 2, blocks: [{ type: "property", field: "ac", labelAt: "above", inBox: true, subAt: "below", subDim: true }, { type: "property", field: "hp" }] }]);
	assert.equal(sb.querySelectorAll(".strakes-stat-top-cell .strakes-stat-boxed").length, 1);
	assert.equal(sb.querySelectorAll(".strakes-stat-top-cell .strakes-stat-key").length, 1);
});

void test("propiedad sin el texto de detrás (detail: false): solo lo principal, en línea y en cuadro (2026-12-04)", async () => {
	const fm = { ...base, ac: 17, ac_note: "natural armor" };
	const line = await drawWith({ blocks: [{ type: "property", field: "ac", detail: false }] }, fm);
	assert.equal(line.querySelector(".strakes-stat-line")?.textContent?.includes("("), false);
	const box = await drawWith({ blocks: [{ type: "property", field: "ac", detail: false, labelAt: "above", inBox: true, subAt: "below", subDim: true }] }, fm);
	assert.equal(box.querySelectorAll(".strakes-stat-boxed-sub").length, 0);
	const withNote = await drawWith({ blocks: [{ type: "property", field: "ac" }] }, fm);
	assert.equal(withNote.querySelector(".strakes-stat-line")?.textContent?.includes("("), true);
});

void test("rejilla: «Línea después» solo bajo su casilla, y líneas entre columnas (2026-12-04)", async () => {
	const sb = await draw([{ type: "grid", columns: 2, columnLines: true, blocks: [{ type: "property", field: "ac", lineAfter: true }, { type: "property", field: "hp" }] }]);
	const top = sb.querySelector(".strakes-stat-top") as Element;
	assert.deepEqual(kids(top), [".strakes-stat-top-cell.is-property.has-line-after", ".strakes-stat-top-cell.has-line-before.is-property"]);
	const plain = await draw([{ type: "grid", columns: 2, blocks: [{ type: "property", field: "ac" }, { type: "property", field: "hp" }] }]);
	assert.deepEqual(kids(plain.querySelector(".strakes-stat-top") as Element), [".strakes-stat-top-cell.is-property", ".strakes-stat-top-cell.is-property"]);
});

void test("rejilla de tres columnas: con sus columnas, y la raya solo en las que no empiezan fila (2026-12-04)", async () => {
	const p = (field: FieldId): Block => ({ type: "property", field });
	const sb = await draw([{ type: "grid", columns: 3, columnLines: true, blocks: [p("ac"), p("hp"), p("challenge"), p("initiative")] }]);
	const top = sb.querySelector(".strakes-stat-top") as HTMLElement;
	assert.equal(top.style.getPropertyValue("--sb-grid-columns"), "3");
	assert.deepEqual(
		[...top.children].map((c) => c.classList.contains("has-line-before")),
		[false, true, true, false],
	);
	const two = await draw([{ type: "grid", columns: 2, blocks: [p("ac"), p("hp")] }]);
	assert.equal((two.querySelector(".strakes-stat-top") as HTMLElement).getAttribute("style"), null);
});

void test("alineada a la derecha: en línea, suelta o en una rejilla (2026-12-04)", async () => {
	const sb = await draw([{ type: "group", blocks: [{ type: "property", field: "ac", align: "end" }] }, { type: "grid", columns: 2, blocks: [{ type: "property", field: "hp", align: "end" }, { type: "property", field: "challenge" }] }]);
	assert.equal(sb.querySelectorAll(".strakes-stat-line.is-end").length, 1);
	assert.deepEqual(kids(sb.querySelector(".strakes-stat-top") as Element), [".strakes-stat-top-cell.is-property.is-end", ".strakes-stat-top-cell.is-property"]);
});

void test("solo valor: sin etiqueta, con lo de detrás (y sin ello con detail: false) (2026-12-04)", async () => {
	const fm = { ...base, ac: 17, ac_note: "natural armor" };
	const sb = await draw([{ type: "group", blocks: [{ type: "property", field: "ac", labelAt: "none" }, { type: "property", field: "hp", labelAt: "none", detail: false, align: "end" }] }], fm);
	assert.deepEqual(kids(sb.children[0]), [".strakes-stat-line.is-value", ".strakes-stat-line.is-value.is-end"]);
	assert.deepEqual([...sb.children[0].children].map(text), ["17 (Armadura Natural)", "11"]);
});

void test("todas las habilidades: en dos columnas por defecto, en una con allColumns: 1 (2026-12-04)", async () => {
	const two = await draw([{ type: "group", blocks: [{ type: "property", field: "skills", all: true }] }]);
	const one = await draw([{ type: "group", blocks: [{ type: "property", field: "skills", all: true, allColumns: 1 }] }]);
	const cells = (sb: HTMLElement) => sb.querySelector(".strakes-stat-all-skills")?.children.length;
	assert.deepEqual([cells(two), cells(one)], [4 + 9 * 4, 2 + 18 * 2]);
	assert.equal(one.querySelector(".strakes-stat-all-skills.is-one-col") !== null, true);
});

void test("rejilla: una línea vertical (o lo que no es propiedad ni espacio) no hace casilla (2026-12-04)", async () => {
	const p = (field: FieldId): Block => ({ type: "property", field });
	const sb = await draw([{ type: "grid", columns: 3, blocks: [p("ac"), { type: "vline" }, p("hp"), p("challenge")] }]);
	assert.deepEqual([...(sb.querySelector(".strakes-stat-top")?.children ?? [])].map((c) => text(c)?.split(" ")[0]), ["CA", "PG", "VD"]);
});

void test("entrada colocada fuera de su sección: con el icono de su sección si la plantilla los muestra (2026-12-04)", async () => {
	const withIcons = await drawWith({ appearance: { icons: true }, blocks: [{ type: "entry", section: "actions", name: "Lanza" }] });
	assert.equal(withIcons.querySelectorAll(".strakes-stat-entry .strakes-stat-icon.is-actions").length, 1);
	const plain = await drawWith({ blocks: [{ type: "entry", section: "actions", name: "Lanza" }] });
	assert.equal(plain.querySelectorAll(".strakes-stat-icon").length, 0);
});

// 1.6, paso 6: «Entradas sueltas».
const looseFm = {
	...base,
	actions: undefined,
	traits: undefined,
	entries: [
		{ kind: "actions", name: "Lanza", text: "Ataque." },
		{ kind: "reactions", name: "Parada", text: "Para.", loose: true },
		{ name: "Nota", text: "Sin tipo." },
	],
};

void test("entradas sueltas: su sección se parte entre columnas, con el icono de su tipo tras el nombre", async () => {
	const sb = await drawWith({ appearance: { icons: true }, blocks: [{ type: "section", field: "actions" }, { type: "section", field: "loose" }] }, looseFm);
	const loose = sb.querySelector(".strakes-stat-section.is-loose") as Element;
	assert.deepEqual([...loose.querySelectorAll(".strakes-stat-entry")].map(text), ["***Parada:*** Para.", "***Nota:*** Sin tipo."]);
	assert.equal(loose.querySelectorAll(".strakes-stat-icon.is-reactions").length, 1);
	assert.equal(loose.querySelectorAll(".strakes-stat-icon").length, 1);
});

void test("entradas sueltas en tarjetas: el icono de su tipo en la cabecera", async () => {
	const sb = await drawWith({ appearance: { icons: true }, blocks: [{ type: "section", field: "loose", cards: true }] }, looseFm);
	const heads = [...sb.querySelectorAll(".strakes-stat-card-title")];
	assert.deepEqual(heads.map((h) => h.querySelectorAll(".strakes-stat-icon").length), [1, 1, 0]);
	assert.equal(heads[0].querySelectorAll(".is-actions").length, 1);
});

void test("sin «Entradas sueltas» en la plantilla: lo que iría a ella no se dibuja", async () => {
	const sb = await draw([{ type: "section", field: "actions" }], looseFm);
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-entry")].map(text), ["***Lanza:*** Ataque."]);
});

// 2026-12-05: texto compuesto, estilo del texto fijo y línea de tipo sin alineamiento.
const typed = { ...base, alignment: "Lawful Good", subtype: ["Elfo"] };

void test("texto compuesto: valores, etiquetas y textos fijos solo entre campos con valor", async () => {
	const parts = [{ field: "type" }, { text: " " }, { field: "size" }, { text: ", " }, { field: "alignment" }] as const;
	const sb = await draw([{ type: "compound", parts: [...parts] }], typed);
	const el = sb.querySelector(".strakes-stat-compound") as Element;
	assert.equal(el.className, "strakes-stat-compound strakes-stat-as-value");
	assert.equal(text(el), "Humanoide (Elfo) Mediano, Legal Bueno");
	const noSize = await draw([{ type: "compound", parts: [...parts] }], { ...typed, size: undefined });
	assert.equal(text(noSize.querySelector(".strakes-stat-compound")), "Humanoide (Elfo), Legal Bueno");
	const noAlignment = await draw([{ type: "compound", parts: [...parts] }], { ...typed, alignment: undefined });
	assert.equal(text(noAlignment.querySelector(".strakes-stat-compound")), "Humanoide (Elfo) Mediano");
	const nothing = await draw([{ type: "compound", parts: [{ text: "(" }, { field: "gear" }, { text: ")" }] }]);
	assert.equal(nothing.querySelectorAll(".strakes-stat-compound").length, 0);
});

void test("texto compuesto: con etiqueta, delante y detrás, y su texto de «Apariencia»", async () => {
	const sb = await draw([{ type: "compound", style: "subtitle", parts: [{ text: "[" }, { field: "ac", label: true }, { text: " · " }, { field: "hp", label: true }, { text: "]" }] }]);
	const el = sb.querySelector(".strakes-stat-compound") as Element;
	assert.equal(el.className, "strakes-stat-compound strakes-stat-as-subtitle");
	assert.equal(text(el), "[CA 16 · PG 11]");
	assert.deepEqual([...el.querySelectorAll(".strakes-stat-key")].map(text), ["CA", "PG"]);
});

void test("texto fijo con otro texto de «Apariencia»", async () => {
	const sb = await draw([{ type: "text", text: "Nota", style: "highlight" }, { type: "text", text: "Otra" }]);
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-text")].map((e) => e.className), ["strakes-stat-text strakes-stat-as-highlight", "strakes-stat-text"]);
});

void test("línea de tipo sin el alineamiento", async () => {
	const sb = await draw([{ type: "subtitle", field: "typeLine", withAlignment: false }, { type: "subtitle", field: "typeLine" }], typed);
	assert.deepEqual([...sb.querySelectorAll(".strakes-stat-subtitle")].map(text), ["Humanoide Mediano (Elfo)", "Humanoide Mediano (Elfo), Legal Bueno"]);
});

void test("«Línea antes» (2026-12-06): delante de una propiedad y de una sección, y no si están vacías", async () => {
	const sb = await draw([{ type: "group", blocks: [{ type: "property", field: "ac", lineBefore: true }, { type: "property", field: "gear", lineBefore: true }] }]);
	assert.deepEqual(kids(sb.children[0]), [".strakes-stat-rule", ".strakes-stat-line"]);
	const sec = await draw([{ type: "section", field: "actions", lineBefore: true, lineAfter: true }]);
	assert.deepEqual(kids(sec), [".strakes-stat-rule", ".strakes-stat-section", ".strakes-stat-rule"]);
});

void test("rejilla: «Línea antes» sobre su casilla (2026-12-06)", async () => {
	const sb = await draw([{ type: "grid", columns: 2, blocks: [{ type: "property", field: "ac", lineBefore: true }, { type: "property", field: "hp" }] }]);
	assert.deepEqual(kids(sb.querySelector(".strakes-stat-top") as Element), [".strakes-stat-top-cell.is-property.has-rule-before", ".strakes-stat-top-cell.is-property"]);
});

void test("rejilla: una columna de solo Casillas ocupa lo justo, y las demás el resto (2026-12-06, la Tarjeta)", async () => {
	const p = (field: AnyFieldId, style?: "check"): Block => ({ type: "property", field, ...(style ? { style } : {}) });
	const sb = await draw([{ type: "grid", columns: 3, blocks: [p("ac"), p("hp"), p("ritual", "check"), p("initiative"), p("speed"), p("concentration", "check")] }]);
	assert.equal((sb.querySelector(".strakes-stat-top") as HTMLElement).style.getPropertyValue("--sb-grid-template"), "minmax(0, 1fr) minmax(0, 1fr) auto");
	const mixed = await draw([{ type: "grid", columns: 3, blocks: [p("ac"), p("hp"), p("ritual", "check"), p("initiative"), p("speed"), p("challenge")] }]);
	assert.equal((mixed.querySelector(".strakes-stat-top") as HTMLElement).style.getPropertyValue("--sb-grid-template"), "");
	// Revisión del paso 8: una columna vacía no es «de solo Casillas» (la rejilla sigue con columnas iguales).
	const empty = await draw([{ type: "grid", columns: 3, blocks: [p("ac"), p("hp")] }]);
	assert.equal((empty.querySelector(".strakes-stat-top") as HTMLElement).style.getPropertyValue("--sb-grid-template"), "");
});

void test("rejilla: «Anchos de columna» (2026-12-06), con «auto»; las columnas sin peso, como siempre", async () => {
	const p = (field: AnyFieldId, style?: "check"): Block => ({ type: "property", field, ...(style ? { style } : {}) });
	const tpl = async (widths: Extract<Block, { type: "grid" }>["widths"]) =>
		((await draw([{ type: "grid", columns: 3, ...(widths ? { widths } : {}), blocks: [p("ac"), p("hp"), p("ritual", "check")] }])).querySelector(".strakes-stat-top") as HTMLElement).style.getPropertyValue("--sb-grid-template");
	assert.deepEqual([await tpl([3, 2, "auto"]), await tpl([3]), await tpl([1.5, "auto", 1])], ["minmax(0, 3fr) minmax(0, 2fr) auto", "minmax(0, 3fr) minmax(0, 1fr) auto", "minmax(0, 1.5fr) auto minmax(0, 1fr)"]);
});
