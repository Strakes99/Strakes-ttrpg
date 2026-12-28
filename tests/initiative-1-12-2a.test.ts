// 1.12, paso 2a: el candado, la iniciativa y lo escrito a medias en los campos del tracker y los encuentros.
import { dom } from "./jsdom-dom";
import { T } from "../src/i18n";
import { renderCombatantRow } from "../src/initiative/combatantRows";
import { combatIsLocked } from "../src/initiative/encounterUi";
import { InitiativeTracker, parseInitiative } from "../src/initiative/tracker";
import { DEFAULT_SETTINGS, VIEW_TYPE_INITIATIVE } from "../src/types";
import { holdField, watchTyping } from "../src/ui/typing";
import { clearNotices, fakePlugin, notices, setLocale, t } from "./helpers";

setLocale("es");
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.empty ??= function (this: HTMLElement) { this.replaceChildren(); };
P.setCssStyles ??= function (this: HTMLElement, s: object) { Object.assign(this.style, s); };
P.removeClass ??= function (this: HTMLElement, ...c: string[]) { this.classList.remove(...c); };
P.addClass = function (this: HTMLElement, ...c: string[]) { this.classList.add(...c); };
const doc = dom.window.document;
Object.assign(globalThis, { Event: dom.window.Event });
if (!("doc" in dom.window.Node.prototype)) Object.defineProperty(dom.window.Node.prototype, "doc", { get: () => doc });

function setup() {
	const p = fakePlugin();
	p.settings = { ...structuredClone(DEFAULT_SETTINGS), ...p.settings };
	Object.assign(p.app, { vault: { getAbstractFileByPath: () => null } });
	Object.assign(p.app.metadataCache, { getFileCache: () => null });
	return { p, tracker: new InitiativeTracker(p) };
}

// ---------- La iniciativa ----------
{
	const rolled = (text: string, mod: number) => {
		const all = Array.from({ length: 60 }, () => parseInitiative(text)!.value);
		return all.every((v) => v >= 1 + mod && v <= 20 + mod) && new Set(all).size > 1;
	};
	t("«−1» y «-1» son modificadores, como «+2» (Z3)", [rolled("-1", -1), rolled("−1", -1), rolled("+2", 2)], [true, true, true]);
	t("Un número solo es el valor", parseInitiative("15")?.value, 15);

	const { p, tracker } = setup();
	const id = tracker.add({ name: "Goblin", initiative: 5, hp: 7, maxHp: 10 }).id;
	const now = () => tracker.combatants.find((c) => c.id === id)!;
	const row = (locked: boolean) => {
		const host = doc.createElement("div");
		renderCombatantRow(host, { plugin: p, tracker, locked }, now());
		return (k: string) => host.querySelector<HTMLInputElement>(`[data-focus-key="${id}:${k}"]`)!;
	};
	const readOnly = () => ["name", "init", "hp", "max", "ac", "amount"].filter((k) => row(true)(k).readOnly);
	const write = (text: string) => {
		const el = row(false)("init");
		el.value = text;
		el.dispatchEvent(new dom.window.Event("change"));
		return [now().initiative, el.value];
	};
	t("Bloqueado, con iniciativa: no se escribe", readOnly(), ["name", "init", "hp", "max", "ac"]);
	clearNotices();
	t("Letras: avisa y vuelve lo de antes", [write("abc"), [...notices()]], [[5, "5"], [T("initiativeView.invalidInitiative")]]);
	clearNotices();
	t("Vaciarla la deja vacía, sin tirar (Z4)", [write("")[0], notices().length], [null, 0]);
	t("Bloqueado, sin iniciativa: se puede poner (Z1)", readOnly(), ["name", "hp", "max", "ac"]);

	const quick = (text: string) => {
		const el = row(true)("amount");
		el.value = text;
		el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" }));
		return now().tempHp ?? null;
	};
	t("«15t» da temporales y «T0» los quita", [quick("15t"), quick("T0")], [15, null]);
}

// ---------- El candado, desde fuera ----------
{
	const { p } = setup();
	const views = (...locked: boolean[]) => {
		Object.assign(p.app, { workspace: { getLeavesOfType: (type: string) => (type === VIEW_TYPE_INITIATIVE ? locked.map((combatLocked) => ({ view: { combatLocked } })) : []) } });
		return combatIsLocked(p);
	};
	t("Cuenta solo un tracker abierto y bloqueado", [views(), views(false), views(true), views(false, true)], [false, false, true, true]);
}

// ---------- Lo escrito a medias ----------
{
	const make = (leave: boolean) => {
		const box = doc.body.appendChild(doc.createElement("div"));
		watchTyping(box, { leave });
		const saved: string[] = [];
		const draw = (live = false) => {
			box.replaceChildren();
			const el = box.appendChild(doc.createElement("input"));
			el.value = "7";
			el.dataset.focusKey = "a:hp";
			if (live) el.dataset.live = "true";
			el.addEventListener("change", () => saved.push(el.value));
			return el;
		};
		return { box, draw, saved };
	};
	const type = (el: HTMLInputElement, text: string) => {
		el.value = text;
		el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
	};
	const esc = (el: HTMLElement) => {
		const evt = new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		el.dispatchEvent(evt);
		return evt.defaultPrevented;
	};

	const a = make(false);
	let el = a.draw();
	el.focus();
	type(el, "31");
	t("Esc descarta lo escrito, sin guardar", [esc(el), el.value, a.saved.length], [true, "7", 0]);
	t("Sin nada escrito, en el tracker Esc sigue su camino", [esc(el), doc.activeElement === el], [false, true]);

	type(el, "31");
	let back = holdField(a.box);
	el = a.draw();
	back();
	t("Al redibujar se conserva lo escrito y el foco", [el.value, doc.activeElement === el], ["31", true]);
	t("Y Esc vuelve a lo guardado", [esc(el), el.value], [true, "7"]);
	el.blur();
	t("Después, salir del campo no guarda nada", a.saved, []);

	el.focus();
	back = holdField(a.box);
	el = a.draw();
	el.value = "4";
	back();
	t("Sin escribir, un valor cambiado desde fuera no es algo escrito", [esc(el), el.value], [false, "4"]);

	const b = make(true);
	el = b.draw(true);
	el.focus();
	type(el, "9");
	back = holdField(b.box);
	el = b.draw(true);
	el.value = "9";
	back();
	let heard = "";
	el.addEventListener("input", () => (heard = el.value));
	t("Un campo que guarda cada letra: Esc vuelve a lo del principio y lo avisa", [esc(el), el.value, heard], [true, "7", "7"]);
	t("En la ventana, Esc sin nada escrito sale del campo", [esc(el), doc.activeElement === el], [true, false]);
}
