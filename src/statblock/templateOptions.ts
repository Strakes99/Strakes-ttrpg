import { extraButton, moveArrows, resetArrow, stepRow } from "../ui/settingRows";
import { ColumnBar, columnBar, ColumnBarOptions, Share, toShares, toWeights, withAuto } from "../ui/columnBar";
import { AbstractInputSuggest, App, Setting } from "obsidian";
import { isQuietFocus } from "../ui/typing";
import { drawnSpellLabel } from "../spells/layout";
import { attachWrap } from "../links/wrapSelection";
import { contentLanguage, T, TC, TranslationKey } from "../i18n";
import { AnyFieldId, BIG_DATA_SHAPE, BigData, bigDataShape, Block, CellShape, CompoundPart, DEFAULT_MAX_TYPES, EntryBlock, SpellListLook, GridWidth, gridCells, hasCheckStyle, hasRowStyle, showsSub, isCheck, isOriginSection, isPcField, SectionField, CELL_SHOWS, CellColumn, CellItem, cellItems, CellShow, RangeLook, SPELL_FIELD_IDS, SPELL_TABLE_COLUMNS, WEAPON_TABLE_COLUMNS, TABLE_CELLS, TABLE_RANGE, TemplateKind, WEAPON_NOTE_ITEMS, weaponNoteItems, PropertyBlock, gridTrack, SPELL_COLUMN_ORDER, SPELL_WIDTH_COLUMNS, SYMBOL_WIDTH, SpellTableBlock, WeaponTableBlock, drawnWidths, setTableWidths, tableColumns, tableColumnWeights, widthOwners } from "./template";
import { TEXT_PARTS, TextPart } from "./appearance";
import { ORIGIN_TYPES } from "./data";
import { assignEntries, drawnFieldLabel, NamedEntry } from "./layout";
import { FIELD_GROUPS, fieldsOfKind, SECTION_IDS } from "./templateEdit";
import { OptionSuggest, SuggestOption } from "./formKit";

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
	/**
	 * Mientras se escribe en un campo de texto: se aplica y se ve en la vista previa, sin paso de deshacer.
	 * `patch` (1.11, paso 4c): el mismo cambio, hecho en lo ya dibujado, para verlo al momento al arrastrar; si devuelve
	 * `false` (no había nada), la vista previa se vuelve a dibujar.
	 */
	live: (apply: () => void, patch?: () => boolean) => void;
	/** Lo que dibuja este bloque en la vista previa, y a quién avisar cuando se vuelve a dibujar o cambia de ancho. */
	drawn?: () => HTMLElement[];
	onDrawn?: (sync: () => void) => void;
	/** Al terminar de escribir (salir del campo o Intro): el paso de deshacer. */
	done: () => void;
	/** Las entradas con nombre del statblock de la vista previa (para el bloque «entrada»). */
	entryNames: () => readonly NamedEntry[];
	/** El tipo de la plantilla (1.8, paso 4): los campos de «Propiedad» y de los textos compuestos son los suyos. */
	kind: TemplateKind;
	/** La plantilla lleva «Etiquetas largas». */
	longLabels?: boolean;
	/**
	 * Si el bloque puede ir a «Ancho completo» (1.10, paso 6b; maqueta 16.2): suelto o dentro de grupos (no de un plegable,
	 * una fila ni una cuadrícula).
	 */
	canSpan?: boolean;
	/**
	 * Los tipos de los bloques que lo contienen, del de fuera al de dentro (paso 11c.3i1): «Pegar al pie» no sale dentro de
	 * un plegable, una fila ni una rejilla (C30).
	 */
	parents?: Block["type"][];
	/** Dentro de un grupo a ancho completo (C27): en lugar de su opción, la línea «Ancho completo: lo decide el grupo». */
	spanByGroup?: boolean;
	/** Los campos que ya tienen una propiedad en la plantilla (paso 11c.3i3c): en «Campo», con `check` delante. */
	used?: ReadonlySet<AnyFieldId>;
	/** Las secciones que ya tienen un bloque en la plantilla (paso 12a): en «Sección», con `check` delante. */
	usedSections?: ReadonlySet<SectionField>;
	/**
	 * El valor de un campo en la vista previa, en texto (paso 11c.3i3c: en «Campo», en gris a la derecha); `""`, vacío;
	 * sin vista previa, `undefined`. `previewName`: el nombre de lo que se ve («Vacío en Goblin»). Se piden al buscar: la
	 * vista previa puede llegar después de dibujar el panel.
	 */
	fieldValue?: (f: AnyFieldId) => string | undefined;
	previewName?: () => string;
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
const partName = (p: TextPart, kind: TemplateKind): string =>
	T(kind === "spell" && p === "subtitle" ? "templateEditor.look.part.levelLine" : (`templateEditor.look.part.${p}` as TranslationKey));

/** Los textos de «Apariencia» de un tipo de plantilla: los conjuros no tienen títulos de sección (maqueta final, 5.5). */
const partsOfKind = (kind: TemplateKind): readonly TextPart[] => (kind === "spell" ? TEXT_PARTS.filter((p) => p !== "heading") : TEXT_PARTS);

/** Los datos de las columnas «Salvación» y «Efecto» de la tabla de conjuros (paso 11c.3i3d), con el nombre de su campo. */
const CELL_LABELS: Record<string, TranslationKey> = {
	save: "spell.field.save",
	attack: "spell.field.attack",
	damage: "spell.field.damage",
	healing: "spell.field.healing",
	conditions: "spell.field.conditions",
	short: "spell.field.shortEffect",
};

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
const SHORT_LABELS: Partial<Record<AnyFieldId, TranslationKey>> = { typeBase: "statblock.typeField", name: "statblock.nameField", ac: "statblock.ac", hp: "statblock.hp", pb: "statblock.pb", saves: "statblock.saves", challenge: "statblock.cr", vulnerabilities: "statblock.vulnerabilities", resistances: "statblock.resistances" };

/** La etiqueta con la que sale una propiedad sin la suya propia, como en la hoja: en el idioma del contenido y, con `long`, la larga (1.12, punto 28). */
export function drawnLabel(b: PropertyBlock, long?: boolean): string {
	const f = b.field;
	if ((SPELL_FIELD_IDS as readonly string[]).includes(f)) return drawnSpellLabel(f as (typeof SPELL_FIELD_IDS)[number], long);
	return drawnFieldLabel(splitLabel(b) ?? SHORT_LABELS[f] ?? FIELD_LABELS[f], long);
}

/** Las clases en campos sin «Clase»: su etiqueta es la del primer campo encendido (1.10, paso 12a). */
const splitLabel = (b: PropertyBlock): TranslationKey | undefined =>
	b.field !== "classes" || !b.split || b.splitClass !== false ? undefined : b.splitLevel !== false ? "statblock.pcLevel" : b.splitSubclass !== false ? "statblock.subclass" : undefined;

export const sectionName = (id: SectionField): string => T(`statblock.section.${id}` as TranslationKey);

/** Pone una opción en un bloque; `undefined` la borra (su valor por defecto). */
function put(o: object, key: string, value: unknown): void {
	const r = o as Record<string, unknown>;
	if (value === undefined) delete r[key];
	else r[key] = value;
}

const opt = (key: string) => T(`templateEditor.opt.${key}` as TranslationKey);

/** Lo que enseña la barra de «Anchos de columna»: sale de la plantilla y de lo que mide la vista previa. */
type BarModel = Pick<ColumnBarOptions, "columns" | "shares" | "sizes">;

/**
 * La barra, dentro de la fila de su opción, al día con la vista previa: al volver a dibujarse o cambiar de ancho, se ajusta y,
 * si ya no salen las mismas columnas, se rehace.
 */
function widthBar(s: Setting, ctx: OptionsContext, model: () => BarModel, on: Pick<ColumnBarOptions, "live" | "auto">): void {
	s.settingEl.addClass("strakes-col-setting");
	let bar: ColumnBar | undefined;
	let drawn = "";
	const sync = () => {
		if (bar?.busy()) return;
		const m = model();
		const now = JSON.stringify([m.columns, m.shares.map((x) => x === null)]);
		if (bar && now === drawn) return bar.update(m.shares, m.sizes);
		bar?.el.remove();
		bar = columnBar(s.settingEl, { ...m, ...on, readOnly: ctx.readOnly, done: ctx.done });
		drawn = now;
	};
	sync();
	ctx.onDrawn?.(sync);
}

/** Lo medido en la vista previa, en partes de 1 y de 0,1 % en 0,1 % (los píxeles no dan para más). */
const measuredShares = (px: number[]): number[] => {
	const total = px.reduce((sum, x) => sum + x, 0);
	const rounded = px.map((x) => Math.max(1, Math.round((x / total) * 1000)));
	const sum = rounded.reduce((a, x) => a + x, 0);
	return rounded.map((x) => x / sum);
};

/**
 * «Anchos de columna» de una rejilla (1.11, paso 4c; antes, los pesos escritos, «3 2 auto»): la barra. La plantilla no se
 * reescribe hasta que se cambia algo; los pesos de más (con menos columnas que antes) se conservan.
 */
export function gridWidths(s: Setting, g: Extract<Block, { type: "grid" }>, ctx: OptionsContext): void {
	const def = gridDefaultWidths(g).split(" ");
	const arrow = resetArrow(s, !g.widths, ctx.readOnly, () => ctx.commit(() => delete g.widths));
	const tops = () => (ctx.drawn?.() ?? []).flatMap((el) => (el.hasClass("strakes-stat-top-stack") ? Array.from(el.querySelectorAll<HTMLElement>(":scope > .strakes-stat-top")) : [el]));
	const current = () =>
		toShares(
			def.map((d, i): Share => {
				const w = g.widths?.[i] ?? (d === "auto" ? d : 1);
				return w === "auto" ? null : w;
			}),
		);
	/** Lo que mide cada columna en la vista previa; apilada o sin dibujar, nada. */
	const measure = (): number[] | null => {
		for (const el of tops()) {
			const px = el.win.getComputedStyle(el).gridTemplateColumns.split(" ");
			if (px.length === def.length && px.every((x) => x.endsWith("px"))) return px.map(parseFloat);
		}
		return null;
	};
	const store = (next: Share[]) => {
		g.widths = [...toWeights(next).map((w): GridWidth => w ?? "auto"), ...(g.widths ?? []).slice(next.length)];
	};
	widthBar(
		s,
		ctx,
		() => {
			const px = measure();
			const total = px?.reduce((sum, x) => sum + x, 0) || 0;
			const shares = current();
			return {
				columns: def.map((_, i) => ({ name: T("templateEditor.opt.widthColumn", { n: i + 1 }) })),
				shares,
				sizes: shares.map((x, i) => (x === null && px && total ? px[i] / total : null)),
			};
		},
		{
			live: (next) =>
				ctx.live(
					() => {
						store(next);
						arrow(false);
					},
					() => {
						const els = tops();
						for (const el of els) el.setCssProps({ "--sb-grid-template": (g.widths ?? []).slice(0, next.length).map(gridTrack).join(" ") });
						return els.length > 0;
					},
				),
			auto: (i, on) =>
				ctx.commit(() => {
					const shares = current();
					// Al quitarla, vuelve a lo que medía.
					if (on) keep(g, `width${i}`, shares[i]);
					store(withAuto(shares, i, on, kept.get(g)?.[`width${i}`] as number | undefined));
				}),
		},
	);
}

/**
 * «Anchos de columna» de la tabla de conjuros o la de armas (1.11, paso 4c): la cabecera de la tabla de la vista previa, con
 * sus columnas y lo que miden. Las de un símbolo ocupan su sitio, sin moverse; una que la plantilla enseña pero la nota no
 * tiene (origen, maestría) sale en gris, con el suyo: el ajuste es el mismo en todas las notas (`drawnWidths`).
 */
export function tableWidths(s: Setting, b: SpellTableBlock | WeaponTableBlock, ctx: OptionsContext): void {
	const spell = b.type === "spellTable";
	const arrow = resetArrow(s, !b.widths, ctx.readOnly, () => ctx.commit(() => delete b.widths));
	const moving = tableColumns(b);
	const all = spell ? SPELL_COLUMN_ORDER.filter((c) => moving.includes(c) || (!(SPELL_WIDTH_COLUMNS as readonly string[]).includes(c) && !(b.hide as string[] | undefined)?.includes(c))) : moving;
	const fixed = (c: string) => !moving.includes(c);
	const name = (c: string) => T((!spell ? `statblock.weaponTable.col.${c}` : c === "name" ? "statblock.spellTable.col.name" : `statblock.spellTable.colFull.${c}`) as TranslationKey);
	const label = (c: string) => TC(`statblock.${b.type}.col.${c}` as TranslationKey);
	const tables = () => (ctx.drawn?.() ?? []).flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>("table.strakes-stat-data-table")));
	const heads = (table: HTMLElement) => Array.from(table.querySelectorAll<HTMLElement>("th"));
	const key = (th: HTMLElement) => all.find((c) => th.hasClass(`is-${c}`)) ?? "";
	widthBar(
		s,
		ctx,
		() => {
			const list = tables();
			// Una tabla plegada no mide nada.
			const table = list.find((x) => x.getBoundingClientRect().width > 0) ?? list[0];
			const px = new Map((table ? heads(table) : []).map((th) => [key(th), th.getBoundingClientRect().width] as const));
			const absent = (c: string) => !!table && ["prepared", "origin", "mastery"].includes(c) && !px.has(c);
			// «Preparado», de ancho fijo, no guarda sitio cuando no sale; las otras dos, sí (se lo queda la de delante).
			const shown = all.filter((c) => !fixed(c) || !absent(c));
			const total = [...px.values()].reduce((sum, x) => sum + x, 0);
			// Recién quitada o puesta una columna, la vista previa aún es la de antes: sin medir.
			const drawn = shown.filter((c) => !absent(c));
			const measured = total > 0 && px.size === drawn.length && drawn.every((c) => px.has(c));
			const weights = tableColumnWeights(b, moving);
			const owners = widthOwners(moving, (c) => !absent(c));
			// Lo que mide una columna con el sitio de la siguiente se parte entre las dos, según sus pesos.
			const own = (i: number) => ((px.get(owners[i]) ?? 0) * weights[i]) / weights.reduce((sum, w, k) => sum + (owners[k] === owners[i] ? w : 0), 0);
			const parts = b.widths || !measured ? toShares(weights) : measuredShares(moving.map((_, i) => own(i)));
			return {
				columns: shown.map((c) => ({ name: name(c), label: label(c), ...(fixed(c) ? { fixed: true } : absent(c) ? { absent: true } : {}) })),
				shares: shown.map((c) => (fixed(c) ? null : parts[moving.indexOf(c)])),
				sizes: shown.map((c) => (!fixed(c) ? null : measured ? (px.get(c) ?? 0) / total : SYMBOL_WIDTH / 100)),
			};
		},
		{
			live: (next) =>
				ctx.live(
					() => {
						setTableWidths(b, moving, next.filter((x): x is number => x !== null));
						arrow(false);
					},
					() => {
						const list = tables();
						for (const table of list) {
							const ths = heads(table);
							const widths = drawnWidths(b, ths.map(key));
							for (const th of ths) {
								const width = widths.get(key(th));
								if (width === undefined) continue;
								th.addClass("has-width");
								th.setCssProps({ "--sb-col-width": `${width}%` });
							}
						}
						return list.length > 0;
					},
				),
		},
	);
}

/** El reparto de una rejilla sin «Anchos de columna»: «1 1 auto» (las columnas de solo casillas, a su ancho; `render.ts`). */
export function gridDefaultWidths(g: Extract<Block, { type: "grid" }>): string {
	const blocks = gridCells(g);
	const columns = Math.max(1, g.columns);
	return Array.from({ length: columns }, (_, i) => {
		const col = blocks.filter((_b, j) => j % columns === i);
		return columns > 1 && col.length > 0 && col.every(isCheck) ? "auto" : "1";
	}).join(" ");
}

/**
 * El ancho de columna (en veces la letra de la nota, como «Ancho de columna») por debajo del cual la «Tabla de conjuros»
 * parte palabras (tras probar el paso 11c.3d, pedido del desarrollador el 2026-12-17): medido en la hoja de Danavar, con
 * cabeceras en grosor 900 y versalitas, ninguna columna parte palabras por encima de unos 600 px (×37,5); con margen para el
 * relleno del marco, ×40.
 */
const SPELL_TABLE_MIN_EM = 40;
/** Lo mismo para la «Tabla de armas» (aprobado el 2026-12-17): medido en Danavar, con Maestría, unos 510 px (×32); ×35. */
const WEAPON_TABLE_MIN_EM = 35;

/** Los grupos de opciones de un bloque (paso 11c.3i3a): qué muestra, cómo se ve y lo demás. */
type OptionGroup = "content" | "look" | "more";
const OPTION_GROUPS: readonly OptionGroup[] = ["content", "look", "more"];

/**
 * Dónde van las filas de un bloque (paso 11c.3i3a): `intro`, la explicación de arriba; `at()`, el grupo en el que se
 * está (lo apunta como usado); `into()`, el que sigue.
 */
interface OptionPlaces {
	intro: HTMLElement;
	at: () => HTMLElement;
	into: (g: OptionGroup) => void;
}

/**
 * La etiqueta «PJ» (paso 11c.3i3a; D6, corregida el 2026-12-16): junto al nombre de lo que solo sirve en un personaje
 * jugador. Se ve siempre: una plantilla puede servir para criaturas y para PJ (N3).
 */
export function pcTag(nameEl: HTMLElement): HTMLElement {
	return nameEl.createSpan({ cls: "strakes-tpl-pc", text: T("templateEditor.pcTag"), attr: { "aria-label": T("templateEditor.pcTagDesc") } });
}

/**
 * Las opciones de un bloque (paso 11c.3i3a): debajo de la explicación, «Contenido», «Aspecto» y «Más opciones», abiertos y
 * con su título; con un solo grupo, sin títulos (O2). «Ancho completo» va siempre a «Más opciones».
 */
export function renderBlockOptions(el: HTMLElement, b: Block, ctx: OptionsContext): void {
	const intro = el.createDiv();
	const groups = {} as Record<OptionGroup, HTMLElement>;
	for (const g of OPTION_GROUPS) groups[g] = el.createDiv({ cls: "strakes-tpl-opt-group" });
	const used = new Set<OptionGroup>();
	let now: OptionGroup = "content";
	const at = () => (used.add(now), groups[now]);
	renderOwnOptions({ intro, at, into: (g) => (now = g) }, b, ctx);
	if (ctx.canSpan) {
		now = "more";
		// Dentro de un grupo a ancho completo, la opción de cada hijo no hace nada (C27).
		if (ctx.spanByGroup) at().createDiv({ cls: "strakes-tpl-hint", text: T("templateEditor.opt.fullWidthByGroup") });
		// «Ancho completo» (1.10, paso 6b): en todos los bloques que pueden.
		else
			new Setting(at())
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
	const shown = OPTION_GROUPS.filter((g) => used.has(g));
	for (const g of OPTION_GROUPS) if (!used.has(g)) groups[g].remove();
	// El título, delante de las filas del grupo (como los de General y Entradas, sin envoltorio).
	if (shown.length > 1) for (const g of shown) groups[g].prepend(new Setting(groups[g]).setName(opt(`group.${g}`)).setHeading().settingEl);
	if (!shown.length && !intro.childElementCount) intro.createDiv({ cls: "strakes-tpl-hint", text: opt("noOptions") });
	if (!intro.childElementCount) intro.remove();
}

/** Las opciones propias de cada tipo de bloque, cada una en su grupo. */
function renderOwnOptions(place: OptionPlaces, b: Block, ctx: OptionsContext): void {
	const { readOnly } = ctx;
	const { into } = place;
	/**
	 * Lo que depende de otra opción (S6), con sangría y una línea a la izquierda, un escalón por cada nivel (S24, 1.10,
	 * paso 11c.3i3d): las filas que se crean dentro de `under`.
	 */
	let depth = 0;
	const under = <R>(build: () => R): R => {
		depth++;
		try {
			return build();
		} finally {
			depth--;
		}
	};
	/**
	 * Una lista de datos que se eligen (paso 11c.3i3d; la tabla de armas desde el 11c.7a): una fila por dato, con «Siempre»,
	 * «Si no hay nada antes» o «No», su flecha de restablecer y las de subir y bajar (como las partes de un texto compuesto).
	 * `store` recibe la lista entera o, si es la de por defecto, nada.
	 */
	const showList = (items: readonly CellItem[], defaults: readonly CellItem[], label: (key: string) => string, store: (list: CellItem[] | undefined) => void) => {
		const save = (list: CellItem[]) => ctx.commit(() => store(JSON.stringify(list) === JSON.stringify(defaults) ? undefined : list));
		items.forEach((x, i) => {
			const def = defaults.find((k) => k.key === x.key)?.show ?? "always";
			const setShow = (show: CellShow) => save(items.map((y) => (y.key === x.key ? { key: y.key, show } : { ...y })));
			const s = row(label(x.key)).addDropdown((d) => {
				for (const v of CELL_SHOWS) d.addOption(v, opt(`cellShow.${v}`));
				d.setValue(x.show)
					.setDisabled(readOnly)
					.onChange((v) => setShow(v as CellShow));
			});
			resetArrow(s, x.show === def, readOnly, () => setShow(def));
			const move = (to: number) => {
				const list = items.map((y) => ({ ...y }));
				list.splice(to, 0, ...list.splice(i, 1));
				save(list);
			};
			moveArrows(s, i, items.length, readOnly, move);
		});
	};
	const row = (name: string, desc?: string) => {
		const s = new Setting(place.at()).setName(name);
		if (desc) s.setDesc(desc);
		return stepRow(s, depth);
	};
	/** Con la etiqueta «PJ» (D6). */
	const pc = (s: Setting) => (pcTag(s.nameEl), s);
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
	/** «Dato principal» (paso 11c.5): el número grande, el modificador (por defecto) o la puntuación. */
	const mainData = () =>
		dropdown(opt("mainData"), "big", [
			["mod", opt("mainMod")],
			["score", opt("mainScore")],
		]);
	/** «Líneas»: antes, después o las dos (1.12; eran dos interruptores), con su explicación (C23), en «Más opciones». */
	const lines = () => {
		into("more");
		pick(
			row(opt("lines"), opt("lineDesc")),
			[
				["", opt("linesNone")],
				["before", opt("linesBefore")],
				["after", opt("linesAfter")],
				["both", opt("linesBoth")],
			],
			(() => {
				const { lineBefore, lineAfter } = b as { lineBefore?: boolean; lineAfter?: boolean };
				return lineBefore && lineAfter ? "both" : lineBefore ? "before" : lineAfter ? "after" : "";
			})(),
			(v) => {
				put(b, "lineBefore", v === "before" || v === "both" || undefined);
				put(b, "lineAfter", v === "after" || v === "both" || undefined);
			},
		);
	};
	/**
	 * Un desplegable que decide varias claves a la vez (1.12, paso 5: donde había dos interruptores para una sola elección);
	 * la primera opción es la de por defecto. `store` escribe lo elegido.
	 */
	const pick = (s: Setting, options: [string, string][], now: string, store: (v: string) => void) => {
		s.addDropdown((d) => {
			for (const [value, label] of options) d.addOption(value, label);
			d.setValue(now)
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => store(v)));
		});
		return resetArrow(s, now === options[0][0], readOnly, () => ctx.commit(() => store(options[0][0]))), s;
	};
	/** «Orden» de las tablas y de las listas de conjuros (1.11, punto 5.10). */
	const orders: [string, string][] = [
		["", opt("orderNote")],
		["alpha", opt("orderAlpha")],
	];
	/** Un desplegable; `def`, el valor por defecto (sin la clave, no se escribe): el primero, salvo que se diga otro. */
	const dropdown = (name: string, key: string, options: [string, string][], parse: (v: string) => unknown = (v) => v, def = options[0][0]) => {
		const now = (b as unknown as Record<string, unknown>)[key] as string | number | undefined;
		const s = row(name).addDropdown((d) => {
			for (const [value, label] of options) d.addOption(value, label);
			d.setValue(now === undefined ? def : String(now))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(b, key, v === def ? undefined : parse(v))));
		});
		resetArrow(s, now === undefined || String(now) === def, readOnly, () => ctx.commit(() => put(b, key, undefined)));
		return s;
	};
	/**
	 * Un texto; vacío, se borra. Los obligatorios (`required`: el texto de un bloque «Texto», el título de un plegable)
	 * se quedan vacíos: sin la clave, el árbol y el dibujo fallaban (revisión de la 1.6).
	 */
	const text = (name: string, key: string, placeholder: string, desc?: string, area = false, required = false) => {
		const now = (b as unknown as Record<string, unknown>)[key];
		// Los obligatorios no tienen valor por defecto: sin flecha (T17).
		let arrow = (_: boolean) => {};
		const setup = (c: { setValue(v: string): unknown; setPlaceholder(v: string): unknown; setDisabled(v: boolean): unknown; onChange(f: (v: string) => unknown): unknown; inputEl: HTMLElement }) => {
			c.setValue(typeof now === "string" ? now : "");
			c.setPlaceholder(placeholder);
			c.setDisabled(readOnly);
			c.onChange((v) =>
				ctx.live(() => {
					put(b, key, v.trim() ? v : required ? "" : undefined);
					arrow(!v.trim());
				}),
			);
			c.inputEl.addEventListener("change", () => ctx.done());
			return c;
		};
		const s = row(name, desc);
		if (area)
			s.addTextArea((c) => {
				setup(c);
				c.inputEl.addClass("strakes-tpl-textarea");
				// Admite Markdown: un signo rodea lo seleccionado (1.11, paso 1c).
				attachWrap(c.inputEl);
			});
		else s.addText((c) => void setup(c));
		if (!required) arrow = resetArrow(s, typeof now !== "string" || !now.trim(), readOnly, () => ctx.commit(() => put(b, key, undefined)));
		return s;
	};
	/**
	 * La fila «Título» (paso 11c.3i3a, T1), igual en todos los bloques con título: el campo, con el título que tomará en
	 * gris, y su interruptor «Mostrar el título» (encendido por defecto; apagado, el campo se desactiva sin ocultarse, S6).
	 * El Plegable, sin interruptor (`placeholder` vacío): el título es lo que se pulsa.
	 */
	const titleRow = (key: "label" | "title", placeholder: string) => {
		const r = b as unknown as Record<string, unknown>;
		const switchable = placeholder !== "";
		const shown = !switchable || r.showTitle !== false;
		const s = row(opt("title"));
		const written = typeof r[key] === "string" && !!r[key].trim();
		let arrow = (_: boolean) => {};
		s.addText((c) => {
			c.setValue(typeof r[key] === "string" ? r[key] : "")
				.setPlaceholder(placeholder)
				.setDisabled(readOnly || !shown);
			c.onChange((v) =>
				ctx.live(() => {
					put(b, key, v.trim() ? v : switchable ? undefined : "");
					arrow(!v.trim());
				}),
			);
			c.inputEl.addEventListener("change", () => ctx.done());
		});
		// La flecha, del campo (T17): detrás de él y antes del interruptor; el Plegable no la tiene (su título es obligatorio).
		if (switchable) arrow = resetArrow(s, !written, readOnly || !shown, () => ctx.commit(() => put(b, key, undefined)));
		// Sin texto al pasar el ratón: un interruptor de dos estados dentro de su fila no lo necesita (U3, paso 11c.8c; P13).
		// Para los lectores de pantalla, con el nombre de la fila.
		if (switchable)
			s.addToggle((t) => {
				t.setValue(shown)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => put(b, "showTitle", v ? undefined : false)));
				t.toggleEl.setAttr("aria-label", opt("title"));
			});
		return s;
	};
	/** Una explicación del bloque, arriba, antes de los grupos. */
	const explain = (key: string) => place.intro.createDiv({ cls: "strakes-tpl-hint", text: opt(key) });
	/** El interruptor de una columna de una tabla (`hide`, las que no se ven), común a la de conjuros y la de armas. */
	const columnToggle = <C extends string>(s: Setting, table: { hide?: C[] }, columns: readonly C[], c: C) =>
		s.addToggle((t) =>
			t
				.setValue(!table.hide?.includes(c))
				.setDisabled(readOnly)
				.onChange((on) =>
					ctx.commit(() => {
						const hide = columns.filter((x) => (x === c ? !on : !!table.hide?.includes(x)));
						if (hide.length) table.hide = hide;
						else delete table.hide;
					}),
				),
		);
	/** «Tipos de daño a elegir» de una tabla (1.11), debajo de la columna del daño. */
	const maxTypes = () =>
		dropdown(
			opt("maxTypes"),
			"maxTypes",
			[["all", opt("maxTypesAll")], ...[2, 3, 4, 5].map((n): [string, string] => [String(n), T("templateEditor.opt.maxTypesUpTo", { n })]), ["1", opt("maxTypesNone")]],
			(v) => (v === "all" ? v : Number(v)),
			String(DEFAULT_MAX_TYPES),
		).setDesc(opt("maxTypesDesc"));
	/** Una línea en gris dentro del grupo en el que se está. */
	const hint = (key: string) => place.at().createDiv({ cls: "strakes-tpl-hint", text: opt(key) });
	/** El texto de «Apariencia» con el que se ve el bloque (2026-12-05); `def`, el de por defecto, va primero. */
	const textStyle = (def: TextPart) =>
		dropdown(opt("textStyle"), "style", [def, ...partsOfKind(ctx.kind).filter((p) => p !== def)].map((p): [string, string] => [p, partName(p, ctx.kind)]));
	/**
	 * «Plegable», igual en todas partes (S14; 1.12, paso 5): No · Abierto · Plegado, en `fold`. En el bloque «Plegable», sin el
	 * «No» (`collapsed`).
	 */
	const foldRow = (target: { fold?: "open" | "closed" }, desc?: string) =>
		pick(
			row(opt("fold"), desc),
			[
				["", opt("foldNo")],
				["open", opt("foldOpen")],
				["closed", opt("foldClosed")],
			],
			target.fold ?? "",
			(v) => put(target, "fold", v || undefined),
		);

	/**
	 * Cómo se ve un valor con su etiqueta (`CellShape`; 1.10, paso 12a), igual en una propiedad y en la fila de datos de una
	 * tarjeta: «Etiqueta» (dónde va), «Texto grande» y «En cuadro». `def`: la forma por defecto; `ownLabel`: lo que va debajo de
	 * «Etiqueta» cuando hay etiqueta (su texto, en una propiedad).
	 */
	const shapeRows = (now: CellShape, def: Readonly<CellShape>, store: (s: CellShape) => void, ownLabel?: () => void) => {
		const set = (change: CellShape) =>
			ctx.commit(() => {
				const s = { labelAt: now.labelAt, large: now.large, inBox: now.inBox, ...change };
				store({ ...(s.labelAt ? { labelAt: s.labelAt } : {}), ...(s.large ? { large: true } : {}), ...(s.inBox ? { inBox: true } : {}) });
			});
		const at = (v: string) => set({ labelAt: v === "before" ? undefined : (v as CellShape["labelAt"]) });
		const label = row(opt("label")).addDropdown((d) => {
			for (const v of ["before", "after", "above", "below", "none"]) d.addOption(v, opt(`labelAt.${v}`));
			d.setValue(now.labelAt ?? "before")
				.setDisabled(readOnly)
				.onChange(at);
		});
		resetArrow(label, now.labelAt === def.labelAt, readOnly, () => set({ labelAt: def.labelAt }));
		if (now.labelAt !== "none" && ownLabel) under(ownLabel);
		for (const key of ["large", "inBox"] as const)
			row(opt(key), key === "inBox" ? opt("inBoxDesc") : undefined).addToggle((t) =>
				t
					.setValue(now[key] === true)
					.setDisabled(readOnly)
					.onChange((on) => set({ [key]: on })),
			);
	};
	/**
	 * Las opciones de tarjeta (1.10, paso 7c), en las secciones con tarjetas y en las entradas sueltas como tarjeta.
	 * `afterSlots`: lo que va justo detrás de «Espacios en la tarjeta» (el número de espacios); devuelve si lo ha puesto.
	 */
	const cardLook = (afterSlots?: () => void): boolean => {
		toggle(opt("centerTitle"), "centerTitle", false);
		// «Fila de datos» (sin ella, en línea) y, con ella, la forma de sus celdas (`bigData`); al encenderla, Texto grande con la
		// etiqueta debajo.
		const card = b as { bigData?: BigData };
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
		if (now === undefined) return false;
		// Lo que depende de la fila de datos, debajo de ella (S24).
		return under(() => {
			shapeRows(bigDataShape(now), BIG_DATA_SHAPE, (s) => (card.bigData = s.labelAt === "below" && s.large && !s.inBox ? true : s));
			const spells = b.type === "section" ? b.field === "spellcasting" : b.type === "entry" && picksSpells(b);
			// «Opciones elegidas» (1.10, paso 11c.7b; maqueta del 11c.7, §2): las opciones de cada entrada en la fila de datos. No
			// en la de lanzamiento de conjuros, que no tiene opciones de clase (no hacía nada; visto al probar el 11c.10).
			if (!spells)
				dropdown(opt("optionsData"), "optionsData", [
					["", opt("optionsDataNone")],
					["max", opt("optionsDataMax")],
					["chosen", opt("optionsDataChosen")],
					["both", opt("optionsDataBoth")],
				]);
			// La tarjeta de lanzamiento de conjuros (1.10, paso 9b; maqueta 6.5): con la fila de datos. Igual en la sección y en una
			// entrada suelta (paso 11c.3i2, C28).
			if (!spells) return false;
			// «Datos en una fila» (paso 12a), lo primero: es de la fila de datos.
			toggle(opt("statsInRow"), "statsInRow", false, opt("statsInRowDesc"));
			dropdown(
				opt("slotsLayout"),
				"slotsLayout",
				[
					["", opt("slotsLayoutLines")],
					["columns", opt("slotsLayoutColumns")],
					["rows", opt("slotsLayoutRows")],
				],
			).setDesc(opt("slotsLayoutDesc"));
			// Con los espacios aparte, dónde va su recuperación (paso 11c.7e, al probarlo), justo debajo (S6, S24).
			if ((b as { slotsLayout?: string }).slotsLayout)
				under(() =>
					dropdown(opt("slotsRecovery"), "slotsRecovery", [
						["", opt("slotsRecoveryLevels")],
						["title", opt("slotsRecoveryTitle")],
					]).setDesc(opt("slotsRecoveryDesc")),
				);
			// El número de espacios depende de «Espacios en la tarjeta»: con escalón, como su recuperación (U9, paso 11c.8c; S24).
			if (afterSlots) under(afterSlots);
			toggle(opt("abilityLine"), "abilityLine", true, opt("abilityLineDesc"));
			return true;
		});
	};

	/** Las listas de conjuros: en la sección y en un bloque «entrada» que elige un bloque de lanzamiento de conjuros (1.11). */
	const spellRows = (b: SpellListLook) => {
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
		// Debajo, en el orden de las opciones (maqueta de las opciones en la hoja, versión 3): qué se ve, «Conjuros en
		// lista» y, con los no preparados aparte, «Conjuros sin preparar en lista», con un escalón más, como «Opciones sin elegir
		// en lista» (A4 de la revisión final del 11c; excepción de S24: cambia cómo se ve lo que elige la fila de encima).
		if (lists !== "none")
			under(() => {
				pc(
					dropdown(opt("unprepared"), "spellLists", [
						["", opt("unpreparedWith")],
						["folded", opt("unpreparedApart")],
						["prepared", opt("unpreparedHidden")],
					]),
				);
				toggle(opt("spellList"), "spellList", false);
				if (lists === "folded") under(() => pc(toggle(opt("spellRestList"), "spellRestList", false)));
			});
		// Fuera de lo de arriba: también ordena las listas al día, que se ven siempre.
		dropdown(opt("spellOrder"), "order", orders).setDesc(opt("orderSpellsDesc"));
		pc(
			dropdown(
				opt("spellCounts"),
				"spellCounts",
				[
					["", opt("spellCountsMax")],
					["marked", opt("spellCountsMarked")],
				],
			).setDesc(opt("spellCountsDesc")),
		);
	};
	/** «Número de espacios»: con los espacios aparte, no sale (C10). */
	const slotCountRow = () => {
		const x = b as { cards?: boolean; card?: boolean; bigData?: unknown; slotsLayout?: string };
		if (!((x.cards || x.card) && x.bigData && x.slotsLayout)) toggleOn(opt("slotCount"), "noSlotCount", opt("slotCountDesc"));
	};
	/** ¿Elige este bloque «entrada» un bloque de lanzamiento de conjuros? Sin sección, el de la vista previa con su nombre. */
	const picksSpells = (b: EntryBlock) => {
		if (b.section) return b.section === "spellcasting";
		const list = ctx.entryNames();
		const k = assignEntries([b], list).get(0);
		return k !== undefined && list[k].spell === true;
	};

	switch (b.type) {
		// «Línea antes» y «Línea después» en todos los bloques con contenido (T6, 11c.3j2); el Grupo y la Fila no: son
		// contenedores, y la línea va en su primer o su último bloque.
		case "title":
			explain("titleHint");
			lines();
			return;
		// Cada bloque, con una frase arriba que dice qué es (los de estructura, 1.10, paso 11c.7e; maqueta del 11c.7, §10; los
		// demás, paso 11c.8b, U4): sin ejemplos ni cómo se ve (P25). La Descripción no lleva: su nombre basta.
		case "group":
			explain("groupHint");
			into("look");
			toggle(opt("labelColumn"), "labelColumn", false, opt("labelColumnDesc"));
			toggle(opt("boxed"), "boxed", false, opt("boxedDesc"));
			// Solo en una casilla de rejilla, cuyo alto llena (1.10, paso 12a).
			if (ctx.parents?.[ctx.parents.length - 1] === "grid")
				dropdown(opt("vertical"), "vertical", [
					["", opt("verticalTop")],
					["center", opt("alignCenter")],
					["spread", opt("verticalSpread")],
				]).setDesc(opt("verticalDesc"));
			into("more");
			toggle(opt("keepTogether"), "keepTogether", false, opt("keepTogetherDesc"));
			return;
		case "grid":
			explain("gridHint");
			into("look");
			{
				const columns = row(opt("columns")).addDropdown((d) => {
					for (let n = 1; n <= 6; n++) d.addOption(String(n), String(n));
					d.setValue(String(b.columns))
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => (b.columns = Number(v))));
				});
				// Con su flecha, a 2 como una rejilla nueva (U11, paso 11c.8c).
				resetArrow(columns, b.columns === 2, readOnly, () => ctx.commit(() => (b.columns = 2)));
			}
			// «Apilar con poco sitio» (paso 11c.4): con una columna no hay nada que apilar; justo debajo de «Columnas», con escalón
			// (U7, paso 11c.8c; S24).
			if (b.columns > 1) under(() => toggle(opt("stack"), "stack", false, opt("stackDesc")));
			toggle(opt("columnLines"), "columnLines", false);
			// Con una columna, no hay nada que repartir (S6).
			if (b.columns > 1) gridWidths(row(opt("widths"), opt("widthsDesc")), b, ctx);
			lines();
			return;
		case "property": {
			explain("propertyHint");
			// «Desafío» (C26): en un PJ, el nivel y la experiencia.
			const setField = (v: AnyFieldId) =>
				ctx.commit(() => {
					b.field = v;
					// El texto de detrás del Desafío ya no existe (C3): apagado era lo mismo que sin los PX.
					if (b.field === "challenge" && b.detail === false) {
						delete b.detail;
						b.xp = false;
					}
					// «Casilla» es solo de Ritual y Concentración: con otro campo, vuelve a «En línea» (1.10, paso 11c.3a, C5).
					if (b.style === "check" && !hasCheckStyle(b.field)) delete b.style;
					// «Fila, con su marca» es solo de la Iniciativa (paso 11c.7c).
					if (b.style === "row" && !hasRowStyle(b.field)) delete b.style;
				});
			const field = row(opt("field"), b.field === "challenge" ? opt("challengeDesc") : undefined).addText((c) => fieldPicker(c.inputEl, b.field, ctx, setField));
			if (isPcField(b.field)) pc(field);
			// «Con el texto de detrás», con el nombre de su dato (paso 11c.3i1); en el Desafío ya no está: lo hacen los PX.
			if (b.field === "ac") toggle(opt("detailAc"), "detail", true);
			if (b.field === "hp") {
				toggle(opt("detailHp"), "detail", true);
				// Los del tracker o un hueco (1.10, paso 12a), y cómo se reparten, con el mismo control que las salvaciones.
				toggle(opt("currentHp"), "currentHp", false, opt("currentHpDesc"));
				if (b.currentHp)
					under(() => {
						// La de los PG tiene una más, «Abreviada» (paso 12b), en `hpShort`.
						const set = (v: string) =>
							ctx.commit(() => {
								put(b, "hpColumns", v === "columns" || undefined);
								put(b, "hpShort", v === "short" || undefined);
							});
						const now = b.hpColumns ? "columns" : b.hpShort ? "short" : "";
						const s = row(opt("savesLayout"), opt("hpLayoutDesc")).addDropdown((d) =>
							d.addOption("", opt("savesInline")).addOption("short", opt("hpShort")).addOption("columns", opt("savesColumns")).setValue(now).setDisabled(readOnly).onChange(set),
						);
						resetArrow(s, !now, readOnly, () => set(""));
					});
			}
			// «Fila, con su marca» no la dibuja (1.12, punto 30).
			if (b.field === "initiative" && b.style !== "row") toggle(opt("detailInitiative"), "detail", true);
			if (b.field === "senses")
				pick(
					row(opt("passive"), opt("passiveDesc")),
					[
						["", opt("cellShow.always")],
						["others", opt("passiveOthers")],
						["no", opt("cellShow.never")],
					],
					b.passive === false ? "no" : b.passiveEmpty ? "others" : "",
					(v) => {
						put(b, "passive", v === "no" ? false : undefined);
						put(b, "passiveEmpty", v === "others" || undefined);
					},
				);
			if (b.field === "speed") toggle(opt("walkLabel"), "walkLabel", false, opt("walkLabelDesc"));
			// «Todas las habilidades» y, desde el paso 11c.5, «Todas las salvaciones»: en su tabla, con sus marcas si se quiere.
			if (b.field === "skills" || b.field === "saves") {
				const skills = b.field === "skills";
				toggle(opt(skills ? "allSkills" : "allSaves"), "all", false, opt(skills ? "allSkillsDesc" : "allSavesDesc"));
				if (b.all)
					under(() => {
						dropdown(
							opt("columns"),
							"allColumns",
							[
								["1", T("templateEditor.look.columnsOne")],
								["2", T("templateEditor.look.columnsTwo")],
							],
							Number,
							"2",
						);
						toggle(opt("profMarks"), "marks", false, opt("profMarksDesc"));
						toggle(opt("modFirst"), "modFirst", false, opt("modFirstDesc"));
						// La iniciativa y la concentración en la última fila (paso 11c.7c, §5 y §6); por la regla S14, sin «Con».
						if (skills) toggle(opt("withInitiative"), "initiative", false);
						else toggle(opt("withConcentration"), "concentration", false, opt("withConcentrationDesc"));
					});
			}
			if (b.field === "challenge") {
				toggle(opt("cr"), "cr", true);
				toggle(opt("xp"), "xp", true);
				// Sin los PX, ni los de la guarida ni cómo se escriben (C3).
				if (b.xp !== false)
					under(() => {
						toggle(opt("xpLair"), "xpLair", true);
						dropdown(opt("xpStyle"), "xpStyle", [
							["2024", opt("xpStyle2024")],
							["2014", opt("xpStyle2014")],
						]);
					});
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
			}
			// Tras el paso 1d de la 1.11: lo que solo salía en la tabla de conjuros, o siempre.
			if (b.field === "components" || b.field === "materials") toggle(opt("requiredMaterial"), "withRequired", false, opt("withRequiredDesc"));
			if (b.field === "targets") toggle(opt("withPerLevel"), "withPerLevel", true, opt("targetsPerLevelDesc"));
			if (b.field === "save") toggle(opt("saveSuccess"), "withSuccess", true, opt("saveSuccessDesc"));
			if (b.field === "book")
				dropdown(opt("bookPart"), "bookPart", [
					["", opt("bookPartBoth")],
					["source", opt("bookPartSource")],
					["page", opt("bookPartPage")],
				]);
			if (b.field === "damage" || b.field === "healing") toggle(opt("withPerLevel"), "withPerLevel", false, opt("withPerLevelDesc"));
			if (b.field === "range") {
				// «Área» y «Separación» (paso 11c.3i3d; maqueta de formularios V2, «Fuera del formulario»).
				dropdown(
					opt("rangeArea"),
					"rangeArea",
					[
						["none", opt("rangeAreaNone")],
						["", opt("rangeAreaSelf")],
						["always", opt("rangeAreaAlways")],
					],
					undefined,
					"",
				).setDesc(opt("rangeAreaDesc"));
				// Sin el área, ni abreviada, ni separación, ni «Personal» delante (C8).
				if (b.rangeArea !== "none")
					under(() => {
						toggle(opt("shortArea"), "shortArea", false, opt("shortAreaDesc"));
						dropdown(opt("areaJoin"), "areaJoin", [
							["", opt("areaJoinParens")],
							["comma", opt("areaJoinComma")],
							["space", opt("areaJoinSpace")],
						]).setDesc(opt("areaJoinDesc"));
						toggleOn(opt("selfBeforeArea"), "withoutSelf", opt("selfBeforeAreaDesc"));
					});
			}
			if (b.field === "duration") toggleOn(opt("concentrationWord"), "withoutConcentration", opt("concentrationWordDesc"));
			// Sintonización de un PJ (1.10, paso 4; maqueta 4.3).
			if (b.field === "attunement") pc(toggle(opt("slots"), "slots", false, opt("slotsDesc")));
			// Equipo (1.10, paso 11c.7d; maqueta del 11c.7, §7): sin lo sintonizado, que sale en «Sintonización».
			if (b.field === "gear") {
				pc(toggle(opt("gearAttuned"), "attuned", true, opt("gearAttunedDesc")));
				// Sin las armas que ya tienen su ataque (paso 11c.8a, pedido al probarlo).
				toggle(opt("gearAttacked"), "attacked", true, opt("gearAttackedDesc"));
			}
			// Clases (paso 11c.7d; maqueta del 11c.7, §9): en campos, con cuáles debajo; sin separar, cómo se escribe el nivel.
			if (b.field === "classes") {
				toggle(opt("classesSplit"), "split", false);
				if (b.split)
					under(() => {
						toggle(T("statblock.class"), "splitClass", true);
						pick(
							row(T("statblock.pcLevel"), opt("splitLevelDesc")),
							[
								["", opt("cellShow.always")],
								["several", opt("splitLevelSeveral")],
								["no", opt("cellShow.never")],
							],
							b.splitLevel === false ? "no" : b.splitLevelHide ? "several" : "",
							(v) => {
								put(b, "splitLevel", v === "no" ? false : undefined);
								put(b, "splitLevelHide", v === "several" || undefined);
							},
						);
						toggle(T("statblock.subclass"), "splitSubclass", true);
					});
				// Sin separar, cómo se escribe el nivel: con escalón, porque depende de «Separar en campos» (U8, paso 11c.8c; S24).
				else
					under(() =>
						dropdown(opt("classLevel"), "classLevel", [
							["", opt("typeLineClassesNumber")],
							["level", opt("typeLineClassesLevel")],
						]),
					);
			}
			// «Visible aunque esté vacío» y, con él, su texto (C21; los dos son `hideEmpty: false` e `ifMissing`). Apagado con
			// un texto escrito, `hideEmpty: true`: el texto se conserva sin contar. Con «Casilla», ninguno: se dibuja siempre.
			// Con la tabla de todas, tampoco: sale siempre (paso 12b).
			const table = b.all === true && (b.field === "saves" || b.field === "skills");
			if (b.style !== "check" && !table) {
				row(opt("visibleEmpty")).addToggle((t) =>
					t
						.setValue(b.hideEmpty === false)
						.setDisabled(readOnly)
						.onChange((on) => ctx.commit(() => put(b, "hideEmpty", on ? false : b.ifMissing ? true : undefined))),
				);
				if (b.hideEmpty === false) under(() => text(opt("emptyText"), "ifMissing", "—"));
			}
			into("look");
			// «Forma», solo en los campos con un dibujo propio: «Casilla» (1.8, paso 4b), en Ritual y Concentración, y «Fila, con su
			// marca» (1.10, paso 11c.7c), en la Iniciativa. Con él, ni «Etiqueta», ni «Texto grande» ni «En cuadro» (S6).
			const special = hasCheckStyle(b.field) ? "check" : hasRowStyle(b.field) ? "row" : undefined;
			if (special) {
				const style = dropdown(opt("style"), "style", [
					["", opt("styleNormal")],
					[special, opt(special === "check" ? "styleCheck" : "styleRow")],
				]);
				// De dónde sale su aspecto (C29): «Forma de las casillas», en General (Ritual y Concentración son de conjuro).
				if (b.style === "check") style.setDesc(opt("styleCheckDesc"));
			}
			// La tabla de todas las salvaciones o habilidades (paso 12b): su etiqueta es un título, encima o debajo, y la alineación lo
			// coloca; lo demás de la forma no le vale (S6).
			if (table) {
				const at = b.labelAt === "above" || b.labelAt === "below" ? b.labelAt : "";
				const set = (v: string) => ctx.commit(() => put(b, "labelAt", v || undefined));
				const label = row(opt("label")).addDropdown((d) =>
					d.addOption("", opt("labelAt.none")).addOption("above", opt("labelAt.above")).addOption("below", opt("labelAt.below")).setValue(at).setDisabled(readOnly).onChange(set),
				);
				resetArrow(label, !at, readOnly, () => set(""));
				if (at)
					under(() => {
						text(opt("labelText"), "label", drawnLabel(b, ctx.longLabels));
						dropdown(opt("align"), "align", [
							["", opt("alignStart")],
							["center", opt("alignCenter")],
							["end", opt("alignEnd")],
						]);
					});
				lines();
				return;
			}
			const labelText = () => void text(opt("labelText"), "label", drawnLabel(b, ctx.longLabels));
			if (b.style) under(labelText);
			else
				shapeRows(
					b,
					{},
					(s) => {
						for (const k of ["labelAt", "large", "inBox"] as const) put(b, k, s[k]);
					},
					labelText,
				);
			// El texto secundario (la nota de la CA, la fórmula de los PG…): dónde va y su letra, aparte de la forma del valor.
			if (!b.style && showsSub(b)) {
				dropdown(opt("sub"), "subAt", [
					["", opt("subBeside")],
					["below", opt("labelAt.below")],
				]);
				under(() => toggle(T("templateEditor.look.part.recovery"), "subDim", false));
			}
			dropdown(opt("align"), "align", [
				["", opt("alignStart")],
				["center", opt("alignCenter")],
				["end", opt("alignEnd")],
			]);
			// Los dados de golpe y las salvaciones contra la muerte (1.10, paso 12a): en casillas o en contador, como las entradas, y,
			// las salvaciones, en línea o en columnas.
			if (b.field === "hitDice" || b.field === "deathSaves")
				dropdown(T("templateEditor.look.usesDisplay"), "usesDisplay", [
					["", T("sbForm.usesDisplayTemplate")],
					["boxes", T("sbForm.usesDisplayBoxes")],
					["counter", T("sbForm.usesDisplayCounter")],
				]);
			if (b.field === "deathSaves")
				// «Distribución: En línea · En columnas» (1.10, paso 12a).
				dropdown(opt("savesLayout"), "saveColumns", [["", opt("savesInline")], ["true", opt("savesColumns")]], () => true);
			// «Casilla en cada letra», de cómo se ve: en «Aspecto» (paso 11c.3i3a).
			if (b.field === "components") toggle(opt("withCircles"), "withCircles", false, opt("withCirclesDesc"));
			lines();
			return;
		}
		case "subtitle":
			explain("subtitleHint");
			toggle(opt("typeLineSize"), "withSize", true);
			toggle(opt("typeLineType"), "withType", true);
			toggle(opt("typeLineSubtype"), "withSubtype", true);
			toggle(opt("alignment"), "withAlignment", true);
			// De un PJ (1.10, paso 4; maqueta 4.2): sin efecto en las criaturas, con la etiqueta «PJ» (D6).
			pc(
				dropdown(opt("typeLineSpecies"), "species", [
					["", opt("typeLineNo")],
					["with", opt("typeLineSpeciesWith")],
					["instead", opt("typeLineSpeciesInstead")],
				]),
			);
			pc(
				dropdown(opt("typeLineClasses"), "classes", [
					["", opt("typeLineNo")],
					["number", opt("typeLineClassesNumber")],
					["level", opt("typeLineClassesLevel")],
				]),
			);
			pc(toggle(opt("typeLineBackground"), "withBackground", false, opt("typeLineBackgroundDesc")));
			lines();
			return;
		case "text":
			explain("textHint");
			text(opt("text"), "text", "", opt("textDesc"), true, true);
			into("look");
			textStyle("text");
			lines();
			return;
		case "compound":
			explain("partsHint");
			compoundParts(place.at(), b, ctx);
			into("look");
			textStyle("value");
			lines();
			return;
		case "abilities":
			explain("abilitiesHint");
			toggle(opt("scores"), "scores", true);
			into("look");
			dropdown(opt("style"), "style", [
				["table", opt("abilitiesTable")],
				["2014", opt("abilities2014")],
				["2024", opt("abilities2024")],
				["cards", opt("abilitiesCards")],
			]);
			// Lo que depende de «Forma», justo debajo y con escalón (Q4, paso 11c.8c; S24): «Salvaciones» (no en la de 2014;
			// estaba en «Contenido») y «Mod» y «Salv.» al final de sus filas, solo en la tabla (también se veía con la Ficha, al
			// probar el 11c.5).
			under(() => {
				if (b.style !== "2014") toggle(opt("saves"), "saves", true);
				if ((b.style ?? "table") === "table") toggle(opt("rowLabels"), "rowLabels", true);
			});
			// La Ficha (paso 11c.5), con «Dato principal», como «Características con habilidades»; solo con las puntuaciones.
			// Depende de dos opciones («Puntuaciones» y «Forma»): detrás de la última, sin escalón (Q4).
			if (b.style === "cards" && b.scores !== false) mainData();
			toggle(opt("fullNames"), "fullNames", false, opt("fullNamesDesc"));
			lines();
			return;
		// «Características con habilidades» (paso 11c.5): todo encendido por defecto, en dos columnas y con el modificador grande.
		case "abilitySkills":
			explain("abilitySkillsHint");
			toggle(opt("saves"), "saves", true);
			dropdown(opt("skillsShown"), "skills", [
				["all", opt("skillsAll")],
				["proficient", opt("skillsProficient")],
				["none", opt("skillsNone")],
			]);
			toggle(opt("scores"), "scores", true);
			// «Dato principal» (el número grande), solo con las puntuaciones (sin ellas, el modificador): justo debajo, con escalón
			// (Q4, paso 11c.8c; S24; estaba en «Aspecto»).
			if (b.scores !== false) under(() => mainData());
			// La iniciativa y la concentración (1.10, paso 11c.7c; maqueta del 11c.7, §5 y §6), apagadas por defecto.
			toggle(opt("withInitiative"), "initiative", false);
			toggle(opt("withConcentration"), "concentration", false, opt("concentrationUnderCon"));
			into("look");
			dropdown(
				opt("columns"),
				"layout",
				[
					["1", T("templateEditor.look.columnsOne")],
					["2", T("templateEditor.look.columnsTwo")],
					["3", T("templateEditor.look.columnsThree")],
					["6", opt("oneRow")],
				],
				Number,
				"2",
			);
			toggle(opt("fullNames"), "fullNames", true, opt("fullNamesDesc"));
			toggle(opt("profMarks"), "marks", true, opt("profMarksDesc"));
			toggle(opt("boxed"), "boxed", true, opt("boxedDesc"));
			lines();
			return;
		case "section": {
			explain("sectionHint");
			// Con el buscador de «Campo» (paso 12a, decidido el 2026-12-24): las secciones y, en un PJ, los orígenes.
			row(opt("section")).addText((c) => sectionPicker(c.inputEl, b.field, ctx, (f) => ctx.commit(() => (b.field = f))));
			// Una de origen (paso 12a): también sus bloques de lanzamiento de conjuros, si se quiere.
			if (isOriginSection(b.field)) toggle(opt("originSpells"), "spells", false).setDesc(opt("originSpellsDesc"));
			if (b.field === "legendary_actions") toggle(opt("intro"), "intro", true);
			const spells = b.field === "spellcasting";
			if (spells) {
				spellRows(b);
			}
			into("look");
			titleRow("label", TC(`statblock.section.${b.field}` as TranslationKey));
			toggle(opt("cards"), "cards", false);
			// Con los espacios aparte, el número no sale: oculto, justo detrás de lo que lo decide (C10). En «Aspecto» desde el
			// paso 11c.3i3a, detrás de «Espacios en la tarjeta».
			const slotCount = () => {
				if (spells) slotCountRow();
			};
			// Con tarjetas (1.10, paso 7c; maqueta 17.2): el nombre centrado y la fila de datos en grande.
			if (!(b.cards && under(() => cardLook(slotCount)))) slotCount();
			// «Entradas plegables» (1.10, paso 12a). No en la de lanzamiento de conjuros: sus bloques no llevan nombre bajo su título.
			if (!spells) foldRow(b, opt("foldEntriesDesc"));
			// Donde hay entradas de varios tipos (1.11, Z17).
			if (isOriginSection(b.field) || b.field === "loose") toggle(opt("showKinds"), "showKind", false, opt("showKindDesc"));
			lines();
			// Dentro de un plegable, una fila o una rejilla no puede bajar al pie (C30).
			if (!ctx.parents?.some((p) => p === "collapsible" || p === "inline" || p === "grid")) toggle(opt("atBottom"), "atBottom", false, opt("atBottomDesc"));
			return;
		}
		case "vline":
			explain("vlineHint");
			return;
		// La «Línea horizontal» (C23).
		case "line":
			explain("lineHint");
			return;
		case "levelLine":
			explain("levelLineHint");
			toggle(opt("levelWithRitual"), "withRitual", false, opt("levelWithRitualDesc"));
			// Solo cambia algo en inglés (S6; 1.12, paso 5).
			if (contentLanguage() === "en") {
				into("look");
				toggle(opt("ordinal"), "ordinal", false, opt("ordinalDesc"));
			}
			lines();
			return;
		case "description":
			into("look");
			toggle(opt("indent"), "indent", false, opt("indentDesc"));
			// Un número libre (pedido del desarrollador el 2026-12-06), en veces la letra; vacío o fuera de 0–5, el de por defecto (1).
			if (b.indent) under(() => {
				let arrow = (_: boolean) => {};
				const size = row(opt("indentSize"), opt("indentSizeDesc")).addText((c) => {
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
							arrow(b.indentSize === undefined);
						}),
					);
					c.inputEl.addEventListener("change", () => ctx.done());
				});
				arrow = resetArrow(size, b.indentSize === undefined, readOnly, () => ctx.commit(() => delete b.indentSize));
			});
			lines();
			return;
		case "higherLevel":
			explain("higherLevelHint");
			into("look");
			text(opt("higherTitle"), "title", TC("spell.higherLevelTitle"));
			text(opt("higherCantripTitle"), "cantripTitle", TC("spell.cantripUpgrade"));
			lines();
			return;
		case "spellTable": {
			/**
			 * La columna «Alcance» (paso 11c.3i3d, pedido al probarlo): «Área», «Área abreviada», «Separación» y «“Personal”
			 * delante del área», como en la propiedad Alcance, con los valores de la tabla por defecto (`TABLE_RANGE`); se guarda
			 * solo lo que cambia.
			 */
			const tableRange = () => {
				const look = { ...TABLE_RANGE, ...b.range };
				const set = <K extends keyof RangeLook>(k: K, v: RangeLook[K]) =>
					ctx.commit(() => {
						const r: Partial<RangeLook> = { ...b.range };
						if (v === TABLE_RANGE[k]) delete r[k];
						else r[k] = v;
						if (Object.keys(r).length) b.range = r;
						else delete b.range;
					});
				const choose = <K extends "area" | "join">(name: string, k: K, options: [RangeLook[K], string][], desc: string) => {
					const s = row(name, desc).addDropdown((d) => {
						for (const [value, label] of options) d.addOption(value, label);
						d.setValue(look[k])
							.setDisabled(readOnly)
							.onChange((v) => set(k, v as RangeLook[K]));
					});
					resetArrow(s, look[k] === TABLE_RANGE[k], readOnly, () => set(k, TABLE_RANGE[k]));
				};
				const flag = (name: string, k: "short" | "self" | "targets", desc: string) =>
					row(name, desc).addToggle((t) =>
						t
							.setValue(look[k])
							.setDisabled(readOnly)
							.onChange((on) => set(k, on)),
					);
				choose(
					opt("rangeArea"),
					"area",
					[
						["none", opt("rangeAreaNone")],
						["self", opt("rangeAreaSelf")],
						["always", opt("rangeAreaAlways")],
					],
					opt("rangeAreaDesc"),
				);
				// Sin el área, ni abreviada, ni separación, ni «Personal» delante (C8).
				if (look.area !== "none") under(() => {
					flag(opt("shortArea"), "short", opt("shortAreaDesc"));
					choose(
						opt("areaJoin"),
						"join",
						[
							["parens", opt("areaJoinParens")],
							["comma", opt("areaJoinComma")],
							["space", opt("areaJoinSpace")],
						],
						opt("areaJoinDesc"),
					);
					flag(opt("selfBeforeArea"), "self", opt("selfBeforeAreaDesc"));
				});
				// Los objetivos (1.11, punto 5.17), también sin el área.
				flag(opt("rangeTargets"), "targets", opt("rangeTargetsDesc"));
			};
			/** Los datos de «Salvación» y «Efecto» (paso 11c.3i3d, pedido al probarlo), con `showList`. */
			const tableCells = (c: CellColumn) =>
				showList(cellItems(b, c), TABLE_CELLS[c], (key) => T(CELL_LABELS[key]), (list) => {
					const cells = { ...b.cells };
					if (list) cells[c] = list;
					else delete cells[c];
					if (Object.keys(cells).length) b.cells = cells;
					else delete b.cells;
				});
			// «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4): solo los preparados, plegable por nivel y qué columnas.
			explain("spellTableDesc");
			// «No preparados» (C22), con `preparedOnly`; «Aparte», desde el paso 12a, como en las listas.
			const unprepared = row(opt("unprepared")).addDropdown((d) =>
				d
					.addOption("", opt("unpreparedWith"))
					.addOption("folded", opt("unpreparedApart"))
					.addOption("hidden", opt("unpreparedHidden"))
					.setValue(b.preparedOnly === "folded" ? "folded" : b.preparedOnly ? "hidden" : "")
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => put(b, "preparedOnly", v === "hidden" ? true : v === "folded" ? "folded" : undefined))),
			);
			resetArrow(unprepared, !b.preparedOnly, readOnly, () => ctx.commit(() => put(b, "preparedOnly", undefined)));
			pc(unprepared);
			dropdown(opt("order"), "order", orders).setDesc(opt("orderSpellsDesc"));
			toggle(opt("requiredMaterial"), "required", true, opt("requiredMaterialDesc"));
			hint("spellTableColumns");
			for (const c of SPELL_TABLE_COLUMNS) {
				// «Origen» (paso 11c.7e; maqueta del 11c.7, §8): apagada por defecto, detrás de «Preparado», como en la tabla.
				if (c === "ritual") pc(toggle(T("statblock.spellTable.colFull.origin"), "origin", false));
				const shown = !b.hide?.includes(c);
				const col = row(T(`statblock.spellTable.colFull.${c}` as TranslationKey));
				// «Preparado», solo en las hojas de personaje: con la etiqueta «PJ», como «Origen» (U2, paso 11c.8c).
				if (c === "prepared") pc(col);
				if (c === "save" || c === "effect") col.setDesc(opt("spellTableCellsDesc"));
				columnToggle(col, b, SPELL_TABLE_COLUMNS, c);
				if (c === "range" && shown) under(tableRange);
				if ((c === "save" || c === "effect") && shown) under(() => tableCells(c));
				// Sin la salvación en «Salvación», no aplica (C8).
				if (c === "save" && shown && cellItems(b, c).some((x) => x.key === "save" && x.show !== "never")) under(() => toggle(opt("saveSuccess"), "saveHalf", false, opt("saveHalfDesc")));
				// Sin el daño en «Efecto», no aplica (C8).
				if (c === "effect" && shown && cellItems(b, c).some((x) => x.key === "damage" && x.show !== "never")) under(maxTypes);
			}
			into("look");
			titleRow("title", TC("statblock.spellTable.title"));
			// «Plegable por nivel» y, con él, «Plegado al abrir la nota» (C18).
			foldRow(b, opt("foldLevelsDesc"));
			if (tableColumns(b).length > 1) tableWidths(row(opt("widths"), opt("widthsDesc")), b, ctx);
			lines();
			return;
		}
		case "weaponTable":
			// «Tabla de armas» (1.10, paso 11b; maqueta 15.3).
			explain("weaponTableDesc");
			toggle(opt("weaponTableAttacks"), "attacks", true, opt("weaponTableAttacksDesc"));
			toggle(opt("weaponTableCantrips"), "cantrips", false, opt("weaponTableCantripsDesc"));
			dropdown(opt("order"), "order", orders).setDesc(opt("orderWeaponsDesc"));
			// Solo con las dos cosas que mezclar (C8).
			if (b.order && b.attacks !== false && b.cantrips) under(() => toggle(opt("mixCantrips"), "mixCantrips", false));
			// Lo que va en «Notas» (paso 11c.3h2; desde el 11c.7a, pedido al probarlo, como «Efecto» de la tabla de conjuros): la
			// fila de la columna y debajo, con escalón, la lista, como en la tabla de conjuros (U6, paso 11c.8c).
			// Cada columna, con su interruptor (paso 12b), como en la tabla de conjuros.
			hint("weaponTableColumns");
			for (const c of WEAPON_TABLE_COLUMNS) {
				columnToggle(row(T(`statblock.weaponTable.col.${c}` as TranslationKey), c === "notes" ? opt("weaponTableNotes") : undefined), b, WEAPON_TABLE_COLUMNS, c);
				if (c === "damage" && !b.hide?.includes(c)) under(maxTypes);
				if (c === "notes" && !b.hide?.includes(c)) under(() => showList(weaponNoteItems(b), WEAPON_NOTE_ITEMS, (key) => T(`templateEditor.opt.weaponNote.${key}` as TranslationKey), (list) => put(b, "notes", list)));
			}
			into("look");
			titleRow("title", TC("statblock.weaponTable.title"));
			if (tableColumns(b).length > 1) tableWidths(row(opt("widths"), opt("widthsDesc")), b, ctx);
			lines();
			return;
		case "space":
			explain("spaceHint");
			return;
		case "inline":
			explain("inlineHint");
			return;
		case "collapsible":
			explain("collapsibleHint");
			into("look");
			titleRow("title", "");
			pick(
				row(opt("fold")),
				[
					["", opt("foldOpen")],
					["closed", opt("foldClosed")],
				],
				b.collapsed ? "closed" : "",
				(v) => put(b, "collapsed", v === "closed" || undefined),
			);
			lines();
			return;
		case "entry": {
			explain("entryHint");
			// Solo el nombre (1.11, Z18): al escribirlo, la primera de la nota que se llame así; al elegirlo, esa, con su sección.
			const hadSpells = picksSpells(b);
			row(opt("entryName"), opt("entryNameDesc")).addText((c) => {
				c.setValue(b.name).setDisabled(readOnly);
				c.onChange((v) =>
					ctx.live(() => {
						b.name = v;
						delete b.section;
					}),
				);
				// Si con el nombre escrito pasa a ser de conjuros, o deja de serlo, sus opciones son otras (1.12, punto 48).
				c.inputEl.addEventListener("change", () => {
					ctx.done();
					if (picksSpells(b) !== hadSpells) window.setTimeout(() => ctx.commit(() => {}));
				});
				if (!readOnly)
					new EntrySuggest(ctx.app, c.inputEl, ctx.entryNames, (e) =>
						ctx.commit(() => {
							b.name = e.name;
							put(b, "section", e.sections[0]);
						}),
					);
			});
			// Las de su sección (1.11, punto 5.2): «Convertir en entradas» las conserva.
			const spells = picksSpells(b);
			if (spells) spellRows(b);
			into("look");
			toggle(opt("card"), "card", false);
			const slotCount = () => {
				if (spells) slotCountRow();
			};
			if (!(b.card && under(() => cardLook(slotCount)))) slotCount();
			foldRow(b);
			if (!spells) toggle(opt("showKind"), "showKind", false, opt("showKindDesc"));
			lines();
			return;
		}
	}
}

/** Lo largo de un valor en «Campo» (paso 11c.3i3c), con «…» detrás. */
const FIELD_VALUE_MAX = 40;

/**
 * «Campo» de una propiedad (1.10, paso 11c.3i3c; decidido el 2026-12-19): un campo con buscador (`OptionSuggest`, el de los
 * formularios). Enseña el campo elegido; al entrar, se vacía (con él en gris) y salen todos, por grupos (`FIELD_GROUPS`, las
 * secciones del formulario); escribiendo, los que coinciden y, si coincide el nombre de un grupo, todos los suyos. Cada uno con
 * `check` delante si ya está en la plantilla (se puede elegir igual), «PJ» si es de PJ y, a la derecha y en gris, su valor
 * en la vista previa (o «Vacío en …»). Al salir sin elegir, vuelve a enseñar el elegido.
 */
function fieldPicker(input: HTMLInputElement, now: AnyFieldId, ctx: OptionsContext, pick: (f: AnyFieldId) => void, except: readonly AnyFieldId[] = []): void {
	pickerInput(input, T(FIELD_LABELS[now]), ctx, () => fieldOptions(ctx).filter((o) => !except.includes(o.value as AnyFieldId)), (v) => pick(v as AnyFieldId));
}

/** Los campos que se dibujan con casillas: en un texto compuesto no salen, así que no se ofrecen (1.12, punto 30). */
const BOX_FIELDS: readonly AnyFieldId[] = ["hitDice", "inspiration", "deathSaves"];

/**
 * «Sección» de un bloque sección (1.10, paso 12a; decidido el 2026-12-24): el buscador de «Campo», con «Entradas Sueltas»
 * arriba, sin grupo, y debajo los grupos «Secciones» y «Orígenes» (con «PJ»).
 */
function sectionPicker(input: HTMLInputElement, now: SectionField, ctx: OptionsContext, pick: (f: SectionField) => void): void {
	pickerInput(input, sectionName(now), ctx, () => sectionOptions(ctx), (v) => pick(v as SectionField));
}

/** Las opciones de «Sección» (paso 12a): ver `sectionPicker`. */
export function sectionOptions(ctx: Pick<OptionsContext, "usedSections">): SuggestOption[] {
	const option = (s: SectionField, group?: string): SuggestOption => ({
		value: s,
		label: sectionName(s),
		...(group ? { group } : {}),
		icon: ctx.usedSections?.has(s) ? "check" : "",
		...(isOriginSection(s) ? { tag: { text: T("templateEditor.pcTag"), tooltip: T("templateEditor.pcTagDesc") } } : {}),
	});
	return [
		option("loose"),
		...SECTION_IDS.filter((s) => s !== "loose").map((s) => option(s, opt("sectionGroups"))),
		...ORIGIN_TYPES.map((s) => option(s, opt("originGroups"))),
	];
}

/**
 * Un campo con buscador (`OptionSuggest`, el de los formularios; «Campo», paso 11c.3i3c, y «Sección», paso 12a): enseña lo
 * elegido; al entrar, se vacía (con ello en gris) y salen todas las opciones; al salir sin elegir, vuelve a enseñarlo.
 */
function pickerInput(input: HTMLInputElement, label: string, ctx: OptionsContext, options: () => SuggestOption[], pick: (value: string) => void): void {
	input.value = label;
	input.addClass("strakes-tpl-field-pick");
	input.disabled = ctx.readOnly;
	if (ctx.readOnly) return;
	input.addEventListener("focus", () => {
		// Al redibujar el panel con el cursor en él: se ve lo elegido, y escribiendo se cambia.
		if (isQuietFocus()) return void window.setTimeout(() => input.select());
		input.value = "";
		input.placeholder = label;
		input.dispatchEvent(new Event("input"));
	});
	input.addEventListener("blur", () => {
		input.value = label;
		input.placeholder = "";
	});
	new OptionSuggest(ctx.app, input, options, pick).compact = true;
}

/** Las opciones de «Campo» (paso 11c.3i3c), por grupos: ver `fieldPicker`. */
export function fieldOptions(ctx: Pick<OptionsContext, "kind" | "used" | "fieldValue" | "previewName">): SuggestOption[] {
	const detail = (f: AnyFieldId): string | undefined => {
		const v = ctx.fieldValue?.(f);
		if (v === undefined) return undefined;
		if (!v) return T("templateEditor.opt.fieldEmptyIn", { name: ctx.previewName?.() ?? "" });
		return v.length > FIELD_VALUE_MAX ? `${v.slice(0, FIELD_VALUE_MAX - 1).trimEnd()}…` : v;
	};
	return FIELD_GROUPS[ctx.kind].flatMap((g) =>
		g.fields.map((f): SuggestOption => {
			const d = detail(f);
			return {
				value: f,
				label: T(FIELD_LABELS[f]),
				group: T(g.title),
				icon: ctx.used?.has(f) ? "check" : "",
				...(isPcField(f) ? { tag: { text: T("templateEditor.pcTag"), tooltip: T("templateEditor.pcTagDesc") } } : {}),
				...(d !== undefined ? { detail: d } : {}),
			};
		}),
	);
}

/**
 * Las partes de un texto compuesto (2026-12-05), en orden: un campo (con «Con etiqueta») o un texto fijo, cada una con
 * subir, bajar y quitar; y debajo, «Añadir campo» y «Añadir texto».
 */
function compoundParts(el: HTMLElement, b: Extract<Block, { type: "compound" }>, ctx: OptionsContext): void {
	const { readOnly } = ctx;
	b.parts.forEach((p, i) => {
		const s = new Setting(el);
		if ("text" in p) {
			s.setName(opt("partText")).addText((c) => {
				c.setValue(p.text).setDisabled(readOnly);
				// Los espacios cuentan («, »): el texto se guarda tal cual.
				c.onChange((v) => ctx.live(() => (p.text = v)));
				c.inputEl.addEventListener("change", () => ctx.done());
			});
		} else {
			s.setName(opt("partField"))
				// Con el buscador de «Campo» de las propiedades (11c.3j2, propuesto al probarlo).
				.addText((c) => fieldPicker(c.inputEl, p.field, ctx, (f) => ctx.commit(() => (p.field = f)), BOX_FIELDS))
				.addToggle((t) => {
					// Sin texto al pasar el ratón (U3, paso 11c.8c; P13): lleva su nombre delante, y para los lectores de pantalla.
					t.setValue(!!p.label)
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => put(p, "label", v ? true : undefined)));
					// Con su nombre a la vista, delante (T16, 11c.3j1).
					t.toggleEl.before(createSpan({ cls: "strakes-tpl-control-label", text: opt("partLabelName") }));
					t.toggleEl.setAttr("aria-label", opt("partLabelName"));
				});
		}
		const move = (to: number) => ctx.commit(() => b.parts.splice(to, 0, ...b.parts.splice(i, 1)));
		moveArrows(s, i, b.parts.length, readOnly, move);
		// Quitar, con «×» (P7; T12, 11c.3j2: era la papelera).
		extraButton(s, "x", T("sbForm.remove"), readOnly, () => ctx.commit(() => b.parts.splice(i, 1)));
	});
	if (readOnly) return;
	const add = (part: CompoundPart) => ctx.commit(() => b.parts.push(part));
	new Setting(el)
		.addButton((x) => x.setButtonText(opt("addField")).onClick(() => add({ field: fieldsOfKind(ctx.kind)[0], label: true })))
		.addButton((x) => x.setButtonText(opt("addText")).onClick(() => add({ text: " · " })));
}

/** Sugerencias para el nombre de una entrada: las de la vista previa, cada una con su sección en gris (1.11, Z18). */
class EntrySuggest extends AbstractInputSuggest<NamedEntry> {
	constructor(
		app: App,
		input: HTMLInputElement,
		private entries: () => readonly NamedEntry[],
		private pick: (e: NamedEntry) => void,
	) {
		super(app, input);
	}

	getSuggestions(query: string): NamedEntry[] {
		if (isQuietFocus()) return [];
		const q = query.trim().toLowerCase();
		const seen = new Set<string>();
		return this.entries().filter((e) => {
			const key = `${e.name.toLowerCase()}\n${e.sections[0] ?? ""}`;
			if (seen.has(key) || !e.name.toLowerCase().includes(q)) return false;
			seen.add(key);
			return true;
		});
	}

	renderSuggestion(e: NamedEntry, el: HTMLElement): void {
		el.addClass("strakes-suggest-with-detail");
		el.createSpan({ cls: "strakes-suggest-name", text: e.name });
		if (e.sections[0]) el.createSpan({ cls: "strakes-suggest-detail", text: sectionName(e.sections[0]) });
	}

	selectSuggestion(e: NamedEntry): void {
		this.pick(e);
		this.close();
	}
}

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
		if (isQuietFocus()) return [];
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
