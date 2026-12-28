// 1.12, paso 1c: las habilidades del formulario, en dos bloques; los nombres de las columnas del segundo solo se ven con los
// dos uno al lado del otro (`is-repeat`, en el CSS).
import { dom } from "./jsdom-dom";
import { DEFAULT_SETTINGS } from "../src/types";
import { buildForm } from "../src/statblock/form";
import { newTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: AnyObj) { Object.assign(this.style, s); };
P.getAttr = function (this: HTMLElement, k: string) { return this.getAttribute(k); };
Object.defineProperty(P, "doc", { configurable: true, get(this: HTMLElement) { return this.ownerDocument; } });
const span = (o: { cls: string | string[] }) => Object.assign(dom.window.document.createElement("span"), { className: [o.cls].flat().join(" ") });
Object.assign(dom.window, { createEl: () => null, createSpan: span });
for (const k of ["HTMLDetailsElement", "Event"]) (globalThis as AnyObj)[k] = (dom.window as AnyObj)[k];

function skills(order: "ability" | "alpha") {
	const settings = { ...structuredClone(DEFAULT_SETTINGS), statblockFormShowAll: true, statblockSkillOrder: order };
	const template = { ...newTemplate(settings, "Mía", "statblock"), blocks: [] };
	settings.statblockTemplates.push(template as never);
	const plugin: AnyObj = { app: { vault: {}, metadataCache: {}, workspace: {} }, settings, spells: { find: () => null, read: () => undefined, notes: () => [] }, creatures: { find: () => null, notes: () => [] }, tagIndex: { all: async () => new Map(), usesOf: () => [] } };
	const el = dom.window.document.body.createDiv();
	buildForm(el, { plugin, draft: { statblock: "dnd5e-2024", name: "Bicho", layout: "Mía", str: 14 }, file: null, fallbackName: "", changed() {}, rerender() {}, remapUsed() {}, openSections: new Map(), stashed: new WeakMap() } as never);
	const texts = (sel: string) => Array.from(el.querySelectorAll(`.strakes-f-skill-table ${sel}`), (x) => (x.textContent ?? "").trim());
	return { tables: el.querySelectorAll(".strakes-f-skill-table").length, titles: texts(".strakes-f-group-title"), always: texts(":is(.strakes-f-group-title, .strakes-f-label):not(.is-repeat)").filter((x) => ["Valor", "Ventaja", "Habilidad"].includes(x)), repeated: texts(".is-repeat").length, names: texts(".strakes-f-skill-name").length };
}
t("por característica: en el segundo se repiten los cinco nombres, y «Sabiduría» se ve siempre", skills("ability"), { tables: 2, titles: ["Fuerza", "Destreza", "Inteligencia", "Sabiduría", "Carisma"], always: ["Ventaja", "Valor"], repeated: 5, names: 19 });
t("alfabético: también se repite «Habilidad»", skills("alpha"), { tables: 2, titles: ["Habilidad", "Habilidad"], always: ["Habilidad", "Ventaja", "Valor"], repeated: 6, names: 19 });
