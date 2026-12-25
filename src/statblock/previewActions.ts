import { ItemView } from "obsidian";
import { T, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { resizeObserverFor } from "../ui/dom";

/** Lo común de las vistas con vista previa: los formularios y el editor de plantillas (1.10, paso 14a). */

/**
 * Deshacer y rehacer, desactivados sin pasos. Con `aria-disabled` además de `is-disabled` (paso 11c.3i3b; al probarlo no se
 * distinguían): es lo que atenúa Obsidian en sus iconos (`.clickable-icon[aria-disabled=true]`).
 */
export function syncHistoryButtons(undo: HTMLElement | undefined, redo: HTMLElement | undefined, index: number, steps: number): void {
	const set = (el: HTMLElement | undefined, off: boolean) => {
		el?.toggleClass("is-disabled", off);
		if (off) el?.setAttr("aria-disabled", "true");
		else el?.removeAttribute("aria-disabled");
	};
	set(undo, index <= 0);
	set(redo, index >= steps - 1);
}

/**
 * El botón «Seguir al campo» o «Seguir al bloque» de la cabecera: un solo ajuste (`formFollowField`) para todas las vistas,
 * que se avisan. Su texto, lo que hará el clic (P13): `off` con él apagado y `on` encendido.
 */
export function addFollowAction(view: ItemView, plugin: StrakesTTRPG, off: TranslationKey, on: TranslationKey): void {
	const button = view.addAction("locate-fixed", T(off), () => {
		const s = plugin.settings;
		s.formFollowField = !s.formFollowField;
		void plugin.saveSettings();
		plugin.events.trigger("form-follow");
	});
	const sync = () => {
		const active = plugin.settings.formFollowField;
		button.toggleClass("is-active", active);
		button.setAttr("aria-label", T(active ? on : off));
	};
	sync();
	view.registerEvent(plugin.events.on("form-follow", sync));
}

/** Llama a `run` cuando cambia el tamaño de `el`, mientras la vista esté abierta. */
export function onResize(view: ItemView, el: HTMLElement, run: () => void): void {
	const observer = resizeObserverFor(el, run);
	observer.observe(el);
	view.register(() => observer.disconnect());
}
