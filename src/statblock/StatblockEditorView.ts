import { spellRowFor } from "../spells/layout";
import { Component, PaneType, TFile, WorkspaceLeaf } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { Columns, ENTRY_SECTIONS, nameFromNote, readStatblock } from "./data";
import { buildForm, Stash } from "./form";
import { renderStatblock, statblockColumns } from "./render";
import { addPreviewWidthActions, fitPreviewWidth } from "./previewWidth";
import { templateFor } from "./template";
import { linkifyElement } from "../links/linkify";
import { statblockLayout } from "./layout";
import { applyUsed, readUsed, remapUsed, renameKeys, renameUsedKeys, setUsedBody } from "./uses";
import { convertDraft, Draft, STATBLOCK_KEYS } from "./notes";
import { NoteFormView, openNoteForm } from "./NoteFormView";

export const VIEW_TYPE_STATBLOCK = "strakes-statblock-editor";

/**
 * Pestaña del formulario de un statblock (1.4, §10.2). Lo común (borrador, guardado, deshacer, vista previa, clics de la
 * vista previa) está en `NoteFormView`; aquí, el formulario (`form.ts`), la vista previa con lo gastado y el paso de las
 * notas de antes de la 1.6 (`pendingKeys`).
 */
export class StatblockEditorView extends NoteFormView {
	protected readonly keys = STATBLOCK_KEYS;
	protected readonly kindKey = "statblock";
	/**
	 * Una nota de antes de la 1.6 (paso 6): el borrador ya tiene sus entradas en `entries` (`convertEntries`), pero la
	 * nota y lo gastado aún no. Las claves de lo gastado de antes y las nuevas; se cambian en la nota antes de guardar.
	 */
	private pendingKeys: ReadonlyMap<string, string> = new Map();
	/** Ataques y salvaciones quitados con el selector de una entrada (ver `FormContext.stashed`). */
	private stashed = new WeakMap<object, Stash>();
	/** Las columnas y el ancho de columna de lo dibujado en la vista previa, para `fitPreview`. */
	private fit: { columns: Columns; columnWidth?: number } | null = null;
	/** Marca el botón de ancho activo (`addPreviewWidthActions`). */
	private syncWidthButtons: (() => void) | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: StrakesTTRPG) {
		super(leaf, plugin);
	}

	getViewType(): string {
		return VIEW_TYPE_STATBLOCK;
	}

	getDisplayText(): string {
		return this.file ? T("sbForm.tabTitle", { name: this.file.basename }) : T("sbForm.tabTitleEmpty");
	}

	getIcon(): string {
		return "scroll-text";
	}

	async onOpen(): Promise<void> {
		await super.onOpen();
		// Al lado de «Abrir la nota»: una columna a todo el ancho y todas las columnas, para todos (un ajuste).
		this.syncWidthButtons = addPreviewWidthActions(this, this.plugin, () => this.fitPreview());
		const side = this.previewEl.parentElement;
		if (side) {
			const observer = new ResizeObserver(() => this.fitPreview());
			observer.observe(side);
			this.register(() => observer.disconnect());
		}
		this.fitPreview();
	}

	/** El ancho de la vista previa (`fitPreviewWidth`): el de la nota o el de los botones de la barra. */
	private fitPreview(): void {
		this.syncWidthButtons?.();
		const el = this.previewEl.querySelector<HTMLElement>(".strakes-statblock");
		if (el && this.fit) fitPreviewWidth(el, this.previewEl.clientWidth, this.fit, this.plugin.settings.statblockPreviewWidth);
	}

	protected fallbackName(): string {
		const s = this.plugin.settings;
		return this.file ? nameFromNote(this.file.basename, [s.statblockPrefix, s.pcPrefix], s.statblockSuffix) : "";
	}

	protected prepare(draft: Draft, loading: boolean): void {
		const keys = convertDraft(draft, this.plugin.settings);
		if (loading) this.pendingKeys = keys;
	}

	protected onReset(): void {
		this.stashed = new WeakMap();
	}

	protected async writeUsed(body: string): Promise<void> {
		if (this.file) await setUsedBody(this.app, this.file, body);
	}

	protected async beforeWrite(): Promise<void> {
		await this.flushKeys();
	}

	/** Lo gastado de una nota de antes de la 1.6, con las claves de `entries` (ver `pendingKeys`). */
	private async flushKeys(): Promise<void> {
		if (!this.file || !this.pendingKeys.size) return;
		const keys = this.pendingKeys;
		this.pendingKeys = new Map();
		// Ya cambiadas, la nota tiene que pasar a `entries` aunque el borrador vuelva a ser el de antes.
		this.forgetSaved();
		await renameUsedKeys(this.app, this.file, keys);
	}

	protected buildForm(): void {
		buildForm(this.formEl, {
			plugin: this.plugin,
			draft: this.draft,
			file: this.file,
			fallbackName: this.fallbackName(),
			changed: () => this.onFormChange(),
			rerender: () => this.renderAll(),
			remapUsed: (list, move) => {
				const file = this.file;
				if (file) void this.trackUsed(this.flushKeys().then(() => remapUsed(this.app, file, list, move))).then(() => this.schedulePreview());
			},
			openSections: this.openSections,
			stashed: this.stashed,
		});
	}

	/**
	 * Los títulos de las secciones de entradas llevan a «Entradas»; los de las legendarias y de guarida, a su sección; y
	 * los campos de la plantilla que van al mismo campo del formulario (paso 7), a él.
	 */
	protected focusCandidates(target: string): string[] {
		const parts = target.split(":");
		const candidates = super.focusCandidates(target);
		if (parts[0] === "entry") candidates.push("section:entries");
		if (target === "typeBase") candidates.unshift("type");
		if (target === "damageImmunities") candidates.unshift("immunities");
		if (target === "section:legendary_actions" || target === "section:lair_actions") candidates.push("section:legendary");
		else if (parts[0] === "section" && ([...ENTRY_SECTIONS, "loose"] as string[]).includes(parts[1])) candidates.push("section:entries");
		if (parts[0] === "spell") candidates.push("section:spellcasting");
		if (parts[0] === "ability") candidates.push("section:abilities");
		return candidates;
	}

	protected async preparePreview(): Promise<(el: HTMLElement, component: Component) => Promise<unknown>> {
		const path = this.file?.path ?? "";
		const s = this.plugin.settings;
		const sb = readStatblock(this.draft, this.fallbackName());
		const used = this.file ? await readUsed(this.app, this.file) : new Map<string, number>();
		applyUsed(sb, this.pendingKeys.size ? renameKeys(used, this.pendingKeys) : used);
		const template = templateFor(s, sb.layout);
		const layout = statblockLayout(sb, { template, catalog: s, spellRow: spellRowFor(this.plugin.spells) });
		const columns = statblockColumns(sb, template.columns);
		return async (el, component) => {
			await renderStatblock(this.app, el, layout, path, component, columns, undefined, true, (x) => linkifyElement(this.plugin, x));
			this.fit = { columns, ...(template.appearance?.columnWidth !== undefined ? { columnWidth: template.appearance.columnWidth } : {}) };
			this.fitPreview();
		};
	}
}

/** Abre el formulario de una nota de statblock (ver `openNoteForm`). */
export async function openStatblockEditor(plugin: StrakesTTRPG, file: TFile, where: WorkspaceLeaf | PaneType | boolean = "tab"): Promise<void> {
	await openNoteForm(plugin, VIEW_TYPE_STATBLOCK, file, where);
}
