// Completar y sugerir las marcas de enlace al escribir (1.9, paso 4): la lógica sin DOM de links/linkSuggest.ts.
import { applyKind, applyName, brokenEntries, countUses, filterEntries, insideCodeOrMath, noteEntries, removeUses, skipsClose, tagContext, tagUses, UseCounts } from "../src/links/linkSuggest";
import { t } from "./helpers";

/** Aplica un cambio a la línea (como lo hace el editor). */
const apply = (line: string, e: { from: number; to: number; text: string; cursor: number }) => ({ line: line.slice(0, e.from) + e.text + line.slice(e.to), cursor: e.cursor });

// Dónde está el cursor.
t("tras «{@»: el tipo, vacío", tagContext("Hola {@", 7), { start: 5, stage: "kind", query: "", queryStart: 7 });
t("escribiendo el tipo", tagContext("{@sp", 4), { start: 0, stage: "kind", query: "sp", queryStart: 2 });
t("escribiendo el nombre", tagContext("x {@spell Fir", 13), { start: 2, stage: "name", kind: "spell", query: "Fir", queryStart: 10 });
t("el tipo, sin distinguir mayúsculas", tagContext("{@Spell ", 8)?.kind, "spell");
t("en el texto propio: nada", tagContext("{@spell Fireball|bola", 21), null);
t("tras una marca cerrada: nada", tagContext("{@spell Fireball} y", 19), null);
t("un tipo que no existe: nada", tagContext("{@foo bar", 9), null);
t("sin «{@»: nada", tagContext("hola", 4), null);
t("dentro de una marca ya escrita (en el nombre)", tagContext("{@spell Fireball}", 11)?.query, "Fir");

// Elegir un tipo.
t("tipo: con un espacio y el cursor detrás", apply("{@}", applyKind("{@}", 2, tagContext("{@}", 2)!, "spell")), { line: "{@spell }", cursor: 8 });
t("tipo: sustituye lo escrito del tipo", apply("a {@sp", applyKind("a {@sp", 6, tagContext("a {@sp", 6)!, "spell")), { line: "a {@spell ", cursor: 10 });
t(
	"tipo: dentro de una marca ya escrita, conserva el nombre",
	apply("{@cre Goblin}", applyKind("{@cre Goblin}", 4, tagContext("{@cre Goblin}", 4)!, "creature")),
	{ line: "{@creature Goblin}", cursor: 11 },
);

// Elegir un nombre.
t("nombre: completa la marca y deja el cursor tras la «}»", apply("{@spell Fi", applyName("{@spell Fi", 10, tagContext("{@spell Fi", 10)!, "Fireball")), { line: "{@spell Fireball}", cursor: 17 });
t("nombre: con la «}» de «Completar»", apply("{@spell Fi}", applyName("{@spell Fi}", 10, tagContext("{@spell Fi}", 10)!, "Fireball")), { line: "{@spell Fireball}", cursor: 17 });
t("nombre: con el libro", apply("{@spell Esc} x", applyName("{@spell Esc} x", 11, tagContext("{@spell Esc} x", 11)!, "Escudo", "PHB")), { line: "{@spell Escudo||PHB} x", cursor: 20 });
t(
	"nombre: conserva el texto propio de la marca",
	apply("{@condition Gra|apresada}", applyName("{@condition Gra|apresada}", 15, tagContext("{@condition Gra|apresada}", 15)!, "Grappled")),
	{ line: "{@condition Grappled|apresada}", cursor: 30 },
);
t(
	"nombre: en medio del nombre escrito, lo sustituye entero",
	apply("{@spell Firxx} y", applyName("{@spell Firxx} y", 11, tagContext("{@spell Firxx} y", 11)!, "Fireball")),
	{ line: "{@spell Fireball} y", cursor: 17 },
);
t("nombre: sin cerrar y con texto detrás", apply("{@spell Fi y", applyName("{@spell Fi y", 10, tagContext("{@spell Fi y", 10)!, "Fireball")), { line: "{@spell Fireball} y", cursor: 17 });

// Código, propiedades y fórmulas.
t("texto normal", insideCodeOrMath("hola { x", 6), false);
t("código en línea", insideCodeOrMath("a `b { c` d", 5), true);
t("tras el código en línea", insideCodeOrMath("a `b` {", 6), false);
t("bloque de código", insideCodeOrMath("```\n{\n```", 5), true);
t("propiedades", insideCodeOrMath("---\na: {\n---\ntexto", 7), true);
t("tras las propiedades", insideCodeOrMath("---\na: b\n---\n{", 14), false);
t("fórmula en línea", insideCodeOrMath("x $a + { b$ y", 8), true);
t("fórmula en línea sin cerrar aún", insideCodeOrMath("x $a + ", 7), true);
t("un precio no es una fórmula", insideCodeOrMath("cuesta 5 $ y {", 14), false);
t("fórmula en bloque", insideCodeOrMath("$$\n{\n$$", 4), true);

// Filtrar.
const entries = [
	{ label: "Apresado", search: ["Grappled"] },
	{ label: "Cegado", search: ["Blinded"] },
	{ label: "Derribado", search: ["Prone"] },
];
t("por el nombre en otro idioma", filterEntries(entries, "grap").map((e) => e.label), ["Apresado"]);
t("sin acentos ni mayúsculas", filterEntries([{ label: "Proteción", search: [] }], "PROTE").length, 1);
t("primero los que empiezan por lo escrito", filterEntries([{ label: "Bola de fuego", search: [] }, { label: "Fuego feérico", search: [] }], "fuego").map((e) => e.label), ["Fuego feérico", "Bola de fuego"]);
t("vacío: todos, por nombre", filterEntries(entries, "").length, 3);

// Criaturas y conjuros.
const notes = noteEntries([
	{ noteName: "Escudo", name: "Escudo", source: "PHB", detail: "Nivel 1" },
	{ noteName: "Escudo", name: "Escudo", source: "XPHB", detail: "Nivel 1" },
	{ noteName: "Fireball", name: "Bola de fuego", source: "XPHB" },
]);
t("dos notas iguales: con su libro", notes.map((n) => n.source), ["PHB", "XPHB", undefined]);
t("el libro, detrás del nivel", notes[0].detail, "Nivel 1 · PHB");
t("se escribe el nombre de la nota", notes[2].write, "Fireball");
t("se encuentra también por su propiedad name", notes[2].search, ["Bola de fuego"]);

// Nombres ya escritos que no llevan a nada (criaturas, conjuros y condiciones).
const text = "{@spell FIre Ball} y {@creature Goblin||MM} `{@spell Code}` {@weapon Club} {@condition Mareado|mareada} {@spell Fire Ball}";
t(
	"las marcas de criaturas, conjuros y condiciones, fuera del código y sin el texto propio",
	tagUses(text),
	[
		{ kind: "spell", name: "FIre Ball" },
		{ kind: "creature", name: "Goblin", source: "MM" },
		{ kind: "condition", name: "Mareado" },
		{ kind: "spell", name: "Fire Ball" },
	],
);
t("sin la marca que se está escribiendo", tagUses("{@spell Fi} {@spell Luz}", [0, 11]).map((u) => u.name), ["Luz"]);

const counts: UseCounts = new Map();
countUses(counts, tagUses("{@spell Fire Ball} {@spell Fire Ball} {@spell FIre Ball} {@spell Escudo} {@creature Goblin||MM}"));
const none = () => false;
t("la forma más usada de cada nombre", brokenEntries(counts, "spell", none, "Sin crear").map((e) => e.label), ["Fire Ball", "Escudo"]);
t("con «Sin crear» detrás y marcado como roto", brokenEntries(counts, "spell", none, "Sin crear")[0], { label: "Fire Ball", detail: "Sin crear", write: "Fire Ball", search: [], broken: true });
t("con su libro", brokenEntries(counts, "creature", none, "Sin crear")[0], { label: "Goblin", detail: "MM · Sin crear", write: "Goblin", source: "MM", search: [], broken: true });
t("los que ya tienen nota no salen", brokenEntries(counts, "spell", (n) => n === "Escudo", "Sin crear").map((e) => e.label), ["Fire Ball"]);
countUses(counts, tagUses("{@spell Fire Ball} {@spell Fire Ball}"), -1);
t("restar: la otra forma pasa a ser la más usada", brokenEntries(counts, "spell", none, "Sin crear")[0].label, "FIre Ball");
countUses(counts, tagUses("{@spell FIre Ball} {@spell Escudo}"), -1);
t("restar todas: el nombre desaparece", brokenEntries(counts, "spell", none, "Sin crear").length, 0);

// Paso 5: las marcas de las propiedades (los textos de statblocks y conjuros) cuentan; la del cursor se quita una vez.
t("las marcas de las propiedades cuentan", tagUses("---\nspells:\n  - \"{@spell Luz}\"\n---\n{@spell Escudo}").map((u) => u.name), ["Luz", "Escudo"]);
t("pero no las del código", tagUses("---\na: b\n---\n`{@spell Luz}`").length, 0);
t(
	"quitar la marca del cursor: una vez",
	removeUses(tagUses("{@spell Fi} {@spell Fi} {@spell Luz}"), [{ kind: "spell", name: "Fi" }]).map((u) => u.name),
	["Fi", "Luz"],
);
t("quitar una que no está: nada", removeUses(tagUses("{@spell Luz}"), [{ kind: "spell", name: "Fi" }]).length, 1);

// Saltar la «}» de una marca (como `]]` en Obsidian).
t("antes de la «}» de una marca: salta", skipsClose("{@spell Fireball}", 16), true);
t("en el texto propio, también", skipsClose("{@spell Fireball|bola}", 21), true);
t("antes de una «}» que no es de una marca: no", skipsClose("a {b} c", 4), false);
t("tras una marca ya cerrada: no", skipsClose("{@spell A} x}", 12), false);
t("sin «}» delante: no", skipsClose("{@spell Fire", 12), false);
t("una marca sin cerrar y una «}» párrafos después no cuentan", tagUses("{@spell Foo bar\n\nmás texto} y {@spell Luz}").map((u) => u.name), ["Luz"]);
