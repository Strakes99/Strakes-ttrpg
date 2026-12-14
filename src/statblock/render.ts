import { App, Component, MarkdownRenderer, setIcon } from "obsidian";
import { T, TC } from "../i18n";
import { Statblock } from "./data";
import { Boxes, LabelValue, LayoutCounter, LayoutEntry, LayoutOption, LayoutOptions, LayoutSection, StatblockLayout } from "./layout";
import { Block, CardLook, Columns, PropertyBlock, SectionBlock } from "./template";
import { appearanceCss } from "./appearance";
import { UseRef } from "./uses";

/** Prepara una entrada plegable (1.9.3): abierta o cerrada, y que se recuerde. */
type Fold = (details: HTMLDetailsElement, summary: HTMLElement, e: LayoutEntry) => void;
/**
 * Las entradas plegables que se han abierto o cerrado a mano, hasta cerrar Obsidian: marcar una casilla vuelve a dibujar el
 * statblock, y sin esto se cerrarían. Con el modo de la entrada en la clave: al cambiarlo en el formulario, se empieza de cero.
 */
const foldStates = new Map<string, boolean>();

/** Columnas de un statblock: las suyas (`columns`) o las de su plantilla. */
export function statblockColumns(sb: Statblock, templateColumns: Columns): Columns {
	return sb.columns ?? templateColumns;
}

/**
 * Dibujo de un statblock (1.4) con su maqueta (`layout.ts`), en HTML propio con la disposición de los
 * statblocks oficiales de 2024: nombre en versalitas, tipo en cursiva, etiquetas en negrita, títulos de
 * sección en versalitas y entradas con el nombre en negrita y cursiva. **Sin colores, rayas, tamaños ni
 * fuentes propios:** salen del tema de Obsidian (variables de encabezados y texto). Ver `styles.css`,
 * «Statblocks».
 *
 * Columnas: con una, el statblock ocupa la mitad del ancho disponible; con dos, todo el ancho, repartido
 * en dos columnas. Si el sitio es estrecho (móvil, barra lateral), una sola a todo el ancho (consulta de
 * contenedor en `.strakes-stat-wrap`).
 *
 * Las partes van como dicen los bloques de la plantilla (`layout.blocks`, `template.ts`; 1.6, paso 1). Un grupo
 * que no se parte entre columnas (`keepTogether`) es la cabecera (`strakes-stat-head`); uno que sí, las líneas
 * (`strakes-stat-lines`, con su margen). Una rejilla es `strakes-stat-top`. Es el mismo HTML que antes de las
 * plantillas: con «D&D 2024», el statblock se ve igual. Paso 2: filas (`strakes-stat-inline`), líneas separadoras
 * (`.strakes-stat-rule`, un div con borde), textos fijos (`strakes-stat-text`), plegables (`details.strakes-stat-collapsible`)
 * (el tamaño del título, `is-h1`…`is-h6`, se quitó el 2026-12-06: lo hace la Apariencia), etiquetas y títulos propios y la tabla de características sin puntuaciones.
 *
 * Los textos de rasgos y acciones (Markdown) se dibujan con `MarkdownRenderer`, con `component` como dueño.
 */
export async function renderStatblock(
	app: App,
	parent: HTMLElement,
	layout: StatblockLayout,
	sourcePath: string,
	component: Component,
	columns: Columns,
	/** Al marcar o desmarcar una casilla: cuántas quedan gastadas. Sin él, las casillas no se pueden tocar (vista previa del formulario). */
	onUse?: (ref: UseRef, used: number) => void,
	/**
	 * Vista previa del formulario: cada parte lleva `data-sb-target` con el campo del formulario al que
	 * lleva un clic (ver `StatblockEditorView.focusTarget`).
	 */
	targets = false,
	/** Convierte las marcas de enlace del statblock (líneas, entradas…) en enlaces (paso 6; `links/linkify.ts`). */
	linkify?: (el: HTMLElement) => void,
	/**
	 * Vista previa del editor de plantillas (1.6, paso 5b): el elemento que dibuja cada bloque de la plantilla, para que
	 * un clic elija su bloque. Sin él, el HTML es el mismo.
	 */
	onBlock?: (el: HTMLElement, block: Block) => void,
): Promise<HTMLElement> {
	const wrap = parent.createDiv("strakes-stat-wrap");
	const sb = wrap.createDiv({ cls: `strakes-statblock is-cols-${columns}` });
	// La apariencia de la plantilla (1.6, paso 3): variables de CSS y clases; sin ella, nada (el HTML de antes).
	const look = appearanceCss(layout.appearance);
	for (const c of look.classes) sb.addClass(c);
	if (Object.keys(look.props).length) sb.setCssProps(look.props);
	// Lo resaltado a mano (`==texto==`, 1.9.3), como los dados de los ataques: con el «Resaltado» de la plantilla.
	const markdown = async (el: HTMLElement, text: string) => {
		await MarkdownRenderer.render(app, text, el, sourcePath, component);
		for (const m of Array.from(el.querySelectorAll("mark"))) {
			const span = createSpan("strakes-stat-hl");
			span.append(...Array.from(m.childNodes));
			m.replaceWith(span);
		}
	};
	/** Una entrada plegable (1.9.3): como se dejó la última vez o, si no se ha tocado, como dice la entrada. */
	const fold: Fold = (details, summary, e) => {
		const key = [sourcePath, e.target, e.name, e.collapsible].join("|");
		details.open = foldStates.get(key) ?? e.collapsible === "open";
		// Antes de plegarse o desplegarse: lo contrario de lo que hay.
		summary.addEventListener("click", () => foldStates.set(key, !details.open));
		// En Live Preview, que el clic pliegue sin entrar a editar el bloque. En las vistas previas, sigue hasta ellas.
		if (!targets && !onBlock) for (const ev of ["mousedown", "click"] as const) summary.addEventListener(ev, (x) => x.stopPropagation());
	};
	const tag = (el: HTMLElement, b: Block) => {
		// «Ancho completo» (1.10, paso 6b): ocupa todas las columnas.
		if (b.fullWidth) el.addClass("is-full-width");
		onBlock?.(el, b);
		return el;
	};
	const mark = (el: HTMLElement, target: string | undefined) => {
		if (targets && target) el.setAttr("data-sb-target", target);
		return el;
	};
	/** Un círculo (o casilla, con «Casillas o círculos») de conjuro, relleno si `on` (1.8, paso 4b). */
	const flagMark = (el: HTMLElement, on: boolean) => el.createSpan({ cls: on ? "strakes-stat-mark is-on" : "strakes-stat-mark" });
	/**
	 * El valor de una propiedad dentro de `el` (`main`: solo lo principal, el de un cuadro). Paso 4b: los componentes con
	 * círculos («V ● S ● M ○», y los materiales detrás entre paréntesis si no es un cuadro) y el icono de acción detrás del
	 * tiempo de lanzamiento.
	 */
	const fillValue = (el: HTMLElement, b: PropertyBlock | undefined, v: LabelValue, main = false) => {
		const sp = layout.spell;
		if (sp && b?.field === "components" && b.withCircles) {
			sp.components.forEach((c, i) => {
				el.appendText(i ? ` ${c.letter} ` : `${c.letter} `);
				flagMark(el, c.on);
			});
			if (!main && v.parts?.sub) el.appendText(` (${v.parts.sub})`);
		} else if (v.pieces) {
			// Texto y casillas (1.10, paso 4: dados de golpe, inspiración, salvaciones contra la muerte).
			for (const p of v.pieces) {
				if ("text" in p) el.appendText(p.text);
				else el.appendChild(renderBoxes(p.boxes, onUse));
			}
		} else el.appendText(main ? (v.parts?.main ?? v.value) : v.value);
		if (sp?.castIcon && b?.field === "castingTime" && b.withIcon) {
			// Un espacio entre el texto y el icono (pedido del desarrollador el 2026-12-06).
			el.appendText(" ");
			const icon = el.createSpan({ cls: `strakes-stat-icon is-${sp.castIcon.key.replace(/_/g, "-")}`, attr: { "aria-label": sp.castIcon.label } });
			setIcon(icon, ACTION_ICONS[sp.castIcon.key]);
		}
	};
	/** «**CA** 17». En un grupo con las etiquetas en columna (1.8, paso 2), el valor en su propio span, para su columna. */
	const pair = (el: HTMLElement, lv: LabelValue, column = false, b?: PropertyBlock) => {
		mark(el, lv.field);
		el.createSpan({ cls: "strakes-stat-key", text: lv.label });
		if (column) fillValue(el.createSpan({ cls: "strakes-stat-value" }), b, lv);
		else {
			el.appendText(" ");
			fillValue(el, b, lv);
		}
	};
	/**
	 * Una propiedad con su estilo (paso 4): `line`, «**CA** 17»; `box`, la etiqueta pequeña encima y el valor en un
	 * cuadro (`align: "end"`: ocupa lo que queda de la fila, a la derecha); `large`, el valor grande y el texto de detrás
	 * debajo, pequeño (`align: "end"`: al final de la fila). Devuelve el elemento.
	 */
	const property = (host: HTMLElement, b: PropertyBlock, v: LabelValue): HTMLElement => {
		if (b.style === "check") {
			// «Casilla» (1.8, paso 4b): la letra arriba, con el estilo de las etiquetas de cuadro, y el círculo debajo.
			const el = mark(host.createDiv(b.align === "end" ? "strakes-stat-check is-end" : "strakes-stat-check"), v.field);
			el.createDiv({ cls: "strakes-stat-boxed-label", text: v.label });
			flagMark(el, flagOf(b.field)?.on === true);
			return el;
		}
		if (b.style === "box") {
			const el = mark(host.createDiv(b.align === "end" ? "strakes-stat-boxed is-end" : "strakes-stat-boxed"), v.field);
			el.createDiv({ cls: "strakes-stat-boxed-label", text: v.label });
			// Con partes (paso 4b), lo principal en el cuadro y lo de detrás debajo, pequeño: «17» y «armadura natural».
			fillValue(el.createDiv({ cls: "strakes-stat-boxed-value" }), b, v, true);
			if (v.parts?.sub) el.createDiv({ cls: "strakes-stat-boxed-sub", text: v.parts.sub });
			return el;
		}
		// «Solo valor» (2026-12-04): el valor sin etiqueta, con el estilo de los valores (`detail: false` le quita lo de detrás).
		if (b.style === "value") {
			const el = mark(host.createDiv({ cls: b.align === "end" ? "strakes-stat-line is-value is-end" : "strakes-stat-line is-value" }), v.field);
			fillValue(el, b, v);
			return el;
		}
		if (b.style === "large") {
			// Lo principal grande y, si tiene texto de detrás (y no se quitó con `detail: false`), debajo, pequeño.
			const el = mark(host.createDiv({ cls: b.align === "end" ? "strakes-stat-large is-end" : "strakes-stat-large", text: v.parts?.main ?? v.value }), v.field);
			if (v.parts?.sub) el.createDiv({ cls: "strakes-stat-large-sub", text: v.parts.sub });
			return el;
		}
		// `align: "end"` (2026-12-04): a la derecha, suelta o al final de su fila.
		const el = host.createDiv(b.align === "end" ? "strakes-stat-line is-end" : "strakes-stat-line");
		pair(el, v, open?.column === true && open.el === host, b);
		return el;
	};
	/** Ritual o Concentración de un conjuro, para la «Casilla» (paso 4b). */
	const flagOf = (field: string) => (field === "ritual" || field === "concentration" ? layout.spell?.flags[field] : undefined);
	/** El valor de un bloque «propiedad», con su etiqueta propia si la tiene. */
	const propValue = (b: Block): LabelValue | null => {
		if (b.type !== "property") return null;
		// Una «Casilla» (paso 4b) sale también si el conjuro no es ritual o de concentración: con el círculo vacío.
		if (b.style === "check") {
			const flag = flagOf(b.field);
			return flag ? { label: b.label || flag.label, value: "", field: b.field } : null;
		}
		let v = layout.values[b.field];
		if (!v) return null;
		// Sin el texto de detrás (`detail: false`): solo lo principal («17», no «17 (armadura natural)»).
		if (b.detail === false && v.parts) v = { ...v, value: v.parts.main, parts: { main: v.parts.main } };
		return b.label ? { ...v, label: b.label } : v;
	};
	/**
	 * Un texto compuesto (2026-12-05): los valores de sus campos y, entre ellos, sus textos fijos (ver `Block`), con el
	 * texto de «Apariencia» de `style` (`.strakes-stat-as-…`); las etiquetas, con el de «Etiquetas». Sin ningún valor, nada.
	 */
	const compound = (host: () => HTMLElement, b: Extract<Block, { type: "compound" }>) => {
		const out: ({ text: string } | { v: LabelValue; label: boolean })[] = [];
		// `gap`: los textos desde el campo anterior (con valor o sin él); `prefix`: los de delante del primer campo.
		let gap: string[] = [];
		let prefix: string | null = null;
		let any = false;
		for (const p of b.parts) {
			if ("text" in p) {
				gap.push(p.text);
				continue;
			}
			const between = gap.join("");
			prefix ??= between;
			gap = [];
			const v = layout.values[p.field];
			if (!v) continue;
			// Delante del primero con valor, lo de delante de todos los campos; entre dos, lo que va justo delante de este.
			const before = any ? between : prefix;
			if (before) out.push({ text: before });
			out.push({ v, label: !!p.label });
			any = true;
		}
		if (!any) return;
		if (gap.length) out.push({ text: gap.join("") });
		const el = tag(host().createDiv(`strakes-stat-compound strakes-stat-as-${b.style ?? "value"}`), b);
		for (const x of out) {
			if ("text" in x) el.appendText(x.text);
			else {
				const span = mark(el.createSpan(), x.v.field);
				if (x.label) {
					span.createSpan({ cls: "strakes-stat-key", text: x.v.label });
					span.appendText(" ");
				}
				span.appendText(x.v.value);
			}
		}
	};
	// Un div y no un hr: algunos temas adornan los hr (ITS, con un símbolo en medio). Ver `styles.css`.
	const rule = (parentEl: HTMLElement) => parentEl.createDiv("strakes-stat-rule");

	const renders: Promise<void>[] = [];
	const section = (parentEl: HTMLElement, s: LayoutSection, b?: SectionBlock) => {
		const sec = parentEl.createDiv("strakes-stat-section");
		// «Entradas sueltas» (paso 6) se parte entre las columnas, como entradas seguidas; cada una lleva el icono de su tipo.
		const loose = s.key === "loose";
		if (loose) sec.addClass("is-loose");
		// Pegada al pie (paso 4): el statblock pasa a columna flexible y la sección baja hasta el pie.
		if (b?.atBottom) {
			sec.addClass("is-bottom");
			sb.addClass("has-bottom");
		}
		// Sin título (paso 4c, `showTitle: false`): ni sus casillas ni su icono.
		if (b?.showTitle !== false) {
			const title = mark(sec.createDiv({ cls: "strakes-stat-section-title", text: b?.label || s.title }), `section:${s.key}`);
			actionIcon(title, s.key, s.title);
			if (s.boxes) title.appendChild(renderBoxes(s.boxes, onUse));
		}
		const introTarget = s.key === "legendary_actions" ? "legendary_header" : s.key === "lair_actions" ? "lair_actions_header" : `section:${s.key}`;
		if (s.intro) renders.push(markdown(mark(sec.createDiv("strakes-stat-entry"), introTarget), s.intro));
		// «Lanzamiento de conjuros» bajo el título de su sección sobra (1.9.3): solo su texto y sus listas.
		const bare = (e: LayoutEntry): LayoutEntry => {
			if (b?.noSlotCount && e.spell) e = { ...e, spell: { ...e.spell, lines: e.spell.lines.map((l) => (l.bareLabel ? { ...l, label: l.bareLabel } : l)) } };
			if (!e.defaultName || b?.showTitle === false) return e;
			const { name: _name, ...rest } = e;
			return { ...rest, markdown: e.body };
		};
		for (const e of s.entries.map(bare)) {
			if (b?.cards) card(sec, e, loose ? e.kind?.id : s.key, loose ? e.kind?.title : s.title, b);
			else renders.push(renderEntry(mark(sec.createDiv("strakes-stat-entry"), e.target), e, markdown, onUse, mark, loose && e.kind ? iconFor(e.kind.id, e.kind.title) : undefined, fold));
		}
		return sec;
	};
	/** El icono de acción de una sección (paso 4), al final de `title` y centrado con su texto, si la plantilla los muestra. */
	const actionIcon = (title: HTMLElement, key: string, label: string) => {
		const span = iconFor(key, label);
		if (!span) return;
		title.addClass("has-icon");
		title.appendChild(span);
	};
	/** El icono de acción de una sección, si la plantilla los muestra y la sección tiene uno. */
	const iconFor = (key: string, label: string): HTMLElement | undefined => {
		const icon = layout.appearance?.icons ? ACTION_ICONS[key] : undefined;
		if (!icon) return undefined;
		const span = createSpan({ cls: `strakes-stat-icon is-${key.replace(/_/g, "-")}`, attr: { "aria-label": label } });
		setIcon(span, icon);
		return span;
	};
	/**
	 * Una entrada como tarjeta (paso 4b): su nombre arriba, con sus casillas y el icono de su sección, y el texto debajo
	 * (con las listas de conjuros, si es un bloque de conjuros).
	 */
	const card = (parentEl: HTMLElement, e: LayoutEntry, key: string | undefined, sectionTitle: string | undefined, look: CardLook = {}) => {
		const details = e.collapsible && e.name ? parentEl.createEl("details", { cls: "strakes-stat-card" }) : null;
		const el = mark(details ?? parentEl.createDiv("strakes-stat-card"), e.target);
		// «Título centrado» (1.10, paso 7c).
		if (look.centerTitle) el.addClass("is-centered");
		// «Datos en grande» (1.10, paso 7c; maqueta 17.2): los datos destacados y, si tiene usos (no solo una recarga), Usos y
		// Usados en la fila; entonces sus casillas no se repiten junto al nombre.
		const highlights = look.bigData ? (e.highlights ?? []) : [];
		const usesInRow = look.bigData && e.boxes && !e.boxes.recharge ? e.boxes : undefined;
		// Los contadores con usos (no solo una recarga), también en la fila: una celda cada uno (pedido al probar el 7c, opción A).
		const countersInRow = look.bigData ? (e.counters ?? []).filter((c) => c.boxes && !c.boxes.recharge) : [];
		const countersLeft = (e.counters ?? []).filter((c) => !countersInRow.includes(c));
		// Con el título centrado, el origen baja a la línea de la recuperación, a la derecha (pedido al probar el 7c).
		const originBelow = look.centerTitle === true && !!e.origin;
		if (e.name || e.boxes) {
			// Con los usos en la fila, el nombre sin su paréntesis de usos (lo dice la fila; al probar el 7c salía «(2 usos)»).
			const name = usesInRow && e.bare ? e.bare.name : (e.name ?? "");
			const head = el.createEl(details ? "summary" : "div", { cls: "strakes-stat-card-title", text: name });
			if (details) fold(details, head, e);
			if (e.boxes && !usesInRow) head.appendChild(renderBoxes(e.boxes, onUse));
			if (key) actionIcon(head, key, sectionTitle ?? "");
			// El origen (1.10, paso 6), a la izquierda del icono.
			if (e.origin && !originBelow) head.appendChild(originSpan(e.origin));
		}
		if (highlights.length || usesInRow || countersInRow.length) bigNumbers(el, highlights, usesInRow, onUse, countersInRow);
		// La recuperación debajo del nombre (1.10, paso 6): en una tarjeta, una línea por descanso. Con los usos en la fila,
		// siempre debajo de ella (su paréntesis repetiría el número).
		const entryLines = usesInRow && e.bare ? e.bare.recovery : (e.recovery ?? []);
		const recoveryLines = entryLines.map((line) => el.createDiv({ cls: "strakes-stat-recovery", text: line }));
		// La de los contadores de la fila, también debajo de ella: si es la misma en todos, una vez; si no, la de cada uno con
		// su nombre delante.
		const withLines = countersInRow.filter((c) => c.bare.recovery.length);
		const same = withLines.length === countersInRow.length && withLines.every((c) => c.bare.recovery.join("\n") === withLines[0].bare.recovery.join("\n"));
		if (withLines.length && same) recoveryLines.push(...withLines[0].bare.recovery.map((line) => el.createDiv({ cls: "strakes-stat-recovery", text: line })));
		else for (const c of withLines) recoveryLines.push(el.createDiv({ cls: "strakes-stat-recovery", text: `${c.bare.name}: ${c.bare.recovery.join(" · ")}` }));
		// El origen, a la derecha de la primera de esas líneas o, sin ninguna, en la suya.
		if (originBelow && e.origin) (recoveryLines[0] ?? el.createDiv("strakes-stat-origin-line")).prepend(originSpan(e.origin));
		const inline = e.inlineHighlights && !look.bigData && e.highlights?.length ? { inlineHighlights: true, highlights: e.highlights } : {};
		if (e.body || e.spell || countersLeft.length || "inlineHighlights" in inline || e.options)
			renders.push(
				renderEntry(
					el.createDiv("strakes-stat-entry"),
					{
						target: e.target,
						markdown: e.body,
						body: e.body,
						...(e.spell ? { spell: e.spell } : {}),
						...inline,
						...(countersLeft.length ? { counters: countersLeft } : {}),
						...(countersLeft.length && e.countersRecovery ? { countersRecovery: e.countersRecovery } : {}),
						...(e.options ? { options: e.options } : {}),
					},
					markdown,
					onUse,
					mark,
					undefined,
					// Para las opciones plegadas (1.10, paso 8); la tarjeta no pasa `collapsible`, así que ella no se pliega aquí.
					fold,
				),
			);
		return el;
	};

	/**
	 * Una rejilla: sus casillas por filas de `columns`; una fila sin nada no se dibuja, y una casilla vacía de una fila
	 * con algo se queda (para no mover la otra). Con una columna, la casilla ocupa todo el ancho.
	 */
	const grid = (host: () => HTMLElement, g: Extract<Block, { type: "grid" }>) => {
		const columns = Math.max(1, g.columns);
		// Solo las propiedades y los espacios hacen casilla (2026-12-04): lo demás (una línea vertical…) no cuenta, para que
		// un hueco sea siempre intencionado (un «Espacio»).
		const cells = g.blocks.filter((b) => b.type === "property" || b.type === "space").map((b) => ({ b, v: propValue(b) }));
		const rows: (typeof cells)[] = [];
		for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
		const shown = rows.filter((r) => r.some((c) => c.v));
		if (!shown.length) return;
		const top = tag(host().createDiv("strakes-stat-top"), g);
		// Con otras columnas que las dos de siempre (2026-12-04: con 3 o más se dibujaba a dos y las casillas se corrían).
		if (columns > 2) top.setCssProps({ "--sb-grid-columns": String(columns) });
		// Una columna de solo Casillas (Ritual, Concentración; 2026-12-06, la Tarjeta) ocupa lo que su casilla: el resto
		// del ancho, para las otras (antes, un tercio cada una, y el Alcance se partía en dos líneas).
		// Una columna vacía no cuenta (revisión del paso 8: una rejilla de 2 con una sola propiedad la dejaba a todo el ancho).
		const gridBlocks = g.blocks.filter((b) => b.type === "property" || b.type === "space");
		const checkColumn = (i: number) => {
			const col = gridBlocks.filter((_, j) => j % columns === i);
			return col.length > 0 && col.every((b) => b.type === "property" && b.style === "check");
		};
		// «Anchos de columna» (2026-12-06): el peso de cada columna, el mismo en todas las notas; sin peso, como antes.
		const width = (i: number) => {
			const w = g.widths?.[i];
			if (w === "auto" || (w === undefined && checkColumn(i))) return "auto";
			return `minmax(0, ${w ?? 1}fr)`;
		};
		const indexes = Array.from({ length: columns }, (_, i) => i);
		if (columns > 1 && (g.widths?.length || indexes.some(checkColumn))) top.setCssProps({ "--sb-grid-template": indexes.map(width).join(" ") });
		for (const row of shown) {
			row.forEach((c, i) => {
				const cell = tag(top.createDiv(columns === 1 ? "strakes-stat-top-cell is-wide" : "strakes-stat-top-cell"), c.b);
				// «Líneas entre columnas» (2026-12-04): una raya delante de cada casilla que no empieza la fila.
				if (g.columnLines && i > 0) cell.addClass("has-line-before");
				// «Línea después»: una línea solo bajo su casilla (su columna), al pie de la fila (2026-12-04).
				if (c.v && c.b.type === "property" && c.b.lineAfter) cell.addClass("has-line-after");
				// «Línea antes» (2026-12-06): igual, encima de su casilla.
				if (c.v && c.b.type === "property" && c.b.lineBefore) cell.addClass("has-rule-before");
				if (c.v && c.b.type === "property" && c.b.align === "end") cell.addClass("is-end");
				// Con estilo de cuadro o de esquina, el de la propiedad (antes la rejilla lo ignoraba: lo vio el desarrollador
				// el 2026-12-04 con una copia de «D&D 2024»); en línea, como siempre.
				if (c.v && c.b.type === "property" && c.b.style && c.b.style !== "line") property(cell, c.b, c.v);
				else if (c.v) pair(cell, c.v, false, c.b.type === "property" ? c.b : undefined);
			});
		}
	};
	/**
	 * La última capa de grupo abierta: un grupo del mismo tipo que va justo detrás, sin nada dibujado entre medias,
	 * sigue en ella (como cuando las partes seguidas de la cabecera o de las líneas iban juntas, antes de las plantillas).
	 */
	let open: { parent: HTMLElement; together: boolean; column: boolean; boxed: boolean; full: boolean; el: HTMLElement } | null = null;
	/**
	 * Un grupo: su capa se crea con lo primero que se dibuja (un grupo sin nada no deja capa). La tabla de todas las
	 * habilidades va suelta, fuera de la capa de las líneas, y lo de después sigue en una capa nueva.
	 */
	const group = (parentEl: HTMLElement, g: Extract<Block, { type: "group" }>) => {
		const together = !!g.keepTogether;
		// Las etiquetas en columna (1.8, paso 2; la Compacta de conjuros): su propia capa, en rejilla.
		const column = !!g.labelColumn;
		// «En recuadro» (paso 4b): un marco alrededor; un grupo con otro marco no sigue en la misma capa.
		const boxed = !!g.boxed;
		// «Ancho completo» (1.10, paso 6b): un bloque así va en su propia capa, y es la capa la que ocupa todo el ancho.
		const host = (full: boolean) => {
			if (open?.parent !== parentEl || open.together !== together || open.column !== column || open.boxed !== boxed || open.full !== full) {
				const cls = `${together ? "strakes-stat-head" : "strakes-stat-lines"}${column ? " is-label-column" : ""}${boxed ? " is-boxed" : ""}${full ? " is-full-width" : ""}`;
				open = { parent: parentEl, together, column, boxed, full, el: tag(parentEl.createDiv(cls), g) };
			}
			return open.el;
		};
		for (const b of g.blocks) {
			if (b.type === "property" && b.field === "skills" && layout.allSkills?.length) {
				open = null;
				if (b.lineBefore) rule(parentEl);
				renderAllSkills(tag(mark(parentEl.createDiv(b.allColumns === 1 ? "strakes-stat-all-skills is-one-col" : "strakes-stat-all-skills"), "skills"), b), layout.allSkills, b.allColumns === 1 ? 1 : 2);
				if (b.lineAfter) rule(parentEl);
			} else if (b.type === "section" || b.type === "collapsible") block(parentEl, b);
			else block(() => host(!!(g.fullWidth || b.fullWidth)), b);
		}
	};
	/**
	 * Un bloque, dentro de `parentEl` (o de la capa de su grupo, que se crea al usarla). Las secciones y los plegables
	 * van siempre sueltos (fuera de la capa) y cierran la capa abierta.
	 */
	const block = (parentEl: HTMLElement | (() => HTMLElement), b: Block) => {
		const host = typeof parentEl === "function" ? parentEl : () => parentEl;
		switch (b.type) {
			case "group":
				group(host(), b);
				return;
			case "grid":
				grid(host, b);
				return;
			case "inline": {
				// La fila se crea con lo primero que se dibuja: una fila sin nada no deja capa.
				let row: HTMLElement | null = null;
				const rowHost = () => (row ??= tag(host().createDiv("strakes-stat-inline"), b));
				for (const x of b.blocks) block(rowHost, x);
				return;
			}
			case "title":
				tag(mark(host().createDiv({ cls: "strakes-stat-name", text: layout.name }), "name"), b);
				return;
			case "subtitle": {
				const line = layout.subtitleWith(b);
				if (line) tag(mark(host().createDiv({ cls: "strakes-stat-subtitle", text: line }), "subtitle"), b);
				return;
			}
			case "compound":
				compound(host, b);
				return;
			case "abilities":
				if (layout.abilities) tag(renderAbilities(host(), layout.abilities, b.saves !== false, b.scores !== false, b.style ?? "table", b.rowLabels !== false, mark, b.fullNames === true), b);
				return;
			case "property": {
				const v = propValue(b);
				if (!v) return;
				const el = host();
				if (b.lineBefore) rule(el);
				tag(property(el, b, v), b);
				if (b.lineAfter) rule(el);
				return;
			}
			case "line":
				tag(rule(host()), b);
				return;
			case "vline":
				tag(host().createDiv("strakes-stat-vrule"), b);
				return;
			case "text":
				// Con otro texto de «Apariencia» (`style`, 2026-12-05), además su clase `strakes-stat-as-…`, que manda.
				if (b.text.trim()) renders.push(markdown(tag(host().createDiv(b.style && b.style !== "text" ? `strakes-stat-text strakes-stat-as-${b.style}` : "strakes-stat-text"), b), b.text));
				return;
			case "section": {
				const sec = layout.sections.find((x) => x.key === b.field);
				if (!sec) return;
				open = null;
				const el = host();
				if (b.lineBefore) rule(el);
				tag(section(el, sec, b), b);
				if (b.lineAfter) rule(el);
				return;
			}
			case "collapsible": {
				open = null;
				const details = host().createEl("details", { cls: "strakes-stat-collapsible" });
				tag(details, b);
				details.open = !b.collapsed;
				const summary = details.createEl("summary", { cls: "strakes-stat-section-title", text: b.title });
				// En Live Preview, que el clic pliegue sin entrar a editar el bloque (como las casillas).
				for (const ev of ["mousedown", "click"] as const) summary.addEventListener(ev, (e) => e.stopPropagation());
				for (const x of b.blocks) {
					if (x.type === "group" || x.type === "section" || x.type === "collapsible") block(details, x);
					else group(details, { type: "group", blocks: [x] });
				}
				open = null;
				return;
			}
			case "entry": {
				// La entrada que este bloque apartó de su sección (`layout.placed`); si no existe, nada.
				const p = layout.placed.find((x) => x.block === b);
				if (!p) return;
				// Fuera de su sección, el icono de su tipo (o de la sección) va detrás de su nombre (2026-12-04; en tarjeta, en su cabecera).
				const key = p.entry.kind?.id ?? p.section;
				if (b.card) tag(card(host(), p.entry, key, p.sectionTitle, b), b);
				else renders.push(renderEntry(tag(mark(host().createDiv("strakes-stat-entry"), p.entry.target), b), p.entry, markdown, onUse, mark, iconFor(key, p.sectionTitle), fold));
				return;
			}
			case "levelLine": {
				// La línea de nivel de un conjuro (1.8, paso 2), con el estilo de la línea de tipo.
				const line = layout.spell?.levelLine(b) ?? "";
				if (line) tag(mark(host().createDiv({ cls: "strakes-stat-subtitle", text: line }), "levelLine"), b);
				return;
			}
			case "description": {
				const text = layout.spell?.description ?? "";
				if (!text.trim()) return;
				// «Línea antes» y «Línea detrás»: sin descripción, ni ella ni sus líneas.
				if (b.lineBefore) rule(host());
				// «Sangría» (`indent`, 2026-12-06): la primera línea de cada párrafo, `indentSize` veces la letra (1 por defecto).
				const desc = tag(mark(host().createDiv(b.indent ? "strakes-stat-text strakes-spell-description is-indented" : "strakes-stat-text strakes-spell-description"), "description"), b);
				if (b.indent && b.indentSize !== undefined) desc.setCssProps({ "--sb-indent": `${b.indentSize}em` });
				renders.push(markdown(desc, text));
				if (b.lineAfter) rule(host());
				return;
			}
			case "higherLevel": {
				// El texto de nivel superior con su título delante, con el texto «Etiquetas» de la apariencia (pedido del desarrollador el 2026-12-06; la maqueta final decía «Resaltado»).
				const sp = layout.spell;
				if (!sp?.higherLevel.trim()) return;
				const own = (sp.cantrip ? b.cantripTitle : b.title)?.trim();
				const title = own || TC(sp.cantrip ? "spell.cantripUpgrade" : "spell.higherLevelTitle");
				// Sus líneas (2026-12-06, como la descripción): sin texto, ni ellas.
				if (b.lineBefore) rule(host());
				const el = tag(mark(host().createDiv("strakes-stat-text strakes-spell-higher"), "higherLevel"), b);
				renders.push(
					markdown(el, sp.higherLevel).then(() => {
						const span = createSpan({ cls: "strakes-stat-key strakes-spell-higher-title", text: /[.:]$/.test(title) ? title : `${title}.` });
						const p = el.querySelector("p");
						if (p) p.prepend(span, " ");
						else el.prepend(span);
					}),
				);
				if (b.lineAfter) rule(host());
				return;
			}
			case "space":
				return;
		}
	};
	// Lo que va suelto fuera de un grupo (una plantilla hecha a mano): las propiedades, en su propia capa de líneas;
	// las secciones, los plegables, las líneas y los textos, sueltos.
	for (const b of layout.blocks) {
		if (b.type === "group" || b.type === "section" || b.type === "collapsible") block(sb, b);
		else if (b.type === "line" || b.type === "text" || b.type === "description" || b.type === "higherLevel") {
			open = null;
			block(sb, b);
		} else group(sb, { type: "group", blocks: [b] });
	}
	// Una línea vertical justo antes de algo alineado al final se va con ello (en vez de `:has(+ .is-end)`, que la
	// revisión de la tienda desaconseja).
	sb.querySelectorAll(".strakes-stat-vrule").forEach((v) => {
		if (v.nextElementSibling?.classList.contains("is-end")) v.classList.add("is-before-end");
	});
	await Promise.all(renders);
	linkify?.(sb);
	return wrap;
}

/**
 * Tabla de características: abreviaturas, puntuaciones, modificadores y salvaciones. La plantilla puede quitar las
 * puntuaciones y las salvaciones (las tres variantes del paso 2 de la 1.6: con salvaciones, sin ellas y solo los
 * modificadores).
 */
function renderAbilities(
	parent: HTMLElement,
	abilities: NonNullable<StatblockLayout["abilities"]>,
	saves: boolean,
	scores: boolean,
	style: "table" | "2014" | "2024",
	rowLabels: boolean,
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
	/** «Fuerza», «Destreza»… en lugar de «Fue», «Des»… (opción del bloque, 2026-12-07). */
	fullNames = false,
): HTMLElement {
	const label = (a: (typeof abilities)[number]) => (fullNames ? a.name : a.label);
	if (style === "2024") {
		// Como en 2024 (1.6, paso 7a): dos bloques de tres filas (Fue/Des/Con e Int/Sab/Car), con la abreviatura, la
		// puntuación, el Mod y la Salv. en columnas, y «Mod» y «Salv.» encima. Si no caben, el segundo baja.
		const wrap = parent.createDiv("strakes-stat-abilities is-2024");
		const cols = 2 + (scores ? 1 : 0) + (saves ? 1 : 0);
		for (const half of [abilities.slice(0, 3), abilities.slice(3)]) {
			const grid = wrap.createDiv(`strakes-stat-ability-group is-cols-${cols}`);
			grid.createDiv();
			if (scores) grid.createDiv();
			grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.mod") });
			if (saves) grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.save") });
			for (const a of half) {
				const cell = (o: { cls?: string; text: string }) => mark(grid.createDiv(o), `ability:${a.ability}`);
				cell({ cls: "strakes-stat-ability-label", text: label(a) });
				if (scores) cell({ cls: "strakes-stat-ability-score", text: a.score });
				cell({ text: a.mod });
				if (saves) cell({ text: a.save });
			}
		}
		return wrap;
	}
	if (style === "2014") {
		// Como en 2014 (paso 4c): la abreviatura y debajo «10 (+0)»; sin puntuación, solo el modificador.
		const grid = parent.createDiv("strakes-stat-abilities is-2014");
		for (const a of abilities) mark(grid.createDiv({ cls: "strakes-stat-ability-label", text: label(a) }), `ability:${a.ability}`);
		for (const a of abilities) mark(grid.createDiv({ text: scores ? `${a.score} (${a.mod})` : a.mod }), `ability:${a.ability}`);
		return grid;
	}
	// Sin «Mod» y «Salv.» al final de sus filas (`rowLabels: false`, 2026-12-04): seis columnas, sin la de los indicadores.
	const grid = parent.createDiv(rowLabels ? "strakes-stat-abilities" : "strakes-stat-abilities is-no-labels");
	const cell = (a: (typeof abilities)[number], o: { cls?: string; text: string }) => mark(grid.createDiv(o), `ability:${a.ability}`);
	const end = (o?: { cls: string; text: string }) => rowLabels && grid.createDiv(o);
	for (const a of abilities) cell(a, { cls: "strakes-stat-ability-label", text: label(a) });
	end();
	if (scores) {
		for (const a of abilities) cell(a, { cls: "strakes-stat-ability-score", text: a.score });
		end();
	}
	for (const a of abilities) cell(a, { text: a.mod });
	end({ cls: "strakes-stat-row-label", text: TC("statblock.mod") });
	if (!saves) return grid;
	for (const a of abilities) cell(a, { text: a.save });
	end({ cls: "strakes-stat-row-label", text: TC("statblock.save") });
	return grid;
}

/**
 * Iconos de acción de cada sección (paso 4; decididos por el desarrollador el 2026-12-02), de los de Lucide que trae
 * Obsidian, rellenos con su color (`styles.css`): Acción ■ verde, Acción adicional ▲ naranja, Reacción ◆ morado,
 * Acción legendaria ★ amarillo y Acción de guarida ⬢ rojo.
 */
const ACTION_ICONS: Record<string, string> = {
	actions: "square",
	bonus_actions: "triangle",
	reactions: "diamond",
	legendary_actions: "star",
	lair_actions: "hexagon",
};

/** Todas las habilidades: tabla de cuatro columnas, de arriba abajo. */
function renderAllSkills(grid: HTMLElement, skills: LabelValue[], columns: 1 | 2): void {
	// En dos columnas, la primera mitad a la izquierda y la otra a la derecha; en una (`allColumns: 1`), una debajo de otra.
	const half = Math.ceil(skills.length / columns);
	for (let h = 0; h < columns; h++) {
		grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.skillHeader") });
		grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.mod") });
	}
	for (let i = 0; i < half; i++)
		for (const s of columns === 1 ? [skills[i]] : [skills[i], skills[i + half]]) {
			grid.createDiv({ text: s?.label ?? "" });
			grid.createDiv({ text: s?.value ?? "" });
		}
}

/**
 * Una entrada: su Markdown y, detrás del nombre (el primer `strong`/`em` del primer párrafo), sus
 * casillas. El nombre lleva la clase `strakes-stat-entry-name` («Nombres de entrada» de «Apariencia», 2026-12-06). Los bloques de conjuros añaden la CD, las listas (con sus casillas) y el texto final.
 * Plegable (`fold`, 1.9.3): el nombre con sus casillas, en el `summary`, y lo demás dentro.
 */
async function renderEntry(
	el: HTMLElement,
	e: LayoutEntry,
	markdown: (el: HTMLElement, text: string) => Promise<void>,
	onUse: ((ref: UseRef, used: number) => void) | undefined,
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
	icon?: HTMLElement,
	fold?: Fold,
): Promise<void> {
	const details = fold && e.collapsible && e.name ? el.createEl("details", { cls: "strakes-stat-entry-fold" }) : null;
	const summary = details?.createEl("summary");
	if (details && summary) fold?.(details, summary, e);
	const body = (summary ?? el).createDiv();
	const inside = details ?? el;
	const inner = details && e.body ? details.createDiv() : null;
	const heading = details ? `***${e.name}***` : e.markdown;
	if (heading) await markdown(body, heading);
	else body.remove();
	// La recuperación debajo del nombre (1.10, paso 6), en una línea: tras el párrafo del nombre o, plegada, dentro.
	let recoveryLine: HTMLElement | null = null;
	if (e.recovery?.length) {
		const line = (details ?? body).createDiv({ cls: "strakes-stat-recovery", text: e.recovery.join(" · ") });
		const nameP = body.querySelector("p");
		if (details) inner?.before(line);
		else if (nameP) nameP.after(line);
		recoveryLine = line;
	}
	// Los datos en línea (1.10, paso 7c; «Datos destacados: En línea»): «Formas 6 · Ataque +7», con la etiqueta en «Etiquetas»
	// y el valor en «Valores»; tras el nombre y la recuperación, antes de los contadores; plegada, dentro; sin nombre, lo primero.
	if (e.inlineHighlights && e.highlights?.length) {
		const line = (details ?? body).createDiv("strakes-stat-datums");
		e.highlights.forEach((h, i) => {
			if (i) line.appendText(" · ");
			if (h.label) line.createSpan({ cls: "strakes-stat-key", text: h.label });
			if (h.label && h.value) line.appendText(" ");
			if (h.value) line.createSpan({ cls: "strakes-stat-as-value", text: h.value });
		});
		const nameP = e.name !== undefined ? body.querySelector("p") : null;
		if (details) inner?.before(line);
		else if (recoveryLine) recoveryLine.after(line);
		else if (nameP) nameP.after(line);
		else body.prepend(line);
		recoveryLine = line;
	}
	// Los contadores con nombre (1.10, paso 7; maqueta 5.2), encima del texto (pedido al probar el paso), uno por línea con
	// su nombre (estilo «Contador») y sus casillas, y la recuperación (la de todos, debajo; o la de cada uno, debajo de él):
	// tras el nombre y la recuperación; plegada, dentro, antes del texto; sin nombre (en tarjeta), lo primero.
	if (e.counters?.length) {
		const line = (details ?? body).createDiv("strakes-stat-counters");
		for (const c of e.counters) {
			const item = line.createDiv("strakes-stat-counter");
			item.createSpan({ cls: "strakes-stat-counter-name", text: c.name });
			if (c.boxes) item.appendChild(renderBoxes(c.boxes, onUse));
			if (c.recovery?.length) line.createDiv({ cls: "strakes-stat-recovery", text: c.recovery.join(" · ") });
		}
		if (e.countersRecovery?.length) line.createDiv({ cls: "strakes-stat-recovery", text: e.countersRecovery.join(" · ") });
		const nameP = e.name !== undefined ? body.querySelector("p") : null;
		if (details) inner?.before(line);
		else if (recoveryLine) recoveryLine.after(line);
		else if (nameP) nameP.after(line);
		else body.prepend(line);
	}
	if (inner) await markdown(inner, e.body);
	// Detrás del nombre (el primer `strong`/`em` del primer párrafo): las casillas y, si se da, el icono de acción.
	const extras = [e.boxes ? renderBoxes(e.boxes, onUse) : null, icon ?? null].filter((x): x is HTMLElement => x !== null);
	const first = body.querySelector("p")?.firstElementChild;
	const title = first && (first.tagName === "STRONG" || first.tagName === "EM") ? first : null;
	// Solo si la entrada tiene nombre (sin él, el texto puede empezar por una negrita suya).
	if (title && e.name !== undefined) title.addClass("strakes-stat-entry-name");
	if (extras.length) {
		if (title) title.after(...extras);
		else body.prepend(...extras);
	}
	// El origen (1.10, paso 6), a la derecha de la primera línea (flota; si no cabe, baja).
	if (e.origin) (body.querySelector("p") ?? body).prepend(originSpan(e.origin));
	// Las opciones de clase (1.10, paso 8), detrás del texto; plegada, dentro.
	if (e.options) await renderOptions(inside, e, e.options, markdown, onUse, fold);
	if (!e.spell) return;
	if (e.spell.stats) {
		const stats = mark(inside.createDiv("strakes-stat-top strakes-stat-spell-stats"), `${e.target}:stats`);
		for (const s of e.spell.stats) {
			const cell = stats.createDiv("strakes-stat-top-cell");
			cell.createSpan({ cls: "strakes-stat-key", text: s.label });
			cell.appendText(` ${s.value}`);
		}
	}
	for (const line of e.spell.lines) {
		const row = mark(inside.createDiv("strakes-stat-spell-line"), line.target);
		row.createEl("strong", { text: `${line.label}:` });
		if (line.boxes) row.appendChild(renderBoxes(line.boxes, onUse));
		row.appendText(" ");
		line.spells.forEach((s, i) => {
			if (i) row.appendText(", ");
			// Con su marca de conjuro, `linkify` lo convierte al final en un enlace con la ficha del conjuro (1.8, paso 6).
			row.createEl("em", { text: s.link ?? s.name });
			// La nota, en texto normal, como en los libros («*Invisibilidad* (solo sobre sí mismo)»). Sus marcas
			// de enlace las convierte `linkify` al final.
			if (s.note) row.appendText(s.note);
			if (s.boxes) row.appendChild(renderBoxes(s.boxes, onUse));
		});
	}
	if (e.spell.footer) await markdown(mark(inside.createDiv(), `${e.target}:footer`), e.spell.footer);
}

/** Markdown de una sola línea (un nombre), sin el párrafo que pone `MarkdownRenderer`. */
async function inlineMarkdown(el: HTMLElement, text: string, markdown: (el: HTMLElement, text: string) => Promise<void>): Promise<void> {
	await markdown(el, text);
	const p = el.firstElementChild;
	if (el.childElementCount === 1 && p?.tagName === "P") p.replaceWith(...Array.from(p.childNodes));
}

/**
 * Las opciones de clase de una entrada (1.10, paso 8; maqueta 5.4), como dice la plantilla:
 * - **desplegadas**: el título con la cuenta («Maniobras (3/3)») y una línea por opción, «***Nombre.*** texto», con sus
 *   casillas tras el nombre;
 * - **plegadas**: el nombre con sus casillas y, al pulsarlo, su texto (como las entradas plegables; sin texto, solo el nombre);
 * - **solo los nombres**: «Maniobras: Ataque de Precisión, Riposte, Trampa.».
 * Las no elegidas (con «Todas»), en gris. Los nombres conservan sus marcas de enlace, que `linkify` convierte al final.
 */
async function renderOptions(
	host: HTMLElement,
	e: LayoutEntry,
	o: LayoutOptions,
	markdown: (el: HTMLElement, text: string) => Promise<void>,
	onUse: ((ref: UseRef, used: number) => void) | undefined,
	fold?: Fold,
): Promise<void> {
	const wrap = host.createDiv(`strakes-stat-options is-${o.look}`);
	const cls = (base: string, x: LayoutOption) => (x.chosen ? base : `${base} is-unchosen`);
	if (o.look === "names") {
		const line = wrap.createDiv("strakes-stat-options-line");
		line.createEl("strong", { cls: "strakes-stat-options-title", text: `${o.title}:` });
		line.appendText(" ");
		for (const [i, x] of o.items.entries()) {
			const name = line.createSpan(cls("strakes-stat-option-name", x));
			await inlineMarkdown(name, x.name, markdown);
			if (x.boxes) name.appendChild(renderBoxes(x.boxes, onUse));
			line.appendText(i < o.items.length - 1 ? ", " : ".");
		}
		return;
	}
	wrap.createDiv({ cls: "strakes-stat-options-title", text: o.title });
	for (const [i, x] of o.items.entries()) {
		const recovery = (parent: HTMLElement) => x.recovery?.length && parent.createDiv({ cls: "strakes-stat-recovery", text: x.recovery.join(" · ") });
		if (o.look === "folded" && (x.text || x.recovery?.length)) {
			const details = wrap.createEl("details", { cls: cls("strakes-stat-option", x) });
			const summary = details.createEl("summary");
			fold?.(details, summary, { target: `${e.target}:option:${i}`, name: x.name, collapsible: "closed", markdown: "", body: "" });
			const name = summary.createSpan("strakes-stat-option-name");
			await inlineMarkdown(name, x.name, markdown);
			if (x.boxes) summary.appendChild(renderBoxes(x.boxes, onUse));
			recovery(details);
			if (x.text) await markdown(details.createDiv(), x.text);
			continue;
		}
		const item = wrap.createDiv(cls("strakes-stat-option", x));
		// Con la recuperación debajo del nombre, el nombre solo en su línea; si no, el texto detrás de él.
		const own = o.look === "open" && !x.recovery?.length;
		await markdown(item, own && x.text ? `***${x.name}.*** ${x.text}` : `***${x.name}***`);
		const first = item.querySelector("p")?.firstElementChild;
		const title = first && (first.tagName === "STRONG" || first.tagName === "EM") ? first : null;
		if (title) title.addClass("strakes-stat-option-name");
		if (x.boxes) {
			const boxes = renderBoxes(x.boxes, onUse);
			if (title) title.after(boxes);
			else item.prepend(boxes);
		}
		recovery(item);
		if (!own && x.text && o.look === "open") await markdown(item.createDiv(), x.text);
	}
}

/**
 * La fila de «Datos en grande» de una tarjeta (1.10, paso 7c; maqueta 17.2): una celda por dato destacado y después los
 * usos de la entrada y los de sus contadores. Los usos siguen su estilo (pedido al probar el 7c: «Usos» de la plantilla o
 * «Mostrar como» de la fila):
 * - **en casillas**: una celda con las casillas en grande y debajo «Usos» o el nombre del contador (como en sus hojas
 *   impresas);
 * - **en contador**: «Usos» (el total) y «Usados» (lo gastado; en blanco con 0, para marcarlo a lápiz) o, si la plantilla
 *   cuenta lo que queda, «Restantes»; se cambian escribiendo, como el contador. En un contador, su nombre encima de las
 *   dos celdas.
 * El número, con el estilo «Texto grande»; la etiqueta debajo, con «Etiquetas de cuadro» (2026-12-14, como en sus hojas).
 * Los valores conservan sus marcas de enlace, que `linkify` convierte al final.
 */
function bigNumbers(host: HTMLElement, highlights: LabelValue[], boxes: Boxes | undefined, onUse?: (ref: UseRef, used: number) => void, counters: LayoutCounter[] = []): void {
	const row = host.createDiv("strakes-stat-bignums");
	const cell = (label: string, parent: HTMLElement = row): HTMLElement => {
		const c = parent.createDiv("strakes-stat-bignum");
		const value = c.createDiv("strakes-stat-bignum-value strakes-stat-as-large");
		c.createDiv({ cls: "strakes-stat-bignum-label strakes-stat-as-boxLabel", text: label });
		return value;
	};
	/**
	 * Lo gastado (`countUsed`; en blanco con 0) o lo que queda, que se cambia escribiendo, como el contador. Se guarda
	 * siempre lo gastado.
	 */
	const countInput = (parent: HTMLElement, b: Boxes, label: string) => {
		const used = b.countUsed === true;
		const input = parent.createEl("input", {
			type: "number",
			cls: "strakes-stat-bignum-input",
			attr: { min: "0", max: String(b.total), "aria-label": label },
		});
		const show = (spent: number) => (used ? (spent ? String(spent) : "") : String(b.total - spent));
		input.value = show(b.used);
		if (!onUse) input.disabled = true;
		// En Live Preview se paran el clic y las teclas, para no entrar a editar el bloque (como en el contador).
		for (const type of ["mousedown", "click", "keydown"]) input.addEventListener(type, (ev) => ev.stopPropagation());
		input.addEventListener("change", () => {
			const n = Math.min(b.total, Math.max(0, Math.round(Number(input.value)) || 0));
			const spent = used ? n : b.total - n;
			input.value = show(spent);
			onUse?.(b.ref, spent);
		});
	};
	/** Los usos de una fila con su estilo; `name`, el del contador (sin él, los de la entrada). */
	const uses = (b: Boxes, name?: string) => {
		const plain = name?.replace(/\{@\w+\s+([^|}]*)[^}]*\}/g, "$1");
		if (!b.counter) {
			const value = cell(name ?? TC("statblock.usesCell"));
			value.addClass("is-boxes");
			value.appendChild(renderBoxes(b, onUse));
			return;
		}
		const parent = name === undefined ? row : row.createDiv("strakes-stat-bignum-group");
		if (name !== undefined) parent.createDiv({ cls: "strakes-stat-bignum-group-label strakes-stat-as-boxLabel", text: name });
		const cells = name === undefined ? row : parent.createDiv("strakes-stat-bignum-group-cells");
		cell(TC("statblock.usesCell"), cells).appendText(String(b.total));
		const label = TC(b.countUsed ? "statblock.usedLabel" : "statblock.leftCell");
		countInput(cell(label, cells), b, plain ? `${plain}: ${label}` : label);
	};
	for (const h of highlights) cell(h.label).appendText(h.value);
	if (boxes) uses(boxes);
	for (const c of counters) if (c.boxes) uses(c.boxes, c.bare.name);
}

/** El origen de una entrada (1.10, paso 6; maqueta 4.4): en pequeño y en gris. */
function originSpan(text: string): HTMLElement {
	return createSpan({ cls: "strakes-stat-origin", text });
}

/**
 * Casillas: marcar la n.ª deja gastadas las n primeras; desmarcarla, las anteriores. Se actualizan al
 * momento y `onUse` guarda (la nota cambia y el statblock se vuelve a dibujar). En Live Preview se para
 * el clic, para no entrar a editar el bloque.
 */
function renderBoxes(boxes: Boxes, onUse?: (ref: UseRef, used: number) => void): HTMLElement {
	if (boxes.counter) return renderCount(boxes, onUse);
	const span = createSpan("strakes-stat-boxes");
	const inputs: HTMLInputElement[] = [];
	for (let i = 0; i < boxes.total; i++) {
		const cb = span.createEl("input", { type: "checkbox", cls: "strakes-stat-box" });
		cb.checked = i < boxes.used;
		if (boxes.lairFrom !== undefined && i >= boxes.lairFrom) {
			cb.addClass("is-lair");
			cb.setAttr("aria-label", T("statblock.lairOnly"));
		}
		if (boxes.recharge) cb.setAttr("aria-label", T("statblock.rechargeSpent"));
		if (!onUse) cb.disabled = true;
		cb.addEventListener("mousedown", (ev) => ev.stopPropagation());
		cb.addEventListener("click", (ev) => {
			ev.stopPropagation();
			const used = cb.checked ? i + 1 : i;
			inputs.forEach((x, j) => (x.checked = j < used));
			onUse?.(boxes.ref, used);
		});
		inputs.push(cb);
	}
	return span;
}

/**
 * Un contador en vez de casillas (1.10, paso 7; maqueta 5.3): «[ 3 ] / 5», lo que queda, o, con `countUsed`, «[ 2 ] de
 * 5 usados», con el estilo «Texto» detrás del número (2026-12-14: la palabra delante, junto al nombre de la entrada,
 * parecía parte de él). Se cambia escribiendo; se guarda lo gastado, como con las casillas. En Live Preview se paran el
 * clic y las teclas, para no entrar a editar el bloque.
 */
function renderCount(boxes: Boxes, onUse?: (ref: UseRef, used: number) => void): HTMLElement {
	const span = createSpan("strakes-stat-boxes strakes-stat-count");
	const used = boxes.countUsed === true;
	const left = span.createEl("input", {
		type: "number",
		cls: "strakes-stat-count-input",
		attr: { min: "0", max: String(boxes.total), "aria-label": T(used ? "statblock.usedLabel" : "statblock.usesLeft") },
	});
	left.value = String(used ? boxes.used : boxes.total - boxes.used);
	if (!onUse) left.disabled = true;
	for (const type of ["mousedown", "click", "keydown"]) left.addEventListener(type, (ev) => ev.stopPropagation());
	left.addEventListener("change", () => {
		const n = Math.min(boxes.total, Math.max(0, Math.round(Number(left.value)) || 0));
		left.value = String(n);
		onUse?.(boxes.ref, used ? n : boxes.total - n);
	});
	if (used) span.createSpan({ cls: "strakes-stat-as-text", text: TC("statblock.usedOfTotal", { count: boxes.total }) });
	else span.appendText(` / ${boxes.total}`);
	return span;
}
