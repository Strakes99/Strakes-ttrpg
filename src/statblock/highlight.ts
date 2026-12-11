/**
 * Resaltar a mano en los cuadros de texto de los formularios (1.9.3): `==texto==`, el resaltado de Obsidian, que el
 * statblock y el conjuro dibujan con el «Resaltado» de su plantilla (`render.ts`). Sin DOM (se prueba en los tests).
 */

/** Un cambio del texto: sustituir `from`–`to` por `insert`. */
export interface HighlightEdit {
	from: number;
	to: number;
	insert: string;
}

const MARK = "==";
const marks = (s: string) => s.split(MARK).length - 1;
/** ¿Es todo el texto un solo resaltado? */
const isMarked = (s: string) => s.length > 4 && s.startsWith(MARK) && s.endsWith(MARK) && marks(s) === 2;
/** El principio de una línea que queda fuera del resaltado: viñetas, números de lista, citas y encabezados. */
const LINE = /^((?:\s*(?:(?:[-*+]|\d+[.)])\s+|>\s*|#{1,6}\s+))*\s*)(.*?)(\s*)$/;

/**
 * Resalta lo seleccionado o, si ya lo está, le quita el resaltado. Los espacios de los bordes se quedan fuera (con ellos,
 * Obsidian no lo entiende) y, con varias líneas, se resalta cada una. Sin nada seleccionado, null.
 */
export function toggleHighlight(text: string, start: number, end: number): HighlightEdit | null {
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
