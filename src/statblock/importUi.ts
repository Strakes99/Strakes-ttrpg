import { App, Modal, normalizePath, stringifyYaml, TFile } from "obsidian";
import { notify } from "../ui/notify";
import { T, TC } from "../i18n";
import type StrakesTTRPG from "../main";
import { modalFooter } from "../ui/modals";
import { STATBLOCK_BLOCK } from "./data";
import { bookLabel, convertMonster, crLabel, isCopy, isMonster, LegendaryGroup, legendaryGroupIndex, missingGroup } from "./import5e";
import { isObj } from "./readers";
import { cleanDraft, collapseProperties, ensureFolder, freeNotePath } from "./notes";

/**
 * Importar desde archivos JSON (formato 5etools, sin nombrarlo en la interfaz): elegir los archivos, escoger en una
 * lista con buscador y casillas, y crear las notas. El diálogo es el mismo para los statblocks (comando «Importar
 * statblocks», 1.4, paso 5; conversión en `import5e.ts`) y los conjuros (1.8, paso 3; `spells/importUi.ts`): lo que
 * cambia va en un `ImportKind` (leer el JSON, los textos, la línea de cada elemento, la nota repetida y cómo se crea).
 */

type Obj = Record<string, unknown>;

/**
 * Un elemento de la lista: su nombre y libro (sin repetir los dos), el libro como se ve (`book`), lo que se ve detrás del
 * nombre y el texto en el que se busca (en minúsculas).
 */
export interface ImportItem {
	name: string;
	source: string;
	book: string;
	meta: string;
	search: string;
}

/** Los textos del diálogo. */
interface ImportTexts {
	title: string;
	empty: string;
	search: string;
	selectVisible: string;
	selectNone: string;
	selectAll: string;
	noMatches: string;
	count: (selected: number, total: number) => string;
	button: (count: number) => string;
	progress: (done: number, total: number) => string;
	done: (count: number) => string;
	doneWithErrors: (count: number, failed: string) => string;
	/** Las que se dejan fuera por ser copias de otras. */
	copies: (count: number) => string;
	duplicatesTitle: string;
	duplicatesDesc: (count: number) => string;
}

/** Lo propio de cada importación. */
interface ImportKind<C extends ImportItem> {
	texts: () => ImportTexts;
	/** Los elementos de un archivo leído. */
	read: (data: unknown) => C[];
	/** La lista del archivo, sin filtrar: para contar las copias (`isCopy`). */
	all: (data: unknown) => unknown[];
	/** Tras leer más archivos (los statblocks rehacen el índice de grupos legendarios). */
	afterRead?: () => void;
	/** Un aviso sobre los elementos marcados (vacío: ninguno). */
	warning?: (selected: C[]) => string;
	folder: () => string;
	/** La nota que ya existe y por la que hay que preguntar antes de importar este elemento (null: ninguna). */
	duplicateOf: (c: C) => TFile | null;
	/** Crea la nota en `folder`. */
	create: (c: C, folder: string) => Promise<TFile>;
}

/** Abre el selector de archivos del sistema (oculto en el documento activo, como «Importar SVG…»). */
function pickJsonFiles(onFiles: (files: File[]) => void): void {
	const input = activeDocument.body.createEl("input", { type: "file", cls: "strakes-file-input", attr: { accept: ".json,application/json", multiple: "" } });
	input.addEventListener("cancel", () => input.remove());
	input.onchange = () => {
		input.remove();
		if (input.files?.length) onFiles(Array.from(input.files));
	};
	input.click();
}

/** Abre el selector de archivos y, con ellos, el diálogo de importación. */
export function openImport<C extends ImportItem>(plugin: StrakesTTRPG, kind: ImportKind<C>): void {
	pickJsonFiles((files) => void new ImportModal(plugin.app, plugin, kind).addFiles(files).then((m) => m.open()));
}

class ImportModal<C extends ImportItem> extends Modal {
	private candidates: C[] = [];
	private selected = new Set<C>();
	private query = "";
	private texts: ImportTexts;
	private emptyEl!: HTMLElement;
	private listEl!: HTMLElement;
	private countEl!: HTMLElement;
	private warnEl!: HTMLElement;
	private importButton: HTMLButtonElement | null = null;
	private busy = false;

	constructor(
		app: App,
		private plugin: StrakesTTRPG,
		private kind: ImportKind<C>,
	) {
		super(app);
		this.texts = kind.texts();
	}

	/** Añade los elementos de más archivos (sin repetir: mismo nombre y libro). */
	async addFiles(files: File[]): Promise<this> {
		const failed: string[] = [];
		let copies = 0;
		const seen = new Set(this.candidates.map((c) => `${c.name}|${c.source}`));
		for (const f of files) {
			let items: C[];
			try {
				const data: unknown = JSON.parse(await f.text());
				items = this.kind.read(data);
				copies += this.kind.all(data).filter(isCopy).length;
			} catch {
				failed.push(f.name);
				continue;
			}
			for (const c of items) {
				if (seen.has(`${c.name}|${c.source}`)) continue;
				seen.add(`${c.name}|${c.source}`);
				this.candidates.push(c);
			}
		}
		if (failed.length) notify(T("sbImport.unreadable", { files: failed.join(", ") }));
		if (copies) notify(this.texts.copies(copies));
		this.candidates.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
		this.kind.afterRead?.();
		if (this.listEl) this.renderList();
		return this;
	}

	onOpen(): void {
		const { contentEl } = this;
		const tx = this.texts;
		this.titleEl.setText(tx.title);
		contentEl.addClass("strakes-import");
		this.emptyEl = contentEl.createEl("p", { cls: "strakes-import-empty-files", text: tx.empty });
		const bar = contentEl.createDiv("strakes-import-bar");
		const search = bar.createEl("input", { type: "search", cls: "strakes-import-search", attr: { placeholder: tx.search } });
		search.addEventListener("input", () => {
			this.query = search.value.trim().toLowerCase();
			this.renderList();
		});
		const button = (text: string, run: () => void) => {
			const b = bar.createEl("button", { text });
			b.addEventListener("click", run);
		};
		button(tx.selectVisible, () => {
			for (const c of this.visible()) this.selected.add(c);
			this.renderList();
		});
		button(tx.selectNone, () => {
			this.selected.clear();
			this.renderList();
		});
		button(T("sbImport.addFiles"), () => pickJsonFiles((files) => void this.addFiles(files)));
		this.warnEl = contentEl.createDiv("strakes-import-warning");
		this.countEl = contentEl.createDiv("strakes-import-count");
		this.listEl = contentEl.createDiv("strakes-import-list");
		// Importar · Cancelar (P8; F15, 11c.3j2).
		modalFooter(this)
			.addButton((b) => {
				this.importButton = b.buttonEl;
				b.setCta().onClick(() => void this.runImport());
			})
			.addButton((b) => b.setButtonText(T("sbImport.cancel")).onClick(() => this.close()));
		this.renderList();
		search.focus();
	}

	private visible(): C[] {
		const q = this.query;
		return q ? this.candidates.filter((c) => c.search.includes(q)) : this.candidates;
	}

	private renderList(): void {
		this.listEl.empty();
		this.emptyEl.toggleClass("is-hidden", this.candidates.length > 0);
		const visible = this.visible();
		for (const c of visible) {
			const row = this.listEl.createEl("label", { cls: "strakes-import-row" });
			const cb = row.createEl("input", { type: "checkbox" });
			cb.checked = this.selected.has(c);
			cb.addEventListener("change", () => {
				if (cb.checked) this.selected.add(c);
				else this.selected.delete(c);
				this.updateCount();
			});
			row.createSpan({ cls: "strakes-import-name", text: c.name });
			row.createSpan({ cls: "strakes-import-meta", text: c.meta });
		}
		if (!visible.length && this.candidates.length) this.listEl.createDiv({ cls: "strakes-import-empty", text: this.texts.noMatches });
		this.updateCount();
	}

	private updateCount(): void {
		this.countEl.setText(this.texts.count(this.selected.size, this.candidates.length));
		if (this.importButton) {
			this.importButton.setText(this.texts.button(this.selected.size));
			this.importButton.disabled = this.busy || this.selected.size === 0;
		}
		const warning = this.kind.warning?.([...this.selected]) ?? "";
		this.warnEl.setText(warning);
		this.warnEl.toggleClass("is-hidden", !warning);
	}

	private async runImport(): Promise<void> {
		if (this.busy || !this.selected.size) return;
		let list = this.candidates.filter((c) => this.selected.has(c));
		// Los que ya tienen nota: se pregunta cuáles importar igualmente (con el libro en el nombre).
		const duplicates = list.filter((c) => this.kind.duplicateOf(c));
		if (duplicates.length) {
			const keep = await confirmDuplicates(this.app, this.kind, this.texts, duplicates);
			if (!keep) return;
			list = list.filter((c) => !duplicates.includes(c) || keep.has(c));
			if (!list.length) return;
		}
		this.busy = true;
		this.updateCount();
		const progress = notify(this.texts.progress(0, list.length), 0, false);
		let folder: string;
		try {
			folder = await ensureFolder(this.plugin, this.kind.folder());
		} catch (e) {
			// Sin carpeta no se importa nada: se dice, y se puede volver a intentar (1.12, punto 24).
			console.error("Strakes TTRPG: could not create the import folder", e);
			progress.hide();
			notify(T("sbImport.folderFailed", { folder: this.kind.folder() }));
			this.busy = false;
			this.updateCount();
			return;
		}
		let done = 0;
		const failed: string[] = [];
		for (const c of list) {
			try {
				await this.kind.create(c, folder);
				done++;
			} catch (e) {
				console.error("Strakes TTRPG: could not import", c.name, e);
				failed.push(c.name);
			}
			if ((done + failed.length) % 10 === 0) progress.setMessage(this.texts.progress(done + failed.length, list.length));
		}
		progress.hide();
		notify(failed.length ? this.texts.doneWithErrors(done, failed.join(", ")) : this.texts.done(done));
		this.busy = false;
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/**
 * El nombre de la nota de un elemento importado: el suyo con el prefijo y el sufijo o, si ya hay una nota con ese nombre
 * en la carpeta, con `label` (el libro) detrás («ST-Aboleth (MM'24)», «SP-Fireball (XPHB)»); si también existe, con un
 * número. Nunca se sobrescribe nada.
 */
export function importedNotePath(plugin: StrakesTTRPG, folder: string, prefix: string, name: string, suffix: string, label: string): string {
	const base = `${prefix}${name}${suffix}`;
	const clean = base.replace(/[\\/:*?"<>|#^[\]]/g, "").trim();
	const at = normalizePath(folder ? `${folder}/${clean}.md` : `${clean}.md`);
	return !plugin.app.vault.getAbstractFileByPath(at) || !label ? freeNotePath(plugin, folder, base) : freeNotePath(plugin, folder, `${prefix}${name} (${label})${suffix}`);
}

/** La nota que ya existe con este nombre (prefijo + nombre + sufijo, en `folder`), si la hay. */
export function existingNote(plugin: StrakesTTRPG, folder: string, prefix: string, name: string, suffix: string): TFile | null {
	const dir = normalizePath(folder.trim() || "/");
	const base = `${prefix}${name}${suffix}`.replace(/[\\/:*?"<>|#^[\]]/g, "").trim();
	const f = plugin.app.vault.getAbstractFileByPath(normalizePath(dir === "/" ? `${base}.md` : `${dir}/${base}.md`));
	return f instanceof TFile ? f : null;
}

/**
 * Segunda lista: los elementos que ya tienen nota (pedido del desarrollador). Nada marcado al abrir; los marcados se
 * importan igualmente, con el libro en el nombre. Devuelve los marcados, o null si se vuelve atrás.
 */
function confirmDuplicates<C extends ImportItem>(app: App, kind: ImportKind<C>, tx: ImportTexts, list: C[]): Promise<Set<C> | null> {
	return new Promise((resolve) => {
		const keep = new Set<C>();
		let done = false;
		const modal = new (class extends Modal {
			onOpen(): void {
				this.titleEl.setText(tx.duplicatesTitle);
				this.contentEl.addClass("strakes-import");
				this.contentEl.createEl("p", { text: tx.duplicatesDesc(list.length) });
				// «Seleccionar todas» y «Ninguna» (pedido del desarrollador, 2026-11-25: al importar un segundo bestiario son cientos).
				const boxes: HTMLInputElement[] = [];
				const bar = this.contentEl.createDiv("strakes-import-bar");
				const setAll = (on: boolean) => {
					keep.clear();
					if (on) for (const c of list) keep.add(c);
					for (const cb of boxes) cb.checked = on;
				};
				bar.createEl("button", { text: tx.selectAll }).addEventListener("click", () => setAll(true));
				bar.createEl("button", { text: tx.selectNone }).addEventListener("click", () => setAll(false));
				const listEl = this.contentEl.createDiv("strakes-import-list");
				for (const c of list) {
					const row = listEl.createEl("label", { cls: "strakes-import-row" });
					const cb = row.createEl("input", { type: "checkbox" });
					boxes.push(cb);
					cb.addEventListener("change", () => (cb.checked ? keep.add(c) : keep.delete(c)));
					row.createSpan({ cls: "strakes-import-name", text: c.name });
					const existing = kind.duplicateOf(c);
					row.createSpan({ cls: "strakes-import-meta", text: [c.book, existing ? T("sbImport.existingNote", { note: existing.basename }) : ""].filter(Boolean).join(" · ") });
				}
				// Continuar · Volver (P8; F15, 11c.3j2).
				modalFooter(this)
					.addButton((b) =>
						b
							.setButtonText(T("sbImport.continue"))
							.setCta()
							.onClick(() => {
								done = true;
								this.close();
							}),
					)
					.addButton((b) => b.setButtonText(T("sbImport.back")).onClick(() => this.close()));
			}
			onClose(): void {
				this.contentEl.empty();
				resolve(done ? keep : null);
			}
		})(app);
		modal.open();
	});
}

// ================================================================ statblocks

interface Creature extends ImportItem {
	monster: Obj;
}

/** Comando «Importar statblocks». */
export function importStatblocks(plugin: StrakesTTRPG): void {
	const rawGroups: unknown[] = [];
	let groups = new Map<string, LegendaryGroup>();
	const s = plugin.settings;
	openImport<Creature>(plugin, {
		texts: () => ({
			title: T("sbImport.title"),
			empty: T("sbImport.noCreatures"),
			search: T("sbImport.search"),
			selectVisible: T("sbImport.selectVisible"),
			selectNone: T("sbImport.selectNone"),
			selectAll: T("sbImport.selectAll"),
			noMatches: T("sbImport.noMatches"),
			count: (selected, total) => T("sbImport.count", { selected, total }),
			button: (count) => T("sbImport.import", { count }),
			progress: (done, total) => T("sbImport.progress", { done, total }),
			done: (count) => T("sbImport.done", { count }),
			doneWithErrors: (count, failed) => T("sbImport.doneWithErrors", { count, failed }),
			copies: (count) => T("sbImport.copies", { count }),
			duplicatesTitle: T("sbImport.duplicatesTitle"),
			duplicatesDesc: (count) => T("sbImport.duplicatesDesc", { count }),
		}),
		// Criaturas (`monster`, o una lista o una criatura sueltas) y grupos legendarios.
		read: (data) => {
			const monsters: Obj[] = [];
			if (Array.isArray(data)) monsters.push(...data.filter(isMonster));
			else if (data && typeof data === "object") {
				const o = data as Obj;
				if (Array.isArray(o.monster)) monsters.push(...o.monster.filter(isMonster));
				if (Array.isArray(o.legendaryGroup)) rawGroups.push(...(o.legendaryGroup as unknown[]));
				if (!Array.isArray(o.monster) && !Array.isArray(o.legendaryGroup) && isMonster(o)) monsters.push(o);
			}
			return monsters.map((m) => {
				const name = String(m.name).trim();
				const source = typeof m.source === "string" ? m.source : "";
				const t = m.type;
				const type = typeof t === "string" ? t : t && typeof t === "object" && typeof (t as Obj).type === "string" ? String((t as Obj).type) : "";
				const cr = crLabel(m);
				return { monster: m, name, source, book: bookLabel(source), meta: [bookLabel(source), cr ? `${TC("statblock.cr")} ${cr}` : "", type].filter(Boolean).join(" · "), search: `${name}\n${source}\n${type}`.toLowerCase() };
			});
		},
		all: (data) => (Array.isArray(data) ? (data as unknown[]) : isObj(data) && Array.isArray(data.monster) ? (data.monster as unknown[]) : [data]),
		afterRead: () => (groups = legendaryGroupIndex(rawGroups)),
		// Criaturas con acciones de guarida o efectos regionales en un archivo que no se ha cargado.
		warning: (selected) => {
			const missing = selected.filter((c) => missingGroup(c.monster, groups)).length;
			return missing ? T("sbImport.missingGroups", { count: missing }) : "";
		},
		folder: () => s.statblockFolder,
		duplicateOf: (c) => existingNote(plugin, s.statblockFolder, s.statblockPrefix, c.name, s.statblockSuffix),
		// Propiedades (limpias y en su orden), el bloque que la dibuja y, debajo, lo que va en el cuerpo (variantes, efectos regionales).
		create: async (c, folder) => {
			const conv = convertMonster(c.monster, { groups, headings: { regionalEffects: TC("statblock.regionalEffects") } });
			const path = importedNotePath(plugin, folder, s.statblockPrefix, conv.name, s.statblockSuffix, conv.source ? bookLabel(conv.source) : "");
			const content = `---\n${stringifyYaml(cleanDraft(conv.data))}---\n\`\`\`${STATBLOCK_BLOCK}\n\`\`\`\n${conv.body ? `\n${conv.body}\n` : ""}`;
			const file = await plugin.app.vault.create(path, content);
			collapseProperties(plugin, file, content);
			return file;
		},
	});
}
