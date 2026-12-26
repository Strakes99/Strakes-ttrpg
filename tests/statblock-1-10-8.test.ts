// 1.10, paso 8: opciones de clase de las entradas (maqueta 5.4): lectura, claves de lo gastado, plantilla, maqueta y dibujo.
import { dom } from "./jsdom-dom";
import { Component, MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { cleanValue } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { applyUsed, isPerRound, remapListKeys, swapMove, useKey } from "../src/statblock/uses";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

// Un Markdown con lo que hace falta: «***nombre***» y un párrafo por cada bloque separado por una línea en blanco.
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		const html = block.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const superiority = {
	name: "Superioridad en Combate",
	text: "Tienes dados de superioridad.",
	options: {
		title: "Maniobras",
		max: 3,
		items: [
			{ name: "Ataque de Precisión", text: "Cuando haces una tirada de ataque…", chosen: true },
			{},
			{ name: "Riposte", text: "Cuando una criatura falla…", chosen: true, uses: 1, recovery: ["long"] },
			{ name: "Amenazar" },
		],
	},
};
const note = (entry: Record<string, unknown>) => ({ statblock: "dnd5e-2024", name: "X", pc: true, entries: [{ kind: "traits", ...entry }] });
const layoutOf = (entry: Record<string, unknown>, template: Partial<StatblockTemplate> = {}) =>
	statblockLayout(readStatblock(note(entry), "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog });
async function draw(entry: Record<string, unknown>, template: Partial<StatblockTemplate> = {}): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, parent, layoutOf(entry, template), "x.md", new Component() as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
// El símbolo de una marca va unido a su nombre con U+2060 (sin anchura; 11c.6): aquí, como el espacio que se ve.
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\s\u2060]+/g, " ").trim() ?? null;

void (async () => {
	// Lectura: las vacías no se leen y conservan su posición; elegida, máximo y usos.
	const sb = readStatblock(note(superiority), "X");
	const opts = sb.entries[0].options;
	t("lectura: título y máximo", [opts?.title, opts?.max], ["Maniobras", 3]);
	t(
		"lectura: las opciones con nombre o texto, con su posición",
		opts?.items.map((o) => [o.name, o.chosen, o.index, o.uses ?? null]),
		[
			["Ataque de Precisión", true, 0, null],
			["Riposte", true, 2, 1],
			["Amenazar", false, 3, null],
		],
	);
	t("lectura: sin opciones ni título, nada", readStatblock(note({ name: "A", options: { items: [{}] } }), "X").entries[0].options, undefined);
	t("lectura: una entrada con solo opciones se lee", readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ options: { items: [{ name: "Lobo" }] } }] }, "X").entries.length, 1);

	// Lo gastado: `entries.0.options.items.2`, por ronda según su recuperación, y sigue a la entrada al moverla.
	const key = useKey({ kind: "option", list: "entries", index: 0, option: 2 });
	t("clave de una opción", key, "entries.0.options.items.2");
	applyUsed(sb, new Map([[key, 1]]));
	t("lo gastado se aplica a su opción", sb.entries[0].options?.items.map((o) => o.used), [0, 1, 0]);
	t("por ronda: según su recuperación", isPerRound(sb, { kind: "option", list: "entries", index: 0, option: 2 }), false);
	t("al mover la entrada, lo gastado de su opción la sigue", [...remapListKeys(new Map([[key, 1]]), "entries", swapMove(0, 1)).keys()], ["entries.1.options.items.2"]);
	t("al mover una opción, lo gastado la sigue", [...remapListKeys(new Map([[key, 1]]), "entries.0.options.items", swapMove(2, 1)).keys()], ["entries.0.options.items.1"]);

	// Al guardar: una opción vacía con otras detrás se queda como `{}` (lo gastado va por posición).
	t("guardar: las vacías del medio se quedan", cleanValue({ options: { items: [{ name: "A" }, { name: "" }, { name: "B" }, { name: "" }] } }), { options: { items: [{ name: "A" }, {}, { name: "B" }] } });

	// La plantilla guarda las dos opciones.
	const tpl = normalizeTemplate({ name: "P", blocks: [], optionsShow: "all", optionsLook: "names" });
	t("plantilla: «cuáles» y «cómo»", [tpl?.optionsShow, tpl?.optionsLook], ["all", "names"]);
	t("plantilla: valores desconocidos fuera", [normalizeTemplate({ name: "P", blocks: [], optionsShow: "x", optionsLook: "x" })?.optionsShow, normalizeTemplate({ name: "P", blocks: [], optionsShow: "x", optionsLook: "x" })?.optionsLook], [undefined, undefined]);

	// Maqueta: por defecto, solo las elegidas, el título con la cuenta y la opción con usos con su paréntesis y casillas.
	const laid = layoutOf(superiority).sections.flatMap((s) => s.entries)[0].options;
	t("maqueta: título con la cuenta", laid?.title, "Maniobras (2/3)");
	t("maqueta: solo las elegidas, desplegadas", [laid?.look, laid?.items.map((o) => o.name)], ["open", ["Ataque de Precisión", "Riposte (1/descanso largo)"]]);
	t("maqueta: las casillas de la opción, con su clave", laid?.items[1].boxes?.ref, { kind: "option", list: "entries", index: 0, option: 2 });
	const all = layoutOf(superiority, { optionsShow: "all" }).sections.flatMap((s) => s.entries)[0].options;
	t("maqueta, «Todas»: también las no elegidas", all?.items.map((o) => [o.name, o.chosen]), [
		["Ataque de Precisión", true],
		["Riposte (1/descanso largo)", true],
		["Amenazar", false],
	]);
	t("maqueta: sin máximo ni título, «Opciones» sin cuenta", layoutOf({ name: "Formas", options: { items: [{ name: "Lobo", chosen: true }] } }).sections.flatMap((s) => s.entries)[0].options?.title, "Opciones");
	t("maqueta: sin ninguna elegida, sin opciones", layoutOf({ name: "Formas", text: "T.", options: { items: [{ name: "Lobo" }] } }).sections.flatMap((s) => s.entries)[0].options, undefined);
	const below = layoutOf(superiority, { recovery: "below" }).sections.flatMap((s) => s.entries)[0].options?.items[1];
	t("maqueta, recuperación debajo: el nombre sin paréntesis y la recuperación aparte", [below?.name, below?.recovery], ["Riposte", ["Descanso largo: todos los usos"]]);

	// Dibujo desplegado: detrás del texto, el título y «Nombre. texto» por opción, con las casillas tras el nombre.
	const open = await draw(superiority);
	const wrap = open.querySelector(".strakes-stat-options.is-open") as HTMLElement;
	t("desplegadas: el título", text(wrap.querySelector(".strakes-stat-options-title")), "Maniobras (2/3)");
	t(
		"desplegadas: una línea por opción",
		Array.from(wrap.querySelectorAll(".strakes-stat-option")).map(text),
		["● Ataque de Precisión. Cuando haces una tirada de ataque…", "● Riposte (1/descanso largo). Cuando una criatura falla…"],
	);
	t("desplegadas: las casillas tras el nombre", wrap.querySelector(".strakes-stat-option-name + .strakes-stat-boxes, .strakes-stat-option-name + *")?.querySelectorAll("input").length, 1);
	t("desplegadas: detrás del texto de la entrada", open.querySelector(".strakes-stat-entry")?.lastElementChild?.classList.contains("strakes-stat-options"), true);
	const grey = await draw(superiority, { optionsShow: "all" });
	t("«Todas»: las no elegidas, en gris", Array.from(grey.querySelectorAll(".strakes-stat-option.is-unchosen")).map(text), ["○ Amenazar"]);

	// Solo los nombres: «Maniobras (2/3): A, B.».
	const names = await draw(superiority, { optionsLook: "names" });
	t("solo los nombres: en una línea", text(names.querySelector(".strakes-stat-options-line")), "Maniobras (2/3): ● Ataque de Precisión, ● Riposte (1/descanso largo).");
	t("solo los nombres: las casillas tras el suyo", names.querySelectorAll(".strakes-stat-options-line input").length, 1);

	// Plegadas: las que tienen texto, plegables y cerradas; sin texto, solo el nombre.
	const folded = await draw({ ...superiority, options: { ...superiority.options, items: [...superiority.options.items, { name: "Lobo", chosen: true }] } }, { optionsLook: "folded" });
	const det = Array.from(folded.querySelectorAll("details.strakes-stat-option")) as HTMLDetailsElement[];
	t("plegadas: las de texto, cerradas, con su nombre fuera", [det.length, det.map((d) => d.open), det.map((d) => text(d.querySelector("summary")))], [2, [false, false], ["● Ataque de Precisión", "● Riposte (1/descanso largo)"]]);
	t("plegadas: sin texto, solo el nombre", text(folded.querySelector("div.strakes-stat-option")), "● Lobo");

	// En tarjeta, también.
	const card = await draw(superiority, { blocks: [{ type: "section", field: "traits", cards: true }] });
	t("en tarjeta: las opciones detrás del texto", text(card.querySelector(".strakes-stat-card .strakes-stat-options-title")), "Maniobras (2/3)");
})();
