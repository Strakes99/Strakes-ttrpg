// 1.10, paso 11c.3c: marcar en la hoja (D1, V9, V10, V11) y deshacer lo gastado (F21).
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
const { remapUsed, replayUsed, removeMove } = require("../src/statblock/uses") as typeof import("../src/statblock/uses");

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const note = {
	statblock: "dnd5e-2024",
	name: "Lyra",
	pc: true,
	entries: [
		{
			kind: "traits",
			name: "Maniobras",
			text: "Elige maniobras.",
			options: { title: "Maniobras", items: [{ name: "Riposte", chosen: true }, { name: "Amenazar" }] },
		},
	],
	wis: 16,
	spellcasting: [{ ability: "wis", levels: [{ level: 1, slots: 2, spells: [{ spell: "Bendición", prepared: true }, "Enredar", { spell: "Escudo", always: true }] }] }],
};
const draw = async (onMark?: (ref: unknown, on: boolean) => void) => {
	const el = dom.window.document.createElement("div");
	const layout = statblockLayout(readStatblock(note, "Lyra"), { template: { ...BUILTIN_TEMPLATE, optionsShow: "all", blocks: [{ type: "section", field: "traits" }, { type: "section", field: "spellcasting" }] }, catalog });
	await renderStatblock({} as never, el, layout, "lyra.md", {} as never, 1, undefined, false, undefined, undefined, onMark as never);
	return el;
};
const symbols = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-mark-symbol")).map((s) => [s.getAttribute("role") === "button" ? "BUTTON" : "SPAN", s.textContent, s.getAttribute("aria-label")]);

void (async () => {
	// ---------- D1, V11: el símbolo delante, que dice lo que hará ----------
	const marks: [unknown, boolean][] = [];
	const sheet = await draw((ref, on) => marks.push([ref, on]));
	t("D1: en la hoja, un botón delante de cada opción y conjuro; ★ no se pulsa", symbols(sheet), [
		["BUTTON", "●", "Quitar de las elegidas"],
		["BUTTON", "○", "Elegir"],
		["BUTTON", "●", "Quitar de los preparados"],
		["BUTTON", "○", "Preparar"],
		["SPAN", "★", "Siempre preparado"],
	]);
	for (const b of Array.from(sheet.querySelectorAll(".strakes-stat-mark-symbol.is-action"))) (b as HTMLElement).click();
	t(
		"V9: pulsarlo elige, quita, prepara o quita de los preparados",
		marks.map(([, on]) => on),
		[false, true, false, true],
	);
	const keys: boolean[] = [];
	const byKey = await draw((_ref, on) => keys.push(on));
	const first = byKey.querySelector(".strakes-stat-mark-symbol.is-action") as HTMLElement;
	for (const key of ["a", "Enter", " "]) first.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true }));
	t("D1: se alcanza con el teclado y se pulsa con Intro o Espacio", [first.getAttribute("tabindex"), keys], ["0", [false, false]]);
	t(
		"D1: unido al nombre sin que la línea se parta (desde el 11c.6, con U+2060, sin anchura: la separación es la de su caja)",
		Array.from(byKey.querySelectorAll(".strakes-stat-mark-symbol")).every((x) => x.nextSibling?.textContent?.startsWith("\u2060")),
		true,
	);
	t("D1: sin onMark (fichas, vistas previas), solo el símbolo, que dice cómo está", symbols(await draw()), [
		["SPAN", "●", "Elegida"],
		["SPAN", "○", "Sin elegir"],
		["SPAN", "●", "Preparado"],
		["SPAN", "○", "Sin preparar"],
		["SPAN", "★", "Siempre preparado"],
	]);
	t("V10: lo no activo, con su clase de gris", [sheet.querySelectorAll(".is-unchosen").length, sheet.querySelectorAll(".strakes-stat-spell-unprepared").length], [1, 1]);

	// ---------- F21: deshacer y rehacer devuelven lo gastado ----------
	let text = "---\nstatblock: dnd5e-2024\n---\n```strakes-statblock\nentries.0: 1\nentries.2: 2\n```\n";
	const app = {
		workspace: { getLeavesOfType: () => [] },
		vault: { process: async (_f: unknown, fn: (s: string) => string) => (text = fn(text)) },
	} as never;
	const change = await remapUsed(app, {} as never, "entries", removeMove(0));
	t("F21: quitar una entrada dice cómo estaba lo gastado antes y después", { before: change?.before, after: change?.after }, { before: "entries.0: 1\nentries.2: 2", after: "entries.1: 2" });
	await replayUsed(app, {} as never, change ? [change] : [], true);
	t("F21: y se puede dejar como estaba", ["entries.0: 1", "entries.2: 2"].every((x) => text.includes(`${x}\n`)), true);
})();
