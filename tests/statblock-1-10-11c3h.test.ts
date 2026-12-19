// 1.10, paso 11c.3h: entradas de tipo «Introducción» (las de las acciones legendarias y de guarida, que antes eran
// propiedades propias) y su conversión.
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { convertLegendary, needsLegendaryConversion } from "../src/statblock/legendary";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE } from "../src/statblock/template";
import { isPerRound } from "../src/statblock/uses";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const lay = (fm: Record<string, unknown>) => statblockLayout(readStatblock({ statblock: "dnd5e-2024", ...fm }, "X"), { template: BUILTIN_TEMPLATE, catalog });
const conv = (fm: Record<string, unknown>, all = false, before = false) => {
	const data = structuredClone(fm);
	const keys = convertLegendary(data, all, before);
	return { data, keys: [...keys] };
};
const lash = { kind: "legendary_actions", name: "Lash", text: "x" };

// ---------- Conversión ----------
t("convertir: usos, guarida e introducción escrita, al final de las entradas; lo gastado, a su clave nueva", conv({ legendary_uses: 2, legendary_uses_lair: 3, legendary_header: "Propia.", entries: [lash] }), {
	data: { entries: [lash, { kind: "legendary_actions", intro: true, uses: 2, uses_lair: 3, text: "Propia." }] },
	keys: [["legendary", "entries.1"]],
});
t("convertir: la de guarida, con su texto y sin usos", conv({ lair_actions_header: "Cada asalto.", entries: [{ kind: "lair_actions", name: "", text: "y" }] }).data, {
	entries: [{ kind: "lair_actions", name: "", text: "y" }, { kind: "lair_actions", intro: true, text: "Cada asalto." }],
});
t("convertir: sin propiedades de antes, al abrir en el formulario no cambia nada", conv({ entries: [lash] }), { data: { entries: [lash] }, keys: [] });
t("convertir: sin propiedades de antes, en la bóveda y al importar, 3 usos", conv({ entries: [lash] }, true).data.entries, [lash, { kind: "legendary_actions", intro: true, uses: 3 }]);
t("convertir: la lista de antes también cuenta", conv({ legendary_actions: [{ name: "Lash", text: "x" }] }, true).data.entries, [{ kind: "legendary_actions", intro: true, uses: 3 }]);
t("convertir: con introducción ya escrita no se añade otra, pero se quitan las propiedades de antes", conv({ legendary_uses: 5, entries: [{ kind: "legendary_actions", intro: true, uses: 2 }, lash] }), {
	data: { entries: [{ kind: "legendary_actions", intro: true, uses: 2 }, lash] },
	keys: [],
});
t("convertir: lo importado, delante de la primera de su sección", conv({ entries: [{ kind: "actions", name: "A", text: "a" }, lash] }, true, true).data.entries, [
	{ kind: "actions", name: "A", text: "a" },
	{ kind: "legendary_actions", intro: true, uses: 3 },
	lash,
]);
t("convertir: sin nada legendario, nada", conv({ entries: [{ kind: "actions", name: "A", text: "a" }] }, true).keys, []);
t("¿hay que convertir?", [needsLegendaryConversion({ entries: [lash] }), needsLegendaryConversion({ entries: [{ kind: "legendary_actions", intro: true }, lash] }), needsLegendaryConversion({ lair_actions_header: "x" })], [true, false, true]);

// ---------- Lectura ----------
t("leer: «intro» solo dentro de una sección (no en las sueltas)", [
	readStatblock({ entries: [{ kind: "legendary_actions", intro: true }] }, "X").entries[0].intro,
	readStatblock({ entries: [{ kind: "legendary_actions", intro: true, loose: true, text: "z" }] }, "X").entries[0].intro,
], [true, undefined]);

// ---------- Maqueta ----------
{
	const l = lay({ entries: [lash, { kind: "legendary_actions", intro: true, uses: 2 }] });
	const s = l.sections[0];
	t("maqueta: la introducción no es una entrada más; sus usos y su destino, los de la sección", [s.entries.length, s.boxes?.total, s.boxes?.ref, s.introTarget], [1, 2, { kind: "entry", list: "entries", index: 1 }, "entry:entries:1"]);
	t("maqueta: sin texto escrito, la del libro con sus usos", s.intro?.startsWith("Usos de acción legendaria: 2."), true);
	t("maqueta: con texto escrito, ese", lay({ entries: [lash, { kind: "legendary_actions", intro: true, text: "Propia." }] }).sections[0].intro, "Propia.");
	t("maqueta: sin introducción, ni casillas ni texto", [lay({ entries: [lash] }).sections[0].boxes, lay({ entries: [lash] }).sections[0].intro], [undefined, undefined]);
	t("maqueta: la introducción sola no crea la sección", lay({ entries: [{ kind: "legendary_actions", intro: true, uses: 2 }] }).sections.length, 0);
}

// ---------- Tracker ----------
{
	const sb = readStatblock({ entries: [lash, { kind: "legendary_actions", intro: true, uses: 3 }, { kind: "traits", name: "R", text: "x", uses: 1 }] }, "X");
	const ref = (index: number) => ({ kind: "entry" as const, list: "entries", index });
	t("tracker: la introducción legendaria sin recuperación se repone cada ronda; las demás entradas no", [isPerRound(sb, ref(1)), isPerRound(sb, ref(2))], [true, false]);
	const daily = readStatblock({ entries: [lash, { kind: "legendary_actions", intro: true, uses: 3, recovery: ["long"] }] }, "X");
	t("tracker: con su recuperación escrita, esa", isPerRound(daily, ref(1)), false);
}
