import { Component, MarkdownRenderChild } from "obsidian";
import { keepScroll } from "../ui/keepScroll";
import { holdButton } from "../ui/typing";

/**
 * Lo común de los bloques dibujados en una nota (el del statblock y el del conjuro) y, con `LiveBlock`, en una ficha flotante: no redibujar si lo que sale es igual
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
		// Con el teclado, se sigue en el mismo control (1.12, punto 45).
		const back = holdButton(this.containerEl);
		this.containerEl.replaceChildren(...Array.from(host.childNodes));
		back();
		restore();
		if (this.content) this.removeChild(this.content);
		this.content = content;
	}

	/** Quitado mientras se dibujaba: ese dibujo ya no sustituye a nada. */
	onunload(): void {
		this.turn++;
	}
}

/** Un statblock o un conjuro dentro de una ficha flotante (1.10, paso 11c.3b, V5): se redibuja si cambia `key`. */
export class LiveBlock extends BlockRender {
	async update(key: string, draw: (host: HTMLElement, component: Component) => Promise<void> | void): Promise<void> {
		if (key === this.lastKey) return;
		this.lastKey = key;
		await this.redraw(draw);
	}
}
