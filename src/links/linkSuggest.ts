import { codeRanges, LinkKind, linkTagRe, normalizeName, parseLinkTag } from "./linkTags";

/**
 * Completar y sugerir las marcas de enlace al escribir (1.9, paso 4). Sin DOM (se prueba en los tests); la parte del
 * editor está en `linkEditorSuggest.ts`.
 *
 * - Con el ajuste «Completar las marcas al escribir «{»», «{» deja `{@}` con el cursor tras la «@».
 * - Siempre que el texto antes del cursor sea una marca a medias (`{@…`, también dentro de una ya escrita), sugerencias:
 *   primero los tipos; con el tipo escrito, los nombres. Al elegir un nombre, la marca queda completa y el cursor tras la «}».
 */

/** Los tipos que se escriben, en el orden de «Enlazar como» (decidido por el desarrollador). */
export const TAG_KINDS: LinkKind[] = ["spell", "creature", "condition", "weapon", "armor"];

/** Dónde está el cursor dentro de una marca a medias de la línea. */
export interface TagContext {
	/** Posición de «{@» en la línea. */
	start: number;
	/** Escribiendo el tipo (`{@sp`) o el nombre (`{@spell Fi`). */
	stage: "kind" | "name";
	kind?: LinkKind;
	/** Lo escrito del tipo o del nombre, hasta el cursor. */
	query: string;
	/** Dónde empieza lo escrito (posición en la línea). */
	queryStart: number;
}

/** La marca a medias que acaba en el cursor (`ch`), o null si no hay (o si el cursor está en el texto o el libro). */
export function tagContext(line: string, ch: number): TagContext | null {
	const before = line.slice(0, ch);
	const start = before.lastIndexOf("{@");
	if (start < 0) return null;
	const inner = before.slice(start + 2);
	if (/[{}]/.test(inner)) return null;
	if (/^\S*$/.test(inner)) return { start, stage: "kind", query: inner, queryStart: start + 2 };
	const m = /^(condition|creature|spell|weapon|armor)(\s+)([^|]*)$/i.exec(inner);
	if (!m) return null;
	return { start, stage: "name", kind: m[1].toLowerCase() as LinkKind, query: m[3], queryStart: start + 2 + m[1].length + m[2].length };
}

/** Un cambio de la línea: sustituir `from`–`to` por `text` y dejar el cursor en `cursor` (posiciones en la línea). */
export interface LineEdit {
	from: number;
	to: number;
	text: string;
	cursor: number;
}

/** Elegido un tipo: lo escrito del tipo (también lo que sigue al cursor) pasa a ser el tipo y un espacio. */
export function applyKind(line: string, ch: number, ctx: TagContext, kind: LinkKind): LineEdit {
	let to = ch + (/^[^\s{}|]*/.exec(line.slice(ch))?.[0].length ?? 0);
	to += /^[ \t]*/.exec(line.slice(to))?.[0].length ?? 0;
	const text = `${kind} `;
	return { from: ctx.queryStart, to, text, cursor: ctx.queryStart + text.length };
}

/**
 * Elegido un nombre: el nombre de la marca (lo escrito y lo que sigue al cursor hasta «|» o «}») pasa a ser `name`, con el
 * texto propio que ya tuviera la marca y el libro elegido (`source`, con dos notas iguales); la marca se cierra con «}» si
 * no lo estaba y el cursor queda detrás.
 */
export function applyName(line: string, ch: number, ctx: TagContext, name: string, source?: string): LineEdit {
	const after = line.slice(ch);
	const close = /^[^{}]*\}/.exec(after);
	const tail = close ? close[0].slice(0, -1) : (/^[^\s{}|]*/.exec(after)?.[0] ?? "");
	const bar = tail.indexOf("|");
	const display = bar >= 0 ? (tail.slice(bar + 1).split("|")[0] ?? "") : "";
	const body = name + (display || source ? `|${display}` : "") + (source ? `|${source}` : "");
	return { from: ctx.queryStart, to: ch + tail.length + (close ? 1 : 0), text: `${body}}`, cursor: ctx.queryStart + body.length + 1 };
}

/** Rangos de fórmulas: `$$…$$` (también en varias líneas) y `$…$` en una línea, fuera del código. */
export function mathRanges(text: string): [number, number][] {
	const code = codeRanges(text);
	const inCode = (i: number) => code.some(([a, b]) => i >= a && i < b);
	const ranges: [number, number][] = [];
	for (const m of text.matchAll(/\$\$[^]*?\$\$|\$(?![\s$])[^$\n]*?(?<!\s)\$/g)) {
		const i = m.index ?? 0;
		if (!inCode(i)) ranges.push([i, i + m[0].length]);
	}
	return ranges;
}

/** ¿Está esa posición del texto en código, en las propiedades o en una fórmula? Ahí no se completa ni se sugiere. */
export function insideCodeOrMath(text: string, offset: number): boolean {
	// Dentro de un rango (no en su borde de fuera): el cursor tras el último «`» o «$» ya está fuera.
	const inside = ([a, b]: [number, number]) => offset > a && offset < b;
	return codeRanges(text).some(inside) || mathRanges(text).some(inside) || unclosedMath(text, offset);
}

/** Una fórmula abierta y aún sin cerrar antes del cursor en su línea (`$x + ` o `$$` en una línea sola). */
function unclosedMath(text: string, offset: number): boolean {
	const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
	const before = text.slice(lineStart, offset).replace(/\$\$[^]*?\$\$|\$(?![\s$])[^$\n]*?(?<!\s)\$/g, "");
	return /\$(?![\s$])[^$]*$/.test(before);
}

/** Una sugerencia de nombre. */
export interface NameEntry {
	/** Lo que se ve. */
	label: string;
	/** Detrás, más pequeño (el nombre en inglés, el nivel, el libro…). */
	detail: string;
	/** Lo que se escribe en la marca. */
	write: string;
	/** El libro que se escribe en la marca (dos notas con el mismo nombre). */
	source?: string;
	/** Nombres con los que se encuentra (en los dos idiomas). */
	search: string[];
	/** Escrito en alguna marca, pero sin nota (se ve como un enlace roto). */
	broken?: boolean;
}

/** Las sugerencias que contienen lo escrito (sin mayúsculas ni acentos): primero las que empiezan por ello; luego, por nombre. */
export function filterEntries<E extends { label: string; search: string[] }>(entries: E[], query: string): E[] {
	const q = normalizeName(query);
	const score = (e: E) => {
		const names = [e.label, ...e.search].map(normalizeName);
		if (!q) return 1;
		if (names.some((n) => n.startsWith(q))) return 0;
		return names.some((n) => n.includes(q)) ? 1 : -1;
	};
	return entries
		.map((e) => ({ e, s: score(e) }))
		.filter((x) => x.s >= 0)
		.sort((a, b) => a.s - b.s || a.e.label.localeCompare(b.e.label))
		.map((x) => x.e);
}

/** Una nota de criatura o de conjuro para sugerirla. */
export interface NoteForSuggest {
	/** El nombre de la nota sin prefijo ni sufijo. */
	noteName: string;
	/** Su propiedad `name` (para encontrarla también por él). */
	name: string;
	/** Su libro. */
	source: string;
	/** Lo que va detrás del nombre (el nivel de un conjuro). */
	detail?: string;
}

/**
 * Las sugerencias de criaturas o de conjuros: se escribe el nombre de la nota (sin prefijo ni sufijo); con dos notas del
 * mismo nombre, también su libro (`{@spell Escudo||PHB}`), que se ve detrás.
 */
export function noteEntries(notes: NoteForSuggest[]): NameEntry[] {
	const count = new Map<string, number>();
	for (const n of notes) count.set(normalizeName(n.noteName), (count.get(normalizeName(n.noteName)) ?? 0) + 1);
	return notes
		.filter((n) => n.noteName)
		.map((n) => {
			const repeated = (count.get(normalizeName(n.noteName)) ?? 0) > 1 && !!n.source;
			return {
				label: n.noteName,
				detail: [n.detail ?? "", repeated ? n.source : ""].filter(Boolean).join(" · "),
				write: n.noteName,
				...(repeated ? { source: n.source } : {}),
				search: n.name && n.name !== n.noteName ? [n.name] : [],
			};
		});
}

/**
 * Nombres ya escritos sin nota (1.9, paso 4; pedido del desarrollador: «si estoy escribiendo una nota y no quiero detenerme a
 * crear hechizos»): las marcas de criaturas, conjuros y condiciones de la bóveda (`TagIndex`) que no llevan a nada se sugieren detrás de
 * las que tienen nota, como enlaces rotos. Las variantes de un nombre («FIre Ball», «Fire Ball») cuentan como una; se sugiere
 * la más usada.
 */

/** Una marca escrita (sin el texto propio). */
export interface TagUse {
	kind: LinkKind;
	name: string;
	source?: string;
}

/** Los tipos cuyas marcas sin nota se sugieren (las condiciones, pedidas también por el desarrollador). */
export const INDEXED_KINDS: LinkKind[] = ["creature", "spell", "condition"];

/**
 * Las marcas de esos tipos en un texto, fuera del código; sin la que ocupa `skip` (la que se está escribiendo). Las de las
 * propiedades cuentan (paso 5): ahí guardan sus textos los statblocks y los conjuros.
 */
export function tagUses(text: string, skip?: [number, number]): TagUse[] {
	return tagOccurrences(text, skip).map(({ kind, name, source }) => ({ kind, name, ...(source ? { source } : {}) }));
}

/** Una marca escrita, con dónde está en el texto (para Broken Link Repair, 1.9: `brokenLinkProvider.ts`). */
export interface TagOccurrence extends TagUse {
	/** La marca tal cual. */
	raw: string;
	start: number;
	end: number;
}

/** Como `tagUses`, con la marca tal cual y su posición. */
export function tagOccurrences(text: string, skip?: [number, number]): TagOccurrence[] {
	if (!text.includes("{@")) return [];
	const code = codeRanges(text).filter(([a]) => !(a === 0 && text.startsWith("---")));
	const out: TagOccurrence[] = [];
	for (const m of text.matchAll(linkTagRe())) {
		const i = m.index ?? 0;
		const end = i + m[0].length;
		if (skip && i < skip[1] && end > skip[0]) continue;
		if (code.some(([a, b]) => i < b && end > a)) continue;
		// Una «{@spell Foo» sin cerrar y una «}» suelta párrafos después no son una marca (salía como nombre «Foo…» entero).
		if (m[0].includes("\n")) continue;
		const tag = parseLinkTag(m[0], m[1], m[2]);
		if (!INDEXED_KINDS.includes(tag.kind) || !tag.name) continue;
		out.push({ kind: tag.kind, name: tag.name, ...(tag.source ? { source: tag.source } : {}), raw: m[0], start: i, end });
	}
	return out;
}

/** Las marcas de `uses` sin las de `remove` (cada una, una vez): las de una nota sin la que se está escribiendo. */
export function removeUses(uses: TagUse[], remove: TagUse[]): TagUse[] {
	const out = [...uses];
	for (const r of remove) {
		const i = out.findIndex((u) => u.kind === r.kind && u.name === r.name && u.source === r.source);
		if (i >= 0) out.splice(i, 1);
	}
	return out;
}

/** Cuántas veces se usa cada forma de cada nombre: tipo → nombre normalizado → «nombre|libro» → veces. */
export type UseCounts = Map<LinkKind, Map<string, Map<string, number>>>;

/** Suma (o resta, con `sign` −1) unas marcas a la cuenta. */
export function countUses(counts: UseCounts, uses: TagUse[], sign = 1): void {
	for (const u of uses) {
		const byName = counts.get(u.kind) ?? new Map<string, Map<string, number>>();
		counts.set(u.kind, byName);
		const key = normalizeName(u.name);
		const forms = byName.get(key) ?? new Map<string, number>();
		byName.set(key, forms);
		const form = `${u.name}|${u.source ?? ""}`;
		const n = (forms.get(form) ?? 0) + sign;
		if (n > 0) forms.set(form, n);
		else forms.delete(form);
		if (!forms.size) byName.delete(key);
	}
}

/**
 * Las sugerencias de los nombres de un tipo escritos sin nota (`found` dice si un nombre, con su libro, tiene nota): la forma
 * más usada de cada uno (a igualdad, por orden alfabético), con su libro si lo llevaba y `detail` («Sin crear») detrás.
 */
export function brokenEntries(counts: UseCounts, kind: LinkKind, found: (name: string, source?: string) => boolean, detail: string): NameEntry[] {
	const out: NameEntry[] = [];
	for (const forms of counts.get(kind)?.values() ?? []) {
		const [form] = [...forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
		if (!form) continue;
		const bar = form.lastIndexOf("|");
		const name = form.slice(0, bar);
		const source = form.slice(bar + 1);
		if (found(name, source || undefined)) continue;
		out.push({ label: name, detail: [source, detail].filter(Boolean).join(" · "), write: name, ...(source ? { source } : {}), search: [], broken: true });
	}
	return out;
}

/**
 * ¿Está el cursor justo antes de la «}» de una marca? (1.9, paso 4; pedido por el desarrollador, como `]]` en Obsidian):
 * entonces escribir «}» o pulsar Intro (con la lista de sugerencias cerrada) solo salta la «}», sin repetirla ni partir la
 * línea. Vale también en el texto propio y el libro (tras «|»).
 */
export function skipsClose(line: string, ch: number): boolean {
	if (line[ch] !== "}") return false;
	const before = line.slice(0, ch);
	const start = before.lastIndexOf("{@");
	return start >= 0 && !/[{}]/.test(before.slice(start + 2));
}
