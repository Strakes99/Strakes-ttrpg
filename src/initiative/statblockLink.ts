import { EquipmentCatalog, gearArmorClass } from "../statblock/equipment";
import { derive } from "../statblock/compute";
import { readStatblock, Statblock } from "../statblock/data";
import { damageList, plainTags } from "../statblock/layout";
import { findCondition } from "../links/linkResolve";
import { ConditionCatalog } from "./conditions";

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
	/** Clase de armadura (1.5.1): el número del principio de `ac` («15 (armadura natural)» → 15). */
	ac?: number;
	/** Es la hoja de un PJ (1.10, paso 13). */
	pc?: true;
	/** Un PJ cuya iniciativa entra vacía, para escribir la tirada del jugador (ajuste `pcInitiative`). */
	waits?: true;
}

export function statblockStats(fm: Record<string, unknown>, fallbackName: string, catalog?: EquipmentCatalog): StatblockStats {
	const sb = readStatblock(fm, fallbackName);
	const d = derive(sb);
	// Sin CA escrita, la de las armaduras del equipo (1.7, paso 4), como en el statblock dibujado.
	const ac = sb.ac ?? (catalog ? gearArmorClass(sb, catalog).ac : undefined);
	return {
		name: sb.name,
		...(typeof d.hp === "number" ? { hp: d.hp } : {}),
		...(typeof d.initiative === "number" ? { initiative: d.initiative } : {}),
		...acOf(ac),
		...(sb.pc ? { pc: true as const } : {}),
	};
}

/** El número del principio de la CA de un statblock, si lo hay. */
function acOf(v: unknown): { ac?: number } {
	const n = typeof v === "number" ? v : typeof v === "string" ? parseInt(v.trim(), 10) : NaN;
	return Number.isFinite(n) ? { ac: Math.round(n) } : {};
}

/**
 * La iniciativa del alta (para `parseInitiative`): lo escrito; vacío y con un modificador del statblock,
 * 1d20 más el modificador. Negativo como «d20-1», porque «-1» se lee como un número fijo.
 */
export function initiativeInput(typed: string, mod: number | undefined): string {
	if (typed.trim() || mod === undefined) return typed;
	return mod >= 0 ? `+${mod}` : `d20${mod}`;
}

/** Al añadir un combatiente (1.10, paso 13): lo de `initiativeInput` o, vacía y en un PJ que espera su tirada, `null` (sin iniciativa). */
export function addedInitiative(typed: string, stats: Pick<StatblockStats, "initiative" | "waits"> | null | undefined): string | null {
	return !typed.trim() && stats?.waits ? null : initiativeInput(typed, stats?.initiative);
}

/** «+3», «−1»: el modificador para mostrarlo en el campo de iniciativa. */
export function signedMod(mod: number): string {
	return mod >= 0 ? `+${mod}` : `−${-mod}`;
}

/** «1d20 + 3», la tirada que se hará al cargar. */
export function rollText(mod: number | undefined): string {
	return mod === undefined || mod === 0 ? "1d20" : `1d20 ${mod > 0 ? "+" : "−"} ${Math.abs(mod)}`;
}

// ---------------------------------------------------------------- avisos (1.5, paso 3)

/**
 * ¿Es inmune a la condición? Sus `condition_immunities` se comparan por condición (id o nombre en cualquier
 * idioma, también las personalizadas; `findCondition`), no por texto.
 */
export function isImmuneToCondition(sb: Statblock, condId: string, catalog: ConditionCatalog): boolean {
	return sb.condition_immunities.some((x) => findCondition(x, catalog)?.id === condId);
}

/** Vulnerabilidades, resistencias e inmunidades al daño, en el idioma del contenido (para el aviso al hacer daño). */
export function damageTraits(sb: Statblock): { vulnerable: string[]; resistant: string[]; immune: string[] } {
	return { vulnerable: damageList(sb.vulnerabilities), resistant: damageList(sb.resistances), immune: damageList(sb.immunities) };
}

/**
 * Nombres de las entradas (o bloques de conjuros) de unas casillas, por su clave (`entries.1`, `traits.1`,
 * `spellcasting.0`…), sin repetir. Las que no se encuentran, fuera.
 */
export function useNames(sb: Statblock, keys: string[]): string[] {
	const names: string[] = [];
	for (const key of keys) {
		const entry = /^(\w+)\.(\d+)$/.exec(key);
		let name = "";
		if (entry && entry[1] === "spellcasting") name = sb.spellcasting.find((b) => b.index === Number(entry[2]))?.name ?? "";
		else if (entry) name = sb.entries.find((e) => e.list === entry[1] && e.index === Number(entry[2]))?.name ?? "";
		name = plainTags(name).trim();
		if (name && !names.includes(name)) names.push(name);
	}
	return names;
}
