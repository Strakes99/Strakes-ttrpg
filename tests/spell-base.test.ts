// 1.8, paso 7: Base de conjuros. Filtro, columnas en orden, fórmulas de las columnas compuestas y orden por nivel y
// nombre; la de bestiario sale igual con la función común.
import { SPELL_BASE_FORMULAS, spellBaseYaml } from "../src/spells/base";
import { bestiaryBaseYaml } from "../src/statblock/bestiary";
import { setLocale, t } from "./helpers";

setLocale("en");

{
	const yaml = spellBaseYaml();
	t("Base de conjuros: filtra por la propiedad spell", yaml.includes('    - file.hasProperty("spell")'), true);
	t("Base de conjuros: columnas en orden", yaml.split("    order:\n")[1].split("    sort:")[0].trim().split("\n").map((x) => x.trim().slice(2)), [
		"file.name",
		"level",
		"school",
		"formula.ritual",
		"formula.concentration",
		"formula.time",
		"formula.range",
		"formula.duration",
		"formula.cost",
		"formula.consumed",
		"save",
		"attack",
		"formula.damage",
		"formula.healing",
		"conditions",
		"origin",
		"source",
	]);
	t("Base de conjuros: por nivel y nombre", yaml.split("    sort:\n")[1], "      - property: level\n        direction: ASC\n      - property: file.name\n        direction: ASC\n");
	t("Base de conjuros: las fórmulas, entre comillas simples y sin ellas dentro", Object.entries(SPELL_BASE_FORMULAS).map(([k, f]) => yaml.includes(`  ${k}: '${f}'`) && !f.includes("'")), Object.keys(SPELL_BASE_FORMULAS).map(() => true));
	t("Base de conjuros: nombres de columna en el idioma de la interfaz", yaml.includes('  formula.concentration:\n    displayName: "Conc."') && yaml.includes('    name: "Spells"'), true);
}
t("Base de bestiario: ordenada por el VD como número y el nombre", bestiaryBaseYaml().split("    sort:\n")[1], "      - property: formula.cr_number\n        direction: ASC\n      - property: file.name\n        direction: ASC\n");
