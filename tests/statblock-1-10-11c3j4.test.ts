// 1.10, paso 11c.3j4: iconos y plegables (Resultado del 11c.2, 2.7): un icono en cada elemento de «Añadir bloque» y de los
// menús de enlazar (B3; los que faltaban, elegidos el 2026-12-20) y el triángulo de plegar de Obsidian (B4).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import { LINK_ICONS, LINK_NAME_ICON } from "../src/links/linkMenu";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { Block, BUILTIN_TEMPLATE } from "../src/statblock/template";
import { BLOCK_ICONS } from "../src/statblock/templateEdit";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

// ---------- B3: iconos ----------
{
	t(
		"«Añadir bloque»: el de cada bloque",
		BLOCK_ICONS,
		{
			group: "square-dashed",
			inline: "columns-3",
			grid: "layout-grid",
			collapsible: "chevrons-down-up",
			title: "heading",
			subtitle: "captions",
			text: "pilcrow",
			compound: "text-cursor-input",
			line: "separator-horizontal",
			vline: "separator-vertical",
			space: "space",
			property: "list-plus",
			abilities: "table-2",
			abilitySkills: "clipboard-list",
			section: "layout-list",
			entry: "notebook-text",
			spellTable: "wand-sparkles",
			weaponTable: "sword",
			levelLine: "rectangle-ellipsis",
			description: "text-align-justify",
			higherLevel: "chevrons-up",
		},
	);
	const icons = Object.values(BLOCK_ICONS);
	t("ninguno repetido", icons.filter((x, i) => icons.indexOf(x) !== i), []);
	t(
		"enlaces: el de cada tipo y el del nombre de la criatura",
		[LINK_ICONS, LINK_NAME_ICON],
		[{ spell: "wand-sparkles", creature: "scroll-text", condition: "flask-conical", weapon: "sword", armor: "shield" }, "at-sign"],
	);
	const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
	t("«Añadir bloque» y «Meter en…» los usan", [/setIcon\(BLOCK_ICONS\[type\]\)/g.test(view), view.split("BLOCK_ICONS[type]").length - 1], [true, 2]);
	const kit = readFileSync("src/statblock/formKit.ts", "utf8");
	t("el botón de enlazar del formulario, con iconos", /setIcon\(LINK_ICONS\[kind\]\)/.test(kit), true);
}

// ---------- B4: el triángulo de Obsidian ----------
void (async () => {
	const base = { statblock: "dnd5e-2024", name: "Guardia", ac: 16, hp: 11 };
	const layout = statblockLayout(readStatblock(base, "Guardia"), {
		template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "collapsible", title: "Más", blocks: [{ type: "property", field: "ac" }] } as Block] },
		catalog: { customConditions: [], conditionOverrides: {} },
	});
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	const details = parent.querySelector("details");
	const first = details?.querySelector(":scope > summary")?.firstElementChild;
	t("en la hoja: el plegable, con el triángulo de Obsidian delante del título", [details?.classList.contains("strakes-fold"), first?.className], [true, "collapse-icon strakes-fold-icon"]);
	t("solo uno", details?.querySelectorAll(".strakes-fold-icon").length, 1);

	const css = readFileSync("src/styles.css", "utf8");
	t(
		"sin el triángulo del navegador; cerrado, gira; el puntero de Obsidian en las secciones del formulario",
		[/\.strakes-fold > summary \{\s*list-style: none;/.test(css), /\.strakes-fold:not\(\[open\]\) > summary > \.strakes-fold-icon svg\.svg-icon/.test(css), /\.strakes-sb-section > summary \{\s*cursor: var\(--cursor\);/.test(css)],
		[true, true, true],
	);
	const kit = readFileSync("src/statblock/formKit.ts", "utf8");
	const look = readFileSync("src/statblock/templateLook.ts", "utf8");
	t("también en el formulario y en la Apariencia del editor", [/addFoldIcon\(det,/.test(kit), /addFoldIcon\(details, summary\)/.test(look)], [true, true]);
})();
