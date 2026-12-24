// 1.10, paso 11c.3d: estilos y colores (E1–E9, D7, D8, D10, D11) y textos (H3, H4).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { appearanceCss, normalizeAppearance, TEXT_PARTS } from "../src/statblock/appearance";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { DAMAGE_COLOR_DEFAULTS, DAMAGE_SETTING_KEYS, damageColorProps } from "../src/statblock/damageColors";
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
async function draw(note: Record<string, unknown>, template: Partial<StatblockTemplate>): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", pc: true, ...note }, "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog });
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
// El símbolo de una marca va unido a su nombre con U+2060 (sin anchura; 11c.6): aquí, como el espacio que se ve.
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\s\u2060]+/g, " ").trim() ?? null;

// ---------- E1, E3, D8, D11: el CSS ----------
{
	const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	const KEYS = ["font", "size", "weight", "variant", "style", "color"];
	// Desde la versión 3 de la maqueta de las opciones, también para la ficha flotante de una opción (`.strakes-option-card`).
	const defaults = /\.strakes-statblock,\s*\.strakes-option-card \{([^{}]*--sb-title-font[^{}]*)\}/.exec(css)?.[1] ?? "";
	t(
		"E1: cada parte de cada estilo, con su valor por defecto",
		TEXT_PARTS.flatMap((p) => KEYS.filter((k) => !new RegExp(`--sb-${p}-${k}:`).test(defaults)).map((k) => `${p}-${k}`)),
		[],
	);
	t("E1: las reglas solo usan la variable (sin valor de reserva)", css.match(new RegExp(`var\\(--sb-(${TEXT_PARTS.join("|")})-\\w+,`, "g")) ?? [], []);
	t("E3: una sola regla de «Recuperación y origen»", (css.match(/[^{}]+\{[^{}]*var\(--sb-recovery-font\)/g) ?? []).length, 1);
	t("D8: sin versalitas propias en las etiquetas", /--sb-label-variant: normal;/.test(defaults), true);
	t("D11: «Texto grande», del tamaño de los títulos de sección", /--sb-large-size: var\(--h4-size\);/.test(defaults), true);
}

// ---------- E7: «Nombres de opción» ----------
t("E7: un estilo más, con sus variables", appearanceCss({ optionName: { weight: 400, italic: false } }).props, { "--sb-optionName-weight": "400", "--sb-optionName-style": "normal" });
t("E7: se lee de la plantilla", normalizeAppearance({ optionName: { color: "red", x: 1 } }), { optionName: { color: "red" } });

// ---------- D10: los colores del daño, de los ajustes ----------
{
	const props = damageColorProps({});
	t("D10: dos tonos por color, uno por modo", Object.keys(props).length, DAMAGE_SETTING_KEYS.length * 2);
	t("D10: el de serie, ajustado para leerse en modo claro", props["--strakes-dmg-radiant-light"] !== DAMAGE_COLOR_DEFAULTS.radiant, true);
	t("D10: uno cambiado", damageColorProps({ fire: "#000000" })["--strakes-dmg-fire-light"], "#000000");
	t("D10: al descargar, vacíos", Object.values(damageColorProps({}, true)).every((v) => v === ""), true);
	t("D10: la plantilla ya no los tiene", normalizeAppearance({ damage: { colors: "type", color: { fire: "#ff0000" } } }), { damage: { colors: "type" } });
}

// ---------- Tras probar el 11c.3d: «Color de resaltado» en el daño, y el selector del fondo ----------
{
	t("Daño con el color de resaltado: su clase", appearanceCss({ damage: { colors: "highlight" } }).classes, ["has-damage-highlight"]);
	t("Daño con el color de resaltado: se lee de la plantilla", normalizeAppearance({ damage: { colors: "highlight" } }), { damage: { colors: "highlight" } });
	t("Daño: un modo desconocido no se lee", normalizeAppearance({ damage: { colors: "blue" } }), undefined);
	const css = readFileSync("src/styles.css", "utf8");
	t("Daño con el color de resaltado: el del «Resaltado»", /\.strakes-statblock\.has-damage-highlight \.strakes-dmg,\s*\.strakes-option-card\.has-damage-highlight \.strakes-dmg \{\s*color: var\(--sb-highlight-color\);/.test(css), true);
	const look = readFileSync("src/statblock/templateLook.ts", "utf8");
	const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
	t("Tablas de conjuros: las mismas columnas en toda la ficha", /table\.strakes-stat-spell-table \{\s*table-layout: fixed;/.test(plain), true);
	t("Tabla de armas: las mismas columnas", /table\.strakes-stat-weapon-table \{\s*table-layout: fixed;/.test(plain), true);
	t("Tablas: nada sin partir", /stat-(weapon|spell)-table [^{]*\{[^}]*nowrap/.test(plain), false);
	t("Tablas: sin desplazarse en horizontal", plain.includes("overflow-x: auto;\n}") && plain.includes("strakes-stat-table-scroll"), false);
	t("Tablas: las cabeceras y la salvación pueden partir", /data-table th \{[^}]*nowrap|td\.is-save[^{]*\{[^}]*nowrap/.test(plain), false);
	t("El fondo sin medir enseña el de la nota", look.includes(`color(frame, L("background"), ["background"], m?.background, false, "var(--background-primary)")`), true);
}

void (async () => {
	// ---------- E6, E7: las opciones de clase y las líneas de conjuros ----------
	const options = { entries: [{ kind: "traits", name: "Maniobras", text: "T.", options: { title: "Maniobras", items: [{ name: "Riposte", chosen: true, text: "Contraataca." }] } }] };
	const open = await draw(options, { blocks: [{ type: "section", field: "traits" }] });
	t("E7: el título de las opciones, con «Etiquetas»", !!open.querySelector(".strakes-stat-options-title.strakes-stat-key"), true);
	t("E7: el nombre de la opción, con su clase", text(open.querySelector(".strakes-stat-options:not(.is-names) .strakes-stat-option-name")), "● Riposte.");
	const names = await draw(options, { optionsLook: "names", blocks: [{ type: "section", field: "traits" }] });
	t("E7: con «Solo los nombres», fuera de «Nombres de opción»", [!!names.querySelector(".strakes-stat-options.is-names"), !!names.querySelector(".strakes-stat-options-title.strakes-stat-key")], [true, true]);
	const spells = await draw({ wis: 16, spellcasting: [{ ability: "wis", levels: [{ level: 1, slots: 2, spells: ["Bendición"] }] }] }, { blocks: [{ type: "section", field: "spellcasting" }] });
	t("E6: la etiqueta de las líneas de conjuros, con «Etiquetas»", text(spells.querySelector(".strakes-stat-spell-line > strong.strakes-stat-key")), "Nivel 1 (2 espacios):");

	// ---------- E4: los contadores de las filas de las tarjetas, con «Contador» ----------
	const fey = { entries: [{ kind: "traits", name: "Tocado por las Hadas", text: "T.", counters: [{ name: "Bendición", uses: 1, recovery: ["long"] }] }] };
	const big: Partial<StatblockTemplate> = { blocks: [{ type: "section", field: "traits", cards: true, bigData: true }] };
	const boxes = await draw(fey, big);
	t("E4: en casillas, su nombre con «Contador»", text(boxes.querySelector(".strakes-stat-bignum-label.strakes-stat-as-counter")), "Bendición");
	const counter = await draw(fey, { ...big, usesDisplay: "counter" });
	t("E4: en contador, su nombre con «Contador»", text(counter.querySelector(".strakes-stat-bignum-group-label.strakes-stat-as-counter")), "Bendición");
})();
