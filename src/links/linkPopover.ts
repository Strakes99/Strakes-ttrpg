import { Component, MarkdownRenderer, setIcon, TFile } from "obsidian";
import { T } from "../i18n";
import { renderConditionIcon } from "../initiative/conditionUi";
import type StrakesTTRPG from "../main";
import { isStatblock, nameFromNote, readStatblock } from "../statblock/data";
import { statblockLayout } from "../statblock/layout";
import { templateFor } from "../statblock/template";
import { renderStatblock } from "../statblock/render";
import { applyUsed, readUsed, setUsed, UseRef } from "../statblock/uses";
import { linkifyElement } from "./linkify";
import { findCondition } from "./linkResolve";
import { LinkTag } from "./linkTags";
import { fitInWindow, makeDraggable, makeResizableHeight } from "../ui/draggable";
import { combatantStatblockSource, drawCombatantStatblock } from "../initiative/combatantStatblock";
import type { InitiativeTracker } from "../initiative/tracker";
import type { Combatant } from "../types";
import { noticeHistory } from "../ui/notify";

/**
 * Ficha flotante de un enlace (1.4, paso 6; §12): la ficha de una condición o el statblock de una criatura.
 * Pequeña, como las fichas de condición del tracker, y **se puede fijar**:
 *  - al pasar el ratón con Ctrl/Cmd sobre el enlace se abre una sin fijar, que se cierra al salir del enlace
 *    y de la ficha flotante (o con Escape); abrir otra la sustituye;
 *  - con la chincheta se fija: se queda hasta cerrarla con su ×, y se pueden tener varias.
 *  - Un clic en un enlace de condición la abre ya fijada.
 *
 * También muestra **el statblock de un combatiente** del tracker (1.5, §11; botón de pergamino de su fila):
 * con las casillas **del combatiente** (`Combatant.used`), no las de la nota, y se vuelve a dibujar cuando
 * cambian (al marcarlas o al vaciarse las de por ronda).
 */

/**
 * Qué muestra: lo de un enlace, el statblock de un combatiente (por su id) o el historial de avisos. `combatant`:
 * `tracker`, el de sus filas (el del combate o el de un encuentro guardado, 1.5 paso 7); `readonly`, las casillas
 * solo se ven (la ventana de cargar un encuentro).
 */
type PopoverContent = { kind: "tag"; tag: LinkTag } | { kind: "combatant"; id: string; tracker?: InitiativeTracker; readonly?: () => boolean } | { kind: "notices" };

const HIDE_DELAY_MS = 300;

let hovering: LinkPopover | null = null;
/** Las abiertas (para cerrar las de un encuentro al dejarlo: `closePopoversFor`). */
const openPopovers = new Set<LinkPopover>();

/**
 * Cierra las fichas flotantes con el statblock de un combatiente de `tracker` (paso 9, 2026-11-28): al dejar un
 * encuentro en la ventana Encuentros (abrir otro, volver a la lista, cerrarla). Si no, marcar una casilla en una
 * fijada cambiaba el encuentro de antes.
 */
export function closePopoversFor(tracker: InitiativeTracker): void {
	for (const p of [...openPopovers]) if (p.content.kind === "combatant" && p.content.tracker === tracker) p.close();
}

/** Ancho de una ficha flotante: condición; statblock en una columna; statblock en dos. */
const WIDTH = { small: 320, statblock: 420, twoColumns: 820 };

/**
 * Altura de las fichas flotantes de statblock (2026-11-28): una para todas, que se cambia arrastrando su borde
 * inferior y se recuerda (`statblockPopoverHeight`; 0 = la de siempre, el 60 % de la ventana). Es su altura
 * máxima: un statblock más corto deja la ficha flotante a su medida, sin cambiar la recordada.
 */
export function statblockHeight(plugin: StrakesTTRPG, el: HTMLElement): void {
	const h = plugin.settings.statblockPopoverHeight;
	// Sin pasar de la ventana (1.5.1, paso 9): en una pantalla más baja que cuando se eligió, el borde quedaba fuera.
	el.setCssStyles({ maxHeight: h > 0 ? `${Math.min(h, el.win.innerHeight - 16)}px` : "" });
}

/** Añade a una ficha flotante de statblock su borde para cambiar la altura y la aplica (también al cambiar el ajuste). */
export function statblockHeightHandle(plugin: StrakesTTRPG, el: HTMLElement, onStart?: () => void, onEnd?: () => void): () => void {
	statblockHeight(plugin, el);
	const handle = el.createDiv("strakes-popover-resize");
	makeResizableHeight(el, handle, {
		onStart,
		onEnd: (height) => {
			onEnd?.();
			if (height === null || plugin.settings.statblockPopoverHeight === height) return;
			plugin.settings.statblockPopoverHeight = height;
			void plugin.saveSettings();
			plugin.events.trigger("settings");
		},
	});
	const ref = plugin.events.on("settings", () => statblockHeight(plugin, el));
	return () => plugin.events.offref(ref);
}

/** Columnas de un statblock (por la ruta de su nota) en las fichas flotantes: las que se eligieron con su botón (2026-11-28). */
export function popoverColumns(plugin: StrakesTTRPG, path: string): 1 | 2 {
	return plugin.settings.popoverColumns[path] === 2 ? 2 : 1;
}

/** Ancho de la ficha flotante de un statblock, según sus columnas. */
export function statblockPopoverWidth(plugin: StrakesTTRPG, path: string): number {
	return popoverColumns(plugin, path) === 2 ? WIDTH.twoColumns : WIDTH.statblock;
}

/**
 * Botón de dos columnas para la cabecera de una ficha flotante de statblock (entre la chincheta y la nota): se
 * recuerda **por statblock** (`popoverColumns`, por la ruta de su nota); las fichas flotantes abiertas de ese
 * statblock se redibujan (evento `settings`).
 */
export function columnsButton(plugin: StrakesTTRPG, head: HTMLElement, before: HTMLElement | null, path: string): HTMLElement {
	const b = createEl("button", { cls: "clickable-icon" });
	head.insertBefore(b, before);
	setIcon(b, "columns-2");
	const two = popoverColumns(plugin, path) === 2;
	b.toggleClass("is-active", two);
	b.setAttr("aria-label", two ? T("links.oneColumn") : T("links.twoColumns"));
	b.addEventListener("click", () => {
		if (two) delete plugin.settings.popoverColumns[path];
		else plugin.settings.popoverColumns[path] = 2;
		void plugin.saveSettings();
		plugin.events.trigger("settings");
	});
	return b;
}

class LinkPopover {
	readonly el: HTMLElement;
	private head!: HTMLElement;
	private closeBtn!: HTMLElement;
	private pinBtn!: HTMLElement;
	/** La nota del statblock que muestra (para sus columnas), si muestra uno. */
	private statblockPath: string | null = null;
	private pinned = false;
	/** Se está arrastrando (no se cierra) / se movió a mano (no vuelve junto a su enlace). */
	private dragging = false;
	private moved = false;
	private hideTimer: number | null = null;
	private component = new Component();
	private cleanup: (() => void)[] = [];

	constructor(
		private plugin: StrakesTTRPG,
		private anchor: HTMLElement,
		readonly content: PopoverContent,
		pinned: boolean,
		/** Dónde abrirla (p. ej. donde estaba la del turno, al fijarla); si no, junto a `anchor`. */
		at?: { left: number; top: number },
	) {
		const doc = anchor.doc;
		openPopovers.add(this);
		this.component.load();
		this.el = doc.body.createDiv("strakes-link-popover");
		const head = (this.head = this.el.createDiv("strakes-link-popover-head"));
		const title = head.createDiv("strakes-link-popover-title");
		const pin = (this.pinBtn = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("links.pin") } }));
		setIcon(pin, "pin");
		pin.addEventListener("click", () => this.setPinned(!this.pinned, pin));
		const close = (this.closeBtn = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("links.close") } }));
		setIcon(close, "x");
		close.addEventListener("click", () => this.close());
		const body = this.el.createDiv("strakes-link-popover-body");
		// Se arrastra desde la cabecera (2026-11-28). Mientras se arrastra no se cierra; con el ajuste «Fijar las
		// fichas flotantes al moverlas», se fija. Ya movida, no vuelve junto a su enlace al redibujarse.
		makeDraggable(this.el, head, {
			onStart: () => {
				this.dragging = true;
				this.moved = true;
				this.cancelHide();
				if (this.plugin.settings.pinPopoverOnDrag && !this.pinned) this.setPinned(true, pin);
			},
			onEnd: () => {
				this.dragging = false;
				// Soltada sin fijar con el ratón fuera: se cierra como al salir de ella.
				if (!this.el.matches(":hover")) this.scheduleHide();
			},
		});

		if (content.kind === "combatant") this.renderCombatant(title, body, content.id, content.tracker ?? this.plugin.tracker, content.readonly);
		else if (content.kind === "notices") this.renderNotices(title, body);
		else if (content.tag.kind === "condition") this.renderCondition(title, body, content.tag);
		else this.renderCreature(title, body, content.tag);

		// Sin fijar: se cierra al salir del enlace y de la ficha flotante.
		const enter = () => this.cancelHide();
		const leave = () => this.scheduleHide();
		for (const el of [this.anchor, this.el]) {
			el.addEventListener("mouseenter", enter);
			el.addEventListener("mouseleave", leave);
			this.cleanup.push(() => {
				el.removeEventListener("mouseenter", enter);
				el.removeEventListener("mouseleave", leave);
			});
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !this.pinned) this.close();
		};
		doc.addEventListener("keydown", onKey, true);
		this.cleanup.push(() => doc.removeEventListener("keydown", onKey, true));
		if (at) {
			this.moved = true;
			this.el.setCssStyles({ left: `${at.left}px`, top: `${at.top}px` });
		}
		this.place();
		if (pinned) this.setPinned(true, pin);
	}

	/** Botón de dos columnas (solo en las de statblock), y redibujar con su ajuste. */
	private statblockColumns(draw: () => void, path: string, cleanup = this.cleanup): void {
		this.statblockPath = path;
		const button = () => columnsButton(this.plugin, this.head, this.pinBtn.nextElementSibling as HTMLElement | null, path);
		let b = button();
		let cols = popoverColumns(this.plugin, path);
		const ref = this.plugin.events.on("settings", () => {
			if (popoverColumns(this.plugin, path) === cols) return;
			cols = popoverColumns(this.plugin, path);
			b.remove();
			b = button();
			draw();
		});
		cleanup.push(() => {
			this.plugin.events.offref(ref);
			b.remove();
		});
	}

	/**
	 * El historial de los avisos del plugin (2026-11-28): los 25 últimos, el más nuevo arriba, con la hora y la ronda;
	 * solo la lista, con su barra de desplazamiento (sin botones). Se rehace con cada aviso nuevo.
	 */
	private renderNotices(title: HTMLElement, body: HTMLElement): void {
		title.setText(T("links.noticeHistory"));
		const list = body.createDiv("strakes-notice-history");
		const draw = () => {
			list.empty();
			const entries = noticeHistory();
			if (!entries.length) list.createDiv({ cls: "strakes-link-popover-empty", text: T("links.noNotices") });
			for (const e of entries) {
				const item = list.createDiv("strakes-notice-item");
				const time = new Date(e.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
				item.createDiv({ cls: "strakes-notice-meta", text: e.round !== null ? `${time} · ${T("initiativeView.round", { round: e.round })}` : time });
				item.createDiv({ cls: "strakes-notice-text", text: e.text });
			}
			this.place();
		};
		draw();
		const ref = this.plugin.events.on("notices", draw);
		this.cleanup.push(() => this.plugin.events.offref(ref));
	}

	private renderCondition(title: HTMLElement, body: HTMLElement, tag: LinkTag): void {
		const info = findCondition(tag.name, this.plugin.settings);
		if (!info) {
			title.setText(tag.display);
			body.createDiv({ cls: "strakes-link-popover-empty", text: T("links.notFound", { name: tag.name }) });
			return;
		}
		renderConditionIcon(title.createSpan("strakes-link-popover-icon"), info);
		title.createSpan({ text: info.name });
		const text = body.createDiv("strakes-cond-card-text");
		const description = info.description.trim();
		if (description)
			void MarkdownRenderer.render(this.plugin.app, description, text, "", this.component).then(() => {
				linkifyElement(this.plugin, text);
				this.place();
			});
		else text.setText(T("conditionUi.noDescription"));
	}

	private renderCreature(title: HTMLElement, body: HTMLElement, tag: LinkTag): void {
		const { app, settings } = this.plugin;
		const byPath = tag.path ? app.vault.getAbstractFileByPath(tag.path) : null;
		const file = tag.path ? (byPath instanceof TFile ? byPath : null) : this.plugin.creatures.find(tag.name, tag.source);
		const fm: unknown = file ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		if (!file || !isStatblock(fm)) {
			title.setText(tag.display);
			body.createDiv({ cls: "strakes-link-popover-empty", text: T("links.notFound", { name: tag.name }) });
			return;
		}
		title.setText(file.basename);
		this.addOpenButton(title, file);
		// Las casillas funcionan como en el statblock de su nota: lo gastado se lee y se guarda en su bloque.
		const onUse = (ref: UseRef, used: number) => void setUsed(app, file, ref, used);
		let drawn: Component | null = null;
		const draw = () => {
			const sb = readStatblock(fm as Record<string, unknown>, nameFromNote(file.basename, settings.statblockPrefix, settings.statblockSuffix));
			void readUsed(app, file)
				.then((used) => {
					applyUsed(sb, used);
					const layout = statblockLayout(sb, { template: templateFor(settings, sb.layout), catalog: settings });
					if (drawn) this.component.removeChild(drawn);
					drawn = this.component.addChild(new Component());
					body.empty();
					return renderStatblock(app, body, layout, file.path, drawn, popoverColumns(this.plugin, file.path), onUse, false, (el) => linkifyElement(this.plugin, el));
				})
				.then(() => this.place());
		};
		draw();
		this.statblockColumns(draw, file.path);
	}

	/** Botón para abrir la nota, antes de la × (cabecera: chincheta, columnas, nota, ×). */
	private addOpenButton(_title: HTMLElement, file: TFile): HTMLElement {
		const open = createEl("button", { cls: "clickable-icon strakes-open-note", attr: { "aria-label": T("links.openNote") } });
		this.head.insertBefore(open, this.closeBtn);
		setIcon(open, "file-text");
		open.addEventListener("click", () => void this.plugin.app.workspace.getLeaf("tab").openFile(file));
		return open;
	}

	/**
	 * El statblock de un combatiente, con sus casillas. Marcar una la guarda en el combatiente
	 * (`tracker.setUsed`; las por ronda, con quién tiene el turno). Se vuelve a dibujar con cada cambio del
	 * combate que toque sus casillas, y se cierra si el combatiente se quita.
	 */
	private renderCombatant(title: HTMLElement, body: HTMLElement, id: string, tracker: InitiativeTracker, readonly?: () => boolean): void {
		const find = () => tracker.combatants.find((x) => x.id === id);
		const c = find();
		// Lo de este dibujo (botones de la cabecera, escuchas): se quita al rehacerlo con otro statblock y al cerrar.
		const local: (() => void)[] = [];
		this.cleanup.push(() => local.splice(0).forEach((f) => f()));
		/** Con otro statblock (p. ej. «Cambiar el statblock…» con la ficha fijada; paso 9): se rehace entera. */
		const rebuild = () => {
			local.splice(0).forEach((f) => f());
			title.empty();
			body.empty();
			this.statblockPath = null;
			this.renderCombatant(title, body, id, tracker, readonly);
			this.place();
		};
		const listen = (onChange: () => void) => {
			const ref = this.plugin.events.on("combat", onChange);
			local.push(() => this.plugin.events.offref(ref));
		};
		// El statblock con el que se dibuja: `changeStatblock` lo cambia en el mismo objeto, así que se compara con este.
		const drawnPath = c?.statblock;
		const src = c ? combatantStatblockSource(this.plugin, c) : null;
		title.setText(c?.name ?? "");
		if (!c || !src) {
			body.createDiv({ cls: "strakes-link-popover-empty", text: T("links.notFound", { name: c?.statblock ?? "" }) });
			listen(() => {
				const current = find();
				if (!current) return this.close();
				if (current.statblock !== drawnPath) rebuild();
			});
			return;
		}
		const open = this.addOpenButton(title, src.file);
		local.push(() => open.remove());
		let drawn: Component | null = null;
		const draw = () => {
			const current = find();
			if (!current) return this.close();
			if (drawn) this.component.removeChild(drawn);
			drawn = this.component.addChild(new Component());
			body.empty();
			// La nota se vuelve a leer: si se editó, se ve lo nuevo.
			const now = combatantStatblockSource(this.plugin, current) ?? src;
			void drawCombatantStatblock(this.plugin, body, current, now, drawn, popoverColumns(this.plugin, now.file.path), readonly?.() ? null : tracker).then(() => this.place());
		};
		draw();
		this.statblockColumns(draw, src.file.path, local);
		// Se redibuja si cambian sus casillas o su nota; si cambia de statblock, se rehace entera.
		const keyOf = (x: Combatant) => JSON.stringify([x.used ?? {}, src.file.stat.mtime]);
		let last = keyOf(c);
		listen(() => {
			const current = find();
			if (!current) return this.close();
			if (current.statblock !== drawnPath) return rebuild();
			const now = keyOf(current);
			if (now === last) return;
			last = now;
			draw();
		});
	}

	/** Debajo del enlace (o encima, si no cabe), sin salirse de la ventana. */
	private place(): void {
		const win = this.el.win;
		const width = Math.min(this.el.hasClass("is-wide") ? (this.statblockPath ? statblockPopoverWidth(this.plugin, this.statblockPath) : WIDTH.statblock) : WIDTH.small, win.innerWidth - 16);
		this.el.setCssStyles({ width: `${width}px` });
		// Ya movida a mano: se queda donde está.
		if (this.moved) return;
		// El botón del tracker se vuelve a dibujar con cada cambio del combate: sin él, la ficha flotante se queda donde está.
		if (!this.anchor.isConnected) return;
		const r = this.anchor.getBoundingClientRect();
		const left = Math.max(8, Math.min(r.left, win.innerWidth - width - 8));
		this.el.setCssStyles({ left: `${left}px`, top: `${r.bottom + 6}px` });
		const h = this.el.offsetHeight;
		if (r.bottom + 6 + h > win.innerHeight - 8 && r.top - 6 - h > 8) this.el.setCssStyles({ top: `${r.top - 6 - h}px` });
		fitInWindow(this.el);
	}

	private setPinned(on: boolean, pin: HTMLElement): void {
		this.pinned = on;
		this.el.toggleClass("is-pinned", on);
		pin.toggleClass("is-active", on);
		pin.setAttr("aria-label", on ? T("links.unpin") : T("links.pin"));
		if (on) {
			this.cancelHide();
			if (hovering === this) hovering = null;
		}
	}

	private cancelHide(): void {
		if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
		this.hideTimer = null;
	}

	private scheduleHide(): void {
		if (this.pinned || this.dragging) return;
		this.cancelHide();
		this.hideTimer = window.setTimeout(() => this.close(), HIDE_DELAY_MS);
	}

	close(): void {
		openPopovers.delete(this);
		this.cancelHide();
		for (const c of this.cleanup) c();
		this.component.unload();
		this.el.remove();
		if (hovering === this) hovering = null;
	}

	/** Ficha flotante de statblock: más ancha y con su altura (que se cambia desde el borde inferior). */
	markWide(): void {
		this.el.addClass("is-wide");
		this.cleanup.push(
			statblockHeightHandle(
				this.plugin,
				this.el,
				() => {
					this.dragging = true;
					this.cancelHide();
				},
				() => {
					this.dragging = false;
					if (!this.el.matches(":hover")) this.scheduleHide();
				},
			),
		);
		this.place();
	}
}

/** Abre la ficha flotante de un enlace. Sin fijar, sustituye a la que hubiera sin fijar. */
export function showLinkPopover(plugin: StrakesTTRPG, anchor: HTMLElement, tag: LinkTag, pinned: boolean): void {
	if (!pinned && hovering) hovering.close();
	const p = new LinkPopover(plugin, anchor, { kind: "tag", tag }, pinned);
	if (tag.kind === "creature") p.markWide();
	if (!pinned) hovering = p;
}

/** La ficha flotante con el statblock de una nota (el pergamino del formulario de alta, 2026-11-28). */
export function showStatblockFile(plugin: StrakesTTRPG, anchor: HTMLElement, path: string): void {
	const name = path.split("/").pop()?.replace(/\.md$/i, "") ?? path;
	showLinkPopover(plugin, anchor, { kind: "creature", name, display: name, raw: name, path }, false);
}

/** Abre (sin fijar) el historial de avisos junto a la campana del tracker; si ya estaba abierto, lo cierra. */
export function showNoticeHistory(plugin: StrakesTTRPG, anchor: HTMLElement): void {
	const open = hovering;
	if (open) {
		open.close();
		if (open.content.kind === "notices") return;
	}
	hovering = new LinkPopover(plugin, anchor, { kind: "notices" }, false);
}

/**
 * Abre **ya fijada** la ficha flotante con el statblock de un combatiente (chincheta del statblock del turno, 1.5):
 * se queda aunque pase el turno, y el statblock del turno sigue cambiando.
 */
export function pinCombatantStatblock(plugin: StrakesTTRPG, anchor: HTMLElement, combatantId: string, at?: { left: number; top: number }): void {
	new LinkPopover(plugin, anchor, { kind: "combatant", id: combatantId }, true, at).markWide();
}

/**
 * Abre (sin fijar) la ficha flotante con el statblock de un combatiente, junto a `anchor` (su botón de pergamino).
 * Si ya estaba abierta sin fijar para ese combatiente, la cierra.
 */
export function showCombatantStatblock(plugin: StrakesTTRPG, anchor: HTMLElement, combatantId: string, tracker?: InitiativeTracker, readonly?: () => boolean): void {
	const open = hovering;
	if (open) {
		open.close();
		if (open.content.kind === "combatant" && open.content.id === combatantId) return;
	}
	const p = new LinkPopover(plugin, anchor, { kind: "combatant", id: combatantId, ...(tracker ? { tracker } : {}), ...(readonly ? { readonly } : {}) }, false);
	p.markWide();
	hovering = p;
}
