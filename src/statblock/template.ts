import type { TemplateAppearance } from "./appearance";
import type { EntrySection } from "./data";
import { BUILTIN_PRESET, Hideable, presetFor, PresetSettings, shows, StatblockItem, StatblockPreset } from "./presets";

/**
 * Plantillas de los statblocks (1.6, paso 1; modelo aprobado por el desarrollador el 2026-12-02): cómo se colocan
 * los campos. Una plantilla es su nombre, las columnas, los metros y un **árbol de bloques** (`Block`); los valores
 * de los campos los calcula `layout.ts` (el catálogo: `FIELD_IDS` y `fieldValues`) y `render.ts` los dibuja
 * recorriendo el árbol.
 *
 * Mientras no hay editor (llega en el paso 5), los presets de los ajustes siguen valiendo: cada uno se traduce al
 * vuelo a una plantilla (`templateFromPreset`) con el mismo dibujo que tenía. «D&D 2024» es la plantilla de serie
 * (`BUILTIN_TEMPLATE`), y su preset traducido da exactamente esa plantilla (lo comprueba un test).
 */

/** Los campos que muestra un bloque «propiedad» (etiqueta y valor). */
export const FIELD_IDS = ["ac", "initiative", "hp", "pb", "speed", "size", "saves", "skills", "vulnerabilities", "resistances", "immunities", "damageImmunities", "conditionImmunities", "gear", "senses", "languages", "challenge"] as const;
export type FieldId = (typeof FIELD_IDS)[number];

/** Las secciones de entradas (rasgos, acciones…) y la de lanzamiento de conjuros. */
export type SectionId = EntrySection | "spellcasting";

/**
 * Un campo con su etiqueta: «**CA** 17 (armadura natural)». Opciones (1.6, pasos 1 y 2):
 * - del valor, que salen del **primer** bloque del campo en la plantilla: `passive` (Sentidos: con la Percepción
 *   pasiva), `cr`, `xp` y `xpLair` (Desafío: el VD, los PX y los PX en la guarida), `ifMissing` (lo que se escribe
 *   si el campo está vacío: los Idiomas, «—») y `hideEmpty` (con «no», un campo vacío sin `ifMissing` se escribe
 *   con «—»);
 * - de cada bloque: `label` (una etiqueta propia, que no se traduce) y `lineAfter` (una línea separadora detrás);
 * - del dibujo (paso 4): `style` (`line`, «**CA** 17», el de siempre; `box`, la etiqueta pequeña encima y el valor en
 *   un cuadro; `corner`, solo el valor, grande, al final de su fila y con una raya a la izquierda: el VD de una
 *   tarjeta) y `align` (`end`: un cuadro que ocupa lo que queda de la fila, alineado a la derecha).
 * Las opciones de sí o no que no se escriben valen «sí», salvo `lineAfter` («no»).
 */
export interface PropertyBlock {
	type: "property";
	field: FieldId;
	passive?: boolean;
	cr?: boolean;
	xp?: boolean;
	xpLair?: boolean;
	ifMissing?: string;
	hideEmpty?: boolean;
	label?: string;
	lineAfter?: boolean;
	style?: "line" | "box" | "corner";
	align?: "start" | "end";
	/** Desafío (paso 4c): `2014`, los PX detrás de su número, «10 (5900 PX)», en lugar de «10 (PX 5900)». */
	xpStyle?: "2024" | "2014";
}

/**
 * Una sección de entradas: `intro` (la introducción de las legendarias), `label` (un título propio), `lineAfter` y
 * `atBottom` (paso 4: pegada al pie del statblock; solo se nota si es más alto que lo que lleva, con la altura mínima
 * de la apariencia, y con una columna).
 */
export interface SectionBlock {
	type: "section";
	field: SectionId;
	intro?: boolean;
	label?: string;
	lineAfter?: boolean;
	atBottom?: boolean;
	/** Paso 4b: cada entrada como su propia tarjeta (nombre arriba, con sus casillas e icono, y el texto debajo). */
	cards?: boolean;
	/** Paso 4c: sin título (los rasgos de 2014 van detrás de las líneas, sin «Rasgos»). */
	showTitle?: boolean;
}

/**
 * Una sola entrada (paso 4b), elegida por su nombre en una sección (sin distinguir mayúsculas; vale el nombre sin su
 * paréntesis). Ya no sale en su sección (decidido el 2026-12-02). Si no existe (o se renombra), no se dibuja nada.
 * `card`: como tarjeta.
 */
export interface EntryBlock {
	type: "entry";
	section: SectionId;
	name: string;
	card?: boolean;
}

/**
 * Los bloques de una plantilla:
 * - `group`: bloques seguidos; con `keepTogether`, no se parten entre columnas (la cabecera); sin él, cada línea
 *   por separado (las líneas de Habilidades… Desafío);
 * - `grid`: una rejilla de `columns` columnas, por filas (CA e Iniciativa, PG y BC); una fila vacía no se dibuja;
 * - `inline`: bloques uno al lado del otro, en fila (pasan a la línea siguiente si no caben);
 * - `title` y `subtitle`: el nombre (`size`: el tamaño de encabezado del tema, de 1 a 6; por defecto, 2) y la línea
 *   de tipo;
 * - `property`: un campo con su etiqueta (`PropertyBlock`);
 * - `space`: una casilla vacía en una rejilla (para no mover la de al lado);
 * - `line`: una línea separadora;
 * - `text`: un texto fijo, en Markdown;
 * - `abilities`: la tabla de características (`saves`: con la fila de salvaciones; `scores`: con la de puntuaciones;
 *   `style`: `table`, la de siempre; `boxes`, cada característica en su columna con los valores en cuadros, paso 4a;
 *   `2014`, la abreviatura y debajo «10 (+0)», sin salvaciones, paso 4c);
 * - `section`: una sección de entradas (`SectionBlock`);
 * - `collapsible`: bloques que se pliegan bajo un título (`collapsed`: plegado al abrir la nota; por defecto, no);
 * - `entry`: una sola entrada de una sección (`EntryBlock`, paso 4b).
 */
export type Block =
	| { type: "group"; keepTogether?: boolean; blocks: Block[] }
	| { type: "grid"; columns: number; blocks: Block[] }
	| { type: "inline"; blocks: Block[] }
	| { type: "title"; field: "name"; size?: number }
	| { type: "subtitle"; field: "typeLine" }
	| PropertyBlock
	| { type: "space" }
	| { type: "line" }
	| { type: "text"; text: string }
	| { type: "abilities"; saves?: boolean; scores?: boolean; style?: "table" | "boxes" | "2014" }
	| SectionBlock
	| { type: "collapsible"; title: string; collapsed?: boolean; blocks: Block[] }
	| EntryBlock;

/** Los bloques de dentro de un bloque (grupo, rejilla, fila o plegable). */
export const innerBlocks = (b: Block): readonly Block[] => ("blocks" in b ? b.blocks : []);

export type FeetStyle = "word" | "ft" | "symbol";

export interface StatblockTemplate {
	id: string;
	name: string;
	columns: 1 | 2;
	/** Distancias también en metros, entre paréntesis («60 ft. (18 m)»). */
	metric: boolean;
	/** Cómo se escriben los pies (paso 4): la palabra del idioma (por defecto), «ft» o «'». */
	feet?: FeetStyle;
	/**
	 * Paso 4c: las etiquetas largas del plugin, que siguen el idioma («Clase de Armadura», «Puntos de golpe», «Tiradas de
	 * salvación», «Resistencias al daño», «Desafío»…), en lugar de las cortas («CA», «PG», «Salvaciones», «VD»…). Los
	 * campos sin forma larga se quedan con la suya.
	 */
	longLabels?: boolean;
	blocks: Block[];
	/** Fuentes, colores y marco (1.6, paso 3; `appearance.ts`). Sin ella, lo del tema. */
	appearance?: TemplateAppearance;
}

const prop = (field: FieldId, opts: Omit<PropertyBlock, "type" | "field"> = {}): PropertyBlock => ({ type: "property", field, ...opts });

/** Las opciones que el preset oculta, a «false» (las demás no se escriben: valen «sí»). */
function off<K extends string>(p: StatblockPreset, opts: Record<K, Hideable>): Partial<Record<K, false>> {
	const out: Partial<Record<K, false>> = {};
	for (const [k, h] of Object.entries(opts) as [K, Hideable][]) if (!shows(p, h)) out[k] = false;
	return out;
}

/** Lo que hay que poner de cada parte de un preset (`presets.ts`, `STATBLOCK_ITEMS`). */
function presetBlocks(item: StatblockItem, p: StatblockPreset): Block[] {
	switch (item) {
		case "header":
			return [
				{ type: "title", field: "name" },
				{ type: "subtitle", field: "typeLine" },
			];
		case "defense":
			// Lo oculto deja su casilla vacía, para no mover la otra (como hacían los presets).
			return [
				{
					type: "grid",
					columns: 2,
					blocks: [prop("ac"), shows(p, "initiative") ? prop("initiative") : { type: "space" }, prop("hp"), shows(p, "pb") ? prop("pb") : { type: "space" }],
				},
			];
		case "speed":
			return [{ type: "grid", columns: 1, blocks: [prop("speed")] }];
		case "abilities":
			return [shows(p, "saves") ? { type: "abilities" } : { type: "abilities", saves: false }];
		case "senses":
			return shows(p, "senses") ? [prop("senses", off(p, { passive: "passive_perception" }))] : [];
		case "gear":
		case "languages":
			if (!shows(p, item)) return [];
			return [item === "languages" ? prop(item, { ifMissing: "—" }) : prop(item)];
		case "challenge":
			return [prop("challenge", off(p, { cr: "cr", xp: "xp", xpLair: "xp_lair" }))];
		case "skills":
		case "vulnerabilities":
		case "resistances":
		case "immunities":
			return [prop(item)];
		case "legendary_actions":
			return [shows(p, "legendary_header") ? { type: "section", field: item } : { type: "section", field: item, intro: false }];
		default:
			return [{ type: "section", field: item }];
	}
}

const HEAD_ITEMS: readonly StatblockItem[] = ["header", "defense", "speed", "abilities"];
const LINE_ITEMS: readonly StatblockItem[] = ["skills", "vulnerabilities", "resistances", "immunities", "gear", "senses", "languages", "challenge"];

/**
 * Un preset como plantilla, con el mismo dibujo: las partes de la cabecera seguidas forman un grupo que no se parte,
 * las líneas seguidas otro, y cada sección va suelta (es lo que hacía el dibujo con el orden del preset).
 */
export function templateFromPreset(p: StatblockPreset): StatblockTemplate {
	const blocks: Block[] = [];
	let group: { head: boolean; blocks: Block[] } | null = null;
	for (const item of p.order) {
		const own = presetBlocks(item, p);
		if (!own.length) continue;
		const head = HEAD_ITEMS.includes(item);
		if (head || LINE_ITEMS.includes(item)) {
			if (!group || group.head !== head) {
				group = { head, blocks: [] };
				blocks.push(head ? { type: "group", keepTogether: true, blocks: group.blocks } : { type: "group", blocks: group.blocks });
			}
			group.blocks.push(...own);
		} else {
			group = null;
			blocks.push(...own);
		}
	}
	return { id: p.id, name: p.name, columns: p.columns, metric: p.metric, blocks };
}

/** La plantilla de serie: «D&D 2024», la disposición de siempre. Su preset traducido da esto mismo (test). */
export const BUILTIN_TEMPLATE: Readonly<StatblockTemplate> = {
	id: "dnd5e-2024",
	name: "D&D 2024",
	columns: 1,
	metric: false,
	blocks: [
		{
			type: "group",
			keepTogether: true,
			blocks: [
				{ type: "title", field: "name" },
				{ type: "subtitle", field: "typeLine" },
				{ type: "grid", columns: 2, blocks: [prop("ac"), prop("initiative"), prop("hp"), prop("pb")] },
				{ type: "grid", columns: 1, blocks: [prop("speed")] },
				{ type: "abilities" },
			],
		},
		{
			type: "group",
			blocks: [
				prop("skills"),
				prop("vulnerabilities"),
				prop("resistances"),
				prop("immunities"),
				prop("gear"),
				prop("senses"),
				prop("languages", { ifMissing: "—" }),
				prop("challenge"),
			],
		},
		{ type: "section", field: "traits" },
		{ type: "section", field: "spellcasting" },
		{ type: "section", field: "actions" },
		{ type: "section", field: "bonus_actions" },
		{ type: "section", field: "reactions" },
		{ type: "section", field: "legendary_actions" },
		{ type: "section", field: "lair_actions" },
	],
};

/**
 * **Temporal (1.6, paso 2; pedida por el desarrollador el 2026-12-02): se quita en el paso 5**, cuando llegue el
 * editor. Una plantilla con todos los bloques y opciones del paso 2, para verlos en Obsidian antes del editor: se elige
 * con `layout: Prueba de bloques` en la nota (o en el selector del formulario). Sus textos no se traducen: es de prueba.
 */
export const TEST_TEMPLATE: Readonly<StatblockTemplate> = {
	id: "test-blocks",
	name: "Prueba de bloques",
	columns: 2,
	metric: false,
	// Paso 3: una apariencia con casi todo, para verla en Obsidian.
	appearance: {
		title: { font: "Georgia", size: 1.9, weight: 700, color: "red" },
		subtitle: { color: "muted" },
		heading: { font: "Georgia", color: "red", smallCaps: true, lineBelow: true },
		label: { color: "red" },
		text: { size: 0.95 },
		highlight: { color: "green", weight: 700 },
		background: "#e69a2814",
		border: { color: "#e69a28", width: 1, radius: 4 },
		bar: { color: "#e69a28", width: 5 },
		lines: { color: "red", width: 2 },
		shadow: true,
		columnWidth: 22,
		// Paso 4b: casillas como círculos e iconos de acción.
		counters: "circle",
		icons: true,
	},
	blocks: [
		{
			type: "group",
			keepTogether: true,
			blocks: [
				{ type: "title", field: "name", size: 1 },
				{ type: "subtitle", field: "typeLine" },
				// Paso 4b: cuadros con valores en partes («17» y «armadura natural» debajo).
				{ type: "inline", blocks: [prop("ac", { style: "box" }), prop("hp", { label: "Vida", style: "box" }), prop("initiative", { style: "box" })] },
				{ type: "grid", columns: 2, blocks: [prop("speed"), prop("pb")] },
				{ type: "abilities", saves: false, scores: false },
			],
		},
		{ type: "line" },
		{
			type: "group",
			blocks: [
				prop("saves"),
				prop("skills", { lineAfter: true }),
				prop("vulnerabilities", { ifMissing: "ninguna" }),
				prop("resistances"),
				prop("immunities"),
				prop("gear", { hideEmpty: false }),
				prop("senses"),
				prop("languages", { ifMissing: "—" }),
				prop("challenge"),
			],
		},
		{ type: "text", text: "*Plantilla de prueba del paso 2 de la 1.6: se quita en el paso 5.*" },
		// Paso 4b: una entrada suelta como tarjeta (la del tiburón; en los demás statblocks, no sale nada).
		{ type: "entry", section: "traits", name: "Tácticas de manada", card: true },
		{
			type: "collapsible",
			title: "Otras tablas de características",
			collapsed: true,
			blocks: [{ type: "abilities" }, { type: "abilities", saves: false }],
		},
		{ type: "section", field: "traits", label: "Rasgos propios", lineAfter: true },
		{ type: "section", field: "spellcasting" },
		// Paso 4b: cada entrada como tarjeta.
		{ type: "section", field: "actions", cards: true },
		{ type: "section", field: "bonus_actions", cards: true },
		{ type: "section", field: "reactions" },
		{ type: "section", field: "legendary_actions" },
		{ type: "section", field: "lair_actions" },
	],
};

/**
 * Plantilla de serie «Tarjeta» (1.6, paso 4; decidida el 2026-11-29): la tarjeta de formas salvajes del desarrollador
 * («Tiburón de arrecife»), sin su fondo de pergamino. Nombre y VD en la esquina; características en cuadros;
 * CA, Tamaño y Velocidad en cuadros con la etiqueta encima; Habilidades y Sentidos; Rasgos y Acciones con su icono;
 * rayas de borde a borde, ancho fijo y altura mínima, y los pies como «'».
 */
export const CARD_TEMPLATE: Readonly<StatblockTemplate> = {
	id: "card",
	name: "Tarjeta",
	columns: 1,
	metric: false,
	feet: "symbol",
	appearance: {
		title: { size: 1.3, weight: 700 },
		border: { width: 2, radius: 8 },
		lines: { width: 2, fullWidth: true },
		columnWidth: 24,
		minHeight: 34,
		icons: true,
	},
	blocks: [
		{
			type: "group",
			keepTogether: true,
			blocks: [
				{ type: "inline", blocks: [{ type: "title", field: "name" }, prop("challenge", { style: "corner", xp: false, xpLair: false })] },
				{ type: "line" },
				{ type: "abilities", style: "boxes", saves: false },
				{ type: "inline", blocks: [prop("ac", { style: "box" }), prop("size", { style: "box" }), prop("speed", { style: "box", align: "end" })] },
			],
		},
		{ type: "line" },
		{ type: "group", blocks: [prop("skills"), prop("senses")] },
		{ type: "line" },
		{ type: "section", field: "traits", lineAfter: true },
		{ type: "section", field: "actions" },
		{ type: "section", field: "bonus_actions" },
		{ type: "section", field: "reactions" },
	],
};

/**
 * Plantilla de serie «D&D 2014» (1.6, paso 4c; decidida el 2026-11-29): la disposición de los statblocks de 2014.
 * Nombre y tipo; CA, PG y Velocidad en líneas; la tabla «FUE 10 (+0)»; Tiradas de salvación… Desafío, con las
 * inmunidades al daño y a condiciones por separado y los PX detrás del VD; los rasgos y los conjuros sin título; y las
 * acciones con su título subrayado. Etiquetas largas, en el idioma del plugin. Colores del tema: rojo para el nombre, los
 * títulos y las líneas, y las barras naranjas (etiquetas y valores, en el color del texto). Las frases de los ataques siguen en el
 * formato de 2024 (decidido el 2026-12-02).
 */
export const DND2014_TEMPLATE: Readonly<StatblockTemplate> = {
	id: "dnd5e-2014",
	name: "D&D 2014",
	columns: 1,
	metric: false,
	longLabels: true,
	appearance: {
		title: { color: "red", weight: 700 },
		heading: { color: "red", lineBelow: true },
		// Sin etiquetas ni valores en rojo (2026-12-02): en los libros van en un rojo oscuro; con el rojo del tema, más
		// vivo, la cabecera entera en rojo se veía rara (lo vio el desarrollador). Siguen en rojo el nombre, los títulos y
		// las líneas.
		bar: { color: "orange", width: 4 },
		lines: { color: "red", width: 2 },
	},
	blocks: [
		{
			type: "group",
			keepTogether: true,
			blocks: [
				{ type: "title", field: "name" },
				{ type: "subtitle", field: "typeLine" },
				{ type: "line" },
				prop("ac"),
				prop("hp"),
				prop("speed"),
				{ type: "line" },
				{ type: "abilities", style: "2014" },
				{ type: "line" },
			],
		},
		{
			type: "group",
			blocks: [
				prop("saves"),
				prop("skills"),
				prop("vulnerabilities"),
				prop("resistances"),
				prop("damageImmunities"),
				prop("conditionImmunities"),
				prop("senses"),
				prop("languages", { ifMissing: "—" }),
				prop("challenge", { xpStyle: "2014" }),
				prop("pb", { lineAfter: true }),
			],
		},
		{ type: "section", field: "traits", showTitle: false },
		{ type: "section", field: "spellcasting", showTitle: false },
		{ type: "section", field: "actions" },
		{ type: "section", field: "bonus_actions" },
		{ type: "section", field: "reactions" },
		{ type: "section", field: "legendary_actions" },
		{ type: "section", field: "lair_actions" },
	],
};

/** Plantillas que no salen de un preset (hasta el editor del paso 5, donde se elige entre todas): por nombre. */
export const EXTRA_TEMPLATES: readonly Readonly<StatblockTemplate>[] = [DND2014_TEMPLATE, CARD_TEMPLATE, TEST_TEMPLATE];

/** La plantilla de un statblock: la de su propiedad `layout` (por nombre) o la general. */
export function templateFor(s: PresetSettings, name: string | undefined): StatblockTemplate {
	const extra = EXTRA_TEMPLATES.find((t) => t.name.toLowerCase() === name?.trim().toLowerCase());
	if (extra) return extra;
	const preset = presetFor(s, name);
	return preset.id === BUILTIN_PRESET.id ? BUILTIN_TEMPLATE : templateFromPreset(preset);
}

/** El primer bloque «propiedad» de un campo (sus opciones valen para el valor del campo). */
export function propertyBlock(blocks: readonly Block[], field: FieldId): PropertyBlock | undefined {
	for (const b of blocks) {
		if (b.type === "property" && b.field === field) return b;
		const inner = propertyBlock(innerBlocks(b), field);
		if (inner) return inner;
	}
	return undefined;
}

/** Los bloques «entrada» de una plantilla, en orden. */
export function entryBlocks(blocks: readonly Block[]): EntryBlock[] {
	return blocks.flatMap((b) => (b.type === "entry" ? [b] : entryBlocks(innerBlocks(b))));
}

/** El bloque de una sección, si la plantilla la tiene. */
export function sectionBlock(blocks: readonly Block[], field: SectionId): SectionBlock | undefined {
	for (const b of blocks) {
		if (b.type === "section" && b.field === field) return b;
		const inner = sectionBlock(innerBlocks(b), field);
		if (inner) return inner;
	}
	return undefined;
}
