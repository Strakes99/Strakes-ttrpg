// 1.11, paso 1d: lo que el importador saca del texto (spells/importText.ts), igual en inglés y en español.
import { readSpell } from "../src/spells/data";
import { convertSpell } from "../src/spells/import5e";
import { convertMonster } from "../src/statblock/import5e";
import { t } from "./helpers";

const base = { name: "Prueba", source: "XPHB", level: 1, school: "V", time: [{ number: 1, unit: "action" }], range: { type: "point", distance: { type: "feet", amount: 60 } }, components: { v: true }, duration: [{ type: "instant" }] };
const conv = (o: Record<string, unknown>) => convertSpell({ ...base, ...o }).data;
/** El campo `key`, en los dos idiomas y en español alternativo: el mismo resultado; y se vuelve a leer sin perder nada. */
function both(name: string, key: string, o: Record<string, unknown>, en: [unknown[], string?], es: [unknown[], string?], expected: unknown): void {
	const altText = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/de golpe/g, "de vida").replace(/conjuro/g, "hechizo")) as T;
	for (const [lang, [entries, higher]] of [["en", en], ["es", es], ["es-alt", altText(es)]] as const) {
		const data = conv({ ...o, entries, ...(higher ? { entriesHigherLevel: [{ type: "entries", name: "x", entries: [higher] }] } : {}) });
		t(`${name} (${lang})`, data[key], expected);
		if (expected) t(`${name}: se lee (${lang})`, !!(readSpell(data, "x") as unknown as Record<string, unknown>)[key], true);
	}
}
const MOD = "your spellcasting ability modifier";
const MOD_ES = "tu modificador por característica de lanzamiento de conjuros";

// ---------- Repeticiones ----------
both("haces por nivel del personaje", "damage", { level: 0, damageInflict: ["force"] },
	[["On a hit, the target takes {@damage 1d10} Force damage."], "The spell creates two beams at level 5, three beams at level 11, and four beams at level 17."],
	[["Si impacta, el objetivo recibe {@damage 1d10} de daño de fuerza."], "El conjuro crea dos haces en el nivel 5, tres haces en el nivel 11 y cuatro haces en el nivel 17."],
	[{ parts: [{ dice: "1d10", type: "force", per_level: "x1" }] }]);
both("una explosión más, empezando con una", "damage", { damageInflict: ["radiant"] },
	[["You unleash a blast. The target takes {@damage 2d10} Radiant damage."], "You create an additional blast for each spell slot level above 1."],
	[["Desatas una explosión. El objetivo recibe {@damage 2d10} de daño radiante."], "Creas una explosión adicional por cada nivel de espacio de conjuro por encima de 1."],
	[{ parts: [{ dice: "2d10", type: "radiant", per_level: "x1" }] }]);

// ---------- Tipos a elegir, opciones y sumas ----------
both("un tipo que se elige: todos en una parte", "damage", { damageInflict: ["acid", "cold"] },
	[["The target takes {@damage 3d8} damage of the chosen type."], "The damage increases by {@scaledamage 3d8|1-9|1d8} for each spell slot level above 1."],
	[["El objetivo recibe {@damage 3d8} de daño del tipo elegido."], "El daño aumenta en {@scaledamage 3d8|1-9|1d8} por cada nivel."],
	[{ parts: [{ dice: "3d8", type: ["acid", "cold"], per_level: "1d8" }] }]);
both("un daño más otro a elegir", "damage", { damageInflict: ["necrotic", "radiant", "thunder"] },
	[["A target takes {@damage 5d6} Thunder damage and {@damage 5d6} Radiant or Necrotic damage (your choice)."]],
	[["El objetivo recibe {@damage 5d6} de daño de trueno y {@damage 5d6} de daño radiante o necrótico (a tu elección)."]],
	[{ parts: [{ dice: "5d6", type: "thunder" }, { dice: "5d6", type: ["radiant", "necrotic"] }] }]);
both("«… igual a» con el modificador y dos tipos", "damage", { damageInflict: ["force", "radiant"] },
	[[`The target takes Force or Radiant damage (your choice) equal to {@damage 4d10} plus ${MOD}.`]],
	[[`El objetivo recibe daño de fuerza o radiante (a tu elección) igual a {@damage 4d10} más ${MOD_ES}.`]],
	[{ parts: [{ dice: "4d10", type: ["force", "radiant"], mod: true }] }]);
both("«o» entre dos daños: dos opciones, y suben las dos", "damage", { damageInflict: ["necrotic", "radiant"] },
	[["The creature takes {@damage 3d8} Radiant damage (if you are good or neutral) or {@damage 3d8} Necrotic damage (if you are evil)."], "The damage increases by {@scaledamage 3d8|3-9|1d8} for each level."],
	[["La criatura recibe {@damage 3d8} de daño radiante (si eres bueno o neutral) o {@damage 3d8} de daño necrótico (si eres malvado)."], "El daño aumenta en {@scaledamage 3d8|3-9|1d8} por cada nivel."],
	[{ parts: [{ dice: "3d8", type: "radiant", per_level: "1d8" }] }, { parts: [{ dice: "3d8", type: "necrotic", per_level: "1d8" }] }]);
const table = (rows: string[]) => ({ type: "table", rows: rows.map((r, i) => [String(i + 1), r]) });
both("cada fila de una tabla, una opción", "damage", { damageInflict: ["acid", "fire"] },
	[["Roll.", table(["{@damage 12d6} Fire damage.", "{@damage 12d6} Acid damage."])]],
	[["Tira.", table(["{@damage 12d6} de daño de fuego.", "{@damage 12d6} de daño de ácido."])]],
	[{ parts: [{ dice: "12d6", type: "fire" }] }, { parts: [{ dice: "12d6", type: "acid" }] }]);
both("los dos daños de una frase suben", "damage", { damageInflict: ["fire", "radiant"] },
	[["taking {@damage 5d6} Fire damage and {@damage 5d6} Radiant damage"], "The Fire damage and the Radiant damage increase by {@scaledamage 5d6|5-9|1d6} for each level."],
	[["recibe {@damage 5d6} de daño de fuego y {@damage 5d6} de daño radiante"], "El daño de fuego y el daño radiante aumentan en {@scaledamage 5d6|5-9|1d6} por cada nivel."],
	[{ parts: [{ dice: "5d6", type: "fire", per_level: "1d6" }, { dice: "5d6", type: "radiant", per_level: "1d6" }] }]);
both("si solo sube uno, a elegir, en el primero", "damage", { damageInflict: ["fire", "radiant"] },
	[["taking {@damage 4d6} fire damage and {@damage 4d6} radiant damage"], "The fire damage or the radiant damage (your choice) increases by {@scaledamage 4d6|5-9|1d6} for each level.".replace("the radiant", "radiant")],
	[["recibe {@damage 4d6} de daño de fuego y {@damage 4d6} de daño radiante"], "El daño de fuego o radiante (a tu elección) aumenta en {@scaledamage 4d6|5-9|1d6} por cada nivel."],
	[{ parts: [{ dice: "4d6", type: "fire", per_level: "1d6" }, { dice: "4d6", type: "radiant" }] }]);
const two = [{ scaling: { 1: "1d8", 5: "2d8" } }, { scaling: { 1: "1d12", 5: "2d12" } }];
both("«en su lugar»: otra opción del mismo tipo", "damage", { level: 0, damageInflict: ["necrotic"], scalingLevelDice: two },
	[["take {@damage 1d8} Necrotic damage. If the target is missing any of its Hit Points, it instead takes {@damage 1d12} Necrotic damage."]],
	[["recibe {@damage 1d8} de daño necrótico. Si le falta alguno de sus puntos de golpe, en su lugar recibe {@damage 1d12} de daño necrótico."]],
	[{ parts: [{ dice: "1d8", type: "necrotic", per_level: "1d8" }] }, { parts: [{ dice: "1d12", type: "necrotic", per_level: "1d12" }] }]);
both("un número fijo que sube; «al menos 25» no es un daño", "damage", { damageInflict: ["cold", "fire"] },
	[["The creature takes 5 Cold damage. It is destroyed if it takes at least 25 Fire damage."], "The Temporary Hit Points and the Cold damage both increase by 5 for each level."],
	[["La criatura recibe 5 de daño de frío. Es destruida si recibe al menos 25 de daño de fuego."], "Tanto los puntos de golpe temporales como el daño de frío aumentan en 5 por cada nivel."],
	[{ parts: [{ dice: 5, type: "cold", per_level: 5 }] }, { parts: [{ type: "fire" }] }]);
both("«aumenta a 2d4» no es lo que sube cada vez", "damage", { damageInflict: ["acid"] },
	[["deals an extra {@damage 1d4} damage of the chosen type"], "the extra damage increases to {@scaledamage 1d4|3-9|2d4}."],
	[["inflige {@damage 1d4} de daño adicional del tipo elegido"], "el daño adicional aumenta a {@scaledamage 1d4|3-9|2d4}."],
	[{ parts: [{ dice: "1d4", type: "acid" }] }]);

// ---------- Curación ----------
const HP = "{@variantrule Hit Points|XPHB}";
const PG = "{@variantrule Hit Points|XPHB|puntos de golpe}";
both("curación que no sube, con bono", "healing", {}, [[`A creature regains {@dice 4d8 + 15} ${HP}. It regains 1 ${HP} each turn.`]], [[`Una criatura recupera {@dice 4d8 + 15} ${PG}. Recupera 1 ${PG} cada turno.`]], [{ parts: [{ dice: "4d8", bonus: 15 }] }]);
both("PG temporales que suben", "healing", {}, [["You gain {@dice 2d4 + 4} Temporary Hit Points."], "You gain 5 additional Temporary Hit Points for each level."], [["Obtienes {@dice 2d4 + 4} puntos de golpe temporales."], "Obtienes 5 puntos de golpe temporales adicionales por cada nivel."], [{ parts: [{ type: "temp", dice: "2d4", bonus: 4, per_level: 5 }] }]);
both("PG temporales: solo el modificador", "healing", {}, [[`gains Temporary Hit Points equal to ${MOD} each turn.`]], [[`obtiene una cantidad de puntos de golpe temporales igual a ${MOD_ES} cada turno.`]], [{ parts: [{ type: "temp", mod: true }] }]);
both("PG máximos y actuales: las dos partes", "healing", {}, [["Each target's Hit Points maximum and current Hit Points increase by 5."], "Each target's Hit Points increase by 5 for each level."], [["Los puntos de golpe máximos y los puntos de golpe actuales de cada objetivo aumentan en 5."], "Los puntos de golpe de cada objetivo aumentan en 5 por cada nivel."], [{ parts: [{ type: "max", dice: 5, per_level: 5 }, { dice: 5, per_level: 5 }] }]);
both("solo PG máximos", "healing", {}, [["Its Hit Points maximum also increases by {@dice 2d10}, and it gains the same number of Hit Points."]], [["Sus puntos de golpe máximos también aumentan en {@dice 2d10}, y obtiene la misma cantidad."]], [{ parts: [{ type: "max", dice: "2d10" }] }]);
both("la mitad del daño", "healing", {}, [["you regain Hit Points equal to half the amount of Necrotic damage dealt."]], [["tú recuperas una cantidad de puntos de golpe igual a la mitad del daño necrótico causado."]], [{ parts: [{ dice: "half_damage" }] }]);
both("todos los PG", "healing", {}, [["The target regains all its Hit Points."]], [["El objetivo recupera todos sus puntos de golpe."]], [{ parts: [{ dice: "all_hp" }] }]);
both("no poder curarse no es curar", "healing", {}, [["The target can't regain Hit Points until your next turn."]], [["El objetivo no puede recuperar puntos de golpe hasta tu siguiente turno."]], undefined);

// ---------- Si la supera ----------
both("mitad del daño", "save_success", { savingThrow: ["dexterity"] }, [["taking {@damage 8d6} Fire damage on a failed save or half as much damage on a successful one."]], [["recibe {@damage 8d6} de daño de fuego si falla la tirada de salvación o la mitad del daño si la supera."]], "half");
both("sin decirlo, vacío", "save_success", { savingThrow: ["dexterity"] }, [["must succeed or take {@damage 1d8} damage."]], [["debe superarla o recibe {@damage 1d8} de daño."]], undefined);
both("la mitad si falla el ataque, no", "save_success", { savingThrow: ["dexterity"] }, [["takes {@damage 4d8} Lightning damage on a hit or half as much damage on a miss."]], [["recibe {@damage 4d8} de daño de relámpago si impacta o la mitad del daño si falla."]], undefined);

// ---------- Objetivos ----------
both("hasta tres, y uno más por nivel", "targets", {}, [["You bless up to three creatures within range."], "You can target one additional creature for each level."], [["Bendices hasta a tres criaturas dentro del alcance."], "Puedes elegir como objetivo a una criatura adicional por cada nivel."], { count: 3, what: "creature", per_level: 1 });
both("una voluntaria", "targets", {}, [["You touch a willing creature who isn't wearing armor."]], [["Tocas a una criatura voluntaria que no lleve armadura."]], { count: 1, what: "creature", willing: true });
both("varias voluntarias", "targets", {}, [["Up to ten willing creatures of your choice."]], [["Hasta diez criaturas voluntarias de tu elección."]], { count: 10, what: "creature", willing: true });
both("humanoides, solo lo que sube", "targets", {}, [["Choose a Humanoid."], "You can target one additional Humanoid for each level."], [["Elige a un humanoide."], "Puedes elegir como objetivo a un humanoide adicional por cada nivel."], { count: 1, what: "humanoid", per_level: 1 });
both("una criatura o un objeto, los que caben y los que se controlan: nada", "targets", {}, [["The target can be a willing creature. The space can hold up to eight creatures. It reasserts your control over up to four creatures you have animated."]], [["El objetivo puede ser una criatura voluntaria. Puede albergar hasta ocho criaturas. Reafirma tu control sobre hasta cuatro criaturas que hayas animado."]], undefined);

// ---------- Área ----------
both("cilindro con su alto", "area", {}, [["in a 10-foot-radius, 40-foot-high {@variantrule Cylinder [Area of Effect]|XPHB|Cylinder} centered on a point"]], [["en un cilindro de 10 pies de radio y 40 pies de alto centrado en un punto"]], { shape: "cylinder", size: 10, height: 40 });
both("con el alto delante", "area", {}, [["sleet falls in a 40-foot-tall, 20-foot-radius Cylinder"]], [["cae aguanieve en un cilindro de 40 pies de alto y 20 pies de radio"]], { shape: "cylinder", size: 20, height: 40 });
both("esfera «de niebla de 20 pies»", "area", {}, [["You create a 20-foot-radius Sphere of fog."]], [["Creas una esfera de niebla de 20 pies de radio."]], { shape: "sphere", size: 20 });
both("un trozo no cuenta", "area", {}, [["The webs fill a 20-foot Cube. Any 5-foot Cube of webs burns."]], [["Las telarañas llenan un cubo de 20 pies. Cualquier cubo de 5 pies de telarañas arde."]], { shape: "cube", size: 20 });
both("un tamaño máximo no es un área", "area", {}, [["an image no larger than a 15-foot Cube"]], [["una imagen que no sea mayor que un cubo de 15 pies"]], undefined);
both("dos áreas distintas: nada", "area", {}, [["fills a 15-foot-radius Sphere, or a 15-foot Emanation from the object"]], [["llena una esfera de 15 pies de radio, o una emanación de 15 pies desde el objeto"]], undefined);

// ---------- Statblocks: cilindro y tipos a elegir ----------
const monster = (action: string) => JSON.stringify(convertMonster({ name: "X", source: "XMM", str: 18, dex: 10, con: 10, int: 10, wis: 10, cha: 10, cr: "5", action: [{ name: "A", entries: [action] }] }, { groups: new Map(), headings: { regionalEffects: "x" } }).data);
t("statblock: cilindro (en)", monster("{@actSave con} {@dc 12}, each creature in a 20-foot-radius, 40-foot-high {@variantrule Cylinder [Area of Effect]|XPHB|Cylinder} centered on a point. {@actSaveFail} 7 ({@damage 2d6}) Cold damage. {@actSaveSuccess} Half damage.").includes('"area":{"shape":"cylinder","size":20,"height":40}'), true);
t("statblock: cilindro (es)", monster("{@i Tirada de salvación de Constitución:} CD 12, cada criatura en un cilindro de 20 pies de radio y 40 pies de altura centrado en un punto. {@i Fallo:} 7 ({@damage 2d6}) de daño de frío. {@i Éxito:} La mitad del daño.").includes('"area":{"shape":"cylinder","size":20,"height":40}'), true);
t("statblock: dos tipos a elegir (en)", monster("{@atkr m} {@hit 7}, reach 5 ft. {@h}13 ({@damage 2d8 + 4}) Necrotic or Radiant damage.").includes('"type":["necrotic","radiant"]'), true);
t("statblock: dos tipos a elegir (es)", monster("{@i Tirada de ataque cuerpo a cuerpo:} {@hit 7}, alcance 5 pies. {@i Impacto:} 13 ({@damage 2d8 + 4}) de daño necrótico o radiante.").includes('"type":["necrotic","radiant"]'), true);
