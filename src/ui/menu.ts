import { Menu } from "obsidian";

/**
 * Un menú al pulsar un botón: donde el ratón o, con el teclado (sin posición, `detail` 0), debajo del botón (T20, 11c.3j2:
 * los botones de la barra y de los bloques del editor de plantillas son botones de verdad y se pulsan también con Intro o
 * Espacio). Desde el 11c.8d (G4 del 11d), compartido: también los menús de los formularios que se abren con un botón
 * («Añadir…» de la Recuperación y el botón de enlazar de los cuadros de texto). El clic derecho sigue junto al ratón.
 */
export function showMenu(menu: Menu, evt: MouseEvent): void {
	const el = evt.currentTarget as Node | null;
	if (evt.detail === 0 && el?.instanceOf(HTMLElement)) {
		const r = el.getBoundingClientRect();
		menu.showAtPosition({ x: r.left, y: r.bottom });
	} else menu.showAtMouseEvent(evt);
}
