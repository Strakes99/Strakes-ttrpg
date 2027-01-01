import { spellRowFor } from "../spells/layout";
import { debounce, FileView, Keymap, MarkdownPostProcessorContext, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { T } from "../i18n";
import type StrakesTTRPG from "../main";
import { copyStatblock } from "./actions";
import { BlockRender } from "./blockRender";
import { isStatblock, isUnique, nameFromNote, readStatblock, STATBLOCK_BLOCK } from "./data";
import { isSpell, SPELL_NOTES_MS } from "../spells/data";
import { derive } from "./compute";
import { hasBoxes, statblockLayout } from "./layout";
import { applyUsed, parseUsed, resetUses, setUsed, UseRef } from "./uses";
import { MarkRef, saveMark } from "./prepare";
import { renderStatblock, statblockColumns } from "./render";
import { showsCurrentHp, templateFor, usesSpellNotes } from "./template";
import { noteHp, trackerHp } from "../initiative/combatantStatblock";
import { linkifyElement } from "../links/linkify";
import { forgetClosedFolds } from "../links/linkPopover";
import type { ConditionCatalog } from "../initiative/conditions";
import { openStatblockEditor } from "./StatblockEditorView";

/**
 * Bloque ` ```strakes-statblock``` `: dibuja el statblock guardado en las propiedades de la nota que lo
 * contiene (maqueta en `layout.ts`, dibujo en `render.ts`). Funciona en modo lectura, en Live Preview,
 * en notas incrustadas y en las vistas previas (en todas ellas `ctx.sourcePath` es la nota del bloque).
 */
export function registerStatblockBlock(plugin: StrakesTTRPG): void {
	plugin.registerMarkdownCodeBlockProcessor(STATBLOCK_BLOCK, (source, el, ctx) => {
		ctx.addChild(new StatblockRender(plugin, el, ctx, source));
	});
	// Lo plegado a mano se olvida al cerrar la nota o cambiar a otra en su pestaña (1.10, paso 9a, al probarlo).
	const forget = () => forgetClosedFolds(plugin);
	plugin.registerEvent(plugin.app.workspace.on("file-open", forget));
	plugin.registerEvent(plugin.app.workspace.on("layout-change", forget));
}

/**
 * El último bloque dibujado de cada documento y nota (`ctx.docId` y `ctx.sourcePath`). Al marcar una casilla cambia el
 * texto del bloque, y Obsidian lo sustituye por uno nuevo y vacío: unos 55 ms con 24 px de alto, la nota se acortaba y,
 * en modo lectura, volvía arriba (medido el 2026-12-17, al probar el 11c.3c). El bloque nuevo nace con una copia del
 * dibujo anterior, que el suyo sustituye de una vez (`BlockRender.redraw`): ni salto ni parpadeo.
 */
const drawnBlocks = new Map<string, HTMLElement>();

/** Lo que el statblock toma del combate: las condiciones propias y los cambios a las del SRD (R3). */
export const conditionsKey = (s: ConditionCatalog): string => JSON.stringify([s.customConditions, s.conditionOverrides]);

/** Una copia del dibujo de `from` en `to`, con las casillas y los contadores como estaban (no son atributos). */
function copyDrawing(from: HTMLElement, to: HTMLElement): void {
	const holder = createDiv();
	holder.append(...Array.from(from.childNodes, (n) => n.cloneNode(true)));
	const before = from.querySelectorAll("input");
	const after = holder.querySelectorAll("input");
	before.forEach((x, i) => {
		const y = after[i];
		if (!y) return;
		y.checked = x.checked;
		y.value = x.value;
	});
	to.append(...Array.from(holder.childNodes));
}

/**
 * Un statblock dibujado. Se vuelve a dibujar cuando cambian las propiedades de su nota (Obsidian no
 * repite el procesador si el bloque no cambia), los ajustes (presets) o las condiciones
 * (nombres de las inmunidades).
 */
class StatblockRender extends BlockRender {
	/** Su plantilla tiene una tabla con datos de las notas de los conjuros (`usesSpellNotes`). */
	private readsSpells = false;
	/** Su plantilla enseña los PG actuales y temporales (1.10, paso 12a), y con cuáles se dibujó. */
	private readsHp = false;
	private hp = "";
	/** Las condiciones con las que se dibujó (`conditionsKey`). */
	private conditions = "";
	/** Si se dibujó sin marcar (dentro de la vista previa flotante de Obsidian). */
	private drawnReadOnly = false;

	constructor(
		private plugin: StrakesTTRPG,
		el: HTMLElement,
		private ctx: MarkdownPostProcessorContext,
		/** El contenido del bloque: lo gastado (`clave: n`). Al cambiarlo, Obsidian vuelve a llamar al procesador. */
		private source: string,
	) {
		super(el);
	}

	onload(): void {
		const { app } = this.plugin;
		const spellChanged = debounce(() => void this.render(), SPELL_NOTES_MS, true);
		this.register(() => spellChanged.cancel());
		this.registerEvent(
			app.metadataCache.on("changed", (file, _data, cache) => {
				// Con una tabla que saca datos de las notas de los conjuros, también al cambiar una de ellas.
				if (file.path === this.ctx.sourcePath) void this.render();
				else if (this.readsSpells && isSpell(cache.frontmatter)) spellChanged();
			}),
		);
		this.registerEvent(this.plugin.events.on("settings", () => void this.render()));
		// El combate (1.10, paso 11c.3e, R3): el statblock solo depende de él por los nombres de las condiciones (las
		// inmunidades), que cambian con el mismo evento, y por los PG de su combatiente si la plantilla los enseña (paso 12a);
		// lo demás (los PG de otros, turnos, retratos) no lo rehace.
		this.registerEvent(
			this.plugin.events.on("combat", () => {
				if (conditionsKey(this.plugin.settings) !== this.conditions || (this.readsHp && this.hpKey() !== this.hp)) void this.render();
			}),
		);
		const previous = drawnBlocks.get(this.blockKey);
		if (previous && previous !== this.containerEl && !this.containerEl.hasChildNodes()) copyDrawing(previous, this.containerEl);
		// En la vista previa flotante de Obsidian se ve sin marcar (D2); el bloque puede dibujarse antes de entrar en ella. En el
		// fotograma siguiente solo se mira eso, y se redibuja si cambió (1.10, paso 11c.8a, L4: antes se volvía a maquetar
		// siempre, así que cada statblock se maquetaba dos veces al abrir la nota).
		void this.render().then(() => {
			drawnBlocks.set(this.blockKey, this.containerEl);
			window.requestAnimationFrame(() => {
				if (this.isReadOnly() !== this.drawnReadOnly) void this.render();
			});
		});
	}

	onunload(): void {
		super.onunload();
		// Lo copia el bloque que lo sustituye, si llega; si no (nota cerrada), se olvida.
		const key = this.blockKey;
		window.setTimeout(() => {
			if (drawnBlocks.get(key) === this.containerEl) drawnBlocks.delete(key);
		}, 2000);
	}

	private hpKey(): string {
		return JSON.stringify(trackerHp(this.plugin, this.ctx.sourcePath) ?? null);
	}

	/** Dentro de la vista previa flotante de Obsidian: se ve, pero no se marca (D2). */
	private isReadOnly(): boolean {
		return !!this.containerEl.closest(".hover-popover");
	}

	private get blockKey(): string {
		return `${this.ctx.docId}|${this.ctx.sourcePath}`;
	}

	private async render(): Promise<void> {
		const { app, settings } = this.plugin;
		const file = app.vault.getAbstractFileByPath(this.ctx.sourcePath);
		const fm: unknown = file instanceof TFile ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const sb = file instanceof TFile && fm && isStatblock(fm) ? readStatblock(fm as Record<string, unknown>, nameFromNote(file.basename, [settings.statblockPrefix, settings.pcPrefix], settings.statblockSuffix)) : null;
		// Lo gastado está escrito en el bloque (no en las propiedades). Se lee de su contenido, sin esperar a leer
		// el archivo: así el statblock se dibuja de una vez y la nota no salta al marcar una casilla.
		const used = parseUsed(this.source);
		if (sb) applyUsed(sb, used);
		const supported = !!sb && /^dnd5e(-|$)/i.test(sb.system);
		this.conditions = conditionsKey(settings);
		const template = templateFor(settings, sb?.layout);
		this.readsSpells = usesSpellNotes(template.blocks);
		this.readsHp = showsCurrentHp(template.blocks);
		this.hp = this.hpKey();
		const layout = sb && supported ? statblockLayout(sb, { template, catalog: settings, spellRow: spellRowFor(this.plugin.spells, settings), hpNow: noteHp(this.plugin, this.ctx.sourcePath, used) }) : null;
		const columns = sb ? statblockColumns(sb, template.columns) : 1;
		// Se marca en la nota y en las notas que la incrustan; en la vista previa flotante de Obsidian, no (1.10, paso 11c.3c, D2).
		const readOnly = this.isReadOnly();
		this.drawnReadOnly = readOnly;
		// Los PG con los que se restablece quien los guarda en su nota (1.10, paso 12a).
		const hp = sb && isUnique(fm as Record<string, unknown>) ? derive(sb).hp : undefined;
		const fullHp = typeof hp === "number" ? hp : undefined;
		const key = JSON.stringify({ system: sb?.system ?? null, layout, columns, readOnly, fullHp });
		if (key === this.lastKey) return;
		this.lastKey = key;
		if (!sb || !layout) {
			const text = sb ? T("statblock.unsupportedSystem", { system: sb.system }) : T("statblock.noData");
			await this.redraw((host) => void host.createDiv({ cls: "strakes-statblock-empty", text }));
			return;
		}
		const target = file instanceof TFile && !readOnly ? file : null;
		const onUse = target ? (ref: UseRef, used: number) => void setUsed(app, target, ref, used) : undefined;
		// Preparar y elegir con su símbolo (1.10, paso 9a): en las propiedades de la nota.
		const onMark = target ? (ref: MarkRef, on: boolean) => void saveMark(app, target, ref, on) : undefined;
		const onHp = target ? (key: "hp" | "tempHp", n: number | null) => void this.plugin.noteUses.setHp(target, key, n) : undefined;
		await this.redraw(async (host, component) => {
			const wrap = await renderStatblock(app, host, layout, this.ctx.sourcePath, component, columns, onUse, false, (el) => linkifyElement(this.plugin, el), undefined, onMark, onHp);
			if (file instanceof TFile) this.addActions(wrap, file, hasBoxes(layout), fullHp);
		});
	}

	/**
	 * Botones bajo el statblock: Editar (abre el formulario) y Copiar a nuevo statblock. En Live Preview,
	 * un clic en el bloque entraría a editar su código: se para el evento. En un statblock incrustado en
	 * otra nota ni en la vista previa flotante no se ven (CSS: `.internal-embed` y `.hover-popover`).
	 */
	private addActions(wrap: HTMLElement, file: TFile, withReset: boolean, fullHp?: number): void {
		const bar = wrap.createDiv("strakes-statblock-actions");
		const button = (icon: string, label: string, run: (e: MouseEvent, b: HTMLElement) => void) => actionButton(bar, icon, label, run);
		// El formulario sustituye a la nota en su pestaña (con Ctrl+clic, como en Obsidian, va a otra). Si el
		// statblock está incrustado en otra nota o en una vista previa flotante, se abre en una pestaña nueva.
		button("pencil", T("sbForm.edit"), (e, b) => void openStatblockEditor(this.plugin, file, Keymap.isModEvent(e) || noteLeaf(this.plugin, this.ctx.sourcePath, b) || "tab"));
		button("copy", T("sbForm.copyToNew"), () => void copyStatblock(this.plugin, file));
		// Vacía todas las casillas (p. ej. tras un descanso largo).
		if (withReset || fullHp !== undefined) button("rotate-ccw", T(fullHp !== undefined ? "sbForm.resetUsesHp" : "sbForm.resetUses"), () => void resetUses(this.plugin.app, file, fullHp));
	}
}

/**
 * Un botón de la barra de debajo de un statblock o un conjuro. En Live Preview, un clic en el bloque entraría a editar
 * su código: se para el evento.
 */
export function actionButton(bar: HTMLElement, icon: string, label: string, run: (e: MouseEvent, b: HTMLElement) => void): HTMLElement {
	const b = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
	setIcon(b, icon);
	b.addEventListener("mousedown", (e) => e.stopPropagation());
	b.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		run(e, b);
	});
	return b;
}

/**
 * La pestaña de la nota `sourcePath`, si es la que muestra el bloque del botón pulsado. Si está incrustado en otra nota
 * (la pestaña muestra otro archivo) o en una vista previa flotante, null: el formulario va a una pestaña nueva y no
 * sustituye a la otra nota (pedido del desarrollador).
 */
export function noteLeaf(plugin: StrakesTTRPG, sourcePath: string, button: HTMLElement): WorkspaceLeaf | null {
	// Fuera de la nota (incrustado en otra o en una vista previa flotante): pestaña nueva.
	if (button.closest(".internal-embed, .hover-popover, .markdown-embed")) return null;
	const { workspace } = plugin.app;
	const isNoteLeaf = (l: WorkspaceLeaf) => l.view instanceof FileView && l.view.file?.path === sourcePath;
	// La pestaña que contiene el botón pulsado. Antes se buscaba con el contenedor del bloque, y si Obsidian lo había
	// vuelto a dibujar ya no estaba en la pestaña: el formulario se abría en otra y, con «Abrir la nota», se acababa con
	// varias copias de la nota (visto el 2026-11-26).
	let found: WorkspaceLeaf | null = null;
	workspace.iterateAllLeaves((l) => {
		if (!found && isNoteLeaf(l) && l.view.containerEl.contains(button)) found = l;
	});
	if (found) return found;
	// Respaldo: el clic deja activa la pestaña donde está el botón; si muestra esta nota, es esa.
	const active = workspace.getMostRecentLeaf();
	return active && isNoteLeaf(active) ? active : null;
}
