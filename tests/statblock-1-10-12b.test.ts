// 1.10, paso 12b: «D&D 2024» y «D&D 2014» con los datos de los PJ, que en una criatura no salen.
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { HpNow, statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, DND2014_TEMPLATE, exportTemplate, PC_FIELD_IDS, propertyBlock } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
setTranslateContent(true);
setLocale("es");

const catalog = { customConditions: [], conditionOverrides: {} };
// Los datos de PJ, también en la criatura: sin `pc`, no deben salir.
const data = { statblock: "dnd5e-2024", name: "Danavar", ac: 13, hp: 44, hp_formula: "8d8 + 8", classes: [{ class: "Druida", level: 5, hit_die: 8, subclass: "Estrellas" }], species: "Humano", background: "Sabio", spellcasting: [{ levels: [{ level: 1, slots: 4, spells: ["Bendición"] }] }] };
const now: HpNow = { current: 31, temp: 5, max: 44 };
const text = async (template: typeof BUILTIN_TEMPLATE, extra: object) => {
	const el = dom.window.document.createElement("div");
	await renderStatblock({} as never, el, statblockLayout(readStatblock({ ...data, ...extra }, "X"), { template, catalog, hpNow: now }), "x.md", {} as never, 1);
	return el.textContent ?? "";
};
const PC = ["Clase Druida", "Especie Humano", "Trasfondo Sabio", "Dados de golpe", "Salv. de Muerte", "Inspiración heroica", "Sin preparar"];

void (async () => {
	for (const template of [BUILTIN_TEMPLATE, DND2014_TEMPLATE]) {
		const n = template.name;
		const seen = async (extra: object) => {
			const s = await text(template, extra);
			return PC.filter((x) => s.includes(x));
		};
		t(`${n}: un PJ, con sus datos`, await seen({ pc: true }), PC);
		t(`${n}: una criatura, sin ninguno`, await seen({}), []);
		t(`${n}: una con «Nombre propio», tampoco`, await seen({ named: true }), []);
		const short = "31 / 44 (8d8 + 8) · Temp. 5";
		t(`${n}: los PG de ahora, solo en quien los guarda`, [await text(template, { pc: true }), await text(template, { named: true }), await text(template, {})].map((s) => s.includes(short)), [true, true, false]);
		t(`${n}: ningún dato de PJ se fuerza vacío`, PC_FIELD_IDS.some((f) => propertyBlock(template.blocks, f)?.hideEmpty === false), false);
	}
	setLocale("en");
	t("las salvaciones contra la muerte, en el idioma del contenido", [propertyBlock(DND2014_TEMPLATE.blocks, "deathSaves")?.label, exportTemplate(BUILTIN_TEMPLATE).includes("Death Saves")], ["Death Saves", true]);
	setLocale("es");
})();
