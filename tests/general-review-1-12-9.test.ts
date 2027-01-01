// 1.12, revisión general: lo que se ve de las hojas, los formularios, el editor de plantillas, los importadores y los ajustes.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { clearNotices, notices, setLocale, t } from "./helpers";
import { readStatblock } from "../src/statblock/data";
import { hasBoxes, parseAlignment, statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, builtinSpellTemplates, StatblockTemplate } from "../src/statblock/template";
import { setMark } from "../src/statblock/prepare";
import { cleanDraft, convertDraft } from "../src/statblock/notes";
import { convertMonster, isCopy, isMonster } from "../src/statblock/import5e";
import { isSpellJson } from "../src/spells/import5e";
import { readSpell } from "../src/spells/data";
import { autoHigherLevel, spellValues } from "../src/spells/layout";
import { SPELL_BASE_FORMULAS } from "../src/spells/base";
import { sectionToEntries } from "../src/statblock/templateEdit";
import { drawnLabel } from "../src/statblock/templateOptions";
import { blankRowName, commitTags } from "../src/statblock/formKit";
import { holdFocus, isQuietFocus } from "../src/ui/typing";

setLocale("es");
setTranslateContent(true);
type AnyObj = Record<string, any>;
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
for (const [k, get] of [["doc", () => dom.window.document], ["win", () => dom.window]] as const) if (!(k in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, k, { configurable: true, get });
P.addClass ??= function (this: HTMLElement, ...c: string[]) { this.classList.add(...c); };
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.getAttr ??= function (this: HTMLElement, k: string) { return this.getAttribute(k); };
Object.assign(globalThis, { Event: dom.window.Event });
const doc = dom.window.document;
const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
const { NoteFormView } = require("../src/statblock/NoteFormView") as typeof import("../src/statblock/NoteFormView");
const Main = (require("../src/main") as { default: { prototype: AnyObj } }).default;

const catalog = { customConditions: [], conditionOverrides: {} };
const tpl = (blocks: unknown[], more: AnyObj = {}): StatblockTemplate => ({ ...BUILTIN_TEMPLATE, ...more, blocks: blocks as StatblockTemplate["blocks"] });
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));

void (async () => {
	// ---------- Hojas ----------
	(MarkdownRenderer as unknown as AnyObj).render = async (_a: unknown, md: string, el: HTMLElement) => void (el.appendChild(doc.createElement("p")).innerHTML = md.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>"));
	const pc = { statblock: "dnd5e-2024", name: "Ana", pc: true, str: 16, classes: [{ class: "Guerrero", level: 3 }], entries: [{ name: "Espada", kind: "actions", attack: { kind: "melee", ability: "str", mastery: ["vex"], damage: [{ parts: [{ dice: "1d6" }] }] } }] };
	const draw = async (fm: AnyObj, blocks: unknown[]) => {
		const el = doc.createElement("div");
		await renderStatblock({} as never, el, statblockLayout(readStatblock(fm, "Ana"), { template: tpl(blocks), catalog }), "x.md", {} as never, 1);
		return el;
	};
	const marks = async (b: AnyObj) => (await draw(pc, [{ type: "section", field: "actions", ...b }])).querySelectorAll(".strakes-stat-mark-symbol").length;
	t("El ○ de la maestría, también en las tarjetas", [await marks({}), await marks({ cards: true })], [1, 1]);
	const saves = (saveColumns: boolean) => hasBoxes(statblockLayout(readStatblock({ ...pc, entries: [] }, "Ana"), { template: tpl([{ type: "property", field: "deathSaves", ...(saveColumns ? { saveColumns } : {}) }]), catalog }));
	t("«Restablecer usos», también con las salvaciones en columnas", [saves(false), saves(true)], [true, true]);
	const bottom = async (blocks: unknown[]) => !!(await draw(pc, blocks)).querySelector(".has-bottom");
	t("«Pegar al pie», solo suelta", [await bottom([{ type: "section", field: "actions", atBottom: true }]), await bottom([{ type: "collapsible", title: "X", blocks: [{ type: "section", field: "actions", atBottom: true }] }])], [true, false]);
	t("Alineamiento: las variantes", ["True Neutral", "Lawful-Good", "Any Non-Good", "Unaligned", "Neutral Good or Chaotic Good", "Raro"].map(parseAlignment), [{ law: "neutral", moral: "neutral" }, { law: "lawful", moral: "good" }, { law: "any", moral: "non_good" }, { law: "unaligned" }, { law: "non_lawful", moral: "good" }, null]);
	const fm: AnyObj = { entries: [{ options: { items: [{ name: "A", chosen: "yes" }] }, attack: { mastery_ready: "true" } }] };
	t("Desmarcar lo escrito a mano como «yes»", [setMark(fm, { kind: "option", list: "entries", entry: 0, option: 0 }, false), setMark(fm, { kind: "mastery", list: "entries", entry: 0 }, false), fm], [true, true, { entries: [{ options: { items: [{ name: "A" }] }, attack: {} }] }]);
	const named = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "Lobo", entries: [{ name: "Ira de {@name}", kind: "actions", text: "x", counters: [{ name: "Cargas de {@name}", uses: 2 }] }] }, "Lobo"), { template: tpl([{ type: "section", field: "actions" }]), catalog });
	t("El nombre de la criatura, en los nombres y los contadores", [JSON.stringify(named.sections).includes("{@name}"), named.sections[0].entries[0].name], [false, "Ira del lobo"]);

	// ---------- Formularios ----------
	t("Un multiclase conserva el sitio de cada clase", cleanDraft({ classes: [{}, { class: "Mago", level: 2 }, {}] }).classes, [{}, { class: "Mago", level: 2 }]);
	const hand: AnyObj = { entries: ["Un texto", { name: "A" }], classes: ["Mago"], speed: { Walk: 30 }, senses: { Darkvision: 60 }, saves: { DEX: 3 } };
	convertDraft(hand);
	t("Lo escrito a mano no se pierde", hand, { entries: [{ text: "Un texto" }, { name: "A" }], classes: [{ class: "Mago" }], speed: { walk: 30 }, senses: { darkvision: 60 }, saves: { dex: 3 } });
	{
		const errors = console.error;
		console.error = () => {};
		let fail = true;
		let written = 0;
		const v = Object.assign(Object.create(NoteFormView.prototype) as AnyObj, {
			kindKey: "statblock", keys: ["statblock", "name"], file: { path: "G.md", basename: "G" }, draft: { statblock: "x", name: "a" }, lastSaved: "",
			plugin: { app: { fileManager: { processFrontMatter: async (_f: unknown, fn: (x: AnyObj) => void) => { if (fail) throw new Error("YAML"); fn({}); written++; } } } },
			history: [], historyIndex: -1, pendingUsed: [], updateHistoryButtons() {},
		});
		clearNotices();
		await v.save();
		await v.save();
		t("Si no se puede guardar, se avisa una vez", notices(), ["No se pudo guardar «G». Revisa las propiedades de la nota."]);
		fail = false;
		await v.save();
		await v.save();
		t("Y se vuelve a intentar", [written, v.saveFailed], [1, false]);
		console.error = errors;
		v.pushHistory();
		v.draft = { statblock: "x", speed: {}, entries: [], name: "a" };
		v.pushHistory();
		t("Las listas vacías que añade el formulario no son un paso", v.history.length, 1);
		v.draft.entries.push({});
		v.pushHistory();
		t("Una fila añadida, sí", v.history.length, 2);
		let loaded = 0;
		Object.assign(v, { saveTimer: null, lastWrite: 0, formEl: doc.createElement("div"), noteDraft: () => ({}), prepare() {}, loadFromNote: () => loaded++ });
		v.onExternalChange();
		t("Con la nota estropeada desde fuera, se queda lo que había", loaded, 0);
		v.noteDraft = () => ({ statblock: "x", name: "b" });
		v.onExternalChange();
		t("Y con otro cambio, se lee", loaded, 1);
	}
	{
		const form = doc.body.appendChild(Object.assign(doc.createElement("div"), { className: "strakes-sb-form" }));
		const calls: boolean[] = [];
		const row = (value: string) => {
			form.replaceChildren();
			const name = form.appendChild(doc.createElement("input"));
			const other = form.appendChild(doc.createElement("input"));
			name.value = value;
			blankRowName(name, (follow) => calls.push(follow));
			name.focus();
			return { name, other };
		};
		row("Mago").other.focus();
		await wait(220);
		const tab = row("Mago");
		tab.name.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab" }));
		tab.other.focus();
		await wait(220);
		row("Mago").name.blur();
		await wait(220);
		t("El cursor sigue donde se hizo clic; con Tab o fuera del formulario, en su fila", calls, [false, true, true]);
		calls.length = 0;
		row("Mago");
		commitTags(form);
		row(" ");
		commitTags(form);
		t("Al cerrar, la fila a medias pasa a la nota", calls, [false]);
		form.remove();
	}

	// ---------- El foco al redibujar ----------
	{
		const box = doc.body.appendChild(doc.createElement("div"));
		const fill = (names: string[]) => box.replaceChildren(...names.map((n) => { const b = doc.createElement("input"); b.setAttribute("aria-label", n); b.value = "abc"; return b; }));
		const at = (i: number) => box.children[i] as HTMLInputElement;
		const after = (from: string[], i: number, to: string[]) => {
			fill(from);
			at(i).focus();
			at(i).setSelectionRange(1, 2);
			const back = holdFocus(box);
			fill(to);
			back();
			return [Array.from(box.children).indexOf(doc.activeElement as Element), (doc.activeElement as HTMLInputElement).selectionStart ?? null];
		};
		t("Igual, añadido delante, quitado delante y quitado él", [after(["a", "b", "c"], 1, ["a", "b", "c"]), after(["a", "b", "c"], 2, ["a", "x", "y", "b", "c"]), after(["a", "b", "c"], 2, ["b", "c"]), after(["a", "b", "c"], 1, ["a", "c"])[0]], [[1, 1], [4, 1], [1, 1], -1]);
		let quiet: boolean | null = null;
		box.addEventListener("focusin", () => (quiet = isQuietFocus()));
		after(["a"], 0, ["a"]);
		t("Sin abrir las sugerencias", [quiet, isQuietFocus()], [true, false]);
		box.remove();
	}

	// ---------- Editor de plantillas ----------
	{
		const rich = readStatblock({ statblock: "dnd5e-2024", name: "X", type: "beast", size: "medium", alignment: "Unaligned", ac: 12, hp: 20, cr: 3, str: 10, dex: 10, speed: { walk: 30 }, saves: { dex: 3 }, skills: { stealth: 4 }, vulnerabilities: ["fire"], resistances: ["cold"], immunities: ["acid"], condition_immunities: ["prone"], senses: { darkvision: 60 }, languages: ["Común"], gear: ["Arco"] }, "X");
		const sp = readSpell({ spell: "dnd5e-2024", level: 1, school: "evocation", casting_time: { unit: "action" }, range: { type: "touch" }, components: ["v", "m"], materials: "x", duration: { type: "instant" }, save: "dex", attack: "ranged", damage: [{ parts: [{ dice: "1d6", type: "fire" }] }], source: "PHB" }, "X");
		const wrong: string[] = [];
		for (const long of [false, true]) {
			for (const [f, v] of Object.entries(statblockLayout(rich, { template: tpl([], { longLabels: long }), catalog }).values)) if (v && v.label && drawnLabel({ type: "property", field: f } as never, long) !== v.label) wrong.push(`${f}: ${v.label} / ${drawnLabel({ type: "property", field: f } as never, long)}`);
			for (const [f, v] of Object.entries(spellValues(sp, { template: { ...builtinSpellTemplates()[0], blocks: [], longLabels: long }, catalog } as never))) if (v && drawnLabel({ type: "property", field: f } as never, long) !== v.label) wrong.push(`${f}: ${v.label} / ${drawnLabel({ type: "property", field: f } as never, long)}`);
		}
		t("El gris de «Texto de la etiqueta» es el de la hoja", wrong, []);
		const root = [{ type: "section", field: "actions", fullWidth: true, lineBefore: true, lineAfter: true }] as never[];
		sectionToEntries(root, [0], ["A", "B"]);
		t("Convertir en entradas conserva el ancho y las líneas", root, [{ type: "entry", section: "actions", name: "A", fullWidth: true, lineBefore: true }, { type: "entry", section: "actions", name: "B", fullWidth: true, lineAfter: true }]);
	}

	// ---------- Importar y conjuros ----------
	t("Las copias no se importan", [isMonster({ name: "A" }), isMonster({ name: "A", _copy: {} }), isCopy({ _copy: {} }), isSpellJson({ name: "A", level: 1, school: "V", _copy: {} })], [true, false, true, false]);
	const wolf = convertMonster({ name: "Gallows Speaker", source: "X", action: [{ name: "Touch", entries: ["{@atk ms} {@hit 5} to hit, reach 5 ft., one target. {@h}7 ({@damage 1d8 + 3}) necrotic damage, and the gallows speaker can push the target."] }] }, { groups: new Map(), headings: { regionalEffects: "" } });
	const attack = (wolf.data.entries as AnyObj[])[0].attack as AnyObj;
	t("El nombre de la criatura, también en lo de después del daño", [/gallows speaker/i.test(String(attack?.and)), String(attack?.and).includes("{@name}")], [false, true]);
	const cantrip = (options: AnyObj[]) => autoHigherLevel(readSpell({ spell: "dnd5e-2024", level: 0, damage: options }, "X"));
	t("Lo que empieza en el nivel 5 sube desde el 11", cantrip([{ parts: [{ dice: "1d8", type: "fire" }] }, { parts: [{ dice: "1d6", type: "fire", per_level: "level 5" }, { dice: "1d4", type: "cold", per_level: "1d4" }] }]).includes("11 (2d4) y 17 (3d4)"), true);
	t("La Base cuenta las veces y el bono", ["damage", "healing"].map((k) => ["value.count", "value.bonus", "value.mod"].every((x) => SPELL_BASE_FORMULAS[k].includes(x))), [true, true]);

	// ---------- Ajustes cambiados desde fuera ----------
	{
		const said: string[] = [];
		const template = { id: "t1", name: "Mía", columns: 1, blocks: [{ type: "title" }] };
		let file: unknown = { statblockTemplates: [template], noticeDuration: 5 };
		const p: AnyObj = Object.assign(Object.create(Main.prototype) as AnyObj, { loadData: async () => file, applyLinkColors: () => said.push("colores"), events: { trigger: (k: string) => said.push(k) }, tracker: { reloaded: () => said.push("tracker") } });
		await p.loadSettings();
		const live = p.settings;
		const [tp] = live.statblockTemplates;
		file = { statblockTemplates: [template], noticeDuration: 9, combat: { combatants: [{ id: "a", name: "Goblin", hp: 3, conditions: [] }], currentId: "a", round: 2 } };
		await p.onExternalSettingsChange();
		t("Se leen, en el mismo objeto y sin cambiar lo que sigue igual", [p.settings === live, live.noticeDuration, live.combat.round, live.statblockTemplates[0] === tp, said], [true, 9, 2, true, ["tracker", "colores", "settings", "combat"]]);
		file = undefined;
		await p.onExternalSettingsChange();
		t("Un archivo a medio copiar no cambia nada", [live.noticeDuration, said.length], [9, 4]);
	}
})();
