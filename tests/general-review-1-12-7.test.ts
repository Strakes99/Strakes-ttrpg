// 1.12, revisión general: lo que no se ve. El archivo de ajustes dañado, los renombrados seguidos, los globos de los mapas, la
// imagen de un mapa que cambia, la niebla y el lápiz sin redibujar de más, y buscar una armadura sin copiar el catálogo.
import { dom } from "./jsdom-dom";
import { TFile } from "obsidian";
import { RenameBatch } from "../src/links/renameBatch";
import { rewriteTagsInFiles } from "../src/links/tagRenameUpdate";
import { mapSettingsChanged } from "../src/map/mapSettings";
import { emptyMap, MapData } from "../src/map/mapData";
import { allArmors, EquipmentCatalog, findArmor } from "../src/statblock/equipment";
import { translationsOf } from "../src/i18n";
import { normalizeName } from "../src/links/linkTags";
import { DEFAULT_SETTINGS, StrakesSettings } from "../src/types";
import { clearNotices, notices, setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const L = require("leaflet") as typeof import("leaflet");
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");
const { PlayerMap } = require("../src/player/PlayerMap") as typeof import("../src/player/PlayerMap");
const { FogLayer } = require("../src/map/fogLayer") as typeof import("../src/map/fogLayer");
const { DrawingLayer } = require("../src/map/drawing") as typeof import("../src/map/drawing");
const { tooltipText } = require("../src/map/render") as typeof import("../src/map/render");
const Main = (require("../src/main") as { default: { prototype: object } }).default;

type Any = Record<string, unknown>;
const flat = () => new Promise((r) => setImmediate(r));
const error = console.error;

void (async () => {
	// ---------- Los ajustes ----------
	{
		const load = async (raw: unknown, copy: () => Promise<void> = () => Promise.resolve()) => {
			const copied: string[] = [];
			const p = Object.assign(Object.create(Main.prototype) as object, {
				app: { vault: { configDir: ".obsidian", adapter: { copy: (from: string, to: string) => (copied.push(from, to), copy()) } } },
				manifest: { id: "strakes-ttrpg", dir: "P" },
				loadData: () => Promise.resolve(raw),
			}) as unknown as { loadSettings(): Promise<void>; settings: StrakesSettings };
			await p.loadSettings();
			return { copied, s: p.settings };
		};
		clearNotices();
		const damaged = await load(undefined);
		t("Dañado: se guarda una copia con otro nombre y se avisa", [damaged.copied[0], /^P\/data-damaged-[\d-]+T[\d-]+\.json$/.test(damaged.copied[1]), notices().length, notices()[0]?.includes(damaged.copied[1].slice(2))], ["P/data.json", true, 1, true]);
		clearNotices();
		const missing = await load(null);
		t("Sin archivo (el plugin recién instalado), nada", [missing.copied, notices()], [[], []]);
		console.error = () => {};
		const failed = await load(undefined, () => Promise.reject(new Error("x")));
		console.error = error;
		t("Si no se puede copiar, el plugin arranca igual", failed.s.noticeDuration, DEFAULT_SETTINGS.noticeDuration);
		const old = await load({ statblockPresets: [1], labelsMenuOpen: true, displayUnit: "mi", combat: { combatants: [{ id: "a", ac: 17 }, { id: "b", ac: "x" }, { id: "c" }] } });
		t("Los ajustes que ya no existen se quitan", [Object.keys(old.s).filter((k) => !(k in DEFAULT_SETTINGS)), old.s.displayUnit], [[], "mi"]);
		t("La CA escrita en el tracker se conserva", old.s.combat.combatants.map((c) => ("ac" in c ? c.ac : "sin")), [17, "sin", "sin"]);
	}

	// ---------- Renombrados ----------
	{
		const done: string[] = [];
		let release = () => {};
		const batch = new RenameBatch<string>(async (items) => {
			done.push(`empieza ${items.join()}`);
			if (items[0] === "a") await new Promise<void>((r) => (release = r));
			if (items[0] === "mal") throw new Error("x");
			done.push(`acaba ${items.join()}`);
		});
		batch.push("a");
		batch.push("b");
		void batch.flush();
		batch.push("mal");
		const last = batch.flush();
		await flat();
		const mid = [...done];
		console.error = () => {};
		release();
		await last;
		console.error = error;
		batch.push("c");
		await batch.flush();
		t("Juntos, y una pasada detrás de otra", [mid, done], [["empieza a,b"], ["empieza a,b", "acaba a,b", "empieza mal", "empieza c", "acaba c"]]);
	}
	{
		const texts: Record<string, string | null> = { "1.md": "{@creature A}", "2.md": null, "3.md": "{@creature A}" };
		const app = {
			vault: {
				cachedRead: (f: { path: string }) => (texts[f.path] === null ? Promise.reject(new Error("borrada")) : Promise.resolve(texts[f.path])),
				process: (f: { path: string }, fn: (x: string) => string) => Promise.resolve((texts[f.path] = fn(texts[f.path]!))),
			},
			metadataCache: { getFileCache: () => null },
		};
		const r = await rewriteTagsInFiles(app as never, Object.keys(texts).map((path) => ({ path })) as never, (x) => ({ text: x.replaceAll("A", "B"), count: x.split("A").length - 1 }));
		t("Una nota borrada mientras tanto no corta la pasada", [r, texts["3.md"]], [{ links: 2, notes: 2 }, "{@creature B}"]);
	}

	// ---------- Mapas ----------
	{
		const el = tooltipText("<b>Torre</b> & foso");
		t("El texto de un globo no se lee como HTML", [el.textContent, el.children.length], ["<b>Torre</b> & foso", 0]);
		const s = { zoneFillTransparency: 50, laserColor: "#fff", fogShowUnder: false };
		const changed = mapSettingsChanged(() => s as unknown as StrakesSettings, ["zoneFillTransparency", "fogShowUnder"]);
		s.laserColor = "#000";
		const a = changed();
		s.fogShowUnder = true;
		t("La pantalla de jugadores solo mira sus ajustes", [a, changed()], [false, true]);
	}
	{
		// La imagen de un mapa cambia: su tamaño se sabe un momento después.
		const loading: { onload: () => void; onerror: () => void; naturalWidth: number; naturalHeight: number }[] = [];
		(globalThis as Any).Image = class {
			naturalWidth = 300;
			naturalHeight = 200;
			constructor() {
				loading.push(this as never);
			}
		};
		const map = (image: string): MapData => ({ ...emptyMap(), image, width: 0, height: 0 });
		const view = (data: MapData) => {
			const el = dom.window.document.createElement("div");
			const sent: MapData[] = [];
			return Object.assign(Object.create(MapView.prototype) as object, {
				app: { vault: { getAbstractFileByPath: () => new TFile(), getResourcePath: () => "x" } },
				file: { path: "M.smap" },
				mapData: data,
				loadedImage: "",
				imageOverlay: null,
				needsFit: false,
				plugin: { events: { trigger: (_: string, __: string, d: MapData) => sent.push(structuredClone(d)) } },
				requestSave: () => {},
				renderAll: () => {},
				ensureMap() {
					return ((this as Any).map ??= L.map(el, { crs: L.CRS.Simple, center: [0, 0], zoom: 0 }));
				},
				sent,
				el,
			}) as unknown as Any & { refresh(): Promise<void>; mapData: MapData; sent: MapData[]; el: HTMLElement };
		};
		const v = view(map("a.png"));
		const run = v.refresh();
		loading[0].onload();
		await run;
		t("Al saber el tamaño, los jugadores lo reciben al momento", v.sent.map((d) => [d.image, d.width, d.height]), [["a.png", 300, 200]]);

		const w = view(map("lenta.png"));
		const slow = w.refresh();
		w.mapData = { ...map("antes.png"), width: 50, height: 50 };
		await w.refresh();
		loading[1].onload();
		await slow;
		t("Si mientras tanto se deshizo, la imagen que llega tarde no se dibuja", [w.el.querySelectorAll("img").length, w.mapData.width, w.sent.length], [1, 50, 0]);

		const d = view(map("doble.png"));
		const both = [d.refresh(), d.refresh()];
		for (const x of loading.slice(2)) x.onload();
		await Promise.all(both);
		t("Dos refrescos a la vez, una sola imagen", d.el.querySelectorAll("img").length, 1);
	}
	{
		// La pantalla de jugadores: la imagen de antes hasta saber el tamaño de la nueva, y a encuadrar si cambia.
		const on: Record<string, (...a: unknown[]) => void> = {};
		const content: { kind: string; path: string; region: unknown } = { kind: "map", path: "M.smap", region: null };
		const first: MapData = { ...emptyMap(), image: "a.png", width: 100, height: 100 };
		const file = Object.assign(new TFile(), { path: "M.smap" });
		const plugin = {
			settings: { laserFadeSeconds: 1, drawWidth: 4, zoneFillTransparency: 50, fogShowUnder: false, laserColor: "#fff" },
			playerContent: content,
			penFor: () => [],
			laserFor: () => ({ pointer: null, color: "", strokes: [] }),
			playerLabels: () => ({ pins: false, routes: false, zones: false }),
			events: { on: (k: string, f: (...a: unknown[]) => void) => (on[k] = f) },
			app: { vault: { on: () => ({}), cachedRead: () => Promise.resolve(JSON.stringify(first)), getAbstractFileByPath: () => new TFile(), getResourcePath: (_: unknown) => "x" } },
		};
		const el = dom.window.document.createElement("div");
		for (const [k, n] of [["clientWidth", 400], ["clientHeight", 400]] as const) Object.defineProperty(el, k, { value: n });
		(dom.window as unknown as Any).ResizeObserver = class {
			observe(): void {}
			disconnect(): void {}
		};
		const pm = new PlayerMap(plugin as never, el, file);
		pm.onload();
		await flat();
		const inner = pm as unknown as { applyRegion(a: boolean): void; data: MapData; render(): void };
		let fits = 0;
		const fit = inner.applyRegion.bind(pm);
		inner.applyRegion = (a) => (fits++, fit(a));
		on["map-data"]("M.smap", { ...first, image: "b.png", width: 0, height: 0 });
		t("Sin el tamaño de la imagen nueva, se sigue viendo la de antes", [inner.data.image, el.querySelectorAll("img").length], ["a.png", 1]);
		on["map-data"]("M.smap", { ...first, image: "b.png" });
		const same = fits;
		on["map-data"]("M.smap", { ...first, image: "c.png", width: 300, height: 50 });
		const other = fits;
		content.region = { south: 0, west: 0, north: 10, east: 10 };
		on["map-data"]("M.smap", { ...first, image: "d.png", width: 30, height: 50 });
		t("Con otro tamaño se encuadra de nuevo; con una región enviada, no", [same, other, fits, inner.data.image], [0, 1, 1, "d.png"]);
		let renders = 0;
		const render = inner.render.bind(pm);
		inner.render = () => (renders++, render());
		on.settings();
		plugin.settings.fogShowUnder = true;
		on.settings();
		t("Un ajuste que no es suyo no redibuja el mapa de los jugadores", renders, 1);
	}
	{
		const box = () => L.map(dom.window.document.createElement("div"), { crs: L.CRS.Simple, center: [0, 0], zoom: 0 });
		const bounds = L.latLngBounds([0, 0], [100, 100]);
		const fog = { enabled: true, color: "#000000", strokes: [{ mode: "reveal" as const, width: 10, points: [{ x: 5, y: 5 }] }] };
		const map = box();
		const layer = new FogLayer(map, 1);
		const mask = () => map.getPane("strakes-fog")?.querySelector("mask");
		layer.set(fog, bounds);
		const one = mask();
		layer.set(structuredClone(fog), bounds, [{ points: [{ x: 1, y: 1 }] } as never]);
		const kept = mask() === one;
		layer.appendStroke({ mode: "reveal", width: 10, points: [{ x: 9, y: 9 }] });
		layer.set(fog, bounds);
		t("La misma niebla no se vuelve a dibujar; tras pintar y deshacer, sí", [!!one, kept, mask() === one, mask()?.querySelectorAll("path").length], [true, true, false, 2]);
		layer.set({ ...fog, enabled: false }, bounds);
		const off = !!mask();
		layer.set(fog, bounds);
		t("Apagada se quita, y al encenderla vuelve", [off, !!mask()], [false, true]);

		const pen = box();
		const drawing = new DrawingLayer(pen, () => 1000, () => 4);
		const stroke = (id: string) => ({ id, color: "#fff", width: 4, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] });
		const strokes = [stroke("1"), stroke("2")];
		const paths = () => Array.from(pen.getPane("strakes-drawing")!.querySelectorAll("path"));
		drawing.setPen(strokes);
		const before = paths();
		const points = () => (drawing as unknown as { penLines: Map<object, { line: L.Polyline }> }).penLines.get(strokes.at(-1)!)?.line.getLatLngs().length;
		const two = points();
		strokes[1].points.push({ x: 50, y: 0 });
		drawing.setPen(strokes);
		const grown = paths();
		const three = points();
		strokes.splice(0, 1);
		drawing.setPen(strokes);
		t("El lápiz solo cambia el trazo que crece", [before.length, grown[0] === before[0], grown[1] === before[1], two, three, paths().length, paths()[0] === before[1]], [2, true, true, 2, 3, 1, true]);
	}

	// ---------- Armaduras ----------
	{
		const catalog = (more: Partial<EquipmentCatalog> = {}): EquipmentCatalog => ({ weaponOverrides: {}, customWeapons: [], armorOverrides: {}, customArmors: [], masteryOverrides: {}, customMasteries: [], propertyOverrides: {}, customProperties: [], ...more });
		const own = (id: string, name: string) => ({ ...allArmors(catalog())[0], id, name, ac: 19 });
		const catalogs = [
			catalog(),
			catalog({ customArmors: [own("mia", "Coraza de Mitral"), own("mia2", "Escudo")] as never }),
			catalog({ armorOverrides: { shield: { hidden: true }, leather: { name: "Cuero viejo" }, plate: { name: "Coraza de Mitral", hidden: true } } as never, customArmors: [own("mia", "Coraza de Mitral"), own("mia2", "Escudo")] as never }),
		];
		// Como se buscaba antes, con el catálogo entero.
		const before = (name: string, c: EquipmentCatalog) => {
			const n = normalizeName(name);
			const all = allArmors(c, { includeHidden: true });
			return (
				all.find((x) => !x.hidden && normalizeName(x.name) === n) ??
				all.find((i) => [i.id, i.name, ...(i.custom ? [] : [...translationsOf(`statblock.armorName.${i.id}`), ...translationsOf(`statblock.armor.${i.id}`)])].some((x) => normalizeName(x) === n)) ??
				null
			);
		};
		const names = [...new Set(catalogs.flatMap((c) => allArmors(c, { includeHidden: true }).flatMap((a) => [a.id, a.name, ...translationsOf(`statblock.armorName.${a.id}`), ...translationsOf(`statblock.armor.${a.id}`)]))), "No existe", ""];
		const differ = catalogs.flatMap((c, i) => names.filter((n) => JSON.stringify(findArmor(n, c)) !== JSON.stringify(before(n, c))).map((n) => `${i}: ${n}`));
		t("Cada nombre encuentra la misma armadura que antes", [names.length > 20, differ], [true, []]);
	}
})();
