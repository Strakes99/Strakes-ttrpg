import { App, ButtonComponent, Component, DropdownComponent, ItemView, Modal, setIcon, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { T, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { notify } from "../ui/notify";
import { confirmDialog, modalFooter, promptText } from "../ui/modals";
import { StatblockPickerModal } from "../initiative/statblockPicker";
import { linkifyElement } from "../links/linkify";
import { statblockFrontmatter } from "./actions";
import { isStatblock, nameFromNote, readStatblock } from "./data";
import { statblockLayout } from "./layout";
import { notesWithLayout, renameLayout } from "./notes";
import { renderStatblock } from "./render";
import { applyUsed, readUsed } from "./uses";
import {
	allTemplates,
	Block,
	BUILTIN_TEMPLATE,
	copyTemplate,
	exportTemplate,
	FieldId,
	freeTemplateName,
	importTemplate,
	isBuiltinTemplate,
	newTemplate,
	SectionId,
	StatblockTemplate,
	templateFor,
} from "./template";

export const VIEW_TYPE_TEMPLATE_EDITOR = "strakes-template-editor";

type Tab = "blocks" | "general" | "appearance";
const TABS: [Tab, TranslationKey][] = [
	["blocks", "templateEditor.tabBlocks"],
	["general", "templateEditor.tabGeneral"],
	["appearance", "templateEditor.tabAppearance"],
];

/**
 * Un paso de deshacer: las plantillas del usuario y la general (JSON) y la plantilla elegida en ese momento (la que
 * se vuelve a elegir al deshacer o rehacer hasta ese paso).
 */
interface Step {
	data: string;
	selected: string;
}

/** La nota de la última vista previa (en esta sesión), para abrir el editor sin un statblock delante. */
let lastPreview: string | null = null;

/**
 * El editor de plantillas (1.6, paso 5; maquetas aprobadas por el desarrollador el 2026-12-02, disposición B): una
 * pestaña propia con una barra arriba (la plantilla elegida y sus acciones: nueva, duplicar, renombrar, eliminar,
 * importar, exportar, deshacer y rehacer) y dos columnas: a la izquierda las pestañas «Bloques», «General» y
 * «Apariencia», y a la derecha la vista previa con un statblock de la bóveda.
 *
 * - **Plantillas de serie:** se ven, pero no se cambian, ni se renombran ni se eliminan; se duplican.
 * - **Guardado:** cada cambio va enseguida a los ajustes (`statblockTemplates`, `statblockTemplate`).
 * - **Deshacer y rehacer:** cada cambio es un paso (`Step`). Si se deshace un cambio de nombre, las notas vuelven a
 *   tener el anterior en `layout`, como al renombrar. Lo que se cambie fuera (la plantilla general, en los ajustes)
 *   no es un paso: pasa a formar parte del paso actual.
 * - **Renombrar** cambia `layout` en las notas que usaban el nombre anterior; **eliminar** no las toca: pasan a la
 *   general (decidido el 2026-12-02).
 * - **Importar y exportar** con el portapapeles: el JSON de la plantilla, sin su id.
 *
 * Paso 5a (2026-12-04): la barra, la vista previa y el árbol de bloques, de solo lectura; los cambios de bloques
 * llegan en el 5b, y las pestañas «General» y «Apariencia», en el 5c.
 */
export class TemplateEditorView extends ItemView {
	private selected: string = BUILTIN_TEMPLATE.id;
	private previewPath: string | null = null;
	private tab: Tab = "blocks";
	private history: Step[] = [];
	private historyIndex = -1;
	private toolbarEl!: HTMLElement;
	private sideEl!: HTMLElement;
	private previewHeadEl!: HTMLElement;
	private previewEl!: HTMLElement;
	private previewComponent: Component | null = null;
	private previewTimer: number | null = null;
	/** Cada dibujo de la vista previa lleva su número: uno que termina tarde no pisa a otro más nuevo. */
	private previewRun = 0;
	/** La vista previa no pudo leer la nota (al arrancar, la caché de Obsidian aún no la tiene): se repite al tenerla. */
	private previewPending = false;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: StrakesTTRPG,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_TEMPLATE_EDITOR;
	}

	getDisplayText(): string {
		return T("templateEditor.title");
	}

	getIcon(): string {
		return "layout-template";
	}

	getState(): Record<string, unknown> {
		return { template: this.selected, preview: this.previewPath };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const st = state && typeof state === "object" ? (state as { template?: unknown; preview?: unknown }) : {};
		if (typeof st.template === "string") this.selected = st.template;
		if (typeof st.preview === "string" || st.preview === null) this.previewPath = st.preview;
		if (this.previewPath) lastPreview = this.previewPath;
		this.select(this.selected);
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("strakes-tpl-editor");
		this.toolbarEl = this.contentEl.createDiv("strakes-tpl-toolbar");
		const body = this.contentEl.createDiv("strakes-tpl-body");
		this.sideEl = body.createDiv("strakes-tpl-side");
		const preview = body.createDiv("strakes-tpl-preview");
		this.previewHeadEl = preview.createDiv("strakes-tpl-preview-head");
		this.previewEl = preview.createDiv("strakes-tpl-preview-inner");
		this.history = [{ data: this.data(), selected: this.selected }];
		this.historyIndex = 0;

		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				if (file.path === this.previewPath) this.schedulePreview();
			}),
		);
		this.registerEvent(
			this.app.metadataCache.on("resolved", () => {
				if (this.previewPending) this.schedulePreview();
			}),
		);
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (oldPath !== this.previewPath) return;
				this.previewPath = lastPreview = file.path;
				this.app.workspace.requestSaveLayout();
				this.renderPreviewHead();
			}),
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (file.path !== this.previewPath) return;
				this.previewPath = null;
				if (lastPreview === file.path) lastPreview = null;
				this.app.workspace.requestSaveLayout();
				this.renderPreviewHead();
				this.schedulePreview();
			}),
		);
		this.registerEvent(this.plugin.events.on("settings", () => this.onSettings()));
		this.renderAll();
	}

	async onClose(): Promise<void> {
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		this.previewComponent?.unload();
	}

	// ------------------------------------------------------------ datos

	/** La plantilla elegida (si ya no existe, «D&D 2024»). */
	private template(): StatblockTemplate {
		return allTemplates(this.plugin.settings).find((t) => t.id === this.selected) ?? BUILTIN_TEMPLATE;
	}

	/** La plantilla elegida, si es del usuario (las de serie no se cambian). */
	private ownTemplate(): StatblockTemplate | undefined {
		return this.plugin.settings.statblockTemplates.find((t) => t.id === this.selected);
	}

	/** Lo que guarda un paso de deshacer. */
	private data(): string {
		const s = this.plugin.settings;
		return JSON.stringify({ templates: s.statblockTemplates, general: s.statblockTemplate });
	}

	/** Elige una plantilla (sin paso de deshacer). Una que ya no existe, «D&D 2024». */
	private select(id: string): void {
		this.selected = allTemplates(this.plugin.settings).some((t) => t.id === id) ? id : BUILTIN_TEMPLATE.id;
		const step = this.history[this.historyIndex];
		if (step) step.selected = this.selected;
		this.app.workspace.requestSaveLayout();
		this.renderAll();
	}

	/**
	 * Un cambio: lo aplica, elige `selected` (si se da), añade un paso de deshacer y guarda. Las vistas abiertas (los
	 * statblocks de las notas, el formulario, los ajustes) se enteran por el evento «settings».
	 */
	private async commit(apply: () => void, selected?: string): Promise<void> {
		apply();
		if (selected) this.selected = selected;
		this.history = this.history.slice(0, this.historyIndex + 1);
		this.history.push({ data: this.data(), selected: this.selected });
		this.historyIndex = this.history.length - 1;
		await this.saveSettings();
		this.app.workspace.requestSaveLayout();
		this.renderAll();
	}

	private async saveSettings(): Promise<void> {
		await this.plugin.saveSettings();
		this.plugin.events.trigger("settings");
	}

	/** Un cambio de fuera (la plantilla general, en los ajustes): forma parte del paso actual, no es uno nuevo. */
	private onSettings(): void {
		const step = this.history[this.historyIndex];
		if (step && step.data !== this.data()) step.data = this.data();
		if (!allTemplates(this.plugin.settings).some((t) => t.id === this.selected)) this.selected = BUILTIN_TEMPLATE.id;
		this.renderAll();
	}

	/**
	 * Deshacer o rehacer hasta el paso `to`. Las plantillas que cambian de nombre al volver lo cambian también en las
	 * notas (como al renombrar).
	 */
	private async goTo(to: number): Promise<void> {
		if (to < 0 || to >= this.history.length || to === this.historyIndex) return;
		const s = this.plugin.settings;
		const step = this.history[to];
		const target = JSON.parse(step.data) as { templates: StatblockTemplate[]; general: string };
		const renames = target.templates.flatMap((t) => {
			const now = s.statblockTemplates.find((x) => x.id === t.id);
			return now && now.name !== t.name ? [[now.name, t.name] as const] : [];
		});
		this.historyIndex = to;
		s.statblockTemplates = target.templates;
		s.statblockTemplate = target.general;
		this.selected = allTemplates(s).some((t) => t.id === step.selected) ? step.selected : BUILTIN_TEMPLATE.id;
		await this.saveSettings();
		this.app.workspace.requestSaveLayout();
		this.renderAll();
		let count = 0;
		for (const [from, toName] of renames) count += await renameLayout(this.plugin, from, toName);
		if (count) notify(T("templateEditor.renamedNotes", { count }));
	}

	// ------------------------------------------------------------ acciones

	private async create(): Promise<void> {
		const t = newTemplate(this.plugin.settings, T("templateEditor.newName"));
		await this.commit(() => this.plugin.settings.statblockTemplates.push(t), t.id);
	}

	private async duplicate(): Promise<void> {
		const from = this.template();
		const t = copyTemplate(this.plugin.settings, from, T("templateEditor.copyName", { name: from.name }));
		await this.commit(() => this.plugin.settings.statblockTemplates.push(t), t.id);
	}

	/** Otro nombre (sin repetir el de otra plantilla: se le añade un número); las notas que lo usaban pasan al nuevo. */
	private async rename(): Promise<void> {
		const t = this.ownTemplate();
		if (!t) return;
		const value = await promptText(this.app, T("templateEditor.renameTitle"), { value: t.name, description: T("templateEditor.renameDesc") });
		const wanted = value?.trim();
		if (!wanted || wanted === t.name) return;
		const old = t.name;
		const name = freeTemplateName(this.plugin.settings, wanted, t.id);
		await this.commit(() => (t.name = name));
		const count = await renameLayout(this.plugin, old, name);
		if (count) notify(T("templateEditor.renamedNotes", { count }));
	}

	/** Pide confirmación (con cuántas notas la usan: pasarán a la general). Si era la general, lo pasa a ser «D&D 2024». */
	private async remove(): Promise<void> {
		const t = this.ownTemplate();
		if (!t) return;
		const users = notesWithLayout(this.plugin, t.name).length;
		const message = users ? T("templateEditor.deleteConfirmUsed", { name: t.name, count: users }) : T("templateEditor.deleteConfirm", { name: t.name });
		if (!(await confirmDialog(this.app, T("templateEditor.deleteTitle"), message))) return;
		const s = this.plugin.settings;
		const list = s.statblockTemplates;
		const i = list.indexOf(t);
		if (i < 0) return;
		const next = list[i + 1] ?? list[i - 1] ?? BUILTIN_TEMPLATE;
		await this.commit(() => {
			list.splice(i, 1);
			if (s.statblockTemplate === t.id) s.statblockTemplate = BUILTIN_TEMPLATE.id;
		}, next.id);
	}

	private async exportToClipboard(): Promise<void> {
		const t = this.template();
		try {
			await navigator.clipboard.writeText(exportTemplate(t));
			notify(T("templateEditor.exported", { name: t.name }));
		} catch {
			notify(T("templateEditor.exportFailed"));
		}
	}

	private openImport(): void {
		new ImportModal(this.app, (json) => {
			const t = importTemplate(this.plugin.settings, json);
			if (!t) return false;
			void this.commit(() => this.plugin.settings.statblockTemplates.push(t), t.id).then(() => notify(T("templateEditor.imported", { name: t.name })));
			return true;
		}).open();
	}

	private pickPreview(): void {
		new StatblockPickerModal(this.app, this.plugin, (choice) => {
			this.previewPath = lastPreview = choice.file.path;
			this.app.workspace.requestSaveLayout();
			this.renderPreviewHead();
			this.schedulePreview();
		}).open();
	}

	/** Pasa a mostrar en la vista previa otra nota (al volver a abrir el editor desde un statblock). */
	setPreview(path: string): void {
		if (path === this.previewPath) return;
		this.previewPath = lastPreview = path;
		this.app.workspace.requestSaveLayout();
		this.renderPreviewHead();
		this.schedulePreview();
	}

	// ------------------------------------------------------------ dibujo

	private renderAll(): void {
		if (!this.toolbarEl) return;
		this.renderToolbar();
		this.renderSide();
		this.renderPreviewHead();
		this.schedulePreview();
	}

	private renderToolbar(): void {
		const bar = this.toolbarEl;
		bar.empty();
		const s = this.plugin.settings;
		const builtin = isBuiltinTemplate(this.selected);
		const dropdown = new DropdownComponent(bar);
		dropdown.selectEl.addClass("strakes-tpl-select");
		for (const t of allTemplates(s)) dropdown.addOption(t.id, t.name);
		dropdown.setValue(this.selected).onChange((id) => this.select(id));
		const icon = (name: string, label: string, run: () => unknown, disabled = false) => {
			const el = bar.createDiv({ cls: "clickable-icon strakes-tpl-icon", attr: { "aria-label": label, role: "button" } });
			setIcon(el, name);
			if (disabled) {
				el.addClass("is-disabled");
				el.setAttr("aria-disabled", "true");
			} else el.addEventListener("click", () => void run());
		};
		icon("plus", T("templateEditor.new"), () => this.create());
		icon("copy", T("templateEditor.duplicate"), () => this.duplicate());
		icon("pencil", T("templateEditor.rename"), () => this.rename(), builtin);
		icon("trash-2", T("templateEditor.delete"), () => this.remove(), builtin);
		new ButtonComponent(bar).setButtonText(T("templateEditor.import")).onClick(() => this.openImport());
		new ButtonComponent(bar).setButtonText(T("templateEditor.export")).onClick(() => void this.exportToClipboard());
		bar.createDiv("strakes-tpl-spacer");
		icon("undo-2", T("sbForm.undo"), () => this.goTo(this.historyIndex - 1), this.historyIndex <= 0);
		icon("redo-2", T("sbForm.redo"), () => this.goTo(this.historyIndex + 1), this.historyIndex >= this.history.length - 1);
	}

	private renderSide(): void {
		const side = this.sideEl;
		side.empty();
		const t = this.template();
		if (isBuiltinTemplate(t.id)) side.createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.builtinHint") });
		const tabs = side.createDiv("strakes-tpl-tabs");
		for (const [id, key] of TABS) {
			const b = tabs.createEl("button", { cls: id === this.tab ? "strakes-tpl-tab is-active" : "strakes-tpl-tab", text: T(key) });
			b.addEventListener("click", () => {
				this.tab = id;
				this.renderSide();
			});
		}
		const panel = side.createDiv("strakes-tpl-panel");
		if (this.tab === "blocks") {
			if (t.blocks.length) blockTree(panel, t.blocks);
			else panel.createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.noBlocks") });
		} else panel.createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.later") });
	}

	private renderPreviewHead(): void {
		const head = this.previewHeadEl;
		if (!head) return;
		head.empty();
		head.createSpan({ cls: "strakes-tpl-preview-label", text: T("templateEditor.preview") });
		const file = this.previewPath ? this.app.vault.getAbstractFileByPath(this.previewPath) : null;
		new ButtonComponent(head).setButtonText(file instanceof TFile ? file.basename : T("templateEditor.choosePreview")).onClick(() => this.pickPreview());
	}

	private schedulePreview(): void {
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		this.previewTimer = window.setTimeout(() => {
			this.previewTimer = null;
			void this.renderPreview();
		}, 100);
	}

	/** El statblock de la nota elegida con la plantilla elegida (y sus columnas, no las de la nota). */
	private async renderPreview(): Promise<void> {
		if (!this.previewEl) return;
		const run = ++this.previewRun;
		const s = this.plugin.settings;
		const file = this.previewPath ? this.app.vault.getAbstractFileByPath(this.previewPath) : null;
		const fm: unknown = file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const hint = (text: string) => {
			this.previewComponent?.unload();
			this.previewComponent = null;
			this.previewEl.empty();
			this.previewEl.createDiv({ cls: "strakes-tpl-hint", text });
		};
		this.previewPending = file instanceof TFile && !fm;
		if (!(file instanceof TFile)) return hint(T("templateEditor.noPreview"));
		if (!isStatblock(fm)) return hint(this.previewPending ? "" : T("templateEditor.notStatblock"));
		const sb = readStatblock(fm as Record<string, unknown>, nameFromNote(file.basename, s.statblockPrefix, s.statblockSuffix));
		if (!/^dnd5e(-|$)/i.test(sb.system)) return hint(T("statblock.unsupportedSystem", { system: sb.system }));
		applyUsed(sb, await readUsed(this.app, file));
		if (run !== this.previewRun) return;
		const template = this.template();
		const layout = statblockLayout(sb, { template, catalog: s });
		const component = new Component();
		component.load();
		const holder = createDiv();
		await renderStatblock(this.app, holder, layout, file.path, component, template.columns, undefined, false, (el) => linkifyElement(this.plugin, el));
		if (run !== this.previewRun) {
			component.unload();
			return;
		}
		const top = this.previewEl.parentElement?.scrollTop ?? 0;
		this.previewComponent?.unload();
		this.previewComponent = component;
		this.previewEl.empty();
		this.previewEl.appendChild(holder);
		if (this.previewEl.parentElement) this.previewEl.parentElement.scrollTop = top;
	}
}

/** Los campos con su nombre para el editor: el largo si lo tiene («Clase de Armadura»), si no, el corto. */
const FIELD_LABELS: Record<FieldId, TranslationKey> = {
	ac: "statblock.long.ac",
	initiative: "statblock.initiative",
	hp: "statblock.long.hp",
	pb: "statblock.long.pb",
	speed: "statblock.speed",
	size: "statblock.sizeField",
	saves: "statblock.long.saves",
	skills: "statblock.skills",
	vulnerabilities: "statblock.long.vulnerabilities",
	resistances: "statblock.long.resistances",
	immunities: "statblock.immunities",
	damageImmunities: "statblock.damageImmunities",
	conditionImmunities: "statblock.conditionImmunities",
	gear: "statblock.gear",
	senses: "statblock.senses",
	languages: "statblock.languages",
	challenge: "statblock.long.cr",
};

const sectionName = (id: SectionId) => T(`statblock.section.${id}` as TranslationKey);

/** El nombre de un bloque en el árbol: su tipo y lo que lo distingue («Propiedad · Clase de Armadura»). */
export function blockLabel(b: Block): string {
	const kind = T(`templateEditor.block.${b.type}` as TranslationKey);
	const detail = (text: string) => (text.trim() ? `${kind} · ${text.trim()}` : kind);
	switch (b.type) {
		case "grid":
			return detail(T("templateEditor.gridColumns", { count: b.columns }));
		case "property":
			return detail(b.label || T(FIELD_LABELS[b.field]));
		case "text":
			return detail(b.text.length > 40 ? `${b.text.slice(0, 40)}…` : b.text);
		case "section":
			return detail(b.label || sectionName(b.field));
		case "collapsible":
			return detail(b.title);
		case "entry":
			return detail(`${b.name} (${sectionName(b.section)})`);
		default:
			return kind;
	}
}

/** El árbol de bloques (paso 5a: de solo lectura). */
function blockTree(parent: HTMLElement, blocks: readonly Block[]): void {
	const list = parent.createEl("ul", { cls: "strakes-tpl-tree" });
	for (const b of blocks) {
		const item = list.createEl("li");
		item.createDiv({ cls: "strakes-tpl-block", text: blockLabel(b) });
		if ("blocks" in b && b.blocks.length) blockTree(item, b.blocks);
	}
}

/** «Importar»: un cuadro para pegar el JSON de una plantilla. `onImport` devuelve false si no es una plantilla. */
class ImportModal extends Modal {
	constructor(
		app: App,
		private onImport: (json: string) => boolean,
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(T("templateEditor.importTitle"));
		this.contentEl.createEl("p", { cls: "setting-item-description", text: T("templateEditor.importDesc") });
		const area = this.contentEl.createEl("textarea", { cls: "strakes-tpl-import", attr: { placeholder: T("templateEditor.importPlaceholder"), spellcheck: "false" } });
		const error = this.contentEl.createDiv({ cls: "strakes-tpl-import-error" });
		modalFooter(this)
			.addButton((b) => b.setButtonText(T("modals.cancel")).onClick(() => this.close()))
			.addButton((b) =>
				b
					.setButtonText(T("templateEditor.import"))
					.setCta()
					.onClick(() => {
						if (this.onImport(area.value)) this.close();
						else error.setText(T("templateEditor.importInvalid"));
					}),
			);
		window.setTimeout(() => area.focus(), 10);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/**
 * Abre el editor de plantillas (comando y botón de los ajustes). La vista previa, con la nota activa si es un
 * statblock (y la plantilla elegida, la suya); si no, la última de la sesión. Si el editor ya está abierto, lo trae al
 * frente (con la nota activa en la vista previa, si es un statblock).
 */
export async function openTemplateEditor(plugin: StrakesTTRPG): Promise<void> {
	const { workspace } = plugin.app;
	const active = workspace.getActiveFile();
	const fm = statblockFrontmatter(plugin, active);
	const existing = workspace.getLeavesOfType(VIEW_TYPE_TEMPLATE_EDITOR)[0];
	// Desde los ajustes: se cierran, para que se vea el editor (`app.setting` no es pública: si falta, quedan abiertos).
	(plugin.app as unknown as { setting?: { close?: () => void } }).setting?.close?.();
	if (existing) {
		if (fm && active && existing.view instanceof TemplateEditorView) existing.view.setPreview(active.path);
		await workspace.revealLeaf(existing);
		return;
	}
	const last = lastPreview && plugin.app.vault.getAbstractFileByPath(lastPreview) instanceof TFile ? lastPreview : null;
	const preview = fm && active ? active.path : last;
	const layout = fm && typeof fm.layout === "string" ? fm.layout : undefined;
	const leaf = workspace.getLeaf("tab");
	await leaf.setViewState({ type: VIEW_TYPE_TEMPLATE_EDITOR, state: { template: templateFor(plugin.settings, layout).id, preview }, active: true });
	await workspace.revealLeaf(leaf);
}
