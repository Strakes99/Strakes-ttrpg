import type { TextPart } from "./appearance";

/**
 * Qué grupo de «Apariencia» afecta a lo pulsado en la vista previa del editor de plantillas (1.8, paso 7b; pedido del
 * desarrollador el 2026-12-06): con esa pestaña abierta, un clic en un texto abre el grupo de su estilo; en los bordes y
 * las líneas, «Marco»; en los cuadros, casillas y círculos, «Cuadros y casillas».
 *
 * Los selectores son los de las reglas de `styles.css` que usan las variables de cada texto (`--sb-title-…`); un test
 * (`statblock-look-pick.test.ts`) comprueba que siguen siéndolo. Se sube desde lo pulsado: el primer elemento que
 * coincide manda (el texto de dentro gana al de fuera, como en el CSS). En un mismo elemento, la clase de estilo de un
 * bloque (`strakes-stat-as-…`, «Estilo» de una propiedad) gana a la de siempre, como en el CSS (va con más clases).
 */
export const LOOK_SELECTORS: readonly [TextPart, string][] = [
	// El segundo: un daño resaltado, con la letra del «Resaltado» si no se cambia la del daño (paso 10a).
	// Los de la tarjeta de una opción (J1 de la revisión final del 11c), para que sigan siendo los de `styles.css`.
	[
		"highlight",
		".strakes-stat-hl, .strakes-statblock .strakes-stat-hl.strakes-dmg, .strakes-statblock.has-damage-highlight .strakes-dmg, .strakes-option-card .strakes-stat-hl.strakes-dmg, .strakes-option-card.has-damage-highlight .strakes-dmg",
	],
	["entryName", ".strakes-stat-entry-name"],
	["boxLabel", ".strakes-stat-boxed-label"],
	["label", ".strakes-stat-key, .strakes-stat-ability-label, .strakes-stat-row-label, .strakes-statblock .strakes-stat-data-table th"],
	["large", ".strakes-stat-large"],
	["title", ".strakes-stat-name"],
	["subtitle", ".strakes-stat-subtitle"],
	["heading", ".strakes-stat-section-title"],
	[
		"value",
		".strakes-stat-line, .strakes-stat-top:not(.strakes-stat-spell-stats) > .strakes-stat-top-cell.is-property, .strakes-stat-boxed > .strakes-stat-boxed-value, .strakes-stat-abilities, .strakes-stat-all-skills, .strakes-stat-ability-row, .strakes-stat-ability-small",
	],
	["recovery", ".strakes-stat-recovery, .strakes-stat-origin, .strakes-stat-large-sub, .strakes-stat-boxed-sub, .strakes-stat-dim"],
	["counter", ".strakes-stat-counter-name"],
	["optionName", ".strakes-stat-option-name"],
	["text", ".strakes-stat-entry, .strakes-stat-text, .strakes-stat-rest > summary, .strakes-statblock .strakes-stat-data-table td"],
];

/**
 * «Cuadros y casillas»: los cuadros (estilo «Cuadro» y tablas en cuadros; su fondo), las casillas de usos y los círculos de Ritual,
 * Concentración y componentes (su forma, «Casillas»; tras la primera prueba del paso 7b).
 */
const BOX = ".strakes-stat-box";
const OTHER = `.strakes-stat-boxed-value, .is-boxed, .strakes-stat-mark, ${BOX}`;
/** Las líneas separadoras: «Líneas». */
const LINES = ".strakes-stat-rule, .strakes-stat-vrule";
/** Cualquier texto con estilo propio, para buscar el más cercano a un clic entre líneas. */
const ANY_TEXT = [...LOOK_SELECTORS.map(([, sel]) => sel), '[class*="strakes-stat-as-"]'].join(", ");

type LookGroup = TextPart | "frame" | "lines" | "boxes" | "damage";

/** Un daño o una curación (1.10, paso 10a): su estilo, «Daño y curación», gana al del texto en el que está. */
const DAMAGE = ".strakes-dmg";

/**
 * El texto cuyo estilo lleva un elemento (subiendo desde él hasta `root`), o null si no está dentro de ninguno (un
 * contenedor: una sección, una rejilla, el statblock).
 */
export function textGroupOf(el: Element, root: Element): TextPart | null {
	for (let x: Element | null = el; x && x !== root; x = x.parentElement) {
		const as = [...x.classList].find((c) => c.startsWith("strakes-stat-as-"))?.slice("strakes-stat-as-".length);
		const own = LOOK_SELECTORS.find(([part]) => part === as);
		if (own) return own[0];
		const hit = LOOK_SELECTORS.find(([, sel]) => x.matches(sel));
		if (hit) return hit[0];
	}
	return null;
}

/** La distancia de un punto a la caja de un elemento (0 dentro). */
function distance(el: Element, x: number, y: number): number {
	const r = el.getBoundingClientRect();
	const dx = Math.max(r.left - x, 0, x - r.right);
	const dy = Math.max(r.top - y, 0, y - r.bottom);
	return Math.hypot(dx, dy);
}

function isInside(el: Element, x: number, y: number): boolean {
	const r = el.getBoundingClientRect();
	return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** ¿El punto cae fuera del contenido del statblock (en su borde, su barra o su margen interior)? */
function onFrameEdge(root: Element, x: number, y: number): boolean {
	const r = root.getBoundingClientRect();
	const s = root.win.getComputedStyle(root);
	const n = (v: string) => parseFloat(v) || 0;
	const left = r.left + n(s.borderLeftWidth) + n(s.paddingLeft);
	const right = r.right - n(s.borderRightWidth) - n(s.paddingRight);
	const top = r.top + n(s.borderTopWidth) + n(s.paddingTop);
	const bottom = r.bottom - n(s.borderBottomWidth) - n(s.paddingBottom);
	return x < left || x > right || y < top || y > bottom;
}

/**
 * El grupo de lo pulsado: `el`, el elemento del texto pulsado (`overText`) o, fuera de un texto, el elemento pulsado;
 * `root`, el statblock; `point`, dónde (sin él, no se busca el texto más cercano ni el borde). Fuera del statblock, null.
 * - Sobre un daño o una curación: «Daño y curación» (paso 10a).
 * - Sobre un texto: el de su estilo.
 * - Fuera: una línea separadora, «Líneas»; un cuadro, una casilla o un círculo, «Cuadros y casillas»; el borde, la barra o el
 *   margen interior, «Marco» (1.12, paso 5; antes, los tres eran «Marco y líneas»). **Entre líneas de texto, el texto** (tras la primera prueba: el marco, solo cuando está claro): el
 *   del elemento pulsado o, en un contenedor, el texto más cercano al clic.
 */
export function lookGroupAt(el: Element | null, root: Element, overText: boolean, point?: { x: number; y: number }): LookGroup | null {
	if (!el || !root.contains(el)) return null;
	const damage = el.closest(DAMAGE);
	if (damage && root.contains(damage)) return "damage";
	// Una casilla de usos: en la vista previa está desactivada y el clic lo recibe donde está (1.10, paso 11c.3b, V7).
	if (point && [...el.querySelectorAll(BOX)].some((x) => isInside(x, point.x, point.y))) return "boxes";
	if (overText) return textGroupOf(el, root) ?? "frame";
	if (el.closest(LINES)) return "lines";
	const other = el.closest(OTHER);
	if (other && root.contains(other)) return "boxes";
	if (point && onFrameEdge(root, point.x, point.y)) return "frame";
	const own = textGroupOf(el, root);
	if (own) return own;
	if (!point) return "frame";
	// En un contenedor: el texto más cercano (entre varios igual de cerca, el de más dentro, que va después).
	let best: Element | null = null;
	let bestDistance = Infinity;
	for (const c of el.querySelectorAll(ANY_TEXT)) {
		const d = distance(c, point.x, point.y);
		if (d <= bestDistance) {
			best = c;
			bestDistance = d;
		}
	}
	return (best && textGroupOf(best, root)) ?? "frame";
}

/**
 * ¿El punto está sobre un carácter de texto? Con `caretPositionFromPoint` (el estándar; la tienda marcó como obsoleto
 * `caretRangeFromPoint`, el de antes): el carácter de al lado del cursor y su caja. Devuelve el elemento de ese texto,
 * o null (un hueco, un borde, una línea, o un Obsidian tan antiguo que no lo tiene: entonces manda el elemento pulsado).
 */
export function textElementAt(doc: Document, x: number, y: number): Element | null {
	const pos = typeof doc.caretPositionFromPoint === "function" ? doc.caretPositionFromPoint(x, y) : null;
	const node = pos?.offsetNode;
	if (!pos || !node || node.nodeType !== Node.TEXT_NODE) return null;
	const len = (node.textContent ?? "").length;
	const at = pos.offset;
	for (const start of [at - 1, at]) {
		if (start < 0 || start >= len) continue;
		const r = doc.createRange();
		r.setStart(node, start);
		r.setEnd(node, start + 1);
		for (const box of r.getClientRects()) if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return node.parentElement;
	}
	return null;
}

// ---------------------------------------------------------------- valores que se ven (paso 7b)

/** El estilo que se ve de un texto: tamaño en px, primera fuente, grosor, versalitas, cursiva y color en hexadecimal. */
export interface LookSample {
	size?: number;
	font?: string;
	weight?: number;
	smallCaps?: boolean;
	italic?: boolean;
	color?: string;
}

/**
 * Lo que se ve en la vista previa, para enseñarlo en las opciones sin cambiar de «General» y «Apariencia» (1.8, paso 7b;
 * «16 px (por defecto)», elegido por el desarrollador el 2026-12-06) y los px de las que van en veces («×1,2 (19 px)»).
 * Lo que la vista previa no tiene (sin barra, sin cuadros, sin un texto resaltado) no se mide.
 */
export interface LookMeasured {
	/** La letra de la nota, en px (de ella salen los tamaños en veces, el ancho de columna y la altura mínima). */
	base?: number;
	text: Partial<Record<TextPart, LookSample>>;
	background?: string;
	border?: { color?: string; width?: number };
	radius?: number;
	bar?: { color?: string; width?: number };
	lines?: { color?: string; width?: number };
	/** El margen interior que se ve (vertical, horizontal) y el de siempre (×1), en px. */
	padding?: [number, number];
	paddingUnit?: [number, number];
	boxes?: string;
	/** Un daño o una curación (paso 10a), si la vista previa tiene alguno. */
	damage?: LookSample;
	/** El ancho de una columna y la altura mínima, en px. */
	columnWidth?: number;
	minHeight?: number;
}

const px = (v: string): number | undefined => {
	const n = parseFloat(v);
	return Number.isFinite(n) ? Math.round(n * 10) / 10 : undefined;
};

/** Un color de CSS calculado («rgb(…)», «rgba(…)») en hexadecimal; transparente, nada. */
export function hexColor(v: string): string | undefined {
	const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v.trim());
	if (!m) return undefined;
	const alpha = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
	if (alpha === 0) return undefined;
	const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
	return `#${hex(+m[1])}${hex(+m[2])}${hex(+m[3])}${alpha < 1 ? hex(alpha * 255) : ""}`;
}

/**
 * Un color de CSS (`var(--color-red)`, `var(--sb-dmg-fire)`…) en hexadecimal de seis cifras, para el selector de
 * «Propio» (1.10, paso 10a; pedido del desarrollador: que empiece en el color que se veía). Se calcula en un elemento
 * oculto con la clase del statblock dentro de `parent`, para que le lleguen las variables del tema y de la paleta.
 */
export function resolveColor(parent: HTMLElement, css: string): string | undefined {
	// Guardados por tema (1.10, paso 11c.3e, R1): pedir el color calculado obliga al navegador a recalcular los estilos.
	const key = `${parent.ownerDocument.body.classList.contains("theme-dark") ? "dark" : "light"}|${css}`;
	if (colorCache.has(key)) return colorCache.get(key);
	const box = parent.createDiv("strakes-tpl-measure");
	try {
		const probe = box.createDiv("strakes-statblock");
		probe.setCssStyles({ color: css });
		const hex = hexColor(probe.win.getComputedStyle(probe).color)?.slice(0, 7);
		colorCache.set(key, hex);
		return hex;
	} finally {
		box.remove();
	}
}

const colorCache = new Map<string, string | undefined>();
/** Al cambiar de tema (`css-change`): los colores calculados ya no valen. */
export function clearColorCache(): void {
	colorCache.clear();
}

/** La primera fuente de una lista de CSS, sin comillas. */
export function firstFont(v: string): string | undefined {
	const f = v.split(",")[0]?.trim().replace(/^["']|["']$/g, "");
	return f || undefined;
}

/** Mide la vista previa (`root`, el statblock dibujado). */
function measureLook(root: HTMLElement): LookMeasured {
	const win = root.win;
	const style = (el: Element) => win.getComputedStyle(el);
	const s = style(root);
	const out: LookMeasured = { text: {}, base: px(s.fontSize) };
	const sample = (el: Element): LookSample => {
		const c = style(el);
		return {
			size: px(c.fontSize),
			font: firstFont(c.fontFamily),
			weight: parseInt(c.fontWeight, 10) || undefined,
			smallCaps: c.fontVariantCaps === "small-caps" || c.fontVariant.includes("small-caps"),
			italic: c.fontStyle === "italic" || c.fontStyle.startsWith("oblique"),
			color: hexColor(c.color),
		};
	};
	for (const [part, sel] of LOOK_SELECTORS) {
		const el = root.querySelector(`${sel}, .strakes-stat-as-${part}`);
		if (el) out.text[part] = sample(el);
	}
	const damage = root.querySelector(".strakes-dmg");
	if (damage) out.damage = sample(damage);
	out.background = hexColor(s.backgroundColor);
	out.radius = px(s.borderTopLeftRadius);
	if (root.hasClass("has-border")) out.border = { color: hexColor(s.borderLeftColor), width: px(s.borderLeftWidth) };
	if (root.hasClass("has-bar")) out.bar = { color: hexColor(s.borderTopColor), width: px(s.borderTopWidth) };
	const rule = root.querySelector(".strakes-stat-rule");
	if (rule) {
		const r = style(rule);
		out.lines = { color: hexColor(r.borderTopColor), width: px(r.borderTopWidth) };
	}
	const pad: [number | undefined, number | undefined] = [px(s.paddingTop), px(s.paddingLeft)];
	if (pad[0] !== undefined && pad[1] !== undefined) out.padding = [pad[0], pad[1]];
	const unit: [number | undefined, number | undefined] = [px(s.getPropertyValue("--size-4-3")), px(s.getPropertyValue("--size-4-4"))];
	if (unit[0] !== undefined && unit[1] !== undefined) out.paddingUnit = [unit[0], unit[1]];
	const box = root.querySelector(".strakes-stat-boxed-value");
	if (box) out.boxes = hexColor(style(box).backgroundColor);
	// El ancho de una columna: el del statblock sin el margen ni el borde; con varias (hasta cuatro, 1.10 paso 6b), menos
	// los huecos y entre las columnas.
	const inner = root.clientWidth - (px(s.paddingLeft) ?? 0) - (px(s.paddingRight) ?? 0);
	const gap = px(s.columnGap) ?? 0;
	const count = Math.max(1, parseInt(s.columnCount) || 1);
	if (inner > 0) out.columnWidth = Math.round((inner - (count - 1) * gap) / count);
	out.minHeight = px(s.minHeight) ?? 0;
	return out;
}

/**
 * Los valores **por defecto** (tras la primera prueba del paso 7b: medir la vista previa daba el valor elegido, y
 * «Por defecto» pasaba a decir «200 (por defecto)» al elegir 200). Se mide una copia oculta del statblock dibujado
 * (`wrap`, en `parent` para que le lleguen los mismos estilos y el mismo ancho) sin las variables de la apariencia
 * (`--sb-…`): cada opción, como sin cambiar, con lo demás igual (las clases del marco, la barra o el borde se quedan:
 * su grosor sale el de siempre).
 */
export function measureDefaultLook(parent: HTMLElement, wrap: HTMLElement): LookMeasured | undefined {
	const box = parent.createDiv("strakes-tpl-measure");
	try {
		const ghost = box.appendChild(wrap.cloneNode(true));
		const root = ghost.instanceOf(HTMLElement) ? (ghost.hasClass("strakes-statblock") ? ghost : ghost.querySelector(".strakes-statblock")) : null;
		if (!root?.instanceOf(HTMLElement)) return undefined;
		const vars = Array.from(root.style).filter((name) => name.startsWith("--sb-"));
		root.setCssProps(Object.fromEntries(vars.map((name) => [name, ""])));
		return measureLook(root);
	} finally {
		box.remove();
	}
}
