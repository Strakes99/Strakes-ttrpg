// 1.10, paso 11c.7e (maqueta del 11c.7, §8 y §10): trucos sin usos ni recuperación y con los nombres de sus marcas, origen
// en los bloques de lanzamiento de conjuros y columna «Origen» en la tabla de conjuros, «Origen mágico» en las notas de
// conjuro, «Añadir bloque» fijo abajo y la explicación de los bloques de estructura.
import { readFileSync } from "node:fs";
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent, T } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, SectionBlock, SpellTableBlock, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const druid = {
	name: "Lanzamiento de conjuros",
	ability: "wis",
	origin: { type: "class", class: "Druida" },
	levels: [
		{ level: 0, slots: 3, recovery: ["long_rest"], uses_display: "counter", spells: [{ spell: "Guía", prepared: true }, { spell: "Llama Sagrada", always: true }, "Destello Estelar"] },
		{ level: 1, slots: 2, spells: [{ spell: "Bendición", prepared: true }] },
	],
};
const other = { name: "Iniciado en la magia", levels: [{ level: 1, spells: [{ spell: "Detectar Magia", always: true }] }] };
const note = (extra: Record<string, unknown> = {}) => ({ statblock: "dnd5e-2024", name: "Danavar", pc: true, classes: [{ class: "Druida", level: 3 }], spellcasting: [druid, other], ...extra });

// ---------- Trucos (§8) ----------
{
	const sb = readStatblock(note(), "Danavar");
	const [cantrips, first] = sb.spellcasting[0].levels;
	t("trucos: sin espacios, recuperación ni «Mostrar como» (lo escrito queda en la nota)", [cantrips.slots, cantrips.recovery, cantrips.uses_display, first.slots], [undefined, [], undefined, 2]);
	t("trucos: sin conjuros ni espacios, el nivel no sale", readStatblock(note({ spellcasting: [{ levels: [{ level: 0, slots: 3, spells: [] }] }] }), "x").spellcasting[0].levels, []);
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("formulario: el nivel de trucos, sin usos (`bare`), con su leyenda, y al cambiar el nivel se redibuja", [form.includes("bare: cantrip,"), form.includes("if (cantrip && pc) preparedLegend(el, true);"), form.includes('(v) => (l.level = Number(v))).addEventListener("change", rerender);')], [true, true, true]);
	t("formulario: ★ de un truco", form.includes('T(cantrip ? "sbForm.cantripExtraMark" : "sbForm.spellAlwaysMark")'), true);
	t("textos de las marcas", [T("statblock.cantripUnknown"), T("statblock.cantripKnown"), T("statblock.cantripExtra"), T("sbForm.cantripKnown")], ["No conocido", "Conocido", "Extra, no cuenta para el máximo", "Conocido (pulsa para marcarlo como extra)"]);
}

// ---------- Origen (§8) ----------
const table = (extra: Partial<SpellTableBlock> = {}) => [{ type: "spellTable", ...extra }];
const layoutOf = (blocks: unknown[], extra: Record<string, unknown> = {}) =>
	statblockLayout(readStatblock(note(extra), "Danavar"), { template: { ...BUILTIN_TEMPLATE, blocks: blocks as StatblockTemplate["blocks"] }, catalog });
const draw = async (blocks: unknown[]) => {
	const el = dom.window.document.createElement("div");
	await renderStatblock({} as never, el, layoutOf(blocks), "x.md", {} as never, 1);
	return el;
};
{
	t("el bloque lee su origen", readStatblock(note(), "x").spellcasting.map((b) => b.origin), [{ type: "class", class: "Druida" }, undefined]);
	const rows = layoutOf(table()).spellTable?.find((l) => l.level === 1)?.rows;
	t("cada fila, con el origen de su bloque", rows?.map((r) => [r.name, r.origin]), [
		["Bendición", "Druida"],
		["Detectar Magia", undefined],
	]);
	t("plantilla: «Origen», apagada por defecto, se guarda encendida", [(normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: table({ origin: true }) as StatblockTemplate["blocks"] }).blocks[0] as SpellTableBlock).origin, (normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: table() as StatblockTemplate["blocks"] }).blocks[0] as SpellTableBlock).origin], [true, undefined]);
	t("formulario: el origen del bloque, en un PJ, como en las entradas", readFileSync("src/statblock/form.ts", "utf8").includes("if (pc) originFields(card, b);"), true);
	void (async () => {
		const level1 = async (blocks: unknown[]) => [...(await draw(blocks)).querySelectorAll(".strakes-stat-spell-table")].at(-1);
		const on = await level1(table({ origin: true }));
		t("tabla: «Origen» detrás del nombre; sin origen, «—» (J8)", [[...(on?.querySelectorAll("th") ?? [])].map((x) => x.textContent).slice(0, 3), [...(on?.querySelectorAll("td.is-origin") ?? [])].map((x) => x.textContent)], [["P", "Conjuro", "Origen"], ["Druida", "—"]]);
		t("tabla: apagada, sin la columna", (await level1(table()))?.querySelector(".is-origin"), null);
		// Los textos de las marcas en la columna P y en las listas, también sin poder pulsarlas (las vistas previas).
		const cantrips = (await draw(table())).querySelector(".strakes-stat-spell-table");
		t("columna P de los trucos", [...(cantrips?.querySelectorAll(".strakes-stat-mark-symbol") ?? [])].map((x) => x.getAttribute("aria-label")), ["Conocido", "Extra, no cuenta para el máximo", "No conocido"]);
		const lines = await draw([{ type: "section", field: "spellcasting" }]);
		const labels = [...lines.querySelectorAll(".strakes-stat-mark-symbol")].map((x) => x.getAttribute("aria-label")).sort();
		t("listas: los de los trucos con sus nombres; los demás, como antes", labels, ["Conocido", "Extra, no cuenta para el máximo", "No conocido", "Preparado", "Siempre preparado"]);
	})();
}

// ---------- «Origen mágico» en las notas de conjuro (§8) ----------
{
	t("el campo se llama «Origen mágico» (la clave sigue siendo `origin`)", [T("spellForm.origin"), T("spell.label.origin"), T("spell.field.origin"), T("spellBase.origin")], ["Origen mágico", "Origen mágico", "Origen mágico", "Origen mágico"]);
	setLocale("en");
	t("en inglés, «Magical origin»", T("spellForm.origin"), "Magical origin");
	setLocale("es");
}

// ---------- Editor de plantillas (§10) ----------
{
	const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	const css = readFileSync("src/styles.css", "utf8");
	t("«Añadir bloque», en su barra fija abajo", [view.includes('panel.createDiv("strakes-tpl-add-bar").createEl("button", { cls: "strakes-tpl-add" })'), /\.strakes-tpl-add-bar \{\n\tposition: sticky;\n\tbottom: /.test(css)], [true, true]);
	const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("Grupo, En línea y Plegable, con su explicación", ["groupHint", "inlineHint", "collapsibleHint"].map((k) => options.includes(`explain("${k}")`)), [true, true, true]);
	t("sus textos", [T("templateEditor.opt.groupHint"), T("templateEditor.opt.inlineHint"), T("templateEditor.opt.collapsibleHint")], [
		"Junta varios bloques: se mueven juntos y pueden ir en recuadro o en la misma columna.",
		"Pone sus bloques uno al lado del otro, en una fila.",
		"Sus bloques van dentro de un desplegable con título, que se abre y se cierra en la hoja.",
	]);
}

// ---------- Al probarlo (2026-12-22), con Damien ----------
{
	// Un brujo: el origen del bloque sin clase escrita (la de la nota) y el nivel 3 en contador, por descanso corto, todo sin preparar.
	const damien = {
		statblock: "dnd5e-2024",
		name: "Damien",
		pc: true,
		classes: [{ class: "Brujo", level: 5 }],
		spellcasting: [{ ability: "cha", origin: { type: "class" }, levels: [{ level: 0, spells: [{ spell: "Toque Helado", prepared: true }] }, { level: 3, slots: 3, recovery: ["short"], uses_display: "counter", spells: ["Vuelo"] }] }],
	};
	const sheet = (template: Record<string, unknown>, blocks: unknown[]) => statblockLayout(readStatblock(damien, "Damien"), { template: { ...BUILTIN_TEMPLATE, ...template, blocks: blocks as StatblockTemplate["blocks"] }, catalog });
	const cards = [{ type: "section", field: "spellcasting", cards: true, showTitle: false, centerTitle: true, bigData: true, spellLists: "folded", slotsLayout: "rows" }];
	const entry = (template: Record<string, unknown>) => sheet(template, cards).sections.find((s) => s.key === "spellcasting")?.entries[0];
	t("el origen del bloque en la hoja, con «Mostrar el origen» (como las entradas)", [entry({ showOrigin: true })?.origin, entry({})?.origin], ["Brujo", undefined]);
	const level3 = entry({})?.spell?.lines.find((l) => l.num === 3);
	t("la recuperación del nivel, si su etiqueta la dice", level3?.recovery, ["Descanso corto: todos los usos"]);
	const long = statblockLayout(readStatblock({ ...damien, spellcasting: [{ levels: [{ level: 1, slots: 2, recovery: ["long"], spells: ["Escudo"] }] }] }, "x"), { template: { ...BUILTIN_TEMPLATE, blocks: cards as StatblockTemplate["blocks"] }, catalog });
	t("con el descanso largo (lo normal), nada", long.sections[0]?.entries[0]?.spell?.lines[0]?.recovery, undefined);
	void (async () => {
		const el = dom.window.document.createElement("div");
		await renderStatblock({} as never, el, sheet({ showOrigin: true }, cards), "x.md", {} as never, 1);
		const slots = el.querySelector(".strakes-stat-spell-slots");
		t("tarjeta: debajo de las celdas del nivel en contador, su recuperación", slots?.querySelector(".strakes-stat-recovery")?.textContent, "Descanso corto: todos los usos");
		t("tarjeta: el origen", el.querySelector(".strakes-stat-origin")?.textContent, "Brujo");
		// Su línea en la lista (aquí, en el desplegable de los no preparados), solo «Nivel 3»: la recuperación ya va arriba.
		t("tarjeta: la línea del nivel, sin la recuperación", el.querySelector(".strakes-stat-spell-rest .strakes-stat-key")?.textContent, "Nivel 3:");
	})();
	// «Recuperación de los espacios: Debajo del título».
	const title = cards.map((b) => ({ ...b, slotsRecovery: "title" }));
	t("plantilla: «Debajo del título» se guarda; otro valor, no", [title, [{ ...cards[0], slotsRecovery: "x" }]].map((blocks) => (normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: blocks as StatblockTemplate["blocks"] }).blocks[0] as SectionBlock).slotsRecovery), ["title", undefined]);
	t("la etiqueta sola del nivel", level3?.plainLabel, "Nivel 3");
	const levels = (list: unknown[]) => statblockLayout(readStatblock({ ...damien, spellcasting: [{ levels: list }] }, "x"), { template: { ...BUILTIN_TEMPLATE, blocks: title as StatblockTemplate["blocks"] }, catalog }).sections[0]?.entries[0]?.spell?.slotsRecovery;
	const lv = (level: number, recovery: string[]) => ({ level, slots: 2, recovery, spells: ["Escudo"] });
	t("debajo del título: todos iguales, una vez (también el descanso largo)", levels([lv(1, ["long"]), lv(2, ["long"])]), ["Descanso largo: todos los usos"]);
	t("debajo del título: distintos, los niveles iguales juntos", levels([lv(1, ["long"]), lv(2, ["long"]), lv(3, ["short"])]), ["Niveles 1 y 2: Descanso largo: todos los usos", "Nivel 3: Descanso corto: todos los usos"]);
	t("debajo del título: un nivel sin recuperación, los demás con su nivel", levels([lv(1, ["long"]), lv(2, [])]), ["Nivel 1: Descanso largo: todos los usos"]);
	void (async () => {
		const el = dom.window.document.createElement("div");
		await renderStatblock({} as never, el, sheet({}, title), "x.md", {} as never, 1);
		const slots = el.querySelector(".strakes-stat-spell-slots");
		const heading = slots?.querySelector(".strakes-stat-spell-card-heading");
		t("debajo del título: justo detrás de «Espacios de conjuro», y una sola vez", [heading?.nextElementSibling?.textContent, slots?.querySelectorAll(".strakes-stat-recovery").length], ["Descanso corto: todos los usos", 1]);
	})();
	void (async () => {
		// En filas, la etiqueta de la fila sin la recuperación (con «En cada nivel», la lleva).
		const rowSheet = (look: Record<string, unknown>) => statblockLayout(readStatblock({ ...damien, spellcasting: [{ levels: [lv(1, ["short"])] }] }, "x"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ ...cards[0], ...look }] as StatblockTemplate["blocks"] }, catalog });
		const label = async (look: Record<string, unknown>) => {
			const el = dom.window.document.createElement("div");
			await renderStatblock({} as never, el, rowSheet(look), "x.md", {} as never, 1);
			return el.querySelector(".strakes-stat-slot-row .strakes-stat-key")?.textContent;
		};
		t("en filas: la etiqueta, con la recuperación en cada nivel y sin ella debajo del título", [await label({}), await label({ slotsRecovery: "title" })], ["Nivel 1 (por descanso corto):", "Nivel 1:"]);
	})();
}
