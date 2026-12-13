import { AbstractInputSuggest, App, FuzzySuggestModal, TFile } from "obsidian";
import { isStatblock, nameFromNote, readStatblock, Statblock } from "../statblock/data";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { normalizeName } from "../links/linkTags";
import { bookLabel } from "../statblock/import5e";

/**
 * Elegir el statblock de un combatiente (1.5, §11): las sugerencias del campo de nombre del alta y la
 * ventana del botón de pergamino (para un nombre distinto del de la criatura, p. ej. «Strahd» con el
 * statblock de Vampiro).
 */

/** Una nota de statblock para elegirla: el nombre de la criatura y, debajo, la nota (con su libro). */
export interface StatblockChoice {
	file: TFile;
	name: string;
	detail: string;
}

export function statblockChoices(plugin: StrakesTTRPG): StatblockChoice[] {
	return plugin.creatures.notes().map((n) => ({
		file: n.file,
		name: n.name.trim() || n.noteNames[0],
		detail: n.source.trim() ? `${n.file.basename} · ${bookLabel(n.source.trim())}` : n.file.basename,
	}));
}

const matches = (c: StatblockChoice, query: string) => {
	const q = normalizeName(query);
	return !!q && (normalizeName(c.name).includes(q) || normalizeName(c.file.basename).includes(q));
};

/** Sugerencias de statblocks mientras se escribe el nombre. Elegir una lo vincula (`onPick`). */
export class StatblockSuggest extends AbstractInputSuggest<StatblockChoice> {
	constructor(
		app: App,
		input: HTMLInputElement,
		private plugin: StrakesTTRPG,
		private onPick: (choice: StatblockChoice) => void,
	) {
		super(app, input);
		this.limit = 30;
	}

	getSuggestions(query: string): StatblockChoice[] {
		return statblockChoices(this.plugin).filter((c) => matches(c, query));
	}

	renderSuggestion(c: StatblockChoice, el: HTMLElement): void {
		el.createDiv({ text: c.name });
		el.createDiv({ cls: "strakes-suggest-detail", text: c.detail });
	}

	selectSuggestion(c: StatblockChoice): void {
		this.onPick(c);
		this.close();
	}
}

/**
 * La ventana del botón de pergamino: buscar y elegir un statblock. Con `items` y `placeholder`, otras notas (los
 * conjuros de la vista previa del editor de plantillas, 1.8, paso 4).
 */
export class StatblockPickerModal extends FuzzySuggestModal<StatblockChoice> {
	constructor(
		app: App,
		private plugin: StrakesTTRPG,
		private onPick: (choice: StatblockChoice) => void,
		private items?: () => StatblockChoice[],
		placeholder?: string,
	) {
		super(app);
		this.setPlaceholder(placeholder ?? T("initiativeView.chooseStatblockPlaceholder"));
	}

	getItems(): StatblockChoice[] {
		return this.items ? this.items() : statblockChoices(this.plugin);
	}

	getItemText(c: StatblockChoice): string {
		return `${c.name} (${c.detail})`;
	}

	onChooseItem(c: StatblockChoice): void {
		this.onPick(c);
	}
}

/** El statblock de una nota (por su ruta), o null si ya no existe o no es un statblock. */
export function statblockAt(plugin: StrakesTTRPG, path: string): Statblock | null {
	const file = plugin.app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return null;
	const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
	if (!isStatblock(fm)) return null;
	const s = plugin.settings;
	return readStatblock(fm as Record<string, unknown>, nameFromNote(file.basename, [s.statblockPrefix, s.pcPrefix], s.statblockSuffix));
}
