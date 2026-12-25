import type { App, TFile } from "obsidian";
import type { Combatant } from "../types";

/**
 * Si cambiaron las propiedades de la nota de un combatiente (revisión del 14b de la 1.10, V1). Sus PG y sus casillas se
 * escriben en el bloque de la nota (`noteUses.ts`), y eso también cuenta como un cambio de la nota: el tracker se volvía a
 * dibujar por segunda vez con cada uno.
 */
export class NoteProps {
	private known = new Map<string, string>();

	constructor(private app: App) {}

	/** Apunta las propiedades de las notas del combate que no se conocían y olvida las que ya no están en él. */
	learn(combatants: readonly Combatant[]): void {
		const paths = new Set(combatants.flatMap((c) => (c.statblock ? [c.statblock] : [])));
		for (const path of this.known.keys()) if (!paths.has(path)) this.known.delete(path);
		for (const path of paths) {
			const cache = this.known.has(path) ? null : this.app.metadataCache.getCache(path);
			if (cache) this.known.set(path, JSON.stringify(cache.frontmatter ?? null));
		}
	}

	/** ¿Son otras que la última vez? Apunta las de ahora. Una nota que no se conocía, sí. */
	changed(file: TFile, frontmatter: unknown): boolean {
		const now = JSON.stringify(frontmatter ?? null);
		if (this.known.get(file.path) === now) return false;
		this.known.set(file.path, now);
		return true;
	}
}
