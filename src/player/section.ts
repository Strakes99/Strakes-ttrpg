import { HeadingCache, stripHeading, stripHeadingForLink } from "obsidian";

/**
 * Una sección cuyo título se repite en la nota (1.11, 4.1): sus títulos, del de más arriba al suyo, y cuál es de las que tienen
 * los mismos (0, la primera). Con solo el título, Obsidian (`resolveSubpath`) da siempre la primera.
 */
export interface SectionPlace {
	path: string[];
	nth: number;
}

type Heading = Pick<HeadingCache, "heading" | "level" | "position">;

/** Los títulos de un encabezado: los de las secciones en las que está y el suyo. */
function headingPath(headings: readonly Heading[], i: number): string[] {
	const path = [headings[i].heading.trim()];
	let level = headings[i].level;
	for (let k = i - 1; k >= 0 && level > 1; k--) {
		if (headings[k].level >= level) continue;
		level = headings[k].level;
		path.unshift(headings[k].heading.trim());
	}
	return path;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** El enlace a un título, como los de Obsidian: sin los signos que lo cortarían («Sala #3» → «#Sala 3»). */
export const headingSubpath = (heading: string): string => `#${stripHeadingForLink(heading)}`;

/** El sitio del encabezado `i`, si su título se repite (sin distinguir mayúsculas ni signos, como Obsidian); si no, nada. */
export function sectionPlace(headings: readonly Heading[], i: number): SectionPlace | undefined {
	const key = (h: Heading) => stripHeading(h.heading).toLowerCase();
	if (!headings.some((h, k) => k !== i && key(h) === key(headings[i]))) return undefined;
	const path = headingPath(headings, i);
	return { path, nth: headings.filter((_, k) => k < i && same(headingPath(headings, k), path)).length };
}

/** De dónde a dónde va esa sección en el texto (hasta el siguiente título de su nivel o superior); null si ya no está. */
export function sectionAt(headings: readonly Heading[], place: SectionPlace): { start: number; end?: number } | null {
	const found = headings.map((_, i) => i).filter((i) => same(headingPath(headings, i), place.path))[place.nth];
	if (found === undefined) return null;
	const next = headings.find((h, k) => k > found && h.level <= headings[found].level);
	return { start: headings[found].position.start.offset, ...(next ? { end: next.position.start.offset } : {}) };
}
