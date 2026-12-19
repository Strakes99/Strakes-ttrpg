// 1.10, paso 1: un nivel de conjuros con espacios y sin conjuros, y las frases de 2014 de los ataques y las salvaciones.
import { setTranslateContent, TC } from "../src/i18n";
import { attackMarkdown, PhraseContext, saveMarkdown } from "../src/statblock/attacks";
import { appearanceCss, normalizeAppearance, setSameAsText, TemplateAppearance, unsetSameAsText } from "../src/statblock/appearance";
import { derive, pbForLevel } from "../src/statblock/compute";
import { bestiaryBaseYaml, PC_BASE_FORMULAS, pcBaseYaml } from "../src/statblock/bestiary";
import { nameFromNote, pcLevel, readAttackRoll, readGear, readOrigin, readSaveRoll, readStatblock } from "../src/statblock/data";
import { previewFit } from "../src/statblock/previewWidth";
import { equipmentOf, gearArmorClass, markedWeapon, missingWeaponAttacks } from "../src/statblock/equipment";
import { hasBoxes, headerLine, originText, statblockLayout, StatblockLayout } from "../src/statblock/layout";
import { applyUsed, isPerRound, remapListKeys, removeMove, useKey } from "../src/statblock/uses";
import { cleanDraft } from "../src/statblock/notes";
import { Block, BUILTIN_TEMPLATE, DND2014_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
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

// ---------- Paso 2: el PJ como nota ----------
{
	setLocale("es");
	setTranslateContent(true);
	const pc = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", name: "Danavar", pc: true, ...fm }, "X");
	const sb = pc({
		species: "Humano",
		background: "Ermitaño",
		classes: [{ class: "Druida", level: 5, subclass: "Círculo de las Estrellas", hit_die: 8 }, { class: "", level: 2 }, { class: "Pícaro", level: "x", hit_die: 7 }, "Mago"],
	});
	t("PJ: marca, especie y trasfondo", [sb.pc, sb.species, sb.background], [true, "Humano", "Ermitaño"]);
	t("PJ: las clases con nombre; nivel y dado, solo si valen", sb.classes, [
		{ index: 0, class: "Druida", level: 5, subclass: "Círculo de las Estrellas", hit_die: 8 },
		{ index: 2, class: "Pícaro", subclass: "" },
	]);
	t("PJ: d4 y d20 también valen como dado", pc({ classes: [{ class: "A", hit_die: 4 }, { class: "B", hit_die: 20 }] }).classes.map((c) => c.hit_die), [4, 20]);
	const saved = cleanDraft({ name: "Danavar", pc: true, species: "Humano", background: "Ermitaño", classes: [{ class: "Druida", level: 5 }], cr: "5" });
	t("PJ: la marca, la especie, el trasfondo y las clases se guardan", Object.keys(saved), ["name", "pc", "species", "background", "classes", "cr"]);
	t("PJ: sin la marca, una criatura", readStatblock({ statblock: "dnd5e-2024", name: "X" }, "X").pc, false);

	const two = [{ class: "Luchador", level: 3 }, { class: "Paladín", level: 2 }];
	t("nivel: la suma de las clases; el escrito manda; sin nada, ninguno", [pcLevel(pc({ classes: two })), pcLevel(pc({ classes: two, cr: "7" })), pcLevel(pc({}))], [5, 7, undefined]);
	t("BC por nivel: +2 de 1 a 4, +3 de 5 a 8… +6 desde 17", [1, 4, 5, 9, 13, 17, 20, 25, 0].map(pbForLevel), [2, 2, 3, 4, 5, 6, 6, 6, undefined]);
	const d = derive(pc({ classes: two, xp: "Por hitos" }));
	t("PJ: BC del nivel y la experiencia escrita, sin PX calculados", [d.level, d.pb, d.xp, d.xpLair], [5, 3, "Por hitos", undefined]);
	t("PJ: el BC escrito manda", derive(pc({ classes: two, pb: 4 })).pb, 4);
	t("PJ: sin experiencia, nada (no los PX del VD)", derive(pc({ cr: "5" })).xp, undefined);
	t("criatura: VD 5, BC +3 y sus PX, como siempre", [derive(readStatblock({ statblock: "dnd5e-2024", name: "X", cr: "5" }, "X")).pb, derive(readStatblock({ statblock: "dnd5e-2024", name: "X", cr: "5" }, "X")).xp, derive(readStatblock({ statblock: "dnd5e-2024", name: "X", cr: "5" }, "X")).level], [3, 1800, undefined]);

	const line = (fm: Record<string, unknown>) => {
		const layout = statblockLayout(pc(fm), { template: { ...BUILTIN_TEMPLATE }, catalog: { customConditions: [], conditionOverrides: {} } });
		const v = layout.values.challenge;
		return v ? `${v.label} ${v.value}` : "";
	};
	t("hoja: «Nivel 5 (Experiencia Por hitos)»", line({ classes: two, xp: "Por hitos" }), "Nivel 5 (Experiencia Por hitos)");
	t("hoja: sin experiencia, solo el nivel", line({ classes: two }), "Nivel 5");
	t("hoja: sin nivel, solo la experiencia", line({ xp: 6500 }), "Experiencia 6500");

	t("nombre de la nota: sin el prefijo de los statblocks o el de los PJ", [nameFromNote("PJ-Danavar", ["ST-", "PJ-"], ""), nameFromNote("ST-Goblin", ["ST-", "PJ-"], ""), nameFromNote("Goblin", "ST-", "")], ["Danavar", "Goblin", "Goblin"]);
}

// ---------- Paso 3: defensa sin armadura, sintonizado y Bases ----------
{
	setLocale("es");
	setTranslateContent(true);
	const sb = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", name: "Monje", dex: 14, wis: 16, ...fm }, "X");
	const gear = sb({ gear: ["{@weapon Bastón}", { item: "Capa élfica", attuned: true }, { item: "Anillo", attuned: false }, { attuned: true }, "Cuerda"] });
	t("equipo: los textos de los objetos, sueltos o en objetos; sin texto, fuera", gear.gear, ["{@weapon Bastón}", "Capa élfica", "Anillo", "Cuerda"]);
	t("equipo: los sintonizados", gear.attuned, ["Capa élfica"]);
	t("equipo: lectura con sus marcas", readGear(["A", { item: "B", attuned: true }]), [{ item: "A", attuned: false }, { item: "B", attuned: true }]);

	const cat = equipmentOf({});
	const ac = (fm: Record<string, unknown>) => {
		const g = gearArmorClass(sb(fm), cat);
		return [g.ac, g.unarmored];
	};
	t("sin armadura: 10 + Des + Sab", ac({ ac_unarmored: "wis" }), [15, true]);
	t("sin armadura: con escudo, se suma", ac({ ac_unarmored: "wis", gear: ["{@armor shield}"] }), [17, true]);
	t("sin armadura y «Sin escudo» con escudo: la de siempre", ac({ ac_unarmored: "wis", ac_unarmored_no_shield: true, gear: ["{@armor shield}"] }), [14, false]);
	t("sin armadura y con armadura: la de la armadura", ac({ ac_unarmored: "wis", gear: ["{@armor leather}"] }), [13, false]);
	t("sin defensa sin armadura ni armaduras: sin CA", ac({}), [undefined, false]);
	t("una característica que no es: se ignora", sb({ ac_unarmored: "fuerza" }).ac_unarmored, undefined);

	const note = (fm: Record<string, unknown>) => {
		const all = JSON.stringify(statblockLayout(sb(fm), { template: { ...BUILTIN_TEMPLATE }, catalog: { customConditions: [], conditionOverrides: {} } }));
		const m = /"label":"CA","value":"([^"]*)"(?:,"parts":\[[^\]]*\])?/.exec(all);
		return m ? m[0] : "";
	};
	t("hoja: la nota nombra la defensa sin armadura", note({ ac_unarmored: "wis" }).includes("Defensa sin armadura"), true);
	t("hoja: con la CA escrita, sin nota calculada", note({ ac_unarmored: "wis", ac: 16 }).includes("Defensa sin armadura"), false);
	t("defensa sin armadura: se guarda", Object.keys(cleanDraft({ ac: "", ac_note: "", ac_unarmored: "wis", ac_unarmored_no_shield: true })), ["ac_unarmored", "ac_unarmored_no_shield"]);

	const best = bestiaryBaseYaml();
	t("Base de bestiario: sin los PJ", best.includes("    - file.hasProperty(\"statblock\")\n    - 'if(pc, false, true)'\n"), true);
	const pcs = pcBaseYaml();
	t("Base de personajes: solo los PJ", pcs.includes("    - file.hasProperty(\"statblock\")\n    - 'if(pc, true, false)'\n"), true);
	t("Base de personajes: las fórmulas, entre comillas simples y sin ellas dentro", Object.entries(PC_BASE_FORMULAS).map(([k, f]) => pcs.includes(`  ${k}: '${f}'`) && !f.includes("'")), Object.keys(PC_BASE_FORMULAS).map(() => true));
	t("Base de personajes: columnas en orden", pcs.split("    order:\n")[1].split("    sort:")[0].trim().split("\n").map((x) => x.trim().slice(2)), [
		"file.name",
		"formula.classes",
		"formula.level",
		"species",
		"ac",
		"hp",
		"formula.passive_perception",
		"formula.passive_insight",
		"formula.passive_investigation",
		"languages",
	]);
}

// ---------- Paso 4: plantilla de PJ, ataques de las armas y maestría ----------
{
	setLocale("es");
	setTranslateContent(true);
	const fm = {
		statblock: "dnd5e-2024",
		name: "Magnus",
		pc: true,
		size: ["medium"],
		type: ["humanoid"],
		alignment: "neutral",
		species: "Humano",
		background: "Soldado",
		classes: [{ class: "Luchador", level: 3, subclass: "Maestro de Batalla", hit_die: 10 }, { class: "" }, { class: "Paladín", level: 2, hit_die: 10 }],
		gear: ["{@weapon Lanza}", { item: "Capa élfica", attuned: true }],
	};
	const sb = readStatblock(fm, "X");
	t("tipo de PJ: sin opciones, como una criatura", headerLine(sb), "Humanoide Mediano, Neutral");
	t("tipo de PJ: con la especie, las clases (nivel) y el trasfondo", headerLine(sb, { species: "with", classes: "level", withBackground: true }), "Humanoide Mediano (Humano), Luchador nivel 3 (Maestro de Batalla), Paladín nivel 2, Soldado, Neutral");
	t("tipo de PJ: la especie en lugar del tipo, clases con número", headerLine(sb, { species: "instead", classes: "number", withAlignment: false }), "Humano (Mediano), Luchador 3 (Maestro de Batalla), Paladín 2");
	t("tipo: en una criatura, las opciones de PJ no cambian nada", headerLine(readStatblock({ ...fm, pc: false }, "X"), { species: "with", classes: "level", withBackground: true }), "Humanoide Mediano, Neutral");

	const prop = (field: string, extra: Record<string, unknown> = {}) => ({ type: "property", field, ...extra });
	const tpl = (blocks: unknown[]) => normalizeTemplate({ name: "PJ", blocks }) as StatblockTemplate;
	const layoutOf = (s: typeof sb, blocks: unknown[], limit?: number) => statblockLayout(s, { template: tpl(blocks), catalog: { customConditions: [], conditionOverrides: {}, ...(limit !== undefined ? { attunementLimit: limit } : {}) } });
	const fields = ["classes", "level", "experience", "species", "background", "attunement", "hitDice", "inspiration", "deathSaves"];
	const all = layoutOf(sb, fields.map((f) => prop(f)));
	t("campos de PJ: clases, nivel, especie, trasfondo y sintonización", [all.values.classes?.value, all.values.level?.value, all.values.species?.value, all.values.background?.value, all.values.attunement?.value], ["Luchador 3 (Maestro de Batalla), Paladín 2", "5", "Humano", "Soldado", "Capa élfica"]);
	t("dados de golpe: por clase, con sus casillas", all.values.hitDice?.pieces?.map((p) => ("text" in p ? p.text : `[${p.boxes.total}/${p.boxes.used} ${useKey(p.boxes.ref)}]`)), ["3d10 ", "[3/0 hit_dice.0]", " + 2d10 ", "[2/0 hit_dice.2]"]);
	t("inspiración y salvaciones contra la muerte: casillas", [all.values.inspiration?.pieces?.length, all.values.deathSaves?.pieces?.map((p) => ("text" in p ? p.text : useKey(p.boxes.ref)))], [1, ["Éxitos ", "death_saves.success", " Fallos ", "death_saves.failure"]]);
	t("con casillas de PJ, «Restablecer usos»", hasBoxes(all), true);
	t("sin esos bloques en la plantilla, no hay casillas", [layoutOf(sb, [prop("classes")]).values.hitDice, hasBoxes(layoutOf(sb, [prop("classes")]))], [undefined, false]);
	t("sintonización con huecos: hasta el límite", layoutOf(sb, [prop("attunement", { slots: true })], 3).values.attunement?.value, "Capa élfica · ____________ · ____________");
	t("sintonización con huecos: con el límite en 0, tres", layoutOf(sb, [prop("attunement", { slots: true })], 0).values.attunement?.value, "Capa élfica · ____________ · ____________");
	t("en una criatura, los campos de PJ no salen", layoutOf(readStatblock({ ...fm, pc: false }, "X"), fields.map((f) => prop(f))).values.classes, undefined);
	t("plantilla: guarda las opciones nuevas", [normalizeTemplate({ name: "A", blocks: [{ type: "subtitle", species: "instead", classes: "level", withBackground: true }, prop("attunement", { slots: true })] })?.blocks], [[{ type: "subtitle", field: "typeLine", withBackground: true, species: "instead", classes: "level" }, { type: "property", field: "attunement", slots: true }]]);

	const used = readStatblock(fm, "X");
	applyUsed(used, new Map([["hit_dice.2", 1], ["inspiration", 1], ["death_saves.failure", 2]]));
	t("lo marcado de un PJ, del bloque de la nota", used.pc_used, { hitDice: { 0: 0, 2: 1 }, inspiration: 1, successes: 0, failures: 2 });

	const cat = equipmentOf({});
	t("arma de un texto: su marca, sin la cantidad", [markedWeapon("{@weapon Jabalina} (6)", cat)?.mark, markedWeapon("{@weapon Dagger|Daga de Plata}", cat)?.weapon.id, markedWeapon("{@armor shield}", cat), markedWeapon("Cuerda", cat)], ["{@weapon Jabalina}", "dagger", null, null]);
	const made = missingWeaponAttacks(
		["{@weapon Lanza}", "{@weapon Jabalina} (6)", "{@weapon spear}", "Cuerda", "{@weapon dagger}", "{@weapon Dagger|Daga de Plata}", "{@weapon dagger|Daga +1}", "{@weapon dagger|daga +1}"],
		[{ name: "{@weapon Daga}", attack: {} }, { name: "{@weapon Jabalina}", text: "sin ataque" }],
		cat,
		(a, w) => (a.weapon = w.id),
	);
	t("ataques que faltan: uno por arma y texto propio, sin las que ya tienen ataque", made, [
		{ name: "{@weapon Lanza}", kind: "actions", attack: { weapon: "spear" } },
		{ name: "{@weapon Jabalina}", kind: "actions", attack: { weapon: "javelin" } },
		{ name: "{@weapon Dagger|Daga de Plata}", kind: "actions", attack: { weapon: "dagger" } },
		{ name: "{@weapon dagger|Daga +1}", kind: "actions", attack: { weapon: "dagger" } },
	]);
	const spear = { kind: "melee", ability: "str", damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }] }] };
	// Desde el paso 11c.3h2, la maestría es la del ataque (una lista), sin «Maestría con armas» en el personaje.
	const text = (attack: Record<string, unknown>, name = "{@weapon Lanza}") => {
		const s = readStatblock({ statblock: "dnd5e-2024", name: "X", str: 16, entries: [{ name, kind: "actions", attack, text: "Detrás." }] }, "X");
		return JSON.stringify(statblockLayout(s, { template: { ...BUILTIN_TEMPLATE }, catalog: { customConditions: [], conditionOverrides: {} } }).sections);
	};
	t("maestría: al final de la entrada, con su enlace", text({ ...spear, mastery: ["sap"] }).includes("Detrás. *Maestría:* {@mastery sap|Debilitar}"), true);
	t("maestría: también en un ataque que no es un arma, y las propias tal cual", text({ ...spear, mastery: ["topple", "Mía"] }, "Mordisco").includes("*Maestría:* {@mastery topple|Derribar}, Mía"), true);
	t("sin maestría: nada (la del arma no se pone sola)", text(spear).includes("Maestría"), false);
	t("maestría: se lee del ataque; la de antes (true), no", [readAttackRoll({ kind: "melee", mastery: "sap" })?.mastery, readAttackRoll({ kind: "melee", mastery: true })?.mastery], [["sap"], undefined]);
}

// ---------- Paso 5: «Igual a Texto» y «Sin el número de espacios» ----------
{
	setLocale("es");
	const css = appearanceCss({ text: { size: 1.2 }, heading: { sameAsText: true, size: 2, lineBelow: true }, title: { size: 2 } });
	t(
		"igual a Texto: cada opción, la del Texto o la que tiene sin cambiar; lo suyo no cuenta",
		[css.props["--sb-heading-size"], css.props["--sb-heading-color"], css.props["--sb-title-size"], css.classes.includes("has-heading-line")],
		["var(--sb-text-size, var(--sb-base-size))", "var(--sb-text-color, var(--text-normal))", "calc(var(--sb-base-size) * 2)", true],
	);
	t("igual a Texto: se lee en los estilos, no en el Texto", normalizeAppearance({ text: { sameAsText: true, size: 1 }, highlight: { sameAsText: true } }), { text: { size: 1 }, highlight: { sameAsText: true } });
	const tpl: { appearance?: TemplateAppearance } = { appearance: { heading: { size: 2, color: "red", lineBelow: true } } };
	setSameAsText(tpl, "heading");
	t("activarla borra los valores del estilo; la línea se queda", tpl.appearance, { heading: { lineBelow: true, sameAsText: true } });
	tpl.appearance = { ...tpl.appearance, text: { color: "accent" } };
	unsetSameAsText(tpl, "heading", { font: "Georgia", size: 16, weight: 400, smallCaps: false, italic: false, color: "#222222" }, 16);
	t("quitarla escribe lo que se ve en el Texto (lo cambiado del Texto antes que lo medido)", tpl.appearance?.heading, { lineBelow: true, font: "Georgia", size: 1, weight: 400, smallCaps: false, italic: false, color: "accent" });

	const fm = {
		statblock: "dnd5e-2024",
		name: "X",
		spellcasting: [{ ability: "wis", levels: [{ level: 0, spells: ["Guía"] }, { level: 1, slots: 4, spells: ["Bendición"] }, { level: 3, slots: 2, uses_per: "short" }, { level: 4, spells: ["Muro"] }] }],
	};
	const spell = statblockLayout(readStatblock(fm, "X"), { template: BUILTIN_TEMPLATE, catalog: { customConditions: [], conditionOverrides: {} } })
		.sections.flatMap((s) => s.entries)
		.find((e) => e.spell)!.spell!;
	t(
		"sin el número de espacios: solo en los niveles con casillas",
		spell.lines.map((l) => [l.label, l.bareLabel]),
		[
			["Trucos", undefined],
			["Nivel 1 (4 espacios)", "Nivel 1"],
			["Nivel 3 (2 espacios por descanso corto)", "Nivel 3 (por descanso corto)"],
			["Nivel 4", undefined],
		],
	);
	t("plantilla: guarda «Sin el número de espacios»", normalizeTemplate({ name: "A", blocks: [{ type: "section", field: "spellcasting", noSlotCount: true }] })?.blocks, [{ type: "section", field: "spellcasting", noSlotCount: true }]);
}

// ---------- Paso 6: origen y recuperación ----------
{
	setLocale("es");
	const lay6 = (entries: Record<string, unknown>[], template: Partial<StatblockTemplate> = {}, extra: Record<string, unknown> = {}) =>
		statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", entries, ...extra }, "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog: { customConditions: [], conditionOverrides: {} } })
			.sections.flatMap((s) => s.entries);
	t(
		"origen: se lee; sin tipo conocido, nada",
		[readOrigin({ type: "class", class: " Druida " }), readOrigin({ type: "subclass", subclass: "Círculo" }), readOrigin({ type: "feat", name: "Alerta" }), readOrigin({ type: "otro" }), readOrigin("class")],
		[{ type: "class", class: "Druida" }, { type: "subclass", subclass: "Círculo" }, { type: "feat", name: "Alerta" }, undefined, undefined],
	);
	t("origen: va con la entrada", readStatblock({ statblock: "dnd5e-2024", entries: [{ name: "A", origin: { type: "species" } }] }, "X").entries[0].origin, { type: "species" });
	const pc = { classes: [{ class: "Druida", level: 3, subclass: "Círculo de las Estrellas" }, { class: "Pícaro", level: 1 }], species: "Humano", background: "{@background Ermitaño}" };
	const of = (o: Record<string, unknown>) => originText(readOrigin(o), readStatblock({ statblock: "dnd5e-2024", ...pc }, "X"));
	t(
		"origen: su texto",
		[of({ type: "class" }), of({ type: "class", class: "Pícaro" }), of({ type: "subclass" }), of({ type: "subclass", subclass: "Juramento de Venganza" }), of({ type: "species" }), of({ type: "background" }), of({ type: "feat", name: "Alerta" })],
		["Druida", "Pícaro", "Círculo de las Estrellas", "Juramento de Venganza", "Humano", "Ermitaño", "Alerta"],
	);
	const feat = (name: string | undefined, entry: string) => originText(readOrigin({ type: "feat", name }), readStatblock({ statblock: "dnd5e-2024" }, "X"), entry);
	t(
		"origen: la dote por su nombre; «Dote» sin nombre o si la entrada se llama igual",
		[feat("Tocado por las Hadas", "Paso brumoso"), feat("Maestro del escudo", "{@feat Maestro del Escudo} (1/turno)"), feat(undefined, "A")],
		["Tocado por las Hadas", "Dote", "Dote"],
	);
	const wild = { kind: "traits", name: "Forma Salvaje", text: "Te transformas.", uses: 2, uses_per: "long", recharge: "short_one", origin: { type: "class" } };
	t("origen: solo con la opción", [lay6([wild], {}, pc)[0].origin, lay6([wild], { showOrigin: true }, pc)[0].origin], [undefined, "Druida"]);

	const lucky = { kind: "traits", name: "Suertuda", text: "x", uses: 3, uses_per: "long", recharge: "long" };
	t("sin redundancia: la recarga que dice lo mismo que el periodo no se escribe", lay6([lucky])[0].name, "Suertuda (3/descanso largo)");
	t("sin redundancia: la que añade algo, sí", lay6([wild])[0].name, "Forma Salvaje (2/descanso largo; recupera 1 tras un descanso corto)");
	t("sin redundancia: sin usos, la recarga es lo que hay", lay6([{ kind: "traits", name: "A", text: "x", recharge: "long" }])[0].name, "A (Se recarga tras un descanso largo)");

	const below = (e: Record<string, unknown>) => lay6([{ kind: "traits", name: "A", text: "Texto.", ...e }], { recovery: "below" })[0].recovery;
	t(
		"debajo del nombre: una línea por descanso, primero la que recupera más",
		[
			below({ uses: 2, uses_per: "long" }),
			below({ uses: 2, uses_per: "long", recharge: "short_one" }),
			below({ uses: 5, uses_per: "long", recharge: "short_half" }),
			below({ uses: 3 }),
			below({ uses: 1, uses_per: "short" }),
			below({ recharge: 5 }),
			below({}),
			below({ uses: 2, uses_per: "long", recharge: "short" }),
			below({ uses: 2, uses_per: "long", recharge: "short_or_long" }),
			below({ uses: 2, uses_per: "day", recharge: "short_one" }),
			below({ uses: 2, uses_per: "day", recharge: 6 }),
		],
		[
			["Descanso largo: todos los usos"],
			["Descanso largo: todos los usos", "Descanso corto: 1 uso"],
			["Descanso largo: todos los usos", "Descanso corto: la mitad"],
			undefined,
			["Descanso corto: todos los usos"],
			["Recarga 5–6"],
			undefined,
			["Descanso largo o corto: todos los usos"],
			["Descanso largo o corto: todos los usos"],
			["Cada día: todos los usos", "Descanso corto: 1 uso"],
			["Cada día: todos los usos", "Recarga 6"],
		],
	);
	const e = lay6([wild], { recovery: "below" })[0];
	t("debajo del nombre: el nombre solo, en su línea, y el texto en otro párrafo", [e.name, e.markdown, e.boxes?.total], ["Forma Salvaje", "***Forma Salvaje***\n\nTe transformas.", 2]);
	t(
		"plantilla: guarda el origen y la recuperación",
		normalizeTemplate({ name: "A", blocks: [], showOrigin: true, recovery: "below" }),
		{ id: "", name: "A", columns: 1, metric: false, blocks: [], showOrigin: true, recovery: "below" },
	);
}

// ---------- Ancho de la vista previa del formulario ----------
{
	// Letra de 16 px, hueco de 32 px, nota de 700 px (la lectura cómoda).
	const fit = (avail: number, columns: 1 | 2 | 3 | 4, columnWidth?: number, noteWidth = 700) => previewFit({ avail, noteWidth, base: 16, gap: 32, columns, columnWidth });
	t(
		"vista previa: dos columnas solo si caben con el ancho de la nota; si no, una con el de una columna",
		[fit(800, 2), fit(600, 2), fit(800, 2, 20), fit(600, 2, 20), fit(400, 2, 30)],
		[
			{ columns: 2, width: 700 },
			{ columns: 1, width: 334 },
			{ columns: 2, width: 672 },
			{ columns: 1, width: 320 },
			{ columns: 1, width: 400 },
		],
	);
	t("vista previa: una columna, la mitad de la nota o su ancho de columna", [fit(800, 1), fit(800, 1, 25), fit(300, 1)], [{ columns: 1, width: 350 }, { columns: 1, width: 400 }, { columns: 1, width: 300 }]);
	t("vista previa: con la nota estrecha (menos de 40em), una columna a todo su ancho", [fit(500, 2, undefined, 500), fit(500, 1, undefined, 500)], [{ columns: 1, width: 500 }, { columns: 1, width: 500 }]);
}

// ---------- 1.10, paso 6b: tres o cuatro columnas y bloques a ancho completo ----------
{
	const cols = (v: unknown) => normalizeTemplate({ name: "A", blocks: [], columns: v })?.columns;
	t("plantilla: de una a cuatro columnas; lo demás, una", [3, 4, "4", 5, 0].map(cols), [3, 4, 4, 1, 1]);
	t(
		"plantilla: guarda «Ancho completo», también dentro de un grupo",
		normalizeTemplate({ name: "A", blocks: [{ type: "line", fullWidth: true }, { type: "group", blocks: [{ type: "text", text: "x", fullWidth: true }, { type: "line", fullWidth: false }] }] })?.blocks,
		[{ type: "line", fullWidth: true }, { type: "group", blocks: [{ type: "text", text: "x", fullWidth: true }, { type: "line" }] }] as Block[],
	);
	t("statblock: lee de una a cuatro columnas", [3, "4", 5].map((v) => readStatblock({ statblock: "dnd5e-2024", name: "X", columns: v }, "X").columns), [3, 4, undefined]);

	// Letra de 16 px, hueco de 32 px: cada columna necesita 20em (320 px) en la nota.
	const fit = (avail: number, columns: 3 | 4, noteWidth: number, columnWidth?: number) => previewFit({ avail, noteWidth, base: 16, gap: 32, columns, columnWidth });
	t(
		"vista previa: tres columnas, y pierde de una en una si no caben",
		[fit(1100, 3, 1024), fit(800, 3, 1024), fit(500, 3, 1024)],
		[
			{ columns: 3, width: 1024 },
			{ columns: 2, width: 672 },
			{ columns: 1, width: 320 },
		],
	);
	t(
		"vista previa: cuatro columnas; con la nota más estrecha, las que caben en ella",
		[fit(1400, 4, 1376), fit(1100, 4, 1376), fit(2000, 4, 1000), fit(800, 4, 700)],
		[
			{ columns: 4, width: 1376 },
			{ columns: 3, width: 1024 },
			{ columns: 3, width: 1000 },
			{ columns: 2, width: 700 },
		],
	);
	t("vista previa: con ancho de columna, las que caben en la nota y en la vista previa", [fit(2000, 3, 1024, 20), fit(2000, 3, 700, 20), fit(500, 4, 1376, 20)], [{ columns: 3, width: 1024 }, { columns: 2, width: 672 }, { columns: 1, width: 320 }]);
}

// ---------- 1.10, paso 7: contadores con nombre y casillas o contador ----------
{
	setLocale("es");
	const fey = {
		name: "Tocado por las Hadas",
		text: "Tu exposición…",
		counters: [{ name: "Paso brumoso", uses: 1, recovery: ["long"] }, "x", { name: "" }, { name: "Bendición", uses: 1, recovery: ["round", 5], uses_display: "counter" }],
	};
	const read = (entries: unknown[]) => readStatblock({ statblock: "dnd5e-2024", name: "X", entries }, "X");
	const sb = read([fey]);
	t(
		"contadores: se leen con su posición; los vacíos y lo que no es un objeto, no",
		sb.entries[0].counters,
		[
			{ name: "Paso brumoso", used: 0, index: 0, recovery: [{ rest: "long", amount: "all" }], uses: 1 },
			{ name: "Bendición", used: 0, index: 3, recovery: [{ rest: "round", amount: "all" }, { dice: 5 }], uses: 1, uses_display: "counter" },
		],
	);
	t("contadores: una entrada con solo contadores se lee", read([{ counters: [{ name: "A", uses: 2 }] }]).entries.length, 1);
	t("ver: se lee en la entrada; lo desconocido, no", [read([{ name: "A", uses: 5, uses_display: "boxes" }]).entries[0].uses_display, read([{ name: "A", uses: 5, uses_display: "x" }]).entries[0].uses_display], ["boxes", undefined]);

	const ref = { kind: "counter" as const, list: "entries", index: 0, counter: 3 };
	t("contadores: su clave", useKey(ref), "entries.0.counters.3");
	applyUsed(sb, new Map([["entries.0.counters.0", 1], ["entries.0", 2]]));
	t("contadores: lo gastado", [sb.entries[0].used, sb.entries[0].counters?.map((c) => c.used)], [2, [1, 0]]);
	t("contadores: por ronda", [isPerRound(sb, ref), isPerRound(sb, { ...ref, counter: 0 })], [true, false]);
	t(
		"contadores: al quitar uno, lo gastado de los de detrás sube; mover la entrada se los lleva",
		[
			[...remapListKeys(new Map([["entries.0.counters.0", 1], ["entries.0.counters.3", 1], ["entries.1.counters.0", 1]]), "entries.0.counters", removeMove(0))],
			[...remapListKeys(new Map([["entries.0.counters.3", 1]]), "entries", (x) => (x === 0 ? 2 : x))],
		],
		[
			[
				["entries.0.counters.2", 1],
				["entries.1.counters.0", 1],
			],
			[["entries.2.counters.3", 1]],
		],
	);
	t(
		"contadores: un hueco en medio se queda al guardar (lo gastado va por posición); los del final, no",
		cleanDraft({ entries: [{ name: "A", counters: [{ name: "" }, { name: "B", uses: 1 }, { name: "" }] }] }).entries,
		[{ name: "A", counters: [{}, { name: "B", uses: 1 }] }],
	);

	const lay7 = (entries: Record<string, unknown>[]) =>
		statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", entries }, "X"), { template: { ...BUILTIN_TEMPLATE }, catalog: { customConditions: [], conditionOverrides: {} } });
	const entry = lay7([fey]).sections.flatMap((s) => s.entries)[0];
	t(
		"contadores: su nombre con el paréntesis y sus casillas (o su contador)",
		entry.counters?.map((c) => [c.name, c.boxes?.total, c.boxes?.counter ?? false]),
		[
			["Paso brumoso (1/descanso largo)", 1, false],
			["Bendición (1/ronda; recarga 5–6)", 1, true],
		],
	);
	t("contadores: la entrada sin usos, sin casillas propias", entry.boxes, undefined);
	t("contadores: cuentan como casillas (para «Restablecer usos»)", hasBoxes(lay7([{ name: "A", counters: [{ name: "B", uses: 1 }] }])), true);
	const shown = (o: Record<string, unknown>) => lay7([{ name: "A", ...o }]).sections.flatMap((s) => s.entries)[0].boxes?.counter ?? false;
	t(
		"ver: automático, casillas hasta 5 y contador desde 6 (2026-12-14); o lo elegido",
		[shown({ uses: 5 }), shown({ uses: 6 }), shown({ uses: 6, uses_display: "boxes" }), shown({ uses: 2, uses_display: "counter" }), shown({ recharge: 5 })],
		[false, true, false, true, false],
	);
}

// ---------- 1.10, paso 7 (revisado): opciones de plantilla ----------
{
	setLocale("es");
	t(
		"plantilla: «Usos» y «Contador» se guardan; lo desconocido, no",
		[normalizeTemplate({ name: "A", blocks: [], usesDisplay: "counter", counterShows: "used" }), normalizeTemplate({ name: "A", blocks: [], usesDisplay: "x", counterShows: "x" })].map((x) => [x?.usesDisplay, x?.counterShows]),
		[
			["counter", "used"],
			[undefined, undefined],
		],
	);
	const box = (o: Record<string, unknown>, template: Partial<StatblockTemplate>) =>
		statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ name: "A", ...o }] }, "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog: { customConditions: [], conditionOverrides: {} } }).sections.flatMap((s) => s.entries)[0].boxes;
	t(
		"plantilla: «Usos» manda salvo lo que elija la entrada; «Contador: Usados»",
		[box({ uses: 2 }, { usesDisplay: "counter" })?.counter, box({ uses: 6 }, { usesDisplay: "boxes" })?.counter, box({ uses: 6, uses_display: "counter" }, { usesDisplay: "boxes" })?.counter, box({ uses: 6 }, { counterShows: "used" })?.countUsed],
		[true, undefined, true, true],
	);
	t("apariencia: el estilo «Contador»", appearanceCss({ counter: { weight: 600 } }).props, { "--sb-counter-weight": "600" });
}
