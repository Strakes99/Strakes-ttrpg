// 1.10, paso 11c.3e: la velocidad del editor de plantillas (R1, R2, E10) y de la hoja (R3).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { clearColorCache, resolveColor } from "../src/statblock/lookPick";
import { SpellIndex } from "../src/links/linkResolve";
import type StrakesTTRPG from "../src/main";
import { t } from "./helpers";

// Lo que `resolveColor` usa de las ayudas de Obsidian.
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
Object.defineProperty(P, "doc", { get: function (this: HTMLElement) { return this.ownerDocument; }, configurable: true });
Object.defineProperty(P, "win", { get: function (this: HTMLElement) { return this.ownerDocument.defaultView; }, configurable: true });
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };

// ---------- R1: los colores calculados, guardados por tema ----------
{
	type Host = HTMLElement & { createDiv: (o?: unknown) => HTMLElement };
	const body = dom.window.document.body as Host;
	const parent = body.createDiv() as Host;
	let made = 0;
	const createDiv = parent.createDiv.bind(parent);
	parent.createDiv = (o?: unknown) => {
		made++;
		return createDiv(o);
	};
	const color = () => resolveColor(parent, "rgb(10, 20, 30)");
	t("R1: un color calculado, una sola vez", [color(), color(), made], ["#0a141e", "#0a141e", 1]);
	body.classList.add("theme-dark");
	color();
	t("R1: en el otro modo, otra vez", made, 2);
	clearColorCache();
	color();
	t("R1: al cambiar de tema, otra vez", made, 3);
}

// ---------- R1, R2 y E10: el editor (sin piezas de Obsidian para dibujarlo: lo que hace el código) ----------
{
	const look = readFileSync("src/statblock/templateLook.ts", "utf8");
	t("R1: cada grupo se crea al abrirlo", look.includes("if (g.built) return;") && look.includes("if (details.open) {"), true);
	t("R1: un cambio de Apariencia no redibuja el panel", look.includes("outer.commit(apply, false);\n\t\t\trefresh();"), true);
	const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	const preview = view.slice(view.indexOf("private async renderPreview"));
	t("R2: se mide al elegir la plantilla o la nota", preview.includes("if (measureFor !== this.measuredFor) {"), true);
	t("R2: la vista previa rehace el panel solo al medir", preview.split("this.renderSide()").length - 1, 1);
	t("R2: al cambiar de tema, se vuelve a medir", /"css-change"[\s\S]{0,120}clearColorCache\(\);\s*this\.measuredFor = null;/.test(view), true);
}

// ---------- R3: la hoja ----------
{
	const processor = readFileSync("src/statblock/processor.ts", "utf8");
	t("R3: el combate solo rehace la hoja si cambian las condiciones (o sus PG, si se ven; 12a)", processor.includes('if (conditionsKey(this.plugin.settings) !== this.conditions || (this.readsHp && this.hpKey() !== this.hp)) void this.render();'), true);

	// Lo leído de una nota de conjuro, guardado hasta que la nota cambie.
	const file = { path: "Conjuros/SP-Bendición.md", basename: "SP-Bendición" };
	let fm: Record<string, unknown> = { spell: "dnd5e-2024", level: 1 };
	const plugin = {
		app: { vault: { getMarkdownFiles: () => [file] }, metadataCache: { getFileCache: () => ({ frontmatter: fm }) } },
		settings: { spellPrefix: "SP-", spellSuffix: "" },
	} as unknown as StrakesTTRPG;
	const index = new SpellIndex(plugin);
	const first = index.read("Bendición");
	t("R3: el conjuro de la nota", first?.name, "Bendición");
	t("R3: leído una vez", index.read("Bendición") === first, true);
	fm = { spell: "dnd5e-2024", level: 2 };
	t("R3: la nota cambia, se vuelve a leer", [index.read("Bendición") === first, index.read("Bendición")?.level], [false, 2]);
	(plugin.settings as { spellPrefix: string }).spellPrefix = "";
	t("R3: otro prefijo, otro nombre", index.read("SP-Bendición")?.name, "SP-Bendición");
}
