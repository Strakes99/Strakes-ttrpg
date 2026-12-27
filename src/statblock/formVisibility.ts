import { AnyFieldId, Block, innerBlocks, isOriginSection, PropertyBlock, propertyBlocks, SectionId, StatblockTemplate } from "./template";

/**
 * Qué campos del formulario muestra una plantilla (1.6, paso 7; maqueta final del formulario, regla 6): los que la
 * plantilla no dibuja dejan su hueco y van a la sección plegada «No se muestran en esta plantilla». Sin DOM: lo usa
 * `form.ts`.
 */

/** Lo que usa una plantilla, en cualquier sitio (también dentro de grupos, rejillas, filas y plegables). */
export interface TemplateUsage {
	/** Campos de los bloques «propiedad» y de las partes de los textos compuestos. */
	fields: Set<AnyFieldId>;
	/** Las partes de la línea de tipo que dibuja algún bloque «línea de tipo». */
	typeLine: { size: boolean; type: boolean; subtype: boolean; alignment: boolean };
	/** Secciones de entradas (y las de los bloques «entrada»). */
	sections: Set<SectionId>;
	/** El bloque de características: si hay alguno, con puntuaciones, con salvaciones y su estilo (el del primero). */
	abilities?: { scores: boolean; saves: boolean; style: "table" | "2014" | "2024" | "cards" };
}

/** `spellNames`: los de los bloques de lanzamiento de conjuros de la nota, para un bloque «entrada» sin sección que elija uno. */
export function templateUsage(template: Pick<StatblockTemplate, "blocks">, spellNames: readonly string[] = []): TemplateUsage {
	const spells = new Set(spellNames.map((n) => n.trim().toLowerCase()));
	const u: TemplateUsage = { fields: new Set(), typeLine: { size: false, type: false, subtype: false, alignment: false }, sections: new Set() };
	const walk = (blocks: readonly Block[]) => {
		for (const b of blocks) {
			if (b.type === "property") u.fields.add(b.field);
			else if (b.type === "compound") {
				for (const p of b.parts) if ("field" in p) u.fields.add(p.field);
			} else if (b.type === "subtitle") {
				u.typeLine.size ||= b.withSize !== false;
				u.typeLine.type ||= b.withType !== false;
				u.typeLine.subtype ||= b.withSubtype !== false;
				u.typeLine.alignment ||= b.withAlignment !== false;
			} else if (b.type === "section") {
				// Una de origen (paso 12a) solo cuenta por los bloques de lanzamiento de conjuros, si los incluye.
				if (!isOriginSection(b.field)) u.sections.add(b.field);
				else if (b.spells) u.sections.add("spellcasting");
			}
			else if (b.type === "entry") {
				if (b.section) u.sections.add(b.section);
				else if (spells.has(b.name.trim().toLowerCase())) u.sections.add("spellcasting");
			}
			// La tabla de conjuros (1.10, paso 11a) dibuja los conjuros de los bloques de lanzamiento.
			else if (b.type === "spellTable" || (b.type === "weaponTable" && b.cantrips)) u.sections.add("spellcasting");
			else if (b.type === "abilities") {
				const style = b.style ?? "table";
				const scores = b.scores !== false;
				const saves = style !== "2014" && b.saves !== false;
				u.abilities = u.abilities ? { ...u.abilities, scores: u.abilities.scores || scores, saves: u.abilities.saves || saves } : { scores, saves, style };
			} else if (b.type === "abilitySkills") {
				// «Características con habilidades» (paso 11c.5): las puntuaciones, las salvaciones y las habilidades que dibuja.
				const scores = b.scores !== false;
				const saves = b.saves !== false;
				u.abilities = u.abilities ? { ...u.abilities, scores: u.abilities.scores || scores, saves: u.abilities.saves || saves } : { scores, saves, style: "2024" };
				if (b.skills !== "none") u.fields.add("skills");
			}
			walk(innerBlocks(b));
		}
	};
	walk(template.blocks);
	return u;
}

/**
 * Los grupos de campos del formulario según lo que deciden su visibilidad (maqueta final):
 * - `always`: Nombre (con Nombre en el texto y Nombre propio), las entradas y la configuración;
 * - los campos que no son de la plantilla siguen al suyo: Armadura a CA, Fórmula a PG, Flotar y Otras velocidades a
 *   Velocidad, Guarida y PX en guarida a Desafío.
 */
export type FormVis =
	| "always"
	| "size"
	| "type"
	| "subtype"
	| "alignment"
	| "challenge"
	| "pb"
	| "ac"
	| "initiative"
	| "hp"
	| "speed"
	| "scores"
	| "mods"
	| "saves"
	| "skills"
	| "languages"
	| "armorProficiencies"
	| "weaponProficiencies"
	| "tools"
	| "gear"
	| "senses"
	| "vulnerabilities"
	| "resistances"
	| "immunities"
	| "conditionImmunities"
	| "spellcasting"
	| "source"
	| "page"
	| "habitat"
	| "treasure";

/** ¿Muestra la plantilla los datos de este grupo del formulario? */
export function shownBy(u: TemplateUsage, vis: FormVis): boolean {
	const f = (id: AnyFieldId) => u.fields.has(id);
	switch (vis) {
		case "always":
			return true;
		case "size":
			return u.typeLine.size || f("size");
		case "type":
			return u.typeLine.type || f("type") || f("typeBase");
		case "subtype":
			return u.typeLine.subtype || f("type");
		case "alignment":
			return u.typeLine.alignment || f("alignment");
		case "scores":
			return !!u.abilities?.scores;
		case "mods":
			return !!u.abilities;
		case "saves":
			return !!u.abilities?.saves || f("saves");
		case "immunities":
			return f("immunities") || f("damageImmunities");
		case "conditionImmunities":
			return f("immunities") || f("conditionImmunities");
		case "spellcasting":
			return u.sections.has("spellcasting");
		default:
			return f(vis);
	}
}

// ---------------------------------------------------------------- conjuros

/**
 * Los grupos del formulario de conjuros (1.8, paso 5; maqueta final de conjuros, 4): como en los statblocks, lo que la
 * plantilla no dibuja va a «No se muestran en esta plantilla». `always`: la configuración y el nombre.
 */
export type SpellFormVis =
	| "always"
	| "level"
	| "school"
	| "ritual"
	| "castingTime"
	| "trigger"
	| "range"
	| "area"
	| "targets"
	| "components"
	| "materials"
	| "duration"
	| "concentration"
	| "description"
	| "higherLevel"
	| "attack"
	| "save"
	| "damage"
	| "healing"
	| "scaling"
	| "conditions"
	| "shortEffect"
	| "origin"
	| "book";

/** Lo que usa una plantilla de conjuro: sus campos, sus bloques de conjuro y las opciones que sacan otros datos en un campo. */
export interface SpellUsage {
	fields: Set<AnyFieldId>;
	/** La línea de nivel (nivel y escuela) y si lleva «(ritual)». */
	levelLine: boolean;
	levelRitual: boolean;
	description: boolean;
	higherLevel: boolean;
	/**
	 * Opciones de algún bloque de su campo (las que usa la maqueta, `spells/layout.ts`), con sus valores por defecto; desde el
	 * paso 11c.3i2 (C1) cada bloque usa las suyas, así que basta con uno.
	 */
	castRitual: boolean;
	castTrigger: boolean;
	rangeArea: boolean;
	componentsMaterials: boolean;
}

export function spellTemplateUsage(template: Pick<StatblockTemplate, "blocks">): SpellUsage {
	const { fields } = templateUsage(template);
	const u: SpellUsage = { fields, levelLine: false, levelRitual: false, description: false, higherLevel: false, castRitual: false, castTrigger: false, rangeArea: false, componentsMaterials: false };
	const walk = (blocks: readonly Block[]) => {
		for (const b of blocks) {
			if (b.type === "levelLine") {
				u.levelLine = true;
				u.levelRitual ||= b.withRitual === true;
			} else if (b.type === "description") u.description = true;
			else if (b.type === "higherLevel") u.higherLevel = true;
			walk(innerBlocks(b));
		}
	};
	walk(template.blocks);
	const any = (f: AnyFieldId, test: (b: PropertyBlock) => boolean) => propertyBlocks(template.blocks, f).some(test);
	u.castRitual = any("castingTime", (b) => b.withRitual === true);
	u.castTrigger = any("castingTime", (b) => b.withTrigger !== false);
	u.rangeArea = any("range", (b) => b.rangeArea !== "none");
	// También con el símbolo de «Requerido» (1.11), que sale de los materiales.
	u.componentsMaterials = any("components", (b) => b.withMaterials !== false || b.withRequired === true);
	return u;
}

/** ¿Muestra la plantilla de conjuro los datos de este grupo del formulario? */
export function spellShownBy(u: SpellUsage, vis: SpellFormVis): boolean {
	const f = (id: AnyFieldId) => u.fields.has(id);
	switch (vis) {
		case "always":
			return true;
		case "level":
		case "school":
			return u.levelLine || f(vis);
		case "ritual":
			return u.levelRitual || u.castRitual || f("ritual");
		case "trigger":
			return u.castTrigger || f("trigger");
		case "area":
			return u.rangeArea || f("area");
		case "materials":
			return u.componentsMaterials || f("materials");
		case "concentration":
			return f("concentration") || f("duration");
		case "description":
			return u.description;
		case "higherLevel":
			return u.higherLevel;
		// El efecto breve (paso 11c.3f): su campo de plantilla llegó en el 11c.3i3d.
		case "shortEffect":
			return f("shortEffect");
		// Cuándo sube (paso 11c.3i4): con el daño, la curación o los objetivos (1.11).
		case "scaling":
			return f("damage") || f("healing") || f("targets");
		default:
			return f(vis);
	}
}
