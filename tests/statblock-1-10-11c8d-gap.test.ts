// 1.10, pedido tras el 11c.8d (2026-12-23): el texto de una entrada va pegado a la recuperación (y al origen, los datos en
// línea y los contadores), sin el hueco de un párrafo, en párrafo y en tarjeta. Se dibuja con jsdom y se mira si la regla
// del CSS alcanza al párrafo del texto.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

// Un párrafo por cada trozo separado por una línea en blanco, como Obsidian.
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const part of text.split("\n\n")) el.appendChild(dom.window.document.createElement("p")).textContent = part;
	return Promise.resolve();
};

const css = readFileSync("src/styles.css", "utf8");
const rule = [...css.matchAll(/([^{}]+)\{\s*margin-top: 0;\s*\}/g)].map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").trim()).find((x) => x.includes(".strakes-stat-origin-line) + .strakes-stat-entry")) ?? "";
const catalog = { customConditions: [], conditionOverrides: {} };

void (async () => {
	t("la regla existe", rule !== "", true);
	const looks: [string, Record<string, unknown>][] = [
		["tarjeta", { cards: true }],
		["tarjeta con el título centrado", { cards: true, centerTitle: true }],
		["párrafo", {}],
	];
	for (const [name, block] of looks) {
		const el = dom.window.document.createElement("div");
		const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", pc: true, entries: [{ kind: "traits", name: "Astucia Mágica", text: "Puedes realizar un rito.", uses: 1, recovery: ["long"] }] }, "X");
		const template = { ...BUILTIN_TEMPLATE, recovery: "below", blocks: [{ type: "section", field: "traits", ...block }] } as StatblockTemplate;
		await renderStatblock({} as never, el, statblockLayout(sb, { template, catalog }), "x.md", {} as never, 1);
		const text = [...el.querySelectorAll("p")].find((p) => p.textContent === "Puedes realizar un rito.");
		t(`${name}: la recuperación debajo del nombre y el texto, pegado a ella`, [!!el.querySelector(".strakes-stat-recovery"), !!text?.matches(rule)], [true, true]);
	}
	// Sin recuperación, el texto sigue como estaba (la regla no lo toca).
	const plain = dom.window.document.createElement("div");
	await renderStatblock({} as never, plain, statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ kind: "traits", name: "Rasgo", text: "Uno." }] }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "traits", cards: true }] }, catalog }), "x.md", {} as never, 1);
	t("sin recuperación ni nada encima, la regla no toca el texto", [...plain.querySelectorAll("p")].some((p) => p.matches(rule)), false);
})();
