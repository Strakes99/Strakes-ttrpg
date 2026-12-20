// 1.5.2, paso 2: los cálculos y la frase de los ataques y las salvaciones con campos (formato de 2024).
import { setTranslateContent, TC } from "../src/i18n";
import { attackBonus, attackMarkdown, partAverage, PhraseContext, saveDc, saveMarkdown } from "../src/statblock/attacks";
import { readAttackRoll, readSaveRoll, readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

/** Un contexto como el del statblock: Goblin (Fue 8, Des 15), competencia +2; lo resaltado, entre corchetes. */
function ctx(lang: "en" | "es", metric = false): PhraseContext {
	setLocale(lang);
	setTranslateContent(true);
	const unit = lang === "en" ? "ft." : "pies";
	const m = (n: number) => String(Math.round(n * 3) / 10).replace(".", lang === "es" ? "," : ".");
	return {
		scores: { str: 8, dex: 15, con: 10 },
		pb: 2,
		t: TC,
		distance: (feet, long) => {
			const f = long !== undefined ? `${feet}/${long} ${unit}` : `${feet} ${unit}`;
			return metric ? `${f} (${long !== undefined ? `${m(feet)}/${m(long)}` : m(feet)} m)` : f;
		},
		areaSize: (feet) => (metric ? `${TC("sbAttack.areaSize", { n: feet })} (${TC("statblock.meters", { n: m(feet) })})` : TC("sbAttack.areaSize", { n: feet })),
		hl: (s) => `[${s}]`,
	};
}
const atk = (v: Record<string, unknown>) => readAttackRoll(v)!;
const sv = (v: Record<string, unknown>) => readSaveRoll(v)!;

// ---------- Cálculos ----------
{
	const c = ctx("en");
	t("bono: característica + competencia", attackBonus(atk({ ability: "dex" }), c), 4);
	t("bono: + mágico + ajuste; sin competencia", [attackBonus(atk({ ability: "str", magic: 2, adjust: 1 }), c), attackBonus(atk({ ability: "dex", proficient: false }), c)], [4, 2]);
	t("bono: el escrito a mano manda", attackBonus(atk({ ability: "dex", to_hit: 7 }), c), 7);
	t("CD: la escrita; si no, 8 + competencia + característica; sin nada, ninguna", [saveDc(sv({ ability: "dex", dc: 15 }), c), saveDc(sv({ ability: "dex", dc_ability: "con" }), c), saveDc(sv({ ability: "dex" }), c)], [15, 10, undefined]);
	t("promedio: dados + lo que se suma; a mano; fijo; al menos 1", [partAverage({ dice: "1d6", mod: true }, 2), partAverage({ dice: "2d6", average: 9 }), partAverage({ dice: "1" }), partAverage({ dice: "1d4", mod: true }, -4)], [5, 9, 1, 1]);
}

// ---------- Frases en inglés ----------
{
	const c = ctx("en");
	t(
		"inglés: cuerpo a cuerpo",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }] }] }), c),
		"*Melee Attack Roll:* [+4], reach 5 ft. *Hit:* [5 (1d6 + 2) Slashing damage].",
	);
	t(
		"inglés: a distancia con rango largo y daño condicional",
		attackMarkdown(atk({ kind: "ranged", ability: "dex", range: "80/320", damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }, { dice: "1d4", type: "piercing", text: "if the attack roll had Advantage" }] }] }), c),
		"*Ranged Attack Roll:* [+4], range 80/320 ft. *Hit:* [5 (1d6 + 2) Piercing damage] plus [2 (1d4) Piercing damage] if the attack roll had Advantage.",
	);
	t(
		"inglés: ambos, bono alternativo, opciones con «or», objetivo con condición, texto antes",
		attackMarkdown(
			atk({
				kind: "both",
				ability: "str",
				range: "5, 20/60",
				to_hit_alt: { value: 4, text: "with shillelagh" },
				targets: { count: 1, what: "creature", text: "that is grappled" },
				damage: [{ parts: [{ dice: "1d6", type: "bludgeoning" }] }, { parts: [{ dice: "1d8", type: "bludgeoning", text: "if wielded with two hands" }] }],
				before: "In response,",
			}),
			c,
		),
		"In response, *Melee or Ranged Attack Roll:* [+1] ([+4] with shillelagh), reach 5 ft. or range 20/60 ft., one creature that is grappled. *Hit:* [3 (1d6) Bludgeoning damage], or [4 (1d8) Bludgeoning damage] if wielded with two hands.",
	);
	t(
		"inglés: «Si falla» con un texto en mayúscula, otra frase; tras «:», sin punto",
		[
			saveMarkdown(sv({ ability: "str", dc: 12, fail: { damage: [{ parts: [{ dice: "3d6", type: "fire" }] }], text: "The target is pushed." } }), c),
			attackMarkdown(atk({ ability: "str", damage: [{ parts: [{ dice: "1d6", type: "slashing", text: ", and the target suffers one of these effects:" }] }] }), c),
		],
		[
			"*[Strength] Saving Throw:* [DC 12]. *Failure:* [10 (3d6) Fire damage]. The target is pushed.",
			"*Melee Attack Roll:* [+1]. *Hit:* [3 (1d6) Slashing damage], and the target suffers one of these effects:",
		],
	);
	t(
		"inglés: dos distancias en un tipo que no es «ambos»: el alcance es la primera; el rango, la última",
		[attackMarkdown(atk({ kind: "melee", range: "5, 20/60" }), c), attackMarkdown(atk({ kind: "ranged", range: "5, 20/60" }), c)],
		["*Melee Attack Roll:* [+2], reach 5 ft.", "*Ranged Attack Roll:* [+2], range 20/60 ft."],
	);
	t(
		"inglés: «ambos» con solo rango (como lo guardaba la 1.5.2): es el rango, no el alcance",
		attackMarkdown(atk({ kind: "both", range: "20/60" }), c),
		"*Melee or Ranged Attack Roll:* [+2], range 20/60 ft.",
	);
	t("inglés: un objetivo sin más no se escribe; dos o más, sí", [attackMarkdown(atk({ targets: { count: 1 } }), c), attackMarkdown(atk({ targets: { count: 3, what: "target", up_to: true } }), c)], ["*Melee Attack Roll:* [+2].", "*Melee Attack Roll:* [+2], up to three targets."]);
	t(
		"inglés: salvación con área, fallo y éxito",
		saveMarkdown(sv({ ability: "dex", dc: 15, targets: { count: "each", what: "creature", area: { shape: "cone", size: 30 } }, fail: { damage: [{ parts: [{ dice: "6d6", type: "fire" }] }], text: "and has the Prone condition" }, success: "half" }), c),
		"*[Dexterity] Saving Throw:* [DC 15], each creature in a [30-foot Cone]. *Failure:* [21 (6d6) Fire damage] and has the Prone condition. *Success:* Half damage.",
	);
	t(
		"inglés: salvación tras el impacto",
		attackMarkdown(atk({ ability: "str", damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }] }], save: { ability: "con", dc: 13, fail: { text: "The target is cursed" } } }), c),
		"*Melee Attack Roll:* [+1]. *Hit:* [2 (1d6 − 1) Piercing damage]. *[Constitution] Saving Throw:* [DC 13]. *Failure:* The target is cursed.",
	);
	t("inglés: línea con ancho; daño fijo; tipo propio", [
		saveMarkdown(sv({ ability: "dex", targets: { area: { shape: "line", size: 60, width: 5 } } }), c),
		attackMarkdown(atk({ damage: [{ parts: [{ dice: "1", type: "piercing" }, { dice: "1d4", type: "holy" }] }] }), c),
	], ["*[Dexterity] Saving Throw:* each creature in a [60-foot-long, 5-foot-wide Line].", "*Melee Attack Roll:* [+2]. *Hit:* [1 Piercing damage] plus [2 (1d4) holy damage]."]);
}

// ---------- Frases en español (con metros) ----------
{
	const c = ctx("es", true);
	t(
		"español: cuerpo a cuerpo, con metros",
		attackMarkdown(atk({ ability: "dex", range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }, { dice: "2d6", type: "necrotic" }] }] }), c),
		"*Tirada de ataque cuerpo a cuerpo:* [+4], alcance 5 pies (1,5 m). *Impacto:* [5 (1d6 + 2) de daño cortante] más [7 (2d6) de daño necrótico].",
	);
	t(
		"español: salvación con esfera, cada criatura y éxito con texto",
		saveMarkdown(sv({ ability: "con", dc_ability: "dex", targets: { count: "each", area: { shape: "sphere", size: 20 } }, fail: { damage: [{ parts: [{ dice: "8d6", type: "fire" }] }] }, success: "text", success_text: "no le pasa nada" }), c),
		"*Tirada de salvación de [Constitución]:* [CD 12], cada criatura en una [esfera de 20 pies (6 m) de radio]. *Fallo:* [28 (8d6) de daño de fuego]. *Éxito:* no le pasa nada.",
	);
	t("español: hasta dos criaturas; un objetivo con condición", [attackMarkdown(atk({ targets: { count: 2, up_to: true } }), c), attackMarkdown(atk({ targets: { what: "target", text: "que no esté agarrado" } }), c)], [
		"*Tirada de ataque cuerpo a cuerpo:* [+2], hasta dos criaturas.",
		"*Tirada de ataque cuerpo a cuerpo:* [+2], un objetivo que no esté agarrado.",
	]);
	t(
		"español: texto detrás de cada parte, sin resaltar, entre los «más»",
		attackMarkdown(
			atk({
				ability: "str",
				damage: [
					{
						parts: [
							{ dice: "1d6", mod: true, type: "slashing" },
							{ dice: "1d4", type: "slashing", text: "si el objetivo tiene menos de la mitad de PG" },
							{ dice: "1d6", bonus: 4, type: "poison", text: "si la tirada de ataque tenía ventaja" },
						],
					},
				],
			}),
			c,
		),
		"*Tirada de ataque cuerpo a cuerpo:* [+1]. *Impacto:* [2 (1d6 − 1) de daño cortante] más [2 (1d4) de daño cortante] si el objetivo tiene menos de la mitad de PG más [7 (1d6 + 4) de daño de veneno] si la tirada de ataque tenía ventaja.",
	);
}
setTranslateContent(false);
setLocale("en");

// ---------- Paso 3: en la maqueta del statblock ----------
{
	setLocale("en");
	setTranslateContent(false);
	const fm = {
		statblock: "dnd5e-2024",
		name: "Goblin",
		cr: "1/4",
		str: 8,
		dex: 15,
		actions: [
			{ name: "Scimitar", attack: { ability: "dex", range: "5", damage: [{ parts: [{ dice: "1d6", mod: true, type: "slashing" }] }] }, text: "{@Name} grins." },
			{ name: "Shortbow", attack: { kind: "ranged", ability: "dex", range: "80/320", damage: [{ parts: [{ dice: "1d6", mod: true, type: "piercing" }] }] } },
		],
		bonus_actions: [{ name: "Spit", save: { ability: "dex", dc: 12, targets: { area: { shape: "line", size: 15, width: 5 } } } }],
	};
	const md = (metric: boolean) => {
		const l = statblockLayout(readStatblock(fm, "Goblin"), { template: { ...BUILTIN_TEMPLATE, ...(metric ? { alsoUnits: ["meters" as const] } : {}) }, catalog: { customConditions: [], conditionOverrides: {} } });
		return l.sections.flatMap((s) => s.entries.map((e) => e.markdown));
	};
	const hl = (x: string) => `<span class="strakes-stat-hl">${x}</span>`;
	// Con la marca de su daño (1.10, paso 10a): el color lo pone el CSS con «Colores del daño».
	const dmg = (s: string) => `<span class="strakes-stat-hl strakes-dmg is-physical">${s}</span>`;
	t("maqueta: la frase, resaltada, y el texto detrás con {@Name}", md(false)[0], `***Scimitar:*** *Melee Attack Roll:* ${hl("+4")}, reach 5 ft. *Hit:* ${dmg("5 (1d6 + 2) Slashing damage")}. The goblin grins.`);
	t("maqueta: rango largo con metros", md(true)[1], `***Shortbow:*** *Ranged Attack Roll:* ${hl("+4")}, range 80/320 ft. (24/96 m). *Hit:* ${dmg("5 (1d6 + 2) Piercing damage")}.`);
	t("maqueta: salvación en las acciones adicionales", md(false)[2], `***Spit:*** *${hl("Dexterity")} Saving Throw:* ${hl("DC 12")}, each creature in a ${hl("15-foot-long, 5-foot-wide Line")}.`);
}

// Salvaciones de dos características («Fuerza o Destreza», 2026-12-07): `ability: [str, dex]` en la nota.
t("dos características: las dos, distintas", sv({ ability: ["str", "dex"] }).checks, ["str", "dex"]);
t("una lista con una sola, o con la misma dos veces: una", [sv({ ability: ["con"] }).checks, sv({ ability: ["dex", "DEX"] }).checks], [["con"], ["dex"]]);
t("una lista vacía: sin salvación; otro texto, tal cual (11c.3h2)", [readSaveRoll({ ability: [] }), readSaveRoll({ ability: ["x"] })?.checks], [undefined, ["x"]]);
t("inglés: «Strength or Dexterity»", saveMarkdown(sv({ ability: ["str", "dex"], dc: 13 }), ctx("en")), "*[Strength] or [Dexterity] Saving Throw:* [DC 13].");
t("español: «Fuerza o Destreza»", saveMarkdown(sv({ ability: ["str", "dex"], dc: 13 }), ctx("es")), "*Tirada de salvación de [Fuerza] o [Destreza]:* [CD 13].");
