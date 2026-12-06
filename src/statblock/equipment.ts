import type { CustomArmor, CustomRule, CustomWeapon, EquipmentOverride, RuleOverride } from "../types";
import { Armor, ARMOR_IDS, armorName, ARMORS } from "./armor";
import { TC } from "../i18n";
import { ammoName, masteryName, masteryText, propertyName, propertyText, Weapon, WEAPON_IDS, WEAPON_MASTERIES, WEAPON_PROPERTIES, weaponName, WEAPONS } from "./weapons";

/**
 * Catálogo de armas, armaduras, maestrías y propiedades (1.7, paso 2), como el de las condiciones: las integradas con los
 * cambios del usuario (`*Overrides`) y las propias (`custom*`). Sin DOM.
 */
export interface EquipmentCatalog {
	weaponOverrides: Record<string, EquipmentOverride<Weapon>>;
	customWeapons: CustomWeapon[];
	armorOverrides: Record<string, EquipmentOverride<Armor>>;
	customArmors: CustomArmor[];
	masteryOverrides: Record<string, RuleOverride>;
	customMasteries: CustomRule[];
	propertyOverrides: Record<string, RuleOverride>;
	customProperties: CustomRule[];
}

interface Info {
	id: string;
	/** El nombre que se ve: el cambiado o, en una integrada, el del idioma del contenido. */
	name: string;
	custom: boolean;
	hidden: boolean;
	/** Integrada con cambios (su punto en los ajustes). */
	modified: boolean;
}
export type WeaponInfo = Weapon & Info;
export type ArmorInfo = Armor & Info;
export type RuleInfo = Info & { text: string };

interface Options {
	/** También las ocultas (los ajustes, desde donde se vuelven a mostrar). */
	includeHidden?: boolean;
}

function items<D extends object>(
	ids: readonly string[],
	base: (id: string) => D,
	name: (id: string) => string,
	overrides: Record<string, EquipmentOverride<D>>,
	customs: (D & { id: string; name: string })[],
	opts: Options,
): (D & Info)[] {
	const builtin = ids.map((id) => {
		const ov = overrides[id];
		const data = structuredClone(ov?.data ?? base(id));
		return { ...data, id, name: ov?.name ?? name(id), custom: false, hidden: !!ov?.hidden, modified: !!ov && (ov.name !== undefined || ov.data !== undefined) };
	});
	const own = customs.map((c) => ({ ...structuredClone(c), custom: true, hidden: false, modified: false }));
	return [...builtin, ...own].filter((x) => opts.includeHidden || !x.hidden);
}

/** Las armas: las 38 del SRD 5.2 con sus cambios y, detrás, las propias. Sin las ocultas, salvo con `includeHidden`. */
export function allWeapons(c: EquipmentCatalog, opts: Options = {}): WeaponInfo[] {
	return items(WEAPON_IDS, (id) => WEAPONS[id], weaponName, c.weaponOverrides, c.customWeapons, opts);
}

/** Las armaduras: las 13 del SRD 5.2 con sus cambios y, detrás, las propias. */
export function allArmors(c: EquipmentCatalog, opts: Options = {}): ArmorInfo[] {
	return items(ARMOR_IDS, (id) => ARMORS[id], armorName, c.armorOverrides, c.customArmors, opts);
}

function rules(ids: readonly string[], name: (id: string) => string, text: (id: string) => string, overrides: Record<string, RuleOverride>, customs: CustomRule[], opts: Options): RuleInfo[] {
	const builtin = ids.map((id) => {
		const ov = overrides[id];
		return { id, name: ov?.name ?? name(id), text: ov?.text ?? text(id), custom: false, hidden: !!ov?.hidden, modified: !!ov && (ov.name !== undefined || ov.text !== undefined) };
	});
	const own = customs.map((r) => ({ id: r.id, name: r.name, text: r.text, custom: true, hidden: false, modified: false }));
	return [...builtin, ...own].filter((x) => opts.includeHidden || !x.hidden);
}

/** Las maestrías: las 8 del SRD 5.2 con sus cambios y, detrás, las propias. */
export function allMasteries(c: EquipmentCatalog, opts: Options = {}): RuleInfo[] {
	return rules(WEAPON_MASTERIES, masteryName, masteryText, c.masteryOverrides, c.customMasteries, opts);
}

/** Las propiedades: las 10 del SRD 5.2 con sus cambios y, detrás, las propias. */
export function allProperties(c: EquipmentCatalog, opts: Options = {}): RuleInfo[] {
	return rules(WEAPON_PROPERTIES, propertyName, propertyText, c.propertyOverrides, c.customProperties, opts);
}

/**
 * Quita una maestría o propiedad propia de las armas que la usan (propias y cambios de las integradas), al eliminarla.
 * Devuelve cuántas armas cambiaron.
 */
export function forgetRule(c: EquipmentCatalog, kind: "mastery" | "property", id: string): number {
	let n = 0;
	const clean = (w: Weapon) => {
		if (kind === "mastery" && w.mastery === id) {
			delete w.mastery;
			n++;
		} else if (kind === "property" && w.properties.includes(id)) {
			w.properties = w.properties.filter((p) => p !== id);
			n++;
		}
	};
	for (const w of c.customWeapons) clean(w);
	for (const ov of Object.values(c.weaponOverrides)) if (ov.data) clean(ov.data);
	return n;
}

/**
 * Lo que va entre paréntesis tras una propiedad en la ficha de un arma (1.7, maqueta 1.1), en el idioma del contenido:
 * Munición, «rango 80/320 pies; virote»; Arrojadiza, «rango 20/60 pies»; Versátil, su daño a dos manos; A dos manos de
 * la lanza de caballería, «salvo a caballo». `range` escribe el rango con la unidad de la plantilla. Si no lleva, null.
 */
export function weaponPropertyDetail(w: Weapon, p: string, range: (r: string) => string): string | null {
	const r = w.range?.trim() ? TC("equipCard.range", { range: range(w.range.trim()) }) : "";
	if (p === "ammunition") return [r, w.ammo ? ammoName(w.ammo) : ""].filter(Boolean).join("; ") || null;
	if (p === "thrown") return r || null;
	if (p === "versatile") return w.versatile ?? null;
	if (p === "two_handed" && w.unlessMounted) return TC("statblock.unlessMounted");
	return null;
}
