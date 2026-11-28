import { derive } from "../statblock/compute";
import { readStatblock } from "../statblock/data";

/**
 * Combatientes vinculados a un statblock (1.5, §11, sin DOM). Al añadirlos, el statblock da los PG medios y
 * el modificador de iniciativa (la iniciativa se tira); la CA no (decidido el 2026-11-27).
 */

/** Lo que da un statblock a un combatiente al añadirlo. */
export interface StatblockStats {
	/** El nombre de la criatura (`name`, o el de la nota sin prefijo ni sufijo). */
	name: string;
	/** PG medios (los escritos o la media de la fórmula), si son un número. */
	hp?: number;
	/** Modificador de iniciativa, si es un número. */
	initiative?: number;
}

export function statblockStats(fm: Record<string, unknown>, fallbackName: string): StatblockStats {
	const sb = readStatblock(fm, fallbackName);
	const d = derive(sb, sb.all_skills);
	return {
		name: sb.name,
		...(typeof d.hp === "number" ? { hp: d.hp } : {}),
		...(typeof d.initiative === "number" ? { initiative: d.initiative } : {}),
	};
}

/**
 * La iniciativa del alta (para `parseInitiative`): lo escrito; vacío y con un modificador del statblock,
 * 1d20 más el modificador. Negativo como «d20-1», porque «-1» se lee como un número fijo.
 */
export function initiativeInput(typed: string, mod: number | undefined): string {
	if (typed.trim() || mod === undefined) return typed;
	return mod >= 0 ? `+${mod}` : `d20${mod}`;
}

/** «+3», «−1»: el modificador para mostrarlo en el campo de iniciativa. */
export function signedMod(mod: number): string {
	return mod >= 0 ? `+${mod}` : `−${-mod}`;
}
