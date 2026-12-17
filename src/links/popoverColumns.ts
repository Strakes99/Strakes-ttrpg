import type { TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { isSpell, readSpell } from "../spells/data";
import { Columns, isStatblock, readStatblock } from "../statblock/data";
import { statblockColumns } from "../statblock/render";
import { spellTemplateFor, templateFor } from "../statblock/template";

/** Las columnas con las que se ve un statblock o un conjuro en su nota (las suyas o las de su plantilla) y el «Ancho de columna» de su plantilla (em). */
function noteLook(plugin: StrakesTTRPG, file: TFile): { columns: Columns; columnWidth?: number } {
	const { app, settings } = plugin;
	const fm: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
	const look = (columns: Columns, columnWidth: number | undefined) => ({ columns, ...(columnWidth !== undefined ? { columnWidth } : {}) });
	if (isSpell(fm)) {
		const sp = readSpell(fm as Record<string, unknown>, file.basename);
		const template = spellTemplateFor(settings, sp.layout);
		return look(sp.columns ?? template.columns, template.appearance?.columnWidth);
	}
	if (!isStatblock(fm)) return { columns: 1 };
	const sb = readStatblock(fm as Record<string, unknown>, file.basename);
	const template = templateFor(settings, sb.layout);
	return look(statblockColumns(sb, template.columns), template.appearance?.columnWidth);
}

/** Las columnas con las que se ve un statblock o un conjuro en su nota: las suyas o las de su plantilla. */
export function noteColumns(plugin: StrakesTTRPG, file: TFile): Columns {
	return noteLook(plugin, file).columns;
}

/**
 * Columnas de un statblock en las fichas flotantes: las que se eligieron con su botón (2026-11-28) o, sin elegir, las de su
 * nota (1.10, paso 11c.3b, D9; antes, una). Las que caben, con `popoverFit`.
 */
export function popoverColumns(plugin: StrakesTTRPG, file: TFile): Columns {
	return plugin.settings.popoverColumns[file.path] ?? noteColumns(plugin, file);
}

/** Ancho de una ficha flotante de statblock con una columna, y lo que suma cada columna más (con la letra a 16 px), si su plantilla no tiene «Ancho de columna». */
export const STATBLOCK_WIDTH = 420;
const COLUMN_WIDTH = 400;
/** Con «Ancho de columna»: el hueco entre columnas (`--size-4-8`) y lo que la ficha suma al statblock (márgenes, borde y barra de desplazamiento). */
const GAP = 32;
const CHROME = 40;

/**
 * Las columnas que caben en `avail` px **sin estrecharlas** y el ancho de la ficha con ellas (pedido al probar el paso
 * 11c.3b: estrechar una columna puede estropear el diseño de la plantilla; pierde columnas de una en una, como la nota).
 * `scale`: el tamaño de la letra de las notas entre 16. `columnWidth`: el «Ancho de columna» de la plantilla (em), que se
 * respeta como en la nota (pedido al probar el paso 11c.3b). Solo una única columna puede acabar más estrecha.
 */
export function fitColumns(columns: Columns, avail: number, scale = 1, columnWidth?: number): { columns: Columns; width: number } {
	const col = columnWidth !== undefined && columnWidth >= 5 && columnWidth <= 200 ? columnWidth * 16 * scale : undefined;
	const widthOf = (n: number) => (col !== undefined ? n * col + (n - 1) * GAP + CHROME : (STATBLOCK_WIDTH + COLUMN_WIDTH * (n - 1)) * scale);
	let n: number = columns;
	while (n > 1 && widthOf(n) > avail) n--;
	return { columns: n as Columns, width: Math.min(widthOf(n), avail) };
}

/** Columnas y ancho de la ficha flotante de un statblock en la ventana de `el`. */
export function popoverFit(plugin: StrakesTTRPG, file: TFile, el: HTMLElement): { columns: Columns; width: number } {
	const size = parseFloat(el.win.getComputedStyle(el.doc.body).getPropertyValue("--font-text-size"));
	const look = noteLook(plugin, file);
	const chosen = plugin.settings.popoverColumns[file.path] ?? look.columns;
	// Con «Ancho de columna», la letra tal cual (es un ancho en em); sin él, nunca más pequeña que a 16 px.
	const scale = size / 16 || 1;
	return look.columnWidth !== undefined ? fitColumns(chosen, el.win.innerWidth - 16, scale, look.columnWidth) : fitColumns(chosen, el.win.innerWidth - 16, Math.max(1, scale));
}
