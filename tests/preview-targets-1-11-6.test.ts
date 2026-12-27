// 1.11, paso 6b: un clic en cada parte de la vista previa lleva a su campo del formulario (el VD, el Nivel y los títulos de las
// secciones no lo hacían). Dibuja cada campo de las plantillas, lleno y vacío, y sigue su destino.
import { dom } from "./jsdom-dom";
import { Component } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { StatblockEditorView } from "../src/statblock/StatblockEditorView";
import { SpellEditorView } from "../src/spells/SpellEditorView";
import { buildForm } from "../src/statblock/form";
import { buildSpellForm } from "../src/spells/form";
import { renderStatblock } from "../src/statblock/render";
import { statblockLayout } from "../src/statblock/layout";
import { spellLayout } from "../src/spells/layout";
import { readStatblock } from "../src/statblock/data";
import { readSpell } from "../src/spells/data";
import { BUILTIN_TEMPLATE, FIELD_IDS, SPELL_FIELD_IDS } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: AnyObj) { Object.assign(this.style, s); };
P.getAttr = function (this: HTMLElement, k: string) { return this.getAttribute(k); };
Object.defineProperty(P, "doc", { configurable: true, get(this: HTMLElement) { return this.ownerDocument; } });
const span = (o: { cls: string | string[] }) => Object.assign(dom.window.document.createElement("span"), { className: [o.cls].flat().join(" ") });
Object.assign(dom.window, { createEl: () => null, createSpan: span });
for (const k of ["HTMLDetailsElement", "Event"]) (globalThis as AnyObj)[k] = (dom.window as AnyObj)[k];

const app: AnyObj = { vault: {}, metadataCache: {}, workspace: {} };
const settings: AnyObj = { ...structuredClone(DEFAULT_SETTINGS), statblockFormShowAll: true };
const plugin: AnyObj = { app, settings, spells: { find: () => null, read: () => undefined, notes: () => [] }, creatures: { find: () => null, notes: () => [] }, tagIndex: { all: async () => new Map(), usesOf: () => [] } };

const KINDS = ["traits", "actions", "bonus_actions", "reactions", "legendary_actions", "lair_actions"];
const full: AnyObj = {
	statblock: "dnd5e-2024", name: "Bicho", size: "medium", type: "beast", alignment: "neutral", source: "MM",
	str: 14, dex: 12, con: 13, int: 10, wis: 11, cha: 8, ac: 15, hp: 30, hp_formula: "4d8+4", speed: { walk: 30 },
	vulnerabilities: ["fire"], resistances: ["cold"], immunities: ["poison"], condition_immunities: ["poisoned"], gear: ["Lanza"], senses: { darkvision: 60 }, languages: ["Común"], tools: ["Laúd"],
	entries: [{ name: "Suelta", text: "x" }, ...KINDS.map((kind) => ({ kind, name: kind, text: "x" })), { kind: "legendary_actions", intro: true, text: "Intro." }],
};
const creature = { ...full, cr: "5", page: 3, habitat: ["forest"], treasure: ["arcana"] };
const pc = { ...full, pc: true, classes: [{ class: "Druida", level: 5, hit_die: 8 }], species: "Elfo", background: "Sabio", xp: 6500 };
const spell = {
	spell: "dnd5e-2024", name: "Bola", level: 3, school: "evocation", casting_time: { type: "action" }, range: { type: "distance", distance: 150 }, area: { shape: "sphere", size: 20 },
	components: ["v", "s", "m"], materials: "Guano", duration: { type: "instantaneous" }, save: "dex", damage: [{ dice: "8d6", type: "fire" }], source: "PHB", page: 1,
};

/** Los destinos de lo que dibujan esos bloques y el campo del formulario al que llega cada uno (o «nada»). */
async function follow(Editor: { prototype: object }, note: AnyObj, blocks: AnyObj[]): Promise<Record<string, string>> {
	const view = Object.create(Editor.prototype) as AnyObj;
	const formEl = dom.window.document.body.createDiv();
	const ctx = { plugin, draft: structuredClone(note), file: null, fallbackName: "", changed() {}, rerender() {}, remapUsed() {}, openSections: new Map(), stashed: new WeakMap() } as never;
	if (note.spell) buildSpellForm(formEl, ctx);
	else buildForm(formEl, ctx);
	const have = new Set(Array.from(formEl.querySelectorAll("[data-sb-target]"), (x) => x.getAttribute("data-sb-target")));
	const out: Record<string, string> = {};
	for (const b of blocks) {
		const host = dom.window.document.body.createDiv();
		const template = { ...BUILTIN_TEMPLATE, blocks: [b] } as never;
		const layout = note.spell ? spellLayout(readSpell(note, ""), { template, catalog: settings as never }) : statblockLayout(readStatblock(note, ""), { template, catalog: settings as never });
		await renderStatblock({} as never, host, layout, "a.md", new Component(), 1, undefined, true);
		Object.assign(view, { previewEl: host, draft: note });
		for (const x of Array.from(host.querySelectorAll("[data-sb-target]"))) {
			const target = x.getAttribute("data-sb-target") as string;
			out[target] = view.focusCandidates(target).find((c: string) => have.has(c)) ?? "nada";
		}
	}
	return out;
}
const lost = (r: Record<string, string>) => Object.keys(r).filter((k) => r[k] === "nada");
const pick = (r: Record<string, string>, keys: string[]) => keys.map((k) => r[k]);

const PC_ONLY = ["classes", "level", "experience", "species", "background", "attunement", "hitDice", "inspiration", "deathSaves"];
const NOT_PC = ["page", "habitat", "treasure"];
const property = (field: string) => ({ type: "property", field, hideEmpty: false });
const fieldsOf = (isPc: boolean) => FIELD_IDS.filter((f) => !(isPc ? NOT_PC : PC_ONLY).includes(f)).map(property);
const sections = [...KINDS, "loose"].map((field) => ({ type: "section", field }));

async function main(): Promise<void> {
	const filled = await follow(StatblockEditorView, creature, [...fieldsOf(false), ...sections, { type: "abilities" }]);
	t("Criatura: todo lleva a algún campo", [lost(filled), Object.keys(filled).length > 25], [[], true]);
	t("El VD, a su campo", filled.cr, "challenge");
	t("Cada título, a la primera entrada de debajo; con introducción, a ella", pick(filled, [...KINDS, "loose"].map((k) => `section:${k}`)), [1, 2, 3, 4, 7, 6, 0].map((i) => `entry:entries:${i}`));
	const empty = { statblock: "dnd5e-2024", name: "Bicho" };
	t("Una criatura vacía, también", lost(await follow(StatblockEditorView, empty, fieldsOf(false))), []);

	const druid = await follow(StatblockEditorView, pc, [...fieldsOf(true), ...sections]);
	t("PJ: todo, y el Nivel a «Nivel total»", [lost(druid), druid.cr], [[], "challenge"]);
	const blank = await follow(StatblockEditorView, { ...empty, pc: true }, fieldsOf(true));
	t("Un PJ vacío: Nivel, Experiencia, Sintonización y Dados de golpe", [lost(blank), pick(blank, ["level", "experience", "attunement", "hitDice"])], [[], ["challenge", "xp", "gear", "classes"]]);

	const blocks = [...SPELL_FIELD_IDS.map(property), { type: "title", field: "name" }, { type: "levelLine" }, { type: "description" }, { type: "higherLevel" }];
	t("Conjuro: todo, lleno y vacío", [lost(await follow(SpellEditorView, spell, blocks)), lost(await follow(SpellEditorView, { spell: "dnd5e-2024", name: "Bola" }, blocks))], [[], []]);
}
void main();
