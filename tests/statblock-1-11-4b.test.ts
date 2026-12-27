// 1.11, paso 4b: el tipo de las entradas (Z17), «Ocultar si es el nivel total» (5.23) y los detalles (5.3 y 5.5).
import { readFileSync } from "node:fs";
import { dom } from "./jsdom-dom";
import { Component } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { renderStatblock } from "../src/statblock/render";
import { Block, BUILTIN_TEMPLATE, normalizeTemplate } from "../src/statblock/template";
import { sectionToEntries } from "../src/statblock/templateEdit";
import { setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
(globalThis as Record<string, unknown>).HTMLDetailsElement = dom.window.HTMLDetailsElement;

const druid = [{ class: "Druida", level: 5, subclass: "Luna" }];
const note = {
	statblock: "dnd5e-2024",
	name: "Danavar",
	pc: true,
	classes: druid,
	entries: [
		{ kind: "bonus_actions", name: "Forma salvaje", text: "Uno.", origin: { type: "class" } },
		{ kind: "traits", name: "Idioma", text: "Dos.", origin: { type: "class" } },
		{ name: "Suelta", text: "Tres." },
	],
};
const draw = async (block: object, extra: object = {}, data: object = note) => {
	const host = dom.window.document.body.createDiv();
	const template = { ...BUILTIN_TEMPLATE, ...extra, blocks: [block] } as never;
	await renderStatblock({} as never, host, statblockLayout(readStatblock(data as never, ""), { template, catalog: DEFAULT_SETTINGS as never }), "a.md", new Component(), 1);
	return host;
};
const origins = (el: HTMLElement) => [...el.querySelectorAll(".strakes-stat-origin")].map((x) => x.textContent);
void (async () => {
	const own = { type: "section", field: "class" };
	const loose = { type: "section", field: "loose" };
	t("Sin la opción, nada", origins(await draw(own)), []);
	t("El tipo, a la derecha del nombre", origins(await draw({ ...own, showKind: true })), ["Acción Adicional", "Rasgo"]);
	t("Con el origen, los dos", origins(await draw({ ...own, showKind: true }, { showOrigin: true })), ["Acción Adicional · Druida", "Rasgo · Druida"]);
	t("En tarjetas, igual", origins(await draw({ ...own, showKind: true, cards: true }, { showOrigin: true })), ["Acción Adicional · Druida", "Rasgo · Druida"]);
	t("Sueltas: la que no tiene tipo, nada", origins(await draw({ ...loose, showKind: true }, {}, { ...note, entries: note.entries.map(({ name, text, kind }) => ({ name, text, kind })) })), ["Acción Adicional", "Rasgo"]);
	const root = [{ ...loose, showKind: true } as Block];
	sectionToEntries(root, [0], ["Suelta"]);
	const template = normalizeTemplate({ name: "T", blocks: [{ ...own, showKind: true }, ...root, { type: "property", field: "classes", split: true, splitLevelHide: true }] });
	t("Se guarda, también al convertir en entradas", template?.blocks.map((b) => [b.type, (b as { showKind?: boolean }).showKind, (b as { splitLevelHide?: boolean }).splitLevelHide]), [["section", true, undefined], ["entry", true, undefined], ["property", undefined, true]]);

	const classes = async (more: object, data: object = {}) =>
		[...(await draw({ type: "property", field: "classes", split: true, ...more }, {}, { ...note, ...data })).querySelectorAll(".strakes-stat-line")].map((e) => [...e.childNodes].map((c) => c.textContent?.trim()).filter(Boolean).join(" "));
	t("Nivel: por defecto sale", await classes({}), ["Clase Druida Nivel 5 Subclase Luna"]);
	t("Oculto si es el total", await classes({ splitLevelHide: true }), ["Clase Druida Subclase Luna"]);
	t("Sin «Clase», la etiqueta es la del siguiente", await classes({ splitLevelHide: true, splitClass: false }), ["Subclase Luna"]);
	t("Solo el nivel, oculto: nada", await classes({ splitLevelHide: true, splitClass: false, splitSubclass: false }), []);
	const multi = { classes: [...druid, { class: "Mago", level: 2 }] };
	t("Con varias clases, salen todos", await classes({ splitLevelHide: true }, multi), await classes({}, multi));
	t("Si no es el total escrito a mano, sale", await classes({ splitLevelHide: true }, { cr: 7 }), ["Clase Druida Nivel 5 Subclase Luna"]);
})();

const src = (f: string) => readFileSync(`src/${f}`, "utf8");
t("5.3: «Cada uno», desactivada y atenuada", src("statblock/form.ts").includes("if (each) setCheckDisabled(each, will);"), true);
t("5.5: el puntero de los PG, el de Obsidian", /\.strakes-stat-hp-value \{\n\tcursor: var\(--cursor\);/.test(src("styles.css")), true);
