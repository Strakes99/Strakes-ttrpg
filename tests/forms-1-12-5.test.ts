// 1.12, paso 5: revisión de los formularios (nombres iguales a los del editor, «Personaje jugador» en Configuración, «Tipo
// de aumento» debajo de la curación, el grupo «Final» de la duración y «Bonificador de ataque» abreviado si no cabe).
import { dom } from "./jsdom-dom";
import { DEFAULT_SETTINGS } from "../src/types";
import { buildForm } from "../src/statblock/form";
import { buildSpellForm } from "../src/spells/form";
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
(globalThis as AnyObj).ResizeObserver = class { observe(): void {} disconnect(): void {} };

const settings = { ...structuredClone(DEFAULT_SETTINGS), statblockFormShowAll: true };
const plugin: AnyObj = { app: { vault: { getMarkdownFiles: () => [] }, metadataCache: {}, workspace: {} }, settings, spells: { find: () => null, read: () => undefined, notes: () => [] }, creatures: { find: () => null, notes: () => [] }, tagIndex: { all: async () => new Map(), usesOf: () => [] } };
const draw = (build: unknown, draft: AnyObj) => {
	const el = dom.window.document.body.createDiv();
	(build as (e: HTMLElement, c: unknown) => void)(el, { plugin, draft, file: null, fallbackName: "", changed() {}, rerender() {}, remapUsed() {}, openSections: new Map(), stashed: new WeakMap() });
	return el;
};
const labels = (el: Element) => Array.from(el.querySelectorAll(".strakes-f-label, .strakes-f-group-title, .strakes-sb-check"), (x) => (x.textContent ?? "").trim()).filter(Boolean);
const slotOf = (el: Element, target: string) => el.querySelector(`[data-sb-target="${target}"]`) as HTMLElement;

{
	const el = draw(buildForm, {
		statblock: "dnd5e-2024", name: "Bicho", lair: true, str: 14, spellcasting: [{ ability: "wis" }],
		entries: [{ kind: "actions", name: "Garra", uses: 1, attack: { kind: "both", ability: "str", weapon_table: true, damage: [{ parts: [{ dice: "1d6" }] }], save: { ability: "con" } }, options: { items: [{ name: "Uno" }] } }],
	});
	const has = labels(el);
	const now = ["Nota", "Defensa sin armadura", "Incompatible con escudo", "Usos en guarida", "Forma de los usos", "Tabla de armas", "Alcance largo", "Requisito", "Detalle", "Efecto adicional", "Efecto al fallarla", "Efecto al superarla", "Número de opciones"];
	t("Statblock: los nombres nuevos", now.filter((x) => !has.includes(x)), []);
	const old = ["Armadura", "Sin armadura, sumar", "Sin escudo", "En guarida", "Mostrar como", "En la tabla de armas", "Largo", "Con conjuro", "Condición", "Qué", "Y además", "Si falla", "Si la supera", "En la fila de datos"];
	t("Statblock: ninguno de los viejos", old.filter((x) => has.includes(x)), []);
	const line = slotOf(el, "pc").parentElement as HTMLElement;
	t("«Personaje jugador», en Configuración, detrás de Columnas", labels(line), ["Plantilla", "Columnas", "Personaje jugador"]);
	const folds = Array.from(el.querySelectorAll("select"), (s) => Array.from(s.options, (o) => o.text).join(" · ")).filter((x) => x.includes("Plegado"));
	t("«Plegable»: los valores del editor", [...new Set(folds)].sort(), ["Según la plantilla · No · Abierto · Plegado", "Según la sección · No · Abierto · Plegado"]);
	const fit = el.querySelector(".strakes-f-spell-stats .strakes-f-fit") as HTMLElement;
	t("«Bonificador de ataque»: entero y abreviado", [fit.querySelector(".is-long")?.textContent, fit.querySelector(".is-short")?.textContent], ["Bonificador de ataque", "Ataque"]);
	t("Los datos del bloque siguen resaltándose desde la vista previa", !!slotOf(el, "spell:0:stats"), true);
}
{
	const draft: AnyObj = { spell: "dnd5e-2024", level: 1, duration: { type: "permanent", ends: ["trigger"] }, scaling: { when: "other", text: "x" } };
	const el = draw(buildSpellForm, draft);
	const has = labels(el);
	t("Conjuro: «Tiempo» y «Sube» ya no están", ["Tiempo", "Sube", "Condición"].filter((x) => has.includes(x)), []);
	const ends = slotOf(el, "duration:ends");
	t("Duración permanente: el grupo «Final» con sus dos casillas", [labels(ends), Array.from(ends.querySelectorAll("input"), (x) => x.checked)], [["Final", "Al disiparse", "Al desencadenarse"], [false, true]]);
	const first = ends.querySelector("input") as HTMLInputElement;
	first.checked = true;
	first.dispatchEvent(new dom.window.Event("change"));
	t("Las dos, en el orden de siempre", draft.duration.ends, ["dispel", "trigger"]);
	const when = Array.from(el.querySelectorAll("select")).find((s) => Array.from(s.options).some((o) => o.value === "character")) as HTMLSelectElement;
	t("Tipo de aumento: sus valores", Array.from(when.options, (o) => o.text), ["Por nivel de espacio", "Cada N niveles de espacio", "Por nivel de personaje", "Especial"]);
	t("Con «Especial», su texto", labels(when.closest(".strakes-sb-line") as HTMLElement), ["Tipo", "Texto"]);
	const groups = Array.from(el.querySelectorAll(".strakes-f-group-body"), (b) => [b.previousElementSibling?.textContent, labels(b)]);
	t("Descripción, por grupos: Aumento y Otros efectos", groups, [["Aumento", ["Tipo", "Texto", "Nivel superior"]], ["Otros efectos", ["Condiciones", "Efecto breve"]]]);
	settings.statblockFormShowAll = false;
	settings.statblockTemplates.push({ ...newTemplate(settings as never, "Corta", "spell"), blocks: [{ type: "description" }] } as never);
	const short = draw(buildSpellForm, { ...draft, layout: "Corta" });
	const shown = Array.from(short.querySelectorAll(".strakes-f-group-body")).filter((b) => !b.closest(".strakes-sb-hidden-group"));
	t("Un grupo sin campos de la plantilla no sale en su sitio, y sí en «No se muestran»", [shown.length, short.querySelectorAll(".strakes-sb-hidden-group .strakes-f-group-body").length], [0, 2]);
	settings.statblockFormShowAll = true;
}
{
	const el = draw(buildForm, { statblock: "dnd5e-2024", name: "Bicho", entries: [{ kind: "actions", name: "Garra", attack: { kind: "both", ability: "str", damage: [{ parts: [{ dice: "1d6", average: 40, text: "a dos manos" }] }] } }] });
	const table = el.querySelector(".strakes-f-damage") as HTMLElement;
	t("Daño: sin «Media», con «Modificador»", labels(table).slice(0, 5), ["Dados", "Modificador", "Extra", "Tipo", "Detalle"]);
	t("«Detalle» crece hacia abajo", (table.querySelector("textarea.strakes-f-growtext") as HTMLTextAreaElement)?.value, "a dos manos");
	const spellCheck = (showAll: boolean, phrases?: string) => {
		settings.statblockFormShowAll = showAll;
		settings.statblockTemplates.push({ ...newTemplate(settings as never, "F", "statblock"), name: `F${showAll}${phrases}`, ...(phrases ? { attackPhrases: phrases } : {}) } as never);
		const form = draw(buildForm, { statblock: "dnd5e-2024", name: "Bicho", layout: `F${showAll}${phrases}`, entries: [{ kind: "actions", name: "Rayo", attack: { kind: "ranged", spell: true, range: "80/320" } }] });
		settings.statblockFormShowAll = true;
		const check = Array.from(form.querySelectorAll(".strakes-sb-check")).find((x) => x.textContent === "Ataque de conjuro");
		const above = check?.previousElementSibling;
		return check ? [labels(above as Element)[0], above?.querySelectorAll("option").length, check.querySelector("input")?.checked] : null;
	};
	t("«Ataque de conjuro», debajo del tipo, con las frases de 2014", spellCheck(false, "weapon"), ["Tipo de ataque", 3, true]);
	t("Con las de 2024 no sale, salvo con «Mostrar todos los campos»", [spellCheck(false), spellCheck(true)], [null, ["Tipo de ataque", 3, true]]);
}
