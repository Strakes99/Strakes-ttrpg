// 1.10, paso 11c.6: los fallos de la primera tanda del 11d (las hojas de los PJ del desarrollador).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { Menu } from "obsidian";
import { createFormKit, fitGrowTexts, Obj } from "../src/statblock/formKit";
import { setLocale, t } from "./helpers";

setLocale("es");

// Las ayudas de Obsidian que usan las piezas del kit y no trae `jsdom-dom.ts`.
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
// Un ResizeObserver que se puede disparar a mano.
const observers: (() => void)[] = [];
(globalThis as Record<string, unknown>).ResizeObserver = class {
	constructor(private cb: () => void) {}
	observe(): void { observers.push(this.cb); }
	disconnect(): void {}
};

const kitFor = (links = false) => {
	const container = dom.window.document.body.createDiv();
	const kit = createFormKit<[]>({
		app: {} as never,
		container,
		changed: () => {},
		rerender: () => {},
		openSections: new Map(),
		compute: () => [],
		linkName: true,
		...(links ? { links: { plugin: {} as never, file: () => null, draft: () => ({}) } } : {}),
	});
	return { kit, container };
};

// ---------- Puntos 2, 14 y 19: los saltos del formulario ----------
{
	const { kit, container } = kitFor();
	const a = kit.growText(container, { text: "uno" }, "text");
	const b = kit.growText(container, { text: "dos" }, "text");
	// jsdom no mide: cada campo dice su alto con `scrollHeight` (y sin bordes).
	Object.defineProperty(a, "scrollHeight", { value: 60 });
	Object.defineProperty(b, "scrollHeight", { value: 30 });
	fitGrowTexts(container);
	t("los campos que crecen, a su alto de una vez, al dibujar el formulario", [a.style.height, b.style.height], ["60px", "30px"]);
	const view = readFileSync("src/statblock/NoteFormView.ts", "utf8");
	t("y antes de devolver el desplazamiento", /this\.buildForm\(\);\s*back\(\);\s*\/\/[^\n]*\n\s*fitGrowTexts\(this\.formEl\);\s*restoreScroll\(\);/.test(view), true);
}
{
	// Un cuadro de texto al que se le cambió el alto a mano lo conserva al volver a dibujar el formulario.
	const { kit, container } = kitFor();
	const obj: Obj = { text: "Hola" };
	observers.length = 0;
	const first = kit.textarea(container, obj, "text");
	first.setCssStyles({ height: "180px" }); // como el navegador al arrastrar su esquina
	for (const o of observers) o();
	container.empty();
	const again = kit.textarea(container, obj, "text");
	const other = kit.textarea(container, { text: "Otro" }, "text");
	t("el alto cambiado a mano se queda al redibujar (y solo en su campo)", [again.style.height, other.style.height], ["180px", ""]);
}
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("al elegir dote en «Origen», el cursor va a su nombre", [form.includes('if (v === "feat") stash(e).focusOriginFeat = true;'), /if \(st\.focusOriginFeat\) \{\s*delete st\.focusOriginFeat;\s*window\.setTimeout\(\(\) => name\.focus/.test(form)], [true, true]);
}

// ---------- Punto 3: la ★ no ensancha la fila ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	const render = readFileSync("src/statblock/render.ts", "utf8");
	t("todas las marcas, en una caja fija", css.includes(".strakes-stat-mark-symbol {\n\tfont-style: normal;\n\tfont-weight: var(--font-normal);\n\tdisplay: inline-flex;"), true);
	t("unidas a su nombre sin espacio (U+2060)", [render.includes('const MARK_JOINER = "\\u2060";'), render.includes('el.prepend(sym, "\\u00a0")')], [true, false]);
}

// ---------- Punto 9: las casillas de la fila de datos, del tamaño de siempre ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	t("sin el tamaño propio con «Texto grande»", css.includes(".strakes-stat-bignum-value.strakes-stat-as-large.is-boxes .strakes-stat-box"), false);
}

// ---------- Punto 16: sin guarida en un PJ ----------
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("«En guarida» no sale en un PJ (en los bloques de conjuros y en las entradas)", (form.match(/lair: draft\.lair === true && !pc/g) ?? []).length, 2);
}

// ---------- Punto 17: el clic derecho en el texto de una opción ----------
{
	const { kit, container } = kitFor(true);
	const el = kit.growText(container, { text: "Derribas a la criatura" }, "text", "", true);
	el.setSelectionRange(0, 8);
	Menu.last = null;
	const evt = new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
	el.dispatchEvent(evt);
	const titles = Menu.last ? (Menu.last as Menu & { items: { title: string }[] }).items.map((i) => i.title) : null;
	t("con enlaces: su menú (Resaltar, Enlazar como… y Nombre)", [evt.defaultPrevented, titles?.[0], titles?.includes("Nombre de la criatura")], [true, "Resaltar", true]);
	const plain = kitFor().kit.growText(container, { text: "x" }, "text");
	const evt2 = new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
	plain.dispatchEvent(evt2);
	t("sin enlaces, el del sistema", evt2.defaultPrevented, false);
}
