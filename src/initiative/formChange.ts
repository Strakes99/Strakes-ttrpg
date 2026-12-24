import type { Statblock } from "../statblock/data";
import { plainTags, spellEntry } from "../statblock/layout";
import type { Recovery } from "../statblock/recovery";
import { isHpKey, isPerRound, savedHp, useKey, UseRef, useRef } from "../statblock/uses";
import type { Combatant } from "../types";

/**
 * Cambiar el statblock de un combatiente (transformaciones, segundas fases; 1.10, paso 12a, punto 7), sin DOM: qué filas
 * tiene la ventana, qué sale marcado y qué se lleva a la nueva forma. Los espacios de conjuro se emparejan por nivel; los
 * demás usos, por el nombre de su entrada, su contador, su conjuro o su dado. Lo que solo tiene la nueva forma se queda
 * como estaba en su nota.
 */

type Uses = ReadonlyMap<string, number>;
export type HpChoice = "keep" | "new" | "saved";
export type UsesChoice = "keep" | "full";

export interface FormChoices {
	hp: HpChoice;
	slots: UsesChoice;
	uses: UsesChoice;
	conditions: "keep" | "clear";
}

/** Una forma: su statblock y lo que tiene gastado (con sus PG, si los guarda en su nota). */
export interface Form {
	sb: Statblock;
	used: Uses;
	/** Los PG de su ficha, si son un número. */
	hp?: number;
}

/** Lo que cambia en el combatiente además del statblock (`InitiativeTracker.changeStatblock`). Lo que no está, no cambia. */
export interface FormChange {
	hp?: number | null;
	maxHp?: number | null;
	/** Solo se quitan (en un encuentro, quien pasa a tenerlos en su nota); al cambiar de forma se conservan. */
	tempHp?: null;
	used?: Record<string, number>;
	roundUses?: string[];
	clearConditions?: boolean;
	/** Cómo estaba la nota de la nueva forma, para deshacer. */
	noteBefore?: Record<string, number>;
}

interface Box {
	key: string;
	/** Con qué casilla de la otra forma se empareja. */
	id: string;
	total: number;
}

const isSlot = (key: string) => useRef(key)?.kind === "level";
const isDeathSave = (key: string) => useRef(key)?.kind === "deathSaves";
const norm = (text: string) => plainTags(text).trim().toLowerCase();

/** Todas las casillas de un statblock. */
function boxesOf(sb: Statblock): Box[] {
	const out: Box[] = [];
	const seen = new Map<string, number>();
	const add = (ref: UseRef, name: string, total: number) => {
		if (total <= 0) return;
		// Dos con el mismo nombre (dos bloques con espacios de nivel 1): en orden.
		const n = (seen.get(name) ?? 0) + 1;
		seen.set(name, n);
		out.push({ key: useKey(ref), id: `${name}#${n}`, total });
	};
	const total = (x: { uses?: number; uses_lair?: number; recovery: Recovery[] }) => (x.uses ? Math.max(x.uses, x.uses_lair ?? 0) : x.recovery.length ? 1 : 0);
	for (const e of sb.entries) {
		const name = `entry|${e.intro ? `intro|${e.kind ?? ""}` : norm(e.name)}`;
		add({ kind: "entry", list: e.list, index: e.index }, name, total(e));
		for (const c of e.counters ?? []) add({ kind: "counter", list: e.list, index: e.index, counter: c.index }, `${name}|counter|${norm(c.name)}`, total(c));
		for (const o of e.options?.items ?? []) add({ kind: "option", list: e.list, index: e.index, option: o.index }, `${name}|option|${norm(o.name)}`, total(o));
	}
	for (const b of sb.spellcasting) {
		add({ kind: "block", block: b.index }, `block|${norm(b.name)}`, total(b));
		for (const p of b.per_day) {
			if (p.will) continue;
			const ref = { kind: "perDay" as const, block: b.index, index: p.index };
			const names = p.spells.map((s) => spellEntry(s).name);
			if (p.each) for (const spell of names) add({ ...ref, spell }, `spell|${norm(spell)}`, total(p));
			else add(ref, `spells|${names.map(norm).sort().join("|")}`, total(p));
		}
		for (const l of b.levels) if (l.level > 0) add({ kind: "level", block: b.index, index: l.index }, `level|${l.level}`, total({ uses: l.slots, recovery: l.recovery }));
	}
	if (sb.pc) {
		for (const c of sb.classes) if (c.hit_die !== undefined) add({ kind: "hitDice", index: c.index }, `die|${c.hit_die}`, c.level ?? 0);
		add({ kind: "inspiration" }, "inspiration", 1);
		for (const failure of [false, true]) add({ kind: "deathSaves", failure }, `death|${failure}`, 3);
	}
	return out;
}

/** Qué hay gastado en alguna de las dos formas: decide si salen las filas de espacios y de usos. */
export function spentIn(from: Form, to: Form): { slots: boolean; uses: boolean } {
	const spent = [from, to].flatMap((f) => boxesOf(f.sb).filter((b) => (f.used.get(b.key) ?? 0) > 0));
	return { slots: spent.some((b) => isSlot(b.key)), uses: spent.some((b) => !isSlot(b.key)) };
}

/** Las opciones de la fila de PG. Sin PG puestos o sin otra cosa que elegir, ninguna. */
export function hpChoices(c: Pick<Combatant, "hp" | "maxHp">, to: Form): { value: HpChoice; hp: number; max: number | null }[] {
	if (c.hp === null) return [];
	const out: { value: HpChoice; hp: number; max: number | null }[] = [{ value: "keep", hp: c.hp, max: c.maxHp }];
	if (to.hp !== undefined) out.push({ value: "new", hp: to.hp, max: to.hp });
	const saved = savedHp(to.used);
	if (saved && saved.current !== null) {
		const max = saved.max ?? to.hp ?? null;
		if (saved.current !== to.hp || max !== to.hp) out.push({ value: "saved", hp: saved.current, max });
	}
	return out.length > 1 ? out : [];
}

/** Lo marcado al abrir: con más de 0 PG, conservar todo; a 0, la nueva forma entera, con las condiciones. */
export function defaultChoices(c: Pick<Combatant, "hp" | "maxHp">, to: Form): FormChoices {
	const down = c.hp !== null && c.hp <= 0 && hpChoices(c, to).some((x) => x.value === "new");
	return { hp: down ? "new" : "keep", slots: down ? "full" : "keep", uses: down ? "full" : "keep", conditions: "keep" };
}

/** Lo que se lleva a la nueva forma. */
export function formChange(c: Pick<Combatant, "hp" | "maxHp">, from: Form, to: Form, choices: FormChoices): FormChange {
	const before = new Map(boxesOf(from.sb).map((b) => [b.id, b]));
	const used = new Map([...to.used].filter(([k]) => !isHpKey(k)));
	const choice = (key: string) => (isSlot(key) ? choices.slots : choices.uses);
	for (const key of [...used.keys()]) if (choice(key) === "full") used.delete(key);
	const hp = hpChoices(c, to).find((x) => x.value === choices.hp);
	for (const b of boxesOf(to.sb)) {
		if (choice(b.key) === "full") continue;
		const old = before.get(b.id);
		// Las salvaciones contra la muerte son de los PG que se tenían: con otros, fuera.
		const fresh = isDeathSave(b.key) && hp !== undefined && hp.value !== "keep";
		if (!old && !fresh) continue;
		const n = fresh || !old ? 0 : Math.min(from.used.get(old.key) ?? 0, b.total);
		if (n > 0) used.set(b.key, n);
		else used.delete(b.key);
	}
	const rounds = [...used.keys()].filter((k) => {
		const ref = useRef(k);
		return ref !== null && isPerRound(to.sb, ref);
	});
	// Sin PG puestos, los guardados en la nota de la nueva forma o los de su ficha.
	const saved = savedHp(to.used);
	const empty = c.hp === null ? { hp: saved?.current ?? to.hp, max: saved?.max ?? to.hp } : undefined;
	const next = empty ?? (hp && hp.value !== "keep" ? hp : undefined);
	return {
		...(next?.hp !== undefined ? { hp: next.hp, maxHp: next.max ?? next.hp } : {}),
		used: Object.fromEntries(used),
		roundUses: rounds,
		clearConditions: choices.conditions === "clear",
	};
}

