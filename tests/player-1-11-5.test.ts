// 1.11, paso 5c: los fallos comprobados de la pantalla de jugadores y los ajustes (4.1 a 4.5 de «Comprobación para la 1.11»).
import { readFileSync } from "node:fs";
import "./jsdom-dom";
import { HeadingCache, Menu } from "obsidian";
import { T } from "../src/i18n";
import { headingSubpath, sectionAt, sectionPlace } from "../src/player/section";
import { addSectionItem, connectHeadingMenus, sectionOfLine } from "../src/player/sectionMenu";
import { folderValue, StrakesSettingTab } from "../src/settings";
import { DEFAULT_SETTINGS, VIEW_TYPE_PLAYER } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
// Las descripciones con enlaces, en un div (las ayudas de `jsdom-dom` son de los elementos).
(globalThis as Record<string, unknown>).createFragment = (f?: (el: HTMLElement) => void) => {
	const el = createDiv();
	f?.(el);
	return el;
};

// ---------- 4.1: secciones con el mismo título ----------
/** Los encabezados de un texto, como los da Obsidian. */
const headings = (text: string): HeadingCache[] => {
	let offset = 0;
	return text.split("\n").flatMap((line, n) => {
		const start = offset;
		offset += line.length + 1;
		const m = /^(#+) (.*)$/.exec(line);
		return m ? [{ heading: m[2], level: m[1].length, position: { start: { line: n, col: 0, offset: start }, end: { line: n, col: line.length, offset: start + line.length } } }] : [];
	});
};
const note = "# Cripta\n## Tesoro\noro\n# Torre\n## Tesoro\nplata\n### Detalle\nx\n## Tesoro\ncobre\n## Final\nfin";
const section = (text: string, from: string, i: number) => {
	const place = sectionPlace(headings(from), i);
	const at = place && sectionAt(headings(text), place);
	return at ? text.slice(at.start, at.end).trim() : at;
};
t("Cada «Tesoro», el suyo, hasta el siguiente título de su nivel", [1, 3, 5].map((i) => section(note, note, i)), ["## Tesoro\noro", "## Tesoro\nplata\n### Detalle\nx", "## Tesoro\ncobre"]);
t("Un título que no se repite, como siempre", [sectionPlace(headings(note), 0), sectionPlace(headings(note), 6)], [undefined, undefined]);
t("Con texto nuevo delante, sigue en la suya", section(`# Prólogo\n## Tesoro\nnada\n${note}`, note, 3), "## Tesoro\nplata\n### Detalle\nx");
t("Si ya no está, nada (no otra)", section("# Cripta\n## Tesoro\noro", note, 3), null);
t("La última llega al final de la nota", section("# A\nuno\n# A\ndos", "# A\nuno\n# A\ndos", 1), "# A\ndos");
t("Un título con «#» no corta el enlace", ["Sala #3", "C# y D#", "^Nota"].map(headingSubpath), ["#Sala 3", "#C y D", "#Nota"]);
{
	// Para Obsidian son el mismo título: con solo el enlace daría siempre el primero.
	const alike = "# Sala 3\nuno\n# Sala #3\ndos";
	t("«Sala 3» y «Sala #3», cada una la suya", [0, 1].map((i) => section(alike, alike, i)), ["# Sala 3\nuno", "# Sala #3\ndos"]);
}

// ---------- Con el clic derecho ----------
{
	const sent: unknown[] = [];
	const file = { path: "Cripta.md" };
	const plugin = {
		app: { metadataCache: { getFileCache: () => ({ headings: headings(note) }) }, vault: { getFileByPath: (p: string) => (p === file.path ? file : null) } },
		sendToPlayers: (c: unknown) => sent.push(c),
	} as never;
	const second = { kind: "note", path: file.path, subpath: "#Tesoro", place: { path: ["Torre", "Tesoro"], nth: 0 } };
	t("La sección de la línea del cursor", [sectionOfLine(plugin, file as never, 5), sectionOfLine(plugin, { path: "x" } as never, -1)], [second, null]);
	const none = new Menu();
	addSectionItem(plugin, none, null);
	t("Sin título encima, el menú del editor no la lleva", (none as unknown as { items: unknown[] }).items.length, 0);

	/** Clic derecho en `selector` de una sección dibujada que empieza en `line` (null: no es de una nota abierta). */
	const click = (html: string, selector: string, line: number | null, text = note) => {
		const el = document.createElement("div");
		el.innerHTML = html;
		connectHeadingMenus(plugin, el, { sourcePath: file.path, getSectionInfo: () => (line === null ? null : { lineStart: line, lineEnd: line, text }) } as never);
		const stub = Menu as unknown as { last: { items: { title: string; click?: () => void }[] } | null };
		stub.last = null;
		const evt = new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
		el.querySelector(selector)?.dispatchEvent(evt);
		return { items: stub.last?.items ?? [], prevented: evt.defaultPrevented };
	};
	const h2 = "<h2>Tesoro <a>enlace</a></h2>";
	const menu = click(h2, "h2", 4);
	menu.items[0]?.click?.();
	t("Modo lectura: sobre un título, su sección", [menu.items.map((i) => i.title), menu.prevented, sent], [[T("main.sendSectionToPlayerScreen")], true, [second]]);
	// La vista previa flotante de `[[Cripta#Tesoro]]` solo tiene ese trozo: su línea 0 no es la de la nota.
	const piece = note.split("\n").slice(4).join("\n");
	t("En un trozo de la nota, nada: enviaría otra sección", [click(h2, "h2", 0, piece), click(h2, "h2", 4, piece)].map((x) => [x.items.length, x.prevented]), [[0, false], [0, false]]);
	t("Ni en un enlace, ni en un párrafo, ni fuera de una nota, ni en un título que no es de la nota", [click(h2, "a", 4), click("<p>x</p>", "p", 5), click(h2, "h2", null), click(h2, "h2", 5)].map((x) => [x.items.length, x.prevented]), [[0, false], [0, false], [0, false], [0, false]]);
}

// ---------- 4.2: vaciar un número ----------
{
	const plugin = { settings: structuredClone(DEFAULT_SETTINGS), registerEvent() {}, events: { on() {} }, icons: { names: () => [], dir: "" }, manifest: {} };
	const tab = new StrakesSettingTab({} as never, plugin as never);
	const numbers: Record<string, unknown> = {};
	const walk = (x: unknown): void => {
		if (!x || typeof x !== "object") return;
		const o = x as { type?: string; key?: string; defaultValue?: unknown };
		if (o.type === "number" && o.key) numbers[o.key] = o.defaultValue;
		for (const v of Object.values(x)) walk(v);
	};
	walk(tab.getSettingDefinitions());
	const s = DEFAULT_SETTINGS;
	t("Los números de los ajustes vuelven a su valor por defecto al vaciarlos", numbers, { cardSize: s.cardSize, cardGap: s.cardGap, initiativeTextSize: s.initiativeTextSize, attunementLimit: s.attunementLimit, noticeDuration: 5 });
}

// ---------- 4.3 a 4.5 ----------
t("Solo se oculta la cabecera de la pantalla de jugadores", [...readFileSync("src/styles.css", "utf8").matchAll(/strakes-player-window ([^{]*view-header)/g)].map((m) => m[1]), [`.workspace-leaf-content[data-type="${VIEW_TYPE_PLAYER}"] > .view-header`]);
t("Carpeta de mapas: «/» es la raíz; vacía, la de la imagen", ["/", " // ", "", "Mapas/", "A/B"].map((v) => folderValue("mapFolder", v)), ["/", "/", "", "Mapas", "A/B"]);
t("En las demás carpetas, la raíz es vacía", folderValue("spellFolder", "/"), "");
for (const locale of ["es", "en"]) {
	setLocale(locale);
	t(`El ajuste de agrupar nombra el botón (${locale})`, T("settings.groupIgnoreHowDesc").includes(T("encounters.optGroup")), true);
}
