import { App, Component, MarkdownRenderer, setIcon } from "obsidian";
import { T, TC } from "../i18n";
import { Statblock } from "./data";
import { Boxes, LabelValue, LayoutEntry, LayoutSection, StatblockLayout } from "./layout";
import { Block, PropertyBlock, SectionBlock } from "./template";
import { appearanceCss } from "./appearance";
import { UseRef } from "./uses";

/** Columnas de un statblock: las suyas (`columns`) o las de su plantilla. */
export function statblockColumns(sb: Statblock, templateColumns: 1 | 2): 1 | 2 {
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
 * (`.strakes-stat-rule`, un div con borde), textos fijos (`strakes-stat-text`), plegables (`details.strakes-stat-collapsible`), tamaño
 * del título (`is-h1`…`is-h6`), etiquetas y títulos propios y la tabla de características sin puntuaciones.
 *
 * Los textos de rasgos y acciones (Markdown) se dibujan con `MarkdownRenderer`, con `component` como dueño.
 */
export async function renderStatblock(
	app: App,
	parent: HTMLElement,
	layout: StatblockLayout,
	sourcePath: string,
	component: Component,
	columns: 1 | 2,
	/** Al marcar o desmarcar una casilla: cuántas quedan gastadas. Sin él, las casillas no se pueden tocar (vista previa del formulario). */
	onUse?: (ref: UseRef, used: number) => void,
	/**
	 * Vista previa del formulario: cada parte lleva `data-sb-target` con el campo del formulario al que
	 * lleva un clic (ver `StatblockEditorView.focusTarget`).
	 */
	targets = false,
	/** Convierte las marcas de enlace del statblock (líneas, entradas…) en enlaces (paso 6; `links/linkify.ts`). */
	linkify?: (el: HTMLElement) => void,
): Promise<HTMLElement> {
	const wrap = parent.createDiv("strakes-stat-wrap");
	const sb = wrap.createDiv({ cls: `strakes-statblock is-cols-${columns}` });
	// La apariencia de la plantilla (1.6, paso 3): variables de CSS y clases; sin ella, nada (el HTML de antes).
	const look = appearanceCss(layout.appearance);
	for (const c of look.classes) sb.addClass(c);
	if (Object.keys(look.props).length) sb.setCssProps(look.props);
	const markdown = (el: HTMLElement, text: string) => MarkdownRenderer.render(app, text, el, sourcePath, component);
	const mark = (el: HTMLElement, target: string | undefined) => {
		if (targets && target) el.setAttr("data-sb-target", target);
		return el;
	};
	const pair = (el: HTMLElement, lv: LabelValue) => {
		mark(el, lv.field);
		el.createSpan({ cls: "strakes-stat-key", text: lv.label });
		el.appendText(` ${lv.value}`);
	};
	/**
	 * Una propiedad con su estilo (paso 4): `line`, «**CA** 17»; `box`, la etiqueta pequeña encima y el valor en un
	 * cuadro (`align: "end"`: ocupa lo que queda de la fila, a la derecha); `corner`, solo el valor, grande, al final de
	 * su fila. Devuelve el elemento.
	 */
	const property = (host: HTMLElement, b: PropertyBlock, v: LabelValue): HTMLElement => {
		if (b.style === "box") {
			const el = mark(host.createDiv(b.align === "end" ? "strakes-stat-boxed is-end" : "strakes-stat-boxed"), v.field);
			el.createDiv({ cls: "strakes-stat-boxed-label", text: v.label });
			// Con partes (paso 4b), lo principal en el cuadro y lo de detrás debajo, pequeño: «17» y «armadura natural».
			el.createDiv({ cls: "strakes-stat-boxed-value", text: v.parts?.main ?? v.value });
			if (v.parts?.sub) el.createDiv({ cls: "strakes-stat-boxed-sub", text: v.parts.sub });
			return el;
		}
		if (b.style === "corner") return mark(host.createDiv({ cls: "strakes-stat-corner", text: v.parts?.main ?? v.value }), v.field);
		const el = host.createDiv("strakes-stat-line");
		pair(el, v);
		return el;
	};
	/** El valor de un bloque «propiedad», con su etiqueta propia si la tiene. */
	const propValue = (b: Block): LabelValue | null => {
		if (b.type !== "property") return null;
		const v = layout.values[b.field];
		return v && b.label ? { ...v, label: b.label } : (v ?? null);
	};
	// Un div y no un hr: algunos temas adornan los hr (ITS, con un símbolo en medio). Ver `styles.css`.
	const rule = (parentEl: HTMLElement) => parentEl.createDiv("strakes-stat-rule");

	const renders: Promise<void>[] = [];
	const section = (parentEl: HTMLElement, s: LayoutSection, b?: SectionBlock) => {
		const sec = parentEl.createDiv("strakes-stat-section");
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
		for (const e of s.entries) {
			if (b?.cards) card(sec, e, s.key, s.title);
			else renders.push(renderEntry(mark(sec.createDiv("strakes-stat-entry"), e.target), e, markdown, onUse, mark));
		}
	};
	/** El icono de acción de una sección (paso 4), al final de `title` y centrado con su texto, si la plantilla los muestra. */
	const actionIcon = (title: HTMLElement, key: string, label: string) => {
		const icon = layout.appearance?.icons ? ACTION_ICONS[key] : undefined;
		if (!icon) return;
		const span = createSpan({ cls: `strakes-stat-icon is-${key.replace(/_/g, "-")}`, attr: { "aria-label": label } });
		setIcon(span, icon);
		title.addClass("has-icon");
		title.appendChild(span);
	};
	/**
	 * Una entrada como tarjeta (paso 4b): su nombre arriba, con sus casillas y el icono de su sección, y el texto debajo
	 * (con las listas de conjuros, si es un bloque de conjuros).
	 */
	const card = (parentEl: HTMLElement, e: LayoutEntry, key: string, sectionTitle: string) => {
		const el = mark(parentEl.createDiv("strakes-stat-card"), e.target);
		if (e.name || e.boxes) {
			const head = el.createDiv({ cls: "strakes-stat-card-title", text: e.name ?? "" });
			if (e.boxes) head.appendChild(renderBoxes(e.boxes, onUse));
			actionIcon(head, key, sectionTitle);
		}
		if (e.body || e.spell) renders.push(renderEntry(el.createDiv("strakes-stat-entry"), { target: e.target, markdown: e.body, body: e.body, ...(e.spell ? { spell: e.spell } : {}) }, markdown, onUse, mark));
	};

	/**
	 * Una rejilla: sus casillas por filas de `columns`; una fila sin nada no se dibuja, y una casilla vacía de una fila
	 * con algo se queda (para no mover la otra). Con una columna, la casilla ocupa todo el ancho.
	 */
	const grid = (host: () => HTMLElement, g: Extract<Block, { type: "grid" }>) => {
		const columns = Math.max(1, g.columns);
		const cells = g.blocks.map(propValue);
		const rows: (LabelValue | null)[][] = [];
		for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
		const shown = rows.filter((r) => r.some(Boolean));
		if (!shown.length) return;
		const top = host().createDiv("strakes-stat-top");
		for (const row of shown)
			for (const c of row) {
				const cell = top.createDiv(columns === 1 ? "strakes-stat-top-cell is-wide" : "strakes-stat-top-cell");
				if (c) pair(cell, c);
			}
	};
	/**
	 * La última capa de grupo abierta: un grupo del mismo tipo que va justo detrás, sin nada dibujado entre medias,
	 * sigue en ella (como cuando las partes seguidas de la cabecera o de las líneas iban juntas, antes de las plantillas).
	 */
	let open: { parent: HTMLElement; together: boolean; el: HTMLElement } | null = null;
	/**
	 * Un grupo: su capa se crea con lo primero que se dibuja (un grupo sin nada no deja capa). La tabla de todas las
	 * habilidades va suelta, fuera de la capa de las líneas, y lo de después sigue en una capa nueva.
	 */
	const group = (parentEl: HTMLElement, g: Extract<Block, { type: "group" }>) => {
		const together = !!g.keepTogether;
		const host = () => {
			if (open?.parent !== parentEl || open.together !== together) open = { parent: parentEl, together, el: parentEl.createDiv(together ? "strakes-stat-head" : "strakes-stat-lines") };
			return open.el;
		};
		for (const b of g.blocks) {
			if (b.type === "property" && b.field === "skills" && layout.allSkills?.length) {
				open = null;
				renderAllSkills(mark(parentEl.createDiv("strakes-stat-all-skills"), "skills"), layout.allSkills);
				if (b.lineAfter) rule(parentEl);
			} else if (b.type === "section" || b.type === "collapsible") block(parentEl, b);
			else block(host, b);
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
				const rowHost = () => (row ??= host().createDiv("strakes-stat-inline"));
				for (const x of b.blocks) block(rowHost, x);
				return;
			}
			case "title": {
				const size = b.size !== undefined && b.size !== 2 && b.size >= 1 && b.size <= 6 ? ` is-h${Math.round(b.size)}` : "";
				mark(host().createDiv({ cls: `strakes-stat-name${size}`, text: layout.name }), "name");
				return;
			}
			case "subtitle":
				if (layout.subtitle) mark(host().createDiv({ cls: "strakes-stat-subtitle", text: layout.subtitle }), "subtitle");
				return;
			case "abilities":
				if (layout.abilities) renderAbilities(host(), layout.abilities, b.saves !== false, b.scores !== false, b.style ?? "table", mark);
				return;
			case "property": {
				const v = propValue(b);
				if (!v) return;
				const el = host();
				property(el, b, v);
				if (b.lineAfter) rule(el);
				return;
			}
			case "line":
				rule(host());
				return;
			case "text":
				if (b.text.trim()) renders.push(markdown(host().createDiv("strakes-stat-text"), b.text));
				return;
			case "section": {
				const sec = layout.sections.find((x) => x.key === b.field);
				if (!sec) return;
				open = null;
				const el = host();
				section(el, sec, b);
				if (b.lineAfter) rule(el);
				return;
			}
			case "collapsible": {
				open = null;
				const details = host().createEl("details", { cls: "strakes-stat-collapsible" });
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
				if (b.card) card(host(), p.entry, p.section, p.sectionTitle);
				else renders.push(renderEntry(mark(host().createDiv("strakes-stat-entry"), p.entry.target), p.entry, markdown, onUse, mark));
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
		else if (b.type === "line" || b.type === "text") {
			open = null;
			block(sb, b);
		} else group(sb, { type: "group", blocks: [b] });
	}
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
	style: "table" | "boxes" | "2014",
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
): void {
	if (style === "2014") {
		// Como en 2014 (paso 4c): la abreviatura y debajo «10 (+0)»; sin puntuación, solo el modificador.
		const grid = parent.createDiv("strakes-stat-abilities is-2014");
		for (const a of abilities) mark(grid.createDiv({ cls: "strakes-stat-ability-label", text: a.label }), `ability:${a.ability}`);
		for (const a of abilities) mark(grid.createDiv({ text: scores ? `${a.score} (${a.mod})` : a.mod }), `ability:${a.ability}`);
		return;
	}
	if (style === "boxes") {
		// En cuadros (paso 4, la tarjeta): cada característica en su columna, con la abreviatura encima y los valores en
		// cuadros, sin la columna de «Mod» y «Salv.».
		const grid = parent.createDiv("strakes-stat-abilities is-boxes");
		const row = (text: (a: (typeof abilities)[number]) => string, cls: string) => {
			for (const a of abilities) mark(grid.createDiv({ cls, text: text(a) }), `ability:${a.ability}`);
		};
		row((a) => a.label, "strakes-stat-ability-label");
		if (scores) row((a) => a.score, "strakes-stat-boxed-value");
		row((a) => a.mod, "strakes-stat-boxed-value");
		if (saves) row((a) => a.save, "strakes-stat-boxed-value");
		return;
	}
	const grid = parent.createDiv("strakes-stat-abilities");
	const cell = (a: (typeof abilities)[number], o: { cls?: string; text: string }) => mark(grid.createDiv(o), `ability:${a.ability}`);
	for (const a of abilities) cell(a, { cls: "strakes-stat-ability-label", text: a.label });
	grid.createDiv();
	if (scores) {
		for (const a of abilities) cell(a, { cls: "strakes-stat-ability-score", text: a.score });
		grid.createDiv();
	}
	for (const a of abilities) cell(a, { text: a.mod });
	grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.mod") });
	if (!saves) return;
	for (const a of abilities) cell(a, { text: a.save });
	grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.save") });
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
function renderAllSkills(grid: HTMLElement, skills: LabelValue[]): void {
	const half = Math.ceil(skills.length / 2);
	for (let h = 0; h < 2; h++) {
		grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.skillHeader") });
		grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.mod") });
	}
	for (let i = 0; i < half; i++)
		for (const s of [skills[i], skills[i + half]]) {
			grid.createDiv({ text: s?.label ?? "" });
			grid.createDiv({ text: s?.value ?? "" });
		}
}

/**
 * Una entrada: su Markdown y, detrás del nombre (el primer `strong`/`em` del primer párrafo), sus
 * casillas. Los bloques de conjuros añaden la CD, las listas (con sus casillas) y el texto final.
 */
async function renderEntry(
	el: HTMLElement,
	e: LayoutEntry,
	markdown: (el: HTMLElement, text: string) => Promise<void>,
	onUse: ((ref: UseRef, used: number) => void) | undefined,
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
): Promise<void> {
	const body = el.createDiv();
	await markdown(body, e.markdown);
	if (e.boxes) {
		const title = body.querySelector("p")?.firstElementChild;
		const boxes = renderBoxes(e.boxes, onUse);
		if (title && (title.tagName === "STRONG" || title.tagName === "EM")) title.after(boxes);
		else body.prepend(boxes);
	}
	if (!e.spell) return;
	if (e.spell.stats) {
		const stats = mark(el.createDiv("strakes-stat-top strakes-stat-spell-stats"), `${e.target}:stats`);
		for (const s of e.spell.stats) {
			const cell = stats.createDiv("strakes-stat-top-cell");
			cell.createSpan({ cls: "strakes-stat-key", text: s.label });
			cell.appendText(` ${s.value}`);
		}
	}
	for (const line of e.spell.lines) {
		const row = mark(el.createDiv("strakes-stat-spell-line"), line.target);
		row.createEl("strong", { text: `${line.label}:` });
		if (line.boxes) row.appendChild(renderBoxes(line.boxes, onUse));
		row.appendText(" ");
		line.spells.forEach((s, i) => {
			if (i) row.appendText(", ");
			row.createEl("em", { text: s.name });
			// La nota, en texto normal, como en los libros («*Invisibilidad* (solo sobre sí mismo)»). Sus marcas
			// de enlace las convierte `linkify` al final.
			if (s.note) row.appendText(s.note);
			if (s.boxes) row.appendChild(renderBoxes(s.boxes, onUse));
		});
	}
	if (e.spell.footer) await markdown(mark(el.createDiv(), `${e.target}:footer`), e.spell.footer);
}

/**
 * Casillas: marcar la n.ª deja gastadas las n primeras; desmarcarla, las anteriores. Se actualizan al
 * momento y `onUse` guarda (la nota cambia y el statblock se vuelve a dibujar). En Live Preview se para
 * el clic, para no entrar a editar el bloque.
 */
function renderBoxes(boxes: Boxes, onUse?: (ref: UseRef, used: number) => void): HTMLElement {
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
