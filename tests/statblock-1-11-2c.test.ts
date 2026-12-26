// 1.11, paso 2c (punto 5.10): cambiar de orden las etiquetas del formulario, arrastrándolas o con las flechas (`tagDrag.ts`),
// y lo gastado de un conjuro que pasa a otra lista al día (`uses.ts`).
import { dom } from "./jsdom-dom";
import { createFormKit, Obj } from "../src/statblock/formKit";
import { moveItem } from "../src/statblock/tagDrag";
import { remapListKeys, replayMoves, serializeUsed, swapMove } from "../src/statblock/uses";
import { setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.removeClasses = function (this: HTMLElement, c: string[]) { this.classList.remove(...c); };
Object.defineProperty(P, "doc", { configurable: true, get(this: HTMLElement) { return this.ownerDocument; } });

let changes = 0;
const container = dom.window.document.body.createDiv();
const kit = createFormKit<[]>({ app: {} as never, container, changed: () => void changes++, rerender: () => {}, openSections: new Map(), compute: () => [] });
const host = () => container.createDiv();
const chipsOf = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>(".strakes-sb-tag"));
const names = (el: HTMLElement) => chipsOf(el).map((c) => c.textContent);
/** Cada etiqueta mide 50 × 20; `perRow`, cuántas caben en una fila. */
const place = (el: HTMLElement, perRow = 100) =>
	chipsOf(el).forEach((c, i) => {
		const [left, top] = [(i % perRow) * 50, Math.floor(i / perRow) * 24];
		c.getBoundingClientRect = () => ({ left, top, width: 50, height: 20, right: left + 50, bottom: top + 20 }) as DOMRect;
	});
const fire = (el: HTMLElement, type: string, x = 0, y = 10) => {
	const ev = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
	el.dispatchEvent(ev);
	return ev.defaultPrevented;
};
const drag = (from: HTMLElement, i: number, to: HTMLElement, x: number, y = 10) => {
	const chip = chipsOf(from)[i];
	fire(chip, "dragstart");
	const over = fire(to, "dragover", x, y);
	const mark = [to, ...chipsOf(to)].flatMap((c) => Array.from(c.classList).filter((k) => k.startsWith("is-drop")).map((k) => `${k} ${c === to ? "campo" : c.textContent}`));
	fire(to, "drop", x, y);
	fire(chip, "dragend");
	return { over, mark };
};
const key = (el: HTMLElement, k: string) => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

t("Mover: delante, detrás y al final", [moveItem(["a", "b", "c"], 2, 0), moveItem(["a", "b", "c"], 0, 2), moveItem(["a", "b", "c"], 0, 3)], [["c", "a", "b"], ["b", "a", "c"], ["b", "c", "a"]]);
{
	const o: Obj = { languages: ["A", "B", "C", "D"] };
	const el = kit.tags(host(), o, "languages");
	place(el);
	changes = 0;
	const first = drag(el, 0, el, 120);
	t("Arrastrar: la línea, donde cae; y se guarda una vez", [first, o.languages, names(el), changes], [{ over: true, mark: ["is-drop-before C"] }, ["B", "A", "C", "D"], ["B", "A", "C", "D"], 1]);
	place(el);
	t("Al final", [drag(el, 0, el, 900).mark, o.languages], [["is-drop-after D"], ["A", "C", "D", "B"]]);
	place(el);
	changes = 0;
	t("Donde ya está, nada", [drag(el, 1, el, 60), drag(el, 1, el, 110), o.languages, changes], [{ over: false, mark: [] }, { over: false, mark: [] }, ["A", "C", "D", "B"], 0]);
	place(el, 2);
	t("En dos filas: tras la última de la primera, la línea en ella", [drag(el, 3, el, 300, 10).mark, o.languages], [["is-drop-after C"], ["A", "C", "B", "D"]]);
}
{
	const o: Obj = { languages: ["A", "B", "C"] };
	const el = kit.tags(host(), o, "languages");
	chipsOf(el)[0].focus();
	key(chipsOf(el)[0], "ArrowRight");
	const once = [...(o.languages as string[])];
	const focused = dom.window.document.activeElement?.textContent;
	key(dom.window.document.activeElement as HTMLElement, "ArrowRight");
	key(dom.window.document.activeElement as HTMLElement, "ArrowRight");
	t("Flechas: se mueve, conserva el foco y se para al final", [once, focused, o.languages], [["B", "A", "C"], "A", ["B", "C", "A"]]);
	key(chipsOf(el)[2].querySelector("button") as HTMLElement, "ArrowLeft");
	t("Flechas: en su ×, no", o.languages, ["B", "C", "A"]);
}
{
	const one = kit.tags(host(), { size: ["medium"] }, "size");
	t("Una sola: ni se arrastra ni coge el foco", [chipsOf(one)[0].draggable, chipsOf(one)[0].hasAttribute("tabindex")], [false, false]);
	const o: Obj = { spells: ["A", { spell: "B", prepared: true }, { spell: "C", always: true }] };
	const el = kit.tags(host(), o, "spells", { objects: { item: "spell" } });
	place(el);
	drag(el, 2, el, 0);
	t("Con sus marcas", o.spells, [{ spell: "C", always: true }, "A", { spell: "B", prepared: true }]);
	const some: Obj = { prof: ["x1", "light", "x2", "heavy", "medium"] };
	const only = kit.tags(host(), some, "prof", { only: (x) => !x.startsWith("x") });
	place(only);
	drag(only, 2, only, 0);
	t("Con otras que el campo no enseña, que se quedan", [names(only), some.prof], [["medium", "light", "heavy"], ["x1", "medium", "light", "x2", "heavy"]]);
	const p: Obj = { type: ["fire", "cold"] };
	const single = kit.tags(host(), p, "type", { single: true });
	place(single);
	drag(single, 1, single, 0);
	t("El tipo de daño", p.type, ["cold", "fire"]);
}
{
	const lists: Obj[] = [{ spells: ["A", "B"] }, { spells: ["C", "a"] }, { spells: [] }];
	const moved: unknown[] = [];
	const els = lists.map((l, index) => kit.tags(host(), l, "spells", { group: { id: "dia", index, moved: (text, to) => moved.push([text, index, to]) } }));
	const other: Obj = { spells: ["Z", "Y"] };
	const level = kit.tags(host(), other, "spells");
	els.forEach((e) => place(e));
	place(level);
	changes = 0;
	drag(els[0], 1, els[1], 0);
	t("Entre listas al día: pasa, avisa con su lista y se guarda una vez", [lists[0].spells, lists[1].spells, moved, changes], [["A"], ["B", "C", "a"], [["B", 0, 1]], 1]);
	els.forEach((e) => place(e));
	t("A una vacía: el campo entero marcado", [drag(els[1], 1, els[2], 0).mark, lists[2].spells], [["is-drop-inside campo"], ["C"]]);
	els.forEach((e) => place(e));
	t("Repetida, no; a un nivel o desde él, tampoco", [drag(els[0], 0, els[1], 0).over, drag(els[0], 0, level, 0).over, drag(level, 0, els[1], 0).over, lists[0].spells, other.spells], [false, false, false, ["A"], ["Z", "Y"]]);
}

// ---------- Lo gastado ----------
{
	const list = "spellcasting.0.per_day";
	const used = new Map([[`${list}.0/Volar`, 1], [`${list}.0/Luz`, 2], [`${list}.1`, 1], ["spellcasting.1.per_day.0/Volar", 1]]);
	const after = remapListKeys(used, list, swapMove(0, 1), "Volar");
	t("Lo gastado: solo lo del conjuro, a su lista nueva", [...after], [[`${list}.1/Volar`, 1], [`${list}.0/Luz`, 2], [`${list}.1`, 1], ["spellcasting.1.per_day.0/Volar", 1]]);
	const step = [{ list, move: swapMove(0, 1), spell: "Volar", before: serializeUsed(used), after: serializeUsed(after) }];
	t("Lo gastado: deshacer y rehacer", [Object.fromEntries(replayMoves(after, step, true)), Object.fromEntries(replayMoves(used, step, false))], [Object.fromEntries(used), Object.fromEntries(after)]);
}
