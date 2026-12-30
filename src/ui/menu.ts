import { Menu } from "obsidian";

/**
 * Un menú al pulsar un botón: donde el ratón o, con el teclado (sin posición, `detail` 0), debajo del botón (T20, 11c.3j2:
 * los botones de la barra y de los bloques del editor de plantillas son botones de verdad y se pulsan también con Intro o
 * Espacio). Desde el 11c.8d (G4 del 11d), compartido: también los menús de los formularios que se abren con un botón
 * («Añadir…» de la Recuperación y el botón de enlazar de los cuadros de texto). El clic derecho sigue junto al ratón.
 */
export function showMenu(menu: Menu, evt: MouseEvent): void {
	if (closedByThisClick(evt)) return;
	const release = closeOutside(evt, (at) => !!at.closest(".menu"), () => menu.hide());
	menu.onHide(release);
	menuPlace(evt)(menu);
}

/** El botón que se está pulsando, si al empezar a pulsarlo se cerró su menú. */
let closedFrom: HTMLElement | null = null;

/** El botón que abre el menú, si lo abre un botón (y no un clic en el mapa o un clic derecho). */
function buttonOf(evt: MouseEvent): HTMLElement | null {
	const el = evt.currentTarget as Node | null;
	return evt.type === "click" && el?.instanceOf(HTMLElement) && el.matches("button, .clickable-icon") ? el : null;
}

/** ¿Es este clic el que acaba de cerrar el menú de este mismo botón? Entonces no se vuelve a abrir (1.12, 3d). */
export function closedByThisClick(evt: MouseEvent): boolean {
	const same = evt.detail > 0 && closedFrom !== null && closedFrom === buttonOf(evt);
	closedFrom = null;
	return same;
}

/**
 * Cierra un menú abierto al pulsar fuera de él. Se escucha en la ventana y antes que nadie: los mapas incrustados no dejan
 * salir sus clics (moverían el cursor de la nota), y el menú de Obsidian no se enteraba. Devuelve cómo dejar de escuchar.
 */
export function closeOutside(evt: MouseEvent, isInside: (at: Element) => boolean, close: () => void): () => void {
	const win = (evt.target as Node | null)?.ownerDocument?.defaultView ?? window;
	const button = buttonOf(evt);
	const release = () => win.removeEventListener("pointerdown", onDown, true);
	const onDown = (e: Event) => {
		const at = e.target as Element | null;
		if (at?.closest && isInside(at)) return;
		release();
		close();
		if (!button || !at || !button.contains(at)) return;
		closedFrom = button;
		// Si se suelta fuera del botón no hay clic: la siguiente pulsación empieza de cero.
		win.addEventListener("pointerdown", () => (closedFrom = null), { capture: true, once: true });
	};
	win.addEventListener("pointerdown", onDown, true);
	return release;
}

/**
 * Lo mismo, para un menú que se abre más tarde (el de «Mover a capa», al elegirlo en otro menú): el sitio se toma ahora, que
 * después el evento ya no sabe en qué botón fue. Un clic derecho también llega con `detail` 0, y es del ratón.
 */
export function menuPlace(evt: MouseEvent): (menu: Menu) => void {
	const el = evt.currentTarget as Node | null;
	if (evt.detail === 0 && evt.type !== "contextmenu" && el?.instanceOf(HTMLElement)) {
		const r = el.getBoundingClientRect();
		return (menu) => menu.showAtPosition({ x: r.left, y: r.bottom });
	}
	return (menu) => menu.showAtMouseEvent(evt);
}
