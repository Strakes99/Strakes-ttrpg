import { ItemView } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";

/**
 * El ancho de las vistas previas del formulario de statblocks y del editor de plantillas (1.10, pedido al probar el paso
 * 6; el ajuste `statblockPreviewWidth`, el mismo para todos): `note`, el que tendría en la nota (`previewFit`); `full`,
 * una sola columna a todo el ancho; `columns`, todas las columnas a todo el ancho, quepan o no.
 */
export type PreviewWidth = "note" | "full" | "columns";
export const PREVIEW_WIDTHS: readonly PreviewWidth[] = ["note", "full", "columns"];

/**
 * El ancho que tendría en la nota y, si con él caben las dos columnas, a dos; si no, a una, con el ancho de una columna
 * de la nota. Como en `styles.css`: una columna mide `columnWidth` (em) o la mitad de la nota; dos, el doble más el
 * hueco, o la nota entera; con la nota por debajo de 40em, una sola. En px: `avail`, lo que hay en la vista previa;
 * `noteWidth`, el ancho de la nota (el de lectura cómoda, o `avail` sin él); `base`, la letra; `gap`, el hueco.
 */
export function previewFit(o: { avail: number; noteWidth: number; base: number; gap: number; columns: 1 | 2; columnWidth?: number }): { columns: 1 | 2; width: number } {
	const col = o.columnWidth !== undefined && o.columnWidth >= 5 && o.columnWidth <= 200 ? o.columnWidth * o.base : undefined;
	const wide = o.noteWidth >= 40 * o.base;
	if (o.columns === 2 && wide) {
		const two = col !== undefined ? 2 * col + o.gap : o.noteWidth;
		if (two <= o.avail) return { columns: 2, width: two };
		return { columns: 1, width: Math.min(o.avail, col ?? (o.noteWidth - o.gap) / 2) };
	}
	return { columns: 1, width: Math.min(o.avail, col ?? (wide ? o.noteWidth / 2 : o.noteWidth)) };
}

/**
 * Aplica a un statblock de una vista previa el ancho elegido (`mode`). `avail`: el ancho de la vista previa. Con
 * `note`, si las notas usan la lectura cómoda (lo dice una vista de notas abierta; sin ninguna, se da por hecho), la nota
 * mide `--file-line-width`; si no, lo de la vista previa. Las variables no empiezan por `--sb-`: así `measureDefaultLook`
 * no las quita (mide el ancho de columna que se ve).
 */
export function fitPreviewWidth(el: HTMLElement, avail: number, fit: { columns: 1 | 2; columnWidth?: number }, mode: PreviewWidth): void {
	el.toggleClass("is-preview-fit", mode === "note");
	el.toggleClass("is-preview-full", mode === "full");
	el.toggleClass("is-preview-columns", mode === "columns");
	if (mode === "columns") el.setCssProps({ "--strakes-preview-columns": String(fit.columns) });
	if (mode !== "note") return;
	const style = el.win.getComputedStyle(el);
	const base = parseFloat(style.fontSize) || 16;
	const gap = parseFloat(style.getPropertyValue("--size-4-8")) || 32;
	const views = Array.from(el.doc.querySelectorAll(".markdown-source-view, .markdown-preview-view"));
	const readable = !views.length || views.some((v) => v.hasClass("is-readable-line-width"));
	const line = parseFloat(style.getPropertyValue("--file-line-width"));
	const plan = previewFit({ avail, noteWidth: readable && line > 0 ? line : avail, base, gap, ...fit });
	el.toggleClass("is-preview-two", plan.columns === 2);
	el.setCssProps({ "--strakes-preview-width": `${Math.floor(plan.width)}px` });
}

/**
 * Los dos botones de la barra de una vista previa: «una columna a todo el ancho» y, a su lado, «todas las columnas a todo
 * el ancho». Pulsar el activo vuelve al ancho de la nota. Devuelve con qué marcar el activo (`refit` lo llama al pulsar).
 */
export function addPreviewWidthActions(view: ItemView, plugin: StrakesTTRPG, refit: () => void): () => void {
	const buttons: [PreviewWidth, HTMLElement][] = [];
	const sync = () => {
		for (const [mode, b] of buttons) b.toggleClass("is-active", plugin.settings.statblockPreviewWidth === mode);
	};
	const actions: [PreviewWidth, string, string][] = [
		["full", "move-horizontal", T("sbForm.fullWidth")],
		["columns", "columns-2", T("sbForm.allColumns")],
	];
	for (const [mode, icon, title] of actions) {
		const b = view.addAction(icon, title, () => {
			const s = plugin.settings;
			s.statblockPreviewWidth = s.statblockPreviewWidth === mode ? "note" : mode;
			void plugin.saveSettings();
			refit();
		});
		buttons.push([mode, b]);
	}
	return sync;
}
