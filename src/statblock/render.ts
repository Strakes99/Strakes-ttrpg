import { App, Component, getLinkpath, HoverParent, Keymap, MarkdownRenderer, Menu, setIcon } from "obsidian";
import { contentLanguage, T, TC, TranslationKey } from "../i18n";
import type { MarkRef } from "./prepare";
import { damageClass, DamagePiece, markColor, markDamageWords, textBefore } from "./damageColors";

/** Los campos con tipos de daño (1.10, paso 10a): en las inmunidades, las dos juntas (2024) o solo las de daño (2014). */
const DAMAGE_FIELDS = new Set(["vulnerabilities", "resistances", "immunities"]);
import { OptionsDataRow, Statblock } from "./data";
import type { Adv } from "./compute";
import { AbilityBox, Boxes, LabelValue, plainLinks, plainTags, TableRow, LayoutEntry, LayoutOption, LayoutOptions, LayoutSection, limitTypes, rangeWithArea, SpellCount, SpellLine, SpellRowData, StatblockLayout, WeaponTableRow } from "./layout";
import { pinTitles } from "./pinTitles";
import { AbilitySkillsBlock, bigDataShape, Block, CellShape, CardLook, CellColumn, cellItems, weaponNoteItems, WEAPON_TABLE_COLUMNS, SPELL_COLUMN_ORDER, drawnWidths, Columns, gridCells, gridTrack, hasRowStyle, isCheck, LINE_BLOCKS, PropertyBlock, RangeLook, isOriginSection, SectionBlock, SPELL_TABLE_COLUMNS, SpellListLook, SpellTableBlock, TABLE_RANGE, WeaponTableBlock } from "./template";
import { appearanceCss } from "./appearance";
import { dimToHtml } from "./highlight";
import { UseRef } from "./uses";
import { addFoldIcons } from "../ui/fold";
import { notify } from "../ui/notify";
import { linkMenuOf, markBrokenNoteLinks, openWhere } from "../links/noteLinks";

/** Prepara una entrada plegable (1.9.3): abierta o cerrada, y que se recuerde. */
type Fold = (details: HTMLDetailsElement, summary: HTMLElement, e: LayoutEntry) => void;
/** Preparar un conjuro o elegir una opción desde la hoja (1.10, paso 9a): `on`, si queda preparado o elegido. */
type OnMark = (ref: MarkRef, on: boolean) => void;
/** Cambiar los PG actuales o temporales desde la hoja (1.10, paso 12a); null, vacíos. */
type OnHp = (key: "hp" | "tempHp", n: number | null) => void;
/**
 * Lo plegable que se ha abierto o cerrado a mano, por nota: marcar una casilla o preparar un conjuro vuelve a dibujar el
 * statblock, y sin esto se cerraría. Lo comparten todas las vistas (nota, fichas flotantes, tracker y vistas previas; 1.10,
 * paso 11c.3b, V13). Desde el 2026-12-14 (pedido al probar el 9a; antes, hasta cerrar Obsidian), al cerrar la nota (o
 * la ficha) o cambiar a otra, `forgetFolds` lo olvida y todo vuelve a como dicen la entrada o la plantilla (abierto o cerrado por defecto). Con
 * el modo de la entrada o del bloque en la clave: al cambiarlo, se empieza de cero.
 */
const foldStates = new Map<string, Map<string, boolean>>();

/** Trozos de daño o de curación, cada uno con su color y lo que dice al pasar el ratón. */
function damagePieces(el: HTMLElement, pieces: DamagePiece[]): void {
	for (const p of pieces) {
		if (p.damage || p.title) el.createSpan({ ...(p.damage ? { cls: damageClass(p.damage) } : {}), text: p.text, ...(p.title ? { attr: { "aria-label": p.title } } : {}) });
		else el.appendText(p.text);
	}
}

/** Olvida lo plegado a mano de las notas que no están en `open` (las que se ven en algún sitio: `forgetClosedFolds`). */
export function forgetFolds(open: ReadonlySet<string>): void {
	for (const path of [...foldStates.keys()]) if (!open.has(path)) foldStates.delete(path);
}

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
	/**
	 * Preparar conjuros y elegir opciones de clase desde la hoja (1.10, paso 9a, al probarlo), con clic derecho. Solo la hoja
	 * de la nota lo da: lo guarda en sus propiedades (`prepare.ts`).
	 */
	onMark?: OnMark,
	/** Con él, un clic en los PG actuales o temporales los cambia. */
	onHp?: OnHp,
): Promise<HTMLElement> {
	const wrap = parent.createDiv("strakes-stat-wrap");
	const sb = wrap.createDiv({ cls: `strakes-statblock is-cols-${columns}` });
	// En las vistas previas (del formulario y del editor de plantillas), un clic lleva a su campo, a su bloque o a su estilo
	// (S19): los enlaces del equipo (W10 revisada) y los nombres de opción con ficha (A3; `linkify.ts`) no lo paran.
	const preview = targets || onBlock !== undefined;
	if (preview) sb.setAttr("data-sb-preview", "true");
	// La apariencia de la plantilla (1.6, paso 3): variables de CSS y clases; sin ella, nada (el HTML de antes).
	const look = appearanceCss(layout.appearance);
	/** Los valores de las vulnerabilidades, resistencias e inmunidades, para marcar sus tipos de daño al final. */
	const damageLines: HTMLElement[] = [];
	for (const c of look.classes) sb.addClass(c);
	if (Object.keys(look.props).length) sb.setCssProps(look.props);
	statblockLooks.set(sb, look);
	// Lo resaltado a mano (`==texto==`, 1.9.3), como los dados de los ataques: con el «Resaltado» de la plantilla. Lo atenuado
	// (`--texto--`, 1.10), con su «Atenuado» (`highlight.ts`).
	const markdown = async (el: HTMLElement, text: string) => {
		await MarkdownRenderer.render(app, dimToHtml(text), el, sourcePath, component);
		for (const m of Array.from(el.querySelectorAll("mark"))) {
			// Con el color del tipo de daño que nombre, si nombra uno (1.10, paso 10a; maqueta 13.5), o de la curación o los
			// PG temporales (con el texto de delante, por si el verbo va fuera: «recupera ==2d8 PG==»).
			const damage = markColor(m.textContent ?? "", textBefore(m));
			const span = createSpan(damage ? `strakes-stat-hl ${damageClass(damage)}` : "strakes-stat-hl");
			span.append(...Array.from(m.childNodes));
			m.replaceWith(span);
		}
	};
	/** Abierto o cerrado como se dejó a mano (mientras la nota sigue abierta) o, si no, `byDefault`. */
	const remember = (details: HTMLDetailsElement, summary: HTMLElement, key: string, byDefault: boolean) => {
		let states = foldStates.get(sourcePath);
		details.open = states?.get(key) ?? byDefault;
		// Antes de plegarse o desplegarse: lo contrario de lo que hay.
		summary.addEventListener("click", () => {
			if (!states) foldStates.set(sourcePath, (states = new Map<string, boolean>()));
			states.set(key, !details.open);
		});
	};
	/** Una entrada plegable (1.9.3): como se dejó o, si no se ha tocado, como dice la entrada. */
	const fold: Fold = (details, summary, e) => {
		remember(details, summary, [e.target, e.name, e.collapsible].join("|"), e.collapsible === "open");
		// En Live Preview, que el clic pliegue sin entrar a editar el bloque. En las vistas previas, sigue hasta ellas.
		if (!targets && !onBlock) for (const ev of ["mousedown", "click"] as const) summary.addEventListener(ev, (x) => x.stopPropagation());
	};
	/** Lo que dibuja el bloque que lleva líneas (T6, 11c.3j2): sus elementos, para poner las líneas antes y después. */
	let lining: { b: Block; els: HTMLElement[] } | null = null;
	const tag = (el: HTMLElement, b: Block) => {
		// «Ancho completo» (1.10, paso 6b): ocupa todas las columnas.
		if (b.fullWidth) el.addClass("is-full-width");
		onBlock?.(el, b);
		if (lining?.b === b) lining.els.push(el);
		return el;
	};
	const mark = (el: HTMLElement, target: string | undefined) => {
		if (targets && target) el.setAttr("data-sb-target", target);
		return el;
	};
	/** Para la vista previa de las notas enlazadas (`hover-link`), que guarda en él su ventana. */
	const hoverParent: HoverParent = { hoverPopover: null };
	/**
	 * Un texto con los enlaces de Obsidian («[[Poción de curación]] (3)», el equipo; 1.10, paso 11c.7d, maqueta del 11c.7, §7)
	 * como enlaces que abren su nota (Ctrl/Cmd+clic, en otra pestaña) y la muestran con el ratón encima, como en Obsidian.
	 */
	const withNoteLinks = (el: HTMLElement, text: string) => {
		let at = 0;
		for (const m of text.matchAll(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g)) {
			el.appendText(text.slice(at, m.index));
			at = m.index + m[0].length;
			const target = m[1].trim();
			const a = el.createEl("a", { cls: "internal-link strakes-note-link", text: plainLinks(m[0]), href: target, attr: { "data-href": target } });
			if (!app.metadataCache?.getFirstLinkpathDest(getLinkpath(target), sourcePath)) a.addClass("is-unresolved");
			// En Live Preview, que el clic no entre a editar el bloque.
			a.addEventListener("mousedown", (e) => e.stopPropagation());
			a.addEventListener("click", (e) => {
				e.preventDefault();
				// En una vista previa, el clic sigue hasta ella (a su campo, a su bloque o a su estilo; W10 de la revisión del 11d,
				// revisada en la final del 11c); Ctrl/Cmd+clic abre la nota en otra pestaña.
				if (preview && !Keymap.isModEvent(e)) return;
				e.stopPropagation();
				void app.workspace.openLinkText(target, sourcePath, openWhere(app, a, e));
			});
			a.addEventListener("mouseover", (e) => app.workspace.trigger("hover-link", { event: e, source: "preview", hoverParent, targetEl: a, linktext: target, sourcePath }));
		}
		el.appendText(text.slice(at));
	};
	/** Lo que se dibuja de forma asíncrona (el Markdown): se espera a todo antes de los enlaces y los colores. */
	const renders: Promise<void>[] = [];
	/** Un texto con formato de una línea, en su propio `span` (guarda el sitio mientras se dibuja). */
	const formattedText = (el: HTMLElement, text: string) => void renders.push(inlineMarkdown(el.createSpan(), text, markdown));
	/** El texto de un valor, con sus enlaces de nota y, si su final lleva formato (1.11, punto 5.15), con él. */
	const valueText = (el: HTMLElement, v: LabelValue, text: string) => {
		if (!v.markdown || !text.endsWith(v.markdown)) return withNoteLinks(el, text);
		withNoteLinks(el, text.slice(0, -v.markdown.length));
		formattedText(el, v.markdown);
	};
	/**
	 * La letra de la ventaja o la desventaja de un valor (la Iniciativa), delante del número, con la pieza de las tablas
	 * (1.10, paso 11c.8c, W7): «V +2 (12)», con «Ventaja» al pasar el ratón.
	 */
	const advBefore = (el: HTMLElement, v: LabelValue) => {
		if (!v.adv) return;
		advLetter(el, v.adv);
		el.appendText(" ");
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
		advBefore(el, v);
		if (sp && b?.field === "components" && b.withCircles) {
			sp.components.forEach((c, i) => {
				el.appendText(i ? ` ${c.letter} ` : `${c.letter} `);
				flagMark(el, c.on);
			});
			if (!main && v.parts?.sub) el.appendText(` (${v.parts.sub})`);
		} else if (v.pieces) {
			// Texto y casillas (1.10, paso 4: dados de golpe, inspiración, salvaciones contra la muerte).
			for (const p of v.pieces) {
				// Un trozo de daño o curación (los conjuros, paso 10a), con su color.
				if ("text" in p) damagePieces(el, [p]);
				else if ("columns" in p) {
					// Las salvaciones contra la muerte en columnas (1.10, paso 12a): «E» y «F», con su nombre al pasar el ratón.
					const cols = el.createSpan(b?.large ? "strakes-stat-save-columns strakes-stat-as-value" : "strakes-stat-save-columns");
					for (const c of p.columns) {
						const col = cols.createSpan("strakes-stat-slot-column");
						col.createSpan({ cls: "strakes-stat-as-boxLabel", text: c.label, attr: { "aria-label": c.name } });
						col.appendChild(renderBoxes(c.boxes, onUse));
					}
				} else el.appendChild(renderBoxes(p.boxes, onUse));
			}
		} else valueText(el, v, main ? (v.parts?.main ?? v.value) : v.value);
		if (v.field && DAMAGE_FIELDS.has(v.field)) damageLines.push(el);
		if (sp?.castIcon && b?.field === "castingTime" && b.withIcon) {
			// Un espacio entre el texto y el icono (pedido del desarrollador el 2026-12-06).
			el.appendText(" ");
			const icon = el.createSpan({ cls: `strakes-stat-icon is-${sp.castIcon.key.replace(/_/g, "-")}`, attr: { "aria-label": sp.castIcon.label } });
			setIcon(icon, ACTION_ICONS[sp.castIcon.key]);
		}
	};
	/** El símbolo de un material que un canalizador mágico no sustituye (1.11, punto 5.20); al pasar el ratón, cuál es. */
	const gem = (el: HTMLElement, text: string) => setIcon(el.createSpan({ cls: "strakes-stat-icon is-required", attr: { "aria-label": TC("statblock.spellTable.requires", { text }) } }), "gem");
	/** El mismo símbolo detrás de Componentes o de Materiales, con su opción (`withRequired`). */
	const requiredIcon = (el: HTMLElement, b: PropertyBlock | undefined) => {
		const text = layout.spell?.required;
		if (!b?.withRequired || !text || (b.field !== "components" && b.field !== "materials")) return;
		el.appendText(" ");
		gem(el, text);
	};
	/** ¿Va el texto secundario tal cual detrás del valor, «17 (armadura natural)», con su misma letra? */
	const plainSub = (b: PropertyBlock | undefined, v: LabelValue) => !v.parts?.sub || (b?.subAt !== "below" && !b?.subDim && !b?.large);
	/**
	 * El valor en `el` y, si va al lado, su texto secundario entre paréntesis (1.10, paso 12a): atenuado o con la letra de los
	 * valores, sin crecer con «Texto grande». `main`: cómo se escribe lo principal, si no es con `fillValue`.
	 */
	const fillWithSub = (el: HTMLElement, b: PropertyBlock | undefined, v: LabelValue, main = () => fillValue(el, b, v, true)) => {
		if (v.hp?.columns) return hpColumns(el, b, v, v.hp);
		if (v.hp?.short) return hpShort(el, b, v, v.hp, v.hp.short.temp, main);
		fillMain(el, b, v, main);
		requiredIcon(el, b);
		if (!v.hp) return;
		// «44 (8d8 + 8) · Actuales 31 · Temporales ____» (1.10, paso 12a); con «Texto grande», solo crecen los números.
		for (const [key, label, value] of [["hp", v.hp.labels.current, v.hp.current], ["tempHp", v.hp.labels.temp, v.hp.temp]] as const) {
			const sep = b?.large ? el.createSpan({ cls: "strakes-stat-as-value" }) : el;
			sep.appendText(" · ");
			const part = el.createSpan("strakes-stat-hp-part");
			if (b?.large) part.createSpan({ cls: "strakes-stat-as-value", text: label });
			else part.appendText(label);
			part.appendText(" ");
			hpValue(part, key, label, value, onHp);
		}
	};
	/**
	 * Los PG abreviados (1.10, paso 12b): «31 / 44 (8d8 + 8) · Temp. 5». Sin temporales, nada; donde se pueden cambiar, un «+»
	 * atenuado para ponerlos (con su nombre, la línea se partía).
	 */
	const hpShort = (el: HTMLElement, b: PropertyBlock | undefined, v: LabelValue, hp: NonNullable<LabelValue["hp"]>, name: string, main: () => void) => {
		hpValue(el, "hp", hp.labels.current, hp.current, onHp);
		el.appendText(" / ");
		fillMain(el, b, v, main);
		if (!hp.temp && !onHp) return;
		const small = b?.large ? " strakes-stat-as-value" : "";
		el.appendText(" ");
		const part = el.createSpan(`strakes-stat-hp-part${small}${hp.temp ? "" : " is-add"}`);
		if (hp.temp) part.appendText(`· ${name} `);
		hpValue(part, "tempHp", hp.labels.temp, hp.temp || "+", onHp);
	};
	/** Los PG en columnas (1.10, paso 12a): actuales, temporales y máximos, cada uno con su nombre encima. */
	const hpColumns = (el: HTMLElement, b: PropertyBlock | undefined, v: LabelValue, hp: NonNullable<LabelValue["hp"]>) => {
		const cols = el.createSpan(b?.large ? "strakes-stat-hp-columns strakes-stat-as-value" : "strakes-stat-hp-columns");
		const column = (label: string) => {
			const col = cols.createSpan("strakes-stat-slot-column");
			col.createSpan({ cls: "strakes-stat-as-boxLabel", text: label });
			// «Texto grande», solo en el número: los nombres miden según lo que los contiene.
			return col.createSpan(b?.large ? "strakes-stat-as-large" : undefined);
		};
		hpValue(column(hp.labels.current), "hp", hp.labels.current, hp.current, onHp);
		hpValue(column(hp.labels.temp), "tempHp", hp.labels.temp, hp.temp, onHp);
		const max = column(hp.labels.max);
		fillMain(max, b, v, () => fillValue(max, b, v, true));
	};
	/** Lo principal del valor y, si va al lado, su texto secundario. */
	const fillMain = (el: HTMLElement, b: PropertyBlock | undefined, v: LabelValue, main: () => void) => {
		if (plainSub(b, v)) return v.parts?.sub ? fillValue(el, b, v) : main();
		main();
		if (b?.subAt === "below") return;
		el.appendText(" ");
		withNoteLinks(el.createSpan({ cls: b?.subDim ? "strakes-stat-as-recovery" : "strakes-stat-as-value" }), `(${v.parts?.sub ?? ""})`);
	};
	/** El texto secundario debajo; en cuadro, a la altura de lo que lleva dentro. */
	const subBelow = (host: HTMLElement, b: PropertyBlock | undefined, v: LabelValue) => {
		if (!v.parts?.sub || b?.subAt !== "below") return;
		const cls = b.subDim ? (b.inBox ? "strakes-stat-boxed-sub" : "strakes-stat-large-sub") : `strakes-stat-as-value strakes-stat-sub${b.inBox ? " is-padded" : ""}`;
		withNoteLinks(host.createDiv({ cls }), v.parts.sub);
	};
	/** «**CA** 17». En un grupo con las etiquetas en columna (1.8, paso 2), el valor en su propio span, para su columna. */
	const pair = (el: HTMLElement, lv: LabelValue, column = false, b?: PropertyBlock) => {
		mark(el, lv.field);
		el.createSpan({ cls: "strakes-stat-key", text: lv.label });
		const value = column ? el.createSpan({ cls: "strakes-stat-value" }) : el;
		if (!column) el.appendText(" ");
		fillWithSub(value, b, lv);
		subBelow(value, b, lv);
	};
	/** Las clases de una propiedad con su alineación: centrada o a la derecha (a la izquierda, ninguna). */
	const aligned = (cls: string, b: PropertyBlock) => (b.align ? `${cls} is-${b.align}` : cls);
	/**
	 * Una propiedad con su estilo (paso 4): `line`, «**CA** 17»; `box`, la etiqueta pequeña encima y el valor en un
	 * cuadro (`align: "end"`: ocupa lo que queda de la fila, a la derecha); `large`, el valor grande y el texto de detrás
	 * debajo, pequeño (`align: "end"`: al final de la fila). Devuelve el elemento.
	 */
	const property = (host: HTMLElement, b: PropertyBlock, v: LabelValue): HTMLElement => {
		// «Fila, con su marca» (1.10, paso 11c.7c; maqueta del 11c.7, §5): la Iniciativa como una fila de las tablas,
		// «○ V +2 Iniciativa».
		if (b.style === "row" && hasRowStyle(b.field) && layout.initiativeRow) {
			const r = layout.initiativeRow;
			const el = mark(host.createDiv(aligned("strakes-stat-ability-row strakes-stat-row-style", b)), v.field);
			el.createSpan({ cls: "strakes-stat-mark-symbol is-prof", text: PROF_MARKS[r.prof] });
			if (r.adv) advLetter(el, r.adv);
			el.createSpan({ cls: "strakes-stat-ability-value", text: r.value });
			el.createSpan({ text: v.label });
			return el;
		}
		if (isCheck(b)) {
			// «Casilla» (1.8, paso 4b): la letra arriba, con el estilo de las etiquetas de cuadro, y el círculo debajo.
			const el = mark(host.createDiv(aligned("strakes-stat-check", b)), v.field);
			el.createDiv({ cls: "strakes-stat-boxed-label", text: v.label });
			flagMark(el, flagOf(b.field)?.on === true);
			return el;
		}
		const shape = shapeName(b);
		if (shape === "box") {
			const el = mark(host.createDiv(aligned("strakes-stat-boxed", b)), v.field);
			el.createDiv({ cls: "strakes-stat-boxed-label", text: v.label });
			fillWithSub(el.createDiv({ cls: "strakes-stat-boxed-value" }), b, v);
			subBelow(el, b, v);
			return el;
		}
		// Las demás combinaciones de etiqueta, texto grande y cuadro (1.10, paso 12a), con la pieza de las celdas de la fila de
		// datos.
		if (shape === "other") {
			const el = mark(host.createDiv(aligned("strakes-stat-cell", b)), v.field);
			const value = bigCell(el, b, v.label);
			if (b.inBox && !b.large) value.addClass("strakes-stat-as-value");
			if (v.pieces?.some((p) => !("text" in p))) value.addClass("is-boxes");
			fillWithSub(value, b, v);
			subBelow(el, b, v);
			return el;
		}
		// «Solo valor» (2026-12-04): el valor sin etiqueta, con el estilo de los valores (`detail: false` le quita lo de detrás).
		if (shape === "value") {
			const el = mark(host.createDiv({ cls: aligned("strakes-stat-line is-value", b) }), v.field);
			fillWithSub(el, b, v);
			subBelow(el, b, v);
			return el;
		}
		if (shape === "large") {
			const el = mark(host.createDiv({ cls: aligned("strakes-stat-large", b) }), v.field);
			// Con los enlaces de nota (paso 11c.7d; visto al revisar las rejillas, 2026-12-22).
			fillWithSub(el, b, v, () => {
				if (v.pieces) return fillValue(el, b, v, true);
				advBefore(el, v);
				valueText(el, v, v.parts?.main ?? v.value);
			});
			subBelow(el, b, v);
			return el;
		}
		// En campos (1.10, paso 11c.7d; las clases, maqueta del 11c.7, §9): la etiqueta en la primera fila y cada celda en su
		// columna, «**Clases** Luchador **Nivel** 3 **Subclase** Maestro de Batalla», con las demás clases debajo, alineadas.
		if (v.grid) {
			const grid = v.grid;
			const cols = Math.max(...grid.map((r) => r.length));
			/** Las filas en `el`; con `label`, la etiqueta en la primera columna de la primera fila. */
			const rows = (el: HTMLElement, label: boolean) => {
				el.setCssProps({ "--strakes-fields-cols": String(label ? cols + 1 : cols) });
				grid.forEach((r, i) => {
					if (label) el.createSpan({ cls: "strakes-stat-key", text: i ? "" : v.label });
					for (let c = 0; c < cols; c++) {
						const cell = el.createSpan("strakes-stat-field-cell");
						const x = r[c];
						if (!x?.value) continue;
						if (x.label) {
							cell.createSpan({ cls: "strakes-stat-key", text: x.label });
							cell.appendText(" ");
						}
						withNoteLinks(cell, x.value);
					}
				});
			};
			// En un grupo con «Etiquetas en columna» (visto al revisar las rejillas, 2026-12-22): la etiqueta en la columna de
			// las etiquetas y los campos, en su rejilla, en la de los valores.
			if (open?.column === true && open.el === host) {
				const el = mark(host.createDiv(aligned("strakes-stat-line", b)), v.field);
				el.createSpan({ cls: "strakes-stat-key", text: v.label });
				rows(el.createSpan("strakes-stat-value strakes-stat-fields"), false);
				return el;
			}
			const el = mark(host.createDiv(aligned("strakes-stat-line strakes-stat-fields", b)), v.field);
			rows(el, true);
			return el;
		}
		// `align: "end"` (2026-12-04): a la derecha, suelta o al final de su fila.
		const el = host.createDiv(aligned("strakes-stat-line", b));
		pair(el, v, open?.column === true && open.el === host, b);
		return el;
	};
	/** Ritual o Concentración de un conjuro, para la «Casilla» (paso 4b). */
	const flagOf = (field: string) => (field === "ritual" || field === "concentration" ? layout.spell?.flags[field] : undefined);
	/** El valor de un bloque «propiedad», con su etiqueta propia si la tiene. */
	const propValue = (b: Block): LabelValue | null => {
		if (b.type !== "property") return null;
		// Una «Casilla» (paso 4b) sale también si el conjuro no es ritual o de concentración: con el círculo vacío.
		if (isCheck(b)) {
			const flag = flagOf(b.field);
			return flag ? { label: b.label || flag.label, value: "", field: b.field } : null;
		}
		// Con las opciones de este bloque, también si el campo sale más veces (1.10, paso 11c.3i2, C1).
		let v = layout.valueOf ? layout.valueOf(b) : layout.values[b.field];
		if (!v) return null;
		// Sin el texto de detrás (`detail: false`): solo lo principal («17», no «17 (armadura natural)»).
		if (v.grid) {
			const fields = classFields(v, v.grid);
			if (!fields && b.hideEmpty !== false) return null;
			v = fields ?? { label: v.grid[0]?.[0]?.label ?? v.label, field: v.field, value: b.ifMissing || "—" };
		}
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
				// Con los enlaces de nota (paso 11c.7d; visto al revisar las rejillas, 2026-12-22).
				advBefore(span, x.v);
				valueText(span, x.v, x.v.value);
			}
		}
	};
	// Un div y no un hr: algunos temas adornan los hr (ITS, con un símbolo en medio). Ver `styles.css`.
	const rule = (parentEl: HTMLElement) => parentEl.createDiv("strakes-stat-rule");

	/** Cuántos bloques «Plegable» de la plantilla van dibujados (para su clave en `remember`). */
	let collapsibles = 0;
	/** Cuántas «Tablas de conjuros» van dibujadas (para la clave de sus niveles plegados). */
	let spellTables = 0;
	/**
	 * «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4): una tabla por nivel bajo su título (con `fold`, plegable), con las
	 * columnas que el bloque no oculta y las filas alternas sombreadas. La columna P, solo si hay algo preparado que mostrar (un
	 * PJ): ● preparado (en los trucos, conocido), ○ sin preparar y ★ siempre preparado; en la hoja de la nota, al pulsarla, se
	 * prepara o se quita. Un conjuro sin nota, con su nombre y «—» en lo demás.
	 */
	/**
	 * Lo común de las tablas de datos (conjuros, 1.10, paso 11a; armas, paso 11b): el contenedor con el «Título» del bloque
	 * encima, con «Títulos de sección» (vacío, el de por defecto, `def`; sin él con `showTitle: false`; paso 11c.3i3a, T1), y cada tabla con su cabecera (`full`: el nombre entero de una
	 * columna abreviada, en `aria-label`) y el estilo de las tablas de Obsidian (`.strakes-stat-data-table`).
	 */
	const tableWrap = (parentEl: HTMLElement, cls: string, b: Block & { title?: string; showTitle?: boolean }, def: string, counts?: TitleCount[]) => {
		const wrap = tag(parentEl.createDiv(cls), b);
		if (b.showTitle !== false) withCounts(wrap.createDiv({ cls: "strakes-stat-section-title", text: b.title?.trim() || def }), counts);
		return wrap;
	};
	const dataTable = (parentEl: HTMLElement, cls: string, target: string | undefined, columns: { key: string; label: string; full?: string }[], widths?: Map<string, number>) => {
		const table = mark(parentEl.createEl("table", { cls: `strakes-stat-data-table ${cls}` }), target);
		const head = table.createEl("thead").createEl("tr");
		for (const c of columns) {
			const th = head.createEl("th", { cls: `is-${c.key}`, text: c.label });
			if (c.full) th.setAttr("aria-label", c.full);
			// «Anchos de columna» (1.11, paso 4c): su parte de lo que dejan las de un símbolo.
			const width = widths?.get(c.key);
			if (width !== undefined) {
				th.addClass("has-width");
				th.setCssProps({ "--sb-col-width": `${width}%` });
			}
		}
		return table.createEl("tbody");
	};
	/**
	 * «Tabla de armas» (1.10, paso 11b; maqueta 15.3): las filas de sus clases (las armas siempre; los demás ataques y los
	 * trucos, con sus opciones), con Arma, Ataque, Daño, Notas y, si alguna fila la tiene, Maestría, menos las que quite la plantilla (`hide`). Cada fila lleva al campo
	 * de su entrada (o del nivel del truco) en el formulario.
	 */
	const weaponTable = (parentEl: HTMLElement, b: WeaponTableBlock) => {
		/**
		 * Maestría (paso 11b, al probarlo; desde el 11c.3h2, las del ataque): en un PJ, ● preparada u ○ sin preparar, con el
		 * nombre en gris; pulsarla la prepara o la quita en la nota (sin `onMark`, en vistas previas y fichas flotantes, no se
		 * pulsa). En una criatura, sin símbolo. Sin maestría, «—».
		 */
		const masteryCell = (td: HTMLElement, r: (typeof rows)[number]) => {
			const m = r.mastery;
			if (!m) {
				td.setText("—");
				return;
			}
			if (m.on === undefined) {
				td.setText(m.link);
				return;
			}
			// ○ / ● delante (1.10, paso 11c.3c, D1; antes, una casilla), y sin marcar, en gris.
			markSymbol(td, m.on ? "on" : "off", onMark ? TC(m.on ? "statblock.masteryUnmark" : "statblock.masteryMark") : TC(m.on ? "statblock.state.mastery" : "statblock.state.noMastery"), onMark && (() => onMark(m.ref, !m.on)));
			td.createSpan(m.on ? { text: m.link } : { cls: "strakes-stat-mastery-off", text: m.link });
		};
		const inNote = (layout.weaponTable ?? []).filter((r) => (r.kind !== "cantrip" && b.attacks !== false) || (r.kind === "cantrip" && b.cantrips));
		// «Orden» (1.11, punto 5.10): alfabético, con los trucos detrás de los ataques o entre ellos.
		const cantrip = (r: WeaponTableRow) => r.kind === "cantrip";
		const rows = !b.order ? inNote : b.mixCantrips ? byName(inNote) : [...byName(inNote.filter((r) => !cantrip(r))), ...byName(inNote.filter(cantrip))];
		if (!rows.length) return;
		const withMastery = rows.some((r) => r.mastery);
		const shown = (c: (typeof WEAPON_TABLE_COLUMNS)[number]) => !b.hide?.includes(c) && (c !== "mastery" || withMastery);
		const keys = ["name" as const, ...WEAPON_TABLE_COLUMNS.filter(shown)];
		// El ancho libre es de las notas; sin ellas (paso 12b), del daño y, sin él, del nombre.
		const free = shown("notes") ? "" : shown("damage") ? " is-damage-free" : " is-name-free";
		const wrap = tableWrap(parentEl, "strakes-stat-weapon-tables", b, TC("statblock.weaponTable.title"));
		const body = dataTable(wrap, `strakes-stat-weapon-table${free}`, undefined, keys.map((key) => ({ key, label: TC(`statblock.weaponTable.col.${key}` as TranslationKey) })), drawnWidths(b, keys));
		for (const r of rows) {
			const tr = mark(body.createEl("tr"), r.target);
			for (const key of keys) {
				const td = tr.createEl("td", { cls: `is-${key}` });
				if (key === "name") td.setText(r.name);
				else if (key === "bonus") td.setText(r.bonus);
				else if (key === "damage") {
					if (r.damage.length) damagePieces(td, limitTypes(r.damage, b.maxTypes));
					else td.setText("—");
				} else if (key === "notes") {
					// Con sus marcas de enlace (las propiedades), que `linkify` convierte, y el Markdown del texto de la entrada. En el
					// orden del bloque, cada una siempre, solo si no ha salido nada antes o nunca (paso 11c.7a; las vacías no cuentan).
					const shown: string[] = [];
					for (const x of weaponNoteItems(b)) {
						if (x.show === "never" || (x.show === "fallback" && shown.length)) continue;
						const n = r.notes.find((y) => y.key === x.key);
						if (n) shown.push(n.text);
					}
					const notes = shown.join("; ");
					if (notes) renders.push(inlineMarkdown(td, notes, markdown));
				} else masteryCell(td, r);
			}
		}
	};
	type Pieces = DamagePiece[];
	/**
	 * Lo que sale en una columna con datos que se eligen (paso 11c.3i3d): cada dato, en el orden de la tabla, siempre, solo si
	 * no ha salido nada antes o nunca; los vacíos no cuentan.
	 */
	const cell = (b: SpellTableBlock, c: CellColumn, d: SpellRowData): Pieces[] => {
		const text = (t: string): Pieces => (t ? [{ text: t }] : []);
		const of: Record<string, () => Pieces> = {
			// Completos, «Fuerza», «Ataque» (paso 11c.3i3d, pedido al probarlo).
			save: () => (d.save && d.saveSuccess && b.saveHalf ? [{ text: `${d.save} ` }, { text: `(${d.saveSuccess})`, markdown: true }] : text(d.save)),
			attack: () => text(d.attack ? TC("statblock.spellTable.attack") : ""),
			damage: () => limitTypes(d.damage, b.maxTypes),
			healing: () => d.healing,
			conditions: () => text(d.conditions),
			// Con formato (1.11, punto 5.15).
			short: () => (d.short ? [{ text: d.short, markdown: true }] : []),
		};
		const out: Pieces[] = [];
		for (const x of cellItems(b, c)) {
			if (x.show === "never" || (x.show === "fallback" && out.length)) continue;
			const p = of[x.key]?.() ?? [];
			if (p.length) out.push(p);
		}
		return out;
	};
	const spellTable = (parentEl: HTMLElement, b: SpellTableBlock) => {
		const n = spellTables++;
		const all = (layout.spellTable ?? []).map((t) => (b.order ? { ...t, rows: byName(t.rows) } : t));
		const only = (unprepared: boolean) => all.map((t) => ({ ...t, rows: t.rows.filter((r) => (r.state === "unprepared") === unprepared) })).filter((t) => t.rows.length);
		const main = b.preparedOnly ? only(false) : all.filter((t) => t.rows.length);
		// «Conjuros sin preparar: Aparte» (paso 12a): las mismas tablas, en un desplegable cerrado al final.
		const rest = b.preparedOnly === "folded" ? only(true) : [];
		const levels = [...main, ...rest];
		if (!levels.length) return;
		const hide = new Set(b.hide ?? []);
		const withP = levels.some((t) => t.rows.some((r) => r.state));
		const columns = SPELL_TABLE_COLUMNS.filter((c) => !hide.has(c) && (c !== "prepared" || withP));
		// «Origen» (paso 11c.7e; maqueta del 11c.7, §8), si se enciende: detrás del nombre.
		// Solo si algún conjuro tiene origen, como la columna P (1.10, paso 11c.8a, W1): en una criatura no sale una columna de «—».
		const withOrigin = b.origin === true && levels.some((t) => t.rows.some((r) => r.origin));
		const order = SPELL_COLUMN_ORDER.filter((c) => c === "name" || (c === "origin" ? withOrigin : columns.includes(c)));
		const widths = drawnWidths(b, order);
		const none = "—";
		const range: RangeLook = { ...TABLE_RANGE, ...b.range };
		const dot = (on: boolean) => (on ? "●" : "");
		// Lo que se lleva preparado (1.11, punto 5.6): en el título del desplegable de los demás o, sin él, en el de la tabla.
		const counts = spellTitleCounts(layout.spellTableCounts ?? []);
		// «Título» (pedido al probarlo): como el de una sección; los niveles van por debajo.
		const wrap = tableWrap(parentEl, "strakes-stat-spell-tables", b, TC("statblock.spellTable.title"), b.preparedOnly ? undefined : counts);
		const draw = (host: HTMLElement, list: typeof levels, key: string) => {
			for (const t of list) {
				const details = b.fold ? host.createEl("details", { cls: "strakes-stat-spell-level" }) : null;
				const level = details ?? host.createDiv("strakes-stat-spell-level");
				// Cada nivel, con «Nombres de entrada», fijo (pedido al probarlo): un nivel menos que el título de su sección.
				const title = mark(level.createEl(details ? "summary" : "div", { cls: "strakes-stat-spell-level-title" }), t.target);
				title.createSpan({ cls: "strakes-stat-entry-name", text: t.label });
				if (details) {
					remember(details, title, `${key}:${t.level}:${b.fold}`, b.fold === "open");
					// En Live Preview, que el clic pliegue sin entrar a editar el bloque. En las vistas previas, sigue hasta ellas.
					if (!targets && !onBlock) for (const ev of ["mousedown", "click"] as const) title.addEventListener(ev, (x) => x.stopPropagation());
				}
				const body = dataTable(
					level,
					"strakes-stat-spell-table",
					t.target,
					order.map((c) => ({
						key: c,
						label: TC(`statblock.spellTable.col.${c}` as TranslationKey),
						...(c === "prepared" || c === "ritual" || c === "concentration" ? { full: TC(`statblock.spellTable.colFull.${c}` as TranslationKey) } : {}),
					})),
					widths,
				);
				for (const r of t.rows) {
					const tr = body.createEl("tr");
					const d = r.data;
					for (const c of order) {
						const td = tr.createEl("td", { cls: `is-${c}` });
						switch (c) {
							case "prepared": {
								if (!r.state) break;
								// Pulsar el símbolo (maqueta 6.4; desde el 11c.3c, un botón que se alcanza con el teclado) lo prepara o lo quita.
								const prep = r.prep;
								spellSymbol(td, r.state, prep && onMark ? { cantrip: prep.cantrip, run: () => onMark(prep.ref, r.state !== "prepared") } : undefined, true, t.level === 0);
								break;
							}
							case "name":
								// Con su marca de conjuro, `linkify` lo convierte al final en un enlace con la ficha del conjuro.
								td.setText(r.link ?? r.name);
								if (r.note) td.appendText(r.note);
								// Un material que un canalizador mágico no sustituye (1.11, punto 5.20).
								if (d?.required && b.required !== false) gem(td, d.required);
								break;
							case "origin":
								// Sin origen, «—» (J8).
								td.setText(r.origin || none);
								break;
							case "ritual":
								td.setText(d ? dot(d.ritual) : none);
								break;
							case "concentration":
								td.setText(d ? dot(d.concentration) : none);
								break;
							case "time":
								// Solo con los iconos de acción de la plantilla (11c.6, punto 1 de la lista del 11d).
								if (d?.icon && layout.appearance?.icons) setIcon(td.createSpan({ cls: `strakes-stat-icon is-${d.icon.key.replace(/_/g, "-")}`, attr: { "aria-label": d.icon.label } }), ACTION_ICONS[d.icon.key]);
								td.appendText(d?.time || none);
								break;
							case "range":
								// Con las opciones de su tabla (paso 11c.3i3d, pedido al probarlo).
								td.setText((d && rangeWithArea(d.rangeParts, range)) || none);
								break;
							case "save": {
								// La salvación y, si no hay, «Ataque» si es de ataque (con los datos de la tabla; paso 11c.3i3d), con «/».
								const shown = d ? cell(b, "save", d) : [];
								if (!shown.length) td.setText(none);
								// Puede partir después de cada «/» («Fuerza/Destreza»), para que la tabla quepa (tras probar el paso 11c.3d).
								for (const p of shown.flatMap((p, i) => (i ? [{ text: "/" }, ...p] : p))) {
									// «Si la supera», con su formato.
									if (p.markdown) {
										formattedText(td, p.text);
										continue;
									}
									const parts = p.text.split("/");
									parts.forEach((x, i) => {
										td.appendText(i < parts.length - 1 ? `${x}/` : x);
										if (i < parts.length - 1) td.createEl("wbr");
									});
								}
								break;
							}
							case "effect": {
								// Los datos de la tabla, en su orden, con comas (paso 11c.3i3d).
								const shown = d ? cell(b, "effect", d) : [];
								if (!shown.length) td.setText(none);
								else
									for (const p of shown.flatMap((p, i) => (i ? [{ text: ", " }, ...p] : p))) {
										if (p.markdown) formattedText(td, p.text);
										else damagePieces(td, [p]);
									}
								break;
							}
						}
					}
				}
			}
		};
		draw(wrap, main, `spellTable:${n}`);
		if (rest.length) {
			const count = rest.reduce((sum, t) => sum + t.rows.length, 0);
			draw(restFold(wrap, "strakes-stat-spell-rest", TC("statblock.unpreparedFold", { count }), `spellTable:${n}:rest`, fold, counts), rest, `spellTable:${n}:rest`);
		}
	};
	const section = (parentEl: HTMLElement, s: LayoutSection, b?: SectionBlock) => {
		const sec = parentEl.createDiv("strakes-stat-section");
		// «Entradas sueltas» (paso 6) se parte entre las columnas, como entradas seguidas; cada una lleva el icono de su tipo.
		const loose = s.key === "loose";
		if (loose) sec.addClass("is-loose");
		// Una de origen (paso 12a) mezcla tipos, como las sueltas: cada entrada, con el icono de su tipo.
		const mixed = loose || isOriginSection(s.key);
		// Pegar al pie (paso 4): el statblock pasa a columna flexible y la sección baja hasta el pie.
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
		// La introducción lleva a su entrada «Introducción» (1.10, paso 11c.3h).
		const introTarget = s.introTarget ?? `section:${s.key}`;
		// Sin título, sus casillas no se pierden (1.10, paso 11c.3i2, C7): al final de la introducción o, sin ella, en su línea,
		// «Usos de acción legendaria: ☐☐☐» (en otra sección, «Usos: ☐☐☐»; decidido el 2026-12-19).
		const tail = b?.showTitle === false ? s.boxes : undefined;
		if (s.intro) {
			const introEl = mark(sec.createDiv("strakes-stat-entry"), introTarget);
			renders.push(
				markdown(introEl, s.intro).then(() => {
					if (!tail) return;
					const paragraphs = introEl.querySelectorAll("p");
					const last = paragraphs[paragraphs.length - 1] ?? introEl;
					last.appendText(" ");
					last.appendChild(renderBoxes(tail, onUse));
				}),
			);
		} else if (tail) {
			const line = mark(sec.createDiv("strakes-stat-entry strakes-stat-intro-uses"), introTarget);
			line.createSpan({ cls: "strakes-stat-key", text: TC(s.key === "legendary_actions" ? "statblock.legendaryUsesLine" : "statblock.sectionUsesLine") });
			line.appendText(" ");
			line.appendChild(renderBoxes(tail, onUse));
		}
		// «Lanzamiento de conjuros» bajo el título de su sección sobra (1.9.3): solo su texto y sus listas.
		const bare = (e: LayoutEntry): LayoutEntry => {
			// En la de lanzamiento de conjuros, sin plegar: bajo su título, sus bloques no llevan nombre.
			if (b) e = withLook(e, b, s.key !== "spellcasting");
			// Solo bajo «Lanzamiento de conjuros»: en una de origen (paso 12a), con su nombre.
			if (!e.defaultName || b?.showTitle === false || s.key !== "spellcasting") return e;
			const { name: _name, ...rest } = e;
			return { ...rest, markdown: e.body };
		};
		for (const e of s.entries.map(bare)) {
			if (b?.cards) card(sec, e, mixed ? e.kind?.id : s.key, mixed ? e.kind?.title : s.title, b);
			else renders.push(renderEntry(mark(sec.createDiv("strakes-stat-entry"), e.target), e, markdown, onUse, mark, mixed && e.kind ? iconFor(e.kind.id, e.kind.title) : undefined, fold, onMark));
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
		// Cómo es cada celda (pedido al probar el 9b: como los estilos de las propiedades).
		const cellStyle = look.bigData ? bigDataShape(look.bigData) : {};
		const usesInRow = look.bigData && e.boxes && !e.boxes.recharge ? e.boxes : undefined;
		// Los contadores con usos (no solo una recarga), también en la fila: una celda cada uno (pedido al probar el 7c, opción A).
		const countersInRow = look.bigData ? (e.counters ?? []).filter((c) => c.boxes && !c.boxes.recharge) : [];
		const countersLeft = (e.counters ?? []).filter((c) => !countersInRow.includes(c));
		// Con el título centrado, el origen baja a la línea de la recuperación, a la derecha (pedido al probar el 7c).
		const originBelow = look.centerTitle === true && !!e.origin;
		if (e.name || e.boxes) {
			// Con los usos en la fila, el nombre sin su paréntesis de usos (lo dice la fila; al probar el 7c salía «(2 usos)»).
			const name = usesInRow && e.bare ? e.bare.name : (e.name ?? "");
			// El nombre, con «Nombres de entrada» (pedido al probar el 11a: antes, con parte de «Títulos de sección», sin su
			// tamaño, y quedaba al nivel del título de su sección): una tarjeta es una entrada.
			const head = el.createEl(details ? "summary" : "div", { cls: "strakes-stat-card-title" });
			head.createSpan({ cls: "strakes-stat-entry-name", text: name });
			if (details) fold(details, head, e);
			if (e.boxes && !usesInRow) head.appendChild(renderBoxes(e.boxes, onUse));
			if (key) actionIcon(head, key, sectionTitle ?? "");
			// El origen (1.10, paso 6), a la izquierda del icono.
			if (e.origin && !originBelow) {
				head.addClass("has-origin");
				head.appendChild(originSpan(e.origin));
			}
		}
		// Las opciones en la fila (paso 11c.7b; maqueta del 11c.7, §2): «En la fila de datos» de la entrada o, sin él, «Opciones
		// elegidas» de la plantilla; detrás de los datos destacados y antes de los usos (J3).
		const optionsRow = look.bigData && e.optionsData ? (e.optionsData.row ?? look.optionsData) : undefined;
		const optionsInRow = optionsRow && optionsRow !== "none" && e.optionsData ? { row: optionsRow, data: e.optionsData } : undefined;
		const pieces: BigPiece[] = [
			...highlights.map((h): BigPiece => ({ label: h.label, value: h.value, break: h.break })),
			...(optionsInRow ? optionsCells(optionsInRow.row, optionsInRow.data) : []),
			...(usesInRow ? [{ boxes: usesInRow }] : []),
			...countersInRow.map((c): BigPiece => ({ boxes: c.boxes!, name: c.bare.name, break: c.break })),
		];
		if (pieces.length) bigNumbers(el, pieces, onUse, cellStyle);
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
						// Con «Datos en grande», la tarjeta de lanzamiento de conjuros (1.10, paso 9b; maqueta 6.5).
						...(e.spell
							? {
									spell: look.bigData
										? {
												...e.spell,
												card: { ...(look.slotsLayout ? { slots: look.slotsLayout } : {}), ...(look.slotsLayout && look.slotsRecovery ? { recovery: look.slotsRecovery } : {}), ability: look.abilityLine !== false, ...(look.statsInRow ? { inRow: true } : {}), shape: cellStyle },
											}
										: e.spell,
								}
							: {}),
						...inline,
						...(countersLeft.length ? { counters: countersLeft } : {}),
						...(countersLeft.length && e.countersRecovery ? { countersRecovery: e.countersRecovery } : {}),
						// Con las opciones en la fila, su título va sin la cuenta («Maniobras», no «Maniobras (2/3)»).
						...(e.options ? { options: optionsInRow ? { ...e.options, title: optionsInRow.data.label } : e.options } : {}),
					},
					markdown,
					onUse,
					mark,
					undefined,
					// Para las opciones plegadas (1.10, paso 8); la tarjeta no pasa `collapsible`, así que ella no se pliega aquí.
					fold,
					onMark,
				),
			);
		return el;
	};

	/**
	 * Una rejilla: sus casillas por filas de `columns`; una fila sin nada no se dibuja, y una casilla vacía de una fila
	 * con algo se queda (para no mover la otra). Con una columna, la casilla ocupa todo el ancho. Desde el paso 11c.4,
	 * cualquier bloque (menos las líneas) es una casilla; un «Espacio», una vacía.
	 */
	const grid = (host: () => HTMLElement, g: Extract<Block, { type: "grid" }>) => {
		const columns = Math.max(1, g.columns);
		const gridBlocks = gridCells(g);
		if (!gridBlocks.length) return;
		// «Apilar con poco sitio» (paso 11c.4): la rejilla, dentro de un contenedor que mide su ancho (`styles.css`).
		const stack = g.stack === true && columns > 1;
		const outer = host().createDiv(stack ? `strakes-stat-top-stack is-stack-${columns}` : "strakes-stat-top");
		const top = stack ? outer.createDiv("strakes-stat-top") : outer;
		// Con otras columnas que las dos de siempre (2026-12-04: con 3 o más se dibujaba a dos y las casillas se corrían).
		if (columns > 2) top.setCssProps({ "--sb-grid-columns": String(columns) });
		// Una columna de solo Casillas (Ritual, Concentración; 2026-12-06, la Tarjeta) ocupa lo que su casilla: el resto
		// del ancho, para las otras (antes, un tercio cada una, y el Alcance se partía en dos líneas).
		// Una columna vacía no cuenta (revisión del paso 8: una rejilla de 2 con una sola propiedad la dejaba a todo el ancho).
		const checkColumn = (i: number) => {
			const col = gridBlocks.filter((_, j) => j % columns === i);
			return col.length > 0 && col.every(isCheck);
		};
		// «Anchos de columna» (2026-12-06): el peso de cada columna, el mismo en todas las notas; sin peso, como antes.
		const width = (i: number) => {
			const w = g.widths?.[i];
			return gridTrack(w ?? (checkColumn(i) ? "auto" : 1));
		};
		const indexes = Array.from({ length: columns }, (_, i) => i);
		if (columns > 1 && (g.widths?.length || indexes.some(checkColumn))) top.setCssProps({ "--sb-grid-template": indexes.map(width).join(" ") });
		// Las casillas se dibujan todas y después se quitan las filas sin nada: un bloque que no es una propiedad solo se
		// sabe si dibuja algo dibujándolo. Lo de dentro de una casilla no sigue en la capa de grupo de lo de fuera.
		const before = open;
		const rows: { cell: HTMLElement; drawn: boolean }[][] = [];
		gridBlocks.forEach((b, n) => {
			const i = n % columns;
			if (!i) rows.push([]);
			const cell = top.createDiv(columns === 1 ? "strakes-stat-top-cell is-wide" : "strakes-stat-top-cell");
			// «Líneas entre columnas» (2026-12-04): una raya delante de cada casilla que no empieza la fila.
			if (g.columnLines && i > 0) cell.addClass("has-line-before");
			rows[rows.length - 1].push({ cell, drawn: drawCell(cell, b) });
		});
		open = before;
		for (const row of rows) if (!row.some((c) => c.drawn)) for (const c of row) c.cell.remove();
		if (!rows.some((row) => row.some((c) => c.drawn))) {
			outer.remove();
			return;
		}
		tag(outer, g);
	};
	/** Lo de una casilla de rejilla; devuelve si dibujó algo. */
	const drawCell = (cell: HTMLElement, b: Block): boolean => {
		if (b.type === "space") return false;
		if (b.type !== "property" || allTable(b)) {
			// Un recuadro llena el alto de su casilla, como los de al lado; también un grupo que reparte su contenido (1.10, paso 12a).
			if (b.type === "group" && (b.boxed || b.vertical)) cell.addClass("is-filled");
			block(cell, b);
			return cell.hasChildNodes();
		}
		const v = propValue(b);
		if (!v) return false;
		// Con la letra de los valores (`styles.css`): las otras casillas, la suya (paso 11c.4).
		tag(cell, b).addClass("is-property");
		// «Línea después»: una línea solo bajo su casilla (su columna), al pie de la fila (2026-12-04).
		if (b.lineAfter) cell.addClass("has-line-after");
		// «Línea antes» (2026-12-06): igual, encima de su casilla.
		if (b.lineBefore) cell.addClass("has-rule-before");
		if (b.align) cell.addClass(`is-${b.align}`);
		// Con estilo de cuadro o de esquina, el de la propiedad (antes la rejilla lo ignoraba: lo vio el desarrollador
		// el 2026-12-04 con una copia de «D&D 2024»); en línea, como siempre.
		// En campos (las clases, paso 11c.7d), también: lo dibuja `property` (visto al probarlo: en una rejilla salía sin separar).
		if (b.style || shapeName(b) !== "line" || v.grid) property(cell, b, v);
		else pair(cell, v, false, b);
		return true;
	};
	/**
	 * La última capa de grupo abierta: un grupo del mismo tipo que va justo detrás, sin nada dibujado entre medias,
	 * sigue en ella (como cuando las partes seguidas de la cabecera o de las líneas iban juntas, antes de las plantillas).
	 */
	let open: { parent: HTMLElement; together: boolean; column: boolean; boxed: boolean; vertical: string; full: boolean; el: HTMLElement } | null = null;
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
		// «Contenido en vertical» (1.10, paso 12a): solo se nota en una casilla de rejilla, cuyo alto llena.
		const vertical = g.vertical ?? "";
		// «Ancho completo» (1.10, paso 6b): un bloque así va en su propia capa, y es la capa la que ocupa todo el ancho.
		const host = (full: boolean) => {
			if (open?.parent !== parentEl || open.together !== together || open.column !== column || open.boxed !== boxed || open.vertical !== vertical || open.full !== full) {
				const cls = `${together ? "strakes-stat-head" : "strakes-stat-lines"}${column ? " is-label-column" : ""}${boxed ? " is-boxed" : ""}${vertical ? ` is-vertical-${vertical}` : ""}${full ? " is-full-width" : ""}`;
				open = { parent: parentEl, together, column, boxed, vertical, full, el: tag(parentEl.createDiv(cls), g) };
			}
			return open.el;
		};
		// Un recuadro con una de esas tablas tiene su propio marco: dos seguidos, como en la hoja oficial de 2014, no se juntan.
		const ownFrame = boxed && g.blocks.some((b) => allTable(b));
		if (ownFrame) open = null;
		for (const b of g.blocks) {
			// La tabla, suelta; en un grupo «En recuadro», dentro de su marco (paso 12b: salía fuera).
			if (allTable(b)) {
				if (boxed) {
					drawAllTable(host(!!(g.fullWidth || b.fullWidth)), b as PropertyBlock);
					continue;
				}
				open = null;
				drawAllTable(parentEl, b as PropertyBlock);
			} else if (b.type === "section" || b.type === "collapsible" || b.type === "spellTable" || b.type === "weaponTable") block(parentEl, b);
			else block(() => host(!!(g.fullWidth || b.fullWidth)), b);
		}
		if (ownFrame) open = null;
	};
	/**
	 * La tabla de todas las habilidades o, desde el paso 11c.5, de todas las salvaciones (`all` en su propiedad), o null.
	 */
	const allTable = (b: Block) => {
		if (b.type !== "property" || !b.all) return null;
		if (b.field === "skills" && layout.allSkills?.length) return { rows: layout.allSkills, header: "statblock.skillHeader" as const, cls: "strakes-stat-all-skills" };
		if (b.field === "saves" && layout.allSaves?.length) return { rows: layout.allSaves, header: "statblock.saveFull" as const, cls: "strakes-stat-all-skills strakes-stat-all-saves" };
		return null;
	};
	/**
	 * Dibuja la tabla de `allTable` con sus líneas: suelta, en un grupo o en una casilla de rejilla (hasta el paso 11c.5, solo
	 * en un grupo: suelta no salía).
	 */
	const drawAllTable = (el: HTMLElement, b: PropertyBlock) => {
		const table = allTable(b);
		if (!table) return;
		if (b.lineBefore) rule(el);
		const cls = `${table.cls}${b.allColumns === 1 ? " is-one-col" : ""}${b.modFirst ? " is-mod-first" : ""}`;
		const at = b.labelAt === "above" || b.labelAt === "below" ? b.labelAt : undefined;
		// Con etiqueta (paso 12b), la tabla y su título, encima o debajo y donde diga la alineación.
		const outer = at ? tag(mark(el.createDiv("strakes-stat-all-table"), b.field), b) : el;
		const label = () => outer.createDiv({ cls: aligned("strakes-stat-all-label strakes-stat-as-boxLabel", b), text: b.label?.trim() || (layout.allLabels?.[b.field as "saves" | "skills"] ?? "") });
		if (at === "above") label();
		const grid = outer.createDiv(cls);
		if (!at) tag(mark(grid, b.field), b);
		renderAllTable(grid, table.rows, b.allColumns === 1 ? 1 : 2, TC(table.header), b.marks === true, b.modFirst === true);
		if (at === "below") label();
		if (b.lineAfter) rule(el);
	};
	/**
	 * Un bloque, dentro de `parentEl` (o de la capa de su grupo, que se crea al usarla). Las secciones y los plegables
	 * van siempre sueltos (fuera de la capa) y cierran la capa abierta.
	 */
	const block = (parentEl: HTMLElement | (() => HTMLElement), b: Block) => {
		// «Línea antes» y «Línea después» (T6, 11c.3j2): justo antes de lo primero que dibuja y justo después de lo último;
		// si no dibuja nada, ni ellas. La propiedad, la sección, la descripción y el nivel superior las ponen ellos.
		if ((b.lineBefore || b.lineAfter) && LINE_BLOCKS.includes(b.type) && !OWN_LINES.includes(b.type)) {
			const outer = lining;
			lining = { b, els: [] };
			try {
				drawBlock(parentEl, b);
				const els = lining.els.filter((el) => el.parentElement && !lining?.els.some((x) => x !== el && x.contains(el)));
				if (els.length && b.lineBefore) els[0].before(createDiv("strakes-stat-rule"));
				if (els.length && b.lineAfter) els[els.length - 1].after(createDiv("strakes-stat-rule"));
			} finally {
				lining = outer;
			}
		} else drawBlock(parentEl, b);
	};
	const drawBlock = (parentEl: HTMLElement | (() => HTMLElement), b: Block) => {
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
				if (layout.abilities) tag(renderAbilities(host(), layout.abilities, b.saves !== false, b.scores !== false, b.style ?? "table", b.rowLabels !== false, mark, b.fullNames === true, b.big === "score"), b);
				return;
			case "abilitySkills":
				if (layout.abilitySkills) tag(renderAbilitySkills(host(), layout.abilitySkills, b, mark), b);
				return;
			case "property": {
				if (allTable(b)) {
					drawAllTable(host(), b);
					return;
				}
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
				const found = layout.sections.find((x) => x.key === b.field);
				if (!found) return;
				// Una de origen (paso 12a): sus bloques de lanzamiento de conjuros, delante, si los incluye; sin nada, no se dibuja.
				const sec = b.spells && found.spells ? { ...found, entries: [...found.spells, ...found.entries] } : found;
				if (!sec.entries.length) return;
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
				const summary = details.createEl("summary", { cls: "strakes-stat-section-title", text: b.title });
				// Como se dejó (2026-12-14: antes, al marcar una casilla, volvía a como dice la plantilla). Su clave: su orden entre
				// los plegables de la plantilla y su título.
				remember(details, summary, `collapsible:${collapsibles++}:${b.title}:${b.collapsed ? "closed" : "open"}`, !b.collapsed);
				// En Live Preview, que el clic pliegue sin entrar a editar el bloque (como las casillas). En las vistas previas, sigue
				// hasta ellas (1.10, paso 11c.3b, V6).
				if (!targets && !onBlock) for (const ev of ["mousedown", "click"] as const) summary.addEventListener(ev, (e) => e.stopPropagation());
				for (const x of b.blocks) {
					if (x.type === "group" || x.type === "section" || x.type === "collapsible" || x.type === "spellTable" || x.type === "weaponTable") block(details, x);
					else group(details, { type: "group", blocks: [x] });
				}
				// En el formulario, su título lleva al campo de lo primero que tiene dentro: él no tiene uno suyo.
				mark(summary, details.querySelector("[data-sb-target]")?.getAttribute("data-sb-target") ?? undefined);
				open = null;
				return;
			}
			case "entry": {
				// La entrada que este bloque apartó de su sección (`layout.placed`); si no existe, nada.
				const p = layout.placed.find((x) => x.block === b);
				if (!p) return;
				// Fuera de su sección, el icono de su tipo (o de la sección) va detrás de su nombre (2026-12-04; en tarjeta, en su cabecera).
				const key = p.entry.kind?.id ?? p.section;
				const e = withLook(p.entry, b);
				if (b.card) tag(card(host(), e, key, p.sectionTitle, b), b);
				else renders.push(renderEntry(tag(mark(host().createDiv("strakes-stat-entry"), e.target), b), e, markdown, onUse, mark, iconFor(key, p.sectionTitle), fold, onMark));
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
			case "spellTable":
				open = null;
				spellTable(host(), b);
				return;
			case "weaponTable":
				open = null;
				weaponTable(host(), b);
				return;
			case "space":
				return;
		}
	};
	// Lo que va suelto fuera de un grupo (una plantilla hecha a mano): las propiedades, en su propia capa de líneas;
	// las secciones, los plegables, las líneas y los textos, sueltos.
	for (const b of layout.blocks) {
		if (b.type === "group" || b.type === "section" || b.type === "collapsible" || b.type === "spellTable" || b.type === "weaponTable") block(sb, b);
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
	// Una fila de datos seguida de otra (sus líneas y su margen).
	for (const next of Array.from(sb.querySelectorAll(".strakes-stat-bignums + .strakes-stat-bignums"))) next.previousElementSibling?.addClass("is-followed");
	// El triángulo de Obsidian en los plegables (B4, 11c.3j4), con todo ya dibujado (las opciones esperan a su Markdown).
	addFoldIcons(sb);
	pinTitles(app, sb, component);
	linkify?.(sb);
	markBrokenNoteLinks(app, sb, sourcePath);
	// Las palabras de los tipos de daño de las vulnerabilidades, resistencias e inmunidades (1.10, paso 10a; maqueta 13.4),
	// después de los enlaces: así las condiciones de las inmunidades quedan como están.
	for (const el of damageLines) markDamageWords(el);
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
	style: "table" | "2014" | "2024" | "cards",
	rowLabels: boolean,
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
	/** «Fuerza», «Destreza»… en lugar de «Fue», «Des»… (opción del bloque, 2026-12-07). */
	fullNames = false,
	/** «Dato principal: Puntuación» de la Ficha (paso 11c.5): la puntuación grande y el modificador en la pestaña. */
	bigScore = false,
): HTMLElement {
	const label = (a: (typeof abilities)[number]) => (fullNames ? a.name : a.label);
	if (style === "cards") {
		// «Ficha» (paso 11c.5, pedida el 2026-12-20): una ficha por característica, en una fila (con poco sitio, 3, 2 o 1 por
		// fila; `styles.css`): el nombre («Etiquetas de cuadro»), el modificador grande («Texto grande»), la salvación («Salv»
		// con «Etiquetas» y el número con «Valores») y la puntuación en una pestaña que asoma por debajo.
		const wrap = parent.createDiv("strakes-stat-abilities is-cards");
		const grid = wrap.createDiv("strakes-stat-ability-cards");
		for (const a of abilities) {
			const card = mark(grid.createDiv(scores ? "strakes-stat-ability-card is-boxed has-tab" : "strakes-stat-ability-card is-boxed"), `ability:${a.ability}`);
			card.createDiv({ cls: "strakes-stat-boxed-label", text: label(a) });
			const main = scores && bigScore;
			card.createDiv({ cls: "strakes-stat-large", text: main ? a.score : a.mod });
			// «Salv» con «Etiquetas» y el número con «Valores», como en las demás formas (1.10, paso 11c.8c, W2).
			if (saves) {
				const save = card.createDiv("strakes-stat-ability-card-save");
				save.createSpan({ cls: "strakes-stat-row-label", text: TC("statblock.save") });
				save.appendText(` ${a.save}`);
			}
			if (scores) card.createDiv({ cls: "strakes-stat-ability-card-score", text: main ? a.mod : a.score });
		}
		return wrap;
	}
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

/** Los bloques que ponen ellos sus líneas, «Línea antes» y «Línea después» (T6, 11c.3j2: los demás, `block`). */
const OWN_LINES: readonly Block["type"][] = ["property", "section", "description", "higherLevel"];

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

/** Las marcas de competencia de «Características con habilidades» (paso 11c.5, H1): sin, con competencia y con pericia. */
const PROF_MARKS = { none: "○", proficient: "●", expertise: "◉" } as const;

/**
 * «Características con habilidades» (1.10, paso 11c.5; maqueta aprobada el 2026-12-20): un recuadro por característica con
 * su nombre («Etiquetas de cuadro»), el número grande («Texto grande») y el pequeño, la salvación y sus habilidades (el
 * pequeño y las filas, con «Valores», como las de las tablas de todas; 1.10, paso 11c.8c, W11), cada una con ○ ● ◉. En
 * dos columnas, Fue/Des/Con | Int/Sab/Car, cada columna con su alto; en una o tres, por filas. Con poco sitio, una columna (`styles.css`). Un clic en la vista previa del formulario lleva a su campo.
 */
function renderAbilitySkills(parent: HTMLElement, boxes: AbilityBox[], b: AbilitySkillsBlock, mark: (el: HTMLElement, target: string | undefined) => HTMLElement): HTMLElement {
	const cols = b.layout ?? 2;
	const scores = b.scores !== false;
	const bigScore = scores && b.big === "score";
	// Sin salvación ni habilidades, cada recuadro necesita menos sitio (`styles.css`).
	const compact = b.saves === false && b.skills === "none";
	const wrap = parent.createDiv(`strakes-stat-ability-skills is-cols-${cols}${compact ? " is-compact" : ""}`);
	const grid = wrap.createDiv("strakes-stat-ability-skills-grid");
	// La concentración y la iniciativa (paso 11c.7c), si el bloque las pide.
	const extraOf = (a: AbilityBox) => (a.extra && b[a.extra.key] === true ? a.extra : undefined);
	// El hueco de la letra de ventaja (paso 11c.7c): solo si alguna fila del bloque la tiene; así los números no se mueven.
	const withAdv = boxes.some((a) => (b.saves !== false && a.saveAdv) || a.skills.some((x) => x.adv) || extraOf(a)?.adv);
	const row = (host: HTMLElement, prof: keyof typeof PROF_MARKS, value: string, name: string, target: string, adv?: Adv) => {
		const r = mark(host.createDiv("strakes-stat-ability-row"), target);
		if (b.marks !== false) r.createSpan({ cls: "strakes-stat-mark-symbol is-prof", text: PROF_MARKS[prof] });
		if (withAdv) advLetter(r, adv);
		r.createSpan({ cls: "strakes-stat-ability-value", text: value });
		r.createSpan({ text: name });
	};
	// Uno para los seis recuadros (1.10, paso 11c.8a, L6).
	const collator = new Intl.Collator(contentLanguage());
	const box = (host: HTMLElement, a: AbilityBox) => {
		const el = host.createDiv(b.boxed === false ? "strakes-stat-ability-box" : "strakes-stat-ability-box is-boxed");
		mark(el.createDiv({ cls: "strakes-stat-boxed-label", text: b.fullNames === false ? a.label : a.name }), `ability:${a.ability}`);
		const numbers = mark(el.createDiv("strakes-stat-ability-numbers"), `ability:${a.ability}`);
		numbers.createSpan({ cls: "strakes-stat-large strakes-stat-ability-big", text: bigScore ? a.score : a.mod });
		if (scores) numbers.createSpan({ cls: "strakes-stat-ability-small", text: bigScore ? a.mod : a.score });
		if (b.saves !== false) row(el, a.saveProf, a.save, TC("statblock.saveFull"), "saves", a.saveAdv);
		// La concentración, bajo la salvación de Constitución (§6).
		const extra = extraOf(a);
		if (extra?.key === "concentration") row(el, extra.prof, extra.value, extra.label, "concentration", extra.adv);
		const skills = b.skills === "none" ? [] : b.skills === "proficient" ? a.skills.filter((s) => s.prof !== "none" || s.written) : a.skills;
		// La iniciativa, con las de Destreza en su lugar por orden alfabético (§5; pedido al probarlo).
		const initiative = extra?.key === "initiative" ? extra : undefined;
		const rows = [...skills.map((s) => ({ prof: s.prof, value: s.value, name: s.name, adv: s.adv, target: "skills" })), ...(initiative ? [{ prof: initiative.prof, value: initiative.value, name: initiative.label, adv: initiative.adv, target: "initiative" }] : [])];
		if (!rows.length) return;
		rows.sort((x, y) => collator.compare(x.name, y.name));
		// La línea, solo si encima hay una salvación o la concentración (1.10, paso 11c.8a, W5): la iniciativa va dentro de la
		// lista, así que con ella sola la Destreza llevaba una línea que los demás recuadros no.
		const list = el.createDiv(b.saves !== false || extra?.key === "concentration" ? "strakes-stat-ability-skill-list has-line" : "strakes-stat-ability-skill-list");
		for (const r of rows) row(list, r.prof, r.value, r.name, r.target, r.adv);
	};
	if (cols === 2) {
		for (const half of [boxes.slice(0, 3), boxes.slice(3)]) {
			const column = grid.createDiv("strakes-stat-ability-column");
			for (const a of half) box(column, a);
		}
	} else for (const a of boxes) box(grid, a);
	return wrap;
}

/**
 * Todas las habilidades o todas las salvaciones (paso 11c.5): tabla de cuatro columnas, de arriba abajo. Con `marks`
 * (paso 11c.5), delante de cada nombre su marca de competencia: ○ ● ◉. Con `modFirst` (paso 12b), sin cabecera y cada fila como
 * las de «Características con habilidades»: «○ +0 Fuerza».
 */
function renderAllTable(grid: HTMLElement, rows: TableRow[], columns: 1 | 2, header: string, marks: boolean, modFirst = false): void {
	// En dos columnas, la primera mitad a la izquierda y la otra a la derecha; en una (`allColumns: 1`), una debajo de otra.
	const half = Math.ceil(rows.length / columns);
	// El hueco de la letra de ventaja (paso 11c.7c), solo si alguna fila la tiene.
	const withAdv = rows.some((r) => r.adv);
	if (modFirst) {
		for (let i = 0; i < half; i++)
			for (const s of columns === 1 ? [rows[i]] : [rows[i], rows[i + half]]) {
				const row = grid.createDiv("strakes-stat-ability-row");
				if (!s) continue;
				if (marks) row.createSpan({ cls: "strakes-stat-mark-symbol is-prof", text: PROF_MARKS[s.prof] });
				if (withAdv) advLetter(row, s.adv);
				row.createSpan({ cls: "strakes-stat-ability-value", text: s.value });
				row.createSpan({ text: s.label });
			}
		return;
	}
	for (let h = 0; h < columns; h++) {
		grid.createDiv({ cls: "strakes-stat-row-label", text: header });
		grid.createDiv({ cls: "strakes-stat-row-label", text: TC("statblock.mod") });
	}
	for (let i = 0; i < half; i++)
		for (const s of columns === 1 ? [rows[i]] : [rows[i], rows[i + half]]) {
			const name = grid.createDiv();
			if (s && marks) name.createSpan({ cls: "strakes-stat-mark-symbol is-prof", text: PROF_MARKS[s.prof] });
			name.appendText(s?.label ?? "");
			const value = grid.createDiv();
			if (s && withAdv) advLetter(value, s.adv);
			value.appendText(s?.value ?? "");
		}
}

/**
 * La letra de la ventaja o la desventaja delante del número (1.10, paso 11c.7c; maqueta del 11c.7, §4): «V» o «D», con el
 * nombre entero al pasar el ratón, en un hueco de ancho fijo (vacío sin ella, para que los números no se muevan).
 */
function advLetter(host: HTMLElement, adv: Adv | undefined): void {
	const el = host.createSpan({ cls: "strakes-stat-adv", text: adv ? TC(`statblock.advShort.${adv}`) : "" });
	if (adv) el.setAttr("aria-label", TC(`statblock.${adv}`));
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
	onMark?: OnMark,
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
	// La maestría de un ataque de un PJ (paso 11c.3h2): ● preparada u ○ sin preparar, tras «*Maestría:*» (la última del texto).
	if (e.masteryMark) masterySymbol(inner ?? body, e.masteryMark, onMark);
	// El origen (1.10, paso 6), a la derecha de la primera línea (flota; si no cabe, baja).
	if (e.origin) (body.querySelector("p") ?? body).prepend(originSpan(e.origin));
	// Las opciones de clase (1.10, paso 8), detrás del texto; plegada, dentro.
	if (e.options) await renderOptions(inside, e, e.options, markdown, onUse, mark, fold, onMark);
	if (!e.spell) return;
	// La CD y el ataque y, en un PJ, las cuentas de trucos y preparados (1.10, paso 9): «4» o, con «Marcados y máximo», «3 / 4».
	const spell = e.spell;
	const countCells = (spell.counts ?? []).map((c) => ({ label: c.label, value: spell.countsMarked ? `${c.marked} / ${c.max}` : String(c.max) }));
	const statCells = spell.card ? [] : [...(spell.stats ?? []), ...countCells];
	// La tarjeta (paso 9b; maqueta 6.5): con los espacios aparte (en columnas o en filas), los niveles con espacios (no solo
	// una recarga) van arriba, y sus líneas, sin casillas y sin el número de espacios; un nivel sin conjuros, solo arriba.
	const inSlots = (l: SpellLine) => spell.card?.slots !== undefined && !!l.level && !!l.boxes && !l.boxes.recharge;
	let lines = spell.lines;
	let rest = spell.rest ?? [];
	if (spell.card) {
		spellCard(inside, e.target, spell, countCells, lines.filter(inSlots), onUse, mark);
		// Sus líneas, solo con «Nivel 3»: el número y la recuperación ya van arriba (paso 11c.7e, al probarlo).
		const apart = new Set(lines.filter(inSlots).map((l) => l.target));
		lines = lines.flatMap((l): SpellLine[] => {
			if (!inSlots(l)) return [l];
			const { boxes: _boxes, ...line } = l;
			return l.spells.length ? [{ ...line, label: l.plainLabel ?? l.bareLabel ?? l.label }] : [];
		});
		rest = rest.map((l) => (apart.has(l.target) && l.plainLabel ? { ...l, label: l.plainLabel } : l));
		// «Conjuros preparados», con «Listas de conjuros» en solo los preparados (con o sin los demás plegados).
		if (spell.preparedOnly && lines.some((l) => l.level && l.spells.length))
			inside.createDiv({ cls: "strakes-stat-spell-card-heading strakes-stat-as-boxLabel", text: TC("statblock.spellsPrepared") });
	}
	if (statCells.length) {
		const stats = mark(inside.createDiv("strakes-stat-top strakes-stat-spell-stats"), `${e.target}:stats`);
		for (const s of statCells) {
			const cell = stats.createDiv("strakes-stat-top-cell");
			cell.createSpan({ cls: "strakes-stat-key", text: s.label });
			cell.appendText(` ${s.value}`);
		}
	}
	const spellLines = (parent: HTMLElement, lines: SpellLine[], gray: boolean, list = false) => {
		for (const line of lines) {
			// «Conjuros en lista» (maqueta de las opciones en la hoja, versión 3; S1): en un nivel, un conjuro por línea, con la
			// etiqueta delante del primero y los demás alineados debajo de él.
			const asList = list && line.level === true && line.spells.length > 0;
			const row = mark(parent.createDiv(asList ? "strakes-stat-spell-line is-list" : "strakes-stat-spell-line"), line.target);
			const head = asList ? row.createDiv("strakes-stat-spell-list-label") : row;
			// La etiqueta, con «Etiquetas» (1.10, paso 11c.3d, E6).
			head.createEl("strong", { cls: "strakes-stat-key", text: `${line.label}:` });
			if (line.boxes) head.appendChild(renderBoxes(line.boxes, onUse));
			if (!asList) row.appendText(" ");
			line.spells.forEach((s, i) => {
				if (i && !asList) row.appendText(", ");
				// Sin preparar (un PJ, 1.10, paso 9), en gris: el conjuro, su nota y sus casillas. En el desplegable de los no
				// preparados, no (ya están aparte).
				const item = (asList ? row.createDiv("strakes-stat-spell-list-item") : row).createSpan(gray && s.state === "unprepared" ? "strakes-stat-spell-item strakes-stat-spell-unprepared" : "strakes-stat-spell-item");
				// Delante, ○ / ● / ★ (1.10, paso 11c.3c, D1; antes, la ★ detrás y lo demás solo en gris): en la hoja, un botón.
				const prep = s.prep;
				if (s.state) spellSymbol(item, s.state, prep && onMark ? { cantrip: prep.cantrip, run: () => onMark(prep.ref, s.state !== "prepared") } : undefined, false, line.level === true && line.num === 0);
				// Con su marca de conjuro, `linkify` lo convierte al final en un enlace con la ficha del conjuro (1.8, paso 6).
				item.createEl("em", { text: s.link ?? s.name });
				// La nota, en texto normal, como en los libros («*Invisibilidad* (solo sobre sí mismo)»). Sus marcas
				// de enlace las convierte `linkify` al final.
				if (s.note) item.appendText(s.note);
				if (s.boxes) item.appendChild(renderBoxes(s.boxes, onUse));
				// Prepararlo desde la hoja también con clic derecho (paso 9a, al probarlo; desde el 11c.3c, un atajo del símbolo).
				if (s.prep)
					markMenu(item, onMark, s.prep.ref, s.state === "prepared", s.prep.cantrip ? ["statblock.menuKnow", "statblock.menuUnknow"] : ["statblock.menuPrepare", "statblock.menuUnprepare"]);
			});
		}
	};
	spellLines(inside, lines, true, spell.list);
	// «Los preparados y los demás plegados» (paso 9a, al probarlo): los no preparados, en un desplegable cerrado.
	if (rest.length) {
		const count = rest.reduce((n, l) => n + l.spells.length, 0);
		spellLines(restFold(inside, "strakes-stat-spell-rest", TC("statblock.unpreparedFold", { count }), `${e.target}:spell-rest`, fold, spellTitleCounts([{ name: "", counts: spell.counts ?? [] }])), rest, false, spell.restList);
	}
	if (e.spell.footer) await markdown(mark(inside.createDiv(), `${e.target}:footer`), e.spell.footer);
}

/** En orden alfabético por el nombre que se ve (sin sus marcas), en el idioma del contenido; los iguales, como estaban. */
function byName<T extends { name: string }>(list: readonly T[]): T[] {
	const collator = new Intl.Collator(contentLanguage(), { numeric: true });
	return list
		.map((x) => ({ x, name: plainLinks(plainTags(x.name)).replace(/[*_]/g, "").trim() }))
		.sort((a, b) => collator.compare(a.name, b.name))
		.map(({ x }) => x);
}

/** Una entrada con lo que dicen de ella su sección o su bloque «entrada» (1.11, punto 5.2): su tipo, plegable y listas de conjuros. */
function withLook(e: LayoutEntry, b: SpellListLook & { fold?: "open" | "closed"; showKind?: boolean }, folds = true): LayoutEntry {
	// El tipo, en el sitio del origen y delante de él (Z17): «Acción Adicional · Druida».
	if (b.showKind && e.kind) e = { ...e, origin: [TC(`statblock.entryKind.${e.kind.id}`), e.origin].filter(Boolean).join(" · ") };
	// «Entradas plegables» (1.10, paso 12a): las que tienen nombre y no dicen ya lo suyo.
	if (folds && b.fold && e.name && !e.collapsible && !e.neverFold) e = { ...e, collapsible: b.fold };
	if (!e.spell) return e;
	const spell = b.noSlotCount ? { ...e.spell, lines: e.spell.lines.map((l) => (l.bareLabel ? { ...l, label: l.bareLabel } : l)) } : e.spell;
	return { ...e, spell: sectionSpells(spell, b) };
}

/**
 * Lo que la sección de lanzamiento de conjuros cambia en sus bloques (1.10, paso 9; maqueta 6.3 y 6.5): con «Listas de
 * conjuros», en los niveles, solo los preparados y los siempre preparados de un PJ, o ningún conjuro (un nivel sin conjuros
 * que ver se queda si tiene casillas); con «Los preparados y los demás plegados» (al probar el 9a), además, los no preparados
 * de cada nivel en `rest` (su etiqueta sin el número de espacios ni casillas: esas van arriba); con «Trucos y preparados:
 * Marcados y máximo», las cuentas como «3 / 4». Las listas al día no cambian.
 */
function sectionSpells(spell: NonNullable<LayoutEntry["spell"]>, b: SpellListLook): NonNullable<LayoutEntry["spell"]> {
	const mode = b.spellLists;
	// «Orden de los conjuros» (1.11, punto 5.10): cada conjuro lleva sus casillas y su sitio en la nota.
	if (b.order) spell = { ...spell, lines: spell.lines.map((l) => ({ ...l, spells: byName(l.spells) })) };
	const lines = !mode
		? spell.lines
		: spell.lines
				.map((l) => (l.level ? { ...l, spells: mode === "none" ? [] : l.spells.filter((s) => s.state !== "unprepared") } : l))
				.filter((l) => !l.level || l.spells.length || l.boxes);
	const rest =
		mode === "folded"
			? spell.lines
					.filter((l) => l.level)
					.map((l): SpellLine => {
						const { boxes: _boxes, bareLabel, ...line } = l;
						return { ...line, label: bareLabel ?? l.label, spells: l.spells.filter((s) => s.state === "unprepared") };
					})
					.filter((l) => l.spells.length)
			: [];
	return {
		...spell,
		lines,
		...(rest.length ? { rest } : {}),
		...(b.spellCounts === "marked" ? { countsMarked: true } : {}),
		// «Conjuros en lista» y, con los no preparados aparte, «Conjuros sin preparar en lista».
		...(b.spellList && mode !== "none" ? { list: true } : {}),
		...(b.spellRestList && mode === "folded" ? { restList: true } : {}),
		// En la tarjeta (paso 9b), el subtítulo «Conjuros preparados».
		...(mode === "prepared" || mode === "folded" ? { preparedOnly: true } : {}),
	};
}

/**
 * Preparar o elegir desde la hoja (1.10, paso 9a, al probarlo): con clic derecho en el conjuro o la opción, un menú con
 * «Preparar» / «Quitar de los preparados» (en los trucos, «conocido»; en las opciones, «Elegir» / «Quitar de las elegidas»).
 * Sin `onMark` (vistas previas, fichas flotantes, el tracker), nada.
 */
function markMenu(el: HTMLElement, onMark: OnMark | undefined, ref: MarkRef, on: boolean, labels: [TranslationKey, TranslationKey]): void {
	if (!onMark) return;
	el.addClass("has-mark-menu");
	// En Live Preview, que el clic derecho no entre a editar el bloque.
	el.addEventListener("mousedown", (ev) => {
		if (ev.button === 2) ev.stopPropagation();
	});
	el.addEventListener("contextmenu", (ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		const menu = new Menu();
		// En el enlace de un conjuro, detrás, su menú (1.11). Obsidian ordena por secciones, y lo que no tiene va al final:
		// `title` es la primera.
		const link = linkMenuOf(ev);
		menu.addItem((it) => {
			it.setTitle(T(on ? labels[1] : labels[0]))
				.setIcon(on ? "circle" : "circle-check")
				.onClick(() => onMark(ref, !on));
			if (link) it.setSection("title");
		});
		link?.(menu);
		menu.showAtMouseEvent(ev);
	});
}

/** Cómo está lo que se marca en la hoja: sin marcar, marcado o (un conjuro) siempre preparado. */
type MarkState = "off" | "on" | "always";

/**
 * El símbolo de lo que se marca en la hoja (1.10, paso 11c.3c; D1, V9 y V11), delante de su nombre: ○ sin marcar, ● marcado
 * y ★ siempre preparado. Con `run` (la hoja de la nota), un botón que se alcanza con el teclado y dice lo que hará al
 * pulsarlo (`label`); sin él (fichas flotantes, vistas previas, tracker), solo el símbolo, que dice cómo está. `before`:
 * dentro de `el`, al principio (en un nombre ya escrito). Va unido al nombre con un carácter de unión sin anchura (antes,
 * un espacio de no separación), y el botón es un `span` con `role="button"`: tras un `button` el navegador siempre puede
 * partir la línea, y el símbolo se quedaba al final de una y el nombre en la siguiente (al probarlo). Desde el 11c.6
 * (punto 3 de la lista del 11d), en una caja fija (`styles.css`), como las marcas de competencia: la ★ no ensancha la fila
 * y la separación del nombre es la de la caja. `alone`: sin nada detrás (la columna P de la tabla de conjuros).
 */
function markSymbol(el: HTMLElement, state: MarkState, label: string, run?: () => void, before = false, alone = false): HTMLElement {
	const text = state === "always" ? "★" : state === "on" ? "●" : "○";
	const cls = `strakes-stat-mark-symbol is-${state}`;
	const sym = el.createSpan({ cls: run ? `${cls} is-action` : cls, text, attr: run ? { role: "button", tabindex: "0", "aria-label": label } : { "aria-label": label } });
	if (before) el.prepend(sym, MARK_JOINER);
	else if (!alone) sym.after(MARK_JOINER);
	if (run) {
		// En Live Preview, que el clic y las teclas no entren a editar el bloque (como las casillas).
		sym.addEventListener("mousedown", (ev) => ev.stopPropagation());
		sym.addEventListener("keydown", (ev) => {
			ev.stopPropagation();
			if (ev.key !== "Enter" && ev.key !== " ") return;
			ev.preventDefault();
			run();
		});
		sym.addEventListener("click", (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			run();
		});
	}
	return sym;
}

/**
 * El ● / ○ de la maestría al final de una entrada (paso 11c.3h2): tras la última «*Maestría:*» del texto, unido a la primera
 * maestría sin que la línea se parta entre ellos (`MARK_JOINER`). Se pulsa como en la tabla de armas.
 */
function masterySymbol(el: HTMLElement, m: { on: boolean; ref: MarkRef }, onMark?: OnMark): void {
	const label = TC("sbAttack.mastery").replace(/\*/g, "").trim();
	const em = [...el.querySelectorAll("em")].filter((x) => x.textContent?.trim() === label).pop();
	if (!em) return;
	const holder = createSpan();
	const sym = markSymbol(holder, m.on ? "on" : "off", onMark ? TC(m.on ? "statblock.masteryUnmark" : "statblock.masteryMark") : TC(m.on ? "statblock.state.mastery" : "statblock.state.noMastery"), onMark && (() => onMark(m.ref, !m.on)));
	const next = em.nextSibling;
	if (next?.nodeType === 3) next.textContent = (next.textContent ?? "").replace(/^ +/, MARK_JOINER);
	em.after(" ", sym);
}

/**
 * Lo que une un símbolo de marca con su nombre: no ocupa sitio (la separación la da la caja del símbolo) y no deja partir
 * la línea entre ellos (11c.6).
 */
const MARK_JOINER = "\u2060";

/**
 * El símbolo de un conjuro preparado o no (o un truco conocido o no); `act`, si se puede cambiar desde aquí. ★ no se cambia
 * en la hoja. `alone`: sin nombre detrás (la columna P).
 */
function spellSymbol(el: HTMLElement, state: "prepared" | "unprepared" | "always", act?: { cantrip: boolean; run: () => void }, alone = false, cantrip = act?.cantrip === true): void {
	const on = state === "prepared";
	// En los trucos, sus nombres (1.10, paso 11c.7e; maqueta del 11c.7, §8): «Extra, no cuenta para el máximo», «Conocido» y
	// «No conocido»; también sin poder pulsarlos (las vistas previas).
	if (state === "always") {
		markSymbol(el, "always", TC(cantrip ? "statblock.cantripExtra" : "statblock.alwaysPrepared"), undefined, false, alone);
		return;
	}
	const label = act
		? TC(cantrip ? (on ? "statblock.menuUnknow" : "statblock.menuKnow") : on ? "statblock.menuUnprepare" : "statblock.menuPrepare")
		: cantrip
			? TC(on ? "statblock.cantripKnown" : "statblock.cantripUnknown")
			: TC(on ? "statblock.spellTable.colFull.prepared" : "statblock.spellTable.unprepared");
	markSymbol(el, on ? "on" : "off", label, act?.run, false, alone);
}

/** Markdown de una sola línea (un nombre), sin el párrafo que pone `MarkdownRenderer`. */
async function inlineMarkdown(el: HTMLElement, text: string, markdown: (el: HTMLElement, text: string) => Promise<void>): Promise<void> {
	await markdown(el, text);
	const p = el.firstElementChild;
	if (el.childElementCount === 1 && p?.tagName === "P") p.replaceWith(...Array.from(p.childNodes));
}

/** La apariencia de cada hoja dibujada (para la ficha de sus opciones, que se abre fuera de ella). */
const statblockLooks = new WeakMap<HTMLElement, ReturnType<typeof appearanceCss>>();

/**
 * La ficha flotante del nombre de una opción que se ve sola (maqueta de las opciones en la hoja, versión 3): su título y su
 * cuerpo, que dibuja la hoja (con su Markdown y su letra). `linkify` la conecta (`links/linkify.ts`).
 */
export interface OptionCard {
	/** Lo que enseña: dos iguales son la misma ficha, aunque la hoja se haya vuelto a dibujar. */
	key: string;
	title: (el: HTMLElement) => Promise<void>;
	body: (el: HTMLElement) => Promise<void>;
}
const optionCards = new WeakMap<HTMLElement, OptionCard>();
/** La ficha de un nombre de opción (`strakes-stat-option-card`), si la tiene. */
export const optionCardOf = (el: HTMLElement): OptionCard | undefined => optionCards.get(el);

/** Una cuenta en el título de una lista (1.11, punto 5.6): «Conjuros 7/9»; con varias clases, una por cada una. */
interface TitleCount {
	label: string;
	of: { name?: string; marked: number; max: number }[];
}
/**
 * Las de los conjuros, por tipo: «Trucos 4/5 · Conjuros 7/9»; con varios bloques, cada uno con su nombre, «Trucos: Mago 4/4,
 * Clérigo 3/3 · Conjuros: Mago 6/6, Clérigo 8/8» (el que no tiene máximo de un tipo no sale en él).
 */
const spellTitleCounts = (blocks: { name: string; counts: SpellCount[] }[]): TitleCount[] =>
	(["cantrips", "prepared"] as const).flatMap((kind) => {
		const of = blocks.flatMap((b) => b.counts.filter((c) => c.kind === kind).map((c) => ({ ...(blocks.length > 1 ? { name: b.name } : {}), marked: c.marked, max: c.max })));
		return of.length ? [{ label: TC(kind === "cantrips" ? "statblock.cantrips" : "statblock.countSpells"), of }] : [];
	});
/**
 * Las cuentas detrás del título, que con ellas se queda arriba mientras se recorre su lista (`pinTitles.ts`). Por encima
 * del máximo, en el color de aviso. Sin cuentas, el título de siempre.
 */
function withCounts(title: HTMLElement, counts: TitleCount[] = []): HTMLElement {
	if (!counts.length) return title;
	title.addClass("strakes-stat-pin");
	for (const c of counts) {
		title.appendText(" · ");
		const named = c.of.some((x) => x.name);
		if (named) title.createSpan({ cls: "strakes-stat-count-label", text: `${c.label}:` });
		c.of.forEach((x, i) => {
			if (named) title.appendText(i ? ", " : " ");
			title.createSpan({ cls: x.marked > x.max ? "strakes-stat-count is-over" : "strakes-stat-count", text: `${x.name ?? c.label} ${x.marked}/${x.max}` });
		});
	}
	return title;
}

/** Un desplegable cerrado con lo que no se usa (1.10, paso 9a, al probarlo): «Sin preparar (12)», «Sin elegir (5)». */
function restFold(host: HTMLElement, cls: string, label: string, target: string, fold?: Fold, counts?: TitleCount[]): HTMLDetailsElement {
	const details = host.createEl("details", { cls: `strakes-stat-rest ${cls}` });
	const summary = withCounts(details.createEl("summary", { text: label }), counts);
	// Sin el texto en la clave de lo plegado: lleva la cuenta, que cambia al preparar o elegir desde la hoja, y el desplegable
	// volvía a salir cerrado (visto al probar el 9a).
	fold?.(details, summary, { target, name: "", collapsible: "closed", markdown: "", body: "" });
	return details;
}

/**
 * Las opciones de clase de una entrada (1.10, paso 8; maqueta 5.4), como dice la plantilla:
 * - **desplegadas**: el título con la cuenta («Maniobras (3/3)») y una línea por opción, «***Nombre.*** texto», con sus
 *   casillas tras el nombre;
 * - **plegadas**: el nombre con sus casillas y, al pulsarlo, su texto (como las entradas plegables; sin texto, solo el nombre);
 * - **solo los nombres**: «Maniobras: Ataque de Precisión, Riposte, Trampa.».
 * Las no elegidas: con «Todas», en gris; con «Las elegidas y las demás plegadas» (paso 9a), aparte, en un desplegable
 * cerrado «Sin elegir (5)» y dibujadas igual. Con clic derecho, se eligen o se quitan (`markMenu`). Los nombres conservan
 * sus marcas de enlace, que `linkify` convierte al final.
 */
async function renderOptions(
	host: HTMLElement,
	e: LayoutEntry,
	o: LayoutOptions,
	markdown: (el: HTMLElement, text: string) => Promise<void>,
	onUse: ((ref: UseRef, used: number) => void) | undefined,
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
	fold?: Fold,
	onMark?: OnMark,
): Promise<void> {
	const wrap = host.createDiv(`strakes-stat-options is-${o.look}`);
	/** En la vista previa del formulario, cada opción lleva a la suya, no solo a su entrada (1.11, paso 3). */
	const targetOf = (x: LayoutOption) => `${e.target}:option:${x.ref.kind === "option" ? x.ref.option : 0}`;
	const chosen = o.rest ? o.items.filter((x) => x.chosen) : o.items;
	const others = o.rest ? o.items.filter((x) => !x.chosen) : [];
	// Aparte, las no elegidas no van en gris: ya están separadas.
	const cls = (base: string, x: LayoutOption) => (x.chosen || o.rest ? base : `${base} is-unchosen`);
	const menu = (el: HTMLElement, x: LayoutOption) => markMenu(el, onMark, x.ref, x.chosen, ["statblock.menuChoose", "statblock.menuUnchoose"]);
	/** ○ / ● delante del nombre (1.10, paso 11c.3c, D1): en la hoja, un botón que la elige o la quita. */
	const symbol = (el: HTMLElement, x: LayoutOption) =>
		markSymbol(el, x.chosen ? "on" : "off", onMark ? TC(x.chosen ? "statblock.menuUnchoose" : "statblock.menuChoose") : TC(x.chosen ? "statblock.state.chosen" : "statblock.state.unchosen"), onMark && (() => onMark(x.ref, !x.chosen)), true);
	/** En una línea: «Título: A, B.» (sin título, solo los nombres). */
	const namesLine = async (parent: HTMLElement, items: LayoutOption[], title?: string) => {
		const line = parent.createDiv("strakes-stat-options-line");
		if (title !== undefined) {
			// Con «Etiquetas» (1.10, paso 11c.3d, E7), como el título de las opciones desplegadas.
			line.createEl("strong", { cls: "strakes-stat-options-title strakes-stat-key", text: `${title}:` });
			line.appendText(" ");
		}
		for (const [i, x] of items.entries()) {
			const name = mark(line.createSpan(cls("strakes-stat-option-name", x)), targetOf(x));
			// El nombre, en un `span` propio (sin el símbolo ni las casillas): con su ficha.
			const label = name.createSpan();
			await inlineMarkdown(label, x.name, markdown);
			withCard(label, x);
			symbol(name, x);
			if (x.boxes) name.appendChild(renderBoxes(x.boxes, onUse));
			menu(name, x);
			line.appendText(i < items.length - 1 ? ", " : ".");
		}
	};
	/**
	 * La ficha de una opción que se ve solo con su nombre (maqueta de las opciones en la hoja, versión 3): su recuperación y su
	 * texto, en una ficha flotante como la de los enlaces (Ctrl con el ratón encima o un clic; la abre `linkify`). Sin texto ni
	 * recuperación, nada. Con la letra de la plantilla de la hoja (la toma al abrirse).
	 */
	const withCard = (el: HTMLElement, x: LayoutOption) => {
		if (!x.text && !x.recovery?.length) return;
		el.addClass("strakes-stat-option-card");
		optionCards.set(el, {
			key: JSON.stringify([x.name, x.text, x.recovery]),
			title: (to) => inlineMarkdown(to, x.name, markdown),
			body: async (to) => {
				const sb = el.closest<HTMLElement>(".strakes-statblock");
				const look = sb ? statblockLooks.get(sb) : undefined;
				to.addClass("strakes-option-card");
				if (look) {
					for (const c of look.classes) to.addClass(c);
					if (Object.keys(look.props).length) to.setCssProps(look.props);
				}
				if (x.recovery?.length) to.createDiv({ cls: "strakes-stat-recovery", text: x.recovery.join(" · ") });
				if (x.text) await markdown(to.createDiv("strakes-stat-text"), x.text);
			},
		});
	};
	/** La forma de una opción: la de las elegidas o, sin elegir, «Forma de las opciones sin elegir» (1.10, paso 11c.9). */
	const lookOf = (x: LayoutOption): LayoutOptions["look"] => (x.chosen ? o.look : (o.unchosenLook ?? o.look));
	/** Todas solo con su nombre (en una línea); sin ninguna, según la forma de las elegidas. */
	const namesOnly = (items: LayoutOption[]) => (items.length ? items.every((x) => lookOf(x) === "names") : o.look === "names");
	/**
	 * Una opción por línea, cada una con su forma: desplegada, plegada o, entre otras que no lo son, solo su nombre (paso
	 * 11c.9: con «Con las demás», las sin elegir pueden tener otra forma que las elegidas).
	 */
	const itemLines = async (parent: HTMLElement, items: LayoutOption[]) => {
		for (const x of items) {
			const look = lookOf(x);
			// En tarjeta (T1–T4): un recuadro, el nombre arriba (o la barra, plegada) y el texto debajo; nunca solo el nombre.
			const card = look !== "names" && (x.chosen ? o.cards : o.unchosenCards) === true;
			const optionCls = (base: string) => cls(card ? `${base} is-card` : base, x);
			const recovery = (el: HTMLElement) => look !== "names" && x.recovery?.length && el.createDiv({ cls: "strakes-stat-recovery", text: x.recovery.join(" · ") });
			if (look === "folded" && (x.text || x.recovery?.length)) {
				const details = parent.createEl("details", { cls: optionCls("strakes-stat-option") });
				mark(details, targetOf(x));
				const summary = details.createEl("summary");
				fold?.(details, summary, { target: targetOf(x), name: x.name, collapsible: "closed", markdown: "", body: "" });
				const name = summary.createSpan("strakes-stat-option-name");
				await inlineMarkdown(name, x.name, markdown);
				symbol(summary, x);
				if (x.boxes) summary.appendChild(renderBoxes(x.boxes, onUse));
				menu(summary, x);
				recovery(details);
				if (x.text) await markdown(details.createDiv(), x.text);
				continue;
			}
			const item = mark(parent.createDiv(optionCls("strakes-stat-option")), targetOf(x));
			// Solo el nombre, en lista: como en una línea (`namesLine`), con «Nombres de opción» y sin la negrita y la cursiva
			// del Markdown, que pondrían otro estilo encima (A1 de la revisión final del 11c); con su ficha, en un `span` propio.
			if (look === "names") {
				const name = item.createEl("p").createSpan("strakes-stat-option-name");
				const label = name.createSpan();
				await inlineMarkdown(label, x.name, markdown);
				withCard(label, x);
				symbol(name, x);
				if (x.boxes) name.appendChild(renderBoxes(x.boxes, onUse));
				menu(item, x);
				continue;
			}
			// Con la recuperación debajo del nombre o en tarjeta, el nombre solo en su línea; si no, el texto detrás de él.
			const own = look === "open" && !x.recovery?.length && !card;
			await markdown(item, own && x.text ? `***${x.name}.*** ${x.text}` : `***${x.name}***`);
			const first = item.querySelector("p")?.firstElementChild;
			const title = first && (first.tagName === "STRONG" || first.tagName === "EM") ? first : null;
			if (title) title.addClass("strakes-stat-option-name");
			symbol((title as HTMLElement | null) ?? item, x);
			if (x.boxes) {
				const boxes = renderBoxes(x.boxes, onUse);
				if (title) title.after(boxes);
				else item.prepend(boxes);
			}
			menu(item, x);
			recovery(item);
			if (!own && x.text && look === "open") await markdown(item.createDiv(), x.text);
		}
	};
	// Con «Opciones en lista» (pedido al probar el 11c.9), los nombres, uno por línea, bajo el título.
	if (namesOnly(chosen) && !o.list) await namesLine(wrap, chosen, o.title);
	else {
		const title = wrap.createDiv({ cls: "strakes-stat-options-title strakes-stat-key", text: o.title });
		// Con las sin elegir entre ellas, la cuenta del título, a la vista mientras se elige (1.11, punto 5.6).
		if (o.count && !o.rest && o.items.some((x) => !x.chosen)) {
			title.addClass("strakes-stat-pin");
			title.toggleClass("is-over", o.count.marked > o.count.max);
		}
		await itemLines(wrap, chosen);
	}
	if (!others.length) return;
	const rest = restFold(wrap, "strakes-stat-options-rest", TC("statblock.unchosenFold", { count: others.length }), `${e.target}:options-rest`, fold, o.count && [{ label: TC("statblock.optionsChosen"), of: [o.count] }]);
	if (namesOnly(others) && !o.unchosenList) await namesLine(rest, others);
	else await itemLines(rest, others);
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
 * Cada celda, con el estilo de «Datos en grande» (`CellShape`). Los valores conservan sus marcas de enlace, que `linkify`
 * convierte al final.
 */
function bigNumbers(host: HTMLElement, pieces: BigPiece[], onUse: ((ref: UseRef, used: number) => void) | undefined, style: CellShape): void {
	// «Salto de fila» (1.10, paso 11c.7b; maqueta del 11c.7, §3): tras una pieza con salto, lo que sigue va en otra fila.
	let row: ReturnType<typeof bigRow> | undefined;
	let next = true;
	for (const p of pieces) {
		if (next || !row) row = bigRow(host, onUse, style);
		next = p.break === true;
		if ("boxes" in p) row.uses(p.boxes, p.name);
		else row.cell(p.label).appendText(p.value);
	}
}

/**
 * Una pieza de la fila de «Datos en grande» (paso 11c.7b): una celda con su etiqueta y su valor (un dato destacado, las
 * opciones) o unos usos (los de la entrada, sin nombre, o los de un contador); `break`, «Salto de fila» detrás.
 */
type BigPiece = ({ label: string; value: string } | { boxes: Boxes; name?: string }) & { break?: boolean };

/**
 * Las celdas de las opciones en la fila de «Datos en grande» (1.10, paso 11c.7b; maqueta del 11c.7, §2, J2): «Máximo», el
 * máximo con el título de las opciones («Maniobras 3»); «Elegidas / máximo», «2 / 3»; «En dos celdas», el máximo y
 * «Elegidas 2». Sin máximo, solo las elegidas («2»; con «Máximo», nada). El «Salto de fila después», tras la última.
 */
function optionsCells(row: OptionsDataRow, o: NonNullable<LayoutEntry["optionsData"]>): BigPiece[] {
	const max = o.max !== undefined ? String(o.max) : undefined;
	const chosen = String(o.chosen);
	const cells: { label: string; value: string }[] =
		row === "max"
			? max
				? [{ label: o.label, value: max }]
				: []
			: row === "chosen"
				? [{ label: o.label, value: max ? `${chosen} / ${max}` : chosen }]
				: [...(max ? [{ label: o.label, value: max }] : []), { label: TC("statblock.optionsChosen"), value: chosen }];
	return cells.map((c, i) => ({ ...c, ...(o.break && i === cells.length - 1 ? { break: true } : {}) }));
}

/**
 * Las clases en campos, como se dibujan (1.10, paso 12a; visto por el desarrollador con solo la subclase: «Clase Subclase
 * Origen…»): sin «Clase», la etiqueta es la del primer campo («Subclase»); las clases sin nada que mostrar, fuera; y con un
 * solo dato, una propiedad normal, que se parte si no cabe. Sin ningún dato, null.
 */
function classFields(v: LabelValue, all: NonNullable<LabelValue["grid"]>): LabelValue | null {
	const grid = all.filter((r) => r.some((c) => c.value));
	if (!grid.length) return null;
	const { grid: _grid, ...plain } = v;
	const label = grid[0][0].label ?? v.label;
	if (grid.length === 1 && grid[0].length === 1) return { ...plain, label, value: grid[0][0].value };
	return { ...plain, label, grid: grid.map(([first, ...rest]) => [{ value: first.value }, ...rest]) };
}

/**
 * El nombre de una forma (`CellShape`): las cuatro con dibujo propio de siempre (`line`, «**CA** 17»; `box`, cuadro con la
 * etiqueta encima; `value`, solo el valor; `large`, el valor en «Texto grande») o `other`, las demás combinaciones.
 */
function shapeName(s: CellShape): "line" | "box" | "value" | "large" | "other" {
	const at = s.labelAt ?? "before";
	if (s.inBox) return at === "above" && !s.large ? "box" : "other";
	if (at === "none") return s.large ? "large" : "value";
	return at === "before" && !s.large ? "line" : "other";
}

/** Las clases de una fila de datos: la de su forma; `is-box`, sin las líneas entre celdas, e `is-line`, cada una en su línea. */
function rowClasses(s: CellShape): string {
	const name = shapeName(s);
	if (name !== "other") return `is-${name}`;
	return [s.inBox ? "is-box" : "", s.labelAt && s.labelAt !== "after" ? `is-${s.labelAt}` : "is-line"].filter(Boolean).join(" ");
}

/**
 * Lo de dentro de una celda de datos, en `c`: su etiqueta, donde diga su forma, y el sitio del valor, que devuelve.
 * `counter`: la etiqueta es el nombre de un contador, con «Contador» (1.10, paso 11c.3d, E4). También la de una propiedad
 * (paso 12a).
 */
function bigCell(c: HTMLElement, s: CellShape, label: string, counter = false): HTMLElement {
	const own = (cls: string) => `strakes-stat-bignum-label ${counter ? "strakes-stat-as-counter" : cls}`;
	// El valor en un cuadro lleva la letra de su sitio, salvo en «Texto grande».
	const value = `strakes-stat-bignum-value${s.inBox ? " strakes-stat-boxed-value" : ""}${s.large ? " strakes-stat-as-large" : s.inBox ? "" : " strakes-stat-as-value"}`;
	// Delante: «Formas 6», la etiqueta con «Etiquetas» y el valor con «Valores», como los datos en línea (17.3).
	if (!s.labelAt) {
		c.createSpan({ cls: own("strakes-stat-key"), text: label });
		c.appendText(" ");
		return c.createSpan(value);
	}
	// Detrás (paso 12b): «+3 BC», con los mismos textos.
	if (s.labelAt === "after") {
		const el = c.createSpan(value);
		c.appendText(" ");
		c.createSpan({ cls: own("strakes-stat-key"), text: label });
		return el;
	}
	// Encima o debajo, con «Etiquetas de cuadro»; con cuadro, a la altura de su texto.
	const labelDiv = () => c.createDiv({ cls: own(s.inBox ? "strakes-stat-boxed-label" : "strakes-stat-as-boxLabel"), text: label });
	if (s.labelAt === "above") labelDiv();
	const el = c.createDiv(value);
	if (s.labelAt === "below") labelDiv();
	return el;
}

/**
 * Una fila de celdas de «Datos en grande» (1.10, paso 7c; para la tarjeta de conjuros, paso 9b): `cell` pone una celda con
 * su etiqueta y devuelve dónde va el número; `uses`, los usos de una fila con su estilo (ver `bigNumbers`). `style`: cómo
 * es cada celda (`CellShape`, como los estilos de las propiedades; pedido al probar el 9b).
 */
function bigRow(
	host: HTMLElement,
	onUse: ((ref: UseRef, used: number) => void) | undefined,
	style: CellShape,
): { row: HTMLElement; cell: (label: string, parent?: HTMLElement, counter?: boolean) => HTMLElement; uses: (b: Boxes, name?: string) => void } {
	const row = host.createDiv(`strakes-stat-bignums ${rowClasses(style)}`);
	// «Solo valor» y «Texto grande» van sin etiquetas (tampoco el nombre de un contador).
	const labeled = style.labelAt !== "none";
	const cell = (label: string, parent: HTMLElement = row, counter = false): HTMLElement => bigCell(parent.createDiv("strakes-stat-bignum"), style, label, counter);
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
			const value = cell(name ?? TC("statblock.usesCell"), row, name !== undefined);
			value.addClass("is-boxes");
			value.appendChild(renderBoxes(b, onUse));
			return;
		}
		const parent = name === undefined ? row : row.createDiv("strakes-stat-bignum-group");
		if (name !== undefined && labeled)
			parent.createDiv({ cls: "strakes-stat-bignum-group-label strakes-stat-as-counter", text: name });
		const cells = name === undefined ? row : parent.createDiv("strakes-stat-bignum-group-cells");
		cell(TC("statblock.usesCell"), cells).appendText(String(b.total));
		const label = TC(b.countUsed ? "statblock.usedLabel" : "statblock.leftCell");
		countInput(cell(label, cells), b, plain ? `${plain}: ${label}` : label);
	};
	return { row, cell, uses };
}

/**
 * La tarjeta de lanzamiento de conjuros (1.10, paso 9b; maqueta 6.5), tras el nombre y el texto del bloque y antes de las
 * listas: «Trucos conocidos | Conjuros preparados» en celdas grandes (los máximos escritos); con los espacios aparte,
 * «Espacios de conjuro» y los niveles de `slots` en una columna cada uno (el número arriba y las casillas apiladas) o en una
 * línea cada uno («Nivel 1: ☐☐☐☐», pedido al probar el 9b); un nivel en contador, en celdas Nivel | Usos | Usados;
 * «Característica de lanzamiento: Sabiduría» (si la plantilla no la quita); y «Bonificador de ataque | Dificultad de
 * salvación» en celdas grandes. Las celdas, con el estilo de «Datos en grande». Con «Datos en una fila» (paso 12a), las
 * cuatro celdas en la primera fila, de dos en dos para que en una nota estrecha queden dos y dos; debajo, la característica y
 * los espacios.
 */
function spellCard(
	host: HTMLElement,
	target: string,
	spell: NonNullable<LayoutEntry["spell"]>,
	counts: LabelValue[],
	slots: SpellLine[],
	onUse: ((ref: UseRef, used: number) => void) | undefined,
	mark: (el: HTMLElement, target: string | undefined) => HTMLElement,
): void {
	const card = spell.card;
	const cellStyle = card?.shape ?? bigDataShape(true);
	const attack: LabelValue[] = [
		...(spell.attack !== undefined ? [{ label: TC("statblock.spellAttackCard"), value: spell.attack }] : []),
		...(spell.dc !== undefined ? [{ label: TC("statblock.spellSaveDcCard"), value: spell.dc }] : []),
	];
	/** Una fila con las celdas de cada grupo; con varios grupos, los de dos celdas no se parten. */
	const stats = (...groups: LabelValue[][]) => {
		const filled = groups.filter((g) => g.length);
		if (!filled.length) return;
		const { row, cell } = bigRow(host, onUse, cellStyle);
		mark(row, `${target}:stats`);
		for (const g of filled) {
			const parent = filled.length > 1 && g.length > 1 ? row.createDiv("strakes-stat-bignum-pair") : row;
			for (const c of g) cell(c.label, parent).appendText(c.value);
		}
	};
	const drawSlots = () => {
		if (!slots.length) return;
		const wrap = host.createDiv("strakes-stat-spell-slots");
		wrap.createDiv({ cls: "strakes-stat-spell-card-heading strakes-stat-as-boxLabel", text: TC("statblock.spellSlotsCard") });
		// «Recuperación de los espacios: Debajo del título» (paso 11c.7e, al probarlo): toda aquí, y los niveles sin ella.
		const atTitle = card?.recovery === "title";
		if (atTitle) for (const r of spell.slotsRecovery ?? []) wrap.createDiv({ cls: "strakes-stat-recovery", text: r });
		const own = (l: SpellLine) => (atTitle ? [] : (l.recovery ?? []));
		const boxed = slots.filter((l) => !l.boxes?.counter);
		if (boxed.length && card?.slots === "rows") {
			// En filas: una línea por nivel, como las de los conjuros, sin conjuros.
			for (const l of boxed) {
				const line = mark(wrap.createDiv("strakes-stat-spell-line strakes-stat-slot-row"), l.target);
				line.createEl("strong", { cls: "strakes-stat-key", text: `${(atTitle ? l.plainLabel : undefined) ?? l.bareLabel ?? l.label}:` });
				if (l.boxes) line.appendChild(renderBoxes(l.boxes, onUse));
			}
		} else if (boxed.length) {
			const cols = wrap.createDiv("strakes-stat-slot-columns");
			for (const l of boxed) {
				const col = mark(cols.createDiv("strakes-stat-slot-column"), l.target);
				col.createDiv({ cls: "strakes-stat-slot-level strakes-stat-as-label", text: String(l.num ?? "") });
				if (l.boxes) col.appendChild(renderBoxes(l.boxes, onUse));
				// Su recuperación, si no es la de siempre (paso 11c.7e, al probarlo: no salía en ninguna parte).
				for (const r of own(l)) col.createDiv({ cls: "strakes-stat-recovery", text: r });
			}
		}
		for (const l of slots.filter((x) => x.boxes?.counter)) {
			const { row, cell, uses } = bigRow(wrap, onUse, cellStyle);
			mark(row, l.target);
			cell(TC("statblock.levelCell")).appendText(String(l.num ?? ""));
			if (l.boxes) uses(l.boxes);
			// Su recuperación debajo, como la de las entradas con los usos en la fila (paso 11c.7e, al probarlo con Damien).
			for (const r of own(l)) wrap.createDiv({ cls: "strakes-stat-recovery", text: r });
		}
	};
	const drawAbility = () => {
		if (!spell.ability || card?.ability === false) return;
		const line = mark(host.createDiv("strakes-stat-spell-ability"), `${target}:stats`);
		line.createSpan({ cls: "strakes-stat-as-label", text: `${TC("statblock.spellAbilityCard")}:` });
		line.appendText(" ");
		line.createSpan({ cls: "strakes-stat-as-text", text: spell.ability });
	};
	if (card?.inRow) {
		stats(counts, attack);
		drawAbility();
		drawSlots();
		return;
	}
	stats(counts);
	drawSlots();
	drawAbility();
	stats(attack);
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
			cb.setAttr("aria-label", TC("statblock.lairOnly"));
		}
		if (boxes.recharge) cb.setAttr("aria-label", TC("statblock.rechargeSpent"));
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
 * Los PG actuales o temporales (1.10, paso 12a). Con `onHp`, un clic pone un campo en su sitio: Intro o salir de él lo
 * guarda (vacío, sin PG) y Escape lo deja como estaba.
 */
function hpValue(host: HTMLElement, key: "hp" | "tempHp", label: string, text: string, onHp?: OnHp): void {
	if (!onHp) return host.appendText(text);
	const value = host.createSpan({ cls: "strakes-stat-hp-value", text, attr: { role: "button", tabindex: "0", "aria-label": TC("statblock.hpEdit", { label }) } });
	const start = /^-?\d+$/.exec(text)?.[0] ?? "";
	const edit = () => {
		const input = host.createEl("input", { type: "text", cls: "strakes-stat-hp-input", attr: { inputmode: "numeric", "aria-label": label } });
		input.value = start;
		let done = false;
		const finish = (save: boolean) => {
			if (done) return;
			done = true;
			const typed = input.value.trim();
			input.replaceWith(value);
			if (!save || typed === start) return;
			if (typed && !(key === "hp" ? /^-?\d+$/ : /^\d+$/).test(typed)) return void notify(T("encounters.invalidNumber"));
			onHp(key, typed ? parseInt(typed, 10) : null);
		};
		for (const type of ["mousedown", "click"] as const) input.addEventListener(type, (ev) => ev.stopPropagation());
		input.addEventListener("blur", () => finish(true));
		input.addEventListener("keydown", (ev) => {
			ev.stopPropagation();
			if (ev.key !== "Enter" && ev.key !== "Escape") return;
			ev.preventDefault();
			finish(ev.key === "Enter");
		});
		value.replaceWith(input);
		input.focus();
		input.select();
	};
	value.addEventListener("mousedown", (ev) => ev.stopPropagation());
	value.addEventListener("click", (ev) => {
		ev.stopPropagation();
		edit();
	});
	value.addEventListener("keydown", (ev) => {
		if (ev.key !== "Enter" && ev.key !== " ") return;
		ev.preventDefault();
		ev.stopPropagation();
		edit();
	});
}

/**
 * Un contador en vez de casillas (1.10, paso 7; maqueta 5.3): «[ 3 ] / 5», lo que queda, o, con `countUsed`, «[ 2 ] de
 * 5 usados», con el estilo «Texto» detrás del número (2026-12-14: la palabra delante, junto al nombre de la entrada,
 * parecía parte de él). Se cambia escribiendo; se guarda lo gastado, como con las casillas. En Live Preview se paran el
 * clic y las teclas, para no entrar a editar el bloque.
 */
function renderCount(boxes: Boxes, onUse?: (ref: UseRef, used: number) => void): HTMLElement {
	const span = createSpan("strakes-stat-boxes strakes-stat-count");
	// Lo conseguido (las salvaciones contra la muerte): lo marcado, sin «usados».
	const used = boxes.countUsed === true || boxes.gained !== undefined;
	const left = span.createEl("input", {
		type: "number",
		cls: "strakes-stat-count-input",
		attr: { min: "0", max: String(boxes.total), "aria-label": boxes.gained ?? TC(used ? "statblock.usedLabel" : "statblock.usesLeft") },
	});
	left.value = String(used ? boxes.used : boxes.total - boxes.used);
	if (!onUse) left.disabled = true;
	for (const type of ["mousedown", "click", "keydown"]) left.addEventListener(type, (ev) => ev.stopPropagation());
	left.addEventListener("change", () => {
		const n = Math.min(boxes.total, Math.max(0, Math.round(Number(left.value)) || 0));
		left.value = String(n);
		onUse?.(boxes.ref, used ? n : boxes.total - n);
	});
	if (used && boxes.gained === undefined) span.createSpan({ cls: "strakes-stat-as-text", text: TC("statblock.usedOfTotal", { count: boxes.total }) });
	else span.appendText(` / ${boxes.total}`);
	return span;
}
