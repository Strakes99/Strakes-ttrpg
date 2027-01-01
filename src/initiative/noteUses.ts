import { TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { derive } from "../statblock/compute";
import { isStatblock, isUnique } from "../statblock/data";
import { changeUsed, findStatblockBlock, HP_KEYS, isHpKey, isPerRound, parseUsed, useRef } from "../statblock/uses";
import { Combatant, CombatState } from "../types";
import { notify } from "../ui/notify";

/**
 * Los usos y los PG en la nota (1.10, paso 12a, punto 6): un PJ o una criatura con «Nombre propio» que está en el
 * tracker lleva una sola cuenta de sus casillas y de sus PG (actuales, temporales y, si no es el de su ficha, el
 * máximo), la de su nota (el bloque `strakes-statblock`; nunca las propiedades).
 *
 * `Combatant.used` sigue siendo lo que leen las fichas, el panel del turno y las copias de deshacer; aquí se mantiene
 * igual que la nota, comparando los dos con lo último que se sabe de ella (`notes`):
 * - si cambió el combatiente (una casilla, los usos por ronda, deshacer), se escribe la diferencia en la nota;
 * - si cambió la nota (sus casillas, «Restablecer usos», el formulario), la diferencia pasa al combatiente y a sus copias
 *   de deshacer, sin contar como un paso. Los PG, solo al combatiente y como un cambio normal, que se puede deshacer: en
 *   las copias, borraría el daño que se quiere deshacer.
 *
 * Con varias copias (decidido el 2026-12-24), la nota sigue con la primera que entró; las demás llevan su cuenta
 * (`Combatant.ownUses`), también si se quita la primera: entonces la nota se queda con lo último de ella. Sin bloque en la
 * nota no hay dónde guardar: el combatiente lleva su cuenta.
 */

type Uses = ReadonlyMap<string, number>;

const same = (a: Uses, b: Uses) => a.size === b.size && [...a].every(([k, n]) => b.get(k) === n);
/** Lo que cambia de `from` a `to`: el valor nuevo de cada clave (null, ya no está). */
const diff = (from: Uses, to: Uses): Map<string, number | null> => new Map([...new Set([...from.keys(), ...to.keys()])].filter((k) => from.get(k) !== to.get(k)).map((k) => [k, to.get(k) ?? null]));
const boxes = (uses: Uses): Uses => new Map([...uses].filter(([k]) => !isHpKey(k)));
const hasHp = (uses: Uses): boolean => [...uses.keys()].some(isHpKey);

export class NoteUses {
	/** Lo gastado de cada nota leída, con lo que se está escribiendo; null, sin bloque. */
	private notes = new Map<string, Uses | null>();
	/** El combatiente que comparte la cuenta con cada nota. */
	private linked = new Map<string, string>();
	/** Las copias con su propia cuenta de las que ya se avisó. */
	private announced = new Set<string>();
	/** Las que ya estaban en el combate al arrancar: sin avisos. */
	private quiet = new Set<string>();
	/** Los PG de la ficha de cada nota: si cambian (sube de nivel), el máximo del combatiente también. */
	private sheets = new Map<string, number | undefined>();
	/** Los que entraron con unos PG escritos: valen ellos, no los de la nota. */
	private typed = new Set<string>();
	/** Los que cambian de statblock con lo suyo decidido: en la nota nueva vale lo de ellos («all») o solo sus PG («hp»). */
	private given = new Map<string, "all" | "hp">();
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
		plugin.registerEvent(app.vault.on("modify", (f) => void (this.concerns(f.path) && this.refresh(f.path))));
		plugin.registerEvent(app.vault.on("rename", (f, old) => this.rename(old, f.path)));
		// Sus propiedades: puede dejar de ser único, o empezar a serlo.
		plugin.registerEvent(
			app.metadataCache.on("changed", (f) => {
				if (!this.concerns(f.path)) return;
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

	/** ¿Tiene que ver con el combate o con lo ya leído? Lo demás no se mira: puede cambiar cualquier nota de la bóveda (V2 del 14b). */
	private concerns(path: string): boolean {
		return this.notes.has(path) || this.loading.has(path) || this.linked.has(path) || this.combatants.some((c) => c.statblock === path);
	}

	/** La nota cambia de ruta: lo que se sabe de ella, también. */
	private rename(from: string, to: string): void {
		for (const map of [this.notes, this.linked, this.sheets, this.writing] as Map<string, unknown>[])
			if (map.has(from)) {
				map.set(to, map.get(from));
				map.delete(from);
			}
		if (this.quiet.delete(from)) this.quiet.add(to);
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
	 * Entran en el combate (o cambian de statblock), en este orden: si su nota ya tiene combatiente, son copias con su propia
	 * cuenta. Lo llama el tracker antes de apuntar el paso de deshacer.
	 */
	arrive(list: readonly Combatant[]): void {
		const taken = new Set(this.combatants.filter((c) => !list.includes(c) && !c.ownUses).map((c) => c.statblock));
		for (const c of list) {
			if (!c.statblock || c.ownUses || this.unique(c.statblock) !== true || this.notes.get(c.statblock) === null) continue;
			if (taken.has(c.statblock)) c.ownUses = true;
			else taken.add(c.statblock);
		}
	}

	/**
	 * ¿Están en su nota los usos de `c`, uno de `list` (los de un encuentro guardado)? Con varios, solo los del primero; con
	 * cantidad, no. Sin haberla leído aún se supone que sí, y se avisa con «combat» si resulta que no tiene bloque.
	 */
	inNote(c: Combatant, list: readonly Combatant[]): boolean {
		const path = c.statblock;
		if (!path || (c.count ?? 1) > 1 || c.ownUses || (list.find((x) => x.statblock === path && !x.ownUses) ?? c).id !== c.id || this.unique(path) !== true) return false;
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
		for (const path of new Set([...groups.keys(), ...this.linked.keys()])) {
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
				continue;
			}
			// La que ya estaba; si no, la primera (las que entran juntas ya vienen marcadas por `arrive`).
			const free = list.filter((x) => !x.ownUses).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
			const c = free.find((x) => x.id === this.linked.get(path)) ?? free[0];
			const extra = new Set(free.filter((x) => x !== c).map((x) => x.id));
			if (extra.size) {
				this.rewrite(path, (s) => {
					for (const x of s.combatants) if (extra.has(x.id)) x.ownUses = true;
				});
				changed = true;
			}
			const quiet = this.quiet.delete(path);
			const copies = list.filter((x) => x.ownUses && !this.announced.has(x.id));
			for (const x of copies) this.announced.add(x.id);
			if (!c) {
				this.linked.delete(path);
				continue;
			}
			if (copies.length && !quiet) notify(T("tracker.usesSplit", { name: c.name, list: copies.map((x) => x.name).join(", ") }), 8000);
			if (this.linked.get(path) === c.id) {
				if (this.followSheet(path, c)) changed = true;
				this.writeChanges(path, note, c);
				continue;
			}
			// Recién llegado: manda la nota.
			this.linked.set(path, c.id);
			this.sheets.set(path, this.sheetHp(c));
			const typed = this.typed.delete(c.id);
			const given = this.given.get(c.id);
			this.given.delete(c.id);
			if (given !== "all" && !same(note, this.usesOf(c))) {
				this.rewriteOnly(path, c.id, (x, live) => {
					this.put(x, note);
					if (live && !given) this.putHp(x, note, typed);
				});
				changed = true;
			}
			// Sin PG en la nota (o con otros escritos al añadirlo), los suyos pasan a ella.
			this.writeChanges(path, note, c);
		}
		if (changed) this.saved();
	}

	/** Lo que un combatiente tiene que decir en su nota: sus casillas y sus PG. */
	private usesOf(c: Combatant): Uses {
		const out = new Map(Object.entries(c.used ?? {}));
		if (c.hp !== null) out.set(HP_KEYS.current, c.hp);
		if (c.tempHp) out.set(HP_KEYS.temp, c.tempHp);
		if (c.maxHp !== null && c.maxHp > 0 && c.maxHp !== this.sheetHp(c)) out.set(HP_KEYS.max, c.maxHp);
		return out;
	}

	private writeChanges(path: string, note: Uses, c: Combatant): void {
		const now = this.usesOf(c);
		if (!same(note, now)) this.write(path, diff(note, now), now);
	}

	/** Los PG de su ficha, si son un número. */
	private sheetHp(c: Combatant): number | undefined {
		const sb = this.plugin.tracker.statblockOf(c);
		const hp = sb ? derive(sb).hp : undefined;
		return typeof hp === "number" ? hp : undefined;
	}

	/** Si cambiaron los PG de la ficha y el combatiente tenía ese máximo, el nuevo (también al deshacer). */
	private followSheet(path: string, c: Combatant): boolean {
		const old = this.sheets.get(path);
		const now = this.sheetHp(c);
		// Vacíos (se están cambiando en el formulario): se recuerdan los de antes, para seguir a los nuevos (F3 del 14b).
		if (now === undefined) return false;
		this.sheets.set(path, now);
		if (old === undefined || old === now || c.maxHp !== old) return false;
		this.rewriteOnly(path, c.id, (x) => {
			if (x.maxHp === old) x.maxHp = now;
		});
		return true;
	}

	/** Los PG de la nota en su combatiente; si no tiene, o con unos escritos al añadirlo (`typed`), se quedan los suyos. */
	private putHp(c: Combatant, note: Uses, typed = false): void {
		const sheet = this.sheetHp(c);
		if (typed) {
			// 31 escritos en quien tiene 44: 31 de 44.
			if (c.hp !== null && sheet !== undefined && c.hp < sheet) c.maxHp = sheet;
		} else if (hasHp(note)) Object.assign(c, this.hpFrom(c, note));
	}

	private hpFrom(c: Combatant, note: Uses): Pick<Combatant, "hp" | "maxHp" | "tempHp"> {
		const maxHp = note.get(HP_KEYS.max) ?? this.sheetHp(c) ?? c.maxHp;
		return { hp: note.get(HP_KEYS.current) ?? null, maxHp, tempHp: note.get(HP_KEYS.temp) ?? null };
	}

	/** Este combatiente entra con unos PG escritos a mano. */
	keepHp(id: string): void {
		this.typed.add(id);
	}

	/** Lo que hay en la nota de la forma a la que va a cambiar `id`; null, si no va a llevar su cuenta. */
	async formNote(path: string, id: string): Promise<Uses | null> {
		if (this.unique(path) !== true) return null;
		if (!this.notes.has(path)) await this.first(path);
		if (this.combatants.some((c) => c.id !== id && c.statblock === path && !c.ownUses)) return null;
		return this.notes.get(path) ?? null;
	}

	/** Cambia de statblock: qué vale en la nota nueva, si no es lo de ella. */
	give(id: string, what: "all" | "hp" | null): void {
		// Los PG escritos al añadirlo eran para el statblock de entonces.
		this.typed.delete(id);
		if (what) this.given.set(id, what);
		else this.given.delete(id);
	}

	/**
	 * Al deshacer un cambio de statblock, la nota de la forma que se deja vuelve a como estaba (`noteBefore`); al rehacerlo,
	 * vale lo que se eligió, que está en el combatiente.
	 */
	stepped(back: boolean, was: readonly Combatant[], now: readonly Combatant[]): void {
		for (const c of was) {
			const path = c.statblock;
			const next = now.find((x) => x.id === c.id);
			if (!next || next.statblock === path) continue;
			this.give(c.id, back || !next.noteBefore ? null : "all");
			const note = path ? this.notes.get(path) : null;
			if (!back || !path || !note || !c.noteBefore || this.linked.get(path) !== c.id) continue;
			const before = new Map(Object.entries(c.noteBefore));
			if (!same(note, before)) this.write(path, diff(note, before), before);
		}
	}

	/** Cambiar los PG desde la nota: los de su combatiente, como en el tracker, o, sin él, los de la nota. */
	async setHp(file: TFile, key: "hp" | "tempHp", n: number | null): Promise<void> {
		const id = this.linked.get(file.path);
		if (id !== undefined && this.combatants.some((c) => c.id === id)) this.plugin.tracker.update(id, key === "hp" ? { hp: n } : { tempHp: n || null });
		else await changeUsed(this.plugin.app, file, new Map([[key === "hp" ? HP_KEYS.current : HP_KEYS.temp, n]]));
	}

	private saved(): void {
		void this.plugin.saveSettings();
		this.plugin.events.trigger("combat");
	}

	/** Lo gastado de un combatiente, con las casillas por ronda apuntadas (se vacían al empezar su turno). */
	private put(c: Combatant, uses: Uses): void {
		const used = [...boxes(uses)].filter(([, n]) => n > 0);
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

	/** Igual, solo en `id`, donde comparte la cuenta con su nota. `live`: el del combate, no una copia. */
	private rewriteOnly(path: string, id: string, fn: (c: Combatant, live: boolean) => void): void {
		this.rewrite(path, (s) => {
			const c = s.combatants.find((x) => x.id === id && x.statblock === path && !x.ownUses);
			if (c) fn(c, s.combatants === this.combatants);
		});
	}

	/** Escribe en la nota lo que cambió, detrás de lo que se esté escribiendo. */
	private write(path: string, changes: ReadonlyMap<string, number | null>, now: Uses): void {
		this.notes.set(path, now);
		// El archivo, no la ruta: puede cambiar de nombre antes de que le toque (F7 del 14b).
		const file = this.file(path);
		const w = this.writing.get(path) ?? { count: 0, last: Promise.resolve() };
		this.writing.set(path, w);
		w.count++;
		w.last = w.last
			.then(async () => {
				if (file) await changeUsed(this.plugin.app, file, changes);
			})
			.catch((e) => console.error("Strakes TTRPG: could not save uses in the note", e))
			.then(() => {
				if (--w.count) return;
				const at = file?.path ?? path;
				this.writing.delete(at);
				// Lo que haya quedado escrito manda, también si falló.
				return this.refresh(at);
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
		// Cambió de nombre mientras se leía.
		if (file && file.path !== path) return this.refresh(file.path, first);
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
		this.rewriteOnly(path, id, (c) => {
			const uses = new Map(Object.entries(c.used ?? {}));
			for (const [k, n] of changes) if (n === null) uses.delete(k);
				else uses.set(k, n);
			this.put(c, uses);
		});
		const c = this.combatants.find((x) => x.id === id);
		if (c && [...changes.keys()].some(isHpKey)) this.plugin.tracker.update(id, this.hpFrom(c, read));
		this.saved();
	}
}
