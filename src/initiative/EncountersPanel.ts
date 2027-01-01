import { Component, setIcon, Setting, setTooltip, TFile } from "obsidian";
import { HistoryOwner, historyKey, isTextField } from "../ui/history";
import { notify } from "../ui/notify";
import { labelAbove } from "../ui/controls";
import { holdField, watchTyping } from "../ui/typing";
import { afterPress } from "../ui/pressed";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { CombatState, Combatant, Encounter, Portrait } from "../types";
import { makeDraggable } from "../ui/draggable";
import { choiceDialog, confirmDialog, FileInputSuggest } from "../ui/modals";
import { closePopoversFor } from "../links/linkPopover";
import { enterPicksSuggestion, iconButton, linkedStatblockMenu, rowMenu, RowsContext, statblockStatsAt } from "./combatantRows";
import { StatblockPickerModal, StatblockSuggest } from "./statblockPicker";
import { closeConditionCard, refreshConditionCard, renderConditionChips, showConditionMenu } from "./conditionUi";
import {
	applyRenames,
	deleteEncounter,
	draftHasPlayers,
	setDraftPlayers,
	EncounterFile,
	encounterExists,
	encounterPath,
	freeEncounterName,
	groupAlike,
	sortCombatantsBy,
	listEncounters,
	readEncounter,
	renameEncounter,
	writeEncounter,
} from "./encounters";
import { EncounterTable, flagCell, inNoteCell, statblockCell, tableWidth, TableSort, usedCell } from "./encounterTable";
import { checkbox, EncounterNameSuggest, encounterSummary, loadEncounterDialog, loadEncounterFrom, saveEncounterDialog } from "./encounterUi";
import { linkable, renderEncounterLinks, watchEncounterLinks } from "./encounterLinks";
import { setLinks } from "./linkData";
import { nameField } from "./nameText";
import { editPortrait, memoryKey, recalledPortrait, renderPortrait, splitName } from "./portrait";
import { rollText, signedMod } from "./statblockLink";
import { InitiativeTracker, parseInitiative } from "./tracker";

/**
 * Un encuentro abierto en la ventana: su archivo (null = **nuevo, sin guardar**: el de «Guardar como encuentro…»),
 * sus datos y el tracker (aparte del combate) que los edita.
 */
interface OpenEncounter {
	path: string | null;
	encounter: Encounter;
	tracker: InitiativeTracker;
	/** Deshacer y rehacer (2026-11-28): copias del encuentro (`snapshot`) antes de cada cambio. */
	history: { undo: string[]; redo: string[]; last: string };
	/** El encuentro tal como está guardado (JSON entero), para saber si hay cambios sin guardar. */
	saved: string;
	/** Uno nuevo desde el combate (con su copia): al guardarlo se recuerdan sus marcas (y si llevaba PJ, si el combate tenía). */
	origin?: DraftOrigin;
	/** El orden elegido con los encabezados (para su flecha) y el orden que dejó (si cambia, la flecha se quita). */
	sort: TableSort | null;
	sortedOrder: string;
}

/** Lo que deshacer y rehacer cambian: los combatientes, las marcas, la ronda y el turno y los enlaces (no el nombre). */
type Snapshot = Pick<Encounter, "round" | "currentId" | "marks" | "combatants" | "links">;
const snapshot = (e: Encounter): string => JSON.stringify({ round: e.round, currentId: e.currentId, marks: e.marks, combatants: e.combatants, links: e.links } satisfies Snapshot);
/** Cuántos pasos se pueden deshacer. */
const HISTORY_LIMIT = 100;

/** Lo escrito en la fila de añadir (se conserva al redibujar la tabla). */
interface AddDraft {
	text: Record<"name" | "init" | "count" | "hp" | "maxHp" | "tempHp" | "ac", string>;
	statblock?: string;
	portrait?: Portrait | null;
	isPlayer: boolean;
	/** PJ/Aliado, cambiado a mano: ya no sigue a la hoja elegida (1.10, paso 13). */
	playerTouched?: boolean;
	hidden: boolean;
}

const emptyDraft = (hidden = false): AddDraft => ({ text: { name: "", init: "", count: "", hp: "", maxHp: "", tempHp: "", ac: "" }, isPlayer: false, hidden });

/**
 * De dónde sale un encuentro nuevo: del combate («Guardar como encuentro…»), con una copia de cómo estaba (para la
 * casilla «Incluir los PJ y aliados del combate», 2026-11-29).
 */
export interface DraftOrigin {
	combat: CombatState;
}

/**
 * Ventana **Encuentros** (1.5, paso 7; desde el menú del tracker y los ajustes): la lista de los guardados (cargar,
 * duplicar, eliminar, nuevo) y, al abrir uno, su editor. En el editor **se edita todo** (decidido por el
 * desarrollador el 2026-11-28): nombre, ronda y turno, y los combatientes en **la tabla** de la
 * ventana de cargar (`encounterTable.ts`), con las casillas de las columnas (lo desmarcado se conserva, pero no se
 * carga por defecto) y un botón para quitar cada uno, sobre un `InitiativeTracker` propio. Se guarda con el botón
 * **Guardar** (desde el 2026-11-28; antes, al momento).
 * **Deshacer y rehacer** cualquier cambio (2026-11-28; sustituyen al candado que tenía, como el de los mapas; las
 * copias van solo en memoria y se pierden al cerrar el encuentro).
 *
 * **Guardar como encuentro…** (2026-11-28) abre aquí un encuentro nuevo sin nombre con el combate, y **Nuevo
 * encuentro**, uno vacío: se editan igual y su botón **Guardar** los escribe (desde entonces, como cualquier
 * guardado). Si se vuelve a la lista o se cierra la ventana sin guardarlo, pregunta (`confirmLeave`).
 *
 * Es una **ventana flotante** dentro de Obsidian (pedido del desarrollador el 2026-11-28, como la de los ajustes;
 * primero fue una pestaña y luego una ventana aparte, que no se veía): se arrastra desde su cabecera, no se cierra
 * al hacer clic fuera (se sigue usando el tracker con ella abierta) y se cierra con su ×. Sale en la ventana desde
 * la que se abre (`activeDocument`), en la capa de las fichas flotantes: las fichas de condición y los statblocks que se
 * abren desde ella quedan encima. Una sola a la vez (`plugin.encountersPanel`).
 */
export class EncountersPanel extends Component implements HistoryOwner {
	/** La ventana flotante, su título y su contenido. */
	readonly el: HTMLElement;
	private titleEl: HTMLElement;
	/** En la cabecera: el icono (en la lista) o volver (con un encuentro abierto). */
	private iconEl: HTMLElement;
	private backBtn: HTMLElement;
	private contentEl: HTMLElement;
	/** El pie, siempre a la vista: la acción principal, primero (1.12, 2c). */
	private footEl: HTMLElement;
	private open: OpenEncounter | null = null;
	/** La fila de añadir de la tabla. */
	private addDraft: AddDraft = emptyDraft();
	/** Cuándo se eligió una sugerencia del nombre de la fila de añadir (su Enter no añade). */
	private addPickedAt = 0;
	/** Tras añadir, el foco vuelve al nombre de la fila de añadir. */
	private focusAdd = false;
	/** El botón Guardar del editor (se activa con cambios sin guardar). */
	private saveBtn: HTMLButtonElement | null = null;
	private renderTimer: number | null = null;
	/** Espera a soltar el ratón para redibujar (`afterPress`). */
	private whenFree: (run: () => void) => void;
	/** Los guardados, para las sugerencias del nombre de uno nuevo (y avisar si se va a sobrescribir). */
	private files: EncounterFile[] = [];

	constructor(
		private plugin: StrakesTTRPG,
		doc: Document,
	) {
		super();
		this.el = doc.body.createDiv("strakes-enc-panel");
		this.whenFree = afterPress(this.el);
		const head = this.el.createDiv("strakes-enc-panel-head");
		this.iconEl = head.createSpan("strakes-enc-panel-icon");
		setIcon(this.iconEl, "library");
		this.backBtn = iconButton(head, "arrow-left", T("encounters.back"), async () => {
			if (await this.confirmLeave()) await this.showList();
		});
		this.titleEl = head.createDiv("strakes-enc-panel-title");
		// Deshacer y rehacer cualquier cambio del encuentro (2026-11-28; en la cabecera desde la 1.12, como en los formularios).
		this.undoBtns = {
			undo: iconButton(head, "undo-2", T("encounters.undo"), () => this.stepHistory(true)) as HTMLButtonElement,
			redo: iconButton(head, "redo-2", T("encounters.redo"), () => this.stepHistory(false)) as HTMLButtonElement,
		};
		const close = head.createEl("button", { cls: "clickable-icon" });
		setIcon(close, "x");
		setTooltip(close, T("encounters.close"));
		close.onclick = () => void this.close();
		makeDraggable(this.el, head);
		this.contentEl = this.el.createDiv("strakes-encounters");
		this.footEl = this.el.createDiv("strakes-enc-panel-foot");
		this.updateTitle();
		// Esc descarta lo escrito en un campo o sale de él; fuera de los campos, cierra la ventana (`watchKeys`).
		watchTyping(this.contentEl, { leave: true });
		// En el centro de la ventana (no recuerda dónde se dejó, como las fichas flotantes). Lo bastante ancha para la tabla
		// del editor sin desplazamiento horizontal (2026-11-28): sus columnas, los márgenes y la barra de desplazamiento.
		const win = doc.win;
		const width = Math.min(Math.max(680, tableWidth(plugin, { menu: true }) + 56), win.innerWidth - 32);
		const height = Math.min(Math.round(win.innerHeight * 0.8), win.innerHeight - 32);
		this.el.setCssStyles({ width: `${width}px`, height: `${height}px`, left: `${Math.round((win.innerWidth - width) / 2)}px`, top: `${Math.round((win.innerHeight - height) / 2)}px` });
	}

	private getDisplayText(): string {
		const o = this.open;
		if (!o) return T("encounters.viewTitle");
		if (o.path === null) return T("encounters.draftTitle");
		const name = T("encounters.viewTitleOne", { name: o.encounter.name });
		return this.isDirty() ? `${name} •` : name;
	}

	/**
	 * ¿Tiene el encuentro abierto cambios sin guardar? Uno nuevo también pregunta al salir (2026-11-28): siempre el que sale
	 * del combate; uno vacío (*Nuevo encuentro*), solo si se cambió algo.
	 */
	private isDirty(): boolean {
		const o = this.open;
		if (!o) return false;
		if (o.path === null && o.origin) return true;
		return JSON.stringify(o.encounter) !== o.saved;
	}

	/**
	 * Antes de dejar un encuentro con cambios sin guardar (volver a la lista, cerrar la ventana, abrir otro):
	 * *Guardar*, *No guardar* o *Cancelar*. Devuelve si se puede seguir.
	 */
	private async confirmLeave(): Promise<boolean> {
		if (!this.isDirty()) return true;
		const choice = await choiceDialog(this.plugin.app, T("encounters.unsavedTitle"), T("encounters.unsavedMessage"), [
			{ text: T("encounters.save"), value: "save", cta: true },
			{ text: T("encounters.dontSave"), value: "discard" },
		]);
		if (choice === "save") return this.saveOpen();
		return choice === "discard";
	}

	/** ¿Está en este documento? (si se abre desde otra ventana, se cierra aquí y se abre allí) */
	isIn(doc: Document): boolean {
		return this.el.doc === doc;
	}

	/** Al frente de las fichas flotantes que ya hubiera. */
	toFront(): void {
		this.el.doc.body.appendChild(this.el);
		this.touchedLast = true;
	}

	/** Lo último que se tocó fue esta ventana, y no una pestaña de Obsidian. */
	private touchedLast = true;

	/** Si Ctrl+Z es de esta ventana (1.11, paso 6a): con un encuentro abierto y siendo donde se está trabajando. */
	get inUse(): boolean {
		return this.touchedLast && !!this.open;
	}

	/**
	 * No es una vista: Obsidian no sabe si está en uso ni le da teclas. Se mira dónde se pulsó por última vez (al redibujarse
	 * pierde el foco); lo que se abre desde ella, fuera de las pestañas, no cuenta. Si la vista activa es del plugin, sus
	 * teclas ya traen aquí el paso (`historyOwner`) y el evento no llega.
	 *
	 * Esc cierra la ventana (1.12, Z5), si no había antes algo que cerrar: un menú, unas sugerencias, un diálogo o una ficha.
	 * Obsidian los cierra antes de que llegue la tecla aquí, así que se apunta cuándo se quitó lo último.
	 */
	private watchKeys(): void {
		const { doc } = this.el;
		const mark = (evt: Event) => {
			const el = evt.target as HTMLElement | null;
			if (el && this.el.contains(el)) this.touchedLast = true;
			else if (el?.closest?.(".workspace")) this.touchedLast = false;
		};
		this.registerDomEvent(doc, "pointerdown", mark, true);
		this.registerDomEvent(doc, "focusin", mark, true);
		const win = doc.win as Window & typeof globalThis;
		let lastClosed = -1;
		const watcher = new win.MutationObserver((list) => {
			// Un texto de ayuda o un aviso que se va no cuenta.
			const closed = (n: Node) => n.nodeType === 1 && !(n as HTMLElement).matches(".tooltip, .notice-container");
			if (list.some((m) => Array.from(m.removedNodes).some(closed))) lastClosed = win.performance.now();
		});
		watcher.observe(doc.body, { childList: true });
		this.register(() => watcher.disconnect());
		this.registerDomEvent(doc, "keydown", (evt) => {
			if (evt.key !== "Escape" || evt.defaultPrevented || evt.isComposing || !this.touchedLast || isTextField(doc.activeElement)) return;
			if (lastClosed >= evt.timeStamp || doc.querySelector(".modal-container, .menu, .suggestion-container")) return;
			evt.preventDefault();
			void this.close();
		});
		this.registerDomEvent(doc, "keydown", (evt) => {
			const back = historyKey(evt);
			if (back === null || evt.defaultPrevented || !this.inUse || isTextField(doc.activeElement) || doc.querySelector(".modal-container")) return;
			evt.preventDefault();
			this.stepHistory(back);
		});
	}

	async show(): Promise<void> {
		this.load();
		this.watchKeys();
		watchEncounterLinks(this, this.plugin.app, () => this.open?.tracker.links, () => this.scheduleRender());
		this.registerEvent(this.plugin.events.on("encounters", () => !this.open && this.scheduleRender()));
		// Cualquier cambio de un tracker (también el de este encuentro) o de los ajustes: se redibuja.
		this.registerEvent(this.plugin.events.on("combat", () => this.open && this.scheduleRender()));
		this.registerEvent(this.plugin.events.on("settings", () => this.open && this.scheduleRender()));
		this.registerEvent(this.plugin.events.on("icons", () => this.open && this.scheduleRender()));
		await this.guard(() => this.showList());
	}

	/** Si algo falla al dibujar, la ventana lo dice (y la consola lo detalla) en lugar de quedarse en blanco. */
	private async guard(fn: () => unknown): Promise<void> {
		try {
			await fn();
		} catch (e) {
			console.error("Strakes TTRPG: encounters view", e);
			this.contentEl.createDiv({ cls: "strakes-enc-hint mod-warning", text: T("encounters.viewError", { error: e instanceof Error ? e.message : String(e) }) });
		}
	}

	/**
	 * Cierra la ventana. Con cambios sin guardar, pregunta (`ask`); al cerrar Obsidian o el plugin, no: se descartan
	 * (decidido por el desarrollador el 2026-11-28). Devuelve si se cerró.
	 */
	async close(ask = true): Promise<boolean> {
		if (ask && !(await this.confirmLeave())) return false;
		if (this.renderTimer !== null) window.clearTimeout(this.renderTimer);
		this.renderTimer = null;
		if (this.open) closePopoversFor(this.open.tracker);
		closeConditionCard();
		this.el.remove();
		this.unload();
		if (this.plugin.encountersPanel === this) this.plugin.encountersPanel = null;
		return true;
	}

	// ---------------------------------------------------------------- guardar

	/**
	 * Tras cada cambio: lo apunta para deshacerlo (`record` false: uno que no se deshace, como seguir un archivo
	 * renombrado) y activa Guardar. Desde el 2026-11-28 no se guarda al momento: con el botón Guardar.
	 */
	private touched(record = true): void {
		this.commit(record);
		this.refreshDirty();
	}

	/** El punto del título y el botón Guardar, según haya cambios sin guardar. */
	private refreshDirty(): void {
		this.updateTitle();
		if (this.saveBtn && this.open?.path) this.saveBtn.disabled = !this.isDirty();
	}

	/**
	 * Apunta el estado anterior en «deshacer» si algo cambió desde la última copia. Lo de una misma acción, junto (como
	 * en el tracker): se apunta al terminarla (una microtarea), salvo `record` false (seguir un archivo renombrado),
	 * que se apunta ya sin que se pueda deshacer.
	 */
	private commit(record: boolean): void {
		if (!record) return this.flushCommit(false);
		if (this.commitPending) return;
		this.commitPending = true;
		queueMicrotask(() => {
			this.flushCommit(true);
			this.refreshUndo();
		});
	}

	private commitPending = false;
	/** Los botones ↶ ↷ de la cabecera. */
	private undoBtns: { undo: HTMLButtonElement; redo: HTMLButtonElement };

	/** ↶ ↷ activos si hay algo que deshacer o rehacer. */
	private refreshUndo(): void {
		const h = this.open?.history;
		if (!h) return;
		this.undoBtns.undo.disabled = !h.undo.length;
		this.undoBtns.redo.disabled = !h.redo.length;
	}

	private flushCommit(record: boolean): void {
		this.commitPending = false;
		const o = this.open;
		if (!o) return;
		const now = snapshot(o.encounter);
		const h = o.history;
		if (now === h.last) return;
		if (record) {
			h.undo.push(h.last);
			if (h.undo.length > HISTORY_LIMIT) h.undo.shift();
			h.redo = [];
		}
		h.last = now;
	}

	/**
	 * Deshacer (`back`) o rehacer un cambio del encuentro (2026-11-28, sustituye al candado): cualquier cambio de los
	 * combatientes, las marcas, la ronda o el turno; no el nombre.
	 */
	stepHistory(back: boolean): void {
		this.flushCommit(true);
		const o = this.open;
		if (!o) return;
		const h = o.history;
		const json = (back ? h.undo : h.redo).pop();
		if (json === undefined) return;
		(back ? h.redo : h.undo).push(h.last);
		const snap = JSON.parse(json) as Snapshot;
		const enc = o.encounter;
		enc.round = snap.round;
		enc.currentId = snap.currentId;
		enc.marks = snap.marks;
		enc.combatants.splice(0, enc.combatants.length, ...snap.combatants);
		setLinks(enc, snap.links);
		h.last = json;
		// Las fichas flotantes con el statblock de un combatiente de este encuentro se rehacen (o se cierran).
		this.plugin.events.trigger("combat");
		this.touched();
		this.renderEditor();
	}

	/**
	 * Al renombrar o mover archivos de la bóveda: el encuentro abierto los sigue en pantalla y en su copia guardada
	 * (su archivo lo actualiza `main.ts`, como los demás), sin que cuente como un cambio sin guardar.
	 */
	applyVaultRenames(renames: [string, string][]): void {
		const o = this.open;
		if (!o) return;
		// Lo que aún no está en él: el statblock elegido para añadir y el combate del que sale.
		const adding = applyRenames({ combatants: [this.addDraft] }, renames);
		if (o.origin) applyRenames(o.origin.combat, renames);
		if (!applyRenames(o.encounter, renames)) {
			if (adding) this.scheduleRender();
			return;
		}
		if (o.path) {
			const saved = JSON.parse(o.saved) as Encounter;
			applyRenames(saved, renames);
			o.saved = JSON.stringify(saved);
		}
		// Y en las copias de deshacer (paso 9: si no, deshacer devolvía la ruta vieja).
		const each = (json: string) => {
			const snap = JSON.parse(json) as Encounter;
			applyRenames(snap, renames);
			return JSON.stringify(snap);
		};
		o.history.undo = o.history.undo.map(each);
		o.history.redo = o.history.redo.map(each);
		this.touched(false);
		this.scheduleRender();
	}

	/** Al guardar: los PG y lo gastado de quien los tiene en su nota no van al encuentro (1.10, paso 12a); si había algo, lo avisa. */
	private async withoutNoteUses(enc: Encounter): Promise<void> {
		const { noteUses } = this.plugin;
		await noteUses.load(enc.combatants);
		const noted = enc.combatants.filter((c) => (c.used || c.hp !== null || c.maxHp !== null || c.tempHp) && noteUses.inNote(c, enc.combatants));
		for (const c of noted) {
			delete c.used;
			delete c.roundUses;
			c.hp = c.maxHp = c.tempHp = null;
		}
		if (noted.length) notify(T("encounters.usesInNotes", { list: noted.map((c) => c.name).join(", ") }), 8000);
	}

	/** Guarda el encuentro abierto (uno nuevo, con `saveDraft`). Devuelve si se guardó. */
	private async saveOpen(): Promise<boolean> {
		const o = this.open;
		if (!o || this.saving) return false;
		this.saving = true;
		try {
			return await (o.path === null ? this.saveDraft() : this.saveExisting(o));
		} finally {
			this.saving = false;
		}
	}

	/** Guardando (Guardar no hace nada mientras: un doble clic guardaba y renombraba dos veces). */
	private saving = false;

	private async saveExisting(o: OpenEncounter): Promise<boolean> {
		if (o.path === null) return false;
		const enc = o.encounter;
		const name = enc.name.trim();
		const before = (JSON.parse(o.saved) as Encounter).name;
		if (!name) {
			notify(T("encounters.enterAName"));
			return false;
		}
		enc.name = name;
		// Otro nombre: el archivo se renombra (si ya hay otro con ese nombre, se avisa y no se guarda).
		if (name !== before) {
			if (await encounterExists(this.plugin, name, o.path)) {
				notify(T("encounters.nameTaken", { name }));
				return false;
			}
		}
		await this.withoutNoteUses(enc);
		// Lo que se escribe es lo que queda como guardado (paso 9: un cambio hecho mientras se escribía contaba como guardado).
		const copy = structuredClone(enc);
		if (name !== before) {
			const path = await renameEncounter(this.plugin, o.path, copy, name);
			if (!path) return false;
			o.path = path;
		} else await writeEncounter(this.plugin, copy, o.path);
		o.saved = JSON.stringify(copy);
		this.plugin.events.trigger("encounters");
		notify(T("encounters.saved", { name }));
		if (this.open === o) this.renderEditor();
		return true;
	}

	/**
	 * Cargar: con cambios sin guardar, pregunta antes (decidido por el desarrollador el 2026-11-28): *Guardar y cargar*
	 * o *Cargar sin guardar* (lo que se ve).
	 */
	private async loadOpen(): Promise<void> {
		const o = this.open;
		if (!o?.path) return;
		if (this.isDirty()) {
			const choice = await choiceDialog(this.plugin.app, T("encounters.unsavedTitle"), T("encounters.unsavedLoadMessage"), [
				{ text: T("encounters.saveAndLoad"), value: "save", cta: true },
				{ text: T("encounters.loadWithoutSaving"), value: "as-is" },
			]);
			if (choice === "as-is") return loadEncounterDialog(this.plugin, structuredClone(o.encounter));
			if (choice !== "save" || !(await this.saveOpen()) || !o.path) return;
		}
		await loadEncounterFrom(this.plugin, o.path);
	}

	/**
	 * Botón Guardar de un encuentro nuevo: con un nombre (uno existente se sobrescribe tras confirmarlo y conserva su
	 * nota) y al menos un combatiente. Si sale del combate, recuerda sus marcas y si se guardaron PJ para el próximo.
	 */
	private async saveDraft(): Promise<boolean> {
		const o = this.open;
		if (!o || o.path !== null) return false;
		const enc = o.encounter;
		const name = enc.name.trim();
		if (!name) {
			notify(T("encounters.enterAName"));
			this.contentEl.querySelector<HTMLInputElement>('[data-focus-key="enc:name"]')?.focus();
			return false;
		}
		if (!enc.combatants.length) {
			notify(T("encounters.noCombatantsToSave"));
			return false;
		}
		const existing = await encounterExists(this.plugin, name);
		if (existing) {
			const old = await readEncounter(this.plugin, existing);
			if (!(await confirmDialog(this.plugin.app, T("encounters.overwriteTitle"), T("encounters.overwriteMessage", { name: old?.name ?? name }), T("encounters.overwrite")))) return false;
		}
		if (this.open !== o) return false;
		enc.name = name;
		// Desde el combate: sus marcas y si llevaba PJ (si el combate tenía), para el próximo.
		if (o.origin) {
			const last = this.plugin.settings.encounterSave;
			const combat = o.origin.combat;
			this.plugin.settings.encounterSave = { ...enc.marks, players: combat.combatants.some((c) => c.isPlayer) ? draftHasPlayers(enc, combat) : last.players };
			await this.plugin.saveSettings();
		}
		await this.withoutNoteUses(enc);
		if (this.open !== o) return false;
		const copy = structuredClone(enc);
		o.path = await writeEncounter(this.plugin, copy, existing ?? undefined);
		o.saved = JSON.stringify(copy);
		this.plugin.events.trigger("encounters");
		notify(T("encounters.saved", { name }));
		this.renderEditor();
		return true;
	}

	// ---------------------------------------------------------------- lista

	/** La lista de los guardados. */
	private async showList(): Promise<void> {
		closeConditionCard();
		if (this.open) closePopoversFor(this.open.tracker);
		this.open = null;
		this.updateTitle();
		const files = await listEncounters(this.plugin);
		if (this.open) return;
		const root = this.contentEl;
		root.empty();
		this.saveBtn = null;
		this.footer([
			{ text: T("encounters.new"), onClick: () => void this.createNew() },
			// Lo mismo que «Guardar como encuentro…» del tracker (2026-11-28).
			{ text: T("encounters.saveAs"), onClick: () => saveEncounterDialog(this.plugin) },
		]);
		root.createDiv({ cls: "strakes-enc-hint", text: T("encounters.listHint") });
		const list = root.createDiv("strakes-enc-list");
		if (!files.length) list.createDiv({ cls: "strakes-init-empty", text: T("encounters.noneSavedHint") });
		for (const f of files) this.renderListRow(list, f);
	}

	/** El pie: la acción principal, primero y resaltada. Devuelve sus botones. */
	private footer(actions: { text: string; onClick: () => void }[]): HTMLButtonElement[] {
		this.footEl.empty();
		return actions.map(({ text, onClick }, i) => {
			const b = this.footEl.createEl("button", { cls: i ? "" : "mod-cta", text });
			b.onclick = onClick;
			return b;
		});
	}

	private renderListRow(list: HTMLElement, f: EncounterFile): void {
		const row = list.createDiv("strakes-enc-row");
		const main = row.createDiv("strakes-enc-row-main");
		main.createDiv({ cls: "strakes-enc-row-name", text: f.encounter.name });
		main.createDiv({ cls: "strakes-enc-row-desc", text: encounterSummary(f.encounter) });
		setTooltip(main, T("encounters.openTip"));
		main.onclick = () => void this.openEncounter(f.path);
		const buttons = row.createDiv("strakes-enc-row-buttons");
		iconButton(buttons, "folder-open", T("encounters.load"), () => void loadEncounterFrom(this.plugin, f.path));
		iconButton(buttons, "copy", T("encounters.duplicate"), async () => {
			const name = await freeEncounterName(this.plugin, T("encounters.copyName", { name: f.encounter.name }));
			await writeEncounter(this.plugin, { ...structuredClone(f.encounter), name });
			await this.showList();
		});
		iconButton(buttons, "trash-2", T("encounters.delete"), async () => {
			if (!(await confirmDialog(this.plugin.app, T("encounters.deleteTitle"), T("encounters.deleteMessage", { name: f.encounter.name })))) return;
			await deleteEncounter(this.plugin, f.path);
			await this.showList();
		});
	}

	/** Nuevo encuentro (2026-11-28): vacío y sin guardar, con todas las columnas marcadas, hasta pulsar Guardar. */
	private async createNew(): Promise<void> {
		const marks = { hp: true, maxHp: true, tempHp: true, initiative: true, conditions: true, used: true, turn: true };
		await this.openDraft({ name: "", round: 1, currentId: null, marks, combatants: [] });
	}

	// ---------------------------------------------------------------- editor

	/** Abre un encuentro guardado en el editor. */
	async openEncounter(path: string): Promise<void> {
		if (!(await this.confirmLeave())) return;
		const encounter = await readEncounter(this.plugin, path);
		if (!encounter) {
			notify(T("encounters.cantRead"));
			return;
		}
		this.edit(path, encounter);
	}

	/** Abre un encuentro nuevo sin guardar (vacío, o el de «Guardar como encuentro…», `origin`). */
	async openDraft(encounter: Encounter, origin?: DraftOrigin): Promise<void> {
		if (!(await this.confirmLeave())) return;
		this.files = await listEncounters(this.plugin);
		this.edit(null, encounter, origin);
		this.contentEl.querySelector<HTMLInputElement>('[data-focus-key="enc:name"]')?.focus();
	}

	private edit(path: string | null, encounter: Encounter, origin?: DraftOrigin): void {
		closeConditionCard();
		if (this.open) closePopoversFor(this.open.tracker);
		// El estado que edita el tracker del encuentro: el propio encuentro (ronda, turno y combatientes).
		const state: CombatState = encounter;
		const tracker = new InitiativeTracker(this.plugin, { state: () => state, save: () => this.touched(), editing: true });
		tracker.statblockOf = this.plugin.tracker.statblockOf;
		this.open = { path, encounter, tracker, history: { undo: [], redo: [], last: snapshot(encounter) }, saved: JSON.stringify(encounter), origin, sort: null, sortedOrder: "" };
		this.addDraft = emptyDraft();
		this.updateTitle();
		this.renderEditor();
	}

	private updateTitle(): void {
		// La cabecera muestra el nombre del encuentro abierto, con volver, deshacer y rehacer; en la lista, el icono.
		this.titleEl.setText(this.getDisplayText());
		const editing = !!this.open;
		this.iconEl.toggleClass("is-hidden", editing);
		for (const b of [this.backBtn, this.undoBtns.undo, this.undoBtns.redo]) b.toggleClass("is-hidden", !editing);
	}

	private scheduleRender(): void {
		if (this.renderTimer !== null) return;
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = null;
			this.whenFree(() => void this.guard(() => (this.open ? this.renderEditor() : this.showList())));
		}, 0);
	}

	private get rows(): RowsContext | null {
		const o = this.open;
		return o ? { plugin: this.plugin, tracker: o.tracker } : null;
	}

	/** «Notas y mapas» (1.12, paso 5): etiquetas como las de los formularios, con sugerencias al escribir. */
	private linksField(parent: HTMLElement, o: OpenEncounter): void {
		const { app } = this.plugin;
		const box = parent.createDiv("strakes-sb-tags");
		const chips = box.createDiv("strakes-sb-tag-list");
		const { tracker } = o;
		renderEncounterLinks(app, chips, tracker.links, { wrap: () => chips.createSpan("strakes-sb-tag"), remove: (path) => tracker.removeLink(path) });
		const input = box.createEl("input", { type: "text", cls: "strakes-sb-input strakes-sb-tag-input", attr: { placeholder: T("encounters.linkPlaceholder"), "aria-label": T("encounters.links") } });
		input.dataset.focusKey = "enc:link";
		new FileInputSuggest(app, input, linkable(tracker.links), (f) => {
			// El campo queda vacío y con el foco, para añadir otro.
			input.value = "";
			delete input.dataset.typing;
			tracker.addLink(f.path);
		});
	}

	private renderEditor(): void {
		const o = this.open;
		const rows = this.rows;
		if (!o || !rows) return;
		const root = this.contentEl;
		// Foco, selección y desplazamiento de lo que se estaba editando (como en el tracker).
		const back = holdField(root);
		const oldWrap = root.querySelector(".strakes-enc-table-wrap");
		const scroll = { top: root.scrollTop, left: oldWrap?.scrollLeft ?? 0, tableTop: oldWrap?.scrollTop ?? 0 };
		root.empty();
		const enc = o.encounter;
		const draft = o.path === null;

		// El pie: Guardar (en uno guardado, solo con cambios) y, en uno guardado, Cargar… Volver, deshacer y rehacer van en
		// la cabecera de la ventana.
		const [save] = this.footer([
			{ text: T("encounters.save"), onClick: () => void this.saveOpen() },
			...(draft ? [] : [{ text: T("encounters.loadMore"), onClick: () => void this.loadOpen() }]),
		]);
		this.saveBtn = save;
		if (!draft) save.disabled = !this.isDirty();
		this.refreshUndo();

		// Su nombre.
		const fields = root.createDiv("strakes-enc-fields");
		const name = labelAbove(fields, T("encounters.name")).createEl("input", { type: "text", value: enc.name });
		name.dataset.focusKey = "enc:name";
		name.dataset.live = "true";
		if (draft) {
			// Uno nuevo: el nombre se guarda con Guardar; si ya existe, se avisa de que se sobrescribirá.
			const hint = fields.createDiv("strakes-enc-hint");
			const refresh = () => {
				const typed = name.value.trim();
				const target = encounterPath(this.plugin, typed).toLowerCase();
				const ex = typed ? this.files.find((f) => f.path.toLowerCase() === target) : undefined;
				hint.setText(ex ? T("encounters.willOverwrite", { name: ex.encounter.name }) : "");
				hint.toggleClass("mod-warning", !!ex);
			};
			name.addEventListener("input", () => {
				enc.name = name.value;
				refresh();
			});
			let pickedAt = 0;
			name.addEventListener("keydown", (e) => {
				if (e.key === "Enter" && !enterPicksSuggestion(e, pickedAt)) void this.saveOpen();
			});
			new EncounterNameSuggest(this.plugin.app, name, this.files.map((f) => f.encounter.name), () => {
				pickedAt = Date.now();
				enc.name = name.value;
				refresh();
			});
			refresh();
		} else
			// El nombre (y el archivo) cambia al guardar.
			name.addEventListener("input", () => {
				enc.name = name.value;
				this.refreshDirty();
			});

		// Combatientes: agrupar los iguales y la tabla (ordenar, con los encabezados; el botón de ordenar
		// por iniciativa se quitó el 2026-11-28).
		const group = () => {
			const n = groupAlike(enc, this.plugin.settings.encounterGroupIgnore);
			notify(n ? T("encounters.grouped", { count: n }) : T("encounters.nothingToGroup"));
			if (!n) return;
			this.touched();
			this.renderEditor();
		};
		new Setting(root)
			.setName(T("encounters.combatantsHeading"))
			.setHeading()
			.addButton((b) => b.setButtonText(T("encounters.optGroup")).setTooltip(T("encounters.optGroupDesc")).onClick(group));
		// Desde un combate con PJ o aliados: incluirlos o no (2026-11-29; se recuerda al guardar, para el próximo).
		const combat = draft ? o.origin?.combat : undefined;
		if (combat?.combatants.some((c) => c.isPlayer))
			checkbox(root.createDiv("strakes-enc-what"), T("encounters.includePlayers"), draftHasPlayers(enc, combat), (v) => {
				const lost = setDraftPlayers(enc, combat, v);
				if (lost) notify(T("encounters.lostCasters", { count: lost }), 8000);
				// Las fichas flotantes con el statblock de un combatiente de este encuentro se rehacen (o se cierran).
				this.plugin.events.trigger("combat");
				this.touched();
				this.renderEditor();
			});
		const all = enc.combatants;
		// La flecha del orden, solo mientras la lista siga en ese orden (paso 9: un alta, una iniciativa o deshacer lo cambian).
		const order = () => enc.combatants.map((c) => c.id).join();
		if (o.sort && order() !== o.sortedOrder) o.sort = null;
		const table = new EncounterTable(root, this.plugin, {
			toggles: {
				value: (key) => enc.marks[key],
				onChange: (key, on) => {
					enc.marks[key] = on;
					this.touched();
				},
			},
			sort: {
				current: o.sort,
				onSort: (key) => {
					o.sort = { key, reverse: o.sort?.key === key ? !o.sort.reverse : false };
					sortCombatantsBy(enc.combatants, key, o.sort.reverse, {
						hasPortrait: (c) => !!recalledPortrait(this.plugin, c),
						statblockAc: (c) => statblockStatsAt(this.plugin, c.statblock)?.ac,
					});
					o.sortedOrder = order();
					this.touched();
					this.renderEditor();
				},
			},
			tips: {
				hp: T("encounters.tipHp"),
				maxHp: T("encounters.tipMaxHp"),
				tempHp: T("encounters.tipColumnEdit"),
				ac: T("encounters.tipAc"),
				initiative: T("encounters.tipInitiative"),
				conditions: T("encounters.tipColumnEdit"),
				used: T("encounters.tipUsedEdit"),
				portrait: T("encounters.tipPortrait"),
			},
			menu: true,
		});
		if (!all.length) root.createDiv({ cls: "strakes-init-empty", text: T("encounters.noCombatants") });
		for (const c of all) this.editRow(table, rows, c);
		this.addRow(table, rows);
		table.syncColumns();
		root.createDiv({ cls: "strakes-enc-hint", text: T("encounters.editHint") });

		// Del combate: la ronda y el turno (marcados o no; se guardan si un combatiente tiene el turno).
		new Setting(root).setName(T("encounters.ofCombat")).setHeading();
		const turnRow = root.createDiv("strakes-enc-field");
		const mark = checkbox(turnRow, T("encounters.roundAndTurn"), enc.marks.turn, (v) => {
			enc.marks.turn = v;
			this.touched();
			turnRow.toggleClass("is-off", !v);
		});
		turnRow.toggleClass("is-off", !enc.marks.turn);
		setTooltip(mark, T("encounters.tipTurnEdit"));
		if (enc.currentId) {
			const round = turnRow.createEl("input", { type: "text", cls: "strakes-enc-round", value: String(enc.round), attr: { inputmode: "numeric" } });
			round.dataset.focusKey = "enc:round";
			round.addEventListener("change", () => {
				const n = parseInt(round.value, 10);
				if (n >= 1) o.tracker.setRound(n);
				else round.value = String(enc.round);
			});
			const who = enc.combatants.find((c) => c.id === enc.currentId)?.name ?? "";
			turnRow.createSpan({ cls: "strakes-enc-faint", text: T("encounters.turnOf", { name: who }) });
			iconButton(turnRow, "x", T("encounters.clearTurn"), () => o.tracker.setCurrent(null));
		} else turnRow.createSpan({ cls: "strakes-enc-faint", text: T("encounters.noTurnHint") });

		// Notas y mapas, al final: es lo que menos se usa (pedido del desarrollador el 2026-12-31).
		new Setting(root).setName(T("encounters.links")).setHeading();
		this.linksField(root, o);

		refreshConditionCard(table.table, o.tracker);
		this.updateTitle();
		const added = this.focusAdd;
		if (added) {
			this.focusAdd = false;
			root.querySelector<HTMLInputElement>('[data-focus-key="add:name"]')?.focus();
		}
		root.scrollTop = scroll.top;
		const wrap = root.querySelector(".strakes-enc-table-wrap");
		if (wrap) {
			wrap.scrollLeft = scroll.left;
			wrap.scrollTop = scroll.tableTop;
		}
		// Tras añadir, al nombre y no al campo en el que se pulsó Intro (1.12, T7).
		if (!added) back();
	}

	/** Una fila del editor: todo editable. Los cambios pasan por el tracker del encuentro (quedan sin guardar hasta Guardar). */
	private editRow(table: EncounterTable, ctx: RowsContext, c: Combatant): void {
		const plugin = this.plugin;
		const tracker = ctx.tracker;
		const isCurrent = tracker.state.currentId === c.id;
		const row = table.row();
		row.tr.toggleClass("is-current", isCurrent);
		/** Un campo de texto de la fila (con su clave de foco). */
		const input = (td: HTMLElement, key: string, value: string, placeholder = "") => {
			const el = td.createEl("input", { type: "text", cls: "strakes-enc-input", value, attr: { placeholder } });
			el.dataset.focusKey = `${c.id}:${key}`;
			return el;
		};

		// Su statblock (la ficha flotante, con sus casillas).
		statblockCell(row.cell("statblock"), plugin, tracker, c, () => false);

		// Nombre, con la línea de la izquierda como en el tracker (2026-11-28, sin el círculo): gris, azul los PJ, el
		// color de acento el del turno; clic en ella, darle el turno (o quitárselo).
		const nameTd = row.cell("name");
		nameTd.addClass("strakes-enc-name");
		nameTd.toggleClass("is-player", c.isPlayer);
		nameTd.toggleClass("is-hidden", c.hidden);
		nameTd.toggleClass("is-current", isCurrent);
		const strip = nameTd.createDiv("strakes-enc-strip");
		setTooltip(strip, isCurrent ? T("encounters.clearTurn") : T("initiativeView.setAsCurrentTurn"));
		strip.onclick = () => tracker.setCurrent(isCurrent ? null : c.id);
		const name = nameField(nameTd, "strakes-enc-input", c.name);
		name.dataset.focusKey = `${c.id}:name`;
		name.addEventListener("change", () => tracker.update(c.id, { name: name.value.trim() || c.name }));

		// Cantidad, PJ/Aliado y Oculto.
		const countText = c.count && c.count > 1 ? String(c.count) : "";
		const count = input(row.cell("count"), "count", countText, "1");
		count.inputMode = "numeric";
		count.addEventListener("change", () => {
			const v = count.value.trim();
			const n = parseInt(v, 10);
			if (v && !(/^\d+$/.test(v) && n >= 1)) {
				notify(T("initiativeView.quantityAtLeastOne"));
				count.value = countText;
				return;
			}
			tracker.update(c.id, { count: n > 1 ? Math.min(n, 30) : undefined });
		});
		flagCell(row.cell("isPlayer"), c.isPlayer, (v) => tracker.update(c.id, { isPlayer: v }));
		flagCell(row.cell("hidden"), c.hidden, (v) => tracker.update(c.id, { hidden: v }));

		// PG, máximos y temporales: vacíos, los medios del statblock (sin temporales) al cargarlo.
		const stats = statblockStatsAt(plugin, c.statblock);
		const avg = stats?.hp !== undefined ? String(stats.hp) : "";
		const noted = plugin.noteUses.inNote(c, tracker.combatants);
		const numberField = (key: "hp" | "maxHp" | "tempHp", placeholder: string) => {
			if (noted) return inNoteCell(row.cell(key));
			const v = c[key];
			const text = v === null ? "" : String(v);
			const el = input(row.cell(key), key, text, placeholder);
			el.inputMode = "numeric";
			el.addEventListener("change", () => {
				const t = el.value.trim();
				const n = parseInt(t, 10);
				if (t && (!/^-?\d+$/.test(t) || (key !== "hp" && n < 0))) {
					notify(T("encounters.invalidNumber"));
					el.value = text;
					return;
				}
				const patch: Partial<Combatant> = {};
				patch[key] = t && !(key === "tempHp" && n === 0) ? n : null;
				tracker.update(c.id, patch);
			});
		};
		numberField("hp", avg);
		numberField("maxHp", avg);
		numberField("tempHp", "");

		// CA (1.5.1, paso 6): escrita, se queda; vacía, la de su statblock (en gris).
		const acText = c.ac !== undefined ? String(c.ac) : "";
		const acEl = input(row.cell("ac"), "ac", acText, stats?.ac !== undefined ? String(stats.ac) : "");
		acEl.inputMode = "numeric";
		acEl.addEventListener("change", () => {
			const t = acEl.value.trim();
			if (t && !/^\d+$/.test(t)) {
				notify(T("encounters.invalidNumber"));
				acEl.value = acText;
				return;
			}
			tracker.update(c.id, { ac: t ? parseInt(t, 10) : undefined });
		});

		// Iniciativa: un número, fija; «+3» / «-1», modificador; vacía, la del statblock (se tira al cargarlo).
		const initText = c.initiative !== null ? String(c.initiative) : c.initiativeMod !== undefined ? signedMod(c.initiativeMod) : "";
		const init = input(row.cell("initiative"), "init", initText, stats?.waits ? "" : rollText(stats?.initiative));
		init.addEventListener("change", () => {
			const typed = init.value.trim().replace("−", "-");
			if (!typed) return tracker.update(c.id, { initiative: null, initiativeMod: undefined }, true);
			if (/^[+-]\d+$/.test(typed)) return tracker.update(c.id, { initiative: null, initiativeMod: parseInt(typed, 10) }, true);
			const r = parseInitiative(typed);
			if (!r) {
				notify(T("encounters.invalidInitiative"));
				init.value = initText;
				return;
			}
			if (!/^\d+$/.test(typed)) notify(`${c.name}: ${r.detail}`);
			tracker.update(c.id, { initiative: r.value, initiativeMod: undefined }, true);
		});

		// Condiciones: como en el tracker (clic, su ficha; clic derecho, quitarla) y el matraz para añadir o quitar.
		const conds = row.cell("conditions").createDiv("strakes-enc-conds");
		renderConditionChips(conds, c, { interactive: true, details: true, plugin, tracker });
		iconButton(conds, "flask-conical", T("initiativeView.addOrRemoveConditions"), (evt) => showConditionMenu(evt, c, plugin, tracker)).addClass("strakes-enc-cond-add");

		// Casillas gastadas (se cambian en su statblock) y retrato: el recordado (los encuentros no guardan retratos, 1.5.1,
		// paso 3b); elegirlo o encuadrarlo cambia el recordado de su statblock o su nombre.
		usedCell(row.cell("used"), plugin, c, tracker.combatants);
		const thumb = row.cell("portrait").createEl("button", { cls: "strakes-enc-thumb" });
		const portrait = recalledPortrait(plugin, c);
		renderPortrait(plugin.app, thumb, { ...c, portrait });
		setTooltip(thumb, portrait ? T("initiativeView.portraitClickToFrameOr") : T("initiativeView.addAPortraitForCards"));
		thumb.onclick = () => editPortrait(plugin.app, portrait, (p) => tracker.setPortrait(c.id, p), c.name);

		// Menú de la fila (turno, statblock, duplicar, mover…) y quitarlo del encuentro.
		const actions = row.cell("menu").createDiv("strakes-enc-actions");
		iconButton(actions, "more-horizontal", T("initiativeView.options"), (evt) => rowMenu(evt, ctx, c));
		iconButton(actions, "x", T("encounters.removeCombatant"), () => tracker.remove(c.id));
	}

	/**
	 * La fila de añadir (2026-11-28): la última de la tabla, con sus columnas en el mismo orden y **Añadir** en el
	 * sitio del menú. Retrato, statblock (gris: elegirlo; resaltado: verlo, editarlo, cambiarlo o quitarlo), nombre
	 * (sugiere statblocks), iniciativa, cantidad, PG, PG máx., PG temporales, PJ/Aliado y Oculto. Vacíos: PG = los
	 * máximos (y los dos vacíos, los medios del statblock al cargarlo); temporales, ninguno.
	 */
	private addRow(table: EncounterTable, ctx: RowsContext): void {
		const plugin = this.plugin;
		const app = plugin.app;
		const d = this.addDraft;
		const stats = statblockStatsAt(plugin, d.statblock);
		const row = table.footRow();
		row.tr.addClass("strakes-enc-add");
		const rerender = () => this.renderEditor();
		const input = (td: HTMLElement, field: keyof AddDraft["text"], placeholder: string) => {
			const el = td.createEl("input", { type: "text", cls: "strakes-enc-input", value: d.text[field], attr: { placeholder } });
			el.dataset.focusKey = `add:${field}`;
			el.dataset.live = "true";
			el.addEventListener("input", () => (d.text[field] = el.value));
			el.addEventListener("keydown", (e) => {
				if (e.key === "Enter" && !(field === "name" ? enterPicksSuggestion(e, this.addPickedAt) : e.isComposing)) this.submitAdd(ctx);
			});
			return el;
		};
		const base = () => splitName(d.text.name.trim() || stats?.name || "").base;

		// Retrato: el elegido o, si no, el recordado (atenuado).
		const thumb = row.cell("portrait").createEl("button", { cls: "strakes-enc-thumb" });
		const recalled = d.portrait === undefined && base() ? recalledPortrait(plugin, { name: base(), statblock: d.statblock }) : null;
		const shown = d.portrait ?? recalled;
		if (shown) renderPortrait(app, thumb, { name: base(), isPlayer: d.isPlayer, portrait: shown } as Combatant);
		else setIcon(thumb, "image-plus");
		thumb.toggleClass("is-recalled", !d.portrait && !!recalled);
		setTooltip(thumb, T("initiativeView.portraitForCardsMode"));
		thumb.onclick = () =>
			editPortrait(app, shown, (p) => {
				d.portrait = p;
				rerender();
			}, base());

		// Statblock. Sin tocarlo, PJ/Aliado sigue a la hoja elegida (1.10, paso 13).
		const link = (path: string | undefined) => {
			if (path) d.statblock = path;
			else delete d.statblock;
			if (!d.playerTouched) d.isPlayer = statblockStatsAt(plugin, path)?.pc === true;
		};
		const openPicker = () =>
			new StatblockPickerModal(app, plugin, (c) => {
				link(c.file.path);
				if (!d.text.name.trim()) d.text.name = statblockStatsAt(plugin, c.file.path)?.name ?? c.name;
				rerender();
			}).open();
		const file = d.statblock ? app.vault.getAbstractFileByPath(d.statblock) : null;
		const sb = iconButton(row.cell("statblock"), "scroll-text", file instanceof TFile ? T("initiativeView.linkedStatblock", { name: file.basename }) : T("initiativeView.chooseStatblock"), (evt) => {
			if (!(file instanceof TFile)) return openPicker();
			linkedStatblockMenu(plugin, evt, sb, file, openPicker, () => {
				link(undefined);
				rerender();
			});
		});
		sb.addClass("strakes-enc-sb");
		sb.toggleClass("is-linked", file instanceof TFile);

		// Nombre (sugiere los statblocks), iniciativa, cantidad y PG; en gris, solo lo que se tomará si se dejan vacíos (P17).
		const name = input(row.cell("name"), "name", stats?.name ?? "");
		new StatblockSuggest(app, name, plugin, (c) => {
			this.addPickedAt = Date.now();
			link(c.file.path);
			d.text.name = statblockStatsAt(plugin, c.file.path)?.name ?? c.name;
			rerender();
		});
		input(row.cell("initiative"), "init", stats?.waits ? "" : rollText(stats?.initiative));
		input(row.cell("count"), "count", "1").inputMode = "numeric";
		const avg = stats?.hp !== undefined ? String(stats.hp) : "";
		input(row.cell("hp"), "hp", avg).inputMode = "numeric";
		input(row.cell("maxHp"), "maxHp", avg).inputMode = "numeric";
		input(row.cell("tempHp"), "tempHp", "0").inputMode = "numeric";
		input(row.cell("ac"), "ac", stats?.ac !== undefined ? String(stats.ac) : "").inputMode = "numeric";

		// PJ/Aliado y Oculto, con su icono (como en el formulario de alta del tracker).
		const pj = iconButton(row.cell("isPlayer"), "user", d.isPlayer ? T("initiativeView.markAsEnemy") : T("initiativeView.markAsPcAlly"), () => {
			d.isPlayer = !d.isPlayer;
			d.playerTouched = true;
			rerender();
		});
		pj.addClass("strakes-enc-pj");
		pj.toggleClass("is-active", d.isPlayer);
		const hid = iconButton(row.cell("hidden"), d.hidden ? "monitor-off" : "monitor", d.hidden ? T("initiativeView.showToPlayers") : T("initiativeView.hideFromPlayers"), () => {
			d.hidden = !d.hidden;
			rerender();
		});
		hid.toggleClass("is-off", d.hidden);

		const add = row.cell("menu").createEl("button", { cls: "mod-cta strakes-enc-add-btn", text: T("initiativeView.add") });
		add.onclick = () => this.submitAdd(ctx);
	}

	/** Añade lo de la fila de añadir al encuentro (se deshace con ↶, como un alta). */
	private submitAdd(ctx: RowsContext): void {
		const d = this.addDraft;
		const t = d.text;
		const stats = statblockStatsAt(this.plugin, d.statblock);
		const name = t.name.trim() || stats?.name || "";
		if (!name) {
			notify(T("initiativeView.enterAName"));
			return;
		}
		const rawCount = t.count.trim();
		const count = rawCount === "" ? 1 : /^\d+$/.test(rawCount) ? parseInt(rawCount, 10) : NaN;
		if (!(count >= 1)) {
			notify(T("initiativeView.quantityAtLeastOne"));
			return;
		}
		const num = (v: string) => (v.trim() === "" ? null : /^-?\d+$/.test(v.trim()) ? parseInt(v, 10) : NaN);
		const hp = num(t.hp);
		const maxHp = num(t.maxHp);
		const tempHp = num(t.tempHp);
		const ac = num(t.ac);
		if ([hp, maxHp, tempHp, ac].some((x) => x !== null && isNaN(x)) || (tempHp ?? 0) < 0 || (ac ?? 0) < 0) {
			notify(T("encounters.invalidNumber"));
			return;
		}
		// Iniciativa: un número, fija; «+3» / «-1», modificador (se tira al cargarlo); un dado, se tira ya; vacía, al cargarlo.
		const typed = t.init.trim().replace("−", "-");
		let initiative: number | null = null;
		let initiativeMod: number | undefined;
		if (/^[+-]\d+$/.test(typed)) initiativeMod = parseInt(typed, 10);
		else if (typed) {
			const r = parseInitiative(typed);
			if (!r) {
				notify(T("encounters.invalidInitiative"));
				return;
			}
			if (!/^\d+$/.test(typed)) notify(`${name}: ${r.detail}`);
			initiative = r.value;
		}
		ctx.tracker.add({
			name,
			initiative,
			...(initiativeMod !== undefined ? { initiativeMod } : {}),
			hp: hp ?? maxHp,
			maxHp,
			tempHp: tempHp && tempHp > 0 ? tempHp : null,
			isPlayer: d.isPlayer,
			hidden: d.hidden,
			...(count > 1 ? { count: Math.min(count, 30) } : {}),
			...(d.statblock ? { statblock: d.statblock } : {}),
			...(ac !== null ? { ac } : {}),
			...(d.portrait !== undefined ? { portrait: d.portrait } : {}),
		});
		// «Quitar retrato» en la fila de añadir: se olvida el recordado (como en el formulario del tracker; revisión del
		// paso 10: los encuentros no guardan retratos, así que no hacía nada).
		if (d.portrait === null) {
			delete this.plugin.settings.portraitMemory[memoryKey(this.plugin, { name: splitName(name).base, ...(d.statblock ? { statblock: d.statblock } : {}) })];
			void this.plugin.saveSettings();
		}
		// Oculto se queda (como en el formulario del tracker); lo demás se vacía.
		this.addDraft = emptyDraft(d.hidden);
		this.focusAdd = true;
		this.renderEditor();
	}
}
