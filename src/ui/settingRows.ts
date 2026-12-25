import { ExtraButtonComponent, Setting } from "obsidian";
import { T } from "../i18n";

/** Piezas de las filas de opciones (`Setting`), comunes al editor de plantillas y a los ajustes (1.10, paso 14a). */

/** Un botón pequeño detrás del control. Con `strakes-extra`, que atenúa los desactivados (T17). */
export function extraButton(s: Setting, icon: string, tip: string, off: boolean, run: () => void): ExtraButtonComponent {
	let button!: ExtraButtonComponent;
	s.addExtraButton((b) => {
		b.extraSettingsEl.addClass("strakes-extra");
		button = b.setIcon(icon).setTooltip(tip).setDisabled(off).onClick(run);
	});
	return button;
}

/**
 * La flecha de restablecer (O5, P10; paso 11c.3i3b, T17), detrás del control: en los desplegables, colores, campos de texto
 * y deslizadores del editor de plantillas (en los interruptores no: basta otro clic) y en los colores de los ajustes. Con su
 * texto al pasar el ratón (`tip`) y desactivada si ya tiene el valor por defecto. Devuelve con qué cambiarla mientras se
 * escribe (sin redibujar).
 */
export function resetArrow(s: Setting, isDefault: boolean, readOnly: boolean, reset: () => void, tip = T("templateEditor.look.reset")): (isDefault: boolean) => void {
	const button = extraButton(s, "rotate-ccw", tip, readOnly || isDefault, () => {
		if (!readOnly) reset();
	});
	return (now) => void button?.setDisabled(readOnly || now);
}

/** Subir y bajar una fila de una lista: la `i` de `count`; `move` recibe su sitio nuevo. */
export function moveArrows(s: Setting, i: number, count: number, readOnly: boolean, move: (to: number) => void): void {
	extraButton(s, "arrow-up", T("sbForm.moveUp"), readOnly || i === 0, () => move(i - 1));
	extraButton(s, "arrow-down", T("sbForm.moveDown"), readOnly || i === count - 1, () => move(i + 1));
}

/** Una fila en escalón (S24), `depth` niveles bajo la opción de la que depende; con 0, sin escalón. */
export function stepRow(s: Setting, depth: number): Setting {
	if (!depth) return s;
	s.settingEl.addClass("strakes-tpl-sub");
	s.settingEl.setCssProps({ "--strakes-tpl-depth": String(depth) });
	return s;
}
