import { Keymap, MarkdownPostProcessorContext, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { linkifyElement } from "../links/linkify";
import { nameFromNote } from "../statblock/data";
import { renderStatblock } from "../statblock/render";
import { spellTemplateFor } from "../statblock/template";
import { isSpell, readSpell, SPELL_BLOCK } from "./data";
import { spellLayout } from "./layout";
import { BlockRender } from "../statblock/blockRender";
import { actionButton, conditionsKey, noteLeaf } from "../statblock/processor";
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
class SpellRender extends BlockRender {
	/** Las condiciones con las que se dibujó (`conditionsKey`). */
	private conditions = "";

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
		// Cambiar una condición solo avisa con «combat» (1.12, punto 48).
		this.registerEvent(
			this.plugin.events.on("combat", () => {
				if (conditionsKey(this.plugin.settings) !== this.conditions) void this.render();
			}),
		);
		void this.render();
	}

	private async render(): Promise<void> {
		const { app, settings } = this.plugin;
		this.conditions = conditionsKey(settings);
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
		if (!sp || !layout) {
			const text = sp ? T("spell.unsupportedSystem", { system: sp.system }) : T("spell.noData");
			await this.redraw((host) => void host.createDiv({ cls: "strakes-statblock-empty", text }));
			return;
		}
		await this.redraw(async (host, component) => {
			const wrap = await renderStatblock(app, host, layout, this.ctx.sourcePath, component, columns, undefined, false, (el) => linkifyElement(this.plugin, el));
			// El formulario sustituye a la nota en su pestaña (con Ctrl+clic, en otra; incrustado o en una vista previa, en una nueva).
			if (file instanceof TFile) {
				const bar = wrap.createDiv("strakes-statblock-actions");
				actionButton(bar, "pencil", T("spellForm.edit"), (e, b) => void openSpellEditor(this.plugin, file, Keymap.isModEvent(e) || noteLeaf(this.plugin, this.ctx.sourcePath, b) || "tab"));
			}
		});
	}
}
