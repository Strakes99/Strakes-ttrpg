// 1.5, §11: casillas del statblock de cada combatiente y vaciado de las de por ronda (como las condiciones de N rondas).
import { InitiativeTracker } from "../src/initiative/tracker";
import { readStatblock } from "../src/statblock/data";
import { isPerRound } from "../src/statblock/uses";
import { fakePlugin, t } from "./helpers";

{
	const tr = new InitiativeTracker(fakePlugin());
	const A = tr.add({ name: "Ana", initiative: 20, isPlayer: true });
	const G = tr.add({ name: "Goblin", initiative: 15, statblock: "S/ST-Goblin.md" });
	const B = tr.add({ name: "Bruno", initiative: 10, isPlayer: true });
	const g = () => tr.combatants.find((x) => x.id === G.id)!;

	tr.setUsed(G.id, "traits.0", 2, false);
	t("casillas: se guardan en el combatiente", g().used, { "traits.0": 2 });
	tr.setUsed(G.id, "traits.0", 0, false);
	t("casillas: a 0 se quitan (y el objeto, si se queda vacío)", g().used, undefined);

	tr.setCurrent(A.id); // turno de Ana: el Goblin gasta su reacción por ronda
	tr.setUsed(G.id, "reactions.0", 1, true);
	t("por ronda: se apunta la casilla", g().roundUses, ["reactions.0"]);
	tr.setUsed(G.id, "reactions.0", 2, true);
	tr.setUsed(G.id, "traits.0", 1, false);
	t("por ronda: gastar más no la repite", g().roundUses, ["reactions.0"]);
	tr.next(); // Goblin: empieza su turno
	t("por ronda: se vacía al empezar el turno de su dueño; las demás se quedan", [g().used, g().roundUses], [{ "traits.0": 1 }, undefined]);
	tr.setUsed(G.id, "actions.1", 1, true); // la gasta en su propio turno
	tr.next(); // Bruno
	tr.next(); // Ana: nueva ronda
	t("por ronda: no se vacía con el turno de otros ni al cambiar de ronda", g().used?.["actions.1"], 1);
	tr.next(); // Goblin
	t("por ronda: … sino al volver a empezar su turno", g().used?.["actions.1"], undefined);
	tr.setUsed(G.id, "actions.1", 1, true);
	tr.setUsed(G.id, "actions.1", 0, true);
	t("por ronda: desmarcada a mano, se quita de la lista", g().roundUses, undefined);
	void B;
}

{
	const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", actions: [{ name: "A", text: "x", uses: 1, uses_per: "round" }, { name: "B", text: "x", uses: 1 }], spellcasting: [{ uses: 2, uses_per: "round" }] }, "X");
	t("¿por ronda?: entradas y bloques de conjuros con uses_per round", [isPerRound(sb, { kind: "entry", section: "actions", index: 0 }), isPerRound(sb, { kind: "entry", section: "actions", index: 1 }), isPerRound(sb, { kind: "block", block: 0 }), isPerRound(sb, { kind: "legendary" })], [true, false, true, false]);
}

// Cambiar el statblock en pleno combate (1.5, paso 4): condiciones se conservan, casillas vacías, PG según el ajuste.
{
	const tr = new InitiativeTracker(fakePlugin());
	const V = tr.add({ name: "Strahd", initiative: 18, hp: 30, maxHp: 144, statblock: "S/ST-Vampire.md" });
	const v = () => tr.combatants.find((x) => x.id === V.id)!;
	tr.addCondition(V.id, "grappled");
	tr.setUsed(V.id, "traits.0", 2, false);
	tr.setUsed(V.id, "reactions.0", 1, true);
	tr.changeStatblock(V.id, "S/ST-Vampire Mist.md", 90);
	t("cambiar statblock: nueva ruta, PG a los medios, condiciones conservadas, casillas vacías", [v().statblock, v().hp, v().maxHp, v().conditions.map((e) => e.id), v().used, v().roundUses], [
		"S/ST-Vampire Mist.md",
		90,
		90,
		["grappled"],
		undefined,
		undefined,
	]);
	tr.changeStatblock(V.id, "S/ST-Vampire.md");
	t("cambiar statblock: sin PG (ajuste desactivado), se quedan", [v().statblock, v().hp, v().maxHp], ["S/ST-Vampire.md", 90, 90]);
}
