import { codeRanges, LinkKind, LinkTag, linkTagRe, normalizeName, parseLinkTag } from "./linkTags";

/**
 * Actualizar las marcas al renombrar una nota de criatura o de conjuro (1.9, paso 6), sin DOM (se prueba en los tests; la
 * parte de la bóveda está en `tagRenameUpdate.ts`). Solo cambian las marcas que llevaban a esa nota **por su nombre de nota**
 * (con dos notas del mismo nombre, no las de la otra; una que la encuentra por su propiedad `name`, que no cambia, se queda);
 * se conservan el texto propio y el libro.
 */

/** Una nota renombrada. */
export interface TagRename {
	kind: LinkKind;
	/** ¿Llevaba a la nota esta marca (nombre y libro) antes de renombrarla? */
	before: (name: string, source?: string) => boolean;
	/** Los nombres viejo y nuevo de la nota: tal cual y sin el prefijo ni el sufijo. */
	oldFull: string;
	oldShort: string;
	newFull: string;
	newShort: string;
}

/**
 * Cambia en un texto las marcas que llevaban a una nota renombrada: el nombre pasa a ser el nuevo (tal cual si la marca lo
 * llevaba tal cual, con el prefijo; si no, sin él). Fuera del código (en las propiedades, también: ahí guardan sus textos los
 * statblocks y los conjuros). Devuelve el texto y cuántas cambió.
 */
export function renameTagsInText(text: string, renames: TagRename[]): { text: string; count: number } {
	if (!renames.length) return { text, count: 0 };
	return rewriteTags(text, (tag, kindWord, body) => {
		const n = normalizeName(tag.name);
		const r = renames.find((x) => x.kind === tag.kind && (n === normalizeName(x.oldFull) || n === normalizeName(x.oldShort)) && x.before(tag.name, tag.source));
		if (!r) return null;
		const name = n === normalizeName(r.oldFull) ? r.newFull : r.newShort;
		const bar = body.indexOf("|");
		return `{@${kindWord} ${name}${bar >= 0 ? body.slice(bar) : ""}}`;
	});
}

/**
 * Cambia las marcas de un texto, fuera del código (en las propiedades, también): `change` da la marca nueva, o null si esa
 * no cambia. Devuelve el texto y cuántas cambió.
 */
export function rewriteTags(text: string, change: (tag: LinkTag, kindWord: string, body: string) => string | null): { text: string; count: number } {
	if (!text.includes("{@")) return { text, count: 0 };
	const code = codeRanges(text).filter(([a]) => !(a === 0 && text.startsWith("---")));
	let count = 0;
	let out = "";
	let last = 0;
	for (const m of text.matchAll(linkTagRe())) {
		const i = m.index ?? 0;
		const end = i + m[0].length;
		if (code.some(([a, b]) => i < b && end > a)) continue;
		const next = change(parseLinkTag(m[0], m[1], m[2]), m[1], m[2]);
		if (next === null) continue;
		out += text.slice(last, i) + next;
		last = end;
		count++;
	}
	return count ? { text: out + text.slice(last), count } : { text, count: 0 };
}

/** Llevar unas marcas a otro nombre (reparar un enlace roto desde Broken Link Repair, 1.9: `brokenLinkProvider.ts`). */
export interface TagRetarget {
	/** Las marcas que cambian, tal cual están escritas. */
	raws: Set<string>;
	/** El nombre nuevo y, si hace falta para elegir entre dos notas iguales, su libro. */
	name: string;
	source?: string;
	/** Una marca sin texto propio conserva como texto el nombre que tenía (`{@spell Bola de Fuego|Bola Fuego}`). */
	keepText: boolean;
}

/**
 * Cambia el nombre de esas marcas: conservan el texto propio; el libro pasa a ser el del destino (el que llevaran era el
 * del nombre roto).
 */
export function retargetTagsInText(text: string, to: TagRetarget): { text: string; count: number } {
	return rewriteTags(text, (tag, kindWord) => {
		if (!to.raws.has(tag.raw)) return null;
		const own = tag.display !== tag.name ? tag.display : to.keepText && tag.name !== to.name ? tag.name : "";
		return `{@${kindWord} ${to.name}${own || to.source ? `|${own}` : ""}${to.source ? `|${to.source}` : ""}}`;
	});
}

/** Dónde acaban las propiedades de una nota (0 si no tiene). */
export function frontmatterEnd(text: string): number {
	return /^---\r?\n[^]*?\r?\n---(?:\r?\n|$)/.exec(text)?.[0].length ?? 0;
}
