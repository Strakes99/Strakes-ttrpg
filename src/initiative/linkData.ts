/** Las rutas de las notas y los mapas enlazados a un combate o a un encuentro guardado (1.12, paso 5): `links`. */
interface Linked {
	links?: string[];
}

/** Pone los enlaces, sin repetir; sin ninguno, la propiedad no queda. */
export function setLinks(state: Linked, links: readonly string[] | undefined): void {
	if (links?.length) state.links = [...new Set(links)];
	else delete state.links;
}

/** Cambia las rutas de los archivos renombrados o movidos. Devuelve si cambió alguna. */
export function renameLinks(state: Linked, renames: ReadonlyMap<string, string>): boolean {
	if (!state.links?.some((p) => renames.has(p))) return false;
	setLinks(state, state.links.map((p) => renames.get(p) ?? p));
	return true;
}
