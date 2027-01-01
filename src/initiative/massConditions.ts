import { setTooltip } from "obsidian";
import { nameParts } from "./nameText";
import { currentLanguage, T } from "../i18n";
import type StrakesTTRPG from "../main";
import { Combatant } from "../types";
import { fitInWindow, makeDraggable } from "../ui/draggable";
import { showGridMenu } from "../ui/gridMenu";
import { watchTyping } from "../ui/typing";
import { allConditions, ConditionInfo } from "./conditions";
import { holdCard, renderEntryDetails, resetEntryDetails } from "./conditionDetails";
import { closeConditionCard, renderConditionIcon } from "./conditionUi";
import { renderPortrait } from "./portrait";
import type { InitiativeTracker } from "./tracker";

/**
 * **Condiciones en masa** (1.5.1, paso 8; maqueta A elegida por el desarrollador el 2026-11-30): el botón de la
 * cabecera (junto a «+») abre la rejilla de condiciones; al elegir una, una ficha flotante con sus datos (duración,
 * salvación, conjuro: los mismos editores que la ficha de una condición) y la lista de combatientes, **sin nadie
 * marcado**. Como la ficha de una condición, edita una copia del combate y **se aplica al cerrarla con un clic fuera**
 * (un paso de deshacer, con los avisos entonces); **Escape lo descarta**. A quien ya la tiene se le **actualizan** sus
 * datos (en una acumulable, sube un nivel).
 *
 * Los datos se editan en un combatiente de plantilla que solo existe en la copia (`template`, «cada objetivo»): al
 * aplicar, se repiten con la API del tracker en cada marcado (así cada uno calcula lo suyo: si su turno cuenta…).
 */

interface MassCard {
	el: HTMLElement;
	tracker: InitiativeTracker;
	draft: InitiativeTracker;
	base: Map<string, string>;
	info: ConditionInfo;
	templateId: string;
	selected: Set<string>;
	cleanup: () => void;
}

let open: MassCard | null = null;

/** El botón de la cabecera: la rejilla de condiciones (sin marcas) y, al elegir una, su ficha. */
export function showMassConditionMenu(evt: MouseEvent, plugin: StrakesTTRPG, tracker: InitiativeTracker, anchor: HTMLElement): void {
	// Dónde está el botón ahora: al elegir, la cabecera puede haberse rehecho (p. ej. al aplicar otra ficha).
	const at = anchor.getBoundingClientRect();
	const collator = new Intl.Collator(currentLanguage());
	const all = [...allConditions(plugin.settings)].sort((a, b) => collator.compare(a.name, b.name));
	showGridMenu(
		evt,
		all.map((info) => ({
			title: info.name,
			renderIcon: (el: HTMLElement) => renderConditionIcon(el, info),
			onClick: () => openMassCard(plugin, tracker, info, anchor, at),
		})),
	);
}

/** Cierra la ficha: con `keep`, aplica a los marcados; sin él (Escape), lo descarta. */
export function closeMassConditions(keep = true): void {
	if (!open) return;
	const card = open;
	open = null;
	const active = card.el.doc.activeElement;
	if (keep && active?.instanceOf(HTMLElement) && card.el.contains(active)) active.blur();
	card.cleanup();
	card.el.remove();
	resetEntryDetails(keep);
	if (!keep || !card.selected.size) return;
	const { draft, info, templateId } = card;
	const template = draft.combatants.find((c) => c.id === templateId)?.conditions.find((e) => e.id === info.id);
	if (!template) return;
	for (const id of card.selected) draft.applyConditionLike(id, info, template);
	card.tracker.applyConditionsFrom(draft, card.base);
}

function openMassCard(plugin: StrakesTTRPG, tracker: InitiativeTracker, info: ConditionInfo, anchor: HTMLElement, at: DOMRect): void {
	closeConditionCard();
	closeMassConditions();
	const doc = anchor.doc;
	const win = anchor.win;
	const el = doc.body.createDiv("strakes-cond-card strakes-mass-card");
	watchTyping(el);
	let fillTimer: number | null = null;
	const scheduleFill = () => {
		if (fillTimer !== null) return;
		fillTimer = win.setTimeout(() => {
			fillTimer = null;
			if (open === card) fill();
		}, 0);
	};
	const base = tracker.conditionsSnapshot();
	const draft = tracker.copyForCard(scheduleFill);
	// La plantilla: un combatiente que solo existe en la copia, con la condición, para editar sus datos.
	const template = draft.add({ name: T("massConditions.eachTarget"), initiative: null });
	draft.templateId = template.id;
	draft.addCondition(template.id, info.id, info.maxLevel);
	const card: MassCard = { el, tracker, draft, base, info, templateId: template.id, selected: new Set(), cleanup: () => {} };

	// Se coloca una vez, al abrirla, bajo el botón: la cabecera del tracker se rehace con cada cambio de la copia y el
	// botón de antes ya no está en la página (su posición sería 0, 0: la ficha saltaba a la esquina; arreglado el
	// 2026-11-30). Después se queda donde esté (o donde se arrastre).
	let placed = false;
	const place = () => {
		const width = Math.min(320, win.innerWidth - 16);
		el.setCssStyles({ width: `${width}px` });
		if (placed) return fitInWindow(el);
		placed = true;
		const r = at;
		const left = Math.max(8, Math.min(r.left, win.innerWidth - width - 8));
		el.setCssStyles({ left: `${left}px`, top: `${r.bottom + 6}px` });
		fitInWindow(el);
	};

	const fill = () => {
		const back = holdCard(el);
		el.empty();
		const head = el.createDiv("strakes-cond-card-head");
		renderConditionIcon(head.createSpan(), info);
		head.createSpan({ cls: "strakes-cond-card-title", text: T("massConditions.title", { name: info.name }) });
		makeDraggable(el, head);

		const tpl = draft.combatants.find((c) => c.id === template.id);
		const entry = tpl?.conditions.find((e) => e.id === info.id);
		if (tpl && entry) renderEntryDetails(el, draft, tpl, entry, info, fill, { selfCaster: false });

		// A quién: botones rápidos y la lista (en orden de iniciativa, sin la plantilla).
		const people = draft.combatants.filter((c) => c.id !== template.id);
		const quick = el.createDiv("strakes-mass-quick");
		quick.createSpan({ cls: "strakes-mass-label", text: T("massConditions.applyTo") });
		const pick = (label: string, which: (c: Combatant) => boolean) => {
			const b = quick.createEl("button", { text: label });
			b.dataset.focusKey = `pick:${label}`;
			b.onclick = () => {
				card.selected = new Set(people.filter(which).map((c) => c.id));
				fill();
			};
		};
		pick(T("massConditions.all"), () => true);
		pick(T("massConditions.enemies"), (c) => !c.isPlayer);
		pick(T("massConditions.players"), (c) => c.isPlayer);
		pick(T("massConditions.none"), () => false);

		const list = el.createDiv("strakes-mass-list");
		const currentId = draft.state.currentId;
		for (const c of people) {
			const row = list.createEl("label", { cls: "strakes-mass-row" });
			row.toggleClass("is-hidden", c.hidden);
			const box = row.createEl("input", { type: "checkbox" });
			box.dataset.focusKey = `who:${c.id}`;
			box.checked = card.selected.has(c.id);
			box.addEventListener("change", () => {
				if (box.checked) card.selected.add(c.id);
				else card.selected.delete(c.id);
			});
			renderPortrait(plugin.app, row.createDiv("strakes-mass-thumb"), c);
			nameParts(row.createSpan("strakes-mass-name"), c.name);
			const notes: string[] = [];
			if (c.id === currentId) notes.push(T("massConditions.hasTurn"));
			if (tracker.combatants.find((x) => x.id === c.id)?.conditions.some((e) => e.id === info.id)) notes.push(T("massConditions.alreadyHas"));
			if (notes.length) row.createSpan({ cls: "strakes-mass-note", text: notes.join(" · ") });
		}
		if (!people.length) list.createDiv({ cls: "strakes-cond-card-note", text: T("initiativeView.noCombatantsAddSomeBelow") });
		const hint = el.createDiv({ cls: "strakes-cond-card-hint", text: T("massConditions.hint") });
		setTooltip(hint, T("massConditions.hintTip"));
		place();
		back();
	};

	const onDown = (e: MouseEvent) => {
		const t = e.target as Node;
		// La rejilla de un desplegable (p. ej. el menú de Obsidian) y las sugerencias del Conjuro (1.8, paso 7) no cuentan como «fuera».
		if (!el.contains(t) && !(t as HTMLElement).closest?.(".menu, .suggestion-container")) closeMassConditions();
	};
	// Con las sugerencias del Conjuro abiertas, Escape solo las cierra (revisión del paso 8 de la 1.8).
	const onKey = (e: KeyboardEvent) => {
		if (e.key === "Escape" && !doc.querySelector(".suggestion-container")) closeMassConditions(false);
	};
	doc.addEventListener("mousedown", onDown, true);
	doc.addEventListener("keydown", onKey, true);
	card.cleanup = () => {
		doc.removeEventListener("mousedown", onDown, true);
		doc.removeEventListener("keydown", onKey, true);
		if (fillTimer !== null) win.clearTimeout(fillTimer);
	};
	open = card;
	fill();
}
