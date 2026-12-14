/**
 * La recuperación de los usos (1.10, paso 7b; maqueta 11.4): una lista de condiciones, `recovery`, en lugar del periodo
 * (`uses_per`) y la recarga (`recharge`) de antes. Cada condición es una palabra o un número:
 *
 * - `day`, `round`: al día, por ronda (todos los usos);
 * - `short`, `short_half`, `short_one` y `long`, `long_half`, `long_one`: tras un descanso corto o largo, todos, la mitad
 *   o 1 uso;
 * - `2` a `6`: la recarga de dado («Recarga 5–6»);
 * - `will`: «A voluntad» (solo en las listas de conjuros; va sola).
 *
 * Sin condiciones, no se recupera. Una nota de antes se entiende igual que antes (`migrateRow`), y la 1.10 pasa las de la
 * bóveda una vez al arrancar (`migrateRecovery`, `main.ts`).
 */

export type RecoveryRest = "day" | "round" | "short" | "long";
export type RecoveryAmount = "all" | "half" | "one";
export type Recovery = { rest: RecoveryRest; amount: RecoveryAmount } | { dice: number };

/** Las palabras de las condiciones, en el orden del formulario. */
export const RECOVERY_WORDS = ["day", "round", "short", "short_half", "short_one", "long", "long_half", "long_one"] as const;
export type RecoveryWord = (typeof RECOVERY_WORDS)[number];
/** Las recargas de dado, en el orden del formulario. */
export const RECOVERY_DICE = [6, 5, 4, 3, 2] as const;

/** Una condición escrita en la nota (o undefined si no lo es). */
export function readCondition(v: unknown): Recovery | undefined {
	const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d\s*$/.test(v) ? Number(v) : undefined;
	if (n !== undefined) return n >= 2 && n <= 6 ? { dice: n } : undefined;
	if (typeof v !== "string") return undefined;
	const w = v.trim().toLowerCase();
	if (!(RECOVERY_WORDS as readonly string[]).includes(w)) return undefined;
	const [rest, amount] = w.split("_") as [RecoveryRest, "half" | "one" | undefined];
	return { rest, amount: amount ?? "all" };
}

/** La palabra (o el número) de una condición, para la nota y el formulario. */
export function conditionValue(r: Recovery): RecoveryWord | number {
	if ("dice" in r) return r.dice;
	return (r.amount === "all" ? r.rest : `${r.rest}_${r.amount}`) as RecoveryWord;
}

/** El tipo de una condición, para no repetirlo: cada descanso o periodo una vez, una recarga de dado. */
export const conditionKind = (r: Recovery): string => ("dice" in r ? "dice" : r.rest);

/**
 * La lista de una fila de la nota: sus condiciones (sin repetir tipo: manda la primera) y si es «A voluntad». Un valor
 * suelto cuenta como lista de uno.
 */
export function readRecovery(v: unknown): { recovery: Recovery[]; will: boolean } {
	const items = Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v];
	if (items.some((x) => typeof x === "string" && x.trim().toLowerCase() === "will")) return { recovery: [], will: true };
	const out: Recovery[] = [];
	for (const x of items) {
		const r = readCondition(x);
		if (r && !out.some((y) => conditionKind(y) === conditionKind(r))) out.push(r);
	}
	return { recovery: out, will: false };
}

/** Qué fila es, para lo que valía por defecto antes: los niveles de conjuro, tras un descanso largo; lo demás, al día. */
export type RowKind = "entry" | "block" | "list" | "level";

const OLD_PERS = ["day", "short", "long", "round"];
const OLD_RECHARGES = ["short", "long", "short_one", "short_half"];

const positive = (v: unknown): boolean => {
	const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
	return Number.isFinite(n) && n > 0;
};

/** ¿Tiene la fila el formato de antes (`uses_per` o `recharge`)? */
export const hasOldRecovery = (o: Record<string, unknown>): boolean => "uses_per" in o || "recharge" in o;

/**
 * Pasa una fila al formato nuevo (la cambia; devuelve si cambió). Con `uses_per` o `recharge`: el periodo escrito o, si
 * no lo hay y la fila tiene usos (los espacios de un nivel; una lista sin usos ni recarga tenía uno), el de por defecto de
 * antes; detrás, la recarga (`short_or_long` → `short` y `long`). Con `defaults` (la migración de la bóveda), también una
 * fila con usos y sin nada, que antes era al día (o por descanso largo). Lo que ya tenga `recovery` se queda (y pierde lo
 * de antes).
 */
export function migrateRow(o: Record<string, unknown>, kind: RowKind, defaults = false): boolean {
	const old = hasOldRecovery(o);
	if ("recovery" in o) {
		delete o.uses_per;
		delete o.recharge;
		return old;
	}
	if (!old && !defaults) return false;
	const per = typeof o.uses_per === "string" ? o.uses_per.trim().toLowerCase() : undefined;
	const recharge = o.recharge;
	const out: (string | number)[] = [];
	if (per === "will") out.push("will");
	else {
		const hasUses = positive(kind === "level" ? o.slots : o.uses) || (kind === "list" && !positive(o.uses) && (recharge === undefined || recharge === null || recharge === ""));
		if (hasUses) out.push(per && OLD_PERS.includes(per) ? per : kind === "level" ? "long" : "day");
		const n = typeof recharge === "number" ? recharge : typeof recharge === "string" && /^\s*\d\s*$/.test(recharge) ? Number(recharge) : undefined;
		if (n !== undefined) {
			if (n >= 1 && n <= 6) out.push(Math.max(2, Math.round(n)));
		} else if (typeof recharge === "string") {
			const r = recharge.trim().toLowerCase();
			if (r === "short_or_long") out.push("short", "long");
			else if (OLD_RECHARGES.includes(r)) out.push(r);
		}
	}
	// Sin repetir el tipo (un periodo largo y una recarga larga son lo mismo; «todos» manda sobre una parte).
	const kept: (string | number)[] = [];
	for (const v of out) {
		const r = v === "will" ? undefined : readCondition(v);
		if (v === "will" || (r && !kept.some((k) => k !== "will" && conditionKind(readCondition(k) as Recovery) === conditionKind(r)))) kept.push(v);
	}
	// En el sitio del campo de antes (o tras los usos), para que la nota se siga leyendo en el mismo orden.
	const keys = Object.keys(o);
	let at = keys.findIndex((k) => k === "uses_per" || k === "recharge");
	if (at < 0) {
		const last = Math.max(...["uses", "slots", "uses_lair", "each"].map((k) => keys.indexOf(k)));
		at = last < 0 ? -1 : last + 1;
	}
	delete o.uses_per;
	delete o.recharge;
	if (kept.length) {
		o.recovery = kept;
		if (at >= 0)
			for (const k of keys.slice(at)) {
				if (!(k in o) || k === "recovery") continue;
				const v = o[k];
				delete o[k];
				o[k] = v;
			}
	}
	return old || kept.length > 0;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const asList = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : isRecord(v) ? [v] : []).filter(isRecord);

/** Las listas de entradas de antes de la 1.6 (una por sección), que también pueden tener usos. */
const OLD_ENTRY_LISTS = ["traits", "actions", "bonus_actions", "reactions", "legendary_actions", "lair_actions", "mythic_actions"];

/**
 * Pasa al formato nuevo todas las filas de usos de las propiedades de un statblock (las cambia; devuelve si cambió
 * algo): entradas y sus contadores, bloques de conjuros, sus listas y sus niveles. `defaults`: ver `migrateRow`.
 */
export function migrateRecovery(fm: Record<string, unknown>, defaults = false): boolean {
	let changed = false;
	const row = (o: Record<string, unknown>, kind: RowKind) => {
		if (migrateRow(o, kind, defaults)) changed = true;
	};
	for (const key of ["entries", ...OLD_ENTRY_LISTS])
		for (const e of asList(fm[key])) {
			row(e, "entry");
			for (const c of asList(e.counters)) row(c, "entry");
		}
	for (const b of asList(fm.spellcasting)) {
		row(b, "block");
		for (const p of asList(b.per_day)) row(p, "list");
		for (const l of asList(b.levels)) row(l, "level");
	}
	return changed;
}
