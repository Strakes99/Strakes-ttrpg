// 1.10, paso 11c.7b (maqueta del 11c.7, §2 y §3): las opciones elegidas en la fila de «Datos en grande» y el «Salto de
// fila» de los datos destacados, los usos con nombre y las opciones.
import { readFileSync } from "node:fs";
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { cleanValue } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const maneuvers = (extra: Record<string, unknown> = {}) => ({
	title: "Maniobras",
	max: 3,
	items: [
		{ name: "Ataque de precisión", chosen: true },
		{ name: "Finta", chosen: true },
		{ name: "Barrido" },
	],
	...extra,
});
const magnus = (entry: Record<string, unknown> = {}) =>
	readStatblock({ statblock: "dnd5e-2024", name: "Magnus", entries: [{ name: "Superioridad en combate", kind: "traits", highlights: [{ label: "Dado", value: "d8" }], options: maneuvers(), ...entry }] }, "Magnus");
const layoutOf = (entry: Record<string, unknown> = {}, section: Record<string, unknown> = {}) =>
	statblockLayout(magnus(entry), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "traits", cards: true, bigData: true, ...section }] as StatblockTemplate["blocks"] }, catalog });
/** Las filas de la tarjeta: cada una, sus celdas («etiqueta valor»); y el título de las opciones. */
const draw = async (entry: Record<string, unknown> = {}, section: Record<string, unknown> = {}) => {
	const el = dom.window.document.createElement("div");
	await renderStatblock({} as never, el, layoutOf(entry, section), "x.md", {} as never, 1);
	const rows = [...el.querySelectorAll(".strakes-stat-card > .strakes-stat-bignums")].map((r) =>
		[...r.querySelectorAll(":scope > .strakes-stat-bignum, :scope > .strakes-stat-bignum-group")].map((c) => {
			const value = c.querySelector(".strakes-stat-bignum-value");
			const label = c.querySelector(".strakes-stat-bignum-label, .strakes-stat-bignum-group-label");
			return [value?.querySelector(".strakes-stat-boxes") ? "☐" : value?.textContent, label?.textContent].join(" ");
		}),
	);
	return { rows, title: el.querySelector(".strakes-stat-options-title")?.textContent };
};

// ---------- Leer ----------
{
	const sb = magnus({ highlights: [{ label: "Dado", value: "d8", break: true }, { label: "CD", value: "14", break: "x" }], counters: [{ name: "Tomo", uses: 3, break: true }], options: maneuvers({ data_row: "both", break: true }) });
	const e = sb.entries[0];
	t("leer: «Salto de fila» de los datos destacados, solo `true`", e.highlights, [{ label: "Dado", value: "d8", break: true }, { label: "CD", value: "14" }]);
	t("leer: «Salto de fila» de los usos con nombre", e.counters?.[0].break, true);
	t("leer: «En la fila de datos» y «Salto de fila» (con su nombre encima, al probar el 11c.7c) de las opciones", [e.options?.data_row, e.options?.break], ["both", true]);
	t("leer: «En la fila de datos: No»", magnus({ options: maneuvers({ data_row: "none" }) }).entries[0].options?.data_row, "none");
	t("leer: un valor desconocido, no", magnus({ options: maneuvers({ data_row: "x" }) }).entries[0].options?.data_row, undefined);
	t("guardar: se quedan", cleanValue({ options: { data_row: "none", break: true }, highlights: [{ label: "A", break: true }] }), { options: { data_row: "none", break: true }, highlights: [{ label: "A", break: true }] });
}

// ---------- Plantilla ----------
{
	const blocks = normalizeTemplate({ name: "T", blocks: [{ type: "section", field: "traits", cards: true, bigData: true, optionsData: "chosen" }, { type: "entry", section: "traits", name: "X", card: true, optionsData: "both" }, { type: "section", field: "actions", optionsData: "x" }] })?.blocks as { optionsData?: string }[];
	t("plantilla: «Opciones elegidas» en la sección y en la entrada suelta; un valor desconocido, no", blocks.map((b) => b.optionsData), ["chosen", "both", undefined]);
	const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("editor: debajo de «Fila de datos», con No por defecto", options.includes('dropdown(opt("optionsData"), "optionsData", [\n\t\t\t\t\t["", opt("optionsDataNone")],'), true);
}

// ---------- Maqueta ----------
{
	t("maqueta: la etiqueta, las elegidas y el máximo", layoutOf().sections[0].entries[0].optionsData, { label: "Maniobras", chosen: 2, max: 3 });
	t("maqueta: con lo de la entrada", layoutOf({ options: maneuvers({ data_row: "none", break: true }) }).sections[0].entries[0].optionsData, { label: "Maniobras", chosen: 2, max: 3, row: "none", break: true });
	t("maqueta: sin título, «Opciones»", layoutOf({ options: { ...maneuvers(), title: "" } }).sections[0].entries[0].optionsData?.label, "Opciones");
}

// ---------- Dibujo ----------
void (async () => {
	t("sin «Opciones elegidas»: solo los datos; el título, con la cuenta", await draw(), { rows: [["d8 Dado"]], title: "Maniobras (2/3)" });
	t("«Máximo»: detrás de los datos (J3); el título, sin la cuenta", await draw({}, { optionsData: "max" }), { rows: [["d8 Dado", "3 Maniobras"]], title: "Maniobras" });
	t("«Elegidas / máximo»", (await draw({}, { optionsData: "chosen" })).rows, [["d8 Dado", "2 / 3 Maniobras"]]);
	t("«En dos celdas» (J2): el máximo y «Elegidas»", (await draw({}, { optionsData: "both" })).rows, [["d8 Dado", "3 Maniobras", "2 Elegidas"]]);
	t("sin máximo: solo las elegidas; con «Máximo», nada", [(await draw({ options: maneuvers({ max: undefined }) }, { optionsData: "chosen" })).rows, (await draw({ options: maneuvers({ max: undefined }) }, { optionsData: "max" })).rows], [[["d8 Dado", "2 Maniobras"]], [["d8 Dado"]]]);
	t("la entrada manda: «No» con la plantilla en «Máximo»", await draw({ options: maneuvers({ data_row: "none" }) }, { optionsData: "max" }), { rows: [["d8 Dado"]], title: "Maniobras (2/3)" });
	t("la entrada manda: «En dos celdas» con la plantilla en «No»", (await draw({ options: maneuvers({ data_row: "both" }) })).rows, [["d8 Dado", "3 Maniobras", "2 Elegidas"]]);
	t("sin «Fila de datos», nada en la fila", (await draw({ options: maneuvers({ data_row: "both" }) }, { bigData: undefined })).rows, []);
	// Salto de fila (§3): en «Superioridad», la CD y los usos van en la fila siguiente.
	const highlights = [{ label: "Dado", value: "d8" }, { label: "Superioridad", value: "4", break: true }, { label: "CD", value: "14" }];
	t("salto en un dato destacado: lo que sigue, en otra fila", (await draw({ highlights, uses: 4, recovery: ["short_rest"] })).rows, [["d8 Dado", "4 Superioridad"], ["14 CD", "☐ Usos"]]);
	t("salto en el último dato: los usos, en otra fila", (await draw({ highlights: [{ label: "Dado", value: "d8", break: true }], uses: 4 })).rows, [["d8 Dado"], ["☐ Usos"]]);
	t("salto tras las opciones", (await draw({ options: maneuvers({ break: true }), uses: 2 }, { optionsData: "both" })).rows, [["d8 Dado", "3 Maniobras", "2 Elegidas"], ["☐ Usos"]]);
	t("salto en un uso con nombre", (await draw({ counters: [{ name: "Tomo", uses: 3, break: true }, { name: "Pluma", uses: 1 }] })).rows, [["d8 Dado", "☐ Tomo"], ["☐ Pluma"]]);
	t("un salto al final, sin fila vacía", (await draw({ highlights: [{ label: "Dado", value: "d8", break: true }] })).rows, [["d8 Dado"]]);
})();

// ---------- Formulario y estilos ----------
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("formulario: la columna «Salto de fila» en los datos destacados y en los usos con nombre", [form.includes("usesDisplay(grid, c);\n\t\t\trowBreak(grid, c);"), form.includes('input(grid, h, "value", { links: true });\n\t\t\trowBreak(grid, h);')], [true, true]);
	t("formulario: en las opciones, «En la fila de datos» (con «Según la plantilla») y «Salto de fila» (con su nombre encima, desde la prueba del 11c.7c)", form.includes('["", T("sbForm.usesDisplayTemplate")],') && form.includes('check(field(head, T("sbForm.rowBreak"), "is-center"), ""'), true);
	const css = readFileSync("src/styles.css", "utf8");
	t("estilos: dos filas seguidas, una sola línea entre ellas", css.includes(".strakes-stat-bignums + .strakes-stat-bignums {\n\tborder-top: none;"), true);
}
