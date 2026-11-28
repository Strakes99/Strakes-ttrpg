import { Component, Notice, setIcon, setTooltip, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { CombatState, Combatant, Encounter } from "../types";
import { makeDraggable } from "../ui/draggable";
import { confirmDialog, FileInputSuggest } from "../ui/modals";
import { buildAddForm, iconButton, rowMenu, RowsContext, statblockStatsAt } from "./combatantRows";
import { closeConditionCard, refreshConditionCard, renderConditionChips, showConditionMenu } from "./conditionUi";
import {
	applyRenames,
	deleteEncounter,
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
import { EncounterTable, flagCell, rollText, statblockCell, tableWidth, TableSort, usedCell } from "./encounterTable";
import { checkbox, EncounterNameSuggest, encounterSummary, loadEncounterFrom } from "./encounterUi";
import { editPortrait, recalledPortrait, renderPortrait } from "./portrait";
import { signedMod } from "./statblockLink";
import { InitiativeTracker, parseInitiative } from "./tracker";

/**
 * Un encuentro abierto en la ventana: su archivo (null = **nuevo, sin guardar**: el de «Guardar como encuentro…»),
 * sus datos y el tracker (aparte del combate) que los edita.
 */
interface OpenEncounter {
	path: string | null;
	encounter: Encounter;
	tracker: InitiativeTracker;
	locked: boolean;
	/** Uno nuevo desde el combate: al guardarlo se recuerdan sus marcas (y si llevaba PJ, si el combate tenía). */
	origin?: DraftOrigin;
	/** El orden elegido con los encabezados (para su flecha). */
	sort: TableSort | null;
}

/** De dónde sale un encuentro nuevo: del combate («Guardar como encuentro…»), y si el combate tenía PJ o aliados. */
export interface DraftOrigin {
	hadPlayers: boolean;
}

/**
 * Ventana **Encuentros** (1.5, paso 7; desde el menú del tracker y los ajustes): la lista de los guardados (cargar,
 * duplicar, eliminar, nuevo) y, al abrir uno, su editor. En el editor **se edita todo** (decidido por el
 * desarrollador el 2026-11-28): nombre, nota enlazada, ronda y turno, y los combatientes en **la tabla** de la
 * ventana de cargar (`encounterTable.ts`), con las casillas de las columnas (lo desmarcado se conserva, pero no se
 * carga por defecto) y un botón para quitar cada uno, sobre un `InitiativeTracker` propio que guarda en el JSON del encuentro **al momento**. Con
 * un **candado**, como en los mapas: cerrado al abrir uno guardado; las casillas y los campos siguen en su sitio,
 * desactivados (abrirlo no mueve nada).
 *
 * **Guardar como encuentro…** (2026-11-28) abre aquí un encuentro nuevo sin nombre con el combate, y **Nuevo
 * encuentro**, uno vacío: se editan igual y su botón **Guardar** los escribe (desde entonces, como cualquier
 * guardado). Si se vuelve a la lista o se cierra la ventana sin guardarlo, se descarta.
 *
 * Es una **ventana flotante** dentro de Obsidian (pedido del desarrollador el 2026-11-28, como la de los ajustes;
 * primero fue una pestaña y luego una ventana aparte, que no se veía): se arrastra desde su cabecera, no se cierra
 * al hacer clic fuera (se sigue usando el tracker con ella abierta) y se cierra con su ×. Sale en la ventana desde
 * la que se abre (`activeDocument`), en la capa de las ventanitas: las fichas de condición y los statblocks que se
 * abren desde ella quedan encima. Una sola a la vez (`plugin.encountersPanel`).
 */
export class EncountersPanel extends Component {
	/** La ventana flotante, su título y su contenido. */
	readonly el: HTMLElement;
	private titleEl: HTMLElement;
	private contentEl: HTMLElement;
	private open: OpenEncounter | null = null;
	private form: { updateHistory: () => void } | null = null;
	private saveTimer: number | null = null;
	private renderTimer: number | null = null;
	/** Los guardados, para las sugerencias del nombre de uno nuevo (y avisar si se va a sobrescribir). */
	private files: EncounterFile[] = [];

	constructor(
		private plugin: StrakesTTRPG,
		doc: Document,
	) {
		super();
		this.el = doc.body.createDiv("strakes-enc-panel");
		const head = this.el.createDiv("strakes-enc-panel-head");
		setIcon(head.createSpan("strakes-enc-panel-icon"), "library");
		this.titleEl = head.createDiv("strakes-enc-panel-title");
		const close = head.createEl("button", { cls: "clickable-icon" });
		setIcon(close, "x");
		setTooltip(close, T("encounters.close"));
		close.onclick = () => void this.close();
		makeDraggable(this.el, head);
		this.contentEl = this.el.createDiv("strakes-encounters");
		// En el centro de la ventana (no recuerda dónde se dejó, como las ventanitas). Lo bastante ancha para la tabla
		// del editor sin desplazamiento horizontal (2026-11-28): sus columnas, los márgenes y la barra de desplazamiento.
		const win = doc.win;
		const width = Math.min(Math.max(680, tableWidth(plugin, { menu: true }) + 56), win.innerWidth - 32);
		const height = Math.min(Math.round(win.innerHeight * 0.8), win.innerHeight - 32);
		this.el.setCssStyles({ width: `${width}px`, height: `${height}px`, left: `${Math.round((win.innerWidth - width) / 2)}px`, top: `${Math.round((win.innerHeight - height) / 2)}px` });
	}

	private getDisplayText(): string {
		const o = this.open;
		if (!o) return T("encounters.viewTitle");
		return o.path === null ? T("encounters.draftTitle") : T("encounters.viewTitleOne", { name: o.encounter.name });
	}

	/** ¿Está en este documento? (si se abre desde otra ventana, se cierra aquí y se abre allí) */
	isIn(doc: Document): boolean {
		return this.el.doc === doc;
	}

	/** Al frente de las ventanitas que ya hubiera. */
	toFront(): void {
		this.el.doc.body.appendChild(this.el);
	}

	async show(): Promise<void> {
		this.load();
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
			this.contentEl.createDiv({ cls: "strakes-enc-hint mod-warning", text: `Error: ${e instanceof Error ? e.message : String(e)}` });
		}
	}

	/** Cierra la ventana (un encuentro nuevo sin guardar se descarta). */
	async close(): Promise<void> {
		await this.flush();
		closeConditionCard();
		this.el.remove();
		this.unload();
		if (this.plugin.encountersPanel === this) this.plugin.encountersPanel = null;
	}

	// ---------------------------------------------------------------- guardar

	/** Guarda el encuentro abierto en su JSON (al momento, agrupando los cambios seguidos). Uno nuevo, no: espera a Guardar. */
	private queueSave(): void {
		if (this.open?.path === null) return;
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => void this.flush(), 250);
	}

	private async flush(): Promise<void> {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = null;
		const o = this.open;
		if (o?.path) await writeEncounter(this.plugin, o.encounter, o.path);
	}

	/** Al renombrar o mover archivos de la bóveda: el encuentro abierto los sigue (los demás, en `main.ts`). */
	applyVaultRenames(renames: [string, string][]): string | null {
		const o = this.open;
		if (!o) return null;
		if (applyRenames(o.encounter, renames)) {
			this.queueSave();
			this.scheduleRender();
		}
		return o.path;
	}

	/**
	 * Botón Guardar de un encuentro nuevo: con un nombre (uno existente se sobrescribe tras confirmarlo y conserva su
	 * nota) y al menos un combatiente. Si sale del combate, recuerda sus marcas y si se guardaron PJ para el próximo.
	 */
	private async saveDraft(): Promise<void> {
		const o = this.open;
		if (!o || o.path !== null) return;
		const enc = o.encounter;
		const name = enc.name.trim();
		if (!name) {
			new Notice(T("encounters.enterAName"));
			this.contentEl.querySelector<HTMLInputElement>('[data-focus-key="enc:name"]')?.focus();
			return;
		}
		if (!enc.combatants.length) {
			new Notice(T("encounters.noCombatantsToSave"));
			return;
		}
		const existing = await encounterExists(this.plugin, name);
		if (existing) {
			const old = await readEncounter(this.plugin, existing);
			if (!(await confirmDialog(this.plugin.app, T("encounters.overwriteTitle"), T("encounters.overwriteMessage", { name: old?.name ?? name }), T("encounters.overwrite")))) return;
			if (!enc.note && old?.note) enc.note = old.note;
		}
		if (this.open !== o) return;
		enc.name = name;
		// Desde el combate: sus marcas y si llevaba PJ (si el combate tenía), para el próximo.
		if (o.origin) {
			const last = this.plugin.settings.encounterSave;
			this.plugin.settings.encounterSave = { ...enc.marks, players: o.origin.hadPlayers ? enc.combatants.some((c) => c.isPlayer) : last.players };
			await this.plugin.saveSettings();
		}
		o.path = await writeEncounter(this.plugin, enc, existing ?? undefined);
		o.locked = false;
		this.plugin.events.trigger("encounters");
		new Notice(T("encounters.saved", { name }));
		this.renderEditor();
	}

	// ---------------------------------------------------------------- lista

	/** La lista de los guardados (un encuentro nuevo sin guardar se descarta). */
	private async showList(): Promise<void> {
		await this.flush();
		closeConditionCard();
		this.open = null;
		this.form = null;
		this.updateTitle();
		const files = await listEncounters(this.plugin);
		if (this.open) return;
		const root = this.contentEl;
		root.empty();
		const head = root.createDiv("strakes-enc-head");
		head.createDiv("strakes-enc-spacer");
		const add = head.createEl("button", { cls: "mod-cta", text: T("encounters.new") });
		add.onclick = () => void this.createNew();
		root.createDiv({ cls: "strakes-enc-hint", text: T("encounters.listHint") });
		const list = root.createDiv("strakes-enc-list");
		if (!files.length) list.createDiv({ cls: "strakes-init-empty", text: T("encounters.noneSaved") });
		for (const f of files) this.renderListRow(list, f);
	}

	private renderListRow(list: HTMLElement, f: EncounterFile): void {
		const row = list.createDiv("strakes-enc-row");
		const main = row.createDiv("strakes-enc-row-main");
		main.createDiv({ cls: "strakes-enc-row-name", text: f.encounter.name });
		const note = f.encounter.note ? this.plugin.app.vault.getAbstractFileByPath(f.encounter.note) : null;
		main.createDiv({ cls: "strakes-enc-row-desc", text: [encounterSummary(f.encounter), note instanceof TFile ? note.basename : ""].filter(Boolean).join(" · ") });
		setTooltip(main, T("encounters.openTip"));
		main.onclick = () => void this.openEncounter(f.path, true);
		const buttons = row.createDiv("strakes-enc-row-buttons");
		iconButton(buttons, "swords", T("encounters.load"), () => void loadEncounterFrom(this.plugin, f.path));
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
		const marks = { hp: true, maxHp: true, tempHp: true, initiative: true, conditions: true, used: true, portrait: true, turn: true };
		await this.openDraft({ name: "", round: 1, currentId: null, marks, combatants: [] });
	}

	// ---------------------------------------------------------------- editor

	/** Abre un encuentro guardado en el editor (`locked`: con el candado cerrado). */
	async openEncounter(path: string, locked: boolean): Promise<void> {
		await this.flush();
		const encounter = await readEncounter(this.plugin, path);
		if (!encounter) {
			new Notice(T("encounters.cantRead"));
			return;
		}
		this.edit(path, encounter, locked);
	}

	/** Abre un encuentro nuevo sin guardar (vacío, o el de «Guardar como encuentro…», `origin`), sin candado. */
	async openDraft(encounter: Encounter, origin?: DraftOrigin): Promise<void> {
		await this.flush();
		this.files = await listEncounters(this.plugin);
		this.edit(null, encounter, false, origin);
		this.contentEl.querySelector<HTMLInputElement>('[data-focus-key="enc:name"]')?.focus();
	}

	private edit(path: string | null, encounter: Encounter, locked: boolean, origin?: DraftOrigin): void {
		closeConditionCard();
		// El estado que edita el tracker del encuentro: el propio encuentro (ronda, turno y combatientes).
		const state: CombatState = encounter;
		const tracker = new InitiativeTracker(this.plugin, { state: () => state, save: () => this.queueSave(), editing: true });
		tracker.statblockOf = this.plugin.tracker.statblockOf;
		this.open = { path, encounter, tracker, locked, origin, sort: null };
		this.updateTitle();
		this.renderEditor();
	}

	private updateTitle(): void {
		// La cabecera muestra el nombre del encuentro abierto.
		this.titleEl.setText(this.getDisplayText());
	}

	private scheduleRender(): void {
		if (this.renderTimer !== null) return;
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = null;
			void this.guard(() => (this.open ? this.renderEditor() : this.showList()));
		}, 0);
	}

	private get rows(): RowsContext | null {
		const o = this.open;
		return o ? { plugin: this.plugin, tracker: o.tracker, locked: () => this.open?.locked === true } : null;
	}

	private renderEditor(): void {
		const o = this.open;
		const rows = this.rows;
		if (!o || !rows) return;
		const root = this.contentEl;
		// Foco, selección y desplazamiento de lo que se estaba editando (como en el tracker).
		const active = root.doc.activeElement as HTMLInputElement | null;
		const focusKey = active && root.contains(active) ? active.dataset.focusKey : undefined;
		const selStart = active?.selectionStart ?? null;
		const selEnd = active?.selectionEnd ?? null;
		const oldWrap = root.querySelector(".strakes-enc-table-wrap");
		const scroll = { top: root.scrollTop, left: oldWrap?.scrollLeft ?? 0, tableTop: oldWrap?.scrollTop ?? 0 };
		root.empty();
		const enc = o.encounter;
		const draft = o.path === null;
		const locked = o.locked;

		// Cabecera: volver y, en uno nuevo, Guardar; en uno guardado, el candado y Cargar.
		const head = root.createDiv("strakes-enc-head");
		iconButton(head, "arrow-left", draft ? T("encounters.discardDraft") : T("encounters.back"), () => void this.showList());
		head.createDiv("strakes-enc-spacer");
		if (draft) {
			const save = head.createEl("button", { cls: "mod-cta", text: T("encounters.save") });
			save.onclick = () => void this.saveDraft();
		} else {
			const lock = iconButton(head, locked ? "lock" : "lock-open", locked ? T("encounters.unlock") : T("encounters.lock"), () => {
				o.locked = !o.locked;
				if (o.locked) closeConditionCard();
				this.renderEditor();
			});
			lock.toggleClass("is-active", !locked);
			const load = head.createEl("button", { cls: "mod-cta", text: T("encounters.load") });
			load.onclick = async () => {
				await this.flush();
				if (o.path) await loadEncounterFrom(this.plugin, o.path);
			};
		}
		if (draft) root.createDiv({ cls: "strakes-enc-hint", text: o.origin ? T("encounters.draftHint") : T("encounters.draftHintEmpty") });

		// Encuentro: nombre y nota enlazada.
		root.createEl("h4", { cls: "strakes-enc-heading", text: T("encounters.encounter") });
		const fields = root.createDiv("strakes-enc-fields");
		const field = (label: string) => {
			const r = fields.createDiv("strakes-enc-field");
			r.createSpan({ cls: "strakes-enc-field-label", text: label });
			return r;
		};
		const nameRow = field(T("encounters.name"));
		const name = nameRow.createEl("input", { type: "text", value: enc.name, attr: { placeholder: T("encounters.namePlaceholder") } });
		name.dataset.focusKey = "enc:name";
		name.disabled = locked;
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
			name.addEventListener("keydown", (e) => {
				if (e.key === "Enter") void this.saveDraft();
			});
			new EncounterNameSuggest(this.plugin.app, name, this.files.map((f) => f.encounter.name), () => {
				enc.name = name.value;
				refresh();
			});
			refresh();
		} else name.addEventListener("change", () => void this.rename(name));

		const noteRow = field(T("encounters.note"));
		const noteFile = enc.note ? this.plugin.app.vault.getAbstractFileByPath(enc.note) : null;
		if (locked) {
			if (noteFile instanceof TFile) {
				const a = noteRow.createEl("a", { cls: "strakes-enc-note-link", text: noteFile.basename });
				a.onclick = () => void this.plugin.app.workspace.getLeaf("tab").openFile(noteFile);
			} else noteRow.createSpan({ cls: "strakes-enc-faint", text: enc.note ?? T("encounters.noNote") });
		} else {
			const note = noteRow.createEl("input", { type: "text", value: enc.note ?? "", attr: { placeholder: T("encounters.notePlaceholder") } });
			note.dataset.focusKey = "enc:note";
			const setNote = (path: string) => {
				if (path) enc.note = path;
				else delete enc.note;
				this.queueSave();
			};
			new FileInputSuggest(this.plugin.app, note, (f) => f.extension === "md", (f) => setNote(f.path));
			note.addEventListener("change", () => setNote(note.value.trim()));
			if (noteFile instanceof TFile) iconButton(noteRow, "file-text", T("links.openNote"), () => void this.plugin.app.workspace.getLeaf("tab").openFile(noteFile));
		}

		// Combatientes: ordenar, agrupar los iguales y la tabla.
		const tools = root.createDiv("strakes-enc-tools");
		tools.createEl("h4", { cls: "strakes-enc-heading", text: T("encounters.combatantsHeading") });
		tools.createDiv("strakes-enc-spacer");
		const sort = iconButton(tools, "arrow-down-wide-narrow", T("initiativeView.sortByInitiative"), () => o.tracker.sort());
		(sort as HTMLButtonElement).disabled = locked;
		const group = tools.createEl("button", { text: T("encounters.optGroup") });
		setTooltip(group, T("encounters.optGroupDesc"));
		group.disabled = locked;
		group.onclick = () => {
			const n = groupAlike(enc, this.plugin.settings.encounterGroupIgnore);
			new Notice(n ? T("encounters.grouped", { count: n }) : T("encounters.nothingToGroup"));
			if (!n) return;
			this.queueSave();
			this.renderEditor();
		};
		const all = enc.combatants;
		const table = new EncounterTable(root, this.plugin, {
			toggles: {
				value: (key) => enc.marks[key],
				onChange: (key, on) => {
					enc.marks[key] = on;
					this.queueSave();
				},
			},
			sort: {
				current: o.sort,
				enabled: !locked,
				onSort: (key) => {
					o.sort = { key, reverse: o.sort?.key === key ? !o.sort.reverse : false };
					sortCombatantsBy(enc.combatants, key, o.sort.reverse);
					this.queueSave();
					this.renderEditor();
				},
			},
			tips: {
				hp: T("encounters.tipHp"),
				maxHp: T("encounters.tipHp"),
				tempHp: T("encounters.tipColumnEdit"),
				initiative: T("encounters.tipInitiative"),
				conditions: T("encounters.tipColumnEdit"),
				used: T("encounters.tipUsedEdit"),
				portrait: T("encounters.tipColumnEdit"),
			},
			menu: true,
			locked,
		});
		if (!all.length) root.createDiv({ cls: "strakes-init-empty", text: T("encounters.noCombatants") });
		for (const c of all) this.editRow(table, rows, c, locked);
		table.syncColumns();
		root.createDiv({ cls: "strakes-enc-hint", text: T("encounters.editHint") });
		if (!locked) this.form = buildAddForm(root.createDiv("strakes-enc-tracker").createDiv("strakes-init-add"), rows);
		else this.form = null;

		// Del combate: la ronda y el turno (marcados o no; se guardan si un combatiente tiene el turno).
		root.createEl("h4", { cls: "strakes-enc-heading", text: T("encounters.ofCombat") });
		const turnRow = root.createDiv("strakes-enc-field");
		const mark = checkbox(turnRow, T("encounters.roundAndTurn"), enc.marks.turn, (v) => {
			enc.marks.turn = v;
			this.queueSave();
			turnRow.toggleClass("is-off", !v);
		});
		mark.disabled = locked;
		turnRow.toggleClass("is-off", !enc.marks.turn);
		setTooltip(mark, T("encounters.tipTurnEdit"));
		if (enc.currentId) {
			const round = turnRow.createEl("input", { type: "text", cls: "strakes-enc-round", value: String(enc.round), attr: { inputmode: "numeric" } });
			round.dataset.focusKey = "enc:round";
			round.disabled = locked;
			round.addEventListener("change", () => {
				const n = parseInt(round.value, 10);
				if (n >= 1) o.tracker.setRound(n);
				else round.value = String(enc.round);
			});
			const who = enc.combatants.find((c) => c.id === enc.currentId)?.name ?? "";
			turnRow.createSpan({ cls: "strakes-enc-faint", text: T("encounters.turnOf", { name: who }) });
			const clear = iconButton(turnRow, "x", T("encounters.clearTurn"), () => o.tracker.setCurrent(null));
			(clear as HTMLButtonElement).disabled = locked;
		} else turnRow.createSpan({ cls: "strakes-enc-faint", text: T("encounters.noTurnHint") });

		refreshConditionCard(table.table, o.tracker);
		this.form?.updateHistory();
		this.updateTitle();
		root.scrollTop = scroll.top;
		const wrap = root.querySelector(".strakes-enc-table-wrap");
		if (wrap) {
			wrap.scrollLeft = scroll.left;
			wrap.scrollTop = scroll.tableTop;
		}
		if (focusKey) {
			const el = root.querySelector<HTMLInputElement>(`[data-focus-key="${focusKey}"]`);
			if (el && !el.disabled) {
				el.focus();
				if (selStart !== null && selEnd !== null) el.setSelectionRange(selStart, selEnd);
			}
		}
	}

	/**
	 * Una fila del editor: todo editable (con el candado cerrado, en su sitio pero desactivado). Los cambios pasan por
	 * el tracker del encuentro, que lo guarda.
	 */
	private editRow(table: EncounterTable, ctx: RowsContext, c: Combatant, locked: boolean): void {
		const plugin = this.plugin;
		const tracker = ctx.tracker;
		const isCurrent = tracker.state.currentId === c.id;
		const row = table.row();
		row.tr.toggleClass("is-current", isCurrent);
		/** Un campo de texto de la fila (con su clave de foco). */
		const input = (td: HTMLElement, key: string, value: string, placeholder = "") => {
			const el = td.createEl("input", { type: "text", cls: "strakes-enc-input", value, attr: { placeholder } });
			el.dataset.focusKey = `${c.id}:${key}`;
			el.disabled = locked;
			return el;
		};

		// Su statblock (la ventanita, con sus casillas; con el candado cerrado, solo se ven).
		statblockCell(row.cell("statblock"), plugin, tracker, c, () => this.open?.locked === true);

		// Nombre: el turno (clic: darle el turno o quitárselo) y el nombre.
		const nameTd = row.cell("name");
		nameTd.addClass("strakes-enc-name");
		nameTd.toggleClass("is-player", c.isPlayer);
		nameTd.toggleClass("is-hidden", c.hidden);
		const line = nameTd.createDiv("strakes-enc-name-line");
		const turn = line.createSpan("strakes-enc-turn");
		setIcon(turn, isCurrent ? "play" : "circle");
		if (!locked) {
			turn.addClass("is-clickable");
			setTooltip(turn, isCurrent ? T("encounters.clearTurn") : T("initiativeView.setAsCurrentTurn"));
			turn.onclick = () => tracker.setCurrent(isCurrent ? null : c.id);
		}
		const name = input(line, "name", c.name);
		name.addEventListener("change", () => tracker.update(c.id, { name: name.value.trim() || c.name }));

		// Cantidad, PJ/Aliado y Oculto.
		const countText = c.count && c.count > 1 ? String(c.count) : "";
		const count = input(row.cell("count"), "count", countText, "1");
		count.inputMode = "numeric";
		count.addEventListener("change", () => {
			const v = count.value.trim();
			const n = parseInt(v, 10);
			if (v && !(/^\d+$/.test(v) && n >= 1)) {
				new Notice(T("initiativeView.quantityAtLeastOne"));
				count.value = countText;
				return;
			}
			tracker.update(c.id, { count: n > 1 ? Math.min(n, 30) : undefined });
		});
		flagCell(row.cell("isPlayer"), c.isPlayer, (v) => tracker.update(c.id, { isPlayer: v }), locked);
		flagCell(row.cell("hidden"), c.hidden, (v) => tracker.update(c.id, { hidden: v }), locked);

		// PG, máximos y temporales: vacíos, los medios del statblock (sin temporales) al cargarlo.
		const stats = statblockStatsAt(plugin, c.statblock);
		const avg = stats?.hp !== undefined ? String(stats.hp) : "";
		const numberField = (key: "hp" | "maxHp" | "tempHp", placeholder: string) => {
			const v = c[key];
			const text = v === null ? "" : String(v);
			const el = input(row.cell(key), key, text, placeholder);
			el.inputMode = "numeric";
			el.addEventListener("change", () => {
				const t = el.value.trim();
				const n = parseInt(t, 10);
				if (t && (!/^-?\d+$/.test(t) || (key === "tempHp" && n < 0))) {
					new Notice(T("encounters.invalidNumber"));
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

		// Iniciativa: un número, fija; «+3» / «-1», modificador; vacía, la del statblock (se tira al cargarlo).
		const initText = c.initiative !== null ? String(c.initiative) : c.initiativeMod !== undefined ? signedMod(c.initiativeMod) : "";
		const init = input(row.cell("initiative"), "init", initText, rollText(stats?.initiative));
		init.addEventListener("change", () => {
			const typed = init.value.trim().replace("−", "-");
			if (!typed) return tracker.update(c.id, { initiative: null, initiativeMod: undefined }, true);
			if (/^[+-]\d+$/.test(typed)) return tracker.update(c.id, { initiative: null, initiativeMod: parseInt(typed, 10) }, true);
			const r = parseInitiative(typed);
			if (!r) {
				new Notice(T("encounters.invalidInitiative"));
				init.value = initText;
				return;
			}
			if (!/^\d+$/.test(typed)) new Notice(`${c.name}: ${r.detail}`);
			tracker.update(c.id, { initiative: r.value, initiativeMod: undefined }, true);
		});

		// Condiciones: como en el tracker (clic, su ficha; clic derecho, quitarla) y «+» para añadir o quitar.
		const conds = row.cell("conditions").createDiv("strakes-enc-conds");
		renderConditionChips(conds, c, { interactive: !locked, details: true, plugin, tracker });
		const addCond = iconButton(conds, "plus", T("initiativeView.addOrRemoveConditions"), (evt) => showConditionMenu(evt, c, plugin, tracker));
		addCond.addClass("strakes-enc-cond-add");
		(addCond as HTMLButtonElement).disabled = locked;

		// Casillas gastadas (se cambian en su statblock) y retrato (clic: elegirlo o encuadrarlo; sin guardar, el recordado).
		usedCell(row.cell("used"), plugin, c);
		const thumb = row.cell("portrait").createEl("button", { cls: "strakes-enc-thumb" });
		const recalled = c.portrait === undefined;
		renderPortrait(plugin.app, thumb, recalled ? { ...c, portrait: recalledPortrait(plugin, c) } : c);
		thumb.toggleClass("is-recalled", recalled);
		thumb.disabled = locked;
		if (!locked) {
			setTooltip(thumb, c.portrait ? T("initiativeView.portraitClickToFrameOr") : T("initiativeView.addAPortraitForCards"));
			thumb.onclick = () => editPortrait(plugin.app, c.portrait, (p) => tracker.setPortrait(c.id, p), c.name);
		}

		// Menú de la fila (turno, statblock, duplicar, mover…) y quitarlo del encuentro.
		const actions = row.cell("menu").createDiv("strakes-enc-actions");
		const menu = iconButton(actions, "more-horizontal", T("initiativeView.options"), (evt) => rowMenu(evt, ctx, c));
		(menu as HTMLButtonElement).disabled = locked;
		const remove = iconButton(actions, "trash-2", T("encounters.removeCombatant"), () => tracker.remove(c.id));
		(remove as HTMLButtonElement).disabled = locked;
	}

	/** Cambia el nombre (y el archivo). Si ya hay otro con ese nombre, se avisa y se deja el de antes. */
	private async rename(input: HTMLInputElement): Promise<void> {
		const o = this.open;
		if (!o?.path) return;
		const name = input.value.trim();
		if (!name || name === o.encounter.name) {
			input.value = o.encounter.name;
			return;
		}
		if (await encounterExists(this.plugin, name, o.path)) {
			new Notice(T("encounters.nameTaken", { name }));
			input.value = o.encounter.name;
			return;
		}
		await this.flush();
		const path = await renameEncounter(this.plugin, o.path, o.encounter, name);
		if (path) o.path = path;
		this.renderEditor();
	}
}
