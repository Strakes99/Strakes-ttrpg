import { App, Component, FuzzySuggestModal, Menu, setIcon, TFile } from "obsidian";
import { T } from "../i18n";
import { followNoteLinks } from "../links/noteLinks";
import { MAP_EXTENSION } from "../types";
import { tagRemove } from "../statblock/formKit";
import { notify } from "../ui/notify";

/**
 * Las notas y los mapas de un combate o de un encuentro guardado (1.12, paso 5): los enlaces del pie del tracker y los del
 * campo «Notas y mapas» de la ventana Encuentros. Se guardan por su ruta (`links`) y siguen al archivo al renombrarlo.
 */

const isMap = (path: string) => path.toLowerCase().endsWith(`.${MAP_EXTENSION}`);
const shownName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");

/** ¿Se puede enlazar? Las notas y los mapas que no estén ya. */
export const linkable = (links: readonly string[]) => (f: TFile): boolean => (f.extension === "md" || f.extension.toLowerCase() === MAP_EXTENSION) && !links.includes(f.path);

/** Los enlaces de `links` en `parent`, cada uno con su icono y, con `remove`, su ×; `wrap` da dónde va cada uno. */
export function renderEncounterLinks(app: App, parent: HTMLElement, links: readonly string[], opts: { wrap: (path: string) => HTMLElement; menu?: (menu: Menu, path: string) => void; remove?: (path: string) => void }): void {
	for (const path of links) {
		const box = opts.wrap(path);
		const map = isMap(path);
		const exists = app.vault.getAbstractFileByPath(path) instanceof TFile;
		const linktext = map ? path : path.replace(/\.md$/i, "");
		const icon = box.createSpan("strakes-enc-link-icon");
		setIcon(icon, map ? "map" : "file-text");
		const a = box.createEl("a", { cls: `internal-link strakes-enc-link${exists ? "" : " is-unresolved"}`, text: shownName(path), attr: { "data-href": linktext } });
		// Un mapa que ya no está no se crea al pulsarlo, como haría Obsidian con una nota.
		if (map && !exists)
			for (const type of ["click", "auxclick"] as const)
				a.addEventListener(type, (evt) => {
					if (evt.button === 2) return;
					evt.preventDefault();
					notify(T("playerScreenView.mapNotFound", { path }));
				});
		const { menu, remove } = opts;
		if (remove) tagRemove(box, () => remove(path));
		if (menu)
			a.addEventListener("contextmenu", (evt) => {
				evt.preventDefault();
				evt.stopPropagation();
				const m = new Menu();
				app.workspace.handleLinkContextMenu(m, linktext, "");
				menu(m, path);
				m.showAtMouseEvent(evt);
			});
	}
	followNoteLinks(app, parent, () => "");
}

/** Buscar la nota o el mapa que se añade. */
export class EncounterLinkModal extends FuzzySuggestModal<TFile> {
	constructor(
		app: App,
		private links: readonly string[],
		private onPick: (path: string) => void,
	) {
		super(app);
		this.setPlaceholder(T("encounters.linkPlaceholder"));
	}
	getItems(): TFile[] {
		return this.app.vault.getFiles().filter(linkable(this.links));
	}
	getItemText(f: TFile): string {
		return f.path;
	}
	onChooseItem(f: TFile): void {
		this.onPick(f.path);
	}
}

/** Vuelve a dibujar (`render`) si se crea o se elimina uno de los archivos enlazados: cambia si está roto. */
export function watchEncounterLinks(owner: Component, app: App, links: () => readonly string[] | undefined, render: () => void): void {
	const check = (file: { path: string }) => {
		if (links()?.includes(file.path)) render();
	};
	owner.registerEvent(app.vault.on("create", check));
	owner.registerEvent(app.vault.on("delete", check));
}
