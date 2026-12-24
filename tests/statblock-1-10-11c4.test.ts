// 1.10, paso 11c.4 (maqueta «Rejilla con cualquier bloque», aprobada el 2026-12-20): cada bloque de una rejilla es una
// casilla, menos «Línea» y «Línea vertical» (R1); una casilla sin nada deja su hueco y una fila sin nada no se dibuja
// (R2); «Apilar con poco sitio» (R3). El editor no deja meter las líneas en una rejilla: se comprueba su código.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { Block, BUILTIN_TEMPLATE, gridCells, inGrid, normalizeTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createElement("p")).textContent = text;
	return Promise.resolve();
};

const base = {
	statblock: "dnd5e-2024",
	name: "Guardia",
	ac: 16,
	hp: 11,
	str: 13,
	cr: "1/8",
	actions: [{ name: "Lanza", text: "Ataque." }],
	traits: [{ name: "Alerta", text: "No se le sorprende." }],
};

async function draw(blocks: Block[]): Promise<HTMLElement> {
	const layout = statblockLayout(readStatblock(base, "Guardia"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog: { customConditions: [], conditionOverrides: {} } });
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const cells = (sb: Element) => [...sb.querySelectorAll(".strakes-stat-top > .strakes-stat-top-cell")];
const prop = (field: "ac" | "hp" | "speed"): Block => ({ type: "property", field });

// ---------- Formato ----------
{
	const tpl = normalizeTemplate({ name: "T", blocks: [{ type: "grid", columns: 3, stack: true, blocks: [] }, { type: "grid", columns: 2, stack: "sí", blocks: [] }] });
	t("«Apilar con poco sitio» se lee de la plantilla; si no es sí o no, no", tpl?.blocks, [
		{ type: "grid", columns: 3, blocks: [], stack: true },
		{ type: "grid", columns: 2, blocks: [] },
	]);
	const g: Extract<Block, { type: "grid" }> = { type: "grid", columns: 2, blocks: [{ type: "line" }, { type: "section", field: "traits" }, { type: "vline" }, { type: "space" }, { type: "group", blocks: [] }] };
	t("R1: hacen casilla todos menos las líneas", gridCells(g).map((b) => b.type), ["section", "space", "group"]);
	t("R1: qué puede ir en una rejilla", (["line", "vline", "section", "grid", "property"] as const).map((x) => inGrid(x)), [false, false, true, true, true]);
}

// ---------- Dibujo ----------
void test("R1: un grupo y una sección en sus casillas, con todo lo suyo", async () => {
	const sb = await draw([{ type: "grid", columns: 2, widths: [1, 2], blocks: [{ type: "group", blocks: [prop("ac"), prop("hp")] }, { type: "section", field: "traits" }] }]);
	const c = cells(sb);
	assert.equal(c.length, 2);
	assert.deepEqual([...c[0].querySelectorAll(".strakes-stat-line")].map(text), ["CA 16", "PG 11"]);
	assert.equal(c[1].querySelector(".strakes-stat-section-title")?.textContent, "Rasgos");
	assert.equal(text(c[1]).includes("Alerta"), true);
	// La letra de los valores, solo en las casillas de propiedad.
	assert.deepEqual(c.map((x) => x.classList.contains("is-property")), [false, false]);
	assert.equal((sb.querySelector(".strakes-stat-top") as HTMLElement).style.getPropertyValue("--sb-grid-template"), "minmax(0, 1fr) minmax(0, 2fr)");
});

void test("R1: las líneas no hacen casilla ni se dibujan; una rejilla dentro de otra, sí", async () => {
	const sb = await draw([{ type: "grid", columns: 2, blocks: [prop("ac"), { type: "line" }, { type: "vline" }, { type: "grid", columns: 1, blocks: [prop("hp")] }] }]);
	const outer = sb.querySelector(".strakes-stat-top") as Element;
	assert.equal(outer.children.length, 2);
	assert.equal(text(outer.children[1].querySelector(".strakes-stat-top")), "PG 11");
	assert.equal(sb.querySelectorAll(".strakes-stat-rule, .strakes-stat-vrule").length, 0);
	assert.deepEqual(cells(sb).map((x) => x.classList.contains("is-property")), [true, false, true]);
});

void test("R2: una casilla sin nada deja su hueco; una fila sin nada no se dibuja", async () => {
	// Fila 1: una sección sin entradas y un espacio (nada); fila 2: la CA y un grupo vacío (hueco).
	const sb = await draw([{ type: "grid", columns: 2, blocks: [{ type: "section", field: "reactions" }, { type: "space" }, prop("ac"), { type: "group", blocks: [{ type: "property", field: "vulnerabilities" }] }] }]);
	const c = cells(sb);
	assert.deepEqual(c.map(text), ["CA 16", ""]);
	const empty = await draw([{ type: "grid", columns: 2, blocks: [{ type: "section", field: "reactions" }, { type: "space" }] }]);
	assert.equal(empty.querySelector(".strakes-stat-top, .strakes-stat-top-stack"), null);
});

void test("R3: «Apilar con poco sitio», en su contenedor con el número de columnas; con una columna, nada", async () => {
	const sb = await draw([{ type: "grid", columns: 3, stack: true, blocks: [prop("ac"), prop("hp"), prop("speed")] }]);
	const wrap = sb.querySelector(".strakes-stat-top-stack");
	assert.equal(wrap?.className, "strakes-stat-top-stack is-stack-3");
	assert.equal(wrap?.children[0].className, "strakes-stat-top");
	const one = await draw([{ type: "grid", columns: 1, stack: true, blocks: [prop("ac")] }]);
	assert.equal(one.querySelector(".strakes-stat-top-stack"), null);
	const off = await draw([{ type: "grid", columns: 3, blocks: [prop("ac")] }]);
	assert.equal(off.querySelector(".strakes-stat-top-stack"), null);
});

void test("«Línea antes» de una rejilla apilada, delante de su contenedor", async () => {
	const sb = await draw([{ type: "grid", columns: 2, stack: true, lineBefore: true, blocks: [prop("ac"), prop("hp")] }]);
	const wrap = sb.querySelector(".strakes-stat-top-stack") as Element;
	assert.equal(wrap.previousElementSibling?.className, "strakes-stat-rule");
});

void test("lo de después de la rejilla sigue en la capa de su grupo", async () => {
	const sb = await draw([{ type: "group", blocks: [prop("ac"), { type: "grid", columns: 2, blocks: [{ type: "group", blocks: [prop("hp")] }, prop("speed")] }, { type: "property", field: "cr" }] }]);
	assert.equal(sb.querySelectorAll(":scope > .strakes-stat-lines").length, 1);
});

// ---------- Estilos ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	const look = readFileSync("src/statblock/lookPick.ts", "utf8");
	t("la letra de los valores, solo en las casillas de propiedad (también al pulsar en la vista previa)", [/\.strakes-stat-top-cell\.is-property,/.test(css), /\.strakes-stat-top-cell\.is-property,/.test(look)], [true, true]);
	t("una casilla no se ensancha con lo de dentro", /\.strakes-stat-top-cell \{\n\tmin-width: 0;/.test(css), true);
	t("R3: el contenedor y un tope por número de columnas (12 em cada una y 1 em de hueco)", [
		/\.strakes-stat-top-stack \{\n\tcontainer: strakes-grid \/ inline-size;/.test(css),
		...[25, 38, 51, 64, 77].map((w, i) => css.includes(`@container strakes-grid (max-width: ${w}em) {\n\t.strakes-stat-top-stack.is-stack-${i + 2} > .strakes-stat-top {\n\t\tgrid-template-columns: minmax(0, 1fr);`)),
	], [true, true, true, true, true, true]);
	t("R3: apiladas, sin las líneas entre columnas", css.includes(".strakes-stat-top-stack.is-stack-3 > .strakes-stat-top > .has-line-before::before {\n\t\tdisplay: none;"), true);
}

// ---------- Editor ----------
{
	const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
	const es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
	const en = JSON.parse(readFileSync("src/i18n/locales/en.json", "utf8")) as Record<string, string>;
	t("R1: «Añadir bloque» en una rejilla, sin las líneas", /types\.filter\(\(t\) => !inGridNow \|\| inGrid\(t\)\)/.test(view), true);
	t("R1: sin «Meter en una rejilla» ni sacarla a una", [/WRAPS\.filter\(\(t\) => fits \|\| t !== "grid"\)/.test(view), /!fits && blockAt\(root, path\.slice\(0, -2\)\)\?\.type === "grid"/.test(view)], [true, true]);
	t("R1: al arrastrar, no cae en una rejilla", [/fits\(b\)\) return "inside";/.test(view), /if \(!fits\(blockAt\(root, path\.slice\(0, -1\)\)\)\) return null;/.test(view)], [true, true]);
	t("R3: la opción, solo con más de una columna (con escalón desde el 11c.8c, U7)", /if \(b\.columns > 1\) under\(\(\) => toggle\(opt\("stack"\), "stack", false, opt\("stackDesc"\)\)\);/.test(options), true);
	t("textos", [es["templateEditor.opt.gridHint"], es["templateEditor.opt.stack"], es["templateEditor.opt.stackDesc"], en["templateEditor.opt.gridHint"], en["templateEditor.opt.stack"]], [
		"Un bloque por casilla, por filas; «Espacio» deja una vacía.",
		"Apilar con poco sitio",
		"Pone las casillas una debajo de otra cuando no caben.",
		"One block per cell, by rows; “Space” leaves one empty.",
		"Stack when narrow",
	]);
}
