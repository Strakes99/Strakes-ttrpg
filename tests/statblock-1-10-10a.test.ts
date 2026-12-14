// 1.10, paso 10a: colores del daño (maqueta 13): tipos en los textos, apariencia, frases, defensas y lo resaltado a mano.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { appearanceCss, normalizeAppearance } from "../src/statblock/appearance";
import { damageKey, damageOfText, damageOfType, healingOf, markColor } from "../src/statblock/damageColors";
import { lookGroupAt, resolveColor } from "../src/statblock/lookPick";
import { readSpell } from "../src/spells/data";
import { spellLayout } from "../src/spells/layout";
import { builtinSpellTemplates } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

// Un Markdown mínimo: párrafos y `==resaltado==` como `<mark>`.
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		const html = block.replace(/==(.+?)==/g, "<mark>$1</mark>");
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;

void (async () => {
	// Las claves: los físicos juntos; uno desconocido, ninguna.
	t("clave: un tipo, los físicos juntos y uno desconocido", [damageKey("fire"), damageKey("Slashing"), damageKey("piercing"), damageKey("sagrado")], ["fire", "physical", "physical", undefined]);
	// Un texto libre: el tipo que nombra, en cualquier idioma y como palabra entera.
	t("texto: el tipo que nombra", [damageOfText("7 (2d6) de daño de fuego"), damageOfText("7 (2d6) Fire damage"), damageOfText("daño de fuerza")], ["fire", "fire", "force"]);
	t("texto: «envenenado» no es «veneno»", damageOfText("queda envenenado"), undefined);
	t("texto: «Fuerza» con mayúscula es la característica", damageOfText("CD 15 de Fuerza"), undefined);
	t("texto: dos tipos de colores distintos, ninguno", damageOfText("fuego y frío"), undefined);
	t("texto: los tres físicos, uno", damageOfText("contundente, perforante y cortante"), "physical");
	t("tipo propio: el primero que nombre", [damageOfType("fuego infernal"), damageOfType("sagrado"), damageOfType("cold")], ["fire", undefined, "cold"]);

	// Curación y PG temporales en lo resaltado a mano (decidido el 2026-12-14): [resaltado, texto de delante].
	const heal = (cases: [string, string?][]) => cases.map(([x, before]) => healingOf(x, before ?? ""));
	t(
		"curación: el verbo y los puntos dentro, o el verbo delante en la misma frase",
		heal([
			["recupera 2d8 + 3 PG"],
			["2d8 + 3 PG", "El objetivo recupera "],
			["2d8 + 3", "Recupera un número de puntos de golpe igual a "],
			["10 puntos de vida", "Una criatura recupera "],
			["10 PV", "sana "],
			["regains 2d8 hit points"],
			["2d8 + 3", "The target regains a number of Hit Points equal to "],
			["2d8 de curación"],
			["sanación"],
			["1d8 HP", "it heals "],
		]),
		["healing", "healing", "healing", "healing", "healing", "healing", "healing", "healing", "healing", "healing"],
	);
	t(
		"curación: las excepciones",
		heal([
			["no puede recuperar puntos de golpe"],
			["10 PG", "El objetivo no puede recuperar "],
			["10 hit points", "it can't regain "],
			["sus PG máximos aumentan en 10"],
			["10", "Su máximo de puntos de golpe aumenta en "],
			["recupera la mitad de sus Dados de Golpe"],
			["recupera un uso"],
			["Curar Heridas"],
			["2d6", "Recupera 5 PG y recibe "],
			["2d6", "Recupera 5 PG. Después recibe "],
			["2d6", "Recibe "],
			["10 PG"],
		]),
		Array(12).fill(undefined),
	);
	t(
		"PG temporales: en azul; con una negación delante, nada",
		heal([["10 PG temporales"], ["5 PV temporales"], ["5 temporary hit points"], ["1d4 + 4 puntos de golpe temporales", "obtiene "], ["10 PG temporales", "no obtiene "]]),
		["temp", "temp", "temp", "temp", undefined],
	);
	t(
		"color de lo resaltado: curación, daño, o nada si van juntos",
		[markColor("10 de daño necrótico y recupera la mitad en PG"), markColor("7 (2d6) de daño de fuego"), markColor("2d8 PG", "recupera ")],
		[undefined, "fire", "healing"],
	);

	// Apariencia: el modo, los colores cambiados (los que no son colores o claves, fuera) y su lectura.
	t(
		"apariencia: clase y variables",
		appearanceCss({ damage: { colors: "type", color: { fire: "#ff0000", healing: "green", x: "#000000", cold: "nada" } } as never }),
		{ props: { "--sb-damage-fire": "#ff0000", "--sb-damage-healing": "var(--color-green)" }, classes: ["has-damage-type"] },
	);
	t("apariencia: rojo y verde", appearanceCss({ damage: { colors: "red" } }).classes, ["has-damage-red"]);
	t(
		"apariencia: lectura",
		normalizeAppearance({ damage: { colors: "type", color: { fire: "#ff0000", poison: 3 }, font: "Georgia", weight: 700, italic: true } }),
		{ damage: { font: "Georgia", weight: 700, italic: true, colors: "type", color: { fire: "#ff0000" } } },
	);
	t("apariencia: un modo que no es, fuera", normalizeAppearance({ damage: { colors: "x" } }), undefined);
	// Tras la segunda prueba: la letra del daño (con el grosor, tras la tercera), sin clase: el CSS usa sus variables.
	t(
		"apariencia: la letra del daño",
		appearanceCss({ damage: { font: "Georgia", size: 1.2, weight: 600, smallCaps: true, italic: false } }),
		{
			props: { "--sb-damage-font": '"Georgia", var(--font-text)', "--sb-damage-size": "calc(var(--sb-base-size) * 1.2)", "--sb-damage-weight": "600", "--sb-damage-variant": "small-caps", "--sb-damage-style": "normal" },
			classes: [],
		},
	);

	// El dibujo: el daño de las frases, las palabras de las defensas (sin tocar las condiciones) y lo resaltado a mano.
	const note = {
		statblock: "dnd5e-2024",
		name: "X",
		resistances: ["fire", "frío y relámpago de fuentes mágicas"],
		immunities: ["poison"],
		condition_immunities: ["poisoned"],
		entries: [
			{ kind: "actions", name: "Mordisco", attack: { to_hit: 5, range: "5", damage: [{ parts: [{ dice: "1d10", type: "piercing" }, { dice: "1d6", type: "fuego infernal" }, { dice: "1d4", type: "sagrado" }] }] } },
			{ kind: "traits", name: "Aura", text: "Recibe ==7 (2d6) de daño de fuego== y ==CD 15== y ==fuego y frío==." },
			{ kind: "traits", name: "Bendición", text: "Un aliado recupera ==2d8 + 3 PG== y obtiene ==5 PG temporales==." },
		],
	};
	const layout = statblockLayout(readStatblock(note, "X"), { template: { ...BUILTIN_TEMPLATE, appearance: { damage: { colors: "type" } } } as StatblockTemplate, catalog });
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
	const sb = parent.querySelector(".strakes-statblock") as HTMLElement;
	t("dibujo: la clase del modo", sb.classList.contains("has-damage-type"), true);
	const dmg = (el: Element) => Array.from(el.querySelectorAll(".strakes-dmg")).map((s) => [text(s), s.className.replace("strakes-stat-hl ", "")]);
	const entries = Array.from(sb.querySelectorAll(".strakes-stat-entry"));
	t(
		"frases: cada parte con su color; un tipo propio, el del tipo que nombre; sin ninguno, solo el resaltado",
		dmg(entries.find((e) => text(e)?.includes("Mordisco")) as Element),
		[
			["5 (1d10) de daño perforante", "strakes-dmg is-physical"],
			["3 (1d6) de daño fuego infernal", "strakes-dmg is-fire"],
		],
	);
	t(
		"resaltado a mano: con un tipo, su color; sin ninguno o con dos, el resaltado",
		Array.from((entries.find((e) => text(e)?.includes("Aura")) as Element).querySelectorAll(".strakes-stat-hl")).map((s) => s.className),
		["strakes-stat-hl strakes-dmg is-fire", "strakes-stat-hl", "strakes-stat-hl"],
	);
	t(
		"resaltado a mano: la curación (con el verbo fuera) y los PG temporales",
		Array.from((entries.find((e) => text(e)?.includes("Bendición")) as Element).querySelectorAll(".strakes-stat-hl")).map((s) => s.className),
		["strakes-stat-hl strakes-dmg is-healing", "strakes-stat-hl strakes-dmg is-temp"],
	);
	const line = (label: string) => Array.from(sb.querySelectorAll(".strakes-stat-line")).find((l) => l.querySelector(".strakes-stat-key")?.textContent === label) as Element;
	t(
		"resistencias: solo las palabras de los tipos",
		dmg(line("Resistencias")),
		[
			["Fuego", "strakes-dmg is-fire"],
			["frío", "strakes-dmg is-cold"],
			["relámpago", "strakes-dmg is-lightning"],
		],
	);
	t("resistencias: el texto no cambia", text(line("Resistencias")), "Resistencias Fuego, frío y relámpago de fuentes mágicas");
	t("inmunidades: solo el daño, no la condición", dmg(line("Inmunidades")), [["Veneno", "strakes-dmg is-poison"]]);

	// Sin la opción, las mismas marcas (el color lo pone el CSS solo con la clase del modo).
	const plain = dom.window.document.createElement("div");
	await renderStatblock({} as never, plain, statblockLayout(readStatblock(note, "X"), { template: BUILTIN_TEMPLATE, catalog }), "x.md", {} as never, 1);
	t("sin la opción: sin la clase del modo", (plain.querySelector(".strakes-statblock") as HTMLElement).className.includes("has-damage"), false);

	// Un clic en un daño abre «Daño y curación» (tras la segunda prueba, también sin color: tiene su letra).
	const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
	P.hasClass = function (this: HTMLElement, c: string) {
		return this.classList.contains(c);
	};
	P.setCssStyles = function (this: HTMLElement, styles: Record<string, string>) {
		Object.assign(this.style, styles);
	};
	Object.defineProperty(P, "win", { get: () => dom.window, configurable: true });
	const fire = (root: Element) => Array.from(root.querySelectorAll(".strakes-dmg")).find((s) => text(s)?.includes("2d6")) as Element;
	t("clic en un daño coloreado: su grupo", lookGroupAt(fire(sb), sb, true), "damage");
	const plainSb = plain.querySelector(".strakes-statblock") as Element;
	t("clic en un daño sin color: también su grupo", lookGroupAt(fire(plainSb), plainSb, true), "damage");
	t("clic en otro resaltado: el resaltado", lookGroupAt(plainSb.querySelector(".strakes-stat-hl:not(.strakes-dmg)"), plainSb, true), "highlight");

	// Los campos «Daño» y «Curación» de un conjuro, si una plantilla los añade: cada parte con el color de su tipo.
	const spell = readSpell(
		{ spell: "dnd5e-2024", level: 3, damage: [{ parts: [{ dice: "8d6", type: "fire" }, { dice: "2d6", type: "sagrado" }] }, { parts: [{ dice: "4d6", type: "cold" }] }], healing: { dice: "2d8", mod: true } },
		"X",
	);
	const [T2024] = builtinSpellTemplates();
	const withFields = { ...T2024, blocks: [...T2024.blocks, { type: "property", field: "damage" }, { type: "property", field: "healing" }], appearance: { damage: { colors: "type" } } } as StatblockTemplate;
	const spellParent = dom.window.document.createElement("div");
	await renderStatblock({} as never, spellParent, spellLayout(spell, { template: withFields, catalog }), "x.md", {} as never, 1);
	t("conjuro: el daño, cada parte con su color; los «más» y los «o», sin él", dmg(spellParent), [
		["8d6 de fuego", "strakes-dmg is-fire"],
		["4d6 de frío", "strakes-dmg is-cold"],
		["2d8 + mod.", "strakes-dmg is-healing"],
	]);
	t("conjuro: el texto no cambia", text(Array.from(spellParent.querySelectorAll(".strakes-stat-line")).find((l) => text(l)?.includes("8d6")) as Element), "Daño 8d6 de fuego más 2d6 sagrado o 4d6 de frío");
	// «Propio» empieza en el color que se veía: un color de CSS, en hexadecimal de seis cifras.
	t("propio: el color que se veía, en hexadecimal", resolveColor(parent, "rgb(1, 2, 3)"), "#010203");
	t("propio: la sonda no se queda", parent.querySelector(".strakes-tpl-measure"), null);
})();
