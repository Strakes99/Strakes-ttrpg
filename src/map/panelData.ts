/**
 * Lo que necesita el panel del mapa (1.12, paso 3c), sin interfaz: por qué no se ve un elemento, mostrarlo con todo lo que lo
 * oculta, y las capas con sus elementos.
 */
import type { ItemType, MapData, MapLayer, MapPin, MapRoute, MapZone } from "./mapData";
import { isPlayerVisible } from "./mapData";

export type MapItem = MapPin | MapRoute | MapZone;
/** De quién es la vista: la tuya (ojo) o la de los jugadores (pantalla). */
export type Who = "dm" | "players";

const SHOWN = { pins: "showPins", routes: "showRoutes", zones: "showZones" } as const;
const FOR_PLAYERS = { pins: "playerPins", routes: "playerRoutes", zones: "playerZones" } as const;
const typeKey = (type: ItemType, who: Who) => (who === "dm" ? SHOWN[type] : FOR_PLAYERS[type]);

const layerOn = (layer: MapLayer, who: Who): boolean => (who === "dm" ? layer.visible : layer.players === true);

/** Lo que oculta un elemento además de él mismo: su capa, su tipo o los dos. */
export interface Container {
	layer: MapLayer | null;
	type: boolean;
}

function closedAround(data: MapData, type: ItemType, layerId: string | null, who: Who): Container {
	const layer = data.layers.find((l) => l.id === layerId);
	return { layer: layer && !layerOn(layer, who) ? layer : null, type: !data[typeKey(type, who)] };
}

/** Por qué no se ve un elemento: él mismo (`own`), su capa o su tipo; null si se ve. */
export function hiddenBy(data: MapData, type: ItemType, item: MapItem, who: Who): (Container & { own: boolean }) | null {
	const own = who === "dm" ? item.hidden === true : item.players !== true;
	const around = closedAround(data, type, item.layerId, who);
	return own || around.layer || around.type ? { own, ...around } : null;
}

/** Enciende una capa y un tipo para que se vea lo que hay en ellos; devuelve lo que estaba apagado. */
export function showAround(data: MapData, type: ItemType, layerId: string | null, who: Who): Container {
	const closed = closedAround(data, type, layerId, who);
	if (closed.layer) {
		if (who === "dm") closed.layer.visible = true;
		else closed.layer.players = true;
	}
	if (closed.type) data[typeKey(type, who)] = true;
	return closed;
}

export function setItemShown(item: MapItem, who: Who, on: boolean): void {
	if (who === "dm") item.hidden = on ? undefined : true;
	else item.players = on || undefined;
}

const items = (data: MapData): [ItemType, MapItem][] => [
	...data.pins.map((x): [ItemType, MapItem] => ["pins", x]),
	...data.routes.map((x): [ItemType, MapItem] => ["routes", x]),
	...data.zones.map((x): [ItemType, MapItem] => ["zones", x]),
];

/** Los elementos que además verían los jugadores al mostrarles este, por encender su capa o su tipo. */
export function alsoRevealed(data: MapData, type: ItemType, item: MapItem): [ItemType, MapItem][] {
	const after: MapData = { ...data, layers: data.layers.map((l) => ({ ...l })) };
	showAround(after, type, item.layerId, "players");
	return items(data).filter(([t, x]) => x.id !== item.id && !isPlayerVisible(data, t, x) && isPlayerVisible(after, t, x));
}

/** Los elementos que verían los jugadores, y ahora no ven, con el cambio `change` (1.12, M2). */
export function revealedBy(data: MapData, change: (data: MapData) => void): [ItemType, MapItem][] {
	const after = structuredClone(data);
	change(after);
	const seen = new Set(items(after).filter(([t, x]) => isPlayerVisible(after, t, x)).map(([, x]) => x.id));
	return items(data).filter(([t, x]) => seen.has(x.id) && !isPlayerVisible(data, t, x));
}

const byName = (a: MapItem, b: MapItem) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Los elementos de un tipo, por nombre. */
export function sortedItems(data: MapData, type: ItemType): MapItem[] {
	return [...data[type]].sort(byName);
}

/** Pone una capa delante o detrás de otra en la lista. Devuelve si ha cambiado algo. */
export function moveLayer(data: MapData, id: string, targetId: string, after: boolean): boolean {
	const layer = data.layers.find((l) => l.id === id);
	if (!layer || id === targetId) return false;
	const rest = data.layers.filter((l) => l !== layer);
	const i = rest.findIndex((l) => l.id === targetId);
	if (i < 0) return false;
	rest.splice(after ? i + 1 : i, 0, layer);
	if (rest.every((l, n) => l === data.layers[n])) return false;
	data.layers = rest;
	return true;
}
