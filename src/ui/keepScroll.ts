/**
 * Guarda el desplazamiento de un elemento y de todos los que lo contienen, y devuelve con qué
 * restaurarlo. Al vaciar el formulario (o la vista previa) para dibujarlo de nuevo, su contenedor se
 * encoge un momento y lo que se desplaza vuelve arriba. No siempre es el mismo elemento: con la pestaña
 * ancha se desplaza el formulario; con la estrecha (formulario y vista previa uno debajo de otro), la
 * vista entera. Antes solo se guardaba el del formulario: es la causa más probable de que, al añadir una
 * acción adicional, el formulario volviera al principio (visto por el desarrollador el 2026-11-26).
 */
export function keepScroll(el: HTMLElement): () => void {
	const saved: [HTMLElement, number][] = [];
	for (let p: HTMLElement | null = el; p; p = p.parentElement) if (p.scrollTop) saved.push([p, p.scrollTop]);
	return () => {
		for (const [p, top] of saved) p.scrollTop = top;
	};
}
