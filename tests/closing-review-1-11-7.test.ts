// 1.11, paso 7: lo arreglado en la revisión de cierre (docs/revision-1.11.md). R1, R2 y R7, en los tests de su parte.
import { readFileSync } from "node:fs";
import { dom } from "./jsdom-dom";
import { DEFAULT_SETTINGS } from "../src/types";
import { commitTags } from "../src/statblock/formKit";
import { buildSpellForm } from "../src/spells/form";
import { healingText, normalizeSpellDraft, readSpell } from "../src/spells/data";
import { convertSpell } from "../src/spells/import5e";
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



// ---------- R3: el tipo de daño, sin Intro ----------
{
	const settings = { ...structuredClone(DEFAULT_SETTINGS), statblockFormShowAll: true };
	const plugin: AnyObj = { app: { vault: {}, metadataCache: {}, workspace: {} }, settings, spells: { find: () => null, read: () => undefined, notes: () => [] }, creatures: { find: () => null, notes: () => [] }, tagIndex: { all: async () => new Map(), usesOf: () => [] } };
	const draft: AnyObj = { spell: "dnd5e-2024", name: "Bola", damage: [{ parts: [{ dice: "8d6" }] }] };
	let saves = 0;
	const el = dom.window.document.body.createDiv();
	buildSpellForm(el, { plugin, draft, file: null, fallbackName: "", changed: () => saves++, rerender() {}, remapUsed() {}, openSections: new Map(), stashed: new WeakMap() } as never);
	const field = Array.from(el.querySelectorAll<HTMLInputElement>('[data-sb-target^="damage"] .strakes-sb-tag-input'))[0];
	field.value = "fuego";
	const before = structuredClone(draft.damage);
	commitTags(el);
	t("Lo escrito entra al cerrar o mover el formulario, una vez", [before[0].parts[0].type, draft.damage[0].parts[0].type, field.value, saves], [undefined, "fire", "", 1]);
	commitTags(el);
	t("Sin nada escrito, nada", saves, 1);
	const view = readFileSync("src/statblock/NoteFormView.ts", "utf8");
	t("Antes de cerrar, abrir la nota u otra, deshacer, rehacer y volver a dibujar", view.split("commitTags(this.formEl);").length - 1, 6);
}

// ---------- G1, G3 y G4: lo escrito a mano ----------
t("«d8» no es un texto de curación; «Mitad del daño» y una frase, sí", ["d8", "D20", "2d", "Mitad del daño", "Dado de golpe"].map(healingText), [undefined, undefined, undefined, "half_damage", "Dado de golpe"]);
{
	const draft: AnyObj = { spell: "dnd5e-2024", save: ["dex"], save_success: "Half", healing: ["temporary", "Healing", "TEMP"].map((type) => ({ parts: [{ dice: 5, type }] })) };
	normalizeSpellDraft(draft);
	t("Un tipo de curación desconocido se conserva; los conocidos, como los compara el formulario", draft.healing.map((o: AnyObj) => o.parts[0].type), ["temporary", undefined, "temp"]);
	t("«Half», como lo compara el formulario", draft.save_success, "half");
	const school = (v: unknown) => {
		const d: AnyObj = { spell: "dnd5e-2024", school: v };
		normalizeSpellDraft(d);
		return d.school;
	};
	t("La escuela, también; una desconocida se conserva", ["Evocation", "evocation", "Cronurgia", undefined].map(school), ["evocation", "evocation", "Cronurgia", undefined]);
}

// ---------- G2: lo que sube con otros dados que el texto ----------
{
	const spell = (higher: string) => ({
		name: "Ice Storm", source: "XPHB", level: 4, school: "V", time: [{ number: 1, unit: "action" }], range: { type: "point", distance: { type: "feet", amount: 300 } }, components: { v: true }, duration: [{ type: "instant" }],
		entries: ["Each creature takes {@damage 2d10} Bludgeoning damage and {@damage 4d6} Cold damage on a failed save."], entriesHigherLevel: [{ type: "entries", name: "Using a Higher-Level Spell Slot", entries: [higher] }], damageInflict: ["bludgeoning", "cold"],
	});
	const ups = (higher: string) => readSpell((convertSpell(spell(higher) as never) as AnyObj).data, "").damage.map((o) => o.parts.map((p) => (p as AnyObj).per_level));
	const up = "increases by {@scaledamage 2d8|4-9|1d10} for each spell slot level above 4.";
	t("Tormenta de Hielo: sube el tipo que nombra la frase", ups(`The Bludgeoning damage ${up}`).map((o) => o.map((x: unknown) => JSON.stringify(x) ?? "")), [[ '"1d10"', ""]]);
	t("Si no nombra ninguno, nada", ups(`The damage ${up}`).flat().filter(Boolean), []);
}

// ---------- R4 y K1 ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	t("El + y el − de un mapa, en la pantalla de jugadores", [css.includes(".strakes-player-content :is(a:not(.leaflet-control-zoom a),"), readFileSync("src/player/PlayerScreenView.ts", "utf8").includes('node.closest(".leaflet-control-zoom")')], [true, true]);
	t("En inglés, sin comillas españolas", /[«»]/.test(readFileSync("src/i18n/locales/en.json", "utf8")), false);
}
