import type { App, TFile } from "obsidian";

/**
 * Preparar conjuros y elegir opciones de clase desde la hoja (1.10, paso 9a, pedido al probarlo): con clic derecho en un
 * conjuro de un nivel o en una opción de clase. A diferencia de lo gastado (`uses.ts`, en el bloque de la nota), lo
 * preparado y lo elegido son de las propiedades: se cambian ahí, como en el formulario.
 */

/** Dónde está en la nota lo que se prepara o elige: posiciones en sus listas (`spellcasting`, `levels`, `spells`…). */
export type MarkRef =
	| { kind: "spell"; block: number; level: number; spell: number }
	| { kind: "option"; list: string; entry: number; option: number }
	/** La «Maestría» de un ataque (1.10, paso 11b; desde el 11c.3h2, «Preparada»): su `attack.mastery_ready`. */
	| { kind: "mastery"; list: string; entry: number };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
/** El elemento `i` de una lista (un objeto suelto cuenta como lista de uno, como al leerla). */
const at = (v: unknown, i: number): unknown => (Array.isArray(v) ? v[i] : i === 0 ? v : undefined);

/**
 * Cambia lo preparado de un conjuro o lo elegido de una opción en las propiedades `fm`. Un conjuro preparado pasa a ser
 * `{ spell, prepared: true }` y, al quitarlo, vuelve a ser su texto si no lleva nada más; uno siempre preparado no se toca.
 * Devuelve si cambió algo.
 */
export function setMark(fm: Obj, ref: MarkRef, on: boolean): boolean {
	if (ref.kind === "mastery") {
		const entry = at(fm[ref.list], ref.entry);
		const attack = isObj(entry) ? entry.attack : undefined;
		if (!isObj(attack) || (attack.mastery_ready === true) === on) return false;
		if (on) attack.mastery_ready = true;
		else delete attack.mastery_ready;
		return true;
	}
	if (ref.kind === "option") {
		const options = at(fm[ref.list], ref.entry);
		const items = isObj(options) && isObj(options.options) ? options.options.items : undefined;
		const x = at(items, ref.option);
		if (!isObj(x) || (x.chosen === true) === on) return false;
		if (on) x.chosen = true;
		else delete x.chosen;
		return true;
	}
	const block = at(fm.spellcasting, ref.block);
	const level = isObj(block) ? at(block.levels, ref.level) : undefined;
	if (!isObj(level)) return false;
	if (!Array.isArray(level.spells)) level.spells = level.spells === undefined || level.spells === null ? [] : [level.spells];
	const spells = level.spells as unknown[];
	const x = spells[ref.spell];
	if (typeof x === "string" && x.trim()) {
		if (!on) return false;
		spells[ref.spell] = { spell: x, prepared: true };
		return true;
	}
	if (!isObj(x) || x.always === true || (x.prepared === true) === on) return false;
	if (on) x.prepared = true;
	else {
		delete x.prepared;
		if (Object.keys(x).length === 1 && typeof x.spell === "string") spells[ref.spell] = x.spell;
	}
	return true;
}

/** Lo mismo en la nota: con `processFrontMatter`, que redibuja la hoja al cambiar sus propiedades. */
export async function saveMark(app: App, file: TFile, ref: MarkRef, on: boolean): Promise<void> {
	await app.fileManager.processFrontMatter(file, (fm: Obj) => void setMark(fm, ref, on));
}
