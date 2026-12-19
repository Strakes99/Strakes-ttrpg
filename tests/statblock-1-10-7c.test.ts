// 1.10, paso 7c: tarjetas con datos en grande (datos destacados, título centrado, fila de Usos y Usados), en jsdom.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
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
async function draw(entry: Record<string, unknown>, template: Partial<StatblockTemplate>, onUse?: (ref: unknown, used: number) => void): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", pc: true, entries: [{ kind: "traits", ...entry }] }, "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog });
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1, onUse as never);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const cells = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-bignum")).map((c) => [text(c.querySelector(".strakes-stat-bignum-value")), text(c.querySelector(".strakes-stat-bignum-label"))]);

const wild = { name: "Forma Salvaje", text: "Te transformas.", uses: 2, recovery: ["long"], highlights: [{ label: "Formas", value: 6 }, { label: "", value: "" }] };
const big: Partial<StatblockTemplate> = { blocks: [{ type: "section", field: "traits", cards: true, bigData: true, centerTitle: true }] };

void (async () => {
	// Los datos: los vacíos no se leen; el valor, en texto.
	const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ ...wild, highlights: [{ label: "Formas", value: 6 }, {}, "x", { value: "+7" }] }] }, "X");
	t("datos: los que tienen etiqueta o valor, en texto", sb.entries[0].highlights, [{ label: "Formas", value: "6" }, { label: "", value: "+7" }]);
	t("datos: una entrada con solo datos se lee", readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ highlights: [{ label: "A", value: "1" }] }] }, "X").entries.length, 1);

	// La plantilla guarda las dos opciones de las secciones y de las entradas sueltas.
	const tpl = normalizeTemplate({ name: "P", blocks: [{ type: "section", field: "traits", cards: true, centerTitle: true, bigData: true }, { type: "entry", section: "traits", name: "A", card: true, bigData: true }] });
	t("plantilla: las opciones se leen", tpl?.blocks, [
		{ type: "section", field: "traits", cards: true, centerTitle: true, bigData: true },
		{ type: "entry", section: "traits", name: "A", card: true, bigData: true },
	]);

	// Con «Datos en grande»: los datos y luego los usos, con su estilo (pedido al probar el 7c). En casillas (automático,
	// hasta 5): una celda con las casillas en grande y «Usos» debajo; sin casillas junto al nombre.
	const card = (await draw(wild, big)).querySelector(".strakes-stat-card") as HTMLElement;
	t("fila en casillas: los datos y una celda con las casillas", cells(card), [["6", "Formas"], ["", "Usos"]]);
	t("fila en casillas: las casillas en la celda, ninguna junto al nombre", [card.querySelectorAll(".strakes-stat-bignum-value.is-boxes .strakes-stat-box").length, card.querySelectorAll(".strakes-stat-card-title input").length], [2, 0]);
	t("fila: el número con «Texto grande» y la etiqueta con «Etiquetas de cuadro»", [!!card.querySelector(".strakes-stat-bignum-value.strakes-stat-as-large"), !!card.querySelector(".strakes-stat-bignum-label.strakes-stat-as-boxLabel")], [true, true]);
	t("título centrado", card.classList.contains("is-centered"), true);
	t("fila: debajo del nombre; la recuperación, debajo de ella aunque la plantilla la ponga tras el nombre", Array.from(card.children).map((c) => c.className), ["strakes-stat-card-title", "strakes-stat-bignums is-below", "strakes-stat-recovery", "strakes-stat-entry"]);
	t("fila: el nombre sin el paréntesis de los usos", text(card.querySelector(".strakes-stat-card-title")), "Forma Salvaje");
	t("fila: sin usos en ella, el nombre con su paréntesis", text((await draw({ ...wild, uses: undefined, recovery: [5] }, big)).querySelector(".strakes-stat-card-title")), "Forma Salvaje (Recarga 5–6)");
	t("fila: «(2 usos)» sin recuperación no sale en el nombre", text((await draw({ ...wild, recovery: [] }, big)).querySelector(".strakes-stat-card-title")), "Forma Salvaje");

	// En contador: Usos y Usados (con «Contador: Usados») o Restantes (lo que queda, por defecto).
	const counterUsed: Partial<StatblockTemplate> = { ...big, usesDisplay: "counter", counterShows: "used" };
	const usedCard = (await draw(wild, counterUsed)).querySelector(".strakes-stat-card") as HTMLElement;
	t("fila en contador: Usos y Usados, en blanco con nada gastado", cells(usedCard), [["6", "Formas"], ["2", "Usos"], ["", "Usados"]]);
	t("fila en contador, lo que queda: Usos y Restantes", cells((await draw(wild, { ...big, usesDisplay: "counter" })) as HTMLElement).slice(1).map((c) => c[1]), ["Usos", "Restantes"]);
	t("fila en contador, lo que queda: el total sin gastar", ((await draw(wild, { ...big, usesDisplay: "counter" })).querySelector(".strakes-stat-bignum-input") as HTMLInputElement).value, "2");

	// Escribir en Usados guarda lo gastado (sin pasar del total); con 0, en blanco. En Restantes, guarda lo gastado.
	const saved: number[] = [];
	const editable = (await draw(wild, counterUsed, (_ref, used) => saved.push(used))).querySelector(".strakes-stat-bignum-input") as HTMLInputElement;
	editable.value = "5";
	editable.dispatchEvent(new dom.window.Event("change"));
	editable.value = "0";
	editable.dispatchEvent(new dom.window.Event("change"));
	t("Usados: guarda lo gastado, como mucho el total", [saved, editable.value], [[2, 0], ""]);
	const savedLeft: number[] = [];
	const left = (await draw(wild, { ...big, usesDisplay: "counter" }, (_ref, used) => savedLeft.push(used))).querySelector(".strakes-stat-bignum-input") as HTMLInputElement;
	left.value = "1";
	left.dispatchEvent(new dom.window.Event("change"));
	t("Restantes: guarda lo gastado", savedLeft, [1]);
	// Sin la opción, la tarjeta queda como antes: casillas junto al nombre y sin fila.
	const plain = (await draw(wild, { blocks: [{ type: "section", field: "traits", cards: true }] })).querySelector(".strakes-stat-card") as HTMLElement;
	t("sin la opción: casillas junto al nombre, sin fila ni centrado", [plain.querySelectorAll(".strakes-stat-card-title input").length, plain.querySelector(".strakes-stat-bignums"), plain.classList.contains("is-centered")], [2, null, false]);

	// Sin datos ni usos, sin fila; con solo una recarga, su casilla sigue junto al nombre.
	t("sin datos ni usos: sin fila", (await draw({ name: "Rasgo", text: "T." }, big)).querySelector(".strakes-stat-bignums"), null);
	const recharge = (await draw({ name: "Aliento", text: "T.", recovery: [5] }, big)).querySelector(".strakes-stat-card") as HTMLElement;
	t("solo recarga: la casilla junto al nombre, sin fila", [recharge.querySelectorAll(".strakes-stat-card-title input").length, recharge.querySelector(".strakes-stat-bignums")], [1, null]);

	// Solo datos, sin usos: la fila con los datos.
	t("solo datos: la fila sin Usos ni Usados", cells((await draw({ name: "Ataque", highlights: [{ label: "Ataque", value: "+7" }] }, big)) as HTMLElement), [["+7", "Ataque"]]);

	// Contadores en la fila (pedido al probar el 7c): con su estilo. En casillas, una celda con sus casillas y su nombre
	// debajo; en contador, su nombre encima de Usos y Usados. Su recuperación, debajo de la fila; los que no tienen usos
	// siguen en sus líneas.
	const fey = { name: "Tocado por las Hadas", text: "T.", counters: [{ name: "Bendición", uses: 1, recovery: ["long"] }, { name: "Paso Brumoso", uses: 1, recovery: ["long"] }, { name: "Nota" }] };
	const feyCard = (await draw(fey, { ...big, recovery: "below" })).querySelector(".strakes-stat-card") as HTMLElement;
	t("contadores en casillas: una celda cada uno, con su nombre debajo", cells(feyCard), [["", "Bendición"], ["", "Paso Brumoso"]]);
	t("contadores en casillas: sus casillas en grande", feyCard.querySelectorAll(".strakes-stat-bignum-value.is-boxes .strakes-stat-box").length, 2);
	const feyCounter = (await draw(fey, { ...big, recovery: "below", usesDisplay: "counter", counterShows: "used" })).querySelector(".strakes-stat-card") as HTMLElement;
	t("contadores en contador: su nombre encima de cada grupo", Array.from(feyCounter.querySelectorAll(".strakes-stat-bignum-group-label")).map((x) => text(x)), ["Bendición", "Paso Brumoso"]);
	t("contadores en contador: Usos y Usados en cada uno", cells(feyCounter), [["1", "Usos"], ["", "Usados"], ["1", "Usos"], ["", "Usados"]]);	const twoFey = (await draw({ ...fey, counters: fey.counters.slice(0, 2) }, { ...big, recovery: "below" })).querySelector(".strakes-stat-card") as HTMLElement;
	t("contadores en la fila: la recuperación de todos, una vez debajo de la fila", Array.from(twoFey.querySelectorAll(":scope > .strakes-stat-recovery")).map((x) => text(x)), ["Descanso largo: todos los usos"]);
	t("contadores en la fila: la misma recuperación en los de la fila, una vez (el que no tiene usos no cuenta)", Array.from(feyCard.querySelectorAll(":scope > .strakes-stat-recovery")).map((x) => text(x)), ["Descanso largo: todos los usos"]);
	const mixedFey = (await draw({ ...fey, counters: [fey.counters[0], { name: "Paso Brumoso", uses: 1, recovery: ["short"] }] }, big)).querySelector(".strakes-stat-card") as HTMLElement;
	t("contadores en la fila, recuperaciones distintas: la de cada uno con su nombre, aunque la plantilla la ponga tras el nombre", [Array.from(mixedFey.querySelectorAll(":scope > .strakes-stat-recovery")).map((x) => text(x)), cells(mixedFey).map((c) => c[1])], [["Bendición: Descanso largo: todos los usos", "Paso Brumoso: Descanso corto: todos los usos"], ["Bendición", "Paso Brumoso"]]);
	t("contadores en la fila: el que no tiene usos, en su línea", Array.from(feyCard.querySelectorAll(".strakes-stat-counter-name")).map((x) => text(x)), ["Nota"]);
	t("contadores sin «Datos en grande»: en sus líneas", (await draw(fey, { blocks: [{ type: "section", field: "traits", cards: true }] })).querySelectorAll(".strakes-stat-counter-name").length, 3);

	// Título centrado: el origen baja a la línea de la recuperación (o a la suya); sin centrar, en el título.
	const origin = { ...wild, origin: { type: "feat", name: "Tocado por las Hadas" } };
	const centered = (await draw(origin, { ...big, showOrigin: true, recovery: "below" })).querySelector(".strakes-stat-card") as HTMLElement;
	t("centrado: el origen, no en el título", centered.querySelector(".strakes-stat-card-title .strakes-stat-origin"), null);
	t("centrado: el origen, al principio de la primera línea de recuperación", centered.querySelector(".strakes-stat-recovery")?.firstElementChild?.className, "strakes-stat-origin");
	const alone = (await draw({ ...origin, uses: undefined, recovery: [] }, { ...big, showOrigin: true })).querySelector(".strakes-stat-card") as HTMLElement;
	t("centrado sin líneas de recuperación: el origen en su línea", !!alone.querySelector(".strakes-stat-origin-line > .strakes-stat-origin"), true);
	const notCentered = (await draw(origin, { blocks: [{ type: "section", field: "traits", cards: true, bigData: true }], showOrigin: true })).querySelector(".strakes-stat-card") as HTMLElement;
	t("sin centrar: el origen en el título", !!notCentered.querySelector(".strakes-stat-card-title .strakes-stat-origin"), true);

	// «Datos destacados: En línea»: una línea entre la recuperación y el texto; en las tarjetas grandes, en la fila.
	t("plantilla: «Datos destacados» se lee (en línea por defecto desde el 11c.3i2; ocultos, `hidden`)", [normalizeTemplate({ name: "P", highlights: "hidden", blocks: [] })?.highlights, normalizeTemplate({ name: "P", highlights: "inline", blocks: [] })?.highlights], ["hidden", undefined]);
	const inlineEntry = (await draw({ ...wild, highlights: [{ label: "Formas", value: 6 }, { label: "Ataque", value: "+7" }] }, { recovery: "below" })).querySelector(".strakes-stat-entry") as HTMLElement;
	const kids = Array.from(inlineEntry.querySelectorAll(":scope > div > *")).map((x) => x.className || x.tagName);
	t("en línea: nombre, recuperación, datos y texto, por este orden", kids, ["P", "strakes-stat-recovery", "strakes-stat-datums", "P"]);
	t("en línea: el texto de la línea", text(inlineEntry.querySelector(".strakes-stat-datums")), "Formas 6 · Ataque +7");
	const inlineAfter = (await draw(wild, {})).querySelector(".strakes-stat-entry") as HTMLElement;
	t("en línea, recuperación tras el nombre: el nombre solo en su línea y los datos debajo", Array.from(inlineAfter.querySelectorAll(":scope > div > *")).map((x) => x.className || x.tagName), ["P", "strakes-stat-datums", "P"]);
	t("«No se ven» (`hidden`): no se ven", (await draw(wild, { highlights: "hidden" })).querySelector(".strakes-stat-datums"), null);
	const inlineCard = (await draw(wild, { blocks: [{ type: "section", field: "traits", cards: true }] })).querySelector(".strakes-stat-card") as HTMLElement;
	t("en línea en una tarjeta sin «Datos en grande»: la línea", text(inlineCard.querySelector(".strakes-stat-datums")), "Formas 6");
	const bigInline = (await draw(wild, big)).querySelector(".strakes-stat-card") as HTMLElement;
	t("en línea con «Datos en grande»: solo en la fila", [bigInline.querySelector(".strakes-stat-datums"), cells(bigInline)[0]], [null, ["6", "Formas"]]);
})();
