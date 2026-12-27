import { Component, PaneType, TFile, WorkspaceLeaf } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { linkifyElement } from "../links/linkify";
import { nameFromNote } from "../statblock/data";
import { NoteFormView, openNoteForm } from "../statblock/NoteFormView";
import { renderStatblock } from "../statblock/render";
import { spellTemplateFor } from "../statblock/template";
import { isSpell, readSpell, SPELL_KEYS } from "./data";
import { buildSpellForm } from "./form";
import { spellLayout } from "./layout";

export const VIEW_TYPE_SPELL = "strakes-spell-editor";

/**
 * Pestaña del formulario de un conjuro (1.8, paso 5; maqueta final de conjuros, 4): la de los statblocks
 * (`NoteFormView`: borrador, guardado, deshacer, vista previa y sus clics) con el formulario de `form.ts` y la vista
 * previa con la plantilla del conjuro.
 */
export class SpellEditorView extends NoteFormView {
	protected readonly keys = SPELL_KEYS;
	protected readonly kindKey = "spell";

	constructor(leaf: WorkspaceLeaf, plugin: StrakesTTRPG) {
		super(leaf, plugin);
	}

	getViewType(): string {
		return VIEW_TYPE_SPELL;
	}

	protected isKind(fm: unknown): boolean {
		return isSpell(fm);
	}

	getDisplayText(): string {
		return this.file ? T("spellForm.tabTitle", { name: this.file.basename }) : T("spellForm.tabTitleEmpty");
	}

	getIcon(): string {
		return "wand-sparkles";
	}

	protected fallbackName(): string {
		const s = this.plugin.settings;
		return this.file ? nameFromNote(this.file.basename, s.spellPrefix, s.spellSuffix) : "";
	}

	protected buildForm(): void {
		buildSpellForm(this.formEl, {
			plugin: this.plugin,
			draft: this.draft,
			fallbackName: this.fallbackName(),
			file: this.file,
			changed: () => this.onFormChange(),
			rerender: () => this.renderAll(),
			openSections: this.openSections,
		});
	}

	/** La línea de nivel lleva al nivel; la concentración y los materiales, si su campo no está, al que los hace salir. */
	protected focusCandidates(target: string): string[] {
		if (target === "levelLine") return ["level", "school"];
		const shownBy: Record<string, string> = { concentration: "duration", materials: "components" };
		return [...super.focusCandidates(target), ...(shownBy[target] ? [shownBy[target]] : [])];
	}

	protected preparePreview(): Promise<(el: HTMLElement, component: Component) => Promise<unknown>> {
		const path = this.file?.path ?? "";
		const s = this.plugin.settings;
		const sp = readSpell(this.draft, this.fallbackName());
		const template = spellTemplateFor(s, sp.layout);
		const supported = /^dnd5e(-|$)/i.test(sp.system);
		const layout = supported ? spellLayout(sp, { template, catalog: s }) : null;
		const columns = sp.columns ?? template.columns;
		return Promise.resolve(async (el: HTMLElement, component: Component) => {
			this.fit = { columns, ...(template.appearance?.columnWidth !== undefined ? { columnWidth: template.appearance.columnWidth } : {}) };
			if (!layout) {
				el.createDiv({ cls: "strakes-statblock-empty", text: T("spell.unsupportedSystem", { system: sp.system }) });
				return;
			}
			await renderStatblock(this.app, el, layout, path, component, columns, undefined, true, (x) => linkifyElement(this.plugin, x));
		});
	}
}

/** Abre el formulario de una nota de conjuro (ver `openNoteForm`). */
export async function openSpellEditor(plugin: StrakesTTRPG, file: TFile, where: WorkspaceLeaf | PaneType | boolean = "tab"): Promise<void> {
	await openNoteForm(plugin, VIEW_TYPE_SPELL, file, where);
}
