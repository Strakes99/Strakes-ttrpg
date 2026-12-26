// 1.11, paso 2b (punto 5.10): «Orden» alfabético en la tabla de armas, la de conjuros y las listas de conjuros.
import { Component } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readSpell } from "../src/spells/data";
import { spellRowFor } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { renderStatblock } from "../src/statblock/render";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);
const bolt = readSpell({ spell: "dnd5e-2024", level: 0, attack: "ranged", damage: [{ parts: [{ dice: "1d10", type: "fire" }] }] }, "x");
const attack = (name: string) => ({ name, kind: "actions", attack: { kind: "melee", ability: "str", weapon_table: true, damage: [{ parts: [{ dice: "1d4", type: "slashing" }] }] } });
const spell = (name: string, prepared = false, extra: Record<string, unknown> = {}) => ({ spell: `{@spell ${name}}`, ...(prepared ? { prepared } : {}), ...extra });
const note = {
	statblock: "dnd5e-2024", name: "M", pc: true, int: 16, str: 10, classes: [{ class: "Mago", level: 5 }],
	entries: [attack("Zarpazo"), attack("**Ñu** embestida"), attack("{@weapon spear|Ola}"), attack("Árbol")],
	spellcasting: [{ name: "Mago", ability: "int", per_day: [{ uses: 1, spells: ["{@spell Volar}", "{@spell Arma Mágica}"] }], levels: [
		{ level: 0, spells: [spell("Rayo de Escarcha", true), spell("Descarga de Fuego", true)] },
		{ level: 1, spells: [spell("Zancada"), spell("Escudo", true), spell("Ácido", true), spell("Bendición"), spell("Caída de Pluma 10", true), spell("Caída de Pluma 2", true)] },
	] }],
};
const marks: unknown[] = [];
const draw = async (block: Record<string, unknown>) => {
	const host = dom.window.document.body.createDiv();
	const layout = statblockLayout(readStatblock(note, "M"), {
		template: { ...BUILTIN_TEMPLATE, blocks: [block] } as unknown as StatblockTemplate,
		catalog: { customConditions: [], conditionOverrides: {} },
		spellRow: spellRowFor({ read: () => bolt }),
	});
	await renderStatblock({ workspace: { on: () => ({}) } } as never, host, layout, "x.md", new Component() as never, 1, undefined, false, undefined, undefined, (ref, on) => void marks.push([ref, on]));
	return host;
};
const plain = (x: Element) => (x.textContent ?? "").replace(/\{@\w+ ([^|}]*\|)?([^|}]*)\}/g, "$2");
const names = (host: Element, sel = "td.is-name") => Array.from(host.querySelectorAll(sel)).map(plain);
const list = (host: Element) => Array.from(host.querySelectorAll(".strakes-stat-spell-line")).map((l) => Array.from(l.querySelectorAll("em")).map(plain));

void (async () => {
	const weapons = (o: Record<string, unknown> = {}) => draw({ type: "weaponTable", cantrips: true, ...o }).then((h) => names(h));
	t("Armas: sin la opción, como en la nota", await weapons(), ["Zarpazo", "**Ñu** embestida", "Ola", "Árbol", "Rayo de Escarcha", "Descarga de Fuego"]);
	t("Armas: alfabético, por el nombre que se ve; los trucos, detrás", await weapons({ order: "alpha" }), ["Árbol", "**Ñu** embestida", "Ola", "Zarpazo", "Descarga de Fuego", "Rayo de Escarcha"]);
	t("Armas: mezclados", await weapons({ order: "alpha", mixCantrips: true }), ["Árbol", "Descarga de Fuego", "**Ñu** embestida", "Ola", "Rayo de Escarcha", "Zarpazo"]);
	t("Armas: «Mezclar» sin «Alfabético», nada", await weapons({ mixCantrips: true }), await weapons());

	const table = await draw({ type: "spellTable", order: "alpha", preparedOnly: "folded" });
	t("Tabla de conjuros: dentro de cada nivel y, aparte, entre ellos", [names(table).length, names(table, ".strakes-stat-rest td.is-name"), names(table).slice(0, 6)], [8, ["Bendición", "Zancada"], ["Descarga de Fuego", "Rayo de Escarcha", "Ácido", "Caída de Pluma 2", "Caída de Pluma 10", "Escudo"]]);
	// La marca sigue a su conjuro: su sitio en la nota, no el de la tabla.
	(table.querySelectorAll(".strakes-stat-rest td.is-prepared [role=button]")[0] as HTMLElement).click();
	const inNote = marks[0] as [{ spell?: number }, boolean];
	const before = await draw({ type: "spellTable", preparedOnly: "folded" });
	(before.querySelectorAll(".strakes-stat-rest td.is-prepared [role=button]")[1] as HTMLElement).click();
	t("Preparar desde la tabla ordenada marca el mismo conjuro", [inNote, inNote[1]], [marks[1], true]);

	const section = (o: Record<string, unknown> = {}) => draw({ type: "section", field: "spellcasting", ...o }).then(list);
	t("Listas: sin la opción, como en la nota", (await section())[0], ["Volar", "Arma Mágica"]);
	t("Listas: alfabético en cada una, también las al día y los no preparados aparte", await section({ order: "alpha", spellLists: "folded" }), [["Arma Mágica", "Volar"], ["Descarga de Fuego", "Rayo de Escarcha"], ["Ácido", "Caída de Pluma 2", "Caída de Pluma 10", "Escudo"], ["Bendición", "Zancada"]]);

	const blocks = [{ type: "weaponTable", mixCantrips: true, order: "alpha" }, { type: "spellTable", order: "alpha" }, { type: "section", field: "spellcasting", order: "alpha" }];
	t("Plantilla: se guarda; un valor que no vale, no", normalizeTemplate({ name: "T", blocks: [...blocks, { type: "spellTable", order: "x" }] })?.blocks, [...blocks, { type: "spellTable" }]);
})();
