import { contentLanguage, TC, TranslationKey, translationsOf } from "../i18n";
import en from "../i18n/locales/en.json";
import { allConditions, ConditionCatalog, conditionById } from "../initiative/conditions";
import { Adv, derive, Derived, ownBonus, signed, signedValue } from "./compute";
import { altBonus, attackBonus, attackDistance, attackMarkdown, mod as abilityModOf, orList, partDice, PhraseContext, saveDc, saveMarkdown, singleTarget, targetsText } from "./attacks";
import { damageClass, damageOfType, DamagePiece, typePieces } from "./damageColors";
import { joinList } from "./joinList";
import { UseRef } from "./uses";
import type { MarkRef } from "./prepare";
import type { SpellDamagePart } from "../spells/data";
import { Recovery, RecoveryRest } from "./recovery";
import { AnyFieldId, Block, CellShape, EntryBlock, entryBlocks, FeetStyle, FieldId, innerBlocks, PropertyBlock, propertyBlock, propertyBlocks, showsCurrentHp, RangeLook, SectionId, DEFAULT_MAX_TYPES, DISTANCE_UNITS, DistanceUnit, MaxTypes, Units, unitsOf, sectionBlock, sectionBlocks, StatblockTemplate, TypeLineParts, WeaponNote, WeaponTableBlock } from "./template";
import type { TemplateAppearance } from "./appearance";
import { fillNameTags } from "./nameTags";
import { ammoName, Weapon, WEAPON_IDS } from "./weapons";
import { allMasteries, allProperties, EquipmentCatalog, equipmentOf, gearArmorClass, markedWeapon, weaponPropertyDetail, weaponProficiencyMark, weaponsWithAttack } from "./equipment";
import {
	ABILITIES,
	Ability,
	AttackRoll,
	SKILLS,
	CREATURE_TYPES,
	DAMAGE_TYPES,
	DamageType,
	damageTypesOf,
	defensePhrase,
	TOOLS,
	ARMOR_TRAINING,
	FoldChoice,
	FoldMode,
	WEAPON_TRAINING,
	HABITATS,
	TREASURES,
	EntryOrigin,
	ORIGIN_TYPES,
	EntrySection,
	NumOrText,
	PcClass,
	Proficiency,
	SENSES,
	SPEEDS,
	SpellcastingBlock,
	SpellLevel,
	SpellsPerDay,
	StatEntry,
	concentrationShown,
	EntryOptions,
	OptionsDataRow,
	UsesDisplay,
	Statblock,
} from "./data";

/**
 * Maqueta de un statblock (1.4): qué se muestra, con qué texto y en qué orden, sin DOM (`render.ts` lo
 * dibuja). Sigue la disposición de los statblocks oficiales de 2024, con estos cambios del desarrollador
 * (2026-11-23): el BC va debajo de la iniciativa (no junto al VD y los PX), y las características van en
 * una tabla a todo el ancho (puntuación, Mod y Salv.). Todo lo que se ve sale en el idioma de la interfaz.
 * Hasta el 2026-11-23 se generaba un callout `[!statblocks]` de ITS Theme.
 *
 * Regla de los campos vacíos: lo que no tiene valor no se dibuja, ni su etiqueta ni su puntuación
 * (nunca «Dragón (), Legal bueno»). La única excepción son los idiomas: «Idiomas —».
 */

interface StatblockOptions {
	/** Qué se muestra, dónde y con qué opciones, y los metros (`template.ts`). */
	template: StatblockTemplate;
	/**
	 * Para dar el nombre traducido de las inmunidades a condiciones del SRD y, desde la 1.7 (paso 4), las armas y armaduras
	 * (la CA y su nota desde el equipo, las competencias con armas como enlaces). Lo que falte del catálogo de armas, vacío.
	 */
	catalog: ConditionCatalog & Partial<EquipmentCatalog> & { attunementLimit?: number };
	/**
	 * La «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4): los datos de la fila de un conjuro, desde su nota (por el nombre y
	 * el libro de su enlace; `spellRowFor` de `spells/layout.ts`). Sin él, o sin nota, la fila sale con el nombre y «—». Con
	 * `level`, el nivel del personaje: lo que sube con él, subido (paso 11c.3i4).
	 */
	spellRow?: (name: string, source: string | undefined, template: StatblockTemplate, level?: number) => SpellRowData | undefined;
	/** Los PG de su combatiente del tracker (1.10, paso 12a), para «Actuales y temporales»; sin él, huecos. */
	hpNow?: HpNow;
}

/** Los PG de un combatiente; null, sin escribir. */
export interface HpNow {
	current: number | null;
	temp: number | null;
	max: number | null;
}
/** Lo que se escribe a mano en la hoja impresa. */
const HP_BLANK = "____";

/** Textos de contenido: en el idioma del contenido (ajuste «Traducir el contenido»). */
const tk = (key: string, vars?: Record<string, string | number | null | undefined>) => TC(key as TranslationKey, vars);
/** Números del contenido: separador decimal del idioma del contenido y **sin separador de miles** («5900», «75000»; pedido del desarrollador). */
export const fmt = (n: number) => n.toLocaleString(contentLanguage(), { maximumFractionDigits: 2, useGrouping: false });
/** Valor a mano o calculado: un número con el formato del idioma, o el texto tal cual. */
const val = (v: NumOrText) => (typeof v === "number" ? fmt(v) : v);
/** Con mayúscula la primera letra, según el idioma del contenido. */
export const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(contentLanguage()) + s.slice(1);
const known = (list: readonly string[], id: string) => list.includes(id.toLowerCase());

/** «A, B o C» al estilo del idioma. */
export function listOr(items: string[]): string {
	return joinList(items, contentLanguage(), "disjunction");
}
/** «A, B y C» al estilo del idioma. */
export function listAnd(items: string[]): string {
	return joinList(items, contentLanguage(), "conjunction");
}

/** ¿Es una marca de enlace? (las demás son de los bestiarios: su texto va en la tercera parte). */
const isLinkTag = (tag: string) => /^(condition|creature|spell|weapon|armor|mastery|property)$/i.test(tag);

/**
 * Las marcas que queden en un texto: solo su texto (para nombres y conjuros de las listas). En las de enlace
 * el texto es la segunda parte (nombre|texto|libro); en las demás, que solo pueden venir de pegar texto de
 * un bestiario, la tercera (nombre|libro|texto).
 */
export function plainTags(text: string): string {
	return text.replace(/\{@(\w+)\s+([^{}]*)\}/g, (_all, tag: string, inner: string) => {
		const parts = inner.split("|");
		return ((isLinkTag(tag) ? parts[1] : parts[2]) || parts[0]).trim();
	});
}

/**
 * El equipo que se ve (1.10, paso 11c.7d; maqueta del 11c.7, §7): con «Objetos sintonizados» apagado en la propiedad, sin
 * los sintonizados (cada uno, una vez: dos pociones iguales, una sintonizada, dejan la otra). Con «Armas con su ataque»
 * apagado (paso 11c.8a), sin las armas que ya tienen su ataque.
 */
export function gearShown(sb: Pick<Statblock, "gear" | "attuned" | "entries">, b: PropertyBlock | undefined, equipment: EquipmentCatalog): string[] {
	const attacked = b?.attacked === false ? weaponsWithAttack(sb.entries, equipment) : null;
	const gear = attacked ? sb.gear.filter((g) => { const w = markedWeapon(g, equipment); return !w || !attacked.has(w.key); }) : sb.gear;
	if (b?.attuned !== false) return gear;
	const left = [...sb.attuned];
	return gear.filter((g) => {
		const i = left.indexOf(g);
		if (i < 0) return true;
		left.splice(i, 1);
		return false;
	});
}

/** Los enlaces de Obsidian como se leen (paso 11c.7d): «[[Objetos/Poción|Mi poción]]» → «Mi poción»; sin alias, el nombre de la nota. */
export function plainLinks(text: string): string {
	return text.replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_all, target: string, alias?: string) => (alias ?? target.split("#")[0].split("/").pop() ?? target).trim());
}

/**
 * Como `plainTags`, pero **conserva las marcas de enlace** (`{@condition}`, `{@creature}`, `{@spell}`, `{@weapon}`, `{@armor}`): el
 * dibujo las convierte en enlaces (paso 6). Para los textos de rasgos, acciones,
 * introducciones y líneas.
 */
export function keepLinks(text: string): string {
	return text.replace(/\{@(\w+)\s+([^{}]*)\}/g, (all, tag: string, inner: string) => {
		if (isLinkTag(tag)) return all;
		const parts = inner.split("|");
		return (parts[2] || parts[0]).trim();
	});
}

/**
 * Frases conocidas en inglés → clave de su traducción. Las notas de la CA y los sentidos de texto se
 * guardan como se escribieron o importaron (en inglés) y se traducen al dibujarlos si son una de estas.
 */
const ARMOR: Record<string, string> = {
	"natural armor": "natural_armor",
	"padded armor": "padded",
	padded: "padded",
	"leather armor": "leather",
	leather: "leather",
	"studded leather armor": "studded_leather",
	"studded leather": "studded_leather",
	"hide armor": "hide",
	hide: "hide",
	"chain shirt": "chain_shirt",
	"scale mail": "scale_mail",
	breastplate: "breastplate",
	"half plate armor": "half_plate",
	"half plate": "half_plate",
	"ring mail": "ring_mail",
	"chain mail": "chain_mail",
	"splint armor": "splint",
	splint: "splint",
	"plate armor": "plate",
	plate: "plate",
	shield: "shield",
	"armor scraps": "armor_scraps",
	"patchwork armor": "patchwork",
};
const SENSE_TEXT: Record<string, string> = {
	echolocation: "echolocation",
	"blind beyond this radius": "blind_beyond",
};

/**
 * Traduce cada parte de un texto separado por comas que sea una frase conocida («plate armor, shield»
 * → «armadura de placas, escudo»); lo demás, tal cual. Sin distinguir mayúsculas.
 */
function knownPhrases(text: string, dict: Record<string, string>, prefix: string): string {
	return keepLinks(text)
		.split(",")
		.map((part) => {
			const id = dict[part.trim().toLowerCase()];
			return id ? `${part.match(/^\s*/)?.[0] ?? ""}${tk(`${prefix}.${id}`)}` : part;
		})
		.join(",");
}

// ---------------------------------------------------------------- cabecera

/** Género gramatical del tipo («m» o «f»; los desconocidos, «m»). Con varios, «m» si alguno lo es. */
function typeGender(types: string[]): "m" | "f" {
	const known_ = types.filter((t) => known(CREATURE_TYPES, t));
	if (!known_.length) return "m";
	return known_.every((t) => tk(`statblock.type.${t}.gender`) === "f") ? "f" : "m";
}

function sizeName(size: string, gender: "m" | "f", plural = false): string {
	const suffix = (plural ? ".pl" : "") + (gender === "f" ? (plural ? "f" : ".f") : "");
	return tk(`statblock.size.${size}${suffix}`);
}

function typeName(type: string, plural = false): string {
	return known(CREATURE_TYPES, type) ? tk(`statblock.type.${type.toLowerCase()}${plural ? ".pl" : ""}`) : type;
}

const ALIGNMENTS = [
	"lawful_good",
	"neutral_good",
	"chaotic_good",
	"lawful_neutral",
	"neutral",
	"chaotic_neutral",
	"lawful_evil",
	"neutral_evil",
	"chaotic_evil",
	"unaligned",
	"any",
	"any_chaotic",
	"any_lawful",
	"any_good",
	"any_evil",
	"any_neutral",
	"any_non_good",
	"any_non_evil",
	"any_non_lawful",
	"any_non_chaotic",
	"any_non_lawful_and_non_good",
	"any_non_lawful_and_non_evil",
	"any_non_chaotic_and_non_good",
	"any_non_chaotic_and_non_evil",
];

/** El id de un alineamiento conocido (escrito en inglés), o undefined. */
function alignmentId(alignment: string): string | undefined {
	let id = alignment.trim().toLowerCase().replace(/\s+alignment$/, "").replace(/[\s-]+/g, "_");
	if (id === "true_neutral") id = "neutral";
	return ALIGNMENTS.includes(id) ? id : undefined;
}

/**
 * Alineamiento traducido si es una de las frases conocidas (en inglés) o, desde el paso 7a de la 1.6, varias unidas
 * por «or» («Neutral Good or Chaotic Good» → «Neutral Bueno o Caótico Bueno»); si no, tal cual.
 */
export function alignmentName(alignment: string, gender: "m" | "f"): string {
	const name = (id: string) => tk(`statblock.alignment.${id}${gender === "f" ? ".f" : ""}`);
	const id = alignmentId(alignment);
	if (id) return name(id);
	const ids = alignment.split(/\s+or\s+/i).map(alignmentId);
	return ids.length > 1 && ids.every((x) => x !== undefined) ? listOr(ids.map(name)) : alignment;
}

/** Los dos selectores del alineamiento (1.6, paso 7a): eje legal y eje moral. */
export const ALIGNMENT_LAW = ["lawful", "neutral", "chaotic", "any", "non_lawful", "non_chaotic", "unaligned"] as const;
export const ALIGNMENT_MORAL = ["good", "neutral", "evil", "any", "non_good", "non_evil"] as const;
export type AlignmentLaw = (typeof ALIGNMENT_LAW)[number];
export type AlignmentMoral = (typeof ALIGNMENT_MORAL)[number];

const LAW_OPTIONS: Record<Exclude<AlignmentLaw, "unaligned">, string[]> = {
	lawful: ["lawful"],
	neutral: ["neutral"],
	chaotic: ["chaotic"],
	any: ["lawful", "neutral", "chaotic"],
	non_lawful: ["neutral", "chaotic"],
	non_chaotic: ["lawful", "neutral"],
};
const MORAL_OPTIONS: Record<AlignmentMoral, string[]> = {
	good: ["good"],
	neutral: ["neutral"],
	evil: ["evil"],
	any: ["good", "neutral", "evil"],
	non_good: ["neutral", "evil"],
	non_evil: ["good", "neutral"],
};
/** «Legal» + «Bueno» → «lawful_good»; «Neutral» + «Neutral» → «neutral». */
const concreteAlignment = (law: string, moral: string) => (law === "neutral" && moral === "neutral" ? "neutral" : `${law}_${moral}`);
const englishAlignment = (id: string) => (en as Record<string, string>)[`statblock.alignment.${id}`];

/**
 * El alineamiento de los dos selectores del formulario, para guardarlo (en inglés; maqueta final del formulario):
 * - los dos concretos, su nombre («Lawful Good»);
 * - si uno es «Cualquiera», la frase de los libros («Any Non-Good Alignment»);
 * - si uno es «No …» y quedan dos opciones, las dos («Neutral Good or Chaotic Good»);
 * - con más, la frase compuesta («Any Non-Lawful and Non-Good Alignment»).
 * «Sin alineamiento», «Unaligned». Sin el primero o sin el segundo, vacío.
 */
export function composeAlignment(law: AlignmentLaw | undefined, moral: AlignmentMoral | undefined): string {
	if (law === "unaligned") return englishAlignment("unaligned");
	if (!law || !moral) return "";
	if (law === "any" && moral === "any") return englishAlignment("any");
	if (law === "any") return englishAlignment(`any_${moral}`);
	if (moral === "any") return englishAlignment(law === "neutral" ? "any_neutral" : `any_${law}`);
	const options = LAW_OPTIONS[law].flatMap((l) => MORAL_OPTIONS[moral].map((m) => concreteAlignment(l, m)));
	if (options.length <= 2) return options.map(englishAlignment).join(" or ");
	return englishAlignment(`any_${law}_and_${moral}`);
}

/** Lo contrario de `composeAlignment`: los dos selectores de un alineamiento guardado, o null si no es uno de esos. */
export function parseAlignment(alignment: string): { law: AlignmentLaw; moral?: AlignmentMoral } | null {
	if (!alignment.trim()) return null;
	// Por su id, para que valgan sus variantes («True Neutral», «Lawful-Good», «Any Non-Good»; 1.12, punto 48).
	const ids = (text: string) => text.trim().split(/\s+or\s+/i).map((x) => alignmentId(x) ?? x.toLowerCase()).join("|");
	const wanted = ids(alignment);
	for (const law of ALIGNMENT_LAW) {
		if (law === "unaligned") {
			if (wanted === "unaligned") return { law };
			continue;
		}
		for (const moral of ALIGNMENT_MORAL) if (ids(composeAlignment(law, moral)) === wanted) return { law, moral };
	}
	return null;
}

/**
 * Lo escrito en el campo de alineamiento, para guardarlo: si es una frase conocida (traducida, en
 * masculino o femenino, o en inglés), la frase en inglés; si no, el texto tal cual.
 */
export function alignmentFromInput(text: string): string {
	const t = text.trim();
	const low = t.toLowerCase();
	for (const id of ALIGNMENTS) {
		const english = englishAlignment(id);
		const forms = [tk(`statblock.alignment.${id}`), tk(`statblock.alignment.${id}.f`), english];
		if (forms.some((f) => f.toLowerCase() === low)) return english;
	}
	return t;
}

/** El id de una herramienta del Manual del Jugador (`TOOLS`) por su nombre en inglés o traducido, o undefined (1.6, paso 7). */
export function toolId(name: string): string | undefined {
	const low = name.trim().toLowerCase();
	return Object.keys(TOOLS).find((id) => [tk(`statblock.tool.${id}`), (en as Record<string, string>)[`statblock.tool.${id}`]].some((n) => n.toLowerCase() === low));
}
/** El nombre de una herramienta, traducido si es del Manual del Jugador; si no, tal cual. */
export function toolName(name: string): string {
	const id = toolId(name);
	return id ? tk(`statblock.tool.${id}`) : name;
}
/** Lo escrito en el nombre de una herramienta, para guardarlo: las del Manual del Jugador, en inglés; las demás, tal cual. */
export function toolFromInput(text: string): string {
	const id = toolId(text);
	return id ? (en as Record<string, string>)[`statblock.tool.${id}`] : text.trim();
}

/** «Enjambre de Bestias Diminutas»: el tipo de un enjambre, sin su tamaño. */
function swarmType(sb: Statblock): string {
	const gender = typeGender(sb.type);
	return tk("statblock.swarmType", { creatureSize: listOr(sb.swarm_creature_size.map((s) => sizeName(s, gender, true))), types: listOr(sb.type.map((t) => typeName(t, true))) }).trim();
}

/**
 * El tipo sin el tamaño: «Bestia»; en un enjambre, «Enjambre de Bestias Diminutas». Con `subtype`, con su subtipo:
 * «Bestia (Dinosaurio)».
 */
function typeValue(sb: Statblock, subtype = true): string {
	const type = sb.swarm_creature_size.length && sb.type.length ? swarmType(sb) : listOr(sb.type.map((t) => typeName(t)));
	return subtype && sb.subtype.length ? `${type}${type ? " " : ""}(${sb.subtype.join(", ")})` : type;
}

/** Un hábitat o un tesoro con su nombre (`sbForm.habitatName.…`, `sbForm.treasureName.…`), o tal cual si no se conoce. */
const listName = (prefix: string, ids: readonly string[]) => (x: string) => (ids.includes(x.toLowerCase()) ? tk(`${prefix}.${x.toLowerCase()}`) : x);

/** «Gargantuan Dragon (Metallic), Lawful Good» / «Dragón Gargantuesco (Metallic), Legal Bueno». */
export function headerLine(sb: Statblock, parts: TypeLineParts = {}): string {
	const gender = typeGender(sb.type);
	const show = { size: parts.withSize !== false, type: parts.withType !== false, subtype: parts.withSubtype !== false, alignment: parts.withAlignment !== false };
	// La especie de un PJ (1.10, paso 4): solo si tiene una.
	const species = sb.pc && sb.species ? parts.species : undefined;
	let line: string;
	if (sb.swarm_creature_size.length && sb.type.length && !show.type) line = show.size ? listOr(sb.size.map((s) => sizeName(s, "m"))) : "";
	else if (sb.swarm_creature_size.length && sb.type.length && !show.size) line = swarmType(sb);
	else if (sb.swarm_creature_size.length && sb.type.length) {
		line = tk("statblock.swarm", {
			size: listOr(sb.size.map((s) => sizeName(s, "m"))),
			creatureSize: listOr(sb.swarm_creature_size.map((s) => sizeName(s, gender, true))),
			types: listOr(sb.type.map((t) => typeName(t, true))),
		}).trim();
	} else if (species === "instead") {
		// La especie en lugar del tipo (1.10, paso 4), con el tamaño entre paréntesis, en masculino (como categoría).
		const size = show.size ? listOr(sb.size.map((s) => sizeName(s, "m"))) : "";
		line = size ? `${sb.species} (${size})` : sb.species;
	} else {
		const size = show.size ? listOr(sb.size.map((s) => sizeName(s, gender))) : "";
		const type = show.type ? listOr(sb.type.map((t) => typeName(t))) : "";
		line = size && type ? tk("statblock.sizeType", { size, type }) : size || type;
	}
	// El subtipo y, con `species: "with"`, la especie, en el mismo paréntesis.
	const inner = [...(show.subtype && species !== "instead" ? sb.subtype : []), ...(species === "with" ? [sb.species] : [])];
	if (inner.length) line += `${line ? " " : ""}(${inner.join(", ")})`;
	// Las clases y el trasfondo de un PJ, antes del alineamiento.
	const extra = [...(sb.pc && parts.classes ? sb.classes.map((c) => classText(c, parts.classes === "level")) : []), ...(sb.pc && parts.withBackground && sb.background ? [sb.background] : [])];
	if (extra.length) line += `${line ? ", " : ""}${extra.join(", ")}`;
	if (sb.alignment && show.alignment) line += line ? `${sb.type.length > 1 ? ";" : ","} ${alignmentName(sb.alignment, gender)}` : alignmentName(sb.alignment, gender);
	return line;
}

// ---------------------------------------------------------------- defensa y características

/**
 * Una distancia escrita como texto («30 ft., or 40 ft. (wolf form only)», «60 ft. (blind beyond this radius)»,
 * como las deja el importador): cada «N ft.» pasa a la distancia del idioma (y a metros, si toca), el «or» entre
 * distancias se traduce y las frases conocidas entre paréntesis, también. Lo demás, tal cual.
 */
function distanceText(text: string, u: Units): string {
	return distancesIn(text, u)
		.replace(/\bor\b(?=\s+\d)/g, tk("statblock.distanceOr"))
		.replace(/\(([^()]*)\)/g, (_all, inner: string) => `(${knownPhrases(inner, SENSE_TEXT, "statblock.senseText")})`);
}

/**
 * Una distancia en un texto (1.6, paso 7a; regla 8 de la maqueta del formulario): un número seguido de «ft.», «ft»,
 * «feet», «foot», «pies», «pie» o, pegado, «'». Así da igual en qué idioma o estilo se escriba.
 */
const DISTANCE_RE = /(\d+(?:\.\d+)?)(?:\s*(?:feet|foot|pies|pie|ft\.?)(?![\p{L}\d])|'(?![\p{L}\d]))/giu;

/** Solo las distancias de un texto, con las unidades de la plantilla; lo demás, tal cual. */
export function distancesIn(text: string, u: Units): string {
	return text.replace(DISTANCE_RE, (_all, n: string) => distance(Number(n), u));
}

/**
 * Los pies con la unidad de la plantilla (1.6, paso 4; las abreviaturas, pedidas el 2026-11-29): `word`, la palabra
 * del idioma («30 pies», «30 ft.»); `ft`, «30 ft»; `symbol`, «30'».
 */
function feetText(n: string, style: FeetStyle): string {
	return style === "ft" ? `${n} ft` : style === "symbol" ? `${n}'` : tk("statblock.feet", { n });
}

/**
 * Unos pies en las unidades de la plantilla (1.10, paso 11c.3i3e): la principal y, detrás, las demás entre paréntesis,
 * separadas por comas. Los metros, con la conversión de los libros (1,5 m por cada 5 pies); las casillas, de 5 pies (lo
 * que no es múltiplo de 5, con decimales). `write` escribe el número ya convertido en cada unidad.
 */
function inUnits(u: Units, write: (unit: DistanceUnit, convert: (feet: number) => number) => string): string {
	const list = [u.main, ...DISTANCE_UNITS.filter((x) => x !== u.main && u.also.includes(x))];
	const convert = (unit: DistanceUnit) => (feet: number) => (unit === "meters" ? Math.round(feet * 3) / 10 : unit === "squares" ? Math.round((feet / 5) * 100) / 100 : feet);
	const [main, ...rest] = list.map((unit) => write(unit, convert(unit)));
	return rest.length ? `${main} (${rest.join(", ")})` : main;
}

/** Una distancia en una unidad: «30 pies» (con el estilo de los pies), «9 m», «6 casillas». */
function unitText(unit: DistanceUnit, n: string, count: number, u: Units): string {
	if (unit === "meters") return u.meters === "word" ? tk("statblock.metersWord", { count, n }) : tk("statblock.meters", { n });
	if (unit === "squares") return u.squares === "symbol" ? `${n}□` : tk("statblock.squares", { count, n });
	return feetText(n, u.feet);
}

export function distance(v: NumOrText, u: Units): string {
	if (typeof v !== "number") return distanceText(v, u);
	return inUnits(u, (unit, c) => unitText(unit, fmt(c(v)), c(v), u));
}

/** Dos distancias con una sola unidad, como en los libros: «80/320 ft.» (y, con metros, «(24/96 m)»). */
function distancePair(normal: number, long: number, u: Units): string {
	return inUnits(u, (unit, c) => unitText(unit, `${fmt(c(normal))}/${fmt(c(long))}`, c(long), u));
}

/**
 * El tamaño de un área en una frase (`areaSize` de los ataques y de los conjuros; en millas, «5 millas», «5-mile», desde el
 * paso 11c.8d también en las salvaciones de los statblocks): con la palabra, la forma de la frase
 * («15 pies», «15-foot»; «6 m», «6-meter»; «3 casillas», «3-square»); abreviado, como las demás distancias («15'», «15 ft»;
 * pedido del desarrollador el 2026-12-02).
 */
export function areaSizeText(n: number, u: Units, miles = false): string {
	if (miles) return milesText(n, u, "spell.areaMiles");
	return inUnits(u, (unit, c) => {
		const v = c(n);
		if (unit === "meters") return u.meters === "word" ? tk("sbAttack.areaSizeMeters", { count: v, n: fmt(v) }) : tk("statblock.meters", { n: fmt(v) });
		if (unit === "squares") return u.squares === "symbol" ? `${fmt(v)}□` : tk("sbAttack.areaSizeSquares", { count: v, n: fmt(v) });
		return u.feet === "word" ? tk("sbAttack.areaSize", { n: fmt(v) }) : feetText(fmt(v), u.feet);
	});
}

/** Kilómetros de unas millas, con un decimal; con los metros con la palabra, «kilómetros» (paso 11c.3i3e). */
const km = (miles: number, u: Units) => {
	const v = Math.round(miles * 16) / 10;
	return u.meters === "word" ? tk("spell.kmWord", { count: v, n: fmt(v) }) : tk("spell.km", { n: fmt(v) });
};

/**
 * Unas millas (paso 11c.3i3e; aquí desde el 11c.8d, para las áreas de los statblocks): con pies o casillas, en millas; con
 * metros, en kilómetros; la principal y, si la otra también está, entre paréntesis («5 millas (8 km)»).
 */
export function milesText(n: number, u: Units, key: "spell.miles" | "spell.areaMiles"): string {
	const kind = (x: DistanceUnit) => (x === "meters" ? "km" : "mi");
	const main = kind(u.main);
	const other = u.also.some((x) => kind(x) !== main);
	const write = (k: "km" | "mi") => (k === "km" ? km(n, u) : tk(key, { count: n, n: fmt(n) }));
	return other ? `${write(main)} (${write(main === "km" ? "mi" : "km")})` : write(main);
}

/**
 * El rango de un arma («80/320» o «20») con la unidad de la plantilla y, si toca, metros: «80/320 pies (24/96 m)»
 * (1.7, ficha del arma). Si no son números, tal cual.
 */
export function rangeText(range: string, u: Units): string {
	const [n, l] = range.split("/").map((x) => x.trim());
	const normal = Number(n);
	if (!n || !Number.isFinite(normal)) return range;
	const long = l ? Number(l) : NaN;
	// «30/120 ft», «80/abc»: tal cual (revisión de la 1.7; antes se perdía el rango largo).
	if (l && !Number.isFinite(long)) return range;
	return Number.isFinite(long) ? distancePair(normal, long, u) : distance(normal, u);
}

/**
 * «60 ft., Burrow 40 ft., Fly 80 ft. (hover)»: caminando primero y el resto por orden alfabético. Con `walkLabel` (1.6,
 * paso 7a), «Caminar» escrito delante. Detrás, las otras velocidades (`speed_other`), con sus distancias.
 */
export function speedLine(sb: Statblock, u: Units, walkLabel = false): string {
	const collator = new Intl.Collator(contentLanguage());
	const hover = tk("statblock.hover");
	const others = SPEEDS.filter((s) => s !== "walk" && sb.speed[s] !== undefined)
		.map((s) => ({ s, label: tk(`statblock.speed.${s}`) }))
		.sort((a, b) => collator.compare(a.label, b.label))
		.map(({ s, label }) => `${label} ${distance(sb.speed[s] as NumOrText, u)}${s === "fly" && sb.hover ? ` ${hover}` : ""}`);
	const walk = sb.speed.walk !== undefined ? [`${walkLabel ? `${tk("statblock.speed.walk")} ` : ""}${distance(sb.speed.walk, u)}`] : [];
	const parts = [...walk, ...others];
	if (sb.hover && sb.speed.fly === undefined && parts.length) parts[parts.length - 1] += ` ${hover}`;
	return [...parts, ...sb.speed_other.map((x) => distanceText(keepLinks(x), u))].join(", ");
}

/** Un par etiqueta + valor del bloque superior (CA, Iniciativa, PG, BC). */
export interface LabelValue {
	label: string;
	/**
	 * El valor en partes (1.6, paso 4b), en los campos que tienen algo detrás: `main`, lo principal («17», «150», «+3»,
	 * «10»), y `sub`, lo de detrás sin paréntesis («armadura natural», «20d10 + 40», «13», «PX 5900»). Lo usan los
	 * cuadros y la esquina; `value` es el texto entero.
	 */
	parts?: { main: string; sub?: string };
	value: string;
	/** El final de `value` que lleva formato de una línea (1.11, punto 5.15: el efecto breve y el desencadenante). */
	markdown?: string;
	/** Campo del formulario al que lleva un clic en la vista previa («ac», «senses»…). */
	field?: string;
	/**
	 * El valor en trozos de texto y casillas (1.10, paso 4: dados de golpe, inspiración, salvaciones contra la muerte): se
	 * dibuja así en lugar de `value`, que queda para los textos compuestos. `damage` (paso 10a): un trozo con el color de
	 * ese daño (los campos «Daño» y «Curación» de los conjuros).
	 */
	pieces?: (DamagePiece | { boxes: Boxes } | { columns: { label: string; name: string; boxes: Boxes }[] })[];
	/**
	 * En campos (1.10, paso 11c.7d; las clases separadas, maqueta del 11c.7, §9): una fila por clase y, en cada una, sus
	 * celdas alineadas en columnas, con su etiqueta delante si la tienen («Nivel 5»). Una celda vacía no se escribe.
	 */
	grid?: { label?: string; value: string }[][];
	/**
	 * La ventaja o la desventaja del valor (la Iniciativa; 1.10, paso 11c.8c, W7): su letra, «V» o «D», se dibuja delante
	 * del número con la misma pieza que en las tablas (con el nombre entero al pasar el ratón); no va en `value`.
	 */
	adv?: Adv;
	/**
	 * Los PG con «Actuales y temporales» (1.10, paso 12a): el máximo es lo principal del valor; aquí, los otros dos y los nombres.
	 * `short`, en la forma abreviada (paso 12b): el nombre corto de los temporales; sin ellos, `temp` va vacío.
	 */
	hp?: { current: string; temp: string; labels: { current: string; temp: string; max: string }; columns: boolean; short?: { temp: string } };
}

/** Una característica: abreviatura, puntuación, modificador y salvación («—» si falta). */
interface AbilityCell {
	ability: Ability;
	label: string;
	/** El nombre completo («Fuerza»), para la opción «Nombres completos» de la tabla. */
	name: string;
	score: string;
	mod: string;
	save: string;
}

/**
 * Una característica del bloque «Características con habilidades» (1.10, paso 11c.5): lo de la tabla, la competencia en su
 * salvación y sus habilidades (en orden alfabético, con su valor, «—» sin él, y su competencia). La competencia es la de las
 * casillas: un valor escrito a mano ya no cuenta (11c.6); `written`, si lo tiene, para que «Solo con competencia» la
 * siga mostrando (como su línea, que muestra las que tienen competencia o valor).
 */
export interface AbilityBox extends AbilityCell {
	saveProf: Proficiency;
	/** Ventaja o desventaja de la salvación (paso 11c.7c). */
	saveAdv?: Adv;
	skills: { id: string; name: string; value: string; prof: Proficiency; written: boolean; adv?: Adv }[];
	/**
	 * Las filas que el bloque pone si se piden (paso 11c.7c; maqueta del 11c.7, §5 y §6): la concentración, bajo la
	 * salvación de Constitución, y la iniciativa, la última de Destreza.
	 */
	extra?: TableRow & { key: "concentration" | "initiative" };
}

/**
 * Una fila de la tabla de todas las habilidades o de todas las salvaciones: con su competencia (paso 11c.5, sus marcas) y
 * su ventaja o desventaja (paso 11c.7c: la letra delante del número).
 */
export interface TableRow {
	label: string;
	value: string;
	prof: Proficiency;
	adv?: Adv;
}

/**
 * Casillas de usos (paso 4): `total` casillas, las `used` primeras marcadas. Desde `lairFrom`, solo en
 * la guarida («3/día, o 4/día en su guarida»: 4 casillas, la cuarta de guarida). `recharge`: la única
 * casilla de una recarga («gastada»). `ref`: dónde se guarda.
 */
export interface Boxes {
	total: number;
	used: number;
	lairFrom?: number;
	recharge?: boolean;
	/** Un contador en vez de casillas (1.10, paso 7; maqueta 5.3): «[ 3 ] / 5», lo que queda. */
	counter?: boolean;
	/** El contador cuenta lo gastado («Usados [ 2 ] / 5»; opción «Contador» de la plantilla). */
	countUsed?: boolean;
	/** No se gastan, se consiguen (las salvaciones contra la muerte; 1.10, paso 12a): su contador, siempre «[ 1 ] / 3». */
	gained?: string;
	ref: UseRef;
}

/** Una línea de una lista de conjuros: «**1/día cada uno:** *Bola de fuego* ☐, *Volar* ☐». */
export interface SpellLine {
	/** Campo del formulario: «spell:0:perDay:1», «spell:0:level:2». */
	target: string;
	label: string;
	/**
	 * Cada conjuro: su nombre (en cursiva), la nota de detrás (texto normal, con espacios) y sus casillas.
	 * `link`: la marca de conjuro con la que empieza («{@spell Fly}»), para dibujarlo como enlace (1.8, paso 6).
	 * `state` (1.10, paso 9; maqueta 6.3), solo en los niveles de un PJ: preparado (en los trucos, conocido), siempre preparado
	 * (★) o sin preparar (en gris o fuera, según «Listas de conjuros» de la sección).
	 */
	spells: { name: string; link?: string; note?: string; boxes?: Boxes; state?: SpellState; prep?: SpellPrep }[];
	/** Casillas de la lista entera (al día sin «cada uno», o los espacios de un nivel), tras la etiqueta. */
	boxes?: Boxes;
	/** Es un nivel (trucos o nivel N), no una lista al día (1.10, paso 9: «Listas de conjuros» solo cambia los niveles). */
	level?: boolean;
	/** La etiqueta sin el número de espacios, si las casillas ya lo dicen («Nivel 1»; 1.10, paso 5, `noSlotCount`). */
	bareLabel?: string;
	/**
	 * Solo «Nivel 3», si la etiqueta dice algo más (el número o la recuperación): para la tarjeta con los espacios aparte, que
	 * ya los dice arriba (paso 11c.7e, al probarlo: la recuperación salía también en la línea del nivel).
	 */
	plainLabel?: string;
	/** El número del nivel (1.10, paso 9b): encima de su columna con «Espacios en columnas». */
	num?: number;
	/**
	 * La recuperación de los espacios de un nivel, si su etiqueta la dice (no el descanso largo, lo normal): «Descanso corto:
	 * todos los usos». Para la tarjeta con los espacios aparte en contador o en columnas, que no llevan la etiqueta (1.10,
	 * paso 11c.7e, visto al probarlo con Damien).
	 */
	recovery?: string[];
}

/** El alcance de un conjuro y su área, por separado, para unirlos según la plantilla (`rangeWithArea`; 1.10, paso 11c.3i3d). */
export interface RangeParts {
	/** «Personal», «Toque», «150 pies»; sin alcance, vacío. */
	text: string;
	/** El alcance es Personal. */
	self: boolean;
	/** El área, normal y abreviada: «esfera de 20 pies de radio», «esfera 20 pies»; sin área, no están. */
	area?: string;
	short?: string;
	/** Los objetivos (1.11): «3 criaturas», «1 criatura voluntaria». */
	targets?: string;
}

/**
 * El alcance con su área (1.10, paso 11c.3i3d): «Personal (cono de 60 pies)», «150 pies, esfera…», «150' Esfera 20'». Sin
 * alcance, o con alcance Personal sin «“Personal” delante», solo el área, con mayúscula.
 */
export function rangeWithArea(r: RangeParts, look: RangeLook): string {
	const text = areaInRange(r, look);
	if (!look.targets || !r.targets) return text;
	return text ? `${text} (${r.targets})` : r.targets;
}
function areaInRange(r: RangeParts, look: RangeLook): string {
	const area = look.short ? r.short : r.area;
	if (!area || look.area === "none" || (look.area === "self" && !r.self)) return r.text;
	if (!r.text || (r.self && !look.self)) return capitalize(area);
	if (look.join === "comma") return `${r.text}, ${area}`;
	if (look.join === "space") return `${r.text} ${capitalize(area)}`;
	return `${r.text} (${area})`;
}

/** Lo de la nota de un conjuro que sale en su fila de la «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4). */
export interface SpellRowData {
	/** Los materiales obligatorios (1.11, punto 5.20), sin marcas de enlace: lo que dice el símbolo de detrás del nombre. */
	required?: string;
	ritual: boolean;
	concentration: boolean;
	/** El tiempo abreviado: «A», «AA», «R», «1 min», «1 hora»; `icon`, el de su acción (el del primero). */
	time: string;
	icon?: { key: "actions" | "bonus_actions" | "reactions"; label: string };
	/** El alcance con el área, como en la tabla por defecto (`TABLE_RANGE`): «60 pies», «Toque», «Emanación 30 pies». */
	range: string;
	/** El alcance y el área por separado, para la columna «Alcance» de cada tabla (paso 11c.3i3d). */
	rangeParts: RangeParts;
	/** Las salvaciones: «Fuerza», «Destreza/Sabiduría» (completas desde el paso 11c.3i3d, pedido al probarlo). */
	save: string;
	/** «Si la supera», abreviado (1.11): «mitad», «nada» o su texto, con formato de una línea. */
	saveSuccess?: string;
	/** El daño y la curación (por separado desde el paso 11c.3i3d), en trozos con su color. */
	damage: DamagePiece[];
	healing: DamagePiece[];
	/** Las condiciones («{@condition blinded|Cegado}, …») y el efecto breve, para la columna «Efecto» (1.10, paso 11c.3i3d). */
	conditions: string;
	short: string;
	/**
	 * Con tirada de ataque (la tabla de armas, 1.10, paso 11b): sus opciones de daño, como en la nota, con lo que sube con el
	 * nivel del personaje ya subido (paso 11c.3i4).
	 */
	attack?: { damage: SpellDamagePart[][] };
}

/**
 * Una fila de la «Tabla de armas» (1.10, paso 11b; maqueta 15.3): un ataque con arma, otro ataque o un truco con tirada de
 * ataque. Los textos llevan sus marcas de enlace (`linkify` las convierte).
 */
export interface WeaponTableRow {
	kind: "weapon" | "unarmed" | "other" | "cantrip";
	/** `{@weapon Lanza}`, «Golpe sin armas», `{@spell Descarga de Fuego}`. */
	name: string;
	/** Campo del formulario: la entrada o el nivel del truco. */
	target: string;
	/** «+6». */
	bonus: string;
	/** «1d6 + 3 perforante o 1d8 + 3 a dos manos», en trozos con su color. */
	damage: DamagePiece[];
	/**
	 * Las notas (Markdown), cada una con su clave (paso 11c.3h2; `weaponNotes`): las propiedades con su detalle
	 * (`{@property thrown|Arrojadiza} (20/60)`), el texto de la entrada…; en un truco, su alcance (`text`).
	 */
	notes: { key: WeaponNote; text: string }[];
	/**
	 * Las maestrías del ataque (paso 11c.3h2): `{@mastery sap|Debilitar}`; en un PJ, si está preparada (`on`) y dónde se
	 * marca en la nota.
	 */
	mastery?: { link: string; on?: boolean; ref: MarkRef };
}

/** Una fila de la «Tabla de conjuros»: el conjuro de la lista (con lo preparado, en un PJ) y, si tiene nota, sus datos. */
interface SpellTableRow {
	name: string;
	link?: string;
	note?: string;
	state?: SpellState;
	prep?: SpellPrep;
	data?: SpellRowData;
	/** El origen de su bloque de lanzamiento de conjuros («Druida»; paso 11c.7e), para la columna «Origen». */
	origin?: string;
}

/** Un nivel de la «Tabla de conjuros»: «Trucos», «Conjuros de nivel 1», con los conjuros de ese nivel de todos los bloques. */
interface SpellTableLevel {
	level: number;
	label: string;
	/** Campo del formulario: el primer nivel de ese número («spell:0:level:1»). */
	target: string;
	rows: SpellTableRow[];
}

/** Cómo tiene un PJ un conjuro de un nivel (1.10, paso 9). */
type SpellState = "prepared" | "always" | "unprepared";

/** Para prepararlo desde la hoja (1.10, paso 9a, al probarlo): dónde está en la nota y si es un truco («conocido»). */
interface SpellPrep {
	ref: MarkRef;
	cantrip: boolean;
}

/**
 * Una cuenta de un bloque de conjuros de un PJ (1.10, paso 9; maqueta 6.1 y 6.5): «Trucos conocidos» o «Conjuros
 * preparados», con los marcados (sin los siempre preparados) y el máximo escrito.
 */
export interface SpellCount {
	kind: "cantrips" | "prepared";
	label: string;
	marked: number;
	max: number;
}

/** Una entrada: Markdown (con el nombre al principio) y, si las tiene, sus casillas tras el nombre. */
export interface LayoutEntry {
	/** Campo del formulario al que lleva un clic en la vista previa («entry:entries:2», «spell:0»). */
	target: string;
	/** El tipo de la entrada (1.6, paso 6), con su título: fuera de su sección, su icono va detrás del nombre. */
	kind?: { id: EntrySection; title: string };
	markdown: string;
	/**
	 * Para dibujarla como tarjeta (1.6, paso 4b): el nombre con su paréntesis, sin marcas («Aliento de fuego (Recarga
	 * 5–6)»; sin él, una entrada sin nombre), y el texto sin el nombre (Markdown).
	 */
	name?: string;
	body: string;
	boxes?: Boxes;
	/** Plegable (1.9.3): su nombre con sus usos y casillas y, dentro, el texto. Solo con nombre. */
	collapsible?: FoldMode;
	/** «Plegable: No» (1.10, paso 12a): no se pliega aunque su sección pliegue sus entradas. */
	neverFold?: boolean;
	/** El nombre es el que pone el plugin («Lanzamiento de conjuros»): sobra bajo el título de su sección (1.9.3). */
	defaultName?: boolean;
	/**
	 * Bloques de conjuros: la CD y el ataque, las listas y el texto final (Markdown).
	 * `countsMarked`: las cuentas como «3 / 4»; `rest`: los no preparados de cada nivel, plegados aparte. Los dos los pone el
	 * dibujo con las opciones de la sección (1.10, paso 9).
	 * Para la tarjeta de lanzamiento de conjuros (1.10, paso 9b; maqueta 6.5): `ability`, el nombre entero de la característica
	 * («Sabiduría»); `dc` y `attack`, los de `stats` sin etiqueta. Los pone el dibujo: `card`, en una tarjeta con «Datos en
	 * grande» (`slots`: los espacios aparte, en columnas o en filas; `ability`: con la línea de la característica; `style`: el
	 * de las celdas, sin él con la etiqueta debajo), y `preparedOnly`, con «Listas de conjuros» en solo los preparados (con o sin los demás
	 * plegados), para el subtítulo «Conjuros preparados».
	 */
	spell?: {
		stats?: LabelValue[];
		lines: SpellLine[];
		footer?: string;
		counts?: SpellCount[];
		countsMarked?: boolean;
		rest?: SpellLine[];
		ability?: string;
		dc?: string;
		attack?: string;
		/** `recovery`: «Recuperación de los espacios» (paso 11c.7e, al probarlo); con `title`, `slotsRecovery` debajo del título. */
		card?: { slots?: "columns" | "rows"; recovery?: "title"; ability: boolean; inRow?: boolean; shape?: CellShape };
		preparedOnly?: boolean;
		/** «Conjuros en lista» y «Conjuros sin preparar en lista» (maqueta de las opciones en la hoja, versión 3): los niveles, un conjuro por línea. Los pone el dibujo. */
		list?: boolean;
		restList?: boolean;
		/**
		 * La recuperación de los espacios de los niveles, para «Debajo del título» (paso 11c.7e, al probarlo): también el
		 * descanso largo; si todos se recuperan igual, una vez; si no, los niveles iguales juntos («Niveles 1, 2 y 4: …»).
		 */
		slotsRecovery?: string[];
	};
	/** De dónde viene (1.10, paso 6, «Mostrar el origen de las entradas»): «Druida», «Dote»… A la derecha de su nombre. */
	origin?: string;
	/** La maestría de un ataque de un PJ (paso 11c.3h2): si está preparada y dónde se marca; el dibujo pone ● / ○. */
	masteryMark?: { on: boolean; ref: MarkRef };
	/**
	 * La recuperación debajo del nombre (1.10, paso 6, «Usos y recuperación: Debajo del nombre»): una línea por descanso
	 * («Descanso corto: 1 uso», «Descanso largo: todos los usos»). El nombre va entonces sin el paréntesis de los usos.
	 */
	recovery?: string[];
	/**
	 * Los contadores con nombre (1.10, paso 7; maqueta 5.2), encima del texto, uno por línea: su nombre (estilo «Contador»)
	 * y sus casillas. Con recuperaciones distintas, la de cada uno: debajo (`recovery`) o en el paréntesis del nombre,
	 * según la plantilla.
	 */
	counters?: LayoutCounter[];
	/** La recuperación de los contadores si es la misma en todos: una línea debajo de ellos. */
	countersRecovery?: string[];
	/**
	 * Los datos destacados (1.10, paso 7c; maqueta 17): solo los dibujan las tarjetas con «Datos en grande», en su fila de
	 * celdas. El valor conserva sus marcas de enlace.
	 */
	highlights?: (LabelValue & { break?: boolean })[];
	/**
	 * Las opciones para la fila de «Datos en grande» (1.10, paso 11c.7b; maqueta del 11c.7, §2), si la entrada tiene opciones:
	 * la etiqueta (su título, sin la cuenta), cuántas hay elegidas, el máximo, «En la fila de datos» de la entrada (sin él,
	 * lo de la plantilla) y su «Salto de fila después».
	 */
	optionsData?: { label: string; chosen: number; max?: number; row?: OptionsDataRow | "none"; break?: boolean };
	/** Con «Datos destacados: En línea» de la plantilla (y datos): una línea entre la recuperación y el texto. */
	inlineHighlights?: boolean;
	/**
	 * Para la fila de «Datos en grande» (1.10, paso 7c, al probarlo): con los usos en la fila, el nombre va sin el
	 * paréntesis de los usos («Tocado por las Hadas», no «… (2 usos)») y la recuperación, en sus líneas debajo de la fila,
	 * sea cual sea la opción «Usos y recuperación». Solo con casillas.
	 */
	bare?: { name: string; recovery: string[] };
	/** Las opciones de clase (1.10, paso 8; maqueta 5.4), detrás del texto. */
	options?: LayoutOptions;
}

/**
 * Las opciones de clase de una entrada (1.10, paso 8): el título con la cuenta («Maniobras (3/3)», con máximo) y las que
 * se ven según la plantilla («Opciones de clase: cuáles»), dibujadas como dice «Opciones de clase: cómo».
 */
export interface LayoutOptions {
	title: string;
	look: OptionsLook;
	items: LayoutOption[];
	/** «Las elegidas y las demás plegadas» (1.10, paso 9a, al probarlo): las no elegidas, aparte y plegadas. */
	rest?: boolean;
	/** «Forma de las opciones sin elegir» (1.10, paso 11c.9): la de las no elegidas, si no es la de las elegidas (`look`). */
	unchosenLook?: OptionsLook;
	/** Con «Solo los nombres», uno por línea: las elegidas (`list`) y las sin elegir aparte (`unchosenList`; pedido al probar el 11c.9). */
	list?: boolean;
	unchosenList?: boolean;
	/** En tarjetas (maqueta de las opciones en la hoja, T1–T4): las elegidas (`cards`) y las sin elegir (`unchosenCards`); nunca con «Solo los nombres». */
	cards?: boolean;
	unchosenCards?: boolean;
	/** Las elegidas y el máximo escrito (1.11, punto 5.6), para la cuenta del título. */
	count?: { marked: number; max: number };
}

/** Cómo se dibujan las opciones de clase: desplegadas, plegadas (el nombre y, al pulsar, su texto) o solo los nombres. */
type OptionsLook = "open" | "folded" | "names";

export interface LayoutOption {
	/** El nombre con el paréntesis de sus usos, si los tiene; conserva sus marcas (enlaces y Markdown). */
	name: string;
	/** El texto (Markdown). */
	text: string;
	/** Sin elegir: solo con «Todas», en gris. */
	chosen: boolean;
	boxes?: Boxes;
	/** Con «Usos y recuperación: Debajo del nombre», la recuperación (el nombre va sin paréntesis). */
	recovery?: string[];
	/** Dónde está en la nota, para elegirla desde la hoja (1.10, paso 9a, al probarlo). */
	ref: MarkRef;
}

interface LayoutCounter {
	name: string;
	boxes?: Boxes;
	recovery?: string[];
	/** Como `LayoutEntry.bare`: su nombre sin paréntesis y sus líneas de recuperación, para la fila de «Datos en grande». */
	bare: { name: string; recovery: string[] };
	/** «Salto de fila» (paso 11c.7b): en la fila de «Datos en grande», lo que sigue va en otra fila. */
	break?: boolean;
}

/** Cómo se ven los usos de una entrada, de la plantilla (1.10, paso 7): `display`, si no lo elige ella; `countUsed`. */
interface UsesLook {
	display?: UsesDisplay;
	countUsed?: boolean;
}

/** Una sección (Rasgos, Acciones…): título, introducción opcional (Markdown) y entradas (Markdown). */
export interface LayoutSection {
	/** «traits», «spellcasting», «actions»… (para llevar a su sección del formulario). */
	key: string;
	title: string;
	intro?: string;
	/** La entrada «Introducción» de la sección (paso 11c.3h), para llevar a ella desde la vista previa. */
	introTarget?: string;
	entries: LayoutEntry[];
	/** En una de origen (paso 12a): sus bloques de lanzamiento de conjuros, que solo salen si la sección los incluye. */
	spells?: LayoutEntry[];
	/** Casillas tras el título: los usos de su introducción (los de acción legendaria). */
	boxes?: Boxes;
}

/** Una entrada colocada suelta con un bloque «entrada» (1.6, paso 4b): ya no sale en su sección. */
interface PlacedEntry {
	/** El bloque de la plantilla que la coloca (el mismo objeto). */
	block: EntryBlock;
	section: SectionId;
	/** El título de su sección (para el icono de acción). */
	sectionTitle: string;
	entry: LayoutEntry;
}

/** Una entrada (o un bloque de lanzamiento de conjuros) con nombre, para los bloques «entrada» y el editor de plantillas. */
export interface NamedEntry {
	/** El de la nota, sin marcas de enlace. */
	name: string;
	/** Como se ve en la hoja, con lo que añade el plugin («Aliento de fuego (Recarga 5–6)»). */
	shown: string;
	/** Las secciones por las que se puede elegir: la de su tipo y, si va a «Entradas Sueltas», esa. */
	sections: SectionId[];
	/** La sección de un tipo que la dibuja (ninguna si va en un bloque «entrada», en la tabla de armas o solo en su origen). */
	drawnIn?: SectionId;
	/** Es un bloque de lanzamiento de conjuros. */
	spell?: boolean;
}

/**
 * Qué entrada le toca a cada bloque «entrada» (1.11, Z18): primero, a los que dicen su sección, la primera suya con ese nombre;
 * después, a los demás, la primera de la nota que quede. Cada entrada, una sola vez. Vale el nombre entero o sin su paréntesis,
 * y el que se ve en la hoja (el editor guardaba «Aliento de fuego (Recarga 5–6)»; punto 5.1).
 */
export function assignEntries(blocks: readonly EntryBlock[], entries: readonly NamedEntry[]): Map<number, number> {
	const out = new Map<number, number>();
	const taken = new Set<number>();
	const clean = (s: string) => plainTags(s).trim().toLowerCase();
	const names = entries.map((e) => {
		const full = clean(e.name);
		return [full, splitName(full).base.trim(), clean(e.shown)];
	});
	const pass = (fits: (b: EntryBlock, e: NamedEntry) => boolean) =>
		blocks.forEach((b, i) => {
			const name = clean(b.name);
			if (!name || out.has(i)) return;
			const k = entries.findIndex((e, j) => !taken.has(j) && names[j].includes(name) && fits(b, e));
			if (k < 0) return;
			out.set(i, k);
			taken.add(k);
		});
	pass((b, e) => !!b.section && e.sections.includes(b.section));
	pass(() => true);
	return out;
}

export interface StatblockLayout {
	name: string;
	/** «Aberración Grande, Legal Malvada». */
	subtitle: string;
	/** La línea de tipo con solo algunas de sus partes (las opciones del bloque, 2026-12-05): «Aberración Grande». */
	subtitleWith: (parts: TypeLineParts) => string;
	/** El valor de cada campo con su etiqueta (`fieldValues`; en un conjuro, `spellValues`); los vacíos no están. */
	values: Partial<Record<AnyFieldId, LabelValue>>;
	/**
	 * El valor de un bloque «propiedad» con sus propias opciones (1.10, paso 11c.3i2, C1): el de `values` en el primer bloque
	 * de su campo; en los demás, calculado con las suyas.
	 */
	valueOf?: (b: PropertyBlock) => LabelValue | undefined;
	/** Los PG del tracker con los que se hizo, si la plantilla los enseña: así cuentan al mirar si hay algo nuevo que dibujar. */
	hpNow?: HpNow;
	abilities: AbilityCell[] | null;
	/** Con «Mostrar todas las habilidades», la tabla de las 18 (si no, null y van en una línea). */
	allSkills: TableRow[] | null;
	/** Con «Todas las salvaciones» (paso 11c.5), la tabla de las seis (si no, null y van en una línea). */
	allSaves?: TableRow[] | null;
	/** Las etiquetas de las dos tablas (paso 12b), para su título. */
	allLabels?: { saves: string; skills: string };
	/** La iniciativa como fila (paso 11c.7c, §5): para la forma «Fila, con su marca» de la propiedad Iniciativa. */
	initiativeRow?: TableRow;
	/** Con un bloque «Características con habilidades» (paso 11c.5), sus seis recuadros; si no, o sin características, null. */
	abilitySkills?: AbilityBox[] | null;
	sections: LayoutSection[];
	/** Cómo se colocan (los bloques de la plantilla). Lo que no tiene nada no se dibuja. */
	blocks: readonly Block[];
	/** Las entradas de los bloques «entrada» (paso 4b), en el orden de esos bloques; las que no existen no están. */
	placed: PlacedEntry[];
	/** Todas las que tienen nombre, en el orden de la nota (el editor de plantillas las sugiere). */
	named?: NamedEntry[];
	/** Fuentes, colores y marco de la plantilla (1.6, paso 3). */
	appearance?: TemplateAppearance;
	/** Lo propio de un conjuro (1.8, paso 2; `spells/layout.ts`): sus bloques «Línea de nivel», «Descripción» y «Nivel superior». */
	spell?: SpellExtras;
	/** Los niveles de la «Tabla de conjuros» (1.10, paso 11a), si la plantilla la tiene y hay conjuros en algún nivel. */
	spellTable?: SpellTableLevel[];
	/** Las cuentas de trucos y preparados de cada bloque de un PJ con su máximo escrito (1.11, punto 5.6), para los títulos de la tabla. */
	spellTableCounts?: { name: string; counts: SpellCount[] }[];
	/** Las filas de la «Tabla de armas» (1.10, paso 11b), si la plantilla la tiene; cada bloque elige las suyas por `kind`. */
	weaponTable?: WeaponTableRow[];
}

/** Lo que dibujan los bloques de conjuro. */
interface SpellExtras {
	/** La línea de nivel con las opciones de su bloque: «Evocación de nivel 3», «Truco de evocación». */
	levelLine: (opts: { ordinal?: boolean; withRitual?: boolean }) => string;
	/** Markdown. */
	description: string;
	/** Markdown, sin su título. */
	higherLevel: string;
	cantrip: boolean;
	/**
	 * Paso 4b: Ritual y Concentración para el estilo «Casilla» (`label`: la letra o, con etiquetas largas, la palabra;
	 * `on`: si el conjuro lo es), que se dibujan aunque no lo sea.
	 */
	flags: Partial<Record<"ritual" | "concentration", { label: string; on: boolean }>>;
	/** Paso 4b: los componentes con círculos («V ● S ● M ○»): cada letra y si el conjuro lo tiene. */
	components: { letter: string; on: boolean }[];
	/** Paso 4b: el icono de acción del tiempo de lanzamiento (Acción, Acción adicional o Reacción), su sección y su nombre. */
	castIcon?: { key: "actions" | "bonus_actions" | "reactions"; label: string };
	/** Los materiales que un canalizador mágico no sustituye, para el símbolo de `withRequired` (1.11). */
	required?: string;
}

function abilityCells(sb: Statblock, d: Derived): AbilityCell[] | null {
	if (!ABILITIES.some((a) => sb.scores[a] !== undefined || sb.saves[a] !== undefined)) return null;
	const none = tk("statblock.none");
	return ABILITIES.map((a) => ({
		ability: a,
		label: tk(`statblock.ability.${a}`),
		name: tk(`sbAttack.ability.${a}`),
		score: sb.scores[a] !== undefined ? fmt(sb.scores[a]) : none,
		mod: d.mods[a] !== undefined ? signed(d.mods[a]) : none,
		save: d.saves[a] !== undefined ? signedValue(d.saves[a]) : none,
	}));
}

/** Los recuadros de «Características con habilidades» (paso 11c.5), con `all`: lo derivado con todas las habilidades. */
function abilityBoxes(sb: Statblock, cells: AbilityCell[] | null, all: Derived): AbilityBox[] | null {
	if (!cells) return null;
	const none = tk("statblock.none");
	const collator = new Intl.Collator(contentLanguage());
	// Una vez para los seis recuadros (1.10, paso 11c.8a, L6; antes, dos veces cada una).
	const concentration = concentrationShown(sb) ? concentrationRow(sb, all) : undefined;
	const initiative = initiativeRow(sb, all);
	return cells.map((c) => ({
		...c,
		saveProf: saveProf(sb, c.ability),
		...(all.saveAdv[c.ability] ? { saveAdv: all.saveAdv[c.ability] } : {}),
		skills: Object.entries(SKILLS)
			.filter(([, a]) => a === c.ability)
			.map(([id]) => ({
				id,
				name: tk(`statblock.skill.${id}`),
				value: all.skills[id] !== undefined ? signedValue(all.skills[id]) : none,
				prof: sb.skill_proficiencies[id] ?? "none",
				// Con un bonificador propio que sume algo o con ventaja, como con un valor escrito (paso 11c.7c).
				written: sb.skills[id] !== undefined || !!all.skillAdv[id] || ownBonus(sb.skill_bonus[id]),
				...(all.skillAdv[id] ? { adv: all.skillAdv[id] } : {}),
			}))
			.sort((x, y) => collator.compare(x.name, y.name)),
		...(c.ability === "con" && concentration ? { extra: { key: "concentration" as const, ...concentration } } : {}),
		...(c.ability === "dex" && initiative ? { extra: { key: "initiative" as const, ...initiative } } : {}),
	}));
}

/** La fila de la concentración (paso 11c.7c; maqueta del 11c.7, §6): con la competencia de Constitución. */
function concentrationRow(sb: Statblock, d: Derived): TableRow | undefined {
	if (d.concentration === undefined) return undefined;
	return { label: tk("statblock.concentrationSave"), value: signedValue(d.concentration), prof: saveProf(sb, "con"), ...(d.concentrationAdv ? { adv: d.concentrationAdv } : {}) };
}

/** La fila de la iniciativa (paso 11c.7c; maqueta del 11c.7, §5). */
function initiativeRow(sb: Statblock, d: Derived): TableRow | undefined {
	if (d.initiative === undefined) return undefined;
	return { label: tk("statblock.initiative"), value: signedValue(d.initiative), prof: sb.initiative_proficiency, ...(d.initiativeAdv ? { adv: d.initiativeAdv } : {}) };
}

/** «Des +3 (Ventaja)»: un valor de una línea con su ventaja o desventaja (paso 11c.7c). */
const withAdv = (text: string, adv: Adv | undefined): string => (adv ? `${text} (${tk(`statblock.${adv}`)})` : text);

/**
 * La competencia de una salvación: la de las casillas del formulario (pericia o competencia). Un valor escrito ya no
 * cuenta como competencia (11c.6, punto 10 de la lista del 11d: Magnus escribe sus salvaciones con +1 de un objeto); lo
 * mismo en las habilidades. El importador marca la competencia de las que trae la criatura.
 */
const saveProf = (sb: Statblock, a: Ability): Proficiency => (sb.save_expertise.includes(a) ? "expertise" : sb.save_proficiencies.includes(a) ? "proficient" : "none");

/** Las seis salvaciones de «Todas las salvaciones» (paso 11c.5), en el orden de la tabla y con el nombre entero; las que tienen valor. */
function allSaveRows(sb: Statblock, d: Derived, concentration: boolean): TableRow[] {
	const rows = ABILITIES.flatMap((a) => (d.saves[a] !== undefined ? [{ label: tk(`sbAttack.ability.${a}`), value: signedValue(d.saves[a]), prof: saveProf(sb, a), ...(d.saveAdv[a] ? { adv: d.saveAdv[a] } : {}) }] : []));
	// «Concentración» (paso 11c.7c, §6): la última fila.
	const c = concentration && concentrationShown(sb) ? concentrationRow(sb, d) : undefined;
	return c ? [...rows, c] : rows;
}

/**
 * «Salvaciones Fue +7, Des +3 (Ventaja), Con +5» (1.6, paso 2; ventaja desde el paso 11c.7c): las que tienen competencia,
 * un valor escrito o ventaja o desventaja, en el orden de la tabla; y la concentración, solo si es distinta de la de
 * Constitución (J7: su valor o su ventaja).
 */
function savesLine(sb: Statblock, d: Derived): string {
	const shown = ABILITIES.filter((a) => sb.save_proficiencies.includes(a) || sb.save_expertise.includes(a) || sb.saves[a] !== undefined || !!d.saveAdv[a]);
	const parts = shown.flatMap((a) => (d.saves[a] !== undefined ? [withAdv(`${tk(`statblock.ability.${a}`)} ${signedValue(d.saves[a])}`, d.saveAdv[a])] : []));
	const differs = d.concentration !== undefined && (String(d.concentration) !== String(d.saves.con) || d.concentrationAdv !== d.saveAdv.con);
	if (differs && d.concentration !== undefined) parts.push(withAdv(`${tk("statblock.concentrationSave")} ${signedValue(d.concentration)}`, d.concentrationAdv));
	return parts.join(", ");
}

/**
 * Todas las habilidades (paso 11c.5) y, con «Iniciativa» (paso 11c.7c, §5), la iniciativa en su lugar por orden alfabético
 * (pedido al probarlo; la maqueta la ponía la última).
 */
function allSkillRows(sb: Statblock, d: Derived, initiative: boolean): TableRow[] {
	const rows: TableRow[] = skillNames(d).map((x) => ({ label: x.name, value: x.value, prof: sb.skill_proficiencies[x.id] ?? "none", ...(x.adv ? { adv: x.adv } : {}) }));
	const i = initiative ? initiativeRow(sb, d) : undefined;
	if (!i) return rows;
	const collator = new Intl.Collator(contentLanguage());
	return [...rows, i].sort((x, y) => collator.compare(x.label, y.label));
}

/** ¿Tiene la plantilla un bloque «Características con habilidades» (paso 11c.5)? */
const hasAbilitySkills = (blocks: readonly Block[]): boolean => blocks.some((b) => b.type === "abilitySkills" || hasAbilitySkills(innerBlocks(b)));

// ---------------------------------------------------------------- competencias y defensas

function skillNames(d: Derived): { id: string; name: string; value: string; adv?: Adv }[] {
	const collator = new Intl.Collator(contentLanguage());
	return Object.entries(d.skills)
		.map(([id, v]) => ({ id, name: tk(`statblock.skill.${id}`), value: signedValue(v), ...(d.skillAdv[id] ? { adv: d.skillAdv[id] } : {}) }))
		.sort((a, b) => collator.compare(a.name, b.name));
}

/** Tipos de daño en el idioma del contenido (los desconocidos, tal cual). También para los avisos del tracker (1.5). */
export const damageList = (xs: string[]): string[] =>
	xs.map((x) => {
		if (known(DAMAGE_TYPES, x)) return tk(`statblock.damage.${x.toLowerCase()}`);
		// Las frases de daño no mágico de 2014 (paso 7a), enteras y traducidas.
		const phrase = defensePhrase(x);
		return phrase ? tk(`statblock.defense.${phrase}`) : keepLinks(x);
	});

export function conditionName(x: string, catalog: ConditionCatalog): string {
	// Como enlace a su ficha (§10.1-4), con su nombre en el idioma del contenido.
	const info = conditionById(x.toLowerCase(), catalog, true) ?? allConditions(catalog, { includeHidden: true }).find((c) => c.custom && c.name === x);
	return info ? `{@condition ${info.custom ? info.name : info.id}|${info.name}}` : keepLinks(x);
}

function sensesLine(sb: Statblock, d: Derived, u: Units, passivePerception: boolean, passiveEmpty = false): string {
	const senses = SENSES.filter((s) => sb.senses[s] !== undefined).map((s) => `${tk(`statblock.sense.${s}`)} ${distance(sb.senses[s] as NumOrText, u)}`);
	const list = [...senses, ...sb.senses_other.map((s) => knownPhrases(distancesIn(s, u), SENSE_TEXT, "statblock.senseText"))].join(", ");
	// «Vacío si solo hay Percepción pasiva» (1.9.3): sin otros sentidos, nada.
	if (!list && passiveEmpty) return "";
	const passive = d.passivePerception !== undefined && passivePerception ? tk("statblock.passivePerception", { n: val(d.passivePerception) }) : "";
	return list && passive ? `${list}; ${passive}` : list || passive;
}

/** El nivel y la experiencia de un PJ en el campo del VD (1.10, paso 2): «Nivel 5 (Experiencia Por hitos)». */
function pcChallenge(
	d: Derived,
	showLevel: boolean,
	showXp: boolean,
	lv: (key: string, value: string | undefined) => LabelValue | undefined,
	lvParts: (key: string, main: string | undefined, sub: string | undefined) => LabelValue | undefined,
): LabelValue | undefined {
	const xp = showXp && d.xp !== undefined ? val(d.xp) : "";
	const v =
		showLevel && d.level !== undefined ? lvParts("statblock.pcLevel", val(d.level), xp ? `${tk("statblock.pcXp")} ${xp}` : undefined) : lv("statblock.pcXp", xp || undefined);
	// Un clic lleva al nivel del formulario, como el VD.
	return v && { ...v, field: "cr" };
}

/** Los campos de PJ (1.10, paso 4), vacíos hasta `pcFieldValues`. */
const EMPTY_PC_FIELDS = { classes: undefined, level: undefined, experience: undefined, species: undefined, background: undefined, attunement: undefined, hitDice: undefined, inspiration: undefined, deathSaves: undefined };

/** Una clase con su nivel y su subclase: «Druida 5 (Círculo de las Estrellas)»; con `withWord`, «Druida nivel 5 (…)». */
function classText(c: PcClass, withWord = false): string {
	const name = c.level === undefined ? c.class : withWord ? tk("statblock.classWithLevel", { class: c.class, level: c.level }) : `${c.class} ${c.level}`;
	return c.subclass ? `${name} (${c.subclass})` : name;
}

/**
 * Los campos de un PJ (1.10, paso 4; maqueta 4.1 y 4.3). En una criatura, vacíos. Los de casillas (dados de golpe,
 * inspiración heroica y salvaciones contra la muerte) solo si la plantilla los tiene, para que el botón «Restablecer usos»
 * no salga por ellos en las demás.
 */
function pcFieldValues(sb: Statblock, d: Derived, opts: StatblockOptions, label: (key: string) => string, blockOf: (field: AnyFieldId) => PropertyBlock | undefined): Partial<Record<FieldId, LabelValue>> {
	if (!sb.pc) return {};
	const lv = (key: string, value: string | undefined, field: string): LabelValue | undefined => (value ? { label: label(key), value, field } : undefined);
	const has = (field: FieldId) => blockOf(field) !== undefined;
	// «Clase» con una sola y «Clases» con varias (paso 11c.7d; la etiqueta propia de la plantilla manda).
	const cb = blockOf("classes");
	const classKey = sb.classes.length > 1 ? "statblock.classes" : "statblock.class";
	const classes = lv(classKey, sb.classes.map((c) => classText(c, cb?.classLevel === "level")).join(", "), "classes");
	// Separadas en campos (maqueta del 11c.7, §9): una fila por clase con lo que la plantilla tenga encendido.
	// «Ocultar si es el nivel total» (1.11, punto 5.23): con varias clases, salen todos.
	const levelRepeats = cb?.splitLevelHide === true && sb.classes.length === 1 && sb.classes[0].level === d.level;
	if (classes && cb?.split)
		classes.grid = sb.classes.map((c) => [
			...(cb.splitClass !== false ? [{ value: c.class }] : []),
			...(cb.splitLevel !== false && !levelRepeats ? [{ label: label("statblock.pcLevel"), value: c.level !== undefined ? String(c.level) : "" }] : []),
			...(cb.splitSubclass !== false ? [{ label: label("statblock.subclass"), value: c.subclass }] : []),
		]);
	const out: Partial<Record<FieldId, LabelValue>> = {
		classes,
		level: lv("statblock.pcLevel", d.level !== undefined ? val(d.level) : undefined, "cr"),
		experience: lv("statblock.pcXp", d.xp !== undefined ? val(d.xp) : undefined, "xp"),
		species: lv("statblock.species", sb.species, "species"),
		background: lv("statblock.background", sb.background, "background"),
	};
	// «Sintonización Capa élfica · ____ · ____»: con huecos hasta el límite de los ajustes (maqueta 4.3).
	const attuned = sb.attuned.map(keepLinks);
	const limit = opts.catalog.attunementLimit || 3;
	if (blockOf("attunement")?.slots) {
		const slots = [...attuned, ...Array.from({ length: Math.max(0, limit - attuned.length) }, () => "____________")];
		out.attunement = lv("statblock.attunement", slots.join(" · "), "gear");
	} else out.attunement = lv("statblock.attunement", attuned.join(", "), "gear");
	// En casillas o en contador, según «Mostrar como» de su bloque o «Usos» de la plantilla (1.10, paso 12a).
	const shown = (field: FieldId, boxes: Boxes): Boxes =>
		shownAs(boxes, blockOf(field)?.usesDisplay ?? opts.template?.usesDisplay ?? "auto", { countUsed: opts.template?.counterShows === "used" }) ?? boxes;
	// «Dados de golpe 3d10 ☐☐☐ + 2d10 ☐☐»: los de cada clase con nivel y dado.
	const dice = sb.classes.filter((c) => c.level !== undefined && c.hit_die !== undefined);
	if (has("hitDice") && dice.length) {
		const pieces: NonNullable<LabelValue["pieces"]> = [];
		dice.forEach((c, i) => {
			pieces.push({ text: `${i ? " + " : ""}${c.level}d${c.hit_die} ` });
			pieces.push({ boxes: shown("hitDice", { total: c.level ?? 0, used: sb.pc_used.hitDice[c.index] ?? 0, ref: { kind: "hitDice", index: c.index } }) });
		});
		out.hitDice = { label: label("statblock.hitDice"), value: dice.map((c) => `${c.level}d${c.hit_die}`).join(" + "), field: "classes", pieces };
	}
	if (has("inspiration")) out.inspiration = { label: label("statblock.inspiration"), value: "", pieces: [{ boxes: { total: 1, used: sb.pc_used.inspiration, ref: { kind: "inspiration" } } }] };
	if (has("deathSaves")) {
		const [good, bad] = [tk("statblock.deathSuccesses"), tk("statblock.deathFailures")];
		const boxes = (failure: boolean) => shown("deathSaves", { total: 3, used: failure ? sb.pc_used.failures : sb.pc_used.successes, gained: failure ? bad : good, ref: { kind: "deathSaves", failure } });
		out.deathSaves = {
			label: label("statblock.deathSaves"),
			value: "",
			// «En columnas» (1.10, paso 12a): la inicial encima y sus casillas debajo, en vertical.
			pieces: blockOf("deathSaves")?.saveColumns
				? [{ columns: [{ label: tk("statblock.deathSuccessShort"), name: good, boxes: boxes(false) }, { label: tk("statblock.deathFailureShort"), name: bad, boxes: boxes(true) }] }]
				: [{ text: `${good} ` }, { boxes: boxes(false) }, { text: ` ${bad} ` }, { boxes: boxes(true) }],
		};
	}
	return out;
}

/** Las etiquetas que tienen forma larga (`statblock.long.*`, paso 4c). */
const LONG_LABELS = new Set(["statblock.ac", "statblock.hp", "statblock.pb", "statblock.saves", "statblock.vulnerabilities", "statblock.resistances", "statblock.cr"]);

/** La etiqueta de un campo en la hoja, por su clave: la larga, con `long`, si la tiene («Clase de Armadura»). */
export const drawnFieldLabel = (key: string, long?: boolean): string => tk(long && LONG_LABELS.has(key) ? key.replace("statblock.", "statblock.long.") : key);

/**
 * El catálogo de campos (1.6, paso 1): el valor de cada uno, con su etiqueta y el campo del formulario al que lleva
 * un clic en la vista previa. Las opciones salen del primer bloque del campo en la plantilla (`template.ts`) o, con `own`, de
 * ese bloque para su campo (1.10, paso 11c.3i2, C1: cada bloque, con las suyas): las que no están escritas valen «sí».
 * `skillsD`: lo derivado para la línea de habilidades (sin las de «Todas las habilidades»). Un campo vacío no tiene valor (salvo con `hideEmpty: false`: su
 * `ifMissing` o «—»). La etiqueta propia de un bloque (`label`) la pone el dibujo.
 */
function fieldValues(sb: Statblock, d: Derived, opts: StatblockOptions, own?: PropertyBlock, skillsD = d): Partial<Record<FieldId, LabelValue>> {
	const { blocks } = opts.template;
	const blockOf = (field: AnyFieldId) => (own?.field === field ? own : propertyBlock(blocks, field));
	const u = unitsOf(opts.template);
	const option = (field: FieldId, key: "passive" | "cr" | "xp" | "xpLair") => blockOf(field)?.[key] !== false;
	// Paso 4c: con `longLabels`, la etiqueta larga del campo si la tiene («Clase de Armadura»).
	const label = (key: string) => drawnFieldLabel(key, opts.template.longLabels);
	const lv = (key: string, value: string | undefined): LabelValue | undefined => (value ? { label: label(key), value, field: key.replace("statblock.", "") } : undefined);
	/** Un campo con valor principal y, detrás, entre paréntesis, `sub`: «17 (armadura natural)». */
	const lvParts = (key: string, main: string | undefined, sub: string | undefined): LabelValue | undefined => {
		const value = main && sub ? `${main} (${sub})` : main || (sub ? `(${sub})` : undefined);
		const v = lv(key, value);
		return v && main ? { ...v, parts: { main, ...(sub ? { sub } : {}) } } : v;
	};
	const damage = damageList(sb.immunities).join(", ");
	const conditions = sb.condition_immunities.map((c) => conditionName(c, opts.catalog)).join(", ");
	const lair = d.xpLair !== undefined && option("challenge", "xpLair");
	const xp = d.xp === undefined || !option("challenge", "xp") ? "" : lair ? tk("statblock.xpLair", { xp: val(d.xp), lair: val(d.xpLair as NumOrText) }) : val(d.xp);
	// Los PX como en 2014 (paso 4c), detrás de su número: «5900 PX, o 7200 PX en su guarida».
	const xp2014 = blockOf("challenge")?.xpStyle === "2014";
	const xpAfter =
		d.xp === undefined || !option("challenge", "xp") ? "" : lair ? tk("statblock.xpLairAfter", { xp: val(d.xp), lair: val(d.xpLair as NumOrText) }) : tk("statblock.xpAfter", { xp: val(d.xp) });
	// La CA y su nota (1.7, paso 4; decisión E): vacías y con armaduras en el equipo, la CA se calcula y la nota las nombra
	// como enlaces. Lo escrito manda: con la CA escrita, la nota solo sale si también está escrita (como las criaturas de 2024
	// importadas, que traen la CA y no la nota; decisión del desarrollador el 2026-12-05).
	const equipment = equipmentOf(opts.catalog);
	// Con la «Defensa sin armadura» (1.10, paso 3), la nota la nombra, con los escudos detrás.
	const geared = gearArmorClass(sb, equipment);
	const ac = sb.ac ?? geared.ac;
	const computedNote = [...(geared.unarmored ? [tk("statblock.unarmoredDefense")] : []), ...geared.armors.filter((a) => !geared.unarmored || a.armor.adds).map((a) => a.mark)].join(", ");
	const acNote = sb.ac_note ? knownPhrases(sb.ac_note, ARMOR, "statblock.armor") : sb.ac === undefined ? computedNote || undefined : undefined;
	// Los PG actuales y temporales (1.10, paso 12a), solo en quien es único; en el tracker, el máximo es el del combatiente.
	const hpBlock = blockOf("hp");
	const showHp = hpBlock?.currentHp === true && (sb.pc === true || sb.named === true);
	const maxHp = (showHp ? opts.hpNow?.max : undefined) ?? d.hp;
	const withCurrentHp = (v: LabelValue | undefined): LabelValue | undefined => {
		if (!v || !showHp) return v;
		const { current = null, temp = null } = opts.hpNow ?? {};
		const short = hpBlock.hpShort === true && hpBlock.hpColumns !== true;
		return {
			...v,
			hp: {
				current: current === null ? HP_BLANK : fmt(current),
				temp: temp ? fmt(temp) : short ? "" : HP_BLANK,
				labels: { current: tk("statblock.hpCurrent"), temp: tk("statblock.hpTemp"), max: tk("statblock.hpMax") },
				columns: hpBlock.hpColumns === true,
				...(short ? { short: { temp: tk("statblock.hpTempShort") } } : {}),
			},
		};
	};
	const values: Record<FieldId, LabelValue | undefined> = {
		ac: ac !== undefined ? lvParts("statblock.ac", val(ac), acNote) : undefined,
		initiative:
			// Con ventaja o desventaja (paso 11c.7c, pedido al probarlo), su letra delante del número: «V +2 (12)». Desde el
			// paso 11c.8c (W7), en `adv`: la dibuja `render.ts` como en las tablas.
			((v) => (v && d.initiativeAdv ? { ...v, adv: d.initiativeAdv } : v))(
				d.initiative === undefined
					? undefined
					: typeof d.initiative === "number"
						? lvParts("statblock.initiative", signed(d.initiative), String(10 + d.initiative))
						: lv("statblock.initiative", d.initiative),
			),
		hp: withCurrentHp(lvParts("statblock.hp", maxHp !== undefined ? val(maxHp) : undefined, sb.hp_formula || undefined)),
		pb: lv("statblock.pb", d.pb !== undefined ? signedValue(d.pb) : undefined),
		speed: lv("statblock.speed", speedLine(sb, u, blockOf("speed")?.walkLabel === true)),
		// «Tamaño Mediano» (1.6, paso 4; la tarjeta): el tamaño de la línea de tipo, en masculino (concuerda con «tamaño»,
		// no con el tipo). Un clic lleva a la línea de tipo del formulario.
		size: sb.size.length ? { label: tk("statblock.sizeField"), value: listOr(sb.size.map((x) => sizeName(x, "m"))), field: "subtitle" } : undefined,
		// «Tipo Bestia (Dinosaurio)», «Tipo Enjambre de Bestias Diminutas» y «Alineamiento Neutral» (2026-12-05): las otras
		// partes de la línea de tipo, sueltas. El alineamiento, en masculino (concuerda con «alineamiento», como el tamaño).
		type: typeValue(sb) ? { label: tk("statblock.typeField"), value: typeValue(sb), field: "subtitle" } : undefined,
		alignment: sb.alignment ? { label: tk("statblock.alignmentField"), value: alignmentName(sb.alignment, "m"), field: "subtitle" } : undefined,
		// 2026-12-05: el tipo sin subtipo, el nombre fuera del título, y el libro, la página, los hábitats y el tesoro.
		typeBase: typeValue(sb, false) ? { label: tk("statblock.typeField"), value: typeValue(sb, false), field: "subtitle" } : undefined,
		name: sb.name ? { label: tk("statblock.nameField"), value: sb.name, field: "name" } : undefined,
		source: lv("statblock.source", sb.source),
		page: lv("statblock.page", sb.page !== undefined ? String(sb.page) : undefined),
		habitat: lv("statblock.habitat", sb.habitat.map(listName("sbForm.habitatName", HABITATS)).join(", ")),
		treasure: lv("statblock.treasure", sb.treasure.map(listName("sbForm.treasureName", TREASURES)).join(", ")),
		// «Salvaciones Des +3, Con +6» (1.6, paso 2): las que tienen competencia o un valor escrito, en el orden de la tabla.
		// Con «Todas las salvaciones» (paso 11c.5), en su tabla (`allSaves`), como las habilidades.
		// Desde el paso 11c.7c, también las que tienen ventaja o desventaja, con ella detrás («Des +3 (Ventaja)»), y la
		// concentración si no es como la de Constitución (J7).
		saves: blockOf("saves")?.all ? undefined : lv("statblock.saves", savesLine(sb, d)),
		// Con «Todas las habilidades» (la opción `all` de la plantilla) van en su tabla (`allSkills`), no en una línea.
		skills: blockOf("skills")?.all ? undefined : lv("statblock.skills", skillNames(skillsD).map((s) => withAdv(`${s.name} ${s.value}`, s.adv)).join(", ")),
		vulnerabilities: lv("statblock.vulnerabilities", damageList(sb.vulnerabilities).join(", ")),
		resistances: lv("statblock.resistances", damageList(sb.resistances).join(", ")),
		immunities: lv("statblock.immunities", damage && conditions ? `${damage}; ${conditions}` : damage || conditions),
		// Por separado, como en 2014 (paso 4c). Un clic lleva a las inmunidades del formulario.
		damageImmunities: damage ? { label: tk("statblock.damageImmunities"), value: damage, field: "immunities" } : undefined,
		conditionImmunities: conditions ? { label: tk("statblock.conditionImmunities"), value: conditions, field: "conditionImmunities" } : undefined,
		gear: lv("statblock.gear", gearShown(sb, blockOf("gear"), equipment).map(keepLinks).join(", ")),
		// Paso 7a: «Herramientas Herramientas de ladrón +4», «Armaduras Ligeras, Escudos», «Armas Sencillas, Espadas cortas».
		tools: lv("statblock.tools", d.tools.map((t) => (t.value !== undefined ? `${keepLinks(toolName(t.name))} ${signedValue(t.value)}` : keepLinks(toolName(t.name)))).join(", ")),
		armorProficiencies: lv("statblock.armorProficiencies", sb.armor_proficiencies.map(listName("statblock.armorProf", ARMOR_TRAINING)).map(keepLinks).join(", ")),
		// Las armas, como enlaces con su nombre en plural (1.7, paso 4); «Sencillas» y «Marciales», no (no tienen ficha).
		weaponProficiencies: lv(
			"statblock.weaponProficiencies",
			sb.weapon_proficiencies
				.map((p) => ((WEAPON_TRAINING as readonly string[]).includes(p.toLowerCase()) ? listName("statblock.weaponProf", WEAPON_TRAINING)(p) : (weaponProficiencyMark(p, equipment) ?? listName("statblock.weaponProf", WEAPON_IDS)(p))))
				.map(keepLinks)
				.join(", "),
		),
		senses: lv("statblock.senses", sensesLine(sb, d, u, option("senses", "passive"), blockOf("senses")?.passiveEmpty === true)),
		languages: lv("statblock.languages", sb.languages.map(keepLinks).join(", ")),
		// «VD 10 (PX 5900, o 7200 en su guarida)»; sin VD (o con el VD oculto), «PX 5900». En un PJ (1.10, paso 2), «Nivel 5
		// (Experiencia Por hitos)»: el nivel escrito o el de sus clases, y la experiencia escrita.
		...EMPTY_PC_FIELDS,
		challenge: sb.pc
			? pcChallenge(d, option("challenge", "cr"), option("challenge", "xp"), lv, lvParts)
			: sb.cr && option("challenge", "cr")
				? lvParts("statblock.cr", sb.cr, xp2014 ? xpAfter || undefined : xp ? `${tk("statblock.xp")} ${xp}` : undefined)
				: xp2014
					? lv("statblock.xp", xpAfter)
					: lv("statblock.xp", xp),
	};
	Object.assign(values, pcFieldValues(sb, d, opts, label, blockOf));
	const out: Partial<Record<FieldId, LabelValue>> = {};
	for (const [field, v] of Object.entries(values) as [FieldId, LabelValue | undefined][]) {
		const block = blockOf(field);
		// Vacío, con «Visible aunque esté vacío» (paso 11c.3i1, C21): su texto o «—».
		const missing = block?.hideEmpty === false ? block.ifMissing || "—" : undefined;
		if (v) out[field] = v;
		else if (missing) {
			const typeLine: Partial<Record<FieldId, string>> = { size: "statblock.sizeField", type: "statblock.typeField", typeBase: "statblock.typeField", alignment: "statblock.alignmentField" };
			// Los de PJ con otra clave (1.10, paso 4): el Nivel y la Experiencia.
			const pcKeys: Partial<Record<FieldId, string>> = { level: "statblock.pcLevel", experience: "statblock.pcXp" };
			const key = field === "challenge" ? (sb.pc ? "statblock.pcLevel" : "statblock.cr") : field === "name" ? "statblock.nameField" : (typeLine[field] ?? pcKeys[field] ?? `statblock.${field}`);
			out[field] = { label: label(key), value: missing, field: field === "challenge" ? "cr" : typeLine[field] ? "subtitle" : field };
		}
	}
	return out;
}

// ---------------------------------------------------------------- rasgos y acciones

/** «Plegable» de una entrada o de un bloque de conjuros, para dibujarla (1.10, paso 12a). */
const foldOf = (v: FoldChoice | undefined): { collapsible?: FoldMode; neverFold?: boolean } => (v === "never" ? { neverFold: true } : v ? { collapsible: v } : {});

/** Separa el paréntesis propio del nombre («Fell Glare (Fiend Only)» → «Fell Glare», «Fiend Only»). */
function splitName(name: string): { base: string; own: string } {
	const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(name);
	return m ? { base: m[1], own: m[2] } : { base: name, own: "" };
}

/** Lo que tienen en común una entrada y un bloque de conjuros para sus usos y casillas. */
type UsesFields = Pick<StatEntry, "uses" | "uses_lair" | "recovery" | "used">;

/** El periodo de los usos (1.10, paso 7b): la condición de «todos» que manda; con el corto y el largo, los dos juntos. */
type Period = RecoveryRest | "shortOrLong";
const hasAll = (list: Recovery[], rest: RecoveryRest): boolean => list.some((r) => "rest" in r && r.rest === rest && r.amount === "all");
function periodOf(list: Recovery[]): Period | undefined {
	if (hasAll(list, "short") && hasAll(list, "long")) return "shortOrLong";
	return (["day", "round", "short", "long"] as const).find((p) => hasAll(list, p));
}

/** La clave de «N/día», «N/descanso corto»…; sin periodo, ninguna («3 usos»). */
const PER_KEYS: Record<Period, string> = {
	day: "statblock.usesDay",
	round: "statblock.usesRound",
	short: "statblock.usesShort",
	long: "statblock.usesLong",
	shortOrLong: "statblock.usesShortOrLong",
};

/** «3/día», «3/descanso largo», «3, o 4 en su guarida» o, sin periodo (1.10, paso 7b: no se recupera), «3 usos». */
function usesText(e: Pick<UsesFields, "uses" | "uses_lair" | "recovery">): string {
	if (!e.uses) return "";
	const period = periodOf(e.recovery);
	const n = (count: number) => (period ? tk(PER_KEYS[period], { n: count }) : TC("statblock.usesTotal", { count }));
	const uses = n(e.uses);
	return e.uses_lair ? tk("statblock.usesLair", { uses, lair: n(e.uses_lair) }) : uses;
}

/**
 * Varias partes de un paréntesis o una etiqueta, con «; ». Lo de detrás de un punto y coma (los usos y la recuperación), en
 * minúscula; lo del principio, como está, en mayúscula (1.10, paso 11c.3d, H4): «3/día; recupera 1 tras un descanso corto».
 */
function semicolons(parts: string[]): string {
	return parts
		.filter(Boolean)
		.map((p, i) => (i ? p.charAt(0).toLowerCase() + p.slice(1) : p))
		.join("; ");
}

/**
 * Una condición como recarga: «Recarga 5–6», «Se recarga tras un descanso corto», «Recupera 1 tras un descanso largo»…
 * Con `short` (la opción «Recarga abreviada» de la plantilla, 2026-12-07), las de descanso como en el formulario:
 * «Recarga: descanso corto», «Recarga: descanso corto, 1 uso».
 */
function conditionText(r: Recovery | "shortOrLong", short: boolean): string {
	const s = short ? "Abbr" : "";
	if (r === "shortOrLong") return tk(`statblock.rechargeShortOrLong${s}`);
	if ("dice" in r) return r.dice >= 6 ? tk("statblock.recharge6") : tk("statblock.recharge", { n: r.dice });
	const rest = r.rest[0].toUpperCase() + r.rest.slice(1);
	const amount = r.amount === "all" ? "" : r.amount === "half" ? "Half" : "One";
	return tk(`statblock.recharge${rest}${amount}${s}`);
}

/**
 * Lo que añade la recuperación al periodo de los usos (1.10, paso 7b): las demás condiciones, como recargas, con la de
 * dado al final. Sin usos, todas (la casilla se recarga con ellas). El corto y el largo con todo, juntos.
 */
function recoveryExtras(list: Recovery[], uses: number | undefined, short: boolean): string[] {
	const period = uses ? periodOf(list) : undefined;
	const inPeriod = (r: Recovery) => "rest" in r && r.amount === "all" && (r.rest === period || (period === "shortOrLong" && (r.rest === "short" || r.rest === "long")));
	let rest = list.filter((r) => !inPeriod(r));
	const out: (Recovery | "shortOrLong")[] = [];
	if (hasAll(rest, "short") && hasAll(rest, "long")) {
		out.push("shortOrLong");
		rest = rest.filter((r) => !("rest" in r && r.amount === "all" && (r.rest === "short" || r.rest === "long")));
	}
	out.push(...rest.filter((r) => "rest" in r), ...rest.filter((r) => "dice" in r));
	return out.map((r) => conditionText(r, short));
}

/**
 * La recuperación debajo del nombre (1.10, paso 6; maqueta 11.1): una línea por descanso, primero la que recupera más
 * (pedido al probarlo: «Descanso largo: todos los usos» antes que «Descanso corto: la mitad»), con el largo y el corto
 * juntos si los dos recuperan todo («Descanso largo o corto: todos los usos»), y la recarga de dado al final
 * («Recarga 5–6»). Sin usos, las recargas tal cual.
 */
function recoveryLines(e: Pick<UsesFields, "uses" | "recovery">, short: boolean): string[] {
	if (!e.uses) return recoveryExtras(e.recovery, undefined, short);
	// Cuánto recupera cada descanso: 3 todo, 2 la mitad, 1 un uso.
	const ALL = 3;
	const amount = (rest: RecoveryRest) => {
		const r = e.recovery.find((x) => "rest" in x && x.rest === rest);
		return !r || !("rest" in r) ? 0 : r.amount === "all" ? ALL : r.amount === "half" ? 2 : 1;
	};
	const shortAmount = amount("short");
	const longAmount = amount("long");
	const what = (n: number) => tk(n === ALL ? "statblock.recoveryAll" : n === 2 ? "statblock.recoveryHalf" : "statblock.recoveryOne");
	const lines: { amount: number; text: string }[] = [];
	if (longAmount === ALL && shortAmount === ALL) lines.push({ amount: ALL, text: tk("statblock.recoveryLongOrShort", { what: what(ALL) }) });
	else {
		if (longAmount) lines.push({ amount: longAmount, text: tk("statblock.recoveryLong", { what: what(longAmount) }) });
		if (shortAmount) lines.push({ amount: shortAmount, text: tk("statblock.recoveryShort", { what: what(shortAmount) }) });
	}
	if (amount("day")) lines.push({ amount: ALL, text: tk("statblock.recoveryDay", { what: what(ALL) }) });
	if (amount("round")) lines.push({ amount: ALL, text: tk("statblock.recoveryRound", { what: what(ALL) }) });
	// De más a menos (`sort` es estable: a igual cantidad, en el orden de arriba).
	const out = lines.sort((a, b) => b.amount - a.amount).map((l) => l.text);
	for (const r of e.recovery) if ("dice" in r) out.push(conditionText(r, short));
	return out;
}

/**
 * El texto del origen de una entrada (maqueta 4.4): la clase, la subclase, la especie, el trasfondo o la dote. La dote,
 * por su nombre (opción A del desarrollador, al probar el paso 6: una dote puede traer dos entradas), y «Dote» si no lo
 * tiene o si la entrada se llama igual («Maestro del escudo»; sin mayúsculas, marcas ni paréntesis). Los demás, sin el dato
 * en la nota, dicen su tipo, como la dote: «Clase», «Subclase», «Especie», «Trasfondo» (G8, paso 11c.8d).
 */
export function originText(o: EntryOrigin | undefined, sb: Pick<Statblock, "classes" | "species" | "background">, entryName = ""): string {
	if (!o) return "";
	if (o.type === "feat") {
		const base = (s: string) => splitName(plainTags(s).trim().toLowerCase()).base.trim();
		const feat = plainTags(o.name ?? "").trim();
		return !feat || base(feat) === base(entryName) ? tk("statblock.originFeat") : feat;
	}
	const or = (text: string, key: "originClass" | "originSubclass" | "originSpecies" | "originBackground") => plainTags(text).trim() || tk(`statblock.${key}`);
	if (o.type === "species") return or(sb.species, "originSpecies");
	if (o.type === "background") return or(sb.background, "originBackground");
	// La subclase escrita o, sin ella, la primera de la nota que tenga (y si ninguna, su clase).
	if (o.type === "subclass") return or(o.subclass || sb.classes.find((x) => x.subclass.trim())?.subclass || sb.classes[0]?.class || "", "originSubclass");
	// La clase escrita o, sin ella, la primera de la nota (con una sola no se escribe).
	return or(o.class || sb.classes[0]?.class || "", "originClass");
}

/**
 * «***Nombre (2/día; …):***», en negrita y cursiva como en 2024 pero con dos puntos (decisión del
 * desarrollador), con el paréntesis generado y el propio del nombre juntos.
 */
function entryTitle(name: string, extra: string[]): string {
	return `***${entryHeading(name, extra)}:***`;
}

/**
 * El nombre de una entrada con su paréntesis, sin formato: «Aliento de fuego (Recarga 5–6)». Conserva las marcas de
 * enlace (1.7, paso 4: `{@weapon Espada Larga}` en el nombre de un ataque es un enlace; el dibujo las convierte).
 */
function entryHeading(name: string, extra: string[]): string {
	const { base, own } = splitName(keepLinks(name));
	const paren = semicolons([own, ...extra]);
	return `${base}${paren ? ` (${paren})` : ""}`;
}

/** El título y el texto: el primer párrafo va en la misma línea que el título. */
function entryLines(title: string, text: string): string[] {
	const body = keepLinks(text).trim();
	if (!body) return [title];
	const [first, ...rest] = body.split("\n");
	return [`${title} ${first}`, ...rest];
}

/**
 * Casillas de una entrada: una por uso (y las de la guarida, aparte) o, si no tiene usos pero sí recarga,
 * una sola. Lo gastado nunca pasa del total (si se bajaron los usos).
 */
function entryBoxes(e: StatEntry, look: UsesLook = {}): Boxes | undefined {
	return usesBoxes(e, { kind: "entry", list: e.list, index: e.index }, e.uses_display ?? look.display ?? "auto", look.countUsed);
}

/**
 * `display` (1.10, paso 7; maqueta 5.3), en las entradas y sus contadores: casillas, contador o, en automático, casillas
 * hasta 5 usos y contador desde 6 (2026-12-14, pedido por el desarrollador; antes, hasta 4). Sin él (los conjuros), casillas.
 */
function usesBoxes(e: UsesFields, ref: UseRef, display?: UsesDisplay | "auto", countUsed?: boolean): Boxes | undefined {
	const counter = (total: number) => (display === "counter" || (display === "auto" && total >= 6) ? { counter: true, ...(countUsed ? { countUsed: true } : {}) } : {});
	if (e.uses) {
		const total = Math.max(e.uses, e.uses_lair ?? 0);
		return { total, used: Math.min(e.used, total), ...(total > e.uses ? { lairFrom: e.uses } : {}), ...counter(total), ref };
	}
	if (e.recovery.length) return { total: 1, used: Math.min(e.used, 1), recharge: true, ...counter(1), ref };
	return undefined;
}

/**
 * Los contadores de una entrada (1.10, paso 7; maqueta 5.2): su nombre y sus casillas. Si todos se recuperan igual, la
 * recuperación va una vez debajo de ellos (`shared`); si no, la de cada uno: debajo de él (`below`) o en el paréntesis
 * de su nombre.
 */
function entryCounters(e: StatEntry, o: { short: boolean; below?: boolean } & UsesLook): { items: LayoutCounter[]; shared: string[] } {
	const list = e.counters ?? [];
	const lines = list.map((c) => recoveryLines(c, o.short));
	const same = lines.every((l) => l.join("\n") === lines[0].join("\n"));
	const items = list.map((c, i): LayoutCounter => {
		const own = !same && !o.below;
		const name = entryHeading(c.name, own ? [usesText(c), ...recoveryExtras(c.recovery, c.uses, o.short)] : []).trim();
		const boxes = usesBoxes(c, { kind: "counter", list: e.list, index: e.index, counter: c.index }, c.uses_display ?? o.display ?? "auto", o.countUsed);
		return { name, ...(boxes ? { boxes } : {}), ...(!same && o.below && lines[i].length ? { recovery: lines[i] } : {}), bare: { name: entryHeading(c.name, []).trim(), recovery: lines[i] }, ...(c.break ? { break: true } : {}) };
	});
	return { items, shared: same ? (lines[0] ?? []) : [] };
}

/**
 * Las opciones de clase de una entrada (1.10, paso 8; maqueta 5.4): las elegidas o, con `all`, todas. Sin ninguna que
 * ver, nada. La cuenta va en el título solo con máximo: «Maniobras (3/3)».
 */
function entryOptions(e: StatEntry, o: { short: boolean; below?: boolean; optionsShow?: "all" | "folded"; optionsLook?: OptionsLook; optionsUnchosen?: "folded" | "names"; optionsList?: boolean; optionsUnchosenList?: boolean; optionsCards?: boolean; optionsUnchosenCards?: boolean } & UsesLook): LayoutOptions | undefined {
	const list = e.options;
	if (!list) return undefined;
	const shown = list.items.filter((x) => o.optionsShow || x.chosen);
	if (!shown.length) return undefined;
	const chosen = list.items.filter((x) => x.chosen).length;
	const title = keepLinks(list.title) || tk("statblock.optionsTitle");
	const items = shown.map((x): LayoutOption => {
		const recovery = o.below ? recoveryLines(x, o.short) : [];
		const name = entryHeading(x.name, o.below ? [] : [usesText(x), ...recoveryExtras(x.recovery, x.uses, o.short)]).trim();
		const boxes = usesBoxes(x, { kind: "option", list: e.list, index: e.index, option: x.index }, x.uses_display ?? o.display ?? "auto", o.countUsed);
		const text = keepLinks(x.text).trim();
		const ref: MarkRef = { kind: "option", list: e.list, entry: e.index, option: x.index };
		return { name, text: text ? hardBreaks(text.split("\n")) : "", chosen: x.chosen, ...(boxes ? { boxes } : {}), ...(recovery.length ? { recovery } : {}), ref };
	});
	return { title: list.max ? `${title} (${chosen}/${list.max})` : title, ...(list.max ? { count: { marked: chosen, max: list.max } } : {}), look: o.optionsLook ?? "open", items, ...(o.optionsShow === "folded" ? { rest: true } : {}), ...(o.optionsShow && o.optionsUnchosen ? { unchosenLook: o.optionsUnchosen } : {}), ...(o.optionsList ? { list: true } : {}), ...((o.optionsUnchosen ? o.optionsUnchosenList : o.optionsList) ? { unchosenList: true } : {}), ...cards(o) };
}

/**
 * «Opciones en tarjetas» y «Opciones sin elegir en tarjetas» (maqueta de las opciones en la hoja, T1–T4): las elegidas,
 * desplegadas o plegadas; las sin elegir, con su forma «Plegadas» o, con «Como las elegidas», como las elegidas.
 */
function cards(o: { optionsShow?: "all" | "folded"; optionsLook?: OptionsLook; optionsUnchosen?: "folded" | "names"; optionsCards?: boolean; optionsUnchosenCards?: boolean }): Pick<LayoutOptions, "cards" | "unchosenCards"> {
	const chosen = !!o.optionsCards && o.optionsLook !== "names";
	const unchosen = !!o.optionsShow && (o.optionsUnchosen ? o.optionsUnchosen === "folded" && !!o.optionsUnchosenCards : chosen);
	return { ...(chosen ? { cards: true } : {}), ...(unchosen ? { unchosenCards: true } : {}) };
}

/** Las opciones de una entrada para la fila de «Datos en grande» (paso 11c.7b; `LayoutEntry.optionsData`). */
function optionsDataOf(list: EntryOptions): NonNullable<LayoutEntry["optionsData"]> {
	return {
		label: keepLinks(list.title) || tk("statblock.optionsTitle"),
		chosen: list.items.filter((x) => x.chosen).length,
		...(list.max ? { max: list.max } : {}),
		...(list.data_row ? { row: list.data_row } : {}),
		...(list.break ? { break: true } : {}),
	};
}

/**
 * Una entrada. `below` (1.10, paso 6): los usos y la recuperación debajo del nombre (`recovery`), que va solo, en su
 * línea y sin los dos puntos. `origin`: el texto de su origen, si la plantilla lo muestra.
 */
function entryBlock(e: StatEntry, o: { short: boolean; below?: boolean; origin?: string; inline?: boolean; optionsShow?: "all" | "folded"; optionsLook?: OptionsLook; optionsUnchosen?: "folded" | "names"; optionsList?: boolean; optionsUnchosenList?: boolean; optionsCards?: boolean; optionsUnchosenCards?: boolean } & UsesLook): LayoutEntry {
	const boxes = entryBoxes(e, o);
	const options = entryOptions(e, o);
	// Sin nombre (y sin usos ni recarga, que van en el paréntesis del nombre): solo el texto. En las
	// acciones de guarida, como en el libro, en viñeta.
	const plain = !e.name.trim() && !boxes;
	const text = keepLinks(e.text).trim();
	const recovery = o.below && !plain ? recoveryLines(e, o.short) : [];
	const extra = recovery.length ? [] : [usesText(e), ...recoveryExtras(e.recovery, e.uses, o.short)];
	const body = text ? text.split("\n") : [];
	// Con contadores (1.10, paso 7), el nombre va solo en su línea: los contadores van entre él y el texto.
	const { items: counters, shared } = entryCounters(e, o);
	// Los datos en línea (1.10, paso 7c), como los contadores: el nombre solo en su línea y ellos entre él y el texto.
	const inline = o.inline === true && !!e.highlights?.length;
	const markdown = plain
		? e.kind === "lair_actions"
			? `- ${text}`
			: text
		: recovery.length
			? [`***${entryHeading(e.name, [])}***`, hardBreaks(body)].filter(Boolean).join("\n\n")
			: counters.length || inline
				? [entryTitle(e.name, extra), hardBreaks(body)].filter(Boolean).join("\n\n")
				: hardBreaks(entryLines(entryTitle(e.name, extra), e.text));
	const name = plain ? undefined : entryHeading(e.name || "", extra);
	const kind = e.kind ? { kind: { id: e.kind, title: tk(`statblock.section.${e.kind}`) } } : {};
	return {
		target: `entry:${e.list}:${e.index}`,
		...kind,
		markdown,
		...(name ? { name } : {}),
		body: hardBreaks(body),
		...(boxes ? { boxes } : {}),
		...(name ? foldOf(e.collapsible) : {}),
		...(o.origin ? { origin: o.origin } : {}),
		...(recovery.length ? { recovery } : {}),
		...(counters.length ? { counters } : {}),
		...(shared.length ? { countersRecovery: shared } : {}),
		...(e.highlights?.length ? { highlights: e.highlights.map((h) => ({ label: keepLinks(h.label), value: keepLinks(h.value), ...(h.break ? { break: true } : {}) })) } : {}),
		...(e.options ? { optionsData: optionsDataOf(e.options) } : {}),
		...(inline ? { inlineHighlights: true } : {}),
		...(boxes && !plain ? { bare: { name: entryHeading(e.name, []), recovery: recoveryLines(e, o.short) } } : {}),
		...(options ? { options } : {}),
	};
}

/**
 * Un conjuro de una lista: su nombre y, si la tiene, la nota de detrás («{@spell Invisibility} (self only)»,
 * «{@spell Mage Armor}*»). La nota conserva sus espacios iniciales («*» va pegado, « (…)» con espacio) y sus
 * marcas de enlace. Sin marca al principio (escritos a mano antes del 2026-11-26), el nombre es lo que va antes
 * del primer «(» o «*».
 */
export function splitSpellItem(item: string): { name: string; note: string } {
	const s = item.trim();
	const tag = /^\{@\w+\s+[^{}]*\}/.exec(s);
	// Sin marca: hasta el primer «(» o «*», con los espacios de antes en la nota.
	const at = s.search(/[*(]/);
	const cut = tag ? tag[0].length : at > 0 ? s.slice(0, at).trimEnd().length : s.length;
	return { name: plainTags(s.slice(0, cut)).trim(), note: keepLinks(s.slice(cut)).trimEnd() };
}

/**
 * Lo que se escribe en una lista de conjuros del formulario, para guardarlo (pedido del desarrollador,
 * 2026-11-26): el nombre va en una marca de conjuro y la nota de detrás («(…)» o «*») queda fuera
 * («Armadura de Mago (antes del combate)» → «{@spell Armadura de Mago} (antes del combate)»). Si ya lleva
 * alguna marca `{@`, se guarda tal cual: así se puede escribir cualquier otra cosa.
 */
export function spellItemFromInput(text: string): string {
	const t = text.trim();
	if (!t || t.includes("{@")) return t;
	const at = t.search(/[*(]/);
	const name = (at < 0 ? t : t.slice(0, at)).trim();
	if (!name) return t;
	const rest = at < 0 ? "" : t.slice(at).trim();
	return `{@spell ${name}}${rest ? (rest.startsWith("*") ? rest : ` ${rest}`) : ""}`;
}

/** Cómo se ve un conjuro de una lista en el formulario: sin marcas («Armadura de Mago (antes del combate)»). */
export function spellItemLabel(item: string): string {
	const { name, note } = splitSpellItem(item);
	return `${name}${plainTags(note)}`;
}

/**
 * Un conjuro de una lista para la maqueta: nombre, su marca de conjuro si empieza por una (el enlace, 1.8, paso 6) y,
 * si la tiene, su nota.
 */
export const spellEntry = (s: string): { name: string; link?: string; note?: string } => {
	const { name, note } = splitSpellItem(s);
	const link = /^\{@spell\s+[^{}]*\}/i.exec(s.trim())?.[0];
	return { name, ...(link ? { link } : {}), ...(note ? { note } : {}) };
};

/**
 * La etiqueta de una lista de conjuros (paso 7a): «A voluntad», «1/día cada uno», «3/descanso corto», con su recarga
 * detrás («3/día; recupera 1 tras un descanso corto») o solo la recarga.
 */
function perDayLabel(p: SpellsPerDay, short: boolean): string {
	if (p.will) return tk("statblock.atWill");
	const uses = usesText(p);
	return semicolons([uses && p.each ? tk("statblock.usesEach", { uses }) : uses, ...recoveryExtras(p.recovery, p.uses, short)]);
}

/**
 * La etiqueta de un nivel: «Trucos», «Nivel 3», «Nivel 3 (2 espacios)» y, desde el paso 7a, con el periodo si no es el
 * descanso largo y la recarga: «Nivel 5 (2 espacios por descanso corto; recupera la mitad tras un descanso corto)».
 * `noCount` (1.10, paso 5): sin el número de espacios («Nivel 5 (por descanso corto; …)»).
 */
function levelLabel(l: SpellLevel, short: boolean, noCount = false): string {
	if (l.level === 0) return tk("statblock.cantrips");
	// El descanso largo es lo normal en los espacios: no se escribe (1.10, paso 7b: tampoco sin recuperación).
	const period = l.slots ? periodOf(l.recovery) : undefined;
	const per = period && period !== "long" ? tk(`statblock.slotsPer.${period}`) : "";
	const extras = recoveryExtras(l.recovery, l.slots, short);
	const count = noCount ? undefined : l.slots;
	if (!per && !extras.length) return count !== undefined ? TC("statblock.levelSlots", { level: l.level, count }) : tk("statblock.level", { level: l.level });
	const slots = count !== undefined ? `${TC("statblock.slots", { count })}${per ? ` ${per}` : ""}` : noCount && l.slots !== undefined ? per : "";
	const parts = semicolons([slots, ...extras]);
	return parts ? tk("statblock.levelWith", { level: l.level, parts }) : tk("statblock.level", { level: l.level });
}

/**
 * Las casillas de una lista o un nivel de conjuros según su «Mostrar como» (o el de la plantilla): en contador, con
 * «contador» o, en automático, desde 6 (como las entradas). Una recarga, siempre en su casilla.
 */
function shownAs(boxes: Boxes | undefined, display: UsesDisplay | "auto", look: UsesLook): Boxes | undefined {
	if (!boxes || boxes.recharge) return boxes;
	const counter = display === "counter" || (display === "auto" && boxes.total >= 6);
	return counter ? { ...boxes, counter: true, ...(look.countUsed ? { countUsed: true } : {}) } : boxes;
}

/** Casillas de una lista: los usos o, sin ellos y con recarga, una («gastada»). */
function listBoxes(uses: number | undefined, recovery: Recovery[], used: number, ref: UseRef): Boxes | undefined {
	if (uses) return { total: uses, used: Math.min(used, uses), ref };
	if (recovery.length) return { total: 1, used: Math.min(used, 1), recharge: true, ref };
	return undefined;
}

/** Lo preparado del conjuro `k` de un nivel de un PJ (1.10, paso 9): su estado y, si no es de los siempre preparados, dónde se cambia. */
function spellMark(b: SpellcastingBlock, l: SpellLevel, k: number): { state?: SpellState; prep?: SpellPrep } {
	const m = l.marks[k];
	if (!m) return {};
	const state: SpellState = m.always ? "always" : m.prepared ? "prepared" : "unprepared";
	// Los siempre preparados no se cambian desde la hoja.
	return m.always ? { state } : { state, prep: { ref: { kind: "spell", block: b.index, level: l.index, spell: m.index }, cantrip: l.level === 0 } };
}

/** ¿Tiene la plantilla una «Tabla de conjuros» (1.10, paso 11a)? */
const hasSpellTable = (blocks: readonly Block[]): boolean => blocks.some((b) => b.type === "spellTable" || hasSpellTable(innerBlocks(b)));

/**
 * Los niveles de la «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4): los conjuros de cada nivel de todos los bloques de
 * lanzamiento, juntos por su número y en orden; cada uno con lo preparado (en un PJ) y los datos de su nota. Las listas al
 * día no van (la tabla es de los niveles).
 */
function spellTableLevels(sb: Statblock, d: Derived, template: StatblockTemplate, row: StatblockOptions["spellRow"]): SpellTableLevel[] {
	const level = typeof d.level === "number" ? d.level : undefined;
	const levels = new Map<number, SpellTableLevel>();
	for (const b of sb.spellcasting) {
		// El origen del bloque (paso 11c.7e; maqueta del 11c.7, §8), para la columna «Origen».
		const origin = b.origin ? originText(b.origin, sb, b.name) : "";
		for (const l of b.levels) {
			let t = levels.get(l.level);
			if (!t) {
				const label = l.level === 0 ? tk("statblock.cantrips") : tk("statblock.spellTable.level", { level: l.level });
				levels.set(l.level, (t = { level: l.level, label, target: `spell:${b.index}:level:${l.index}`, rows: [] }));
			}
			const rows = t.rows;
			l.spells.forEach((s, k) => {
				const e = spellEntry(s);
				const data = row?.(...spellRef(e), template, level);
				rows.push({ ...e, ...(sb.pc ? spellMark(b, l, k) : {}), ...(data ? { data } : {}), ...(origin ? { origin } : {}) });
			});
		}
	}
	return [...levels.values()].filter((t) => t.rows.length).sort((a, b) => a.level - b.level);
}

/** El nombre y el libro de un conjuro de una lista: los de su enlace o, sin enlace, el nombre escrito. */
function spellRef(e: { name: string; link?: string }): [name: string, source: string | undefined] {
	const tag = e.link ? /^\{@spell\s+([^{}]*)\}/i.exec(e.link)?.[1].split("|").map((x) => x.trim()) : undefined;
	return [tag?.[0] || plainTags(e.name).trim(), tag?.[2] || undefined];
}

/** Los bloques «Tabla de armas» de la plantilla (1.10, paso 11b). */
const weaponTables = (blocks: readonly Block[]): WeaponTableBlock[] => blocks.flatMap((b) => (b.type === "weaponTable" ? [b] : weaponTables(innerBlocks(b))));

/** El nombre de un tipo de daño fuera de las frases: «perforante», «fuego» (en las frases, «de fuego»; 1.11, punto 5.21); uno propio, tal cual. */
const damageTypeName = (t: string): string => (known(DAMAGE_TYPES, t) ? tk(`sbAttack.dtypeShort.${t.toLowerCase()}`) : t);

/** Los trozos de una tabla con su límite de tipos escritos (`MaxTypes`): con más, «1d8 a elegir», con la lista al pasar el ratón. */
export const limitTypes = (pieces: readonly DamagePiece[], max: MaxTypes = DEFAULT_MAX_TYPES): DamagePiece[] =>
	pieces.flatMap((p) => (!p.choice ? [p] : max === "all" || p.choice.types <= max ? p.choice.pieces : [p.choice.short]));

/**
 * Los dados y el tipo de una parte del daño, en trozos con su color: «1d8 + 3 radiante o necrótico». `tail`, lo que sube,
 * detrás: con un tipo, de su color; con varios, sin color (no es solo del último). Con `table`, varios tipos van en un trozo
 * con `choice`: cada tabla los escribe o dice «a elegir» según su límite (`limitTypes`).
 */
export function damageWithType(roll: string, type: DamageType | undefined, tail = "", table = false): DamagePiece[] {
	const types = damageTypesOf(type);
	const names = types.map(damageTypeName);
	const joined = listOr(names);
	const text = (x: string) => [roll, x, tail].filter(Boolean).join(" ");
	if (types.length < 2) return typePieces(text(joined), joined, names, types);
	const pieces = [...typePieces([roll, joined].filter(Boolean).join(" "), joined, names, types), ...(tail ? [{ text: ` ${tail}` }] : [])];
	if (!table) return pieces;
	return [{ text: text(joined), choice: { types: types.length, pieces, short: { text: text(tk("statblock.damageChoice")), title: capitalize(joined) } } }];
}

/** Lo que une las partes del daño y de la curación en las tablas de armas y de conjuros (1.11): más corto que el «más» de las frases y de la ficha. */
export const TABLE_PLUS = " + ";

/**
 * El daño de una fila de la tabla de armas (maqueta 15.3): cada parte, los dados con lo que se suma y su tipo, con su color;
 * las partes unidas por «+» (`TABLE_PLUS`) y las opciones por «o». En una opción, el tipo que repite el de la anterior no se escribe, y su
 * texto va detrás: «1d6 + 3 perforante o 1d8 + 3 a dos manos».
 */
function rowDamage(options: { dice: string; type?: DamageType; text?: string }[][]): WeaponTableRow["damage"] {
	const or = ` ${tk("spell.or")} `;
	return options.flatMap((parts, i) => [
		...(i ? [{ text: or }] : []),
		...parts.flatMap((p, j) => {
			const repeated = i > 0 && p.type !== undefined && String(options[i - 1][j]?.type) === String(p.type);
			const pieces: DamagePiece[] = repeated
				? [{ text: p.dice, damage: damageOfType(damageTypesOf(p.type)[0]) }]
				: damageWithType(p.dice, p.type, "", true);
			// El texto de detrás («a dos manos»), sin color, como en las frases (1.11, al probar el 1a).
			return [...(j ? [{ text: TABLE_PLUS }] : []), ...pieces, ...(p.text ? [{ text: ` ${p.text}` }] : [])];
		}),
	]);
}

/**
 * Las «Notas» de una fila de la tabla de armas (1.10, paso 11c.3h2; aprobado el 2026-12-17), en este orden: el texto de
 * antes, el bonificador alternativo («o +6 con shillelagh»), el alcance o el rango si ninguna propiedad lo da (el alcance de
 * 5 pies, no, si la plantilla lo oculta), los objetivos si no es uno solo, la salvación o prueba tras el impacto en corto
 * («CD 13 Fuerza»), «Y además», las propiedades y el texto de la entrada. Cada una, con su clave: la tabla oculta las que su
 * bloque no quiere (`WeaponTableBlock.hideNotes`).
 */
function weaponNotes(a: AttackRoll, weaponProps: string[], properties: string, text: string, ctx: PhraseContext): WeaponTableRow["notes"] {
	const out: WeaponTableRow["notes"] = [];
	const add = (key: WeaponNote, value: string | undefined) => {
		if (value?.trim()) out.push({ key, text: value.trim() });
	};
	add("before", a.before && keepLinks(a.before));
	if (a.to_hit_alt) add("altBonus", tk("statblock.weaponTable.altBonus", { bonus: signed(altBonus(a.to_hit_alt, a, ctx)), text: a.to_hit_alt.text }).trim());
	if (!weaponProps.some((x) => DISTANCE_PROPERTIES.includes(x))) add("distance", attackDistance(a, ctx));
	if (a.targets && !singleTarget(a.targets)) add("targets", targetsText(a.targets, ctx));
	if (a.save) {
		const dc = saveDc(a.save, ctx);
		const what = orList(a.save.checks.map((c) => checkLabel(c)), ctx);
		add("save", dc !== undefined ? tk("statblock.weaponTable.save", { dc: tk("sbAttack.dc", { dc }), what }) : what);
	}
	// En la frase va pegado al daño («, y el objetivo…»); aquí va suelto: sin esa puntuación (F9 del 14b).
	add("and", a.and && keepLinks(a.and).replace(/^[\s,;:.]+/, ""));
	add("properties", properties);
	add("text", text);
	return out;
}

/** Los textos de «a dos manos» en los dos idiomas (sin mayúsculas): marcan el daño de Versátil en el ataque. */
const TWO_HANDS = new Set(translationsOf("statblock.twoHands").map((x) => x.trim().toLowerCase()));

/**
 * El detalle de una propiedad en la tabla de armas (paso 11c.7a, pedido al probarlo): del ataque y, sin el dato en él, del
 * arma (si la tiene). Munición y Arrojadiza, el rango del ataque («150/600»; la munición, del arma); Versátil, el dado de
 * su daño «a dos manos» (buscado por el texto, no por el orden: con más daños alternativos, el que lo lleva); A dos
 * manos («salvo montado»), del arma.
 */
function attackPropertyDetail(a: AttackRoll, w: Weapon | undefined, p: string): string | null {
	const fromWeapon = w?.properties.includes(p) ? weaponPropertyDetail(w, p, (r) => r, true) : null;
	if (p === "ammunition" || p === "thrown") {
		const range = attackRange(a);
		if (!range) return fromWeapon;
		return [range, p === "ammunition" && w?.ammo ? ammoName(w.ammo) : ""].filter(Boolean).join("; ");
	}
	if (p === "versatile") {
		const dice = a.damage.flatMap((o) => o.parts).find((x) => x.dice && TWO_HANDS.has((x.text ?? "").trim().toLowerCase()))?.dice;
		return dice?.trim() || fromWeapon;
	}
	return fromWeapon;
}

/** El rango del ataque, sin el alcance («5, 20/60» → «20/60»), como lo lee `attackDistance`; en uno cuerpo a cuerpo, nada. */
function attackRange(a: AttackRoll): string | undefined {
	if (!a.range || a.kind === "melee") return undefined;
	const parts = a.range.split(",").map((x) => x.trim()).filter(Boolean);
	if (a.kind === "ranged") return parts[parts.length - 1];
	return parts.length === 2 ? parts[1] : parts.find((x) => x.includes("/"));
}

/** Las propiedades que ya dan la distancia del arma (alcance o rango), en la tabla de armas. */
const DISTANCE_PROPERTIES = ["reach", "thrown", "ammunition"];

/** Una característica («Fuerza»), una habilidad («Atletismo») u otro texto, tal cual. */
export function checkLabel(c: string): string {
	if ((ABILITIES as readonly string[]).includes(c)) return tk(`sbAttack.ability.${c}`);
	return c in SKILLS ? tk(`statblock.skill.${c}`) : c;
}

/** Los nombres del ataque sin armas (en los dos idiomas, sin mayúsculas): va siempre en la «Tabla de armas». */
const UNARMED_NAMES = new Set(["golpe sin armas", "ataque sin armas", "unarmed strike"]);
/** ¿Es la entrada el ataque sin armas: de Acciones, con ataque y con uno de sus nombres? */
const isUnarmed = (e: Pick<StatEntry, "name" | "kind" | "attack">): boolean => !!e.attack && e.kind === "actions" && UNARMED_NAMES.has(plainTags(e.name).trim().toLowerCase());

/**
 * «En la tabla de armas» sin cambiar (1.10, paso 11c.7a): las entradas con ataque cuyo nombre es un arma y el Golpe sin
 * armas. El formulario la usa para la casilla y para guardar solo lo que se cambia.
 */
export const attackInTableByDefault = (e: Pick<StatEntry, "name" | "kind" | "attack">, equipment: EquipmentCatalog): boolean => !!e.attack && (!!markedWeapon(e.name, equipment) || isUnarmed(e));

/** ¿Va el ataque de la entrada en la tabla de armas? Lo marcado en el ataque y, sin marcar, `attackInTableByDefault`. */
const attackInTable = (e: Pick<StatEntry, "name" | "kind" | "attack">, equipment: EquipmentCatalog): boolean => !!e.attack && (e.attack.weapon_table ?? attackInTableByDefault(e, equipment));

/**
 * Las filas de la «Tabla de armas» (1.10, paso 11b; maqueta 15.3), de lo escrito (`sb`, con los nombres ya puestos y sin las
 * frases): las entradas con ataque marcadas «En la tabla de armas» (desde el 11c.7a; sin marcar, las armas y el Golpe sin
 * armas), en su orden (las que son un arma, `weapon`; las demás, `other`), y los trucos con tirada de ataque de los bloques
 * de conjuros (`cantrip`; en un PJ, los conocidos), con el bonificador de su bloque y el daño de su nota subido por el nivel.
 * Las notas: las propiedades del ataque (o, sin ellas, las visibles del arma) con su detalle corto y el texto de la entrada.
 */
function weaponTableRows(sb: Statblock, d: Derived, template: StatblockTemplate, equipment: EquipmentCatalog, spellRow: StatblockOptions["spellRow"]): WeaponTableRow[] {
	const ctx = phraseContext(sb, d.pbNum, unitsOf(template), template.hideMeleeReach === true, template.attackPhrases === "weapon");
	const props = new Map(allProperties(equipment).map((r) => [r.id, r]));
	const masteries = allMasteries(equipment, { includeHidden: true });
	const rows: WeaponTableRow[] = [];
	for (const e of sb.entries) {
		const a = e.attack;
		if (!a) continue;
		if (!attackInTable(e, equipment)) continue;
		const marked = markedWeapon(e.name, equipment);
		const w = marked?.weapon;
		const attackMod = abilityModOf(ctx, a.ability);
		const damage = rowDamage(a.damage.map((o) => o.parts.map((p) => ({ dice: partDice(p, attackMod), type: p.type, text: p.text }))));
		// Las del ataque (paso 11c.7a) o las del arma; el detalle («(20/60)», «(1d8)»), del ataque y, sin él, del arma.
		const own = a.properties;
		const ids = own ?? (w?.properties ?? []).filter((p) => props.has(p));
		const properties = ids
			.map((p) => {
				if (!props.has(p)) return keepLinks(p);
				const detail = attackPropertyDetail(a, w, p);
				return `{@property ${p}|${props.get(p)?.name ?? p}}${detail ? ` (${detail})` : ""}`;
			})
			.join(", ");
		rows.push({
			kind: w ? "weapon" : isUnarmed(e) ? "unarmed" : "other",
			name: e.name,
			target: `entry:${e.list}:${e.index}`,
			bonus: signed(attackBonus(a, ctx)),
			damage,
			notes: weaponNotes(a, ids, properties, keepLinks(e.text).trim(), ctx),
			// La maestría del ataque (paso 11c.3h2): en un PJ, con «Preparada» (● / ○); en una criatura, sin símbolo.
			...(a.mastery ? { mastery: { link: masteryLinks(a.mastery, masteries), ...(sb.pc ? { on: a.mastery_ready === true } : {}), ref: { kind: "mastery", list: e.list, entry: e.index } } } : {}),
		});
	}
	if (!spellRow) return rows;
	// Un bloque sin característica (p. ej. la lista de conjuros de un PJ) usa la del primero que la tenga, con su ataque.
	const main = sb.spellcasting.find((x) => x.ability);
	const seen = new Set<string>();
	for (const b of sb.spellcasting) {
		const from = b.ability ? b : main;
		const abilityMod = from?.ability ? d.mods[from.ability] : undefined;
		const bonus = b.attack ?? from?.attack ?? (abilityMod !== undefined && d.pbNum !== undefined ? d.pbNum + abilityMod : undefined);
		for (const l of b.levels.filter((x) => x.level === 0))
			l.spells.forEach((s, k) => {
				if (sb.pc && spellMark(b, l, k).state === "unprepared") return;
				const e = spellEntry(s);
				const data = spellRow(...spellRef(e), template, typeof d.level === "number" ? d.level : undefined);
				if (!data?.attack) return;
				const damage = rowDamage(
					data.attack.damage.map((parts) =>
						parts.map((p) => {
							const extra = (p.mod ? (abilityMod ?? 0) : 0) + (p.bonus ?? 0);
							const dice = p.dice ?? "";
							const roll = [dice, extra ? `${extra < 0 ? "−" : "+"} ${Math.abs(extra)}` : ""].filter(Boolean).join(" ") || String(extra);
							return { dice: p.count ? `${p.count} × ${extra && dice ? `(${roll})` : roll}` : roll, type: p.type };
						}),
					),
				);
				const row: WeaponTableRow = {
					kind: "cantrip",
					name: e.link ?? e.name,
					target: `spell:${b.index}:level:${l.index}`,
					bonus: bonus !== undefined ? signed(bonus) : "—",
					damage,
					notes: data.range ? [{ key: "distance", text: tk("statblock.weaponTable.range", { range: data.range }) }] : [],
				};
				// El mismo truco en dos bloques (el preparado y la lista) va una vez.
				const key = JSON.stringify([row.name, row.bonus, row.damage]);
				if (seen.has(key)) return;
				seen.add(key);
				rows.push(row);
			});
	}
	return rows;
}

/** Las cuentas de un bloque de un PJ (1.10, paso 9): solo las que tienen su máximo escrito. Los siempre preparados no cuentan. */
function spellCounts(b: SpellcastingBlock): SpellCount[] {
	const marked = (cantrips: boolean) => b.levels.filter((l) => (l.level === 0) === cantrips).reduce((n, l) => n + l.marks.filter((m) => m.prepared && !m.always).length, 0);
	return [
		...(b.cantrips_max ? [{ kind: "cantrips" as const, label: tk("statblock.cantripsKnown"), marked: marked(true), max: b.cantrips_max }] : []),
		...(b.prepared_max ? [{ kind: "prepared" as const, label: tk("statblock.spellsPrepared"), marked: marked(false), max: b.prepared_max }] : []),
	];
}

/**
 * Un bloque de conjuros. `showStats`: si muestra la CD y el ataque calculados (paso 7a: solo el primer bloque con su
 * característica; los escritos, siempre).
 */
function spellcastingBlock(b: SpellcastingBlock, d: Derived, showStats: boolean, short: boolean, pc = false, look: UsesLook & { below?: boolean } = {}): LayoutEntry {
	// Usos y recarga del bloque entero («Protective Magic (3/día)»), con sus casillas tras el nombre. Con «Usos y recuperación:
	// Debajo» (1.10, paso 11c.3i2, C14), como en las demás entradas: el nombre solo y la recuperación en su línea, debajo.
	const blockName = b.name || tk("statblock.spellcastingName");
	const own = [usesText(b), ...recoveryExtras(b.recovery, b.uses, short)];
	const recovery = look.below && own.some(Boolean) ? recoveryLines(b, short) : [];
	const extra = recovery.length ? [] : own;
	const bodyText = keepLinks(b.text).trim();
	const markdown = recovery.length
		? [`***${entryHeading(blockName, [])}***`, hardBreaks(bodyText ? bodyText.split("\n") : [])].filter(Boolean).join("\n\n")
		: hardBreaks(entryLines(entryTitle(blockName, extra), b.text));
	// «Mostrar como» del bloque y de sus listas (1.10, paso 11c.3g; F9), como el de los niveles y las entradas.
	const boxes = usesBoxes(b, { kind: "block", block: b.index }, b.uses_display ?? look.display ?? "auto", look.countUsed);
	const mod = b.ability ? d.mods[b.ability] : undefined;
	// «CD de salvación de conjuros 14 | Bonificador de ataque con conjuros +6», como CA e Iniciativa. Lo escrito manda.
	const auto = (showStats || b.dc !== undefined || b.attack !== undefined) && mod !== undefined && d.pbNum !== undefined;
	const dc = b.dc ?? (auto ? 8 + (d.pbNum as number) + mod : undefined);
	const attack = b.attack ?? (auto ? (d.pbNum as number) + mod : undefined);
	const statList: LabelValue[] = [
		...(dc !== undefined ? [{ label: tk("statblock.spellSaveDc"), value: String(dc) }] : []),
		...(attack !== undefined ? [{ label: tk("statblock.spellAttack"), value: signed(attack) }] : []),
	];
	const stats = statList.length ? statList : undefined;
	const lines: SpellLine[] = [];
	const target = `spell:${b.index}`;
	// La «A voluntad» de antes del paso 7a (posición -1) pasa a ser la primera lista al guardar desde el formulario, y las
	// demás bajan una posición: el clic en la vista previa lleva a donde estarán.
	const shift = b.per_day.some((p) => p.index < 0) ? 1 : 0;
	for (const p of b.per_day) {
		const lineTarget = `${target}:perDay:${p.index + shift}`;
		const label = perDayLabel(p, short);
		if (p.will) {
			lines.push({ target: lineTarget, label, spells: p.spells.map(spellEntry) });
			continue;
		}
		const ref = { kind: "perDay" as const, block: b.index, index: p.index };
		if (p.each)
			lines.push({
				target: lineTarget,
				label,
				spells: p.spells.map((s) => {
					const e = spellEntry(s);
					const spellBoxes = shownAs(listBoxes(p.uses, p.recovery, p.usedEach[e.name] ?? 0, { ...ref, spell: e.name }), p.uses_display ?? look.display ?? "auto", look);
					return { ...e, ...(spellBoxes ? { boxes: spellBoxes } : {}) };
				}),
			});
		else {
			const listBox = shownAs(listBoxes(p.uses, p.recovery, p.used, ref), p.uses_display ?? look.display ?? "auto", look);
			lines.push({ target: lineTarget, label, spells: p.spells.map(spellEntry), ...(listBox ? { boxes: listBox } : {}) });
		}
	}
	for (const l of b.levels) {
		const listed = l.level > 0 ? listBoxes(l.slots, l.recovery, l.used, { kind: "level" as const, block: b.index, index: l.index }) : undefined;
		// «Mostrar como» del nivel o, sin él, «Usos» de la plantilla (1.10, paso 9b; maqueta 6.5): en contador.
		const slots = shownAs(listed, l.uses_display ?? look.display ?? "auto", look);
		const label = levelLabel(l, short);
		// Sin el número, solo si hay casillas que lo digan.
		const bareLabel = slots && l.slots ? levelLabel(l, short, true) : undefined;
		// En un PJ (1.10, paso 9), cada conjuro con lo que tiene preparado.
		const spells = l.spells.map((s, k) => ({ ...spellEntry(s), ...(pc ? spellMark(b, l, k) : {}) }));
		// La recuperación, si la etiqueta la dice (paso 11c.7e, al probarlo).
		const recovery = l.slots && levelLabel(l, short, true) !== tk("statblock.level", { level: l.level }) ? recoveryLines({ uses: l.slots, recovery: l.recovery }, short) : [];
		const plain = l.level > 0 ? tk("statblock.level", { level: l.level }) : label;
		lines.push({ target: `${target}:level:${l.index}`, level: true, num: l.level, label, ...(bareLabel && bareLabel !== label ? { bareLabel } : {}), ...(plain !== label ? { plainLabel: plain } : {}), spells, ...(slots ? { boxes: slots } : {}), ...(recovery.length ? { recovery } : {}) });
	}
	const slotsRecovery = slotRecoveryLines(b.levels, short);
	const footer = keepLinks(b.footer).trim();
	const counts = pc ? spellCounts(b) : [];
	const name = entryHeading(blockName, extra);
	// Plegable, hace falta: es lo que se pulsa.
	const defaultName = !b.name.trim() && !own.some(Boolean) && !foldOf(b.collapsible).collapsible;
	// Para la tarjeta (1.10, paso 9b): la característica con su nombre entero, y la CD y el ataque sin etiqueta.
	const card = {
		...(b.ability ? { ability: tk(`sbAttack.ability.${b.ability}`) } : {}),
		...(dc !== undefined ? { dc: String(dc) } : {}),
		...(attack !== undefined ? { attack: signed(attack) } : {}),
	};
	return {
		target,
		markdown,
		name,
		...(defaultName ? { defaultName } : {}),
		...foldOf(b.collapsible),
		body: hardBreaks(bodyText ? bodyText.split("\n") : []),
		...(boxes ? { boxes } : {}),
		...(recovery.length ? { recovery } : {}),
		spell: { ...(stats ? { stats } : {}), lines, ...(footer ? { footer } : {}), ...(counts.length ? { counts } : {}), ...card, ...(slotsRecovery.length ? { slotsRecovery } : {}) },
	};
}

/**
 * «Recuperación de los espacios: Debajo del título» (paso 11c.7e, al probarlo): la de los niveles con espacios (los que van
 * aparte en la tarjeta), también el descanso largo. Si todos se recuperan igual, sus líneas una vez; si no, una línea por
 * cada recuperación distinta, con sus niveles delante, como los contadores con recuperaciones distintas.
 */
function slotRecoveryLines(levels: SpellcastingBlock["levels"], short: boolean): string[] {
	const groups = new Map<string, { levels: number[]; lines: string[] }>();
	const withSlots = levels.filter((l) => l.level > 0 && l.slots);
	for (const l of withSlots) {
		const lines = recoveryLines({ uses: l.slots, recovery: l.recovery }, short);
		if (!lines.length) continue;
		const key = lines.join("\n");
		const group = groups.get(key) ?? { levels: [], lines };
		group.levels.push(l.level);
		groups.set(key, group);
	}
	const all = [...groups.values()];
	if (all.length === 1 && all[0].levels.length === withSlots.length) return all[0].lines;
	return all.map((g) => tk("statblock.slotsRecoveryLevels", { count: g.levels.length, levels: listAnd(g.levels.map(String)), text: g.lines.join(" · ") }));
}

/** ¿Tiene el statblock alguna casilla? (para el botón «Restablecer usos»). */
export function hasBoxes(layout: StatblockLayout): boolean {
	const entryBoxes = (e: LayoutEntry) => e.boxes || e.counters?.some((c) => c.boxes) || e.options?.items.some((o) => o.boxes) || e.spell?.lines.some((l) => l.boxes || l.spells.some((x) => x.boxes));
	const fieldBoxes = Object.values(layout.values).some((v) => v?.pieces?.some((p) => "boxes" in p || "columns" in p));
	return fieldBoxes || layout.sections.some((s) => s.boxes || s.entries.some(entryBoxes)) || layout.placed.some((p) => entryBoxes(p.entry));
}

/**
 * Cómo se refiere el texto a la criatura («el aboleth», «the dragon», «Strahd»): el «Nombre en el texto»
 * (`short_name`) o, si está vacío, el nombre en minúsculas con el artículo del idioma del contenido. Si
 * `short_name` ya empieza por un artículo de **cualquier** idioma, se deja tal cual: lo importado lo trae
 * con el del idioma de sus textos («the lich» en un bestiario en inglés, «la saga» en uno en español).
 */
export function creatureRef(sb: Statblock): string {
	if (sb.named) return sb.short_name || sb.name;
	const short = sb.short_name || sb.name.toLowerCase();
	const articles = translationsOf("statblock.articles").flatMap((a) => a.split("|"));
	const first = short.split(/\s+/)[0].toLowerCase();
	return articles.includes(first) ? short : tk("statblock.theCreature", { name: short });
}

/** Lo mismo con todos sus textos cambiados por `fill`. */
function fillAll<V>(v: V, fill: (t: string) => string): V {
	if (typeof v === "string") return fill(v) as V;
	if (Array.isArray(v)) return v.map((x: unknown) => fillAll(x, fill)) as V;
	if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillAll<unknown>(x, fill)])) as V;
	return v;
}

/** El statblock con las marcas `{@name}`/`{@Name}` de sus textos (también los nombres, los datos destacados, los contadores, los de las opciones y los del ataque, que la tabla de armas
 * escribe sueltos; F8 del 14b) cambiadas por `creatureRef` (`nameTags.ts`). */
function withNames(sb: Statblock): Statblock {
	const ref = creatureRef(sb);
	const fill = (t: string) => fillNameTags(t, ref, capitalize);
	return {
		...sb,
		entries: sb.entries.map((e) => ({
			...e,
			name: fill(e.name),
			text: fill(e.text),
			...(e.highlights ? { highlights: fillAll(e.highlights, fill) } : {}),
			...(e.counters ? { counters: fillAll(e.counters, fill) } : {}),
			...(e.options ? { options: fillAll(e.options, fill) } : {}),
			...(e.attack ? { attack: fillAll(e.attack, fill) } : {}),
		})),
		spellcasting: sb.spellcasting.map((b) => ({ ...b, text: fill(b.text), footer: fill(b.footer) })),
	};
}

/**
 * La introducción del libro de las acciones legendarias (1.10, paso 11c.3h: la de una entrada «Introducción» sin texto;
 * en el formulario, en gris): con usos, la frase de los usos delante («Usos de acción legendaria: 3 (4 en su guarida).»).
 */
export function legendaryIntro(sb: Statblock, uses?: number, lair?: number): string {
	const ref = creatureRef(sb);
	const intro = tk("statblock.legendaryIntro", { name: ref, Name: capitalize(ref) });
	if (!uses) return intro;
	const phrase = lair && lair !== uses ? tk("statblock.legendaryUsesLair", { uses, lair }) : tk("statblock.legendaryUses", { uses });
	return `${phrase} ${intro}`;
}

/** El texto de la introducción de una sección (paso 11c.3h): el escrito o, sin él, en las acciones legendarias, el del libro. */
function introText(e: StatEntry, sb: Statblock): string {
	const text = keepLinks(e.text).trim();
	if (text || e.kind !== "legendary_actions") return text;
	return legendaryIntro(sb, e.uses, e.uses_lair);
}

// ---------------------------------------------------------------- todo junto

/** Líneas seguidas con salto de línea forzado (dos espacios al final), aunque esté activo «Saltos de línea estrictos». */
const hardBreaks = (lines: string[]) => lines.map((l, i) => (i < lines.length - 1 ? `${l}  ` : l)).join("\n");

/**
 * Ataques y salvaciones con campos (1.5.2, paso 3): el texto de cada entrada que los tenga pasa a ser su frase
 * (`attacks.ts`) y, detrás, lo que tuviera escrito. Antes de `withNames`, para que `{@name}` también valga en los
 * textos de los campos. Lo resaltado va en `strakes-stat-hl` (por ahora, el color de acento; en la 1.6, el de la
 * plantilla).
 */
function withPhrases(sb: Statblock, u: Units, hideMeleeReach: boolean, classic: boolean, equipment: EquipmentCatalog): Statblock {
	if (!sb.entries.some((e) => e.attack || e.save)) return sb;
	const ctx = phraseContext(sb, derive(sb).pbNum, u, hideMeleeReach, classic);
	const masteries = allMasteries(equipment, { includeHidden: true });
	// «Maestría» (1.10, paso 4; desde el 11c.3h2, las del ataque): al final de la entrada, «*Maestría:* Debilitar», con el
	// enlace a su ficha. En un PJ, el símbolo de «Preparada» lo pone el dibujo (`LayoutEntry.masteryMark`).
	const entries = sb.entries.map((e) => {
		const phrase = e.attack ? attackMarkdown(e.attack, ctx) : e.save ? saveMarkdown(e.save, ctx) : "";
		const mastery = e.attack?.mastery ? `${tk("sbAttack.mastery")} ${masteryLinks(e.attack.mastery, masteries)}` : "";
		return phrase ? { ...e, text: [phrase, e.text, mastery].filter((x) => x.trim()).join(" ").trim() } : e;
	});
	return { ...sb, entries };
}

/**
 * Las maestrías de un ataque (paso 11c.3h2): las conocidas, con el enlace a su ficha (`{@mastery sap|Debilitar}`); las
 * demás, tal cual; separadas por comas.
 */
function masteryLinks(ids: string[], all: ReturnType<typeof allMasteries>): string {
	return ids
		.map((id) => {
			const rule = all.find((m) => m.id === id);
			return rule ? `{@mastery ${rule.id}|${rule.name}}` : id;
		})
		.join(", ");
}

/** Lo que necesitan las frases de ataques y salvaciones: los cálculos del statblock y cómo se escriben las distancias. */
function phraseContext(sb: Statblock, pb: number | undefined, u: Units, hideMeleeReach: boolean, classic: boolean): PhraseContext {
	return {
		scores: sb.scores,
		pb,
		t: (key, vars) => TC(key, vars),
		distance: (n, long) => (long !== undefined ? distancePair(n, long, u) : distance(n, u)),
		areaSize: (n, miles) => areaSizeText(n, u, miles),
		hideMeleeReach,
		classic,
		// Con el color de su daño (1.10, paso 10a): lo pone el CSS con «Colores del daño».
		hl: (text, damage) => `<span class="${damage ? `strakes-stat-hl ${damageClass(damage)}` : "strakes-stat-hl"}">${text}</span>`,
		// Las distancias escritas en los objetivos (paso 7a, regla 8).
		prose: (text) => distancesIn(text, u),
	};
}

/**
 * `valueOf` de una maqueta (1.10, paso 11c.3i2, C1): el primer bloque de cada campo, con `values`; los demás, con
 * `compute` (sus opciones), una vez por bloque.
 */
export function blockValues<F extends AnyFieldId>(values: Partial<Record<F, LabelValue>>, blocks: readonly Block[], compute: (b: PropertyBlock) => Partial<Record<F, LabelValue>>): (b: PropertyBlock) => LabelValue | undefined {
	const own = new WeakMap<PropertyBlock, LabelValue | undefined>();
	return (b) => {
		const field = b.field as F;
		if (propertyBlock(blocks, b.field) === b) return values[field];
		if (!own.has(b)) own.set(b, compute(b)[field]);
		return own.get(b);
	};
}

/** La maqueta completa de un statblock. */
export function statblockLayout(source: Statblock, opts: StatblockOptions): StatblockLayout {
	const { template } = opts;
	const equipment = equipmentOf(opts.catalog);
	const sb = withNames(withPhrases(source, unitsOf(template), template.hideMeleeReach === true, template.attackPhrases === "weapon", equipment));
	// «Todas las habilidades» en algún bloque (C1: cada uno con sus opciones); la línea, sin las que no tienen competencia.
	// Con el equipo: la desventaja en Sigilo de la armadura (paso 11c.7c).
	const allSkills = propertyBlocks(template.blocks, "skills").some((b) => b.all === true);
	const d = derive(sb, allSkills, equipment);
	const lineD = allSkills ? derive(sb, false, equipment) : d;
	const sections: LayoutSection[] = [];
	// Paso 6: cada sección se queda con las entradas de su tipo que no estén fuera de su sección, en el orden de la lista.
	// Las que están fuera, las que no tienen tipo y las de un tipo sin su sección en la plantilla van a «Otras entradas».
	// Las de un origen con su sección en la plantilla (paso 12a) no van a «Otras entradas»: ya salen en ella.
	const inSection = (e: StatEntry): e is StatEntry & { kind: EntrySection } => !e.loose && !!e.kind && !!sectionBlock(template.blocks, e.kind);
	const originSections = ORIGIN_TYPES.filter((o) => sectionBlocks(template.blocks, o).length);
	const inOrigin = (o: EntryOrigin | undefined) => !!o && originSections.includes(o.type);
	/**
	 * Una sección, si tiene entradas, con su introducción (1.10, paso 11c.3h): la primera entrada «Introducción» de esa
	 * sección. Su texto va al principio (el del libro en las legendarias, sin escribir; sin él, si la plantilla lo apaga con
	 * «Introducción») y sus usos, tras el título, con la clave de su entrada.
	 */
	const section = (key: string, entries: LayoutEntry[]) => {
		if (!entries.length) return;
		const id = key.replace("statblock.section.", "");
		const intro = sb.entries.find((e) => e.intro && e.kind === id && inSection(e));
		const text = intro && (id !== "legendary_actions" || sectionBlock(template.blocks, "legendary_actions")?.intro !== false) ? introText(intro, sb) : "";
		const boxes = intro ? entryBoxes(intro, { ...(template.usesDisplay ? { display: template.usesDisplay } : {}), ...(template.counterShows === "used" ? { countUsed: true } : {}) }) : undefined;
		sections.push({ key: id, title: tk(key), ...(text ? { intro: text } : {}), ...(intro ? { introTarget: `entry:${intro.list}:${intro.index}` } : {}), entries, ...(boxes ? { boxes } : {}) });
	};
	// «Tabla de armas» (1.10, paso 11b; maqueta 15.3): sus filas, de lo escrito. Un ataque deja su sección solo si alguna tabla
	// lo muestra (paso 11c.7a): una con «Ataques» y él marcado «En la tabla de armas».
	const tables = weaponTables(template.blocks);
	const weaponTable = tables.length ? weaponTableRows(withNames(source), d, template, equipment, opts.spellRow) : [];
	const attacksInTable = tables.some((b) => b.attacks !== false);
	const inTable = (e: StatEntry) => attacksInTable && attackInTable(e, equipment);
	const madeEntries = sb.entries.flatMap((e) => {
		// Las introducciones van con su sección, no como entradas (paso 11c.3h).
		if (e.intro) return [];
		const le = entryBlock(e, {
			short: template.shortRecharge === true,
			below: template.recovery === "below",
			origin: template.showOrigin ? originText(e.origin, sb, e.name) : "",
			...(template.usesDisplay ? { display: template.usesDisplay } : {}),
			...(template.counterShows === "used" ? { countUsed: true } : {}),
			...(template.highlights !== "hidden" ? { inline: true } : {}),
			...(template.optionsShow ? { optionsShow: template.optionsShow } : {}),
			...(template.optionsLook ? { optionsLook: template.optionsLook } : {}),
			...(template.optionsUnchosen ? { optionsUnchosen: template.optionsUnchosen } : {}),
			...(template.optionsList ? { optionsList: true } : {}),
			...(template.optionsUnchosenList ? { optionsUnchosenList: true } : {}),
			...(template.optionsCards ? { optionsCards: true } : {}),
			...(template.optionsUnchosenCards ? { optionsUnchosenCards: true } : {}),
		});
		if (sb.pc && e.attack?.mastery) le.masteryMark = { on: e.attack.mastery_ready === true, ref: { kind: "mastery", list: e.list, entry: e.index } };
		// Sin `home`, solo en la sección de su origen.
		const home: SectionId | undefined = inSection(e) ? e.kind : inOrigin(e.origin) ? undefined : "loose";
		const sections: SectionId[] = [...(e.kind && e.kind !== home ? [e.kind] : []), ...(home ? [home] : [])];
		return [{ le, home, origin: e.origin?.type, name: e.name, sections, inTable: inTable(e) }];
	});
	const statsShown = new Set<Ability>();
	const madeCasting = sb.spellcasting.map((b) => {
		// La CD y el ataque calculados, en el primer bloque de cada característica (paso 7a).
		const first = !!b.ability && !statsShown.has(b.ability);
		if (b.ability) statsShown.add(b.ability);
		const le = spellcastingBlock(b, d, first, template.shortRecharge === true, sb.pc, {
			below: template.recovery === "below",
			...(template.usesDisplay ? { display: template.usesDisplay } : {}),
			...(template.counterShows === "used" ? { countUsed: true } : {}),
		});
		// Su origen, como el de las entradas, con «Mostrar el origen» (paso 11c.7e; visto al probarlo).
		const origin = template.showOrigin ? originText(b.origin, sb, b.name) : "";
		if (origin) le.origin = origin;
		return { le, origin: b.origin?.type, name: b.name || tk("statblock.spellcastingName") };
	});
	// Paso 4b: las entradas de los bloques «entrada» se apartan de su sección (`assignEntries`). Una entrada vale para el bloque
	// de su tipo y, si va a «Entradas Sueltas», también para el de esa sección (paso 6).
	const wanted = entryBlocks(template.blocks);
	const castingSections: SectionId[] = ["spellcasting"];
	const all = [...madeEntries.map((x) => ({ ...x, spell: false })), ...madeCasting.map((x) => ({ ...x, home: "spellcasting" as const, sections: castingSections, inTable: false, spell: true }))];
	const named = all.map((x): NamedEntry => ({ name: plainTags(x.name).trim(), shown: plainTags(x.le.name ?? "").trim(), sections: x.sections, ...(x.spell ? { spell: true } : {}) }));
	const placed: PlacedEntry[] = [];
	const picked = new Set<LayoutEntry>();
	for (const [i, k] of assignEntries(wanted, named)) {
		const { le, sections } = all[k];
		const own = wanted[i].section;
		const section = own && sections.includes(own) ? own : (sections[0] ?? "loose");
		picked.add(le);
		placed[i] = { block: wanted[i], section, sectionTitle: le.kind?.title ?? tk(`statblock.section.${section}`), entry: le };
	}
	all.forEach((x, k) => {
		if (x.home && !x.inTable && !picked.has(x.le)) named[k].drawnIn = x.home;
	});
	const laid = madeEntries.filter((x) => !x.inTable && !picked.has(x.le));
	const casting = madeCasting.filter((x) => !picked.has(x.le));
	const entries = (s: SectionId) => laid.filter((x) => x.home === s).map((x) => x.le);
	section("statblock.section.traits", entries("traits"));
	section("statblock.section.spellcasting", casting.map((x) => x.le));
	section("statblock.section.actions", entries("actions"));
	section("statblock.section.bonus_actions", entries("bonus_actions"));
	section("statblock.section.reactions", entries("reactions"));
	section("statblock.section.legendary_actions", entries("legendary_actions"));
	section("statblock.section.lair_actions", entries("lair_actions"));
	section("statblock.section.loose", entries("loose"));
	// Las de origen (paso 12a): todas las entradas de ese origen, en el orden de la nota, también si salen en la sección de su
	// tipo; aparte, sus bloques de lanzamiento de conjuros (el dibujo los pone delante si la sección los incluye).
	for (const o of originSections) {
		const own = laid.filter((x) => x.origin === o).map((x) => x.le);
		const spells = casting.filter((x) => x.origin === o).map((x) => x.le);
		if (own.length || spells.length) sections.push({ key: o, title: tk(`statblock.section.${o}`), entries: own, ...(spells.length ? { spells } : {}) });
	}
	const spellTable = hasSpellTable(template.blocks) ? spellTableLevels(sb, d, template, opts.spellRow) : [];
	const tableCounts = spellTable.length && sb.pc ? sb.spellcasting.map((b) => ({ name: plainLinks(plainTags(b.name || tk("statblock.spellcastingName"))), counts: spellCounts(b) })).filter((x) => x.counts.length) : [];
	const values = fieldValues(sb, d, opts, undefined, lineD);
	return {
		name: sb.name,
		subtitle: headerLine(sb),
		subtitleWith: (parts) => headerLine(sb, parts),
		values,
		valueOf: blockValues(values, template.blocks, (b) => fieldValues(sb, d, opts, b, lineD)),
		...(opts.hpNow && showsCurrentHp(template.blocks) ? { hpNow: opts.hpNow } : {}),
		abilities: abilityCells(sb, d),
		allLabels: { saves: tk(template.longLabels ? "statblock.long.saves" : "statblock.saves"), skills: tk("statblock.skills") },
		allSkills: allSkills ? allSkillRows(sb, d, propertyBlocks(template.blocks, "skills").find((b) => b.all === true)?.initiative === true) : null,
		...(propertyBlocks(template.blocks, "saves").some((b) => b.all === true) ? { allSaves: allSaveRows(sb, d, propertyBlocks(template.blocks, "saves").find((b) => b.all === true)?.concentration === true) } : {}),
		...((row) => (row ? { initiativeRow: row } : {}))(initiativeRow(sb, d)),
		...(hasAbilitySkills(template.blocks) ? { abilitySkills: abilityBoxes(sb, abilityCells(sb, d), allSkills ? d : derive(sb, true, equipment)) } : {}),
		sections,
		blocks: template.blocks,
		placed: placed.filter(Boolean),
		named: named.filter((x) => x.name),
		...(template.appearance ? { appearance: template.appearance } : {}),
		...(spellTable.length ? { spellTable } : {}),
		...(tableCounts.length ? { spellTableCounts: tableCounts } : {}),
		...(weaponTable.length ? { weaponTable } : {}),
	};
}
