import { contentLanguage, TC, TranslationKey } from "../i18n";
import type { ConditionCatalog } from "../initiative/conditions";
import { signed } from "../statblock/compute";
import { DAMAGE_TYPES } from "../statblock/data";
import { conditionName, distance, feetText, keepLinks, LabelValue, listOr, StatblockLayout } from "../statblock/layout";
import { FeetStyle, PropertyBlock, propertyBlock, SpellFieldId, StatblockTemplate } from "../statblock/template";
import { CastingTime, Duration, Healing, Spell, SpellArea, SpellDamagePart } from "./data";

/**
 * La maqueta de un conjuro (1.8, paso 2; maqueta final de conjuros, secciones 2 y 5): el valor de cada campo de las
 * plantillas de conjuro (`SPELL_FIELD_IDS`) con su etiqueta, y lo que dibujan los bloques de conjuro (línea de nivel,
 * descripción y nivel superior). Sale como la de un statblock (`StatblockLayout`) para que `render.ts` lo dibuje con los
 * mismos bloques. Los textos van en el idioma del contenido (`TC`) y las distancias, con los metros y los pies de la
 * plantilla.
 */

const tk = (key: string, vars?: Record<string, string | number | null | undefined>) => TC(key as TranslationKey, vars);
const fmt = (n: number) => n.toLocaleString(contentLanguage(), { maximumFractionDigits: 2, useGrouping: false });
/** Kilómetros de unas millas, con un decimal. */
const km = (miles: number) => tk("spell.km", { n: fmt(Math.round(miles * 16) / 10) });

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

/** Un tiempo de lanzamiento: «Acción» o, con el número (y siempre en minutos y horas), «1 acción», «8 horas». */
function castText(c: CastingTime, withNumber: boolean): string {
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
function lengthText(n: number, miles: boolean, metric: boolean, feet: FeetStyle): string {
	if (!miles) return distance(n, metric, feet);
	const text = tk("spell.miles", { count: n, n: fmt(n) });
	return metric ? `${text} (${km(n)})` : text;
}

/** El tamaño de un área en una frase («20 pies», «20-foot»; en millas, «5 millas», «5-mile»), como las áreas de los ataques. */
function areaSize(n: number, miles: boolean, metric: boolean, feet: FeetStyle): string {
	if (miles) {
		const text = tk("spell.areaMiles", { count: n, n: fmt(n) });
		return metric ? `${text} (${km(n)})` : text;
	}
	const m = fmt(Math.round(n * 3) / 10);
	if (feet === "word") return metric ? tk("sbAttack.areaSizeMetric", { n: fmt(n), m }) : tk("sbAttack.areaSize", { n: fmt(n) });
	return metric ? `${feetText(fmt(n), feet)} (${tk("statblock.meters", { n: m })})` : feetText(fmt(n), feet);
}

/** El área sin artículo: «esfera de 20 pies de radio», «20-foot-radius Sphere» (las frases de las áreas de los ataques). */
function areaText(a: SpellArea, metric: boolean, feet: FeetStyle): string {
	const miles = a.unit === "miles";
	const size = (n: number) => areaSize(n, miles, metric, feet);
	const text =
		a.size === undefined
			? tk(`sbAttack.shapeOnly.${a.shape}`)
			: a.shape === "line"
				? tk(a.width !== undefined ? "sbAttack.line" : "sbAttack.lineNoWidth", { length: size(a.size), width: a.width !== undefined ? size(a.width) : "" })
				: tk(`sbAttack.shape.${a.shape}`, { size: size(a.size) });
	return text.includes("§") ? text.slice(text.indexOf("§") + 1) : text;
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(contentLanguage()) + s.slice(1);

/** El alcance: «Personal», «Toque», «150 pies»; con el área (`withArea`) y alcance Personal, «Personal (cono de 60 pies)». */
function rangeValue(sp: Spell, b: PropertyBlock | undefined, metric: boolean, feet: FeetStyle): string {
	const r = sp.range;
	if (!r) return "";
	if (r.type === "distance") return r.amount !== undefined ? lengthText(r.amount, r.unit === "miles", metric, feet) : "";
	const text = tk(`spell.range.${r.type}`);
	return r.type === "self" && sp.area && b?.withArea !== false ? `${text} (${areaText(sp.area, metric, feet)})` : text;
}

/** Los materiales, unidos por comas (sin el coste ni si se consumen: las plantillas de serie no los muestran). */
const materialsText = (sp: Spell) => sp.materials.map((m) => keepLinks(m.text)).join(", ");

/** «V, S, M» y, con los materiales (`withMaterials`), «V, S, M (un trozo de hierro y una llama)». */
function componentsValue(sp: Spell, b: PropertyBlock | undefined): string {
	const text = sp.components.map((c) => tk(`spell.component.${c}`)).join(", ");
	const materials = b?.withMaterials !== false && sp.components.includes("m") ? materialsText(sp) : "";
	return text && materials ? `${text} (${materials})` : text;
}

/** La duración: «Instantánea», «1 minuto», «Concentración, hasta 10 minutos», «Hasta 8 horas», «Hasta que se disipe»… */
function durationValue(d: Duration | undefined): string {
	if (!d) return "";
	switch (d.type) {
		case "instant":
			return tk("spell.duration.instant");
		case "special":
			return tk("spell.duration.special");
		case "permanent": {
			const ends = d.ends ?? [];
			return tk(ends.length === 2 ? "spell.duration.untilDispelledOrTriggered" : ends[0] === "dispel" ? "spell.duration.untilDispelled" : ends[0] === "trigger" ? "spell.duration.untilTriggered" : "spell.duration.permanent");
		}
		case "timed": {
			const time = d.amount !== undefined && d.unit ? tk(`spell.time.${d.unit}`, { count: d.amount, n: fmt(d.amount) }) : "";
			if (d.concentration) return time ? tk("spell.duration.concentrationUpTo", { time }) : tk("spell.duration.concentration");
			return time && d.up_to ? tk("spell.duration.upTo", { time }) : time;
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
	const bonus = "bonus" in p && p.bonus ? signed(p.bonus).replace(/^(.)/, "$1 ") : "";
	let roll = [p.dice ?? "", bonus, p.mod ? tk("spell.plusMod") : ""].filter(Boolean).join(" ");
	if ("count" in p && p.count && roll) roll = `${p.count} × ${bonus || p.mod ? `(${roll})` : roll}`;
	return [roll, "type" in p && p.type ? damageType(p.type) : ""].filter(Boolean).join(" ");
};

/** El valor de cada campo de conjuro con su etiqueta. Los vacíos no están. Las opciones salen del primer bloque del campo. */
export function spellValues(sp: Spell, opts: SpellOptions): Partial<Record<SpellFieldId, LabelValue>> {
	const { blocks, metric, longLabels } = opts.template;
	const feet = opts.template.feet ?? "word";
	const block = (field: SpellFieldId) => propertyBlock(blocks, field);
	// Con etiquetas largas, «Tiempo de lanzamiento» en lugar de «Lanzamiento»; los demás campos no tienen forma larga.
	const label = (field: SpellFieldId) => tk(longLabels && field === "castingTime" ? "spell.labelLong.castingTime" : `spell.label.${field}`);
	const lv = (field: SpellFieldId, value: string): LabelValue | undefined => (value ? { label: label(field), value, field } : undefined);
	const yes = (on: boolean) => (on ? tk("spell.yes") : "");
	const book = sp.source && sp.page !== undefined ? tk("spell.book", { source: sp.source, page: sp.page }) : sp.source ?? (sp.page !== undefined ? tk("spell.pageOnly", { page: sp.page }) : "");
	const values: Record<SpellFieldId, LabelValue | undefined> = {
		level: lv("level", sp.level === undefined ? "" : sp.level === 0 ? tk("spell.cantrip") : String(sp.level)),
		school: lv("school", sp.school ? tk(`spell.school.${sp.school}`) : ""),
		castingTime: lv("castingTime", castingTimeValue(sp, block("castingTime"))),
		trigger: lv("trigger", sp.trigger ? keepLinks(sp.trigger) : ""),
		ritual: lv("ritual", yes(sp.ritual)),
		range: lv("range", rangeValue(sp, block("range"), metric, feet)),
		area: lv("area", sp.area ? capitalize(areaText(sp.area, metric, feet)) : ""),
		components: lv("components", componentsValue(sp, block("components"))),
		materials: lv("materials", materialsText(sp)),
		duration: lv("duration", durationValue(sp.duration)),
		concentration: lv("concentration", yes(sp.duration?.concentration === true)),
		attack: lv("attack", sp.attack ? tk(`sbForm.kind.${sp.attack}`) : ""),
		save: lv("save", sp.save.length ? listOr(sp.save.map((a) => tk(`sbAttack.ability.${a}`))) : ""),
		damage: lv("damage", sp.damage.map((o) => o.parts.map(effectPart).join(tk("sbAttack.plus"))).join(` ${tk("spell.or")} `)),
		healing: lv("healing", sp.healing ? effectPart(sp.healing) : ""),
		conditions: lv("conditions", sp.conditions.map((c) => conditionName(c, opts.catalog)).join(", ")),
		origin: lv("origin", sp.origin.join(", ")),
		book: lv("book", book),
	};
	return Object.fromEntries(Object.entries(values).filter(([, v]) => v));
}

/** La maqueta completa de un conjuro, para `renderStatblock`. */
export function spellLayout(sp: Spell, opts: SpellOptions): StatblockLayout {
	const { template } = opts;
	return {
		name: sp.name,
		subtitle: levelLine(sp),
		subtitleWith: () => levelLine(sp),
		values: spellValues(sp, opts),
		abilities: null,
		allSkills: null,
		sections: [],
		blocks: template.blocks,
		placed: [],
		...(template.appearance ? { appearance: template.appearance } : {}),
		spell: { levelLine: (o) => levelLine(sp, o), description: sp.description, higherLevel: sp.higher_level, cantrip: sp.level === 0 },
	};
}
