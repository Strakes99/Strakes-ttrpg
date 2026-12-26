// 1.10, paso 11c.9 (maqueta de las opciones en la hoja, aprobada el 2026-12-23): «Forma de las opciones sin elegir» en la plantilla
// (O1): las no elegidas, plegadas o solo con su nombre, con las elegidas como diga «Forma de las opciones»; por defecto,
// como las elegidas (O6). Con «Con las demás», también (O4), en el orden de la nota. En el editor (desde la versión 3 de la
// maqueta), detrás de «Forma de las opciones» y su casilla, sin escalón y con la etiqueta «PJ»; con «Ocultas», no sale.
import { dom } from "./jsdom-dom";
import { Component, MarkdownRenderer, Setting } from "obsidian";
import { T, setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { renderEntries } from "../src/statblock/templateLook";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createElement("p")).textContent = text;
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
// Cinco invocaciones, la segunda y la cuarta elegidas (el orden de la nota importa: O3, «nunca alfabético»).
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
					{ name: "Pacto del Tomo", text: "Un libro." },
					{ name: "Descarga Agonizante", text: "Más daño.", chosen: true },
					{ name: "Armadura de Sombras", text: "Armadura." },
					{ name: "Visión Diabólica", text: "Ves en la oscuridad.", chosen: true },
					{ name: "Mente Sobrenatural", text: "Ventaja." },
				],
			},
		},
	],
};
const template = (extra: Partial<StatblockTemplate>) => ({ ...BUILTIN_TEMPLATE, ...extra, blocks: [{ type: "section", field: "traits" }] }) as StatblockTemplate;
const optionsOf = (extra: Partial<StatblockTemplate>) => statblockLayout(readStatblock(note, "Damien"), { template: template(extra), catalog }).sections.flatMap((s) => s.entries).find((e) => e.options)?.options;
async function draw(extra: Partial<StatblockTemplate>): Promise<HTMLElement> {
	const el = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, el, statblockLayout(readStatblock(note, "Damien"), { template: template(extra), catalog }), "x.md", new Component() as never, 1);
	return el;
}
const texts = ["Un libro.", "Más daño.", "Armadura.", "Ves en la oscuridad.", "Ventaja."];

void (async () => {
	// ---------- La plantilla ----------
	t(
		"se guarda «Plegadas» o «Solo los nombres»; nada más",
		["folded", "names", "open", 3].map((v) => normalizeTemplate({ name: "T", blocks: [], optionsUnchosen: v }).optionsUnchosen),
		["folded", "names", undefined, undefined],
	);

	// ---------- La maqueta de la hoja ----------
	t("sin ella, como las elegidas (O6)", optionsOf({ optionsShow: "folded" })?.unchosenLook, undefined);
	t("con ella, la de las sin elegir", optionsOf({ optionsShow: "folded", optionsUnchosen: "folded" })?.unchosenLook, "folded");
	t("con «Ocultas» no cuenta (no hay sin elegir que ver)", optionsOf({ optionsUnchosen: "folded" })?.unchosenLook, undefined);

	// ---------- El dibujo ----------
	{
		const el = await draw({ optionsShow: "folded", optionsUnchosen: "folded" });
		const wrap = el.querySelector(".strakes-stat-options");
		const rest = wrap?.querySelector(".strakes-stat-options-rest");
		const chosen = [...(wrap?.children ?? [])].filter((c) => c.classList.contains("strakes-stat-option"));
		t("«Aparte»: las elegidas, desplegadas, con su texto", chosen.map((c) => [c.tagName, c.textContent?.includes("Más daño.") || c.textContent?.includes("Ves en la oscuridad.")]), [["DIV", true], ["DIV", true]]);
		const folded = [...(rest?.querySelectorAll("details.strakes-stat-option") ?? [])];
		t("y las sin elegir, plegadas, en el orden de la nota", folded.map((d) => d.querySelector("summary")?.textContent?.replace(/[*○●\u2060]/g, "").trim()), ["Pacto del Tomo", "Armadura de Sombras", "Mente Sobrenatural"]);
		t("cada una con su ○ (se elige sin desplegarla) y su texto dentro", [folded.every((d) => !!d.querySelector("summary .strakes-stat-mark-symbol")), folded[0].textContent?.includes("Un libro.")], [true, true]);
	}
	{
		const el = await draw({ optionsShow: "folded" });
		const rest = el.querySelector(".strakes-stat-options-rest");
		t("sin ella, las sin elegir siguen desplegadas (como ahora)", [rest?.querySelectorAll("details.strakes-stat-option").length, rest?.textContent?.includes("Un libro.")], [0, true]);
	}
	{
		const el = await draw({ optionsShow: "all", optionsUnchosen: "folded" });
		const wrap = el.querySelector(".strakes-stat-options");
		const all = [...(wrap?.querySelectorAll(":scope > .strakes-stat-option") ?? [])];
		t(
			"«Con las demás» (O4): intercaladas en el orden de la nota; las sin elegir, plegadas y en gris",
			all.map((o) => [o.tagName === "DETAILS" ? "plegada" : "desplegada", o.classList.contains("is-unchosen")]),
			[["plegada", true], ["desplegada", false], ["plegada", true], ["desplegada", false], ["plegada", true]],
		);
	}
	{
		const el = await draw({ optionsShow: "folded", optionsUnchosen: "names" });
		const rest = el.querySelector(".strakes-stat-options-rest");
		t("«Solo los nombres»: las sin elegir, en una línea", [rest?.querySelector(".strakes-stat-options-line")?.textContent?.replace(/[*○●\u2060]/g, ""), rest?.textContent?.includes("Un libro.")], ["Pacto del Tomo, Armadura de Sombras, Mente Sobrenatural.", false]);
		const wrap = el.querySelector(".strakes-stat-options");
		t("y las elegidas, como dice «Forma de las opciones»", wrap?.querySelector(":scope > .strakes-stat-options-title")?.textContent, "Invocaciones activas (2/2)");
	}
	{
		const el = await draw({ optionsShow: "all", optionsUnchosen: "names" });
		const all = [...(el.querySelectorAll(".strakes-stat-options > .strakes-stat-option") ?? [])];
		t("«Con las demás» y «Solo los nombres»: las sin elegir, una por línea, sin su texto", all.map((o) => (o.classList.contains("is-unchosen") ? (texts.some((x) => o.textContent?.includes(x)) ? "con texto" : "sin texto") : "elegida")), ["sin texto", "elegida", "sin texto", "elegida", "sin texto"]);
	}
	{
		const el = await draw({ optionsShow: "folded", optionsLook: "names", optionsUnchosen: "folded" });
		const wrap = el.querySelector(".strakes-stat-options");
		t(
			"las elegidas en una línea y las sin elegir, plegadas",
			[wrap?.querySelector(":scope > .strakes-stat-options-line")?.textContent?.replace(/[*○●\u2060]/g, ""), wrap?.querySelectorAll(".strakes-stat-options-rest details.strakes-stat-option").length],
			["Invocaciones activas (2/2): Descarga Agonizante, Visión Diabólica.", 3],
		);
	}

	// ---------- El editor de plantillas ----------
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
	const editor = (extra: Record<string, unknown>) => {
		rows = [];
		renderEntries(dom.window.document.createElement("div"), normalizeTemplate({ name: "T", blocks: [], ...extra }) as StatblockTemplate, { app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, open: new Set() });
		return rows.map((r) => r.name);
	};
	const show = T("templateEditor.look.optionsShow");
	const unchosen = T("templateEditor.look.optionsUnchosen");
	const names = editor({ optionsShow: "folded" });
	t("editor: qué se ve, la forma de las elegidas y su casilla, y la de las sin elegir", names.slice(names.indexOf(show)), [show, T("templateEditor.look.optionsLook"), T("templateEditor.look.optionsCards"), unchosen]);
	const row = rows.find((r) => r.name === unchosen)!;
	t("sin escalón (S24: depende de dos filas) y con la etiqueta «PJ»", [row.el.classList.contains("strakes-tpl-sub"), row.nameEl.querySelector(".strakes-tpl-pc")?.textContent], [false, "PJ"]);
	t("con «Con las demás», también", editor({ optionsShow: "all" }).includes(unchosen), true);
	t("con «Ocultas», no sale", editor({}).includes(unchosen), false);
	t("los nombres", [unchosen, T("templateEditor.look.optionsSame")], ["Forma de las opciones sin elegir", "Como las elegidas"]);
})();
