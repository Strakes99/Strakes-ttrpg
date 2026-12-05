// 1.6, paso 7: el formulario nuevo. Lo que no es DOM: qué campos muestra cada plantilla, las herramientas del Manual del
// Jugador y la conversión de las frases de daño no mágico al abrir una nota.
import { setTranslateContent } from "../src/i18n";
import { defensePhraseText, readStatblock, TOOLS } from "../src/statblock/data";
import { FormVis, shownBy, templateUsage } from "../src/statblock/formVisibility";
import { statblockLayout, toolFromInput, toolId, toolName } from "../src/statblock/layout";
import { convertDraft } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE, CARD_TEMPLATE, DND2014_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const ALL: FormVis[] = [
	"size",
	"type",
	"subtype",
	"alignment",
	"challenge",
	"pb",
	"ac",
	"initiative",
	"hp",
	"speed",
	"scores",
	"mods",
	"saves",
	"skills",
	"languages",
	"armorProficiencies",
	"weaponProficiencies",
	"tools",
	"gear",
	"senses",
	"vulnerabilities",
	"resistances",
	"immunities",
	"conditionImmunities",
	"spellcasting",
	"legendary",
	"lair",
	"source",
	"page",
	"habitat",
	"treasure",
];
const hidden = (tpl: Pick<StatblockTemplate, "blocks">) => {
	const u = templateUsage(tpl);
	return ALL.filter((v) => !shownBy(u, v));
};

// ---------- Visibilidad por plantilla ----------
{
	const u = templateUsage(BUILTIN_TEMPLATE);
	t("«D&D 2024»: características con el estilo de dos bloques", u.abilities?.style, "2024");
	t("«D&D 2024»: no muestra herramientas, armaduras, armas ni los datos del Bestiario", hidden(BUILTIN_TEMPLATE), ["armorProficiencies", "weaponProficiencies", "tools", "source", "page", "habitat", "treasure"]);
	t("«always»: siempre", shownBy(templateUsage({ blocks: [] }), "always"), true);
	t("sin bloques: todo lo demás va a «No se muestran»", hidden({ blocks: [] }), ALL);
	t("«D&D 2014»: tampoco herramientas, armaduras ni armas", ["tools", "armorProficiencies", "weaponProficiencies"].every((v) => hidden(DND2014_TEMPLATE).includes(v as FormVis)), true);
	t("las plantillas de serie muestran la CA y la velocidad", [BUILTIN_TEMPLATE, DND2014_TEMPLATE, CARD_TEMPLATE].map((tp) => ["ac", "speed"].every((v) => shownBy(templateUsage(tp), v as FormVis))), [true, true, true]);
	t("«Tarjeta»: sin tipo, alineamiento ni salvaciones, y con conjuros", ["type", "alignment", "saves", "spellcasting"].map((v) => shownBy(templateUsage(CARD_TEMPLATE), v as FormVis)), [false, false, false, true]);
}
{
	// La línea de tipo con solo algunas partes; los campos de la plantilla que dan las mismas.
	const sub = (o: Record<string, unknown>) => templateUsage({ blocks: [{ type: "subtitle", ...o }] as StatblockTemplate["blocks"] });
	const u = sub({ withSize: false, withAlignment: false });
	t("línea de tipo sin tamaño ni alineamiento", ["size", "type", "subtype", "alignment"].map((v) => shownBy(u, v as FormVis)), [false, true, true, false]);
	const typeOnly = templateUsage({ blocks: [{ type: "property", field: "typeBase" }] });
	t("«Tipo sin subtipo» muestra el tipo, no los subtipos", [shownBy(typeOnly, "type"), shownBy(typeOnly, "subtype")], [true, false]);
	const imm = templateUsage({ blocks: [{ type: "property", field: "conditionImmunities" }] });
	t("inmunidades a condiciones por separado (2014)", [shownBy(imm, "conditionImmunities"), shownBy(imm, "immunities")], [true, false]);
	const both = templateUsage({ blocks: [{ type: "property", field: "immunities" }] });
	t("inmunidades juntas: las dos filas", [shownBy(both, "conditionImmunities"), shownBy(both, "immunities")], [true, true]);
	const abil2014 = templateUsage({ blocks: [{ type: "abilities", style: "2014" }] });
	t("estilo «2014»: sin salvaciones (salvo con su campo)", [shownBy(abil2014, "scores"), shownBy(abil2014, "mods"), shownBy(abil2014, "saves")], [true, true, false]);
	const noScores = templateUsage({ blocks: [{ type: "abilities", scores: false }] });
	t("características sin puntuaciones", [shownBy(noScores, "scores"), shownBy(noScores, "mods"), shownBy(noScores, "saves")], [false, true, true]);
	// Dentro de grupos y con las secciones de entradas.
	const nested = templateUsage({
		blocks: [{ type: "group", blocks: [{ type: "section", field: "legendary_actions" }, { type: "compound", parts: [{ field: "source" }, { text: ", " }, { field: "page" }] }] }],
	} as unknown as Pick<StatblockTemplate, "blocks">);
	t("dentro de un grupo: secciones y textos compuestos", ["legendary", "lair", "source", "page", "spellcasting"].map((v) => shownBy(nested, v as FormVis)), [true, false, true, true, false]);
}

// ---------- Herramientas ----------
{
	t("herramientas: cada una con su nombre en los dos idiomas", Object.keys(TOOLS).length, 37);
	t("herramienta por su nombre traducido o en inglés", [toolId("Herramientas de ladrón"), toolId("thieves' tools"), toolId("Dados de la suerte")], ["thieves_tools", "thieves_tools", undefined]);
	t("se guardan en inglés; las demás, tal cual", [toolFromInput(" herramientas de ladrón "), toolFromInput("Dados de la suerte")], ["Thieves' Tools", "Dados de la suerte"]);
	t("se ven traducidas", [toolName("Thieves' Tools"), toolName("Lute"), toolName("Kit propio")], ["Herramientas de ladrón", "Laúd", "Kit propio"]);
	const l = statblockLayout(readStatblock({ statblock: "dnd5e-2024", cr: "1", dex: 14, tools: [{ name: "Thieves' Tools", ability: "dex", proficiency: "proficient" }] }, "X"), {
		template: BUILTIN_TEMPLATE,
		catalog: { customConditions: [], conditionOverrides: {} },
	});
	t("en el statblock, con su nombre traducido", l.values.tools?.value, "Herramientas de ladrón +4");
}

// ---------- Frases de daño no mágico ----------
{
	t("la frase de cada botón", defensePhraseText("nonmagical_silver"), "bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered");
	const draft: Record<string, unknown> = {
		resistances: ["Bludgeoning, Piercing, and Slashing from Nonmagical Weapons", "fire"],
		immunities: ["bludgeoning, piercing, and slashing from nonmagical attacks that aren’t adamantine"],
		vulnerabilities: "cold",
	};
	convertDraft(draft);
	t("al abrir la nota, las frases pasan a la de su botón", [draft.resistances, draft.immunities, draft.vulnerabilities], [
		["bludgeoning, piercing, and slashing from nonmagical attacks", "fire"],
		["bludgeoning, piercing, and slashing from nonmagical attacks that aren't adamantine"],
		"cold",
	]);
}
