import { AbstractInputSuggest, App, ButtonComponent, FuzzySuggestModal, Modal, setIcon, Setting, setTooltip, TFile } from "obsidian";
import { labelAbove } from "./controls";
import { T } from "../i18n";
import { IMAGE_EXTENSIONS } from "../types";
import type { IconConflict, IconConflictChoice } from "../map/icons";

/**
 * Al importar un SVG con el nombre de otro ya existente: reemplazarlo, guardarlo con otro
 * nombre (propone el primero libre) u omitirlo. Cerrar el diálogo equivale a omitir.
 */
export function askIconConflict(app: App, conflict: IconConflict): Promise<IconConflictChoice> {
	return new Promise((resolve) => new IconConflictModal(app, conflict, resolve).open());
}

class IconConflictModal extends Modal {
	private choice: IconConflictChoice = { action: "skip" };

	constructor(
		app: App,
		private conflict: IconConflict,
		private resolve: (c: IconConflictChoice) => void,
	) {
		super(app);
	}

	onOpen(): void {
		const c = this.conflict;
		const el = this.contentEl;
		this.titleEl.setText(T("modals.anIconAlreadyExists", { name: c.name }));
		el.createEl("p", {
			cls: "setting-item-description",
			text: c.folder
				? T("modals.inTheFolderYouCan", { folder: c.folder })
				: T("modals.inTheMainIconsFolder"),
		});
		let newName = c.suggested;
		const error = el.createDiv({ cls: "strakes-warning" });
		error.hide();
		new Setting(el).setName(T("modals.newName")).addText((t) => {
			t.setValue(newName).onChange((v) => {
				newName = v;
				error.hide();
			});
			t.inputEl.addClass("strakes-wide-input");
		});
		let applyToRest = false;
		if (c.remaining > 0)
			new Setting(el)
				.setName(T("modals.doTheSameForThe"))
				.setDesc(T("modals.forTheFollowingIconsWith"))
				.addToggle((t) => t.setValue(false).onChange((v) => (applyToRest = v)));
		const saveRenamed = async () => {
			const name = newName.trim();
			if (!name) {
				error.setText(T("modals.enterAName"));
				error.show();
				return;
			}
			if (await c.exists(name)) {
				error.setText(T("modals.alsoExistsChooseAnotherName", { name }));
				error.show();
				return;
			}
			this.done({ action: "rename", name, applyToRest });
		};
		dialogFooter(this, {
			main: { text: T("modals.saveWithTheNewName"), onClick: () => void saveRenamed() },
			more: [{ text: T("modals.replace"), destructive: true, onClick: () => this.done({ action: "replace", applyToRest }) }],
			cancel: { text: T("modals.skip"), onClick: () => this.done({ action: "skip", applyToRest }) },
		});
	}

	private done(choice: IconConflictChoice): void {
		this.choice = choice;
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		this.resolve(this.choice);
	}
}

/** Pide un texto al usuario. Resuelve null si se cancela. */
/** Opciones de `promptText`. `extra`: otro botón, a la izquierda, que cierra el diálogo (sin valor) y hace lo suyo. */
export interface PromptOptions {
	placeholder?: string;
	value?: string;
	description?: string;
	/** El nombre del campo, encima de él (P17). */
	label?: string;
	extra?: { text: string; onClick: () => void };
	/** Una casilla a la izquierda de los botones (1.10: «Personaje jugador» al crear un statblock). */
	check?: { text: string; value: boolean; onChange: (v: boolean) => void };
}

export function promptText(app: App, title: string, opts: PromptOptions = {}): Promise<string | null> {
	return new Promise((resolve) => {
		const modal = new PromptModal(app, title, opts, resolve);
		modal.open();
	});
}

class PromptModal extends Modal {
	private value: string;
	private done = false;

	constructor(
		app: App,
		private title: string,
		private opts: PromptOptions,
		private resolve: (v: string | null) => void,
	) {
		super(app);
		this.value = opts.value ?? "";
	}

	onOpen(): void {
		this.titleEl.setText(this.title);
		if (this.opts.description) this.contentEl.createEl("p", { text: this.opts.description, cls: "setting-item-description" });
		const host = this.opts.label ? labelAbove(this.contentEl, this.opts.label, "strakes-prompt-field") : this.contentEl;
		const input = host.createEl("input", {
			type: "text",
			cls: "strakes-prompt-input",
			attr: { placeholder: this.opts.placeholder ?? "" },
		});
		input.value = this.value;
		input.addEventListener("input", () => (this.value = input.value));
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				this.submit();
			}
		});
		const extra = this.opts.extra;
		const buttons = new Setting(this.contentEl);
		const check = this.opts.check;
		if (check) {
			const label = buttons.infoEl.createEl("label", { cls: "strakes-prompt-check" });
			const cb = label.createEl("input", { type: "checkbox" });
			cb.checked = check.value;
			label.appendText(check.text);
			cb.addEventListener("change", () => check.onChange(cb.checked));
		}
		// Otro camino (1.8: «Importar…» en «Crear statblock» y «Crear conjuro»): cierra este diálogo y abre el suyo. Solo, a
		// la izquierda del todo (P8; F15, 11c.3j2: iba junto a Aceptar).
		if (extra)
			new ButtonComponent(buttons.infoEl).setButtonText(extra.text).onClick(() => {
				this.close();
				extra.onClick();
			});
		buttons
			.addButton((b) => b.setButtonText(T("modals.ok")).setCta().onClick(() => this.submit()))
			.addButton((b) => b.setButtonText(T("modals.cancel")).onClick(() => this.close()));
		window.setTimeout(() => {
			input.focus();
			input.select();
		}, 10);
	}

	private submit(): void {
		this.done = true;
		this.resolve(this.value);
		this.close();
	}

	onClose(): void {
		if (!this.done) this.resolve(null);
		this.contentEl.empty();
	}
}

/** Pide confirmación (sí/no). */
export function confirmDialog(app: App, title: string, message: string, okText = T("modals.delete")): Promise<boolean> {
	return new Promise((resolve) => {
		const m = new Modal(app);
		let ok = false;
		m.titleEl.setText(title);
		m.contentEl.createEl("p", { text: message });
		new Setting(m.contentEl)
			.addButton((b) =>
				b
					.setButtonText(okText)
					// Destructiva (eliminar, vaciar…): en rojo. Con setCta() Obsidian la pinta con el
					// color de acento en lugar de rojo, así que no se combina.
					.setDestructive()
					.onClick(() => {
						ok = true;
						m.close();
					}),
			)
			.addButton((b) => b.setButtonText(T("modals.cancel")).onClick(() => m.close()));
		m.onClose = () => resolve(ok);
		m.open();
	});
}

/** Confirma «Restablecer» una condición, arma, armadura, maestría o propiedad integrada con cambios (Z14). */
export function confirmReset(app: App, name: string): Promise<boolean> {
	return confirmDialog(app, T("conditionUi.reset"), T("conditionUi.resetConfirm", { name }), T("conditionUi.reset"));
}

/** Una opción de `choiceDialog`. */
export interface DialogChoice<V> {
	text: string;
	value: V;
	/** El botón principal (color de acento). */
	cta?: boolean;
}

/** Pregunta con varias opciones y «Cancelar» (null si se cancela o se cierra). `list`, debajo del mensaje, en las columnas que hagan falta. */
export function choiceDialog<V>(app: App, title: string, message: string, choices: DialogChoice<V>[], list: { icon: string; text: string }[] = []): Promise<V | null> {
	return new Promise((resolve) => {
		const m = new Modal(app);
		let result: V | null = null;
		m.titleEl.setText(title);
		m.contentEl.createEl("p", { text: message });
		if (list.length) {
			m.modalEl.addClass("strakes-list-modal");
			const ul = m.contentEl.createEl("ul", { cls: "strakes-dialog-list" });
			for (const { icon, text } of list) {
				const li = ul.createEl("li");
				setIcon(li.createSpan(), icon);
				li.createSpan({ cls: "strakes-dialog-list-name", text });
				setTooltip(li, text);
			}
		}
		const row = new Setting(m.contentEl);
		for (const c of choices)
			row.addButton((b) => {
				b.setButtonText(c.text).onClick(() => {
					result = c.value;
					m.close();
				});
				if (c.cta) b.setCta();
			});
		row.addButton((b) => b.setButtonText(T("modals.cancel")).onClick(() => m.close()));
		m.onClose = () => resolve(result);
		m.open();
	});
}

export function isImageFile(f: TFile): boolean {
	return IMAGE_EXTENSIONS.includes(f.extension.toLowerCase());
}

/** Selector difuso de imágenes de la bóveda. */
export class ImagePickerModal extends FuzzySuggestModal<TFile> {
	/**
	 * @param initialQuery Búsqueda con la que se abre (p. ej. el nombre del personaje en los
	 * retratos). Queda seleccionada: escribir la sustituye.
	 */
	constructor(
		app: App,
		private onPick: (f: TFile) => void,
		placeholder = T("modals.chooseAnImage"),
		private initialQuery = "",
	) {
		super(app);
		this.setPlaceholder(placeholder);
	}
	onOpen(): void {
		void super.onOpen();
		const q = this.initialQuery.trim();
		if (!q) return;
		this.inputEl.value = q;
		// Las sugerencias se recalculan con el evento «input», como al escribir.
		this.inputEl.dispatchEvent(new Event("input"));
		this.inputEl.select();
	}
	getItems(): TFile[] {
		return this.app.vault.getFiles().filter(isImageFile);
	}
	getItemText(f: TFile): string {
		return f.path;
	}
	onChooseItem(f: TFile): void {
		this.onPick(f);
	}
}

/** Autocompletado de archivos para un <input>. */
export class FileInputSuggest extends AbstractInputSuggest<TFile> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private filter: (f: TFile) => boolean,
		private onPick: (f: TFile) => void,
	) {
		super(app, input);
	}

	protected getSuggestions(query: string): TFile[] {
		const q = query.toLowerCase();
		return this.app.vault
			.getFiles()
			.filter((f) => this.filter(f) && f.path.toLowerCase().includes(q))
			.slice(0, 60);
	}

	renderSuggestion(f: TFile, el: HTMLElement): void {
		el.createDiv({ text: f.basename });
		el.createDiv({ text: f.path, cls: "strakes-suggest-path" });
	}

	selectSuggestion(f: TFile): void {
		this.input.value = f.path;
		this.input.dispatchEvent(new Event("input"));
		this.onPick(f);
		this.close();
	}
}

/** Carga una imagen para conocer su tamaño natural. */
export function loadImageSize(src: string): Promise<{ width: number; height: number }> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
		img.onerror = () => reject(new Error("Could not load the image"));
		img.src = src;
	});
}

/**
 * Fila de botones de un diálogo en un pie fuera del contenido: siempre visible aunque el contenido
 * obligue a desplazarse (accesibilidad; pedido del desarrollador). El contenido se desplaza en su
 * propio hueco (ver .strakes-has-footer en styles.css). Se vacía y se reutiliza en cada render() del
 * diálogo. Para los diálogos de editar algo, mejor `dialogFooter`, que pone el orden y el Intro.
 */
export function modalFooter(modal: Modal): Setting {
	modal.modalEl.addClass("strakes-has-footer");
	let footer = modal.modalEl.querySelector<HTMLElement>(":scope > .strakes-modal-footer");
	if (footer) footer.empty();
	else footer = modal.modalEl.createDiv("strakes-modal-footer");
	return new Setting(footer);
}

/** Un botón de `dialogFooter`. */
export interface FooterAction {
	text: string;
	onClick: () => void;
	tip?: string;
	/** En rojo: elimina, quita o reemplaza algo. */
	destructive?: boolean;
}

export interface FooterOptions {
	/** La acción principal, destacada; es también lo que hace Intro. */
	main: FooterAction;
	/** Otras salidas del diálogo, entre la principal y Cancelar. */
	more?: FooterAction[];
	/** Acciones aparte (Eliminar, Ocultar, Restablecer…), a la izquierda del todo. */
	aside?: FooterAction[];
	/** El último botón: por defecto, «Cancelar», que cierra. */
	cancel?: FooterAction;
}

/** Lo que hace Intro en cada diálogo: el pie se puede rehacer, pero la tecla se registra una sola vez. */
const enterActions = new WeakMap<Modal, () => void>();

/**
 * Donde Intro no acepta: lo que tiene su propio Intro (botones, enlaces, colores, un campo con la clase `strakes-own-enter`)
 * y los cuadros de varias líneas.
 */
const OWN_ENTER = "button, a, summary, textarea, [role='button'], [contenteditable='true'], .clickable-icon, input[type='color'], .strakes-own-enter";

/**
 * Pie común de los diálogos (1.12, paso 1a), con el orden de Obsidian (P8): las acciones aparte a la izquierda; a la
 * derecha, la principal, las demás salidas y Cancelar. Intro hace la acción principal (P19), salvo en `OWN_ENTER` y en
 * los buscadores.
 */
export function dialogFooter(modal: Modal, opts: FooterOptions): void {
	const row = modalFooter(modal);
	const setUp = (b: ButtonComponent, a: FooterAction) => {
		b.setButtonText(a.text).onClick(a.onClick);
		if (a.tip) b.setTooltip(a.tip);
		if (a.destructive) b.setDestructive();
	};
	if (opts.aside?.length) {
		const box = row.infoEl.createDiv("strakes-footer-aside");
		for (const a of opts.aside) setUp(new ButtonComponent(box), a);
	}
	row.addButton((b) => {
		setUp(b, opts.main);
		b.setCta();
	});
	for (const a of opts.more ?? []) row.addButton((b) => setUp(b, a));
	row.addButton((b) => setUp(b, opts.cancel ?? { text: T("modals.cancel"), onClick: () => modal.close() }));

	const registered = enterActions.has(modal);
	enterActions.set(modal, opts.main.onClick);
	if (registered) return;
	modal.scope.register([], "Enter", (e) => {
		if (e.isComposing) return;
		const at = e.target as Node | null;
		if (at?.instanceOf(HTMLElement)) {
			if (at.closest(OWN_ENTER)) return;
			// En un buscador (el de los iconos), Intro no guarda: se busca, no se acepta.
			if (at.matches("input[type='search']")) return false;
		}
		// Con la tecla mantenida (Intro también termina una ruta y abre su diálogo) no se acepta sin querer.
		if (!e.repeat) enterActions.get(modal)?.();
		return false;
	});
}
