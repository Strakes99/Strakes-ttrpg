// 1.10, paso 11c.3f: las piezas comunes de los formularios V2 y el formulario de conjuros (lo que no es dibujo de
// Obsidian: el formato, la maqueta y las piezas del kit en jsdom).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import { readSpell, SPELL_KEYS } from "../src/spells/data";
import { spellRowData, spellValues } from "../src/spells/layout";
import { createFormKit, Obj } from "../src/statblock/formKit";
import { cleanDraft } from "../src/statblock/notes";
import { builtinSpellTemplates } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

// Las ayudas de Obsidian que usan las piezas del kit y no trae `jsdom-dom.ts`.
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
(globalThis as Record<string, unknown>).ResizeObserver = class { observe(): void {} disconnect(): void {} };

const catalog = { customConditions: [], conditionOverrides: {} };
const [T2024] = builtinSpellTemplates();
const sp = (fm: Record<string, unknown>) => readSpell({ spell: "dnd5e-2024", name: "X", ...fm }, "X");
const value = (fm: Record<string, unknown>, field: string) => (spellValues(sp(fm), { template: T2024, catalog }) as Record<string, { value: string } | undefined>)[field]?.value;

// ---------- «Hasta» con concentración: se lee `up_to ?? concentration` ----------
{
	const timed = { type: "timed", amount: 1, unit: "minute" };
	t("Hasta: con concentración va solo; con `up_to: false`, no", [sp({ duration: { ...timed, concentration: true } }).duration, sp({ duration: { ...timed, concentration: true, up_to: false } }).duration], [
		{ type: "timed", amount: 1, unit: "minute", concentration: true },
		{ type: "timed", amount: 1, unit: "minute", concentration: true, up_to: false },
	]);
	t("Hasta: en la hoja", [value({ duration: { ...timed, concentration: true } }, "duration"), value({ duration: { ...timed, concentration: true, up_to: false } }, "duration"), value({ duration: { ...timed, up_to: true } }, "duration"), value({ duration: timed }, "duration")], [
		"Concentración, hasta 1 minuto",
		"Concentración, 1 minuto",
		"Hasta 1 minuto",
		"1 minuto",
	]);
	t("Hasta: `up_to: false` se guarda en la nota", cleanDraft({ spell: "dnd5e-2024", duration: { ...timed, concentration: true, up_to: false } }, SPELL_KEYS).duration, { ...timed, concentration: true, up_to: false });
}

// ---------- Salvación o prueba: características, habilidades u otro texto ----------
{
	const fm = { save: ["dex", "history", "Una prueba de Carisma"] };
	t("Salvación o prueba: en la hoja, con «o»", value(fm, "save"), "Destreza, Historia o Una prueba de Carisma");
	t("Salvación o prueba: en la tabla, las características abreviadas", spellRowData(sp(fm), T2024).save, "Destreza/Historia/Una prueba de Carisma");
}

// ---------- Efecto breve y tiempos sin máximo ----------
t("Efecto breve: se lee y es una propiedad del conjuro", [sp({ short_effect: "Teletransporte 30 pies" }).short_effect, SPELL_KEYS.includes("short_effect")], ["Teletransporte 30 pies", true]);

// ---------- Las piezas del kit ----------
const kitFor = () => {
	const container = dom.window.document.body.createDiv();
	let changes = 0;
	const kit = createFormKit<[]>({ app: {} as never, container, changed: () => changes++, rerender: () => {}, openSections: new Map(), compute: () => [] });
	return { kit, container, changes: () => changes };
};
{
	const { kit, container } = kitFor();
	const c = kit.field(container, "Distancia");
	t("Campo: el nombre encima", [c.parentElement?.className, c.previousElementSibling?.textContent], ["strakes-f-field", "Distancia"]);
}
{
	// En metros: 5 pies son 1,5 m y una milla, 1,6 km; la nota, en pies (o en millas).
	const { kit, container } = kitFor();
	const range: Obj = { amount: 150 };
	const el = kit.distanceField(container, range, "amount", { system: "meters" });
	const shown = el.value;
	el.value = "9";
	el.dispatchEvent(new dom.window.Event("input"));
	const feet = range.amount;
	el.value = "1,5";
	el.dispatchEvent(new dom.window.Event("input"));
	const comma = range.amount;
	el.value = "abc";
	el.dispatchEvent(new dom.window.Event("input"));
	t("Distancia en metros: se ve en m y se guarda en pies; lo que no es un número se marca", [shown, feet, comma, range.amount, el.classList.contains("is-invalid")], ["45", 30, 5, 5, true]);
	const area: Obj = { size: 1, unit: "miles" };
	t("Distancia en millas, con metros: en km", kit.distanceField(container, area, "size", { system: "meters", miles: true }).value, "1,6");
}
{
	const { kit, container } = kitFor();
	const obj: Obj = { damage: [{ parts: [{ dice: "2d8" }, { dice: "1d6" }] }, { parts: [{ dice: "3d6" }] }] };
	const cols = [
		{ label: "Dados", width: "4em", build: (c: HTMLElement, p: Obj) => void kit.input(c, p, "dice") },
		{ label: "Tipo", width: "6em", build: (c: HTMLElement, p: Obj) => void kit.input(c, p, "type") },
	];
	kit.damageTable(container, obj, "damage", cols);
	const labels = [...container.querySelectorAll(".strakes-f-table > .strakes-f-label")].map((x) => x.textContent);
	const joiners = [...container.querySelectorAll(".strakes-f-joiner")].map((x) => x.textContent);
	const buttons = [...container.querySelectorAll(".strakes-f-buttons")].map((r) => [...r.querySelectorAll("button")].map((b) => b.textContent).join("+"));
	t("Tabla de daño: los nombres una vez; «más» y «o» delante; botones detrás de cada opción", [labels, joiners, buttons], [
		["Dados", "Tipo"],
		["", "más", "o"],
		["Añadir daño", "Añadir daño+Añadir daño alternativo"],
	]);
	const one = kitFor();
	one.kit.damageTable(one.container, { damage: [{ parts: [{ dice: "1d6" }] }] }, "damage", cols);
	t("Tabla de daño: con una sola fila, sin la columna de «más» y «o»", one.container.querySelectorAll(".strakes-f-joiner").length, 0);
}
{
	const { kit, container, changes } = kitFor();
	const obj: Obj = {};
	const el = kit.growText(container, obj, "trigger");
	el.value = "que realizas\ncuando…";
	el.dispatchEvent(new dom.window.Event("input"));
	t("Texto de una línea que crece: sin saltos de línea, y guarda", [el.rows, obj.trigger, changes()], [1, "que realizas cuando…", 1]);
}

// ---------- La pestaña: cabecera, línea y seguimiento ----------
{
	const view = readFileSync("src/statblock/NoteFormView.ts", "utf8");
	const order = ["\"redo-2\"", "\"undo-2\"", "addFollowAction(this", "addPreviewWidthActions(this", "\"file-text\""].map((x) => view.indexOf(x));
	t("Cabecera: Abrir la nota · Columnas, Ancho completo, Seguir al campo, Deshacer, Rehacer (se añaden al revés)", order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), true);
	t("La línea que se arrastra, en los dos formularios y en el editor de plantillas", [view.includes("addSplitHandle(this"), readFileSync("src/statblock/TemplateEditorView.ts", "utf8").includes("addSplitHandle(this")], [true, true]);
	t("Seguir al campo: solo si no está a la vista; un campo sin destino propio no la mueve", [view.includes("box.top >= view.top && box.bottom <= view.bottom"), view.includes('target.startsWith("section:")')], [true, true]);
}

// ---------- Alcance «Especial» con su texto ----------
t("Alcance especial: lo escrito (con las distancias de la plantilla); vacío, «Especial»", [value({ range: { type: "special", text: "Una criatura a 30 ft. de ti" } }, "range"), value({ range: { type: "special" } }, "range"), sp({ range: { type: "touch", text: "x" } }).range], [
	"Una criatura a 30 pies de ti",
	"Especial",
	{ type: "touch" },
]);

// ---------- Área y duración «Especial» con su texto ----------
t("Área especial: lo escrito; vacío, «especial»; también con «Personal»", [
	value({ area: { shape: "special", text: "Un muro de 60 ft. de largo" } }, "area"),
	value({ area: { shape: "special" } }, "area"),
	value({ range: { type: "self" }, area: { shape: "special", text: "un muro de 10 ft." } }, "range"),
], ["Un muro de 60 pies de largo", "Especial", "Personal (un muro de 10 pies)"]);
t("Duración especial: lo escrito; vacío, «Especial»", [value({ duration: { type: "special", text: "Hasta el próximo amanecer" } }, "duration"), value({ duration: { type: "special" } }, "duration")], ["Hasta el próximo amanecer", "Especial"]);

// ---------- Distancias en casillas ----------
{
	const { kit, container } = kitFor();
	const range: Obj = { amount: 30 };
	const el = kit.distanceField(container, range, "amount", { system: "squares" });
	const shown = el.value;
	el.value = "2,5";
	el.dispatchEvent(new dom.window.Event("input"));
	const half = range.amount;
	const far: Obj = { amount: 2, unit: "miles" };
	t("Casillas: 30 pies son 6; 2,5 casillas, 12,5 pies; las millas siguen en millas", [shown, half, kit.distanceField(container, far, "amount", { system: "squares", miles: true }).value, container.textContent?.includes("casillas")], ["6", 12.5, "2", true]);
}

// ---------- Tiempo de lanzamiento «Especial» con su texto ----------
t("Tiempo especial: lo escrito; vacío, «Especial»; con otro, unidos por «o»; en la tabla, igual", [
	value({ casting_time: [{ unit: "special", text: "Al amanecer" }] }, "castingTime"),
	value({ casting_time: [{ unit: "action" }, { unit: "special" }] }, "castingTime"),
	spellRowData(sp({ casting_time: [{ unit: "special", text: "Al amanecer" }] }), T2024).time,
], ["Al amanecer", "Acción o Especial", "Al amanecer"]);
