// Un DOM de jsdom con las ayudas de Obsidian que usa el dibujo de los statblocks (las mismas que
// `statblock-template-blocks.test.ts`), para los tests que dibujan. Se importa antes que `render.ts`.
import { MarkdownRenderer } from "obsidian";

type JsdomModule = { JSDOM: new (html: string) => { window: Window & typeof globalThis } };
const { JSDOM } = require("jsdom") as JsdomModule;
export const dom = new JSDOM("<!doctype html><html><body></body></html>");
for (const k of ["window", "document", "HTMLElement", "Node"] as const)
	Object.defineProperty(globalThis, k, { value: (dom.window as unknown as Record<string, unknown>)[k], configurable: true, writable: true });

// Las ayudas de Obsidian para el DOM que usa el dibujo.
type Opts = string | { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
const withOpts = <E extends HTMLElement>(el: E, o?: Opts): E => {
	const x = typeof o === "string" ? { cls: o } : (o ?? {});
	if (x.cls) el.className = x.cls;
	if (x.text !== undefined) el.textContent = x.text;
	if (x.type) el.setAttribute("type", x.type);
	for (const [k, v] of Object.entries(x.attr ?? {})) el.setAttribute(k, v);
	if (o && typeof o === "object" && "value" in o) (el as HTMLInputElement).value = String((o as { value?: unknown }).value ?? "");
	return el;
};
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.createEl = function (this: HTMLElement, tag: string, o?: Opts) {
	return this.appendChild(withOpts(dom.window.document.createElement(tag), o));
};
P.createDiv = function (this: HTMLElement & { createEl: (t: string, o?: Opts) => HTMLElement }, o?: Opts) {
	return this.createEl("div", o);
};
P.createSpan = function (this: HTMLElement & { createEl: (t: string, o?: Opts) => HTMLElement }, o?: Opts) {
	return this.createEl("span", o);
};
P.appendText = function (this: HTMLElement, text: string) {
	this.appendChild(dom.window.document.createTextNode(text));
};
P.setText = function (this: HTMLElement, text: string) {
	this.textContent = text;
};
P.setAttr = function (this: HTMLElement, k: string, v: string) {
	this.setAttribute(k, v);
};
P.addClass = function (this: HTMLElement, c: string) {
	this.classList.add(c);
};
P.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
	for (const [k, v] of Object.entries(props)) this.style.setProperty(k, v);
};
P.instanceOf ??= function (this: HTMLElement, type: new () => unknown) {
	return this instanceof type;
};
for (const [k, v] of Object.entries({ win: dom.window, doc: dom.window.document })) Object.defineProperty(P, k, { value: v, configurable: true, writable: true });
(globalThis as Record<string, unknown>).createSpan = (o?: Opts) => withOpts(dom.window.document.createElement("span"), o);
(globalThis as Record<string, unknown>).createDiv = (o?: Opts) => withOpts(dom.window.document.createElement("div"), o);
// El Markdown, como un párrafo con el texto tal cual.
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(withOpts(dom.window.document.createElement("p"), { text }));
	return Promise.resolve();
};
// Al pasar a otra ventana: `migrated` los llama.
export const migrated = new Map<HTMLElement, (win: Window) => void>();
(dom.window.HTMLElement.prototype as unknown as Record<string, unknown>).onWindowMigrated = function (this: HTMLElement, run: (win: Window) => void) {
	migrated.set(this, run);
	return () => migrated.delete(this);
};
// Lo que usan la barra y las opciones de los mapas (1.12, paso 3b).
P.empty ??= function (this: HTMLElement) {
	this.replaceChildren();
};
P.removeClass ??= function (this: HTMLElement, c: string) {
	this.classList.remove(c);
};
P.removeClasses ??= function (this: HTMLElement, c: string[]) {
	this.classList.remove(...c);
};
// Lo que usan los títulos fijos (1.11, paso 2a).
(dom.window.HTMLElement.prototype as unknown as Record<string, unknown>).toggleClass ??= function (this: HTMLElement, c: string, on: boolean) {
	this.classList.toggle(c, on);
};
(globalThis as Record<string, unknown>).ResizeObserver ??= class {
	observe(): void {}
	disconnect(): void {}
};
