// 1.11, paso 1b: el formulario de conjuros. Objetivos (5.17), sin la sección «Efectos» (5.18), alto del cilindro y nombres
// de las medidas de un área (5.19) y materiales requeridos en lugar del coste y «Se consume» (5.20).
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { SPELL_BASE_FORMULAS } from "../src/spells/base";
import { readSpell, Spell } from "../src/spells/data";
import { buildSpellForm, SpellFormContext } from "../src/spells/form";
import { autoHigherLevel, spellRowData, spellRowFor, spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { Obj } from "../src/statblock/formKit";
import { renderStatblock } from "../src/statblock/render";
import { spellShownBy, spellTemplateUsage } from "../src/statblock/formVisibility";
import { rangeWithArea, statblockLayout } from "../src/statblock/layout";
import { cleanDraft } from "../src/statblock/notes";
import { SPELL_KEYS } from "../src/spells/data";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, normalizeTemplate, PropertyBlock, StatblockTemplate, TABLE_RANGE } from "../src/statblock/template";
import { DEFAULT_SETTINGS } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
(globalThis as Record<string, unknown>).ResizeObserver = class { observe(): void {} disconnect(): void {} };

const catalog = { customConditions: [], conditionOverrides: {} };
const ALL = builtinSpellTemplates();
const [T2024] = ALL;
const sp = (fm: Obj): Spell => readSpell({ spell: "dnd5e-2024", level: 1, ...fm }, "X");
const value = (fm: Obj, field: string, blocks?: PropertyBlock[]) =>
	(spellValues(sp(fm), { template: blocks ? ({ ...T2024, blocks } as StatblockTemplate) : T2024, catalog }) as Record<string, { label: string; value: string } | undefined>)[field]?.value;
const targets = (tg: Obj, fm: Obj = {}) => value({ ...fm, targets: tg }, "targets");

// ---------- 5.17: objetivos ----------
{
	t("Leer: con cantidad; sin ella, nada; lo conocido por su id", [sp({ targets: { count: 3, what: "Creature", willing: true, per_level: 1 } }).targets, sp({ targets: { what: "creature" } }).targets, sp({ targets: { count: 0 } }).targets, sp({ targets: { count: "2", what: "Un aliado" } }).targets], [
		{ count: 3, what: "creature", willing: true, per_level: 1 }, undefined, undefined, { count: 2, what: "Un aliado" },
	]);
	t("Ficha: con lo que sube", [targets({ count: 3, what: "creature", per_level: 1 }), targets({ count: 1, what: "creature", willing: true, per_level: 1 }), targets({ count: 2 }), targets({ count: 1, willing: true })], ["3 criaturas (+1 por nivel)", "1 criatura voluntaria (+1 por nivel)", "2 objetivos", "1 objetivo voluntario"]);
	t("Los tipos, con su número y su género", [targets({ count: 1, what: "humanoid" }), targets({ count: 2, what: "beast", willing: true }), targets({ count: 3, what: "undead", willing: true }), targets({ count: 2, what: "object" })], ["1 humanoide", "2 bestias voluntarias", "3 muertos vivientes voluntarios", "2 objetos"]);
	t("Texto propio, tal cual; «voluntario», con el género de su primera palabra", [targets({ count: 2, what: "aliadas a la vista", willing: true }), targets({ count: 1, what: "enano", willing: true }), targets({ count: 2, what: "aliados" })], ["2 aliadas a la vista voluntarias", "1 enano voluntario", "2 aliados"]);
	t("Con otro «Cuándo sube»", targets({ count: 1, per_level: 1 }, { scaling: { when: "every", every: 2 } }), "1 objetivo (+1 cada 2 niveles)");
	const auto = (fm: Obj) => autoHigherLevel(sp(fm));
	t("Nivel superior solo", [auto({ targets: { count: 3, per_level: 1 } }), auto({ targets: { count: 3, per_level: 2 }, damage: [{ parts: [{ dice: "1d6", per_level: "1d6" }] }] }), auto({ level: 0, targets: { count: 1, per_level: 1 } }), auto({ targets: { count: 3 } })], [
		"Un objetivo más por cada nivel de espacio de conjuro por encima de 1.",
		"El daño aumenta en 1d6 por cada nivel de espacio de conjuro por encima de 1. 2 objetivos más por cada nivel de espacio de conjuro por encima de 1.",
		"Un objetivo más cuando alcanzas el nivel 5, 11 y 17.",
		"",
	]);
	const row = (fm: Obj, on: boolean, level?: number) => rangeWithArea(spellRowData(sp(fm), BUILTIN_TEMPLATE, catalog, level).rangeParts, { ...TABLE_RANGE, targets: on });
	const touch = { range: { type: "touch" }, targets: { count: 1, what: "creature", willing: true, per_level: 1 } };
	t("Tabla: apagado por defecto; «Toque (1 criatura voluntaria)»; en un truco, con lo que sube; sin alcance, solo ellos", [TABLE_RANGE.targets, row(touch, false), row(touch, true), row({ ...touch, level: 0 }, true, 5), row({ targets: { count: 2 } }, true)], [false, "Toque", "Toque (1 criatura voluntaria)", "Toque (2 criaturas voluntarias)", "2 objetivos"]);
	const has = (x: StatblockTemplate) => /"field":"range"[^}]*\},\{"type":"property","field":"targets"/.test(JSON.stringify(x.blocks));
	t("Plantillas integradas: detrás de Alcance, menos en la Tarjeta", ALL.map(has), [true, true, true, false]);
	t("«Cuándo sube», también con los objetivos", spellShownBy(spellTemplateUsage(T2024), "scaling"), true);
	t("Plantilla: opciones de la tabla", normalizeTemplate({ name: "T", blocks: [{ type: "spellTable", required: false, range: { targets: true } }] })?.blocks, [{ type: "spellTable", required: false, range: { targets: true } }]);
}

// ---------- 5.19: áreas ----------
{
	const cyl = { shape: "cylinder", size: 10, height: 40 };
	const area = (a: Obj) => value({ area: a }, "area");
	t("Cilindro con alto; sin él, como antes", [area(cyl), area({ shape: "cylinder", size: 10 })], ["Cilindro de 10 pies de radio y 40 pies de alto", "Cilindro de 10 pies de radio"]);
	const short = (a: Obj) => spellRowData(sp({ area: a }), BUILTIN_TEMPLATE, catalog).rangeParts.short;
	t("Abreviada; cada medida, solo en su forma", [short(cyl), short({ shape: "line", size: 60, width: 5, height: 9 }), short({ shape: "cone", size: 60, width: 5, height: 9 })].map((x) => x?.replace(/ pies|'/g, "")), ["cilindro 10 × 40", "línea 60 × 5", "cono 60"]);
	const save = (lang: "es" | "en") => {
		setLocale(lang);
		const out = JSON.stringify(statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", actions: [{ name: "A", save: { ability: "dex", dc: 15, targets: { count: "each", what: "creature", area: cyl } } }] }, "M"), { template: BUILTIN_TEMPLATE, catalog }).sections).replace(/<[^>]*>/g, "");
		setLocale("es");
		return out;
	};
	t("La salvación de un statblock, en los dos idiomas", [save("es").includes("cada criatura en un cilindro de 10 pies de radio y 40 pies de alto"), save("en").includes("each creature in a 10-foot-radius, 40-foot-high Cylinder")], [true, true]);
}

// ---------- 5.20: material requerido ----------
{
	const mats = [{ text: "un {@item diamante|x|diamante} de 300 po", required: true }, { text: "una pluma" }];
	t("Tabla: los requeridos, sin marcas de enlace; sin M o sin ninguno, nada", [spellRowData(sp({ components: ["m"], materials: mats }), BUILTIN_TEMPLATE).required, spellRowData(sp({ components: ["v"], materials: mats }), BUILTIN_TEMPLATE).required, spellRowData(sp({ components: ["m"], materials: ["una pluma"] }), BUILTIN_TEMPLATE).required], ["un diamante de 300 po", undefined, undefined]);
	t("Base: la fórmula cuenta también las notas de antes", ["required", "cost", "consumed"].every((k) => SPELL_BASE_FORMULAS.required.includes(`value.${k}`)), true);
}

// ---------- Inglés ----------
{
	setLocale("en");
	t("Inglés", [targets({ count: 1, what: "creature", willing: true, per_level: 1 }), targets({ count: 2, what: "humanoid" }), autoHigherLevel(sp({ targets: { count: 1, per_level: 1 } })), value({ area: { shape: "cylinder", size: 10, height: 40 } }, "area")], [
		"1 willing creature (+1 per level)", "2 Humanoids", "One additional target for each spell slot level above 1.", "10-foot-radius, 40-foot-high Cylinder",
	]);
	setLocale("es");
}

// ---------- El formulario ----------
{
	const container = dom.window.document.body.createDiv();
	const draft: Obj = { spell: "dnd5e-2024", level: 1, components: ["v", "m"], materials: [{ text: "un diamante", cost: "300 gp", consumed: true }], area: { shape: "cylinder", size: 10, height: 40 }, targets: { count: 1, what: "creature" } };
	const plugin = { app: { vault: { getMarkdownFiles: () => [] }, metadataCache: {} }, settings: { ...DEFAULT_SETTINGS, statblockFormShowAll: true } };
	buildSpellForm(container, { plugin, draft, file: null, fallbackName: "X", openSections: new Map(), changed: () => {}, rerender: () => {} } as unknown as SpellFormContext);
	const text = container.textContent ?? "";
	const order = (...xs: string[]) => xs.map((x) => text.indexOf(x)).every((x, i, a) => x >= 0 && (!i || x > a[i - 1]));
	t("Secciones: sin «Efectos»", [order("Alcance y objetivos", "Objetivos", "Tipo de ataque", "Componentes", "Duración", "Descripción", "Fuente"), text.includes("Efectos")], [true, false]);
	t("Descripción: daño, curación, aumento (con el nivel superior) y otros efectos", order("Descripción", "Daño", "Curación", "Por nivel de espacio", "Nivel superior", "Otros efectos", "Condiciones", "Efecto breve"), true);
	const control = (name: string) => Array.from(container.querySelectorAll(".strakes-f-field")).find((f) => f.querySelector(".strakes-f-label")?.textContent === name)?.querySelector("input") as HTMLInputElement;
	t("Cilindro: Radio y Alto, sin paréntesis en la lista", [control("Radio").value, control("Alto").value, text.includes("(radio)")], ["10", "40", false]);
	const who = Array.from(container.querySelectorAll(".strakes-f-field")).filter((f) => f.querySelector(".strakes-f-label")?.textContent === "Tipo").map((f) => f.querySelector("input")).find((i) => i?.value === "criaturas") as HTMLInputElement;
	const seen = who.value;
	const tg = draft.targets as Obj;
	const write = (x: string) => {
		who.value = x;
		who.dispatchEvent(new dom.window.Event("input"));
		who.dispatchEvent(new dom.window.Event("blur"));
		return [who.value, tg.what];
	};
	t("Quién: lo conocido se ve en plural y se guarda por su id, también en singular; lo demás, tal cual", [seen, write("bestia"), write("aliados")], ["criaturas", ["bestias", "beast"], ["aliados", "aliados"]]);
	t("Material: de una nota de antes, marcado y sin el coste", [cleanDraft(draft, SPELL_KEYS).materials, text.includes("Requerido"), text.includes("Coste")], [[{ text: "un diamante", required: true }], true, false]);
}

// ---------- El símbolo del material, en la tabla dibujada ----------
void (async () => {
	const note = sp({ components: ["m"], materials: [{ text: "un diamante", required: true }] });
	const draw = async (table: Obj) => {
		const spellcasting = [{ name: "C", ability: "int", levels: [{ level: 1, spells: ["{@spell X}"] }] }];
		const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", spellcasting }, "M"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "spellTable", ...table }] as StatblockTemplate["blocks"] }, catalog, spellRow: spellRowFor({ read: () => note }, catalog) });
		const parent = dom.window.document.createElement("div");
		await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
		return parent.querySelector("td.is-name .is-required")?.getAttribute("aria-label");
	};
	t("Material requerido: un símbolo detrás del nombre que dice cuál; se puede quitar", [await draw({}), await draw({ required: false })], ["Requiere: un diamante", undefined]);
})();
