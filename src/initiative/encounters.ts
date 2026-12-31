import { normalizePath } from "obsidian";
import type StrakesTTRPG from "../main";
import { CombatState, Combatant, ConditionEntry, Encounter, EncounterColumns, EncounterGroupIgnore, EncounterLoadOptions, EncounterLoadSettings, EncounterMarks, EncounterSaveOptions, Portrait, uid } from "../types";
import { splitName } from "./portrait";
import { renameLinks } from "./linkData";
import { lastNumber, parseInitiative } from "./tracker";
import { initiativeInput } from "./statblockLink";

/**
 * Encuentros guardados (1.5, paso 7): un JSON por encuentro en `<carpeta del plugin>/encounters/`. Sirven para
 * preparar un combate y para guardar el estado de uno, con opciones abiertas (no hay «modos»): el encuentro guarda
 * todo, con **marcas** de qué columnas se cargan por defecto (decidido por el desarrollador el 2026-11-28: lo
 * desmarcado se conserva); lo que no se carga se completa al cargar (PG medios del statblock, iniciativa tirada,
 * retrato recordado). Aquí, los archivos y la lógica de guardar y cargar (sin interfaz: `encounterUi.ts`,
 * `EncountersPanel.ts`).
 */

// ---------------------------------------------------------------- archivos

export function encountersDir(plugin: StrakesTTRPG): string {
	return normalizePath(`${plugin.manifest.dir ?? ""}/encounters`);
}

/** Nombre de archivo de un encuentro: sin los caracteres que no valen en un nombre de archivo. */
export function encounterFileName(name: string): string {
	const clean = name
		.replace(/[\\/:*?"<>|#^[\]]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^\.+/, "");
	return clean || "encounter";
}

export function encounterPath(plugin: StrakesTTRPG, name: string): string {
	return normalizePath(`${encountersDir(plugin)}/${encounterFileName(name)}.json`);
}

export interface EncounterFile {
	path: string;
	encounter: Encounter;
}

/** Los encuentros guardados, por nombre. Los archivos que no se puedan leer se saltan. */
export async function listEncounters(plugin: StrakesTTRPG): Promise<EncounterFile[]> {
	const adapter = plugin.app.vault.adapter;
	const dir = encountersDir(plugin);
	if (!(await adapter.exists(dir))) return [];
	const { files } = await adapter.list(dir);
	const out: EncounterFile[] = [];
	for (const path of files.filter((f) => f.toLowerCase().endsWith(".json"))) {
		const encounter = await readEncounter(plugin, path);
		if (encounter) out.push({ path, encounter });
	}
	const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
	return out.sort((a, b) => collator.compare(a.encounter.name, b.encounter.name));
}

export async function readEncounter(plugin: StrakesTTRPG, path: string): Promise<Encounter | null> {
	try {
		const raw: unknown = JSON.parse(await plugin.app.vault.adapter.read(path));
		return normalizeEncounter(raw, path.split("/").pop()?.replace(/\.json$/i, "") ?? "");
	} catch {
		return null;
	}
}

/** Guarda un encuentro (en `path`, o en el de su nombre). Devuelve la ruta. */
export async function writeEncounter(plugin: StrakesTTRPG, encounter: Encounter, path = encounterPath(plugin, encounter.name)): Promise<string> {
	const adapter = plugin.app.vault.adapter;
	const dir = encountersDir(plugin);
	if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
	await adapter.write(path, JSON.stringify(encounter, null, "\t"));
	return path;
}

/** ¿Hay otro encuentro (que no sea `except`) con ese nombre de archivo? Sin distinguir mayúsculas. */
export async function encounterExists(plugin: StrakesTTRPG, name: string, except?: string): Promise<string | null> {
	const target = encounterPath(plugin, name).toLowerCase();
	const dir = encountersDir(plugin);
	if (!(await plugin.app.vault.adapter.exists(dir))) return null;
	const { files } = await plugin.app.vault.adapter.list(dir);
	return files.find((f) => f.toLowerCase() === target && f !== except) ?? null;
}

/** Un nombre libre a partir de `base` («Emboscada», «Emboscada 2»…). */
export async function freeEncounterName(plugin: StrakesTTRPG, base: string): Promise<string> {
	let name = base;
	for (let n = 2; await encounterExists(plugin, name); n++) name = `${base} ${n}`;
	return name;
}

/**
 * Cambia el nombre de un encuentro y su archivo. Devuelve la ruta nueva, o null si ya hay otro con ese nombre.
 * Cambiar solo mayúsculas también renombra el archivo: con `rename` (paso 9, 2026-11-28: escribir el nuevo y borrar
 * el viejo, en un sistema de archivos sin mayúsculas como el de Windows, **borraba el encuentro**).
 */
export async function renameEncounter(plugin: StrakesTTRPG, path: string, encounter: Encounter, name: string): Promise<string | null> {
	if (await encounterExists(plugin, name, path)) return null;
	const next = encounterPath(plugin, name);
	encounter.name = name;
	const adapter = plugin.app.vault.adapter;
	if (next === path) await writeEncounter(plugin, encounter, path);
	else if (next.toLowerCase() === path.toLowerCase()) {
		await adapter.rename(path, next);
		await writeEncounter(plugin, encounter, next);
	} else {
		await writeEncounter(plugin, encounter, next);
		await adapter.remove(path);
	}
	return next;
}

export async function deleteEncounter(plugin: StrakesTTRPG, path: string): Promise<void> {
	if (await plugin.app.vault.adapter.exists(path)) await plugin.app.vault.adapter.remove(path);
}

/**
 * Al renombrar o mover un archivo de la bóveda: los statblocks, las notas y los mapas de los encuentros lo siguen (los
 * retratos no se guardan en los encuentros desde la 1.5.1, paso 3b). `renames`: pares [antes, después]. Cambia el encuentro en el sitio; devuelve si cambió algo.
 */
export function applyRenames(encounter: Encounter, renames: [string, string][]): boolean {
	// Los seguidos, encadenados: A → B y B → C llevan de A a C (1.12, T5).
	const map = new Map<string, string>();
	for (const [from, now] of renames) {
		for (const [k, v] of map) if (v === from) map.set(k, now);
		map.set(from, now);
	}
	let changed = false;
	const to = (p: string | undefined) => (p !== undefined ? map.get(p) : undefined);
	for (const c of encounter.combatants) {
		const sb = to(c.statblock);
		if (sb) {
			c.statblock = sb;
			changed = true;
		}
	}
	return renameLinks(encounter, map) || changed;
}

// ---------------------------------------------------------------- lectura

const num = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);


/** Un encuentro leído de su JSON: lo que no se pueda leer se descarta (un combatiente sin nombre, condiciones mal formadas…). */
export function normalizeEncounter(raw: unknown, fallbackName: string): Encounter | null {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	const list = Array.isArray(r.combatants) ? r.combatants : [];
	const combatants: Combatant[] = [];
	for (const item of list) {
		if (!item || typeof item !== "object") continue;
		const c = item as Record<string, unknown>;
		if (typeof c.name !== "string" || !c.name.trim()) continue;
		const count = num(c.count);
		const initiative = num(c.initiative);
		const mod = initiative === null ? num(c.initiativeMod) : null;
		const used = c.used && typeof c.used === "object" ? Object.fromEntries(Object.entries(c.used).filter(([, n]) => typeof n === "number" && n > 0)) : {};
		const roundUses = Array.isArray(c.roundUses) ? c.roundUses.filter((k): k is string => typeof k === "string" && k in used) : [];
		combatants.push({
			id: typeof c.id === "string" && c.id ? c.id : uid(),
			name: c.name.trim(),
			initiative,
			...(mod !== null ? { initiativeMod: Math.round(mod) } : {}),
			hp: num(c.hp),
			maxHp: num(c.maxHp),
			tempHp: (num(c.tempHp) ?? 0) > 0 ? num(c.tempHp) : null,
			isPlayer: c.isPlayer === true,
			hidden: c.hidden === true,
			conditions: Array.isArray(c.conditions) ? (c.conditions as ConditionEntry[]).filter((x) => x && typeof x.id === "string") : [],
			...(typeof c.statblock === "string" && c.statblock ? { statblock: c.statblock } : {}),
			...(num(c.ac) !== null ? { ac: Math.round(num(c.ac)!) } : {}),
			...(count !== null && count > 1 ? { count: Math.min(Math.round(count), 30) } : {}),
			...(Object.keys(used).length ? { used } : {}),
			...(roundUses.length ? { roundUses } : {}),
			...(c.ownUses === true ? { ownUses: true } : {}),
		});
	}
	const links = Array.isArray(r.links) ? [...new Set(r.links.filter((p): p is string => typeof p === "string" && p !== ""))] : [];
	const currentId = typeof r.currentId === "string" && combatants.some((c) => c.id === r.currentId) ? r.currentId : null;
	return {
		name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : fallbackName,
		round: currentId ? Math.max(1, Math.round(num(r.round) ?? 1)) : 1,
		currentId,
		marks: normalizeMarks(r.marks),
		combatants,
		...(links.length ? { links } : {}),
	};
}

/** Las marcas de un encuentro: lo que no esté, marcado. */
function normalizeMarks(v: unknown): EncounterMarks {
	const m = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
	const on = (k: keyof EncounterMarks) => m[k] !== false;
	return { hp: on("hp"), maxHp: on("maxHp"), tempHp: on("tempHp"), initiative: on("initiative"), conditions: on("conditions"), used: on("used"), turn: on("turn") };
}

/** Las columnas marcadas de un encuentro (sin la ronda y el turno). */
export function markedColumns(marks: EncounterMarks): EncounterColumns {
	const { turn: _turn, ...use } = marks;
	return use;
}

/** Las opciones con las que se abre la ventana de cargar: las marcas del encuentro y lo último elegido. */
export function loadOptionsFor(encounter: Encounter, last: EncounterLoadSettings): EncounterLoadOptions {
	return { replace: last.replace, skipExisting: last.skipExisting, restoreTurn: encounter.marks.turn, use: markedColumns(encounter.marks) };
}

// ---------------------------------------------------------------- guardar

/**
 * Pasa los lanzadores y las anclas de las duraciones de las condiciones de `list` a los ids de `idMap`. Un lanzador
 * que no está se quita, con la duración que dependía de él (la de concentración y las de su turno); un ancla que no
 * está, también (la duración por rondas pasa a contar las rondas completas). Devuelve cuántas perdieron el lanzador.
 */
export function relinkConditions(list: Combatant[], idMap: ReadonlyMap<string, string>): number {
	let lost = 0;
	for (const c of list)
		for (const e of c.conditions) {
			const d = e.duration;
			if (d && (d.kind === "rounds" || d.kind === "concentration") && d.anchorId) {
				const anchor = idMap.get(d.anchorId);
				if (anchor) d.anchorId = anchor;
				else delete d.anchorId;
			}
			if (!e.caster || !("id" in e.caster)) continue;
			const caster = idMap.get(e.caster.id);
			if (caster) {
				e.caster = { id: caster };
				continue;
			}
			delete e.caster;
			lost++;
			if (d && (d.kind === "concentration" || ((d.kind === "turn-end" || d.kind === "turn-start") && d.of === "caster"))) delete e.duration;
		}
	return lost;
}

/** Ids de los lanzadores a los que apuntan las condiciones de una lista. */
function casterIds(list: Combatant[]): Set<string> {
	const ids = new Set<string>();
	for (const c of list) for (const e of c.conditions) if (e.caster && "id" in e.caster) ids.add(e.caster.id);
	return ids;
}

/**
 * Un encuentro nuevo (sin nombre) a partir del combate (2026-11-28: «Guardar como encuentro…» lo abre en la ventana
 * Encuentros para editarlo antes de guardarlo): los combatientes con todos sus datos, la ronda y el turno, y las
 * marcas de la última vez (`opts`). Sin los PJ y aliados, salvo que la última vez se guardaran (en el editor, la
 * casilla «Incluir los PJ y aliados del combate» los mete o los quita: `setDraftPlayers`). Las condiciones
 * cuyo lanzador no viene lo pierden ya (`lostCasters`), para que el editor no las termine.
 */
export function draftFromCombat(state: CombatState, opts: EncounterSaveOptions): { encounter: Encounter; lostCasters: number } {
	const { players, ...marks } = opts;
	// Sin retratos: un encuentro no los guarda (1.5.1, paso 3b); salen del recordado al cargarlo.
	const combatants = structuredClone(state.combatants)
		.filter((c) => players || !c.isPlayer)
		.map(({ portrait: _portrait, ...c }) => c);
	const lostCasters = relinkConditions(combatants, new Map(combatants.map((c) => [c.id, c.id])));
	const currentId = state.currentId !== null && combatants.some((c) => c.id === state.currentId) ? state.currentId : null;
	return { encounter: { name: "", round: currentId ? state.round : 1, currentId, marks, combatants, ...(state.links?.length ? { links: [...state.links] } : {}) }, lostCasters };
}

/** ¿Lleva el encuentro nuevo algún PJ o aliado del combate del que salió? (la casilla «Incluir los PJ y aliados») */
export function draftHasPlayers(encounter: Encounter, combat: CombatState): boolean {
	const ids = new Set(combat.combatants.filter((c) => c.isPlayer).map((c) => c.id));
	return encounter.combatants.some((c) => c.isPlayer && ids.has(c.id));
}

/**
 * Casilla «Incluir los PJ y aliados del combate» de un encuentro nuevo desde el combate (2026-11-29): mete en el
 * encuentro los PJ y aliados de `combat` (la copia del combate del que salió) que falten, o los quita. Lo demás del
 * encuentro no se toca. Cambia el encuentro en el sitio; devuelve cuántas condiciones perdieron a su lanzador.
 * - Al incluirlos: cada uno entra en su sitio del orden del combate, con sus datos de entonces; las condiciones que
 *   habían perdido a uno de ellos como lanzador (o como ancla de su duración) lo recuperan, y el turno, si era suyo.
 * - Al quitarlos: como en `draftFromCombat`, se pierden su turno y las condiciones que lanzaban se quedan sin lanzador.
 */
export function setDraftPlayers(encounter: Encounter, combat: CombatState, include: boolean): number {
	const list = encounter.combatants;
	const relink = () => relinkConditions(list, new Map(list.map((c) => [c.id, c.id])));
	if (!include) {
		const ids = new Set(combat.combatants.filter((c) => c.isPlayer).map((c) => c.id));
		list.splice(0, list.length, ...list.filter((c) => !(c.isPlayer && ids.has(c.id))));
		if (encounter.currentId !== null && !list.some((c) => c.id === encounter.currentId)) {
			encounter.currentId = null;
			encounter.round = 1;
		}
		return relink();
	}
	const have = new Set(list.map((c) => c.id));
	const back = structuredClone(combat.combatants.filter((c) => c.isPlayer && !have.has(c.id))).map(({ portrait: _portrait, ...c }) => c);
	const backIds = new Set(back.map((c) => c.id));
	// Las condiciones de los que ya estaban, tal como eran en el combate si su lanzador o su ancla vuelve.
	for (const c of list) {
		const before = combat.combatants.find((x) => x.id === c.id);
		if (!before) continue;
		c.conditions.forEach((e, i) => {
			const was = before.conditions.find((x) => x.id === e.id);
			if (!was) return;
			if (!e.caster && was.caster && "id" in was.caster && backIds.has(was.caster.id)) c.conditions[i] = structuredClone(was);
			else {
				const d = e.duration;
				const w = was.duration;
				if (d && w && d.kind === w.kind && (d.kind === "rounds" || d.kind === "concentration") && (w.kind === "rounds" || w.kind === "concentration") && !d.anchorId && w.anchorId && backIds.has(w.anchorId)) d.anchorId = w.anchorId;
			}
		});
	}
	// Cada uno, delante del primero que iba después de él en el combate (o al final).
	const order = combat.combatants.map((c) => c.id);
	for (const p of back) {
		const after = new Set(order.slice(order.indexOf(p.id) + 1));
		const at = list.findIndex((c) => after.has(c.id));
		if (at < 0) list.push(p);
		else list.splice(at, 0, p);
	}
	if (encounter.currentId === null && combat.currentId !== null && backIds.has(combat.currentId)) {
		encounter.currentId = combat.currentId;
		encounter.round = combat.round;
	}
	return relink();
}

/**
 * **Agrupar los iguales** (botón de la ventana Encuentros, 2026-11-28). Reglas (`ignore`, de los ajustes de la
 * iniciativa: qué se ignora, todo en positivo):
 * - se juntan los de la misma base de nombre («Goblin 1…4») con igual todo lo que no se ignora: statblock,
 *   PJ/Aliado, Oculto, PG, máximos, temporales, iniciativa, condiciones, casillas gastadas y retrato (con
 *   `unmarked`, lo de las columnas sin marcar del encuentro tampoco cuenta);
 * - lo ignorado no impide agrupar: el grupo se queda con lo del primero, salvo la **iniciativa ignorada**, que se
 *   **borra** del grupo (se tira al cargarlo; pedido del desarrollador);
 * - el del turno y los que son lanzadores de una condición quedan aparte;
 * - el grupo toma la base del nombre y suma la cantidad (hasta 30; los que no caben forman otro grupo).
 * Cambia el encuentro en el sitio; devuelve cuántos se juntaron con otro.
 */
export function groupAlike(encounter: Encounter, ignore: EncounterGroupIgnore): number {
	const m = encounter.marks;
	const keep = casterIds(encounter.combatants);
	if (encounter.currentId) keep.add(encounter.currentId);
	/** ¿Cuenta este dato? (`col`: su columna del encuentro, si tiene) */
	const counts = (field: keyof EncounterGroupIgnore, col?: keyof EncounterColumns) => !ignore[field] && !(col && ignore.unmarked && !m[col]);
	const signature = (c: Combatant) =>
		JSON.stringify([
			splitName(c.name).base.toLowerCase(),
			counts("statblock") ? (c.statblock ?? null) : 0,
			counts("isPlayer") ? c.isPlayer : 0,
			counts("hidden") ? c.hidden : 0,
			counts("hp", "hp") ? c.hp : 0,
			counts("maxHp", "maxHp") ? c.maxHp : 0,
			counts("tempHp", "tempHp") ? c.tempHp : 0,
			counts("initiative", "initiative") ? [c.initiative, c.initiativeMod ?? null] : 0,
			counts("conditions", "conditions") ? c.conditions : 0,
			counts("used", "used") ? [c.used ?? {}, c.roundUses ?? []] : 0,
			c.ac ?? null,
		]);
	const out: Combatant[] = [];
	const groups = new Map<string, Combatant>();
	let merged = 0;
	for (const c of encounter.combatants) {
		if (keep.has(c.id)) {
			out.push(c);
			continue;
		}
		const key = signature(c);
		const first = groups.get(key);
		// Hasta 30 por grupo (lo máximo que se carga de una vez): si no caben, empieza otro grupo (paso 9: antes se
		// perdían los que pasaban de 30).
		if (first && (first.count ?? 1) + (c.count ?? 1) <= 30) {
			first.count = (first.count ?? 1) + (c.count ?? 1);
			first.name = splitName(first.name).base;
			if (ignore.initiative) {
				first.initiative = null;
				delete first.initiativeMod;
			}
			merged++;
			continue;
		}
		groups.set(key, c);
		out.push(c);
	}
	encounter.combatants.splice(0, encounter.combatants.length, ...out);
	return merged;
}

// ---------------------------------------------------------------- cargar

export interface LoadHelpers {
	/** PG medios y modificador de iniciativa del statblock de una nota (null si no hay). */
	statsOf: (path: string | undefined) => { hp?: number; initiative?: number; waits?: true } | null;
	/** Retrato recordado (por statblock o nombre) para uno sin retrato guardado. */
	portraitOf?: (c: Combatant) => Portrait | null;
	/** ¿Tiene sus usos y sus PG en su nota? (1.10, paso 12a): los del encuentro no se cargan. */
	usesInNote?: (saved: Combatant) => boolean;
}

export interface LoadResult {
	combatants: Combatant[];
	/** El del turno guardado, si se restaura (al reemplazar). */
	currentId: string | null;
	round: number;
	/** «Goblin 1: 1d20 [12] + 1 = 13», de las iniciativas tiradas. */
	rolls: string[];
	/** Los no marcados que ya estaban en el tracker con el mismo nombre (sus referencias pasan al que ya está). */
	skipped: string[];
	/** Condiciones que perdieron a su lanzador (no venía en el encuentro). */
	lostCasters: number;
}

/** ¿Ya está en el combate? (uno suelto con el mismo nombre, sin distinguir mayúsculas; p. ej. un PJ) */
export function alreadyInCombat(c: Combatant, existing: readonly Combatant[]): boolean {
	return !(c.count && c.count > 1) && existing.some((x) => x.name.toLowerCase() === c.name.toLowerCase());
}

/** ¿Lo marca la tabla de cargar? Todos, salvo (al añadir con «Omitir los que ya estén») los que ya están en el combate. */
export function loadsByDefault(c: Combatant, existing: readonly Combatant[], replace: boolean, skipExisting = true): boolean {
	return replace || !skipExisting || !alreadyInCombat(c, existing);
}

/** Columnas por las que se ordena la tabla de un encuentro (clic en su encabezado, 2026-11-28). */
export type EncounterSortKey = "portrait" | "statblock" | "name" | "count" | "isPlayer" | "hidden" | "hp" | "maxHp" | "tempHp" | "ac" | "initiative" | "conditions" | "used";

/**
 * Ordena los combatientes por una columna (en el sitio; estable): el nombre, de la A a la Z; lo demás, de mayor a
 * menor (con retrato o statblock, PJ, ocultos… primero). `reverse`, al revés. Los vacíos (PG o iniciativa sin
 * guardar) van siempre al final.
 */
/**
 * `hasPortrait`: si tiene retrato (el recordado: los encuentros no los guardan). `statblockAc`: la CA de su statblock,
 * para los que no la tienen escrita.
 */
export function sortCombatantsBy(
	list: Combatant[],
	key: EncounterSortKey,
	reverse = false,
	helpers: { hasPortrait?: (c: Combatant) => boolean; statblockAc?: (c: Combatant) => number | undefined } = {},
): void {
	const hasPortrait = helpers.hasPortrait ?? ((c: Combatant) => !!c.portrait);
	const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
	const value = (c: Combatant): number | null => {
		switch (key) {
			case "portrait":
				return hasPortrait(c) ? 1 : 0;
			case "ac":
				return c.ac ?? helpers.statblockAc?.(c) ?? null;
			case "statblock":
				return c.statblock ? 1 : 0;
			case "count":
				return c.count ?? 1;
			case "isPlayer":
				return c.isPlayer ? 1 : 0;
			case "hidden":
				return c.hidden ? 1 : 0;
			case "conditions":
				return c.conditions.length;
			case "used":
				return Object.values(c.used ?? {}).reduce((a, n) => a + n, 0);
			case "name":
				return 0;
			default:
				return c[key];
		}
	};
	const sign = reverse ? -1 : 1;
	list.sort((a, b) => {
		if (key === "name") return sign * collator.compare(a.name, b.name);
		const va = value(a);
		const vb = value(b);
		if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
		return sign * (vb - va);
	});
}

/**
 * Los combatientes de un encuentro, listos para el tracker (ids nuevos). Solo los de `include` (ids del encuentro;
 * sin ella, todos). De cada columna, lo guardado si se usa (`opts.use`) y, si no o si está vacío, lo de por defecto:
 * PG medios del statblock, iniciativa tirada (1d20 + el modificador guardado o el del statblock), sin temporales,
 * condiciones ni casillas, retrato recordado. La cantidad da «Goblin 1…4» (siguiendo la numeración de los que ya
 * haya, al añadir). Al añadir, los no incluidos que ya están con el mismo nombre pasan sus referencias (lanzadores) al
 * que ya está. Las condiciones cuyo lanzador no viene pierden el lanzador y la duración que dependía de él.
 */
export function encounterCombatants(encounter: Encounter, existing: readonly Combatant[], opts: EncounterLoadOptions, helpers: LoadHelpers, include?: ReadonlySet<string>): LoadResult {
	const use = opts.use;
	const adding = !opts.replace;
	const included = (c: Combatant) => !include || include.has(c.id);
	// Nombres ocupados: los del tracker (al añadir) y los sueltos del encuentro que se cargan (así, «Goblin» ×2 junto a
	// un «Goblin 2» suelto da «Goblin 3» y «Goblin 4»; uno sin marcar no cuenta: arreglado el 2026-11-28, daba «Mage 6»
	// al reemplazar un combate).
	const names = [...(adding ? existing.map((c) => c.name) : []), ...encounter.combatants.filter((c) => included(c) && !(c.count && c.count > 1)).map((c) => c.name)];
	const idMap = new Map<string, string>();
	const out: Combatant[] = [];
	const rolls: string[] = [];
	const skipped: string[] = [];
	for (const saved of encounter.combatants) {
		const count = saved.count && saved.count > 1 ? saved.count : 1;
		if (!included(saved)) {
			const same = adding && count === 1 ? existing.find((x) => x.name.toLowerCase() === saved.name.toLowerCase()) : undefined;
			if (same) {
				idMap.set(saved.id, same.id);
				skipped.push(saved.name);
			}
			continue;
		}
		const stats = helpers.statsOf(saved.statblock);
		const noted = helpers.usesInNote?.(saved) === true;
		const base = splitName(saved.name).base;
		// Numeración: después del mayor número que ya tenga esa base (sin número cuenta como 1).
		const start = count > 1 ? lastNumber(base, names) : 0;
		for (let k = 1; k <= count; k++) {
			const name = count > 1 ? `${base} ${start + k}` : saved.name;
			let initiative = use.initiative ? saved.initiative : null;
			if (initiative === null) {
				const own = use.initiative ? saved.initiativeMod : undefined;
				// Un PJ sin iniciativa ni modificador propios espera la tirada del jugador (1.10, paso 13).
				if (own !== undefined || !stats?.waits) {
					const r = parseInitiative(initiativeInput("", own ?? stats?.initiative)) ?? { value: 10, detail: "10" };
					initiative = r.value;
					rolls.push(`${name}: ${r.detail}`);
				}
			}
			const savedHp = use.hp && !noted ? saved.hp : null;
			const savedMax = use.maxHp && !noted ? saved.maxHp : null;
			const hp = savedHp ?? savedMax ?? stats?.hp ?? null;
			const { count: _count, initiativeMod: _mod, ...rest } = structuredClone(saved);
			const c: Combatant = { ...rest, id: uid(), name, initiative, hp, maxHp: savedMax ?? (savedHp !== null && stats?.hp !== undefined ? Math.max(savedHp, stats.hp) : hp) };
			if (!use.tempHp || noted) c.tempHp = null;
			if (!use.conditions) c.conditions = [];
			if (!use.used || noted) {
				delete c.used;
				delete c.roundUses;
			}
			// Retrato: el recordado (por statblock o nombre). Los encuentros no guardan retratos (1.5.1, paso 3b).
			delete c.portrait;
			if (helpers.portraitOf) c.portrait = helpers.portraitOf(c);
			if (k === 1) idMap.set(saved.id, c.id);
			if (count > 1) names.push(name);
			out.push(c);
		}
	}
	// Lanzadores y anclas de las duraciones, a los ids nuevos.
	const lostCasters = relinkConditions(out, idMap);
	const restore = opts.replace && opts.restoreTurn && encounter.currentId !== null;
	const currentId = restore ? (idMap.get(encounter.currentId!) ?? null) : null;
	return { combatants: out, currentId, round: currentId ? encounter.round : 1, rolls, skipped, lostCasters };
}
