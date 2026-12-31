import { AbstractInputSuggest, App, Menu, setIcon } from "obsidian";
import { notify } from "../ui/notify";
import { currentLanguage, T, TC, TranslationKey } from "../i18n";
import { DAMAGE_TYPES } from "./data";
import { isObj } from "./readers";
import { wrapLinkTag } from "../links/linkTags";
import { addLinkAsItems, LINK_ICONS, LINK_NAME_ICON, MENU_LINK_KINDS, MenuLinkKind } from "../links/linkMenu";
import { attachLinkSuggest, TextareaSuggestSource } from "../links/textareaSuggest";
import { attachWrap, typeText } from "../links/wrapSelection";
import { TextMark, toggleHighlight } from "./highlight";
import { TagGroup, TagList, tagDrag, tagDrop } from "./tagDrag";
import { IndexMove, removeMove, swapMove } from "./uses";
import { resizeObserverFor } from "../ui/dom";
import { addFoldIcon } from "../ui/fold";
import { keepScroll } from "../ui/keepScroll";
import { showMenu } from "../ui/menu";

/**
 * Las piezas de los formularios de notas (1.8, paso 5): las del formulario de statblocks (1.4; rehecho en el paso 7 de la
 * 1.6), sacadas de `form.ts` para que el de conjuros (`spells/form.ts`) use las mismas (pedido del desarrollador:
 * reutilizar el formulario de statblocks, sin código duplicado). Cada campo está ligado a una propiedad del borrador (las
 * propiedades de la nota tal cual) y la cambia al escribir; `changed()` avisa a la vista y recalcula los placeholders.
 *
 * Visibilidad por campo (regla 6 de la maqueta del formulario): lo que la plantilla no dibuja deja su hueco, invisible, y
 * va a la sección plegada «No se muestran en esta plantilla», en la misma posición de su fila (`renderSections`).
 */

export type Obj = Record<string, unknown>;

/** Una columna de la tabla de daño o de la curación: su nombre (con `tip`, lo que dice al pasar el ratón), su ancho y su celda. */
export interface FormColumn {
	label: string;
	tip?: string;
	width: string;
	center?: boolean;
	/** No se desactiva con `onlyFirst`. */
	always?: boolean;
	build: (cell: HTMLElement, part: Obj) => void;
}

/** Lo propio de una tabla que no es de daño (la de la curación, 1.11): sus botones y lo que se desactiva. */
export interface AmountTableOptions {
	addPart: string;
	addOption: string;
	/** En las filas en las que se cumple (se mira al escribir en la primera columna), los campos de texto y las casillas de las demás se desactivan. */
	onlyFirst?: (part: Obj) => boolean;
}

/** Valores del contenido (tipos de daño, condiciones…), en el idioma del contenido. */
export const tk = (key: string, vars?: Record<string, string | number>) => TC(key as TranslationKey, vars);

export { isObj } from "./readers";

/** El objeto `obj[key]`, creándolo si no lo es (p. ej. `speed`). */
export function objAt(obj: Obj, key: string): Obj {
	if (!isObj(obj[key])) obj[key] = {};
	return obj[key] as Obj;
}

/**
 * La lista `obj[key]` (creándola si no lo es), solo con objetos. Un objeto suelto cuenta como lista de uno. Si ya
 * vale, la misma: una copia dejaría a los botones ya dibujados cambiando una lista que no es la del borrador.
 */
export function listAt(obj: Obj, key: string): Obj[] {
	const v = obj[key];
	if (Array.isArray(v) && (v as unknown[]).every(isObj)) return v as Obj[];
	const list = Array.isArray(v) ? (v as unknown[]).filter(isObj) : isObj(v) ? [v] : [];
	obj[key] = list;
	return list;
}

/** Lista de textos `obj[key]`; un texto suelto cuenta como lista de uno. */
export function stringsAt(obj: Obj, key: string): string[] {
	const v = obj[key];
	const list = Array.isArray(v) ? v.map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : "")).filter(Boolean) : typeof v === "string" && v ? [v] : [];
	obj[key] = list;
	return list;
}

/** El aviso a un campo de etiquetas para que añada ya lo escrito. */
const COMMIT_TAG = "strakes-commit-tag";
/**
 * Lo escrito sin Intro en los campos de etiquetas pasa a ser etiqueta: antes de volver a dibujar o de cerrar el formulario, sin
 * esperar los 200 ms de al salir del campo (revisión de la 1.11, R3: se perdía, o se guardaba sin verse).
 */
export function commitTags(form: HTMLElement | undefined): void {
	for (const field of Array.from(form?.querySelectorAll<HTMLInputElement>(".strakes-sb-tag-input") ?? [])) if (field.value.trim()) field.dispatchEvent(new Event(COMMIT_TAG));
}

export const display = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** Un número entero, o `undefined` si el texto no lo es. */
export function parseIntOrUndefined(text: string): number | undefined {
	const t = text.trim().replace(/^−/, "-");
	return /^[+-]?\d+$/.test(t) ? Number(t) : undefined;
}

/** Número si el texto lo es («+9» → 9, «12» → 12); si no, el texto. */
export function numOrText(text: string): number | string {
	const t = text.trim().replace(/^−/, "-");
	return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : text.trim();
}

/** Una opción de las sugerencias: lo que se guarda, lo que se ve y, si lo tiene, un detalle a la derecha (el nivel de un conjuro). */
export interface SuggestOption {
	value: string;
	label: string;
	detail?: string;
	/** Un conjuro «Sin crear» (1.9, paso 5): se ve como un enlace roto de conjuro. */
	broken?: boolean;
	/**
	 * Su grupo (1.10, paso 11c.3i3c: los campos de «Campo», por secciones del formulario): su nombre sale encima del primero
	 * de cada grupo, y buscarlo trae todos los del grupo.
	 */
	group?: string;
	/** Un icono Lucide delante (`check`: ya está en la plantilla); `""`, su hueco vacío, para que los nombres se alineen. */
	icon?: string;
	/** Una etiqueta pequeña detrás del nombre («PJ»), con su texto al pasar el ratón. */
	tag?: { text: string; tooltip: string };
}

/**
 * El nombre de un grupo de sugerencias (1.10, paso 11c.3i3c), encima de su primera opción: fuera de ella, para que no se
 * elija ni se resalte con las flechas (solo las `.suggestion-item` lo hacen). Si aún no está en la lista, dentro.
 */
function groupLabel(item: HTMLElement, text: string, compact: boolean): void {
	const label = createDiv({ cls: compact ? "strakes-suggest-group strakes-suggest-compact" : "strakes-suggest-group", text });
	if (item.parentElement) item.before(label);
	else item.prepend(label);
}

/** Sugerencias para un campo de texto: una lista de opciones con su etiqueta. */
export class OptionSuggest extends AbstractInputSuggest<SuggestOption> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private options: () => SuggestOption[],
		private onPick: (value: string, label: string) => void,
		/** Tras elegir, la lista sigue abierta con las que quedan (regla 2 de la maqueta de formularios V2: las listas). */
		private keepOpen = false,
	) {
		super(app, input);
	}

	/** Filas bajas, como las de un desplegable (11c.3i3c, pedido al probarlo: «Campo» del editor de plantillas). */
	compact = false;

	/** Lo que se busca de lo escrito (paso 11c.7d: tras «[[», el nombre de la nota). Sin él, todo. */
	queryOf?: (query: string) => string;

	/** Las que se ven, en orden: para saber cuál abre su grupo. */
	private shown: SuggestOption[] = [];

	getSuggestions(query: string): SuggestOption[] {
		const q = (this.queryOf ? this.queryOf(query) : query).trim().toLowerCase();
		this.shown = this.options().filter((o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q) || !!o.group?.toLowerCase().includes(q) || o.tag?.text.toLowerCase() === q);
		return this.shown;
	}

	renderSuggestion(o: SuggestOption, el: HTMLElement): void {
		if (o.group) {
			const i = this.shown.indexOf(o);
			if (i <= 0 || this.shown[i - 1].group !== o.group) groupLabel(el, o.group, this.compact);
		}
		if (this.compact) el.addClass("strakes-suggest-compact");
		if (!o.detail && o.icon === undefined && !o.tag) {
			el.setText(o.label);
			return;
		}
		el.addClass("strakes-suggest-with-detail");
		const name = el.createSpan("strakes-suggest-name");
		if (o.icon !== undefined) {
			const icon = name.createSpan("strakes-suggest-icon");
			if (o.icon) setIcon(icon, o.icon);
		}
		name.createSpan({ cls: o.broken ? "strakes-link is-spell is-unresolved" : undefined, text: o.label });
		if (o.tag) name.createSpan({ cls: "strakes-tpl-pc", text: o.tag.text, attr: { "aria-label": o.tag.tooltip } });
		if (o.detail) el.createSpan({ cls: "strakes-suggest-detail", text: o.detail });
	}

	selectSuggestion(o: SuggestOption): void {
		this.input.value = o.label;
		this.onPick(o.value, o.label);
		this.close();
		// Si `onPick` dejó algo escrito (una nota elegida tras «[[», paso 11c.7d), no se vuelve a abrir.
		if (!this.keepOpen || this.input.value) return;
		// Vuelve a abrirse con lo que queda, en el campo (que `onPick` dejó vacío).
		window.setTimeout(() => {
			this.input.focus();
			this.input.dispatchEvent(new Event("input"));
		}, 0);
	}
}

/**
 * Botón de enlaces de un cuadro de texto (§10.2): con texto seleccionado, Condición, Criatura, Conjuro, Arma o Armadura
 * lo envuelve en su marca (`{@condition texto}`…; sin selección, un aviso). **Nombre de la criatura** (2026-11-26, solo
 * con `withName`: los statblocks) pone `{@name}` en el cursor o en lugar de lo seleccionado (ver `nameTags.ts`), y
 * `{@Name}` si va al principio de una frase o lo seleccionado empieza en mayúscula. El menú se abre bajo el botón con el
 * teclado (`showMenu`, G4 del 11d).
 */
function linkButton(tools: HTMLElement, el: HTMLTextAreaElement, withName: boolean): void {
	const b = tools.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("sbForm.link") } });
	setIcon(b, "link");
	b.addEventListener("click", (evt) => {
		evt.preventDefault();
		const s = textSelection(el);
		const menu = new Menu();
		// En el orden de «Enlazar como» (I4, paso 11c.8c).
		const add = (label: string, kind: MenuLinkKind) =>
			menu.addItem((i) =>
				i.setTitle(label).setIcon(LINK_ICONS[kind]).onClick(() => {
					if (!s.selected.trim()) {
						notify(T("sbForm.selectToLink"));
						return;
					}
					s.insert(wrapLinkTag(s.selected, kind));
				}),
			);
		for (const [kind, label] of MENU_LINK_KINDS) add(T(label), kind);
		if (withName) {
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(T("sbForm.linkName")).setIcon(LINK_NAME_ICON).onClick(() => s.insert(nameTagFor(s))));
		}
		showMenu(menu, evt);
	});
}

/**
 * Los botones de resaltar y enlazar de un campo de texto (Q1 del 11d, paso 11c.8d; regla P11): los cuadros de texto y los
 * campos que crecen que suelen llevar un texto largo («Texto antes», «Y además», «Texto si tiene éxito», el texto de una
 * opción). Un solo código para todos. Van arriba, a la derecha de `head` (el nombre del campo o la cabecera de su
 * columna), y solo se ven mientras se escribe en el campo o se usan sus botones: puestos encima de la fila, sin ocupar
 * sitio, así que salir o entrar no mueve nada. Con `float` (el texto de una opción; A2 de la revisión final del 11c), en una
 * barrita flotante pegada al borde de arriba del campo, detrás de él (Tab desde el campo llega a ellos). Con el ratón, el foco se queda en el campo (si no, se esconderían antes
 * del clic); con el teclado, Mayús+Tab desde el campo llega a ellos.
 */
function textTools(el: HTMLTextAreaElement, head: HTMLElement, withName: boolean, float = false): void {
	head.addClass("strakes-f-text-head");
	const tools = head.createDiv(float ? "strakes-sb-textarea-tools is-float" : "strakes-sb-textarea-tools");
	highlightButton(tools, el);
	highlightButton(tools, el, "--");
	linkButton(tools, el, withName);
	const inside = (n: EventTarget | null) => n === el || tools.contains(n as Node | null);
	const show = () => tools.addClass("is-shown");
	const hide = (e: FocusEvent) => {
		if (!inside(e.relatedTarget)) tools.removeClass("is-shown");
	};
	for (const x of [el, tools] as HTMLElement[]) {
		x.addEventListener("focusin", show);
		x.addEventListener("focusout", hide);
	}
	tools.addEventListener("mousedown", (e) => e.preventDefault());
}

/**
 * La × de una etiqueta (las de `tags` y las condiciones de la Recuperación): un botón con el icono `x`, «Quitar», al que
 * se llega con el teclado (G3 del 11d, paso 11c.8d; P6, F20; antes, un `span`).
 */
export function tagRemove(chip: HTMLElement, run: () => void): HTMLButtonElement {
	const b = chip.createEl("button", { cls: "clickable-icon strakes-sb-tag-remove", attr: { "aria-label": T("sbForm.remove") } });
	setIcon(b, "x");
	b.addEventListener("click", (e) => {
		e.preventDefault();
		run();
	});
	return b;
}

/** Desactiva una casilla, con su texto atenuado (`.strakes-sb-check.is-disabled`). */
export function setCheckDisabled(cb: HTMLInputElement, disabled: boolean): void {
	cb.disabled = disabled;
	cb.closest(".strakes-sb-check")?.toggleClass("is-disabled", disabled);
}

/** El nombre encima de un campo (`field`), si `control` es su sitio: donde van los botones de `textTools`. */
function fieldLabel(control: HTMLElement): HTMLElement | null {
	const label = control.hasClass("strakes-f-control") ? control.parentElement?.firstElementChild : null;
	return label?.instanceOf(HTMLElement) && label.hasClass("strakes-f-label") ? label : null;
}

/**
 * Clic derecho en un cuadro de texto con enlaces (2026-11-26): Resaltar (1.10, paso 11c.3h1, pedido al probarlo),
 * «Enlazar como» con su submenú (`linkMenu.ts`) y Nombre de la criatura. El menú propio sustituye al del sistema, que no
 * se puede ampliar. Sin Cortar, Copiar ni Pegar: usaban el portapapeles y la revisión de la tienda de la 1.4.3 lo señalaba
 * («Clipboard Access»); se quitaron a petición del desarrollador (siguen Ctrl+X, Ctrl+C y Ctrl+V). Desde el 11c.6 (punto 17
 * de la lista del 11d), también en los campos de una línea que crecen con enlaces (el texto de una opción). Se abre junto
 * al ratón.
 */
function textMenu(el: HTMLTextAreaElement, withName: boolean): void {
	el.addEventListener("contextmenu", (evt) => {
		evt.preventDefault();
		const s = textSelection(el);
		const menu = new Menu();
		menu.addItem((i) => i.setTitle(T("sbForm.highlightMenu")).setIcon("highlighter").setDisabled(!s.selected.trim()).onClick(() => highlightSelection(el)));
		menu.addItem((i) => i.setTitle(T("sbForm.dimMenu")).setIcon("sun-dim").setDisabled(!s.selected.trim()).onClick(() => highlightSelection(el, "--")));
		menu.addSeparator();
		addLinkAsItems(menu, s.selected.trim() !== "", (kind) => s.insert(wrapLinkTag(s.selected, kind)));
		if (withName) menu.addItem((i) => i.setTitle(T("sbForm.linkName")).setIcon(LINK_NAME_ICON).onClick(() => s.insert(nameTagFor(s))));
		menu.showAtMouseEvent(evt);
	});
}

/**
 * Botón de resaltar de un cuadro de texto (1.9.3): pone `==…==` a lo seleccionado o, si ya está resaltado, se lo quita
 * (`highlight.ts`). Con `--`, el de atenuar (1.10; maqueta de las opciones en la hoja, versión 3): `--…--`. Lo cambiado
 * queda seleccionado, para poder deshacerlo con otro clic.
 */
function highlightButton(tools: HTMLElement, el: HTMLTextAreaElement, mark: TextMark = "=="): void {
	const b = tools.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T(mark === "--" ? "sbForm.dim" : "sbForm.highlight") } });
	setIcon(b, mark === "--" ? "sun-dim" : "highlighter");
	b.addEventListener("click", (evt) => {
		evt.preventDefault();
		highlightSelection(el, mark);
	});
}

/** Resalta (o atenúa) lo seleccionado o le quita la marca (el botón y el clic derecho). */
function highlightSelection(el: HTMLTextAreaElement, mark: TextMark = "=="): void {
	const edit = toggleHighlight(el.value, el.selectionStart, el.selectionEnd, mark);
	if (!edit) {
		notify(T(mark === "--" ? "sbForm.selectToDim" : "sbForm.selectToHighlight"));
		return;
	}
	// Como si se escribiera, para que Ctrl+Z lo deshaga (1.11, paso 1c).
	typeText(el, edit.from, edit.to, edit.insert);
	el.setSelectionRange(edit.from, edit.from + edit.insert.length);
}

/** La selección de un cuadro de texto al abrir un menú, y cómo cambiarla luego por otro texto. */
function textSelection(el: HTMLTextAreaElement): { selected: string; before: string; insert: (text: string) => void } {
	const { selectionStart: start, selectionEnd: end, value } = el;
	return {
		selected: value.slice(start, end),
		before: value.slice(0, start),
		insert: (text) => typeText(el, start, end, text),
	};
}

/**
 * La marca del nombre para «Nombre de la criatura»: `{@Name}` al principio de una frase o si lo seleccionado
 * empieza en mayúscula; si no, `{@name}`. Los espacios de los bordes de la selección se quedan.
 */
function nameTagFor(s: { selected: string; before: string }): string {
	const has = s.selected.trim() !== "";
	const capital = has ? /^\s*\p{Lu}/u.test(s.selected) : sentenceStart(s.before);
	const tag = capital ? "{@Name}" : "{@name}";
	return has ? `${/^\s*/.exec(s.selected)?.[0] ?? ""}${tag}${/\s*$/.exec(s.selected)?.[0] ?? ""}` : tag;
}

/** ¿Empieza una frase lo que va detrás de este texto? (al principio, o tras «.», «!», «?» o un salto de línea). */
function sentenceStart(before: string): boolean {
	return /(^|[.!?\n])\s*$/.test(before);
}

/** Un hueco de la fila: su campo (o campos), de qué depende que se vea y, si lo tiene, el destino de los clics de la vista previa. */
export interface Slot<V extends string = string> {
	vis: V;
	build: (el: HTMLElement) => void;
	cls?: string;
	target?: string;
}

/** De los pies (o las millas) de la nota a lo que se escribe: 5 pies son 1,5 m o una casilla; una milla, 1,6 km. */
export const distanceFactor = (system: "feet" | "meters" | "squares", miles = false): number => (system === "meters" ? (miles ? 1.6 : 0.3) : system === "squares" && !miles ? 0.2 : 1);

/** Dónde se dibuja una sección: en su sitio o, con los campos que la plantilla no muestra, en «No se muestran». */
export interface Host<V extends string = string> {
	/** Una fila de huecos; los que no son de esta parte del formulario se dibujan invisibles. Sin ninguno que sí, no hay fila. */
	line(slots: Slot<V>[], cls?: string): void;
	/** Filas agrupadas y marcadas (la línea de tipo, la velocidad, los sentidos), para los clics de la vista previa. */
	group(target: string, fn: () => void, nofocus?: boolean): void;
	/** Filas bajo un título («Aumento», en los conjuros). Sin ninguna de esta parte del formulario, no sale. */
	titled(title: string, fn: () => void): void;
	/** Un trozo con forma propia (la tabla de características): `real(v)`, si lo de `v` es de esta parte del formulario. */
	area(vises: V[], build: (el: HTMLElement, real: (v: V) => boolean) => void): void;
}

/** Una sección del formulario: su título (clave de `TC`), su destino y si está vacía (sale plegada). */
export interface FormSection<V extends string = string> {
	key: string;
	target: string;
	empty?: boolean;
	build: (h: Host<V>) => void;
}

/** El ancho con el que se midió por última vez cada campo que crece (`growText`): solo se vuelve a medir si cambia. */
const fittedWidth = new WeakMap<HTMLTextAreaElement, number>();

/**
 * Los campos que crecen (`growText`) de `root`, a su alto, todos de una vez (11c.6, puntos 2, 14 y 19 de la lista del 11d).
 * Se llama al dibujar el formulario, antes de devolverle su desplazamiento: si se medían después (al observar su tamaño),
 * el formulario crecía tras haberse colocado y lo que se veía saltaba (con más de seis opciones, al añadir otra; al elegir
 * una dote en «Origen»; al añadir una recuperación). Primero todos a «auto» y luego cada uno a su alto, para que el
 * navegador calcule la página una sola vez. Los que no se ven (en una sección plegada) se miden al abrirla.
 */
export function fitGrowTexts(root: HTMLElement): void {
	const els = Array.from(root.querySelectorAll<HTMLTextAreaElement>("textarea.strakes-f-growtext"));
	for (const el of els) el.setCssStyles({ height: "" });
	const heights = els.map((el) => (el.scrollHeight > 0 ? el.scrollHeight + el.offsetHeight - el.clientHeight : 0));
	els.forEach((el, i) => {
		if (!heights[i]) return;
		el.setCssStyles({ height: `${heights[i]}px` });
		fittedWidth.set(el, el.clientWidth);
	});
}

/**
 * El alto de los cuadros de texto cambiado a mano (arrastrando su esquina), por objeto de la nota y clave (11c.6): el
 * formulario se vuelve a dibujar entero con cada cambio de estructura y lo perdía.
 */
const textareaHeights = new WeakMap<object, Map<string, string>>();

/** Hace invisible e inerte un campo que deja su hueco (y sin destino de los clics de la vista previa). */
export function placeholder(el: HTMLElement): void {
	el.addClass("is-placeholder");
	el.setAttr("inert", "");
	el.setAttr("aria-hidden", "true");
	el.removeAttribute("data-sb-target");
	for (const x of Array.from(el.querySelectorAll("[data-sb-target]"))) x.removeAttribute("data-sb-target");
}

/** Lo que un formulario da a sus piezas. `A`: lo que reciben los placeholders calculados (el statblock leído…). */
export interface KitContext<A extends unknown[]> {
	app: App;
	container: HTMLElement;
	/** Tras cualquier cambio de un valor. */
	changed(): void;
	/** Tras un cambio de estructura (añadir, quitar o mover algo): vuelve a dibujar el formulario. */
	rerender(): void;
	/** Secciones abiertas o cerradas a mano (por su `target`): ver `FormContext.openSections`. */
	openSections: Map<string, boolean>;
	/** Al mover o quitar algo de la lista `list` de la nota: que lo gastado siga a su elemento (los statblocks). */
	remapUsed?(list: string, move: IndexMove, spell?: string): void;
	/** Lo que reciben los placeholders calculados, leído del borrador tras cada cambio. */
	compute(): A;
	/** «Nombre de la criatura» en el botón de enlaces de los cuadros de texto (los statblocks). */
	linkName?: boolean;
	/** Sugerencias de las marcas de enlace en los cuadros de texto (1.9, paso 5): la nota y su borrador. */
	links?: TextareaSuggestSource;
}

export type FormKit<A extends unknown[]> = ReturnType<typeof createFormKit<A>>;

/** Las piezas de un formulario, ligadas a su contenedor (que se vacía) y a su vista. */
export function createFormKit<A extends unknown[]>(ctx: KitContext<A>) {
	const { app, container } = ctx;
	const refreshers: ((...args: A) => void)[] = [];
	const refresh = () => {
		const args = ctx.compute();
		for (const r of refreshers) r(...args);
	};
	const changed = () => {
		ctx.changed();
		refresh();
	};
	const rerender = () => ctx.rerender();
	container.empty();
	container.addClass("strakes-sb-form");

	/** Campos de texto de cada propiedad (para los que salen dos veces: en su sitio y su hueco). */
	const peers = new WeakMap<Obj, Map<string, HTMLInputElement[]>>();
	/** Marca un campo con el destino de los clics de la vista previa (`data-sb-target`). */
	const mark = <E extends HTMLElement>(el: E, target: string): E => {
		el.setAttr("data-sb-target", target);
		return el;
	};
	/**
	 * Una sección plegable. Por defecto sale abierta, salvo las vacías (`empty`; pedido del desarrollador, 2026-11-26, al
	 * crear y al editar) y «No se muestran». Lo que el usuario abra o cierre se recuerda (`ctx.openSections`) aunque el
	 * formulario se vuelva a dibujar.
	 */
	const section = (key: string, target: string, empty = false): HTMLElement => {
		const det = mark(container.createEl("details", { cls: "strakes-sb-section" }), `section:${target}`);
		const byDefault = !empty;
		det.open = ctx.openSections.get(target) ?? byDefault;
		// Solo se guarda lo distinto del valor por defecto (el evento también salta al abrirla aquí).
		det.addEventListener("toggle", () => (det.open === byDefault ? ctx.openSections.delete(target) : ctx.openSections.set(target, det.open)));
		addFoldIcon(det, det.createEl("summary", { text: tk(key) }));
		return det.createDiv("strakes-sb-section-body");
	};

	/**
	 * Campo de texto ligado a `obj[key]`. `kind`: `text` (texto), `int` (entero; otra cosa no se guarda y
	 * el campo se marca), `numOrText` (número si lo es, si no el texto). `computed` da el placeholder.
	 */
	const input = (
		parent: HTMLElement,
		obj: Obj,
		key: string,
		/** `links`: sugiere marcas de enlace al escribir `{@` (1.10, paso 8: las opciones de clase). */
		opts: { kind?: "text" | "int" | "numOrText"; placeholder?: string; computed?: (...args: A) => string; cls?: string; links?: boolean } = {},
	): HTMLInputElement => {
		const el = parent.createEl("input", { type: "text", cls: `strakes-sb-input ${opts.cls ?? ""}`.trim() });
		el.value = display(obj[key]);
		if (opts.placeholder) el.placeholder = opts.placeholder;
		// Si el mismo campo sale en dos sitios (en su sitio y, invisible, su hueco), lo escrito en uno pasa al otro.
		let byKey = peers.get(obj);
		if (!byKey) peers.set(obj, (byKey = new Map<string, HTMLInputElement[]>()));
		const same = byKey.get(key) ?? [];
		byKey.set(key, same);
		same.push(el);
		el.addEventListener("input", () => {
			for (const other of same) if (other !== el) other.value = el.value;
			const text = el.value;
			const kind = opts.kind ?? "text";
			el.removeClass("is-invalid");
			if (!text.trim()) delete obj[key];
			else if (kind === "int") {
				const n = parseIntOrUndefined(text);
				if (n === undefined) {
					el.addClass("is-invalid");
					delete obj[key];
				} else obj[key] = n;
			} else if (kind === "numOrText") obj[key] = numOrText(text);
			else obj[key] = text;
			changed();
		});
		// Después de guardar el texto en el borrador, como en los cuadros de texto.
		if (opts.links && ctx.links) {
			attachLinkSuggest(el, ctx.links);
			attachWrap(el);
		}
		const computed = opts.computed;
		if (computed) refreshers.push((...args) => (el.placeholder = computed(...args)));
		return el;
	};
	const textarea = (parent: HTMLElement, obj: Obj, key: string, placeholder?: (...args: A) => string): HTMLTextAreaElement => {
		const wrap = parent.createDiv("strakes-sb-textarea-wrap");
		const el = wrap.createEl("textarea", { cls: "strakes-sb-textarea" });
		// Resaltar y enlazar: a la derecha de su nombre (F24, 11c.3h), solo mientras se escribe (Q1 del 11d, 11c.8d); y su
		// clic derecho.
		const head = fieldLabel(parent);
		if (head) textTools(el, head, ctx.linkName === true);
		textMenu(el, ctx.linkName === true);
		el.value = display(obj[key]);
		el.rows = 3;
		// El alto que se le dio a mano, si se le dio; y, al cambiarlo, se recuerda (`textareaHeights`).
		const remembered = textareaHeights.get(obj)?.get(key);
		if (remembered) el.setCssStyles({ height: remembered });
		resizeObserverFor(el, () => {
			const h = el.style.height;
			if (!h) return;
			const map = textareaHeights.get(obj) ?? new Map<string, string>();
			map.set(key, h);
			textareaHeights.set(obj, map);
		}).observe(el);
		el.addEventListener("input", () => {
			if (el.value.trim()) obj[key] = el.value;
			else delete obj[key];
			changed();
		});
		// Después de guardar el texto en el borrador: las sugerencias lo leen con la última tecla.
		if (ctx.links) attachLinkSuggest(el, ctx.links);
		attachWrap(el);
		if (placeholder) refreshers.push((...args) => (el.placeholder = placeholder(...args)));
		return el;
	};
	const check = (parent: HTMLElement, label: string, get: () => boolean, set: (v: boolean) => void, after?: () => void): HTMLInputElement => {
		const l = parent.createEl("label", { cls: "strakes-sb-check" });
		const cb = l.createEl("input", { type: "checkbox" });
		cb.checked = get();
		l.appendText(label);
		cb.addEventListener("change", () => {
			set(cb.checked);
			changed();
			after?.();
		});
		return cb;
	};
	const boolCheck = (parent: HTMLElement, label: string, obj: Obj, key: string, after?: () => void) =>
		check(parent, label, () => obj[key] === true, (v) => (v ? (obj[key] = true) : delete obj[key]), after);
	/** La casilla «+ Característica» de la tabla de daño o de curación (`mod`), con su nombre para los lectores de pantalla (G10, paso 11c.8d). */
	const plusAbility = (tip: string): FormColumn => ({ label: T("spellForm.plusAbility"), tip, width: "auto", center: true, build: (c: HTMLElement, p: Obj) => void boolCheck(c, "", p, "mod").setAttr("aria-label", T("spellForm.plusAbility")) });
	/** Un campo de dados («2d8»): lo que no vale (`valid`) se marca. */
	const diceInput = (parent: HTMLElement, obj: Obj, key: string, valid: (text: string) => boolean) => {
		const el = input(parent, obj, key, { cls: "is-tiny" });
		const check = () => el.toggleClass("is-invalid", el.value.trim() !== "" && !valid(el.value));
		el.addEventListener("input", check);
		check();
		return el;
	};
	const select = (parent: HTMLElement, options: [string, string][], get: () => string, set: (v: string) => void): HTMLSelectElement => {
		const el = parent.createEl("select", { cls: "dropdown strakes-sb-select" });
		for (const [value, label] of options) el.createEl("option", { value, text: label });
		el.value = get();
		el.addEventListener("change", () => {
			set(el.value);
			changed();
		});
		return el;
	};
	/** Un desplegable ligado a `obj[key]`; el valor vacío borra la clave. */
	const keySelect = (parent: HTMLElement, obj: Obj, key: string, options: [string, string][], after?: () => void) => {
		const el = select(parent, options, () => display(obj[key]), (v) => (v ? (obj[key] = v) : delete obj[key]));
		if (after) el.addEventListener("change", after);
		return el;
	};
	const intField = (parent: HTMLElement, obj: Obj, key: string, placeholder = "") => input(parent, obj, key, { kind: "int", cls: "is-tiny", placeholder });

	/** Botones que alternan valores de una lista (daños, condiciones, armaduras, armas, salvaciones). */
	const toggles = (parent: HTMLElement, list: () => string[], save: (l: string[]) => void, options: [string, string][]) => {
		const wrap = parent.createDiv("strakes-sb-toggles");
		for (const [value, label] of options) {
			const b = wrap.createEl("button", { cls: "strakes-sb-toggle", text: label });
			const on = () => list().some((x) => x.toLowerCase() === value.toLowerCase());
			b.toggleClass("is-active", on());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				const l = list();
				save(on() ? l.filter((x) => x.toLowerCase() !== value.toLowerCase()) : [...l, value]);
				b.toggleClass("is-active", on());
				changed();
			});
		}
		return wrap;
	};

	/**
	 * Etiquetas (tamaño, tipo, subtipos, idiomas, equipo, origen…; regla 2 de la maqueta, conjunto abierto): cada una con
	 * su ×; se añaden con Intro, al elegir una sugerencia o al salir del campo. `only` filtra cuáles se muestran (las demás
	 * de la lista se conservan); `label` traduce las conocidas; `suggest` ofrece opciones (sin las que ya están); `strict`,
	 * solo las sugeridas (lo demás se marca y no se añade). Se cambian de orden arrastrándolas o con las flechas (`tagDrag.ts`).
	 */
	const tags = (
		parent: HTMLElement,
		obj: Obj,
		key: string,
		opts: {
			only?: (x: string) => boolean;
			label?: (x: string) => string;
			suggest?: () => SuggestOption[];
			strict?: boolean;
			placeholder?: string;
			/** Cómo se guarda lo escrito (p. ej. con la marca de conjuro). */
			toValue?: (x: string) => string;
			/** Lo que se guarda en la lista por lo escrito, ya con `toValue` (paso 11c.7d: un enlace con cantidad, `{ item, count }`). */
			toItem?: (x: string) => unknown;
			/** Con un solo valor, guarda un texto en lugar de una lista (el tipo de daño; 1.11, punto 5.11). */
			single?: boolean;
			/**
			 * Al escribir «[[», sugiere las notas de la bóveda, como el editor (paso 11c.7d; maqueta del 11c.7, §7). La elegida queda
			 * escrita, para ponerle la cantidad detrás; con `"add"`, se añade ya (1.11, punto 5.14: el origen mágico).
			 */
			notes?: boolean | "add";
			/** Las listas entre las que se arrastran las etiquetas (1.11, punto 5.10); sin él, solo dentro de la suya. */
			group?: TagGroup;
			/**
			 * Elementos que también pueden ser objetos con su texto en `item` (el equipo, 1.10, paso 3: `{ item, attuned: true }`).
			 * Con `flag`, cada etiqueta lleva un icono que lo marca (el objeto) o lo desmarca (vuelve a ser un texto).
			 */
			objects?: {
				item: string;
				/** La cantidad, que se lee detrás del texto, «[[Poción]] (3)» (paso 11c.7d). */
				count?: string;
				/** `labelOn`: lo que dice marcado (F16: lo que hará el clic, «Dejar de sintonizar»). */
				flag?: { key: string; icon: string; label: string; labelOn?: string };
				/**
				 * Un estado de varios valores (1.10, paso 9: lo preparado de los conjuros de un PJ): delante de cada etiqueta, su
				 * icono; al pulsarlo, `click` da el elemento nuevo. (Su menú de clic derecho, sin uso desde F13, se quitó en el
				 * 11c.8d: G4 del 11d.)
				 */
				mark?: {
					state: (x: unknown) => { icon: string; label: string; on: boolean };
					click: (x: unknown, text: string) => unknown;
				};
			};
		} = {},
	) => {
		const wrap = parent.createDiv("strakes-sb-tags");
		const chips = wrap.createDiv("strakes-sb-tag-list");
		const field = wrap.createEl("input", { type: "text", cls: "strakes-sb-input strakes-sb-tag-input", placeholder: opts.placeholder ?? "" });
		const objects = opts.objects;
		/** Los elementos tal como están (con `objects`, textos y objetos; si no, solo textos). */
		const items = (): unknown[] => {
			if (!objects && !opts.single) return stringsAt(obj, key);
			const v = obj[key];
			return Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v];
		};
		const textOf = (x: unknown): string => {
			if (objects && x && typeof x === "object" && !Array.isArray(x)) {
				const o = x as Obj;
				const item = display(o[objects.item]);
				const count = objects.count ? display(o[objects.count]) : "";
				return item && count ? `${item} (${count})` : item;
			}
			return display(x);
		};
		const texts = () => items().map(textOf).filter(Boolean);
		const store = (list: unknown[]) => {
			if (!opts.single || list.length > 1) obj[key] = list;
			else if (list.length) obj[key] = list[0];
			else delete obj[key];
		};
		/** Las etiquetas dibujadas, con su posición en la lista. */
		let shown: { el: HTMLElement; i: number }[] = [];
		/**
		 * Vuelve a dibujar las etiquetas. `focus`: el botón ✦ u ○ ● ★ que se acaba de pulsar (etiqueta y `flag` o `mark`), que
		 * recupera el foco: con el teclado, se sigue en él (pedido al probar el 11c.8d); `chip`, la etiqueta que se acaba de mover.
		 */
		const draw = (focus?: { i: number; kind: "flag" | "mark" | "chip" }) => {
			chips.empty();
			shown = [];
			items().forEach((x, i) => {
				const text = textOf(x);
				if (!text || (opts.only && !opts.only(text))) return;
				const chip = chips.createSpan("strakes-sb-tag");
				const refocus = (el: HTMLElement, kind: "flag" | "mark") => {
					if (focus?.i === i && focus.kind === kind) el.focus();
				};
				const flag = objects?.flag;
				if (flag) {
					const on = typeof x === "object" && x !== null && (x as Obj)[flag.key] === true;
					const icon = chip.createEl("button", { cls: "strakes-sb-tag-flag", attr: { "aria-label": on ? (flag.labelOn ?? flag.label) : flag.label } });
					icon.toggleClass("is-on", on);
					setIcon(icon, flag.icon);
					refocus(icon, "flag");
					icon.addEventListener("click", (ev) => {
						ev.preventDefault();
						const list = items().slice();
						// Lo demás del objeto (la cantidad, paso 11c.7d) se conserva; sin nada más que el texto, vuelve a ser un texto.
						const o: Obj = typeof x === "object" && x !== null ? { ...(x as Obj) } : { [objects.item]: x };
						if (on) delete o[flag.key];
						else o[flag.key] = true;
						list[i] = Object.keys(o).length === 1 ? o[objects.item] : o;
						obj[key] = list;
						draw(chips.doc.activeElement === icon ? { i, kind: "flag" } : undefined);
						changed();
					});
				}
				const mark = objects?.mark;
				if (mark) {
					const set = (v: unknown, wasFocused: boolean) => {
						const list = items().slice();
						list[i] = v;
						obj[key] = list;
						draw(wasFocused ? { i, kind: "mark" } : undefined);
						changed();
					};
					const st = mark.state(x);
					// Un botón: se llega con el teclado (maqueta V2, ○ ● ★).
					const icon = chip.createEl("button", { cls: "strakes-sb-tag-flag", attr: { "aria-label": st.label } });
					icon.toggleClass("is-on", st.on);
					setIcon(icon, st.icon);
					refocus(icon, "mark");
					icon.addEventListener("click", (ev) => {
						ev.preventDefault();
						const next = mark.click(x, text);
						if (next !== undefined) set(next, chips.doc.activeElement === icon);
					});
				}
				chip.createSpan({ text: opts.label ? opts.label(text) : text });
				shown.push({ el: chip, i });
				tagRemove(chip, () => {
					store(items().filter((_y, j) => j !== i));
					draw();
					changed();
				});
			});
			for (const c of shown) tagDrag(list, c.el, c.i);
			if (focus?.kind === "chip") shown.find((c) => c.i === focus.i)?.el.focus();
		};
		const list: TagList = {
			wrap,
			chips: () => shown,
			items,
			textOf,
			store,
			redraw: (i) => draw(i === undefined ? undefined : { i, kind: "chip" }),
			changed,
			...(opts.group ? { group: opts.group } : {}),
		};
		tagDrop(list);
		/** Escribiendo un enlace: «[[» sin cerrar (paso 11c.7d). */
		const linking = () => !!opts.notes && /^\s*\[\[[^\]]*$/.test(field.value);
		/**
		 * Las notas de la bóveda para «[[», una vez mientras se escribe en el campo (1.10, paso 11c.8a, L5): antes se recorrían
		 * todas con cada tecla. Al salir del campo se olvidan.
		 */
		let noteOptions: { value: string; label: string; detail?: string }[] | null = null;
		field.addEventListener("blur", () => (noteOptions = null));
		const options = () => {
			if (linking())
				return (noteOptions ??= app.vault.getMarkdownFiles().map((f) => ({ value: `[[${app.metadataCache.fileToLinktext(f, "")}]]`, label: f.basename, detail: f.parent && !f.parent.isRoot() ? f.parent.path : undefined })));
			const have = texts().map((x) => x.toLowerCase());
			return (opts.suggest?.() ?? []).filter((o) => !have.includes(o.value.toLowerCase()));
		};
		const add = (value: string) => {
			let v = value.trim();
			if (!v) return;
			// Escrito con su nombre traducido («Infraoscuridad») o su valor: se guarda su valor («underdark»).
			const match = opts.suggest?.().find((o) => o.label.toLowerCase() === v.toLowerCase() || o.value.toLowerCase() === v.toLowerCase());
			if (match) v = match.value;
			else if (opts.strict) {
				field.addClass("is-invalid");
				return;
			} else if (opts.toValue) v = opts.toValue(v);
			if (!texts().some((x) => x.toLowerCase() === v.toLowerCase())) store([...items(), opts.toItem ? opts.toItem(v) : v]);
			field.value = "";
			draw();
			changed();
		};
		field.addEventListener("input", () => field.removeClass("is-invalid"));
		field.addEventListener(COMMIT_TAG, () => add(field.value));
		field.addEventListener("keydown", (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			add(field.value);
		});
		// Al salir del campo se añade lo escrito, con un retraso: si se eligió una sugerencia con el ratón,
		// ya se añadió ella y el campo está vacío.
		// Si el foco volvió al campo (una nota elegida con el ratón, paso 11c.7d), sigue escribiéndose.
		field.addEventListener("blur", () =>
			window.setTimeout(() => {
				if (field.doc.activeElement !== field) add(field.value);
			}, 200),
		);
		if (opts.suggest || opts.notes) {
			const suggest = new OptionSuggest(
				app,
				field,
				options,
				(value) => {
					// Una nota: queda escrita, para poder añadirle la cantidad detrás («[[Poción]] (3)»); Intro la añade.
					if (opts.notes === true && value.startsWith("[[")) {
						field.value = `${value} `;
						field.focus();
					} else add(value);
				},
				true,
			);
			if (opts.notes) suggest.queryOf = (q) => (linking() ? q.trimStart().slice(2) : q);
		}
		draw();
		return wrap;
	};

	/**
	 * Un campo de texto con sugerencias que guarda un id si lo escrito es una de ellas (por su nombre o su id) y, si no, el
	 * texto (el tipo de daño de un ataque, «qué» de los objetivos).
	 */
	const suggestField = (parent: HTMLElement, obj: Obj, key: string, list: SuggestOption[] | (() => SuggestOption[]), cls = "is-short", placeholderText = "") => {
		const el = parent.createEl("input", { type: "text", cls: `strakes-sb-input ${cls}`, placeholder: placeholderText });
		// Una lista o con qué leerla al usarla (las fuentes de las demás notas, paso 11c.3f).
		let cached: SuggestOption[] | undefined;
		const options = () => (cached ??= typeof list === "function" ? list() : list);
		const known = (text: string) => options().find((o) => o.label.toLowerCase() === text.toLowerCase() || o.value.toLowerCase() === text.toLowerCase());
		el.value = typeof list === "function" ? display(obj[key]) : (known(display(obj[key]))?.label ?? display(obj[key]));
		const set = (text: string) => {
			const t = text.trim();
			if (!t) delete obj[key];
			else obj[key] = known(t)?.value ?? t;
			changed();
		};
		el.addEventListener("input", () => set(el.value));
		new OptionSuggest(app, el, options, (_v, label) => set(label));
		return el;
	};

	// ------------------------------------------------------------ piezas de la V2 (1.10, paso 11c.3f)

	/**
	 * Un campo con su nombre encima (regla «Nombres» de la maqueta de formularios V2), en pequeño y en gris. Devuelve dónde
	 * van su campo y lo que lo acompaña (la unidad). `cls`: `is-grow`, que ocupe lo que quede de la fila.
	 */
	const field = (parent: HTMLElement, label: string, cls = ""): HTMLElement => {
		const f = parent.createDiv(`strakes-f-field ${cls}`.trim());
		f.createDiv({ cls: "strakes-f-label", text: label });
		return f.createDiv("strakes-f-control");
	};
	/** Un grupo (un título y lo suyo, a 8 px; regla «Espacios»). Devuelve dónde va lo suyo. */
	const group = (parent: HTMLElement, title: string, cls = ""): HTMLElement => {
		const g = parent.createDiv(`strakes-f-group ${cls}`.trim());
		g.createDiv({ cls: "strakes-f-group-title", text: title });
		return g;
	};
	/** Una fila de campos (16 px entre ellos), alineados por abajo: las casillas, a la altura del campo. */
	const row = (parent: HTMLElement, cls = ""): HTMLElement => parent.createDiv(`strakes-f-row ${cls}`.trim());

	/**
	 * Los nombres con abreviatura de una fila (`.strakes-f-fit`), abreviados solo si enteros la harían saltar de línea. Se
	 * mira la fila y no un ancho fijo: depende de la letra, del idioma y de los campos que lleve.
	 */
	const tightenRow = (r: HTMLElement) => {
		const fit = () => {
			if (r.clientWidth === 0) return;
			r.removeClass("is-tight");
			// Alineados por abajo: con más de un borde inferior, hay más de una línea.
			const bottoms = Array.from(r.children, (x) => Math.round(x.getBoundingClientRect().bottom));
			if (Math.max(...bottoms) - Math.min(...bottoms) > 2) r.addClass("is-tight");
		};
		const observer = resizeObserverFor(r, fit);
		observer.observe(r);
		// También si cambia lo de dentro (la cuenta de preparados, una característica más larga).
		for (const x of Array.from(r.children)) observer.observe(x);
	};

	/**
	 * Un texto libre de una línea que crece hacia abajo si no cabe (regla 10): un cuadro de una línea, sin saltos (Intro
	 * no hace nada) y que se alarga con lo escrito. `links`: las marcas de enlace al escribir `{@` y el clic derecho;
	 * `"buttons"`, también los botones de resaltar y enlazar de los cuadros de texto (Q1 del 11d, regla P11: los que suelen
	 * llevar un texto largo), sobre el nombre del campo o, sin él, sobre `head` (la cabecera de su columna); con `"float"` (el
	 * texto de una opción, A2 de la revisión final del 11c), en una barrita flotante sobre el borde de arriba del campo, que
	 * va entonces en su propia celda. `lines` (el texto de una opción; maqueta de las opciones en la hoja, versión 3): con
	 * saltos, Intro pone uno.
	 */
	const growText = (parent: HTMLElement, obj: Obj, key: string, placeholderText = "", links: boolean | "buttons" = false, head?: HTMLElement | "float", lines = false): HTMLTextAreaElement => {
		const host = head === "float" ? parent.createDiv("strakes-f-cell") : parent;
		const el = host.createEl("textarea", { cls: "strakes-sb-input strakes-f-growtext", attr: { rows: "1" } });
		el.value = display(obj[key]);
		if (placeholderText) el.placeholder = placeholderText;
		// Al escribir o si cambia el ancho: sin que el formulario se mueva mientras está a «auto» (si encoge, lo desplazado
		// se recorta y no vuelve solo).
		const fit = () => {
			const restore = keepScroll(el);
			el.setCssStyles({ height: "" });
			if (el.scrollHeight > 0) {
				el.setCssStyles({ height: `${el.scrollHeight + el.offsetHeight - el.clientHeight}px` });
				fittedWidth.set(el, el.clientWidth);
			}
			restore();
		};
		// Con `lines` (el texto de una opción; maqueta de las opciones en la hoja, versión 3), Intro pone un salto de línea.
		el.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !lines) e.preventDefault();
		});
		el.addEventListener("input", () => {
			// Lo pegado con saltos de línea, en una línea (con `lines`, como se pegó).
			if (!lines && /[\r\n]/.test(el.value)) el.value = el.value.replace(/\s*[\r\n]+\s*/g, " ");
			if (el.value.trim()) obj[key] = el.value;
			else delete obj[key];
			fit();
			changed();
		});
		// Las marcas de enlace al escribir `{@` (el texto de una opción, 11c.3h), después de guardar el texto; y su clic
		// derecho, como en los cuadros de texto (11c.6); con `"buttons"`, sus botones (11c.8d).
		if (links && ctx.links) {
			attachLinkSuggest(el, ctx.links);
			attachWrap(el);
			textMenu(el, ctx.linkName === true);
			const at = links !== "buttons" ? null : head === "float" ? host : (head ?? fieldLabel(parent));
			if (at) textTools(el, at, ctx.linkName === true, head === "float");
		}
		// Si cambia el ancho (no el alto, que lo pone `fit`), a su alto. Al dibujarse lo mide `fitGrowTexts`; si no se
		// veía (una sección plegada), al abrirla.
		resizeObserverFor(el, () => {
			if (el.clientWidth === 0 || el.clientWidth === fittedWidth.get(el)) return;
			fit();
		}).observe(el);
		return el;
	};

	/**
	 * Una distancia (regla 8): el número y, detrás, la unidad. La nota la guarda en pies (o en millas, con `unitKey` a
	 * `miles`); con `system` (el ajuste `formDistanceUnit`) a `meters` se escribe y se ve en metros (o kilómetros): 5 pies son
	 * 1,5 m y una milla, 1,6 km, como en las hojas; a `squares`, en casillas de 5 pies (lo que no es múltiplo de 5, con
	 * decimales; las millas siguen en millas). Con `miles`, la unidad es un desplegable (pies o millas; m o km; al cambiarla, `onUnit`); sin él, un texto;
	 * con `unit: "none"`, ninguna (otro campo de la fila la lleva). Admite decimales, con coma o punto; lo que no es un
	 * número se marca y no se guarda.
	 */
	const distanceField = (parent: HTMLElement, obj: Obj, key: string, o: { system: "feet" | "meters" | "squares"; miles?: boolean; unitKey?: string; unit?: "none"; onUnit?: () => void }) => {
		const unitKey = o.unitKey ?? "unit";
		const inMiles = () => o.miles === true && obj[unitKey] === "miles";
		const factor = () => distanceFactor(o.system, inMiles());
		const round = (n: number) => Math.round(n * 100) / 100;
		const lang = currentLanguage();
		const shown = () => (typeof obj[key] === "number" ? round(obj[key] * factor()).toLocaleString(lang, { maximumFractionDigits: 2, useGrouping: false }) : display(obj[key]));
		const el = parent.createEl("input", { type: "text", cls: "strakes-sb-input is-tiny" });
		el.value = shown();
		el.addEventListener("input", () => {
			const t = el.value.trim().replace(",", ".");
			const ok = /^\d+(\.\d+)?$/.test(t);
			el.toggleClass("is-invalid", t !== "" && !ok);
			if (!t) delete obj[key];
			else if (ok) obj[key] = round(Number(t) / factor());
			changed();
		});
		el.addEventListener("blur", () => {
			if (!el.hasClass("is-invalid")) el.value = shown();
		});
		const names =
			o.system === "meters" ? [T("sbForm.unit.meters"), T("sbForm.unit.kilometers")] : [T(o.system === "squares" ? "sbForm.unit.squares" : "spellForm.unit.feet"), T("spellForm.unit.miles")];
		if (o.unit === "none") return el;
		if (!o.miles) {
			parent.createSpan({ cls: "strakes-f-unit", text: names[0] });
			return el;
		}
		select(
			parent,
			[
				["feet", names[0]],
				["miles", names[1]],
			],
			() => (inMiles() ? "miles" : "feet"),
			(v) => (v === "miles" ? (obj[unitKey] = v) : delete obj[unitKey]),
		).addEventListener("change", () => {
			el.value = shown();
			o.onUnit?.();
		});
		return el;
	};

	/** El nombre de una columna; `tip`, lo que admite, al pasar el ratón (1.11: «Dados» de la curación, «Sube»). */
	const columnLabel = (grid: HTMLElement, c: FormColumn) => {
		const l = grid.createDiv({ cls: `strakes-f-label${c.center ? " is-center" : ""}`, text: c.label });
		if (c.tip) l.setAttr("aria-label", c.tip);
	};

	/**
	 * La tabla de daño (regla 3 de la maqueta V2; la de los conjuros desde el paso 11c.3f, la de los ataques en el 11c.3h):
	 * `obj[key]`, opciones unidas por «o» y en cada una sus partes, unidas por «más». Los nombres de las columnas, una vez
	 * arriba; «más» y «o», delante de su fila (esa columna solo está con más de una fila). Cada fila, las columnas de
	 * `columns` y su ×. Detrás de cada opción, «Añadir daño»; detrás de la última, también «Añadir daño alternativo».
	 * Sin partes, un daño alternativo desaparece entero. Todo en una sola rejilla (1.11, punto 5.13: con una por opción, las
	 * columnas a la medida de su contenido no coincidían), con los botones de cada opción a todo lo ancho. También la
	 * curación de los conjuros (1.11), con `own`.
	 */
	const damageTable = (parent: HTMLElement, obj: Obj, key: string, columns: FormColumn[], own?: AmountTableOptions) => {
		const options = listAt(obj, key);
		if (!options.length) options.push({ parts: [] });
		const rows = options.reduce((n, opt) => n + listAt(opt, "parts").length, 0);
		const joined = rows > 1;
		const grid = parent.createDiv("strakes-f-table strakes-f-damage");
		// La columna de «más» y «o», tan ancha como la palabra más larga que haya.
		grid.setCssProps({ "--strakes-f-columns": [...(joined ? ["max-content"] : []), ...columns.map((c) => c.width), "var(--input-height)"].join(" ") });
		if (rows) {
			if (joined) grid.createDiv();
			for (const c of columns) columnLabel(grid, c);
			grid.createDiv();
		}
		options.forEach((opt, oi) => {
			const parts = listAt(opt, "parts");
			parts.forEach((p, pi) => {
				if (joined) grid.createDiv({ cls: "strakes-f-joiner", text: pi > 0 ? T("sbForm.plus") : oi > 0 ? T("sbForm.orOption") : "" });
				const cells = columns.map((c) => {
					const cell = grid.createDiv(`strakes-f-cell${c.center ? " is-center" : ""}`);
					c.build(cell, p);
					return cell;
				});
				if (own?.onlyFirst) {
					const { onlyFirst } = own;
					const sync = () => {
						for (const [ci, cell] of cells.entries()) if (ci && !columns[ci].always) for (const x of Array.from(cell.querySelectorAll("input"))) setCheckDisabled(x, onlyFirst(p));
					};
					cells[0].addEventListener("input", sync);
					sync();
				}
				iconRemove(grid, () => {
					parts.splice(pi, 1);
					if (!parts.length && options.length > 1) options.splice(oi, 1);
				});
			});
			const buttons = row(grid, "strakes-f-buttons");
			addButton(buttons, own?.addPart ?? T("sbForm.addPart"), () => parts.push({}));
			if (oi === options.length - 1 && rows > 0) addButton(buttons, own?.addOption ?? T("sbForm.addOption"), () => options.push({ parts: [{}] }));
		});
	};

	/** La columna «Tipo» de la tabla de daño: los del libro o propios; varios, a elegir (1.11, punto 5.11). */
	const damageTypeColumn = (width = "minmax(7em, 18em)"): FormColumn => {
		const types = DAMAGE_TYPES.map((t) => ({ value: t, label: tk(`statblock.damage.${t}`) }));
		const names = new Map<string, string>(types.map((o) => [o.value, o.label]));
		return {
			label: T("spellForm.damageType"),
			width,
			build: (c, p) => void tags(c, p, "type", { single: true, suggest: () => types, label: (x) => names.get(x.toLowerCase()) ?? x }),
		};
	};

	/** Mover y quitar. `path` es la lista en las claves de lo gastado (`entries`, `spellcasting.0.levels`…), si lo tiene. */
	const cardButtons = (card: HTMLElement, list: Obj[], i: number, path?: string) => {
		const bar = card.createDiv("strakes-sb-card-buttons");
		const btn = (icon: string, label: string, disabled: boolean, move: IndexMove, run: () => void) => {
			const b = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
			setIcon(b, icon);
			if (disabled) b.disabled = true;
			b.addEventListener("click", (e) => {
				e.preventDefault();
				run();
				if (path !== undefined) ctx.remapUsed?.(path, move);
				changed();
				rerender();
			});
		};
		btn("arrow-up", T("sbForm.moveUp"), i === 0, swapMove(i, i - 1), () => list.splice(i - 1, 0, ...list.splice(i, 1)));
		btn("arrow-down", T("sbForm.moveDown"), i === list.length - 1, swapMove(i, i + 1), () => list.splice(i + 1, 0, ...list.splice(i, 1)));
		// La papelera es «Eliminar»; la ×, «Quitar» (F14).
		btn("trash-2", T("sbForm.delete"), false, removeMove(i), () => list.splice(i, 1));
		return bar;
	};
	const addButton = (parent: HTMLElement, label: string, run: () => void) => {
		const b = parent.createEl("button", { cls: "strakes-sb-add", text: label });
		b.addEventListener("click", (e) => {
			e.preventDefault();
			run();
			changed();
			rerender();
		});
		return b;
	};
	/** Botón de icono que no cambia nada de la nota (abrir el editor de plantillas). */
	const iconButton = (parent: HTMLElement, icon: string, label: string, run: () => void) => {
		const b = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
		setIcon(b, icon);
		b.addEventListener("click", (e) => {
			e.preventDefault();
			run();
		});
		return b;
	};
	/** Botón de quitar (una parte del daño, una herramienta, el bonificador alternativo, un tiempo…). */
	const iconRemove = (parent: HTMLElement, run: () => void) => {
		const b = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("sbForm.remove") } });
		setIcon(b, "x");
		b.addEventListener("click", (e) => {
			e.preventDefault();
			run();
			changed();
			rerender();
		});
		return b;
	};

	/**
	 * Dibuja las secciones: cada una en su sitio y, sin `showAll`, lo que la plantilla no muestra (`shown`) en la sección
	 * plegada «No se muestran en esta plantilla», con el título de cada sección encima de lo suyo. Al acabar, los
	 * placeholders calculados. `keepGaps`: lo que no es de cada parte deja su hueco, invisible (el formulario de statblocks);
	 * sin él, no deja nada (regla 6 de la maqueta de formularios V2; el de conjuros desde el paso 11c.3f).
	 */
	const renderSections = <V extends string>(sections: FormSection<V>[], shown: (v: V) => boolean, showAll: boolean, keepGaps = true) => {
		const makeHost = (root: () => HTMLElement, hidden: boolean): Host<V> => {
			const real = (v: V) => (showAll || shown(v)) !== hidden;
			const parents: (() => HTMLElement)[] = [root];
			const parent = () => parents[parents.length - 1]();
			return {
				line(slots, cls = "") {
					if (!slots.some((s) => real(s.vis))) return;
					const r = parent().createDiv(`strakes-sb-line ${cls}`.trim());
					for (const s of slots) {
						if (!keepGaps && !real(s.vis)) continue;
						const el = r.createDiv(`strakes-sb-slot ${s.cls ?? ""}`.trim());
						if (s.target) mark(el, s.target);
						s.build(el);
						if (!real(s.vis)) placeholder(el);
					}
				},
				group(target, fn, nofocus = false) {
					const outer = parents[parents.length - 1];
					let g: HTMLElement | undefined;
					parents.push(() => {
						if (!g) {
							g = mark(outer().createDiv("strakes-sb-subgroup"), target);
							if (nofocus) g.setAttr("data-sb-nofocus", "");
						}
						return g;
					});
					fn();
					parents.pop();
				},
				titled(title, fn) {
					const outer = parents[parents.length - 1];
					let body: HTMLElement | undefined;
					parents.push(() => (body ??= group(outer(), title).createDiv("strakes-f-group-body")));
					fn();
					parents.pop();
				},
				area(vises, build) {
					if (vises.some(real)) build(parent().createDiv("strakes-sb-area"), real);
				},
			};
		};

		for (const s of sections) {
			let body: HTMLElement | undefined;
			s.build(makeHost(() => (body ??= section(s.key, s.target, s.empty)), false));
		}
		if (!showAll) {
			let hiddenBody: HTMLElement | undefined;
			for (const s of sections) {
				let sub: HTMLElement | undefined;
				s.build(
					makeHost(() => {
						if (!sub) {
							hiddenBody ??= section("sbForm.section.hidden", "hidden", true);
							const group = hiddenBody.createDiv("strakes-sb-hidden-group");
							group.createDiv({ cls: "strakes-sb-hidden-title", text: tk(s.key) });
							sub = group.createDiv("strakes-sb-section-body");
						}
						return sub;
					}, true),
				);
			}
		}
		refresh();
	};

	return {
		refreshers,
		peers,
		refresh,
		changed,
		rerender,
		mark,
		section,
		input,
		textarea,
		check,
		boolCheck,
		plusAbility,
		tightenRow,
		diceInput,
		select,
		keySelect,
		intField,
		toggles,
		tags,
		suggestField,
		cardButtons,
		addButton,
		iconButton,
		iconRemove,
		renderSections,
		field,
		group,
		row,
		growText,
		distanceField,
		damageTable,
		damageTypeColumn,
		columnLabel,
	};
}
