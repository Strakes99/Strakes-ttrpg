import { TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { collapseProperties, ensureFolder, freeNotePath } from "../statblock/notes";
import { promptText } from "../ui/modals";
import { DEFAULT_SPELL_SYSTEM, isSpell, readSpell, SPELL_BLOCK } from "./data";
import type { StatblockChoice } from "../initiative/statblockPicker";
import { nameFromNote } from "../statblock/data";
import { importSpells } from "./importUi";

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

/**
 * «Crear conjuro»: pide el nombre y crea la nota (o, con «Importar…», abre el importador). Hasta que exista el formulario de conjuros (paso 5), abre la nota en
 * una pestaña nueva.
 */
export async function newSpell(plugin: StrakesTTRPG): Promise<void> {
	const name = await promptText(plugin.app, T("spell.newTitle"), {
		placeholder: T("spell.newPlaceholder"),
		description: T("spell.newDesc"),
		extra: { text: T("modals.import"), onClick: () => importSpells(plugin) },
	});
	if (!name?.trim()) return;
	const file = await createSpellNote(plugin, name.trim());
	await plugin.app.workspace.getLeaf("tab").openFile(file);
}
