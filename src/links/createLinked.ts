import type { PaneType } from "obsidian";
import type StrakesTTRPG from "../main";
import { createSpellNote } from "../spells/notes";
import { openSpellEditor } from "../spells/SpellEditorView";
import { createStatblockNote } from "../statblock/notes";
import { openStatblockEditor } from "../statblock/StatblockEditorView";
import { LinkTag, normalizeName } from "./linkTags";

/**
 * Crear la nota de un enlace roto de conjuro o criatura al pulsarlo (1.11, punto 5.8): sin diálogo, como «Crear conjuro» y
 * «Crear statblock» (carpeta, prefijo y sufijo de los ajustes), con el nombre de la marca y, si lo lleva, su libro. Abre su
 * formulario en `where`.
 */

/** ¿Se puede crear la nota que falta? Solo la de un conjuro o una criatura. */
export const canCreateLinked = (tag: LinkTag): boolean => (tag.kind === "spell" || tag.kind === "creature") && !!tag.name && !tag.path;

/** Las que se están creando, y un momento después: Obsidian tarda en leer la nota nueva, y un doble clic crearía dos. */
const creating = new Set<string>();
const SETTLE_MS = 2000;

export async function createLinked(plugin: StrakesTTRPG, tag: LinkTag, where: PaneType | boolean): Promise<void> {
	const key = [tag.kind, normalizeName(tag.name), tag.source ?? ""].join("\n");
	if (creating.has(key)) return;
	creating.add(key);
	try {
		if (tag.kind === "spell") await openSpellEditor(plugin, await createSpellNote(plugin, tag.name, undefined, tag.source), where);
		else await openStatblockEditor(plugin, await createStatblockNote(plugin, tag.name, tag.source ? { source: tag.source } : {}), where);
	} finally {
		window.setTimeout(() => creating.delete(key), SETTLE_MS);
	}
}
