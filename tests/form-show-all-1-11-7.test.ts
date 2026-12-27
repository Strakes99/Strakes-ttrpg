// 1.11: con «Mostrar todos los campos en el formulario», también los controles que dependen de una tabla de la plantilla:
// «En la tabla de armas», las propiedades del ataque y «Mostrar» de la concentración.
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


const NAMES = ["En la tabla de armas", "Añadir propiedades", "Mostrar"];
/** Cuáles de los tres salen en el formulario, con los bloques de su plantilla. */
function shown(showAll: boolean, blocks: AnyObj[], weaponTable = true): string[] {
	const settings = { ...structuredClone(DEFAULT_SETTINGS), statblockFormShowAll: showAll };
	const template = { ...newTemplate(settings, "Mía", "statblock"), blocks };
	settings.statblockTemplates.push(template as never);
	const plugin: AnyObj = { app: { vault: {}, metadataCache: {}, workspace: {} }, settings, spells: { find: () => null, read: () => undefined, notes: () => [] }, creatures: { find: () => null, notes: () => [] }, tagIndex: { all: async () => new Map(), usesOf: () => [] } };
	const draft = { statblock: "dnd5e-2024", name: "Bicho", layout: "Mía", str: 14, entries: [{ kind: "actions", name: "Garra", attack: { ability: "str", weapon_table: weaponTable } }] };
	const el = dom.window.document.body.createDiv();
	buildForm(el, { plugin, draft, file: null, fallbackName: "", changed() {}, rerender() {}, remapUsed() {}, openSections: new Map(), stashed: new WeakMap() } as never);
	const texts = Array.from(el.querySelectorAll("label, button"), (x) => (x.textContent ?? "").trim());
	return NAMES.filter((n) => texts.includes(n));
}
const saves = { type: "property", field: "saves", all: true, concentration: true };
t("Sin tablas en la plantilla, ninguno", shown(false, []), []);
t("Con ellas, los tres", shown(false, [{ type: "weaponTable" }, saves]), NAMES);
t("Con «Mostrar todos los campos», los tres aunque no las haya", shown(true, []), NAMES);
t("Las propiedades siguen a la casilla", shown(true, [], false), ["En la tabla de armas", "Mostrar"]);
