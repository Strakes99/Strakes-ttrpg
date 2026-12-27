// 1.11, paso 6b: el formulario en otra ventana, con su vista previa en la pestaña.
import { readFileSync } from "node:fs";
import { migrated } from "./jsdom-dom";
import { SplitWindow, SplitWindowView, VIEW_TYPE_SPLIT_WINDOW } from "../src/ui/splitWindow";
import { DEFAULT_SETTINGS } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const log: string[] = [];
const taken = () => log.splice(0);
let opened: AnyObj | null = null;

/** Lo que Obsidian pone en una vista: su contenedor, su contenido y los botones de su cabecera. */
function dress(view: AnyObj, leaf: AnyObj): AnyObj {
	const containerEl = document.createElement("div");
	containerEl.createDiv("view-header-title");
	const contentEl = containerEl.createDiv();
	const actions: AnyObj = {};
	const addAction = (icon: string, title: string, run: () => void) => {
		const b = document.createElement("a");
		b.setAttribute("aria-label", title);
		b.onclick = run;
		return (actions[icon] = b);
	};
	return Object.assign(view, { leaf, app, containerEl, contentEl, actions, addAction, register: () => {} });
}
const app: AnyObj = {
	scope: {},
	workspace: {
		openPopoutLeaf: (o: AnyObj) => {
			const leaf: AnyObj = {
				size: o.size,
				setViewState: async (s: AnyObj) => {
					await Promise.resolve();
					leaf.type = s.type;
					leaf.view = dress(new SplitWindowView(leaf as never, plugin as never), leaf);
					await leaf.view.onOpen();
				},
				detach: () => {
					log.push("cierra");
					leaf.closed = true;
					void leaf.view?.onClose();
				},
			};
			return (opened = leaf);
		},
		setActiveLeaf: () => log.push("activa"),
		revealLeaf: async () => log.push("delante"),
	},
};
const plugin: AnyObj = { app, settings: structuredClone(DEFAULT_SETTINGS), saveSettings: async () => {}, encountersPanel: null };

function tab() {
	const owner = dress({ getIcon: () => "x", stepHistory: (b: boolean) => log.push(b ? "↶" : "↷") }, {});
	const form = owner.contentEl.createDiv("form");
	const preview = owner.contentEl.createDiv("preview");
	const split = new SplitWindow(owner as never, plugin as never, { parts: [{ el: form, row: owner.contentEl }], title: () => "Formulario: Goblin", out: "sbForm.formOut", back: "sbForm.formBack", moved: () => log.push("dibuja") });
	split.addButton();
	return { owner, form, preview, split, button: owner.actions["picture-in-picture-2"] as HTMLElement };
}
const label = (el: HTMLElement) => el.getAttribute("aria-label");

async function main(): Promise<void> {
	const a = tab();
	t("Dentro: el botón dice lo que hará", [label(a.button), a.split.isOut], ["Formulario en otra ventana", false]);
	a.split.syncHistory(1, 2);
	await a.split.toggle();
	const win = opened!;
	t("Fuera: el formulario pasa a la ventana y la vista previa se queda", [win.type, a.form.parentElement === win.view.contentEl, a.preview.parentElement === a.owner.contentEl, a.split.isOut], [VIEW_TYPE_SPLIT_WINDOW, true, true, true]);
	t("Se vuelve a dibujar una vez, y el botón, a devolverlo", [taken(), label(a.button), a.button.classList.contains("is-active"), a.owner.containerEl.classList.contains("is-split-out")], [["dibuja"], "Devolver el formulario", true, true]);
	t("La primera vez, con su tamaño, y el título del formulario", [win.size, win.view.containerEl.querySelector(".view-header-title").textContent], [{ width: 800, height: 900 }, "Formulario: Goblin"]);
	const off = (icon: string) => win.view.actions[icon].classList.contains("is-disabled");
	t("Deshacer y rehacer, en la ventana, como estaban", [off("undo-2"), off("redo-2")], [false, true]);
	win.view.actions["undo-2"].onclick();
	win.view.scope.keys.find((k: AnyObj) => k.key === "y").run();
	t("Con su botón y con su tecla, los pasos del formulario", taken(), ["↶", "↷"]);
	a.split.toFront();
	t("Al ir a un campo, la ventana pasa delante", taken(), ["activa", "delante"]);

	Object.defineProperty(window, "outerWidth", { value: 700, configurable: true });
	Object.defineProperty(window, "outerHeight", { value: 650, configurable: true });
	Object.defineProperty(window, "screen", { value: { availWidth: 1920, availHeight: 1040 }, configurable: true });
	win.view.onResize();
	t("Acoplada en la ventana principal, su tamaño no se guarda", plugin.settings.formWindow, null);
	// La suya: las mismas medidas, pero otra ventana.
	Object.defineProperty(win.view.containerEl, "win", { value: Object.create(window, { outerWidth: { get: () => window.outerWidth }, outerHeight: { get: () => window.outerHeight }, screen: { get: () => window.screen } }) });
	win.view.onResize();
	t("Recuerda el tamaño", plugin.settings.formWindow, { width: 700, height: 650 });
	Object.defineProperty(window, "outerWidth", { value: 1920, configurable: true });
	Object.defineProperty(window, "outerHeight", { value: 1040, configurable: true });
	win.view.onResize();
	t("Maximizada, no", plugin.settings.formWindow, { width: 700, height: 650 });

	taken();
	migrated.get(win.view.containerEl)?.(window);
	t("Al pasar a otra ventana, se vuelve a dibujar", taken(), ["dibuja"]);

	win.view.scope.keys.find((k: AnyObj) => k.key === "Escape").run();
	t("Al cerrar la ventana vuelve a su sitio, delante de la vista previa", [Array.from(a.owner.contentEl.children).map((x: any) => x.className), taken(), a.split.isOut, label(a.button), a.owner.containerEl.classList.contains("is-split-out")], [
		["form", "preview"],
		["cierra", "dibuja"],
		false,
		"Formulario en otra ventana",
		false,
	]);

	await Promise.all([a.split.toggle(), a.split.toggle()]);
	t("Dos clics seguidos abren una sola, con el último tamaño", [taken(), opened!.size], [["dibuja"], { width: 700, height: 650 }]);
	a.split.dispose();
	t("Al cerrar la pestaña se cierra, sin volver a dibujar", [taken(), opened!.closed], [["cierra"], true]);

	const b = tab();
	const going = b.split.toggle();
	b.split.dispose();
	await going;
	t("Cerrada la pestaña mientras se abría, no queda la ventana", [opened!.closed, taken().includes("dibuja")], [true, false]);

	const lost: AnyObj = { detach: () => log.push("cierra") };
	await dress(new SplitWindowView(lost as never, plugin as never), lost).onOpen();
	await new Promise((r) => setTimeout(r, 5));
	t("La que Obsidian recupera al arrancar se cierra sola", taken(), ["cierra"]);

	const form = readFileSync("src/statblock/NoteFormView.ts", "utf8");
	t("El formulario: ir a un campo trae su ventana, y al cerrar la pestaña se cierra", [form.includes("this.split?.toFront();"), form.includes("this.split?.dispose();")], [true, true]);
}
void main();
