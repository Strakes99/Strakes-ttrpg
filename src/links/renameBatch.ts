/** Espera tras el último renombrado antes de aplicarlos (agrupa los de una carpeta movida). */
const RENAME_BATCH_MS = 500;

/**
 * Los renombrados de un mismo tipo (encuentros, marcas de enlace o mapas), agrupados: mover una carpeta da uno por archivo. Una
 * pasada empieza cuando ha acabado la anterior: dos a la vez se pisarían, y un segundo renombrado de la misma nota dejaría el
 * nombre de en medio (1.12, punto 31). Al desactivar el plugin se aplica lo pendiente (`flush`).
 */
export class RenameBatch<T> {
	private items: T[] = [];
	private timer: number | null = null;
	private work: Promise<void> = Promise.resolve();

	constructor(private run: (items: T[]) => Promise<void>) {}

	push(item: T): void {
		this.items.push(item);
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.flush(), RENAME_BATCH_MS);
	}

	/** Aplica ya lo pendiente. La promesa acaba con la pasada. */
	flush(): Promise<void> {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		const batch = this.items;
		this.items = [];
		if (batch.length)
			this.work = this.work
				.then(() => this.run(batch))
				.catch((e: unknown) => console.error("Strakes TTRPG: could not update the links after a rename", e));
		return this.work;
	}
}
