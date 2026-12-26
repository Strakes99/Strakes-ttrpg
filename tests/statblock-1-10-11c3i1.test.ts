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
	// C4 (en controles separados desde el paso 12a): dónde va la etiqueta y, debajo, su texto, oculto sin etiqueta.
	const names = optionsOf(prop("ac")).names();
	t("C4: dónde va la etiqueta, su texto, «Texto grande», «En cuadro», «Texto secundario» y «Alineación»; sin «Forma»", [names.slice(names.indexOf("Etiqueta"), names.indexOf("Etiqueta") + 7), names.includes("Forma")], [["Etiqueta", "Texto de la etiqueta", "Texto grande", "En cuadro", "Texto secundario", "Atenuado", "Alineación"], false]);
	// Paso 12b: la etiqueta, también detrás; con la tabla de todas, solo su título (encima o debajo) y su alineación (S6).
	t("12b: dónde va la etiqueta", optionsOf(prop("pb")).row("Etiqueta").dropdown?.options, ["before", "after", "above", "below", "none"]);
	{
		const b = prop("saves", { all: true, inBox: true });
		const has = () => ["Etiqueta", "Texto de la etiqueta", "Alineación", "Texto grande", "En cuadro", "Visible aunque esté vacío"].map((n) => optionsOf(b).names().includes(n));
		t("12b: la tabla, sin etiqueta por defecto y sin lo que no hace nada", [optionsOf(b).row("Etiqueta").dropdown?.value, optionsOf(b).row("Etiqueta").dropdown?.options, has()], ["", ["", "above", "below"], [true, false, false, false, false, false]]);
		optionsOf(b).row("Etiqueta").dropdown?.change("below");
		t("12b: con etiqueta, su texto y su alineación", [b.labelAt, has()], ["below", [true, true, true, false, false, false]]);
		optionsOf(b).row("Etiqueta").dropdown?.change("");
		optionsOf(b).row("Todas las salvaciones").toggle?.change(false);
		t("12b: al apagarla vuelve lo de siempre, con lo que tenía", [b.labelAt, optionsOf(b).row("En cuadro").toggle?.value, has().slice(3)], [undefined, true, [true, true, true]]);
	}
	t("C4: «Sin etiqueta», sin su texto", optionsOf(prop("ac", { labelAt: "none" })).names().includes("Texto de la etiqueta"), false);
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
	t("C29: componentes, «Casilla en cada letra»", optionsOf(prop("components"), { kind: "spell" }).names().includes("Casilla en cada letra"), true);
}

// ---------- Secciones y tarjetas ----------
{
	// C17: la fila de datos y la forma de sus celdas, en controles separados (como en las propiedades, paso 12a).
	const s = { type: "section", field: "actions", cards: true } as Extract<Block, { type: "section" }>;
	let o = optionsOf(s);
	const shape = () => [o.row("Etiqueta").dropdown?.value, o.row("Texto grande").toggle?.value, o.row("En cuadro").toggle?.value];
	t("C17: sin fila de datos, sin lo demás", [o.row("Fila de datos").toggle?.value, o.names().includes("Etiqueta")], [false, false]);
	o.row("Fila de datos").toggle?.change(true);
	t("C17: al encenderla, Texto grande con la etiqueta debajo", s.bigData, true);
	o = optionsOf(s);
	t("C17: la forma por defecto", shape(), ["below", true, false]);
	o.row("Etiqueta").dropdown?.change("none");
	t("C17: sin etiqueta", s.bigData, { labelAt: "none", large: true });
	optionsOf(s).row("Etiqueta").dropdown?.change("below");
	t("C17: otra vez debajo, la de por defecto", s.bigData, true);
	optionsOf(s).row("Texto grande").toggle?.change(false);
	optionsOf(s).row("En cuadro").toggle?.change(true);
	o = optionsOf(s);
	t("C17: en cuadro con la etiqueta debajo", [s.bigData, shape()], [{ labelAt: "below", inBox: true }, ["below", false, true]]);
	o.row("Fila de datos").toggle?.change(false);
	t("C17: apagada, sin valor", s.bigData, undefined);
	optionsOf(s).row("Fila de datos").toggle?.change(true);
	t("C17: al volver a encenderla, lo de antes", s.bigData, { labelAt: "below", inBox: true });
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
	// C30: «Pegar al pie», no dentro de un plegable, una fila ni una rejilla.
	t("C30: suelta, sí; en un plegable, no", [optionsOf(s).names().includes("Pegar al pie"), optionsOf(s, { parents: ["collapsible"] }).names().includes("Pegar al pie")], [true, false]);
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
	optionsOf(b).row("Conjuros sin preparar").dropdown?.change("folded");
	t("12a: «Aparte»", b.preparedOnly, "folded");
	optionsOf(b).row("Conjuros sin preparar").dropdown?.change("hidden");
	t("C22: «No preparados: Ocultos» es preparedOnly", b.preparedOnly, true);
	o = optionsOf(b);
	o.row("Plegable por nivel").toggle?.change(false);
	optionsOf(b).row("Plegable por nivel").toggle?.change(true);
	t("C18: al volver a encenderlo, plegado como antes", b.fold, "closed");
}

{
	// Paso 12a: «Entradas plegables», como «Plegable por nivel», y la forma de una propiedad en controles separados.
	const s = { type: "section", field: "traits" } as Extract<Block, { type: "section" }>;
	optionsOf(s).row("Entradas plegables").toggle?.change(true);
	t("12a: entradas plegables, desplegadas", s.fold, "open");
	optionsOf(s).row("Plegadas al abrir la nota").toggle?.change(true);
	t("12a: plegadas al abrir la nota", s.fold, "closed");
	optionsOf(s).row("Entradas plegables").toggle?.change(false);
	t("12a: apagado, sin la opción de debajo", ["fold" in s, optionsOf(s).names().includes("Plegadas al abrir la nota")], [false, false]);
	t("12a: no en la de lanzamiento de conjuros", optionsOf({ type: "section", field: "spellcasting" }).names().includes("Entradas plegables"), false);

	const b = prop("ac") as PropertyBlock;
	t("12a: alineación, a la izquierda por defecto", [optionsOf(b).row("Alineación").dropdown?.value, optionsOf(b).row("Alineación").dropdown?.options.length], ["", 3]);
	optionsOf(b).row("Etiqueta").dropdown?.change("below");
	optionsOf(b).row("Texto grande").toggle?.change(true);
	optionsOf(b).row("En cuadro").toggle?.change(true);
	optionsOf(b).row("Alineación").dropdown?.change("center");
	t("12a: cada control guarda lo suyo", b, { type: "property", field: "ac", labelAt: "below", large: true, inBox: true, align: "center" });
	optionsOf(b).row("Etiqueta").dropdown?.change("before");
	optionsOf(b).row("Texto grande").toggle?.change(false);
	optionsOf(b).row("En cuadro").toggle?.change(false);
	optionsOf(b).row("Alineación").dropdown?.change("");
	t("12a: por defecto, sin escribir nada", b, { type: "property", field: "ac" });
	// «Texto secundario», solo si la propiedad lo tiene y lo enseña.
	const hasSub = (field: string, extra = {}) => optionsOf(prop(field, extra)).names().includes("Texto secundario");
	t("12a: «Texto secundario», donde lo hay", [hasSub("ac"), hasSub("ac", { detail: false }), hasSub("challenge"), hasSub("challenge", { xp: false }), hasSub("components"), hasSub("components", { withCircles: true }), hasSub("speed"), hasSub("initiative", { style: "row" })], [true, false, true, false, false, true, false, false]);
	optionsOf(b).row("Texto secundario").dropdown?.change("below");
	optionsOf(b).row("Atenuado").toggle?.change(true);
	t("12a: texto secundario debajo y atenuado", [b.subAt, b.subDim], ["below", true]);
	// «Forma», solo donde hay un dibujo propio; con él, sin los demás controles.
	const row = prop("initiative", { style: "row" });
	t("12a: Iniciativa en fila: «Forma» y el texto de la etiqueta, sin dónde va", ["Forma", "Texto de la etiqueta", "Etiqueta", "Texto grande", "En cuadro"].map((n) => optionsOf(row).names().includes(n)), [true, true, false, false, false]);
	const saves = prop("deathSaves");
	optionsOf(saves).row("Mostrar como").dropdown?.change("counter");
	optionsOf(saves).row("Distribución").dropdown?.change("true");
	t("12a: salvaciones contra la muerte: contador y en columnas", [saves.usesDisplay, saves.saveColumns], ["counter", true]);
	t("12a: dados de golpe: «Mostrar como», sin «Distribución»; la CA, ninguna", [prop("hitDice"), prop("ac")].map((p) => ["Mostrar como", "Distribución"].map((n) => optionsOf(p).names().includes(n))), [[true, false], [false, false]]);
	const hp = prop("hp");
	t("12a: PG: «Actuales y temporales», sin «Distribución» hasta encenderlo", [optionsOf(hp).names().includes("Distribución"), prop("ac")].map((x) => (typeof x === "boolean" ? x : optionsOf(x).names().includes("Actuales y temporales"))), [false, false]);
	optionsOf(hp).row("Actuales y temporales").toggle?.change(true);
	optionsOf(hp).row("Distribución").dropdown?.change("short");
	t("12b: PG abreviados", hp, { type: "property", field: "hp", currentHp: true, hpShort: true });
	optionsOf(hp).row("Distribución").dropdown?.change("columns");
	t("12a: PG en columnas", hp, { type: "property", field: "hp", currentHp: true, hpColumns: true });
	const g = { type: "group", blocks: [] } as Extract<Block, { type: "group" }>;
	const vertical = (parents: Block["type"][]) => optionsOf(g, { parents }).names().includes("Contenido en vertical");
	t("12a: «Contenido en vertical», solo directamente en una rejilla", [vertical([]), vertical(["grid"]), vertical(["group", "grid"]), vertical(["grid", "group"])], [false, true, true, false]);
	optionsOf(g, { parents: ["grid"] }).row("Contenido en vertical").dropdown?.change("spread");
	t("12a: repartido", g.vertical, "spread");
}

// ---------- Plantillas ----------
{
	const n = normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: [prop("challenge", { detail: false }), prop("languages", { ifMissing: "Ninguno" }), prop("senses", { ifMissing: "x", hideEmpty: true })] });
	t("leer: Desafío sin texto de detrás → sin PX", n.blocks[0], { type: "property", field: "challenge", xp: false });
	t("leer: un texto si está vacío, de antes, se ve", n.blocks[1], { type: "property", field: "languages", ifMissing: "Ninguno", hideEmpty: false });
	t("leer: oculto con su texto, se queda oculto", (n.blocks[2] as PropertyBlock).hideEmpty, true);
}

// ---------- Tabla de armas: columnas (paso 12b) ----------
{
	const b = { type: "weaponTable" } as Extract<Block, { type: "weaponTable" }>;
	const columns = ["Ataque", "Daño", "Notas", "Maestría"];
	t("12b: tabla de armas: un interruptor por columna, encendidos", columns.map((n) => optionsOf(b).row(n).toggle?.value), [true, true, true, true]);
	const before = optionsOf(b).names().length;
	optionsOf(b).row("Notas").toggle?.change(false);
	optionsOf(b).row("Ataque").toggle?.change(false);
	t("12b: apagadas, en su orden; sin «Notas», sin su lista", [b.hide, optionsOf(b).names().length < before], [["bonus", "notes"], true]);
	t("12b: se leen de la plantilla; el nombre no se quita", normalizeTemplate({ name: "T", blocks: [{ type: "weaponTable", hide: ["mastery", "name", "bonus"] }] })?.blocks, [{ type: "weaponTable", hide: ["bonus", "mastery"] }]);
	optionsOf(b).row("Notas").toggle?.change(true);
	optionsOf(b).row("Ataque").toggle?.change(true);
	t("12b: encendidas, sin guardar nada", b, { type: "weaponTable" });
}

// ---------- «Orden» (1.11, paso 2b) ----------
{
	const b = { type: "weaponTable", cantrips: true } as Block;
	const o = optionsOf(b);
	const mix = "Mezclar los trucos con los ataques";
	const before = o.names().includes(mix);
	o.row("Orden").dropdown?.change("alpha");
	const after = o.names().includes(mix);
	o.row("Trucos con tirada de ataque").toggle?.change(false);
	t("Orden: «Mezclar», solo con «Alfabético» y con trucos y ataques", [before, after, o.names().includes(mix)], [false, true, false]);
	t("Orden: también en la tabla de conjuros y en la sección, con las listas apagadas", [optionsOf({ type: "spellTable" } as Block).names().includes("Orden"), optionsOf({ type: "section", field: "spellcasting", spellLists: "none" } as Block).names().includes("Orden de los conjuros"), optionsOf({ type: "section", field: "actions" } as Block).names().includes("Orden de los conjuros")], [true, true, false]);
}
