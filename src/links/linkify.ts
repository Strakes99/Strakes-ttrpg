import { Keymap, TFile } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { closePopoverOf, showLinkPopover, showOptionCard } from "./linkPopover";
import { optionCardOf } from "../statblock/render";
import { findCondition } from "./linkResolve";
import { findArmor, findRule, findWeapon, weaponLinkName } from "../statblock/equipment";
import { hasLinkTag, linkLabel, LinkTag, splitLinkTags } from "./linkTags";
import { readableTones } from "./conditionColors";
import { CREATE_LABELS, createLinked } from "./createLinked";
import { fileMenu, inPlayerScreen, onAnyClick, openWhere } from "./noteLinks";

/**
 * Enlaces en lo ya dibujado (1.4, paso 6): convierte las marcas `{@condition …}`, `{@creature …}` y
 * `{@spell …}` de un elemento en enlaces. Lo usan el posprocesador de Markdown (modo lectura, notas
 * incrustadas, vistas previas, y todo lo que dibuja `MarkdownRenderer`), el statblock dibujado, las fichas
 * de condición y Live Preview (con `createLinkEl`).
 *  - Con Ctrl/Cmd y el ratón encima, su ficha flotante (`linkPopover.ts`).
 *  - Clic, como un `[[enlace]]` de Obsidian (1.11): un conjuro o una criatura abre su nota (Ctrl/Cmd+clic o el botón central,
 *    en otra pestaña; clic derecho, su menú). Lo que no tiene nota (condición, arma, armadura, y maestría y propiedad, solo
 *    desde la ficha de un arma), su ficha ya fijada.
 *  - Se alcanza con Tab, e Intro hace lo mismo que el clic (1.12, 4.8).
 *  - Si no se encuentra, se ve atenuado y el clic lo crea (`createLinked.ts`).
 *  - En la pantalla de jugadores no hacen nada.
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

/** Los enlaces rotos dibujados, para arreglarlos al aparecer su nota. También los que Obsidian quita de la vista. */
const brokenLinks = new Set<{ el: WeakRef<HTMLElement>; tag: LinkTag }>();
let pruneAt = 500;

/** Pone al día los enlaces rotos ya dibujados que ahora llevan a algo (1.11, punto 5.8). */
export function refreshBrokenLinks(plugin: StrakesTTRPG): void {
	for (const b of brokenLinks) {
		const el = b.el.deref();
		if (!el || dressLink(plugin, el, b.tag)) brokenLinks.delete(b);
	}
}

function rememberBroken(el: HTMLElement, tag: LinkTag): void {
	if (brokenLinks.size >= pruneAt) {
		for (const b of brokenLinks) if (!b.el.deref()) brokenLinks.delete(b);
		pruneAt = Math.max(500, brokenLinks.size * 2);
	}
	brokenLinks.add({ el: new WeakRef(el), tag });
}

/** El texto y el aspecto de un enlace, según se encuentre o no lo que nombra (lo devuelve). */
function dressLink(plugin: StrakesTTRPG, el: HTMLElement, tag: LinkTag): boolean {
	const { found, name, color } = resolveLink(plugin, tag);
	el.setText(linkLabel(tag, name, plugin.settings.translateContent !== false));
	if (!found) {
		el.addClass("is-unresolved");
		el.setAttr("aria-label", T("links.notFound", { name: tag.name }));
		return false;
	}
	el.classList.remove("is-unresolved", "is-creatable");
	el.removeAttribute("aria-label");
	// El color de la condición, en sus dos tonos para leerse (1.10, paso 10b): se ve según el ajuste (una clase del `body`).
	if (color) {
		const tones = readableTones(color);
		el.addClass("has-cond-color");
		el.setCssProps({ "--strakes-cond-light": tones.light, "--strakes-cond-dark": tones.dark });
	}
	return true;
}

/** La nota de un conjuro o una criatura; los demás no tienen. */
function noteOf(plugin: StrakesTTRPG, tag: LinkTag): TFile | null {
	return tag.kind === "spell" ? plugin.spells.find(tag.name, tag.source) : tag.kind === "creature" ? plugin.creatures.find(tag.name, tag.source) : null;
}

/** Elemento de un enlace. */
export function createLinkEl(plugin: StrakesTTRPG, tag: LinkTag, doc: Document = activeDocument): HTMLElement {
	const el = helpers(doc).createSpan({ cls: ["strakes-link", `is-${tag.kind}`] });
	if (!dressLink(plugin, el, tag)) rememberBroken(el, tag);
	const broken = () => el.classList.contains("is-unresolved");
	/** Donde no hace nada: en la pantalla de jugadores y, roto, en el editor de plantillas (el clic va a su bloque). */
	const inert = () => inPlayerScreen(el) || (broken() && el.closest(".strakes-tpl-preview") !== null);
	// Lo que hará el clic: al crearlo aún no se sabe dónde va a estar. En `pointerover`, que llega antes que el `mouseover` con el
	// que Obsidian lee y enseña el aviso.
	const say = () => {
		if (!broken()) return;
		const off = inert();
		el.classList.toggle("is-creatable", !off);
		el.setAttr("aria-label", T(off ? "links.notFound" : CREATE_LABELS[tag.kind], { name: tag.name }));
	};
	el.addEventListener("pointerover", say);
	el.addEventListener("focus", say);
	// Ctrl/Cmd con el ratón encima (o al pulsarlo con el ratón ya encima): la ficha flotante.
	const card = () => {
		if (!broken() && !inert()) showLinkPopover(plugin, el, tag, false);
	};
	let over = false;
	const onKey = (e: KeyboardEvent) => {
		// Quitado con el ratón encima (su ficha flotante se cerró): no llega `mouseleave`, así que se deja de escuchar aquí
		// (revisión de la 1.7: si no, cada Ctrl abría una ficha sin sitio). Con Ctrl mantenido, una sola vez.
		if (!el.isConnected) {
			over = false;
			el.doc.removeEventListener("keydown", onKey);
			return;
		}
		if (over && !e.repeat && (e.key === "Control" || e.key === "Meta")) card();
	};
	el.addEventListener("mouseenter", (e) => {
		over = true;
		el.doc.addEventListener("keydown", onKey);
		if (Keymap.isModifier(e, "Mod")) card();
	});
	el.addEventListener("mouseleave", () => {
		over = false;
		el.doc.removeEventListener("keydown", onKey);
	});
	// En Live Preview y en un bloque de código dibujado, un clic entraría a editar: se para.
	el.addEventListener("mousedown", (e) => {
		if (!inert()) e.stopPropagation();
	});
	// Como un `[[enlace]]` (1.11): abre su nota o, roto, crea lo que falta. Lo que no tiene nota, su ficha ya fijada.
	const follow = (e: MouseEvent | KeyboardEvent) => {
		if (inert()) return;
		e.preventDefault();
		e.stopPropagation();
		const where = openWhere(plugin.app, el, e);
		// Su nota se borró con el enlace ya dibujado (revisión de la 1.11, R5).
		if (!broken() && !dressLink(plugin, el, tag)) {
			rememberBroken(el, tag);
			if (inert()) return;
		}
		if (broken()) {
			// Puede existir ya, con el enlace sin poner al día: entonces, como cualquier otro.
			if (resolveLink(plugin, tag).found) refreshBrokenLinks(plugin);
			else {
				createLinked(plugin, tag, where).catch((err) => console.error("Strakes TTRPG: could not create what a link names", err));
				return;
			}
		}
		const file = noteOf(plugin, tag);
		if (!file) return showLinkPopover(plugin, el, tag, true);
		closePopoverOf(el);
		void plugin.app.workspace.getLeaf(where).openFile(file);
	};
	onAnyClick(el, follow);
	// Con el teclado (1.12, 4.8): en la pantalla de jugadores no se alcanza (la vista le quita el `tabindex`).
	el.setAttr("tabindex", "0");
	el.setAttr("role", "link");
	el.addEventListener("keydown", (e) => {
		if (e.key === "Enter" && !e.repeat) follow(e);
	});
	el.addEventListener("contextmenu", (e) => {
		const file = broken() || inert() ? null : noteOf(plugin, tag);
		if (file) fileMenu(plugin.app, el, e, file);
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
	if (!card || withCard.has(el) || inPlayerScreen(el)) return;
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
	onAnyClick(el, (e) => {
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
