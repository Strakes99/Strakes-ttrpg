// 1.5.2, paso 1: los ataques y las salvaciones con campos (lectura y saneado de las propiedades de la nota).
import { readAttackRoll, readSaveRoll, readStatblock } from "../src/statblock/data";
import { t } from "./helpers";

const claw = readAttackRoll({
	kind: "melee",
	ability: "STR",
	magic: 1,
	range: "5",
	targets: { count: 1, what: "Creature", text: " that is grappled " },
	damage: [
		{ parts: [{ dice: "1D6", mod: true, type: "Slashing" }, { dice: "2d6", type: "necrotic" }] },
		{ parts: [{ dice: "1d8", mod: true, type: "bludgeoning", text: "if wielded with two hands" }] },
	],
	before: "",
});
t("ataque: lo básico, saneado (minúsculas, tipos de daño por id, sin vacíos)", claw, {
	kind: "melee",
	ability: "str",
	proficient: true,
	// «Mágico» se lee como «Extra» (11c.3h2): en el bonificador y en las partes con «+ Caract.».
	adjust: 1,
	range: "5",
	targets: { count: 1, what: "creature", text: "that is grappled" },
	damage: [
		{ parts: [{ dice: "1d6", mod: true, type: "slashing", bonus: 1 }, { dice: "2d6", type: "necrotic" }] },
		{ parts: [{ dice: "1d8", mod: true, type: "bludgeoning", text: "if wielded with two hands", bonus: 1 }] },
	],
});
t("daño: el texto va en cada parte; el de la opción ya no se lee", readAttackRoll({ damage: [{ parts: [{ dice: "1d6", text: " if Bloodied " }, { dice: "1d4", text: "" }], text: "old" }] })?.damage, [{ parts: [{ dice: "1d6", text: "if Bloodied" }, { dice: "1d4" }] }]);
t("ataque: sin tipo válido, cuerpo a cuerpo; sin competencia si se dice que no", [readAttackRoll({ kind: "x" })?.kind, readAttackRoll({ proficient: false })?.proficient, readAttackRoll({ proficient: "no" })?.proficient], ["melee", false, false]);
t("ataque: distancia «5», «80/320» y «5, 20/60»; lo demás se descarta", ["5", "80/320", "5,20/60", "5 , 20/60", "cinco", "5/"].map((r) => readAttackRoll({ range: r })?.range), ["5", "80/320", "5, 20/60", "5, 20/60", undefined, undefined]);
t("ataque: bono a mano y alternativo (el value de antes, como to_hit)", readAttackRoll({ to_hit: "+7", to_hit_alt: { value: 4, text: "with shillelagh" } }), { kind: "melee", proficient: true, to_hit: 7, to_hit_alt: { proficient: true, to_hit: 4, text: "with shillelagh" }, damage: [] });
t("daño: dados fijos, un tipo propio, sin el promedio escrito a mano (1.12); los dados no válidos se descartan", readAttackRoll({ damage: [{ parts: [{ dice: 1, type: "piercing" }, { dice: "2d6", type: "ácido raro", average: 8 }, { dice: "2d" }] }] })?.damage, [
	{ parts: [{ dice: "1", type: "piercing" }, { dice: "2d6", type: "ácido raro" }] },
]);
t("objetivos: cada / hasta N / área", [readSaveRoll({ ability: "dex", targets: { count: "each", what: "creature", area: { shape: "Cone", size: 15 } } })?.targets, readAttackRoll({ targets: { count: 2, up_to: true } })?.targets, readAttackRoll({ targets: { count: "each", up_to: true } })?.targets], [
	{ count: "each", what: "creature", area: { shape: "cone", size: 15 } },
	{ count: 2, up_to: true },
	{ count: "each" },
]);
t("salvación: sin característica válida, nada", [readSaveRoll({ dc: 15 }), readSaveRoll("dex")], [undefined, undefined]);
t("salvación: completa", readSaveRoll({ ability: "dex", dc_ability: "con", fail: { damage: [{ parts: [{ dice: "6d6", type: "fire" }] }], text: "and is knocked prone" }, success: "half", before: "The dragon exhales fire." }), {
	checks: ["dex"],
	dc_ability: "con",
	fail: { damage: [{ parts: [{ dice: "6d6", type: "fire" }] }], text: "and is knocked prone" },
	success: "half",
	before: "The dragon exhales fire.",
});
t("ataque con salvación tras el impacto", readAttackRoll({ save: { ability: "con", dc: 13, fail: { text: "or be cursed" } } })?.save, { checks: ["con"], dc: 13, fail: { damage: [], text: "or be cursed" } });

// En las entradas del statblock: en cualquier sección; una entrada solo con el ataque (sin nombre ni texto) también cuenta.
const sb = readStatblock(
	{
		statblock: "dnd5e-2024",
		actions: [{ name: "Bite", attack: { kind: "melee", ability: "str", range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }] }] }, text: "If the target…" }],
		bonus_actions: [{ name: "Breath", save: { ability: "dex", dc: 13 } }],
		reactions: [{ attack: { kind: "ranged" } }],
	},
	"X",
);
t("en las entradas: el ataque y el texto detrás", [sb.entries[0].attack?.range, sb.entries[0].text], ["5", "If the target…"]);
t("en las entradas: una salvación en las acciones adicionales", sb.entries[1].save?.dc, 13);
t("en las entradas: solo con ataque también cuenta", sb.entries[2].attack?.kind, "ranged");
t(
	"daño: lo que se suma detrás de los dados («1d6+3», «1d6 − 1») va al extra, sumado al que hubiera",
	readAttackRoll({ damage: [{ parts: [{ dice: "1d6+3", type: "slashing" }, { dice: "1d6 \u2212 1", bonus: 2 }, { dice: "2d4 + x" }] }] })?.damage,
	[{ parts: [{ dice: "1d6", bonus: 3, type: "slashing" }, { dice: "1d6", bonus: 1 }] }],
);
