// 1.10, paso 11c.3i3b: la flecha de restablecer (T17) detrás de los desplegables, colores, campos de texto y deslizadores
// del editor de plantillas (no en los interruptores ni en lo obligatorio), y «Restablecer todo» en todos los grupos de
// Apariencia, también «Marco y líneas».
import { ExtraButtonComponent, Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { T, setTranslateContent, TranslationKey } from "../src/i18n";
import { Block, normalizeTemplate, PropertyBlock, StatblockTemplate } from "../src/statblock/template";
import { OptionsContext, renderBlockOptions } from "../src/statblock/templateOptions";
import { LookContext, renderAppearance, renderEntries, renderGeneral } from "../src/statblock/templateLook";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

// Un `Setting` mínimo: cada fila con su nombre y, si la tiene, su flecha (desactivada o no, y su clic).
type Arrow = { disabled: boolean; click: () => void; icon?: string; el?: HTMLElement };
type Row = { name: string; arrow?: Arrow; toggle?: boolean };
let rows: Row[] = [];
const chain = <O extends object>(o: O): O =>
	new Proxy(o, {
		get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)),
	});
Object.assign(Setting.prototype, {
	setName(this: { row: Row }, n: string) {
		this.row = { name: n };
		rows.push(this.row);
		return this;
	},
	setDesc() {
		return this;
	},
	setHeading() {
		return this;
	},
	addToggle(this: { row: Row }, build: (c: unknown) => void) {
		this.row.toggle = true;
		build(chain({ toggleEl: dom.window.document.createElement("div") }));
		return this;
	},
	addDropdown(this: { row: Row }, build: (c: unknown) => void) {
		build(chain({}));
		return this;
	},
	addText(this: { row: Row }, build: (c: unknown) => void) {
		build(chain({ inputEl: dom.window.document.createElement("input") }));
		return this;
	},
	addTextArea(this: { row: Row }, build: (c: unknown) => void) {
		build(chain({ inputEl: dom.window.document.createElement("textarea") }));
		return this;
	},
	addSlider(this: { row: Row }, build: (c: unknown) => void) {
		build(chain({ sliderEl: dom.window.document.createElement("input"), getValue: () => 0 }));
		return this;
	},
	addColorPicker(this: { row: Row }, build: (c: unknown) => void) {
		build(chain({}));
		return this;
	},
	addExtraButton(this: { row: Row }, build: (c: unknown) => void) {
		const arrow: Arrow = { disabled: false, click: () => {}, el: dom.window.document.createElement("div") };
		if (!this.row.arrow) this.row.arrow = arrow;
		const b: Record<string, unknown> = {
			extraSettingsEl: arrow.el,
			setIcon: (i: string) => ((arrow.icon = i), b),
			setTooltip: () => b,
			setDisabled: (v: boolean) => ((arrow.disabled = v), b),
			onClick: (f: () => void) => ((arrow.click = f), b),
		};
		build(b);
		return this;
	},
	addButton() {
		return this;
	},
});
for (const k of ["nameEl", "settingEl"])
	Object.defineProperty(Setting.prototype, k, {
		configurable: true,
		get(this: Record<string, HTMLElement>) {
			return (this[`fake-${k}`] ??= dom.window.document.createElement("div"));
		},
	});
// Los ⟲ de los grupos de Apariencia: se apunta cada uno, con su estado.
const groupResets: { disabled: boolean }[] = [];
Object.assign(ExtraButtonComponent.prototype, {
	extraSettingsEl: dom.window.document.createElement("div"),
	setIcon(this: { state: { disabled: boolean } }) {
		this.state = { disabled: false };
		groupResets.push(this.state);
		return this;
	},
	setTooltip() {
		return this;
	},
	setDisabled(this: { state: { disabled: boolean } }, v: boolean) {
		this.state.disabled = v;
		return this;
	},
	onClick() {
		return this;
	},
});
Object.assign(dom.window.HTMLElement.prototype, {
	setCssStyles() {},
	get win() {
		return dom.window;
	},
});

const opt = (key: string) => T(`templateEditor.opt.${key}` as TranslationKey);
const look = (key: string) => T(`templateEditor.look.${key}` as TranslationKey);
const rowOf = (name: string) => {
	const r = rows.find((x) => x.name === name);
	if (!r) throw new Error(`Sin la fila ${name}: ${rows.map((x) => x.name).join(", ")}`);
	return r;
};
/** Las opciones de un bloque; `commit` aplica y vuelve a dibujar, como el editor. */
function draw(b: Block, extra: Partial<OptionsContext> = {}): void {
	rows = [];
	renderBlockOptions(dom.window.document.createElement("div"), b, {
		app: {} as never,
		readOnly: false,
		commit: (apply) => {
			apply();
			draw(b, extra);
		},
		live: (apply) => apply(),
		done: () => {},
		entryNames: () => [],
		kind: "statblock",
		...extra,
	});
}
/** La flecha de una fila: `null` si no tiene; si no, si está desactivada. */
const arrow = (name: string) => (rowOf(name).arrow ? rowOf(name).arrow?.disabled : null);
const click = (name: string) => rowOf(name).arrow?.click();
const prop = (field: string, extra: Record<string, unknown> = {}) => ({ type: "property", field, ...extra }) as PropertyBlock;

// ---------- Opciones de los bloques ----------
{
	const ac = prop("ac");
	draw(ac);
	t(
		"propiedad: desplegables y textos con flecha, desactivada por defecto; interruptores y «Campo» sin ella",
		[arrow(opt("label")), arrow(opt("labelText")), arrow(opt("align")), arrow(opt("visibleEmpty")), arrow(opt("field")), rowOf(opt("label")).arrow?.icon],
		[true, true, true, null, null, "rotate-ccw"],
	);
	// Desactivada se distingue (al probarlo no se veía): con `strakes-extra`, la regla de styles.css.
	t("la flecha, con la clase que la atenúa desactivada", rowOf(opt("label")).arrow?.el?.classList.contains("strakes-extra"), true);
	Object.assign(ac, { labelAt: "above", inBox: true, label: "Def." });
	draw(ac);
	t("cambiados: activas", [arrow(opt("label")), arrow(opt("labelText"))], [false, false]);
	click(opt("label"));
	click(opt("labelText"));
	t("al pulsarlas, vuelven al valor por defecto (se borra); «En cuadro» se queda", ["labelAt" in ac, "label" in ac, ac.inBox], [false, false, true]);

	const sec = { type: "section", field: "actions", label: "Ataques" } as Block;
	draw(sec);
	t("«Título»: la flecha, del campo", arrow(opt("title")), false);
	(sec as { showTitle?: boolean }).showTitle = false;
	draw(sec);
	t("«Título» sin mostrar: la flecha también desactivada", arrow(opt("title")), true);
	(sec as { showTitle?: boolean }).showTitle = undefined;
	draw(sec);
	click(opt("title"));
	t("«Título»: al pulsarla, se borra", "label" in sec, false);

	draw({ type: "collapsible", title: "X", blocks: [] });
	t("el título del Plegable es obligatorio: sin flecha", arrow(opt("title")), null);
	draw({ type: "text", text: "Hola" });
	t("el texto de un bloque «Texto», tampoco", arrow(opt("text")), null);

	const cards = { type: "section", field: "spellcasting", cards: true, bigData: { labelAt: "above", inBox: true } } as Block & { bigData?: unknown };
	draw(cards);
	t("tarjeta: «Etiqueta» cambiada, con flecha activa", arrow(opt("label")), false);
	click(opt("label"));
	t("tarjeta: al pulsarla, la etiqueta debajo; «En cuadro» se queda", cards.bigData, { labelAt: "below", inBox: true });
	draw(cards);
	t("tarjeta: «Etiqueta» debajo, desactivada", arrow(opt("label")), true);

	const table = { type: "spellTable", preparedOnly: true } as Block & { preparedOnly?: boolean };
	draw(table);
	t("tabla de conjuros: «No preparados» cambiado", arrow(opt("unprepared")), false);
	click(opt("unprepared"));
	t("tabla de conjuros: al pulsarla, con los demás", table.preparedOnly, undefined);

	const grid = { type: "grid", columns: 2, widths: [3, 1], blocks: [] } as Block & { widths?: unknown };
	draw(grid);
	t("rejilla: «Anchos de columna» escritos", arrow(opt("widths")), false);
	click(opt("widths"));
	t("rejilla: al pulsarla, los de siempre", grid.widths, undefined);

	const desc = { type: "description", indent: true, indentSize: 2 } as Block & { indentSize?: number };
	draw(desc);
	click(opt("indentSize"));
	t("descripción: la sangría vuelve a 1", desc.indentSize, undefined);
}

// ---------- General, Entradas y Apariencia ----------
{
	const tpl = (extra: Record<string, unknown> = {}) => normalizeTemplate({ name: "T", blocks: [], ...extra }) as StatblockTemplate;
	const ctx = (open: string[] = []): LookContext => ({ app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, open: new Set(open) });
	const general = tpl({ columns: 2, feet: "ft" });
	rows = [];
	renderGeneral(dom.window.document.createElement("div"), general, ctx());
	t("General: columnas, pies y frases, con flecha", [arrow(look("columns")), arrow(look("unitStyle")), arrow(look("attackPhrases")), arrow(look("distanceUnit"))], [false, false, true, true]);
	click(look("columns"));
	click(look("unitStyle"));
	t("General: al pulsarlas, una columna y «pies»", [general.columns, general.feet], [1, undefined]);
	t("General: los deslizadores, con la misma flecha", arrow(look("columnWidth")), true);

	const entries = tpl({ recovery: "below" });
	rows = [];
	renderEntries(dom.window.document.createElement("div"), entries, ctx());
	// «Usos» es también el título de su sección: la fila, la última con ese nombre.
	t("Entradas: desplegables con flecha", [arrow(look("recovery")), rows.filter((r) => r.name === look("usesDisplay")).pop()?.arrow?.disabled, arrow(look("counters"))], [false, true, true]);
	click(look("recovery"));
	t("Entradas: al pulsarla, se borra", entries.recovery, undefined);

	const app = tpl({ appearance: { title: { weight: 700 } } });
	rows = [];
	groupResets.length = 0;
	renderAppearance(dom.window.document.createElement("div"), app, ctx(["title", "frame"]));
	t("Apariencia: grosor cambiado, con flecha", arrow(look("weight")), false);
	t("Apariencia: los colores, con flecha", arrow(look("background")), true);
	t("Apariencia: «Restablecer todo» en todos los grupos, también «Marco y líneas»", groupResets.length >= 3, true);
	t("«Marco y líneas» sin cambios: desactivado", groupResets[groupResets.length - 1].disabled, true);
	groupResets.length = 0;
	renderAppearance(dom.window.document.createElement("div"), tpl({ appearance: { border: { width: 2 } } }), ctx());
	t("«Marco y líneas» con el borde cambiado: activo", groupResets[groupResets.length - 1].disabled, false);
}
