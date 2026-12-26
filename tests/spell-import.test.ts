// 1.8, paso 3: importar conjuros (spells/import5e.ts; maqueta final de conjuros, sección 7).
import { readSpell } from "../src/spells/data";
import { convertSpell, isSpellJson, spellDuplicate } from "../src/spells/import5e";
import { t } from "./helpers";

const base = { source: "XPHB", page: 1, level: 1, school: "V", time: [{ number: 1, unit: "action" }], range: { type: "point", distance: { type: "feet", amount: 60 } }, components: { v: true }, duration: [{ type: "instant" }], entries: ["Texto."] };
const conv = (o: Record<string, unknown>) => convertSpell({ ...base, name: "Prueba", ...o }).data;

const fireball = convertSpell({
	name: "Fireball",
	source: "XPHB",
	page: 274,
	srd52: true,
	level: 3,
	school: "V",
	time: [{ number: 1, unit: "action" }],
	range: { type: "point", distance: { type: "feet", amount: 150 } },
	components: { v: true, s: true, m: "a ball of bat guano and sulfur" },
	duration: [{ type: "instant" }],
	entries: ["Each creature in a 20-foot-radius {@variantrule Sphere [Area of Effect]|XPHB|Sphere} makes a Dexterity saving throw, taking {@damage 8d6} Fire damage on a failed save."],
	entriesHigherLevel: [{ type: "entries", name: "Using a Higher-Level Spell Slot", entries: ["The damage increases by {@scaledamage 8d6|3-9|1d6} for each spell slot level above 3."] }],
	damageInflict: ["fire"],
	savingThrow: ["dexterity"],
	miscTags: ["OBJ"],
});
t("Bola de Fuego: todas las propiedades, en su orden", [Object.keys(fireball.data), fireball.data], [
	["spell", "name", "level", "school", "casting_time", "range", "area", "components", "materials", "duration", "description", "higher_level", "save", "damage", "source", "page"],
	{
		spell: "dnd5e-2024",
		name: "Fireball",
		level: 3,
		school: "evocation",
		casting_time: { amount: 1, unit: "action" },
		range: { type: "distance", amount: 150, unit: "feet" },
		area: { shape: "sphere", size: 20 },
		components: ["v", "s", "m"],
		materials: [{ text: "a ball of bat guano and sulfur" }],
		duration: { type: "instant" },
		description: "Each creature in a 20-foot-radius Sphere makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save.",
		higher_level: "The damage increases by 1d6 for each spell slot level above 3.",
		save: ["dex"],
		damage: [{ parts: [{ dice: "8d6", type: "fire", per_level: "1d6" }] }],
		source: "XPHB",
		page: 274,
	},
]);
t("se vuelve a leer igual", readSpell(fireball.data, "x").damage, fireball.data.damage);
t("es conjuro: nombre, nivel y escuela", [isSpellJson(base), isSpellJson({ ...base, name: "X" }), isSpellJson({ name: "X", level: 1 })], [false, true, false]);
t("PHB es de 2014", conv({ source: "PHB" }).spell, "dnd5e-2014");

// ---------- Tiempo, alcance, área y duración ----------
t("dos tiempos (Crecimiento Vegetal) y la acción adicional con desencadenante", [
	conv({ time: [{ number: 1, unit: "action", note: "Overgrowth" }, { number: 8, unit: "hour", note: "Enrichment" }] }).casting_time,
	[conv({ time: [{ number: 1, unit: "bonus", condition: "which you take after hitting a target with an {@variantrule Unarmed Strike|XPHB}" }] })].map((d) => [d.casting_time, d.trigger])[0],
], [
	[{ amount: 1, unit: "action" }, { amount: 8, unit: "hour" }],
	[{ amount: 1, unit: "bonus_action" }, "which you take after hitting a target with an Unarmed Strike"],
]);
t("alcances", ["self", "touch", "sight", "unlimited"].map((type) => conv({ range: { type: "point", distance: { type } } }).range), [{ type: "self" }, { type: "touch" }, { type: "sight" }, { type: "unlimited" }]);
t("alcance en millas y especial", [conv({ range: { type: "point", distance: { type: "miles", amount: 1 } } }).range, conv({ range: { type: "special" } }).range], [{ type: "distance", amount: 1, unit: "miles" }, { type: "special" }]);
t("área: Personal (…); radio y semiesfera, emanación; millas; ancho de la línea del texto", [
	[conv({ range: { type: "cone", distance: { type: "feet", amount: 15 } } })].map((d) => [d.range, d.area])[0],
	conv({ range: { type: "radius", distance: { type: "feet", amount: 10 } } }).area,
	conv({ range: { type: "hemisphere", distance: { type: "feet", amount: 10 } } }).area,
	conv({ range: { type: "sphere", distance: { type: "miles", amount: 5 } } }).area,
	conv({ range: { type: "line", distance: { type: "feet", amount: 100 } }, entries: ["A 100-foot-long, 5-foot-wide Line."] }).area,
	conv({ range: { type: "line", distance: { type: "feet", amount: 60 } }, entries: ["a line 60 feet long and 10 feet wide"] }).area,
], [
	[{ type: "self" }, { shape: "cone", size: 15 }],
	{ shape: "emanation", size: 10 },
	{ shape: "emanation", size: 10 },
	{ shape: "sphere", size: 5, unit: "miles" },
	{ shape: "line", size: 100, width: 5 },
	{ shape: "line", size: 60, width: 10 },
]);
t("duraciones: concentración, «hasta» sin ella, permanente", [
	conv({ duration: [{ type: "timed", duration: { type: "minute", amount: 10 }, concentration: true }] }).duration,
	conv({ duration: [{ type: "timed", duration: { type: "hour", amount: 1, upTo: true } }] }).duration,
	conv({ duration: [{ type: "permanent", ends: ["dispel", "trigger"] }] }).duration,
	conv({ duration: [{ type: "special" }] }).duration,
], [{ type: "timed", amount: 10, unit: "minute", concentration: true }, { type: "timed", amount: 1, unit: "hour", up_to: true }, { type: "permanent", ends: ["dispel", "trigger"] }, { type: "special" }]);

// ---------- Componentes, texto y efectos ----------
t("materiales: requerido, con coste o si se consume («optional» no)", [
	conv({ components: { v: true, m: { text: "a diamond worth 300+ GP, which the spell consumes", cost: 30000, consume: true } } }).materials,
	conv({ components: { m: { text: "incense worth 25+ GP", cost: 2500, consume: "optional" } } }).materials,
], [[{ text: "a diamond worth 300+ GP, which the spell consumes", required: true }], [{ text: "incense worth 25+ GP", required: true }]]);
t("ritual, ataque, salvación y condiciones", [conv({ meta: { ritual: true } }).ritual, conv({ spellAttack: ["M"] }).attack, conv({ spellAttack: ["R", "M"] }).attack, conv({ savingThrow: ["wisdom", "strength"] }).save, conv({ conditionInflict: ["blinded"] }).conditions], [
	true,
	"melee",
	"both",
	["str", "wis"],
	["blinded"],
]);
t("Concentración como condición; nivel superior sin su título", [
	conv({ entries: ["You lose {@status concentration||Concentration}."] }).description,
	conv({ entriesHigherLevel: [{ type: "entries", name: "Cantrip Upgrade", entries: ["The damage increases by {@damage 1d10}."] }] }).higher_level,
], ["You lose {@condition Concentration}.", "The damage increases by 1d10."]);
t("daño: dos con dados, «más»; de un tipo elegido, los tipos en una parte; +caract. delante o detrás del tipo", [
	conv({ damageInflict: ["bludgeoning", "cold"], entries: ["takes {@damage 2d10} Bludgeoning damage and {@damage 4d6} Cold damage"] }).damage,
	conv({ damageInflict: ["acid", "cold"], entries: ["takes {@damage 3d8} damage of the chosen type"] }).damage,
	conv({ damageInflict: ["force"], entries: ["the target takes Force damage equal to {@damage 1d8} plus your spellcasting ability modifier"] }).damage,
	conv({ damageInflict: ["force"], entries: ["takes {@damage 2d6} + your spellcasting ability modifier force damage"] }).damage,
], [
	[{ parts: [{ dice: "2d10", type: "bludgeoning" }, { dice: "4d6", type: "cold" }] }],
	[{ parts: [{ dice: "3d8", type: ["acid", "cold"] }] }],
	[{ parts: [{ dice: "1d8", type: "force", mod: true }] }],
	[{ parts: [{ dice: "2d6", type: "force", mod: true }] }],
]);
t("daño: con un bono (Desintegrar), dados y bono; varios aumentos, el de sus dados; truco con scalingLevelDice", [
	conv({ damageInflict: ["force"], entries: ["takes {@damage 10d6 + 40} Force damage"] }).damage,
	conv({ damageInflict: ["cold"], entries: ["{@damage 10d6} Cold damage or {@damage 5d6} Cold damage"], entriesHigherLevel: ["{@scaledamage 10d6|6-9|2d6} and {@scaledamage 5d6|6-9|1d6}"] }).damage,
	conv({ level: 0, damageInflict: ["fire"], entries: ["takes {@damage 1d10} Fire damage"], scalingLevelDice: { label: "Fire damage", scaling: { 1: "1d10", 5: "2d10", 11: "3d10", 17: "4d10" } } }).damage,
], [[{ parts: [{ dice: "10d6", bonus: 40, type: "force" }] }], [{ parts: [{ dice: "10d6", type: "cold", per_level: "2d6" }] }], [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d10" }] }]]);
t("varios dardos o rayos iguales y uno más por nivel: las veces y «x1» como lo que sube; sin «uno más», nada", [
	conv({ damageInflict: ["force"], entries: ["You create three glowing darts of magical force. Each dart strikes a creature, dealing {@damage 1d4 + 1} Force damage."], entriesHigherLevel: ["The spell creates one more dart for each spell slot level above 1."] }).damage,
	conv({ damageInflict: ["fire"], entries: ["You hurl three fiery rays. Each ray deals {@damage 2d6} Fire damage."], entriesHigherLevel: ["You create one additional ray for each spell slot level above 2."] }).damage,
	conv({ damageInflict: ["lightning"], entries: ["Three bolts then leap. A target takes {@damage 10d8} Lightning damage."], entriesHigherLevel: ["One additional bolt leaps."] }).damage,
], [
	[{ parts: [{ dice: "1d4", bonus: 1, type: "force", count: 3, per_level: "x1" }] }],
	[{ parts: [{ dice: "2d6", type: "fire", count: 3, per_level: "x1" }] }],
	[{ parts: [{ dice: "10d8", type: "lightning" }] }],
]);
t("curación: de scaledice, con +caract.; un número; sin curar (Dormir de 2014), nada", [
	conv({ entries: ["A creature regains a number of {@variantrule Hit Points|XPHB} equal to {@dice 2d8} plus your spellcasting ability modifier."], entriesHigherLevel: ["The healing increases by {@scaledice 2d8|1-9|2d8} for each spell slot level above 1."] }).healing,
	conv({ entries: ["restoring 70 {@variantrule Hit Points|XPHB}."], entriesHigherLevel: ["The healing increases by {@scaledice 70|6-9|10}."] }).healing,
	conv({ entries: ["Roll {@dice 5d8}; the total is how many hit points of creatures this spell can affect."], entriesHigherLevel: ["roll an additional {@scaledice 5d8|1-9|2d8}"] }).healing,
], [[{ parts: [{ dice: "2d8", mod: true, per_level: "2d8" }] }], [{ parts: [{ dice: 70, per_level: 10 }] }], undefined]);

// Revisión del paso 8: la nota que ya tiene el conjuro, para preguntar antes de importarlo otra vez.
{
	const notes: Record<string, string> = { Fireball: "PHB", "Fireball (XPHB)": "XPHB", Shield: "PHB", Light: "" };
	const dup = (name: string, source: string) => spellDuplicate((n) => (n in notes ? n : null), (n) => notes[n], name, source);
	t(
		"spellDuplicate: mismo libro, la del nombre; otro libro, la del nombre con el libro (si está); sin nota o sin libro",
		[dup("Fireball", "PHB"), dup("Fireball", "XPHB"), dup("Shield", "XPHB"), dup("Missile", "XPHB"), dup("Light", "XPHB")],
		["Fireball", "Fireball (XPHB)", null, null, "Light"],
	);
}

// La traducción al español de los JSON (2026-12-06): lo que sale del texto se lee igual que en inglés.
const es = (o: Record<string, unknown>) => conv(o);
t("español: los dados del daño", es({ entries: ["Cada criatura recibe {@damage 8d6} de daño de fuego si falla."], damageInflict: ["fire"] }).damage, [{ parts: [{ dice: "8d6", type: "fire" }] }]);
t("español: daño sin «de» y con bono", es({ entries: ["Recibe {@damage 10d6 + 40} de daño necrótico."], damageInflict: ["necrotic"] }).damage, [{ parts: [{ dice: "10d6", bonus: 40, type: "necrotic" }] }]);
t("español: daño con el modificador", es({ entries: ["El objetivo recibe {@damage 1d8} de daño de fuerza + tu modificador por característica de lanzamiento de conjuros."], damageInflict: ["force"] }).damage, [{ parts: [{ dice: "1d8", type: "force", mod: true }] }]);
t("español: «daño … igual a»", es({ entries: ["Recibe daño contundente igual a {@damage 2d6} más tu modificador por característica de lanzamiento de conjuros."], damageInflict: ["bludgeoning"] }).damage, [{ parts: [{ dice: "2d6", type: "bludgeoning", mod: true }] }]);
t("español: «de fuerza» no vale por «de fuego»", es({ entries: ["Recibe {@damage 2d6} de daño de fuerza."], damageInflict: ["fire"] }).damage, [{ parts: [{ type: "fire" }] }]);
t(
	"español: dardos, con uno más por nivel",
	es({ entries: ["Creas tres dardos brillantes de fuerza mágica. Cada dardo inflige {@damage 1d4 + 1} de daño de fuerza."], entriesHigherLevel: [{ type: "entries", name: "x", entries: ["El conjuro crea un dardo más por cada nivel de espacio por encima de 1."] }], damageInflict: ["force"] }).damage,
	[{ parts: [{ dice: "1d4", bonus: 1, type: "force", count: 3, per_level: "x1" }] }],
);
t(
	"español: la curación con el modificador",
	es({ entries: ["Una criatura recupera una cantidad de puntos de golpe igual a {@dice 2d8} + tu modificador por característica de lanzamiento de conjuros."], entriesHigherLevel: [{ type: "entries", name: "x", entries: ["La curación aumenta en {@scaledice 2d8|1-9|2d8} por cada nivel."] }] }).healing,
	[{ parts: [{ dice: "2d8", mod: true, per_level: "2d8" }] }],
);
t("español: el ancho de una línea", es({ range: { type: "line", distance: { type: "feet", amount: 100 } }, entries: ["Una línea de 100 pies de largo y 5 pies de ancho."] }).area, { shape: "line", size: 100, width: 5 });
t("español: una lista de tipos a elegir, en una parte", es({ entries: ["Recibe {@damage 5d8} de daño de ácido, frío, fuego, relámpago o trueno."], damageInflict: ["acid", "cold"] }).damage, [{ parts: [{ dice: "5d8", type: ["acid", "cold"] }] }]);
t("español: «o la mitad» tras el tipo no es una lista", es({ entries: ["Recibe {@damage 8d6} de daño de fuego, o la mitad del daño si la supera."], damageInflict: ["fire"] }).damage, [{ parts: [{ dice: "8d6", type: "fire" }] }]);
t(
	"{@filter} y {@classFeature}: su primer texto, no la tercera parte",
	conv({ entries: ["A {@filter beast of challenge rating 2 or lower|bestiary|challenge rating=[&0;&2]|type=beast} and {@classFeature Divine Sense|Paladin|PHB|1}."] }).description,
	"A beast of challenge rating 2 or lower and Divine Sense.",
);
t(
	"{@classFeature} y {@subclassFeature}: su texto propio o su nombre",
	conv({ entries: ["{@classFeature Rage|Barbarian||1||raging}, {@subclassFeature Frenzy|Barbarian|XPHB|Berserker|XPHB|3} y {@subclassFeature Frenzy|Barbarian|XPHB|Berserker|XPHB|3||frenesí}."] }).description,
	"raging, Frenzy y frenesí.",
);
