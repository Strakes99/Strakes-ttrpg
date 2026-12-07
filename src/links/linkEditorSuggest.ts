import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Editor, EditorPosition, EditorSuggest, EditorSuggestContext, EditorSuggestTriggerInfo, TFile } from "obsidian";
import en from "../i18n/locales/en.json";
import { T, translationsOf } from "../i18n";
import { allConditions } from "../initiative/conditions";
import { allArmors, allWeapons } from "../statblock/equipment";
import type StrakesTTRPG from "../main";
import { LINK_KIND_LABEL } from "./linkColors";
import { applyKind, applyName, brokenEntries, countUses, filterEntries, INDEXED_KINDS, insideCodeOrMath, NameEntry, noteEntries, TAG_KINDS, TagContext, tagContext, tagUses } from "./linkSuggest";
import { findCondition } from "./linkResolve";
import type { LinkKind } from "./linkTags";

/**
 * Sugerencias de las marcas de enlace en el editor de notas (1.9, paso 4; la lógica, en `linkSuggest.ts`), con la ventana
 * de Obsidian de `[[` (`EditorSuggest`): al escribir `{@`, los tipos en el idioma de la interfaz; con el tipo escrito, los
 * nombres, buscando en los dos idiomas. Se escribe el nombre en inglés de las condiciones, armas y armaduras integradas (las
 * propias, su nombre) y el de la nota de las criaturas y los conjuros; detrás, los nombres de criaturas, conjuros y
 * condiciones que ya se usan en alguna marca pero no llevan a nada (como enlaces rotos, «Sin crear»). Y, con el ajuste «Completar las marcas al escribir
 * «{»», la extensión que deja `{@}` al escribir «{».
 */

const english = (key: string) => (en as Record<string, string>)[key] ?? "";

type Item = ({ type: "kind"; kind: LinkKind } | { type: "name" }) & NameEntry;

export class LinkEditorSuggest extends EditorSuggest<Item> {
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

	async getSuggestions(context: EditorSuggestContext): Promise<Item[]> {
		const tag = this.tag;
		if (!tag) return [];
		if (tag.stage === "kind") return this.kinds(context.query);
		const kind = tag.kind ?? "condition";
		const existing = filterEntries(this.names(kind), context.query);
		const broken = INDEXED_KINDS.includes(kind) ? filterEntries(await this.broken(kind, context, tag), context.query) : [];
		return [...existing, ...broken].map((e) => ({ type: "name" as const, ...e }));
	}

	/**
	 * Los nombres de ese tipo escritos en alguna marca de la bóveda que no llevan a nada. De la nota que se escribe cuenta lo
	 * que hay en el editor (no lo último guardado), sin la marca del cursor: si no, lo escrito a medias se sugeriría.
	 */
	private async broken(kind: LinkKind, context: EditorSuggestContext, tag: TagContext): Promise<NameEntry[]> {
		const index = this.plugin.tagIndex;
		const counts = await index.all();
		const { editor, file } = context;
		const lineStart = editor.posToOffset({ line: context.end.line, ch: 0 });
		const close = editor.getLine(context.end.line).indexOf("}", context.end.ch);
		const skip: [number, number] = [lineStart + tag.start, close >= 0 ? lineStart + close + 1 : editor.posToOffset(context.end)];
		const saved = file ? index.usesOf(file.path) : [];
		const live = tagUses(editor.getValue(), skip);
		// Se cambian y se devuelven sin esperar nada entre medias: nadie más ve la cuenta cambiada.
		countUses(counts, saved, -1);
		countUses(counts, live);
		const s = this.plugin.settings;
		const found = (name: string, source?: string) =>
			kind === "spell" ? !!this.plugin.spells.find(name, source) : kind === "creature" ? !!this.plugin.creatures.find(name, source) : !!findCondition(name, s);
		const out = brokenEntries(counts, kind, found, T("links.notCreated"));
		countUses(counts, live, -1);
		countUses(counts, saved);
		return out;
	}

	/** Los tipos, en el orden de «Enlazar como»; se encuentran por la palabra de la marca y su nombre en los dos idiomas. */
	private kinds(query: string): Item[] {
		const all: Item[] = TAG_KINDS.map((kind) => ({ type: "kind" as const, kind, label: T(LINK_KIND_LABEL[kind]), detail: kind, write: kind, search: [kind, ...translationsOf(LINK_KIND_LABEL[kind])] }));
		const found = new Set(filterEntries(all, query));
		return all.filter((x) => found.has(x));
	}

	private names(kind: LinkKind): NameEntry[] {
		const s = this.plugin.settings;
		/** Una integrada se escribe en inglés y se ve con su nombre (el inglés, detrás si es otro); una propia, con el suyo. */
		const builtin = (label: string, key: string, custom: boolean, id: string, more: string[] = []): NameEntry => {
			const write = custom ? label : english(key) || label;
			return { label, detail: write !== label ? write : "", write, search: custom ? [] : [id, ...translationsOf(key), ...more] };
		};
		switch (kind) {
			case "condition":
				return allConditions(s).map((c) => builtin(c.name, `srd.condition.${c.id}.name`, c.custom, c.id));
			case "weapon":
				return allWeapons(s).map((w) => builtin(w.name, `statblock.weapon.${w.id}`, w.custom, w.id));
			case "armor":
				return allArmors(s).map((a) => builtin(a.name, `statblock.armorName.${a.id}`, a.custom, a.id, translationsOf(`statblock.armor.${a.id}`)));
			case "creature":
				return noteEntries(this.plugin.creatures.notes().map((n) => ({ noteName: n.noteNames[0], name: n.name, source: n.source })));
			case "spell":
				return noteEntries(
					this.plugin.spells.notes().map((n) => ({
						noteName: n.noteNames[0],
						name: n.name,
						source: n.source,
						...(n.level !== undefined ? { detail: n.level === 0 ? T("spellForm.cantrip") : T("spell.levelOnly", { level: n.level }) } : {}),
					})),
				);
			default:
				return [];
		}
	}

	renderSuggestion(item: Item, el: HTMLElement): void {
		el.addClass("mod-complex");
		const content = el.createDiv("suggestion-content");
		const title = content.createDiv("suggestion-title");
		// Sin crear: como un enlace roto de su tipo (con su color de la página «Enlaces»).
		if (item.broken) title.createSpan({ cls: ["strakes-link", `is-${this.tag?.kind ?? "condition"}`, "is-unresolved"], text: item.label });
		else title.setText(item.label);
		if (item.detail) content.createDiv({ cls: "suggestion-note", text: item.detail });
	}

	/**
	 * Un tipo: lo escribe con un espacio detrás y las sugerencias pasan a los nombres. Un nombre: completa la marca y deja el
	 * cursor tras la «}».
	 */
	selectSuggestion(item: Item, _evt: MouseEvent | KeyboardEvent): void {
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

