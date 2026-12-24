// 1.10, paso 12a (pedido el 2026-12-24, para la hoja de personaje de 2024; rehecho ese día como lo decidió el desarrollador):
// secciones de un origen (clase, subclase, especie, trasfondo y dote), elegidas en «Sección» con el buscador de «Campo».
import { dom } from "./jsdom-dom";
import { readFileSync } from "fs";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { templateUsage } from "../src/statblock/formVisibility";
import { sectionOptions } from "../src/statblock/templateOptions";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass ??= function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass ??= function (this: HTMLElement, c: string) { return this.classList.contains(c); };
// El Markdown, a lo justo: los párrafos y `***nombre***` (como en los tests del 11c.9).
(MarkdownRenderer as unknown as { render: (a: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_a, text, el) => {
	const p = el.appendChild(dom.window.document.createElement("p"));
	const html = text.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
	p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	return Promise.resolve();
};

// ---------- La plantilla ----------
t(
	"se leen los orígenes y «Lanzamiento de conjuros»; un campo desconocido, no",
	normalizeTemplate({ name: "T", blocks: [{ type: "section", field: "species" }, { type: "section", field: "class", spells: true }, { type: "section", field: "x" }] })?.blocks,
	[{ type: "section", field: "species" }, { type: "section", field: "class", spells: true }],
);
t(
	"formulario: la de origen solo pide los conjuros si los incluye",
	[templateUsage({ blocks: [{ type: "section", field: "class" }] }).sections.has("spellcasting"), templateUsage({ blocks: [{ type: "section", field: "class", spells: true }] }).sections.has("spellcasting")],
	[false, true],
);

// ---------- En la hoja ----------
const note = {
	statblock: "dnd5e-2024",
	name: "Danavar",
	pc: true,
	classes: [{ class: "Druida", level: 5, subclass: "Círculo de las Estrellas" }],
	spellcasting: [{ ability: "wis", origin: { type: "class" }, levels: [{ level: 1, slots: 2, spells: [{ spell: "Bendición", prepared: true }] }] }],
	entries: [
		{ name: "Forma Salvaje", kind: "bonus_actions", origin: { type: "class" }, text: "Te transformas." },
		{ name: "Mapa Estelar", kind: "traits", origin: { type: "subclass" }, text: "Un mapa." },
		{ name: "Druídico", kind: "traits", origin: { type: "class" }, text: "Hablas druídico." },
		{ name: "Ingenioso", kind: "traits", origin: { type: "species" }, text: "Inspiración." },
		{ name: "Alerta", kind: "traits", origin: { type: "feat" }, text: "Iniciativa." },
		{ name: "Sin nada", kind: "traits", text: "Suelto." },
	],
};
const sheet = (blocks: unknown[]) => ({ ...BUILTIN_TEMPLATE, blocks }) as StatblockTemplate;
async function draw(blocks: unknown[]): Promise<HTMLElement> {
	const el = dom.window.document.createElement("div");
	await renderStatblock({} as never, el, statblockLayout(readStatblock(note, "Danavar"), { template: sheet(blocks), catalog: { customConditions: [], conditionOverrides: {} } }), "x.md", {} as never, 1);
	return el;
}
const names = (s: Element) => [...s.querySelectorAll(".strakes-stat-entry-name")].map((n) => (n.textContent ?? "").replace(/[.:]$/, "").replace(/\s*\(.*\)$/, ""));
async function sections(blocks: unknown[]): Promise<string[][]> {
	return [...(await draw(blocks)).querySelectorAll(".strakes-stat-section")].map(names);
}
void (async () => {
	t(
		"cada una, todas las de su origen y de cualquier tipo, en el orden de la nota",
		await sections([{ type: "section", field: "class" }, { type: "section", field: "subclass" }, { type: "section", field: "species" }, { type: "section", field: "feat" }, { type: "section", field: "loose" }]),
		[["Forma Salvaje", "Druídico"], ["Mapa Estelar"], ["Ingenioso"], ["Alerta"], ["Sin nada"]],
	);
	t(
		"también en la de su tipo; a las sueltas, lo que no sale en ninguna",
		await sections([{ type: "section", field: "traits" }, { type: "section", field: "class" }, { type: "section", field: "loose" }]),
		[["Mapa Estelar", "Druídico", "Ingenioso", "Alerta", "Sin nada"], ["Forma Salvaje", "Druídico"]],
	);
	t(
		"sin sección de su tipo ni de su origen, a las sueltas",
		await sections([{ type: "section", field: "class" }, { type: "section", field: "loose" }]),
		[["Forma Salvaje", "Druídico"], ["Mapa Estelar", "Ingenioso", "Alerta", "Sin nada"]],
	);
	t("una sin ninguna de su origen, no se dibuja", await sections([{ type: "section", field: "background" }]), []);
	{
		const el = await draw([{ type: "section", field: "class" }]);
		const title = el.querySelector(".strakes-stat-section-title")?.textContent;
		t("título, el del origen; sin el lanzamiento de conjuros", [title, el.querySelectorAll(".strakes-stat-spell-line, .strakes-stat-spells").length > 0 || (el.textContent ?? "").includes("Bendición")], ["Clase", false]);
	}
	{
		const el = await draw([{ type: "section", field: "class", spells: true }]);
		const text = el.querySelector(".strakes-stat-section")?.textContent ?? "";
		t("«Lanzamiento de conjuros»: delante, con su nombre", [text.includes("Bendición"), text.indexOf("Lanzamiento de conjuros") >= 0 && text.indexOf("Lanzamiento de conjuros") < text.indexOf("Forma Salvaje")], [true, true]);
	}
	{
		const titles = async (f: string) => (await draw([{ type: "section", field: f }])).querySelector(".strakes-stat-section-title")?.textContent;
		t("títulos: el nombre del origen, «Dotes» en plural", [await titles("subclass"), await titles("species"), await titles("feat")], ["Subclase", "Especie", "Dotes"]);
	}
})();

// ---------- El editor ----------
{
	const o = sectionOptions({ usedSections: new Set(["class", "traits"]) });
	t(
		"«Sección»: «Entradas Sueltas» arriba sin grupo; luego «Secciones» y «Orígenes» (con «PJ»)",
		o.map((x) => [x.label, x.group ?? "", x.icon, x.tag?.text ?? ""].join("|")),
		[
			"Entradas Sueltas|||",
			"Rasgos|Secciones|check|",
			"Lanzamiento de Conjuros|Secciones||",
			"Acciones|Secciones||",
			"Acciones Adicionales|Secciones||",
			"Reacciones|Secciones||",
			"Acciones Legendarias|Secciones||",
			"Acciones de Guarida|Secciones||",
			"Clase|Orígenes|check|PJ",
			"Subclase|Orígenes||PJ",
			"Especie|Orígenes||PJ",
			"Trasfondo|Orígenes||PJ",
			"Dotes|Orígenes||PJ",
		],
	);
	const src = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("editor: «Lanzamiento de conjuros» solo en las de origen; ya no está el desplegable «Origen»", [src.includes('if (isOriginSection(b.field)) toggle(opt("originSpells"), "spells", false)'), src.includes("sectionOrigin")], [true, false]);
}
