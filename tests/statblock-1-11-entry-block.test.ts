// 1.11, paso 4a: el bloque «Entrada» se elige por su nombre (Z18), también con recarga o usos (5.1), y «Convertir en
// entradas» conserva las que se llaman igual, los plegables y las opciones de las listas de conjuros (5.2).
import { dom } from "./jsdom-dom";
import { Component } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { readStatblock } from "../src/statblock/data";
import { templateUsage } from "../src/statblock/formVisibility";
import { statblockLayout } from "../src/statblock/layout";
import { renderStatblock } from "../src/statblock/render";
import { Block, BUILTIN_TEMPLATE, normalizeTemplate } from "../src/statblock/template";
import { sectionToEntries } from "../src/statblock/templateEdit";
import { setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
(globalThis as Record<string, unknown>).HTMLDetailsElement = dom.window.HTMLDetailsElement;

const note = {
	statblock: "dnd5e-2024",
	name: "Dragón",
	entries: [
		{ kind: "traits", name: "Aliento", text: "Rasgo." },
		{ kind: "actions", name: "Aliento", text: "Primera." },
		{ kind: "actions", name: "Aliento", text: "Segunda." },
		{ kind: "actions", name: "Aliento de fuego", recovery: [{ roll: "5-6" }], uses: 3, text: "Quema." },
		{ kind: "actions", name: "{@weapon Longsword|Espada}", text: "Corta." },
	],
	spellcasting: [{ name: "Magia", ability: "int", levels: [{ level: 1, slots: 2, spells: ["{@spell Zeta}", "{@spell Alfa}"] }] }],
};
const lay = (blocks: Block[]) => statblockLayout(readStatblock(note, ""), { template: { ...BUILTIN_TEMPLATE, blocks } as never, catalog: DEFAULT_SETTINGS as never });
const texts = (blocks: Block[]) => lay(blocks).placed.map((p) => [p.section, p.entry.body]);
const entry = (name: string, { section, ...more }: { section?: string; [k: string]: unknown } = {}) => ({ type: "entry", ...(section ? { section } : {}), name, ...more }) as Block;
const actions = { type: "section", field: "actions" } as Block;
const traits = { type: "section", field: "traits" } as Block;
const casting = { type: "section", field: "spellcasting" } as Block;

// ---------- Z18 ----------
t("Solo el nombre: la primera de la nota", texts([entry("aliento"), traits, actions]), [["traits", "Rasgo."]]);
t("Con su sección: la de esa", texts([entry("Aliento", { section: "actions" }), traits, actions]), [["actions", "Primera."]]);
t("Dos iguales: la primera y la segunda", texts([entry("Aliento", { section: "actions" }), entry("Aliento", { section: "actions" }), traits, actions]), [["actions", "Primera."], ["actions", "Segunda."]]);
t("La que dice su sección elige antes", texts([entry("Aliento"), entry("Aliento", { section: "traits" }), traits, actions]), [["actions", "Primera."], ["traits", "Rasgo."]]);
t("Si en su sección no está, la que haya con ese nombre", texts([entry("Espada", { section: "traits" }), traits, actions]), [["actions", "Corta."]]);
t("Sin nombre o sin entrada: nada", texts([entry(""), entry("Nada"), actions]), []);
t("Un bloque de conjuros, por su nombre", lay([entry("Magia"), casting]).placed.map((p) => [p.section, !!p.entry.spell]), [["spellcasting", true]]);
t(
	"Se lee sin sección; una que no existe se quita; sin nombre, no vale",
	normalizeTemplate({ name: "T", blocks: [entry("A"), entry("B", { section: "nada" }), entry("C", { section: "traits", fold: "closed", spellLists: "none", order: "alpha" }), { type: "entry", section: "traits" }] })?.blocks,
	[entry("A"), entry("B"), entry("C", { section: "traits", fold: "closed", spellLists: "none", order: "alpha" })],
);
t("El formulario sabe si elige un bloque de conjuros", [["magia"], []].map((names) => templateUsage({ blocks: [entry("Magia")] }, names).sections.has("spellcasting")), [true, false]);

// ---------- 5.1 ----------
{
	const named = lay([actions]).named!;
	const fire = named.find((e) => e.name === "Aliento de fuego")!;
	t("El nombre de la nota, sin lo que añade el plugin", [fire.shown !== fire.name, fire.shown.startsWith("Aliento de fuego (")], [true, true]);
	t("Un nombre guardado con el paréntesis también la encuentra", texts([entry(fire.shown, { section: "actions" })]), [["actions", "Quema."]]);
	t("Sin marcas de enlace", named.some((e) => e.name === "Espada"), true);
}

// ---------- 5.2 ----------
const drawnIn = (blocks: Block[], section: string) => lay(blocks).named!.filter((e) => e.drawnIn === section).map((e) => e.name);
t("Las que dibuja una sección, con las repetidas y sin las colocadas", drawnIn([entry("Aliento", { section: "actions" }), actions], "actions"), ["Aliento", "Aliento de fuego", "Espada"]);
{
	const root = [{ ...actions, fold: "closed" } as Block];
	const names = drawnIn(root, "actions");
	sectionToEntries(root, [0], names);
	t("Convertir: todas, plegadas", root, names.map((name) => ({ type: "entry", section: "actions", name, fold: "closed" })));
	t("Y salen las cuatro, en su orden", texts(root).map((x) => x[1]), ["Primera.", "Segunda.", "Quema.", "Corta."]);
}
const draw = async (blocks: Block[]) => {
	const host = dom.window.document.body.createDiv();
	await renderStatblock({} as never, host, lay(blocks), "a.md", new Component(), 1);
	return host;
};
void (async () => {
	const section = { ...casting, showTitle: false, order: "alpha", noSlotCount: true, spellList: true } as Block;
	const before = await draw([section]);
	const root = [structuredClone(section)];
	sectionToEntries(root, [0], drawnIn(root, "spellcasting"));
	t("Convertir la de conjuros: conserva sus opciones", root, [entry("Magia", { section: "spellcasting", noSlotCount: true, spellList: true, order: "alpha" })]);
	const lines = (el: HTMLElement) => el.querySelector(".strakes-stat-entry")?.textContent;
	const after = await draw(root);
	t("Y se ve igual", [lines(after), /Alfa.*Zeta/s.test(lines(after) ?? "")], [lines(before), true]);
	const folds = async (more: object) => [...(await draw([entry("Aliento", more), actions])).querySelectorAll("details")].map((d) => (d as HTMLDetailsElement).open);
	t("«Plegable» del bloque: no, abierta, cerrada y en tarjeta", [await folds({}), await folds({ fold: "open" }), await folds({ fold: "closed" }), await folds({ fold: "closed", card: true })], [[], [true], [false], [false]]);
})();
