// Marcas rotas para Broken Link Repair (1.9): links/brokenTags.ts y la reescritura de links/renameTags.ts.
import { brokenTagsOfNote, groupBrokenTags } from "../src/links/brokenTags";
import { tagOccurrences, tagUses } from "../src/links/linkSuggest";
import { retargetTagsInText } from "../src/links/renameTags";
import { t } from "./helpers";

/** Solo existe el conjuro Bola de Fuego. */
const found = (use: { kind: string; name: string }) => use.kind === "spell" && use.name.toLowerCase() === "bola de fuego";

const note = "---\nspells:\n  - \"{@spell Bola Fuego}\"\n---\nLanza {@spell Bola de Fuego}.\nY {@spell Bola Fuego|su bola}, `{@spell Otra}` y {@weapon Daga}.\n";
const props = { spells: ["{@spell Bola Fuego}"], other: { text: "{@creature Trasgo||MM}" }, level: 3 };
const broken = brokenTagsOfNote(note, props, found);

t("las del texto llevan su posición en la nota entera", broken.filter((b) => b.position).map((b) => [b.raw, note.slice(b.position?.start, b.position?.end), b.position?.line]), [
	["{@spell Bola Fuego|su bola}", "{@spell Bola Fuego|su bola}", 5],
]);
t("las de las propiedades llevan la propiedad de arriba", broken.filter((b) => b.property).map((b) => [b.kind, b.name, b.source ?? "", b.property]), [
	["spell", "Bola Fuego", "", "spells"],
	["creature", "Trasgo", "MM", "other"],
]);
t("sin las propiedades leídas, se leen del texto", brokenTagsOfNote(note, null, found).map((b) => [b.raw, b.position?.line]), [
	["{@spell Bola Fuego}", 2],
	["{@spell Bola Fuego|su bola}", 5],
]);
t("una nota sin marcas rotas", brokenTagsOfNote("Lanza {@spell Bola de Fuego}.", null, found), []);
t("tagUses da lo mismo que antes", tagUses("{@spell A||PHB} `{@spell B}` {@armor C}"), [{ kind: "spell", name: "A", source: "PHB" }]);
t("tagOccurrences salta la que se está escribiendo", tagOccurrences("{@spell A} {@spell B}", [0, 5]).map((o) => o.raw), ["{@spell B}"]);

const groups = groupBrokenTags([
	{ kind: "spell", name: "Bola fuego", raw: "{@spell Bola fuego}", path: "a.md" },
	{ kind: "spell", name: "Bola Fuego", raw: "{@spell Bola Fuego}", path: "a.md" },
	{ kind: "spell", name: "Bola Fuego", raw: "{@spell Bola Fuego}", path: "b.md" },
	{ kind: "creature", name: "Bola Fuego", raw: "{@creature Bola Fuego}", path: "b.md" },
]);
t("agrupa por tipo y nombre, con la forma más usada", groups.map((g) => [g.kind, g.name, g.tags.length]), [
	["spell", "Bola Fuego", 3],
	["creature", "Bola Fuego", 1],
]);

const raws = new Set(["{@spell Bola Fuego}", "{@Spell Bola Fuego|su bola|PHB}"]);
const fix = (text: string, keepText = false, source?: string) => retargetTagsInText(text, { raws, name: "Bola de Fuego", ...(source ? { source } : {}), keepText });
t("la marca pasa al nombre nuevo", fix("Lanza {@spell Bola Fuego}."), { text: "Lanza {@spell Bola de Fuego}.", count: 1 });
t("conserva el nombre roto como texto", fix("{@spell Bola Fuego}", true).text, "{@spell Bola de Fuego|Bola Fuego}");
t("el texto propio se queda y el libro del roto se quita", fix("{@Spell Bola Fuego|su bola|PHB}", true).text, "{@Spell Bola de Fuego|su bola}");
t("con dos notas iguales, el libro del destino", fix("{@spell Bola Fuego}", false, "XPHB").text, "{@spell Bola de Fuego||XPHB}");
t("con el libro y el texto", fix("{@spell Bola Fuego}", true, "XPHB").text, "{@spell Bola de Fuego|Bola Fuego|XPHB}");
t("las demás marcas no cambian", fix("{@spell Bola fuego} {@creature Bola Fuego} `{@spell Bola Fuego}`").count, 0);
