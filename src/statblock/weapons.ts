import { TC, TranslationKey } from "../i18n";
import en from "../i18n/locales/en.json";
import type { Ability } from "./data";

/**
 * Las armas del SRD 5.2 (1.6, paso 7b): el formulario las sugiere en el nombre de un ataque y, al elegir una, rellena el
 * ataque; también se sugieren en «Otra» de las competencias con armas. Nombres en `statblock.weapon.<id>` (singular, el
 * de la entrada) y `statblock.weaponProf.<id>` (plural, el de la competencia, como «Sencillas» y «Marciales»).
 */
export interface Weapon {
	category: "simple" | "martial";
	/** Arma a distancia (las demás, cuerpo a cuerpo). */
	ranged?: boolean;
	/** «1d6», o «1» (la cerbatana). */
	dice: string;
	type: "bludgeoning" | "piercing" | "slashing";
	finesse?: boolean;
	reach?: boolean;
	/** Rango normal/largo: el de las armas a distancia y el de las arrojadizas. */
	range?: string;
	/** El dado a dos manos (versátil). */
	versatile?: string;
}

export const WEAPONS: Record<string, Weapon> = {
	// Sencillas cuerpo a cuerpo.
	club: { category: "simple", dice: "1d4", type: "bludgeoning" },
	dagger: { category: "simple", dice: "1d4", type: "piercing", finesse: true, range: "20/60" },
	greatclub: { category: "simple", dice: "1d8", type: "bludgeoning" },
	handaxe: { category: "simple", dice: "1d6", type: "slashing", range: "20/60" },
	javelin: { category: "simple", dice: "1d6", type: "piercing", range: "30/120" },
	light_hammer: { category: "simple", dice: "1d4", type: "bludgeoning", range: "20/60" },
	mace: { category: "simple", dice: "1d6", type: "bludgeoning" },
	quarterstaff: { category: "simple", dice: "1d6", type: "bludgeoning", versatile: "1d8" },
	sickle: { category: "simple", dice: "1d4", type: "slashing" },
	spear: { category: "simple", dice: "1d6", type: "piercing", range: "20/60", versatile: "1d8" },
	// Sencillas a distancia.
	dart: { category: "simple", ranged: true, dice: "1d4", type: "piercing", finesse: true, range: "20/60" },
	light_crossbow: { category: "simple", ranged: true, dice: "1d8", type: "piercing", range: "80/320" },
	shortbow: { category: "simple", ranged: true, dice: "1d6", type: "piercing", range: "80/320" },
	sling: { category: "simple", ranged: true, dice: "1d4", type: "bludgeoning", range: "30/120" },
	// Marciales cuerpo a cuerpo.
	battleaxe: { category: "martial", dice: "1d8", type: "slashing", versatile: "1d10" },
	flail: { category: "martial", dice: "1d8", type: "bludgeoning" },
	glaive: { category: "martial", dice: "1d10", type: "slashing", reach: true },
	greataxe: { category: "martial", dice: "1d12", type: "slashing" },
	greatsword: { category: "martial", dice: "2d6", type: "slashing" },
	halberd: { category: "martial", dice: "1d10", type: "slashing", reach: true },
	lance: { category: "martial", dice: "1d10", type: "piercing", reach: true },
	longsword: { category: "martial", dice: "1d8", type: "slashing", versatile: "1d10" },
	maul: { category: "martial", dice: "2d6", type: "bludgeoning" },
	morningstar: { category: "martial", dice: "1d8", type: "piercing" },
	pike: { category: "martial", dice: "1d10", type: "piercing", reach: true },
	rapier: { category: "martial", dice: "1d8", type: "piercing", finesse: true },
	scimitar: { category: "martial", dice: "1d6", type: "slashing", finesse: true },
	shortsword: { category: "martial", dice: "1d6", type: "piercing", finesse: true },
	trident: { category: "martial", dice: "1d8", type: "piercing", range: "20/60", versatile: "1d10" },
	warhammer: { category: "martial", dice: "1d8", type: "bludgeoning", versatile: "1d10" },
	war_pick: { category: "martial", dice: "1d8", type: "piercing", versatile: "1d10" },
	whip: { category: "martial", dice: "1d4", type: "slashing", finesse: true, reach: true },
	// Marciales a distancia.
	blowgun: { category: "martial", ranged: true, dice: "1", type: "piercing", range: "25/100" },
	hand_crossbow: { category: "martial", ranged: true, dice: "1d6", type: "piercing", range: "30/120" },
	heavy_crossbow: { category: "martial", ranged: true, dice: "1d10", type: "piercing", range: "100/400" },
	longbow: { category: "martial", ranged: true, dice: "1d8", type: "piercing", range: "150/600" },
	musket: { category: "martial", ranged: true, dice: "1d12", type: "piercing", range: "40/120" },
	pistol: { category: "martial", ranged: true, dice: "1d10", type: "piercing", range: "30/90" },
};
export const WEAPON_IDS = Object.keys(WEAPONS);

const tk = (key: string) => TC(key as TranslationKey);
const english = (key: string) => (en as Record<string, string>)[key] ?? "";

/** El nombre de un arma en el idioma del contenido: el de la entrada (singular). */
export const weaponName = (id: string) => tk(`statblock.weapon.${id}`);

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
	if (!w) return;
	const str = scores.str ?? 10;
	const dex = scores.dex ?? 10;
	attack.kind = w.ranged ? "ranged" : w.range ? "both" : "melee";
	attack.ability = w.finesse ? (dex > str ? "dex" : "str") : w.ranged ? "dex" : "str";
	const reach = w.reach ? "10" : "5";
	attack.range = w.ranged ? w.range : w.range ? `${reach}, ${w.range}` : reach;
	const part = (dice: string, text?: string): Obj => ({ dice, mod: true, type: w.type, ...(text ? { text } : {}) });
	attack.damage = [{ parts: [part(w.dice)] }, ...(w.versatile ? [{ parts: [part(w.versatile, tk("statblock.twoHands"))] }] : [])];
	if (weaponProficient(id, proficiencies)) delete attack.proficient;
	else attack.proficient = false;
	delete attack.to_hit;
	delete attack.spell;
}
