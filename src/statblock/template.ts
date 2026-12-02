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
export const FIELD_IDS = ["ac", "initiative", "hp", "pb", "speed", "skills", "vulnerabilities", "resistances", "immunities", "gear", "senses", "languages", "challenge"] as const;
export type FieldId = (typeof FIELD_IDS)[number];

/** Las secciones de entradas (rasgos, acciones…) y la de lanzamiento de conjuros. */
export type SectionId = EntrySection | "spellcasting";

/**
 * Un campo con su etiqueta: «**CA** 17 (armadura natural)». Opciones de algunos campos: `passive` (Sentidos: con
 * la Percepción pasiva), `cr`, `xp` y `xpLair` (Desafío: el VD, los PX y los PX en la guarida), `ifMissing` (lo que
 * se escribe si el campo está vacío: los Idiomas, «—»). Las opciones que no se escriben valen «sí».
 */
export interface PropertyBlock {
	type: "property";
	field: FieldId;
	passive?: boolean;
	cr?: boolean;
	xp?: boolean;
	xpLair?: boolean;
	ifMissing?: string;
}

/**
 * Los bloques de una plantilla:
 * - `group`: bloques seguidos; con `keepTogether`, no se parten entre columnas (la cabecera); sin él, cada línea
 *   por separado (las líneas de Habilidades… Desafío);
 * - `grid`: una rejilla de `columns` columnas, por filas (CA e Iniciativa, PG y BC); una fila vacía no se dibuja;
 * - `title` y `subtitle`: el nombre y la línea de tipo;
 * - `property`: un campo con su etiqueta (`PropertyBlock`);
 * - `space`: una casilla vacía en una rejilla (para no mover la de al lado);
 * - `abilities`: la tabla de características (`saves`: con la fila de salvaciones);
 * - `section`: una sección de entradas (`intro`: con la introducción de las legendarias).
 */
export type Block =
	| { type: "group"; keepTogether?: boolean; blocks: Block[] }
	| { type: "grid"; columns: number; blocks: Block[] }
	| { type: "title"; field: "name" }
	| { type: "subtitle"; field: "typeLine" }
	| PropertyBlock
	| { type: "space" }
	| { type: "abilities"; saves?: boolean }
	| { type: "section"; field: SectionId; intro?: boolean };

export interface StatblockTemplate {
	id: string;
	name: string;
	columns: 1 | 2;
	/** Distancias también en metros, entre paréntesis («60 ft. (18 m)»). */
	metric: boolean;
	blocks: Block[];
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

/** La plantilla de un statblock: la de su propiedad `layout` (por nombre) o la general. */
export function templateFor(s: PresetSettings, name: string | undefined): StatblockTemplate {
	const preset = presetFor(s, name);
	return preset.id === BUILTIN_PRESET.id ? BUILTIN_TEMPLATE : templateFromPreset(preset);
}

/** El primer bloque «propiedad» de un campo (sus opciones valen para el valor del campo). */
export function propertyBlock(blocks: readonly Block[], field: FieldId): PropertyBlock | undefined {
	for (const b of blocks) {
		if (b.type === "property" && b.field === field) return b;
		if (b.type === "group" || b.type === "grid") {
			const inner = propertyBlock(b.blocks, field);
			if (inner) return inner;
		}
	}
	return undefined;
}

/** El bloque de una sección, si la plantilla la tiene. */
export function sectionBlock(blocks: readonly Block[], field: SectionId): Extract<Block, { type: "section" }> | undefined {
	for (const b of blocks) {
		if (b.type === "section" && b.field === field) return b;
		if (b.type === "group" || b.type === "grid") {
			const inner = sectionBlock(b.blocks, field);
			if (inner) return inner;
		}
	}
	return undefined;
}
