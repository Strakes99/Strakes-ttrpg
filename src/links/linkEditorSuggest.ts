import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { Editor, EditorPosition, EditorSuggest, EditorSuggestContext, EditorSuggestTriggerInfo, TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { kindSuggestions, LinkSuggestItem, nameSuggestions, renderLinkSuggestion } from "./linkSuggestions";
import { applyKind, applyName, insideCodeOrMath, skipsClose, TagContext, tagContext, tagUses } from "./linkSuggest";

/**
 * Sugerencias de las marcas de enlace en el editor de notas (1.9, paso 4; la lógica, en `linkSuggest.ts`, y las listas, en
 * `linkSuggestions.ts`, compartidas con los formularios), con la ventana de Obsidian de `[[` (`EditorSuggest`). Y, con el
 * ajuste «Completar las marcas al escribir «{»», la extensión que deja `{@}` al escribir «{».
 */
export class LinkEditorSuggest extends EditorSuggest<LinkSuggestItem> {
	private tag: TagContext | null = null;

	constructor(private plugin: StrakesTTRPG) {
		super(plugin.app);
		this.limit = 50;
	}

	onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
		const tag = tagContext(editor.getLine(cursor.line), cursor.ch);
		if (!tag || insideCodeOrMath(editor.getValue(), editor.posToOffset(cursor))) return null;
		this.tag = tag;
		return { start: { line: cursor.line, ch: tag.queryStart }, end: cursor, query: tag.query };
	}

	async getSuggestions(context: EditorSuggestContext): Promise<LinkSuggestItem[]> {
		const tag = this.tag;
		if (!tag) return [];
		if (tag.stage === "kind") return kindSuggestions(context.query);
		// De la nota cuenta lo que hay en el editor (no lo último guardado), sin la marca del cursor.
		const { editor, file } = context;
		const lineStart = editor.posToOffset({ line: context.end.line, ch: 0 });
		const close = editor.getLine(context.end.line).indexOf("}", context.end.ch);
		const skip: [number, number] = [lineStart + tag.start, close >= 0 ? lineStart + close + 1 : editor.posToOffset(context.end)];
		const uses = { file: file?.path ?? null, live: tagUses(editor.getValue(), skip) };
		return nameSuggestions(this.plugin, tag.kind ?? "condition", context.query, uses);
	}

	renderSuggestion(item: LinkSuggestItem, el: HTMLElement): void {
		renderLinkSuggestion(item, el, this.tag?.kind);
	}

	/**
	 * Un tipo: lo escribe con un espacio detrás y las sugerencias pasan a los nombres. Un nombre: completa la marca y deja el
	 * cursor tras la «}».
	 */
	selectSuggestion(item: LinkSuggestItem, _evt: MouseEvent | KeyboardEvent): void {
		const context = this.context;
		if (!context) return;
		const { editor } = context;
		const lineNo = context.end.line;
		const ch = context.end.ch;
		const text = editor.getLine(lineNo);
		const tag = tagContext(text, ch) ?? this.tag;
		if (!tag) return;
		const edit = item.type === "kind" ? applyKind(text, ch, tag, item.kind) : applyName(text, ch, tag, item.write, item.source);
		editor.replaceRange(edit.text, { line: lineNo, ch: edit.from }, { line: lineNo, ch: edit.to });
		editor.setCursor({ line: lineNo, ch: edit.cursor });
		if (item.type === "name") this.close();
	}
}

/**
 * Con el ajuste «Completar las marcas al escribir «{»» (desactivado por defecto): «{» (sin selección) deja `{@}` con el
 * cursor tras la «@», salvo en código, propiedades y fórmulas. Antes que el cierre automático de paréntesis de Obsidian.
 */
export function linkAutocomplete(plugin: StrakesTTRPG) {
	return Prec.high(
		EditorView.inputHandler.of((view, from, to, text) => {
			if (text !== "{" || from !== to || !plugin.settings.linkAutocomplete) return false;
			if (insideCodeOrMath(view.state.doc.toString(), from)) return false;
			view.dispatch({ changes: { from, to, insert: "{@}" }, selection: { anchor: from + 2 }, userEvent: "input.type" });
			return true;
		}),
	);
}

/**
 * Con el cursor justo antes de la «}» de una marca (`skipsClose`), escribir «}» o pulsar Intro solo la salta, como `]]` en
 * Obsidian (pedido por el desarrollador). Intro, solo con la lista de sugerencias cerrada: abierta, elige.
 */
export function linkCloseSkip() {
	const skip = (view: EditorView, enter: boolean): boolean => {
		const sel = view.state.selection.main;
		if (!sel.empty) return false;
		if (enter && view.dom.doc.querySelector(".suggestion-container")) return false;
		const line = view.state.doc.lineAt(sel.head);
		if (!skipsClose(line.text, sel.head - line.from) || insideCodeOrMath(view.state.doc.toString(), sel.head)) return false;
		view.dispatch({ selection: { anchor: sel.head + 1 }, userEvent: "select" });
		return true;
	};
	return Prec.high([
		keymap.of([{ key: "Enter", run: (view) => skip(view, true) }]),
		EditorView.inputHandler.of((view, from, to, text) => text === "}" && from === to && skip(view, false)),
	]);
}
