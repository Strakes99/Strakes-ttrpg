// 1.11, paso 1a: daño y curación. Varios tipos de daño a elegir (5.11), «Aumento» con números y repeticiones (5.9), curación
// con texto (5.22), el tipo sin «de» fuera de las frases (5.21) y la tabla de daño en una sola rejilla (5.13).
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readSpell, Spell } from "../src/spells/data";
import { buildSpellForm, SpellFormContext } from "../src/spells/form";
import { autoHigherLevel, spellRowFor, spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { createFormKit, Obj } from "../src/statblock/formKit";
import { limitTypes, statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, normalizeTemplate, PropertyBlock, StatblockTemplate } from "../src/statblock/template";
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
const withLevel = { ...T2024, blocks: [{ type: "property", field: "damage", withPerLevel: true }, { type: "property", field: "healing", withPerLevel: true }] as PropertyBlock[] } as StatblockTemplate;
const sp = (fm: Record<string, unknown>) => readSpell({ spell: "dnd5e-2024", level: 1, ...fm }, "X");
const card = (fm: Record<string, unknown>, field = "damage") => (spellValues(sp(fm), { template: withLevel, catalog }) as Record<string, { value: string; pieces?: { text?: string; damage?: string }[] } | undefined>)[field];
const one = (part: Record<string, unknown>) => ({ damage: [{ parts: [part] }] });
const FOUR = ["fire", "cold", "acid", "poison"];

/** Las filas de un PJ de nivel `level` con estos conjuros: las de la tabla de armas y la de conjuros. */
const pc = (notes: Record<string, Record<string, unknown>>, level: number, attacks: unknown[] = []) => {
	const spellRow = spellRowFor({ read: (n: string): Spell | undefined => (notes[n] ? readSpell({ spell: "dnd5e-2024", level: 0, attack: "ranged", ...notes[n] }, n) : undefined) });
	const spells = Object.keys(notes).map((n) => ({ spell: `{@spell ${n}}`, prepared: true }));
	const l = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", pc: true, classes: [{ class: "Mago", level }], int: 18, str: 16, actions: attacks, spellcasting: [{ name: "C", ability: "int", levels: [{ level: 0, spells }] }] }, "M"), {
		template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable", cantrips: true }, { type: "spellTable" }] as StatblockTemplate["blocks"] },
		catalog,
		spellRow,
	});
	return { weapons: l.weaponTable?.map((r) => limitTypes(r.damage)) ?? [], spells: l.spellTable?.[0].rows.map((r) => r.data && { ...r.data, damage: limitTypes(r.data.damage), all: r.data.damage }) ?? [] };
};
const join = (p: { text: string }[] | undefined) => p?.map((x) => x.text).join("");

// ---------- 5.11: varios tipos ----------
{
	const type = (x: unknown) => sp(one({ dice: "1d8", type: x })).damage[0].parts[0].type;
	t("Tipo: uno, como texto; varios, en lista, sin repetir y con el id del libro", [type("Fire"), type(["Fire"]), type(["Radiant", "necrotic", "radiant"]), type(["fire", "Sagrado"]), type([])], ["fire", "fire", ["radiant", "necrotic"], ["fire", "Sagrado"], undefined]);
	t("Ficha: «1d8 radiante o necrótico», cada tipo con su color y la «o» sin él", card(one({ dice: "1d8", type: ["radiant", "necrotic"] }))?.pieces, [{ text: "1d8 radiante", damage: "radiant" }, { text: " o " }, { text: "necrótico", damage: "necrotic" }]);
	t("Ficha: con cuatro, todos", card(one({ dice: "1d8", type: FOUR }))?.value, "1d8 fuego, frío, ácido o veneno");
	t("Ficha: lo que sube, detrás del último", card(one({ dice: "1d8", type: ["fire", "cold"], per_level: "1d8" }))?.value, "1d8 fuego o frío (+1d8 por nivel)");
	const attack = (type: unknown) => ({ name: "Maza", attack: { kind: "melee", ability: "str", weapon_table: true, damage: [{ parts: [{ dice: "1d8", mod: true, type }] }] } });
	const rows = pc({ Orbe: { ...one({ dice: "3d8", type: FOUR }) } }, 1, [attack(["radiant", "necrotic"]), attack(FOUR)]);
	t("Tabla de armas: hasta tres, escritos y con su color; desde cuatro, «a elegir» con la lista", rows.weapons.slice(0, 2), [
		[{ text: "1d8 + 3 radiante", damage: "radiant" }, { text: " o " }, { text: "necrótico", damage: "necrotic" }],
		[{ text: "1d8 + 3 a elegir", title: "Fuego, frío, ácido o veneno" }],
	]);
	t("Trucos y tabla de conjuros: también «a elegir»", [join(rows.weapons[2]), rows.spells[0]?.damage], ["3d8 a elegir", [{ text: "3d8 a elegir", title: "Fuego, frío, ácido o veneno" }]]);
	const orb = rows.spells[0]?.all ?? [];
	t("Límite configurable: siempre escritos, hasta 4 y siempre «a elegir»", [join(limitTypes(orb, "all")), join(limitTypes(orb, 4)), join(limitTypes(orb, 1))], ["3d8 fuego, frío, ácido o veneno", "3d8 fuego, frío, ácido o veneno", "3d8 a elegir"]);
	const single = pc({ Uno: one({ dice: "1d8", type: "fire" }) }, 1).spells[0]?.all ?? [];
	t("Límite: un solo tipo se escribe siempre", join(limitTypes(single, 1)), "1d8 fuego");
	t("Plantilla: se guarda el límite, salvo el de por defecto y lo que no vale", normalizeTemplate({ name: "T", blocks: [{ type: "weaponTable", maxTypes: "all" }, { type: "spellTable", maxTypes: 1 }, { type: "spellTable", maxTypes: 3 }, { type: "weaponTable", maxTypes: 9 }] })?.blocks, [
		{ type: "weaponTable", maxTypes: "all" }, { type: "spellTable", maxTypes: 1 }, { type: "spellTable" }, { type: "weaponTable" },
	]);
	const mace = { name: "Maza", attack: { kind: "melee", ability: "str", weapon_table: true, damage: [{ parts: [{ dice: "1d8", mod: true, type: "slashing" }] }, { parts: [{ dice: "1d10", mod: true, type: ["slashing", "necrotic"], text: "a dos manos" }] }, { parts: [{ dice: "1d12", type: ["slashing", "necrotic"], text: "a caballo" }] }] } };
	t("Tabla de armas: el texto de detrás, sin color; un tipo repetido no se repite", pc({}, 1, [mace]).weapons[0], [
		{ text: "1d8 + 3 cortante", damage: "physical" }, { text: " o " },
		{ text: "1d10 + 3 cortante", damage: "physical" }, { text: " o " }, { text: "necrótico", damage: "necrotic" }, { text: " a dos manos" }, { text: " o " },
		{ text: "1d12", damage: "physical" }, { text: " a caballo" },
	]);
	t("Ficha: con varios tipos, lo que sube va sin color", card(one({ dice: "1d8", type: ["fire", "cold"], per_level: "1d8" }))?.pieces?.at(-1), { text: " (+1d8 por nivel)" });
	const phrase = (type: unknown) => JSON.stringify(statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", str: 16, actions: [attack(type)] }, "M"), { template: BUILTIN_TEMPLATE, catalog }).sections);
	t("Frase: «7 (1d8 + 3) de daño radiante o necrótico», sin resaltar la «o»", phrase(["radiant", "necrotic"]).replace(/<[^>]*>/g, (x) => (x.startsWith("</") ? "]" : "[")).includes("[7 (1d8 + 3) de daño radiante] o [necrótico]"), true);
	t("Frase: uno solo conserva el «de»", phrase("fire").includes("de daño de fuego"), true);
}

// ---------- 5.9: «Aumento» ----------
{
	const per = (x: unknown) => sp(one({ dice: "1d6", type: "fire", per_level: x })).damage[0].parts[0].per_level;
	t("Sube: dados, número y repeticiones en todas sus formas; «3x2d6» no", [per("1d4+1"), per(5), per("x1"), per("X1"), per("1x"), per("×2"), per("3x2d6"), per("x0")], ["1d4+1", "5", "x1", "x1", "x1", "x2", undefined, undefined]);
	t("Sube, en la curación: también repeticiones; sin bono", [sp({ healing: { dice: "1d8", per_level: "x1" } }).healing[0].parts[0].per_level, sp({ healing: { dice: "1d8", per_level: "1d4+1" } }).healing[0].parts[0].per_level], ["x1", undefined]);
	const at = (part: Record<string, unknown>, level: number) => {
		const r = pc({ T: one({ type: "fire", ...part }) }, level);
		return [join(r.spells[0]?.damage), join(r.weapons[0])];
	};
	t("PJ: repeticiones, «2 × 1d10»; con el modificador, entre paréntesis", [at({ dice: "1d10", per_level: "x1" }, 5), at({ dice: "1d10", per_level: "x1", mod: true }, 11)[1], at({ dice: "1d10", per_level: "x1" }, 4)[0]], [["2 × 1d10 fuego", "2 × 1d10 fuego"], "3 × (1d10 + 4) fuego", "1d10 fuego"]);
	t("PJ: dados y número suben en cada repetición; «×1» añade una", [at({ dice: "1d6", count: 2, per_level: "1d6" }, 5)[0], at({ dice: "1d6", count: 2, per_level: 5 }, 5)[0], at({ dice: "1d6", count: 2, per_level: "x1" }, 5)[0]], ["2 × 2d6 fuego", "2 × (1d6 + 5) fuego", "3 × 1d6 fuego"]);
	t("PJ: un número sobre un número", at({ dice: "10", per_level: 5 }, 11)[0], "20 fuego");
	t("Ficha: «+1 vez por nivel»", [card(one({ dice: "1d4", bonus: 1, type: "force", count: 3, per_level: "x1" }))?.value, card(one({ dice: "1d4", type: "force", per_level: "x2" }))?.value], ["3 × (1d4 + 1) fuerza (+1 vez por nivel)", "1d4 fuerza (+2 veces por nivel)"]);
	const auto = (fm: Record<string, unknown>) => autoHigherLevel(sp(fm));
	t("Nivel superior solo: las repeticiones", [auto({ level: 0, ...one({ dice: "1d10", type: "force", per_level: "x1" }) }), auto(one({ dice: "1d4", count: 3, per_level: "x1" }))], [
		"El daño se repite 1 vez más cuando alcanzas el nivel 5 (2 × 1d10), 11 (3 × 1d10) y 17 (4 × 1d10).",
		"El daño se repite 1 vez más por cada nivel de espacio de conjuro por encima de 1.",
	]);
	t("Nivel superior solo: con un número, lo que queda", auto({ level: 0, ...one({ dice: "1d6", type: "fire", per_level: 5 }) }), "El daño aumenta en 5 cuando alcanzas el nivel 5 (1d6 + 5), 11 (1d6 + 10) y 17 (1d6 + 15).");
}

// ---------- 5.22: curación con texto ----------
{
	const heal = (x: unknown) => sp({ healing: { dice: x, mod: true } }).healing[0].parts[0];
	t("Curación: los textos conocidos, en los dos idiomas; otro, tal cual; «2d», nada", [heal("mitad del Daño"), heal("half the damage"), heal("Todos los PG"), heal("todos los pv"), heal("All HP"), heal("La que quieras"), heal("2d")], [
		{ text: "half_damage" }, { text: "half_damage" }, { text: "all_hp" }, { text: "all_hp" }, { text: "all_hp" }, { text: "La que quieras" }, { mod: true },
	]);
	t("Ficha", [card({ healing: { dice: "half_damage" } }, "healing")?.value, card({ healing: { dice: "Todos los PG" } }, "healing")?.value, card({ healing: { dice: "Un dado de golpe" } }, "healing")?.value], ["Mitad del daño", "Todos los PG", "Un dado de golpe"]);
	const row = (dice: unknown) => pc({ T: { attack: undefined, healing: { dice } } }, 1).spells[0]?.healing;
	t("Tabla de conjuros: «cura» delante; con dados, «curación» detrás", [row("half_damage"), row("all_hp"), row("2d8")], [
		[{ text: "cura la mitad del daño", damage: "healing" }], [{ text: "cura todos los PG", damage: "healing" }], [{ text: "2d8 curación", damage: "healing" }],
	]);
}

// ---------- Inglés ----------
{
	setLocale("en");
	t("Inglés: como antes, y lo nuevo", [card(one({ dice: "1d8", type: ["radiant", "necrotic"], per_level: "x1" }))?.value, card({ healing: { dice: "mitad del daño" } }, "healing")?.value, autoHigherLevel(sp(one({ dice: "1d8", per_level: "x1" })))], [
		"1d8 Radiant or Necrotic (+1 time per level)", "Half the damage", "The damage repeats 1 more time for each spell slot level above 1.",
	]);
	setLocale("es");
}

// ---------- Los formularios ----------
{
	const container = dom.window.document.body.createDiv();
	const kit = createFormKit<[]>({ app: {} as never, container, changed: () => {}, rerender: () => {}, openSections: new Map(), compute: () => [] });
	const cols = [{ label: "Dados", width: "4em", build: (c: HTMLElement, p: Obj) => void kit.input(c, p, "dice") }, kit.damageTypeColumn()];
	const obj: Obj = { damage: [{ parts: [{ dice: "1d8", type: "radiant" }] }, { parts: [{ dice: "1d6" }] }] };
	kit.damageTable(container, obj, "damage", cols);
	t("Tabla de daño: una sola rejilla, con los botones dentro", [container.querySelectorAll(".strakes-f-damage").length, container.querySelectorAll(".strakes-f-damage > .strakes-f-buttons").length], [1, 2]);
	const field = container.querySelector(".strakes-sb-tag-input") as HTMLInputElement;
	const part = (obj.damage as { parts: Obj[] }[])[0].parts[0];
	const write = (x: string) => {
		field.value = x;
		field.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" }));
		return part.type;
	};
	const steps = [write("Necrótico"), write("Sagrado")];
	const remove = () => {
		(container.querySelector(".strakes-sb-tag-remove") as HTMLElement).click();
		return part.type;
	};
	t("Tipo: etiquetas; con varios, lista; con uno, texto; sin ninguno, nada", [...steps, remove(), remove(), remove()], [["radiant", "necrotic"], ["radiant", "necrotic", "Sagrado"], ["necrotic", "Sagrado"], "Sagrado", undefined]);
}
{
	const container = dom.window.document.body.createDiv();
	const draft: Obj = { spell: "dnd5e-2024", level: 1, damage: [{ parts: [{ dice: "1d8", per_level: "x1" }] }], healing: { dice: "half_damage", bonus: 3 } };
	const plugin = { app: { vault: { getMarkdownFiles: () => [] }, metadataCache: {} }, settings: { ...DEFAULT_SETTINGS, statblockFormShowAll: true } };
	buildSpellForm(container, { plugin, draft, file: null, fallbackName: "X", openSections: new Map(), changed: () => {}, rerender: () => {} } as unknown as SpellFormContext);
	const [dmg, heal] = Array.from(container.querySelectorAll(".strakes-f-damage"));
	const inputs = (el: Element) => Array.from(el.querySelectorAll<HTMLInputElement>(".strakes-f-cell input"));
	const tip = (el: Element, label: string) => Array.from(el.querySelectorAll(".strakes-f-label")).find((x) => x.textContent === label)?.getAttribute("aria-label");
	const up = inputs(dmg).at(-1) as HTMLInputElement;
	const seen = up.value;
	const type = (el: HTMLInputElement, x: string) => {
		el.value = x;
		el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
		const bad = el.classList.contains("is-invalid");
		el.dispatchEvent(new dom.window.Event("blur"));
		return bad;
	};
	const p = (draft.damage as { parts: Obj[] }[])[0].parts[0];
	t("«Aumento»: se ve «×1»; «2X» queda «×2» y se guarda «x2»; «3x2d6», marcado", [seen, type(up, "2X"), up.value, p.per_level, type(up, "3x2d6")], ["×1", false, "×2", "x2", true]);
	t("Lo que admiten, al pasar el ratón", [tip(dmg, "Aumento") ?? null, tip(dmg, "Dados") ?? null, !!tip(heal, "Dados")], ["Dados (1d6), un número (5), repeticiones (x1) o el nivel desde el que vale (N1, N5…). Vacío, vale siempre.", null, true]);
	const [dice, ...rest] = inputs(heal);
	const h = (draft.healing as { parts: Obj[] }[])[0].parts[0];
	// Desde la 1.12, todo menos «Aumento», que admite el nivel desde el que vale (y nada más).
	const level = rest.pop() as HTMLInputElement;
	const first = [dice.value, rest.every((x) => x.disabled), h.bonus, level.disabled, type(level, "1d6"), type(level, "N5"), type(level, "")];
	const num = [type(dice, "2d8"), rest.some((x) => x.disabled)];
	const bad = type(dice, "2d");
	t("Curación: con texto, lo demás desactivado (y se conserva); con dados, no; «2d», marcado", [first, num, bad], [["Mitad del daño", true, 3, false, true, false, false], [false, false], true]);
	t("Curación: «todos los pg» se guarda por su id", [type(dice, "todos los pg"), dice.value, h.dice], [false, "Todos los PG", "all_hp"]);
}
