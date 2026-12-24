// 1.8, paso 2: la maqueta de los conjuros (spells/layout.ts) con las plantillas de serie y las plantillas de conjuro
// (tipo, bloques y opciones nuevas) de template.ts.
import { setTranslateContent } from "../src/i18n";
import { readSpell } from "../src/spells/data";
import { levelLine, spellLayout, spellValues } from "../src/spells/layout";
import { allSpellTemplates, allTemplates, builtinSpellTemplates, isBuiltinTemplate, normalizeTemplate, spellTemplateFor, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const [T2024, T2014, COMPACT] = builtinSpellTemplates();
const sp = (fm: Record<string, unknown>, name = "Conjuro") => readSpell({ spell: "dnd5e-2024", ...fm }, name);
/** Los valores de un campo con una plantilla: «etiqueta: valor». */
const val = (fm: Record<string, unknown>, field: string, template: StatblockTemplate = T2024) => {
	const v = (spellValues(sp(fm), { template, catalog }) as Record<string, { label: string; value: string } | undefined>)[field];
	return v ? `${v.label}: ${v.value}` : undefined;
};

const fireball = {
	name: "Bola de Fuego",
	level: 3,
	school: "evocation",
	casting_time: { amount: 1, unit: "action" },
	range: { type: "distance", amount: 150 },
	components: ["v", "s", "m"],
	materials: [{ text: "una bola de guano de murciélago y azufre" }],
	duration: { type: "instant" },
	description: "Un destello brillante…",
	higher_level: "El daño aumenta en 1d6…",
	damage: [{ parts: [{ dice: "8d6", type: "fire", per_level: "1d6" }] }],
	source: "XPHB",
	page: 274,
};

// ---------- Línea de nivel ----------
t("línea de nivel: nivel, truco, ritual y en ordinal (igual en español)", [
	levelLine(sp(fireball)),
	levelLine(sp({ level: 0, school: "evocation" })),
	levelLine(sp({ level: 1, school: "divination", ritual: true }), { withRitual: true }),
	levelLine(sp({ level: 1, school: "divination", ritual: true }), { ordinal: true }),
	levelLine(sp({ level: 2 })),
	levelLine(sp({ school: "illusion" })),
], ["Evocación de nivel 3", "Truco de evocación", "Adivinación de nivel 1 (ritual)", "Adivinación de nivel 1", "Nivel 2", "Ilusión"]);

// ---------- Las líneas de D&D 2024 ----------
t("Bola de Fuego con D&D 2024", ["castingTime", "range", "components", "duration"].map((f) => val(fireball, f)), [
	"Tiempo de lanzamiento: Acción",
	"Alcance: 150 pies",
	"Componentes: V, S, M (una bola de guano de murciélago y azufre)",
	"Duración: Instantánea",
]);
t("con D&D 2014: «1 Acción»; en la Compacta, el libro", [val(fireball, "castingTime", T2014), val(fireball, "book", COMPACT)], ["Tiempo de lanzamiento: 1 Acción", "Libro: XPHB, p. 274"]);
t("tiempo: ritual en 2024 y no en 2014; dos tiempos con «u»; minutos siempre con número", [
	val({ casting_time: { unit: "action" }, ritual: true }, "castingTime"),
	val({ casting_time: { unit: "action" }, ritual: true }, "castingTime", T2014),
	val({ casting_time: [{ unit: "action" }, { amount: 8, unit: "hour" }] }, "castingTime"),
	val({ casting_time: { amount: 10, unit: "minute" } }, "castingTime"),
], ["Tiempo de lanzamiento: Acción o Ritual", "Tiempo de lanzamiento: 1 Acción", "Tiempo de lanzamiento: Acción u 8 horas", "Tiempo de lanzamiento: 10 minutos"]);
t("desencadenante detrás de la reacción (y en su campo)", [
	val({ casting_time: { unit: "reaction" }, trigger: "que realizas cuando tú caes" }, "castingTime"),
	val({ trigger: "que realizas cuando tú caes" }, "trigger"),
], ["Tiempo de lanzamiento: Reacción, que realizas cuando tú caes", "Desencadenante: que realizas cuando tú caes"]);
t("alcance: Personal con el área; en millas; Toque", [
	val({ range: { type: "self" }, area: { shape: "sphere", size: 30 } }, "range"),
	val({ range: { type: "self" }, area: { shape: "line", size: 100, width: 5 } }, "range"),
	val({ range: { type: "distance", amount: 1, unit: "miles" } }, "range"),
	val({ range: { type: "distance", amount: 500, unit: "miles" } }, "range"),
	val({ range: { type: "touch" }, area: { shape: "cone", size: 15 } }, "range"),
], ["Alcance: Personal (esfera de 30 pies de radio)", "Alcance: Personal (línea de 100 pies de largo y 5 pies de ancho)", "Alcance: 1 milla", "Alcance: 500 millas", "Alcance: Toque"]);
t("área suelta, con mayúscula; en millas con decimales", [val({ area: { shape: "cone", size: 60 } }, "area"), val({ area: { shape: "cylinder", size: 0.5, unit: "miles" } }, "area")], [
	"Área: Cono de 60 pies",
	"Área: Cilindro de 0,5 millas de radio",
]);
t("con metros y los pies de la plantilla", [
	val({ range: { type: "distance", amount: 60 } }, "range", { ...T2024, alsoUnits: ["meters"] }),
	val({ range: { type: "self" }, area: { shape: "cone", size: 60 } }, "range", { ...T2024, feet: "symbol" }),
], ["Alcance: 60 pies (18 m)", "Alcance: Personal (cono de 60')"]);
t("componentes sin materiales escritos y sin M", [val({ components: ["v", "s"], materials: ["una pluma"] }, "components"), val({ components: ["m"] }, "components")], ["Componentes: V, S", "Componentes: M"]);
t("duraciones", [
	{ type: "timed", amount: 1, unit: "minute" },
	{ type: "timed", amount: 10, unit: "minute", concentration: true },
	{ type: "timed", amount: 8, unit: "hour", up_to: true },
	{ type: "timed", concentration: true },
	{ type: "permanent", ends: ["dispel", "trigger"] },
	{ type: "permanent", ends: ["dispel"] },
	{ type: "special" },
].map((duration) => val({ duration }, "duration")), [
	"Duración: 1 minuto",
	"Duración: Concentración, hasta 10 minutos",
	"Duración: Hasta 8 horas",
	"Duración: Concentración",
	"Duración: Hasta que se disipe o se desencadene",
	"Duración: Hasta que se disipe",
	"Duración: Especial",
]);

// ---------- Los demás campos ----------
t("nivel, escuela, ritual y concentración", [val({ level: 0 }, "level"), val(fireball, "school"), val({ ritual: true }, "ritual"), val({ ritual: false }, "ritual"), val({ duration: { type: "timed", concentration: true } }, "concentration")], [
	"Nivel: Truco",
	"Escuela: Evocación",
	"Ritual: Sí",
	undefined,
	"Concentración: Sí",
]);
t("ataque, salvación, daño y curación", [
	val({ attack: "both" }, "attack"),
	val({ save: ["str", "dex"] }, "save"),
	val({ damage: [{ parts: [{ type: "acid" }] }, { parts: [{ type: "cold" }] }] }, "damage"),
	val({ damage: [{ parts: [{ dice: "1d10", type: "force", mod: true }, { dice: "2d6", type: "radiant" }] }] }, "damage"),
	val({ damage: [{ parts: [{ dice: "10d6", bonus: 40, type: "force" }, { dice: "1d4", bonus: -1, mod: true }] }] }, "damage"),
	val({ damage: [{ parts: [{ dice: "1d4", bonus: 1, type: "force", count: 3 }] }, { parts: [{ dice: "2d6", type: "fire", count: 3 }] }] }, "damage"),
	val({ healing: { dice: "2d8", mod: true } }, "healing"),
	val({ healing: { dice: 70 } }, "healing"),
], [
	"Ataque: Cuerpo a cuerpo o a distancia",
	"Salvación: Fuerza o Destreza",
	"Daño: de ácido o de frío",
	"Daño: 1d10 + mod. de fuerza más 2d6 radiante",
	"Daño: 10d6 + 40 de fuerza más 1d4 − 1 + mod.",
	"Daño: 3 × (1d4 + 1) de fuerza o 3 × 2d6 de fuego",
	"Curación: 2d8 + mod.",
	"Curación: 70",
]);
t("condiciones como enlaces, origen y libro sin página", [val({ conditions: ["blinded"] }, "conditions"), val({ origin: ["Magia Arcana", "Magia Primal"] }, "origin"), val({ source: "PHB" }, "book")], [
	"Condiciones: {@condition blinded|Cegado}",
	"Origen mágico: Magia Arcana, Magia Primal",
	"Libro: PHB",
]);
const layout = spellLayout(sp(fireball), { template: T2024, catalog });
t("la maqueta: nombre, descripción, nivel superior y sin partes de statblock", [layout.name, layout.spell?.description, layout.spell?.higherLevel, layout.spell?.cantrip, layout.sections.length, layout.abilities], [
	"Bola de Fuego",
	"Un destello brillante…",
	"El daño aumenta en 1d6…",
	false,
	0,
	null,
]);

// ---------- En inglés ----------
setLocale("en");
t("en inglés: línea de nivel, en ordinal y truco", [levelLine(sp(fireball)), levelLine(sp(fireball), { ordinal: true }), levelLine(sp({ level: 0, school: "evocation" }))], ["Level 3 Evocation", "3rd-level Evocation", "Evocation Cantrip"]);
t("en inglés: líneas", [val(fireball, "castingTime"), val(fireball, "castingTime", T2014), val({ range: { type: "self" }, area: { shape: "emanation", size: 30 } }, "range"), val({ duration: { type: "timed", amount: 10, unit: "minute", concentration: true } }, "duration")], [
	"Casting Time: Action",
	"Casting Time: 1 action",
	"Range: Self (30-foot Emanation)",
	"Duration: Concentration, up to 10 minutes",
]);
t("en inglés: título de 2014 del nivel superior", [builtinSpellTemplates()[1].blocks.find((b) => b.type === "higherLevel")], [{ type: "higherLevel", title: "At Higher Levels", cantripTitle: "At Higher Levels" }]);
setLocale("es");

// ---------- Plantillas de conjuro ----------
const settings = (templates: StatblockTemplate[] = [], spellTemplate = "spell-dnd5e-2024") => ({ statblockTemplate: "dnd5e-2024", statblockTemplates: templates, spellTemplate });
const mine = normalizeTemplate({ name: "Mía", kind: "spell", blocks: [{ type: "levelLine", ordinal: true }, { type: "description" }, { type: "higherLevel", title: "Más" }, { type: "group", labelColumn: true, blocks: [{ type: "property", field: "castingTime", withNumber: true, withTrigger: false, withRitual: "x" }] }] }, "t1") as StatblockTemplate;
t("plantilla de conjuro leída: tipo, bloques y opciones nuevas", mine, {
	id: "t1",
	name: "Mía",
	columns: 1,
	blocks: [{ type: "levelLine", ordinal: true }, { type: "description" }, { type: "higherLevel", title: "Más" }, { type: "group", blocks: [{ type: "property", field: "castingTime", withNumber: true, withTrigger: false }], labelColumn: true }],
	kind: "spell",
});
const s = settings([mine, { id: "t2", name: "D&D 2024", columns: 1, blocks: [] }]);
t("las de conjuro y las de statblock, por separado", [allSpellTemplates(s).map((x) => x.name), allTemplates(s).map((x) => x.name)], [
	["D&D 2024", "D&D 2014", "Compacta", "Tarjeta", "Mía"],
	["D&D 2024", "D&D 2014", "Tarjeta", "Hoja de personaje 2024", "D&D 2024"],
]);
t("la de un conjuro: por nombre entre las de conjuro (la Tarjeta de conjuro, no la de statblock); si no, la de por defecto", [spellTemplateFor(s, "mía").id, spellTemplateFor(s, "Tarjeta").id, spellTemplateFor(settings([], "spell-compact"), undefined).id, spellTemplateFor(settings([], "nada"), undefined).id], [
	"t1",
	"spell-card",
	"spell-compact",
	"spell-dnd5e-2024",
]);
t("las de serie de conjuro no se pueden guardar como del usuario", [isBuiltinTemplate("spell-compact"), isBuiltinTemplate("t1")], [true, false]);

// ---------- Paso 4b: opciones nuevas y la Tarjeta ----------
{
	const CARD = builtinSpellTemplates()[3];
	const own = (blocks: StatblockTemplate["blocks"], over: Partial<StatblockTemplate> = {}): StatblockTemplate => ({ id: "o", name: "O", kind: "spell", columns: 1, blocks, ...over });
	const prop = (field: string, o: Record<string, unknown> = {}) => ({ type: "property" as const, field: field as "level", ...o });
	const mats = { components: ["v", "m"], materials: [{ text: "un diamante", cost: "300 gp", consumed: true }, { text: "una llama" }] };
	t("materiales: con el coste y con «se consume», cada uno por su cuenta", [
		val(mats, "materials", own([prop("materials")])),
		val(mats, "materials", own([prop("materials", { withCost: true })])),
		val(mats, "materials", own([prop("materials", { withCost: true, withConsumed: true })])),
		val(mats, "components", own([prop("materials", { withCost: true })])),
	], ["Material: un diamante, una llama", "Material: un diamante (300 po), una llama", "Material: un diamante (300 po, se consume), una llama", "Componentes: V, M (un diamante, una llama)"]);
	// Paso 8: el coste como se escribió o, con «Convertir el coste», en oro, plata y cobre.
	const mixed = { components: ["m"], materials: [{ text: "polvo", cost: "24 sp 2 cp" }] };
	t("materiales: el coste como se escribió o convertido (la Tarjeta de serie convierte)", [
		val(mixed, "materials", own([prop("materials", { withCost: true })])),
		val(mixed, "materials", own([prop("materials", { withCost: true, convertCost: true })])),
		JSON.stringify(CARD.blocks).includes('"convertCost":true'),
	], ["Material: polvo (24 pp, 2 pc)", "Material: polvo (2 po, 4 pp, 2 pc)", true]);
	t("alcance con el área abreviada (2026-12-06), con los pies de la plantilla", [
		val({ range: { type: "self" }, area: { shape: "line", size: 120, width: 5 } }, "range", own([prop("range", { shortArea: true })], { feet: "symbol" })),
		val({ range: { type: "self" }, area: { shape: "line", size: 120, width: 5 } }, "range", own([prop("range", { shortArea: true })])),
		val({ range: { type: "self" }, area: { shape: "cone", size: 60 } }, "range", own([prop("range", { shortArea: true })], { feet: "symbol", alsoUnits: ["meters"] })),
		val({ range: { type: "self" }, area: { shape: "sphere" } }, "range", own([prop("range", { shortArea: true })])),
		val({ range: { type: "self" }, area: { shape: "cone", size: 60 } }, "range", own([prop("range", { shortArea: true, rangeArea: "none" })])),
	], ["Alcance: Personal (línea 120'×5')", "Alcance: Personal (línea 120 pies × 5 pies)", "Alcance: Personal (cono 60' (18 m))", "Alcance: Personal (esfera)", "Alcance: Personal"]);
	t("alcance sin «Personal» (2026-12-06): solo el área, con mayúscula; sin área o con otro alcance, como siempre", [
		val({ range: { type: "self" }, area: { shape: "line", size: 120, width: 5 } }, "range", own([prop("range", { shortArea: true, withoutSelf: true })], { feet: "symbol" })),
		val({ range: { type: "self" }, area: { shape: "sphere", size: 30 } }, "range", own([prop("range", { withoutSelf: true })])),
		val({ range: { type: "self" } }, "range", own([prop("range", { withoutSelf: true })])),
		val({ range: { type: "self" }, area: { shape: "cone", size: 60 } }, "range", own([prop("range", { withoutSelf: true, rangeArea: "none" })])),
		val({ range: { type: "distance", amount: 60 }, area: { shape: "cone", size: 60 } }, "range", own([prop("range", { withoutSelf: true })])),
	], ["Alcance: Línea 120'×5'", "Alcance: Esfera de 30 pies de radio", "Alcance: Personal", "Alcance: Personal", "Alcance: 60 pies"]);
	t("duración sin «Concentración» (2026-12-06): solo el tiempo, sin «hasta»; sin tiempo, la palabra; sin concentración, como siempre", [
		val({ duration: { type: "timed", amount: 1, unit: "minute", concentration: true } }, "duration", own([prop("duration", { withoutConcentration: true })])),
		val({ duration: { type: "timed", concentration: true } }, "duration", own([prop("duration", { withoutConcentration: true })])),
		val({ duration: { type: "timed", amount: 8, unit: "hour", up_to: true } }, "duration", own([prop("duration", { withoutConcentration: true })])),
		val({ duration: { type: "timed", amount: 1, unit: "minute", concentration: true } }, "duration", own([prop("duration")])),
	], ["Duración: 1 minuto", "Duración: Concentración", "Duración: Hasta 8 horas", "Duración: Concentración, hasta 1 minuto"]);
	t("daño y curación con lo que sube: por nivel; en un truco, en los niveles 5, 11 y 17; con bono, con espacios", [
		val({ level: 3, damage: [{ parts: [{ dice: "8d6", type: "fire", per_level: "1d6" }] }] }, "damage", own([prop("damage", { withPerLevel: true })])),
		val({ level: 0, damage: [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d10" }] }] }, "damage", own([prop("damage", { withPerLevel: true })])),
		val({ level: 1, damage: [{ parts: [{ dice: "1d4", bonus: 1, type: "force", count: 3, per_level: "1d4+1" }] }] }, "damage", own([prop("damage", { withPerLevel: true })])),
		val({ level: 1, healing: { dice: "2d8", mod: true, per_level: "2d8" } }, "healing", own([prop("healing", { withPerLevel: true })])),
		val({ level: 3, damage: [{ parts: [{ dice: "8d6", type: "fire", per_level: "1d6" }] }] }, "damage"),
	], [
		"Daño: 8d6 de fuego (+1d6 por nivel)",
		"Daño: 1d10 de fuego (+1d10 en los niveles 5, 11 y 17)",
		"Daño: 3 × (1d4 + 1) de fuerza (+1d4 + 1 por nivel)",
		"Curación: 2d8 + mod. (+2d8 por nivel)",
		"Daño: 8d6 de fuego",
	]);
	const card = spellLayout(sp({ level: 1, ritual: false, casting_time: { amount: 1, unit: "reaction" }, components: ["v", "m"], duration: { type: "timed", amount: 1, unit: "minute", concentration: true } }), { template: CARD, catalog });
	t("Tarjeta: Casillas (letra y si lo es), componentes con círculos e icono de la reacción", [card.spell?.flags, card.spell?.components, card.spell?.castIcon, card.values.components?.parts], [
		{ ritual: { label: "R", on: false }, concentration: { label: "C", on: true } },
		[{ letter: "V", on: true }, { letter: "S", on: false }, { letter: "M", on: true }],
		{ key: "reactions", label: "Reacción" },
		{ main: "V, M" },
	]);
	t("Casillas con etiquetas largas: la palabra; minutos sin icono", [spellLayout(sp({ ritual: true, casting_time: { amount: 10, unit: "minute" } }), { template: T2024, catalog }).spell?.flags.ritual, spellLayout(sp({ casting_time: { amount: 10, unit: "minute" } }), { template: CARD, catalog }).spell?.castIcon], [
		{ label: "Ritual", on: true },
		undefined,
	]);
	t("Tarjeta: de serie, pies con «'», círculos y etiquetas cortas", [CARD.id, CARD.name, CARD.feet, CARD.longLabels, CARD.appearance?.counters, isBuiltinTemplate("spell-card")], ["spell-card", "Tarjeta", "symbol", false, "circle", true]);
	const raw = { name: "R", kind: "spell", blocks: [{ type: "group", boxed: true, blocks: [prop("ritual", { style: "check", withIcon: "x" }), prop("castingTime", { withIcon: true }), prop("components", { withCircles: true }), prop("materials", { withCost: true, withConsumed: true }), prop("damage", { withPerLevel: true })] }, { type: "description", lineAfter: true }] };
	t("leer: las opciones nuevas", normalizeTemplate(raw, "r")?.blocks, [
		{ type: "group", blocks: [prop("ritual", { style: "check" }), prop("castingTime", { withIcon: true }), prop("components", { withCircles: true }), prop("materials", { withCost: true, withConsumed: true }), prop("damage", { withPerLevel: true })], boxed: true },
		{ type: "description", lineAfter: true },
	]);
}

// 2026-12-06 (prueba del paso 5): sin M, los materiales no se dibujan (lo escrito se conserva); «Ocultar si está vacío»
// desactivado (la cabecera de las Tarjetas) escribe «—», como en los statblocks.
{
	const card = builtinSpellTemplates().find((x) => x.id === "spell-card") as StatblockTemplate;
	const prop = (field: string, extra: Record<string, unknown>) => ({ ...T2024, blocks: [{ type: "property" as const, field: field as "range", ...extra }] });
	t(
		"materiales: solo con M",
		[val({ components: ["v", "m"], materials: [{ text: "un rubí" }] }, "materials", card), val({ components: ["v"], materials: [{ text: "un rubí" }] }, "materials", card)],
		["Material: un rubí", undefined],
	);
	t("hideEmpty: false, «—»; con su texto, el texto; por defecto, nada (paso 11c.3i1, C21)", [val({}, "range", prop("range", { hideEmpty: false })), val({}, "range", prop("range", { hideEmpty: false, ifMissing: "Ninguno" })), val({}, "range", prop("range", {}))], [
		"Alcance: —",
		"Alcance: Ninguno",
		undefined,
	]);
	t("la cabecera de la Tarjeta: sin ocultar lo vacío", ["level", "range", "castingTime", "components", "duration"].map((f) => val({}, f, card)), [
		"Nivel: —",
		"Alcance: —",
		"Lanzamiento: —",
		"Componentes: —",
		"Duración: —",
	]);
}
