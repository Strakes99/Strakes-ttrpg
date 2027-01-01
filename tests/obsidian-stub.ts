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
/** Como la de Obsidian 1.16.2 en lo que usan los formularios: cambiar de nota (1.11, paso 0). */
export class FileView {
	file: unknown = null;
	app: { vault: { getAbstractFileByPath(path: string): unknown } };
	constructor(public leaf: { app: FileView["app"] }) {
		this.app = leaf?.app;
	}
	getState(): Record<string, unknown> {
		return this.file ? { file: (this.file as { path: string }).path } : {};
	}
	async setState(state: { file?: string }, result: { history: boolean }): Promise<void> {
		if (state.file !== undefined && (await this.loadFile(this.app.vault.getAbstractFileByPath(state.file)))) result.history = true;
	}
	async loadFile(file: unknown): Promise<boolean> {
		if (this.file === file) return false;
		if (this.file) await this.onUnloadFile(this.file);
		this.file = file;
		if (file) await this.onLoadFile(file);
		return true;
	}
	async onLoadFile(_file: unknown): Promise<void> {}
	async onUnloadFile(_file: unknown): Promise<void> {}
	async onClose(): Promise<void> {
		await this.loadFile(null);
	}
	register(cb: () => void): void {
		(this as { cleanup?: () => void }).cleanup = cb;
	}
}
/** El editor de mapas (1.11, paso 5b: una prueba usa su historial). */
export class TextFileView {
	async onClose(): Promise<void> {
		const v = this as unknown as { file: unknown; onUnloadFile(f: unknown): Promise<void> };
		if (v.file) await v.onUnloadFile(v.file);
		v.file = null;
	}
	async onUnloadFile(_file: unknown): Promise<void> {}
}
export class TextComponent {}
/** Lo que importa `main.ts` (1.12: una prueba lee los ajustes). */
export class Plugin {}
export class Events {}
export class EditorSuggest {}
export const editorLivePreviewField = {};
export const resolveSubpath = (): null => null;
/** La pestaña de ajustes (1.11, paso 5c: una prueba lee sus definiciones). */
export class PluginSettingTab {
	constructor(public app: unknown, public plugin: unknown) {}
}
/** Las teclas que registra una vista (1.11, paso 6a: una prueba las pulsa). */
export class Scope {
	keys: { modifiers: string[]; key: string; run: (evt?: unknown) => unknown }[] = [];
	register(modifiers: string[], key: string, run: (evt?: unknown) => unknown): void {
		this.keys.push({ modifiers, key, run });
	}
}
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
	register(): void {}
	registerEvent(): void {}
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
			setWarning: () => api,
			setChecked: () => api,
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
	private hidden: () => void = () => {};
	onHide(run: () => void): void {
		this.hidden = run;
	}
	hide(): this {
		if (Menu.last === this) Menu.last = null;
		this.hidden();
		return this;
	}
}
interface MenuItemStub {
	setTitle(t: string): MenuItemStub;
	setIcon(i: string): MenuItemStub;
	setDisabled(d: boolean): MenuItemStub;
	setWarning(on: boolean): MenuItemStub;
	setChecked(on: boolean): MenuItemStub;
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

/** Los títulos, como los compara y los enlaza Obsidian 1.16.2 (1.11, paso 5c). */
export const stripHeading = (heading: string): string => heading.replace(/[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\\r\n]/g, " ").replace(/\s+/g, " ").trim();
export const stripHeadingForLink = (heading: string): string => heading.replace(/([:#|^\\\r\n]|%%|\[\[|]])/g, " ").replace(/\s+/g, " ").trim();

export const Platform = { isMacOS: false, isLinux: false, isDesktopApp: true };
