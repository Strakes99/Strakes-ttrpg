/**
 * Fichas flotantes y ventanas que se mueven (pedido del desarrollador, 2026-11-28): la de los enlaces y los statblocks
 * (`links/linkPopover.ts`), la ficha de las condiciones del tracker (`initiative/conditionUi.ts`), el statblock del
 * turno flotante (`initiative/turnStatblock.ts`) y la ventana Encuentros (`initiative/EncountersPanel.ts`). Se
 * arrastran desde su cabecera. **No recuerdan dónde se dejaron** (decisión del desarrollador): cada vez que
 * se abren, salen junto a lo que las abrió.
 */

/**
 * Que una ficha flotante quepa en la ventana (1.5.1, paso 9, pantallas pequeñas; pedido del desarrollador el
 * 2026-11-30): su borde inferior no pasa del de la ventana (sube lo que haga falta) y, si así se saliera por arriba,
 * se reduce su altura. Si no, en una ventana baja el borde para cambiar la altura quedaba fuera, sin forma de
 * alcanzarlo. Se llama al colocarla (y al cambiar su contenido).
 */
export function fitInWindow(el: HTMLElement, margin = 8): void {
	const win = el.win;
	const room = win.innerHeight - 2 * margin;
	if (el.offsetHeight > room) el.setCssStyles({ maxHeight: `${room}px` });
	const r = el.getBoundingClientRect();
	if (r.bottom > win.innerHeight - margin) el.setCssStyles({ top: `${Math.max(margin, win.innerHeight - margin - r.height)}px` });
	else if (r.top < margin) el.setCssStyles({ top: `${margin}px` });
}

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
 * mientras se arrastra y, con el ajuste, se fija). Empieza al moverse unos píxeles: un clic no cuenta (paso 9; antes,
 * con el ajuste, un clic en la cabecera la fijaba).
 */
export function makeDraggable(el: HTMLElement, handle: HTMLElement, opts: { onStart?: () => void; onEnd?: () => void } = {}): void {
	handle.addClass("strakes-drag-handle");
	handle.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || (e.target as HTMLElement).closest("button, a, input, select, textarea, .clickable-icon")) return;
		e.preventDefault();
		const r = el.getBoundingClientRect();
		const dx = e.clientX - r.left;
		const dy = e.clientY - r.top;
		let started = false;
		const win = el.win;
		const move = (ev: PointerEvent) => {
			if (!started) {
				if (Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 4) return;
				started = true;
				opts.onStart?.();
			}
			const p = clamp(el, ev.clientX - dx, ev.clientY - dy);
			el.setCssStyles({ left: `${p.left}px`, top: `${p.top}px` });
		};
		const up = () => {
			win.removeEventListener("pointermove", move);
			win.removeEventListener("pointerup", up);
			if (started) opts.onEnd?.();
		};
		win.addEventListener("pointermove", move);
		win.addEventListener("pointerup", up);
	});
}

/**
 * Cambiar la altura de `el` arrastrando `handle` (su borde inferior). Cambia su altura **máxima**: si el
 * contenido es más corto, la ficha flotante se queda a su medida, sin hueco (pedido del desarrollador,
 * 2026-11-28). `onEnd` recibe la altura elegida, o null si no se movió (un clic sin mover no cambia nada (paso 9: antes guardaba la altura de
 * esa ficha, y un statblock corto dejaba cortas todas las demás).
 */
export function makeResizableHeight(el: HTMLElement, handle: HTMLElement, opts: { onStart?: () => void; onEnd: (height: number | null) => void }): void {
	handle.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		const win = el.win;
		const r = el.getBoundingClientRect();
		const startY = e.clientY;
		let height = r.height;
		let moved = false;
		opts.onStart?.();
		const move = (ev: PointerEvent) => {
			if (!moved && Math.abs(ev.clientY - startY) < 3) return;
			moved = true;
			const top = el.getBoundingClientRect().top;
			height = Math.round(Math.max(120, Math.min(r.height + ev.clientY - startY, win.innerHeight - top - 8)));
			el.setCssStyles({ maxHeight: `${height}px` });
		};
		const up = () => {
			win.removeEventListener("pointermove", move);
			win.removeEventListener("pointerup", up);
			opts.onEnd(moved ? height : null);
		};
		win.addEventListener("pointermove", move);
		win.addEventListener("pointerup", up);
	});
}
