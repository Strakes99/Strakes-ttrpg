import { arr, isObj, Raw as Obj, rawStr as str } from "../statblock/readers";
import { DAMAGE_TYPES, parseDice } from "../statblock/data";
import { DAMAGE_ES } from "../statblock/import5e";

/**
 * Lo que el importador de conjuros saca del texto (1.11, paso 1d): daño, curación, «si la supera», objetivos y área. En
 * inglés y en el español de la traducción del desarrollador (también el alternativo: «puntos de vida», «hechizos»), con el
 * mismo resultado. Solo lo que está claro: ante la
 * duda, nada (el campo se queda vacío y el dato sigue en la descripción).
 */

/** El texto de un conjuro sin marcas, con los dados del daño como «⟦8d6⟧» y los demás como «⟨2d8⟩». */
export interface SpellText {
	text: string;
	/** Solo los párrafos sueltos: sin listas, tablas ni apartados con nombre (que son opciones o fases del conjuro). */
	root: string;
	/** El trozo (0 = párrafos sueltos; cada punto de una lista, fila de una tabla o apartado, el suyo) de una posición. */
	group(index: number): number;
	/** Si esa posición está en una tabla. */
	inTable(index: number): boolean;
}

const plain = (s: string): string =>
	s
		.replace(/\{@scale(?:damage|dice) [^}|]*\|[^}|]*\|([^}|]*)[^}]*\}/g, "⟦$1⟧")
		.replace(/\{@damage ([^}|]*)[^}]*\}/g, "⟦$1⟧")
		.replace(/\{@dice ([^}|]*)[^}]*\}/g, "⟨$1⟩")
		.replace(/\{@(\w+) ([^{}]*)\}/g, (_a, tag: string, body: string) => (tag === "variantrule" && body.split("|")[2]) || body.split("|")[0]);

export function spellText(entries: unknown): SpellText {
	const pieces: { start: number; group: number }[] = [];
	let text = "";
	let groups = 0;
	const root: string[] = [];
	const rows = new Set<number>();
	const walk = (v: unknown, group: number): void => {
		if (typeof v === "string") {
			const s = plain(v);
			pieces.push({ start: text.length, group });
			text += `${s}\n`;
			if (!group) root.push(s);
		} else if (Array.isArray(v)) for (const x of v) walk(x, group);
		else if (isObj(v)) {
			if (v.type === "table") for (const row of arr(v.rows)) {
				rows.add(++groups);
				walk(row, groups);
			}
			else if (v.type === "list") for (const item of arr(v.items)) walk(item, ++groups);
			else {
				const g = str(v.name) && !(group && v.type === "item") ? ++groups : group;
				walk([v.entries, v.entry, v.items].filter((x) => x !== undefined), g);
			}
		}
	};
	walk(entries, 0);
	const group = (i: number): number => pieces.filter((p) => p.start <= i).pop()?.group ?? 0;
	return { text, root: root.join("\n"), group, inTable: (i) => rows.has(group(i)) };
}

const NUMBERS: Record<string, number> = {
	...Object.fromEntries(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"].map((w, i) => [w, i + 1])),
	...Object.fromEntries(["un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"].map((w, i) => [w, i + 1])),
	una: 1,
};
const N_EN = "one|two|three|four|five|six|seven|eight|nine|ten|twelve";
const N_ES = "una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce";
/** Fin y principio de palabra que entienden los acentos (`\b` no). */
const END = "(?![\\p{L}])";
const START = "(?<![\\p{L}])";
const MOD = "\\s*(?:plus|\\+)\\s*your spellcasting ability modifier";
const MOD_ES = "\\s*(?:más|\\+)\\s*tu modificador por característica de lanzamiento de (?:conjuros|hechizos)";

// ================================================================ daño

const TYPES_EN = `(?:${DAMAGE_TYPES.join("|")})`;
const LIST_EN = `${TYPES_EN}(?:(?:,\\s+or\\s+|,\\s+|\\s+or\\s+)${TYPES_EN})*`;
/** La palabra de cada tipo en español, sin el «de» («fuego», «cortante»). */
const ES_WORDS: Record<string, string> = Object.fromEntries(Object.entries(DAMAGE_ES).map(([w, id]) => [w.replace(/^de /, ""), id]));
const TYPES_ES = `(?:de\\s+)?(?:${Object.keys(ES_WORDS).join("|")})${END}`;
const LIST_ES = `${TYPES_ES}(?:(?:,\\s+[ou]\\s+|,\\s+|\\s+[ou]\\s+)${TYPES_ES})*`;
/** Los dados de un daño; un número suelto solo detrás de «recibe» o «inflige» (nunca «al menos 25»). */
const FIXED_EN = "(?<=\\b(?:takes?|taking|deals?|dealing)\\s)\\d+";
const FIXED_ES = "(?<=(?:recib|inflig|caus)\\p{L}+\\s)\\d+";
const EXTRA_ES = "(?:\\s+adicional(?:es)?)?";

interface Clause {
	index: number;
	end: number;
	amount: string;
	types: string[] | "any";
	mod: boolean;
}

const CLAUSES: { re: RegExp; read: (m: RegExpExecArray) => Omit<Clause, "index" | "end"> }[] = (
	[
		// «⟦8d6⟧ Fire damage», «⟦5d8⟧ Acid, Cold or Fire damage», «⟦2d6⟧ + your spellcasting ability modifier force damage».
		[`(⟦[^⟧]+⟧|${FIXED_EN})(${MOD})?\\s+(?:extra\\s+)?(${LIST_EN})\\s+damage\\b(${MOD})?`, 1, 3, [2, 4]],
		// «Force or Radiant damage (your choice) equal to ⟦4d10⟧ plus your spellcasting ability modifier».
		[`\\b(${LIST_EN})\\s+damage\\s+(?:\\([^)]*\\)\\s+)?(?:to\\s+the\\s+target\\s+)?equal\\s+to\\s+(⟦[^⟧]+⟧)(${MOD})?`, 2, 1, [3]],
		// «⟦3d8⟧ damage of the chosen type», «⟦2d8⟧ damage when you hit…» (el tipo se dice en otra parte).
		[`(⟦[^⟧]+⟧)(${MOD})?\\s+(?:extra\\s+)?damage\\b(${MOD})?`, 1, 0, [2, 3]],
		[`(⟦[^⟧]+⟧|${FIXED_ES})\\s+de\\s+daño${EXTRA_ES}\\s+(${LIST_ES})${EXTRA_ES}(${MOD_ES})?`, 1, 2, [3]],
		[`${START}daño\\s+(${LIST_ES})\\s+(?:\\([^)]*\\)\\s+)?(?:igual|equivalente)\\s+a\\s+(⟦[^⟧]+⟧)(${MOD_ES})?`, 2, 1, [3]],
		[`(⟦[^⟧]+⟧)\\s+de\\s+daño${END}(?!${EXTRA_ES}\\s+${TYPES_ES})(${MOD_ES})?`, 1, 0, [2]],
	] as [string, number, number, number[]][]
).map(([re, amount, types, mods]) => ({
	re: new RegExp(re, "giu"),
	read: (m) => ({ amount: m[amount].replace(/[⟦⟧]/g, ""), types: types ? readTypes(m[types]) : "any", mod: mods.some((i) => !!m[i]) }),
}));

function readTypes(list: string): string[] {
	const words = list.toLowerCase().split(/,\s+(?:or|[ou])\s+|,\s+|\s+(?:or|[ou])\s+/);
	return words.map((w) => ES_WORDS[w.trim().replace(/^de\s+/, "")] ?? w.trim());
}

/** Los daños del texto con sus dados, en orden. */
function clauses(text: string): Clause[] {
	const out: Clause[] = [];
	for (const { re, read } of CLAUSES) for (const m of text.matchAll(re)) out.push({ index: m.index, end: m.index + m[0].length, ...read(m) });
	return out.sort((a, b) => a.index - b.index);
}

interface Part extends Obj {
	dice?: string | number;
	type?: string | string[];
}

const amountOf = (s: string): Obj | null => {
	if (/^\d+$/.test(s)) return { dice: Number(s) };
	const d = parseDice(s);
	return d ? { dice: d.dice, ...(d.bonus ? { bonus: d.bonus } : {}) } : null;
};
const typeOf = (types: string[]): string | string[] => (types.length > 1 ? types : types[0]);
const ordered = (p: Obj, keys: string[]): Obj => Object.fromEntries(keys.map((k): [string, unknown] => [k, p[k]]).filter(([, v]) => v !== undefined && v !== false));

/**
 * El daño: el tipo siempre (`damageInflict`) y los dados cuando el texto los dice, del primer daño de cada tipo (los de
 * después, en otro momento, se quedan en la descripción).
 *  - Varios tipos a elegir para los mismos dados («Radiant or Necrotic damage», «damage of the chosen type»): una parte
 *    con la lista de tipos. Los tipos sin dados, igual.
 *  - Dos daños unidos por «o» («3d8 radiante (si…) o 3d8 necrótico (si…)») o de apartados distintos (los rayos de *Rociada
 *    Prismática*, las manos de *Mano de Bigby*): dos opciones. Los demás se suman.
 *  - «En su lugar recibe 1d12» (*Doblar por los Muertos*): otra opción aunque el tipo sea el mismo.
 */
export function damageField(s: Obj, body: SpellText, higherRaw: string): Obj[] {
	const inflict = arr(s.damageInflict)
		.map((t) => str(t).toLowerCase())
		.filter((t) => (DAMAGE_TYPES as readonly string[]).includes(t));
	if (!inflict.length) return [];
	const { text } = body;
	const all = clauses(text);
	const typed = all.filter((c) => c.types !== "any");
	const dicedTypes = new Set(typed.filter((c) => !/^\d+$/.test(c.amount)).flatMap((c) => c.types));
	const options: Part[][] = [];
	const covered = new Set<string>();
	let last: Clause | undefined;
	for (const c of all) {
		// Sin tipo, solo si ninguno lo dice; en una tabla es el daño de otra cosa (los tamaños de *Animar Objetos* de 2014).
		if (c.types === "any" && body.inTable(c.index)) continue;
		if (c.types === "any" && typed.some((x) => inflict.includes(x.types[0]))) continue;
		// Un número suelto solo cuenta si ese tipo no tiene dados en otra parte (*Terremoto*: 50 a las estructuras).
		if (/^\d+$/.test(c.amount) && (c.types as string[]).some((t) => dicedTypes.has(t))) continue;
		const before = text.slice(0, c.index);
		const sentence = before.slice(Math.max(before.lastIndexOf(". "), before.lastIndexOf("\n")) + 1);
		const instead = /(?:\binstead\s+takes?\s*|en su lugar,?\s+recibe\s*)$/i.test(sentence);
		const types = (c.types === "any" ? inflict : c.types).filter((t) => inflict.includes(t) && (instead || !covered.has(t)));
		const amount = amountOf(c.amount);
		if (!types.length || !amount) continue;
		const part: Part = { ...amount, type: typeOf(types), mod: c.mod };
		for (const t of types) covered.add(t);
		const between = last ? text.slice(last.end, c.index).replace(/\([^)]*\)/g, "") : "";
		const other = !last || instead || body.group(last.index) !== body.group(c.index) || (!/[.\n]/.test(between) && /(?:^|\s)(?:or|o)\s/i.test(between));
		if (other) options.push([part]);
		else options[options.length - 1].push(part);
		last = c;
	}
	const parts = options.flat();
	const shots = parts.length === 1 ? projectiles(text, plain(higherRaw)) : undefined;
	if (shots) Object.assign(parts[0], shots.count ? { count: shots.count } : {}, { per_level: "x1" });
	else scaleDamage(s, parts, higherRaw);
	const bare = inflict.filter((t) => !covered.has(t));
	if (bare.length) options.push([{ type: typeOf(bare) }]);
	// Otros dados en cada nivel del personaje (1.12), en lugar de lo que sube: una opción por nivel.
	const steps = replacedDice(s);
	if (steps && options.length === 1 && options[0].length === 1) {
		// El que empieza después del nivel 1 se suma al del arma, que ya lleva el modificador (*Golpe Certero*).
		const mod = options[0][0].mod || (steps[0][0] === 1 && ABILITY_TO_DAMAGE.test(text)) || undefined;
		options.splice(0, 1, ...steps.map(([level, dice]): Part[] => [{ ...options[0][0], dice, mod, per_level: `level ${level}` }]));
	}
	return options.map((o) => ({ parts: o.map((p) => ordered(p, ["dice", "bonus", "type", "mod", "count", "per_level"])) }));
}

/** «Usas tu característica de lanzamiento en las tiradas de ataque y de daño» (*Shillelagh*). */
const ABILITY_TO_DAMAGE = /spellcasting ability[^.]*\bdamage rolls|caracter[ií]stica[^.]*\btiradas de ataque y (?:de )?daño/iu;

/**
 * Los dados de cada nivel del personaje, si no son el doble, el triple… de los primeros (*Shillelagh*: 1d8, 1d10, 1d12 y 2d6)
 * o si no hay ninguno a nivel 1 (*Golpe Certero* de 2024: 1d6 desde el 5).
 */
function replacedDice(s: Obj): [number, string][] | undefined {
	const list = [s.scalingLevelDice].flat().filter(isObj);
	if (s.level !== 0 || list.length !== 1 || !isObj(list[0].scaling)) return undefined;
	const steps = Object.entries(list[0].scaling).map(([level, dice]): [number, string] => [Number(level), str(dice)]).sort((a, b) => a[0] - b[0]);
	const read = steps.map(([, dice]) => /^(\d+)d(\d+)$/.exec(dice));
	const [first] = read;
	if (!first || read.some((m) => !m)) return undefined;
	if (steps[0][0] > 1) return steps;
	return read.every((m) => m && m[2] === first[2] && Number(m[1]) % Number(first[1]) === 0) ? undefined : steps;
}

/** Los aumentos `{@scaledamage BASE|niveles|AUMENTO}` o `{@scaledice …}`: las bases, el aumento y su frase hasta ahí. */
function scaling(text: string, tag: "scaledamage" | "scaledice"): { bases: string[]; step: string; before: string }[] {
	return [...text.matchAll(new RegExp(`\\{@${tag} ([^}]*)\\}`, "g"))].flatMap((m) => {
		const p = m[1].split("|").map((x) => x.trim());
		const before = text.slice(0, m.index);
		// «aumenta a 2d4» (no «en 2d4») no es lo que sube cada vez.
		if (!p[0] || !p[2] || /\b(?:to|a)\s+$/i.test(before)) return [];
		return [{ bases: p[0].split(";").map((x) => parseDice(x)?.dice ?? x), step: p[2], before: before.slice(before.lastIndexOf(". ") + 1) }];
	});
}

/** «El daño de frío o de ácido (a tu elección) aumenta» (*Hambre de Hadar*, *Golpe de Llamas* de 2014): solo sube uno. */
const ONE_RISES = new RegExp(`${LIST_EN}\\s+damage\\s+\\(your choice\\)\\s+increases|daño\\s+${LIST_ES}\\s+\\(a tu elección\\)\\s+aumenta`, "iu");

/** Lo que sube, en cada parte con esos dados (y de los tipos que nombre la frase); si no hay ninguna y solo hay una parte, en ella. */
function scaleDamage(s: Obj, parts: Part[], higher: string): void {
	const ups =
		s.level === 0
			? (Array.isArray(s.scalingLevelDice) ? s.scalingLevelDice : [s.scalingLevelDice]).flatMap((x) => {
					const base = isObj(x) && isObj(x.scaling) ? str(x.scaling["1"]) : "";
					return base ? [{ bases: [base], step: base, before: "" }] : [];
				})
			: scaling(higher, "scaledamage");
	for (const up of ups) {
		const free = parts.filter((p) => p.per_level === undefined);
		const same = free.filter((p) => up.bases.includes(String(p.dice)));
		const words = plain(up.before.slice(up.before.lastIndexOf("}") + 1)).toLowerCase();
		// Con otros dados que los del texto (*Tormenta de Hielo* de 2024: 2d8 por 2d10), por el tipo que nombra la frase.
		const named = (same.length ? same : free).filter((p) => [p.type].flat().some((t) => new RegExp(`${START}(?:${[t, ...Object.keys(ES_WORDS).filter((w) => ES_WORDS[w] === t)].join("|")})${END}`, "u").test(words)));
		const targets = named.length ? named : same.length ? same : ups.length === 1 && parts.length === 1 ? parts : [];
		for (const p of ONE_RISES.test(plain(higher)) ? targets.slice(0, 1) : targets) p.per_level = up.step;
	}
	if (ups.length || s.level === 0) return;
	// Un daño fijo que sube otro tanto fijo (*Armadura de Agathys*).
	const fixed = parts.filter((p) => typeof p.dice === "number");
	const step = fixed.length === 1 ? stepAfter(higher, "damage|daño") : undefined;
	if (step !== undefined) fixed[0].per_level = step;
}

/**
 * Los ataques o proyectiles iguales que se repiten y suben de uno en uno: «three glowing darts» y «one more dart»
 * (*Proyectil Mágico*, *Rayo Abrasador*), «an additional blast» (*Llamarada de Fuego Mágico*, que empieza con uno) y «two
 * beams at level 5» (*Estallido Sobrenatural*). Los «bolts» de *Relámpago en Cadena* van cada uno a un objetivo y los «rays»
 * de *Rociada Prismática* son efectos distintos: no.
 */
function projectiles(text: string, higher: string): { count?: number } | undefined {
	const both = `${text}\n${higher}`;
	if (/\btwo beams at (?:level 5|5th level)\b/i.test(both) || new RegExp(`${START}dos haces en el nivel 5\\b`, "iu").test(both)) return {};
	const up = /\b(?:one|an)\s+(?:more|additional)\s+(dart|ray|blast)\b/i.exec(higher);
	const upEs = new RegExp(`${START}una?\\s+(dardo|rayo|explosión)\\s+(?:más|adicional)${END}`, "iu").exec(higher);
	if (!up && !upEs) return undefined;
	const base = up
		? new RegExp(`\\b(${N_EN})\\s+(?:[\\w-]+\\s+){0,2}?${up[1]}s\\b`, "i").exec(text)
		: new RegExp(`${START}(${N_ES})\\s+${upEs?.[1]}s${END}`, "iu").exec(text);
	if (base) return { count: NUMBERS[base[1].toLowerCase()] };
	return /blast|explosión/i.test((up ?? upEs)?.[1] ?? "") ? {} : undefined;
}

// ================================================================ curación

/** Los dados o el número que sigue a `words` en una frase de «a niveles superiores»: «the healing increases by ⟦2d8⟧», «aumentan en 5». */
function stepAfter(higherRaw: string, words: string): string | number | undefined {
	const text = plain(higherRaw);
	const m =
		new RegExp(`(?:${words})[^.]*?\\s(?:by|en)\\s+(?:an\\s+additional\\s+)?(?:⟦([^⟧]+)⟧|(\\d+)(?![\\d-]))`, "iu").exec(text) ??
		/(?:gain|obtienes)\s+(?:⟦([^⟧]+)⟧|(\d+))\s+(?:additional\s+(?:temporary\s+)?hit points|puntos de (?:golpe|vida) (?:temporales )?adicionales)/iu.exec(text);
	if (!m) return undefined;
	return m[2] !== undefined || /^\d+$/.test(m[1]) ? Number(m[2] ?? m[1]) : m[1];
}

const AMOUNT = "(?:[⟨⟦]([^⟩⟧]+)[⟩⟧]|(\\d+))";
const HP = "hit points?";
const PG = "puntos? de (?:golpe|vida)";
/** Cada curación que se reconoce; los grupos: 1, los dados; 2, el número; 3, si suma el modificador. */
const HEAL = [
	`\\b(?:regains?|restor(?:e|es|ing))\\s+(?:a\\s+number\\s+of\\s+)?${HP}\\s+equal\\s+to\\s+${AMOUNT}(${MOD})?`,
	`\\b(?:regains?|restor(?:e|es|ing))\\s+(?:up\\s+to\\s+)?${AMOUNT}(${MOD})?\\s+${HP}\\b`,
	`${START}(?:recuper|restablec|restaur)\\p{L}*\\s+(?:cada\\s+un[ao]\\s+)?(?:una\\s+cantidad\\s+de\\s+)?${PG}\\s+igual\\s+a\\s+${AMOUNT}(${MOD_ES})?`,
	`${START}(?:recuper|restablec|restaur)\\p{L}*\\s+(?:hasta\\s+)?${AMOUNT}(${MOD_ES})?\\s+${PG}${END}`,
];
const TEMP = [
	`${AMOUNT}(${MOD})?\\s+temporary\\s+${HP}\\b`,
	`\\btemporary\\s+${HP}\\s+equal\\s+to\\s+${AMOUNT}(${MOD})?`,
	`${AMOUNT}(${MOD_ES})?\\s+${PG}\\s+temporales`,
	`${PG}\\s+temporales\\s+igual\\s+a\\s+${AMOUNT}(${MOD_ES})?`,
];
const MAX = [`\\b${HP}\\s+maximum\\s+(and\\s+current\\s+${HP}\\s+)?(?:also\\s+)?increases?\\s+by\\s+${AMOUNT}`, `${PG}\\s+máximos\\s+(y\\s+los\\s+${PG}\\s+actuales\\s+)?(?:de\\s+cada\\s+objetivo\\s+)?(?:también\\s+)?aumentan\\s+en\\s+${AMOUNT}`];
const first = (list: string[], text: string): RegExpExecArray | undefined =>
	list
		.map((re) => new RegExp(re, "iu").exec(text))
		.filter((m): m is RegExpExecArray => !!m)
		.sort((a, b) => a.index - b.index)[0];

/**
 * La curación, los PG temporales y los PG máximos: los dados (o el número), «+caract.» y lo que sube. *Auxilio* sube los
 * máximos y los actuales: las dos partes. Con texto, solo «la mitad del daño» (*Toque Vampírico*) y «todos los PG»
 * (*Palabra de Poder: Sanar*).
 */
export function healingField(body: SpellText, higher: string): Obj[] | undefined {
	const { text, root } = body;
	const parts: Obj[] = [];
	const add = (type: string | undefined, dice: string | undefined, fixed: string | undefined, mod: boolean, step: string | number | undefined) => {
		const amount = dice !== undefined || fixed !== undefined ? amountOf(dice ?? fixed ?? "") : {};
		if (amount) parts.push(ordered({ type, ...amount, mod, per_level: step }, ["type", "dice", "bonus", "mod", "per_level"]));
	};
	const max = first(MAX, text);
	if (max) {
		const step = stepAfter(higher, `${HP}|${PG}`);
		add("max", max[2], max[3], false, step);
		if (max[1]) add(undefined, max[2], max[3], false, step);
	}
	const heal = max ? undefined : first(HEAL, text);
	if (heal) add(undefined, heal[1], heal[2], !!heal[3], stepAfter(higher, "healing|restore|regain|curación|recuper|restablec"));
	const temp = first(TEMP, text);
	if (temp) add("temp", temp[1], temp[2], !!temp[3], stepAfter(higher, "temporary hit points|puntos de (?:golpe|vida) temporales"));
	else if (/temporary hit points equal to your spellcasting ability modifier|puntos de (?:golpe|vida) temporales igual a tu modificador por característica de lanzamiento de (?:conjuros|hechizos)/i.test(text)) add("temp", undefined, undefined, true, undefined);
	if (!parts.length) {
		if (/\bregains?\s+hit points equal to half the (?:amount of )?(?:\w+ )?damage|recuperas?\s+(?:una cantidad de )?puntos de (?:golpe|vida) igual a la mitad del daño/i.test(root)) parts.push({ dice: "half_damage" });
		else if (/\bthe target regains all its hit points|el objetivo recupera todos sus puntos de (?:golpe|vida)/i.test(root)) parts.push({ dice: "all_hp" });
	}
	return parts.length ? [{ parts }] : undefined;
}

// ================================================================ si la supera

const HALF = /\bhalf as much damage on a successful|\btakes half (?:as much |the initial )?damage|(?:successful save:|^)\s*half as much damage/im;
const HALF_ES = /la mitad del daño si la supera|si la supera: la mitad del daño|(?<![\p{L}])recibe (?:solo )?la mitad del daño|^\s*la mitad del daño/imu;
/** «Mitad del daño» cuando el texto lo dice claramente; lo demás se queda vacío. */
export const halfOnSuccess = (body: SpellText): boolean => HALF.test(body.text) || HALF_ES.test(body.text);

// ================================================================ objetivos

const KIND: Record<string, string> = { creature: "creature", beast: "beast", humanoid: "humanoid", object: "object", criatura: "creature", bestia: "beast", humanoide: "humanoid", objeto: "object" };
const K_EN = "(creature|beast|humanoid|object)";
const K_ES = "(criatura|bestia|humanoide|objeto)";
const kind = (w: string): string => KIND[w.toLowerCase()];

/**
 * Los objetivos, si son varios («up to three creatures»), si suben («one additional creature for each…») o si son
 * voluntarios. Lo que no es a quién se lanza el conjuro (cuántos caben, cuántos se controlan, quién más viaja, «una
 * criatura voluntaria o un objeto») no cuenta.
 */
export function targetsField(body: SpellText, higherRaw: string): Obj | undefined {
	const { root } = body;
	const higher = plain(higherRaw);
	const many =
		new RegExp(`(?<!\\b(?:hold|control over)\\s)\\bup to (${N_EN})\\s+((?:falling|nonmagical|willing)\\s+)?${K_EN}s\\b(?! you have)`, "i").exec(root) ??
		new RegExp(`(?<!(?:albergar|control sobre)\\s)${START}(?:hasta(?:\\s+a)?|un máximo de)\\s+(${N_ES})\\s+()${K_ES}s${END}(\\s+voluntari[oa]s)?(?! que hayas animado)`, "iu").exec(root);
	const one = many
		? null
		: (new RegExp(`(?<!\\b(?:can be|you or|you, or|or|also teleport|also bring)\\s)\\b(?:a|an|one|the)\\s+willing\\s+${K_EN}\\b(?!\\s+or\\s+an?\\s)`, "i").exec(root) ??
			/\banother (creature) that is willing\b/i.exec(root) ??
			new RegExp(`(?<!(?:puede ser|[Tt]ú,? o|(?<![\\p{L}])o a|teletransportar a|llevar a)\\s)${START}(?:una?|la|el|otra)\\s+${K_ES}\\s+(?:que sea\\s+)?voluntari[oa]${END}(?!\\s+o\\s+(?:sobre\\s+)?una?\\s)`, "iu").exec(root));
	const up =
		new RegExp(`\\b(?:target|affect|animate)\\s+(${N_EN})\\s+additional\\s+${K_EN}s?\\b`, "i").exec(higher) ??
		new RegExp(`${START}(?:objetivo(?:\\s+a)?|afectar\\s+a|animar)\\s+(${N_ES})\\s+${K_ES}s?\\s+adicional(?:es)?${END}`, "iu").exec(higher);
	if (!many && !one && !up) return undefined;
	const willing = one || (many && (/willing/i.test(many[2] ?? "") || many[4]));
	return ordered({ count: many ? NUMBERS[many[1].toLowerCase()] : 1, what: kind(many?.[3] ?? one?.[1] ?? up?.[2] ?? ""), willing: !!willing, per_level: up ? NUMBERS[up[1].toLowerCase()] : undefined }, ["count", "what", "willing", "per_level"]);
}

// ================================================================ área

type AreaRead = (m: RegExpMatchArray) => Obj;
const SHAPE_ES: Record<string, string> = { cubo: "cube", cono: "cone", emanación: "emanation" };
const cylinder = (radius: string, height: string): Obj => ({ shape: "cylinder", size: Number(radius), height: Number(height) });
const AREAS: [RegExp, AreaRead][] = [
	[/(\d+)-foot[- ]radius,? (\d+)-foot[- ](?:high|tall) cylinder\b/gi, (m) => cylinder(m[1], m[2])],
	[/(\d+)-foot[- ](?:high|tall),? (\d+)-foot[- ]radius cylinder\b/gi, (m) => cylinder(m[2], m[1])],
	[/(\d+)-foot[- ](?:high|tall) cylinder with a (\d+)-foot radius/gi, (m) => cylinder(m[2], m[1])],
	[/(\d+)-foot[- ]radius sphere\b/gi, (m) => ({ shape: "sphere", size: Number(m[1]) })],
	[/(\d+)-foot (cube|cone|emanation)\b/gi, (m) => ({ shape: m[2].toLowerCase(), size: Number(m[1]) })],
	[/\bcube (\d+) feet on each side/gi, (m) => ({ shape: "cube", size: Number(m[1]) })],
	[/(?<![\p{L}])cilindro (?:de [^.,\d]{1,40} )?de (\d+) pies de radio y (\d+) pies de alt(?:o|ura)/giu, (m) => cylinder(m[1], m[2])],
	[/(?<![\p{L}])cilindro (?:de [^.,\d]{1,40} )?de (\d+) pies de alt(?:o|ura) y (\d+) pies de radio/giu, (m) => cylinder(m[2], m[1])],
	[/(?<![\p{L}])esfera (?:de [^.,\d]{1,40} )?de (\d+) pies de radio/giu, (m) => ({ shape: "sphere", size: Number(m[1]) })],
	[/(?<![\p{L}])(cubo|cono|emanación) de (\d+) pies?(?![\p{L}])/giu, (m) => ({ shape: SHAPE_ES[m[1].toLowerCase()], size: Number(m[2]) })],
];
/** Un límite de tamaño («no larger than a 20-foot Cube»), un trozo («any 5-foot Cube») o luz: no es el área del conjuro. */
const NOT_AREA = /(?:larger than an?|contained within an? (?:single )?|any|unoccupied|or water that fills an?|(?:mayor|grande) que un|contenido en un(?: único)?|equivalente a un|cualquier|desocupado de|que llene un|forma de(?: un)?)\s*$/i;
const LIGHT = /^[^.]{0,12}(?:with|of|de|con) (?:dim|luz)/i;

/** El área de un conjuro con alcance (el JSON no la da): la del texto, solo si es una y está clara. */
export function areaField(body: SpellText): Obj | undefined {
	const { text } = body;
	const found = new Map<string, Obj>();
	for (const [re, read] of AREAS) {
		for (const m of text.matchAll(re)) {
			const before = text.slice(Math.max(0, m.index - 60), m.index);
			// «must fit in a 5-foot Cube» (*Prestidigitación druídica*, *Elementalismo*): efectos pequeños, no un área.
			if (/\bfit (?:entirely )?(?:in|inside|within) an?\s*$|(?:caber|quepa|completo dentro) (?:en|de) un\s*$/i.test(before)) return undefined;
			const isLight = LIGHT.test(text.slice(m.index + m[0].length)) || /glyph glows|glifo brilla/i.test(before) || /llena de luz tenue una\s*$/i.test(before);
			if (isLight || NOT_AREA.test(before)) continue;
			const area = read(m);
			found.set(JSON.stringify(area), area);
		}
	}
	return found.size === 1 ? [...found.values()][0] : undefined;
}
