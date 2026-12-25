// 1.6: la plantilla de serie «D&D 2024» y la lista de plantillas (paso 5: las de serie, las del usuario, la general,
// leer, importar y exportar), y la Base de bestiario. Hasta el paso 5 eran los presets de la 1.4 (paso 8).
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { statblockColumns } from "../src/statblock/render";
import { bestiaryBaseYaml } from "../src/statblock/bestiary";
import { setTranslateContent } from "../src/i18n";
import { renamePresetKey } from "../src/statblock/notes";
import { normalizeAppearance } from "../src/statblock/appearance";
import {
	allTemplates,
	Block,
	BUILTIN_TEMPLATE,
	copyTemplate,
	defaultTemplate,
	everyTemplate,
	exportTemplate,
	freeTemplateName,
	importTemplate,
	isBuiltinTemplate,
	newTemplate,
	normalizeTemplate,
	normalizeUserTemplates,
	StatblockTemplate,
	templateFor,
	templatesOfKind,
	TemplateSettings,
} from "../src/statblock/template";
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
	entries: [{ kind: "legendary_actions", intro: true, uses: 3 }],
};
const lay = (template: StatblockTemplate, fm: Record<string, unknown> = mage) => statblockLayout(readStatblock(fm, "Mage"), { template, catalog });
const settings = (templates: StatblockTemplate[], general = "dnd5e-2024"): TemplateSettings => ({ statblockTemplate: general, statblockTemplates: templates });
const own = (over: Partial<StatblockTemplate>): StatblockTemplate => ({ ...BUILTIN_TEMPLATE, id: "c", name: "Compacta", ...over });
/** JSON con las claves ordenadas: lo mismo aunque cambie el orden de las opciones. */
const canon = (v: unknown) => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
/** Los bloques de primer nivel, resumidos: «group:title,subtitle,grid,grid,abilities», «section:actions»… */
const outline = (blocks: readonly Block[]): string[] =>
	blocks.map((b) => (b.type === "group" ? `group:${b.blocks.map((x) => (x.type === "property" ? x.field : x.type)).join(",")}` : b.type === "section" ? `section:${b.field}` : b.type));

// ---------- «D&D 2024» ----------
t("D&D 2024: bloques en el orden de siempre", outline(BUILTIN_TEMPLATE.blocks), [
	"group:title,subtitle,grid,grid,grid,grid,inspiration,abilities",
	"group:skills,vulnerabilities,resistances,immunities,gear,attunement,senses,languages,challenge",
	"section:traits",
	"section:spellcasting",
	"section:actions",
	"section:bonus_actions",
	"section:reactions",
	"section:legendary_actions",
	"section:lair_actions",
	"section:loose",
]);
{
	const l = lay(BUILTIN_TEMPLATE);
	t("D&D 2024: campos con valor", Object.keys(l.values), ["ac", "initiative", "hp", "pb", "speed", "size", "type", "typeBase", "name", "saves", "skills", "gear", "senses", "languages", "challenge"]);
	t("D&D 2024: con iniciativa, BC, percepción pasiva, VD y PX", [l.values.initiative?.label, l.values.pb?.label, l.values.senses?.value, l.values.challenge?.value], [
		"Initiative",
		"PB",
		"Darkvision 60 ft.; Passive Perception 11",
		"6 (XP 2300, or 2900 in Lair)",
	]);
	t("D&D 2024: introducción de las acciones legendarias", !!l.sections.find((s) => s.key === "legendary_actions")?.intro, true);
}
t("Idiomas vacíos: «—» (ifMissing)", lay(BUILTIN_TEMPLATE, { ...mage, languages: [] }).values.languages, { label: "Languages", value: "—", field: "languages" });
t("metros de la plantilla", lay({ ...BUILTIN_TEMPLATE, alsoUnits: ["meters"] }).values.speed?.value, "30 ft. (9 m)");
t("columnas: las del statblock mandan; si no, las de la plantilla", [statblockColumns(readStatblock({ ...mage, columns: 1 }, "M"), 2), statblockColumns(readStatblock(mage, "M"), 2)], [1, 2]);

// ---------- La lista de plantillas (paso 5) ----------
{
	const compact = own({});
	const s = settings([compact], "c");
	t("lista: las de serie primero, luego las del usuario", allTemplates(s).map((x) => x.name), ["D&D 2024", "D&D 2014", "Tarjeta", "Hoja de personaje 2024", "Compacta"]);
	t("de serie: solo las tres del plugin", [isBuiltinTemplate("dnd5e-2024"), isBuiltinTemplate("card"), isBuiltinTemplate("c")], [true, true, false]);
	t("plantilla de la nota por nombre (sin distinguir mayúsculas)", [templateFor(s, "compacta").id, templateFor(s, " tarjeta ").id], ["c", "card"]);
	t("sin plantilla en la nota, o una que ya no existe: la general", [templateFor(s, "").id, templateFor(s, undefined).id, templateFor(s, "Borrada").id], ["c", "c", "c"]);
	t("general que ya no existe: «D&D 2024»", defaultTemplate(settings([], "c")).id, "dnd5e-2024");
	t("nombre libre: con «(n)» si está ocupado (también por una de serie)", [freeTemplateName(s, "Compacta"), freeTemplateName(s, "d&d 2024"), freeTemplateName(s, "Compacta", "c"), freeTemplateName(s, "Nueva")], [
		"Compacta (2)",
		"d&d 2024 (2)",
		"Compacta",
		"Nueva",
	]);
	t("nombre libre: salta los números ocupados", freeTemplateName(settings([compact, own({ id: "d", name: "Compacta (2)" })]), "Compacta"), "Compacta (3)");
	const copy = copyTemplate(s, BUILTIN_TEMPLATE, "D&D 2024");
	t("copia: otro id y nombre libre, mismos bloques (no compartidos)", [copy.id !== BUILTIN_TEMPLATE.id && !isBuiltinTemplate(copy.id), copy.name, copy.blocks !== BUILTIN_TEMPLATE.blocks, JSON.stringify(copy.blocks) === JSON.stringify(BUILTIN_TEMPLATE.blocks)], [
		true,
		"D&D 2024 (2)",
		true,
		true,
	]);
	const fresh = newTemplate(s, "Compacta");
	t("nueva: nombre libre, una columna, solo el nombre y la línea de tipo", [fresh.name, fresh.columns, outline(fresh.blocks)], ["Compacta (2)", 1, ["group:title,subtitle"]]);
}

// ---------- Tipos de plantilla en el editor (1.8, paso 4) ----------
{
	const spellOwn = own({ id: "sp", name: "Compacta", kind: "spell" });
	const s = { ...settings([own({}), spellOwn]), spellTemplate: "spell-dnd5e-2024" };
	t("nombres: dos de distinto tipo pueden llamarse igual; dentro del tipo, con «(n)»", [freeTemplateName(s, "Compacta"), freeTemplateName(s, "Compacta", undefined, "spell"), freeTemplateName(s, "Tarjeta", undefined, "spell"), freeTemplateName(s, "Nueva", undefined, "spell")], [
		"Compacta (2)",
		"Compacta (2)",
		"Tarjeta (2)",
		"Nueva",
	]);
	const fresh = newTemplate(s, "Mía", "spell");
	t("nueva de conjuro: con su tipo, el nombre y la línea de nivel en un grupo que no se parte", [fresh.kind, fresh.name, fresh.blocks], ["spell", "Mía", [{ type: "group", keepTogether: true, blocks: [{ type: "title", field: "name" }, { type: "levelLine" }] }]]);
	const copy = copyTemplate(s, spellOwn, "D&D 2024");
	t("copia de una de conjuro: sigue siendo de conjuro, con nombre libre entre las de conjuro", [copy.kind, copy.name], ["spell", "D&D 2024 (2)"]);
	const imported = importTemplate(s, exportTemplate(spellOwn));
	t("exportar e importar con el tipo", [imported?.kind, imported?.name], ["spell", "Compacta (2)"]);
	t("todas, agrupadas: statblocks y luego conjuros", [templatesOfKind(s, "spell").map((x) => x.name), everyTemplate(s).length], [["D&D 2024", "D&D 2014", "Compacta", "Tarjeta", "Compacta"], 10]);
}

// ---------- Leer (ajustes e «Importar») ----------
{
	const raw = {
		id: "x1",
		name: "  Rara  ",
		columns: 2,
		alsoUnits: ["meters"],
		feet: "ft",
		longLabels: true,
		blocks: [
			{ type: "group", keepTogether: true, blocks: [{ type: "title", size: 9 }, { type: "nope" }, { type: "subtitle" }] },
			{ type: "property", field: "ac", style: "box", align: "middle", label: 3, lineAfter: true },
			{ type: "property", field: "mana" },
			{ type: "grid", columns: 0, blocks: [{ type: "space" }] },
			{ type: "section", field: "actions", cards: true, showTitle: "no" },
			{ type: "section", field: "spells" },
			{ type: "entry", section: "traits", name: "Pack Tactics", card: true },
			{ type: "entry", section: "traits" },
			{ type: "collapsible", blocks: [{ type: "line" }] },
			{ type: "abilities", style: "2014", saves: false },
			{ type: "text" },
			"basura",
		],
		appearance: { title: { color: "red", size: "big" }, heading: { lineBelow: true }, border: { width: 2, radius: "x" }, shadow: true, counters: "square", extra: 1 },
	};
	const n = normalizeTemplate(raw);
	t("leer: nombre sin espacios, columnas, metros, pies y etiquetas largas", [n?.id, n?.name, n?.columns, n?.alsoUnits, n?.feet, n?.longLabels], ["x1", "Rara", 2, ["meters"], "ft", true]);
	t("leer: los bloques que se entienden, con sus opciones válidas", n?.blocks, [
		{ type: "group", blocks: [{ type: "title", field: "name" }, { type: "subtitle", field: "typeLine" }], keepTogether: true },
		{ type: "property", field: "ac", lineAfter: true, labelAt: "above", inBox: true, subAt: "below", subDim: true },
		{ type: "grid", columns: 1, blocks: [{ type: "space" }] },
		{ type: "section", field: "actions", cards: true },
		{ type: "entry", section: "traits", name: "Pack Tactics", card: true },
		{ type: "collapsible", title: "", blocks: [{ type: "line" }] },
		{ type: "abilities", saves: false, style: "2014" },
		{ type: "text", text: "" },
	]);
	t("leer: la apariencia, solo lo conocido y de su tipo", n?.appearance, { title: { color: "red" }, heading: { lineBelow: true }, border: { width: 2 } });
	t("leer: sin nombre o sin bloques, no vale", [normalizeTemplate({ name: " ", blocks: [] }), normalizeTemplate({ name: "A" }), normalizeTemplate("A"), normalizeTemplate(null)], [null, null, null, null]);
	t("leer: anchos de columna (2026-12-06), lo que no vale a 1, como mucho 6; vacíos, nada", [
		normalizeTemplate({ name: "A", blocks: [{ type: "grid", columns: 3, widths: [3, "auto", "x", 0, 2, 1, 1, 9], blocks: [] }] })?.blocks,
		normalizeTemplate({ name: "A", blocks: [{ type: "grid", columns: 2, widths: [], blocks: [] }] })?.blocks,
	], [[{ type: "grid", columns: 3, blocks: [], widths: [3, "auto", 1, 1, 2, 1] }], [{ type: "grid", columns: 2, blocks: [] }]]);
	t("leer: sangría de la descripción (2026-12-06), con su tamaño si vale", [
		normalizeTemplate({ name: "A", kind: "spell", blocks: [{ type: "description", indent: true, indentSize: 1.5 }] })?.blocks,
		normalizeTemplate({ name: "A", kind: "spell", blocks: [{ type: "description", indent: true, indentSize: 9 }] })?.blocks,
	], [[{ type: "description", indent: true, indentSize: 1.5 }], [{ type: "description", indent: true }]]);
	t("leer: con lo mínimo, una columna y sin metros", normalizeTemplate({ name: "A", blocks: [] }), { id: "", name: "A", columns: 1, blocks: [] });
	t("apariencia vacía o que no es un objeto: nada", [normalizeAppearance({}), normalizeAppearance([]), normalizeAppearance({ title: { size: "x" } })], [undefined, undefined, undefined]);
	t(
		"ajustes: sin las que no valen, sin ids repetidos, vacíos ni de una de serie",
		normalizeUserTemplates([{ id: "a", name: "A", blocks: [] }, { id: "a", name: "B", blocks: [] }, { id: "dnd5e-2014", name: "C", blocks: [] }, { name: "D", blocks: [] }, { id: "e", name: "E" }]).map((x) => x.name),
		["A"],
	);
	t("ajustes: lo que no es una lista, nada", normalizeUserTemplates({ a: 1 }), []);
	for (const b of allTemplates(settings([])))
		t(`leer: la plantilla de serie «${b.name}» no pierde nada (todas sus opciones se entienden)`, canon(normalizeTemplate(b)), canon(b));
}

// ---------- Importar y exportar ----------
{
	const s = settings([own({})]);
	const json = exportTemplate(BUILTIN_TEMPLATE);
	const parsed = JSON.parse(json) as { id?: string; name?: string };
	t("exportar: el JSON de la plantilla, sin el id", [parsed.id, parsed.name, json.includes("\n\t")], [undefined, "D&D 2024", true]);
	const back = importTemplate(s, json);
	t("importar lo exportado: los mismos bloques, otro id y nombre libre", [back?.name, back && !isBuiltinTemplate(back.id) && back.id !== "c", canon(back?.blocks) === canon(BUILTIN_TEMPLATE.blocks)], ["D&D 2024 (2)", true, true]);
	t("importar: un nombre repetido lleva «(2)»", importTemplate(s, JSON.stringify({ name: "compacta", blocks: [] }))?.name, "compacta (2)");
	t("importar: ignora el id que traiga", importTemplate(s, JSON.stringify({ id: "c", name: "Otra", blocks: [] }))?.id !== "c", true);
	t("importar: lo que no es JSON o no es una plantilla, null", [importTemplate(s, "{nope"), importTemplate(s, "[]"), importTemplate(s, '{"name":"x"}')], [null, null, null]);
	const card = importTemplate(s, exportTemplate(allTemplates(s).find((x) => x.id === "card") as StatblockTemplate));
	t("importar la «Tarjeta» exportada: con su apariencia y sus pies", [card?.feet, card?.appearance?.icons, card?.appearance?.minHeight], ["symbol", true, 34]);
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
{
	// 2026-12-05: texto compuesto, estilo del texto fijo y línea de tipo sin alineamiento.
	const n = normalizeTemplate({
		name: "C",
		blocks: [
			{ type: "compound", style: "large", parts: [{ field: "ac", label: true }, { text: " · " }, { field: "nada" }, { field: "hp", label: "sí" }, "x"] },
			{ type: "compound", style: "raro" },
			{ type: "text", text: "Hola", style: "heading" },
			{ type: "subtitle", field: "typeLine", withAlignment: false },
			{ type: "subtitle", field: "typeLine", withSize: false, withType: true, withSubtype: "no" },
			{ type: "compound", parts: [{ field: "typeBase" }, { field: "name" }, { field: "source" }, { field: "page" }, { field: "habitat" }, { field: "treasure" }] },
		],
	});
	t("leer: texto compuesto (partes desconocidas fuera), estilo del texto fijo y línea de tipo sin alineamiento", n?.blocks, [
		{ type: "compound", parts: [{ field: "ac", label: true }, { text: " · " }, { field: "hp" }], style: "large" },
		{ type: "compound", parts: [] },
		{ type: "text", text: "Hola", style: "heading" },
		{ type: "subtitle", field: "typeLine", withAlignment: false },
		{ type: "subtitle", field: "typeLine", withSize: false, withType: true },
		{ type: "compound", parts: [{ field: "typeBase" }, { field: "name" }, { field: "source" }, { field: "page" }, { field: "habitat" }, { field: "treasure" }] },
	]);
}
