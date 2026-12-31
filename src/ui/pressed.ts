/**
 * Redibujar sin perder un clic (1.12, revisión de cierre, T3): al pulsar un botón con un campo a medias, el campo guarda, su
 * vista se redibuja y el botón ya es otro cuando se suelta el ratón, así que el clic no llegaba. Con el botón del ratón
 * pulsado dentro de `container` (que no se redibuja), se espera a soltarlo. Devuelve cómo pedirlo: varias peticiones
 * mientras tanto son una.
 */
export function afterPress(container: HTMLElement): (run: () => void) => void {
	let pressed = false;
	let waiting: (() => void) | null = null;
	container.addEventListener(
		"pointerdown",
		() => {
			if (pressed) return;
			pressed = true;
			const win = container.win;
			const release = () => {
				win.removeEventListener("pointerup", release, true);
				win.removeEventListener("pointercancel", release, true);
				// Después del clic, que va detrás de soltar.
				win.setTimeout(() => {
					pressed = false;
					const run = waiting;
					waiting = null;
					run?.();
				}, 0);
			};
			win.addEventListener("pointerup", release, true);
			win.addEventListener("pointercancel", release, true);
		},
		true,
	);
	return (run) => {
		if (pressed) waiting = run;
		else run();
	};
}
