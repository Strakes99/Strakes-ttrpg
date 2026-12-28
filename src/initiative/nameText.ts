import { setTooltip } from "obsidian";
import { splitName } from "./portrait";

/**
 * Nombres que no caben (1.12, paso 2b): se acorta el nombre y nunca su número («Gob… 3»). Solo cambia lo que se ve.
 */

/** Espacio que no se parte: el número va siempre con la última palabra. */
const NBSP = "\u00a0";

/** El nombre con su número pegado; con `keep`, solo las primeras `keep` letras del nombre y «…». */
export function cutName(name: string, keep?: number): string {
	const { base, number } = splitName(name);
	const shown = keep === undefined || keep >= base.length ? base : `${base.slice(0, keep).trimEnd()}…`;
	return number ? shown + NBSP + number : shown;
}

/** El nombre en dos partes: la primera se encoge con «…» (CSS) y el número conserva su sitio. */
export function nameParts(el: HTMLElement, name: string): void {
	const { base, number } = splitName(name);
	el.empty();
	el.addClass("strakes-name-parts");
	el.createSpan({ cls: "strakes-name-base", text: base });
	if (number) el.createSpan({ cls: "strakes-name-number", text: NBSP + number });
}

/**
 * Un campo con un nombre. Un campo no puede acortar solo una parte de su texto: mientras no se escribe en él, se ve
 * encima el nombre en dos partes; al entrar, el nombre completo del campo. Devuelve el campo.
 */
export function nameField(parent: HTMLElement, cls: string, value: string): HTMLInputElement {
	const wrap = parent.createDiv("strakes-name-field");
	const input = wrap.createEl("input", { type: "text", cls: `${cls} strakes-name-input`, value });
	const over = wrap.createDiv({ cls: "strakes-name-over", attr: { "aria-hidden": "true" } });
	nameParts(over, value);
	input.addEventListener("blur", () => nameParts(over, input.value));
	setTooltip(input, value);
	return input;
}
