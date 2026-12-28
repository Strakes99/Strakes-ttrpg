// 1.12, paso 2b: quitar enemigos derrotados, el número del nombre que no se corta y bajar un nivel desde la ficha.
import { dom } from "./jsdom-dom";
import { Component, MarkdownRenderer } from "obsidian";
import { T } from "../src/i18n";
import { closeConditionCard, renderConditionChips } from "../src/initiative/conditionUi";
import { nameCell } from "../src/initiative/encounterTable";
import { cutName, nameField } from "../src/initiative/nameText";
import { InitiativeTracker } from "../src/initiative/tracker";
import { DEFAULT_SETTINGS } from "../src/types";
import { fakePlugin, setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.setCssStyles ??= function (this: HTMLElement, s: object) { Object.assign(this.style, s); };
P.addClass = function (this: HTMLElement, ...c: string[]) { this.classList.add(...c); };
Object.assign(Component.prototype, { load() {}, unload() {} });
(MarkdownRenderer as unknown as { render: unknown }).render = async () => {};
Object.assign(globalThis, { NodeFilter: dom.window.NodeFilter });
const doc = dom.window.document;
if (!("doc" in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, "doc", { get: () => doc });
if (!("win" in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, "win", { get: () => dom.window });

function combat(on: boolean) {
	const p = fakePlugin();
	p.settings = { ...structuredClone(DEFAULT_SETTINGS), ...p.settings, removeDefeated: on };
	const tr = new InitiativeTracker(p);
	const add = (name: string, initiative: number, hp: number, isPlayer = false) => tr.add({ name, initiative, hp, maxHp: 10, isPlayer }).id;
	const ids = { ana: add("Ana", 20, 5, true), g1: add("Goblin 1", 15, 5), g2: add("Goblin 2", 12, 5), pc: add("Bruno", 10, 5, true) };
	tr.setCurrent(ids.ana);
	return { p, tr, ids, names: () => tr.combatants.map((c) => c.name), turn: () => tr.current?.name ?? null };
}

// ---------- Quitar a los derrotados ----------
for (const on of [false, true]) {
	const { tr, ids, names, turn } = combat(on);
	tr.damage(ids.g1, 50);
	tr.damage(ids.pc, 50);
	tr.flushHistory();
	t(`Ajuste ${on}: al caer sigue en la lista`, names(), ["Ana", "Goblin 1", "Goblin 2", "Bruno"]);
	tr.next();
	tr.flushHistory();
	t(`Ajuste ${on}: con el siguiente turno${on ? ", fuera; el PJ a 0 PG, no" : " tampoco se va"}`, [names(), turn()], [on ? ["Ana", "Goblin 2", "Bruno"] : ["Ana", "Goblin 1", "Goblin 2", "Bruno"], "Goblin 2"]);
	tr.undo();
	t(`Ajuste ${on}: un solo paso de deshacer`, [names().length, turn()], [4, "Ana"]);
}
{
	const { tr, ids, names, turn } = combat(true);
	tr.setCurrent(ids.g2);
	tr.damage(ids.g2, 50);
	tr.next();
	t("El que cae en su turno: pasa al siguiente y se va", [names(), turn(), tr.state.round], [["Ana", "Goblin 1", "Bruno"], "Bruno", 1]);
	tr.next();
	t("La ronda sube igual", [turn(), tr.state.round], ["Ana", 2]);
}
{
	const { tr, ids, names, turn } = combat(false);
	t("Sin derrotados, nada que quitar", tr.hasDefeated, false);
	tr.damage(ids.pc, 50);
	t("Un PJ a 0 PG no cuenta", tr.hasDefeated, false);
	tr.damage(ids.g1, 50);
	tr.damage(ids.g2, 50);
	tr.setCurrent(ids.g1);
	tr.removeDefeated();
	t("Desde el menú: los dos, y el turno al siguiente que queda", [names(), turn(), tr.hasDefeated], [["Ana", "Bruno"], "Bruno", false]);
}
{
	const { tr, ids, names, turn } = combat(true);
	tr.remove(ids.ana);
	tr.remove(ids.pc);
	tr.damage(ids.g1, 50);
	tr.damage(ids.g2, 50);
	tr.next();
	t("Todos derrotados: lista vacía y sin turno", [names(), turn()], [[], null]);
	tr.next();
	t("Y otro siguiente turno no falla", names(), []);
}

// ---------- Nombres ----------
t("Solo se corta el nombre", [cutName("Goblin arquero 3", 6), cutName("Goblin arquero 3", 7), cutName("Strahd von Zarovich", 13)], ["Goblin…\u00a03", "Goblin…\u00a03", "Strahd von Za…"]);
t("Si cabe, entero y con el número pegado", [cutName("Goblin 3"), cutName("Goblin 3", 6), cutName("Strahd")], ["Goblin\u00a03", "Goblin\u00a03", "Strahd"]);
{
	const td = doc.createElement("td");
	nameCell(td, { name: "Lobo terrible 12", isPlayer: false, hidden: false } as never);
	t("Tabla: el número, aparte", [td.querySelector(".strakes-name-base")?.textContent, td.querySelector(".strakes-name-number")?.textContent], ["Lobo terrible", "\u00a012"]);
	const host = doc.createElement("div");
	const input = nameField(host, "x", "Lobo 2");
	const over = () => host.querySelector(".strakes-name-over")?.textContent;
	t("Campo: el nombre completo dentro y las partes encima", [input.value, over()], ["Lobo 2", "Lobo\u00a02"]);
	input.value = "Oso 4";
	input.dispatchEvent(new dom.window.Event("blur"));
	t("Al salir, lo de encima es lo escrito", over(), "Oso\u00a04");
}

// ---------- Bajar un nivel desde la ficha ----------
{
	const { p, tr, ids } = combat(false);
	for (let i = 0; i < 2; i++) tr.addCondition(ids.g1, "exhaustion", 6);
	tr.addCondition(ids.g1, "prone");
	const level = () => tr.combatants.find((c) => c.id === ids.g1)!.conditions.find((e) => e.id === "exhaustion")?.level ?? 0;
	const open = (cond: string) => {
		const host = doc.body.appendChild(doc.createElement("div"));
		renderConditionChips(host, tr.combatants.find((c) => c.id === ids.g1)!, { interactive: true, plugin: p, tracker: tr });
		host.querySelector<HTMLElement>(`[data-cond="${cond}"]`)!.click();
		return doc.querySelector<HTMLElement>(".strakes-cond-card-remove");
	};
	const hint = () => doc.querySelector(".strakes-cond-card-hint")?.textContent;
	open("exhaustion")!.click();
	t("Con nivel 2, la ayuda dice que baja uno", hint(), T("conditionUi.rightClickToLower"));
	t("No cambia hasta cerrar la ficha", level(), 2);
	closeConditionCard();
	t("Al cerrarla, un nivel menos", level(), 1);
	open("exhaustion")!.click();
	closeConditionCard(false);
	t("Con Esc, se descarta", level(), 1);
	open("exhaustion")!.click();
	closeConditionCard();
	t("En el nivel 1, la quita", level(), 0);
	const has = (cid: string, cond: string) => tr.combatants.find((c) => c.id === cid)!.conditions.some((e) => e.id === cond);
	const off = open("prone")!;
	t("En la fila de los otros botones, la última", [off.parentElement!.className, off.parentElement!.lastElementChild === off], ["strakes-cond-details", true]);
	off.click();
	closeConditionCard();
	t("Una que no es acumulable, también se quita", has(ids.g1, "prone"), false);
	// Con la duración a medio elegir (de concentración, con el lanzador preseleccionado), quitarla no deja nada.
	tr.addCondition(ids.g1, "paralyzed");
	open("paralyzed");
	doc.querySelector<HTMLElement>(".strakes-cond-detail-add")!.click();
	doc.querySelectorAll<HTMLElement>(".strakes-cond-editor-quick button")[2].click();
	doc.querySelector<HTMLElement>(".strakes-cond-card-remove")!.click();
	closeConditionCard();
	t("A medio elegir su duración: fuera, y nadie se queda concentrado", [has(ids.g1, "paralyzed"), has(ids.ana, "concentration")], [false, false]);
	tr.damage(ids.g2, 50);
	{
		const host = doc.body.appendChild(doc.createElement("div"));
		renderConditionChips(host, tr.combatants.find((c) => c.id === ids.g2)!, { interactive: true, plugin: p, tracker: tr });
		host.querySelector<HTMLElement>('[data-cond="dead"]')!.click();
	}
	t("Una automática no lo lleva: se quita sola", [!!doc.querySelector(".strakes-cond-card"), doc.querySelector(".strakes-cond-card-remove")], [true, null]);
	closeConditionCard();
}
