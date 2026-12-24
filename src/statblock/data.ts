import { WEAPON_IDS } from "./weapons";
import { hasOldRecovery, migrateRow, readRecovery, Recovery, RowKind } from "./recovery";

/** Las columnas de un statblock (1.10, paso 6b: hasta cuatro; maqueta 16.1). */
export type Columns = 1 | 2 | 3 | 4;
export const COLUMN_COUNTS: readonly Columns[] = [1, 2, 3, 4];
/** Las columnas leídas de una nota o una plantilla: de 1 a 4, o undefined. */
export const readColumns = (v: unknown): Columns | undefined => COLUMN_COUNTS.find((n) => n === v || (typeof v === "string" && v.trim() === String(n)));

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

/** Cómo se ven los usos (1.10, paso 7; maqueta 5.3): casillas o contador. Sin escribir, automático (casillas hasta 5; hasta 4 antes del 2026-12-14). */
export const USES_DISPLAYS = ["boxes", "counter"] as const;
export type UsesDisplay = (typeof USES_DISPLAYS)[number];

/**
 * Un contador con nombre de una entrada (1.10, paso 7; maqueta 5.2): «Paso brumoso (1/descanso largo) ☐». Va debajo del
 * texto de la entrada; lo gastado se guarda en el bloque de la nota (`entries.3.counters.0`).
 */
export interface EntryCounter {
	name: string;
	uses?: number;
	uses_lair?: number;
	/** Cuándo se recuperan los usos (1.10, paso 7b; `recovery.ts`). Sin nada, no se recuperan. */
	recovery: Recovery[];
	uses_display?: UsesDisplay;
	used: number;
	/** Posición en `counters` de la entrada en la nota. */
	index: number;
	/** «Salto de fila» (1.10, paso 11c.7b): en la fila de «Datos en grande», lo que sigue va en otra fila. */
	break?: boolean;
}

/**
 * Una opción de clase (1.10, paso 8; maqueta 5.4): una maniobra, una invocación, una forma salvaje. El nombre puede llevar
 * marcas de enlace; el texto es opcional. Con usos, su contador propio (lo gastado: `entries.3.options.items.2`).
 */
export interface EntryOption {
	name: string;
	text: string;
	chosen: boolean;
	uses?: number;
	uses_lair?: number;
	recovery: Recovery[];
	uses_display?: UsesDisplay;
	used: number;
	/** Posición en `options.items` de la entrada en la nota. */
	index: number;
}

/** La lista de opciones de una entrada (1.10, paso 8): «Maniobras», con cuántas se pueden elegir. */
export interface EntryOptions {
	title: string;
	max?: number;
	items: EntryOption[];
	/**
	 * «En la fila de datos» (1.10, paso 11c.7b; maqueta del 11c.7, §2): como «Opciones elegidas» de la plantilla, pero solo
	 * en esta entrada (`none`, no). Sin ella, lo de la plantilla.
	 */
	data_row?: OptionsDataRow | "none";
	/** «Salto de fila después» (paso 11c.7b): tras las celdas de las opciones, lo que sigue va en otra fila. */
	break?: boolean;
}

/**
 * Las opciones elegidas en la fila de «Datos en grande» (1.10, paso 11c.7b): `max`, el máximo («Maniobras 3»); `chosen`,
 * las elegidas y el máximo («2 / 3»); `both`, en dos celdas («Maniobras 3», «Elegidas 2»).
 */
export const OPTIONS_DATA_ROWS = ["max", "chosen", "both"] as const;
export type OptionsDataRow = (typeof OPTIONS_DATA_ROWS)[number];

/** Un dato destacado de una entrada (1.10, paso 7c): su etiqueta y su valor, los dos en texto. */
export interface EntryHighlight {
	label: string;
	value: string;
	/** «Salto de fila» (1.10, paso 11c.7b): lo que sigue va en otra fila. */
	break?: boolean;
}

/**
 * Un bonificador (1.10, paso 11c.7c; maqueta del 11c.7, §4): un número y características sumadas o restadas. En la nota, un
 * número o un texto con los ids de las características («wis + 1»); en el formulario, con sus abreviaturas («Sab + 1»).
 */
export interface Bonus {
	n: number;
	abilities: { ability: Ability; sign: 1 | -1 }[];
}

/** Ventaja o desventaja permanente (paso 11c.7c); `none`, ninguna aunque la diera otra cosa (la armadura en Sigilo). */
export const ADVANTAGES = ["advantage", "disadvantage", "none"] as const;
export type Advantage = (typeof ADVANTAGES)[number];

/**
 * Lee un bonificador: un número o un texto con números y características unidos por + y − («wis + 1», «-1»). `ability`
 * reconoce cada característica (sin ella, por su id). Cualquier otra cosa, o vacío, nada.
 */
export function parseBonus(v: unknown, ability: (token: string) => Ability | undefined = (t) => ABILITIES.find((a) => a === t.toLowerCase())): Bonus | undefined {
	if (typeof v === "number") return Number.isFinite(v) ? { n: Math.round(v), abilities: [] } : undefined;
	if (typeof v !== "string") return undefined;
	const out: Bonus = { n: 0, abilities: [] };
	let sign: 1 | -1 = 1;
	let needTerm = true;
	for (const p of v.replace(/[−–]/g, "-").split(/([+-])/).map((x) => x.trim())) {
		if (!p) continue;
		if (p === "+" || p === "-") {
			if (p === "-") sign = needTerm ? ((-sign) as 1 | -1) : -1;
			else if (!needTerm) sign = 1;
			needTerm = true;
			continue;
		}
		if (!needTerm) return undefined;
		if (/^\d+$/.test(p)) out.n += sign * Number(p);
		else {
			const a = ability(p);
			if (!a) return undefined;
			out.abilities.push({ ability: a, sign });
		}
		sign = 1;
		needTerm = false;
	}
	return needTerm ? undefined : out;
}

/** Un bonificador escrito: las características (con `name`; sin él, su id) y después el número («wis + 1», «Sab − 1»). */
export function bonusText(b: Bonus, name: (a: Ability) => string = (a) => a, minus = "-"): string {
	const terms: { sign: 1 | -1; text: string }[] = [...b.abilities.map((x) => ({ sign: x.sign, text: name(x.ability) })), ...(b.n || !b.abilities.length ? [{ sign: (b.n < 0 ? -1 : 1) as 1 | -1, text: String(Math.abs(b.n)) }] : [])];
	return terms.map((t, i) => (i ? ` ${t.sign < 0 ? minus : "+"} ${t.text}` : t.sign < 0 ? `${minus}${t.text}` : t.text)).join("");
}

/** Lo que vale un bonificador con esos modificadores (una característica sin puntuación, 0). */
export const bonusValue = (b: Bonus, mods: Partial<Record<Ability, number>>): number => b.abilities.reduce((sum, x) => sum + x.sign * (mods[x.ability] ?? 0), b.n);

/** Un bonificador como se guarda en la nota: un número o, con características, su texto con los ids. */
export const bonusStored = (b: Bonus): number | string => (b.abilities.length ? bonusText(b) : b.n);

/** ¿Pone la hoja la concentración en sus tablas? La casilla «Mostrar» o, sin tocarla, si lanza conjuros (paso 11c.7c). */
export const concentrationShown = (sb: Pick<Statblock, "concentration_shown" | "spellcasting">): boolean => sb.concentration_shown ?? sb.spellcasting.length > 0;

/** Competencias con armaduras y armas (1.6, paso 7a): las de las reglas; lo demás se escribe tal cual. */
export const ARMOR_TRAINING = ["light", "medium", "heavy", "shields"] as const;
export const WEAPON_TRAINING = ["simple", "martial"] as const;

/**
 * Las frases de daño no mágico de 2014 (1.6, paso 7a; las de los Manuales y de CoS Reloaded), en minúsculas, con su id
 * (`statblock.defense.*`). Se guardan en inglés, como las escribe el importador. «from nonmagical weapons» (CoS
 * Reloaded) se lee como «No mágicos»: las reglas lo tratan igual.
 */
export const DEFENSE_PHRASES: Record<string, string> = {
	"bludgeoning, piercing, and slashing from nonmagical attacks": "nonmagical",
	"bludgeoning, piercing, and slashing from nonmagical weapons": "nonmagical",
	"bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered": "nonmagical_silver",
	"bludgeoning, piercing, and slashing from nonmagical attacks that aren't adamantine": "nonmagical_adamantine",
};
/** El id de una frase de daño no mágico («nonmagical»…), o undefined si no es una de ellas. */
export function defensePhrase(text: string): string | undefined {
	return DEFENSE_PHRASES[text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[’]/g, "'")];
}
/** Los ids de las frases de daño no mágico, en el orden de sus botones del formulario (1.6, paso 7). */
export const DEFENSE_PHRASE_IDS = ["nonmagical", "nonmagical_silver", "nonmagical_adamantine"] as const;
/** La frase con la que se guarda cada id: la primera de `DEFENSE_PHRASES` (la de los Manuales). */
export function defensePhraseText(id: string): string | undefined {
	return Object.keys(DEFENSE_PHRASES).find((k) => DEFENSE_PHRASES[k] === id);
}

/**
 * Las herramientas del Manual del Jugador de 2024 (1.6, paso 7), con la característica con la que se usan: el formulario
 * las sugiere con ella puesta. Se guardan con su nombre en inglés (`statblock.tool.<id>` de `en.json`) y se ven
 * traducidas. Los juegos y los instrumentos, uno a uno.
 */
export const TOOLS: Record<string, Ability> = {
	alchemists_supplies: "int",
	brewers_supplies: "int",
	calligraphers_supplies: "dex",
	carpenters_tools: "str",
	cartographers_tools: "wis",
	cobblers_tools: "dex",
	cooks_utensils: "wis",
	glassblowers_tools: "int",
	jewelers_tools: "int",
	leatherworkers_tools: "dex",
	masons_tools: "str",
	painters_supplies: "wis",
	potters_tools: "int",
	smiths_tools: "str",
	tinkers_tools: "dex",
	weavers_tools: "dex",
	woodcarvers_tools: "dex",
	disguise_kit: "cha",
	forgery_kit: "dex",
	dice_set: "wis",
	dragonchess_set: "wis",
	playing_card_set: "wis",
	three_dragon_ante_set: "wis",
	herbalism_kit: "int",
	bagpipes: "cha",
	drum: "cha",
	dulcimer: "cha",
	flute: "cha",
	horn: "cha",
	lute: "cha",
	lyre: "cha",
	pan_flute: "cha",
	shawm: "cha",
	viol: "cha",
	navigators_tools: "wis",
	poisoners_kit: "int",
	thieves_tools: "dex",
};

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
 * `creature`, `target` o un texto propio; `area`, forma y tamaño en pies (`width`, el ancho de una línea) o, con la forma
 * `special` (paso 11c.3h2, como en los conjuros), solo su texto;
 * `text`, lo que va detrás.
 */
export interface Targets {
	count?: number | "each";
	up_to?: boolean;
	what?: string;
	area?: { shape: AreaShape; size?: number; width?: number; unit?: "miles" } | { shape: "special"; text?: string };
	text?: string;
}
/**
 * Una salvación de una entrada (o la que sigue al impacto de un ataque): característica, CD (escrita; si no,
 * 8 + competencia + `dc_ability`), a quién afecta, qué pasa si falla y si la supera (`half`, `none` o `text`, con
 * `success_text`), y el texto narrativo de antes.
 */
export interface SaveRoll {
	/**
	 * Salvación o prueba (1.10, paso 11c.3h2; maqueta de formularios V2, «Salvación»; antes, una característica o dos):
	 * características y habilidades por su id (`dex`, `athletics`) u otro texto, tal cual, en su orden. En la nota,
	 * `ability: dex` o `ability: [dex, athletics]`. Al menos una.
	 */
	checks: string[];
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
/**
 * El bonificador alternativo de un ataque (1.6, paso 7a; antes solo `{ value, text }`): como el principal —característica
 * (sin ella, la del ataque), competencia y pericia, mágico y ajuste, o `to_hit` escrito— y su condición («con
 * shillelagh»). El `value` de las notas de antes se lee como `to_hit`.
 */
export interface AltBonus {
	ability?: Ability;
	proficient: boolean;
	expertise?: boolean;
	/** «Extra» (paso 11c.3h2; el `magic` de antes se le suma al leer). */
	adjust?: number;
	to_hit?: number;
	text: string;
}

export interface AttackRoll {
	kind: AttackKind;
	spell?: boolean;
	ability?: Ability;
	proficient: boolean;
	/** Pericia (1.6, paso 7a; regla opcional): dos veces el BC. Se guarda como `proficient: expertise`. */
	expertise?: boolean;
	/**
	 * «Extra» (1.10, paso 11c.3h2; antes «Ajuste»): suma al bonificador. Hasta entonces había también `magic` («Mágico»,
	 * al bonificador y al daño con «+ Caract.»): se lee como «Extra» aquí y en esas partes del daño, con los mismos
	 * resultados (`readAttackRoll`), y el formulario lo pasa al guardar (`convertMagic`).
	 */
	adjust?: number;
	/**
	 * Las maestrías del ataque (1.10, paso 11c.3h2; maqueta V2, «Ataque»): ids de `allMasteries` (`sap`) u otro texto.
	 * Hasta entonces, `mastery: true` (la del arma, con «Maestría con armas» en el personaje): ya no se lee.
	 */
	mastery?: string[];
	/** «Preparada» (paso 11c.3h2): solo en un PJ; sin ella, en la hoja, ○. En una criatura, la maestría se usa siempre. */
	mastery_ready?: boolean;
	/**
	 * «En la tabla de armas» (1.10, paso 11c.7a): solo si se cambió; sin ella, va si la entrada es un arma o el Golpe sin
	 * armas (`attackInWeaponTable`, `layout.ts`).
	 */
	weapon_table?: boolean;
	/**
	 * Las propiedades del ataque en la tabla de armas (paso 11c.7a): ids de `allProperties` (`versatile`) u otro texto. Sin
	 * ellas, las del arma; vacías, ninguna (Danavar: el Bastón con Shillelagh, sin Versátil).
	 */
	properties?: string[];
	to_hit?: number;
	to_hit_alt?: AltBonus;
	range?: string;
	targets?: Targets;
	damage: DamageOption[];
	/** «Y además» (paso 11c.3h2): sigue la frase del daño («…Poison damage, and the target has the Poisoned condition»). */
	and?: string;
	before?: string;
	save?: SaveRoll;
}

/** Cómo empieza una entrada plegable. */
export const FOLD_MODES = ["closed", "open"] as const;
export type FoldMode = (typeof FOLD_MODES)[number];
/** «Plegable» en la nota (1.10, paso 12a): sin nada, como su sección; `never`, «No», aunque la sección pliegue sus entradas. */
export const FOLD_CHOICES = [...FOLD_MODES, "never"] as const;
export type FoldChoice = (typeof FOLD_CHOICES)[number];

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
	/** Cuándo se recuperan los usos (1.10, paso 7b; `recovery.ts`). Sin nada, no se recuperan. */
	recovery: Recovery[];
	/** Casillas o contador (1.10, paso 7). */
	uses_display?: UsesDisplay;
	/** Casillas gastadas (paso 4): usos, o la recarga (1 = gastada). Se leen del bloque de la nota (`uses.ts`, `applyUsed`), no de las propiedades. */
	used: number;
	/** Los contadores con nombre (1.10, paso 7), debajo del texto. */
	counters?: EntryCounter[];
	/**
	 * Los datos destacados (1.10, paso 7c; maqueta 17.1): «Formas 6», «Ataque +7». Solo se ven en las tarjetas con «Datos
	 * en grande», en su fila de celdas. El valor es texto (puede llevar marcas de enlace).
	 */
	highlights?: EntryHighlight[];
	/** Las opciones de clase (1.10, paso 8; maqueta 5.4), debajo del texto. */
	options?: EntryOptions;
	/** Tipo (1.6, paso 6): la sección a la que va. Sin tipo, va a «Otras entradas». */
	kind?: EntrySection;
	/** «Fuera de su sección» (1.6, paso 6): va a «Otras entradas» aunque la plantilla tenga su sección. */
	loose: boolean;
	/**
	 * Introducción de su sección (1.10, paso 11c.3h; maqueta de formularios V2, «Introducción»): sin nombre, se escribe al
	 * principio de su sección y sus usos van tras el título de la sección. Sustituye a `legendary_uses`, `legendary_uses_lair`,
	 * `legendary_header` y `lair_actions_header` (`legendary.ts`). Solo con sección (`kind`) y sin `loose`.
	 */
	intro?: boolean;
	/** Plegable (1.9.3), cerrada o abierta al dibujarla: se ve su nombre con sus usos y, dentro, lo demás. */
	collapsible?: FoldChoice;
	/** De dónde viene (1.10, paso 6; maqueta 5.1): su clase, subclase, especie, trasfondo o dote. */
	origin?: EntryOrigin;
	/** La lista de la nota de la que viene: `entries` o, en las notas de antes, la de su sección (`actions`…). */
	list: string;
	/** Posición en esa lista (para la clave de sus casillas; las entradas vacías no se leen). */
	index: number;
}

/**
 * Una lista de conjuros. Desde el paso 7a de la 1.6 lleva periodo (desde la 1.10, paso 7b, `recovery`; `will`, «A voluntad», que sustituye a la
 * lista fija `at_will` de antes) y recarga, como la fila de usos de las entradas. Sin usos ni recarga, al día, un uso.
 */
export interface SpellsPerDay {
	uses?: number;
	/** Cuándo se recuperan sus usos (1.10, paso 7b). */
	recovery: Recovery[];
	/** «A voluntad» (`recovery: [will]`; antes `uses_per: will`): sin usos ni recuperación. */
	will?: boolean;
	/** Cada conjuro de la lista tiene sus propios usos («1/día cada uno»). */
	each: boolean;
	spells: string[];
	/** Usos gastados de la lista (sin `each`) y, con `each`, de cada conjuro (por su nombre). */
	used: number;
	usedEach: Record<string, number>;
	/** «Mostrar como» de la lista (1.10, paso 11c.3g; F9). */
	uses_display?: UsesDisplay;
	/** Posición en `per_day` de la nota (un objeto suelto cuenta como posición 0). */
	index: number;
}

/**
 * Cómo tiene un PJ un conjuro de un nivel (1.10, paso 9; maqueta 6.1): preparado (en los trucos, conocido) o siempre
 * preparado (no cuenta para el máximo; sin origen desde el 2026-12-14, decidido por el desarrollador al probarlo). En la
 * nota, el conjuro pasa a ser `{ spell, prepared: true }` o `{ spell, always: true }`; escrito como texto, está disponible
 * pero no preparado. `index`: su posición en `spells` de la nota (para cambiarlo desde la hoja).
 */
export interface SpellMark {
	prepared: boolean;
	always: boolean;
	index: number;
}

export interface SpellLevel {
	/** 0 = trucos. */
	level: number;
	slots?: number;
	/** Cuándo vuelven los espacios (1.10, paso 7b; antes, sin escribir, tras un descanso largo). */
	recovery: Recovery[];
	spells: string[];
	/** Lo preparado de cada conjuro de `spells`, en el mismo orden (1.10, paso 9). */
	marks: SpellMark[];
	/** Espacios gastados. */
	used: number;
	/** «Mostrar como» del nivel (1.10, paso 9b; maqueta 6.5): en la tarjeta, `counter` va en celdas Nivel | Usos | Usados. */
	uses_display?: UsesDisplay;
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
	/** Cuándo se recuperan los usos (1.10, paso 7b; `recovery.ts`). Sin nada, no se recuperan. */
	recovery: Recovery[];
	/** «Mostrar como» del bloque (1.10, paso 11c.3g; F9). */
	uses_display?: UsesDisplay;
	used: number;
	/**
	 * CD de salvación y bonificador de ataque escritos (paso 7a): mandan sobre los calculados. Se muestran en el primer
	 * bloque con su característica y en los que los tengan escritos (`hide_dc`, la casilla de antes, ya no se lee).
	 */
	dc?: number;
	attack?: number;
	/** Las listas (paso 7a: «A voluntad» es una más, con `will`; la `at_will` de antes se lee como la primera). */
	per_day: SpellsPerDay[];
	levels: SpellLevel[];
	/** Los máximos de trucos conocidos y de conjuros preparados de un PJ (1.10, paso 9; maqueta 6.1). */
	cantrips_max?: number;
	prepared_max?: number;
	footer: string;
	/** Plegable (1.9.3), como las entradas: se ve su nombre con sus usos y, dentro, lo demás. */
	collapsible?: FoldChoice;
	/** De dónde sale, en un PJ (1.10, paso 11c.7e; maqueta del 11c.7, §8): como el de las entradas. */
	origin?: EntryOrigin;
}

/** Una herramienta (paso 7a): nombre, característica, competencia o pericia, y el valor si se escribe a mano. */
export interface Tool {
	name: string;
	ability?: Ability;
	proficiency: Proficiency;
	value?: NumOrText;
}

/** Una clase de un personaje jugador (1.10, paso 2): clase, nivel, subclase y dado de golpe (6, 8, 10 o 12). */
export interface PcUsed {
	hitDice: Record<number, number>;
	inspiration: number;
	successes: number;
	failures: number;
}

/** Los orígenes de una entrada (1.10, paso 6). */
export const ORIGIN_TYPES = ["class", "subclass", "species", "background", "feat"] as const;
export type OriginType = (typeof ORIGIN_TYPES)[number];
/**
 * El origen de una entrada (maqueta 5.1): `{ type: class, class: Druida }`, `{ type: subclass, subclass: Círculo de las
 * Estrellas }`, `{ type: species }`, `{ type: feat, name: Tocado por las Hadas }`. `class` y `subclass`: cuál de las
 * de la nota (con una sola, no hace falta). La subclase va por su nombre (pedido al probar el paso 6): puede haber dos
 * veces la misma clase con subclases distintas, o una subclase sin clase.
 */
export interface EntryOrigin {
	type: OriginType;
	class?: string;
	subclass?: string;
	name?: string;
}

/** El origen escrito en una entrada, o undefined. */
export function readOrigin(v: unknown): EntryOrigin | undefined {
	if (!isObj(v)) return undefined;
	const type = pick(v.type, ORIGIN_TYPES);
	if (!type) return undefined;
	const cls = str(v.class).trim();
	const subclass = str(v.subclass).trim();
	const name = str(v.name).trim();
	return { type, ...(cls ? { class: cls } : {}), ...(subclass ? { subclass } : {}), ...(name ? { name } : {}) };
}

export interface PcClass {
	/** Su posición en la lista de la nota (1.10, paso 4: la clave de sus casillas de dados de golpe, `hit_dice.N`). */
	index: number;
	class: string;
	level?: number;
	subclass: string;
	hit_die?: number;
}

/** Los dados de golpe de las reglas. */
export const HIT_DICE = [4, 6, 8, 10, 12, 20] as const;

export interface Statblock {
	/** `dnd5e-2024` o `dnd5e-2014` (por ahora se dibujan igual). */
	system: string;
	name: string;
	/**
	 * Personaje jugador (1.10, paso 2; propiedad `pc: true`): el VD es el nivel (`cr`; vacío, la suma de las clases) y
	 * los PX, la experiencia (sin cálculo); el BC sale del nivel.
	 */
	pc: boolean;
	classes: PcClass[];
	/** Especie y trasfondo de un PJ (texto libre). */
	species: string;
	background: string;
	size: Size[];
	type: string[];
	subtype: string[];
	swarm_creature_size: Size[];
	alignment: string;

	ac?: NumOrText;
	ac_note: string;
	/** «Defensa sin armadura» (1.10, paso 3): la característica que se suma a 10 + Des sin armadura, y si no vale con escudo (Monje). */
	ac_unarmored?: Ability;
	ac_unarmored_no_shield: boolean;
	initiative_proficiency: Proficiency;
	initiative?: NumOrText;
	/** Bonificador y ventaja de la iniciativa (1.10, paso 11c.7c; maqueta del 11c.7, §5): sin el general de habilidades. */
	initiative_bonus?: Bonus;
	initiative_advantage?: Advantage;
	hp?: NumOrText;
	hp_formula: string;
	speed: Partial<Record<(typeof SPEEDS)[number], NumOrText>>;
	/** Otras velocidades (paso 7a): textos enteros («teletransporte 30 pies»), con sus distancias detectadas. */
	speed_other: string[];
	hover: boolean;
	cr: string;
	xp?: NumOrText;
	pb?: NumOrText;
	lair: boolean;
	xp_lair?: NumOrText;

	scores: Partial<Record<Ability, number>>;
	save_proficiencies: Ability[];
	/** Pericia en salvaciones (paso 7a; regla opcional): dos veces el BC. Implica la competencia. */
	save_expertise: Ability[];
	saves: Partial<Record<Ability, NumOrText>>;
	/**
	 * Bonificadores y ventaja (1.10, paso 11c.7c; maqueta del 11c.7, §4): `saves_bonus`, el de todas las salvaciones;
	 * `save_bonus`, el de cada una, que sustituye al general (`0`, sin bonificador); `save_advantage`, la ventaja o
	 * desventaja permanente (`none`: ninguna, aunque la diera otra cosa). Lo mismo en las habilidades. El valor escrito
	 * (`saves`, `skills`) sigue mandando.
	 */
	saves_bonus?: Bonus;
	save_bonus: Partial<Record<Ability, Bonus>>;
	save_advantage: Partial<Record<Ability, Advantage>>;
	/**
	 * La concentración como salvación (paso 11c.7c; maqueta del 11c.7, §6): por defecto, la de Constitución (y su ventaja).
	 * Con `concentration_bonus`, su bonificador en lugar del de Constitución; `concentration`, el valor escrito.
	 */
	concentration?: NumOrText;
	concentration_bonus?: Bonus;
	concentration_advantage?: Advantage;
	/**
	 * «Mostrar» (paso 11c.7c, pedido al probarlo): si la hoja pone la concentración en las tablas de la plantilla («Todas
	 * las salvaciones», «Características con habilidades»). Sin tocarla, sí con algún bloque de lanzamiento de conjuros
	 * (`concentrationShown`). No cuenta para la línea de salvaciones (J7).
	 */
	concentration_shown?: boolean;

	skill_proficiencies: Record<string, Proficiency>;
	skills: Record<string, NumOrText>;
	skills_bonus?: Bonus;
	skill_bonus: Record<string, Bonus>;
	skill_advantage: Record<string, Advantage>;
	vulnerabilities: string[];
	resistances: string[];
	immunities: string[];
	condition_immunities: string[];
	/** El equipo: cada objeto, su texto (`{ item, attuned }` → `item`). */
	gear: string[];
	/** Los objetos sintonizados del equipo (1.10, paso 3), con su texto como en `gear`. */
	attuned: string[];
	senses: Partial<Record<(typeof SENSES)[number], NumOrText>>;
	senses_other: string[];
	passive_perception?: NumOrText;
	languages: string[];
	/** Competencias con armaduras y armas (paso 7a): ids de `ARMOR_TRAINING`/`WEAPON_TRAINING` (y, en las armas, de `WEAPONS`, paso 7b) o texto. */
	armor_proficiencies: string[];
	weapon_proficiencies: string[];
	/** Herramientas (paso 7a): como las habilidades, con su característica, competencia o pericia y su valor escrito. */
	tools: Tool[];

	/** Todas las entradas, en orden: las de `entries` y después las de las listas de antes, sección a sección. */
	entries: StatEntry[];
	spellcasting: SpellcastingBlock[];
	/** Lo marcado en las casillas de un PJ (1.10, paso 4): dados de golpe por clase (su `index`), inspiración y salvaciones contra la muerte. */
	pc_used: PcUsed;
	short_name: string;
	named: boolean;
	/** Libro y página, hábitats y tesoro (ids de `HABITATS` y `TREASURES` o texto): se dibujan con su bloque (2026-12-05). */
	source: string;
	page?: NumOrText;
	habitat: string[];
	treasure: string[];
	/** Columnas de este statblock; sin valor, las de su plantilla. */
	columns?: Columns;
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
/** ¿Es alguien único, un PJ o una criatura con «Nombre propio»? Sus PG y sus usos son los del tracker (1.10, paso 12a). */
export const isUnique = (fm: Record<string, unknown>): boolean => bool(fm.pc) || bool(fm.named);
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

/**
 * La recuperación de una fila (1.10, paso 7b): `recovery` o, en una nota de antes (con `uses_per` o `recharge`), lo
 * que decía (`migrateRow`, sin cambiar la nota).
 */
function rowRecovery(x: Raw, kind: RowKind): { recovery: Recovery[]; will: boolean } {
	if ("recovery" in x || !hasOldRecovery(x)) return readRecovery(x.recovery);
	const copy: Raw = { uses: x.uses, slots: x.slots, uses_per: x.uses_per, recharge: x.recharge };
	migrateRow(copy, kind);
	return readRecovery(copy.recovery);
}


/** Usos, usos en la guarida, por qué se recuperan y recarga (de una entrada o de un bloque de conjuros). */
/** Los contadores de una entrada (1.10, paso 7): los que tienen nombre, usos o recarga. */
function readCounters(v: unknown): EntryCounter[] {
	if (!Array.isArray(v)) return [];
	const out: EntryCounter[] = [];
	for (const [index, x] of v.entries()) {
		if (!isObj(x)) continue;
		const c: EntryCounter = { name: str(x.name), used: 0, index, ...readUses(x), ...(x.break === true ? { break: true } : {}) };
		if (c.name || c.uses || c.recovery.length) out.push(c);
	}
	return out;
}

/** Los datos destacados de una entrada (1.10, paso 7c): los que tienen etiqueta o valor. */
function readHighlights(v: unknown): EntryHighlight[] {
	if (!Array.isArray(v)) return [];
	const out: EntryHighlight[] = [];
	for (const x of v) {
		if (!isObj(x)) continue;
		const h: EntryHighlight = { label: str(x.label), value: str(x.value), ...(x.break === true ? { break: true } : {}) };
		if (h.label || h.value) out.push(h);
	}
	return out;
}

/** Las opciones de clase de una entrada (1.10, paso 8): las que tienen nombre o texto. Sin ninguna ni título, nada. */
function readOptions(v: unknown): EntryOptions | undefined {
	if (!isObj(v)) return undefined;
	const items: EntryOption[] = [];
	if (Array.isArray(v.items))
		for (const [index, x] of v.items.entries()) {
			if (!isObj(x)) continue;
			const o: EntryOption = { name: str(x.name), text: typeof x.text === "string" ? x.text.trim() : str(x.text), chosen: bool(x.chosen), used: 0, index, ...readUses(x) };
			if (o.name || o.text) items.push(o);
		}
	const title = str(v.title);
	if (!items.length && !title) return undefined;
	const max = int(v.max);
	const dataRow = v.data_row === "none" ? "none" : pick(v.data_row, OPTIONS_DATA_ROWS);
	return { title, items, ...(max !== undefined && max > 0 ? { max } : {}), ...(dataRow ? { data_row: dataRow } : {}), ...(v.break === true ? { break: true } : {}) };
}

function readUses(x: Raw, kind: RowKind = "entry"): Pick<StatEntry, "uses" | "uses_lair" | "recovery" | "uses_display"> {
	const out: Pick<StatEntry, "uses" | "uses_lair" | "recovery" | "uses_display"> = { recovery: rowRecovery(x, kind).recovery };
	const uses = num(x.uses);
	if (uses !== undefined && uses > 0) out.uses = Math.round(uses);
	const lair = num(x.uses_lair);
	if (lair !== undefined && lair > 0) out.uses_lair = Math.round(lair);
	const shown = pick(x.uses_display, USES_DISPLAYS);
	if (shown) out.uses_display = shown;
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

/**
 * Los dados de una parte: «NdM» o un número fijo, y lo que se sume detrás («1d6+3», «1d6 − 1»), que va al extra
 * (pedido del desarrollador tras la revisión de la 1.5.2: escribirlo así no debe hacer desaparecer la parte).
 */
const DICE = /^(\d+(?:d\d+)?)([+-]\d+)?$/;

/** Unos dados escritos («2d6», «1d6+3», «10d6 − 40», «70»): los dados y lo que se suma detrás; sin dados válidos, nada. También para el daño de los conjuros (1.8). */
export function parseDice(v: unknown): { dice: string; bonus: number } | undefined {
	const m = DICE.exec(str(v).replace(/\s+/g, "").replace(/−/g, "-").toLowerCase());
	return m ? { dice: m[1], bonus: m[2] ? Number(m[2]) : 0 } : undefined;
}

/** Una parte del daño leída de la nota (o del formulario); sin dados válidos, ninguna. */
export function readDamagePart(v: unknown): DamagePart | undefined {
	if (!isObj(v)) return undefined;
	const m = parseDice(v.dice);
	if (!m) return undefined;
	const bonus = (int(v.bonus) ?? 0) + m.bonus;
	const type = str(v.type);
	const known = (DAMAGE_TYPES as readonly string[]).includes(type.toLowerCase());
	return clean({ dice: m.dice, mod: bool(v.mod) || undefined, bonus: bonus || undefined, type: type ? (known ? type.toLowerCase() : type) : undefined, average: int(v.average), text: opt(v.text) });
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
	if (isObj(v.area) && v.area.shape === "special") area = clean({ shape: "special" as const, text: opt(v.area.text) });
	else if (isObj(v.area)) {
		const shape = pick(v.area.shape, AREA_SHAPES);
		// Con decimales (paso 11c.3h2: «Tamaño y Ancho admiten decimales»).
		const size = num(v.area.size);
		const width = num(v.area.width);
		// En millas, como en los conjuros (G5, paso 11c.8d).
		if (shape) area = clean({ shape, size: size && size > 0 ? size : undefined, width: width && width > 0 ? width : undefined, unit: v.area.unit === "miles" ? ("miles" as const) : undefined });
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
	const checks = readChecks(v.ability);
	if (!checks.length) return undefined;
	const dc = int(v.dc);
	let fail: SaveRoll["fail"];
	if (isObj(v.fail)) {
		const damage = readDamage(v.fail.damage);
		const text = opt(v.fail.text);
		if (damage.length || text) fail = clean({ damage, text });
	}
	return clean({
		checks,
		dc: dc !== undefined && dc > 0 ? dc : undefined,
		dc_ability: pick(v.dc_ability, ABILITIES),
		targets: readTargets(v.targets),
		fail,
		success: pick(v.success, ["half", "none", "text"] as const),
		success_text: opt(v.success_text),
		before: opt(v.before),
	});
}

/** Una característica o una habilidad, por su id (`con`, `history`); otra cosa, `undefined`. También en los conjuros. */
export function checkId(text: string): string | undefined {
	const id = text.trim().toLowerCase();
	return (ABILITIES as readonly string[]).includes(id) || id in SKILLS ? id : undefined;
}

/** Salvación o prueba (paso 11c.3h2): características y habilidades por su id, en minúsculas; lo demás, tal cual. Sin repetidos. */
export function readChecks(v: unknown): string[] {
	const out: string[] = [];
	for (const x of Array.isArray(v) ? v : [v]) {
		const text = typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "";
		if (!text) continue;
		const value = checkId(text) ?? text;
		if (!out.some((y) => y.toLowerCase() === value.toLowerCase())) out.push(value);
	}
	return out;
}

/** Una lista de textos (las maestrías): sin vacíos ni repetidos; `true` (lo de antes) no es ninguna. */
function readChecksList(v: unknown): string[] {
	const out: string[] = [];
	for (const x of Array.isArray(v) ? v : [v]) {
		const text = typeof x === "string" ? x.trim() : "";
		if (text && !out.includes(text)) out.push(text);
	}
	return out;
}

/** Competencia de un ataque: `false`/«no» la quita; `expertise`, pericia (paso 7a); lo demás, competencia. */
function readAttackProficiency(v: unknown): { proficient: boolean; expertise?: boolean } {
	if (v === false || v === "false" || v === "no") return { proficient: false };
	return v === "expertise" ? { proficient: true, expertise: true } : { proficient: true };
}

/**
 * El bonificador alternativo (paso 7a): con característica (sin ella, la del ataque), un valor escrito (`to_hit`; en las
 * notas de antes, `value`) o algo que lo cambie (condición, mágico, ajuste, competencia). Vacío, ninguno.
 */
function readAltBonus(v: unknown): AltBonus | undefined {
	if (!isObj(v)) return undefined;
	const toHit = int(v.to_hit) ?? int(v.value);
	const ability = pick(v.ability, ABILITIES);
	// «Mágico» (antes del paso 11c.3h2) se suma al «Extra».
	const extra = (int(v.magic) ?? 0) + (int(v.adjust) ?? 0);
	if (toHit === undefined && !ability && !str(v.text) && !extra && v.proficient === undefined) return undefined;
	return clean({ ability, ...readAttackProficiency(v.proficient), adjust: extra || undefined, to_hit: toHit, text: str(v.text) });
}

export function readAttackRoll(v: unknown): AttackRoll | undefined {
	if (!isObj(v)) return undefined;
	// La distancia: números separados por «/» y, en «ambos», una coma entre el alcance y el rango.
	const range = str(v.range).replace(/\s+/g, "").replace(",", ", ");
	// «Mágico» (antes del paso 11c.3h2): al «Extra» del bonificador y al de cada parte del daño con «+ Caract.».
	const magic = int(v.magic) ?? 0;
	const extra = magic + (int(v.adjust) ?? 0);
	const damage = readDamage(v.damage);
	if (magic) for (const o of damage) for (const p of o.parts) if (p.mod) p.bonus = (p.bonus ?? 0) + magic || undefined;
	const mastery = readChecksList(v.mastery);
	return clean({
		kind: pick(v.kind, ATTACK_KINDS) ?? "melee",
		spell: bool(v.spell) || undefined,
		ability: pick(v.ability, ABILITIES),
		...readAttackProficiency(v.proficient),
		adjust: extra || undefined,
		mastery: mastery.length ? mastery : undefined,
		mastery_ready: (mastery.length > 0 && bool(v.mastery_ready)) || undefined,
		weapon_table: typeof v.weapon_table === "boolean" ? v.weapon_table : undefined,
		properties: Array.isArray(v.properties) ? readChecksList(v.properties) : undefined,
		to_hit: int(v.to_hit),
		to_hit_alt: readAltBonus(v.to_hit_alt),
		range: /^\d+(\/\d+)?(, \d+(\/\d+)?)?$/.test(range) ? range : undefined,
		targets: readTargets(v.targets),
		damage,
		and: opt(v.and),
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
		const e: StatEntry = { name: str(x.name), text: typeof x.text === "string" ? x.text : str(x.text), loose: kind ? false : bool(x.loose), list, recovery: [], used: 0, index };
		const k = kind ?? pick(x.kind, ENTRY_SECTIONS);
		if (k) e.kind = k;
		const fold = pick(x.collapsible, FOLD_CHOICES);
		if (fold) e.collapsible = fold;
		const origin = readOrigin(x.origin);
		if (origin) e.origin = origin;
		const counters = readCounters(x.counters);
		if (counters.length) e.counters = counters;
		const highlights = readHighlights(x.highlights);
		if (highlights.length) e.highlights = highlights;
		const options = readOptions(x.options);
		if (options) e.options = options;
		const attack = readAttackRoll(x.attack);
		const saveRoll = attack ? undefined : readSaveRoll(x.save);
		if (attack) e.attack = attack;
		else if (saveRoll) e.save = saveRoll;
		// Una introducción (paso 11c.3h) se lee aunque no tenga texto: puede tener solo sus usos.
		if (x.intro === true && k && !e.loose) e.intro = true;
		if (!e.intro && !e.name && !e.text && !attack && !saveRoll && !counters.length && !highlights.length && !options) continue;
		out.push({ ...e, ...readUses(x) });
	}
	return out;
}

/**
 * Los conjuros de un nivel (1.10, paso 9): textos (disponibles) u objetos `{ spell, prepared, always }`. Los que no tienen
 * conjuro no se leen.
 */
function readLevelSpells(v: unknown): { spell: string; mark: SpellMark }[] {
	const items: unknown[] = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
	const out: { spell: string; mark: SpellMark }[] = [];
	for (const [index, x] of items.entries()) {
		const spell = isObj(x) ? str(x.spell) : str(x);
		if (!spell) continue;
		const always = isObj(x) && bool(x.always);
		out.push({ spell, mark: { prepared: isObj(x) && !always && bool(x.prepared), always, index } });
	}
	return out;
}

function readSpellcasting(v: unknown): SpellcastingBlock[] {
	if (!Array.isArray(v)) return [];
	const out: SpellcastingBlock[] = [];
	for (const [index, x] of v.entries()) {
		// Un bloque vacío (`{}`, el hueco que deja el formulario para que lo gastado no cambie de posición) no se dibuja.
		if (!isObj(x) || !Object.keys(x).length) continue;
		// Con su posición en la nota, antes de quitar lo que no sea un objeto.
		const withIndex = (items: unknown[]) => items.map((item, i) => ({ item, i })).filter((p): p is { item: Raw; i: number } => isObj(p.item));
		const perDay = withIndex(Array.isArray(x.per_day) ? x.per_day : isObj(x.per_day) ? [x.per_day] : []);
		const levels = withIndex(Array.isArray(x.levels) ? x.levels : []);
		const lists: SpellsPerDay[] = perDay
			.map(({ item: p, i }): SpellsPerDay => {
				const { recovery, will } = rowRecovery(p, "list");
				const uses = num(p.uses);
				const list_: SpellsPerDay = { each: bool(p.each), spells: list(p.spells), recovery, used: 0, usedEach: {}, index: i };
				const shown = pick(p.uses_display, USES_DISPLAYS);
				if (shown) list_.uses_display = shown;
				if (will) return { ...list_, will: true };
				// Sin usos, uno (como antes); con solo recarga de dado, sin usos (una casilla).
				if (uses !== undefined && uses > 0) list_.uses = Math.round(uses);
				else if (!recovery.length || !recovery.every((r) => "dice" in r)) list_.uses = 1;
				return list_;
			})
			.filter((p) => p.spells.length);
		// La lista fija «A voluntad» de antes del paso 7a: la primera, como en los libros (sin posición en la nota).
		const atWill = list(x.at_will);
		if (atWill.length) lists.unshift({ will: true, recovery: [], each: false, spells: atWill, used: 0, usedEach: {}, index: -1 });
		const dc = int(x.dc);
		const attack = int(x.attack);
		const cantripsMax = int(x.cantrips_max);
		const preparedMax = int(x.prepared_max);
		out.push(
			clean({
				index,
				cantrips_max: cantripsMax !== undefined && cantripsMax > 0 ? cantripsMax : undefined,
				prepared_max: preparedMax !== undefined && preparedMax > 0 ? preparedMax : undefined,
				name: str(x.name),
				ability: pick(x.ability, ABILITIES),
				collapsible: pick(x.collapsible, FOLD_CHOICES),
				text: typeof x.text === "string" ? x.text : "",
				dc: dc !== undefined && dc > 0 ? dc : undefined,
				attack,
				per_day: lists,
				levels: levels
					.map(({ item: l, i }) => {
						const level = Math.max(0, Math.round(num(l.level) ?? 0));
						// Los trucos no tienen espacios, recuperación ni «Mostrar como» (paso 11c.7e; maqueta del 11c.7, §8): lo
						// escrito se conserva en la nota, sin leerse.
						const slots = level ? num(l.slots) : undefined;
						const items = readLevelSpells(l.spells);
						return clean({
							level,
							slots: slots !== undefined ? Math.round(slots) : undefined,
							recovery: level ? rowRecovery(l, "level").recovery : [],
							uses_display: level ? pick(l.uses_display, USES_DISPLAYS) : undefined,
							spells: items.map((x) => x.spell),
							marks: items.map((x) => x.mark),
							used: 0,
							index: i,
						});
					})
					// Un nivel con espacios y sin conjuros también (1.10, paso 1): sus casillas se ven aunque aún no haya conjuros.
					.filter((l) => l.spells.length || (l.slots !== undefined && l.slots > 0))
					.sort((a, b) => a.level - b.level),
				footer: typeof x.footer === "string" ? x.footer : "",
				origin: readOrigin(x.origin),
				...readUses(x, "block"),
				used: 0,
			}),
		);
	}
	return out;
}

/** Una lista de características («dex», «con»), en minúsculas y sin las que no lo son. */
const abilityList = (v: unknown): Ability[] => lower(list(v)).filter((a): a is Ability => (ABILITIES as readonly string[]).includes(a));

/** Una lista con valores conocidos (en minúsculas, su id) o texto propio (tal cual). */
const knownOrText = (v: unknown, ids: readonly string[]): string[] => list(v).map((x) => (ids.includes(x.toLowerCase()) ? x.toLowerCase() : x));

/** Las herramientas (paso 7a): las que tienen nombre. */
function readTools(v: unknown): Tool[] {
	if (!Array.isArray(v)) return [];
	return v.flatMap((x): Tool[] => {
		if (!isObj(x) || !str(x.name)) return [];
		return [clean({ name: str(x.name), ability: pick(x.ability, ABILITIES), proficiency: pick(x.proficiency, ["none", "proficient", "expertise"] as const) ?? "none", value: numOrText(x.value) })];
	});
}

/** Quita el prefijo y el sufijo de los statblocks del nombre de la nota («ST-Goblin» → «Goblin»). */
export function nameFromNote(basename: string, prefix: string | string[], suffix: string): string {
	let n = basename;
	// Con varios (el de los statblocks y el de los PJ, 1.10), el primero que tenga.
	const p = (Array.isArray(prefix) ? prefix : [prefix]).find((x) => x && n.startsWith(x));
	if (p) n = n.slice(p.length);
	if (suffix && n.endsWith(suffix)) n = n.slice(0, n.length - suffix.length);
	return n.trim() || basename;
}

/** Las entradas de un tipo, en orden (con las que estén fuera de su sección). */
export function entriesOf(sb: Pick<Statblock, "entries">, kind: EntrySection): StatEntry[] {
	return sb.entries.filter((e) => e.kind === kind);
}

/** Las clases de un PJ (`classes`): las que tienen nombre; el nivel, entero y al menos 1; el dado, uno de las reglas. */
/**
 * El equipo (1.10, paso 3): cada objeto es un texto o `{ item, attuned }` (sintonizado, como los conjuros `{ spell, prepared }`).
 * Sin texto, se ignora. 1.10, paso 11c.7d (maqueta del 11c.7, §7): un enlace con cantidad se guarda `{ item: "[[Poción]]",
 * count: 3 }`, porque Obsidian solo actualiza al renombrar la nota el enlace que ocupa todo el valor; aquí vuelve a ser
 * «[[Poción]] (3)», como lo demás con cantidad («Jabalina (6)»).
 */
export function readGear(v: unknown): { item: string; attuned: boolean }[] {
	const items = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
	return items.flatMap((x) => {
		const item = isObj(x) ? str(x.item) : str(x);
		const count = isObj(x) ? int(x.count) : undefined;
		return item ? [{ item: count !== undefined ? `${item} (${count})` : item, attuned: isObj(x) && bool(x.attuned) }] : [];
	});
}

/** Lo escrito en el equipo, como se guarda (paso 11c.7d): un enlace con cantidad, «[[Poción]] (3)», pasa a `{ item, count }`. */
export function gearValue(text: string): string | { item: string; count: number } {
	const m = /^(\[\[[^\]]+\]\])\s*\(\s*(\d+)\s*\)$/.exec(text.trim());
	return m ? { item: m[1], count: Number(m[2]) } : text;
}

function readClasses(v: unknown): PcClass[] {
	if (!Array.isArray(v)) return [];
	return v.flatMap((x, index): PcClass[] => {
		if (!isObj(x) || !str(x.class)) return [];
		const level = num(x.level);
		const die = num(x.hit_die);
		return [
			clean({
				index,
				class: str(x.class),
				level: level !== undefined && level >= 1 ? Math.round(level) : undefined,
				subclass: str(x.subclass),
				hit_die: die !== undefined && (HIT_DICE as readonly number[]).includes(die) ? die : undefined,
			}),
		];
	});
}

/** El nivel de un PJ: el escrito en `cr` (un número; si es texto, ese texto) o la suma de sus clases. Sin nada, undefined. */
export function pcLevel(sb: Pick<Statblock, "cr" | "classes">): NumOrText | undefined {
	if (sb.cr) return num(sb.cr) ?? sb.cr;
	const levels = sb.classes.map((c) => c.level ?? 0);
	const sum = levels.reduce((a, b) => a + b, 0);
	return sum > 0 ? sum : undefined;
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
	const spellcasting = readSpellcasting(fm.spellcasting);
	// Sin «Guarida», lo escrito para la guarida se conserva en la nota, pero no cuenta (1.10, paso 11c.3a; regla S6).
	const lair = bool(fm.lair) && !bool(fm.pc);
	if (!lair) for (const e of entries) for (const x of [e, ...(e.counters ?? []), ...(e.options?.items ?? [])]) delete x.uses_lair;
	if (!lair) for (const b of spellcasting) delete b.uses_lair;
	return {
		system: str(fm.statblock),
		name: str(fm.name) || fallbackName,
		pc: bool(fm.pc),
		classes: readClasses(fm.classes),
		species: str(fm.species),
		background: str(fm.background),
		size: sizes(fm.size),
		type: list(fm.type),
		subtype: list(fm.subtype),
		swarm_creature_size: sizes(fm.swarm_creature_size),
		alignment: str(fm.alignment),

		ac: numOrText(fm.ac),
		ac_note: str(fm.ac_note),
		ac_unarmored: pick(fm.ac_unarmored, ABILITIES),
		ac_unarmored_no_shield: bool(fm.ac_unarmored_no_shield),
		initiative_proficiency: prof(fm.initiative_proficiency) ?? "none",
		initiative: numOrText(fm.initiative),
		initiative_bonus: parseBonus(fm.initiative_bonus),
		initiative_advantage: pick(fm.initiative_advantage, ADVANTAGES),
		hp: numOrText(fm.hp),
		hp_formula: str(fm.hp_formula),
		speed: record(fm.speed, SPEEDS, numOrText),
		speed_other: list(fm.speed_other),
		hover: bool(fm.hover) || (isObj(fm.speed) && bool(fm.speed.hover)),
		cr: str(fm.cr),
		xp: numOrText(fm.xp),
		pb: numOrText(fm.pb),
		lair,
		xp_lair: lair ? numOrText(fm.xp_lair) : undefined,

		scores: Object.fromEntries(ABILITIES.map((a) => [a, num(fm[a])]).filter(([, v]) => v !== undefined)) as Partial<Record<Ability, number>>,
		save_proficiencies: abilityList(fm.save_proficiencies),
		save_expertise: abilityList(fm.save_expertise),
		saves: record(fm.saves, ABILITIES, numOrText),
		saves_bonus: parseBonus(fm.saves_bonus),
		save_bonus: record(fm.save_bonus, ABILITIES, (x) => parseBonus(x)),
		save_advantage: record(fm.save_advantage, ABILITIES, (x) => pick(x, ADVANTAGES)),
		concentration: numOrText(fm.concentration),
		concentration_bonus: parseBonus(fm.concentration_bonus),
		concentration_advantage: pick(fm.concentration_advantage, ADVANTAGES),
		concentration_shown: typeof fm.concentration_shown === "boolean" ? fm.concentration_shown : undefined,

		skill_proficiencies: record(fm.skill_proficiencies, skillKeys, prof) as Record<string, Proficiency>,
		skills: record(fm.skills, skillKeys, numOrText) as Record<string, NumOrText>,
		skills_bonus: parseBonus(fm.skills_bonus),
		skill_bonus: record(fm.skill_bonus, skillKeys, (x) => parseBonus(x)) as Record<string, Bonus>,
		skill_advantage: record(fm.skill_advantage, skillKeys, (x) => pick(x, ADVANTAGES)) as Record<string, Advantage>,
		vulnerabilities: list(fm.vulnerabilities),
		resistances: list(fm.resistances),
		immunities: list(fm.immunities),
		condition_immunities: list(fm.condition_immunities),
		gear: readGear(fm.gear).map((g) => g.item),
		attuned: readGear(fm.gear).flatMap((g) => (g.attuned ? [g.item] : [])),
		senses: record(fm.senses, SENSES, numOrText),
		senses_other: list(fm.senses_other),
		passive_perception: numOrText(fm.passive_perception),
		languages: list(fm.languages),
		armor_proficiencies: knownOrText(fm.armor_proficiencies, ARMOR_TRAINING),
		weapon_proficiencies: knownOrText(fm.weapon_proficiencies, [...WEAPON_TRAINING, ...WEAPON_IDS]),
		tools: readTools(fm.tools),

		entries,
		spellcasting,
		pc_used: { hitDice: {}, inspiration: 0, successes: 0, failures: 0 },
		short_name: str(fm.short_name),
		named: bool(fm.named),
		source: str(fm.source),
		page: numOrText(fm.page),
		habitat: list(fm.habitat),
		treasure: list(fm.treasure),
		columns: readColumns(num(fm.columns)),
		layout: str(fm.layout),
	};
}
