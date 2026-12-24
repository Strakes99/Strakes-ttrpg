// 1.10, paso 12a (decidido el 2026-12-24): rejilla dentro de una rejilla, «Entradas plegables», «Centrado», la forma
// en controles separados («Etiqueta», «Texto grande», «En cuadro»), recuadros a todo el alto y dados de golpe y salvaciones.
import { dom } from "./jsdom-dom";
import { readFileSync } from "fs";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass ??= function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass ??= function (this: HTMLElement, c: string) { return this.classList.contains(c); };
(MarkdownRenderer as unknown as { render: (a: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_a, text, el) => {
	const p = el.appendChild(dom.window.document.createElement("p"));
	const html = text.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
	p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	return Promise.resolve();
};

// ---------- La plantilla ----------
const blocks = (list: unknown[]) => normalizeTemplate({ name: "T", blocks: list })?.blocks;
t(
	"se leen la forma, «Centrado», «Entradas plegables», «Contenido en vertical» y lo de las salvaciones; lo desconocido, no",
	blocks([
		{ type: "property", field: "ac", labelAt: "below", inBox: true, align: "center" },
		{ type: "property", field: "ac", labelAt: "x", large: false, align: "start" },
		{ type: "property", field: "deathSaves", usesDisplay: "counter", saveColumns: true },
		{ type: "section", field: "traits", fold: "closed" },
		{ type: "section", field: "traits", fold: "x" },
		{ type: "group", boxed: true, vertical: "spread", blocks: [] },
		{ type: "group", vertical: "x", blocks: [] },
	]),
	[
		{ type: "property", field: "ac", align: "center", labelAt: "below", inBox: true },
		{ type: "property", field: "ac" },
		{ type: "property", field: "deathSaves", saveColumns: true, usesDisplay: "counter" },
		{ type: "section", field: "traits", fold: "closed" },
		{ type: "section", field: "traits" },
		{ type: "group", blocks: [], boxed: true, vertical: "spread" },
		{ type: "group", blocks: [] },
	],
);
// Las formas de las plantillas de antes, al leerlas.
const OLD: [string, object][] = [
	["line", {}],
	["box", { labelAt: "above", inBox: true, subAt: "below", subDim: true }],
	["value", { labelAt: "none" }],
	["large", { labelAt: "none", large: true, subAt: "below", subDim: true }],
];
t("las formas de antes se convierten", blocks(OLD.map(([style]) => ({ type: "property", field: "ac", style, align: "end" }))), OLD.map(([, now]) => ({ type: "property", field: "ac", align: "end", ...now })));
t("la «Celda de datos» de las pruebas, también, centrada", blocks([{ type: "property", field: "ac", style: "cell" }, { type: "property", field: "ac", style: "cell", cell: "above", align: "start" }]), [
	{ type: "property", field: "ac", labelAt: "below", large: true, subAt: "below", subDim: true, align: "center" },
	{ type: "property", field: "ac", labelAt: "above", large: true, subAt: "below", subDim: true },
]);
t("en un campo sin texto secundario, no se escribe", blocks([{ type: "property", field: "speed", style: "box" }]), [{ type: "property", field: "speed", labelAt: "above", inBox: true }]);
{
	const once = normalizeTemplate({ name: "T", blocks: [...OLD.map(([style]) => ({ type: "property", field: "ac", style })), { type: "section", field: "traits", cards: true, bigData: "box" }] });
	/** Sin contar el orden de las claves. */
	const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)])) : x);
	t("leer otra vez lo convertido no cambia nada", sorted(normalizeTemplate(JSON.parse(JSON.stringify(once)))), sorted(once));
}

// ---------- En la hoja ----------
const note = {
	statblock: "dnd5e-2024",
	name: "Danavar",
	ac: 17,
	ac_note: "armadura natural",
	speed: { walk: 30 },
	entries: [
		{ name: "Forma Salvaje", kind: "traits", uses: 2, recovery: ["long"], text: "Te transformas." },
		{ name: "Druídico", kind: "traits", collapsible: "open", text: "Hablas druídico." },
		{ kind: "traits", text: "Sin nombre." },
	],
};
async function draw(list: unknown[], data: object = note): Promise<HTMLElement> {
	const el = dom.window.document.createElement("div");
	const template = { ...BUILTIN_TEMPLATE, blocks: blocks(list) } as StatblockTemplate;
	await renderStatblock({} as never, el, statblockLayout(readStatblock(data as Record<string, unknown>, "Danavar"), { template, catalog: { customConditions: [], conditionOverrides: {} } }), "x.md", {} as never, 1);
	return el;
}
const folds = (el: HTMLElement) => [...el.querySelectorAll("details")].map((d) => [d.querySelector(".strakes-stat-entry-name")?.textContent?.split(" ")[0], d.open, d.querySelectorAll("summary .strakes-stat-box").length].join("|"));
void (async () => {
	t("sin «Entradas plegables», solo la que lo dice", folds(await draw([{ type: "section", field: "traits" }])), ["Druídico|true|0"]);
	{
		const el = await draw([{ type: "section", field: "traits", fold: "closed" }]);
		t("plegadas: las que tienen nombre, con sus usos a la vista; la que ya lo dice, a lo suyo", folds(el), ["Forma|false|2", "Druídico|true|0"]);
		t("la que no tiene nombre se ve entera", [...el.querySelectorAll(".strakes-stat-entry")].some((e) => !e.querySelector("details") && e.textContent?.includes("Sin nombre.")), true);
	}
	{
		// «Plegable: No» (pedido al probarlo): esa se queda sin plegar aunque la sección pliegue las suyas.
		const kept = note.entries;
		note.entries = [{ ...kept[0], collapsible: "never" }, { name: "Mapa", kind: "traits", text: "Un mapa." }];
		t("«No»: sin plegar en una sección plegable; las demás, como la sección", folds(await draw([{ type: "section", field: "traits", fold: "closed" }])), ["Mapa|false|0"]);
		note.entries = kept;
	}
	{
		// Las clases en campos (visto al probarlo): sin «Clase», la etiqueta es la del primer campo.
		const pc = { ...note, pc: true, classes: [{ class: "Hechicera", level: 5, subclass: "Origen Dracónico" }] };
		const lines = async (o: object, data: object = pc) => [...(await draw([{ type: "property", field: "classes", split: true, ...o }], data)).querySelectorAll(".strakes-stat-line")].map((e) => [...e.childNodes].map((c) => c.textContent?.trim()).filter(Boolean).join(" "));
		t("solo la clase", await lines({ splitLevel: false, splitSubclass: false }), ["Clase Hechicera"]);
		t("solo la subclase, sin «Clase» delante", await lines({ splitClass: false, splitLevel: false }), ["Subclase Origen Dracónico"]);
		t("nivel y subclase", await lines({ splitClass: false }), ["Nivel 5 Subclase Origen Dracónico"]);
		t("la etiqueta propia manda", await lines({ splitClass: false, splitLevel: false, label: "Arquetipo" }), ["Arquetipo Origen Dracónico"]);
		const none = { ...pc, classes: [{ class: "Hechicera", level: 1 }] };
		t("sin subclase: nada o, visible aunque esté vacío, «—»", [await lines({ splitClass: false, splitLevel: false }, none), await lines({ splitClass: false, splitLevel: false, hideEmpty: false }, none)], [[], ["Subclase —"]]);
	}
	t("también en tarjetas", (await draw([{ type: "section", field: "traits", cards: true, fold: "closed" }])).querySelectorAll("details.strakes-stat-card").length, 2);

	// Las cuatro formas de antes, con el mismo dibujo que tenían (sus clases, que son las de styles.css).
	const first = async (o: object, field = "ac") => (await draw([{ type: "property", field, ...o }])).querySelector(".strakes-stat-lines")!;
	t("las formas de antes, con su dibujo", await Promise.all(OLD.map(async ([style]) => (await first({ style })).innerHTML)), [
		'<div class="strakes-stat-line"><span class="strakes-stat-key">CA</span> 17 (armadura natural)</div>',
		'<div class="strakes-stat-boxed"><div class="strakes-stat-boxed-label">CA</div><div class="strakes-stat-boxed-value">17</div><div class="strakes-stat-boxed-sub">armadura natural</div></div>',
		'<div class="strakes-stat-line is-value">17 (armadura natural)</div>',
		'<div class="strakes-stat-large">17<div class="strakes-stat-large-sub">armadura natural</div></div>',
	]);

	const cell = async (o: object) => (await draw([{ type: "property", field: "ac", subAt: "below", subDim: true, ...o }])).querySelector(".strakes-stat-cell")!;
	const parts = (el: Element) => [...el.children].map((c) => c.textContent);
	const below = await cell({ labelAt: "below", large: true, align: "center" });
	t("grande con la etiqueta debajo, centrado", [below.className, parts(below)], ["strakes-stat-cell is-center", ["17", "CA", "armadura natural"]]);
	t("grande con la etiqueta encima", parts(await cell({ labelAt: "above", large: true })), ["CA", "17", "armadura natural"]);
	const boxed = await cell({ labelAt: "below", inBox: true, label: "Defensa", align: "end" });
	t("en cuadro con la etiqueta debajo, a la derecha", [boxed.className, parts(boxed), boxed.querySelector(".strakes-stat-boxed-value")?.textContent], ["strakes-stat-cell is-end", ["17", "Defensa", "armadura natural"], "17"]);
	t("delante y en cuadro, en la misma línea", [...(await cell({ inBox: true })).children].map((c) => c.tagName + c.textContent), ["SPANCA", "SPAN17", "DIVarmadura natural"]);
	{
		// El texto secundario: su sitio y su letra, sin que la forma los cambie.
		const shapes = [{}, { labelAt: "none" }, { labelAt: "above", inBox: true }, { labelAt: "none", large: true }, { labelAt: "above" }, { labelAt: "below", large: true, inBox: true }];
		const sub = async (o: object) => {
			const out = new Set<string>();
			for (const s of shapes)
				for (const wrap of ["loose", "grid", "column"]) {
					const b = { type: "property", field: "ac", ...s, ...o };
					const el = (await draw([wrap === "grid" ? { type: "grid", columns: 2, blocks: [b] } : wrap === "column" ? { type: "group", labelColumn: true, blocks: [b] } : b])).querySelector(".strakes-stat-lines, .strakes-stat-top-cell")!;
					const dim = el.querySelector(".strakes-stat-as-recovery, .strakes-stat-boxed-sub, .strakes-stat-large-sub");
					out.add([el.textContent?.includes("17 (armadura natural)") ? "al lado" : el.textContent?.includes("(") ? "?" : "debajo", dim ? "atenuado" : "normal"].join(", "));
				}
			return [...out];
		};
		t("texto secundario: igual en todas las formas", [await sub({}), await sub({ subDim: true }), await sub({ subAt: "below" }), await sub({ subAt: "below", subDim: true })], [["al lado, normal"], ["al lado, atenuado"], ["debajo, normal"], ["debajo, atenuado"]]);
		const large = (await draw([{ type: "property", field: "ac", labelAt: "none", large: true }])).querySelector(".strakes-stat-large")!;
		t("texto secundario: en grande, solo crece el valor", large.querySelector(".strakes-stat-as-value")?.textContent, "(armadura natural)");
	}
	{
		const el = await draw([{ type: "grid", columns: 2, blocks: [{ type: "property", field: "ac", labelAt: "below", align: "center" }, { type: "property", field: "speed", align: "center" }] }]);
		t("en una rejilla: las casillas, centradas", [...el.querySelectorAll(".strakes-stat-top-cell")].map((c) => c.classList.contains("is-center")), [true, true]);
	}
	t("centrada, en línea", (await draw([{ type: "property", field: "speed", align: "center" }])).querySelector(".strakes-stat-line")?.className, "strakes-stat-line is-center");
	{
		// Un recuadro llena su casilla; «Contenido en vertical», también sin recuadro.
		const group = (o: object) => ({ type: "group", blocks: [{ type: "property", field: "ac" }], ...o });
		const el = await draw([{ type: "grid", columns: 2, blocks: [group({ boxed: true }), group({}), group({ vertical: "spread" }), group({ boxed: true, vertical: "center" })] }]);
		t(
			"casillas: cuáles se llenan y cómo reparten",
			[...el.querySelectorAll(".strakes-stat-top-cell")].map((c) => [c.classList.contains("is-filled"), c.firstElementChild?.className]),
			[
				[true, "strakes-stat-lines is-boxed"],
				[false, "strakes-stat-lines"],
				[true, "strakes-stat-lines is-vertical-spread"],
				[true, "strakes-stat-lines is-boxed is-vertical-center"],
			],
		);
	}
	{
		// Dados de golpe y salvaciones contra la muerte: casillas o contador.
		const pc = { ...note, pc: true, classes: [{ class: "Druida", level: 14, hit_die: 8 }, { class: "Mago", level: 3, hit_die: 6 }], pc_used: undefined };
		const show = async (field: string, o: object = {}, tpl: object = {}) => {
			const el = dom.window.document.createElement("div");
			const template = { ...BUILTIN_TEMPLATE, ...tpl, blocks: blocks([{ type: "property", field, ...o }]) } as StatblockTemplate;
			await renderStatblock({} as never, el, statblockLayout(readStatblock(pc as Record<string, unknown>, "Danavar"), { template, catalog: { customConditions: [], conditionOverrides: {} } }), "x.md", {} as never, 1);
			return el;
		};
		const count = (el: HTMLElement) => [el.querySelectorAll(".strakes-stat-box").length, [...el.querySelectorAll("input[type=number]")].map((i) => (i as HTMLInputElement).value)];
		t("dados: según la plantilla en automático, cada clase por su lado (14 en contador, 3 en casillas)", count(await show("hitDice")), [3, ["14"]]);
		t("dados: en casillas, todas", count(await show("hitDice", { usesDisplay: "boxes" })), [17, []]);
		t("dados: el «Contador» de la plantilla, contando lo usado", [count(await show("hitDice", {}, { usesDisplay: "counter", counterShows: "used" }))[1], (await show("hitDice", {}, { usesDisplay: "counter", counterShows: "used" })).textContent?.includes("de 14 usados")], [["0", "0"], true]);
		t("salvaciones: en automático, casillas", count(await show("deathSaves")), [6, []]);
		for (const counterShows of [undefined, "used"]) {
			const el = await show("deathSaves", { usesDisplay: "counter" }, { counterShows });
			t(`salvaciones en contador: las conseguidas (${counterShows ?? "restantes"})`, [count(el), el.textContent?.replace(/\s+/g, " ").trim()], [[0, ["0", "0"]], "Salvaciones contra la muerte Éxitos / 3 Fallos / 3"]);
		}
		const columns = await show("deathSaves", { saveColumns: true });
		t("salvaciones en columnas: «E» y «F», con su nombre y tres casillas cada una", [...columns.querySelectorAll(".strakes-stat-slot-column")].map((c) => [c.textContent, c.firstElementChild?.getAttribute("aria-label"), c.querySelectorAll(".strakes-stat-box").length]), [["E", "Éxitos", 3], ["F", "Fallos", 3]]);
	}
})();

// ---------- Los estilos y el editor ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	const rule = /\n\.strakes-stat-top-cell \{([^}]*)\}/.exec(css)?.[1] ?? "";
	t("una rejilla dentro de otra no hereda sus columnas ni sus anchos", ["--sb-grid-columns: initial", "--sb-grid-template: initial"].map((x) => rule.includes(x)), [true, true]);
	const src = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("editor: «Entradas plegables», no en la de lanzamiento de conjuros", src.includes('if (!spells) foldRows(b, "entriesFold", "entriesCollapsed")'), true);
}
