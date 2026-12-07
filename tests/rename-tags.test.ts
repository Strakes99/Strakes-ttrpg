// Actualizar las marcas al renombrar una nota de criatura o de conjuro (1.9, paso 6): links/renameTags.ts.
import { creatureLookup } from "../src/links/linkResolve";
import { frontmatterEnd, renameTagsInText, TagRename } from "../src/links/renameTags";
import { t } from "./helpers";

/** Dos notas de Escudo (PHB y XPHB). SP-Escudo (PHB) pasa a SP-Escudo arcano. */
const before = creatureLookup([
	{ file: "escudo-phb", noteNames: ["Escudo", "SP-Escudo"], name: "Escudo", source: "PHB" },
	{ file: "escudo-xphb", noteNames: ["Escudo (XPHB)", "SP-Escudo (XPHB)"], name: "Escudo", source: "XPHB" },
]);
const rename: TagRename = {
	kind: "spell",
	before: (n, s) => before(n, s) === "escudo-phb",
	oldFull: "SP-Escudo",
	oldShort: "Escudo",
	newFull: "SP-Escudo arcano",
	newShort: "Escudo arcano",
};
const run = (text: string) => renameTagsInText(text, [rename]);

t("el nombre pasa al nuevo", run("Lanza {@spell Escudo}."), { text: "Lanza {@spell Escudo arcano}.", count: 1 });
t("conserva el texto propio y el libro", run("{@spell Escudo|su escudo|PHB}").text, "{@spell Escudo arcano|su escudo|PHB}");
t("con el prefijo, el nombre nuevo con el prefijo", run("{@spell SP-Escudo}").text, "{@spell SP-Escudo arcano}");
t("conserva cómo se escribió el tipo", run("{@Spell Escudo}").text, "{@Spell Escudo arcano}");
t("la del otro libro no cambia", run("{@spell Escudo||XPHB} {@spell Escudo (XPHB)}"), { text: "{@spell Escudo||XPHB} {@spell Escudo (XPHB)}", count: 0 });
t("otro tipo no cambia", run("{@creature Escudo}").count, 0);
t("en el código no cambia", run("`{@spell Escudo}`").count, 0);
t("en las propiedades, sí", run("---\nspells: \"{@spell Escudo}\"\n---\n").count, 1);
t("varias en un texto", run("{@spell Escudo} y {@spell escudo}").count, 2);

// La que la encuentra por su propiedad `name` (no por el nombre de la nota) no cambia.
const bossBefore = creatureLookup([{ file: "b", noteNames: ["Jefe goblin", "ST-Jefe goblin"], name: "Goblin Boss", source: "" }]);
const boss: TagRename = {
	kind: "creature",
	before: (n, s) => bossBefore(n, s) === "b",
	oldFull: "ST-Jefe goblin",
	oldShort: "Jefe goblin",
	newFull: "ST-Jefe goblin feroz",
	newShort: "Jefe goblin feroz",
};
t("la que llevaba por su name no cambia", renameTagsInText("{@creature Goblin Boss}", [boss]).count, 0);
t("la que llevaba por el nombre de la nota, sí", renameTagsInText("{@creature Jefe goblin}", [boss]).text, "{@creature Jefe goblin feroz}");

t("fin de las propiedades", frontmatterEnd("---\na: b\n---\ntexto"), 13);
t("sin propiedades: 0", frontmatterEnd("texto"), 0);
