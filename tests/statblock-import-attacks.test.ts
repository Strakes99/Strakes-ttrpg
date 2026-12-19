// 1.5.2, paso 6: el importador pasa los ataques y salvaciones con la frase habitual a sus campos. Criaturas
// inventadas (sin texto de los libros); la comprobación con los bestiarios reales se hizo aparte (ver docs/statblocks.md).
import { setTranslateContent, TC } from "../src/i18n";
import { attackMarkdown, PhraseContext, saveMarkdown } from "../src/statblock/attacks";
import { readAttackRoll, readSaveRoll } from "../src/statblock/data";
import { convertMonster, legendaryGroupIndex } from "../src/statblock/import5e";
import { setLocale, t } from "./helpers";

type Obj = Record<string, unknown>;
/** Fue 14 (+2), Des 16 (+3), VD 1 (competencia +2). */
const beast = { name: "Test Beast", source: "XMM", cr: "1", str: 14, dex: 16, con: 12, int: 6, wis: 10, cha: 8 };
const ctx = { groups: legendaryGroupIndex([]), headings: { regionalEffects: "Regional Effects" } };
/** La primera acción importada de una criatura con esa acción. */
const action = (entries: unknown[], extra: Obj = {}, source = "XMM"): Obj => {
	const d = convertMonster({ ...beast, source, ...extra, action: [{ name: "Strike", entries }] }, ctx).data;
	const { kind: _kind, ...e } = (d.entries as Obj[]).filter((x) => x.kind === "actions")[0];
	return e;
};

/** La frase como la escribe el statblock (en inglés, sin resaltar), para comprobar la ida y vuelta. */
function phrase(e: Obj): string {
	setLocale("en");
	setTranslateContent(true);
	const c: PhraseContext = {
		scores: { str: 14, dex: 16, con: 12, int: 6, wis: 10, cha: 8 },
		pb: 2,
		t: TC,
		distance: (feet, long) => (long !== undefined ? `${feet}/${long} ft.` : `${feet} ft.`),
		areaSize: (n) => `${n}-foot`,
		hl: (s) => s,
	};
	const body = e.attack ? attackMarkdown(readAttackRoll(e.attack)!, c) : saveMarkdown(readSaveRoll(e.save)!, c);
	return `${body} ${e.text as string}`.trim();
}

// ---------- Ataques de 2024 ----------
{
	const e = action(["{@atkr m} {@hit 4}, reach 5 ft. {@h}5 ({@damage 1d6 + 2}) Slashing damage. The beast howls."]);
	t("2024: cuerpo a cuerpo; la característica sale del bono y suma al daño", e, {
		name: "Strike",
		attack: { kind: "melee", ability: "str", range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }] }] },
		text: "{@Name} howls.",
	});
	t("2024: la frase escrita es la del libro", phrase(e), "*Melee Attack Roll:* +4, reach 5 ft. *Hit:* 5 (1d6 + 2) Slashing damage. {@Name} howls.");
}
{
	const e = action(["{@atkr r} {@hit 5}, range 80/320 ft. {@h}6 ({@damage 1d6 + 3}) Piercing damage plus 7 ({@damage 2d6}) Poison damage, and the target has the {@condition Poisoned|XPHB} condition."]);
	t("2024: a distancia, con rango largo, «plus» y el texto de detrás de la última parte", e.attack, {
		kind: "ranged",
		ability: "dex",
		range: "80/320",
		damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }, { dice: "2d6", type: "poison" }] }],
		// Lo que sigue con una coma, a «Y además» (11c.3h2).
		and: ", and the target has the {@condition Poisoned} condition",
	});
	t("2024: el texto que empieza por coma va pegado", phrase(e), "*Ranged Attack Roll:* +5, range 80/320 ft. *Hit:* 6 (1d6 + 3) Piercing damage plus 7 (2d6) Poison damage, and the target has the {@condition Poisoned} condition.");
}
{
	const e = action(["{@atkr m,r} {@hit 4}, reach 5 ft. or range 20/60 ft. {@h}5 ({@damage 1d6 + 2}) Piercing damage, or 6 ({@damage 1d8 + 2}) Piercing damage if used with two hands."]);
	t("2024: ambos; opciones con «, or» y su condición", [e.attack, phrase(e)], [
		{
			kind: "both",
			ability: "str",
			range: "5, 20/60",
			damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }] }, { parts: [{ dice: "1d8", mod: true, type: "piercing", text: "if used with two hands" }] }],
		},
		"*Melee or Ranged Attack Roll:* +4, reach 5 ft. or range 20/60 ft. *Hit:* 5 (1d6 + 2) Piercing damage, or 6 (1d8 + 2) Piercing damage if used with two hands.",
	]);
}
t(
	"2024: arma mágica (+2 al bono y al daño)",
	action(["{@atkr m} {@hit 6}, reach 5 ft. {@h}8 ({@damage 1d8 + 4}) Slashing damage."]).attack,
	{ kind: "melee", ability: "str", adjust: 2, range: "5", damage: [{ parts: [{ dice: "1d8", mod: true, bonus: 2, type: "slashing" }] }] },
);
t(
	"2024: si el bono no cuadra, a mano (la característica, la del daño)",
	action(["{@atkr m} {@hit 9}, reach 5 ft. {@h}5 ({@damage 1d6 + 2}) Bludgeoning damage."]).attack,
	{ kind: "melee", ability: "str", to_hit: 9, range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "bludgeoning" }] }] },
);
t(
	"2024: daño fijo y promedio que no cuadra con los dados (a mano)",
	(action(["{@atkr m} {@hit 4}, reach 5 ft. {@h}1 Piercing damage plus 10 ({@damage 2d8}) Fire damage."]).attack as Obj).damage,
	[{ parts: [{ dice: "1", type: "piercing" }, { dice: "2d8", type: "fire", average: 10 }] }],
);
{
	const e = action([
		"{@atkr m} {@hit 4}, reach 5 ft. {@h}5 ({@damage 1d6 + 2}) Piercing damage. If the target is a creature, it must make the following saving throw. {@actSave con} {@dc 11}. {@actSaveFail} The target has the {@condition Poisoned|XPHB} condition.",
	]);
	t("2024: salvación tras el impacto, con su texto de antes", (e.attack as Obj).save, {
		ability: "con",
		dc: 11,
		fail: { damage: [], text: "The target has the {@condition Poisoned} condition." },
		before: "If the target is a creature, it must make the following saving throw.",
	});
	t(
		"2024: salvación tras el impacto, la frase",
		phrase(e),
		"*Melee Attack Roll:* +4, reach 5 ft. *Hit:* 5 (1d6 + 2) Piercing damage. If the target is a creature, it must make the following saving throw. *Constitution Saving Throw:* DC 11. *Failure:* The target has the {@condition Poisoned} condition.",
	);
}
{
	const e = action(["{@atkr m} {@hit 4}, reach 5 ft. {@h}5 ({@damage 1d6 + 2}) Slashing damage, and the target suffers one of these effects:", { type: "list", items: ["Bleed.", "Fall."] }]);
	t("2024: si la frase es todo el primer párrafo, lo de detrás empieza en otro", e.text, "\n\n- Bleed.\n- Fall.");
}
t(
	"2024: se quedan como texto (bono con condición, daño de tipo a elegir, sin impacto)",
	[
		action(["{@atkr m} {@hit 4} (with {@variantrule Advantage|XPHB} if the target is {@condition Grappled|XPHB}), reach 5 ft. {@h}5 ({@damage 1d6 + 2}) Piercing damage."]),
		action(["{@atkr r} {@hit 5}, range 30 ft. {@h}6 ({@damage 1d6 + 3}) damage of a type chosen by the beast."]),
		action(["{@atkr m} {@hit 4}, reach 5 ft. {@h}The target has the {@condition Grappled|XPHB} condition."]),
	].map((e) => [e.attack, typeof e.text === "string" && e.text.startsWith("*Melee") || (e.text as string).startsWith("*Ranged")]),
	[
		[undefined, true],
		[undefined, true],
		[undefined, true],
	],
);

// ---------- Salvaciones de 2024 ----------
{
	const e = action([
		"{@actSave dex} {@dc 12}, each creature in a 15-foot {@variantrule Cone [Area of Effect]|XPHB|Cone}. {@actSaveFail} 10 ({@damage 3d6}) Fire damage. {@actSaveSuccess} Half damage.",
	]);
	t("2024: salvación en un cono, con mitad del daño", e.save, {
		ability: "dex",
		dc: 12,
		targets: { count: "each", what: "creature", area: { shape: "cone", size: 15 } },
		fail: { damage: [{ parts: [{ dice: "3d6", type: "fire" }] }] },
		success: "half",
	});
	t("2024: salvación en un cono, la frase", phrase(e), "*Dexterity Saving Throw:* DC 12, each creature in a 15-foot Cone. *Failure:* 10 (3d6) Fire damage. *Success:* Half damage.");
}
{
	const e = action([
		"The beast roars. {@actSave wis} {@dc 10}, one creature the beast can see within 60 feet. {@actSaveFail} 7 ({@damage 2d6}) Psychic damage, and the target has the {@condition Frightened|XPHB} condition. While {@condition Frightened|XPHB}, it can't move. {@actSaveSuccess} Half damage only. {@actSaveSuccessOrFail} The beast can't roar again until it finishes a Long Rest.",
	]);
	t("2024: un objetivo con condición, texto de antes, «y además» de varias frases, éxito con texto", e.save, {
		ability: "wis",
		dc: 10,
		targets: { count: 1, what: "creature", text: "{@name} can see within 60 feet" },
		fail: { damage: [{ parts: [{ dice: "2d6", type: "psychic" }] }], text: ", and the target has the {@condition Frightened} condition. While {@condition Frightened}, it can't move." },
		success: "text",
		success_text: "Half damage only.",
		before: "{@Name} roars.",
	});
	t(
		"2024: lo que no tiene campo («Failure or Success») sigue detrás, en el texto",
		phrase(e),
		"{@Name} roars. *Wisdom Saving Throw:* DC 10, one creature {@name} can see within 60 feet. *Failure:* 7 (2d6) Psychic damage, and the target has the {@condition Frightened} condition. While {@condition Frightened}, it can't move. *Success:* Half damage only. *Failure or Success:* {@Name} can't roar again until it finishes a Long Rest.",
	);
}
t(
	"2024: línea con ancho; «an 80-foot» se queda en la condición (el statblock escribiría «a 80-foot»)",
	[
		action(["{@actSave dex} {@dc 12}, each creature in a 30-foot-long, 5-foot-wide {@variantrule Line [Area of Effect]|XPHB|Line}. {@actSaveFail} 9 ({@damage 2d8}) Lightning damage."]).save,
		(action(["{@actSave dex} {@dc 12}, each creature in an 80-foot {@variantrule Cone [Area of Effect]|XPHB|Cone}. {@actSaveFail} 9 ({@damage 2d8}) Cold damage."]).save as Obj).targets,
	],
	[
		{ ability: "dex", dc: 12, targets: { count: "each", what: "creature", area: { shape: "line", size: 30, width: 5 } }, fail: { damage: [{ parts: [{ dice: "2d8", type: "lightning" }] }] } },
		{ count: "each", what: "creature", text: "in an 80-foot Cone" },
	],
);
t(
	"2024: a quién, si no es «each/one… creature/target», entero y tal cual",
	(action(["{@actSave con} {@dc 11}, the triggering creature. {@actSaveFail} 4 ({@damage 1d8}) Acid damage."]).save as Obj).targets,
	{ what: "the triggering creature" },
);
t(
	"2024: con fallos numerados, como texto",
	action(["{@actSave con} {@dc 11}, each creature in a 15-foot {@variantrule Cone [Area of Effect]|XPHB|Cone}. {@actSaveFail 1} Slowed. {@actSaveFail 2} Stopped."]).save,
	undefined,
);

// ---------- 2014 ----------
{
	const e = action(["{@atk mw} {@hit 4} to hit, reach 5 ft., one target. {@h}5 ({@damage 1d6 + 2}) slashing damage."], {}, "MM");
	t("2014: arma cuerpo a cuerpo, «one target» (no se escribe)", [e.attack, phrase(e)], [
		{ kind: "melee", ability: "str", range: "5", targets: { count: 1, what: "target" }, damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }] }] },
		"*Melee Attack Roll:* +4, reach 5 ft. *Hit:* 5 (1d6 + 2) Slashing damage.",
	]);
}
t(
	"2014: bono alternativo y ataque de conjuro",
	[
		action(["{@atk mw} {@hit 2} to hit ({@hit 4} to hit with shillelagh), reach 5 ft., one target. {@h}3 ({@damage 1d6}) bludgeoning damage."], { str: 10 }, "MM").attack,
		(action(["{@atk rs} {@hit 5} to hit, range 120 ft., one creature. {@h}10 ({@damage 3d6}) fire damage."], {}, "MM").attack as Obj).spell,
	],
	[{ kind: "melee", ability: "str", to_hit_alt: { value: 4, text: "with shillelagh" }, range: "5", targets: { count: 1, what: "target" }, damage: [{ parts: [{ dice: "1d6", mod: true, type: "bludgeoning" }] }] }, true],
);
{
	const e = action(["The beast exhales fire in a 15-foot cone. Each creature in that area must make a {@dc 11} Dexterity saving throw, taking 14 ({@damage 4d6}) fire damage on a failed save, or half as much damage on a successful one."], {}, "MM");
	t("2014: el aliento, con su frase de antes", e.save, {
		ability: "dex",
		dc: 11,
		targets: { count: "each", what: "creature", text: "in that area" },
		fail: { damage: [{ parts: [{ dice: "4d6", type: "fire" }] }] },
		success: "half",
		before: "{@Name} exhales fire in a 15-foot cone.",
	});
	t("2014: el aliento, escrito como en 2024", phrase(e), "{@Name} exhales fire in a 15-foot cone. *Dexterity Saving Throw:* DC 11, each creature in that area. *Failure:* 14 (4d6) Fire damage. *Success:* Half damage.");
}
t(
	"2014: «must succeed … or take» (sin nada al superarla)",
	action(["Each creature within 5 feet of the beast must succeed on a {@dc 10} Dexterity saving throw or take 4 ({@damage 1d8}) fire damage."], {}, "MM").save,
	{ ability: "dex", dc: 10, targets: { count: "each", what: "creature", text: "within 5 feet of {@name}" }, fail: { damage: [{ parts: [{ dice: "1d8", type: "fire" }] }] } },
);
t(
	"2014: en prosa, como texto",
	action(["Each creature within 30 feet must succeed on a {@dc 12} Wisdom saving throw or become {@condition frightened} for 1 minute."], {}, "MM").save,
	undefined,
);

// ---------- La traducción al español de los bestiarios (opción A, 2026-12-02) ----------
/** La frase en español (sin resaltar). */
function phraseEs(e: Obj): string {
	setLocale("es");
	setTranslateContent(true);
	const c: PhraseContext = {
		scores: { str: 14, dex: 16, con: 12, int: 6, wis: 10, cha: 8 },
		pb: 2,
		t: TC,
		distance: (feet, long) => (long !== undefined ? `${feet}/${long} pies` : `${feet} pies`),
		areaSize: (n) => `${n} pies`,
		hl: (s) => s,
	};
	const body = e.attack ? attackMarkdown(readAttackRoll(e.attack)!, c) : saveMarkdown(readSaveRoll(e.save)!, c);
	return `${body} ${e.text as string}`.trim();
}
{
	const e = action(["{@i Tirada de ataque cuerpo a cuerpo:} {@hit 4}, alcance 5 pies. {@i Impacto:} 5 ({@damage 1d6 + 2}) de daño cortante más 3 ({@damage 1d6}) de daño de fuego si el objetivo está ensangrentado. La bestia aúlla."], { name: "Bestia de Prueba" });
	t("español 2024: ataque, con «más», tipos de dos palabras y texto de la parte", e, {
		name: "Strike",
		attack: { kind: "melee", ability: "str", range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }, { dice: "1d6", type: "fire", text: "si el objetivo está ensangrentado" }] }] },
		text: "{@Name} aúlla.",
	});
	t("español 2024: la frase escrita es la de la traducción", phraseEs(e), "*Tirada de ataque cuerpo a cuerpo:* +4, alcance 5 pies. *Impacto:* 5 (1d6 + 2) de daño cortante más 3 (1d6) de daño de fuego si el objetivo está ensangrentado. {@Name} aúlla.");
}
t(
	"español: «alcance» vale para los dos; lo decide el tipo de ataque (y «Ataque de conjuro a distancia» no es «o a distancia»)",
	[
		(action(["{@i Tirada de ataque cuerpo a cuerpo o a distancia:} {@hit 4}, alcance 5 pies o alcance 20/60 pies. {@i Impacto:} 5 ({@damage 1d6 + 2}) de daño perforante, o 6 ({@damage 1d8 + 2}) de daño perforante a dos manos."]).attack as Obj),
		(action(["{@i Ataque de conjuro a distancia:} {@hit 5} a impactar, alcance 120 pies, un objetivo. {@i Impacto:} 10 ({@damage 3d6}) de daño de fuego."], {}, "MM").attack as Obj),
	].map((a) => [a.kind, a.spell, a.range, (a.damage as Obj[]).length]),
	[
		["both", undefined, "5, 20/60", 2],
		["ranged", true, "120", 1],
	],
);
{
	const e = action(["{@i Tirada de salvación de Destreza:} CD 12, cada criatura en una línea de 30 pies de largo y 5 pies de ancho. {@i Fallo:} 9 ({@damage 2d8}) de daño de relámpago. {@i Éxito:} La mitad del daño. {@i Fallo o éxito:} La bestia se agota."], { name: "Bestia de Prueba" });
	t("español 2024: salvación en una línea, «La mitad del daño» y lo que sigue en el texto", [e.save, e.text], [
		{ ability: "dex", dc: 12, targets: { count: "each", what: "creature", area: { shape: "line", size: 30, width: 5 } }, fail: { damage: [{ parts: [{ dice: "2d8", type: "lightning" }] }] }, success: "half" },
		"*Fallo o éxito:* {@Name} se agota.",
	]);
}
t(
	"español 2024: una criatura que la bestia pueda ver; esfera; cono",
	["{@i Tirada de salvación de Sabiduría:} CD 10, una criatura que la bestia pueda ver a 60 pies o menos. {@i Fallo:} El objetivo tiene la condición {@condition Frightened|XPHB|asustado}.", "{@i Tirada de salvación de Destreza:} CD 10, cada criatura en una esfera de 20 pies de radio centrada en un punto. {@i Fallo:} 7 ({@damage 2d6}) de daño de fuego.", "{@i Tirada de salvación de Constitución:} CD 10, hasta dos criaturas en un cono de 15 pies. {@i Fallo:} 7 ({@damage 2d6}) de daño de veneno."].map(
		(s) => (action([s], { name: "Bestia de Prueba" }).save as Obj).targets,
	),
	[
		{ count: 1, what: "creature", text: "que {@name} pueda ver a 60 pies o menos" },
		{ count: "each", what: "creature", area: { shape: "sphere", size: 20 }, text: "centrada en un punto" },
		{ count: 2, up_to: true, what: "creature", area: { shape: "cone", size: 15 } },
	],
);
{
	const e = action(["{@i Ataque con arma cuerpo a cuerpo:} {@hit 4} a impactar, alcance 5 pies, un objetivo. {@i Impacto:} 5 ({@damage 1d6 + 2}) de daño cortante."], {}, "MM");
	t("español 2014: ataque con arma, «un objetivo»", e.attack, { kind: "melee", ability: "str", range: "5", targets: { count: 1, what: "target" }, damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }] }] });
}
t(
	"español 2014: el aliento y «… o recibir»; «Toda criatura» es «cada»",
	[
		action(["La bestia exhala fuego en un cono de 15 pies. Toda criatura que se encuentre en esa zona debe realizar una tirada de salvación de Destreza CD 11; recibe 14 ({@damage 4d6}) de daño de fuego si falla la tirada de salvación, o la mitad del daño si la supera."], { name: "Bestia de Prueba" }, "MM").save,
		action(["Cada criatura a 5 pies o menos debe superar una tirada de salvación de Destreza CD 10 o recibir 4 ({@damage 1d8}) de daño de fuego."], { name: "Bestia de Prueba" }, "MM").save,
	],
	[
		{ ability: "dex", dc: 11, targets: { count: "each", what: "creature", text: "que se encuentre en esa zona" }, fail: { damage: [{ parts: [{ dice: "4d6", type: "fire" }] }] }, success: "half", before: "{@Name} exhala fuego en un cono de 15 pies." },
		{ ability: "dex", dc: 10, targets: { count: "each", what: "creature", text: "a 5 pies o menos" }, fail: { damage: [{ parts: [{ dice: "1d8", type: "fire" }] }] } },
	],
);
