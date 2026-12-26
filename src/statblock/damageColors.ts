import { translationsOf } from "../i18n";
import { readableTones } from "../links/conditionColors";
import { ABILITIES, DAMAGE_TYPES } from "./data";

/**
 * Colores del daño (1.10, paso 10a; maqueta 13): qué color lleva cada tipo de daño y dónde se nombra uno en un texto.
 * El color lo pone el CSS («Daño y curación» de la apariencia: la clase `has-damage-type` o `has-damage-red` del
 * statblock); aquí se marca cada daño con `strakes-dmg is-<clave>`. Los colores son de los ajustes (1.10, paso 11c.3d,
 * D10; Ajustes → Plantillas): uno por clave, ajustado en cada modo para leerse como texto, como los de las condiciones
 * (`readableTones`), y puesto en el `body` de cada ventana (`damageColorProps`).
 *
 * - Las claves: una por tipo, salvo los tres físicos, que comparten `physical`; `healing`, la curación (la columna
 *   «Daño / Curación» de la tabla de conjuros, paso 11), `temp`, los PG temporales (en azul, como en el tracker), y
 *   `max`, los PG máximos de un conjuro (1.11; un verde más amarillo, entre el del veneno y el del ácido).
 * - Los nombres se buscan en todos los idiomas («fuego», «fire») y como palabras enteras: «envenenado» no es «veneno».
 */

export const DAMAGE_COLOR_KEYS = ["acid", "poison", "fire", "radiant", "cold", "lightning", "thunder", "necrotic", "force", "psychic", "physical", "healing", "temp", "max"] as const;
export type DamageColorKey = (typeof DAMAGE_COLOR_KEYS)[number];

/** Las claves de los ajustes: `red`, el rojo de «Rojo y verde», delante; después, cada tipo, la curación y los PG temporales. */
export const DAMAGE_SETTING_KEYS = ["red", ...DAMAGE_COLOR_KEYS] as const;
export type DamageSettingKey = (typeof DAMAGE_SETTING_KEYS)[number];
export type DamageColors = Partial<Record<DamageSettingKey, string>>;

/** Los de serie (Open Color; los físicos en marrón, los PG temporales en azul, como en el tracker). */
export const DAMAGE_COLOR_DEFAULTS: Record<DamageSettingKey, string> = {
	red: "#ff6b6b",
	acid: "#94d82d",
	poison: "#51cf66",
	fire: "#ff922b",
	radiant: "#fcc419",
	cold: "#22b8cf",
	lightning: "#339af0",
	thunder: "#5c7cfa",
	necrotic: "#845ef7",
	force: "#cc5de8",
	psychic: "#f06595",
	physical: "#c99a6e",
	healing: "#20c997",
	temp: "#4dabf7",
	max: "#6fce52",
};

/**
 * Las variables de los colores en el `body` de una ventana: `--strakes-dmg-<clave>-light` y `-dark`, el tono de cada modo.
 * Con `clear`, vacías (al descargar el plugin).
 */
export function damageColorProps(colors: DamageColors, clear = false): Record<string, string> {
	const props: Record<string, string> = {};
	for (const k of DAMAGE_SETTING_KEYS) {
		const tones = readableTones(colors[k] ?? DAMAGE_COLOR_DEFAULTS[k]);
		props[`--strakes-dmg-${k}-light`] = clear ? "" : tones.light;
		props[`--strakes-dmg-${k}-dark`] = clear ? "" : tones.dark;
	}
	return props;
}

const PHYSICAL = new Set(["bludgeoning", "piercing", "slashing"]);

/** La clave de color de un tipo de daño (su id, en cualquier mayúscula); uno desconocido, ninguna. */
export function damageKey(type: string | undefined): DamageColorKey | undefined {
	const id = type?.trim().toLowerCase() ?? "";
	if (!(DAMAGE_TYPES as readonly string[]).includes(id)) return undefined;
	return PHYSICAL.has(id) ? "physical" : (id as DamageColorKey);
}

interface WordTable {
	re: RegExp;
	keys: Map<string, DamageColorKey>;
	abilities: Set<string>;
}
let table: WordTable | undefined;

/** Los nombres de los tipos en todos los idiomas (y sus ids), con su clave; y los de las características. */
function words(): WordTable {
	if (table) return table;
	const keys = new Map<string, DamageColorKey>();
	for (const t of DAMAGE_TYPES) {
		const key = damageKey(t) as DamageColorKey;
		for (const w of [t, ...translationsOf(`statblock.damage.${t}`)]) keys.set(w.toLowerCase(), key);
	}
	// Las más largas primero, para que una no se coma el principio de otra.
	const alternatives = [...keys.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "giu");
	// «Fuerza» es también una característica: escrita así (con mayúscula, como la característica), no es daño de fuerza.
	const abilities = new Set(ABILITIES.flatMap((a) => translationsOf(`sbAttack.ability.${a}`)));
	return (table = { re, keys, abilities });
}

/**
 * Los tipos de daño nombrados en un texto, con su posición. `prose`: en un texto libre (lo resaltado a mano, un tipo
 * propio), sin el nombre de una característica escrito como ella («CD 15 de Fuerza»).
 */
export function damageMatches(text: string, prose = false): { start: number; end: number; key: DamageColorKey }[] {
	const { re, keys, abilities } = words();
	const out: { start: number; end: number; key: DamageColorKey }[] = [];
	re.lastIndex = 0;
	for (let m = re.exec(text); m; m = re.exec(text)) {
		if (prose && abilities.has(m[0])) continue;
		const key = keys.get(m[0].toLowerCase());
		if (key) out.push({ start: m.index, end: m.index + m[0].length, key });
	}
	return out;
}

/**
 * El color de un texto libre (maqueta 13.5): el del tipo que nombra; con dos o más tipos de colores distintos, o sin
 * ninguno, nada (queda el «Resaltado»). Los tres físicos juntos son un solo color.
 */
export function damageOfText(text: string): DamageColorKey | undefined {
	const found = new Set(damageMatches(text, true).map((m) => m.key));
	return found.size === 1 ? [...found][0] : undefined;
}

/**
 * Un tipo propio de un ataque («fuego infernal»; maqueta 13.5): el color del primero que nombre. Sin ninguno, nada.
 */
export function damageOfType(type: string | undefined): DamageColorKey | undefined {
	if (!type) return undefined;
	return damageKey(type) ?? damageMatches(type, true)[0]?.key;
}

/** Un trozo de daño o de curación, con su color; `title`, lo que dice al pasar el ratón. */
export interface DamagePiece {
	text: string;
	damage?: DamageColorKey;
	title?: string;
	/** Con formato de una línea (1.11, punto 5.15: el efecto breve). */
	markdown?: true;
	/**
	 * En las tablas, un daño con varios tipos a elegir (1.11): cuántos, sus trozos y «1d8 a elegir», con la lista al pasar el
	 * ratón. Cada tabla usa unos u otro según su límite (`limitTypes`).
	 */
	choice?: { types: number; pieces: DamagePiece[]; short: DamagePiece };
}

/**
 * Un texto con varios tipos a elegir (1.11, punto 5.11), en trozos: cada tipo con su color, y lo de delante del primero y lo
 * de detrás del último, con ellos; las comas y la «o», sin color. `joined` son los nombres (`names`, los de `types`) ya unidos,
 * como salen en `text`. Con un tipo o ninguno, un solo trozo.
 */
export function typePieces(text: string, joined: string, names: readonly string[], types: readonly string[]): DamagePiece[] {
	const from = joined ? text.lastIndexOf(joined) : -1;
	if (types.length < 2 || from < 0) return [{ text, damage: damageOfType(types[0]) }];
	const out: DamagePiece[] = [];
	let pos = 0;
	let search = from;
	names.forEach((name, i) => {
		const at = text.indexOf(name, search);
		if (i) out.push({ text: text.slice(pos, at) });
		search = at + name.length;
		const end = i === names.length - 1 ? text.length : search;
		out.push({ text: text.slice(i ? at : 0, end), damage: damageOfType(types[i]) });
		pos = search;
	});
	return out;
}

// ---------------------------------------------------------------- curación y PG temporales en lo resaltado a mano
// Decidido por el desarrollador el 2026-12-14 (tras la tercera prueba del paso 10a). Frases fijas, en todos los idiomas
// (como los tipos): español, español alternativo («PV», «puntos de vida») e inglés.

/** Una palabra entera (sin letras ni números pegados). */
const word = (s: string) => `(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`;
/** Las formas de un verbo en «-ar» detrás de su raíz (sin la primera persona, «sano» es también un adjetivo). */
const AR = "(?:a|an|ar|e|en|es|ó|ando|ad[oa]s?|ar[áa]n?|ar[áa]s|ar[ií]an?|ar[ií]as|aba|aban|aron|arse|arlos?|arlas?|arles?)";
/** Curar, recuperar y sanar; regain y heal. */
const VERB = `(?:cur|recuper|san)${AR}|regain(?:s|ed|ing)?|heal(?:s|ed)?`;
const POINTS_ES = "PG|PV|puntos?\\s+de\\s+golpe|puntos?\\s+de\\s+vida";
const POINTS = `${POINTS_ES}|HP|hit\\s+points?`;
const RE = {
	verb: new RegExp(word(VERB), "giu"),
	points: new RegExp(word(POINTS), "iu"),
	noun: new RegExp(word("curación|sanación|healing"), "iu"),
	temp: new RegExp(word(`(?:${POINTS_ES})\\s+temporales|temporary\\s+(?:hit\\s+points?|HP)|temp\\s+HP`), "iu"),
	max: new RegExp(
		word(`(?:${POINTS_ES}|HP)\\s+máximos|máximo\\s+de\\s+(?:sus\\s+|tus\\s+|los\\s+)?(?:${POINTS_ES})|hit\\s+point\\s+maximum|maximum\\s+hit\\s+points|HP\\s+maximum`),
		"iu",
	),
	damage: new RegExp(word("daño|damage"), "iu"),
	digit: /\d/,
	/** Una negación justo antes (hasta `n` palabras en medio: «no puede recuperar», «can't regain»). */
	negated: (n: number) => new RegExp(`${word("no|nunca|not|cannot|can['’]t|doesn['’]t|don['’]t|won['’]t")}(?:\\s+[\\p{L}\\p{N}'’+]+){0,${n}}\\s+$`, "iu"),
	/** El final de una frase: un punto (o ! ?) seguido de mayúscula, un punto y coma o un salto de línea. */
	sentence: /[.!?](?=\s+[\p{Lu}¿¡])|[;\n]/gu,
};

/** ¿Hay una negación justo antes de la posición `at` de `text`? */
const negatedAt = (text: string, at: number, words = 2) => RE.negated(words).test(text.slice(0, at));

/** Lo de `before` desde el principio de su última frase. */
function lastSentence(before: string): string {
	let start = 0;
	RE.sentence.lastIndex = 0;
	for (let m = RE.sentence.exec(before); m; m = RE.sentence.exec(before)) start = m.index + m[0].length;
	return before.slice(start);
}

/**
 * ¿Es curación o PG temporales lo resaltado a mano (`text`)? `before`: el texto de delante en su párrafo, para un verbo
 * que va fuera del resaltado («recupera ==2d8 + 3 PG==»).
 * - **PG temporales:** «PG / PV / puntos de golpe / puntos de vida temporales», «temporary hit points», «temp HP»; sin
 *   una negación delante.
 * - **Curación:** «curación», «sanación» o «healing»; o curar, recuperar o sanar (regain, heal), sin negación delante, con
 *   «PG», «PV», «puntos de golpe», «puntos de vida» (HP, hit points) en el resaltado. O bien el verbo antes, en la misma
 *   frase, sin «daño» ni otro número entre él y el resaltado, con un número en el resaltado y los puntos en él o entre ambos
 *   («recupera un número de puntos de golpe igual a ==2d8 + 3==»).
 * - **Nada:** el máximo de puntos de golpe, o curación y temporales a la vez.
 */
export function healingOf(text: string, before = ""): "healing" | "temp" | undefined {
	const t = text.replace(/\s+/g, " ").trim();
	const sentence = lastSentence(before.replace(/\s+/g, " "));
	if (RE.max.test(t)) return undefined;
	// Con lo de delante, para ver las negaciones de antes del resaltado.
	const whole = `${sentence}${sentence && !sentence.endsWith(" ") ? " " : ""}${t}`;
	const offset = whole.length - t.length;
	const temp = RE.temp.exec(t);
	let heal = RE.noun.test(t);
	RE.verb.lastIndex = 0;
	if (!heal && RE.points.test(t))
		for (let m = RE.verb.exec(t); m; m = RE.verb.exec(t)) if (!negatedAt(whole, offset + m.index)) heal = true;
	// Una negación antes del resaltado o antes de «PG temporales» dentro de él.
	if (temp) return heal || negatedAt(whole, offset) || negatedAt(whole, offset + temp.index, 3) ? undefined : "temp";
	if (heal) return "healing";
	if (!RE.digit.test(t)) return undefined;
	// El verbo antes del resaltado: el último de la frase.
	let last: RegExpExecArray | null = null;
	RE.verb.lastIndex = 0;
	for (let m = RE.verb.exec(sentence); m; m = RE.verb.exec(sentence)) last = m;
	if (!last || negatedAt(sentence, last.index)) return undefined;
	const between = sentence.slice(last.index + last[0].length);
	// Sin «daño» ni otro número en medio: «recupera 5 PG y recibe ==2d6== de daño» no es curación.
	if (RE.damage.test(between) || RE.max.test(between) || RE.digit.test(between)) return undefined;
	return RE.points.test(t) || RE.points.test(between) ? "healing" : undefined;
}

/**
 * El color de lo resaltado a mano: curación, PG temporales o un tipo de daño (`damageOfText`); con un daño y una
 * curación a la vez, nada (como con dos tipos).
 */
export function markColor(text: string, before = ""): DamageColorKey | undefined {
	const heal = healingOf(text, before);
	if (heal) return damageMatches(text, true).length ? undefined : heal;
	return damageOfText(text);
}

/** El texto de delante de un elemento en su párrafo (o celda, o elemento de lista). */
export function textBefore(el: Element): string {
	const block = el.parentElement?.closest("p, li, td, th, dd, blockquote") ?? el.parentElement;
	if (!block) return "";
	const walker = el.ownerDocument.createTreeWalker(block, 4);
	let out = "";
	for (let n = walker.nextNode(); n && !el.contains(n); n = walker.nextNode()) out += n.textContent ?? "";
	return out;
}

/** Las clases de un daño de la clave dada. */
export const damageClass = (key: DamageColorKey) => `strakes-dmg is-${key}`;

/**
 * Marca las palabras de los tipos de daño de un elemento (las líneas de vulnerabilidades, resistencias e inmunidades;
 * maqueta 13.4): solo las palabras, cada una en su `span`. Lo que ya es un enlace (las condiciones de las inmunidades) o
 * un daño no se toca.
 */
export function markDamageWords(el: HTMLElement): void {
	const doc = el.ownerDocument;
	// `createSpan` de la ventana del elemento (la revisión de la tienda pide los ayudantes; ver `linkify.ts`).
	const win = doc.defaultView;
	const span = (o: DomElementInfo): HTMLSpanElement => (win && typeof win.createSpan === "function" ? win.createSpan(o) : createSpan(o));
	// 4 = NodeFilter.SHOW_TEXT (sin el global, que es de otra ventana en las ventanas emergentes).
	const walker = doc.createTreeWalker(el, 4);
	const nodes: Text[] = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const parent = n.parentElement;
		if (parent?.closest(".strakes-link, .strakes-dmg, a")) continue;
		nodes.push(n as Text);
	}
	for (const node of nodes) {
		const text = node.data;
		const found = damageMatches(text);
		if (!found.length) continue;
		const parts: Node[] = [];
		let at = 0;
		for (const m of found) {
			if (m.start > at) parts.push(doc.createTextNode(text.slice(at, m.start)));
			parts.push(span({ cls: damageClass(m.key), text: text.slice(m.start, m.end) }));
			at = m.end;
		}
		if (at < text.length) parts.push(doc.createTextNode(text.slice(at)));
		node.replaceWith(...parts);
	}
}
