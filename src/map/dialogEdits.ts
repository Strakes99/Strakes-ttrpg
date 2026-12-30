import type { MapData, MapRoute } from "./mapData";

/**
 * Lo que se cambió en un diálogo (de `before` a `after`), puesto en el elemento de ahora (`current`). Con el diálogo abierto, el
 * archivo pudo cambiar desde fuera (1.12, 3.8): así no se pierde lo escrito ni se deshace lo de fuera.
 */
export function applyEdits<X extends object>(current: X, before: X, after: X): void {
	const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof X>;
	for (const k of keys) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) current[k] = after[k];
}

/** Lo mismo, en una ruta: las distancias y los tiempos van por tramos, y solo valen si sus nodos siguen siendo los mismos. */
export function applyRouteEdits(current: MapRoute, before: MapRoute, after: MapRoute): void {
	const same = JSON.stringify(current.nodeIds) === JSON.stringify(before.nodeIds);
	applyEdits(current, before, same ? after : { ...after, segments: before.segments, times: before.times });
}

/** Una capa que ya no está en el mapa: sin capa. */
export function checkLayer(data: MapData, item: { layerId: string | null }): void {
	if (!data.layers.some((l) => l.id === item.layerId)) item.layerId = null;
}
