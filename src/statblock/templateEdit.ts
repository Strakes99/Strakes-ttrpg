import { TranslationKey } from "../i18n";
import { ENTRY_SECTIONS } from "./data";
import { AnyFieldId, Block, FIELD_IDS, isOriginSection, SectionField, SectionId, SPELL_FIELD_IDS, SPELL_LIST_KEYS, TemplateKind } from "./template";

/**
 * Cambios en el árbol de bloques de una plantilla (1.6, paso 5b), sin DOM: los usa el editor de plantillas
 * (`TemplateEditorView.ts`) para añadir, mover, duplicar, meter en un contenedor, sacar y eliminar bloques. Cada
 * bloque se señala por su **camino**: los índices desde la raíz («[1, 0]», el primero del segundo bloque). Todos
 * cambian la lista que reciben (la de la plantilla).
 */

export type Path = number[];
export type BlockType = Block["type"];

/**
 * El icono de cada bloque en «Añadir bloque» y en «Meter en…» (O4; B3, 11c.3j4: los de los contenedores y las tablas,
 * aprobados en el 11c.2; los demás, elegidos el 2026-12-20). De los de Lucide que trae Obsidian.
 */
export const BLOCK_ICONS: Record<BlockType, string> = {
	group: "square-dashed",
	inline: "columns-3",
	grid: "layout-grid",
	collapsible: "chevrons-down-up",
	title: "heading",
	subtitle: "captions",
	text: "pilcrow",
	compound: "text-cursor-input",
	line: "separator-horizontal",
	vline: "separator-vertical",
	space: "space",
	property: "list-plus",
	abilities: "table-2",
	// Paso 11c.5 (H4).
	abilitySkills: "clipboard-list",
	section: "layout-list",
	entry: "notebook-text",
	spellTable: "wand-sparkles",
	weaponTable: "sword",
	levelLine: "rectangle-ellipsis",
	description: "text-align-justify",
	higherLevel: "chevrons-up",
};
/** Los bloques que llevan otros dentro. */
export type Container = Extract<Block, { blocks: Block[] }>;
export type ContainerType = Container["type"];
export const SECTION_IDS: readonly SectionId[] = [...ENTRY_SECTIONS.slice(0, 1), "spellcasting", ...ENTRY_SECTIONS.slice(1), "loose"];

export const isContainer = (b: Block): b is Container => "blocks" in b;

/** ¿`a` es `b` o uno de los que lo contienen? */
export const isPrefix = (a: Path, b: Path): boolean => a.length <= b.length && a.every((x, i) => b[i] === x);

/** La lista de bloques de dentro del bloque de `path` (`[]`: la raíz). Null si no es un contenedor. */
export function listAt(root: Block[], path: Path): Block[] | null {
	let list = root;
	for (const i of path) {
		const b = list[i];
		if (!b || !isContainer(b)) return null;
		list = b.blocks;
	}
	return list;
}

/** El bloque de `path`. */
export function blockAt(root: Block[], path: Path): Block | null {
	if (!path.length) return null;
	return listAt(root, path.slice(0, -1))?.[path[path.length - 1]] ?? null;
}

/** El camino de un bloque (por identidad), o null. */
export function findPath(root: readonly Block[], target: Block): Path | null {
	for (let i = 0; i < root.length; i++) {
		const b = root[i];
		if (b === target) return [i];
		if (isContainer(b)) {
			const inner = findPath(b.blocks, target);
			if (inner) return [i, ...inner];
		}
	}
	return null;
}

/**
 * Mueve el bloque de `from` a la lista del bloque `toParent` (`[]`: la raíz), a la posición `toIndex` contada antes de
 * quitarlo. No se puede meter un bloque dentro de sí mismo. Devuelve si se movió.
 */
export function moveBlock(root: Block[], from: Path, toParent: Path, toIndex: number): boolean {
	if (!from.length || isPrefix(from, toParent)) return false;
	const src = listAt(root, from.slice(0, -1));
	const dst = listAt(root, toParent);
	const i = from[from.length - 1];
	if (!src || !dst || i >= src.length) return false;
	const [b] = src.splice(i, 1);
	const at = src === dst && i < toIndex ? toIndex - 1 : toIndex;
	dst.splice(Math.max(0, Math.min(at, dst.length)), 0, b);
	return true;
}

/** Sube (`-1`) o baja (`1`) un bloque dentro de su lista. Devuelve si se movió. */
export function shiftBlock(root: Block[], path: Path, by: -1 | 1): boolean {
	const list = listAt(root, path.slice(0, -1));
	const i = path[path.length - 1];
	if (!list || i + by < 0 || i + by >= list.length) return false;
	[list[i], list[i + by]] = [list[i + by], list[i]];
	return true;
}

/** Pone `b` en la lista del bloque `parent`, en `index` (al final si no se da). Devuelve su camino. */
export function insertBlock(root: Block[], parent: Path, b: Block, index?: number): Path | null {
	const list = listAt(root, parent);
	if (!list) return null;
	const at = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
	list.splice(at, 0, b);
	return [...parent, at];
}

/** Quita el bloque de `path` (con lo que lleve dentro) y lo devuelve. */
export function removeBlock(root: Block[], path: Path): Block | null {
	const list = listAt(root, path.slice(0, -1));
	const i = path[path.length - 1];
	if (!list || i === undefined || i >= list.length) return null;
	return list.splice(i, 1)[0];
}

/** Una copia del bloque de `path` (con lo que lleve dentro, sin compartir nada), justo detrás. Devuelve la copia. */
export function duplicateBlock(root: Block[], path: Path): Block | null {
	const b = blockAt(root, path);
	if (!b) return null;
	const copy = JSON.parse(JSON.stringify(b)) as Block;
	return insertBlock(root, path.slice(0, -1), copy, path[path.length - 1] + 1) ? copy : null;
}

/**
 * Mete el bloque de `path` en un contenedor nuevo de `type`, en su mismo sitio (una rejilla, de dos columnas; un
 * plegable, con `title`). Devuelve el contenedor.
 */
export function wrapBlock(root: Block[], path: Path, type: ContainerType, title = ""): Container | null {
	const list = listAt(root, path.slice(0, -1));
	const i = path[path.length - 1];
	const b = list?.[i];
	if (!list || !b) return null;
	const wrapper: Container =
		type === "grid" ? { type, columns: 2, blocks: [b] } : type === "collapsible" ? { type, title, blocks: [b] } : { type, blocks: [b] };
	list[i] = wrapper;
	return wrapper;
}

/** Saca el bloque de `path` de su contenedor y lo deja justo detrás de él. Devuelve si se sacó. */
export function unwrapBlock(root: Block[], path: Path): boolean {
	if (path.length < 2) return false;
	return moveBlock(root, path, path.slice(0, -2), path[path.length - 2] + 1);
}

/**
 * Cambia el bloque de sección de `path` por un bloque «entrada» por cada nombre (las entradas de esa sección en el
 * statblock de la vista previa, también las que se llaman igual), en su mismo sitio y con las opciones que tenía la sección:
 * tarjetas, plegables, tipo y listas de conjuros (1.11, punto 5.2). Devuelve las entradas.
 */
export function sectionToEntries(root: Block[], path: Path, names: readonly string[]): Block[] | null {
	const b = blockAt(root, path);
	const list = listAt(root, path.slice(0, -1));
	// No en una de origen (paso 12a): un bloque «entrada» se elige en una sección de un tipo.
	if (!b || b.type !== "section" || isOriginSection(b.field) || !list || !names.length) return null;
	const section = b.field;
	// Con tarjetas, cada entrada con las opciones de tarjeta de la sección (1.10, paso 11c.3i2, C28).
	const cards = b.cards
		? {
				card: true,
				...(b.centerTitle ? { centerTitle: true } : {}),
				...(b.bigData !== undefined ? { bigData: b.bigData } : {}),
				...(b.slotsLayout ? { slotsLayout: b.slotsLayout } : {}),
				...(b.slotsRecovery ? { slotsRecovery: b.slotsRecovery } : {}),
				...(b.abilityLine === false ? { abilityLine: false } : {}),
				...(b.statsInRow ? { statsInRow: true } : {}),
				// «Opciones elegidas» (paso 11c.7b), que también es una opción de tarjeta (1.10, paso 11c.8a, U10: se perdía).
				...(b.optionsData ? { optionsData: b.optionsData } : {}),
			}
		: {};
	const lists = section === "spellcasting" ? Object.fromEntries(SPELL_LIST_KEYS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])) : {};
	const fold = section !== "spellcasting" && b.fold ? { fold: b.fold } : {};
	const entries: Block[] = names.map((name) => ({ type: "entry", section, name, ...cards, ...fold, ...(section === "loose" && b.showKind ? { showKind: true } : {}), ...lists }));
	// El ancho de la sección, en todas; sus líneas, antes de la primera y después de la última (1.12, punto 48).
	entries.forEach((e, i) =>
		Object.assign(e, b.fullWidth ? { fullWidth: true } : {}, b.lineBefore && i === 0 ? { lineBefore: true } : {}, b.lineAfter && i === entries.length - 1 ? { lineAfter: true } : {}),
	);
	list.splice(path[path.length - 1], 1, ...entries);
	return entries;
}

/** Los campos que ya tienen un bloque «propiedad» en la plantilla. */
export function usedFields(blocks: readonly Block[], out = new Set<AnyFieldId>()): Set<AnyFieldId> {
	for (const b of blocks) {
		if (b.type === "property") out.add(b.field);
		if (isContainer(b)) usedFields(b.blocks, out);
	}
	return out;
}

/** Las secciones que ya tienen un bloque en la plantilla. */
export function usedSections(blocks: readonly Block[], out = new Set<SectionField>()): Set<SectionField> {
	for (const b of blocks) {
		if (b.type === "section") out.add(b.field);
		if (isContainer(b)) usedSections(b.blocks, out);
	}
	return out;
}

/** Los campos de «Propiedad» de una plantilla de un tipo (1.8, paso 4). */
export const fieldsOfKind = (kind: TemplateKind): readonly AnyFieldId[] => (kind === "spell" ? SPELL_FIELD_IDS : FIELD_IDS);

/** Un grupo de campos de «Campo»: el nombre de su sección del formulario y sus campos, en orden. */
interface FieldGroup {
	title: TranslationKey;
	fields: readonly AnyFieldId[];
}

/**
 * Los campos de «Campo» por grupos (1.10, paso 11c.3i3c; aprobado el 2026-12-19): las secciones de los formularios, con sus
 * nombres y su orden; los de PJ, en la suya (la de un PJ), con la etiqueta «PJ». Inspiración heroica y Salvaciones contra
 * la muerte no están en el formulario (se marcan en la hoja): en Combate. Cada campo de un tipo, una vez (test).
 */
export const FIELD_GROUPS: Record<TemplateKind, readonly FieldGroup[]> = {
	statblock: [
		{ title: "sbForm.section.general", fields: ["name", "size", "type", "typeBase", "alignment", "species", "background"] },
		{ title: "sbForm.section.challenge", fields: ["challenge", "pb", "classes", "level", "experience", "hitDice"] },
		{ title: "sbForm.section.combat", fields: ["ac", "initiative", "hp", "speed", "inspiration", "deathSaves"] },
		{ title: "sbForm.section.abilities", fields: ["saves"] },
		{ title: "sbForm.section.proficiencies", fields: ["skills", "tools", "armorProficiencies", "weaponProficiencies", "languages"] },
		{ title: "sbForm.section.gear", fields: ["gear", "attunement"] },
		{ title: "sbForm.section.senses", fields: ["senses"] },
		{ title: "sbForm.section.defenses", fields: ["vulnerabilities", "resistances", "immunities", "damageImmunities", "conditionImmunities"] },
		{ title: "sbForm.section.bestiary", fields: ["source", "page", "habitat", "treasure"] },
	],
	spell: [
		{ title: "sbForm.section.general", fields: ["level", "school", "origin"] },
		{ title: "spellForm.section.casting", fields: ["castingTime", "ritual", "trigger"] },
		{ title: "spellForm.section.rangeArea", fields: ["range", "area", "targets", "attack", "save"] },
		{ title: "spellForm.section.components", fields: ["components", "materials"] },
		{ title: "spellForm.section.duration", fields: ["duration", "concentration"] },
		{ title: "spellForm.section.description", fields: ["damage", "healing", "conditions", "shortEffect"] },
		{ title: "spellForm.section.book", fields: ["book"] },
	],
};

/**
 * Un bloque nuevo de `type` («Añadir bloque»). Una propiedad, con el primer campo de su tipo de plantilla que aún no
 * tiene; una sección, con la primera sección que no tiene; un plegable, con `title`.
 */
export function newBlock(type: BlockType, blocks: readonly Block[], title = "", kind: TemplateKind = "statblock"): Block {
	switch (type) {
		case "group":
		case "inline":
			return { type, blocks: [] };
		case "grid":
			return { type, columns: 2, blocks: [] };
		case "collapsible":
			return { type, title, blocks: [] };
		case "title":
			return { type, field: "name" };
		case "subtitle":
			return { type, field: "typeLine" };
		case "text":
			return { type, text: "" };
		case "compound":
			return { type, parts: [] };
		case "property": {
			const used = usedFields(blocks);
			const fields = fieldsOfKind(kind);
			return { type, field: fields.find((f) => !used.has(f)) ?? fields[0] };
		}
		case "section": {
			const used = usedSections(blocks);
			return { type, field: SECTION_IDS.find((s) => !used.has(s)) ?? "traits" };
		}
		case "entry":
			return { type, name: "" };
		case "abilities":
		case "abilitySkills":
		case "space":
		case "line":
		case "vline":
		case "levelLine":
		case "description":
		case "higherLevel":
		case "spellTable":
		case "weaponTable":
			return { type };
	}
}
