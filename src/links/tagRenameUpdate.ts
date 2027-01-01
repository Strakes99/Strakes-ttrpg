import { App, TFile } from "obsidian";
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
		const [prefix, suffix]: [string | string[], string] = kind === "creature" ? [[s.statblockPrefix, s.pcPrefix], s.statblockSuffix] : [s.spellPrefix, s.spellSuffix];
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

	const { links, notes: changedNotes } = await rewriteTagsInFiles(app, app.vault.getMarkdownFiles(), (text) => renameTagsInText(text, renames));
	if (links) notify(T("links.renamedTags", { count: links, notes: T("links.notesCount", { count: changedNotes }) }));
}

/** Cambia las marcas de un texto (de las propiedades o del resto de la nota) y dice cuántas cambió. */
type TagRewrite = (text: string) => { text: string; count: number };

/**
 * Aplica un cambio de marcas a unas notas: las propiedades, con `processFrontMatter`; el resto, con `vault.process`.
 * Devuelve cuántas marcas cambió y en cuántas notas. Lo usan el renombrado y la reparación desde Broken Link Repair.
 */
export async function rewriteTagsInFiles(app: App, files: TFile[], rewrite: TagRewrite): Promise<{ links: number; notes: number }> {
	let links = 0;
	let notes = 0;
	for (const file of files) {
		let text: string;
		try {
			text = await app.vault.cachedRead(file);
		} catch {
			continue; // Borrada mientras se revisaban las demás.
		}
		if (!text.includes("{@")) continue;
		const end = frontmatterEnd(text);
		// Las propiedades se miran ya leídas: un texto YAML puede no estar escrito igual que su valor.
		const fm: unknown = end ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const inProps = fm && typeof fm === "object" ? rewriteInValues(structuredClone(fm) as Record<string, unknown>, rewrite) > 0 : rewrite(text.slice(0, end)).count > 0;
		const inBody = rewrite(text.slice(end)).count > 0;
		if (!inProps && !inBody) continue;
		let changed = 0;
		const fail = (e: unknown) => console.error(`Strakes TTRPG: could not update the links of ${file.path}`, e);
		// Por separado: unas propiedades que no se pueden leer (YAML roto) no impiden cambiar el resto de la nota.
		if (inProps)
			await app.fileManager
				.processFrontMatter(file, (props: Record<string, unknown>) => {
					changed += rewriteInValues(props, rewrite);
				})
				.catch(fail);
		if (inBody)
			await app.vault
				.process(file, (t) => {
					const e = frontmatterEnd(t);
					const body = rewrite(t.slice(e));
					changed += body.count;
					return t.slice(0, e) + body.text;
				})
				.catch(fail);
		links += changed;
		if (changed) notes++;
	}
	return { links, notes };
}

/** Cambia las marcas en todos los textos de unas propiedades (listas y objetos dentro); devuelve cuántas. */
function rewriteInValues(obj: Record<string, unknown> | unknown[], rewrite: TagRewrite): number {
	const entries: [string | number, unknown][] = Array.isArray(obj) ? obj.map((v, i) => [i, v]) : Object.entries(obj);
	let count = 0;
	for (const [k, v] of entries) {
		if (typeof v === "string") {
			const r = rewrite(v);
			count += r.count;
			if (r.text !== v) (obj as Record<string | number, unknown>)[k] = r.text;
		} else if (v && typeof v === "object") count += rewriteInValues(v as Record<string, unknown> | unknown[], rewrite);
	}
	return count;
}
