// 1.6, paso 6: entradas generales. Una sola lista (`entries`), cada entrada con su tipo (`kind`) y «Fuera de su
// sección» (`loose`); las secciones de la plantilla son filtros; «Entradas sueltas» (`loose`) recoge lo demás. Las
// notas de antes se leen igual y pasan a `entries` al guardar desde el formulario, con lo gastado detrás.
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { convertEntries } from "../src/statblock/notes";
import { applyUsed, isPerRound, parseUsed, renameKeys, useKey } from "../src/statblock/uses";
import { Block, BUILTIN_TEMPLATE } from "../src/statblock/template";
import { useNames } from "../src/initiative/statblockLink";
import { setTranslateContent } from "../src/i18n";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const sb = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", name: "X", ...fm }, "X");
const lay = (fm: Record<string, unknown>, blocks: Block[] = BUILTIN_TEMPLATE.blocks) => statblockLayout(sb(fm), { template: { ...BUILTIN_TEMPLATE, blocks }, catalog });
/** Las secciones de la maqueta con los nombres de sus entradas. */
const sections = (fm: Record<string, unknown>, blocks?: Block[]) => lay(fm, blocks).sections.map((s) => [s.key, s.entries.map((e) => e.name ?? e.markdown)]);
const section = (field: string): Block => ({ type: "section", field } as Block);

// ---------- Lectura ----------
{
	const r = sb({
		entries: [
			{ kind: "actions", name: "Garra", text: "x" },
			{ name: "Sin tipo", text: "x" },
			{ kind: "nada", name: "Tipo raro", text: "x", loose: true },
			{ kind: "reactions", name: "Parada", text: "x", loose: true },
		],
		traits: [{ name: "Antiguo", text: "x", kind: "actions", loose: true }],
	});
	t(
		"lectura: `entries` primero y luego las listas de antes; tipo, fuera de su sección, lista y posición",
		r.entries.map((e) => [e.name, e.kind ?? null, e.loose, e.list, e.index]),
		[
			["Garra", "actions", false, "entries", 0],
			["Sin tipo", null, false, "entries", 1],
			["Tipo raro", null, true, "entries", 2],
			["Parada", "reactions", true, "entries", 3],
			["Antiguo", "traits", false, "traits", 0],
		],
	);
}

// ---------- Secciones como filtro y «Entradas sueltas» ----------
{
	const fm = {
		entries: [
			{ kind: "traits", name: "Anfibio", text: "x" },
			{ kind: "actions", name: "Garra", text: "x" },
			{ kind: "reactions", name: "Parada", text: "x", loose: true },
			{ name: "Nota", text: "x" },
			{ kind: "actions", name: "Mordisco", text: "x" },
		],
	};
	t("cada sección, las de su tipo en el orden de la lista; las sueltas y sin tipo, a «Entradas sueltas»", sections(fm), [
		["traits", ["Anfibio"]],
		["actions", ["Garra", "Mordisco"]],
		["loose", ["Parada", "Nota"]],
	]);
	t("sin la sección de su tipo en la plantilla, a «Entradas sueltas»", sections(fm, [section("actions"), section("loose")]), [
		["actions", ["Garra", "Mordisco"]],
		["loose", ["Anfibio", "Parada", "Nota"]],
	]);
	const loose = lay(fm).sections.find((s) => s.key === "loose");
	t("las sueltas llevan su tipo (para su icono)", loose?.entries.map((e) => e.kind ?? null), [{ id: "reactions", title: "Reacciones" }, null]);
	t("destino de la vista previa: lista y posición", lay(fm).sections[0].entries[0].target, "entry:entries:0");
}
{
	const fm = { entries: [{ kind: "legendary_actions", intro: true, uses: 2 }, { kind: "legendary_actions", name: "Mover", text: "x", loose: true }] };
	const l = lay(fm);
	t("todas las legendarias fuera de su sección: ni la sección ni sus usos ni su introducción", [l.sections.map((s) => s.key), l.sections[0].intro ?? null, l.sections[0].boxes ?? null], [["loose"], null, null]);
	const inside = lay({ ...fm, entries: [...fm.entries, { kind: "legendary_actions", name: "Atacar", text: "x" }] }).sections[0];
	t("con alguna dentro: la sección con sus usos y su introducción", [inside.key, inside.entries.length, !!inside.intro, inside.boxes?.total], ["legendary_actions", 1, true, 2]);
}
{
	const fm = { entries: [{ kind: "lair_actions", text: "Tiembla." }, { text: "Suelta." }] };
	t("las de guarida sin nombre, en viñeta (también fuera de su sección); las demás, no", sections(fm, [section("loose")]), [["loose", ["- Tiembla.", "Suelta."]]]);
}
{
	const fm = { entries: [{ kind: "actions", name: "Garra", text: "x", loose: true }, { name: "Grito", text: "x" }] };
	const byKind = lay(fm, [{ type: "entry", section: "actions", name: "garra" }, section("loose")]);
	t("bloque «Entrada»: busca por tipo y nombre, también entre las sueltas", [byKind.placed.map((p) => p.entry.name), byKind.sections.map((s) => s.key)], [["Garra"], ["loose"]]);
	const byLoose = lay(fm, [{ type: "entry", section: "loose", name: "Grito" }, section("loose")]);
	t("bloque «Entrada» de «Entradas sueltas»: las que van a ella", [byLoose.placed.map((p) => [p.entry.name, p.section, p.sectionTitle]), byLoose.sections[0].entries.map((e) => e.name)], [[["Grito", "loose", "Entradas Sueltas"]], ["Garra"]]);
}

// ---------- Casillas ----------
{
	const r = sb({ entries: [{ kind: "actions", name: "A", text: "x", uses: 2, uses_per: "round" }], actions: [{ name: "B", text: "x", uses: 3 }] });
	applyUsed(r, parseUsed("entries.0: 1\nactions.0: 2"));
	t("claves: la lista y la posición («entries.0»; de antes, «actions.0»)", [r.entries.map((e) => e.used), useKey({ kind: "entry", list: "entries", index: 4 })], [[1, 2], "entries.4"]);
	t("¿por ronda?: por lista y posición", [isPerRound(r, { kind: "entry", list: "entries", index: 0 }), isPerRound(r, { kind: "entry", list: "actions", index: 0 })], [true, false]);
	t("nombres de las casillas del tracker: de `entries` y de las listas de antes", useNames(r, ["entries.0", "actions.0", "entries.9"]), ["A", "B"]);
}

// ---------- Pasar una nota de antes a `entries` ----------
{
	const draft: Record<string, unknown> = {
		name: "X",
		entries: [{ kind: "actions", name: "Nueva", text: "x" }],
		traits: [{ name: "Anfibio", text: "x" }],
		actions: [{ name: "Garra", text: "x", kind: "traits", loose: true }, { name: "", text: "" }, { name: "Mordisco", text: "x" }],
		lair_actions: [{ text: "Tiembla." }],
	};
	const keys = convertEntries(draft);
	t("convertir: las de antes detrás, sección a sección, con su tipo; las listas de antes se quitan", draft, {
		name: "X",
		entries: [
			{ kind: "actions", name: "Nueva", text: "x" },
			{ kind: "traits", name: "Anfibio", text: "x" },
			{ kind: "actions", name: "Garra", text: "x" },
			{ kind: "actions", name: "", text: "" },
			{ kind: "actions", name: "Mordisco", text: "x" },
			{ kind: "lair_actions", text: "Tiembla." },
		],
	});
	t("convertir: claves de antes y nuevas (las vacías cuentan)", [...keys], [
		["traits.0", "entries.1"],
		["actions.0", "entries.2"],
		["actions.1", "entries.3"],
		["actions.2", "entries.4"],
		["lair_actions.0", "entries.5"],
	]);
	const already = { entries: [{ kind: "actions", name: "A", text: "x" }] };
	t("convertir: una nota nueva no cambia", [convertEntries(already).size, already], [0, { entries: [{ kind: "actions", name: "A", text: "x" }] }]);
	const used = parseUsed("actions.2: 1\ntraits.0: 2\nactions.7: 1\nlegendary: 1\nspellcasting.0: 1\nentries.0: 3");
	t("lo gastado: a sus claves nuevas; lo de entradas que no existen, fuera; lo demás, igual", [...renameKeys(used, keys)], [
		["entries.4", 1],
		["entries.1", 2],
		["legendary", 1],
		["spellcasting.0", 1],
		["entries.0", 3],
	]);
}

// «Recarga abreviada» (opción de la plantilla, 2026-12-07): las de descanso como en el formulario; las de dado, igual.
{
	const fm = { entries: [{ kind: "actions", name: "Aliento", text: "x", recharge: "short" }, { kind: "actions", name: "Rayos", text: "x", uses: 3, recharge: "short_one" }, { kind: "actions", name: "Mordisco", text: "x", recharge: 5 }] };
	const names = (shortRecharge: boolean) => statblockLayout(sb(fm), { template: { ...BUILTIN_TEMPLATE, shortRecharge }, catalog }).sections.flatMap((s) => s.entries.map((e) => e.name));
	t("sin la opción: la frase de siempre", names(false), ["Aliento (Se recarga tras un descanso corto)", "Rayos (3/día; recupera 1 tras un descanso corto)", "Mordisco (Recarga 5–6)"]);
	t("con «Recarga abreviada»", names(true), ["Aliento (Recarga: descanso corto)", "Rayos (3/día; recarga: descanso corto, 1 uso)", "Mordisco (Recarga 5–6)"]);
}
