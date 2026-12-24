// 1.10, paso 11c.3i2: opciones del editor de plantillas que cambian la hoja (Resultado del 11c.2, 2.8: C1, C7, C14, C24,
// C28), las de General y Apariencia (C12, C13, C15, C20, C29) y la pestaña nueva «Entradas».
import { ExtraButtonComponent, MarkdownRenderer, Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { readSpell } from "../src/spells/data";
import { spellLayout } from "../src/spells/layout";
import { spellTemplateUsage } from "../src/statblock/formVisibility";
import { sectionToEntries } from "../src/statblock/templateEdit";
import { Block, BUILTIN_TEMPLATES, builtinSpellTemplates, innerBlocks, normalizeTemplate, PropertyBlock, StatblockTemplate, BUILTIN_TEMPLATE } from "../src/statblock/template";
import { OptionsContext, renderBlockOptions } from "../src/statblock/templateOptions";
import { LookContext, renderAppearance, renderEntries, renderGeneral } from "../src/statblock/templateLook";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	for (const block of text.split("\n\n")) el.appendChild(dom.window.document.createElement("p")).append(block);
	return Promise.resolve();
};

// Un `Setting` mínimo (como en el 11c.3i1): apunta cada fila con su nombre, su descripción y sus controles.
type Row = { name: string; desc?: string; toggle?: { value: boolean; change: (v: boolean) => void }; dropdown?: { value: string; options: string[]; change: (v: string) => void } };
let rows: Row[] = [];
const chain = <T extends object>(o: T): T =>
	new Proxy(o, {
		get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)),
	});
Object.assign(Setting.prototype, {
	setName(this: { row: Row }, n: string) {
		this.row = { name: n };
		rows.push(this.row);
		return this;
	},
	setDesc(this: { row: Row }, d: string) {
		this.row.desc = d;
		return this;
	},
	setHeading() {
		return this;
	},
	addToggle(this: { row: Row }, build: (c: unknown) => void) {
		const tg = { value: false, change: (_: boolean) => {} };
		this.row.toggle = tg;
		build(chain({ toggleEl: dom.window.document.createElement("div"), setValue: (v: boolean) => ((tg.value = v), chain({ setDisabled: () => chain({ onChange: (f: (v: boolean) => void) => (tg.change = f) }) })) }));
		return this;
	},
	addDropdown(this: { row: Row }, build: (c: unknown) => void) {
		const dd = { value: "", options: [] as string[], change: (_: string) => {} };
		this.row.dropdown = dd;
		const c: Record<string, unknown> = {
			addOption: (v: string) => (dd.options.push(v), c),
			setValue: (v: string) => ((dd.value = v), c),
			setDisabled: () => c,
			onChange: (f: (v: string) => void) => ((dd.change = f), c),
		};
		build(c);
		return this;
	},
	addText(this: { row: Row }, build: (c: unknown) => void) {
		const input = dom.window.document.createElement("input");
		const c: Record<string, unknown> = { inputEl: input, setValue: () => c, setPlaceholder: () => c, setDisabled: () => c, onChange: () => c };
		build(c);
		return this;
	},
	addSlider(this: { row: Row }, build: (c: unknown) => void) {
		const input = dom.window.document.createElement("input");
		build(chain({ sliderEl: input }));
		return this;
	},
	addColorPicker(this: { row: Row }, build: (c: unknown) => void) {
		build(chain({}));
		return this;
	},
	addExtraButton() {
		return this;
	},
});

// El nombre de la fila (paso 11c.3i3a): ahí va la etiqueta «PJ».
// La fila entera (paso 11c.3i3a: el título de un grupo de opciones va delante de sus filas).
Object.defineProperty(Setting.prototype, "settingEl", {
	configurable: true,
	get(this: { fakeEl?: HTMLElement }) {
		return (this.fakeEl ??= dom.window.document.createElement("div"));
	},
});
Object.defineProperty(Setting.prototype, "nameEl", {
	configurable: true,
	get(this: { row: Row & { nameEl?: HTMLElement } }) {
		return (this.row.nameEl ??= dom.window.document.createElement("div"));
	},
});
// Los colores de Apariencia miden el que se ve (`resolveColor`): aquí no hace falta.
Object.assign(dom.window.HTMLElement.prototype, {
	setCssStyles() {},
	get win() {
		return dom.window;
	},
});
// El ⟲ de los grupos de Apariencia.
Object.assign(ExtraButtonComponent.prototype, {
	extraSettingsEl: dom.window.document.createElement("div"),
	setIcon() {
		return this;
	},
	setTooltip() {
		return this;
	},
	setDisabled() {
		return this;
	},
	onClick() {
		return this;
	},
});

const names = () => rows.map((r) => r.name).filter(Boolean);
const rowOf = (name: string) => {
	const r = rows.find((x) => x.name === name);
	if (!r) throw new Error(`Sin la fila ${name}: ${names().join(", ")}`);
	return r;
};
const blockOptions = (b: Block, kind: "statblock" | "spell" = "statblock") => {
	rows = [];
	renderBlockOptions(dom.window.document.createElement("div"), b, {
		app: {} as never,
		readOnly: false,
		commit: (apply) => apply(),
		live: (apply) => apply(),
		done: () => {},
		entryNames: () => [],
		kind,
	} as OptionsContext);
	return names();
};
/** El último panel dibujado (para los títulos de los grupos de Apariencia). */
let panel: HTMLElement = dom.window.document.createElement("div");
const look = (render: (el: HTMLElement, t: StatblockTemplate, ctx: LookContext) => void, tpl: StatblockTemplate) => {
	rows = [];
	panel = dom.window.document.createElement("div");
	render(panel, tpl, { app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, open: new Set(["frame"]) });
	return names();
};
const prop = (field: string, extra: Record<string, unknown> = {}) => ({ type: "property", field, ...extra }) as PropertyBlock;
const catalog = { customConditions: [], conditionOverrides: {} };
const tpl = (blocks: Block[], extra: Partial<StatblockTemplate> = {}) => normalizeTemplate({ name: "P", blocks, ...extra }) as StatblockTemplate;

// ---------- C1: cada bloque, con sus opciones ----------
{
	const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", ac: 17, ac_note: "armadura natural", dex: 14, skills: { stealth: 4 } }, "X");
	const t1 = tpl([prop("ac"), prop("ac", { detail: false }), prop("skills", { all: true }), prop("skills")]);
	const layout = statblockLayout(sb, { template: t1, catalog });
	const [ac1, ac2, sk1, sk2] = t1.blocks as PropertyBlock[];
	t("C1: el primer bloque, con sus opciones", layout.valueOf?.(ac1)?.value, "17 (armadura natural)");
	t("C1: el segundo, con las suyas (sin el texto de detrás)", layout.valueOf?.(ac2)?.parts, { main: "17", sub: "armadura natural" });
	t("C1: «Todas las habilidades» en uno: la tabla, y en el otro, la línea solo con las de competencia", [sk1.all, layout.allSkills?.length, layout.valueOf?.(sk2)?.value], [true, 3, "Sigilo +4"]);

	// Las plantillas de serie se ven igual: cada bloque de un campo repetido da lo mismo que el primero.
	const rich = readStatblock(
		{ statblock: "dnd5e-2024", name: "Y", ac: 15, hp: 45, hp_formula: "6d10 + 12", cr: "3", speed: { walk: 30, fly: 60 }, wis: 14, skills: { perception: 4 }, senses: { darkvision: 60 }, languages: ["Común"] },
		"Y",
	);
	const fireball = readSpell(
		{ spell: "dnd5e-2024", name: "Bola", level: 3, school: "evocation", casting_time: { amount: 1, unit: "action" }, range: { type: "self" }, area: { shape: "cone", size: 15 }, components: ["v", "s", "m"], materials: [{ text: "un diamante", cost: "300 po", consumed: true }], duration: { type: "timed", amount: 1, unit: "minute", concentration: true }, ritual: true, trigger: "cuando…", damage: [{ parts: [{ dice: "8d6", type: "fire", per_level: "1d6" }] }] },
		"Bola",
	);
	const props = (blocks: readonly Block[]): PropertyBlock[] => blocks.flatMap((b) => (b.type === "property" ? [b] : props(innerBlocks(b))));
	const differ: string[] = [];
	for (const template of BUILTIN_TEMPLATES) {
		const l = statblockLayout(rich, { template, catalog });
		for (const b of props(template.blocks)) if (JSON.stringify(l.valueOf?.(b)) !== JSON.stringify(l.values[b.field])) differ.push(`${template.name}: ${b.field}`);
	}
	for (const template of builtinSpellTemplates()) {
		const l = spellLayout(fireball, { template, catalog });
		for (const b of props(template.blocks)) if (JSON.stringify(l.valueOf?.(b)) !== JSON.stringify(l.values[b.field])) differ.push(`${template.name}: ${b.field}`);
	}
	t("C1: las plantillas de serie se ven igual", differ, []);

	// Conjuros: dos «Componentes», uno con círculos y sin materiales (antes se perdían los materiales del otro).
	const t2 = tpl([prop("components", { withCircles: true, withMaterials: false }), prop("components")], { kind: "spell" });
	const sl = spellLayout(fireball, { template: t2, catalog });
	const [c1, c2] = t2.blocks as PropertyBlock[];
	t("C1: componentes, cada uno con lo suyo", [sl.valueOf?.(c1)?.value, sl.valueOf?.(c2)?.value], ["V, S, M", "V, S, M (un diamante)"]);
	// El formulario enseña lo que use cualquiera de los bloques.
	t("C1: el formulario mira todos los bloques del campo", spellTemplateUsage(tpl([prop("range", { rangeArea: "none" }), prop("range")], { kind: "spell" })).rangeArea, true);
	t("C1: sin el aviso del primer bloque", blockOptions(prop("ac")).some((n) => /primer bloque/.test(n)), false);
}

// ---------- C24: coste, conversión y «se consume» también en «Componentes» ----------
{
	const comps = blockOptions(prop("components"), "spell");
	t("C24: debajo de «Materiales», apagadas", comps.slice(comps.indexOf("Materiales"), comps.indexOf("Materiales") + 3), ["Materiales", "Coste", "«Se consume»"]);
	t("C24: «Convertir el coste», solo con el coste", blockOptions(prop("components", { withCost: true }), "spell").includes("Convertir el coste"), true);
	t("C24: sin materiales, ninguna", blockOptions(prop("components", { withMaterials: false }), "spell").includes("Coste"), false);
	const sp = readSpell({ spell: "dnd5e-2024", name: "D", components: ["v", "m"], materials: [{ text: "un diamante", cost: "300 po", consumed: true }] }, "D");
	const t3 = tpl([prop("components", { withCost: true, withConsumed: true })], { kind: "spell" });
	t("C24: en la hoja, con el coste y «se consume»", spellLayout(sp, { template: t3, catalog }).values.components?.value, "V, M (un diamante (300 po, se consume))");
}

// ---------- C29: de dónde sale el aspecto de las casillas ----------
{
	rows = [];
	blockOptions(prop("ritual", { style: "check" }), "spell");
	t("C29: «Casilla» dice de dónde sale su forma", rowOf("Forma").desc, "Casilla o círculo, según «Forma de las casillas».");
	blockOptions(prop("components"), "spell");
	t("C29: también «Casilla en cada letra»", /Forma de las casillas/.test(rowOf("Casilla en cada letra").desc ?? ""), true);
}

// ---------- C28: las mismas opciones de tarjeta en la sección y en una entrada suelta ----------
{
	const section = blockOptions({ type: "section", field: "spellcasting", cards: true, bigData: true } as Block);
	const entry = blockOptions({ type: "entry", section: "spellcasting", name: "Conjuros", card: true, bigData: true } as Block);
	const card = ["Título centrado", "Fila de datos", "Etiqueta", "Texto grande", "En cuadro", "Espacios en la tarjeta", "Característica de lanzamiento"];
	t("C28: en la sección", card.filter((n) => section.includes(n)), card);
	t("C28: en una entrada suelta, las mismas", card.filter((n) => entry.includes(n)), card);
	t("C28: en otra sección, sin las de lanzamiento", blockOptions({ type: "entry", section: "traits", name: "X", card: true, bigData: true } as Block).includes("Espacios en la tarjeta"), false);
	const root: Block[] = [{ type: "section", field: "spellcasting", cards: true, centerTitle: true, bigData: { labelAt: "above", inBox: true }, slotsLayout: "rows", abilityLine: false, statsInRow: true }];
	sectionToEntries(root, [0], ["Conjuros"]);
	t("C28: «Convertir en entradas» las conserva todas", root, [{ type: "entry", section: "spellcasting", name: "Conjuros", card: true, centerTitle: true, bigData: { labelAt: "above", inBox: true }, slotsLayout: "rows", abilityLine: false, statsInRow: true }]);
	t("C28: se leen de la plantilla", tpl(root).blocks[0], { type: "entry", section: "spellcasting", name: "Conjuros", bigData: { labelAt: "above", inBox: true }, card: true, centerTitle: true, abilityLine: false, statsInRow: true, slotsLayout: "rows" });
}

// ---------- C14: los usos del bloque de lanzamiento de conjuros siguen «Usos y recuperación» ----------
{
	const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", spellcasting: [{ name: "Magia", uses: 3, recovery: ["long"], text: "Lanza." }] }, "X");
	const entry = (below: boolean) => statblockLayout(sb, { template: { ...BUILTIN_TEMPLATE, ...(below ? { recovery: "below" as const } : {}) }, catalog }).sections.find((s) => s.key === "spellcasting")?.entries[0];
	const after = entry(false);
	const below = entry(true);
	t("C14: detrás del nombre, como siempre", [after?.name, after?.recovery], [`Magia (${/\((.*)\)/.exec(after?.name ?? "")?.[1]})`, undefined]);
	t("C14: debajo, el nombre solo y la recuperación en su línea", [below?.name, !!below?.recovery?.length, below?.markdown], ["Magia", true, "***Magia***\n\nLanza."]);
}

// ---------- C7: sin el título, las casillas de la introducción no se pierden ----------
void (async () => {
	const draw = async (template: StatblockTemplate, entries: unknown[]) => {
		const el = dom.window.document.createElement("div");
		const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "D", entries }, "D"), { template, catalog });
		await renderStatblock({} as never, el, layout, "d.md", {} as never, 1);
		return el;
	};
	const lash = { kind: "legendary_actions", name: "Latigazo", text: "x" };
	const intro = { kind: "legendary_actions", intro: true, uses: 3 };
	const withIntro = await draw(tpl([{ type: "section", field: "legendary_actions", showTitle: false }]), [intro, lash]);
	const p = withIntro.querySelector(".strakes-stat-section > .strakes-stat-entry p");
	t("C7: al final de la introducción", [!!withIntro.querySelector(".strakes-stat-section-title"), !!p?.textContent?.length, !!p?.querySelector("input, .strakes-stat-boxes, [class*='box']")], [false, true, true]);
	const bare = await draw(tpl([{ type: "section", field: "legendary_actions", showTitle: false, intro: false }]), [intro, lash]);
	t("C7: sin introducción, en su línea", bare.querySelector(".strakes-stat-intro-uses .strakes-stat-key")?.textContent, "Usos de acción legendaria:");
	const other = await draw(tpl([{ type: "section", field: "traits", showTitle: false }]), [{ kind: "traits", intro: true, uses: 2 }, { kind: "traits", name: "R", text: "y" }]);
	const otherP = other.querySelector(".strakes-stat-section > .strakes-stat-entry");
	t("C7: en otra sección, con su texto o «Usos:»", !!otherP, true);
	const titled = await draw(tpl([{ type: "section", field: "legendary_actions" }]), [intro, lash]);
	t("C7: con título, como siempre (tras él)", [!!titled.querySelector(".strakes-stat-section-title [class*='box'], .strakes-stat-section-title input"), !!titled.querySelector(".strakes-stat-intro-uses")], [true, false]);
})();

// ---------- Pestañas: General, Entradas y Apariencia ----------
{
	const plain = tpl([]);
	const framed = tpl([], { appearance: { border: { width: 2 } } });
	t("C13: «Margen interior», en «Marco y líneas» y solo con marco (no en General)", [look(renderAppearance, plain).includes("Margen interior"), look(renderAppearance, framed).includes("Margen interior"), look(renderGeneral, framed).includes("Margen interior")], [false, true, false]);
	t("General: sin la sección «Entradas»", look(renderGeneral, plain).includes("Mostrar el origen de las entradas"), false);
	const spell = tpl([], { kind: "spell" });
	t("General de conjuro: «Forma de las casillas», al final de Textos", look(renderGeneral, spell).slice(-1), ["Forma de las casillas"]);
	t("Entradas: lo de General, la forma de las casillas y los iconos, en tres secciones", look(renderEntries, plain), [
		"Junto al nombre",
		"Mostrar el origen de las entradas",
		"Iconos de acción",
		"Datos destacados",
		"Usos",
		"Usos y recuperación",
		"Usos",
		"Contador de usos",
		"Forma de las casillas",
		"Opciones",
		// Desde la versión 3 de la maqueta de las opciones en la hoja: qué se ve, la forma y su casilla.
		"Opciones sin elegir",
		"Forma de las opciones",
		"Opciones en tarjetas",
	]);
	rows = [];
	look(renderEntries, plain);
	t("C20: con las demás, aparte y plegadas u ocultas (por defecto)", rowOf("Opciones sin elegir").dropdown, { value: "", options: ["all", "folded", ""], change: rowOf("Opciones sin elegir").dropdown?.change });
	const app = look(renderAppearance, plain);
	const groups = Array.from(panel.querySelectorAll("summary")).map((x) => x.textContent);
	t("Apariencia: «Marco y líneas», sin «Otros»", [groups.includes("Marco y líneas"), groups.includes("Otros"), app.includes("Fondo de los cuadros"), app.includes("Iconos de acción")], [true, false, true, false]);
	t("C13: «Líneas de borde a borde», solo con marco", [app.includes("Líneas de borde a borde"), look(renderAppearance, framed).includes("Líneas de borde a borde")], [false, true]);
	look(renderAppearance, plain);
	t("C12: la barra tapa el borde", rowOf("Color de la barra de arriba y abajo").desc, "Tapa el borde de arriba y de abajo.");
}
