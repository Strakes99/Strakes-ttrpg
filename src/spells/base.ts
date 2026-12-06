import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { baseYaml, createBase } from "../statblock/bestiary";

/**
 * «Base de conjuros» (1.8, paso 7; maqueta final de conjuros, 9): como la de bestiario, una tabla de todas las notas con
 * la propiedad `spell`, ordenada por nivel y nombre.
 * - Los valores salen como están en las propiedades (en inglés: «evocation», «action»): las Bases no los traducen.
 * - Las columnas compuestas (Tiempo, Alcance, Duración, Daño, Curación) son fórmulas que las resumen: «1 action»,
 *   «60 feet» o «self», «1 minute» o «instant», «8d6 fire», «2d8 + mod». Concentración sale de la duración.
 *   `list()` vale para el tiempo, que puede ser uno o una lista de dos.
 * - Ritual, también con una fórmula (prueba del paso 7): la propiedad no se escribe si es falsa y la columna de la
 *   propiedad sale como «—» en las notas que no la tienen; la fórmula da una casilla vacía.
 */
export const SPELL_BASE_FORMULAS: Record<string, string> = {
	ritual: "if(ritual, true, false)",
	concentration: "if(duration, if(duration.concentration, true, false), false)",
	time: 'if(casting_time, list(casting_time).map(value.amount + " " + value.unit).join(" / "), "")',
	range: 'if(range, if(range.type == "distance", range.amount + " " + range.unit, range.type), "")',
	duration: 'if(duration, if(duration.type == "timed", duration.amount + " " + duration.unit, duration.type), "")',
	damage: 'if(damage, damage.map(value.parts.map(if(value.dice, value.dice + " ", "") + value.type).join(" + ")).join(" / "), "")',
	healing: 'if(healing, if(healing.dice, healing.dice.toString(), "") + if(healing.mod, " + mod", ""), "")',
};

export function spellBaseYaml(): string {
	return baseYaml({
		property: "spell",
		formulas: SPELL_BASE_FORMULAS,
		columns: [
			["file.name", T("spellBase.name")],
			["note.level", T("spellBase.level")],
			["note.school", T("spellBase.school")],
			["formula.ritual", T("spellBase.ritual")],
			["formula.concentration", T("spellBase.concentration")],
			["formula.time", T("spellBase.time")],
			["formula.range", T("spellBase.range")],
			["formula.duration", T("spellBase.duration")],
			["note.save", T("spellBase.save")],
			["note.attack", T("spellBase.attack")],
			["formula.damage", T("spellBase.damage")],
			["formula.healing", T("spellBase.healing")],
			["note.conditions", T("spellBase.conditions")],
			["note.origin", T("spellBase.origin")],
			["note.source", T("spellBase.source")],
		],
		viewName: T("spellBase.fileName"),
		sort: ["level", "file.name"],
	});
}

/** Botón de los ajustes y comando: crea la Base en la carpeta de conjuros (sin sobrescribir) y la abre. */
export async function createSpellBase(plugin: StrakesTTRPG): Promise<void> {
	await createBase(plugin, plugin.settings.spellFolder, T("spellBase.fileName"), spellBaseYaml());
}
