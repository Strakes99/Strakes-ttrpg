import { ItemView } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import type { Columns } from "./data";

/**
 * El ancho de las vistas previas del formulario de statblocks y del editor de plantillas (1.10, pedido al probar el paso
 * 6; el ajuste `statblockPreviewWidth`, el mismo para todos): `note`, el que tendría en la nota (`previewFit`); `full`,
 * una sola columna a todo el ancho; `columns`, todas las columnas a todo el ancho, quepan o no.
 */
export type PreviewWidth = "note" | "full" | "columns";
export const PREVIEW_WIDTHS: readonly PreviewWidth[] = ["note", "full", "columns"];

/**
 * El ancho que tendría en la nota, con tantas columnas como quepan con él (de una en una, hasta las suyas). Como en
 * `styles.css`: en la nota, cada columna necesita al menos 20em (por debajo de 40em, una sola); una columna mide
 * `columnWidth` (em) o, sola, la mitad de la nota (toda, si la nota es estrecha); varias, `columnWidth` cada una más los
 * huecos, o la nota entera repartida. En px: `avail`, lo que hay en la vista previa; `noteWidth`, el ancho de la nota (el
 * de lectura cómoda, o `avail` sin él); `base`, la letra; `gap`, el hueco.
 */
export function previewFit(o: { avail: number; noteWidth: number; base: number; gap: number; columns: Columns; columnWidth?: number }): { columns: Columns; width: number } {
	const col = o.columnWidth !== undefined && o.columnWidth >= 5 && o.columnWidth <= 200 ? o.columnWidth * o.base : undefined;
	// Las columnas que muestra la nota.
	let shown: number = o.columns;
	while (shown > 1 && o.noteWidth < shown * 20 * o.base) shown--;
	const each = col ?? (shown === 1 ? (o.noteWidth >= 40 * o.base ? o.noteWidth / 2 : o.noteWidth) : (o.noteWidth - (shown - 1) * o.gap) / shown);
	// Las que caben en la vista previa con ese ancho.
	for (let k = shown; k > 1; k--) {
		const width = k * each + (k - 1) * o.gap;
		if (width <= o.avail) return { columns: k as Columns, width };
	}
	return { columns: 1, width: Math.min(o.avail, each) };
}

/**
 * Aplica a un statblock de una vista previa (o del panel del turno, siempre `note`) el ancho elegido (`mode`). `avail`: el ancho de la vista previa. Con
 * `note`, si las notas usan la lectura cómoda (lo dice una vista de notas abierta; sin ninguna, se da por hecho), la nota
 * mide `--file-line-width`; si no, lo de la vista previa. Las variables no empiezan por `--sb-`: así `measureDefaultLook`
 * no las quita (mide el ancho de columna que se ve).
 */
export function fitPreviewWidth(el: HTMLElement, avail: number, fit: { columns: Columns; columnWidth?: number }, mode: PreviewWidth): void {
	el.toggleClass("is-preview-fit", mode === "note");
	el.toggleClass("is-preview-full", mode === "full");
	el.toggleClass("is-preview-columns", mode === "columns");
	if (mode === "columns") el.setCssProps({ "--strakes-preview-columns": String(fit.columns) });
	if (mode !== "note") return;
	const style = el.win.getComputedStyle(el);
	const base = parseFloat(style.fontSize) || 16;
	const gap = parseFloat(style.getPropertyValue("--size-4-8")) || 32;
	// En una ventana aparte (el panel del turno) no suele haber notas: valen las de la principal.
	const views = [...new Set([el.doc, document])].flatMap((d) => Array.from(d.querySelectorAll(".markdown-source-view, .markdown-preview-view")));
	const readable = !views.length || views.some((v) => v.hasClass("is-readable-line-width"));
	const line = parseFloat(style.getPropertyValue("--file-line-width"));
	const plan = previewFit({ avail, noteWidth: readable && line > 0 ? line : avail, base, gap, ...fit });
	el.setCssProps({ "--strakes-preview-columns": String(plan.columns), "--strakes-preview-width": `${Math.floor(plan.width)}px` });
}

/**
 * El texto de un botón de ancho (P13; T10, 11c.3j2): lo que hará el clic. Encendido, volver al ancho de la nota.
 */
export function widthButtonLabel(mode: Exclude<PreviewWidth, "note">, active: boolean): string {
	if (active) return T("sbForm.backToNoteWidth");
	return T(mode === "full" ? "sbForm.fullWidth" : "sbForm.allColumns");
}

/**
 * Los dos botones de la barra de una vista previa: «una columna a todo el ancho» y, a su lado, «todas las columnas a todo
 * el ancho». Pulsar el activo vuelve al ancho de la nota. Devuelve con qué marcar el activo y cambiar su texto (`refit` lo
 * llama al pulsar).
 */
export function addPreviewWidthActions(view: ItemView, plugin: StrakesTTRPG, refit: () => void): () => void {
	const buttons: [Exclude<PreviewWidth, "note">, HTMLElement][] = [];
	const sync = () => {
		for (const [mode, b] of buttons) {
			const active = plugin.settings.statblockPreviewWidth === mode;
			b.toggleClass("is-active", active);
			b.setAttr("aria-label", widthButtonLabel(mode, active));
		}
	};
	const actions: [Exclude<PreviewWidth, "note">, string][] = [
		["full", "move-horizontal"],
		["columns", "columns-2"],
	];
	for (const [mode, icon] of actions) {
		const b = view.addAction(icon, widthButtonLabel(mode, false), () => {
			const s = plugin.settings;
			s.statblockPreviewWidth = s.statblockPreviewWidth === mode ? "note" : mode;
			void plugin.saveSettings();
			refit();
		});
		buttons.push([mode, b]);
	}
	return sync;
}
