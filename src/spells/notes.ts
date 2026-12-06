import { TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { collapseProperties, ensureFolder, freeNotePath } from "../statblock/notes";
import { promptText } from "../ui/modals";
import { DEFAULT_SPELL_SYSTEM, isSpell, readSpell, SPELL_BLOCK } from "./data";
import type { StatblockChoice } from "../initiative/statblockPicker";
import { nameFromNote } from "../statblock/data";
import { importSpells } from "./importUi";
import { openSpellEditor } from "./SpellEditorView";

/** Las propiedades de una nota de conjuro (con `spell`), o null si no lo es. */
export function spellFrontmatter(plugin: StrakesTTRPG, file: TFile | null): Record<string, unknown> | null {
	if (!file || file.extension !== "md") return null;
	const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
	return isSpell(fm) ? (fm as Record<string, unknown>) : null;
}

/**
 * Crea la nota de un conjuro (1.8, paso 1) en la carpeta de los ajustes, con su prefijo y sufijo, sin sobrescribir
 * nada (con un número si ya existe), con `spell` y `name` y el bloque que lo dibuja. Las propiedades quedan plegadas,
 * como en los statblocks.
 */
export async function createSpellNote(plugin: StrakesTTRPG, name: string, folder?: string): Promise<TFile> {
	const s = plugin.settings;
	const dir = await ensureFolder(plugin, folder ?? s.spellFolder);
	const path = freeNotePath(plugin, dir, `${s.spellPrefix}${name}${s.spellSuffix}`);
	const file = await plugin.app.vault.create(path, `\`\`\`${SPELL_BLOCK}\n\`\`\`\n`);
	await plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		fm.spell = DEFAULT_SPELL_SYSTEM;
		fm.name = name;
	});
	collapseProperties(plugin, file, await plugin.app.vault.read(file));
	return file;
}

/**
 * Las notas de conjuro para elegir una (la vista previa del editor de plantillas, 1.8, paso 4): el nombre del conjuro y,
 * debajo, la nota con su libro. Por nombre.
 */
export function spellChoices(plugin: StrakesTTRPG): StatblockChoice[] {
	const s = plugin.settings;
	return plugin.app.vault
		.getMarkdownFiles()
		.flatMap((file) => {
			const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
			if (!isSpell(fm)) return [];
			const sp = readSpell(fm as Record<string, unknown>, nameFromNote(file.basename, s.spellPrefix, s.spellSuffix));
			return [{ file, name: sp.name || file.basename, detail: sp.source ? `${file.basename} · ${sp.source}` : file.basename }];
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** «Nuevo conjuro»: pide el nombre, crea la nota y abre su formulario (o, con «Importar…», abre el importador). */
export async function newSpell(plugin: StrakesTTRPG): Promise<void> {
	const name = await promptText(plugin.app, T("spell.newTitle"), {
		placeholder: T("spell.newPlaceholder"),
		description: T("spell.newDesc"),
		extra: { text: T("modals.import"), onClick: () => importSpells(plugin) },
	});
	if (!name?.trim()) return;
	const file = await createSpellNote(plugin, name.trim());
	await openSpellEditor(plugin, file);
}
