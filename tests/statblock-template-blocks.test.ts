// 1.6, paso 2: dibujar cualquier plantilla. Bloques nuevos (fila, línea, texto fijo, plegable), opciones nuevas
// (etiqueta y título propios, línea detrás, ocultar si está vacío, tamaño del título, tabla sin puntuaciones) y el
// campo de las salvaciones en una línea. Se dibuja en jsdom.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { Block, BUILTIN_TEMPLATE } from "../src/statblock/template";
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
	assert.deepEqual(kids(sb), [".strakes-stat-section", "hr.strakes-stat-rule", ".strakes-stat-text", ".strakes-stat-section"]);
	assert.equal(text(sb.querySelector(".strakes-stat-text")), "*Notas del DM*");
});

void test("texto fijo vacío: no se dibuja", async () => {
	const sb = await draw([{ type: "text", text: "  " }]);
	assert.equal(sb.children.length, 0);
});

void test("línea dentro de un grupo: en su capa", async () => {
	const sb = await draw([{ type: "group", blocks: [{ type: "property", field: "ac" }, { type: "line" }, { type: "property", field: "hp" }] }]);
	assert.deepEqual(kids(sb.children[0]), [".strakes-stat-line", "hr.strakes-stat-rule", ".strakes-stat-line"]);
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
	assert.deepEqual(kids(sb), [".strakes-stat-lines", "details.strakes-stat-collapsible", ".strakes-stat-lines"]);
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
	assert.deepEqual(kids(sb.children[0]), [".strakes-stat-line", "hr.strakes-stat-rule"]);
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
	assert.deepEqual(kids(sb), [".strakes-stat-section", "hr.strakes-stat-rule"]);
	assert.equal(text(sb.querySelector(".strakes-stat-section-title")), "Lo que hace");
});

void test("tamaño del título: clase del encabezado (el 2, sin clase)", async () => {
	const classes = async (size?: number) => (await draw([{ type: "title", field: "name", ...(size !== undefined ? { size } : {}) }])).querySelector(".strakes-stat-name")?.className;
	assert.deepEqual([await classes(), await classes(2), await classes(1), await classes(4), await classes(9)], [
		"strakes-stat-name",
		"strakes-stat-name",
		"strakes-stat-name is-h1",
		"strakes-stat-name is-h4",
		"strakes-stat-name",
	]);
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
	assert.deepEqual(await abilityRows({ type: "abilities" }), ["Fue…", "13…", "+1…Mod", "+1…Salv."]);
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
		template: { ...BUILTIN_TEMPLATE, appearance: { title: { color: "red" }, shadow: true } },
		catalog: { customConditions: [], conditionOverrides: {} },
	});
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	const sb = parent.querySelector(".strakes-statblock") as HTMLElement;
	assert.equal(sb.className, "strakes-statblock is-cols-1 has-shadow");
	assert.equal(sb.style.getPropertyValue("--sb-title-color"), "var(--color-red)");
});

void test("sin apariencia: sin estilo ni clases de más", async () => {
	const sb = await draw([{ type: "title", field: "name" }]);
	assert.equal(sb.className, "strakes-statblock is-cols-1");
	assert.equal(sb.getAttribute("style"), null);
});
