import { spellRowFor } from "../spells/layout";
import { Component, TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { linkifyElement } from "../links/linkify";
import { Columns, isStatblock, nameFromNote, readStatblock } from "../statblock/data";
import { statblockLayout } from "../statblock/layout";
import { templateFor } from "../statblock/template";
import { renderStatblock, statblockColumns } from "../statblock/render";
import { applyUsed, isPerRound, UseRef, useKey } from "../statblock/uses";
import { Combatant } from "../types";
import type { InitiativeTracker } from "./tracker";

/**
 * El statblock de un combatiente del tracker (1.5), con **sus** casillas (`Combatant.used`): lo usan la
 * ficha flotante del pergamino de cada fila (`links/linkPopover.ts`) y el statblock del turno
 * (`turnStatblock.ts`: panel en la ventana aparte o ficha flotante).
 */

/** La nota de su statblock y sus propiedades, o null si no tiene, ya no existe o no es un statblock. */
export function combatantStatblockSource(plugin: StrakesTTRPG, c: Combatant): { file: TFile; fm: Record<string, unknown> } | null {
	const file = c.statblock ? plugin.app.vault.getAbstractFileByPath(c.statblock) : null;
	if (!(file instanceof TFile)) return null;
	const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
	return isStatblock(fm) ? { file, fm: fm as Record<string, unknown> } : null;
}

/**
 * Dibuja el statblock de `c` en `body`. Marcar una casilla la guarda en el combatiente (`tracker.setUsed`, el del
 * combate o el de un encuentro guardado; null = solo verlas);
 * las por ronda, con `isPerRound`). `columns`: 1, 2 o `"own"` (las del statblock o su preset). Dos solo si hay
 * sitio: la consulta de ancho de `.strakes-stat-wrap` lo deja en una si no cabe.
 */
export function drawCombatantStatblock(
	plugin: StrakesTTRPG,
	body: HTMLElement,
	c: Combatant,
	src: { file: TFile; fm: Record<string, unknown> },
	component: Component,
	columns: Columns | "own" = 1,
	tracker: InitiativeTracker | null = plugin.tracker,
): Promise<HTMLElement> {
	const { app, settings } = plugin;
	const sb = readStatblock(src.fm, nameFromNote(src.file.basename, [settings.statblockPrefix, settings.pcPrefix], settings.statblockSuffix));
	applyUsed(sb, new Map(Object.entries(c.used ?? {})));
	// Sin tracker (la ventana de cargar un encuentro), las casillas se ven pero no se marcan.
	const onUse = tracker ? (ref: UseRef, used: number) => tracker.setUsed(c.id, useKey(ref), used, isPerRound(sb, ref)) : undefined;
	const template = templateFor(settings, sb.layout);
	const layout = statblockLayout(sb, { template, catalog: settings, spellRow: spellRowFor(plugin.spells) });
	const cols = columns === "own" ? statblockColumns(sb, template.columns) : columns;
	return renderStatblock(app, body, layout, src.file.path, component, cols, onUse, false, (el) => linkifyElement(plugin, el));
}
