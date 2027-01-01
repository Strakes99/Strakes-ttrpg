import type { CustomArmor, CustomRule, CustomWeapon, EquipmentOverride, RuleOverride } from "../types";
import { Armor, ARMOR_IDS, armorName, ARMORS } from "./armor";
import { abilityMod } from "./compute";
import type { Ability } from "./data";
import { TC, TranslationKey, translationsOf } from "../i18n";
import { normalizeName } from "../links/linkTags";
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
type WeaponInfo = Weapon & Info;
type ArmorInfo = Armor & Info;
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
	for (const [id, ov] of Object.entries(c.weaponOverrides)) {
		if (!ov.data) continue;
		clean(ov.data);
		// Si el cambio era solo esa regla, el arma vuelve a ser la de la tabla (sin su punto; revisión de la 1.7).
		if (WEAPONS[id] && sameData(ov.data, WEAPONS[id])) delete ov.data;
		if (ov.name === undefined && ov.data === undefined && !ov.hidden) delete c.weaponOverrides[id];
	}
	return n;
}

/** ¿Los mismos datos? Sin importar el orden de las claves. */
export function sameData(a: unknown, b: unknown): boolean {
	const sort = (v: unknown): unknown =>
		Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, sort(x)])) : v;
	return JSON.stringify(sort(a)) === JSON.stringify(sort(b));
}

/**
 * Lo que va entre paréntesis tras una propiedad en la ficha de un arma (1.7, maqueta 1.1), en el idioma del contenido:
 * Munición, «rango 80/320 pies; virote»; Arrojadiza, «rango 20/60 pies»; Versátil, su daño a dos manos; A dos manos de
 * la lanza de caballería, «salvo a caballo». `range` escribe el rango con la unidad de la plantilla. Si no lleva, null.
 * `bare` (la tabla de armas, 1.10, paso 11b; maqueta 15.3): el rango sin «rango» delante, «20/60», «80/320; flecha».
 */
export function weaponPropertyDetail(w: Weapon, p: string, range: (r: string) => string, bare = false): string | null {
	const r = w.range?.trim() ? (bare ? range(w.range.trim()) : TC("equipCard.range", { range: range(w.range.trim()) })) : "";
	if (p === "ammunition") return [r, w.ammo ? ammoName(w.ammo) : ""].filter(Boolean).join("; ") || null;
	if (p === "thrown") return r || null;
	if (p === "versatile") return w.versatile ?? null;
	if (p === "two_handed" && w.unlessMounted) return TC("statblock.unlessMounted");
	return null;
}

// ---------------------------------------------------------------- buscar por nombre (1.7, paso 3)

/**
 * Primero, una visible por su nombre actual (revisión de la 1.7: con la integrada oculta y una propia con su mismo nombre,
 * manda la propia; así se cambia una del SRD por una de la mesa). Después, como siempre.
 */
function visibleByName<T extends { name: string; hidden: boolean }>(list: T[], n: string): T | undefined {
	return list.find((x) => !x.hidden && normalizeName(x.name) === n);
}

/** Un arma encontrada y si el enlace la nombró en plural («Espadas Largas»: las competencias con armas). */
interface WeaponHit {
	info: WeaponInfo;
	plural: boolean;
}

/**
 * El arma de un enlace (1.7): por su id, su nombre actual (el cambiado por el usuario o el de una propia) o el nombre
 * de una integrada en cualquier idioma, en singular o en plural («Longsword», «Espada Larga», «Espadas Largas»). Las
 * ocultas también, como las condiciones.
 */
export function findWeapon(name: string, catalog: EquipmentCatalog): WeaponHit | null {
	const n = normalizeName(name);
	const { weaponOverrides: ov, customWeapons } = catalog;
	const own = customWeapons.findIndex((w) => normalizeName(w.name) === n);
	const byName = WEAPON_IDS.find((id) => !ov[id]?.hidden && normalizeName(ov[id]?.name ?? weaponName(id)) === n);
	if (byName) return { info: builtinWeapon(byName, catalog), plural: false };
	const ownHit = (i: number): WeaponHit => ({ info: items([], (id) => WEAPONS[id], weaponName, {}, [customWeapons[i]], {})[0], plural: false });
	if (own >= 0) return ownHit(own);
	for (const id of WEAPON_IDS) {
		const names = weaponNames(id);
		const renamed = ov[id]?.name;
		if (names.singular.has(n) || (renamed !== undefined && normalizeName(renamed) === n)) return { info: builtinWeapon(id, catalog), plural: false };
		if (names.plural.has(n)) return { info: builtinWeapon(id, catalog), plural: true };
	}
	const byId = customWeapons.findIndex((w) => normalizeName(w.id) === n);
	return byId >= 0 ? ownHit(byId) : null;
}

/** Un arma integrada con los cambios del usuario. */
const builtinWeapon = (id: string, c: EquipmentCatalog): WeaponInfo => items([id], (x) => WEAPONS[x], weaponName, c.weaponOverrides, [], { includeHidden: true })[0];

/**
 * El id y los nombres de un arma integrada en todos los idiomas, ya preparados para comparar: no cambian. Cada arma de una
 * hoja se busca varias veces, y copiar y preparar el catálogo entero era más de la mitad de su cálculo (revisión del 14b, V6).
 */
function weaponNames(id: string): { singular: Set<string>; plural: Set<string> } {
	let names = builtinNames.get(id);
	if (!names) {
		const all = (key: string) => translationsOf(key).map(normalizeName);
		names = { singular: new Set([normalizeName(id), ...all(`statblock.weapon.${id}`)]), plural: new Set(all(`statblock.weaponProf.${id}`)) };
		builtinNames.set(id, names);
	}
	return names;
}
const builtinNames = new Map<string, { singular: Set<string>; plural: Set<string> }>();

/**
 * Lo que muestra el enlace de un arma sin texto propio con «Traducir el contenido» (ver `linkLabel`): su nombre; en
 * plural, el plural en el idioma del contenido, salvo si el usuario le cambió el nombre (no tiene plural).
 */
export function weaponLinkName(hit: WeaponHit, catalog: EquipmentCatalog): string | undefined {
	if (!hit.plural) return hit.info.name;
	return catalog.weaponOverrides[hit.info.id]?.name === undefined ? TC(`statblock.weaponProf.${hit.info.id}` as TranslationKey) : undefined;
}

/**
 * La armadura de un enlace (1.7): por su id, su nombre actual o el de una integrada en cualquier idioma (también la
 * frase de la nota de la CA, «Plate Armor», que suele ser el mismo). Las ocultas también.
 */
export function findArmor(name: string, catalog: EquipmentCatalog): ArmorInfo | null {
	const n = normalizeName(name);
	const { armorOverrides: ov, customArmors } = catalog;
	// Solo se copia la encontrada, como en `findWeapon` (1.12, punto 51).
	const builtin = (id: string) => items([id], (x) => ARMORS[x], armorName, ov, [], { includeHidden: true })[0];
	const own = (a: CustomArmor | undefined) => (a ? items([], (x) => ARMORS[x], armorName, {}, [a], {})[0] : null);
	const shownName = (id: string) => ov[id]?.name ?? armorName(id);
	const visible = ARMOR_IDS.find((id) => !ov[id]?.hidden && normalizeName(shownName(id)) === n);
	if (visible) return builtin(visible);
	const named = own(customArmors.find((a) => normalizeName(a.name) === n));
	if (named) return named;
	const any = ARMOR_IDS.find((id) => [id, shownName(id), ...translationsOf(`statblock.armorName.${id}`), ...translationsOf(`statblock.armor.${id}`)].some((x) => normalizeName(x) === n));
	return any ? builtin(any) : own(customArmors.find((a) => normalizeName(a.id) === n));
}

/** La maestría o propiedad de un enlace de la ficha de un arma (1.7): por su id o su nombre, en cualquier idioma. */
export function findRule(kind: "mastery" | "property", name: string, catalog: EquipmentCatalog): RuleInfo | null {
	const n = normalizeName(name);
	const list = kind === "mastery" ? allMasteries(catalog, { includeHidden: true }) : allProperties(catalog, { includeHidden: true });
	const key = kind === "mastery" ? "statblock.weaponMastery" : "statblock.weaponProperty";
	const visible = visibleByName(list, n);
	if (visible) return visible;
	for (const info of list) {
		const names = [info.id, info.name, ...(info.custom ? [] : translationsOf(`${key}.${info.id}`))];
		if (names.some((x) => normalizeName(x) === n)) return info;
	}
	return null;
}

// ---------------------------------------------------------------- en los statblocks (1.7, paso 4)

/**
 * El catálogo de unos ajustes que quizá no lo tengan entero (los tests de los statblocks solo pasan las condiciones):
 * lo que falte, vacío.
 */
export function equipmentOf(c: Partial<EquipmentCatalog>): EquipmentCatalog {
	return {
		weaponOverrides: c.weaponOverrides ?? {},
		customWeapons: c.customWeapons ?? [],
		armorOverrides: c.armorOverrides ?? {},
		customArmors: c.customArmors ?? [],
		masteryOverrides: c.masteryOverrides ?? {},
		customMasteries: c.customMasteries ?? [],
		propertyOverrides: c.propertyOverrides ?? {},
		customProperties: c.customProperties ?? [],
	};
}

/** Una etiqueta del equipo que empieza por la marca de un arma o una armadura: su tipo, su nombre y la marca. */
const GEAR_MARK = /^\s*(\{@(weapon|armor)\s+([^{}|]+?)(?:\|([^{}]*))?\})/i;

/**
 * Las armaduras del equipo de un statblock (las etiquetas con la marca `{@armor}`, maqueta 3.1), en su orden, con su
 * marca; sin las que no se encuentran.
 */
export function gearArmors(gear: readonly string[], c: EquipmentCatalog): { mark: string; armor: ArmorInfo }[] {
	return gear.flatMap((x) => {
		const m = GEAR_MARK.exec(x);
		const armor = m && m[2].toLowerCase() === "armor" ? findArmor(m[3], c) : null;
		return armor && m ? [{ mark: m[1], armor }] : [];
	});
}

/**
 * La CA con unas armaduras puestas (decisión E de la 1.7): la de la primera que no se suma (la armadura) más la Destreza
 * según su campo (toda, hasta su máximo o nada), o 10 + Destreza sin ella; más lo que suman las demás (el escudo). Sin
 * armaduras, undefined.
 */
export function armorClass(armors: readonly Armor[], dexScore: number | undefined): number | undefined {
	if (!armors.length) return undefined;
	const mod = abilityMod(dexScore ?? 10);
	const body = armors.find((a) => !a.adds);
	const dex = (d: Armor["dex"]) => (d === true ? mod : typeof d === "number" ? Math.min(mod, d) : 0);
	const base = body ? body.ac + dex(body.dex) : 10 + mod;
	return base + armors.filter((a) => a.adds).reduce((sum, a) => sum + a.ac, 0);
}

/**
 * El arma con la que empieza un texto (una etiqueta del equipo o el nombre de un ataque, `{@weapon …}`; 1.10, paso 4), con
 * su marca (sin lo de detrás: la cantidad); si no empieza por una que exista, null.
 */
export function markedWeapon(text: string, c: EquipmentCatalog): { mark: string; weapon: WeaponInfo; key: string } | null {
	const m = GEAR_MARK.exec(text);
	if (!m || m[2].toLowerCase() !== "weapon") return null;
	const hit = findWeapon(m[3], c);
	// `key`: el arma y su texto propio (`{@weapon dagger|Daga +1}`), que distingue dos de la misma arma (pedido del
	// desarrollador al probar el paso 4: pueden tener bonificadores distintos).
	const own = (m[4] ?? "").split("|")[0].trim().toLowerCase();
	return hit ? { mark: m[1], weapon: hit.info, key: `${hit.info.id}|${own}` } : null;
}

/** Las armas (su `key` de `markedWeapon`) que ya tienen una entrada con ataque de su mismo nombre. */
export function weaponsWithAttack(entries: readonly { name?: unknown; attack?: unknown }[], c: EquipmentCatalog): Set<string | undefined> {
	return new Set(entries.flatMap((e) => (e.attack && typeof e.attack === "object" && typeof e.name === "string" ? [markedWeapon(e.name, c)?.key] : [])));
}

/**
 * Los ataques que faltan para las armas del equipo («Crear ataques de las armas», 1.10, paso 4; maqueta 15.1): una entrada
 * de Acción por cada arma sin una entrada con ataque cuyo nombre sea esa arma con el mismo texto propio (`{@weapon dagger}`,
 * `{@weapon dagger|Daga de Plata}` y `{@weapon dagger|Daga +1}` son tres), con la marca del equipo como nombre y el ataque
 * rellenado por `fill`. Una misma marca dos veces en el equipo, una sola entrada.
 */
export function missingWeaponAttacks(gear: readonly string[], entries: readonly Record<string, unknown>[], c: EquipmentCatalog, fill: (attack: Record<string, unknown>, w: WeaponInfo) => void): Record<string, unknown>[] {
	const have = weaponsWithAttack(entries, c);
	const out: Record<string, unknown>[] = [];
	for (const g of gear) {
		const hit = markedWeapon(g, c);
		if (!hit || have.has(hit.key)) continue;
		have.add(hit.key);
		const attack: Record<string, unknown> = {};
		fill(attack, hit.weapon);
		out.push({ name: hit.mark, kind: "actions", attack });
	}
	return out;
}

/**
 * La CA que sale del equipo (1.7, paso 4) y de la «Defensa sin armadura» (1.10, paso 3): sin armadura (el escudo no
 * cuenta), 10 + Destreza + la característica de `ac_unarmored`, más los escudos; con `ac_unarmored_no_shield` (Monje) y un
 * escudo, no vale y queda la de siempre (10 + Destreza + escudo). `unarmored` dice si se aplicó. Sin armaduras ni defensa
 * sin armadura, sin CA.
 */
export function gearArmorClass(
	sb: { gear: readonly string[]; scores: Partial<Record<Ability, number>>; ac_unarmored?: Ability; ac_unarmored_no_shield: boolean },
	c: EquipmentCatalog,
): { ac?: number; armors: { mark: string; armor: ArmorInfo }[]; unarmored: boolean } {
	const armors = gearArmors(sb.gear, c);
	const shields = armors.filter((a) => a.armor.adds);
	const unarmored = !!sb.ac_unarmored && armors.every((a) => a.armor.adds) && !(sb.ac_unarmored_no_shield && shields.length);
	if (!unarmored || !sb.ac_unarmored) return { ac: armorClass(armors.map((a) => a.armor), sb.scores.dex), armors, unarmored: false };
	const ac = 10 + abilityMod(sb.scores.dex ?? 10) + abilityMod(sb.scores[sb.ac_unarmored] ?? 10) + shields.reduce((sum, a) => sum + a.armor.ac, 0);
	return { ac, armors, unarmored: true };
}

/**
 * Una etiqueta del equipo escrita a mano (maqueta 3.2): si es exactamente un arma o una armadura, con o sin cantidad,
 * pasa a su marca, con el nombre tal como se escribió («Jabalina (6)» → «{@weapon Jabalina} (6)»). Lo demás, tal cual.
 */
export function gearMark(text: string, c: EquipmentCatalog): string {
	const t = text.trim();
	if (t.includes("{@")) return text;
	const m = /^(.*?)\s*(\(\s*\d+\s*\))?$/.exec(t);
	const name = (m?.[1] ?? t).trim();
	const qty = m?.[2] ? ` ${m[2].replace(/\s+/g, "")}` : "";
	if (!name) return text;
	if (findWeapon(name, c)) return `{@weapon ${name}}${qty}`;
	if (findArmor(name, c)) return `{@armor ${name}}${qty}`;
	return text;
}

/**
 * ¿Es competente con un arma? Por su categoría o por el arma (por id o nombre, en cualquier idioma, también en plural);
 * sin ninguna competencia con armas apuntada, sí (paso 7b de la 1.6, ahora con las armas propias).
 */
export function weaponProficientIn(w: WeaponInfo, proficiencies: readonly string[], c: EquipmentCatalog): boolean {
	if (!proficiencies.length) return true;
	return proficiencies.some((p) => p.toLowerCase() === w.category || findWeapon(p, c)?.info.id === w.id);
}

/**
 * Una competencia con armas como se dibuja (maqueta 4): un arma, como enlace con su nombre en plural (el de una propia,
 * o el cambiado por el usuario, tal cual); lo demás, undefined.
 */
export function weaponProficiencyMark(p: string, c: EquipmentCatalog): string | undefined {
	const hit = findWeapon(p, c);
	if (!hit) return undefined;
	const { info } = hit;
	if (info.custom) return `{@weapon ${info.name}}`;
	const plural = c.weaponOverrides[info.id]?.name ?? TC(`statblock.weaponProf.${info.id}` as TranslationKey);
	return `{@weapon ${info.id}|${plural}}`;
}
