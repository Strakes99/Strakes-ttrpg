// 1.7, paso 3: enlaces {@weapon} y {@armor}, búsqueda de armas, armaduras, maestrías y propiedades, y el detalle de la ficha del arma.
import { setTranslateContent } from "../src/i18n";
import { linkLabel, splitLinkTags, wrapLinkTag } from "../src/links/linkTags";
import { EquipmentCatalog, findArmor, findRule, findWeapon, forgetRule, weaponLinkName, weaponPropertyDetail } from "../src/statblock/equipment";
import { keepLinks, plainTags, rangeText } from "../src/statblock/layout";
import { WEAPONS } from "../src/statblock/weapons";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const empty = (): EquipmentCatalog => ({
	weaponOverrides: {},
	customWeapons: [],
	armorOverrides: {},
	customArmors: [],
	masteryOverrides: {},
	customMasteries: [],
	propertyOverrides: {},
	customProperties: [],
});

// ---------- La marca {@armor} ----------
t("{@armor} es una marca de enlace, como {@weapon}", splitLinkTags("{@armor Plate Armor|placas} y {@weapon Longsword}"), [
	{ kind: "armor", name: "Plate Armor", display: "placas", raw: "{@armor Plate Armor|placas}" },
	" y ",
	{ kind: "weapon", name: "Longsword", display: "Longsword", raw: "{@weapon Longsword}" },
]);
t("envolver en {@armor}", wrapLinkTag(" Escudo ", "armor"), " {@armor Escudo} ");
t("los textos del statblock la conservan; los nombres, solo su texto", [keepLinks("{@armor Shield}"), plainTags("{@armor Shield|escudo}")], ["{@armor Shield}", "escudo"]);

// ---------- Texto del enlace ----------
{
	const tag = (raw: string) => splitLinkTags(raw)[0] as Exclude<ReturnType<typeof splitLinkTags>[number], string>;
	t(
		"arma y armadura sin texto propio: su nombre con «Traducir el contenido»; sin él o con texto propio, lo escrito",
		[linkLabel(tag("{@weapon Longsword}"), "Espada Larga", true), linkLabel(tag("{@weapon Longsword}"), "Espada Larga", false), linkLabel(tag("{@armor Shield|el escudo}"), "Escudo", true)],
		["Espada Larga", "Longsword", "el escudo"],
	);
}

// ---------- Buscar armas ----------
{
	const c = empty();
	const id = (n: string) => findWeapon(n, c)?.info.id;
	t("por id, nombre en inglés o en español, sin mayúsculas ni acentos", [id("longsword"), id("Longsword"), id("espada larga"), id("Bastón"), id("baston")], ["longsword", "longsword", "longsword", "quarterstaff", "quarterstaff"]);
	t("en plural: la encuentra y lo dice", [findWeapon("Espadas Largas", c)?.plural, findWeapon("Longswords", c)?.plural, findWeapon("Longsword", c)?.plural], [true, true, false]);
	t("el texto en plural, en el idioma del contenido", weaponLinkName(findWeapon("Longswords", c)!, c), "Espadas Largas");
	t("no existe", findWeapon("Espada de Bob", c), null);

	c.weaponOverrides.longsword = { name: "Mandoble" };
	c.weaponOverrides.club = { hidden: true };
	c.customWeapons.push({ id: "custom-a", name: "Espada de Bob", category: "martial", dice: "2d4", type: "fire", properties: [] });
	t("con otro nombre: por el nuevo y por los de siempre", [id("Mandoble"), id("Longsword"), weaponLinkName(findWeapon("Longsword", c)!, c)], ["longsword", "longsword", "Mandoble"]);
	t("con otro nombre, en plural: lo escrito (no tiene plural)", weaponLinkName(findWeapon("Espadas Largas", c)!, c), undefined);
	t("la oculta también; la propia, por su nombre", [id("Garrote"), id("espada de bob")], ["club", "custom-a"]);
}

// ---------- Buscar armaduras, maestrías y propiedades ----------
{
	const c = empty();
	c.customArmors.push({ id: "custom-b", name: "Cota de Bob", category: "heavy", ac: 17 });
	t("armaduras por id, nombre en los dos idiomas o la propia", [findArmor("plate", c)?.id, findArmor("Plate Armor", c)?.id, findArmor("armadura de placas", c)?.id, findArmor("Cota de Bob", c)?.ac], ["plate", "plate", "plate", 17]);
	t("armadura que no existe", findArmor("Armadura Natural", c), null);
	t("maestrías y propiedades por id o nombre, en los dos idiomas", [findRule("mastery", "sap", c)?.name, findRule("mastery", "Sap", c)?.id, findRule("property", "A dos manos", c)?.id, findRule("property", "Two-Handed", c)?.name], ["Debilitar", "sap", "two_handed", "A dos manos"]);
}

// ---------- Ficha del arma: detalle de las propiedades ----------
{
	const feet = (r: string) => rangeText(r, { main: "feet", also: [], feet: "word" });
	const metric = (r: string) => rangeText(r, { main: "feet", also: ["meters"], feet: "word" });
	t("munición: rango y tipo", weaponPropertyDetail(WEAPONS.light_crossbow, "ammunition", feet), "alcance 80/320 pies; virote");
	t("con metros", weaponPropertyDetail(WEAPONS.light_crossbow, "ammunition", metric), "alcance 80/320 pies (24/96 m); virote");
	t("arrojadiza, versátil y la lanza de caballería", [weaponPropertyDetail(WEAPONS.javelin, "thrown", feet), weaponPropertyDetail(WEAPONS.longsword, "versatile", feet), weaponPropertyDetail(WEAPONS.lance, "two_handed", feet)], [
		"alcance 30/120 pies",
		"1d10",
		"salvo a caballo",
	]);
	t("las demás, nada", [weaponPropertyDetail(WEAPONS.dagger, "finesse", feet), weaponPropertyDetail(WEAPONS.greatsword, "two_handed", feet)], [null, null]);
	t("un rango de un solo número, o que no es un número", [rangeText("20", { main: "feet", also: [], feet: "word" }), rangeText("a ojo", { main: "feet", also: [], feet: "word" })], ["20 pies", "a ojo"]);
}

// ---------- Revisión de la 1.7 ----------
t("un rango largo que no es un número: tal cual", [rangeText("30/120 ft", { main: "feet", also: [], feet: "word" }), rangeText("80/abc", { main: "feet", also: [], feet: "word" })], ["30/120 ft", "80/abc"]);
{
	const c = empty();
	c.customProperties.push({ id: "custom-p", name: "Llameante", text: "Arde." });
	c.weaponOverrides.dagger = { data: { ...structuredClone(WEAPONS.dagger), properties: [...WEAPONS.dagger.properties, "custom-p"] } };
	c.weaponOverrides.club = { name: "Porra", data: { ...structuredClone(WEAPONS.club), properties: [...WEAPONS.club.properties, "custom-p"] } };
	forgetRule(c, "property", "custom-p");
	t("al eliminar una propiedad propia, el cambio que solo era eso se quita; el que tenía más, se queda", [c.weaponOverrides.dagger, c.weaponOverrides.club?.name, c.weaponOverrides.club?.data], [undefined, "Porra", undefined]);
}
