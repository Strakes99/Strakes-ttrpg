/**
 * Sustituto mínimo del módulo "obsidian" para ejecutar la lógica del plugin fuera de la
 * aplicación. `tests/run.mjs` lo inyecta en lugar del paquete real al empaquetar los tests.
 * Solo contiene lo que importan los módulos que se prueban: si un test nuevo importa algo
 * más de Obsidian, añádelo aquí.
 */

const g = globalThis as { __LOC?: string; __NOTICES?: string[] };

/** Idioma: "es" por defecto (los textos esperados de los tests están en español). */
export const moment = { locale: (): string => g.__LOC ?? "es" };

/** Los avisos se guardan en globalThis.__NOTICES para poder comprobarlos (ver helpers.ts). */
export class Notice {
	/** Texto del aviso; si es un fragmento (avisos con botones), su texto. */
	constructor(message: string | { textContent?: string | null }) {
		(g.__NOTICES ??= []).push(typeof message === "string" ? message : (message.textContent ?? ""));
	}
	hide(): void {}
}

export class Modal {
	constructor(public app: unknown) {}
}
export class FuzzySuggestModal {
	constructor(public app: unknown) {}
}
/** La última creada en `last` (paso 11c.3i3c: elegir en «Campo» desde un test). */
export class AbstractInputSuggest {
	static last: unknown = null;
	constructor() {
		AbstractInputSuggest.last = this;
	}
	close(): void {}
}
/** Con el contenedor en `containerEl` (paso 11c.3i3a: en qué grupo de opciones va cada fila). */
export class Setting {
	constructor(public containerEl?: HTMLElement) {}
}
export class ExtraButtonComponent {}
export class ButtonComponent {}
export class MenuItem {}
export class TFile {}
export class MarkdownView {}
export class TFolder {}
export class FileSystemAdapter {}
// Lo que importan las vistas (1.10, paso 13: una prueba del formulario del tracker las carga).
export class ItemView {}
export class Scope {}
export class WorkspaceLeaf {}
export class WorkspaceWindow {}
export class DropdownComponent {}
export const parseYaml = (): unknown => null;
export const stringifyYaml = (): string => "";
export const getFrontMatterInfo = (): unknown => ({ exists: false });
export class MarkdownRenderer {}
/** Con sus hijos en `children`, para comprobar qué se descarga al redibujar. */
export class Component {
	children: unknown[] = [];
	addChild<T>(c: T): T {
		this.children.push(c);
		return c;
	}
	removeChild<T>(c: T): T {
		this.children = this.children.filter((x) => x !== c);
		return c;
	}
}
export class MarkdownRenderChild extends Component {
	constructor(public containerEl: HTMLElement) {
		super();
	}
}

/** Un menú: guarda sus opciones (título y clic) y el último que se mostró, en `Menu.last`. */
export class Menu {
	static last: Menu | null = null;
	items: { title: string; click?: () => void; disabled?: boolean }[] = [];
	addItem(build: (item: MenuItemStub) => unknown): this {
		const item: { title: string; click?: () => void; disabled?: boolean } = { title: "" };
		const api: MenuItemStub = {
			setTitle: (t) => ((item.title = t), api),
			setIcon: () => api,
			setDisabled: (d) => ((item.disabled = d), api),
			onClick: (f) => ((item.click = f), api),
		};
		build(api);
		this.items.push(item);
		return this;
	}
	addSeparator(): this {
		return this;
	}
	showAtMouseEvent(): void {
		Menu.last = this;
	}
}
interface MenuItemStub {
	setTitle(t: string): MenuItemStub;
	setIcon(i: string): MenuItemStub;
	setDisabled(d: boolean): MenuItemStub;
	onClick(f: () => void): MenuItemStub;
}

export const normalizePath = (path: string): string => path;
export const setIcon = (): void => {};
export const getIconIds = (): string[] => [];
export const getLinkpath = (link: string): string => link.split("#")[0];
export const Keymap = { isModEvent: (): boolean => false, isModifier: (): boolean => false };
// Lo que usan las fichas flotantes y el selector de iconos (para probar `linkify`, 11c.9).
export const setTooltip = (): void => {};
export class ColorComponent {}
export const debounce = <A extends unknown[]>(fn: (...args: A) => unknown): ((...args: A) => void) & { cancel: () => void } => Object.assign((...args: A) => void fn(...args), { cancel: () => {} });
