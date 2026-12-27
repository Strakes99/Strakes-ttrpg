import { debounce, ItemView, Platform, Scope, WorkspaceLeaf } from "obsidian";
import { T, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { syncHistoryButtons } from "../statblock/previewActions";
import { HistoryOwner, registerHistoryKeys } from "./history";

/**
 * Lo que se edita, en otra ventana (1.11, paso 6b; Z19, diseño aprobado el 2026-12-27): el formulario pasa a una ventana de
 * Obsidian y su vista previa se queda en la pestaña, a todo el ancho. Es el mismo elemento, movido: las dos mitades siguen
 * conectadas como dentro. Al cerrar la ventana vuelve a su sitio; al cerrar la pestaña, la ventana se cierra. En el editor
 * de plantillas (paso 6b.2) son dos: la barra de arriba y el panel de opciones.
 */
export const VIEW_TYPE_SPLIT_WINDOW = "strakes-form-window";

/** El tamaño de la primera vez; después, el último (`formWindow`). */
const FIRST_SIZE = { width: 800, height: 900 };

export interface SplitWindowOptions {
	/** Lo que se mueve, de arriba abajo, y la fila de la que sale cada parte (vuelve a ser su primer elemento). */
	parts: { el: HTMLElement; row: HTMLElement }[];
	title: () => string;
	/** El botón de la cabecera: sacarlo y devolverlo. */
	out: TranslationKey;
	back: TranslationKey;
	/** Ya está en su ventana, o de vuelta: volver a dibujarlo (sus medidas y observadores son de cada ventana). */
	moved: () => void;
}

/** De qué pestaña es cada ventana. Una que Obsidian recupera al arrancar no es de ninguna. */
const splits = new WeakMap<WorkspaceLeaf, SplitWindow>();

export class SplitWindow {
	private view: SplitWindowView | null = null;
	private opening = false;
	private disposed = false;
	private button: HTMLElement | null = null;
	private steps: [index: number, count: number] = [0, 1];

	constructor(
		readonly owner: ItemView & HistoryOwner,
		readonly plugin: StrakesTTRPG,
		readonly o: SplitWindowOptions,
	) {}

	get isOut(): boolean {
		return this.view !== null;
	}

	/** El botón, en la cabecera de la pestaña. En el móvil no hay ventanas. */
	addButton(): void {
		if (!Platform.isDesktopApp) return;
		this.button = this.owner.addAction("picture-in-picture-2", T(this.o.out), () => void this.toggle());
	}

	async toggle(): Promise<void> {
		if (this.view) return this.view.leaf.detach();
		if (this.opening) return;
		this.opening = true;
		try {
			const leaf = this.plugin.app.workspace.openPopoutLeaf({ size: this.plugin.settings.formWindow ?? FIRST_SIZE });
			splits.set(leaf, this);
			await leaf.setViewState({ type: VIEW_TYPE_SPLIT_WINDOW, active: true });
			// La pestaña se cerró mientras se abría la ventana.
			if (this.disposed) leaf.detach();
			else if (this.view) {
				this.syncTitle();
				this.o.moved();
			}
		} finally {
			this.opening = false;
		}
	}

	/** La ventana está lista: pasa a ella. */
	arrive(view: SplitWindowView): void {
		this.view = view;
		this.move();
	}

	/** Se cierra la ventana: vuelve a su sitio. */
	leave(): void {
		if (!this.view) return;
		this.view = null;
		if (this.disposed) return;
		this.move();
		this.o.moved();
	}

	/** Pone cada parte en la ventana o en su fila, la primera, con su desplazamiento (se pierde al moverla). */
	private move(): void {
		for (const { el, row } of [...this.o.parts].reverse()) {
			const top = el.scrollTop;
			(this.view?.contentEl ?? row).prepend(el);
			el.scrollTop = top;
		}
		this.owner.containerEl.toggleClass("is-split-out", this.isOut);
		this.button?.toggleClass("is-active", this.isOut);
		this.button?.setAttr("aria-label", T(this.isOut ? this.o.back : this.o.out));
		this.syncHistory(...this.steps);
	}

	/** Se cierra la pestaña: la ventana también. */
	dispose(): void {
		this.disposed = true;
		this.view?.leaf.detach();
	}

	/** Trae la ventana delante, con ella activa. */
	toFront(): void {
		if (!this.view) return;
		const { workspace } = this.plugin.app;
		workspace.setActiveLeaf(this.view.leaf, { focus: false });
		void workspace.revealLeaf(this.view.leaf);
	}

	/** El título de la ventana, al cambiar de nota. */
	syncTitle(): void {
		this.view?.syncTitle();
	}

	/** Deshacer y rehacer, en la ventana mientras está fuera (los de la pestaña no se ven: CSS). */
	syncHistory(index: number, count: number): void {
		this.steps = [index, count];
		this.view?.syncHistory(index, count);
	}
}

export class SplitWindowView extends ItemView implements HistoryOwner {
	/** Lo que se abre no sustituye al formulario, y la nota activa sigue siendo la de la ventana principal. */
	navigation = false;
	private readonly split: SplitWindow | undefined;
	private undoButton: HTMLElement | undefined;
	private redoButton: HTMLElement | undefined;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: StrakesTTRPG,
	) {
		super(leaf);
		this.split = splits.get(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_SPLIT_WINDOW;
	}

	getDisplayText(): string {
		// Obsidian lo pide ya en el constructor de la vista.
		return this.split?.o.title() ?? "";
	}

	getIcon(): string {
		return this.split?.owner.getIcon() ?? "picture-in-picture-2";
	}

	stepHistory(back: boolean): void {
		this.split?.owner.stepHistory(back);
	}

	async onOpen(): Promise<void> {
		const { split } = this;
		if (!split) {
			// La de la última vez, al arrancar: el formulario empieza en su pestaña.
			window.setTimeout(() => this.leaf.detach(), 0);
			return;
		}
		this.contentEl.addClass("strakes-split-window");
		// `addAction` pone cada botón delante de los anteriores: van al revés.
		this.redoButton = this.addAction("redo-2", T("sbForm.redo"), () => this.stepHistory(false));
		this.undoButton = this.addAction("undo-2", T("sbForm.undo"), () => this.stepHistory(true));
		this.addAction("picture-in-picture-2", T(split.o.back), () => void split.toggle()).addClass("strakes-action-apart");
		this.scope = new Scope(this.app.scope);
		// Escape cierra lo que se está viendo: la ventana. En la pestaña, el formulario.
		this.scope.register([], "Escape", () => {
			void split.toggle();
			return false;
		});
		registerHistoryKeys(this.plugin, this);
		split.arrive(this);
		// Arrastrada a otra ventana: sus observadores son de la de antes.
		this.register(this.containerEl.onWindowMigrated(() => split.isOut && split.o.moved()));
	}

	async onClose(): Promise<void> {
		this.split?.leave();
	}

	onResize(): void {
		this.saveSize();
	}

	/** Recuerda el tamaño (el de fuera, como guarda Obsidian sus ventanas); maximizada, no. */
	private saveSize = debounce(
		() => {
			const { win } = this.containerEl;
			// Acoplada en la ventana principal, su tamaño no es el del formulario (revisión de la 1.11, R7).
			if (win === window) return;
			const size = { width: win.outerWidth, height: win.outerHeight };
			const s = this.plugin.settings;
			if (!this.split?.isOut || !size.width || !size.height) return;
			if (size.width >= win.screen.availWidth && size.height >= win.screen.availHeight) return;
			if (s.formWindow?.width === size.width && s.formWindow.height === size.height) return;
			s.formWindow = size;
			void this.plugin.saveSettings();
		},
		500,
		true,
	);

	syncTitle(): void {
		this.containerEl.querySelector(".view-header-title")?.setText(this.getDisplayText());
		// El de la pestaña: no está en la API pública.
		(this.leaf as { updateHeader?: () => void }).updateHeader?.();
	}

	syncHistory(index: number, count: number): void {
		syncHistoryButtons(this.undoButton, this.redoButton, index, count);
	}
}
