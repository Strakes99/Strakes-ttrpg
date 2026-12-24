import { TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { isStatblock, isUnique } from "../statblock/data";
import { changeUsed, findStatblockBlock, isPerRound, parseUsed, useRef } from "../statblock/uses";
import { Combatant, CombatState } from "../types";
import { notify } from "../ui/notify";

/**
 * Los usos en la nota (1.10, paso 12a, punto 6): un PJ o una criatura con «Nombre propio» que está **una sola vez** en el
 * tracker lleva una sola cuenta de sus casillas, la de su nota (el bloque `strakes-statblock`; nunca las propiedades).
 *
 * `Combatant.used` sigue siendo lo que leen las fichas, el panel del turno y las copias de deshacer; aquí se mantiene
 * igual que la nota, comparando los dos con lo último que se sabe de ella (`notes`):
 * - si cambió el combatiente (una casilla, los usos por ronda, deshacer), se escribe la diferencia en la nota;
 * - si cambió la nota (sus casillas, «Restablecer usos», el formulario), la diferencia pasa al combatiente y a sus copias
 *   de deshacer, sin contar como un paso.
 *
 * Con dos copias o más, cada una lleva la suya y la nota no cambia; al quedar una, manda otra vez la nota. Sin bloque en la
 * nota no hay dónde guardar: el combatiente lleva su cuenta.
 */

type Uses = ReadonlyMap<string, number>;

const usesOf = (c: Combatant): Uses => new Map(Object.entries(c.used ?? {}));
const same = (a: Uses, b: Uses) => a.size === b.size && [...a].every(([k, n]) => b.get(k) === n);
/** Lo que cambia de `from` a `to`: el valor nuevo de cada clave (0, ya no está). */
const diff = (from: Uses, to: Uses): Uses => new Map([...new Set([...from.keys(), ...to.keys()])].filter((k) => from.get(k) !== to.get(k)).map((k) => [k, to.get(k) ?? 0]));

export class NoteUses {
	/** Lo gastado de cada nota leída, con lo que se está escribiendo; null, sin bloque. */
	private notes = new Map<string, Uses | null>();
	/** El combatiente que comparte la cuenta con cada nota. */
	private linked = new Map<string, string>();
	/** Las notas con dos copias o más en el tracker. */
	private split = new Set<string>();
	/** Las que ya estaban en el combate al arrancar: sin avisos. */
	private quiet = new Set<string>();
	private writing = new Map<string, { count: number; last: Promise<void> }>();
	private reads = new Map<string, number>();
	/** Las primeras lecturas en curso. */
	private loading = new Map<string, Promise<void>>();
	private started = false;
	private scheduled = false;

	constructor(private plugin: StrakesTTRPG) {}

	start(): void {
		const { plugin } = this;
		const { app } = plugin;
		plugin.registerEvent(plugin.events.on("combat", () => this.schedule()));
		plugin.registerEvent(app.vault.on("modify", (f) => void this.refresh(f.path)));
		plugin.registerEvent(app.vault.on("rename", (f, old) => this.rename(old, f.path)));
		// Sus propiedades: puede dejar de ser único, o empezar a serlo.
		plugin.registerEvent(
			app.metadataCache.on("changed", (f) => {
				void this.refresh(f.path);
				this.schedule();
			}),
		);
		app.workspace.onLayoutReady(() => {
			this.started = true;
			for (const c of this.combatants) if (c.statblock) this.quiet.add(c.statblock);
			this.sync();
		});
	}

	private get combatants(): Combatant[] {
		return this.plugin.settings.combat.combatants;
	}

	/** La nota cambia de ruta: lo que se sabe de ella, también (si no, se avisaría otra vez de sus copias). */
	private rename(from: string, to: string): void {
		for (const map of [this.notes, this.linked] as Map<string, unknown>[])
			if (map.has(from)) {
				map.set(to, map.get(from));
				map.delete(from);
			}
		for (const set of [this.split, this.quiet]) if (set.delete(from)) set.add(to);
	}

	/** Al terminar la acción en curso: después de que el tracker la apunte para deshacer. */
	private schedule(): void {
		if (this.scheduled) return;
		this.scheduled = true;
		queueMicrotask(() => {
			this.scheduled = false;
			this.sync();
		});
	}

	private file(path: string): TFile | null {
		const f = this.plugin.app.vault.getAbstractFileByPath(path);
		return f instanceof TFile ? f : null;
	}

	/** ¿Es la nota de un PJ o de una criatura con «Nombre propio»? null: no se sabe (no está, o sin leer todavía). */
	private unique(path: string): boolean | null {
		const file = this.file(path);
		const cache = file && this.plugin.app.metadataCache.getFileCache(file);
		if (!cache) return null;
		return isStatblock(cache.frontmatter) && isUnique(cache.frontmatter as Record<string, unknown>);
	}

	/**
	 * ¿Están en su nota los usos de `c`, uno de `list` (los de un encuentro guardado)? Con más de uno, no: cada uno lleva los
	 * suyos. Sin haberla leído aún se supone que sí, y se avisa con «combat» si resulta que no tiene bloque.
	 */
	inNote(c: Combatant, list: readonly Combatant[]): boolean {
		const path = c.statblock;
		if (!path || (c.count ?? 1) > 1 || list.filter((x) => x.statblock === path).length > 1 || this.unique(path) !== true) return false;
		if (!this.notes.has(path))
			void this.first(path).then(() => {
				if (this.notes.get(path) === null) this.plugin.events.trigger("combat");
			});
		return this.notes.get(path) !== null;
	}

	/** Lee las notas de una lista que falten, para que `inNote` conteste con seguridad. */
	async load(list: readonly Combatant[]): Promise<void> {
		const paths = new Set(list.flatMap((c) => (c.statblock && !this.notes.has(c.statblock) && this.unique(c.statblock) ? [c.statblock] : [])));
		await Promise.all([...paths].map((p) => this.first(p)));
	}

	/** Pone de acuerdo a cada combatiente con su nota. */
	private sync(): void {
		if (!this.started) return;
		const groups = new Map<string, Combatant[]>();
		for (const c of this.combatants) if (c.statblock) groups.set(c.statblock, [...(groups.get(c.statblock) ?? []), c]);
		let changed = false;
		for (const path of new Set([...groups.keys(), ...this.linked.keys(), ...this.split])) {
			const list = groups.get(path) ?? [];
			const unique = list.length ? this.unique(path) : false;
			if (unique === null) continue;
			if (unique && !this.notes.has(path)) {
				void this.first(path).then(() => this.sync());
				continue;
			}
			const note = unique ? this.notes.get(path) : null;
			if (!note) {
				this.linked.delete(path);
				this.split.delete(path);
				continue;
			}
			const quiet = this.quiet.delete(path);
			const [c] = list;
			if (list.length > 1) {
				if (this.split.has(path)) continue;
				this.split.add(path);
				const wasLinked = this.linked.delete(path);
				if (quiet) continue;
				// Entran juntas y sin nada gastado: la primera empieza con lo de la nota.
				if (!wasLinked && note.size && list.every((x) => !x.used)) {
					this.rewrite(path, (s) => {
						const x = s.combatants.find((y) => y.id === c.id);
						if (x && !x.used) this.put(x, note);
					});
					changed = true;
				}
				notify(T("tracker.usesSplit", { name: this.nameOf(c) }), 8000);
				continue;
			}
			const now = usesOf(c);
			if (this.linked.get(path) === c.id) {
				if (!same(note, now)) this.write(path, diff(note, now), now);
				continue;
			}
			// Recién llegado, o el que queda de varios: manda la nota.
			this.linked.set(path, c.id);
			if (this.split.delete(path)) notify(T("tracker.usesBack", { name: c.name }), 8000);
			if (same(note, now)) continue;
			this.rewriteOnly(path, c.id, (x) => this.put(x, note));
			changed = true;
		}
		if (changed) this.saved();
	}

	private nameOf(c: Combatant): string {
		return this.plugin.tracker.statblockOf(c)?.name ?? c.name;
	}

	private saved(): void {
		void this.plugin.saveSettings();
		this.plugin.events.trigger("combat");
	}

	/** Lo gastado de un combatiente, con las casillas por ronda apuntadas (se vacían al empezar su turno). */
	private put(c: Combatant, uses: Uses): void {
		const used = [...uses].filter(([, n]) => n > 0);
		if (used.length) c.used = Object.fromEntries(used);
		else delete c.used;
		const sb = this.plugin.tracker.statblockOf(c);
		const rounds = sb ? used.map(([k]) => k).filter((k) => ((ref) => ref !== null && isPerRound(sb, ref))(useRef(k))) : [];
		if (rounds.length) c.roundUses = rounds;
		else delete c.roundUses;
	}

	/** Cambia el combate y sus copias de deshacer, sin contar como un paso. */
	private rewrite(path: string, fn: (s: CombatState) => void): void {
		this.plugin.tracker.rewriteHistory(fn, JSON.stringify(path));
	}

	/** Igual, solo donde `id` es la única copia: con varias, cada una llevaba su cuenta. */
	private rewriteOnly(path: string, id: string, fn: (c: Combatant) => void): void {
		this.rewrite(path, (s) => {
			const own = s.combatants.filter((x) => x.statblock === path);
			if (own.length === 1 && own[0].id === id) fn(own[0]);
		});
	}

	/** Escribe en la nota lo que cambió, detrás de lo que se esté escribiendo. */
	private write(path: string, changes: Uses, now: Uses): void {
		this.notes.set(path, now);
		const w = this.writing.get(path) ?? { count: 0, last: Promise.resolve() };
		this.writing.set(path, w);
		w.count++;
		w.last = w.last
			.then(async () => {
				const file = this.file(path);
				if (file) await changeUsed(this.plugin.app, file, changes);
			})
			.catch((e) => console.error("Strakes TTRPG: could not save uses in the note", e))
			.then(() => {
				if (--w.count) return;
				this.writing.delete(path);
				// Lo que haya quedado escrito manda, también si falló.
				return this.refresh(path);
			});
	}

	/** Lee una nota por primera vez (una sola lectura, aunque la pidan varios). */
	private first(path: string): Promise<void> {
		const now = this.loading.get(path) ?? this.refresh(path, true).finally(() => this.loading.delete(path));
		this.loading.set(path, now);
		return now;
	}

	/** Vuelve a leer una nota ya leída y pasa lo que cambió a su combatiente. Con `first`, solo la apunta. */
	private async refresh(path: string, first = false): Promise<void> {
		// Cambió mientras se leía por primera vez.
		if (!first) await this.loading.get(path);
		if (!first && !this.notes.has(path)) return;
		const turn = (this.reads.get(path) ?? 0) + 1;
		this.reads.set(path, turn);
		const file = this.file(path);
		let read: Uses | null = null;
		if (file)
			try {
				const block = findStatblockBlock(await this.plugin.app.vault.cachedRead(file));
				read = block && parseUsed(block.body);
			} catch (e) {
				console.error("Strakes TTRPG: could not read uses from the note", e);
			}
		if (this.reads.get(path) !== turn) return;
		const before = this.notes.get(path);
		// Lo marcado en el tracker mientras se leía va primero; mientras se escribe, al terminar se vuelve a leer.
		if (before) this.sync();
		if (this.writing.has(path)) return;
		this.notes.set(path, read);
		if (first) return;
		const id = this.linked.get(path);
		if (!before || !read || id === undefined) return this.sync();
		const changes = diff(before, read);
		if (!changes.size) return;
		this.rewriteOnly(path, id, (c) => this.put(c, new Map([...usesOf(c), ...changes])));
		this.saved();
	}
}
