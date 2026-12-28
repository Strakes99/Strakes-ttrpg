import { App, Modal, Setting } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { derive } from "../statblock/compute";
import { dialogFooter } from "../ui/modals";
import { defaultChoices, Form, formChange, FormChoices, hpChoices, spentIn } from "./formChange";
import { statblockAt } from "./statblockPicker";
import type { Combatant } from "../types";
import type { InitiativeTracker } from "./tracker";

/**
 * Cambiar el statblock de un combatiente (1.10, paso 12a, punto 7): si ya tenía uno, una ventana pregunta qué pasa con sus
 * PG, sus espacios, sus usos y sus condiciones (`formChange.ts`). Con el primero no pregunta: sus PG, si no tenía.
 */
export async function changeCombatantStatblock(plugin: StrakesTTRPG, tracker: InitiativeTracker, id: string, path: string): Promise<void> {
	const find = () => tracker.combatants.find((x) => x.id === id);
	/** Con unos PG puestos, sus máximos en gris también son suyos: conservarlos los escribe. */
	const filled = (x: Combatant) => (x.hp === null ? x : tracker.withHp(x));
	const start = find();
	if (!start || start.statblock === path) return;
	const { noteUses } = plugin;
	const saved = tracker.isEncounter;
	const form = (p: string | undefined, used: ReadonlyMap<string, number>): Form | null => {
		const sb = p ? statblockAt(plugin, p) : null;
		const hp = sb ? derive(sb).hp : undefined;
		return sb && { sb, used, ...(typeof hp === "number" ? { hp } : {}) };
	};
	// En un encuentro guardado, quien va a tener lo suyo en su nota no guarda nada de eso.
	if (saved) await noteUses.load([{ ...start, statblock: path }]);
	const note = saved ? null : await noteUses.formNote(path, id);
	const c = find();
	if (!c) return;
	const to = form(path, note ?? new Map());
	const list = tracker.combatants.map((x) => (x.id === id ? { ...x, statblock: path, ownUses: undefined } : x));
	const noted = saved && noteUses.inNote(list.find((x) => x.id === id)!, list);
	if (!c.statblock || !to) {
		if (!saved) noteUses.give(id, c.hp !== null ? "hp" : null);
		tracker.changeStatblock(id, path, c.hp === null && !saved && to?.hp !== undefined ? { hp: to.hp, maxHp: to.hp } : {});
		return;
	}
	const apply = (choices: FormChoices) => {
		const now = find();
		if (!now) return;
		const from = form(now.statblock, new Map(Object.entries(now.used ?? {}))) ?? { sb: to.sb, used: new Map<string, number>() };
		const change = formChange(filled(now), from, to, choices);
		if (!saved && choices.hp === "keep" && now.hp !== null && now.maxHp === null) change.maxHp = filled(now).maxHp;
		if (noted) Object.assign(change, { hp: null, maxHp: null, tempHp: null, used: {}, roundUses: [] });
		else if (saved && now.hp === null) {
			// Sin PG puestos siguen sin ponerse: al cargarlo salen los de la nueva forma.
			delete change.hp;
			delete change.maxHp;
		}
		if (note) change.noteBefore = Object.fromEntries(note);
		if (!saved) noteUses.give(id, "all");
		tracker.changeStatblock(id, path, change);
	};
	const from = form(c.statblock, new Map(Object.entries(c.used ?? {}))) ?? { sb: to.sb, used: new Map<string, number>() };
	const choices = defaultChoices(filled(c), to);
	const rows: Row[] = [];
	if (!noted) {
		const hp = hpChoices(filled(c), to);
		const count = (x: { hp: number; max: number | null }) => (x.max !== null && x.max !== x.hp ? `${x.hp}/${x.max}` : String(x.hp));
		const names = { keep: "changeStatblock.hpKeep", new: "changeStatblock.hpNew", saved: "changeStatblock.hpSaved" } as const;
		if (hp.length)
			rows.push({
				name: T("changeStatblock.hp"),
				desc: T("changeStatblock.hpDesc"),
				options: Object.fromEntries(hp.map((x) => [x.value, T(names[x.value], { hp: count(x) })])),
				value: choices.hp,
				set: (v) => (choices.hp = v as FormChoices["hp"]),
			});
		const spent = spentIn(from, to);
		const uses = { keep: T("changeStatblock.usesKeep"), full: T("changeStatblock.usesFull") };
		if (spent.slots) rows.push({ name: T("changeStatblock.slots"), options: uses, value: choices.slots, set: (v) => (choices.slots = v as FormChoices["slots"]) });
		if (spent.uses) rows.push({ name: T("changeStatblock.uses"), desc: T("changeStatblock.usesDesc"), options: uses, value: choices.uses, set: (v) => (choices.uses = v as FormChoices["uses"]) });
	}
	if (c.conditions.length)
		rows.push({
			name: T("changeStatblock.conditions"),
			options: { keep: T("changeStatblock.conditionsKeep"), clear: T("changeStatblock.conditionsClear") },
			value: choices.conditions,
			set: (v) => (choices.conditions = v as FormChoices["conditions"]),
		});
	// Nada que preguntar (en un encuentro sin nada puesto): se cambia.
	if (!rows.length) return apply(choices);
	new ChangeStatblockModal(plugin.app, T("changeStatblock.title", { name: to.sb.name }), rows, () => apply(choices)).open();
}

interface Row {
	name: string;
	desc?: string;
	options: Record<string, string>;
	value: string;
	set: (v: string) => void;
}

class ChangeStatblockModal extends Modal {
	constructor(
		app: App,
		private title: string,
		private rows: Row[],
		private accept: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(this.title);
		for (const r of this.rows) {
			const s = new Setting(this.contentEl).setName(r.name).addDropdown((d) => d.addOptions(r.options).setValue(r.value).onChange(r.set));
			if (r.desc) s.setDesc(r.desc);
		}
		const done = () => {
			this.close();
			this.accept();
		};
		dialogFooter(this, { main: { text: T("changeStatblock.change"), onClick: done } });
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

