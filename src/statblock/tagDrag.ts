// Cambiar de orden las etiquetas de un campo del formulario (1.11, punto 5.10): arrastrándolas, con una línea donde caen, o
// con las flechas izquierda y derecha en la que tiene el foco. Entre campos, solo los del mismo grupo (las listas al día de
// un bloque de conjuros).

/** Un campo de etiquetas, para moverlas: cada elemento va entero, con sus marcas (preparado, sintonizado, cantidad). */
export interface TagList {
	/** Donde se sueltan: las etiquetas y su cuadro de texto. */
	wrap: HTMLElement;
	/** Las etiquetas que se ven, en orden, con su posición en la lista (puede haber elementos que este campo no enseña). */
	chips(): { el: HTMLElement; i: number }[];
	items(): unknown[];
	textOf(x: unknown): string;
	store(list: unknown[]): void;
	/** Vuelve a dibujar las etiquetas; el foco, en la de la posición `focus`. */
	redraw(focus?: number): void;
	changed(): void;
	group?: TagGroup;
}

/** Las listas entre las que se puede arrastrar: las del mismo `id`. */
export interface TagGroup {
	id: string;
	/** La posición de esta lista entre las suyas. */
	index: number;
	/** Una etiqueta de esta lista ha pasado a la de la posición `to`. */
	moved(text: string, to: number): void;
}

/** Lo propio de Strakes: soltarla en un cuadro de texto o en una nota no escribe nada. */
const TAG_TYPE = "application/x-strakes-tag";
/** La etiqueta que se arrastra. */
let dragged: { from: TagList; i: number } | null = null;

/** Mueve el elemento `from` delante del que está en `at` (con la longitud de la lista, al final). */
export function moveItem<T>(list: readonly T[], from: number, at: number): T[] {
	const out = list.slice();
	const [x] = out.splice(from, 1);
	out.splice(at > from ? at - 1 : at, 0, x);
	return out;
}

/** Dónde caería en `to`: la posición en la lista y la etiqueta con la línea (sin ninguna, el campo entero); null, no se puede. */
function dropAt(to: TagList, x: number, y: number): { at: number; mark: HTMLElement; side: "before" | "after" | "inside" } | null {
	if (!dragged) return null;
	const { from, i } = dragged;
	if (from !== to) {
		if (!from.group || from.group.id !== to.group?.id) return null;
		// Repetida en la otra lista, no: una lista no lleva dos veces lo mismo.
		const text = from.textOf(from.items()[i]).toLowerCase();
		if (to.items().some((o) => to.textOf(o).toLowerCase() === text)) return null;
	}
	const chips = to.chips();
	if (!chips.length) return { at: to.items().length, mark: to.wrap, side: "inside" };
	// Delante de la primera que está en una fila de más abajo o, en su fila, a la derecha del puntero.
	const k = chips.findIndex(({ el }) => {
		const r = el.getBoundingClientRect();
		return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
	});
	const last = chips[chips.length - 1];
	const at = k < 0 ? last.i + 1 : chips[k].i;
	if (from === to) {
		// Donde ya está, nada: entre su anterior y su siguiente de las que se ven.
		const now = chips.findIndex((c) => c.i === i);
		const slot = k < 0 ? chips.length : k;
		if (slot === now || slot === now + 1) return null;
	}
	if (k < 0) return { at, mark: last.el, side: "after" };
	// Al final de una fila, la línea detrás de la última de ella y no en la fila siguiente.
	if (k > 0 && y < chips[k].el.getBoundingClientRect().top) return { at, mark: chips[k - 1].el, side: "after" };
	return { at, mark: chips[k].el, side: "before" };
}

function drop(to: TagList, at: number): void {
	if (!dragged) return;
	const { from, i } = dragged;
	dragged = null;
	if (from === to) {
		to.store(moveItem(to.items(), i, at));
		to.redraw(at > i ? at - 1 : at);
	} else {
		const list = from.items().slice();
		const [x] = list.splice(i, 1);
		const other = to.items().slice();
		other.splice(at, 0, x);
		from.store(list);
		to.store(other);
		from.redraw();
		to.redraw(at);
		if (to.group) from.group?.moved(from.textOf(x), to.group.index);
	}
	to.changed();
}

/** Soltar etiquetas en un campo: una vez, al crearlo. */
export function tagDrop(list: TagList): void {
	const { wrap } = list;
	let marked: HTMLElement | null = null;
	const clear = () => {
		marked?.removeClasses(["is-drop-before", "is-drop-after", "is-drop-inside"]);
		marked = null;
	};
	wrap.addEventListener("dragover", (ev) => {
		const to = dropAt(list, ev.clientX, ev.clientY);
		clear();
		if (!to) return;
		ev.preventDefault();
		if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
		marked = to.mark;
		marked.addClass(`is-drop-${to.side}`);
	});
	wrap.addEventListener("dragleave", (ev) => {
		if (!wrap.contains(ev.relatedTarget as Node | null)) clear();
	});
	wrap.addEventListener("drop", (ev) => {
		const to = dropAt(list, ev.clientX, ev.clientY);
		clear();
		if (!to) return;
		ev.preventDefault();
		drop(list, to.at);
	});
}

/** Arrastrar una etiqueta ya dibujada y moverla con las flechas. Si no tiene adónde ir (una sola, sin grupo), nada. */
export function tagDrag(list: TagList, chip: HTMLElement, i: number): void {
	const several = list.chips().length > 1;
	if (!several && !list.group) return;
	chip.draggable = true;
	chip.addClass("is-movable");
	chip.addEventListener("dragstart", (ev) => {
		dragged = { from: list, i };
		ev.dataTransfer?.setData(TAG_TYPE, list.textOf(list.items()[i]));
		if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "move";
		chip.addClass("is-dragging");
	});
	chip.addEventListener("dragend", () => {
		chip.removeClass("is-dragging");
		dragged = null;
	});
	if (!several) return;
	chip.tabIndex = 0;
	chip.addEventListener("keydown", (ev) => {
		// En sus botones (✦, ○ ● ★ y ×), las flechas no mueven nada.
		if (ev.target !== chip || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
		ev.preventDefault();
		const chips = list.chips();
		const k = chips.findIndex((c) => c.i === i);
		const other = chips[ev.key === "ArrowLeft" ? k - 1 : k + 1];
		if (!other) return;
		list.store(moveItem(list.items(), i, ev.key === "ArrowLeft" ? other.i : other.i + 1));
		list.redraw(other.i);
		list.changed();
	});
}
