// 1.12, paso 3d, al probarlo: los menús se cierran con su propio botón y con un clic en un mapa incrustado; los botones + y −
// propios; y con el candado cerrado, la vista no se mueve de ninguna forma.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { Menu } from "obsidian";
import { T } from "../src/i18n";
import { showGridMenu } from "../src/ui/gridMenu";
import { showMenu } from "../src/ui/menu";
import { clearNotices, notices, setLocale, t } from "./helpers";

setLocale("es");
const { document: doc, MouseEvent: ME, Event: Ev } = dom.window as unknown as typeof globalThis & { document: Document };
const P = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>;
P.toggleClass = function (this: HTMLElement, c: string, on: boolean) { this.classList.toggle(c, on); };
P.setCssStyles = function (this: HTMLElement, s: Record<string, string>) { Object.assign(this.style, s); };
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const L = require("leaflet") as typeof import("leaflet");
const { addZoomButtons } = require("../src/map/zoomButtons") as typeof import("../src/map/zoomButtons");
const { MapEmbed } = require("../src/map/MapEmbed") as typeof import("../src/map/MapEmbed");

const press = (el: Element) => el.dispatchEvent(new Ev("pointerdown", { bubbles: true }));
const click = (el: Element) => (press(el), el.dispatchEvent(new ME("click", { bubbles: true, detail: 1 })));

// ---------- Menús ----------
{
	// Como un mapa incrustado: no deja salir sus clics.
	const embed = doc.body.createDiv();
	for (const type of ["pointerdown", "mousedown", "click"]) embed.addEventListener(type, (e) => e.stopPropagation());
	const button = embed.createEl("button");
	const other = embed.createEl("button");
	button.addEventListener("click", (evt) => {
		const m = new Menu();
		m.addItem((i) => i.setTitle("Uno"));
		showMenu(m, evt);
	});
	let did = 0;
	other.addEventListener("click", () => did++);
	const open = () => (Menu as unknown as { last: Menu | null }).last !== null;
	const seen: boolean[] = [];
	for (let i = 0; i < 3; i++) {
		click(button);
		seen.push(open());
	}
	t("El botón de un menú lo abre, lo cierra y lo vuelve a abrir", seen, [true, false, true]);
	click(other);
	t("Otro botón lo cierra y hace lo suyo", [open(), did], [false, 1]);
	click(button);
	press(embed);
	t("Un clic en el mapa lo cierra", open(), false);
	click(button);
	press(button); // Se suelta fuera: no hay clic.
	click(button);
	t("Soltar fuera del botón no se come el clic siguiente", open(), true);
	(Menu as unknown as { last: Menu }).last.hide(); // Se elige una opción.
	click(button);
	t("Tras elegir una opción, el botón lo abre", open(), true);
	press(embed);

	const grid = doc.body.createEl("button");
	grid.addEventListener("click", (evt) => showGridMenu(evt, [{ title: "Cegado", onClick: () => {} }]));
	const shown: number[] = [];
	for (let i = 0; i < 3; i++) {
		click(grid);
		shown.push(doc.querySelectorAll(".strakes-grid-menu").length);
	}
	press(doc.querySelector(".strakes-grid-menu .menu-item")!);
	shown.push(doc.querySelectorAll(".strakes-grid-menu").length);
	press(doc.body);
	shown.push(doc.querySelectorAll(".strakes-grid-menu").length);
	t("El de las condiciones, igual; pulsar dentro no lo cierra", shown, [1, 0, 1, 1, 0]);
}

// ---------- Los botones + y − ----------
{
	const host = doc.body.createDiv();
	const map = L.map(host, { crs: L.CRS.Simple, minZoom: 0, maxZoom: 2, zoomDelta: 1, zoomControl: false, zoomAnimation: false, fadeAnimation: false }).setView([0, 0], 1);
	let locked = false;
	const update = addZoomButtons(map, () => (locked ? "Bloqueado" : null));
	const [plus, minus] = Array.from(host.querySelectorAll<HTMLElement>(".strakes-map-zoom button"));
	const off = () => [plus, minus].map((b) => b.getAttribute("aria-disabled") === "true");
	click(plus);
	t("+ acerca, y se atenúa al llegar al máximo", [map.getZoom(), off()], [2, [true, false]]);
	click(minus);
	click(minus);
	t("− aleja, y se atenúa al llegar al mínimo", [map.getZoom(), off()], [0, [false, true]]);
	locked = true;
	update();
	click(plus);
	t("Bloqueado: atenuados y sin efecto", [map.getZoom(), off()], [0, [true, true]]);
	update(false);
	map.fire("zoomend");
	t("Con todos bloqueados, no salen", host.querySelector(".strakes-map-zoom")!.classList.contains("is-hidden"), true);
	t("Sin los de Leaflet", host.querySelector(".leaflet-control-zoom"), null);
}

// ---------- El candado ----------
{
	const wrapper = doc.body.createDiv();
	let moved = 0;
	const settings = { lockAllEmbeds: false };
	const map = { flyTo: () => moved++, flyToBounds: () => moved++, once: () => {}, getZoom: () => 1 };
	const e = Object.assign(Object.create(MapEmbed.prototype) as object, {
		plugin: { settings },
		map,
		wrapper,
		labels: { pins: false, routes: false, zones: false },
		data: { width: 10, height: 10, pins: [], layers: [] },
		locked: true,
		toolbarEl: null,
	}) as unknown as { locked: boolean; buildToolbar(el: HTMLElement): void; goPortal(pin: object): void };
	const bar = () => {
		e.buildToolbar(wrapper);
		return Array.from(wrapper.querySelectorAll<HTMLElement>("button"));
	};
	clearNotices();
	const portal = { id: "p", portal: true, target: { x: 1, y: 1, zoom: 1 } };
	bar()[3].click();
	e.goPortal(portal);
	t("Bloqueado, ni encuadrar ni los portales mueven la vista", [moved, bar()[3].getAttribute("aria-disabled"), [...notices()]], [0, "true", [T("mapEmbed.lockedNoPortals")]]);
	const all = bar().length;
	settings.lockAllEmbeds = true;
	clearNotices();
	e.goPortal(portal);
	t("Con todos bloqueados: sin encuadrar ni candado, y el aviso remite a los ajustes", [all - bar().length, moved, [...notices()]], [2, 0, [T("mapEmbed.allLockedNoPortals")]]);
	settings.lockAllEmbeds = false;
	e.locked = false;
	bar()[3].click();
	t("Desbloqueado, encuadra", moved, 1);
}

// ---------- El pie de los diálogos ----------
{
	const css = readFileSync("src/styles.css", "utf8");
	const rule = (sel: string) => css.slice(css.indexOf(`\n${sel} {`)).split("}")[0];
	t("Aire encima y debajo de la línea del pie", [rule(".modal.strakes-has-footer > .modal-content").includes("padding-bottom: var(--size-4-4)"), rule(".strakes-modal-footer").includes("padding-top: var(--size-4-4)")], [true, true]);
}
