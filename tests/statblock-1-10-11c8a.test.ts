// 1.10, paso 11c.8a («Resultado del 11d», 2.1 y fallos): velocidad del panel del turno, de las fichas flotantes, de la hoja y
// del formulario (L1–L6), la columna «Origen» solo con origen (W1), la línea de «Características con habilidades» (W5) y
// «Convertir en entradas» con «Opciones elegidas» (U10).
import { readFileSync } from "node:fs";
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { sectionToEntries } from "../src/statblock/templateEdit";
import { fillAttackFrom, WEAPONS } from "../src/statblock/weapons";
import { Block, BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const draw = async (note: Record<string, unknown>, blocks: unknown[]) => {
	const el = dom.window.document.createElement("div");
	const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", ...note }, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: blocks as StatblockTemplate["blocks"] }, catalog });
	await renderStatblock({} as never, el, layout, "x.md", {} as never, 1);
	return el;
};

// ---------- L1–L5: lo que se mira antes de leer y maquetar (en el código: son vistas) ----------
{
	const turn = readFileSync("src/initiative/turnStatblock.ts", "utf8");
	t("L1: el panel del turno compara antes de leer la nota", turn.indexOf("if (cheap === this.cheapKey && !this.stale) return;") < turn.indexOf("readCombatantStatblock(this.plugin, c, src)"), true);
	t("L1: los ajustes, la nota y el tamaño de letra lo vuelven a leer", [turn.includes('plugin.events.on("settings", () => (this.stale = true))'), turn.includes('workspace.on("css-change", () => this.refresh())')], [true, true]);
	const popover = readFileSync("src/links/linkPopover.ts", "utf8");
	t("L2: la ficha de un combatiente solo se redibuja con el combate si cambian sus casillas", popover.includes("if (combatKey(current) !== drawnFor) void draw();"), true);
	t("L3: al cambiar el tamaño de la ventana, una vez al terminar", [popover.includes("const resized = debounce(draw, 150, true);"), turn.includes("debounce(")], [true, true]);
	const columns = readFileSync("src/links/popoverColumns.ts", "utf8");
	t("L3: las columnas de cada nota se guardan por sus propiedades hasta que cambien los ajustes", [columns.includes("const looks = new WeakMap"), readFileSync("src/main.ts", "utf8").includes('this.events.on("settings", forgetNoteLooks)')], [true, true]);
	const processor = readFileSync("src/statblock/processor.ts", "utf8");
	t("L4: el segundo fotograma solo redibuja si entró en la vista previa flotante", processor.includes("if (this.isReadOnly() !== this.drawnReadOnly) void this.render();"), true);
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("L5: el formulario lee el borrador una vez por dibujo", [form.includes("return readDraft().entries.find("), form.includes("queueMicrotask(() => (readMemo = null));")], [true, true]);
	t("L5: las notas de «[[», una vez mientras se escribe", readFileSync("src/statblock/formKit.ts", "utf8").includes("return (noteOptions ??= app.vault.getMarkdownFiles()"), true);
}

// ---------- L6: los mismos resultados con menos cálculos ----------
{
	const spear: Record<string, unknown> = {};
	fillAttackFrom(spear, WEAPONS.spear, { str: 16, dex: 14 }, true);
	spear.mastery = ["sap"];
	const layout = statblockLayout(
		readStatblock({ statblock: "dnd5e-2024", name: "X", str: 16, dex: 14, con: 12, pb: 2, concentration_shown: true, spellcasting: [{ ability: "int" }], entries: [{ name: "{@weapon Lanza}", kind: "actions", attack: spear }] }, "X"),
		{ template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "abilitySkills", initiative: true, concentration: true }, { type: "weaponTable" }] as StatblockTemplate["blocks"] }, catalog },
	);
	t("L6: la concentración, en Constitución, y la iniciativa, en Destreza", [layout.abilitySkills?.[2].extra?.key, layout.abilitySkills?.[1].extra?.key], ["concentration", "initiative"]);
	t("L6: la fila del ataque, con el bonificador y la maestría con su enlace", [layout.weaponTable?.[0]?.bonus, layout.weaponTable?.[0]?.mastery?.link], ["+5", "{@mastery sap|Debilitar}"]);
}

void (async () => {
	// ---------- W1: «Origen» solo si algún conjuro tiene origen ----------
	const spells = (origin?: Record<string, unknown>) => ({ spellcasting: [{ ...(origin ? { origin } : {}), levels: [{ level: 1, slots: 2, spells: ["Bendición"] }] }] });
	const creature = await draw(spells(), [{ type: "spellTable", origin: true }]);
	t("W1: en una criatura (sin origen), sin la columna", creature.querySelector(".is-origin"), null);
	const pc = await draw({ pc: true, classes: [{ class: "Clérigo", level: 1 }], ...spells({ type: "class", class: "Clérigo" }) }, [{ type: "spellTable", origin: true }]);
	t("W1: con origen, la columna", [...pc.querySelectorAll("td.is-origin")].map((x) => x.textContent), ["Clérigo"]);

	// ---------- W5: la línea, solo con una salvación o la concentración encima ----------
	const lines = async (block: Record<string, unknown>) => [...(await draw({ dex: 14 }, [{ type: "abilitySkills", ...block }])).querySelectorAll(".strakes-stat-ability-skill-list")].map((x) => x.classList.contains("has-line"));
	t("W5: sin salvaciones y con la iniciativa, sin línea en Destreza", (await lines({ saves: false, initiative: true, skills: "all" })).includes(true), false);
	t("W5: con salvaciones, con línea", (await lines({ initiative: true, skills: "all" })).every(Boolean), true);
})();

// ---------- U10: «Convertir en entradas» conserva «Opciones elegidas» ----------
{
	const root: Block[] = [{ type: "section", field: "traits", cards: true, optionsData: "chosen" } as Block];
	sectionToEntries(root, [0], ["Maniobras"]);
	t("U10: la entrada, con «Opciones elegidas»", root, [{ type: "entry", section: "traits", name: "Maniobras", card: true, optionsData: "chosen" }]);
}

// ---------- «Armas con su ataque» en el Equipo (pedido al probarlo) ----------
{
	const spear: Record<string, unknown> = {};
	fillAttackFrom(spear, WEAPONS.spear, { str: 16 }, true);
	const gear = ["{@weapon Lanza}", "{@weapon Daga|Daga +1}", "{@weapon Daga}", "Cuerda (15 m)"];
	const note = { statblock: "dnd5e-2024", name: "X", gear, entries: [{ name: "{@weapon Lanza}", kind: "actions", attack: spear }, { name: "{@weapon Daga|Daga +1}", kind: "actions", attack: { kind: "melee", ability: "str" } }, { name: "{@weapon Daga}", kind: "actions", text: "Sin ataque." }] };
	const gearOf = (block: Record<string, unknown>) =>
		statblockLayout(readStatblock(note, "X"), { template: { ...BUILTIN_TEMPLATE, blocks: [{ type: "property", field: "gear", ...block }] as StatblockTemplate["blocks"] }, catalog }).values.gear?.value;
	t("encendida (por defecto), todo el equipo", gearOf({}), "{@weapon Lanza}, {@weapon Daga|Daga +1}, {@weapon Daga}, Cuerda (15 m)");
	t("apagada, sin las armas con su ataque (con su texto propio; una entrada sin ataque no cuenta)", gearOf({ attacked: false }), "{@weapon Daga}, Cuerda (15 m)");
	t("plantilla: se lee y se guarda apagada", normalizeTemplate({ name: "T", blocks: [{ type: "property", field: "gear", attacked: false }] })?.blocks[0], { type: "property", field: "gear", attacked: false });
	t("editor: la casilla, también en las criaturas", readFileSync("src/statblock/templateOptions.ts", "utf8").includes('toggle(opt("gearAttacked"), "attacked", true, opt("gearAttackedDesc"));'), true);
}
