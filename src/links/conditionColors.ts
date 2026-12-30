/**
 * El color de cada condición en sus enlaces (1.10, paso 10b; maqueta 14). Los colores de las condiciones son los de los
 * iconos del tracker, y varios no se leen como texto: aquí se ajusta cada uno **lo justo** para un contraste de 4,5 (el
 * mínimo recomendado para texto). En modo claro se oscurece contra el blanco; en modo oscuro se aclara contra #1e1e1e (el
 * fondo de Obsidian). Si ya se lee bien, se queda como está. El tracker y sus iconos no cambian.
 *
 * El enlace lleva siempre los dos tonos (`--strakes-cond-light`, `--strakes-cond-dark`, con la clase `has-cond-color`);
 * dónde se ven lo decide una clase del `body` de cada ventana, según el ajuste «Color de cada condición» (Ajustes →
 * Enlaces): `strakes-cond-colors-statblocks` (solo dentro de los statblocks y conjuros) o `strakes-cond-colors-all`.
 */

/** El ajuste: sin color (por defecto), solo en statblocks y conjuros, o en todas partes. */
export type ConditionLinkColors = "" | "statblocks" | "all";

const TARGET = 4.5;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const DARK_BACKGROUND: Rgb = [0x1e, 0x1e, 0x1e];

type Rgb = [number, number, number];

/** Un color en hexadecimal («#rgb» o «#rrggbb»); lo demás, nada. */
function parseHex(color: string): Rgb | undefined {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
	if (!m) return undefined;
	const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** La luminancia relativa (WCAG). */
function luminance(c: Rgb): number {
	const lin = (v: number) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** El contraste entre dos colores (WCAG: de 1 a 21). */
export function contrast(a: Rgb, b: Rgb): number {
	const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
}

/** Un color claro, en el que el blanco no se distingue. Si no es hexadecimal, no se sabe: false. */
export function isLightColor(color: string): boolean {
	const c = parseHex(color);
	return !!c && contrast(c, WHITE) < 2;
}

/** El color acercado a `toward` lo justo para el contraste pedido con `background` (o él mismo si ya lo tiene). */
function readableOn(c: Rgb, background: Rgb, toward: Rgb): string {
	if (contrast(c, background) >= TARGET) return toHex(c);
	const at = (t: number) => c.map((v, i) => Math.round(v + (toward[i] - v) * t)) as Rgb;
	let lo = 0;
	let hi = 1;
	for (let k = 0; k < 24; k++) {
		const mid = (lo + hi) / 2;
		if (contrast(at(mid), background) >= TARGET) hi = mid;
		else lo = mid;
	}
	return toHex(at(hi));
}

const cache = new Map<string, { light: string; dark: string }>();

/**
 * Los dos tonos de un color de condición para leerse como texto: `light` (modo claro) y `dark` (modo oscuro). Un color
 * que no es hexadecimal se usa tal cual en los dos modos.
 */
export function readableTones(color: string): { light: string; dark: string } {
	const known = cache.get(color);
	if (known) return known;
	const rgb = parseHex(color);
	const tones = rgb ? { light: readableOn(rgb, WHITE, BLACK), dark: readableOn(rgb, DARK_BACKGROUND, WHITE) } : { light: color, dark: color };
	cache.set(color, tones);
	return tones;
}

/** Las clases del `body` para cada valor del ajuste. */
const BODY_CLASS: Record<Exclude<ConditionLinkColors, "">, string> = { statblocks: "strakes-cond-colors-statblocks", all: "strakes-cond-colors-all" };

/** Pone en el `body` la clase del ajuste (y quita la otra). */
export function applyConditionColorClass(body: HTMLElement, mode: ConditionLinkColors): void {
	for (const [m, cls] of Object.entries(BODY_CLASS)) body.toggleClass(cls, m === mode);
}
