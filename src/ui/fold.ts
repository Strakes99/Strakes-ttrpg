import { setIcon } from "obsidian";

/**
 * El triángulo de plegar de Obsidian en un plegable (`<details>`) del plugin (O10; B4, 1.10, paso 11c.3j4): el de su
 * explorador (`right-triangle` con `collapse-icon`, que le da su color, su tamaño y su giro), a la izquierda del título, en
 * lugar del del navegador. Cerrado, gira (`.strakes-fold:not([open])`, en `styles.css`). Una sola vez por plegable.
 */
export function addFoldIcon(details: HTMLElement, summary: HTMLElement): void {
	details.classList.add("strakes-fold");
	if (summary.firstElementChild?.classList.contains("strakes-fold-icon")) return;
	const icon = createSpan({ cls: "collapse-icon strakes-fold-icon" });
	setIcon(icon, "right-triangle");
	summary.prepend(icon);
}

/** Todos los plegables de `root` (la hoja, al acabar de dibujarla). */
export function addFoldIcons(root: HTMLElement): void {
	root.querySelectorAll("details").forEach((d) => {
		const summary = d.querySelector<HTMLElement>(":scope > summary");
		if (summary) addFoldIcon(d, summary);
	});
}
