/**
 * Resaltar y atenuar a mano en los cuadros de texto de los formularios: `==texto==` (1.9.3), el resaltado de Obsidian, que
 * el statblock y el conjuro dibujan con el «Resaltado» de su plantilla (`render.ts`); y `--texto--` (1.10; maqueta de las
 * opciones en la hoja, versión 3), el atenuado, con el estilo «Atenuado». Sin DOM (se prueba en los tests).
 */

import { codeRanges } from "../links/linkTags";

/** Un cambio del texto: sustituir `from`–`to` por `insert`. */
export interface HighlightEdit {
	from: number;
	to: number;
	insert: string;
}

/** Las marcas: el resaltado y el atenuado. */
export type TextMark = "==" | "--";
/** El principio de una línea que queda fuera del resaltado: viñetas, números de lista, citas y encabezados. */
const LINE = /^((?:\s*(?:(?:[-*+]|\d+[.)])\s+|>\s*|#{1,6}\s+))*\s*)(.*?)(\s*)$/;

/**
 * Resalta lo seleccionado o, si ya lo está, le quita el resaltado (con `MARK` `--`, lo atenúa o se lo quita). Los espacios
 * de los bordes se quedan fuera (con ellos, Obsidian no lo entiende) y, con varias líneas, se marca cada una. Sin nada
 * seleccionado, null.
 */
export function toggleHighlight(text: string, start: number, end: number, MARK: TextMark = "=="): HighlightEdit | null {
	const marks = (s: string) => s.split(MARK).length - 1;
	/** ¿Es todo el texto una sola marca? */
	const isMarked = (s: string) => s.length > 4 && s.startsWith(MARK) && s.endsWith(MARK) && marks(s) === 2;
	let from = start;
	let to = end;
	while (from < to && /\s/.test(text[from])) from++;
	while (to > from && /\s/.test(text[to - 1])) to--;
	if (from === to) return null;
	const selected = text.slice(from, to);
	const lineStart = text.lastIndexOf("\n", from - 1) + 1;
	const before = text.slice(lineStart, from);
	// Lo de dentro de un resaltado, sin sus marcas. Con un número impar de marcas delante, la de al lado es la que abre.
	if (before.endsWith(MARK) && text.startsWith(MARK, to) && marks(before) % 2 === 1 && !selected.includes(MARK)) return { from: from - 2, to: to + 2, insert: selected };
	const lines = selected.split("\n").map((line, i) => {
		// La primera línea puede empezar a medias: entonces no tiene viñeta.
		if (i === 0 && before.trim()) return { pre: "", body: line.trimEnd(), post: line.slice(line.trimEnd().length) };
		const m = LINE.exec(line);
		return { pre: m?.[1] ?? "", body: m?.[2] ?? line, post: m?.[3] ?? "" };
	});
	const remove = lines.every((l) => !l.body || isMarked(l.body));
	const insert = lines.map((l) => (!l.body ? `${l.pre}${l.post}` : remove ? `${l.pre}${l.body.slice(2, -2)}${l.post}` : `${l.pre}${MARK}${l.body.split(MARK).join("")}${MARK}${l.post}`)).join("\n");
	return { from, to, insert };
}

/**
 * Un texto con formato en una sola línea (1.11, punto 5.15: el «Efecto breve» y el «Desencadenante»): sin saltos, y lo que al
 * principio haría una lista, un título, una cita, un bloque de código o una raya, tal cual.
 */
export function inlineOnly(text: string): string {
	return text
		.replace(/\s*[\r\n]+\s*/g, " ")
		.trim()
		.replace(/^(?=(?:#{1,6}|[-+*])(?:\s|$)|>|`{3}|~{3}|([-*_])(?:\s*\1){2,}\s*$)/, "\\")
		.replace(/^(\d+)(?=[.)](?:\s|$))/, "$1\\");
}

/** `--texto--`: pegado al texto de dentro, en una línea, sin `---`, `<!--` ni `-->`, ni entre letras o números («5--6»). */
const DIM = /(?<![-!<\\\p{L}\p{N}])--(?=[^\s-])([^\n]*?[^\s\-\\])--(?![->\p{L}\p{N}])/gu;

/**
 * El atenuado (`--texto--`) en HTML, para dibujarlo: un `span` con `strakes-stat-dim` (estilo «Atenuado»), con el Markdown de
 * dentro. Como `==`, solo pegado al texto de dentro y en una línea: «a -- b», las líneas `---` y las tablas no cambian;
 * tampoco los comentarios de HTML (`<!-- -->`) ni el código.
 */
export function dimToHtml(text: string): string {
	if (!text.includes("--")) return text;
	const code = codeRanges(text);
	return text.replace(DIM, (all: string, inner: string, at: number) => (code.some(([a, b]) => at < b && at + all.length > a) ? all : `<span class="strakes-stat-dim">${inner}</span>`));
}
