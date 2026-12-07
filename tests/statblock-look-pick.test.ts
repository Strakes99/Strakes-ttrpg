// 1.8, paso 7b: en la vista previa del editor de plantillas, con «Apariencia» abierta, un clic en un texto abre el grupo
// de su estilo. Los selectores de `lookPick.ts` son los de `styles.css`, y cada texto de las plantillas de serie (de
// statblock y de conjuro, con notas completas) lleva a un grupo. Se dibuja en jsdom.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import { readSpell } from "../src/spells/data";
import { spellLayout } from "../src/spells/layout";
import { TEXT_PARTS } from "../src/statblock/appearance";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout, StatblockLayout } from "../src/statblock/layout";
import { firstFont, hexColor, LOOK_SELECTORS, lookGroupAt, textGroupOf } from "../src/statblock/lookPick";
import { BUILTIN_TEMPLATES, builtinSpellTemplates, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

// ---------- Los selectores, los de styles.css ----------
{
	const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	const fromCss = new Map<string, Set<string>>();
	for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const sel = m[1].trim().replace(/\s+/g, " ");
		for (const part of TEXT_PARTS) if (m[2].includes(`var(--sb-${part}-`)) (fromCss.get(part) ?? fromCss.set(part, new Set()).get(part))?.add(sel);
	}
	// Los de cada texto en el CSS, sin los de «Estilo» de un bloque (`.strakes-stat-as-…`, aparte) y los de dentro del
	// nombre de una entrada (su `strong`/`em`: se llega por el nombre).
	const expected = TEXT_PARTS.map((part): [string, string[]] => [
		part,
		[
			...new Set(
				[...(fromCss.get(part) ?? [])]
					.flatMap((s) => s.split(/,\s*(?![^()]*\))/))
					.map((s) => s.trim())
					.filter((s) => !s.includes("strakes-stat-as-") && !s.includes(":is(strong, em)")),
			),
		].sort(),
	]);
	const ours = TEXT_PARTS.map((part): [string, string[]] => [
		part,
		(LOOK_SELECTORS.find(([p]) => p === part)?.[1] ?? "")
			.split(/,\s*(?![^()]*\))/)
			.map((s) => s.trim())
			.filter((s) => s)
			.sort(),
	]);
	t("clic de Apariencia: los selectores de cada texto, los de styles.css", ours, expected);
}

// Revisión del paso 8: un selector de clase sin su punto («strakes-statblock.has-frame…») no casa con nada.
{
	const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	const bare = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(",").map((x) => x.trim())).filter((x) => !x.startsWith("@") && /(^|[\s>+~(])strakes-/.test(x));
	t("styles.css: ningún selector con una clase strakes- sin punto", bare, []);
}

// ---------- Cada texto de las plantillas de serie lleva a un grupo ----------
const catalog = { customConditions: [], conditionOverrides: {} };
const statblock = {
	statblock: "dnd5e-2024",
	name: "Archisacerdote",
	size: ["medium"],
	type: ["humanoid"],
	subtype: ["Clérigo"],
	alignment: "Neutral",
	ac: 16,
	initiative_proficiency: "proficient",
	hp_formula: "32d8 + 96",
	speed: { walk: 30, fly: 60 },
	cr: "12",
	str: 16,
	dex: 12,
	con: 17,
	int: 14,
	wis: 21,
	cha: 14,
	save_proficiencies: ["str", "wis"],
	skill_proficiencies: { insight: "proficient", religion: "expertise" },
	resistances: ["fire"],
	immunities: ["poison"],
	condition_immunities: ["charmed"],
	senses: { darkvision: 60 },
	languages: ["común"],
	gear: ["Cota de Malla"],
	entries: [
		{ kind: "traits", name: "Resistencia legendaria", uses: 3, text: "Si falla una tirada de salvación, puede tener éxito." },
		{ kind: "actions", name: "Ataque múltiple", text: "Realiza tres ataques." },
		{ kind: "actions", name: "Estallido", attack: { type: "melee_or_ranged", ability: "wis", range: "5, 60", damage: [{ dice: "4d10", type: "radiant" }] }, text: "" },
		{ kind: "actions", name: "Palabra sagrada", recharge: 4, save: { ability: "wis", area: "emanation 20" }, text: "*Fallo:* daño." },
		{ kind: "bonus_actions", name: "Paso", text: "Se teletransporta." },
		{ kind: "reactions", name: "Protección", text: "Impone desventaja." },
		{ kind: "legendary_actions", name: "Rayo", text: "Ataca." },
	],
	legendary_uses: 3,
	spellcasting: [
		{
			name: "Lanzamiento de conjuros",
			ability: "wis",
			text: "Lanza uno de los siguientes conjuros:",
			at_will: ["{@spell Luz}", "{@spell Taumaturgia}*"],
			per_day: [{ uses: 1, each: true, spells: ["{@spell Golpe de Llamas} (versión de nivel 6)"] }],
		},
	],
	source: "XMM",
	page: 248,
	habitat: ["any"],
};
const spell = {
	spell: "dnd5e-2024",
	name: "Calentar Metal",
	level: 2,
	school: "transmutation",
	ritual: true,
	casting_time: { amount: 1, unit: "bonus_action" },
	trigger: "que realizas cuando algo pasa",
	range: { type: "distance", amount: 60, unit: "feet" },
	area: { shape: "sphere", size: 20 },
	components: ["v", "s", "m"],
	materials: [{ text: "un trozo de hierro", cost: "1 gp", consumed: true }],
	duration: { type: "timed", amount: 1, unit: "minute", concentration: true },
	description: "Elige un objeto de metal.",
	higher_level: "El daño aumenta.",
	attack: "ranged",
	save: ["con"],
	damage: [{ parts: [{ dice: "2d8", type: "fire", per_level: "1d8" }] }],
	healing: { dice: "2d8", mod: true },
	conditions: ["prone"],
	origin: ["Magia Arcana"],
	source: "XPHB",
	page: 284,
};

async function texts(layout: StatblockLayout, template: StatblockTemplate): Promise<string[]> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, layout, "x.md", {} as never, template.columns);
	const root = parent.querySelector(".strakes-statblock") as HTMLElement;
	const walker = dom.window.document.createTreeWalker(root, 4);
	const lost: string[] = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const text = (n.textContent ?? "").trim();
		if (!text) continue;
		const el = n.parentElement as HTMLElement;
		if (!textGroupOf(el, root)) lost.push(`${el.tagName.toLowerCase()}.${el.className.replace(/ /g, ".")}: ${text}`);
	}
	return lost;
}

void (async () => {
	for (const template of BUILTIN_TEMPLATES as StatblockTemplate[]) {
		const layout = statblockLayout(readStatblock(statblock, "Archisacerdote"), { template, catalog });
		t(`clic de Apariencia: todos los textos de «${template.name}» tienen grupo`, await texts(layout, template), []);
	}
	for (const template of builtinSpellTemplates()) {
		const layout = spellLayout(readSpell(spell, "Calentar Metal"), { template, catalog });
		t(`clic de Apariencia: todos los textos del conjuro con «${template.name}» tienen grupo`, await texts(layout, template), []);
	}
})();

// ---------- Casos ----------
{
	const d = dom.window.document;
	const add = (parent: Element, tag: string, cls: string, text?: string) => {
		const el = parent.appendChild(d.createElement(tag));
		if (cls) el.className = cls;
		if (text) el.textContent = text;
		return el;
	};
	const root = d.createElement("div");
	root.className = "strakes-statblock";
	const entry = add(root, "div", "strakes-stat-entry");
	add(add(entry, "span", "strakes-stat-entry-name"), "strong", "", "Rayo.");
	add(entry, "span", "strakes-stat-hl", "+9");
	add(add(root, "div", "strakes-stat-line strakes-stat-as-title"), "span", "strakes-stat-key", "CA");
	const boxed = add(root, "div", "strakes-stat-boxed");
	add(boxed, "div", "strakes-stat-boxed-label", "PG");
	add(boxed, "div", "strakes-stat-boxed-value", "11");
	add(root, "div", "strakes-stat-rule");
	add(root, "span", "strakes-stat-mark");
	add(root, "input", "strakes-stat-box");
	const q = (s: string) => root.querySelector(s);
	t(
		"clic de Apariencia: el texto de dentro gana; «Estilo» del bloque gana a la clase de siempre; fuera de un texto: cuadros, círculos y casillas en Otros, líneas en Marco, entre líneas el texto",
		[
			lookGroupAt(q("strong"), root, true),
			lookGroupAt(q(".strakes-stat-hl"), root, true),
			lookGroupAt(q(".strakes-stat-entry"), root, true),
			lookGroupAt(q(".strakes-stat-key"), root, true),
			lookGroupAt(q(".strakes-stat-line"), root, true),
			lookGroupAt(q(".strakes-stat-boxed-label"), root, true),
			lookGroupAt(q(".strakes-stat-boxed-value"), root, true),
			lookGroupAt(q(".strakes-stat-boxed-value"), root, false),
			lookGroupAt(q(".strakes-stat-rule"), root, false),
			lookGroupAt(q(".strakes-stat-mark"), root, false),
			lookGroupAt(q(".strakes-stat-box"), root, false),
			lookGroupAt(q(".strakes-stat-entry"), root, false),
			lookGroupAt(root, root, false),
			lookGroupAt(d.body, root, true),
		],
		["entryName", "highlight", "text", "label", "title", "boxLabel", "value", "other", "frame", "other", "other", "text", "frame", null],
	);
}

// ---------- Valores que se ven (opciones sin cambiar) ----------
t(
	"valores que se ven: colores calculados en hexadecimal (transparente, nada) y la primera fuente sin comillas",
	[hexColor("rgb(218, 218, 218)"), hexColor("rgba(255, 0, 0, 0.5)"), hexColor("rgba(0, 0, 0, 0)"), hexColor("red"), firstFont('"Inter", -apple-system, sans-serif'), firstFont("")],
	["#dadada", "#ff000080", undefined, undefined, "Inter", undefined],
);
