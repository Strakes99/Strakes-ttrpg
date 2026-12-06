import { Component, Keymap, MarkdownPostProcessorContext, MarkdownRenderChild, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { linkifyElement } from "../links/linkify";
import { nameFromNote } from "../statblock/data";
import { renderStatblock } from "../statblock/render";
import { spellTemplateFor } from "../statblock/template";
import { isSpell, readSpell, SPELL_BLOCK } from "./data";
import { spellLayout } from "./layout";
import { actionButton, noteLeaf } from "../statblock/processor";
import { openSpellEditor } from "./SpellEditorView";

/**
 * Bloque ` ```strakes-spell``` ` (1.8, paso 2): dibuja el conjuro guardado en las propiedades de la nota que lo contiene,
 * con su plantilla (la de su `layout` o la de por defecto de los ajustes; `spells/layout.ts` y `statblock/render.ts`).
 * Como el de los statblocks, funciona en modo lectura, en Live Preview, en notas incrustadas y en las vistas previas.
 * Debajo, el botón Editar (paso 5), que abre el formulario como el de los statblocks.
 */
export function registerSpellBlock(plugin: StrakesTTRPG): void {
	plugin.registerMarkdownCodeBlockProcessor(SPELL_BLOCK, (_source, el, ctx) => {
		ctx.addChild(new SpellRender(plugin, el, ctx));
	});
}

/** Un conjuro dibujado. Se vuelve a dibujar cuando cambian las propiedades de su nota o los ajustes. */
class SpellRender extends MarkdownRenderChild {
	/** Para no redibujar si lo que sale es igual. */
	private lastKey: string | null = null;
	/** Dueño de lo que crea cada render (enlaces, incrustados): se descarga al redibujar. */
	private content: Component | null = null;

	constructor(
		private plugin: StrakesTTRPG,
		el: HTMLElement,
		private ctx: MarkdownPostProcessorContext,
	) {
		super(el);
	}

	onload(): void {
		const { app } = this.plugin;
		this.registerEvent(
			app.metadataCache.on("changed", (file) => {
				if (file.path === this.ctx.sourcePath) void this.render();
			}),
		);
		this.registerEvent(this.plugin.events.on("settings", () => void this.render()));
		void this.render();
	}

	private async render(): Promise<void> {
		const { app, settings } = this.plugin;
		const file = app.vault.getAbstractFileByPath(this.ctx.sourcePath);
		const fm: unknown = file instanceof TFile ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const sp = file instanceof TFile && fm && isSpell(fm) ? readSpell(fm as Record<string, unknown>, nameFromNote(file.basename, settings.spellPrefix, settings.spellSuffix)) : null;
		const supported = !!sp && /^dnd5e(-|$)/i.test(sp.system);
		const template = spellTemplateFor(settings, sp?.layout);
		const layout = sp && supported ? spellLayout(sp, { template, catalog: settings }) : null;
		const columns = sp?.columns ?? template.columns;
		// Las funciones de la maqueta no salen en el JSON: el conjuro va entero en la clave.
		const key = JSON.stringify({ sp, layout, columns });
		if (key === this.lastKey) return;
		this.lastKey = key;
		this.containerEl.empty();
		if (this.content) this.removeChild(this.content);
		this.content = this.addChild(new Component());
		if (!sp) {
			this.containerEl.createDiv({ cls: "strakes-statblock-empty", text: T("spell.noData") });
			return;
		}
		if (!layout) {
			this.containerEl.createDiv({ cls: "strakes-statblock-empty", text: T("spell.unsupportedSystem", { system: sp.system }) });
			return;
		}
		const wrap = await renderStatblock(app, this.containerEl, layout, this.ctx.sourcePath, this.content, columns, undefined, false, (el) => linkifyElement(this.plugin, el));
		// El formulario sustituye a la nota en su pestaña (con Ctrl+clic, en otra; incrustado o en una vista previa, en una nueva).
		if (file instanceof TFile) {
			const bar = wrap.createDiv("strakes-statblock-actions");
			actionButton(bar, "pencil", T("spellForm.edit"), (e, b) => void openSpellEditor(this.plugin, file, Keymap.isModEvent(e) || noteLeaf(this.plugin, this.ctx.sourcePath, b) || "tab"));
		}
	}
}
