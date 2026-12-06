import { TC, TranslationKey } from "../i18n";
import en from "../i18n/locales/en.json";

/**
 * Las armaduras del SRD 5.2 (1.7, paso 1). Nombres en `statblock.armorName.<id>` (los de `statblock.armor.<id>`, con
 * mayúscula en cada palabra salvo los conectores, son las frases de la nota de la CA, que se traducen al dibujarla);
 * categorías en `statblock.armorCategory.<id>`. Lo que aporta a la CA son campos propios, que no dependen de la categoría (decidido
 * por el desarrollador el 2026-12-06): la categoría solo se muestra.
 */
export interface Armor {
	category: ArmorCategory;
	/** La CA de la armadura o, si `adds`, lo que suma (el escudo: 2). */
	ac: number;
	/** Cuánta Destreza suma: `true`, toda; un número, hasta ese máximo; sin él, nada. */
	dex?: true | number;
	/** Se suma a la CA de otra armadura (el escudo). */
	adds?: boolean;
	/** Fuerza mínima. */
	strength?: number;
	/** Desventaja en Sigilo. */
	stealth?: boolean;
}

export const ARMOR_CATEGORIES = ["light", "medium", "heavy", "shield", "other"] as const;
export type ArmorCategory = (typeof ARMOR_CATEGORIES)[number];

export const ARMORS: Record<string, Armor> = {
	// Ligeras.
	padded: { category: "light", ac: 11, dex: true, stealth: true },
	leather: { category: "light", ac: 11, dex: true },
	studded_leather: { category: "light", ac: 12, dex: true },
	// Medias.
	hide: { category: "medium", ac: 12, dex: 2 },
	chain_shirt: { category: "medium", ac: 13, dex: 2 },
	scale_mail: { category: "medium", ac: 14, dex: 2, stealth: true },
	breastplate: { category: "medium", ac: 14, dex: 2 },
	half_plate: { category: "medium", ac: 15, dex: 2, stealth: true },
	// Pesadas.
	ring_mail: { category: "heavy", ac: 14, stealth: true },
	chain_mail: { category: "heavy", ac: 16, strength: 13, stealth: true },
	splint: { category: "heavy", ac: 17, strength: 15, stealth: true },
	plate: { category: "heavy", ac: 18, strength: 15, stealth: true },
	// Escudo.
	shield: { category: "shield", ac: 2, adds: true },
};
export const ARMOR_IDS = Object.keys(ARMORS);

const tk = (key: string) => TC(key as TranslationKey);
const english = (key: string) => (en as Record<string, string>)[key] ?? "";

/** El nombre de una armadura en el idioma del contenido. */
export const armorName = (id: string) => tk(`statblock.armorName.${id}`);
/** El nombre de una categoría de armadura en el idioma del contenido («Armadura pesada»). */
export const armorCategoryName = (id: string) => tk(`statblock.armorCategory.${id}`);

/** El id de una armadura por su nombre, traducido o en inglés, o por su id; o undefined. */
export function armorId(text: string): string | undefined {
	const low = text.trim().toLowerCase();
	if (!low) return undefined;
	return ARMOR_IDS.find((id) => [id, tk(`statblock.armorName.${id}`), english(`statblock.armorName.${id}`)].some((n) => n.toLowerCase() === low));
}

/** La CA de una armadura como texto, en el idioma del contenido: «16», «11 + mod. de Des», «14 + mod. de Des (máx. 2)», «+2». */
export function armorAcText(a: Armor): string {
	if (a.adds) return TC("statblock.armorAc.adds", { ac: a.ac });
	if (a.dex === true) return TC("statblock.armorAc.dex", { ac: a.ac });
	if (typeof a.dex === "number") return TC("statblock.armorAc.dexMax", { ac: a.ac, max: a.dex });
	return String(a.ac);
}
