// 1.7, paso 1: los datos de las armas (propiedades, munición y maestría) y de las armaduras del SRD 5.2, y los nombres y
// textos de las propiedades y las maestrías.
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import { setTranslateContent } from "../src/i18n";
import { ARMOR_CATEGORIES, ARMOR_IDS, ARMORS, armorCategoryName, armorId, armorName } from "../src/statblock/armor";
import { AMMO, masteryName, propertyName, WEAPON_IDS, WEAPON_MASTERIES, WEAPON_PROPERTIES, weaponName, WEAPONS } from "../src/statblock/weapons";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const dicts = { en: en as Record<string, string>, es: es as Record<string, string> };
const missing = (keys: string[]) => Object.entries(dicts).flatMap(([lang, d]) => keys.filter((k) => !d[k]).map((k) => `${lang}: ${k}`));

// ---------- Las armas ----------
{
	const props = WEAPON_PROPERTIES as readonly string[];
	const wrong = WEAPON_IDS.flatMap((id) => {
		const w = WEAPONS[id];
		const has = (p: string) => w.properties.includes(p);
		const out: string[] = [];
		if (w.properties.some((p) => !props.includes(p) || p === "range")) out.push(`${id}: propiedad desconocida`);
		if (!w.mastery || !(WEAPON_MASTERIES as readonly string[]).includes(w.mastery)) out.push(`${id}: maestría`);
		// El rango, con Munición o Arrojadiza (y solo con ellas); la munición, con Munición; el daño a dos manos, con Versátil.
		if (!!w.range !== (has("ammunition") || has("thrown"))) out.push(`${id}: rango`);
		if (has("ammunition") && has("thrown")) out.push(`${id}: munición y arrojadiza`);
		if (!!w.ammo !== has("ammunition") || (w.ammo && !(AMMO as readonly string[]).includes(w.ammo))) out.push(`${id}: munición`);
		if (!!w.versatile !== has("versatile")) out.push(`${id}: versátil`);
		// Las de munición son a distancia.
		if (has("ammunition") && !w.ranged) out.push(`${id}: munición cuerpo a cuerpo`);
		return out;
	});
	t("cada arma: propiedades conocidas, maestría, rango, munición y daño a dos manos coherentes", wrong, []);
	t("la lanza de caballería: a dos manos salvo a caballo", [WEAPONS.lance.properties.includes("two_handed"), WEAPONS.lance.unlessMounted], [true, true]);
	t("algunas del SRD 5.2", [WEAPONS.longsword, WEAPONS.light_crossbow.ammo, WEAPONS.dagger.properties, WEAPONS.greatsword.mastery], [
		{ category: "martial", dice: "1d8", type: "slashing", properties: ["versatile"], versatile: "1d10", mastery: "sap" },
		"bolt",
		["finesse", "light", "thrown"],
		"graze",
	]);
	t("las maestrías se reparten entre las 38", Object.fromEntries(WEAPON_MASTERIES.map((m) => [m, WEAPON_IDS.filter((id) => WEAPONS[id].mastery === m).length])), {
		cleave: 2,
		graze: 2,
		nick: 4,
		push: 4,
		sap: 6,
		slow: 7,
		topple: 5,
		vex: 8,
	});
	t("el mayal", [weaponName("flail"), es["statblock.weaponProf.flail"]], ["Mayal", "Mayales"]);
}

// ---------- Propiedades, maestrías y munición ----------
{
	t("10 propiedades y 8 maestrías", [WEAPON_PROPERTIES.length, WEAPON_MASTERIES.length], [10, 8]);
	t(
		"nombre y texto de cada propiedad y maestría, y nombre de cada munición, en los dos idiomas",
		missing([
			...WEAPON_PROPERTIES.flatMap((p) => [`statblock.weaponProperty.${p}`, `statblock.weaponPropertyText.${p}`]),
			...WEAPON_MASTERIES.flatMap((m) => [`statblock.weaponMastery.${m}`, `statblock.weaponMasteryText.${m}`]),
			...AMMO.map((a) => `statblock.ammo.${a}`),
			"statblock.unlessMounted",
		]),
		[],
	);
	t("nombres en el idioma del contenido", [propertyName("two_handed"), masteryName("vex"), masteryName("cleave")], ["A dos manos", "Abrumar", "Barrer"]);
}

// ---------- Las armaduras ----------
{
	t("las 13 armaduras del SRD 5.2", ARMOR_IDS.length, 13);
	t(
		"cada una con su nombre en los dos idiomas, y cada categoría",
		missing([...ARMOR_IDS.map((id) => `statblock.armorName.${id}`), ...ARMOR_CATEGORIES.map((c) => `statblock.armorCategory.${c}`)]),
		[],
	);
	t("la CA de algunas", [ARMORS.leather, ARMORS.breastplate, ARMORS.chain_mail, ARMORS.shield], [
		{ category: "light", ac: 11, dex: true },
		{ category: "medium", ac: 14, dex: 2 },
		{ category: "heavy", ac: 16, strength: 13, stealth: true },
		{ category: "shield", ac: 2, adds: true },
	]);
	t("por su nombre, traducido o en inglés, o por su id", [armorId("Cota de malla"), armorId("chain mail"), armorId("half plate armor"), armorId("Camisa de mallas"), armorId("plate"), armorId("Espada larga")], [
		"chain_mail",
		"chain_mail",
		"half_plate",
		"chain_shirt",
		"plate",
		undefined,
	]);
	t("nombres en el idioma del contenido", [armorName("half_plate"), armorCategoryName("heavy")], ["Media Armadura de Placas", "Armadura pesada"]);
}
