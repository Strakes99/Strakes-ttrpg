import { AnyFieldId, Block, innerBlocks, SectionId, StatblockTemplate } from "./template";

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
	abilities?: { scores: boolean; saves: boolean; style: "table" | "2014" | "2024" };
}

export function templateUsage(template: Pick<StatblockTemplate, "blocks">): TemplateUsage {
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
			} else if (b.type === "section") u.sections.add(b.field);
			else if (b.type === "entry") u.sections.add(b.section);
			else if (b.type === "abilities") {
				const style = b.style ?? "table";
				const scores = b.scores !== false;
				const saves = style !== "2014" && b.saves !== false;
				u.abilities = u.abilities ? { ...u.abilities, scores: u.abilities.scores || scores, saves: u.abilities.saves || saves } : { scores, saves, style };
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
	| "legendary"
	| "lair"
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
		case "legendary":
			return u.sections.has("legendary_actions");
		case "lair":
			return u.sections.has("lair_actions");
		default:
			return f(vis);
	}
}
