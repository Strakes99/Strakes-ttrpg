// 1.10, paso 11c.3i4: cuándo sube el daño de un conjuro («Cuándo sube»: por nivel de espacio, cada N niveles de espacio,
// en los niveles del personaje u otra condición), en la nota, la ficha, las tablas de armas y de conjuros de un PJ, el
// importador y el formulario. Tras la prueba: el «Extra» y las repeticiones de la curación y el texto de nivel
// superior escrito solo.
import { setTranslateContent } from "../src/i18n";
import { readSpell, scalingOf, Spell, SPELL_KEYS } from "../src/spells/data";
import { convertSpell } from "../src/spells/import5e";
import { autoHigherLevel, spellLayout, spellRowFor, spellValues } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { spellShownBy, spellTemplateUsage } from "../src/statblock/formVisibility";
import { statblockLayout } from "../src/statblock/layout";
import { cleanDraft } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, PropertyBlock, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const [T2024] = builtinSpellTemplates();
const withLevel = { ...T2024, blocks: [{ type: "property", field: "damage", withPerLevel: true }, { type: "property", field: "healing", withPerLevel: true }] as PropertyBlock[] } as StatblockTemplate;
const sp = (fm: Record<string, unknown>) => readSpell({ spell: "dnd5e-2024", ...fm }, "Conjuro");
const values = (fm: Record<string, unknown>) => spellValues(sp(fm), { template: withLevel, catalog }) as Record<string, { value: string } | undefined>;
const dmg = (level: number, scaling?: Record<string, unknown>) => values({ level, damage: [{ parts: [{ dice: "1d8", type: "force", per_level: "1d8" }] }], ...(scaling ? { scaling } : {}) }).damage?.value;

// ---------- Leer la nota ----------
{
	const read = (scaling: unknown, level = 2) => sp({ level, scaling }).scaling;
	t("sin «scaling»: nada escrito", read(undefined), undefined);
	t("cada N: con N de 2 en adelante", [read({ when: "every", every: 2 }), read({ when: "every", every: 1 }), read({ when: "every" })], [{ when: "every", every: 2 }, { when: "every" }, { when: "every" }]);
	t("niveles: números del 1 al 20, sin repetir y en orden; también escritos", [read({ when: "character", levels: [11, 5, 5, 30] }), read({ when: "character", levels: "3, 9" })], [{ when: "character", levels: [5, 11] }, { when: "character", levels: [3, 9] }]);
	t("otra condición, con su texto; lo de otras opciones, fuera", read({ when: "other", text: "por cada objetivo más", every: 3, levels: [5] }), { when: "other", text: "por cada objetivo más" });
	t("una opción desconocida: nada", read({ when: "siempre" }), undefined);
	t(
		"por defecto: un truco, en los niveles 5, 11 y 17; los demás, por nivel de espacio",
		[scalingOf(0, undefined), scalingOf(3, undefined)],
		[{ when: "character", every: 2, levels: [5, 11, 17], text: "" }, { when: "slot", every: 2, levels: [5, 11, 17], text: "" }],
	);
	t("se guarda detrás de la curación", SPELL_KEYS.indexOf("scaling") - SPELL_KEYS.indexOf("healing"), 1);
	t("cleanDraft: lo vacío del formulario no se guarda", cleanDraft({ spell: "dnd5e-2024", level: 1, scaling: {} }, SPELL_KEYS), { spell: "dnd5e-2024", level: 1 });
}

// ---------- La ficha ----------
{
	t("por defecto, como antes", [dmg(1), dmg(0)], ["1d8 de fuerza (+1d8 por nivel)", "1d8 de fuerza (+1d8 en los niveles 5, 11 y 17)"]);
	t("cada 2 niveles", dmg(2, { when: "every", every: 2 }), "1d8 de fuerza (+1d8 cada 2 niveles)");
	t("cada N sin N: cada 2", dmg(2, { when: "every" }), "1d8 de fuerza (+1d8 cada 2 niveles)");
	t("en los niveles del personaje: los escritos; uno solo, en singular", [dmg(0, { when: "character", levels: [3, 9] }), dmg(1, { when: "character", levels: [10] })], ["1d8 de fuerza (+1d8 en los niveles 3 y 9)", "1d8 de fuerza (+1d8 en el nivel 10)"]);
	t("en un conjuro con nivel también, si se elige", dmg(1, { when: "character" }), "1d8 de fuerza (+1d8 en los niveles 5, 11 y 17)");
	t("por nivel de espacio en un truco, si se elige", dmg(0, { when: "slot" }), "1d8 de fuerza (+1d8 por nivel)");
	t("otra condición: lo escrito detrás; sin texto, solo lo que sube", [dmg(1, { when: "other", text: "por cada objetivo más" }), dmg(1, { when: "other" })], ["1d8 de fuerza (+1d8 por cada objetivo más)", "1d8 de fuerza (+1d8)"]);
	t("la curación, igual", values({ level: 1, healing: { dice: "2d8", per_level: "2d8" }, scaling: { when: "every", every: 3 } }).healing?.value, "2d8 (+2d8 cada 3 niveles)");
	setLocale("en");
	t("inglés", [dmg(2, { when: "every", every: 2 }), dmg(0, { when: "character", levels: [5, 11, 17] }), dmg(0, { when: "character", levels: [10] })], ["1d8 Force (+1d8 every 2 levels)", "1d8 Force (+1d8 at levels 5, 11, and 17)", "1d8 Force (+1d8 at level 10)"]);
	setLocale("es");
}

// ---------- La tabla de armas de un PJ ----------
{
	const notes: Record<string, Record<string, unknown>> = {
		Normal: { spell: "dnd5e-2024", level: 0, attack: "ranged", damage: [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d10" }] }] },
		Propio: { spell: "dnd5e-2024", level: 0, attack: "ranged", damage: [{ parts: [{ dice: "1d6", type: "cold", per_level: "1d6" }] }], scaling: { when: "character", levels: [3, 6, 9] } },
		Otro: { spell: "dnd5e-2024", level: 0, attack: "ranged", damage: [{ parts: [{ dice: "1d8", type: "acid", per_level: "1d8" }] }], scaling: { when: "other", text: "si está herido" } },
	};
	const spellRow = spellRowFor({ read: (name: string): Spell | undefined => (notes[name] ? readSpell(notes[name], name) : undefined) });
	const caster = { name: "Conjuros", ability: "int", levels: [{ level: 0, spells: ["{@spell Normal}", "{@spell Propio}", "{@spell Otro}"].map((spell) => ({ spell, prepared: true })) }] };
	const layout = (level: number, pc = true) =>
		statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "M", pc, classes: [{ class: "Mago", level }], int: 14, spellcasting: [caster] }, "M"), {
			template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable", cantrips: true }, { type: "spellTable" }] as StatblockTemplate["blocks"] },
			catalog,
			spellRow,
		});
	const rows = (level: number) => layout(level).weaponTable?.map((r) => r.damage.map((p) => p.text).join(""));
	t("nivel 4: el normal sin subir; el de 3, 6 y 9, una vez; el de otra condición, nunca", rows(4), ["1d10 de fuego", "2d6 de frío", "1d8 de ácido"]);
	t("nivel 11: el normal, dos veces; el propio, tres", rows(11), ["3d10 de fuego", "4d6 de frío", "1d8 de ácido"]);
	const table = (level: number, pc = true) => layout(level, pc).spellTable?.[0].rows.map((r) => r.data?.damage.map((p) => p.text).join(""));
	t("la tabla de conjuros también, con el nivel del PJ", table(11), ["3d10 de fuego", "4d6 de frío", "1d8 de ácido"]);
	t("una criatura (sin nivel): sin subir", table(11, false), ["1d10 de fuego", "1d6 de frío", "1d8 de ácido"]);
}

// ---------- El «Extra» y las repeticiones de la curación ----------
{
	const heal = (healing: Record<string, unknown>) => sp({ level: 1, healing }).healing;
	t("curación: el extra, escrito o detrás de los dados", [heal({ dice: "2d8", bonus: 4 }), heal({ dice: "2d8+4" }), heal({ dice: "70", mod: true })], [{ dice: "2d8", bonus: 4 }, { dice: "2d8", bonus: 4 }, { dice: "70", mod: true }]);
	t("curación: las repeticiones, de 2 en adelante y solo con dados", [heal({ dice: "2d8", count: 3 }), heal({ dice: "2d8", count: 1 }), heal({ count: 3 })], [{ dice: "2d8", count: 3 }, { dice: "2d8" }, undefined]);
	t("curación en la ficha: las repeticiones, con paréntesis si se suma algo", values({ level: 1, healing: { dice: "2d8", mod: true, count: 3 } }).healing?.value, "3 × (2d8 + mod.)");
	t("curación en la ficha: el extra y el modificador", values({ level: 1, healing: { dice: "2d8", bonus: 4, mod: true } }).healing?.value, "2d8 + 4 + mod.");
}

// ---------- El texto de nivel superior, escrito solo ----------
{
	const auto = (fm: Record<string, unknown>) => autoHigherLevel(sp(fm));
	const fire = (per_level?: string) => ({ damage: [{ parts: [{ dice: "8d6", type: "fire", ...(per_level ? { per_level } : {}) }] }] });
	t("por nivel de espacio", auto({ level: 3, ...fire("1d6") }), "El daño aumenta en 1d6 por cada nivel de espacio de conjuro por encima de 3.");
	t("cada 2 niveles", auto({ level: 2, ...fire("1d6"), scaling: { when: "every", every: 2 } }), "El daño aumenta en 1d6 por cada 2 niveles de espacio de conjuro por encima de 2.");
	t(
		"truco: los niveles con lo que queda; otros dados, sin paréntesis",
		[auto({ level: 0, damage: [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d10" }] }] }), auto({ level: 0, damage: [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d6" }] }], scaling: { when: "character", levels: [10] } })],
		["El daño aumenta en 1d10 cuando alcanzas el nivel 5 (2d10), 11 (3d10) y 17 (4d10).", "El daño aumenta en 1d6 cuando alcanzas el nivel 10."],
	);
	t("otra condición: lo escrito", auto({ level: 1, ...fire("1d6"), scaling: { when: "other", text: "por cada objetivo más" } }), "El daño aumenta en 1d6 por cada objetivo más.");
	t(
		"varias partes, con su tipo; y la curación detrás",
		auto({ level: 5, damage: [{ parts: [{ dice: "4d6", type: "fire", per_level: "1d6" }, { dice: "4d6", type: "radiant", per_level: "1d6" }] }], healing: { dice: "2d8", per_level: "1d8" } }),
		"El daño aumenta en 1d6 de fuego y 1d6 radiante por cada nivel de espacio de conjuro por encima de 5. La curación aumenta en 1d8 por cada nivel de espacio de conjuro por encima de 5.",
	);
	t("sin nada que suba, de nivel 9 o sin nivel: nada", [auto({ level: 3, ...fire() }), auto({ level: 9, ...fire("1d6") }), auto({ ...fire("1d6") })], ["", "", ""]);
	t(
		"la ficha: sin texto en la nota, el escrito solo; con texto, el suyo",
		[spellLayout(sp({ level: 3, ...fire("1d6") }), { template: T2024, catalog }).spell?.higherLevel, spellLayout(sp({ level: 3, ...fire("1d6"), higher_level: "Lo mío." }), { template: T2024, catalog }).spell?.higherLevel],
		["El daño aumenta en 1d6 por cada nivel de espacio de conjuro por encima de 3.", "Lo mío."],
	);
	setLocale("en");
	t("inglés", [auto({ level: 3, ...fire("1d6") }), auto({ level: 0, damage: [{ parts: [{ dice: "1d10", type: "fire", per_level: "1d10" }] }] })], ["The damage increases by 1d6 for each spell slot level above 3.", "The damage increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10)."]);
	setLocale("es");
}

// ---------- Importar ----------
{
	const base = { source: "XPHB", page: 1, school: "V", time: [{ number: 1, unit: "action" }], range: { type: "point", distance: { type: "feet", amount: 60 } }, components: { v: true }, duration: [{ type: "instant" }], entries: ["Texto {@damage 3d6} fire."], damageInflict: ["fire"] };
	const conv = (o: Record<string, unknown>) => convertSpell({ ...base, name: "Prueba", ...o }).data.scaling;
	t("cada 2 niveles («2,4,6,8», Hoja de Fuego)", conv({ level: 2, entriesHigherLevel: [{ type: "entries", entries: ["{@scaledamage 3d6|2,4,6,8|1d6}"] }] }), { when: "every", every: 2 });
	t("por nivel: nada", conv({ level: 1, entriesHigherLevel: [{ type: "entries", entries: ["{@scaledamage 3d6|1-9|1d6}"] }] }), undefined);
	t("truco en 5, 11 y 17: nada", conv({ level: 0, scalingLevelDice: { label: "fire damage", scaling: { 1: "1d10", 5: "2d10", 11: "3d10", 17: "4d10" } } }), undefined);
	t("truco en otros niveles: los suyos", conv({ level: 0, scalingLevelDice: { label: "fire damage", scaling: { 1: "1d10", 4: "2d10", 10: "3d10" } } }), { when: "character", levels: [4, 10] });
}

// ---------- El formulario ----------
{
	const shown = (blocks: StatblockTemplate["blocks"]) => spellShownBy(spellTemplateUsage({ blocks }), "scaling");
	t(
		"«Cuándo sube» sale con el daño o la curación",
		[shown([{ type: "property", field: "damage" }]), shown([{ type: "property", field: "healing" }]), shown([{ type: "property", field: "conditions" }])],
		[true, true, false],
	);
}
