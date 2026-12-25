import type { TAbstractFile, TFile } from "obsidian";
import { translationsOf } from "../i18n";
import { allConditions, ConditionCatalog, ConditionInfo } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { isStatblock, nameFromNote } from "../statblock/data";
import { normalizeName } from "./linkTags";
import { bookLabel } from "../statblock/import5e";
import { isSpell, readSpell, Spell } from "../spells/data";

/**
 * A qué apunta un enlace (1.4, paso 6). Los nombres se comparan sin mayúsculas ni acentos, en cualquier
 * idioma (§12: «el enlace funciona con el nombre en inglés o en español»).
 */

/**
 * La condición de un enlace: por su id, su nombre actual (también el cambiado por el usuario o el de una
 * personalizada) o el nombre de una integrada en cualquier idioma («Grappled», «Agarrado»). Las ocultas
 * también: un enlace a una sigue mostrando su ficha.
 */
export function findCondition(name: string, catalog: ConditionCatalog): ConditionInfo | null {
	const n = normalizeName(name);
	for (const info of allConditions(catalog, { includeHidden: true })) {
		const names = [info.id, info.name, ...(info.custom ? [] : translationsOf(`srd.condition.${info.id}.name`))];
		if (names.some((x) => normalizeName(x) === n)) return info;
	}
	return null;
}

/**
 * Índice de notas por nombre: el de las criaturas y el de los conjuros. Se rehace la próxima vez que se consulta si cambió
 * algo suyo: `main.ts` avisa de cada nota que cambia, se renombra o se borra, y solo cuenta la que está en el índice o va a
 * estarlo, y si cambia lo que guarda de ella (revisión del 14b de la 1.10, V3: antes, con cualquier nota de la bóveda, y con
 * miles son decenas de milisegundos).
 */
abstract class NoteIndex<N extends CreatureNote<TFile>> {
	private lookup: ((name: string, source?: string) => TFile | null) | null = null;
	private list: N[] = [];
	/** Lo que se guarda de cada nota del índice, para saber si cambia. */
	private known = new Map<TAbstractFile, string>();
	/** Los prefijos y sufijos con los que se hizo: de ellos salen los nombres. */
	private madeWith = "";

	constructor(protected plugin: StrakesTTRPG) {}

	/** Lo que se guarda de una nota; null, si no es de las suyas. */
	protected abstract note(file: TFile, fm: unknown): N | null;
	/** El orden de las notas (las primeras ganan los empates). */
	protected abstract order(a: N, b: N): number;

	invalidate(): void {
		this.lookup = null;
	}

	/** Cambió una nota: `fm`, sus propiedades de ahora. */
	noteChanged(file: TFile, fm: unknown): void {
		if (!this.lookup) return;
		const now = this.note(file, fm);
		if (this.known.get(file) !== (now ? noteKey(now) : undefined)) this.invalidate();
	}

	/** Se renombró o se borró un archivo. */
	noteMoved(file: TAbstractFile): void {
		if (this.known.has(file)) this.invalidate();
	}

	/** Todas las notas, por su orden (para elegir una y para las sugerencias). */
	notes(): N[] {
		this.ready();
		return this.list;
	}

	/** La nota con ese nombre y, si el enlace lo da, de ese libro. */
	find(name: string, source?: string): TFile | null {
		return this.ready()(name, source);
	}

	private ready(): (name: string, source?: string) => TFile | null {
		const { app, settings: s } = this.plugin;
		const madeWith = [s.statblockPrefix, s.pcPrefix, s.statblockSuffix, s.spellPrefix, s.spellSuffix].join("\n");
		if (this.lookup && madeWith === this.madeWith) return this.lookup;
		this.madeWith = madeWith;
		this.known.clear();
		const notes: N[] = [];
		for (const file of app.vault.getMarkdownFiles()) {
			const note = this.note(file, app.metadataCache.getFileCache(file)?.frontmatter);
			if (!note) continue;
			notes.push(note);
			this.known.set(file, noteKey(note));
		}
		this.list = notes.sort((a, b) => this.order(a, b));
		return (this.lookup = creatureLookup(this.list));
	}
}

const noteKey = (note: CreatureNote<TFile>): string => JSON.stringify({ ...note, file: undefined });

/**
 * Índice de las notas de statblock por nombre.
 *
 * Con varias notas para un mismo nombre (el Aboleth de 2014 y el de 2024 tienen el mismo `name`), manda el
 * **nombre de la nota** (sin el prefijo ni el sufijo, o tal cual) sobre la propiedad `name` (decisión del
 * desarrollador, 2026-11-24): `{@creature Aboleth}` → «ST-Aboleth»; `{@creature Aboleth (MM'24)}` → la otra.
 * Entre iguales, la primera por orden alfabético de la ruta, para que no cambie de un día a otro.
 *
 * **Con libro** (`{@creature Aboleth||MM}`, decidido el 2026-11-26): entre las notas con ese nombre, la que
 * tiene ese libro en `source` (ver `creatureLookup`).
 */
export class CreatureIndex extends NoteIndex<CreatureNote<TFile>> {
	protected note(file: TFile, fm: unknown): CreatureNote<TFile> | null {
		if (!isStatblock(fm)) return null;
		const { settings } = this.plugin;
		const { name, source } = fm as { name?: unknown; source?: unknown };
		return {
			file,
			noteNames: [nameFromNote(file.basename, [settings.statblockPrefix, settings.pcPrefix], settings.statblockSuffix), file.basename],
			name: typeof name === "string" ? name : "",
			source: typeof source === "string" ? source : "",
		};
	}

	protected order(a: CreatureNote<TFile>, b: CreatureNote<TFile>): number {
		return a.file.path.localeCompare(b.file.path);
	}
}

/** Una nota de statblock para buscarla (`F`: su archivo; en los tests, cualquier cosa). */
export interface CreatureNote<F> {
	file: F;
	/** El nombre de la nota sin prefijo ni sufijo, y tal cual. */
	noteNames: string[];
	/** Su propiedad `name`. */
	name: string;
	/** Su propiedad `source` (el libro: «MM», «XMM»…). */
	source: string;
}

/**
 * ¿Es de ese libro? Sin distinguir mayúsculas, por su código («MM») o por la etiqueta con la que el plugin
 * lo pone en los nombres de las notas («MM'14», `bookLabel`).
 */
export function sourceMatches(noteSource: string, wanted: string): boolean {
	const s = noteSource.trim();
	const w = wanted.trim().toUpperCase();
	return !!s && !!w && (s.toUpperCase() === w || bookLabel(s).toUpperCase() === w);
}

/**
 * Búsqueda de criaturas (en orden: las primeras ganan los empates). Sin libro: manda el nombre de la nota
 * sobre la propiedad `name`. Con libro: entre todas las notas con ese nombre (de la nota o `name`), la
 * primera de ese libro; si ninguna lo es, como sin libro.
 */
export function creatureLookup<F>(notes: CreatureNote<F>[]): (name: string, source?: string) => F | null {
	const byNote = new Map<string, F>();
	const byName = new Map<string, F>();
	const candidates = new Map<string, CreatureNote<F>[]>();
	for (const note of notes) {
		const keys = new Set<string>();
		for (const n of note.noteNames.map(normalizeName)) {
			if (!n) continue;
			keys.add(n);
			if (!byNote.has(n)) byNote.set(n, note.file);
		}
		const own = normalizeName(note.name);
		if (own) {
			keys.add(own);
			if (!byName.has(own)) byName.set(own, note.file);
		}
		for (const k of keys) candidates.set(k, [...(candidates.get(k) ?? []), note]);
	}
	// El nombre de la nota manda: lo que solo coincide por `name` se añade si no está ya.
	for (const [n, file] of byName) if (!byNote.has(n)) byNote.set(n, file);
	return (name, source) => {
		const key = normalizeName(name);
		if (source) {
			const hit = candidates.get(key)?.find((note) => sourceMatches(note.source, source));
			if (hit) return hit.file;
		}
		return byNote.get(key) ?? null;
	};
}

/** Una nota de conjuro para buscarla y sugerirla (1.8, paso 6). */
export interface SpellNote<F> extends CreatureNote<F> {
	/** Su ruta (para el orden). */
	path: string;
	/** `spell`: `dnd5e-2024`, `dnd5e-2014`… */
	system: string;
	level?: number;
	/** Con concentración (para las sugerencias del campo Conjuro del tracker, paso 7). */
	concentration?: boolean;
}

/**
 * El orden de las notas de conjuro para buscarlas (las primeras ganan los empates): las de 2024 primero (maqueta final de
 * conjuros, 1: «con dos conjuros del mismo nombre, el enlace abre el de 2024») y, entre iguales, por ruta.
 */
export function spellNoteOrder<F>(a: SpellNote<F>, b: SpellNote<F>): number {
	const is2024 = (n: SpellNote<F>) => (/^dnd5e-2024$/i.test(n.system) ? 0 : 1);
	return is2024(a) - is2024(b) || a.path.localeCompare(b.path);
}

/**
 * Las sugerencias de conjuros de las listas de los statblocks (1.8, paso 6; maqueta final de conjuros, 8): el nombre, su
 * nivel (`cantrip` para el 0) y lo que se guarda, `{@spell Nombre}`. Con otro conjuro del mismo nombre delante (el de
 * 2024), con su libro, `{@spell Nombre||PHB}`, y el libro detrás del nivel. Por nombre.
 */
export function spellSuggestions<F>(notes: SpellNote<F>[], cantrip: string): { value: string; label: string; detail: string }[] {
	const seen = new Set<string>();
	const out: { value: string; label: string; detail: string }[] = [];
	for (const n of [...notes].sort(spellNoteOrder)) {
		const name = n.name || n.noteNames[0];
		if (!name) continue;
		const key = normalizeName(name);
		const repeated = seen.has(key);
		seen.add(key);
		const level = n.level === undefined ? "" : n.level === 0 ? cantrip : String(n.level);
		const withBook = repeated && !!n.source;
		out.push({ value: withBook ? `{@spell ${name}||${n.source}}` : `{@spell ${name}}`, label: name, detail: [level, withBook ? n.source : ""].filter(Boolean).join(" · ") });
	}
	return out.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Las sugerencias del campo Conjuro de la concentración en el tracker (1.8, paso 7; maqueta final de conjuros, 8): los
 * conjuros con concentración, una vez cada nombre (el primero en el orden de búsqueda, el de 2024), con su nivel
 * (`cantrip` para el 0). Se guarda el nombre, que se ve como enlace si hay nota. Por nombre.
 */
export function concentrationSuggestions<F>(notes: SpellNote<F>[], cantrip: string): { value: string; label: string; detail: string }[] {
	const seen = new Set<string>();
	const out: { value: string; label: string; detail: string }[] = [];
	for (const n of [...notes].sort(spellNoteOrder)) {
		const name = n.name || n.noteNames[0];
		if (!n.concentration || !name || seen.has(normalizeName(name))) continue;
		seen.add(normalizeName(name));
		out.push({ value: name, label: name, detail: n.level === undefined ? "" : n.level === 0 ? cantrip : String(n.level) });
	}
	return out.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Índice de las notas de conjuro por nombre (1.8, paso 6), como el de las criaturas (`creatureLookup`: manda el nombre de
 * la nota, sin prefijo ni sufijo, sobre `name`; con libro, el de ese libro), con las de 2024 delante (`spellNoteOrder`).
 */
export class SpellIndex extends NoteIndex<SpellNote<TFile>> {
	/**
	 * El conjuro de esa nota, leído de sus propiedades (la «Tabla de conjuros», 1.10, paso 11a); sin nota, nada. Se guarda
	 * lo leído hasta que la nota cambie (1.10, paso 11c.3e, R3): Obsidian da otras propiedades al cambiarla, y el nombre se
	 * comprueba (el archivo o el prefijo pueden cambiar).
	 */
	read(name: string, source?: string): Spell | undefined {
		const file = this.find(name, source);
		const fm: unknown = file ? this.plugin.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		if (!file || !isSpell(fm)) return undefined;
		const { settings } = this.plugin;
		const noteName = nameFromNote(file.basename, settings.spellPrefix, settings.spellSuffix);
		const props = fm as Record<string, unknown>;
		const known = this.readCache.get(props);
		if (known?.noteName === noteName) return known.spell;
		const spell = readSpell(props, noteName);
		this.readCache.set(props, { noteName, spell });
		return spell;
	}

	private readCache = new WeakMap<object, { noteName: string; spell: Spell }>();

	protected note(file: TFile, fm: unknown): SpellNote<TFile> | null {
		if (!isSpell(fm)) return null;
		const { settings } = this.plugin;
		const sp = readSpell(fm as Record<string, unknown>, "");
		return {
			file,
			path: file.path,
			noteNames: [nameFromNote(file.basename, settings.spellPrefix, settings.spellSuffix), file.basename],
			name: sp.name,
			source: sp.source ?? "",
			system: sp.system,
			...(sp.level !== undefined ? { level: sp.level } : {}),
			...(sp.duration?.concentration ? { concentration: true } : {}),
		};
	}

	protected order(a: SpellNote<TFile>, b: SpellNote<TFile>): number {
		return spellNoteOrder(a, b);
	}
}
