/**
 * Fichas flotantes que se mueven (pedido del desarrollador, 2026-11-28): la de los enlaces y los statblocks
 * (`links/linkPopover.ts`) y la ficha de las condiciones del tracker (`initiative/conditionUi.ts`). Se
 * arrastran desde su cabecera. **No recuerdan dónde se dejaron** (decisión del desarrollador): cada vez que
 * se abren, salen junto a lo que las abrió.
 */

/** Dentro de la ventana, dejando a la vista al menos un trozo para volver a cogerla. */
function clamp(el: HTMLElement, left: number, top: number): { left: number; top: number } {
	const win = el.win;
	return {
		left: Math.max(0, Math.min(left, win.innerWidth - 60)),
		top: Math.max(0, Math.min(top, win.innerHeight - 40)),
	};
}

/**
 * Hace que `el` (con `position: fixed`) se arrastre desde `handle`, salvo desde sus botones y campos.
 * `onStart` y `onEnd`: al empezar y al terminar de arrastrar (la ficha flotante de los enlaces no se cierra
 * mientras se arrastra y, con el ajuste, se fija).
 */
export function makeDraggable(el: HTMLElement, handle: HTMLElement, opts: { onStart?: () => void; onEnd?: () => void } = {}): void {
	handle.addClass("strakes-drag-handle");
	handle.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || (e.target as HTMLElement).closest("button, a, input, select, textarea, .clickable-icon")) return;
		e.preventDefault();
		const r = el.getBoundingClientRect();
		const dx = e.clientX - r.left;
		const dy = e.clientY - r.top;
		opts.onStart?.();
		const win = el.win;
		const move = (ev: PointerEvent) => {
			const p = clamp(el, ev.clientX - dx, ev.clientY - dy);
			el.setCssStyles({ left: `${p.left}px`, top: `${p.top}px` });
		};
		const up = () => {
			win.removeEventListener("pointermove", move);
			win.removeEventListener("pointerup", up);
			opts.onEnd?.();
		};
		win.addEventListener("pointermove", move);
		win.addEventListener("pointerup", up);
	});
}

/**
 * Cambiar la altura de `el` arrastrando `handle` (su borde inferior). Cambia su altura **máxima**: si el
 * contenido es más corto, la ficha flotante se queda a su medida, sin hueco (pedido del desarrollador,
 * 2026-11-28). `onEnd` recibe la altura elegida.
 */
export function makeResizableHeight(el: HTMLElement, handle: HTMLElement, opts: { onStart?: () => void; onEnd: (height: number) => void }): void {
	handle.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		const win = el.win;
		const r = el.getBoundingClientRect();
		const startY = e.clientY;
		let height = r.height;
		opts.onStart?.();
		const move = (ev: PointerEvent) => {
			const top = el.getBoundingClientRect().top;
			height = Math.round(Math.max(120, Math.min(r.height + ev.clientY - startY, win.innerHeight - top - 8)));
			el.setCssStyles({ maxHeight: `${height}px` });
		};
		const up = () => {
			win.removeEventListener("pointermove", move);
			win.removeEventListener("pointerup", up);
			opts.onEnd(height);
		};
		win.addEventListener("pointermove", move);
		win.addEventListener("pointerup", up);
	});
}
