// 1.5.1, paso 6: la CA de cada combatiente (escrita a mano o la de su statblock) y en los encuentros.
import { groupAlike, normalizeEncounter, sortCombatantsBy } from "../src/initiative/encounters";
import { statblockStats } from "../src/initiative/statblockLink";
import { DEFAULT_SETTINGS } from "../src/types";
import { t } from "./helpers";

t("statblock: la CA, un número", statblockStats({ statblock: "dnd5e-2024", ac: 15 }, "Orco").ac, 15);
t("statblock: la CA con texto, el número del principio", statblockStats({ statblock: "dnd5e-2024", ac: "11 (16 with barkskin)" }, "Druida").ac, 11);
t("statblock: sin CA, nada", statblockStats({ statblock: "dnd5e-2024" }, "X").ac, undefined);

const enc = normalizeEncounter({ name: "E", combatants: [{ name: "Ana", ac: 17 }, { name: "Goblin 1", statblock: "S/Goblin.md" }, { name: "Goblin 2", statblock: "S/Goblin.md", ac: 12.4 }, { name: "Raro", ac: "x" }] }, "E")!;
t("leer el JSON: la CA escrita, entera; si no es un número, no", enc.combatants.map((c) => c.ac), [17, undefined, 12, undefined]);

const list = enc.combatants.slice(0, 3);
sortCombatantsBy(list, "ac", false, { statblockAc: (c) => (c.statblock ? 15 : undefined) });
t("ordenar por CA: la escrita o la del statblock, de mayor a menor", list.map((c) => c.name), ["Ana", "Goblin 1", "Goblin 2"]);

const grouped = normalizeEncounter({ name: "G", combatants: [{ name: "Lobo 1" }, { name: "Lobo 2" }, { name: "Lobo 3", ac: 14 }] }, "G")!;
groupAlike(grouped, DEFAULT_SETTINGS.encounterGroupIgnore);
t("agrupar: una CA escrita distinta no se agrupa", grouped.combatants.map((c) => [c.name, c.count ?? 1, c.ac ?? null]), [["Lobo", 2, null], ["Lobo 3", 1, 14]]);
