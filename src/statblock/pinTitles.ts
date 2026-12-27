// Los títulos que se quedan arriba mientras se recorre su lista (1.11, punto 5.6): «Sin preparar (22) · Conjuros 7/9».
// La posición la pone el CSS (`.strakes-stat-pin`); aquí se mide lo que el CSS no puede saber: el margen interior de lo que
// se desplaza (la nota, la ficha flotante, el panel del turno) y el color que hay detrás, con cualquier tema y marco.
import { App, Component } from "obsidian";
import { resizeObserverFor } from "../ui/dom";

/** ¿Se ve algo del color? Lo transparente no cuenta. */
const alpha = (color: string): number => {
	if (!color || color === "transparent") return 0;
	const m = /^rgba?\([^)]*?[,/]\s*([\d.]+%?)\s*\)$/.exec(color);
	// «rgb(1, 2, 3)» también casa: solo hay transparencia con cuatro valores o con «/».
	if (!m || (!color.includes("/") && color.split(",").length < 4)) return 1;
	return m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
};

/** El fondo que se ve detrás de `el`: los de sus contenedores, uno encima de otro, hasta el primero opaco. */
function backdrop(el: HTMLElement): string {
	const layers: string[] = [];
	for (let p = el.parentElement; p; p = p.parentElement) {
		const color = el.win.getComputedStyle(p).backgroundColor;
		const a = alpha(color);
		if (a > 0) layers.push(`linear-gradient(${color}, ${color})`);
		if (a >= 1) return layers.join(", ");
	}
	return [...layers, "linear-gradient(var(--background-primary), var(--background-primary))"].join(", ");
}

/** Lo que `el` tiene que subir para pegarse al borde: el margen interior de arriba de lo que se desplaza. */
function scrollPadding(el: HTMLElement): string {
	for (let p = el.parentElement; p; p = p.parentElement) {
		const s = el.win.getComputedStyle(p);
		if (s.overflowY === "auto" || s.overflowY === "scroll") return `-${parseFloat(s.paddingTop) || 0}px`;
	}
	return "0px";
}

/** Prepara los títulos fijos de una hoja ya dibujada: los mide al salir en la página, al cambiar su tamaño y con el tema. */
export function pinTitles(app: App, host: HTMLElement, component: Component): void {
	const titles = Array.from(host.querySelectorAll<HTMLElement>(".strakes-stat-pin"));
	if (!titles.length) return;
	const measure = (el: HTMLElement) => {
		if (!el.isConnected) return;
		// En Live Preview, Obsidian corta el bloque con el ratón encima y el título dejaba de ser fijo (ver el CSS).
		el.closest(".cm-embed-block")?.classList.add("strakes-pin-host");
		el.setCssProps({ "--strakes-pin-top": scrollPadding(el), "--strakes-pin-background": backdrop(el) });
	};
	// El de su ventana, y otro si la hoja pasa a otra (revisión de la 1.11, R6).
	let observer: ResizeObserver | undefined;
	const watch = () => {
		observer?.disconnect();
		observer = resizeObserverFor(titles[0], (list) => list.forEach((x) => measure(x.target as HTMLElement)));
		for (const el of titles) observer.observe(el);
	};
	watch();
	component.register(titles[0].onWindowMigrated(watch));
	component.register(() => observer?.disconnect());
	component.registerEvent(app.workspace.on("css-change", () => titles.forEach(measure)));
}
