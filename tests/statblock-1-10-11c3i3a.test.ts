// 1.10, paso 11c.3i3a: las opciones de cada bloque en tres grupos («Contenido», «Aspecto», «Más opciones»), la fila única
// «Título» (T1) con los títulos por defecto de las tablas y la etiqueta «PJ» (D6).
import { Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { T, setTranslateContent, TranslationKey } from "../src/i18n";
import { Block, normalizeTemplate, PropertyBlock, StatblockTemplate } from "../src/statblock/template";
import { OptionsContext, renderBlockOptions } from "../src/statblock/templateOptions";
import { renderEntries } from "../src/statblock/templateLook";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

// Un `Setting` mínimo: cada fila con su nombre, su contenedor, si es título, su interruptor y su campo de texto.
type Row = {
	name: string;
	el?: HTMLElement;
	heading?: boolean;
	nameEl?: HTMLElement;
	toggle?: { value: boolean; change: (v: boolean) => void };
	input?: { placeholder: string; disabled: boolean };
};
let rows: Row[] = [];
const chain = <O extends object>(o: O): O =>
	new Proxy(o, {
		get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)),
	});
Object.assign(Setting.prototype, {
	setName(this: { row: Row; containerEl?: HTMLElement }, n: string) {
		this.row = { name: n, el: this.containerEl };
		rows.push(this.row);
		return this;
	},
	setDesc() {
		return this;
	},
	setHeading(this: { row: Row }) {
		this.row.heading = true;
		return this;
	},
	addToggle(this: { row: Row }, build: (c: unknown) => void) {
		const tg = { value: false, change: (_: boolean) => {} };
		this.row.toggle = tg;
		build(chain({ toggleEl: dom.window.document.createElement("div"), setValue: (v: boolean) => ((tg.value = v), chain({ setDisabled: () => chain({ onChange: (f: (v: boolean) => void) => (tg.change = f) }) })) }));
		return this;
	},
	addDropdown(this: { row: Row }, build: (c: unknown) => void) {
		const c: Record<string, unknown> = { addOption: () => c, setValue: () => c, setDisabled: () => c, onChange: () => c };
		build(c);
		return this;
	},
	addText(this: { row: Row }, build: (c: unknown) => void) {
		const input = { placeholder: "", disabled: false };
		this.row.input = input;
		const c: Record<string, unknown> = {
			inputEl: dom.window.document.createElement("input"),
			setValue: () => c,
			setPlaceholder: (v: string) => ((input.placeholder = v), c),
			setDisabled: (v: boolean) => ((input.disabled = v), c),
			onChange: () => c,
		};
		build(c);
		return this;
	},
	addTextArea(this: { addText: (b: (c: unknown) => void) => unknown }, build: (c: unknown) => void) {
		return this.addText(build);
	},
	addExtraButton() {
		return this;
	},
	addButton() {
		return this;
	},
});
// La fila entera (paso 11c.3i3a: el título de un grupo de opciones va delante de sus filas).
Object.defineProperty(Setting.prototype, "settingEl", {
	configurable: true,
	get(this: { fakeEl?: HTMLElement }) {
		return (this.fakeEl ??= dom.window.document.createElement("div"));
	},
});
Object.defineProperty(Setting.prototype, "nameEl", {
	configurable: true,
	get(this: { row: Row }) {
		return (this.row.nameEl ??= dom.window.document.createElement("div"));
	},
});

const opt = (key: string) => T(`templateEditor.opt.${key}` as TranslationKey);
let panel: HTMLElement = dom.window.document.createElement("div");
/** Dibuja las opciones de un bloque; `commit` aplica y vuelve a dibujar, como el editor. */
function draw(b: Block, extra: Partial<OptionsContext> = {}): void {
	rows = [];
	panel = dom.window.document.createElement("div");
	renderBlockOptions(panel, b, {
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
/** Los grupos que se ven, cada uno con su título (o `""` sin él) y sus filas. */
function groups(b: Block, extra: Partial<OptionsContext> = {}): [string, string[]][] {
	draw(b, extra);
	return Array.from(panel.querySelectorAll(".strakes-tpl-opt-group")).map((g) => [
		rows.find((r) => r.heading && r.el && g.contains(r.el))?.name ?? "",
		rows.filter((r) => !r.heading && r.el && g.contains(r.el)).map((r) => r.name),
	]);
}
const rowOf = (name: string) => {
	const r = rows.find((x) => x.name === name);
	if (!r) throw new Error(`Sin la fila ${name}: ${rows.map((x) => x.name).join(", ")}`);
	return r;
};
const hasPc = (name: string) => !!rowOf(name).nameEl?.querySelector(".strakes-tpl-pc");
const prop = (field: string, extra: Record<string, unknown> = {}) => ({ type: "property", field, ...extra }) as PropertyBlock;
const [content, look, more] = [opt("group.content"), opt("group.look"), opt("group.more")];

// ---------- Los tres grupos ----------
{
	t(
		"Propiedad: qué muestra, cómo se ve y lo demás",
		groups(prop("ac")),
		[
			[content, [opt("field"), opt("detailAc"), opt("visibleEmpty")]],
			[look, [opt("label"), opt("labelText"), opt("large"), opt("inBox"), opt("sub"), "Atenuado", opt("align")]],
			[more, [opt("lineBefore"), opt("lineAfter")]],
		],
	);
	t("«Ancho completo», en «Más opciones»", groups(prop("ac"), { canSpan: true })[2], [more, [opt("lineBefore"), opt("lineAfter"), opt("fullWidth")]]);
	t("dentro de un grupo a ancho completo, la línea en «Más opciones»", [groups(prop("ac"), { canSpan: true, spanByGroup: true })[2][0], panel.querySelectorAll(".strakes-tpl-opt-group")[2]?.textContent], [more, T("templateEditor.opt.fullWidthByGroup")]);
	t("«Casilla en cada letra», en «Aspecto»", groups(prop("components"), { kind: "spell" })[1][1].slice(-1), [opt("withCircles")]);
	t("S6: lo que depende de otra, con ella (Cómo se escriben los PX)", groups(prop("challenge"))[0][1].slice(-3), [opt("xpLair"), opt("xpStyle"), opt("visibleEmpty")]);
	t(
		"Grupo: sin contenido, aspecto y «No partir»",
		groups({ type: "group", blocks: [] }),
		[
			[look, [opt("labelColumn"), opt("boxed")]],
			[more, [opt("keepTogether")]],
		],
	);
	// Con las líneas en «Más opciones» (T6, 11c.3j2), ya no tienen un solo grupo.
	const lineRows = [opt("lineBefore"), opt("lineAfter")];
	t("Rejilla: Aspecto y Más opciones", groups({ type: "grid", columns: 2, blocks: [] }), [[look, [opt("columns"), opt("stack"), opt("columnLines"), opt("widths")]], [more, lineRows]]); // «Apilar», justo debajo de «Columnas» (U7, 11c.8c)
	t("Rejilla: la explicación, arriba", panel.firstElementChild?.textContent, opt("gridHint"));
	// «Características con habilidades» (paso 11c.5); «Número grande», solo con las puntuaciones.
	t(
		"Características con habilidades: qué muestra, cómo se ve y lo demás",
		groups({ type: "abilitySkills" }),
		[
			// «Dato principal», justo debajo de «Puntuaciones» (Q4, 11c.8c).
			[content, [opt("saves"), opt("skillsShown"), opt("scores"), opt("mainData"), opt("withInitiative"), opt("withConcentration")]],
			[look, [opt("arrangement"), opt("fullNames"), opt("profMarks"), opt("boxed")]],
			[more, lineRows],
		],
	);
	// Al probarlo: «Mod y Salv. al final» solo en la tabla; la Ficha, con «Dato principal» (con puntuaciones).
	t("Tabla de características: qué sale en cada forma", [undefined, "2014", "2024", "cards"].map((style) => groups({ type: "abilities", ...(style ? { style } : {}) } as Block)[1][1]), [
		// «Salvaciones», debajo de «Forma» (Q4, 11c.8c; no en la de 2014).
		[opt("style"), opt("saves"), opt("rowLabels"), opt("fullNames")],
		[opt("style"), opt("fullNames")],
		[opt("style"), opt("saves"), opt("fullNames")],
		[opt("style"), opt("saves"), opt("mainData"), opt("fullNames")],
	]);
	t("Ficha sin puntuaciones, sin «Dato principal»", groups({ type: "abilities", style: "cards", scores: false })[1][1], [opt("style"), opt("saves"), opt("fullNames")]);
	t("Características con habilidades: sin puntuaciones, sin «Dato principal»", groups({ type: "abilitySkills", scores: false })[1][1], [opt("arrangement"), opt("fullNames"), opt("profMarks"), opt("boxed")]);
	t("Salvaciones: «Todas las salvaciones» y, con ella, en una columna y las marcas", [groups(prop("saves"))[0][1], groups(prop("saves", { all: true }))[0][1]], [
		[opt("field"), opt("allSaves"), opt("visibleEmpty")],
		[opt("field"), opt("allSaves"), opt("allSavesOneColumn"), opt("profMarks"), opt("modFirst"), opt("withConcentration")],
	]);
	t("Habilidades: con «Todas las habilidades», también las marcas", groups(prop("skills", { all: true }))[0][1], [opt("field"), opt("allSkills"), opt("allOneColumn"), opt("profMarks"), opt("modFirst"), opt("withInitiative")]);
	t("Características con habilidades: todo encendido por defecto", [opt("saves"), opt("scores"), opt("fullNames"), opt("profMarks"), opt("boxed")].map((n) => (groups({ type: "abilitySkills" }), rowOf(n).toggle?.value)), [true, true, true, true, true]);
	t("Plegable: Aspecto y Más opciones", groups({ type: "collapsible", title: "X", blocks: [] }), [[look, [opt("title"), opt("collapsed")]], [more, lineRows]]);
	t("Línea de tipo: Contenido y Más opciones", groups({ type: "subtitle", field: "typeLine" }).map((g) => g[0]), [content, more]);
	t("Título: solo las líneas, sin título de grupo", groups({ type: "title", field: "name" }), [["", lineRows]]);
	t(
		"Características",
		groups({ type: "abilities" } as Block),
		[
			[content, [opt("scores")]],
			[look, [opt("style"), opt("saves"), opt("rowLabels"), opt("fullNames")]],
			[more, lineRows],
		],
	);
	t(
		"Línea de nivel y descripción",
		[groups({ type: "levelLine" } as Block).map((g) => g[1]), groups({ type: "description" } as Block).map((g) => g[0])],
		[[[opt("levelWithRitual")], [opt("ordinal")], lineRows], [look, more]],
	);
	t(
		"Entrada",
		groups({ type: "entry", section: "actions", name: "Garra" }, { canSpan: true }),
		[
			[content, [opt("entryName")]],
			[look, [opt("card"), opt("entryFold"), opt("showKind")]],
			[more, [...lineRows, opt("fullWidth")]],
		],
	);
	t(
		"Tabla de armas: la explicación arriba y el título en «Aspecto»",
		[groups({ type: "weaponTable" }).map((g) => g[0]), panel.firstElementChild?.textContent, rows.filter((r) => r.el?.closest(".strakes-tpl-opt-group:nth-child(3)")).map((r) => r.name)],
		[[content, look, more], opt("weaponTableDesc"), [opt("title"), opt("widths"), look]],
	);
	t("Línea horizontal: solo la explicación", [groups({ type: "line" } as Block), panel.textContent], [[], opt("lineHint")]);
	// En línea, desde el 11c.7e (maqueta del 11c.7, §10), con su explicación, como la Línea horizontal.
	t("En línea: solo la explicación", [groups({ type: "inline", blocks: [] }), panel.textContent], [[], opt("inlineHint")]);
	// El Espacio, desde el 11c.8b (U4), con su explicación: ya no dice «Este bloque no tiene opciones».
	t("Espacio: solo la explicación", [groups({ type: "space" } as Block), panel.textContent], [[], opt("spaceHint")]);
	t("sin opciones, pero con «Ancho completo»: solo él", groups({ type: "inline", blocks: [] }, { canSpan: true }), [["", [opt("fullWidth")]]]);
}

// ---------- Sección: «Número de espacios» en «Aspecto», detrás de «Espacios en la tarjeta» ----------
{
	const spells = (extra: Record<string, unknown> = {}) => ({ type: "section", field: "spellcasting", ...extra }) as Block;
	t(
		"sin tarjetas",
		groups(spells()),
		[
			[content, [opt("section"), opt("spellLists"), opt("unprepared"), opt("spellList"), opt("spellOrder"), opt("spellCounts")]],
			[look, [opt("title"), opt("cards"), opt("slotCount")]],
			[more, [opt("lineBefore"), opt("lineAfter"), opt("atBottom")]],
		],
	);
	// «Conjuros sin preparar en lista» (maqueta de las opciones en la hoja, versión 3): solo con los no preparados aparte.
	t("con «Aparte», «Conjuros sin preparar en lista» detrás de «Conjuros en lista»", groups(spells({ spellLists: "folded" }))[0][1].slice(2, 5), [opt("unprepared"), opt("spellList"), opt("spellRestList")]);
	t("sin listas, ninguna de las dos", groups(spells({ spellLists: "none" }))[0][1], [opt("section"), opt("spellLists"), opt("spellOrder"), opt("spellCounts")]);
	t("con la fila de datos: detrás de los espacios", groups(spells({ cards: true, bigData: true }))[1][1].slice(-3), [opt("slotsLayout"), opt("slotCount"), opt("abilityLine")]);
	// Y detrás, «Recuperación de los espacios» (paso 11c.7e, al probarlo), que solo sale con ellos aparte.
	t("con los espacios aparte, sin el número (C10)", groups(spells({ cards: true, bigData: true, slotsLayout: "rows" }))[1][1].slice(-3), [opt("slotsLayout"), opt("slotsRecovery"), opt("abilityLine")]);
	t("con tarjetas sin la fila de datos, al final", groups(spells({ cards: true }))[1][1].slice(-2), [opt("dataRow"), opt("slotCount")]);
	t("otra sección: sin número de espacios", groups({ type: "section", field: "actions" })[1][1], [opt("title"), opt("cards"), opt("entriesFold")]);
}

// ---------- T1: la fila «Título» ----------
{
	const sec = { type: "section", field: "spellcasting" } as Block;
	draw(sec);
	t("sección: el título que tomará, en gris, y encendido", [rowOf(opt("title")).input?.placeholder, rowOf(opt("title")).toggle?.value, rowOf(opt("title")).input?.disabled], ["Lanzamiento de Conjuros", true, false]);
	rowOf(opt("title")).toggle?.change(false);
	t("apagado: se guarda y el campo se desactiva sin ocultarse", [(sec as { showTitle?: boolean }).showTitle, rowOf(opt("title")).toggle?.value, rowOf(opt("title")).input?.disabled], [false, false, true]);
	rowOf(opt("title")).toggle?.change(true);
	t("encendido otra vez: se borra (por defecto)", "showTitle" in sec, false);
	t("ya no hay fila «Mostrar el título» aparte", rows.some((r) => r.name === opt("showTitle")), false);
	draw({ type: "spellTable" });
	t("tabla de conjuros: «Conjuros» por defecto", [rowOf(opt("title")).input?.placeholder, rowOf(opt("title")).toggle?.value], ["Conjuros", true]);
	draw({ type: "weaponTable" });
	t("tabla de armas: «Armas» por defecto", rowOf(opt("title")).input?.placeholder, "Armas");
	draw({ type: "collapsible", title: "", blocks: [] });
	t("plegable: sin interruptor", rowOf(opt("title")).toggle, undefined);
	const read = (raw: Record<string, unknown>) => (normalizeTemplate({ name: "T", blocks: [raw] }) as StatblockTemplate).blocks[0];
	t("tablas: «Mostrar el título» se lee de la plantilla", [read({ type: "spellTable", showTitle: false }), read({ type: "weaponTable", showTitle: false })], [
		{ type: "spellTable", showTitle: false },
		{ type: "weaponTable", showTitle: false },
	]);
}

// ---------- D6: la etiqueta «PJ» ----------
{
	draw({ type: "subtitle", field: "typeLine" });
	t(
		"línea de tipo: especie, clases y trasfondo",
		rows.filter((r) => r.nameEl?.querySelector(".strakes-tpl-pc")).map((r) => r.name),
		[opt("typeLineSpecies"), opt("typeLineClasses"), opt("typeLineBackground")],
	);
	t("sin la línea de aviso de antes", panel.textContent?.includes("personaje jugador"), false);
	draw(prop("level"));
	t("un campo de PJ, con ella", hasPc(opt("field")), true);
	draw(prop("ac"));
	t("uno de criatura, sin ella", hasPc(opt("field")), false);
	draw(prop("attunement"));
	t("«Huecos libres», con ella", hasPc(opt("slots")), true);
	draw({ type: "section", field: "spellcasting" });
	t("lanzamiento de conjuros: no preparados y trucos y preparados", [hasPc(opt("spellLists")), hasPc(opt("unprepared")), hasPc(opt("spellCounts"))], [false, true, true]);
	draw({ type: "spellTable" });
	t("tabla de conjuros: no preparados", hasPc(opt("unprepared")), true);
	t("el texto de la etiqueta", rowOf(opt("unprepared")).nameEl?.querySelector(".strakes-tpl-pc")?.textContent, "PJ");
	rows = [];
	renderEntries(dom.window.document.createElement("div"), normalizeTemplate({ name: "T", blocks: [] }) as StatblockTemplate, { app: {} as never, readOnly: false, commit: (apply) => apply(), live: (apply) => apply(), done: () => {}, open: new Set() });
	t("Entradas: «Opciones no elegidas»", hasPc(T("templateEditor.look.optionsShow")), true);
}
