/**
 * Los campos de una lista que se redibuja con cada cambio (el tracker y el editor de encuentros): lo escrito a medias no se
 * pierde, y Esc lo descarta (1.12, paso 2a; antes, solo en `InitiativeView`).
 *
 * En cada campo: `data-focus-key` lo identifica entre dibujos; `data-typing`, que hay algo escrito sin guardar;
 * `data-before`, lo que tenía antes de escribir; `data-live`, que guarda cada letra por su cuenta (no hay nada que conservar).
 */

const TEXT_FIELD = "input:not([type='checkbox'], [type='radio'], [type='range'], [type='color'], [type='button']), textarea";

/**
 * Atiende los campos de `container`, que no se redibuja (lo de dentro, sí). Con `leave`, Esc sin nada escrito sale del
 * campo (en una ventana que se cierra con Esc, para que haga falta otra pulsación).
 */
export function watchTyping(container: HTMLElement, opts: { leave?: boolean } = {}): void {
	const field = (evt: Event) => {
		const el = evt.target as HTMLInputElement;
		return el.matches?.(TEXT_FIELD) ? el : null;
	};
	container.addEventListener("focusin", (evt) => {
		const el = field(evt);
		if (el && el.dataset.before === undefined) el.dataset.before = el.value;
	});
	container.addEventListener("focusout", (evt) => {
		const el = field(evt);
		if (el) delete el.dataset.before;
	});
	container.addEventListener("input", (evt) => {
		const el = field(evt);
		if (el) el.dataset.typing = "true";
	});
	container.addEventListener("change", (evt) => {
		const el = field(evt);
		if (!el) return;
		delete el.dataset.typing;
		if (el.dataset.before !== undefined) el.dataset.before = el.value;
	});
	container.addEventListener("keydown", (evt) => {
		// `defaultPrevented`: la tecla ya ha cerrado otra cosa (la lista de sugerencias).
		if (evt.key !== "Escape" || evt.defaultPrevented || evt.isComposing) return;
		const el = field(evt);
		if (!el) return;
		const before = el.dataset.before;
		const typed = before !== undefined && el.value !== before;
		if (!typed && !opts.leave) return;
		evt.preventDefault();
		evt.stopPropagation();
		if (!typed) return el.blur();
		el.value = before;
		// Los que guardan cada letra tienen que enterarse.
		el.dispatchEvent(new Event("input", { bubbles: true }));
		delete el.dataset.typing;
	});
}

/**
 * Lo escrito sin guardar en el campo que se redibujó, en el nuevo (revisión del 14b de la 1.10, V1: los PG se perdían a medio
 * escribir). El navegador no cuenta como escrito lo que se pone desde aquí: si no se escribe nada más, al salir del campo o
 * con Intro no avisaría del cambio, así que se avisa.
 */
export function keepTyped(el: HTMLInputElement, text: string): void {
	el.dataset.before = el.value;
	el.value = text;
	el.dataset.typing = "true";
	const commit = () => {
		if (el.isConnected && el.dataset.typing) el.dispatchEvent(new Event("change", { bubbles: true }));
	};
	el.addEventListener("blur", commit);
	el.addEventListener("keyup", (evt) => {
		if (evt.key === "Enter") commit();
	});
}

/** Antes de redibujar `container`: apunta el campo en uso. Devuelve cómo volver a él, con lo escrito y la selección. */
export function holdField(container: HTMLElement): () => void {
	const active = container.doc.activeElement as HTMLInputElement | null;
	const key = active && container.contains(active) ? active.dataset.focusKey : undefined;
	if (!active || !key) return () => {};
	// Un desplegable o un botón no tienen selección.
	const { selectionStart: start = null, selectionEnd: end = null } = active;
	const before = active.dataset.live ? active.dataset.before : undefined;
	let typed = active.dataset.typing && !active.dataset.live ? active.value : null;
	if (typed !== null) {
		// Por si el navegador guarda el campo al quitarlo: entonces ya no queda nada por guardar.
		delete active.dataset.typing;
		active.addEventListener("change", () => (typed = null), { once: true });
	}
	return () => {
		const el = container.querySelector<HTMLInputElement>(`[data-focus-key="${key}"]`);
		if (!el || el.disabled) return;
		if (typed !== null && el.value !== typed) keepTyped(el, typed);
		else if (before !== undefined) el.dataset.before = before;
		el.focus({ preventScroll: true });
		if (start !== null && end !== null) el.setSelectionRange(start, end);
	};
}

const FOCUSABLE = "button, input, select, textarea, a, summary, [tabindex='0']";

/**
 * Antes de redibujar una barra de botones: con el teclado en uno de ellos, devuelve cómo volver al que ocupa su sitio (1.12, regla
 * P19). Con el ratón no hace nada: el foco se pierde, como siempre, y las teclas siguen siendo de la vista.
 */
export function holdButton(container: HTMLElement): () => void {
	const all = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
	const active = container.doc.activeElement;
	if (!active || !container.contains(active) || !active.matches(":focus-visible")) return () => {};
	const i = all().indexOf(active as HTMLElement);
	return () => {
		const el = all()[i];
		if (el?.tagName === active.tagName) el.focus({ preventScroll: true });
	};
}

let quiet = false;
/** Si el foco lo está poniendo `holdFocus`: las listas de sugerencias no se abren (Obsidian las abre al entrar en su campo). */
export const isQuietFocus = (): boolean => quiet;

/** Cómo es un control, para reconocerlo en el dibujo siguiente. */
const signature = (el: HTMLElement): string =>
	[el.tagName, el.getAttribute("type") ?? "", el.getAttribute("aria-label") ?? "", el.closest("[data-sb-target]")?.getAttribute("data-sb-target") ?? ""].join("|");

/**
 * Antes de redibujar un formulario en el que se pueden quitar o añadir controles: devuelve cómo volver al que se usaba (1.12, punto
 * 45). El mismo es el que ocupa su sitio, contando desde el principio si lo de delante sigue igual o, si no, desde el final. Un
 * campo de texto conserva la selección; con el ratón en un botón no hace nada, como `holdButton`.
 */
export function holdFocus(container: HTMLElement): () => void {
	const all = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
	const active = container.doc.activeElement as HTMLInputElement | null;
	if (!active || !container.contains(active) || !active.matches(":focus-visible")) return () => {};
	const old = all();
	const i = old.indexOf(active);
	const was = old.map(signature);
	const { selectionStart: start = null, selectionEnd: end = null } = active;
	return () => {
		// Ya está en otro sitio (lo puso el propio dibujo).
		if (i < 0 || container.contains(container.doc.activeElement)) return;
		const now = all();
		const is = now.map(signature);
		let head = 0;
		while (head < was.length && was[head] === is[head]) head++;
		let tail = 0;
		while (tail < was.length && tail < is.length && was[was.length - 1 - tail] === is[is.length - 1 - tail]) tail++;
		const fromEnd = was.length - i;
		const at = i < head || fromEnd > tail ? i : is.length - fromEnd;
		const el = now[at] as HTMLInputElement | undefined;
		if (!el || is[at] !== was[i] || el.disabled) return;
		quiet = true;
		el.focus({ preventScroll: true });
		quiet = false;
		if (start !== null && end !== null && el.selectionStart !== null) el.setSelectionRange(start, end);
	};
}
