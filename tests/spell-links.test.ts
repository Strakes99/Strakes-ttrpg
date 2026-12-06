// 1.8, paso 6: enlaces a conjuros. Orden de las notas (las de 2024 delante), sugerencias de las listas de los
// statblocks (con su nivel y, si se repite el nombre, su libro), búsqueda por nombre y libro, y cada conjuro de una
// lista dibujado con su marca para que sea un enlace.
import { concentrationSuggestions, creatureLookup, SpellNote, spellNoteOrder, spellSuggestions } from "../src/links/linkResolve";
import { spellEntry } from "../src/statblock/layout";
import { t } from "./helpers";

const note = (file: string, name: string, system: string, source: string, level?: number): SpellNote<string> => ({
	file,
	path: `${file}.md`,
	noteNames: [file.replace(/^SP-/, ""), file],
	name,
	source,
	system,
	...(level === undefined ? {} : { level }),
});

{
	const notes = [
		note("SP-Fireball (PHB'14)", "Fireball", "dnd5e-2014", "PHB", 3),
		note("SP-Fireball", "Fireball", "dnd5e-2024", "XPHB", 3),
		note("SP-Light", "Light", "dnd5e-2024", "XPHB", 0),
		note("SP-Wish", "Wish", "dnd5e-2014", ""),
	];
	const sorted = [...notes].sort(spellNoteOrder);
	t(
		"orden: las de 2024 delante y luego por ruta",
		sorted.map((n) => n.file),
		["SP-Fireball", "SP-Light", "SP-Fireball (PHB'14)", "SP-Wish"],
	);
	t("sugerencias: nivel, truco, libro solo en el repetido, sin nivel sin detalle; por nombre", spellSuggestions(notes, "Truco"), [
		{ value: "{@spell Fireball}", label: "Fireball", detail: "3" },
		{ value: "{@spell Fireball||PHB}", label: "Fireball", detail: "3 · PHB" },
		{ value: "{@spell Light}", label: "Light", detail: "Truco" },
		{ value: "{@spell Wish}", label: "Wish", detail: "" },
	]);
	const find = creatureLookup(sorted);
	t(
		"búsqueda: sin libro, la de 2024; con libro, la de ese libro",
		[find("Fireball"), find("fireball", "PHB"), find("Fireball", "XPHB"), find("Nada")],
		["SP-Fireball", "SP-Fireball (PHB'14)", "SP-Fireball", null],
	);
}

t("lista: con su marca de conjuro, el enlace aparte", spellEntry("{@spell Invisibility} (self only)"), {
	name: "Invisibility",
	link: "{@spell Invisibility}",
	note: " (self only)",
});
t("lista: con libro, la marca entera", spellEntry("{@spell Fireball||PHB}*"), { name: "Fireball", link: "{@spell Fireball||PHB}", note: "*" });
t("lista: sin marca u otra marca, sin enlace", [spellEntry("Mage Hand"), spellEntry("{@creature Goblin}")], [{ name: "Mage Hand" }, { name: "Goblin" }]);

// 1.8, paso 7: el campo Hechizo de la concentración del tracker sugiere los conjuros con concentración, una vez cada
// nombre, con su nivel; se guarda el nombre.
{
	const notes = [
		{ ...note("SP-Bless (PHB'14)", "Bless", "dnd5e-2014", "PHB", 1), concentration: true },
		{ ...note("SP-Bless", "Bless", "dnd5e-2024", "XPHB", 1), concentration: true },
		{ ...note("SP-Guidance", "Guidance", "dnd5e-2024", "XPHB", 0), concentration: true },
		note("SP-Fireball", "Fireball", "dnd5e-2024", "XPHB", 3),
	];
	t("concentración: solo las de concentración, una vez cada nombre, con su nivel", concentrationSuggestions(notes, "Truco"), [
		{ value: "Bless", label: "Bless", detail: "1" },
		{ value: "Guidance", label: "Guidance", detail: "Truco" },
	]);
}
