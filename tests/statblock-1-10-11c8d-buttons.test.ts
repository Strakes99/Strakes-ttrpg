// 1.10, paso 11c.8d («Resultado del 11d», Q1 y 2.3): los botones de resaltar y enlazar solo mientras se escribe, arriba
// (Q1); la × de las etiquetas, un botón (G3); los menús con iconos y bajo su botón, con `showMenu` en `ui/` (G4); y el
// foco visible de ✦ y ○ ● ★ (G13).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { Menu } from "obsidian";
import { createFormKit, Obj } from "../src/statblock/formKit";
import { setLocale, t } from "./helpers";

setLocale("es");

// Las ayudas de Obsidian que usan las piezas del kit y no trae `jsdom-dom.ts`.
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
Object.defineProperty(P, "doc", { get(this: HTMLElement) { return this.ownerDocument; } });
P.instanceOf = function (this: HTMLElement, c: new () => unknown) { return this instanceof c; };
(globalThis as Record<string, unknown>).ResizeObserver = class {
	observe(): void {}
	disconnect(): void {}
};
// El menú abierto bajo un botón (con el teclado): dónde.
let shownAt: { x: number; y: number } | null = null;
(Menu.prototype as unknown as { showAtPosition: (p: { x: number; y: number }) => void }).showAtPosition = function (this: Menu, p) {
	Menu.last = this;
	shownAt = p;
};

const kitFor = () => {
	const container = dom.window.document.body.createDiv();
	const kit = createFormKit<[]>({
		app: {} as never,
		container,
		changed: () => {},
		rerender: () => {},
		openSections: new Map(),
		compute: () => [],
		linkName: true,
		links: { plugin: {} as never, file: () => null, draft: () => ({}) },
	});
	return { kit, container };
};
const focus = (el: HTMLElement, type: "focusin" | "focusout", related: HTMLElement | null = null) =>
	el.dispatchEvent(new dom.window.FocusEvent(type, { bubbles: true, relatedTarget: related }));
const titles = () => (Menu.last ? (Menu.last as Menu & { items: { title: string }[] }).items.map((i) => i.title) : null);

// ---------- Q1: los botones, solo mientras se escribe, en la fila del nombre ----------
{
	const { kit, container } = kitFor();
	const el = kit.textarea(kit.field(container, "Descripción", "is-grow"), { text: "Hola" } as Obj, "text");
	const label = el.closest(".strakes-f-field")?.querySelector(".strakes-f-label");
	const tools = label?.querySelector(".strakes-sb-textarea-tools") as HTMLElement;
	t("cuadro de texto: los botones van en la fila de su nombre (sin envolverla)", [!!tools, label?.hasClass("strakes-f-text-head"), label?.firstChild?.textContent], [true, true, "Descripción"]);
	// Desde la versión 3 de la maqueta de las opciones, también «Atenuar» (`--texto--`).
	t("tres botones: resaltar, atenuar y enlazar", Array.from(tools.querySelectorAll("button")).map((b) => b.getAttribute("aria-label")), ["Resaltar el texto seleccionado", "Atenuar el texto seleccionado", "Enlazar el texto seleccionado…"]);
	t("sin foco, no se ven", tools.hasClass("is-shown"), false);
	focus(el, "focusin");
	t("al escribir en el campo, se ven", tools.hasClass("is-shown"), true);
	const link = tools.querySelectorAll("button")[2];
	focus(el, "focusout", link);
	t("al pasar a uno de sus botones (Mayús+Tab), siguen", tools.hasClass("is-shown"), true);
	focus(link, "focusin");
	focus(link, "focusout", container);
	t("al salir de ellos, se esconden", tools.hasClass("is-shown"), false);
	const down = new dom.window.MouseEvent("mousedown", { bubbles: true, cancelable: true });
	link.dispatchEvent(down);
	t("con el ratón, el foco se queda en el campo (no se esconden antes del clic)", down.defaultPrevented, true);
}
{
	// El menú del botón de enlazar: con el ratón, junto a él; con el teclado, bajo el botón (G4).
	const { kit, container } = kitFor();
	const el = kit.textarea(kit.field(container, "Texto", "is-grow"), {} as Obj, "text");
	const link = el.closest(".strakes-f-field")?.querySelectorAll(".strakes-sb-textarea-tools button")[2] as HTMLElement;
	Menu.last = null;
	shownAt = null;
	link.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
	t("enlazar: su menú, con «Nombre de la criatura» al final", titles()?.at(-1), "Nombre de la criatura");
	t("con el ratón, junto al ratón", shownAt, null);
	link.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
	t("con el teclado, bajo el botón", shownAt !== null, true);
	const evt = new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
	el.dispatchEvent(evt);
	t("y el clic derecho sigue", [evt.defaultPrevented, titles()?.[0]], [true, "Resaltar"]);
}
{
	// Los campos que crecen: con «buttons», los mismos botones (el mismo código); con `true`, solo `{@` y el clic derecho.
	const { kit, container } = kitFor();
	const el = kit.growText(kit.field(container, "Y además", "is-grow"), {} as Obj, "and", "", "buttons");
	const tools = el.closest(".strakes-f-field")?.querySelector(".strakes-f-label > .strakes-sb-textarea-tools") as HTMLElement | null;
	t("campo que crece con botones: en la fila de su nombre, escondidos", [!!tools, tools?.hasClass("is-shown"), tools?.querySelectorAll("button").length], [true, false, 3]);
	focus(el, "focusin");
	t("y se ven al escribir", tools?.hasClass("is-shown"), true);
	const plain = kit.growText(kit.field(container, "Especial", "is-grow"), {} as Obj, "text", "", true);
	t("sin botones (área «Especial»): ninguno", plain.closest(".strakes-f-field")?.querySelector(".strakes-sb-textarea-tools"), null);
	const evt = new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
	plain.dispatchEvent(evt);
	t("pero sí el clic derecho", evt.defaultPrevented, true);
	// Sin nombre encima (la columna de opciones): sobre la cabecera de la columna, uno por campo; solo el del que tiene el foco.
	const grid = container.createDiv("strakes-f-table");
	const head = grid.createDiv({ cls: "strakes-f-label", text: "Texto" });
	const a = kit.growText(grid, {} as Obj, "text", "", "buttons", head);
	kit.growText(grid, {} as Obj, "text", "", "buttons", head);
	const sets = head.querySelectorAll(".strakes-sb-textarea-tools");
	focus(a, "focusin");
	t("opciones: los botones, sobre la cabecera de su columna", [sets.length, sets[0].hasClass("is-shown"), sets[1].hasClass("is-shown")], [2, true, false]);
}
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("Q1.1–Q1.6: con botones", (form.match(/growText\([^\n]*"buttons"/g) ?? []).length, 6);
	// El área es una pieza común desde G5 (paso 11c.8d), en formArea.ts.
	// K2 de la revisión final del 11c: el área «Especial», sin enlaces (antes, `{@` y el clic derecho).
	t("K2: el área «Especial», sin enlaces", /shape === "special"\)[^\n]*growText\([^\n]*T\("spellForm\.areaSpecial"\)\) \}\);/.test(readFileSync("src/statblock/formArea.ts", "utf8")), true);
	t("A2: los de las opciones, en una barrita sobre el campo", form.includes('growText(grid, x, "text", "", "buttons", "float", true);'), true);
}

// ---------- G3: la × de las etiquetas, un botón ----------
{
	const { kit, container } = kitFor();
	const obj: Obj = { languages: ["Común", "Élfico"] };
	kit.tags(container, obj, "languages");
	const rm = container.querySelector(".strakes-sb-tag-remove") as HTMLElement;
	t("un botón `clickable-icon`, «Quitar»", [rm.tagName, rm.hasClass("clickable-icon"), rm.getAttribute("aria-label")], ["BUTTON", true, "Quitar"]);
	rm.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
	t("y quita la suya", obj.languages, ["Élfico"]);
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("la Recuperación usa la misma ×", [form.includes("tagRemove(chip, () => {"), form.includes('chip.createSpan({ cls: "strakes-sb-tag-remove"')], [true, false]);
}

// ---------- G4: el menú «Añadir…» de la Recuperación, con iconos y bajo su botón; `showMenu`, en `ui/` ----------
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("un icono por elemento", form.includes('typeof v === "number" ? "dice-6" : v === "day" ? "sun" : v === "round" ? "timer" : v === "will" ? "infinity" : v.startsWith("short") ? "coffee" : "bed"'), true);
	t("con `setIcon` en cada uno y `showMenu`", [form.includes(".setIcon(recoveryIcon(v))"), form.includes("showMenu(menu, ev);"), form.includes("menu.showAtMouseEvent(ev)")], [true, true, false]);
	const editor = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	t("el editor usa el de `ui/menu.ts`", [editor.includes('import { showMenu } from "../ui/menu";'), editor.includes("function showMenu(")], [true, false]);
	const kit = readFileSync("src/statblock/formKit.ts", "utf8");
	t("sin el menú de clic derecho de ○ ● ★", [kit.includes("mark.menu"), kit.includes("openMenu")], [false, false]);
}

// ---------- G13: ✦ y ○ ● ★, con el foco visible ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	t("su foco visible, como las marcas de la hoja", /\.strakes-sb-tag > button\.strakes-sb-tag-flag:focus-visible \{\s*outline: none;\s*box-shadow: 0 0 0 2px var\(--background-modifier-border-focus\);/.test(css), true);
}

// ---------- Pedido al probarlo: ○ ● ★ y ✦ siguen con el foco tras pulsarlos ----------
{
	const { kit, container } = kitFor();
	const obj: Obj = { spells: ["Escudo", "Luz"] };
	kit.tags(container, obj, "spells", {
		objects: {
			item: "spell",
			mark: {
				state: (x) => (typeof x === "object" && x !== null && (x as Obj).always ? { icon: "star", label: "Siempre", on: true } : typeof x === "object" && x !== null && (x as Obj).prepared ? { icon: "circle-dot", label: "Preparado", on: true } : { icon: "circle", label: "No", on: false }),
				click: (x, text) => (typeof x === "object" && x !== null && (x as Obj).prepared ? { spell: text, always: true } : { spell: text, prepared: true }),
			},
		},
	});
	const marks = () => Array.from(container.querySelectorAll(".strakes-sb-tag-flag")) as HTMLElement[];
	marks()[1].focus();
	marks()[1].click();
	t("○ → ●: el foco sigue en el de «Luz»", [dom.window.document.activeElement === marks()[1], marks()[1].getAttribute("aria-label")], [true, "Preparado"]);
	(dom.window.document.activeElement as HTMLElement).click();
	t("y otra vez, ● → ★, sin volver a navegar", [dom.window.document.activeElement === marks()[1], obj.spells], [true, ["Escudo", { spell: "Luz", always: true }]]);
	marks()[0].click();
	t("con el ratón (sin el foco en él), no se lo lleva", dom.window.document.activeElement === marks()[0], false);
}
