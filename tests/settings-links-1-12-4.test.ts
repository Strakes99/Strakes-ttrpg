// 1.12, paso 4: descripciones de los ajustes en una frase corta, lo gris de carpetas y prefijos, los enlaces con el teclado y
// con el aspecto de los del tema, y la barra de la pantalla de jugadores con el foco.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { Keymap } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/types";
import { createLinkEl } from "../src/links/linkify";
import { setLocale, t } from "./helpers";

setLocale("es");
type AnyObj = Record<string, any>;
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const settings = read("src/settings.ts");
const css = read("src/styles.css");

// ---------- Textos (P25) ----------
for (const lang of ["es", "en", "es-alt"]) {
	const texts = JSON.parse(read(`src/i18n/locales/${lang}.json`)) as Record<string, string>;
	const used = new Set([...settings.matchAll(/(?:desc: |setDesc\()T\("([^"]+)"/g)].map((m) => m[1]));
	for (const k of Object.keys(texts)) if (/^equipment\.(builtinDesc|ownDesc)|^settings\.(iconsInFolder|groupIgnore_\w+Desc)/.test(k)) used.add(k);
	const long = [...used].filter((k) => k in texts && (texts[k].length > 120 || /[.!?] /.test(texts[k].replace("SRD 5.2 ", ""))));
	t(`Descripciones de los ajustes, una frase corta (${lang})`, [used.size > 60, long], [true, []]);
}

// ---------- Carpetas y prefijos (P17) ----------
const placeholder = (key: string) => new RegExp(`key: "${key}"(?:, placeholder: ([^}]+?))? \\}`).exec(settings)?.[1] ?? null;
t("En gris, lo que se usa al vaciarlos", ["statblockFolder", "pcFolder", "spellFolder", "mapFolder", "statblockPrefix", "pcPrefix", "spellPrefix"].map(placeholder), ['"/"', '"/"', '"/"', 'T("settings.mapFolderEmpty")', null, null, null]);

// ---------- Enlaces con el teclado ----------
const doc = dom.window.document;
const P = dom.window.HTMLElement.prototype as unknown as AnyObj;
Object.defineProperty(P, "doc", { configurable: true, get(this: HTMLElement) { return this.ownerDocument; } });
P.setCssProps ??= () => {};
Object.assign(dom.window, { createEl: () => null, createSpan: (o: { cls: string[] }) => Object.assign(doc.createElement("span"), { className: o.cls.join(" ") }) });
(Keymap as AnyObj).isModEvent = (e: KeyboardEvent) => (e.ctrlKey ? "tab" : false);
let did: unknown[] = [];
const goblin = { path: "Goblin.md" };
const plugin: AnyObj = {
	settings: structuredClone(DEFAULT_SETTINGS),
	creatures: { find: (n: string) => (n === "Goblin" ? goblin : null) },
	spells: { find: () => null },
	app: { workspace: { getMostRecentLeaf: () => null, getLeaf: (w: unknown) => ({ openFile: async (f: AnyObj) => void did.push([f.path, w]) }) } },
};
const link = (name: string, cls: string) => {
	const host = doc.createElement("div");
	host.className = cls;
	doc.body.appendChild(host);
	const el = createLinkEl(plugin as never, { kind: "creature", name, display: name, raw: "" } as never, doc);
	host.appendChild(el);
	return el;
};
const key = (el: HTMLElement, o: AnyObj) => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...o }));
{
	const el = link("Goblin", "");
	t("Se alcanza con Tab", [el.getAttribute("tabindex"), el.getAttribute("role")], ["0", "link"]);
	key(el, { key: "Enter" });
	key(el, { key: "Enter", ctrlKey: true });
	key(el, { key: "Enter", repeat: true });
	key(el, { key: "a" });
	t("Intro, como un clic", did, [["Goblin.md", false], ["Goblin.md", "tab"]]);
	did = [];
	key(link("Goblin", "strakes-player"), { key: "Enter" });
	t("En la pantalla de jugadores, nada", did, []);
	const broken = link("Nadie", "");
	broken.dispatchEvent(new dom.window.Event("focus"));
	t("Uno roto dice lo que hará, también con el foco", [broken.classList.contains("is-creatable"), broken.getAttribute("aria-label")!.includes("Nadie")], [true, true]);
}

// ---------- Aspecto ----------
const rule = (sel: string) => css.split(`\n${sel} {\n`)[1]?.split("}")[0] ?? "";
t("Subrayado del tema, sin puntos", [rule(".strakes-link").includes("text-decoration-line: var(--link-decoration)"), /border-bottom/.test(rule(".strakes-link"))], [true, false]);
t("Los conjuros, sin cursiva propia", /\.strakes-link\.is-spell \{[^}]*italic/.test(css), false);
t("La barra de los jugadores, también con el foco", css.includes(".strakes-player-toolbar.has-key-focus {") && read("src/player/PlayerScreenView.ts").includes('"has-key-focus", (e.target as Element).matches(":focus-visible")'), true);
t("La Lista, con la variable de las Tarjetas", [rule(".strakes-pi-box").includes("font-size: var(--init-text"), /fontSize/.test(read("src/player/PlayerScreenView.ts"))], [true, false]);
