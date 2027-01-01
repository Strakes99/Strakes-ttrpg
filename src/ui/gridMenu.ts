import { setIcon } from "obsidian";
import { closedByThisClick, closeOutside } from "./menu";

/** Una opción del menú en columnas. */
export interface GridMenuItem {
	title: string;
	/** Marcada (con la marca de Obsidian a la derecha). */
	checked?: boolean;
	/** Icono de Lucide, o una función que lo dibuja (p. ej. el de una condición). */
	icon?: string;
	renderIcon?: (el: HTMLElement) => void;
	onClick: () => void;
}

/**
 * Menú propio en columnas, con el aspecto del de Obsidian (sus mismas clases: `menu`, `menu-item`,
 * `menu-item-icon`, `menu-item-title`). El de Obsidian es de una sola columna y su API no deja tocar su
 * contenido, así que con muchas opciones se hacía muy largo (pedido del desarrollador, 1.4).
 *  - Las opciones se reparten en columnas de `perColumn` como máximo, de arriba abajo.
 *  - `footer`: opciones aparte, debajo de todas, tras un separador.
 *  - Se cierra al elegir una opción, con un clic fuera (también en el botón que lo abrió) o con Escape.
 *  - Con el teclado (1.12, reglas O10 y P19), como el de Obsidian: sale bajo su botón, las flechas recorren las opciones e
 *    Intro elige.
 */
export function showGridMenu(evt: MouseEvent, items: GridMenuItem[], footer: GridMenuItem[] = [], perColumn = 10): void {
	if (closedByThisClick(evt)) return;
	const doc = (evt.target as Node | null)?.ownerDocument ?? activeDocument;
	const win = doc.defaultView ?? window;
	const menu = doc.body.createDiv("menu strakes-grid-menu");
	const grid = menu.createDiv("strakes-grid-menu-grid");
	const rows = Math.min(perColumn, Math.max(1, items.length));
	grid.setCssProps({ "--strakes-grid-rows": String(rows) });

	const options: { el: HTMLElement; choose: () => void }[] = [];
	let at = -1;
	const select = (i: number) => {
		options[at]?.el.removeClass("selected");
		at = i;
		options[at]?.el.addClass("selected");
	};
	/** De columna en columna, solo entre las de la rejilla (a una más corta, a su última). */
	const sideways = (step: number) => {
		if (at < 0) return select(0);
		if (at >= items.length) return;
		const column = Math.floor(at / rows) + step;
		if (column >= 0 && column * rows < items.length) select(Math.min(items.length - 1, at + step * rows));
	};
	const keys = new Map<string, () => void>([
		["Escape", () => close()],
		["ArrowDown", () => select((at + 1) % options.length)],
		["ArrowUp", () => select(at <= 0 ? options.length - 1 : at - 1)],
		["ArrowRight", () => sideways(1)],
		["ArrowLeft", () => sideways(-1)],
		["Enter", () => options[at]?.choose()],
	]);
	const onKey = (e: KeyboardEvent) => {
		const run = keys.get(e.key);
		if (!run) return;
		e.preventDefault();
		e.stopPropagation();
		run();
	};
	const close = () => {
		menu.remove();
		release();
		doc.removeEventListener("keydown", onKey, true);
	};
	const release = closeOutside(evt, (el) => menu.contains(el), close);
	const add = (parent: HTMLElement, it: GridMenuItem) => {
		const el = parent.createDiv("menu-item");
		const icon = el.createDiv("menu-item-icon");
		if (it.renderIcon) it.renderIcon(icon);
		else if (it.icon) setIcon(icon, it.icon);
		el.createDiv({ cls: "menu-item-title", text: it.title });
		if (it.checked) setIcon(el.createDiv("menu-item-icon mod-checked"), "check");
		// Como en el menú de Obsidian: la opción bajo el cursor se resalta con «selected».
		const i = options.length;
		el.addEventListener("mouseenter", () => select(i));
		el.addEventListener("mouseleave", () => select(-1));
		const choose = () => {
			close();
			it.onClick();
		};
		options.push({ el, choose });
		el.addEventListener("click", (e) => {
			e.stopPropagation();
			choose();
		});
	};
	for (const it of items) add(grid, it);
	if (footer.length) {
		menu.createDiv("menu-separator");
		for (const it of footer) add(menu, it);
	}

	// Donde se hizo clic o, con el teclado (sin posición, `detail` 0), bajo el botón; sin salirse de la ventana.
	const button = evt.detail === 0 && evt.type === "click" ? (evt.currentTarget as HTMLElement | null)?.getBoundingClientRect() : undefined;
	if (button) select(0);
	const r = menu.getBoundingClientRect();
	const x = Math.max(8, Math.min(button?.left ?? evt.clientX, win.innerWidth - r.width - 8));
	const y = Math.max(8, Math.min(button?.bottom ?? evt.clientY, win.innerHeight - r.height - 8));
	menu.setCssStyles({ left: `${x}px`, top: `${y}px` });
	doc.addEventListener("keydown", onKey, true);
}
