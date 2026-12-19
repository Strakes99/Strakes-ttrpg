// 1.10, paso 11c.3b: las vistas de los statblocks (V5, V6, V7, V13 y D9 de la revisión de consistencia).
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { lookGroupAt } from "../src/statblock/lookPick";
import { Block, BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock, forgetFolds } = require("../src/statblock/render") as typeof import("../src/statblock/render");
const { LiveBlock } = require("../src/statblock/blockRender") as typeof import("../src/statblock/blockRender");
const { fitColumns, noteColumns, popoverColumns } = require("../src/links/popoverColumns") as typeof import("../src/links/popoverColumns");
(globalThis as Record<string, unknown>).createDiv = () => dom.window.document.createElement("div");

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const FM = { statblock: "dnd5e-2024", name: "X", entries: [{ kind: "traits", name: "Rasgo", text: "T." }] };
const draw = async (path: string, collapsed: boolean, view: "note" | "form" | "template" = "note") => {
	const parent = dom.window.document.createElement("div");
	const blocks: StatblockTemplate["blocks"] = [{ type: "collapsible", title: "Rasgos", ...(collapsed ? { collapsed } : {}), blocks: [{ type: "section", field: "traits" }] }];
	const layout = statblockLayout(readStatblock(FM, "X"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog });
	const marked: [HTMLElement, Block][] = [];
	await renderStatblock({} as never, parent, layout, path, {} as never, 1, undefined, view === "form", undefined, view === "template" ? (el, b) => void marked.push([el, b]) : undefined);
	const details = parent.querySelector("details.strakes-stat-collapsible") as HTMLDetailsElement;
	return { parent, details, summary: details.querySelector("summary") as HTMLElement };
};
const click = (el: Element) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));

void (async () => {
	// ---------- V6: el clic en el título de un Plegable ----------
	const reaches = async (view: "note" | "form" | "template") => {
		const { parent, summary } = await draw(`v6-${view}.md`, false, view);
		let n = 0;
		parent.addEventListener("click", () => n++);
		click(summary);
		return n;
	};
	t("V6: en la nota se para (Live Preview); en las vistas previas, llega a ellas", [await reaches("note"), await reaches("form"), await reaches("template")], [0, 1, 1]);
	const form = await draw("v6.md", false, "form");
	t("V6: en el formulario lleva al campo de lo primero que tiene dentro", form.summary.getAttribute("data-sb-target"), form.details.querySelector(":scope > :not(summary)[data-sb-target], :scope > :not(summary) [data-sb-target]")?.getAttribute("data-sb-target"));
	t("V6: y lo tiene", !!form.summary.getAttribute("data-sb-target"), true);

	// ---------- V13: lo plegado, también fuera de la nota ----------
	const open = async (path: string, collapsed = true) => (await draw(path, collapsed)).details.open;
	click((await draw("ficha.md", true)).summary);
	click((await draw("abierta.md", true)).summary);
	forgetFolds(new Set(["abierta.md", "ficha.md"]));
	t("V13: con la nota o la ficha abiertas, se recuerda", [await open("abierta.md"), await open("ficha.md")], [true, true]);
	forgetFolds(new Set(["abierta.md"]));
	t("V13: al cerrar la ficha, vuelve a como dice la plantilla", [await open("abierta.md"), await open("ficha.md")], [true, false]);
	click((await draw("modo.md", true)).summary);
	click((await draw("modo.md", false)).summary);
	t("V13: lo plegado es de cada modo del bloque (cerrado o abierto por defecto)", [await open("modo.md", true), await open("modo.md", false)], [true, false]);

	// ---------- V5: una ficha flotante solo se redibuja si sale otra cosa ----------
	const el = dom.window.document.createElement("div");
	const block = new LiveBlock(el);
	let draws = 0;
	const put = (text: string) => block.update(text, (host) => void (draws++, (host.appendChild(dom.window.document.createElement("p")).textContent = text)));
	await put("uno");
	await put("uno");
	await put("dos");
	t("V5: con la misma clave no se redibuja", [draws, el.textContent], [2, "dos"]);
	let end = () => {};
	const late = block.update("tres", async (host) => {
		host.appendChild(dom.window.document.createElement("p")).textContent = "tres";
		await new Promise<void>((r) => (end = r));
	});
	block.onunload();
	end();
	await late;
	t("V5: quitada mientras se dibujaba, ya no cambia nada", el.textContent, "dos");
})();

// ---------- V7: un clic en una casilla desactivada, con «Apariencia» abierta ----------
{
	const root = dom.window.document.createElement("div");
	root.innerHTML = '<table><tbody><tr><td class="strakes-stat-text"><input type="checkbox" class="strakes-stat-box" disabled>Vex</td></tr></tbody></table>';
	const td = root.querySelector("td") as HTMLElement;
	(root.querySelector("input") as HTMLElement).getBoundingClientRect = () => ({ left: 10, right: 20, top: 10, bottom: 20, width: 10, height: 10 }) as DOMRect;
	t("V7: en la casilla, «Marco y líneas» (sin «Otros» desde el 11c.3i2); al lado, el texto", [lookGroupAt(td, root, false, { x: 15, y: 15 }), lookGroupAt(td, root, true, { x: 30, y: 15 })], ["frame", "text"]);
}

// ---------- D9: las columnas de una ficha flotante, las de su nota ----------
{
	const file = (path: string, fm: unknown) => ({ path, basename: path.replace(/\.md$/, ""), fm });
	const own = file("tres.md", { ...FM, columns: 3 });
	const plain = file("una.md", { ...FM, columns: 1 });
	const spell = file("conjuro.md", { spell: "dnd5e-2024", columns: 2 });
	const plugin = {
		app: { metadataCache: { getFileCache: (f: { fm: unknown }) => ({ frontmatter: f.fm }) } },
		settings: { popoverColumns: {} as Record<string, 1 | 2>, statblockTemplate: "", statblockTemplates: [], spellTemplate: "", spellTemplates: [] },
	} as never;
	const map = (plugin as { settings: { popoverColumns: Record<string, 1 | 2> } }).settings.popoverColumns;
	const all = (f: typeof noteColumns) => [own, plain, spell, file("nada.md", undefined)].map((x) => f(plugin, x as never));
	t("D9: las de la nota", [all(noteColumns), all(popoverColumns)], [[3, 1, 2, 1], [3, 1, 2, 1]]);
	t("D9: caben todas; pierde columnas enteras sin estrecharlas; una sola, hasta el ancho de la ventana", [fitColumns(4, 1904), fitColumns(4, 1264), fitColumns(3, 1219), fitColumns(2, 800), fitColumns(2, 900, 1.25), fitColumns(1, 350)], [
		{ columns: 4, width: 1620 },
		{ columns: 3, width: 1220 },
		{ columns: 2, width: 820 },
		{ columns: 1, width: 420 },
		{ columns: 1, width: 525 },
		{ columns: 1, width: 350 },
	]);
	t("D9: con «Ancho de columna» (em), ese ancho y el hueco entre columnas", [fitColumns(3, 1904, 1, 26), fitColumns(3, 1000, 1, 26), fitColumns(1, 1904, 1.25, 40)], [
		{ columns: 3, width: 3 * 416 + 2 * 32 + 40 },
		{ columns: 2, width: 2 * 416 + 32 + 40 },
		{ columns: 1, width: 800 + 40 },
	]);
	map["tres.md"] = 1;
	map["una.md"] = 2;
	t("D9: las elegidas con el botón mandan", all(popoverColumns), [1, 2, 2, 1]);
}
