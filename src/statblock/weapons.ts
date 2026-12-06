import { TC, TranslationKey } from "../i18n";
import en from "../i18n/locales/en.json";
import type { Ability } from "./data";

/**
 * Las armas del SRD 5.2 (1.6, paso 7b; completas en la 1.7, paso 1): el formulario las sugiere en el nombre de un ataque
 * y, al elegir una, rellena el ataque; también se sugieren en «Otra» de las competencias con armas. Nombres en
 * `statblock.weapon.<id>` (singular, el de la entrada) y `statblock.weaponProf.<id>` (plural, el de la competencia, como
 * «Sencillas» y «Marciales»). Sin peso ni precio (decidido por el desarrollador, 2026-12-06).
 */
export interface Weapon {
	category: "simple" | "martial";
	/** Arma a distancia (las demás, cuerpo a cuerpo). */
	ranged?: boolean;
	/** «1d6», o «1» (la cerbatana). */
	dice: string;
	/** Id de `DAMAGE_TYPES` (las integradas: contundente, perforante o cortante). */
	type: string;
	/** Ids de `WEAPON_PROPERTIES` (sin `range`, que va dentro de Munición o Arrojadiza), en el orden del SRD. */
	properties: string[];
	/** Rango normal/largo, en pies: el de la propiedad Munición o Arrojadiza. */
	range?: string;
	/** El tipo de munición (`AMMO`), con la propiedad Munición. */
	ammo?: string;
	/** El dado a dos manos, con la propiedad Versátil. */
	versatile?: string;
	/** Id de `WEAPON_MASTERIES`. */
	mastery?: string;
	/** «A dos manos (salvo a caballo)»: la lanza de caballería. No es un campo del formulario (decidido el 2026-12-06). */
	unlessMounted?: boolean;
}

/** Propiedades de las armas del SRD 5.2 (`statblock.weaponProperty.<id>` y su texto, `statblock.weaponPropertyText.<id>`). */
export const WEAPON_PROPERTIES = ["ammunition", "finesse", "heavy", "light", "loading", "range", "reach", "thrown", "two_handed", "versatile"] as const;
/** Maestrías de las armas del SRD 5.2 (`statblock.weaponMastery.<id>` y su texto, `statblock.weaponMasteryText.<id>`). */
export const WEAPON_MASTERIES = ["cleave", "graze", "nick", "push", "sap", "slow", "topple", "vex"] as const;
/** Tipos de munición (`statblock.ammo.<id>`). */
export const AMMO = ["arrow", "bolt", "needle", "bullet"] as const;

export const WEAPONS: Record<string, Weapon> = {
	// Sencillas cuerpo a cuerpo.
	club: { category: "simple", dice: "1d4", type: "bludgeoning", properties: ["light"], mastery: "slow" },
	dagger: { category: "simple", dice: "1d4", type: "piercing", properties: ["finesse", "light", "thrown"], range: "20/60", mastery: "nick" },
	greatclub: { category: "simple", dice: "1d8", type: "bludgeoning", properties: ["two_handed"], mastery: "push" },
	handaxe: { category: "simple", dice: "1d6", type: "slashing", properties: ["light", "thrown"], range: "20/60", mastery: "vex" },
	javelin: { category: "simple", dice: "1d6", type: "piercing", properties: ["thrown"], range: "30/120", mastery: "slow" },
	light_hammer: { category: "simple", dice: "1d4", type: "bludgeoning", properties: ["light", "thrown"], range: "20/60", mastery: "nick" },
	mace: { category: "simple", dice: "1d6", type: "bludgeoning", properties: [], mastery: "sap" },
	quarterstaff: { category: "simple", dice: "1d6", type: "bludgeoning", properties: ["versatile"], versatile: "1d8", mastery: "topple" },
	sickle: { category: "simple", dice: "1d4", type: "slashing", properties: ["light"], mastery: "nick" },
	spear: { category: "simple", dice: "1d6", type: "piercing", properties: ["thrown", "versatile"], range: "20/60", versatile: "1d8", mastery: "sap" },
	// Sencillas a distancia.
	dart: { category: "simple", ranged: true, dice: "1d4", type: "piercing", properties: ["finesse", "thrown"], range: "20/60", mastery: "vex" },
	light_crossbow: { category: "simple", ranged: true, dice: "1d8", type: "piercing", properties: ["ammunition", "loading", "two_handed"], range: "80/320", ammo: "bolt", mastery: "slow" },
	shortbow: { category: "simple", ranged: true, dice: "1d6", type: "piercing", properties: ["ammunition", "two_handed"], range: "80/320", ammo: "arrow", mastery: "vex" },
	sling: { category: "simple", ranged: true, dice: "1d4", type: "bludgeoning", properties: ["ammunition"], range: "30/120", ammo: "bullet", mastery: "slow" },
	// Marciales cuerpo a cuerpo.
	battleaxe: { category: "martial", dice: "1d8", type: "slashing", properties: ["versatile"], versatile: "1d10", mastery: "topple" },
	flail: { category: "martial", dice: "1d8", type: "bludgeoning", properties: [], mastery: "sap" },
	glaive: { category: "martial", dice: "1d10", type: "slashing", properties: ["heavy", "reach", "two_handed"], mastery: "graze" },
	greataxe: { category: "martial", dice: "1d12", type: "slashing", properties: ["heavy", "two_handed"], mastery: "cleave" },
	greatsword: { category: "martial", dice: "2d6", type: "slashing", properties: ["heavy", "two_handed"], mastery: "graze" },
	halberd: { category: "martial", dice: "1d10", type: "slashing", properties: ["heavy", "reach", "two_handed"], mastery: "cleave" },
	lance: { category: "martial", dice: "1d10", type: "piercing", properties: ["heavy", "reach", "two_handed"], mastery: "topple", unlessMounted: true },
	longsword: { category: "martial", dice: "1d8", type: "slashing", properties: ["versatile"], versatile: "1d10", mastery: "sap" },
	maul: { category: "martial", dice: "2d6", type: "bludgeoning", properties: ["heavy", "two_handed"], mastery: "topple" },
	morningstar: { category: "martial", dice: "1d8", type: "piercing", properties: [], mastery: "sap" },
	pike: { category: "martial", dice: "1d10", type: "piercing", properties: ["heavy", "reach", "two_handed"], mastery: "push" },
	rapier: { category: "martial", dice: "1d8", type: "piercing", properties: ["finesse"], mastery: "vex" },
	scimitar: { category: "martial", dice: "1d6", type: "slashing", properties: ["finesse", "light"], mastery: "nick" },
	shortsword: { category: "martial", dice: "1d6", type: "piercing", properties: ["finesse", "light"], mastery: "vex" },
	trident: { category: "martial", dice: "1d8", type: "piercing", properties: ["thrown", "versatile"], range: "20/60", versatile: "1d10", mastery: "topple" },
	warhammer: { category: "martial", dice: "1d8", type: "bludgeoning", properties: ["versatile"], versatile: "1d10", mastery: "push" },
	war_pick: { category: "martial", dice: "1d8", type: "piercing", properties: ["versatile"], versatile: "1d10", mastery: "sap" },
	whip: { category: "martial", dice: "1d4", type: "slashing", properties: ["finesse", "reach"], mastery: "slow" },
	// Marciales a distancia.
	blowgun: { category: "martial", ranged: true, dice: "1", type: "piercing", properties: ["ammunition", "loading"], range: "25/100", ammo: "needle", mastery: "vex" },
	hand_crossbow: { category: "martial", ranged: true, dice: "1d6", type: "piercing", properties: ["ammunition", "light", "loading"], range: "30/120", ammo: "bolt", mastery: "vex" },
	heavy_crossbow: { category: "martial", ranged: true, dice: "1d10", type: "piercing", properties: ["ammunition", "heavy", "loading", "two_handed"], range: "100/400", ammo: "bolt", mastery: "push" },
	longbow: { category: "martial", ranged: true, dice: "1d8", type: "piercing", properties: ["ammunition", "heavy", "two_handed"], range: "150/600", ammo: "arrow", mastery: "slow" },
	musket: { category: "martial", ranged: true, dice: "1d12", type: "piercing", properties: ["ammunition", "loading", "two_handed"], range: "40/120", ammo: "bullet", mastery: "slow" },
	pistol: { category: "martial", ranged: true, dice: "1d10", type: "piercing", properties: ["ammunition", "loading"], range: "30/90", ammo: "bullet", mastery: "vex" },
};
export const WEAPON_IDS = Object.keys(WEAPONS);

const tk = (key: string) => TC(key as TranslationKey);
const english = (key: string) => (en as Record<string, string>)[key] ?? "";

/** El nombre de un arma en el idioma del contenido: el de la entrada (singular). */
export const weaponName = (id: string) => tk(`statblock.weapon.${id}`);
/** El nombre de una propiedad, de una maestría o de un tipo de munición en el idioma del contenido. */
export const propertyName = (id: string) => tk(`statblock.weaponProperty.${id}`);
export const masteryName = (id: string) => tk(`statblock.weaponMastery.${id}`);
export const ammoName = (id: string) => tk(`statblock.ammo.${id}`);
/** El texto de reglas (Markdown) de una propiedad o de una maestría, en el idioma del contenido. */
export const propertyText = (id: string) => tk(`statblock.weaponPropertyText.${id}`);
export const masteryText = (id: string) => tk(`statblock.weaponMasteryText.${id}`);

/** Si un arma tiene una propiedad. */
export const hasProperty = (w: Weapon, property: string) => w.properties.includes(property);

/** El id de un arma por su nombre, en singular o en plural, traducido o en inglés, o por su id; o undefined. */
export function weaponId(text: string): string | undefined {
	const low = text.trim().toLowerCase();
	if (!low) return undefined;
	return WEAPON_IDS.find((id) =>
		[id, tk(`statblock.weapon.${id}`), tk(`statblock.weaponProf.${id}`), english(`statblock.weapon.${id}`), english(`statblock.weaponProf.${id}`)].some((n) => n.toLowerCase() === low),
	);
}

type Obj = Record<string, unknown>;

/** Competencia con un arma: su categoría, el arma (por id o escrita) o, sin ninguna competencia con armas apuntada, sí. */
export function weaponProficient(id: string, proficiencies: readonly string[]): boolean {
	if (!proficiencies.length) return true;
	const w = WEAPONS[id];
	return proficiencies.some((p) => p.toLowerCase() === w?.category || weaponId(p) === id);
}

/**
 * Rellena un ataque (`attack` de una entrada) con un arma: tipo de ataque (cuerpo a cuerpo, a distancia o, si es
 * arrojadiza, los dos), característica (Fuerza; Destreza a distancia; la mayor si es sutil), alcance y rango, el daño (y
 * el versátil, a dos manos) y la competencia. Quita el bonificador escrito a mano y «con conjuro»; lo demás (texto de
 * antes, objetivos, mágico, ajuste, bonificador alternativo, salvación tras el impacto) se queda.
 */
export function fillWeaponAttack(attack: Obj, id: string, scores: Partial<Record<Ability, number>>, proficiencies: readonly string[]): void {
	const w = WEAPONS[id];
	if (w) fillAttackFrom(attack, w, scores, weaponProficient(id, proficiencies));
}

/**
 * Como `fillWeaponAttack`, con los datos del arma (1.7, paso 4: las propias y las integradas cambiadas, del catálogo) y si
 * es competente con ella. Una propiedad oculta sigue teniendo su efecto (decidido el 2026-12-06).
 */
export function fillAttackFrom(attack: Obj, w: Weapon, scores: Partial<Record<Ability, number>>, proficient: boolean): void {
	const str = scores.str ?? 10;
	const dex = scores.dex ?? 10;
	attack.kind = w.ranged ? "ranged" : w.range ? "both" : "melee";
	attack.ability = hasProperty(w, "finesse") ? (dex > str ? "dex" : "str") : w.ranged ? "dex" : "str";
	const reach = hasProperty(w, "reach") ? "10" : "5";
	attack.range = w.ranged ? w.range : w.range ? `${reach}, ${w.range}` : reach;
	const part = (dice: string, text?: string): Obj => ({ dice, mod: true, type: w.type, ...(text ? { text } : {}) });
	attack.damage = [{ parts: [part(w.dice)] }, ...(w.versatile ? [{ parts: [part(w.versatile, tk("statblock.twoHands"))] }] : [])];
	if (proficient) delete attack.proficient;
	else attack.proficient = false;
	delete attack.to_hit;
	delete attack.spell;
}
