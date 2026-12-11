import type { TranslationKey } from "../i18n";
import { abilityMod, signed } from "./compute";
import { Ability, AltBonus, AttackRoll, DAMAGE_TYPES, DamageOption, DamagePart, SaveRoll, Targets } from "./data";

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
	areaSize: (feet: number) => string;
	/** «Ocultar el alcance de 5 pies» (opción de la plantilla, 1.9.3): en cuerpo a cuerpo se da por hecho. */
	hideMeleeReach?: boolean;
	/** Envuelve lo que se resalta. */
	hl: (text: string) => string;
	/**
	 * Un texto libre de los objetivos («that it can see within 60 feet»), con sus distancias como las del statblock (1.6,
	 * paso 7a). Sin ella, tal cual.
	 */
	prose?: (text: string) => string;
}

const k = (key: string) => key as TranslationKey;

// ---------------------------------------------------------------- cálculos

const mod = (ctx: PhraseContext, a: Ability | undefined): number => {
	const score = a ? ctx.scores[a] : undefined;
	return score === undefined ? 0 : abilityMod(score);
};

/** Competencia (1) o pericia (2; paso 7a) de un ataque o de su bonificador alternativo. */
const profTimes = (x: { proficient: boolean; expertise?: boolean }) => (x.expertise ? 2 : x.proficient ? 1 : 0);

/** El bono de ataque: el escrito a mano o característica + competencia (o pericia) + mágico + ajuste. */
export function attackBonus(a: AttackRoll, ctx: PhraseContext): number {
	if (a.to_hit !== undefined) return a.to_hit;
	return mod(ctx, a.ability) + profTimes(a) * (ctx.pb ?? 0) + (a.magic ?? 0) + (a.adjust ?? 0);
}

/** El bonificador alternativo (paso 7a): el escrito, o como el principal con lo suyo (sin característica, la del ataque). */
export function altBonus(alt: AltBonus, a: AttackRoll, ctx: PhraseContext): number {
	if (alt.to_hit !== undefined) return alt.to_hit;
	return mod(ctx, alt.ability ?? a.ability) + profTimes(alt) * (ctx.pb ?? 0) + (alt.magic ?? 0) + (alt.adjust ?? 0);
}

/** La CD de una salvación: la escrita, o 8 + competencia + la característica de \`dc_ability\` (sin ella, sin CD). */
export function saveDc(s: SaveRoll, ctx: PhraseContext): number | undefined {
	if (s.dc !== undefined) return s.dc;
	if (!s.dc_ability) return undefined;
	return 8 + (ctx.pb ?? 0) + mod(ctx, s.dc_ability);
}

/** Lo que se suma a los dados de una parte: la característica del ataque (con \`mod\`), el bono mágico y el extra. */
function partExtra(p: DamagePart, attackMod: number, magic: number): number {
	return (p.mod ? attackMod + magic : 0) + (p.bonus ?? 0);
}

/** El promedio de una parte: el escrito a mano o el de los dados más lo que se suma (al menos 1). */
export function partAverage(p: DamagePart, attackMod = 0, magic = 0): number {
	if (p.average !== undefined) return p.average;
	const m = /^(\d+)d(\d+)$/.exec(p.dice);
	const dice = m ? (Number(m[1]) * (Number(m[2]) + 1)) / 2 : Number(p.dice);
	return Math.max(1, Math.floor(dice + partExtra(p, attackMod, magic)));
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
function damageType(type: string | undefined, ctx: PhraseContext): string {
	if (!type) return "";
	return (DAMAGE_TYPES as readonly string[]).includes(type) ? ctx.t(k(`sbAttack.dtype.${type}`)) : type;
}

/** Una parte: «6 (1d6 + 3) Slashing damage»; con dados fijos, «1 Piercing damage». */
function partText(p: DamagePart, attackMod: number, magic: number, ctx: PhraseContext): string {
	const type = damageType(p.type, ctx);
	const avg = partAverage(p, attackMod, magic);
	if (!/d/.test(p.dice)) return ctx.t(k(type ? "sbAttack.damageFlat" : "sbAttack.damageFlatNoType"), { n: avg, type });
	const extra = partExtra(p, attackMod, magic);
	const dice = extra ? `${p.dice} ${extra < 0 ? "−" : "+"} ${Math.abs(extra)}` : p.dice;
	return ctx.t(k(type ? "sbAttack.damage" : "sbAttack.damageNoType"), { avg, dice, type });
}

/** Las opciones del daño: partes unidas por «plus», con su texto detrás, y las opciones por «, or». Resaltadas. */
export function damageText(options: DamageOption[], ctx: PhraseContext, attackMod = 0, magic = 0): string {
	return options
		.map((o) =>
			// Cada parte, resaltada aparte: «más» / «plus» es solo el conector (pedido del desarrollador el 2026-12-01).
			// Su texto de detrás, sin resaltar («… Slashing damage if the target is Bloodied plus …»).
			o.parts
				.map((p) => {
					const hl = ctx.hl(partText(p, attackMod, magic, ctx));
					return p.text ? after(hl, p.text) : hl;
				})
				.join(ctx.t(k("sbAttack.plus"))),
		)
		.join(ctx.t(k("sbAttack.or")));
}

const NUMBER_WORDS = 10;

/** «cada criatura», «hasta dos objetivos», «una criatura que…», «cada criatura en un cono de 30 pies». */
export function targetsText(tg: Targets | undefined, ctx: PhraseContext): string {
	if (!tg) return "";
	const what = tg.what ?? "creature";
	const known = what === "creature" || what === "target";
	const count = tg.count ?? (tg.area ? "each" : 1);
	let who: string;
	const prose = ctx.prose ?? ((x: string) => x);
	if (count === "each") who = ctx.t(k(known ? `sbAttack.each.${what}` : "sbAttack.eachCustom"), { what: prose(what) });
	else if (count === 1) who = known ? ctx.t(k(`sbAttack.one.${what}`)) : prose(what);
	else {
		const n = count <= NUMBER_WORDS ? ctx.t(k(`sbAttack.num.${count}`)) : String(count);
		who = known ? ctx.t(k(`sbAttack.many.${what}`), { n }) : `${n} ${prose(what)}`;
	}
	if (tg.up_to && count !== "each") who = ctx.t(k("sbAttack.upTo"), { what: who });
	let out = who;
	if (tg.area) {
		const a = tg.area;
		const area =
			a.shape === "line" && a.size
				? ctx.t(k(a.width ? "sbAttack.line" : "sbAttack.lineNoWidth"), { length: ctx.areaSize(a.size), width: a.width ? ctx.areaSize(a.width) : "" })
				: a.size
					? ctx.t(k(`sbAttack.shape.${a.shape}`), { size: ctx.areaSize(a.size) })
					: ctx.t(k(`sbAttack.shapeOnly.${a.shape}`));
		// Se resalta el área sin su artículo: «una [esfera de 20 pies de radio]» (pedido del desarrollador el 2026-12-01).
		const [article, rest] = area.includes("§") ? area.split("§") : ["", area];
		out = ctx.t(k("sbAttack.inArea"), { who, area: `${article}${ctx.hl(rest)}` });
	}
	return tg.text ? `${out} ${prose(tg.text)}` : out;
}

/** La distancia: «reach 5 ft.», «range 80/320 ft.» o, en «ambos», «reach 5 ft. or range 20/60 ft.». */
function rangeText(a: AttackRoll, ctx: PhraseContext): string {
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

/** La frase de un ataque: «*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 6 (1d6 + 3) Slashing damage.» (y su salvación). */
export function attackMarkdown(a: AttackRoll, ctx: PhraseContext): string {
	const bonus = attackBonus(a, ctx);
	let roll = ctx.hl(signed(bonus));
	if (a.to_hit_alt) roll += ` (${ctx.hl(signed(altBonus(a.to_hit_alt, a, ctx)))}${a.to_hit_alt.text ? ` ${a.to_hit_alt.text}` : ""})`;
	const head = [roll, rangeText(a, ctx)];
	// Un objetivo sin más no se escribe (decidido por el desarrollador el 2026-11-30); dos o más, o con condición, sí.
	const tg = a.targets;
	const single = !tg || ((tg.count === undefined || tg.count === 1) && !tg.up_to && !tg.text && !tg.area && (!tg.what || tg.what === "creature" || tg.what === "target"));
	if (tg && !single) head.push(targetsText(tg, ctx));
	let out = endSentence(`${ctx.t(k(`sbAttack.kind.${a.kind}`))} ${head.filter(Boolean).join(", ")}`);
	if (a.before) out = `${a.before} ${out}`;
	const hit: string[] = [];
	if (a.damage.length) hit.push(endSentence(damageText(a.damage, ctx, mod(ctx, a.ability), a.magic ?? 0)));
	if (a.save) hit.push(saveMarkdown(a.save, ctx));
	if (hit.length) out += ` ${ctx.t(k("sbAttack.hit"))} ${hit.join(" ")}`;
	return out;
}

/** La frase de una salvación: «*Dexterity Saving Throw:* DC 15, each creature in a 30-foot Cone. *Failure:* … *Success:* Half damage.» */
export function saveMarkdown(s: SaveRoll, ctx: PhraseContext): string {
	const dc = saveDc(s, ctx);
	// Se resalta la característica, no toda la cabecera: «*Tirada de salvación de [Constitución]:*» (2026-12-01).
	const name = (a: string) => ctx.hl(ctx.t(k(`sbAttack.ability.${a}`)));
	// Dos: «*Strength or Dexterity Saving Throw:*», cada una resaltada.
	const ability = s.ability_or ? ctx.t(k("sbAttack.abilityOr"), { a: name(s.ability), b: name(s.ability_or) }) : name(s.ability);
	const head = ctx.t(k("sbAttack.save"), { ability });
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
