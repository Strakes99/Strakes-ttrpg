import { arr, isObj, Raw as Obj, rawStr as str } from "./readers";
import { partAverage } from "./attacks";
import { abilityMod, averageHp, pbForCr, xpForCr } from "./compute";
import { ABILITIES, DEFENSE_PHRASES, defensePhrase, SKILLS } from "./data";
import { findNameRef, insertNameTags } from "./nameTags";
import { joinList } from "./joinList";
import { weaponId } from "./weapons";
import { armorId } from "./armor";
import { migrateRecovery } from "./recovery";
import { convertLegendary } from "./legendary";

/**
 * Importar statblocks (1.4, paso 5): convierte una criatura en el formato JSON de 5etools en las
 * propiedades de una nota de statblock y el texto de su cuerpo. Sin DOM ni Obsidian (se prueba en los
 * tests). La interfaz y el README no nombran 5etools (decisión del desarrollador).
 *
 * Decisiones (docs/hoja-de-ruta.md, 1.4, «PARA RETOMAR», paso 5, y §10.1):
 *  - las marcas `{@…}` se convierten al texto de 2024 con su cursiva; solo se conservan `{@condition}`,
 *    `{@creature}` y `{@spell}`, sin la fuente;
 *  - usos y recargas del nombre, a sus campos;
 *  - lo calculado (PG medios, salvaciones, habilidades, pasiva, PX) se deja vacío si coincide;
 *  - conjuros: bloque principal; los bloques de un solo conjuro se juntan con él (a su lista al día o a
 *    una línea nueva, descartando su texto) salvo los de uso legendario, con recarga o de criaturas sin
 *    bloque principal, que pasan a ser una entrada de la sección de su `displayAs`; los de varios conjuros
 *    con usos compartidos se quedan como bloque propio;
 *  - acciones de guarida (del grupo legendario) a su sección; efectos regionales y variantes de 2014, al
 *    cuerpo de la nota; `_versions` no se importan.
 */


/** Libros de 2024 (sus criaturas son `dnd5e-2024`); el resto, `dnd5e-2014`. */
const SOURCES_2024 = new Set(["XMM", "XPHB", "XDMG"]);

/** ¿Es de 2024? Por su libro o por sus marcas de las reglas de 2024 (`srd52`, `basicRules2024`). También para los conjuros (1.8). */
export function isSource2024(source: string, o: Obj): boolean {
	return SOURCES_2024.has(source) || !!o.srd52 || !!o.basicRules2024;
}

/** Etiqueta del libro para distinguir notas con el mismo nombre («ST-Aboleth (MM'14)»; decisión del desarrollador). */
export function bookLabel(source: string): string {
	return ({ MM: "MM'14", XMM: "MM'24", XPHB: "PHB'24", XDMG: "DMG'24" } as Record<string, string>)[source] ?? source;
}

// ================================================================ marcas {@…}

const ABILITY_NAMES: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const ATK: Record<string, string> = {
	mw: "Melee Weapon Attack",
	rw: "Ranged Weapon Attack",
	"mw,rw": "Melee or Ranged Weapon Attack",
	ms: "Melee Spell Attack",
	rs: "Ranged Spell Attack",
	"ms,rs": "Melee or Ranged Spell Attack",
	m: "Melee Attack",
	r: "Ranged Attack",
};
const ATKR: Record<string, string> = { m: "Melee Attack Roll", r: "Ranged Attack Roll", "m,r": "Melee or Ranged Attack Roll" };
/** Las que se conservan (enlaces, paso 6). */
const KEEP = new Set(["condition", "creature", "spell"]);

/** Escapa lo que Markdown interpretaría en un texto suelto (fuera de las marcas). */
function escapeMarkdown(s: string): string {
	return s.replace(/([*_[\]\\`])/g, "\\$1").replace(/^(\s*)(\d+)\. /, "$1$2\\. ");
}

/** El texto de una marca. `parts` = sus partes separadas por `|`. */
function renderTag(tag: string, body: string): string {
	const parts = body.split("|");
	const p = (i: number) => (parts[i] ?? "").trim();
	const display = p(2) || p(0);
	switch (tag) {
		case "condition":
		case "creature":
		case "spell":
			// En el orden de las notas (nombre|texto|libro; el del bestiario es nombre|libro|texto), sin el libro
			// y con el texto a mostrar solo si es distinto del nombre.
			return p(2) && p(2) !== p(0) ? `{@${tag} ${p(0)}|${p(2)}}` : `{@${tag} ${p(0)}}`;
		case "item":
			// Un arma del SRD (1.6, paso 8): `{@weapon}`, como las de arriba («{@item dagger|phb|daggers}» →
			// «{@weapon dagger|daggers}»). Los demás objetos, su texto.
			if (!weaponId(p(0))) return display;
			return p(2) && p(2) !== p(0) ? `{@weapon ${p(0)}|${p(2)}}` : `{@weapon ${p(0)}}`;
		case "h":
			return "*Hit:* ";
		case "hom":
			return "*Hit or Miss:* ";
		case "atk":
			return `*${ATK[p(0).replace(/\s/g, "")] ?? "Attack"}:*`;
		case "atkr":
			return `*${ATKR[p(0).replace(/\s/g, "")] ?? "Attack Roll"}:*`;
		case "hit": {
			const n = Number(p(0));
			return Number.isFinite(n) ? (n < 0 ? `\u2212${Math.abs(n)}` : `+${n}`) : p(0);
		}
		case "dc":
			return `DC ${p(0)}`;
		case "damage":
		case "dice":
			return (p(1) || p(0)).replace(/summonSpellLevel/g, "the spell's level");
		case "actSave":
			return `*${ABILITY_NAMES[p(0).toLowerCase()] ?? p(0)} Saving Throw:*`;
		case "actSaveFail":
			return p(0) === "1" ? "*First Failure:*" : p(0) === "2" ? "*Second Failure:*" : "*Failure:*";
		case "actSaveSuccess":
			return "*Success:*";
		case "actSaveSuccessOrFail":
			return "*Failure or Success:*";
		case "actSaveFailBy":
			return `*Failure by ${p(0)} or More:*`;
		case "actTrigger":
			return "*Trigger:*";
		case "actResponse":
			return p(0) === "d" ? "*Response\u2014*" : "*Response:*";
		case "recharge":
			return p(0) && p(0) !== "6" ? `(Recharge ${p(0)}\u20136)` : "(Recharge 6)";
		case "chance":
			return p(1) || `${p(0)} percent`;
		case "quickref":
			return p(4) || p(0);
		case "book":
		case "adventure":
			// {@book extreme cold|DMG|5|Extreme Cold}: la tercera parte es el capítulo, no el texto a mostrar.
			return p(0);
		case "filter":
			// {@filter texto|bestiary|filtros…}: la tercera parte no es el texto a mostrar (salía «challenge rating=[&0;&2]»).
			return p(0);
		// {@classFeature nombre|clase|fuente de la clase|nivel|fuente|texto} y {@subclassFeature nombre|clase|fuente|subclase|
		// fuente|nivel|fuente|texto}: el texto propio, si lo hay, en la sexta y la octava parte (la tercera es un libro: salía «PHB»).
		case "classFeature":
			return p(5) || p(0);
		case "subclassFeature":
			return p(7) || p(0);
		case "note":
			return `*${body}*`;
		case "b":
		case "bold":
			return `**${body}**`;
		case "i":
		case "italic":
			return `*${body}*`;
		default:
			// variantrule, status, action, skill, sense, hazard, book, table, adventure, hitYourSpellAttack…
			return display;
	}
}

/**
 * Convierte las marcas de un texto (de dentro afuera, por si van anidadas) y escapa el Markdown del texto
 * suelto. `{@condition}`, `{@creature}` y `{@spell}` se conservan sin la fuente, y `{@item}` de un arma pasa a `{@weapon}`.
 */
export function convertText(text: string): string {
	const keep: string[] = [];
	let s = text;
	// Las marcas convertidas se guardan aparte y se dejan como marcadores, para no escapar su Markdown.
	const holder = (out: string) => {
		keep.push(out);
		return `\uE000${keep.length - 1}\uE000`;
	};
	for (let guard = 0; guard < 20; guard++) {
		let changed = false;
		s = s.replace(/\{@(\w+)(?:\s([^{}]*))?\}/g, (_all, tag: string, body: string | undefined) => {
			changed = true;
			const inner = (body ?? "").replace(/\uE000(\d+)\uE000/g, (_m, i: string) => keep[Number(i)]);
			return holder(renderTag(tag, inner));
		});
		if (!changed) break;
	}
	const escaped = s
		.split(/(\uE000\d+\uE000)/)
		.map((part) => (/^\uE000\d+\uE000$/.test(part) ? part : escapeMarkdown(part)))
		.join("");
	return escaped.replace(/\uE000(\d+)\uE000/g, (_m, i: string) => keep[Number(i)]);
}

/** Texto plano de una marca o una lista (para campos cortos: notas de armadura, sentidos…): sin Markdown. */
export function plainText(text: string): string {
	let s = text;
	for (let guard = 0; guard < 20; guard++) {
		const next = s.replace(/\{@(\w+)(?:\s([^{}]*))?\}/g, (_a, tag: string, body: string | undefined) => {
			const out = renderTag(tag, body ?? "");
			// Las de enlace y los objetos (también las armas, que en un texto pasan a `{@weapon}`), su texto.
			return KEEP.has(tag) || tag === "item" ? (body ?? "").split("|")[2] || (body ?? "").split("|")[0] : out.replace(/\*/g, "");
		});
		if (next === s) break;
		s = next;
	}
	return s.trim();
}

// ================================================================ entradas → Markdown

/** Convierte una lista de entradas de 5etools (textos, listas, subapartados, tablas…) en Markdown. */
export function entriesToMarkdown(entries: unknown, depth = 0): string {
	const blocks: string[] = [];
	for (const e of arr(entries)) {
		if (typeof e === "string") blocks.push(convertText(e));
		else if (isObj(e)) blocks.push(entryObjectToMarkdown(e, depth));
	}
	return blocks.filter(Boolean).join("\n\n");
}

function titled(name: string, body: string): string {
	return name ? `***${convertText(name)}.*** ${body}`.trim() : body;
}

function entryObjectToMarkdown(e: Obj, depth: number): string {
	const type = str(e.type);
	const name = str(e.name);
	if (type === "list") {
		const indent = "  ".repeat(Math.min(depth, 3));
		return arr(e.items)
			.map((it) => {
				if (typeof it === "string") return `${indent}- ${convertText(it)}`;
				if (!isObj(it)) return "";
				const body = it.entry !== undefined ? convertText(str(it.entry)) : entriesToMarkdown(it.entries, depth + 1).replace(/\n\n/g, " ");
				return `${indent}- ${titled(str(it.name), body)}`;
			})
			.filter(Boolean)
			.join("\n");
	}
	if (type === "table") {
		const head = arr(e.colLabels).map((c) => plainText(str(c)));
		const rows = arr(e.rows).map((r) => arr(r).map((c) => plainText(typeof c === "string" ? c : isObj(c) ? str(c.entry ?? c.text ?? "") : str(c)).replace(/\|/g, "\\|")));
		const width = Math.max(head.length, ...rows.map((r) => r.length));
		if (!width) return "";
		const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
		return [line(head.length ? head : Array<string>(width).fill("")), line(Array<string>(width).fill("---")), ...rows.map(line)].join("\n");
	}
	if (type === "spellcasting") {
		// Lanzamiento de conjuros dentro de una variante (2014): texto y listas, en Markdown.
		const lines = [entriesToMarkdown(e.headerEntries, depth)];
		if (Array.isArray(e.will) && e.will.length) lines.push(`**At will:** ${spellNames(e.will)}`);
		if (isObj(e.daily))
			for (const [k, list] of Object.entries(e.daily)) lines.push(`**${k.replace("e", "")}/day${k.endsWith("e") ? " each" : ""}:** ${spellNames(list)}`);
		lines.push(entriesToMarkdown(e.footerEntries, depth));
		return titled(name, lines.filter(Boolean).join("\n\n"));
	}
	// entries, item, itemSub, inset, variant, variantSub, inline… : su nombre (si lo tiene) y sus entradas.
	const body = e.entry !== undefined ? convertText(str(e.entry)) : entriesToMarkdown(e.entries, depth + 1);
	return titled(name, body);
}

const spellNames = (list: unknown) =>
	arr(list)
		.map((s) => `*${plainText(str(s))}*`)
		.join(", ");

// ================================================================ cabecera y defensa

const SIZE: Record<string, string> = { T: "tiny", S: "small", M: "medium", L: "large", H: "huge", G: "gargantuan" };

/** Alineamiento como frase en inglés («Lawful Evil», «Any Non-Good Alignment»…). */
export function alignmentPhrase(v: unknown): string {
	const list = arr(v);
	if (list.some(isObj))
		return list
			.filter(isObj)
			.map((o) => `${alignmentPhrase(o.alignment ?? o.special)}${o.chance ? ` (${str(o.chance)}%)` : ""}`)
			.join(" or ");
	const codes = new Set(list.map((x) => str(x).toUpperCase()));
	if (!codes.size) return "";
	if (codes.has("A")) return "Any Alignment";
	if (codes.has("U")) return "Unaligned";
	const lc = ["L", "NX", "C"].filter((c) => codes.has(c));
	const ge = ["G", "NY", "E"].filter((c) => codes.has(c));
	const word: Record<string, string> = { L: "Lawful", C: "Chaotic", G: "Good", E: "Evil", NX: "Neutral", NY: "Neutral", N: "Neutral" };
	if (lc.length === 3 && ge.length === 3) return "Any Alignment";
	if (lc.length === 3 && ge.length === 2) return `Any Non-${word[["G", "NY", "E"].find((c) => !codes.has(c)) ?? "G"]} Alignment`;
	if (ge.length === 3 && lc.length === 2) return `Any Non-${word[["L", "NX", "C"].find((c) => !codes.has(c)) ?? "L"]} Alignment`;
	if (ge.length === 3 && lc.length === 1) return `Any ${word[lc[0]]} Alignment`;
	if (lc.length === 3 && ge.length === 1) return `Any ${word[ge[0]]} Alignment`;
	const parts = [...codes].map((c) => word[c] ?? c);
	if (parts.length === 2 && parts[0] === "Neutral" && parts[1] === "Neutral") return "Neutral";
	return parts.join(" ");
}

function typeFields(t: unknown): { type: string[]; subtype: string[]; swarm?: string } {
	if (typeof t === "string") return { type: [t.toLowerCase()], subtype: [] };
	if (!isObj(t)) return { type: [], subtype: [] };
	const base = t.type;
	const type = isObj(base) && Array.isArray(base.choose) ? base.choose.map((x) => str(x).toLowerCase()) : [str(base).toLowerCase()].filter(Boolean);
	const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
	const subtype = arr(t.tags)
		.map((x) => (typeof x === "string" ? x : isObj(x) ? str(x.tag) : ""))
		.filter(Boolean)
		.map(cap);
	return { type, subtype, ...(t.swarmSize ? { swarm: SIZE[str(t.swarmSize)] } : {}) };
}

/**
 * Lo que da la CA en un bestiario (`from`, 2014): una armadura del SRD pasa a su marca (1.7, paso 4; decisión F),
 * `{@item plate armor|phb}` o «plate armor» → `{@armor Plate Armor}`; lo demás («natural armor», una armadura mágica),
 * su texto. La marca va sin texto propio, para que se vea con el nombre del idioma del contenido.
 */
function acSource(x: unknown): string {
	const raw = str(x);
	const item = /^\s*\{@item\s+([^|{}]+)[^{}]*\}\s*$/i.exec(raw);
	// Otra marca (`{@spell shield}`): su texto, aunque se llame como una armadura (revisión de la 1.7).
	if (!item && raw.includes("{@")) return plainText(raw);
	const name = (item ? item[1] : plainText(raw)).trim();
	return armorId(name) ? `{@armor ${titleCase(name)}}` : plainText(raw);
}

function acFields(ac: unknown): { ac?: number | string; ac_note?: string } {
	const list = arr(ac);
	if (!list.length) return {};
	const first = list[0];
	const notes: string[] = [];
	let value: number | string | undefined;
	if (typeof first === "number") value = first;
	else if (isObj(first)) {
		if (first.special !== undefined) value = plainText(str(first.special));
		else value = Number(first.ac);
		if (Array.isArray(first.from)) notes.push(first.from.map(acSource).join(", "));
		if (first.condition) notes.push(plainText(str(first.condition)));
	}
	// Las demás: CA alternativas («15 with mage armor», «11 while prone»).
	for (const x of list.slice(1)) {
		if (typeof x === "number") notes.push(String(x));
		else if (isObj(x)) notes.push([str(x.ac), x.from ? `(${arr(x.from).map(acSource).join(", ")})` : "", x.condition ? plainText(str(x.condition)) : ""].filter(Boolean).join(" "));
	}
	const note = notes.filter(Boolean).join(", ");
	return { ...(value !== undefined && value !== "" ? { ac: value } : {}), ...(note ? { ac_note: note } : {}) };
}

function hpFields(hp: unknown): { hp?: number | string; hp_formula?: string } {
	if (!isObj(hp)) return {};
	if (hp.special !== undefined) return { hp: plainText(str(hp.special)) };
	const formula = str(hp.formula).trim();
	const average = typeof hp.average === "number" ? hp.average : undefined;
	// La media se calcula de la fórmula: solo se guarda si no coincide (p. ej. el Duergar de 2014).
	const keepAverage = average !== undefined && (!formula || averageHp(formula) !== average);
	return { ...(keepAverage ? { hp: average } : {}), ...(formula ? { hp_formula: formula } : {}) };
}

function speedFields(speed: unknown): { speed: Obj; hover: boolean } {
	const out: Obj = {};
	let hover = false;
	if (typeof speed === "number") return { speed: { walk: speed }, hover };
	if (!isObj(speed)) return { speed: out, hover };
	if (speed.canHover) hover = true;
	for (const key of ["walk", "burrow", "climb", "fly", "swim"]) {
		const v = speed[key];
		if (v === undefined) continue;
		if (typeof v === "number") out[key] = v;
		else if (isObj(v)) {
			let cond = plainText(str(v.condition));
			if (/\bhover\b/i.test(cond)) {
				hover = true;
				cond = cond.replace(/\(hover\)/i, "").replace(/\bhover;\s*/i, "").replace(/\(\s*\)/, "").trim();
			}
			out[key] = cond ? `${str(v.number)} ft. ${cond}` : Number(v.number);
		}
	}
	// Velocidades alternativas (licántropos) y a elegir (enjambre de insectos): como texto.
	if (isObj(speed.alternate))
		for (const [key, list] of Object.entries(speed.alternate)) {
			const extra = arr(list)
				.map((x) => (isObj(x) ? `${str(x.number)} ft. ${plainText(str(x.condition))}`.trim() : `${str(x)} ft.`))
				.join(", ");
			const base = out[key];
			out[key] = base === undefined ? extra : `${typeof base === "number" ? `${base} ft.` : str(base)}, or ${extra}`;
		}
	if (isObj(speed.choose)) {
		const ch = speed.choose;
		for (const key of arr(ch.from).map(str)) if (out[key] === undefined) out[key] = `${str(ch.amount)} ft. ${plainText(str(ch.note))}`.trim();
	}
	return { speed: out, hover };
}

function crFields(cr: unknown, pbNote: unknown): Obj {
	const out: Obj = {};
	if (typeof cr === "string") out.cr = cr;
	else if (isObj(cr)) {
		out.cr = str(cr.cr);
		if (cr.xpLair !== undefined) out.lair = true; // 2024: siempre los PX del VD siguiente (regla)
		if (cr.lair !== undefined) {
			// 2014: VD en la guarida (no son PX): sus PX, a mano.
			const xp = xpForCr(str(cr.lair));
			out.lair = true;
			if (xp !== undefined) out.xp_lair = xp;
		}
		if (typeof cr.xp === "number" && cr.xp !== xpForCr(str(cr.cr))) out.xp = cr.xp;
	}
	if (!out.cr && pbNote) out.pb = plainText(str(pbNote));
	return out;
}

// ================================================================ características y competencias

const signedNumber = (v: unknown): number | undefined => {
	const m = /^\s*([+-−]?\d+)\s*$/.exec(str(v).replace("\u2212", "-"));
	return m ? Number(m[1]) : undefined;
};

/**
 * Salvaciones y habilidades de la criatura: las que dan su característica más el BC (o el doble, pericia) quedan como
 * competencia; las demás, como valor escrito y, desde el 11c.6, también con la competencia marcada (estar en la lista ya
 * dice que la tiene: la marca de la hoja solo lee las casillas).
 */
function savesAndSkills(m: Obj, pb: number | undefined): Obj {
	const out: Obj = {};
	const mod = (a: string) => (typeof m[a] === "number" ? abilityMod(m[a]) : undefined);
	if (isObj(m.save)) {
		const profs: string[] = [];
		const saves: Obj = {};
		for (const [a, v] of Object.entries(m.save)) {
			const ab = a.toLowerCase();
			if (!(ABILITIES as readonly string[]).includes(ab)) continue;
			const n = signedNumber(v);
			const md = mod(ab);
			profs.push(ab);
			if (n === undefined || md === undefined || pb === undefined || n !== md + pb) saves[ab] = n ?? plainText(str(v));
		}
		if (profs.length) out.save_proficiencies = ABILITIES.filter((a) => profs.includes(a));
		if (Object.keys(saves).length) out.saves = saves;
	}
	if (isObj(m.skill)) {
		const profs: Obj = {};
		const values: Obj = {};
		for (const [k, v] of Object.entries(m.skill)) {
			const id = k.toLowerCase().replace(/\s+/g, "_");
			const ability = SKILLS[id];
			if (!ability) continue;
			const n = signedNumber(v);
			const md = mod(ability);
			if (n !== undefined && md !== undefined && pb !== undefined && n !== md + pb && n === md + 2 * pb) profs[id] = "expertise";
			else {
				profs[id] = "proficient";
				if (n === undefined || md === undefined || pb === undefined || n !== md + pb) values[id] = n ?? plainText(str(v));
			}
		}
		if (Object.keys(profs).length) out.skill_proficiencies = profs;
		if (Object.keys(values).length) out.skills = values;
	}
	return out;
}

const DAMAGE = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);

const andList = (items: string[]) => joinList(items, "en", "conjunction");

/**
 * Una frase de daño no mágico (1.6, paso 7a), con la forma con la que se guarda (la primera de `DEFENSE_PHRASES`:
 * «from nonmagical weapons» pasa a «from nonmagical attacks»); lo demás, tal cual.
 */
function canonicalDefense(text: string): string {
	const id = defensePhrase(text);
	return id ? (Object.keys(DEFENSE_PHRASES).find((k) => DEFENSE_PHRASES[k] === id) ?? text) : text;
}

/** Resistencias, inmunidades, vulnerabilidades o inmunidades a condiciones: ids, o texto si llevan nota. */
function defenseList(v: unknown, key: string, ids: (s: string) => boolean): string[] {
	const out: string[] = [];
	for (const x of arr(v)) {
		if (typeof x === "string") out.push(ids(x.toLowerCase()) ? x.toLowerCase() : canonicalDefense(plainText(x)));
		else if (isObj(x)) {
			if (x.special !== undefined) out.push(plainText(str(x.special)));
			else {
				const items = arr(x[key]).map((y) => (typeof y === "string" ? y : isObj(y) ? defenseList(y, key, ids).join("; ") : ""));
				const text = [x.preNote ? plainText(str(x.preNote)) : "", andList(items.filter(Boolean)), x.note ? plainText(str(x.note)) : ""].filter(Boolean).join(" ");
				if (text) out.push(canonicalDefense(text));
			}
		}
	}
	return out;
}

const SENSE_RE = /^(darkvision|blindsight|tremorsense|truesight)\s+(\d+)\s*ft\.?\s*(.*)$/i;

function sensesFields(v: unknown): Obj {
	const senses: Obj = {};
	const other: string[] = [];
	for (const s of arr(v).map((x) => plainText(str(x)))) {
		const m = SENSE_RE.exec(s);
		if (m) senses[m[1].toLowerCase()] = m[3].trim() ? `${m[2]} ft. ${m[3].trim()}` : Number(m[2]);
		else if (s) other.push(s);
	}
	return { ...(Object.keys(senses).length ? { senses } : {}), ...(other.length ? { senses_other: other } : {}) };
}

/** Idiomas: 5etools parte algunas frases por las comas («and Sylvan but can't speak them»); se vuelven a unir. */
function languages(v: unknown): string[] {
	const out: string[] = [];
	for (const raw of arr(v).map((x) => plainText(str(x)))) {
		if (!raw) continue;
		if (out.length && /^(and|but|or)\b/i.test(raw)) out[out.length - 1] += `, ${raw}`;
		else out.push(raw);
	}
	// La telepatía tras «;» va aparte, también cuando la frase se unió a la anterior («…, and Primordial but can't
	// speak; telepathy 120 ft.», el Kraken: antes se quedaba pegada).
	return out.flatMap((x) => x.split(/;\s*/)).filter(Boolean);
}

/**
 * Mayúscula inicial en cada palabra. Una letra con tilde o un apóstrofo no empiezan palabra (con `\b`,
 * «bastón» salía «BastóN» y «smith's», «Smith'S»). Desde el 2026-11-26, las palabras pequeñas van en minúscula.
 */
/** Artículos, preposiciones y conjunciones (inglés y español): en minúscula salvo al principio («Potion of Healing», «Cota de Malla»). */
const SMALL_WORDS = new Set("a an the of and or in on with for to de del la el los las y o e u en con sin para por al un una contra sobre".split(" "));
const titleCase = (s: string) =>
	s.replace(/[\p{L}\p{M}'’]+/gu, (word: string, at: number) => (at > 0 && SMALL_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1)));

/**
 * El equipo (2024): cada objeto con su cantidad detrás. Un arma o una armadura del SRD pasa a su marca (1.7, paso 4;
 * decisión F): «{@weapon Javelin} (6)», «{@armor Chain Mail}».
 */
function gearList(v: unknown): string[] {
	const mark = (name: string) => (weaponId(name) ? `{@weapon ${name}}` : armorId(name) ? `{@armor ${name}}` : name);
	return arr(v)
		.map((x) => {
			if (typeof x === "string") return mark(titleCase(plainText(x.split("|")[0])));
			if (isObj(x)) {
				const name = mark(titleCase(plainText(str(x.item).split("|")[0])));
				return typeof x.quantity === "number" && x.quantity > 1 ? `${name} (${x.quantity})` : name;
			}
			return "";
		})
		.filter(Boolean);
}

// ================================================================ rasgos y acciones

interface Entry {
	name: string;
	text: string;
	uses?: number;
	uses_lair?: number;
	uses_per?: "short" | "long";
	recharge?: number | "short" | "long" | "short_or_long";
	attack?: Obj;
	save?: Obj;
}

/** Separa del nombre los usos y la recarga («Bite {@recharge 5}», «Legendary Resistance (3/Day, or 4/Day in Lair)»…). */
export function parseEntryName(raw: string): Omit<Entry, "text"> {
	let name = raw.trim();
	const out: Omit<Entry, "text" | "name"> = {};
	const tag = /\s*\{@recharge(?:\s+(\d))?\}\s*$/.exec(name);
	if (tag) {
		out.recharge = tag[1] ? Number(tag[1]) : 6;
		name = name.slice(0, tag.index).trim();
	}
	const paren = /\s*\(([^()]*)\)\s*$/.exec(name);
	if (paren) {
		const keep: string[] = [];
		for (const part of paren[1].split(/;\s*/)) {
			let m: RegExpExecArray | null;
			if ((m = /^(\d+)\/Day(?:,? or (\d+)\/Day in Lair)?$/i.exec(part))) {
				out.uses = Number(m[1]);
				if (m[2]) out.uses_lair = Number(m[2]);
			} else if ((m = /^(\d+)\/(Short|Long) Rest$/i.exec(part))) {
				out.uses = Number(m[1]);
				out.uses_per = m[2].toLowerCase() as "short" | "long";
			} else if ((m = /^Recharge (\d)(?:[–-]6)?$/i.exec(part))) out.recharge = Number(m[1]);
			else if (/^Recharges? after a Short or Long Rest$/i.test(part)) out.recharge = "short_or_long";
			else if (/^Recharges? after a Long Rest$/i.test(part)) out.recharge = "long";
			else if (/^Recharges? after a Short Rest$/i.test(part)) out.recharge = "short";
			else keep.push(part);
		}
		name = name.slice(0, paren.index).trim() + (keep.length ? ` (${keep.join("; ")})` : "");
	}
	return { name: plainText(name), ...out };
}

function entryList(v: unknown, stats: Stats): Entry[] {
	return arr(v)
		.filter(isObj)
		.map((e) => ({ ...parseEntryName(str(e.name)), ...entryBody(e.entries ?? e.entry, stats) }));
}

/** El cuerpo de una entrada: su ataque o su salvación con campos, si su primer texto tiene la frase habitual, y el texto. */
function entryBody(entries: unknown, stats: Stats): { attack?: Obj; save?: Obj; text: string } {
	const list = arr(entries);
	const fields = typeof list[0] === "string" ? structuredFields(list[0], stats) : null;
	if (!fields) return { text: entriesToMarkdown(entries) };
	const { rest, ...roll } = fields;
	const text = entriesToMarkdown([rest, ...list.slice(1)].filter((x) => x !== ""));
	// Si la frase era todo el primer párrafo, lo de detrás (otro párrafo, una lista) empieza en un párrafo nuevo.
	return { ...roll, text: !rest && text ? `\n\n${text}` : text };
}

// ================================================================ ataques y salvaciones con campos

/*
 * 1.5.2, paso 6: las entradas con la frase habitual de un ataque o una salvación pasan a sus campos (`attack` /
 * `save`, ver `data.ts`), y el statblock escribe la frase él mismo (en 2024 y en el idioma del contenido):
 *  - 2024: las marcas `{@atkr}` + `{@hit}` + `{@h}`, y `{@actSave}` + `{@dc}` + `{@actSaveFail}` / `{@actSaveSuccess}`;
 *  - 2014: `{@atk}` + `{@hit} to hit` + `{@h}`, y la salvación de los alientos («Each creature in that area must make
 *    a DC 21 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much damage on a
 *    successful one.») o «… must succeed on a DC 10 Dexterity saving throw or take 4 (1d8) fire damage.».
 * También la traducción al español de los bestiarios del desarrollador (opción A, 2026-12-02), que escribe esas
 * frases ya traducidas: «{@i Tirada de ataque cuerpo a cuerpo:} {@hit 7}, alcance 5 pies. {@i Impacto:} …» (ver
 * `PHRASES`). Lo que no encaja del todo se queda como texto: el plugin debe reproducir el texto, no la forma. La
 * característica del ataque se deduce del bono (y del bono mágico); si no cuadra, el bono queda escrito a mano. La CD,
 * escrita.
 */

interface Stats {
	scores: Partial<Record<string, number>>;
	pb?: number;
}

/** Cómo se escriben las frases en un idioma del JSON (con grupos con nombre donde el orden cambia). */
interface PhraseLang {
	/** Es un ataque (aunque luego no encaje). */
	isAttack: RegExp;
	/** El ataque entero: `before`, `label` (tipo), `bonus`, `altValue`/`altText` (bono alternativo), `head` (distancia y objetivos) e `hit`. */
	attack: RegExp;
	kind(label: string): { kind: string; spell: boolean } | undefined;
	/** La distancia (y, en 2014, los objetivos) de la cabecera, según el tipo de ataque. */
	distance(head: string, kind: string): { range: string; targets?: string } | null;
	/** Una parte del daño (grupos: promedio, dados, tipo) y el tipo escrito → su id. */
	part: string;
	types: Record<string, string>;
	/** Lo que une dos partes o dos opciones; `or`, si es una opción nueva. */
	join: string;
	or: RegExp;
	/** Una salvación de 2024: dónde empieza y entera (`ability`, `dc`, `targets`, `rest` = desde «Si falla»). */
	saveStart: string;
	save: RegExp;
	ability(word: string): string | undefined;
	/** La siguiente etiqueta tras «Si falla» y «Éxito» con su texto. */
	mark: RegExp;
	success: RegExp;
	half: RegExp;
	/** A quién: `word` (cuántos), `upTo`, `what`, `rest`; y las áreas al principio de `rest`. */
	who: RegExp;
	count: Record<string, number | "each">;
	what: Record<string, string>;
	areas: [RegExp, (a: RegExpExecArray) => Obj][];
	/** Las salvaciones de 2014 (`dc`, `ability`): «…, la mitad si la supera» y «… o recibe el daño». */
	save2014: { re: RegExp; end: string; half: boolean }[];
}

const rangeOf = (normal: string, long: string | undefined) => (long ? `${normal}/${long}` : normal);
const NUMBERS_EN = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const NUMBERS_ES = ["dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];
const numberWords = (one: string[], list: string[]): Record<string, number | "each"> => ({
	...Object.fromEntries(one.map((w) => [w, 1])),
	...Object.fromEntries(list.map((w, i) => [w, i + 2])),
});
const DAMAGE_IDS = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
/** Un tipo de daño o varios a elegir («necrotic or radiant», «de ácido, de frío o de fuego»; 1.11, punto 5.11). */
const typeList = (words: string[], or: string): string => {
	const one = `(?:${words.join("|")})(?![\\p{L}])`;
	return `${one}(?:(?:, ${or} |, | ${or} )${one})*`;
};
/** Los tipos de daño de la traducción (como los escribe `sbAttack.dtype.*` en español). */
export const DAMAGE_ES: Record<string, string> = {
	"de ácido": "acid",
	contundente: "bludgeoning",
	"de frío": "cold",
	"de fuego": "fire",
	"de fuerza": "force",
	"de relámpago": "lightning",
	necrótico: "necrotic",
	perforante: "piercing",
	"de veneno": "poison",
	psíquico: "psychic",
	radiante: "radiant",
	cortante: "slashing",
	"de trueno": "thunder",
};
const ABILITY_ES: Record<string, string> = { fuerza: "str", destreza: "dex", constitución: "con", inteligencia: "int", sabiduría: "wis", carisma: "cha" };
const DICE_PART = `(\\d+)(?: \\(\\{@damage ([^}|]+)\\}\\))?`;

const PHRASES: PhraseLang[] = [
	{
		isAttack: /\{@atkr? /,
		attack: /^(?<before>[^]*?)\{@atkr? (?<label>[^}]*)\} \{@hit (?<bonus>-?\d+)\}(?: to hit)?(?: \(\{@hit (?<altValue>-?\d+)\}(?: to hit)? (?<altText>[^)]*)\))?, (?<head>[^]*?) ?\{@h\}(?<hit>[^]*)$/,
		kind: (label) => {
			const code = label.replace(/\s/g, "");
			const kind = ({ m: "melee", r: "ranged", "m,r": "both", mw: "melee", rw: "ranged", "mw,rw": "both", ms: "melee", rs: "ranged", "ms,rs": "both" } as Record<string, string>)[code];
			return kind ? { kind, spell: code.includes("s") } : undefined;
		},
		// «reach 5 ft., one target.», «range 30/120 ft.», «reach 5 ft. or range 20/60 ft.».
		distance: (head, kind) => {
			const m = /^(?:reach (\d+) (?:ft|feet)\.?(?: or range (\d+)(?:\/(\d+))? (?:ft|feet)\.?)?|range (\d+)(?:\/(\d+))? (?:ft|feet)\.?)(?:, ([^]+?))?\.?$/i.exec(head);
			if (!m) return null;
			const [reach, bothNormal, bothLong, rangeNormal, rangeLong, targets] = [m[1], m[2], m[3], m[4], m[5], m[6]];
			if (kind === "melee" && reach && !bothNormal) return { range: reach, targets };
			if (kind === "ranged" && rangeNormal) return { range: rangeOf(rangeNormal, rangeLong), targets };
			if (kind === "both" && reach && bothNormal) return { range: `${reach}, ${rangeOf(bothNormal, bothLong)}`, targets };
			return null;
		},
		part: `${DICE_PART} (${typeList(DAMAGE_IDS, "or")}) damage`,
		types: Object.fromEntries(DAMAGE_IDS.map((id) => [id, id])),
		join: " plus |,? or ",
		or: /\bor\b/,
		saveStart: "{@actSave ",
		save: /^\{@actSave (?<ability>\w+)\} \{@dc (?<dc>\d+)\}(?:, (?<targets>[^]*?))?\. \{@actSaveFail\} (?<rest>[^]*)$/,
		ability: (w) => (ABILITY_NAMES[w.toLowerCase()] ? w.toLowerCase() : ABILITY_BY_NAME[w.toLowerCase()]),
		mark: /\{@actSave/,
		success: /^\{@actSaveSuccess\} ([^]*?)(?=\{@actSave|$)/,
		half: /^half damage\.?$/i,
		who: new RegExp(`^(?<word>each|one|${NUMBERS_EN.join("|")}|up to (?<upTo>${NUMBERS_EN.join("|")})) (?<what>creature|target)s?\\b(?<rest>.*)$`, "i"),
		count: { each: "each", ...numberWords(["one"], NUMBERS_EN) },
		what: { creature: "creature", target: "target" },
		// Solo con «a»: el statblock escribe «a 30-foot…»; «an 80-foot…» se queda en la condición.
		areas: [
			[/^in a (\d+)-foot (cone|cube|emanation)\b/i, (a) => ({ shape: a[2].toLowerCase(), size: Number(a[1]) })],
			[/^in a (\d+)-foot-radius sphere\b/i, (a) => ({ shape: "sphere", size: Number(a[1]) })],
			[/^in a (\d+)-foot-radius, (\d+)-foot[- ](?:high|tall) cylinder\b/i, (a) => ({ shape: "cylinder", size: Number(a[1]), height: Number(a[2]) })],
			[/^in a (\d+)-foot-long, (\d+)-foot-wide line\b/i, (a) => ({ shape: "line", size: Number(a[1]), width: Number(a[2]) })],
		],
		save2014: [
			{ re: / must make a \{@dc (?<dc>\d+)\} (?<ability>\w+) saving throw, taking /, end: " on a failed save, or half as much damage on a successful one.", half: true },
			{ re: / must succeed on a \{@dc (?<dc>\d+)\} (?<ability>\w+) saving throw or take /, end: ".", half: false },
		],
	},
	{
		isAttack: /\{@i (?:Tirada de ataque|Ataque)[^}]*:\}/,
		attack: /^(?<before>[^]*?)\{@i (?<label>(?:Tirada de ataque|Ataque con arma|Ataque de conjuro|Ataque) (?:cuerpo a cuerpo o a distancia|cuerpo a cuerpo|a distancia)):\} \{@hit (?<bonus>-?\d+)\}(?: a impactar)?(?: \(\{@hit (?<altValue>-?\d+)\}(?: a impactar)? (?<altText>[^)]*)\))?, (?<head>[^]*?) ?\{@i Impacto:\} ?(?<hit>[^]*)$/,
		kind: (label) => ({
			kind: label.endsWith("cuerpo a cuerpo o a distancia") ? "both" : label.endsWith("cuerpo a cuerpo") ? "melee" : "ranged",
			spell: label.startsWith("Ataque de conjuro"),
		}),
		// «alcance 5 pies, un objetivo.», «alcance 30/120 pies.», «alcance 5 pies o alcance 20/60 pies.»: en español,
		// «alcance» sirve para los dos; lo decide el tipo de ataque.
		distance: (head, kind) => {
			const m = /^alcance (\d+)(?:\/(\d+))? pies(?: o alcance (\d+)(?:\/(\d+))? pies)?(?:, ([^]+?))?\.?$/i.exec(head);
			if (!m) return null;
			if (m[3]) return kind === "both" && !m[2] ? { range: `${m[1]}, ${rangeOf(m[3], m[4])}`, targets: m[5] } : null;
			if (kind === "melee" && !m[2]) return { range: m[1], targets: m[5] };
			if (kind === "ranged") return { range: rangeOf(m[1], m[2]), targets: m[5] };
			return null;
		},
		part: `${DICE_PART} de daño (${typeList(Object.keys(DAMAGE_ES), "o")})`,
		types: DAMAGE_ES,
		join: " más |,? o ",
		or: /(^|[\s,])o\s/,
		saveStart: "{@i Tirada de salvación de ",
		save: /^\{@i Tirada de salvación de (?<ability>\p{L}+):\} CD (?<dc>\d+)(?:, (?<targets>[^]*?))?\. \{@i Fallo:\} (?<rest>[^]*)$/u,
		ability: (w) => ABILITY_ES[w.toLowerCase()],
		mark: /\{@i [^}]*:\}/,
		success: /^\{@i Éxito:\} ([^]*?)(?=\{@i [^}]*:\}|$)/,
		half: /^la mitad del daño\.?$/i,
		who: new RegExp(`^(?<word>cada|toda|todo|una?|${NUMBERS_ES.join("|")}|hasta (?<upTo>${NUMBERS_ES.join("|")})) (?<what>criatura|objetivo)s?(?![\\p{L}])(?<rest>.*)$`, "iu"),
		count: { cada: "each", toda: "each", todo: "each", ...numberWords(["un", "una"], NUMBERS_ES) },
		what: { criatura: "creature", objetivo: "target" },
		areas: [
			[/^en un (cono|cubo) de (\d+) pies(?![\p{L}])/iu, (a) => ({ shape: a[1].toLowerCase() === "cono" ? "cone" : "cube", size: Number(a[2]) })],
			[/^en una emanación de (\d+) pies(?![\p{L}])/iu, (a) => ({ shape: "emanation", size: Number(a[1]) })],
			[/^en una esfera de (\d+) pies de radio(?![\p{L}])/iu, (a) => ({ shape: "sphere", size: Number(a[1]) })],
			[/^en un cilindro de (\d+) pies de radio y (\d+) pies de alt(?:o|ura)(?![\p{L}])/iu, (a) => ({ shape: "cylinder", size: Number(a[1]), height: Number(a[2]) })],
			[/^en una línea de (\d+) pies de largo y (\d+) pies de ancho(?![\p{L}])/iu, (a) => ({ shape: "line", size: Number(a[1]), width: Number(a[2]) })],
		],
		save2014: [
			{ re: / debe realizar una tirada de salvación de (?<ability>\p{L}+) CD (?<dc>\d+); recibe /u, end: " si falla la tirada de salvación, o la mitad del daño si la supera.", half: true },
			{ re: / debe superar una tirada de salvación de (?<ability>\p{L}+) CD (?<dc>\d+) o recibir /u, end: ".", half: false },
		],
	},
];
/** Las expresiones del daño de cada idioma, ya compiladas. */
const DAMAGE_RES = new Map(PHRASES.map((l) => [l, { part: new RegExp(`^${l.part}`, "iu"), join: new RegExp(`(${l.join})(?=${l.part})`, "iu") }]));
const ABILITY_BY_NAME: Record<string, string> = Object.fromEntries(Object.entries(ABILITY_NAMES).map(([id, n]) => [n.toLowerCase(), id]));

/** Dónde acaba la frase que empieza en `from`: el primer punto seguido de espacio o del final (no el de «ft.»). */
function sentenceEnd(s: string, from = 0): number {
	const re = /(?<!\bft)\.(?=\s|$)/g;
	re.lastIndex = from;
	const m = re.exec(s);
	return m ? m.index : s.length;
}

interface RawPart {
	avg: number;
	dice: string;
	/** Lo que se suma a los dados («1d8 + 3» → 3). */
	plus: number;
	type: string | string[];
	text?: string;
}

/** «1d8 + 3» → dados y lo que se suma; un número suelto («1») también vale. */
function parseDice(body: string): { dice: string; plus: number } | null {
	const m = /^(\d+d\d+|\d+)(?:\s*([+\-−])\s*(\d+))?$/i.exec(body.trim());
	if (!m) return null;
	return { dice: m[1].toLowerCase(), plus: m[3] ? (m[2] === "+" ? 1 : -1) * Number(m[3]) : 0 };
}

/**
 * Las opciones del daño al principio de `s` (con sus marcas): partes unidas por «plus», opciones por «, or», y el texto
 * de entre medias, detrás de la parte a la que sigue. `end`: dónde acaba la última parte (su texto lo decide quien llama).
 */
function readDamageRaw(s: string, lang: PhraseLang): { options: RawPart[][]; end: number } | null {
	const re = DAMAGE_RES.get(lang);
	if (!re) return null;
	const options: RawPart[][] = [[]];
	let pos = 0;
	for (;;) {
		const m = re.part.exec(s.slice(pos));
		if (!m) return null;
		const dice = m[2] !== undefined ? parseDice(m[2]) : { dice: m[1], plus: 0 };
		const types = m[3].toLowerCase().split(/, (?:or|o) |, | (?:or|o) /).map((x) => lang.types[x]);
		if (!dice || types.some((x) => !x)) return null;
		const type = types.length > 1 ? types : types[0];
		const current = options[options.length - 1];
		current.push({ avg: Number(m[1]), ...dice, type });
		pos += m[0].length;
		const join = re.join.exec(s.slice(pos));
		if (!join || pos + join.index > sentenceEnd(s, pos)) return { options, end: pos };
		const text = s.slice(pos, pos + join.index).trim();
		if (text) current[current.length - 1].text = text;
		if (lang.or.test(join[1])) options.push([]);
		pos += join.index + join[1].length;
	}
}

/**
 * Las opciones del daño como campos. `attackMod`: el modificador de la característica del ataque (solo en ataques);
 * `magic`, el bono mágico del arma, que va al «Extra» de las partes con «+ Caract.» (1.10, paso 11c.3h2; antes, `magic`).
 */
function damageFields(options: RawPart[][], attackMod?: number, magic = 0): Obj[] {
	return options.map((parts) => ({
		parts: parts.map((p, i) => {
			const out: Obj = { dice: p.dice };
			const rolled = /d/.test(p.dice);
			// La característica suma en la primera parte de cada opción si cuadra; lo demás es un extra.
			if (rolled && i === 0 && attackMod !== undefined && p.plus === attackMod + magic) {
				out.mod = true;
				if (magic) out.bonus = magic;
			} else if (rolled && p.plus) out.bonus = p.plus;
			out.type = p.type;
			const calc = partAverage({ dice: p.dice, mod: out.mod === true, bonus: out.bonus as number | undefined }, attackMod ?? 0);
			if (calc !== p.avg) out.average = p.avg;
			if (p.text) out.text = convertText(p.text);
			return out;
		}),
	}));
}

/**
 * La característica del ataque a partir del bono: la que da característica + competencia (+ un bono mágico de 1 a 3
 * que también sume al daño). Si ninguna cuadra, el bono va escrito a mano y la característica sale del daño.
 */
function attackAbility(bonus: number, firstPlus: number | undefined, kind: string, stats: Stats): { ability?: string; magic?: number; manual: boolean } {
	const order = kind === "ranged" ? ["dex", "str", "cha", "wis", "int", "con"] : ["str", "dex", "cha", "wis", "int", "con"];
	const scored = order.filter((a) => typeof stats.scores[a] === "number").map((a) => ({ a, mod: abilityMod(stats.scores[a] as number) }));
	if (stats.pb !== undefined) {
		const pb = stats.pb;
		const fits = (x: { mod: number }, magic: number) => x.mod + pb + magic === bonus && (firstPlus === undefined ? magic === 0 : firstPlus === x.mod + magic);
		// Sin bono mágico, cualquiera; con él, la habitual del tipo de ataque primero (Fuerza +2 mágico antes que Destreza
		// +1 mágico en un cuerpo a cuerpo: dan los mismos números).
		const plain = scored.find((x) => fits(x, 0));
		if (plain) return { ability: plain.a, manual: false };
		for (const x of scored)
			for (const magic of [1, 2, 3]) if (fits(x, magic)) return { ability: x.a, magic, manual: false };
		const byBonus = scored.find((x) => x.mod + pb === bonus);
		if (byBonus) return { ability: byBonus.a, manual: false };
	}
	const byDamage = firstPlus === undefined ? undefined : scored.find((x) => x.mod === firstPlus);
	return { ability: byDamage?.a, manual: true };
}

/**
 * A quién afecta («each creature in a 30-foot Cone», «one creature the dragon can see within 120 feet», «up to two
 * targets»), ya en Markdown. Lo que no encaja, entero como «qué» (se escribe tal cual). `strict`: sin eso, null.
 */
function targetsFields(text: string, lang: PhraseLang, strict = false): Obj | null {
	const s = text.trim().replace(/^\p{Lu}/u, (c) => c.toLowerCase());
	const m = lang.who.exec(s);
	const g = m?.groups;
	if (!g) return strict ? null : { what: s };
	const out: Obj = {};
	if (g.upTo) {
		out.count = lang.count[g.upTo.toLowerCase()];
		out.up_to = true;
	} else out.count = lang.count[g.word.toLowerCase()];
	out.what = lang.what[g.what.toLowerCase()];
	let rest = g.rest.trim();
	for (const [re, area] of lang.areas) {
		const a = re.exec(rest);
		if (!a) continue;
		out.area = area(a);
		rest = rest.slice(a[0].length).trim();
		break;
	}
	if (rest) out.text = rest;
	return out;
}

/** El daño de «Si falla» (o solo su texto): «27 (6d8) Psychic damage, and the target…». */
function failFields(raw: string, lang: PhraseLang): Obj {
	const dmg = readDamageRaw(raw, lang);
	if (!dmg) return { damage: [], text: convertText(raw.trim()) };
	const tail = raw.slice(dmg.end).trim().replace(/^\.\s*/, "");
	return { damage: damageFields(dmg.options), ...(tail ? { text: convertText(tail) } : {}) };
}

/** Una salvación de 2024 desde su etiqueta; `rest`, lo que queda detrás (otras etiquetas, como «Failure or Success»). */
function save2024(s: string, lang: PhraseLang): { save: Obj; rest: string } | null {
	const g = lang.save.exec(s)?.groups;
	const ability = g ? lang.ability(g.ability) : undefined;
	if (!g || !ability) return null;
	if (g.targets !== undefined && sentenceEnd(g.targets) < g.targets.length) return null; // a quién, en una sola frase
	const save: Obj = { ability, dc: Number(g.dc) };
	if (g.targets) save.targets = targetsFields(convertText(g.targets), lang);
	const failEnd = g.rest.search(lang.mark);
	save.fail = failFields(failEnd < 0 ? g.rest : g.rest.slice(0, failEnd), lang);
	let rest = failEnd < 0 ? "" : g.rest.slice(failEnd);
	const success = lang.success.exec(rest);
	if (success) {
		const text = success[1].trim();
		if (lang.half.test(text)) save.success = "half";
		else {
			save.success = "text";
			save.success_text = convertText(text);
		}
		rest = rest.slice(success[0].length);
	}
	return { save, rest: rest.trim() };
}

/** Una salvación de 2014 con la frase habitual (ver arriba); las frases de antes, su texto de antes. */
function save2014(s: string, lang: PhraseLang): { save: Obj; rest: string } | null {
	for (const form of lang.save2014) {
		const m = form.re.exec(s);
		const ability = m?.groups ? lang.ability(m.groups.ability) : undefined;
		if (!m?.groups || !ability) continue;
		// A quién: desde el principio de su frase («Each creature in that area»); lo de antes, el texto de antes.
		const dot = s.lastIndexOf(". ", m.index);
		const start = dot < 0 ? 0 : dot + 2;
		const targets = targetsFields(convertText(s.slice(start, m.index)), lang, true);
		if (!targets) return null;
		const after = s.slice(m.index + m[0].length);
		const dmg = readDamageRaw(after, lang);
		if (!dmg) return null;
		const tail = after.slice(dmg.end);
		if (!tail.startsWith(form.end)) return null;
		const save: Obj = { ability, dc: Number(m.groups.dc), targets, fail: { damage: damageFields(dmg.options) } };
		if (form.half) save.success = "half";
		const before = s.slice(0, start).trim();
		if (before) save.before = convertText(before);
		return { save, rest: tail.slice(form.end.length).trim() };
	}
	return null;
}

/** Un ataque (2024 o 2014) al principio de un texto; `rest`, lo que queda detrás de su frase (sin convertir). */
function attackFields(s: string, stats: Stats, lang: PhraseLang): { attack: Obj; rest: string } | null {
	const g = lang.attack.exec(s)?.groups;
	const type = g ? lang.kind(g.label) : undefined;
	if (!g || !type) return null;
	const where = lang.distance(g.head.trim(), type.kind);
	if (!where) return null;
	const dmg = readDamageRaw(g.hit, lang);
	if (!dmg) return null;
	// Tras la última parte, hasta el final de la frase: lo que sigue con una coma («, and the target…»), a «Y además» (paso
	// 11c.3h2); lo demás («if…»), el texto de esa parte. El resto, detrás.
	let tail = g.hit.slice(dmg.end);
	let and = "";
	if (!tail.startsWith(".")) {
		const stop = sentenceEnd(tail);
		const text = tail.slice(0, stop).trim();
		const parts = dmg.options[dmg.options.length - 1];
		if (text.startsWith(",")) and = text;
		else if (text) parts[parts.length - 1].text = text;
		tail = tail.slice(stop);
	}
	let rest = tail.replace(/^\.\s*/, "");

	const bonus = Number(g.bonus);
	const firstPlus = /d/.test(dmg.options[0][0].dice) ? dmg.options[0][0].plus : undefined;
	const who = attackAbility(bonus, firstPlus, type.kind, stats);
	const attack: Obj = { kind: type.kind };
	if (type.spell) attack.spell = true;
	if (who.ability) attack.ability = who.ability;
	if (who.magic) attack.adjust = who.magic;
	if (who.manual) attack.to_hit = bonus;
	if (g.altValue !== undefined) attack.to_hit_alt = { value: Number(g.altValue), text: convertText(g.altText.trim()) };
	attack.range = where.range;
	if (where.targets) attack.targets = targetsFields(convertText(where.targets), lang);
	const abilityModValue = who.ability ? abilityMod(stats.scores[who.ability] as number) : undefined;
	attack.damage = damageFields(dmg.options, abilityModValue, who.magic ?? 0);
	if (and) attack.and = convertText(and);
	const before = g.before.trim();
	if (before) attack.before = convertText(before);
	// Una salvación de 2024 tras el impacto («If the target is a creature, it must make the following saving throw.
	// {@actSave con} {@dc 21}. {@actSaveFail} …»): lo de antes, su texto de antes.
	const at = rest.indexOf(lang.saveStart);
	if (at >= 0) {
		const sv = save2024(rest.slice(at), lang);
		if (sv) {
			const pre = rest.slice(0, at).trim();
			attack.save = { ...sv.save, ...(pre ? { before: convertText(pre) } : {}) };
			rest = sv.rest;
		}
	}
	return { attack, rest };
}

/** El ataque o la salvación del primer texto de una entrada, si tiene la frase habitual; `rest`, el texto que queda. */
function structuredFields(s: string, stats: Stats): { attack?: Obj; save?: Obj; rest: string } | null {
	for (const lang of PHRASES) {
		if (lang.isAttack.test(s)) {
			const atk = attackFields(s, stats, lang);
			if (atk) return atk;
			continue;
		}
		const at = s.indexOf(lang.saveStart);
		if (at >= 0) {
			const sv = save2024(s.slice(at), lang);
			if (!sv) continue;
			const before = s.slice(0, at).trim();
			return { save: { ...sv.save, ...(before ? { before: convertText(before) } : {}) }, rest: sv.rest };
		}
		const sv = save2014(s, lang);
		if (sv) return sv;
	}
	return null;
}

// ================================================================ conjuros

interface PerDay {
	uses?: number;
	uses_per?: "will";
	each?: boolean;
	spells: string[];
}
interface Block {
	name: string;
	uses?: number;
	uses_per?: "short" | "long";
	recharge?: number | "short" | "long" | "short_or_long";
	ability?: string;
	dc?: number;
	attack?: number;
	text?: string;
	/** Mientras se arma: la lista «A voluntad», que al final pasa a ser la primera de `per_day` (paso 7a). */
	at_will?: string[];
	per_day?: PerDay[];
	levels?: { level: number; slots?: number; spells: string[] }[];
	footer?: string;
}

/** Nombre de conjuro de una lista: la marca, sin la fuente («{@spell Fireball|XPHB}» → «{@spell Fireball}»). */
const spellItem = (s: unknown) => convertText(str(s)).replace(/\\\*/g, "*");

function perDayFrom(daily: unknown): PerDay[] {
	if (!isObj(daily)) return [];
	return Object.entries(daily)
		.map(([k, list]) => ({ uses: Number.parseInt(k, 10) || 1, each: k.endsWith("e"), spells: arr(list).map(spellItem) }))
		.sort((a, b) => b.uses - a.uses);
}

function spellCount(b: Obj): number {
	let n = arr(b.will).length;
	for (const key of ["daily", "recharge", "legendary", "restLong", "rest", "weekly"]) if (isObj(b[key])) for (const l of Object.values(b[key])) n += arr(l).length;
	if (isObj(b.spells)) for (const l of Object.values(b.spells)) n += isObj(l) ? arr(l.spells).length : 0;
	return n;
}

/**
 * La CD y el ataque de un bloque (1.6, paso 7a): los de su texto («{@dc 14}», «{@hit 6}»), solo si no son los que se
 * calculan (8 + BC + modificador; BC + modificador), que el statblock ya muestra solos.
 */
function blockStats(block: Block, b: Obj, stats: Stats): void {
	const text = JSON.stringify(b.headerEntries ?? "");
	const dc = /\{@dc (\d+)/.exec(text);
	const hit = /\{@hit ([+-]?\d+)/.exec(text);
	const score = block.ability ? stats.scores[block.ability] : undefined;
	const mod = score !== undefined && stats.pb !== undefined ? abilityMod(score) + stats.pb : undefined;
	if (dc && (mod === undefined || Number(dc[1]) !== 8 + mod)) block.dc = Number(dc[1]);
	if (hit && (mod === undefined || Number(hit[1]) !== mod)) block.attack = Number(hit[1]);
}

/** Al terminar (paso 7a): la lista «A voluntad» pasa a ser la primera de `per_day`, con `uses_per: will`. */
function finishBlock(block: Block): Block {
	const { at_will, ...rest } = block;
	if (!at_will?.length) return rest;
	return { ...rest, per_day: [{ uses_per: "will", spells: at_will }, ...(rest.per_day ?? [])] };
}

/** Bloque completo (principal o de varios conjuros): texto, listas y texto final. */
function fullBlock(b: Obj, is2024: boolean, stats: Stats): Block {
	// Los usos del nombre («Protective Magic (3/Day)») ya los dan sus listas: fuera del nombre. Una recarga
	// (no hay campo de recarga en los bloques) se queda escrita en él.
	const parsed = parseEntryName(str(b.name));
	const recharge = typeof parsed.recharge === "number" ? ` (Recharge ${parsed.recharge === 6 ? "6" : `${parsed.recharge}–6`})` : "";
	const block: Block = { name: `${parsed.name || "Spellcasting"}${recharge}` };
	if (b.ability) block.ability = str(b.ability).toLowerCase();
	blockStats(block, b, stats);
	// En 2014, `hidden` dice que una lista ya está escrita en el texto (los mefitas): no se repite. En 2024
	// (bloques extra) las listas se conservan, por sus casillas.
	const hidden = new Set(is2024 ? [] : arr(b.hidden).map(str));
	const text = entriesToMarkdown(b.headerEntries);
	if (text) block.text = text;
	if (!hidden.has("will") && arr(b.will).length) block.at_will = arr(b.will).map(spellItem);
	const perDay = perDayFrom(b.daily);
	if (perDay.length) block.per_day = perDay;
	if (isObj(b.spells))
		block.levels = Object.entries(b.spells)
			.map(([lvl, l]) => ({ level: Number(lvl), ...(isObj(l) && typeof l.slots === "number" ? { slots: l.slots } : {}), spells: isObj(l) ? arr(l.spells).map(spellItem) : [] }))
			.sort((a, c) => a.level - c.level);
	// Listas que no son al día (recarga, legendaria, por descanso): al texto final, en Markdown.
	const extra: string[] = [];
	for (const [key, label] of [
		["recharge", "Recharge"],
		["legendary", "Legendary"],
		["restLong", "Long Rest"],
		["rest", "Rest"],
		["weekly", "Week"],
	] as const)
		if (isObj(b[key]))
			for (const [k, list] of Object.entries(b[key]))
				extra.push(key === "recharge" ? `**(Recharge ${k}–6):** ${spellNames(list)}` : `**${Number.parseInt(k, 10) || 1}/${label}:** ${spellNames(list)}`);
	const footer = [entriesToMarkdown(b.footerEntries), ...extra].filter(Boolean).join("\n\n");
	if (footer) block.footer = footer;
	return block;
}

/** Bloque extra de 2024 con varios conjuros y usos compartidos: nombre, texto, usos o recarga, sin listas. */
function pooledBlock(b: Obj, stats: Stats): Block {
	const parsed = parseEntryName(str(b.name));
	const block: Block = { name: parsed.name || "Spellcasting" };
	const daily = isObj(b.daily) ? Object.keys(b.daily) : [];
	if (parsed.uses !== undefined) block.uses = parsed.uses;
	else if (daily.length) block.uses = Number.parseInt(daily[0], 10) || 1;
	if (isObj(b.restLong)) {
		block.uses = Number.parseInt(Object.keys(b.restLong)[0], 10) || 1;
		block.uses_per = "long";
	}
	if (parsed.recharge !== undefined) block.recharge = parsed.recharge;
	else if (isObj(b.recharge)) block.recharge = Number(Object.keys(b.recharge)[0]) || 6;
	if (b.ability) block.ability = str(b.ability).toLowerCase();
	blockStats(block, b, stats);
	const text = entriesToMarkdown(b.headerEntries);
	if (text) block.text = text;
	return block;
}

const DISPLAY_SECTION: Record<string, string> = { action: "actions", bonus: "bonus_actions", reaction: "reactions", legendary: "legendary_actions" };

/**
 * Bloques de conjuros (decisiones del 2026-11-24): el principal (el primero visible con más de un conjuro,
 * o el primero visible); los de un solo conjuro con usos al día o a voluntad, juntados con él; los de uso
 * legendario, con recarga, por descanso o de criaturas sin principal, a una entrada de su sección; los de
 * varios conjuros, bloque propio.
 */
function spellcasting(m: Obj, sections: Record<string, Entry[]>, is2024: boolean, stats: Stats): Block[] {
	const raw = arr(m.spellcasting).filter(isObj);
	if (!raw.length) return [];
	// En 2024, un bloque con `hidden` es uno extra (el libro lo muestra como una entrada de otra sección). En
	// 2014, `hidden` solo dice que una lista ya está escrita en el texto (los mefitas): todos son bloques.
	const extra = (b: Obj) => is2024 && arr(b.hidden).length > 0;
	const main = raw.find((b) => !extra(b) && spellCount(b) > 1) ?? raw.find((b) => !extra(b)) ?? null;
	const blocks: Block[] = [];
	const mainBlock = main ? fullBlock(main, is2024, stats) : null;
	if (mainBlock) blocks.push(mainBlock);
	for (const b of raw) {
		if (b === main) continue;
		const single = spellCount(b) === 1;
		const daily = isObj(b.daily) ? Object.entries(b.daily) : [];
		const onlyDailyOrWill = !b.recharge && !b.legendary && !b.restLong && !b.rest && !b.weekly && (daily.length > 0 || arr(b.will).length > 0);
		if (single && mainBlock && onlyDailyOrWill) {
			// A la lista del bloque principal con sus mismos usos al día (o a voluntad), o a una línea nueva.
			if (arr(b.will).length) {
				mainBlock.at_will = [...(mainBlock.at_will ?? []), ...arr(b.will).map(spellItem)];
				continue;
			}
			const [key, list] = daily[0];
			const uses = Number.parseInt(key, 10) || 1;
			const spells = arr(list).map(spellItem);
			const target = mainBlock.per_day?.find((p) => p.uses === uses && (p.each || p.spells.length === 1));
			if (target) {
				target.each = true;
				target.spells.push(...spells);
			} else mainBlock.per_day = [...(mainBlock.per_day ?? []), { uses, each: true, spells }].sort((a, c) => (c.uses ?? 0) - (a.uses ?? 0));
			continue;
		}
		if (single || !mainBlock) {
			// Una entrada normal en la sección de su displayAs, con su texto, usos y recarga.
			const section = DISPLAY_SECTION[str(b.displayAs)] ?? "actions";
			const entry: Entry = { ...parseEntryName(str(b.name)), text: entriesToMarkdown(b.headerEntries) };
			if (daily.length && entry.uses === undefined) entry.uses = Number.parseInt(daily[0][0], 10) || 1;
			if (isObj(b.recharge) && entry.recharge === undefined) entry.recharge = Number(Object.keys(b.recharge)[0]) || 6;
			if (isObj(b.restLong) && entry.uses === undefined) {
				entry.uses = Number.parseInt(Object.keys(b.restLong)[0], 10) || 1;
				entry.uses_per = "long";
			}
			if (!single) {
				// Sin bloque principal pero con varios conjuros: las listas, al texto de la entrada.
				const lists: string[] = [];
				if (arr(b.will).length) lists.push(`**At Will:** ${spellNames(b.will)}`);
				for (const [k, l] of daily) lists.push(`**${Number.parseInt(k, 10) || 1}/Day${k.endsWith("e") ? " Each" : ""}:** ${spellNames(l)}`);
				if (lists.length) entry.text = [entry.text, ...lists].filter(Boolean).join("\n\n");
			}
			(sections[section] ??= []).push(entry);
			continue;
		}
		// Varios conjuros con usos compartidos («casts one of the following»): bloque propio, con sus usos o su
		// recarga en el bloque (casillas tras el nombre) y sin repetir los conjuros, que ya nombra su texto (en los
		// 25 de los bestiarios de 2024, comprobado). La CD y el ataque, como siempre: solos en el primer
		// bloque con su característica (paso 7a; hasta entonces, `hide_dc`, pedido del desarrollador el 2026-11-24).
		blocks.push(is2024 ? pooledBlock(b, stats) : fullBlock(b, is2024, stats));
	}
	return blocks.map(finishBlock);
}

// ================================================================ grupos legendarios

export interface LegendaryGroup {
	name: string;
	source: string;
	lairActions?: unknown[];
	regionalEffects?: unknown[];
}

/** Índice de grupos legendarios por «nombre|libro», con las copias (`_copy` + `appendArr`) resueltas. */
export function legendaryGroupIndex(groups: unknown[]): Map<string, LegendaryGroup> {
	const raw = new Map<string, Obj>();
	for (const g of groups.filter(isObj)) raw.set(`${str(g.name)}|${str(g.source)}`.toLowerCase(), g);
	const resolve = (g: Obj, depth = 0): LegendaryGroup => {
		let base: Obj = {};
		if (isObj(g._copy) && depth < 5) {
			const parent = raw.get(`${str(g._copy.name)}|${str(g._copy.source)}`.toLowerCase());
			if (parent) base = { ...resolve(parent, depth + 1) };
			if (isObj(g._copy._mod))
				for (const [key, mods] of Object.entries(g._copy._mod))
					for (const mod of arr(mods).filter(isObj))
						if (str(mod.mode) === "appendArr") base[key] = [...arr(base[key]), ...arr(mod.items)];
		}
		return {
			name: str(g.name),
			source: str(g.source),
			lairActions: arr(g.lairActions ?? base.lairActions),
			regionalEffects: arr(g.regionalEffects ?? base.regionalEffects),
		};
	};
	const out = new Map<string, LegendaryGroup>();
	for (const [k, g] of raw) out.set(k, resolve(g));
	return out;
}

/**
 * Acciones de guarida: el texto antes de la lista es la introducción; cada punto, una entrada (sin nombre
 * en 2014). Un texto después de la lista, una entrada sin nombre más.
 */
function lairActions(list: unknown[], stats: Stats): { header: string; entries: Entry[] } {
	const header: string[] = [];
	const entries: Entry[] = [];
	for (const e of list) {
		if (typeof e === "string") {
			if (entries.length) entries.push({ name: "", text: convertText(e) });
			else header.push(convertText(e));
		} else if (isObj(e) && str(e.type) === "list")
			for (const it of arr(e.items)) {
				if (typeof it === "string") entries.push({ name: "", text: convertText(it) });
				else if (isObj(it)) entries.push({ name: plainText(str(it.name)), ...entryBody(it.entry ?? it.entries, stats) });
			}
		else if (isObj(e)) entries.push({ name: plainText(str(e.name)), ...entryBody(e.entries, stats) });
	}
	return { header: header.join("\n\n"), entries };
}

// ================================================================ criatura completa

export interface ImportedCreature {
	name: string;
	source: string;
	/** Propiedades de la nota (las de statblock). */
	data: Obj;
	/** Texto del cuerpo, debajo del bloque del statblock (variantes de 2014, efectos regionales). */
	body: string;
}

export interface ImportContext {
	groups: Map<string, LegendaryGroup>;
	/** Encabezados del cuerpo, en el idioma del contenido. */
	headings: { regionalEffects: string };
}

/** ¿Es una criatura importable? (tiene nombre). */
export function isMonster(v: unknown): v is Obj {
	return isObj(v) && typeof v.name === "string" && v.name.trim() !== "";
}

/** Convierte una criatura de 5etools. */
export function convertMonster(m: Obj, ctx: ImportContext): ImportedCreature {
	const source = str(m.source);
	const is2024 = isSource2024(source, m);
	const data: Obj = { statblock: is2024 ? "dnd5e-2024" : "dnd5e-2014", name: str(m.name).trim() };
	if (m.isNamedCreature) data.named = true;
	if (typeof m.shortName === "string") data.short_name = m.shortName;

	data.size = arr(m.size).map((s) => SIZE[str(s)]).filter(Boolean);
	const t = typeFields(m.type);
	data.type = t.type;
	if (t.subtype.length) data.subtype = t.subtype;
	if (t.swarm) data.swarm_creature_size = [t.swarm];
	const alignment = alignmentPhrase(m.alignment);
	if (alignment) data.alignment = alignment;

	Object.assign(data, acFields(m.ac), hpFields(m.hp));
	if (isObj(m.initiative)) {
		const p = Number(m.initiative.proficiency);
		if (p === 1) data.initiative_proficiency = "proficient";
		else if (p === 2) data.initiative_proficiency = "expertise";
	}
	const sp = speedFields(m.speed);
	if (Object.keys(sp.speed).length) data.speed = sp.speed;
	if (sp.hover) data.hover = true;
	Object.assign(data, crFields(m.cr, m.pbNote));

	for (const a of ABILITIES) if (typeof m[a] === "number") data[a] = m[a];
	const pb = typeof data.cr === "string" ? pbForCr(data.cr) : undefined;
	Object.assign(data, savesAndSkills(m, pb));

	const isDamage = (s: string) => DAMAGE.has(s);
	const vul = defenseList(m.vulnerable, "vulnerable", isDamage);
	const res = defenseList(m.resist, "resist", isDamage);
	const imm = defenseList(m.immune, "immune", isDamage);
	const cond = defenseList(m.conditionImmune, "conditionImmune", () => true);
	if (vul.length) data.vulnerabilities = vul;
	if (res.length) data.resistances = res;
	if (imm.length) data.immunities = imm;
	if (cond.length) data.condition_immunities = cond;
	const gear = gearList(m.gear);
	if (gear.length) data.gear = gear;
	Object.assign(data, sensesFields(m.senses));
	// Percepción pasiva: solo si no coincide con 10 + Percepción (o 10 + Sabiduría).
	if (typeof m.passive === "number" && typeof m.wis === "number") {
		const prof = (data.skill_proficiencies as Obj | undefined)?.perception;
		const manual = (data.skills as Obj | undefined)?.perception;
		const perception = typeof manual === "number" ? manual : abilityMod(m.wis) + (prof === "expertise" ? 2 : prof === "proficient" ? 1 : 0) * (pb ?? 0);
		if (m.passive !== 10 + perception) data.passive_perception = m.passive;
	} else if (m.passive !== undefined) data.passive_perception = typeof m.passive === "number" ? m.passive : plainText(str(m.passive));
	const langs = languages(m.languages);
	if (langs.length) data.languages = langs;

	const stats: Stats = { scores: Object.fromEntries(ABILITIES.filter((a) => typeof m[a] === "number").map((a) => [a, m[a] as number])), pb };
	const sections: Record<string, Entry[]> = {
		traits: entryList(m.trait, stats),
		actions: entryList(m.action, stats),
		bonus_actions: entryList(m.bonus, stats),
		reactions: entryList(m.reaction, stats),
		legendary_actions: entryList(m.legendary, stats),
	};
	const blocks = spellcasting(m, sections, is2024, stats);
	if (blocks.length) data.spellcasting = blocks;
	if (typeof m.legendaryActions === "number" && m.legendaryActions !== 3) data.legendary_uses = m.legendaryActions;
	if (typeof m.legendaryActionsLair === "number") data.legendary_uses_lair = m.legendaryActionsLair;
	if (Array.isArray(m.legendaryHeader)) data.legendary_header = entriesToMarkdown(m.legendaryHeader);

	// Grupo legendario: acciones de guarida a su sección; efectos regionales, al cuerpo.
	const body: string[] = [];
	if (isObj(m.variant) || Array.isArray(m.variant)) for (const v of arr(m.variant).filter(isObj)) body.push(`## ${plainText(str(v.name))}\n\n${entriesToMarkdown(v.entries)}`.trim());
	if (isObj(m.legendaryGroup)) {
		const g = ctx.groups.get(`${str(m.legendaryGroup.name)}|${str(m.legendaryGroup.source)}`.toLowerCase());
		if (g?.lairActions?.length) {
			const lair = lairActions(g.lairActions, stats);
			if (lair.header) data.lair_actions_header = lair.header;
			if (lair.entries.length) sections.lair_actions = lair.entries;
		}
		if (g?.regionalEffects?.length) body.push(`## ${ctx.headings.regionalEffects}\n\n${entriesToMarkdown(g.regionalEffects)}`);
	}

	// Las entradas (1.6, paso 6): una sola lista, cada una con su tipo, sección a sección.
	const entries = Object.entries(sections).flatMap(([kind, list]) => list.map((e) => ({ kind, ...e })));
	if (entries.length) data.entries = entries;
	// Los usos en la guarida solo cuentan con «Guarida» (1.10, paso 11c.3a).
	if (data.legendary_uses_lair !== undefined || [...entries, ...blocks].some((x) => (x as Obj).uses_lair !== undefined)) data.lair = true;

	nameTags(data, Boolean(m.isNamedCreature));

	const env = arr(m.environment).map((e) => str(e).toLowerCase()).filter(Boolean);
	if (env.length) data.habitat = env;
	const treasure = arr(m.treasure).map((e) => str(e).toLowerCase()).filter(Boolean);
	if (treasure.length) data.treasure = treasure;
	if (source) data.source = source;
	if (typeof m.page === "number") data.page = m.page;

	// La recuperación, en el formato de la 1.10 (paso 7b): lo de arriba la escribe con el de antes (`uses_per`, `recharge`),
	// y con usos y sin nada, al día (como se importaba).
	migrateRecovery(data, true);
	// Las introducciones de las legendarias y de guarida, como entradas de tipo «Introducción» (1.10, paso 11c.3h): con
	// acciones legendarias, sus usos (3 si el libro no dice otros). Después de la recuperación: sin ella, «Por ronda».
	convertLegendary(data, true, true);
	return { name: str(m.name).trim(), source, data, body: body.join("\n\n") };
}

/**
 * El nombre en los textos (opción a del desarrollador, 2026-11-26; `nameTags.ts`): busca cómo llaman los
 * textos a la criatura («the dragon», «el liche»), lo guarda como `short_name` (con su artículo) y lo cambia
 * por `{@name}`/`{@Name}` en los textos del statblock: entradas, bloques de conjuros (texto y texto
 * final) e introducciones de las acciones legendarias y de guarida. El cuerpo de la nota (variantes,
 * efectos regionales) no se toca: lo dibuja Obsidian, que no conoce la marca.
 */
function nameTags(data: Obj, named: boolean): void {
	const entryLists = Array.isArray(data.entries) ? [data.entries as Entry[]] : [];
	const blocks = Array.isArray(data.spellcasting) ? (data.spellcasting as Block[]) : [];
	// Los textos de los ataques y salvaciones con campos (texto antes, condición de los objetivos, texto de cada parte…).
	const fieldRefs: { o: Obj; k: string }[] = [];
	for (const e of entryLists.flat()) fieldTexts([e.attack, e.save], fieldRefs);
	const texts = [
		...entryLists.flat().map((e) => e.text),
		...fieldRefs.map((r) => r.o[r.k] as string),
		...blocks.flatMap((b) => [b.text ?? "", b.footer ?? ""]),
		str(data.legendary_header),
		str(data.lair_actions_header),
	];
	const found = findNameRef(texts, str(data.name), named);
	if (!found) return;
	const tag = (t: string) => insertNameTags(t, found);
	for (const list of entryLists) for (const e of list) e.text = tag(e.text);
	for (const r of fieldRefs) r.o[r.k] = tag(r.o[r.k] as string);
	for (const b of blocks) {
		if (b.text) b.text = tag(b.text);
		if (b.footer) b.footer = tag(b.footer);
	}
	for (const k of ["legendary_header", "lair_actions_header"]) if (typeof data[k] === "string") data[k] = tag(data[k]);
	data.short_name = found.ref;
}

/** Los textos libres de un ataque o una salvación con campos (no los ids: tipo de daño, forma del área…). */
const FIELD_TEXT_KEYS = new Set(["before", "text", "what", "success_text"]);
function fieldTexts(v: unknown, out: { o: Obj; k: string }[]): void {
	if (Array.isArray(v)) for (const x of v) fieldTexts(x, out);
	else if (isObj(v))
		for (const [k, x] of Object.entries(v)) {
			if (typeof x === "string" && FIELD_TEXT_KEYS.has(k)) out.push({ o: v, k });
			else fieldTexts(x, out);
		}
}

/** ¿Tiene la criatura un grupo legendario que no está en los archivos cargados? */
export function missingGroup(m: Obj, groups: Map<string, LegendaryGroup>): boolean {
	return isObj(m.legendaryGroup) && !groups.has(`${str(m.legendaryGroup.name)}|${str(m.legendaryGroup.source)}`.toLowerCase());
}

/** VD de la criatura (para mostrarlo en la lista del diálogo). */
export function crLabel(m: Obj): string {
	return typeof m.cr === "string" ? m.cr : isObj(m.cr) ? str(m.cr.cr) : "";
}
