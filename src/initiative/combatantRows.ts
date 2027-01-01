import { Menu, setIcon, setTooltip, TFile } from "obsidian";
import { notify } from "../ui/notify";
import { showMenu } from "../ui/menu";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { Combatant, Portrait } from "../types";
import { labelAbove } from "../ui/controls";
import { nameField } from "./nameText";
import { editPortrait, memoryKey, recalledPortrait, renderPortrait, splitName } from "./portrait";
import { renderConditionChips, showConditionMenu } from "./conditionUi";
import { isDefeatedEnemy } from "./conditions";
import { InitiativeTracker, lastNumber, parseInitiative, parseQuickHp } from "./tracker";
import { showCombatantStatblock, showStatblockFile } from "../links/linkPopover";
import { openStatblockEditor } from "../statblock/StatblockEditorView";
import { addedInitiative, rollText, StatblockStats, statblockStats } from "./statblockLink";
import { changeCombatantStatblock } from "./changeStatblock";
import { StatblockChoice, StatblockPickerModal, StatblockSuggest } from "./statblockPicker";
import { nameFromNote } from "../statblock/data";

/**
 * Las filas de los combatientes y el formulario para añadir del tracker (`InitiativeView`). El menú de la fila
 * (`rowMenu`) y el del pergamino (`linkedStatblockMenu`) los usa también el editor de la ventana Encuentros, con el
 * tracker de un encuentro. (Hasta el 2026-11-28, el editor usaba estas filas, con un modo encuentro y un candado; se
 * quitaron en el paso 9: el editor tiene su tabla.)
 */
export interface RowsContext {
	plugin: StrakesTTRPG;
	tracker: InitiativeTracker;
	/**
	 * Modo bloqueado del combate (1.5.1, paso 7, idea del desarrollador: no tocar nada sin querer, sobre todo en
	 * pantallas pequeñas). Se puede: el campo rápido de PG, las condiciones, el monitor, el turno, ver el statblock y poner
	 * la iniciativa que falte (1.12); no: nombre, iniciativa ya puesta, PG y máximos escritos, CA, retrato, elegir
	 * statblock ni el menú ⋯.
	 */
	locked?: boolean;
}

/** PG medios, modificador de iniciativa y nombre del statblock de una nota (null si no existe). */
export function statblockStatsAt(plugin: StrakesTTRPG, path: string | undefined): StatblockStats | null {
	const file = path ? plugin.app.vault.getAbstractFileByPath(path) : null;
	if (!(file instanceof TFile)) return null;
	const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
	const s = plugin.settings;
	const stats = statblockStats(fm && typeof fm === "object" ? (fm as Record<string, unknown>) : {}, nameFromNote(file.basename, [s.statblockPrefix, s.pcPrefix], s.statblockSuffix), s);
	return stats.pc && s.pcInitiative === "empty" ? { ...stats, waits: true } : stats;
}

/**
 * ¿Este Enter es para elegir una sugerencia (paso 9)? Con la lista abierta, o justo después de elegir una (`pickedAt`),
 * no debe enviar nada: si no, se añadía o se guardaba con lo escrito a medias.
 */
export function enterPicksSuggestion(e: KeyboardEvent, pickedAt: number): boolean {
	return e.isComposing || Date.now() - pickedAt < 300 || !!(e.target as HTMLElement).doc.querySelector(".suggestion-container");
}

/** Icono de un campo (1.5.1: el corazón de los PG, el ± del campo rápido, el escudo de la CA), en gris. */
function fieldIcon(parent: HTMLElement, icon: string, tooltip: string): HTMLElement {
	const el = parent.createSpan("strakes-init-field-icon");
	setIcon(el, icon);
	setTooltip(el, tooltip);
	return el;
}

export function iconButton(parent: HTMLElement, icon: string, tooltip: string, onClick: (evt: MouseEvent) => unknown, cls = ""): HTMLElement {
	const b = parent.createEl("button", { cls: `clickable-icon strakes-icon-btn ${cls}` });
	setIcon(b, icon);
	setTooltip(b, tooltip);
	b.onclick = (evt) => void onClick(evt);
	return b;
}

export function renderCombatantRow(parent: HTMLElement, ctx: RowsContext, c: Combatant): void {
	const { plugin, tracker } = ctx;
	const app = plugin.app;
	const locked = !!ctx.locked;
	const isCurrent = tracker.state.currentId === c.id;
	const row = parent.createDiv("strakes-init-row");
	row.toggleClass("is-locked", locked);
	row.toggleClass("is-current", isCurrent);
	row.toggleClass("is-player", c.isPlayer);
	row.toggleClass("is-hidden", c.hidden);
	row.toggleClass("is-down", isDefeatedEnemy(tracker.withHp(c), plugin.settings));

	// El turno: clic en el borde de la izquierda (2026-11-28, sustituye al círculo).
	const strip = row.createDiv("strakes-init-strip");
	setTooltip(strip, T("initiativeView.setAsCurrentTurn"));
	strip.onclick = () => tracker.setCurrent(c.id);

	// Línea 1 (disposición del 2026-11-28, como la del formulario de alta): retrato, statblock, nombre, iniciativa y ⋯.
	const line1 = row.createDiv("strakes-init-line");

	// Miniatura del retrato: clic para elegirlo o encuadrarlo.
	const thumb = line1.createEl("button", { cls: "strakes-init-thumb" });
	renderPortrait(app, thumb, c);
	// Con el candado cerrado no se puede cambiar: el texto no invita a hacerlo (1.12, 2.12).
	if (locked) setTooltip(thumb, c.portrait ? T("encounters.colPortraitFull") : T("initiativeView.noPortrait"));
	else setTooltip(thumb, c.portrait ? T("initiativeView.portraitClickToFrameOr") : T("initiativeView.addAPortraitForCards"));
	thumb.onclick = () => {
		if (!locked) editPortrait(app, c.portrait, (p) => tracker.setPortrait(c.id, p), c.name);
	};

	// Su statblock (1.5): con uno, el pergamino resaltado (el color del texto) abre su ficha flotante (con sus propias
	// casillas); sin él, gris, elegir uno.
	if (c.statblock) {
		const sbName = c.statblock.split("/").pop()?.replace(/\.md$/i, "") ?? c.statblock;
		const sbBtn = iconButton(line1, "scroll-text", T("initiativeView.showStatblock", { name: sbName }), (evt) => showCombatantStatblock(plugin, evt.currentTarget as HTMLElement, c.id, tracker));
		sbBtn.addClass("strakes-init-sb", "is-linked");
	} else {
		const choose = iconButton(line1, "scroll-text", T("initiativeView.chooseStatblockMenu"), () => chooseStatblock(ctx, c)) as HTMLButtonElement;
		choose.addClass("strakes-init-sb");
		choose.disabled = locked;
	}

	const name = nameField(line1, "strakes-init-name", c.name);
	name.onchange = () => tracker.update(c.id, { name: name.value.trim() || c.name });

	const initShown = c.initiative !== null ? String(c.initiative) : "";
	const init = line1.createEl("input", { type: "text", cls: "strakes-init-num", value: initShown });
	setTooltip(init, T("initiativeView.initiativeNumberModOrDice"));
	init.onchange = () => {
		// Vacía, se queda vacía (Z4); «−1» es un modificador, como «+2» (Z3).
		if (!init.value.trim()) return tracker.update(c.id, { initiative: null }, true);
		const r = parseInitiative(init.value);
		if (!r) {
			notify(T("initiativeView.invalidInitiative"));
			init.value = initShown;
			return;
		}
		if (!/^\d+$/.test(init.value.trim())) notify(`${c.name}: ${r.detail}`);
		tracker.update(c.id, { initiative: r.value }, true);
	};

	// Oculto: el monitor (1.12; antes, un ojo) entre la iniciativa y ⋯ (1.5.1, pedido del desarrollador el 2026-11-30; antes, al final de la línea 2).
	const eye = iconButton(line1, c.hidden ? "monitor-off" : "monitor", c.hidden ? T("initiativeView.showToPlayers") : T("initiativeView.hideFromPlayers"), () => tracker.update(c.id, { hidden: !c.hidden }));
	eye.toggleClass("is-off", c.hidden);
	// ⋯: con el candado cerrado no sale (1.5.1, pedido del desarrollador el 2026-11-30: así el nombre gana sitio).
	if (!locked) iconButton(line1, "more-horizontal", T("initiativeView.options"), (evt) => rowMenu(evt, ctx, c));

	const line2 = row.createDiv("strakes-init-line strakes-init-stats");
	// PG: actuales (temporales) / máximos, con el corazón delante (1.5.1, iconos en gris).
	const hpWrap = line2.createDiv("strakes-init-hp");
	fieldIcon(hpWrap, "heart", T("initiativeView.hp"));
	// Vacíos, valen los de su statblock, en gris (1.12, 2c).
	const own = tracker.withHp(c);
	const hp = hpWrap.createEl("input", { type: "text", value: c.hp === null ? "" : String(c.hp), attr: { placeholder: String(own.hp ?? "") } });
	setTooltip(hp, T("initiativeView.currentHpYouCanAlso"));
	hp.onchange = () => {
		const v = hp.value.trim();
		if (v === "") return tracker.update(c.id, { hp: null });
		const delta = v.match(/^([+\-−])\s*(\d+)$/);
		if (delta && own.hp !== null) {
			const n = parseInt(delta[2], 10);
			return delta[1] === "+" ? tracker.heal(c.id, n) : tracker.damage(c.id, n);
		}
		// Lo que no se entiende («15t»), con aviso y el valor de antes (1.11, 2.1).
		if (!delta && !/^\d+$/.test(v)) {
			notify(T("initiativeView.invalidHp"));
			hp.value = c.hp === null ? "" : String(c.hp);
			return;
		}
		const n = delta ? (delta[1] === "+" ? 1 : -1) * parseInt(delta[2], 10) : parseInt(v, 10);
		// Los máximos en gris siguen así, salvo que no alcancen a lo escrito.
		tracker.update(c.id, { hp: n, maxHp: c.maxHp ?? (own.maxHp !== null && n <= own.maxHp ? null : n) });
	};
	if (c.tempHp) {
		const temp = hpWrap.createSpan({ cls: "strakes-init-temp", text: `(${c.tempHp})` });
		setTooltip(temp, T("initiativeView.temporaryHpLostBeforeHp"));
		temp.oncontextmenu = (e) => {
			e.preventDefault();
			tracker.setTempHp(c.id, 0);
		};
	}
	hpWrap.createSpan({ text: "/" });
	const max = hpWrap.createEl("input", { type: "text", value: c.maxHp === null ? "" : String(c.maxHp), attr: { placeholder: String(own.maxHp ?? "") } });
	setTooltip(max, T("initiativeView.maxHp"));
	max.onchange = () => {
		const v = max.value.trim();
		if (v && !/^\d+$/.test(v)) {
			notify(T("encounters.invalidNumber"));
			max.value = c.maxHp === null ? "" : String(c.maxHp);
			return;
		}
		tracker.update(c.id, { maxHp: v ? parseInt(v, 10) : null });
	};

	// Campo rápido de PG (1.5.1, paso 5): «+51» cura, «36» o «−36» daña, «T12» da temporales, con Intro. Con el
	// ajuste `hpButtons`, además los botones de antes detrás: curar (+ verde), dañar (− rojo), temporales (T azul).
	// Luego, las condiciones.
	const amountWrap = line2.createDiv("strakes-init-amount");
	fieldIcon(amountWrap, "diff", T("initiativeView.quickHp"));
	const amount = amountWrap.createEl("input", { type: "text", cls: "strakes-init-amount-input" });
	setTooltip(amount, T("initiativeView.quickHpTip"));
	amount.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		const q = parseQuickHp(amount.value);
		if (!q) {
			notify(T("initiativeView.quickHpInvalid"));
			return;
		}
		amount.value = "";
		if (q.kind === "heal") tracker.heal(c.id, q.amount);
		else if (q.kind === "temp") tracker.setTempHp(c.id, q.amount);
		else tracker.damage(c.id, q.amount);
	});
	const apply = (fn: (n: number) => void) => {
		const n = parseQuickHp(amount.value)?.amount ?? NaN;
		if (isNaN(n) || n <= 0) {
			notify(T("initiativeView.enterAnAmountGreaterThan"));
			amount.focus();
			return;
		}
		amount.value = "";
		fn(n);
	};
	const hpButton = (cls: string, text: string, tip: string, fn: (n: number) => void) => {
		const b = amountWrap.createEl("button", { cls: `strakes-hp-btn ${cls}`, text });
		setTooltip(b, tip);
		b.onclick = () => apply(fn);
	};
	if (plugin.settings.hpButtons) {
		hpButton("is-heal", "+", T("initiativeView.heal"), (n) => tracker.heal(c.id, n));
		hpButton("is-damage", "−", T("initiativeView.damageTemporaryHpIsLost"), (n) => tracker.damage(c.id, n));
		hpButton("is-temp", "T", T("initiativeView.temporaryHpDoesntStackReplaces"), (n) => tracker.setTempHp(c.id, n));
	}
	// CA (1.5.1, paso 6; maqueta A del 2026-11-30): el escudo y un campo. Vacío, la de su statblock (en gris).
	const acWrap = line2.createDiv("strakes-init-ac-wrap");
	fieldIcon(acWrap, "shield", T("initiativeView.ac"));
	const sbAc = statblockStatsAt(plugin, c.statblock)?.ac;
	const ac = acWrap.createEl("input", { type: "text", cls: "strakes-init-ac", value: c.ac !== undefined ? String(c.ac) : "", attr: { placeholder: sbAc !== undefined ? String(sbAc) : "", inputmode: "numeric" } });
	setTooltip(ac, T("initiativeView.acTip"));
	ac.onchange = () => {
		const v = ac.value.trim();
		if (!v) return tracker.update(c.id, { ac: undefined });
		if (!/^\d+$/.test(v)) {
			notify(T("initiativeView.invalidAc"));
			ac.value = c.ac !== undefined ? String(c.ac) : "";
			return;
		}
		tracker.update(c.id, { ac: parseInt(v, 10) });
	};

	// Condiciones (2026-11-28: un solo icono; desde la 1.5.1, detrás de la CA).
	iconButton(line2, "flask-conical", T("initiativeView.addOrRemoveConditions"), (evt) => showConditionMenu(evt, c, plugin, tracker)).addClass("strakes-init-flask");

	for (const [k, el] of Object.entries({ init, name, hp, max, amount, ac })) el.dataset.focusKey = `${c.id}:${k}`;
	// Bloqueado: se leen, pero no se escriben (el campo rápido, sí; la iniciativa, mientras falte).
	for (const el of [name, hp, max, ac]) el.readOnly = locked;
	init.readOnly = locked && c.initiative !== null;

	// Condiciones: iconos (cursor = nombre, clic = descripción, clic derecho = quitar). La línea, solo si tiene alguna
	// (2026-11-28; se añaden con el matraz de la línea 2).
	const line3 = row.createDiv("strakes-init-line strakes-init-conds");
	renderConditionChips(line3, c, { interactive: true, details: true, plugin, tracker });
	if (!line3.childElementCount) line3.remove();
}

/**
 * El menú del pergamino con un statblock elegido (formulario de alta y fila de añadir de los encuentros, 2026-11-28):
 * verlo (su ficha flotante), editarlo (su formulario), cambiarlo o quitarlo.
 */
export function linkedStatblockMenu(plugin: StrakesTTRPG, evt: MouseEvent, anchor: HTMLElement, file: TFile, change: () => void, remove: () => void): void {
	const m = new Menu();
	m.addItem((i) => i.setTitle(T("initiativeView.statblockView")).setIcon("scroll-text").onClick(() => showStatblockFile(plugin, anchor, file.path)));
	m.addItem((i) => i.setTitle(T("initiativeView.statblockEdit")).setIcon("pencil").onClick(() => void openStatblockEditor(plugin, file)));
	m.addItem((i) => i.setTitle(T("initiativeView.changeStatblock")).setIcon("replace").onClick(change));
	m.addItem((i) => i.setTitle(T("initiativeView.unlinkStatblock")).setIcon("unlink").onClick(remove));
	showMenu(m, evt);
}

/** Elegir o cambiar el statblock de un combatiente (su menú, o el pergamino atenuado de una fila sin statblock). */
function chooseStatblock(ctx: RowsContext, c: Combatant): void {
	const { plugin, tracker } = ctx;
	new StatblockPickerModal(plugin.app, plugin, (choice) => void changeCombatantStatblock(plugin, tracker, c.id, choice.file.path)).open();
}

/** El menú ⋮ de una fila (también en la tabla del editor de encuentros). */
export function rowMenu(evt: MouseEvent, ctx: RowsContext, c: Combatant): void {
	const { plugin, tracker } = ctx;
	const app = plugin.app;
	// Los encuentros no guardan retratos: el suyo es el recordado, como en su miniatura (1.11, 2.8).
	const portrait = tracker.isEncounter ? recalledPortrait(plugin, c) : c.portrait;
	const m = new Menu();
	m.addItem((i) => i.setTitle(T("initiativeView.currentTurn")).setIcon("play").onClick(() => tracker.setCurrent(c.id)));
	m.addItem((i) =>
		i
			.setTitle(portrait ? T("initiativeView.frameOrChangePortrait") : T("initiativeView.addPortrait"))
			.setIcon("image")
			.onClick(() => editPortrait(app, portrait, (p) => tracker.setPortrait(c.id, p), c.name)),
	);
	// Statblock (1.5): elegirlo o cambiarlo en pleno combate (enemigos con dos fases).
	m.addItem((i) =>
		i
			.setTitle(c.statblock ? T("initiativeView.changeStatblock") : T("initiativeView.chooseStatblockMenu"))
			.setIcon(c.statblock ? "replace" : "scroll-text")
			.onClick(() => chooseStatblock(ctx, c)),
	);
	m.addItem((i) =>
		i
			.setTitle(c.isPlayer ? T("initiativeView.markAsEnemy") : T("initiativeView.markAsPcAlly"))
			.setIcon("user")
			.onClick(() => tracker.update(c.id, { isPlayer: !c.isPlayer })),
	);
	m.addItem((i) =>
		i
			.setTitle(c.hidden ? T("initiativeView.showToPlayers") : T("initiativeView.hideFromPlayers"))
			.setIcon(c.hidden ? "monitor" : "monitor-off")
			.onClick(() => tracker.update(c.id, { hidden: !c.hidden })),
	);
	m.addItem((i) =>
		i
			.setTitle(T("initiativeView.duplicate"))
			.setIcon("copy")
			.onClick(() => {
				tracker.duplicate(c.id);
			}),
	);
	m.addItem((i) => i.setTitle(T("initiativeView.moveUp")).setIcon("arrow-up").onClick(() => tracker.move(c.id, -1)));
	m.addItem((i) => i.setTitle(T("initiativeView.moveDown")).setIcon("arrow-down").onClick(() => tracker.move(c.id, 1)));
	m.addSeparator();
	// En un encuentro, como la × de su fila (P14; 1.12, punto 49).
	m.addItem((i) => i.setTitle(T(tracker.isEncounter ? "encounters.removeCombatant" : "initiativeView.remove")).setWarning(true).setIcon(tracker.isEncounter ? "x" : "trash-2").onClick(() => tracker.remove(c.id)));
	showMenu(m, evt);
}

/**
 * Formulario para añadir combatientes al tracker. Devuelve `focus` (el nombre). Deshacer y rehacer van en la
 * cabecera del tracker y deshacen todo (2026-11-28). (El modo encuentro se quitó en el paso 9: la ventana Encuentros
 * tiene su fila de añadir.)
 */
export function buildAddForm(form: HTMLElement, ctx: RowsContext): { focus: () => void } {
	const { plugin, tracker } = ctx;
	const app = plugin.app;
	// Título y, a su lado, Añadir (1.5.1, pedido del desarrollador el 2026-11-30; antes, al final de la línea 2).
	const title = form.createDiv("strakes-init-add-title");
	title.createSpan({ cls: "strakes-init-add-label", text: T("initiativeView.addCombatant") });
	const addBtn = title.createEl("button", { text: T("initiativeView.add"), cls: "mod-cta" });
	const r1 = form.createDiv("strakes-init-line");
	// Statblock vinculado (1.5, §11): elegido en las sugerencias del nombre o con el pergamino. Da los PG
	// medios y el modificador de iniciativa (como textos de ejemplo de sus campos) y el retrato recordado.
	let linked: { file: TFile; stats: StatblockStats } | null = null;
	// Retrato del formulario: el elegido aquí o, si no, el último usado (por statblock o por nombre).
	let formPortrait: Portrait | undefined;
	// «Quitar retrato» en el formulario: para qué clave de memoria se quitó. Mientras siga siendo esa, no
	// se usa el retrato recordado; al añadir, se olvida.
	let removedFor: string | null = null;
	// PJ/Aliado y Oculto: botones con su icono (2026-11-28, como en las tablas de los encuentros).
	// Sin tocarlo, PJ/Aliado sigue a la hoja elegida (1.10, paso 13).
	let isPlayer = false;
	let playerTouched = false;
	let hidden = false;
	const formBase = () => splitName(name.value.trim() || linked?.stats.name || "").base;
	const owner = () => ({ name: formBase(), statblock: linked?.file.path });
	const removedHere = () => removedFor !== null && removedFor === memoryKey(plugin, owner());
	const thumb = r1.createEl("button", { cls: "strakes-init-thumb" });
	const refreshThumb = () => {
		const base = formBase();
		const shown = formPortrait ?? (base && !removedHere() ? recalledPortrait(plugin, owner()) : null);
		thumb.empty();
		if (shown) {
			renderPortrait(app, thumb, { name: base, isPlayer, portrait: shown } as Combatant);
			setTooltip(thumb, formPortrait ? T("initiativeView.chosenPortraitClickToChange") : T("initiativeView.rememberedPortraitForClickTo", { base }));
		} else {
			thumb.removeClass("strakes-portrait", "is-ally", "is-enemy");
			setIcon(thumb, "image-plus");
			setTooltip(thumb, T("initiativeView.portraitForCardsMode"));
		}
	};
	thumb.onclick = () => {
		const base = formBase();
		editPortrait(
			app,
			formPortrait ?? (base && !removedHere() ? recalledPortrait(plugin, owner()) : null),
			(p) => {
				formPortrait = p ?? undefined;
				removedFor = p ? null : memoryKey(plugin, owner());
				refreshThumb();
			},
			base,
		);
	};
	// Disposición del 2026-11-28: línea 1, retrato, statblock, nombre e iniciativa (como la fila de un combatiente);
	// línea 2, cantidad, PG y CA a la izquierda, y PJ/Aliado a la derecha (1.5.1: Oculto pasó a la línea 1 y Añadir, al título).
	// El pergamino: sin statblock, gris, elegir uno; con uno (resaltado), verlo, editarlo, cambiarlo o quitarlo
	// (sustituye a la línea con el statblock elegido debajo del nombre).
	const openPicker = () =>
		new StatblockPickerModal(app, plugin, (c) => {
			setLinked(c);
			if (!name.value.trim()) name.value = linked?.stats.name ?? "";
			refreshThumb();
			name.focus();
		}).open();
	const pick = iconButton(r1, "scroll-text", T("initiativeView.chooseStatblock"), (evt) => {
		const file = linked?.file;
		if (!file) return openPicker();
		linkedStatblockMenu(plugin, evt, pick, file, openPicker, () => {
			setLinked(null);
			refreshThumb();
		});
	});
	pick.addClass("strakes-init-pick");
	// Cada campo, con su nombre encima (1.12, 2c); dentro, en gris, solo lo que se tomará si se deja vacío (`setLinked`).
	const name = labelAbove(r1, T("encounters.name")).createEl("input", { type: "text", cls: "strakes-init-name" });
	name.addEventListener("change", refreshThumb);
	const init = labelAbove(r1, T("encounters.colInitiative"), "is-init").createEl("input", { type: "text", cls: "strakes-init-num" });
	setTooltip(init, T("initiativeView.numberModRolls1d20Mod"));
	// Oculto, junto a la iniciativa (1.5.1, 2026-11-30: como el de la fila de un combatiente).
	const hidBtn = iconButton(r1, "monitor", T("initiativeView.hideFromPlayers"), () => {
		hidden = !hidden;
		refreshFlags();
	});
	const r2 = form.createDiv("strakes-init-line");
	const qty = labelAbove(r2, T("encounters.colCount")).createEl("input", { type: "text", cls: "strakes-init-qty", attr: { placeholder: "1", inputmode: "numeric" } });
	setTooltip(qty, T("initiativeView.quantity"));
	const hp = labelAbove(r2, T("initiativeView.hp")).createEl("input", { type: "text", cls: "strakes-init-add-hp" });
	const ac = labelAbove(r2, T("initiativeView.ac")).createEl("input", { type: "text", cls: "strakes-init-add-ac", attr: { inputmode: "numeric" } });
	setTooltip(ac, T("initiativeView.acTip"));
	const pjBtn = iconButton(r2, "user", T("initiativeView.markAsPcAlly"), () => {
		isPlayer = !isPlayer;
		playerTouched = true;
		refreshFlags();
		refreshThumb();
	});
	pjBtn.addClass("strakes-init-pj");
	const refreshFlags = () => {
		pjBtn.toggleClass("is-active", isPlayer);
		setIcon(hidBtn, hidden ? "monitor-off" : "monitor");
		hidBtn.toggleClass("is-off", hidden);
		setTooltip(hidBtn, hidden ? T("initiativeView.showToPlayers") : T("initiativeView.hideFromPlayers"));
		setTooltip(pjBtn, isPlayer ? T("initiativeView.markAsEnemy") : T("initiativeView.markAsPcAlly"));
	};
	/** Vincula un statblock (o lo quita): campos de ejemplo, el pergamino y el retrato. */
	const setLinked = (c: StatblockChoice | null) => {
		linked = null;
		if (c) {
			const stats = statblockStatsAt(plugin, c.file.path);
			if (stats) linked = { file: c.file, stats };
		}
		const st = linked?.stats;
		// En gris, lo que se tomará si se dejan vacíos: «52», «1d20 + 2». Un PJ que espera su tirada, nada.
		name.placeholder = st?.name ?? "";
		hp.placeholder = st?.hp !== undefined ? String(st.hp) : "";
		ac.placeholder = st?.ac !== undefined ? String(st.ac) : "";
		init.placeholder = st?.waits ? "" : rollText(st?.initiative);
		if (!playerTouched) isPlayer = st?.pc === true;
		refreshFlags();
		pick.toggleClass("is-linked", !!linked);
		setTooltip(pick, linked ? T("initiativeView.linkedStatblock", { name: linked.file.basename }) : T("initiativeView.chooseStatblock"));
	};
	// Enter al elegir una sugerencia del nombre no envía el formulario (paso 9): ni con la lista abierta ni justo después.
	let pickedAt = 0;
	new StatblockSuggest(app, name, plugin, (c) => {
		pickedAt = Date.now();
		setLinked(c);
		name.value = linked?.stats.name ?? c.name;
		refreshThumb();
	});
	setLinked(null);
	refreshThumb();

	const submit = () => {
		// Sin nombre escrito, el de la criatura del statblock elegido.
		const base = name.value.trim() || linked?.stats.name || "";
		if (!base) {
			notify(T("initiativeView.enterAName"));
			return;
		}
		// Cantidad (1.5; sustituye a «Goblin x3»): vacía, 1; hasta 30.
		const raw = qty.value.trim();
		const count = raw === "" ? 1 : /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
		if (!(count >= 1)) {
			notify(T("initiativeView.quantityAtLeastOne"));
			return;
		}
		const total = Math.min(count, 30);
		// Sin retrato elegido: el tracker usa el último recordado para ese nombre, salvo que se haya quitado en el formulario
		// (null = sin retrato). Cada uno con su copia.
		const portrait = () => (formPortrait ? { portrait: { ...formPortrait } } : removedHere() ? { portrait: null } : {});
		const statblock = linked ? { statblock: linked.file.path } : {};
		const rolls: string[] = [];
		// PG e iniciativa: lo escrito o, vacíos, los del statblock (PG medios; 1d20 + su modificador).
		const hpText = hp.value.trim();
		if (hpText && !/^\d+$/.test(hpText)) {
			notify(T("encounters.invalidNumber"));
			return;
		}
		const hpN = hpText ? parseInt(hpText, 10) : (linked?.stats.hp ?? NaN);
		const initText = addedInitiative(init.value, linked?.stats);
		// CA: escrita, se queda; vacía, la de su statblock.
		const acText = ac.value.trim();
		if (acText && !/^\d+$/.test(acText)) {
			notify(T("initiativeView.invalidAc"));
			return;
		}
		const acValue = acText ? { ac: parseInt(acText, 10) } : {};
		// Validar antes de añadir nada, para no dejar un grupo a medias.
		if (initText !== null && !parseInitiative(initText)) {
			notify(T("initiativeView.invalidInitiative"));
			return;
		}
		// Varios, numerados detrás de los que ya haya con ese nombre, como al cargar un encuentro (1.11, 2.6).
		const group = splitName(base).base;
		const start = total > 1 ? lastNumber(group, tracker.combatants.map((c) => c.name)) : 0;
		for (let k = 1; k <= total; k++) {
			const own = total > 1 ? `${group} ${start + k}` : base;
			const r = initText === null ? null : parseInitiative(initText)!;
			if (r && !/^\d+$/.test(initText!.trim())) rolls.push(`${own}: ${r.detail}`);
			const added = tracker.add({
				name: own,
				initiative: r?.value ?? null,
				hp: isNaN(hpN) ? null : hpN,
				maxHp: isNaN(hpN) ? null : hpN,
				isPlayer,
				hidden,
				...statblock,
				...acValue,
				...portrait(),
			});
			// Con los PG escritos valen esos, no los de su nota (1.10, paso 12a).
			if (hp.value.trim()) plugin.noteUses.keepHp(added.id);
		}
		// Retrato quitado en el formulario: se olvida también el recordado para ese nombre
		// (como al quitarlo desde una fila).
		if (removedHere()) delete plugin.settings.portraitMemory[memoryKey(plugin, owner())];
		if (rolls.length) notify(rolls.join("\n"), 6000);
		name.value = "";
		init.value = "";
		hp.value = "";
		ac.value = "";
		qty.value = "";
		// PJ/Aliado se desmarca solo tras cada alta (Oculto no, para evitar sorpresas).
		playerTouched = false;
		setLinked(null);
		formPortrait = undefined;
		removedFor = null;
		refreshThumb();
		name.focus();
	};
	addBtn.onclick = submit;
	for (const el of [name, init, hp, ac, qty])
		el.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || (el === name ? enterPicksSuggestion(e, pickedAt) : e.isComposing)) return;
			submit();
		});
	return { focus: () => name.focus() };
}
