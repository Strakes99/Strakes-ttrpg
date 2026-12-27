import { App, getLinkpath, HoverParent, Keymap, Menu, PaneType, TFile } from "obsidian";

/**
 * Los enlaces, como los de Obsidian (1.11): dónde se abre una nota, el menú del clic derecho y los `[[enlaces]]` de los
 * textos que se dibujan fuera de una nota, que Obsidian no atiende (solo lo hace en sus vistas).
 */

/** Las vistas previas del plugin (la del formulario y la del editor de plantillas). */
const PREVIEWS = ".strakes-sb-preview, .strakes-tpl-preview";
/** Las pestañas que no se sustituyen al abrir una nota: los formularios y el editor de plantillas. */
const KEPT_VIEWS = new Set(["strakes-statblock-editor", "strakes-spell-editor", "strakes-template-editor"]);

/** En la pantalla de jugadores, ningún enlace hace nada. */
export const inPlayerScreen = (el: Element): boolean => el.closest(".strakes-player") !== null;

/**
 * Dónde se abre la nota de un enlace pulsado: en la misma pestaña o, con Ctrl/Cmd o el botón central, donde diga Obsidian
 * (otra pestaña, una división, una ventana). Desde una vista previa, o si la pestaña activa es un formulario o el editor de
 * plantillas, nunca encima de ellos: en otra pestaña.
 */
export function openWhere(app: App, el: Element, evt: MouseEvent | KeyboardEvent): PaneType | boolean {
	const mod = Keymap.isModEvent(evt);
	if (mod) return mod;
	const active = app.workspace.getMostRecentLeaf?.()?.view?.getViewType();
	return el.closest(PREVIEWS) || (active && KEPT_VIEWS.has(active)) ? "tab" : false;
}

/** Un clic, también con el botón central (sin que empiece el desplazamiento automático). */
export function onAnyClick(el: HTMLElement, run: (e: MouseEvent) => void): void {
	el.addEventListener("click", run);
	el.addEventListener("mousedown", (e) => {
		if (e.button === 1) e.preventDefault();
	});
	el.addEventListener("auxclick", (e) => {
		if (e.button === 1) run(e);
	});
}

/** Lo que un enlace añade al menú de clic derecho del elemento donde está (preparar un conjuro, elegir una opción). */
const linkMenus = new WeakMap<Event, (menu: Menu) => void>();
export const linkMenuOf = (evt: Event): ((menu: Menu) => void) | undefined => linkMenus.get(evt);

/** El menú de Obsidian de un enlace a una nota: solo o detrás del que ya tenga su elemento. */
export function noteMenu(app: App, el: Element, evt: MouseEvent, linktext: string, sourcePath: string): void {
	const add = (menu: Menu) => void app.workspace.handleLinkContextMenu(menu, linktext, sourcePath);
	if (el.closest(".has-mark-menu")) {
		linkMenus.set(evt, add);
		return;
	}
	evt.preventDefault();
	evt.stopPropagation();
	const menu = new Menu();
	add(menu);
	menu.showAtMouseEvent(evt);
}

/** El de un enlace del plugin, que ya sabe cuál es su nota. */
export const fileMenu = (app: App, el: Element, evt: MouseEvent, file: TFile): void => noteMenu(app, el, evt, app.metadataCache.fileToLinktext(file, ""), "");

/**
 * Atiende los `[[enlaces]]` de los textos de `root`, un sitio donde Obsidian no lo hace (fichas flotantes, vistas previas,
 * panel del turno). Las notas incrustadas dentro sí las lleva él. `sourcePath`: la nota desde la que se buscan.
 */
export function followNoteLinks(app: App, root: HTMLElement, sourcePath: () => string): void {
	const hoverParent: HoverParent = { hoverPopover: null };
	const linkAt = (evt: Event): { el: HTMLElement; target: string } | null => {
		if (evt.defaultPrevented) return null;
		const node = evt.target as Node | null;
		const el = node?.instanceOf(HTMLElement) ? node.closest<HTMLElement>("a.internal-link") : null;
		const target = el?.getAttribute("data-href") ?? el?.getAttribute("href");
		return el && target && root.contains(el) && !el.closest(".markdown-embed, .markdown-preview-view") ? { el, target } : null;
	};
	onAnyClick(root, (evt) => {
		const link = linkAt(evt);
		if (!link) return;
		evt.preventDefault();
		evt.stopPropagation();
		void app.workspace.openLinkText(link.target, sourcePath(), openWhere(app, link.el, evt));
	});
	root.addEventListener("mouseover", (event) => {
		const link = linkAt(event);
		// Los del equipo (`strakes-note-link`) ya la piden.
		if (link && !link.el.classList.contains("strakes-note-link"))
			app.workspace.trigger("hover-link", { event, source: "preview", hoverParent, targetEl: link.el, linktext: link.target, sourcePath: sourcePath() });
	});
	root.addEventListener("contextmenu", (evt) => {
		const link = linkAt(evt);
		if (link) noteMenu(app, link.el, evt, link.target, sourcePath());
	});
}

/** Marca como rotos los `[[enlaces]]` ya dibujados que no llevan a ninguna nota (Obsidian solo lo hace en sus vistas). */
export function markBrokenNoteLinks(app: App, root: HTMLElement, sourcePath: string): void {
	for (const a of Array.from(root.querySelectorAll<HTMLElement>("a.internal-link"))) {
		const path = getLinkpath(a.getAttribute("data-href") ?? "");
		if (path && !app.metadataCache?.getFirstLinkpathDest?.(path, sourcePath)) a.classList.add("is-unresolved");
	}
}
