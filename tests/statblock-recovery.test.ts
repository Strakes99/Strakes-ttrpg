import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { convertDraft } from "../src/statblock/notes";
import { migrateRecovery, migrateRow, readCondition, readRecovery } from "../src/statblock/recovery";
import { BUILTIN_TEMPLATE, StatblockTemplate } from "../src/statblock/template";
import { isPerRound } from "../src/statblock/uses";
import { setLocale, t } from "./helpers";

// 1.10, paso 7b (maqueta 11.4): la recuperación de los usos, una lista de condiciones (`recovery`).

setLocale("es");
setTranslateContent(true);
const catalog = { customConditions: [], conditionOverrides: {} };
const sb = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", name: "X", ...fm }, "X");
const lay = (fm: Record<string, unknown>, tpl: Partial<StatblockTemplate> = {}) => statblockLayout(sb(fm), { template: { ...BUILTIN_TEMPLATE, ...tpl }, catalog });
const name = (e: Record<string, unknown>) => lay({ entries: [{ kind: "traits", name: "A", text: "x", ...e }] }).sections[0].entries[0].name;
const lines = (sc: Record<string, unknown>) =>
	lay({ spellcasting: [sc] })
		.sections.flatMap((s) => s.entries.flatMap((e) => e.spell?.lines ?? []))
		.map((x) => x.label);
const row = (o: Record<string, unknown>, kind: Parameters<typeof migrateRow>[1], defaults = false) => {
	const copy = { ...o };
	const changed = migrateRow(copy, kind, defaults);
	return [copy, changed];
};

// ---------- Lectura ----------
t(
	"condiciones: palabras, números de 2 a 6 y nada más",
	["long", " Short_One ", 5, "6", 1, 7, "nope", null].map(readCondition),
	[{ rest: "long", amount: "all" }, { rest: "short", amount: "one" }, { dice: 5 }, { dice: 6 }, undefined, undefined, undefined, undefined],
);
t(
	"lista: sin repetir el tipo (manda la primera), un valor suelto vale como lista",
	[readRecovery(["long", "long_one", 5, 6, "short_half"]), readRecovery("day"), readRecovery(undefined), readRecovery([])],
	[
		{ recovery: [{ rest: "long", amount: "all" }, { dice: 5 }, { rest: "short", amount: "half" }], will: false },
		{ recovery: [{ rest: "day", amount: "all" }], will: false },
		{ recovery: [], will: false },
		{ recovery: [], will: false },
	],
);
t("lista: «A voluntad» va sola", readRecovery(["day", "will"]), { recovery: [], will: true });

// ---------- Del formato de antes al nuevo ----------
t(
	"migrar: el periodo escrito y la recarga detrás",
	[
		row({ uses: 2, uses_per: "long", recharge: "short_one" }, "entry"),
		row({ uses: 2, uses_per: "long", recharge: "short_or_long" }, "entry"),
		row({ uses: 2, recharge: 5 }, "entry"),
		row({ recharge: "6" }, "entry"),
		row({ uses: 2, uses_per: "long", recharge: "long" }, "entry"),
	],
	[
		[{ uses: 2, recovery: ["long", "short_one"] }, true],
		[{ uses: 2, recovery: ["long", "short"] }, true],
		[{ uses: 2, recovery: ["day", 5] }, true],
		[{ recovery: [6] }, true],
		[{ uses: 2, recovery: ["long"] }, true],
	],
);
t(
	"migrar: sin usos, el periodo no se queda (no había casillas)",
	[row({ uses_per: "long" }, "entry"), row({ uses_per: "long", recharge: 5 }, "entry")],
	[
		[{}, true],
		[{ recovery: [5] }, true],
	],
);
t(
	"migrar: lo de por defecto de antes, al día; en los niveles, descanso largo; una lista sin usos tenía uno",
	[row({ slots: 2, uses_per: "nope" }, "level"), row({ uses: 1, uses_per: "nope" }, "block"), row({ uses_per: "x", spells: ["A"] }, "list")],
	[
		[{ slots: 2, recovery: ["long"] }, true],
		[{ uses: 1, recovery: ["day"] }, true],
		[{ recovery: ["day"], spells: ["A"] }, true],
	],
);
t("migrar: «A voluntad»", row({ uses: 2, uses_per: "will", spells: ["A"] }, "list"), [{ uses: 2, recovery: ["will"], spells: ["A"] }, true]);
t(
	"migrar: con usos y sin nada, solo en la migración de la bóveda (antes era al día)",
	[row({ uses: 3 }, "entry"), row({ uses: 3 }, "entry", true), row({ slots: 2 }, "level", true), row({ spells: ["A"] }, "list", true), row({ name: "A" }, "entry", true)],
	[
		[{ uses: 3 }, false],
		[{ uses: 3, recovery: ["day"] }, true],
		[{ slots: 2, recovery: ["long"] }, true],
		[{ spells: ["A"], recovery: ["day"] }, true],
		[{ name: "A" }, false],
	],
);
t(
	"migrar: lo que ya tiene recuperación se queda y pierde lo de antes",
	[row({ uses: 2, recovery: ["short"] }, "entry", true), row({ uses: 2, recovery: [], uses_per: "long" }, "entry")],
	[
		[{ uses: 2, recovery: ["short"] }, false],
		[{ uses: 2, recovery: [] }, true],
	],
);
t(
	"migrar: en el sitio del campo de antes (o tras los usos)",
	[Object.keys(row({ name: "A", uses: 2, uses_per: "long", text: "x" }, "entry")[0] as object), Object.keys(row({ name: "A", uses: 2, text: "x" }, "entry", true)[0] as object)],
	[
		["name", "uses", "recovery", "text"],
		["name", "uses", "recovery", "text"],
	],
);
{
	const fm: Record<string, unknown> = {
		entries: [{ name: "A", uses: 2, uses_per: "long", counters: [{ name: "B", uses: 1 }, { name: "C", uses: 1, recovery: ["short"] }] }, { name: "D", text: "x" }],
		traits: [{ name: "E", uses: 1, recharge: 5 }],
		spellcasting: [{ uses: 1, per_day: [{ uses_per: "will", spells: ["F"] }, { uses: 2, spells: ["G"] }], levels: [{ level: 1, slots: 2, spells: ["H"] }] }],
	};
	const changed = migrateRecovery(fm, true);
	t(
		"migrar la nota: entradas y sus contadores, las listas de antes, los bloques, sus listas y sus niveles",
		[changed, fm],
		[
			true,
			{
				entries: [
					{ name: "A", uses: 2, recovery: ["long"], counters: [{ name: "B", uses: 1, recovery: ["day"] }, { name: "C", uses: 1, recovery: ["short"] }] },
					{ name: "D", text: "x" },
				],
				traits: [{ name: "E", uses: 1, recovery: ["day", 5] }],
				spellcasting: [{ uses: 1, recovery: ["day"], per_day: [{ recovery: ["will"], spells: ["F"] }, { uses: 2, recovery: ["day"], spells: ["G"] }], levels: [{ level: 1, slots: 2, recovery: ["long"], spells: ["H"] }] }],
			},
		],
	);
	t("migrar la nota: una segunda vez no cambia nada", migrateRecovery(fm, true), false);
	t("migrar la nota: sin usos, nada", migrateRecovery({ name: "X", entries: [{ name: "A", text: "x" }] }, true), false);
}

// ---------- Las notas de antes se siguen leyendo igual ----------
{
	const old = sb({ entries: [{ name: "A", text: "x", uses: 2, uses_per: "long", recharge: "short_one" }], spellcasting: [{ at_will: ["L"], per_day: [{ uses: 1, uses_per: "short", spells: ["M"] }], levels: [{ level: 1, slots: 2, uses_per: "short", spells: ["N"] }] }] });
	t(
		"lectura de antes: entrada, lista y nivel",
		[old.entries[0].recovery, old.spellcasting[0].per_day.map((p) => [p.will ?? false, p.recovery]), old.spellcasting[0].levels[0].recovery],
		[
			[{ rest: "long", amount: "all" }, { rest: "short", amount: "one" }],
			[
				[true, []],
				[false, [{ rest: "short", amount: "all" }]],
			],
			[{ rest: "short", amount: "all" }],
		],
	);
	t("lectura de antes: el texto, como antes", name({ uses: 2, uses_per: "long", recharge: "short_or_long" }), "A (2/descanso corto o largo)");
}

// ---------- Textos ----------
t(
	"textos: con usos, tras el nombre",
	[["long"], ["long", "short_one"], ["long", "short"], ["day", 6], ["long", "short_half", 6], [5], [], ["long_one"], ["round"]].map((r) => name({ uses: 3, recovery: r })),
	[
		"A (3/descanso largo)",
		"A (3/descanso largo; recupera 1 tras un descanso corto)",
		"A (3/descanso corto o largo)",
		"A (3/día; recarga 6)",
		"A (3/descanso largo; recupera la mitad tras un descanso corto; recarga 6)",
		"A (3 usos; recarga 5–6)",
		"A (3 usos)",
		"A (3 usos; recupera 1 tras un descanso largo)",
		"A (3/ronda)",
	],
);
t("textos: un uso, sin recuperación", name({ uses: 1 }), "A (1 uso)");
t(
	"textos: sin usos",
	[[5], [], ["long"]].map((r) => name({ recovery: r })),
	["A (Recarga 5–6)", "A", "A (Se recarga tras un descanso largo)"],
);
t(
	"debajo del nombre: sin recuperación, ninguna línea",
	lay({ entries: [{ kind: "traits", name: "A", text: "x", uses: 3 }] }, { recovery: "below" }).sections[0].entries[0].recovery,
	undefined,
);
t(
	"textos: listas y niveles de conjuros",
	lines({
		per_day: [
			{ recovery: ["will"], spells: ["A"] },
			{ uses: 2, recovery: ["long"], spells: ["B"] },
			{ uses: 1, each: true, recovery: ["short", "long"], spells: ["C"] },
			{ uses: 1, spells: ["D"] },
			{ recovery: [5], spells: ["F"] },
		],
		levels: [
			{ level: 1, slots: 2, recovery: ["long"], spells: ["G"] },
			{ level: 2, slots: 2, recovery: ["short"], spells: ["H"] },
			{ level: 4, slots: 1, recovery: ["long", "short_one"], spells: ["J"] },
		],
	}),
	["A voluntad", "2/descanso largo", "1/descanso corto o largo cada uno", "1 uso", "Recarga 5–6", "Nivel 1 (2 espacios)", "Nivel 2 (2 espacios por descanso corto)", "Nivel 4 (1 espacio; recupera 1 tras un descanso corto)"],
);
t(
	"textos: bloque con usos y recarga",
	lay({ spellcasting: [{ name: "B", uses: 2, recovery: ["long", 6], text: "t" }] }).sections.flatMap((s) => s.entries).map((e) => e.name),
	["B (2/descanso largo; recarga 6)"],
);

// ---------- Por ronda ----------
{
	const r = sb({ entries: [{ name: "A", uses: 1, recovery: ["round"] }, { name: "B", uses: 1, recovery: ["day", "round"] }, { name: "C", uses: 1, recovery: ["day"] }] });
	t(
		"por ronda: con la condición «Por ronda», sola o con otras",
		[0, 1, 2].map((index) => isPerRound(r, { kind: "entry", list: "entries", index })),
		[true, true, false],
	);
}

// ---------- Formulario ----------
{
	const draft: Record<string, unknown> = { spellcasting: [{ at_will: ["A"], per_day: [{ uses: 1, uses_per: "long", spells: ["B"] }] }], entries: [{ name: "C", uses: 2 }] };
	convertDraft(draft);
	t(
		"al abrir: lo de antes al formato nuevo; con usos y sin nada se queda (ya es del formato nuevo)",
		[draft.spellcasting, draft.entries],
		[[{ per_day: [{ recovery: ["will"], spells: ["A"] }, { uses: 1, recovery: ["long"], spells: ["B"] }] }], [{ name: "C", uses: 2 }]],
	);
}
