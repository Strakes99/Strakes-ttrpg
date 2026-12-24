// 1.10, paso 11c.7d (maqueta del 11c.7, §7 y §9): enlaces de nota en el equipo (con la cantidad aparte, para que Obsidian
// los renombre), la opción «Objetos sintonizados» de la propiedad Equipo y las clases separadas en campos.
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { gearValue, readGear, readStatblock } from "../src/statblock/data";
import { gearShown, plainLinks, statblockLayout } from "../src/statblock/layout";
import { equipmentOf } from "../src/statblock/equipment";
import { BUILTIN_TEMPLATE, normalizeTemplate, PropertyBlock, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const pc = (extra: Record<string, unknown> = {}) => readStatblock({ statblock: "dnd5e-2024", name: "Magnus", pc: true, ...extra }, "Magnus");
const layoutOf = (extra: Record<string, unknown>, blocks: unknown[]) => statblockLayout(pc(extra), { template: { ...BUILTIN_TEMPLATE, blocks: blocks as StatblockTemplate["blocks"] }, catalog });
const draw = async (extra: Record<string, unknown>, blocks: unknown[]) => {
	const el = dom.window.document.createElement("div");
	await renderStatblock({} as never, el, layoutOf(extra, blocks), "x.md", {} as never, 1);
	return el;
};

// ---------- Equipo con enlaces (§7) ----------
{
	t("guardar: un enlace con cantidad, con la cantidad aparte (Obsidian solo renombra el enlace que es todo el valor)", gearValue(" [[Poción de curación]] ( 3 ) "), { item: "[[Poción de curación]]", count: 3 });
	t("guardar: lo demás, tal cual", [gearValue("[[Capa]]"), gearValue("Jabalina (6)"), gearValue("[[Capa]] de lana (2)")], ["[[Capa]]", "Jabalina (6)", "[[Capa]] de lana (2)"]);
	t("leer: la cantidad vuelve detrás, también sintonizado", readGear([{ item: "[[Poción]]", count: 3 }, { item: "[[Anillo]]", count: 2, attuned: true }, "Lanza"]), [
		{ item: "[[Poción]] (3)", attuned: false },
		{ item: "[[Anillo]] (2)", attuned: true },
		{ item: "Lanza", attuned: false },
	]);
	t("la etiqueta, sin los corchetes", [plainLinks("[[Poción de curación]] (3)"), plainLinks("[[Objetos/Capa de protección#Uso|Mi capa]]"), plainLinks("[[Objetos/Capa de protección]]")], ["Poción de curación (3)", "Mi capa", "Capa de protección"]);
}

// ---------- «Objetos sintonizados» (§7) ----------
{
	const gear = ["Lanza", { item: "[[Capa de protección]]", attuned: true }, "Poción", { item: "Poción", attuned: true }];
	const sb = pc({ gear });
	const off = { type: "property", field: "gear", attuned: false } as PropertyBlock;
	t("encendido (por defecto), todo", gearShown(sb, undefined, equipmentOf({})), ["Lanza", "[[Capa de protección]]", "Poción", "Poción"]);
	t("apagado, sin los sintonizados (cada uno, una vez)", gearShown(sb, off, equipmentOf({})), ["Lanza", "Poción"]);
	t("en la hoja; en «Sintonización» siguen", [layoutOf({ gear }, [off, { type: "property", field: "attunement" }]).values.gear?.value, layoutOf({ gear }, [off, { type: "property", field: "attunement" }]).values.attunement?.value], ["Lanza, Poción", "[[Capa de protección]], Poción"]);
	t("plantilla: se conserva", (normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: [off] }).blocks[0] as PropertyBlock).attuned, false);
}

// ---------- Clases (§9) ----------
{
	const one = { classes: [{ class: "Luchador", level: 5, subclass: "Maestro de Batalla" }] };
	const two = { classes: [{ class: "Luchador", level: 3, subclass: "Maestro de Batalla" }, { class: "Paladín", level: 2 }] };
	const prop = (extra: Record<string, unknown> = {}) => [{ type: "property", field: "classes", ...extra }];
	t("sin separar: «Clase» con una y «Clases» con varias", [layoutOf(one, prop()).values.classes, layoutOf(two, prop()).values.classes?.label], [{ label: "Clase", value: "Luchador 5 (Maestro de Batalla)", field: "classes" }, "Clases"]);
	t("sin separar, «Luchador nivel 5»", layoutOf(one, prop({ classLevel: "level" })).values.classes?.value, "Luchador nivel 5 (Maestro de Batalla)");
	t("separadas: una fila por clase; sin subclase, vacía", layoutOf(two, prop({ split: true })).values.classes?.grid, [
		[{ value: "Luchador" }, { label: "Nivel", value: "3" }, { label: "Subclase", value: "Maestro de Batalla" }],
		[{ value: "Paladín" }, { label: "Nivel", value: "2" }, { label: "Subclase", value: "" }],
	]);
	t("separadas: solo las encendidas", layoutOf(one, prop({ split: true, splitClass: false, splitSubclass: false })).values.classes?.grid, [[{ label: "Nivel", value: "5" }]]);
	t(
		"plantilla: se conservan",
		normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: prop({ split: true, splitLevel: false, classLevel: "level", x: 1 }) as StatblockTemplate["blocks"] }).blocks[0],
		{ type: "property", field: "classes", split: true, splitLevel: false, classLevel: "level" },
	);
	void (async () => {
		const el = await draw(two, prop({ split: true }));
		const grid = el.querySelector(".strakes-stat-fields");
		t("hoja: la etiqueta en la primera fila y cada campo en su columna", [...(grid?.children ?? [])].map((c) => c.textContent), ["Clases", "Luchador", "Nivel 3", "Subclase Maestro de Batalla", "", "Paladín", "Nivel 2", ""]);
		// Al probarlo: en una rejilla salía sin separar (la casilla «En línea» no pasaba por `property`).
		const inGrid = await draw(two, [{ type: "grid", columns: 2, blocks: [...prop({ split: true }), { type: "property", field: "ac" }] }]);
		t("hoja: también en una rejilla", [...(inGrid.querySelector(".strakes-stat-top-cell .strakes-stat-fields")?.children ?? [])].map((c) => c.textContent).slice(0, 4), ["Clases", "Luchador", "Nivel 3", "Subclase Maestro de Batalla"]);
		// Revisado después (2026-12-22): con «Etiquetas en columna», la etiqueta en su columna y los campos en la de los valores.
		const column = await draw(two, [{ type: "group", labelColumn: true, blocks: [...prop({ split: true }), { type: "property", field: "ac" }] }]);
		const line = column.querySelector(".is-label-column > .strakes-stat-line");
		t("hoja: con etiquetas en columna", [line?.children[0]?.textContent, [...(line?.querySelector(".strakes-stat-value.strakes-stat-fields")?.children ?? [])].map((c) => c.textContent)], ["Clases", ["Luchador", "Nivel 3", "Subclase Maestro de Batalla", "Paladín", "Nivel 2", ""]]);
		const own = await draw(one, prop({ split: true, label: "Personaje" }));
		t("hoja: la etiqueta propia manda", own.querySelector(".strakes-stat-fields > .strakes-stat-key")?.textContent, "Personaje");
		const links = await draw({ gear: [{ item: "[[Poción de curación]]", count: 3 }, "Lanza"] }, [{ type: "property", field: "gear" }]);
		const a = links.querySelector("a.internal-link");
		t("hoja: el enlace del equipo, con el nombre de la nota", [a?.textContent, a?.getAttribute("data-href"), links.querySelector(".strakes-stat-line")?.textContent], ["Poción de curación", "Poción de curación", "Equipo Poción de curación (3), Lanza"]);
		// Revisado después (2026-12-22): también en una rejilla, en «Texto grande» y en un texto compuesto.
		const gear = { gear: [{ item: "[[Poción de curación]]", count: 3 }] };
		const linkIn = async (blocks: unknown[]) => (await draw(gear, blocks)).querySelector("a.internal-link")?.textContent;
		t("hoja: el enlace en una rejilla, en «Texto grande» y en un texto compuesto", [
			await linkIn([{ type: "grid", columns: 2, blocks: [{ type: "property", field: "gear" }, { type: "property", field: "ac" }] }]),
			await linkIn([{ type: "property", field: "gear", labelAt: "none", large: true }]),
			await linkIn([{ type: "compound", parts: [{ field: "gear", label: true }] }]),
		], ["Poción de curación", "Poción de curación", "Poción de curación"]);
	})();
}
