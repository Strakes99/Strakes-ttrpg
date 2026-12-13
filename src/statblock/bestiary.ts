import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { ensureFolder, freeNotePath } from "./notes";

/**
 * Una Base de Obsidian (archivo `.base`) con una tabla de todas las notas que tienen una propiedad: la de bestiario
 * (`statblock`) y, desde la 1.8 (paso 7), la de conjuros (`spell`, `spells/base.ts`).
 * - `formulas`: nombre → expresión (sin comillas simples: van entre ellas en el YAML).
 * - `columns`: clave (`file.name`, `note.x` o `formula.x`) y su nombre, en el idioma de la interfaz al crearla.
 * - `sort`: las columnas por las que se ordena, de menor a mayor.
 * - Sintaxis comprobada con la ayuda de Obsidian (Bases, «Syntax» y «Functions») y con las Bases que el propio
 *   Obsidian guarda (`sort` con `property` y `direction`).
 */
export interface BaseSpec {
	property: string;
	/** Más filtros, además de tener la propiedad (1.10, paso 3: con o sin `pc`). */
	filters?: string[];
	formulas: Record<string, string>;
	columns: [string, string][];
	viewName: string;
	sort: string[];
}

export function baseYaml(spec: BaseSpec): string {
	const q = (s: string) => JSON.stringify(s);
	return [
		"filters:",
		"  and:",
		`    - file.hasProperty(${q(spec.property)})`,
		...(spec.filters ?? []).map((f) => `    - '${f}'`),
		"formulas:",
		...Object.entries(spec.formulas).map(([name, f]) => `  ${name}: '${f}'`),
		"properties:",
		...spec.columns.flatMap(([key, name]) => [`  ${key}:`, `    displayName: ${q(name)}`]),
		"views:",
		"  - type: table",
		`    name: ${q(spec.viewName)}`,
		"    order:",
		...spec.columns.map(([key]) => `      - ${key.replace(/^note\./, "")}`),
		"    sort:",
		...spec.sort.flatMap((property) => [`      - property: ${property}`, "        direction: ASC"]),
		"",
	].join("\n");
}

/** Crea la Base en esa carpeta (sin sobrescribir: «Bestiario 2») y la abre. */
export async function createBase(plugin: StrakesTTRPG, folderPath: string, fileName: string, yaml: string): Promise<void> {
	const folder = await ensureFolder(plugin, folderPath);
	const path = freeNotePath(plugin, folder, fileName, "base");
	const file = await plugin.app.vault.create(path, yaml);
	await plugin.app.workspace.getLeaf("tab").openFile(file);
}

/**
 * «Base de bestiario» (1.4, paso 8; decidido el 2026-11-25): todas las notas de statblock (las que tienen la propiedad
 * `statblock`, estén en la carpeta que estén).
 *
 * - Columnas: nombre (la nota), VD, VD como número, tipo, tamaño, alineamiento, hábitat y fuente.
 * - El VD se guarda como texto («1/2», «10»): ordenado como texto, «10» iría antes que «2». La fórmula
 *   `cr_number` lo pasa a número («1/2» → 0,5) y la tabla se ordena por ella.
 * - Los valores salen como están en las propiedades (en inglés: «medium», «beast»): las Bases no pueden
 *   traducirlos. Los nombres de las columnas, en el idioma de la interfaz al crearla.
 */
export function bestiaryBaseYaml(): string {
	const cr = "cr.toString()";
	return baseYaml({
		property: "statblock",
		// Sin los PJ (1.10, paso 3; tienen su Base).
		filters: ["if(pc, false, true)"],
		formulas: { cr_number: `if(cr, if(${cr}.contains("/"), number(${cr}.split("/")[0]) / number(${cr}.split("/")[1]), number(cr)))` },
		columns: [
			["file.name", T("bestiary.name")],
			["note.cr", T("bestiary.cr")],
			["formula.cr_number", T("bestiary.crNumber")],
			["note.type", T("bestiary.type")],
			["note.size", T("bestiary.size")],
			["note.alignment", T("bestiary.alignment")],
			["note.habitat", T("bestiary.habitat")],
			["note.source", T("bestiary.source")],
		],
		viewName: T("bestiary.fileName"),
		sort: ["formula.cr_number", "file.name"],
	});
}

/** Una pasiva (1.10, paso 3): 10 + la habilidad escrita o, si no, el modificador más el BC por la competencia (×2 la pericia). */
function passiveFormula(skill: string, ability: string): string {
	const prof = `if(skill_proficiencies && skill_proficiencies.${skill} == "expertise", 2, if(skill_proficiencies && skill_proficiencies.${skill} == "proficient", 1, 0))`;
	return `if(skills && skills.${skill}, 10 + number(skills.${skill}), if(${ability}, 10 + ((number(${ability}) - 10) / 2).floor() + ${prof} * formula.pb, ""))`;
}

/**
 * «Base de personajes» (1.10, paso 3; maqueta 7): las notas de statblock con `pc`. Las Bases solo leen las propiedades: el
 * nivel (el `cr` escrito o la suma de las clases), el BC (el escrito o el del nivel) y las pasivas salen de fórmulas; la CA
 * calculada con el equipo, no (solo la escrita).
 */
export const PC_BASE_FORMULAS: Record<string, string> = {
	classes: 'if(classes, list(classes).map(value.class + if(value.level, " " + value.level, "")).join(" / "), "")',
	level: 'if(cr, number(cr), if(classes, list(classes).map(if(value.level, number(value.level), 0)).reduce(acc + value, 0), ""))',
	pb: 'if(pb, number(pb), if(formula.level, 2 + ((number(formula.level) - 1) / 4).floor(), 0))',
	passive_perception: `if(passive_perception, number(passive_perception), ${passiveFormula("perception", "wis")})`,
	passive_insight: passiveFormula("insight", "wis"),
	passive_investigation: passiveFormula("investigation", "int"),
};

export function pcBaseYaml(): string {
	return baseYaml({
		property: "statblock",
		filters: ["if(pc, true, false)"],
		formulas: PC_BASE_FORMULAS,
		columns: [
			["file.name", T("pcBase.name")],
			["formula.classes", T("pcBase.classes")],
			["formula.level", T("pcBase.level")],
			["note.species", T("pcBase.species")],
			["note.ac", T("pcBase.ac")],
			["note.hp", T("pcBase.hp")],
			["formula.passive_perception", T("pcBase.passivePerception")],
			["formula.passive_insight", T("pcBase.passiveInsight")],
			["formula.passive_investigation", T("pcBase.passiveInvestigation")],
			["note.languages", T("pcBase.languages")],
		],
		viewName: T("pcBase.fileName"),
		sort: ["file.name"],
	});
}

/** Botón de los ajustes: crea la Base de personajes en su carpeta y la abre. */
export async function createPcBase(plugin: StrakesTTRPG): Promise<void> {
	await createBase(plugin, plugin.settings.pcFolder, T("pcBase.fileName"), pcBaseYaml());
}

/** Botón de los ajustes: crea la Base en la carpeta de statblocks y la abre. */
export async function createBestiaryBase(plugin: StrakesTTRPG): Promise<void> {
	await createBase(plugin, plugin.settings.statblockFolder, T("bestiary.fileName"), bestiaryBaseYaml());
}
