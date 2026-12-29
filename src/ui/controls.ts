import { setTooltip } from "obsidian";
import { decimalInput, parseDecimal } from "./dom";

// Controles que se repiten en varios módulos (1.12, paso 1c): los botones pegados y el deslizador con su número.

/**
 * Un campo con su nombre encima, en pequeño (P17; 1.12, paso 2c): devuelve la caja donde se crea el control. Es una
 * etiqueta de verdad: el nombre vale para los lectores de pantalla y, al pulsarlo, se entra en el campo.
 */
export function labelAbove(parent: HTMLElement, name: string, cls = ""): HTMLElement {
	const box = parent.createEl("label", { cls: `strakes-f-field is-compact ${cls}`.trim() });
	box.createSpan({ cls: "strakes-f-label", text: name });
	return box;
}

export interface SegmentOption<K extends string> {
	value: K;
	label: string;
	/** Texto al pasar el ratón. */
	tip?: string;
	/** No se puede elegir ahora: atenuado, con el porqué al pasar el ratón; al pulsarlo, `onClick` (y no `pick`). */
	blocked?: { tip: string; onClick: () => void };
}

/**
 * Desactiva un botón con icono. Con `aria-disabled` (es lo que atenúa Obsidian en sus iconos) y no con `disabled`: así se
 * sigue viendo su texto al pasar el cursor. Quien lo use comprueba en el clic si hay algo que hacer.
 */
export function setIconDisabled(el: HTMLElement | null | undefined, off: boolean): void {
	el?.toggleClass("is-disabled", off);
	if (off) el?.setAttr("aria-disabled", "true");
	else el?.removeAttribute("aria-disabled");
}

export interface Segmented<K extends string> {
	el: HTMLElement;
	buttons: Map<K, HTMLButtonElement>;
	/** Marca otro sin volver a dibujar. */
	select(value: K): void;
}

/**
 * Botones pegados: se elige uno (P26). `pick` se llama también al pulsar el ya elegido (en el tracker, «Lista» vuelve a
 * abrir la pantalla de jugadores): quien no lo quiera, lo comprueba.
 */
export function segmented<K extends string>(parent: HTMLElement, options: readonly SegmentOption<K>[], current: K, pick: (value: K) => void, cls = ""): Segmented<K> {
	const el = parent.createDiv(`strakes-segmented ${cls}`.trim());
	const buttons = new Map<K, HTMLButtonElement>();
	const select = (value: K) => buttons.forEach((b, k) => b.toggleClass("is-active", k === value));
	for (const { value, label, tip, blocked } of options) {
		const b = el.createEl("button", { text: label });
		buttons.set(value, b);
		if (tip) setTooltip(b, tip);
		if (blocked) {
			b.addClass("is-disabled");
			b.setAttr("aria-disabled", "true");
			b.setAttr("aria-label", blocked.tip);
		}
		b.addEventListener("click", (e) => {
			e.preventDefault();
			if (blocked) blocked.onClick();
			else pick(value);
		});
	}
	select(current);
	return { el, buttons, select };
}

export interface SliderNumberOptions {
	/** Límites del número; lo escrito fuera de ellos pasa al más cercano. */
	min: number;
	max: number;
	/** Paso del deslizador (si no lleva `scale`) y de las flechas del teclado en el número. */
	step: number;
	/** Deslizador que no va en proporción (logarítmico): sus posiciones y cómo pasar de una a un valor y al revés. */
	scale?: { min: number; max: number; toValue: (position: number) => number; toPosition: (value: number) => number };
	value: () => number;
	/** Cómo se enseña en el campo (por defecto, tal cual). */
	show?: (value: number) => string;
	/** Mientras se arrastra. */
	drag: (value: number) => void;
	/** Al soltar. */
	release?: () => void;
	/** Un número escrito, ya dentro de los límites. */
	typed: (value: number) => void;
	/** Lo escrito se aplica ya al escribir si vale (Ajustes), no solo con Intro o al salir del campo. */
	whileTyping?: boolean;
	sliderCls?: string;
}

export interface SliderNumber {
	slider: HTMLInputElement;
	number: HTMLInputElement;
	/** El valor ha cambiado por otro camino: el deslizador y el número, al día. */
	refresh(): void;
	/** Solo el número (el deslizador se está arrastrando). No toca el campo en el que se está escribiendo. */
	refreshNumber(): void;
}

/**
 * Deslizador y campo de número sincronizados. El deslizador es un `input range` nativo (el de Obsidian enseña su propio
 * valor, que saldría repetido). El campo es de texto: acepta coma y punto, e Intro solo aplica el número, sin aceptar el
 * diálogo en el que esté (`strakes-own-enter`). Lo que no es un número vuelve al valor de antes.
 */
export function sliderWithNumber(parent: HTMLElement, o: SliderNumberOptions): SliderNumber {
	const position = (v: number) => String(o.scale ? o.scale.toPosition(v) : v);
	const show = o.show ?? String;
	const slider = parent.createEl("input", {
		type: "range",
		cls: `slider ${o.sliderCls ?? ""}`.trim(),
		attr: { min: String(o.scale?.min ?? o.min), max: String(o.scale?.max ?? o.max), step: String(o.scale ? 1 : o.step) },
	});
	const number = parent.createEl("input", { cls: "strakes-slider-number strakes-own-enter" });
	decimalInput(number);

	const refreshNumber = () => {
		if (number.ownerDocument.activeElement !== number) number.value = show(o.value());
	};
	// La parte llena de la barra (Obsidian 1.16): solo la calcula en sus propios deslizadores; sin esto se queda siempre en
	// un trocito del color de acento al principio (visto por el desarrollador, 2026-12-27).
	const fill = () => {
		const min = parseFloat(slider.min);
		const ratio = (parseFloat(slider.value) - min) / (parseFloat(slider.max) - min);
		slider.setCssProps({ "--slider-fill-ratio": String(ratio) });
	};
	const place = (v: number) => {
		slider.value = position(v);
		fill();
	};
	const refresh = () => {
		place(o.value());
		refreshNumber();
	};
	place(o.value());
	number.value = show(o.value());

	slider.addEventListener("input", () => {
		const p = parseFloat(slider.value);
		const v = o.scale ? o.scale.toValue(p) : p;
		fill();
		o.drag(v);
		number.value = show(v);
	});
	slider.addEventListener("change", () => o.release?.());

	const apply = (n: number) => {
		const v = Math.min(o.max, Math.max(o.min, n));
		o.typed(v);
		place(v);
		number.value = show(v);
	};
	if (o.whileTyping) {
		number.addEventListener("input", () => {
			const n = parseDecimal(number.value);
			if (!isFinite(n) || n < o.min || n > o.max) return;
			o.typed(n);
			place(n);
		});
	}
	number.addEventListener("change", () => {
		const n = parseDecimal(number.value);
		if (isFinite(n)) apply(n);
		else number.value = show(o.value());
	});
	// Las flechas suben y bajan un paso, como en un campo de números.
	number.addEventListener("keydown", (e) => {
		if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
		e.preventDefault();
		const n = parseDecimal(number.value);
		const from = isFinite(n) ? n : o.value();
		// Sin los restos de sumar decimales (0,1 + 0,05).
		apply(Math.round((from + (e.key === "ArrowUp" ? o.step : -o.step)) * 1000) / 1000);
	});
	return { slider, number, refresh, refreshNumber };
}
