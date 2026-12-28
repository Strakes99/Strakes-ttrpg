import { setIcon, setTooltip } from "obsidian";
import { nameParts } from "./nameText";
import { T } from "../i18n";
import { showCombatantStatblock } from "../links/linkPopover";
import type StrakesTTRPG from "../main";
import { Combatant, EncounterColumns } from "../types";
import { renderConditionChips } from "./conditionUi";
import { EncounterSortKey } from "./encounters";
import { renderPortrait } from "./portrait";
import { useNames } from "./statblockLink";
import type { InitiativeTracker } from "./tracker";

/**
 * La tabla de los combatientes de un encuentro (1.5, paso 7; maqueta del desarrollador del 2026-11-28, nota
 * «Maqueta de guardar Encuentros»): una fila por combatiente y una columna por dato. Cada columna de datos lleva su
 * casilla **junto al encabezado, en la misma celda** (en el editor: si se carga por defecto; al cargar: si se usa
 * lo guardado). Los anchos de las columnas se cambian **arrastrando el borde derecho de su encabezado** y se
 * recuerdan para todas las tablas de encuentros (`settings.encounterColumnWidths`). **Clic en el nombre de un
 * encabezado** ordena por esa columna (otra vez, al revés). La usan la ventana de cargar (`encounterUi.ts`, con una
 * casilla por fila: si se carga) y el editor de la ventana Encuentros (`EncountersPanel.ts`, con una columna para
 * el menú y quitar cada fila).
 */

/** `count`, `isPlayer`, `hidden` y `statblock` no llevan casilla en el encabezado: siempre se guardan y se cargan. */
export type EncounterColumn = "select" | "portrait" | "statblock" | "name" | "count" | "isPlayer" | "hidden" | keyof EncounterColumns | "ac" | "menu";

/** Las columnas de datos (con su casilla en el encabezado). */
export const DATA_COLUMNS: (keyof EncounterColumns)[] = ["hp", "maxHp", "tempHp", "initiative", "conditions", "used"];

/**
 * El orden de las columnas (2026-11-28): como la fila del tracker si se pusieran sus dos líneas una detrás de otra
 * (retrato, statblock, nombre, iniciativa; PG…), con cantidad, recursos, PJ/Aliado y Oculto donde les toca.
 */
const ORDER: EncounterColumn[] = ["select", "portrait", "statblock", "name", "initiative", "count", "hp", "maxHp", "tempHp", "ac", "conditions", "used", "isPlayer", "hidden", "menu"];

/** Encabezados con un icono en lugar del nombre (que va en el tooltip). */
const HEADER_ICON: Partial<Record<EncounterColumn, string>> = { portrait: "square-user", statblock: "scroll-text", isPlayer: "user", hidden: "monitor-off" };

/**
 * Anchos por defecto: el encabezado entero (en negrita), con su casilla y la flecha del orden, sin cortarse (2026-11-28:
 * el ancho no cambia al ordenar; la flecha ya cabe).
 */
const DEFAULT_WIDTH: Record<EncounterColumn, number> = { select: 34, portrait: 68, statblock: 50, name: 170, count: 92, isPlayer: 50, hidden: 50, hp: 76, maxHp: 108, tempHp: 150, ac: 70, initiative: 120, conditions: 150, used: 130, menu: 80 };
const MIN_WIDTH = 28;

/** Columnas con un icono en el encabezado (2026-11-28): su nombre va en el tooltip. */
function fullLabel(key: EncounterColumn): string {
	return HEADER_ICON[key] ? columnLabel(key) : "";
}

/** El ancho de una tabla con esas columnas (la ventana Encuentros sale con él, sin desplazamiento horizontal). */
export function tableWidth(plugin: StrakesTTRPG, opts: { select?: boolean; menu?: boolean }): number {
	return ORDER.filter((k) => (k === "select" ? !!opts.select : k === "menu" ? !!opts.menu : true)).reduce((a, k) => a + (plugin.settings.encounterColumnWidths[k] ?? DEFAULT_WIDTH[k]), 0);
}

export function columnLabel(key: EncounterColumn): string {
	switch (key) {
		case "select":
		case "menu":
			return "";
		case "statblock":
			return T("encounters.colStatblockFull");
		case "name":
			return T("encounters.colName");
		case "count":
			return T("encounters.colCount");
		case "isPlayer":
			return T("initiativeView.pcAlly");
		case "hidden":
			return T("initiativeView.hidden");
		case "hp":
			return T("encounters.colHp");
		case "maxHp":
			return T("encounters.colMaxHp");
		case "tempHp":
			return T("encounters.colTempHp");
		case "ac":
			return T("encounters.colAc");
		case "initiative":
			return T("encounters.colInitiative");
		case "conditions":
			return T("encounters.colConditions");
		case "used":
			return T("encounters.colUsed");
		case "portrait":
			return T("encounters.colPortraitFull");
	}
}

/** El orden elegido con los encabezados: la columna y si va al revés. */
export interface TableSort {
	key: EncounterSortKey;
	reverse: boolean;
}

export interface TableOptions {
	/** Casilla de cada columna de datos: su valor y qué hacer al cambiarla. */
	toggles: { value: (key: keyof EncounterColumns) => boolean; onChange: (key: keyof EncounterColumns, on: boolean) => void };
	/** Con una casilla por fila (la ventana de cargar) y la de «todos» en su encabezado: su estado y qué hacer al cambiarla. */
	selectAll?: { state: () => "all" | "some" | "none"; onChange: (on: boolean) => void };
	/** Explicación de cada columna (tooltip del encabezado). */
	tips?: Partial<Record<EncounterColumn, string>>;
	/** Con la columna del menú y quitar de cada fila (el editor). */
	menu?: boolean;
	/** Ordenar con clic en los encabezados (2026-11-28): el orden actual (para la flecha) y qué hacer al elegir uno. */
	sort?: { current: TableSort | null; enabled: boolean; onSort: (key: EncounterSortKey) => void };
}

/** Una fila: su `<tr>` y la celda de cada columna (vacía, para rellenar). */
export interface TableRow {
	tr: HTMLTableRowElement;
	cell: (key: EncounterColumn) => HTMLTableCellElement;
}

export class EncounterTable {
	readonly table: HTMLTableElement;
	private tbody: HTMLTableSectionElement;
	private tfoot: HTMLTableSectionElement | null = null;
	private cols = new Map<EncounterColumn, HTMLTableColElement>();
	private selectAllBox: HTMLInputElement | null = null;
	private readonly keys: EncounterColumn[];

	constructor(
		parent: HTMLElement,
		private plugin: StrakesTTRPG,
		private opts: TableOptions,
	) {
		this.keys = ORDER.filter((k) => (k === "select" ? !!opts.selectAll : k === "menu" ? !!opts.menu : true));
		const wrap = parent.createDiv("strakes-enc-table-wrap");
		this.table = wrap.createEl("table", { cls: "strakes-enc-table" });
		const group = this.table.createEl("colgroup");
		for (const key of this.keys) this.cols.set(key, group.createEl("col"));
		const head = this.table.createEl("thead").createEl("tr");
		for (const key of this.keys) {
			const th = head.createEl("th");
			th.dataset.col = key;
			const inner = th.createDiv("strakes-enc-th");
			let tip = [fullLabel(key), this.opts.tips?.[key] ?? ""].filter(Boolean).join("\n");
			if (key === "select") {
				const box = inner.createEl("input", { type: "checkbox" });
				this.selectAllBox = box;
				setTooltip(box, T("encounters.selectAll"));
				box.addEventListener("change", () => this.opts.selectAll?.onChange(box.checked));
			} else if (key !== "menu") {
				const icon = HEADER_ICON[key];
				const label = inner.createSpan({ cls: "strakes-enc-th-label", text: icon ? "" : columnLabel(key) });
				if (icon) {
					// Centrado, y la flecha del orden encima del borde derecho: se ve igual con flecha o sin ella.
					th.addClass("is-icon-col");
					label.addClass("is-icon");
					setIcon(label, icon);
				}
				const sort = opts.sort;
				if (sort) {
					const k: EncounterSortKey = key;
					if (sort.current?.key === k) setIcon(inner.createSpan("strakes-enc-sort-arrow"), sort.current.reverse ? "arrow-up" : "arrow-down");
					if (sort.enabled) {
						label.addClass("is-sortable");
						label.onclick = () => sort.onSort(k);
						tip = tip ? `${tip}\n${T("encounters.sortTip")}` : T("encounters.sortTip");
					}
				}
				if ((DATA_COLUMNS as string[]).includes(key)) {
					const col = key as keyof EncounterColumns;
					const box = inner.createEl("input", { type: "checkbox" });
					box.checked = this.opts.toggles.value(col);
					box.addEventListener("change", () => {
						this.opts.toggles.onChange(col, box.checked);
						this.syncColumns();
					});
				}
			}
			if (tip) setTooltip(th, tip);
			if (key !== "select" && key !== "menu") this.resizeHandle(th, key);
		}
		this.tbody = this.table.createEl("tbody");
		this.applyWidths();
	}

	private width(key: EncounterColumn): number {
		return this.plugin.settings.encounterColumnWidths[key] ?? DEFAULT_WIDTH[key];
	}

	/** Anchos de las columnas (tabla de ancho fijo: la suma de todas). */
	private applyWidths(): void {
		let total = 0;
		for (const key of this.keys) {
			const w = this.width(key);
			total += w;
			this.cols.get(key)?.setCssStyles({ width: `${w}px` });
		}
		this.table.setCssStyles({ width: `${total}px` });
	}

	/** Arrastrar el borde derecho del encabezado cambia el ancho de la columna; al soltar, se recuerda para todas las tablas. */
	private resizeHandle(th: HTMLElement, key: EncounterColumn): void {
		const handle = th.createDiv("strakes-enc-resize");
		handle.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			const win = th.win;
			const startX = e.clientX;
			const start = this.width(key);
			const widths = this.plugin.settings.encounterColumnWidths;
			const move = (ev: PointerEvent) => {
				widths[key] = Math.max(MIN_WIDTH, Math.round(start + ev.clientX - startX));
				this.applyWidths();
			};
			const up = () => {
				win.removeEventListener("pointermove", move);
				win.removeEventListener("pointerup", up);
				void this.plugin.saveSettings();
			};
			win.addEventListener("pointermove", move);
			win.addEventListener("pointerup", up);
		});
	}

	/** Vacía las filas (para volver a dibujarlas). */
	clear(): void {
		this.tbody.empty();
	}

	row(): TableRow {
		return this.makeRow(this.tbody);
	}

	/** Una fila al pie de la tabla (la de añadir del editor, 2026-11-28). */
	footRow(): TableRow {
		this.tfoot ??= this.table.createEl("tfoot");
		return this.makeRow(this.tfoot);
	}

	private makeRow(section: HTMLTableSectionElement): TableRow {
		const tr = section.createEl("tr");
		const cells = new Map<EncounterColumn, HTMLTableCellElement>();
		for (const key of this.keys) {
			const td = tr.createEl("td");
			td.dataset.col = key;
			cells.set(key, td);
		}
		// Una columna que esta tabla no tiene: una celda suelta (no se ve).
		return { tr, cell: (key) => cells.get(key) ?? createEl("td") };
	}

	/** Columnas sin marcar, atenuadas; la casilla de «todos», según las filas. Llamarla tras dibujar las filas. */
	syncColumns(): void {
		for (const key of DATA_COLUMNS) {
			const on = this.opts.toggles.value(key);
			this.table.querySelectorAll<HTMLElement>(`td[data-col="${key}"], th[data-col="${key}"]`).forEach((el) => el.toggleClass("is-off", !on));
		}
		const box = this.selectAllBox;
		const state = this.opts.selectAll?.state();
		if (!box || !state) return;
		box.checked = state === "all";
		box.indeterminate = state === "some";
	}
}

// ---------------------------------------------------------------- celdas

/** Iconos de sus condiciones (con sus datos en el tooltip), como en el tracker. */
export function conditionsCell(td: HTMLElement, plugin: StrakesTTRPG, tracker: InitiativeTracker, c: Combatant): void {
	const box = td.createDiv("strakes-enc-conds");
	renderConditionChips(box, c, { interactive: false, details: true, plugin, tracker });
}

/** «En la nota»: sus usos o sus PG (1.10, paso 12a). */
export function inNoteCell(td: HTMLElement): void {
	const note = td.createDiv({ cls: "strakes-enc-cell-text strakes-enc-default", text: T("encounters.usedInNote") });
	setTooltip(note, T("encounters.usedInNoteDesc"));
}

/**
 * Las casillas gastadas de su statblock: los nombres (o cuántas, si no se encuentra el statblock). De quien las tiene en su
 * nota (`list`: los de su encuentro; 1.10, paso 12a), que están en ella.
 */
export function usedCell(td: HTMLElement, plugin: StrakesTTRPG, c: Combatant, list: readonly Combatant[]): void {
	if (plugin.noteUses.inNote(c, list)) return inNoteCell(td);
	const keys = Object.keys(c.used ?? {});
	if (!keys.length) return;
	const sb = plugin.tracker.statblockOf(c);
	const names = sb ? useNames(sb, keys) : [];
	const text = names.length ? names.join(", ") : String(keys.reduce((a, k) => a + (c.used?.[k] ?? 0), 0));
	const span = td.createDiv({ cls: "strakes-enc-cell-text", text });
	setTooltip(span, text);
}

/** Su retrato (o la inicial), pequeño. */
export function portraitCell(td: HTMLElement, plugin: StrakesTTRPG, c: Combatant): void {
	renderPortrait(plugin.app, td.createDiv("strakes-enc-thumb"), c);
}

/**
 * Su statblock: el botón del pergamino abre su ficha flotante (con sus casillas; \`readonly\`: solo se ven). `tracker`: el
 * de las filas (el combatiente tiene que estar en él).
 */
export function statblockCell(td: HTMLElement, plugin: StrakesTTRPG, tracker: InitiativeTracker, c: Combatant, readonly: () => boolean): void {
	if (!c.statblock) return;
	const sbName = c.statblock.split("/").pop()?.replace(/\.md$/i, "") ?? c.statblock;
	const b = td.createEl("button", { cls: "clickable-icon strakes-icon-btn strakes-enc-sb is-linked" });
	setIcon(b, "scroll-text");
	setTooltip(b, T("initiativeView.showStatblock", { name: sbName }));
	b.onclick = () => showCombatantStatblock(plugin, b, c.id, tracker, readonly);
}

/**
 * El nombre, con la línea de la izquierda como en el tracker (gris; azul los PJ y aliados; el color de acento, el del
 * turno) y en cursiva si está oculto.
 */
export function nameCell(td: HTMLElement, c: Combatant, current = false): void {
	td.addClass("strakes-enc-name");
	td.toggleClass("is-player", c.isPlayer);
	td.toggleClass("is-hidden", c.hidden);
	td.toggleClass("is-current", current);
	const span = td.createDiv("strakes-enc-cell-text");
	nameParts(span, c.name);
	setTooltip(span, c.name);
}

/**
 * La casilla de PJ/Aliado u Oculto (marcada: lo es; el icono va solo en el encabezado, 2026-11-28). `onChange`
 * para cambiarla (con `disabled`, en su sitio pero desactivada); sin él, solo se ve.
 */
export function flagCell(td: HTMLElement, value: boolean, onChange?: (v: boolean) => void, disabled = false): HTMLInputElement {
	const box = td.createEl("input", { type: "checkbox" });
	box.checked = value;
	if (onChange) box.addEventListener("change", () => onChange(box.checked));
	box.disabled = disabled || !onChange;
	return box;
}

/** «1d20 + 3», la tirada que se hará al cargar. */
export function rollText(mod: number | undefined): string {
	return mod === undefined || mod === 0 ? "1d20" : `1d20 ${mod > 0 ? "+" : "−"} ${Math.abs(mod)}`;
}
