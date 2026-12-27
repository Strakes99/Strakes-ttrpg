// 1.11, paso 6b.2: las opciones del editor de plantillas (la barra de arriba y el panel) en otra ventana.
import { dom } from "./jsdom-dom";
import { ButtonComponent, DropdownComponent } from "obsidian";
import { SplitWindowView } from "../src/ui/splitWindow";
import { TemplateEditorView } from "../src/statblock/TemplateEditorView";
import { newTemplate } from "../src/statblock/template";
import { DEFAULT_SETTINGS } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const on = () => ({});
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, x: AnyObj) { Object.assign(this.style, x); };
P.scrollIntoView = () => {};
// El botón y el desplegable de Obsidian: lo que usa la barra. Se crean en el elemento que reciben, que el de pega no guarda.
Object.assign(ButtonComponent.prototype, { setButtonText() { return this; }, onClick() { return this; } });
Object.defineProperty(DropdownComponent.prototype, "selectEl", { get() { return (this.el ??= document.createElement("select")); } });
Object.assign(DropdownComponent.prototype, { addOption() { return this; }, setValue() { return this; }, onChange() { return this; } });
let opened: AnyObj | null = null;
const log: string[] = [];

function dress(view: AnyObj, leaf: AnyObj): AnyObj {
	const containerEl = document.createElement("div");
	document.body.append(containerEl);
	const contentEl = containerEl.createDiv();
	const actions: AnyObj = {};
	const addAction = (icon: string, title: string, run: () => void) => {
		const b = document.createElement("a");
		b.setAttribute("aria-label", title);
		b.onclick = run;
		return (actions[icon] = b);
	};
	const listen = (el: HTMLElement, type: string, run: (e: Event) => void) => el.addEventListener(type, run);
	return Object.assign(view, { leaf, app, containerEl, contentEl, actions, addAction, registerDomEvent: listen, registerEvent: () => {}, register: () => {} });
}
const app: AnyObj = {
	scope: {},
	metadataCache: { on, getFileCache: () => null },
	vault: { on, getAbstractFileByPath: () => null },
	workspace: {
		on,
		requestSaveLayout: () => {},
		setActiveLeaf: () => log.push("activa"),
		revealLeaf: async () => log.push("delante"),
		openPopoutLeaf: () => {
			const leaf: AnyObj = {
				setViewState: async () => {
					leaf.view = dress(new SplitWindowView(leaf as never, plugin as never), leaf);
					await leaf.view.onOpen();
				},
				detach: () => {
					leaf.closed = true;
					void leaf.view?.onClose();
				},
			};
			return (opened = leaf);
		},
	},
};
const settings = structuredClone(DEFAULT_SETTINGS);
const plugin: AnyObj = { app, settings, saveSettings: async () => {}, events: { on, trigger: () => {} }, encountersPanel: null };

async function main(): Promise<void> {
	const own = newTemplate(settings, "Mía", "statblock");
	settings.statblockTemplates.push(own);
	const view = dress(new TemplateEditorView({} as never, plugin as never), {});
	view.selected = own.id;
	view.renderOptions = () => {};
	await view.onOpen();
	const names = (el: HTMLElement) => Array.from(el.children).map((x) => x.classList[0]);
	const body = view.contentEl.querySelector(".strakes-tpl-body") as HTMLElement;
	const inside = [names(view.contentEl), names(body)];
	const button = view.actions["picture-in-picture-2"] as HTMLElement;
	t("Dentro, como siempre", [inside, button.getAttribute("aria-label")], [
		[
			["strakes-tpl-toolbar", "strakes-tpl-body"],
			["strakes-tpl-side", "strakes-split-handle", "strakes-tpl-preview"],
		],
		"Opciones en otra ventana",
	]);

	await view.split.toggle();
	const win = opened!.view;
	t("Fuera: la barra arriba y el panel debajo; aquí, la vista previa", [names(win.contentEl), names(view.contentEl), names(body), button.getAttribute("aria-label")], [
		["strakes-tpl-toolbar", "strakes-tpl-side"],
		["strakes-tpl-body"],
		["strakes-split-handle", "strakes-tpl-preview"],
		"Devolver las opciones",
	]);
	t("El botón de la nota de ejemplo se queda con la vista previa", [!!body.querySelector(".strakes-tpl-preview-head"), !!win.contentEl.querySelector(".strakes-tpl-preview-head")], [true, false]);

	const count = view.history.length;
	view.addBlock("title");
	await new Promise((r) => setTimeout(r, 0));
	const off = (icon: string) => win.actions[icon].classList.contains("is-disabled");
	t("Un bloque añadido se dibuja en la ventana, y su ↶ se enciende", [win.contentEl.querySelectorAll(".strakes-tpl-block.is-selected").length, view.history.length - count, off("undo-2"), off("redo-2")], [1, 1, false, true]);
	win.actions["undo-2"].onclick();
	await new Promise((r) => setTimeout(r, 0));
	t("Deshacer, desde la ventana", [view.historyIndex, off("undo-2"), off("redo-2")], [count - 1, true, false]);

	win.actions["redo-2"].onclick();
	await new Promise((r) => setTimeout(r, 0));
	view.selectBlock(null);
	const drawn = view.previewEl.createDiv();
	const chosen = view.template().blocks[0];
	view.elBlocks.set(drawn, chosen);
	log.length = 0;
	drawn.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
	t("Un clic en la vista previa trae la ventana y elige el bloque", [log, !!chosen, view.block === chosen], [["activa", "delante"], true, true]);

	// Ctrl+Z en la pestaña con algo a medio escribir en la ventana: solo eso, y Ctrl+Y lo devuelve.
	const at = view.historyIndex;
	view.ownTemplate().columns = 2;
	view.stepHistory(true);
	await new Promise((r) => setTimeout(r, 0));
	const undone = [view.historyIndex, view.ownTemplate().columns];
	view.stepHistory(false);
	await new Promise((r) => setTimeout(r, 0));
	t("Deshacer con algo a medio escribir quita solo eso", [undone, view.ownTemplate().columns], [[at, own.columns], 2]);

	// Lo escrito sin salir del campo (`live`) y la ventana cerrada con su X.
	view.ownTemplate().columns = 3;
	const before = view.historyIndex;
	opened!.detach();
	await new Promise((r) => setTimeout(r, 0));
	t("Al cerrar la ventana vuelve a su sitio, y lo escrito es un paso", [[names(view.contentEl), names(body)], view.historyIndex - before], [inside, 1]);

	await view.split.toggle();
	await view.onClose();
	t("Al cerrar la pestaña, la ventana también", opened!.closed, true);
}
void main();
