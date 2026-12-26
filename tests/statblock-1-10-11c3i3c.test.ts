// 1.10, paso 11c.3i3c: «Campo» de las propiedades con buscador. Los campos por grupos (las secciones de los formularios),
// con `check` si ya están en la plantilla, «PJ» si son de PJ y su valor de la vista previa en gris; buscar el nombre de un
// grupo trae todos los suyos.
import { AbstractInputSuggest, Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { T, setTranslateContent } from "../src/i18n";
import { FIELD_GROUPS, fieldsOfKind } from "../src/statblock/templateEdit";
import { fieldOptions, OptionsContext, renderBlockOptions } from "../src/statblock/templateOptions";
import { OptionSuggest, SuggestOption } from "../src/statblock/formKit";
import { AnyFieldId, PropertyBlock } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

// Un `Setting` mínimo: solo hace falta el campo de texto de «Campo».
let inputs: HTMLInputElement[] = [];
const chain = <O extends object>(o: O): O =>
	new Proxy(o, {
		get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)),
	});
Object.assign(Setting.prototype, {
	setName() {
		return this;
	},
	setDesc() {
		return this;
	},
	setHeading() {
		return this;
	},
	addText(build: (c: unknown) => void) {
		const input = dom.window.document.createElement("input");
		inputs.push(input);
		build(chain({ inputEl: input }));
		return this;
	},
	addTextArea(build: (c: unknown) => void) {
		build(chain({ inputEl: dom.window.document.createElement("textarea") }));
		return this;
	},
	addToggle(build: (c: unknown) => void) {
		build(chain({}));
		return this;
	},
	addDropdown(build: (c: unknown) => void) {
		build(chain({}));
		return this;
	},
	addExtraButton(build: (c: unknown) => void) {
		build(chain({ extraSettingsEl: dom.window.document.createElement("div") }));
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

const values: Partial<Record<AnyFieldId, string>> = { ac: "15 (armadura de cuero)", hp: "", senses: "Visión en la oscuridad 60 pies; Percepción pasiva 9 ".repeat(2) };
const ctx = (extra: Partial<OptionsContext> = {}) => ({ kind: "statblock" as const, used: new Set<AnyFieldId>(["ac", "name"]), fieldValue: (f: AnyFieldId) => values[f] ?? "", previewName: () => "Goblin", ...extra });
const byValue = (list: SuggestOption[], v: string) => list.find((o) => o.value === v);

// ---------- Los grupos ----------
{
	for (const kind of ["statblock", "spell"] as const) {
		const listed = FIELD_GROUPS[kind].flatMap((g) => g.fields);
		t(`${kind}: cada campo, en un grupo y una sola vez`, [listed.length, new Set(listed).size, [...fieldsOfKind(kind)].sort().join()], [fieldsOfKind(kind).length, fieldsOfKind(kind).length, [...listed].sort().join()]);
	}
	t(
		"statblock: los grupos de los formularios, en su orden",
		FIELD_GROUPS.statblock.map((g) => T(g.title)),
		["General", "Desafío", "Combate", "Características", "Competencias", "Equipo", "Sentidos", "Defensas", "Bestiario"],
	);
	t(
		"conjuro: los del formulario de conjuros",
		FIELD_GROUPS.spell.map((g) => T(g.title)),
		["General", "Tiempo de lanzamiento", "Alcance y objetivos", "Componentes", "Duración", "Descripción", "Fuente"],
	);
	t("Desafío: con los de PJ de su sección", FIELD_GROUPS.statblock[1].fields, ["challenge", "pb", "classes", "level", "experience", "hitDice"]);
}

// ---------- Las opciones ----------
{
	const list = fieldOptions(ctx());
	t("en el orden de los grupos", list.slice(0, 3).map((o) => [o.group, o.label]), [
		["General", "Nombre"],
		["General", "Tamaño"],
		["General", "Tipo"],
	]);
	t("ya en la plantilla: con `check`; si no, el hueco", [byValue(list, "ac")?.icon, byValue(list, "hp")?.icon], ["check", ""]);
	t("de PJ: con «PJ»", [byValue(list, "species")?.tag?.text, byValue(list, "ac")?.tag], ["PJ", undefined]);
	t("el valor de la vista previa a la derecha", byValue(list, "ac")?.detail, "15 (armadura de cuero)");
	t("vacío: «Vacío en …»", byValue(list, "hp")?.detail, "Vacío en Goblin");
	t("largo: cortado con «…»", [byValue(list, "senses")?.detail?.length, byValue(list, "senses")?.detail?.endsWith("…")], [40, true]);
	t("sin vista previa: sin valor", byValue(fieldOptions(ctx({ fieldValue: () => undefined })), "ac")?.detail, undefined);
	t("conjuro: sus campos", fieldOptions(ctx({ kind: "spell" })).map((o) => o.value).slice(0, 4), ["level", "school", "origin", "castingTime"]);
}

// ---------- La búsqueda y la lista ----------
{
	const input = dom.window.document.createElement("input");
	const suggest = new OptionSuggest({} as never, input, () => fieldOptions(ctx()), () => {});
	t("sin escribir, todos", suggest.getSuggestions("").length, fieldsOfKind("statblock").length);
	t("el nombre de un grupo trae todos los suyos", suggest.getSuggestions("combate").map((o) => o.value), ["ac", "initiative", "hp", "speed", "inspiration", "deathSaves"]);
	t("un nombre, los que coinciden", suggest.getSuggestions("armadura").map((o) => o.value), ["ac", "armorProficiencies"]);
	const pc = fieldOptions(ctx()).filter((o) => o.tag).map((o) => o.value);
	t("«PJ» trae los de PJ (y solo ellos)", [suggest.getSuggestions(" pj ").map((o) => o.value), pc.length > 5], [pc, true]);
	t("la etiqueta, solo entera: «p» no trae los de PJ sin «p»", suggest.getSuggestions("p").some((o) => o.value === "classes"), false);

	const shown = suggest.getSuggestions("");
	const box = dom.window.document.createElement("div");
	for (const o of shown) suggest.renderSuggestion(o, box.createDiv("suggestion-item"));
	const groups = Array.from(box.querySelectorAll(":scope > .strakes-suggest-group")).map((g) => g.textContent);
	t("el nombre de cada grupo, una vez, encima de su primero", groups, FIELD_GROUPS.statblock.map((g) => T(g.title)));
	t("fuera de las opciones: no se elige", box.querySelectorAll(".suggestion-item .strakes-suggest-group").length, 0);
	const first = box.querySelector(".suggestion-item");
	t("la opción: el hueco del icono, el nombre y su valor", [first?.querySelector(".strakes-suggest-icon") !== null, first?.querySelector(".strakes-suggest-name")?.textContent, first?.querySelector(".strakes-suggest-detail")?.textContent], [true, "Nombre", "Vacío en Goblin"]);
	const species = Array.from(box.querySelectorAll(".suggestion-item")).find((x) => x.textContent?.startsWith("Especie"));
	t("de PJ: la etiqueta, detrás del nombre", species?.querySelector(".strakes-suggest-name .strakes-tpl-pc")?.textContent, "PJ");

	// Las de siempre (una opción sin grupo, icono ni etiqueta) se ven como antes.
	const plain = dom.window.document.createElement("div");
	suggest.renderSuggestion({ value: "x", label: "Fuego" }, plain);
	t("sin grupo ni detalle: solo el texto", [plain.textContent, plain.children.length], ["Fuego", 0]);
	t("normal: filas de siempre", [first?.classList.contains("strakes-suggest-compact"), box.querySelector(".strakes-suggest-group")?.classList.contains("strakes-suggest-compact")], [false, false]);

	// «Campo»: filas bajas, también los grupos.
	suggest.compact = true;
	const low = dom.window.document.createElement("div");
	for (const o of shown.slice(0, 2)) suggest.renderSuggestion(o, low.createDiv("suggestion-item"));
	t("bajas: las opciones y el grupo", Array.from(low.children).map((x) => x.classList.contains("strakes-suggest-compact")), [true, true, true]);
}

// ---------- La fila «Campo» ----------
{
	const b = { type: "property", field: "ac" } as PropertyBlock;
	const draw = () => {
		inputs = [];
		renderBlockOptions(dom.window.document.createElement("div"), b, {
			app: {} as never,
			readOnly: false,
			commit: (apply) => {
				apply();
				draw();
			},
			live: (apply) => apply(),
			done: () => {},
			entryNames: () => [],
			...ctx(),
		});
	};
	draw();
	const field = inputs[0];
	t("enseña el campo elegido", field.value, "Clase de Armadura");
	field.dispatchEvent(new dom.window.Event("focus"));
	t("al entrar, vacío y con él en gris", [field.value, field.placeholder], ["", "Clase de Armadura"]);
	field.dispatchEvent(new dom.window.Event("blur"));
	t("al salir sin elegir, otra vez él", field.value, "Clase de Armadura");
	(AbstractInputSuggest.last as OptionSuggest).selectSuggestion({ value: "hp", label: "Puntos de golpe" });
	t("al elegir, cambia el campo", [b.field, inputs[0].value], ["hp", "Puntos de golpe"]);
	t("con filas bajas", (AbstractInputSuggest.last as OptionSuggest).compact, true);
}
