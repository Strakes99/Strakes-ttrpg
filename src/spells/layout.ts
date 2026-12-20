import { contentLanguage, TC, TranslationKey } from "../i18n";
import type { ConditionCatalog } from "../initiative/conditions";
import { signed } from "../statblock/compute";
import { ABILITIES, DAMAGE_TYPES, SKILLS } from "../statblock/data";
import { damageOfType } from "../statblock/damageColors";
import { areaSizeText, blockValues, conditionName, distance, distancesIn, keepLinks, LabelValue, listOr, RangeParts, rangeWithArea, SpellRowData, StatblockLayout } from "../statblock/layout";
import { DistanceUnit, PropertyBlock, propertyBlock, propertyRange, SpellFieldId, StatblockTemplate, TABLE_RANGE, Units, unitsOf } from "../statblock/template";
import { coinsText, coinsValue, formatCoins } from "./coins";
import { characterTier, COMPONENTS, CastingTime, Duration, Healing, Material, Scaling, scaledDice, scalingOf, Spell, SpellArea, SpellDamagePart } from "./data";

/**
 * La maqueta de un conjuro (1.8, paso 2; maqueta final de conjuros, secciones 2 y 5): el valor de cada campo de las
 * plantillas de conjuro (`SPELL_FIELD_IDS`) con su etiqueta, y lo que dibujan los bloques de conjuro (línea de nivel,
 * descripción y nivel superior). Sale como la de un statblock (`StatblockLayout`) para que `render.ts` lo dibuje con los
 * mismos bloques. Los textos van en el idioma del contenido (`TC`) y las distancias, con los metros y los pies de la
 * plantilla.
 */

const tk = (key: string, vars?: Record<string, string | number | null | undefined>) => TC(key as TranslationKey, vars);
const fmt = (n: number) => n.toLocaleString(contentLanguage(), { maximumFractionDigits: 2, useGrouping: false });
/** Kilómetros de unas millas, con un decimal; con los metros con la palabra, «kilómetros» (paso 11c.3i3e). */
const km = (miles: number, u: Units) => {
	const v = Math.round(miles * 16) / 10;
	return u.meters === "word" ? tk("spell.kmWord", { count: v, n: fmt(v) }) : tk("spell.km", { n: fmt(v) });
};

export interface SpellOptions {
	template: StatblockTemplate;
	/** Las condiciones (para sus nombres y enlaces). */
	catalog: ConditionCatalog;
}

/** La línea de nivel: «Evocación de nivel 3», «Truco de evocación»; `ordinal`, «3rd-level Evocation»; `withRitual`, «(ritual)» detrás. */
export function levelLine(sp: Spell, o: { ordinal?: boolean; withRitual?: boolean } = {}): string {
	const school = sp.school ? tk(`spell.school.${sp.school}`) : "";
	let line: string;
	if (sp.level === undefined) line = school;
	else if (sp.level === 0) line = sp.school ? tk("spell.cantripLine", { school: tk(`spell.schoolInLine.${sp.school}`) }) : tk("spell.cantrip");
	else if (!sp.school) line = tk("spell.levelOnly", { level: sp.level });
	else line = o.ordinal ? tk("spell.levelLineOrdinal", { level: tk(`spell.ordinal.${sp.level}`), school }) : tk("spell.levelLine", { level: sp.level, school });
	return o.withRitual && sp.ritual && line ? `${line} ${tk("spell.ritualNote")}` : line;
}

/**
 * Una salvación o prueba (paso 11c.3f): una característica con su nombre («Destreza»; en la tabla de conjuros, abreviada,
 * «DES», hasta el paso 11c.3i3d), una habilidad con el suyo («Historia») y otro texto, tal cual.
 */
function checkName(x: string): string {
	if ((ABILITIES as readonly string[]).includes(x)) return tk(`sbAttack.ability.${x}`);
	return x in SKILLS ? tk(`statblock.skill.${x}`) : x;
}

/** Un tiempo especial (paso 11c.3f): lo escrito o, sin texto, «Especial». */
function specialCast(c: CastingTime): string {
	return c.text ? keepLinks(c.text) : tk("spell.cast.special");
}

/** Un tiempo de lanzamiento: «Acción» o, con el número (y siempre en minutos y horas), «1 acción», «8 horas». */
function castText(c: CastingTime, withNumber: boolean): string {
	if (c.unit === "special") return specialCast(c);
	if (withNumber || c.amount !== 1 || c.unit === "minute" || c.unit === "hour") return tk(`spell.castN.${c.unit}`, { count: c.amount, n: fmt(c.amount) });
	return tk(`spell.cast.${c.unit}`);
}

/** El tiempo de lanzamiento: los tiempos unidos por «o» («Acción u 8 horas»), con el ritual y el desencadenante si se piden. */
function castingTimeValue(sp: Spell, b: PropertyBlock | undefined): string {
	const times = sp.casting_time.map((c) => castText(c, b?.withNumber === true));
	if (b?.withRitual === true && sp.ritual) times.push(tk("spell.ritualCast"));
	const text = times.length ? listOr(times) : "";
	const trigger = b?.withTrigger !== false && sp.trigger ? keepLinks(sp.trigger) : "";
	return text && trigger ? `${text}, ${trigger}` : text;
}

/** Una longitud: en pies, con la unidad de la plantilla (y metros, si toca); en millas, «5 millas» (y «(8 km)»). */
function lengthText(n: number, miles: boolean, u: Units): string {
	return miles ? milesText(n, u, "spell.miles") : distance(n, u);
}

/**
 * Unas millas (paso 11c.3i3e): con pies o casillas, en millas; con metros, en kilómetros; la principal y, si la otra
 * también está, entre paréntesis («5 millas (8 km)»).
 */
function milesText(n: number, u: Units, key: "spell.miles" | "spell.areaMiles"): string {
	const kind = (x: DistanceUnit) => (x === "meters" ? "km" : "mi");
	const main = kind(u.main);
	const other = u.also.some((x) => kind(x) !== main);
	const write = (k: "km" | "mi") => (k === "km" ? km(n, u) : tk(key, { count: n, n: fmt(n) }));
	return other ? `${write(main)} (${write(main === "km" ? "mi" : "km")})` : write(main);
}

/** El tamaño de un área en una frase («20 pies», «20-foot»; en millas, «5 millas», «5-mile»), como las áreas de los ataques. */
function areaSize(n: number, miles: boolean, u: Units): string {
	return miles ? milesText(n, u, "spell.areaMiles") : areaSizeText(n, u);
}

/** El área sin artículo: «esfera de 20 pies de radio», «20-foot-radius Sphere» (las frases de las áreas de los ataques). */
function areaText(a: SpellArea, u: Units): string {
	if (a.shape === "special") return specialArea(a, u);
	const miles = a.unit === "miles";
	const size = (n: number) => areaSize(n, miles, u);
	const text =
		a.size === undefined
			? tk(`sbAttack.shapeOnly.${a.shape}`)
			: a.shape === "line"
				? tk(a.width !== undefined ? "sbAttack.line" : "sbAttack.lineNoWidth", { length: size(a.size), width: a.width !== undefined ? size(a.width) : "" })
				: tk(`sbAttack.shape.${a.shape}`, { size: size(a.size) });
	return text.includes("§") ? text.slice(text.indexOf("§") + 1) : text;
}

/**
 * El área abreviada (`shortArea`, 2026-12-06): la forma y sus medidas, con los pies de la plantilla: «línea 120'×5'»,
 * «cono 60'», «Line 120 ft × 5 ft». Sin espacios alrededor del «×» solo con una unidad y con su símbolo pegado («'», «□»).
 */
function shortAreaText(a: SpellArea, u: Units): string {
	if (a.shape === "special") return specialArea(a, u);
	const shape = tk(`sbAttack.shapeOnly.${a.shape}`);
	const name = shape.includes("§") ? shape.slice(shape.indexOf("§") + 1) : shape;
	if (a.size === undefined) return name;
	const length = (n: number) => lengthText(n, a.unit === "miles", u);
	const glued = u.main === "feet" ? u.feet === "symbol" : u.main === "squares" && u.squares === "symbol";
	const by = glued && !u.also.length ? "×" : " × ";
	return `${name} ${length(a.size)}${a.width !== undefined ? by + length(a.width) : ""}`;
}

/** Un área especial (paso 11c.3f): lo escrito, con las distancias según la plantilla; sin texto, «especial». */
function specialArea(a: SpellArea, u: Units): string {
	return a.text ? keepLinks(distancesIn(a.text, u)) : tk("spell.area.special");
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(contentLanguage()) + s.slice(1);

/** El alcance sin el área: «Personal», «Toque», «150 pies»; «Especial» con su texto, lo escrito. */
function rangeOnly(r: NonNullable<Spell["range"]>, u: Units): string {
	if (r.type === "distance") return r.amount !== undefined ? lengthText(r.amount, r.unit === "miles", u) : "";
	// «Especial» con su texto (paso 11c.3f): lo escrito, con las distancias según la plantilla.
	if (r.type === "special" && r.text) return keepLinks(distancesIn(r.text, u));
	return tk(`spell.range.${r.type}`);
}

/**
 * El alcance con el área, según el bloque (1.10, paso 11c.3i3d; maqueta de formularios V2, «Fuera del formulario»): «Área»
 * (`rangeArea`; por defecto, solo con alcance Personal, «Personal (cono de 60 pies)»; `always`, con cualquiera; `none`,
 * nunca) y «Separación» (`areaJoin`; por defecto, entre paréntesis; `comma`, «150 pies, esfera de 20 pies de radio»;
 * `space`, «150' Esfera 20'»). Sin alcance escrito, o con «Sin “Personal”» (`withoutSelf`) y alcance Personal, solo el
 * área: «Línea 120'×5'».
 */
function rangeValue(sp: Spell, b: PropertyBlock | undefined, u: Units): string {
	return rangeWithArea(rangeParts(sp, u), propertyRange(b));
}

/** El alcance y el área por separado (`RangeParts`), para unirlos según la plantilla o la tabla. */
function rangeParts(sp: Spell, u: Units): RangeParts {
	const r = sp.range;
	return {
		text: r ? rangeOnly(r, u) : "",
		self: r?.type === "self",
		...(sp.area ? { area: areaText(sp.area, u), short: shortAreaText(sp.area, u) } : {}),
	};
}

/**
 * Un material: su texto y, si se piden (paso 4b, `withCost` y `withConsumed` del bloque Materiales; las plantillas de
 * serie no los muestran), entre paréntesis el coste y «se consume»: «un diamante (300 po, se consume)». El coste, como
 * se escribió o, con `convertCost` (paso 8; la Tarjeta de serie lo lleva), en oro, plata y cobre.
 */
function costText(m: Material, b?: PropertyBlock): string {
	if (!m.cost) return "";
	return b?.convertCost === true ? formatCoins(coinsValue(m.cost), (k) => tk(k)) : coinsText(m.cost, (k) => tk(k));
}
function materialText(m: Material, b?: PropertyBlock): string {
	const extra = [b?.withCost === true ? costText(m, b) : "", b?.withConsumed === true && m.consumed ? tk("spell.consumed") : ""].filter(Boolean);
	const text = keepLinks(m.text);
	return extra.length ? `${text} (${extra.join(", ")})` : text;
}

/** Los materiales, unidos por comas. */
const materialsText = (sp: Spell, b?: PropertyBlock) => sp.materials.map((m) => materialText(m, b)).join(", ");

/**
 * «V, S, M» y, con los materiales (`withMaterials`), «V, S, M (un trozo de hierro y una llama)»; con el coste y «se consume»
 * del propio bloque (1.10, paso 11c.3i2, C24), como en el bloque Materiales.
 */
function componentsValue(sp: Spell, b: PropertyBlock | undefined): LabelValue["parts"] & { value: string } {
	const text = sp.components.map((c) => tk(`spell.component.${c}`)).join(", ");
	const materials = b?.withMaterials !== false && sp.components.includes("m") ? materialsText(sp, b) : "";
	return { value: text && materials ? `${text} (${materials})` : text, main: text, ...(materials ? { sub: materials } : {}) };
}

/** La duración: «Instantánea», «1 minuto», «Concentración, hasta 10 minutos», «Hasta 8 horas», «Hasta que se disipe»… */
function durationValue(d: Duration | undefined, b?: PropertyBlock): string {
	if (!d) return "";
	switch (d.type) {
		case "instant":
			return tk("spell.duration.instant");
		case "special":
			// Con su texto (paso 11c.3f), lo escrito.
			return d.text ? keepLinks(d.text) : tk("spell.duration.special");
		case "permanent": {
			const ends = d.ends ?? [];
			const text = tk(ends.length === 2 ? "spell.duration.untilDispelledOrTriggered" : ends[0] === "dispel" ? "spell.duration.untilDispelled" : ends[0] === "trigger" ? "spell.duration.untilTriggered" : "spell.duration.permanent");
			// Permanente con concentración (1.10, paso 11c.3a): «Concentración, hasta que se disipe».
			return d.concentration && !b?.withoutConcentration ? tk("spell.duration.concentrationPermanent", { duration: text.charAt(0).toLowerCase() + text.slice(1) }) : text;
		}
		case "timed": {
			const time = d.amount !== undefined && d.unit ? tk(`spell.time.${d.unit}`, { count: d.amount, n: fmt(d.amount) }) : "";
			// «Sin “Concentración”» (2026-12-06): solo el tiempo; el «hasta» también es de la concentración. Sin tiempo, la palabra.
			if (d.concentration && time && b?.withoutConcentration) return time;
			// «Hasta»: con concentración va solo, salvo si se quitó (paso 11c.3f: «Concentración, 1 minuto»).
			const upTo = d.up_to ?? d.concentration === true;
			if (d.concentration) return time ? tk(upTo ? "spell.duration.concentrationUpTo" : "spell.duration.concentrationTime", { time }) : tk("spell.duration.concentration");
			return time && upTo ? tk("spell.duration.upTo", { time }) : time;
		}
	}
}

const damageType = (t: string) => ((DAMAGE_TYPES as readonly string[]).includes(t) ? tk(`sbAttack.dtype.${t}`) : t);
/**
 * «8d6 de fuego», «10d6 + 40 de fuerza», «1d10 + mod. de fuerza», «2d8 + mod.»: los dados, el bono, el modificador y el
 * tipo. Varias veces (`count`), delante y con paréntesis si se suma algo: «3 × (1d4 + 1) de fuerza», «3 × 2d6 de fuego».
 */
const effectPart = (p: SpellDamagePart | Healing) => {
	// El bono con espacios a los lados del signo («+ 40», «− 2»), como el «+ mod.».
	const bonus = p.bonus ? signed(p.bonus).replace(/^(.)/, "$1 ") : "";
	let roll = [p.dice ?? "", bonus, p.mod ? tk("spell.plusMod") : ""].filter(Boolean).join(" ");
	if ("count" in p && p.count && roll) roll = `${p.count} × ${bonus || p.mod ? `(${roll})` : roll}`;
	return [roll, "type" in p && p.type ? damageType(p.type) : ""].filter(Boolean).join(" ");
};

type ListFormatCtor = new (lang: string, o: { type: "conjunction" }) => { format(items: string[]): string };
const ListFormat = (Intl as unknown as { ListFormat?: ListFormatCtor }).ListFormat;
/** «5, 11 y 17», «5, 11, and 17». */
const listAnd = (items: string[]) => (ListFormat ? new ListFormat(contentLanguage(), { type: "conjunction" }).format(items) : items.join(", "));

/**
 * Lo que sube, para `withPerLevel` (paso 4b), según cuándo sube (paso 11c.3i4): «+1d6 por nivel», «+1d8 cada 2 niveles»,
 * «+1d10 en los niveles 5, 11 y 17» o, con otra condición, lo escrito detrás («+1d6 por cada objetivo más»). Los dados con
 * bono, con espacios: «+1d4 + 1 por nivel».
 */
/** Lo que sube, con espacios en el bono: «1d4+1» → «1d4 + 1». */
const spacedDice = (dice: string) => dice.replace(/([+-])(\d+)$/, (_m, sign: string, n: string) => ` ${sign === "-" ? "\u2212" : "+"} ${n}`);

function perLevelText(dice: string | undefined, sc: Scaling): string {
	if (!dice) return "";
	const text = spacedDice(dice);
	switch (sc.when) {
		case "slot":
			return tk("spell.perLevel", { dice: text });
		case "every":
			return tk("spell.perEvery", { dice: text, n: sc.every });
		case "character":
			return tk("spell.perCharacterLevel", { dice: text, count: sc.levels.length, levels: listAnd(sc.levels.map(String)) });
		case "other":
			return sc.text ? tk("spell.perOther", { dice: text, text: keepLinks(sc.text) }) : `+${text}`;
	}
}

/** Una parte de daño o la curación con lo que sube detrás, entre paréntesis, si se pide. */
const effectWithLevel = (p: SpellDamagePart | Healing, withLevel: boolean, sc: Scaling) => {
	const text = effectPart(p);
	const up = withLevel ? perLevelText(p.per_level, sc) : "";
	return up && text ? `${text} (${up})` : text;
};

/**
 * «Usar un espacio de conjuro de nivel superior» escrito solo (1.10, paso 11c.3i4; pedido del desarrollador el
 * 2026-12-19), para cuando la nota no lo trae: lo que sube del daño y de la curación, según cuándo sube, como en el
 * manual: «El daño aumenta en 1d6 por cada nivel de espacio de conjuro por encima de 3.», «El daño aumenta en 1d10 cuando
 * alcanzas el nivel 5 (2d10), 11 (3d10) y 17 (4d10).». Sin nada que suba, nada; tampoco por nivel de espacio en un truco,
 * en uno de nivel 9 o sin nivel.
 */
export function autoHigherLevel(sp: Spell): string {
	const sc = scalingOf(sp.level, sp.scaling);
	if ((sc.when === "slot" || sc.when === "every") && (sp.level === undefined || sp.level < 1 || sp.level >= 9)) return "";
	const sentence = (what: string, parts: (SpellDamagePart | Healing)[]) => {
		const ups = parts.filter((p) => p.per_level);
		if (!ups.length) return "";
		// Con varias partes que suben, cada una con su tipo: «1d6 de fuego y 1d6 radiante».
		const typed = ups.length > 1;
		const dice = listAnd([...new Set(ups.map((p) => [spacedDice(p.per_level ?? ""), typed && "type" in p && p.type ? damageType(p.type) : ""].filter(Boolean).join(" ")))]);
		const args = { what: tk(what), dice };
		switch (sc.when) {
			case "slot":
				return tk("spell.higher.slot", { ...args, level: sp.level ?? 0 });
			case "every":
				return tk("spell.higher.every", { ...args, n: sc.every, level: sp.level ?? 0 });
			case "character": {
				// Con una parte de dados que suben del mismo dado, lo que queda en cada nivel: «5 (2d10)».
				const one = ups.length === 1 && ups[0].dice ? ups[0] : undefined;
				const levels = sc.levels.map((l, i) => {
					const total = one?.dice ? scaledDice(one.dice, one.per_level, i + 1) : "";
					return total && total !== one?.dice ? `${l} (${total})` : String(l);
				});
				return tk("spell.higher.character", { ...args, count: levels.length, levels: listAnd(levels) });
			}
			case "other":
				return sc.text ? tk("spell.higher.other", { ...args, text: keepLinks(sc.text) }) : tk("spell.higher.plain", args);
		}
	};
	return [sentence("spell.higher.damage", sp.damage.flatMap((o) => o.parts)), sentence("spell.higher.healing", sp.healing ? [sp.healing] : [])].filter(Boolean).join(" ");
}

/** Un valor con sus trozos (`pieces`; los del daño, con su color); sin valor, nada. */
const withPieces = (v: LabelValue | undefined, pieces: (v: LabelValue) => NonNullable<LabelValue["pieces"]>): LabelValue | undefined => (v ? { ...v, pieces: pieces(v) } : v);

/**
 * El valor de cada campo de conjuro con su etiqueta. Los vacíos no están, salvo con `ifMissing` o `hideEmpty: false`. Las
 * opciones salen del primer bloque del campo o, con `own`, de ese bloque para su campo (1.10, paso 11c.3i2, C1).
 */
export function spellValues(sp: Spell, opts: SpellOptions, own?: PropertyBlock): Partial<Record<SpellFieldId, LabelValue>> {
	const { blocks, longLabels } = opts.template;
	const u = unitsOf(opts.template);
	const block = (field: SpellFieldId) => (own?.field === field ? own : propertyBlock(blocks, field));
	// Con etiquetas largas, «Tiempo de lanzamiento» en lugar de «Lanzamiento»; los demás campos no tienen forma larga.
	const label = (field: SpellFieldId) => tk(longLabels && field === "castingTime" ? "spell.labelLong.castingTime" : `spell.label.${field}`);
	const lv = (field: SpellFieldId, value: string): LabelValue | undefined => (value ? { label: label(field), value, field } : undefined);
	const yes = (on: boolean) => (on ? tk("spell.yes") : "");
	const scaling = scalingOf(sp.level, sp.scaling);
	// Con círculos (paso 4b), en partes: las letras se dibujan con sus círculos y los materiales van detrás (o, en un
	// cuadro, debajo).
	const componentsLv = (): LabelValue | undefined => {
		const b = block("components");
		const c = componentsValue(sp, b);
		const v = lv("components", c.value);
		return v && b?.withCircles ? { ...v, parts: { main: c.main, ...(c.sub ? { sub: c.sub } : {}) } } : v;
	};
	const damageLevel = block("damage")?.withPerLevel === true;
	/**
	 * «Daño» en trozos con su color (1.10, paso 10a; tras la segunda prueba, si una plantilla lo añade): cada parte con el
	 * de su tipo, como en las frases de los ataques; los «+» y los «o», sin color.
	 */
	const damageLv = (): LabelValue | undefined => {
		const plus = tk("sbAttack.plus");
		const or = ` ${tk("spell.or")} `;
		const v = lv("damage", sp.damage.map((o) => o.parts.map((p) => effectWithLevel(p, damageLevel, scaling)).join(plus)).join(or));
		return withPieces(v, () =>
			sp.damage.flatMap((o, i) => [
				...(i ? [{ text: or }] : []),
				...o.parts.flatMap((p, j) => [...(j ? [{ text: plus }] : []), { text: effectWithLevel(p, damageLevel, scaling), damage: damageOfType(p.type) }]),
			]),
		);
	};
	const book = sp.source && sp.page !== undefined ? tk("spell.book", { source: sp.source, page: sp.page }) : sp.source ?? (sp.page !== undefined ? tk("spell.pageOnly", { page: sp.page }) : "");
	const values: Record<SpellFieldId, LabelValue | undefined> = {
		level: lv("level", sp.level === undefined ? "" : sp.level === 0 ? tk("spell.cantrip") : String(sp.level)),
		school: lv("school", sp.school ? tk(`spell.school.${sp.school}`) : ""),
		castingTime: lv("castingTime", castingTimeValue(sp, block("castingTime"))),
		trigger: lv("trigger", sp.trigger ? keepLinks(sp.trigger) : ""),
		ritual: lv("ritual", yes(sp.ritual)),
		range: lv("range", rangeValue(sp, block("range"), u)),
		area: lv("area", sp.area ? capitalize(areaText(sp.area, u)) : ""),
		components: componentsLv(),
		// Sin M no hay materiales (2026-12-06: lo escrito se conserva en la nota, pero no se dibuja).
		materials: lv("materials", sp.components.includes("m") ? materialsText(sp, block("materials")) : ""),
		duration: lv("duration", durationValue(sp.duration, block("duration"))),
		concentration: lv("concentration", yes(sp.duration?.concentration === true)),
		attack: lv("attack", sp.attack ? tk(`sbForm.kind.${sp.attack}`) : ""),
		save: lv("save", sp.save.length ? listOr(sp.save.map((x) => checkName(x))) : ""),
		damage: damageLv(),
		healing: withPieces(
			lv("healing", sp.healing ? effectWithLevel(sp.healing, block("healing")?.withPerLevel === true, scaling) : ""),
			(v) => [{ text: v.value, damage: "healing" }],
		),
		conditions: lv("conditions", sp.conditions.map((c) => conditionName(c, opts.catalog)).join(", ")),
		// «Efecto breve» (1.10, paso 11c.3i3d): lo escrito, con las distancias según la plantilla.
		shortEffect: lv("shortEffect", sp.short_effect ? keepLinks(distancesIn(sp.short_effect, u)) : ""),
		origin: lv("origin", sp.origin.join(", ")),
		book: lv("book", book),
	};
	// Vacío, con «Visible aunque esté vacío» (`hideEmpty: false`; paso 11c.3i1, C21): su texto o «—» (como en los statblocks).
	const out: Partial<Record<SpellFieldId, LabelValue>> = {};
	for (const [field, v] of Object.entries(values) as [SpellFieldId, LabelValue | undefined][]) {
		const b = block(field);
		const missing = b?.hideEmpty === false ? b.ifMissing || "—" : undefined;
		if (v) out[field] = v;
		else if (missing) out[field] = { label: label(field), value: missing, field };
	}
	return out;
}

const CAST_ICONS: Partial<Record<CastingTime["unit"], "actions" | "bonus_actions" | "reactions">> = { action: "actions", bonus_action: "bonus_actions", reaction: "reactions" };

/** Un tiempo de lanzamiento abreviado (1.10, paso 11a; maqueta 6.4): «A», «AA», «R», «1 min», «1 hora»; varias acciones, «2 A». */
function shortCast(c: CastingTime): string {
	if (c.unit === "special") return specialCast(c);
	if (c.unit === "minute") return tk("statblock.spellTable.minutes", { n: fmt(c.amount) });
	if (c.unit === "hour") return tk("spell.castN.hour", { count: c.amount, n: fmt(c.amount) });
	const abbr = tk(`statblock.spellTable.cast.${c.unit}`);
	return c.amount === 1 ? abbr : `${fmt(c.amount)} ${abbr}`;
}

/**
 * La fila de un conjuro en la «Tabla de conjuros» de un statblock (1.10, paso 11a; maqueta 6.4): ritual, el tiempo abreviado
 * con el icono del primero, concentración, el alcance con el área (como «Sin “Personal”» y «Área abreviada»: «Emanación 30
 * pies»), las salvaciones abreviadas y el daño y la curación con su color. Con los metros y los pies de la plantilla.
 */
export function spellRowData(sp: Spell, template: StatblockTemplate, catalog?: ConditionCatalog, level?: number): SpellRowData {
	// En la hoja de un PJ (`level`, su nivel; paso 11c.3i4), lo que sube con el nivel del personaje, ya subido.
	const sc = scalingOf(sp.level, sp.scaling);
	const tier = sc.when === "character" ? characterTier(level, sc.levels) : 0;
	const up = <P extends SpellDamagePart | Healing>(p: P): P => (tier && p.dice ? { ...p, dice: scaledDice(p.dice, p.per_level, tier) } : p);
	const parts = sp.damage.map((o) => o.parts.map(up));
	const heal = sp.healing ? up(sp.healing) : undefined;
	const first = sp.casting_time[0];
	const iconKey = first ? CAST_ICONS[first.unit] : undefined;
	const range = rangeParts(sp, unitsOf(template));
	const plus = tk("sbAttack.plus");
	const or = ` ${tk("spell.or")} `;
	const damage: SpellRowData["damage"] = parts.flatMap((o, i) => [
		...(i ? [{ text: or }] : []),
		...o.flatMap((p, j) => [...(j ? [{ text: plus }] : []), { text: effectPart(p), damage: damageOfType(p.type) }]),
	]);
	// La curación con su palabra detrás, también en su color (1.10, paso 11c.3d, H3): «2d8 + mod. curación».
	const healing: SpellRowData["healing"] = heal ? [{ text: `${effectPart(heal)} ${tk("statblock.spellTable.healingWord")}`, damage: "healing" }] : [];
	return {
		ritual: sp.ritual,
		concentration: sp.duration?.concentration === true,
		time: sp.casting_time.map(shortCast).join(", "),
		...(iconKey ? { icon: { key: iconKey, label: tk(`spell.cast.${first.unit}`) } } : {}),
		range: rangeWithArea(range, TABLE_RANGE),
		rangeParts: range,
		save: sp.save.map((x) => checkName(x)).join("/"),
		damage,
		healing,
		// Para «Efecto» (paso 11c.3i3d): sin daño ni curación, las condiciones y el efecto breve.
		conditions: sp.conditions.map((c) => (catalog ? conditionName(c, catalog) : keepLinks(c))).join(", "),
		short: sp.short_effect ? keepLinks(distancesIn(sp.short_effect, unitsOf(template))) : "",
		// Para la tabla de armas (1.10, paso 11b): los trucos con tirada de ataque.
		// Con lo que sube con el nivel del personaje ya subido (paso 11c.3i4).
		...(sp.attack ? { attack: { damage: parts } } : {}),
	};
}

/**
 * Los datos de las filas de la «Tabla de conjuros» desde las notas (`StatblockOptions.spellRow`): `notes.read` da el conjuro
 * de un nombre y un libro (`SpellIndex`), o nada si no tiene nota o no es de D&D 5e.
 */
export const spellRowFor =
	(notes: { read(name: string, source?: string): Spell | undefined }, catalog?: ConditionCatalog) =>
	(name: string, source: string | undefined, template: StatblockTemplate, level?: number): SpellRowData | undefined => {
		const sp = notes.read(name, source);
		return sp && /^dnd5e(-|$)/i.test(sp.system) ? spellRowData(sp, template, catalog, level) : undefined;
	};

/** La maqueta completa de un conjuro, para `renderStatblock`. */
export function spellLayout(sp: Spell, opts: SpellOptions): StatblockLayout {
	const { template } = opts;
	// El icono del primer tiempo de lanzamiento, si es una acción, una acción adicional o una reacción (paso 4b).
	const first = sp.casting_time[0];
	const iconKey = first ? CAST_ICONS[first.unit] : undefined;
	const castIcon = iconKey ? { key: iconKey, label: tk(`spell.cast.${first.unit}`) } : undefined;
	const values = spellValues(sp, opts);
	return {
		name: sp.name,
		subtitle: levelLine(sp),
		subtitleWith: () => levelLine(sp),
		values,
		valueOf: blockValues(values, template.blocks, (b) => spellValues(sp, opts, b)),
		abilities: null,
		allSkills: null,
		sections: [],
		blocks: template.blocks,
		placed: [],
		...(template.appearance ? { appearance: template.appearance } : {}),
		spell: {
			levelLine: (o) => levelLine(sp, o),
			description: sp.description,
			// Sin texto, el que se escribe solo (paso 11c.3i4).
			higherLevel: sp.higher_level || autoHigherLevel(sp),
			cantrip: sp.level === 0,
			// Paso 4b: las Casillas, los círculos de los componentes y el icono del tiempo de lanzamiento.
			flags: {
				ritual: { label: tk(template.longLabels ? "spell.label.ritual" : "spell.flag.ritual"), on: sp.ritual },
				concentration: { label: tk(template.longLabels ? "spell.label.concentration" : "spell.flag.concentration"), on: sp.duration?.concentration === true },
			},
			components: COMPONENTS.map((c) => ({ letter: tk(`spell.component.${c}`), on: sp.components.includes(c) })),
			...(castIcon ? { castIcon } : {}),
		},
	};
}
