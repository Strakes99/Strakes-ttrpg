import { App, MarkdownView, TFile } from "obsidian";
import { ENTRY_SECTIONS, STATBLOCK_BLOCK, Statblock } from "./data";
import type { Recovery } from "./recovery";

/**
 * Casillas de usos de los statblocks (1.4, paso 4): usos al día o por descanso, recargas (una casilla:
 * «gastada»), listas de conjuros al día, espacios de conjuro, bloques de conjuros con usos propios y usos
 * de acción legendaria.
 *
 * **Lo gastado se guarda como texto dentro del bloque ` ```strakes-statblock``` ` de la nota**, no en sus
 * propiedades (decisión del desarrollador, 2026-11-24, como las casillas de ITS, que solo son texto de la
 * nota): una línea por casilla con algo gastado, `clave: n`, y el bloque vacío si no hay nada. Así las
 * propiedades (y las Bases) solo tienen la criatura. Cada combatiente del tracker lleva el suyo, salvo los PJ y las criaturas
 * con «Nombre propio» (la primera de sus copias): comparten este (`initiative/noteUses.ts`; 1.10, paso 12a).
 *
 * Claves (\`useKey\`): `entries.3` (lista e índice de la entrada en la nota; en las notas de antes de la
 * 1.6, la lista de su sección: `traits.3`), `spellcasting.0`
 * (el bloque), `spellcasting.0.per_day.1` (una lista al día; en «cada uno», `…per_day.1/Fireball`) y
 * `spellcasting.0.levels.2` (un nivel). De un PJ (1.10, paso 4): `hit_dice.1` (los dados de golpe de la clase 1 de la lista),
 * `inspiration`, `death_saves.success` y `death_saves.failure`. Un contador de una entrada (1.10, paso 7): `entries.3.counters.0`; una opción de clase con usos (paso 8): `entries.3.options.items.2`.
 *
 * Los índices son posiciones en las listas de la nota: al mover o quitar algo en el formulario,
 * `remapUsed` cambia las claves para que lo gastado siga a su entrada. Deshacer y rehacer lo devuelven a como estaba
 * (1.10, paso 11c.3c, F21): `remapUsed` dice qué se movió, y el formulario lo guarda con cada paso (`replayUsed`).
 */

/** Dónde está una casilla (para su clave). */
export type UseRef =
	| { kind: "block"; block: number }
	| { kind: "entry"; list: string; index: number }
	| { kind: "counter"; list: string; index: number; counter: number }
	| { kind: "option"; list: string; index: number; option: number }
	| { kind: "perDay"; block: number; index: number; spell?: string }
	| { kind: "level"; block: number; index: number }
	| { kind: "hitDice"; index: number }
	| { kind: "inspiration" }
	| { kind: "deathSaves"; failure: boolean };

export function useKey(ref: UseRef): string {
	switch (ref.kind) {
		case "entry":
			return `${ref.list}.${ref.index}`;
		case "counter":
			return `${ref.list}.${ref.index}.counters.${ref.counter}`;
		case "option":
			return `${ref.list}.${ref.index}.options.items.${ref.option}`;
		case "block":
			return `spellcasting.${ref.block}`;
		case "perDay":
			return `spellcasting.${ref.block}.per_day.${ref.index}${ref.spell !== undefined ? `/${ref.spell}` : ""}`;
		case "level":
			return `spellcasting.${ref.block}.levels.${ref.index}`;
		case "hitDice":
			return `hit_dice.${ref.index}`;
		case "inspiration":
			return "inspiration";
		case "deathSaves":
			return ref.failure ? "death_saves.failure" : "death_saves.success";
	}
}

/** La casilla de una clave (lo contrario de `useKey`); null si no es de ninguna. */
export function useRef(key: string): UseRef | null {
	const m = /^(\w+)\.(\d+)(?:\.(counters|options\.items|per_day|levels)\.(\d+)(?:\/(.+))?)?$/.exec(key);
	if (!m) return key === "inspiration" ? { kind: "inspiration" } : key.startsWith("death_saves.") ? { kind: "deathSaves", failure: key.endsWith("failure") } : null;
	const [, list, i, inner, j, spell] = m;
	const index = Number(i);
	if (list === "hit_dice") return { kind: "hitDice", index };
	if (list === "spellcasting") {
		if (inner === "per_day") return { kind: "perDay", block: index, index: Number(j), ...(spell !== undefined ? { spell } : {}) };
		return inner === "levels" ? { kind: "level", block: index, index: Number(j) } : { kind: "block", block: index };
	}
	if (inner === "counters") return { kind: "counter", list, index, counter: Number(j) };
	return inner ? { kind: "option", list, index, option: Number(j) } : { kind: "entry", list, index };
}

/**
 * Los PG de un PJ o una criatura con «Nombre propio», con lo gastado en el mismo bloque (1.10, paso 12a): actuales (pueden
 * ser 0 o menos), temporales y el máximo, este solo si no es el de su ficha.
 */
export const HP_KEYS = { current: "hp", temp: "hp_temp", max: "hp_max" } as const;
export const isHpKey = (key: string): boolean => key === HP_KEYS.current || key === HP_KEYS.temp || key === HP_KEYS.max;
/** ¿Se escribe? Lo que está a 0 no, salvo los PG actuales. */
const written = (key: string, n: number): boolean => n > 0 || key === HP_KEYS.current;

/** Los PG guardados en el bloque; undefined, si no hay. */
export function savedHp(used: ReadonlyMap<string, number>): { current: number | null; temp: number | null; max: number | null } | undefined {
	const [current, temp, max] = [HP_KEYS.current, HP_KEYS.temp, HP_KEYS.max].map((k) => used.get(k) ?? null);
	return current === null && temp === null && max === null ? undefined : { current, temp, max };
}

/** Lo gastado escrito en el bloque: `clave: n` por línea (lo que no tenga esa forma se ignora). */
export function parseUsed(body: string): Map<string, number> {
	const out = new Map<string, number>();
	for (const line of body.split("\n")) {
		const i = line.lastIndexOf(":");
		if (i <= 0) continue;
		const value = line.slice(i + 1).trim();
		const key = line.slice(0, i).trim();
		const n = Number(value);
		if (value && Number.isInteger(n) && written(key, n)) out.set(key, n);
	}
	return out;
}

export function serializeUsed(used: Map<string, number>): string {
	return [...used]
		.filter(([k, n]) => written(k, n))
		.map(([k, n]) => `${k}: ${n}`)
		.join("\n");
}

/** Qué pasa con cada índice de una lista al moverla o quitar algo: el índice nuevo, o `null` si se quitó. */
export type IndexMove = (index: number) => number | null;

/** Mover el elemento `i` a `to` (una posición arriba o abajo: los dos se intercambian). */
export function swapMove(i: number, to: number): IndexMove {
	return (x) => (x === i ? to : x === to ? i : x);
}

/** Quitar el elemento `i`: los de detrás suben una posición. */
export function removeMove(i: number): IndexMove {
	return (x) => (x === i ? null : x > i ? x - 1 : x);
}

/**
 * Las claves de lo gastado tras mover o quitar algo en la lista `list` (`traits`, `spellcasting`,
 * `spellcasting.0.per_day`…): cambia el índice que va justo detrás de `list.` (y con él lo que cuelga de
 * ese elemento, p. ej. `spellcasting.1.levels.2` al mover el bloque 1) y quita lo del elemento quitado. `spell`: solo lo de
 * ese conjuro («cada uno»), al pasarlo a otra lista al día (1.11, punto 5.10).
 */
export function remapListKeys(used: Map<string, number>, list: string, move: IndexMove, spell?: string): Map<string, number> {
	const re = new RegExp(`^${list.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.(\\d+)(?=$|[./])`);
	const out = new Map<string, number>();
	for (const [key, n] of used) {
		const m = re.exec(key);
		if (!m || (spell !== undefined && key.slice(m[0].length) !== `/${spell}`)) {
			out.set(key, n);
			continue;
		}
		const to = move(Number(m[1]));
		if (to !== null) out.set(`${list}.${to}${key.slice(m[0].length)}`, n);
	}
	return out;
}

/** ¿Es por ronda la casilla? (entrada o bloque de conjuros por ronda; 1.5). */
export function isPerRound(sb: Statblock, ref: UseRef): boolean {
	// Desde la 1.10, paso 7b: con la condición «Por ronda» en su recuperación.
	const round = (row?: { recovery: Recovery[] }) => !!row?.recovery.some((r) => "rest" in r && r.rest === "round");
	if (ref.kind === "entry") {
		const e = sb.entries.find((x) => x.list === ref.list && x.index === ref.index);
		// La introducción de las acciones legendarias sin recuperación: por ronda (F9, paso 11c.3h; lo del libro).
		return round(e) || (!!e?.intro && e.kind === "legendary_actions" && !e.recovery.length);
	}
	if (ref.kind === "counter") return round(sb.entries.find((e) => e.list === ref.list && e.index === ref.index)?.counters?.find((c) => c.index === ref.counter));
	if (ref.kind === "option") return round(sb.entries.find((e) => e.list === ref.list && e.index === ref.index)?.options?.items.find((o) => o.index === ref.option));
	if (ref.kind === "hitDice" || ref.kind === "inspiration" || ref.kind === "deathSaves") return false;
	// Desde el paso 7a de la 1.6, también las listas y los niveles de conjuros.
	const block = sb.spellcasting.find((b) => b.index === ref.block);
	if (ref.kind === "block") return round(block);
	if (ref.kind === "perDay") return round(block?.per_day.find((p) => p.index === ref.index));
	if (ref.kind === "level") return round(block?.levels.find((l) => l.index === ref.index));
	return false;
}

/** Pone en el statblock leído de las propiedades lo gastado del bloque. */
export function applyUsed(sb: Statblock, used: Map<string, number>): void {
	sb.pc_used = {
		hitDice: Object.fromEntries(sb.classes.map((c) => [c.index, used.get(useKey({ kind: "hitDice", index: c.index })) ?? 0])),
		inspiration: used.get("inspiration") ?? 0,
		successes: used.get(useKey({ kind: "deathSaves", failure: false })) ?? 0,
		failures: used.get(useKey({ kind: "deathSaves", failure: true })) ?? 0,
	};
	for (const e of sb.entries) {
		e.used = used.get(useKey({ kind: "entry", list: e.list, index: e.index })) ?? 0;
		for (const c of e.counters ?? []) c.used = used.get(useKey({ kind: "counter", list: e.list, index: e.index, counter: c.index })) ?? 0;
		for (const o of e.options?.items ?? []) o.used = used.get(useKey({ kind: "option", list: e.list, index: e.index, option: o.index })) ?? 0;
	}
	for (const b of sb.spellcasting) {
		b.used = used.get(useKey({ kind: "block", block: b.index })) ?? 0;
		for (const p of b.per_day) {
			const key = useKey({ kind: "perDay", block: b.index, index: p.index });
			p.used = used.get(key) ?? 0;
			p.usedEach = {};
			for (const [k, n] of used) if (k.startsWith(`${key}/`)) p.usedEach[k.slice(key.length + 1)] = n;
		}
		for (const l of b.levels) l.used = used.get(useKey({ kind: "level", block: b.index, index: l.index })) ?? 0;
	}
}

/** El primer bloque ` ```strakes-statblock``` ` de un texto: líneas de apertura y cierre y su contenido. */
export function findStatblockBlock(text: string): { open: number; close: number; body: string } | null {
	const lines = text.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const m = new RegExp(`^\\s*(\`{3,}|~{3,})\\s*${STATBLOCK_BLOCK}\\s*$`).exec(lines[i]);
		if (!m) continue;
		const fence = m[1];
		for (let j = i + 1; j < lines.length; j++) {
			const c = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[j]);
			if (c && c[1][0] === fence[0] && c[1].length >= fence.length) return { open: i, close: j, body: lines.slice(i + 1, j).join("\n") };
		}
		return null;
	}
	return null;
}

/** El texto de la nota con el contenido de su bloque cambiado (o el mismo, si no tiene bloque). */
export function withBlockBody(text: string, change: (body: string) => string): string {
	const block = findStatblockBlock(text);
	if (!block) return text;
	const lines = text.split("\n");
	const body = change(block.body);
	lines.splice(block.open + 1, block.close - block.open - 1, ...(body ? body.split("\n") : []));
	return lines.join("\n");
}

/** Lo gastado de una nota (de su bloque). */
export async function readUsed(app: App, file: TFile): Promise<Map<string, number>> {
	return parseUsed(findStatblockBlock(await app.vault.cachedRead(file))?.body ?? "");
}

/** Cómo estaba lo gastado de una nota antes y después de un cambio (el texto de su bloque). */
interface BlockChange {
	before: string;
	after: string;
}

/** Lo gastado que se movió al mover o quitar algo de la lista `list` (`remapUsed`), para deshacerlo y rehacerlo. */
export interface UsedMove extends BlockChange {
	list: string;
	move: IndexMove;
	/** Solo lo de este conjuro (ver `remapListKeys`). */
	spell?: string;
}

/** Hasta qué posición se busca al darle la vuelta a un movimiento (más que cualquier lista de una nota). */
const MAX_INDEX = 1000;

/** El movimiento contrario: dónde estaba lo que ahora está en cada posición (null, no estaba). */
export function reverseMove(move: IndexMove): IndexMove {
	return (to) => {
		for (let i = 0; i < MAX_INDEX; i++) if (move(i) === to) return i;
		return null;
	};
}

/**
 * Lo gastado de ahora con esos movimientos deshechos (`back`) o hechos otra vez. No vuelve a como estaba entonces: lo que se
 * haya marcado después (casillas, PG) sigue, cada cosa en su entrada (revisión del 14b, F4). Al deshacer, lo que se perdió
 * al quitar algo vuelve con ello.
 */
export function replayMoves(used: Map<string, number>, moves: readonly UsedMove[], back: boolean): Map<string, number> {
	if (!back) return moves.reduce((now, m) => remapListKeys(now, m.list, m.move, m.spell), used);
	return [...moves].reverse().reduce((now, m) => {
		const out = remapListKeys(now, m.list, reverseMove(m.move), m.spell);
		for (const [key, n] of parseUsed(m.before)) if (!remapListKeys(new Map([[key, n]]), m.list, m.move, m.spell).size) out.set(key, n);
		return out;
	}, used);
}

/**
 * Cambia el contenido del bloque de una nota. Si la nota está abierta en modo edición, a través de su editor (solo las
 * líneas del bloque): así Obsidian no la recarga como si la hubieran cambiado por fuera, que la devolvía al principio.
 * Si no, con `vault.process`: en modo lectura, guardar la vista guarda su texto, no el del editor, y lo marcado se
 * perdía (1.10, paso 11c.3c, al probarlo).
 */
async function changeBlock(app: App, file: TFile, apply: (body: string) => string): Promise<BlockChange | null> {
	let out: BlockChange | null = null;
	const change = (body: string) => {
		const after = apply(body);
		out = { before: body, after };
		return after;
	};
	const view = app.workspace
		.getLeavesOfType("markdown")
		.map((l) => l.view)
		.find((v): v is MarkdownView => v instanceof MarkdownView && v.file === file && v.getMode() === "source");
	if (view) {
		const editor = view.editor;
		const block = findStatblockBlock(editor.getValue());
		if (!block) return null;
		const body = change(block.body);
		if (body === block.body) return out;
		// En Live Preview, al cambiar el bloque la vista bajaba unos 1000 px (medido el 2026-12-17). Devolverla en el acto no
		// basta (el editor la mueve después); en el siguiente fotograma, sí, antes de que se pinte.
		const scroll = editor.getScrollInfo();
		editor.replaceRange(body ? `${body}\n` : "", { line: block.open + 1, ch: 0 }, { line: block.close, ch: 0 });
		window.requestAnimationFrame(() => editor.scrollTo(scroll.left, scroll.top));
		// Al disco ya: el formulario escribe las propiedades justo después y eso lee el archivo.
		await view.save();
		return out;
	}
	await app.vault.process(file, (text) => withBlockBody(text, change));
	return out;
}

/**
 * Lo gastado con las claves de antes cambiadas por las nuevas (`convertDraft`: «actions.2» → «entries.5»; desde el
 * paso 7a de la 1.6, «spellcasting.0.per_day.0» → «spellcasting.0.per_day.1», con lo de «cada uno» detrás:
 * «…/Fireball»). Lo de una entrada de antes que ya no existe, fuera; lo demás, igual.
 */
export function renameKeys(used: Map<string, number>, keys: ReadonlyMap<string, string>): Map<string, number> {
	const out = new Map<string, number>();
	for (const [key, n] of used) {
		const slash = key.indexOf("/");
		const base = slash < 0 ? key : key.slice(0, slash);
		const to = keys.get(base);
		const old = /^(\w+)\.\d+$/.exec(base);
		if (to) out.set(`${to}${slash < 0 ? "" : key.slice(slash)}`, n);
		else if (!old || !(ENTRY_SECTIONS as readonly string[]).includes(old[1])) out.set(key, n);
	}
	return out;
}

/** Cambia las claves de lo gastado de la nota a las de ahora (ver `renameKeys`). */
export async function renameUsedKeys(app: App, file: TFile, keys: ReadonlyMap<string, string>): Promise<void> {
	await changeBlock(app, file, (body) => serializeUsed(renameKeys(parseUsed(body), keys)));
}

/** Lo gastado de la nota tras mover o quitar algo en una de sus listas (ver `remapListKeys`). */
export async function remapUsed(app: App, file: TFile, list: string, move: IndexMove, spell?: string): Promise<UsedMove | null> {
	const change = await changeBlock(app, file, (body) => serializeUsed(remapListKeys(parseUsed(body), list, move, spell)));
	return change && { ...change, list, move, ...(spell !== undefined ? { spell } : {}) };
}

/** Deshace (`back`) o rehace esos movimientos en lo gastado de la nota (deshacer y rehacer del formulario; `replayMoves`). */
export async function replayUsed(app: App, file: TFile, moves: readonly UsedMove[], back: boolean): Promise<void> {
	await changeBlock(app, file, (body) => serializeUsed(replayMoves(parseUsed(body), moves, back)));
}

export async function setUsed(app: App, file: TFile, ref: UseRef, used: number): Promise<void> {
	await changeUsed(app, file, new Map([[useKey(ref), Math.round(used)]]));
}

/** Cambia varias casillas (0, sin gastar) o los PG de la nota a la vez (null, fuera); lo demás se queda como esté. */
export async function changeUsed(app: App, file: TFile, changes: ReadonlyMap<string, number | null>): Promise<void> {
	await changeBlock(app, file, (body) => {
		const map = parseUsed(body);
		for (const [key, n] of changes)
			if (n !== null && written(key, n)) map.set(key, n);
			else map.delete(key);
		return serializeUsed(map);
	});
}

/**
 * «Restablecer usos»: vacía el bloque, salvo los PG (los de una hoja sin PG en número no se pueden restablecer: se quedan
 * como estén; revisión del 14b, F2). «Restablecer usos y PG» (1.10, paso 12a): con todos sus PG (`hp`), sin temporales.
 */
export async function resetUses(app: App, file: TFile, hp?: number): Promise<void> {
	await changeBlock(app, file, (body) => serializeUsed(hp !== undefined ? new Map([[HP_KEYS.current, hp]]) : new Map([...parseUsed(body)].filter(([k]) => isHpKey(k)))));
}
