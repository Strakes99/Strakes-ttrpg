import { Component, MarkdownRenderChild } from "obsidian";
import { keepScroll } from "../ui/keepScroll";

/**
 * Lo común de los bloques dibujados en una nota (el del statblock y el del conjuro): no redibujar si lo que sale es igual
 * y redibujar sin que la nota se mueva (1.10, paso 11c.3a, V1).
 */
export abstract class BlockRender extends MarkdownRenderChild {
	/** Para no redibujar si lo que sale es igual (el evento de las condiciones salta con cada cambio del combate). */
	protected lastKey: string | null = null;
	/** Dueño de lo que crea cada dibujo (enlaces, incrustados): se descarga al redibujar. */
	private content: Component | null = null;
	/** El último dibujo pedido: si llega otro mientras se hace uno aparte, el viejo se descarta. */
	private turn = 0;

	/**
	 * Dibuja el bloque. La primera vez, en su sitio. Las siguientes, aparte, y se cambia de una vez por lo que había: antes
	 * se vaciaba y, hasta que el texto estaba listo, el bloque no tenía altura y la nota volvía arriba.
	 */
	protected async redraw(draw: (host: HTMLElement, component: Component) => Promise<void> | void): Promise<void> {
		const turn = ++this.turn;
		const content = this.addChild(new Component());
		if (!this.containerEl.hasChildNodes()) {
			this.content = content;
			await draw(this.containerEl, content);
			return;
		}
		const host = createDiv();
		try {
			await draw(host, content);
		} catch (e) {
			this.removeChild(content);
			throw e;
		}
		if (turn !== this.turn) {
			this.removeChild(content);
			return;
		}
		const restore = keepScroll(this.containerEl);
		this.containerEl.replaceChildren(...Array.from(host.childNodes));
		restore();
		if (this.content) this.removeChild(this.content);
		this.content = content;
	}
}
