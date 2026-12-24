// 1.10, paso 11a: «Tabla de conjuros» (maqueta 6.4): plantilla, datos de cada fila, maqueta y dibujo.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { templateUsage } from "../src/statblock/formVisibility";
import { newBlock } from "../src/statblock/templateEdit";
import { readSpell, Spell } from "../src/spells/data";
import { spellRowData, spellRowFor } from "../src/spells/layout";
import { lookGroupAt } from "../src/statblock/lookPick";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createElement("p")).textContent = text;
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;

// Las notas de conjuro, por nombre (como `SpellIndex.read`).
const notes: Record<string, Record<string, unknown>> = {
	Bendición: { spell: "dnd5e-2024", level: 1, casting_time: { amount: 1, unit: "action" }, range: { type: "distance", amount: 30 }, duration: { type: "timed", amount: 1, unit: "minute", concentration: true } },
	"Palabra Sanadora": { spell: "dnd5e-2024", level: 1, casting_time: { unit: "bonus_action" }, range: { type: "distance", amount: 60 }, healing: { dice: "2d4", mod: true } },
	Enredar: { spell: "dnd5e-2024", level: 1, casting_time: { unit: "action" }, range: { type: "distance", amount: 90 }, save: ["str"], duration: { type: "timed", amount: 1, unit: "minute", concentration: true } },
	"Destello Estelar": { spell: "dnd5e-2024", level: 0, casting_time: { unit: "action" }, range: { type: "distance", amount: 60 }, damage: [{ parts: [{ dice: "1d8", type: "radiant" }] }] },
	Guía: { spell: "dnd5e-2024", level: 0, casting_time: { unit: "action" }, range: { type: "touch" }, duration: { type: "timed", amount: 1, unit: "minute", concentration: true } },
	"Espíritus Guardianes": { spell: "dnd5e-2024", level: 3, casting_time: { unit: "action" }, range: { type: "self" }, area: { shape: "emanation", size: 15 }, save: ["wis"], damage: [{ parts: [{ dice: "3d8", type: "radiant" }] }, { parts: [{ dice: "3d8", type: "necrotic" }] }] },
	"Detectar Magia": { spell: "dnd5e-2024", level: 1, ritual: true, casting_time: { unit: "action" }, range: { type: "self" }, area: { shape: "emanation", size: 30 } },
	Augurio: { spell: "dnd5e-2024", level: 2, ritual: true, casting_time: { amount: 1, unit: "minute" }, range: { type: "self" } },
	Otro: { spell: "pf2e", level: 1 },
};
const reader = { read: (name: string): Spell | undefined => (notes[name] ? readSpell(notes[name], name) : undefined) };
const spellRow = spellRowFor(reader);

const druid = {
	name: "Conjuros de Druida",
	ability: "wis",
	levels: [
		{ level: 1, slots: 4, spells: [{ spell: "{@spell Bendición}", prepared: true }, { spell: "{@spell Palabra Sanadora}", always: true }, "{@spell Enredar}", "{@spell Sin Nota}"] },
		{ level: 0, spells: [{ spell: "{@spell Destello Estelar}", prepared: true }, "Guía (solo aliados)"] },
	],
};
const cleric = { name: "Conjuros de Clérigo", ability: "wis", levels: [{ level: 1, slots: 2, spells: [{ spell: "{@spell Detectar Magia}", prepared: true }] }, { level: 3, slots: 2, spells: [{ spell: "{@spell Espíritus Guardianes}", prepared: true }] }] };
const note = (pc: boolean) => ({ statblock: "dnd5e-2024", name: "X", pc, wis: 16, spellcasting: [druid, cleric] });
const blocksWith = (table: Record<string, unknown> = {}) => [{ type: "spellTable", ...table }] as StatblockTemplate["blocks"];
const layoutOf = (pc: boolean, table: Record<string, unknown> = {}, blocks = blocksWith(table)) => statblockLayout(readStatblock(note(pc), "X"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog, spellRow });
async function draw(pc: boolean, table: Record<string, unknown> = {}, onMark?: (ref: unknown, on: boolean) => void, blocks?: StatblockTemplate["blocks"]): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layoutOf(pc, table, blocks), "x.md", {} as never, 1, undefined, false, undefined, undefined, onMark as never);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
// Sin linkify, la marca de enlace queda tal cual: solo el nombre.
const rows = (el: Element) => Array.from(el.querySelectorAll("tbody tr")).map((r) => Array.from(r.querySelectorAll("td")).map((td) => text(td)?.replace(/\{@spell (.+?)\}/, "$1") ?? null));

void (async () => {
	// Plantilla: se lee con sus opciones; las columnas que no son, fuera; nuevo, sin opciones; usa la sección de conjuros.
	const tpl = normalizeTemplate({ name: "T", blocks: [{ type: "spellTable", preparedOnly: true, fold: "closed", hide: ["save", "x", "ritual"] }, { type: "spellTable", fold: "x", hide: "save" }] });
	t("plantilla: opciones; las columnas, en su orden", tpl?.blocks, [{ type: "spellTable", preparedOnly: true, fold: "closed", hide: ["ritual", "save"] }, { type: "spellTable" }]);
	t("plantilla: bloque nuevo", newBlock("spellTable", []), { type: "spellTable" });
	t("plantilla: muestra los conjuros en el formulario", templateUsage({ blocks: blocksWith() }).sections.has("spellcasting"), true);

	// Datos de una fila.
	const row = (name: string) => spellRowData(reader.read(name) as Spell, BUILTIN_TEMPLATE);
	t("fila: acción, alcance, concentración", row("Bendición"), { ritual: false, concentration: true, time: "A", icon: { key: "actions", label: "Acción" }, range: "30 pies", rangeParts: { text: "30 pies", self: false }, save: "", damage: [], healing: [], conditions: "", short: "" });
	t("fila: acción adicional y curación", [row("Palabra Sanadora").time, row("Palabra Sanadora").icon?.key, row("Palabra Sanadora").healing], ["AA", "bonus_actions", [{ text: "2d4 + mod. curación", damage: "healing" }]]);
	t("fila: salvación, con su nombre completo", row("Enredar").save, "Fuerza");
	t("fila: personal con área, sin «Personal»", [row("Espíritus Guardianes").range, row("Detectar Magia").range], ["Emanación 15 pies", "Emanación 30 pies"]);
	t("fila: daño de dos opciones, con su color", row("Espíritus Guardianes").damage, [
		{ text: "3d8 radiante", damage: "radiant" },
		{ text: " o " },
		{ text: "3d8 necrótico", damage: "necrotic" },
	]);
	t("fila: minutos, sin icono; ritual", [row("Augurio").time, row("Augurio").icon, row("Augurio").ritual], ["1 min", undefined, true]);
	t("fila: sin nota o de otro sistema, nada", [spellRow("Sin Nota", undefined, BUILTIN_TEMPLATE), spellRow("Otro", undefined, BUILTIN_TEMPLATE)], [undefined, undefined]);

	// Maqueta: los niveles de los dos bloques, juntos y en orden; el estado de un PJ; sin la tabla en la plantilla, nada.
	const lay = layoutOf(true);
	t("maqueta: niveles juntos y en orden", lay.spellTable?.map((l) => [l.label, l.rows.map((r) => r.name)]), [
		["Trucos", ["Destello Estelar", "Guía"]],
		["Conjuros de nivel 1", ["Bendición", "Palabra Sanadora", "Enredar", "Sin Nota", "Detectar Magia"]],
		["Conjuros de nivel 3", ["Espíritus Guardianes"]],
	]);
	t("maqueta: lo preparado de un PJ", lay.spellTable?.[1].rows.map((r) => r.state), ["prepared", "always", "unprepared", "unprepared", "prepared"]);
	t("maqueta: dónde se prepara (bloque y nivel de cada uno)", [lay.spellTable?.[1].rows[2].prep?.ref, lay.spellTable?.[1].rows[4].prep?.ref, lay.spellTable?.[1].rows[1].prep], [{ kind: "spell", block: 0, level: 0, spell: 2 }, { kind: "spell", block: 1, level: 0, spell: 0 }, undefined]);
	t("maqueta: sin enlace, por el nombre escrito (sin la nota de detrás)", [lay.spellTable?.[0].rows[1].note, lay.spellTable?.[0].rows[1].data?.range], [" (solo aliados)", "Toque"]);
	t("maqueta: una criatura, sin estado", layoutOf(false).spellTable?.[1].rows.map((r) => r.state), [undefined, undefined, undefined, undefined, undefined]);
	t("maqueta: sin el bloque, sin tabla", statblockLayout(readStatblock(note(true), "X"), { template: BUILTIN_TEMPLATE, catalog, spellRow }).spellTable, undefined);

	// Dibujo: cabecera, filas, «—» sin nota, ★/●/○, daño con color.
	const sheet = await draw(true);
	t("dibujo: un título por nivel, con «Nombres de entrada»", Array.from(sheet.querySelectorAll(".strakes-stat-spell-level > .strakes-stat-spell-level-title > .strakes-stat-entry-name")).map(text), ["Trucos", "Conjuros de nivel 1", "Conjuros de nivel 3"]);
	// Sin «Título», el de por defecto (paso 11c.3i3a, T1); con «Mostrar el título» apagado, ninguno.
	t("dibujo: sin «Título», «Conjuros»", Array.from(sheet.querySelectorAll(".strakes-stat-section-title")).map(text), ["Conjuros"]);
	t("dibujo: sin mostrar el título, ninguno", (await draw(true, { showTitle: false, title: "Hechizos" })).querySelector(".strakes-stat-section-title"), null);
	const titled = await draw(true, { title: " Hechizos " });
	t("«Título»: encima, como título de sección", [titled.querySelector(".strakes-stat-spell-tables > .strakes-stat-section-title:first-child")?.textContent, titled.querySelectorAll(".strakes-stat-section-title").length], ["Hechizos", 1]);
	t("«Título»: se lee de la plantilla", normalizeTemplate({ name: "T", blocks: [{ type: "spellTable", title: "Hechizos" }] })?.blocks, [{ type: "spellTable", title: "Hechizos" }]);

	// Las tarjetas (pedido al probarlo): el nombre con «Nombres de entrada», y un clic en él abre ese grupo.
	const cards = dom.window.document.createElement("div");
	await renderStatblock({} as never, cards, statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ kind: "traits", name: "Furia", text: "Ruge." }] }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "traits", cards: true }] }, catalog }), "x.md", {} as never, 1);
	const cardName = cards.querySelector(".strakes-stat-card-title > .strakes-stat-entry-name");
	t("tarjeta: el nombre con «Nombres de entrada»", text(cardName), "Furia");
	t("tarjeta: el clic abre «Nombres de entrada»", lookGroupAt(cardName, cards, true), "entryName");
	t("dibujo: cabecera", Array.from(sheet.querySelectorAll(".strakes-stat-spell-table")[1].querySelectorAll("th")).map(text), ["P", "Conjuro", "R", "Tiempo", "C", "Alcance", "Salvación", "Efecto"]);
	t("dibujo: filas del nivel 1", rows(sheet.querySelectorAll(".strakes-stat-spell-table")[1]), [
		["●", "Bendición", "", "A", "●", "30 pies", "—", "—"],
		["★", "Palabra Sanadora", "", "AA", "", "60 pies", "—", "2d4 + mod. curación"],
		["○", "Enredar", "", "A", "●", "90 pies", "Fuerza", "—"],
		["○", "Sin Nota", "—", "—", "—", "—", "—", "—"],
		["●", "Detectar Magia", "●", "A", "", "Emanación 30 pies", "—", "—"],
	]);
	t("dibujo: el enlace queda para linkify", sheet.querySelector(".strakes-stat-spell-table td.is-name")?.textContent, "{@spell Destello Estelar}");
	// 11c.6 (punto 1 de la lista del 11d): el icono, solo con los iconos de acción de la plantilla («Apariencia»).
	t("dibujo: sin los iconos de acción, sin icono", sheet.querySelector("td.is-time .strakes-stat-icon"), null);
	{
		const withIcons = { ...layoutOf(true), appearance: { icons: true } };
		const parent = dom.window.document.createElement("div");
		await renderStatblock({} as never, parent, withIcons, "x.md", {} as never, 1);
		t("dibujo: con los iconos de acción, icono de la acción", parent.querySelector("td.is-time .strakes-stat-icon")?.className, "strakes-stat-icon is-actions");
	}
	t("dibujo: la curación y el daño, con su clase", [sheet.querySelectorAll(".strakes-stat-spell-table")[1].querySelector("td.is-effect span")?.className.includes("is-healing"), sheet.querySelector("td.is-effect span")?.className.includes("is-radiant")], [true, true]);

	// Opciones: solo los preparados; columnas ocultas; una criatura sin P; plegable.
	const prepared = await draw(true, { preparedOnly: true, hide: ["ritual", "save", "effect"] });
	t("solo los preparados y sin columnas", rows(prepared.querySelectorAll(".strakes-stat-spell-table")[1]), [
		["●", "Bendición", "A", "●", "30 pies"],
		["★", "Palabra Sanadora", "AA", "", "60 pies"],
		["●", "Detectar Magia", "A", "", "Emanación 30 pies"],
	]);
	// «Aparte» (paso 12a): los demás, en las mismas tablas, en un desplegable cerrado al final.
	const apart = await draw(true, { preparedOnly: "folded" }, () => {});
	const restEl = apart.querySelector(".strakes-stat-spell-tables > details.strakes-stat-rest") as HTMLDetailsElement;
	const count = (el: Element, sel: string) => el.querySelectorAll(sel).length;
	t("aparte: el desplegable, cerrado, con la cuenta", [restEl.open, text(restEl.querySelector("summary")), restEl.nextElementSibling], [false, "Sin preparar (3)", null]);
	t("aparte: arriba los preparados y dentro los demás", [count(apart, ":scope .strakes-stat-spell-tables > .strakes-stat-spell-level tbody tr"), count(restEl, "tbody tr"), Array.from(restEl.querySelectorAll("td.is-prepared")).every((x) => text(x) === "○")], [5, 3, true]);
	t("aparte: se preparan pulsándolos", count(restEl, "td.is-prepared .is-action"), 3);
	(restEl.querySelector("summary") as HTMLElement).click();
	t("aparte: al redibujar, sigue abierto", ((await draw(true, { preparedOnly: "folded" })).querySelector("details.strakes-stat-rest") as HTMLDetailsElement).open, true);
	t("aparte: se lee de la plantilla", normalizeTemplate({ name: "T", blocks: ["folded", true, "x"].map((preparedOnly) => ({ type: "spellTable", preparedOnly })) })?.blocks, [{ type: "spellTable", preparedOnly: "folded" }, { type: "spellTable", preparedOnly: true }, { type: "spellTable" }]);
	t("aparte: en una criatura, sin desplegable", (await draw(false, { preparedOnly: "folded" })).querySelector("details"), null);
	const creature = await draw(false);
	t("criatura: sin la columna P", Array.from(creature.querySelector(".strakes-stat-spell-table")?.querySelectorAll("th") ?? []).map(text)[0], "Conjuro");
	const folded = await draw(true, { fold: "closed" });
	t("plegable: cerrado, con el título como resumen", Array.from(folded.querySelectorAll("details.strakes-stat-spell-level")).map((d) => [(d as HTMLDetailsElement).open, text(d.querySelector("summary"))]), [
		[false, "Trucos"],
		[false, "Conjuros de nivel 1"],
		[false, "Conjuros de nivel 3"],
	]);
	t("plegable: abierto", Array.from((await draw(true, { fold: "open" })).querySelectorAll("details")).map((d) => (d as HTMLDetailsElement).open), [true, true, true]);
	t("sin plegar, sin desplegable", (await draw(true)).querySelector("details"), null);

	// Pulsar el símbolo de P (11c.3c: un botón): prepara o quita; los siempre preparados, no; sin onMark (vistas previas), no se pulsa.
	const marks: [unknown, boolean][] = [];
	const live = await draw(true, {}, (ref, on) => marks.push([ref, on]));
	const p = Array.from(live.querySelectorAll(".strakes-stat-spell-table")[1].querySelectorAll("td.is-prepared")) as HTMLElement[];
	// 11c.6 (punto 3 de la lista del 11d): en P, solo el símbolo, sin nada detrás (la ★ ensanchaba la fila).
	t("P: solo el símbolo, sin nada detrás", p.map((cell) => [cell.childNodes.length, cell.firstElementChild?.className.includes("strakes-stat-mark-symbol")]), p.map(() => [1, true]));
	for (const cell of p) (cell.querySelector(".is-action") as HTMLElement | null)?.click();
	t("P: prepara los sin preparar y quita los preparados", marks, [
		[{ kind: "spell", block: 0, level: 0, spell: 0 }, false],
		[{ kind: "spell", block: 0, level: 0, spell: 2 }, true],
		[{ kind: "spell", block: 0, level: 0, spell: 3 }, true],
		[{ kind: "spell", block: 1, level: 0, spell: 0 }, false],
	]);
	t("P: sin onMark, solo el símbolo", [sheet.querySelector("td.is-prepared .is-action"), sheet.querySelectorAll("td.is-prepared .strakes-stat-mark-symbol").length > 0], [null, true]);

	// Dos veces en la plantilla, dentro de un grupo: cada una con sus opciones.
	const twice = await draw(true, {}, undefined, [{ type: "group", blocks: [{ type: "spellTable", preparedOnly: true }, { type: "spellTable", fold: "closed" }] }] as StatblockTemplate["blocks"]);
	t("dos tablas", Array.from(twice.querySelectorAll(".strakes-stat-spell-tables")).map((w) => w.querySelectorAll("tbody tr").length), [5, 8]);
})();
