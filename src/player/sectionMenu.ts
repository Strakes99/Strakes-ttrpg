import { MarkdownPostProcessorContext, Menu, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import type { PlayerContent } from "../types";
import { headingSubpath, sectionPlace } from "./section";

/**
 * «Enviar sección a la pantalla de jugadores» con el clic derecho (1.11, paso 5c, pedido del desarrollador): en el menú del
 * editor, la sección del cursor; en modo lectura, donde Obsidian no abre ninguno, un menú propio sobre los títulos. Es un
 * atajo del comando «Enviar sección actual».
 */

/** La sección en la que está una línea de la nota (la del último título hasta ella), o nada si no hay ninguno antes. */
export function sectionOfLine(plugin: StrakesTTRPG, file: TFile, line: number, exact = false): PlayerContent {
	const headings = plugin.app.metadataCache.getFileCache(file)?.headings ?? [];
	const i = headings.reduce((last, h, k) => (h.position.start.line <= line ? k : last), -1);
	if (i < 0 || (exact && headings[i].position.start.line !== line)) return null;
	return { kind: "note", path: file.path, subpath: headingSubpath(headings[i].heading), place: sectionPlace(headings, i) };
}

/** Añade la opción a `menu`, si hay sección. */
export function addSectionItem(plugin: StrakesTTRPG, menu: Menu, section: PlayerContent): void {
	if (!section) return;
	menu.addItem((i) =>
		i
			.setTitle(T("main.sendSectionToPlayerScreen"))
			.setIcon("monitor-up")
			.onClick(() => void plugin.sendToPlayers(section)),
	);
}

/**
 * ¿Es `text` la nota entera? En la vista previa flotante de `[[Nota#Sección]]` es solo ese trozo, y sus líneas no son las
 * del archivo: se enviaría otra sección (revisión de la 1.11, R1). Lo es si cada título está en su línea.
 */
function isWholeNote(plugin: StrakesTTRPG, file: TFile, text: string): boolean {
	const lines = text.split("\n");
	return (plugin.app.metadataCache.getFileCache(file)?.headings ?? []).every((h) => lines[h.position.start.line]?.includes(h.heading));
}

/**
 * El menú de los títulos en modo lectura. Los enlaces de un título conservan el suyo, y lo que no es una nota abierta (la
 * pantalla de jugadores, un statblock) no lo tiene: ahí Obsidian no da la línea (`getSectionInfo`).
 */
export function connectHeadingMenus(plugin: StrakesTTRPG, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
	for (const heading of Array.from(el.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")))
		heading.addEventListener("contextmenu", (evt) => {
			if (evt.defaultPrevented || (evt.target as HTMLElement).closest("a")) return;
			const info = ctx.getSectionInfo(el);
			const file = info && plugin.app.vault.getFileByPath(ctx.sourcePath);
			const section = file && isWholeNote(plugin, file, info.text) && sectionOfLine(plugin, file, info.lineStart, true);
			if (!section) return;
			evt.preventDefault();
			const menu = new Menu();
			addSectionItem(plugin, menu, section);
			menu.showAtMouseEvent(evt);
		});
}
