// 1.10, paso 11c.8c («Resultado del 11d», sección 2): «Salv» de la Ficha con «Etiquetas» (W2), la línea de «Características
// con habilidades» con el grosor de «Marco y líneas» (W3), la letra de ventaja de la propiedad Iniciativa con la pieza de las
// tablas (W7) y todas las filas de salvaciones y habilidades con «Valores» (W11).
import { readFileSync } from "node:fs";
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { LOOK_SELECTORS, textGroupOf } from "../src/statblock/lookPick";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const draw = async (note: Record<string, unknown>, blocks: unknown[]) => {
	const el = dom.window.document.createElement("div");
	const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", dex: 14, ...note }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: blocks as StatblockTemplate["blocks"] }, catalog });
	await renderStatblock({} as never, el, layout, "x.md", {} as never, 1);
	return el.querySelector(".strakes-statblock") as HTMLElement;
};
const css = readFileSync("src/styles.css", "utf8");
/** Los selectores de la regla de CSS que usa las variables de un texto (`--sb-…-font`). */
const ruleOf = (part: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[2].includes(`font-family: var(--sb-${part}-font)`)).flatMap((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((x) => x.trim()));
const lookOf = (part: string) => (LOOK_SELECTORS.find(([p]) => p === part)?.[1] ?? "").split(/,\s*(?![^()]*\))/).map((x) => x.trim());

// ---------- W3: la línea entre la salvación y las habilidades, con el grosor de «Marco y líneas» ----------
{
	const rule = /\.strakes-stat-ability-skill-list\.has-line \{([^}]*)\}/.exec(css)?.[1] ?? "";
	t("W3: la línea, con el color y el grosor de «Marco y líneas», como las demás", rule.includes("border-top: var(--sb-lines-width, var(--hr-thickness)) solid var(--sb-lines-color, var(--hr-color));"), true);
}

// ---------- W11: las filas y el número pequeño, con «Valores» (en el CSS y al pulsar en la vista previa) ----------
{
	const moved = [".strakes-stat-ability-row", ".strakes-stat-ability-small"];
	t("W11: en la regla de «Valores», no en la de «Texto»", [moved.every((s) => ruleOf("value").includes(s)), moved.some((s) => ruleOf("text").includes(s))], [true, false]);
	t("W11: también en los selectores del clic de «Apariencia»", [moved.every((s) => lookOf("value").includes(s)), moved.some((s) => lookOf("text").includes(s))], [true, false]);
}

void (async () => {
	// ---------- W2: «Salv» de la Ficha, con «Etiquetas»; el número, con «Valores» ----------
	const cards = await draw({ pb: 2, str: 10 }, [{ type: "abilities", style: "cards" }]);
	const save = cards.querySelector(".strakes-stat-ability-card-save") as HTMLElement;
	t("W2: «Salv» en su span de etiqueta y el número detrás", [save.textContent, [...save.children].map((c) => [c.className, c.textContent])], ["Salv +0", [["strakes-stat-row-label", "Salv"]]]);
	t("W2: un clic en «Salv», «Etiquetas»; en el número, «Valores»", [textGroupOf(save.firstElementChild as Element, cards), textGroupOf(save, cards)], ["label", "value"]);

	// ---------- W7: la letra de la Iniciativa, con la pieza de las tablas (y su nombre al pasar el ratón) ----------
	const letterOf = (el: Element | null) => {
		const adv = el?.querySelector(".strakes-stat-adv");
		return [adv?.textContent, adv?.getAttribute("aria-label"), el?.textContent];
	};
	const line = await draw({ initiative_advantage: "advantage" }, [{ type: "property", field: "initiative" }]);
	t("W7: en línea, «Iniciativa V +2 (12)» con «Ventaja» al pasar el ratón", letterOf(line.querySelector(".strakes-stat-line")), ["V", "Ventaja", "Iniciativa V +2 (12)"]);
	const box = await draw({ initiative_advantage: "disadvantage" }, [{ type: "property", field: "initiative", labelAt: "above", inBox: true, subAt: "below", subDim: true }]);
	t("W7: en cuadro, en el valor", letterOf(box.querySelector(".strakes-stat-boxed-value")), ["D", "Desventaja", "D +2"]);
	const large = await draw({ initiative_advantage: "advantage" }, [{ type: "property", field: "initiative", labelAt: "none", large: true, subAt: "below", subDim: true }]);
	t("W7: grande", letterOf(large.querySelector(".strakes-stat-large")), ["V", "Ventaja", "V +212"]);
	const value = await draw({ initiative_advantage: "advantage" }, [{ type: "property", field: "initiative", labelAt: "none", detail: false }]);
	t("W7: solo valor, sin lo de detrás", letterOf(value.querySelector(".strakes-stat-line")), ["V", "Ventaja", "V +2"]);
	const compound = await draw({ initiative_advantage: "advantage" }, [{ type: "compound", parts: [{ field: "initiative", label: true }] }]);
	t("W7: en un texto compuesto", letterOf(compound.querySelector(".strakes-stat-compound")), ["V", "Ventaja", "Iniciativa V +2 (12)"]);
	const table = await draw({ save_advantage: { dex: "advantage" } }, [{ type: "property", field: "saves", all: true }]);
	t("W7: la misma pieza que en las tablas", letterOf(table.querySelector(".strakes-stat-all-saves")).slice(0, 2), ["V", "Ventaja"]);
	const plain = await draw({}, [{ type: "property", field: "initiative" }]);
	t("W7: sin ventaja, sin letra ni hueco", [plain.querySelector(".strakes-stat-adv"), plain.querySelector(".strakes-stat-line")?.textContent], [null, "Iniciativa +2 (12)"]);
	t("W7: la letra lleva al estilo del valor en la vista previa", textGroupOf(line.querySelector(".strakes-stat-adv") as Element, line), "value");

	// ---------- W11: cada fila y el número pequeño llevan a «Valores» al pulsarlos ----------
	const skills = await draw({ initiative_advantage: "advantage" }, [{ type: "abilitySkills", initiative: true }]);
	const rows = [...skills.querySelectorAll(".strakes-stat-ability-row")];
	const small = skills.querySelector(".strakes-stat-ability-small") as Element;
	t("W11: salvaciones, habilidades, iniciativa y número pequeño de «Características con habilidades», «Valores»", [rows.length > 6, [...new Set(rows.flatMap((r) => [r, ...r.children].map((x) => textGroupOf(x, skills))))], textGroupOf(small, skills)], [true, ["value"], "value"]);
	const row = await draw({ initiative_advantage: "advantage" }, [{ type: "property", field: "initiative", style: "row" }]);
	const rowEl = row.querySelector(".strakes-stat-row-style") as Element;
	t("W11: la Iniciativa en «Fila», «Valores» (el nombre también)", [...new Set([rowEl, ...rowEl.children].map((x) => textGroupOf(x, row)))], ["value"]);
})();
