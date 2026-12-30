// 1.12, paso 3d: guardar un diálogo en el mapa de ahora, colores de los marcadores nuevos, portales con un clic, decimales y
// los textos cortos de los diálogos.
import { dom } from "./jsdom-dom";
import { Modal } from "obsidian";
import es from "../src/i18n/locales/es.json";
import { T } from "../src/i18n";
import { applyEdits, applyRouteEdits } from "../src/map/dialogEdits";
import { emptyMap, formatDistance, MapData, MapPin, MapRoute } from "../src/map/mapData";
import { clearNotices, notices, setLocale, t } from "./helpers";

setLocale("es");
(dom.window.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
// require (no import): Leaflet lee el DOM al cargarse.
const { MapView } = require("../src/map/MapView") as typeof import("../src/map/MapView");

const pin = (id: string, more: Partial<MapPin> = {}): MapPin => ({ id, name: id, x: 1, y: 1, layerId: null, portal: false, color: "#112233", icon: "", iconColor: "#445566", ...more });
const route = (): MapRoute => ({ id: "r", name: "Camino", layerId: null, color: "#ff0000", nodeIds: ["a", "b", "c"], segments: [null, null] });

// ---------- Lo cambiado, sobre lo de ahora ----------
{
	const before = pin("p");
	const now = { ...pin("p"), x: 50, name: "p" };
	applyEdits(now, before, { ...before, name: "Torre", link: "[[Torre]]", iconColor: undefined });
	t("Se guarda lo escrito y se conserva lo cambiado desde fuera", [now.name, now.link, now.iconColor, now.x], ["Torre", "[[Torre]]", undefined, 50]);
	const same = route();
	applyRouteEdits(same, route(), { ...route(), segments: [5, null] });
	const other = { ...route(), nodeIds: ["a", "c"], segments: [null] };
	applyRouteEdits(other, route(), { ...route(), name: "Senda", segments: [5, null] });
	t("Las distancias de una ruta, solo si tiene los mismos nodos", [same.segments, other.segments, other.name], [[5, null], [null], "Senda"]);
}

// ---------- El editor ----------
type Opened = { onDone(...args: unknown[]): void; pin: MapPin; route: MapRoute };
function view(data: MapData, editing = true) {
	const opened: Opened[] = [];
	(Modal.prototype as unknown as { open: () => void }).open = function (this: unknown) {
		opened.push(this as Opened);
	};
	const did: string[] = [];
	const v = Object.assign(Object.create(MapView.prototype) as object, {
		app: {},
		mapData: data,
		lastSnapshot: JSON.stringify(data),
		brokenText: null,
		undoStack: [],
		redoStack: [],
		undoFloor: 0,
		redoFloor: 0,
		mode: "navigate",
		editing,
		draftZone: [],
		currentLayerId: null,
		selectedZoneId: null,
		plugin: { events: { trigger: () => {} } },
		requestSave: () => {},
		renderAll: () => {},
		goPortal: () => did.push("portal"),
		openPinLink: () => (did.push("nota"), Promise.resolve()),
	}) as unknown as Record<string, unknown> & { mapData: MapData | null };
	const call = (name: string, ...args: unknown[]) => (v[name] as (...a: unknown[]) => unknown).apply(v, args);
	return { v, call, opened, did };
}
const map = (...pins: MapPin[]): MapData => ({ ...emptyMap("a.png", 100, 100, "km"), pins });
{
	const { v, call, opened } = view(map(pin("p")));
	call("openPinModal", v.mapData!.pins[0], false);
	// El archivo cambia desde fuera: otro mapa, con el marcador movido.
	v.mapData = map(pin("p", { x: 70 }), pin("q"));
	const layer = { id: "n", name: "Nueva", visible: true };
	opened[0].onDone({ action: "save", pin: { ...opened[0].pin, name: "Torre", layerId: "n" }, newLayers: [layer] });
	const [p] = v.mapData.pins;
	t("Un marcador se guarda en el mapa de ahora", [p.name, p.x, p.layerId, v.mapData.layers.length, v.mapData.pins.length], ["Torre", 70, "n", 1, 2]);
	call("openPinModal", v.mapData.pins[0], false);
	clearNotices();
	v.mapData = null;
	opened[1].onDone({ action: "save", pin: opened[1].pin, newLayers: [] });
	t("Con el archivo dañado, avisa", [...notices()], [T("mapView.theMapFileIsntValid")]);
}
{
	const data = { ...map(), routes: [route()] };
	const { v, call, opened } = view(data);
	call("openRouteModal", data.routes[0]);
	v.mapData = { ...map(), routes: [route()] };
	opened[0].onDone({ ...opened[0].route, name: "Senda" }, []);
	const saved = v.mapData.routes[0].name;
	call("openRouteModal", v.mapData.routes[0]);
	v.mapData = map();
	clearNotices();
	opened[1].onDone({ ...opened[1].route, name: "Otra" }, []);
	t("Una ruta, igual; si ya no está, avisa y no la inventa", [saved, v.mapData.routes.length, [...notices()]], ["Senda", 0, [T("mapView.routeNoLongerThere")]]);
}
{
	const colors = (...pins: MapPin[]) => {
		const { call, opened } = view(map(...pins));
		call("createPin", { x: 1, y: 1 });
		return [opened[0].pin.color, opened[0].pin.iconColor];
	};
	t("Marcador nuevo: los colores del último creado", colors(pin("a", { color: "#000000" }), pin("b")), ["#112233", "#445566"]);
	t("El último, con el icono en sus colores", colors(pin("b", { iconColor: undefined })), ["#112233", undefined]);
	t("Sin marcadores, blanco con el icono negro", colors(), ["#ffffff", "#000000"]);
}
{
	const click = (editing: boolean, p: MapPin) => {
		const { call, did, opened } = view(map(p), editing);
		call("onPinClick", p, new dom.window.MouseEvent("click"));
		return [...did, ...opened.map(() => "diálogo")];
	};
	const portal = pin("p", { portal: true });
	t("Clic en un portal: lo usa; con nota, la nota; en Edición, su diálogo", [click(false, portal), click(false, { ...portal, link: "[[N]]" }), click(true, portal)], [["portal"], ["nota"], ["diálogo"]]);
}

// ---------- Textos y números ----------
t("Hasta 2 decimales, también desde 100", [formatDistance(10.25, "km"), formatDistance(125.5, "km"), formatDistance(11, "m"), formatDistance(127.4321, "km")], ["10,25 km", "125,5 km", "11 m", "127,43 km"]);
{
	const long = Object.entries(es as Record<string, string>).filter(([k, x]) => /^map(Modals|Embed)\./.test(k) && !/negativeDistance/.test(k) && x.length > 120);
	t("Diálogos y mapa en notas: ningún texto de más de 120 caracteres (P25)", long.map(([k]) => k), []);
	t("Nada menciona la edición bloqueada", Object.entries(es as Record<string, string>).filter(([k, x]) => /^map/.test(k) && /edición bloqueada/i.test(x)).map(([k]) => k), []);
}
