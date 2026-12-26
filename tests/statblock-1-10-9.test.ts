// 1.10, paso 9a: conjuros preparados de un PJ (maqueta 6.1 a 6.3): lectura, maqueta, opciones de la sección y dibujo.
import { dom } from "./jsdom-dom";
import { Component, MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setMark } from "../src/statblock/prepare";
import { Menu } from "obsidian";
import { setLocale, t } from "./helpers";

const { renderStatblock, forgetFolds } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		const html = block.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const druid = {
	name: "Conjuros de Druida",
	ability: "wis",
	cantrips_max: 3,
	prepared_max: 2,
	per_day: [{ uses: 1, spells: ["{@spell Volar}"] }],
	levels: [
		{ level: 0, spells: [{ spell: "{@spell Destello Estelar}", prepared: true }, { spell: "{@spell Guía}", always: true, prepared: true, origin: { type: "subclass" } }, "{@spell Látigo de Espinas}"] },
		{ level: 1, slots: 4, spells: [{ spell: "{@spell Bendición}", prepared: true }, { spell: "{@spell Palabra Sanadora}", always: true, origin: { type: "feat", name: "Iniciado en la Magia" } }, "{@spell Enredar}", { prepared: true }] },
		{ level: 3, slots: 2, spells: [] },
	],
};
const note = (pc: boolean) => ({ statblock: "dnd5e-2024", name: "X", pc, wis: 16, spellcasting: [druid] });
const sections = (template: Partial<StatblockTemplate>) => [{ type: "section", field: "spellcasting", ...template }] as StatblockTemplate["blocks"];
const layoutOf = (pc: boolean, section: Record<string, unknown> = {}) => statblockLayout(readStatblock(note(pc), "X"), { template: { ...BUILTIN_TEMPLATE, blocks: sections(section) }, catalog });
async function draw(pc: boolean, section: Record<string, unknown> = {}, onMark?: (ref: unknown, on: boolean) => void): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, parent, layoutOf(pc, section), "x.md", new Component() as never, 1, undefined, false, undefined, undefined, onMark as never);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
// El símbolo de una marca va unido a su nombre con U+2060 (sin anchura; 11c.6): aquí, como el espacio que se ve.
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\s\u2060]+/g, " ").trim() ?? null;
const lines = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-spell-line")).map(text);

void (async () => {
	// Lectura: textos y objetos; siempre preparado manda sobre preparado (el origen ya no se lee); los máximos; la posición de
	// cada conjuro en la nota.
	const b = readStatblock(note(true), "X").spellcasting[0];
	t("lectura: los máximos", [b.cantrips_max, b.prepared_max], [3, 2]);
	t("lectura: los conjuros de un nivel, sin los que no tienen conjuro", b.levels[1].spells, ["{@spell Bendición}", "{@spell Palabra Sanadora}", "{@spell Enredar}"]);
	t(
		"lectura: lo preparado de cada uno",
		b.levels[1].marks,
		[
			{ prepared: true, always: false, index: 0 },
			{ prepared: false, always: true, index: 1 },
			{ prepared: false, always: false, index: 2 },
		],
	);
	t("lectura: siempre preparado no cuenta como preparado", b.levels[0].marks[1], { prepared: false, always: true, index: 1 });
	t("lectura: un nivel con espacios y sin conjuros se lee", b.levels.map((l) => l.level), [0, 1, 3]);

	// Maqueta: en un PJ, el estado de cada conjuro de los niveles (no en las listas al día) y las cuentas.
	const spell = layoutOf(true).sections.flatMap((s) => s.entries)[0].spell;
	t("maqueta PJ: el estado de cada conjuro", spell?.lines.filter((l) => l.level).map((l) => l.spells.map((s) => s.state)), [["prepared", "always", "unprepared"], ["prepared", "always", "unprepared"], []]);
	t("maqueta PJ: las listas al día, sin estado", spell?.lines.find((l) => !l.level)?.spells.map((s) => s.state), [undefined]);
	t("maqueta PJ: las cuentas, sin los siempre preparados", spell?.counts, [
		{ kind: "cantrips", label: "Trucos conocidos", marked: 1, max: 3 },
		{ kind: "prepared", label: "Conjuros preparados", marked: 1, max: 2 },
	]);
	const creature = layoutOf(false).sections.flatMap((s) => s.entries)[0].spell;
	t("maqueta criatura: sin estado ni cuentas", [creature?.lines.flatMap((l) => l.spells.map((s) => s.state ?? null)).every((s) => s === null), creature?.counts], [true, undefined]);

	// Plantilla: las dos opciones de la sección.
	const tpl = normalizeTemplate({ name: "P", blocks: [{ type: "section", field: "spellcasting", spellLists: "prepared", spellCounts: "marked" }, { type: "section", field: "traits", spellLists: "x" }] });
	t("plantilla: «Listas de conjuros» y «Trucos y preparados»", tpl?.blocks, [{ type: "section", field: "spellcasting", spellLists: "prepared", spellCounts: "marked" }, { type: "section", field: "traits" }]);

	// Dibujo, «Todas»: los no preparados en gris y, desde el 11c.3c, ○ ● ★ delante de cada uno; las cuentas, solo el máximo.
	const all = await draw(true);
	t("todas: los no preparados, en gris", Array.from(all.querySelectorAll(".strakes-stat-spell-unprepared")).map(text), ["○ {@spell Látigo de Espinas}", "○ {@spell Enredar}"]);
	t("todas: la ★ delante de los siempre preparados", Array.from(all.querySelectorAll(".strakes-stat-mark-symbol.is-always")).map((s) => text(s.nextElementSibling)), ["{@spell Guía}", "{@spell Palabra Sanadora}"]);
	const cells = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-spell-stats .strakes-stat-top-cell")).map(text);
	t("cuentas: solo el máximo, tras la CD y el ataque", cells(all).slice(-2), ["Trucos conocidos 3", "Conjuros preparados 2"]);
	t("cuentas: marcados y máximo", cells(await draw(true, { spellCounts: "marked" })).slice(-2), ["Trucos conocidos 1 / 3", "Conjuros preparados 1 / 2"]);

	// «Solo los preparados»: en los niveles, los preparados y los siempre preparados; el nivel con espacios y sin conjuros se
	// queda; la lista al día no cambia.
	const prepared = await draw(true, { spellLists: "prepared" });
	t("solo los preparados: los niveles y la lista al día", lines(prepared), [
		"1 uso: {@spell Volar}",
		"Trucos: ● {@spell Destello Estelar}, ★ {@spell Guía}",
		"Nivel 1 (4 espacios): ● {@spell Bendición}, ★ {@spell Palabra Sanadora}",
		"Nivel 3 (2 espacios):",
	]);
	t("solo los preparados: nada en gris", prepared.querySelectorAll(".strakes-stat-spell-unprepared").length, 0);
	// «Ninguna»: los niveles sin conjuros (con casillas, se quedan; los trucos, fuera).
	t("ninguna: solo los niveles con espacios, sin conjuros", lines(await draw(true, { spellLists: "none" })), ["1 uso: {@spell Volar}", "Nivel 1 (4 espacios):", "Nivel 3 (2 espacios):"]);
	// Una criatura no cambia con «Solo los preparados»: no tiene preparados.
	t("criatura: con «Solo los preparados», todos", lines(await draw(false, { spellLists: "prepared" })).length, 4);

	// Al probar el 9a: «Los preparados y los demás plegados»: arriba, los preparados (con las casillas); debajo, un
	// desplegable cerrado con los no preparados de cada nivel, sin gris y sin el número de espacios.
	const folded = await draw(true, { spellLists: "folded" });
	const restEl = folded.querySelector("details.strakes-stat-spell-rest") as HTMLDetailsElement;
	t("plegados: el desplegable, cerrado, con la cuenta", [text(restEl.querySelector("summary")), restEl.open], ["Sin preparar (2) · Trucos 1/3 · Conjuros 1/2", false]);
	t("plegados: dentro, los no preparados de cada nivel, sin gris", [Array.from(restEl.querySelectorAll(".strakes-stat-spell-line")).map(text), restEl.querySelectorAll(".strakes-stat-spell-unprepared").length], [["Trucos: ○ {@spell Látigo de Espinas}", "Nivel 1: ○ {@spell Enredar}"], 0]);
	t("plegados: fuera, como «Solo los preparados»", Array.from(folded.querySelectorAll(":scope .strakes-stat-entry > .strakes-stat-spell-line")).length, 4);
	// Abierto, sigue abierto al redibujar aunque cambie la cuenta (preparar desde la hoja; visto al probar el 9a).
	(restEl.querySelector("summary") as HTMLElement).dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
	const fewer = { ...druid, levels: druid.levels.map((l) => (l.level === 1 ? { ...l, spells: l.spells.map((s) => (s === "{@spell Enredar}" ? { spell: s, prepared: true } : s)) } : l)) };
	const again = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, again, statblockLayout(readStatblock({ ...note(true), spellcasting: [fewer] }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: sections({ spellLists: "folded" }) }, catalog }), "x.md", new Component() as never, 1);
	const reopened = again.querySelector("details.strakes-stat-spell-rest") as HTMLDetailsElement;
	t("plegados: abierto, sigue abierto con otra cuenta", [text(reopened.querySelector("summary")), reopened.open], ["Sin preparar (1) · Trucos 1/3 · Conjuros 2/2", true]);
	t("plegados: sin no preparados, sin desplegable", (await draw(false, { spellLists: "folded" })).querySelector(".strakes-stat-spell-rest"), null);

	// Preparar desde la hoja: clic derecho en un conjuro de un nivel (no en los siempre preparados).
	const marks: unknown[] = [];
	const sheet = await draw(true, {}, (ref, on) => marks.push([ref, on]));
	const items = Array.from(sheet.querySelectorAll(".strakes-stat-spell-item")) as HTMLElement[];
	const rightClick = (el: HTMLElement) => {
		Menu.last = null;
		el.dispatchEvent(new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
		return (Menu.last as Menu | null)?.items.map((i) => i.title) ?? null;
	};
	const named = (name: string) => items.find((el) => text(el)?.includes(name)) as HTMLElement;
	t("hoja: menú de un truco conocido", rightClick(named("Destello Estelar")), ["Quitar de los conocidos"]);
	t("hoja: menú de un conjuro sin preparar", rightClick(named("Enredar")), ["Preparar"]);
	(Menu.last as Menu | null)?.items[0].click?.();
	t("hoja: al elegirlo, avisa con su posición en la nota", marks, [[{ kind: "spell", block: 0, level: 1, spell: 2 }, true]]);
	t("hoja: los siempre preparados y las listas al día, sin menú", [rightClick(named("Palabra Sanadora")), rightClick(named("Volar"))], [null, null]);
	t("hoja: sin `onMark` (vistas previas), sin menú", rightClick((await draw(true)).querySelector(".strakes-stat-spell-item") as HTMLElement), null);

	// En las propiedades: preparar pasa el texto a objeto; quitarlo lo devuelve a texto; los siempre preparados no cambian.
	const fm = { spellcasting: [{ levels: [{ spells: ["{@spell A}", { spell: "{@spell B}", prepared: true, note: "x" }, { spell: "{@spell C}", always: true }] }] }] } as Record<string, unknown>;
	const ref = (spell: number) => ({ kind: "spell" as const, block: 0, level: 0, spell });
	t("propiedades: preparar", [setMark(fm, ref(0), true), (fm as { spellcasting: { levels: { spells: unknown[] }[] }[] }).spellcasting[0].levels[0].spells[0]], [true, { spell: "{@spell A}", prepared: true }]);
	t("propiedades: quitarlo vuelve a texto", [setMark(fm, ref(0), false), (fm as { spellcasting: { levels: { spells: unknown[] }[] }[] }).spellcasting[0].levels[0].spells[0]], [true, "{@spell A}"]);
	t("propiedades: con más datos, solo se quita la marca", [setMark(fm, ref(1), false), (fm as { spellcasting: { levels: { spells: unknown[] }[] }[] }).spellcasting[0].levels[0].spells[1]], [true, { spell: "{@spell B}", note: "x" }]);
	t("propiedades: siempre preparado, sin cambios", setMark(fm, ref(2), false), false);
	const opts = { entries: [{ name: "S", options: { items: [{ name: "A" }, { name: "B", chosen: true }] } }] } as Record<string, unknown>;
	setMark(opts, { kind: "option", list: "entries", entry: 0, option: 0 }, true);
	setMark(opts, { kind: "option", list: "entries", entry: 0, option: 1 }, false);
	t("propiedades: elegir y quitar opciones", (opts as { entries: { options: { items: unknown[] } }[] }).entries[0].options.items, [{ name: "A", chosen: true }, { name: "B" }]);

	// Opciones de clase: «Las elegidas y las demás plegadas» y elegir con clic derecho.
	const superiority = { kind: "traits", name: "Superioridad", text: "T.", options: { title: "Maniobras", max: 2, items: [{ name: "Riposte", chosen: true }, { name: "Amenazar" }, { name: "Trampa" }] } };
	const optLayout = (show?: string) => statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", pc: true, entries: [superiority] }, "X"), { template: { ...BUILTIN_TEMPLATE, ...(show ? { optionsShow: show as "folded" } : {}) }, catalog });
	const optDraw = async (show?: string, onMark?: (ref: unknown, on: boolean) => void) => {
		const parent = dom.window.document.createElement("div");
		await renderStatblock({ workspace: { on: () => ({}) } } as never, parent, optLayout(show), "x.md", new Component() as never, 1, undefined, false, undefined, undefined, onMark as never);
		return parent;
	};
	const optFolded = await optDraw("folded");
	const optRest = optFolded.querySelector("details.strakes-stat-options-rest") as HTMLDetailsElement;
	t("opciones plegadas: las elegidas fuera", Array.from(optFolded.querySelectorAll(".strakes-stat-options > .strakes-stat-option")).map(text), ["● Riposte"]);
	t("opciones plegadas: las demás dentro, sin gris", [text(optRest.querySelector("summary")), Array.from(optRest.querySelectorAll(".strakes-stat-option")).map(text), optRest.querySelectorAll(".is-unchosen").length], ["Sin elegir (2) · Elegidas 1/2", ["○ Amenazar", "○ Trampa"], 0]);
	const optMarks: unknown[] = [];
	const optSheet = await optDraw("all", (r, on) => optMarks.push([r, on]));
	const optItems = Array.from(optSheet.querySelectorAll(".strakes-stat-option")) as HTMLElement[];
	t("opciones: menú de una elegida y de una sin elegir", [rightClick(optItems[0]), rightClick(optItems[1])], [["Quitar de las elegidas"], ["Elegir"]]);
	(Menu.last as Menu | null)?.items[0].click?.();
	t("opciones: al elegir, avisa con su posición", optMarks, [[{ kind: "option", list: "entries", entry: 0, option: 1 }, true]]);

	// Lo plegado a mano se recuerda mientras la nota sigue abierta y se olvida al cerrarla (`forgetFolds`, al probar el 9a):
	// vuelve a como dicen la plantilla o la entrada, abierto o cerrado por defecto.
	const clickSummary = (el: Element | null) => (el?.querySelector("summary") as HTMLElement).dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
	const restOpen = async () => ((await draw(true, { spellLists: "folded" })).querySelector("details.strakes-stat-spell-rest") as HTMLDetailsElement).open;
	forgetFolds(new Set());
	clickSummary((await draw(true, { spellLists: "folded" })).querySelector("details.strakes-stat-spell-rest"));
	forgetFolds(new Set(["x.md"]));
	t("olvidar: con la nota abierta, sigue abierto", await restOpen(), true);
	forgetFolds(new Set(["otra.md"]));
	t("olvidar: con la nota cerrada, vuelve a cerrado (por defecto)", await restOpen(), false);
	// Una entrada plegable abierta por defecto: cerrada a mano, vuelve a abierta al olvidarlo.
	const foldDraw = async (template: Partial<StatblockTemplate> = {}) => {
		const parent = dom.window.document.createElement("div");
		const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ kind: "traits", name: "Rasgo", text: "T.", collapsible: "open" }] }, "X");
		await renderStatblock({ workspace: { on: () => ({}) } } as never, parent, statblockLayout(sb, { template: { ...BUILTIN_TEMPLATE, ...template }, catalog }), "x.md", new Component() as never, 1);
		return parent;
	};
	clickSummary((await foldDraw()).querySelector("details.strakes-stat-entry-fold"));
	t("entrada abierta por defecto: cerrada a mano, sigue cerrada", ((await foldDraw()).querySelector("details.strakes-stat-entry-fold") as HTMLDetailsElement).open, false);
	forgetFolds(new Set());
	t("entrada abierta por defecto: al olvidarlo, abierta", ((await foldDraw()).querySelector("details.strakes-stat-entry-fold") as HTMLDetailsElement).open, true);
	// Un bloque «Plegable» de la plantilla (antes no se recordaba): plegado al abrir la nota, abierto a mano, sigue abierto.
	const withCollapsible: Partial<StatblockTemplate> = { blocks: [{ type: "collapsible", title: "Rasgos", collapsed: true, blocks: [{ type: "section", field: "traits" }] }] };
	const collapsibleOpen = async () => ((await foldDraw(withCollapsible)).querySelector("details.strakes-stat-collapsible") as HTMLDetailsElement).open;
	t("plegable de la plantilla: cerrado por defecto", await collapsibleOpen(), false);
	clickSummary((await foldDraw(withCollapsible)).querySelector("details.strakes-stat-collapsible"));
	t("plegable de la plantilla: abierto a mano, sigue abierto al redibujar", await collapsibleOpen(), true);
	forgetFolds(new Set());
	t("plegable de la plantilla: al olvidarlo, cerrado", await collapsibleOpen(), false);
})();