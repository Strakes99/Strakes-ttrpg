// 1.10, paso 6: el origen de las entradas y la recuperación debajo del nombre, dibujados en jsdom.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

// Un Markdown con lo que hace falta: «***nombre***» y un párrafo por cada bloque separado por una línea en blanco.
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		const html = block.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const pc = { pc: true, classes: [{ class: "Druida", level: 2 }] };
async function draw(entry: Record<string, unknown>, template: Partial<StatblockTemplate>): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", ...pc, entries: [{ kind: "traits", ...entry }] }, "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog });
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const wild = { name: "Forma Salvaje", text: "Te transformas.", uses: 2, uses_per: "long", recharge: "short_one", origin: { type: "class" } };

void (async () => {
	// En párrafo: el origen, al principio del párrafo del nombre (flota a la derecha); la recuperación, en su línea.
	const p = await draw(wild, { showOrigin: true, recovery: "below" });
	const entry = p.querySelector(".strakes-stat-entry") as HTMLElement;
	const kids = Array.from(entry.querySelectorAll(":scope > div > *")).map((x) => x.className || x.tagName);
	t("párrafo: nombre, recuperación y texto, por este orden", kids, ["P", "strakes-stat-recovery", "P"]);
	t("párrafo: la recuperación, en una línea", text(entry.querySelector(".strakes-stat-recovery")), "Descanso largo: todos los usos · Descanso corto: 1 uso");
	t("párrafo: el origen, lo primero del párrafo del nombre", [entry.querySelector("p")?.firstElementChild?.className, text(entry.querySelector(".strakes-stat-origin"))], ["strakes-stat-origin", "Druida"]);
	t("párrafo: el nombre, sin el paréntesis y con sus casillas", [text(entry.querySelector(".strakes-stat-entry-name")), entry.querySelectorAll("input").length], ["Forma Salvaje", 2]);

	// Tras el nombre (por defecto): como siempre, sin origen.
	const after = await draw(wild, {});
	t("tras el nombre: como siempre", [text(after.querySelector(".strakes-stat-entry-name")), after.querySelector(".strakes-stat-recovery"), after.querySelector(".strakes-stat-origin")], ["Forma Salvaje (2/descanso largo; recupera 1 tras un descanso corto):", null, null]);

	// Plegada: el nombre en la línea que se pulsa; la recuperación, dentro, antes del texto.
	const folded = (await draw({ ...wild, collapsible: "open" }, { showOrigin: true, recovery: "below" })).querySelector("details") as HTMLElement;
	t("plegada: el origen en el título", text(folded.querySelector("summary .strakes-stat-origin")), "Druida");
	t("plegada: la recuperación, dentro y antes del texto", Array.from(folded.querySelectorAll(":scope > div")).map((d) => text(d)), ["Descanso largo: todos los usos · Descanso corto: 1 uso", "Te transformas."]);

	// En tarjeta: el origen en la cabecera; la recuperación, una línea por descanso.
	const cardTpl: Partial<StatblockTemplate> = { showOrigin: true, recovery: "below", blocks: [{ type: "section", field: "traits", cards: true }] };
	const card = (await draw(wild, cardTpl)).querySelector(".strakes-stat-card") as HTMLElement;
	t("tarjeta: el nombre y el origen en la cabecera", [text(card.querySelector(".strakes-stat-card-title")), text(card.querySelector(".strakes-stat-card-title .strakes-stat-origin"))], ["Forma SalvajeDruida", "Druida"]);
	t("tarjeta: una línea por descanso", Array.from(card.querySelectorAll(".strakes-stat-recovery")).map((x) => text(x)), ["Descanso largo: todos los usos", "Descanso corto: 1 uso"]);

	// 1.10, paso 6b: tres columnas y «Ancho completo». Dentro de un grupo, el bloque va en su propia capa.
	const wide = dom.window.document.createElement("div");
	const wideTpl: StatblockTemplate = {
		...BUILTIN_TEMPLATE,
		columns: 3,
		blocks: [{ type: "line", fullWidth: true }, { type: "group", blocks: [{ type: "text", text: "a" }, { type: "text", text: "b", fullWidth: true }, { type: "text", text: "c" }] }],
	};
	await renderStatblock({} as never, wide, statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X" }, "X"), { template: wideTpl, catalog }), "x.md", {} as never, 3);
	const root = wide.querySelector(".strakes-statblock") as HTMLElement;
	t("tres columnas: la clase", root.classList.contains("is-cols-3"), true);
	// 1.10, paso 7: los contadores, entre el nombre (solo en su línea) y el texto; con contador, «[ 3 ] / 5».
	const counters = [{ name: "Paso", uses: 1, uses_per: "long" }, { name: "Fuente", uses: 6, uses_per: "long" }];
	const fey = await draw({ name: "Tocado", text: "Texto.", counters }, {});
	const fe = fey.querySelector(".strakes-stat-entry") as HTMLElement;
	t("contadores: el nombre, los contadores y el texto", Array.from(fe.querySelectorAll(":scope > div > *")).map((x) => x.className || x.tagName), ["P", "strakes-stat-counters", "P"]);
	t(
		"contadores: uno por línea con su nombre y, si se recuperan igual, la recuperación una vez debajo",
		Array.from(fe.querySelectorAll(".strakes-stat-counters > *")).map((x) => [x.className, text(x.querySelector(".strakes-stat-counter-name") ?? x)]),
		[
			["strakes-stat-counter", "Paso"],
			["strakes-stat-counter", "Fuente"],
			["strakes-stat-recovery", "Descanso largo: todos los usos"],
		],
	);
	// Con recuperaciones distintas: debajo de cada uno o en su paréntesis, según la plantilla.
	const mixed = [{ name: "Puerta", uses: 1, uses_per: "long" }, { name: "Visión", uses: 1, uses_per: "short" }];
	const rows = async (template: Partial<StatblockTemplate>) =>
		Array.from((await draw({ name: "Arcano", text: "T.", counters: mixed }, template)).querySelectorAll(".strakes-stat-counters > *")).map((x) => text(x));
	t("distintas, debajo del nombre: debajo de cada uno", await rows({ recovery: "below" }), ["Puerta", "Descanso largo: todos los usos", "Visión", "Descanso corto: todos los usos"]);
	t("distintas, tras el nombre: en su paréntesis", await rows({}), ["Puerta (1/descanso largo)", "Visión (1/descanso corto)"]);
	// Contar lo usado (opción «Contador» de la plantilla); «Usos: Contador» para todas.
	const usedEl = (await draw({ name: "A", uses: 3, uses_per: "long" }, { usesDisplay: "counter", counterShows: "used" })).querySelector(".strakes-stat-entry .strakes-stat-count") as HTMLElement;
	t("contador de usados: «de 3 usados» detrás, con el estilo Texto, y lo gastado", [text(usedEl), usedEl.querySelector(".strakes-stat-as-text") !== null, usedEl.querySelector("input")?.value], ["de 3 usados", true, "0"]);
	const below = (await draw({ ...wild, counters }, { recovery: "below" })).querySelector(".strakes-stat-entry") as HTMLElement;
	t(
		"contadores: debajo de la recuperación",
		Array.from(below.querySelectorAll(":scope > div > *")).map((x) => x.className || x.tagName),
		["P", "strakes-stat-recovery", "strakes-stat-counters", "P"],
	);
	const foldedC = (await draw({ ...wild, counters, collapsible: "open" }, {})).querySelector("details") as HTMLElement;
	t("contadores: plegada, dentro y antes del texto", Array.from(foldedC.querySelectorAll(":scope > div")).map((d) => d.className || text(d)), ["strakes-stat-counters", "Te transformas."]);
	const cardC = (await draw({ ...wild, counters }, { blocks: [{ type: "section", field: "traits", cards: true }] })).querySelector(".strakes-stat-card .strakes-stat-entry") as HTMLElement;
	t("contadores: en tarjeta, antes del texto", Array.from(cardC.querySelectorAll(":scope > div > *")).map((x) => x.className || x.tagName), ["strakes-stat-counters", "P"]);
	t(
		"contadores: una casilla y un contador con lo que queda",
		[fe.querySelectorAll(".strakes-stat-counters input[type=checkbox]").length, fe.querySelector<HTMLInputElement>(".strakes-stat-count-input")?.value],
		[1, "6"],
	);

	t(
		"ancho completo: el bloque suelto y la capa del grupo con el bloque",
		Array.from(root.children).map((c) => [c.classList.contains("is-full-width"), text(c)]),
		[
			[true, ""],
			[false, "a"],
			[true, "b"],
			[false, "c"],
		],
	);
})();
