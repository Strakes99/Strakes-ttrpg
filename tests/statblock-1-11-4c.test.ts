// 1.11, paso 4c: la barra de «Anchos de columna» (5.7), en las rejillas y en las tablas de conjuros y de armas.
import { readFileSync } from "node:fs";
import { dom } from "./jsdom-dom";
import { Component } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { readStatblock } from "../src/statblock/data";
import { fillAttackFrom, WEAPONS } from "../src/statblock/weapons";
import { statblockLayout } from "../src/statblock/layout";
import { renderStatblock } from "../src/statblock/render";
import { Block, BUILTIN_TEMPLATE, normalizeTemplate, setTableWidths, spellTableWeights, SpellTableBlock, WeaponTableBlock, weaponTableWeights } from "../src/statblock/template";
import { gridWidths, OptionsContext, tableWidths } from "../src/statblock/templateOptions";
import { columnBar, MIN_SHARE, partnerOf, readPercent, Share, snapShare, toShares, toWeights, withAuto, withShare } from "../src/ui/columnBar";
import { setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
const near = (l: readonly Share[]) => l.map((x) => (x === null ? null : Math.round(x * 1000) / 1000));

// ---------- El reparto ----------
t("Pesos y partes: ida y vuelta, sin redondear", [[1, 2], [3, 2, null], [34, 10, 15, 36, 17], [1, 1, 1]].map((w) => toWeights(toShares(w as Share[]))), [[1, 2], [3, 2, null], [34, 10, 15, 36, 17], [1, 1, 1]]);
t("Un imán guarda la fracción exacta", toWeights(withShare([0.5, 0.5], 0, 1, 1 / 3)), [1, 2]);
t("Sin pesos sencillos hasta 100, porcentajes que valen en la plantilla", toWeights([1 / 3, 0.37, 1 - 1 / 3 - 0.37]).every((w) => w !== null && w > 1 && w < 100), true);
t("Mover una línea solo cambia sus dos columnas", near(withShare([0.25, 0.25, 0.5], 0, 1, 0.3)), [0.3, 0.2, 0.5]);
t("Ninguna baja del mínimo", near(withShare([0.25, 0.25, 0.5], 0, 1, 0.9)), [0.5 - MIN_SHARE, MIN_SHARE, 0.5]);
t("Imanes: mitades, tercios, cuartos", near([0.495, 0.34, 0.255, 0.66].map((x) => snapShare([0.5, 0.5], 0, 1, x, true))), [0.5, 0.333, 0.25, 0.667]);
t("Partes iguales, con cinco columnas", snapShare([0.1, 0.3, 0.2, 0.2, 0.2], 0, 1, 0.205, true), 0.2);
t("Con Mayús, de 1 % en 1 %", [0.495, 0.343].map((x) => snapShare([0.5, 0.5], 0, 1, x, false)), [0.5, 0.34]);
t("Lejos de un imán, de 1 % en 1 %", snapShare([0.5, 0.5], 0, 1, 0.418, true), 0.42);
t("Escribir 33,3 es un tercio; 16.7, un sexto; 40, 40 %", ["33,3", "16.7", "40", "40 %", "66,7"].map(readPercent), [1 / 3, 1 / 6, 0.4, 0.4, 2 / 3]);
t("Lo que no es un porcentaje, nada", ["", "x", "0", "-3"].map(readPercent), [null, null, null, null]);
t("Con quién reparte: la siguiente; la última, la anterior; salta las que se ajustan", [partnerOf([0.5, null, 0.5], 0), partnerOf([0.5, null, 0.5], 2), partnerOf([null, 1], 1)], [2, 0, -1]);
t("Ajustar al contenido: las demás se reparten su sitio", near(withAuto([0.25, 0.25, 0.5], 2, true)), [0.5, 0.5, null]);
t("Al quitarlo, vuelve a lo que medía", near(withAuto([0.5, 0.5, null], 2, false, 0.5)), [0.25, 0.25, 0.5]);
t("Sin saberlo, una parte igual", near(withAuto([0.5, 0.5, null], 2, false)), [0.333, 0.333, 0.333]);
t("Todas ajustadas, y una vuelve", [withAuto([null, 1], 1, true), withAuto([null, null], 0, false)], [[null, null], [1, null]]);

// ---------- La barra ----------
{
	const log: string[] = [];
	const make = (shares: Share[], readOnly = false) => {
		const el = dom.window.document.createElement("div");
		log.length = 0;
		columnBar(el, { columns: shares.map((_, i) => ({ name: `C${i + 1}` })), shares, sizes: shares.map(() => null), readOnly, live: (s) => log.push(near(s).join(" ")), done: () => log.push("paso"), auto: (i, on) => log.push(`auto ${i} ${on}`) });
		return el;
	};
	const key = (el: Element, type: string, k: string, shiftKey = false) => el.dispatchEvent(new dom.window.KeyboardEvent(type, { key: k, shiftKey, bubbles: true }));
	let el = make([0.5, null, 0.5]);
	const texts = () => [...el.querySelectorAll(".strakes-col-segment")].map((s) => s.textContent);
	t("Un tramo por columna y una línea en cada borde", [texts(), el.querySelectorAll(".strakes-col-handle").length], [["C1", "C2", "C3"], 2]);
	const handle = el.querySelector(".strakes-col-handle") as HTMLElement;
	key(handle, "keydown", "ArrowRight");
	key(handle, "keydown", "ArrowRight");
	key(handle, "keyup", "ArrowRight");
	key(handle, "keydown", "ArrowLeft", true);
	key(handle, "keyup", "ArrowLeft");
	t("Flechas: 1 %, con Mayús 5 %, y un paso al soltar", log, ["0.51  0.49", "0.52  0.48", "paso", "0.47  0.53", "paso"]);
	t("La barra sigue lo cambiado", [...el.querySelectorAll(".strakes-col-segment")].map((s) => s.getAttribute("aria-label")), ["C1: 47 %", "C2: Auto", "C3: 53 %"]);

	el = make([1 / 3, 1 / 3, 1 / 3]);
	const input = () => el.querySelectorAll<HTMLInputElement>(".strakes-col-input");
	t("Lo que no es entero, con un decimal", input()[0].value, "33,3");
	input()[2].value = "50";
	input()[2].dispatchEvent(new dom.window.Event("change"));
	t("Escribir en la última cambia la anterior", [log.join("|"), [...input()].map((i) => i.value)], ["0.333 0.167 0.5|paso", ["33,3", "16,7", "50"]]);
	input()[0].value = "x";
	input()[0].dispatchEvent(new dom.window.Event("change"));
	t("Lo que no vale no se guarda", [log.length, input()[0].value], [2, "33,3"]);
	const check = el.querySelectorAll<HTMLInputElement>(".strakes-col-auto input")[1];
	check.checked = true;
	check.dispatchEvent(new dom.window.Event("change"));
	t("Ajustar al contenido", log[2], "auto 1 true");
	el = make([0.5, 0.5], true);
	t("De serie: sin líneas y desactivada", [el.querySelectorAll(".strakes-col-handle").length, [...el.querySelectorAll("input")].every((i) => i.disabled)], [0, true]);
}

// ---------- Las tablas ----------
{
	const b: SpellTableBlock = { type: "spellTable" };
	const all = ["name", "time", "range", "save", "effect"] as const;
	t("Conjuros sin tocar: los de siempre; el efecto, lo que queda", spellTableWeights(b, all), [22, 14, 15, 17, 20]);
	const w: WeaponTableBlock = { type: "weaponTable" };
	t("Armas sin tocar; sin notas, lo que queda es del daño", [weaponTableWeights(w, ["name", "bonus", "damage", "notes", "mastery"]), weaponTableWeights(w, ["name", "bonus", "damage", "mastery"])], [[19, 13, 25, 20, 23], [19, 13, 45, 23]]);
	setTableWidths(b, all, [0.3, 0.1, 0.1, 0.2, 0.3]);
	const sum = (x: number[]) => x.reduce((a, y) => a + y, 0);
	const part = (x: number[], i: number) => Math.round((x[i] / sum(x)) * 1000) / 1000;
	const less = ["name", "time", "range", "effect"] as const;
	const hidden = spellTableWeights(b, less);
	t("Al ocultar una, las demás conservan su proporción", [part(hidden, 0), part(hidden, 1)], [0.375, 0.125]);
	setTableWidths(b, less, [0.5, 0.125, 0.125, 0.25]);
	const back = spellTableWeights(b, all);
	t("Tras mover las demás y volver a verla, recupera su ancho", [part(back, 3), part(back, 0)], [0.2, 0.4]);
	t("Se guarda en la plantilla; lo que no vale, no", (normalizeTemplate({ name: "T", blocks: [b, { type: "weaponTable", widths: { name: 30, bonus: -1, x: 5 } }, { type: "weaponTable", widths: [1] }] })?.blocks as { widths?: unknown }[]).map((x) => x.widths), [b.widths, { name: 30 }, undefined]);
}

// ---------- La barra y la vista previa ----------
{
	const doc = dom.window.document;
	const preview = (px: Record<string, number>) => {
		const el = doc.body.createDiv();
		const table = el.createEl("table", { cls: "strakes-stat-data-table" });
		const size = (x: HTMLElement, width: number) => (x.getBoundingClientRect = () => ({ width }) as DOMRect);
		size(table, Object.values(px).reduce((a, x) => a + x, 0));
		const tr = table.createEl("thead").createEl("tr");
		for (const c in px) size(tr.createEl("th", { cls: `is-${c}` }), px[c]);
		return el;
	};
	const open = (b: object, el: HTMLElement | null) => {
		const settingEl = doc.body.createDiv();
		const log: string[] = [];
		const o = { el, settingEl, log, sync: () => {} };
		const ctx = {
			readOnly: false,
			commit: (apply: () => void) => apply(),
			live: (apply: () => void, patch?: () => boolean) => (apply(), log.push(patch?.() ? "al momento" : "redibujar")),
			done: () => log.push("paso"),
			drawn: () => (o.el ? [o.el] : []),
			onDrawn: (sync: () => void) => (o.sync = sync),
		} as unknown as OptionsContext;
		const s = { settingEl, addExtraButton: () => s } as never;
		if ((b as Block).type === "grid") gridWidths(s, b as never, ctx);
		else tableWidths(s, b as never, ctx);
		return o;
	};
	const bar = (o: { settingEl: HTMLElement }) => [...o.settingEl.querySelectorAll<HTMLElement>(".strakes-col-segment")].map((x) => `${x.textContent}${x.classList.contains("is-fixed") ? ` fija ${parseFloat(x.style.getPropertyValue("--strakes-col-size")).toFixed(1)}` : ` ${Number(x.style.getPropertyValue("--strakes-col-share")).toFixed(1)}`}`);
	const lines = (o: { settingEl: HTMLElement }) => [...o.settingEl.querySelectorAll<HTMLElement>(".strakes-col-line")].map((x) => x.textContent);
	const right = (o: { settingEl: HTMLElement }, n = 0) => {
		const h = o.settingEl.querySelectorAll(".strakes-col-handle")[n];
		h.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight" }));
		h.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "ArrowRight" }));
	};

	const weapon: WeaponTableBlock = { type: "weaponTable" };
	const w = open(weapon, preview({ name: 100, bonus: 80, damage: 120, notes: 200 }));
	t("Armas: la cabecera que se ve, con lo que mide", bar(w), ["Arma 20.0", "Ataque 16.0", "Daño 24.0", "Notas 18.6", "Maestría 21.4"]);
	t("Sin maestría en la nota: en gris, y dicho en su fila", [lines(w).at(-1), w.settingEl.querySelector(".is-absent")?.textContent], ["MaestríaNo sale en la vista previa%", "Maestría"]);
	right(w);
	t("Al mover, la vista previa cambia al momento, sin redibujarse", [w.log, [...w.el!.querySelectorAll<HTMLElement>("th")].map((x) => `${x.className} ${parseFloat(x.style.getPropertyValue("--sb-col-width")).toFixed(0)}`)], [["al momento", "paso"], ["is-name has-width 21", "is-bonus has-width 15", "is-damage has-width 24", "is-notes has-width 40"]]);
	t("Se guardan los de todas, con el de maestría", Object.values(weapon.widths ?? {}).map((x) => Math.round(x)), [21, 15, 24, 19, 21]);
	const same = w.settingEl.querySelector(".strakes-col-bar");
	w.sync();
	t("Al redibujarse con las mismas columnas, no se rehace (el foco sigue)", w.settingEl.querySelector(".strakes-col-bar") === same, true);
	w.el = preview({ name: 100, bonus: 80, damage: 120, notes: 100, mastery: 100 });
	w.sync();
	t("Con una nota con maestría, los mismos porcentajes y ya no en gris", [bar(w), w.settingEl.querySelectorAll(".strakes-col-widths").length, w.settingEl.querySelectorAll(".is-absent").length], [["Arma 21.0", "Ataque 15.0", "Daño 24.0", "Notas 18.6", "Maestría 21.4"], 1, 0]);

	const s = open({ type: "spellTable", origin: true }, preview({ prepared: 25, name: 200, ritual: 25, time: 100, concentration: 25, range: 100, save: 100, effect: 125 }));
	t("Conjuros: P, R y C ocupan su sitio, sin repartir", bar(s), ["P fija 3.6", "Conjuro 22.0", "Origen 10.0", "R fija 3.6", "Tiempo 16.0", "C fija 3.6", "Alcance 16.0", "Salvación 16.0", "Efecto 20.0"]);
	t("Una línea en cada borde que se mueve; en el de P, no", s.settingEl.querySelectorAll(".strakes-col-handle").length, 7);
	t("Origen, sin orígenes: en gris, con su fila; las fijas, sin ella", lines(s).length, 6);
	right(s, 2);
	t("El borde de detrás de R mueve Origen y Tiempo", bar(s).filter((_, i) => i === 2 || i === 4), ["Origen 11.0", "Tiempo 15.0"]);
	const none = open({ type: "spellTable" }, null);
	t("Sin vista previa: todas las de la plantilla", bar(none).map((x) => x.split(" ")[0]), ["P", "Conjuro", "R", "Tiempo", "C", "Alcance", "Salvación", "Efecto"]);
	right(none);
	t("Y se dibuja como siempre", none.log, ["redibujar", "paso"]);

	const top = doc.body.createDiv("strakes-stat-top");
	const g = open({ type: "grid", columns: 2, blocks: [] }, top);
	right(g);
	t("Rejilla: al momento", [g.log, top.style.getPropertyValue("--sb-grid-template")], [["al momento", "paso"], "minmax(0, 51fr) minmax(0, 49fr)"]);
}

void (async () => {
	const attack: Record<string, unknown> = {};
	fillAttackFrom(attack, WEAPONS.longsword, { str: 17, dex: 12 }, true);
	const note = { statblock: "dnd5e-2024", name: "Danavar", entries: [{ kind: "actions", name: "{@weapon Espada Larga}", attack }] };
	const draw = async (b: object) => {
		const host = dom.window.document.body.createDiv();
		await renderStatblock({} as never, host, statblockLayout(readStatblock(note as never, ""), { template: { ...BUILTIN_TEMPLATE, blocks: [b as Block] }, catalog: DEFAULT_SETTINGS as never }), "a.md", new Component(), 1);
		return [...host.querySelectorAll<HTMLElement>("th")].map((th) => `${th.className} ${th.style.getPropertyValue("--sb-col-width")}`.trim());
	};
	t("Tabla sin tocar: como siempre", await draw({ type: "weaponTable" }), ["is-name", "is-bonus", "is-damage", "is-notes"]);
	t("Con anchos: los mismos en todas las notas; el de maestría, para Notas", await draw({ type: "weaponTable", widths: { name: 40, bonus: 10, damage: 25, notes: 5, mastery: 20 } }), ["is-name has-width 40%", "is-bonus has-width 10%", "is-damage has-width 25%", "is-notes has-width 25%"]);
	t("Sin notas ni maestría, su sitio va a la de delante", await draw({ type: "weaponTable", hide: ["notes"], widths: { name: 40, bonus: 10, damage: 25, notes: 5, mastery: 25 } }), ["is-name has-width 40%", "is-bonus has-width 10%", "is-damage has-width 50%"]);
})();

const options = readFileSync("src/statblock/templateOptions.ts", "utf8");
t("Una sola barra para los tres bloques, dentro de la fila de su opción", [options.split("columnBar(s.settingEl").length - 1, options.includes("setPlaceholder(gridDefaultWidths")], [1, false]);
