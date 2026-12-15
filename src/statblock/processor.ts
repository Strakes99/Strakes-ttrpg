import { spellRowFor } from "../spells/layout";
import { Component, FileView, Keymap, MarkdownPostProcessorContext, MarkdownRenderChild, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { copyStatblock } from "./actions";
import { isStatblock, nameFromNote, readStatblock, STATBLOCK_BLOCK } from "./data";
import { isSpell } from "../spells/data";
import { hasBoxes, statblockLayout } from "./layout";
import { applyUsed, parseUsed, resetUses, setUsed, UseRef } from "./uses";
import { MarkRef, saveMark } from "./prepare";
import { forgetFolds, renderStatblock, statblockColumns } from "./render";
import { templateFor } from "./template";
import { linkifyElement } from "../links/linkify";
import { openStatblockEditor } from "./StatblockEditorView";

/**
 * Bloque ` ```strakes-statblock``` `: dibuja el statblock guardado en las propiedades de la nota que lo
 * contiene (maqueta en `layout.ts`, dibujo en `render.ts`). Funciona en modo lectura, en Live Preview,
 * en notas incrustadas y en las vistas previas (en todas ellas `ctx.sourcePath` es la nota del bloque).
 */
export function registerStatblockBlock(plugin: StrakesTTRPG): void {
	plugin.registerMarkdownCodeBlockProcessor(STATBLOCK_BLOCK, (source, el, ctx) => {
		ctx.addChild(new StatblockRender(plugin, el, ctx, source));
	});
	// Lo plegado a mano se olvida al cerrar la nota o cambiar a otra en su pestaña (1.10, paso 9a, al probarlo): cuenta como
	// abierta la que muestra alguna pestaña (también el formulario de statblock o de conjuro, con su vista previa).
	const forget = () => {
		const open = new Set<string>();
		plugin.app.workspace.iterateAllLeaves((l) => {
			const file = (l.view as { file?: unknown }).file;
			if (file instanceof TFile) open.add(file.path);
		});
		forgetFolds(open);
	};
	plugin.registerEvent(plugin.app.workspace.on("file-open", forget));
	plugin.registerEvent(plugin.app.workspace.on("layout-change", forget));
}

/**
 * Un statblock dibujado. Se vuelve a dibujar cuando cambian las propiedades de su nota (Obsidian no
 * repite el procesador si el bloque no cambia), los ajustes (presets) o las condiciones
 * (nombres de las inmunidades).
 */
class StatblockRender extends MarkdownRenderChild {
	/** Para no redibujar si lo que sale es igual (el evento de las condiciones salta con cada cambio del combate). */
	private lastKey: string | null = null;
	/** Dueño de lo que crea cada render (enlaces, incrustados): se descarga al redibujar. */
	private content: Component | null = null;

	constructor(
		private plugin: StrakesTTRPG,
		el: HTMLElement,
		private ctx: MarkdownPostProcessorContext,
		/** El contenido del bloque: lo gastado (`clave: n`). Al cambiarlo, Obsidian vuelve a llamar al procesador. */
		private source: string,
	) {
		super(el);
	}

	onload(): void {
		const { app } = this.plugin;
		this.registerEvent(
			app.metadataCache.on("changed", (file, _data, cache) => {
				// Con una «Tabla de conjuros» (1.10, paso 11a), también al cambiar la nota de un conjuro: sus datos salen de ahí.
				if (file.path === this.ctx.sourcePath || (this.lastKey?.includes('"spellTable"') && isSpell(cache.frontmatter))) void this.render();
			}),
		);
		this.registerEvent(this.plugin.events.on("settings", () => void this.render()));
		this.registerEvent(this.plugin.events.on("combat", () => void this.render()));
		void this.render();
	}

	private async render(): Promise<void> {
		const { app, settings } = this.plugin;
		const file = app.vault.getAbstractFileByPath(this.ctx.sourcePath);
		const fm: unknown = file instanceof TFile ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const sb = file instanceof TFile && fm && isStatblock(fm) ? readStatblock(fm as Record<string, unknown>, nameFromNote(file.basename, [settings.statblockPrefix, settings.pcPrefix], settings.statblockSuffix)) : null;
		// Lo gastado está escrito en el bloque (no en las propiedades). Se lee de su contenido, sin esperar a leer
		// el archivo: así el statblock se dibuja de una vez y la nota no salta al marcar una casilla.
		if (sb) applyUsed(sb, parseUsed(this.source));
		const supported = !!sb && /^dnd5e(-|$)/i.test(sb.system);
		const template = templateFor(settings, sb?.layout);
		const layout = sb && supported ? statblockLayout(sb, { template, catalog: settings, spellRow: spellRowFor(this.plugin.spells) }) : null;
		const columns = sb ? statblockColumns(sb, template.columns) : 1;
		const key = JSON.stringify({ system: sb?.system ?? null, layout, columns });
		if (key === this.lastKey) return;
		this.lastKey = key;
		this.containerEl.empty();
		if (this.content) this.removeChild(this.content);
		this.content = this.addChild(new Component());
		if (!sb) {
			this.containerEl.createDiv({ cls: "strakes-statblock-empty", text: T("statblock.noData") });
			return;
		}
		if (!layout) {
			this.containerEl.createDiv({ cls: "strakes-statblock-empty", text: T("statblock.unsupportedSystem", { system: sb.system }) });
			return;
		}
		const target = file instanceof TFile ? file : null;
		const onUse = target ? (ref: UseRef, used: number) => void setUsed(app, target, ref, used) : undefined;
		// Preparar y elegir con clic derecho (1.10, paso 9a): en las propiedades de la nota.
		const onMark = target ? (ref: MarkRef, on: boolean) => void saveMark(app, target, ref, on) : undefined;
		const wrap = await renderStatblock(
			app,
			this.containerEl,
			layout,
			this.ctx.sourcePath,
			this.content,
			columns,
			onUse,
			false,
			(el) => linkifyElement(this.plugin, el),
			undefined,
			onMark,
		);
		if (target) this.addActions(wrap, target, hasBoxes(layout));
	}

	/**
	 * Botones bajo el statblock: Editar (abre el formulario) y Copiar a nuevo statblock. En Live Preview,
	 * un clic en el bloque entraría a editar su código: se para el evento. En un statblock incrustado en
	 * otra nota ni en la vista previa flotante no se ven (CSS: `.internal-embed` y `.hover-popover`).
	 */
	private addActions(wrap: HTMLElement, file: TFile, withReset: boolean): void {
		const bar = wrap.createDiv("strakes-statblock-actions");
		const button = (icon: string, label: string, run: (e: MouseEvent, b: HTMLElement) => void) => actionButton(bar, icon, label, run);
		// El formulario sustituye a la nota en su pestaña (con Ctrl+clic, como en Obsidian, va a otra). Si el
		// statblock está incrustado en otra nota o en una vista previa flotante, se abre en una pestaña nueva.
		button("pencil", T("sbForm.edit"), (e, b) => void openStatblockEditor(this.plugin, file, Keymap.isModEvent(e) || noteLeaf(this.plugin, this.ctx.sourcePath, b) || "tab"));
		button("copy", T("sbForm.copyToNew"), () => void copyStatblock(this.plugin, file));
		// Vacía todas las casillas (p. ej. tras un descanso largo).
		if (withReset) button("rotate-ccw", T("sbForm.resetUses"), () => void resetUses(this.plugin.app, file));
	}
}

/**
 * Un botón de la barra de debajo de un statblock o un conjuro. En Live Preview, un clic en el bloque entraría a editar
 * su código: se para el evento.
 */
export function actionButton(bar: HTMLElement, icon: string, label: string, run: (e: MouseEvent, b: HTMLElement) => void): HTMLElement {
	const b = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
	setIcon(b, icon);
	b.addEventListener("mousedown", (e) => e.stopPropagation());
	b.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		run(e, b);
	});
	return b;
}

/**
 * La pestaña de la nota `sourcePath`, si es la que muestra el bloque del botón pulsado. Si está incrustado en otra nota
 * (la pestaña muestra otro archivo) o en una vista previa flotante, null: el formulario va a una pestaña nueva y no
 * sustituye a la otra nota (pedido del desarrollador).
 */
export function noteLeaf(plugin: StrakesTTRPG, sourcePath: string, button: HTMLElement): WorkspaceLeaf | null {
	// Fuera de la nota (incrustado en otra o en una vista previa flotante): pestaña nueva.
	if (button.closest(".internal-embed, .hover-popover, .markdown-embed")) return null;
	const { workspace } = plugin.app;
	const isNoteLeaf = (l: WorkspaceLeaf) => l.view instanceof FileView && l.view.file?.path === sourcePath;
	// La pestaña que contiene el botón pulsado. Antes se buscaba con el contenedor del bloque, y si Obsidian lo había
	// vuelto a dibujar ya no estaba en la pestaña: el formulario se abría en otra y, con «Abrir la nota», se acababa con
	// varias copias de la nota (visto el 2026-11-26).
	let found: WorkspaceLeaf | null = null;
	workspace.iterateAllLeaves((l) => {
		if (!found && isNoteLeaf(l) && l.view.containerEl.contains(button)) found = l;
	});
	if (found) return found;
	// Respaldo: el clic deja activa la pestaña donde está el botón; si muestra esta nota, es esa.
	const active = workspace.getMostRecentLeaf();
	return active && isNoteLeaf(active) ? active : null;
}
