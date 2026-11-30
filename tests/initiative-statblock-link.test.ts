// 1.5, §11: combatientes vinculados a un statblock (lo que da al añadirlos, sin DOM) y retrato recordado por statblock.
import { initiativeInput, signedMod, statblockStats } from "../src/initiative/statblockLink";
import { memoryKey, recalledPortrait, rememberPortrait } from "../src/initiative/portrait";
import { fakePlugin, t } from "./helpers";

const fm = { statblock: "dnd5e-2024", name: "Orc", hp_formula: "2d8 + 6", dex: 12, cr: "1/2" };
t("statblock: nombre, PG medios de la fórmula y modificador de iniciativa", statblockStats(fm, "ST-Orc"), { name: "Orc", hp: 15, initiative: 1 });
t("statblock: sin `name`, el de la nota; sin PG ni Destreza, nada", statblockStats({ statblock: "dnd5e-2024" }, "Orco"), { name: "Orco" });
t("statblock: PG escritos mandan sobre la fórmula", statblockStats({ ...fm, hp: 20 }, "x").hp, 20);

t("iniciativa: lo escrito manda", initiativeInput("15", 3), "15");
t("iniciativa: vacía y con modificador, 1d20 + modificador", [initiativeInput("", 3), initiativeInput("  ", 0)], ["+3", "+0"]);
t("iniciativa: modificador negativo como «d20-1» («-1» sería un número fijo)", initiativeInput("", -1), "d20-1");
t("iniciativa: vacía y sin statblock, vacía (1d20)", initiativeInput("", undefined), "");
t("modificador para mostrar", [signedMod(2), signedMod(0), signedMod(-1)], ["+2", "+0", "−1"]);

{
	// 1.5.1, paso 3b: con statblock, por el statblock; con un nombre propio (que no es el del statblock), por el nombre.
	const plugin = fakePlugin({ "Statblocks/ST-Goblin.md": "Goblin" });
	t("retrato: por statblock si lo tiene (su campo name o su nota); si no, por nombre", [memoryKey(plugin, { name: "Goblin 3", statblock: "Statblocks/ST-Goblin.md" }), memoryKey(plugin, { name: "Lobo 2", statblock: "S/Lobo.md" }), memoryKey(plugin, { name: "Goblin 3" }), memoryKey(plugin, "Goblin 3")], [
		"statblock:Statblocks/ST-Goblin.md",
		"statblock:S/Lobo.md",
		"goblin",
		"goblin",
	]);
	t("retrato: con statblock y nombre propio, por el nombre", memoryKey(plugin, { name: "Jefe Grik", statblock: "Statblocks/ST-Goblin.md" }), "jefe grik");
}
{
	const plugin = fakePlugin({ "S/ST-Goblin.md": "Goblin" });
	const face = { path: "goblin.png", x: 0, y: 0, scale: 1 };
	const boss = { path: "jefe.png", x: 0, y: 0, scale: 1 };
	rememberPortrait(plugin, { name: "Goblin 1", statblock: "S/ST-Goblin.md" }, face);
	t("retrato: el del statblock vale para los demás con ese statblock", recalledPortrait(plugin, { name: "Goblin 2", statblock: "S/ST-Goblin.md" }), face);
	t("retrato: un nombre propio sin retrato propio usa el del statblock", recalledPortrait(plugin, { name: "Jefe", statblock: "S/ST-Goblin.md" }), face);
	rememberPortrait(plugin, { name: "Jefe", statblock: "S/ST-Goblin.md" }, boss);
	t("retrato: el del nombre propio no cambia el del statblock", [recalledPortrait(plugin, { name: "Jefe", statblock: "S/ST-Goblin.md" }), recalledPortrait(plugin, { name: "Goblin 3", statblock: "S/ST-Goblin.md" })], [boss, face]);
}
