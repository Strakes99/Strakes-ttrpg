// 1.5, paso 8 (2026-11-28): deshacer y rehacer todo en el combate, y los avisos (duración e historial).
import { InitiativeTracker } from "../src/initiative/tracker";
import { CombatState } from "../src/types";
import { initNotify, noticeHistory, noticeMs, notify, NOTICE_HISTORY_LIMIT } from "../src/ui/notify";
import { fakePlugin, t } from "./helpers";

// ---------- Deshacer y rehacer todo ----------
{
	const plugin = fakePlugin();
	const tr = new InitiativeTracker(plugin);
	t("al empezar, nada que deshacer", [tr.canUndo, tr.canRedo], [false, false]);
	// Cada acción, como un clic aparte: se apunta al terminarla (flushHistory hace aquí lo que la microtarea).
	const click = <R>(fn: () => R): R => {
		const r = fn();
		tr.flushHistory();
		return r;
	};
	const ana = click(() => tr.add({ name: "Ana", initiative: 20, hp: 30, maxHp: 30, isPlayer: true }));
	const orco = click(() => tr.add({ name: "Orco", initiative: 12, hp: 15, maxHp: 15 }));
	click(() => tr.damage(orco.id, 6));
	click(() => tr.addCondition(ana.id, "prone"));
	click(() => tr.next());
	t("después de varios cambios", [tr.combatants.find((c) => c.id === orco.id)!.hp, tr.combatants[0].conditions.length, tr.state.currentId], [9, 1, ana.id]);
	tr.undo();
	t("deshacer el turno", tr.state.currentId, null);
	tr.undo();
	t("deshacer la condición", tr.combatants[0].conditions.length, 0);
	tr.undo();
	t("deshacer el daño", tr.combatants.find((c) => c.id === orco.id)!.hp, 15);
	tr.redo();
	t("rehacer el daño", tr.combatants.find((c) => c.id === orco.id)!.hp, 9);
	click(() => tr.clearMonsters());
	t("quitar enemigos", tr.combatants.map((c) => c.name), ["Ana"]);
	t("un cambio nuevo descarta lo que se podía rehacer", tr.canRedo, false);
	tr.undo();
	t("deshacer «quitar enemigos»", tr.combatants.map((c) => c.name), ["Ana", "Orco"]);
	tr.undo();
	tr.undo();
	tr.undo();
	t("deshacer hasta el principio: vacío", [tr.combatants.length, tr.canUndo], [0, false]);
	t("lo guarda en el combate", plugin.settings.combat.combatants.length, 0);
}
{
	// Lo que cambia por fuera (renombrar un statblock): también en las copias de deshacer (paso 9).
	const tr = new InitiativeTracker(fakePlugin());
	const g = tr.add({ name: "Goblin", initiative: 10, hp: 7, statblock: "S/Goblin.md" });
	tr.flushHistory();
	tr.damage(g.id, 1);
	tr.flushHistory();
	const changed = tr.rewriteHistory((s) => {
		for (const c of s.combatants) if (c.statblock === "S/Goblin.md") c.statblock = "M/Goblin.md";
	});
	t("cambiar por fuera no es un paso", [changed, tr.combatants[0].statblock], [true, "M/Goblin.md"]);
	tr.undo();
	t("deshacer después conserva la ruta nueva", tr.combatants[0].statblock, "M/Goblin.md");
}
{
	const tr = new InitiativeTracker(fakePlugin());
	// Una acción que hace varios cambios (el formulario con cantidad 3): un solo paso.
	for (const name of ["Goblin 1", "Goblin 2", "Goblin 3"]) tr.add({ name, initiative: 10 });
	tr.undo();
	t("varios cambios de una misma acción se deshacen de una vez", [tr.combatants.length, tr.canUndo], [0, false]);
}
{
	const state: CombatState = { combatants: [], currentId: null, round: 1 };
	const tr = new InitiativeTracker(fakePlugin(), { state: () => state, save: () => {}, editing: true });
	tr.add({ name: "Goblin", initiative: null });
	t("el tracker de un encuentro no tiene este historial (tiene el de la ventana Encuentros)", tr.canUndo, false);
}

// ---------- Avisos: duración e historial ----------
{
	const plugin = fakePlugin();
	const settings = plugin.settings as unknown as { noticeDuration: number };
	initNotify(plugin);
	settings.noticeDuration = 10;
	t("la duración del ajuste; la que se pide, si es más larga; 0, siempre hasta hacer clic", [noticeMs(), noticeMs(6000), noticeMs(20000), noticeMs(0)], [10000, 10000, 20000, 0]);
	settings.noticeDuration = 0;
	t("con el ajuste a 0: hasta hacer clic", [noticeMs(), noticeMs(6000)], [0, 0]);
	settings.noticeDuration = 5;
	plugin.settings.combat.currentId = "x";
	plugin.settings.combat.round = 3;
	for (let i = 1; i <= NOTICE_HISTORY_LIMIT + 3; i++) notify(`aviso ${i}`);
	const h = noticeHistory();
	t("el historial guarda los 25 últimos, el más nuevo primero, con la ronda", [h.length, h[0].text, h[h.length - 1].text, h[0].round], [25, "aviso 28", "aviso 4", 3]);
	notify("   ");
	t("los avisos vacíos no se guardan", noticeHistory()[0].text, "aviso 28");
	initNotify(null);
	t("al descargar el plugin, el historial se vacía", noticeHistory().length, 0);
}
