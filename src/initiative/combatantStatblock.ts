import { spellRowFor } from "../spells/layout";
import { Component, TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { linkifyElement } from "../links/linkify";
import { Columns, isStatblock, nameFromNote, readStatblock, Statblock } from "../statblock/data";
import { statblockLayout } from "../statblock/layout";
import type { HpNow, StatblockLayout } from "../statblock/layout";
import { showsCurrentHp, templateFor, usesSpellNotes } from "../statblock/template";
import { renderStatblock, statblockColumns } from "../statblock/render";
import { applyUsed, isPerRound, UseRef, useKey, savedHp } from "../statblock/uses";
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

const hpOf = (plugin: StrakesTTRPG, combatant: Combatant): HpNow => {
	const c = plugin.tracker.withHp(combatant);
	return { current: c.hp, temp: c.tempHp, max: c.maxHp };
};

/** Los PG que enseña la hoja de una nota (1.10, paso 12a): los de su combatiente (con varias copias, el que comparte su cuenta). */
export function trackerHp(plugin: StrakesTTRPG, path: string): HpNow | undefined {
	const own = plugin.settings.combat.combatants.filter((c) => c.statblock === path && !c.ownUses);
	return own.length === 1 ? hpOf(plugin, own[0]) : undefined;
}

/** Los PG que enseña una nota: los de su combatiente o, sin él, los guardados en su bloque (`used`). */
export const noteHp = (plugin: StrakesTTRPG, path: string, used: ReadonlyMap<string, number>): HpNow | undefined => trackerHp(plugin, path) ?? savedHp(used);

/** El statblock de un combatiente, listo para dibujar: con él se sabe también si hay algo nuevo que dibujar. */
export interface CombatantStatblock {
	file: TFile;
	sb: Statblock;
	layout: StatblockLayout;
	/** Las columnas con las que se ve en su nota. */
	columns: Columns;
	/** Su plantilla saca datos de las notas de los conjuros. */
	readsSpells: boolean;
	/** Su plantilla enseña los PG actuales y temporales. */
	readsHp: boolean;
}

/** Lee el statblock de `c` de su nota, con **sus** casillas gastadas (o `used`: en un encuentro guardado, las de su nota, y sus PG). */
export function readCombatantStatblock(plugin: StrakesTTRPG, c: Combatant, src: { file: TFile; fm: Record<string, unknown> }, used?: ReadonlyMap<string, number>): CombatantStatblock {
	const { settings } = plugin;
	const sb = readStatblock(src.fm, nameFromNote(src.file.basename, [settings.statblockPrefix, settings.pcPrefix], settings.statblockSuffix));
	applyUsed(sb, new Map(used ?? Object.entries(c.used ?? {})));
	const template = templateFor(settings, sb.layout);
	const layout = statblockLayout(sb, { template, catalog: settings, spellRow: spellRowFor(plugin.spells, settings), hpNow: used ? savedHp(used) : hpOf(plugin, c) });
	return { file: src.file, sb, layout, columns: statblockColumns(sb, template.columns), readsSpells: usesSpellNotes(template.blocks), readsHp: showsCurrentHp(template.blocks) };
}

/**
 * Dibuja el statblock de `c` en `body`. Marcar una casilla la guarda en el combatiente (`tracker.setUsed`, el del
 * combate o el de un encuentro guardado; null = solo verlas); las por ronda, con `isPerRound`. `columns`: si no caben, la
 * consulta de ancho de `.strakes-stat-wrap` las reduce.
 */
export function drawCombatantStatblock(
	plugin: StrakesTTRPG,
	body: HTMLElement,
	c: Combatant,
	view: CombatantStatblock,
	component: Component,
	columns: Columns,
	tracker: InitiativeTracker | null = plugin.tracker,
): Promise<HTMLElement> {
	// Sin tracker (la ventana de cargar un encuentro), las casillas se ven pero no se marcan.
	const onUse = tracker ? (ref: UseRef, used: number) => tracker.setUsed(c.id, useKey(ref), used, isPerRound(view.sb, ref)) : undefined;
	const onHp = tracker ? (key: "hp" | "tempHp", n: number | null) => tracker.update(c.id, key === "hp" ? { hp: n } : { tempHp: n || null }) : undefined;
	return renderStatblock(plugin.app, body, view.layout, view.file.path, component, columns, onUse, false, (el) => linkifyElement(plugin, el), undefined, undefined, onHp);
}
