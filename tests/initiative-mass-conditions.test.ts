// 1.5.1, paso 8: condiciones en masa (los datos de una plantilla, copiados a cada marcado, en la copia de la ficha).
import { conditionById } from "../src/initiative/conditions";
import { InitiativeTracker } from "../src/initiative/tracker";
import { Combatant } from "../src/types";
import { fakePlugin, t } from "./helpers";

const plugin = fakePlugin();
const tr = new InitiativeTracker(plugin);
const mage = tr.add({ name: "Mago", initiative: 20, hp: 20, maxHp: 20, isPlayer: true });
const g1 = tr.add({ name: "Goblin 1", initiative: 15, hp: 7, maxHp: 7 });
const g2 = tr.add({ name: "Goblin 2", initiative: 10, hp: 7, maxHp: 7 });
tr.addCondition(g2.id, "paralyzed");
tr.setEntryDuration(g2.id, "paralyzed", { kind: "rounds", rounds: 1 });
tr.setCurrent(mage.id);
tr.flushHistory();
const find = (x: Combatant) => tr.combatants.find((c) => c.id === x.id)!;
const entry = (x: Combatant, id: string) => find(x).conditions.find((e) => e.id === id);

const base = tr.conditionsSnapshot();
const draft = tr.copyForCard(() => {});
const template = draft.add({ name: "cada objetivo", initiative: null });
const info = conditionById("paralyzed", plugin.settings)!;
draft.addCondition(template.id, info.id);
draft.setEntryCaster(template.id, info.id, { id: mage.id });
draft.setEntryDuration(template.id, info.id, { kind: "concentration", rounds: 10 });
draft.setEntrySave(template.id, info.id, { ability: "Sabiduría", dc: 15, when: "end" });
const tpl = draft.combatants.find((c) => c.id === template.id)!.conditions.find((e) => e.id === info.id)!;
for (const c of [g1, g2]) draft.applyConditionLike(c.id, info, tpl);
t("masa: nada en el combate hasta aplicar", entry(g1, "paralyzed"), undefined);
tr.applyConditionsFrom(draft, base);
tr.flushHistory();
t("masa: los marcados la reciben con sus datos", [entry(g1, "paralyzed")?.duration?.kind, entry(g1, "paralyzed")?.save?.dc], ["concentration", 15]);
t("masa: a quien ya la tenía se le actualiza", entry(g2, "paralyzed")?.duration?.kind, "concentration");
t("masa: el lanzador recibe la Concentración", !!entry(mage, "concentration"), true);
t("masa: la plantilla no llega al combate", tr.combatants.length, 3);
tr.undo();
t("masa: un solo paso de deshacer", [entry(g1, "paralyzed"), entry(g2, "paralyzed")?.duration?.kind, !!entry(mage, "concentration")], [undefined, "rounds", false]);

// Acumulable: sube un nivel.
{
	const p = fakePlugin();
	const trk = new InitiativeTracker(p);
	const orc = trk.add({ name: "Orco", initiative: 10 });
	trk.addCondition(orc.id, "exhaustion", 6);
	const ex = conditionById("exhaustion", p.settings)!;
	const b = trk.conditionsSnapshot();
	const d = trk.copyForCard(() => {});
	const tp = d.add({ name: "cada objetivo", initiative: null });
	d.addCondition(tp.id, ex.id, ex.maxLevel);
	d.applyConditionLike(orc.id, ex, d.combatants.find((c) => c.id === tp.id)!.conditions[0]);
	trk.applyConditionsFrom(d, b);
	t("masa: una acumulable sube un nivel", trk.combatants[0].conditions.find((e) => e.id === "exhaustion")?.level, 2);
}
