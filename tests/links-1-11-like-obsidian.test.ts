// 1.11: los enlaces, como los de Obsidian. Qué hace cada uso (clic, botón central, clic derecho) con lo que existe y con lo
// roto, sin fichas fijadas repetidas, los `[[enlaces]]` de los textos fuera de las notas y el clic central en los mapas.
import { dom } from "./jsdom-dom";
import { Component, Keymap, MarkdownRenderer } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { ConditionModal } from "../src/initiative/conditionUi";
import { createLinkEl, refreshBrokenLinks } from "../src/links/linkify";
import { followNoteLinks, linkMenuOf, markBrokenNoteLinks } from "../src/links/noteLinks";
import { onMiddleClick } from "../src/map/hover";
import { ArmorModal, RuleModal, WeaponModal } from "../src/statblock/equipmentUi";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const doc = dom.window.document;
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.setCssStyles = function (this: HTMLElement, x: AnyObj) { Object.assign(this.style, x); };
P.setCssProps = function (this: HTMLElement, x: AnyObj) { for (const k in x) this.style.setProperty(k, x[k]); };
for (const k of ["load", "unload", "registerDomEvent", "register", "registerEvent"]) (Component.prototype as AnyObj)[k] ??= () => {};
(MarkdownRenderer as AnyObj).render = async () => {};
P.instanceOf = function (this: object, c: any) { return this instanceof c; };
Object.defineProperty(P, "doc", { configurable: true, get(this: HTMLElement) { return this.ownerDocument; } });
const span = (o: { cls: string[] }) => Object.assign(doc.createElement("span"), { className: o.cls.join(" ") });
Object.assign(dom.window, { createEl: () => null, createSpan: span });
(globalThis as AnyObj).NodeFilter = (dom.window as AnyObj).NodeFilter;
// Como Obsidian: el botón central y Ctrl, otra pestaña; con Alt, una división.
(Keymap as AnyObj).isModEvent = (e: MouseEvent) => (e.ctrlKey || e.button === 1 ? (e.altKey ? "split" : "tab") : false);

(Keymap as AnyObj).isModifier = (e: MouseEvent) => e.ctrlKey;

let did: unknown[] = [];
let activeView = "markdown";
const notes: AnyObj = { Goblin: { path: "Goblin.md" }, Volar: { path: "Volar.md" } };
const app: AnyObj = {
	workspace: {
		getMostRecentLeaf: () => ({ view: { getViewType: () => activeView } }),
		getLeaf: (w: unknown) => ({ openFile: async (f: AnyObj) => void did.push(["nota", f.path, w]) }),
		openLinkText: async (l: string, from: string, w: unknown) => void did.push(["enlace", l, from, w]),
		handleLinkContextMenu: (_: unknown, l: string, from: string) => (did.push(["menú", l, from]), true),
		trigger: (name: string, o: AnyObj) => did.push([name, o.linktext, o.sourcePath, o.source]),
	},
	metadataCache: { fileToLinktext: (f: AnyObj) => f.path.replace(".md", ""), getFirstLinkpathDest: (p: string) => notes[p] ?? null },
};
const settings: AnyObj = structuredClone(DEFAULT_SETTINGS);
const plugin: AnyObj = { app, settings, spells: { find: (n: string) => notes[n] ?? null }, creatures: { find: (n: string) => notes[n] ?? null } };
for (const [kind, M] of [["condición", ConditionModal], ["arma", WeaponModal], ["armadura", ArmorModal], ["regla", RuleModal]] as const)
	(M.prototype as AnyObj).open = function (this: AnyObj) { did.push([kind, this.draft?.name ?? this.name]); };

const link = (kind: string, name: string, host: HTMLElement = doc.body) => {
	const el = createLinkEl(plugin as never, { kind, name, display: name, raw: "" } as never, doc);
	host.appendChild(el);
	return el;
};
const host = (cls: string) => {
	const el = doc.createElement("div");
	el.className = cls;
	return doc.body.appendChild(el);
};
const fire = (el: Element, type: string, o: AnyObj = {}) => {
	const ev = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, ...o });
	el.dispatchEvent(ev);
	return ev;
};
/** Lo que hace cada uso, en orden: clic, Ctrl+clic, botón central, Ctrl+Alt+clic. */
const uses = (el: Element) => {
	did = [];
	fire(el, "click");
	fire(el, "click", { ctrlKey: true });
	fire(el, "auxclick", { button: 1 });
	fire(el, "auxclick", { button: 2 }); // el derecho no cuenta
	fire(el, "click", { ctrlKey: true, altKey: true });
	return did;
};
const label = (el: Element) => (fire(el, "pointerover"), el.getAttribute("aria-label"));

// ---------- Existe ----------
for (const [kind, name] of [["creature", "Goblin"], ["spell", "Volar"]]) {
	const all = (...w: unknown[]) => w.map((x) => ["nota", `${name}.md`, x]);
	t(`${kind}: abre su nota`, uses(link(kind, name)), all(false, "tab", "tab", "split"));
	t(`${kind}: desde una vista previa, nunca encima`, uses(link(kind, name, host("strakes-sb-preview"))), all("tab", "tab", "tab", "split"));
	activeView = "strakes-spell-editor";
	t(`${kind}: con un formulario activo, tampoco`, uses(link(kind, name)), all("tab", "tab", "tab", "split"));
	activeView = "markdown";
}
{
	did = [];
	const ev = fire(link("spell", "Volar"), "contextmenu");
	t("Clic derecho: el menú de Obsidian", [did, ev.defaultPrevented], [[["menú", "Volar", ""]], true]);
	did = [];
	const inMenu = fire(link("spell", "Volar", host("has-mark-menu")), "contextmenu");
	t("Con menú propio (preparar): lo pone ese menú", [did, inMenu.defaultPrevented, typeof linkMenuOf(inMenu)], [[], false, "function"]);
	linkMenuOf(inMenu)!({} as never);
	t("Detrás de lo suyo", did, [["menú", "Volar", ""]]);
	did = [];
	fire(link("condition", "Derribado"), "contextmenu");
	t("Una condición no tiene menú", did, []);
}

// ---------- Roto ----------
for (const [kind, what, text] of [
	["condition", "condición", "Crear la condición «Nada»"],
	["weapon", "arma", "Crear el arma «Nada»"],
	["armor", "armadura", "Crear la armadura «Nada»"],
	["mastery", "regla", "Crear la maestría «Nada»"],
	["property", "regla", "Crear la propiedad «Nada»"],
]) {
	const el = link(kind, "Nada");
	t(`${kind} rota: dice lo que hará y abre su diálogo con el nombre`, [label(el), uses(el)], [text, Array(4).fill([what, "Nada"])]);
}
for (const cls of ["strakes-player", "strakes-tpl-preview"]) {
	const el = link("condition", "Nada", host(cls));
	t(`Rota en ${cls}: nada`, [label(el), uses(el)], ["No se encontró «Nada»", []]);
}
t("En la pantalla de jugadores, lo que existe tampoco hace nada", uses(link("creature", "Goblin", host("strakes-player"))), []);
{
	const el = link("condition", "Mareado");
	const broken = el.classList.contains("is-unresolved");
	settings.customConditions = [{ id: "custom-1", name: "Mareado", description: "", icon: "", color: "#fff" }];
	refreshBrokenLinks(plugin as never);
	t("Al crear la condición, deja de verse rota", [broken, el.classList.contains("is-unresolved")], [true, false]);
}

// ---------- Los `[[enlaces]]` de los textos ----------
{
	const root = host("ficha");
	root.innerHTML = `<p><a class="internal-link" data-href="Goblin">G</a> <a class="internal-link" data-href="Nadie#Uno">N</a> <a class="internal-link" data-href="#Aquí">A</a> <a href="https://x.y">x</a></p><div class="markdown-embed"><a class="internal-link" data-href="Goblin">E</a></div>`;
	followNoteLinks(app as never, root, () => "Hoja.md");
	const [goblin, nadie, aqui, web, embed] = Array.from(root.querySelectorAll("a"));
	const all = (l: string, ...w: unknown[]) => w.map((x) => ["enlace", l, "Hoja.md", x]);
	t("Se abren como en una nota", uses(goblin), all("Goblin", false, "tab", "tab", "split"));
	t("Rotos: también (Obsidian los crea)", uses(nadie).slice(0, 1), all("Nadie#Uno", false));
	web.addEventListener("click", (e) => e.preventDefault());
	t("Los de fuera y los de una nota incrustada, no los lleva", [uses(web), uses(embed)], [[], []]);
	did = [];
	fire(goblin, "mouseover");
	fire(goblin, "contextmenu");
	t("Vista previa y menú de Obsidian", did, [["hover-link", "Goblin", "Hoja.md", "preview"], ["menú", "Goblin", "Hoja.md"]]);
	markBrokenNoteLinks(app as never, root, "Hoja.md");
	t("Los rotos se ven rotos", [goblin, nadie, aqui].map((a) => a.classList.contains("is-unresolved")), [false, true, false]);
	goblin.addEventListener("click", (e) => e.preventDefault());
	did = [];
	fire(goblin, "click");
	t("Si otro ya lo atendió, no se repite", did, []);
}

// ---------- El clic central en un mapa ----------
{
	const el = host("marcador");
	let add = () => {};
	let n = 0;
	onMiddleClick({ on: (_: string, f: () => void) => (add = f), getElement: () => el } as never, () => n++);
	add();
	add(); // al volver a ponerse en el mapa, una sola vez
	const press = (button: number, to: number) => {
		fire(el, "mousedown", { button, clientX: 10, clientY: 10 });
		fire(el, "auxclick", { button, clientX: to, clientY: 10 });
		return n;
	};
	t("Central: una vez; el derecho o arrastrando, no", [press(1, 12), press(2, 10), press(1, 60)], [1, 1, 1]);
}

// ---------- Fichas fijadas, sin repetir ----------
{
	const cards = () => doc.querySelectorAll(".strakes-link-popover");
	const prone = link("condition", "Derribado");
	fire(prone, "click");
	t("Clic: su ficha, fijada", [cards().length, cards()[0]?.classList.contains("is-pinned")], [1, true]);
	fire(prone, "click");
	fire(link("condition", "Prone"), "auxclick", { button: 1 });
	t("Otra vez, o con su nombre en inglés: la misma, resaltada", [cards().length, cards()[0].classList.contains("strakes-sb-flash")], [1, true]);
	const first = cards()[0];
	fire(link("condition", "Cegado"), "click");
	fire(prone, "click");
	t("Otra condición, otra ficha; la que se vuelve a pedir, delante", [cards().length, cards()[1] === first], [2, true]);
	fire(link("condition", "Stunned"), "mouseenter", { ctrlKey: true });
	const hovering = () => [...cards()].filter((c) => !c.classList.contains("is-pinned")).length;
	const before = [cards().length, hovering()];
	fire(link("condition", "Stunned"), "click");
	t("Si está abierta sin fijar, se fija", [before, cards().length, hovering()], [[3, 1], 3, 0]);
}
