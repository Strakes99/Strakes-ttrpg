import type { Workspace } from "obsidian";
import type { TranslationKey } from "../i18n";
import type { LinkKind } from "./linkTags";
import { applyConditionColorClass, ConditionLinkColors } from "./conditionColors";
import { damageColorProps, DamageColors } from "../statblock/damageColors";

/**
 * Colores de los enlaces por tipo (1.9, paso 3; página de ajustes «Enlaces»). Cada tipo tiene un color para los enlaces y
 * otro para los rotos; sin elegir, los del tema (`--link-color`, `--link-unresolved-color`). Se aplican como variables CSS
 * en el `body` de cada ventana (la principal, las emergentes y la pantalla de jugadores), que `styles.css` pasa a cada
 * `.strakes-link.is-<tipo>`. Un roto con color propio se ve con ese color, sin la opacidad ni el filtro de los rotos del tema.
 */

/** Los tipos de enlace, en el orden de la página de ajustes (decidido por el desarrollador). */
export const LINK_KINDS: LinkKind[] = ["condition", "creature", "spell", "weapon", "armor", "mastery", "property"];

export type LinkColors = Partial<Record<LinkKind, string>>;

/** El nombre de cada tipo de enlace (página «Enlaces» y sugerencias de las marcas). */
export const LINK_KIND_LABEL: Record<LinkKind, TranslationKey> = {
	condition: "settings.linkKind.condition",
	creature: "settings.linkKind.creature",
	spell: "settings.linkKind.spell",
	weapon: "settings.linkKind.weapon",
	armor: "settings.linkKind.armor",
	mastery: "settings.linkKind.mastery",
	property: "settings.linkKind.property",
};

/** Las variables CSS de los colores elegidos; las vacías quitan la variable (vuelve el color del tema). */
export function linkColorProps(colors: LinkColors, broken: LinkColors): Record<string, string> {
	const props: Record<string, string> = {};
	for (const kind of LINK_KINDS) {
		const b = broken[kind] ?? "";
		props[`--strakes-link-${kind}`] = colors[kind] ?? "";
		props[`--strakes-link-broken-${kind}`] = b;
		props[`--strakes-link-broken-opacity-${kind}`] = b ? "1" : "";
		props[`--strakes-link-broken-filter-${kind}`] = b ? "none" : "";
	}
	return props;
}

/** Los documentos de todas las ventanas abiertas: la principal y las de las pestañas emergentes. */
function allDocuments(workspace: Workspace): Set<Document> {
	const docs = new Set<Document>([workspace.containerEl.doc]);
	workspace.iterateAllLeaves((leaf) => void docs.add(leaf.view.containerEl.doc));
	return docs;
}

/**
 * Aplica los colores en todas las ventanas abiertas (o los quita, con `clear`, al descargar el plugin). `conditions`: el
 * color de cada condición (1.10, paso 10b), una clase del `body`; `damage`: los del daño (paso 11c.3d, D10).
 */
export function applyLinkColors(workspace: Workspace, colors: LinkColors, broken: LinkColors, conditions: ConditionLinkColors, damage: DamageColors, clear = false): void {
	const props = { ...linkColorProps(clear ? {} : colors, clear ? {} : broken), ...damageColorProps(damage, clear) };
	for (const doc of allDocuments(workspace)) {
		doc.body.setCssProps(props);
		applyConditionColorClass(doc.body, clear ? "" : conditions);
	}
}

/** Aplica los colores en una ventana (al abrirse una emergente). */
export function applyLinkColorsTo(doc: Document, colors: LinkColors, broken: LinkColors, conditions: ConditionLinkColors, damage: DamageColors): void {
	doc.body.setCssProps({ ...linkColorProps(colors, broken), ...damageColorProps(damage) });
	applyConditionColorClass(doc.body, conditions);
}
