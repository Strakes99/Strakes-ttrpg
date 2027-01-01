import { Component, FileView, Keymap, PaneType, Scope, TFile, ViewState, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { keepScroll } from "../ui/keepScroll";
import { notify } from "../ui/notify";
import { holdFocus } from "../ui/typing";
import { revealAndFlash } from "../ui/reveal";
import { HistoryOwner, registerHistoryKeys } from "../ui/history";
import { commitTags, fitGrowTexts } from "./formKit";
import { formOpenAction } from "./formNav";
import { addSplitHandle } from "../ui/splitHandle";
import { SplitWindow } from "../ui/splitWindow";
import type { Columns } from "./data";
import { addFollowAction, onResize, syncHistoryButtons } from "./previewActions";
import { addPreviewWidthActions, fitPreviewWidth } from "./previewWidth";
import { followNoteLinks } from "../links/noteLinks";
import type { UsedMove } from "./uses";
import { cleanDraft, Draft, draftFromFrontmatter, frontmatterFromDisk, frontmatterIf, writeDraft } from "./notes";

/** Espera tras el último cambio antes de guardar en la nota (y de añadir un paso a deshacer). */
const SAVE_DELAY_MS = 600;
/** Tras guardar, los cambios de la nota son casi siempre el propio guardado: se miran al pasar este tiempo. */
const ECHO_MS = 1500;

/** Un borrador en JSON sin las propiedades vacías (`{}`, `[]`, "") y con sus claves en orden, para compararlo con otro. */
function sameDraft(json: string): string {
	const plain = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(plain);
		if (!v || typeof v !== "object") return v;
		const entries = Object.entries(v).map(([k, x]): [string, unknown] => [k, plain(x)]);
		return Object.fromEntries(entries.filter(([, x]) => x !== null && x !== "" && (typeof x !== "object" || Object.keys(x).length > 0)).sort(([a], [b]) => (a < b ? -1 : 1)));
	};
	return JSON.stringify(plain(JSON.parse(json)));
}

/**
 * Pestaña del formulario de una nota (1.4, §10.2; común a statblocks y conjuros desde la 1.8, paso 5): el formulario a la
 * izquierda y la vista previa a la derecha (una debajo de otra si no caben).
 *  - Edita un borrador con las propiedades de la nota (las de `keys`) y lo guarda solo, `SAVE_DELAY_MS` después del
 *    último cambio (`writeDraft`). Cada guardado es un paso de deshacer.
 *  - Deshacer y rehacer: botones de la cabecera de la pestaña. Guardan el borrador entero (JSON).
 *  - Si la nota cambia por fuera (panel de propiedades, otro editor) y no hay cambios sin guardar, el
 *    formulario se vuelve a cargar con lo de la nota.
 *  - Un clic en la vista previa lleva a su campo (`focusTarget`).
 *  - Es una vista de archivo (`FileView`, desde la 1.11): para Obsidian, su nota es la activa (se resalta en el explorador,
 *    los paneles y los comandos la siguen) y cada nota es un paso de la flecha atrás.
 *  - Otra nota del mismo tipo abierta en esta pestaña sale en su formulario (`openHere`).
 *  - El formulario puede pasar a otra ventana (`SplitWindow`): sigue siendo `formEl`, y aquí queda la vista previa.
 * Lo propio de cada tipo (el formulario, la vista previa, las claves) lo ponen `StatblockEditorView` y `SpellEditorView`.
 */
export abstract class NoteFormView extends FileView implements HistoryOwner {
	/**
	 * Abrir otra nota la pone en esta pestaña, como en una nota (visto por el desarrollador el 2026-12-10: salía siempre en
	 * una nueva). Lo pendiente se guarda al dejar la nota (`onUnloadFile`).
	 */
	navigation = true;
	/** Sin nota, el formulario lo dice en lugar de cerrarse. */
	allowNoFile = true;
	/** «Abrir la nota» o Escape: lo que se abre en esta pestaña es la nota, no su formulario (`openHere`). */
	private leaving = false;
	protected draft: Draft = {};
	/**
	 * Los pasos de deshacer: el borrador y, si con él se movió lo gastado de la nota (al quitar o mover una entrada), qué se
	 * movió (1.10, paso 11c.3c, F21).
	 */
	private history: { draft: string; used?: UsedMove[] }[] = [];
	private historyIndex = -1;
	/** Lo gastado movido desde el último paso, y lo que aún se está escribiendo. */
	private pendingUsed: UsedMove[] = [];
	private usedWork: Promise<unknown> = Promise.resolve();
	private saveTimer: number | null = null;
	/** Lo que se está guardando o deshaciendo: hasta que acaba, no se cambia de nota. Nunca falla. */
	private saving: Promise<unknown> = Promise.resolve();
	private previewTimer: number | null = null;
	/** La nota cambió cuando no se podía mirar (`onExternalChange`), y la espera para mirarla. */
	private unread = false;
	private echoTimer: number | null = null;
	/** Cambiaron los ajustes con el formulario oculto: se rehace al mostrarlo. */
	protected stale = false;
	/** Lo último guardado (o leído) de la nota, limpio: para distinguir los cambios de fuera. */
	private lastSaved = "";
	/** El último guardado falló, y ya se avisó. */
	private saveFailed = false;
	/** Cuándo se escribió la nota por última vez desde el formulario. */
	private lastWrite = 0;
	protected formEl!: HTMLElement;
	protected previewEl!: HTMLElement;
	private previewComponent: Component | null = null;
	/** El formulario, en otra ventana (1.11, paso 6b). */
	private split?: SplitWindow;
	private undoButton!: HTMLElement;
	private redoButton!: HTMLElement;
	/** Las columnas y el ancho de columna de lo dibujado en la vista previa, para `fitPreview` (lo pone cada tipo al dibujarla). */
	protected fit: { columns: Columns; columnWidth?: number } | null = null;
	/** Marca el botón de ancho activo (`addPreviewWidthActions`). */
	private syncWidthButtons: (() => void) | null = null;
	/** El campo del que salió la vista previa la última vez (`followField`): solo se sigue al cambiar de campo. */
	private followed: string | null = null;
	/** Secciones del formulario abiertas o cerradas a mano (ver `KitContext.openSections`). */
	protected openSections = new Map<string, boolean>();

	/** Las propiedades que edita el formulario, en su orden. */
	protected abstract readonly keys: readonly string[];
	/** La propiedad que dice de qué tipo es la nota (`statblock`, `spell`): sin ella, no se escribe nada. */
	protected abstract readonly kindKey: string;
	/** Si unas propiedades son de una nota de este tipo. */
	protected abstract isKind(fm: unknown): boolean;

	constructor(
		leaf: WorkspaceLeaf,
		protected plugin: StrakesTTRPG,
	) {
		super(leaf);
	}

	/** Nombre de la nota sin prefijo ni sufijo: el nombre si `name` está vacío. */
	protected abstract fallbackName(): string;
	/** Dibuja el formulario del borrador en `formEl`. */
	protected abstract buildForm(): void;
	/** Lee lo que necesite la vista previa y devuelve con qué dibujarla en `el` (con `component` como dueño de lo que cree). */
	protected abstract preparePreview(): Promise<(el: HTMLElement, component: Component) => Promise<unknown>>;

	/** Al cargar el borrador de la nota (`loading`) o al comparar lo de la nota con lo guardado: pasa formatos viejos. */
	protected prepare(_draft: Draft, _loading: boolean): void {}
	/** Al cargar otra nota: lo que el formulario recuerda se olvida. */
	protected onReset(): void {}
	/** Justo antes de escribir el borrador en la nota. */
	protected async beforeWrite(): Promise<void> {}
	/** Los campos a los que puede llevar un clic de la vista previa en `target`, del más concreto al menos. */
	protected focusCandidates(target: string): string[] {
		const parts = target.split(":");
		return parts.map((_, i) => parts.slice(0, parts.length - i).join(":"));
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const path = state && typeof state === "object" ? (state as { file?: unknown }).file : undefined;
		await super.setState(typeof path === "string" ? state : {}, result);
		if (this.file) return;
		this.draft = {};
		this.renderAll();
	}

	/** Deja la nota (otra en esta pestaña, o se cierra): antes de cambiar `file`, guarda todo lo suyo. */
	async onUnloadFile(_file: TFile): Promise<void> {
		commitTags(this.formEl);
		do {
			await this.flushSave();
			await this.saving;
		} while (this.saveTimer !== null); // se escribió algo más mientras se guardaba
	}

	async onLoadFile(file: TFile): Promise<void> {
		// Mientras se lee la nota nueva, el borrador de la anterior no se puede escribir en ella (`save` no guarda uno vacío).
		this.draft = {};
		this.scrollToTop();
		const cached = this.noteDraft();
		const draft = cached[this.kindKey] !== undefined ? cached : await this.noteDraftFromDisk();
		if (this.file !== file) return;
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = null;
		this.loadFromNote(true, draft);
	}

	/** Otra nota empieza por arriba: `renderAll` conserva el desplazamiento, que sería el de la anterior. */
	private scrollToTop(): void {
		for (const el of [this.formEl, this.previewEl]) for (let p: HTMLElement | null = el ?? null; p && p !== this.containerEl; p = p.parentElement) p.scrollTop = 0;
	}

	/**
	 * Mientras la pestaña muestra el formulario, lo que se abre en ella pasa por `openHere`. Obsidian no tiene un aviso
	 * para esto (`file-open` llega con la nota ya en lectura y en el historial): se sustituye `setViewState` solo en esta
	 * pestaña, y se quita al cerrarse la vista.
	 */
	private watchLeaf(): void {
		const leaf = this.leaf;
		const open = (request: ViewState, eState?: unknown) => this.openHere(request, eState);
		leaf.setViewState = open;
		this.register(() => {
			if (leaf.setViewState === open) delete (leaf as { setViewState?: unknown }).setViewState;
		});
	}

	/** Abre algo en esta pestaña (1.11, paso 0): ver `formOpenAction`. */
	private openHere(request: ViewState, eState?: unknown): Promise<void> {
		const { leaf } = this;
		const { vault, workspace } = this.app;
		const pass = async (r: ViewState): Promise<void> => {
			await WorkspaceLeaf.prototype.setViewState.call(leaf, r, eState);
		};
		if (leaf.view !== this) return pass(request);
		const action = formOpenAction(request, {
			path: this.file?.path ?? null,
			leaving: this.leaving,
			sameKind: (path) => !!frontmatterIf(this.plugin, vault.getFileByPath(path), (fm) => this.isKind(fm)),
		});
		if (action === "pass") return pass(request);
		if (action === "stay") {
			if (request.active) workspace.setActiveLeaf(leaf, { focus: true });
			return Promise.resolve();
		}
		const type = this.getViewType();
		const path = request.state?.file as string;
		// Ya abierto en otra pestaña: a esa, y esta se queda como está. No al recorrer el explorador con las flechas del
		// teclado (abre sin activar la pestaña): se perdería el foco.
		const existing = request.active === false ? undefined : formLeaf(this.plugin, type, path);
		if (existing) {
			workspace.setActiveLeaf(existing, { focus: true });
			return workspace.revealLeaf(existing);
		}
		return pass({ ...request, type, state: { file: path } });
	}

	async onOpen(): Promise<void> {
		this.watchLeaf();
		this.contentEl.empty();
		this.contentEl.addClass("strakes-sb-editor");
		this.formEl = this.contentEl.createDiv("strakes-sb-form");
		const side = this.contentEl.createDiv("strakes-sb-preview");
		this.previewEl = side.createDiv("strakes-sb-preview-inner markdown-rendered");
		followNoteLinks(this.app, this.previewEl, () => this.file?.path ?? "");
		this.split = new SplitWindow(this, this.plugin, {
			parts: [{ el: this.formEl, row: this.contentEl }],
			title: () => this.getDisplayText(),
			out: "sbForm.formOut",
			back: "sbForm.formBack",
			moved: () => this.redraw(),
		});
		// La línea entre los dos se arrastra (paso 11c.3f).
		addSplitHandle(this, this.plugin, this.contentEl, this.formEl);
		// Al entrar en un campo, la vista previa va a su parte (paso 11c.3f, regla 12).
		this.registerDomEvent(this.formEl, "focusin", (evt) => this.followField(evt.target));
		// Clic en una parte de la vista previa: lleva a su campo del formulario (los enlaces se siguen abriendo).
		this.registerDomEvent(this.previewEl, "click", (evt) => {
			const node = evt.target as Node | null;
			const el = node?.instanceOf(HTMLElement) ? node : null;
			// Los enlaces del equipo (`strakes-note-link`) sí llevan a su campo (W10 revisada; Ctrl+clic los abre).
			if (!el || el.closest("a:not(.strakes-note-link)")) return;
			const target = el.closest<HTMLElement>("[data-sb-target]")?.getAttr("data-sb-target");
			if (target) this.focusTarget(target);
		});

		// La cabecera, igual en los dos formularios (paso 11c.3f): Abrir la nota · En otra ventana, Columnas, Ancho completo, Seguir al
		// campo, Deshacer y Rehacer. `addAction` pone cada botón delante de los anteriores: van al revés.
		this.redoButton = this.addAction("redo-2", T("sbForm.redo"), () => this.stepHistory(false));
		this.undoButton = this.addAction("undo-2", T("sbForm.undo"), () => this.stepHistory(true));
		for (const b of [this.undoButton, this.redoButton]) b.addClass("strakes-history-action");
		addFollowAction(this, this.plugin, "sbForm.followField", "sbForm.unfollowField");
		this.syncWidthButtons = addPreviewWidthActions(this, this.plugin, () => this.fitPreview());
		this.split.addButton();
		// La nota sustituye al formulario en esta misma pestaña (con Ctrl+clic, como en Obsidian, en otra).
		this.addAction("file-text", T("sbForm.openNote"), (evt) => void this.openNote(evt)).addClass("strakes-action-apart");
		onResize(this, side, () => {
			if (this.stale && side.clientWidth > 0) this.redraw();
			else this.fitPreview();
		});
		// Al salir del formulario, lo que cambió en la nota mientras se escribía.
		this.registerDomEvent(this.formEl, "focusout", () => {
			if (this.unread) window.setTimeout(() => this.unread && this.onExternalChange(), 0);
		});
		// Escape cierra el formulario y vuelve a la nota en esta pestaña, como «Abrir la nota» (pedido del
		// desarrollador: antes Obsidian pasaba a otra pestaña y dejaba esta abierta). Una lista de sugerencias
		// abierta tiene su propio ámbito y se cierra primero.
		this.scope = new Scope(this.app.scope);
		this.scope.register([], "Escape", () => {
			void this.openNote();
			return false;
		});
		registerHistoryKeys(this.plugin, this);

		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				if (file === this.file) this.onExternalChange();
			}),
		);
		// En una pestaña que no se ve, al mostrarla (revisión del 14b, V5).
		this.registerEvent(
			this.plugin.events.on("settings", () => {
				if (side.clientWidth > 0 || this.split?.isOut) this.redraw();
				else this.stale = true;
			}),
		);
		this.registerEvent(
			this.app.vault.on("rename", (file) => {
				if (file !== this.file) return;
				this.split?.syncTitle();
				// El nombre en gris, si la nota no tiene uno propio (1.12, punto 48).
				this.redraw();
			}),
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (file !== this.file) return;
				// Lo que quedara por guardar se va con la nota.
				if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
				this.saveTimer = null;
				this.draft = {};
				this.leaf.detach();
			}),
		);
		this.renderAll();
	}

	/** El ancho de la vista previa (`fitPreviewWidth`): el de la nota o el de los botones de la cabecera. */
	protected fitPreview(): void {
		this.syncWidthButtons?.();
		const el = this.previewEl?.querySelector<HTMLElement>(".strakes-statblock");
		if (el && this.fit) fitPreviewWidth(el, this.previewEl.clientWidth, this.fit, this.plugin.settings.statblockPreviewWidth);
	}

	/**
	 * Al entrar en un campo (regla 12 de la maqueta de formularios V2): si su parte de la vista previa no está a la vista,
	 * la vista previa se desplaza hasta ella y la resalta un momento. Su parte es la primera que lleva a ese campo con un
	 * clic (`focusCandidates`), la más concreta antes.
	 */
	private followField(node: EventTarget | null): void {
		const field = (node as Node | null)?.instanceOf(HTMLElement) ? (node as HTMLElement) : null;
		if (!this.plugin.settings.formFollowField || !field) return;
		const own = field.closest<HTMLElement>("[data-sb-target], [data-sb-flash-with]");
		const target = own?.getAttr("data-sb-target") ?? own?.getAttr("data-sb-flash-with");
		// Un campo sin destino propio (solo el de su sección) no mueve la vista previa.
		if (!target || target.startsWith("section:") || target === this.followed) return;
		this.followed = target;
		const partOf = (t: string): HTMLElement | null => {
			let best: HTMLElement | null = null;
			let rank = Infinity;
			for (const el of Array.from(this.previewEl.querySelectorAll<HTMLElement>("[data-sb-target]"))) {
				const i = this.focusCandidates(el.getAttr("data-sb-target") ?? "").indexOf(t);
				if (i >= 0 && i < rank) [best, rank] = [el, i];
				if (rank === 0) break;
			}
			return best;
		};
		let best = partOf(target);
		// Una opción de clase que la plantilla no enseña, o en un desplegable cerrado: su entrada.
		const entry = /^(.+):option:\d+$/.exec(target)?.[1];
		if (entry && (!best || best.getBoundingClientRect().height === 0)) best = partOf(entry);
		const scroller = this.previewEl.parentElement;
		if (!best || !scroller) return;
		const box = best.getBoundingClientRect();
		const view = scroller.getBoundingClientRect();
		if (box.height === 0 || (box.top >= view.top && box.bottom <= view.bottom)) return;
		revealAndFlash(best, scroller.clientHeight);
	}

	private async openNote(evt?: MouseEvent): Promise<void> {
		if (!this.file) return;
		commitTags(this.formEl);
		await this.flushSave();
		const mod = evt ? Keymap.isModEvent(evt) : false;
		// Ya en modo lectura (1.9.3), sin pasar por el de edición.
		const view = { state: { mode: "preview" } };
		if (mod) return this.app.workspace.getLeaf(mod).openFile(this.file, view);
		this.leaving = true;
		try {
			await this.leaf.openFile(this.file, view);
		} finally {
			this.leaving = false;
		}
	}

	async onClose(): Promise<void> {
		this.plugin.formLeaves.add(this.leaf);
		commitTags(this.formEl);
		this.split?.dispose();
		await this.flushSave();
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		if (this.echoTimer !== null) window.clearTimeout(this.echoTimer);
		this.echoTimer = null;
		this.previewComponent?.unload();
		await super.onClose();
	}

	// ------------------------------------------------------------ datos

	private noteDraft(): Draft {
		const fm = this.file ? this.app.metadataCache.getFileCache(this.file)?.frontmatter : undefined;
		return draftFromFrontmatter(fm, this.keys);
	}

	/**
	 * Las propiedades de la nota leídas del archivo, para cuando la caché de Obsidian aún no las tiene
	 * (al restaurar las pestañas al arrancar). Sin esto, el formulario empezaría vacío.
	 */
	private async noteDraftFromDisk(): Promise<Draft> {
		if (!this.file) return {};
		return draftFromFrontmatter(await frontmatterFromDisk(this.app, this.file), this.keys);
	}

	/** Carga el borrador de la nota. `reset`: empieza el historial de deshacer de cero. */
	private loadFromNote(reset: boolean, draft: Draft = this.noteDraft()): void {
		this.unread = false;
		this.prepare(draft, true);
		this.draft = draft;
		this.lastSaved = JSON.stringify(cleanDraft(this.draft, this.keys));
		if (reset) {
			this.history = [{ draft: JSON.stringify(this.draft) }];
			this.historyIndex = 0;
			this.pendingUsed = [];
			// Otra nota (o la misma, abierta de nuevo): las secciones vuelven a salir como por defecto.
			this.openSections.clear();
			this.onReset();
			this.split?.syncTitle();
		} else this.pushHistory();
		this.renderAll();
	}

	/**
	 * La nota cambió por fuera: el formulario se vuelve a cargar. Si no puede ser ahora (acaba de guardar, o se está
	 * escribiendo aquí), se mira al terminar (revisión del 14b, F6: antes no se miraba, y el siguiente guardado lo pisaba).
	 */
	private onExternalChange(): void {
		this.unread = false;
		if (this.saveTimer !== null) return; // hay cambios propios por guardar: mandan ellos
		const echo = this.lastWrite + ECHO_MS - Date.now();
		if (echo > 0) {
			this.unread = true;
			if (this.echoTimer !== null) window.clearTimeout(this.echoTimer);
			this.echoTimer = window.setTimeout(() => {
				this.echoTimer = null;
				if (this.unread) this.onExternalChange();
			}, echo);
			return;
		}
		// En otra ventana, el campo sigue siendo el activo de la suya aunque se esté trabajando en la principal.
		if (this.formEl?.contains(this.formEl.doc.activeElement) && (!this.split?.isOut || this.formEl.doc.hasFocus())) {
			this.unread = true; // se está escribiendo aquí
			return;
		}
		const note = this.noteDraft();
		// Sin su propiedad (borrada, o las propiedades a medio escribir en el código): se queda lo que había (1.12, punto 22).
		if (note[this.kindKey] === undefined) return;
		this.prepare(note, false);
		const now = JSON.stringify(cleanDraft(note, this.keys));
		if (now === this.lastSaved) return; // es lo que acabamos de guardar
		this.loadFromNote(false);
	}

	private pushHistory(): void {
		const json = JSON.stringify(this.draft);
		const same = sameDraft(json);
		const used = this.pendingUsed;
		// También sin paso: lo que se movió y volvió a su sitio no es del paso siguiente.
		this.pendingUsed = [];
		const last = this.history[this.historyIndex]?.draft;
		// Al dibujar el formulario se añaden listas y objetos vacíos: solos no son un paso (1.12, punto 48).
		if (last !== undefined && (json === last || same === sameDraft(last))) return;
		this.history = this.history.slice(0, this.historyIndex + 1);
		this.history.push({ draft: json, ...(used.length ? { used } : {}) });
		this.historyIndex = this.history.length - 1;
		this.updateHistoryButtons();
	}

	private updateHistoryButtons(): void {
		syncHistoryButtons(this.undoButton, this.redoButton, this.historyIndex, this.history.length);
		this.split?.syncHistory(this.historyIndex, this.history.length);
	}

	/** Tras cada cambio del formulario: vista previa enseguida, guardado y paso de deshacer al parar. */
	protected onFormChange(): void {
		this.schedulePreview();
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => void this.flushSave(), SAVE_DELAY_MS);
	}

	/**
	 * Lo gastado de la nota que se movió con un cambio del formulario (`remapUsed`): va con el paso de deshacer de ese
	 * cambio. Si falla, se avisa en la consola y se sigue: si no, el formulario no volvería a guardar (F5 del 14b).
	 */
	protected trackUsed(work: Promise<UsedMove | null>): Promise<unknown> {
		this.usedWork = this.usedWork
			.then(() => work)
			.then((r) => {
				if (r) this.pendingUsed.push(r);
			})
			.catch((e) => console.error("Strakes TTRPG: could not move the uses in the note", e));
		return this.usedWork;
	}

	/** Deshace (`back`) o rehace en la nota lo gastado que se movió con un paso. */
	protected async replayUsed(_moves: readonly UsedMove[], _back: boolean): Promise<void> {}

	/** Guarda ya lo pendiente (al cerrar, al cambiar de nota, antes de deshacer). */
	private flushSave(): Promise<void> {
		if (this.saveTimer === null) return Promise.resolve();
		window.clearTimeout(this.saveTimer);
		this.saveTimer = null;
		return this.track(this.saveNow());
	}

	/** Apunta en `saving` algo que escribe en la nota, para no cambiar de nota a medias. */
	private track<R>(work: Promise<R>): Promise<R> {
		this.saving = Promise.allSettled([this.saving, work]);
		return work;
	}

	private async saveNow(): Promise<void> {
		await this.usedWork;
		this.pushHistory();
		await this.save();
	}

	/** Que el próximo guardado escriba aunque el borrador sea el de la última vez. */
	protected forgetSaved(): void {
		this.lastSaved = "";
	}

	private async save(): Promise<void> {
		// Sin la propiedad de su tipo el borrador no salió de la nota (o no se leyó bien): no se escribe nada encima.
		if (!this.file || this.draft[this.kindKey] === undefined) return;
		const clean = JSON.stringify(cleanDraft(this.draft, this.keys));
		if (clean === this.lastSaved) return;
		const { file } = this;
		this.lastWrite = Date.now();
		try {
			await this.beforeWrite();
			this.lastSaved = clean;
			this.lastWrite = Date.now();
			await writeDraft(this.plugin, file, this.draft, this.keys);
			this.saveFailed = false;
		} catch (e) {
			// No se guardó: el próximo guardado lo vuelve a intentar aunque no cambie nada más. El aviso, una vez (1.12, punto 5).
			this.forgetSaved();
			console.error("Strakes TTRPG: could not save the form", file.path, e);
			if (!this.saveFailed) notify(T("sbForm.saveFailed", { name: file.basename }));
			this.saveFailed = true;
		}
	}

	/** Ctrl+Z y Ctrl+Y (`ui/history.ts`). */
	stepHistory(back: boolean): void {
		void this.track(back ? this.undo() : this.redo());
	}

	private async undo(): Promise<void> {
		commitTags(this.formEl);
		await this.flushSave();
		if (this.historyIndex <= 0) return;
		const used = this.history[this.historyIndex].used;
		this.historyIndex--;
		if (used) await this.replayUsed(used, true);
		await this.restore();
	}

	private async redo(): Promise<void> {
		commitTags(this.formEl);
		await this.flushSave();
		if (this.historyIndex >= this.history.length - 1) return;
		this.historyIndex++;
		const used = this.history[this.historyIndex].used;
		if (used) await this.replayUsed(used, false);
		await this.restore();
	}

	private async restore(): Promise<void> {
		this.draft = JSON.parse(this.history[this.historyIndex].draft) as Draft;
		this.renderAll();
		await this.save();
	}

	// ------------------------------------------------------------ dibujo

	/** Vuelve a dibujar el formulario con el mismo borrador: antes, lo escrito en un campo de etiquetas entra en él. */
	protected redraw(): void {
		commitTags(this.formEl);
		this.renderAll();
	}

	protected renderAll(): void {
		if (!this.formEl) return;
		this.stale = false;
		this.updateHistoryButtons();
		const restoreScroll = keepScroll(this.formEl);
		if (!this.file) {
			this.formEl.empty();
			this.formEl.createDiv({ cls: "strakes-sb-hint", text: T("sbForm.noFile") });
			this.previewEl.empty();
			return;
		}
		// Se sigue en el campo o el botón en uso (1.12, punto 45).
		const back = holdFocus(this.formEl);
		this.buildForm();
		back();
		// Los campos que crecen, a su alto antes de devolver el desplazamiento: si no, crecían después y el formulario saltaba (11c.6).
		fitGrowTexts(this.formEl);
		restoreScroll();
		this.followed = null;
		void this.renderPreview();
	}

	/**
	 * Lleva al campo del formulario marcado con `target` (o, si no está, al más cercano: `focusCandidates`): abre su
	 * sección, lo centra, le pone el cursor y lo resalta un momento.
	 */
	private focusTarget(target: string): void {
		const find = (t: string) => Array.from(this.formEl.querySelectorAll<HTMLElement>("[data-sb-target]")).find((x) => x.getAttr("data-sb-target") === t);
		let el: HTMLElement | undefined;
		for (const c of this.focusCandidates(target)) if ((el = find(c))) break;
		if (!el) return;
		this.split?.toFront();
		// Abre sus secciones y, si está en una tarjeta plegada (paso 11c.3g), la tarjeta.
		for (let p: HTMLElement | null = el; p && p !== this.formEl; p = p.parentElement) {
			if (p.instanceOf(HTMLDetailsElement)) p.open = true;
			else if (p.hasClass("is-folded")) p.dispatchEvent(new Event("strakes-unfold"));
		}
		const focusable = el.matches("input, textarea, select") ? el : el.querySelector<HTMLElement>("input:not([type=checkbox]), textarea, select, input");
		// Un grupo de varios campos (la línea de tipo) solo se resalta, sin poner el cursor en ninguno.
		if (!el.hasAttribute("data-sb-nofocus")) focusable?.focus({ preventScroll: true });
		// Y lo que va fuera de su grupo pero es suyo (Enjambre, de la línea de tipo; 1.10, paso 11c.3g).
		const own = el.getAttr("data-sb-target") ?? "";
		const flash = [el, ...Array.from(this.formEl.querySelectorAll<HTMLElement>("[data-sb-flash-with]")).filter((x) => x.getAttr("data-sb-flash-with") === own)];
		// Una sección o algo más alto que media pantalla, desde su principio; lo demás, centrado.
		revealAndFlash(el, this.formEl.clientHeight, { tall: el.matches("details"), flash });
	}

	protected schedulePreview(): void {
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		this.previewTimer = window.setTimeout(() => {
			this.previewTimer = null;
			void this.renderPreview();
		}, 150);
	}

	private async renderPreview(): Promise<void> {
		// Llamada directa con una pendiente: se dibuja una sola vez (1.12, punto 40).
		if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
		this.previewTimer = null;
		const { file } = this;
		if (!file) return;
		// Lo que haya que leer, antes de vaciar la vista previa (para que no parpadee).
		const draw = await this.preparePreview();
		if (this.file !== file) return; // ya es otra nota
		this.previewComponent?.unload();
		const component = (this.previewComponent = new Component());
		component.load();
		const restoreScroll = keepScroll(this.previewEl);
		this.previewEl.empty();
		await draw(this.previewEl, component);
		this.fitPreview();
		restoreScroll();
	}
}

/** La pestaña que tiene abierto el formulario (`viewType`) de la nota de esa ruta. */
function formLeaf(plugin: StrakesTTRPG, viewType: string, path: string): WorkspaceLeaf | undefined {
	return plugin.app.workspace.getLeavesOfType(viewType).find((l) => (l.getViewState().state as { file?: unknown } | undefined)?.file === path);
}

/** Si lo que se está viendo es el formulario de esa nota. */
export function isEditingForm(plugin: StrakesTTRPG, file: TFile): boolean {
	const view = plugin.app.workspace.getMostRecentLeaf()?.view;
	return view instanceof NoteFormView && view.file === file;
}

/**
 * Abre el formulario (`viewType`) de una nota. `where`: la pestaña donde se abre (la de la nota, que queda sustituida
 * por el formulario, como pidió el desarrollador; se vuelve con «Abrir la nota» o con la flecha atrás) o, como en
 * Obsidian, el valor de `Keymap.isModEvent` (Ctrl+clic: pestaña nueva…). Si el formulario de esa nota ya está abierto en
 * otra pestaña, la trae al frente.
 */
export async function openNoteForm(plugin: StrakesTTRPG, viewType: string, file: TFile, where: WorkspaceLeaf | PaneType | boolean = "tab"): Promise<void> {
	const { workspace } = plugin.app;
	const existing = formLeaf(plugin, viewType, file.path);
	if (existing) {
		await workspace.revealLeaf(existing);
		return;
	}
	const leaf = where instanceof WorkspaceLeaf ? where : workspace.getLeaf(where);
	await leaf.setViewState({ type: viewType, state: { file: file.path }, active: true });
	await workspace.revealLeaf(leaf);
}
