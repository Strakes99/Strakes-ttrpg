import { TagOccurrence, tagOccurrences, TagUse } from "./linkSuggest";
import { LinkKind, normalizeName } from "./linkTags";
import { frontmatterEnd } from "./renameTags";

/**
 * Las marcas de criaturas, conjuros y condiciones que no llevan a nada, con dónde están (1.9), para el plugin Broken Link
 * Repair. Sin DOM (se prueba en los tests); la parte de la bóveda y el registro están en `brokenLinkProvider.ts`.
 */

/** Una marca rota de una nota: en el texto (con su posición en la nota entera) o en una propiedad. */
export interface BrokenTag extends TagUse {
	/** La marca tal cual. */
	raw: string;
	position?: { start: number; end: number; line: number };
	/** La propiedad (la de arriba del todo) en la que está. */
	property?: string;
}

/**
 * Las marcas rotas de una nota (`found` dice si un nombre, con su libro, lleva a algo). `props` son sus propiedades ya
 * leídas: ahí guardan sus textos los statblocks y los conjuros; sin ellas, se leen del texto.
 */
export function brokenTagsOfNote(text: string, props: Record<string, unknown> | null | undefined, found: (use: TagUse) => boolean): BrokenTag[] {
	const out: BrokenTag[] = [];
	const end = frontmatterEnd(text);
	const pick = ({ kind, name, source, raw }: TagOccurrence) => ({ kind, name, ...(source ? { source } : {}), raw });
	const inText = (from: number, to: number) => {
		for (const o of tagOccurrences(text.slice(from, to))) {
			if (found(o)) continue;
			const start = from + o.start;
			out.push({ ...pick(o), position: { start, end: from + o.end, line: text.slice(0, start).split("\n").length - 1 } });
		}
	};
	if (end && props) {
		for (const [property, value] of Object.entries(props)) for (const s of strings(value)) for (const o of tagOccurrences(s)) if (!found(o)) out.push({ ...pick(o), property });
	} else if (end) inText(0, end);
	inText(end, text.length);
	return out;
}

/** Los textos de un valor de las propiedades (listas y objetos dentro). */
function strings(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (!value || typeof value !== "object") return [];
	return (Array.isArray(value) ? value : Object.values(value)).flatMap(strings);
}

/** Un nombre roto de un tipo, con todas sus marcas en la bóveda. */
export interface BrokenTagGroup {
	kind: LinkKind;
	/** La forma más usada del nombre (a igualdad, por orden alfabético). */
	name: string;
	tags: (BrokenTag & { path: string })[];
}

/** Agrupa las marcas rotas por tipo y nombre (sin mayúsculas ni acentos: «FIre Ball» y «Fire Ball» son el mismo). */
export function groupBrokenTags(tags: (BrokenTag & { path: string })[]): BrokenTagGroup[] {
	const groups = new Map<string, BrokenTagGroup>();
	for (const tag of tags) {
		const key = `${tag.kind}\n${normalizeName(tag.name)}`;
		const group = groups.get(key) ?? { kind: tag.kind, name: tag.name, tags: [] };
		groups.set(key, group);
		group.tags.push(tag);
	}
	for (const group of groups.values()) {
		const forms = new Map<string, number>();
		for (const { name } of group.tags) forms.set(name, (forms.get(name) ?? 0) + 1);
		group.name = [...forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
	}
	return [...groups.values()];
}
