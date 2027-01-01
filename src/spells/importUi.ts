import { stringifyYaml } from "obsidian";
import { T, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { existingNote, ImportItem, importedNotePath, openImport } from "../statblock/importUi";
import { collapseProperties } from "../statblock/notes";
import { SPELL_BLOCK } from "./data";
import { convertSpell, isSpellJson, spellDuplicate, spellSummary } from "./import5e";

/**
 * Comando «Importar conjuros» (1.8, paso 3; maqueta final de conjuros, sección 7), con el diálogo de los statblocks
 * (`statblock/importUi.ts`). Cada conjuro en la lista: su libro, su nivel («Truco», «Nivel 2»), su escuela y si es ritual.
 * **Nombre repetido:** si ya hay una nota con ese nombre de otro libro, la nueva lleva el libro detrás sin preguntar
 * («SP-Fireball (XPHB)»); si es del mismo libro (o sin libro), o si ya está la del libro, se pregunta, como en los
 * statblocks (`spellDuplicate`).
 */

type Obj = Record<string, unknown>;

interface SpellItem extends ImportItem {
	spell: Obj;
}

/** Los conjuros de un archivo, sin filtrar. */
function listOf(data: unknown): unknown[] {
	const o = data && typeof data === "object" && !Array.isArray(data) ? (data as Obj) : null;
	return Array.isArray(data) ? data : Array.isArray(o?.spell) ? (o.spell as unknown[]) : [data];
}

export function importSpells(plugin: StrakesTTRPG): void {
	const s = plugin.settings;
	openImport<SpellItem>(plugin, {
		texts: () => ({
			title: T("spellImport.title"),
			empty: T("spellImport.empty"),
			search: T("spellImport.search"),
			selectVisible: T("spellImport.selectVisible"),
			selectNone: T("spellImport.selectNone"),
			selectAll: T("spellImport.selectAll"),
			noMatches: T("spellImport.noMatches"),
			count: (selected, total) => T("spellImport.count", { selected, total }),
			button: (count) => T("spellImport.import", { count }),
			progress: (done, total) => T("spellImport.progress", { done, total }),
			done: (count) => T("spellImport.done", { count }),
			doneWithErrors: (count, failed) => T("spellImport.doneWithErrors", { count, failed }),
			copies: (count) => T("spellImport.copies", { count }),
			duplicatesTitle: T("spellImport.duplicatesTitle"),
			duplicatesDesc: (count) => T("spellImport.duplicatesDesc", { count }),
		}),
		// Conjuros (`spell`, o una lista o un conjuro sueltos).
		all: listOf,
		read: (data) => {
			return listOf(data).filter(isSpellJson).map((sp) => {
				const name = String(sp.name).trim();
				const source = typeof sp.source === "string" ? sp.source : "";
				const { level, school, ritual } = spellSummary(sp);
				const schoolName = school ? T(`spell.school.${school}` as TranslationKey) : "";
				const levelText = level === 0 ? T("spell.cantrip") : T("spell.levelOnly", { level });
				return {
					spell: sp,
					name,
					source,
					book: source,
					meta: [source, levelText, schoolName, ritual ? T("spell.ritualCast") : ""].filter(Boolean).join(" · "),
					search: `${name}\n${source}\n${schoolName}`.toLowerCase(),
				};
			});
		},
		folder: () => s.spellFolder,
		duplicateOf: (c) =>
			spellDuplicate(
				(name) => existingNote(plugin, s.spellFolder, s.spellPrefix, name, s.spellSuffix),
				(file) => plugin.app.metadataCache.getFileCache(file)?.frontmatter?.source,
				c.name,
				c.source,
			),
		create: async (c, folder) => {
			const conv = convertSpell(c.spell);
			const path = importedNotePath(plugin, folder, s.spellPrefix, conv.name, s.spellSuffix, conv.source);
			const content = `---\n${stringifyYaml(conv.data)}---\n\`\`\`${SPELL_BLOCK}\n\`\`\`\n`;
			const file = await plugin.app.vault.create(path, content);
			collapseProperties(plugin, file, content);
			return file;
		},
	});
}
