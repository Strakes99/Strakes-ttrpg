// 1.6, paso 7a: los datos nuevos de la maqueta final del formulario, su dibujo, las plantillas, el importador y la
// lectura de las notas de antes.
import { setTranslateContent, TC } from "../src/i18n";
import { altBonus, attackBonus, PhraseContext } from "../src/statblock/attacks";
import { readAttackRoll, readStatblock } from "../src/statblock/data";
import {
	ALIGNMENT_LAW,
	ALIGNMENT_MORAL,
	alignmentName,
	composeAlignment,
	distancesIn,
	parseAlignment,
	speedLine,
	StatblockLayout,
	statblockLayout,
} from "../src/statblock/layout";
import { convertDraft } from "../src/statblock/notes";
import { isPerRound, parseUsed, renameKeys } from "../src/statblock/uses";
import { applyUsed } from "../src/statblock/uses";
import { BUILTIN_TEMPLATE, normalizeTemplate } from "../src/statblock/template";
import { convertMonster, legendaryGroupIndex } from "../src/statblock/import5e";
import { setLocale, t } from "./helpers";

const catalog = { customConditions: [], conditionOverrides: {} };
const sb = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", ...fm }, "Criatura");
const lay = (fm: Record<string, unknown>, metric = false): StatblockLayout => statblockLayout(sb(fm), { template: { ...BUILTIN_TEMPLATE, ...(metric ? { alsoUnits: ["meters" as const] } : {}) }, catalog });
const spellLines = (l: StatblockLayout) => l.sections.flatMap((s) => s.entries.flatMap((e) => e.spell?.lines ?? []));

setLocale("es");
setTranslateContent(true);

// ---------- Salvaciones, herramientas, armaduras y armas ----------
{
	const l = lay({
		cr: "5",
		dex: 14,
		con: 10,
		save_proficiencies: ["con"],
		save_expertise: ["dex"],
		tools: [{ name: "Herramientas de ladrón", ability: "dex", proficiency: "expertise" }, { name: "Laúd", value: 5 }, { name: "Dados" }],
		armor_proficiencies: ["light", "Shields", "Escudos de torre"],
		weapon_proficiencies: ["simple", "Espadas cortas"],
	});
	t("pericia en salvaciones: dos veces el BC, en la línea de salvaciones", l.values.saves?.value, "Des +8, Con +3");
	t("herramientas: con pericia, con valor escrito y sin característica", l.values.tools?.value, "Herramientas de ladrón +8, Laúd +5, Dados");
	t("armaduras y armas: las conocidas traducidas, lo demás tal cual", [l.values.armorProficiencies?.value, l.values.weaponProficiencies?.value], ["Ligeras, Escudos, Escudos de torre", "Sencillas, {@weapon shortsword|Espadas Cortas}"]);
	t("campos nuevos: sus etiquetas", [l.values.tools?.label, l.values.armorProficiencies?.label, l.values.weaponProficiencies?.label], ["Herramientas", "Armaduras", "Armas"]);
}

// ---------- Distancias, velocidades y sentidos ----------
{
	t("distancias: ft., feet, foot, pies, pie y '", distancesIn("a 10 ft. de, 20 feet, 1 foot, 30 pies, 5 pie y 40'", { main: "feet", also: [], feet: "word" }), "a 10 pies de, 20 pies, 1 pies, 30 pies, 5 pies y 40 pies");
	t("distancias: con metros y abreviadas; lo que no es distancia, igual", [distancesIn("teletransporte 30 pies", { main: "feet", also: ["meters"], feet: "symbol" }), distancesIn("the creature's 3 eyes", { main: "feet", also: [], feet: "word" })], ["teletransporte 30' (9 m)", "the creature's 3 eyes"]);
	t("otras velocidades, detrás, con sus distancias", lay({ speed: { walk: 30, fly: 60 }, hover: true, speed_other: ["teletransporte 30 ft."] }).values.speed?.value, "30 pies, Volar 60 pies (flotar), teletransporte 30 pies");
	t("«Caminar» escrito (walkLabel)", speedLine(sb({ speed: { walk: 30 } }), { main: "feet", also: [], feet: "ft" }, true), "Caminar 30 ft");
	t("otros sentidos con sus distancias", lay({ senses_other: ["eco 60 ft."], wis: 10 }).values.senses?.value, "eco 60 pies; Percepción pasiva 10");
}

// ---------- Defensas ----------
t(
	"frases de daño no mágico: traducidas; «weapons» se lee como «attacks»",
	lay({ resistances: ["bludgeoning, piercing, and slashing from nonmagical weapons", "Bludgeoning, Piercing, and Slashing from Nonmagical Attacks that aren't Silvered", "fire"] }).values.resistances?.value,
	"Contundente, perforante y cortante de ataques no mágicos, Contundente, perforante y cortante de ataques no mágicos que no sean de plata, Fuego",
);

// ---------- Alineamientos compuestos ----------
t(
	"alineamientos: los dos selectores",
	[
		composeAlignment("lawful", "good"),
		composeAlignment("neutral", "neutral"),
		composeAlignment("any", "non_good"),
		composeAlignment("non_lawful", "any"),
		composeAlignment("neutral", "any"),
		composeAlignment("non_lawful", "good"),
		composeAlignment("non_lawful", "non_good"),
		composeAlignment("unaligned", undefined),
		composeAlignment("lawful", undefined),
	],
	["Lawful Good", "Neutral", "Any Non-Good Alignment", "Any Non-Lawful Alignment", "Any Neutral Alignment", "Neutral Good or Chaotic Good", "Any Non-Lawful and Non-Good Alignment", "Unaligned", ""],
);
t(
	"alineamientos: cada combinación se lee de vuelta y da lo mismo",
	ALIGNMENT_LAW.flatMap((law) => ALIGNMENT_MORAL.map((moral) => composeAlignment(law, moral))).every((a) => {
		const p = parseAlignment(a);
		return p !== null && composeAlignment(p.law, p.moral) === a;
	}),
	true,
);
t("alineamientos: lo que no es una combinación, null", [parseAlignment("Chaotic Stupid"), parseAlignment("")], [null, null]);
t(
	"alineamientos compuestos traducidos y en femenino",
	[alignmentName("Neutral Good or Chaotic Good", "f"), alignmentName("Any Non-Lawful and Non-Good Alignment", "m"), alignmentName("Good or Chaotic Stupid", "m")],
	["Neutral Buena o Caótica Buena", "Cualquier Alineamiento No Legal y No Bueno", "Good or Chaotic Stupid"],
);

// ---------- Conjuros ----------
{
	const old = lay({ cr: "5", int: 16, spellcasting: [{ ability: "int", at_will: ["{@spell Light}"], per_day: [{ uses: 1, recovery: ["day"], spells: ["{@spell Fly}"] }] }] });
	t(
		"nota de antes: «A voluntad» es la primera lista, y el clic lleva a donde estará al guardar",
		spellLines(old).map((x) => [x.label, x.target, !!x.boxes]),
		[
			["A voluntad", "spell:0:perDay:0", false],
			["1/día", "spell:0:perDay:1", true],
		],
	);
	const l = lay({
		cr: "5",
		int: 16,
		spellcasting: [
			{
				ability: "int",
				per_day: [
					{ uses: 2, uses_per: "short", spells: ["{@spell A}"] },
					{ uses: 2, uses_per: "short", each: true, spells: ["{@spell B}"] },
					{ uses: 3, recharge: "short_one", spells: ["{@spell C}"] },
					{ recharge: 5, spells: ["{@spell D}"] },
					{ uses_per: "will", spells: ["{@spell E}"] },
				],
				levels: [
					{ level: 1, slots: 4, spells: ["{@spell F}"] },
					{ level: 2, slots: 2, uses_per: "short", spells: ["{@spell G}"] },
					{ level: 3, slots: 3, recharge: "short_half", spells: ["{@spell H}"] },
				],
			},
		],
	});
	t(
		"listas y niveles: periodo, cada uno, recarga parcial, solo recarga y «A voluntad» donde se ponga",
		spellLines(l).map((x) => x.label),
		[
			"2/descanso corto",
			"2/descanso corto cada uno",
			"3/día; recupera 1 tras un descanso corto",
			"Recarga 5–6",
			"A voluntad",
			"Nivel 1 (4 espacios)",
			"Nivel 2 (2 espacios por descanso corto)",
			"Nivel 3 (3 espacios; recupera la mitad tras un descanso corto)",
		],
	);
	t(
		"listas: casillas de usos, de cada conjuro o una de recarga; «A voluntad», ninguna",
		spellLines(l).map((x) => x.boxes?.total ?? x.spells[0].boxes?.total ?? 0),
		[2, 2, 3, 1, 0, 4, 2, 3],
	);
	const r = sb({ spellcasting: [{ per_day: [{ uses: 1, uses_per: "round", spells: ["{@spell A}"] }, { uses: 1, spells: ["{@spell B}"] }], levels: [{ level: 1, slots: 1, uses_per: "round", spells: ["{@spell C}"] }] }] });
	t(
		"por ronda: también las listas y los niveles",
		[isPerRound(r, { kind: "perDay", block: 0, index: 0 }), isPerRound(r, { kind: "perDay", block: 0, index: 1 }), isPerRound(r, { kind: "level", block: 0, index: 0 })],
		[true, false, true],
	);
	const stats = (fm: Record<string, unknown>) => lay(fm).sections[0].entries.map((e) => e.spell?.stats?.map((s) => s.value) ?? null);
	t(
		"CD y ataque: en el primer bloque de cada característica; los escritos, siempre",
		stats({
			cr: "5",
			int: 16,
			wis: 12,
			spellcasting: [
				{ name: "A", ability: "int", per_day: [{ spells: ["{@spell X}"] }] },
				{ name: "B", ability: "int", per_day: [{ spells: ["{@spell X}"] }] },
				{ name: "C", ability: "int", dc: 17, per_day: [{ spells: ["{@spell X}"] }] },
				{ name: "D", ability: "wis", per_day: [{ spells: ["{@spell X}"] }] },
				{ name: "E", attack: 9, per_day: [{ spells: ["{@spell X}"] }] },
			],
		}),
		[["14", "+6"], null, ["17", "+6"], ["12", "+4"], ["+9"]],
	);
}

// ---------- Ataques: pericia y bonificador alternativo completo ----------
{
	const ctx: PhraseContext = { scores: { str: 8, dex: 15, wis: 16 }, pb: 2, t: TC, distance: (n) => `${n} pies`, areaSize: (n) => `${n}`, hl: (s) => s };
	const a = readAttackRoll({ ability: "dex", proficient: "expertise", to_hit_alt: { ability: "wis", magic: 1, text: "con shillelagh" } })!;
	t("pericia en ataques: dos veces el BC; se lee de «proficient: expertise»", [a.expertise, attackBonus(a, ctx)], [true, 6]);
	t("bonificador alternativo: su característica, competencia y mágico", altBonus(a.to_hit_alt!, a, ctx), 6);
	const l = lay({ cr: "1", str: 14, entries: [{ kind: "actions", name: "Golpe", attack: { ability: "str", targets: { count: 1, what: "target", text: "a 10 feet o menos" }, damage: [{ parts: [{ dice: "1d6", mod: true, type: "bludgeoning" }] }] } }] });
	t("objetivos: las distancias escritas siguen la plantilla", l.sections[0].entries[0].markdown.includes("a 10 pies o menos"), true);
}

// ---------- Plantillas ----------
{
	const n = normalizeTemplate({ id: "x", name: "X", blocks: [{ type: "abilities", style: "2024" }, { type: "property", field: "speed", walkLabel: true }, { type: "property", field: "tools" }] });
	t("plantillas: estilo 2024, «Caminar» escrito y los campos nuevos se conservan", n?.blocks, [{ type: "abilities", style: "2024" }, { type: "property", field: "speed", walkLabel: true }, { type: "property", field: "tools" }]);
	t("plantilla de serie: características con el estilo 2024", JSON.stringify(BUILTIN_TEMPLATE.blocks).includes('{"type":"abilities","style":"2024"}'), true);
}

// ---------- Notas de antes: conversión al guardar desde el formulario ----------
{
	const draft: Record<string, unknown> = {
		actions: [{ name: "A" }],
		entries: [{ name: "Bastón", attack: { to_hit_alt: { value: 4, text: "x" } } }],
		spellcasting: [{ hide_dc: true, at_will: ["{@spell Light}"], per_day: [{ uses: 1, spells: ["{@spell Fly}"] }, { uses: 2, each: true, spells: ["{@spell Fog}"] }] }, { name: "Otro", per_day: { uses: 1, spells: ["x"] } }],
	};
	const keys = convertDraft(draft);
	t(
		"convertDraft: «A voluntad» a la primera lista, sin hide_dc, value → to_hit",
		[draft.spellcasting, (draft.entries as Record<string, unknown>[]).map((e) => e.attack)],
		[
			[
				{
					per_day: [
						{ recovery: ["will"], spells: ["{@spell Light}"] },
						{ uses: 1, spells: ["{@spell Fly}"] },
						{ uses: 2, each: true, spells: ["{@spell Fog}"] },
					],
				},
				{ name: "Otro", per_day: { uses: 1, spells: ["x"] } },
			],
			[{ to_hit_alt: { text: "x", to_hit: 4 } }, undefined],
		],
	);
	t("convertDraft: las claves de lo gastado", [...keys], [
		["actions.0", "entries.1"],
		["spellcasting.0.per_day.0", "spellcasting.0.per_day.1"],
		["spellcasting.0.per_day.1", "spellcasting.0.per_day.2"],
	]);
	t(
		"renameKeys: las listas bajan, con «cada uno»; las entradas de antes que no existen, fuera",
		[...renameKeys(parseUsed("spellcasting.0.per_day.0: 1\nspellcasting.0.per_day.1/Fog: 2\nactions.0: 1\ntraits.5: 1\nlegendary: 2"), keys)],
		[
			["spellcasting.0.per_day.1", 1],
			["spellcasting.0.per_day.2/Fog", 2],
			["entries.1", 1],
			["legendary", 2],
		],
	);
	// Sin guardar, la nota de antes sigue con sus claves: lo gastado se lee igual.
	const r = sb({ spellcasting: [{ at_will: ["{@spell Light}"], per_day: [{ uses: 2, spells: ["{@spell Fly}"] }] }] });
	applyUsed(r, parseUsed("spellcasting.0.per_day.0: 1"));
	t("nota de antes sin guardar: lo gastado de sus listas", r.spellcasting[0].per_day.map((p) => p.used), [0, 1]);
}

// ---------- Importador ----------
{
	const ctx = { groups: legendaryGroupIndex([]), headings: { regionalEffects: "Regional Effects" } };
	const conv = (m: Record<string, unknown>) => convertMonster({ name: "Test Beast", source: "XMM", cr: "5", int: 18, ...m }, ctx).data as Record<string, unknown>;
	t(
		"importador: la frase no mágica, con su forma de guardar",
		conv({ resist: [{ resist: ["bludgeoning", "piercing", "slashing"], note: "from nonmagical weapons", cond: true }] }).resistances,
		["bludgeoning, piercing, and slashing from nonmagical attacks"],
	);
	const block = (header: string) => (conv({ spellcasting: [{ name: "Spellcasting", type: "spellcasting", ability: "int", headerEntries: [header], will: ["{@spell Light|XPHB}"] }] }).spellcasting as Record<string, unknown>[])[0];
	t(
		"importador: CD y ataque solo si no son los calculados",
		[block("spell save {@dc 15}, {@hit 7} to hit"), block("spell save {@dc 16}, {@hit 8} to hit")].map((b) => [b.dc, b.attack, b.hide_dc]),
		[
			[undefined, undefined, undefined],
			[16, 8, undefined],
		],
	);
}
