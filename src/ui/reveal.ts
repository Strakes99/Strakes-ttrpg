/**
 * Lleva algo a la vista y lo resalta un momento (S19: el formulario al pulsar en su vista previa, la vista previa al entrar
 * en un campo y el editor de plantillas al pulsar en la suya): centrado o, si ocupa más de media vista (`viewHeight`) o es
 * `tall` (una sección), desde su principio; con animación. `flash`: lo que se resalta (por defecto, `el`).
 */
export function revealAndFlash(el: HTMLElement, viewHeight: number, o: { tall?: boolean; flash?: HTMLElement[] } = {}): void {
	const tall = o.tall === true || el.offsetHeight > viewHeight / 2;
	el.scrollIntoView({ block: tall ? "start" : "center", behavior: "smooth" });
	const flashed = o.flash ?? [el];
	for (const x of flashed) x.addClass("strakes-sb-flash");
	window.setTimeout(() => flashed.forEach((x) => x.removeClass("strakes-sb-flash")), 1200);
}
