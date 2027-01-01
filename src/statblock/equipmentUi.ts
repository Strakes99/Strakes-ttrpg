import { App, Modal, Setting, setIcon, setTooltip } from "obsidian";
import { attachWrap } from "../links/wrapSelection";
import { T, TC, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { CustomArmor, CustomRule, CustomWeapon, EquipmentOverride, RuleOverride, uid } from "../types";
import { confirmDialog, confirmReset, dialogFooter, FooterAction } from "../ui/modals";
import { notify } from "../ui/notify";
import { Armor, ARMOR_CATEGORIES, armorCategoryName, armorName, ARMORS } from "./armor";
import { DAMAGE_TYPES } from "./data";
import { allMasteries, allProperties, forgetRule, sameData } from "./equipment";
import { AMMO, ammoName, masteryName, masteryText, propertyName, propertyText, Weapon, weaponName, WEAPONS } from "./weapons";

/**
 * Interfaz de la página «Armas y armaduras» de los ajustes (1.7, paso 2): la cuadrícula de las integradas y los diálogos
 * de un arma, una armadura y una maestría o propiedad, como los de las condiciones (integradas: cambiar, ocultar y
 * restablecer; propias: crear, editar y eliminar).
 */

/** `name`: el de una nueva, ya puesto (la de un enlace roto). */
type Target<C> = { kind: "builtin"; id: string } | { kind: "custom"; item: C | null; name?: string };

async function saveAll(plugin: StrakesTTRPG): Promise<void> {
	await plugin.saveSettings();
	plugin.events.trigger("settings");
	// La página se calcula al registrar la pestaña: las listas de propias y las marcas de la cuadrícula cambian.
	plugin.settingTab.update();
}

/**
 * Cuadrícula de integradas bajo su fila (como la de las condiciones): las ocultas atenuadas con el ojo tachado, las
 * modificadas con un punto. Obsidian reutiliza la fila al redibujar: el bloque anterior se quita primero.
 */
export function renderBuiltinGrid(setting: Setting, list: { id: string; name: string; hidden: boolean; modified: boolean }[], open: (id: string) => void): () => void {
	setting.settingEl.addClass("strakes-setting-wide");
	for (const old of Array.from(setting.settingEl.querySelectorAll(":scope > .strakes-setting-block"))) old.remove();
	const block = setting.settingEl.createDiv("strakes-setting-block");
	const grid = block.createDiv("strakes-builtin-cond-grid is-wide");
	for (const info of list) {
		const b = grid.createEl("button", { cls: "strakes-builtin-cond" });
		b.toggleClass("is-hidden", info.hidden);
		b.createSpan({ cls: "strakes-builtin-name", text: info.name });
		if (info.hidden) {
			setIcon(b.createSpan({ cls: "strakes-builtin-cond-hidden" }), "eye-off");
			setTooltip(b, T("equipment.hiddenTip"));
		} else if (info.modified) {
			b.createSpan({ cls: "strakes-builtin-cond-mark", text: "•" });
			setTooltip(b, T("conditionUi.changedTip"));
		}
		b.onclick = () => open(info.id);
	}
	return () => block.remove();
}

/** Base común de los tres diálogos: título, nota de integrada, pie con sus botones. */
abstract class EquipmentModal extends Modal {
	protected name = "";
	protected hidden = false;

	constructor(
		app: App,
		protected plugin: StrakesTTRPG,
		protected builtin: boolean,
		protected isNew: boolean,
		/** «Arma», «Armadura», «Maestría», «Propiedad» (`equipment.kind.<x>`). */
		private kind: "weapon" | "armor" | "mastery" | "property",
	) {
		super(app);
	}

	protected header(): HTMLElement {
		const k = (s: string) => T(`equipment.${s}.${this.kind}` as TranslationKey);
		this.titleEl.setText(this.isNew ? k("new") : this.builtin ? T("equipment.editBuiltin", { what: k("kind"), name: this.name }) : k("edit"));
		this.modalEl.addClass("strakes-cond-modal", "strakes-equipment-modal");
		const el = this.contentEl;
		if (this.builtin) el.createDiv({ cls: "setting-item-description strakes-cond-builtin-note", text: T("equipment.builtinNote", { what: k("kind") }) });
		new Setting(el).setName(T("equipment.name")).addText((t) => {
			t.setValue(this.name).onChange((v) => (this.name = v));
			window.setTimeout(() => t.inputEl.focus(), 10);
		});
		return el;
	}

	/** Pie: a la izquierda, Ocultar/Mostrar y Restablecer (integrada) o Eliminar (propia ya guardada); Guardar y Cancelar. */
	protected footer(): void {
		const rule = this.kind === "mastery" || this.kind === "property";
		const aside: FooterAction[] = [];
		if (this.builtin)
			aside.push(
				{
					text: this.hidden ? T("conditionUi.show") : T("conditionUi.hide"),
					tip: this.hidden ? T("equipment.showTip") : T(rule ? "equipment.hideRuleTip" : "equipment.hideTip"),
					onClick: () => {
						// Si no se guarda (algo no vale), vuelve a como estaba (revisión de la 1.7).
						this.hidden = !this.hidden;
						void this.trySave(false).then((saved) => {
							if (!saved) this.hidden = !this.hidden;
						});
					},
				},
				{ text: T("conditionUi.reset"), onClick: () => void this.reset() },
			);
		else if (!this.isNew) aside.push({ text: T("conditionUi.delete"), destructive: true, onClick: () => void this.remove() });
		dialogFooter(this, { main: { text: T("conditionUi.save"), onClick: () => void this.trySave(false) }, aside });
	}

	/** «Restablecer» (integrada): pregunta si hay algo cambiado, guardado o en el diálogo (Z14). */
	private async reset(): Promise<void> {
		const name = this.changedFrom();
		if (name !== null && !(await confirmReset(this.app, name))) return;
		await this.trySave(true);
	}

	/** Guarda y cierra; false si algo no vale (y lo avisa). */
	private async trySave(reset: boolean): Promise<boolean> {
		if (!reset) {
			const problem = this.name.trim() ? this.check() : T("equipment.needName");
			if (problem) {
				notify(problem);
				return false;
			}
		}
		this.store(reset);
		await saveAll(this.plugin);
		this.close();
		return true;
	}

	private async remove(): Promise<void> {
		if (await this.confirmRemove()) {
			await saveAll(this.plugin);
			this.close();
		}
	}

	/** Un aviso si algo no vale (el nombre ya se comprobó). */
	protected check(): string | null {
		return null;
	}
	/** El nombre original de una integrada con algo cambiado (guardado o en el diálogo); null si está como la original. */
	protected abstract changedFrom(): string | null;
	/** Guarda en los ajustes (sin escribirlos): el cambio de la integrada (o lo quita, con `reset`) o la propia. */
	protected abstract store(reset: boolean): void;
	/** Pide confirmación y la quita de los ajustes; true si se quitó. */
	protected abstract confirmRemove(): Promise<boolean>;
}

/** Fila de casillas (como las de «aplica condiciones»). */
function checkGrid(parent: HTMLElement, items: { id: string; name: string }[], selected: (id: string) => boolean, onChange: (id: string, on: boolean) => void): void {
	const grid = parent.createDiv("strakes-cond-implies");
	for (const it of items) {
		const label = grid.createEl("label", { cls: "strakes-cond-implies-item" });
		const cb = label.createEl("input", { type: "checkbox" });
		cb.checked = selected(it.id);
		label.appendText(it.name);
		cb.onchange = () => onChange(it.id, cb.checked);
	}
}

const DICE = /^\s*(\d+|\d*d\d+)\s*$/i;
const tk = (key: string) => TC(key as TranslationKey);

// ---------- Arma ----------

export class WeaponModal extends EquipmentModal {
	private d: Weapon;
	private id: string;
	private original: { name: string; data: Weapon } | null = null;

	constructor(
		app: App,
		plugin: StrakesTTRPG,
		target: Target<CustomWeapon>,
	) {
		super(app, plugin, target.kind === "builtin", target.kind === "custom" && !target.item, "weapon");
		if (target.kind === "builtin") {
			const ov = plugin.settings.weaponOverrides[target.id];
			this.id = target.id;
			this.original = { name: weaponName(target.id), data: structuredClone(WEAPONS[target.id]) };
			this.d = structuredClone(ov?.data ?? WEAPONS[target.id]);
			this.name = ov?.name ?? this.original.name;
			this.hidden = !!ov?.hidden;
		} else {
			const c = target.item;
			this.id = c?.id ?? `custom-${uid()}`;
			if (c) {
				const { id: _id, name, ...data } = structuredClone(c);
				this.d = data;
				this.name = name;
			} else {
				this.d = { category: "simple", dice: "1d6", type: "slashing", properties: [] };
				this.name = target.name ?? "";
			}
		}
	}

	onOpen(): void {
		const el = this.header();
		const d = this.d;
		const props = allProperties(this.plugin.settings);
		const visible = new Set(props.map((p) => p.id));
		const has = (p: string) => d.properties.includes(p);
		const toggle = (p: string, on: boolean) => {
			d.properties = on ? [...d.properties.filter((x) => x !== p), p] : d.properties.filter((x) => x !== p);
		};

		new Setting(el).setName(T("equipment.category")).addDropdown((dd) =>
			dd
				.addOptions({ simple: T("equipment.simple"), martial: T("equipment.martial") })
				.setValue(d.category)
				.onChange((v) => (d.category = v === "martial" ? "martial" : "simple")),
		);
		new Setting(el).setName(T("equipment.type")).addDropdown((dd) =>
			dd
				.addOptions({ melee: T("equipment.melee"), ranged: T("equipment.ranged") })
				.setValue(d.ranged ? "ranged" : "melee")
				.onChange((v) => (v === "ranged" ? (d.ranged = true) : delete d.ranged)),
		);
		const damage = new Setting(el).setName(T("equipment.damage"));
		damage.addText((t) => {
			t.inputEl.addClass("strakes-equipment-short");
			t.setValue(d.dice).onChange((v) => (d.dice = v.trim()));
		});
		damage.addDropdown((dd) => {
			for (const type of DAMAGE_TYPES) dd.addOption(type, tk(`statblock.damage.${type}`));
			if (!(DAMAGE_TYPES as readonly string[]).includes(d.type)) dd.addOption(d.type, d.type);
			dd.setValue(d.type).onChange((v) => (d.type = v));
		});

		new Setting(el).setName(T("equipment.properties")).setHeading();
		// El rango es uno solo: el de Munición o el de Arrojadiza (sus dos filas lo comparten).
		const rangeInputs: HTMLInputElement[][] = [];
		const syncRange = () => {
			const [normal, long] = (d.range ?? "").split("/");
			for (const [n, l] of rangeInputs) {
				n.value = normal ?? "";
				l.value = long ?? "";
			}
		};
		const rangeFields = (row: Setting, enabled: () => boolean) => {
			row.controlEl.createSpan({ cls: "strakes-equipment-label", text: T("equipment.range") });
			const pair: HTMLInputElement[] = [];
			for (const which of ["normal", "long"] as const) {
				if (which === "long") row.controlEl.createSpan({ text: "/" });
				const input = row.controlEl.createEl("input", { type: "number", cls: "strakes-equipment-short", attr: { min: "0", "aria-label": T(which === "normal" ? "equipment.rangeNormal" : "equipment.rangeLong") } });
				input.addEventListener("input", () => {
					const [n, l] = pair.map((x) => x.value.trim());
					if (n || l) d.range = l ? `${n}/${l}` : n;
					else delete d.range;
					syncRange();
				});
				pair.push(input);
			}
			rangeInputs.push(pair);
			return () => pair.forEach((x) => (x.disabled = !enabled()));
		};
		const refresh: (() => void)[] = [];
		const update = () => refresh.forEach((f) => f());

		if (visible.has("ammunition")) {
			const row = new Setting(el).setName(propertyName("ammunition")).setClass("strakes-equipment-prop");
			row.addToggle((t) =>
				t.setValue(has("ammunition")).onChange((on) => {
					toggle("ammunition", on);
					if (on && !d.ammo) d.ammo = "arrow";
					update();
				}),
			);
			refresh.push(rangeFields(row, () => has("ammunition")));
			row.controlEl.createSpan({ cls: "strakes-equipment-label", text: T("equipment.ammo") });
			const ammo = row.controlEl.createEl("select", { cls: "dropdown" });
			for (const a of AMMO) ammo.createEl("option", { value: a, text: ammoName(a) });
			ammo.value = d.ammo ?? "arrow";
			ammo.onchange = () => (d.ammo = ammo.value);
			refresh.push(() => (ammo.disabled = !has("ammunition")));
		}
		if (visible.has("thrown")) {
			const row = new Setting(el).setName(propertyName("thrown")).setClass("strakes-equipment-prop");
			row.addToggle((t) =>
				t.setValue(has("thrown")).onChange((on) => {
					toggle("thrown", on);
					update();
				}),
			);
			refresh.push(rangeFields(row, () => has("thrown")));
		}
		// Las demás, en casillas: las del SRD sin campos propios y, detrás, las propias.
		const plain = props.filter((p) => !["ammunition", "thrown", "versatile", "range"].includes(p.id));
		if (plain.length) checkGrid(el, plain, has, toggle);
		if (visible.has("versatile")) {
			const row = new Setting(el).setName(propertyName("versatile")).setClass("strakes-equipment-prop");
			row.addToggle((t) =>
				t.setValue(has("versatile")).onChange((on) => {
					toggle("versatile", on);
					update();
				}),
			);
			row.controlEl.createSpan({ cls: "strakes-equipment-label", text: T("equipment.twoHandedDamage") });
			const dice = row.controlEl.createEl("input", { type: "text", cls: "strakes-equipment-short", attr: { "aria-label": T("equipment.twoHandedDamage") } });
			dice.value = d.versatile ?? "";
			dice.addEventListener("input", () => (dice.value.trim() ? (d.versatile = dice.value.trim()) : delete d.versatile));
			refresh.push(() => (dice.disabled = !has("versatile")));
		}
		syncRange();
		update();

		new Setting(el).setName(T("equipment.mastery")).addDropdown((dd) => {
			dd.addOption("", T("equipment.none"));
			const list = allMasteries(this.plugin.settings);
			for (const m of list) dd.addOption(m.id, m.name);
			// Una oculta que ya tenía, para no perderla.
			if (d.mastery && !list.some((m) => m.id === d.mastery)) dd.addOption(d.mastery, allMasteries(this.plugin.settings, { includeHidden: true }).find((m) => m.id === d.mastery)?.name ?? d.mastery);
			dd.setValue(d.mastery ?? "").onChange((v) => (v ? (d.mastery = v) : delete d.mastery));
		});
		this.footer();
	}

	protected check(): string | null {
		if (!DICE.test(this.d.dice)) return T("equipment.badDice");
		// Solo el largo no es un alcance (1.12, punto 48).
		if ((this.d.properties.includes("ammunition") || this.d.properties.includes("thrown")) && this.d.range?.startsWith("/")) return T("equipment.badRange");
		if (this.d.properties.includes("versatile") && !DICE.test(this.d.versatile ?? "")) return T("equipment.badVersatile");
		return null;
	}

	/** Los datos tal como se guardan: sin lo que no aplica y con las propiedades en el orden de la lista. */
	private clean(): Weapon {
		const d = structuredClone(this.d);
		const order = allProperties(this.plugin.settings, { includeHidden: true }).map((p) => p.id);
		d.properties = [...new Set(d.properties)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
		const has = (p: string) => d.properties.includes(p);
		if (!has("ammunition")) delete d.ammo;
		if (!has("ammunition") && !has("thrown")) delete d.range;
		if (!has("versatile")) delete d.versatile;
		d.dice = d.dice.trim();
		return d;
	}

	/** Lo que difiere de la original (integrada). */
	private changes(original: NonNullable<typeof this.original>): EquipmentOverride<Weapon> {
		const ov: EquipmentOverride<Weapon> = {};
		if (this.name.trim() !== original.name) ov.name = this.name.trim();
		const data = this.clean();
		if (!sameData(data, original.data)) ov.data = data;
		if (this.hidden) ov.hidden = true;
		return ov;
	}

	protected changedFrom(): string | null {
		const o = this.original;
		if (!o) return null;
		return this.plugin.settings.weaponOverrides[this.id] || Object.keys(this.changes(o)).length ? o.name : null;
	}

	protected store(reset: boolean): void {
		const s = this.plugin.settings;
		if (this.original) {
			const ov = reset ? {} : this.changes(this.original);
			if (Object.keys(ov).length) s.weaponOverrides[this.id] = ov;
			else delete s.weaponOverrides[this.id];
			return;
		}
		const item: CustomWeapon = { id: this.id, name: this.name.trim(), ...this.clean() };
		const i = s.customWeapons.findIndex((w) => w.id === this.id);
		if (i >= 0) s.customWeapons[i] = item;
		else s.customWeapons.push(item);
	}

	protected confirmRemove(): Promise<boolean> {
		return removeCustom(this.plugin, "weapon", this.id);
	}
}

// ---------- Armadura ----------

export class ArmorModal extends EquipmentModal {
	private d: Armor;
	private id: string;
	private original: { name: string; data: Armor } | null = null;

	constructor(
		app: App,
		plugin: StrakesTTRPG,
		target: Target<CustomArmor>,
	) {
		super(app, plugin, target.kind === "builtin", target.kind === "custom" && !target.item, "armor");
		if (target.kind === "builtin") {
			const ov = plugin.settings.armorOverrides[target.id];
			this.id = target.id;
			this.original = { name: armorName(target.id), data: structuredClone(ARMORS[target.id]) };
			this.d = structuredClone(ov?.data ?? ARMORS[target.id]);
			this.name = ov?.name ?? this.original.name;
			this.hidden = !!ov?.hidden;
		} else {
			const c = target.item;
			this.id = c?.id ?? `custom-${uid()}`;
			if (c) {
				const { id: _id, name, ...data } = structuredClone(c);
				this.d = data;
				this.name = name;
			} else {
				this.d = { category: "light", ac: 11, dex: true };
				this.name = target.name ?? "";
			}
		}
	}

	onOpen(): void {
		const el = this.header();
		const d = this.d;
		// Ningún campo depende de la categoría: solo se muestra (decidido el 2026-12-06).
		new Setting(el).setName(T("equipment.category")).addDropdown((dd) => {
			for (const c of ARMOR_CATEGORIES) dd.addOption(c, armorCategoryName(c));
			dd.setValue(d.category).onChange((v) => (d.category = v as Armor["category"]));
		});
		new Setting(el).setName(T("equipment.ac")).addText((t) => {
			t.inputEl.type = "number";
			t.inputEl.addClass("strakes-equipment-short");
			t.setValue(String(d.ac)).onChange((v) => (d.ac = parseInt(v, 10)));
		});
		const dex = new Setting(el).setName(T("equipment.dex"));
		dex.addDropdown((dd) =>
			dd
				.addOptions({ none: T("equipment.dexNone"), full: T("equipment.dexFull"), max: T("equipment.dexMax") })
				.setValue(d.dex === true ? "full" : typeof d.dex === "number" ? "max" : "none")
				.onChange((v) => {
					if (v === "full") d.dex = true;
					else if (v === "max") d.dex = typeof d.dex === "number" ? d.dex : 2;
					else delete d.dex;
					max.disabled = v !== "max";
					max.value = typeof d.dex === "number" ? String(d.dex) : "";
				}),
		);
		const max = dex.controlEl.createEl("input", { type: "number", cls: "strakes-equipment-short", attr: { min: "0" } });
		max.value = typeof d.dex === "number" ? String(d.dex) : "";
		max.disabled = typeof d.dex !== "number";
		max.addEventListener("input", () => {
			const n = parseInt(max.value, 10);
			// Sin número, sin tope (1.12, punto 48: se quedaba el de antes).
			d.dex = !isNaN(n) && n >= 0 ? n : true;
		});
		new Setting(el).setName(T("equipment.adds")).addToggle((t) => t.setValue(!!d.adds).onChange((on) => (on ? (d.adds = true) : delete d.adds)));
		new Setting(el).setName(T("equipment.strength")).addText((t) => {
			t.inputEl.type = "number";
			t.inputEl.addClass("strakes-equipment-short");
			t.setValue(d.strength ? String(d.strength) : "").onChange((v) => {
				const n = parseInt(v, 10);
				if (!isNaN(n) && n > 0) d.strength = n;
				else delete d.strength;
			});
		});
		new Setting(el).setName(T("equipment.stealth")).addToggle((t) => t.setValue(!!d.stealth).onChange((on) => (on ? (d.stealth = true) : delete d.stealth)));
		this.footer();
	}

	protected check(): string | null {
		return Number.isInteger(this.d.ac) ? null : T("equipment.badAc");
	}

	/** Lo que difiere de la original (integrada). */
	private changes(original: NonNullable<typeof this.original>): EquipmentOverride<Armor> {
		const ov: EquipmentOverride<Armor> = {};
		if (this.name.trim() !== original.name) ov.name = this.name.trim();
		if (!sameData(this.d, original.data)) ov.data = structuredClone(this.d);
		if (this.hidden) ov.hidden = true;
		return ov;
	}

	protected changedFrom(): string | null {
		const o = this.original;
		if (!o) return null;
		return this.plugin.settings.armorOverrides[this.id] || Object.keys(this.changes(o)).length ? o.name : null;
	}

	protected store(reset: boolean): void {
		const s = this.plugin.settings;
		if (this.original) {
			const ov = reset ? {} : this.changes(this.original);
			if (Object.keys(ov).length) s.armorOverrides[this.id] = ov;
			else delete s.armorOverrides[this.id];
			return;
		}
		const item: CustomArmor = { id: this.id, name: this.name.trim(), ...structuredClone(this.d) };
		const i = s.customArmors.findIndex((a) => a.id === this.id);
		if (i >= 0) s.customArmors[i] = item;
		else s.customArmors.push(item);
	}

	protected confirmRemove(): Promise<boolean> {
		return removeCustom(this.plugin, "armor", this.id);
	}
}

// ---------- Maestría o propiedad ----------

export class RuleModal extends EquipmentModal {
	private text = "";
	private id: string;
	private original: { name: string; text: string } | null = null;

	constructor(
		app: App,
		plugin: StrakesTTRPG,
		private which: "mastery" | "property",
		target: Target<CustomRule>,
	) {
		super(app, plugin, target.kind === "builtin", target.kind === "custom" && !target.item, which);
		if (target.kind === "builtin") {
			const ov = (which === "mastery" ? plugin.settings.masteryOverrides : plugin.settings.propertyOverrides)[target.id];
			this.id = target.id;
			this.original = which === "mastery" ? { name: masteryName(target.id), text: masteryText(target.id) } : { name: propertyName(target.id), text: propertyText(target.id) };
			this.name = ov?.name ?? this.original.name;
			this.text = ov?.text ?? this.original.text;
			this.hidden = !!ov?.hidden;
		} else {
			const c = target.item;
			this.id = c?.id ?? `custom-${uid()}`;
			this.name = c?.name ?? target.name ?? "";
			this.text = c?.text ?? "";
		}
	}

	onOpen(): void {
		const el = this.header();
		new Setting(el)
			.setName(T("equipment.text"))
			.setDesc(T("equipment.textDesc"))
			.addTextArea((t) => {
				t.setValue(this.text).onChange((v) => (this.text = v));
				attachWrap(t.inputEl);
				t.inputEl.rows = 8;
				t.inputEl.addClass("strakes-cond-textarea");
			});
		this.footer();
	}

	private overrides(): Record<string, RuleOverride> {
		const s = this.plugin.settings;
		return this.which === "mastery" ? s.masteryOverrides : s.propertyOverrides;
	}

	/** Lo que difiere de la original (integrada). */
	private changes(original: { name: string; text: string }): RuleOverride {
		const ov: RuleOverride = {};
		if (this.name.trim() !== original.name) ov.name = this.name.trim();
		if (this.text.trim() !== original.text.trim()) ov.text = this.text;
		if (this.hidden) ov.hidden = true;
		return ov;
	}

	protected changedFrom(): string | null {
		const o = this.original;
		if (!o) return null;
		return this.overrides()[this.id] || Object.keys(this.changes(o)).length ? o.name : null;
	}

	protected store(reset: boolean): void {
		const s = this.plugin.settings;
		if (this.original) {
			const overrides = this.overrides();
			const ov = reset ? {} : this.changes(this.original);
			if (Object.keys(ov).length) overrides[this.id] = ov;
			else delete overrides[this.id];
			return;
		}
		const list = this.which === "mastery" ? s.customMasteries : s.customProperties;
		const item: CustomRule = { id: this.id, name: this.name.trim(), text: this.text };
		const i = list.findIndex((r) => r.id === this.id);
		if (i >= 0) list[i] = item;
		else list.push(item);
	}

	protected confirmRemove(): Promise<boolean> {
		return removeCustom(this.plugin, this.which, this.id);
	}
}

/**
 * Elimina un arma, armadura, maestría o propiedad propia tras pedir confirmación (sin escribir los ajustes). Una maestría
 * o propiedad se quita también de las armas que la tienen. true si se eliminó.
 */
async function removeCustom(plugin: StrakesTTRPG, kind: "weapon" | "armor" | "mastery" | "property", id: string): Promise<boolean> {
	const s = plugin.settings;
	const list: { id: string; name: string }[] =
		kind === "weapon" ? s.customWeapons : kind === "armor" ? s.customArmors : kind === "mastery" ? s.customMasteries : s.customProperties;
	const item = list.find((x) => x.id === id);
	if (!item) return false;
	const rule = kind === "mastery" || kind === "property";
	const title = T(`equipment.delete.${kind}` as TranslationKey);
	const ok = await confirmDialog(plugin.app, title, T(rule ? "equipment.deleteRuleConfirm" : "equipment.deleteConfirm", { name: item.name }));
	if (!ok) return false;
	if (kind === "weapon") s.customWeapons = s.customWeapons.filter((x) => x.id !== id);
	else if (kind === "armor") s.customArmors = s.customArmors.filter((x) => x.id !== id);
	else {
		forgetRule(s, kind, id);
		if (kind === "mastery") s.customMasteries = s.customMasteries.filter((x) => x.id !== id);
		else s.customProperties = s.customProperties.filter((x) => x.id !== id);
	}
	return true;
}

/** Elimina una propia desde la papelera de la lista de los ajustes: guarda y redibuja (también si se canceló). */
export async function deleteFromList(plugin: StrakesTTRPG, kind: "weapon" | "armor" | "mastery" | "property", id: string): Promise<void> {
	if (await removeCustom(plugin, kind, id)) await saveAll(plugin);
	else plugin.settingTab.update();
}
