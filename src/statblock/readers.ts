/**
 * Leer lo escrito en una nota o en un JSON (1.10, paso 14a: estaban copiadas en cada archivo que las usa). Sin dependencias:
 * también las usan los importadores, que se prueban fuera de Obsidian.
 */
export type Raw = Record<string, unknown>;

export const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
/** Un texto sin espacios alrededor, o un número como texto; lo demás, vacío. */
export const str = (v: unknown): string => rawStr(v).trim();
/** Lo mismo, con sus espacios (los textos de un JSON que se importa). */
export const rawStr = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** Un texto sin espacios alrededor, o undefined si está vacío. */
export const opt = (v: unknown): string | undefined => str(v) || undefined;
/** Una lista de textos; un texto suelto cuenta como lista de uno. */
export const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);
/** Una lista de lo que sea; un valor suelto, de uno; sin nada, vacía. */
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
export const bool = (v: unknown): boolean => v === true || v === "true" || v === "yes";
/** Uno de los valores de `allowed` (sin distinguir mayúsculas), o undefined. */
export const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined => {
	const s = str(v).toLowerCase();
	return (allowed as readonly string[]).includes(s) ? (s as T) : undefined;
};
/** Quita las claves sin valor (para que lo leído no lleve `undefined` sueltos). */
export function clean<T extends object>(o: T): T {
	for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
	return o;
}
