// 1.12, paso 1a: el pie común de los diálogos (`dialogFooter`): orden de los botones (P8), Intro (P19) y lo que ya no pregunta (P9).
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { ButtonComponent, Modal, Scope, Setting } from "obsidian";
import { dialogFooter } from "../src/ui/modals";
import { setLocale, t } from "./helpers";

setLocale("es");
const doc = dom.window.document;
(dom.window.HTMLElement.prototype as unknown as { empty(this: HTMLElement): void }).empty = function () {
	this.replaceChildren();
};

// Lo justo de Setting y ButtonComponent (en el sustituto de Obsidian están vacíos).
const made = new WeakMap<object, { info: HTMLElement; control: HTMLElement }>();
const parts = (s: Setting & { containerEl?: HTMLElement }) => {
	let p = made.get(s);
	if (!p) {
		p = { info: doc.createElement("div"), control: doc.createElement("div") };
		s.containerEl!.append(p.info, p.control);
		made.set(s, p);
	}
	return p;
};
Object.defineProperty(Setting.prototype, "infoEl", { get(this: Setting) { return parts(this).info; } });
type Button = { el?: HTMLButtonElement; host?: HTMLElement };
// El constructor del sustituto no guarda el contenedor: los de la izquierda se ponen en la última caja creada.
const buttonEl = (b: Button) => {
	if (!b.el) {
		b.el = doc.createElement("button");
		(b.host ?? [...doc.querySelectorAll<HTMLElement>(".strakes-footer-aside")].pop()!).append(b.el);
	}
	return b.el;
};
Object.assign(ButtonComponent.prototype, {
	setButtonText(this: Button, s: string) { buttonEl(this).textContent = s; return this; },
	onClick(this: Button, f: () => void) { buttonEl(this).onclick = f; return this; },
	setTooltip(this: Button) { return this; },
	setDestructive(this: Button) { buttonEl(this).classList.add("red"); return this; },
	setCta(this: Button) { buttonEl(this).classList.add("cta"); return this; },
});
Object.assign(Setting.prototype, {
	addButton(this: Setting, f: (b: ButtonComponent) => void) {
		const b = new (ButtonComponent as unknown as new () => ButtonComponent)();
		(b as unknown as Button).host = parts(this).control;
		f(b);
		return this;
	},
});

function dialog() {
	const m = new Modal({} as never) as Modal & { closed: boolean };
	m.modalEl = doc.createElement("div");
	m.contentEl = doc.createElement("div");
	m.modalEl.append(m.contentEl);
	doc.body.append(m.modalEl);
	m.scope = new Scope();
	m.closed = false;
	m.close = () => void (m.closed = true);
	return m;
}
const shown = (m: Modal) =>
	[...m.modalEl.querySelectorAll("button")].map((b) => `${b.closest(".strakes-footer-aside") ? "‖" : ""}${b.textContent}${b.classList.contains("cta") ? "*" : ""}${b.classList.contains("red") ? "!" : ""}`);

let log: string[] = [];
const act = (text: string, destructive = false) => ({ text, destructive, onClick: () => void log.push(text) });

const m = dialog();
dialogFooter(m, { main: act("Guardar"), aside: [act("Eliminar", true)] });
t("orden: Eliminar aparte, Guardar y Cancelar", shown(m), ["‖Eliminar!", "Guardar*", "Cancelar"]);

const icons = dialog();
dialogFooter(icons, { main: act("Nuevo nombre"), more: [act("Reemplazar", true)], cancel: act("Omitir") });
t("con otra salida y otro texto en lugar de Cancelar", shown(icons), ["Nuevo nombre*", "Reemplazar!", "Omitir"]);

// Intro.
const keys = (x: Modal) => (x.scope as unknown as { keys: { key: string; run: (e: unknown) => unknown }[] }).keys;
const enter = (x: Modal, target: Element, extra = {}) => {
	log = [];
	const result = keys(x)[0].run({ target, repeat: false, isComposing: false, ...extra });
	return [log.join(), result];
};
const add = (tag: string, type?: string) => {
	const el = doc.createElement(tag);
	if (type) el.setAttribute("type", type);
	m.contentEl.append(el);
	return el;
};
t("Intro en un campo: acepta", enter(m, add("input", "text")), ["Guardar", false]);
t("Intro en un desplegable: acepta", enter(m, add("select")), ["Guardar", false]);
t("Intro en un cuadro de varias líneas: no acepta", enter(m, add("textarea")), ["", undefined]);
t("Intro en un botón: lo del botón", enter(m, add("button")), ["", undefined]);
t("Intro en un buscador: no acepta", enter(m, add("input", "search")), ["", false]);
const zoom = add("input", "number");
zoom.className = "strakes-own-enter";
t("Intro en un campo con su propio Intro (el zoom del retrato): no acepta", enter(m, zoom), ["", undefined]);
t("el zoom del retrato tiene su propio Intro (el del deslizador común)", [readFileSync("src/initiative/portrait.ts", "utf8").includes("sliderWithNumber("), readFileSync("src/ui/controls.ts", "utf8").includes("strakes-slider-number strakes-own-enter")], [true, true]);
t("Intro mantenido: no acepta", enter(m, add("input", "text"), { repeat: true }), ["", false]);
t("Intro escribiendo con un teclado de composición: no acepta", enter(m, add("input", "text"), { isComposing: true }), ["", undefined]);

dialogFooter(m, { main: act("Otra") });
t("al rehacer el pie: un solo pie y una sola tecla", [m.modalEl.querySelectorAll(".strakes-modal-footer").length, keys(m).length], [1, 1]);
t("al rehacer el pie: Intro hace lo nuevo", enter(m, m.contentEl), ["Otra", false]);
[...m.modalEl.querySelectorAll<HTMLElement>(".strakes-modal-footer button")].pop()!.click();
t("Cancelar cierra", m.closed, true);

// Todos los diálogos de la lista usan el pie común.
const src = (p: string) => readFileSync(`src/${p}`, "utf8");
for (const [file, n] of [["map/mapModals.ts", 5], ["initiative/conditionUi.ts", 1], ["initiative/encounterUi.ts", 1], ["initiative/portrait.ts", 1], ["initiative/changeStatblock.ts", 1], ["statblock/equipmentUi.ts", 1]] as const)
	t(`${file}: pie común`, [src(file).split("dialogFooter(").length - 1, src(file).includes("modalFooter(")], [n, false]);
t("«Vaciar todo» y eliminar una capa no preguntan", [src("initiative/InitiativeView.ts").includes("confirmDialog"), src("map/MapView.ts").includes("confirmDialog")], [false, false]);
t("«Restablecer» pregunta", [src("initiative/conditionUi.ts").includes("await confirmReset("), src("statblock/equipmentUi.ts").includes("await confirmReset(")], [true, true]);
