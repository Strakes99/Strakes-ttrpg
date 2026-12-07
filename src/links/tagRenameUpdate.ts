import { TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { isSpell } from "../spells/data";
import { isStatblock, nameFromNote } from "../statblock/data";
import { notify } from "../ui/notify";
import { CreatureNote, creatureLookup } from "./linkResolve";
import { frontmatterEnd, renameTagsInText, TagRename } from "./renameTags";

/**
 * Actualizar las marcas al renombrar una nota de criatura o de conjuro (1.9, paso 6; decidido: solo, con un aviso, como
 * Obsidian con `[[…]]`). `main.ts` agrupa los renombrados (mover una carpeta da uno por archivo) y llama aquí. Mover sin
 * cambiar el nombre no cambia nada. Se busca en todas las notas; las propiedades se cambian con `processFrontMatter` (un
 * nombre con «'» rompería un texto YAML entre comillas simples) y el resto, con `vault.process`.
 */
export async function updateTagsAfterRenames(plugin: StrakesTTRPG, renamed: { file: TFile; oldPath: string }[]): Promise<void> {
	const { app, settings: s } = plugin;
	const oldBase = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");
	const notes = renamed.filter(({ file, oldPath }) => file.extension === "md" && oldBase(oldPath) !== file.basename);
	const renames: TagRename[] = [];
	for (const kind of ["creature", "spell"] as const) {
		const isKind = kind === "creature" ? isStatblock : isSpell;
		const [prefix, suffix] = kind === "creature" ? [s.statblockPrefix, s.statblockSuffix] : [s.spellPrefix, s.spellSuffix];
		const mine = notes.filter(({ file }) => isKind(app.metadataCache.getFileCache(file)?.frontmatter));
		if (!mine.length) continue;
		const now: CreatureNote<TFile>[] = kind === "creature" ? plugin.creatures.notes() : plugin.spells.notes();
		// Las mismas notas con los nombres de antes: así se sabe a qué llevaba cada marca.
		const before = now.map((n) => {
			const r = mine.find((x) => x.file === n.file);
			return r ? { ...n, noteNames: [nameFromNote(oldBase(r.oldPath), prefix, suffix), oldBase(r.oldPath)] } : n;
		});
		const lookBefore = creatureLookup(before);
		for (const { file, oldPath } of mine)
			renames.push({
				kind,
				before: (name, source) => lookBefore(name, source) === file,
				oldFull: oldBase(oldPath),
				oldShort: nameFromNote(oldBase(oldPath), prefix, suffix),
				newFull: file.basename,
				newShort: nameFromNote(file.basename, prefix, suffix),
			});
	}
	if (!renames.length) return;

	let links = 0;
	let changedNotes = 0;
	for (const file of app.vault.getMarkdownFiles()) {
		const text = await app.vault.cachedRead(file);
		if (!text.includes("{@")) continue;
		const end = frontmatterEnd(text);
		const inProps = renameTagsInText(text.slice(0, end), renames).count;
		const inBody = renameTagsInText(text.slice(end), renames).count;
		if (!inProps && !inBody) continue;
		try {
			if (inProps) await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => renameInValues(fm, renames));
			if (inBody)
				await app.vault.process(file, (t) => {
					const e = frontmatterEnd(t);
					return t.slice(0, e) + renameTagsInText(t.slice(e), renames).text;
				});
			links += inProps + inBody;
			changedNotes++;
		} catch (e) {
			console.error(`Strakes TTRPG: could not update the links of ${file.path}`, e);
		}
	}
	if (links) notify(T("links.renamedTags", { count: links, notes: T("links.notesCount", { count: changedNotes }) }));
}

/** Cambia las marcas en todos los textos de unas propiedades (listas y objetos dentro). */
function renameInValues(obj: Record<string, unknown> | unknown[], renames: TagRename[]): void {
	const entries: [string | number, unknown][] = Array.isArray(obj) ? obj.map((v, i) => [i, v]) : Object.entries(obj);
	for (const [k, v] of entries) {
		let value: unknown = v;
		if (typeof v === "string") value = renameTagsInText(v, renames).text;
		else if (v && typeof v === "object") renameInValues(v as Record<string, unknown> | unknown[], renames);
		if (value !== v) (obj as Record<string | number, unknown>)[k] = value;
	}
}
