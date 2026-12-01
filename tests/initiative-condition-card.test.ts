// Ficha de una condición (1.5.1, paso 2): sus cambios se hacen en una copia y pasan al combate al cerrarla.
import { InitiativeTracker } from "../src/initiative/tracker";
import { Combatant } from "../src/types";
import { clearNotices, fakePlugin, notices, t } from "./helpers";

function combat(): { tr: InitiativeTracker; mage: Combatant; orc: Combatant; goblin: Combatant } {
	const tr = new InitiativeTracker(fakePlugin());
	const mage = tr.add({ name: "Mago", initiative: 20, hp: 20, maxHp: 20, isPlayer: true });
	const orc = tr.add({ name: "Orco", initiative: 15, hp: 15, maxHp: 15 });
	const goblin = tr.add({ name: "Goblin", initiative: 10, hp: 7, maxHp: 7 });
	tr.flushHistory();
	return { tr, mage, orc, goblin };
}
const has = (c: Combatant | undefined, id: string) => !!c?.conditions.some((e) => e.id === id);
const find = (tr: InitiativeTracker, id: string) => tr.combatants.find((c) => c.id === id);

// La copia no toca el combate hasta aplicarla; al aplicarla, pasan también las condiciones del lanzador.
{
	const { tr, mage, orc } = combat();
	tr.setCurrent(mage.id);
	tr.addCondition(orc.id, "paralyzed");
	tr.flushHistory();
	const base = tr.conditionsSnapshot();
	const copy = tr.copyForCard(() => {});
	copy.setEntryCaster(orc.id, "paralyzed", { id: mage.id });
	copy.setEntryDuration(orc.id, "paralyzed", { kind: "concentration", rounds: 10 });
	t("copia: el combate no cambia", [find(tr, orc.id)?.conditions.find((e) => e.id === "paralyzed")?.duration, has(find(tr, mage.id), "concentration")], [undefined, false]);
	t("copia: en ella, el lanzador tiene Concentración", has(find(copy, mage.id), "concentration"), true);
	tr.applyConditionsFrom(copy, base);
	tr.flushHistory();
	t("al aplicar: la duración pasa al combate", find(tr, orc.id)?.conditions.find((e) => e.id === "paralyzed")?.duration?.kind, "concentration");
	t("al aplicar: la Concentración del lanzador también", has(find(tr, mage.id), "concentration"), true);
	tr.undo();
	t("un solo paso de deshacer", [find(tr, orc.id)?.conditions.find((e) => e.id === "paralyzed")?.duration, has(find(tr, mage.id), "concentration")], [undefined, false]);
}

// Sin aplicar (Escape): nada cambia.
{
	const { tr, mage, orc } = combat();
	tr.addCondition(orc.id, "stunned");
	tr.flushHistory();
	const copy = tr.copyForCard(() => {});
	copy.setEntryCaster(orc.id, "stunned", { id: mage.id });
	t("descartada: el combate sigue igual", find(tr, orc.id)?.conditions.find((e) => e.id === "stunned")?.caster, undefined);
}

// Solo pasan los combatientes que la ficha cambió: lo que pasó mientras en los demás se conserva.
{
	const { tr, mage, orc, goblin } = combat();
	tr.setCurrent(mage.id);
	tr.addCondition(orc.id, "stunned");
	tr.addCondition(goblin.id, "prone");
	tr.flushHistory();
	const base = tr.conditionsSnapshot();
	const copy = tr.copyForCard(() => {});
	copy.setEntryDuration(orc.id, "stunned", { kind: "rounds", rounds: 3 });
	tr.removeCondition(goblin.id, "prone"); // cambio en el combate con la ficha abierta
	tr.applyConditionsFrom(copy, base);
	t("solo los cambiados: el Orco recibe la duración", find(tr, orc.id)?.conditions.find((e) => e.id === "stunned")?.duration?.kind, "rounds");
	t("solo los cambiados: el Goblin conserva lo que pasó", has(find(tr, goblin.id), "prone"), false);
}

// Sin cambios en la copia: no se apunta nada.
{
	const { tr, orc } = combat();
	tr.addCondition(orc.id, "stunned");
	tr.flushHistory();
	const base = tr.conditionsSnapshot();
	tr.applyConditionsFrom(tr.copyForCard(() => {}), base);
	tr.flushHistory();
	tr.undo();
	t("sin cambios: deshacer quita la condición (no hubo otro paso)", has(find(tr, orc.id), "stunned"), false);
}

// Los avisos de la copia salen al aplicarla, no antes; si se descarta, no salen.
{
	const { tr, mage, orc } = combat();
	tr.addCondition(orc.id, "paralyzed");
	tr.flushHistory();
	clearNotices();
	const base = tr.conditionsSnapshot();
	const copy = tr.copyForCard(() => {});
	copy.setEntryCaster(orc.id, "paralyzed", { id: mage.id });
	copy.setEntryDuration(orc.id, "paralyzed", { kind: "concentration" });
	t("avisos: con la ficha abierta, ninguno", notices().length, 0);
	tr.applyConditionsFrom(copy, base);
	t("avisos: al aplicar, el de la Concentración del lanzador", notices().some((n) => n.includes("Mago")), true);
	clearNotices();
	const discarded = tr.copyForCard(() => {});
	discarded.setEntryDuration(orc.id, "paralyzed", null);
	discarded.setEntryCaster(orc.id, "paralyzed", null);
	t("avisos: descartada, ninguno", notices().length, 0);
}

// Revisión del paso 10: lo que cambió en el combate con la ficha abierta (p. ej. pasar turno con un atajo) en el mismo
// combatiente no se pierde: solo pasan las condiciones que cambió la ficha.
{
	const { tr, mage, orc } = combat();
	tr.setCurrent(mage.id);
	tr.addCondition(orc.id, "frightened");
	tr.addCondition(orc.id, "poisoned");
	tr.flushHistory();
	const base = tr.conditionsSnapshot();
	const copy = tr.copyForCard(() => {});
	copy.setEntrySave(orc.id, "poisoned", { ability: "Constitución", dc: 12, when: "end" });
	tr.removeCondition(orc.id, "frightened"); // termina en el combate con la ficha abierta
	tr.applyConditionsFrom(copy, base);
	t("mezcla: la salvación nueva pasa", find(tr, orc.id)?.conditions.find((e) => e.id === "poisoned")?.save?.dc, 12);
	t("mezcla: lo que terminó mientras no vuelve", has(find(tr, orc.id), "frightened"), false);
}
