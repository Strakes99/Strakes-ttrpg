import { setIcon, setTooltip } from "obsidian";
import { T, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { Combatant, ConditionEntry, EntrySave } from "../types";
import { ConditionInfo } from "./conditions";
import type { InitiativeTracker } from "./tracker";

/**
 * Datos de cada condición aplicada (no de la condición en general): duración, lanzador,
 * salvación que se repite y, en las de concentración, el hechizo. Se asignan **dentro de la ficha** de la
 * condición (clic en su icono): «Duración», «Lanzador», «Salvación» y, en las de concentración, «Hechizo»
 * (1.5, paso 6; antes, cada uno en una ventana aparte).
 */

// ---------- Textos ----------

/** Duración en palabras: «hasta el final del siguiente turno de Mago», «3 rondas más»… */
function describeDuration(tracker: InitiativeTracker, c: Combatant, e: ConditionEntry): string {
	const d = e.duration;
	if (!d) return "";
	if (d.kind === "rounds")
		return T("conditionDetails.moreRounds", { count: d.left });
	if (d.kind === "concentration") {
		const spell = d.focus ? ` (${d.focus})` : "";
		const text = T("conditionDetails.whileKeepsConcentration", { caster: tracker.casterName(e), spell });
		return d.rounds ? `${text}, ${T("conditionDetails.atMostRounds", { count: d.left ?? d.rounds })}` : text;
	}
	const who = d.of === "target" ? c.name : tracker.casterName(e);
	return d.kind === "turn-end"
		? T("conditionDetails.untilTheEndOfS", { who })
		: T("conditionDetails.untilTheStartOfS", { who });
}

/** Salvación en palabras: «Sabiduría CD 13, al final de cada turno». */
function describeSave(s: EntrySave): string {
	const dc = s.dc ? T("conditionDetails.saveDc", { dc: s.dc }) : "";
	return T(s.when === "end" ? "conditionDetails.saveAtTurnEnd" : "conditionDetails.saveAtTurnStart", { ability: s.ability, dc });
}

/** Líneas extra del tooltip del icono (duración, lanzador, salvación, hechizo). */
export function entryTooltipLines(tracker: InitiativeTracker, c: Combatant, e: ConditionEntry): string[] {
	const lines: string[] = [];
	if (e.focus) lines.push(T("conditionDetails.spell", { focus: e.focus }));
	if (e.duration) lines.push(describeDuration(tracker, c, e));
	if (e.caster) lines.push(T("conditionDetails.caster", { caster: tracker.casterName(e) }));
	if (e.save) lines.push(T("conditionDetails.save", { save: describeSave(e.save) }));
	return lines;
}

// ---------- Ficha: los datos, editados dentro de ella (1.5, paso 6) ----------

/** Qué dato se está editando en la ficha abierta (se conserva al redibujarla). */
type DetailSection = "focus" | "duration" | "save";
/** `firstFocus`: el hechizo no tenía nombre al abrir su editor (escribirlo, aun a medias, no es «cambiar de hechizo»). */
let editing: { key: string; section: DetailSection; firstFocus?: boolean } | null = null;
/** Duración a medio elegir (p. ej. «del lanzador» sin lanzador todavía), por condición. `maxRounds`: el máximo de la concentración. */
let durationDraft: { key: string; kind: DurationChoice; of: "target" | "caster"; rounds: number; maxRounds?: number; spellFirst?: boolean } | null = null;
/** Salvación a medio elegir (sin característica todavía), por condición. */
let saveDraft: { key: string; save: EntrySave } | null = null;

/** Al cerrar la ficha: nada a medias. */
export function resetEntryDetails(): void {
	editing = null;
	durationDraft = null;
	saveDraft = null;
}

type DurationChoice = "turn-end" | "turn-start" | "rounds" | "concentration";

const ABILITY_IDS = ["str", "dex", "con", "int", "wis", "cha"] as const;

/**
 * Los datos de una condición aplicada a mano (duración, salvación y, en las de concentración, el hechizo),
 * **editados dentro de la ficha**. El lanzador no tiene fila propia (fuera de la duración solo era informativo;
 * quitado a petición del desarrollador el 2026-11-28): se elige dentro de la duración cuando ella lo necesita.
 * Decidido por el desarrollador el 2026-11-28; antes, cada dato tenía su ventana aparte, que se quitaron del
 * todo. Cada cambio **se aplica al momento**: el tracker se
 * redibuja y la ficha se rehace con los datos nuevos (`refreshConditionCard`), con el mismo dato abierto.
 * `rerender`: rehacer la ficha sin cambiar el combate (abrir o cerrar un dato, algo a medias).
 */
export function renderEntryDetails(parent: HTMLElement, plugin: StrakesTTRPG, c: Combatant, e: ConditionEntry, info: ConditionInfo, rerender: () => void): void {
	const tracker = plugin.tracker;
	const key = `${c.id}|${e.id}`;
	if (editing && editing.key !== key) editing = null;
	const isOpen = (s: DetailSection) => editing?.key === key && editing.section === s;
	const toggle = (s: DetailSection) => {
		editing = isOpen(s) ? null : { key, section: s, ...(s === "focus" ? { firstFocus: !e.focus } : {}) };
		rerender();
	};
	const box = parent.createDiv("strakes-cond-details");
	/** Una fila: sin valor, el botón para añadirlo; con valor, la frase, ✎ (abrir/cerrar) y ×. Debajo, su editor si está abierto. */
	const row = (s: DetailSection, icon: string, addLabel: string, value: string, clear: () => void, editor: (el: HTMLElement) => void) => {
		if (!value) {
			const b = box.createEl("button", { cls: "strakes-cond-detail-add" });
			b.toggleClass("is-active", isOpen(s));
			setIcon(b.createSpan(), icon);
			b.createSpan({ text: addLabel });
			b.onclick = () => toggle(s);
		} else {
			const line = box.createDiv("strakes-cond-detail");
			setIcon(line.createSpan("strakes-cond-detail-icon"), icon);
			line.createSpan({ cls: "strakes-cond-detail-text", text: value });
			const pen = line.createEl("button", { cls: "clickable-icon" });
			setIcon(pen, "pencil");
			pen.toggleClass("is-active", isOpen(s));
			setTooltip(pen, T("conditionDetails.change"));
			pen.onclick = () => toggle(s);
			const x = line.createEl("button", { cls: "clickable-icon" });
			setIcon(x, "x");
			setTooltip(x, T("conditionDetails.remove"));
			x.onclick = () => {
				if (isOpen(s)) editing = null;
				clear();
			};
		}
		if (isOpen(s)) editor(box.createDiv("strakes-cond-editor"));
	};

	if (info.rules.concentration)
		row("focus", "sparkles", T("conditionDetails.spell2"), e.focus ? T("conditionDetails.spell", { focus: e.focus }) : "", () => tracker.setFocus(c.id, e.id, null), (el) => {
			const input = el.createEl("input", { type: "text", value: e.focus ?? "", attr: { placeholder: T("conditionDetails.holdPerson") } });
			input.addEventListener("change", () => tracker.setFocus(c.id, e.id, input.value.trim() || null, editing?.firstFocus === true));
			el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.ifYouChangeSpellThe") });
			window.setTimeout(() => input.focus(), 0);
		});
	row("duration", "hourglass", T("conditionDetails.duration"), e.duration ? describeDuration(tracker, c, e) : "", () => tracker.setEntryDuration(c.id, e.id, null), (el) =>
		durationEditor(el, plugin, c, e, key, rerender),
	);
	row("save", "dices", T("conditionDetails.save2"), e.save ? T("conditionDetails.save", { save: describeSave(e.save) }) : "", () => tracker.setEntrySave(c.id, e.id, null), (el) =>
		saveEditor(el, plugin, c, e, key, rerender),
	);
}

/** Un desplegable con su etiqueta. */
function labeledSelect(parent: HTMLElement, label: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
	const row = parent.createDiv("strakes-cond-editor-row");
	row.createSpan({ cls: "strakes-cond-editor-label", text: label });
	const select = row.createEl("select", { cls: "dropdown" });
	for (const [v, text] of options) select.createEl("option", { value: v, text });
	select.value = value;
	select.addEventListener("change", () => onChange(select.value));
	return select;
}

/**
 * Lanzador, dentro de la duración que lo necesita (la del turno del lanzador y la de concentración): los
 * combatientes, quien tiene el turno primero y marcado. Al elegirlo, `then` (aplicar la duración: con
 * concentración, el lanzador recibe la Concentración si no la tenía).
 */
function casterSelect(el: HTMLElement, plugin: StrakesTTRPG, c: Combatant, e: ConditionEntry, then: () => void): void {
	const tracker = plugin.tracker;
	const state = tracker.state;
	const list = [...state.combatants].sort((a, b) => Number(b.id === state.currentId) - Number(a.id === state.currentId));
	const current = e.caster && "id" in e.caster ? e.caster.id : "";
	const options: [string, string][] = [
		["", "—"],
		...list.map((x): [string, string] => [x.id, x.id === state.currentId ? `${x.name} (${T("conditionDetails.currentTurn")})` : x.name]),
	];
	labeledSelect(el, T("conditionDetails.caster2"), options, current, (v) => {
		if (!v) return;
		tracker.setEntryCaster(c.id, e.id, { id: v });
		then();
	});
}

/**
 * Duración: botones rápidos (1 ronda, 1 minuto = 10 rondas, Concentración) y los controles. Se aplica en cuanto
 * es válida; si le falta el lanzador («del lanzador», concentración), se queda a medias (`durationDraft`) con
 * el desplegable del lanzador y un aviso, y se aplica al elegirlo.
 */
function durationEditor(el: HTMLElement, plugin: StrakesTTRPG, c: Combatant, e: ConditionEntry, key: string, rerender: () => void): void {
	const tracker = plugin.tracker;
	const d = e.duration;
	if (!durationDraft || durationDraft.key !== key)
		durationDraft = {
			key,
			kind: d?.kind ?? "turn-end",
			of: d && (d.kind === "turn-end" || d.kind === "turn-start") ? d.of : "target",
			rounds: d?.kind === "rounds" ? d.rounds : 10,
			...(d?.kind === "concentration" && d.rounds ? { maxRounds: d.rounds } : {}),
		};
	const draft = durationDraft;
	const casterIsCombatant = () => !!e.caster && "id" in e.caster;
	const needsCaster = () => draft.kind === "concentration" || ((draft.kind === "turn-end" || draft.kind === "turn-start") && draft.of === "caster");
	const apply = () => {
		if (needsCaster() && !casterIsCombatant()) return rerender();
		const value =
			draft.kind === "rounds"
				? { kind: "rounds" as const, rounds: draft.rounds }
				: draft.kind === "concentration"
					? { kind: "concentration" as const, ...(draft.maxRounds ? { rounds: draft.maxRounds } : {}) }
					: { kind: draft.kind, of: draft.of };
		tracker.setEntryDuration(c.id, e.id, value);
	};

	const quick = el.createDiv("strakes-cond-editor-quick");
	const quickButton = (label: string, set: () => void) => {
		const b = quick.createEl("button", { text: label });
		b.onclick = () => {
			set();
			apply();
		};
	};
	quickButton(T("conditionDetails.quickOneRound"), () => Object.assign(draft, { kind: "rounds", rounds: 1 }));
	quickButton(T("conditionDetails.quickOneMinute"), () => Object.assign(draft, { kind: "rounds", rounds: 10 }));
	quickButton(T("conditionDetails.quickConcentration"), () => Object.assign(draft, { kind: "concentration" }));

	labeledSelect(
		el,
		T("conditionDetails.ends"),
		[
			["turn-end", T("conditionDetails.atTheEndOfThe")],
			["turn-start", T("conditionDetails.atTheStartOfThe")],
			["rounds", T("conditionDetails.afterANumberOfRounds")],
			["concentration", T("conditionDetails.whenTheCasterLosesConcentration")],
		],
		draft.kind,
		(v) => {
			draft.kind = v as DurationChoice;
			apply();
		},
	);
	if (draft.kind === "turn-end" || draft.kind === "turn-start")
		labeledSelect(
			el,
			T("conditionDetails.turnOf"),
			[
				["target", T("conditionDetails.theTarget", { name: c.name })],
				["caster", T("conditionDetails.theCaster")],
			],
			draft.of,
			(v) => {
				draft.of = v as "target" | "caster";
				apply();
			},
		);
	if (draft.kind === "rounds") {
		const r = el.createDiv("strakes-cond-editor-row");
		r.createSpan({ cls: "strakes-cond-editor-label", text: T("conditionDetails.rounds") });
		const input = r.createEl("input", { type: "number", cls: "strakes-rule-number", value: String(draft.rounds), attr: { min: "1" } });
		input.addEventListener("change", () => {
			const n = parseInt(input.value, 10);
			if (n >= 1) {
				draft.rounds = n;
				apply();
			}
		});
		el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.itEndsAtTheStart") });
	}
	if (draft.kind === "concentration") {
		// Como mucho N rondas (opcional): termina con lo primero; si se acaban las rondas, el lanzador pierde la concentración.
		const r = el.createDiv("strakes-cond-editor-row");
		r.createSpan({ cls: "strakes-cond-editor-label", text: T("conditionDetails.maxRounds") });
		const input = r.createEl("input", {
			type: "number",
			cls: "strakes-rule-number",
			value: draft.maxRounds ? String(draft.maxRounds) : "",
			attr: { min: "1", placeholder: T("conditionDetails.optional") },
		});
		input.addEventListener("change", () => {
			const n = parseInt(input.value, 10);
			draft.maxRounds = n >= 1 ? n : undefined;
			apply();
		});
		el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.maxRoundsHint") });
	}
	if (needsCaster()) {
		if (!casterIsCombatant()) el.createDiv({ cls: "strakes-cond-editor-hint mod-warning", text: T("conditionDetails.thisDurationNeedsACaster") });
		casterSelect(el, plugin, c, e, apply);
	}
	// Hechizo (opcional; pedido del desarrollador, 2026-11-28): con la concentración ya aplicada, escribe el
	// hechizo en la Concentración del lanzador, sin ir a su ficha. Escribirlo por primera vez (aunque se corrija
	// con el editor abierto) no corta las ligadas.
	const caster = d?.kind === "concentration" && e.caster && "id" in e.caster ? tracker.state.combatants.find((x) => x.id === (e.caster as { id: string }).id) : undefined;
	const conc = caster ? tracker.concentrationEntry(caster) : null;
	if (draft.kind === "concentration" && caster && conc) {
		draft.spellFirst ??= !conc.focus;
		const r = el.createDiv("strakes-cond-editor-row");
		r.createSpan({ cls: "strakes-cond-editor-label", text: T("conditionDetails.spell2") });
		const input = r.createEl("input", { type: "text", value: conc.focus ?? "", attr: { placeholder: T("conditionDetails.optional") } });
		input.addEventListener("change", () => tracker.setFocus(caster.id, conc.id, input.value.trim() || null, draft.spellFirst === true));
	}
}

/** Salvación: característica (desplegable con las seis), CD y cuándo. Se aplica en cuanto tiene característica. */
function saveEditor(el: HTMLElement, plugin: StrakesTTRPG, c: Combatant, e: ConditionEntry, key: string, rerender: () => void): void {
	const tracker = plugin.tracker;
	if (!saveDraft || saveDraft.key !== key) saveDraft = { key, save: e.save ? { ...e.save } : { ability: "", when: "end" } };
	const draft = saveDraft.save;
	const apply = () => (draft.ability ? tracker.setEntrySave(c.id, e.id, { ...draft }) : rerender());
	el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.repeatsTheRollOnEach", { name: c.name }) });
	// Las seis, con su nombre en el idioma de la interfaz; una escrita antes a mano que no sea ninguna, también.
	const names = ABILITY_IDS.map((id) => T(`conditionDetails.abilityName.${id}` as TranslationKey));
	const options: [string, string][] = [["", "—"], ...names.map((n): [string, string] => [n, n])];
	if (draft.ability && !names.includes(draft.ability)) options.push([draft.ability, draft.ability]);
	labeledSelect(el, T("conditionDetails.ability"), options, draft.ability, (v) => {
		draft.ability = v;
		apply();
	});
	const r = el.createDiv("strakes-cond-editor-row");
	r.createSpan({ cls: "strakes-cond-editor-label", text: T("conditionDetails.dc") });
	const dc = r.createEl("input", { type: "number", cls: "strakes-rule-number", value: draft.dc ? String(draft.dc) : "", attr: { min: "1", placeholder: T("conditionDetails.optional") } });
	dc.addEventListener("change", () => {
		const n = parseInt(dc.value, 10);
		draft.dc = n >= 1 ? n : undefined;
		apply();
	});
	labeledSelect(
		el,
		T("conditionDetails.when"),
		[
			["end", T("conditionDetails.atTheEndOfEach")],
			["start", T("conditionDetails.atTheStartOfEach")],
		],
		draft.when,
		(v) => {
			draft.when = v as EntrySave["when"];
			apply();
		},
	);
}
