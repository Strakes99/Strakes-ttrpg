// 1.11, paso 2a (punto 5.6): la cuenta de preparados y elegidos en el título de su lista, que se queda arriba (`pinTitles.ts`).
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { renderStatblock } from "../src/statblock/render";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);
const observed: Element[] = [];
let measure: (list: { target: Element }[]) => void = () => {};
(globalThis as Record<string, unknown>).ResizeObserver = class {
	constructor(run: typeof measure) { measure = run; }
	observe(el: Element): void { observed.push(el); }
	disconnect(): void {}
};
Object.defineProperty(dom.window.HTMLElement.prototype, "win", { get: () => dom.window, configurable: true });
let unload: (() => void)[] = [];
const component = { register: (f: () => void) => unload.push(f), registerEvent: () => {} };
const app = { workspace: { on: () => ({}) } };

const spells = (n: number, prepared: number, always = 0) => Array.from({ length: n }, (_, i) => ({ spell: `C${i}`, ...(i < prepared ? { prepared: true } : i < prepared + always ? { prepared: true, always: true } : {}) }));
const block = (name: string, extra: Record<string, unknown> = {}) => ({ name, ability: "int", cantrips_max: 3, prepared_max: 4, levels: [{ level: 0, spells: spells(4, 2) }, { level: 1, spells: spells(6, 3, 1) }], ...extra });
const draw = async (fm: Record<string, unknown>, blocks: Record<string, unknown>[], extra: Record<string, unknown> = {}) => {
	const host = dom.window.document.body.createDiv();
	const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", pc: true, int: 16, classes: [{ class: "Mago", level: 5 }], ...fm }, "M"), {
		template: { ...BUILTIN_TEMPLATE, ...extra, blocks } as unknown as StatblockTemplate,
		catalog: { customConditions: [], conditionOverrides: {} },
	});
	await renderStatblock(app as never, host, layout, "x.md", component as never, 1);
	return host;
};
const pins = (host: HTMLElement) => Array.from(host.querySelectorAll(".strakes-stat-pin")).map((x) => x.textContent);
const over = (host: HTMLElement) => Array.from(host.querySelectorAll(".is-over")).map((x) => x.textContent);
const table = (o: Record<string, unknown> = {}) => [{ type: "spellTable", ...o }];

void (async () => {
	const one = { spellcasting: [block("Mago")] };
	t("Tabla: con los demás aparte, en su título; los siempre preparados no cuentan", pins(await draw(one, table({ preparedOnly: "folded" }))), ["Sin preparar (4) · Trucos 2/3 · Conjuros 3/4"]);
	t("Tabla: con los demás, en el título de la tabla", pins(await draw(one, table({ title: "Hechizos" }))), ["Hechizos · Trucos 2/3 · Conjuros 3/4"]);
	t("Tabla: sin título o con los demás ocultos, no", [pins(await draw(one, table({ showTitle: false }))), pins(await draw(one, table({ preparedOnly: true })))], [[], []]);
	t("Tabla: varios bloques, por tipo y con su nombre; sin máximo, fuera", pins(await draw({ spellcasting: [block("Mago"), block("Clérigo", { prepared_max: 6 }), block("Sin máximo", { prepared_max: undefined, cantrips_max: undefined })] }, table())), ["Conjuros · Trucos: Mago 2/3, Clérigo 2/3 · Conjuros: Mago 3/4, Clérigo 3/6"]);
	const paladin = await draw({ spellcasting: [block("Mago"), block("Paladín", { cantrips_max: undefined, prepared_max: 2 })] }, table({ preparedOnly: "folded" }));
	t("Tabla: una clase sin trucos no sale en ellos; el aviso, solo en la que se pasa", [pins(paladin), over(paladin)], [["Sin preparar (8) · Trucos: Mago 2/3 · Conjuros: Mago 3/4, Paladín 3/2"], ["Paladín 3/2"]]);
	t("Por encima del máximo, en el color de aviso; justo en él, no", [over(await draw({ spellcasting: [block("Mago", { prepared_max: 2 })] }, table())), over(await draw({ spellcasting: [block("Mago", { prepared_max: 3 })] }, table()))], [["Conjuros 3/2"], []]);
	t("Sin máximo escrito o en una criatura, sin cuenta ni título fijo", [pins(await draw({ spellcasting: [block("Mago", { prepared_max: undefined, cantrips_max: undefined })] }, table())), pins(await draw({ ...one, pc: false }, table()))], [[], []]);
	t("Listas: en «Sin preparar» del bloque", pins(await draw(one, [{ type: "section", field: "spellcasting", spellLists: "folded" }])), ["Sin preparar (4) · Trucos 2/3 · Conjuros 3/4"]);

	const entry = (n: number, chosen: number, max?: number) => ({ entries: [{ kind: "traits", name: "Superioridad", text: "x", options: { title: "Maniobras", ...(max ? { max } : {}), items: Array.from({ length: n }, (_, i) => ({ name: `M${i}`, text: "y", ...(i < chosen ? { chosen: true } : {}) })) } }] });
	const traits = [{ type: "section", field: "traits" }];
	t("Opciones: en «Sin elegir»; sin máximo, sin cuenta", [pins(await draw(entry(6, 2, 3), traits, { optionsShow: "folded" })), pins(await draw(entry(6, 2), traits, { optionsShow: "folded" }))], [["Sin elegir (4) · Elegidas 2/3"], []]);
	t("Opciones: con las demás, su título; solo las elegidas, como siempre", [pins(await draw(entry(6, 2, 3), traits, { optionsShow: "all" })), pins(await draw(entry(6, 2, 3), traits, {}))], [["Maniobras (2/3)"], []]);
	t("Opciones: por encima del máximo", over(await draw(entry(6, 4, 3), traits, { optionsShow: "folded" })), ["Elegidas 4/3"]);

	// Lo que mide: el margen de lo que se desplaza y los fondos de detrás, hasta el primero opaco.
	const host = await draw(one, table());
	const scroller = dom.window.document.body.createDiv();
	scroller.setAttribute("style", "overflow-y: auto; padding-top: 32px; background-color: rgb(1, 2, 3)");
	const card = scroller.createDiv();
	card.setAttribute("style", "background-color: rgba(9, 9, 9, 0.5)");
	card.appendChild(host);
	const el = host.querySelector(".strakes-stat-pin") as HTMLElement;
	const css: Record<string, string>[] = [];
	(el as unknown as { setCssProps: unknown }).setCssProps = (p: Record<string, string>) => css.push(p);
	measure([{ target: el }]);
	t("Medida: sube lo que mide el margen y tapa con los fondos de detrás", css, [{ "--strakes-pin-top": "-32px", "--strakes-pin-background": "linear-gradient(rgba(9, 9, 9, 0.5), rgba(9, 9, 9, 0.5)), linear-gradient(rgb(1, 2, 3), rgb(1, 2, 3))" }]);
	t("Se vigila cada título y se deja de vigilar al redibujar", [observed.includes(el), unload.length > 0], [true, true]);
})();
