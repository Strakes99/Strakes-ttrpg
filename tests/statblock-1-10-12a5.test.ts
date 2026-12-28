// 1.10, paso 12a, punto 5: «Actuales y temporales» en los Puntos de golpe, con los del tracker o un hueco.
import { dom } from "./jsdom-dom";
import { readFileSync } from "fs";
import { TFile } from "obsidian";
import { readCombatantStatblock, trackerHp } from "../src/initiative/combatantStatblock";
import type StrakesTTRPG from "../src/main";
import { readStatblock } from "../src/statblock/data";
import { HpNow, statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, CARD_TEMPLATE, normalizeTemplate, showsCurrentHp, StatblockTemplate } from "../src/statblock/template";
import type { Combatant } from "../src/types";
import { setTranslateContent } from "../src/i18n";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const template = (o: object) => ({ ...BUILTIN_TEMPLATE, blocks: normalizeTemplate({ name: "T", blocks: [{ type: "property", field: "hp", currentHp: true, ...o }] })!.blocks }) as StatblockTemplate;
const note = { statblock: "dnd5e-2024", name: "Danavar", pc: true, hp: 44, hp_formula: "8d8 + 8" };
const layoutOf = (o: object, hpNow?: HpNow, data: object = note) => statblockLayout(readStatblock(data as Record<string, unknown>, "X"), { template: template(o), catalog, ...(hpNow ? { hpNow } : {}) });
const draw = async (o: object, hpNow?: HpNow, data?: object) => {
	const el = dom.window.document.createElement("div");
	await renderStatblock({} as never, el, layoutOf(o, hpNow, data), "x.md", {} as never, 1);
	return el;
};
const text = async (o: object, hpNow?: HpNow, data?: object) => (await draw(o, hpNow, data)).textContent;
const inFight: HpNow = { current: 31, temp: 5, max: 50 };

t("se leen de la plantilla", template({ hpColumns: true }).blocks, [{ type: "property", field: "hp", currentHp: true, hpColumns: true }]);
t("showsCurrentHp: también dentro de un grupo", [showsCurrentHp([{ type: "group", blocks: template({}).blocks }]), showsCurrentHp(CARD_TEMPLATE.blocks)], [true, false]);

void (async () => {
	t("en línea, fuera del tracker: huecos", await text({}), "PG 44 (8d8 + 8) · Actuales ____ · Temporales ____");
	t("en el tracker: los suyos, con su máximo", await text({}, inFight), "PG 50 (8d8 + 8) · Actuales 31 · Temporales 5");
	t("a 0 PG, un 0; sin temporales, un hueco", await text({ detail: false }, { current: 0, temp: 0, max: 44 }), "PG 44 · Actuales 0 · Temporales ____");
	t("sin máximo en el tracker, el de la nota", await text({ detail: false }, { current: null, temp: null, max: null }), "PG 44 · Actuales ____ · Temporales ____");
	t("una criatura con «Nombre propio», también", await text({ detail: false }, inFight, { ...note, pc: undefined, named: true }), "PG 50 · Actuales 31 · Temporales 5");
	t("las demás, como siempre", await text({}, inFight, { ...note, pc: undefined }), "PG 44 (8d8 + 8)");
	t("apagado, como siempre", await text({ currentHp: false }, inFight), "PG 44 (8d8 + 8)");

	const cols = (el: HTMLElement) => [...el.querySelectorAll(".strakes-stat-hp-columns > .strakes-stat-slot-column")].map((c) => [...c.children].map((x) => x.textContent));
	const data = [["Actuales", "31"], ["Temporales", "5"], ["Máximos", "50"]];
	for (const shape of [{}, { labelAt: "above", inBox: true }, { labelAt: "none", large: true }, { labelAt: "below", large: true, inBox: true }])
		t(`en columnas (${JSON.stringify(shape)})`, cols(await draw({ hpColumns: true, detail: false, ...shape }, inFight)), data);
	t("en columnas, la fórmula al lado del máximo", cols(await draw({ hpColumns: true }, inFight))[2], ["Máximos", "50 (8d8 + 8)"]);
	const below = await draw({ hpColumns: true, labelAt: "above", inBox: true, subAt: "below", subDim: true }, inFight);
	t("o debajo de todo", [cols(below), below.querySelector(".strakes-stat-boxed-sub")?.textContent, below.querySelectorAll(".strakes-stat-boxed-value").length], [data, "8d8 + 8", 1]);
	// «Abreviada» (paso 12b).
	const short = { hpShort: true };
	t("abreviada: se lee de la plantilla", template(short).blocks, [{ type: "property", field: "hp", currentHp: true, hpShort: true }]);
	t("abreviada: actuales / máximos con su fórmula y los temporales", await text(short, inFight), "PG 31 / 50 (8d8 + 8) · Temp. 5");
	t("abreviada: sin temporales, nada", await text(short, { ...inFight, temp: 0 }), "PG 31 / 50 (8d8 + 8) ".trim());
	t("abreviada: sin guardar, un hueco", await text({ ...short, detail: false }), "PG ____ / 44");
	t("abreviada: a 0", await text({ ...short, detail: false }, { current: 0, temp: null, max: 44 }), "PG 0 / 44");
	t("abreviada: las demás criaturas, como siempre", await text(short, inFight, { ...note, pc: undefined }), "PG 44 (8d8 + 8)");
	const set: unknown[] = [];
	const editable = dom.window.document.createElement("div");
	await renderStatblock({} as never, editable, layoutOf(short, { ...inFight, temp: 0 }), "x.md", {} as never, 1, undefined, false, undefined, undefined, undefined, (key, n) => set.push([key, n]));
	t("abreviada: donde se cambian, un «+» para ponerlos", [editable.querySelector(".strakes-stat-hp-part.is-add")?.textContent, editable.querySelector(".is-add .strakes-stat-hp-value")?.getAttribute("aria-label")], ["+", "Temporales: clic para cambiarlos"]);
	(editable.querySelector(".is-add .strakes-stat-hp-value") as HTMLElement).click();
	const input = editable.querySelector("input.strakes-stat-hp-input") as HTMLInputElement;
	t("abreviada: el campo, vacío", input.value, "");
	input.value = "7";
	input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	t("abreviada: Intro los guarda", set, [["tempHp", 7]]);
	const large = await draw({ labelAt: "none", large: true, detail: false }, inFight);
	t("en grande, en línea: los nombres no crecen", [...large.querySelectorAll(".strakes-stat-hp-part > .strakes-stat-as-value")].map((x) => x.textContent), ["Actuales", "Temporales"]);
})();

// ---------- El tracker ----------
{
	const file = Object.assign(new TFile(), { path: "Danavar.md", basename: "Danavar" });
	const c = (o: object) => ({ id: "a", name: "Danavar", hp: 31, maxHp: 50, tempHp: 5, conditions: [], statblock: "Danavar.md", ...o }) as unknown as Combatant;
	const plugin = (combatants: Combatant[], blocks = template({}).blocks) =>
		({ settings: { ...catalog, combat: { combatants }, statblockPrefix: "", pcPrefix: "", statblockSuffix: "", statblockTemplates: [{ ...BUILTIN_TEMPLATE, id: "t1", name: "T", blocks }], statblockTemplate: "t1" }, spells: { find: () => null }, tracker: { withHp: (x: Combatant) => x } }) as unknown as StrakesTTRPG;
	t("la nota: los de su combatiente, solo si está una vez", [trackerHp(plugin([c({})]), "Danavar.md"), trackerHp(plugin([]), "Danavar.md"), trackerHp(plugin([c({}), c({ id: "b", hp: 3 })]), "Danavar.md"), trackerHp(plugin([c({ statblock: "Otra.md" })]), "Danavar.md")], [inFight, undefined, undefined, undefined]);
	const two = [c({}), c({ id: "b", hp: 3 })];
	const read = (x: Combatant) => readCombatantStatblock(plugin(two), x, { file, fm: { ...note, layout: "t1" } });
	t("cada ficha, los de su combatiente aunque haya dos", two.map((x) => read(x).layout.values.hp?.hp?.current), ["31", "3"]);
	t("la ficha sabe que depende de los PG", read(two[0]).readsHp, true);
	t("con otros PG, la maqueta cambia (se redibuja)", JSON.stringify(layoutOf({}, inFight)) !== JSON.stringify(layoutOf({}, { ...inFight, current: 30 })), true);
	const plain = (hpNow: HpNow) => JSON.stringify(statblockLayout(readStatblock(note, "X"), { template: CARD_TEMPLATE, catalog, hpNow }));
	t("sin la opción, no", plain(inFight) === plain({ ...inFight, current: 30 }), true);
	// Solo se vuelve a leer la nota con los PG si se ven.
	const has = (f: string, s: string) => readFileSync(f, "utf8").includes(s);
	t("la nota, el panel del turno y las fichas miran los PG solo si se ven", [has("src/statblock/processor.ts", "(this.readsHp && this.hpKey() !== this.hp)"), has("src/initiative/turnStatblock.ts", "this.readsHp && c ? [c.hp, c.tempHp, c.maxHp] : null"), has("src/links/linkPopover.ts", "readsHp ? [x.hp, x.tempHp, x.maxHp] : null"), has("src/links/linkPopover.ts", "if (readsHp && hpKey() !== hp) void draw();")], [true, true, true, true]);
}
