import { Notice } from "obsidian";
import type StrakesTTRPG from "../main";

/**
 * Los avisos del plugin (2026-11-28, pedido del desarrollador: a veces desaparecían demasiado rápido). Todos pasan
 * por `notify`, que:
 * - les da la duración del ajuste «Duración de los avisos» (`noticeDuration`, en segundos; 0 = hasta hacer clic).
 *   Obsidian no tiene un ajuste propio: la duración la elige quien crea el aviso. Uno que pide más tiempo (las
 *   tiradas, 6 s) no baja de lo que pide; uno que pide 0 (las salvaciones con sus botones) se queda siempre;
 * - los guarda en el **historial** (los 25 últimos, solo en memoria), que se ve en una ficha flotante desde el botón
 *   de la campana del tracker (`showNoticeHistory`, en `links/linkPopover.ts`).
 */

export interface NoticeEntry {
	text: string;
	/** Cuándo salió (`Date.now()`). */
	time: number;
	/** La ronda del combate, si había uno en marcha (alguien con el turno). */
	round: number | null;
}

/** Cuántos avisos guarda el historial. */
export const NOTICE_HISTORY_LIMIT = 25;

let plugin: StrakesTTRPG | null = null;
const history: NoticeEntry[] = [];

/** Lo llama `main.ts` al cargar el plugin (sin él, p. ej. en los tests: 5 s y sin evento). */
export function initNotify(p: StrakesTTRPG | null): void {
	plugin = p;
	history.length = 0;
}

/** El historial, el más nuevo primero. */
export function noticeHistory(): readonly NoticeEntry[] {
	return history;
}

/** La duración de un aviso (ms): la del ajuste, o la que pide si es más larga; 0 (pedido o en el ajuste) = hasta hacer clic. */
export function noticeMs(requested?: number): number {
	const seconds = plugin?.settings.noticeDuration ?? 5;
	return requested === 0 || seconds <= 0 ? 0 : Math.max(seconds * 1000, requested ?? 0);
}

/**
 * Muestra un aviso del plugin. `duration` (ms): lo que pide quien lo crea (0 = hasta hacer clic, siempre). `text`:
 * lo que se guarda en el historial, si no es el propio mensaje (p. ej. un aviso con botones); `false`, nada (un aviso
 * de progreso, que se va cambiando).
 */
export function notify(message: string | DocumentFragment, duration?: number, text?: string | false): Notice {
	const notice = new Notice(message, noticeMs(duration));
	if (text === false) return notice;
	const saved = (text ?? (typeof message === "string" ? message : (message.textContent ?? ""))).trim();
	if (saved) {
		const combat = plugin?.settings.combat;
		history.unshift({ text: saved, time: Date.now(), round: combat?.currentId ? combat.round : null });
		if (history.length > NOTICE_HISTORY_LIMIT) history.length = NOTICE_HISTORY_LIMIT;
		plugin?.events.trigger("notices");
	}
	return notice;
}
