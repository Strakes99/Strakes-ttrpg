import * as L from "leaflet";
import { setIcon, setTooltip } from "obsidian";
import { T } from "../i18n";
import { setIconDisabled } from "../ui/controls";

/**
 * Los botones + y −, arriba a la izquierda, con el aspecto de la barra de los mapas incrustados (1.12, 3d) en lugar de los de
 * Leaflet. `lockedTip`: con el mapa bloqueado, el texto que dice por qué no hacen nada. Devuelve cómo ponerlos al día.
 */
export function addZoomButtons(map: L.Map, lockedTip: () => string | null = () => null): (shown?: boolean) => void {
	const box = map.getContainer().createDiv("strakes-map-zoom");
	const buttons = ([1, -1] as const).map((dir) => {
		const el = box.createEl("button", { cls: "clickable-icon" });
		setIcon(el, dir > 0 ? "plus" : "minus");
		const atLimit = () => (dir > 0 ? map.getZoom() >= map.getMaxZoom() : map.getZoom() <= map.getMinZoom());
		el.addEventListener("click", (evt) => {
			if (lockedTip() || atLimit()) return;
			// Con Mayús, el triple, como los de Leaflet.
			const step = (map.options.zoomDelta ?? 1) * (evt.shiftKey ? 3 : 1);
			map.setZoom(map.getZoom() + dir * step);
			// Con el ratón, el foco vuelve al mapa, para seguir con sus teclas.
			if (evt.detail > 0) map.getContainer().focus({ preventScroll: true });
		});
		return { el, dir, atLimit };
	});
	L.DomEvent.disableClickPropagation(box);
	const refresh = (shown = true) => {
		box.toggleClass("is-hidden", !shown);
		const locked = lockedTip();
		for (const { el, dir, atLimit } of buttons) {
			// Sin vista todavía, Leaflet no sabe el zoom, pero no falla: se pone al día con el primer `zoomend`.
			setIconDisabled(el, locked !== null || atLimit());
			setTooltip(el, locked ?? T(dir > 0 ? "mapView.zoomIn" : "mapView.zoomOut"));
		}
	};
	const control = new L.Control({ position: "topleft" });
	control.onAdd = () => box;
	control.addTo(map);
	let shown = true;
	const update = (show = shown) => refresh((shown = show));
	map.on("zoomend zoomlevelschange", () => update());
	update();
	return update;
}
