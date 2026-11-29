import { InitiativeTracker } from "../src/initiative/tracker";
import { CombatantState, activeConditions, combatantConditions } from "../src/initiative/conditions";
import { fakePlugin, t } from "./helpers";
const plugin = fakePlugin();
const tr = new InitiativeTracker(plugin);
// Deshacer y rehacer (todo, desde el paso 8; antes solo las altas): un alta de varios a la vez es un solo paso.
const group = [tr.add({ name: "Goblin 1", initiative: 10, isPlayer: true }), tr.add({ name: "Goblin 2", initiative: 9, isPlayer: true }), tr.add({ name: "Goblin 3", initiative: 8, isPlayer: true })];
tr.flushHistory();
tr.add({ name: "Ana", initiative: 20, isPlayer: true });
tr.flushHistory();
t("se puede deshacer", tr.canUndo, true);
tr.undo();
t("deshacer quita solo el último alta", plugin.settings.combat.combatants.map((c) => c.name), ["Goblin 1", "Goblin 2", "Goblin 3"]);
tr.undo();
t("deshacer el grupo de 3 a la vez", plugin.settings.combat.combatants.length, 0);
tr.redo();
t("rehacer devuelve el grupo con los mismos datos", plugin.settings.combat.combatants.map((c) => [c.name, c.initiative, c.isPlayer, c.id]), group.map((c) => [c.name, c.initiative, c.isPlayer, c.id]));
t("todavía se puede rehacer Ana", tr.canRedo, true);
tr.add({ name: "Orco", initiative: 5 });
t("un alta nueva descarta el rehacer", tr.canRedo, false);
// Muerto automático
const isDead = (s: CombatantState) => combatantConditions({ ...s, conditions: [] }, plugin.settings).some((a) => a.info.id === "dead");
t("enemigo a 0 → muerto", isDead({ isPlayer: false, hp: 0, maxHp: 10 }), true);
t("enemigo a 1 → vivo", isDead({ isPlayer: false, hp: 1, maxHp: 10 }), false);
t("PJ a -44 de 45 → vivo", isDead({ isPlayer: true, hp: -44, maxHp: 45 }), false);
t("PJ a -45 de 45 → muerto", isDead({ isPlayer: true, hp: -45, maxHp: 45 }), true);
t("PJ sin máximo → nunca", isDead({ isPlayer: true, hp: -99, maxHp: null }), false);
const ids = activeConditions([], plugin.settings, { isPlayer: false, hp: 0, maxHp: 10 }).map((a) => a.info.id + (a.auto ? "@" : ""));
t("Muerto y Ensangrentado automáticas", ids, ["bloodied@", "dead@"]);
