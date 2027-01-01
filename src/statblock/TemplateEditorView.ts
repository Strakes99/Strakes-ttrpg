import { App, ButtonComponent, Component, DropdownComponent, ItemView, Menu, Modal, setIcon, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { noteHp } from "../initiative/combatantStatblock";
import { T, TC, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { notify } from "../ui/notify";
import { confirmDialog, modalFooter, promptText } from "../ui/modals";
import { StatblockPickerModal } from "../initiative/statblockPicker";
import { linkifyElement } from "../links/linkify";
import { followNoteLinks } from "../links/noteLinks";
import { statblockFrontmatter } from "./actions";
import { isStatblock, nameFromNote, readStatblock } from "./data";
import { isSpell, readSpell } from "../spells/data";
import { spellLayout, spellRowFor } from "../spells/layout";
import { spellChoices } from "../spells/notes";
import { LabelValue, plainTags, StatblockLayout, statblockLayout } from "./layout";
import { notesWithLayout, renameLayout } from "./notes";
import { renderStatblock } from "./render";
import { addFollowAction, onResize, syncHistoryButtons } from "./previewActions";
import { addPreviewWidthActions, fitPreviewWidth } from "./previewWidth";
import { applyUsed, readUsed } from "./uses";
import {
	allSpellTemplates,
	allTemplates,
	AnyFieldId,
	Block,
	BUILTIN_TEMPLATE,
	copyTemplate,
	everyTemplate,
	exportTemplate,
	freeTemplateName,
	importTemplate,
	inGrid,
	isBuiltinTemplate,
	isOriginSection,
	isPcField,
	newTemplate,
	SPELL_TEMPLATE_2024,
	spellTemplateFor,
	StatblockTemplate,
	templateFor,
	TemplateKind,
	templateKind,
	templatesOfKind,
} from "./template";
import {
	blockAt,
	BLOCK_ICONS,
	BlockType,
	ContainerType,
	duplicateBlock,
	findPath,
	insertBlock,
	isContainer,
	isPrefix,
	listAt,
	moveBlock,
	newBlock,
	Path,
	removeBlock,
	sectionToEntries,
	shiftBlock,
	unwrapBlock,
	usedFields,
	usedSections,
	wrapBlock,
} from "./templateEdit";
import { FIELD_LABELS, pcTag, renderBlockOptions, sectionName } from "./templateOptions";
import { LookContext, renderAppearance, renderEntries, renderGeneral } from "./templateLook";
import { keepScroll } from "../ui/keepScroll";
import { revealAndFlash } from "../ui/reveal";
import { HistoryOwner, registerHistoryKeys } from "../ui/history";
import { holdFocus } from "../ui/typing";
import { addSplitHandle } from "../ui/splitHandle";
import { SplitWindow } from "../ui/splitWindow";
import { showMenu } from "../ui/menu";
import { clearColorCache, LookMeasured, lookGroupAt, measureDefaultLook, textElementAt } from "./lookPick";

export const VIEW_TYPE_TEMPLATE_EDITOR = "strakes-template-editor";

type Tab = "blocks" | "general" | "entries" | "appearance";
const TABS: [Tab, TranslationKey][] = [
	["general", "templateEditor.tabGeneral"],
	// «Entradas» (1.10, paso 11c.3i2; aprobada el 2026-12-17), solo en las de statblock; tras General desde la primera prueba.
	["entries", "templateEditor.tabEntries"],
	["blocks", "templateEditor.tabBlocks"],
	["appearance", "templateEditor.tabAppearance"],
];

/**
 * «Añadir bloque», por grupos (aprobado con las maquetas el 2026-12-02). En una plantilla de conjuro (1.8, paso 4;
 * maqueta final de conjuros, 5.3), sus bloques y sin los de statblock (características, secciones, entradas y línea de tipo).
 */
const ADD_GROUPS: Record<TemplateKind, [TranslationKey, BlockType[]][]> = {
	statblock: [
		["templateEditor.addStructure", ["group", "inline", "grid", "collapsible"]],
		["templateEditor.addText", ["title", "subtitle", "text", "compound", "line", "vline", "space"]],
		["templateEditor.addData", ["property", "abilities", "abilitySkills", "section", "entry", "spellTable", "weaponTable"]],
	],
	spell: [
		["templateEditor.addStructure", ["group", "grid", "inline", "collapsible", "line", "vline", "space"]],
		["templateEditor.addText", ["text", "compound"]],
		["templateEditor.addData", ["title", "levelLine", "property", "description", "higherLevel"]],
	],
};
/** Cuántos pasos de deshacer se guardan (como en los mapas y los encuentros): cada uno lleva todas las plantillas. */
const HISTORY_LIMIT = 100;
/** «Meter en…» del menú de un bloque. */
const WRAPS: ContainerType[] = ["group", "inline", "grid", "collapsible"];

/** Dónde se suelta un bloque arrastrado: delante o detrás de otro, o dentro de un contenedor. */
type DropZone = "before" | "after" | "inside";

/**
 * Un paso de deshacer: las plantillas del usuario y la general (JSON) y la plantilla elegida en ese momento (la que
 * se vuelve a elegir al deshacer o rehacer hasta ese paso).
 */
interface Step {
	data: string;
	selected: string;
	/** El paso cambió la plantilla general desde el editor (al eliminar la que lo era). */
	general?: boolean;
}

/**
 * La nota de la última vista previa de cada tipo (en esta sesión), para abrir el editor sin un statblock (o un
 * conjuro) delante.
 */
const lastPreview: Record<TemplateKind, string | null> = { statblock: null, spell: null };

/**
 * El editor de plantillas (1.6, paso 5; maquetas aprobadas por el desarrollador el 2026-12-02, disposición B): una
 * pestaña propia con una barra arriba (la plantilla elegida y sus acciones: nueva, duplicar, renombrar, eliminar,
 * importar, exportar, deshacer y rehacer) y dos columnas: a la izquierda las pestañas «Bloques», «General» y
 * «Apariencia», y a la derecha la vista previa con un statblock de la bóveda.
 *
 * - **Plantillas de serie:** se ven (también las opciones de sus bloques), pero no se cambian, ni se renombran ni se
 *   eliminan; se duplican.
 * - **Guardado:** cada cambio va enseguida a los ajustes (`statblockTemplates`, `statblockTemplate`). Lo que se
 *   escribe en un campo de texto se ve al momento en la vista previa y se guarda al salir del campo.
 * - **Deshacer y rehacer:** cada cambio es un paso (`Step`). Si se deshace un cambio de nombre, las notas vuelven a
 *   tener el anterior en `layout`, como al renombrar. Lo que se cambie fuera (la plantilla general, en los ajustes)
 *   no es un paso: pasa a formar parte del paso actual.
 * - **Renombrar** cambia `layout` en las notas que usaban el nombre anterior; **eliminar** no las toca: pasan a la
 *   general (decidido el 2026-12-02).
 * - **Importar y exportar** con un cuadro de texto: el JSON de la plantilla, sin su id.
 * - **Bloques** (paso 5b): el árbol, con un asa para arrastrar cada bloque (delante o detrás de otro, o dentro de un
 *   contenedor) y su menú (duplicar, subir, bajar, meter en un contenedor, sacar y eliminar); al pulsar uno, sus
 *   opciones debajo (`templateOptions.ts`). «Añadir bloque» lo pone dentro del contenedor elegido, detrás del bloque
 *   elegido o al final. Un clic en la vista previa elige el bloque que dibujó esa parte.
 *
 * - **General y Apariencia** (paso 5c, `templateLook.ts`): columnas, metros, pies y etiquetas largas; fuentes, tamaños,
 *   colores, marco, medidas y otros, todo «Del tema» por defecto.
 * - **Tipos de plantilla** (1.8, paso 4; maqueta final de conjuros, 5.1): cada plantilla es de statblock o de conjuro.
 *   La lista las agrupa por tipo; ＋ pregunta el tipo; la vista previa usa una nota del tipo de la plantilla (cada tipo
 *   recuerda la suya); «Añadir bloque», los campos y la Apariencia son los del tipo; cada tipo tiene su plantilla por
 *   defecto (la de conjuros, en la página Conjuros de los ajustes).
 * - **Las opciones en otra ventana** (1.11, paso 6b.2; `SplitWindow`, como los formularios): la barra de arriba y el panel
 *   pasan a ella y aquí queda la vista previa, con el botón de su nota.
 */
export class TemplateEditorView extends ItemView implements HistoryOwner {
	private selected: string = BUILTIN_TEMPLATE.id;
	/** La nota de la vista previa de cada tipo de plantilla. */
	private previewPaths: Record<TemplateKind, string | null> = { statblock: null, spell: null };
	private tab: Tab = "blocks";
	private history: Step[] = [];
	private historyIndex = -1;
	private toolbarEl!: HTMLElement;
	private split?: SplitWindow;
	/** Deshacer y rehacer, en la cabecera (T9, 11c.3j2). */
	private undoButton!: HTMLElement;
	private redoButton!: HTMLElement;
	private sideEl!: HTMLElement;
	private previewHeadEl!: HTMLElement;
	private previewEl!: HTMLElement;
	private previewComponent: Component | null = null;
	private previewTimer: number | null = null;
	/** La barra de anchos del bloque elegido, que sigue a la vista previa (1.11, paso 4c). */
	private onDrawn: (() => void) | null = null;
	/** Cada dibujo de la vista previa lleva su número: uno que termina tarde no pisa a otro más nuevo. */
	private previewRun = 0;
	/** La vista previa no pudo leer la nota (al arrancar, la caché de Obsidian aún no la tiene): se repite al tenerla. */
	private previewPending = false;
	/** La maqueta de la vista previa (los nombres de sus entradas, para el bloque «entrada»). */
	private previewLayout: StatblockLayout | null = null;
	/** Los valores de la vista previa (también de un conjuro) y su nombre, para «Campo» (paso 11c.3i3c). */
	private previewValues: Partial<Record<AnyFieldId, LabelValue>> | null = null;
	private previewName = "";
	/** Marca el botón de ancho activo (`addPreviewWidthActions`). */
	private syncWidthButtons: (() => void) | null = null;
	/** El bloque elegido en el árbol (el mismo objeto que el de la plantilla). */
	private block: Block | null = null;
	/** Lo que dibujó cada bloque en la vista previa, y al revés. */
	private blockEls = new Map<Block, HTMLElement[]>();
	private elBlocks = new WeakMap<HTMLElement, Block>();
	/** El bloque que ir a ver en la vista previa cuando se dibuje (uno nuevo, aún sin dibujar; 11c.3j5). */
	private revealPending: Block | null = null;
	/** El camino del bloque que se está arrastrando. */
	private dragging: Path | null = null;
	/** Los grupos abiertos de la pestaña «Apariencia». */
	private lookOpen = new Set<string>();
	/** Lo que se ve en la vista previa, para «General» y «Apariencia» (1.8, paso 7b; `measureLook`). */
	private lookMeasured: LookMeasured | undefined;
	/**
	 * De qué se midió `lookMeasured` (la plantilla y la nota): se mide al elegir una u otra y al cambiar de tema, no en
	 * cada cambio (1.10, paso 11c.3e, R2 y E10: con E1, lo de por defecto es fijo).
	 */
	private measuredFor: string | null = null;
	/** Los eventos «settings» que lanza el propio editor no lo vuelven a dibujar (se perdería el campo que se escribe). */
	private ownTrigger = false;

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
		return { template: this.selected, preview: this.previewPaths.statblock, spellPreview: this.previewPaths.spell };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const st = state && typeof state === "object" ? (state as { template?: unknown; preview?: unknown; spellPreview?: unknown }) : {};
		if (typeof st.template === "string") this.selected = st.template;
		const read = (kind: TemplateKind, v: unknown) => {
			if (typeof v !== "string" && v !== null) return;
			this.previewPaths[kind] = v;
			if (v) lastPreview[kind] = v;
		};
		read("statblock", st.preview);
		read("spell", st.spellPreview);
		this.select(this.selected);
		await super.setState(state, result);
	}

	/** La nota de la vista previa de la plantilla elegida (la de su tipo). */
	private get previewPath(): string | null {
		return this.previewPaths[this.kind()];
	}

	/** Cambia la nota de la vista previa de un tipo (y la última de la sesión). */
	private setPreviewPath(kind: TemplateKind, path: string | null): void {
		this.previewPaths[kind] = path;
		if (path) lastPreview[kind] = path;
		else if (lastPreview[kind] && !this.app.vault.getAbstractFileByPath(lastPreview[kind])) lastPreview[kind] = null;
		this.app.workspace.requestSaveLayout();
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("strakes-tpl-editor");
		this.toolbarEl = this.contentEl.createDiv("strakes-tpl-toolbar");
		const body = this.contentEl.createDiv("strakes-tpl-body");
		this.sideEl = body.createDiv("strakes-tpl-side");
		const preview = body.createDiv("strakes-tpl-preview");
		this.previewHeadEl = preview.createDiv("strakes-tpl-preview-head");
		this.previewEl = preview.createDiv("strakes-tpl-preview-inner markdown-rendered");
		followNoteLinks(this.app, this.previewEl, () => this.previewPath ?? "");
		this.split = new SplitWindow(this, this.plugin, {
			parts: [
				{ el: this.toolbarEl, row: this.contentEl },
				{ el: this.sideEl, row: body },
			],
			title: () => this.getDisplayText(),
			out: "templateEditor.optionsOut",
			back: "templateEditor.optionsBack",
			moved: () => {
				void this.saveTyped();
				this.renderAll();
			},
		});
		// La línea entre el panel y la vista previa, la misma que en los formularios (paso 11c.3f).
		addSplitHandle(this, this.plugin, body, this.sideEl);
		// La cabecera, como en los formularios (F22; T9, 11c.3j2): En otra ventana, Columnas, Ancho completo, Seguir al bloque (11c.3j5),
		// Deshacer y Rehacer. `addAction` pone cada botón delante de los anteriores: van al revés.
		this.redoButton = this.addAction("redo-2", T("sbForm.redo"), () => this.stepHistory(false));
		this.undoButton = this.addAction("undo-2", T("sbForm.undo"), () => this.stepHistory(true));
		for (const b of [this.undoButton, this.redoButton]) b.addClass("strakes-history-action");
		// El mismo ajuste que «Seguir al campo» de los formularios (como los botones de ancho, uno para todos).
		addFollowAction(this, this.plugin, "templateEditor.followBlock", "templateEditor.unfollowBlock");
		// Como en el formulario (1.10): la vista previa con el ancho de la nota o el de los botones (el mismo ajuste).
		this.syncWidthButtons = addPreviewWidthActions(this, this.plugin, () => this.fitPreview());
		this.split.addButton();
		onResize(this, preview, () => this.fitPreview());
		registerHistoryKeys(this.plugin, this);
		this.history = [{ data: this.data(), selected: this.selected }];
		this.historyIndex = 0;

		// Clic en una parte de la vista previa: elige el bloque que la dibujó (los enlaces se siguen abriendo). Con
		// «Apariencia» abierta (1.8, paso 7b), abre el grupo del estilo de lo pulsado (`lookPick.ts`).
		this.registerDomEvent(this.previewEl, "click", (evt) => {
			const node = evt.target as Node | null;
			let el = node?.instanceOf(HTMLElement) ? node : null;
			// Los enlaces del equipo (`strakes-note-link`) sí llevan a su bloque o a su estilo (W10 revisada; Ctrl+clic los abre).
			if (!el || el.closest("a:not(.strakes-note-link)")) return;
			if (this.tab === "appearance") {
				const root = this.previewEl.querySelector(".strakes-statblock");
				const textEl = textElementAt(this.previewEl.doc, evt.clientX, evt.clientY);
				const group = root ? lookGroupAt(textEl ?? el, root, !!textEl, { x: evt.clientX, y: evt.clientY }) : null;
				if (group) {
					this.split?.toFront();
					this.openLookGroup(group);
				}
				return;
			}
			for (; el && el !== this.previewEl; el = el.parentElement) {
				const b = this.elBlocks.get(el);
				if (b) {
					this.split?.toFront();
					this.selectBlock(b, true);
					return;
				}
			}
		});
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				if (file.path === this.previewPath) this.schedulePreview();
			}),
		);
		// La nota de la vista previa de cada tipo sigue a su archivo al renombrarlo y se olvida al borrarlo.
		const kinds: TemplateKind[] = ["statblock", "spell"];
		this.registerEvent(
			this.app.metadataCache.on("resolved", () => {
				if (this.previewPending) this.schedulePreview();
			}),
		);
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				for (const kind of kinds) if (oldPath === this.previewPaths[kind]) this.setPreviewPath(kind, file.path);
				this.renderPreviewHead();
			}),
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				const gone = kinds.filter((kind) => file.path === this.previewPaths[kind]);
				if (!gone.length) return;
				for (const kind of gone) {
					if (lastPreview[kind] === file.path) lastPreview[kind] = null;
					this.setPreviewPath(kind, null);
				}
				this.renderPreviewHead();
				this.schedulePreview();
			}),
		);
		this.registerEvent(this.plugin.events.on("settings", () => this.onSettings()));
		// Otro tema o el modo claro u oscuro (R2): se vuelve a medir, con los colores calculados de nuevo.
		this.registerEvent(
			this.app.workspace.on("css-change", () => {
				clearColorCache();
				this.measuredFor = null;
				this.schedulePreview();
			}),
		);
		this.renderAll();
	}

	/** Ctrl+Z y Ctrl+Y (`ui/history.ts`). */
	stepHistory(back: boolean): void {
		// Lo que se está escribiendo en la otra ventana es el último paso (revisión de la 1.11, R2).
		void this.saveTyped().then(() => this.goTo(this.historyIndex + (back ? -1 : 1)));
	}

	/** Lo escrito en un campo que aún no se guardó (se cerró la pestaña, o la ventana de las opciones, sin salir de él). */
	private async saveTyped(): Promise<void> {
		if (this.history[this.historyIndex]?.data !== this.data()) await this.commit(() => {}, { redraw: false });
	}

	async onClose(): Promise<void> {
		this.split?.dispose();
		await this.saveTyped();
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		// Una vista previa que aún se esté dibujando ya no vale (si no, dejaría su componente cargado).
		this.previewRun++;
		this.previewComponent?.unload();
	}

	// ------------------------------------------------------------ datos

	/** La plantilla de serie elegida (ver `template`). */
	private builtin: StatblockTemplate | null = null;

	/** La plantilla elegida (si ya no existe, «D&D 2024»). */
	private template(): StatblockTemplate {
		const own = this.ownTemplate();
		if (own) return own;
		// Algunas de serie se hacen al pedirlas (sus títulos salen del idioma): siempre la misma mientras esté elegida, o el
		// bloque elegido no se reconocería entre los suyos (F10 del 14b).
		if (this.builtin?.id !== this.selected) this.builtin = everyTemplate(this.plugin.settings).find((t) => t.id === this.selected) ?? BUILTIN_TEMPLATE;
		return this.builtin;
	}

	/** Si la plantilla elegida no es de este tipo, elige la de por defecto de ese tipo (el botón de Ajustes → Conjuros). */
	showKind(kind: TemplateKind): void {
		if (this.kind() === kind) return;
		const s = this.plugin.settings;
		this.select((kind === "spell" ? spellTemplateFor(s, undefined) : templateFor(s, undefined)).id);
	}

	/** El tipo de la plantilla elegida. */
	private kind(): TemplateKind {
		return templateKind(this.template());
	}

	/** La plantilla elegida, si es del usuario (las de serie no se cambian). */
	private ownTemplate(): StatblockTemplate | undefined {
		return this.plugin.settings.statblockTemplates.find((t) => t.id === this.selected);
	}

	/** Lo que guarda un paso de deshacer. */
	private data(): string {
		const s = this.plugin.settings;
		return JSON.stringify({ templates: s.statblockTemplates, general: s.statblockTemplate, spellGeneral: s.spellTemplate });
	}

	/** Elige una plantilla (sin paso de deshacer). Una que ya no existe, «D&D 2024». */
	private select(id: string): void {
		const next = everyTemplate(this.plugin.settings).some((t) => t.id === id) ? id : BUILTIN_TEMPLATE.id;
		if (next !== this.selected) this.block = null;
		this.selected = next;
		const step = this.history[this.historyIndex];
		if (step) step.selected = this.selected;
		this.app.workspace.requestSaveLayout();
		this.renderAll();
	}

	/**
	 * Un cambio: lo aplica, elige `select` (si se da), añade un paso de deshacer (si algo cambió) y guarda. Las vistas
	 * abiertas (los statblocks de las notas, el formulario, los ajustes) se enteran por el evento «settings».
	 * `redraw: false`: sin volver a dibujar el panel (al salir de un campo de texto: no se pierde a dónde se pasó).
	 */
	private async commit(apply: () => void, opts: { select?: string; redraw?: boolean } = {}): Promise<void> {
		apply();
		if (opts.select) this.selected = opts.select;
		const data = this.data();
		const prev = this.history[this.historyIndex];
		if (data !== prev?.data) {
			const before = prev ? (JSON.parse(prev.data) as { general: string; spellGeneral?: string }) : null;
			const general = !!before && (before.general !== this.plugin.settings.statblockTemplate || before.spellGeneral !== this.plugin.settings.spellTemplate);
			this.history = this.history.slice(0, this.historyIndex + 1);
			this.history.push({ data, selected: this.selected, ...(general ? { general } : {}) });
			if (this.history.length > HISTORY_LIMIT) this.history.shift();
			this.historyIndex = this.history.length - 1;
		}
		await this.saveSettings();
		this.app.workspace.requestSaveLayout();
		if (opts.redraw === false) {
			this.renderToolbar();
			this.schedulePreview();
		} else this.renderAll();
	}

	/** Un cambio de un bloque de la plantilla elegida (si es del usuario), con el bloque que queda elegido. */
	private editBlocks(apply: (root: Block[]) => Block | null | void): void {
		const t = this.ownTemplate();
		if (!t) return;
		void this.commit(() => {
			const chosen = apply(t.blocks);
			if (chosen !== undefined) {
				// Uno nuevo (añadido, duplicado…): se va a ver en cuanto se dibuje (11c.3j5).
				if (chosen && chosen !== this.block) this.revealPending = chosen;
				this.block = chosen;
			}
		});
	}

	private async saveSettings(): Promise<void> {
		await this.plugin.saveSettings();
		this.ownTrigger = true;
		try {
			this.plugin.events.trigger("settings");
		} finally {
			this.ownTrigger = false;
		}
	}

	/** Un cambio de fuera (la plantilla general, en los ajustes): forma parte del paso actual, no es uno nuevo. */
	private onSettings(): void {
		if (this.ownTrigger) return;
		// Con otro idioma del contenido, la de serie elegida tiene otros títulos: se hace otra vez, con el mismo bloque elegido.
		if (this.builtin) {
			const path = this.block && !this.ownTemplate() ? findPath(this.builtin.blocks, this.block) : null;
			this.builtin = null;
			if (path) this.block = blockAt(this.template().blocks, path);
		}
		const step = this.history[this.historyIndex];
		if (step && step.data !== this.data()) step.data = this.data();
		if (!everyTemplate(this.plugin.settings).some((t) => t.id === this.selected)) {
			this.selected = BUILTIN_TEMPLATE.id;
			this.block = null;
		}
		// Con los ajustes cambiados desde fuera (1.12, punto 46), el bloque elegido puede no estar ya.
		if (this.block && !findPath(this.template().blocks, this.block)) this.block = null;
		this.renderAll();
	}

	/**
	 * Deshacer o rehacer hasta el paso `to`. Las plantillas que cambian de nombre al volver lo cambian también en las
	 * notas (como al renombrar). El bloque elegido sigue siendo el del mismo sitio, si lo hay. La plantilla general solo
	 * vuelve a la del paso si entre los dos pasos el editor la cambió (al eliminar la que lo era) o si la de ahora no
	 * existe en ese paso: la elegida en los ajustes no se deshace (revisión de la 1.6, decidido por el desarrollador).
	 */
	private async goTo(to: number): Promise<void> {
		if (to < 0 || to >= this.history.length || to === this.historyIndex) return;
		const s = this.plugin.settings;
		const step = this.history[to];
		const target = JSON.parse(step.data) as { templates: StatblockTemplate[]; general: string; spellGeneral?: string };
		const renames = target.templates.flatMap((t) => {
			const now = s.statblockTemplates.find((x) => x.id === t.id);
			return now && now.name !== t.name ? [[now.name, t.name, templateKind(t)] as const] : [];
		});
		const blockPath = this.block ? findPath(this.template().blocks, this.block) : null;
		const before = this.selected;
		const [from, until] = to < this.historyIndex ? [to + 1, this.historyIndex] : [this.historyIndex + 1, to];
		const editorGeneral = this.history.slice(from, until + 1).some((x) => x.general);
		this.historyIndex = to;
		s.statblockTemplates = target.templates;
		const exists = (id: string) => isBuiltinTemplate(id) || target.templates.some((t) => t.id === id);
		if (editorGeneral || !exists(s.statblockTemplate)) s.statblockTemplate = target.general;
		if (target.spellGeneral !== undefined && (editorGeneral || !exists(s.spellTemplate))) s.spellTemplate = target.spellGeneral;
		this.selected = everyTemplate(s).some((t) => t.id === step.selected) ? step.selected : BUILTIN_TEMPLATE.id;
		this.block = blockPath && this.selected === before ? blockAt(this.template().blocks, blockPath) : null;
		await this.saveSettings();
		this.app.workspace.requestSaveLayout();
		this.renderAll();
		const counts = { statblock: 0, spell: 0 };
		for (const [from, toName, kind] of renames) counts[kind] += await renameLayout(this.plugin, from, toName, kind);
		for (const kind of ["statblock", "spell"] as const) if (counts[kind]) notify(renamedNotes(kind, counts[kind]));
	}

	// ------------------------------------------------------------ acciones de plantilla

	/** «＋»: pregunta el tipo (1.8, paso 4) y crea la plantilla. */
	private createMenu(evt: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((item) => item.setTitle(T("templateEditor.newStatblock")).setIcon("scroll-text").onClick(() => void this.create("statblock")));
		menu.addItem((item) => item.setTitle(T("templateEditor.newSpell")).setIcon("wand-sparkles").onClick(() => void this.create("spell")));
		showMenu(menu, evt);
	}

	private async create(kind: TemplateKind): Promise<void> {
		const t = newTemplate(this.plugin.settings, T("templateEditor.newName"), kind);
		this.block = null;
		await this.commit(() => this.plugin.settings.statblockTemplates.push(t), { select: t.id });
	}

	private async duplicate(): Promise<void> {
		const from = this.template();
		const t = copyTemplate(this.plugin.settings, from, T("templateEditor.copyName", { name: from.name }));
		const path = this.block ? findPath(from.blocks, this.block) : null;
		await this.commit(() => this.plugin.settings.statblockTemplates.push(t), { select: t.id });
		// En la copia sigue elegido el bloque del mismo sitio.
		this.block = path ? blockAt(t.blocks, path) : null;
		this.renderSide();
	}

	/** Otro nombre (sin repetir el de otra plantilla: se le añade un número); las notas que lo usaban pasan al nuevo. */
	private async rename(): Promise<void> {
		const t = this.ownTemplate();
		if (!t) return;
		const value = await promptText(this.app, T("templateEditor.renameTitle"), { value: t.name, description: T(templateKind(t) === "spell" ? "templateEditor.renameDescSpell" : "templateEditor.renameDesc") });
		const wanted = value?.trim();
		if (!wanted || wanted === t.name) return;
		const old = t.name;
		const kind = templateKind(t);
		const name = freeTemplateName(this.plugin.settings, wanted, t.id, kind);
		await this.commit(() => (t.name = name));
		const count = await renameLayout(this.plugin, old, name, kind);
		if (count) notify(renamedNotes(kind, count));
	}

	/** Pide confirmación (con cuántas notas la usan: pasarán a la general). Si era la general, lo pasa a ser «D&D 2024». */
	private async remove(): Promise<void> {
		const t = this.ownTemplate();
		if (!t) return;
		const kind = templateKind(t);
		const users = notesWithLayout(this.plugin, t.name, kind).length;
		const used = kind === "spell" ? "templateEditor.deleteConfirmUsedSpell" : "templateEditor.deleteConfirmUsed";
		const message = users ? T(used, { name: t.name, count: users }) : T("templateEditor.deleteConfirm", { name: t.name });
		if (!(await confirmDialog(this.app, T("templateEditor.deleteTitle"), message))) return;
		const s = this.plugin.settings;
		const list = s.statblockTemplates;
		const i = list.indexOf(t);
		if (i < 0) return;
		// La siguiente de su tipo (o la anterior); si no hay, la de serie por defecto de su tipo.
		const same = list.filter((x) => templateKind(x) === kind);
		const j = same.indexOf(t);
		const next = same[j + 1] ?? same[j - 1] ?? templatesOfKind(s, kind)[0];
		this.block = null;
		await this.commit(
			() => {
				list.splice(i, 1);
				if (s.statblockTemplate === t.id) s.statblockTemplate = BUILTIN_TEMPLATE.id;
				if (s.spellTemplate === t.id) s.spellTemplate = SPELL_TEMPLATE_2024;
			},
			{ select: next.id },
		);
	}

	/**
	 * «Exportar»: un cuadro con el JSON de la plantilla, seleccionado, para copiarlo a mano. Sin `navigator.clipboard`:
	 * la revisión de la tienda de la 1.6 lo señalaba («Clipboard Access»; pedido del desarrollador el 2026-12-05).
	 */
	private openExport(): void {
		const t = this.template();
		new ExportModal(this.app, t.name, exportTemplate(t)).open();
	}

	private openImport(): void {
		new ImportModal(this.app, (json) => {
			const t = importTemplate(this.plugin.settings, json);
			if (!t) return false;
			this.block = null;
			void this.commit(() => this.plugin.settings.statblockTemplates.push(t), { select: t.id }).then(() => notify(T("templateEditor.imported", { name: t.name })));
			return true;
		}).open();
	}

	/** Elegir la nota de la vista previa: un statblock o, en una plantilla de conjuro, un conjuro. */
	private pickPreview(): void {
		const kind = this.kind();
		const pick = (choice: { file: TFile }) => {
			this.setPreviewPath(kind, choice.file.path);
			this.renderPreviewHead();
			this.schedulePreview();
		};
		if (kind === "spell") new StatblockPickerModal(this.app, this.plugin, pick, () => spellChoices(this.plugin), T("templateEditor.chooseSpellPlaceholder")).open();
		else new StatblockPickerModal(this.app, this.plugin, pick).open();
	}

	/**
	 * Pasa a mostrar en la vista previa otra nota (al volver a abrir el editor desde un statblock o un conjuro). Si la
	 * plantilla elegida es de otro tipo, elige la de la nota (`template`).
	 */
	setPreview(path: string, kind: TemplateKind, template: string): void {
		if (this.kind() !== kind) this.select(template);
		if (path === this.previewPaths[kind]) return;
		this.setPreviewPath(kind, path);
		this.renderPreviewHead();
		this.schedulePreview();
	}

	// ------------------------------------------------------------ acciones de bloque

	/**
	 * Abre un grupo de «Apariencia» (el del estilo de lo pulsado en la vista previa; paso 7b), pliega los demás y lo lleva a
	 * la vista. Un grupo que la plantilla no tiene (los títulos de sección en una de conjuro), nada.
	 */
	private openLookGroup(group: string): void {
		const exists = () => this.sideEl.querySelector(`[data-look-group="${group}"]`);
		if (!exists()) return;
		this.lookOpen.clear();
		this.lookOpen.add(group);
		this.renderSide();
		exists()?.scrollIntoView({ block: "start" });
	}

	/** Elige un bloque (o ninguno): sus opciones en el árbol y, en la vista previa, lo que dibuja (`revealBlock`). */
	private selectBlock(b: Block | null, reveal = false): void {
		this.block = b;
		this.tab = "blocks";
		this.renderSide();
		if (b && this.blockEls.has(b)) this.revealBlock();
		else this.revealPending = b;
		if (reveal) this.revealTreeRow();
	}

	/**
	 * Lleva a la vista el bloque elegido, con lo mismo que el formulario al pulsar en su vista previa (`revealAndFlash`): centrado (o desde
	 * su principio, si ocupa más de media pantalla), con animación, y lo resalta un momento (pedido al probar el 11c.7e). Las
	 * pestañas y «Añadir bloque» están fijas arriba y abajo: el panel deja su alto como margen al desplazar, para que no lo tapen.
	 */
	private revealTreeRow(): void {
		const row = this.sideEl.querySelector<HTMLElement>(".strakes-tpl-block.is-selected");
		const item = row?.parentElement;
		if (!row || !item) return;
		const gap = 8;
		const tabs = this.sideEl.querySelector<HTMLElement>(".strakes-tpl-tabs")?.offsetHeight ?? 0;
		const bar = this.sideEl.querySelector<HTMLElement>(".strakes-tpl-add-bar")?.offsetHeight ?? 0;
		this.sideEl.setCssStyles({ scrollPaddingTop: `${tabs + gap}px`, scrollPaddingBottom: `${bar + gap}px` });
		revealAndFlash(item, this.sideEl.clientHeight - tabs - bar, { flash: [row] });
	}

	/**
	 * «Añadir bloque»: dentro del contenedor elegido (al final), detrás del bloque elegido o, sin ninguno, al final de la
	 * plantilla. Queda elegido.
	 */
	private addBlock(type: BlockType): void {
		this.editBlocks((root) => {
			const b = newBlock(type, root, type === "collapsible" ? T("templateEditor.block.collapsible") : "", this.kind());
			const path = this.block ? findPath(root, this.block) : null;
			if (path && this.block && isContainer(this.block)) insertBlock(root, path, b);
			else if (path) insertBlock(root, path.slice(0, -1), b, path[path.length - 1] + 1);
			else insertBlock(root, [], b);
			return b;
		});
	}

	/** El contenedor donde caerá un bloque de «Añadir bloque» (el elegido, si es uno; si no, el del elegido), o null en la raíz. */
	private addTarget(): Block | null {
		const root = this.ownTemplate()?.blocks;
		const path = root && this.block ? findPath(root, this.block) : null;
		if (!root || !path || !this.block) return null;
		return isContainer(this.block) ? this.block : blockAt(root, path.slice(0, -1));
	}

	private addMenu(evt: MouseEvent): void {
		const menu = new Menu();
		// En una rejilla, sin las líneas (paso 11c.4, R1: no hacen casilla).
		const inGridNow = this.addTarget()?.type === "grid";
		ADD_GROUPS[this.kind()].forEach(([label, types], i) => {
			if (i) menu.addSeparator();
			menu.addItem((item) => item.setTitle(T(label)).setIsLabel(true));
			for (const type of types.filter((t) => !inGridNow || inGrid(t)))
				menu.addItem((item) =>
					item
						.setTitle(T(`templateEditor.block.${type}` as TranslationKey))
						.setIcon(BLOCK_ICONS[type])
						.onClick(() => this.addBlock(type)),
				);
		});
		showMenu(menu, evt);
	}

	/** El menú de un bloque (botón `⋯`): duplicar, subir, bajar, meter en un contenedor, sacar y eliminar. */
	private blockMenu(evt: MouseEvent, path: Path): void {
		const root = this.ownTemplate()?.blocks;
		if (!root) return;
		const list = listAt(root, path.slice(0, -1)) ?? [];
		const i = path[path.length - 1];
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle(T("templateEditor.duplicate"))
				.setIcon("copy")
				.onClick(() => this.editBlocks((r) => duplicateBlock(r, path))),
		);
		menu.addItem((item) =>
			item
				.setTitle(T("templateEditor.moveUp"))
				.setIcon("arrow-up")
				.setDisabled(i === 0)
				.onClick(() => this.editBlocks((r) => void shiftBlock(r, path, -1))),
		);
		menu.addItem((item) =>
			item
				.setTitle(T("templateEditor.moveDown"))
				.setIcon("arrow-down")
				.setDisabled(i >= list.length - 1)
				.onClick(() => this.editBlocks((r) => void shiftBlock(r, path, 1))),
		);
		menu.addSeparator();
		const b = blockAt(root, path);
		// Una línea no va en una rejilla (paso 11c.4, R1): ni «Meter en una rejilla» ni sacarla a una.
		const fits = !b || inGrid(b);
		for (const type of WRAPS.filter((t) => fits || t !== "grid"))
			menu.addItem((item) =>
				item
					.setTitle(T(`templateEditor.wrap.${type}` as TranslationKey))
					.setIcon(BLOCK_ICONS[type])
					.onClick(() => this.editBlocks((r) => void wrapBlock(r, path, type, T("templateEditor.block.collapsible")))),
			);
		menu.addItem((item) =>
			item
				.setTitle(T("templateEditor.unwrap"))
				.setIcon("corner-left-up")
				.setDisabled(path.length < 2 || (!fits && blockAt(root, path.slice(0, -2))?.type === "grid"))
				.onClick(() => this.editBlocks((r) => void unwrapBlock(r, path))),
		);
		if (b?.type === "section" && !isOriginSection(b.field)) {
			// Las entradas que la sección tiene en el statblock de la vista previa (no las ya colocadas sueltas).
			const names = (this.previewLayout?.named ?? []).filter((e) => e.drawnIn === b.field).map((e) => e.name);
			menu.addItem((item) =>
				item
					.setTitle(T(names.length ? "templateEditor.toEntries" : "templateEditor.toEntriesNone"))
					.setIcon("rows-3")
					.setDisabled(!names.length)
					.onClick(() => this.editBlocks((r) => sectionToEntries(r, path, names)?.[0])),
			);
		}
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(T("templateEditor.delete"))
				.setIcon("trash-2")
				.setWarning(true)
				.onClick(() =>
					this.editBlocks((r) => {
						const gone = removeBlock(r, path);
						// Si el elegido era este (o estaba dentro), ya no hay ninguno.
						return gone && this.block && (gone === this.block || findPath([gone], this.block)) ? null : undefined;
					}),
				),
		);
		showMenu(menu, evt);
	}

	/** Dónde caería el bloque arrastrado sobre la fila `row` (del bloque `b` en `path`), o null si ahí no puede ir. */
	private dropZone(evt: DragEvent, row: HTMLElement, b: Block, path: Path): DropZone | null {
		if (!this.dragging || isPrefix(this.dragging, path)) return null;
		const root = this.ownTemplate()?.blocks ?? [];
		const moving = blockAt(root, this.dragging);
		// Una línea no cae en una rejilla (paso 11c.4, R1); dentro de un grupo de una rejilla, sí.
		const fits = (parent: Block | null) => !moving || inGrid(moving) || parent?.type !== "grid";
		const rect = row.getBoundingClientRect();
		const y = rect.height ? (evt.clientY - rect.top) / rect.height : 0.5;
		if (isContainer(b) && y >= 0.25 && y <= 0.75 && fits(b)) return "inside";
		if (!fits(blockAt(root, path.slice(0, -1)))) return null;
		return y < 0.5 ? "before" : "after";
	}

	private drop(path: Path, zone: DropZone): void {
		const from = this.dragging;
		if (!from) return;
		this.editBlocks((root) => {
			const moving = blockAt(root, from);
			const target = blockAt(root, path);
			if (!moving || !target) return;
			const parent = path.slice(0, -1);
			const i = path[path.length - 1];
			const ok =
				zone === "inside" && isContainer(target) ? moveBlock(root, from, path, target.blocks.length) : moveBlock(root, from, parent, zone === "before" ? i : i + 1);
			return ok ? moving : undefined;
		});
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
		// Agrupadas por tipo (1.8, paso 4): dos plantillas de distinto tipo pueden llamarse igual. Cada grupo empieza con
		// su nombre como opción desactivada, no con `optgroup`: con él, al pasar el ratón por las plantillas se quedaban
		// resaltados los nombres de los grupos (lo vio el desarrollador el 2026-12-06).
		const groups: [TranslationKey, StatblockTemplate[]][] = [
			["templateEditor.kindStatblock", allTemplates(s)],
			["templateEditor.kindSpell", allSpellTemplates(s)],
		];
		for (const [label, list] of groups) {
			dropdown.selectEl.createEl("option", { cls: "strakes-tpl-select-group", text: T(label), attr: { disabled: "" } });
			// Las plantillas, sangradas con espacios (el desarrollador lo pidió así para ver dónde empieza cada grupo; el
			// CSS no sangra las opciones de una lista nativa).
			for (const t of list) dropdown.addOption(t.id, `\u00a0\u00a0\u00a0\u00a0${t.name}`);
		}
		dropdown.setValue(this.selected).onChange((id) => this.select(id));
		// Botones de verdad (T20, 11c.3j2: eran divs con `role="button"`, a los que no se llegaba con el teclado).
		const icon = (name: string, label: string, run: (evt: MouseEvent) => unknown, disabled = false) => {
			const el = bar.createEl("button", { cls: "clickable-icon strakes-tpl-icon", attr: { "aria-label": label } });
			setIcon(el, name);
			if (disabled) {
				el.addClass("is-disabled");
				el.setAttr("aria-disabled", "true");
			} else el.addEventListener("click", (evt) => void run(evt));
		};
		icon("plus", T("templateEditor.new"), (evt) => this.createMenu(evt));
		icon("copy", T("templateEditor.duplicate"), () => this.duplicate());
		icon("pencil", T("templateEditor.rename"), () => this.rename(), builtin);
		icon("trash-2", T("templateEditor.delete"), () => this.remove(), builtin);
		// Abren un diálogo: con «…» (T18, 11c.3j1).
		new ButtonComponent(bar).setButtonText(T("templateEditor.importOpen")).onClick(() => this.openImport());
		new ButtonComponent(bar).setButtonText(T("templateEditor.exportOpen")).onClick(() => this.openExport());
		this.updateHistoryButtons();
	}

	/** Deshacer y rehacer, en la cabecera (T9, 11c.3j2: estaban en la barra). */
	private updateHistoryButtons(): void {
		syncHistoryButtons(this.undoButton, this.redoButton, this.historyIndex, this.history.length);
		this.split?.syncHistory(this.historyIndex, this.history.length);
	}

	private renderSide(): void {
		const side = this.sideEl;
		if (!side) return;
		// Lo que se desplaza puede ser el panel o, con poco ancho, el cuerpo entero (pedido al probar el 11c.3i2: al cambiar
		// una opción, la vista subía); como en los formularios.
		const restoreScroll = keepScroll(side);
		// Se sigue en la opción en uso (1.12, punto 45).
		const back = holdFocus(side);
		side.empty();
		const t = this.template();
		const readOnly = isBuiltinTemplate(t.id);
		if (readOnly) side.createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.builtinHint") });
		// Las de conjuro no tienen «Entradas»: si estaba abierta, General.
		const spell = templateKind(t) === "spell";
		if (spell && this.tab === "entries") this.tab = "general";
		const tabs = side.createDiv("strakes-tpl-tabs");
		for (const [id, key] of TABS) {
			if (spell && id === "entries") continue;
			const b = tabs.createEl("button", { cls: id === this.tab ? "strakes-tpl-tab is-active" : "strakes-tpl-tab", text: T(key) });
			b.addEventListener("click", () => {
				this.tab = id;
				this.renderSide();
			});
		}
		const panel = side.createDiv("strakes-tpl-panel");
		if (this.tab === "blocks") {
			if (t.blocks.length) this.renderTree(panel, t.blocks, [], readOnly);
			else panel.createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.noBlocks") });
			if (!readOnly) {
				// Fijo abajo, siempre a la vista aunque la lista sea larga (1.10, paso 11c.7e; maqueta del 11c.7, §10).
				const add = panel.createDiv("strakes-tpl-add-bar").createEl("button", { cls: "strakes-tpl-add" });
				setIcon(add.createSpan("strakes-tpl-add-icon"), "plus");
				add.createSpan({ text: T("templateEditor.addBlock") });
				add.addEventListener("click", (evt) => this.addMenu(evt));
			}
		} else {
			// General y Apariencia (paso 5c): cambian la plantilla elegida, si es del usuario.
			const own = this.ownTemplate();
			const look: LookContext = {
				app: this.app,
				readOnly,
				commit: (apply, redraw = true) => void (own ? this.commit(apply, { redraw }) : undefined),
				live: (apply) => {
					if (!own) return;
					apply();
					this.schedulePreview();
				},
				done: (redraw) => void (own ? this.commit(() => {}, { redraw }) : undefined),
				open: this.lookOpen,
				measured: this.lookMeasured,
			};
			if (this.tab === "general") renderGeneral(panel, own ?? t, look);
			else if (this.tab === "entries") renderEntries(panel, own ?? t, look);
			else renderAppearance(panel, own ?? t, look);
		}
		back();
		restoreScroll();
	}

	/**
	 * Un nivel del árbol de bloques: cada uno con su asa, su nombre y su menú; el elegido, con sus opciones debajo. Con el
	 * teclado, se elige desde su nombre (1.12, punto 45).
	 */
	private renderTree(parent: HTMLElement, blocks: readonly Block[], path: Path, readOnly: boolean): void {
		// Divs y no una lista: los temas adornan las listas (viñetas en rombo de ITS, visto el 2026-12-05).
		const list = parent.createDiv("strakes-tpl-tree");
		blocks.forEach((b, i) => {
			const p = [...path, i];
			const item = list.createDiv();
			const row = item.createDiv({ cls: b === this.block ? "strakes-tpl-block is-selected" : "strakes-tpl-block" });
			if (!readOnly) {
				const grip = row.createDiv({ cls: "strakes-tpl-grip", attr: { "aria-label": T("templateEditor.dragHandle") } });
				setIcon(grip, "grip-vertical");
				// La fila solo se arrastra desde el asa.
				grip.addEventListener("mousedown", () => (row.draggable = true));
				grip.addEventListener("mouseup", () => (row.draggable = false));
				this.dragEvents(row, b, p);
			}
			const label = row.createEl("button", { cls: "strakes-tpl-block-label", text: blockLabel(b), attr: { "aria-expanded": String(b === this.block) } });
			// Una propiedad con un campo de PJ, con la etiqueta «PJ» (paso 11c.3i3a, D6).
			if (b.type === "property" && isPcField(b.field)) {
				label.addClass("has-pc");
				pcTag(row);
			}
			if (!readOnly) {
				const more = row.createEl("button", { cls: "clickable-icon strakes-tpl-more", attr: { "aria-label": T("templateEditor.blockMenu") } });
				setIcon(more, "more-horizontal");
				more.addEventListener("click", (evt) => {
					evt.stopPropagation();
					this.blockMenu(evt, p);
				});
			}
			row.addEventListener("click", () => this.selectBlock(b === this.block ? null : b));
			if (b === this.block) this.renderOptions(item.createDiv("strakes-tpl-options"), b, readOnly, label);
			if (isContainer(b) && b.blocks.length) this.renderTree(item, b.blocks, p, readOnly);
		});
	}

	private dragEvents(row: HTMLElement, b: Block, path: Path): void {
		const clear = () => row.removeClasses(["is-drop-before", "is-drop-after", "is-drop-inside"]);
		row.addEventListener("dragstart", (evt) => {
			this.dragging = path;
			evt.dataTransfer?.setData("text/plain", blockLabel(b));
			if (evt.dataTransfer) evt.dataTransfer.effectAllowed = "move";
			row.addClass("is-dragging");
		});
		row.addEventListener("dragend", () => {
			row.draggable = false;
			row.removeClass("is-dragging");
			this.dragging = null;
		});
		row.addEventListener("dragover", (evt) => {
			const zone = this.dropZone(evt, row, b, path);
			clear();
			if (!zone) return;
			evt.preventDefault();
			if (evt.dataTransfer) evt.dataTransfer.dropEffect = "move";
			row.addClass(`is-drop-${zone}`);
		});
		row.addEventListener("dragleave", clear);
		row.addEventListener("drop", (evt) => {
			const zone = this.dropZone(evt, row, b, path);
			clear();
			if (!zone) return;
			evt.preventDefault();
			this.drop(path, zone);
		});
	}

	private renderOptions(el: HTMLElement, b: Block, readOnly: boolean, label: HTMLElement): void {
		this.onDrawn = null;
		renderBlockOptions(el, b, {
			app: this.app,
			readOnly,
			commit: (apply) => void this.commit(apply),
			live: (apply, patch) => {
				apply();
				label.setText(blockLabel(b));
				// Ya puesto en la vista previa: se vuelve a dibujar al terminar (`done`).
				if (!patch?.()) this.schedulePreview();
			},
			drawn: () => (this.blockEls.get(b) ?? []).filter((x) => x.isConnected),
			onDrawn: (sync) => (this.onDrawn = sync),
			done: () => void this.commit(() => {}, { redraw: false }),
			entryNames: () => this.previewLayout?.named ?? [],
			kind: this.kind(),
			longLabels: this.template().longLabels,
			canSpan: this.canSpan(b),
			...this.ancestors(b),
			used: usedFields(this.template().blocks),
			usedSections: usedSections(this.template().blocks),
			fieldValue: (f) => this.fieldValue(f),
			previewName: () => this.previewName,
		});
	}

	/**
	 * El valor de un campo en la vista previa, en texto y sin marcas (paso 11c.3i3c, para «Campo»): el de `values` o, si se
	 * dibuja en trozos (dados de golpe…), sus trozos de texto; `""`, vacío; sin vista previa, `undefined`.
	 */
	private fieldValue(f: AnyFieldId): string | undefined {
		if (!this.previewValues) return undefined;
		const v = this.previewValues[f];
		const text = v ? v.value || (v.pieces ?? []).map((p) => ("text" in p ? p.text : "")).join("") : "";
		// La V o D de la iniciativa va aparte desde el paso 11c.8c (W7): delante, como antes.
		const adv = v?.adv ? `${TC(`statblock.advShort.${v.adv}`)} ` : "";
		return plainTags(adv + text).replace(/\s+/g, " ").trim();
	}

	/** Los tipos de los bloques que contienen a uno y si alguno es un grupo a ancho completo (paso 11c.3i1, C27 y C30). */
	private ancestors(b: Block): { parents: Block["type"][]; spanByGroup: boolean } {
		const root = this.template().blocks;
		const path = findPath(root, b) ?? [];
		const above = path.slice(0, -1).map((_, i) => blockAt(root, path.slice(0, i + 1))).filter((x): x is Block => !!x);
		return { parents: above.map((x) => x.type), spanByGroup: above.some((x) => x.type === "group" && x.fullWidth === true) };
	}

	/** Si un bloque puede ir a «Ancho completo» (1.10, paso 6b): suelto o con solo grupos por encima. */
	private canSpan(b: Block): boolean {
		const root = this.template().blocks;
		const path = findPath(root, b);
		if (!path) return false;
		for (let i = 1; i < path.length; i++) if (blockAt(root, path.slice(0, i))?.type !== "group") return false;
		return true;
	}

	private renderPreviewHead(): void {
		const head = this.previewHeadEl;
		if (!head) return;
		head.empty();
		head.createSpan({ cls: "strakes-tpl-preview-label", text: T("templateEditor.preview") });
		const file = this.previewPath ? this.app.vault.getAbstractFileByPath(this.previewPath) : null;
		const choose = this.kind() === "spell" ? T("templateEditor.chooseSpell") : T("templateEditor.choosePreview");
		new ButtonComponent(head).setButtonText(file instanceof TFile ? file.basename : choose).onClick(() => this.pickPreview());
	}

	private schedulePreview(): void {
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		this.previewTimer = window.setTimeout(() => {
			this.previewTimer = null;
			void this.renderPreview();
		}, 100);
	}

	/** El ancho de la vista previa (`fitPreviewWidth`), con las columnas de la plantilla. */
	private fitPreview(): void {
		this.syncWidthButtons?.();
		const el = this.previewEl?.querySelector<HTMLElement>(".strakes-statblock");
		if (!el) return;
		const t = this.template();
		fitPreviewWidth(el, this.previewEl.clientWidth, { columns: t.columns, ...(t.appearance?.columnWidth !== undefined ? { columnWidth: t.appearance.columnWidth } : {}) }, this.plugin.settings.statblockPreviewWidth);
		this.onDrawn?.();
	}

	/**
	 * Lo que dibuja el bloque elegido, en la vista previa (1.10, paso 11c.3j5; pedido el 2026-12-17): si no está a la vista
	 * y «Seguir al bloque» está encendido (botón pedido al probarlo), la vista previa va hasta ello, como «Seguir al campo» en
	 * los formularios; y se resalta un momento (`strakes-sb-flash`,
	 * el de los formularios), en lugar del contorno fijo de antes, que parecía un borde. Lo visible: la vista previa, dentro
	 * de la vista (con poco ancho, la que se desplaza es la vista entera).
	 */
	private revealBlock(): void {
		const els = ((this.block && this.blockEls.get(this.block)) || []).filter((el) => el.isConnected && el.getClientRects().length > 0);
		const pane = this.previewEl?.parentElement;
		if (!els.length || !pane) return;
		const area = pane.getBoundingClientRect();
		const view = this.contentEl.getBoundingClientRect();
		const top = Math.max(area.top, view.top);
		const bottom = Math.min(area.bottom, view.bottom);
		const boxes = els.map((el) => el.getBoundingClientRect());
		const boxTop = Math.min(...boxes.map((r) => r.top));
		const boxBottom = Math.max(...boxes.map((r) => r.bottom));
		// Con «Seguir al bloque» apagado, sin moverse; el resalte se queda: es lo que marca el elegido.
		if (this.plugin.settings.formFollowField && (boxTop < top || boxBottom > bottom)) els[0].scrollIntoView({ block: boxBottom - boxTop > (bottom - top) / 2 ? "start" : "center", behavior: "smooth" });
		for (const el of els) {
			el.addClass("strakes-sb-flash");
			window.setTimeout(() => el.removeClass("strakes-sb-flash"), 1200);
		}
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
			this.previewLayout = null;
			this.previewValues = null;
			this.lookMeasured = undefined;
			this.measuredFor = null;
			this.previewEl.empty();
			this.previewEl.createDiv({ cls: "strakes-tpl-hint", text });
		};
		this.previewPending = file instanceof TFile && !fm;
		const template = this.template();
		const spell = templateKind(template) === "spell";
		if (!(file instanceof TFile)) return hint(T(spell ? "templateEditor.noSpellPreview" : "templateEditor.noPreview"));
		let layout: StatblockLayout;
		let name: string;
		if (spell) {
			// Un conjuro (1.8, paso 4), con la plantilla elegida.
			if (!isSpell(fm)) return hint(this.previewPending ? "" : T("templateEditor.notSpell"));
			const sp = readSpell(fm as Record<string, unknown>, nameFromNote(file.basename, s.spellPrefix, s.spellSuffix));
			if (!/^dnd5e(-|$)/i.test(sp.system)) return hint(T("spell.unsupportedSystem", { system: sp.system }));
			layout = spellLayout(sp, { template, catalog: s });
			name = sp.name;
		} else {
			if (!isStatblock(fm)) return hint(this.previewPending ? "" : T("templateEditor.notStatblock"));
			const sb = readStatblock(fm as Record<string, unknown>, nameFromNote(file.basename, [s.statblockPrefix, s.pcPrefix], s.statblockSuffix));
			if (!/^dnd5e(-|$)/i.test(sb.system)) return hint(T("statblock.unsupportedSystem", { system: sb.system }));
			const used = await readUsed(this.app, file);
			if (run !== this.previewRun) return;
			applyUsed(sb, used);
			layout = statblockLayout(sb, { template, catalog: s, spellRow: spellRowFor(this.plugin.spells, s), hpNow: noteHp(this.plugin, file.path, used) });
			name = sb.name;
		}
		const component = new Component();
		component.load();
		const holder = createDiv();
		const blockEls = new Map<Block, HTMLElement[]>();
		const elBlocks = new WeakMap<HTMLElement, Block>();
		await renderStatblock(
			this.app,
			holder,
			layout,
			file.path,
			component,
			template.columns,
			undefined,
			false,
			(el) => linkifyElement(this.plugin, el),
			(el, b) => {
				el.addClass("is-tpl-block");
				elBlocks.set(el, b);
				const list = blockEls.get(b);
				if (list) list.push(el);
				else blockEls.set(b, [el]);
			},
		);
		if (run !== this.previewRun) {
			component.unload();
			return;
		}
		const top = this.previewEl.parentElement?.scrollTop ?? 0;
		// Con poco ancho se desplaza el cuerpo entero: al vaciar la vista previa, encogía y la vista subía (11c.3i2).
		const restoreScroll = keepScroll(this.previewEl);
		this.previewComponent?.unload();
		this.previewComponent = component;
		this.previewLayout = spell ? null : layout;
		this.previewValues = layout.values;
		this.previewName = plainTags(name);
		this.blockEls = blockEls;
		this.elBlocks = elBlocks;
		this.previewEl.empty();
		this.previewEl.appendChild(holder);
		restoreScroll();
		this.fitPreview();
		// Uno elegido antes de estar dibujado (nuevo, o la vista previa aún no estaba): ahora.
		if (this.revealPending && this.revealPending === this.block) {
			this.revealPending = null;
			this.revealBlock();
		}
		// Los valores por defecto, para las opciones de «General» y «Apariencia» (paso 7b): se miden al elegir la plantilla o
		// la nota y al cambiar de tema (paso 11c.3e, R2), y entonces el panel se rehace con ellos, salvo mientras se escribe
		// o se arrastra en él. Tras un cambio, no: el panel ya lo ha rehecho el cambio.
		const measureFor = `${this.selected}|${file.path}`;
		if (measureFor !== this.measuredFor) {
			const wrap = holder.querySelector(".strakes-stat-wrap");
			this.lookMeasured = wrap?.instanceOf(HTMLElement) ? measureDefaultLook(this.previewEl, wrap) : undefined;
			this.measuredFor = measureFor;
			// En su ventana, solo si es la que se usa: fuera de ella, el campo sigue siendo el activo de esa ventana.
			const active = this.split?.isOut && !this.sideEl.doc.hasFocus() ? null : this.sideEl.doc.activeElement;
			if (this.tab !== "blocks" && !(active && this.sideEl.contains(active))) this.renderSide();
		}
		if (this.previewEl.parentElement) this.previewEl.parentElement.scrollTop = top;
	}
}

/** El nombre de un bloque en el árbol: su tipo y lo que lo distingue («Propiedad · Clase de Armadura»). */
function blockLabel(b: Block): string {
	const kind = T(`templateEditor.block.${b.type}` as TranslationKey);
	const detail = (text: string) => (text.trim() ? `${kind} · ${text.trim()}` : kind);
	switch (b.type) {
		case "grid":
			return detail(T("templateEditor.gridColumns", { count: b.columns }));
		case "property":
			return detail(b.label || T(FIELD_LABELS[b.field]));
		case "text":
			return detail(b.text.length > 40 ? `${b.text.slice(0, 40)}…` : b.text);
		case "compound":
			return detail(b.parts.map((p) => ("text" in p ? p.text : T(FIELD_LABELS[p.field]))).join(""));
		case "section":
			return detail(b.label || sectionName(b.field));
		case "collapsible":
			return detail(b.title);
		case "entry":
			return detail(b.section && b.name ? `${b.name} (${sectionName(b.section)})` : b.name);
		case "spellTable":
		case "weaponTable":
			return detail(b.title ?? "");
		default:
			return kind;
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
		const area = this.contentEl.createEl("textarea", { cls: "strakes-tpl-import", attr: { spellcheck: "false" } });
		const error = this.contentEl.createDiv({ cls: "strakes-tpl-import-error" });
		// Importar · Cancelar (P8; T19, 11c.3j2).
		modalFooter(this)
			.addButton((b) =>
				b
					.setButtonText(T("templateEditor.import"))
					.setCta()
					.onClick(() => {
						if (this.onImport(area.value)) this.close();
						else error.setText(T("templateEditor.importInvalid"));
					}),
			)
			.addButton((b) => b.setButtonText(T("modals.cancel")).onClick(() => this.close()));
		window.setTimeout(() => area.focus(), 10);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** «Exportar»: el JSON de una plantilla en un cuadro de solo lectura, ya seleccionado, para copiarlo. */
class ExportModal extends Modal {
	constructor(
		app: App,
		private name: string,
		private json: string,
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(T("templateEditor.exportTitle", { name: this.name }));
		this.contentEl.createEl("p", { cls: "setting-item-description", text: T("templateEditor.exportDesc") });
		const area = this.contentEl.createEl("textarea", { cls: "strakes-tpl-import", attr: { readonly: "", spellcheck: "false" } });
		area.value = this.json;
		modalFooter(this).addButton((b) => b.setButtonText(T("modals.ok")).setCta().onClick(() => this.close()));
		window.setTimeout(() => {
			area.focus();
			area.select();
		}, 10);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/**
 * Abre el editor de plantillas (comando y botón de los ajustes). La vista previa, con la nota activa si es un
 * statblock o un conjuro (y la plantilla elegida, la suya); si no, la última de la sesión de cada tipo. Si el editor ya
 * está abierto, lo trae al frente (con la nota activa en la vista previa, si es un statblock o un conjuro).
 * Desde un formulario (1.9.3), `note` es su nota, con su borrador: con él enfocado, Obsidian no da ninguna nota activa, y
 * lo recién elegido puede no estar guardado todavía.
 */
export async function openTemplateEditor(plugin: StrakesTTRPG, prefer?: TemplateKind, note?: { file: TFile; draft: Record<string, unknown> }): Promise<void> {
	const { workspace } = plugin.app;
	const active = note?.file ?? workspace.getActiveFile();
	const sbFm = note ? (prefer === "spell" ? null : note.draft) : statblockFrontmatter(plugin, active);
	const activeFm: unknown = note ? note.draft : active ? plugin.app.metadataCache.getFileCache(active)?.frontmatter : undefined;
	const spFm = !sbFm && isSpell(activeFm) ? (activeFm as Record<string, unknown>) : null;
	const fm = sbFm ?? spFm;
	// Sin una nota de statblock o de conjuro abierta, `prefer` (desde Ajustes → Conjuros, las de conjuro).
	const kind: TemplateKind = spFm ? "spell" : sbFm ? "statblock" : (prefer ?? "statblock");
	const layout = fm && typeof fm.layout === "string" ? fm.layout : undefined;
	const template = (kind === "spell" ? spellTemplateFor(plugin.settings, layout) : templateFor(plugin.settings, layout)).id;
	const existing = workspace.getLeavesOfType(VIEW_TYPE_TEMPLATE_EDITOR)[0];
	// Desde los ajustes: se cierran, para que se vea el editor (`app.setting` no es pública: si falta, quedan abiertos).
	(plugin.app as unknown as { setting?: { close?: () => void } }).setting?.close?.();
	if (existing) {
		if (fm && active && existing.view instanceof TemplateEditorView) existing.view.setPreview(active.path, kind, template);
		else if (prefer && existing.view instanceof TemplateEditorView) existing.view.showKind(prefer);
		await workspace.revealLeaf(existing);
		return;
	}
	const last = (k: TemplateKind) => {
		const p = lastPreview[k];
		return p && plugin.app.vault.getAbstractFileByPath(p) instanceof TFile ? p : null;
	};
	const preview = fm && active && kind === "statblock" ? active.path : last("statblock");
	const spellPreview = fm && active && kind === "spell" ? active.path : last("spell");
	const leaf = workspace.getLeaf("tab");
	await leaf.setViewState({ type: VIEW_TYPE_TEMPLATE_EDITOR, state: { template, preview, spellPreview }, active: true });
	await workspace.revealLeaf(leaf);
}

/** «Nombre de la plantilla cambiado en N statblocks / conjuros» (los de conjuro, desde la revisión del paso 8 de la 1.8). */
function renamedNotes(kind: TemplateKind, count: number): string {
	return T(kind === "spell" ? "templateEditor.renamedSpellNotes" : "templateEditor.renamedNotes", { count });
}
