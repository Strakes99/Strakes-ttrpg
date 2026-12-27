import { spellRowFor } from "../spells/layout";
import { noteHp } from "../initiative/combatantStatblock";
import { Component, PaneType, TFile, WorkspaceLeaf } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { ENTRY_SECTIONS, isStatblock, nameFromNote, readStatblock } from "./data";
import { buildForm, Stash } from "./form";
import { renderStatblock, statblockColumns } from "./render";
import { showsCurrentHp, templateFor } from "./template";
import { linkifyElement } from "../links/linkify";
import { statblockLayout } from "./layout";
import { applyUsed, isHpKey, readUsed, remapUsed, renameKeys, renameUsedKeys, replayUsed, UsedMove } from "./uses";
import { convertDraft, Draft, STATBLOCK_KEYS } from "./notes";
import { NoteFormView, openNoteForm } from "./NoteFormView";

export const VIEW_TYPE_STATBLOCK = "strakes-statblock-editor";

/** Los campos de un PJ que la vista previa enseña vacíos («Visible aunque esté vacío»), y el del formulario al que llevan. */
const PC_FIELDS: Record<string, string> = { level: "challenge", experience: "xp", attunement: "gear", hitDice: "classes" };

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

	/** Lo gastado y los PG con los que se dibujó la vista previa (`usedKey`), y si su plantilla enseña los PG. */
	private drawnUsed = "";
	private readsHp = false;

	constructor(leaf: WorkspaceLeaf, plugin: StrakesTTRPG) {
		super(leaf, plugin);
	}

	async onOpen(): Promise<void> {
		await super.onOpen();
		// La vista previa, al día con el tracker y con la hoja (1.11, punto 5.4): las casillas llegan por el bloque de la nota;
		// los PG de un combatiente sin nombre propio, solo por el combate.
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				if (file === this.file) void this.followUsed();
			}),
		);
		this.registerEvent(
			this.plugin.events.on("combat", () => {
				if (this.readsHp) void this.followUsed();
			}),
		);
	}

	/** Lo gastado y, si la plantilla los enseña, los PG: con lo que cambia la vista previa sin cambiar el formulario. */
	private usedKey(path: string, used: ReadonlyMap<string, number>): string {
		return JSON.stringify([[...used].filter(([k]) => !isHpKey(k)), this.readsHp ? (noteHp(this.plugin, path, used) ?? null) : null]);
	}

	/** Vuelve a dibujar la vista previa si cambiaron; con la pestaña oculta, al mostrarla. */
	private async followUsed(): Promise<void> {
		const { file } = this;
		if (!file) return;
		const used = await readUsed(this.app, file).catch(() => null);
		if (!used || file !== this.file || this.usedKey(file.path, used) === this.drawnUsed) return;
		if (this.previewEl.clientWidth > 0) this.schedulePreview();
		else this.stale = true;
	}

	getViewType(): string {
		return VIEW_TYPE_STATBLOCK;
	}

	protected isKind(fm: unknown): boolean {
		return isStatblock(fm);
	}

	getDisplayText(): string {
		return this.file ? T("sbForm.tabTitle", { name: this.file.basename }) : T("sbForm.tabTitleEmpty");
	}

	getIcon(): string {
		return "scroll-text";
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

	protected async replayUsed(moves: readonly UsedMove[], back: boolean): Promise<void> {
		if (this.file) await replayUsed(this.app, this.file, moves, back);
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
		try {
			await renameUsedKeys(this.app, this.file, keys);
		} catch (e) {
			// Siguen pendientes.
			this.pendingKeys = keys;
			throw e;
		}
	}

	protected buildForm(): void {
		buildForm(this.formEl, {
			plugin: this.plugin,
			draft: this.draft,
			file: this.file,
			fallbackName: this.fallbackName(),
			changed: () => this.onFormChange(),
			rerender: () => this.renderAll(),
			remapUsed: (list, move, spell) => {
				const file = this.file;
				if (file) void this.trackUsed(this.flushKeys().then(() => remapUsed(this.app, file, list, move, spell))).then(() => this.schedulePreview());
			},
			openSections: this.openSections,
			stashed: this.stashed,
		});
	}

	/**
	 * Los títulos de las secciones de entradas llevan a la primera que se ve debajo (su introducción, si la tiene; 1.11, paso
	 * 6b; desde el 11c.3h, al principio de «Entradas», que se queda para las vacías); y los campos de la plantilla que van al
	 * mismo campo del formulario con otro nombre (paso 7), a él.
	 */
	protected focusCandidates(target: string): string[] {
		const parts = target.split(":");
		const candidates = super.focusCandidates(target);
		if (parts[0] === "entry") candidates.push("section:entries");
		if (target === "typeBase") candidates.unshift("type");
		if (target === "damageImmunities") candidates.unshift("immunities");
		if (target === "cr") candidates.unshift("challenge");
		const own = this.draft?.pc === true ? PC_FIELDS[target] : undefined;
		if (own) candidates.unshift(own);
		if (parts[0] === "section") candidates.push(...this.firstEntryOf(target));
		if (parts[0] === "section" && ([...ENTRY_SECTIONS, "loose"] as string[]).includes(parts[1])) candidates.push("section:entries");
		if (parts[0] === "spell") candidates.push("section:spellcasting");
		if (parts[0] === "ability") candidates.push("section:abilities");
		return candidates;
	}

	/** El destino de lo primero que hay en la vista previa bajo el título de una sección. */
	private firstEntryOf(title: string): string[] {
		const section = this.previewEl?.querySelector(`[data-sb-target="${title}"]`)?.closest(".strakes-stat-section");
		const targets = Array.from(section?.querySelectorAll("[data-sb-target]") ?? [], (x) => x.getAttribute("data-sb-target") ?? "");
		return targets.filter((x) => x && !x.startsWith("section:")).slice(0, 1);
	}

	protected async preparePreview(): Promise<(el: HTMLElement, component: Component) => Promise<unknown>> {
		const path = this.file?.path ?? "";
		const s = this.plugin.settings;
		const sb = readStatblock(this.draft, this.fallbackName());
		const used = this.file ? await readUsed(this.app, this.file) : new Map<string, number>();
		applyUsed(sb, this.pendingKeys.size ? renameKeys(used, this.pendingKeys) : used);
		const template = templateFor(s, sb.layout);
		this.readsHp = showsCurrentHp(template.blocks);
		this.drawnUsed = this.usedKey(path, used);
		const layout = statblockLayout(sb, { template, catalog: s, spellRow: spellRowFor(this.plugin.spells, s), hpNow: noteHp(this.plugin, path, used) });
		const columns = statblockColumns(sb, template.columns);
		return async (el, component) => {
			this.fit = { columns, ...(template.appearance?.columnWidth !== undefined ? { columnWidth: template.appearance.columnWidth } : {}) };
			await renderStatblock(this.app, el, layout, path, component, columns, undefined, true, (x) => linkifyElement(this.plugin, x));
		};
	}
}

/** Abre el formulario de una nota de statblock (ver `openNoteForm`). */
export async function openStatblockEditor(plugin: StrakesTTRPG, file: TFile, where: WorkspaceLeaf | PaneType | boolean = "tab"): Promise<void> {
	await openNoteForm(plugin, VIEW_TYPE_STATBLOCK, file, where);
}
