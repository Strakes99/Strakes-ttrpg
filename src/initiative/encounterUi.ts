import { AbstractInputSuggest, App, FuzzySuggestModal, Modal, Setting, setTooltip } from "obsidian";
import { segmented } from "../ui/controls";
import { notify } from "../ui/notify";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { Combatant, Encounter, EncounterColumns, EncounterLoadOptions, VIEW_TYPE_INITIATIVE } from "../types";
import { dialogFooter } from "../ui/modals";
import { statblockStatsAt } from "./combatantRows";
import { alreadyInCombat, draftFromCombat, encounterCombatants, EncounterFile, listEncounters, loadOptionsFor, loadsByDefault, readEncounter, sortCombatantsBy } from "./encounters";
import { conditionsCell, EncounterTable, flagCell, inNoteCell, nameCell, portraitCell, statblockCell, tableWidth, TableSort, usedCell } from "./encounterTable";
import { recalledPortrait } from "./portrait";
import { rollText } from "./statblockLink";
import { InitiativeTracker } from "./tracker";

/**
 * Ventanas de los encuentros guardados (1.5, paso 7): «Cargar», con la tabla de los combatientes de la maqueta del
 * desarrollador (`encounterTable.ts`), y el selector de encuentros del menú del tracker. «Guardar como encuentro…»
 * abre un encuentro nuevo sin nombre en la ventana Encuentros (`EncountersPanel.ts`, decidido el 2026-11-28), que
 * tiene la lista y el editor.
 */

/** Una casilla con su texto (y su explicación debajo, si la hay). */
export function checkbox(parent: HTMLElement, label: string, value: boolean, onChange: (v: boolean) => void, desc?: string): HTMLInputElement {
	const row = parent.createEl("label", { cls: "strakes-enc-check" });
	const box = row.createEl("input", { type: "checkbox" });
	box.checked = value;
	box.addEventListener("change", () => onChange(box.checked));
	const text = row.createSpan();
	text.createSpan({ text: label });
	if (desc) text.createSpan({ cls: "strakes-enc-check-desc", text: desc });
	return box;
}

/** Sugerencias con los nombres de los encuentros guardados (para sobrescribir uno). */
export class EncounterNameSuggest extends AbstractInputSuggest<string> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private names: string[],
		private onPick: () => void,
	) {
		super(app, input);
	}
	protected getSuggestions(query: string): string[] {
		const q = query.toLowerCase();
		return this.names.filter((n) => n.toLowerCase().includes(q));
	}
	renderSuggestion(name: string, el: HTMLElement): void {
		el.setText(name);
	}
	selectSuggestion(name: string): void {
		this.input.value = name;
		this.onPick();
		this.close();
	}
}

/** Explicación de las columnas de la ventana de cargar, en el tooltip de su encabezado. */
function columnTips(): Partial<Record<keyof EncounterColumns | "select" | "name" | "portrait" | "ac", string>> {
	return {
		select: T("encounters.tipSelectLoad"),
		hp: T("encounters.tipHp"),
		maxHp: T("encounters.tipMaxHp"),
		initiative: T("encounters.tipInitiative"),
		conditions: T("encounters.tipUnchecked"),
		used: T("encounters.tipUnchecked"),
		tempHp: T("encounters.tipUnchecked"),
		ac: T("encounters.tipAc"),
		portrait: T("encounters.tipPortrait"),
	};
}

/** Texto gris de lo que saldrá por defecto (PG medios, iniciativa a tirar). */
function faint(td: HTMLElement, text: string): void {
	if (text) td.createSpan({ cls: "strakes-enc-default", text });
}

// ---------------------------------------------------------------- guardar

/**
 * «Guardar como encuentro…» (2026-11-28): un encuentro nuevo sin nombre con el combate (sin los PJ, salvo que la
 * última vez se guardaran; allí, la casilla «Incluir los PJ y aliados del combate» los mete o los quita), abierto
 * en la ventana Encuentros para editarlo; su botón Guardar lo escribe (si se sale sin guardar, pregunta).
 */
export function saveEncounterDialog(plugin: StrakesTTRPG): void {
	const state = plugin.settings.combat;
	if (!state.combatants.length) {
		notify(T("encounters.nothingToSave"));
		return;
	}
	const { encounter, lostCasters } = draftFromCombat(state, plugin.settings.encounterSave);
	if (lostCasters) notify(T("encounters.lostCasters", { count: lostCasters }), 8000);
	void plugin.openEncounters(encounter, { combat: structuredClone(state) });
}

// ---------------------------------------------------------------- cargar

/** Menú del tracker: elegir un encuentro y cargarlo. */
export async function chooseAndLoadEncounter(plugin: StrakesTTRPG): Promise<void> {
	const files = await listEncounters(plugin);
	if (!files.length) {
		notify(T("encounters.noneSaved"));
		return;
	}
	new EncounterPickerModal(plugin.app, files, (f) => loadEncounterDialog(plugin, f.encounter)).open();
}

class EncounterPickerModal extends FuzzySuggestModal<EncounterFile> {
	constructor(
		app: App,
		private files: EncounterFile[],
		private onPick: (f: EncounterFile) => void,
	) {
		super(app);
		this.setPlaceholder(T("encounters.pickPlaceholder"));
	}
	getItems(): EncounterFile[] {
		return this.files;
	}
	getItemText(f: EncounterFile): string {
		return f.encounter.name;
	}
	onChooseItem(f: EncounterFile): void {
		this.onPick(f);
	}
}

/** Resumen de un encuentro: «4 combatientes · ronda 3». */
export function encounterSummary(enc: Encounter): string {
	const n = enc.combatants.reduce((a, c) => a + (c.count && c.count > 1 ? c.count : 1), 0);
	const parts = [T("encounters.combatantCount", { count: n })];
	if (enc.currentId) parts.push(T("encounters.roundShort", { round: enc.round }));
	return parts.join(" · ");
}

/** «Cargar»: añadir o reemplazar, la tabla con lo que se carga, y la ronda y el turno. Luego, al tracker. */
export function loadEncounterDialog(plugin: StrakesTTRPG, enc: Encounter): void {
	new LoadEncounterModal(plugin, enc).open();
}

/** Vuelve a leer el encuentro del disco antes de cargarlo (por si se editó en la ventana Encuentros). */
export async function loadEncounterFrom(plugin: StrakesTTRPG, path: string): Promise<void> {
	const enc = await readEncounter(plugin, path);
	if (enc) loadEncounterDialog(plugin, enc);
	else notify(T("encounters.cantRead"));
}

/**
 * ¿Hay un tracker abierto con el candado cerrado? Entonces no se borran sus combatientes desde fuera (Z2). Con el tracker
 * cerrado no hay candado que abrir: no cuenta.
 */
export function combatIsLocked(plugin: StrakesTTRPG): boolean {
	return plugin.app.workspace.getLeavesOfType(VIEW_TYPE_INITIATIVE).some((l) => (l.view as { combatLocked?: boolean }).combatLocked === true);
}

class LoadEncounterModal extends Modal {
	/** Reemplazar borraría el combate con el candado cerrado (sin nadie en él no hay nada que proteger). */
	private readonly cantReplace: boolean;
	private opts: EncounterLoadOptions;
	private include = new Set<string>();
	private loading = false;
	/** El orden elegido con los encabezados (solo en esta ventana). */
	private sort: TableSort | null = null;

	constructor(
		private plugin: StrakesTTRPG,
		private enc: Encounter,
	) {
		super(plugin.app);
		// Las columnas y la ronda y el turno, según las marcas del encuentro; añadir o reemplazar, lo último elegido.
		this.cantReplace = plugin.tracker.combatants.length > 0 && combatIsLocked(plugin);
		this.opts = loadOptionsFor(enc, plugin.settings.encounterLoad);
		if (this.cantReplace) this.opts.replace = false;
	}

	/** Marcados por defecto: los marcados en el encuentro, salvo (al añadir con «Omitir los que ya estén») los que ya están en el combate. */
	private resetInclude(): void {
		const existing = this.plugin.tracker.combatants;
		this.include = new Set(this.enc.combatants.filter((c) => loadsByDefault(c, existing, this.opts.replace, this.opts.skipExisting)).map((c) => c.id));
	}

	/** «Omitir los que ya estén»: desmarca (o vuelve a marcar) solo las filas de los que ya están en el combate. */
	private applySkip(): void {
		const existing = this.plugin.tracker.combatants;
		for (const c of this.enc.combatants)
			if (alreadyInCombat(c, existing)) {
				if (this.opts.skipExisting) this.include.delete(c.id);
				else this.include.add(c.id);
			}
	}

	onOpen(): void {
		const { contentEl } = this;
		const enc = this.enc;
		this.titleEl.setText(T("encounters.loadTitle", { name: enc.name }));
		this.modalEl.addClass("strakes-enc-modal");
		// Lo bastante ancha para la tabla sin desplazamiento horizontal (2026-11-28, como la ventana Encuentros): sus
		// columnas y los márgenes de la ventana; si no cabe, el ancho de la pantalla.
		this.modalEl.setCssProps({ "--dialog-width": `min(${tableWidth(this.plugin, { select: true }) + 72}px, 96vw)` });
		contentEl.createDiv({ cls: "strakes-enc-hint", text: encounterSummary(enc) });
		this.resetInclude();

		// Añadir o reemplazar.
		const mode = segmented<"add" | "replace">(
			contentEl,
			[
				{ value: "add", label: T("encounters.add") },
				{
					value: "replace",
					label: T("encounters.replace"),
					blocked: this.cantReplace ? { tip: T("encounters.replaceLocked"), onClick: () => notify(T("encounters.replaceLockedNotice")) } : undefined,
				},
			],
			this.opts.replace ? "replace" : "add",
			(to) => {
				if (this.opts.replace === (to === "replace")) return;
				this.opts.replace = to === "replace";
				this.resetInclude();
				sync();
				draw();
			},
			"strakes-enc-mode",
		);

		// La opción de cada modo, justo debajo (S6; 1.12, 2c): al añadir, omitir los que ya estén; al reemplazar, restaurar la
		// ronda y el turno (si los tiene).
		const skipBox = contentEl.createDiv("strakes-enc-what");
		checkbox(skipBox, T("encounters.skipExisting"), this.opts.skipExisting, (v) => {
			this.opts.skipExisting = v;
			this.applySkip();
			draw();
		}, T("encounters.skipExistingDesc"));
		const turnBox = contentEl.createDiv("strakes-enc-what");
		if (enc.currentId) checkbox(turnBox, T("encounters.restoreTurn", { round: enc.round }), this.opts.restoreTurn, (v) => (this.opts.restoreTurn = v));
		const sync = () => {
			mode.select(this.opts.replace ? "replace" : "add");
			skipBox.toggleClass("is-hidden", this.opts.replace);
			turnBox.toggleClass("is-hidden", !this.opts.replace || !enc.currentId);
		};
		sync();

		// Combatientes: la tabla, con lo que se va a cargar.
		new Setting(contentEl).setName(T("encounters.combatantsHeading")).setHeading();
		// Un tracker sobre el encuentro, solo para los tooltips de las condiciones (nombres de los lanzadores).
		const view = new InitiativeTracker(this.plugin, { state: () => enc, save: () => {}, editing: true });
		// La tabla se rehace entera al cambiar algo (la flecha del orden va en su encabezado), sin perder el desplazamiento.
		const host = contentEl.createDiv();
		const draw = () => {
			const old = host.querySelector(".strakes-enc-table-wrap");
			const scroll = { left: old?.scrollLeft ?? 0, top: old?.scrollTop ?? 0 };
			host.empty();
			const table = new EncounterTable(host, this.plugin, {
				toggles: {
					value: (key) => this.opts.use[key],
					onChange: (key, on) => {
						this.opts.use[key] = on;
						draw();
					},
				},
				selectAll: {
					state: () => (this.include.size === enc.combatants.length ? "all" : this.include.size ? "some" : "none"),
					onChange: (on) => {
						this.include = new Set(on ? enc.combatants.map((c) => c.id) : []);
						draw();
					},
				},
				tips: columnTips(),
				sort: {
					current: this.sort,
					enabled: true,
					onSort: (key) => {
						this.sort = { key, reverse: this.sort?.key === key ? !this.sort.reverse : false };
						sortCombatantsBy(enc.combatants, key, this.sort.reverse, {
							hasPortrait: (c) => !!recalledPortrait(this.plugin, c),
							statblockAc: (c) => statblockStatsAt(this.plugin, c.statblock)?.ac,
						});
						draw();
					},
				},
			});
			for (const c of enc.combatants) this.loadRow(table, view, c, () => table.syncColumns());
			table.syncColumns();
			const wrap = host.querySelector(".strakes-enc-table-wrap");
			if (wrap) {
				wrap.scrollLeft = scroll.left;
				wrap.scrollTop = scroll.top;
			}
		};
		draw();
		contentEl.createDiv({ cls: "strakes-enc-hint", text: T("encounters.loadHint") });

		const load = async () => {
			// Un doble clic no lo carga dos veces (paso 9).
			if (this.loading) return;
			if (!this.include.size) {
				notify(T("encounters.chooseSomeone"));
				return;
			}
			this.loading = true;
			// «Reemplazar», si no se podía elegir, sigue siendo lo recordado.
			this.plugin.settings.encounterLoad = { replace: this.cantReplace ? this.plugin.settings.encounterLoad.replace : this.opts.replace, skipExisting: this.opts.skipExisting };
			await this.plugin.saveSettings();
			await loadIntoTracker(this.plugin, enc, this.opts, this.include);
			this.close();
			void this.plugin.openInitiative();
		};
		dialogFooter(this, { main: { text: T("encounters.load"), onClick: () => void load() } });
	}

	/** Una fila: cargarlo, su nombre y lo guardado de cada columna (en gris, lo que saldrá si no hay nada guardado). */
	private loadRow(table: EncounterTable, view: InitiativeTracker, c: Combatant, sync: () => void): void {
		const row = table.row();
		const box = row.cell("select").createEl("input", { type: "checkbox" });
		box.checked = this.include.has(c.id);
		row.tr.toggleClass("is-excluded", !box.checked);
		if (!this.opts.replace && alreadyInCombat(c, this.plugin.tracker.combatants)) setTooltip(box, T("encounters.alreadyInTracker"));
		box.addEventListener("change", () => {
			if (box.checked) this.include.add(c.id);
			else this.include.delete(c.id);
			row.tr.toggleClass("is-excluded", !box.checked);
			sync();
		});
		statblockCell(row.cell("statblock"), this.plugin, view, c, () => true);
		nameCell(row.cell("name"), c, this.enc.currentId === c.id);
		row.cell("count").setText(c.count && c.count > 1 ? `×${c.count}` : "");
		flagCell(row.cell("isPlayer"), c.isPlayer);
		flagCell(row.cell("hidden"), c.hidden);
		const stats = statblockStatsAt(this.plugin, c.statblock);
		const use = this.opts.use;
		const avg = stats?.hp !== undefined ? String(stats.hp) : "";
		const noted = this.plugin.noteUses.inNote(c, this.enc.combatants);
		const value = (key: "hp" | "maxHp" | "tempHp", v: number | null, fallback: string) => {
			const td = row.cell(key);
			if (noted) return inNoteCell(td);
			if (v !== null && use[key]) td.setText(String(v));
			else faint(td, fallback);
		};
		value("hp", c.hp, (use.maxHp && c.maxHp !== null ? String(c.maxHp) : "") || avg);
		value("maxHp", c.maxHp, avg);
		value("tempHp", c.tempHp, "");
		// CA: la escrita o, en gris, la de su statblock (1.5.1, paso 6).
		const acCell = row.cell("ac");
		if (c.ac !== undefined) acCell.setText(String(c.ac));
		else faint(acCell, stats?.ac !== undefined ? String(stats.ac) : "");
		const init = row.cell("initiative");
		if (use.initiative && c.initiative !== null) init.setText(String(c.initiative));
		else {
			const own = use.initiative ? c.initiativeMod : undefined;
			faint(init, own === undefined && stats?.waits ? "" : rollText(own ?? stats?.initiative));
		}
		conditionsCell(row.cell("conditions"), this.plugin, view, c);
		usedCell(row.cell("used"), this.plugin, c, this.enc.combatants);
		// Lo que se cargará: el recordado (1.5.1, paso 3b).
		const portrait = recalledPortrait(this.plugin, c);
		if (portrait) portraitCell(row.cell("portrait"), this.plugin, { ...c, portrait });
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** Mete el encuentro en el combate, con avisos de lo tirado y de los lanzadores perdidos. */
export async function loadIntoTracker(plugin: StrakesTTRPG, enc: Encounter, opts: EncounterLoadOptions, include?: ReadonlySet<string>): Promise<void> {
	// Imágenes de retratos movidas sin que el plugin se enterase (1.5.1, paso 3): también al cargar, por si llegaron
	// después de abrir la bóveda (los retratos salen del recordado).
	try {
		await plugin.repairMovedPortraits();
	} catch (e) {
		console.error("Strakes TTRPG: could not repair portraits", e);
	}
	await plugin.noteUses.load(enc.combatants);
	const tracker = plugin.tracker;
	const result = encounterCombatants(
		enc,
		tracker.combatants,
		opts,
		{
			statsOf: (path) => statblockStatsAt(plugin, path),
			portraitOf: (c) => recalledPortrait(plugin, c),
			usesInNote: (c) => plugin.noteUses.inNote(c, enc.combatants),
		},
		include,
	);
	tracker.insert(result.combatants, { replace: opts.replace, round: result.round, currentId: result.currentId, links: enc.links });
	notify(T("encounters.loaded", { name: enc.name, count: result.combatants.length }));
	if (result.rolls.length) notify(result.rolls.join("\n"), 6000);
	if (result.lostCasters) notify(T("encounters.lostCasters", { count: result.lostCasters }), 8000);
}
