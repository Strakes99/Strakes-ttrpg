// 1.12, paso 3e (velocidad): el panel solo se rehace si cambia lo que enseña, y los mapas no se redibujan con ajustes ajenos.
import { dom } from "./jsdom-dom";
import { readdirSync, readFileSync } from "node:fs";
import { emptyMap, MapData, MapPin } from "../src/map/mapData";
import { MAP_SETTINGS, mapSettingsChanged } from "../src/map/mapSettings";
import type { StrakesSettings } from "../src/types";
import { setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapPanel } = require("../src/map/MapPanel") as typeof import("../src/map/MapPanel");
type Host = ConstructorParameters<typeof MapPanel>[1];

const pin = (id: string, layerId: string | null): MapPin => ({ id, name: id, x: 1, y: 1, layerId, portal: false, color: "#ffffff", icon: "" });
function sample(): MapData {
	const d = emptyMap("a.png", 100, 100, "km");
	d.scale = 1;
	d.layers = [{ id: "a", name: "Piso", visible: true, players: true }, { id: "b", name: "Sótano", visible: false }];
	d.pins = [pin("p", "a"), pin("q", "b"), pin("s", null)];
	d.nodes = [{ id: "n1", x: 0, y: 0 }, { id: "n2", x: 10, y: 0 }];
	d.routes = [{ id: "r", name: "Camino", layerId: "a", color: "#ff0000", nodeIds: ["n1", "n2"], segments: [null] }];
	d.zones = [{ id: "z", name: "Capilla", points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }], layerId: "a", color: "#3f9a3f", borderColor: "#3f9a3f" }];
	return d;
}
function setup(view: "layers" | "types") {
	const s = { data: sample() as MapData | null, editing: true, current: null as string | null, selected: null as string | null, went: [] as unknown[], settings: { collapsedMapSections: [] as string[], mapPanelView: view } };
	const host = {
		data: () => s.data,
		isEditing: () => s.editing,
		currentLayer: () => s.current,
		setCurrentLayer: (id: string | null) => (s.current = id),
		isSelected: (_: string, item: { id: string }) => item.id === s.selected,
		goTo: (_: string, item: unknown) => s.went.push(item),
		settings: () => s.settings,
		saveSettings: () => {},
	} as unknown as Host;
	const make = () => {
		const el = dom.window.document.createElement("div");
		const panel = new MapPanel(el, host);
		panel.render();
		return { el, panel };
	};
	const { el, panel } = make();
	const row = () => el.querySelector(".strakes-panel-row");
	/** Tras un cambio: ¿se ha rehecho?, y ¿queda igual que un panel nuevo? */
	const after = (change: (d: MapData) => void) => {
		const before = row();
		change(s.data!);
		panel.render();
		return [row() !== before, el.innerHTML === make().el.innerHTML];
	};
	return { s, el, panel, row, after };
}

for (const view of ["layers", "types"] as const) {
	const { s, el, row, after } = setup(view);
	const kept = [false, true];
	const redone = [true, true];
	t(`${view}: mover un marcador, pintar niebla o elegir destino no lo rehace`, [
		after((d) => (d.pins[0].x = 40)),
		after((d) => (d.fog = { enabled: true, color: "#000000", strokes: [] })),
		after((d) => (d.pins[0].target = { x: 1, y: 2, zoom: 0 })),
	], [kept, kept, kept]);
	t(`${view}: seleccionar solo mueve la marca`, [after(() => (s.selected = "z")), el.querySelectorAll(".is-current").length, after(() => (s.selected = null)), el.querySelectorAll(".is-current").length], [kept, 1, kept, 0]);
	const changes: Record<string, (d: MapData) => void> = {
		nombre: (d) => (d.pins[0].name = "Torre"),
		color: (d) => (d.zones[0].color = "#000000"),
		icono: (d) => (d.pins[0].icon = "skull"),
		portal: (d) => (d.pins[0].portal = true),
		ojo: (d) => (d.pins[0].hidden = true),
		jugadores: (d) => (d.routes[0].players = true),
		tipo: (d) => (d.showZones = false),
		"capa oculta": (d) => (d.layers[1].visible = true),
		"nombre de la capa": (d) => (d.layers[0].name = "Primer piso"),
		"otra capa": (d) => (d.pins[2].layerId = "a"),
		borrar: (d) => d.pins.pop(),
		"orden de las capas": (d) => d.layers.reverse(),
		"capa activa": () => (s.current = "a"),
		visualización: () => (s.editing = false),
		plegar: () => s.settings.collapsedMapSections.push("layer:a", "pins"),
		"otro mapa": () => (s.data = sample()),
	};
	t(`${view}: lo que se ve en él, sí, y queda como uno nuevo`, Object.entries(changes).filter(([, f]) => after(f).join() !== redone.join()).map(([k]) => k), []);
	// Mapa igual, pero otro objeto (deshacer, un cambio desde fuera): los botones actúan sobre el de ahora.
	after(() => (s.data = structuredClone(s.data)));
	(row() as HTMLElement).click();
	const all = [...s.data!.pins, ...s.data!.routes, ...s.data!.zones] as unknown[];
	t(`${view}: con el mapa sustituido por otro igual, las filas son del nuevo`, all.includes(s.went.at(-1)), true);
}
{
	const { after } = setup("types");
	t("Por tipo: cambiar una longitud o un área lo rehace", [after((d) => (d.nodes[1].x = 90)), after((d) => (d.zones[0].points[2].y = 50))], [[true, true], [true, true]]);
	const other = setup("layers");
	const before = other.row();
	other.panel.invalidate();
	other.panel.render();
	t("Con otros iconos u otro idioma, se rehace", other.row() !== before, true);
}

// ---------- Ajustes ----------
{
	const s = { zoneFillTransparency: 50, turnStatblockFloat: false, collapsedMapSections: [] as string[] };
	const changed = mapSettingsChanged(() => s as unknown as StrakesSettings);
	const seen = [changed()];
	s.turnStatblockFloat = true;
	seen.push(changed());
	s.zoneFillTransparency = 20;
	seen.push(changed(), changed());
	t("Solo cuentan los ajustes de los mapas", seen, [false, false, true, false]);
	// Uno que se use en los mapas y falte en la lista no se vería hasta volver a abrirlos.
	const used = new Set<string>();
	for (const f of readdirSync("src/map")) for (const m of readFileSync(`src/map/${f}`, "utf8").matchAll(/(?:settings(?:\(\))?|\bs)\.([a-zA-Z]+)/g)) used.add(m[1]);
	const types = readFileSync("src/types.ts", "utf8");
	const known = types.slice(types.indexOf("export interface StrakesSettings"));
	const all = [...known.slice(0, known.indexOf("\n}")).matchAll(/^\t([a-zA-Z]+)\??:/gm)].map((m) => m[1]);
	t("La lista tiene todos los que usan los mapas", [all.length > 50, all.filter((k) => used.has(k) && !(MAP_SETTINGS as readonly string[]).includes(k))], [true, []]);
}
