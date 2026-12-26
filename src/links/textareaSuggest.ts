import type { TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { kindSuggestions, LinkSuggestItem, nameSuggestions, nameTagSuggestions, renderLinkSuggestion } from "./linkSuggestions";
import { applyKind, applyName, insideCodeOrMath, removeUses, skipsClose, TagContext, tagContext, tagUses } from "./linkSuggest";
import { frontmatterEnd } from "./renameTags";
import { typeText, wrappedTags } from "./wrapSelection";

/**
 * Sugerencias de las marcas de enlace en los cuadros de texto de los formularios de statblocks y conjuros (1.9, paso 5),
 * como en el editor de notas (`LinkEditorSuggest`, con las mismas listas de `linkSuggestions.ts`). La ventana de Obsidian
 * (`AbstractInputSuggest`) no admite cuadros de varias líneas: esta es propia, con las clases de la de Obsidian
 * (`suggestion-container`, `suggestion-item`) y **junto al cursor** (su posición, con una copia invisible del cuadro).
 * Flechas para moverse, Intro o Tab para elegir, Escape para cerrarla; también con el ratón. Y, con el ajuste «Completar las
 * marcas al escribir «{»», «{» deja `{@}` con el cursor tras la «@».
 */

/** La nota del formulario y su borrador (lo que hay ahora, para los «Sin crear»). */
export interface TextareaSuggestSource {
	plugin: StrakesTTRPG;
	file: () => TFile | null;
	draft: () => unknown;
	/** Cómo llaman los textos a la criatura («el aboleth»): con ello se sugieren también `{@Name}` y `{@name}` (statblocks). */
	creature?: () => string;
}

/** Todos los textos de un borrador (sus propiedades), para contar sus marcas. */
function draftTexts(v: unknown, out: string[] = []): string[] {
	if (typeof v === "string") out.push(v);
	else if (Array.isArray(v)) for (const x of v) draftTexts(x, out);
	else if (v && typeof v === "object") for (const x of Object.values(v)) draftTexts(x, out);
	return out;
}

/** Las sugerencias de marcas en un cuadro de texto o, desde la 1.10 (paso 8, nombres de las opciones de clase), en un campo de una línea. */
export function attachLinkSuggest(field: HTMLTextAreaElement | HTMLInputElement, source: TextareaSuggestSource): void {
	// Lo que se usa (el valor, la selección, `setRangeText`) es igual en un campo de texto de una línea, donde la selección
	// nunca es `null`.
	const el = field as HTMLTextAreaElement;
	const { plugin } = source;
	let popup: HTMLElement | null = null;
	let items: LinkSuggestItem[] = [];
	let selected = 0;
	let tag: TagContext | null = null;
	/** Cada consulta lleva su número: la respuesta de una vieja (los «Sin crear» esperan al índice) no pisa a la nueva. */
	let request = 0;

	/** La línea del cursor y dónde empieza. */
	const lineAt = () => {
		const pos = el.selectionStart;
		const start = el.value.lastIndexOf("\n", pos - 1) + 1;
		const end = el.value.indexOf("\n", pos);
		return { pos, start, line: el.value.slice(start, end < 0 ? undefined : end), ch: pos - start };
	};

	const close = () => {
		request++;
		popup?.remove();
		popup = null;
		items = [];
		el.doc.removeEventListener("scroll", onScroll, true);
	};
	/**
	 * Al desplazar algo de la ventana se cierra, salvo la propia lista (con la rueda o al moverse con las flechas) y el
	 * cuadro, que se desplaza solo al escribir en su borde: ahí la lista sigue al cursor.
	 */
	const onScroll = (e: Event) => {
		const target = e.target;
		if (popup && el.isConnected && target === el) return place(popup);
		if (popup && el.isConnected && target && (target as Node).instanceOf(Node) && popup.contains(target as Node)) return;
		close();
	};

	const update = async () => {
		const id = ++request;
		const { pos, start, line, ch } = lineAt();
		const found = el.selectionStart === el.selectionEnd ? tagContext(line, ch) : null;
		if (!found || insideCodeOrMath(el.value, pos)) return close();
		tag = found;
		let list: LinkSuggestItem[];
		if (found.stage === "kind") list = [...kindSuggestions(found.query), ...(source.creature ? nameTagSuggestions(found.query, source.creature()) : [])];
		else {
			// De la nota cuenta lo que hay ahora en el formulario (sus propiedades), sin la marca del cursor (como en el editor),
			// y el resto de la nota, que el formulario no cambia.
			const brace = line.indexOf("}", ch);
			const current = tagUses(el.value.slice(start + found.start, brace >= 0 ? start + brace + 1 : pos));
			const draft = removeUses(draftTexts(source.draft()).flatMap((t) => tagUses(t)), current);
			const file = source.file();
			const text = file ? await plugin.app.vault.cachedRead(file) : "";
			if (id !== request) return;
			const live = [...draft, ...tagUses(text.slice(frontmatterEnd(text)))];
			list = await nameSuggestions(plugin, found.kind ?? "condition", found.query, { file: file?.path ?? null, live });
		}
		if (id !== request) return;
		if (!list.length) return close();
		items = list.slice(0, 50);
		selected = 0;
		show();
	};

	const show = () => {
		if (!popup) {
			popup = el.doc.body.createDiv("suggestion-container strakes-textarea-suggest");
			el.doc.addEventListener("scroll", onScroll, true);
		}
		popup.empty();
		const list = popup.createDiv("suggestion");
		items.forEach((item, i) => {
			const row = list.createDiv({ cls: i === selected ? "suggestion-item is-selected" : "suggestion-item" });
			renderLinkSuggestion(item, row, tag?.kind);
			row.addEventListener("mousemove", () => select(i));
			// Sin quitar el foco al cuadro.
			row.addEventListener("mousedown", (e) => e.preventDefault());
			row.addEventListener("click", () => choose(items[i]));
		});
		place(popup);
	};

	const select = (i: number) => {
		if (!popup || i === selected) return;
		const rows = popup.querySelectorAll(".suggestion-item");
		rows[selected]?.removeClass("is-selected");
		selected = i;
		rows[selected]?.addClass("is-selected");
		rows[selected]?.scrollIntoView({ block: "nearest" });
	};

	/** Debajo del cursor; si no cabe, encima. */
	const place = (p: HTMLElement) => {
		const caret = caretRect(el);
		const win = el.win;
		const height = p.offsetHeight;
		const below = caret.bottom + 4;
		const top = below + height > win.innerHeight && caret.top - 4 - height > 0 ? caret.top - 4 - height : below;
		const left = Math.max(4, Math.min(caret.left, win.innerWidth - p.offsetWidth - 4));
		p.setCssStyles({ top: `${top}px`, left: `${left}px` });
	};

	const choose = (item: LinkSuggestItem | undefined) => {
		const { start, line, ch } = lineAt();
		const found = tagContext(line, ch) ?? tag;
		if (!item || !found) return close();
		const edit = item.type === "kind" ? applyKind(line, ch, found, item.kind) : applyName(line, ch, found, item.write, item.source);
		if (item.type !== "kind") close();
		// Como si se escribiera, para que Ctrl+Z lo deshaga; con su `input` lo guarda el formulario y, con un tipo, salen los nombres.
		typeText(el, start + edit.from, start + edit.to, edit.text);
		let cursor = start + edit.cursor;
		// Una marca puesta a lo seleccionado (1.11, punto 5.12): el cursor, detrás del texto, para sugerir los nombres que lo llevan.
		if (item.type === "kind" && wrappedTags.has(el)) cursor += /^[^{}|\n]*(?=\})/.exec(el.value.slice(cursor))?.[0].length ?? 0;
		wrappedTags.delete(el);
		if (cursor === el.selectionStart) return;
		el.setSelectionRange(cursor, cursor);
		el.dispatchEvent(new Event("input"));
	};

	el.addEventListener("input", () => void update());
	el.addEventListener("blur", close);
	/** Con el cursor justo antes de la «}» de una marca, la salta (como `]]` en Obsidian): «}» y, con la lista cerrada, Intro. */
	const skipClose = (): boolean => {
		if (el.selectionStart !== el.selectionEnd) return false;
		const { pos, line, ch } = lineAt();
		if (!skipsClose(line, ch)) return false;
		el.setSelectionRange(pos + 1, pos + 1);
		close();
		return true;
	};
	el.addEventListener("keydown", (e) => {
		// Escribiendo con un método de entrada (IME), o con Ctrl/Cmd/Alt, las teclas no son de la lista.
		if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === "Enter" && !e.shiftKey && (!popup || !items.length) && skipClose()) {
			e.preventDefault();
			return;
		}
		if (!popup || !items.length) return;
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			select((selected + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
		} else if (e.key === "Enter" || e.key === "Tab") {
			e.preventDefault();
			choose(items[selected]);
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			close();
		}
	});
	// «{» con el ajuste: `{@}` y el cursor tras la «@» (salen los tipos).
	el.addEventListener("beforeinput", (e) => {
		if (e.inputType === "insertText" && e.data === "}" && skipClose()) {
			e.preventDefault();
			return;
		}
		if (e.inputType !== "insertText" || e.data !== "{" || !plugin.settings.linkAutocomplete) return;
		const pos = el.selectionStart;
		if (pos !== el.selectionEnd || insideCodeOrMath(el.value, pos)) return;
		e.preventDefault();
		typeText(el, pos, pos, "{@}");
		el.setSelectionRange(pos + 2, pos + 2);
		el.dispatchEvent(new Event("input"));
	});
}

/** Lo que copia la copia invisible del cuadro para que el texto caiga igual. */
const MIRRORED = [
	"boxSizing",
	"width",
	"fontFamily",
	"fontSize",
	"fontWeight",
	"fontStyle",
	"letterSpacing",
	"lineHeight",
	"paddingTop",
	"paddingRight",
	"paddingBottom",
	"paddingLeft",
	"borderTopWidth",
	"borderRightWidth",
	"borderBottomWidth",
	"borderLeftWidth",
	"borderStyle",
	"textTransform",
	"textIndent",
	"tabSize",
	"wordSpacing",
] as const;

/**
 * Dónde está el cursor de un cuadro de texto en la ventana: una copia invisible con el texto hasta él y una marca al final.
 * En un campo de una línea, el texto no salta de línea y la lista sale debajo del campo.
 */
function caretRect(el: HTMLTextAreaElement): { top: number; bottom: number; left: number } {
	const style = el.win.getComputedStyle(el);
	// Por la etiqueta, no con instanceof: en una ventana emergente, los elementos son de otra ventana.
	const single = el.tagName === "INPUT";
	const mirror = el.doc.body.createDiv(single ? "strakes-caret-mirror is-single-line" : "strakes-caret-mirror");
	mirror.setCssStyles(Object.fromEntries(MIRRORED.map((p) => [p, style[p]])));
	mirror.setText(el.value.slice(0, el.selectionStart));
	const mark = mirror.createSpan({ text: "​" });
	const box = el.getBoundingClientRect();
	const top = box.top + el.clientTop + mark.offsetTop - el.scrollTop;
	const left = box.left + el.clientLeft + mark.offsetLeft - el.scrollLeft;
	const height = mark.offsetHeight;
	mirror.remove();
	if (single) return { top: box.top, bottom: box.bottom, left: Math.min(left, box.right) };
	return { top, bottom: top + height, left };
}
