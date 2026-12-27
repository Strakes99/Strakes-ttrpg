import type { PaneType } from "obsidian";
import type { TranslationKey } from "../i18n";
import { ConditionModal } from "../initiative/conditionUi";
import type StrakesTTRPG from "../main";
import { createSpellNote } from "../spells/notes";
import { openSpellEditor } from "../spells/SpellEditorView";
import { ArmorModal, RuleModal, WeaponModal } from "../statblock/equipmentUi";
import { createStatblockNote } from "../statblock/notes";
import { openStatblockEditor } from "../statblock/StatblockEditorView";
import { LinkKind, LinkTag, normalizeName } from "./linkTags";

/**
 * Crear lo que falta en un enlace roto al pulsarlo (1.11, punto 5.8), con el nombre de la marca:
 * - un conjuro o una criatura: su nota, sin diálogo, como «Crear conjuro» y «Crear statblock» (carpeta, prefijo y sufijo de
 *   los ajustes) y con su libro, si lo lleva. Abre su formulario en `where`;
 * - lo demás (condición, arma, armadura, maestría, propiedad), que va en los ajustes: el diálogo de crearlo.
 */

/** Lo que dice un enlace roto al pasar el ratón. */
export const CREATE_LABELS: Record<LinkKind, TranslationKey> = {
	spell: "links.createSpell",
	creature: "links.createCreature",
	condition: "links.createCondition",
	weapon: "links.createWeapon",
	armor: "links.createArmor",
	mastery: "links.createMastery",
	property: "links.createProperty",
};

/** Las que se están creando, y un momento después: Obsidian tarda en leer la nota nueva, y un doble clic crearía dos. */
const creating = new Set<string>();
const SETTLE_MS = 2000;

export async function createLinked(plugin: StrakesTTRPG, tag: LinkTag, where: PaneType | boolean): Promise<void> {
	const { app } = plugin;
	const target = { kind: "custom" as const, item: null, name: tag.name };
	switch (tag.kind) {
		case "condition":
			return new ConditionModal(app, plugin, { kind: "custom", cond: null, name: tag.name }).open();
		case "weapon":
			return new WeaponModal(app, plugin, target).open();
		case "armor":
			return new ArmorModal(app, plugin, target).open();
		case "mastery":
		case "property":
			return new RuleModal(app, plugin, tag.kind, target).open();
	}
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
