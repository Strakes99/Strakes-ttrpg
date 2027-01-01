import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { baseYaml, createBase } from "../statblock/bestiary";

/**
 * «Base de conjuros» (1.8, paso 7; maqueta final de conjuros, 9): como la de bestiario, una tabla de todas las notas con
 * la propiedad `spell`, ordenada por nivel y nombre.
 * - Los valores salen como están en las propiedades (en inglés: «evocation», «action»): las Bases no los traducen.
 * - Las columnas compuestas (Tiempo, Alcance, Duración, Daño, Curación) son fórmulas que las resumen: «1 action»,
 *   «60 feet» o «self», «1 minute» o «instant», «8d6 fire», «2d8 + mod». Concentración sale de la duración,
 *   solo si la admite (con tiempo o permanente; 1.10, paso 11c.3a).
 *   `list()` vale para el tiempo, que puede ser uno o una lista de dos.
 * - Curación (1.11): en opciones, como el daño, con su tipo detrás si no cura («5 max + 5»); las notas de antes, una parte suelta.
 * - Ritual, también con una fórmula (prueba del paso 7): la propiedad no se escribe si es falsa y la columna de la
 *   propiedad sale como «—» en las notas que no la tienen; la fórmula da una casilla vacía.
 * - Material requerido (1.11; antes, Coste y Se consume): una casilla marcada si algún material es obligatorio (también los
 *   de las notas de antes, con coste o que se consumen). Solo con el componente M (los materiales se guardan aunque se quite, como en el
 *   formulario y el dibujo; visto por el desarrollador en Protección contra el Bien y el Mal).
 */
/** La tirada de una parte, como en la ficha: «3 × (1d4 + 1)», «10d6 + 40», «1d8 + mod» (1.12, punto 48: faltaban las veces y el bono). */
const ROLL =
	'if(value.count, value.count + " × " + if(value.bonus || value.mod, "(", ""), "") + if(value.dice, value.dice.toString(), "") + ' +
	'if(value.bonus, if(value.bonus > 0, if(value.dice, " + ", ""), if(value.dice, " − ", "−")) + value.bonus.abs(), "") + ' +
	'if(value.mod, if(value.dice || value.bonus, " + mod", "mod"), "") + if(value.count && (value.bonus || value.mod), ")", "")';

export const SPELL_BASE_FORMULAS: Record<string, string> = {
	ritual: "if(ritual, true, false)",
	concentration: 'if(duration, if(duration.concentration && (duration.type == "timed" || duration.type == "permanent"), true, false), false)',
	time: 'if(casting_time, list(casting_time).map(if(value.unit == "special", if(value.text, value.text, value.unit), value.amount + " " + value.unit)).join(" / "), "")',
	range: 'if(range, if(range.type == "distance", range.amount + " " + range.unit, if(range.text, range.text, range.type)), "")',
	duration: 'if(duration, if(duration.type == "timed", duration.amount + " " + duration.unit, if(duration.text, duration.text, duration.type)), "")',
	damage: `if(damage, damage.map(value.parts.map(${ROLL} + if(value.type, if(value.dice || value.bonus || value.mod, " ", "") + list(value.type).join(" or "), "")).join(" + ")).join(" / "), "")`,
	healing: `if(healing, list(healing).map(if(value.parts, value.parts.map(${ROLL} + if(value.type, " " + value.type, "")).join(" + "), ${ROLL})).join(" / "), "")`,
	required: 'if(materials && components && list(components).join(" ").lower().contains("m"), list(materials).filter(value.required || value.cost || value.consumed).length > 0, false)',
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
			["formula.required", T("spellBase.required")],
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
