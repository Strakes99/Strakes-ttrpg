// 1.4, paso 8: presets de presentación de los statblocks (qué se muestra, orden, columnas y metros) y la Base de bestiario.
// 1.6, paso 1: los presets se traducen a plantillas (`template.ts`) con el mismo dibujo.
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { statblockColumns } from "../src/statblock/render";
import { bestiaryBaseYaml } from "../src/statblock/bestiary";
import {
	allPresets,
	BUILTIN_PRESET,
	copyPreset,
	defaultPreset,
	freePresetName,
	normalizePreset,
	presetFor,
	STATBLOCK_ITEMS,
	StatblockPreset,
} from "../src/statblock/presets";
import { setTranslateContent } from "../src/i18n";
import { renamePresetKey } from "../src/statblock/notes";
import { Block, BUILTIN_TEMPLATE, templateFor, templateFromPreset } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("en");
setTranslateContent(true);
const catalog = { customConditions: [], conditionOverrides: {} };
const mage = {
	statblock: "dnd5e-2024",
	name: "Mage",
	size: "medium",
	type: "humanoid",
	ac: 15,
	hp_formula: "18d8",
	speed: { walk: 30 },
	cr: "6",
	lair: true,
	dex: 14,
	int: 17,
	wis: 12,
	save_proficiencies: ["int"],
	skill_proficiencies: { arcana: "expertise" },
	gear: ["Wand"],
	senses: { darkvision: 60 },
	languages: ["Common"],
	actions: [{ name: "Arcane Burst", text: "Attack." }],
	legendary_actions: [{ name: "Blink", text: "Teleports." }],
};
const preset = (over: Partial<StatblockPreset>): StatblockPreset => ({ ...BUILTIN_PRESET, id: "p1", name: "Test", ...over });
const lay = (p: StatblockPreset, fm: Record<string, unknown> = mage) => statblockLayout(readStatblock(fm, "Mage"), { template: templateFromPreset(p), catalog });
const settings = (presets: StatblockPreset[], def = "dnd5e-2024") => ({ statblockPreset: def, statblockPresets: presets });
/** Los bloques de primer nivel, resumidos: «group:title,subtitle,grid,grid,abilities», «section:actions»… */
const outline = (blocks: readonly Block[]): string[] =>
	blocks.map((b) => (b.type === "group" ? `group:${b.blocks.map((x) => (x.type === "property" ? x.field : x.type)).join(",")}` : b.type === "section" ? `section:${b.field}` : b.type));

// ---------- «D&D 2024» (1.6, paso 1: los presets se traducen a plantillas) ----------
t("D&D 2024: su preset traducido es exactamente la plantilla de serie", templateFromPreset(BUILTIN_PRESET), BUILTIN_TEMPLATE);
t("D&D 2024: la plantilla del preset general es la de serie", templateFor(settings([]), undefined), BUILTIN_TEMPLATE);
t("D&D 2024: bloques en el orden de siempre", outline(BUILTIN_TEMPLATE.blocks), [
	"group:title,subtitle,grid,grid,abilities",
	"group:skills,vulnerabilities,resistances,immunities,gear,senses,languages,challenge",
	"section:traits",
	"section:spellcasting",
	"section:actions",
	"section:bonus_actions",
	"section:reactions",
	"section:legendary_actions",
	"section:lair_actions",
]);
{
	const l = lay(BUILTIN_PRESET);
	t("D&D 2024: campos con valor", Object.keys(l.values), ["ac", "initiative", "hp", "pb", "speed", "size", "saves", "skills", "gear", "senses", "languages", "challenge"]);
	t("D&D 2024: con iniciativa, BC, percepción pasiva, VD y PX", [l.values.initiative?.label, l.values.pb?.label, l.values.senses?.value, l.values.challenge?.value], [
		"Initiative",
		"PB",
		"Darkvision 60 ft.; Passive Perception 11",
		"6 (XP 2300, or 2900 in Lair)",
	]);
	t("D&D 2024: introducción de las acciones legendarias", !!l.sections.find((s) => s.key === "legendary_actions")?.intro, true);
}

// ---------- Ocultar ----------
{
	const p = preset({ hidden: ["initiative", "pb", "saves", "passive_perception", "xp_lair", "legendary_header"] });
	const head = templateFromPreset(p).blocks[0];
	const grid = head.type === "group" ? head.blocks.find((b) => b.type === "grid") : undefined;
	t("ocultos: iniciativa y BC dejan su casilla vacía (sin mover la otra)", grid?.type === "grid" ? grid.blocks.map((b) => (b.type === "property" ? b.field : b.type)) : null, ["ac", "space", "hp", "space"]);
	t("ocultos: fila de salvaciones", head.type === "group" ? head.blocks.find((b) => b.type === "abilities") : null, { type: "abilities", saves: false });
	const l = lay(p);
	t("ocultos: percepción pasiva (los sentidos se quedan)", l.values.senses?.value, "Darkvision 60 ft.");
	t("ocultos: PX en la guarida", l.values.challenge?.value, "6 (XP 2300)");
	t("ocultos: introducción legendaria (las casillas se quedan)", [l.sections.find((s) => s.key === "legendary_actions")?.intro, !!l.sections.find((s) => s.key === "legendary_actions")?.boxes], [undefined, true]);
}
t("ocultos enteros: Equipo, Sentidos e Idiomas no tienen bloque", outline(templateFromPreset(preset({ hidden: ["gear", "senses", "languages"] })).blocks)[1], "group:skills,vulnerabilities,resistances,immunities,challenge");
t("VD oculto: queda la línea de PX", lay(preset({ hidden: ["cr"] })).values.challenge, { label: "XP", value: "2300, or 2900 in Lair", field: "xp" });
t("VD y PX ocultos: sin Desafío", lay(preset({ hidden: ["cr", "xp"] })).values.challenge, undefined);
t("PX oculto: solo el VD", lay(preset({ hidden: ["xp"] })).values.challenge?.value, "6");
t("Idiomas vacíos: «—» (ifMissing)", lay(BUILTIN_PRESET, { ...mage, languages: [] }).values.languages, { label: "Languages", value: "—", field: "languages" });

// ---------- Orden, metros y columnas ----------
{
	const order = [...STATBLOCK_ITEMS].filter((x) => x !== "challenge");
	order.splice(1, 0, "challenge");
	t("orden propio: el Desafío tras el nombre parte la cabecera en dos grupos", outline(templateFromPreset(preset({ order })).blocks).slice(0, 3), [
		"group:title,subtitle",
		"group:challenge",
		"group:grid,grid,abilities",
	]);
}
t("metros del preset", lay(preset({ metric: true })).values.speed?.value, "30 ft. (9 m)");
t("columnas: las del statblock mandan; si no, las de la plantilla", [statblockColumns(readStatblock({ ...mage, columns: 1 }, "M"), 2), statblockColumns(readStatblock(mage, "M"), 2)], [1, 2]);

// ---------- Leer y elegir presets ----------
{
	const order = normalizePreset({ id: "a", name: "A", order: ["actions", "header", "header", "nope"] })?.order ?? [];
	t("leer: partes desconocidas fuera, repetidas una vez, las que faltan tras la que las precede", [order.length, order.slice(0, 7)], [STATBLOCK_ITEMS.length, ["actions", "bonus_actions", "reactions", "legendary_actions", "lair_actions", "header", "defense"]]);
}
t("leer: ocultos válidos sin repetir, columnas y metros", ((p) => [p?.hidden, p?.columns, p?.metric])(normalizePreset({ id: "a", name: "A", hidden: ["xp", "xp", "bad"], columns: 2 })), [["xp"], 2, false]);
t("leer: sin id, o con el de «D&D 2024», no vale", [normalizePreset({ name: "x" }), normalizePreset({ id: "dnd5e-2024" }), normalizePreset("x")], [null, null, null]);
{
	const compact = preset({ id: "c", name: "Compacto" });
	const s = settings([compact], "c");
	t("preset de la nota por nombre (sin distinguir mayúsculas)", presetFor(s, "compacto").id, "c");
	t("sin preset en la nota: el general", presetFor(s, "").id, "c");
	t("preset que ya no existe: el general", presetFor(s, "Borrado").id, "c");
	t("general que ya no existe: «D&D 2024»", defaultPreset(settings([], "c")).id, "dnd5e-2024");
	t("lista: «D&D 2024» primero", allPresets(s).map((p) => p.name), ["D&D 2024", "Compacto"]);
	t("nombre libre: con número si está ocupado", [freePresetName(s, "Compacto"), freePresetName(s, "d&d 2024"), freePresetName(s, "Compacto", "c"), freePresetName(s, "Nuevo")], ["Compacto 2", "d&d 2024 2", "Compacto", "Nuevo"]);
	const copy = copyPreset(s, compact, "Compacto");
	t("copia: otro id y nombre, mismos datos (no compartidos)", [copy.id !== "c", copy.name, copy.order !== compact.order, copy.order.join() === compact.order.join()], [true, "Compacto 2", true, true]);
}

// ---------- Base de bestiario ----------
{
	const yaml = bestiaryBaseYaml();
	t("Base: filtra por la propiedad statblock", yaml.includes('    - file.hasProperty("statblock")'), true);
	t("Base: el VD como número para ordenar", yaml.includes(`  cr_number: 'if(cr, if(cr.toString().contains("/"), number(cr.toString().split("/")[0]) / number(cr.toString().split("/")[1]), number(cr)))'`), true);
	t("Base: columnas en orden", yaml.split("    order:\n")[1].split("    sort:")[0].trim().split("\n").map((x) => x.trim()), [
		"- file.name",
		"- cr",
		"- formula.cr_number",
		"- type",
		"- size",
		"- alignment",
		"- habitat",
		"- source",
	]);
	t("Base: nombres de columna en el idioma de la interfaz", yaml.includes('  formula.cr_number:\n    displayName: "CR (number)"'), true);
}

// ---------- 1.6, paso 1: «preset» pasa a «layout» en las notas ----------
{
	const rename = (data: Record<string, unknown>) => {
		renamePresetKey(data);
		return Object.entries(data);
	};
	t("preset → layout, en el mismo sitio", rename({ statblock: "dnd5e-2024", preset: "Compacto", name: "Mage" }), [
		["statblock", "dnd5e-2024"],
		["layout", "Compacto"],
		["name", "Mage"],
	]);
	t("con layout ya escrito, solo se quita preset; vacío, también", [rename({ preset: "A", layout: "B" }), rename({ preset: "", name: "x" })], [[["layout", "B"]], [["name", "x"]]]);
}
