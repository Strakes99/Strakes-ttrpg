import { Ability, Advantage, Bonus, bonusValue, NumOrText, pcLevel, Proficiency, SKILLS, Statblock } from "./data";
import { EquipmentCatalog, gearArmors } from "./equipment";

/**
 * Cálculos de los statblocks (1.4). Regla general: un valor calculado se guarda vacío y se calcula al
 * dibujar; si se escribe a mano, manda lo escrito. Todo devuelve `undefined` cuando falta lo
 * necesario para calcularlo (y entonces no se dibuja nada).
 */

/** Modificador de una puntuación: (puntuación − 10) / 2, hacia abajo. */
export function abilityMod(score: number): number {
	return Math.floor((score - 10) / 2);
}

/** «+3», «−1» (con el signo menos tipográfico, como en los libros), «+0». */
export function signed(n: number): string {
	return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}

/** Un valor a mano: un número con signo, o el texto tal cual. */
export function signedValue(v: NumOrText): string {
	return typeof v === "number" ? signed(v) : v;
}

/** Valor numérico de un VD («1/2» → 0,5; «10» → 10). Texto que no es un VD → undefined. */
export function crValue(cr: string): number | undefined {
	const s = cr.trim().replace("½", "1/2").replace("¼", "1/4").replace("⅛", "1/8");
	const frac = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
	if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : undefined;
	return /^\d+(\.\d+)?$/.test(s) ? Number(s) : undefined;
}

/** PX por VD (tabla oficial). El VD 0 da 10 PX (0 si la criatura no tiene ataques eficaces: a mano). */
const XP_BY_CR: [number, number][] = [
	[0, 10], [0.125, 25], [0.25, 50], [0.5, 100], [1, 200], [2, 450], [3, 700], [4, 1100], [5, 1800], [6, 2300],
	[7, 2900], [8, 3900], [9, 5000], [10, 5900], [11, 7200], [12, 8400], [13, 10000], [14, 11500], [15, 13000],
	[16, 15000], [17, 18000], [18, 20000], [19, 22000], [20, 25000], [21, 33000], [22, 41000], [23, 50000],
	[24, 62000], [25, 75000], [26, 90000], [27, 105000], [28, 120000], [29, 135000], [30, 155000],
];

/** PX de la tabla para un VD, o undefined si no está en ella. */
export function xpForCr(cr: string): number | undefined {
	const v = crValue(cr);
	return v === undefined ? undefined : XP_BY_CR.find(([c]) => c === v)?.[1];
}

/** PX en la guarida (regla de 2024): los del VD siguiente. */
export function lairXpForCr(cr: string): number | undefined {
	const v = crValue(cr);
	if (v === undefined) return undefined;
	const i = XP_BY_CR.findIndex(([c]) => c === v);
	return i >= 0 && i + 1 < XP_BY_CR.length ? XP_BY_CR[i + 1][1] : undefined;
}

/** Bonificador por competencia por VD: +2 hasta 4, +3 hasta 8… +9 en 29–30. */
export function pbForCr(cr: string): number | undefined {
	const v = crValue(cr);
	if (v === undefined || v > 30) return undefined;
	return v < 5 ? 2 : Math.ceil(v / 4) + 1;
}

/** El BC de un personaje por su nivel (1.10, paso 2): +2 de 1 a 4, +3 de 5 a 8… hasta +6 desde 17. */
export function pbForLevel(level: number): number | undefined {
	if (level < 1) return undefined;
	return 2 + Math.floor((Math.min(level, 20) - 1) / 4);
}

/** Media de una fórmula de dados («20d10 + 40» → 150; «2d8+2» → 11). Undefined si no se entiende. */
export function averageHp(formula: string): number | undefined {
	const s = formula.replace(/\s+/g, "").replace(/[−–]/g, "-");
	if (!s || !/^[+-]?(\d+d\d+|\d+)([+-](\d+d\d+|\d+))*$/i.test(s)) return undefined;
	let total = 0;
	for (const m of s.matchAll(/([+-]?)(\d+)(?:d(\d+))?/gi)) {
		const sign = m[1] === "-" ? -1 : 1;
		const n = Number(m[2]);
		total += sign * (m[3] ? (n * (Number(m[3]) + 1)) / 2 : n);
	}
	return Math.floor(total);
}

/** Valores derivados de un statblock, ya resueltos (lo escrito a mano manda). */
export interface Derived {
	/** El nivel de un PJ (1.10, paso 2): el escrito o la suma de sus clases. En una criatura, undefined. */
	level?: NumOrText;
	hp?: NumOrText;
	pb?: NumOrText;
	/** BC como número, si lo es (para los cálculos). */
	pbNum?: number;
	xp?: NumOrText;
	xpLair?: NumOrText;
	/** Modificador de iniciativa (número) o el texto escrito. */
	initiative?: NumOrText;
	mods: Partial<Record<Ability, number>>;
	saves: Partial<Record<Ability, NumOrText>>;
	/** Habilidades con competencia, pericia o valor escrito (o todas, con `all`). */
	skills: Record<string, NumOrText>;
	passivePerception?: NumOrText;
	/**
	 * Ventaja (`advantage`) o desventaja (`disadvantage`) permanente (1.10, paso 11c.7c; maqueta del 11c.7, §4), resuelta:
	 * la elegida o, sin elegir, la que viene de otra cosa (la armadura en Sigilo; la de Constitución en la concentración).
	 */
	saveAdv: Partial<Record<Ability, Adv>>;
	skillAdv: Record<string, Adv>;
	initiativeAdv?: Adv;
	/** La concentración como salvación (paso 11c.7c, §6): por defecto, la de Constitución. */
	concentration?: NumOrText;
	concentrationAdv?: Adv;
	/** ¿Da la armadura del equipo desventaja en Sigilo? (con `equipment`). */
	stealthArmor: boolean;
	/** Herramientas (paso 7a), en su orden: el valor escrito o característica + competencia (sin característica, sin valor). */
	tools: { name: string; value?: NumOrText }[];
}

const profFactor = (p: Proficiency | undefined) => (p === "expertise" ? 2 : p === "proficient" ? 1 : 0);

/** Competencia en una salvación: 2 con pericia (paso 7a; implica la competencia), 1 con competencia. */
const saveFactor = (sb: Statblock, a: Ability): number => (sb.save_expertise.includes(a) ? 2 : sb.save_proficiencies.includes(a) ? 1 : 0);

/** Ventaja o desventaja resuelta (paso 11c.7c). */
export type Adv = Exclude<Advantage, "none">;
/** La elegida o, sin elegir, la de por defecto; `none`, ninguna. */
const resolveAdv = (own: Advantage | undefined, def?: Adv): Adv | undefined => (own === "none" ? undefined : (own ?? def));
/** ¿Es un bonificador propio que suma algo? (`0` es «sin bonificador»). */
const counts = (b: Bonus | undefined): boolean => !!b && (b.n !== 0 || b.abilities.length > 0);

/**
 * Calcula lo derivado. Con `allSkills` (la opción `all` de Habilidades en la plantilla), también las habilidades sin
 * competencia. Con `equipment` (paso 11c.7c), la desventaja en Sigilo de la armadura del equipo.
 */
export function derive(sb: Statblock, allSkills = false, equipment?: EquipmentCatalog): Derived {
	// Un PJ (1.10, paso 2): el BC sale del nivel, y sin PX calculados (su «PX» es la experiencia escrita).
	const level = sb.pc ? pcLevel(sb) : undefined;
	const pb = sb.pb ?? (sb.pc ? (typeof level === "number" ? pbForLevel(level) : undefined) : pbForCr(sb.cr));
	const pbNum = typeof pb === "number" ? pb : undefined;
	const mods: Partial<Record<Ability, number>> = {};
	for (const [a, score] of Object.entries(sb.scores) as [Ability, number][]) mods[a] = abilityMod(score);

	const saves: Partial<Record<Ability, NumOrText>> = {};
	for (const a of Object.keys(sb.scores) as Ability[]) {
		const m = mods[a] ?? 0;
		// Pericia (paso 7a): dos veces el BC; implica la competencia.
		const factor = saveFactor(sb, a);
		// El bonificador (paso 11c.7c): el de la salvación o, sin él, el general.
		const bonus = sb.save_bonus[a] ?? sb.saves_bonus;
		saves[a] = m + (pbNum !== undefined ? factor * pbNum : 0) + (bonus ? bonusValue(bonus, mods) : 0);
	}
	for (const [a, v] of Object.entries(sb.saves) as [Ability, NumOrText][]) saves[a] = v;
	const saveAdv: Partial<Record<Ability, Adv>> = {};
	for (const [a, v] of Object.entries(sb.save_advantage) as [Ability, Advantage][]) if (v !== "none") saveAdv[a] = v;

	// La concentración (§6): como Constitución mientras no se cambie su bonificador o su valor.
	let concentration: NumOrText | undefined = sb.concentration;
	if (concentration === undefined)
		concentration = sb.concentration_bonus && mods.con !== undefined ? mods.con + saveFactor(sb, "con") * (pbNum ?? 0) + bonusValue(sb.concentration_bonus, mods) : saves.con;
	const concentrationAdv = resolveAdv(sb.concentration_advantage, saveAdv.con);

	// Las habilidades (§4): con el bonificador propio o, sin él, el general; con un bonificador propio que sume algo o con
	// ventaja, salen aunque no tengan competencia. La armadura del equipo, desventaja en Sigilo si no se elige otra cosa.
	const stealthArmor = !!equipment && gearArmors(sb.gear, equipment).some((x) => x.armor.stealth);
	const skillAdv: Record<string, Adv> = {};
	const skills: Record<string, NumOrText> = {};
	const skillValue = (skill: string, ability: Ability): number | undefined => {
		if (mods[ability] === undefined) return undefined;
		const bonus = sb.skill_bonus[skill] ?? sb.skills_bonus;
		return (mods[ability] ?? 0) + profFactor(sb.skill_proficiencies[skill]) * (pbNum ?? 0) + (bonus ? bonusValue(bonus, mods) : 0);
	};
	for (const [skill, ability] of Object.entries(SKILLS)) {
		const adv = resolveAdv(sb.skill_advantage[skill], skill === "stealth" && stealthArmor ? "disadvantage" : undefined);
		if (adv) skillAdv[skill] = adv;
		const manual = sb.skills[skill];
		const shown = !!profFactor(sb.skill_proficiencies[skill]) || allSkills || counts(sb.skill_bonus[skill]) || !!adv;
		if (manual !== undefined) skills[skill] = manual;
		else if (shown) {
			const v = skillValue(skill, ability as Ability);
			if (v !== undefined) skills[skill] = v;
		}
	}

	// La pasiva: 10 + Percepción, ±5 con ventaja o desventaja (§4).
	let passivePerception: NumOrText | undefined = sb.passive_perception;
	if (passivePerception === undefined) {
		const perception = sb.skills.perception ?? skillValue("perception", "wis");
		const adv = skillAdv.perception === "advantage" ? 5 : skillAdv.perception === "disadvantage" ? -5 : 0;
		if (typeof perception === "number") passivePerception = 10 + perception + adv;
	}

	// La iniciativa (§5): con su bonificador, sin el general de habilidades.
	let initiative: NumOrText | undefined = sb.initiative;
	if (initiative === undefined && mods.dex !== undefined) initiative = mods.dex + profFactor(sb.initiative_proficiency) * (pbNum ?? 0) + (sb.initiative_bonus ? bonusValue(sb.initiative_bonus, mods) : 0);
	const initiativeAdv = resolveAdv(sb.initiative_advantage);

	const xp = sb.pc ? sb.xp : (sb.xp ?? xpForCr(sb.cr));
	const xpLair = sb.pc ? undefined : (sb.xp_lair ?? (sb.lair ? lairXpForCr(sb.cr) : undefined));
	const hp = sb.hp ?? (sb.hp_formula ? averageHp(sb.hp_formula) : undefined);
	const tools = sb.tools.map((t) => {
		const m = t.ability ? mods[t.ability] : undefined;
		const value = t.value ?? (m !== undefined ? m + profFactor(t.proficiency) * (pbNum ?? 0) : undefined);
		return value !== undefined ? { name: t.name, value } : { name: t.name };
	});
	return {
		...(level !== undefined ? { level } : {}),
		hp,
		pb,
		pbNum,
		xp,
		xpLair,
		initiative,
		mods,
		saves,
		skills,
		passivePerception,
		saveAdv,
		skillAdv,
		...(initiativeAdv ? { initiativeAdv } : {}),
		...(concentration !== undefined ? { concentration } : {}),
		...(concentrationAdv ? { concentrationAdv } : {}),
		stealthArmor,
		tools,
	};
}
