import { codeRanges, LinkKind, linkTagRe, normalizeName, parseLinkTag } from "./linkTags";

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
	if (!text.includes("{@") || !renames.length) return { text, count: 0 };
	const code = codeRanges(text).filter(([a]) => !(a === 0 && text.startsWith("---")));
	let count = 0;
	let out = "";
	let last = 0;
	for (const m of text.matchAll(linkTagRe())) {
		const i = m.index ?? 0;
		const end = i + m[0].length;
		if (code.some(([a, b]) => i < b && end > a)) continue;
		const tag = parseLinkTag(m[0], m[1], m[2]);
		const n = normalizeName(tag.name);
		const r = renames.find((x) => x.kind === tag.kind && (n === normalizeName(x.oldFull) || n === normalizeName(x.oldShort)) && x.before(tag.name, tag.source));
		if (!r) continue;
		const name = n === normalizeName(r.oldFull) ? r.newFull : r.newShort;
		const bar = m[2].indexOf("|");
		const rest = bar >= 0 ? m[2].slice(bar) : "";
		out += `${text.slice(last, i)}{@${m[1]} ${name}${rest}}`;
		last = end;
		count++;
	}
	return count ? { text: out + text.slice(last), count } : { text, count: 0 };
}

/** Dónde acaban las propiedades de una nota (0 si no tiene). */
export function frontmatterEnd(text: string): number {
	return /^---\r?\n[^]*?\r?\n---(?:\r?\n|$)/.exec(text)?.[0].length ?? 0;
}
