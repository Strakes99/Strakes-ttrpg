// 1.10, paso 9b: la tarjeta de lanzamiento de conjuros (maqueta 6.5): «Mostrar como» de los niveles, «Espacios en la tarjeta»,
// la característica, el ataque y la CD en celdas, y el subtítulo «Conjuros preparados».
import { dom } from "./jsdom-dom";
import { Component, MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(block, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const druid = (pact?: Record<string, unknown>) => ({
	name: "Conjuros de Druida",
	ability: "wis",
	dc: 14,
	attack: 6,
	cantrips_max: 3,
	prepared_max: 2,
	text: "Lanzas conjuros de druida.",
	footer: "Cambiar tus conjuros preparados.",
	levels: [
		{ level: 0, spells: [{ spell: "{@spell Destello Estelar}", prepared: true }, "{@spell Látigo de Espinas}"] },
		{ level: 1, slots: 4, spells: [{ spell: "{@spell Bendición}", prepared: true }, { spell: "{@spell Palabra Sanadora}", always: true }, "{@spell Enredar}"] },
		{ level: 3, slots: 2, spells: [], ...pact },
	],
});
const note = (pact?: Record<string, unknown>) => ({ statblock: "dnd5e-2024", name: "X", pc: true, wis: 16, spellcasting: [druid(pact)] });
const sections = (section: Record<string, unknown>) => [{ type: "section", field: "spellcasting", ...section }] as StatblockTemplate["blocks"];
const layoutOf = (section: Record<string, unknown> = {}, pact?: Record<string, unknown>, template: Partial<StatblockTemplate> = {}) =>
	statblockLayout(readStatblock(note(pact), "X"), { template: { ...BUILTIN_TEMPLATE, ...template, blocks: sections(section) }, catalog });
async function draw(section: Record<string, unknown> = {}, pact?: Record<string, unknown>, template: Partial<StatblockTemplate> = {}): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, parent, layoutOf(section, pact, template), "x.md", new Component() as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
// El símbolo de una marca va unido a su nombre con U+2060 (sin anchura; 11c.6): aquí, como el espacio que se ve.
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\s\u2060]+/g, " ").trim() ?? null;
const lines = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-spell-line")).map(text);
const cells = (row: Element | null | undefined) => Array.from(row?.querySelectorAll(".strakes-stat-bignum") ?? []).map((c) => Array.from(c.children).map(text).filter(Boolean).join(" "));
const card = { cards: true, bigData: true };

void (async () => {
	// Lectura: «Mostrar como» del nivel.
	const levels = readStatblock(note({ uses_display: "counter" }), "X").spellcasting[0].levels;
	t("lectura: «Mostrar como» del nivel", levels.map((l) => l.uses_display ?? null), [null, null, "counter"]);
	t("lectura: un valor que no es, fuera", readStatblock(note({ uses_display: "x" }), "X").spellcasting[0].levels[2].uses_display, undefined);

	// Maqueta: el número del nivel, la característica entera, la CD y el ataque sin etiqueta; un nivel en contador.
	const spell = (l: ReturnType<typeof layoutOf>) => l.sections.flatMap((s) => s.entries)[0].spell;
	const plain = spell(layoutOf());
	t("maqueta: el número de cada nivel", plain?.lines.map((l) => l.num ?? null), [0, 1, 3]);
	t("maqueta: característica, CD y ataque para la tarjeta", [plain?.ability, plain?.dc, plain?.attack], ["Sabiduría", "14", "+6"]);
	t("maqueta: sin «Mostrar como», casillas", plain?.lines.map((l) => l.boxes?.counter ?? null), [null, null, null]);
	t("maqueta: un nivel en contador", spell(layoutOf({}, { uses_display: "counter" }))?.lines[2].boxes?.counter, true);
	t("maqueta: «Usos» de la plantilla en contador, también los niveles", spell(layoutOf({}, undefined, { usesDisplay: "counter", counterShows: "used" }))?.lines[1].boxes, {
		total: 4,
		used: 0,
		ref: { kind: "level", block: 0, index: 1 },
		counter: true,
		countUsed: true,
	});
	t("maqueta: el nivel en casillas manda sobre la plantilla", spell(layoutOf({}, { uses_display: "boxes" }, { usesDisplay: "counter" }))?.lines[2].boxes?.counter, undefined);

	// Plantilla: «Espacios en la tarjeta».
	const tpl = normalizeTemplate({ name: "P", blocks: [{ type: "section", field: "spellcasting", cards: true, bigData: true, slotsLayout: "columns" }] });
	t("plantilla: «Espacios en la tarjeta»", tpl?.blocks, [{ type: "section", field: "spellcasting", bigData: true, cards: true, slotsLayout: "columns" }]);

	// Sin «Datos en grande», como antes: la fila de la CD y el ataque, sin tarjeta.
	const before = await draw({ cards: true });
	t("sin datos en grande: sin tarjeta", [before.querySelector(".strakes-stat-spell-ability"), before.querySelectorAll(".strakes-stat-bignums").length, !!before.querySelector(".strakes-stat-spell-stats")], [null, 0, true]);

	// Con «Datos en grande»: las cuentas, la característica, ataque y CD, y las listas con sus casillas (sin columnas).
	const big = await draw(card);
	const entry = big.querySelector(".strakes-stat-card .strakes-stat-entry") as HTMLElement;
	const rows = Array.from(entry.querySelectorAll(":scope > .strakes-stat-bignums"));
	t("tarjeta: trucos y preparados en celdas (el máximo)", cells(rows[0]), ["3 Trucos conocidos", "2 Conjuros preparados"]);
	t("tarjeta: la característica", text(entry.querySelector(".strakes-stat-spell-ability")), "Característica de lanzamiento: Sabiduría");
	t("tarjeta: la característica, con sus estilos", Array.from(entry.querySelectorAll(".strakes-stat-spell-ability > span")).map((s) => s.className), ["strakes-stat-as-label", "strakes-stat-as-text"]);
	t("tarjeta: ataque y CD en celdas", cells(rows[1]), ["+6 Bonificador de ataque", "14 Dificultad de salvación"]);
	t("tarjeta: sin la fila de CD y ataque de antes", entry.querySelector(".strakes-stat-spell-stats"), null);
	const order = Array.from(entry.children).map((c) => c.className.split(" ")[0]);
	t("tarjeta: el orden (texto, cuentas, característica, ataque y CD, listas, pie)", order, [
		"",
		"strakes-stat-bignums",
		"strakes-stat-spell-ability",
		"strakes-stat-bignums",
		"strakes-stat-spell-line",
		"strakes-stat-spell-line",
		"strakes-stat-spell-line",
		"",
	]);
	t("tarjeta: sin columnas, los espacios en sus líneas", entry.querySelectorAll(".strakes-stat-spell-line .strakes-stat-box").length, 6);
	t("tarjeta: sin columnas, sin «Espacios de conjuro»", entry.querySelector(".strakes-stat-spell-slots"), null);
	t("tarjeta: marcados y máximo", cells((await draw({ ...card, spellCounts: "marked" })).querySelector(".strakes-stat-entry > .strakes-stat-bignums")), ["1 / 3 Trucos conocidos", "1 / 2 Conjuros preparados"]);

	// «Espacios en la tarjeta»: el título, una columna por nivel con espacios (el número arriba y sus casillas) y las líneas
	// sin casillas ni el número de espacios; un nivel sin conjuros, solo arriba.
	const cols = await draw({ ...card, slotsLayout: "columns" });
	const slots = cols.querySelector(".strakes-stat-spell-slots") as HTMLElement;
	t("columnas: el título", text(slots.querySelector(".strakes-stat-spell-card-heading")), "Espacios de conjuro");
	t(
		"columnas: el número y las casillas de cada nivel",
		Array.from(slots.querySelectorAll(".strakes-stat-slot-column")).map((c) => [text(c.querySelector(".strakes-stat-slot-level")), c.querySelectorAll(".strakes-stat-box").length]),
		[
			["1", 4],
			["3", 2],
		],
	);
	t("columnas: las líneas, sin casillas y sin el número", lines(cols), ["Trucos: ● {@spell Destello Estelar}, ○ {@spell Látigo de Espinas}", "Nivel 1: ● {@spell Bendición}, ★ {@spell Palabra Sanadora}, ○ {@spell Enredar}"]);
	t("columnas: después de las cuentas y antes de la característica", (slots.previousElementSibling as HTMLElement).className, "strakes-stat-bignums is-below");

	// Un nivel en contador: en celdas Nivel | Usos | Usados (en blanco con 0).
	const pact = await draw({ ...card, slotsLayout: "columns" }, { uses_display: "counter" }, { counterShows: "used" });
	const pactSlots = pact.querySelector(".strakes-stat-spell-slots") as HTMLElement;
	t("contador: solo la columna del nivel 1", pactSlots.querySelectorAll(".strakes-stat-slot-column").length, 1);
	const pactRow = pactSlots.querySelector(".strakes-stat-bignums");
	t("contador: Nivel | Usos | Usados", cells(pactRow), ["3 Nivel", "2 Usos", "Usados"]);
	t("contador: Usados, en blanco con 0", (pactRow?.querySelector("input") as HTMLInputElement).value, "");

	// «Conjuros preparados», con «Listas de conjuros» en solo los preparados (o con los demás plegados), solo en la tarjeta.
	const heading = (el: Element) => Array.from(el.querySelectorAll(".strakes-stat-entry > .strakes-stat-spell-card-heading")).map(text);
	t("subtítulo: con solo los preparados", heading(await draw({ ...card, spellLists: "prepared" })), ["Conjuros preparados"]);
	t("subtítulo: con los demás plegados", heading(await draw({ ...card, spellLists: "folded" })), ["Conjuros preparados"]);
	t("subtítulo: con todas, no", heading(big), []);
	t("subtítulo: sin tarjeta, no", (await draw({ spellLists: "prepared" })).querySelector(".strakes-stat-spell-card-heading"), null);
	t("subtítulo: sin conjuros que ver, no", heading(await draw({ ...card, spellLists: "none" })), []);

	// Al probar el 9b: los espacios aparte, en filas; sin la característica; la etiqueta de las celdas encima.
	t(
		"plantilla: espacios en filas, sin característica, etiqueta encima",
		normalizeTemplate({ name: "P", blocks: [{ type: "section", field: "spellcasting", cards: true, bigData: "above", slotsLayout: "rows", abilityLine: false }, { type: "entry", section: "traits", name: "A", card: true, bigData: "above" }, { type: "section", field: "traits", bigData: "x", slotsLayout: "x" }] })?.blocks,
		[
			{ type: "section", field: "spellcasting", bigData: { labelAt: "above", large: true }, cards: true, abilityLine: false, slotsLayout: "rows" },
			{ type: "entry", section: "traits", name: "A", bigData: { labelAt: "above", large: true }, card: true },
			{ type: "section", field: "traits" },
		],
	);
	const rowsEl = await draw({ ...card, slotsLayout: "rows" });
	const rowsSlots = rowsEl.querySelector(".strakes-stat-spell-slots") as HTMLElement;
	t(
		"filas: una línea por nivel con sus casillas, bajo «Espacios de conjuro»",
		[text(rowsSlots.querySelector(".strakes-stat-spell-card-heading")), Array.from(rowsSlots.querySelectorAll(".strakes-stat-slot-row")).map((r) => [text(r), r.querySelectorAll(".strakes-stat-box").length])],
		[
			"Espacios de conjuro",
			[
				["Nivel 1:", 4],
				["Nivel 3:", 2],
			],
		],
	);
	t("filas: sin columnas", rowsSlots.querySelector(".strakes-stat-slot-columns"), null);
	t(
		"filas: las listas aparte, sin casillas",
		Array.from(rowsEl.querySelectorAll(".strakes-stat-entry > .strakes-stat-spell-line")).map((l) => [text(l), l.querySelectorAll(".strakes-stat-box").length]),
		[
			["Trucos: ● {@spell Destello Estelar}, ○ {@spell Látigo de Espinas}", 0],
			["Nivel 1: ● {@spell Bendición}, ★ {@spell Palabra Sanadora}, ○ {@spell Enredar}", 0],
		],
	);
	const rowsPact = (await draw({ ...card, slotsLayout: "rows" }, { uses_display: "counter" })).querySelector(".strakes-stat-spell-slots .strakes-stat-bignums");
	t("filas: un nivel en contador, en celdas", [cells(rowsPact), (rowsPact?.querySelector("input") as HTMLInputElement).value], [["3 Nivel", "2 Usos", "Restantes"], "2"]);
	const noAbility = await draw({ ...card, abilityLine: false });
	t("sin la característica: lo demás sigue", [noAbility.querySelector(".strakes-stat-spell-ability"), noAbility.querySelectorAll(".strakes-stat-entry > .strakes-stat-bignums").length], [null, 2]);
	// «Datos en una fila» (paso 12a).
	const pieces = (el: HTMLElement) =>
		Array.from(el.querySelectorAll(".strakes-stat-entry > :is(.strakes-stat-bignums, .strakes-stat-spell-ability, .strakes-stat-spell-slots, .strakes-stat-spell-line)")).map((x) => x.className.split(" ")[0]);
	const one = await draw({ ...card, statsInRow: true, slotsLayout: "rows" });
	t("en una fila: los cuatro datos, de dos en dos", Array.from(one.querySelectorAll(".strakes-stat-entry > .strakes-stat-bignums > .strakes-stat-bignum-pair")).map(cells), [["3 Trucos conocidos", "2 Conjuros preparados"], ["+6 Bonificador de ataque", "14 Dificultad de salvación"]]);
	t("en una fila: debajo, la característica y los espacios", pieces(one).slice(0, 3), ["strakes-stat-bignums", "strakes-stat-spell-ability", "strakes-stat-spell-slots"]);
	t("en una fila: con los espacios en las líneas, debajo", pieces(await draw({ ...card, statsInRow: true, slotsLayout: undefined })).slice(0, 3), ["strakes-stat-bignums", "strakes-stat-spell-ability", "strakes-stat-spell-line"]);
	t("sin la opción, dos filas sin parejas", [pieces(rowsEl).slice(0, 4), rowsEl.querySelector(".strakes-stat-bignum-pair")], [["strakes-stat-bignums", "strakes-stat-spell-slots", "strakes-stat-spell-ability", "strakes-stat-bignums"], null]);
	t(
		"en una fila: se lee de la plantilla, en la sección y en una entrada",
		normalizeTemplate({ name: "P", blocks: [{ type: "section", field: "spellcasting", statsInRow: true }, { type: "entry", section: "spellcasting", name: "A", statsInRow: true }] })?.blocks.map((b) => (b as { statsInRow?: boolean }).statsInRow),
		[true, true],
	);
	const above = await draw({ ...card, bigData: { labelAt: "above", large: true } });
	t(
		"etiqueta encima: en todas las celdas de la tarjeta",
		Array.from(above.querySelectorAll(".strakes-stat-bignum")).map((c) => Array.from(c.children).map((x) => x.className.split(" ")[0])),
		Array.from({ length: 4 }, () => ["strakes-stat-bignum-label", "strakes-stat-bignum-value"]),
	);
	t("etiqueta encima: la clase de la fila", above.querySelectorAll(".strakes-stat-bignums.is-above").length, 2);
	// Los demás estilos de celda (como las propiedades): qué lleva cada celda y con qué estilo.
	const shape = async (bigData: unknown) =>
		Array.from((await draw({ ...card, bigData })).querySelectorAll(".strakes-stat-entry > .strakes-stat-bignums"))[1].querySelector(".strakes-stat-bignum")?.children ?? [];
	const classes = (els: HTMLCollection | never[]) => Array.from(els).map((x) => x.className.replace("strakes-stat-bignum-", "").replace(/\s+strakes-stat-/, " "));
	t("estilo en línea: etiqueta y valor en una línea", [classes(await shape({})), text(Array.from((await draw({ ...card, bigData: {} })).querySelectorAll(".strakes-stat-entry > .strakes-stat-bignums"))[1].querySelector(".strakes-stat-bignum"))], [["label key", "value as-value"], "Bonificador de ataque +6"]);
	t("estilo cuadro: la etiqueta encima y el valor en su cuadro", classes(await shape({ labelAt: "above", inBox: true })), ["label boxed-label", "value boxed-value"]);
	t("estilo solo valor: sin etiqueta", classes(await shape({ labelAt: "none" })), ["value as-value"]);
	t("estilo texto grande: sin etiqueta", classes(await shape({ labelAt: "none", large: true })), ["value as-large"]);
	t("estilo texto grande, etiqueta debajo (la de siempre)", classes(await shape(true)), ["value as-large", "label as-boxLabel"]);
	t(
		"plantilla: los estilos de celda",
		normalizeTemplate({ name: "P", blocks: ["line", "box", "value", "large", "above", true, "x"].map((bigData) => ({ type: "section", field: "traits", cards: true, bigData })) })?.blocks.map((b) => (b as { bigData?: unknown }).bigData ?? null),
		[{}, { labelAt: "above", inBox: true }, { labelAt: "none" }, { labelAt: "none", large: true }, { labelAt: "above", large: true }, true, null],
	);
	// Un contador con nombre: sin etiquetas, tampoco su nombre.
	const named = statblockLayout(
		readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ name: "Tocado", kind: "traits", counters: [{ name: "Bendición", uses: 6, uses_display: "counter" }] }] }, "X"),
		{ template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "traits", cards: true, bigData: { labelAt: "none" } }] as StatblockTemplate["blocks"] }, catalog },
	);
	const namedParent = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, namedParent, named, "x.md", new Component() as never, 1);
	t("solo valor: un contador sin su nombre ni etiquetas", [namedParent.querySelector(".strakes-stat-bignum-group-label"), namedParent.querySelectorAll(".strakes-stat-bignum-label").length, namedParent.querySelectorAll(".strakes-stat-bignum").length], [null, 0, 2]);
	// En una entrada con datos destacados, también.
	const feat = statblockLayout(
		readStatblock({ statblock: "dnd5e-2024", name: "X", entries: [{ name: "Forma Salvaje", kind: "traits", uses: 2, highlights: [{ label: "Formas", value: 6 }] }] }, "X"),
		{ template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "section", field: "traits", cards: true, bigData: { labelAt: "above", large: true } }] as StatblockTemplate["blocks"] }, catalog },
	);
	const featParent = dom.window.document.createElement("div");
	await renderStatblock({ workspace: { on: () => ({}) } } as never, featParent, feat, "x.md", new Component() as never, 1);
	t("etiqueta encima: en las entradas", Array.from(featParent.querySelectorAll(".strakes-stat-bignum")).map((c) => c.firstElementChild?.className.split(" ")[0]), ["strakes-stat-bignum-label", "strakes-stat-bignum-label"]);
})();
