
/**
 * Apariencia de una plantilla (1.6, paso 3; aprobada por el desarrollador el 2026-12-02): fuentes, tamaños, grosor,
 * versalitas, cursiva y color de cada texto, y el marco (fondo, borde, barra, líneas y ancho de columna). Lo
 * que no se escribe es lo del tema. El dibujo (`render.ts`) pone el resultado de `appearanceCss` en el statblock: las
 * variables de CSS (con `setCssProps`) y unas clases; los estilos («Statblocks» de `styles.css`) usan cada variable y,
 * si no está, lo de siempre. Sin apariencia no hay variables ni clases: el HTML es el de antes.
 *
 * - **Colores:** los del tema (`accent`, `text`, `muted` y la paleta de Obsidian: `red`, `orange`, `yellow`, `green`,
 *   `cyan`, `blue`, `purple`, `pink`), que cambian con el modo claro u oscuro, o uno propio en hexadecimal
 *   (`#e69a28`, también con transparencia), igual en los dos modos. Lo demás se ignora.
 * - **Tamaños:** relativos al texto de la nota (1 = el normal; 1.8 = casi el doble), también el ancho de columna y la
 *   altura mínima (en veces el tamaño de la letra de la nota). Los de los textos van como `calc(var(--sb-base-size) * n)`:
 *   `--sb-base-size` es la letra de la nota, fijada en el statblock (`@property` en `styles.css`), así que un texto
 *   dentro de otro no se multiplica (una etiqueta dentro de una línea de valor).
 * - **Cada texto, por su cuenta** (2026-12-04, pedido por el desarrollador): lo que no se cambia es lo del tema, no lo
 *   del texto de alrededor; `text` es solo el de las entradas, las introducciones y los textos fijos.
 * - **Fuentes:** un nombre; si no está instalada, la del tema.
 */

/** El estilo de un texto del statblock. */
export interface TextAppearance {
	font?: string;
	size?: number;
	weight?: number;
	smallCaps?: boolean;
	italic?: boolean;
	color?: string;
	/**
	 * «Igual a Texto» (1.10, paso 5; maqueta 12): toma todo lo del Texto (y lo sigue si cambia); lo demás de este estilo
	 * no cuenta. El Texto no la tiene.
	 */
	sameAsText?: boolean;
}

/** Lo de cada opción de un estilo en el Texto sin cambiar (lo que hereda de la nota), para «Igual a Texto». */
const TEXT_DEFAULTS = { font: "var(--font-text)", size: "var(--sb-base-size)", weight: "normal", variant: "normal", style: "normal", color: "var(--text-normal)" } as const;

export interface TemplateAppearance {
	/** El nombre. */
	title?: TextAppearance;
	/** La línea de tipo. */
	subtitle?: TextAppearance;
	/** Los títulos de sección y de los plegables; `lineBelow`: una línea debajo, como en los libros. */
	heading?: TextAppearance & { lineBelow?: boolean };
	/** Las etiquetas («CA», «Sentidos») y las abreviaturas de la tabla de características. */
	label?: TextAppearance;
	/**
	 * Las etiquetas de los valores con estilo «Cuadro» (encima del cuadro: «CA», «Tamaño» en la tarjeta). Separadas de
	 * `label` el 2026-12-06 (pedido del desarrollador, para poder cambiarlas por su cuenta). Sin cambiar, pequeñas y en
	 * versalitas.
	 */
	boxLabel?: TextAppearance;
	/** Los valores y el texto de las entradas (todo lo demás). */
	text?: TextAppearance;
	/**
	 * El nombre de cada entrada (rasgos, acciones, conjuros…), delante de su texto: «***Multiataque:***». Pedido por el
	 * desarrollador el 2026-12-06, para cambiarlo por su cuenta. Solo el nombre que pone el dibujo, no las negritas
	 * cursivas de dentro del texto. Por su cuenta: sin cambiar, lo del tema en negrita y cursiva, no lo del texto.
	 */
	entryName?: TextAppearance;
	/**
	 * Paso 4c: los valores de las propiedades y de las tablas de características y habilidades (no el texto de las
	 * entradas), para que la cabecera de 2014 vaya en rojo y las entradas en el color del texto. Sin cambiar, como el texto
	 * (sus propios valores por defecto, no los de `text`: 1.10, paso 11c.3d, E1).
	 */
	value?: TextAppearance;
	/** Lo resaltado de los ataques y salvaciones (por defecto, el color de acento). */
	highlight?: TextAppearance;
	/**
	 * 2026-12-04: las propiedades con estilo «Texto grande» (el VD de la tarjeta). Sin cambiar, la fuente, el grosor y el
	 * color del encabezado 2 del tema y, desde el paso 11c.3d (D11), el tamaño de los títulos de sección (el encabezado 4).
	 */
	large?: TextAppearance;
	/**
	 * «Recuperación y origen» (1.10, paso 6; desde el 11c.3d, E6): las líneas de recuperación debajo del nombre de una
	 * entrada, su origen y lo de detrás de un valor grande o en cuadro. Sin cambiar, como el texto pero en gris.
	 */
	recovery?: TextAppearance;
	/** 1.10, paso 7: el nombre de los contadores de una entrada, también en las filas de las tarjetas (11c.3d, E4). Sin cambiar, como el texto en negrita. */
	counter?: TextAppearance;
	/**
	 * «Nombres de opción» (1.10, paso 11c.3d, E7): los de las opciones de clase desplegadas y plegadas (con «Solo los
	 * nombres», con `text`). Sin cambiar, como el texto en negrita y cursiva.
	 */
	optionName?: TextAppearance;
	background?: string;
	/** Grosor y redondeo en píxeles. */
	border?: { color?: string; width?: number; radius?: number };
	/** La barra de arriba y de abajo (la de los statblocks de 2014); grosor en píxeles. */
	bar?: { color?: string; width?: number };
	/**
	 * Las líneas separadoras (y la de bajo los títulos); grosor en píxeles. `fullWidth` (paso 4): las separadoras llegan
	 * hasta el borde aunque haya margen interior (las de una tarjeta).
	 */
	lines?: { color?: string; width?: number; fullWidth?: boolean };
	/** Ancho de cada columna, en veces el tamaño de la letra de la nota. */
	columnWidth?: number;
	/** «Margen interior» (2026-12-06): el espacio entre el marco (fondo, borde o barra) y el texto, en veces el de siempre (12 × 16 px). Las Tarjetas, 0,5. */
	padding?: number;
	/** Altura mínima (paso 4), en veces el tamaño de la letra de la nota: una tarjeta que crece si no cabe. */
	minHeight?: number;
	/** Los cuadros de los valores (paso 4: estilo «cuadro» y tabla en cuadros): su fondo (por defecto, el gris del tema). */
	boxes?: { background?: string };
	/**
	 * Iconos de acción tras el título de cada sección (paso 4; por plantilla, pedido del desarrollador el 2026-12-02):
	 * Acción ■ verde, Acción adicional ▲ naranja, Reacción ◆ morado, Acción legendaria ★ amarillo y Acción de guarida
	 * ⬢ rojo. Rasgos y Conjuros, sin icono.
	 */
	icons?: boolean;
	/** Las casillas de usos (paso 4b): casillas (por defecto) o círculos (`circle`), que se marcan igual. */
	counters?: "checkbox" | "circle";
	/** «Daño y curación» (1.10, paso 10a; maqueta 13): el estilo de los daños y las curaciones marcados. */
	damage?: DamageAppearance;
}

/**
 * El estilo de los daños y las curaciones (`.strakes-dmg`: las frases de los ataques, las palabras de las defensas, lo
 * resaltado a mano que nombre un tipo y los campos «Daño» y «Curación» de los conjuros). Tras la segunda prueba (pedido
 * del desarrollador el 2026-12-14), un estilo como los de texto: fuente, tamaño, grosor, versalitas y cursiva (lo
 * que no se cambia, lo del texto en el que está: el «Resaltado» en las frases) y el color al final.
 */
export interface DamageAppearance {
	font?: string;
	size?: number;
	weight?: number;
	smallCaps?: boolean;
	italic?: boolean;
	/**
	 * El color: sin color (por defecto), `highlight` (el del «Resaltado» en toda la ficha; pedido del desarrollador tras
	 * probar el paso 11c.3d), `red` (el daño en rojo y la curación en verde) o `type` (cada tipo con el suyo). Los de
	 * `red` y `type` son de los ajustes, no de la plantilla (1.10, paso 11c.3d, D10; `damageColors.ts`).
	 */
	colors?: DamageColorMode;
}

/** Los modos de color de «Daño y curación» (sin color: ninguno). */
export const DAMAGE_COLOR_MODES = ["highlight", "red", "type"] as const;
export type DamageColorMode = (typeof DAMAGE_COLOR_MODES)[number];
export const isDamageColorMode = (v: unknown): v is DamageColorMode => (DAMAGE_COLOR_MODES as readonly unknown[]).includes(v);

const THEME_COLORS: Record<string, string> = {
	accent: "var(--text-accent)",
	text: "var(--text-normal)",
	muted: "var(--text-muted)",
	red: "var(--color-red)",
	orange: "var(--color-orange)",
	yellow: "var(--color-yellow)",
	green: "var(--color-green)",
	cyan: "var(--color-cyan)",
	blue: "var(--color-blue)",
	purple: "var(--color-purple)",
	pink: "var(--color-pink)",
};

/** Un color de la plantilla en CSS: uno del tema o un hexadecimal; lo demás, nada. */
export function cssColor(c: unknown): string | undefined {
	if (typeof c !== "string") return undefined;
	const v = c.trim().toLowerCase();
	if (THEME_COLORS[v]) return THEME_COLORS[v];
	return /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(v) ? v : undefined;
}

const num = (n: unknown, min: number, max: number): number | undefined => (typeof n === "number" && Number.isFinite(n) && n >= min && n <= max ? n : undefined);
/** Un número para CSS, sin decimales de más («1.8», no «1.8000000000000003»). */
const css = (n: number) => String(Math.round(n * 10000) / 10000);

/** La fuente de detrás si la elegida no está instalada, para cada texto (la que tendría sin apariencia). */
const FONT_FALLBACK: Record<TextPart, string> = {
	title: "var(--h2-font)",
	subtitle: "var(--font-text)",
	heading: "var(--h4-font)",
	label: "var(--font-text)",
	boxLabel: "var(--font-text)",
	text: "var(--font-text)",
	entryName: "var(--font-text)",
	value: "var(--font-text)",
	highlight: "var(--font-text)",
	large: "var(--h2-font)",
	recovery: "var(--font-text)",
	counter: "var(--font-text)",
	optionName: "var(--font-text)",
};
export type TextPart = "title" | "subtitle" | "heading" | "label" | "boxLabel" | "text" | "entryName" | "value" | "highlight" | "large" | "recovery" | "counter" | "optionName";
export const TEXT_PARTS: readonly TextPart[] = ["title", "subtitle", "heading", "label", "boxLabel", "text", "entryName", "value", "highlight", "large", "recovery", "counter", "optionName"];

/** Las familias genéricas de CSS: van sin comillas (entre comillas serían el nombre de una fuente que no existe). */
const GENERIC_FONTS = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong"]);
/**
 * La fuente escrita en la apariencia, para CSS: sin comillas ni lo que rompería la regla, cada nombre de una lista
 * («Georgia, serif», 2026-12-06; antes la lista entera era un solo nombre y no valía) entre comillas, y las familias
 * genéricas sin ellas.
 */
function fontList(v: string): string {
	return v
		.replace(/["'\\;{}()]/g, "")
		.split(",")
		.map((x) => x.trim())
		.filter((x) => x)
		.map((x) => (GENERIC_FONTS.has(x.toLowerCase()) ? x.toLowerCase() : `"${x}"`))
		.join(", ");
}

/** Las variables de CSS (`--sb-…`) y las clases del statblock para una apariencia. */
export function appearanceCss(a: TemplateAppearance | undefined): { props: Record<string, string>; classes: string[] } {
	const props: Record<string, string> = {};
	const classes: string[] = [];
	if (!a) return { props, classes };
	for (const part of TEXT_PARTS) {
		const t = a[part];
		if (!t) continue;
		// Cada opción, la del Texto (o la que tiene el Texto sin cambiar): así lo sigue si cambia.
		if (t.sameAsText && part !== "text") {
			for (const [k, d] of Object.entries(TEXT_DEFAULTS)) props[`--sb-${part}-${k}`] = `var(--sb-text-${k}, ${d})`;
			continue;
		}
		const font = typeof t.font === "string" ? fontList(t.font) : "";
		if (font) props[`--sb-${part}-font`] = `${font}, ${FONT_FALLBACK[part]}`;
		const size = num(t.size, 0.3, 5);
		if (size !== undefined) props[`--sb-${part}-size`] = `calc(var(--sb-base-size) * ${css(size)})`;
		const weight = num(t.weight, 100, 900);
		if (weight !== undefined) props[`--sb-${part}-weight`] = String(Math.round(weight));
		if (typeof t.smallCaps === "boolean") props[`--sb-${part}-variant`] = t.smallCaps ? "small-caps" : "normal";
		if (typeof t.italic === "boolean") props[`--sb-${part}-style`] = t.italic ? "italic" : "normal";
		const color = cssColor(t.color);
		if (color) props[`--sb-${part}-color`] = color;
	}
	if (a.heading?.lineBelow) classes.push("has-heading-line");

	const background = cssColor(a.background);
	if (background) props["--sb-background"] = background;
	const border = a.border && { color: cssColor(a.border.color), width: num(a.border.width, 0, 50), radius: num(a.border.radius, 0, 100) };
	if (border?.color) props["--sb-border-color"] = border.color;
	if (border?.width !== undefined) props["--sb-border-width"] = `${css(border.width)}px`;
	if (border?.radius !== undefined) props["--sb-border-radius"] = `${css(border.radius)}px`;
	// Con color y sin grosor, de 1 px (lo pone el CSS); con grosor 0, sin borde.
	const hasBorder = !!border && (border.width ?? (border.color ? 1 : 0)) > 0;
	if (hasBorder) classes.push("has-border");
	const bar = a.bar && { color: cssColor(a.bar.color), width: num(a.bar.width, 0, 50) };
	// Con color y sin grosor, de 4 px (lo pone el CSS); con grosor 0, sin barra.
	const hasBar = !!bar && (bar.width ?? (bar.color ? 4 : 0)) > 0;
	if (hasBar) {
		classes.push("has-bar");
		if (bar.color) props["--sb-bar-color"] = bar.color;
		if (bar.width !== undefined) props["--sb-bar-width"] = `${css(bar.width)}px`;
	}
	// Con fondo, borde o barra, un margen interior para que el texto no toque el borde.
	if (background || hasBorder || hasBar) classes.push("has-frame");
	const lines = a.lines && { color: cssColor(a.lines.color), width: num(a.lines.width, 0, 50) };
	if (lines?.color) props["--sb-lines-color"] = lines.color;
	if (lines?.width !== undefined) props["--sb-lines-width"] = `${css(lines.width)}px`;
	if (a.lines?.fullWidth) classes.push("has-full-lines");
	const minHeight = num(a.minHeight, 1, 500);
	if (minHeight !== undefined) props["--sb-min-height"] = `${css(minHeight)}em`;
	const boxes = cssColor(a.boxes?.background);
	if (boxes) props["--sb-box-background"] = boxes;
	if (a.icons) classes.push("has-icons");
	if (a.counters === "circle") classes.push("has-circles");
	// Daño y curación (1.10, paso 10a): su letra, la clase del modo de color y, de los colores cambiados, su variable.
	const dmg = a.damage;
	if (dmg) {
		const font = typeof dmg.font === "string" ? fontList(dmg.font) : "";
		if (font) props["--sb-damage-font"] = `${font}, var(--font-text)`;
		const size = num(dmg.size, 0.3, 5);
		if (size !== undefined) props["--sb-damage-size"] = `calc(var(--sb-base-size) * ${css(size)})`;
		const weight = num(dmg.weight, 100, 900);
		if (weight !== undefined) props["--sb-damage-weight"] = String(Math.round(weight));
		if (typeof dmg.smallCaps === "boolean") props["--sb-damage-variant"] = dmg.smallCaps ? "small-caps" : "normal";
		if (typeof dmg.italic === "boolean") props["--sb-damage-style"] = dmg.italic ? "italic" : "normal";
		if (isDamageColorMode(dmg.colors)) classes.push(`has-damage-${dmg.colors}`);
	}
	const padding = num(a.padding, 0, 5);
	if (padding !== undefined) props["--sb-padding"] = css(padding);
	const column = num(a.columnWidth, 5, 200);
	if (column !== undefined) {
		const w = css(column);
		props["--sb-width-1"] = `${w}em`;
		props["--sb-width-2"] = `calc(${w}em * 2 + var(--size-4-8))`;
		// 1.10, paso 6b: tres y cuatro columnas.
		props["--sb-width-3"] = `calc(${w}em * 3 + var(--size-4-8) * 2)`;
		props["--sb-width-4"] = `calc(${w}em * 4 + var(--size-4-8) * 3)`;
	}
	return { props, classes };
}

/**
 * La apariencia leída de un JSON (los ajustes o «Importar»; paso 5): solo lo conocido y de su tipo. Los valores no se
 * comprueban aquí (un color o un tamaño fuera de rango): `appearanceCss` ya los ignora. Sin nada, undefined.
 */
export function normalizeAppearance(raw: unknown): TemplateAppearance | undefined {
	const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
	const a = obj(raw);
	if (!a) return undefined;
	/** Las claves de `keys` que tienen el tipo pedido; sin ninguna, undefined. */
	const part = (v: unknown, keys: Record<string, "string" | "number" | "boolean">): Record<string, unknown> | undefined => {
		const o = obj(v);
		if (!o) return undefined;
		const out: Record<string, unknown> = {};
		for (const [k, type] of Object.entries(keys)) if (typeof o[k] === type) out[k] = o[k];
		return Object.keys(out).length ? out : undefined;
	};
	const TEXT = { font: "string", size: "number", weight: "number", smallCaps: "boolean", italic: "boolean", color: "string" } as const;
	const out: Record<string, unknown> = {};
	for (const p of TEXT_PARTS) {
		const keys = p === "text" ? TEXT : { ...TEXT, sameAsText: "boolean" as const };
		const t = part(a[p], p === "heading" ? { ...keys, lineBelow: "boolean" } : keys);
		if (t) out[p] = t;
	}
	const border = part(a.border, { color: "string", width: "number", radius: "number" });
	const bar = part(a.bar, { color: "string", width: "number" });
	const lines = part(a.lines, { color: "string", width: "number", fullWidth: "boolean" });
	const boxes = part(a.boxes, { background: "string" });
	if (border) out.border = border;
	if (bar) out.bar = bar;
	if (lines) out.lines = lines;
	if (boxes) out.boxes = boxes;
	if (typeof a.background === "string") out.background = a.background;
	if (typeof a.icons === "boolean") out.icons = a.icons;
	for (const k of ["columnWidth", "minHeight", "padding"]) if (typeof a[k] === "number") out[k] = a[k];
	if (a.counters === "checkbox" || a.counters === "circle") out.counters = a.counters;
	const damage: Record<string, unknown> = part(a.damage, { font: "string", size: "number", weight: "number", smallCaps: "boolean", italic: "boolean" }) ?? {};
	const colors = obj(a.damage)?.colors;
	if (isDamageColorMode(colors)) damage.colors = colors;
	if (Object.keys(damage).length) out.damage = damage;
	return Object.keys(out).length ? out : undefined;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

const STYLE_KEYS = ["font", "size", "weight", "smallCaps", "italic", "color"] as const;

/** Activa «Igual a Texto» en un estilo (1.10, paso 5): sus valores de texto se borran; lo demás (la línea) se queda. */
export function setSameAsText(t: { appearance?: TemplateAppearance }, part: TextPart): void {
	if (part === "text") return;
	for (const k of STYLE_KEYS) setAppearanceValue(t, [part, k], undefined);
	setAppearanceValue(t, [part, "sameAsText"], true);
}

/**
 * Quita «Igual a Texto» de un estilo (1.10, paso 5; maqueta 12): se queda con lo que se ve en el Texto, escrito en sus
 * opciones para que nada cambie a la vista, aunque venga del tema (si no, el Nombre volvería a ser grande). De cada
 * opción, la del Texto si la tiene y si no la medida en la vista previa (`seen`; el tamaño, en px, pasa a veces `base`).
 */
export function unsetSameAsText(
	t: { appearance?: TemplateAppearance },
	part: TextPart,
	seen: { font?: string; size?: number; weight?: number; smallCaps?: boolean; italic?: boolean; color?: string } | undefined,
	base: number | undefined,
): void {
	if (part === "text") return;
	setAppearanceValue(t, [part, "sameAsText"], undefined);
	const text = t.appearance?.text ?? {};
	const size = seen?.size !== undefined && base ? Math.round((seen.size / base) * 100) / 100 : undefined;
	const values = { font: seen?.font, size, weight: seen?.weight, smallCaps: seen?.smallCaps, italic: seen?.italic, color: seen?.color };
	for (const k of STYLE_KEYS) setAppearanceValue(t, [part, k], text[k] ?? values[k]);
}

/** El valor de una opción de la apariencia (`path`: `["title", "size"]`…), o undefined (la del tema). */
export function appearanceValue(a: TemplateAppearance | undefined, path: readonly string[]): unknown {
	let o: unknown = a;
	for (const k of path) o = isObj(o) ? o[k] : undefined;
	return o;
}

/**
 * Cambia una opción de la apariencia de una plantilla (paso 5c, el editor). `undefined` la borra («Del tema»), y lo que
 * queda vacío también (un grupo sin nada, la apariencia entera): la plantilla guardada solo lleva lo cambiado.
 */
export function setAppearanceValue(t: { appearance?: TemplateAppearance }, path: readonly string[], value: unknown): void {
	if (!path.length) return;
	const root: Obj = isObj(t.appearance) ? t.appearance : {};
	const chain: Obj[] = [root];
	for (const k of path.slice(0, -1)) {
		const parent = chain[chain.length - 1];
		const next = isObj(parent[k]) ? parent[k] : (parent[k] = {});
		chain.push(next);
	}
	const last = path[path.length - 1];
	if (value === undefined) delete chain[chain.length - 1][last];
	else chain[chain.length - 1][last] = value;
	// Lo vacío, de dentro afuera.
	for (let i = chain.length - 1; i > 0; i--) if (!Object.keys(chain[i]).length) delete chain[i - 1][path[i - 1]];
	if (Object.keys(root).length) t.appearance = root;
	else delete t.appearance;
}
