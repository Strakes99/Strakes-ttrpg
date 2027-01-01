import { contentLanguage, TC, TranslationKey } from "../i18n";
import type { ConditionCatalog } from "../initiative/conditions";
import { signed } from "../statblock/compute";
import { CREATURE_TYPES, DAMAGE_TYPES, DamageType, damageTypesOf } from "../statblock/data";
import { damageOfType, DamagePiece } from "../statblock/damageColors";
import { inlineOnly } from "../statblock/highlight";
import { areaSizeText, blockValues, capitalize, checkLabel, damageWithType, fmt, listAnd, milesText, conditionName, distance, distancesIn, keepLinks, LabelValue, listOr, plainLinks, plainTags, RangeParts, rangeWithArea, SpellRowData, StatblockLayout, TABLE_PLUS } from "../statblock/layout";
import { PropertyBlock, propertyBlock, propertyRange, SpellFieldId, StatblockTemplate, TABLE_RANGE, Units, unitsOf } from "../statblock/template";
import { activeOptions, characterTier, COMPONENTS, CastingTime, Duration, Healing, HEALING_TYPES, isHealingText, optionsByLevel, parseRepeats, Scaling, scaledPart, scalingOf, Spell, SpellArea, SpellDamagePart, SpellTargets, TARGET_KINDS } from "./data";

/**
 * La maqueta de un conjuro (1.8, paso 2; maqueta final de conjuros, secciones 2 y 5): el valor de cada campo de las
 * plantillas de conjuro (`SPELL_FIELD_IDS`) con su etiqueta, y lo que dibujan los bloques de conjuro (línea de nivel,
 * descripción y nivel superior). Sale como la de un statblock (`StatblockLayout`) para que `render.ts` lo dibuje con los
 * mismos bloques. Los textos van en el idioma del contenido (`TC`) y las distancias, con los metros y los pies de la
 * plantilla.
 */

const tk = (key: string, vars?: Record<string, string | number | null | undefined>) => TC(key as TranslationKey, vars);

interface SpellOptions {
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

/** El desencadenante, con formato de una línea (1.11, punto 5.15). */
const triggerText = (sp: Spell) => (sp.trigger ? inlineOnly(keepLinks(sp.trigger)) : "");
/** El efecto breve, con las distancias según la plantilla y formato de una línea (1.11, punto 5.15). */
const shortEffectText = (sp: Spell, u: Units) => (sp.short_effect ? inlineOnly(keepLinks(distancesIn(sp.short_effect, u))) : "");

/** El tiempo de lanzamiento: los tiempos unidos por «o» («Acción u 8 horas»), con el ritual y el desencadenante (`trigger`) si se piden. */
function castingTimeValue(sp: Spell, b: PropertyBlock | undefined): { text: string; trigger: string } {
	const times = sp.casting_time.map((c) => castText(c, b?.withNumber === true));
	if (b?.withRitual === true && sp.ritual) times.push(tk("spell.ritualCast"));
	const text = times.length ? listOr(times) : "";
	const trigger = b?.withTrigger !== false && text ? triggerText(sp) : "";
	return { text: trigger ? `${text}, ${trigger}` : text, trigger };
}

/** Una longitud: en pies, con la unidad de la plantilla (y metros, si toca); en millas, «5 millas» (y «(8 km)»). */
function lengthText(n: number, miles: boolean, u: Units): string {
	return miles ? milesText(n, u, "spell.miles") : distance(n, u);
}

/** El área sin artículo: «esfera de 20 pies de radio», «20-foot-radius Sphere» (las frases de las áreas de los ataques). */
function areaText(a: SpellArea, u: Units): string {
	if (a.shape === "special") return specialArea(a, u);
	const miles = a.unit === "miles";
	const size = (n: number) => areaSizeText(n, u, miles);
	const text =
		a.size === undefined
			? tk(`sbAttack.shapeOnly.${a.shape}`)
			: a.shape === "cylinder" && a.height !== undefined
				? tk("sbAttack.cylinder", { size: size(a.size), height: size(a.height) })
			: a.shape === "line"
				? tk(a.width !== undefined ? "sbAttack.line" : "sbAttack.lineNoWidth", { length: size(a.size), width: a.width !== undefined ? size(a.width) : "" })
				: tk(`sbAttack.shape.${a.shape}`, { size: size(a.size) });
	return text.includes("§") ? text.slice(text.indexOf("§") + 1) : text;
}

/**
 * El área abreviada (`shortArea`, 2026-12-06): la forma y sus medidas, con los pies de la plantilla: «línea 120'×5'», «cilindro 10'×40'»,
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
	const second = a.shape === "line" ? a.width : a.shape === "cylinder" ? a.height : undefined;
	return `${name} ${length(a.size)}${second !== undefined ? by + length(second) : ""}`;
}

/** Un área especial (paso 11c.3f): lo escrito, con las distancias según la plantilla; sin texto, «especial». */
function specialArea(a: SpellArea, u: Units): string {
	return a.text ? keepLinks(distancesIn(a.text, u)) : tk("spell.area.special");
}

/** ¿Es `what` un objetivo conocido (`TARGET_KINDS`), con su plural, su género y su idioma? */
const knownTarget = (what: string) => (TARGET_KINDS as readonly string[]).includes(what);
/**
 * A quién, en singular o en plural: «criaturas», «humanoide»; un texto propio, tal cual; sin nada, «objetivos». Los tipos de
 * criatura, en minúscula en español y con mayúscula en inglés, como en los libros.
 */
export function targetName(what: string | undefined, plural: boolean): string {
	if (what && !knownTarget(what)) return keepLinks(what);
	if (!what || !(CREATURE_TYPES as readonly string[]).includes(what)) return tk(`spell.target.${what ?? "target"}${plural ? ".pl" : ""}`);
	const name = tk(`statblock.type.${what}${plural ? ".pl" : ""}`);
	return contentLanguage() === "en" ? name : name.toLocaleLowerCase(contentLanguage());
}
/**
 * Los objetivos (1.11, punto 5.17): «3 criaturas», «1 criatura voluntaria», «2 objetivos voluntarios». «Voluntario», con el
 * género de lo conocido o, en un texto propio, el de su primera palabra (acabada en «-a» o «-as», femenino).
 */
function spellTargets(tg: SpellTargets | undefined): string {
	if (!tg) return "";
	const { count, what } = tg;
	const name = targetName(what, count !== 1);
	if (!tg.willing) return `${count} ${name}`;
	const gender = !what ? "m" : !knownTarget(what) ? (/^\S*as?$/i.test(plainLinks(plainTags(what)).trim().split(/\s/)[0]) ? "f" : "m") : (CREATURE_TYPES as readonly string[]).includes(what) ? tk(`statblock.type.${what}.gender`) : what === "creature" ? "f" : "m";
	return `${count} ${tk(`spell.willing${gender === "f" ? ".f" : ""}`, { count, who: name })}`;
}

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
function rangeParts(sp: Spell, u: Units, targets?: SpellTargets): RangeParts {
	const r = sp.range;
	return {
		text: r ? rangeOnly(r, u) : "",
		self: r?.type === "self",
		...(sp.area ? { area: areaText(sp.area, u), short: shortAreaText(sp.area, u) } : {}),
		...(targets ? { targets: spellTargets(targets) } : {}),
	};
}

/** Los materiales, unidos por comas. */
const materialsText = (sp: Spell) => sp.materials.map((m) => keepLinks(m.text)).join(", ");

/** Los materiales que un canalizador mágico no sustituye («Requerido»; 1.11, punto 5.20), en texto; sin M, ninguno. */
/** El icono del primer tiempo de lanzamiento, si es una acción, una acción adicional o una reacción (paso 4b). */
function castIconOf(sp: Spell) {
	const first = sp.casting_time[0];
	const key = first ? CAST_ICONS[first.unit] : undefined;
	return key ? { key, label: tk(`spell.cast.${first.unit}`) } : undefined;
}
const requiredText = (sp: Spell) => (sp.components.includes("m") ? sp.materials.filter((m) => m.required).map((m) => plainLinks(plainTags(m.text))).join(", ") : "");

/**
 * «V, S, M» y, con los materiales (`withMaterials`), «V, S, M (un trozo de hierro y una llama)».
 */
function componentsValue(sp: Spell, b: PropertyBlock | undefined): LabelValue["parts"] & { value: string } {
	const text = sp.components.map((c) => tk(`spell.component.${c}`)).join(", ");
	const materials = b?.withMaterials !== false && sp.components.includes("m") ? materialsText(sp) : "";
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

/** El tipo en una frase («de fuego», «de fuego o radiante»); en la tabla y en la ficha, `damageWithType`. */
const damageType = (type: DamageType | undefined) => listOr(damageTypesOf(type).map((t) => ((DAMAGE_TYPES as readonly string[]).includes(t) ? tk(`sbAttack.dtype.${t}`) : t)));
/**
 * «8d6», «10d6 + 40», «1d10 + mod.»: los dados, el bono y el modificador. Varias veces (`count`), delante y con paréntesis si
 * se suma algo: «3 × (1d4 + 1)», «3 × 2d6».
 */
const rollText = (p: SpellDamagePart | Healing) => {
	// El bono con espacios a los lados del signo («+ 40», «− 2»), como el «+ mod.».
	const bonus = p.bonus ? signed(p.bonus).replace(/^(.)/, "$1 ") : "";
	// Sin dados delante, el modificador va sin el «+» (*Heroísmo*: «mod. PG temporales»).
	const roll = [p.dice ?? "", bonus, p.mod ? tk("spell.plusMod") : ""].filter(Boolean).join(" ").replace(/^\+ /, "");
	return p.count && roll ? `${p.count} × ${bonus || p.mod ? `(${roll})` : roll}` : roll;
};
/** Una curación con texto: «Mitad del daño», «Todos los PG» o lo escrito. */
const healingLabel = (text: string) => (isHealingText(text) ? tk(`spell.healingText.${text}`) : keepLinks(text));
/** El color de una parte de la curación: el de la curación, el de los PG temporales o el de los máximos (1.11). */
const healingColor = (p: Healing) => p.type ?? "healing";
/**
 * Una parte de la curación en la ficha (1.11): «2d8 + mod.», «2d4 + 4 PG temporales», «Mitad del daño en PG temporales».
 * `named`, «5 de curación»: con otras que dan PG temporales o máximos, para distinguirla. `tail`, lo que sube. `same`, la
 * de otro nivel con el mismo tipo que la anterior (1.12): solo los dados.
 */
function healingPart(p: Healing, named: boolean, first: boolean, tail: string, same = false): string {
	if (p.text) {
		const label = healingLabel(p.text);
		const text = first || !isHealingText(p.text) ? label : label.charAt(0).toLocaleLowerCase() + label.slice(1);
		return p.type ? tk("spell.healingAs", { what: text, type: tk(`spell.healingType.${p.type}`) }) : text;
	}
	return [rollText(p), !same && (p.type || named) ? tk(`spell.healingType.${healingColor(p)}`) : "", tail].filter(Boolean).join(" ");
}
/** Una parte de la curación en la tabla de conjuros: «2d8 curación», «5 PG máx.», «cura la mitad del daño», «da … en PG temp.». */
function healingCell(p: Healing): string {
	const type = tk(`statblock.spellTable.healingType.${healingColor(p)}`);
	if (!p.text) return `${rollText(p)} ${type}`;
	const what = isHealingText(p.text) ? tk(`statblock.spellTable.heals.${p.text}`) : healingLabel(p.text);
	return p.type ? tk("statblock.spellTable.gives", { what, type }) : tk("statblock.spellTable.heals", { what });
}

/** Lo que sube, con espacios en el bono: «1d4+1» → «1d4 + 1». */
const spacedDice = (dice: string) => dice.replace(/([+-])(\d+)$/, (_m, sign: string, n: string) => ` ${sign === "-" ? "\u2212" : "+"} ${n}`);

/**
 * Lo que sube, para `withPerLevel` (paso 4b), según cuándo sube (paso 11c.3i4): «+1d6 por nivel», «+1d8 cada 2 niveles»,
 * «+1d10 en los niveles 5, 11 y 17» o, con otra condición, lo escrito detrás («+1d6 por cada objetivo más»). Los dados con
 * bono, con espacios: «+1d4 + 1 por nivel».
 */
function perLevelText(dice: string | undefined, sc: Scaling): string {
	if (!dice) return "";
	const repeats = parseRepeats(dice);
	const text = repeats ? tk("spell.times", { count: repeats }) : spacedDice(dice);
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

/** Lo que sube, entre paréntesis, si se pide. */
const levelTail = (p: SpellDamagePart | Healing, withLevel: boolean, sc: Scaling) => {
	const up = withLevel ? perLevelText(p.per_level, sc) : "";
	return up ? `(${up})` : "";
};

/**
 * Lo que pasa a ser el daño o la curación en cada nivel del personaje (1.12): «El daño pasa a ser 1d10 en el nivel 5, 1d12 en
 * el 11 y 2d6 en el 17.», sin el modificador. El tipo, solo si cambia o si no hay nada antes del primer nivel.
 */
function replacedText(what: string, options: readonly { parts: SpellDamagePart[]; from?: number }[], plural = false): string {
	// Lo que aún no tiene dados (solo el tipo) no se dice.
	const written = options.map((o) => ({ ...o, parts: o.parts.filter((p) => rollText(p)) })).filter((o) => o.parts.length);
	const groups = optionsByLevel(written);
	const later = groups.filter((g) => g.level > 1);
	if (!later.length) return "";
	const typed = groups.length === later.length || new Set(groups.flatMap((g) => g.options.map((o) => o.parts.map((p) => String(p.type)).join()))).size > 1;
	const one = (o: { parts: SpellDamagePart[] }) => o.parts.map((p) => [rollText({ ...p, mod: p.dice ? undefined : p.mod }), typed ? damageType(p.type) : ""].filter(Boolean).join(" ")).join(tk("sbAttack.plus"));
	const said = groups.map((g) => ({ level: g.level, what: listOr(g.options.map(one)) }));
	// Un nivel que deja lo mismo que el anterior no se dice.
	const changes = said.filter((g, i) => g.level > 1 && g.what !== said[i - 1]?.what);
	if (!changes.length) return "";
	const steps = changes.map((g, i) => tk(i ? "spell.higher.atNextLevel" : "spell.higher.atLevel", g));
	return `${tk(what)} ${tk(plural ? "spell.higher.becomesPlural" : "spell.higher.becomes", { list: listAnd(steps) })}.`;
}

/**
 * «Usar un espacio de conjuro de nivel superior» escrito solo (1.10, paso 11c.3i4; pedido del desarrollador el
 * 2026-12-19), para cuando la nota no lo trae: lo que sube del daño, de la curación y de los objetivos (1.11), según cuándo sube, como en el
 * manual: «El daño aumenta en 1d6 por cada nivel de espacio de conjuro por encima de 3.», «El daño aumenta en 1d10 cuando
 * alcanzas el nivel 5 (2d10), 11 (3d10) y 17 (4d10).». Sin nada que suba, nada; tampoco por nivel de espacio en un truco,
 * en uno de nivel 9 o sin nivel.
 */
export function autoHigherLevel(sp: Spell): string {
	const sc = scalingOf(sp.level, sp.scaling);
	// Lo que cambia de dados con el nivel del personaje (1.12), sea cual sea el del conjuro.
	const ofType = (parts: Healing[], type?: Healing["type"]) => parts.filter((p) => p.type === type && !p.text).map(({ type: _type, ...p }): SpellDamagePart => p);
	const byType = (type?: Healing["type"]) => sp.healing.map((o) => ({ ...o, parts: ofType(o.parts, type) }));
	// Si de un nivel a otro cambia lo que da la curación (curar, PG temporales, un texto), una frase por tipo no lo contaría: ninguna.
	const kinds = optionsByLevel(sp.healing).map((g) => [...new Set(g.options.flatMap((o) => o.parts.filter((p) => p.text || rollText(p)).map((p) => p.text ?? healingColor(p))))].sort().join());
	const heals = new Set(kinds).size > 1 ? [] : [replacedText("spell.higher.healing", byType()), ...HEALING_TYPES.map((type) => replacedText(`spell.higher.${type}`, byType(type), true))];
	const replaced = [replacedText("spell.higher.damage", sp.damage), ...heals].filter(Boolean);
	if ((sc.when === "slot" || sc.when === "every") && (sp.level === undefined || sp.level < 1 || sp.level >= 9)) return replaced.join(" ");
	/** «{{change}} por cada nivel…»; `total`, lo que queda la vez `n` que sube, si se sabe. */
	const close = (change: string, total: (n: number) => string = () => "", from = 0) => {
		switch (sc.when) {
			case "slot":
				return tk("spell.higher.slot", { change, level: sp.level ?? 0 });
			case "every":
				return tk("spell.higher.every", { change, n: sc.every, level: sp.level ?? 0 });
			case "character": {
				const levels = sc.levels.filter((l) => l > from).map((l, i) => {
					const t = total(i + 1);
					return t && t !== total(0) ? `${l} (${t})` : String(l);
				});
				return tk("spell.higher.character", { change, count: levels.length, levels: listAnd(levels) });
			}
			case "other":
				return sc.text ? tk("spell.higher.other", { change, text: keepLinks(sc.text) }) : tk("spell.higher.plain", { change });
		}
	};
	/** `plural`, con el verbo en plural («Los PG temporales aumentan…»). */
	const sentence = (what: string, parts: (SpellDamagePart & { from?: number })[], plural = false) => {
		const ups = parts.filter((p) => p.per_level);
		if (!ups.length) return "";
		// Lo que empieza en un nivel del personaje sube a partir de él, como en la hoja de un PJ (`raised`; 1.12, punto 27).
		const from = Math.min(...ups.map((p) => p.from ?? 0));
		if (sc.when === "character" && !sc.levels.some((l) => l > from)) return "";
		// Los dados y los números, «aumenta en 1d6»; las repeticiones, «se repite 1 vez más» (1.11, punto 5.9).
		const dice = ups.filter((p) => !parseRepeats(p.per_level));
		const repeats = new Set(ups.map((p) => parseRepeats(p.per_level)).filter((n) => n !== undefined));
		// Con varias partes que suben, cada una con su tipo: «1d6 de fuego y 1d6 radiante».
		const typed = dice.length > 1;
		const amounts = listAnd([...new Set(dice.map((p) => [spacedDice(p.per_level ?? ""), typed ? damageType(p.type) : ""].filter(Boolean).join(" ")))]);
		const gain = listAnd([...(amounts ? [tk(plural ? "spell.higher.increasesPlural" : "spell.higher.increases", { dice: amounts })] : []), ...[...repeats].map((count) => tk(plural ? "spell.higher.repeatsPlural" : "spell.higher.repeats", { count }))]);
		// Con una sola parte que sube, lo que queda en cada nivel, sin el modificador: «5 (2d10)», «5 (2 × 1d10)».
		const one = ups.length === 1 && ups[0].dice ? { ...ups[0], mod: undefined } : undefined;
		return close(`${tk(what)} ${gain}`, (n) => (one ? rollText(scaledPart(one, n)) : ""), from);
	};
	/** Las partes de todas las opciones, cada una con el nivel en el que empieza la suya. */
	const withFrom = <P>(options: readonly { parts: P[]; from?: number }[]) => options.flatMap((o) => o.parts.map((p) => ({ ...p, from: o.from })));
	const targets = sp.targets?.per_level ? close(tk("spell.higher.targets", { count: sp.targets.per_level })) : "";
	// La curación, los PG temporales y los PG máximos, cada uno en su frase (1.11).
	const healed = (type?: Healing["type"]) => ofType(withFrom(sp.healing), type);
	const healing = [sentence("spell.higher.healing", healed()), ...HEALING_TYPES.map((type) => sentence(`spell.higher.${type}`, healed(type), true))];
	return [...replaced, sentence("spell.higher.damage", withFrom(sp.damage)), ...healing, targets].filter(Boolean).join(" ");
}

/**
 * Las opciones del daño o de la curación, en trozos: las partes unidas por «más» y las opciones, por «o», sin color; cada
 * parte, con `part` (`first`, la primera de todas). `plus`, lo que une las partes: en la tabla, `TABLE_PLUS`.
 */
function damagePieces<P>(options: P[][], part: (p: P, first: boolean, option: number, index: number) => DamagePiece[], plus = tk("sbAttack.plus")): DamagePiece[] {
	const or = ` ${tk("spell.or")} `;
	return options.flatMap((o, i) => [...(i ? [{ text: or }] : []), ...o.flatMap((p, j) => [...(j ? [{ text: plus }] : []), ...part(p, !i && !j, i, j)])]);
}

/**
 * En la ficha, las opciones de todos los niveles del personaje (1.12): «1d8 + mod. fuerza, 1d10 + mod. (nivel 5)». `same`, si
 * la parte lleva el mismo tipo que la suya del nivel anterior: no se repite.
 */
function levelPieces<P extends { type?: unknown }>(options: readonly { parts: P[]; from?: number }[], part: (p: P, first: boolean, same: boolean) => DamagePiece[]): DamagePiece[] {
	return optionsByLevel(options).flatMap((g, n, groups) => {
		const before = groups[n - 1]?.options;
		const same = (p: P, i: number, j: number) => {
			const was = before?.[Math.min(i, before.length - 1)].parts[j];
			return was !== undefined && String(was.type) === String(p.type);
		};
		return [
			...(n ? [{ text: ", " }] : []),
			...damagePieces(g.options.map((o) => o.parts), (p, first, i, j) => part(p, first && !n, same(p, i, j))),
			...(g.level > 1 ? [{ text: ` (${tk("spell.fromLevel", { level: g.level })})` }] : []),
		];
	});
}

/** Un valor con sus trozos (`pieces`; los del daño, con su color); sin valor, nada. */
const withPieces = (v: LabelValue | undefined, pieces: (v: LabelValue) => NonNullable<LabelValue["pieces"]>): LabelValue | undefined => (v ? { ...v, pieces: pieces(v) } : v);

/** La etiqueta de un campo en la ficha: con `long`, «Tiempo de lanzamiento» en lugar de «Lanzamiento»; los demás no tienen forma larga. */
export const drawnSpellLabel = (field: SpellFieldId, long?: boolean): string => tk(long && field === "castingTime" ? "spell.labelLong.castingTime" : `spell.label.${field}`);

/**
 * El valor de cada campo de conjuro con su etiqueta. Los vacíos no están, salvo con `ifMissing` o `hideEmpty: false`. Las
 * opciones salen del primer bloque del campo o, con `own`, de ese bloque para su campo (1.10, paso 11c.3i2, C1).
 */
export function spellValues(sp: Spell, opts: SpellOptions, own?: PropertyBlock): Partial<Record<SpellFieldId, LabelValue>> {
	const { blocks, longLabels } = opts.template;
	const u = unitsOf(opts.template);
	const block = (field: SpellFieldId) => (own?.field === field ? own : propertyBlock(blocks, field));
	const label = (field: SpellFieldId) => drawnSpellLabel(field, longLabels);
	const lv = (field: SpellFieldId, value: string): LabelValue | undefined => (value ? { label: label(field), value, field } : undefined);
	/** Un valor cuyo final, `markdown`, lleva formato. */
	const formatted = (field: SpellFieldId, value: string, markdown = value): LabelValue | undefined => {
		const v = lv(field, value);
		return v && markdown ? { ...v, markdown } : v;
	};
	const cast = castingTimeValue(sp, block("castingTime"));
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
		const pieces = levelPieces(sp.damage, (p, _first, same) => {
			const roll = rollText(p);
			const tail = levelTail(p, damageLevel, scaling);
			if (!same || !roll) return damageWithType(roll, p.type, tail);
			const types = damageTypesOf(p.type);
			return [{ text: [roll, tail].filter(Boolean).join(" "), ...(types.length === 1 ? { damage: damageOfType(types[0]) } : {}) }];
		});
		return withPieces(lv("damage", pieces.map((p) => p.text).join("")), () => pieces);
	};
	const healingLevel = block("healing")?.withPerLevel === true;
	/** «Curación», en trozos como el daño (1.11): «5 PG máximos más 5 de curación», cada parte con su color. */
	const healingLv = (): LabelValue | undefined => {
		const named = sp.healing.some((o) => o.parts.some((p) => p.type));
		const pieces = levelPieces(sp.healing, (p, first, same) => [{ text: healingPart(p, named, first, levelTail(p, healingLevel, scaling), same), damage: healingColor(p) }]);
		return withPieces(lv("healing", pieces.map((p) => p.text).join("")), () => pieces);
	};
	/** «Salvación»: «Destreza (mitad del daño si la supera)» (1.11); un texto propio, con formato. */
	const saveLv = (): LabelValue | undefined => {
		const saves = sp.save.length ? listOr(sp.save.map((x) => checkLabel(x))) : "";
		if (!saves || !sp.save_success || block("save")?.withSuccess === false) return lv("save", saves);
		if (sp.save_success !== "text") return lv("save", `${saves} ${tk(`spell.saveSuccess.${sp.save_success}`)}`);
		if (!sp.save_success_text) return lv("save", saves);
		const tail = tk("spell.saveSuccess.text", { text: inlineOnly(keepLinks(distancesIn(sp.save_success_text, u))) });
		return formatted("save", `${saves} ${tail}`, tail);
	};
	const bookPart = block("book")?.bookPart;
	const pageOnly = sp.page !== undefined ? tk("spell.pageOnly", { page: sp.page }) : "";
	const book = bookPart === "source" ? (sp.source ?? "") : bookPart === "page" ? pageOnly : sp.source && sp.page !== undefined ? tk("spell.book", { source: sp.source, page: sp.page }) : (sp.source ?? pageOnly);
	const values: Record<SpellFieldId, LabelValue | undefined> = {
		level: lv("level", sp.level === undefined ? "" : sp.level === 0 ? tk("spell.cantrip") : String(sp.level)),
		school: lv("school", sp.school ? tk(`spell.school.${sp.school}`) : ""),
		castingTime: formatted("castingTime", cast.text, cast.trigger),
		trigger: formatted("trigger", triggerText(sp)),
		ritual: lv("ritual", yes(sp.ritual)),
		range: lv("range", rangeValue(sp, block("range"), u)),
		area: lv("area", sp.area ? capitalize(areaText(sp.area, u)) : ""),
		// Con lo que sube (1.11, punto 5.17), salvo con «Aumento por nivel» apagado: «3 criaturas (+1 por nivel)».
		targets: lv("targets", [spellTargets(sp.targets), sp.targets?.per_level && block("targets")?.withPerLevel !== false ? `(${perLevelText(String(sp.targets.per_level), scaling)})` : ""].filter(Boolean).join(" ")),
		components: componentsLv(),
		// Sin M no hay materiales (2026-12-06: lo escrito se conserva en la nota, pero no se dibuja).
		materials: lv("materials", sp.components.includes("m") ? materialsText(sp) : ""),
		duration: lv("duration", durationValue(sp.duration, block("duration"))),
		concentration: lv("concentration", yes(sp.duration?.concentration === true)),
		attack: lv("attack", sp.attack ? tk(`sbForm.kind.${sp.attack}`) : ""),
		save: saveLv(),
		damage: damageLv(),
		healing: healingLv(),
		conditions: lv("conditions", sp.conditions.map((c) => conditionName(c, opts.catalog)).join(", ")),
		// «Efecto breve» (1.10, paso 11c.3i3d): lo escrito, con las distancias según la plantilla.
		shortEffect: formatted("shortEffect", shortEffectText(sp, u)),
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
	// Y, de lo que cambia de dados con el nivel, solo lo que vale (1.12); una criatura, como a nivel 1.
	// Lo que suma dentro de una de ellas cuenta desde su nivel.
	const raised = <P extends SpellDamagePart | Healing>(o: { parts: P[]; from?: number }) => {
		const times = sc.when === "character" ? characterTier(level, sc.levels.filter((l) => l > (o.from ?? 0))) : 0;
		return o.parts.map((p) => scaledPart(p, times));
	};
	const parts = activeOptions(sp.damage, level).map(raised);
	const icon = castIconOf(sp);
	// Los objetivos, también con lo que sube con el nivel del personaje.
	const range = rangeParts(sp, unitsOf(template), sp.targets && { ...sp.targets, count: sp.targets.count + (sp.targets.per_level ?? 0) * tier });
	const required = requiredText(sp);
	const success = !sp.save.length ? "" : sp.save_success === "text" ? inlineOnly(plainLinks(plainTags(distancesIn(sp.save_success_text ?? "", unitsOf(template))))) : sp.save_success ? tk(`statblock.spellTable.saveSuccess.${sp.save_success}`) : "";
	const damage = damagePieces(parts, (p) => damageWithType(rollText(p), p.type, "", true), TABLE_PLUS);
	// La curación con su palabra detrás, también en su color (1.10, paso 11c.3d, H3): «2d8 + mod. curación»; con texto (1.11,
	// punto 5.22), delante: «cura la mitad del daño». Los PG temporales y los máximos, con los suyos (1.11).
	const healing = damagePieces(activeOptions(sp.healing, level).map(raised), (p) => [{ text: healingCell(p), damage: healingColor(p) }], TABLE_PLUS);
	return {
		...(required ? { required } : {}),
		ritual: sp.ritual,
		concentration: sp.duration?.concentration === true,
		time: sp.casting_time.map(shortCast).join(", "),
		...(icon ? { icon } : {}),
		range: rangeWithArea(range, TABLE_RANGE),
		rangeParts: range,
		save: sp.save.map((x) => checkLabel(x)).join("/"),
		...(success ? { saveSuccess: success } : {}),
		damage,
		healing,
		// Para «Efecto» (paso 11c.3i3d): sin daño ni curación, las condiciones y el efecto breve.
		conditions: sp.conditions.map((c) => (catalog ? conditionName(c, catalog) : keepLinks(c))).join(", "),
		short: shortEffectText(sp, unitsOf(template)),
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
	const castIcon = castIconOf(sp);
	const required = requiredText(sp);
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
			...(required ? { required } : {}),
		},
	};
}
