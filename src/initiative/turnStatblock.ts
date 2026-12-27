import { Component, debounce, setIcon, setTooltip, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { Combatant } from "../types";
import { fitInWindow, makeDraggable } from "../ui/draggable";
import { isSpell, SPELL_NOTES_MS } from "../spells/data";
import { combatantStatblockSource, drawCombatantStatblock, readCombatantStatblock } from "./combatantStatblock";
import { columnsButton, pinCombatantStatblock, statblockHeightHandle } from "../links/linkPopover";
import { noteLook, popoverFit } from "../links/popoverColumns";
import { followNoteLinks } from "../links/noteLinks";
import { fitPreviewWidth } from "../statblock/previewWidth";
import { resizeObserverFor } from "../ui/dom";
import { LiveBlock } from "../statblock/blockRender";

/**
 * Statblock del turno (1.5, paso 5; decidido por el desarrollador el 2026-11-27):
 * - con el tracker en una **ventana aparte** (clic derecho en su pestaña → «Mover a una ventana nueva»), un
 *   **panel a la izquierda** del tracker (`panel`);
 * - en la **ventana principal**, con el botón de pergamino de su cabecera (`turnStatblockFloat`), una
 *   **ficha flotante** junto al tracker, que se arrastra desde su cabecera (`float`).
 *
 * Muestra el statblock del combatiente del turno, con sus casillas, y cambia al pasar el turno. La
 * **chincheta** lo saca a una ficha flotante aparte, ya fijada, y el statblock del turno **sigue cambiando**
 * (pedido del desarrollador, 2026-11-28; primero la chincheta congelaba el del turno). En el turno de un
 * combatiente sin statblock (un PJ), el panel dice cómo elegirle uno (1.10, paso 11c.3b, V12) y la flotante se oculta. Con
 * las columnas de su nota, si hay sitio (D9). Al editar la nota, se vuelve a dibujar (V5).
 *
 * La flotante (pedidos del 2026-11-28): al fijarla, la ficha flotante fijada sale **en su mismo sitio** y la
 * flotante se oculta hasta el siguiente turno (parece la misma ventana que se queda); su × también la cierra
 * **solo hasta el siguiente turno** (se apaga con el botón de la cabecera del tracker); y tiene el botón de
 * dos columnas de las fichas flotantes (por statblock, `popoverColumns`).
 *
 * El panel (2026-11-28) tiene un botón de columnas con tres estados, que se recuerda por statblock
 * (`panelColumns`): **por preset** (sin entrada: las del statblock o su preset), **una** o **dos**. El ancho es el que
 * tendría en su nota, con las columnas que quepan (2026-12-24; `fitPreviewWidth`, como las vistas previas).
 */
export type TurnStatblockMode = "panel" | "float" | "off";

export class TurnStatblock {
	/** Lo último dibujado (modo, combatiente, statblock, casillas…): sin cambios, no se vuelve a dibujar. */
	private lastKey: string | null = null;
	/**
	 * Lo que se mira antes de leer la nota (1.10, paso 11c.8a, L1): el combatiente, su statblock, sus casillas y las
	 * columnas. Con lo mismo y sin `stale` (los ajustes, la nota o un conjuro cambiaron), no se lee ni se maqueta nada:
	 * antes, cada cambio del tracker (PG, turnos, iniciativas) leía la nota y maquetaba la hoja entera para compararla.
	 */
	private cheapKey: string | null = null;
	private stale = true;
	/**
	 * La hoja, en un `LiveBlock`, como en las fichas flotantes (W9, paso 11c.8c): con el mismo combatiente, modo y columnas
	 * (`headKey`) solo se redibuja ella y cambia de una vez; antes se vaciaba el panel y podía dar un salto.
	 */
	private live: LiveBlock | null = null;
	private headKey: string | null = null;
	private float: HTMLElement | null = null;
	private floatMoved = false;
	/** Combatiente cuyo turno tiene la flotante cerrada (al fijarla o con su ×); al cambiar el turno, vuelve. */
	private hiddenFor: string | null = null;
	/** La nota del statblock dibujado (para el ancho de la flotante). */
	private file: TFile | null = null;
	/** Si lo que se ve depende de las notas de los conjuros (una tabla de la plantilla). */
	private readsSpells = false;
	/** Si se ven sus PG actuales y temporales (1.10, paso 12a): entonces, también se mira si cambian. */
	private readsHp = false;
	/** El cuerpo dibujado y de quién es: al redibujar el mismo statblock, se queda a la misma altura. */
	private body: { el: HTMLElement; of: string } | null = null;
	/** En el panel: las columnas y el «Ancho de columna» de su plantilla. */
	private fit: Parameters<typeof fitPreviewWidth>[2] | null = null;
	private fitOff: (() => void) | null = null;
	private last: { mode: TurnStatblockMode; panel: HTMLElement; tracker: HTMLElement } | null = null;

	constructor(
		private plugin: StrakesTTRPG,
		private owner: Component,
	) {
		// Al cambiar su nota, o la de un conjuro si la plantilla saca datos de ellas (V5).
		const spellChanged = debounce(() => this.refresh(), SPELL_NOTES_MS, true);
		owner.register(() => spellChanged.cancel());
		owner.registerEvent(
			plugin.app.metadataCache.on("changed", (file, _data, cache) => {
				if (file.path === this.target()?.statblock) this.refresh();
				else if (this.readsSpells && isSpell(cache.frontmatter)) spellChanged();
			}),
		);
		// Los ajustes (plantillas, catálogos): el tracker vuelve a dibujar después, con su propio aviso.
		owner.registerEvent(plugin.events.on("settings", () => (this.stale = true)));
		// La flotante, con las columnas que caben en la ventana: una vez, al terminar de cambiar el tamaño (L3).
		owner.registerDomEvent(
			window,
			"resize",
			debounce(
				() => {
					if (this.last?.mode !== "float") return;
					this.refresh();
					if (this.float && !this.float.hasClass("is-empty")) this.placeFloat(this.last.tracker);
				},
				150,
				true,
			),
		);
		// Con otro tamaño de letra caben otras columnas.
		owner.registerEvent(plugin.app.workspace.on("css-change", () => this.refresh()));
	}

	/** Vuelve a leer la nota y a maquetar (si sale lo mismo, no se dibuja). */
	private refresh(): void {
		this.stale = true;
		this.again();
	}

	/** Como la última vez (si no hay nada nuevo, no se vuelve a dibujar). */
	private again(): void {
		if (this.last) this.update(this.last.mode, this.last.panel, this.last.tracker);
	}

	/** El combatiente del turno. */
	private target(): Combatant | null {
		const combat = this.plugin.settings.combat;
		return combat.combatants.find((c) => c.id === combat.currentId) ?? null;
	}

	/** Dibuja según el modo (`panel`: en `panel`; `float`: la flotante, junto a `tracker`; `off`: nada). */
	update(mode: TurnStatblockMode, panel: HTMLElement, tracker: HTMLElement): void {
		this.last = { mode, panel, tracker };
		if (mode !== "float") this.closeFloat();
		const c = mode === "off" ? null : this.target();
		if (this.hiddenFor && this.hiddenFor !== c?.id) this.hiddenFor = null;
		const src = c ? combatantStatblockSource(this.plugin, c) : null;
		const path = src?.file.path ?? "";
		const cheap = JSON.stringify([mode, c?.id, c?.name, path, c?.used ?? null, this.readsHp && c ? [c.hp, c.tempHp, c.maxHp] : null, this.hiddenFor, mode === "panel" ? (this.plugin.settings.panelColumns[path] ?? null) : tracker.win.innerWidth]);
		if (cheap === this.cheapKey && !this.stale) return;
		this.cheapKey = cheap;
		this.stale = false;
		const view = c && src ? readCombatantStatblock(this.plugin, c, src) : null;
		this.file = src?.file ?? null;
		this.readsSpells = view?.readsSpells ?? false;
		this.readsHp = view?.readsHp ?? false;
		const columns = !view ? 1 : mode === "panel" ? (this.plugin.settings.panelColumns[path] ?? view.columns) : popoverFit(this.plugin, view.file, tracker).columns;
		this.fit = null;
		if (view && mode === "panel") {
			const { columnWidth } = noteLook(this.plugin, view.file);
			this.fit = { columns, ...(columnWidth !== undefined ? { columnWidth } : {}) };
		}
		const key = JSON.stringify([mode, c?.id, c?.name, path, view?.layout, this.hiddenFor, columns]);
		if (key === this.lastKey) return this.fitPanel();
		this.lastKey = key;
		if (mode === "off") {
			this.dropLive();
			panel.empty();
			return;
		}
		const host = mode === "panel" ? panel : this.ensureFloat(tracker);
		const hidden = mode === "float" && this.hiddenFor !== null;
		const headKey = JSON.stringify([mode, c?.id, c?.name, path, hidden, columns, !!view]);
		if (c && view && !hidden && this.live && headKey === this.headKey && this.body?.el.parentElement === host) {
			void this.live.update(key, async (h, component) => void (await drawCombatantStatblock(this.plugin, h, c, view, component, columns))).then(() => {
				this.fitPanel();
				if (mode === "float") this.placeFloat(tracker);
			});
			return;
		}
		this.dropLive();
		this.headKey = headKey;
		const of = JSON.stringify([mode, c?.id, path]);
		const scrolled = this.body?.of === of ? this.body.el.scrollTop : 0;
		this.body = null;
		host.empty();
		host.toggleClass("is-empty", !view || hidden);
		if (c && !view && mode === "panel") panel.createDiv({ cls: "strakes-statblock-empty", text: T("initiativeView.turnStatblockNone") });
		if (!c || !src || !view || hidden) return;

		const head = host.createDiv(mode === "panel" ? "strakes-turn-sb-head" : "strakes-link-popover-head strakes-turn-sb-head");
		head.createDiv({ cls: "strakes-turn-sb-title", text: c.name });
		const pin = head.createEl("button", { cls: "clickable-icon" });
		setIcon(pin, "pin");
		setTooltip(pin, T("initiativeView.turnStatblockPin"));
		pin.addEventListener("click", () => {
			if (mode !== "float") return pinCombatantStatblock(this.plugin, pin, c.id);
			// La fijada, en el sitio de la flotante; la flotante, cerrada hasta el siguiente turno.
			const r = host.getBoundingClientRect();
			pinCombatantStatblock(this.plugin, pin, c.id, { left: r.left, top: r.top });
			this.hideUntilNextTurn(c.id);
		});
		if (mode === "float") {
			columnsButton(this.plugin, head, null, src.file);
		}
		else this.panelColumnsButton(head, path);
		const open = head.createEl("button", { cls: "clickable-icon" });
		setIcon(open, "file-text");
		setTooltip(open, T("links.openNote"));
		open.addEventListener("click", () => void this.plugin.app.workspace.getLeaf("tab").openFile(src.file));
		if (mode === "float") {
			const close = head.createEl("button", { cls: "clickable-icon" });
			setIcon(close, "x");
			setTooltip(close, T("initiativeView.turnStatblockCloseForTurn"));
			close.addEventListener("click", () => this.hideUntilNextTurn(c.id));
			makeDraggable(host, head, { onStart: () => (this.floatMoved = true) });
		}
		// Con el formato de una nota de Obsidian (`markdown-rendered`; V4).
		const body = host.createDiv(`${mode === "panel" ? "" : "strakes-link-popover-body "}strakes-turn-sb-body markdown-rendered`);
		followNoteLinks(this.plugin.app, body, () => path ?? "");
		this.body = { el: body, of };
		if (mode === "float") this.floatHeight(host);
		else {
			const observer = resizeObserverFor(body, () => this.fitPanel());
			observer.observe(body);
			this.fitOff = () => observer.disconnect();
		}
		const live = (this.live = this.owner.addChild(new LiveBlock(body)));
		void live.update(key, async (h, component) => void (await drawCombatantStatblock(this.plugin, h, c, view, component, columns))).then(() => {
			this.fitPanel();
			if (scrolled) body.scrollTop = scrolled;
			if (mode === "float") this.placeFloat(tracker);
		});
	}

	/** El ancho de la hoja en el panel: el de su nota. */
	private fitPanel(): void {
		const body = this.body?.el;
		const el = body?.querySelector<HTMLElement>(".strakes-statblock");
		if (body && el && this.fit) fitPreviewWidth(el, body.clientWidth, this.fit, "note");
	}

	/**
	 * Botón de columnas del panel, con tres estados que se recuerdan por statblock: por preset → una → dos →
	 * por preset. El icono y el texto dicen el estado actual.
	 */
	private panelColumnsButton(head: HTMLElement, path: string): void {
		const map = this.plugin.settings.panelColumns;
		const now: 1 | 2 | "preset" = path in map ? map[path] : "preset";
		const b = head.createEl("button", { cls: "clickable-icon" });
		setIcon(b, now === 1 ? "rectangle-vertical" : now === 2 ? "columns-2" : "layout-template");
		setTooltip(b, now === 1 ? T("initiativeView.panelColumnsOne") : now === 2 ? T("initiativeView.panelColumnsTwo") : T("initiativeView.panelColumnsPreset"));
		b.addEventListener("click", () => {
			if (now === "preset") map[path] = 1;
			else if (now === 1) map[path] = 2;
			else delete map[path];
			void this.plugin.saveSettings();
			this.plugin.events.trigger("settings");
		});
	}

	/** Cierra la flotante hasta que cambie el turno (sin apagarla). */
	private hideUntilNextTurn(id: string): void {
		this.hiddenFor = id;
		this.lastKey = null;
		this.refresh();
	}

	/** Enciende o apaga la ficha flotante (ajuste guardado; el tracker vuelve a dibujar). */
	async setFloat(on: boolean): Promise<void> {
		this.plugin.settings.turnStatblockFloat = on;
		await this.plugin.saveSettings();
		this.plugin.events.trigger("settings");
	}

	private ensureFloat(tracker: HTMLElement): HTMLElement {
		if (this.float) return this.float;
		this.float = tracker.doc.body.createDiv("strakes-link-popover strakes-turn-float");
		this.floatMoved = false;
		return this.float;
	}

	/** La altura de la flotante (la de las fichas flotantes de statblock), con su borde para cambiarla; tras cada `empty()`. */
	private floatHeight(host: HTMLElement): void {
		this.floatHeightOff?.();
		this.floatHeightOff = statblockHeightHandle(this.plugin, host);
	}
	private floatHeightOff: (() => void) | null = null;

	/** A la izquierda del tracker, arriba (o donde quepa); ya movida a mano, se queda donde está (solo cambia su ancho). */
	private placeFloat(tracker: HTMLElement): void {
		const el = this.float;
		if (!el) return;
		const win = el.win;
		if (!this.file) return;
		const { width } = popoverFit(this.plugin, this.file, el);
		el.setCssStyles({ width: `${width}px` });
		if (this.floatMoved) return;
		const r = tracker.getBoundingClientRect();
		const left = r.left - width - 8 >= 8 ? r.left - width - 8 : Math.max(8, Math.min(r.left, win.innerWidth - width - 8));
		el.setCssStyles({ width: `${width}px`, left: `${left}px`, top: `${Math.max(8, r.top)}px` });
		fitInWindow(el);
	}

	/** Suelta la hoja dibujada (lo siguiente se dibuja entero). */
	private dropLive(): void {
		if (this.live) this.owner.removeChild(this.live);
		this.live = null;
		this.headKey = null;
		this.fitOff?.();
		this.fitOff = null;
	}

	private closeFloat(): void {
		// La hoja de la flotante se va con ella (la del panel, no).
		if (this.float) this.dropLive();
		this.floatHeightOff?.();
		this.floatHeightOff = null;
		this.float?.remove();
		this.float = null;
	}

	/** Al cerrar el tracker. */
	destroy(): void {
		this.closeFloat();
		this.dropLive();
		this.lastKey = null;
		this.cheapKey = null;
		this.stale = true;
		this.last = null;
		this.body = null;
	}
}
