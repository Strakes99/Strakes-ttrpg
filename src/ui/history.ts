import { ItemView, Platform, Scope } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";

/**
 * Deshacer y rehacer con el teclado en las ventanas del plugin (1.11, paso 6a; P23, Z20): los formularios, el editor de
 * plantillas, el tracker, los encuentros y los mapas.
 *  - **Teclas fijas**, las del editor de notas de Obsidian (que en el ordenador no se pueden cambiar): `registerHistoryKeys`.
 *  - **Comandos** «Deshacer» y «Rehacer», sin atajo, para quien use otro: `addHistoryCommands`.
 * Con el cursor en un campo de texto solo se deshace lo del campo; fuera de él, lo de la ventana.
 */
export interface HistoryOwner {
	/** Lo mismo que los botones ↶ (`back`) y ↷; sin pasos, nada. */
	stepHistory(back: boolean): void;
}

const isOwner = (x: unknown): x is HistoryOwner => typeof (x as Partial<HistoryOwner> | null)?.stepHistory === "function";

/** Los tipos de `input` en los que no se escribe: ahí Ctrl+Z es el de la ventana. */
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

/** Si es un campo en el que se escribe, con su propio deshacer. */
export function isTextField(el: Element | null): boolean {
	if (!el) return false;
	if (el.tagName === "INPUT") return !NOT_TEXT.has((el as HTMLInputElement).type);
	return el.tagName === "TEXTAREA" || !!el.closest('[contenteditable]:not([contenteditable="false"])');
}

/** De quién es el deshacer: de la ventana de encuentros, si es donde se está trabajando en `doc`, o de la vista activa. */
function historyOwner(plugin: StrakesTTRPG, view: unknown, doc: Document): HistoryOwner | null {
	const panel = plugin.encountersPanel;
	if (panel?.inUse && panel.isIn(doc)) return panel;
	return isOwner(view) ? view : null;
}

/** Ctrl+Z y Ctrl+Y (Cmd+Z y Cmd+Mayús+Z en Mac; en Linux, también Ctrl+Mayús+Z). */
const historyKeys = (): [("Mod" | "Shift")[], string, boolean][] => [
	[["Mod"], "z", true],
	...(Platform.isMacOS ? [] : ([[["Mod"], "y", false]] as [("Mod" | "Shift")[], string, boolean][])),
	...(Platform.isMacOS || Platform.isLinux ? ([[["Mod", "Shift"], "z", false]] as [("Mod" | "Shift")[], string, boolean][]) : []),
];

/** Las teclas en una vista, mientras es la activa. Llamar con su `scope` propio ya puesto, si lo tiene. */
export function registerHistoryKeys(plugin: StrakesTTRPG, view: ItemView): void {
	const scope = (view.scope ??= new Scope(view.app.scope));
	for (const [modifiers, key, back] of historyKeys())
		scope.register(modifiers, key, () => {
			// Sin devolver `false`, la tecla sigue su camino: la del campo.
			if (isTextField(view.containerEl.doc.activeElement)) return;
			historyOwner(plugin, view, view.containerEl.doc)?.stepHistory(back);
			return false;
		});
}

/** Si unas teclas son las de deshacer (`true`) o rehacer (`false`); `null`, ninguna. Para lo que no es una vista. */
export function historyKey(evt: KeyboardEvent): boolean | null {
	const mod = Platform.isMacOS ? evt.metaKey && !evt.ctrlKey : evt.ctrlKey && !evt.metaKey;
	if (!mod || evt.altKey) return null;
	return historyKeys().find(([m, key]) => key === evt.key.toLowerCase() && m.includes("Shift") === evt.shiftKey)?.[2] ?? null;
}

/**
 * Los comandos, solo en la paleta de las ventanas del plugin. Un comando con atajo se queda la tecla en todo Obsidian aunque
 * no haga nada: si alguien le pone Ctrl+Z, en una nota o en un campo hace el deshacer de siempre.
 */
export function addHistoryCommands(plugin: StrakesTTRPG): void {
	const { workspace } = plugin.app;
	const add = (id: string, name: string, back: boolean) =>
		plugin.addCommand({
			id,
			name,
			checkCallback: (checking) => {
				const doc = activeDocument;
				const owner = historyOwner(plugin, workspace.getActiveViewOfType(ItemView), doc);
				if (checking) return !!owner;
				const focused = doc.activeElement;
				if (focused?.closest(".cm-editor")) {
					const editor = workspace.activeEditor?.editor;
					if (back) editor?.undo();
					else editor?.redo();
				} else if (isTextField(focused)) doc.execCommand(back ? "undo" : "redo");
				else owner?.stepHistory(back);
				return true;
			},
		});
	add("undo", T("main.undo"), true);
	add("redo", T("main.redo"), false);
}
