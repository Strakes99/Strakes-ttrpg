// 1.6, paso 8: arreglos de la revisión del código (notas escritas a mano y el bonificador alternativo).
import { readAttackRoll, readStatblock } from "../src/statblock/data";
import { cleanDraft, convertDraft } from "../src/statblock/notes";
import { t } from "./helpers";

{
	const draft: Record<string, unknown> = { spellcasting: [{ name: "Spellcasting", at_will: "Mage Hand", per_day: [{ uses: 1, spells: ["Fly"] }] }] };
	const keys = convertDraft(draft);
	t("un conjuro suelto en «at_will» no se pierde", (draft.spellcasting as Record<string, unknown>[])[0].per_day, [
		{ recovery: ["will"], spells: ["Mage Hand"] },
		{ uses: 1, spells: ["Fly"] },
	]);
	t("y lo gastado de las demás listas baja una posición", keys.get("spellcasting.0.per_day.0"), "spellcasting.0.per_day.1");
}
{
	const alt = readAttackRoll({ ability: "str", to_hit_alt: { text: "with shillelagh", magic: 1 } })?.to_hit_alt;
	t("bonificador alternativo sin característica propia: se dibuja (con la del ataque; «Mágico», ya como «Extra», 11c.3h2)", alt, { proficient: true, adjust: 1, text: "with shillelagh" });
	t("vacío, ninguno", readAttackRoll({ ability: "str", to_hit_alt: {} })?.to_hit_alt, undefined);
}
{
	const draft: Record<string, unknown> = {
		save_proficiencies: ["Dex", "wis"],
		skill_proficiencies: { Perception: "Proficient" },
		skills: { Stealth: 6 },
		tools: ["Thieves' Tools", { name: "Lute" }],
		actions: { name: "Bite", text: "Ñam." },
		entries: [{ name: "Claw", kind: "Actions" }, { name: "Keen Smell" }],
	};
	convertDraft(draft);
	t("salvaciones y habilidades escritas con mayúsculas, en minúsculas", [draft.save_proficiencies, draft.skill_proficiencies, draft.skills], [["dex", "wis"], { perception: "proficient" }, { stealth: 6 }]);
	t("herramientas escritas como texto, con su nombre", draft.tools, [{ name: "Thieves' Tools" }, { name: "Lute" }]);
	t("una sección de antes con un solo objeto pasa a las entradas; la sección, en minúsculas", draft.entries, [
		{ name: "Claw", kind: "actions" },
		{ name: "Keen Smell" },
		{ kind: "actions", name: "Bite", text: "Ñam." },
	]);
}
{
	// Lo gastado va por posición: un vacío con otros detrás queda como {} (el statblock no lo dibuja); los del final, no.
	const clean = cleanDraft({
		entries: [{ name: "A" }, { name: "", text: "" }, { name: "B" }, { name: "" }],
		spellcasting: [{ name: "" }, { name: "Magia", per_day: [{ spells: [] }, { uses: 1, spells: ["Fly"] }, { spells: [] }] }],
	});
	t("vacíos con otros detrás: {}; los del final, fuera", [clean.entries, clean.spellcasting], [
		[{ name: "A" }, {}, { name: "B" }],
		[{}, { name: "Magia", per_day: [{}, { uses: 1, spells: ["Fly"] }] }],
	]);
	t("todo vacío: la propiedad no se escribe", cleanDraft({ entries: [{ name: "" }] }).entries, undefined);
	const sb = readStatblock({ statblock: "dnd5e-2024", spellcasting: clean.spellcasting, entries: clean.entries }, "X");
	t("el statblock no dibuja los vacíos y los demás conservan su posición", [sb.spellcasting.map((b) => b.index), sb.entries.map((e) => [e.name, e.index])], [[1], [["A", 0], ["B", 2]]]);
}
