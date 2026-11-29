// 1.5, paso 7: encuentros guardados (uno nuevo desde el combate, agrupar, cargar, leer el JSON) y el tracker de un encuentro.
import { applyRenames, draftFromCombat, draftHasPlayers, encounterCombatants, setDraftPlayers, encounterFileName, groupAlike, loadOptionsFor, loadsByDefault, normalizeEncounter, sortCombatantsBy } from "../src/initiative/encounters";
import { InitiativeTracker } from "../src/initiative/tracker";
import { CombatState, DEFAULT_SETTINGS, Encounter, EncounterGroupIgnore, EncounterLoadOptions, EncounterSaveOptions } from "../src/types";
import { fakePlugin, t } from "./helpers";

const none: EncounterSaveOptions = { hp: false, maxHp: false, tempHp: false, initiative: false, conditions: false, used: false, portrait: false, turn: false, players: false };
const useAll = { hp: true, maxHp: true, tempHp: true, initiative: true, conditions: true, used: true, portrait: true };
const marksAll = { ...useAll, turn: true };
/** Qué se ignora al agrupar, por defecto (la iniciativa y lo de las columnas sin marcar). */
const ignoreDef: EncounterGroupIgnore = DEFAULT_SETTINGS.encounterGroupIgnore;
const add: EncounterLoadOptions = { replace: false, skipExisting: true, restoreTurn: true, use: useAll };
const stats = { statsOf: (p: string | undefined) => (p === "S/Goblin.md" ? { hp: 7, initiative: 2 } : null) };

function combat() {
	const tr = new InitiativeTracker(fakePlugin());
	const ana = tr.add({ name: "Ana", initiative: 20, hp: 30, maxHp: 30, isPlayer: true });
	const g1 = tr.add({ name: "Goblin 1", initiative: 15, hp: 7, maxHp: 7, statblock: "S/Goblin.md" });
	const g2 = tr.add({ name: "Goblin 2", initiative: 14, hp: 3, maxHp: 7, statblock: "S/Goblin.md" });
	const g3 = tr.add({ name: "Goblin 3", initiative: 12, hp: 7, maxHp: 7, statblock: "S/Goblin.md" });
	const mage = tr.add({ name: "Mago", initiative: 10, hp: 9, maxHp: 9 });
	return { tr, state: tr.state, ana, g1, g2, g3, mage };
}
/** Un encuentro nuevo desde el combate, con todo marcado y los PJ incluidos (salvo `opts`). */
const draft = (s: Parameters<typeof draftFromCombat>[0], opts: Partial<EncounterSaveOptions> = {}): Encounter => draftFromCombat(s, { ...marksAll, players: true, ...opts }).encounter;
/** Uno nuevo como la primera vez: nada marcado y sin los PJ (salvo `opts`). */
const draftNone = (s: Parameters<typeof draftFromCombat>[0], opts: Partial<EncounterSaveOptions> = {}): Encounter => draftFromCombat(s, { ...none, ...opts }).encounter;

// ---------- Guardar: un encuentro nuevo con el combate (2026-11-28) ----------
{
	const { state } = combat();
	const enc = draftNone(state);
	t("nuevo: sin nombre, sin los PJ, con todos sus datos y las marcas de la última vez", [enc.name, enc.combatants.map((c) => [c.name, c.hp, c.initiative]), enc.marks], [
		"",
		[
			["Goblin 1", 7, 15],
			["Goblin 2", 3, 14],
			["Goblin 3", 7, 12],
			["Mago", 9, 10],
		],
		{ hp: false, maxHp: false, tempHp: false, initiative: false, conditions: false, used: false, portrait: false, turn: false },
	]);
	t("nuevo: con los PJ si la última vez se guardaron", draft(state).combatants.map((c) => c.name), ["Ana", "Goblin 1", "Goblin 2", "Goblin 3", "Mago"]);
	t("nuevo: una copia, no el combate", enc.combatants[0] !== state.combatants[1], true);
	t("nuevo: sin turno, ronda 1", [enc.round, enc.currentId], [1, null]);
}
{
	const { tr, state, g2, ana } = combat();
	tr.setCurrent(g2.id);
	tr.setRound(3);
	t("nuevo: con la ronda y el turno del combate", [draft(state).round, draft(state).currentId], [3, g2.id]);
	tr.addCondition(g2.id, "frightened");
	tr.setEntryCaster(g2.id, "frightened", { id: ana.id });
	tr.setCurrent(ana.id);
	const r = draftFromCombat(state, none);
	t("nuevo sin los PJ: pierden el turno y su lanzador (con aviso)", [r.encounter.currentId, r.encounter.round, r.lostCasters, r.encounter.combatants.find((c) => c.name === "Goblin 2")!.conditions[0].caster], [null, 1, 1, undefined]);

	// Casilla «Incluir los PJ y aliados del combate» (2026-11-29).
	const enc = r.encounter;
	const snap = structuredClone(state);
	const goblin2 = () => enc.combatants.find((c) => c.name === "Goblin 2")!;
	t("incluir los PJ: sin ellos, la casilla sale sin marcar", draftHasPlayers(enc, snap), false);
	enc.combatants.reverse();
	goblin2().hp = 1;
	t("incluir los PJ: entran en su sitio del combate, con el turno y su lanzador, sin tocar lo demás", [setDraftPlayers(enc, snap, true), enc.combatants.map((c) => c.name), enc.currentId, enc.round, goblin2().conditions[0].caster, goblin2().hp, draftHasPlayers(enc, snap)], [
		0,
		["Ana", "Mago", "Goblin 3", "Goblin 2", "Goblin 1"],
		ana.id,
		3,
		{ id: ana.id },
		1,
		true,
	]);
	t("incluir los PJ: una copia, no los del combate", enc.combatants[0] !== snap.combatants[0], true);
	t("incluir los PJ otra vez: nada", [setDraftPlayers(enc, snap, true), enc.combatants.length], [0, 5]);
	enc.combatants.push({ ...structuredClone(enc.combatants[1]), id: "otro", name: "Aliado a mano", isPlayer: true });
	t("quitar los PJ: solo los del combate; pierden el turno y su lanzador", [setDraftPlayers(enc, snap, false), enc.combatants.map((c) => c.name), enc.currentId, enc.round, goblin2().conditions[0].caster, draftHasPlayers(enc, snap)], [
		1,
		["Mago", "Goblin 3", "Goblin 2", "Goblin 1", "Aliado a mano"],
		null,
		1,
		undefined,
		false,
	]);
}

// ---------- Agrupar los iguales (botón, 2026-11-28) ----------
{
	const { state } = combat();
	const enc = draftNone(state);
	t("agrupar sin nada marcado: los Goblin 1…3 en uno con cantidad 3", [groupAlike(enc, ignoreDef), enc.combatants.map((c) => [c.name, c.count ?? 1])], [
		2,
		[
			["Goblin", 3],
			["Mago", 1],
		],
	]);
	t("agrupar otra vez: nada", groupAlike(enc, ignoreDef), 0);
	const many = draftNone(state);
	many.combatants = many.combatants.filter((c) => c.name.startsWith("Goblin")).slice(0, 2);
	many.combatants[0].count = 20;
	many.combatants[1].count = 20;
	groupAlike(many, ignoreDef);
	t("agrupar sin pasar de 30: los que no caben, en otro grupo (paso 9)", many.combatants.map((c) => c.count), [20, 20]);
}
{
	const state: CombatState = { combatants: [], currentId: null, round: 1 };
	const tr = new InitiativeTracker(fakePlugin(), { state: () => state, save: () => {}, editing: true });
	const g = tr.add({ name: "Goblin", initiative: null, initiativeMod: 3, hp: 3, statblock: "S/Goblin.md" });
	t("encuentro: con PG y sin máximos, los máximos siguen vacíos (los medios al cargar; paso 9)", [g.hp, g.maxHp], [3, null]);
	const copy = tr.duplicate(g.id)!;
	t("encuentro: duplicar copia el modificador de iniciativa (paso 9)", [copy.initiative, copy.initiativeMod], [null, 3]);
}
{
	const { state } = combat();
	const enc = draftNone(state, { hp: true });
	groupAlike(enc, ignoreDef);
	t("agrupar con los PG marcados: los de PG distintos no se agrupan", enc.combatants.map((c) => [c.name, c.count ?? 1, c.hp]), [
		["Goblin", 2, 7],
		["Goblin 2", 1, 3],
		["Mago", 1, 9],
	]);
}
{
	const { tr, state, g1 } = combat();
	tr.update(g1.id, { initiativeMod: 2 });
	const enc = draft(state, { hp: false });
	groupAlike(enc, ignoreDef);
	const g = enc.combatants.find((c) => c.name === "Goblin")!;
	t("agrupar: la iniciativa no cuenta (aunque esté marcada) y el grupo se queda sin ella", [g.count, g.initiative, "initiativeMod" in g, enc.combatants.find((c) => c.name === "Ana")!.initiative], [3, null, false, 20]);
}
{
	const { tr, state, g1, g3, mage } = combat();
	tr.setCurrent(g1.id);
	tr.addCondition(g3.id, "paralyzed");
	tr.setEntryCaster(g3.id, "paralyzed", { id: mage.id });
	const enc = draft(state, { conditions: false, hp: false });
	groupAlike(enc, ignoreDef);
	t("agrupar: el del turno queda aparte; con las condiciones sin marcar, no distinguen", enc.combatants.map((c) => [c.name, c.count ?? 1]), [
		["Ana", 1],
		["Goblin 1", 1],
		["Goblin", 2],
		["Mago", 1],
	]);
	const marked = draft(state, { hp: false });
	groupAlike(marked, ignoreDef);
	t("agrupar con las condiciones marcadas: el paralizado queda aparte", marked.combatants.map((c) => [c.name, c.count ?? 1]), [
		["Ana", 1],
		["Goblin 1", 1],
		["Goblin 2", 1],
		["Goblin 3", 1],
		["Mago", 1],
	]);
}
{
	const { tr, state, g2, mage } = combat();
	tr.setCurrent(g2.id);
	tr.addCondition(g2.id, "paralyzed");
	tr.setEntryCaster(g2.id, "paralyzed", { id: mage.id });
	tr.setEntryDuration(g2.id, "paralyzed", { kind: "concentration" });
	const enc = draft(state);
	t("nuevo: el lanzador sigue enlazado", enc.combatants.find((c) => c.name === "Goblin 2")!.conditions[0].caster, { id: mage.id });
	groupAlike(enc, ignoreDef);
	t("agrupar: el del turno y el lanzador no se agrupan", enc.combatants.map((c) => [c.name, c.count ?? 1]), [
		["Ana", 1],
		["Goblin", 2],
		["Goblin 2", 1],
		["Mago", 1],
	]);
	const loaded = encounterCombatants(enc, [], { ...add, replace: true }, stats);
	t("cargar un grupo junto a uno suelto con su número: sin nombres repetidos", loaded.combatants.map((c) => c.name), ["Ana", "Goblin 3", "Goblin 4", "Goblin 2", "Mago"]);
	const noMage = encounterCombatants(enc, [], { ...add, replace: true }, stats, new Set(enc.combatants.filter((c) => c.name !== "Mago").map((c) => c.id)));
	const g = noMage.combatants.find((c) => c.name === "Goblin 2")!;
	t("cargar sin el lanzador: la condición pierde el lanzador y su duración de concentración", [g.conditions.map((e) => e.id), g.conditions[0].caster, g.conditions[0].duration, noMage.lostCasters], [["paralyzed"], undefined, undefined, 1]);
}

// ---------- Reglas de agrupar en los ajustes («Ignorar al agrupar los iguales», 2026-11-28) ----------
{
	const ignoreAll: EncounterGroupIgnore = { statblock: true, isPlayer: true, hidden: true, hp: true, maxHp: true, tempHp: true, initiative: true, conditions: true, used: true, portrait: true, unmarked: true };
	const { tr, state, g2 } = combat();
	tr.update(g2.id, { isPlayer: true, hidden: true, statblock: undefined });
	tr.addCondition(g2.id, "prone");
	const enc = draft(state);
	groupAlike(enc, ignoreAll);
	const g = enc.combatants.find((c) => c.name === "Goblin")!;
	t("ignorando todo: solo cuenta la base del nombre; el grupo se queda con lo del primero, sin iniciativa", [enc.combatants.map((c) => [c.name, c.count ?? 1]), g.hp, g.initiative, g.statblock], [
		[
			["Ana", 1],
			["Goblin", 3],
			["Mago", 1],
		],
		7,
		null,
		"S/Goblin.md",
	]);
	const byInit = draft(combat().state, { hp: false });
	groupAlike(byInit, { ...ignoreDef, initiative: false });
	t("sin ignorar la iniciativa (marcada): las distintas no se agrupan", byInit.combatants.map((c) => c.name), ["Ana", "Goblin 1", "Goblin 2", "Goblin 3", "Mago"]);
	const unmarked = draftNone(combat().state, { hp: false });
	groupAlike(unmarked, { ...ignoreDef, unmarked: false });
	t("sin ignorar las columnas sin marcar: los PG distintos (sin marcar) no se agrupan", unmarked.combatants.map((c) => [c.name, c.count ?? 1]), [
		["Goblin", 2],
		["Goblin 2", 1],
		["Mago", 1],
	]);
	const hp = draft(combat().state);
	groupAlike(hp, { ...ignoreDef, hp: true });
	t("ignorando los PG (marcados): se agrupan con los del primero", hp.combatants.map((c) => [c.name, c.count ?? 1, c.hp]), [
		["Ana", 1, 30],
		["Goblin", 3, 7],
		["Mago", 1, 9],
	]);
	const keepInit = draft(combat().state, { hp: false });
	for (const c of keepInit.combatants) if (c.name.startsWith("Goblin")) c.initiative = 11;
	groupAlike(keepInit, { ...ignoreDef, initiative: false });
	t("sin ignorar la iniciativa e igual en todos: el grupo la conserva", keepInit.combatants.find((c) => c.name === "Goblin")!.initiative, 11);
}

// ---------- Las marcas al cargar (2026-11-28: lo desmarcado se conserva, pero no se usa por defecto) ----------
{
	const { state } = combat();
	const enc = draftNone(state, { initiative: true });
	const opts = loadOptionsFor(enc, { replace: true, skipExisting: false });
	t("cargar: las columnas y el turno según las marcas; añadir o reemplazar, lo último", [opts.use.hp, opts.use.initiative, opts.restoreTurn, opts.replace], [false, true, false, true]);
	const r = encounterCombatants(enc, [], opts, stats);
	t("cargar: PG sin marcar, los medios", [r.combatants.map((c) => c.name), r.combatants.map((c) => c.hp)], [
		["Goblin 1", "Goblin 2", "Goblin 3", "Mago"],
		[7, 7, 7, null],
	]);
}

// ---------- Numeración al reemplazar (arreglo del 2026-11-28) ----------
{
	const solo = { id: "m5", name: "Mage 5", initiative: null, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [] };
	const group = { ...solo, id: "mg", name: "Mage", count: 2 };
	const enc: Encounter = { name: "E", round: 1, currentId: null, marks: marksAll, combatants: [solo, group] };
	const existing = [{ ...solo, id: "x", initiative: 3 }];
	const r = encounterCombatants(enc, existing, { ...add, replace: true }, stats, new Set(["mg"]));
	t("reemplazar: un Mage 5 que no se carga (ni el del combate) no empuja la numeración", r.combatants.map((c) => c.name), ["Mage 1", "Mage 2"]);
	const all = encounterCombatants(enc, existing, { ...add, replace: true }, stats);
	t("reemplazar con el Mage 5 suelto: sigue después de él", all.combatants.map((c) => c.name), ["Mage 5", "Mage 6", "Mage 7"]);
}

// ---------- Ordenar por columna (clic en el encabezado, 2026-11-28) ----------
{
	const base = { initiative: null, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [] };
	const list = () => [
		{ ...base, id: "a", name: "Orco 10", hp: 15, statblock: "S/Orco.md" },
		{ ...base, id: "b", name: "Orco 2", portrait: { path: "o.png", x: 0, y: 0, scale: 1 } },
		{ ...base, id: "c", name: "ana", hp: 30, isPlayer: true, initiative: 12 },
	];
	const ids = (key: Parameters<typeof sortCombatantsBy>[1], reverse = false) => {
		const l = list();
		sortCombatantsBy(l, key, reverse);
		return l.map((c) => c.id).join("");
	};
	t("ordenar: nombre de la A a la Z (números en orden); otra vez, al revés", [ids("name"), ids("name", true)], ["cba", "abc"]);
	t("ordenar: PG de mayor a menor, los vacíos al final (también al revés)", [ids("hp"), ids("hp", true)], ["cab", "acb"]);
	t("ordenar: con statblock, retrato o PJ primero", [ids("statblock"), ids("portrait"), ids("isPlayer"), ids("initiative")], ["abc", "bac", "cab", "cab"]);
}

// ---------- Cargar ----------
{
	const enc: Encounter = { ...draft(combat().state), combatants: [{ id: "a", name: "Goblin", initiative: null, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], statblock: "S/Goblin.md", count: 3 }] };
	const r = encounterCombatants(enc, [], add, stats);
	t("cargar: la cantidad da Goblin 1…3, con los PG medios del statblock y la iniciativa tirada", [r.combatants.map((c) => [c.name, c.hp, c.maxHp, typeof c.initiative, c.count]), r.rolls.length], [
		[
			["Goblin 1", 7, 7, "number", undefined],
			["Goblin 2", 7, 7, "number", undefined],
			["Goblin 3", 7, 7, "number", undefined],
		],
		3,
	]);
	t("cargar: la iniciativa tirada es 1d20 + el modificador", r.combatants.every((c) => c.initiative! >= 3 && c.initiative! <= 22), true);
	const { tr } = combat(); // ya hay Goblin 1…3
	const more = encounterCombatants(enc, tr.combatants, add, stats);
	t("añadir: la numeración sigue a los que ya están", more.combatants.map((c) => c.name), ["Goblin 4", "Goblin 5", "Goblin 6"]);
	const fresh = encounterCombatants(enc, tr.combatants, { ...add, replace: true }, stats);
	t("reemplazar: la numeración empieza de nuevo", fresh.combatants.map((c) => c.name), ["Goblin 1", "Goblin 2", "Goblin 3"]);
}
{
	const { tr, state, ana, g1 } = combat();
	tr.setCurrent(g1.id);
	tr.addCondition(g1.id, "frightened");
	tr.setEntryCaster(g1.id, "frightened", { id: ana.id });
	tr.setEntryDuration(g1.id, "frightened", { kind: "turn-end", of: "caster" });
	const encounter = draft(state);
	// Al añadirlo a un combate donde ya está Ana: se omite, y el Goblin queda asustado por la Ana que ya está.
	const other = new InitiativeTracker(fakePlugin());
	const ana2 = other.add({ name: "ana", initiative: 5, isPlayer: true });
	const inc = new Set(encounter.combatants.filter((c) => loadsByDefault(c, other.combatants, false)).map((c) => c.id));
	t("cargar: al añadir, los que ya están (mismo nombre) salen sin marcar", inc.size, 4);
	const r = encounterCombatants(encounter, other.combatants, add, stats, inc);
	const goblin = r.combatants.find((c) => c.name === "Goblin 1")!;
	t("añadir y omitir los que ya están: Ana se omite y el lanzador pasa a la que ya está", [r.skipped, goblin.conditions[0].caster, r.lostCasters], [["Ana"], { id: ana2.id }, 0]);
	t("añadir: la iniciativa guardada se usa, sin tirar", [goblin.initiative, r.rolls.length], [15, 0]);
	t("añadir: el turno no se restaura", r.currentId, null);
	const re = encounterCombatants(encounter, [], { ...add, replace: true }, stats);
	const g = re.combatants.find((c) => c.name === "Goblin 1")!;
	t("reemplazar y restaurar: el turno pasa al id nuevo; el lanzador, a la Ana nueva", [re.currentId === g.id, g.conditions[0].caster, re.combatants.find((c) => c.name === "Ana")!.id === (g.conditions[0].caster as { id: string }).id], [true, g.conditions[0].caster, true]);
	t("ids nuevos al cargar", re.combatants.some((c) => c.id === g1.id), false);
	const rr = encounterCombatants(encounter, [], { ...add, replace: true, use: { ...useAll, initiative: false } }, stats);
	t("sin la columna de iniciativa: se tiran todas, también las guardadas", rr.rolls.length, 5);
	const noHp = encounterCombatants(encounter, [], { ...add, replace: true, use: { ...useAll, hp: false, maxHp: false, conditions: false } }, stats);
	const g2 = noHp.combatants.find((c) => c.name === "Goblin 2")!;
	t("sin las columnas de PG ni condiciones: PG medios del statblock y sin condiciones", [g2.hp, g2.maxHp, noHp.combatants.every((c) => !c.conditions.length)], [7, 7, true]);
	const one = encounterCombatants(encounter, [], { ...add, replace: true }, stats, new Set([encounter.combatants[1].id]));
	t("solo los marcados", one.combatants.map((c) => c.name), ["Goblin 1"]);
	const noTurn = encounterCombatants(encounter, [], { ...add, replace: true, restoreTurn: false }, stats);
	t("reemplazar sin restaurar: sin turno y ronda 1", [noTurn.currentId, noTurn.round], [null, 1]);
}

// ---------- JSON ----------
{
	const enc = normalizeEncounter(
		{ name: " Cripta ", round: 4, currentId: "zz", combatants: [{ name: "" }, { id: "x", name: "Esqueleto", initiative: "12", hp: 13, count: 2, used: { "a.0": 1, "b.0": 0 }, roundUses: ["a.0", "b.0"], conditions: [{ id: "prone" }, { nope: 1 }] }, 5] },
		"archivo",
	);
	t("leer el JSON: sin nombre se descarta; tipos saneados; turno inexistente, sin ronda", enc, {
		name: "Cripta",
		round: 1,
		currentId: null,
		marks: marksAll,
		combatants: [{ id: "x", name: "Esqueleto", initiative: null, hp: 13, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [{ id: "prone" }], count: 2, used: { "a.0": 1 }, roundUses: ["a.0"] }],
	});
	const marked = normalizeEncounter({ marks: { hp: false, turn: false, used: "no" }, combatants: [{ name: "A" }] }, "E")!;
	t("leer el JSON: las marcas (lo que no sea false, marcado)", marked.marks, { ...marksAll, hp: false, turn: false });
	t("nombre de archivo: sin caracteres prohibidos", encounterFileName('Emboscada: "goblins"/2?'), "Emboscada- -goblins--2-");
	const ren = normalizeEncounter({ name: "E", combatants: [{ name: "G", statblock: "S/Goblin.md", portrait: { path: "img/g.png", x: 0, y: 0, scale: 1 } }] }, "E")!;
	t("renombrar archivos: statblock y retrato los siguen", [applyRenames(ren, [["S/Goblin.md", "M/Goblin.md"], ["img/g.png", "img/h.png"]]), ren.combatants[0].statblock, ren.combatants[0].portrait?.path], [true, "M/Goblin.md", "img/h.png"]);
}

// ---------- El tracker de un encuentro ----------
{
	const plugin = fakePlugin();
	const state: CombatState = { combatants: [], currentId: null, round: 1 };
	let saves = 0;
	const tr = new InitiativeTracker(plugin, { state: () => state, save: () => saves++, editing: true });
	tr.add({ name: "Goblin", initiative: null, count: 4 });
	tr.add({ name: "Orco", initiative: 12 });
	t("encuentro: guarda en su estado, no en el combate", [state.combatants.length, plugin.settings.combat.combatants.length, saves > 0], [2, 0, true]);
	t("encuentro: sin iniciativa, al final", state.combatants.map((c) => c.name), ["Orco", "Goblin"]);
	tr.setCurrent(state.combatants[1].id);
	tr.setRound(3);
	tr.setCurrent(null);
	t("encuentro: ronda y turno opcionales", [state.round, state.currentId], [3, null]);
	const g = state.combatants[1];
	tr.update(g.id, { hp: 5, maxHp: 7 });
	tr.damage(g.id, 2);
	t("encuentro: los PG se editan igual", g.hp, 3);
}
{
	const tr = new InitiativeTracker(fakePlugin());
	const pj = tr.add({ name: "Ana", initiative: 20, isPlayer: true });
	tr.setCurrent(pj.id);
	tr.flushHistory();
	tr.insert([{ id: "n1", name: "Goblin 1", initiative: 25, hp: 7, maxHp: 7, tempHp: null, isPlayer: false, hidden: false, conditions: [] }], { replace: false });
	t("cargar añadiendo: se suman, ordenados, y se pueden deshacer", [tr.combatants.map((c) => c.name), tr.state.currentId === pj.id, tr.canUndo], [["Goblin 1", "Ana"], true, true]);
	tr.undo();
	t("deshacer la carga", tr.combatants.map((c) => c.name), ["Ana"]);
	tr.insert([{ id: "n2", name: "Orco", initiative: 9, hp: 15, maxHp: 15, tempHp: null, isPlayer: false, hidden: false, conditions: [] }], { replace: true, round: 4, currentId: "n2" });
	t("cargar reemplazando: solo los del encuentro, con su ronda y turno", [tr.combatants.map((c) => c.name), tr.state.round, tr.state.currentId], [["Orco"], 4, "n2"]);
}

// ---------- La iniciativa como modificador (maqueta, 2026-11-28) ----------
{
	const goblin = { id: "g", name: "Goblin", initiative: null, initiativeMod: 3, hp: 4, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [] };
	const enc: Encounter = { name: "E", round: 1, currentId: null, marks: marksAll, combatants: [goblin] };
	const r = encounterCombatants(enc, [], { ...add, replace: true }, { statsOf: () => ({ hp: 7, initiative: -5 }) });
	const x = r.combatants[0];
	t("cargar: el modificador guardado manda sobre el del statblock; PG actuales sin máximos: máximo del statblock", [x.initiative! >= 4 && x.initiative! <= 23, r.rolls[0].includes("+ 3"), x.hp, x.maxHp, "initiativeMod" in x], [true, true, 4, 7, false]);
	t("leer el JSON: el modificador solo sin iniciativa fija", [normalizeEncounter({ combatants: [{ name: "A", initiativeMod: 2 }, { name: "B", initiative: 5, initiativeMod: 2 }] }, "E")!.combatants.map((c) => c.initiativeMod)], [[2, undefined]]);
}

// ---------- «Omitir los que ya estén» (2026-11-28) ----------
{
	const m = { id: "m", name: "Mago", initiative: null, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [], count: 3 };
	const existing = [{ id: "x", name: "MAGO", initiative: 1, hp: null, maxHp: null, tempHp: null, isPlayer: false, hidden: false, conditions: [] }];
	const solo = { ...m, count: undefined };
	t("omitir los que ya estén: solo al añadir y con la opción", [loadsByDefault(solo, existing, false, true), loadsByDefault(solo, existing, false, false), loadsByDefault(solo, existing, true, true), loadsByDefault(m, existing, false, true)], [false, true, true, true]);
}
