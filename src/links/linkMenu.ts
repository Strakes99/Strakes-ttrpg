import { Menu, MenuItem } from "obsidian";
import { T, TranslationKey } from "../i18n";
import { LinkKind } from "./linkTags";

/**
 * «Enlazar como» en los menús de clic derecho (pedido del desarrollador el 2026-11-26, opción A): una opción
 * con un **submenú** Conjuro / Criatura / Condición / Arma (1.6) / Armadura (1.7), que envuelve lo seleccionado en su marca. Va en el menú
 * del editor de notas (modo fuente y Live Preview; `main.ts`) y en el de los cuadros de texto del formulario
 * de statblocks (`form.ts`). En modo lectura no, porque ese texto no se puede editar.
 *
 * La API pública de Obsidian no tiene submenús: `MenuItem.setSubmenu()` es interna (la usa el propio
 * Obsidian, p. ej. en «Formato»). Va protegida: si un día falta, se añaden las tres opciones sueltas
 * («Enlazar como conjuro»…). Anotado en «Notes for reviewers» del README.
 */

/** Los tipos que se enlazan desde los menús (no las maestrías ni las propiedades). */
export type MenuLinkKind = Extract<LinkKind, "spell" | "creature" | "condition" | "weapon" | "armor">;

/** En el orden pedido por el desarrollador; también el del botón de enlazar de los cuadros de texto (I4, paso 11c.8c). */
export const MENU_LINK_KINDS: [MenuLinkKind, TranslationKey][] = [
	["spell", "sbForm.linkSpell"],
	["creature", "sbForm.linkCreature"],
	["condition", "sbForm.linkCondition"],
	["weapon", "sbForm.linkWeapon"],
	["armor", "sbForm.linkArmor"],
];

/**
 * El icono de cada tipo de enlace en los menús de enlazar (O4; B3, aprobado en el 11c.2): Condición, el matraz del tracker.
 * `LINK_NAME_ICON`: «Nombre de la criatura» (`at-sign`, paso 11c.8c, I3: `user` es «Marcar como PJ/aliado» en el tracker).
 */
export const LINK_ICONS: Record<MenuLinkKind, string> = {
	spell: "wand-sparkles",
	creature: "scroll-text",
	condition: "flask-conical",
	weapon: "sword",
	armor: "shield",
};
export const LINK_NAME_ICON = "at-sign";

type WithSubmenu = { setSubmenu?: () => Menu };

/** Añade «Enlazar como» a `menu`. Sin texto seleccionado (`enabled` falso) sale desactivada. */
export function addLinkAsItems(menu: Menu, enabled: boolean, onPick: (kind: LinkKind) => void): void {
	const canNest = typeof (MenuItem.prototype as unknown as WithSubmenu).setSubmenu === "function";
	if (canNest) {
		menu.addItem((item) => {
			item.setTitle(T("links.linkAs")).setIcon("link").setDisabled(!enabled);
			const sub = (item as unknown as WithSubmenu).setSubmenu?.();
			for (const [kind, label] of MENU_LINK_KINDS) sub?.addItem((i) => i.setTitle(T(label)).setIcon(LINK_ICONS[kind]).onClick(() => onPick(kind)));
		});
		return;
	}
	for (const [kind, label] of MENU_LINK_KINDS)
		menu.addItem((i) =>
			i
				.setTitle(T("links.linkAsKind", { kind: T(label) }))
				.setIcon(LINK_ICONS[kind])
				.setDisabled(!enabled)
				.onClick(() => onPick(kind)),
		);
}
