// 1.7, paso 4: las armas y armaduras en los statblocks: la CA y su nota desde el equipo, el equipo con sus marcas, las
// competencias con armas como enlaces, el nombre de un ataque con su marca y el importador.
import { setTranslateContent } from "../src/i18n";
import { statblockStats } from "../src/initiative/statblockLink";
import { ARMORS } from "../src/statblock/armor";
import { readStatblock } from "../src/statblock/data";
import { armorClass, EquipmentCatalog, gearArmors, gearMark, weaponProficiencyMark, weaponProficientIn, allWeapons } from "../src/statblock/equipment";
import { convertMonster, legendaryGroupIndex } from "../src/statblock/import5e";
import { StatblockLayout, statblockLayout } from "../src/statblock/layout";
import { convertDraft } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE } from "../src/statblock/template";
import { fillAttackFrom } from "../src/statblock/weapons";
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
const conditions = { customConditions: [], conditionOverrides: {} };
const sb = (fm: Record<string, unknown>) => readStatblock({ statblock: "dnd5e-2024", ...fm }, "Criatura");
const lay = (fm: Record<string, unknown>, c: EquipmentCatalog = empty()): StatblockLayout => statblockLayout(sb(fm), { template: BUILTIN_TEMPLATE, catalog: { ...conditions, ...c } });

// ---------- La CA con armaduras ----------
t("armadura sin Destreza más escudo", armorClass([ARMORS.chain_mail, ARMORS.shield], 14), 18);
t("ligera: toda la Destreza; media: hasta 2", [armorClass([ARMORS.leather], 16), armorClass([ARMORS.breastplate], 18), armorClass([ARMORS.breastplate], 8)], [14, 16, 13]);
t("solo escudo: 10 + Des + 2; sin armaduras, nada", [armorClass([ARMORS.shield], 14), armorClass([], 14)], [14, undefined]);

// ---------- Armaduras del equipo y etiquetas escritas ----------
{
	const c = empty();
	t(
		"las armaduras del equipo: solo las marcas que se encuentran, con su marca",
		gearArmors(["{@weapon Maza}", "{@armor Cota de Malla}", "Cota de Malla", "{@armor Shield|escudo de roble}", "{@armor Nada}"], c).map((a) => [a.mark, a.armor.id]),
		[
			["{@armor Cota de Malla}", "chain_mail"],
			["{@armor Shield|escudo de roble}", "shield"],
		],
	);
	t("lo escrito que es un arma o una armadura pasa a su marca, con la cantidad detrás", [gearMark("Jabalina (6)", c), gearMark(" Cota de Malla ", c), gearMark("Longsword", c), gearMark("Símbolo sagrado", c), gearMark("{@weapon Maza}", c)], [
		"{@weapon Jabalina} (6)",
		"{@armor Cota de Malla}",
		"{@weapon Longsword}",
		"Símbolo sagrado",
		"{@weapon Maza}",
	]);
	c.customWeapons.push({ id: "custom-a", name: "Espada de Bob", category: "martial", dice: "2d4", type: "fire", properties: ["finesse"] });
	t("una propia, por su nombre", gearMark("Espada de Bob (2)", c), "{@weapon Espada de Bob} (2)");
	const bob = allWeapons(c).find((w) => w.id === "custom-a")!;
	t("competente con una propia: por su nombre o su categoría", [weaponProficientIn(bob, ["Espada de Bob"], c), weaponProficientIn(bob, ["martial"], c), weaponProficientIn(bob, ["simple"], c)], [true, true, false]);
	t("competencias como enlaces: integrada en plural, propia por su nombre, lo demás nada", [weaponProficiencyMark("longsword", c), weaponProficiencyMark("Espada de Bob", c), weaponProficiencyMark("Ballestas pesadas de mano", c)], [
		"{@weapon longsword|Espadas Largas}",
		"{@weapon Espada de Bob}",
		undefined,
	]);
	const attack: Record<string, unknown> = {};
	fillAttackFrom(attack, bob, { str: 10, dex: 16 }, true);
	t("rellenar un ataque con una propia (sutil: la Destreza)", [attack.kind, attack.ability, (attack.damage as { parts: { type: string }[] }[])[0].parts[0].type], ["melee", "dex", "fire"]);
}

// ---------- El statblock dibujado ----------
{
	const gear = ["{@weapon Maza}", "{@armor Chain Mail}", "{@armor Escudo}", "Símbolo sagrado"];
	t("sin CA ni nota: se calculan y la nota nombra las armaduras como enlaces", lay({ gear, scores: { dex: 14 } }).values.ac?.value, "18 ({@armor Chain Mail}, {@armor Escudo})");
	t(
		"lo escrito manda: con la CA escrita, la nota solo si también está escrita",
		[lay({ gear, ac: 15 }).values.ac?.value, lay({ gear, ac: 15, ac_note: "natural armor" }).values.ac?.value, lay({ gear, ac_note: "natural armor" }).values.ac?.value],
		["15", "15 (Armadura Natural)", "18 (Armadura Natural)"],
	);
	t("sin armaduras en el equipo, como antes", lay({ gear: ["Chain Mail"] }).values.ac, undefined);
	t("el equipo, con sus marcas", lay({ gear }).values.gear?.value, "{@weapon Maza}, {@armor Chain Mail}, {@armor Escudo}, Símbolo sagrado");
	const named = lay({ entries: [{ kind: "actions", name: "{@weapon Espada Larga}", text: "Hace daño." }] });
	const entry = named.sections.flatMap((s) => s.entries)[0];
	t("el nombre de un ataque con su marca: el enlace se conserva", [entry.name, entry.markdown?.startsWith("***{@weapon Espada Larga}:***")], ["{@weapon Espada Larga}", true]);
}

// ---------- Tracker: la CA de un statblock con armaduras ----------
t("la CA para el tracker: la escrita o, con el catálogo, la de las armaduras", [statblockStats({ statblock: "dnd5e-2024", gear: ["{@armor Plate Armor}"] }, "X", empty()).ac, statblockStats({ statblock: "dnd5e-2024", gear: ["{@armor Plate Armor}"] }, "X").ac], [18, undefined]);

// ---------- Al abrir una nota en el formulario ----------
{
	const draft: Record<string, unknown> = { gear: ["Jabalina (6)", "Cota de Malla", "Cuerda"] };
	convertDraft(draft, empty());
	t("el equipo escrito pasa a sus marcas", draft.gear, ["{@weapon Jabalina} (6)", "{@armor Cota de Malla}", "Cuerda"]);
}

// ---------- Importar ----------
{
	const ctx = { groups: legendaryGroupIndex([]), headings: { regionalEffects: "Regional Effects" } };
	const conv = (m: Record<string, unknown>) => convertMonster({ name: "Test", source: "MM", ...m }, ctx).data;
	t("CA de 2014: las armaduras de «from» pasan a su marca; «natural armor», texto", [conv({ ac: [{ ac: 18, from: ["{@item plate armor|phb}", "{@item shield|phb}"] }] }), conv({ ac: [{ ac: 13, from: ["natural armor"] }] })].map((d) => [d.ac, d.ac_note]), [
		[18, "{@armor Plate Armor}, {@armor Shield}"],
		[13, "natural armor"],
	]);
	t("una armadura mágica, texto", conv({ ac: [{ ac: 19, from: ["{@item +1 plate armor|dmg}"] }] }).ac_note, "+1 plate armor");
	t("equipo de 2024: armas y armaduras con su marca", conv({ gear: ["chain mail|xphb", { item: "javelin|xphb", quantity: 6 }, "holy symbol|xphb"] }).gear, ["{@armor Chain Mail}", "{@weapon Javelin} (6)", "Holy Symbol"]);
}

// ---------- Revisión de la 1.7 ----------
{
	const c = empty();
	c.armorOverrides.plate = { hidden: true };
	c.customArmors.push({ id: "custom-p", name: "Plate Armor", category: "heavy", ac: 19 });
	c.weaponOverrides.longsword = { hidden: true };
	c.customWeapons.push({ id: "custom-l", name: "Longsword", category: "martial", dice: "1d10", type: "slashing", properties: [] });
	t("con la integrada oculta, manda la propia del mismo nombre", [armorClass(gearArmors(["{@armor Plate Armor}"], c).map((a) => a.armor), 10), weaponProficientIn(allWeapons(c).find((w) => w.id === "custom-l")!, ["Longsword"], c)], [19, true]);
	const draft: Record<string, unknown> = { weapon_proficiencies: ["Longsword", "Espadas Cortas"] };
	convertDraft(draft, c);
	t("al abrir la nota, la competencia con la propia se queda con su nombre", draft.weapon_proficiencies, ["Longsword", "shortsword"]);
}
{
	const ctx = { groups: legendaryGroupIndex([]), headings: { regionalEffects: "Regional Effects" } };
	t("una marca que no es un objeto no pasa a armadura", convertMonster({ name: "Test", source: "MM", ac: [{ ac: 15, from: ["{@spell shield}"] }] }, ctx).data.ac_note, "shield");
}
