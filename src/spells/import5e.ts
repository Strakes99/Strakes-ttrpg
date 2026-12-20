import { copperToCoins, storedCoins } from "./coins";
import { ABILITIES, Ability, AREA_SHAPES, DAMAGE_TYPES, parseDice } from "../statblock/data";
import { DAMAGE_ES, entriesToMarkdown, isSource2024, plainText } from "../statblock/import5e";
import { CAST_UNITS, DURATION_UNITS, SCHOOLS, SPELL_KEYS } from "./data";

/**
 * Importar conjuros (1.8, paso 3; maqueta final de conjuros, sección 7): un conjuro del JSON (formato 5etools, sin
 * nombrarlo en la interfaz) a las propiedades de su nota. Los textos pasan a Markdown con las funciones del importador
 * de statblocks (`entriesToMarkdown`, `plainText`), que dejan las marcas de enlace y quitan las demás. El diálogo es el de
 * los statblocks (`statblock/importUi.ts`).
 *
 * Lo que sale del texto (los dados del daño, la curación, el ancho de una línea y los proyectiles) se busca en inglés y,
 * como en los statblocks, en el español de la traducción del desarrollador (2026-12-06): «{@damage 8d6} de daño de
 * fuego», «daño de fuego igual a {@damage 3d6}», «más tu modificador por característica de lanzamiento de conjuros»,
 * «recupera… puntos de golpe», «de 5 pies de ancho», «tres dardos» y «un dardo más».
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** ¿Es un conjuro? Nombre, nivel y escuela. */
export function isSpellJson(v: unknown): v is Obj {
	return isObj(v) && typeof v.name === "string" && typeof v.level === "number" && typeof v.school === "string";
}

const SCHOOL: Record<string, (typeof SCHOOLS)[number]> = { A: "abjuration", C: "conjuration", D: "divination", E: "enchantment", V: "evocation", I: "illusion", N: "necromancy", T: "transmutation" };
const ABILITY_BY_NAME: Record<string, Ability> = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
/** Las áreas del alcance «Personal (…)»; radio y semiesfera (de 2014) pasan a emanación. */
const AREA_RANGE: Record<string, string> = { radius: "emanation", hemisphere: "emanation" };
const MOD = "(\\s*(?:plus|\\+)\\s*your spellcasting ability modifier)?";
const MOD_ES = "(\\s*(?:más|\\+)\\s*tu modificador por característica de lanzamiento de conjuros)?";
/** Cómo escribe la traducción cada tipo de daño («de fuego», «cortante»). */
const DAMAGE_WORD_ES: Record<string, string> = Object.fromEntries(Object.entries(DAMAGE_ES).map(([es, id]) => [id, es]));
/** Tras el tipo no sigue otro («de daño de ácido, frío o fuego», a elegir): como en inglés, esos dados no son de ninguno. */
const NOT_LIST_ES = `(?!(?:,|\\s+[oy])\\s+(?:de\\s+)?(?:${Object.keys(DAMAGE_ES)
	.map((w) => w.replace(/^de /, ""))
	.join("|")})(?![\\p{L}]))`;

/** Todos los textos de unas entradas, sin convertir (para buscar en ellos). */
function rawTexts(v: unknown, out: string[] = []): string[] {
	if (typeof v === "string") out.push(v);
	else if (Array.isArray(v)) for (const x of v) rawTexts(x, out);
	else if (isObj(v)) for (const x of Object.values(v)) rawTexts(x, out);
	return out;
}

/** Las entradas con `{@status concentration}` como enlace a la condición Concentración. */
function withConcentration(v: unknown): unknown {
	if (typeof v === "string") return v.replace(/\{@status concentration(?:\|[^}]*)?\}/gi, "{@condition Concentration}");
	if (Array.isArray(v)) return v.map(withConcentration);
	if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withConcentration(x)]));
	return v;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Los dados de un tipo de daño en el texto: «{@damage 8d6} fire damage» o «Fire damage equal to {@damage 3d6}», lo que
 * se les suma («10d6 + 40», *Desintegrar*; leído con `parseDice`, el de los statblocks) y si suma el modificador. En
 * español, «{@damage 8d6} de daño de fuego» o «daño de fuego igual a {@damage 3d6}», con el modificador detrás.
 */
function damageDice(text: string, type: string): { dice: string; bonus?: number; mod: boolean } | null {
	const read = (m: RegExpExecArray | null) => {
		const d = m ? parseDice(m[1]) : undefined;
		return m && d ? { dice: d.dice, ...(d.bonus ? { bonus: d.bonus } : {}), mod: !!m[2] } : null;
	};
	const es = DAMAGE_WORD_ES[type];
	return (
		read(new RegExp(`\\{@damage ([^}|]+)[^}]*\\}${MOD}\\s+${escapeRe(type)}\\s+damage`, "i").exec(text)) ??
		read(new RegExp(`${escapeRe(type)}\\s+damage\\s+equal\\s+to\\s+\\{@damage ([^}|]+)[^}]*\\}${MOD}`, "i").exec(text)) ??
		(es
			? (read(new RegExp(`\\{@damage ([^}|]+)[^}]*\\}\\s+de\\s+daño\\s+${escapeRe(es)}(?![\\p{L}])${NOT_LIST_ES}${MOD_ES}`, "iu").exec(text)) ??
				read(new RegExp(`daño\\s+${escapeRe(es)}\\s+igual\\s+a\\s+\\{@damage ([^}|]+)[^}]*\\}${MOD_ES}`, "iu").exec(text)))
			: null)
	);
}

/** Los aumentos `{@scaledamage BASE|niveles|AUMENTO}` o `{@scaledice …}` de un texto, sin repetir: [base, aumento]. */
function scaling(text: string, tag: "scaledamage" | "scaledice"): [string, string][] {
	const seen = new Map<string, [string, string]>();
	for (const m of text.matchAll(new RegExp(`\\{@${tag} ([^}]*)\\}`, "g"))) {
		const p = m[1].split("|").map((x) => x.trim());
		if (p[0] && p[2]) seen.set(`${p[0]}|${p[2]}`, [p[0], p[2]]);
	}
	return [...seen.values()];
}

const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER_WORDS_ES: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };

/**
 * Cuántos proyectiles iguales lanza el conjuro: «three glowing darts» en el texto y «one more dart» (o «one additional
 * ray») en el nivel superior, los dos (*Proyectil Mágico*, *Rayo Abrasador*). Solo dardos y rayos: los «bolts» de
 * *Relámpago en Cadena* van cada uno a un objetivo y los «rays» de *Rociada Prismática* son efectos distintos.
 */
function projectiles(text: string, higher: string): number | undefined {
	const plain = (s: string) => s.replace(/\{@\w+ ([^}|]*)[^}]*\}/g, "$1");
	const m = /\b(two|three|four|five|six|seven|eight|nine|ten)\s+(?:[\w-]+\s+){0,2}?(dart|ray)s\b/i.exec(plain(text));
	if (m) return new RegExp(`\\bone\\s+(?:more|additional)\\s+${m[2]}\\b`, "i").test(plain(higher)) ? NUMBER_WORDS[m[1].toLowerCase()] : undefined;
	// En español el adjetivo va detrás: «tres dardos brillantes», «un dardo más», «un rayo adicional».
	const es = /(?<![\p{L}])(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(dardo|rayo)s(?![\p{L}])/iu.exec(plain(text));
	if (!es) return undefined;
	return new RegExp(`(?<![\\p{L}])un\\s+${es[2]}\\s+(?:más|adicional)(?![\\p{L}])`, "iu").test(plain(higher)) ? NUMBER_WORDS_ES[es[1].toLowerCase()] : undefined;
}

/**
 * El daño: el tipo siempre (`damageInflict`) y los dados cuando el texto los dice. Los tipos con dados van en una opción
 * (unidos por «más») y los que no tienen, cada uno en la suya (unidos por «o»). «+caract.» si suma el modificador. Lo que
 * sube: el aumento de `{@scaledamage}` en los conjuros con nivel y el de `scalingLevelDice` en los trucos, en la parte con
 * esos dados (o en la única parte); con varios aumentos, nada.
 */
function damageField(s: Obj, text: string, higher: string): Obj[] {
	const types = arr(s.damageInflict)
		.map((t) => str(t).toLowerCase())
		.filter((t) => (DAMAGE_TYPES as readonly string[]).includes(t));
	if (!types.length) return [];
	const parts = types.map((type) => ({ type, ...damageDice(text, type) }));
	let base: string | undefined;
	let step: string | undefined;
	if (s.level === 0) {
		const sld = s.scalingLevelDice;
		if (isObj(sld) && isObj(sld.scaling)) {
			base = str(sld.scaling["1"]) || undefined;
			step = base;
		}
	} else {
		const ups = scaling(higher, "scaledamage");
		if (ups.length === 1) [base, step] = ups[0];
	}
	const diced: Obj[] = parts.filter((p) => p.dice);
	// Varios proyectiles con el mismo daño, y uno más por nivel: las veces (`count`) y, como lo que sube, el daño de uno.
	const shots = diced.length === 1 ? projectiles(text, higher) : undefined;
	if (shots) {
		const p = diced[0];
		p.count = shots;
		if (!step) p.per_level = `${str(p.dice)}${typeof p.bonus === "number" ? (p.bonus > 0 ? `+${p.bonus}` : String(p.bonus)) : ""}`;
	}
	if (step) {
		const target = diced.find((p) => p.dice === base) ?? (diced.length === 1 ? diced[0] : undefined);
		if (target) Object.assign(target, { per_level: step });
	}
	// En el orden de la nota: dados, bono, tipo, «+caract.», las veces y lo que sube.
	const part = (p: Obj) => Object.fromEntries(["dice", "bonus", "type", "mod", "count", "per_level"].map((k): [string, unknown] => [k, p[k]]).filter(([, v]) => v !== undefined && v !== false));
	return [...(diced.length ? [{ parts: diced.map(part) }] : []), ...parts.filter((p) => !p.dice).map((p) => ({ parts: [part(p)] }))];
}

/**
 * La curación: de `{@scaledice BASE|niveles|AUMENTO}` en el nivel superior (la base y lo que sube), solo si el conjuro
 * cura (el texto dice «regain… hit points» o «restoring… Hit Points», como *Sanar*; *Rociada de Color* y *Dormir* de 2014 también usan `scaledice`). «+caract.»
 * si detrás de los dados dice «plus/+ your spellcasting ability modifier».
 */
function healingField(text: string, higher: string): Obj | undefined {
	const ups = scaling(higher, "scaledice");
	const plain = text.replace(/\{@\w+ ([^}|]*)[^}]*\}/g, "$1");
	if (ups.length !== 1 || !(/\b(?:regains?|restor\w*)\b[^.]*hit points/i.test(plain) || /(?<![\p{L}])(?:recuper|restablec|restaur)[^.]*puntos de golpe/iu.test(plain))) return undefined;
	const [dice, step] = ups[0];
	const mod = new RegExp(`\\{@dice ${escapeRe(dice)}[^}]*\\}${MOD}${MOD_ES}`, "i").exec(text)?.slice(1).find(Boolean);
	return { dice: /^\d+$/.test(dice) ? Number(dice) : dice, ...(mod ? { mod: true } : {}), per_level: /^\d+$/.test(step) ? Number(step) : step };
}

/**
 * Cuándo sube (1.10, paso 11c.3i4), solo si no es lo de por defecto: un truco con `scalingLevelDice` en otros niveles
 * que 5, 11 y 17 (`character` con ellos); un conjuro con nivel cuyo `{@scaledamage}` o `{@scaledice}` sube a saltos
 * iguales de más de uno («2,4,6,8», *Hoja de Fuego*, *Arma Espiritual*: `every`).
 */
function scalingField(s: Obj, higher: string): Obj | undefined {
	if (s.level === 0) {
		const list = (Array.isArray(s.scalingLevelDice) ? s.scalingLevelDice : [s.scalingLevelDice]).filter(isObj);
		const levels = [...new Set(list.flatMap((x) => (isObj(x.scaling) ? Object.keys(x.scaling) : [])).map(Number))].filter((n) => n > 1).sort((a, b) => a - b);
		return levels.length && levels.join(",") !== "5,11,17" ? { when: "character", levels } : undefined;
	}
	for (const m of higher.matchAll(/\{@scale(?:damage|dice) [^|}]*\|([^|}]*)\|/g)) {
		const levels = m[1].split(",").map((x) => Number(x.trim()));
		if (levels.length < 2 || levels.some((n) => !Number.isInteger(n))) continue;
		const step = levels[1] - levels[0];
		if (step > 1 && levels.every((n, i) => !i || n - levels[i - 1] === step)) return { when: "every", every: step };
	}
	return undefined;
}

/** Tiempos de lanzamiento (`bonus` → `bonus_action`); uno solo, como objeto. */
function castingTime(time: unknown): unknown {
	const list = arr(time).flatMap((t) => {
		if (!isObj(t)) return [];
		const unit = str(t.unit) === "bonus" ? "bonus_action" : str(t.unit);
		if (!(CAST_UNITS as readonly string[]).includes(unit)) return [];
		return [{ amount: num(t.number) ?? 1, unit }];
	});
	return list.length > 1 ? list.slice(0, 2) : list[0];
}

/** Alcance y área: las áreas del JSON son el alcance «Personal (…)»; el ancho de una línea sale del texto. */
function rangeAndArea(range: unknown, text: string): { range?: Obj; area?: Obj } {
	if (!isObj(range)) return {};
	const type = str(range.type);
	const d = isObj(range.distance) ? range.distance : {};
	const dtype = str(d.type);
	const amount = num(d.amount);
	if (type === "special") return { range: { type: "special" } };
	if (type === "point") {
		if (["self", "touch", "sight", "unlimited"].includes(dtype)) return { range: { type: dtype } };
		if ((dtype === "feet" || dtype === "miles") && amount !== undefined) return { range: { type: "distance", amount, unit: dtype } };
		return {};
	}
	const shape = AREA_RANGE[type] ?? type;
	if (!(AREA_SHAPES as readonly string[]).includes(shape)) return { range: { type: "self" } };
	const area: Obj = { shape };
	if (amount !== undefined) area.size = amount;
	if (shape === "line") {
		const width = /(\d+)(?:-foot-wide|\s+feet\s+wide|\s+pies\s+de\s+ancho)/i.exec(text);
		if (width) area.width = Number(width[1]);
	}
	if (dtype === "miles") area.unit = "miles";
	return { range: { type: "self" }, area };
}

/** Componentes y materiales (uno, con su texto, su coste en cobre y si se consume). */
function components(c: unknown): { components: string[]; materials: Obj[] } {
	if (!isObj(c)) return { components: [], materials: [] };
	const list = (["v", "s", "m"] as const).filter((k) => !!c[k]);
	const m = c.m;
	const materials = typeof m === "string" ? [{ text: plainText(m) }] : isObj(m) && str(m.text) ? [{ text: plainText(str(m.text)), ...(num(m.cost) ? { cost: storedCoins(copperToCoins(num(m.cost) ?? 0)) } : {}), ...(m.consume === true ? { consumed: true } : {}) }] : [];
	return { components: list, materials };
}

/** La duración (la primera): el «hasta» sin concentración pasa a `up_to`. */
function duration(v: unknown): Obj | undefined {
	const d = arr(v)[0];
	if (!isObj(d)) return undefined;
	const type = str(d.type);
	if (type === "instant" || type === "special") return { type };
	if (type === "permanent") {
		const ends = arr(d.ends).map(str).filter((e) => e === "dispel" || e === "trigger");
		return ends.length ? { type, ends } : { type };
	}
	if (type !== "timed") return undefined;
	const t = isObj(d.duration) ? d.duration : {};
	const unit = str(t.type);
	const out: Obj = { type };
	if ((DURATION_UNITS as readonly string[]).includes(unit)) Object.assign(out, { amount: num(t.amount) ?? 1, unit });
	if (d.concentration) out.concentration = true;
	else if (t.upTo) out.up_to = true;
	return out;
}

export interface ImportedSpell {
	name: string;
	source: string;
	/** Las propiedades de la nota, en el orden de `SPELL_KEYS` y sin las vacías. */
	data: Obj;
}

/** Convierte un conjuro. */
export function convertSpell(s: Obj): ImportedSpell {
	const source = str(s.source);
	const name = str(s.name).trim();
	const entries = withConcentration(s.entries);
	const higherEntries = withConcentration(arr(s.entriesHigherLevel).flatMap((e) => (isObj(e) ? arr(e.entries) : [e])));
	const text = rawTexts(entries).join("\n");
	const higher = rawTexts(higherEntries).join("\n");
	const times = arr(s.time).filter(isObj);
	const trigger = times.map((t) => str(t.condition)).find(Boolean);
	const attacks = arr(s.spellAttack).map((a) => str(a).toUpperCase());
	const comps = components(s.components);
	const data: Obj = {
		spell: isSource2024(source, s) ? "dnd5e-2024" : "dnd5e-2014",
		name,
		level: num(s.level),
		school: SCHOOL[str(s.school).toUpperCase()],
		ritual: isObj(s.meta) && s.meta.ritual === true ? true : undefined,
		casting_time: castingTime(s.time),
		trigger: trigger ? plainText(trigger) : undefined,
		...rangeAndArea(s.range, text),
		components: comps.components,
		materials: comps.materials,
		duration: duration(s.duration),
		description: entriesToMarkdown(entries),
		higher_level: entriesToMarkdown(higherEntries),
		attack: attacks.includes("M") && attacks.includes("R") ? "both" : attacks.includes("M") ? "melee" : attacks.includes("R") ? "ranged" : undefined,
		save: arr(s.savingThrow)
			.map((x) => ABILITY_BY_NAME[str(x).toLowerCase()])
			.filter((a): a is Ability => !!a)
			.sort((a, b) => ABILITIES.indexOf(a) - ABILITIES.indexOf(b)),
		damage: damageField(s, text, higher),
		healing: healingField(text, higher),
		scaling: scalingField(s, higher),
		conditions: arr(s.conditionInflict).map((c) => str(c).toLowerCase()).filter(Boolean),
		source: source || undefined,
		page: num(s.page),
	};
	const empty = (v: unknown) => v === undefined || v === "" || (Array.isArray(v) && !v.length);
	const ordered = Object.fromEntries(SPELL_KEYS.filter((k) => k in data && !empty(data[k])).map((k) => [k, data[k]]));
	return { name, source, data: ordered };
}

/** «Truco · Evocación», «Nivel 2 · Abjuración · Ritual»: lo que se ve de cada conjuro en la lista del diálogo (sin traducir). */
export function spellSummary(s: Obj): { level: number; school: string; ritual: boolean } {
	return { level: num(s.level) ?? 0, school: SCHOOL[str(s.school).toUpperCase()] ?? "", ritual: isObj(s.meta) && s.meta.ritual === true };
}

/**
 * La nota que ya tiene este conjuro (o null): la del nombre, salvo que sea de otro libro; entonces, la del nombre con el
 * libro detrás («SP-Fireball (XPHB)»), la que crearía la importación. Sin ella, reimportar el conjuro del segundo libro
 * creaba «SP-Fireball (XPHB) 2» sin preguntar (revisión del paso 8). `find` busca la nota por nombre (sin prefijo ni
 * sufijo) y `sourceOf` da su propiedad `source`.
 */
export function spellDuplicate<F>(find: (name: string) => F | null, sourceOf: (file: F) => unknown, name: string, source: string): F | null {
	const file = find(name);
	if (!file) return null;
	const own = sourceOf(file);
	return typeof own === "string" && own && source && own !== source ? find(`${name} (${source})`) : file;
}
