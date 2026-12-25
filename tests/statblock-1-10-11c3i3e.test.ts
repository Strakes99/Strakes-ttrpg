// 1.10, paso 11c.3i3e (maqueta de formularios V2, «Fuera del formulario»): las casillas de 5 pies como unidad de
// distancia. La plantilla elige la «Unidad principal» (pies, metros o casillas) y, debajo, si escribe también las otras
// dos entre paréntesis («6 casillas (30 pies, 9 m)»); sustituye a «También en metros».
import { Setting } from "obsidian";
import { dom } from "./jsdom-dom";
import { T, setTranslateContent, TranslationKey } from "../src/i18n";
import { readSpell } from "../src/spells/data";
import { spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { areaSizeText, distance, distancesIn, rangeText, speedLine, statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, normalizeTemplate, StatblockTemplate, Units, unitsOf } from "../src/statblock/template";
import { LookContext, renderGeneral } from "../src/statblock/templateLook";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const U = (main: Units["main"], also: Units["also"] = [], feet: Units["feet"] = "word", more: Partial<Units> = {}): Units => ({ main, also, feet, meters: "symbol", squares: "word", ...more });
const sb = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", ...fm }, "Prueba");

// ---------- Las distancias en cada unidad ----------
{
	t("casillas: 30 pies son 6 casillas; una sola, en singular", [distance(30, U("squares")), distance(5, U("squares"))], ["6 casillas", "1 casilla"]);
	t("casillas con las otras dos, en su orden", distance(30, U("squares", ["feet", "meters"])), "6 casillas (30 pies, 9 m)");
	t("metros con pies; pies con casillas", [distance(30, U("meters", ["feet"])), distance(30, U("feet", ["squares"]))], ["9 m (30 pies)", "30 pies (6 casillas)"]);
	t("lo que no es múltiplo de 5 pies, con decimales", [distance(12, U("squares")), distance(25, U("meters"))], ["2,4 casillas", "7,5 m"]);
	t("los pies abreviados no cambian las casillas", distance(30, U("squares", ["feet"], "symbol")), "6 casillas (30')");
	t("pares: rango de un arma en casillas", [rangeText("80/320", U("squares")), rangeText("80/320", U("squares", ["feet"]))], ["16/64 casillas", "16/64 casillas (80/320 pies)"]);
	t("distancias en un texto", distancesIn("teletransporte 30 pies", U("squares", ["meters"])), "teletransporte 6 casillas (9 m)");
	t("velocidad en casillas", speedLine(sb({ speed: { walk: 30, fly: 60 } }), U("squares")), "6 casillas, Volar 12 casillas");
	t("tamaño de un área en una frase", [areaSizeText(20, U("squares")), areaSizeText(20, U("meters", ["squares"]))], ["4 casillas", "6 m (4 casillas)"]);
	setLocale("en");
	t("inglés: casillas y tamaño de área", [distance(30, U("squares", ["feet"])), areaSizeText(20, U("squares")), areaSizeText(5, U("squares"))], ["6 squares (30 ft.)", "4-square", "1-square"]);
	setLocale("es");
}

// ---------- Cómo se escribe cada unidad (sustituye a «Pies») ----------
{
	const words = U("squares", ["feet", "meters"], "word", { meters: "word" });
	t("metros con la palabra, en singular y en plural", [distance(30, words), distance(5, U("meters", [], "word", { meters: "word" }))], ["6 casillas (30 pies, 9 metros)", "1,5 metros"]);
	const squares = U("squares", ["feet", "meters"], "symbol", { squares: "symbol" });
	t("casillas con «□», pegado al número; los metros, con espacio", [distance(30, squares), rangeText("80/320", U("squares", [], "word", { squares: "symbol" }))], ["6□ (30', 9 m)", "16/64□"]);
	t("tamaño de un área: «6□» y «6 metros»", [areaSizeText(30, U("squares", [], "word", { squares: "symbol" })), areaSizeText(20, U("meters", [], "word", { meters: "word" }))], ["6□", "6 metros"]);
	setLocale("en");
	t("inglés: «meters», «-meter» y «□»", [distance(30, U("meters", [], "word", { meters: "word" })), areaSizeText(20, U("meters", [], "word", { meters: "word" })), areaSizeText(20, U("meters")), areaSizeText(30, U("squares", [], "word", { squares: "symbol" }))], ["9 meters", "6-meter", "6 m", "6□"]);
	setLocale("es");
	t("leer: «word» de los metros y «symbol» de las casillas; lo demás, fuera", [normalizeTemplate({ name: "A", blocks: [], meters: "word", squares: "symbol" }), normalizeTemplate({ name: "A", blocks: [], meters: "m", squares: "word" })].map((x) => [x.meters, x.squares]), [["word", "symbol"], [undefined, undefined]]);
}

// ---------- Plantillas de criatura y de conjuro ----------
{
	const squares = { ...BUILTIN_TEMPLATE, distanceUnit: "squares", alsoUnits: ["feet"] } as StatblockTemplate;
	const lay = statblockLayout(sb({ speed: { walk: 30 } }), { template: squares, catalog });
	t("criatura: la velocidad con la plantilla", lay.values.speed?.value, "6 casillas (30 pies)");

	const [T2024] = builtinSpellTemplates();
	const val = (fm: Record<string, unknown>, field: string, extra: Partial<StatblockTemplate>) =>
		(spellValues(readSpell({ spell: "dnd5e-2024", ...fm }, "Conjuro"), { template: { ...T2024, ...extra }, catalog }) as Record<string, { value: string } | undefined>)[field]?.value;
	const fireball = { range: { type: "distance", amount: 150 }, area: { shape: "sphere", size: 20 } };
	t("conjuro: alcance en casillas", val(fireball, "range", { distanceUnit: "squares" }), "30 casillas");
	t("conjuro: área en casillas, con metros", val({ range: { type: "self" }, area: { shape: "cone", size: 30 } }, "range", { distanceUnit: "squares", alsoUnits: ["meters"] }), "Personal (cono de 6 casillas (9 m))");
	const mile = { range: { type: "distance", amount: 1, unit: "miles" } };
	t("millas con los metros con la palabra: kilómetros", val({ range: { type: "distance", amount: 1, unit: "miles" } }, "range", { distanceUnit: "meters", meters: "word" }), "1,6 kilómetros");
	t("área abreviada: «×» pegado con «□» y sola", val({ range: { type: "self" }, area: { shape: "line", size: 60, width: 5 } }, "range", { distanceUnit: "squares", squares: "symbol", blocks: [{ type: "property", field: "range", shortArea: true }] }), "Personal (línea 12□×1□)");
	t(
		"millas: en millas o en km, nunca en casillas",
		[val(mile, "range", { distanceUnit: "squares" }), val(mile, "range", { distanceUnit: "meters" }), val(mile, "range", { distanceUnit: "squares", alsoUnits: ["meters"] }), val(mile, "range", { alsoUnits: ["squares"] })],
		["1 milla", "1,6 km", "1 milla (1,6 km)", "1 milla"],
	);
}

// ---------- Leer la plantilla ----------
{
	const n = (raw: Record<string, unknown>) => {
		const x = normalizeTemplate({ name: "A", blocks: [], ...raw }) as StatblockTemplate;
		return [x.distanceUnit, x.alsoUnits];
	};
	t("sin nada: pies, sin otras", n({}), [undefined, undefined]);
	t("casillas con pies y metros, en su orden", n({ distanceUnit: "squares", alsoUnits: ["meters", "feet"] }), ["squares", ["feet", "meters"]]);
	t("la principal no se repite detrás; lo desconocido, fuera", n({ distanceUnit: "meters", alsoUnits: ["meters", "leguas", "squares"] }), ["meters", ["squares"]]);
	t("«feet» o una unidad desconocida: pies", [n({ distanceUnit: "feet" }), n({ distanceUnit: "leguas", alsoUnits: ["feet"] })], [[undefined, undefined], [undefined, undefined]]);
	t("«metric» de la 1.9.3 (14b): también en metros", n({ metric: true }), [undefined, ["meters"]]);
	t("unitsOf: por defecto, pies con la palabra, «m» y casillas con la palabra", unitsOf({}), { main: "feet", also: [], feet: "word", meters: "symbol", squares: "word" });
}

// ---------- General: «Unidad principal» y las otras dos, en escalón ----------
{
	type Row = { name: string; el: HTMLElement; dropdown?: (v: string) => void; toggle?: (v: boolean) => void; on?: boolean };
	let rows: Row[] = [];
	const chain = <O extends object>(o: O): O => new Proxy(o, { get: (target, k) => (k in target ? (target as Record<string | symbol, unknown>)[k] : () => chain(target)) });
	Object.assign(Setting.prototype, {
		setName(this: { row: Row }, name: string) {
			this.row = { name, el: dom.window.document.createElement("div") };
			rows.push(this.row);
			return this;
		},
		addDropdown(this: { row: Row }, build: (c: unknown) => void) {
			build(chain({ onChange: (f: (v: string) => void) => ((this.row.dropdown = f), chain({})) }));
			return this;
		},
		addToggle(this: { row: Row }, build: (c: unknown) => void) {
			const c = chain({ setValue: (v: boolean) => ((this.row.on = v), c), onChange: (f: (v: boolean) => void) => ((this.row.toggle = f), c) });
			build(c);
			return this;
		},
	});
	Object.defineProperty(Setting.prototype, "settingEl", { configurable: true, get: function (this: { row: Row }) { return this.row.el; } });
	Object.defineProperty(Setting.prototype, "nameEl", { configurable: true, get: () => dom.window.document.createElement("div") });
	Object.assign(dom.window.HTMLElement.prototype, { setCssStyles() {}, setCssProps(this: HTMLElement, p: Record<string, string>) { for (const [k, v] of Object.entries(p)) this.style.setProperty(k, v); } });
	for (const k of ["setDesc", "setHeading", "addText", "addSlider", "addExtraButton", "addButton", "addColorPicker", "setClass", "setDisabled", "onClick"] as const)
		if (!(k in Setting.prototype)) Object.assign(Setting.prototype, { [k]() { return this; } });

	const look = (key: string) => T(`templateEditor.look.${key}` as TranslationKey);
	const tpl = normalizeTemplate({ name: "T", blocks: [] }) as StatblockTemplate;
	const draw = () => {
		rows = [];
		renderGeneral(dom.window.document.createElement("div"), tpl, { app: {} as never, readOnly: false, commit: (apply) => (apply(), draw()), live: (apply) => apply(), done: () => {}, open: new Set() } as LookContext);
	};
	const row = (name: string) => rows.find((r) => r.name === name);
	const units = () => rows.filter((r) => r.name === look("distanceUnit") || r.name.startsWith("Unidad alternativa")).map((r) => r.name);
	draw();
	t("pies: la unidad y, debajo, metros y casillas", units(), [look("distanceUnit"), look("alsoUnit.meters"), look("alsoUnit.squares")]);
	t(
		"las otras dos, en escalón (S24)",
		[row(look("alsoUnit.meters"))?.el.classList.contains("strakes-tpl-sub"), row(look("alsoUnit.meters"))?.el.style.getPropertyValue("--strakes-tpl-depth"), row(look("distanceUnit"))?.el.classList.contains("strakes-tpl-sub")],
		[true, "1", false],
	);
	row(look("alsoUnit.meters"))?.toggle?.(true);
	t("«Unidad alternativa: metros» marcado", [tpl.alsoUnits, row(look("alsoUnit.meters"))?.on], [["meters"], true]);
	row(look("distanceUnit"))?.dropdown?.("squares");
	t("a casillas: se queda metros y aparece «Unidad alternativa: pies»", [tpl.distanceUnit, tpl.alsoUnits, units()], ["squares", ["meters"], [look("distanceUnit"), look("alsoUnit.feet"), look("alsoUnit.meters")]]);
	row(look("distanceUnit"))?.dropdown?.("meters");
	t("a metros: metros deja de estar detrás", [tpl.distanceUnit, tpl.alsoUnits], ["meters", undefined]);
	row(look("alsoUnit.squares"))?.toggle?.(true);
	row(look("alsoUnit.feet"))?.toggle?.(true);
	t("las otras, siempre en su orden", tpl.alsoUnits, ["feet", "squares"]);
	row(look("distanceUnit"))?.dropdown?.("feet");
	t("de vuelta a pies: sin la clave y sin pies detrás", [tpl.distanceUnit, tpl.alsoUnits], [undefined, ["squares"]]);

	// «Cómo se escribe»: el de la principal, en el primer escalón; el de cada una de detrás, si está, en el segundo.
	const tree = () =>
		rows
			.filter((r) => [look("distanceUnit"), look("unitStyle")].includes(r.name) || r.name.startsWith("Unidad alternativa"))
			.map((r) => `${r.name} ${r.el.style.getPropertyValue("--strakes-tpl-depth") || 0}`);
	t("con pies y casillas detrás: el formato de cada una bajo la suya", tree(), [`${look("distanceUnit")} 0`, `${look("unitStyle")} 1`, `${look("alsoUnit.meters")} 1`, `${look("alsoUnit.squares")} 1`, `${look("unitStyle")} 2`]);
	const styles = () => rows.filter((r) => r.name === look("unitStyle"));
	styles()[0].dropdown?.("symbol");
	styles()[1].dropdown?.("symbol");
	t("se guarda con su unidad", [tpl.feet, tpl.squares], ["symbol", "symbol"]);
	row(look("distanceUnit"))?.dropdown?.("squares");
	t("al cambiar la principal, cada formato sigue con su unidad", [tpl.feet, tpl.squares, styles().length], ["symbol", "symbol", 1]);
	styles()[0].dropdown?.("word");
	t("el de por defecto quita la clave", tpl.squares, undefined);
	t("ya no hay fila «Pies»", rows.some((r) => r.name === "Pies"), false);
}
