// 1.12, paso 5: el reparto del editor de plantillas. Donde dos o tres filas decidían una sola cosa, un desplegable que guarda
// las mismas claves de siempre.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { ExtraButtonComponent, Setting } from "obsidian";
import { setAltSpanish, T, TranslationKey } from "../src/i18n";
import { Block, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { LookContext, renderAppearance, renderEntries, renderGeneral } from "../src/statblock/templateLook";
import { renderBlockOptions } from "../src/statblock/templateOptions";
import { setLocale, t } from "./helpers";

setLocale("es");
interface Row {
	name: string;
	desc: string;
	heading: boolean;
	el: HTMLElement;
	nameEl: HTMLElement;
	options: [string, string][];
	value?: unknown;
	change?: (v: unknown) => void;
	reset?: { disabled: boolean; click: () => void };
}
let rows: Row[] = [];
const div = () => dom.window.document.createElement("div");
type Fake = { row: Row };
const self = (row: Row) => {
	const c: Record<string, unknown> = {
		toggleEl: div(),
		sliderEl: div(),
		inputEl: dom.window.document.createElement("input"),
		addOption: (v: string, label: string) => (row.options.push([v, label]), c),
		setValue: (v: unknown) => ((row.value = v), c),
		onChange: (f: (v: unknown) => void) => ((row.change = f), c),
		getValue: () => 0,
	};
	for (const k of ["setDisabled", "setLimits", "setPlaceholder", "setTooltip"]) c[k] = () => c;
	return c;
};
const add = function (this: Fake, build: (c: unknown) => void) {
	build(self(this.row));
	return this;
};
Object.assign(Setting.prototype, {
	setName(this: Fake, name: string) {
		this.row = { name, desc: "", heading: false, el: div(), nameEl: div(), options: [] };
		rows.push(this.row);
		return this;
	},
	setDesc(this: Fake, d: string) {
		this.row.desc = d;
		return this;
	},
	setHeading(this: Fake) {
		this.row.heading = true;
		return this;
	},
	addToggle: add,
	addDropdown: add,
	addText: add,
	addTextArea: add,
	addSlider: add,
	addColorPicker: () => ({}),
	addExtraButton(this: Fake, build: (c: unknown) => void) {
		const r = (this.row.reset = { disabled: false, click: () => {} });
		const c: Record<string, unknown> = { extraSettingsEl: div(), setIcon: () => c, setTooltip: () => c, setDisabled: (v: boolean) => ((r.disabled = v), c), onClick: (f: () => void) => ((r.click = f), c) };
		build(c);
		return this;
	},
});
Object.defineProperty(Setting.prototype, "settingEl", { configurable: true, get(this: Fake) { return this.row.el; } });
for (const k of ["controlEl", "infoEl", "descEl"]) Object.defineProperty(Setting.prototype, k, { configurable: true, get: () => div() });
Object.defineProperty(Setting.prototype, "nameEl", { configurable: true, get(this: Fake) { return this.row.nameEl; } });

Object.assign(ExtraButtonComponent.prototype, Object.fromEntries(["setIcon", "setTooltip", "setDisabled", "onClick"].map((k) => [k, function (this: object) { return this; }])), { extraSettingsEl: div() });

const tpl = (extra: Record<string, unknown> = {}) => normalizeTemplate({ name: "T", blocks: [], ...extra }) as StatblockTemplate;
const ctx = (open: string[] = []): LookContext => ({ app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, open: new Set(open) });
const look = (render: typeof renderGeneral, x: StatblockTemplate, open: string[] = []) => {
	rows = [];
	const el = div();
	render(el, x, ctx(open));
	return el;
};
const draw = (b: Block, kind: "statblock" | "spell" = "statblock") => {
	rows = [];
	renderBlockOptions(div(), b, { app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, entryNames: () => [], kind });
};
const row = (name: string) => {
	const r = rows.find((x) => x.name === name && !x.heading);
	if (!r) throw new Error(`Sin la fila ${name}: ${rows.map((x) => x.name).join(", ")}`);
	return r;
};
/** Por cada valor del desplegable `name`, lo que escribe en el bloque (sin `type` ni lo de partida) y lo que vuelve a leer. */
const each = (make: () => Block, name: string) => {
	draw(make());
	return row(name).options.map(([v]) => {
		const b = make();
		const before = Object.keys(b);
		draw(b);
		row(name).change?.(v);
		const written = Object.fromEntries(Object.entries(b).filter(([k]) => !before.includes(k)));
		draw(b);
		return [v, written, row(name).value === v];
	});
};

// ---------- Un desplegable donde había dos interruptores ----------
{
	const lines = each(() => ({ type: "text", text: "x" }), "Líneas");
	t("«Líneas»: las dos claves de siempre", lines, [
		["", {}, true],
		["before", { lineBefore: true }, true],
		["after", { lineAfter: true }, true],
		["both", { lineBefore: true, lineAfter: true }, true],
	]);
	const fold = [["", {}, true], ["open", { fold: "open" }, true], ["closed", { fold: "closed" }, true]];
	t("«Plegable» en la tabla de conjuros", each(() => ({ type: "spellTable" }), "Plegable"), fold);
	t("«Plegable» en una sección", each(() => ({ type: "section", field: "traits" }), "Plegable"), fold);
	t("«Plegable» en una entrada", each(() => ({ type: "entry", section: "traits", name: "X" }), "Plegable"), fold);
	t("el bloque «Plegable», sin el «No»", [each(() => ({ type: "collapsible", title: "X", blocks: [] }), "Plegable"), row("Plegable").options.map(([, l]) => l)], [[["", {}, true], ["closed", { collapsed: true }, true]], ["Abierto", "Plegado"]]);
	t("«Percepción pasiva»", each(() => ({ type: "property", field: "senses" }), "Percepción pasiva"), [["", {}, true], ["others", { passiveEmpty: true }, true], ["no", { passive: false }, true]]);
	t("«Nivel», al separar las clases", each(() => ({ type: "property", field: "classes", split: true }) as Block, T("statblock.pcLevel")), [["", {}, true], ["several", { splitLevelHide: true }, true], ["no", { splitLevel: false }, true]]);
	t("«Columnas» de todas las habilidades", each(() => ({ type: "property", field: "skills", all: true }) as Block, "Columnas"), [["1", { allColumns: 1 }, true], ["2", {}, true]]);
	const b = { type: "text", text: "x", lineBefore: true, lineAfter: true } as Block;
	draw(b);
	row("Líneas").reset?.click();
	t("la flecha borra las dos claves", b, { type: "text", text: "x" });
}

// ---------- La forma de las opciones ----------
{
	const KEYS = ["optionsLook", "optionsList", "optionsCards", "optionsUnchosen", "optionsUnchosenList", "optionsUnchosenCards"] as const;
	const of = (x: StatblockTemplate) => Object.fromEntries(KEYS.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));
	const all = (name: string, start: Record<string, unknown>) => {
		look(renderEntries, tpl(start));
		return row(name).options.map(([v, label]) => {
			const x = tpl(start);
			look(renderEntries, x);
			row(name).change?.(v);
			const now = of(x);
			look(renderEntries, x);
			return [label, now, row(name).value === v];
		});
	};
	t("las elegidas: seis formas", all("Forma de las opciones", {}), [
		["Desplegadas", {}, true],
		["Desplegadas en tarjetas", { optionsCards: true }, true],
		["Plegadas", { optionsLook: "folded" }, true],
		["Plegadas en tarjetas", { optionsLook: "folded", optionsCards: true }, true],
		["Solo los nombres, seguidos", { optionsLook: "names" }, true],
		["Solo los nombres, en lista", { optionsLook: "names", optionsList: true }, true],
	]);
	t("las sin elegir, aparte", all("Forma de las opciones sin elegir", { optionsShow: "folded" }), [
		["Como las elegidas", {}, true],
		["Plegadas", { optionsUnchosen: "folded" }, true],
		["Plegadas en tarjetas", { optionsUnchosen: "folded", optionsUnchosenCards: true }, true],
		["Solo los nombres, seguidos", { optionsUnchosen: "names" }, true],
		["Solo los nombres, en lista", { optionsUnchosen: "names", optionsUnchosenList: true }, true],
	]);
	t("con las demás, los nombres sin «en lista»", all("Forma de las opciones sin elegir", { optionsShow: "all" }).map(([l]) => l), ["Como las elegidas", "Plegadas", "Plegadas en tarjetas", "Solo los nombres"]);
	const old = { optionsShow: "folded", optionsLook: "names", optionsList: true, optionsCards: true, optionsUnchosen: "names", optionsUnchosenList: true };
	const x = tpl(old);
	look(renderEntries, x);
	t("una plantilla con las casillas de antes: se lee bien y no cambia al abrirla", [row("Forma de las opciones").value, row("Forma de las opciones sin elegir").value, x], ["names+", "names+", tpl(old)]);
	const stale = tpl({ optionsShow: "all", optionsUnchosen: "names", optionsUnchosenList: true });
	look(renderEntries, stale);
	t("una casilla que no cuenta no deja el desplegable en blanco", row("Forma de las opciones sin elegir").value, "names");
}

// ---------- Interruptores con el nombre de lo que muestran ----------
{
	const x = tpl();
	look(renderGeneral, x);
	t("«Alcance de 5 pies», encendido por defecto, en Textos", [row("Alcance de 5 pies").value, rows.map((r) => r.name).slice(-4)], [true, ["Textos", "Etiquetas largas", "Frases de ataques y salvaciones", "Alcance de 5 pies"]]);
	row("Alcance de 5 pies").change?.(false);
	t("apagado, la clave de siempre", x.hideMeleeReach, true);
	row("Alcance de 5 pies").change?.(true);
	t("encendido, sin ella", "hideMeleeReach" in x, false);
	look(renderEntries, x);
	t("«Datos destacados», encendido por defecto", row("Datos destacados").value, true);
	row("Datos destacados").change?.(false);
	t("apagado, `hidden`", x.highlights, "hidden");
}

// ---------- Apariencia, por secciones ----------
{
	const parts = (x: StatblockTemplate) => {
		const el = look(renderAppearance, x);
		return [rows.filter((r) => r.heading).map((r) => r.name), Array.from(el.querySelectorAll("[data-look-group]")).map((g) => g.getAttribute("data-look-group"))];
	};
	const heads = ["Cabecera y secciones", "Propiedades", "Entradas y textos", "Marco y fondos"];
	t("statblocks: cuatro títulos y todos los grupos", parts(tpl()), [heads, ["title", "subtitle", "heading", "label", "boxLabel", "value", "large", "text", "entryName", "optionName", "counter", "highlight", "recovery", "damage", "frame", "lines", "boxes"]]);
	t("conjuros: los mismos títulos, con los suyos", parts(tpl({ kind: "spell" })), [heads, ["title", "subtitle", "label", "boxLabel", "value", "large", "text", "entryName", "highlight", "damage", "frame", "lines", "boxes"]]);
	look(renderAppearance, tpl(), ["boxes"]);
	t("«Cuadros y casillas»", rows.filter((r) => !r.heading).map((r) => r.name), ["Fondo de los cuadros", "Forma de las casillas"]);
}

// ---------- «Nivel en ordinal», solo con el contenido en inglés ----------
{
	const has = () => (draw({ type: "levelLine" }, "spell"), rows.some((r) => r.name === T("templateEditor.opt.ordinal")));
	const es = has();
	setLocale("en");
	const en = has();
	setLocale("es");
	t("en español, no; en inglés, sí", [es, en], [false, true]);
}

// ---------- Textos ----------
{
	const read = (l: string) => JSON.parse(readFileSync(`src/i18n/locales/${l}.json`, "utf8")) as Record<string, string>;
	const [es, en, alt] = [read("es"), read("en"), read("es-alt")];
	const block = (k: string) => [es, en].map((m) => m[`templateEditor.block.${k}`] === m[`templateEditor.look.part.${k}`]);
	t("los bloques se llaman como su estilo", [block("title"), block("subtitle"), es["templateEditor.block.inline"]], [[true, true], [true, true], "Fila"]);
	setAltSpanish(true);
	t("español alternativo", ["slotsLayout", "spellList", "spellRestList"].map((k) => T(`templateEditor.opt.${k}` as TranslationKey)), ["Espacios de hechizo", "Un hechizo por línea", "Sin preparar, uno por línea"]);
	setAltSpanish(false);
	const src = ["templateLook", "templateOptions"].map((f) => readFileSync(`src/statblock/${f}.ts`, "utf8")).join("\n");
	const used = [...src.matchAll(/\bopt\("([\w.]+)"/g)].map((m) => `templateEditor.opt.${m[1]}`).concat([...src.matchAll(/\bL\("([\w.]+)"/g)].map((m) => `templateEditor.look.${m[1]}`));
	t("todo texto pedido existe en los dos idiomas", used.filter((k) => !es[k] || !en[k]), []);
	t("el alternativo no tiene textos de más", Object.keys(alt).filter((k) => k.startsWith("templateEditor.") && !es[k]), []);
}
