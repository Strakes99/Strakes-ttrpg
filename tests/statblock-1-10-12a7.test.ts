// 1.10, paso 12a, punto 7: qué se lleva un combatiente al cambiar de statblock.
import "./jsdom-dom";
import { defaultChoices, Form, formChange, FormChoices, hpChoices, spentIn } from "../src/initiative/formChange";
import { readStatblock } from "../src/statblock/data";
import { parseUsed } from "../src/statblock/uses";
import { setLocale, t } from "./helpers";

setLocale("es");
const form = (fm: object, used = "", hp?: number): Form => ({ sb: readStatblock({ statblock: "dnd5e-2024", ...fm }, "X"), used: parseUsed(used), ...(hp !== undefined ? { hp } : {}) });
const entry = (name: string, uses: number, o: object = {}) => ({ section: "actions", name, uses, ...o });
const slots = (level: number, n: number) => ({ level, slots: n, spells: ["Escudo"] });
const keep: FormChoices = { hp: "keep", slots: "keep", uses: "keep", conditions: "keep" };
const full: FormChoices = { hp: "new", slots: "full", uses: "full", conditions: "keep" };
const c = { hp: 31, maxHp: 112 };

const lorgoth = form(
	{ entries: [entry("Forma salvaje", 2), entry("Resistencia legendaria", 3)], spellcasting: [{ name: "Conjuros", levels: [slots(1, 4), slots(3, 3)] }] },
	"entries.0: 1\nentries.1: 2\nspellcasting.0.levels.0: 3\nspellcasting.0.levels.1: 2",
	112,
);
const beast = form(
	{ entries: [entry("Aliento", 1), entry("{@b resistencia legendaria}", 3)], spellcasting: [{ name: "Otros", levels: [slots(3, 1), slots(1, 4)] }] },
	"entries.0: 1\nhp: 20",
	150,
);
t("conservar: espacios por nivel, usos por nombre; lo que solo tiene la nueva, como estaba", formChange(c, lorgoth, beast, keep).used, { "entries.0": 1, "entries.1": 2, "spellcasting.0.levels.1": 3, "spellcasting.0.levels.0": 1 });
t("todos disponibles: nada gastado", formChange(c, lorgoth, beast, full).used, {});
t("por separado: solo los espacios", formChange(c, lorgoth, beast, { ...keep, uses: "full" }).used, { "spellcasting.0.levels.1": 3, "spellcasting.0.levels.0": 1 });
t("por separado: solo los usos", formChange(c, lorgoth, beast, { ...keep, slots: "full" }).used, { "entries.0": 1, "entries.1": 2 });
t("lo de la nota de la nueva cede ante lo que tienen las dos", formChange(c, { ...lorgoth, used: new Map() }, { ...beast, used: parseUsed("entries.1: 3") }, keep).used, {});

t("PG: conservar, los de la ficha y los de su nota", hpChoices(c, beast), [{ value: "keep", hp: 31, max: 112 }, { value: "new", hp: 150, max: 150 }, { value: "saved", hp: 20, max: 150 }]);
t("PG: los de la nota, solo si no son todos los de su ficha", hpChoices(c, { ...beast, used: parseUsed("hp: 150") }).map((x) => x.value), ["keep", "new"]);
t("PG: sin nada que elegir, sin fila", [hpChoices({ hp: null, maxHp: null }, beast), hpChoices(c, form({}))], [[], []]);
const hpOf = (x: ReturnType<typeof formChange>) => [x.hp ?? null, x.maxHp ?? null];
t("PG: lo elegido", (["keep", "new", "saved"] as const).map((hp) => hpOf(formChange(c, lorgoth, beast, { ...keep, hp }))), [[null, null], [150, 150], [20, 150]]);
t("PG: sin ninguno puesto, los guardados en su nota o los de su ficha", [hpOf(formChange({ hp: null, maxHp: null }, lorgoth, beast, keep)), hpOf(formChange({ hp: null, maxHp: null }, lorgoth, { ...beast, used: new Map() }, keep))], [[20, 150], [150, 150]]);

t("marcado al abrir: con PG, conservar todo", defaultChoices(c, beast), keep);
t("marcado al abrir: a 0, la nueva forma entera con las condiciones", defaultChoices({ hp: 0, maxHp: 112 }, beast), full);
t("a 0 y sin PG en la nueva: conservar", defaultChoices({ hp: 0, maxHp: 112 }, form({})), keep);

t("filas: lo gastado en cualquiera de las dos", [spentIn(lorgoth, beast), spentIn({ ...lorgoth, used: new Map() }, beast), spentIn({ ...lorgoth, used: new Map() }, { ...beast, used: new Map() })], [
	{ slots: true, uses: true },
	{ slots: false, uses: true },
	{ slots: false, uses: false },
]);

const pc = (classes: object[]) => ({ pc: true, classes });
const druid = form(pc([{ class: "Druida", level: 5, hit_die: 8 }, { class: "Guerrero", level: 2, hit_die: 10 }]), "hit_dice.0: 4\nhit_dice.1: 1\ninspiration: 1\ndeath_saves.failure: 2", 40);
const other = form(pc([{ class: "Guerrero", level: 3, hit_die: 10 }, { class: "Clérigo", level: 3, hit_die: 8 }]), "", 50);
t("PJ: dados por tipo, inspiración y salvaciones", formChange(c, druid, other, keep).used, { "hit_dice.0": 1, "hit_dice.1": 3, inspiration: 1, "death_saves.failure": 2 });
t("PJ: con otros PG, sin salvaciones", formChange(c, druid, other, { ...keep, hp: "new" }).used, { "hit_dice.0": 1, "hit_dice.1": 3, inspiration: 1 });

const caster = (order: string[]) => form({ spellcasting: [{ name: "A", per_day: [{ uses: 1, each: true, spells: order }, { uses: 2, spells: ["Luz", "Daño"] }] }] });
t(
	"conjuros con usos propios: por su nombre, y las listas, por sus conjuros",
	formChange(c, { ...caster(["Volar", "Bola de fuego"]), used: parseUsed("spellcasting.0.per_day.0/Volar: 1\nspellcasting.0.per_day.1: 2") }, caster(["Bola de fuego", "Volar"]), keep).used,
	{ "spellcasting.0.per_day.0/Volar": 1, "spellcasting.0.per_day.1": 2 },
);
t("por ronda: se vaciarán en su turno", formChange(c, form({ entries: [entry("Parada", 1, { recovery: ["round"] })] }, "entries.0: 1"), form({ entries: [entry("Parada", 1, { recovery: ["round"] })] }), keep).roundUses, ["entries.0"]);
