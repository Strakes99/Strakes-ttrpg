import { Menu, Notice, setIcon, setTooltip, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { Combatant, Portrait } from "../types";
import { editPortrait, memoryKey, recalledPortrait, renderPortrait, splitName } from "./portrait";
import { renderConditionChips, showConditionMenu } from "./conditionUi";
import { isDefeatedEnemy } from "./conditions";
import { InitiativeTracker, parseInitiative } from "./tracker";
import { showCombatantStatblock } from "../links/linkPopover";
import { initiativeInput, signedMod, StatblockStats, statblockStats } from "./statblockLink";
import { StatblockChoice, StatblockPickerModal, StatblockSuggest } from "./statblockPicker";
import { nameFromNote } from "../statblock/data";

/**
 * Las filas de los combatientes y el formulario para añadir, **compartidos** por el tracker (`InitiativeView`) y
 * por un encuentro guardado abierto en la ventana Encuentros (1.5, paso 7: «las mismas filas del tracker»).
 *
 * En un encuentro (`tracker.isEncounter`): la iniciativa y los PG pueden quedar vacíos (al cargarlo, se tira la
 * iniciativa y salen los PG medios del statblock, que se ven como texto de ejemplo), hay un campo de cantidad
 * («×4») y el turno se puede quitar (clic otra vez en el del turno). Con el **candado** cerrado (`locked`), todo se
 * ve pero no se cambia.
 */
export interface RowsContext {
	plugin: StrakesTTRPG;
	tracker: InitiativeTracker;
	/** Encuentro guardado con el candado cerrado: solo lectura. */
	locked?: () => boolean;
}

/** PG medios, modificador de iniciativa y nombre del statblock de una nota (null si no existe). */
export function statblockStatsAt(plugin: StrakesTTRPG, path: string | undefined): StatblockStats | null {
	const file = path ? plugin.app.vault.getAbstractFileByPath(path) : null;
	if (!(file instanceof TFile)) return null;
	const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
	const s = plugin.settings;
	return statblockStats(fm && typeof fm === "object" ? (fm as Record<string, unknown>) : {}, nameFromNote(file.basename, s.statblockPrefix, s.statblockSuffix));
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
	const encounter = tracker.isEncounter;
	const locked = ctx.locked?.() === true;
	const stats = encounter ? statblockStatsAt(plugin, c.statblock) : null;
	const isCurrent = tracker.state.currentId === c.id;
	const row = parent.createDiv("strakes-init-row");
	row.toggleClass("is-current", isCurrent);
	row.toggleClass("is-player", c.isPlayer);
	row.toggleClass("is-hidden", c.hidden);
	row.toggleClass("is-down", isDefeatedEnemy(c, plugin.settings));
	row.toggleClass("is-locked", locked);

	const line1 = row.createDiv("strakes-init-line");
	const turn = line1.createDiv("strakes-init-turn");
	setIcon(turn, isCurrent ? "play" : "circle");
	if (!locked) {
		setTooltip(turn, encounter && isCurrent ? T("encounters.clearTurn") : T("initiativeView.setAsCurrentTurn"));
		// En un encuentro, el turno es opcional: clic en el del turno lo quita.
		turn.onclick = () => tracker.setCurrent(encounter && isCurrent ? null : c.id);
	}

	// Miniatura del retrato: clic para elegirlo o encuadrarlo. En un encuentro sin retrato guardado, se ve el
	// recordado (el que tendrá al cargarlo), sin guardarlo.
	const thumb = line1.createEl("button", { cls: "strakes-init-thumb" });
	const shown = encounter && c.portrait === undefined ? { ...c, portrait: recalledPortrait(plugin, c) } : c;
	renderPortrait(app, thumb, shown);
	if (!locked) {
		setTooltip(thumb, c.portrait ? T("initiativeView.portraitClickToFrameOr") : T("initiativeView.addAPortraitForCards"));
		thumb.onclick = () => editPortrait(app, c.portrait, (p) => tracker.setPortrait(c.id, p), c.name);
	}

	const initText = c.initiative !== null ? String(c.initiative) : encounter && c.initiativeMod !== undefined ? signedMod(c.initiativeMod) : "";
	const init = line1.createEl("input", { type: "text", cls: "strakes-init-num", value: initText });
	if (encounter) init.placeholder = stats?.initiative !== undefined ? `Init (${signedMod(stats.initiative)})` : "Init";
	setTooltip(init, encounter ? T("encounters.initiativeTip") : T("initiativeView.initiativeNumberModOrDice"));
	init.onchange = () => {
		// En un encuentro: vacía, se tira con el modificador del statblock; «+3» / «-1», con ese modificador (al cargarlo).
		const typed = init.value.trim().replace("−", "-");
		if (encounter && !typed) return tracker.update(c.id, { initiative: null, initiativeMod: undefined }, true);
		if (encounter && /^[+-]\d+$/.test(typed)) return tracker.update(c.id, { initiative: null, initiativeMod: parseInt(typed, 10) }, true);
		const r = parseInitiative(init.value);
		if (!r) {
			new Notice(T("initiativeView.invalidInitiative"));
			return;
		}
		if (!/^-?\d+$/.test(init.value.trim())) new Notice(`${c.name}: ${r.detail}`);
		tracker.update(c.id, { initiative: r.value, ...(encounter ? { initiativeMod: undefined } : {}) }, true);
	};

	const name = line1.createEl("input", { type: "text", cls: "strakes-init-name", value: c.name });
	name.onchange = () => tracker.update(c.id, { name: name.value.trim() || c.name });

	// Cantidad (solo en un encuentro): «Goblin», 4 → «Goblin 1…4» al cargarlo.
	let count: HTMLInputElement | null = null;
	if (encounter) {
		line1.createSpan({ cls: "strakes-init-times", text: "×" });
		count = line1.createEl("input", { type: "text", cls: "strakes-init-qty", value: c.count && c.count > 1 ? String(c.count) : "", attr: { placeholder: "1", inputmode: "numeric" } });
		setTooltip(count, T("initiativeView.quantity"));
		const el = count;
		el.onchange = () => {
			const n = parseInt(el.value, 10);
			if (el.value.trim() && !(n >= 1)) {
				new Notice(T("initiativeView.quantityAtLeastOne"));
				el.value = c.count && c.count > 1 ? String(c.count) : "";
				return;
			}
			tracker.update(c.id, { count: n > 1 ? Math.min(n, 30) : undefined });
		};
	}

	// Su statblock (1.5): la ventanita, con sus propias casillas (con el candado cerrado, solo se ven).
	if (c.statblock) {
		const sbName = c.statblock.split("/").pop()?.replace(/\.md$/i, "") ?? c.statblock;
		const sbBtn = iconButton(line1, "scroll-text", T("initiativeView.showStatblock", { name: sbName }), (evt) =>
			showCombatantStatblock(plugin, evt.currentTarget as HTMLElement, c.id, tracker, ctx.locked),
		);
		sbBtn.addClass("strakes-init-sb");
	}

	if (!locked) iconButton(line1, "more-horizontal", T("initiativeView.options"), (evt) => rowMenu(evt, ctx, c));

	const line2 = row.createDiv("strakes-init-line strakes-init-stats");
	// PG: actuales (temporales) / máximos
	const hpWrap = line2.createDiv("strakes-init-hp");
	setIcon(hpWrap.createSpan("strakes-init-stat-icon"), "heart");
	const hpHint = stats?.hp !== undefined ? `${T("initiativeView.hp")} (${stats.hp})` : T("initiativeView.hp");
	const hp = hpWrap.createEl("input", { type: "text", value: c.hp === null ? "" : String(c.hp), attr: { placeholder: hpHint } });
	setTooltip(hp, encounter ? T("encounters.hpTip") : T("initiativeView.currentHpYouCanAlso"));
	hp.onchange = () => {
		const v = hp.value.trim();
		if (v === "") return tracker.update(c.id, { hp: null });
		const delta = v.match(/^([+-])\s*(\d+)$/);
		if (delta && c.hp !== null) {
			const n = parseInt(delta[2], 10);
			return delta[1] === "-" ? tracker.damage(c.id, n) : tracker.heal(c.id, n);
		}
		const n = parseInt(v, 10);
		if (!isNaN(n)) tracker.update(c.id, { hp: n, maxHp: c.maxHp ?? n });
	};
	if (c.tempHp) {
		const temp = hpWrap.createSpan({ cls: "strakes-init-temp", text: `(${c.tempHp})` });
		setTooltip(temp, T("initiativeView.temporaryHpLostBeforeHp"));
		if (!locked)
			temp.oncontextmenu = (e) => {
				e.preventDefault();
				tracker.setTempHp(c.id, 0);
			};
	}
	hpWrap.createSpan({ text: "/" });
	const max = hpWrap.createEl("input", {
		type: "text",
		value: c.maxHp === null ? "" : String(c.maxHp),
		attr: { placeholder: encounter && stats?.hp !== undefined ? String(stats.hp) : T("initiativeView.max") },
	});
	max.onchange = () => {
		const n = parseInt(max.value, 10);
		tracker.update(c.id, { maxHp: isNaN(n) ? null : n });
	};

	const keyed: Record<string, HTMLInputElement> = { init, name, hp, max };
	if (count) keyed.count = count;

	// Cantidad + botones: curar (+ verde), dañar (− rojo), PG temporales (T azul).
	if (!locked) {
		const amountWrap = line2.createDiv("strakes-init-amount");
		const amount = amountWrap.createEl("input", { type: "number", cls: "strakes-init-amount-input", attr: { min: "0", placeholder: "0" } });
		setTooltip(amount, T("initiativeView.amountToHealDamageOr"));
		keyed.amount = amount;
		const apply = (fn: (n: number) => void) => {
			const n = parseInt(amount.value, 10);
			if (isNaN(n) || n <= 0) {
				new Notice(T("initiativeView.enterAnAmountGreaterThan"));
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
		hpButton("is-heal", "+", T("initiativeView.heal"), (n) => tracker.heal(c.id, n));
		hpButton("is-damage", "−", T("initiativeView.damageTemporaryHpIsLost"), (n) => tracker.damage(c.id, n));
		hpButton("is-temp", "T", T("initiativeView.temporaryHpDoesntStackReplaces"), (n) => tracker.setTempHp(c.id, n));
	}

	for (const [k, el] of Object.entries(keyed)) {
		el.dataset.focusKey = `${c.id}:${k}`;
		if (locked) el.disabled = true;
	}

	line2.createDiv("strakes-init-spacer");
	const eye = iconButton(line2, c.hidden ? "eye-off" : "eye", c.hidden ? T("initiativeView.hiddenFromPlayers") : T("initiativeView.visibleToPlayers"), () => {
		if (!locked) tracker.update(c.id, { hidden: !c.hidden });
	});
	eye.toggleClass("is-off", c.hidden);
	if (locked) eye.addClass("is-static");

	// Condiciones: iconos (cursor = nombre, clic = descripción, clic derecho = quitar) y «+».
	const line3 = row.createDiv("strakes-init-line strakes-init-conds");
	renderConditionChips(line3, c, { interactive: !locked, details: true, plugin, tracker });
	if (locked) return;
	const add = iconButton(line3, "plus", T("initiativeView.addOrRemoveConditions"), (evt) => showConditionMenu(evt, c, plugin, tracker));
	add.addClass("strakes-cond-add");
	if (!c.conditions.length) add.createSpan({ cls: "strakes-cond-add-label", text: T("initiativeView.conditions") });
}

/** El menú ⋮ de una fila (también en la tabla del editor de encuentros). */
export function rowMenu(evt: MouseEvent, ctx: RowsContext, c: Combatant): void {
	const { plugin, tracker } = ctx;
	const app = plugin.app;
	const m = new Menu();
	m.addItem((i) => i.setTitle(T("initiativeView.currentTurn")).setIcon("play").onClick(() => tracker.setCurrent(c.id)));
	m.addItem((i) =>
		i
			.setTitle(c.portrait ? T("initiativeView.frameOrChangePortrait") : T("initiativeView.addPortrait"))
			.setIcon("image")
			.onClick(() => editPortrait(app, c.portrait, (p) => tracker.setPortrait(c.id, p), c.name)),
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
			.setIcon(c.hidden ? "eye" : "eye-off")
			.onClick(() => tracker.update(c.id, { hidden: !c.hidden })),
	);
	// Statblock (1.5): elegirlo o cambiarlo en pleno combate (enemigos con dos fases).
	m.addItem((i) =>
		i
			.setTitle(c.statblock ? T("initiativeView.changeStatblock") : T("initiativeView.chooseStatblockMenu"))
			.setIcon("scroll-text")
			.onClick(() =>
				new StatblockPickerModal(app, plugin, (choice) => {
					const stats = statblockStatsAt(plugin, choice.file.path);
					// En un encuentro, sin PG puestos siguen sin ponerse: al cargarlo salen los medios del nuevo.
					const keepDefault = tracker.isEncounter && c.hp === null;
					tracker.changeStatblock(c.id, choice.file.path, plugin.settings.statblockChangeHp && !keepDefault ? stats?.hp : undefined);
				}).open(),
			),
	);
	m.addItem((i) =>
		i
			.setTitle(T("initiativeView.duplicate"))
			.setIcon("copy")
			.onClick(() => {
				tracker.duplicate(c.id);
			}),
	);
	m.addSeparator();
	m.addItem((i) => i.setTitle(T("initiativeView.moveUp")).setIcon("arrow-up").onClick(() => tracker.move(c.id, -1)));
	m.addItem((i) => i.setTitle(T("initiativeView.moveDown")).setIcon("arrow-down").onClick(() => tracker.move(c.id, 1)));
	m.addSeparator();
	m.addItem((i) => i.setTitle(T("initiativeView.remove")).setWarning(true).setIcon("trash-2").onClick(() => tracker.remove(c.id)));
	m.showAtMouseEvent(evt);
}

/**
 * Formulario para añadir combatientes. Devuelve `updateHistory` (activa o desactiva deshacer/rehacer). En un
 * encuentro, la cantidad no crea varios: queda en el combatiente («×4»), y sin iniciativa ni PG escritos se quedan
 * vacíos (se tiran o salen del statblock al cargarlo).
 */
export function buildAddForm(form: HTMLElement, ctx: RowsContext): { updateHistory: () => void } {
	const { plugin, tracker } = ctx;
	const app = plugin.app;
	const encounter = tracker.isEncounter;
	// Título + deshacer / rehacer (solo afectan a las altas de combatientes).
	const title = form.createDiv("strakes-init-add-title");
	title.createSpan({ text: T("initiativeView.addCombatant") });
	const history = title.createDiv("strakes-init-add-history");
	const describe = (list: Combatant[]) =>
		list.length === 1 ? T("initiativeView.quotedName", { name: list[0].name }) : T("initiativeView.combatants", { n: list.length });
	const undoAddBtn = iconButton(history, "undo-2", T("initiativeView.undoLastAddition"), () => {
		const removed = tracker.undoAdd();
		if (removed.length) new Notice(T("initiativeView.undoneRemoved", { names: describe(removed), count: removed.length }));
	});
	const redoAddBtn = iconButton(history, "redo-2", T("initiativeView.redoUndoneAddition"), () => {
		const restored = tracker.redoAdd();
		if (restored.length) new Notice(T("initiativeView.redoneBackInTheInitiative", { names: describe(restored) }));
	});
	/** Activa o desactiva deshacer/rehacer según haya algo que deshacer o rehacer. */
	const updateHistory = () => {
		const set = (b: HTMLElement, on: boolean) => {
			b.toggleClass("is-disabled", !on);
			(b as HTMLButtonElement).disabled = !on;
		};
		set(undoAddBtn, tracker.canUndoAdd);
		set(redoAddBtn, tracker.canRedoAdd);
	};
	updateHistory();
	const r1 = form.createDiv("strakes-init-line");
	// Statblock vinculado (1.5, §11): elegido en las sugerencias del nombre o con el pergamino. Da los PG
	// medios y el modificador de iniciativa (como textos de ejemplo de sus campos) y el retrato recordado.
	let linked: { file: TFile; stats: StatblockStats } | null = null;
	// Retrato del formulario: el elegido aquí o, si no, el último usado (por statblock o por nombre).
	let formPortrait: Portrait | undefined;
	// «Quitar retrato» en el formulario: para qué clave de memoria se quitó. Mientras siga siendo esa, no
	// se usa el retrato recordado; al añadir, se olvida.
	let removedFor: string | null = null;
	const formBase = () => splitName(name.value.trim() || linked?.stats.name || "").base;
	const owner = () => ({ name: formBase(), statblock: linked?.file.path });
	const removedHere = () => removedFor !== null && removedFor === memoryKey(owner());
	const thumb = r1.createEl("button", { cls: "strakes-init-thumb" });
	const refreshThumb = () => {
		const base = formBase();
		const shown = formPortrait ?? (base && !removedHere() ? recalledPortrait(plugin, owner()) : null);
		thumb.empty();
		if (shown) {
			renderPortrait(app, thumb, { name: base, isPlayer: pj.checked, portrait: shown } as Combatant);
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
				removedFor = p ? null : memoryKey(owner());
				refreshThumb();
			},
			base,
		);
	};
	const name = r1.createEl("input", { type: "text", cls: "strakes-init-name", attr: { placeholder: T("initiativeView.namePlaceholder") } });
	name.addEventListener("change", refreshThumb);
	const pick = iconButton(r1, "scroll-text", T("initiativeView.chooseStatblock"), () =>
		new StatblockPickerModal(app, plugin, (c) => {
			setLinked(c);
			if (!name.value.trim()) name.value = linked?.stats.name ?? "";
			refreshThumb();
			name.focus();
		}).open(),
	);
	pick.addClass("strakes-init-pick");
	const init = r1.createEl("input", { type: "text", cls: "strakes-init-num", attr: { placeholder: "Init" } });
	setTooltip(init, T("initiativeView.numberModRolls1d20Mod"));
	// El statblock elegido, debajo del nombre, con una × para quitarlo.
	const linkRow = form.createDiv("strakes-init-statblock");
	const r2 = form.createDiv("strakes-init-line");
	const qty = r2.createEl("input", { type: "text", cls: "strakes-init-qty", attr: { placeholder: "1", inputmode: "numeric" } });
	setTooltip(qty, T("initiativeView.quantity"));
	const hp = r2.createEl("input", { type: "text", attr: { placeholder: T("initiativeView.hp") } });
	/** Vincula un statblock (o lo quita): campos de ejemplo, la línea de debajo del nombre y el retrato. */
	const setLinked = (c: StatblockChoice | null) => {
		linked = null;
		if (c) {
			const stats = statblockStatsAt(plugin, c.file.path);
			if (stats) linked = { file: c.file, stats };
		}
		const st = linked?.stats;
		hp.placeholder = st?.hp !== undefined ? `${T("initiativeView.hp")} (${st.hp})` : T("initiativeView.hp");
		init.placeholder = st?.initiative !== undefined ? `Init (${signedMod(st.initiative)})` : "Init";
		linkRow.empty();
		linkRow.toggleClass("is-empty", !linked);
		if (linked) {
			const icon = linkRow.createSpan("strakes-init-statblock-icon");
			setIcon(icon, "scroll-text");
			linkRow.createSpan({ text: linked.file.basename });
			const x = linkRow.createEl("button", { cls: "clickable-icon strakes-init-statblock-remove" });
			setIcon(x, "x");
			setTooltip(x, T("initiativeView.unlinkStatblock"));
			x.onclick = () => {
				setLinked(null);
				refreshThumb();
			};
		}
	};
	new StatblockSuggest(app, name, plugin, (c) => {
		setLinked(c);
		name.value = linked?.stats.name ?? c.name;
		refreshThumb();
	});
	setLinked(null);
	const pjLabel = r2.createEl("label", { cls: "strakes-init-check" });
	const pj = pjLabel.createEl("input", { type: "checkbox" });
	pjLabel.appendText(T("initiativeView.pcAlly"));
	const hidLabel = r2.createEl("label", { cls: "strakes-init-check" });
	const hid = hidLabel.createEl("input", { type: "checkbox" });
	hidLabel.appendText(T("initiativeView.hidden"));
	const addBtn = r2.createEl("button", { text: T("initiativeView.add"), cls: "mod-cta" });
	pj.addEventListener("change", refreshThumb);
	refreshThumb();

	const submit = () => {
		// Sin nombre escrito, el de la criatura del statblock elegido.
		const base = name.value.trim() || linked?.stats.name || "";
		if (!base) {
			new Notice(T("initiativeView.enterAName"));
			return;
		}
		// Cantidad (1.5; sustituye a «Goblin x3»): vacía, 1; hasta 30.
		const raw = qty.value.trim();
		const count = raw === "" ? 1 : /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
		if (!(count >= 1)) {
			new Notice(T("initiativeView.quantityAtLeastOne"));
			return;
		}
		const total = Math.min(count, 30);
		const portrait = formPortrait ? { portrait: { ...formPortrait } } : removedHere() ? { portrait: null } : {};
		const statblock = linked ? { statblock: linked.file.path } : {};
		const added: Combatant[] = [];
		const rolls: string[] = [];
		if (encounter) {
			// Un solo combatiente con su cantidad; lo no escrito se queda vacío (se tira o sale del statblock al cargarlo).
			const hpN = hp.value.trim() ? parseInt(hp.value, 10) : NaN;
			let initiative: number | null = null;
			const typed = init.value.trim().replace("−", "-");
			const mod = /^[+-]\d+$/.test(typed) ? parseInt(typed, 10) : undefined;
			if (typed && mod === undefined) {
				const r = parseInitiative(init.value);
				if (!r) {
					new Notice(T("initiativeView.invalidInitiative"));
					return;
				}
				if (!/^-?\d+$/.test(init.value.trim())) rolls.push(`${base}: ${r.detail}`);
				initiative = r.value;
			}
			added.push(
				tracker.add({
					name: base,
					initiative,
					...(mod !== undefined ? { initiativeMod: mod } : {}),
					hp: isNaN(hpN) ? null : hpN,
					maxHp: isNaN(hpN) ? null : hpN,
					isPlayer: pj.checked,
					hidden: hid.checked,
					...(total > 1 ? { count: total } : {}),
					...statblock,
					...portrait,
				}),
			);
		} else {
			// PG e iniciativa: lo escrito o, vacíos, los del statblock (PG medios; 1d20 + su modificador).
			const hpN = hp.value.trim() ? parseInt(hp.value, 10) : (linked?.stats.hp ?? NaN);
			const initText = initiativeInput(init.value, linked?.stats.initiative);
			// Validar antes de añadir nada, para no dejar un grupo a medias.
			if (!parseInitiative(initText)) {
				new Notice(T("initiativeView.invalidInitiative"));
				return;
			}
			for (let k = 1; k <= total; k++) {
				const r = parseInitiative(initText)!;
				if (!/^-?\d+$/.test(initText.trim())) rolls.push(`${total > 1 ? `${base} ${k}` : base}: ${r.detail}`);
				added.push(
					tracker.add({
						name: total > 1 ? `${base} ${k}` : base,
						initiative: r.value,
						hp: isNaN(hpN) ? null : hpN,
						maxHp: isNaN(hpN) ? null : hpN,
						isPlayer: pj.checked,
						hidden: hid.checked,
						...statblock,
						// Sin retrato elegido: el tracker usa el último recordado para ese nombre,
						// salvo que se haya quitado en el formulario (null = sin retrato).
						...(formPortrait ? { portrait: { ...formPortrait } } : portrait),
					}),
				);
			}
		}
		// Retrato quitado en el formulario: se olvida también el recordado para ese nombre
		// (como al quitarlo desde una fila).
		if (removedHere()) delete plugin.settings.portraitMemory[memoryKey(owner())];
		// Todos los de una misma alta (Cantidad) se deshacen o rehacen de una vez.
		tracker.recordAdded(added);
		if (rolls.length) new Notice(rolls.join("\n"), 6000);
		name.value = "";
		init.value = "";
		hp.value = "";
		qty.value = "";
		setLinked(null);
		// PJ/Aliado se desmarca solo tras cada alta (Oculto no, para evitar sorpresas).
		pj.checked = false;
		formPortrait = undefined;
		removedFor = null;
		refreshThumb();
		name.focus();
	};
	addBtn.onclick = submit;
	for (const el of [name, init, hp, qty])
		el.addEventListener("keydown", (e) => {
			if (e.key === "Enter") submit();
		});
	return { updateHistory };
}
