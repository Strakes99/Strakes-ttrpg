// 1.6, paso 7b: las armas del SRD 5.2. El relleno de un ataque al elegir una y las competencias con armas.
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { convertDraft } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE } from "../src/statblock/template";
import { EquipmentCatalog, findWeapon, weaponProficientIn } from "../src/statblock/equipment";
import { fillAttackFrom, WEAPON_IDS, weaponId } from "../src/statblock/weapons";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

type Obj = Record<string, unknown>;
const catalog: EquipmentCatalog = { weaponOverrides: {}, customWeapons: [], armorOverrides: {}, customArmors: [], masteryOverrides: {}, customMasteries: [], propertyOverrides: {}, customProperties: [] };
const weaponProficient = (id: string, profs: string[]) => weaponProficientIn(findWeapon(id, catalog)!.info, profs, catalog);
const fill = (id: string, scores: { str?: number; dex?: number } = {}, profs: string[] = [], attack: Obj = {}) => {
	fillAttackFrom(attack, findWeapon(id, catalog)!.info, scores, weaponProficient(id, profs));
	return attack;
};

// ---------- La tabla ----------
{
	t("las 38 armas del SRD 5.2", WEAPON_IDS.length, 38);
	const missing = (dict: Record<string, string>) => WEAPON_IDS.filter((id) => !dict[`statblock.weapon.${id}`] || !dict[`statblock.weaponProf.${id}`]);
	t("cada una con su nombre y su plural en los dos idiomas", [missing(en), missing(es)], [[], []]);
	t("por su nombre, en singular o plural, traducido o en inglés", [weaponId("Espada corta"), weaponId("espadas cortas"), weaponId("Shortswords"), weaponId("war pick"), weaponId("Mordisco")], [
		"shortsword",
		"shortsword",
		"shortsword",
		"war_pick",
		undefined,
	]);
}

// ---------- El relleno ----------
{
	t("espada larga: cuerpo a cuerpo con Fuerza, alcance 5 y el daño a dos manos", fill("longsword", { str: 16, dex: 12 }), {
		kind: "melee",
		ability: "str",
		range: "5",
		damage: [{ parts: [{ dice: "1d8", mod: true, type: "slashing" }] }, { parts: [{ dice: "1d10", mod: true, type: "slashing", text: "a dos manos" }] }],
	});
	t("daga (sutil y arrojadiza): los dos tipos, la mayor característica y el rango", [fill("dagger", { str: 10, dex: 16 }), fill("dagger", { str: 14, dex: 14 })].map((a) => [a.kind, a.ability, a.range]), [
		["both", "dex", "5, 20/60"],
		["both", "str", "5, 20/60"],
	]);
	t("arco largo: a distancia con Destreza", ((a) => [a.kind, a.ability, a.range])(fill("longbow", { str: 18, dex: 10 })), ["ranged", "dex", "150/600"]);
	t("guja: alcance 10", fill("glaive").range, "10");
	t("cerbatana: daño 1", (fill("blowgun").damage as Obj[])[0], { parts: [{ dice: "1", mod: true, type: "piercing" }] });
	const kept = fill("mace", {}, [], { before: "Con su maza", magic: 1, to_hit: 7, spell: true, kind: "ranged", proficient: "expertise" });
	t("sustituye lo del arma y conserva lo demás", [kept.before, kept.magic, kept.to_hit, kept.spell, kept.kind, kept.proficient], ["Con su maza", 1, undefined, undefined, "melee", undefined]);
}

// ---------- La competencia ----------
{
	t("sin competencias con armas apuntadas: competente", weaponProficient("longsword", []), true);
	t("por la categoría", [weaponProficient("longsword", ["martial"]), weaponProficient("longsword", ["simple"])], [true, false]);
	t("por el arma, con su id o escrita", [weaponProficient("shortsword", ["simple", "shortsword"]), weaponProficient("shortsword", ["Espadas cortas"]), weaponProficient("rapier", ["Espadas cortas"])], [true, true, false]);
	t("sin competencia, se desmarca", fill("longsword", {}, ["simple"]).proficient, false);
}

// ---------- En el statblock ----------
{
	const sb = readStatblock({ statblock: "dnd5e-2024", cr: "1", weapon_proficiencies: ["simple", "Shortsword", "Bastones de fresno"] }, "X");
	t("las armas se leen por su id", sb.weapon_proficiencies, ["simple", "shortsword", "Bastones de fresno"]);
	const l = statblockLayout(sb, { template: BUILTIN_TEMPLATE, catalog: { customConditions: [], conditionOverrides: {} } });
	t("y se ven en plural, traducidas, como enlaces (1.7)", l.values.weaponProficiencies?.value, "Sencillas, {@weapon shortsword|Espadas Cortas}, Bastones de fresno");
}
{
	const draft: Record<string, unknown> = { weapon_proficiencies: ["simple", "Espadas cortas", "Longswords", "Bastones de fresno"] };
	convertDraft(draft);
	t("al abrir la nota, las armas escritas pasan a su id", draft.weapon_proficiencies, ["simple", "shortsword", "longsword", "Bastones de fresno"]);
}
