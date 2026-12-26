// 1.8, paso 1: el formato de las notas de conjuro (maqueta final de conjuros, sección 1) y el coste en monedas.
import { setTranslateContent, TC, TranslationKey } from "../src/i18n";
import { isSpell, readSpell } from "../src/spells/data";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

// ---------- Leer la nota ----------
const heatMetal = readSpell(
	{
		spell: "dnd5e-2024",
		name: "Calentar Metal",
		level: 2,
		school: "Transmutation",
		casting_time: { amount: 1, unit: "action" },
		range: { type: "distance", amount: 60, unit: "feet" },
		components: ["v", "s", "m"],
		materials: [{ text: "un trozo de hierro y una llama" }],
		duration: { type: "timed", amount: 1, unit: "minute", concentration: true },
		description: "Elige un objeto…\n",
		higher_level: "El daño aumenta en 1d8…",
		save: ["con"],
		damage: [{ parts: [{ dice: "2d8", type: "Fire", per_level: "1d8" }] }],
		origin: ["Magia Arcana"],
		source: "XPHB",
		page: 284,
	},
	"Nota",
);
t("Calentar Metal, completo", heatMetal, {
	system: "dnd5e-2024",
	name: "Calentar Metal",
	level: 2,
	school: "transmutation",
	ritual: false,
	casting_time: [{ amount: 1, unit: "action" }],
	range: { type: "distance", amount: 60, unit: "feet" },
	components: ["v", "s", "m"],
	materials: [{ text: "un trozo de hierro y una llama" }],
	duration: { type: "timed", amount: 1, unit: "minute", concentration: true },
	description: "Elige un objeto…",
	higher_level: "El daño aumenta en 1d8…",
	save: ["con"],
	damage: [{ parts: [{ dice: "2d8", type: "fire", per_level: "1d8" }] }],
	healing: [],
	conditions: [],
	origin: ["Magia Arcana"],
	source: "XPHB",
	page: 284,
});

const empty = readSpell({ spell: "dnd5e-2014" }, "Bola de Fuego");
t("vacío: el nombre de la nota y las listas vacías", [empty.name, empty.level, empty.casting_time, empty.components, empty.damage, empty.description], ["Bola de Fuego", undefined, [], [], [], ""]);
t("es conjuro si tiene `spell`", [isSpell({ spell: "dnd5e-2024" }), isSpell({ statblock: "dnd5e-2024" }), isSpell(null)], [true, false, false]);

// ---------- Cada campo ----------
const r = (fm: Record<string, unknown>) => readSpell({ spell: "dnd5e-2024", ...fm }, "X");
t("nivel: de 0 a 9, entero", [r({ level: 0 }).level, r({ level: "3" }).level, r({ level: 10 }).level, r({ level: 1.5 }).level], [0, 3, undefined, undefined]);
t(
	"tiempos de lanzamiento sin máximo (paso 11c.3f; antes, dos)",
	r({ casting_time: [{ amount: 1, unit: "action" }, { amount: 8, unit: "hour" }, { amount: 1, unit: "minute" }] }).casting_time,
	[{ amount: 1, unit: "action" }, { amount: 8, unit: "hour" }, { amount: 1, unit: "minute" }],
);
t("tiempo sin cantidad y unidad que no existe", [r({ casting_time: { unit: "bonus_action" } }).casting_time, r({ casting_time: { amount: 1, unit: "turn" } }).casting_time], [[{ amount: 1, unit: "bonus_action" }], []]);
t("alcance: sin número fuera de Distancia; Distancia en pies por defecto o en millas", [r({ range: { type: "self", amount: 5 } }).range, r({ range: { type: "distance", amount: 150 } }).range, r({ range: { type: "distance", amount: 1, unit: "miles" } }).range], [
	{ type: "self" },
	{ type: "distance", amount: 150, unit: "feet" },
	{ type: "distance", amount: 1, unit: "miles" },
]);
t("área: forma de 2024, en millas con decimales; una forma que no existe, nada", [r({ area: { shape: "emanation", size: 0.5, unit: "miles" } }).area, r({ area: { shape: "cone", size: 60 } }).area, r({ area: { shape: "radius", size: 10 } }).area], [
	{ shape: "emanation", size: 0.5, unit: "miles" },
	{ shape: "cone", size: 60 },
	undefined,
]);
t("componentes en su orden, sin repetir ni los que no existen", r({ components: ["M", "v", "x", "v"] }).components, ["v", "m"]);
t(
	"materiales: requerido; en las notas de antes, con coste (no cero) o consumido; un texto suelto; sin texto, fuera",
	r({ materials: [{ text: "un diamante", required: true }, "una pluma", { cost: 5 }, { text: "incienso", cost: 25 }, { text: "polvo", cost: "24 sp 2 cp" }, { text: "nada", cost: 0 }, { text: "sangre", consumed: true }] }).materials,
	[{ text: "un diamante", required: true }, { text: "una pluma" }, { text: "incienso", required: true }, { text: "polvo", required: true }, { text: "nada" }, { text: "sangre", required: true }],
);
t(
	"duración: con concentración el «hasta» no se guarda aparte; sin ella, sí; concentración sin tiempo",
	[r({ duration: { type: "timed", amount: 1, unit: "minute", concentration: true, up_to: true } }).duration, r({ duration: { type: "timed", amount: 8, unit: "hour", up_to: true } }).duration, r({ duration: { type: "timed", concentration: true } }).duration],
	[{ type: "timed", amount: 1, unit: "minute", concentration: true }, { type: "timed", amount: 8, unit: "hour", up_to: true }, { type: "timed", concentration: true }],
);
t("duración permanente: hasta que se disipe o se desencadene; instantánea", [r({ duration: { type: "permanent", ends: ["trigger", "dispel"] } }).duration, r({ duration: { type: "instant", amount: 3 } }).duration], [
	{ type: "permanent", ends: ["dispel", "trigger"] },
	{ type: "instant" },
]);
t("ataque: cuerpo a cuerpo, a distancia o ambos", [r({ attack: "ranged" }).attack, r({ attack: "both" }).attack, r({ attack: "spell" }).attack], ["ranged", "both", undefined]);
t("salvación o prueba: características y habilidades por su id, en minúsculas; otro texto, tal cual (paso 11c.3f)", r({ save: ["DEX", "wis", "History", "luck", "dex"] }).save, ["dex", "wis", "history", "luck"]);
t(
	"daño: opciones con «o», solo el tipo (importado), +caract. y lo que sube; sin dados ni tipo, fuera",
	r({ damage: [{ parts: [{ type: "acid" }] }, { parts: [{ type: "cold" }] }, { parts: [{ dice: "1d10", type: "force", mod: true }, { dice: "x" }] }] }).damage,
	[{ parts: [{ type: "acid" }] }, { parts: [{ type: "cold" }] }, { parts: [{ dice: "1d10", type: "force", mod: true }] }],
);
t(
	"daño: el bono, en «dice» («10d6 + 40») o en «bonus», se suman; sin dados, ninguno",
	r({ damage: [{ parts: [{ dice: "10d6 + 40", type: "force" }, { dice: "1d6", bonus: 2 }, { dice: "2d4−1", bonus: "3" }, { bonus: 5, type: "fire" }] }] }).damage,
	[{ parts: [{ dice: "10d6", bonus: 40, type: "force" }, { dice: "1d6", bonus: 2 }, { dice: "2d4", bonus: 2 }, { type: "fire" }] }],
);
t(
	"daño: las veces (2 o más, solo con dados) y lo que sube con bono",
	r({ damage: [{ parts: [{ dice: "1d4", bonus: 1, type: "force", count: 3, per_level: "1d4 + 1" }, { dice: "1d6", count: 1 }, { type: "fire", count: 2 }, { dice: "2d6", count: 2.5, per_level: "x" }] }] }).damage,
	[{ parts: [{ dice: "1d4", bonus: 1, type: "force", count: 3, per_level: "1d4+1" }, { dice: "1d6" }, { type: "fire" }, { dice: "2d6" }] }],
);
t("curación: dados o número, +caract. y lo que sube; vacía, nada", [r({ healing: { dice: "2d8", mod: true, per_level: "2d8" } }).healing, r({ healing: { dice: 70, per_level: 10 } }).healing, r({ healing: {} }).healing], [
	[{ parts: [{ dice: "2d8", mod: true, per_level: "2d8" }] }],
	[{ parts: [{ dice: "70", per_level: "10" }] }],
	[],
]);
t("ritual, condiciones, origen y página", [r({ ritual: true }).ritual, r({ conditions: ["blinded"] }).conditions, r({ origin: "Magia Primal" }).origin, r({ page: "12a" }).page], [true, ["blinded"], ["Magia Primal"], "12a"]);
