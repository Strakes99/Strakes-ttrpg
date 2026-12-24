import { Keymap } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { showLinkPopover, showOptionCard } from "./linkPopover";
import { optionCardOf } from "../statblock/render";
import { findCondition } from "./linkResolve";
import { findArmor, findRule, findWeapon, weaponLinkName } from "../statblock/equipment";
import { hasLinkTag, linkLabel, LinkTag, splitLinkTags } from "./linkTags";
import { readableTones } from "./conditionColors";

/**
 * Enlaces en lo ya dibujado (1.4, paso 6): convierte las marcas `{@condition …}`, `{@creature …}` y
 * `{@spell …}` de un elemento en enlaces. Lo usan el posprocesador de Markdown (modo lectura, notas
 * incrustadas, vistas previas, y todo lo que dibuja `MarkdownRenderer`), el statblock dibujado, las fichas
 * de condición y Live Preview (con `createLinkEl`).
 *  - Condición, criatura, arma y armadura (las dos, desde la 1.7), y maestría y propiedad (solo desde la ficha de un
 *    arma): con Ctrl/Cmd y el ratón encima, su ficha flotante (`linkPopover.ts`). Clic: la ficha (fijada) o, en una
 *    criatura, su nota (Ctrl/Cmd+clic, en otra pestaña, como en Obsidian).
 *  - Si no se encuentra, se ve atenuada y no hace nada.
 *  - Conjuro (1.8, paso 6): como una condición, con la ficha del conjuro (su nota, `plugin.spells`), en cursiva.
 */

/**
 * ¿Se encuentra lo que nombra el enlace? Y, en las condiciones, armas y armaduras, su nombre (el texto del enlace con
 * «Traducir el contenido», `linkLabel`); en las condiciones, su color (1.10, paso 10b).
 */
function resolveLink(plugin: StrakesTTRPG, tag: LinkTag): { found: boolean; name?: string; color?: string } {
	const s = plugin.settings;
	switch (tag.kind) {
		case "condition": {
			const c = findCondition(tag.name, s);
			return { found: !!c, name: c?.name, color: c?.color };
		}
		case "weapon": {
			const w = findWeapon(tag.name, s);
			return { found: !!w, name: w ? weaponLinkName(w, s) : undefined };
		}
		case "armor": {
			const a = findArmor(tag.name, s);
			return { found: !!a, name: a?.name };
		}
		case "mastery":
		case "property":
			return { found: !!findRule(tag.kind, tag.name, s) };
		case "spell":
			return { found: !!plugin.spells.find(tag.name, tag.source) };
		default:
			return { found: !!plugin.creatures.find(tag.name, tag.source) };
	}
}

/**
 * Los ayudantes de Obsidian (`createEl`, `createSpan`, `createFragment`) de la ventana del documento: cada
 * ventana emergente tiene los suyos, y así el elemento nace en su documento. La revisión de la tienda pide
 * estos ayudantes en lugar de `document.createElement` (aviso `prefer-create-el`, 1.4.0 a 1.4.2). El tipo
 * se escribe con `typeof window`: la revisión de la 1.4.3 avisaba del objeto global que usaba antes.
 */
function helpers(doc: Document): typeof window {
	const win = doc.defaultView;
	return win && typeof win.createEl === "function" ? win : window;
}

/** Elemento de un enlace. */
export function createLinkEl(plugin: StrakesTTRPG, tag: LinkTag, doc: Document = activeDocument): HTMLElement {
	const { found, name, color } = resolveLink(plugin, tag);
	const text = linkLabel(tag, name, plugin.settings.translateContent !== false);
	const el = helpers(doc).createSpan({ cls: ["strakes-link", `is-${tag.kind}`], text });
	if (!found) {
		el.addClass("is-unresolved");
		el.setAttr("aria-label", T("links.notFound", { name: tag.name }));
		return el;
	}
	// El color de la condición, en sus dos tonos para leerse (1.10, paso 10b): se ve según el ajuste (una clase del `body`).
	if (color) {
		const tones = readableTones(color);
		el.addClass("has-cond-color");
		el.setCssProps({ "--strakes-cond-light": tones.light, "--strakes-cond-dark": tones.dark });
	}
	// Ctrl/Cmd con el ratón encima (o al pulsarlo con el ratón ya encima): la ficha flotante.
	let over = false;
	const onKey = (e: KeyboardEvent) => {
		// Quitado con el ratón encima (su ficha flotante se cerró): no llega `mouseleave`, así que se deja de escuchar aquí
		// (revisión de la 1.7: si no, cada Ctrl abría una ficha sin sitio). Con Ctrl mantenido, una sola vez.
		if (!el.isConnected) {
			over = false;
			el.doc.removeEventListener("keydown", onKey);
			return;
		}
		if (over && !e.repeat && (e.key === "Control" || e.key === "Meta")) showLinkPopover(plugin, el, tag, false);
	};
	el.addEventListener("mouseenter", (e) => {
		over = true;
		el.doc.addEventListener("keydown", onKey);
		if (Keymap.isModifier(e, "Mod")) showLinkPopover(plugin, el, tag, false);
	});
	el.addEventListener("mouseleave", () => {
		over = false;
		el.doc.removeEventListener("keydown", onKey);
	});
	// En Live Preview y en un bloque de código dibujado, un clic entraría a editar: se para.
	el.addEventListener("mousedown", (e) => e.stopPropagation());
	el.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		if (tag.kind !== "creature") showLinkPopover(plugin, el, tag, true);
		else {
			const file = plugin.creatures.find(tag.name, tag.source);
			if (file) void plugin.app.workspace.getLeaf(Keymap.isModEvent(e) || false).openFile(file);
		}
	});
	return el;
}

/** Los nombres de opción ya conectados a su ficha (se puede pasar dos veces por el mismo elemento). */
const withCard = new WeakSet<HTMLElement>();

/**
 * El nombre de una opción que se ve solo con su nombre (maqueta de las opciones en la hoja, versión 3): abre su ficha como un
 * enlace (`createLinkEl`): con Ctrl o Cmd y el ratón encima (o al pulsarlo con el ratón ya encima) o, fijada, con un clic o
 * Intro.
 */
function connectOptionCard(plugin: StrakesTTRPG, el: HTMLElement): void {
	const card = optionCardOf(el);
	if (!card || withCard.has(el)) return;
	withCard.add(el);
	// En una vista previa, solo Ctrl con el ratón encima: el clic lleva a su campo o a su estilo, como lo demás (A3 de la
	// revisión final del 11c; S19).
	const preview = el.closest("[data-sb-preview]") !== null;
	if (!preview) {
		el.setAttr("tabindex", "0");
		el.setAttr("role", "button");
	}
	let over = false;
	const onKey = (e: KeyboardEvent) => {
		if (!el.isConnected) {
			over = false;
			el.doc.removeEventListener("keydown", onKey);
			return;
		}
		if (over && !e.repeat && (e.key === "Control" || e.key === "Meta")) showOptionCard(plugin, el, card, false);
	};
	el.addEventListener("mouseenter", (e) => {
		over = true;
		el.doc.addEventListener("keydown", onKey);
		if (Keymap.isModifier(e, "Mod")) showOptionCard(plugin, el, card, false);
	});
	el.addEventListener("mouseleave", () => {
		over = false;
		el.doc.removeEventListener("keydown", onKey);
	});
	if (preview) return;
	// En Live Preview y en un bloque de código dibujado, un clic o una tecla entrarían a editar: se paran.
	el.addEventListener("mousedown", (e) => e.stopPropagation());
	el.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		showOptionCard(plugin, el, card, true);
	});
	el.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault();
		e.stopPropagation();
		showOptionCard(plugin, el, card, true);
	});
}

/** Elementos donde no se buscan marcas (código, campos, enlaces ya hechos). */
const SKIP = "code, pre, a, input, textarea, .strakes-link, .strakes-link-spell, .cm-editor";

/** Convierte las marcas de enlace de los textos de un elemento. */
export function linkifyElement(plugin: StrakesTTRPG, root: HTMLElement): void {
	const doc = root.doc;
	const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const nodes: Text[] = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const text = n as Text;
		if (!hasLinkTag(text.data)) continue;
		if (text.parentElement?.closest(SKIP)) continue;
		nodes.push(text);
	}
	for (const text of nodes) {
		const frag = helpers(doc).createFragment();
		for (const part of splitLinkTags(text.data)) {
			if (typeof part === "string") frag.appendText(part);
			else frag.appendChild(createLinkEl(plugin, part, doc));
		}
		text.replaceWith(frag);
	}
	for (const el of Array.from(root.querySelectorAll<HTMLElement>(".strakes-stat-option-card"))) connectOptionCard(plugin, el);
}
