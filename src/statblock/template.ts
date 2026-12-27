import { isObj } from "./readers";
import { TC } from "../i18n";
import { normalizeAppearance, TemplateAppearance, TEXT_PARTS, TextPart } from "./appearance";
import { Columns, ENTRY_SECTIONS, EntrySection, OPTIONS_DATA_ROWS, OptionsDataRow, ORIGIN_TYPES, OriginType, readColumns } from "./data";

export type { Columns };

/**
 * Plantillas de los statblocks (1.6, paso 1; modelo aprobado por el desarrollador el 2026-12-02): cómo se colocan
 * los campos. Una plantilla es su nombre, las columnas, los metros y un **árbol de bloques** (`Block`); los valores
 * de los campos los calcula `layout.ts` (el catálogo: `FIELD_IDS` y `fieldValues`) y `render.ts` los dibuja
 * recorriendo el árbol.
 *
 * Paso 5 (2026-12-04): las plantillas de serie (`builtinTemplates`: «D&D 2024», «D&D 2014», «Tarjeta» y, desde la
 * 1.10, «Hoja de personaje 2024») vienen con el plugin y solo se duplican; las del usuario se guardan en los ajustes (`statblockTemplates`) y se hacen en el
 * editor de plantillas (`TemplateEditorView.ts`). Los presets de la 1.4 se quitaron sin convertirlos (decidido el
 * 2026-11-29: se rehacen a mano).
 */

/** Los campos que muestra un bloque «propiedad» (etiqueta y valor). */
/** Los campos que solo sirven en un personaje jugador (1.10, paso 4): en el editor, con la etiqueta «PJ» (paso 11c.3i3a, D6). */
export const PC_FIELD_IDS = ["classes", "level", "experience", "species", "background", "attunement", "hitDice", "inspiration", "deathSaves"] as const;
export const isPcField = (f: string): boolean => (PC_FIELD_IDS as readonly string[]).includes(f);

export const FIELD_IDS = ["ac", "initiative", "hp", "pb", "speed", "size", "type", "typeBase", "alignment", "name", "saves", "skills", "vulnerabilities", "resistances", "immunities", "damageImmunities", "conditionImmunities", "gear", "senses", "languages", "challenge", "source", "page", "habitat", "treasure", "tools", "armorProficiencies", "weaponProficiencies", "classes", "level", "experience", "species", "background", "attunement", "hitDice", "inspiration", "deathSaves"] as const;
export type FieldId = (typeof FIELD_IDS)[number];

/**
 * Los campos de las plantillas de conjuro (1.8, paso 2; maqueta final de conjuros, 5.3): los valores los calcula
 * `spells/layout.ts`. «Libro» (`book`) es el libro y la página juntos: «XPHB, p. 274».
 */
export const SPELL_FIELD_IDS = ["level", "school", "castingTime", "trigger", "ritual", "range", "area", "targets", "components", "materials", "duration", "concentration", "attack", "save", "damage", "healing", "conditions", "shortEffect", "origin", "book"] as const;
export type SpellFieldId = (typeof SPELL_FIELD_IDS)[number];
/** Un campo de una plantilla de statblock o de conjuro. */
export type AnyFieldId = FieldId | SpellFieldId;

/** El tipo de una plantilla (1.8): de statblock (sin `kind`) o de conjuro. */
export type TemplateKind = "statblock" | "spell";

/**
 * Las secciones de entradas (rasgos, acciones…), la de lanzamiento de conjuros y «Entradas sueltas» (`loose`, 1.6, paso 6):
 * las entradas fuera de su sección, las que no tienen tipo y las de un tipo cuya sección no está en la plantilla.
 */
export type SectionId = EntrySection | "spellcasting" | "loose";
/**
 * Lo que muestra un bloque «sección» (1.10, paso 12a): las entradas de un tipo (`SectionId`) o, en un PJ, las de un origen
 * (`OriginType`: clase, subclase, especie, trasfondo o dote).
 */
export type SectionField = SectionId | OriginType;
/** Si una sección es de un origen (paso 12a). */
export const isOriginSection = (f: string): f is OriginType => (ORIGIN_TYPES as readonly string[]).includes(f);

/**
 * Un campo con su etiqueta: «**CA** 17 (armadura natural)». Opciones (1.6, pasos 1 y 2):
 * - del valor, que salen del **primer** bloque del campo en la plantilla: `passive` (Sentidos: con la Percepción
 *   pasiva), `cr`, `xp` y `xpLair` (Desafío: el VD, los PX y los PX en la guarida), `hideEmpty` (con «no», un campo vacío
 *   se ve, con «—» o con el texto de `ifMissing`; desde el paso 11c.3i1, C21, `ifMissing` solo cuenta con `hideEmpty: false`,
 *   y la lectura se lo pone si falta);
 * - de cada bloque: `label` (una etiqueta propia, que no se traduce), `lineAfter` (una línea separadora detrás) y
 *   `lineBefore` (2026-12-06, delante);
 * - del dibujo (paso 4): `style` (`line`, «**CA** 17», el de siempre; `box`, la etiqueta pequeña encima y el valor en
 *   un cuadro; `value`, «Solo valor» (2026-12-04), el valor sin etiqueta, con el estilo de los demás valores; `large`,
 *   «Texto grande», el valor con su propio estilo (`appearance.large`; sin él, el del encabezado 2 del tema; hasta el 2026-12-06, el del título) y, debajo, pequeño, el
 *   texto de detrás: el VD de una tarjeta; hasta el 2026-12-04 se llamaba `corner`, iba siempre al final de su fila y llevaba una raya a la
 *   izquierda, que ahora es el bloque `vline`) y `align` (`end`: un cuadro ocupa lo que queda de la fila, alineado a
 *   la derecha; `center`, centrada, desde el paso 12a de la 1.10; un texto grande se va al final de la fila; en línea, desde el 2026-12-04, a la derecha, suelta o al final
 *   de su fila, y en una rejilla, a la derecha de su casilla);
 * - de Habilidades: `all` (todas las habilidades, en su tabla; del primer bloque del campo; hasta el 2026-12-04 era la
 *   propiedad `all_skills` de la nota) y `allColumns` (`1`: la tabla en una columna, Habilidad | Mod; por defecto, dos);
 *   de Salvaciones, lo mismo desde el paso 11c.5 (pedido el 2026-12-20): las seis en su tabla, Salvación | Mod. En las dos
 *   tablas, `marks` (paso 11c.5): delante de cada nombre, ○ sin competencia, ● con competencia y ◉ con pericia; por defecto, no.
 * Las opciones de sí o no que no se escriben valen «sí», salvo `lineBefore` y `lineAfter` («no»).
 */
export interface PropertyBlock extends CellShape {
	type: "property";
	field: AnyFieldId;
	passive?: boolean;
	/** Sentidos (1.9.3): con solo la Percepción pasiva, el campo cuenta como vacío. Por defecto, no. */
	passiveEmpty?: boolean;
	cr?: boolean;
	xp?: boolean;
	xpLair?: boolean;
	ifMissing?: string;
	hideEmpty?: boolean;
	label?: string;
	/** 2026-12-06: una línea separadora delante (como `lineAfter`, detrás). */
	lineBefore?: boolean;
	lineAfter?: boolean;
	/**
	 * Un dibujo propio de su campo; sin él, el de `CellShape`. `check` (1.8, paso 4b), «Casilla»: la letra («R», «C»; con
	 * etiquetas largas, la palabra) y debajo un círculo, relleno si el conjuro es ritual o de concentración; solo Ritual y
	 * Concentración. `row` (1.10, paso 11c.7c), «Fila, con su marca»; solo la Iniciativa.
	 */
	style?: "check" | "row";
	/** Sin ella, a la izquierda. Mueve juntos la etiqueta y el valor. */
	align?: "center" | "end";
	/**
	 * «Texto secundario» (1.10, paso 12a), el de detrás del valor (la nota de la CA, la fórmula de los PG…): sin él, al lado y
	 * entre paréntesis; `below`, debajo de todo. `subDim`: con el estilo «Atenuado». Ningún otro control los cambia.
	 */
	subAt?: "below";
	subDim?: boolean;
	/**
	 * Puntos de golpe (1.10, paso 12a), «Actuales y temporales»: en los PJ y las criaturas con «Nombre propio», los del tracker
	 * o, sin ellos, un hueco. `hpColumns`, «Distribución: En columnas»: cada dato con su nombre encima;
	 * `hpShort`, «Abreviada»: «31 / 44 (8d8 + 8) · Temp. 5», y sin temporales, solo «31 / 44 (8d8 + 8)».
	 */
	currentHp?: boolean;
	hpColumns?: boolean;
	hpShort?: boolean;
	/** Dados de golpe y salvaciones contra la muerte (1.10, paso 12a), «Mostrar como»; sin él, lo de la plantilla («Usos»). */
	usesDisplay?: "boxes" | "counter";
	/** Salvaciones contra la muerte (paso 12a), «Distribución: En columnas»: «E» y «F» y, debajo, sus casillas en vertical. */
	saveColumns?: boolean;
	all?: boolean;
	allColumns?: 1 | 2;
	marks?: boolean;
	/**
	 * Con `all` (paso 12b), «Modificador delante»: cada fila, «○ +0 Fuerza», sin cabecera. En la tabla, `labelAt` solo cuenta con
	 * `above` o `below` (su título) y `align` lo coloca.
	 */
	modFirst?: boolean;
	/**
	 * 1.10, paso 11c.7c (maqueta del 11c.7, §5 y §6): con `all`, la iniciativa en la última fila de todas las habilidades y la
	 * concentración en la de todas las salvaciones. Por defecto, no. (`style: "row"`, «Fila, con su marca», solo de la
	 * Iniciativa: «○ V +2 Iniciativa».)
	 */
	initiative?: boolean;
	concentration?: boolean;
	/** Desafío (paso 4c): `2014`, los PX detrás de su número, «10 (5900 PX)», en lugar de «10 (PX 5900)». */
	xpStyle?: "2024" | "2014";
	/**
	 * 1.6, paso 5 (pedido por el desarrollador el 2026-12-04): con «no», sin el texto de detrás del valor (la nota de la
	 * CA, la fórmula de los PG, la pasiva de la Iniciativa, los PX del Desafío): solo lo principal. Es de cada bloque.
	 */
	detail?: boolean;
	/** Velocidad (1.6, paso 7a): «Caminar» escrito delante de la velocidad a pie, aunque sea la única. Por defecto, no. */
	walkLabel?: boolean;
	/** Sintonización (1.10, paso 4): con huecos («____») hasta el límite de sintonización de los ajustes (con 0, tres). Por defecto, no. */
	slots?: boolean;
	/**
	 * Equipo (1.10, paso 11c.7d; maqueta del 11c.7, §7), «Objetos sintonizados»: con `false`, sin ellos; solo salen en
	 * «Sintonización» y siguen contando para la CA y los ataques. Por defecto, sí.
	 */
	attuned?: boolean;
	/**
	 * Equipo (paso 11c.8a, pedido al probarlo), «Armas con su ataque»: con `false`, sin las armas que ya tienen una entrada con
	 * ataque de su mismo nombre (`{@weapon dagger|Daga +1}`; como «Crear ataques de las armas»). Por defecto, sí.
	 */
	attacked?: boolean;
	/**
	 * Clases (paso 11c.7d; maqueta del 11c.7, §9): `split`, «Separar en campos» («**Clase** Luchador **Nivel** 5 **Subclase**
	 * Maestro de Batalla», una línea por clase, alineadas); `splitClass`, `splitLevel` y `splitSubclass` (sí), cuáles.
	 * Sin separar, `classLevel: "level"`, «Luchador nivel 5» en lugar de «Luchador 5».
	 */
	split?: boolean;
	splitClass?: boolean;
	splitLevel?: boolean;
	/** «Ocultar si es el nivel total» (1.11, punto 5.23): con una sola clase, sin su nivel si es el del personaje. */
	splitLevelHide?: boolean;
	splitSubclass?: boolean;
	classLevel?: "level";
	/**
	 * Opciones de los campos de conjuro (1.8, paso 2; maqueta final, 5.4), del primer bloque del campo. Tiempo de
	 * lanzamiento: `withNumber` («1 acción» en lugar de «Acción»; por defecto, no), `withRitual` («Acción o Ritual»;
	 * no) y `withTrigger` («Reacción, que realizas cuando…»; sí). Componentes: `withMaterials` («V, S, M (…)»; sí).
	 * Alcance: `rangeArea` (1.10, paso 11c.3i3d; «Área»: `none`, sin ella; sin la clave, solo con alcance Personal,
	 * «Personal (cono de 60 pies)»; `always`, con cualquier alcance, «150 pies (esfera de 20 pies de radio)»), `areaJoin`
	 * («Separación»: sin la clave, entre paréntesis; `comma`, «150 pies, esfera…»; `space`, «150' Esfera 20'») y `shortArea` (2026-12-06,
	 * «Área abreviada»: «Personal (línea 120'×5')», con los pies de la plantilla; no; la Tarjeta, sí) y `withoutSelf`
	 * (2026-12-06, «Sin “Personal”»: con área, solo ella, «Línea 120'×5'»; no; la Tarjeta, sí).
	 */
	withNumber?: boolean;
	withRitual?: boolean;
	withTrigger?: boolean;
	withMaterials?: boolean;
	rangeArea?: "none" | "always";
	areaJoin?: "comma" | "space";
	shortArea?: boolean;
	withoutSelf?: boolean;
	/** Duración (2026-12-06, «Sin “Concentración”»): solo el tiempo, «1 minuto», sin «Concentración, hasta» (la Casilla de al lado ya lo dice); sin tiempo, «Concentración». No; la Tarjeta, sí. */
	withoutConcentration?: boolean;
	/**
	 * 1.8, paso 4b (maqueta final, 5.4; por defecto, no): Tiempo de lanzamiento `withIcon` (el icono de acción de las
	 * secciones detrás de Acción, Acción adicional o Reacción); Componentes `withCircles` («V ● S ● M ○», con la forma de
	 * «Casillas o círculos» de la apariencia); Daño y
	 * Curación `withPerLevel` («(+1d6 por nivel)»).
	 * 1.11 (tras el paso 1d): Objetivos `withPerLevel` (sí por defecto), Salvación `withSuccess` («Destreza (mitad del daño si
	 * la supera)»; sí), Componentes y Materiales `withRequired` (el símbolo de «Requerido» detrás; no) y Libro `bookPart`
	 * (solo la fuente o solo la página; sin la clave, las dos).
	 */
	withIcon?: boolean;
	withCircles?: boolean;
	withPerLevel?: boolean;
	withSuccess?: boolean;
	withRequired?: boolean;
	bookPart?: "source" | "page";
}

/**
 * Una sección de entradas: `intro` (la introducción de las legendarias), `label` (un título propio), `lineAfter` y
 * `atBottom` (paso 4: pegada al pie del statblock; solo se nota si es más alto que lo que lleva, con la altura mínima
 * de la apariencia, y con una columna).
 */
export interface SectionBlock {
	type: "section";
	/**
	 * Un tipo de entradas o, desde el paso 12a (pedido para la hoja de personaje de 2024, decidido el 2026-12-24), un origen:
	 * todas las entradas de ese origen, de cualquier tipo y en el orden de la nota, también si salen en la sección de su tipo.
	 */
	field: SectionField;
	/** En una sección de origen (paso 12a): también los bloques de lanzamiento de conjuros de ese origen, delante. */
	spells?: boolean;
	intro?: boolean;
	label?: string;
	lineBefore?: boolean;
	lineAfter?: boolean;
	atBottom?: boolean;
	/** Paso 4b: cada entrada como su propia tarjeta (nombre arriba, con sus casillas e icono, y el texto debajo). */
	cards?: boolean;
	/**
	 * «Entradas plegables» (1.10, paso 12a): cada entrada con nombre, desplegada (`open`) o plegada (`closed`) al abrir la nota,
	 * como `fold` de la tabla de conjuros. Una entrada que ya lo dice («Plegable» del formulario) sigue a lo suyo. No en la de
	 * lanzamiento de conjuros: bajo su título, sus bloques no llevan nombre.
	 */
	fold?: "open" | "closed";
	/** «Mostrar el tipo de las entradas» (1.11, Z17), en las de origen y en «Entradas Sueltas»: «Acción Adicional», delante del origen. */
	showKind?: boolean;
	/** Paso 4c: sin título (los rasgos de 2014 van detrás de las líneas, sin «Rasgos»). */
	showTitle?: boolean;
	/**
	 * La de lanzamiento de conjuros (1.10, paso 5; maqueta 6.3): «Nivel 1: ☐☐☐☐» y no «Nivel 1 (4 espacios): ☐☐☐☐»; las
	 * casillas ya lo dicen. Solo en los niveles con casillas.
	 */
	noSlotCount?: boolean;
	/**
	 * La de lanzamiento de conjuros, «Listas de conjuros» (1.10, paso 9; maqueta 6.3 y 6.5): `prepared`, solo los preparados
	 * y los siempre preparados de un PJ; `none`, sin los conjuros (para cuando van en una tabla). Sin ella, todos, con los no
	 * preparados de un PJ en gris.
	 */
	spellLists?: "prepared" | "folded" | "none";
	/**
	 * «Conjuros en lista» y «Conjuros sin preparar en lista» (maqueta de las opciones en la hoja, versión 3; S1): en los
	 * niveles, un conjuro por línea, con la etiqueta del nivel delante del primero. La segunda, para los no preparados aparte.
	 */
	spellList?: boolean;
	spellRestList?: boolean;
	/** «Trucos y preparados» (1.10, paso 9; maqueta 6.5): `marked`, «3 / 4» (los marcados y el máximo). Sin ella, el máximo. */
	spellCounts?: "marked";
	/** La de lanzamiento de conjuros, «Orden de los conjuros» (1.11, punto 5.10): `alpha`, alfabético dentro de cada nivel o lista; sin ella, como en la nota. */
	order?: "alpha";
	/** Con `cards` (1.10, paso 7c; maqueta 17.2): el nombre de cada tarjeta, centrado. */
	centerTitle?: boolean;
	/**
	 * Con `cards` (1.10, paso 7c; maqueta 17.2), «Datos en grande»: debajo del nombre, una fila de celdas con los datos
	 * destacados y, si la entrada tiene usos, «Usos» (el total) y «Usados» (lo gastado, editable). Cada celda, con su estilo
	 * (`BigData`).
	 */
	bigData?: BigData;
	/**
	 * La de lanzamiento de conjuros con `cards` y `bigData` (1.10, paso 9b; maqueta 6.5), «Espacios de conjuro»: aparte, debajo
	 * de las cuentas, en una columna por nivel (`columns`: el número arriba y las casillas apiladas) o en una línea por nivel
	 * (`rows`, pedido al probar el 9b); las líneas de los conjuros, sin casillas. Sin ella, en las líneas de nivel.
	 */
	slotsLayout?: "columns" | "rows";
	/**
	 * «Recuperación de los espacios», con los espacios aparte (paso 11c.7e, al probarlo): sin ella, en cada nivel (la que no es
	 * el descanso largo); `title`, todas debajo de «Espacios de conjuro», y los niveles sin ella.
	 */
	slotsRecovery?: "title";
	/** La de lanzamiento de conjuros en la tarjeta (pedido al probar el 9b): con `false`, sin «Característica de lanzamiento». */
	abilityLine?: boolean;
	/**
	 * La de lanzamiento de conjuros en la tarjeta, «Datos en una fila» (1.10, paso 12a, pedido al probar la plantilla v4): las
	 * cuentas, el ataque y la dificultad en la misma fila; debajo, la característica y los espacios.
	 */
	statsInRow?: boolean;
	/**
	 * Con `bigData` (1.10, paso 11c.7b; maqueta del 11c.7, §2), «Opciones elegidas»: las opciones de cada entrada en la fila
	 * de datos, detrás de los datos destacados y antes de los usos (`OptionsDataRow`). Sin ella, no. Cada entrada puede
	 * cambiarlo («En la fila de datos»).
	 */
	optionsData?: OptionsDataRow;
}

/** Lo que la sección de lanzamiento de conjuros cambia en sus listas; igual en un bloque «entrada» (1.11, punto 5.2). */
export type SpellListLook = Pick<SectionBlock, (typeof SPELL_LIST_KEYS)[number]>;
export const SPELL_LIST_KEYS = ["noSlotCount", "spellLists", "spellList", "spellRestList", "spellCounts", "order"] as const;

/**
 * Cómo se ve un valor con su etiqueta (1.10, paso 12a; hasta entonces, una sola lista, «Forma»): el de una propiedad y el de
 * las celdas de la fila de datos de una tarjeta. `labelAt`: dónde va la etiqueta (sin él, delante, «**CA** 17»;
 * `after`, detrás, «+3 **BC**»); `large`, el
 * valor con «Texto grande»; `inBox`, el valor en un cuadro.
 */
export interface CellShape {
	labelAt?: "after" | "above" | "below" | "none";
	large?: boolean;
	inBox?: boolean;
}
/** «Fila de datos» (1.10, paso 7c): `true`, el valor en «Texto grande» con la etiqueta debajo; si no, su `CellShape`. */
export type BigData = true | CellShape;
export const BIG_DATA_SHAPE: Readonly<CellShape> = { labelAt: "below", large: true };
export const bigDataShape = (v: BigData): CellShape => (v === true ? BIG_DATA_SHAPE : v);

/** Lo escrito de un `CellShape`, sin lo que es como por defecto. */
function readShape(raw: Record<string, unknown>): CellShape {
	const labelAt = oneOf(raw.labelAt, ["after", "above", "below", "none"] as const);
	return { ...(labelAt ? { labelAt } : {}), ...(raw.large === true ? { large: true } : {}), ...(raw.inBox === true ? { inBox: true } : {}) };
}
/**
 * Las formas de antes del paso 12a de la 1.10 (`style` de una propiedad, desde la 1.6; `bigData` de una tarjeta), en los
 * controles de ahora: se convierten al leer la plantilla, guardada o importada, y se ven igual.
 */
const OLD_SHAPES: ReadonlyMap<unknown, CellShape> = new Map<unknown, CellShape>([
	["line", {}],
	["box", { labelAt: "above", inBox: true }],
	["value", { labelAt: "none" }],
	["large", { labelAt: "none", large: true }],
	["above", { labelAt: "above", large: true }],
]);
/** La fila de datos de una sección o de una entrada, leída: `true`, su forma o nada. */
function readBigData(v: unknown): { bigData?: BigData } {
	if (v === true) return { bigData: true };
	const shape = isObj(v) ? readShape(v) : OLD_SHAPES.get(v);
	if (!shape) return {};
	return { bigData: shape.labelAt === "below" && shape.large && !shape.inBox ? true : { ...shape } };
}

/**
 * Cómo se escribe el alcance de un conjuro con su área (1.10, paso 11c.3i3d), con todo explícito: «Área» (`area`: nunca,
 * solo con alcance Personal o siempre), «Separación» (`join`), «Área abreviada» (`short`) y «“Personal” delante del
 * área» (`self`). La propiedad Alcance lo guarda en sus claves (`rangeArea`, `areaJoin`, `shortArea`, `withoutSelf`);
 * la tabla de conjuros, en `range`, sin lo que es como `TABLE_RANGE`.
 */
export interface RangeLook {
	area: "none" | "self" | "always";
	join: "parens" | "comma" | "space";
	short: boolean;
	self: boolean;
	/** Los objetivos detrás (1.11, punto 5.17), solo en la tabla: «9 m (3 criaturas)». */
	targets: boolean;
}
/** El de la columna «Alcance» de la tabla de conjuros, por defecto (maqueta de formularios V2): «150' Esfera 20'», «Cono 30'». */
export const TABLE_RANGE: RangeLook = { area: "always", join: "space", short: true, self: false, targets: false };
/** El de una propiedad Alcance (sin bloque, el de por defecto: «Personal (cono de 60 pies)»). */
export const propertyRange = (b?: PropertyBlock): RangeLook => ({ area: b?.rangeArea ?? "self", join: b?.areaJoin === "comma" ? "comma" : b?.areaJoin === "space" ? "space" : "parens", short: b?.shortArea === true, self: b?.withoutSelf !== true, targets: false });

/** Las columnas de la tabla de conjuros con datos que se eligen (paso 11c.3i3d): cada dato, siempre, si no hay nada antes o nunca. */
export type CellColumn = "save" | "effect";
export type CellShow = "always" | "fallback" | "never";
export const CELL_SHOWS: readonly CellShow[] = ["always", "fallback", "never"];
export interface CellItem {
	key: string;
	show: CellShow;
}
/**
 * Por defecto (maqueta de formularios V2 y pedido al probarla): «Salvación», la salvación y, si no hay, «ATQ» si es de
 * ataque; «Efecto», el daño y la curación y, si no hay, las condiciones o, si tampoco, el efecto breve.
 */
export const TABLE_CELLS: Record<CellColumn, readonly CellItem[]> = {
	save: [
		{ key: "save", show: "always" },
		{ key: "attack", show: "fallback" },
	],
	effect: [
		{ key: "damage", show: "always" },
		{ key: "healing", show: "always" },
		{ key: "conditions", show: "fallback" },
		{ key: "short", show: "fallback" },
	],
};
/**
 * Una lista de datos con su «Siempre / Si no hay nada antes / No» leída de la plantilla: los válidos, una vez cada uno, y
 * los que falten, detrás, como por defecto. Sin lista o igual a la de por defecto, nada.
 */
export function readCellItems(raw: unknown, known: readonly CellItem[]): CellItem[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const list: CellItem[] = [];
	for (const x of raw as unknown[]) {
		const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
		if (typeof o.key === "string" && known.some((k) => k.key === o.key) && !list.some((k) => k.key === o.key) && CELL_SHOWS.includes(o.show as CellShow))
			list.push({ key: o.key, show: o.show as CellShow });
	}
	for (const k of known) if (!list.some((x) => x.key === k.key)) list.push({ ...k });
	return JSON.stringify(list) !== JSON.stringify(known) ? list : undefined;
}

/** Los datos de una columna, en su orden (los de la tabla o los de por defecto). */
export const cellItems = (b: Pick<SpellTableBlock, "cells">, c: CellColumn): readonly CellItem[] => b.cells?.[c] ?? TABLE_CELLS[c];

/** Las columnas de la tabla de conjuros (1.10, paso 11a; maqueta 6.4), en su orden. El nombre del conjuro siempre se ve. */
export const SPELL_TABLE_COLUMNS = ["prepared", "ritual", "time", "concentration", "range", "save", "effect"] as const;
export type SpellTableColumn = (typeof SPELL_TABLE_COLUMNS)[number];

/**
 * «Tipos de daño a elegir» de las tablas de armas y de conjuros (1.11): cuántos se escriben; con más, «a elegir» y la lista
 * al pasar el ratón. `all`, siempre escritos; 1, siempre «a elegir». Sin la clave, `DEFAULT_MAX_TYPES`.
 */
export const DEFAULT_MAX_TYPES = 3;
export const MAX_TYPES = ["all", 1, 2, 3, 4, 5] as const;
export type MaxTypes = (typeof MAX_TYPES)[number];
const readMaxTypes = (v: unknown): { maxTypes?: MaxTypes } => {
	const n = MAX_TYPES.find((x) => x === v);
	return n !== undefined && n !== DEFAULT_MAX_TYPES ? { maxTypes: n } : {};
};

/**
 * «Tabla de conjuros» (1.10, paso 11a; maqueta 6.4): los conjuros de los niveles de los bloques de lanzamiento de conjuros,
 * una tabla por nivel («Trucos», «Conjuros de nivel 1»…, con «Nombres de entrada»), con los datos de la nota de cada conjuro.
 * `title` (pedido al probarlo): un título encima, con «Títulos de sección»; vacío, ninguno. `preparedOnly`: solo los
 * preparados y los siempre preparados de un PJ; `hide`: las columnas que no se ven; `fold`: cada nivel, plegable (`open`,
 * abierto al abrir la nota; `closed`, cerrado). Puede ir más de una vez, cada una con sus opciones.
 */
export interface SpellTableBlock {
	type: "spellTable";
	/** Los tipos de daño que se escriben en «Efecto». */
	maxTypes?: MaxTypes;
	/** Vacío, «Conjuros» (paso 11c.3i3a, T1); con `showTitle: false`, sin título. */
	title?: string;
	showTitle?: boolean;
	/** «Material requerido» (1.11, punto 5.20): con `false`, sin el símbolo detrás del nombre. Por defecto, sí. */
	required?: boolean;
	/** «Si la supera» (1.11): «Destreza (mitad)», «(nada)» o su texto en «Salvación». Apagada por defecto. */
	saveHalf?: boolean;
	/** «Conjuros sin preparar» de un PJ: `true`, ocultos; `folded` (paso 12a), aparte, en un desplegable cerrado al final. */
	preparedOnly?: true | "folded";
	hide?: SpellTableColumn[];
	fold?: "open" | "closed";
	/** «Orden» (1.11, punto 5.10): `alpha`, alfabético por el nombre que se ve; sin ella, como en la nota, que no cambia. */
	order?: "alpha";
	/**
	 * Lo que sale en las columnas «Salvación» y «Efecto» y en qué orden (1.10, paso 11c.3i3d; pedido al probarlo): cada dato
	 * siempre, solo si no ha salido nada antes o nunca. Sin la clave de una columna, como en `TABLE_CELLS`.
	 */
	cells?: Partial<Record<CellColumn, CellItem[]>>;
	/** La columna «Alcance» (paso 11c.3i3d, pedido al probarlo): lo que no es como `TABLE_RANGE`. */
	range?: Partial<RangeLook>;
	/**
	 * La columna «Origen» (1.10, paso 11c.7e; maqueta del 11c.7, §8), detrás del nombre: el origen del bloque de lanzamiento de
	 * conjuros de cada conjuro (en un PJ), o «—». Apagada por defecto.
	 */
	origin?: boolean;
	/** «Anchos de columna» (1.11, paso 4c): el peso de cada una, también de las ocultas; sin la clave, los de siempre. */
	widths?: Partial<Record<SpellWidthColumn, number>>;
}

/** Las columnas de la tabla de conjuros con ancho propio, en el orden en que salen (las de un símbolo tienen el suyo, fijo). */
export const SPELL_WIDTH_COLUMNS = ["name", "origin", "time", "range", "save", "effect"] as const;
export type SpellWidthColumn = (typeof SPELL_WIDTH_COLUMNS)[number];
/** Todas las de la tabla de conjuros, en el orden en que se dibujan. */
export const SPELL_COLUMN_ORDER = ["prepared", "name", "origin", ...SPELL_TABLE_COLUMNS.filter((c) => c !== "prepared")] as const;
/** El ancho de una columna de rejilla, en `grid-template-columns`. */
export const gridTrack = (w: GridWidth): string => (w === "auto" ? "auto" : `minmax(0, ${w}fr)`);
/** Las de la tabla de armas. */
export const WEAPON_WIDTH_COLUMNS = ["name", "bonus", "damage", "notes", "mastery"] as const;
export type WeaponWidthColumn = (typeof WEAPON_WIDTH_COLUMNS)[number];

/**
 * El peso de cada columna de una tabla que se ve (1.11, paso 4c): los de la plantilla (`widths`; uno que falte, el suyo de
 * siempre) o, sin ellos, los de `styles.css` en partes de 100, donde lo que queda es del efecto (con el origen, a medias), de
 * las notas o, sin ellas, del daño o del nombre. El del ataque y el de los símbolos, en em allí, son aproximados.
 */
const SPELL_WIDTHS: Record<SpellWidthColumn, number> = { name: 22, origin: 10, time: 14, range: 15, save: 17, effect: 20 };
const WEAPON_WIDTHS: Record<WeaponWidthColumn, number> = { name: 19, bonus: 13, damage: 25, notes: 20, mastery: 23 };
export const SYMBOL_WIDTH = 4;
const tableWeights = <C extends string>(widths: Partial<Record<C, number>> | undefined, shown: readonly C[], def: Record<C, number>, free: readonly C[], used: number): number[] => {
	if (widths) return shown.map((c) => widths[c] ?? def[c]);
	const left = 100 - used - shown.reduce((sum, c) => sum + (free.includes(c) ? 0 : def[c]), 0);
	return shown.map((c) => (free.includes(c) ? Math.max(left / free.length, 5) : def[c]));
};
export function spellTableWeights(b: SpellTableBlock, shown: readonly SpellWidthColumn[]): number[] {
	const symbols = (["prepared", "ritual", "concentration"] as const).filter((c) => !b.hide?.includes(c)).length;
	return tableWeights(b.widths, shown, SPELL_WIDTHS, (["origin", "effect"] as const).filter((c) => shown.includes(c)), symbols * SYMBOL_WIDTH);
}
export function weaponTableWeights(b: WeaponTableBlock, shown: readonly WeaponWidthColumn[]): number[] {
	return tableWeights(b.widths, shown, WEAPON_WIDTHS, (["notes", "damage", "name"] as const).filter((c) => shown.includes(c)).slice(0, 1), 0);
}

/**
 * Guarda el reparto de las columnas que se ven (`shares`, partes de 1), como porcentajes. Las ocultas conservan su proporción
 * con ellas, para recuperar su ancho al volver.
 */
export function setTableWidths(b: SpellTableBlock | WeaponTableBlock, shown: readonly string[], shares: readonly number[]): void {
	const [def, before] = b.type === "spellTable" ? [SPELL_WIDTHS, spellTableWeights(b, shown as SpellWidthColumn[])] : [WEAPON_WIDTHS, weaponTableWeights(b, shown as WeaponWidthColumn[])];
	const old: Record<string, number | undefined> | undefined = b.widths;
	const scale = 100 / before.reduce((sum, w) => sum + w, 0);
	// Sin la suciedad de los decimales del ordenador (22,000000000000004), lejos de lo que se ve.
	const clean = (n: number) => Math.round(n * 1e9) / 1e9;
	b.widths = Object.fromEntries(
		Object.entries(def).map(([c, w]) => {
			const i = shown.indexOf(c);
			return [c, clean(i >= 0 ? shares[i] * 100 : (old?.[c] ?? w) * (old ? scale : 1))];
		}),
	);
}
/** Las columnas con ancho propio que enseña la plantilla, las tenga la nota o no (origen, maestría). */
export function tableColumns(b: SpellTableBlock | WeaponTableBlock): string[] {
	const hidden = (b.hide ?? []) as readonly string[];
	return b.type === "spellTable" ? SPELL_WIDTH_COLUMNS.filter((c) => (c === "origin" ? b.origin === true : !hidden.includes(c))) : WEAPON_WIDTH_COLUMNS.filter((c) => !hidden.includes(c));
}
export const tableColumnWeights = (b: SpellTableBlock | WeaponTableBlock, columns: readonly string[]): number[] =>
	b.type === "spellTable" ? spellTableWeights(b, columns as SpellWidthColumn[]) : weaponTableWeights(b, columns as WeaponWidthColumn[]);

/** De qué columna que sale (`present`) es el sitio de cada una: el suyo o, si la nota no la tiene, el de la de delante. */
export function widthOwners(columns: readonly string[], present: (c: string) => boolean): string[] {
	let last = columns[0];
	return columns.map((c) => (present(c) ? (last = c) : last));
}

/**
 * Los anchos, en %, que lleva la cabecera de una tabla con las columnas `present` (1.11, paso 4c): los mismos en todas las
 * notas; el de una que la nota no tiene pasa a la de delante. Sin anchos en la plantilla mandan los de `styles.css`: solo se
 * pone el de la de delante, si no es la que ya se queda con lo que sobra.
 */
export function drawnWidths(b: SpellTableBlock | WeaponTableBlock, present: readonly string[]): Map<string, number> {
	const columns = tableColumns(b);
	const weights = tableColumnWeights(b, columns);
	const total = b.widths ? weights.reduce((sum, w) => sum + w, 0) : 100;
	const owners = widthOwners(columns, (c) => present.includes(c));
	const out = new Map<string, number>();
	columns.forEach((_, i) => out.set(owners[i], (out.get(owners[i]) ?? 0) + (weights[i] / total) * 100));
	if (b.widths) return out;
	const free = b.type === "spellTable" ? "effect" : ["notes", "damage", "name"].find((c) => columns.includes(c));
	return new Map([...out].filter(([c]) => c !== free && columns.some((x, i) => owners[i] === c && x !== c)));
}
const readTableWidths = <C extends string>(raw: unknown, columns: readonly C[]): { widths?: Partial<Record<C, number>> } => {
	if (!raw || typeof raw !== "object") return {};
	const widths: Partial<Record<C, number>> = {};
	for (const c of columns) {
		const n = (raw as Record<string, unknown>)[c];
		if (typeof n === "number" && n > 0 && n <= 10000) widths[c] = n;
	}
	return Object.keys(widths).length ? { widths } : {};
};

/**
 * «Tabla de armas» (1.10, paso 11b; maqueta 15.3): una fila por cada entrada de ataque cuyo nombre es un arma, en su orden,
 * con el bonificador, el daño, las propiedades (y el texto de la entrada) y la maestría; esas entradas ya no salen en su
 * sección. `title`: encima, con «Títulos de sección»; vacío, «Armas», y con `showTitle: false`, ninguno (paso 11c.3i3a, T1).
 * `attacks` (paso 11c.7a; encendido por defecto, se guarda `false`): los ataques marcados «En la tabla de armas» (sin
 * marcar, las armas y el Golpe sin armas), que dejan su sección; con él apagado y `cantrips`, una tabla solo de trucos.
 * Sustituye a `otherAttacks` (los demás ataques de Acciones), que ya no se lee: ahora lo decide cada ataque. `cantrips`:
 * también los trucos con tirada de ataque (desde su nota).
 */
export interface WeaponTableBlock {
	type: "weaponTable";
	/** Los tipos de daño que se escriben en «Daño». */
	maxTypes?: MaxTypes;
	title?: string;
	showTitle?: boolean;
	attacks?: boolean;
	cantrips?: boolean;
	/**
	 * Lo que sale en «Notas» y en qué orden (paso 11c.7a, pedido al probarlo; antes, `hideNotes`): como «Salvación» y
	 * «Efecto» de la tabla de conjuros. Sin ella, todas siempre, en el orden de `WEAPON_NOTES`.
	 */
	notes?: CellItem[];
	/** Las columnas que no se ven (paso 12b), como en la tabla de conjuros. */
	hide?: WeaponTableColumn[];
	/** «Orden» (1.11, punto 5.10): `alpha`, alfabético por el nombre que se ve; sin ella, como en la nota, que no cambia. */
	order?: "alpha";
	/** Con `order`, los trucos entre los ataques; sin ella, detrás de ellos. */
	mixCantrips?: boolean;
	/** «Anchos de columna» (1.11, paso 4c), como en la tabla de conjuros. */
	widths?: Partial<Record<WeaponWidthColumn, number>>;
}
/** Las columnas de la tabla de armas que se pueden quitar, en su orden. El nombre siempre se ve. */
export const WEAPON_TABLE_COLUMNS = ["bonus", "damage", "notes", "mastery"] as const;
export type WeaponTableColumn = (typeof WEAPON_TABLE_COLUMNS)[number];

/**
 * Lo que va en la columna «Notas» de la tabla de armas (1.10, paso 11c.3h2; aprobado el 2026-12-17), en su orden: el texto
 * de antes, el bonificador alternativo, el alcance o el rango, los objetivos, la salvación o prueba tras el impacto, «Y
 * además», las propiedades y el texto de la entrada. En un truco, su alcance es `distance`.
 */
export const WEAPON_NOTES = ["before", "altBonus", "distance", "targets", "save", "and", "properties", "text"] as const;
export type WeaponNote = (typeof WEAPON_NOTES)[number];
/** Las notas por defecto: todas siempre, en su orden. */
export const WEAPON_NOTE_ITEMS: readonly CellItem[] = WEAPON_NOTES.map((key) => ({ key, show: "always" }));
/** Las notas de una tabla de armas, en su orden (las suyas o las de por defecto). */
export const weaponNoteItems = (b: Pick<WeaponTableBlock, "notes">): readonly CellItem[] => b.notes ?? WEAPON_NOTE_ITEMS;

/** Las opciones de tarjeta de una sección o de una entrada suelta (1.10, paso 7c; las de conjuros, paso 9b). */
export type CardLook = Pick<SectionBlock, "centerTitle" | "bigData" | "slotsLayout" | "slotsRecovery" | "abilityLine" | "statsInRow" | "optionsData">;

/**
 * Una sola entrada (paso 4b), elegida por su nombre (sin distinguir mayúsculas; vale el nombre sin su paréntesis). Ya no sale
 * en su sección (decidido el 2026-12-02). Si no existe (o se renombra), no se dibuja nada. `section` (la de la sugerencia
 * elegida) solo desempata si hay varias con ese nombre; sin ella, la primera de la nota (1.11, Z18). Dos bloques con el mismo
 * nombre, la primera y la segunda.
 * `card`: como tarjeta; con ella, `centerTitle` y `bigData` (1.10, paso 7c), como en las secciones.
 */
export interface EntryBlock extends SpellListLook {
	type: "entry";
	section?: SectionId;
	/** «Plegable» (1.11, punto 5.2), como «Entradas plegables» de la sección. */
	fold?: "open" | "closed";
	/** «Mostrar el tipo» (1.11, Z17), como en «Entradas Sueltas». */
	showKind?: boolean;
	name: string;
	card?: boolean;
	centerTitle?: boolean;
	bigData?: BigData;
	/** Las mismas opciones de tarjeta que la sección (1.10, paso 11c.3i2, C28): las de lanzamiento de conjuros. */
	slotsLayout?: "columns" | "rows";
	slotsRecovery?: "title";
	abilityLine?: boolean;
	statsInRow?: boolean;
	/** «Opciones elegidas» (paso 11c.7b), como en la sección. */
	optionsData?: OptionsDataRow;
}

/** Las partes de la línea de tipo que se ven (2026-12-05); con `false`, esa no. */
export interface TypeLineParts {
	withSize?: boolean;
	withType?: boolean;
	withSubtype?: boolean;
	withAlignment?: boolean;
	/**
	 * De un PJ (1.10, paso 4; maqueta 4.2), sin efecto en las criaturas. `species`: `with`, la especie detrás del tipo,
	 * entre paréntesis («Humanoide Mediano (Elfa del Ocaso)»); `instead`, en su lugar, con el tamaño entre paréntesis
	 * («Elfa del Ocaso (Mediano)»). `classes`: `number` («Hechicera 5») o `level` («Hechicera nivel 5»), con la subclase
	 * entre paréntesis. `withBackground`: el trasfondo al final, antes del alineamiento.
	 */
	species?: "with" | "instead";
	classes?: "number" | "level";
	withBackground?: boolean;
}

/**
 * Una parte de un texto compuesto (2026-12-05): el valor de un campo (`label`: con su etiqueta delante, «CA 15») o un
 * texto fijo («, », « · »).
 */
export type CompoundPart = { field: AnyFieldId; label?: boolean } | { text: string };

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
 * - `line`: una línea separadora horizontal; `vline`: una vertical (2026-12-04), dentro de una fila (`inline`),
 *   del alto de la fila; justo antes de algo alineado al final (`align: "end"`), se va con ello;
 * - `grid`: `columnLines` (2026-12-04), una línea vertical entre sus columnas, y `widths` (2026-12-06, «Anchos de
 *   columna»), el peso de cada columna (un número: su parte del ancho que queda; `auto`: lo que mida lo suyo); el reparto
 *   es el mismo en todas las notas, sea cual sea el texto. Las columnas sin peso, como siempre (1, o lo suyo si son
 *   solo Casillas);
 * - `text`: un texto fijo, en Markdown; `style` (2026-12-05): el texto de «Apariencia» con el que se ve (por defecto, «Texto»);
 * - `compound`: un texto compuesto (2026-12-05), una línea con valores de campos y textos fijos entre ellos (`parts`), con
 *   el texto de «Apariencia» que elija `style` (por defecto, «Valores»; las etiquetas, con el de «Etiquetas»). Un texto
 *   fijo solo sale entre dos campos con valor (el que va justo delante del segundo), o delante del primero o detrás del
 *   último si alguno tiene valor;
 * - `subtitle`: la línea de tipo; `withSize`, `withType`, `withSubtype` y `withAlignment` (2026-12-05), con `false`, sin esa parte;
 * - `abilities`: la tabla de características (`saves`: con la fila de salvaciones; `scores`: con la de puntuaciones;
 *   `rowLabels`: con «Mod» y «Salv.» al final de sus filas, por defecto sí; `fullNames` (2026-12-07): «Fuerza», «Destreza»…
 *   en lugar de «Fue», «Des»…, por defecto no;
 *   `style`: `table`, la de siempre; `2014`, la abreviatura y debajo «10 (+0)», sin salvaciones, paso 4c; el estilo
 *   `boxes` del paso 4a, con los valores en cuadros, se quitó el 2026-12-04: era casi igual que la tabla; `2024` (1.6, paso 7a),
 *   como los statblocks de 2024: dos bloques de tres filas, Fue/Des/Con e Int/Sab/Car, con puntuación, Mod y Salv. en columnas;
 *   `cards` (1.10, paso 11c.5, pedido el 2026-12-20), «Ficha»: una ficha por característica, en una fila, con el nombre, el
 *   modificador grande, la salvación y la puntuación en una pestaña al pie; con `big: "score"`, «Dato principal», al revés);
 * - `section`: una sección de entradas (`SectionBlock`);
 * - `collapsible`: bloques que se pliegan bajo un título (`collapsed`: plegado al abrir la nota; por defecto, no);
 * - `entry`: una sola entrada de una sección (`EntryBlock`, paso 4b);
 * - de los conjuros (1.8, paso 2): `levelLine`, la línea de nivel («Evocación de nivel 3»; `ordinal`: en inglés,
 *   «3rd-level Evocation»; `withRitual`: «(ritual)» detrás), `description`, la descripción, y `higherLevel`, el
 *   texto de nivel superior con su título (`title` y `cantripTitle`, el de los trucos; vacíos, los del idioma).
 * - `spellTable`: la tabla de conjuros (`SpellTableBlock`, 1.10, paso 11a); `weaponTable`, la de armas (`WeaponTableBlock`, paso 11b).
 * Un grupo con `labelColumn` (1.8, paso 2) pone las etiquetas de sus propiedades en una columna, con los valores al
 * lado (la Compacta de conjuros, como la ficha del arma). `vertical` (1.10, paso 12a), «Contenido en vertical», en una casilla
 * de rejilla, cuyo alto llena: `center`, junto en el medio; `spread`, lo primero arriba, lo último abajo y lo demás repartido. Con `boxed` (1.8, paso 4b, «En recuadro»; también en
 * statblocks), un marco redondeado alrededor, con el fondo de los cuadros. La descripción, con `lineAfter` (paso 4b),
 * lleva una línea detrás; con `lineBefore` (2026-12-06), delante; con `indent` (2026-12-06, «Sangría»; la Tarjeta, sí), la primera línea de cada párrafo va sangrada, `indentSize`
 * veces la letra del texto (por defecto, 1). El nivel superior admite las dos.
 */
export type Block = (
	| { type: "group"; keepTogether?: boolean; labelColumn?: boolean; boxed?: boolean; vertical?: "center" | "spread"; blocks: Block[] }
	| { type: "grid"; columns: number; columnLines?: boolean; widths?: GridWidth[]; stack?: boolean; blocks: Block[] }
	| { type: "inline"; blocks: Block[] }
	| { type: "title"; field: "name" }
	| ({ type: "subtitle"; field: "typeLine" } & TypeLineParts)
	| PropertyBlock
	| { type: "space" }
	| { type: "line" }
	| { type: "vline" }
	| { type: "text"; text: string; style?: TextPart }
	| { type: "compound"; parts: CompoundPart[]; style?: TextPart }
	| { type: "abilities"; saves?: boolean; scores?: boolean; rowLabels?: boolean; fullNames?: boolean; style?: "table" | "2014" | "2024" | "cards"; big?: "score" }
	| AbilitySkillsBlock
	| SectionBlock
	| { type: "collapsible"; title: string; collapsed?: boolean; blocks: Block[] }
	| EntryBlock
	| { type: "levelLine"; ordinal?: boolean; withRitual?: boolean }
	| { type: "description"; lineBefore?: boolean; lineAfter?: boolean; indent?: boolean; indentSize?: number }
	| { type: "higherLevel"; title?: string; cantripTitle?: string; lineBefore?: boolean; lineAfter?: boolean }
	| SpellTableBlock
	| WeaponTableBlock) & {
	/**
	 * «Ancho completo» (1.10, paso 6b; maqueta 16.2): con más de una columna, ocupa todo el ancho (`column-span: all`); lo
	 * de antes se reparte en columnas por encima y lo de después, por debajo. Solo sueltos o dentro de grupos.
	 */
	fullWidth?: boolean;
	/** «Línea antes» y «Línea después» (T6, 11c.3j2): solo en los bloques de `LINE_BLOCKS`. */
	lineBefore?: boolean;
	lineAfter?: boolean;
};

/**
 * Los bloques con «Línea antes» y «Línea después» (T6, 11c.3j2): todos los que dibujan algo. No el Grupo ni la Fila
 * (contenedores: la línea va en su primer o su último bloque), ni el Espacio ni las líneas.
 */
export const LINE_BLOCKS: readonly Block["type"][] = [
	"title",
	"subtitle",
	"property",
	"grid",
	"text",
	"compound",
	"abilities",
	"abilitySkills",
	"section",
	"entry",
	"levelLine",
	"description",
	"higherLevel",
	"spellTable",
	"weaponTable",
	"collapsible",
];

/**
 * «Características con habilidades» (1.10, paso 11c.5; maqueta aprobada el 2026-12-20): un recuadro por característica con
 * su nombre, el modificador grande y la puntuación pequeña, la salvación y sus habilidades, cada una con ○ ● ◉. Sin
 * escribir, todo sí: `saves`, `scores`, `fullNames`, `marks` (las marcas de competencia) y `boxed` (en recuadro), con
 * `false`, no; `skills`: `proficient`, solo las que tienen competencia (o un valor escrito), o `none`; `layout`: 1 o 3
 * columnas, o 6, una fila (por defecto, 2: Fue/Des/Con | Int/Sab/Car); `big`: `score`, la puntuación grande (como en 2014).
 */
export type AbilitySkillsBlock = {
	type: "abilitySkills";
	saves?: boolean;
	scores?: boolean;
	skills?: "proficient" | "none";
	layout?: 1 | 3 | 6;
	big?: "score";
	fullNames?: boolean;
	marks?: boolean;
	boxed?: boolean;
	/** 1.10, paso 11c.7c (maqueta del 11c.7, §5 y §6): la iniciativa, la última de Destreza, y la concentración, bajo la salvación de Constitución. Por defecto, no. */
	initiative?: boolean;
	concentration?: boolean;
};

/** El peso de una columna de rejilla (`widths`): una parte del ancho, o `auto`, lo que mida lo suyo. */
export type GridWidth = number | "auto";

/**
 * Los bloques de una rejilla que hacen casilla (1.10, paso 11c.4): todos menos «Línea» y «Línea vertical», que no se
 * dibujan en ella (las «Líneas entre columnas» hacen de vertical). Hasta el 11c.4, solo las propiedades y los espacios.
 */
export const gridCells = (g: Extract<Block, { type: "grid" }>): readonly Block[] => g.blocks.filter(inGrid);

/** Si un bloque puede ir en una rejilla (paso 11c.4): todos menos las líneas. */
export const inGrid = (b: Block | Block["type"]): boolean => {
	const type = typeof b === "string" ? b : b.type;
	return type !== "line" && type !== "vline";
};

/**
 * Los bloques de dentro de un bloque (grupo, rejilla, fila o plegable) que se dibujan: en una rejilla, sus casillas
 * (`gridCells`; 1.10, paso 11c.3a, C25: lo que una rejilla no dibuja no cuenta).
 */
export const innerBlocks = (b: Block): readonly Block[] => (b.type === "grid" ? gridCells(b) : "blocks" in b ? b.blocks : []);

/** La plantilla saca datos de las notas de los conjuros: una Tabla de conjuros, o una Tabla de armas con trucos (1.10, paso 11c.3a, V1). */
export const usesSpellNotes = (blocks: readonly Block[]): boolean => blocks.some((b) => b.type === "spellTable" || (b.type === "weaponTable" && b.cantrips === true) || usesSpellNotes(innerBlocks(b)));

/** Los campos que admiten el estilo «Casilla». */
export const hasCheckStyle = (field: AnyFieldId): boolean => field === "ritual" || field === "concentration";
/** «Fila, con su marca» (1.10, paso 11c.7c; maqueta del 11c.7, §5): solo la Iniciativa. */
export const hasRowStyle = (field: AnyFieldId): boolean => field === "initiative";

/** Una propiedad dibujada como «Casilla»; con otro campo, ese estilo no vale y va «En línea» (1.10, paso 11c.3a, C5). */
/** Los campos con texto secundario (los que tienen `LabelValue.parts`). */
const SUB_FIELDS: ReadonlySet<AnyFieldId> = new Set<AnyFieldId>(["ac", "hp", "initiative", "challenge", "components"]);
/** ¿Enseña este bloque un texto secundario, si la nota lo tiene? (Para ofrecer sus opciones.) */
export function showsSub(b: PropertyBlock): boolean {
	if (b.field === "challenge") return b.cr !== false && b.xp !== false;
	if (b.field === "components") return b.withCircles === true && b.withMaterials !== false;
	return SUB_FIELDS.has(b.field) && b.detail !== false;
}
export const isCheck = (b: Block): boolean => b.type === "property" && b.style === "check" && hasCheckStyle(b.field);

export type FeetStyle = "word" | "ft" | "symbol";
/** Cómo se escriben los metros (paso 11c.3i3e): con el símbolo («9 m», por defecto) o con la palabra («9 metros»). */
export type MetersStyle = "symbol" | "word";
/** Cómo se escriben las casillas (paso 11c.3i3e): con la palabra («6 casillas», por defecto) o con «□» pegado («6□»). */
export type SquaresStyle = "word" | "symbol";

/** Las unidades de las distancias (1.10, paso 11c.3i3e), en el orden en que van entre paréntesis. */
export const DISTANCE_UNITS = ["feet", "meters", "squares"] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];

/**
 * Cómo se escriben las distancias de una plantilla (paso 11c.3i3e): la unidad principal, las que van detrás entre
 * paréntesis («6 casillas (30 pies, 9 m)») y cómo se escribe cada una.
 */
export interface Units {
	main: DistanceUnit;
	also: readonly DistanceUnit[];
	feet: FeetStyle;
	meters: MetersStyle;
	squares: SquaresStyle;
}
export const unitsOf = (t: Pick<StatblockTemplate, "distanceUnit" | "alsoUnits" | "feet" | "meters" | "squares">): Units => ({
	main: t.distanceUnit ?? "feet",
	also: t.alsoUnits ?? [],
	feet: t.feet ?? "word",
	meters: t.meters ?? "symbol",
	squares: t.squares ?? "word",
});

export interface StatblockTemplate {
	id: string;
	name: string;
	/** 1.8: `spell`, una plantilla de conjuro; sin él, de statblock. */
	kind?: "spell";
	columns: Columns;
	/**
	 * Las distancias (1.10, paso 11c.3i3e; sustituye a `metric`, «También en metros»): `distanceUnit`, la unidad principal
	 * (sin la clave, pies); `alsoUnits`, las otras que van detrás entre paréntesis, en el orden de `DISTANCE_UNITS`
	 * («60 pies (18 m)», «6 casillas (30 pies, 9 m)»). Las millas, en millas o en kilómetros.
	 */
	distanceUnit?: "meters" | "squares";
	alsoUnits?: DistanceUnit[];
	/** Cómo se escriben los pies (paso 4): la palabra del idioma (por defecto), «ft» o «'». */
	feet?: FeetStyle;
	/** Cómo se escriben los metros y las casillas (paso 11c.3i3e); sin la clave, «9 m» y «6 casillas». Van con su unidad, se use o no. */
	meters?: "word";
	squares?: "symbol";
	/**
	 * Paso 4c: las etiquetas largas del plugin, que siguen el idioma («Clase de Armadura», «Puntos de golpe», «Tiradas de
	 * salvación», «Resistencias al daño», «Desafío»…), en lugar de las cortas («CA», «PG», «Salvaciones», «VD»…). Los
	 * campos sin forma larga se quedan con la suya.
	 */
	longLabels?: boolean;
	/** La recarga de los descansos abreviada, como en el formulario: «(Recarga: descanso corto)» (2026-12-07). */
	shortRecharge?: boolean;
	/** Los ataques cuerpo a cuerpo con alcance de 5 pies, sin él (1.9.3). */
	hideMeleeReach?: boolean;
	/**
	 * Las frases de los ataques y las salvaciones con campos (1.10, paso 1): sin ella, las de 2024 («*Melee Attack Roll:*
	 * +4»); con `weapon`, las de 2014 («*Melee Weapon Attack:* +4 to hit»). El nombre no habla de ediciones.
	 */
	attackPhrases?: "weapon";
	/** El origen de cada entrada (1.10, paso 6; maqueta 4.4), a la derecha de la línea de su nombre. */
	showOrigin?: boolean;
	/**
	 * Los usos y la recuperación (1.10, paso 6; maqueta 11.1): sin ella, tras el nombre («Forma Salvaje (2/descanso
	 * largo)»); con `below`, el nombre solo con sus casillas y, debajo, una línea por descanso (estilo «Recuperación»).
	 */
	recovery?: "below";
	/** Cómo se ven los usos (1.10, paso 7; maqueta 5.3): sin ella, automático (casillas hasta 5, contador desde 6). */
	usesDisplay?: "boxes" | "counter";
	/** El contador cuenta lo gastado (1.10, paso 7): «Usados [ 2 ] / 5». Sin ella, lo que queda. */
	counterShows?: "used";
	/**
	 * Los datos destacados de las entradas (1.10, paso 7c, pedido al probarlo): en una línea entre la recuperación y el texto
	 * (el nombre va entonces solo en su línea); con `hidden`, no se ven, salvo en las tarjetas con «Fila de datos». Desde la
	 * prueba del 11c.3i2 (2026-12-19), en línea por defecto (antes `inline` y, sin ella, ocultos; sin conversión: la 1.10 no
	 * se ha publicado).
	 */
	highlights?: "hidden";
	/**
	 * Las opciones de clase de las entradas (1.10, paso 8; maqueta 5.4): `all`, también las no elegidas (en gris); `folded`
	 * (paso 9a, al probarlo), las no elegidas aparte y plegadas. Sin ella, solo las elegidas.
	 */
	optionsShow?: "all" | "folded";
	/**
	 * «Forma de las opciones sin elegir» (1.10, paso 11c.9; maqueta de las opciones en la hoja, O1): las no elegidas, plegadas o solo
	 * los nombres, con las elegidas como diga `optionsLook`. Sin ella, como las elegidas (O6). Solo con `optionsShow`.
	 */
	optionsUnchosen?: "folded" | "names";
	/**
	 * «Opciones en lista» y «Opciones sin elegir en lista» (pedido al probar el 11c.9): con «Solo los nombres», uno por línea
	 * en vez de seguidos. La primera, para las elegidas (y las sin elegir con «Como las elegidas»); la segunda, para las sin
	 * elegir con su propia forma y «Aparte».
	 */
	optionsList?: true;
	optionsUnchosenList?: true;
	/**
	 * «Opciones en tarjetas» y «Opciones sin elegir en tarjetas» (maqueta de las opciones en la hoja, T1–T4): cada opción en un
	 * recuadro con las líneas de la plantilla, desplegada (el nombre arriba y el texto debajo) o plegada (una barra). La
	 * primera, con «Desplegadas» o «Plegadas» (y las sin elegir con «Como las elegidas»); la segunda, con las sin elegir
	 * «Plegadas».
	 */
	optionsCards?: true;
	optionsUnchosenCards?: true;
	/** Cómo se dibujan las opciones de clase (1.10, paso 8): plegadas o solo los nombres en una línea. Sin ella, desplegadas. */
	optionsLook?: "folded" | "names";
	blocks: Block[];
	/** Fuentes, colores y marco (1.6, paso 3; `appearance.ts`). Sin ella, lo del tema. */
	appearance?: TemplateAppearance;
}

const prop = (field: AnyFieldId, opts: Omit<PropertyBlock, "type" | "field"> = {}): PropertyBlock => ({ type: "property", field, ...opts });

/**
 * Las salvaciones contra la muerte de «D&D 2024» y «D&D 2014» (1.10, paso 12b): con un nombre corto, para que quepan en una línea.
 * Al leerlo, para que salga del idioma del contenido.
 */
const SHORT_DEATH_SAVES: PropertyBlock = {
	type: "property",
	field: "deathSaves",
	get label() {
		return TC("statblock.deathSavesShort");
	},
};

/**
 * La plantilla de serie: «D&D 2024», la disposición de siempre. Desde el paso 12b de la 1.10, con los datos de los PJ, que en
 * una criatura no salen, y los PG actuales y temporales de quien los guarda en su nota (la versión del desarrollador).
 */
export const BUILTIN_TEMPLATE: Readonly<StatblockTemplate> = {
	id: "dnd5e-2024",
	name: "D&D 2024",
	columns: 1,
	blocks: [
		{
			type: "group",
			keepTogether: true,
			blocks: [
				{ type: "title", field: "name" },
				{ type: "subtitle", field: "typeLine" },
				{ type: "grid", columns: 1, blocks: [prop("classes", { classLevel: "level" }), prop("species"), prop("background")] },
				{ type: "grid", columns: 2, widths: [1.8, 1], blocks: [prop("ac"), prop("initiative"), prop("hp", { currentHp: true, hpShort: true }), prop("pb")] },
				{ type: "grid", columns: 1, blocks: [prop("speed")] },
				{ type: "grid", columns: 1, blocks: [prop("hitDice"), SHORT_DEATH_SAVES] },
				prop("inspiration"),
				{ type: "abilities", style: "2024" },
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
				prop("attunement"),
				prop("senses"),
				prop("languages", { hideEmpty: false }),
				prop("challenge"),
			],
		},
		{ type: "section", field: "traits" },
		{ type: "section", field: "spellcasting", spellLists: "folded" },
		{ type: "section", field: "actions" },
		{ type: "section", field: "bonus_actions" },
		{ type: "section", field: "reactions" },
		{ type: "section", field: "legendary_actions" },
		{ type: "section", field: "lair_actions" },
		{ type: "section", field: "loose", showTitle: false },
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
	feet: "symbol",
	appearance: {
		title: { size: 1.3, weight: 700 },
		// El VD, como el nombre (2026-12-06: el Texto grande ya no toma el estilo del nombre).
		large: { size: 1.3, weight: 700 },
		border: { width: 2, radius: 8 },
		lines: { width: 2, fullWidth: true },
		// 2026-12-06: 26 de ancho (27 con el margen entero) y la mitad del margen interior (pedido del desarrollador).
		padding: 0.5,
		columnWidth: 26,
		minHeight: 34,
		icons: true,
	},
	blocks: [
		{
			type: "group",
			keepTogether: true,
			blocks: [
				{ type: "inline", blocks: [{ type: "title", field: "name" }, { type: "vline" }, prop("challenge", { labelAt: "none", large: true, subAt: "below", subDim: true, align: "end", xp: false, xpLair: false, hideEmpty: false })] },
				{ type: "line" },
				{ type: "abilities", rowLabels: false, saves: false },
				// 2026-12-06: la cabecera, siempre igual (sin «Ocultar si está vacío»; lo vacío, «—»).
				{ type: "inline", blocks: [prop("ac", { labelAt: "above", inBox: true, subAt: "below", subDim: true, hideEmpty: false }), prop("size", { labelAt: "above", inBox: true, hideEmpty: false }), prop("speed", { labelAt: "above", inBox: true, align: "end", hideEmpty: false })] },
			],
		},
		{ type: "line" },
		{ type: "group", blocks: [prop("skills"), prop("senses")] },
		{ type: "line" },
		{ type: "section", field: "traits", lineAfter: true },
		{ type: "section", field: "spellcasting", lineAfter: true },
		{ type: "section", field: "actions" },
		{ type: "section", field: "bonus_actions" },
		{ type: "section", field: "reactions" },
		{ type: "section", field: "loose", showTitle: false },
	],
};

/**
 * Plantilla de serie «D&D 2014» (1.6, paso 4c; decidida el 2026-11-29): la disposición de los statblocks de 2014.
 * Nombre y tipo; CA, PG y Velocidad en líneas; la tabla «FUE 10 (+0)»; Tiradas de salvación… Desafío, con las
 * inmunidades al daño y a condiciones por separado y los PX detrás del VD; los rasgos y los conjuros sin título; y las
 * acciones con su título subrayado. Etiquetas largas, en el idioma del plugin. Colores del tema: rojo para el nombre, los
 * títulos y las líneas, y las barras naranjas (etiquetas y valores, en el color del texto). Las frases de los ataques y las
 * salvaciones, en el formato de 2014 (1.10, paso 1; hasta entonces, en el de 2024). Con los datos de los PJ, como «D&D 2024» (paso
 * 12b).
 */
export const DND2014_TEMPLATE: Readonly<StatblockTemplate> = {
	id: "dnd5e-2014",
	name: "D&D 2014",
	columns: 1,
	longLabels: true,
	attackPhrases: "weapon",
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
				prop("classes"),
				prop("species"),
				prop("background"),
				{ type: "line" },
				prop("ac"),
				prop("hp", { currentHp: true, hpShort: true }),
				prop("speed"),
				prop("hitDice"),
				SHORT_DEATH_SAVES,
				prop("inspiration"),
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
				prop("languages", { hideEmpty: false }),
				prop("attunement"),
				prop("challenge", { xpStyle: "2014" }),
				prop("pb", { lineAfter: true }),
			],
		},
		{ type: "section", field: "traits", showTitle: false },
		{ type: "section", field: "spellcasting", showTitle: false, spellLists: "folded" },
		{ type: "section", field: "actions" },
		{ type: "section", field: "bonus_actions" },
		{ type: "section", field: "reactions" },
		{ type: "section", field: "legendary_actions" },
		{ type: "section", field: "lair_actions" },
		{ type: "section", field: "loose", showTitle: false },
	],
};

const SHEET_TEMPLATE_ID = "sheet-dnd5e-2024";
/**
 * Plantilla de serie «Hoja de personaje 2024» (1.10, paso 12a; la versión 5, ajustada y dada por buena por el desarrollador el
 * 2026-12-24): la hoja de personaje oficial de 2024 con los datos que tiene el plugin, sin su columna derecha de la segunda
 * página ni sus marcos. Se hace al pedirla porque lleva títulos propios, que salen del idioma del contenido (como las de
 * conjuro).
 */
export function sheetTemplate(): StatblockTemplate {
	return {
		id: SHEET_TEMPLATE_ID,
		name: "Hoja de personaje 2024",
		columns: 1,
		feet: "ft",
		optionsShow: "folded",
		optionsUnchosen: "folded",
		appearance: {
			title: { size: 1.6, weight: 700 },
			heading: { size: 0.85, weight: 700, smallCaps: true, color: "text", lineBelow: true },
			label: { size: 0.9, weight: 700, smallCaps: true },
			boxLabel: { size: 0.9, weight: 700, smallCaps: true, color: "text" },
			large: { weight: 400, color: "text" },
			lines: { color: "muted", width: 1 },
			columnWidth: 56,
			counters: "circle",
		},
		blocks: [
			{
				type: "grid", columns: 5, widths: [3.4, 1, 1.5, 3.6, 1.7],
				blocks: [
					{
						type: "group", boxed: true, vertical: "spread",
						blocks: [
							{ type: "title", field: "name" },
							{
								type: "grid", columns: 2,
								blocks: [
									prop("background", { labelAt: "above" }),
									prop("classes", { split: true, splitLevel: false, splitSubclass: false, labelAt: "above" }),
									prop("species", { labelAt: "above" }),
									prop("classes", { split: true, splitClass: false, splitLevel: false, labelAt: "above" }),
								],
							},
						],
					},
					{
						type: "group", boxed: true, vertical: "spread",
						blocks: [
							prop("level", { hideEmpty: false, align: "center", labelAt: "above", large: true }),
							prop("experience", { hideEmpty: false, label: TC("statblock.xp"), align: "center", labelAt: "above" }),
						],
					},
					{ type: "group", boxed: true, blocks: [prop("ac", { hideEmpty: false, subDim: true, align: "center", subAt: "below", labelAt: "above", large: true })] },
					{
						type: "group", boxed: true, vertical: "spread",
						blocks: [
							prop("hp", { hideEmpty: false, detail: false, subDim: true, currentHp: true, hpColumns: true, align: "center", subAt: "below", labelAt: "above", large: true }),
							prop("hitDice", { hideEmpty: false, align: "center", labelAt: "above" }),
						],
					},
					{ type: "group", boxed: true, vertical: "spread", blocks: [prop("deathSaves", { hideEmpty: false, align: "center", labelAt: "above" })] },
				],
			},
			{
				type: "grid", columns: 2, widths: [1.2, 3],
				blocks: [
					{
						type: "group",
						blocks: [
							{ type: "group", boxed: true, blocks: [prop("pb", { hideEmpty: false, align: "center", labelAt: "above", large: true })] },
							{ type: "abilitySkills", initiative: false, concentration: false },
							{ type: "group", boxed: true, blocks: [prop("inspiration", { hideEmpty: false, align: "center", labelAt: "above", large: true })] },
							{
								type: "group", boxed: true,
								blocks: [
									{ type: "text", text: TC("statblock.sheetTraining"), style: "heading" },
									prop("armorProficiencies", { hideEmpty: false }),
									prop("weaponProficiencies", { hideEmpty: false }),
									prop("tools", { hideEmpty: false }),
								],
							},
						],
					},
					{
						type: "group",
						blocks: [
							{
								type: "grid", columns: 4, widths: [1, 1, 1.3, 1.9],
								blocks: [
									{ type: "group", boxed: true, blocks: [prop("initiative", { hideEmpty: false, detail: false, subDim: true, align: "center", subAt: "below", labelAt: "above", large: true })] },
									{ type: "group", boxed: true, blocks: [prop("speed", { hideEmpty: false, align: "center", labelAt: "above", large: true })] },
									{ type: "group", boxed: true, blocks: [prop("size", { hideEmpty: false, align: "center", labelAt: "above", large: true })] },
									{ type: "group", boxed: true, blocks: [prop("senses", { hideEmpty: false, align: "center", labelAt: "above" })] },
								],
							},
							{ type: "weaponTable", cantrips: true, title: TC("statblock.sheetWeapons"), notes: [{ key: "before", show: "never" }, { key: "altBonus", show: "never" }, { key: "distance", show: "never" }, { key: "targets", show: "never" }, { key: "save", show: "never" }, { key: "and", show: "never" }, { key: "properties", show: "always" }, { key: "text", show: "never" }] },
							{ type: "section", field: "class", fold: "closed" },
							{ type: "section", field: "subclass", fold: "closed" },
							{
								type: "grid", columns: 2,
								blocks: [
									{ type: "group", blocks: [{ type: "section", field: "species", fold: "closed" }] },
									{ type: "group", blocks: [{ type: "section", field: "feat", fold: "closed" }, { type: "section", field: "background", showTitle: false, fold: "open" }] },
								],
							},
							{ type: "section", field: "loose", label: TC("statblock.sheetOther"), fold: "closed" },
						],
					},
				],
			},
			{ type: "line" },
			{ type: "section", field: "spellcasting", bigData: { labelAt: "above", large: true, inBox: true }, cards: true, noSlotCount: true, spellLists: "none", statsInRow: true },
			{ type: "spellTable", preparedOnly: "folded", title: TC("statblock.sheetSpells") },
		],
	};
}

/** La plantilla de conjuro por defecto (1.8, paso 2). */
export const SPELL_TEMPLATE_2024 = "spell-dnd5e-2024";
const SPELL_TEMPLATE_IDS: readonly string[] = [SPELL_TEMPLATE_2024, "spell-dnd5e-2014", "spell-compact", "spell-card"];

/**
 * Las plantillas de conjuro de serie (1.8, paso 2; maqueta final de conjuros, 2.1 a 2.4): «D&D 2024» (la de por defecto),
 * «D&D 2014», «Compacta» y, desde el paso 4b, «Tarjeta». Ninguna muestra el origen, el ataque, la salvación,
 * el daño, la curación ni las condiciones; los objetivos (1.11), todas menos la Tarjeta. Se hacen al pedirlas porque el título del nivel superior de la de
 * 2014 («A niveles superiores», también en los trucos) es un texto propio del bloque y sale del idioma del contenido.
 * Etiquetas largas en las tres («Tiempo de lanzamiento») y el nombre sin versalitas.
 */
export function builtinSpellTemplates(): StatblockTemplate[] {
	const base = { kind: "spell" as const, columns: 1 as const, longLabels: true, appearance: { title: { smallCaps: false } } };
	const title: Block = { type: "title", field: "name" };
	const atHigher = TC("spell.atHigherLevels");
	const cardHigher = TC("spell.cardHigherLevel");
	return [
		{
			...base,
			id: SPELL_TEMPLATE_2024,
			name: "D&D 2024",
			blocks: [
				{ type: "group", keepTogether: true, blocks: [title, { type: "levelLine" }] },
				{ type: "group", blocks: [prop("castingTime", { withRitual: true }), prop("range"), prop("targets"), prop("components"), prop("duration")] },
				{ type: "description" },
				{ type: "higherLevel" },
			],
		},
		{
			...base,
			id: "spell-dnd5e-2014",
			name: "D&D 2014",
			blocks: [
				{
					type: "group",
					keepTogether: true,
					blocks: [title, { type: "levelLine", ordinal: true, withRitual: true }, { type: "line" }, prop("castingTime", { withNumber: true }), prop("range"), prop("targets"), prop("components"), prop("duration"), { type: "line" }],
				},
				{ type: "description" },
				{ type: "higherLevel", title: atHigher, cantripTitle: atHigher },
			],
		},
		{
			...base,
			id: "spell-compact",
			name: "Compacta",
			// Ancho de columna 40 (pedido del desarrollador el 2026-12-06).
			appearance: { ...base.appearance, columnWidth: 40 },
			blocks: [
				{ type: "group", keepTogether: true, blocks: [{ type: "inline", blocks: [title, prop("book", { labelAt: "none", align: "end" })] }, { type: "levelLine" }] },
				{ type: "line" },
				{ type: "group", labelColumn: true, blocks: [prop("castingTime", { withRitual: true }), prop("range"), prop("targets"), prop("components"), prop("duration")] },
				{ type: "line" },
				{ type: "description" },
				{ type: "higherLevel" },
			],
		},
		{
			// La Tarjeta (paso 4b; maqueta final, 2.4 y su árbol en 5.3): el nombre en versalitas con el nivel en su cuadro, dos
			// filas de tres (Alcance, Lanzamiento, Ritual; Componentes, Duración, Concentración) y, con una línea detrás de cada
			// una, el material, el desencadenante y la descripción. Etiquetas cortas y pies con «'», como la de statblocks.
			...base,
			id: "spell-card",
			name: "Tarjeta",
			longLabels: false,
			feet: "symbol",
			appearance: { title: { size: 1.3, weight: 700 }, large: { size: 1.3, weight: 700 }, border: { width: 2, radius: 8 }, lines: { width: 2, fullWidth: true }, padding: 0.5, columnWidth: 26, minHeight: 34, counters: "circle" },
			blocks: [
				{
					type: "group",
					keepTogether: true,
					blocks: [
						{ type: "inline", blocks: [title, { type: "vline" }, prop("level", { labelAt: "none", large: true, align: "end", hideEmpty: false })] },
						{ type: "line" },
						{
							type: "grid",
							columns: 3,
							columnLines: true,
							widths: [2, 3, "auto"],
							blocks: [
								// 2026-12-06: la cabecera, siempre igual (sin «Ocultar si está vacío»; lo vacío, «—»).
								prop("range", { labelAt: "above", inBox: true, rangeArea: "always", areaJoin: "space", shortArea: true, withoutSelf: true, hideEmpty: false }),
								prop("castingTime", { labelAt: "above", inBox: true, withTrigger: false, withIcon: true, hideEmpty: false }),
								prop("ritual", { style: "check", hideEmpty: false }),
								prop("components", { labelAt: "above", inBox: true, subAt: "below", subDim: true, withMaterials: false, withCircles: true, hideEmpty: false }),
								prop("duration", { labelAt: "above", inBox: true, withoutConcentration: true, hideEmpty: false }),
								prop("concentration", { style: "check", hideEmpty: false }),
							],
						},
						{ type: "line" },
					],
				},
				{ type: "group", blocks: [prop("materials", { lineAfter: true }), prop("trigger", { lineAfter: true })] },
				{ type: "description", indent: true },
				{ type: "higherLevel", title: cardHigher, cantripTitle: cardHigher, lineBefore: true },
			],
		},
	];
}

/** El primer bloque «propiedad» de un campo (sus opciones valen para el valor del campo). */
export function propertyBlock(blocks: readonly Block[], field: AnyFieldId): PropertyBlock | undefined {
	for (const b of blocks) {
		if (b.type === "property" && b.field === field) return b;
		const inner = propertyBlock(innerBlocks(b), field);
		if (inner) return inner;
	}
	return undefined;
}

/** Todos los bloques «propiedad» de un campo, en orden (1.10, paso 11c.3i2, C1: cada uno con sus opciones). */
export function propertyBlocks(blocks: readonly Block[], field: AnyFieldId): PropertyBlock[] {
	return blocks.flatMap((b) => (b.type === "property" && b.field === field ? [b] : propertyBlocks(innerBlocks(b), field)));
}

/** ¿Enseña la plantilla los PG actuales y temporales, que cambian con el tracker? (1.10, paso 12a). */
export const showsCurrentHp = (blocks: readonly Block[]): boolean => propertyBlocks(blocks, "hp").some((b) => b.currentHp === true);

/** Los bloques «entrada» de una plantilla, en orden. */
export function entryBlocks(blocks: readonly Block[]): EntryBlock[] {
	return blocks.flatMap((b) => (b.type === "entry" ? [b] : entryBlocks(innerBlocks(b))));
}

/** Todos los bloques de una sección, en orden (una sección de origen puede ir más de una vez; paso 12a). */
export function sectionBlocks(blocks: readonly Block[], field: SectionField): SectionBlock[] {
	return blocks.flatMap((b) => (b.type === "section" && b.field === field ? [b] : sectionBlocks(innerBlocks(b), field)));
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

// ---------------------------------------------------------------- la lista de plantillas (paso 5)

/** Las plantillas de serie, en el orden del selector. No se editan ni se eliminan: se duplican (decidido el 2026-12-02). */
export const builtinTemplates = (): StatblockTemplate[] => [BUILTIN_TEMPLATE, DND2014_TEMPLATE, CARD_TEMPLATE, sheetTemplate()];
const BUILTIN_IDS: readonly string[] = [BUILTIN_TEMPLATE.id, DND2014_TEMPLATE.id, CARD_TEMPLATE.id, SHEET_TEMPLATE_ID, ...SPELL_TEMPLATE_IDS];

/**
 * Lo que los ajustes necesitan tener para las plantillas: la general (por id) y las del usuario (de statblock y, desde
 * la 1.8, de conjuro, con `kind`).
 */
export interface TemplateSettings {
	statblockTemplate: string;
	statblockTemplates: StatblockTemplate[];
}

/** Con la plantilla de conjuro por defecto (1.8, paso 2; página «Conjuros» de los ajustes). */
export interface SpellTemplateSettings extends TemplateSettings {
	spellTemplate: string;
}

/** ¿Es una plantilla de serie (de statblock o de conjuro)? */
export const isBuiltinTemplate = (id: string): boolean => BUILTIN_IDS.includes(id);

/** Las de statblock: las de serie y las del usuario, por este orden. */
export function allTemplates(s: TemplateSettings): StatblockTemplate[] {
	return [...builtinTemplates(), ...s.statblockTemplates.filter((t) => t.kind !== "spell")];
}

/** Las de conjuro (1.8, paso 2): las de serie y las del usuario, por este orden. */
export function allSpellTemplates(s: TemplateSettings): StatblockTemplate[] {
	return [...builtinSpellTemplates(), ...s.statblockTemplates.filter((t) => t.kind === "spell")];
}

/** La plantilla de conjuro por defecto (la de los ajustes; si ya no existe, «D&D 2024»). */
export function defaultSpellTemplate(s: SpellTemplateSettings): StatblockTemplate {
	const all = allSpellTemplates(s);
	return all.find((t) => t.id === s.spellTemplate) ?? all[0];
}

/** El tipo de una plantilla (sin `kind`, de statblock). */
export const templateKind = (t: Readonly<StatblockTemplate>): TemplateKind => (t.kind === "spell" ? "spell" : "statblock");

/** Las de un tipo (1.8, paso 4): las de serie y las del usuario, por este orden. */
export function templatesOfKind(s: TemplateSettings, kind: TemplateKind): StatblockTemplate[] {
	return kind === "spell" ? allSpellTemplates(s) : allTemplates(s);
}

/** Todas, de statblock y de conjuro (el editor de plantillas, 1.8, paso 4). */
export function everyTemplate(s: TemplateSettings): StatblockTemplate[] {
	return [...allTemplates(s), ...allSpellTemplates(s)];
}

/** La plantilla de un conjuro: la de su propiedad `layout` (por nombre, entre las de conjuro) o la de por defecto. */
export function spellTemplateFor(s: SpellTemplateSettings, name: string | undefined): StatblockTemplate {
	return (name?.trim() ? allSpellTemplates(s).find((t) => sameTemplateName(t.name, name)) : undefined) ?? defaultSpellTemplate(s);
}

/** La plantilla general (la de los ajustes; si ya no existe, «D&D 2024»). */
export function defaultTemplate(s: TemplateSettings): StatblockTemplate {
	return allTemplates(s).find((t) => t.id === s.statblockTemplate) ?? BUILTIN_TEMPLATE;
}

/** ¿El mismo nombre? Sin distinguir mayúsculas ni los espacios de los lados. */
export const sameTemplateName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** La plantilla de un statblock: la de su propiedad `layout` (por nombre) o, si no hay o ya no existe, la general. */
export function templateFor(s: TemplateSettings, name: string | undefined): StatblockTemplate {
	return (name?.trim() ? allTemplates(s).find((t) => sameTemplateName(t.name, name)) : undefined) ?? defaultTemplate(s);
}

/**
 * Un nombre que no tenga ninguna otra plantilla de su tipo: el mismo o con un número detrás («Compacta (2)»). Dos de
 * distinto tipo pueden llamarse igual (1.8, paso 4; maqueta final de conjuros, 5.1).
 */
export function freeTemplateName(s: TemplateSettings, base: string, exceptId?: string, kind: TemplateKind = "statblock"): string {
	const taken = (n: string) => templatesOfKind(s, kind).some((t) => t.id !== exceptId && sameTemplateName(t.name, n));
	const clean = base.trim() || "Template";
	if (!taken(clean)) return clean;
	let n = 2;
	while (taken(`${clean} (${n})`)) n++;
	return `${clean} (${n})`;
}

/** Un id que no tenga ninguna plantilla. */
function freeTemplateId(s: TemplateSettings): string {
	let id: string;
	do id = `t${Math.random().toString(36).slice(2, 10)}`;
	while (isBuiltinTemplate(id) || s.statblockTemplates.some((t) => t.id === id));
	return id;
}

/** Copia de una plantilla con otro id y un nombre libre, sin compartir nada con ella («Duplicar», importar). */
export function copyTemplate(s: TemplateSettings, from: Readonly<StatblockTemplate>, name: string): StatblockTemplate {
	const copy = JSON.parse(JSON.stringify(from)) as StatblockTemplate;
	return { ...copy, id: freeTemplateId(s), name: freeTemplateName(s, name, undefined, templateKind(from)) };
}

/**
 * Una plantilla nueva: el nombre y la línea de tipo (de conjuro, 1.8, paso 4: la línea de nivel), en un grupo que no
 * se parte.
 */
export function newTemplate(s: TemplateSettings, name: string, kind: TemplateKind = "statblock"): StatblockTemplate {
	const second: Block = kind === "spell" ? { type: "levelLine" } : { type: "subtitle", field: "typeLine" };
	return {
		id: freeTemplateId(s),
		name: freeTemplateName(s, name, undefined, kind),
		...(kind === "spell" ? { kind: "spell" as const } : {}),
		columns: 1,
			blocks: [{ type: "group", keepTogether: true, blocks: [{ type: "title", field: "name" }, second] }],
	};
}

/** El JSON de «Exportar»: la plantilla sin su id (al importarla, recibe uno nuevo). */
export function exportTemplate(t: Readonly<StatblockTemplate>): string {
	const { id: _id, ...rest } = t;
	return JSON.stringify(rest, null, "\t");
}

const SECTION_IDS: readonly SectionId[] = [...ENTRY_SECTIONS, "spellcasting", "loose"];
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list as readonly unknown[]).includes(v) ? (v as T) : undefined;

/**
 * Las opciones de un bloque que se pueden leer: las de sí o no, las de texto y las de una lista. Lo que no sea de su
 * tipo no se copia.
 */
function pick<T extends object>(raw: Record<string, unknown>, out: T, opts: { bools?: string[]; strings?: string[]; enums?: Record<string, readonly string[]> }): T {
	const o = out as Record<string, unknown>;
	for (const k of opts.bools ?? []) if (typeof raw[k] === "boolean") o[k] = raw[k];
	for (const k of opts.strings ?? []) if (typeof raw[k] === "string") o[k] = raw[k];
	for (const [k, list] of Object.entries(opts.enums ?? {})) {
		const v = oneOf(raw[k], list);
		if (v !== undefined) o[k] = v;
	}
	return out;
}

/** Los bloques leídos de un JSON (los ajustes o «Importar»): los que no se entienden se descartan. */
function normalizeBlocks(raw: unknown): Block[] {
	return (Array.isArray(raw) ? raw : [])
		.map((r) => {
			const b = normalizeBlock(r);
			// «Ancho completo» (1.10, paso 6b), en cualquier bloque.
			if (b && isObj(r) && r.fullWidth === true) b.fullWidth = true;
			// Las líneas (T6, 11c.3j2), en los bloques que las tienen.
			if (b && isObj(r) && LINE_BLOCKS.includes(b.type))
				for (const k of ["lineBefore", "lineAfter"] as const) if (r[k] === true) b[k] = true;
			return b;
		})
		.filter((b): b is Block => b !== null);
}

function normalizeBlock(raw: unknown): Block | null {
	if (!isObj(raw)) return null;
	switch (raw.type) {
		case "group":
			return pick<Block>(raw, { type: "group", blocks: normalizeBlocks(raw.blocks) }, { bools: ["keepTogether", "labelColumn", "boxed"], enums: { vertical: ["center", "spread"] } });
		case "grid": {
			const columns = typeof raw.columns === "number" && Number.isInteger(raw.columns) && raw.columns >= 1 && raw.columns <= 6 ? raw.columns : 1;
			const g = pick<Extract<Block, { type: "grid" }>>(raw, { type: "grid", columns, blocks: normalizeBlocks(raw.blocks) }, { bools: ["columnLines", "stack"] });
			const widths = Array.isArray(raw.widths) ? raw.widths.slice(0, 6).map((w): GridWidth => (w === "auto" ? "auto" : typeof w === "number" && w > 0 && w <= 100 ? w : 1)) : [];
			if (widths.length) g.widths = widths;
			return g;
		}
		case "inline":
			return { type: "inline", blocks: normalizeBlocks(raw.blocks) };
		// Sin `size` desde el 2026-12-06 (el tamaño del encabezado del tema, que no se notaba): el tamaño es el de la Apariencia.
		case "title":
			return { type: "title", field: "name" };
		case "subtitle":
			return pick<Block>(raw, { type: "subtitle", field: "typeLine" }, { bools: ["withSize", "withType", "withSubtype", "withAlignment", "withBackground"], enums: { species: ["with", "instead"], classes: ["number", "level"] } });
		case "property": {
			const field = oneOf(raw.field, FIELD_IDS) ?? oneOf(raw.field, SPELL_FIELD_IDS);
			if (!field) return null;
			const b = pick<PropertyBlock>(raw, { type: "property", field }, {
				bools: ["passive", "passiveEmpty", "cr", "xp", "xpLair", "hideEmpty", "lineBefore", "lineAfter", "detail", "all", "marks", "modFirst", "initiative", "concentration", "walkLabel", "withNumber", "withRitual", "withTrigger", "withMaterials", "shortArea", "withoutSelf", "withoutConcentration", "withIcon", "withCircles", "withPerLevel", "withSuccess", "withRequired", "slots", "attuned", "attacked", "split", "splitClass", "splitLevel", "splitLevelHide", "splitSubclass", "saveColumns", "subDim", "currentHp", "hpColumns", "hpShort"],
				strings: ["ifMissing", "label"],
				enums: { style: ["check", "row"], align: ["center", "end"], subAt: ["below"], usesDisplay: ["boxes", "counter"], classLevel: ["level"], xpStyle: ["2024", "2014"], rangeArea: ["none", "always"], areaJoin: ["comma", "space"], bookPart: ["source", "page"] },
			});
			// La forma: la de ahora o, en una plantilla de antes, la de su `style` (la «Celda de datos» del 2026-12-24 iba centrada).
			const old = raw.style === "cell" ? (OLD_SHAPES.get(raw.cell) ?? BIG_DATA_SHAPE) : OLD_SHAPES.get(raw.style);
			Object.assign(b, old, readShape(raw));
			// En cuadro y en grande, el texto secundario iba debajo y atenuado.
			if ((old?.inBox || old?.large) && SUB_FIELDS.has(field)) Object.assign(b, { subAt: "below", subDim: true });
			if (raw.style === "cell" && raw.align === undefined) b.align = "center";
			if (raw.allColumns === 1 || raw.allColumns === 2) b.allColumns = raw.allColumns;
			// Paso 11c.3i1 (C3): sin «texto de detrás» en el Desafío; apagado, era lo mismo que sin los PX.
			if (field === "challenge" && b.detail === false) {
				delete b.detail;
				b.xp = false;
			}
			// Hasta la 1.9.3, «Área» apagada en Alcance era `withArea: false` (14b, C2).
			if (field === "range" && raw.withArea === false && !b.rangeArea) b.rangeArea = "none";
			// C21: un texto si está vacío, escrito antes sin más, hace visible el campo vacío (como se veía).
			if (b.ifMissing && b.hideEmpty === undefined) b.hideEmpty = false;
			if (b.style === "check" && !isCheck(b)) delete b.style;
			return b;
		}
		case "space":
			return { type: "space" };
		case "line":
			return { type: "line" };
		case "vline":
			return { type: "vline" };
		case "text":
			return pick<Block>(raw, { type: "text", text: typeof raw.text === "string" ? raw.text : "" }, { enums: { style: TEXT_PARTS } });
		case "compound": {
			const parts = (Array.isArray(raw.parts) ? raw.parts : []).flatMap((p): CompoundPart[] => {
				if (!isObj(p)) return [];
				if (typeof p.text === "string") return [{ text: p.text }];
				const field = oneOf(p.field, FIELD_IDS) ?? oneOf(p.field, SPELL_FIELD_IDS);
				if (!field) return [];
				return [p.label === true ? { field, label: true } : { field }];
			});
			return pick<Block>(raw, { type: "compound", parts }, { enums: { style: TEXT_PARTS } });
		}
		case "abilities":
			return pick<Block>(raw, { type: "abilities" }, { bools: ["saves", "scores", "rowLabels", "fullNames"], enums: { style: ["table", "2014", "2024", "cards"], big: ["score"] } });
		case "abilitySkills": {
			const b = pick<AbilitySkillsBlock>(raw, { type: "abilitySkills" }, { bools: ["saves", "scores", "fullNames", "marks", "boxed", "initiative", "concentration"], enums: { skills: ["proficient", "none"], big: ["score"] } });
			if (raw.layout === 1 || raw.layout === 3 || raw.layout === 6) b.layout = raw.layout;
			return b;
		}
		case "section": {
			const field = oneOf(raw.field, SECTION_IDS) ?? oneOf(raw.field, ORIGIN_TYPES);
			if (!field) return null;
			return pick<Block>(raw, { type: "section", field, ...readBigData(raw.bigData) }, { bools: ["intro", "lineBefore", "lineAfter", "atBottom", "cards", "showTitle", "noSlotCount", "centerTitle", "abilityLine", "statsInRow", "spellList", "spellRestList", "spells", "showKind"], strings: ["label"], enums: { fold: ["open", "closed"], spellLists: ["prepared", "folded", "none"], spellCounts: ["marked"], order: ["alpha"], slotsLayout: ["columns", "rows"], slotsRecovery: ["title"], optionsData: OPTIONS_DATA_ROWS } });
		}
		case "collapsible":
			return pick<Block>(raw, { type: "collapsible", title: typeof raw.title === "string" ? raw.title : "", blocks: normalizeBlocks(raw.blocks) }, { bools: ["collapsed"] });
		case "entry": {
			const section = oneOf(raw.section, SECTION_IDS);
			if (typeof raw.name !== "string") return null;
			return pick<Block>(raw, { type: "entry", ...(section ? { section } : {}), name: raw.name, ...readBigData(raw.bigData) }, { bools: ["card", "centerTitle", "abilityLine", "statsInRow", "noSlotCount", "spellList", "spellRestList", "showKind"], enums: { fold: ["open", "closed"], spellLists: ["prepared", "folded", "none"], spellCounts: ["marked"], order: ["alpha"], slotsLayout: ["columns", "rows"], slotsRecovery: ["title"], optionsData: OPTIONS_DATA_ROWS } });
		}
		case "levelLine":
			return pick<Block>(raw, { type: "levelLine" }, { bools: ["ordinal", "withRitual"] });
		case "description": {
			const d = pick<Extract<Block, { type: "description" }>>(raw, { type: "description" }, { bools: ["lineBefore", "lineAfter", "indent"] });
			if (typeof raw.indentSize === "number" && raw.indentSize > 0 && raw.indentSize <= 5) d.indentSize = raw.indentSize;
			return d;
		}
		case "higherLevel":
			return pick<Block>(raw, { type: "higherLevel" }, { bools: ["lineBefore", "lineAfter"], strings: ["title", "cantripTitle"] });
		case "spellTable": {
			const t = pick<SpellTableBlock>(raw, { type: "spellTable", ...readMaxTypes(raw.maxTypes), ...readTableWidths(raw.widths, SPELL_WIDTH_COLUMNS), ...(raw.preparedOnly === true || raw.preparedOnly === "folded" ? { preparedOnly: raw.preparedOnly } : {}) }, { bools: ["showTitle", "origin", "required", "saveHalf"], strings: ["title"], enums: { fold: ["open", "closed"], order: ["alpha"] } });
			const hidden = Array.isArray(raw.hide) ? (raw.hide as unknown[]) : [];
			const hide = SPELL_TABLE_COLUMNS.filter((c) => hidden.includes(c));
			if (hide.length) t.hide = hide;
			// La columna «Alcance»: solo lo que no es como en la tabla por defecto.
			const r = raw.range && typeof raw.range === "object" ? (raw.range as Record<string, unknown>) : {};
			const range: Partial<RangeLook> = {};
			if (r.area === "none" || r.area === "self") range.area = r.area;
			if (r.join === "parens" || r.join === "comma") range.join = r.join;
			if (r.short === false) range.short = false;
			if (r.self === true) range.self = true;
			if (r.targets === true) range.targets = true;
			if (Object.keys(range).length) t.range = range;
			// «Salvación» y «Efecto»: sus datos válidos, una vez cada uno; los que falten, detrás, como por defecto.
			const rawCells = raw.cells && typeof raw.cells === "object" ? (raw.cells as Record<string, unknown>) : {};
			const cells: Partial<Record<CellColumn, CellItem[]>> = {};
			for (const c of ["save", "effect"] as const) {
				const list = readCellItems(rawCells[c], TABLE_CELLS[c]);
				if (list) cells[c] = list;
			}
			if (Object.keys(cells).length) t.cells = cells;
			return t;
		}
		case "weaponTable": {
			const t = pick<WeaponTableBlock>(raw, { type: "weaponTable", ...readMaxTypes(raw.maxTypes), ...readTableWidths(raw.widths, WEAPON_WIDTH_COLUMNS) }, { bools: ["attacks", "cantrips", "showTitle", "mixCantrips"], strings: ["title"], enums: { order: ["alpha"] } });
			const notes = readCellItems(raw.notes, WEAPON_NOTE_ITEMS);
			if (notes) t.notes = notes;
			const hidden = Array.isArray(raw.hide) ? (raw.hide as unknown[]) : [];
			const hide = WEAPON_TABLE_COLUMNS.filter((c) => hidden.includes(c));
			if (hide.length) t.hide = hide;
			return t;
		}
		default:
			return null;
	}
}

/**
 * Una plantilla leída de un JSON (los ajustes o «Importar»), con lo que no se entiende descartado. Sin nombre o sin
 * bloques, no vale (null). `id`: el suyo (los ajustes) o, si no se da, el que traiga.
 */
export function normalizeTemplate(raw: unknown, id?: string): StatblockTemplate | null {
	if (!isObj(raw)) return null;
	const name = typeof raw.name === "string" ? raw.name.trim() : "";
	if (!name || !Array.isArray(raw.blocks)) return null;
	const out: StatblockTemplate = {
		id: id ?? (typeof raw.id === "string" ? raw.id : ""),
		name,
		columns: readColumns(raw.columns) ?? 1,
		blocks: normalizeBlocks(raw.blocks),
	};
	if (raw.kind === "spell") out.kind = "spell";
	// Las distancias (paso 11c.3i3e): la principal y las de entre paréntesis, en su orden y sin la principal.
	const unit = oneOf(raw.distanceUnit, ["meters", "squares"] as const);
	if (unit) out.distanceUnit = unit;
	const also = Array.isArray(raw.alsoUnits) ? DISTANCE_UNITS.filter((u) => u !== (unit ?? "feet") && (raw.alsoUnits as unknown[]).includes(u)) : [];
	if (also.length) out.alsoUnits = also;
	// Hasta la 1.9.3, «También en metros» (14b, C1).
	else if (raw.metric === true && !unit && raw.alsoUnits === undefined) out.alsoUnits = ["meters"];
	const feet = oneOf(raw.feet, ["word", "ft", "symbol"] as const);
	if (feet) out.feet = feet;
	if (raw.meters === "word") out.meters = "word";
	if (raw.squares === "symbol") out.squares = "symbol";
	if (raw.longLabels === true) out.longLabels = true;
	if (raw.shortRecharge === true) out.shortRecharge = true;
	if (raw.hideMeleeReach === true) out.hideMeleeReach = true;
	if (raw.attackPhrases === "weapon") out.attackPhrases = "weapon";
	if (raw.showOrigin === true) out.showOrigin = true;
	if (raw.recovery === "below") out.recovery = "below";
	if (raw.usesDisplay === "boxes" || raw.usesDisplay === "counter") out.usesDisplay = raw.usesDisplay;
	if (raw.counterShows === "used") out.counterShows = "used";
	if (raw.highlights === "hidden") out.highlights = "hidden";
	if (raw.optionsShow === "all" || raw.optionsShow === "folded") out.optionsShow = raw.optionsShow;
	if (raw.optionsLook === "folded" || raw.optionsLook === "names") out.optionsLook = raw.optionsLook;
	if (raw.optionsUnchosen === "folded" || raw.optionsUnchosen === "names") out.optionsUnchosen = raw.optionsUnchosen;
	if (raw.optionsList === true) out.optionsList = true;
	if (raw.optionsUnchosenList === true) out.optionsUnchosenList = true;
	if (raw.optionsCards === true) out.optionsCards = true;
	if (raw.optionsUnchosenCards === true) out.optionsUnchosenCards = true;
	const appearance = normalizeAppearance(raw.appearance);
	if (appearance) out.appearance = appearance;
	return out;
}

/** Las plantillas del usuario leídas de los ajustes: sin las que no valen, ni ids repetidos o de una de serie. */
export function normalizeUserTemplates(raw: unknown): StatblockTemplate[] {
	const out: StatblockTemplate[] = [];
	for (const r of Array.isArray(raw) ? raw : []) {
		const t = normalizeTemplate(r);
		if (t && t.id && !isBuiltinTemplate(t.id) && !out.some((x) => x.id === t.id)) out.push(t);
	}
	return out;
}

/**
 * Una plantilla de «Importar»: el JSON leído, con un id y un nombre libres. Null si no es una plantilla. Los nombres
 * repetidos llevan un número detrás («Compacta (2)»; decidido el 2026-12-02).
 */
export function importTemplate(s: TemplateSettings, json: string): StatblockTemplate | null {
	let raw: unknown;
	try {
		raw = JSON.parse(json);
	} catch {
		return null;
	}
	const t = normalizeTemplate(raw, freeTemplateId(s));
	if (!t) return null;
	t.name = freeTemplateName(s, t.name, undefined, templateKind(t));
	return t;
}
