import type { StrakesSettings } from "../types";

/** Los ajustes que cambian algo de lo que dibujan los mapas (el editor y los incrustados). Uno nuevo se añade aquí. */
export const MAP_SETTINGS = [
	"altSpanish",
	"collapsedMapSections",
	"displayUnit",
	"drawWidth",
	"fogBrushMode",
	"fogBrushSize",
	"laserColor",
	"laserFadeSeconds",
	"lockAllEmbeds",
	"mapPanelOpen",
	"mapPanelView",
	"mapZoomStep",
	"notPlayerTransparency",
	"pinPreviewTitle",
	"showPlayerFrame",
	"travelPace",
	"zoneFillTransparency",
] as const satisfies readonly (keyof StrakesSettings)[];

/**
 * El aviso «settings» llega con cualquier ajuste, también con el ancho de una ficha flotante, y redibujar un mapa grande se nota
 * (1.12, 3e). Devuelve una función que dice si ha cambiado alguno de `keys` (los de los mapas) desde la última vez.
 */
export function mapSettingsChanged(settings: () => StrakesSettings, keys: readonly (keyof StrakesSettings)[] = MAP_SETTINGS): () => boolean {
	const now = () => JSON.stringify(keys.map((k) => settings()[k]));
	let last = now();
	return () => {
		const before = last;
		last = now();
		return last !== before;
	};
}
