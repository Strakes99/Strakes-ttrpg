// 1.10, paso 11c.10: los arreglos de la revisión final del 11c («Resultado de la revisión final del 11c», 2026-12-24).
// A1 el estilo de los nombres de opción; A2 los botones del texto de una opción, en una barrita sobre el campo; A3 y W10
// (revisada) el clic en las vistas previas; A4 el escalón de «Conjuros sin preparar en lista»; J1–J5 la hoja y el CSS;
// K1–K2 el área «Especial» (K1 y K2, también en los tests del 11c.3h2 y del 11c.8d); M1–M6, A6 y A7 los textos.
import { dom } from "./jsdom-dom";
import { readFileSync } from "fs";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { LOOK_SELECTORS } from "../src/statblock/lookPick";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
const { linkifyElement } = require("../src/links/linkify") as typeof import("../src/links/linkify");
const { createFormKit } = require("../src/statblock/formKit") as typeof import("../src/statblock/formKit");

setLocale("es");
setTranslateContent(true);
// Las ayudas de Obsidian que usan `linkify` y las piezas del kit y no trae `jsdom-dom.ts` (como en los tests del 11c.9).
(globalThis as { NodeFilter?: unknown }).NodeFilter ??= dom.window.NodeFilter;
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass ??= function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass ??= function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass ??= function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles ??= function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
if (!("doc" in P)) Object.defineProperty(P, "doc", { get(this: HTMLElement) { return this.ownerDocument; } });
(globalThis as Record<string, unknown>).ResizeObserver ??= class {
	observe(): void {}
	disconnect(): void {}
};

// El Markdown, a lo justo: los párrafos y `***nombre***`.
const rendered: string[] = [];
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	rendered.push(text);
	for (const block of text.split("\n\n")) {
		const p = el.appendChild(dom.window.document.createElement("p"));
		const html = block.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>");
		p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	}
	return Promise.resolve();
};

const css = readFileSync("src/styles.css", "utf8");
const src = (file: string) => readFileSync(`src/${file}`, "utf8");
const catalog = { customConditions: [], conditionOverrides: {} };
const note = {
	statblock: "dnd5e-2024",
	name: "Damien",
	pc: true,
	entries: [
		{
			kind: "traits",
			name: "Invocaciones",
			text: "Intro.",
			options: {
				title: "Invocaciones activas",
				items: [
					{ name: "Pacto del Tomo", text: "Un libro." },
					{ name: "Descarga Agonizante", text: "Más daño.", chosen: true },
				],
			},
		},
	],
};
const template = (extra: Partial<StatblockTemplate>) => ({ ...BUILTIN_TEMPLATE, ...extra, blocks: [{ type: "section", field: "traits" }] }) as StatblockTemplate;
async function draw(extra: Partial<StatblockTemplate>, targets = false): Promise<HTMLElement> {
	const el = dom.window.document.createElement("div");
	dom.window.document.body.append(el);
	await renderStatblock({} as never, el, statblockLayout(readStatblock(note, "Damien"), { template: template(extra), catalog }), "x.md", {} as never, 1, undefined, targets);
	return el;
}

// ---------- A1: «Nombres de opción» en todas las formas ----------
t("A1: la regla, para todos los nombres de opción", /\n\.strakes-stat-option-name,\n\.strakes-stat-option-name :is\(strong, em\),/.test(css), true);
t("A1: ya no depende de la forma de las elegidas", css.includes(".strakes-stat-options:not(.is-names)"), false);
t("A1: el clic de Apariencia, el mismo selector", LOOK_SELECTORS.find(([part]) => part === "optionName")?.[1], ".strakes-stat-option-name");

void (async () => {
	{
		rendered.length = 0;
		const el = await draw({ optionsShow: "folded", optionsLook: "names", optionsList: true });
		const name = el.querySelector(".strakes-stat-options > .strakes-stat-option .strakes-stat-option-name");
		t("A1: en lista, el nombre con su clase, sin la negrita y la cursiva del Markdown", [name?.querySelector(".strakes-stat-option-card")?.textContent, !!name?.querySelector("strong, em")], ["Descarga Agonizante", false]);
		t("A1: no se dibuja con `***`", rendered.some((x) => x.includes("***Descarga Agonizante***")), false);
		t("A1: con su ficha", !!name?.querySelector(".strakes-stat-option-card"), true);
	}
	{
		const el = await draw({ optionsShow: "folded", optionsLook: "names" });
		t("A1: en una línea, igual", el.querySelector(".strakes-stat-options-line .strakes-stat-option-name .strakes-stat-option-card")?.textContent, "Descarga Agonizante");
	}

	// ---------- A3: en una vista previa, el nombre no abre la ficha con un clic ----------
	{
		const el = await draw({ optionsShow: "folded", optionsLook: "names" }, true);
		t("A3: la vista previa se marca", el.querySelector(".strakes-statblock")?.getAttribute("data-sb-preview"), "true");
		linkifyElement({} as never, el);
		const name = el.querySelector(".strakes-stat-option-card") as HTMLElement;
		t("A3: sin aspecto de botón", [name.getAttribute("tabindex"), name.getAttribute("role")], [null, null]);
		let reached = false;
		el.addEventListener("click", () => (reached = true));
		name.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
		t("A3: el clic sigue hasta la vista previa (a su campo o a su estilo)", reached, true);
	}
	{
		const el = await draw({ optionsShow: "folded", optionsLook: "names" });
		t("A3: en la nota, sin marca", el.querySelector(".strakes-statblock")?.hasAttribute("data-sb-preview"), false);
	}
})();
t("A3: en las vistas previas, sin aspecto de enlace", css.includes(".strakes-statblock:not([data-sb-preview]) .strakes-stat-option-card {"), true);

// ---------- W10 revisada: los enlaces del equipo en las vistas previas ----------
t("W10: en una vista previa, el clic sigue hasta ella; Ctrl+clic abre la nota", src("statblock/render.ts").includes("if (preview && !Keymap.isModEvent(e)) return;"), true);
t("W10: el formulario los lleva a su campo", src("statblock/NoteFormView.ts").includes('el.closest("a:not(.strakes-note-link)")'), true);
t("W10: el editor, a su bloque o a su estilo", src("statblock/TemplateEditorView.ts").includes('el.closest("a:not(.strakes-note-link)")'), true);

// ---------- A2: los botones del texto de una opción, en una barrita sobre el campo ----------
{
	const container = dom.window.document.body.createDiv();
	const kit = createFormKit<[]>({
		app: {} as never,
		container,
		changed: () => {},
		rerender: () => {},
		openSections: new Map(),
		compute: () => [],
		linkName: true,
		links: { plugin: {} as never, file: () => null, draft: () => ({}) },
	});
	const grid = container.createDiv("strakes-f-table");
	const el = kit.growText(grid, {}, "text", "", "buttons", "float", true);
	const cell = el.parentElement as HTMLElement;
	const tools = cell.querySelector(".strakes-sb-textarea-tools") as HTMLElement;
	t("A2: el campo, en su celda; los botones, detrás de él (Tab llega a ellos)", [cell.hasClass("strakes-f-cell"), cell.parentElement === grid, el.nextElementSibling === tools], [true, true, true]);
	t("A2: flotantes y escondidos", [tools.hasClass("is-float"), tools.hasClass("is-shown"), tools.querySelectorAll("button").length], [true, false, 3]);
	el.dispatchEvent(new dom.window.FocusEvent("focusin", { bubbles: true }));
	t("A2: se ven al escribir", tools.hasClass("is-shown"), true);
	t("A2: sobre el borde de arriba del campo", /\.strakes-sb-textarea-tools\.is-float \{\s*inset-block: auto 100%;/.test(css), true);
	t("A2: la cabecera de la columna, sin botones", src("statblock/form.ts").includes("textHead"), false);
}

// ---------- A4: «Conjuros sin preparar en lista», con escalón ----------
t("A4: un escalón más", src("statblock/templateOptions.ts").includes('if (lists === "folded") under(() => pc(toggle(opt("spellRestList"), "spellRestList", false)));'), true);

// ---------- J1–J5 ----------
t("J1: los colores de daño, también en la tarjeta de una opción", [css.includes(".strakes-option-card.has-damage-type .strakes-dmg.is-fire {"), css.includes(".strakes-option-card.has-damage-red .strakes-dmg {"), css.includes(".theme-dark .strakes-option-card {")], [true, true, true]);
t("J1: y los de las condiciones", css.includes("body.strakes-cond-colors-statblocks .strakes-option-card .strakes-link.has-cond-color"), true);
t(
	"J2: los textos de las casillas, en el idioma del contenido",
	["lairOnly", "rechargeSpent", "usesLeft"].map((k) => src("statblock/render.ts").includes(`TC("statblock.${k}")`) || src("statblock/render.ts").includes(`"statblock.${k}") }`)),
	[true, true, true],
);
t("J2: ningún texto de la hoja con T en las casillas", /aria-label", T\("statblock\./.test(src("statblock/render.ts")), false);
t("J3: la tarjeta de una opción, como las de las entradas", /\.strakes-stat-option\.is-card \{[^}]*padding: var\(--size-4-1\) var\(--size-4-2\);[^}]*margin-block: 0 var\(--size-4-2\);/.test(css), true);
t("J3: en la ficha flotante, sin el hueco del último párrafo", /\.strakes-option-card > \.strakes-stat-text > p:last-child \{\s*margin-bottom: 0;/.test(css), true);
t("J4: lo no activo, también su recuperación y lo atenuado en gris", css.includes(".strakes-stat-option.is-unchosen :is(.strakes-link, a, .strakes-stat-recovery, .strakes-stat-dim)"), true);
t("J5: el tirador, con las medidas de Obsidian", /\.strakes-split-handle \{[^}]*width: var\(--size-4-2\);\s*margin: 0 calc\(-1 \* var\(--size-4-1\)\);/.test(css), true);

// ---------- Textos ----------
{
	const en = JSON.parse(readFileSync("src/i18n/locales/en.json", "utf8")) as Record<string, string>;
	const es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
	const alt = JSON.parse(readFileSync("src/i18n/locales/es-alt.json", "utf8")) as Record<string, string>;
	t("M1: sin mayúsculas en los términos (inglés)", [en["templateEditor.look.countersSpellDesc"], en["initiativeView.acTip"].startsWith("Armor class.")], ["The ritual, concentration and component boxes.", true]);
	t("M2 y A6: «Unprepared» y «Unchosen»", [en["sbForm.legendUnprepared"], en["statblock.unpreparedFold_one"], en["statblock.state.unchosen"]], ["Unprepared", "Unprepared ({{count}})", "Unchosen"]);
	t("M3: «el golpe sin armas»; en español alternativo, con mayúsculas", [es["templateEditor.opt.weaponTableAttacksDesc"].endsWith("el golpe sin armas."), alt["templateEditor.opt.weaponTableAttacksDesc"].endsWith("el Golpe sin Armas.")], [true, true]);
	t("M4: la misma forma que «Notas»", [es["templateEditor.opt.spellTableCellsDesc"], en["templateEditor.opt.spellTableCellsDesc"]], ["Debajo, qué sale y en qué orden.", "Below, what shows and in what order."]);
	t("M5: «remove»", en["templateEditor.look.optionsShowDesc"], "On the sheet, choose or remove an option with its ○.");
	t("M6: sin decir la pestaña", es["templateEditor.opt.styleCheckDesc"], "Casilla o círculo, según «Forma de las casillas».");
	t("A7: el botón de columnas dice lo que hace", [es["links.oneColumn"], es["links.twoColumns"], en["links.oneColumn"]], ["Pasar a una columna", "Pasar a dos columnas", "Switch to one column"]);
	t("menú de la hoja: «Remove from chosen» (como «Quitar de las elegidas»)", [en["statblock.menuUnchoose"], es["statblock.menuUnchoose"]], ["Remove from chosen", "Quitar de las elegidas"]);
	t("K1: «un área especial»", [es["sbAttack.specialArea"], en["sbAttack.specialArea"]], ["un §área especial", "a §special area"]);
}

// ---------- Al probarlo: «Opciones elegidas», no en el bloque de lanzamiento de conjuros (no tiene opciones) ----------
t("«Opciones elegidas», solo fuera de la de lanzamiento de conjuros", /if \(section !== "spellcasting"\)\n\t+dropdown\(opt\("optionsData"\)/.test(src("statblock/templateOptions.ts")), true);
