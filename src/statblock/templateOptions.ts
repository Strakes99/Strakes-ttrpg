import { AbstractInputSuggest, App, Setting } from "obsidian";
import { T, TC, TranslationKey } from "../i18n";
import { AnyFieldId, Block, CompoundPart, GridWidth, hasCheckStyle, SectionId, SPELL_FIELD_IDS, SPELL_TABLE_COLUMNS, TemplateKind, WEAPON_NOTES } from "./template";
import { TEXT_PARTS, TextPart } from "./appearance";
import { fieldsOfKind, SECTION_IDS } from "./templateEdit";

/**
 * Las opciones de un bloque en el editor de plantillas (1.6, paso 5b), debajo de su fila del árbol. Una opción que
 * vuelve a su valor por defecto se borra del bloque (no se escribe): la plantilla guardada solo lleva lo cambiado.
 */
export interface OptionsContext {
	app: App;
	/** Una plantilla de serie: se ven, pero no se cambian. */
	readOnly: boolean;
	/** Un cambio de un desplegable o un interruptor: se aplica, es un paso de deshacer y se redibuja el panel. */
	commit: (apply: () => void) => void;
	/** Mientras se escribe en un campo de texto: se aplica y se ve en la vista previa, sin paso de deshacer. */
	live: (apply: () => void) => void;
	/** Al terminar de escribir (salir del campo o Intro): el paso de deshacer. */
	done: () => void;
	/** Los nombres de las entradas de una sección en el statblock de la vista previa (para el bloque «entrada»). */
	entryNames: (section: SectionId) => string[];
	/** El tipo de la plantilla (1.8, paso 4): los campos de «Propiedad» y de los textos compuestos son los suyos. */
	kind: TemplateKind;
	/**
	 * Si el bloque puede ir a «Ancho completo» (1.10, paso 6b; maqueta 16.2): suelto o dentro de grupos (no de un plegable,
	 * una fila ni una cuadrícula).
	 */
	canSpan?: boolean;
	/**
	 * Los tipos de los bloques que lo contienen, del de fuera al de dentro (paso 11c.3i1): «Pegada al pie» no sale dentro de
	 * un plegable, una fila ni una rejilla (C30).
	 */
	parents?: Block["type"][];
	/** Dentro de un grupo a ancho completo (C27): en lugar de su opción, la línea «Ancho completo: lo decide el grupo». */
	spanByGroup?: boolean;
}

/**
 * Lo elegido en un desplegable que se oculta al apagar su interruptor (paso 11c.3i1; S6, punto 4: lo escrito se
 * conserva): «No preparados» de las listas por nivel y «Plegado al abrir la nota» de la tabla de conjuros, mientras el
 * editor esté abierto.
 */
const kept = new WeakMap<object, Record<string, unknown>>();
const keep = (b: object, key: string, value: unknown) => kept.set(b, { ...kept.get(b), [key]: value });

/**
 * El nombre de un texto de «Apariencia» en el editor: en una plantilla de conjuro (1.8, paso 4; maqueta final, 5.5),
 * la línea de tipo es la «Línea de nivel».
 */
export const partName = (p: TextPart, kind: TemplateKind): string =>
	T(kind === "spell" && p === "subtitle" ? "templateEditor.look.part.levelLine" : (`templateEditor.look.part.${p}` as TranslationKey));

/** Los textos de «Apariencia» de un tipo de plantilla: los conjuros no tienen títulos de sección (maqueta final, 5.5). */
export const partsOfKind = (kind: TemplateKind): readonly TextPart[] => (kind === "spell" ? TEXT_PARTS.filter((p) => p !== "heading") : TEXT_PARTS);

/** Los campos con su nombre en el editor: el largo si lo tiene («Clase de Armadura»), si no, el corto. */
export const FIELD_LABELS: Record<AnyFieldId, TranslationKey> = {
	// Los de conjuro (1.8, paso 2; maqueta final de conjuros, 5.3): `spell.field.*`.
	...(Object.fromEntries(SPELL_FIELD_IDS.map((f) => [f, `spell.field.${f}`])) as Record<(typeof SPELL_FIELD_IDS)[number], TranslationKey>),
	ac: "statblock.long.ac",
	initiative: "statblock.initiative",
	hp: "statblock.long.hp",
	pb: "statblock.long.pb",
	speed: "statblock.speed",
	size: "statblock.sizeField",
	type: "statblock.typeField",
	typeBase: "templateEditor.field.typeBase",
	name: "templateEditor.field.name",
	alignment: "statblock.alignmentField",
	saves: "statblock.long.saves",
	skills: "statblock.skills",
	vulnerabilities: "statblock.long.vulnerabilities",
	resistances: "statblock.long.resistances",
	immunities: "statblock.immunities",
	damageImmunities: "statblock.damageImmunities",
	conditionImmunities: "statblock.conditionImmunities",
	gear: "statblock.gear",
	senses: "statblock.senses",
	languages: "statblock.languages",
	challenge: "statblock.long.cr",
	source: "statblock.source",
	page: "statblock.page",
	habitat: "statblock.habitat",
	treasure: "statblock.treasure",
	tools: "statblock.tools",
	armorProficiencies: "statblock.armorProficiencies",
	weaponProficiencies: "statblock.weaponProficiencies",
	// De PJ (1.10, paso 4).
	classes: "statblock.classes",
	level: "statblock.pcLevel",
	experience: "statblock.pcXp",
	species: "statblock.species",
	background: "statblock.background",
	attunement: "statblock.attunement",
	hitDice: "statblock.hitDice",
	inspiration: "statblock.inspiration",
	deathSaves: "statblock.deathSaves",
};

/** Las etiquetas cortas del plugin (las de un bloque sin etiqueta propia), para el texto de ejemplo del campo. */
const SHORT_LABELS: Partial<Record<AnyFieldId, TranslationKey>> = { typeBase: "statblock.typeField", name: "statblock.nameField", ac: "statblock.ac", hp: "statblock.hp", pb: "statblock.pb", saves: "statblock.saves", challenge: "statblock.cr" };

export const sectionName = (id: SectionId): string => T(`statblock.section.${id}` as TranslationKey);

/** Pone una opción en un bloque; `undefined` la borra (su valor por defecto). */
function put(o: object, key: string, value: unknown): void {
	const r = o as Record<string, unknown>;
	if (value === undefined) delete r[key];
	else r[key] = value;
}

const opt = (key: string) => T(`templateEditor.opt.${key}` as TranslationKey);

/**
 * «Anchos de columna» de una rejilla (2026-12-06): los pesos separados por espacios («3 2 auto»); lo que no es un
 * número ni «auto», 1. Vacío, se borra (todas las columnas como siempre).
 */
function gridWidths(s: Setting, g: Extract<Block, { type: "grid" }>, ctx: OptionsContext): void {
	s.addText((c) => {
		c.setValue((g.widths ?? []).map((w) => (w === "auto" ? "auto" : String(w))).join(" "))
			.setPlaceholder("1 1 auto")
			.setDisabled(ctx.readOnly);
		c.onChange((v) =>
			ctx.live(() => {
				const widths = v
					.split(/[\s;·]+/)
					.filter((x) => x)
					.slice(0, 6)
					.map((x): GridWidth => {
						if (x.toLowerCase() === "auto") return "auto";
						const n = Number(x.replace(",", "."));
						return Number.isFinite(n) && n > 0 && n <= 100 ? n : 1;
					});
				if (widths.length) g.widths = widths;
				else delete g.widths;
			}),
		);
		c.inputEl.addEventListener("change", () => ctx.done());
	});
}

/**
 * El ancho de columna (en veces la letra de la nota, como «Ancho de columna») por debajo del cual la «Tabla de conjuros»
 * parte palabras (tras probar el paso 11c.3d, pedido del desarrollador el 2026-12-17): medido en la hoja de Danavar, con
 * cabeceras en grosor 900 y versalitas, ninguna columna parte palabras por encima de unos 600 px (×37,5); con margen para el
 * relleno del marco, ×40.
 */
export const SPELL_TABLE_MIN_EM = 40;
/** Lo mismo para la «Tabla de armas» (aprobado el 2026-12-17): medido en Danavar, con Maestría, unos 510 px (×32); ×35. */
export const WEAPON_TABLE_MIN_EM = 35;

export function renderBlockOptions(el: HTMLElement, b: Block, ctx: OptionsContext): void {
	renderOwnOptions(el, b, ctx);
	if (!ctx.canSpan) return;
	// Dentro de un grupo a ancho completo, la opción de cada hijo no hace nada (C27).
	if (ctx.spanByGroup) return void el.createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.opt.fullWidthByGroup") });
	// «Ancho completo» (1.10, paso 6b): en todos los bloques que pueden.
	new Setting(el)
		.setName(T("templateEditor.opt.fullWidth"))
		.setDesc(
			b.type === "spellTable" || b.type === "weaponTable"
				? T("templateEditor.opt.fullWidthTableDesc", { n: b.type === "spellTable" ? SPELL_TABLE_MIN_EM : WEAPON_TABLE_MIN_EM })
				: T("templateEditor.opt.fullWidthDesc"),
		)
		.addToggle((t) =>
			t
				.setValue(b.fullWidth === true)
				.setDisabled(ctx.readOnly)
				.onChange((v) => ctx.commit(() => put(b, "fullWidth", v || undefined))),
		);
}

/** Las opciones propias de cada tipo de bloque. */
function renderOwnOptions(el: HTMLElement, b: Block, ctx: OptionsContext): void {
	const { readOnly } = ctx;
	const row = (name: string, desc?: string) => {
		const s = new Setting(el).setName(name);
		if (desc) s.setDesc(desc);
		return s;
	};
	/** Sí o no; `def`: el valor si no está escrito (y entonces no se escribe). */
	const toggle = (name: string, key: string, def: boolean, desc?: string) =>
		row(name, desc).addToggle((t) =>
			t
				.setValue(((b as unknown as Record<string, unknown>)[key] as boolean | undefined) ?? def)
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(b, key, v === def ? undefined : v))),
		);
	/**
	 * Sí o no, al revés de la clave (paso 11c.3i1, nombres sin «Sin»: «Número de espacios» guarda `noSlotCount`):
	 * encendido por defecto, y apagado escribe `true`.
	 */
	const toggleOn = (name: string, key: string, desc?: string) =>
		row(name, desc).addToggle((t) =>
			t
				.setValue((b as unknown as Record<string, unknown>)[key] !== true)
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(b, key, v ? undefined : true))),
		);
	/** Las dos líneas, con su explicación (C23). */
	const lines = () => {
		toggle(opt("lineBefore"), "lineBefore", false, opt("lineDesc"));
		toggle(opt("lineAfter"), "lineAfter", false, opt("lineDesc"));
	};
	/** Una lista; la primera opción es la de por defecto (no se escribe). */
	const dropdown = (name: string, key: string, options: [string, string][], parse: (v: string) => unknown = (v) => v) =>
		row(name).addDropdown((d) => {
			for (const [value, label] of options) d.addOption(value, label);
			const now = (b as unknown as Record<string, unknown>)[key] as string | number | undefined;
			d.setValue(now === undefined ? options[0][0] : String(now))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(b, key, v === options[0][0] ? undefined : parse(v))));
		});
	/**
	 * Un texto; vacío, se borra. Los obligatorios (`required`: el texto de un bloque «Texto», el título de un plegable)
	 * se quedan vacíos: sin la clave, el árbol y el dibujo fallaban (revisión de la 1.6).
	 */
	const text = (name: string, key: string, placeholder: string, desc?: string, area = false, required = false) => {
		const now = (b as unknown as Record<string, unknown>)[key];
		const setup = (c: { setValue(v: string): unknown; setPlaceholder(v: string): unknown; setDisabled(v: boolean): unknown; onChange(f: (v: string) => unknown): unknown; inputEl: HTMLElement }) => {
			c.setValue(typeof now === "string" ? now : "");
			c.setPlaceholder(placeholder);
			c.setDisabled(readOnly);
			c.onChange((v) => ctx.live(() => put(b, key, v.trim() ? v : required ? "" : undefined)));
			c.inputEl.addEventListener("change", () => ctx.done());
			return c;
		};
		const s = row(name, desc);
		if (area) s.addTextArea((c) => void setup(c).inputEl.addClass("strakes-tpl-textarea"));
		else s.addText((c) => void setup(c));
		return s;
	};
	const hint = (key: string) => el.createDiv({ cls: "strakes-tpl-hint", text: opt(key) });
	/** El texto de «Apariencia» con el que se ve el bloque (2026-12-05); `def`, el de por defecto, va primero. */
	const textStyle = (def: TextPart) =>
		dropdown(opt("textStyle"), "style", [def, ...partsOfKind(ctx.kind).filter((p) => p !== def)].map((p): [string, string] => [p, partName(p, ctx.kind)]));
	const fields = fieldsOfKind(ctx.kind);
	/** Las opciones de tarjeta (1.10, paso 7c), en las secciones con tarjetas y en las entradas sueltas como tarjeta. */
	const cardLook = () => {
		toggle(opt("centerTitle"), "centerTitle", false);
		// «Campos», en tres controles desde el paso 11c.3i1 (C17), con los valores de siempre en `bigData`: «Fila de datos»
		// (sin ella, en línea), «Forma de las celdas» y, con Texto grande, «Etiqueta» (debajo, `true`; encima, `above`;
		// sin etiqueta, `large`). Al encender la fila, Texto grande con la etiqueta debajo.
		const card = b as { bigData?: true | string };
		const now = card.bigData;
		row(opt("dataRow"), opt("dataRowDesc")).addToggle((t) =>
			t
				.setValue(now !== undefined)
				.setDisabled(readOnly)
				.onChange((on) =>
					ctx.commit(() => {
						if (!on) keep(b, "bigData", now);
						put(b, "bigData", on ? (kept.get(b)?.bigData ?? true) : undefined);
					}),
				),
		);
		if (now === undefined) return;
		const large = now === true || now === "above" || now === "large";
		const pick = (name: string, options: [string, string][], value: string, set: (v: string) => true | string) =>
			row(name).addDropdown((d) => {
				for (const [v, label] of options) d.addOption(v, label);
				d.setValue(value)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (card.bigData = set(v))));
			});
		pick(
			opt("cellShape"),
			[
				["line", opt("bigDataLine")],
				["box", opt("bigDataBox")],
				["value", opt("bigDataValue")],
				["large", opt("bigDataLarge")],
			],
			large ? "large" : String(now),
			(v) => (v === "large" ? true : v),
		);
		if (large)
			pick(
				opt("label"),
				[
					["below", opt("bigDataBelow")],
					["above", opt("bigDataAbove")],
					["none", opt("bigDataNoLabel")],
				],
				now === true ? "below" : now === "above" ? "above" : "none",
				(v) => (v === "below" ? true : v === "above" ? "above" : "large"),
			);
		// La tarjeta de lanzamiento de conjuros (1.10, paso 9b; maqueta 6.5): con la fila de datos. Igual en la sección y en una
		// entrada suelta (paso 11c.3i2, C28).
		const section = b.type === "section" ? b.field : b.type === "entry" ? b.section : undefined;
		if (section !== "spellcasting") return;
		dropdown(
			opt("slotsLayout"),
			"slotsLayout",
			[
				["", opt("slotsLayoutLines")],
				["columns", opt("slotsLayoutColumns")],
				["rows", opt("slotsLayoutRows")],
			],
		).setDesc(opt("slotsLayoutDesc"));
		toggle(opt("abilityLine"), "abilityLine", true, opt("abilityLineDesc"));
	};

	switch (b.type) {
		case "group":
			toggle(opt("keepTogether"), "keepTogether", false, opt("keepTogetherDesc"));
			toggle(opt("labelColumn"), "labelColumn", false, opt("labelColumnDesc"));
			toggle(opt("boxed"), "boxed", false, opt("boxedDesc"));
			return;
		case "grid":
			row(opt("columns")).addDropdown((d) => {
				for (let n = 1; n <= 6; n++) d.addOption(String(n), String(n));
				d.setValue(String(b.columns))
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.columns = Number(v))));
			});
			toggle(opt("columnLines"), "columnLines", false);
			gridWidths(row(opt("widths"), opt("widthsDesc")), b, ctx);
			hint("gridHint");
			return;
		case "property": {
			// «Desafío» (C26): en un PJ, el nivel y la experiencia.
			row(opt("field"), b.field === "challenge" ? opt("challengeDesc") : undefined).addDropdown((d) => {
				for (const f of fields) d.addOption(f, T(FIELD_LABELS[f]));
				d.setValue(b.field)
					.setDisabled(readOnly)
					.onChange((v) =>
						ctx.commit(() => {
							b.field = v as AnyFieldId;
							// El texto de detrás del Desafío ya no existe (C3): apagado era lo mismo que sin los PX.
							if (b.field === "challenge" && b.detail === false) {
								delete b.detail;
								b.xp = false;
							}
							// «Casilla» es solo de Ritual y Concentración: con otro campo, vuelve a «En línea» (1.10, paso 11c.3a, C5).
							if (b.style === "check" && !hasCheckStyle(b.field)) delete b.style;
						}),
					);
			});
			const style = dropdown(opt("style"), "style", [
				["line", opt("styleLine")],
				["box", opt("styleBox")],
				["value", opt("styleValue")],
				["large", opt("styleLarge")],
				// «Casilla» (1.8, paso 4b): solo Ritual y Concentración.
				...(hasCheckStyle(b.field) ? [["check", opt("styleCheck")] as [string, string]] : []),
			]);
			// De dónde sale su aspecto (C29): «Forma de las casillas», en General (Ritual y Concentración son de conjuro).
			if (b.style === "check") style.setDesc(opt("styleCheckDesc"));
			// La etiqueta, sin efecto con Solo valor y Texto grande (C4): oculta, justo detrás del estilo.
			if (b.style !== "value" && b.style !== "large") text(opt("label"), "label", T(SHORT_LABELS[b.field] ?? FIELD_LABELS[b.field]), opt("labelDesc"));
			dropdown(opt("align"), "align", [
				["start", opt("alignStart")],
				["end", opt("alignEnd")],
			]);
			// «Con el texto de detrás», con el nombre de su dato (paso 11c.3i1); en el Desafío ya no está: lo hacen los PX.
			if (b.field === "ac") toggle(opt("detailAc"), "detail", true);
			if (b.field === "hp") toggle(opt("detailHp"), "detail", true);
			if (b.field === "initiative") toggle(opt("detailInitiative"), "detail", true);
			if (b.field === "senses") toggle(opt("passive"), "passive", true);
			if (b.field === "senses" && b.passive !== false) toggle(opt("passiveEmpty"), "passiveEmpty", false, opt("passiveEmptyDesc"));
			if (b.field === "speed") toggle(opt("walkLabel"), "walkLabel", false, opt("walkLabelDesc"));
			if (b.field === "skills") toggle(opt("allSkills"), "all", false, opt("allSkillsDesc"));
			if (b.field === "skills" && b.all)
				row(opt("allOneColumn")).addToggle((t) =>
					t
						.setValue(b.allColumns === 1)
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => put(b, "allColumns", v ? 1 : undefined))),
				);
			if (b.field === "challenge") {
				toggle(opt("cr"), "cr", true);
				toggle(opt("xp"), "xp", true);
				// Sin los PX, ni los de la guarida ni cómo se escriben (C3).
				if (b.xp !== false) {
					toggle(opt("xpLair"), "xpLair", true);
					dropdown(opt("xpStyle"), "xpStyle", [
						["2024", opt("xpStyle2024")],
						["2014", opt("xpStyle2014")],
					]);
				}
			}
			// Los de conjuro (1.8, paso 2; en el editor desde el paso 4; maqueta final, 5.4).
			if (b.field === "castingTime") {
				toggle(opt("withNumber"), "withNumber", false, opt("withNumberDesc"));
				toggle(opt("withRitual"), "withRitual", false, opt("withRitualDesc"));
				toggle(opt("withTrigger"), "withTrigger", true, opt("withTriggerDesc"));
				toggle(opt("withIcon"), "withIcon", false, opt("withIconDesc"));
			}
			if (b.field === "components") {
				toggle(opt("withMaterials"), "withMaterials", true, opt("withMaterialsDesc"));
				// Las de los materiales, también aquí (C24), apagadas por defecto: justo debajo de lo que las enciende.
				if (b.withMaterials !== false) {
					toggle(opt("withCost"), "withCost", false, opt("withCostDesc"));
					if (b.withCost) toggle(opt("convertCost"), "convertCost", false, opt("convertCostDesc"));
					toggle(opt("withConsumed"), "withConsumed", false, opt("withConsumedDesc"));
				}
				toggle(opt("withCircles"), "withCircles", false, opt("withCirclesDesc"));
			}
			if (b.field === "materials") {
				toggle(opt("withCost"), "withCost", false, opt("withCostDesc"));
				// Sin el coste, nada que convertir (C9).
				if (b.withCost) toggle(opt("convertCost"), "convertCost", false, opt("convertCostDesc"));
				toggle(opt("withConsumed"), "withConsumed", false, opt("withConsumedDesc"));
			}
			if (b.field === "damage" || b.field === "healing") toggle(opt("withPerLevel"), "withPerLevel", false, opt("withPerLevelDesc"));
			if (b.field === "range") {
				toggle(opt("withArea"), "withArea", true, opt("withAreaDesc"));
				// Sin el área, ni abreviada ni «Personal» delante (C8).
				if (b.withArea !== false) {
					toggle(opt("shortArea"), "shortArea", false, opt("shortAreaDesc"));
					toggleOn(opt("selfBeforeArea"), "withoutSelf", opt("selfBeforeAreaDesc"));
				}
			}
			if (b.field === "duration") toggleOn(opt("concentrationWord"), "withoutConcentration", opt("concentrationWordDesc"));
			// Sintonización de un PJ (1.10, paso 4; maqueta 4.3).
			if (b.field === "attunement") toggle(opt("slots"), "slots", false, opt("slotsDesc"));
			// «Visible aunque esté vacío» y, con él, su texto (C21; los dos son `hideEmpty: false` e `ifMissing`). Apagado con
			// un texto escrito, `hideEmpty: true`: el texto se conserva sin contar. Con «Casilla», ninguno: se dibuja siempre.
			if (b.style !== "check") {
				row(opt("visibleEmpty")).addToggle((t) =>
					t
						.setValue(b.hideEmpty === false)
						.setDisabled(readOnly)
						.onChange((on) => ctx.commit(() => put(b, "hideEmpty", on ? false : b.ifMissing ? true : undefined))),
				);
				if (b.hideEmpty === false) text(opt("emptyText"), "ifMissing", "—");
			}
			lines();
			return;
		}
		case "subtitle":
			toggle(opt("typeLineSize"), "withSize", true);
			toggle(opt("typeLineType"), "withType", true);
			toggle(opt("typeLineSubtype"), "withSubtype", true);
			toggle(opt("alignment"), "withAlignment", true);
			// De un PJ (1.10, paso 4; maqueta 4.2): sin efecto en las criaturas.
			dropdown(opt("typeLineSpecies"), "species", [
				["", opt("typeLineNo")],
				["with", opt("typeLineSpeciesWith")],
				["instead", opt("typeLineSpeciesInstead")],
			]);
			dropdown(opt("typeLineClasses"), "classes", [
				["", opt("typeLineNo")],
				["number", opt("typeLineClassesNumber")],
				["level", opt("typeLineClassesLevel")],
			]);
			toggle(opt("typeLineBackground"), "withBackground", false, opt("typeLineBackgroundDesc"));
			hint("typeLinePcHint");
			return;
		case "text":
			text(opt("text"), "text", "", opt("textDesc"), true, true);
			textStyle("text");
			return;
		case "compound":
			textStyle("value");
			compoundParts(el, b, ctx);
			return;
		case "abilities":
			dropdown(opt("style"), "style", [
				["table", opt("abilitiesTable")],
				["2014", opt("abilities2014")],
				["2024", opt("abilities2024")],
			]);
			if (b.style !== "2014" && b.style !== "2024") toggle(opt("rowLabels"), "rowLabels", true);
			if (b.style !== "2014") toggle(opt("saves"), "saves", true);
			toggle(opt("scores"), "scores", true);
			toggle(opt("fullNames"), "fullNames", false, opt("fullNamesDesc"));
			return;
		case "section":
			row(opt("section")).addDropdown((d) => {
				for (const s of SECTION_IDS) d.addOption(s, sectionName(s));
				d.setValue(b.field)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.field = v as SectionId)));
			});
			text(opt("sectionTitle"), "label", sectionName(b.field), opt("labelDesc"));
			toggle(opt("showTitle"), "showTitle", true);
			if (b.field === "legendary_actions") toggle(opt("intro"), "intro", true);
			toggle(opt("cards"), "cards", false);
			// Con tarjetas (1.10, paso 7c; maqueta 17.2): el nombre centrado y la fila de datos en grande.
			if (b.cards) cardLook();
			if (b.field === "spellcasting") {
				// Los conjuros preparados de un PJ (1.10, paso 9; maqueta 6.3 y 6.5), en dos controles desde el paso 11c.3i1 (C19),
				// con los valores de siempre en `spellLists`: apagadas, `none`; «No preparados», los demás.
				const lists = b.spellLists;
				row(opt("spellLists"), opt("spellListsDesc")).addToggle((t) =>
					t
						.setValue(lists !== "none")
						.setDisabled(readOnly)
						.onChange((on) =>
							ctx.commit(() => {
								if (!on) keep(b, "spellLists", lists);
								put(b, "spellLists", on ? kept.get(b)?.spellLists : "none");
							}),
						),
				);
				if (lists !== "none")
					dropdown(opt("unprepared"), "spellLists", [
						["", opt("unpreparedWith")],
						["folded", opt("unpreparedApart")],
						["prepared", opt("unpreparedHidden")],
					]);
				dropdown(
					opt("spellCounts"),
					"spellCounts",
					[
						["", opt("spellCountsMax")],
						["marked", opt("spellCountsMarked")],
					],
				).setDesc(opt("spellCountsDesc"));
				// Con los espacios aparte, el número no sale: oculto, justo detrás de lo que lo decide (C10).
				if (!(b.cards && b.bigData && b.slotsLayout)) toggleOn(opt("slotCount"), "noSlotCount", opt("slotCountDesc"));
			}
			lines();
			// Dentro de un plegable, una fila o una rejilla no puede bajar al pie (C30).
			if (!ctx.parents?.some((p) => p === "collapsible" || p === "inline" || p === "grid")) toggle(opt("atBottom"), "atBottom", false, opt("atBottomDesc"));
			return;
		case "vline":
			hint("vlineHint");
			return;
		// La «Línea horizontal» (C23).
		case "line":
			hint("lineHint");
			return;
		case "levelLine":
			toggle(opt("ordinal"), "ordinal", false, opt("ordinalDesc"));
			toggle(opt("levelWithRitual"), "withRitual", false, opt("levelWithRitualDesc"));
			return;
		case "description":
			toggle(opt("indent"), "indent", false, opt("indentDesc"));
			// Un número libre (pedido del desarrollador el 2026-12-06), en veces la letra; vacío o fuera de 0–5, el de por defecto (1).
			if (b.indent)
				row(opt("indentSize"), opt("indentSizeDesc")).addText((c) => {
					c.inputEl.type = "number";
					c.inputEl.min = "0";
					c.inputEl.max = "5";
					c.inputEl.step = "0.25";
					c.setValue(b.indentSize === undefined ? "" : String(b.indentSize))
						.setPlaceholder("1")
						.setDisabled(readOnly);
					c.onChange((v) =>
						ctx.live(() => {
							const n = Number(v.replace(",", "."));
							if (v.trim() && Number.isFinite(n) && n > 0 && n <= 5 && n !== 1) b.indentSize = n;
							else delete b.indentSize;
						}),
					);
					c.inputEl.addEventListener("change", () => ctx.done());
				});
			lines();
			return;
		case "higherLevel":
			text(opt("higherTitle"), "title", TC("spell.higherLevelTitle"), opt("higherTitleDesc"));
			text(opt("higherCantripTitle"), "cantripTitle", TC("spell.cantripUpgrade"), opt("higherTitleDesc"));
			lines();
			return;
		case "spellTable": {
			// «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4): solo los preparados, plegable por nivel y qué columnas.
			hint("spellTableDesc");
			text(opt("collapsibleTitle"), "title", "", opt("spellTableTitleDesc"));
			// «No preparados» (C22), con `preparedOnly`; sin «Aparte, plegados».
			row(opt("unprepared")).addDropdown((d) =>
				d
					.addOption("", opt("unpreparedWith"))
					.addOption("hidden", opt("unpreparedHidden"))
					.setValue(b.preparedOnly ? "hidden" : "")
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => put(b, "preparedOnly", v === "hidden" || undefined))),
			);
			// «Plegable por nivel» y, con él, «Plegado al abrir la nota» (C18), con `fold`: `open` o `closed`.
			const fold = b.fold;
			row(opt("spellTableFold")).addToggle((t) =>
				t
					.setValue(fold !== undefined)
					.setDisabled(readOnly)
					.onChange((on) =>
						ctx.commit(() => {
							if (!on) keep(b, "fold", fold);
							put(b, "fold", on ? (kept.get(b)?.fold ?? "open") : undefined);
						}),
					),
			);
			if (fold)
				row(opt("collapsed")).addToggle((t) =>
					t
						.setValue(fold === "closed")
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => (b.fold = v ? "closed" : "open"))),
				);
			hint("spellTableColumns");
			for (const c of SPELL_TABLE_COLUMNS)
				row(T(`statblock.spellTable.colFull.${c}` as TranslationKey)).addToggle((t) =>
					t
						.setValue(!b.hide?.includes(c))
						.setDisabled(readOnly)
						.onChange((on) =>
							ctx.commit(() => {
								const hide = SPELL_TABLE_COLUMNS.filter((x) => (x === c ? !on : !!b.hide?.includes(x)));
								if (hide.length) b.hide = hide;
								else delete b.hide;
							}),
						),
				);
			return;
		}
		case "weaponTable":
			// «Tabla de armas» (1.10, paso 11b; maqueta 15.3).
			hint("weaponTableDesc");
			text(opt("collapsibleTitle"), "title", "", opt("spellTableTitleDesc"));
			toggle(opt("weaponTableOther"), "otherAttacks", false, opt("weaponTableOtherDesc"));
			toggle(opt("weaponTableCantrips"), "cantrips", false, opt("weaponTableCantripsDesc"));
			// Lo que va en «Notas» (paso 11c.3h2): un interruptor por cada dato, todos encendidos por defecto.
			hint("weaponTableNotes");
			for (const n of WEAPON_NOTES)
				row(T(`templateEditor.opt.weaponNote.${n}` as TranslationKey)).addToggle((t) =>
					t
						.setValue(!b.hideNotes?.includes(n))
						.setDisabled(readOnly)
						.onChange((on) =>
							ctx.commit(() => {
								const hide = WEAPON_NOTES.filter((x) => (x === n ? !on : !!b.hideNotes?.includes(x)));
								if (hide.length) b.hideNotes = hide;
								else delete b.hideNotes;
							}),
						),
				);
			return;
		case "collapsible":
			text(opt("collapsibleTitle"), "title", "", undefined, false, true);
			toggle(opt("collapsed"), "collapsed", false);
			return;
		case "entry": {
			row(opt("section")).addDropdown((d) => {
				for (const s of SECTION_IDS) d.addOption(s, sectionName(s));
				d.setValue(b.section)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.section = v as SectionId)));
			});
			row(opt("entryName"), opt("entryNameDesc")).addText((c) => {
				c.setValue(b.name).setDisabled(readOnly);
				c.onChange((v) => ctx.live(() => (b.name = v)));
				c.inputEl.addEventListener("change", () => ctx.done());
				if (!readOnly)
					new NameSuggest(ctx.app, c.inputEl, () => ctx.entryNames(b.section), (v) => {
						ctx.live(() => (b.name = v));
						ctx.done();
					});
			});
			toggle(opt("card"), "card", false);
			if (b.card) cardLook();
			return;
		}
		default:
			if (!ctx.canSpan) hint("noOptions");
	}
}

/**
 * Las partes de un texto compuesto (2026-12-05), en orden: un campo (con «Con etiqueta») o un texto fijo, cada una con
 * subir, bajar y quitar; y debajo, «Añadir campo» y «Añadir texto».
 */
function compoundParts(el: HTMLElement, b: Extract<Block, { type: "compound" }>, ctx: OptionsContext): void {
	const { readOnly } = ctx;
	el.createDiv({ cls: "strakes-tpl-hint", text: opt("partsHint") });
	b.parts.forEach((p, i) => {
		const s = new Setting(el);
		if ("text" in p) {
			s.setName(opt("partText")).addText((c) => {
				c.setValue(p.text).setPlaceholder(opt("partTextPlaceholder")).setDisabled(readOnly);
				// Los espacios cuentan («, »): el texto se guarda tal cual.
				c.onChange((v) => ctx.live(() => (p.text = v)));
				c.inputEl.addEventListener("change", () => ctx.done());
			});
		} else {
			s.setName(opt("partField"))
				.addDropdown((d) => {
					for (const f of fieldsOfKind(ctx.kind)) d.addOption(f, T(FIELD_LABELS[f]));
					d.setValue(p.field)
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => (p.field = v as AnyFieldId)));
				})
				.addToggle((t) =>
					t
						.setTooltip(opt("partLabel"))
						.setValue(!!p.label)
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => put(p, "label", v ? true : undefined))),
				);
		}
		const move = (to: number) => ctx.commit(() => b.parts.splice(to, 0, ...b.parts.splice(i, 1)));
		s.addExtraButton((x) => x.setIcon("arrow-up").setTooltip(T("sbForm.moveUp")).setDisabled(readOnly || i === 0).onClick(() => move(i - 1)));
		s.addExtraButton((x) => x.setIcon("arrow-down").setTooltip(T("sbForm.moveDown")).setDisabled(readOnly || i === b.parts.length - 1).onClick(() => move(i + 1)));
		s.addExtraButton((x) => x.setIcon("trash-2").setTooltip(T("sbForm.remove")).setDisabled(readOnly).onClick(() => ctx.commit(() => b.parts.splice(i, 1))));
	});
	if (readOnly) return;
	const add = (part: CompoundPart) => ctx.commit(() => b.parts.push(part));
	new Setting(el)
		.addButton((x) => x.setButtonText(opt("addField")).onClick(() => add({ field: fieldsOfKind(ctx.kind)[0], label: true })))
		.addButton((x) => x.setButtonText(opt("addText")).onClick(() => add({ text: " · " })));
}

/** Sugerencias para el nombre de una entrada: las de su sección en el statblock de la vista previa. */
export class NameSuggest extends AbstractInputSuggest<string> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		/** Los nombres; pueden llegar más tarde (las fuentes instaladas de la Apariencia, 2026-12-06). */
		private names: () => string[] | Promise<string[]>,
		private pick: (name: string) => void,
	) {
		super(app, input);
	}

	async getSuggestions(query: string): Promise<string[]> {
		const q = query.trim().toLowerCase();
		return (await this.names()).filter((n) => n.toLowerCase().includes(q));
	}

	renderSuggestion(name: string, el: HTMLElement): void {
		el.setText(name);
	}

	selectSuggestion(name: string): void {
		this.input.value = name;
		this.pick(name);
		this.close();
	}
}
