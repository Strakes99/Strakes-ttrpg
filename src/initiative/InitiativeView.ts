import { ItemView, Menu, WorkspaceLeaf, WorkspaceWindow } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { HistoryOwner, registerHistoryKeys } from "../ui/history";
import { confirmDialog } from "../ui/modals";
import { watchStatusBarGap } from "../ui/statusBarGap";
import { InitiativeDisplay, VIEW_TYPE_INITIATIVE } from "../types";
import { closeConditionCard, refreshConditionCard } from "./conditionUi";
import { closeMassConditions, showMassConditionMenu } from "./massConditions";
import { TurnStatblock } from "./turnStatblock";
import { buildAddForm, iconButton, renderCombatantRow, RowsContext } from "./combatantRows";
import { chooseAndLoadEncounter, saveEncounterDialog } from "./encounterUi";
import { showNoticeHistory } from "../links/linkPopover";

/**
 * Lo escrito sin guardar en el campo que se redibujó, en el nuevo (revisión del 14b de la 1.10, V1: los PG se perdían a medio
 * escribir). El navegador no cuenta como escrito lo que se pone desde aquí: si no se escribe nada más, al salir del campo o
 * con Intro no avisaría del cambio, así que se avisa.
 */
export function keepTyped(el: HTMLInputElement, text: string): void {
	el.value = text;
	el.dataset.typing = "true";
	const commit = () => {
		if (el.isConnected && el.dataset.typing) el.dispatchEvent(new Event("change", { bubbles: true }));
	};
	el.addEventListener("blur", commit);
	el.addEventListener("keyup", (evt) => {
		if (evt.key === "Enter") commit();
	});
}

/** Panel del DM para gestionar el orden de iniciativa. */
export class InitiativeView extends ItemView implements HistoryOwner {
	private listEl!: HTMLElement;
	private headerEl!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private plugin: StrakesTTRPG) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_INITIATIVE;
	}
	getDisplayText(): string {
		return T("initiativeView.initiative");
	}
	getIcon(): string {
		return "swords";
	}

	/** Ctrl+Z y Ctrl+Y (`ui/history.ts`). */
	stepHistory(back: boolean): void {
		if (back) this.tracker.undo();
		else this.tracker.redo();
	}

	async onOpen(): Promise<void> {
		registerHistoryKeys(this.plugin, this);
		const root = this.contentEl;
		root.empty();
		root.addClass("strakes-init");
		// Statblock del turno (1.5, paso 5): panel a la izquierda en una ventana aparte; el tracker, en su columna.
		this.sbPanel = root.createDiv("strakes-init-sbpanel");
		this.buildDivider(root.createDiv("strakes-init-divider"));
		const main = root.createDiv("strakes-init-main");
		this.headerEl = main.createDiv("strakes-init-header");
		// El formulario de alta, arriba y oculto hasta pulsar «+» (2026-11-28; empieza siempre cerrado).
		this.formEl = main.createDiv("strakes-init-add is-hidden");
		this.form = buildAddForm(this.formEl, this.rows);
		this.listEl = main.createDiv("strakes-init-list");
		// Lo escrito en un campo y sin guardar todavía, para conservarlo al redibujar (`keepTyped`).
		const typing = (evt: Event, on: boolean) => {
			const input = evt.target as HTMLElement;
			if (on) input.dataset.typing = "true";
			else delete input.dataset.typing;
		};
		this.listEl.addEventListener("input", (evt) => typing(evt, true));
		this.listEl.addEventListener("change", (evt) => typing(evt, false));
		this.turnStatblock = new TurnStatblock(this.plugin, this);
		this.registerEvent(this.plugin.events.on("combat", () => this.scheduleRender()));
		this.registerEvent(this.plugin.events.on("settings", () => this.scheduleRender()));
		// Los SVG se cargan tras el arranque: redibujar los iconos de las condiciones.
		this.registerEvent(this.plugin.events.on("icons", () => this.scheduleRender()));
		this.updateGap = watchStatusBarGap(this, root);
		// Mover el panel entre la mitad superior/inferior de la barra lateral.
		// …y al mover el tracker a otra ventana (o volverlo), el statblock del turno cambia de panel a flotante.
		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				this.updateGap?.();
				this.scheduleRender();
			}),
		);
		this.render();
		this.fitListGutter();
	}

	private updateGap: (() => void) | null = null;

	onResize(): void {
		this.updateGap?.();
		this.fitListGutter();
	}

	/**
	 * El hueco de la barra de desplazamiento de la lista (siempre reservado, `scrollbar-gutter: stable`: si no, al abrir el
	 * formulario de alta aparecía la barra y estrechaba las filas; visto por el desarrollador el 2026-12-07) va en el margen
	 * de la derecha de la vista, hasta 8 px: las filas quedan alineadas con la cabecera.
	 */
	private fitListGutter(): void {
		const list = this.listEl;
		if (!list?.isConnected) return;
		const gutter = Math.max(0, Math.min(8, list.offsetWidth - list.clientWidth));
		list.setCssProps({ "--strakes-init-gutter": `${gutter}px` });
	}

	private get tracker() {
		return this.plugin.tracker;
	}

	/** Filas y formulario (`combatantRows.ts`; su menú de la fila y el del pergamino, también en la ventana Encuentros). */
	private get rows(): RowsContext {
		return { plugin: this.plugin, tracker: this.plugin.tracker, locked: this.locked };
	}

	/**
	 * Modo bloqueado (1.5.1, paso 7): el candado junto a ⋮. **Empieza siempre cerrado** y no se recuerda (decidido por
	 * el desarrollador el 2026-11-29). Cerrado, el formulario de alta se oculta y «+» no lo abre.
	 */
	private locked = true;

	private toggleLock(): void {
		this.locked = !this.locked;
		if (this.locked && this.formOpen) {
			this.formOpen = false;
			this.formEl?.addClass("is-hidden");
		}
		this.render();
	}

	private form: { focus: () => void } | null = null;
	private formEl: HTMLElement | null = null;
	/** El formulario de alta, abierto («+»): se queda abierto para añadir varios seguidos. */
	private formOpen = false;

	private toggleForm(): void {
		if (this.locked) return;
		this.formOpen = !this.formOpen;
		this.formEl?.toggleClass("is-hidden", !this.formOpen);
		this.renderHeader();
		if (this.formOpen) this.form?.focus();
	}

	private renderTimer: number | null = null;

	/**
	 * Re-renderiza en el siguiente tick: así, si el cambio vino de salir de un campo
	 * con Tab, el foco ya está en el siguiente campo y podemos restaurarlo.
	 */
	private scheduleRender(): void {
		if (this.renderTimer !== null) return;
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = null;
			this.render();
		}, 0);
	}

	async onClose(): Promise<void> {
		closeConditionCard();
		closeMassConditions();
		this.turnStatblock?.destroy();
	}

	private sbPanel!: HTMLElement;
	private turnStatblock: TurnStatblock | null = null;

	/** ¿Está el tracker en una ventana aparte? (entonces, el statblock del turno va en el panel de la izquierda) */
	private inPopout(): boolean {
		return this.leaf.getContainer() instanceof WorkspaceWindow;
	}

	/**
	 * División entre los statblocks y el tracker en la ventana aparte (pedido del desarrollador, 2026-11-28): se
	 * arrastra y guarda el ancho **del tracker** (`trackerPopoutWidth`), para que al maximizar la ventana
	 * crezcan los statblocks y el tracker se quede estrecho.
	 */
	private buildDivider(divider: HTMLElement): void {
		divider.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const root = this.contentEl;
			const win = root.win;
			let width = this.plugin.settings.trackerPopoutWidth;
			const move = (ev: PointerEvent) => {
				const r = root.getBoundingClientRect();
				width = Math.round(Math.max(240, Math.min(r.right - ev.clientX - 8, r.width - 200)));
				root.setCssProps({ "--strakes-tracker-width": `${width}px` });
			};
			const up = () => {
				win.removeEventListener("pointermove", move);
				win.removeEventListener("pointerup", up);
				this.plugin.settings.trackerPopoutWidth = width;
				void this.plugin.saveSettings();
			};
			win.addEventListener("pointermove", move);
			win.addEventListener("pointerup", up);
		});
	}

	/** Statblock del turno: panel en una ventana aparte; en la principal, la flotante si está encendida. */
	private renderTurnStatblock(): void {
		const popout = this.inPopout();
		this.contentEl.toggleClass("is-popout", popout);
		this.contentEl.setCssProps({ "--strakes-tracker-width": `${this.plugin.settings.trackerPopoutWidth}px` });
		const mode = popout ? "panel" : this.plugin.settings.turnStatblockFloat ? "float" : "off";
		this.turnStatblock?.update(mode, this.sbPanel, this.contentEl);
	}

	private render(): void {
		const active = this.contentEl.doc.activeElement as HTMLInputElement | null;
		const focusKey = active && this.listEl.contains(active) ? active.dataset.focusKey : undefined;
		const selStart = active?.selectionStart ?? null;
		const selEnd = active?.selectionEnd ?? null;
		let typed = focusKey && active?.dataset.typing ? active.value : null;
		// Por si el navegador guarda el campo al quitarlo: entonces ya no queda nada por guardar.
		if (active && typed !== null) {
			delete active.dataset.typing;
			active.addEventListener("change", () => (typed = null), { once: true });
		}
		// 1.5.1, paso 1: al vaciar la lista se perdía el desplazamiento y el tracker volvía arriba (al aplicar daño o
		// cambiar una iniciativa con más combatientes de los que caben). Se guarda y se repone; también el de la vista,
		// por si es ella la que se desplaza.
		const listScroll = this.listEl.scrollTop;
		const viewScroll = this.contentEl.scrollTop;
		this.renderHeader();
		this.renderList();
		// Antes de rehacer la ficha de la condición, que se coloca junto a su icono.
		this.listEl.scrollTop = listScroll;
		this.contentEl.scrollTop = viewScroll;
		// La ficha de una condición abierta pasa a su icono nuevo y se rehace (sus datos se editan dentro, 1.5).
		refreshConditionCard(this.listEl, this.tracker);
		this.renderTurnStatblock();
		if (focusKey) {
			const el = this.listEl.querySelector<HTMLInputElement>(`[data-focus-key="${focusKey}"]`);
			if (el) {
				if (typed !== null) keepTyped(el, typed);
				el.focus({ preventScroll: true });
				if (selStart !== null && selEnd !== null) el.setSelectionRange(selStart, selEnd);
			}
		}
	}

	// ---------- Cabecera ----------

	private renderHeader(): void {
		const h = this.headerEl;
		h.empty();
		// «Jugadores» arriba y la ronda con los turnos debajo (2026-11-28): los avisos de Obsidian salen arriba a la
		// derecha y tapaban «Siguiente turno».
		const show = h.createDiv("strakes-init-show");
		show.createSpan({ text: T("initiativeView.players") });
		const seg = show.createDiv("strakes-segmented");
		const modes: [InitiativeDisplay, string][] = [
			["off", T("initiativeView.hidden")],
			["overlay", T("initiativeView.list")],
			["cards", T("initiativeView.cards")],
		];
		for (const [mode, label] of modes) {
			const b = seg.createEl("button", { text: label });
			if (this.plugin.settings.initiativeDisplay === mode) b.addClass("is-active");
			b.onclick = async () => {
				this.plugin.settings.initiativeDisplay = mode;
				if (mode !== "off") this.plugin.settings.lastInitiativeDisplay = mode;
				await this.plugin.saveSettings();
				this.plugin.events.trigger("settings");
				if (mode !== "off") await this.plugin.openPlayerScreen(false);
			};
		}
		iconButton(show, "monitor", T("initiativeView.openPlayerScreen"), () => this.plugin.openPlayerScreen(true));

		// La ronda (ocupa las dos líneas) y los botones (2026-11-28): arriba, el combate (turnos, añadir, deshacer y
		// rehacer); abajo, las herramientas (encuentros, statblock del turno, historial de avisos y ⋮ con lo
		// destructivo), pegadas a la derecha.
		const top = h.createDiv("strakes-init-top");
		top.createDiv({ cls: "strakes-init-round", text: T("initiativeView.round", { round: this.tracker.state.round }) });
		const grid = top.createDiv("strakes-init-buttons");
		const row1 = grid.createDiv("strakes-init-btnrow");
		iconButton(row1, "chevron-left", T("initiativeView.previousTurn"), () => this.tracker.prev());
		iconButton(row1, "chevron-right", T("initiativeView.nextTurn"), () => this.tracker.next(), "mod-cta");
		const add = iconButton(row1, "plus", this.formOpen ? T("initiativeView.hideAddForm") : T("initiativeView.showAddForm"), () => this.toggleForm());
		add.toggleClass("is-active", this.formOpen);
		(add as HTMLButtonElement).disabled = this.locked;
		// Condiciones en masa (1.5.1, paso 8): junto a «+»; también con el candado cerrado (las condiciones se pueden).
		const mass = iconButton(row1, "test-tubes", T("initiativeView.massConditions"), (evt) => showMassConditionMenu(evt, this.plugin, this.tracker, mass));
		const undo = iconButton(row1, "undo-2", T("initiativeView.undo"), () => this.tracker.undo());
		(undo as HTMLButtonElement).disabled = !this.tracker.canUndo;
		const redo = iconButton(row1, "redo-2", T("initiativeView.redo"), () => this.tracker.redo());
		(redo as HTMLButtonElement).disabled = !this.tracker.canRedo;
		const row2 = grid.createDiv("strakes-init-btnrow");
		// Encuentros: clic, la ventana; clic derecho, guardar o cargar uno.
		const lib = iconButton(row2, "library", T("initiativeView.encountersButton"), () => void this.plugin.openEncounters());
		lib.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			const m = new Menu();
			m.addItem((i) => i.setTitle(T("encounters.saveAs")).setIcon("save").onClick(() => saveEncounterDialog(this.plugin)));
			m.addItem((i) => i.setTitle(T("encounters.loadOne")).setIcon("folder-open").onClick(() => void chooseAndLoadEncounter(this.plugin)));
			m.showAtMouseEvent(evt);
		});
		// Statblock del turno en una ficha flotante (en una ventana aparte va siempre en el panel: sin este botón).
		if (!this.inPopout()) {
			const on = this.plugin.settings.turnStatblockFloat;
			const sbBtn = iconButton(row2, "scroll-text", on ? T("initiativeView.turnStatblockHide") : T("initiativeView.turnStatblockShow"), () => void this.turnStatblock?.setFloat(!on));
			sbBtn.toggleClass("is-active", on);
		}
		if (this.plugin.settings.noticeHistory) {
			const bell = iconButton(row2, "bell", T("initiativeView.noticeHistory"), () => showNoticeHistory(this.plugin, bell));
		}
		const lock = iconButton(row2, this.locked ? "lock" : "lock-open", this.locked ? T("initiativeView.unlockCombat") : T("initiativeView.lockCombat"), () => this.toggleLock());
		lock.addClass("strakes-init-lock");
		iconButton(row2, "more-vertical", T("initiativeView.moreOptions"), (evt) => this.moreMenu(evt));
	}

	/** ⋮: lo destructivo (2026-11-28; se puede deshacer con ↶). */
	private moreMenu(evt: MouseEvent): void {
		const m = new Menu();
		m.addItem((i) => i.setTitle(T("initiativeView.restartCombatRound1")).setIcon("rotate-ccw").onClick(() => this.tracker.restart()));
		m.addItem((i) =>
			i
				.setTitle(T("initiativeView.removeEnemiesKeepPcsAnd"))
				.setWarning(true)
				.setIcon("user-minus")
				.onClick(() => this.tracker.clearMonsters()),
		);
		m.addItem((i) =>
			i
				.setTitle(T("initiativeView.clearAll"))
				.setWarning(true)
				.setIcon("trash-2")
				.onClick(async () => {
					if (await confirmDialog(this.app, T("initiativeView.clearInitiative"), T("initiativeView.removeAllCombatants")))
						this.tracker.clearAll();
				}),
		);
		m.showAtMouseEvent(evt);
	}

	// ---------- Lista ----------

	private renderList(): void {
		const list = this.listEl;
		list.empty();
		const combatants = this.tracker.combatants;
		if (!combatants.length) {
			list.createDiv({ cls: "strakes-init-empty", text: T("initiativeView.noCombatantsAddSomeBelow") });
			return;
		}
		for (const c of combatants) renderCombatantRow(list, this.rows, c);
	}
}
