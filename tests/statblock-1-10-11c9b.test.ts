// 1.10, paso 11c.9, lo aprobado al probarlo (maqueta de las opciones en la hoja, versiones 2 y 3, 2026-12-23):
// - las casillas «Opciones en lista» / «Opciones sin elegir en lista» y «Opciones en tarjetas» / «Opciones sin elegir en
//   tarjetas»; el orden nuevo del editor (qué se ve, la forma de las elegidas y la de las sin elegir);
// - la ficha flotante del nombre de una opción que se ve sola (N1);
// - en los conjuros, «Conjuros en lista» y «Conjuros sin preparar en lista» (S1: el nivel delante del primero) y «Aparte»;
// - Intro en el texto de una opción y el texto atenuado a mano (`--texto--`, estilo «Atenuado»).
import { dom } from "./jsdom-dom";
import { readFileSync } from "fs";
import { Component, MarkdownRenderer, Setting } from "obsidian";
import { T, setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { renderEntries } from "../src/statblock/templateLook";
import { dimToHtml, toggleHighlight } from "../src/statblock/highlight";
import { LOOK_SELECTORS } from "../src/statblock/lookPick";
import { setLocale, t } from "./helpers";

const { renderStatblock, optionCardOf } = require("../src/statblock/render") as typeof import("../src/statblock/render");
const { linkifyElement } = require("../src/links/linkify") as typeof import("../src/links/linkify");
const { createFormKit } = require("../src/statblock/formKit") as typeof import("../src/statblock/formKit");

setLocale("es");
setTranslateContent(true);
// Las ayudas de Obsidian que usan `linkify` y las piezas del kit y no trae `jsdom-dom.ts` (como en los tests del 11c.8d).
(globalThis as { NodeFilter?: unknown }).NodeFilter ??= dom.window.NodeFilter;
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass ??= function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass ??= function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass ??= function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles ??= function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
if (!("doc" in P)) Object.defineProperty(P, "doc", { get(this: HTMLElement) { return this.ownerDocument; } });
(globalThis as Record<string, unknown>).ResizeObserver ??= class {
	observe(): void {}
	disconnect(): void {}
};

// El Markdown, a lo justo: los párrafos y `***nombre***`; lo demás, tal cual (también el HTML del atenuado).
const rendered: string[] = [];
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	rendered.push(text);
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		const html = block.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const note = {
	statblock: "dnd5e-2024",
	name: "Damien",
	pc: true,
	entries: [
		{
			kind: "traits",
			name: "Invocaciones",
			text: "Intro.",
			options: {
				title: "Invocaciones activas",
				max: 2,
				items: [
					{ name: "Pacto del Tomo", text: "Un libro.\n--Prerrequisito: nivel 1--" },
					{ name: "Descarga Agonizante", text: "Más daño.", chosen: true },
					{ name: "Armadura de Sombras", text: "Armadura." },
					{ name: "Sin texto", chosen: true },
				],
			},
		},
	],
};
const template = (extra: Partial<StatblockTemplate>) => ({ ...BUILTIN_TEMPLATE, ...extra, blocks: [{ type: "section", field: "traits" }] }) as StatblockTemplate;
const optionsOf = (extra: Partial<StatblockTemplate>) => statblockLayout(readStatblock(note, "Damien"), { template: template(extra), catalog }).sections.flatMap((s) => s.entries).find((e) => e.options)?.options;
async function draw(extra: Partial<StatblockTemplate>): Promise<HTMLElement> {
	const el = dom.window.document.createElement("div");
	dom.window.document.body.append(el);
	await renderStatblock({ workspace: { on: () => ({}) } } as never, el, statblockLayout(readStatblock(note, "Damien"), { template: template(extra), catalog }), "x.md", new Component() as never, 1);
	return el;
}
const clean = (s: string | null | undefined) => s?.replace(/[*○●\u2060]/g, "").trim();

void (async () => {
	// ---------- La plantilla ----------
	t(
		"las casillas nuevas: solo encendidas",
		[true, false, "x"].map((v) => {
			const n = normalizeTemplate({ name: "T", blocks: [], optionsCards: v, optionsUnchosenCards: v });
			return [n.optionsCards, n.optionsUnchosenCards];
		}),
		[
			[true, true],
			[undefined, undefined],
			[undefined, undefined],
		],
	);
	t(
		"las de los conjuros, en la sección",
		normalizeTemplate({ name: "T", blocks: [{ type: "section", field: "spellcasting", spellList: true, spellRestList: true }] }).blocks,
		[{ type: "section", field: "spellcasting", spellList: true, spellRestList: true }],
	);

	// ---------- La maqueta: en tarjetas ----------
	const cards = (extra: Partial<StatblockTemplate>) => {
		const o = optionsOf(extra);
		return [o?.cards ?? false, o?.unchosenCards ?? false];
	};
	t("«Opciones en tarjetas»: las elegidas y, «Como las elegidas», las sin elegir", cards({ optionsShow: "folded", optionsCards: true }), [true, true]);
	t("con «Solo los nombres», ninguna", cards({ optionsShow: "folded", optionsLook: "names", optionsCards: true }), [false, false]);
	t("las sin elegir «Plegadas», con su casilla", cards({ optionsShow: "folded", optionsUnchosen: "folded", optionsUnchosenCards: true }), [false, true]);
	t("las sin elegir «Plegadas», sin ella, no (aunque las elegidas sí)", cards({ optionsShow: "folded", optionsUnchosen: "folded", optionsCards: true }), [true, false]);
	t("las sin elegir «Solo los nombres», nunca", cards({ optionsShow: "folded", optionsUnchosen: "names", optionsCards: true, optionsUnchosenCards: true }), [true, false]);
	t("con «Ocultas», las sin elegir no cuentan", cards({ optionsCards: true }), [true, false]);

	// ---------- El dibujo: las tarjetas ----------
	{
		const el = await draw({ optionsShow: "folded", optionsCards: true, optionsUnchosen: "folded", optionsUnchosenCards: true });
		const wrap = el.querySelector(".strakes-stat-options");
		const chosen = [...(wrap?.querySelectorAll(":scope > .strakes-stat-option") ?? [])];
		t("desplegadas en tarjeta: un recuadro, con el nombre solo en su línea y el texto debajo", chosen.map((c) => [c.classList.contains("is-card"), clean(c.querySelector("p")?.textContent)]), [
			[true, "Descarga Agonizante"],
			[true, "Sin texto"],
		]);
		t("y el texto, aparte", chosen[0].querySelectorAll("p")[1]?.textContent, "Más daño.");
		const folded = [...(wrap?.querySelectorAll(".strakes-stat-options-rest details.strakes-stat-option") ?? [])];
		t("plegadas en tarjeta: una barra cada una", folded.map((d) => [d.classList.contains("is-card"), clean(d.querySelector("summary")?.textContent)]), [
			[true, "Pacto del Tomo"],
			[true, "Armadura de Sombras"],
		]);
		t("en tarjeta, sin ficha en el nombre (su texto ya se ve)", el.querySelectorAll(".strakes-stat-option-card").length, 0);
	}
	{
		const el = await draw({ optionsShow: "folded" });
		t("sin las casillas, como siempre", el.querySelectorAll(".is-card").length, 0);
	}

	// ---------- La ficha de los nombres (N1) ----------
	{
		const el = await draw({ optionsShow: "folded", optionsLook: "names", optionsUnchosen: "names" });
		const names = [...el.querySelectorAll(".strakes-stat-option-card")];
		t("«Solo los nombres»: el nombre abre su ficha; sin texto, no", names.map((n) => n.textContent), ["Descarga Agonizante", "Pacto del Tomo", "Armadura de Sombras"]);
		t("el nombre va aparte del símbolo (pulsar ○ sigue eligiendo)", names.every((n) => !n.querySelector(".strakes-stat-mark-symbol")), true);
		const card = optionCardOf(names[1] as HTMLElement);
		const body = dom.window.document.createElement("div");
		await card?.body(body);
		t("su ficha: el texto con su Markdown (y el atenuado)", [body.classList.contains("strakes-option-card"), body.querySelector(".strakes-stat-text")?.textContent?.includes("Un libro."), !!body.querySelector(".strakes-stat-dim")], [true, true, true]);
		const title = dom.window.document.createElement("span");
		await card?.title(title);
		t("y de título, el nombre", title.textContent, "Pacto del Tomo");
		// `linkify` la conecta: se alcanza con el teclado, como un botón; una sola vez aunque pase dos veces.
		linkifyElement({} as never, el);
		linkifyElement({} as never, el);
		t("linkify: con el teclado, como un botón", [names[0].getAttribute("tabindex"), names[0].getAttribute("role")], ["0", "button"]);
	}
	{
		const el = await draw({ optionsShow: "folded", optionsLook: "names", optionsList: true });
		t("«Opciones en lista»: también con ficha", [...el.querySelectorAll(".strakes-stat-options > .strakes-stat-option .strakes-stat-option-card")].map((n) => n.textContent), ["Descarga Agonizante"]);
	}
	{
		const el = await draw({ optionsShow: "folded" });
		t("«Desplegadas» y «Plegadas», sin ficha (se vería dos veces)", el.querySelectorAll(".strakes-stat-option-card").length, 0);
	}

	// ---------- Los conjuros en lista (S1) ----------
	const druid = {
		name: "Conjuros",
		ability: "wis",
		levels: [{ level: 1, slots: 2, spells: [{ spell: "{@spell Bendición}", prepared: true }, "{@spell Enredar}", "{@spell Curar Heridas}"] }],
	};
	const spellNote = { statblock: "dnd5e-2024", name: "X", pc: true, wis: 16, spellcasting: [druid] };
	const drawSpells = async (section: Record<string, unknown>) => {
		const parent = dom.window.document.createElement("div");
		const layout = statblockLayout(readStatblock(spellNote, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "spellcasting", ...section }] } as StatblockTemplate, catalog });
		await renderStatblock({ workspace: { on: () => ({}) } } as never, parent, layout, "x.md", new Component() as never, 1);
		return parent;
	};
	const level = (el: Element) => el.querySelector(".strakes-stat-spell-line:not(.strakes-stat-spell-rest *)");
	const items = (row: Element | null) => [...(row?.querySelectorAll(":scope > .strakes-stat-spell-list-item") ?? [])].map((i) => clean(i.textContent));
	{
		const row = level(await drawSpells({ spellList: true }));
		t("«Conjuros en lista»: el nivel delante del primero y cada conjuro en su línea", [row?.classList.contains("is-list"), clean(row?.querySelector(".strakes-stat-spell-list-label")?.textContent), items(row)], [true, "Nivel 1 (2 espacios):", ["{@spell Bendición}", "{@spell Enredar}", "{@spell Curar Heridas}"]]);
		t("sin comas entre ellos", row?.textContent?.includes(","), false);
	}
	t("sin la casilla, seguidos", level(await drawSpells({}))?.classList.contains("is-list"), false);
	{
		const el = await drawSpells({ spellLists: "folded", spellRestList: true });
		const rest = el.querySelector(".strakes-stat-spell-rest .strakes-stat-spell-line");
		t("«Conjuros sin preparar en lista»: los de aparte, en lista; los preparados, seguidos", [level(el)?.classList.contains("is-list"), rest?.classList.contains("is-list"), items(rest)], [false, true, ["{@spell Enredar}", "{@spell Curar Heridas}"]]);
	}
	t("«Conjuros sin preparar en lista» sin «Aparte»: nada", level(await drawSpells({ spellRestList: true }))?.classList.contains("is-list"), false);
	t("«Aparte» (antes «Aparte, plegados»)", T("templateEditor.opt.unpreparedApart"), "Aparte");

	// ---------- El editor de plantillas: el orden y las casillas ----------
	type Row = { name: string; el: HTMLElement; nameEl: HTMLElement };
	let rows: Row[] = [];
	Object.assign(Setting.prototype, {
		setName(this: { row: Row }, n: string) {
			this.row = { name: n, el: dom.window.document.createElement("div"), nameEl: dom.window.document.createElement("div") };
			rows.push(this.row);
			return this;
		},
		setDesc() {
			return this;
		},
		setHeading() {
			return this;
		},
		addToggle(this: object, build: (c: unknown) => void) {
			const c: Record<string, unknown> = { toggleEl: dom.window.document.createElement("div"), setValue: () => c, setDisabled: () => c, onChange: () => c };
			build(c);
			return this;
		},
		addDropdown(this: object, build: (c: unknown) => void) {
			const c: Record<string, unknown> = { addOption: () => c, setValue: () => c, setDisabled: () => c, onChange: () => c };
			build(c);
			return this;
		},
		addExtraButton() {
			return this;
		},
	});
	Object.defineProperty(Setting.prototype, "settingEl", { configurable: true, get: (function (this: { row: Row }) { return this.row.el; }) });
	Object.defineProperty(Setting.prototype, "nameEl", { configurable: true, get: (function (this: { row: Row }) { return this.row.nameEl; }) });
	const L = (k: string) => T(`templateEditor.look.${k}` as never);
	const editor = (extra: Record<string, unknown>) => {
		rows = [];
		renderEntries(dom.window.document.createElement("div"), normalizeTemplate({ name: "T", blocks: [], ...extra }) as StatblockTemplate, { app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, open: new Set() });
		const at = rows.findIndex((r) => r.name === L("optionsShow"));
		return rows.slice(at).map((r) => (r.el.classList.contains("strakes-tpl-sub") ? `  ${r.name}` : r.name));
	};
	t("orden: qué se ve, la forma y su casilla (con escalón)", editor({}), [L("optionsShow"), L("optionsLook"), `  ${L("optionsCards")}`]);
	t("con «Solo los nombres», «Opciones en lista»", editor({ optionsLook: "names" }), [L("optionsShow"), L("optionsLook"), `  ${L("optionsList")}`]);
	t(
		"aparte y plegadas: la forma de las sin elegir, sin escalón, y su casilla de tarjetas",
		editor({ optionsShow: "folded", optionsUnchosen: "folded" }),
		[L("optionsShow"), L("optionsLook"), `  ${L("optionsCards")}`, L("optionsUnchosen"), `  ${L("optionsUnchosenCards")}`],
	);
	t("aparte y solo los nombres: su casilla de lista", editor({ optionsShow: "folded", optionsUnchosen: "names" }).slice(-2), [L("optionsUnchosen"), `  ${L("optionsUnchosenList")}`]);
	t("con las demás y solo los nombres: sin casilla (manda la de las elegidas)", editor({ optionsShow: "all", optionsUnchosen: "names" }).slice(-1), [L("optionsUnchosen")]);
	t("los nombres", [L("optionsCards"), L("optionsUnchosenCards")], ["Opciones en tarjetas", "Opciones sin elegir en tarjetas"]);

	// ---------- El atenuado: la marca y su dibujo ----------
	t(
		"dimToHtml: pegado al texto, en una línea",
		["a --b-- c", "a -- b -- c", "|---|---|", "<!-- x -->", "5--6 y 7--8", "`a --b-- c`", "--Prerrequisito: nivel 5--"].map(dimToHtml),
		["a <span class=\"strakes-stat-dim\">b</span> c", "a -- b -- c", "|---|---|", "<!-- x -->", "5--6 y 7--8", "`a --b-- c`", "<span class=\"strakes-stat-dim\">Prerrequisito: nivel 5</span>"],
	);
	t("en la hoja, el Markdown recibe el atenuado en HTML", rendered.some((x) => x.includes("<span class=\"strakes-stat-dim\">Prerrequisito: nivel 1</span>")), true);
	t("atenuar lo seleccionado", toggleHighlight("Un libro nuevo", 3, 8, "--"), { from: 3, to: 8, insert: "--libro--" });
	t("y quitarlo", toggleHighlight("Un --libro-- nuevo", 5, 10, "--"), { from: 3, to: 12, insert: "libro" });
	t("resaltar sigue igual", toggleHighlight("Un libro", 3, 8), { from: 3, to: 8, insert: "==libro==" });
	t("el estilo «Atenuado» (antes «Recuperación y origen»)", [T("templateEditor.look.part.recovery"), LOOK_SELECTORS.find(([k]) => k === "recovery")?.[1].includes(".strakes-stat-dim")], ["Atenuado", true]);
	const css = readFileSync("src/styles.css", "utf8");
	t("con la letra de «Atenuado»", /\.strakes-stat-dim,\s*\.strakes-stat-recovery,/.test(css), true);

	// ---------- Intro en el texto de una opción ----------
	{
		const container = dom.window.document.body.createDiv();
		const kit = createFormKit<[]>({ app: {} as never, container, changed: () => {}, rerender: () => {}, openSections: new Map(), compute: () => [] });
		const obj: Record<string, unknown> = {};
		const multi = kit.growText(container, obj as never, "text", "", false, undefined, true);
		const enter = new dom.window.KeyboardEvent("keydown", { key: "Enter", cancelable: true });
		multi.dispatchEvent(enter);
		multi.value = "Uno\nDos";
		multi.dispatchEvent(new dom.window.Event("input"));
		t("con saltos: Intro escribe uno y lo pegado se queda en sus líneas", [enter.defaultPrevented, obj.text], [false, "Uno\nDos"]);
		const one: Record<string, unknown> = {};
		const single = kit.growText(container, one as never, "text");
		const enter2 = new dom.window.KeyboardEvent("keydown", { key: "Enter", cancelable: true });
		single.dispatchEvent(enter2);
		single.value = "Uno\nDos";
		single.dispatchEvent(new dom.window.Event("input"));
		t("los demás campos que crecen, en una línea", [enter2.defaultPrevented, one.text], [true, "Uno Dos"]);
		const form = readFileSync("src/statblock/form.ts", "utf8");
		t("el texto de una opción, con saltos", form.includes('growText(grid, x, "text", "", "buttons", "float", true);'), true);
	}
})();
