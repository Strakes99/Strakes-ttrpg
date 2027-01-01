import { setIcon, setTooltip } from "obsidian";
import { labelAbove } from "../ui/controls";
import { holdField } from "../ui/typing";
import { T, TranslationKey } from "../i18n";
import { Combatant, ConditionEntry, EntrySave } from "../types";
import { ConditionInfo } from "./conditions";
import type { InitiativeTracker } from "./tracker";
import { concentrationSuggestions } from "../links/linkResolve";
import { createLinkEl } from "../links/linkify";
import { OptionSuggest } from "../statblock/formKit";

/**
 * Datos de cada condición aplicada (no de la condición en general): duración (con su lanzador),
 * salvación que se repite y, en las de concentración, el conjuro. Se asignan **dentro de la ficha** de la
 * condición (clic en su icono): «Duración», «Salvación» y, en las de concentración, «Conjuro»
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

/** Líneas extra del tooltip del icono (duración, lanzador, salvación, conjuro). */
export function entryTooltipLines(tracker: InitiativeTracker, c: Combatant, e: ConditionEntry): string[] {
	const lines: string[] = [];
	if (e.focus) lines.push(T("conditionDetails.spell", { focus: e.focus }));
	if (e.duration) lines.push(describeDuration(tracker, c, e));
	if (e.caster) lines.push(T("conditionDetails.caster", { caster: tracker.casterName(e) }));
	if (e.save) lines.push(T("conditionDetails.save", { save: describeSave(e.save) }));
	return lines;
}

// ---------- Conjuro: sugerencias y enlace (1.8, paso 7; maqueta final de conjuros, 8) ----------

/** El campo Conjuro sugiere los conjuros de concentración de la bóveda, con su nivel; elegir uno guarda su nombre. */
function spellSuggest(tracker: InitiativeTracker, input: HTMLInputElement, pick: (name: string) => void): void {
	const plugin = tracker.plugin;
	// Recién dibujado, con su conjuro puesto, no hay nada que buscar: la lista sale al escribir.
	const first = input.value;
	new OptionSuggest(plugin.app, input, () => (first && input.value === first ? [] : concentrationSuggestions(plugin.spells.notes(), T("spellForm.cantrip"))), (name) => pick(name));
}

/** Con su clave, el control recupera el foco (y lo escrito a medias) al rehacerse la ficha (`holdField`). */
function keyed<E extends HTMLElement>(el: E, key: string): E {
	el.dataset.focusKey = key;
	return el;
}

/** «Conjuro: Calentar Metal», con el nombre como enlace a la nota del conjuro si la hay; si no, como texto. */
function focusText(tracker: InitiativeTracker, el: HTMLElement, focus: string): void {
	const plugin = tracker.plugin;
	const mark = "\u0001";
	const [before, after = ""] = T("conditionDetails.spell", { focus: mark }).split(mark);
	el.appendText(before);
	if (plugin.spells.find(focus)) el.appendChild(createLinkEl(plugin, { kind: "spell", name: focus, display: focus, raw: `{@spell ${focus}}` }, el.doc));
	else el.appendText(focus);
	el.appendText(after);
}

/** Antes de rehacer una ficha: cómo dejarla por donde iba, con el foco y lo escrito a medias (1.12). */
export function holdCard(card: HTMLElement): () => void {
	const scroll = card.scrollTop;
	const back = holdField(card);
	return () => {
		// Si al dibujarla ya se ha puesto el foco en un campo (uno que se abre), se queda en él.
		if (!card.contains(card.doc.activeElement)) back();
		card.scrollTop = scroll;
	};
}

// ---------- Ficha: los datos, editados dentro de ella (1.5, paso 6) ----------

/** Qué dato se está editando en la ficha abierta (se conserva al redibujarla). */
type DetailSection = "focus" | "duration" | "save";
/** `firstFocus`: el conjuro no tenía nombre al abrir su editor (escribirlo, aun a medias, no es «cambiar de conjuro»). */
let editing: { key: string; section: DetailSection; firstFocus?: boolean; /** Acaba de abrirse: el foco va a su campo. */ opening?: boolean } | null = null;
/**
 * Duración a medio elegir (p. ej. «del lanzador» sin lanzador todavía), por condición. `maxRounds`: el máximo de la
 * concentración. `showSpell`: el campo Conjuro enseña el de la Concentración del lanzador (la condición ya estaba ligada
 * a ella al abrir el editor, o se escribió en él); si no, sale vacío, no con el de la vez anterior (1.8, paso 7).
 */
let durationDraft: {
	key: string;
	kind: DurationChoice;
	of: "target" | "caster";
	rounds: number;
	maxRounds?: number;
	spellFirst?: boolean;
	preCaster?: string;
	showSpell?: boolean;
} | null = null;
/**
 * Lo que el editor de la duración abierto aplicará al cerrarse (él o la ficha: `commitPending`; 1.5.1, paso 2):
 * - la duración que enseña, si la condición aún no tiene (cerrar con los valores por defecto los toma; pedido del
 *   desarrollador el 2026-11-30);
 * - con el lanzador **preseleccionado** (quien tiene el turno), si la duración lo necesita (concentración, turno del
 *   lanzador) y aún no hay: no se aplica al momento porque, si luego se elegía otro, el primero se quedaba con la
 *   Concentración. Elegir un lanzador o cambiar a una duración sin lanzador la descarta.
 */
let pendingDuration: (() => void) | null = null;

/** Aplica lo pendiente del editor de la duración, si queda algo. */
function commitPending(): void {
	const run = pendingDuration;
	pendingDuration = null;
	if (durationDraft) delete durationDraft.preCaster;
	run?.();
}
/** Salvación a medio elegir (sin característica todavía), por condición. */
let saveDraft: { key: string; save: EntrySave } | null = null;

/** Al cerrar la ficha: nada a medias. `keep`: aplicar la preselección del lanzador (con Escape, no). */
export function resetEntryDetails(keep: boolean): void {
	if (keep) commitPending();
	else pendingDuration = null;
	editing = null;
	durationDraft = null;
	saveDraft = null;
}

type DurationChoice = "turn-end" | "turn-start" | "rounds" | "concentration";

const ABILITY_IDS = ["str", "dex", "con", "int", "wis", "cha"] as const;

/**
 * Los datos de una condición aplicada a mano (duración, salvación y, en las de concentración, el conjuro),
 * **editados dentro de la ficha**. El lanzador no tiene fila propia (fuera de la duración solo era informativo;
 * quitado a petición del desarrollador el 2026-11-28): se elige dentro de la duración cuando ella lo necesita.
 * Decidido por el desarrollador el 2026-11-28; antes, cada dato tenía su ventana aparte, que se quitaron del
 * todo. Cada cambio se aplica a `tracker`, que es **una copia** del combate (1.5.1, paso 2, pedido del desarrollador
 * el 2026-11-30): pasa al combate al cerrar la ficha con un clic fuera y se descarta con Escape (`conditionUi.ts`).
 * La ficha se rehace con los datos nuevos, con el mismo dato abierto.
 * `rerender`: rehacer la ficha sin cambiar el combate (abrir o cerrar un dato, algo a medias). Devuelve su caja.
 */
export function renderEntryDetails(
	parent: HTMLElement,
	tracker: InitiativeTracker,
	c: Combatant,
	e: ConditionEntry,
	info: ConditionInfo,
	rerender: () => void,
	/** `selfCaster` en falso: `c` no sale entre los lanzadores (la plantilla de las condiciones en masa). */
	opts: { selfCaster?: boolean } = {},
): HTMLElement {
	const key = `${c.id}|${e.id}`;
	if (editing && editing.key !== key) {
		commitPending();
		editing = null;
	}
	const isOpen = (s: DetailSection) => editing?.key === key && editing.section === s;
	const toggle = (s: DetailSection) => {
		if (isOpen("duration")) commitPending();
		editing = isOpen(s) ? null : { key, section: s, ...(s === "focus" ? { firstFocus: !e.focus, opening: true } : {}) };
		rerender();
	};
	const box = parent.createDiv("strakes-cond-details");
	/**
	 * Una fila: sin valor, el botón para añadirlo; con valor, la frase (o lo que dibuje `value`, como el enlace del
	 * Conjuro), ✎ (abrir/cerrar) y ×. Debajo, su editor si está abierto.
	 */
	const row = (s: DetailSection, icon: string, addLabel: string, value: string | ((el: HTMLElement) => void), clear: () => void, editor: (el: HTMLElement) => void) => {
		if (!value) {
			const b = keyed(box.createEl("button", { cls: "strakes-cond-detail-add" }), `row:${s}`);
			b.toggleClass("is-active", isOpen(s));
			setIcon(b.createSpan(), icon);
			b.createSpan({ text: addLabel });
			b.onclick = () => toggle(s);
		} else {
			const line = box.createDiv("strakes-cond-detail");
			setIcon(line.createSpan("strakes-cond-detail-icon"), icon);
			const text = line.createSpan("strakes-cond-detail-text");
			if (typeof value === "string") text.setText(value);
			else value(text);
			const pen = keyed(line.createEl("button", { cls: "clickable-icon" }), `row:${s}`);
			setIcon(pen, "pencil");
			pen.toggleClass("is-active", isOpen(s));
			setTooltip(pen, T("conditionDetails.change"));
			pen.onclick = () => toggle(s);
			// Con la misma clave: quitado el dato, el foco queda en el botón para ponerlo.
			const x = keyed(line.createEl("button", { cls: "clickable-icon" }), `row:${s}`);
			setIcon(x, "x");
			setTooltip(x, T("conditionDetails.remove"));
			x.onclick = () => {
				if (isOpen(s)) editing = null;
				if (s === "duration") pendingDuration = null;
				if (s === "save") saveDraft = null;
				clear();
			};
		}
		if (isOpen(s)) editor(box.createDiv("strakes-cond-editor"));
	};

	if (info.rules.concentration)
		row("focus", "sparkles", T("conditionDetails.spell2"), e.focus ? (el) => focusText(tracker, el, e.focus ?? "") : "", () => tracker.setFocus(c.id, e.id, null), (el) => {
			const input = keyed(labelAbove(el, T("conditionDetails.spell2")).createEl("input", { type: "text", value: e.focus ?? "" }), "spell");
			const set = (v: string) => tracker.setFocus(c.id, e.id, v.trim() || null, editing?.firstFocus === true);
			input.addEventListener("change", () => set(input.value));
			spellSuggest(tracker, input, set);
			el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.ifYouChangeSpellThe") });
			// Solo al abrirlo: después, el foco vuelve a donde estaba.
			if (editing?.opening) {
				delete editing.opening;
				input.focus();
			}
		});
	row("duration", "hourglass", T("conditionDetails.duration"), e.duration ? describeDuration(tracker, c, e) : "", () => tracker.setEntryDuration(c.id, e.id, null), (el) =>
		durationEditor(el, tracker, c, e, key, rerender, opts.selfCaster !== false),
	);
	row("save", "dices", T("conditionDetails.save2"), e.save ? T("conditionDetails.save", { save: describeSave(e.save) }) : "", () => tracker.setEntrySave(c.id, e.id, null), (el) =>
		saveEditor(el, tracker, c, e, key, rerender),
	);
	return box;
}

/** Un desplegable con su nombre encima. */
function labeledSelect(parent: HTMLElement, label: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
	const select = keyed(labelAbove(parent, label).createEl("select", { cls: "dropdown" }), label);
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
function casterSelect(el: HTMLElement, tracker: InitiativeTracker, c: Combatant, e: ConditionEntry, preselected: string | undefined, then: () => void, selfCaster = true): void {
	const state = tracker.state;
	const list = state.combatants.filter((x) => selfCaster || x.id !== c.id).sort((a, b) => Number(b.id === state.currentId) - Number(a.id === state.currentId));
	const current = e.caster && "id" in e.caster ? e.caster.id : (preselected ?? "");
	const options: [string, string][] = [
		["", "—"],
		...list.map((x): [string, string] => [x.id, x.id === state.currentId ? `${x.name} (${T("conditionDetails.currentTurn")})` : x.name]),
	];
	labeledSelect(el, T("conditionDetails.caster2"), options, current, (v) => {
		if (!v) return;
		pendingDuration = null;
		tracker.setEntryCaster(c.id, e.id, { id: v });
		then();
	});
}

/**
 * Duración: botones rápidos (1 ronda, 1 minuto = 10 rondas, Concentración) y los controles. Se aplica en cuanto
 * es válida; si le falta el lanzador («del lanzador», concentración), se queda a medias (`durationDraft`) con
 * el desplegable del lanzador y un aviso, y se aplica al elegirlo.
 */
function durationEditor(el: HTMLElement, tracker: InitiativeTracker, c: Combatant, e: ConditionEntry, key: string, rerender: () => void, selfCaster = true): void {
	const d = e.duration;
	if (!durationDraft || durationDraft.key !== key)
		durationDraft = {
			key,
			kind: d?.kind ?? "turn-end",
			of: d && (d.kind === "turn-end" || d.kind === "turn-start") ? d.of : "target",
			rounds: d?.kind === "rounds" ? d.rounds : 10,
			...(d?.kind === "concentration" && d.rounds ? { maxRounds: d.rounds } : {}),
			...(d?.kind === "concentration" ? { showSpell: true } : {}),
		};
	const draft = durationDraft;
	const casterIsCombatant = () => !!e.caster && "id" in e.caster;
	const needsCaster = () => draft.kind === "concentration" || ((draft.kind === "turn-end" || draft.kind === "turn-start") && draft.of === "caster");
	const value = () =>
		draft.kind === "rounds"
			? { kind: "rounds" as const, rounds: draft.rounds }
			: draft.kind === "concentration"
				? { kind: "concentration" as const, ...(draft.maxRounds ? { rounds: draft.maxRounds } : {}) }
				: { kind: draft.kind, of: draft.of };
	const cid = c.id;
	const eid = e.id;
	/**
	 * Lo pendiente (`pendingDuration`): si la duración necesita lanzador y aún no hay, se preselecciona quien tiene
	 * el turno; si la condición aún no tiene duración, la que se enseña.
	 */
	const preselect = () => {
		pendingDuration = null;
		delete draft.preCaster;
		const current = tracker.state.currentId;
		if (needsCaster() && !casterIsCombatant()) {
			if (!current) return;
			draft.preCaster = current;
			pendingDuration = () => {
				tracker.setEntryCaster(cid, eid, { id: current });
				tracker.setEntryDuration(cid, eid, value());
			};
		} else if (!e.duration) pendingDuration = () => tracker.setEntryDuration(cid, eid, value());
	};
	// Al abrir el editor (y al rehacer la ficha) ya cuenta lo que enseña.
	preselect();
	const apply = () => {
		preselect();
		if (needsCaster() && !casterIsCombatant()) return rerender();
		// Ya aplicada: no queda nada pendiente (si no, al cerrar se volvería a aplicar y reiniciaría su cuenta).
		pendingDuration = null;
		tracker.setEntryDuration(c.id, e.id, value());
	};

	/**
	 * Pasar a concentración (1.5.1, paso 2, pedido del desarrollador): la duración elegida antes (en rondas: p. ej.
	 * «1 minuto») pasa a ser su máximo de rondas (el lanzador lo preselecciona `apply`).
	 */
	const toConcentration = () => {
		if (draft.kind === "rounds") draft.maxRounds = draft.rounds;
		draft.kind = "concentration";
	};

	const quick = el.createDiv("strakes-cond-editor-quick");
	const quickButton = (label: string, set: () => void) => {
		// El texto en su propio elemento: así se recorta con «…» si no cabe (en el botón, centrado, se salía por los lados).
		const b = keyed(quick.createEl("button"), `quick:${label}`);
		b.createSpan({ cls: "strakes-cond-quick-label", text: label });
		b.onclick = () => {
			set();
			apply();
		};
	};
	quickButton(T("conditionDetails.quickOneRound"), () => Object.assign(draft, { kind: "rounds", rounds: 1 }));
	quickButton(T("conditionDetails.quickOneMinute"), () => Object.assign(draft, { kind: "rounds", rounds: 10 }));
	quickButton(T("conditionDetails.quickConcentration"), toConcentration);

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
			if (v === "concentration") toConcentration();
			else {
				// Propuesta del agente aceptada (2026-11-30): al volver a «después de N rondas», N es el máximo que tenía la concentración.
				if (v === "rounds" && draft.kind === "concentration" && draft.maxRounds) draft.rounds = draft.maxRounds;
				draft.kind = v as DurationChoice;
			}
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
		const input = keyed(labelAbove(el, T("conditionDetails.rounds")).createEl("input", { type: "number", cls: "strakes-rule-number", value: String(draft.rounds), attr: { min: "1" } }), "rounds");
		input.addEventListener("change", () => {
			const n = parseInt(input.value, 10);
			if (n >= 1) {
				draft.rounds = n;
				apply();
			}
		});
		el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.itEndsAtTheStart") });
	}
	const pre = pendingDuration ? draft.preCaster : undefined;
	if (needsCaster() && !pre && !casterIsCombatant()) el.createDiv({ cls: "strakes-cond-editor-hint mod-warning", text: T("conditionDetails.thisDurationNeedsACaster") });
	// En una concentración, el lanzador y el máximo de rondas, en la misma fila.
	const casterRow = draft.kind === "concentration" ? el.createDiv("strakes-cond-editor-row") : el;
	if (needsCaster()) casterSelect(casterRow, tracker, c, e, pre, apply, selfCaster);
	if (draft.kind === "concentration") {
		// Como mucho N rondas (opcional): termina con lo primero; si se acaban las rondas, el lanzador pierde la concentración.
		const input = keyed(
			labelAbove(casterRow, T("conditionDetails.maxRounds"), "is-short").createEl("input", {
				type: "number",
				cls: "strakes-rule-number",
				value: draft.maxRounds ? String(draft.maxRounds) : "",
				attr: { min: "1" },
			}),
			"maxRounds",
		);
		input.addEventListener("change", () => {
			const n = parseInt(input.value, 10);
			draft.maxRounds = n >= 1 ? n : undefined;
			apply();
		});
		el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.maxRoundsHint") });
	}
	// Conjuro (opcional; pedido del desarrollador, 2026-11-28): escribe el conjuro en la Concentración del lanzador, sin
	// ir a su ficha. Escribirlo por primera vez (aunque se corrija con el editor abierto) no corta las ligadas. Desde la
	// 1.8 (paso 7, pedido del desarrollador para las condiciones en masa) también con el lanzador solo preseleccionado
	// (quien tiene el turno): escribirlo aplica antes lo pendiente (lanzador y duración, que le dan la Concentración).
	const casterId = draft.kind !== "concentration" ? undefined : e.caster && "id" in e.caster ? e.caster.id : pendingDuration ? draft.preCaster : undefined;
	const caster = casterId ? tracker.state.combatants.find((x) => x.id === casterId) : undefined;
	if (caster) {
		const conc = tracker.concentrationEntry(caster);
		draft.spellFirst ??= !conc?.focus;
		const input = keyed(labelAbove(el, T("conditionDetails.spellOptional")).createEl("input", { type: "text", value: draft.showSpell ? (conc?.focus ?? "") : "" }), "spellOptional");
		const set = (v: string) => {
			draft.showSpell = true;
			if (pendingDuration) commitPending();
			const now = tracker.concentrationEntry(caster);
			// La condición que se edita toma el conjuro escrito (es el suyo); las demás ligadas al anterior terminan.
			if (now) tracker.setFocus(caster.id, now.id, v.trim() || null, draft.spellFirst === true, { cid, condId: eid });
		};
		input.addEventListener("change", () => set(input.value));
		spellSuggest(tracker, input, set);
	}
}

/** Salvación: característica (desplegable con las seis), CD y cuándo. Se aplica en cuanto tiene característica. */
function saveEditor(el: HTMLElement, tracker: InitiativeTracker, c: Combatant, e: ConditionEntry, key: string, rerender: () => void): void {
	if (!saveDraft || saveDraft.key !== key) saveDraft = { key, save: e.save ? { ...e.save } : { ability: "", when: "end" } };
	const draft = saveDraft.save;
	const apply = () => {
		if (draft.ability) tracker.setEntrySave(c.id, e.id, { ...draft });
		// «—» en una que ya estaba puesta: se quita.
		else if (e.save) tracker.setEntrySave(c.id, e.id, null);
		else rerender();
	};
	el.createDiv({ cls: "strakes-cond-editor-hint", text: T("conditionDetails.repeatsTheRollOnEach", { name: c.name }) });
	// Las seis, con su nombre en el idioma de la interfaz; una escrita antes a mano que no sea ninguna, también.
	const names = ABILITY_IDS.map((id) => T(`conditionDetails.abilityName.${id}` as TranslationKey));
	const options: [string, string][] = [["", "—"], ...names.map((n): [string, string] => [n, n])];
	if (draft.ability && !names.includes(draft.ability)) options.push([draft.ability, draft.ability]);
	const r = el.createDiv("strakes-cond-editor-row");
	labeledSelect(r, T("conditionDetails.ability"), options, draft.ability, (v) => {
		draft.ability = v;
		apply();
	});
	const dc = keyed(labelAbove(r, T("conditionDetails.dcOptional"), "is-short").createEl("input", { type: "number", cls: "strakes-rule-number", value: draft.dc ? String(draft.dc) : "", attr: { min: "1" } }), "dc");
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
