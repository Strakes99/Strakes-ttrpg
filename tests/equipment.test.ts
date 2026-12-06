// 1.7, paso 2: el catálogo de armas, armaduras, maestrías y propiedades (integradas con sus cambios, y las propias).
import { setTranslateContent } from "../src/i18n";
import { armorAcText, ARMORS } from "../src/statblock/armor";
import { allArmors, allMasteries, allProperties, allWeapons, EquipmentCatalog, forgetRule } from "../src/statblock/equipment";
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

// ---------- Sin cambios ----------
{
	const c = empty();
	t("las integradas, en el orden de la tabla, con su nombre del idioma del contenido", [allWeapons(c).length, allWeapons(c)[0].name, allArmors(c).length, allMasteries(c).length, allProperties(c).length], [38, "Garrote", 13, 8, 10]);
	const dagger = allWeapons(c).find((w) => w.id === "dagger");
	t("con sus datos y sin marcas", dagger && [dagger.properties, dagger.custom, dagger.hidden, dagger.modified], [["finesse", "light", "thrown"], false, false, false]);
	t("el texto de una maestría", allMasteries(c).find((m) => m.id === "sap")?.text.startsWith("Si impactas a una criatura con esta arma, esa criatura tiene Desventaja"), true);
}

// ---------- Cambios, ocultas y propias ----------
{
	const c = empty();
	c.weaponOverrides.longsword = { name: "Mandoble", data: { ...structuredClone(WEAPONS.longsword), dice: "1d10" } };
	c.weaponOverrides.club = { hidden: true };
	c.customWeapons.push({ id: "custom-a", name: "Espada de Bob", category: "martial", dice: "2d4", type: "fire", properties: ["custom-p"], mastery: "custom-m" });
	c.armorOverrides.shield = { data: { ...ARMORS.shield, ac: 3 } };
	c.masteryOverrides.vex = { text: "Otra regla." };
	c.customMasteries.push({ id: "custom-m", name: "Quemar", text: "Arde." });
	c.customProperties.push({ id: "custom-p", name: "Llameante", text: "Arde también." });

	const weapons = allWeapons(c);
	const longsword = weapons.find((w) => w.id === "longsword");
	t("un arma cambiada: su nombre y sus datos, con su punto", longsword && [longsword.name, longsword.dice, longsword.modified], ["Mandoble", "1d10", true]);
	t("la oculta no sale, salvo al pedirla", [weapons.some((w) => w.id === "club"), allWeapons(c, { includeHidden: true }).find((w) => w.id === "club")?.hidden], [false, true]);
	t("oculta sin otros cambios: sin punto", allWeapons(c, { includeHidden: true }).find((w) => w.id === "club")?.modified, false);
	t("la propia, al final", [weapons[weapons.length - 1].name, weapons[weapons.length - 1].custom], ["Espada de Bob", true]);
	t("los cambios no tocan la tabla", WEAPONS.longsword.dice, "1d8");
	t("el escudo cambiado", allArmors(c).find((a) => a.id === "shield")?.ac, 3);
	t("una maestría con otro texto; la propia, al final", [allMasteries(c).find((m) => m.id === "vex")?.text, allMasteries(c).find((m) => m.id === "vex")?.name, allMasteries(c)[8].name], ["Otra regla.", "Abrumar", "Quemar"]);

	// Al eliminar una maestría o propiedad propia, se quita de las armas.
	t("quitar una propiedad propia de las armas", [forgetRule(c, "property", "custom-p"), c.customWeapons[0].properties], [1, []]);
	t("quitar una maestría propia de las armas", [forgetRule(c, "mastery", "custom-m"), c.customWeapons[0].mastery], [1, undefined]);
}

// ---------- CA como texto ----------
t("la CA de las armaduras como texto", [armorAcText(ARMORS.leather), armorAcText(ARMORS.breastplate), armorAcText(ARMORS.plate), armorAcText(ARMORS.shield)], [
	"11 + mod. de Des",
	"14 + mod. de Des (máx. 2)",
	"18",
	"+2",
]);
