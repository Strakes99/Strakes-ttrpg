// 1.11, paso 3: moverse entre notas. Crear la nota de un enlace roto de conjuro o criatura (5.8), ir a la opción de clase y
// no solo a su entrada, y la vista previa del formulario al día con el tracker (5.4).
import { dom } from "./jsdom-dom";
import { Component, Keymap, TFile } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { createLinkEl, refreshBrokenLinks } from "../src/links/linkify";
import { StatblockEditorView } from "../src/statblock/StatblockEditorView";
import { buildForm } from "../src/statblock/form";
import { renderStatblock } from "../src/statblock/render";
import { statblockLayout } from "../src/statblock/layout";
import { readStatblock } from "../src/statblock/data";
import { BUILTIN_TEMPLATE } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
P.empty = function (this: HTMLElement) { this.replaceChildren(); };
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.hasClass = function (this: HTMLElement, c: string) { return this.classList.contains(c); };
P.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };
P.setCssStyles = function (this: HTMLElement, s: AnyObj) { Object.assign(this.style, s); };
P.getAttr = function (this: HTMLElement, k: string) { return this.getAttribute(k); };
P.scrollIntoView = function () {};
Object.defineProperty(P, "doc", { configurable: true, get(this: HTMLElement) { return this.ownerDocument; } });
// `createSpan` de la ventana, con varias clases (las de un enlace).
const span = (o: { cls: string[] }) => Object.assign(dom.window.document.createElement("span"), { className: o.cls.join(" ") });
Object.assign(dom.window, { createEl: () => null, createSpan: span });
for (const k of ["HTMLDetailsElement", "Event"]) (globalThis as AnyObj)[k] = (dom.window as AnyObj)[k];
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

// ---------- Una bóveda de mentira ----------
const files = new Map<string, AnyObj>();
const props = new Map<string, AnyObj>();
const body = new Map<string, string>();
const opened: unknown[] = [];
let where: unknown;
const found = (kind: string, name: string) => [...files.values()].find((f) => props.get(f.path)?.[kind] && props.get(f.path)?.name === name) ?? null;
const leaf = {
	setViewState: async (v: AnyObj) => void opened.push([v.type, v.state.file, where]),
	openFile: async (f: AnyObj) => void opened.push(["nota", f.path, where]),
};
const app: AnyObj = {
	vault: {
		getAbstractFileByPath: (p: string) => files.get(p) ?? null,
		createFolder: async () => {},
		create: async (path: string, text: string) => {
			const f = Object.assign(new (TFile as any)(), { path, basename: path.split("/").pop()?.replace(/\.md$/, ""), extension: "md" });
			files.set(path, f);
			body.set(path, text);
			return f;
		},
		read: async (f: AnyObj) => body.get(f.path) ?? "",
		cachedRead: async (f: AnyObj) => body.get(f.path) ?? "",
	},
	metadataCache: { getFileCache: (f: AnyObj) => ({ frontmatter: props.get(f.path) }) },
	fileManager: {
		processFrontMatter: async (f: AnyObj, fn: (fm: AnyObj) => void) => {
			const fm = { ...props.get(f.path) };
			fn(fm);
			props.set(f.path, fm);
		},
	},
	workspace: { getLeavesOfType: () => [], getLeaf: (w: unknown) => ((where = w), leaf), revealLeaf: async () => {} },
};
const settings: AnyObj = { ...structuredClone(DEFAULT_SETTINGS), spellFolder: "", statblockFolder: "", spellPrefix: "SP-", statblockPrefix: "ST-" };
let ready = true; // Obsidian ya leyó las notas nuevas
const plugin: AnyObj = {
	app,
	settings,
	tracker: { withHp: (c: unknown) => c },
	spells: { find: (n: string) => (ready ? found("spell", n) : null), read: () => undefined, notes: () => [] },
	creatures: { find: (n: string) => (ready ? found("statblock", n) : null), notes: () => [] },
	tagIndex: { all: async () => new Map(), usesOf: () => [] },
};
const link = (kind: "spell" | "creature" | "condition" | "weapon", name: string, host: HTMLElement = dom.window.document.body, more: AnyObj = {}) => {
	const el = createLinkEl(plugin as never, { kind, name, display: name, raw: "", ...more }, dom.window.document);
	host.appendChild(el);
	return el;
};
/** Lanza el evento y dice si se atendió. */
const fire = (el: HTMLElement, type: string) => {
	const ev = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true });
	el.dispatchEvent(ev);
	return ev.defaultPrevented;
};
const hover = (el: HTMLElement) => (fire(el, "pointerover"), [el.getAttribute("aria-label"), el.classList.contains("is-creatable")]);

void (async () => {
	// ---------- 5.8 ----------
	{
		const el = link("spell", "Bola de Fuego", undefined, { display: "una bola", source: "XPHB" });
		const twin = link("spell", "Bola de Fuego");
		t("Roto: dice lo que hará", hover(el), ["Crear el conjuro «Bola de Fuego»", true]);
		t("Criatura: también", hover(link("creature", "Goblin")), ["Crear el statblock «Goblin»", true]);
		ready = false;
		fire(el, "click");
		fire(el, "click");
		await tick();
		t("Clic: una sola nota (aunque se pulse dos veces), y su formulario en la misma pestaña", [[...files.keys()], opened], [["SP-Bola de Fuego.md"], [["strakes-spell-editor", "SP-Bola de Fuego.md", false]]]);
		t("Con el nombre de la marca, no el texto, y su libro", [props.get("SP-Bola de Fuego.md")?.name, props.get("SP-Bola de Fuego.md")?.source], ["Bola de Fuego", "XPHB"]);
		ready = true;
		refreshBrokenLinks(plugin as never);
		t(
			"Los enlaces a la vista dejan de verse rotos",
			[el, twin].map((x) => [x.className, x.textContent, x.getAttribute("aria-label")]),
			[["strakes-link is-spell", "una bola", null], ["strakes-link is-spell", "Bola de Fuego", null]],
		);
		// Revisión de la 1.11, R5: su nota se borra con el enlace a la vista.
		files.clear();
		opened.length = 0;
		fire(twin, "click");
		await tick();
		t("Borrada su nota, el clic la crea otra vez", [[...files.keys()], opened.length], [["SP-Bola de Fuego.md"], 1]);
	}
	{
		opened.length = 0;
		fire(link("creature", "Ogro", dom.window.document.body.createDiv({ cls: "strakes-sb-preview" })), "click");
		await tick();
		t("Desde la vista previa de un formulario: en otra pestaña", [opened, props.get("ST-Ogro.md")?.name], [[["strakes-statblock-editor", "ST-Ogro.md", "tab"]], "Ogro"]);
	}
	{
		opened.length = 0;
		const mod = Keymap.isModEvent;
		(Keymap as AnyObj).isModEvent = () => "tab";
		fire(link("creature", "Orco"), "click");
		(Keymap as AnyObj).isModEvent = mod;
		await tick();
		t("Con Ctrl: en otra pestaña", opened, [["strakes-statblock-editor", "ST-Orco.md", "tab"]]);
	}
	{
		opened.length = 0;
		const el = link("creature", "Troll");
		files.set("ST-Troll.md", { path: "ST-Troll.md" });
		props.set("ST-Troll.md", { statblock: "x", name: "Troll" });
		const before = files.size;
		fire(el, "click");
		await tick();
		t("Si la nota ya existe: se abre, sin crear otra", [files.size - before, opened, el.classList.contains("is-unresolved")], [0, [["nota", "ST-Troll.md", false]], false]);
	}
	{
		const before = files.size;
		let reached = 0;
		const out = ["strakes-player", "strakes-tpl-preview"].map((cls) => {
			const host = dom.window.document.body.createDiv({ cls });
			host.addEventListener("click", () => reached++);
			const el = link("spell", "Volar", host);
			return [hover(el), fire(el, "click")];
		});
		await tick();
		const off = (name: string) => [[`No se encontró «${name}»`, false], false];
		t("Pantalla de jugadores y editor de plantillas: no crea, y el clic sigue", [out, files.size - before, reached], [[off("Volar"), off("Volar")], 0, 2]);
	}

	// ---------- La opción de clase ----------
	const note = {
		statblock: "dnd5e-2024",
		name: "Damien",
		pc: true,
		entries: [
			{ kind: "traits", name: "Otra", text: "Nada." },
			{ kind: "traits", name: "Maniobras", text: "Intro.", options: { items: [{ name: "Riposte", text: "Uno." }, { name: "Trampa", text: "Dos.", chosen: true, uses: 2 }] } },
		],
	};
	const draw = async (extra: AnyObj, targets = true) => {
		const host = dom.window.document.body.createDiv();
		const template = { ...BUILTIN_TEMPLATE, ...extra, blocks: [{ type: "section", field: "traits" }] } as never;
		await renderStatblock({} as never, host, statblockLayout(readStatblock(note, ""), { template, catalog: settings as never }), "a.md", new Component(), 1, undefined, targets);
		return host;
	};
	const optionTargets = (el: HTMLElement) => [...new Set(Array.from(el.querySelectorAll('[data-sb-target*=":option:"]'), (x) => x.getAttribute("data-sb-target")))].sort();
	const both = ["entry:entries:1:option:0", "entry:entries:1:option:1"];
	for (const look of ["open", "folded", "names"]) t(`Vista previa: cada opción lleva a la suya (${look})`, optionTargets(await draw({ optionsShow: "all", optionsLook: look })), both);
	t("Las de «Sin elegir», también", optionTargets(await draw({ optionsShow: "folded", optionsLook: "open" })), both);
	t("En la hoja, nada", optionTargets(await draw({ optionsShow: "all" }, false)), []);

	const view = Object.create(StatblockEditorView.prototype) as AnyObj;
	Object.assign(view, { app, plugin, previewEl: dom.window.document.body.createDiv().createDiv(), formEl: dom.window.document.body.createDiv(), openSections: new Map() });
	const form = { plugin, draft: structuredClone(note), file: null, fallbackName: "", changed: () => {}, rerender: () => {}, remapUsed: () => {}, openSections: new Map(), stashed: new WeakMap() };
	buildForm(view.formEl, form as never);
	view.focusTarget("entry:entries:1:option:1");
	const active = dom.window.document.activeElement as HTMLInputElement;
	t("Formulario: el cursor va al nombre de la opción", active.value, "Trampa");
	t("Y resalta su fila (elegida, nombre, texto, botones y usos)", view.formEl.querySelectorAll(".strakes-sb-flash").length, 5);
	t("Su tarjeta se despliega", !!active.closest(".is-folded"), false);

	// Al revés: al entrar en un campo de la opción, la vista previa va a ella.
	const followed = async (extra: AnyObj, visible: (el: HTMLElement) => boolean) => {
		view.previewEl.replaceChildren(await draw(extra));
		view.followed = null;
		for (const el of Array.from(view.previewEl.querySelectorAll("*")) as HTMLElement[]) el.getBoundingClientRect = () => ({ top: 900, bottom: 920, height: visible(el) ? 20 : 0 }) as DOMRect;
		view.followField(view.formEl.querySelector(".strakes-f-options textarea"));
		return Array.from(view.previewEl.querySelectorAll(".strakes-sb-flash"), (x) => (x as HTMLElement).getAttribute("data-sb-target"));
	};
	settings.formFollowField = true;
	t("Desde su texto, la vista previa va a la opción", await followed({ optionsShow: "all" }, () => true), ["entry:entries:1:option:0"]);
	t("En un desplegable cerrado, a su entrada", await followed({ optionsShow: "folded" }, (el) => !el.closest("details")), ["entry:entries:1"]);
	t("Si la plantilla no la enseña, a su entrada", await followed({}, () => true), ["entry:entries:1"]);

	// ---------- 5.4 ----------
	const block = (used: string) => body.set("ST-Lobo.md", `\`\`\`strakes-statblock\n${used}\`\`\`\n`);
	const file = await app.vault.create("ST-Lobo.md", "");
	block("");
	let redraws = 0;
	const width = (value: number) => Object.defineProperty(view.previewEl, "clientWidth", { value, configurable: true });
	Object.assign(view, {
		file,
		draft: { statblock: "dnd5e-2024", name: "Lobo", hp: 11, entries: [{ kind: "actions", name: "Aullido", uses: 2 }] },
		pendingKeys: new Map(),
		schedulePreview: () => redraws++,
		stale: false,
	});
	width(300);
	const follow = async () => {
		redraws = 0;
		await view.followUsed();
		return redraws;
	};
	await view.preparePreview();
	t("Nada cambió: no se redibuja", await follow(), 0);
	block("entries.0: 1\n");
	t("Una casilla gastada: se redibuja", await follow(), 1);
	await view.preparePreview();
	t("Y ya está al día", await follow(), 0);
	view.readsHp = false;
	view.drawnUsed = view.usedKey(file.path, new Map([["entries.0", 1]]));
	block("entries.0: 1\nhp: 5\n");
	t("Los PG, si la plantilla no los enseña: no", await follow(), 0);
	view.readsHp = true;
	t("Y si los enseña: sí", await follow(), 1);
	view.drawnUsed = view.usedKey(file.path, new Map([["entries.0", 1], ["hp", 5]]));
	settings.combat.combatants = [{ id: "1", name: "Lobo", statblock: "ST-Lobo.md", hp: 7, maxHp: 11, tempHp: null }];
	t("Los PG de su combatiente: se redibuja", await follow(), 1);
	width(0);
	t("Con la pestaña oculta: al mostrarla", [await follow(), view.stale], [0, true]);
})();
