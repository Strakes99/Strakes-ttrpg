/**
 * Statblocks (1.4): formato de los datos y lectura de las propiedades de la nota.
 *
 * Los datos van en las propiedades (frontmatter) de la nota, sueltas y con los nombres en inglés
 * (`ac`, `hp`, `cr`…), para que sirvan en las Bases. Los valores de listas cerradas (tamaños, tipos,
 * daños, habilidades, sentidos…) se guardan con su id en inglés y se dibujan traducidos. Detalle del
 * formato en `docs/hoja-de-ruta.md` §10.1 y en `docs/statblocks.md`.
 *
 * `readStatblock` acepta lo que haya en las propiedades sin fallar: lo que no tenga la forma esperada
 * se ignora (la nota la puede haber escrito el usuario a mano).
 */

/** Lenguaje del bloque de código que dibuja el statblock de la nota. */
export const STATBLOCK_BLOCK = "strakes-statblock";

export const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"] as const;
export type Size = (typeof SIZES)[number];

/** Los 14 tipos de criatura de 2024. */
export const CREATURE_TYPES = [
	"aberration",
	"beast",
	"celestial",
	"construct",
	"dragon",
	"elemental",
	"fey",
	"fiend",
	"giant",
	"humanoid",
	"monstrosity",
	"ooze",
	"plant",
	"undead",
] as const;

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type Ability = (typeof ABILITIES)[number];

/** Las 18 habilidades y su característica. */
export const SKILLS: Record<string, Ability> = {
	acrobatics: "dex",
	animal_handling: "wis",
	arcana: "int",
	athletics: "str",
	deception: "cha",
	history: "int",
	insight: "wis",
	intimidation: "cha",
	investigation: "int",
	medicine: "wis",
	nature: "int",
	perception: "wis",
	performance: "cha",
	persuasion: "cha",
	religion: "int",
	sleight_of_hand: "dex",
	stealth: "dex",
	survival: "wis",
};

export const DAMAGE_TYPES = [
	"acid",
	"bludgeoning",
	"cold",
	"fire",
	"force",
	"lightning",
	"necrotic",
	"piercing",
	"poison",
	"psychic",
	"radiant",
	"slashing",
	"thunder",
] as const;

/** Velocidades: caminando va primero; el resto se dibuja en orden alfabético del idioma. */
export const SPEEDS = ["walk", "burrow", "climb", "fly", "swim"] as const;
export const SENSES = ["blindsight", "darkvision", "tremorsense", "truesight"] as const;

/**
 * Tipos de entrada (y secciones del statblock), en el orden del statblock. Las acciones de guarida (de 2014) van al
 * final; las acciones míticas se quitaron el 2026-11-24 (ninguna criatura de los bestiarios del SRD las tiene). Desde
 * la 1.6 (paso 6) las entradas van en una sola lista, `entries`, y cada una dice su tipo (`kind`); las listas de
 * antes (`traits`, `actions`…) se siguen leyendo.
 */
export const ENTRY_SECTIONS = ["traits", "actions", "bonus_actions", "reactions", "legendary_actions", "lair_actions"] as const;
export type EntrySection = (typeof ENTRY_SECTIONS)[number];

/** Hábitats y tesoros conocidos (los del bestiario de 2024): se traducen; lo demás va tal cual. */
export const HABITATS = ["any", "arctic", "coastal", "desert", "forest", "grassland", "hill", "mountain", "planar", "swamp", "underdark", "underwater", "urban"];
export const TREASURES = ["any", "arcana", "armaments", "implements", "individual", "relics"];

export type Proficiency = "none" | "proficient" | "expertise";
/** Un valor que puede ser un número o un texto («14 + the spell's level»). */
export type NumOrText = number | string;

/** Usos al día (por defecto), por descanso corto o largo, o por ronda (pedido del desarrollador, 2026-11-26). */
export type UsesPer = "day" | "short" | "long" | "round";
/** Recarga: el número mínimo del d6 (5 → «Recarga 5–6») o tras un descanso. */
export type Recharge = number | "short" | "long" | "short_or_long";

// ---------------------------------------------------------------- ataques y salvaciones (1.5.2)

/** Ataques: cuerpo a cuerpo, a distancia o ambos. */
export const ATTACK_KINDS = ["melee", "ranged", "both"] as const;
export type AttackKind = (typeof ATTACK_KINDS)[number];
/** Formas de las áreas (las de 2024). */
export const AREA_SHAPES = ["cone", "cube", "cylinder", "emanation", "line", "sphere"] as const;
export type AreaShape = (typeof AREA_SHAPES)[number];

/**
 * Una parte del daño («2d6 + 3 slashing»): `dice`, «NdM» o un número fijo («1» para «1 piercing damage»); `mod`,
 * suma la característica del ataque; `bonus`, un extra; `type`, un tipo de `DAMAGE_TYPES` (su id) o un texto
 * propio; `average`, el promedio escrito a mano (si no, se calcula de los dados); `text`, lo que va detrás de esa
 * parte («if the target is Bloodied», «if wielded with two hands»). Opción B del desarrollador (2026-12-02): el texto
 * va en cada parte, no en la opción, porque el de una opción siempre iba pegado a su última parte.
 */
export interface DamagePart {
	dice: string;
	mod?: boolean;
	bonus?: number;
	type?: string;
	average?: number;
	text?: string;
}
/** Una opción del daño: sus partes (unidas por «plus»). Las opciones, unidas por «o». */
export interface DamageOption {
	parts: DamagePart[];
}
/**
 * A quién afecta o a quién ataca: `count`, un número o `each` («cada»), con `up_to` («hasta N»); `what`,
 * `creature`, `target` o un texto propio; `area`, forma y tamaño en pies (`width`, el ancho de una línea);
 * `text`, lo que va detrás.
 */
export interface Targets {
	count?: number | "each";
	up_to?: boolean;
	what?: string;
	area?: { shape: AreaShape; size?: number; width?: number };
	text?: string;
}
/**
 * Una salvación de una entrada (o la que sigue al impacto de un ataque): característica, CD (escrita; si no,
 * 8 + competencia + `dc_ability`), a quién afecta, qué pasa si falla y si la supera (`half`, `none` o `text`, con
 * `success_text`), y el texto narrativo de antes.
 */
export interface SaveRoll {
	ability: Ability;
	dc?: number;
	dc_ability?: Ability;
	targets?: Targets;
	fail?: { damage: DamageOption[]; text?: string };
	success?: "half" | "none" | "text";
	success_text?: string;
	before?: string;
}
/**
 * Un ataque de una entrada (1.5.2; formato aprobado por el desarrollador el 2026-12-01): tipo; `spell` (con conjuro:
 * solo lo distingue el formato de 2014); bono (característica, competencia, `magic` —también al daño— y `adjust`, o
 * `to_hit` escrito a mano) y un bono alternativo con su texto; `range`, la distancia en pies («5», «80/320» o, en
 * `both`, «5, 20/60»: alcance y rango); objetivos; las opciones de daño; el texto de antes; y una salvación detrás del
 * impacto. El texto de la entrada va detrás de todo.
 */
export interface AttackRoll {
	kind: AttackKind;
	spell?: boolean;
	ability?: Ability;
	proficient: boolean;
	magic?: number;
	adjust?: number;
	to_hit?: number;
	to_hit_alt?: { value: number; text: string };
	range?: string;
	targets?: Targets;
	damage: DamageOption[];
	before?: string;
	save?: SaveRoll;
}

export interface StatEntry {
	name: string;
	/** Markdown. */
	text: string;
	/** Ataque con campos (1.5.2): la frase la escribe el plugin, y `text` va detrás. */
	attack?: AttackRoll;
	/** Salvación con campos (1.5.2): la frase la escribe el plugin, y `text` va detrás. */
	save?: SaveRoll;
	uses?: number;
	uses_lair?: number;
	uses_per?: UsesPer;
	recharge?: Recharge;
	/** Casillas gastadas (paso 4): usos, o la recarga (1 = gastada). Se leen del bloque de la nota (`uses.ts`, `applyUsed`), no de las propiedades. */
	used: number;
	/** Tipo (1.6, paso 6): la sección a la que va. Sin tipo, va a «Otras entradas». */
	kind?: EntrySection;
	/** «Fuera de su sección» (1.6, paso 6): va a «Otras entradas» aunque la plantilla tenga su sección. */
	loose: boolean;
	/** La lista de la nota de la que viene: `entries` o, en las notas de antes, la de su sección (`actions`…). */
	list: string;
	/** Posición en esa lista (para la clave de sus casillas; las entradas vacías no se leen). */
	index: number;
}

export interface SpellsPerDay {
	uses: number;
	/** Cada conjuro de la lista tiene sus propios usos («1/día cada uno»). */
	each: boolean;
	spells: string[];
	/** Usos gastados de la lista (sin `each`) y, con `each`, de cada conjuro (por su nombre). */
	used: number;
	usedEach: Record<string, number>;
	/** Posición en `per_day` de la nota (un objeto suelto cuenta como posición 0). */
	index: number;
}

export interface SpellLevel {
	/** 0 = trucos. */
	level: number;
	slots?: number;
	spells: string[];
	/** Espacios gastados. */
	used: number;
	/** Posición en `levels` de la nota (se dibujan ordenados por nivel). */
	index: number;
}

export interface SpellcastingBlock {
	/** Posición en `spellcasting` de la nota. */
	index: number;
	name: string;
	ability?: Ability;
	text: string;
	/** Usos y recarga del bloque entero (p. ej. «Protective Magic (3/Day)»), con sus casillas tras el nombre. */
	uses?: number;
	uses_lair?: number;
	uses_per?: UsesPer;
	recharge?: Recharge;
	used: number;
	/** No mostrar la CD de salvación ni el bonificador de ataque (los da ya el bloque principal). */
	hide_dc: boolean;
	at_will: string[];
	per_day: SpellsPerDay[];
	levels: SpellLevel[];
	footer: string;
}

export interface Statblock {
	/** `dnd5e-2024` o `dnd5e-2014` (por ahora se dibujan igual). */
	system: string;
	name: string;
	size: Size[];
	type: string[];
	subtype: string[];
	swarm_creature_size: Size[];
	alignment: string;

	ac?: NumOrText;
	ac_note: string;
	initiative_proficiency: Proficiency;
	initiative?: NumOrText;
	hp?: NumOrText;
	hp_formula: string;
	speed: Partial<Record<(typeof SPEEDS)[number], NumOrText>>;
	hover: boolean;
	cr: string;
	xp?: NumOrText;
	pb?: NumOrText;
	lair: boolean;
	xp_lair?: NumOrText;

	scores: Partial<Record<Ability, number>>;
	save_proficiencies: Ability[];
	saves: Partial<Record<Ability, NumOrText>>;

	skill_proficiencies: Record<string, Proficiency>;
	skills: Record<string, NumOrText>;
	vulnerabilities: string[];
	resistances: string[];
	immunities: string[];
	condition_immunities: string[];
	gear: string[];
	senses: Partial<Record<(typeof SENSES)[number], NumOrText>>;
	senses_other: string[];
	passive_perception?: NumOrText;
	languages: string[];

	/** Todas las entradas, en orden: las de `entries` y después las de las listas de antes, sección a sección. */
	entries: StatEntry[];
	spellcasting: SpellcastingBlock[];
	legendary_uses?: number;
	legendary_uses_lair?: number;
	/** Usos de acción legendaria gastados (casillas, paso 4). */
	legendary_used: number;
	legendary_header: string;
	/** Introducción de las acciones de guarida («On initiative count 20…»). */
	lair_actions_header: string;
	short_name: string;
	named: boolean;
	/** Libro y página, hábitats y tesoro (ids de `HABITATS` y `TREASURES` o texto): se dibujan con su bloque (2026-12-05). */
	source: string;
	page?: NumOrText;
	habitat: string[];
	treasure: string[];
	/** Columnas de este statblock; sin valor, las de su plantilla. */
	columns?: 1 | 2;
	/**
	 * Plantilla de este statblock (por nombre; propiedad `layout`, antes `preset`: 1.6, paso 1); vacía, la general de
	 * los ajustes.
	 */
	layout: string;
}

// ---------------------------------------------------------------- lectura

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** Número finito, o undefined. Acepta un texto con un número («12»). */
const num = (v: unknown): number | undefined => {
	if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
	if (typeof v === "string" && /^[+-]?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
	return undefined;
};
/** Número si lo es, texto si no; vacío = undefined. */
const numOrText = (v: unknown): NumOrText | undefined => num(v) ?? (str(v) || undefined);
/** Una lista de textos; un texto suelto cuenta como lista de uno. */
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);
const lower = (xs: string[]) => xs.map((x) => x.toLowerCase());
const bool = (v: unknown): boolean => v === true || v === "true" || v === "yes";
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined => {
	const s = str(v).toLowerCase();
	return (allowed as readonly string[]).includes(s) ? (s as T) : undefined;
};
const sizes = (v: unknown): Size[] => lower(list(v)).filter((s): s is Size => (SIZES as readonly string[]).includes(s));

function record<T>(v: unknown, keys: readonly string[], read: (x: unknown) => T | undefined): Partial<Record<string, T>> {
	const out: Partial<Record<string, T>> = {};
	if (!isObj(v)) return out;
	for (const [k, x] of Object.entries(v)) {
		const key = k.toLowerCase();
		if (!keys.includes(key)) continue;
		const val = read(x);
		if (val !== undefined) out[key] = val;
	}
	return out;
}

function readRecharge(v: unknown): Recharge | undefined {
	const n = num(v);
	if (n !== undefined) return n >= 1 && n <= 6 ? Math.round(n) : undefined;
	return pick(v, ["short", "long", "short_or_long"] as const);
}


/** Usos, usos en la guarida, por qué se recuperan y recarga (de una entrada o de un bloque de conjuros). */
function readUses(x: Raw): Pick<StatEntry, "uses" | "uses_lair" | "uses_per" | "recharge"> {
	const out: Pick<StatEntry, "uses" | "uses_lair" | "uses_per" | "recharge"> = {};
	const uses = num(x.uses);
	if (uses !== undefined && uses > 0) out.uses = Math.round(uses);
	const lair = num(x.uses_lair);
	if (lair !== undefined && lair > 0) out.uses_lair = Math.round(lair);
	const per = pick(x.uses_per, ["day", "short", "long", "round"] as const);
	if (per) out.uses_per = per;
	const recharge = readRecharge(x.recharge);
	if (recharge !== undefined) out.recharge = recharge;
	return out;
}

/** Un entero, o undefined. */
const int = (v: unknown): number | undefined => {
	const n = num(v);
	return n === undefined ? undefined : Math.round(n);
};
/** Un texto sin espacios alrededor, o undefined si está vacío. */
const opt = (v: unknown): string | undefined => str(v) || undefined;
/** Quita las claves sin valor (para que una entrada leída no lleve `undefined` sueltos). */
function clean<T extends object>(o: T): T {
	for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
	return o;
}

/** Los dados de una parte del daño: «NdM» o un número fijo. */
/**
 * Los dados de una parte: «NdM» o un número fijo, y lo que se sume detrás («1d6+3», «1d6 − 1»), que va al extra
 * (pedido del desarrollador tras la revisión de la 1.5.2: escribirlo así no debe hacer desaparecer la parte).
 */
const DICE = /^(\d+(?:d\d+)?)([+-]\d+)?$/;

/** Una parte del daño leída de la nota (o del formulario); sin dados válidos, ninguna. */
export function readDamagePart(v: unknown): DamagePart | undefined {
	if (!isObj(v)) return undefined;
	const m = DICE.exec(str(v.dice).replace(/\s+/g, "").replace(/−/g, "-").toLowerCase());
	if (!m) return undefined;
	const bonus = (int(v.bonus) ?? 0) + (m[2] ? Number(m[2]) : 0);
	const type = str(v.type);
	const known = (DAMAGE_TYPES as readonly string[]).includes(type.toLowerCase());
	return clean({ dice: m[1], mod: bool(v.mod) || undefined, bonus: bonus || undefined, type: type ? (known ? type.toLowerCase() : type) : undefined, average: int(v.average), text: opt(v.text) });
}

function readDamage(v: unknown): DamageOption[] {
	const items = Array.isArray(v) ? v : isObj(v) ? [v] : [];
	const out: DamageOption[] = [];
	for (const x of items) {
		if (!isObj(x)) continue;
		const parts = (Array.isArray(x.parts) ? x.parts : []).map(readDamagePart).filter((p): p is DamagePart => !!p);
		if (parts.length) out.push({ parts });
	}
	return out;
}

function readTargets(v: unknown): Targets | undefined {
	if (!isObj(v)) return undefined;
	const countText = str(v.count).toLowerCase();
	const n = int(v.count);
	const count: Targets["count"] = countText === "each" ? "each" : n !== undefined && n >= 1 ? n : undefined;
	const what = str(v.what);
	let area: Targets["area"];
	if (isObj(v.area)) {
		const shape = pick(v.area.shape, AREA_SHAPES);
		const size = int(v.area.size);
		const width = int(v.area.width);
		if (shape) area = clean({ shape, size: size && size > 0 ? size : undefined, width: width && width > 0 ? width : undefined });
	}
	const t = clean({
		count,
		up_to: (bool(v.up_to) && typeof count === "number") || undefined,
		what: what ? (["creature", "target"].includes(what.toLowerCase()) ? what.toLowerCase() : what) : undefined,
		area,
		text: opt(v.text),
	});
	return Object.keys(t).length ? t : undefined;
}

export function readSaveRoll(v: unknown): SaveRoll | undefined {
	if (!isObj(v)) return undefined;
	const ability = pick(v.ability, ABILITIES);
	if (!ability) return undefined;
	const dc = int(v.dc);
	let fail: SaveRoll["fail"];
	if (isObj(v.fail)) {
		const damage = readDamage(v.fail.damage);
		const text = opt(v.fail.text);
		if (damage.length || text) fail = clean({ damage, text });
	}
	return clean({
		ability,
		dc: dc !== undefined && dc > 0 ? dc : undefined,
		dc_ability: pick(v.dc_ability, ABILITIES),
		targets: readTargets(v.targets),
		fail,
		success: pick(v.success, ["half", "none", "text"] as const),
		success_text: opt(v.success_text),
		before: opt(v.before),
	});
}

export function readAttackRoll(v: unknown): AttackRoll | undefined {
	if (!isObj(v)) return undefined;
	const alt = isObj(v.to_hit_alt) ? { value: int(v.to_hit_alt.value), text: str(v.to_hit_alt.text) } : null;
	// La distancia: números separados por «/» y, en «ambos», una coma entre el alcance y el rango.
	const range = str(v.range).replace(/\s+/g, "").replace(",", ", ");
	return clean({
		kind: pick(v.kind, ATTACK_KINDS) ?? "melee",
		spell: bool(v.spell) || undefined,
		ability: pick(v.ability, ABILITIES),
		proficient: v.proficient !== false && v.proficient !== "false" && v.proficient !== "no",
		magic: int(v.magic) || undefined,
		adjust: int(v.adjust) || undefined,
		to_hit: int(v.to_hit),
		to_hit_alt: alt && alt.value !== undefined ? { value: alt.value, text: alt.text } : undefined,
		range: /^\d+(\/\d+)?(, \d+(\/\d+)?)?$/.test(range) ? range : undefined,
		targets: readTargets(v.targets),
		damage: readDamage(v.damage),
		before: opt(v.before),
		save: readSaveRoll(v.save),
	});
}

/** Las entradas de una lista de la nota: `entries` (cada una con su tipo) o una de las de antes (`kind`: su sección). */
function readEntries(v: unknown, list: string, kind?: EntrySection): StatEntry[] {
	if (!Array.isArray(v)) return [];
	const out: StatEntry[] = [];
	for (const [index, x] of v.entries()) {
		if (!isObj(x)) continue;
		const e: StatEntry = { name: str(x.name), text: typeof x.text === "string" ? x.text : str(x.text), loose: kind ? false : bool(x.loose), list, used: 0, index };
		const k = kind ?? pick(x.kind, ENTRY_SECTIONS);
		if (k) e.kind = k;
		const attack = readAttackRoll(x.attack);
		const saveRoll = attack ? undefined : readSaveRoll(x.save);
		if (attack) e.attack = attack;
		else if (saveRoll) e.save = saveRoll;
		if (!e.name && !e.text && !attack && !saveRoll) continue;
		out.push({ ...e, ...readUses(x) });
	}
	return out;
}

function readSpellcasting(v: unknown): SpellcastingBlock[] {
	if (!Array.isArray(v)) return [];
	const out: SpellcastingBlock[] = [];
	for (const [index, x] of v.entries()) {
		if (!isObj(x)) continue;
		// Con su posición en la nota, antes de quitar lo que no sea un objeto.
		const withIndex = (items: unknown[]) => items.map((item, i) => ({ item, i })).filter((p): p is { item: Raw; i: number } => isObj(p.item));
		const perDay = withIndex(Array.isArray(x.per_day) ? x.per_day : isObj(x.per_day) ? [x.per_day] : []);
		const levels = withIndex(Array.isArray(x.levels) ? x.levels : []);
		out.push({
			index,
			name: str(x.name),
			ability: pick(x.ability, ABILITIES),
			text: typeof x.text === "string" ? x.text : "",
			at_will: list(x.at_will),
			per_day: perDay
				.map(({ item: p, i }) => ({
					uses: Math.max(1, Math.round(num(p.uses) ?? 1)),
					each: bool(p.each),
					spells: list(p.spells),
					used: 0,
					usedEach: {},
					index: i,
				}))
				.filter((p) => p.spells.length),
			levels: levels
				.map(({ item: l, i }) => {
					const slots = num(l.slots);
					return { level: Math.max(0, Math.round(num(l.level) ?? 0)), slots: slots !== undefined ? Math.round(slots) : undefined, spells: list(l.spells), used: 0, index: i };
				})
				.filter((l) => l.spells.length)
				.sort((a, b) => a.level - b.level),
			footer: typeof x.footer === "string" ? x.footer : "",
			...readUses(x),
			used: 0,
			hide_dc: bool(x.hide_dc),
		});
	}
	return out;
}

/** Quita el prefijo y el sufijo de los statblocks del nombre de la nota («ST-Goblin» → «Goblin»). */
export function nameFromNote(basename: string, prefix: string, suffix: string): string {
	let n = basename;
	if (prefix && n.startsWith(prefix)) n = n.slice(prefix.length);
	if (suffix && n.endsWith(suffix)) n = n.slice(0, n.length - suffix.length);
	return n.trim() || basename;
}

/** Las entradas de un tipo, en orden (con las que estén fuera de su sección). */
export function entriesOf(sb: Pick<Statblock, "entries">, kind: EntrySection): StatEntry[] {
	return sb.entries.filter((e) => e.kind === kind);
}

/** ¿Las propiedades de la nota son de un statblock? (tienen `statblock`). */
export function isStatblock(fm: unknown): boolean {
	return isObj(fm) && !!str(fm.statblock);
}

/**
 * Lee el statblock de las propiedades de una nota. `fallbackName` es el nombre de la nota sin prefijo
 * ni sufijo, para cuando `name` está vacío.
 */
export function readStatblock(fm: Raw, fallbackName: string): Statblock {
	const entries = [...readEntries(fm.entries, "entries"), ...ENTRY_SECTIONS.flatMap((s) => readEntries(fm[s], s, s))];
	const prof = (v: unknown): Proficiency | undefined => pick(v, ["none", "proficient", "expertise"] as const);
	const skillKeys = Object.keys(SKILLS);
	const legendary = num(fm.legendary_uses);
	const legendaryLair = num(fm.legendary_uses_lair);
	return {
		system: str(fm.statblock),
		name: str(fm.name) || fallbackName,
		size: sizes(fm.size),
		type: list(fm.type),
		subtype: list(fm.subtype),
		swarm_creature_size: sizes(fm.swarm_creature_size),
		alignment: str(fm.alignment),

		ac: numOrText(fm.ac),
		ac_note: str(fm.ac_note),
		initiative_proficiency: prof(fm.initiative_proficiency) ?? "none",
		initiative: numOrText(fm.initiative),
		hp: numOrText(fm.hp),
		hp_formula: str(fm.hp_formula),
		speed: record(fm.speed, SPEEDS, numOrText),
		hover: bool(fm.hover) || (isObj(fm.speed) && bool(fm.speed.hover)),
		cr: str(fm.cr),
		xp: numOrText(fm.xp),
		pb: numOrText(fm.pb),
		lair: bool(fm.lair),
		xp_lair: numOrText(fm.xp_lair),

		scores: Object.fromEntries(ABILITIES.map((a) => [a, num(fm[a])]).filter(([, v]) => v !== undefined)) as Partial<Record<Ability, number>>,
		save_proficiencies: lower(list(fm.save_proficiencies)).filter((a): a is Ability => (ABILITIES as readonly string[]).includes(a)),
		saves: record(fm.saves, ABILITIES, numOrText),

		skill_proficiencies: record(fm.skill_proficiencies, skillKeys, prof) as Record<string, Proficiency>,
		skills: record(fm.skills, skillKeys, numOrText) as Record<string, NumOrText>,
		vulnerabilities: list(fm.vulnerabilities),
		resistances: list(fm.resistances),
		immunities: list(fm.immunities),
		condition_immunities: list(fm.condition_immunities),
		gear: list(fm.gear),
		senses: record(fm.senses, SENSES, numOrText),
		senses_other: list(fm.senses_other),
		passive_perception: numOrText(fm.passive_perception),
		languages: list(fm.languages),

		entries,
		spellcasting: readSpellcasting(fm.spellcasting),
		legendary_uses: legendary !== undefined && legendary > 0 ? Math.round(legendary) : undefined,
		legendary_uses_lair: legendaryLair !== undefined && legendaryLair > 0 ? Math.round(legendaryLair) : undefined,
		legendary_used: 0,
		legendary_header: typeof fm.legendary_header === "string" ? fm.legendary_header.trim() : "",
		lair_actions_header: typeof fm.lair_actions_header === "string" ? fm.lair_actions_header.trim() : "",
		short_name: str(fm.short_name),
		named: bool(fm.named),
		source: str(fm.source),
		page: numOrText(fm.page),
		habitat: list(fm.habitat),
		treasure: list(fm.treasure),
		columns: num(fm.columns) === 1 ? 1 : num(fm.columns) === 2 ? 2 : undefined,
		layout: str(fm.layout),
	};
}
