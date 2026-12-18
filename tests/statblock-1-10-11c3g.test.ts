// 1.10, paso 11c.3g: el formulario de statblocks V2 (lo que no es dibujo de Obsidian): «Mostrar como» del bloque de
// conjuros y de sus listas (F9) y los textos nuevos del formulario.
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const block = (extra: Record<string, unknown> = {}) => ({
	name: "Lanzamiento de conjuros",
	ability: "int",
	uses: 3,
	recovery: ["long"],
	per_day: [
		{ uses: 2, spells: ["{@spell Bola de Fuego}"] },
		{ uses: 2, each: true, spells: ["{@spell Volar}", "{@spell Rayo}"] },
		{ uses: 7, spells: ["{@spell Luz}"] },
		{ recovery: [5], spells: ["{@spell Niebla}"] },
	],
	...extra,
});
const note = (b: Record<string, unknown>) => ({ statblock: "dnd5e-2024", name: "X", int: 16, spellcasting: [b] });
const blocks = [{ type: "section", field: "spellcasting" }] as StatblockTemplate["blocks"];
const layoutOf = (b: Record<string, unknown>, template: Partial<StatblockTemplate> = {}) =>
	statblockLayout(readStatblock(note(b), "X"), { template: { ...BUILTIN_TEMPLATE, ...template, blocks }, catalog }).sections.flatMap((s) => s.entries)[0];
const counter = (boxes: { counter?: boolean } | undefined) => (boxes ? (boxes.counter ?? false) : null);

// ---------- Lectura ----------
const listOf = (display: unknown) => readStatblock(note(block({ uses_display: "counter", per_day: [{ uses: 2, uses_display: display, spells: ["A"] }] })), "X").spellcasting[0];
t("lectura: «Mostrar como» del bloque", listOf("boxes").uses_display, "counter");
t("lectura: «Mostrar como» de una lista", listOf("boxes").per_day[0].uses_display, "boxes");
t("lectura: un valor que no es, fuera", listOf("x").per_day[0].uses_display, undefined);

// ---------- Maqueta ----------
// En automático: casillas hasta 5, contador desde 6; una recarga, siempre en su casilla.
const auto = layoutOf(block());
t("auto: el bloque (3 usos) en casillas", counter(auto.boxes), false);
t("auto: las listas", auto.spell?.lines.map((l) => counter(l.boxes)), [false, null, true, false]);
t("auto: «cada uno», en cada conjuro", auto.spell?.lines[1].spells.map((s) => counter(s.boxes)), [false, false]);

// «Contador» en el bloque y en las listas; la recarga sigue en su casilla.
const all = { uses_display: "counter" };
const counted = layoutOf(block({ ...all, per_day: block().per_day.map((p) => ({ ...p, ...all })) }));
t("contador: el bloque", counter(counted.boxes), true);
t("contador: las listas, menos la recarga", counted.spell?.lines.map((l) => counter(l.boxes)), [true, null, true, false]);
t("contador: «cada uno», en cada conjuro", counted.spell?.lines[1].spells.map((s) => counter(s.boxes)), [true, true]);

// «Casillas» en una lista manda sobre la plantilla en contador; sin nada, la plantilla.
const boxed = layoutOf(block({ per_day: [{ uses: 7, uses_display: "boxes", spells: ["A"] }, { uses: 2, spells: ["B"] }] }), { usesDisplay: "counter" } as Partial<StatblockTemplate>);
t("plantilla en contador: la lista en casillas manda", boxed.spell?.lines.map((l) => counter(l.boxes)), [false, true]);
t("plantilla en contador: también el bloque", counter(boxed.boxes), true);

// ---------- Textos ----------
// La leyenda del equipo no usa `count` (con él, i18next busca las variantes de plural y se veía la clave).
for (const lang of ["es", "en"]) {
	const json = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, "utf8")) as Record<string, string>;
	t(`textos (${lang}): sintonizados, sin \`count\``, ["sbForm.attunedCount", "sbForm.attunedCountNoLimit"].map((k) => json[k]?.includes("{{n}}") && !json[k].includes("{{count}}")), [true, true]);
}
