/**
 * Enlaces de las notas y los statblocks (1.4, paso 6; §12): `{@condition Grappled}`, `{@creature Goblin}`,
 * `{@spell Fireball}`, desde la 1.6, `{@weapon Longsword}` y, desde la 1.7, `{@armor Plate Armor}` (las dos, con su ficha desde la 1.7).
 * Solo con el nombre de la marca en inglés: las españolas (`{@condicion …}`, `{@criatura …}`, `{@hechizo …}`) se
 * quitaron el 2026-11-25, para que todas las notas las escriban igual. La
 * forma completa es `{@tipo nombre|fuente|texto}`: se muestra `texto` si lo hay; si no, `nombre`. La fuente
 * (el libro, en los datos de 5etools) se ignora. Sin DOM (se prueba en los tests).
 */

/**
 * `mastery` y `property` (1.7) no son marcas que se escriban: son los enlaces de la ficha de un arma a las fichas de
 * su maestría y sus propiedades (y su nombre es el id). Desde la 1.10 (paso 4), `{@mastery id|nombre}` sí se lee: lo
 * escribe el statblock detrás de un ataque con «Maestría». Desde el paso 11b, también `{@property id|nombre}`: las propiedades
 * de la columna «Notas» de la tabla de armas.
 */
export type LinkKind = "condition" | "creature" | "spell" | "weapon" | "armor" | "mastery" | "property";

export interface LinkTag {
	kind: LinkKind;
	/** El nombre que se busca (la condición, la criatura o el conjuro). */
	name: string;
	/** Lo que se muestra. */
	display: string;
	/** El libro de origen (tercera parte), si lo lleva: elige entre criaturas con el mismo nombre (`creatureLookup`). */
	source?: string;
	/** La marca tal cual, para la vista de edición. */
	raw: string;
	/** Solo para una criatura: la nota de su statblock (el pergamino del formulario de alta, 2026-11-28), sin buscarla por nombre. */
	path?: string;
}

const KINDS: Record<string, LinkKind> = {
	condition: "condition",
	creature: "creature",
	spell: "spell",
	weapon: "weapon",
	armor: "armor",
	// 1.10, paso 4: la maestría de un ataque, al final de su frase (`{@mastery sap|Debilitar}`, el id y su nombre).
	mastery: "mastery",
	// 1.10, paso 11b: las propiedades de un arma en la tabla de armas (`{@property thrown|Arrojadiza}`).
	property: "property",
};

/**
 * Una marca de enlace, con `g` para recorrer un texto. **Una expresión nueva en cada uso:** con `g`, `test`
 * y `exec` guardan en `lastIndex` dónde acabaron, y `matchAll` empieza desde ahí. Compartida, la comprobación
 * previa de `linkifyElement` hacía que se saltara la primera marca de un texto (visto en el Liche,
 * 2026-11-25: de «{@spell Counterspell} or {@spell Shield}» solo se convertía Shield).
 */
export const linkTagRe = (): RegExp => /\{@(condition|creature|spell|weapon|armor|mastery|property)\s+([^{}]+?)\}/gi;

/** Envuelve lo seleccionado en una marca de enlace; los espacios de los bordes quedan fuera. */
export function wrapLinkTag(selected: string, kind: LinkKind): string {
	const lead = /^\s*/.exec(selected)?.[0] ?? "";
	const trail = /\s*$/.exec(selected)?.[0] ?? "";
	return `${lead}{@${kind} ${selected.trim()}}${trail}`;
}

/** ¿Tiene el texto alguna marca de enlace? */
export function hasLinkTag(text: string): boolean {
	return linkTagRe().test(text);
}

/**
 * Las partes de una marca de enlace (orden decidido por el desarrollador el 2026-11-26, como
 * `[[nota|alias]]`): **nombre|texto|libro**. `{@condition Prone|derribado}`, `{@creature Aboleth||MM}` (el Aboleth
 * cuya propiedad `source` es MM).
 * Es el orden de las notas, no el de los bestiarios (nombre|libro|texto): el importador lo cambia. Sin
 * compatibilidad con el orden anterior de las notas (`{@creature wolf||wolves}`, hasta la 1.4.2): con el
 * nuevo, «wolves» se lee como el libro.
 */
export function parseLinkTag(raw: string, kindWord: string, body: string): LinkTag {
	const parts = body.split("|").map((p) => p.trim());
	const name = parts[0];
	return { kind: KINDS[kindWord.toLowerCase()] ?? "condition", name, display: parts[1] || name, raw, ...(parts[2] ? { source: parts[2] } : {}) };
}

/**
 * Lo que muestra un enlace. Con texto propio (segunda parte), ese texto. Sin él, una condición, arma o armadura
 * encontrada muestra su nombre (`found`: en el idioma del contenido, o el que le dio el usuario) **si está activado
 * «Traducir el contenido»** (pedido del desarrollador, 2026-11-26: `{@condition Paralyzed}` → «Paralizado»; las armas
 * y armaduras, desde la 1.7); si no, lo escrito, como las criaturas y los conjuros.
 */
export function linkLabel(tag: LinkTag, found: string | undefined, translateContent: boolean): string {
	if (!["condition", "weapon", "armor"].includes(tag.kind) || !translateContent || !found || tag.display !== tag.name) return tag.display;
	return found;
}

/** Parte un texto en trozos de texto y marcas de enlace. */
export function splitLinkTags(text: string): (string | LinkTag)[] {
	const out: (string | LinkTag)[] = [];
	let last = 0;
	for (const m of text.matchAll(linkTagRe())) {
		const i = m.index ?? 0;
		if (i > last) out.push(text.slice(last, i));
		out.push(parseLinkTag(m[0], m[1], m[2]));
		last = i + m[0].length;
	}
	if (last < text.length) out.push(text.slice(last));
	return out;
}

/** Forma para comparar nombres: sin mayúsculas, acentos ni espacios de más («Agarrado» = «agarrado»). */
export function normalizeName(s: string): string {
	return s
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Rangos de código de un texto Markdown (bloques con ``` o ~~~, código en línea con `…`, y las propiedades
 * del principio): ahí las marcas no son enlaces. Para Live Preview, que no tiene el árbol de sintaxis a mano.
 */
export function codeRanges(text: string): [number, number][] {
	const ranges: [number, number][] = [];
	let pos = 0;
	const lines = text.split("\n");
	let fence: string | null = null;
	let fenceStart = 0;
	// Propiedades: de la primera línea «---» a la siguiente «---».
	if (lines[0] === "---") {
		const end = lines.indexOf("---", 1);
		if (end > 0) {
			const len = lines.slice(0, end + 1).join("\n").length;
			ranges.push([0, len]);
		}
	}
	for (const line of lines) {
		const m = /^\s*(`{3,}|~{3,})/.exec(line);
		if (fence) {
			if (m && m[1][0] === fence[0] && m[1].length >= fence.length) {
				ranges.push([fenceStart, pos + line.length]);
				fence = null;
			}
		} else if (m) {
			fence = m[1];
			fenceStart = pos;
		} else
			for (const c of line.matchAll(/(`+)[^`]*?\1/g)) {
				const i = pos + (c.index ?? 0);
				ranges.push([i, i + c[0].length]);
			}
		pos += line.length + 1;
	}
	if (fence) ranges.push([fenceStart, text.length]);
	return ranges;
}
