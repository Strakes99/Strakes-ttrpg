import { ItemView, Menu, MenuItem, setTooltip, WorkspaceLeaf, WorkspaceWindow } from "obsidian";
import { initiativeShown, toggleInitiative } from "../player/initiativeDisplay";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { showMenu } from "../ui/menu";
import { holdButton, holdField, watchTyping } from "../ui/typing";
import { afterPress } from "../ui/pressed";
import { HistoryOwner, registerHistoryKeys } from "../ui/history";
import { watchStatusBarGap } from "../ui/statusBarGap";
import { VIEW_TYPE_INITIATIVE } from "../types";
import { closeConditionCard, refreshConditionCard } from "./conditionUi";
import { closeMassConditions, showMassConditionMenu } from "./massConditions";
import { TurnStatblock } from "./turnStatblock";
import { buildAddForm, iconButton, renderCombatantRow, RowsContext } from "./combatantRows";
import { chooseAndLoadEncounter, saveEncounterDialog } from "./encounterUi";
import { EncounterLinkModal, renderEncounterLinks, watchEncounterLinks } from "./encounterLinks";
import { showNoticeHistory } from "../links/linkPopover";

/** Panel del DM para gestionar el orden de iniciativa. */
export class InitiativeView extends ItemView implements HistoryOwner {
	private listEl!: HTMLElement;
	private headerEl!: HTMLElement;
	/** Las notas y los mapas del combate, al pie (1.12, paso 5). */
	private linksEl!: HTMLElement;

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
		this.whenFree = afterPress(root);
		// Statblock del turno (1.5, paso 5): panel a la izquierda en una ventana aparte; el tracker, en su columna.
		this.sbPanel = root.createDiv("strakes-init-sbpanel");
		this.buildDivider(root.createDiv("strakes-init-divider"));
		const main = root.createDiv("strakes-init-main");
		this.headerEl = main.createDiv("strakes-init-header");
		// El formulario de alta, arriba y oculto hasta pulsar «+» (2026-11-28; empieza siempre cerrado).
		this.formEl = main.createDiv("strakes-init-add is-hidden");
		this.form = buildAddForm(this.formEl, this.rows);
		this.listEl = main.createDiv("strakes-init-list");
		this.linksEl = main.createDiv("strakes-init-links");
		watchEncounterLinks(this, this.app, () => this.tracker.links, () => this.scheduleRender());
		// Lo escrito a medias en un campo se conserva al redibujar; Esc lo descarta.
		watchTyping(this.listEl);
		watchTyping(this.formEl);
		this.turnStatblock = new TurnStatblock(this.plugin, this);
		this.registerEvent(this.plugin.events.on("combat", () => this.scheduleRender()));
		this.registerEvent(this.plugin.events.on("settings", () => this.scheduleRender()));
		this.registerEvent(this.plugin.events.on("player-screen", () => this.scheduleRender()));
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
	 * el desarrollador el 2026-11-29). Protege lo que ya está en el combate: cerrado, se puede añadir y poner la iniciativa
	 * que falte, pero no borrar combatientes (1.12, Z1 y Z2).
	 */
	private locked = true;

	/** Para quien borra combatientes desde fuera del tracker (cargar un encuentro reemplazando; `combatIsLocked`). */
	get combatLocked(): boolean {
		return this.locked;
	}

	private toggleLock(): void {
		this.locked = !this.locked;
		this.render();
	}

	private form: { focus: () => void } | null = null;
	private formEl: HTMLElement | null = null;
	/** El formulario de alta, abierto («+»): se queda abierto para añadir varios seguidos. */
	private formOpen = false;

	private toggleForm(): void {
		this.formOpen = !this.formOpen;
		this.formEl?.toggleClass("is-hidden", !this.formOpen);
		this.renderHeader();
		if (this.formOpen) this.form?.focus();
	}

	private renderTimer: number | null = null;
	/** Espera a soltar el ratón para redibujar (`afterPress`). */
	private whenFree: (run: () => void) => void = (run) => run();

	/**
	 * Re-renderiza en el siguiente tick: así, si el cambio vino de salir de un campo
	 * con Tab, el foco ya está en el siguiente campo y podemos restaurarlo.
	 */
	private scheduleRender(): void {
		if (this.renderTimer !== null) return;
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = null;
			this.whenFree(() => this.render());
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
		const back = holdField(this.listEl);
		// 1.5.1, paso 1: al vaciar la lista se perdía el desplazamiento y el tracker volvía arriba (al aplicar daño o
		// cambiar una iniciativa con más combatientes de los que caben). Se guarda y se repone; también el de la vista,
		// por si es ella la que se desplaza.
		const listScroll = this.listEl.scrollTop;
		const viewScroll = this.contentEl.scrollTop;
		const linksScroll = this.linksEl.scrollTop;
		this.renderHeader();
		this.renderList();
		this.renderLinks();
		// Antes de rehacer la ficha de la condición, que se coloca junto a su icono.
		this.listEl.scrollTop = listScroll;
		this.contentEl.scrollTop = viewScroll;
		this.linksEl.scrollTop = linksScroll;
		// La ficha de una condición abierta pasa a su icono nuevo y se rehace (sus datos se editan dentro, 1.5).
		refreshConditionCard(this.listEl, this.tracker);
		this.renderTurnStatblock();
		back();
	}

	// ---------- Cabecera ----------

	private renderHeader(): void {
		const h = this.headerEl;
		// «Siguiente turno» con Intro, varias veces seguidas.
		const back = holdButton(h);
		h.empty();
		// La ronda (ocupa las dos líneas) y los botones, pegados a la derecha: arriba, las herramientas (pantalla de jugadores,
		// encuentros, statblock del turno, historial de avisos, candado y ⋯ con lo destructivo); abajo, el combate (turnos,
		// añadir, condiciones, deshacer y rehacer). En ese orden porque los avisos de Obsidian salen arriba a la derecha y
		// tapaban «Siguiente turno» (2026-11-28; las filas, así desde la 1.12, paso 5).
		const top = h.createDiv("strakes-init-top");
		top.createDiv({ cls: "strakes-init-round", text: T("initiativeView.round", { round: this.tracker.state.round }) });
		const grid = top.createDiv("strakes-init-buttons");
		const tools = grid.createDiv("strakes-init-btnrow");
		// Los jugadores ven la iniciativa, o no (con su ventana cerrada, tampoco). Lista o Tarjetas, en los ajustes (1.12, paso 5).
		const shown = initiativeShown(this.plugin);
		iconButton(tools, shown ? "monitor" : "monitor-off", T(shown ? "initiativeView.hideInitiative" : "initiativeView.showInitiative"), () => void toggleInitiative(this.plugin));
		// Encuentros: clic, la ventana; clic derecho, guardar o cargar uno.
		const lib = iconButton(tools, "library", T("initiativeView.encountersButton"), () => void this.plugin.openEncounters());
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
			const sbBtn = iconButton(tools, "scroll-text", on ? T("initiativeView.turnStatblockHide") : T("initiativeView.turnStatblockShow"), () => void this.turnStatblock?.setFloat(!on));
			sbBtn.toggleClass("is-active", on);
		}
		if (this.plugin.settings.noticeHistory) {
			const bell = iconButton(tools, "bell", T("initiativeView.noticeHistory"), () => showNoticeHistory(this.plugin, bell));
		}
		const lock = iconButton(tools, this.locked ? "lock" : "lock-open", this.locked ? T("initiativeView.unlockCombat") : T("initiativeView.lockCombat"), () => this.toggleLock());
		lock.addClass("strakes-init-lock");
		iconButton(tools, "more-horizontal", T("initiativeView.moreOptions"), (evt) => this.moreMenu(evt));
		const combat = grid.createDiv("strakes-init-btnrow");
		iconButton(combat, "chevron-left", T("initiativeView.previousTurn"), () => this.tracker.prev());
		iconButton(combat, "chevron-right", T("initiativeView.nextTurn"), () => this.tracker.next(), "mod-cta");
		const add = iconButton(combat, "plus", this.formOpen ? T("initiativeView.hideAddForm") : T("initiativeView.showAddForm"), () => this.toggleForm());
		add.toggleClass("is-active", this.formOpen);
		// Condiciones en masa (1.5.1, paso 8): junto a «+»; también con el candado cerrado (las condiciones se pueden).
		const mass = iconButton(combat, "test-tubes", T("initiativeView.massConditions"), (evt) => showMassConditionMenu(evt, this.plugin, this.tracker, mass));
		const undo = iconButton(combat, "undo-2", T("initiativeView.undo"), () => this.tracker.undo());
		(undo as HTMLButtonElement).disabled = !this.tracker.canUndo;
		const redo = iconButton(combat, "redo-2", T("initiativeView.redo"), () => this.tracker.redo());
		(redo as HTMLButtonElement).disabled = !this.tracker.canRedo;
		back();
	}

	/** Una opción de menú que el candado cerrado desactiva: el motivo sale al pasar el cursor por ella (toda la fila, no solo el texto). */
	private lockable(i: MenuItem, title: string, whyLocked: string): MenuItem {
		const text = createSpan({ text: title });
		const content = createFragment();
		content.append(text);
		i.setTitle(content).setDisabled(this.locked);
		if (this.locked) setTooltip(text.closest<HTMLElement>(".menu-item") ?? text, whyLocked);
		return i;
	}

	/** ⋯: enlazar notas y mapas (1.12) y lo destructivo (2026-11-28; se puede deshacer con ↶). Con el candado cerrado, lo que borra, desactivado (Z2). */
	private moreMenu(evt: MouseEvent): void {
		const m = new Menu();
		const erase = (i: MenuItem, title: string, whyLocked: string) => this.lockable(i, title, whyLocked).setWarning(true);
		m.addItem((i) =>
			this.lockable(i, T("initiativeView.addLink"), T("initiativeView.unlockToChangeLinks"))
				.setIcon("link")
				.onClick(() => this.addLink()),
		);
		m.addSeparator();
		m.addItem((i) => i.setTitle(T("initiativeView.restartCombatRound1")).setIcon("rotate-ccw").onClick(() => this.tracker.restart()));
		// También con el candado cerrado: ya no actúan (1.12, paso 2b).
		m.addItem((i) =>
			i
				.setTitle(T("initiativeView.removeDefeated"))
				.setIcon("user-x")
				.setWarning(true)
				.setDisabled(!this.tracker.hasDefeated)
				.onClick(() => this.tracker.removeDefeated()),
		);
		m.addItem((i) =>
			erase(i, T("initiativeView.removeEnemiesKeepPcsAnd"), T("initiativeView.unlockToRemoveEnemies"))
				.setIcon("user-minus")
				.onClick(() => this.tracker.clearMonsters()),
		);
		m.addItem((i) =>
			erase(i, T("initiativeView.clearAll"), T("initiativeView.unlockToClearAll"))
				.setIcon("trash-2")
				.onClick(() => this.tracker.clearAll()),
		);
		showMenu(m, evt);
	}

	// ---------- Notas y mapas ----------

	private addLink(): void {
		new EncounterLinkModal(this.app, this.tracker.links, (path) => this.tracker.addLink(path)).open();
	}

	/** La fila del pie, solo con algún enlace. Con el candado cerrado se abren, pero no se añaden ni se quitan. */
	private renderLinks(): void {
		const el = this.linksEl;
		const back = holdButton(el);
		el.empty();
		const { links } = this.tracker;
		el.toggleClass("is-hidden", !links.length);
		if (!links.length) return;
		const list = el.createDiv("strakes-init-link-list");
		renderEncounterLinks(this.app, list, links, {
			wrap: () => list.createSpan("strakes-init-link"),
			...(this.locked ? {} : { remove: (path: string) => this.tracker.removeLink(path) }),
			menu: (m, path) => {
				m.addItem((i) =>
					this.lockable(i, T("initiativeView.removeLink"), T("initiativeView.unlockToChangeLinks"))
						.setIcon("x")
						.setSection("danger")
						.onClick(() => this.tracker.removeLink(path)),
				);
			},
		});
		if (!this.locked) iconButton(list, "plus", T("initiativeView.addLink"), () => this.addLink());
		back();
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
