import type { TranslationKey } from "../i18n";
import { abilityMod, signed } from "./compute";
import { ABILITIES, Ability, AltBonus, AttackRoll, DAMAGE_TYPES, DamageOption, DamagePart, damageTypesOf, SaveRoll, SKILLS, Targets } from "./data";
import { DamageColorKey, typePieces } from "./damageColors";

/**
 * Ataques y salvaciones con campos (1.5.2, paso 2): los cálculos (bono de ataque, CD, promedio del daño) y la frase
 * con el **formato de 2024** (decidido por el desarrollador el 2026-12-01: el de 2014 y otros llegarán con las
 * plantillas de la 1.6), en el idioma del contenido de los statblocks. Lo que resalta (bono, daño, CD con su
 * característica, área) va envuelto con `ctx.hl` (en el statblock, el color de acento).
 *
 * No dibuja: devuelve Markdown, al que `layout.ts` le añade el nombre de la entrada y el texto de detrás.
 */

/** Lo que necesitan los cálculos y la frase: el statblock, los textos y cómo se escriben las distancias. */
export interface PhraseContext {
	/** Puntuaciones de característica del statblock. */
	scores: Partial<Record<Ability, number>>;
	/** Bonificador por competencia (el escrito o el del VD). */
	pb?: number;
	/** Un texto del contenido (`TC`). */
	t: (key: TranslationKey, vars?: Record<string, string | number | null | undefined>) => string;
	/** Una distancia en pies, escrita como el resto del statblock («5 ft.», «5 pies (1,5 m)»); con `long`, «80/320 ft.». */
	distance: (feet: number, long?: number) => string;
	/** El tamaño de un área en pies, como adjetivo («30-foot»; en español, «30 pies»), con los metros si tocan. */
	areaSize: (n: number, miles?: boolean) => string;
	/** «Ocultar el alcance de 5 pies» (opción de la plantilla, 1.9.3): en cuerpo a cuerpo se da por hecho. */
	hideMeleeReach?: boolean;
	/**
	 * Las frases de 2014 (opción de la plantilla `attackPhrases: "weapon"`, 1.10, paso 1): «*Melee Weapon Attack:* +4 to
	 * hit, reach 5 ft., one target. *Hit:* …» y «Each creature … must make a DC 13 Dexterity saving throw, taking … on a
	 * failed save, or half as much damage on a successful one.».
	 */
	classic?: boolean;
	/** Envuelve lo que se resalta; `damage`, el color del daño que es (1.10, paso 10a). */
	hl: (text: string, damage?: DamageColorKey) => string;
	/**
	 * Un texto libre de los objetivos («that it can see within 60 feet»), con sus distancias como las del statblock (1.6,
	 * paso 7a). Sin ella, tal cual.
	 */
	prose?: (text: string) => string;
}

const k = (key: string) => key as TranslationKey;

// ---------------------------------------------------------------- cálculos

export const mod = (ctx: Pick<PhraseContext, "scores">, a: Ability | undefined): number => {
	const score = a ? ctx.scores[a] : undefined;
	return score === undefined ? 0 : abilityMod(score);
};

/** Competencia (1) o pericia (2; paso 7a) de un ataque o de su bonificador alternativo. */
const profTimes = (x: { proficient: boolean; expertise?: boolean }) => (x.expertise ? 2 : x.proficient ? 1 : 0);

/** El bono de ataque: el escrito a mano o característica + competencia (o pericia) + extra. */
export function attackBonus(a: AttackRoll, ctx: Pick<PhraseContext, "scores" | "pb">): number {
	if (a.to_hit !== undefined) return a.to_hit;
	return mod(ctx, a.ability) + profTimes(a) * (ctx.pb ?? 0) + (a.adjust ?? 0);
}

/** El bonificador alternativo (paso 7a): el escrito, o como el principal con lo suyo (sin característica, la del ataque). */
export function altBonus(alt: AltBonus, a: AttackRoll, ctx: PhraseContext): number {
	if (alt.to_hit !== undefined) return alt.to_hit;
	return mod(ctx, alt.ability ?? a.ability) + profTimes(alt) * (ctx.pb ?? 0) + (alt.adjust ?? 0);
}

/** La CD de una salvación: la escrita, o 8 + competencia + la característica de \`dc_ability\` (sin ella, sin CD). */
export function saveDc(s: SaveRoll, ctx: PhraseContext): number | undefined {
	if (s.dc !== undefined) return s.dc;
	if (!s.dc_ability) return undefined;
	return 8 + (ctx.pb ?? 0) + mod(ctx, s.dc_ability);
}

/** Lo que se suma a los dados de una parte: la característica del ataque (con \`mod\`) y el extra. */
function partExtra(p: DamagePart, attackMod: number): number {
	return (p.mod ? attackMod : 0) + (p.bonus ?? 0);
}

/** El promedio de una parte: el escrito a mano o el de los dados más lo que se suma (al menos 1). */
export function partAverage(p: DamagePart, attackMod = 0): number {
	if (p.average !== undefined) return p.average;
	const m = /^(\d+)d(\d+)$/.exec(p.dice);
	const dice = m ? (Number(m[1]) * (Number(m[2]) + 1)) / 2 : Number(p.dice);
	return Math.max(1, Math.floor(dice + partExtra(p, attackMod)));
}

// ---------------------------------------------------------------- frases

/**
 * Termina una frase con punto, salvo que ya acabe en uno (p. ej. «5 ft.»), aunque vaya dentro de lo resaltado, o en
 * dos puntos («…one of the following effects:», con una lista detrás).
 */
function endSentence(text: string): string {
	return /[.!?…:]$/.test(text) ? text : `${text}.`;
}

/** Un texto detrás de otro: pegado si empieza por «,», «;», «:» o una raya («…damage, and the target…»); si no, con un espacio. */
function after(text: string, tail: string): string {
	return /^[,;:—]/.test(tail) ? `${text}${tail}` : `${text} ${tail}`;
}

/**
 * El daño de «Si falla» y su texto: como `after`, pero un texto que empieza en mayúscula es otra frase («…Fire damage.
 * The target…»: así vienen las salvaciones importadas con varias frases).
 */
function joinFail(damage: string, text: string): string {
	if (!damage || !text) return damage || text;
	return /^\p{Lu}/u.test(text) ? `${endSentence(damage)} ${text}` : after(damage, text);
}

/**
 * El tipo de daño en la frase: el del libro (`sbAttack.dtype.*`: en inglés con mayúscula, «Slashing damage», como en
 * 2024; en español, «daño cortante» o «daño de fuego») o el texto propio.
 */
function damageType(type: string, ctx: PhraseContext): string {
	if (!(DAMAGE_TYPES as readonly string[]).includes(type)) return type;
	const text = ctx.t(k(`sbAttack.dtype.${type}`));
	// En las frases de 2014, en minúscula («slashing damage»; en español ya lo están).
	return ctx.classic ? text.toLowerCase() : text;
}

/** Los dados de una parte con lo que se suma, sin promedio: «1d6 + 3», «1d4 − 1»; con dados fijos, el número (la tabla de armas, 1.10, paso 11b). */
export function partDice(p: DamagePart, attackMod = 0): string {
	if (!/d/.test(p.dice)) return String(partAverage(p, attackMod));
	const extra = partExtra(p, attackMod);
	return extra ? `${p.dice} ${extra < 0 ? "−" : "+"} ${Math.abs(extra)}` : p.dice;
}

/**
 * Una parte: «6 (1d6 + 3) Slashing damage»; con dados fijos, «1 Piercing damage». Con su color de daño (1.10, paso 10a): el
 * de su tipo o, si es propio, el del primero que nombre. Con varios tipos a elegir (1.11), cada uno con el suyo y la «o» sin
 * resaltar, como el «más».
 */
function partText(p: DamagePart, attackMod: number, ctx: PhraseContext): string {
	const types = damageTypesOf(p.type);
	const names = types.map((x) => damageType(x, ctx));
	const type = orList(names, ctx);
	const avg = partAverage(p, attackMod);
	const text = !/d/.test(p.dice)
		? ctx.t(k(type ? "sbAttack.damageFlat" : "sbAttack.damageFlatNoType"), { n: avg, type })
		: ctx.t(k(type ? "sbAttack.damage" : "sbAttack.damageNoType"), { avg, dice: partDice(p, attackMod), type });
	return typePieces(text, type, names, types)
		.map((x, i) => (i % 2 ? x.text : ctx.hl(x.text, x.damage)))
		.join("");
}

/** Las opciones del daño: partes unidas por «plus», con su texto detrás, y las opciones por «, or». Resaltadas. */
export function damageText(options: DamageOption[], ctx: PhraseContext, attackMod = 0): string {
	return options
		.map((o) =>
			// Cada parte, resaltada aparte: «más» / «plus» es solo el conector (pedido del desarrollador el 2026-12-01).
			// Su texto de detrás, sin resaltar («… Slashing damage if the target is Bloodied plus …»).
			o.parts
				.map((p) => {
					const text = partText(p, attackMod, ctx);
					return p.text ? after(text, p.text) : text;
				})
				.join(ctx.t(k("sbAttack.plus"))),
		)
		.join(ctx.t(k("sbAttack.or")));
}

const NUMBER_WORDS = 10;

/**
 * «cada criatura», «hasta dos objetivos», «una criatura que…», «cada criatura en un cono de 30 pies». Con `one`, cómo se
 * dice un solo objetivo conocido (en las salvaciones de 2014, «a creature» o «the target»).
 */
export function targetsText(tg: Targets | undefined, ctx: PhraseContext, one?: (what: "creature" | "target") => string): string {
	if (!tg) return "";
	const what = tg.what ?? "creature";
	const known = what === "creature" || what === "target";
	const count = tg.count ?? (tg.area ? "each" : 1);
	let who: string;
	const prose = ctx.prose ?? ((x: string) => x);
	if (count === "each") who = ctx.t(k(known ? `sbAttack.each.${what}` : "sbAttack.eachCustom"), { what: prose(what) });
	else if (count === 1) who = known ? (one && !tg.up_to ? one(what) : ctx.t(k(`sbAttack.one.${what}`))) : prose(what);
	else {
		const n = count <= NUMBER_WORDS ? ctx.t(k(`sbAttack.num.${count}`)) : String(count);
		who = known ? ctx.t(k(`sbAttack.many.${what}`), { n }) : `${n} ${prose(what)}`;
	}
	if (tg.up_to && count !== "each") who = ctx.t(k("sbAttack.upTo"), { what: who });
	let out = who;
	// «Especial» (paso 11c.3h2): lo escrito, resaltado entero; sin texto, «en un área especial», como «especial» en los
	// conjuros (K1 de la revisión final del 11c; antes, sin área). El artículo, sin resaltar, como en las formas.
	if (tg.area?.shape === "special") {
		const [article, rest] = tg.area.text ? ["", prose(tg.area.text)] : ctx.t(k("sbAttack.specialArea")).split("§");
		out = ctx.t(k("sbAttack.inArea"), { who, area: `${article}${ctx.hl(rest)}` });
	} else if (tg.area) {
		const a = tg.area;
		const shaped =
			a.shape === "cylinder" && a.size && a.height
				? ctx.t(k("sbAttack.cylinder"), { size: ctx.areaSize(a.size, a.unit === "miles"), height: ctx.areaSize(a.height, a.unit === "miles") })
				: a.shape === "line" && a.size
				? ctx.t(k(a.width ? "sbAttack.line" : "sbAttack.lineNoWidth"), { length: ctx.areaSize(a.size, a.unit === "miles"), width: a.width ? ctx.areaSize(a.width, a.unit === "miles") : "" })
				: a.size
					? ctx.t(k(`sbAttack.shape.${a.shape}`), { size: ctx.areaSize(a.size, a.unit === "miles") })
					: ctx.t(k(`sbAttack.shapeOnly.${a.shape}`));
		// En las frases de 2014, las formas en minúscula («a 15-foot cone»; en español ya lo están).
		const area = ctx.classic ? shaped.toLowerCase() : shaped;
		// Se resalta el área sin su artículo: «una [esfera de 20 pies de radio]» (pedido del desarrollador el 2026-12-01).
		const [article, rest] = area.includes("§") ? area.split("§") : ["", area];
		out = ctx.t(k("sbAttack.inArea"), { who, area: `${article}${ctx.hl(rest)}` });
	}
	return tg.text ? `${out} ${prose(tg.text)}` : out;
}

/** La distancia: «reach 5 ft.», «range 80/320 ft.» o, en «ambos», «reach 5 ft. or range 20/60 ft.». También en la tabla de armas. */
export function attackDistance(a: AttackRoll, ctx: PhraseContext): string {
	if (!a.range) return "";
	const fmt = (part: string) => {
		const [normal, long] = part.split("/").map(Number);
		return ctx.distance(normal, long);
	};
	const parts = a.range.split(", ");
	if (ctx.hideMeleeReach && a.kind === "melee" && Number(parts[0]) === 5) return "";
	if (a.kind === "both" && parts.length === 2) return ctx.t(k("sbAttack.reachOrRange"), { reach: fmt(parts[0]), range: fmt(parts[1]) });
	// «Ambos» con una sola parte con «/» (sin alcance; así lo guardaba la 1.5.2): es el rango, no el alcance.
	if (a.kind === "both" && parts.length === 1 && parts[0].includes("/")) return ctx.t(k("sbAttack.range"), { d: fmt(parts[0]) });
	// Con dos partes en un tipo que no es «ambos» (escritas a mano): el alcance es la primera y el rango la última.
	return a.kind === "ranged" ? ctx.t(k("sbAttack.range"), { d: fmt(parts[parts.length - 1]) }) : ctx.t(k("sbAttack.reach"), { d: fmt(parts[0]) });
}

/** ¿Un solo objetivo, sin más? (no se escribe en la frase ni en la tabla de armas). */
export function singleTarget(tg: Targets): boolean {
	return (tg.count === undefined || tg.count === 1) && !tg.up_to && !tg.text && !tg.area && (!tg.what || tg.what === "creature" || tg.what === "target");
}

/** La frase de un ataque: «*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 6 (1d6 + 3) Slashing damage.» (y su salvación). */
export function attackMarkdown(a: AttackRoll, ctx: PhraseContext): string {
	if (ctx.classic) return classicAttack(a, ctx);
	const bonus = attackBonus(a, ctx);
	let roll = ctx.hl(signed(bonus));
	if (a.to_hit_alt) roll += ` (${ctx.hl(signed(altBonus(a.to_hit_alt, a, ctx)))}${a.to_hit_alt.text ? ` ${a.to_hit_alt.text}` : ""})`;
	const head = [roll, attackDistance(a, ctx)];
	// Un objetivo sin más no se escribe (decidido por el desarrollador el 2026-11-30); dos o más, o con condición, sí.
	if (a.targets && !singleTarget(a.targets)) head.push(targetsText(a.targets, ctx));
	let out = endSentence(`${ctx.t(k(`sbAttack.kind.${a.kind}`))} ${head.filter(Boolean).join(", ")}`);
	if (a.before) out = `${a.before} ${out}`;
	const hit: string[] = [];
	// «Y además» (paso 11c.3h2) sigue la frase del daño, como el texto de «Si falla».
	const damage = joinFail(a.damage.length ? damageText(a.damage, ctx, mod(ctx, a.ability)) : "", a.and ?? "");
	if (damage) hit.push(endSentence(damage));
	if (a.save) hit.push(saveMarkdown(a.save, ctx));
	if (hit.length) out += ` ${ctx.t(k("sbAttack.hit"))} ${hit.join(" ")}`;
	return out;
}

/** La frase de una salvación: «*Dexterity Saving Throw:* DC 15, each creature in a 30-foot Cone. *Failure:* … *Success:* Half damage.» */
export function saveMarkdown(s: SaveRoll, ctx: PhraseContext): string {
	if (ctx.classic) {
		const sentence = classicSave(s, ctx);
		return s.before ? `${s.before} ${capFirst(sentence)}` : capFirst(sentence);
	}
	const dc = saveDc(s, ctx);
	const head = ctx.t(k("sbAttack.head"), { text: checksText(s.checks, ctx, false) });
	const first = [dc !== undefined ? ctx.hl(ctx.t(k("sbAttack.dc"), { dc })) : "", targetsText(s.targets, ctx)].filter(Boolean).join(", ");
	let out = first ? endSentence(`${head} ${first}`) : head;
	if (s.before) out = `${s.before} ${out}`;
	if (s.fail) {
		const fail = joinFail(s.fail.damage.length ? damageText(s.fail.damage, ctx) : "", s.fail.text ?? "");
		if (fail) out += ` ${ctx.t(k("sbAttack.failure"))} ${endSentence(fail)}`;
	}
	if (s.success === "half") out += ` ${ctx.t(k("sbAttack.success"))} ${ctx.t(k("sbAttack.halfDamage"))}`;
	else if (s.success === "text" && s.success_text) out += ` ${ctx.t(k("sbAttack.success"))} ${endSentence(s.success_text)}`;
	return out;
}

/**
 * «A, B o C» (paso 11c.3h2): las dos últimas con «o» (\`sbAttack.abilityOr\`) y las demás, con comas.
 */
export function orList(items: string[], ctx: Pick<PhraseContext, "t">): string {
	if (items.length < 2) return items[0] ?? "";
	return ctx.t(k("sbAttack.abilityOr"), { a: items.slice(0, -1).join(", "), b: items[items.length - 1] });
}

/**
 * Salvación o prueba (1.10, paso 11c.3h2; maqueta de formularios V2, «Salvación»), lo que va en la cabecera: las salvaciones
 * juntas («Tirada de salvación de Destreza o Fuerza»), las pruebas con su característica («Prueba de Inteligencia
 * (Historia)») y los textos propios tal cual, en su orden y unidos con «o»; detrás de la primera, cada una como sigue
 * («… o prueba de Fuerza (Atletismo)»). Se resaltan los nombres (2026-12-01: la característica, no toda la cabecera).
 * \`classic\`: las de 2014, en minúscula («Dexterity saving throw»), con la CD aparte.
 */
export function checksText(checks: string[], ctx: PhraseContext, classic: boolean): string {
	const abilities = checks.filter((c) => (ABILITIES as readonly string[]).includes(c)) as Ability[];
	const name = (a: Ability) => ctx.t(k(`sbAttack.ability.${a}`));
	const parts: string[] = [];
	let savesDone = false;
	for (const c of checks) {
		const next = parts.length > 0;
		const kind = classic ? "classic." : "";
		if ((ABILITIES as readonly string[]).includes(c)) {
			if (savesDone) continue;
			savesDone = true;
			const ability = orList(abilities.map((a) => (classic ? name(a) : ctx.hl(name(a)))), ctx);
			parts.push(ctx.t(k(`sbAttack.${kind}${next ? "saveNext" : "saveFirst"}`), { ability }));
		} else if (c in SKILLS) {
			const skill = ctx.t(k("sbAttack.skill"), { ability: name(SKILLS[c]), skill: ctx.t(k(`statblock.skill.${c}`)) });
			parts.push(ctx.t(k(`sbAttack.${kind}${next ? "checkNext" : "checkFirst"}`), { ability: classic ? skill : ctx.hl(skill) }));
		} else parts.push(c);
	}
	return orList(parts, ctx);
}

// ---------------------------------------------------------------- frases de 2014 (1.10, paso 1)

/** La primera letra en mayúscula: el sujeto al empezar la frase («Each creature in…»). */
function capFirst(text: string): string {
	return text.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
}

/** Lo que empieza por un artículo o algo parecido: en mitad de la frase va en minúscula («On a failed save, the target…»). */
const LOWER_START = /^(The|A|An|It|Its|Each|They|Their|This|That|El|La|Los|Las|Lo|Un|Una|Unos|Unas|Cada|Su|Sus|Este|Esta|Ese|Esa)(?=\s)/u;

/** Un texto propio en mitad de la frase: en minúscula solo si empieza por un artículo (los nombres se quedan como están). */
function lowerFirst(text: string): string {
	return LOWER_START.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/**
 * Un ataque de 2014: «*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) slashing damage.»;
 * con conjuro, «*Ranged Spell Attack:*». Los objetivos se escriben siempre (sin ellos, «one target»), y la salvación del
 * impacto sigue al daño: «…damage, and the target must succeed on…».
 */
function classicAttack(a: AttackRoll, ctx: PhraseContext): string {
	const toHit = (n: number) => ctx.t(k("sbAttack.classic.toHit"), { bonus: ctx.hl(signed(n)) });
	let roll = toHit(attackBonus(a, ctx));
	if (a.to_hit_alt) roll += ` (${toHit(altBonus(a.to_hit_alt, a, ctx))}${a.to_hit_alt.text ? ` ${a.to_hit_alt.text}` : ""})`;
	const targets = a.targets ? targetsText(a.targets, ctx) : ctx.t(k("sbAttack.one.target"));
	const head = [roll, attackDistance(a, ctx), targets].filter(Boolean).join(", ");
	let out = endSentence(`${ctx.t(k(`sbAttack.classic.${a.spell ? "spell" : "weapon"}.${a.kind}`))} ${head}`);
	if (a.before) out = `${a.before} ${out}`;
	const damage = joinFail(a.damage.length ? damageText(a.damage, ctx, mod(ctx, a.ability)) : "", a.and ?? "");
	let hit = damage ? endSentence(damage) : "";
	if (a.save) {
		const save = classicSave(a.save, ctx);
		// Con su texto de antes, otra frase («…damage. The target is grappled. The target must…»); sin él, unida al daño.
		if (!damage || a.save.before) hit = [hit, a.save.before ?? "", capFirst(save)].filter(Boolean).join(" ");
		else hit = endSentence(`${damage}${ctx.t(k("sbAttack.classic.and"), { rest: save })}`);
	}
	if (hit) out += ` ${ctx.t(k("sbAttack.hit"))} ${hit}`;
	return out;
}

/**
 * Una salvación de 2014, sin su texto de antes y con el sujeto en minúscula (quien la llama decide si empieza la
 * frase): «each creature in a 15-foot cone must make a DC 13 Dexterity saving throw, taking 24 (7d6) fire damage on a
 * failed save, or half as much damage on a successful one.». Con dos o más objetivos, los verbos en plural (en español).
 */
function classicSave(s: SaveRoll, ctx: PhraseContext): string {
	const tg = s.targets;
	const theTarget = ctx.t(k("sbAttack.classic.theTarget"));
	// Un solo objetivo conocido: «a creature» (o «the target»), no «one creature».
	const one = (what: "creature" | "target") => (what === "creature" ? ctx.t(k("sbAttack.classic.aCreature")) : theTarget);
	const who = tg ? targetsText(tg, ctx, one) : theTarget;
	const count = typeof tg?.count === "number" ? tg.count : 1;
	// El sujeto de las frases de detrás («On a failed save, a creature takes…»): siempre en singular.
	const single = tg && (tg.count ?? (tg.area ? "each" : 1)) === 1 && !tg.up_to;
	const subject = !tg || (tg.what ?? "creature") !== "creature" ? theTarget : ctx.t(k(single ? "sbAttack.classic.theCreature" : "sbAttack.classic.aCreature"));
	const dc = saveDc(s, ctx);
	// Solo salvaciones (lo de siempre): se resalta la CD con la característica, sin «saving throw»; con pruebas o textos
	// (paso 11c.3h2), todo lo que dice qué se tira.
	const dcText = dc !== undefined ? ctx.t(k("sbAttack.dc"), { dc }) : undefined;
	const withDc = (ability: string) => (dcText ? ctx.t(k("sbAttack.classic.check"), { dc: dcText, ability }) : ability);
	const onlySaves = s.checks.every((c) => (ABILITIES as readonly string[]).includes(c));
	const check = onlySaves
		? ctx.t(k("sbAttack.classic.saveWord"), { check: ctx.hl(withDc(orList(s.checks.map((c) => ctx.t(k(`sbAttack.ability.${c}`))), ctx))) })
		: ctx.hl(withDc(checksText(s.checks, ctx, true)));
	const damage = s.fail?.damage.length ? damageText(s.fail.damage, ctx) : "";
	const failText = s.fail?.text ? lowerFirst(s.fail.text) : "";
	const vars = { who, check, damage, count };
	const successText = s.success === "text" && s.success_text ? ctx.t(k("sbAttack.classic.onSuccess"), { text: lowerFirst(s.success_text), count }) : "";
	if (damage && !failText) {
		if (s.success === "half") return endSentence(ctx.t(k("sbAttack.classic.halfSave"), vars));
		if (successText) return `${endSentence(ctx.t(k("sbAttack.classic.takingOnFail"), vars))} ${endSentence(successText)}`;
		return endSentence(ctx.t(k("sbAttack.classic.mustSucceed"), vars));
	}
	const out = [endSentence(ctx.t(k("sbAttack.classic.mustMake"), vars))];
	if (damage) out.push(endSentence(joinFail(ctx.t(k("sbAttack.classic.onFailTakes"), { who: subject, damage }), failText)));
	else if (failText) out.push(endSentence(ctx.t(k("sbAttack.classic.onFail"), { text: failText, count })));
	if (s.success === "half") out.push(ctx.t(k("sbAttack.classic.onSuccessHalf"), { who: subject }));
	else if (successText) out.push(endSentence(successText));
	return out.join(" ");
}
