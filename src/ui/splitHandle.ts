import { Component } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";

/** Lo más estrecho que puede quedar cada lado, en % del ancho. */
const MIN = 20;
/** Lo que puede tardar en recolocarse un movimiento de la línea para seguir en vivo (unos 50 fotogramas por segundo). */
const SLOW_MS = 20;

/**
 * La línea que se arrastra entre el formulario (o el panel de la plantilla) y la vista previa (1.10, paso 11c.3f; regla
 * «Ancho» de la maqueta de formularios V2): se pone entre `first` y el elemento que lo sigue, dentro de `row`. Se
 * recuerda en `formSplit` (el % del ancho del primero), el mismo en los dos formularios y en el editor de plantillas; con
 * doble clic vuelve a la mitad. Con la pestaña estrecha, uno debajo del otro, la línea no se ve (CSS) y no cuenta.
 * Lo cambiado en una pestaña pasa a las demás abiertas (el evento `form-split`, ligado a `owner`).
 */
export function addSplitHandle(owner: Component, plugin: StrakesTTRPG, row: HTMLElement, first: HTMLElement): void {
	const handle = row.createDiv({ cls: "strakes-split-handle", attr: { role: "separator", "aria-orientation": "vertical", "aria-label": T("sbForm.splitHandle") } });
	first.after(handle);
	const apply = (pct: number | null) => {
		row.toggleClass("has-split", pct !== null);
		if (pct !== null) row.setCssProps({ "--strakes-split": `${pct}%` });
	};
	apply(plugin.settings.formSplit);
	handle.addEventListener("pointerdown", (down) => {
		if (down.button !== 0) return;
		down.preventDefault();
		handle.setPointerCapture(down.pointerId);
		handle.addClass("is-dragging");
		const box = row.getBoundingClientRect();
		const at = (e: PointerEvent) => Math.round(Math.min(100 - MIN, Math.max(MIN, ((e.clientX - box.left) / box.width) * 100)) * 10) / 10;
		/**
		 * En vivo mientras recolocar lo de los dos lados sea rápido; si un movimiento tarda más que `SLOW_MS` (un statblock
		 * grande: unos 90 ms con el de Danavar), desde ahí solo se mueve la línea y el ancho se aplica al soltar (pedido del
		 * desarrollador al probar el 11c.3f).
		 */
		let guide: { base: number } | null = null;
		let last: number | null = null;
		const move = (e: PointerEvent) => {
			const pct = at(e);
			last = pct;
			if (guide) {
				handle.setCssStyles({ transform: `translateX(${box.left + (pct / 100) * box.width - guide.base}px)` });
				return;
			}
			const start = performance.now();
			apply(pct);
			void row.offsetWidth;
			if (performance.now() - start > SLOW_MS) {
				const r = handle.getBoundingClientRect();
				guide = { base: r.left + r.width / 2 };
				handle.addClass("is-guide");
			}
		};
		const up = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
			handle.removeEventListener("pointercancel", up);
			handle.removeClass("is-dragging");
			if (guide) {
				handle.removeClass("is-guide");
				handle.setCssStyles({ transform: "" });
				if (last !== null) apply(last);
			}
			if (last !== null) save(last);
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", up);
		handle.addEventListener("pointercancel", up);
	});
	handle.addEventListener("dblclick", () => {
		apply(null);
		save(null);
	});
	const save = (pct: number | null) => {
		plugin.settings.formSplit = pct;
		void plugin.saveSettings();
		plugin.events.trigger("form-split");
	};
	owner.registerEvent(plugin.events.on("form-split", () => apply(plugin.settings.formSplit)));
}
