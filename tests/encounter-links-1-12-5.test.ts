// 1.12, paso 5: las notas y los mapas enlazados al combate y a los encuentros guardados.
import { dom } from "./jsdom-dom";
import { Menu, TFile } from "obsidian";
import { linkable, renderEncounterLinks } from "../src/initiative/encounterLinks";
import { applyRenames, draftFromCombat, normalizeEncounter } from "../src/initiative/encounters";
import { renameLinks } from "../src/initiative/linkData";
import { InitiativeTracker } from "../src/initiative/tracker";
import { DEFAULT_SETTINGS } from "../src/types";
import { clearNotices, fakePlugin, notices, setLocale, t } from "./helpers";

setLocale("es");
const NOTE = "Lugares/Cripta.md";
const MAP = "Mapas/Cripta.smap";

// ---------- El combate ----------
{
	const tr = new InitiativeTracker(fakePlugin());
	tr.add({ name: "Goblin", initiative: 10, hp: 7, maxHp: 7 });
	tr.flushHistory();
	t("Sin enlaces, la propiedad no está", "links" in tr.state, false);
	tr.addLink(NOTE);
	tr.flushHistory();
	tr.addLink(NOTE);
	tr.addLink(MAP);
	tr.flushHistory();
	t("Se añaden sin repetir", tr.links, [NOTE, MAP]);
	tr.undo();
	t("Se deshace", tr.links, [NOTE]);
	tr.redo();
	tr.removeLink(NOTE);
	tr.flushHistory();
	t("Se quita uno", tr.links, [MAP]);
	tr.rewriteHistory((s) => void renameLinks(s, new Map([[MAP, "Mapas/Nueva.smap"]])), JSON.stringify(MAP));
	tr.undo();
	t("Un mapa renombrado, también en lo que se deshace", tr.links, [NOTE, "Mapas/Nueva.smap"]);
	tr.clearMonsters();
	t("Quitar enemigos no los quita", tr.links.length, 2);
	tr.flushHistory();
	tr.clearAll();
	tr.flushHistory();
	t("Vaciar todo, sí", "links" in tr.state, false);
	tr.undo();
	t("Y se deshace", tr.links.length, 2);
	tr.insert([], { replace: false, links: [NOTE, "C.md"] });
	t("Cargar añadiendo: se suman sin repetir", tr.links, [NOTE, "Mapas/Nueva.smap", "C.md"]);
	tr.insert([], { replace: true, links: ["D.md"] });
	t("Cargar reemplazando: los del encuentro", tr.links, ["D.md"]);
	tr.insert([], { replace: true });
	t("Y sin ninguno, ninguno", tr.links, []);
}

// ---------- El encuentro guardado ----------
{
	const state = { combatants: [], currentId: null, round: 1, links: [NOTE, MAP] };
	const { encounter } = draftFromCombat(state, DEFAULT_SETTINGS.encounterSave);
	encounter.links?.push("X.md");
	t("«Guardar como encuentro»: con los del combate, en una copia", [encounter.links, state.links.length], [[NOTE, MAP, "X.md"], 2]);
	const read = normalizeEncounter({ name: "A", combatants: [], links: [NOTE, 3, "", NOTE] }, "A");
	t("Se leen; lo que no vale, fuera", read?.links, [NOTE]);
	t("Los de antes, sin la propiedad", "links" in (normalizeEncounter({ name: "A" }, "A") ?? {}), false);
	t("Siguen al archivo", read && [applyRenames(read, [[NOTE, "B.md"]]), read.links], [true, ["B.md"]]);
	t("Otro archivo no los cambia", read && applyRenames(read, [["Z.md", "Y.md"]]), false);
}

// ---------- Los enlaces dibujados ----------
{
	const file = (path: string, extension: string) => Object.assign(new TFile(), { path, extension });
	t("Se pueden enlazar notas y mapas que no estén ya", [file(NOTE, "md"), file(MAP, "smap"), file("a.png", "png"), file("b.md", "md")].map(linkable(["b.md"])), [true, true, false, false]);
	const opened: string[] = [];
	const app = {
		vault: { getAbstractFileByPath: (p: string) => (p === NOTE ? file(p, "md") : null) },
		workspace: { openLinkText: (l: string) => void opened.push(l), handleLinkContextMenu: (m: Menu, l: string) => void m.addItem((i) => i.setTitle(`menu ${l}`)), trigger: () => {}, getMostRecentLeaf: () => null },
	};
	const root = dom.window.document.body.appendChild(dom.window.document.createElement("div"));
	renderEncounterLinks(app as never, root, [NOTE, MAP], { wrap: () => root.appendChild(dom.window.document.createElement("span")), menu: (m) => void m.addItem((i) => i.setTitle("Quitar")) });
	const links = Array.from(root.querySelectorAll<HTMLElement>("a.internal-link"));
	t("El nombre, y roto si ya no está", links.map((a) => [a.textContent, a.classList.contains("is-unresolved")]), [["Cripta", false], ["Cripta", true]]);
	clearNotices();
	for (const a of links) a.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
	t("Un clic abre la nota; un mapa que ya no está, un aviso (no se crea)", [opened, notices().length], [["Lugares/Cripta"], 1]);
	links[0].dispatchEvent(new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
	t("Clic derecho: el menú del enlace y «Quitar»", (Menu as unknown as { last: { items: { title: string }[] } }).last?.items.map((i) => i.title), ["menu Lugares/Cripta", "Quitar"]);
}
