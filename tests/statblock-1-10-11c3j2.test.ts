// 1.10, paso 11c.3j2: los controles del editor de plantillas (Resultado del 11c.2, 2.5): «Línea antes» y «Línea después»
// en todos los bloques con contenido (T6), deshacer y rehacer en la cabecera (T9), botones que dicen lo que harán (T10),
// «×» para quitar (T12), Importar · Cancelar (T19) y botones de verdad (T20).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import alt from "../src/i18n/locales/es-alt.json";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { widthButtonLabel } from "../src/statblock/previewWidth";
import { Block, BUILTIN_TEMPLATE, LINE_BLOCKS, normalizeTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

const esMap = es as Record<string, string>;
const enMap = en as Record<string, string>;
const altMap = alt as Record<string, string>;

const base = { statblock: "dnd5e-2024", name: "Guardia", size: "medium", type: "humanoid", ac: 16, hp: 11, str: 13, dex: 12, con: 12, int: 10, wis: 11, cha: 10, cr: "1/8" };

async function draw(blocks: Block[]): Promise<HTMLElement> {
	const layout = statblockLayout(readStatblock(base, "Guardia"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog: { customConditions: [], conditionOverrides: {} } });
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const kids = (el: Element | null) => [...(el?.children ?? [])].map((c) => (c.className.split(" ")[0] || c.tagName.toLowerCase()).replace("strakes-stat-", ""));

// ---------- T6: las líneas en todos los bloques con contenido ----------
void (async () => {
	t("los bloques con líneas: todos menos Grupo, Fila, Espacio y las líneas", ["group", "inline", "space", "line", "vline"].filter((x) => LINE_BLOCKS.includes(x as Block["type"])), []);
	t("y la Rejilla, el Título, la Tabla de armas o el Plegable, sí", ["grid", "title", "weaponTable", "collapsible", "entry", "compound"].every((x) => LINE_BLOCKS.includes(x as Block["type"])), true);

	const tpl = normalizeTemplate({
		name: "X",
		blocks: [
			{ type: "title", field: "name", lineBefore: true, lineAfter: true },
			{ type: "group", lineAfter: true, blocks: [{ type: "text", text: "a", lineAfter: true }] },
			{ type: "line", lineBefore: true },
			{ type: "abilities", lineBefore: "sí" },
		],
	});
	const [title, group, line, abilities] = tpl?.blocks ?? [];
	t(
		"al leer la plantilla: solo en los bloques que las tienen, y solo con true",
		[title?.lineBefore, title?.lineAfter, group?.lineAfter, group && "blocks" in group ? group.blocks[0].lineAfter : null, line?.lineBefore, abilities?.lineBefore],
		[true, true, undefined, true, undefined, undefined],
	);

	const head = (sb: HTMLElement) => kids(sb.querySelector(".strakes-stat-head"));
	t(
		"Título: la línea antes y después, en su capa",
		head(await draw([{ type: "group", keepTogether: true, blocks: [{ type: "title", field: "name", lineBefore: true, lineAfter: true }, { type: "property", field: "ac" }] }])),
		["rule", "name", "rule", "line"],
	);
	t(
		"Características: la línea después",
		head(await draw([{ type: "group", keepTogether: true, blocks: [{ type: "abilities", lineAfter: true }] }])),
		["abilities", "rule"],
	);
	t(
		"Compuesto sin nada que enseñar: ni él ni sus líneas",
		(await draw([{ type: "compound", parts: [{ field: "vulnerabilities" }], lineBefore: true, lineAfter: true }])).querySelectorAll(".strakes-stat-rule").length,
		0,
	);
	t(
		"Rejilla: las líneas a todo el ancho, antes y después de sus casillas",
		kids((await draw([{ type: "group", blocks: [{ type: "grid", columns: 2, lineBefore: true, lineAfter: true, blocks: [{ type: "property", field: "ac" }, { type: "property", field: "hp" }] }] }])).querySelector(".strakes-stat-lines")),
		["rule", "top", "rule"],
	);
	t(
		"Plegable: las líneas fuera de él; las de lo de dentro, dentro",
		await (async () => {
			const sb = await draw([{ type: "collapsible", title: "Más", lineBefore: true, blocks: [{ type: "text", text: "x", lineAfter: true }] }]);
			return [kids(sb), kids(sb.querySelector("details .strakes-stat-lines"))];
		})(),
		[["rule", "collapsible"], ["text", "rule"]],
	);
	t(
		"Texto suelto: la línea antes y después",
		kids(await draw([{ type: "text", text: "Notas", lineBefore: true, lineAfter: true }])),
		["rule", "text", "rule"],
	);
	t(
		"sin las opciones, como antes",
		kids(await draw([{ type: "text", text: "Notas" }])),
		["text"],
	);
})();

// ---------- T10: los botones de ancho dicen lo que hará el clic ----------
{
	t(
		"apagados, lo que hacen; encendidos, volver al ancho de la nota",
		[widthButtonLabel("full", false), widthButtonLabel("columns", false), widthButtonLabel("full", true), widthButtonLabel("columns", true)],
		[esMap["sbForm.fullWidth"], esMap["sbForm.allColumns"], esMap["sbForm.backToNoteWidth"], esMap["sbForm.backToNoteWidth"]],
	);
	// Tras la primera prueba (2026-12-20): cortos, sin el paréntesis.
	t("cortos, sin explicar de más", [esMap["sbForm.fullWidth"], esMap["sbForm.allColumns"], esMap["sbForm.backToNoteWidth"], enMap["sbForm.allColumns"]], ["Ver a todo el ancho", "Ver con todas las columnas", "Volver al ancho de la nota", "Show all columns"]);
	t("«Seguir al campo», como los demás", [esMap["sbForm.followField"], esMap["sbForm.unfollowField"]], ["Seguir al campo", "Dejar de seguir al campo"]);
	t(
		"«Etiqueta» de un compuesto: mostrarla u ocultarla",
		[esMap["templateEditor.opt.partLabelShow"], esMap["templateEditor.opt.partLabelHide"], altMap["templateEditor.opt.partLabelShow"], esMap["templateEditor.opt.partLabel"]],
		["Mostrar la etiqueta", "Ocultar la etiqueta", undefined, undefined],
	);
}

// ---------- T9, T12, T19 y T20, en el código del editor ----------
{
	const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
	t("T20: sin botones falsos (role=\"button\")", /role: "button"/.test(view), false);
	t("T9: deshacer y rehacer, en la cabecera", [/addAction\("undo-2"/.test(view), /addAction\("redo-2"/.test(view), /icon\("undo-2"/.test(view)], [true, true, false]);
	const footer = view.slice(view.indexOf("class ImportModal"));
	t("T19: Importar · Cancelar", footer.indexOf('T("templateEditor.import")') < footer.indexOf('T("modals.cancel")'), true);
	const imports = readFileSync("src/statblock/importUi.ts", "utf8");
	t(
		"F15: Importar · Cancelar y Continuar · Volver al importar statblocks y conjuros",
		[imports.indexOf("this.runImport()") < imports.indexOf('T("sbImport.cancel")'), imports.indexOf('T("sbImport.continue")') < imports.indexOf('T("sbImport.back")')],
		[true, true],
	);
	const modals = readFileSync("src/ui/modals.ts", "utf8");
	t("F15: «Importar…» del diálogo de crear, solo a la izquierda", /new ButtonComponent\(buttons\.infoEl\)\.setButtonText\(extra\.text\)/.test(modals), true);
	t("las partes de un compuesto, con el buscador de «Campo»", /addText\(\(c\) => fieldPicker\(c\.inputEl, p\.field/.test(options), true);
	t("T12: las partes de un compuesto se quitan con «×»", [/extra\("x", T\("sbForm.remove"\)/.test(options), /"trash-2"\)\.setTooltip\(T\("sbForm.remove"\)/.test(options)], [true, false]);
}
