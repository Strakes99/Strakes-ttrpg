// 1.11, paso 1d (campos): la curación en una tabla como la del daño, con su tipo (curación, PG temporales o PG máximos), y
// «Efecto al superarla» en la salvación de los conjuros.
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { normalizeSpellDraft, readSpell, Spell, SPELL_KEYS } from "../src/spells/data";
import { buildSpellForm, SpellFormContext } from "../src/spells/form";
import { autoHigherLevel, spellLayout, spellRowFor, spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { Obj } from "../src/statblock/formKit";
import { spellShownBy, spellTemplateUsage } from "../src/statblock/formVisibility";
import { statblockLayout } from "../src/statblock/layout";
import { cleanDraft } from "../src/statblock/notes";
import { renderStatblock } from "../src/statblock/render";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, normalizeTemplate, PropertyBlock, StatblockTemplate } from "../src/statblock/template";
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
const [T2024] = builtinSpellTemplates();
const withLevel = { ...T2024, blocks: [{ type: "property", field: "healing", withPerLevel: true }] as PropertyBlock[] } as StatblockTemplate;
const sp = (fm: Record<string, unknown>) => readSpell({ spell: "dnd5e-2024", level: 1, ...fm }, "X");
const card = (fm: Record<string, unknown>, field: "healing" | "save" = "healing", template = T2024) => spellValues(sp(fm), { template, catalog })[field];
const parts = (...p: Record<string, unknown>[]) => ({ healing: [{ parts: p }] });
const AID = parts({ dice: 5, type: "max", per_level: 5 }, { dice: 5, per_level: 5 });

const sheet = (notes: Record<string, Record<string, unknown>>, table: Record<string, unknown> = {}) => {
	const spellRow = spellRowFor({ read: (n: string): Spell | undefined => (notes[n] ? readSpell({ spell: "dnd5e-2024", level: 1, ...notes[n] }, n) : undefined) });
	const spells = Object.keys(notes).map((n) => ({ spell: `{@spell ${n}}`, prepared: true }));
	return statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", pc: true, classes: [{ class: "Mago", level: 5 }], int: 18, spellcasting: [{ name: "C", ability: "int", levels: [{ level: 1, spells }] }] }, "M"), {
		template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "spellTable", ...table }] as StatblockTemplate["blocks"] },
		catalog,
		spellRow,
	});
};
const heals = (fm: Record<string, unknown>) => sheet({ T: fm }).spellTable?.[0].rows[0].data?.healing;

// ---------- La nota ----------
t("Lectura: en opciones; la de antes, suelta, igual", [sp({ healing: { dice: "2d8", mod: true } }).healing, sp({ healing: [{ dice: "2d8" }, { parts: [{ dice: "1d4" }] }] }).healing], [
	[{ parts: [{ dice: "2d8", mod: true }] }], [{ parts: [{ dice: "2d8" }] }, { parts: [{ dice: "1d4" }] }],
]);
t("Lectura: el tipo; uno que no vale o solo el tipo, nada", sp(parts({ dice: 5, type: "Max" }, { dice: "1d4", type: "otro" }, { type: "temp" }, { dice: "half damage", type: "temp" })).healing, [
	{ parts: [{ dice: "5", type: "max" }, { dice: "1d4" }, { text: "half_damage", type: "temp" }] },
]);
{
	const d: Obj = { healing: { dice: "2d8", mod: "yes", type: "TEMP" } };
	normalizeSpellDraft(d);
	const once = JSON.stringify(d);
	normalizeSpellDraft(d);
	const empty: Obj = { healing: {} };
	normalizeSpellDraft(empty);
	t("Formulario: la de antes pasa a lista, una sola vez; vacía, fuera", [d.healing, JSON.stringify(d) === once, "healing" in empty], [[{ parts: [{ dice: "2d8", mod: true, type: "temp" }] }], true, false]);
}
t("Orden en la nota: «Efecto al superarla», detrás de la salvación", SPELL_KEYS.slice(SPELL_KEYS.indexOf("save"), SPELL_KEYS.indexOf("damage")), ["save", "save_success", "save_success_text"]);

// ---------- La ficha ----------
t("Ficha: solo curación, sin decirlo; varias partes y opciones", [card(parts({ dice: "2d8", mod: true }))?.value, card({ healing: [{ parts: [{ dice: "2d8" }, { dice: "1d4" }] }, { parts: [{ dice: 10 }] }] })?.value], ["2d8 + mod.", "2d8 más 1d4 o 10"]);
t("Ficha: PG temporales; solo el modificador (Heroísmo)", [card(parts({ dice: "2d4+4", type: "temp" }))?.value, card(parts({ mod: true, type: "temp" }))?.value], ["2d4 + 4 PG temporales", "mod. PG temporales"]);
t("Ficha: PG máximos y curación (Auxilio), cada uno con su color", card(AID)?.pieces, [{ text: "5 PG máximos", damage: "max" }, { text: " más " }, { text: "5 de curación", damage: "healing" }]);
t("Ficha: lo que sube, detrás de cada parte", card(AID, "healing", withLevel)?.value, "5 PG máximos (+5 por nivel) más 5 de curación (+5 por nivel)");
t("Ficha: con texto", [card(parts({ dice: "half_damage", type: "temp" }))?.value, card(parts({ dice: 5, type: "max" }, { dice: "half_damage" }))?.value], ["Mitad del daño en PG temporales", "5 PG máximos más mitad del daño"]);
t("Ficha: la salvación, con lo que pasa si se supera", [
	card({ save: ["dex"], save_success: "half" }, "save")?.value,
	card({ save: ["dex", "con"], save_success: "none" }, "save")?.value,
	card({ save: ["dex"], save_success: "text", save_success_text: "se mueve **10 pies**" }, "save"),
	card({ save: ["dex"], save_success: "text" }, "save")?.value,
	card({ save: ["dex"] }, "save")?.value,
	card({ save_success: "half" }, "save"),
], [
	"Destreza (mitad del daño si la supera)", "Destreza o Constitución (sin efecto si la supera)",
	{ label: "Salvación", value: "Destreza (si la supera, se mueve **10 pies**)", field: "save", markdown: "(si la supera, se mueve **10 pies**)" },
	"Destreza", "Destreza", undefined,
]);

// ---------- La tabla de conjuros ----------
t("Tabla: cada tipo, con su nombre corto y su color", heals(AID), [{ text: "5 PG máx.", damage: "max" }, { text: " + " }, { text: "5 curación", damage: "healing" }]);
t("Tabla: PG temporales; con texto, «da» delante", [heals(parts({ dice: "2d4+4", type: "temp" })), heals(parts({ dice: "half_damage", type: "temp" }))], [[{ text: "2d4 + 4 PG temp.", damage: "temp" }], [{ text: "da la mitad del daño en PG temp.", damage: "temp" }]]);
void (async () => {
	const cells = async (table: Record<string, unknown>) => {
		const host = dom.window.document.body.createDiv();
		await renderStatblock({} as never, host, sheet({ A: { save: ["dex"], save_success: "half" }, B: { save: ["wis"], save_success: "none" }, C: { save_success: "half" }, D: { save: ["str"], save_success: "text", save_success_text: "se mueve **10 pies**" } }, table), "x.md", {} as never, 1);
		return Array.from(host.querySelectorAll("td.is-save")).map((x) => x.textContent);
	};
	t("Tabla: «(mitad)», «(nada)» o su texto (a Markdown, con su formato), solo si la plantilla lo pide y con salvación", [await cells({}), await cells({ saveHalf: true })], [["Destreza", "Sabiduría", "—", "Fuerza"], ["Destreza (mitad)", "Sabiduría (nada)", "—", "Fuerza (se mueve **10 pies**)"]]);
	t("Plantilla: se guarda encendida", normalizeTemplate({ name: "T", blocks: [{ type: "spellTable", saveHalf: true }, { type: "spellTable", saveHalf: "x" }] })?.blocks, [{ type: "spellTable", saveHalf: true }, { type: "spellTable" }]);
})();

{
	const two = [{ parts: [{ dice: "2d6", type: "fire" }, { dice: "1d6", type: "cold" }] }, { parts: [{ dice: "1d8", type: "acid" }] }];
	const l = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", str: 16, actions: [{ name: "Maza", attack: { kind: "melee", ability: "str", weapon_table: true, damage: [{ parts: [{ dice: "1d8", mod: true, type: "slashing" }, { dice: "1d6", type: "fire" }] }] } }] }, "M"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable" }] as StatblockTemplate["blocks"] }, catalog });
	const join = (p: { text: string }[] | undefined) => p?.map((x) => x.text).join("");
	t("Tablas de conjuros y de armas: las partes, unidas por «+»; en la ficha, por «más»", [join(sheet({ T: { damage: two } }).spellTable?.[0].rows[0].data?.damage), join(l.weaponTable?.[0].damage), spellValues(sp({ damage: two }), { template: T2024, catalog }).damage?.value], [
		"2d6 fuego + 1d6 frío o 1d8 ácido", "1d8 + 3 cortante + 1d6 fuego", "2d6 fuego más 1d6 frío o 1d8 ácido",
	]);
}

// ---------- A niveles superiores ----------
t("Nivel superior solo: cada tipo, en su frase", [autoHigherLevel(sp({ level: 2, ...AID })), autoHigherLevel(sp(parts({ dice: "2d4", type: "temp", per_level: "x1" })))], [
	"La curación aumenta en 5 por cada nivel de espacio de conjuro por encima de 2. Los PG máximos aumentan en 5 por cada nivel de espacio de conjuro por encima de 2.",
	"Los PG temporales se repiten 1 vez más por cada nivel de espacio de conjuro por encima de 1.",
]);

// ---------- Inglés ----------
setLocale("en");
t("Inglés", [card(AID)?.value, heals(AID)?.map((x) => x.text).join(""), card({ save: ["dex"], save_success: "half" }, "save")?.value, autoHigherLevel(sp(parts({ dice: 5, type: "temp", per_level: 5 })))], [
	"5 maximum HP plus 5 healing", "5 max HP + 5 healing", "Dexterity (half damage on a success)", "The temporary HP increase by 5 for each spell slot level above 1.",
]);
setLocale("es");

// ---------- El formulario ----------
{
	const container = dom.window.document.body.createDiv();
	const draft: Obj = { spell: "dnd5e-2024", level: 2, healing: { dice: "2d8" } };
	const plugin = { app: { vault: { getMarkdownFiles: () => [] }, metadataCache: {} }, settings: { ...DEFAULT_SETTINGS, statblockFormShowAll: true } };
	const draw = () => buildSpellForm(container, { plugin, draft, file: null, fallbackName: "X", openSections: new Map(), changed: () => {}, rerender: draw } as unknown as SpellFormContext);
	draw();
	const grid = () => Array.from(container.querySelectorAll(".strakes-f-damage")).at(-1) as HTMLElement;
	const labels = (el: Element) => Array.from(el.querySelectorAll(".strakes-f-label")).map((x) => x.textContent);
	const button = (text: string) => (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text) as HTMLElement).click();
	const selects = () => Array.from(grid().querySelectorAll("select"));
	const change = (el: HTMLSelectElement, v: string) => {
		el.value = v;
		el.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
	};
	t("Curación: las columnas del daño, con el tipo tras «Extra»", labels(grid()), ["Dados", "Modificador", "Extra", "Tipo", "Repeticiones", "Aumento"]);
	t("Tipo: «Curación» por defecto, sin escribirla", [selects()[0].selectedOptions[0].textContent, Array.from(selects()[0].options).map((o) => o.textContent), JSON.stringify(draft.healing)], ["Curación", ["Curación", "PG temporales", "PG máximos"], '[{"parts":[{"dice":"2d8"}]}]']);
	change(selects()[0], "max");
	button("Añadir curación");
	button("Añadir curación alternativa");
	t("Añadir curación y curación alternativa", [draft.healing, Array.from(grid().querySelectorAll(".strakes-f-joiner")).map((x) => x.textContent)], [[{ parts: [{ dice: "2d8", type: "max" }, {}] }, { parts: [{}] }], ["", "más", "o"]]);
	t("Lo que se guarda: sin las filas vacías", cleanDraft(structuredClone(draft), SPELL_KEYS).healing, [{ parts: [{ dice: "2d8", type: "max" }] }]);
	{
		const kept = draft.healing;
		delete draft.healing;
		draw();
		const none = grid().querySelectorAll(".strakes-f-cell").length;
		button("Añadir curación");
		t("Sin curación: solo el botón, que añade la primera fila", [none, grid().querySelectorAll(".strakes-f-cell").length, draft.healing], [0, 6, [{ parts: [{}] }]]);
		draft.healing = kept;
		draw();
	}
	const dice = grid().querySelector(".strakes-f-cell input") as HTMLInputElement;
	dice.value = "Mitad del daño";
	dice.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
	const row = Array.from(grid().querySelectorAll(".strakes-f-cell")).slice(1, 6);
	t("Con texto en «Dados»: lo demás desactivado, menos el tipo y «Aumento» (el nivel, 1.12); las otras filas, no", [row.flatMap((c) => Array.from(c.querySelectorAll("input"))).map((x) => x.disabled).join(), selects()[0].disabled, Array.from(grid().querySelectorAll(".strakes-f-cell")).slice(6, 12).some((c) => c.querySelector("input")?.disabled)], ["true,true,true,false", false, false]);

	const success = () => Array.from(container.querySelectorAll(".strakes-sb-slot")).filter((x) => ["Efecto al superarla", "Texto"].includes(x.querySelector(".strakes-f-label")?.textContent ?? "") && (x as HTMLElement).dataset.sbTarget !== "description" && x.querySelector("select, .strakes-f-growtext")) as HTMLElement[];
	const visible = () => success().map((x) => !x.classList.contains("is-hidden"));
	const before = visible();
	const saveSlot = Array.from(container.querySelectorAll(".strakes-sb-slot")).find((x) => x.querySelector(".strakes-f-label")?.textContent === "Salvación o prueba") as HTMLElement;
	const field = saveSlot.querySelector(".strakes-sb-tag-input") as HTMLInputElement;
	field.value = "Destreza";
	field.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" }));
	const after = visible();
	const same = container.contains(field);
	change(success()[0].querySelector("select") as HTMLSelectElement, "text");
	t("«Efecto al superarla»: solo con salvación, sin redibujar; «Texto», con su campo", [before, after, same, draft.save, draft.save_success, visible()], [[false], [true], true, ["dex"], "text", [true, true]]);
}

// ---------- Opciones de la plantilla (tras el paso 1d) ----------
{
	const own = (b: Record<string, unknown>) => ({ ...T2024, blocks: [{ type: "property", ...b }] }) as unknown as StatblockTemplate;
	const value = (fm: Record<string, unknown>, b: { field: "save" | "book" | "targets" } & Record<string, unknown>) => spellValues(sp(fm), { template: own(b), catalog })[b.field]?.value;
	const save = { save: ["dex"], save_success: "half" };
	t("Salvación: «Efecto al superarla», encendida salvo que se apague", [value(save, { field: "save" }), value(save, { field: "save", withSuccess: false })], ["Destreza (mitad del daño si la supera)", "Destreza"]);
	const targets = { targets: { count: 3, per_level: 1 } };
	t("Objetivos: lo que sube, encendido salvo que se apague", [value(targets, { field: "targets" })?.includes("(+1 por nivel)"), value(targets, { field: "targets", withPerLevel: false })?.includes("(")], [true, false]);
	const book = { source: "PHB", page: 241 };
	const three = (fm: Record<string, unknown>) => [{}, { bookPart: "source" }, { bookPart: "page" }].map((o) => value(fm, { field: "book", ...o }));
	t("Libro: las dos, solo la fuente o solo la página", [three(book), three({ source: "PHB" }), three({ page: 241 })], [["PHB, p. 241", "PHB", "p. 241"], ["PHB", "PHB", undefined], ["p. 241", undefined, "p. 241"]]);
	const all = [{ type: "property", field: "components", withRequired: true }, { type: "property", field: "save", withSuccess: false }, { type: "property", field: "targets", withPerLevel: false }, { type: "property", field: "book", bookPart: "page" }];
	t("Plantilla: las opciones se guardan; una que no vale, no", normalizeTemplate({ name: "T", blocks: [...all, { type: "property", field: "book", bookPart: "x" }] })?.blocks, [...all, { type: "property", field: "book" }]);
	const form = (b: Record<string, unknown>) => spellShownBy(spellTemplateUsage(own({ field: "components", withMaterials: false, ...b })), "materials");
	t("Formulario: los materiales se ven también con el símbolo de «Requerido»", [form({}), form({ withRequired: true })], [false, true]);
	void (async () => {
		const M = [{ text: "un diamante de 300 po", required: true }, { text: "agua" }];
		const draw = async (b: Record<string, unknown>, materials: unknown = M) => {
			const host = dom.window.document.body.createDiv();
			await renderStatblock({} as never, host, spellLayout(sp({ components: ["v", "m"], materials }), { template: own(b), catalog }), "x.md", {} as never, 1);
			const icons = Array.from(host.querySelectorAll(".is-required"));
			// Al final del valor: detrás, nada.
			return icons.map((i) => [i.getAttribute("aria-label"), !i.nextSibling]);
		};
		const one = [["Requiere: un diamante de 300 po", true]];
		t("Requerido: sin la opción o sin material requerido, sin símbolo", [await draw({ field: "components" }), await draw({ field: "materials" }), await draw({ field: "components", withRequired: true }, [{ text: "agua" }])], [[], [], []]);
		for (const field of ["components", "materials"])
			t(`Requerido: un símbolo al final con cualquier forma (${field})`, await Promise.all([{}, { withCircles: true }, { large: true }, { inBox: true }, { large: true, inBox: true }, { withMaterials: false }].map((o) => draw({ field, withRequired: true, ...o }))), [one, one, one, one, one, one]);
	})();
}
