/**
 * Rodear lo seleccionado al escribir un signo, en lugar de reemplazarlo (1.11, punto 5.12), como en el editor de Obsidian:
 * con «fuego» seleccionado, `*` deja `*fuego*`, y sigue seleccionado, así que otro `*` deja `**fuego**`. Una sola pieza para
 * todos los campos con formato: los cuadros de texto y los de una línea que admiten marcas de enlace. Siempre activo; sin
 * nada seleccionado no hace nada.
 */

/** Cada signo y el que lo cierra: los de Obsidian y `=`, `~` y `-` (`==resaltado==`, `~~tachado~~`, `--atenuado--`). */
const PAIRS = new Map([["*", "*"], ["_", "_"], ["`", "`"], ["(", ")"], ["[", "]"], ["{", "}"], ["'", "'"], ['"', '"'], ["=", "="], ["~", "~"], ["-", "-"]]);

/** Un cambio del texto: poner `insert` en lugar de `from`–`to` y dejar seleccionado `start`–`end`. */
export interface WrapEdit {
	from: number;
	to: number;
	insert: string;
	start: number;
	end: number;
	/** Una marca de enlace empezada (`{@ fuego}`, con el cursor tras la «@»). */
	tag?: true;
}

/** Lo que hace el signo `sign` con `start`–`end` seleccionado; null, lo de siempre. Sin DOM (se prueba en los tests). */
export function wrapEdit(text: string, start: number, end: number, sign: string): WrapEdit | null {
	if (start >= end) return null;
	// «{» y luego «@»: la marca de enlace, con el cursor tras la «@» para elegir el tipo (`textareaSuggest.ts`).
	if (sign === "@") return text[start - 1] === "{" && text[end] === "}" ? { from: start, to: start, insert: "@ ", start: start + 1, end: start + 1, tag: true } : null;
	const close = PAIRS.get(sign);
	if (!close) return null;
	return { from: start, to: end, insert: sign + text.slice(start, end) + close, start: start + 1, end: end + 1 };
}

/** Los campos con una marca empezada con texto seleccionado: al elegir su tipo, el cursor va detrás del texto. */
export const wrappedTags = new WeakSet<HTMLElement>();

/**
 * Cambia un trozo del campo como si se escribiera, para que Ctrl+Z lo deshaga: `setRangeText` no entra en el deshacer del
 * navegador, y `insertText` es lo único que sí. Los dos avisan con `input`, con el que se guarda el campo.
 */
export function typeText(el: HTMLTextAreaElement, from: number, to: number, text: string): void {
	// `insertText` escribe donde está el foco (desde un menú o un botón, puede no ser el campo).
	el.focus();
	el.setSelectionRange(from, to);
	if (el.ownerDocument.execCommand?.("insertText", false, text)) return;
	el.setRangeText(text, from, to, "end");
	el.dispatchEvent(new Event("input"));
}

/** Rodea lo seleccionado al escribir un signo en `field`. */
export function attachWrap(field: HTMLTextAreaElement | HTMLInputElement): void {
	const el = field as HTMLTextAreaElement;
	el.addEventListener("beforeinput", (e) => {
		// Con un método de entrada (IME), nada: el signo aún no es definitivo.
		if (e.inputType !== "insertText" || e.isComposing || !e.data) return;
		const edit = wrapEdit(el.value, el.selectionStart, el.selectionEnd, e.data);
		if (!edit) return;
		e.preventDefault();
		typeText(el, edit.from, edit.to, edit.insert);
		el.setSelectionRange(edit.start, edit.end);
		if (!edit.tag) return;
		wrappedTags.add(el);
		// Con el cursor ya en su sitio, salen los tipos.
		el.dispatchEvent(new Event("input"));
	});
}
