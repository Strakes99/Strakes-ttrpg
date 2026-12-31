// 1.12, paso 5: el daño y la curación que cambian de dados con el nivel del personaje («N5» en «Aumento», *Shillelagh*).
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { activeOptions, parseFromLevel, readSpell } from "../src/spells/data";
import { buildSpellForm, SpellFormContext } from "../src/spells/form";
import { convertSpell } from "../src/spells/import5e";
import { autoHigherLevel, spellRowData, spellValues } from "../src/spells/layout";
import { builtinSpellTemplates } from "../src/statblock/template";
import { DEFAULT_SETTINGS } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
(globalThis as Record<string, unknown>).ResizeObserver = class { observe(): void {} disconnect(): void {} };

const catalog = { customConditions: [], conditionOverrides: {} };
const [T2024] = builtinSpellTemplates();
type Fm = Record<string, unknown>;
const sp = (fm: Fm) => readSpell({ spell: "dnd5e-2024", level: 0, ...fm }, "X");
const card = (fm: Fm, field: "damage" | "healing" = "damage") => spellValues(sp(fm), { template: T2024, catalog })[field]?.value;
const row = (fm: Fm, level?: number) => {
	const r = spellRowData(sp(fm), T2024, undefined, level);
	return [...r.damage, ...r.healing].map((p) => p.text).join("");
};
const opt = (level: string | undefined, ...parts: Fm[]) => ({ parts: parts.map((p, i) => (i || level === undefined ? p : { ...p, per_level: level })) });

t("Se lee escrito de varias formas", ["N5", "n 5", "L5", "nivel 5", "level 5", "N0", "N21", "5", "x1", "1d6", ""].map((x) => parseFromLevel(x) ?? null), [5, 5, 5, 5, 5, null, null, null, null, null, null]);

// ---------- Shillelagh ----------
const SHI = { damage: [["N1", "1d8"], ["N5", "1d10"], ["N11", "1d12"], ["N17", "2d6"]].map(([l, dice]) => opt(l, { dice, type: "force", mod: true })) };
t("La ficha, con todos los niveles", card(SHI), "1d8 + mod. fuerza, 1d10 + mod. (nivel 5), 1d12 + mod. (nivel 11), 2d6 + mod. (nivel 17)");
t("La tabla, solo el que vale (una criatura, como a nivel 1)", [undefined, 1, 4, 5, 7, 11, 20].map((l) => row(SHI, l).split(" ")[0]), ["1d8", "1d8", "1d8", "1d10", "1d10", "1d12", "2d6"]);
t("La frase", autoHigherLevel(sp(SHI)), "El daño pasa a ser 1d10 en el nivel 5, 1d12 en el 11 y 2d6 en el 17.");
t("También en un conjuro de nivel 9 (es el nivel del personaje)", autoHigherLevel(sp({ ...SHI, level: 9 })), "El daño pasa a ser 1d10 en el nivel 5, 1d12 en el 11 y 2d6 en el 17.");
t("El color del daño, también sin repetir el tipo", spellValues(sp(SHI), { template: T2024, catalog }).damage?.pieces?.filter((p) => "damage" in p).length, 4);

// ---------- Vacías, alternativas y varias partes ----------
const MIX = { damage: [opt(undefined, { dice: "1d4", type: "fire" }), opt("N1", { dice: "1d6", type: "cold" }), opt("N5", { dice: "1d8", type: "cold" }, { dice: "2", type: "acid" }), opt("N5", { dice: "1d10", type: "acid" })] };
t("La vacía vale siempre; las del mismo nivel, a elegir", [row(MIX, 4), row(MIX, 5)], ["1d4 fuego o 1d6 frío", "1d4 fuego o 1d8 frío + 2 ácido o 1d10 ácido"]);
t("Con tipos distintos, la ficha y la frase los dicen", [card(MIX), autoHigherLevel(sp(MIX))], ["1d4 fuego o 1d6 frío, 1d8 frío más 2 ácido o 1d10 ácido (nivel 5)", "El daño pasa a ser 1d8 de frío más 2 de ácido o 1d10 de ácido en el nivel 5."]);
const LATE = { damage: [opt("N5", { dice: "1d6", type: "radiant" })] };
t("Sin nada antes del primer nivel", [row(LATE, 4), row(LATE, 5), autoHigherLevel(sp(LATE))], ["", "1d6 radiante", "El daño pasa a ser 1d6 radiante en el nivel 5."]);
t("El nivel, escrito en cualquier parte", sp({ damage: [{ parts: [{ dice: "1d6" }, { dice: "1d4", per_level: "level 5" }] }] }).damage, [{ parts: [{ dice: "1d6" }, { dice: "1d4" }], from: 5 }]);
t("Sin niveles, todas", activeOptions([{ from: undefined }, {}], 3).length, 2);
t("Lo que suma, como antes", [row({ damage: [opt("1d10", { dice: "1d10", type: "fire" })] }, 5), sp({ damage: [opt("1d10", { dice: "1d10" })] }).damage], ["2d10 fuego", [{ parts: [{ dice: "1d10", per_level: "1d10" }] }]]);

// ---------- Curación ----------
const HEAL = { healing: [opt("N1", { dice: "1d8", mod: true }), opt("N5", { dice: "2d8", mod: true })] };
t("La curación, igual", [card(HEAL, "healing"), row(HEAL, 5), autoHigherLevel(sp(HEAL))], ["1d8 + mod., 2d8 + mod. (nivel 5)", "2d8 + mod. curación", "La curación pasa a ser 2d8 en el nivel 5."]);
const TEMP = { healing: [opt("N1", { dice: "5", type: "temp" }), opt("N5", { dice: "10", type: "temp" })] };
t("Los PG temporales, en plural", [card(TEMP, "healing"), autoHigherLevel(sp(TEMP))], ["5 PG temporales, 10 (nivel 5)", "Los PG temporales pasan a ser 10 en el nivel 5."]);
setLocale("en");
t("En inglés", autoHigherLevel(sp(SHI)), "The damage becomes 1d10 at level 5, 1d12 at level 11, and 2d6 at level 17.");
setLocale("es");

// ---------- El importador ----------
const book = (dice: string[], damage = "the weapon's damage die becomes a {@damage d8}") => ({ name: "S", source: "XPHB", level: 0, school: "T", entries: [`You can use your spellcasting ability instead of Strength for the attack and damage rolls of melee attacks using that weapon, and ${damage}.`], scalingLevelDice: { label: "damage", scaling: { "1": dice[0], "5": dice[1], "11": dice[2], "17": dice[3] } }, damageInflict: ["force"] });
t("Otros dados por nivel: una opción por cada uno", convertSpell(book(["1d8", "1d10", "1d12", "2d6"])).data.damage, [[1, "1d8"], [5, "1d10"], [11, "1d12"], [17, "2d6"]].map(([l, dice]) => ({ parts: [{ dice, type: "force", mod: true, per_level: `level ${l}` }] })));
t("El doble, el triple…, como siempre", convertSpell(book(["1d8", "2d8", "3d8", "4d8"], "it takes {@damage 1d8} force damage")).data.damage, [{ parts: [{ dice: "1d8", type: "force", per_level: "1d8" }] }]);
t("Sin dados a nivel 1 (*Golpe Certero*): desde el 5, sin modificador", convertSpell({ name: "TS", source: "XPHB", level: 0, school: "D", entries: ["The attack uses your spellcasting ability for the attack and damage rolls instead of using Strength or Dexterity. If the attack deals damage, it can be Radiant damage or the weapon's normal damage type (your choice)."], scalingLevelDice: [{ label: "extra Radiant damage", scaling: { "5": "1d6", "11": "2d6", "17": "3d6" } }], damageInflict: ["radiant"] }).data.damage, [[5, "1d6"], [11, "2d6"], [17, "3d6"]].map(([l, dice]) => ({ parts: [{ dice, type: "radiant", per_level: `level ${l}` }] })));

// ---------- El formulario ----------
{
	const draft: Fm = { spell: "dnd5e-2024", name: "S", level: 0, damage: [{ parts: [{ dice: "1d10", type: "force", per_level: "level 5" }] }] };
	const settings = { ...structuredClone(DEFAULT_SETTINGS), statblockFormShowAll: true };
	const form = dom.window.document.createElement("div");
	buildSpellForm(form, { app: { vault: { getMarkdownFiles: () => [], getFiles: () => [] }, metadataCache: {} } as never, plugin: { settings } as never, draft, changed: () => {}, file: null, fallbackName: "S", openSections: new Map() } as unknown as SpellFormContext);
	const field = Array.from(form.querySelectorAll("input")).find((x) => x.value === "N5");
	t("El campo lo enseña corto", !!field, true);
	if (field) {
		const type = (v: string) => { field.value = v; field.dispatchEvent(new dom.window.Event("input")); field.dispatchEvent(new dom.window.Event("blur")); };
		const saved = () => (draft.damage as { parts: Fm[] }[])[0].parts[0].per_level;
		type("n11");
		t("Al salir se arregla y en la nota queda «level 11»", [field.value, saved(), field.classList.contains("is-invalid")], ["N11", "level 11", false]);
		type("N40");
		t("Un nivel que no existe se marca", field.classList.contains("is-invalid"), true);
	}
}
