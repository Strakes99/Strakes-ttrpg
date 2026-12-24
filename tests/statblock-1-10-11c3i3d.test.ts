// 1.10, paso 11c.3i3d (maqueta de formularios V2, «Fuera del formulario»): «Área» y «Separación» en el Alcance de los
// conjuros, las columnas «Alcance», «Salvación» y «Efecto» de la tabla de conjuros (con sus opciones) y el campo «Efecto breve».
import { Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { readSpell, Spell } from "../src/spells/data";
import { spellRowData, spellRowFor, spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { spellShownBy, spellTemplateUsage } from "../src/statblock/formVisibility";
import { FIELD_GROUPS } from "../src/statblock/templateEdit";
import { Block, BUILTIN_TEMPLATE, propertyBlocks, builtinSpellTemplates, normalizeTemplate, PropertyBlock, SpellTableBlock, StatblockTemplate } from "../src/statblock/template";
import { OptionsContext, renderBlockOptions } from "../src/statblock/templateOptions";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const [T2024, , , CARD] = builtinSpellTemplates();
const sp = (fm: Record<string, unknown>, name = "Conjuro") => readSpell({ spell: "dnd5e-2024", ...fm }, name);
const prop = (field: string, extra: Record<string, unknown> = {}) => ({ type: "property", field, ...extra }) as PropertyBlock;
const own = (blocks: Block[], extra: Partial<StatblockTemplate> = {}) => ({ ...T2024, ...extra, blocks });
const val = (fm: Record<string, unknown>, field: string, template: StatblockTemplate = T2024) => {
	const v = (spellValues(sp(fm), { template, catalog }) as Record<string, { value: string } | undefined>)[field];
	return v?.value;
};
const fireball = { range: { type: "distance", amount: 150 }, area: { shape: "sphere", size: 20 } };
const fear = { range: { type: "self" }, area: { shape: "cone", size: 30 } };
const range = (fm: Record<string, unknown>, opts: Record<string, unknown>, extra: Partial<StatblockTemplate> = {}) => val(fm, "range", own([prop("range", opts)], extra));

// ---------- Alcance: «Área» y «Separación» ----------
{
	t("Área, por defecto: solo con «Personal»", [range(fear, {}), range(fireball, {})], ["Personal (cono de 30 pies)", "150 pies"]);
	t("Área «Siempre»: también con los demás alcances", [range(fireball, { rangeArea: "always" }), range(fear, { rangeArea: "always" })], ["150 pies (esfera de 20 pies de radio)", "Personal (cono de 30 pies)"]);
	t("Área «No»: nunca", [range(fireball, { rangeArea: "none" }), range(fear, { rangeArea: "none" })], ["150 pies", "Personal"]);
	t(
		"Separación: entre paréntesis, con coma, con un espacio (con mayúscula)",
		[range(fireball, { rangeArea: "always" }), range(fireball, { rangeArea: "always", areaJoin: "comma" }), range(fireball, { rangeArea: "always", areaJoin: "space", shortArea: true }, { feet: "symbol" })],
		["150 pies (esfera de 20 pies de radio)", "150 pies, esfera de 20 pies de radio", "150' Esfera 20'"],
	);
	t("«Personal» delante apagado: solo el área, con cualquier separación", [range(fear, { withoutSelf: true, areaJoin: "comma" }), range(fear, { withoutSelf: true, areaJoin: "space" })], ["Cono de 30 pies", "Cono de 30 pies"]);
	t("sin alcance escrito, con «Siempre»: solo el área", range({ area: { shape: "cube", size: 10 } }, { rangeArea: "always" }), "Cubo de 10 pies");
	t("sin área, el alcance como siempre", range({ range: { type: "touch" } }, { rangeArea: "always", areaJoin: "space" }), "Toque");
	t(
		"leer: las dos opciones; lo que no son, fuera",
		normalizeTemplate({ name: "x", kind: "spell", blocks: [prop("range", { rangeArea: "always", areaJoin: "space" }), prop("range", { rangeArea: "x", areaJoin: "y", withArea: false })] })?.blocks,
		[prop("range", { rangeArea: "always", areaJoin: "space" }), prop("range")],
	);
	const r = propertyBlocks(CARD.blocks, "range")[0];
	t("la Tarjeta: «Siempre», abreviada y con un espacio", [r?.rangeArea, r?.areaJoin, r?.shortArea, CARD.name], ["always", "space", true, CARD.name]);
	t("el formulario: «Área» se ve salvo con «No»", [spellTemplateUsage({ blocks: [prop("range", { rangeArea: "none" })] }).rangeArea, spellTemplateUsage({ blocks: [prop("range", { rangeArea: "always" })] }).rangeArea], [false, true]);
}

// ---------- «Efecto breve» ----------
{
	t("campo de conjuro: su etiqueta y lo escrito, con los pies de la plantilla", [val({ short_effect: "Teletransporte 30 pies" }, "shortEffect", own([prop("shortEffect")], { feet: "symbol" }))], ["Teletransporte 30'"]);
	t("vacío, nada", val({}, "shortEffect", own([prop("shortEffect")])), undefined);
	t("en el grupo Efectos de «Campo», al final", FIELD_GROUPS.spell.find((g) => g.title === "spellForm.section.effects")?.fields.at(-1), "shortEffect");
	t(
		"el formulario: se ve con el campo en la plantilla",
		[spellShownBy(spellTemplateUsage({ blocks: [prop("shortEffect")] }), "shortEffect"), spellShownBy(spellTemplateUsage({ blocks: [prop("damage")] }), "shortEffect")],
		[true, false],
	);
}

// ---------- La tabla de conjuros: «Alcance» y «Efecto» ----------
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createElement("p")).textContent = text;
	return Promise.resolve();
};
const notes: Record<string, Record<string, unknown>> = {
	"Bola de Fuego": { spell: "dnd5e-2024", level: 3, casting_time: { unit: "action" }, ...fireball, damage: [{ parts: [{ dice: "8d6", type: "fire" }] }], conditions: ["prone"], short_effect: "Explosión" },
	Dormir: { spell: "dnd5e-2024", level: 1, casting_time: { unit: "action" }, range: { type: "distance", amount: 60 }, conditions: ["unconscious", "Atontado"], short_effect: "Duermen" },
	"Paso Brumoso": { spell: "dnd5e-2024", level: 2, casting_time: { unit: "bonus_action" }, range: { type: "self" }, short_effect: "Teletransporte 30 pies" },
	Luz: { spell: "dnd5e-2024", level: 0, casting_time: { unit: "action" }, range: { type: "touch" } },
	Rayo: { spell: "dnd5e-2024", level: 0, casting_time: { unit: "action" }, range: { type: "distance", amount: 60 }, attack: "ranged", damage: [{ parts: [{ dice: "1d10", type: "fire" }] }] },
	Rociada: { spell: "dnd5e-2024", level: 0, casting_time: { unit: "action" }, range: { type: "distance", amount: 10 }, attack: "ranged", save: ["con"] },
};
const reader = { read: (name: string): Spell | undefined => (notes[name] ? readSpell(notes[name], name) : undefined) };
{
	const row = (name: string) => spellRowData(reader.read(name) as Spell, BUILTIN_TEMPLATE, catalog);
	t("fila: el alcance con el área siempre, abreviada y con un espacio", row("Bola de Fuego").range, "150 pies Esfera 20 pies");
	t("fila: las condiciones, como enlaces; el efecto breve", [row("Dormir").conditions, row("Dormir").short], ["{@condition unconscious|Inconsciente}, Atontado", "Duermen"]);
	t("fila: sin catálogo, como se escribieron", spellRowData(reader.read("Dormir") as Spell, BUILTIN_TEMPLATE).conditions, "unconscious, Atontado");
}
void (async () => {
	const spellcasting = [{ name: "Conjuros", ability: "int", levels: [{ level: 1, spells: ["{@spell Bola de Fuego}", "{@spell Dormir}", "{@spell Paso Brumoso}", "{@spell Luz}"] }] }];
	const effects = async (table: Partial<SpellTableBlock> = {}) => {
		const blocks = [{ type: "spellTable", ...table }] as StatblockTemplate["blocks"];
		const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", spellcasting }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog, spellRow: spellRowFor(reader, catalog) });
		const parent = dom.window.document.createElement("div");
		await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
		return Array.from(parent.querySelectorAll("td.is-effect")).map((td) => td.textContent);
	};
	t("Efecto: solo lo primero que haya (daño; si no, condiciones; si no, el efecto breve)", await effects(), ["8d6 de fuego", "{@condition unconscious|Inconsciente}, Atontado", "Teletransporte 30 pies", "—"]);
	const ranges = async (table: Partial<SpellTableBlock> = {}) => {
		const blocks = [{ type: "spellTable", ...table }] as StatblockTemplate["blocks"];
		const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", spellcasting }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog, spellRow: spellRowFor(reader, catalog) });
		const parent = dom.window.document.createElement("div");
		await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
		return Array.from(parent.querySelectorAll("td.is-range")).map((td) => td.textContent);
	};
	t("Alcance de la tabla, por defecto: siempre, abreviada y con un espacio", await ranges(), ["150 pies Esfera 20 pies", "60 pies", "Personal", "Toque"]);
	t("Alcance de la tabla con sus opciones: entre paréntesis y sin abreviar", await ranges({ range: { join: "parens", short: false } }), ["150 pies (esfera de 20 pies de radio)", "60 pies", "Personal", "Toque"]);
	t("Alcance de la tabla sin área", await ranges({ range: { area: "none" } }), ["150 pies", "60 pies", "Personal", "Toque"]);
	t(
		"leer: solo lo que no es como por defecto; lo que no es, fuera",
		normalizeTemplate({ name: "x", blocks: [{ type: "spellTable", range: { area: "self", join: "comma", short: false, self: true } }, { type: "spellTable", range: { area: "always", join: "space", short: true, self: false, x: 1 } }, { type: "spellTable", range: "x" }] })?.blocks,
		[{ type: "spellTable", range: { area: "self", join: "comma", short: false, self: true } }, { type: "spellTable" }, { type: "spellTable" }],
	);
	const all = [
		{ key: "damage", show: "always" },
		{ key: "healing", show: "always" },
		{ key: "conditions", show: "always" },
		{ key: "short", show: "always" },
	] as const;
	t("Efecto: todo lo que haya, con comas", await effects({ cells: { effect: [...all] } }), ["8d6 de fuego, {@condition prone|Derribado}, Explosión", "{@condition unconscious|Inconsciente}, Atontado, Duermen", "Teletransporte 30 pies", "—"]);
	t(
		"Efecto: en otro orden, el efecto breve primero y el daño solo si no hay nada antes; sin curación",
		await effects({
			cells: {
				effect: [
					{ key: "short", show: "always" },
					{ key: "damage", show: "fallback" },
					{ key: "healing", show: "never" },
					{ key: "conditions", show: "always" },
				],
			},
		}),
		["Explosión, {@condition prone|Derribado}", "Duermen, {@condition unconscious|Inconsciente}, Atontado", "Teletransporte 30 pies", "—"],
	);
	const saves = async (table: Partial<SpellTableBlock> = {}) => {
		const blocks = [{ type: "spellTable", ...table }] as StatblockTemplate["blocks"];
		const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", spellcasting: [{ name: "C", ability: "int", levels: [{ level: 0, spells: ["{@spell Rayo}", "{@spell Rociada}", "{@spell Luz}"] }] }] }, "X"), {
			template: { ...BUILTIN_TEMPLATE, blocks },
			catalog,
			spellRow: spellRowFor(reader, catalog),
		});
		const parent = dom.window.document.createElement("div");
		await renderStatblock({} as never, parent, layout, "x.md", {} as never, 1);
		return Array.from(parent.querySelectorAll("td.is-save")).map((td) => td.textContent);
	};
	t("Salvación: sin salvación y de ataque, «Ataque»; las características, completas", await saves(), ["Ataque", "Constitución", "—"]);
	t(
		"Salvación: las dos siempre",
		await saves({
			cells: {
				save: [
					{ key: "save", show: "always" },
					{ key: "attack", show: "always" },
				],
			},
		}),
		["Ataque", "Constitución/Ataque", "—"],
	);
	t(
		"leer: los datos válidos, una vez; los que faltan, detrás; como por defecto, sin la clave",
		normalizeTemplate({
			name: "x",
			blocks: [
				{ type: "spellTable", cells: { effect: [{ key: "short", show: "never" }, { key: "short", show: "always" }, { key: "x", show: "always" }, { key: "damage", show: "x" }], save: [...[{ key: "save", show: "always" }, { key: "attack", show: "fallback" }]] } },
				{ type: "spellTable", cells: "x" },
			],
		})?.blocks,
		[
			{
				type: "spellTable",
				cells: {
					effect: [
						{ key: "short", show: "never" },
						{ key: "damage", show: "always" },
						{ key: "healing", show: "always" },
						{ key: "conditions", show: "fallback" },
					],
				},
			},
			{ type: "spellTable" },
		],
	);
})();

// ---------- Las opciones ----------
type Row = { name: string; el?: HTMLElement; desc?: string; disabled?: boolean; toggle?: { value: boolean; change: (v: boolean) => void }; dropdown?: { value: string; options: string[]; disabled: boolean; change: (v: string) => void } };
let rows: Row[] = [];
const chain = <O extends object>(o: O): O =>
	new Proxy(o, {
		get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)),
	});
Object.assign(Setting.prototype, {
	setName(this: { row: Row; settingEl: HTMLElement }, n: string) {
		this.row = { name: n, el: this.settingEl };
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
		const c: Record<string, unknown> = { toggleEl: dom.window.document.createElement("div"), setValue: (v: boolean) => ((tg.value = v), c), setDisabled: () => c, setTooltip: () => c, onChange: (f: (v: boolean) => void) => ((tg.change = f), c) };
		build(c);
		return this;
	},
	addDropdown(this: { row: Row }, build: (c: unknown) => void) {
		const dd = { value: "", options: [] as string[], disabled: false, change: (_: string) => {} };
		this.row.dropdown = dd;
		const c: Record<string, unknown> = {
			addOption: (v: string) => (dd.options.push(v), c),
			setValue: (v: string) => ((dd.value = v), c),
			setDisabled: (d: boolean) => ((dd.disabled = d), c),
			onChange: (f: (v: string) => void) => ((dd.change = f), c),
		};
		build(c);
		return this;
	},
	addText(build: (c: unknown) => void) {
		build(chain({ inputEl: dom.window.document.createElement("input") }));
		return this;
	},
	addTextArea(build: (c: unknown) => void) {
		build(chain({ inputEl: dom.window.document.createElement("textarea") }));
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
function optionsOf(b: Block, extra: Partial<OptionsContext> = {}) {
	const draw = () => {
		rows = [];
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
			kind: "spell",
			...extra,
		});
	};
	draw();
	return {
		names: () => rows.map((r) => r.name),
		row: (name: string) => {
			const r = rows.find((x) => x.name === name);
			if (!r) throw new Error(`Sin la fila ${name}: ${rows.map((x) => x.name).join(", ")}`);
			return r;
		},
	};
}
{
	const b = prop("range");
	const o = optionsOf(b);
	const names = o.names();
	t("Alcance: Área, y con ella, abreviada, Separación y «Personal» delante", names.slice(names.indexOf("Área"), names.indexOf("Área") + 4), ["Área", "Área abreviada", "Separación", "«Personal» delante del área"]);
	t("Área: No, Solo con «Personal» (por defecto) y Siempre", [o.row("Área").dropdown?.options, o.row("Área").dropdown?.value], [["none", "", "always"], ""]);
	t("Separación: entre paréntesis (por defecto), con coma, con un espacio", [o.row("Separación").dropdown?.options, o.row("Separación").dropdown?.value], [["", "comma", "space"], ""]);
	o.row("Separación").dropdown?.change("space");
	o.row("Área").dropdown?.change("always");
	t("elegir guarda", [b.rangeArea, b.areaJoin], ["always", "space"]);
	o.row("Área").dropdown?.change("none");
	t("Área «No»: sin las que dependen de ella (C8)", [b.rangeArea, optionsOf(b).names().filter((n) => /Área|Personal|Separación/.test(n))], ["none", ["Área"]]);
	o.row("Área").dropdown?.change("");
	t("volver al de por defecto, sin la clave", "rangeArea" in b, false);

	const tb = { type: "spellTable" } as SpellTableBlock;
	const to = optionsOf(tb, { kind: "statblock" });
	// Las filas de los datos: las que tienen desplegable (la de la columna «Salvación» se llama igual).
	const items = () => rows.filter((x) => x.dropdown && ["Salvación", "Ataque", "Daño", "Curación", "Condiciones", "Efecto breve"].includes(x.name));
	t(
		"tabla: debajo de «Salvación» y de «Efecto», sus datos con su modo",
		items().map((x) => [x.name, x.dropdown?.value]),
		[
			["Salvación", "always"],
			["Ataque", "fallback"],
			["Daño", "always"],
			["Curación", "always"],
			["Condiciones", "fallback"],
			["Efecto breve", "fallback"],
		],
	);
	t("Siempre, Si no hay nada antes y No", items()[0].dropdown?.options, ["always", "fallback", "never"]);
	items()[5].dropdown?.change("never");
	t("cambiar el modo guarda la lista de la columna", tb.cells?.effect?.at(-1), { key: "short", show: "never" });
	items()[5].dropdown?.change("fallback");
	t("volver al de por defecto, sin la clave", "cells" in tb, false);
	to.row("Efecto").toggle?.change(false);
	t("sin la columna, sin sus datos", items().map((x) => x.name), ["Salvación", "Ataque"]);

	// La columna «Alcance»: sus opciones, como las de la propiedad, debajo de ella; sin la columna, ninguna.
	const rb = { type: "spellTable" } as SpellTableBlock;
	const ro = optionsOf(rb, { kind: "statblock" });
	const rn = ro.names();
	t("tabla: debajo de «Alcance», sus cuatro opciones", rn.slice(rn.indexOf("Alcance"), rn.indexOf("Alcance") + 5), ["Alcance", "Área", "Área abreviada", "Separación", "«Personal» delante del área"]);
	t(
		"tabla: con los valores de la tabla",
		[ro.row("Área").dropdown?.value, ro.row("Área abreviada").toggle?.value, ro.row("Separación").dropdown?.value, ro.row("«Personal» delante del área").toggle?.value],
		["always", true, "space", false],
	);
	ro.row("Separación").dropdown?.change("comma");
	ro.row("Área abreviada").toggle?.change(false);
	t("cambiar guarda solo lo distinto", rb.range, { join: "comma", short: false });
	ro.row("Separación").dropdown?.change("space");
	ro.row("Área abreviada").toggle?.change(true);
	t("volver a lo de la tabla, sin la clave", "range" in rb, false);
	ro.row("Área").dropdown?.change("none");
	t("Área «No»: sin las demás", ro.names().filter((n) => /Área|Personal|Separación/.test(n)), ["Área"]);
	ro.row("Alcance").toggle?.change(false);
	t("sin la columna, sin sus opciones", ro.names().filter((n) => /Área|Personal|Separación/.test(n)), []);
}

// ---------- S24: lo que depende de otra opción, con sangría, un escalón por nivel ----------
{
	const depth = (r: Row) => (r.el?.classList.contains("strakes-tpl-sub") ? Number(r.el.style.getPropertyValue("--strakes-tpl-depth")) : 0);
	const o = optionsOf(prop("components", { withCost: true }));
	t("Componentes: Materiales, 0; Coste y Se consume, 1; Convertir el coste, 2", ["Materiales", "Coste", "Convertir el coste", "«Se consume»"].map((n) => depth(o.row(n))), [0, 1, 2, 1]);
	const r = optionsOf(prop("range"));
	t("Alcance: Área, 0; lo que depende de ella, 1", ["Área", "Área abreviada", "Separación"].map((n) => depth(r.row(n))), [0, 1, 1]);
	const tb = optionsOf({ type: "spellTable" } as SpellTableBlock, { kind: "statblock" });
	t("tabla: la columna, 0; Área, 1; Separación, 2; los datos de Efecto, 1", [depth(tb.row("Alcance")), depth(tb.row("Área")), depth(tb.row("Separación")), depth(tb.row("Daño"))], [0, 1, 2, 1]);
}
