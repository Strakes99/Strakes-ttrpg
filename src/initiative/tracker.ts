import type { Notice } from "obsidian";
import { T } from "../i18n";
import { notify } from "../ui/notify";
import type StrakesTTRPG from "../main";
import { ActiveCondition, allConditions, combatantConditions, concentrationDC, conditionById, ConditionInfo, isDefeatedEnemy } from "./conditions";
import { CasterRef, Combatant, CombatState, ConditionEntry, EntryDuration, EntrySave, Portrait, uid } from "../types";
import { memoryKey, portraitKeys, recalledPortrait, rememberPortrait, splitName } from "./portrait";
import type { FormChange } from "./formChange";
import { setLinks } from "./linkData";
import { damageTraits, isImmuneToCondition, useNames } from "./statblockLink";
import { derive } from "../statblock/compute";
import type { Statblock } from "../statblock/data";

/**
 * Siguiente nombre numerado libre: el mayor número ya usado con la misma base, más uno.
 * Un nombre sin número cuenta como el 1 («Strahd» → «Strahd 2»). Sin distinguir mayúsculas.
 */
export function nextNumberedName(name: string, existing: readonly string[]): string {
	const base = splitName(name).base;
	return `${base} ${Math.max(1, lastNumber(base, existing)) + 1}`;
}

/** El mayor número usado con una base (sin número cuenta como 1); 0 si no hay ninguno. Un grupo nuevo sigue desde ahí. */
export function lastNumber(base: string, existing: readonly string[]): number {
	let max = 0;
	for (const other of existing) {
		const s = splitName(other);
		if (s.base.toLowerCase() === base.toLowerCase()) max = Math.max(max, s.number ? parseInt(s.number, 10) : 1);
	}
	return max;
}

interface RollResult {
	value: number;
	detail: string;
}

/**
 * El campo rápido de PG (1.5.1, paso 5, pedido del desarrollador): «+51» cura, «−36», «-36» o «36» daña (sin signo
 * daña), «T12» o «12T» da PG temporales y «T0» los quita (1.12). La cantidad, un entero mayor que 0. Si no se entiende,
 * `null`.
 */
export function parseQuickHp(input: string): { kind: "heal" | "damage" | "temp"; amount: number } | null {
	const s = input.trim();
	const temp = /^(?:t\s*(\d+)|(\d+)\s*t)$/i.exec(s);
	if (temp) return { kind: "temp", amount: parseInt(temp[1] ?? temp[2], 10) };
	const m = /^([+\-−])?\s*(\d+)$/.exec(s);
	const amount = m ? parseInt(m[2], 10) : 0;
	if (!m || amount <= 0) return null;
	return { kind: m[1] === "+" ? "heal" : "damage", amount };
}

/**
 * Interpreta la iniciativa escrita por el usuario:
 *  - "15"        → 15
 *  - "+3" / "-1" → 1d20 + modificador (desde la 1.12, también «−1», como en los encuentros; Z3)
 *  - "d20+2", "2d6-1" → tirada genérica
 *  - ""          → 1d20
 */
export function parseInitiative(input: string): RollResult | null {
	const s = input.replace(/\s+/g, "").replace("−", "-").toLowerCase();
	if (s === "") return roll(1, 20, 0);
	if (/^\d+$/.test(s)) return { value: parseInt(s, 10), detail: s };
	const mod = s.match(/^([+-]\d+)$/);
	if (mod) return roll(1, 20, parseInt(mod[1], 10));
	const dice = s.match(/^(\d*)d(\d+)([+-]\d+)?$/);
	if (dice) return roll(dice[1] ? parseInt(dice[1], 10) : 1, parseInt(dice[2], 10), dice[3] ? parseInt(dice[3], 10) : 0);
	return null;
}

function roll(count: number, sides: number, modifier: number): RollResult {
	const rolls: number[] = [];
	for (let i = 0; i < Math.min(count, 100); i++) rolls.push(1 + Math.floor(Math.random() * sides));
	const total = rolls.reduce((a, b) => a + b, 0) + modifier;
	const modTxt = modifier ? (modifier > 0 ? ` + ${modifier}` : ` − ${-modifier}`) : "";
	return { value: total, detail: `${count}d${sides} [${rolls.join(", ")}]${modTxt} = ${total}` };
}

/**
 * De dónde lee y dónde guarda un tracker que no es el del combate (1.5, paso 7): el de un **encuentro guardado**
 * abierto en la ventana Encuentros (con su tabla). `editing`: sin avisos de daño (tiradas de salvación,
 * resistencias), sin retrato recordado al añadir (en el encuentro solo se guarda el elegido) y sin copiar los PG
 * a los máximos al añadir (en un encuentro, máximos vacíos = los medios del statblock).
 */
interface CombatStore {
	state(): CombatState;
	save(): void;
	editing?: boolean;
}

/** Lógica del combate. Todos los cambios se guardan y emiten el evento "combat". */
export class InitiativeTracker {
	/** Sin `store`, el combate (`settings.combat`); con él, un encuentro guardado. */
	constructor(
		/** Público para la ficha de la condición (sugerencias y enlace del Conjuro, 1.8, paso 7). */
		readonly plugin: StrakesTTRPG,
		private store: CombatStore | null = null,
	) {
		// La primera copia para deshacer (solo el tracker del combate; el de un encuentro no).
		if (!store) this.history = { undo: [], redo: [], last: this.snapshot() };
	}

	/**
	 * Copia para la ficha de una condición (1.5.1, paso 2, pedido del desarrollador el 2026-11-30: los cambios de la
	 * ficha no se aplican en tiempo real, sino al cerrarla con un clic fuera; Escape los descarta). Sin guardar ni
	 * historial propio; `onChange` tras cada cambio. Se pasan al tracker con `applyConditionsFrom`.
	 */
	copyForCard(onChange: () => void): InitiativeTracker {
		const state = JSON.parse(JSON.stringify(this.state)) as CombatState;
		const copy = new InitiativeTracker(this.plugin, { state: () => state, save: onChange, editing: true });
		copy.statblockOf = this.statblockOf;
		// Los PG en gris cuentan igual que en el combate (*Maltrecho* sale de ellos; 1.12, T2).
		copy.withHp = (c) => this.withHp(c);
		copy.heldNotices = [];
		return copy;
	}

	/**
	 * Avisos retenidos (solo en la copia de la ficha: salen al aplicarla, `applyConditionsFrom`, y no salen si se
	 * descarta; pedido del desarrollador el 2026-11-30). Sin ella, `null`: salen al momento.
	 */
	private heldNotices: Parameters<typeof notify>[] | null = null;

	/** Un aviso del tracker (`notify`), o retenido en la copia de la ficha. */
	private say(...args: Parameters<typeof notify>): void {
		if (this.heldNotices) this.heldNotices.push(args);
		else notify(...args);
	}

	/**
	 * Pasa a este tracker **solo lo que cambió la ficha** en `copy`: por combatiente y por condición, las añadidas,
	 * cambiadas o quitadas respecto a `base` (sus condiciones, en JSON por id, al abrirla). Lo demás se queda como
	 * esté ahora: si mientras tanto pasó un turno (un atajo de teclado no cierra la ficha), no se pierde lo que cambió
	 * (revisión del paso 10: antes se copiaba la lista entera). Un solo paso de deshacer.
	 */
	applyConditionsFrom(copy: InitiativeTracker, base: Map<string, string>): void {
		let any = false;
		for (const c of this.state.combatants) {
			const d = copy.state.combatants.find((x) => x.id === c.id);
			if (!d) continue;
			const before = JSON.parse(base.get(c.id) ?? "[]") as ConditionEntry[];
			const json = (e: ConditionEntry | undefined) => (e ? JSON.stringify(e) : "");
			const ids = new Set([...before.map((e) => e.id), ...d.conditions.map((e) => e.id)]);
			for (const id of ids) {
				const was = before.find((e) => e.id === id);
				const now = d.conditions.find((e) => e.id === id);
				if (json(was) === json(now)) continue;
				const i = c.conditions.findIndex((e) => e.id === id);
				if (!now) {
					if (i >= 0) c.conditions.splice(i, 1);
				} else if (i >= 0) c.conditions[i] = JSON.parse(json(now)) as ConditionEntry;
				else c.conditions.push(JSON.parse(json(now)) as ConditionEntry);
				any = true;
			}
		}
		if (!any) return;
		for (const args of copy.heldNotices ?? []) this.say(...args);
		this.changed();
	}

	/**
	 * Condiciones en masa (1.5.1, paso 8): pone la condición a `cid` (o le sube un nivel, si es acumulable y ya la
	 * tiene) y le copia los datos de `template` (lanzador, duración, salvación y, en una de concentración, el conjuro)
	 * con la API de siempre: así cada uno calcula lo suyo (si su turno en curso cuenta, la Concentración del lanzador…).
	 * A quien ya la tenía se le ponen los datos nuevos (decidido por el desarrollador el 2026-11-30).
	 */
	applyConditionLike(cid: string, info: ConditionInfo, template: ConditionEntry): void {
		this.addCondition(cid, info.id, info.maxLevel);
		const d = template.duration;
		const duration = () =>
			this.setEntryDuration(
				cid,
				info.id,
				!d ? null : d.kind === "rounds" ? { kind: "rounds", rounds: d.rounds } : d.kind === "concentration" ? { kind: "concentration", ...(d.rounds ? { rounds: d.rounds } : {}) } : { kind: d.kind, of: d.of },
			);
		// Con lanzador, primero él (la duración puede depender de él); sin él, primero la duración (si no, quitar el
		// lanzador avisaba de que la duración anterior dependía de él).
		if (template.caster) {
			this.setEntryCaster(cid, info.id, template.caster);
			duration();
		} else {
			duration();
			this.setEntryCaster(cid, info.id, null);
		}
		this.setEntrySave(cid, info.id, template.save ? { ...template.save } : null);
		// Un conjuro vacío no borra el que ya tuviera (borrarlo terminaría lo enlazado a él).
		if (info.rules.concentration && template.focus) this.setFocus(cid, info.id, template.focus);
	}

	/** Las condiciones de cada combatiente, en JSON por id (la `base` de `applyConditionsFrom`). */
	conditionsSnapshot(): Map<string, string> {
		return new Map(this.state.combatants.map((c) => [c.id, JSON.stringify(c.conditions)]));
	}

	/** ¿Es el tracker de un encuentro guardado? */
	get isEncounter(): boolean {
		return this.store !== null;
	}

	/**
	 * El statblock de un combatiente, para los avisos (1.5): inmunidades, daño y usos recuperados. Lo pone
	 * `main.ts` (lee la nota); los tests ponen uno inventado. Sin él, ningún aviso.
	 */
	statblockOf: (c: Combatant) => Statblock | null = () => null;

	/**
	 * El combatiente con los PG que cuentan (1.12, 2c): sin PG actuales, los máximos; sin máximos, los de su statblock (en su
	 * fila salen en gris). Si no le falta nada, no tiene statblock o es de un encuentro guardado, él mismo; si no, una copia.
	 */
	withHp(c: Combatant): Combatant {
		if (this.store?.editing || !c.statblock || (c.hp !== null && c.maxHp !== null)) return c;
		const sb = this.statblockOf(c);
		const own = sb ? derive(sb).hp : undefined;
		if (typeof own !== "number") return c;
		const maxHp = c.maxHp ?? own;
		return { ...c, hp: c.hp ?? maxHp, maxHp };
	}

	/** Al curar o dañar, lo que estaba en gris queda escrito. */
	private writeHp(c: Combatant): void {
		const { hp, maxHp } = this.withHp(c);
		Object.assign(c, { hp, maxHp });
	}

	/** Los que entran en el combate (o cambian de statblock), en orden: dice cuáles son copias (`NoteUses.arrive`, desde `main.ts`). */
	arrive: (list: readonly Combatant[]) => void = () => {};

	/** Al deshacer o rehacer: los combatientes de antes y los de ahora (`NoteUses.stepped`, desde `main.ts`). */
	stepped: (back: boolean, was: readonly Combatant[], now: readonly Combatant[]) => void = () => {};

	// ---------- Deshacer / rehacer todo (2026-11-28; solo el combate, en memoria) ----------

	/**
	 * Copias del combate (`JSON` de combatientes, ronda y turno) antes de cada cambio: `undo()` / `redo()` deshacen
	 * cualquier cosa (daño, condiciones, turnos, altas, quitar enemigos…). Solo en esta sesión; hasta 100 pasos. Los
	 * avisos no se repiten al deshacer. Un encuentro abierto en la ventana Encuentros tiene las suyas
	 * (`EncountersPanel`), con las marcas.
	 */
	private history: { undo: string[]; redo: string[]; last: string } | null = null;
	/** Los avisos de salvación (con sus botones) que esperan respuesta. */
	private saveNotices = new Set<Notice>();
	/** Hay cambios sin apuntar (se apuntan juntos al terminar la acción en curso: `flushHistory`). */
	private historyPending = false;

	private snapshot(): string {
		const s = this.state;
		return JSON.stringify({ combatants: s.combatants, round: s.round, currentId: s.currentId, links: s.links });
	}

	/**
	 * Tras un cambio: lo apunta al terminar la acción en curso (una microtarea), para que **una acción sea un solo paso**
	 * aunque haga varios cambios (añadir «Goblin ×3», superar una salvación que además quita una concentración…;
	 * arreglado en el paso 9, 2026-11-28: antes era un paso por cambio).
	 */
	private commitHistory(): void {
		if (!this.history || this.historyPending) return;
		this.historyPending = true;
		queueMicrotask(() => this.flushHistory());
	}

	/** Apunta ya los cambios pendientes: el estado anterior, si algo cambió desde la última copia. */
	flushHistory(): void {
		this.historyPending = false;
		const h = this.history;
		if (!h) return;
		const now = this.snapshot();
		if (now === h.last) return;
		h.undo.push(h.last);
		if (h.undo.length > 100) h.undo.shift();
		h.redo = [];
		h.last = now;
	}

	/**
	 * Cambia el combate **y todas sus copias de deshacer** igual, sin que cuente como un paso (paso 9, 2026-11-28): lo
	 * que cambia por fuera del tracker (renombrar o mover un statblock o un retrato, eliminar una condición
	 * personalizada). Si no, deshacer devolvería rutas o condiciones que ya no existen. `needle`: un texto que tiene que
	 * estar en una copia para que se toque (p. ej. la ruta). Devuelve si cambió el combate.
	 */
	rewriteHistory(fn: (s: CombatState) => void, needle?: string): boolean {
		this.flushHistory();
		const before = this.snapshot();
		fn(this.state);
		const h = this.history;
		if (h) {
			// Con `needle`, solo las copias que lo contienen (mover una carpeta con muchos statblocks da un renombrado por
			// archivo: sin esto, cada uno releía las 100 copias).
			const each = (json: string) => {
				if (needle !== undefined && !json.includes(needle)) return json;
				const s = JSON.parse(json) as CombatState;
				fn(s);
				return JSON.stringify(s);
			};
			h.last = this.snapshot();
			// Si un paso se queda sin nada que cambiar, fuera: deshacerlo parecería no hacer nada.
			const useful = (json: string, i: number, all: string[]) => json !== (all[i + 1] ?? h.last);
			h.undo = h.undo.map(each).filter(useful);
			h.redo = h.redo.map(each).filter(useful);
		}
		return this.snapshot() !== before;
	}

	/** El combate se leyó otra vez del archivo de ajustes (1.12, punto 46): lo de deshacer era del de antes. */
	reloaded(): void {
		const h = this.history;
		const now = this.snapshot();
		if (!h || h.last === now) return;
		for (const n of this.saveNotices) n.hide();
		this.saveNotices.clear();
		this.history = { undo: [], redo: [], last: now };
	}

	get canUndo(): boolean {
		this.flushHistory();
		return !!this.history?.undo.length;
	}

	get canRedo(): boolean {
		this.flushHistory();
		return !!this.history?.redo.length;
	}

	undo(): void {
		this.step(true);
	}

	redo(): void {
		this.step(false);
	}

	private step(back: boolean): void {
		this.flushHistory();
		const h = this.history;
		const json = h ? (back ? h.undo : h.redo).pop() : undefined;
		if (!h || json === undefined) return;
		// Los avisos de salvación que esperan respuesta son del estado de antes: fuera (paso 9).
		for (const n of this.saveNotices) n.hide();
		this.saveNotices.clear();
		(back ? h.redo : h.undo).push(h.last);
		const snap = JSON.parse(json) as CombatState;
		const s = this.state;
		if (!this.store) this.stepped(back, s.combatants, snap.combatants);
		s.combatants = snap.combatants;
		s.round = snap.round;
		s.currentId = snap.currentId;
		setLinks(s, snap.links);
		h.last = json;
		this.changed();
	}

	get state(): CombatState {
		return this.store ? this.store.state() : this.plugin.settings.combat;
	}

	get combatants(): Combatant[] {
		return this.state.combatants;
	}

	get current(): Combatant | null {
		return this.combatants.find((c) => c.id === this.state.currentId) ?? null;
	}

	/**
	 * Duplica un combatiente como uno nuevo: siguiente número libre del nombre (con Goblin 1…6,
	 * «Goblin 4» da «Goblin 7»), PG completos, la misma iniciativa (queda a su lado; en un encuentro, también su
	 * modificador), la CA escrita y si es PJ/aliado u oculto. Sin condiciones; el retrato es el recordado para ese nombre.
	 */
	duplicate(id: string): Combatant | null {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return null;
		const full = this.withHp(c);
		const hp = full.maxHp ?? full.hp;
		const copy = this.add({
			name: nextNumberedName(c.name, this.combatants.map((x) => x.name)),
			initiative: c.initiative,
			...(c.initiativeMod !== undefined ? { initiativeMod: c.initiativeMod } : {}),
			hp,
			maxHp: c.maxHp,
			...(c.ac !== undefined ? { ac: c.ac } : {}),
			isPlayer: c.isPlayer,
			hidden: c.hidden,
			...(c.statblock ? { statblock: c.statblock } : {}),
			...(c.count ? { count: c.count } : {}),
		});
		return copy;
	}

	add(partial: Partial<Combatant> & { name: string; initiative: number | null }): Combatant {
		const c: Combatant = {
			id: uid(),
			hp: null,
			maxHp: null,
			tempHp: null,
			isPlayer: false,
			hidden: false,
			conditions: [],
			...partial,
		};
		if (c.maxHp === null && c.hp !== null && !this.store?.editing) c.maxHp = c.hp;
		// Retrato: el elegido (y se recuerda) o el último usado; por statblock si lo tiene, si no por nombre.
		if (c.portrait) rememberPortrait(this.plugin, c, c.portrait);
		else if (c.portrait === undefined && !this.store?.editing) c.portrait = recalledPortrait(this.plugin, c);
		// En un encuentro guardado, el retrato no se guarda (1.5.1, paso 3b): sale siempre del recordado.
		if (this.store?.editing) delete c.portrait;
		// Avisos de las automáticas con las que ya entra (p. ej. un PJ a 0 PG: Inconsciente).
		this.followAutoChanges(c, new Map(), true);
		if (!this.store) this.arrive([c]);
		this.combatants.push(c);
		this.sortInPlace();
		this.changed();
		return c;
	}

	update(id: string, patch: Partial<Combatant>, resort = false): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return;
		const oldHp = this.withHp(c).hp;
		const before = this.autoConditions(c);
		Object.assign(c, patch);
		// Bajar los PG a mano también es daño (avisos de tiradas de salvación).
		if ("hp" in patch && oldHp !== null && c.hp !== null && c.hp < oldHp) this.damageSaves(c, oldHp - c.hp);
		// Cambiar los PG (actuales o máximos) es un cambio natural: una automática que termina por eso deja
		// lo suyo y avisa. Cambiar de bando (PJ ↔ enemigo) no «cura» nada: no deja nada ni avisa.
		this.followAutoChanges(c, before, "hp" in patch || "maxHp" in patch);
		this.checkEndings(c);
		if (resort) this.sortInPlace();
		this.changed();
	}

	// ---------- Casillas de su statblock (1.5) ----------

	/**
	 * Marca lo gastado de una casilla del statblock de un combatiente (`key` de `useKey`; 0 = nada). Las
	 * casillas por ronda (`perRound`) se apuntan en `roundUses`, para vaciarlas al empezar su turno
	 * (`expireRoundUses`).
	 */
	setUsed(id: string, key: string, used: number, perRound: boolean): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return;
		const map = { ...(c.used ?? {}) };
		const rounds = new Set(c.roundUses ?? []);
		if (used > 0) {
			map[key] = Math.round(used);
			if (perRound) rounds.add(key);
		} else {
			delete map[key];
			rounds.delete(key);
		}
		if (Object.keys(map).length) c.used = map;
		else delete c.used;
		if (rounds.size) c.roundUses = [...rounds];
		else delete c.roundUses;
		this.changed();
	}

	/**
	 * Al empezar el turno de un combatiente (`toId`): vacía sus casillas por ronda. Es el turno de su dueño,
	 * no el de quien tenía el turno al gastarlas, como en las condiciones (decidido por el desarrollador el
	 * 2026-11-28: son acciones de la criatura, que las recupera al empezar su turno).
	 */
	private expireRoundUses(toId: string): void {
		const c = this.combatants.find((x) => x.id === toId);
		if (!c?.roundUses) return;
		// Aviso de lo que recupera (pedido del desarrollador, 2026-11-28): «Goblin recupera: Parada».
		const sb = this.statblockOf(c);
		const names = sb ? useNames(sb, c.roundUses.filter((k) => (c.used?.[k] ?? 0) > 0)) : [];
		if (names.length) this.say(T("tracker.usesRecovered", { name: c.name, list: names.join(", ") }), 6000);
		for (const key of c.roundUses) if (c.used) delete c.used[key];
		delete c.roundUses;
		if (c.used && !Object.keys(c.used).length) delete c.used;
	}

	/**
	 * Cambia el statblock de un combatiente en pleno combate (1.5; enemigos con dos fases, transformaciones). `change`
	 * (`formChange`; 1.10, paso 12a) dice qué se lleva: los PG, las casillas (sin él, vacías) y si se quitan las condiciones.
	 * Los PG nuevos no son curación: lo que ponía estar a 0 (Inconsciente) se va sin dejar nada (Derribado).
	 */
	changeStatblock(id: string, path: string, change: FormChange = {}): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return;
		const before = this.autoConditions(c);
		c.statblock = path;
		for (const key of ["used", "roundUses", "ownUses", "noteBefore"] as const) delete c[key];
		if (!this.store) this.arrive([c]);
		if (change.used && Object.keys(change.used).length) c.used = { ...change.used };
		if (change.roundUses?.length) c.roundUses = [...change.roundUses];
		if (change.noteBefore && !c.ownUses) c.noteBefore = change.noteBefore;
		if (change.hp !== undefined) c.hp = change.hp;
		if (change.maxHp !== undefined) c.maxHp = change.maxHp;
		if (change.tempHp === null) c.tempHp = null;
		if (change.clearConditions) c.conditions = [];
		this.followAutoChanges(c, before, false);
		this.checkEndings(c);
		this.changed();
	}

	/** Cambia el retrato y lo recuerda (por statblock o nombre; null = quitarlo y olvidarlo). */
	setPortrait(id: string, portrait: Portrait | null): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return;
		const key = memoryKey(this.plugin, c);
		const memory = this.plugin.settings.portraitMemory;
		if (portrait) rememberPortrait(this.plugin, c, portrait);
		else delete memory[key];
		// En un encuentro guardado, solo el recordado (1.5.1, paso 3b: los encuentros no guardan retratos): se guarda en los
		// ajustes (su `changed` no los guarda) y lo siguen los del combate que lo usan (revisión del paso 10).
		if (this.store?.editing) {
			void this.plugin.saveSettings();
			const combat = this.plugin.tracker as InitiativeTracker | undefined;
			if (combat && combat !== this) combat.followPortrait(key);
		} else {
			c.portrait = portrait;
			// Los que ya están en el combate con ese mismo retrato también cambian (1.5.1, paso 3b, pedido del
			// desarrollador el 2026-11-30): los que lo usan por esa clave y no tienen uno más propio (un nombre propio
			// con retrato suyo no cambia al cambiar el de su statblock).
			for (const x of this.combatants) {
				if (x === c) continue;
				const keys = portraitKeys(this.plugin, x);
				const i = keys.indexOf(key);
				if (i < 0 || keys.slice(0, i).some((k) => memory[k])) continue;
				x.portrait = recalledPortrait(this.plugin, x);
			}
		}
		this.changed();
	}

	/** Los del combate que usan el retrato de `key` (sin uno más propio) pasan al recordado (cambiado desde un encuentro). */
	followPortrait(key: string): void {
		const memory = this.plugin.settings.portraitMemory;
		let any = false;
		for (const x of this.combatants) {
			const keys = portraitKeys(this.plugin, x);
			const i = keys.indexOf(key);
			if (i < 0 || keys.slice(0, i).some((k) => memory[k])) continue;
			x.portrait = recalledPortrait(this.plugin, x);
			any = true;
		}
		if (any) this.changed();
	}

	// ---------- Puntos de golpe ----------

	/** Curación: suma PG hasta el máximo (también desde PG negativos). No afecta a los temporales. */
	heal(id: string, amount: number): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c || amount <= 0 || this.withHp(c).hp === null) return;
		const before = this.autoConditions(c);
		this.writeHp(c);
		if (c.hp === null) return;
		c.hp = c.maxHp !== null ? Math.min(c.maxHp, c.hp + amount) : c.hp + amount;
		this.followAutoChanges(c, before, true);
		// Lo que deja una automática al terminar puede acabar con otra («termina si tiene…»).
		this.checkEndings(c);
		this.changed();
	}

	/**
	 * Daño: se gasta primero de los PG temporales y el resto de los PG, que pueden quedar
	 * en negativo. Las condiciones con «aviso al recibir daño» (Concentración) avisan de su
	 * tirada de salvación por el daño total.
	 */
	damage(id: string, amount: number): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c || amount <= 0) return;
		const before = this.autoConditions(c);
		const fromTemp = Math.min(c.tempHp ?? 0, amount);
		if (fromTemp) c.tempHp = (c.tempHp ?? 0) - fromTemp || null;
		const rest = amount - fromTemp;
		if (rest) this.writeHp(c);
		if (rest && c.hp !== null) c.hp = c.hp - rest;
		this.damageSaves(c, amount);
		this.damageReminder(c);
		this.followAutoChanges(c, before, true);
		this.checkEndings(c);
		this.changed();
	}

	/**
	 * Al hacer daño a un combatiente con statblock: un aviso que recuerda sus vulnerabilidades, resistencias e
	 * inmunidades al daño, sin calcular nada (el daño no tiene tipo; §11).
	 */
	private damageReminder(c: Combatant): void {
		if (this.store?.editing) return;
		const sb = this.statblockOf(c);
		if (!sb) return;
		const t = damageTraits(sb);
		const parts = [
			t.vulnerable.length ? T("tracker.vulnerableTo", { list: t.vulnerable.join(", ") }) : "",
			t.resistant.length ? T("tracker.resistantTo", { list: t.resistant.join(", ") }) : "",
			t.immune.length ? T("tracker.immuneTo", { list: t.immune.join(", ") }) : "",
		].filter(Boolean);
		if (parts.length) this.say(`${c.name}: ${parts.join(" · ")}`, 6000);
	}

	// ---------- Automatismos de las condiciones (ver ConditionRules) ----------

	/** Condiciones que el combatiente tiene ahora por sus reglas automáticas (por id). */
	private autoConditions(c: Combatant): Map<string, ActiveCondition> {
		return new Map(combatantConditions(this.withHp(c), this.plugin.settings).filter((a) => a.auto).map((a) => [a.info.id, a]));
	}

	/**
	 * Compara las automáticas de antes y de después de un cambio: avisa de las que se
	 * aplican o terminan (si tienen «avisar»), y las que terminan dejan sus condiciones de
	 * «al terminar, deja» (Inconsciente → Derribado). Con `natural` = false (cambio de bando),
	 * las que terminan no dejan nada ni avisan.
	 */
	private followAutoChanges(c: Combatant, before: Map<string, ActiveCondition>, natural: boolean): void {
		const after = this.autoConditions(c);
		for (const [id, a] of after)
			if (!before.has(id) && a.info.rules.announce)
				this.say(T("tracker.autoConditionChange", { name: c.name, infoName: a.info.name, reason: a.reason ?? "" }), 6000);
		if (!natural) return;
		for (const [id, a] of before) {
			if (after.has(id)) continue;
			const left = this.leave(c, a.info.rules.leaves);
			if (a.info.rules.announce)
				this.say(
					left.length
						? T("tracker.endsStill", { name: c.name, infoName: a.info.name, left: left.join(", ") })
						: T("tracker.ends", { name: c.name, infoName: a.info.name }),
					6000,
				);
		}
	}

	/** Añade a mano las condiciones de «al terminar, deja» que falten. Devuelve sus nombres. */
	private leave(c: Combatant, ids: string[] | undefined): string[] {
		const names: string[] = [];
		for (const id of ids ?? []) {
			const info = conditionById(id, this.plugin.settings);
			if (!info) continue;
			if (!c.conditions.some((e) => e.id === id)) c.conditions.push(info.maxLevel ? { id, level: 1 } : { id });
			names.push(info.name);
		}
		return names;
	}

	/**
	 * Avisos de «tirada de salvación al recibir daño» (Concentración): CD = máx(10, daño/2),
	 * hasta 30. No avisa si la condición va a terminar igualmente (termina a 0 PG y ya está a 0).
	 */
	private damageSaves(c: Combatant, damage: number): void {
		if (this.store?.editing) return;
		for (const a of combatantConditions(this.withHp(c), this.plugin.settings)) {
			const save = a.info.rules.damageSave;
			if (!save) continue;
			if (a.info.rules.endsAtZeroHp && c.hp !== null && c.hp <= 0) continue;
			const dc = concentrationDC(damage);
			this.say(
				T("tracker.takesDamageDcSavingThrow", { name: c.name, damage, ability: save.ability, dc, infoName: a.info.name }),
				8000,
			);
		}
	}

	/**
	 * Condiciones que terminan solas (Concentración): a 0 PG, o si el combatiente tiene
	 * alguna de sus condiciones de «termina si aparece». Al terminar dejan las suyas.
	 */
	private checkEndings(c: Combatant): void {
		for (const e of [...c.conditions]) {
			const info = conditionById(e.id, this.plugin.settings);
			if (!info) continue;
			let reason = "";
			if (info.rules.endsAtZeroHp && c.hp !== null && c.hp <= 0) reason = T("tracker.n0Hp");
			else if (info.rules.endsWith?.length) {
				const ender = combatantConditions(this.withHp(c), this.plugin.settings).find((a) => a.info.id !== info.id && info.rules.endsWith!.includes(a.info.id));
				if (ender) reason = ender.info.name;
			}
			if (!reason) continue;
			c.conditions = c.conditions.filter((x) => x.id !== e.id);
			this.leave(c, info.rules.leaves);
			this.say(T("tracker.loses", { name: c.name, infoName: info.name, reason }), 6000);
		}
	}

	/**
	 * PG temporales: no se acumulan. Los nuevos sustituyen a los que hubiera (aunque sean
	 * menos), y se avisa. 0 = quitarlos.
	 */
	setTempHp(id: string, amount: number): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c || amount < 0) return;
		const prev = c.tempHp ?? 0;
		if (!prev && !amount) return;
		c.tempHp = amount > 0 ? amount : null;
		if (prev > 0 && amount > 0)
			this.say(T("tracker.temporaryHpDoesntStack", { name: c.name, prev, amount }), 6000);
		else if (prev > 0 && amount === 0) this.say(T("tracker.temporaryHpRemoved", { name: c.name, prev }));
		this.changed();
	}

	// ---------- Condiciones ----------

	/**
	 * Añade una condición. Si es acumulable (Agotamiento) y ya la tiene, sube un nivel
	 * (hasta el máximo).
	 */
	addCondition(id: string, condId: string, maxLevel?: number): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return;
		const before = this.autoConditions(c);
		const existing = c.conditions.find((e) => e.id === condId);
		if (existing) {
			if (!maxLevel) return;
			existing.level = Math.min(maxLevel, (existing.level ?? 1) + 1);
		} else {
			c.conditions.push(maxLevel ? { id: condId, level: 1 } : { id: condId });
			// Inmune según su statblock (1.5): se aplica igualmente (casos especiales), con un aviso.
			const sb = this.statblockOf(c);
			const info = conditionById(condId, this.plugin.settings, true);
			if (sb && info && isImmuneToCondition(sb, condId, this.plugin.settings))
				this.say(T("tracker.immuneToCondition", { name: c.name, condition: info.name }), 6000);
		}
		// Subir un nivel puede activar automáticas (Agotamiento 6 → Muerto).
		this.followAutoChanges(c, before, true);
		this.checkEndings(c);
		this.changed();
	}

	/**
	 * Quita una condición (o un nivel, si es acumulable). Al quitarla del todo deja sus
	 * condiciones de «al terminar, deja» (Inconsciente → sigue Derribado).
	 */
	removeCondition(id: string, condId: string, opts: { oneLevel?: boolean } = {}): void {
		const c = this.combatants.find((x) => x.id === id);
		if (!c) return;
		const idx = c.conditions.findIndex((e) => e.id === condId);
		if (idx < 0) return;
		const before = this.autoConditions(c);
		const entry = c.conditions[idx];
		if (opts.oneLevel && (entry.level ?? 1) > 1) {
			entry.level = (entry.level ?? 1) - 1;
		} else {
			c.conditions.splice(idx, 1);
			this.leave(c, conditionById(condId, this.plugin.settings)?.rules.leaves);
		}
		// Bajar un nivel puede terminar automáticas (Muerto por Agotamiento).
		this.followAutoChanges(c, before, true);
		// Lo que deja la condición quitada puede acabar con otra («termina si tiene…»).
		this.checkEndings(c);
		this.changed();
	}

	remove(id: string): void {
		this.removeQuiet(id);
		this.changed();
	}

	/** Quita un combatiente sin guardar ni avisar (si tenía el turno, pasa al siguiente). */
	private removeQuiet(id: string): void {
		const list = this.combatants;
		const idx = list.findIndex((c) => c.id === id);
		if (idx < 0) return;
		if (this.state.currentId === id) {
			const next = list[idx + 1] ?? list[0];
			this.state.currentId = next && next.id !== id ? next.id : null;
		}
		list.splice(idx, 1);
	}

	move(id: string, delta: -1 | 1): void {
		const list = this.combatants;
		const i = list.findIndex((c) => c.id === id);
		const j = i + delta;
		if (i < 0 || j < 0 || j >= list.length) return;
		[list[i], list[j]] = [list[j], list[i]];
		this.changed();
	}

	sort(): void {
		this.sortInPlace();
		this.changed();
	}

	setCurrent(id: string | null): void {
		this.state.currentId = id;
		this.changed();
	}

	/** Ronda (desde 1). En un encuentro guardado, la que se restaura al cargarlo. */
	setRound(round: number): void {
		if (!(round >= 1)) return;
		this.state.round = Math.round(round);
		this.changed();
	}

	/**
	 * Mete combatientes ya hechos (un encuentro guardado, 1.5 paso 7): con `replace`, en lugar de los que hay, y con
	 * la ronda y el turno dados (si no, ronda 1 y sin turno); si no, se añaden. Se ordenan por iniciativa. Sin avisos:
	 * entran tal como se guardaron. Con sus notas y mapas (`links`, 1.12): sustituyen a los del combate o, al añadir, se suman.
	 * Se deshace con ↶, como todo.
	 */
	insert(list: Combatant[], opts: { replace: boolean; round?: number; currentId?: string | null; links?: readonly string[] }): void {
		setLinks(this.state, [...(opts.replace ? [] : this.links), ...(opts.links ?? [])]);
		if (opts.replace) {
			this.state.combatants = [...list];
			this.state.round = opts.round ?? 1;
			this.state.currentId = opts.currentId ?? null;
		} else this.combatants.push(...list);
		if (!this.store) this.arrive(list);
		this.sortInPlace();
		this.changed();
	}

	/** Las notas y los mapas enlazados, por su ruta (1.12). */
	get links(): readonly string[] {
		return this.state.links ?? [];
	}

	addLink(path: string): void {
		if (this.links.includes(path)) return;
		setLinks(this.state, [...this.links, path]);
		this.changed();
	}

	removeLink(path: string): void {
		if (!this.links.includes(path)) return;
		setLinks(this.state, this.links.filter((p) => p !== path));
		this.changed();
	}

	/** Enemigo tachado (con una condición que derrota, p. ej. Muerto): su turno se salta. Los PJ y aliados nunca se saltan. */
	private skipsTurn(c: Combatant): boolean {
		return isDefeatedEnemy(this.withHp(c), this.plugin.settings);
	}

	/**
	 * Siguiente turno, saltando a los enemigos tachados. Al dar la vuelta, sube la ronda. Con el ajuste
	 * `removeDefeated`, después los quita (1.12, paso 2b): al final, para que el turno que termina cuente como siempre.
	 */
	next(): void {
		if (!this.combatants.length) return;
		this.advance();
		if (this.plugin.settings.removeDefeated) this.dropDefeated();
		this.changed();
	}

	/** Quita a los enemigos derrotados (nunca a PJ ni aliados). Si uno tenía el turno, pasa al siguiente que quede. */
	removeDefeated(): void {
		// Como «Siguiente turno»: si se da la vuelta, sube la ronda (1.12, T4).
		const { current } = this;
		if (current && this.skipsTurn(current) && this.combatants.some((c) => !this.skipsTurn(c))) this.advance();
		this.dropDefeated();
		this.changed();
	}

	/** Hay algún enemigo derrotado que quitar. */
	get hasDefeated(): boolean {
		return this.combatants.some((c) => this.skipsTurn(c));
	}

	private dropDefeated(): void {
		for (const c of this.combatants.filter((x) => this.skipsTurn(x))) this.removeQuiet(c.id);
	}

	private advance(): void {
		const list = this.combatants;
		const i = list.findIndex((c) => c.id === this.state.currentId);
		// Sin turno actual: se empieza por el principio (sin contar una vuelta).
		let idx = i < 0 ? -1 : i;
		let rounds = 0;
		for (let step = 0; step < list.length; step++) {
			idx++;
			if (idx >= list.length) {
				idx = 0;
				if (i >= 0) rounds++;
			}
			if (!this.skipsTurn(list[idx])) {
				const from = this.state.currentId;
				this.state.currentId = list[idx].id;
				this.state.round += rounds;
				this.passTurn(i >= 0 ? from : null, list[idx].id, rounds);
				return;
			}
		}
		// Todos son enemigos tachados: avance normal, sin saltar.
		const n = i + 1 >= list.length ? 0 : i + 1;
		const wrapped = i >= 0 && n === 0 ? 1 : 0;
		const from = this.state.currentId;
		this.state.round += wrapped;
		this.state.currentId = list[n].id;
		this.passTurn(i >= 0 ? from : null, list[n].id, wrapped);
	}

	// ---------- Duraciones, lanzador y salvaciones de las condiciones aplicadas ----------

	/** Id del lanzador si es un combatiente (no un texto). */
	private casterId(e: ConditionEntry): string | null {
		return e.caster && "id" in e.caster ? e.caster.id : null;
	}

	/** Nombre del lanzador: el del combatiente o el texto. */
	casterName(e: ConditionEntry): string {
		if (!e.caster) return "";
		if ("text" in e.caster) return e.caster.text;
		return this.combatants.find((x) => x.id === (e.caster as { id: string }).id)?.name ?? T("tracker.noLongerPresent");
	}

	/**
	 * Efectos de pasar el turno con «Siguiente turno»: termina el turno de `fromId` y empieza
	 * el de `toId`; `roundsPassed` = rondas que se han completado. Termina las duraciones que
	 * tocan y avisa de las salvaciones que se repiten.
	 */
	private passTurn(fromId: string | null, toId: string, roundsPassed: number): void {
		this.expireRoundUses(toId);
		// `spellOf`: al terminar por rondas una duración de concentración, el lanzador pierde la concentración.
		const endings: { c: Combatant; id: string; reason: string; spellOf?: string }[] = [];
		const saves: { c: Combatant; e: ConditionEntry; s: EntrySave }[] = [];
		for (const c of this.combatants) {
			for (const e of c.conditions) {
				// Una integrada oculta en los ajustes no cuenta para nada mientras lo esté: ni avanza su
				// duración ni repite salvaciones. Si se vuelve a mostrar, sigue donde estaba.
				if (this.isHiddenCondition(e.id)) continue;
				const d = e.duration;
				if (d && (d.kind !== "concentration" || d.rounds)) {
					const reason = this.tickDuration(c, e, d, fromId, toId, roundsPassed);
					if (reason) {
						const caster = d.kind === "concentration" ? this.casterId(e) : null;
						endings.push({ c, id: e.id, reason, ...(caster ? { spellOf: caster } : {}) });
						continue;
					}
				}
				if (e.save && ((e.save.when === "end" && fromId === c.id) || (e.save.when === "start" && toId === c.id))) saves.push({ c, e, s: e.save });
			}
		}
		for (const x of endings) {
			this.endEntry(x.c, x.id, x.reason);
			// Se acabaron las rondas del conjuro: el lanzador deja de concentrarse (y terminan las demás ligadas).
			const caster = x.spellOf ? this.combatants.find((y) => y.id === x.spellOf) : undefined;
			const conc = caster ? this.concentrationEntry(caster) : null;
			if (caster && conc) this.endEntry(caster, conc.id, T("tracker.spellRoundsEnded"));
		}
		for (const x of saves) if (x.c.conditions.includes(x.e)) this.saveNotice(x.c, x.e, x.s);
	}

	/** ¿Es una integrada que el usuario ocultó en los ajustes? (las ocultas no cuentan para nada) */
	private isHiddenCondition(id: string): boolean {
		return conditionById(id, this.plugin.settings, true)?.hidden === true;
	}

	/** Avanza una duración por turnos o rondas. Devuelve el motivo si termina ahora. */
	private tickDuration(c: Combatant, e: ConditionEntry, d: EntryDuration, fromId: string | null, toId: string, roundsPassed: number): string | null {
		// Por rondas, o la concentración con un máximo de rondas (cuenta igual).
		if (d.kind === "rounds" || d.kind === "concentration") {
			if (!d.rounds) return null;
			const anchorId = d.anchorId ?? null;
			const anchorAlive = anchorId !== null && this.combatants.some((x) => x.id === anchorId);
			const left = d.left ?? d.rounds;
			d.left = anchorAlive ? (toId === anchorId ? left - 1 : left) : roundsPassed > 0 ? left - roundsPassed : left;
			return d.left <= 0 ? T("tracker.rounds", { count: d.rounds }) : null;
		}
		// Si el lanzador ya no está en el combate, la duración pasa a contar con el turno del afectado.
		const caster = this.casterId(e);
		const anchor = d.of === "target" || !caster || !this.combatants.some((x) => x.id === caster) ? c.id : caster;
		const whose = this.combatants.find((x) => x.id === anchor)?.name ?? "";
		if (d.kind === "turn-start") return toId === anchor ? T("tracker.startOfSTurn", { whose }) : null;
		// turn-end: termina al acabar un turno de `anchor` que empezó después de aplicarla.
		if (fromId === anchor && d.armed) return T("tracker.endOfSTurn", { whose });
		if (toId === anchor) d.armed = true;
		return null;
	}

	/** Aviso (fijo hasta pulsarlo) de una salvación que se repite: «Superada» la quita. */
	private saveNotice(c: Combatant, e: ConditionEntry, s: EntrySave): void {
		const info = conditionById(e.id, this.plugin.settings);
		if (!info) return;
		const dc = s.dc ? T("tracker.repeatSaveDc", { dc: s.dc }) : "";
		const frag = createFragment();
		const text = T("tracker.repeatsTheSave", { name: c.name, ability: s.ability, dc, condition: info.name });
		frag.createDiv({ text });
		const buttons = frag.createDiv({ cls: "strakes-notice-buttons" });
		const notice = notify(frag, 0, text);
		this.saveNotices.add(notice);
		const success = buttons.createEl("button", { text: T("tracker.successRemove"), cls: "mod-cta" });
		const fail = buttons.createEl("button", { text: T("tracker.failure") });
		success.onclick = (ev) => {
			ev.stopPropagation();
			notice.hide();
			this.saveNotices.delete(notice);
			// La de ahora: cambiarla desde su ficha o deshacer la sustituye por otra igual.
			const now = () => this.combatants.find((x) => x.id === c.id)?.conditions.find((x) => x.id === e.id);
			const entry = now();
			if (!entry?.save) return;
			const caster = entry.duration?.kind === "concentration" ? this.casterId(entry) : null;
			// En una acumulable, superarla quita un nivel (como el clic derecho), no todos.
			this.removeCondition(c.id, e.id, { oneLevel: !!info.maxLevel });
			if (caster && !now()) this.endUnusedConcentration(caster);
		};
		fail.onclick = (ev) => {
			ev.stopPropagation();
			notice.hide();
			this.saveNotices.delete(notice);
		};
	}

	/**
	 * Tras superar la salvación una condición ligada a la concentración de `casterId`: el conjuro termina para esa
	 * criatura. Si ya no queda **ninguna** condición ligada a esa concentración (era el último objetivo), el
	 * lanzador la pierde; si quedan otros afectados, la mantiene (decidido por el desarrollador el 2026-11-28,
	 * como en las reglas: p. ej. *Hold Person* sobre varios objetivos sigue en los demás).
	 */
	private endUnusedConcentration(casterId: string): void {
		const caster = this.combatants.find((x) => x.id === casterId);
		if (!caster) return;
		const stillLinked = this.combatants.some((x) => x.conditions.some((e) => e.duration?.kind === "concentration" && this.casterId(e) === casterId));
		const conc = this.concentrationEntry(caster);
		if (stillLinked || !conc) return;
		this.endEntry(caster, conc.id, T("tracker.concentrationNoTargets"));
		this.changed();
	}

	/** Termina una condición aplicada (por su duración o su concentración): deja lo suyo y avisa. */
	private endEntry(c: Combatant, condId: string, reason: string): void {
		const entry = c.conditions.find((x) => x.id === condId);
		if (!entry) return;
		const info = conditionById(condId, this.plugin.settings, true);
		const before = this.autoConditions(c);
		// Acumulable con más de un nivel (Agotamiento): baja uno y la duración ya cumplida se
		// quita; los demás niveles siguen. Para quitarlos todos, el DM lo hace a mano.
		if (info?.maxLevel && (entry.level ?? 1) > 1) {
			entry.level = (entry.level ?? 1) - 1;
			delete entry.duration;
			this.followAutoChanges(c, before, true);
			this.checkEndings(c);
			this.say(
				T("tracker.dropsToLevel", { name: c.name, infoName: info.name, level: entry.level, reason }),
				6000,
			);
			return;
		}
		c.conditions = c.conditions.filter((x) => x.id !== condId);
		const left = this.leave(c, info?.rules.leaves);
		this.followAutoChanges(c, before, true);
		this.checkEndings(c);
		const name = info?.name ?? condId;
		this.say(
			left.length
				? T("tracker.endsAndLeaves", { combatant: c.name, condition: name, reason, left: left.join(", ") })
				: T("tracker.endsReason", { combatant: c.name, condition: name, reason }),
			6000,
		);
	}

	/** Condición de concentración que tiene a mano un combatiente (Concentración u otra con `rules.concentration`). */
	concentrationEntry(c: Combatant): ConditionEntry | null {
		return c.conditions.find((e) => conditionById(e.id, this.plugin.settings)?.rules.concentration) ?? null;
	}

	/** La plantilla de las condiciones en masa (solo en su copia): sus condiciones no terminan por los enlaces. */
	templateId: string | null = null;

	/**
	 * Las condiciones con duración «concentración del lanzador» terminan si el lanzador ya
	 * no tiene concentración o se concentra en otro conjuro. Se comprueba en cada cambio.
	 */
	private checkConcentrationLinks(): void {
		for (const c of this.combatants) {
			if (c.id === this.templateId) continue;
			for (const e of [...c.conditions]) {
				const d = e.duration;
				if (d?.kind !== "concentration" || this.isHiddenCondition(e.id)) continue;
				const caster = this.combatants.find((x) => x.id === this.casterId(e));
				const conc = caster ? this.concentrationEntry(caster) : null;
				let reason = "";
				if (!caster) reason = T("tracker.theCasterIsNoLonger");
				else if (!conc) reason = T("tracker.losesConcentration", { name: caster.name });
				else if (d.focus !== undefined && conc.focus !== d.focus) reason = T("tracker.changesSpell", { name: caster.name });
				if (reason) this.endEntry(c, e.id, reason);
			}
		}
	}

	private entry(cid: string, condId: string): { c: Combatant; e: ConditionEntry } | null {
		const c = this.combatants.find((x) => x.id === cid);
		const e = c?.conditions.find((x) => x.id === condId);
		return c && e ? { c, e } : null;
	}

	/** Asigna o quita el lanzador. Si la duración dependía de él y ya no puede, se quita (con aviso). */
	setEntryCaster(cid: string, condId: string, caster: CasterRef | null): void {
		const found = this.entry(cid, condId);
		if (!found) return;
		const { e } = found;
		if (caster) e.caster = caster;
		else delete e.caster;
		const d = e.duration;
		const needsCombatant = d && ((d.kind !== "rounds" && d.kind !== "concentration" && d.of === "caster") || d.kind === "concentration");
		if (needsCombatant && !this.casterId(e)) {
			delete e.duration;
			this.say(T("tracker.theDurationDependedOnThe"));
		} else if (d && d.kind === "concentration") {
			// Si no se puede aplicar la Concentración al lanzador (p. ej. está oculta), se quita
			// solo la duración, como en setEntryDuration (si no, terminaría la condición entera).
			if (!this.linkConcentration(e)) delete e.duration;
		} else if (d && (d.kind === "turn-end" || d.kind === "turn-start") && d.of === "caster") {
			d.armed = false;
		}
		this.changed();
	}

	/**
	 * Asigna o quita la duración. Las de turnos empiezan sin contar el turno en curso; las de
	 * rondas se anclan a quien tiene el turno ahora; la de concentración se liga al lanzador
	 * (si no tiene Concentración, se le aplica y se avisa).
	 */
	setEntryDuration(
		cid: string,
		condId: string,
		duration: { kind: "turn-end" | "turn-start"; of: "target" | "caster" } | { kind: "rounds"; rounds: number } | { kind: "concentration"; rounds?: number } | null,
	): void {
		const found = this.entry(cid, condId);
		if (!found) return;
		const { e } = found;
		if (!duration) delete e.duration;
		else if (duration.kind === "rounds") e.duration = { kind: "rounds", rounds: duration.rounds, left: duration.rounds, anchorId: this.state.currentId };
		else if (duration.kind === "concentration") {
			const rounds = duration.rounds && duration.rounds >= 1 ? Math.round(duration.rounds) : undefined;
			e.duration = rounds ? { kind: "concentration", rounds, left: rounds, anchorId: this.state.currentId } : { kind: "concentration" };
			if (!this.linkConcentration(e)) delete e.duration;
		} else e.duration = { kind: duration.kind, of: duration.of, armed: false };
		this.changed();
	}

	/**
	 * Liga una condición a la concentración de su lanzador: si no tiene, se le aplica la
	 * primera condición de concentración disponible y se avisa. Devuelve false si no se pudo.
	 */
	private linkConcentration(e: ConditionEntry): boolean {
		const caster = this.combatants.find((x) => x.id === this.casterId(e));
		if (!caster || e.duration?.kind !== "concentration") return false;
		let conc = this.concentrationEntry(caster);
		if (!conc) {
			const info = allConditions(this.plugin.settings).find((x) => x.rules.concentration);
			if (!info) {
				this.say(T("tracker.theresNoConcentrationConditionAvailable"));
				return false;
			}
			conc = { id: info.id };
			caster.conditions.push(conc);
			this.say(T("tracker.didntHaveItHasBeen", { name: caster.name, infoName: info.name }), 6000);
		}
		e.duration.focus = conc.focus;
		return true;
	}

	/** Asigna o quita la salvación que se repite. */
	setEntrySave(cid: string, condId: string, save: EntrySave | null): void {
		const found = this.entry(cid, condId);
		if (!found) return;
		if (save) found.e.save = save;
		else delete found.e.save;
		this.changed();
	}

	/**
	 * Conjuro de una concentración. Ponerlo por primera vez no rompe nada (las condiciones ligadas toman ese
	 * nombre); cambiarlo por otro termina las ligadas a la concentración. Con `rename` (la ficha, mientras se
	 * escribe el conjuro por primera vez, aunque se guarde a medias y se corrija; pedido del desarrollador el
	 * 2026-11-28) no es «cambiar de conjuro»: las ligadas toman el nombre nuevo. `follower`: una condición ligada a esta
	 * concentración que toma el conjuro nuevo en lugar de terminar (la del editor de la duración en el que se escribe:
	 * es su conjuro; revisión del paso 8 de la 1.8, porque desde el paso 7 ese campo sale vacío aunque el lanzador ya
	 * se concentre en otro, y escribir uno terminaba la propia condición).
	 */
	setFocus(cid: string, condId: string, focus: string | null, rename = false, follower?: { cid: string; condId: string }): void {
		const found = this.entry(cid, condId);
		if (!found) return;
		const old = found.e.focus;
		const next = focus?.trim() || undefined;
		if (next) found.e.focus = next;
		else delete found.e.focus;
		if ((old === undefined || rename) && next !== undefined)
			for (const other of this.combatants)
				for (const e of other.conditions)
					if (e.duration?.kind === "concentration" && (e.duration.focus === undefined || e.duration.focus === old) && this.casterId(e) === cid) e.duration.focus = next;
		const f = follower ? this.entry(follower.cid, follower.condId)?.e : undefined;
		if (f?.duration?.kind === "concentration" && this.casterId(f) === cid) {
			if (next) f.duration.focus = next;
			else delete f.duration.focus;
		}
		this.changed();
	}

	/** Turno anterior, saltando a los enemigos tachados. Al retroceder la vuelta, baja la ronda. */
	prev(): void {
		const list = this.combatants;
		if (!list.length) return;
		const i = list.findIndex((c) => c.id === this.state.currentId);
		let idx = i < 0 ? 0 : i;
		let rounds = 0;
		for (let step = 0; step < list.length; step++) {
			idx--;
			if (idx < 0) {
				idx = list.length - 1;
				if (i >= 0) rounds++;
			}
			if (!this.skipsTurn(list[idx])) {
				this.state.currentId = list[idx].id;
				this.state.round = Math.max(1, this.state.round - rounds);
				this.changed();
				return;
			}
		}
		// Todos son enemigos tachados: retroceso normal, sin saltar.
		const p = i <= 0 ? list.length - 1 : i - 1;
		if (i === 0 && this.state.round > 1) this.state.round--;
		this.state.currentId = list[p].id;
		this.changed();
	}

	/** Reinicia ronda y turno pero conserva los combatientes. */
	restart(): void {
		this.state.round = 1;
		this.state.currentId = this.combatants[0]?.id ?? null;
		this.changed();
	}

	/** Elimina a todos los enemigos (conserva PJ y aliados). */
	clearMonsters(): void {
		this.state.combatants = this.combatants.filter((c) => c.isPlayer);
		this.state.round = 1;
		this.state.currentId = null;
		this.changed();
	}

	clearAll(): void {
		setLinks(this.state, []);
		this.state.combatants = [];
		this.state.round = 1;
		this.state.currentId = null;
		this.changed();
	}

	private sortInPlace(): void {
		// Orden estable: empates mantienen el orden manual.
		const indexed = this.combatants.map((c, i) => ({ c, i }));
		// Sin iniciativa (en un encuentro guardado, o un PJ que espera su tirada: 1.10, paso 13), al final.
		const v = (c: Combatant) => c.initiative ?? -Infinity;
		indexed.sort((a, b) => (v(a.c) === v(b.c) ? a.i - b.i : v(b.c) - v(a.c)));
		this.state.combatants = indexed.map((x) => x.c);
	}

	private changed(): void {
		// La copia de una ficha (revisión del paso 10): solo rehace la ficha (`store.save`); sin el evento "combat", que
		// redibujaba el tracker, los encuentros, la pantalla de jugadores y los statblocks sin que cambiara nada.
		if (this.heldNotices) {
			this.checkConcentrationLinks();
			this.store?.save();
			return;
		}
		this.checkConcentrationLinks();
		this.commitHistory();
		if (this.store) this.store.save();
		else void this.plugin.saveSettings();
		this.plugin.events.trigger("combat");
	}
}
