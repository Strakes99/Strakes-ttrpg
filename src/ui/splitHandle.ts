import { Component } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";

/** Lo más estrecho que puede quedar cada lado, en % del ancho. */
const MIN = 20;

/**
 * La línea que se arrastra entre el formulario (o el panel de la plantilla) y la vista previa (1.10, paso 11c.3f; regla
 * «Ancho» de la maqueta de formularios V2): se pone entre `first` y el elemento que lo sigue, dentro de `row`. Se
 * recuerda en `formSplit` (el % del ancho del primero), el mismo en los dos formularios y en el editor de plantillas; con
 * doble clic vuelve a la mitad. Con la pestaña estrecha, uno debajo del otro, la línea no se ve (CSS) y no cuenta.
 * Lo cambiado en una pestaña pasa a las demás abiertas (el evento `form-split`, ligado a `owner`). Siempre en vivo: el
 * arreglo del 11c.3f (con un statblock grande, solo la línea hasta soltar) se quitó al cerrar el 11c.3 (2026-12-20, pedido
 * del desarrollador: la línea se queda, sin él).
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
		let last: number | null = null;
		const move = (e: PointerEvent) => {
			last = at(e);
			apply(last);
		};
		const up = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
			handle.removeEventListener("pointercancel", up);
			handle.removeClass("is-dragging");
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
