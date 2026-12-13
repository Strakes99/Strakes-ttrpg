// 1.10, paso 1: un nivel de conjuros con espacios y sin conjuros, y las frases de 2014 de los ataques y las salvaciones.
import { setTranslateContent, TC } from "../src/i18n";
import { attackMarkdown, PhraseContext, saveMarkdown } from "../src/statblock/attacks";
import { readAttackRoll, readSaveRoll, readStatblock } from "../src/statblock/data";
import { statblockLayout, StatblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, DND2014_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

/** Como en las frases de 2024: Goblin (Fue 8, Des 15), competencia +2; lo resaltado, entre corchetes. */
function ctx(lang: "en" | "es"): PhraseContext {
	setLocale(lang);
	setTranslateContent(true);
	const unit = lang === "en" ? "ft." : "pies";
	return {
		scores: { str: 8, dex: 15, con: 10 },
		pb: 2,
		t: TC,
		distance: (feet, long) => (long !== undefined ? `${feet}/${long} ${unit}` : `${feet} ${unit}`),
		areaSize: (feet) => TC("sbAttack.areaSize", { n: feet }),
		hl: (s) => `[${s}]`,
		classic: true,
	};
}
const atk = (v: Record<string, unknown>) => readAttackRoll(v)!;
const sv = (v: Record<string, unknown>) => readSaveRoll(v)!;
const slash = [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }] }];
const fire = [{ parts: [{ dice: "7d6", type: "fire" }] }];
const poison = [{ parts: [{ dice: "3d6", type: "poison" }] }];
const cone = { area: { shape: "cone", size: 15 } };

// ---------- Nivel con espacios y sin conjuros ----------
{
	setLocale("es");
	const fm = { statblock: "dnd5e-2024", name: "X", spellcasting: [{ ability: "wis", levels: [{ level: 1, slots: 4, spells: ["Bendición"] }, { level: 3, slots: 2 }, { level: 4 }] }] };
	const sb = readStatblock(fm, "X");
	t("nivel vacío: con espacios se lee; sin ellos, no", sb.spellcasting[0].levels.map((l) => [l.level, l.slots, l.spells]), [
		[1, 4, ["Bendición"]],
		[3, 2, []],
	]);
	const layout: StatblockLayout = statblockLayout(sb, { template: BUILTIN_TEMPLATE, catalog: { customConditions: [], conditionOverrides: {} } });
	const spell = layout.sections.flatMap((s) => s.entries).find((e) => e.spell)!.spell!;
	t("nivel vacío: se dibuja con sus casillas", spell.lines.map((l) => [l.spells.length, l.boxes?.total]), [
		[1, 4],
		[0, 2],
	]);
}

// ---------- Ataques en inglés ----------
{
	const c = ctx("en");
	t(
		"2014 inglés: cuerpo a cuerpo, siempre con el objetivo y el daño en minúscula",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: slash }), c),
		"*Melee Weapon Attack:* [+4] to hit, reach 5 ft., one target. *Hit:* [5 (1d6 + 2) slashing damage].",
	);
	t(
		"2014 inglés: de conjuro a distancia, con dos objetivos",
		attackMarkdown(atk({ kind: "ranged", spell: true, to_hit: 5, range: "120", targets: { count: 2, what: "creature" }, damage: fire }), c),
		"*Ranged Spell Attack:* [+5] to hit, range 120 ft., two creatures. *Hit:* [24 (7d6) fire damage].",
	);
	t(
		"2014 inglés: ambos, con bono alternativo",
		attackMarkdown(atk({ kind: "both", ability: "str", range: "5, 20/60", to_hit_alt: { to_hit: 6, text: "with shillelagh" }, damage: [] }), c),
		"*Melee or Ranged Weapon Attack:* [+1] to hit ([+6] to hit with shillelagh), reach 5 ft. or range 20/60 ft., one target.",
	);
	t(
		"2014 inglés: alcance de 5 pies oculto",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: [] }), { ...c, hideMeleeReach: true }),
		"*Melee Weapon Attack:* [+4] to hit, one target.",
	);
	t(
		"2014 inglés: salvación tras el daño",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: slash, save: { ability: "con", dc: 11, fail: { damage: poison }, success: "none" } }), c),
		"*Melee Weapon Attack:* [+4] to hit, reach 5 ft., one target. *Hit:* [5 (1d6 + 2) slashing damage], and the target must succeed on a [DC 11 Constitution] saving throw or take [10 (3d6) poison damage].",
	);
	t(
		"2014 inglés: salvación con texto de antes, otra frase",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: slash, save: { before: "The target is grappled.", ability: "str", dc: 12, fail: { damage: [], text: "The target is pulled 10 feet." } } }), c),
		"*Melee Weapon Attack:* [+4] to hit, reach 5 ft., one target. *Hit:* [5 (1d6 + 2) slashing damage]. The target is grappled. The target must make a [DC 12 Strength] saving throw. On a failed save, the target is pulled 10 feet.",
	);
	t(
		"2014 inglés: salvación sin daño en el impacto",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: [], save: { ability: "con", dc: 11, fail: { damage: poison } } }), c),
		"*Melee Weapon Attack:* [+4] to hit, reach 5 ft., one target. *Hit:* The target must succeed on a [DC 11 Constitution] saving throw or take [10 (3d6) poison damage].",
	);
}

// ---------- Salvaciones en inglés ----------
{
	const c = ctx("en");
	t(
		"2014 inglés: la mitad del daño, en un área en minúscula",
		saveMarkdown(sv({ before: "The dragon exhales fire.", ability: "dex", dc: 13, targets: cone, fail: { damage: fire }, success: "half" }), c),
		"The dragon exhales fire. Each creature in a [15-foot cone] must make a [DC 13 Dexterity] saving throw, taking [24 (7d6) fire damage] on a failed save, or half as much damage on a successful one.",
	);
	t(
		"2014 inglés: sin objetivos, «the target»; CD de la característica",
		saveMarkdown(sv({ ability: "wis", dc_ability: "dex", fail: { damage: [], text: "The target has the Frightened condition." } }), c),
		"The target must make a [DC 12 Wisdom] saving throw. On a failed save, the target has the Frightened condition.",
	);
	t(
		"2014 inglés: daño y texto; un solo objetivo, «a creature»",
		saveMarkdown(sv({ ability: "con", dc: 13, targets: { count: 1, what: "creature", text: "that it can see" }, fail: { damage: poison, text: "and has the Poisoned condition" }, success: "half" }), c),
		"A creature that it can see must make a [DC 13 Constitution] saving throw. On a failed save, the creature takes [10 (3d6) poison damage] and has the Poisoned condition. On a successful save, the creature takes half as much damage.",
	);
	t(
		"2014 inglés: con texto si la supera",
		saveMarkdown(sv({ ability: ["str", "dex"], dc: 14, targets: { count: "each", what: "creature" }, fail: { damage: fire }, success: "text", success_text: "The creature is pushed 5 feet." }), c),
		"Each creature must make a [DC 14 Strength or Dexterity] saving throw, taking [24 (7d6) fire damage] on a failed save. On a successful save, the creature is pushed 5 feet.",
	);
}

// ---------- En español ----------
{
	const c = ctx("es");
	t(
		"2014 español: ataque con arma",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: slash }), c),
		"*Ataque con arma cuerpo a cuerpo:* [+4] a impactar, alcance 5 pies, un objetivo. *Impacto:* [5 (1d6 + 2) de daño cortante].",
	);
	t(
		"2014 español: ataque de conjuro y salvación tras el daño",
		attackMarkdown(atk({ kind: "ranged", spell: true, to_hit: 5, range: "120", damage: fire, save: { ability: "con", dc: 11, fail: { damage: poison } } }), c),
		"*Ataque de conjuro a distancia:* [+5] a impactar, alcance 120 pies, un objetivo. *Impacto:* [24 (7d6) de daño de fuego], y el objetivo debe superar una tirada de salvación de [Constitución CD 11] o recibir [10 (3d6) de daño de veneno].",
	);
	t(
		"2014 español: la mitad del daño",
		saveMarkdown(sv({ ability: "dex", dc: 13, targets: cone, fail: { damage: fire }, success: "half" }), c),
		"Cada criatura en un [cono de 15 pies] debe realizar una tirada de salvación de [Destreza CD 13]; recibe [24 (7d6) de daño de fuego] si falla la tirada de salvación, o la mitad del daño si la supera.",
	);
	t(
		"2014 español: plural con dos o más objetivos",
		saveMarkdown(sv({ ability: "wis", dc: 12, targets: { count: 3, what: "creature" }, fail: { damage: [], text: "Las tres tienen la condición Asustado." } }), c),
		"Tres criaturas deben realizar una tirada de salvación de [Sabiduría CD 12]. Si la fallan, las tres tienen la condición Asustado.",
	);
	t(
		"2014 español: plural y la mitad",
		saveMarkdown(sv({ ability: "dex", dc: 12, targets: { count: 2, what: "creature", up_to: true }, fail: { damage: fire }, success: "half" }), c),
		"Hasta dos criaturas deben realizar una tirada de salvación de [Destreza CD 12]; reciben [24 (7d6) de daño de fuego] si fallan la tirada de salvación, o la mitad del daño si la superan.",
	);
	t(
		"2014 español: «Su» en minúscula, un nombre no",
		[
			saveMarkdown(sv({ ability: "con", dc: 10, fail: { damage: [], text: "Su velocidad se reduce a 0." } }), c),
			saveMarkdown(sv({ ability: "con", dc: 10, fail: { damage: [], text: "Strahd lo controla." } }), c),
		],
		[
			"El objetivo debe realizar una tirada de salvación de [Constitución CD 10]. Si la falla, su velocidad se reduce a 0.",
			"El objetivo debe realizar una tirada de salvación de [Constitución CD 10]. Si la falla, Strahd lo controla.",
		],
	);
}

// ---------- La opción de la plantilla ----------
{
	setLocale("en");
	setTranslateContent(true);
	const phrase = (template: Partial<StatblockTemplate>) =>
		statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ kind: "actions", name: "A", attack: { to_hit: 2, range: "5", damage: [] } }] }, "X"), {
			template: { ...BUILTIN_TEMPLATE, ...template },
			catalog: { customConditions: [], conditionOverrides: {} },
		})
			.sections[0].entries[0].body.replace(/<[^>]+>/g, "");
	t("opción: sin ella, las de 2024", phrase({}), "*Melee Attack Roll:* +2, reach 5 ft.");
	t("opción: «weapon», las de 2014", phrase({ attackPhrases: "weapon" }), "*Melee Weapon Attack:* +2 to hit, reach 5 ft., one target.");
	t("opción: la plantilla D&D 2014 la lleva", DND2014_TEMPLATE.attackPhrases, "weapon");
	t("opción: se lee de los ajustes", ["weapon", "roll", true].map((v) => normalizeTemplate({ name: "T", blocks: [], attackPhrases: v }, "x")?.attackPhrases), ["weapon", undefined, undefined]);
}
