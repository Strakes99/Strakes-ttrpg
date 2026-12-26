import { arr, isObj, Raw as Obj, rawStr as str } from "../statblock/readers";
import { ABILITIES, Ability, AREA_SHAPES } from "../statblock/data";
import { entriesToMarkdown, isSource2024, plainText } from "../statblock/import5e";
import { CAST_UNITS, DURATION_UNITS, SCHOOLS, SPELL_KEYS } from "./data";
import { areaField, damageField, halfOnSuccess, healingField, spellText, targetsField } from "./importText";

/**
 * Importar conjuros (1.8, paso 3; maqueta final de conjuros, sección 7): un conjuro del JSON (formato 5etools, sin
 * nombrarlo en la interfaz) a las propiedades de su nota. Los textos pasan a Markdown con las funciones del importador
 * de statblocks (`entriesToMarkdown`, `plainText`), que dejan las marcas de enlace y quitan las demás. El diálogo es el de
 * los statblocks (`statblock/importUi.ts`).
 *
 * Lo que sale del texto (daño, curación, «si la supera», objetivos y el área de los conjuros con alcance) lo lee
 * `importText.ts`, en inglés y en el español de la traducción del desarrollador.
 */

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** ¿Es un conjuro? Nombre, nivel y escuela. */
export function isSpellJson(v: unknown): v is Obj {
	return isObj(v) && typeof v.name === "string" && typeof v.level === "number" && typeof v.school === "string";
}

const SCHOOL: Record<string, (typeof SCHOOLS)[number]> = { A: "abjuration", C: "conjuration", D: "divination", E: "enchantment", V: "evocation", I: "illusion", N: "necromancy", T: "transmutation" };
const ABILITY_BY_NAME: Record<string, Ability> = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
/** Las áreas del alcance «Personal (…)»; radio y semiesfera (de 2014) pasan a emanación. */
const AREA_RANGE: Record<string, string> = { radius: "emanation", hemisphere: "emanation" };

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

/** Alcance y área: las áreas del JSON son el alcance «Personal (…)»; el ancho de una línea sale del texto (el área de los demás, `areaField`). */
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

/** Componentes y materiales (uno, con su texto; obligatorio si tiene coste o se consume). */
function components(c: unknown): { components: string[]; materials: Obj[] } {
	if (!isObj(c)) return { components: [], materials: [] };
	const list = (["v", "s", "m"] as const).filter((k) => !!c[k]);
	const m = c.m;
	const materials = typeof m === "string" ? [{ text: plainText(m) }] : isObj(m) && str(m.text) ? [{ text: plainText(str(m.text)), ...(num(m.cost) || m.consume === true ? { required: true } : {}) }] : [];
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
	const body = spellText(entries);
	const ranged = rangeAndArea(s.range, text);
	const saves = arr(s.savingThrow)
		.map((x) => ABILITY_BY_NAME[str(x).toLowerCase()])
		.filter((a): a is Ability => !!a)
		.sort((a, b) => ABILITIES.indexOf(a) - ABILITIES.indexOf(b));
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
		range: ranged.range,
		area: ranged.area ?? areaField(body),
		targets: targetsField(body, higher),
		components: comps.components,
		materials: comps.materials,
		duration: duration(s.duration),
		description: entriesToMarkdown(entries),
		higher_level: entriesToMarkdown(higherEntries),
		attack: attacks.includes("M") && attacks.includes("R") ? "both" : attacks.includes("M") ? "melee" : attacks.includes("R") ? "ranged" : undefined,
		save: saves,
		save_success: saves.length && halfOnSuccess(body) ? "half" : undefined,
		damage: damageField(s, body, higher),
		healing: healingField(body, higher),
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
