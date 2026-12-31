import { bool, clean, isObj, list, opt, pick, Raw, str } from "../statblock/readers";
import { AREA_SHAPES, AreaShape, ATTACK_KINDS, AttackKind, Columns, CREATURE_TYPES, DamageType, checkId, parseDice, readChecks, readColumns, readDamageType } from "../statblock/data";

/**
 * Conjuros (1.8, paso 1): el formato de la nota y su lectura. Como los statblocks, las propiedades llevan los datos y
 * un bloque vacío (`strakes-spell`) los dibuja. Formato aprobado por el desarrollador el 2026-12-06 (maqueta final:
 * `Maquetas/Conjuros/Maqueta de conjuros final.md`, sección 1). Los nombres de las propiedades van en inglés y los
 * valores fijos se guardan por su id en inglés (`transmutation`, `fire`, `con`), que se traduce al dibujarlos.
 */

export const SPELL_BLOCK = "strakes-spell";

/** Valor de `spell` de las notas nuevas. Con dos conjuros del mismo nombre, el enlace abre el de 2024. */
export const DEFAULT_SPELL_SYSTEM = "dnd5e-2024";

export const SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"] as const;
export type School = (typeof SCHOOLS)[number];

/** Unidades del tiempo de lanzamiento. */
export const CAST_UNITS = ["action", "bonus_action", "reaction", "minute", "hour"] as const;
export type CastUnit = (typeof CAST_UNITS)[number];

/** Tipos de alcance: con `distance`, un número y una unidad. */
export const RANGE_TYPES = ["self", "touch", "distance", "sight", "unlimited", "special"] as const;
export type RangeType = (typeof RANGE_TYPES)[number];

export const DISTANCE_UNITS = ["feet", "miles"] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];

export const DURATION_TYPES = ["instant", "timed", "permanent", "special"] as const;
export type DurationType = (typeof DURATION_TYPES)[number];

export const DURATION_UNITS = ["round", "minute", "hour", "day"] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

/** Cómo termina una duración permanente: al disiparse, al desencadenarse, o las dos. */
export const DURATION_ENDS = ["dispel", "trigger"] as const;
export type DurationEnd = (typeof DURATION_ENDS)[number];

export const COMPONENTS = ["v", "s", "m"] as const;
export type SpellComponent = (typeof COMPONENTS)[number];

/** Un tiempo de lanzamiento: «1 acción», «8 horas». */
export interface CastingTime {
	amount: number;
	/** `special` (1.10, paso 11c.3f): sin número; con `text`, lo que se dice en su lugar; sin él, «Especial». */
	unit: CastUnit | "special";
	text?: string;
}

/** El alcance: `amount` y `unit` solo con `distance`. */
export interface SpellRange {
	type: RangeType;
	amount?: number;
	unit?: DistanceUnit;
	/** Con `special`, lo que se dice en su lugar (1.10, paso 11c.3f); sin él, «Especial». */
	text?: string;
}

/**
 * El área: las formas de 2024, en pies (por defecto) o en millas; `width`, el ancho de una línea; `height`, el alto de un
 * cilindro (1.11, punto 5.19). Admite decimales.
 * `special` (1.10, paso 11c.3f): con `text`, lo que se dice en su lugar; sin él, «especial».
 */
export interface SpellArea {
	shape: AreaShape | "special";
	size?: number;
	width?: number;
	height?: number;
	unit?: "miles";
	text?: string;
}

/** A quién puede afectar un conjuro, de lo que se conoce (con su plural, su género y su idioma): criaturas, objetos y los tipos de criatura. */
export const TARGET_KINDS = ["creature", "object", ...CREATURE_TYPES] as const;
/**
 * Los objetivos de un conjuro (1.11, punto 5.17): `count`, cuántos; `what`, uno de `TARGET_KINDS` o un texto (sin él,
 * «objetivos»); `willing`, voluntarios; `per_level`, cuántos se añaden cada vez que sube (`scaling`). Los rayos y dardos no
 * van aquí, sino en las repeticiones del daño: pueden ir todos al mismo objetivo.
 */
export interface SpellTargets {
	count: number;
	what?: string;
	willing?: boolean;
	per_level?: number;
}

/**
 * Un material: su texto y si es obligatorio (1.11, punto 5.20: tiene coste o se consume, y un canalizador mágico no lo
 * sustituye). Hasta la 1.10, `cost` y `consumed`: con cualquiera de los dos cuenta como obligatorio.
 */
export interface Material {
	text: string;
	required?: boolean;
}

/**
 * La duración. Con `timed`: `amount` y `unit` (sin ellos y con concentración, «Concentración» a secas),
 * `concentration` y `up_to` («hasta»; con concentración va solo, salvo con `up_to: false`, paso 11c.3f: se lee
 * `up_to ?? concentration`). Con `permanent`:
 * `ends` y `concentration` (1.10, paso 11c.3a). Con las demás, la concentración no cuenta.
 */
export interface Duration {
	type: DurationType;
	/** Con `special`, lo que se dice en su lugar (paso 11c.3f); sin él, «Especial». */
	text?: string;
	amount?: number;
	unit?: DurationUnit;
	concentration?: boolean;
	up_to?: boolean;
	ends?: DurationEnd[];
}

/**
 * Una parte del daño, como las de los ataques de los statblocks pero con los dados opcionales (un conjuro importado
 * puede traer solo el tipo) y sin texto: `bonus`, lo que se suma a los dados («10d6 + 40», *Desintegrar*; pedido del
 * desarrollador el 2026-12-06; «10d6+40» en `dice` también vale, como en los statblocks); `mod`, suma el modificador de
 * la característica para lanzar conjuros; `count`, cuántas veces se hace ese daño (los dardos de *Proyectil Mágico*, los
 * rayos de *Rayo Abrasador*: «3 × (1d4 + 1) de fuerza»; de 2 en adelante y solo con dados; pedido del desarrollador el
 * 2026-12-06); `per_level`, lo que sube por cada nivel de espacio por encima del suyo (en un truco, en los niveles 5, 11
 * y 17): dados, con bono si hace falta («1d4+1»), un número («5») o repeticiones («x1», una vez más; 1.11, punto 5.9);
 * `type`, uno o varios a elegir (1.11, punto 5.11). Lleva dados o tipo.
 */
export interface SpellDamagePart {
	dice?: string;
	bonus?: number;
	type?: DamageType;
	mod?: boolean;
	count?: number;
	per_level?: string;
}
/**
 * Cuándo sube lo que sube (`per_level` del daño y de la curación; 1.10, paso 11c.3i4): `slot`, por cada nivel de espacio
 * por encima del suyo; `every`, cada `every` niveles de espacio; `character`, en los niveles del personaje `levels` (la
 * hoja de un PJ lo calcula con su nivel); `other`, otra condición (`text`, que se muestra y no se calcula). Sin
 * `scaling` en la nota, como antes: un truco, en los niveles 5, 11 y 17 del personaje; los demás, por nivel de espacio.
 */
export const SCALING_WHEN = ["slot", "every", "character", "other"] as const;
export type ScalingWhen = (typeof SCALING_WHEN)[number];
/** Los niveles del personaje en los que sube un truco, si la nota no dice otros. */
export const CANTRIP_LEVELS: readonly number[] = [5, 11, 17];
export interface SpellScaling {
	when: ScalingWhen;
	every?: number;
	levels?: number[];
	text?: string;
}
/** Cuándo sube, con lo de por defecto puesto: `every` (2 si no se dice), `levels` (los de un truco si no se dicen) y `text`. */
export interface Scaling {
	when: ScalingWhen;
	every: number;
	levels: readonly number[];
	text: string;
}
/** Lo que se elige por defecto con este nivel de conjuro (sin `scaling`). */
export const defaultScalingWhen = (level: unknown): ScalingWhen => (level === 0 ? "character" : "slot");
export function scalingOf(level: number | undefined, s: SpellScaling | undefined): Scaling {
	const when = s?.when ?? defaultScalingWhen(level);
	return { when, every: s?.every ?? 2, levels: s?.levels?.length ? s.levels : CANTRIP_LEVELS, text: s?.text ?? "" };
}
/** Los niveles escritos («5, 11, 17», o una lista): números del 1 al 20, sin repetir y en orden. */
export function parseLevels(v: unknown): number[] {
	const raw = Array.isArray(v) ? v.map(String).join(" ") : typeof v === "string" || typeof v === "number" ? String(v) : "";
	const list = (raw.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= 20);
	return [...new Set(list)].sort((a, b) => a - b);
}

/** Una opción del daño: sus partes, unidas por «más». Las opciones, unidas por «o». */
export interface SpellDamageOption {
	parts: SpellDamagePart[];
	/** Desde qué nivel del personaje vale (1.12), hasta que llega el siguiente (`activeOptions`); sin él, siempre. */
	from?: number;
}

/** Lo que da una curación que no es curar (1.11): PG temporales o PG máximos. */
export const HEALING_TYPES = ["temp", "max"] as const;
export type HealingType = (typeof HEALING_TYPES)[number];

/** Qué pasa si se supera la salvación (1.11), como en las de los statblocks. */
export const SAVE_SUCCESS = ["half", "none", "text"] as const;
export type SaveSuccess = (typeof SAVE_SUCCESS)[number];

/**
 * Una parte de la curación: como una de daño, con `type` solo si no cura (PG temporales o máximos; 1.11). `dice` admite un número fijo (*Sanar*: 70); `bonus`, lo que se suma, y
 * `count`, cuántas veces (1.10, paso 11c.3i4, como el «Extra» y las «Veces» del daño). `text`, la que no son dados (1.11,
 * punto 5.22; en la nota, también en `dice`): uno de `HEALING_TEXTS` o lo escrito, y entonces lo demás no cuenta, salvo el tipo.
 */
export interface Healing {
	type?: HealingType;
	text?: string;
	dice?: string;
	bonus?: number;
	mod?: boolean;
	count?: number;
	per_level?: string;
}
/** Una opción de la curación, como las del daño (1.11): sus partes, unidas por «más». Las opciones, unidas por «o». */
export interface HealingOption {
	parts: Healing[];
	/** Como en el daño (1.12). */
	from?: number;
}

/** Las curaciones con texto que se reconocen y se traducen: por su id y escritas, en los dos idiomas. */
export const HEALING_TEXTS = {
	half_damage: ["mitad del daño", "mitad del daño infligido", "mitad del daño causado", "half damage", "half the damage", "half of the damage", "half the damage dealt"],
	all_hp: ["pg", "pv", "puntos de golpe", "puntos de vida"].flatMap((x) => [`todos los ${x}`, `todos sus ${x}`]).concat(["hp", "hit points"].flatMap((x) => [`all ${x}`, `all its ${x}`, `all their ${x}`])),
} as const satisfies Record<string, readonly string[]>;
export type HealingText = keyof typeof HEALING_TEXTS;
export const isHealingText = (x: string): x is HealingText => x in HEALING_TEXTS;
/**
 * Una curación escrita que no son dados ni un número: el id de una reconocida o el texto. Lo que empieza por un número o por
 * «d» y un número son dados mal escritos («2d», «d8»): nada.
 */
export function healingText(v: unknown): string | undefined {
	const text = str(v);
	if (!text || parseDice(text) || /^[+\-−]?\s*d?\d/i.test(text)) return undefined;
	const plain = text.toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "").replace(/^la /, "");
	const known = (Object.keys(HEALING_TEXTS) as HealingText[]).find((id) => id === plain || (HEALING_TEXTS[id] as readonly string[]).includes(plain));
	return known ?? text;
}

/** Cuántas veces más se repite, si lo que sube son repeticiones («x1», «X1», «1x», «×1»); si no, nada. */
export function parseRepeats(v: unknown): number | undefined {
	const m = /^(?:[x×]\s*(\d{1,2})|(\d{1,2})\s*[x×])$/i.exec(str(v));
	return m ? Number(m[1] ?? m[2]) || undefined : undefined;
}
/** Lo que sube, leído: repeticiones («x1») o dados o un número; con `bonus`, también «1d4+1». */
export function readPerLevel(v: unknown, bonus: boolean): string | undefined {
	const repeats = parseRepeats(v);
	return repeats ? `x${repeats}` : bonus ? diceBonus(v) : dice(v);
}

/**
 * El nivel del personaje desde el que vale una opción (1.12), escrito en `per_level` en lugar de lo que sube: «N5», «L5»,
 * «nivel 5» o «level 5» (así queda en la nota), del 1 al 20.
 */
export function parseFromLevel(v: unknown): number | undefined {
	const m = /^(?:n|l|lvl?|niv|nivel|level)\.?\s*(\d{1,2})$/i.exec(str(v));
	const n = m ? Number(m[1]) : 0;
	return n >= 1 && n <= 20 ? n : undefined;
}
/** El de una opción de la nota: el de cualquiera de sus partes vale para toda ella. */
const readFrom = (parts: readonly unknown[]): { from?: number } => {
	const from = parts.map((p) => (isObj(p) ? parseFromLevel(p.per_level) : undefined)).find((n) => n !== undefined);
	return from === undefined ? {} : { from };
};

/** Las opciones que valen a un nivel del personaje (sin él, una criatura: el 1): las que no dicen nivel y las del último alcanzado. */
export function activeOptions<O extends { from?: number }>(options: readonly O[], level = 1): O[] {
	const now = Math.max(1, level);
	const last = Math.max(0, ...options.map((o) => (o.from !== undefined && o.from <= now ? o.from : 0)));
	return options.filter((o) => o.from === undefined || o.from === last);
}

/** Las opciones agrupadas por el nivel desde el que valen, en orden; las que no lo dicen, con las del 1. */
export function optionsByLevel<O extends { from?: number }>(options: readonly O[]): { level: number; options: O[] }[] {
	const levels = [...new Set(options.map((o) => o.from ?? 1))].sort((a, b) => a - b);
	return levels.map((level) => ({ level, options: options.filter((o) => (o.from ?? 1) === level) }));
}

/** Cuántas veces ha subido con el nivel del personaje (`level`): los niveles de `levels` que ya tiene. */
export const characterTier = (level: number | undefined, levels: readonly number[]): number => (level === undefined ? 0 : levels.filter((l) => level >= l).length);

/**
 * Los dados subidos `tier` veces: «1d10» con «+1d10» por vez, dos veces → «3d10». Si lo que sube no es del mismo dado (o
 * lleva bono), los de base.
 */
export function scaledDice(dice: string, perLevel: string | undefined, tier: number): string {
	const base = /^(\d+)d(\d+)$/.exec(dice);
	const up = perLevel ? /^\+?(\d+)d(\d+)$/.exec(perLevel.trim()) : null;
	return base && up && base[2] === up[2] && tier ? `${Number(base[1]) + Number(up[1]) * tier}d${base[2]}` : dice;
}

/**
 * Una parte del daño, o la curación, subida `tier` veces (1.11, punto 5.9): con repeticiones, más veces («1d10» → «2 ×
 * 1d10»); con un número, se suma en cada repetición (a los dados, como bono); con dados, `scaledDice`.
 */
export function scaledPart<P extends SpellDamagePart | Healing>(p: P, tier: number): P {
	if (!tier || !p.dice || !p.per_level) return p;
	const repeats = parseRepeats(p.per_level);
	if (repeats) return { ...p, count: (p.count ?? 1) + repeats * tier };
	if (!/^\d+$/.test(p.per_level)) return { ...p, dice: scaledDice(p.dice, p.per_level, tier) };
	const more = Number(p.per_level) * tier;
	return p.dice.includes("d") ? { ...p, bonus: (p.bonus ?? 0) + more || undefined } : { ...p, dice: String(Number(p.dice) + more) };
}

export interface Spell {
	/** `spell`: `dnd5e-2024` o `dnd5e-2014`. */
	system: string;
	name: string;
	/** La plantilla (por nombre), si no es la de por defecto. */
	layout?: string;
	/** Columnas del conjuro dibujado, si no son las de la plantilla. */
	columns?: Columns;
	/** De 0 a 9; el 0 es un truco. Sin él, no se sabe. */
	level?: number;
	school?: School;
	ritual: boolean;
	/** Los tiempos, unidos por «o» (*Crecimiento Vegetal*); sin máximo desde el paso 11c.3f (antes, dos). */
	casting_time: CastingTime[];
	/** El desencadenante de una reacción o una acción adicional. */
	trigger?: string;
	range?: SpellRange;
	area?: SpellArea;
	targets?: SpellTargets;
	components: SpellComponent[];
	materials: Material[];
	duration?: Duration;
	/** Markdown. */
	description: string;
	/** Markdown, sin su título (lo pone la plantilla). */
	higher_level: string;
	attack?: AttackKind;
	/**
	 * Salvación o prueba (1.10, paso 11c.3f; antes, solo características): una característica (`con`), una habilidad
	 * (`history`) u otro texto, tal cual.
	 */
	save: string[];
	/** Si la supera (1.11): la mitad del daño, nada o `save_success_text`. Sin salvación, no cuenta. */
	save_success?: SaveSuccess;
	save_success_text?: string;
	damage: SpellDamageOption[];
	/** Hasta la 1.10, en la nota, una sola parte suelta (`{ dice }`), que se sigue leyendo. */
	healing: HealingOption[];
	/** Cuándo sube (paso 11c.3i4): lo escrito en la nota; `scalingOf` pone lo de por defecto. */
	scaling?: SpellScaling;
	conditions: string[];
	/** Un efecto corto para la tabla de conjuros, para los que no tienen daño, curación ni condiciones (paso 11c.3f). */
	short_effect?: string;
	origin: string[];
	source?: string;
	page?: number | string;
}

/**
 * Propiedades de un conjuro, en el orden en que se escriben en la nota. Al guardar se reescriben estas claves en este
 * orden y quedan detrás las demás propiedades de la nota (etiquetas, alias…), sin tocarlas.
 */
export const SPELL_KEYS = [
	"spell",
	"layout",
	"columns",
	"name",
	"level",
	"school",
	"ritual",
	"casting_time",
	"trigger",
	"range",
	"area",
	"targets",
	"components",
	"materials",
	"duration",
	"description",
	"higher_level",
	"attack",
	"save",
	"save_success",
	"save_success_text",
	"damage",
	"healing",
	"scaling",
	"conditions",
	"short_effect",
	"origin",
	"source",
	"page",
] as const;

// ---------------------------------------------------------------- lectura

/** Número finito, o undefined. Acepta un texto con un número («12», «0,5»). */
const num = (v: unknown): number | undefined => {
	if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
	if (typeof v === "string" && /^[+-]?\d+([.,]\d+)?$/.test(v.trim())) return Number(v.trim().replace(",", "."));
	return undefined;
};
/** Un número mayor que cero, o undefined. */
const positive = (v: unknown): number | undefined => {
	const n = num(v);
	return n !== undefined && n > 0 ? n : undefined;
};
/** Los de `allowed` que estén en la lista, sin repetir y en su orden. */
const picks = <T extends string>(v: unknown, allowed: readonly T[]): T[] => {
	const have = new Set(list(v).map((x) => x.toLowerCase()));
	return allowed.filter((x) => have.has(x));
};

/** Dados («8d6») o un número fijo («70»), sin nada sumado detrás (lo lee `parseDice`, el de los statblocks); lo demás no vale. */
const dice = (v: unknown): string | undefined => {
	const d = parseDice(v);
	return d && !d.bonus ? d.dice : undefined;
};
/** Dados con lo que se les suma, juntos y sin espacios («1d4+1», «2d6-1», «8d6»), para `per_level` del daño. */
const diceBonus = (v: unknown): string | undefined => {
	const d = parseDice(v);
	if (!d) return undefined;
	return d.bonus ? `${d.dice}${d.bonus > 0 ? "+" : "-"}${Math.abs(d.bonus)}` : d.dice;
};

function readCastingTime(v: unknown): CastingTime | undefined {
	if (!isObj(v)) return undefined;
	if (v.unit === "special") return clean({ amount: 1, unit: "special" as const, text: opt(v.text) });
	const unit = pick(v.unit, CAST_UNITS);
	if (!unit) return undefined;
	const amount = positive(v.amount);
	return { amount: amount !== undefined ? Math.round(amount) : 1, unit };
}

function readRange(v: unknown): SpellRange | undefined {
	if (!isObj(v)) return undefined;
	const type = pick(v.type, RANGE_TYPES);
	if (!type) return undefined;
	if (type === "special") return clean({ type, text: opt(v.text) });
	if (type !== "distance") return { type };
	return clean({ type, amount: positive(v.amount), unit: pick(v.unit, DISTANCE_UNITS) ?? "feet" });
}

function readArea(v: unknown): SpellArea | undefined {
	if (!isObj(v)) return undefined;
	if (v.shape === "special") return clean({ shape: "special" as const, text: opt(v.text) });
	const shape = pick(v.shape, AREA_SHAPES);
	if (!shape) return undefined;
	return clean({ shape, size: positive(v.size), width: positive(v.width), height: positive(v.height), unit: pick(v.unit, DISTANCE_UNITS) === "miles" ? ("miles" as const) : undefined });
}

/** Un entero de 1 en adelante, o nada. */
const whole = (v: unknown): number | undefined => {
	const n = positive(v);
	return n !== undefined && Number.isInteger(n) ? n : undefined;
};
function readSpellTargets(v: unknown): SpellTargets | undefined {
	if (!isObj(v)) return undefined;
	const count = whole(v.count);
	if (!count) return undefined;
	const what = str(v.what);
	const id = pick(what.toLowerCase(), TARGET_KINDS);
	return clean({ count, what: id ?? (what || undefined), willing: bool(v.willing) || undefined, per_level: whole(v.per_level) });
}

/** ¿Es obligatorio un material? `required` o, en las notas de antes de la 1.11, con coste (distinto de cero) o consumido. */
const requiredMaterial = (m: Raw): boolean => bool(m.required) || bool(m.consumed) || ((typeof m.cost === "string" || typeof m.cost === "number") && /[1-9]/.test(String(m.cost)));

function readMaterials(v: unknown): Material[] {
	const items: unknown[] = Array.isArray(v) ? v : isObj(v) || typeof v === "string" ? [v] : [];
	const out: Material[] = [];
	for (const x of items) {
		// Un texto suelto es un material sin más.
		const m: unknown = typeof x === "string" ? { text: x } : x;
		if (!isObj(m)) continue;
		const text = str(m.text);
		if (!text) continue;
		out.push(clean({ text, required: requiredMaterial(m) || undefined }));
	}
	return out;
}

function readDuration(v: unknown): Duration | undefined {
	if (!isObj(v)) return undefined;
	const type = pick(v.type, DURATION_TYPES);
	if (!type) return undefined;
	if (type === "timed") {
		const amount = positive(v.amount);
		const unit = pick(v.unit, DURATION_UNITS);
		const concentration = bool(v.concentration) || undefined;
		// Con concentración, el «hasta» va solo: solo se guarda si se quita (`false`).
		const upTo = concentration ? (v.up_to === false ? false : undefined) : bool(v.up_to) || undefined;
		return clean({ type, amount: amount !== undefined && unit ? Math.round(amount) : undefined, unit: amount !== undefined ? unit : undefined, concentration, up_to: upTo });
	}
	if (type === "permanent") {
		const ends = picks(v.ends, DURATION_ENDS);
		return clean({ type, concentration: bool(v.concentration) || undefined, ends: ends.length ? ends : undefined });
	}
	if (type === "special") return clean({ type, text: opt(v.text) });
	return { type };
}

function readDamagePart(v: unknown): SpellDamagePart | undefined {
	if (!isObj(v)) return undefined;
	// Lo que se suma a los dados («10d6+40» o `bonus`), como en los statblocks. Sin dados no hay bono.
	const d = parseDice(v.dice);
	const extra = num(v.bonus);
	const bonus = d ? (extra !== undefined ? Math.round(extra) : 0) + d.bonus : 0;
	const count = num(v.count);
	const part = clean({
		dice: d?.dice,
		bonus: bonus || undefined,
		type: readDamageType(v.type),
		mod: bool(v.mod) || undefined,
		count: d && count !== undefined && Number.isInteger(count) && count > 1 ? count : undefined,
		per_level: readPerLevel(v.per_level, true),
	});
	return part.dice || part.type ? part : undefined;
}

function readDamage(v: unknown): SpellDamageOption[] {
	const items = Array.isArray(v) ? v : isObj(v) ? [v] : [];
	const out: SpellDamageOption[] = [];
	for (const x of items) {
		if (!isObj(x)) continue;
		const raw: unknown[] = Array.isArray(x.parts) ? x.parts : [];
		const parts = raw.map(readDamagePart).filter((p): p is SpellDamagePart => !!p);
		if (parts.length) out.push({ parts, ...readFrom(raw) });
	}
	return out;
}

function readHealingPart(v: unknown): Healing | undefined {
	if (!isObj(v)) return undefined;
	const type = pick(v.type, HEALING_TYPES);
	const text = healingText(v.dice);
	if (text) return clean({ text, type });
	// Lo que se suma, como en el daño: `bonus` o detrás de los dados («2d8+4»).
	const d = parseDice(v.dice);
	const extra = num(v.bonus);
	const bonus = d ? (extra !== undefined ? Math.round(extra) : 0) + d.bonus : 0;
	const count = num(v.count);
	const h = clean({
		dice: d?.dice,
		bonus: bonus || undefined,
		mod: bool(v.mod) || undefined,
		count: d && count !== undefined && Number.isInteger(count) && count > 1 ? count : undefined,
		per_level: readPerLevel(v.per_level, false),
	});
	// Solo con el tipo, nada.
	return Object.keys(h).length ? clean({ ...h, type }) : undefined;
}

/** La curación en opciones, como el daño (1.11); una parte suelta (hasta la 1.10), una opción con ella. */
const healingOptions = (v: unknown): Raw[] => (Array.isArray(v) ? (v as unknown[]) : [v]).filter(isObj).map((x) => (Array.isArray(x.parts) ? x : { parts: [x] }));
function readHealing(v: unknown): HealingOption[] {
	return healingOptions(v)
		.map((o) => ({ parts: (o.parts as unknown[]).map(readHealingPart).filter((p): p is Healing => !!p), ...readFrom(o.parts as unknown[]) }))
		.filter((o) => o.parts.length);
}

function readScaling(v: unknown): SpellScaling | undefined {
	if (!isObj(v)) return undefined;
	const when = pick(v.when, SCALING_WHEN);
	if (!when) return undefined;
	const every = num(v.every);
	const levels = parseLevels(v.levels);
	return clean({
		when,
		every: when === "every" && every !== undefined && Number.isInteger(every) && every >= 2 ? every : undefined,
		levels: when === "character" && levels.length ? levels : undefined,
		text: when === "other" ? opt(v.text) : undefined,
	});
}

export { checkId };

/** Espera para redibujar lo que saca datos de las notas de conjuro: al cambiar muchas seguidas, una sola vez (V4 del 14b). */
export const SPELL_NOTES_MS = 300;

/** ¿Las propiedades de la nota son de un conjuro? (tienen `spell`). */
export function isSpell(fm: unknown): boolean {
	return isObj(fm) && !!str(fm.spell);
}

/**
 * Lee el conjuro de las propiedades de una nota. `fallbackName` es el nombre de la nota sin prefijo ni sufijo, para
 * cuando `name` está vacío. Lo que no vale se ignora.
 */
export function readSpell(fm: Raw, fallbackName: string): Spell {
	const level = num(fm.level);
	const times = (Array.isArray(fm.casting_time) ? fm.casting_time : [fm.casting_time]).map(readCastingTime).filter((t): t is CastingTime => !!t);
	const page = num(fm.page) ?? opt(fm.page);
	return clean({
		system: str(fm.spell),
		name: str(fm.name) || fallbackName,
		layout: opt(fm.layout),
		columns: readColumns(num(fm.columns)),
		level: level !== undefined && Number.isInteger(level) && level >= 0 && level <= 9 ? level : undefined,
		school: pick(fm.school, SCHOOLS),
		ritual: bool(fm.ritual),
		casting_time: times,
		trigger: opt(fm.trigger),
		range: readRange(fm.range),
		area: readArea(fm.area),
		targets: readSpellTargets(fm.targets),
		components: picks(fm.components, COMPONENTS),
		materials: readMaterials(fm.materials),
		duration: readDuration(fm.duration),
		description: typeof fm.description === "string" ? fm.description.trim() : "",
		higher_level: typeof fm.higher_level === "string" ? fm.higher_level.trim() : "",
		attack: pick(fm.attack, ATTACK_KINDS),
		save: readChecks(fm.save),
		save_success: pick(fm.save_success, SAVE_SUCCESS),
		save_success_text: opt(fm.save_success_text),
		damage: readDamage(fm.damage),
		healing: readHealing(fm.healing),
		scaling: readScaling(fm.scaling),
		conditions: list(fm.conditions),
		short_effect: opt(fm.short_effect),
		origin: list(fm.origin),
		source: opt(fm.source),
		page,
	});
}

/**
 * Pasa al formato del formulario lo que `readSpell` acepta escrito de otra manera, para que el formulario lo enseñe y no
 * lo pierda al guardar otro cambio (revisión del paso 8): materiales como texto suelto («a feather») a `{ text }`,
 * componentes y salvaciones en mayúsculas (`[V, S, M]`, `DEX`) en minúsculas, y «yes»/«true» de las casillas a `true`. El
 * coste y «se consume» de los materiales de antes de la 1.11 pasan a `required`, y su curación, a una lista como la del daño.
 */
export function normalizeSpellDraft(draft: Record<string, unknown>): void {
	type Obj = Record<string, unknown>;
	const yes = (v: unknown) => v === "true" || v === "yes";
	const isObject = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
	/** Una lista, un valor suelto como lista de uno, o null. */
	const items = (v: unknown): unknown[] | null => (Array.isArray(v) ? (v as unknown[]) : (typeof v === "string" && v) || isObject(v) ? [v] : null);
	const flag = (o: unknown, key: string) => {
		if (isObject(o) && yes(o[key])) o[key] = true;
	};
	const lower = (o: Obj, key: string) => {
		const list = items(o[key]);
		if (list) o[key] = list.map((x) => (typeof x === "string" ? x.toLowerCase() : x));
	};
	lower(draft, "components");
	// Las características y habilidades (`DEX`), en minúsculas; otro texto, tal cual (paso 11c.3f).
	const saves = items(draft.save);
	if (saves) draft.save = saves.map((x) => (typeof x === "string" ? (checkId(x) ?? x) : x));
	flag(draft, "ritual");
	const school = pick(draft.school, SCHOOLS);
	if (school) draft.school = school;
	const success = pick(draft.save_success, SAVE_SUCCESS);
	if (success) draft.save_success = success;
	// Un material suelto (texto u objeto) pasa a lista; un texto, a `{ text }`.
	const materials = items(draft.materials);
	if (materials)
		draft.materials = materials.map((x) => {
			if (!isObject(x)) return typeof x === "string" ? { text: x } : x;
			const { cost: _cost, consumed: _consumed, required: _required, ...rest } = x;
			return requiredMaterial(x) ? { ...rest, required: true } : rest;
		});
	const d = draft.duration;
	if (isObject(d)) {
		for (const k of ["concentration", "up_to"]) flag(d, k);
		// «Dispel» escrito a mano: el formulario compara en minúsculas (segunda revisión del paso 8).
		lower(d, "ends");
	}
	flag(draft.targets, "willing");
	// La curación, en opciones (1.11); la suelta de antes, vacía, nada (una fila recién añadida también está vacía, y se
	// queda). El tipo, como lo compara el formulario.
	if (isObject(draft.healing) && !Object.keys(draft.healing).length) delete draft.healing;
	if (draft.healing !== undefined) {
		const healing = healingOptions(draft.healing);
		draft.healing = healing;
		for (const option of healing)
			for (const part of option.parts as unknown[]) {
				flag(part, "mod");
				if (!isObject(part) || part.type === undefined) continue;
				const type = pick(part.type, HEALING_TYPES);
				if (type) part.type = type;
				// Uno desconocido se deja como está: el formulario no lo enseña, pero no lo borra.
				else if (str(part.type).toLowerCase() === "healing") delete part.type;
			}
	}
	// «+ caract.» de cada parte del daño (segunda revisión del paso 8).
	for (const option of items(draft.damage) ?? []) if (isObject(option) && Array.isArray(option.parts)) for (const part of option.parts) flag(part, "mod");
}
