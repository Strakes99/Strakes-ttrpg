// 1.11, paso 1c: los textos. Rodear lo seleccionado al escribir un signo (5.12), enlaces a notas en el «Origen mágico» (5.14)
// y formato en el «Efecto breve» y el «Desencadenante» (5.15).
import { dom } from "./jsdom-dom";
import * as obsidian from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { attachWrap, wrapEdit, wrappedTags } from "../src/links/wrapSelection";
import { attachLinkSuggest, TextareaSuggestSource } from "../src/links/textareaSuggest";
import { readSpell, Spell } from "../src/spells/data";
import { buildSpellForm, SpellFormContext } from "../src/spells/form";
import { spellLayout, spellRowFor, spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { Obj } from "../src/statblock/formKit";
import { linkedOptions } from "../src/statblock/formShared";
import { inlineOnly } from "../src/statblock/highlight";
import { LabelValue, statblockLayout } from "../src/statblock/layout";
import { renderStatblock } from "../src/statblock/render";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, StatblockTemplate } from "../src/statblock/template";
import { DEFAULT_SETTINGS } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const win = dom.window;
const P = win.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
P.instanceOf = function (this: HTMLElement, c: new () => unknown) { return this instanceof c; };
P.scrollIntoView = () => {};
for (const [k, v] of [["doc", () => win.document], ["win", () => win]] as const) if (!(k in P)) Object.defineProperty(P, k, { get: v });
(globalThis as Record<string, unknown>).ResizeObserver = class { observe(): void {} disconnect(): void {} };
(globalThis as Record<string, unknown>).Event = win.Event;

const type = (el: HTMLElement, data: string, composing = false) => el.dispatchEvent(new win.InputEvent("beforeinput", { inputType: "insertText", data, isComposing: composing, cancelable: true }));
const area = (value: string, a: number, b: number) => {
	const el = win.document.body.appendChild(win.document.createElement("textarea"));
	el.value = value;
	el.setSelectionRange(a, b);
	return el;
};
const state = (el: HTMLTextAreaElement) => `${el.value.slice(0, el.selectionStart)}‹${el.value.slice(el.selectionStart, el.selectionEnd)}›${el.value.slice(el.selectionEnd)}`;

// ---------- 5.12 ----------
{
	const wrap = (sign: string) => wrapEdit("el fuego", 3, 8, sign)?.insert;
	t("Rodear: cada signo con el suyo", ["*", "_", "`", "(", "[", "{", "'", '"', "=", "~", "-"].map(wrap), ["*fuego*", "_fuego_", "`fuego`", "(fuego)", "[fuego]", "{fuego}", "'fuego'", '"fuego"', "=fuego=", "~fuego~", "-fuego-"]);
	t("Lo demás, sin selección o la «@» sin llaves: como siempre", [wrap("a"), wrap(")"), wrap("@"), wrap("constructor"), wrapEdit("el fuego", 3, 3, "*")], [undefined, undefined, undefined, undefined, null]);

	const el = area("el fuego quema", 3, 8);
	attachWrap(el);
	let inputs = 0;
	el.addEventListener("input", () => inputs++);
	const allowed = type(el, "*");
	const once = state(el);
	type(el, "*");
	t("Sigue seleccionado: dos veces, dos signos; el campo se entera", [allowed, once, state(el), inputs], [false, "el *‹fuego›* quema", "el **‹fuego›** quema", 2]);
	t("Con un método de entrada, nada", [type(el, "*", true), state(el)], [true, "el **‹fuego›** quema"]);

	// Con el deshacer del navegador, si lo hay.
	const commands: unknown[] = [];
	const doc = win.document as unknown as { execCommand?: unknown };
	const was = doc.execCommand;
	doc.execCommand = (...a: unknown[]) => (commands.push(a), true);
	type(el, "=");
	doc.execCommand = was;
	t("Se escribe con «insertText», para que Ctrl+Z lo deshaga", commands, [["insertText", false, "=fuego="]]);
}

// «{» y «@» con texto seleccionado: la lista de tipos y {@spell fuego}.
const tagTest = (async () => {
	const el = area("el fuego quema", 3, 8);
	const plugin = { app: { vault: { getMarkdownFiles: () => [], cachedRead: async () => "" }, metadataCache: {} }, settings: { ...DEFAULT_SETTINGS }, spells: { notes: () => [] }, tagIndex: { all: async () => new Map(), usesOf: () => [] } };
	attachLinkSuggest(el, { plugin, file: () => null, draft: () => ({}) } as unknown as TextareaSuggestSource);
	attachWrap(el);
	type(el, "{");
	const braces = state(el);
	type(el, "@");
	await new Promise((r) => setTimeout(r, 0));
	const kinds = win.document.querySelectorAll(".strakes-textarea-suggest .suggestion-item").length;
	t("«{» y «@»: el cursor tras la «@» y la lista de tipos", [braces, state(el), kinds > 0], ["el {‹fuego›} quema", "el {@‹› fuego} quema", true]);
	(win.document.querySelector(".strakes-textarea-suggest .suggestion-item") as HTMLElement | null)?.click();
	t("Al elegir el tipo, la marca con el texto y el cursor detrás", [state(el), wrappedTags.has(el)], ["el {@spell fuego‹›} quema", false]);
})();

// ---------- 5.14 ----------
{
	const o = (value: string) => ({ value, label: value });
	t("Orígenes: por su nombre; si hay enlace, solo él", linkedOptions([o("Arcana"), o("Magia Primal"), o("[[Reglas/Magia Primal]]"), o("[[Zeta|Alfa]]")]), [
		{ value: "[[Zeta|Alfa]]", label: "Alfa" }, { value: "Arcana", label: "Arcana" }, { value: "[[Reglas/Magia Primal]]", label: "Magia Primal" },
	]);
}
{
	const file = { path: "Reglas/Magia Primal.md", basename: "Magia Primal", parent: { path: "Reglas", isRoot: () => false } };
	const other = { path: "Otro.md", basename: "Otro", parent: null };
	const app = { vault: { getMarkdownFiles: () => [file, other] }, metadataCache: { fileToLinktext: (f: { basename: string }) => f.basename, getFileCache: (f: unknown) => (f === other ? { frontmatter: { spell: "dnd5e-2024", origin: ["[[Magia Divina]]", "Magia Arcana"] } } : null) } };
	const draft: Obj = { spell: "dnd5e-2024", origin: ["[[Reglas/Druidas|Druidas]]"], trigger: "x", short_effect: "y", casting_time: { unit: "reaction" } };
	const container = win.document.body.appendChild(win.document.createElement("div"));
	const created: { input: HTMLInputElement; getSuggestions(q: string): { value: string; label: string }[]; selectSuggestion(o: unknown): void }[] = [];
	const Base = obsidian.AbstractInputSuggest as unknown as { last: unknown };
	let last: unknown = Base.last;
	Object.defineProperty(Base, "last", { configurable: true, get: () => last, set: (v) => { last = v; created.push(v as never); } });
	buildSpellForm(container, { plugin: { app, settings: { ...DEFAULT_SETTINGS, statblockFormShowAll: true } }, draft, file: null, fallbackName: "X", openSections: new Map(), changed: () => {}, rerender: () => {} } as unknown as SpellFormContext);
	const input = container.querySelector<HTMLInputElement>('[data-sb-target="origin"] .strakes-sb-tag-input');
	const suggest = created.find((x) => x.input === input);
	const chips = () => Array.from(container.querySelectorAll('[data-sb-target="origin"] .strakes-sb-tag')).map((x) => x.textContent);
	t("Origen mágico: la etiqueta, sin corchetes", chips(), ["Druidas"]);
	t("Sugiere los usados por su nombre", suggest?.getSuggestions("magia").map((x) => x.label), ["Magia Arcana", "Magia Divina"]);
	if (input && suggest) {
		input.value = "[[pri";
		const [note] = suggest.getSuggestions("[[pri");
		suggest.selectSuggestion(note);
		t("«[[»: la nota elegida se añade directamente", [note.value, input.value, draft.origin, chips()], ["[[Magia Primal]]", "", ["[[Reglas/Druidas|Druidas]]", "[[Magia Primal]]"], ["Druidas", "Magia Primal"]]);
		input.value = "magia divina";
		input.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
		input.value = "Texto suelto";
		input.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
		t("Escrito el nombre de uno usado como enlace, el enlace; lo demás, tal cual", (draft.origin as string[]).slice(2), ["[[Magia Divina]]", "Texto suelto"]);
	}
	const tools = (target: string) => container.querySelectorAll(`[data-sb-target="${target}"] .strakes-sb-textarea-tools button`).length;
	t("Botones de resaltar, atenuar y enlazar en los dos textos", [tools("trigger"), tools("shortEffect")], [3, 3]);
	// Los botones escriben con «insertText», para que Ctrl+Z lo deshaga; lo cambiado queda seleccionado.
	const el = container.querySelector<HTMLTextAreaElement>('[data-sb-target="trigger"] textarea');
	const button = container.querySelector<HTMLElement>('[data-sb-target="trigger"] .strakes-sb-textarea-tools button');
	// Detrás de la prueba de la lista: el foco la cerraría.
	if (el && button) void tagTest.then(() => {
		const commands: unknown[] = [];
		const doc = win.document as unknown as { execCommand?: unknown };
		el.value = "si te golpean";
		el.setSelectionRange(6, 13);
		doc.execCommand = (_c: string, _u: boolean, text: string) => {
			commands.push([text, win.document.activeElement === el]);
			el.setRangeText(text, el.selectionStart, el.selectionEnd, "end");
			el.dispatchEvent(new win.Event("input"));
			return true;
		};
		button.click();
		delete doc.execCommand;
		t("Resaltar con el botón", [commands, state(el), draft.trigger], [[["==golpean==", true]], "si te ‹==golpean==›", "si te ==golpean=="]);
	});
}

// ---------- 5.15 ----------
t("Formato de una línea: sin listas, títulos, citas ni rayas", ["- a", "# a", "> a", "1. a", "---", "a\n b", "**a** y *b*", "--a--", "+2 a la CA", "1.5 m"].map(inlineOnly), ["\\- a", "\\# a", "\\> a", "1\\. a", "\\---", "a b", "**a** y *b*", "--a--", "+2 a la CA", "1.5 m"]);

const catalog = { customConditions: [], conditionOverrides: {} };
const [T2024] = builtinSpellTemplates();
const sp = (fm: Obj): Spell => readSpell({ spell: "dnd5e-2024", level: 1, ...fm }, "X");
{
	const v = (fm: Obj, field: string, extra: Obj = {}) => {
		const x = (spellValues(sp(fm), { template: { ...T2024, blocks: [{ type: "property", field, ...extra }] } as unknown as StatblockTemplate, catalog }) as Record<string, LabelValue | undefined>)[field];
		return [x?.value, x?.markdown];
	};
	const fm = { casting_time: { unit: "reaction" }, trigger: "cuando te *golpean*", short_effect: "**+5** a la CA" };
	t("Solo su final lleva formato", [v(fm, "castingTime"), v(fm, "castingTime", { withTrigger: false }), v(fm, "trigger"), v(fm, "shortEffect"), v(fm, "level")], [
		["Reacción, cuando te *golpean*", "cuando te *golpean*"], ["Reacción", undefined], ["cuando te *golpean*", "cuando te *golpean*"], ["**+5** a la CA", "**+5** a la CA"], ["1", undefined],
	]);
}
// El dibujo, con un Markdown de mentira (negrita, cursiva y resaltado).
void (async () => {
	(obsidian.MarkdownRenderer as unknown as { render: unknown }).render = async (_a: unknown, text: string, el: HTMLElement) => {
		await Promise.resolve();
		const p = win.document.createElement("p");
		p.innerHTML = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/==(.+?)==/g, "<mark>$1</mark>");
		el.appendChild(p);
	};
	const note = sp({ casting_time: { unit: "reaction" }, trigger: "si te *golpean*", short_effect: "**+5** CA, ==2d6 de fuego== y --poco--" });
	const draw = async (layout: Parameters<typeof renderStatblock>[2]) => {
		const parent = win.document.createElement("div");
		await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
		return parent;
	};
	const blocks = [{ type: "property", field: "castingTime" }, { type: "property", field: "shortEffect", style: "large" }] as unknown as StatblockTemplate["blocks"];
	const own = await draw(spellLayout(note, { template: { ...T2024, blocks }, catalog }));
	t("En la ficha: el desencadenante y el efecto breve, con formato y sin párrafos", [own.querySelector("em")?.textContent, own.querySelector("strong")?.textContent, own.querySelector(".strakes-stat-hl")?.className, own.querySelector(".strakes-stat-dim")?.textContent, own.querySelectorAll("p").length, /Reacción, si te golpean/.test(own.textContent ?? "")], ["golpean", "+5", "strakes-stat-hl strakes-dmg is-fire", "poco", 0, true]);
	const spellcasting = [{ name: "C", ability: "int", levels: [{ level: 1, spells: ["{@spell X}"] }] }];
	const table = await draw(statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", spellcasting }, "M"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "spellTable" }] as StatblockTemplate["blocks"] }, catalog, spellRow: spellRowFor({ read: () => note }, catalog) }));
	const td = table.querySelector("td.is-effect");
	t("En la tabla de conjuros, también", [td?.querySelector("strong")?.textContent, td?.textContent, td?.querySelectorAll("p").length], ["+5", "+5 CA, 2d6 de fuego y poco", 0]);
})();
