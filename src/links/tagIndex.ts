import { TAbstractFile, TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { countUses, TagUse, tagUses, UseCounts } from "./linkSuggest";

/**
 * Las marcas de criaturas, conjuros y condiciones escritas en la bóveda (1.9, paso 4), para sugerir los nombres que se usan
 * sin nota (`brokenEntries`). Obsidian no indexa estas marcas: se leen las notas la primera vez que hacen falta (al abrir las
 * sugerencias de nombres) y, desde entonces, solo la nota que se guarda, borra o renombra.
 */
export class TagIndex {
	private perFile = new Map<string, TagUse[]>();
	private counts: UseCounts = new Map();
	private building: Promise<void> | null = null;
	private built = false;

	constructor(private plugin: StrakesTTRPG) {
		const { vault } = plugin.app;
		plugin.registerEvent(vault.on("modify", (f) => void this.update(f)));
		plugin.registerEvent(vault.on("create", (f) => void this.update(f)));
		plugin.registerEvent(vault.on("delete", (f) => this.set(f.path, [])));
		plugin.registerEvent(
			vault.on("rename", (f, oldPath) => {
				const uses = this.perFile.get(oldPath);
				if (!uses) return;
				this.perFile.delete(oldPath);
				this.perFile.set(f.path, uses);
			}),
		);
	}

	/** La cuenta de todas las marcas (se construye la primera vez). */
	async all(): Promise<UseCounts> {
		this.building ??= this.build().catch((e) => {
			// Que no se quede roto hasta reiniciar: la próxima vez se vuelve a intentar.
			console.error("Strakes TTRPG: could not index the link tags", e);
			this.building = null;
		});
		await this.building;
		return this.counts;
	}

	/** La cuenta si ya está hecha (para las sugerencias que no pueden esperar); si no, empieza a hacerla y devuelve null. */
	ready(): UseCounts | null {
		if (this.built) return this.counts;
		void this.all();
		return null;
	}

	/** Las marcas que el índice tiene de una nota (para quitarlas y poner las de lo que se está escribiendo). */
	usesOf(path: string): TagUse[] {
		return this.perFile.get(path) ?? [];
	}

	private async build(): Promise<void> {
		const { vault } = this.plugin.app;
		for (const file of vault.getMarkdownFiles()) {
			// Una nota que ya no está (borrada mientras se leían las demás, p. ej. al sincronizar) se salta.
			let text: string;
			try {
				text = await vault.cachedRead(file);
			} catch {
				continue;
			}
			if (vault.getAbstractFileByPath(file.path) === file) this.set(file.path, tagUses(text));
		}
		this.built = true;
	}

	/** Una nota guardada o creada: sus marcas de nuevo (solo si el índice ya está hecho o haciéndose). */
	private async update(f: TAbstractFile): Promise<void> {
		if (!this.building || !(f instanceof TFile) || f.extension !== "md") return;
		try {
			this.set(f.path, tagUses(await this.plugin.app.vault.cachedRead(f)));
		} catch {
			// Ya no está: lo quita su evento «delete».
		}
	}

	private set(path: string, uses: TagUse[]): void {
		const old = this.perFile.get(path);
		if (old) countUses(this.counts, old, -1);
		if (uses.length) {
			this.perFile.set(path, uses);
			countUses(this.counts, uses);
		} else this.perFile.delete(path);
	}
}
