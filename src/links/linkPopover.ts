import { Component, debounce, MarkdownRenderer, setIcon, TFile } from "obsidian";
import { T } from "../i18n";
import { renderConditionIcon } from "../initiative/conditionUi";
import type StrakesTTRPG from "../main";
import { isStatblock, nameFromNote, readStatblock } from "../statblock/data";
import { statblockLayout } from "../statblock/layout";
import { templateFor, unitsOf } from "../statblock/template";
import { forgetFolds, OptionCard, renderStatblock } from "../statblock/render";
import { LiveBlock } from "../statblock/blockRender";
import { noteColumns, popoverColumns, popoverFit, STATBLOCK_WIDTH } from "./popoverColumns";
import { applyUsed, readUsed } from "../statblock/uses";
import { createLinkEl, linkifyElement } from "./linkify";
import { followNoteLinks, markBrokenNoteLinks } from "./noteLinks";
import { keepScroll } from "../ui/keepScroll";
import { findCondition } from "./linkResolve";
import { LinkTag } from "./linkTags";
import { TC, TranslationKey } from "../i18n";
import { armorAcText, armorCategoryName } from "../statblock/armor";
import { allMasteries, allProperties, allWeapons, findArmor, findRule, findWeapon, RuleInfo, weaponPropertyDetail } from "../statblock/equipment";
import { rangeText } from "../statblock/layout";
import { defaultTemplate } from "../statblock/template";
import { fitInWindow, makeDraggable, makeResizableHeight } from "../ui/draggable";
import { combatantStatblockSource, drawCombatantStatblock, noteHp, readCombatantStatblock, trackerHp } from "../initiative/combatantStatblock";
import type { InitiativeTracker } from "../initiative/tracker";
import type { Combatant } from "../types";
import { noticeHistory } from "../ui/notify";
import { isSpell, readSpell, SPELL_NOTES_MS } from "../spells/data";
import { spellLayout, spellRowFor } from "../spells/layout";
import { spellTemplateFor, showsCurrentHp, usesSpellNotes } from "../statblock/template";

/**
 * Ficha flotante de un enlace (1.4, paso 6; §12): la ficha de una condición, el statblock de una criatura o (1.8, paso 6)
 * un conjuro, con su plantilla. Cada una lleva en la cabecera el icono de lo que muestra (1.8, paso 6; maqueta final de
 * conjuros, 3): el de la condición, `wand-sparkles` (conjuro), `scroll-text` (criatura y combatiente), `bell` (avisos),
 * `sword`, `shield`, `sparkles` y `diamond` (arma, armadura, maestría y propiedad).
 * Pequeña, como las fichas de condición del tracker, y **se puede fijar**:
 *  - al pasar el ratón con Ctrl/Cmd sobre el enlace se abre una sin fijar, que se cierra al salir del enlace
 *    y de la ficha flotante (o con Escape); abrir otra la sustituye;
 *  - con la chincheta se fija: se queda hasta cerrarla con su ×, y se pueden tener varias.
 *  - Un clic en un enlace de condición la abre ya fijada.
 *  - **Fichas hijas** (1.7, sección 1.5 de la maqueta de armas y armaduras): una sin fijar abierta desde un enlace de
 *    otra ficha es su hija y no la cierra (statblock → condición, arma → propiedad). Una sola hija por ficha (otra la
 *    sustituye). La familia sin fijar sigue abierta mientras el ratón esté en alguna de sus fichas (o en el enlace de la
 *    primera) y se cierra entera al salir de todas. Fijar una hija la separa de su madre; cerrar la madre cierra sus
 *    hijas sin fijar; Escape cierra la última abierta.
 *
 * Fichas de **arma, armadura, maestría y propiedad** (1.7, paso 3): sus datos del catálogo (\`equipment.ts\`), con las
 * propiedades y la maestría de un arma como enlaces a sus fichas, y en las de maestría y propiedad, las armas que la
 * tienen (calculadas al abrirla).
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
type PopoverContent = { kind: "tag"; tag: LinkTag } | { kind: "option"; card: OptionCard } | { kind: "combatant"; id: string; tracker?: InitiativeTracker; readonly?: () => boolean } | { kind: "notices" };

const HIDE_DELAY_MS = 300;

/** La ficha flotante sin fijar abierta desde fuera de cualquier ficha (con sus hijas, si las tiene). */
let hovering: LinkPopover | null = null;
/** Las abiertas (para cerrar las de un encuentro al dejarlo: `closePopoversFor`). */
const openPopovers = new Set<LinkPopover>();
/** Cierra todas: al desactivar el plugin o, con `doc`, las de una ventana que se cierra (1.12, punto 48). */
export function closeAllPopovers(doc?: Document): void {
	for (const p of [...openPopovers]) if (!doc || p.doc === doc) p.close();
}
/** La ficha flotante de cada elemento (para saber si un enlace está dentro de una: fichas hijas, 1.7). */
const popoverOf = new WeakMap<HTMLElement, LinkPopover>();
/** Las sin fijar, en el orden en que se abrieron: Escape cierra la última (la hija más honda). */
const unpinnedOrder: LinkPopover[] = [];
/** Pulsaciones de Escape ya atendidas por una ficha (cada ficha escucha la suya). */
const handledEscapes = new WeakSet<KeyboardEvent>();

/**
 * Cierra las fichas flotantes con el statblock de un combatiente de `tracker` (paso 9, 2026-11-28): al dejar un
 * encuentro en la ventana Encuentros (abrir otro, volver a la lista, cerrarla). Si no, marcar una casilla en una
 * fijada cambiaba el encuentro de antes.
 */
export function closePopoversFor(tracker: InitiativeTracker): void {
	for (const p of [...openPopovers]) if (p.content.kind === "combatant" && p.content.tracker === tracker) p.close();
}

/** Ancho de las demás fichas flotantes (condición, arma…); las de statblock, `popoverFit`. */
const SMALL_WIDTH = 320;

/**
 * Altura de las fichas flotantes de statblock (2026-11-28): una para todas, que se cambia arrastrando su borde
 * inferior y se recuerda (`statblockPopoverHeight`; 0 = la de siempre, el 60 % de la ventana). Es su altura
 * máxima: un statblock más corto deja la ficha flotante a su medida, sin cambiar la recordada.
 */
function statblockHeight(plugin: StrakesTTRPG, el: HTMLElement): void {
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

/**
 * Botón de columnas para la cabecera de una ficha flotante de statblock (entre la chincheta y la nota): cambia entre una y
 * varias (las de su nota o, si la nota va en una, dos). Se recuerda **por statblock** (`popoverColumns`, por la ruta de su
 * nota; si coincide con la nota, no se guarda); las fichas flotantes abiertas de ese statblock se redibujan (evento `settings`).
 */
export function columnsButton(plugin: StrakesTTRPG, head: HTMLElement, before: HTMLElement | null, file: TFile): HTMLElement {
	const b = createEl("button", { cls: "clickable-icon" });
	head.insertBefore(b, before);
	setIcon(b, "columns-2");
	const several = popoverColumns(plugin, file) > 1;
	const inNote = () => noteColumns(plugin, file) > 1;
	b.toggleClass("is-active", several);
	b.setAttr("aria-label", T(several ? "links.oneColumn" : inNote() ? "links.noteColumns" : "links.twoColumns"));
	b.addEventListener("click", () => {
		const map = plugin.settings.popoverColumns;
		if (several === inNote()) map[file.path] = several ? 1 : 2;
		else delete map[file.path];
		void plugin.saveSettings();
		plugin.events.trigger("settings");
	});
	return b;
}

/**
 * Olvida lo plegado a mano de lo que ya no se ve (1.10, pasos 9a y 11c.3b): al volver a abrirlo, sale como dicen la entrada
 * o la plantilla. Cuentan como abiertas las notas de alguna pestaña (también en su formulario y en la vista previa del editor
 * de plantillas), las de las fichas flotantes abiertas y, para el statblock del turno, las de los combatientes del combate.
 */
export function forgetClosedFolds(plugin: StrakesTTRPG): void {
	const open = new Set(plugin.settings.combat.combatants.flatMap((c) => (c.statblock ? [c.statblock] : [])));
	for (const p of openPopovers) if (p.statblockFile) open.add(p.statblockFile.path);
	plugin.app.workspace.iterateAllLeaves((l) => {
		const view = l.view as { file?: unknown; previewPath?: unknown };
		if (view.file instanceof TFile) open.add(view.file.path);
		if (typeof view.previewPath === "string") open.add(view.previewPath);
	});
	forgetFolds(open);
}

class LinkPopover {
	readonly el: HTMLElement;
	private head!: HTMLElement;
	private closeBtn!: HTMLElement;
	private pinBtn!: HTMLElement;
	/** La nota del statblock que muestra (para sus columnas), si muestra uno. */
	statblockFile: TFile | null = null;
	private pinned = false;
	/** Se está arrastrando (no se cierra) / se movió a mano (no vuelve junto a su enlace). */
	private dragging = false;
	private moved = false;
	private hideTimer: number | null = null;
	private component = new Component();
	private cleanup: (() => void)[] = [];
	/** Fichas hijas (1.7): la ficha sin fijar de la que salió esta, y la hija sin fijar abierta desde esta. */
	parent: LinkPopover | null = null;
	child: LinkPopover | null = null;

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
		followNoteLinks(plugin.app, this.el, () => this.statblockFile?.path ?? "");
		popoverOf.set(this.el, this);
		if (!pinned) unpinnedOrder.push(this);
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
				this.root().cancelHide();
				if (this.plugin.settings.pinPopoverOnDrag && !this.pinned) this.setPinned(true, pin);
			},
			onEnd: () => {
				this.dragging = false;
				// Soltada sin fijar con el ratón fuera: se cierra como al salir de ella.
				if (!this.el.matches(":hover")) this.root().scheduleHide();
			},
		});

		if (content.kind === "combatant") this.renderCombatant(title, body, content.id, content.tracker ?? this.plugin.tracker, content.readonly);
		else if (content.kind === "notices") this.renderNotices(title, body);
		else if (content.kind === "option") this.renderOption(title, body, content.card);
		else if (content.tag.kind === "condition") this.renderCondition(title, body, content.tag);
		else if (content.tag.kind === "weapon") this.renderWeapon(title, body, content.tag);
		else if (content.tag.kind === "armor") this.renderArmor(title, body, content.tag);
		else if (content.tag.kind === "mastery" || content.tag.kind === "property") this.renderRule(title, body, content.tag, content.tag.kind);
		else if (content.tag.kind === "spell") this.renderSpell(title, body, content.tag);
		else this.renderCreature(title, body, content.tag);

		// Sin fijar: se cierra al salir del enlace y de la ficha flotante (la familia entera, con sus hijas).
		const enter = () => this.root().cancelHide();
		const leave = () => this.root().scheduleHide();
		for (const el of [this.anchor, this.el]) {
			el.addEventListener("mouseenter", enter);
			el.addEventListener("mouseleave", leave);
			this.cleanup.push(() => {
				el.removeEventListener("mouseenter", enter);
				el.removeEventListener("mouseleave", leave);
			});
		}
		// Escape cierra solo la última sin fijar abierta en esta ventana (la hija más honda); la siguiente pulsación, su madre.
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || this.pinned || handledEscapes.has(e)) return;
			const last = unpinnedOrder.filter((p) => p.el.doc === doc).pop();
			if (last !== this) return;
			handledEscapes.add(e);
			this.close();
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

	/**
	 * Lo común de las de statblock y conjuro: el botón de columnas y volver a dibujar (`draw`, que no hace nada si sale lo
	 * mismo) al cambiar el tamaño de la ventana, los ajustes, su nota o, con `readsSpells`, la de un conjuro (1.10, paso 11c.3b, V5).
	 */
	private followNote(file: TFile, draw: () => void, readsSpells: () => boolean = () => false, cleanup = this.cleanup): void {
		const { app, events } = this.plugin;
		this.statblockFile = file;
		const button = () => columnsButton(this.plugin, this.head, this.pinBtn.nextElementSibling as HTMLElement | null, file);
		let b = button();
		let cols = popoverColumns(this.plugin, file);
		const refresh = () => {
			const now = popoverColumns(this.plugin, file);
			if (now !== cols) {
				cols = now;
				b.remove();
				b = button();
			}
			draw();
		};
		const settings = events.on("settings", refresh);
		const spellChanged = debounce(refresh, SPELL_NOTES_MS, true);
		const changed = app.metadataCache.on("changed", (f, _data, cache) => {
			if (f.path === file.path) refresh();
			else if (readsSpells() && isSpell(cache.frontmatter)) spellChanged();
		});
		// Con otro ancho de ventana pueden caber otras columnas: una vez, al terminar de cambiar el tamaño (1.10, paso 11c.8a,
		// L3; antes, con cada paso del cambio, y cada uno leía la nota).
		const { win } = this.el;
		const resized = debounce(draw, 150, true);
		win.addEventListener("resize", resized);
		cleanup.push(() => {
			resized.cancel();
			spellChanged.cancel();
			win.removeEventListener("resize", resized);
			events.offref(settings);
			app.metadataCache.offref(changed);
			b.remove();
		});
	}

	/** El cuerpo con el formato de una nota de Obsidian y dentro un statblock o un conjuro que se redibuja solo. */
	private liveBlock(body: HTMLElement): LiveBlock {
		body.addClass("markdown-rendered");
		return this.component.addChild(new LiveBlock(body));
	}

	/**
	 * El historial de los avisos del plugin (2026-11-28): los 25 últimos, el más nuevo arriba, con la hora y la ronda;
	 * solo la lista, con su barra de desplazamiento (sin botones). Se rehace con cada aviso nuevo.
	 */
	private renderNotices(title: HTMLElement, body: HTMLElement): void {
		this.iconTitle(title, "bell", T("links.noticeHistory"));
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
				markBrokenNoteLinks(this.plugin.app, text, "");
				this.place();
			});
		else text.setText(T("conditionUi.noDescription"));
	}

	/**
	 * La de una opción que se ve solo con su nombre (maqueta de las opciones en la hoja, versión 3): su nombre y, debajo, su
	 * recuperación y su texto, como los dibuja la hoja (con su letra y su Markdown), con sus enlaces.
	 */
	private renderOption(title: HTMLElement, body: HTMLElement, card: OptionCard): void {
		body.addClass("markdown-rendered");
		void Promise.all([card.title(title.createSpan()), card.body(body.createDiv())]).then(() => {
			linkifyElement(this.plugin, title);
			linkifyElement(this.plugin, body);
			this.place();
		});
	}

	/** Cabecera de una ficha: su icono y su nombre. */
	private iconTitle(title: HTMLElement, icon: string, name: string): void {
		setIcon(title.createSpan("strakes-link-popover-icon"), icon);
		title.createSpan({ text: name });
	}

	/** «No se encontró…», con lo escrito de título. */
	private notFound(title: HTMLElement, body: HTMLElement, tag: LinkTag): void {
		title.setText(tag.display);
		body.createDiv({ cls: "strakes-link-popover-empty", text: T("links.notFound", { name: tag.name }) });
	}

	/** Una fila «Etiqueta  valor» de una ficha de arma o armadura; devuelve dónde va el valor. */
	private equipRow(rows: HTMLElement, label: string, value?: string): HTMLElement {
		rows.createDiv({ cls: "strakes-equip-card-label", text: label });
		return rows.createDiv({ cls: "strakes-equip-card-value", text: value });
	}

	/** Enlace a otra ficha desde esta (se abre como hija). */
	private subLink(parent: HTMLElement, tag: LinkTag): void {
		parent.appendChild(createLinkEl(this.plugin, tag, parent.doc));
	}

	/**
	 * Ficha de un arma (maqueta 1.1): «Marcial · Cuerpo a cuerpo»; Daño (con el versátil a dos manos); Propiedades, como
	 * enlaces, con su detalle entre paréntesis (rango y munición, daño versátil, «salvo a caballo»); Maestría, como
	 * enlace. Las propiedades y la maestría ocultas no salen. Las distancias, con los metros de la plantilla general.
	 */
	private renderWeapon(title: HTMLElement, body: HTMLElement, tag: LinkTag): void {
		const s = this.plugin.settings;
		const w = findWeapon(tag.name, s)?.info;
		if (!w) return this.notFound(title, body, tag);
		this.iconTitle(title, "sword", w.name);
		const card = body.createDiv("strakes-equip-card");
		card.createDiv({ cls: "strakes-equip-card-sub", text: `${TC(w.category === "martial" ? "equipCard.martial" : "equipCard.simple")} · ${TC(w.ranged ? "equipCard.ranged" : "equipCard.melee")}` });
		const rows = card.createDiv("strakes-equip-card-rows");
		const type = TC(`sbAttack.dtype.${w.type}` as TranslationKey);
		this.equipRow(rows, TC("equipCard.damage"), [`${w.dice} ${type}`, ...(w.versatile ? [TC("equipCard.twoHanded", { dice: w.versatile })] : [])].join(" · "));

		const template = defaultTemplate(s);
		const detail = (p: string): string | null => weaponPropertyDetail(w, p, (r) => rangeText(r, unitsOf(template)));
		const props = new Map(allProperties(s).map((r) => [r.id, r]));
		const shown = w.properties.map((p) => props.get(p)).filter((r): r is RuleInfo => !!r);
		if (shown.length) {
			const value = this.equipRow(rows, TC("equipCard.properties"));
			shown.forEach((r, i) => {
				if (i) value.appendText(", ");
				this.subLink(value, { kind: "property", name: r.id, display: r.name, raw: "" });
				const d = detail(r.id);
				if (d) value.appendText(` (${d})`);
			});
		}
		const mastery = w.mastery ? allMasteries(s).find((m) => m.id === w.mastery) : undefined;
		if (mastery) this.subLink(this.equipRow(rows, TC("equipCard.mastery")), { kind: "mastery", name: mastery.id, display: mastery.name, raw: "" });
	}

	/** Ficha de una armadura (maqueta 1.2): su categoría; CA (escrita con sus campos), y Fuerza y Sigilo si los tiene. */
	private renderArmor(title: HTMLElement, body: HTMLElement, tag: LinkTag): void {
		const a = findArmor(tag.name, this.plugin.settings);
		if (!a) return this.notFound(title, body, tag);
		this.iconTitle(title, "shield", a.name);
		const card = body.createDiv("strakes-equip-card");
		card.createDiv({ cls: "strakes-equip-card-sub", text: armorCategoryName(a.category) });
		const rows = card.createDiv("strakes-equip-card-rows");
		this.equipRow(rows, TC("equipCard.ac"), armorAcText(a));
		if (a.strength) this.equipRow(rows, TC("equipCard.strength"), String(a.strength));
		if (a.stealth) this.equipRow(rows, TC("equipCard.stealth"), TC("equipCard.disadvantage"));
	}

	/**
	 * Ficha de una maestría o propiedad (maqueta 1.3 y 1.4): «Maestría de arma» o «Propiedad de arma», su texto
	 * (Markdown, con sus enlaces) y las armas que la tienen, como enlaces, calculadas al abrirla (sin las ocultas).
	 */
	private renderRule(title: HTMLElement, body: HTMLElement, tag: LinkTag, kind: "mastery" | "property"): void {
		const s = this.plugin.settings;
		const rule = findRule(kind, tag.name, s);
		if (!rule) return this.notFound(title, body, tag);
		this.iconTitle(title, kind === "mastery" ? "sparkles" : "diamond", rule.name);
		const card = body.createDiv("strakes-equip-card");
		card.createDiv({ cls: "strakes-equip-card-sub", text: TC(kind === "mastery" ? "equipCard.masteryKind" : "equipCard.propertyKind") });
		const text = card.createDiv("strakes-cond-card-text");
		const weapons = allWeapons(s).filter((w) => (kind === "mastery" ? w.mastery === rule.id : w.properties.includes(rule.id)));
		if (weapons.length) {
			const line = card.createDiv("strakes-equip-card-weapons");
			line.createSpan({ cls: "strakes-equip-card-label", text: TC("equipCard.weapons") });
			line.appendText(" ");
			weapons.forEach((w, i) => {
				if (i) line.appendText(", ");
				this.subLink(line, { kind: "weapon", name: w.id, display: w.name, raw: "" });
			});
		}
		const description = rule.text.trim();
		if (description)
			void MarkdownRenderer.render(this.plugin.app, description, text, "", this.component).then(() => {
				linkifyElement(this.plugin, text);
				markBrokenNoteLinks(this.plugin.app, text, "");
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
			// Una nota sin propiedades de statblock, con el texto de la nota (W6, paso 11c.8c); sin nota, «No se encontró».
			body.createDiv({ cls: "strakes-link-popover-empty", text: file ? T("statblock.noData") : T("links.notFound", { name: tag.name }) });
			return;
		}
		this.iconTitle(title, "scroll-text", file.basename);
		this.addOpenButton(file);
		// Lo gastado se ve como en su nota, pero aquí no se marca (1.10, paso 11c.3c, D2): solo en la nota.
		const block = this.liveBlock(body);
		let readsSpells = false;
		/** Los PG del tracker (1.10, paso 12a), si su plantilla los enseña. */
		let readsHp = false;
		let hp = "";
		const hpKey = () => JSON.stringify(trackerHp(this.plugin, file.path) ?? null);
		let turn = 0;
		const draw = async () => {
			const mine = ++turn;
			const used = await readUsed(app, file);
			// Mientras se leía, se pidió otro dibujo: vale el último.
			if (mine !== turn) return;
			const now: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
			if (!isStatblock(now)) await block.update("", (host) => void host.createDiv({ cls: "strakes-link-popover-empty", text: T("statblock.noData") }));
			else {
				const sb = readStatblock(now as Record<string, unknown>, nameFromNote(file.basename, [settings.statblockPrefix, settings.pcPrefix], settings.statblockSuffix));
				applyUsed(sb, used);
				const template = templateFor(settings, sb.layout);
				readsSpells = usesSpellNotes(template.blocks);
				readsHp = showsCurrentHp(template.blocks);
				hp = hpKey();
				const layout = statblockLayout(sb, { template, catalog: settings, spellRow: spellRowFor(this.plugin.spells, settings), hpNow: noteHp(this.plugin, file.path, used) });
				const { columns } = popoverFit(this.plugin, file, this.el);
				await block.update(JSON.stringify({ layout, columns }), async (host, component) => {
					await renderStatblock(app, host, layout, file.path, component, columns, undefined, false, (el) => linkifyElement(this.plugin, el));
				});
			}
			this.place();
		};
		void draw();
		this.followNote(file, () => void draw(), () => readsSpells);
		const combat = this.plugin.events.on("combat", () => {
			if (readsHp && hpKey() !== hp) void draw();
		});
		this.cleanup.push(() => this.plugin.events.offref(combat));
	}

	/**
	 * Un conjuro (1.8, paso 6; maqueta final de conjuros, 3): dibujado con su plantilla (la de su `layout` o la de por
	 * defecto), como una criatura con su statblock (ancha, con el botón de columnas y el de abrir la nota). Título: su nombre.
	 */
	private renderSpell(title: HTMLElement, body: HTMLElement, tag: LinkTag): void {
		const { app, settings } = this.plugin;
		const file = this.plugin.spells.find(tag.name, tag.source);
		const fm: unknown = file ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		if (!file) return this.notFound(title, body, tag);
		if (!isSpell(fm)) {
			title.setText(tag.display);
			body.createDiv({ cls: "strakes-link-popover-empty", text: T("spell.noData") });
			return;
		}
		const nameOf = nameFromNote(file.basename, settings.spellPrefix, settings.spellSuffix);
		const iconTitle = (name: string) => {
			title.empty();
			this.iconTitle(title, "wand-sparkles", name || file.basename);
		};
		let shown = readSpell(fm as Record<string, unknown>, nameOf).name;
		iconTitle(shown);
		this.addOpenButton(file);
		const block = this.liveBlock(body);
		const draw = async () => {
			const now: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
			const empty = (text: string) => block.update(text, (host) => void host.createDiv({ cls: "strakes-link-popover-empty", text }));
			if (!isSpell(now)) await empty(T("spell.noData"));
			else {
				const sp = readSpell(now as Record<string, unknown>, nameOf);
				if (sp.name !== shown) iconTitle((shown = sp.name));
				if (!/^dnd5e(-|$)/i.test(sp.system)) await empty(T("spell.unsupportedSystem", { system: sp.system }));
				else {
					const layout = spellLayout(sp, { template: spellTemplateFor(settings, sp.layout), catalog: settings });
					const { columns } = popoverFit(this.plugin, file, this.el);
					// Las funciones de la maqueta no salen en el JSON: el conjuro va entero en la clave (como en su nota).
					await block.update(JSON.stringify({ sp, layout, columns }), async (host, component) => {
						await renderStatblock(app, host, layout, file.path, component, columns, undefined, false, (el) => linkifyElement(this.plugin, el));
					});
				}
			}
			this.place();
		};
		void draw();
		this.followNote(file, () => void draw());
	}

	/** Botón para abrir la nota, antes de la × (cabecera: chincheta, columnas, nota, ×). */
	private addOpenButton(file: TFile): HTMLElement {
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
			this.statblockFile = null;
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
		this.iconTitle(title, "scroll-text", c?.name ?? "");
		if (!c || !src) {
			body.createDiv({ cls: "strakes-link-popover-empty", text: T("links.notFound", { name: c?.statblock ?? "" }) });
			listen(() => {
				const current = find();
				if (!current) return this.close();
				if (current.statblock !== drawnPath) rebuild();
			});
			return;
		}
		const open = this.addOpenButton(src.file);
		local.push(() => open.remove());
		const block = this.liveBlock(body);
		local.push(() => {
			this.component.removeChild(block);
			body.removeClass("markdown-rendered");
		});
		let readsSpells = false;
		/**
		 * Lo que el combate cambia del dibujo: sus casillas, sus PG si se ven y si se puede marcar (1.10, paso 11c.8a, L2). Con lo mismo, otro
		 * cambio del combate (turnos, iniciativas) no lee la nota ni maqueta la hoja; la nota, los ajustes y la ventana sí redibujan.
		 */
		let readsHp = false;
		const combatKey = (x: Combatant) => JSON.stringify([x.used ?? null, readsHp ? [x.hp, x.tempHp, x.maxHp] : null, readonly?.() === true, inNote(x)]);
		/** En un encuentro guardado, quien tiene sus usos en su nota: se ven los de ella, sin marcarlos (1.10, paso 12a). */
		const inNote = (x: Combatant) => tracker.isEncounter && this.plugin.noteUses.inNote(x, tracker.combatants);
		let drawnFor = "";
		let turn = 0;
		/** Sin nada nuevo (otro cambio del combate), no se vuelve a dibujar. */
		const draw = async () => {
			const current = find();
			if (!current) return this.close();
			// La nota se vuelve a leer: si se editó, se ve lo nuevo.
			const mine = ++turn;
			const from = combatantStatblockSource(this.plugin, current) ?? src;
			const noted = inNote(current);
			const used = noted ? await readUsed(this.plugin.app, from.file) : undefined;
			// Mientras se leía, se pidió otro dibujo: vale el último.
			if (mine !== turn) return;
			const view = readCombatantStatblock(this.plugin, current, from, used);
			readsSpells = view.readsSpells;
			readsHp = view.readsHp;
			drawnFor = combatKey(current);
			const columns = popoverFit(this.plugin, view.file, this.el).columns;
			const locked = noted || readonly?.() === true;
			await block.update(JSON.stringify({ layout: view.layout, columns, locked }), async (host, component) => {
				await drawCombatantStatblock(this.plugin, host, current, view, component, columns, locked ? null : tracker);
			});
			this.place();
		};
		void draw();
		this.followNote(src.file, () => void draw(), () => readsSpells, local);
		// Con cada cambio del combate: si cambia de statblock, se rehace entera.
		listen(() => {
			const current = find();
			if (!current) return this.close();
			if (current.statblock !== drawnPath) return rebuild();
			if (combatKey(current) !== drawnFor) void draw();
		});
	}

	/** Debajo del enlace (o encima, si no cabe), sin salirse de la ventana. */
	private place(): void {
		const win = this.el.win;
		const wide = this.el.hasClass("is-wide");
		const width = wide && this.statblockFile ? popoverFit(this.plugin, this.statblockFile, this.el).width : Math.min(wide ? STATBLOCK_WIDTH : SMALL_WIDTH, win.innerWidth - 16);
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

	/** ¿Es la que se queda abierta? */
	get isPinned(): boolean {
		return this.pinned;
	}

	/** ¿Se abrió desde este elemento? */
	isFrom(anchor: HTMLElement): boolean {
		return this.anchor === anchor;
	}

	/** Se vuelve a pedir una que ya está abierta: fijada, delante de las demás y resaltada un momento. */
	bring(): void {
		if (!this.pinned) this.setPinned(true, this.pinBtn);
		const { doc } = this.el;
		if (Array.from(doc.querySelectorAll(".strakes-link-popover")).pop() !== this.el) {
			const restoreScroll = keepScroll(this.el.querySelector<HTMLElement>(".strakes-link-popover-body") ?? this.el);
			doc.body.appendChild(this.el);
			restoreScroll();
		}
		this.el.addClass("strakes-sb-flash");
		window.setTimeout(() => this.el.removeClass("strakes-sb-flash"), 1200);
	}

	private setPinned(on: boolean, pin: HTMLElement): void {
		// La familia de antes (revisión de la 1.7): al fijar una, la espera de las demás se había cancelado al entrar.
		const oldRoot = this.root();
		this.pinned = on;
		this.el.toggleClass("is-pinned", on);
		pin.toggleClass("is-active", on);
		pin.setAttr("aria-label", on ? T("links.unpin") : T("links.pin"));
		const i = unpinnedOrder.indexOf(this);
		if (i >= 0) unpinnedOrder.splice(i, 1);
		if (on) {
			this.cancelHide();
			if (hovering === this) hovering = null;
			// Fijar una hija la separa de su madre: se queda abierta aunque la madre se cierre.
			if (this.parent?.child === this) this.parent.child = null;
			this.parent = null;
			// Las que quedan sin fijar (su madre y sus hijas) se cierran al salir de ellas, como siempre: la espera comprueba
			// al final si el ratón está en alguna.
			if (oldRoot !== this) oldRoot.scheduleHide();
			this.child?.scheduleHide();
		} else unpinnedOrder.push(this);
	}

	/** La primera de su familia sin fijar: la que lleva la espera para cerrarse (con todas sus hijas). */
	private root(): LinkPopover {
		return this.parent && !this.parent.pinned ? this.parent.root() : this;
	}

	/** Ella y sus hijas abiertas, de madre a hija. */
	private family(): LinkPopover[] {
		return [this, ...(this.child ? this.child.family() : [])];
	}

	private cancelHide(): void {
		if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
		this.hideTimer = null;
	}

	/**
	 * Cierra la familia (esta, la primera, con sus hijas) tras la espera, si para entonces el ratón no está en ninguna
	 * de sus fichas ni en el enlace que abrió la primera. Se comprueba al final porque salir del enlace de una hija, que
	 * está dentro de su madre, no es salir de la familia.
	 */
	private scheduleHide(): void {
		if (this.pinned) return;
		this.cancelHide();
		this.hideTimer = window.setTimeout(() => {
			this.hideTimer = null;
			const members = this.family();
			if (members.some((p) => p.dragging || p.el.matches(":hover")) || this.anchor.matches(":hover")) return;
			// En la vista previa de Obsidian de uno de sus `[[enlaces]]`: al salir de ella se vuelve a mirar.
			if (this.el.doc.querySelector(".hover-popover:hover")) return this.scheduleHide();
			this.close();
		}, HIDE_DELAY_MS);
	}

	close(): void {
		// Sus hijas sin fijar se cierran con ella.
		this.child?.close();
		if (this.parent?.child === this) this.parent.child = null;
		const i = unpinnedOrder.indexOf(this);
		if (i >= 0) unpinnedOrder.splice(i, 1);
		openPopovers.delete(this);
		this.cancelHide();
		for (const c of this.cleanup) c();
		this.component.unload();
		this.el.remove();
		if (hovering === this) hovering = null;
		if (this.statblockFile) forgetClosedFolds(this.plugin);
	}

	get doc(): Document {
		return this.el.doc;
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
					this.root().cancelHide();
				},
				() => {
					this.dragging = false;
					if (!this.el.matches(":hover")) this.root().scheduleHide();
				},
			),
		);
		this.place();
	}
}

/** Lo que enseña la ficha de un enlace, para no abrir dos iguales («Prone» y «Derribado» son la misma). */
function targetOf(plugin: StrakesTTRPG, tag: LinkTag): string {
	const s = plugin.settings;
	const id =
		tag.kind === "condition"
			? findCondition(tag.name, s)?.id
			: tag.kind === "weapon"
				? findWeapon(tag.name, s)?.info.id
				: tag.kind === "armor"
					? findArmor(tag.name, s)?.id
					: tag.kind === "mastery" || tag.kind === "property"
						? findRule(tag.kind, tag.name, s)?.id
						: (tag.path ?? (tag.kind === "spell" ? plugin.spells : plugin.creatures).find(tag.name, tag.source)?.path);
	return `${tag.kind}\n${id ?? tag.name}`;
}

/** Si ya hay una igual abierta en esa ventana (mejor, una fijada), la trae en lugar de abrir otra (1.11). */
function bringOpen(doc: Document, same: (p: LinkPopover) => boolean): boolean {
	const open = [...openPopovers].filter((p) => p.el.doc === doc && same(p));
	const found = open.find((p) => p.isPinned) ?? open[0];
	found?.bring();
	return !!found;
}

/** Cierra la ficha sin fijar que abrió un enlace (al abrir su nota). */
export function closePopoverOf(anchor: HTMLElement): void {
	for (const p of [...openPopovers]) if (!p.isPinned && p.isFrom(anchor)) p.close();
}

/**
 * Abre la ficha flotante de un enlace. Sin fijar: si el enlace está dentro de otra ficha, es su hija (sustituye a la
 * hija que tuviera, 1.7); si no, sustituye a la que hubiera sin fijar (con sus hijas).
 */
export function showLinkPopover(plugin: StrakesTTRPG, anchor: HTMLElement, tag: LinkTag, pinned: boolean): void {
	// Sin `instanceof`: en una ventana emergente, sus elementos son de otro `HTMLElement`.
	const hostEl = anchor.closest<HTMLElement>(".strakes-link-popover");
	const host = hostEl ? popoverOf.get(hostEl) : undefined;
	// Un enlace que ya no está (su ficha se cerró): nada.
	if (!anchor.isConnected || (host && !openPopovers.has(host))) return;
	if (pinned && bringOpen(anchor.doc, (p) => p.content.kind === "tag" && targetOf(plugin, p.content.tag) === targetOf(plugin, tag))) return;
	if (!pinned) {
		if (host) host.child?.close();
		else hovering?.close();
	}
	const p = new LinkPopover(plugin, anchor, { kind: "tag", tag }, pinned);
	if (tag.kind === "creature" || tag.kind === "spell") p.markWide();
	if (pinned) return;
	if (host) {
		p.parent = host;
		host.child = p;
	} else hovering = p;
}

/**
 * Abre la ficha flotante del nombre de una opción (maqueta de las opciones en la hoja, versión 3): como la de un enlace
 * (`showLinkPopover`), dentro de otra ficha, su hija; si no, sustituye a la que hubiera sin fijar.
 */
export function showOptionCard(plugin: StrakesTTRPG, anchor: HTMLElement, card: OptionCard, pinned: boolean): void {
	const hostEl = anchor.closest<HTMLElement>(".strakes-link-popover");
	const host = hostEl ? popoverOf.get(hostEl) : undefined;
	if (!anchor.isConnected || (host && !openPopovers.has(host))) return;
	if (pinned && bringOpen(anchor.doc, (p) => p.content.kind === "option" && p.content.card.key === card.key)) return;
	if (!pinned) {
		if (host) host.child?.close();
		else hovering?.close();
	}
	const p = new LinkPopover(plugin, anchor, { kind: "option", card }, pinned);
	if (pinned) return;
	if (host) {
		p.parent = host;
		host.child = p;
	} else hovering = p;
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
