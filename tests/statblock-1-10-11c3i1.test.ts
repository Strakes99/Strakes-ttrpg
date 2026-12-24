// 1.10, paso 11c.3i1: las opciones de los bloques del editor de plantillas que se pisan o se mezclan (Resultado del
// 11c.2, sección 2.8): lo que no aplica se oculta, los controles que mezclaban decisiones se parten (con los mismos
// valores guardados) y los nombres sin «Con» ni «Sin».
import { AbstractInputSuggest, Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { Block, normalizeTemplate, BUILTIN_TEMPLATE, PropertyBlock } from "../src/statblock/template";
import { OptionsContext, renderBlockOptions } from "../src/statblock/templateOptions";
import { OptionSuggest } from "../src/statblock/formKit";
import { setLocale, t } from "./helpers";

setLocale("es");

// Un `Setting` mínimo: apunta cada fila (su nombre) y deja pulsar sus interruptores y elegir en sus desplegables.
type Row = { name: string; desc?: string; toggle?: { value: boolean; change: (v: boolean) => void }; dropdown?: { value: string; options: string[]; change: (v: string) => void } };
let rows: Row[] = [];
const chain = <T extends object>(o: T): T =>
	new Proxy(o, {
		get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)),
	});
// El stub va dentro del paquete de la prueba: se le ponen los métodos (la fila se crea con el primero, `setName`).
const fake = {
	setName(this: { row: Row }, n: string) {
		this.row = { name: "" };
		rows.push(this.row);
		this.row.name = n;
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
	addTextArea(this: { row: Row }, build: (c: unknown) => void) {
		return (this as unknown as { addText: (b: (c: unknown) => void) => unknown }).addText(build);
	},
	addExtraButton() {
		return this;
	},
	addButton() {
		return this;
	},
};
Object.assign(Setting.prototype, fake);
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

/** Las filas de las opciones de un bloque; `commit` aplica y vuelve a dibujar (como el editor). */
function optionsOf(b: Block, extra: Partial<OptionsContext> = {}): { names: () => string[]; row: (name: string) => Row } {
	const draw = () => {
		rows = [];
		const el = dom.window.document.createElement("div");
		renderBlockOptions(el, b, {
			app: {} as never,
			readOnly: false,
			commit: (apply) => {
				apply();
				draw();
			},
			live: (apply) => apply(),
			done: () => {},
			entryNames: () => [],
			kind: "statblock",
			...extra,
		});
	};
	draw();
	return {
		names: () => rows.map((r) => r.name).filter(Boolean),
		row: (name) => {
			const r = rows.find((x) => x.name === name);
			if (!r) throw new Error(`Sin la fila ${name}: ${rows.map((x) => x.name).join(", ")}`);
			return r;
		},
	};
}
const prop = (field: string, extra: Record<string, unknown> = {}) => ({ type: "property", field, ...extra }) as PropertyBlock;

// ---------- Propiedades ----------
{
	// C4: la etiqueta, oculta con Solo valor y Texto grande, y justo detrás del estilo.
	const names = optionsOf(prop("ac")).names();
	t("C4: la etiqueta, detrás de la forma", names.slice(names.indexOf("Forma"), names.indexOf("Forma") + 2), ["Forma", "Etiqueta"]);
	t("C4: sin etiqueta con Solo valor y Texto grande", [optionsOf(prop("ac", { style: "value" })).names().includes("Etiqueta"), optionsOf(prop("ac", { style: "large" })).names().includes("Etiqueta")], [false, false]);
	t("texto de detrás, con el nombre de su dato", [optionsOf(prop("ac")).names().includes("Nota"), optionsOf(prop("hp")).names().includes("Fórmula"), optionsOf(prop("initiative")).names().includes("Iniciativa pasiva")], [true, true, true]);
	// C3: el Desafío, sin texto de detrás; sin PX, ni los de la guarida ni cómo se escriben.
	const ch = optionsOf(prop("challenge")).names();
	t("C3: Desafío", ch.filter((n) => /VD|PX/.test(n)), ["Valor de desafío (VD) o nivel", "Puntos de experiencia (PX)", "PX en la guarida", "Cómo se escriben los PX"]);
	t("C3: sin los PX", optionsOf(prop("challenge", { xp: false })).names().filter((n) => /PX/.test(n)), ["Puntos de experiencia (PX)"]);
	t("C26: Desafío dice lo que es en un PJ", optionsOf(prop("challenge")).row("Campo").desc, "En un PJ, el nivel y la experiencia.");
	const b = prop("challenge", { detail: false });
	// «Campo» es un buscador desde el 11c.3i3c: se elige en su lista.
	optionsOf(b);
	(AbstractInputSuggest.last as OptionSuggest).selectSuggestion({ value: "challenge", label: "Desafío" });
	t("C3: el texto de detrás apagado pasa a sin los PX", [b.detail, b.xp], [undefined, false]);
}
{
	// C21: «Visible aunque esté vacío» y su texto.
	const b = prop("languages");
	const o = optionsOf(b);
	t("C21: apagado, sin texto", [o.row("Visible aunque esté vacío").toggle?.value, o.names().includes("Texto si está vacío")], [false, false]);
	o.row("Visible aunque esté vacío").toggle?.change(true);
	t("C21: encendido, con su texto", [b.hideEmpty, optionsOf(b).names().includes("Texto si está vacío")], [false, true]);
	b.ifMissing = "Ninguno";
	optionsOf(b).row("Visible aunque esté vacío").toggle?.change(false);
	t("C21: apagado con un texto escrito, se conserva sin contar", [b.hideEmpty, b.ifMissing], [true, "Ninguno"]);
	t("C21: con Casilla, ninguno", optionsOf(prop("ritual", { style: "check" }), { kind: "spell" }).names().some((n) => /vacío/.test(n)), false);
}
{
	// Conjuros: C8, C9 y los «Sin» del revés.
	const range = prop("range");
	const names = optionsOf(range, { kind: "spell" }).names();
	t("C8: Área, abreviada y «Personal» delante", names.filter((n) => /Área|Personal/.test(n)), ["Área", "Área abreviada", "«Personal» delante del área"]);
	t("C8: sin el área, ninguna de las dos", optionsOf(prop("range", { rangeArea: "none" }), { kind: "spell" }).names().filter((n) => /Área|Personal/.test(n)), ["Área"]);
	const self = optionsOf(range, { kind: "spell" }).row("«Personal» delante del área");
	t("«Personal» delante, encendido por defecto", self.toggle?.value, true);
	self.toggle?.change(false);
	t("«Personal» delante apagado guarda withoutSelf", range.withoutSelf, true);
	const dur = prop("duration");
	optionsOf(dur, { kind: "spell" }).row("«Concentración»").toggle?.change(false);
	t("«Concentración» apagada guarda withoutConcentration", dur.withoutConcentration, true);
	t("C9: sin el coste, no se convierte", [optionsOf(prop("materials"), { kind: "spell" }).names().includes("Convertir el coste"), optionsOf(prop("materials", { withCost: true }), { kind: "spell" }).names().includes("Convertir el coste")], [false, true]);
	t("C29: componentes, «Casilla en cada letra»", optionsOf(prop("components"), { kind: "spell" }).names().includes("Casilla en cada letra"), true);
}

// ---------- Secciones y tarjetas ----------
{
	// C17: «Campos» en tres controles, con los mismos valores.
	const s = { type: "section", field: "actions", cards: true } as Extract<Block, { type: "section" }>;
	let o = optionsOf(s);
	t("C17: sin fila de datos, sin lo demás", [o.row("Fila de datos").toggle?.value, o.names().includes("Forma de las celdas")], [false, false]);
	o.row("Fila de datos").toggle?.change(true);
	t("C17: al encenderla, Texto grande con la etiqueta debajo", s.bigData, true);
	o = optionsOf(s);
	t("C17: forma y etiqueta", [o.row("Forma de las celdas").dropdown?.value, o.row("Etiqueta").dropdown?.value], ["large", "below"]);
	o.row("Etiqueta").dropdown?.change("none");
	t("C17: sin etiqueta, «large»", s.bigData, "large");
	optionsOf(s).row("Forma de las celdas").dropdown?.change("box");
	o = optionsOf(s);
	t("C17: Cuadro, sin etiqueta que elegir", [s.bigData, o.names().includes("Etiqueta")], ["box", false]);
	o.row("Fila de datos").toggle?.change(false);
	t("C17: apagada, sin valor", s.bigData, undefined);
	optionsOf(s).row("Fila de datos").toggle?.change(true);
	t("C17: al volver a encenderla, lo de antes", s.bigData, "box");
}
{
	// C19 y C10: lanzamiento de conjuros.
	const s = { type: "section", field: "spellcasting" } as Extract<Block, { type: "section" }>;
	let o = optionsOf(s);
	t("C19: listas encendidas, con «No preparados»", [o.row("Listas de conjuros por nivel").toggle?.value, o.row("Conjuros sin preparar").dropdown?.options], [true, ["", "folded", "prepared"]]);
	o.row("Conjuros sin preparar").dropdown?.change("folded");
	optionsOf(s).row("Listas de conjuros por nivel").toggle?.change(false);
	o = optionsOf(s);
	t("C19: apagadas, «none» y sin «No preparados»", [s.spellLists, o.names().includes("Conjuros sin preparar")], ["none", false]);
	o.row("Listas de conjuros por nivel").toggle?.change(true);
	t("C19: al encenderlas, lo elegido antes", s.spellLists, "folded");
	t("C10: «Número de espacios», encendido", optionsOf(s).row("Número de espacios").toggle?.value, true);
	const apart = { type: "section", field: "spellcasting", cards: true, bigData: true, slotsLayout: "columns" } as Extract<Block, { type: "section" }>;
	t("C10: con los espacios aparte, oculto", optionsOf(apart).names().includes("Número de espacios"), false);
	// C30: «Pegada al pie», no dentro de un plegable, una fila ni una rejilla.
	t("C30: suelta, sí; en un plegable, no", [optionsOf(s).names().includes("Pegada al pie"), optionsOf(s, { parents: ["collapsible"] }).names().includes("Pegada al pie")], [true, false]);
	t("C27: dentro de un grupo a ancho completo, la línea", optionsOf(s, { canSpan: true, spanByGroup: true }).names().includes("Ancho completo"), false);
}
{
	// C18 y C22: la tabla de conjuros.
	const b = { type: "spellTable" } as Extract<Block, { type: "spellTable" }>;
	let o = optionsOf(b);
	t("C18: sin plegar, sin «Plegado al abrir la nota»", [o.row("Plegable por nivel").toggle?.value, o.names().includes("Plegado al abrir la nota")], [false, false]);
	o.row("Plegable por nivel").toggle?.change(true);
	t("C18: plegable, abierto", b.fold, "open");
	optionsOf(b).row("Plegado al abrir la nota").toggle?.change(true);
	t("C18: plegado", b.fold, "closed");
	optionsOf(b).row("Conjuros sin preparar").dropdown?.change("hidden");
	t("C22: «No preparados: Ocultos» es preparedOnly", b.preparedOnly, true);
	o = optionsOf(b);
	o.row("Plegable por nivel").toggle?.change(false);
	optionsOf(b).row("Plegable por nivel").toggle?.change(true);
	t("C18: al volver a encenderlo, plegado como antes", b.fold, "closed");
}

// ---------- Plantillas ----------
{
	const n = normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: [prop("challenge", { detail: false }), prop("languages", { ifMissing: "Ninguno" }), prop("senses", { ifMissing: "x", hideEmpty: true })] });
	t("leer: Desafío sin texto de detrás → sin PX", n.blocks[0], { type: "property", field: "challenge", xp: false });
	t("leer: un texto si está vacío, de antes, se ve", n.blocks[1], { type: "property", field: "languages", ifMissing: "Ninguno", hideEmpty: false });
	t("leer: oculto con su texto, se queda oculto", (n.blocks[2] as PropertyBlock).hideEmpty, true);
}
