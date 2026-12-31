// Tipos y valores por defecto compartidos por todo el plugin.
import type { Armor } from "./statblock/armor";
import type { SectionPlace } from "./player/section";
import type { Weapon } from "./statblock/weapons";
import type { LinkColors } from "./links/linkColors";
import type { ConditionLinkColors } from "./links/conditionColors";
import type { DamageColors } from "./statblock/damageColors";

export const uid = (): string =>
	Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

// ---------- Iniciativa ----------

export interface Combatant {
	id: string;
	name: string;
	/**
	 * En el combate, siempre un número. En un **encuentro guardado** (1.5, paso 7), null = sin iniciativa
	 * guardada: se tira al cargarlo (1d20 + el modificador de su statblock).
	 */
	initiative: number | null;
	/**
	 * Solo en un encuentro guardado (1.5, paso 7): cuántos hay de este combatiente («Goblin», 4 → «Goblin 1…4»
	 * al cargarlo). Sin ella, 1. En un encuentro, `hp`/`maxHp` null = los PG medios de su statblock.
	 */
	count?: number;
	/**
	 * Solo en un encuentro guardado, con `initiative` null: el modificador escrito («+3»), que se suma a 1d20 al
	 * cargarlo en lugar del de su statblock (maqueta del desarrollador, 2026-11-28).
	 */
	initiativeMod?: number;
	hp: number | null;
	maxHp: number | null;
	/** Puntos de golpe temporales (se gastan antes que los PG; no se acumulan). */
	tempHp: number | null;
	/** Retrato para el modo Tarjetas (imagen de la bóveda + encuadre). */
	portrait?: Portrait | null;
	/**
	 * Clase de armadura escrita a mano (1.5.1, paso 6). Sin ella, la de su statblock (también al cambiarlo); escrita,
	 * se queda hasta que se cambie (decidido por el desarrollador el 2026-11-30). No sale en la pantalla de jugadores.
	 */
	ac?: number;
	isPlayer: boolean;
	/** Oculto para los jugadores (no aparece en su pantalla). */
	hidden: boolean;
	/** Condiciones elegidas (las que estas aplican se calculan al mostrarlas). */
	conditions: ConditionEntry[];
	/**
	 * Nota de statblock vinculada (1.5): su ruta en la bóveda. Se elige al añadirlo; da los PG medios, el
	 * modificador de iniciativa y el retrato recordado. Sigue a la nota si se renombra (`main.ts`).
	 */
	statblock?: string;
	/**
	 * Casillas de usos gastadas de su statblock (1.5): `clave: n`, con las claves de `useKey` (como el
	 * bloque de la nota). Cada combatiente lleva las suyas y las de la nota no se tocan, salvo en un PJ o una criatura con
	 * «Nombre propio» (la primera de sus copias): son las de su nota (`noteUses.ts`; 1.10, paso 12a).
	 */
	used?: Record<string, number>;
	/**
	 * Claves de las casillas **por ronda** gastadas (`uses_per: round`). Se vacían al empezar el turno de este
	 * combatiente, su dueño (decidido por el desarrollador el 2026-11-28).
	 */
	roundUses?: string[];
	/** Copia de un PJ o una criatura con «Nombre propio» que lleva sus propios PG y usos, no los de su nota (1.10, paso 12a). */
	ownUses?: boolean;
	/** Cómo estaba la nota de su statblock antes de cambiar a él (casillas y PG): deshacer el cambio la deja así (1.10, paso 12a). */
	noteBefore?: Record<string, number>;
}

/**
 * Retrato de un combatiente: imagen de la bóveda y su encuadre dentro del marco cuadrado,
 * en proporción al lado del marco (vale para cualquier tamaño de tarjeta):
 * la imagen se dibuja con ancho `scale`·lado, desplazada `x`·lado y `y`·lado.
 */
export interface Portrait {
	path: string;
	x: number;
	y: number;
	scale: number;
}

/**
 * Condición aplicada a mano a un combatiente. `level` solo para las acumulables
 * (Agotamiento). Las automáticas (por PG o por niveles) no se guardan: se calculan.
 */
export interface ConditionEntry {
	id: string;
	level?: number;
	/**
	 * Lanzador: quién la causó. Un combatiente (`id`) o, para trampas y entornos, un texto
	 * solo informativo (sin turnos ni Concentración, no sirve para duraciones «del lanzador»).
	 */
	caster?: CasterRef;
	/** Duración de esta aplicación concreta (ver `EntryDuration`). */
	duration?: EntryDuration;
	/** Tirada de salvación que se repite en cada turno del objetivo. */
	save?: EntrySave;
	/** Solo en condiciones de concentración (`rules.concentration`): en qué conjuro se concentra. */
	focus?: string;
}

export type CasterRef = { id: string } | { text: string };

/**
 * Duración de una condición aplicada (se asigna desde su ficha; no es de la condición en
 * general). Solo cuenta el botón «Siguiente turno».
 * - `turn-end` / `turn-start`: hasta el final / el inicio del siguiente turno del objetivo
 *   o del lanzador. «Siguiente» = el primero que empieza después de aplicarla; `armed`
 *   indica que ese turno ya empezó (para `turn-end`).
 * - `rounds`: `left` rondas más; se descuenta al empezar el turno de `anchorId` (quien tenía
 *   el turno al aplicarla) o, sin él, al cambiar de ronda.
 * - `concentration`: mientras el lanzador mantenga su concentración en el mismo conjuro
 *   (`focus` = el conjuro al ligarla).
 */
export type EntryDuration =
	| { kind: "turn-end" | "turn-start"; of: "target" | "caster"; armed?: boolean }
	| { kind: "rounds"; rounds: number; left: number; anchorId: string | null }
	/**
	 * Mientras el lanzador mantenga la concentración. Con `rounds` (1.5, 2026-11-28), además **como mucho N
	 * rondas** (contadas como `rounds`, con `left` y `anchorId`): termina con lo primero que llegue, y si
	 * terminan las rondas, el lanzador pierde la concentración (el conjuro acaba).
	 */
	| { kind: "concentration"; focus?: string; rounds?: number; left?: number; anchorId?: string | null };

/** Salvación que se repite al final o al inicio de cada turno del objetivo. CD opcional. */
export interface EntrySave {
	ability: string;
	dc?: number;
	when: "end" | "start";
}

/** A quién afecta una regla automática: enemigos, PJ y aliados, o todos. */
export type RuleTarget = "enemies" | "allies" | "all";

/**
 * Umbral de PG de una regla automática: un porcentaje del máximo («percent», p. ej. 50 =
 * Ensangrentado), 0 o menos («zero») o el negativo del máximo o menos («negative-max»).
 */
export interface HpTrigger {
	threshold: "percent" | "zero" | "negative-max";
	/** Solo con «percent»: 1–100. */
	percent?: number;
	who: RuleTarget;
}

/** La condición se aplica sola cuando otra condición acumulativa llega a un nivel (Agotamiento 6 → Muerto). */
export interface LevelTrigger {
	conditionId: string;
	minLevel: number;
}


/**
 * Automatismos de una condición. Los tienen igual las de las reglas básicas y las
 * personalizadas; todo es opcional.
 */
export interface ConditionRules {
	/** Se aplica sola según los PG (cualquiera de los umbrales). */
	hpTriggers?: HpTrigger[];
	/** Se aplica sola según el nivel de otra condición acumulativa. */
	levelTriggers?: LevelTrigger[];
	/** Al terminar (sola o quitándola a mano), deja estas condiciones (Inconsciente → Derribado). */
	leaves?: string[];
	/** Termina sola si el combatiente tiene alguna de estas condiciones (Concentración: Incapacitado, Muerto). */
	endsWith?: string[];
	/** Termina sola a 0 PG o menos. */
	endsAtZeroHp?: boolean;
	/** Al recibir daño, avisa de una tirada de salvación de esta característica con la CD de Concentración. */
	damageSave?: { ability: string };
	/** Derrota al enemigo: tachado, sin turno y, para los jugadores, solo se ve esta condición. */
	defeats?: boolean;
	/** Avisa al DM cuando se aplica o termina sola. */
	announce?: boolean;
	/**
	 * Es una concentración: en su ficha se indica el conjuro, y las condiciones con duración
	 * «concentración del lanzador» terminan cuando se pierde o se cambia de conjuro.
	 */
	concentration?: boolean;
}

/** Condición creada por el usuario. */
export interface CustomCondition {
	id: string;
	name: string;
	description: string;
	/** Mismo formato que el icono de los marcadores: emoji, letra, Lucide o «svg:nombre». */
	icon: string;
	/** Color del icono; undefined = color nativo (SVG). Sin fondo. */
	color?: string;
	/** Condiciones que aplica automáticamente (ids). */
	implies?: string[];
	/** Acumulativa: nivel máximo (2 o más). Sin definir = no acumulativa. */
	maxLevel?: number;
	rules?: ConditionRules;
}

// ---------- Armas y armaduras (1.7, paso 2) ----------

/**
 * Cambios a un arma o armadura integrada: `name`, un solo nombre (el de los dos idiomas deja de valer); `data`, todos
 * sus datos si cambió alguno (como las reglas de una condición); `hidden`, no sale en ningún sitio.
 */
export interface EquipmentOverride<D> {
	name?: string;
	data?: D;
	hidden?: boolean;
}
/** Arma propia: `id` `custom-<uid>` y un solo nombre. */
export interface CustomWeapon extends Weapon {
	id: string;
	name: string;
}
/** Armadura propia: `id` `custom-<uid>` y un solo nombre. */
export interface CustomArmor extends Armor {
	id: string;
	name: string;
}
/** Cambios a una maestría o propiedad integrada: su nombre, su texto (Markdown) y si está oculta. */
export interface RuleOverride {
	name?: string;
	text?: string;
	hidden?: boolean;
}
/** Maestría o propiedad propia: `id` `custom-<uid>`, nombre y texto (Markdown). Sin efecto en el relleno de ataques. */
export interface CustomRule {
	id: string;
	name: string;
	text: string;
}

/**
 * Cambios del usuario a una condición integrada (por si en su mesa cambian las reglas).
 * Cada campo ausente = el valor original de la condición.
 */
export interface ConditionOverride {
	name?: string;
	/** Descripción en texto libre (sustituye a los apartados originales). */
	description?: string;
	icon?: string;
	/** null = color nativo. */
	color?: string | null;
	implies?: string[];
	/** null = no acumulativa. */
	maxLevel?: number | null;
	/** Sustituye a todos los automatismos originales. */
	rules?: ConditionRules;
	/**
	 * Oculta: no aparece en ningún menú ni editor, no se aplica sola y ninguna otra la
	 * aplica. Solo se ve (atenuada) en los ajustes, para volver a mostrarla.
	 */
	hidden?: boolean;
}

export interface CombatState {
	combatants: Combatant[];
	currentId: string | null;
	round: number;
	/** Las notas y los mapas enlazados, por su ruta (1.12); sin ninguno, no está. */
	links?: string[];
}

/**
 * Las columnas de datos de las tablas de los encuentros (guardar y cargar; maqueta del desarrollador, 2026-11-28),
 * cada una con su casilla junto al encabezado: al guardar, si se guarda; al cargar, si se usa lo guardado.
 */
export interface EncounterColumns {
	hp: boolean;
	maxHp: boolean;
	tempHp: boolean;
	initiative: boolean;
	conditions: boolean;
	used: boolean;
	// Sin `portrait` desde la 1.5.1 (pedido del desarrollador, 2026-11-30): el retrato no tiene casilla; al cargar, siempre
	// el recordado y, si no hay, el guardado (`encounterCombatants`).
}

/**
 * Las marcas de un encuentro guardado (decidido por el desarrollador el 2026-11-28): qué columnas y si la ronda y
 * el turno están marcados. Lo desmarcado se conserva en el archivo, pero al cargarlo no sale marcado. (Las filas no:
 * guardar filas sin usar no tiene sentido, decidió después; en el editor se eliminan.)
 */
export interface EncounterMarks extends EncounterColumns {
	/** Ronda y turno. */
	turn: boolean;
}

/** Las marcas de un encuentro nuevo desde el combate: las últimas guardadas. */
export interface EncounterSaveOptions extends EncounterMarks {
	/** La última vez se guardaron PJ o aliados (así se incluyen en el siguiente). */
	players: boolean;
}

/**
 * Qué se ignora al **agrupar los iguales** (ajustes de la iniciativa, pedido del desarrollador el 2026-11-28; todo
 * en positivo: marcado = se ignora). Lo ignorado no impide agrupar y el grupo se queda con lo del primero, salvo la
 * iniciativa, que se borra del grupo (se tira al cargarlo). `unmarked`: lo de las columnas sin marcar del encuentro.
 * La base del nombre siempre cuenta.
 */
export interface EncounterGroupIgnore {
	statblock: boolean;
	isPlayer: boolean;
	hidden: boolean;
	hp: boolean;
	maxHp: boolean;
	tempHp: boolean;
	initiative: boolean;
	conditions: boolean;
	used: boolean;
	unmarked: boolean;
}

/** Lo que recuerda la ventana de cargar (lo demás sale de las marcas del encuentro). */
export interface EncounterLoadSettings {
	/** Reemplazar el combate (si no, se añade). */
	replace: boolean;
	/** Al añadir, desmarcar las filas de los que ya están en el combate con el mismo nombre (p. ej. los PJ). */
	skipExisting: boolean;
}

export interface EncounterLoadOptions extends EncounterLoadSettings {
	/** Al reemplazar, restaurar la ronda y el turno guardados. */
	restoreTurn: boolean;
	/**
	 * Qué columnas guardadas se usan; sin marcar, lo de por defecto (PG medios, iniciativa tirada con el modificador
	 * del statblock, sin temporales, condiciones ni casillas, retrato recordado).
	 */
	use: EncounterColumns;
}

/**
 * Encuentro guardado (1.5, paso 7): un JSON por encuentro en `<carpeta del plugin>/encounters/`. Sirve para
 * preparar un combate y para guardar el estado de uno: todo lo que no sea nombre, statblock, PJ/Aliado y Oculto
 * es opcional (ver `Combatant.initiative` y `count`).
 */
export interface Encounter {
	name: string;
	/** Ronda y turno guardados: `currentId` es el id de uno de sus combatientes; null = sin ronda ni turno. */
	round: number;
	currentId: string | null;
	/** Columnas y ronda y turno marcados (lo desmarcado se conserva, pero no se carga por defecto). */
	marks: EncounterMarks;
	combatants: Combatant[];
	/** Las notas y los mapas enlazados, por su ruta (1.12); sin ninguno, no está. */
	links?: string[];
}

/** "overlay": caja en una esquina; si la pantalla de jugadores está vacía, se amplía para llenarla. */
export type InitiativeDisplay = "off" | "overlay" | "cards";
export type OverlayPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

// ---------- Pantalla de jugadores ----------

/** Etiquetas permanentes por tipo de elemento del mapa (marcadores: nombre; rutas: nombre o tramos). */
export interface LabelState {
	pins: boolean;
	routes: boolean;
	/** Nombre de la zona en su centro (1.3). */
	zones: boolean;
}

/** Rectángulo de un mapa en coordenadas de Leaflet (lat = y, lng = x, en píxeles de la imagen). */
export interface MapRegion {
	south: number;
	west: number;
	north: number;
	east: number;
}

export type PlayerContent =
	/** `place`: cuál de las secciones con ese título, si se repite. */
	| { kind: "note"; path: string; subpath?: string; place?: SectionPlace }
	| { kind: "image"; path: string }
	| { kind: "text"; markdown: string; sourcePath: string }
	/** Mapa (.smap): `region` es lo que deben ver los jugadores (null = el mapa entero). */
	| { kind: "map"; path: string; region: MapRegion | null }
	| null;

// ---------- Ajustes ----------

export interface StrakesSettings {
	playerBackground: string;
	playerFontSize: number;
	initiativeDisplay: InitiativeDisplay;
	/** Último modo visible (para el comando mostrar/ocultar). */
	lastInitiativeDisplay: Exclude<InitiativeDisplay, "off">;
	/** Modo Tarjetas: lado del retrato en px y separación entre tarjetas. */
	cardSize: number;
	cardGap: number;
	/** Tamaño (px) del texto de la iniciativa en la pantalla de jugadores (Lista y Tarjetas). */
	initiativeTextSize: number;
	/** Último retrato usado para cada nombre (sin el número: «Goblin 3» → «goblin»). */
	portraitMemory: Record<string, Portrait>;
	overlayPosition: OverlayPosition;
	showPlayerHp: boolean;
	/** Mostrar a los jugadores los PG de los enemigos. */
	showNpcHp: boolean;

	/**
	 * Unidad de los mapas nuevos (ajuste «Unidad de los mapas nuevos»): una de `unitOptions()`. Hasta la
	 * 1.3.1 era también la unidad en la que se mostraban todos los mapas (de ahí el nombre de la clave).
	 */
	displayUnit: string;
	/** Carpeta donde se crean los mapas nuevos. Vacío = junto a la imagen. */
	mapFolder: string;
	/** Mostrar el título de la nota encima de la vista previa de un pin. */
	pinPreviewTitle: boolean;
	/** Editor de mapas: transparencia (%) de lo que no ven los jugadores, con el mapa en su pantalla. */
	notPlayerTransparency: number;
	/** Mapas: niveles de zoom por paso de la rueda (editor e incrustados). */
	mapZoomStep: number;
	/** Editor de mapas: marco de la vista de jugadores y rectángulo de lo que ven. */
	showPlayerFrame: boolean;
	/** Mapas: color del láser (y color inicial del lápiz). */
	laserColor: string;
	/** Mapas: segundos que tardan en desvanecerse los trazos del láser. */
	laserFadeSeconds: number;
	/** Mapas: grosor (px) de los trazos del láser y el lápiz, y diámetro del punto del láser. */
	drawWidth: number;
	/** Mapas incrustados: bloqueados (sin zoom ni arrastre) y sin el botón del candado. */
	lockAllEmbeds: boolean;
	/** Mapas: transparencia (%) del relleno de todas las zonas (1.3). */
	zoneFillTransparency: number;
	/** Pantalla de jugadores: mostrar marcadores, rutas y zonas aunque estén bajo la niebla (1.3). */
	fogShowUnder: boolean;
	/**
	 * Pincel de niebla: tamaño en píxeles de la imagen (control de la barra; abarca lo mismo del mapa
	 * con cualquier zoom) y si descubre o cubre.
	 */
	fogBrushSize: number;
	fogBrushMode: "reveal" | "cover";
	/** Paso de viaje para calcular tiempos en los mapas. */
	travelPace: "slow" | "normal" | "fast";
	/** Condiciones personalizadas para el tracker de iniciativa. */
	customConditions: CustomCondition[];
	/** Icono/color cambiados por el usuario en las condiciones integradas (por id). */
	conditionOverrides: Record<string, ConditionOverride>;
	/**
	 * Armas, armaduras, maestrías y propiedades (1.7, paso 2; página «Armas y armaduras»), como las condiciones: los
	 * cambios a las integradas (por id) y las propias.
	 */
	weaponOverrides: Record<string, EquipmentOverride<Weapon>>;
	customWeapons: CustomWeapon[];
	armorOverrides: Record<string, EquipmentOverride<Armor>>;
	customArmors: CustomArmor[];
	masteryOverrides: Record<string, RuleOverride>;
	customMasteries: CustomRule[];
	propertyOverrides: Record<string, RuleOverride>;
	customProperties: CustomRule[];
	/** Lo plegado en el panel de los mapas: los tipos ("pins", "routes", "zones"), las capas ("layer:<id>") y «Sin capa» ("layer:"). */
	collapsedMapSections: string[];
	/** El panel de los mapas, abierto o cerrado, y su vista (1.12). */
	mapPanelOpen: boolean;
	mapPanelView: "layers" | "types";
	combat: CombatState;
	/**
	 * Encuentros guardados (1.5, paso 7): lo último marcado al guardar y al cargar, para la próxima vez. Al guardar:
	 * qué datos de estado se guardan, si se agrupan los iguales y si se incluyeron los PJ.
	 */
	encounterSave: EncounterSaveOptions;
	encounterLoad: EncounterLoadSettings;
	/** Duración de los avisos del plugin, en segundos (0 = hasta hacer clic; 2026-11-28). */
	noticeDuration: number;
	/** La campana del tracker, con el historial de los avisos. */
	noticeHistory: boolean;
	/** La iniciativa de un PJ con hoja al entrar en el combate (1.10, paso 13): vacía, para escribir la tirada, o tirada. */
	pcInitiative: "empty" | "roll";
	/** Qué se ignora al agrupar los iguales en un encuentro. */
	encounterGroupIgnore: EncounterGroupIgnore;
	/** Anchos (px) de las columnas de las tablas de los encuentros, arrastrando su borde; comunes a todas (2026-11-28). */
	encounterColumnWidths: Record<string, number>;

	/** Statblocks (1.4): prefijo y sufijo del nombre de sus notas («ST-Goblin»); el nombre sin ellos es el de la criatura. */
	statblockPrefix: string;
	statblockSuffix: string;
	/** Statblocks: carpeta de las notas nuevas (se crea si no existe). Vacío = la raíz de la bóveda. */
	statblockFolder: string;
	/**
	 * Personajes jugadores (1.10, paso 2): carpeta y prefijo de sus notas (el sufijo, el de los statblocks). Sin prefijo
	 * guardado, el del idioma («PJ-», «PC-»; lo pone `loadSettings`).
	 */
	pcFolder: string;
	pcPrefix: string;
	/** Objetos sintonizados de un PJ por encima de los que el formulario avisa (1.10, paso 3); 0, sin aviso. */
	attunementLimit: number;
	/** Conjuros (1.8): prefijo y sufijo del nombre de sus notas y carpeta de las nuevas, como los de los statblocks. */
	spellPrefix: string;
	spellSuffix: string;
	spellFolder: string;
	/** 1.8, paso 2: la plantilla de conjuro por defecto (por id; si ya no existe, «D&D 2024»). */
	spellTemplate: string;
	/** Tracker (1.5): en una ventana aparte, ancho del tracker (px); el resto, para el statblock del turno. */
	trackerPopoutWidth: number;
	/** Tracker (1.5): en la ventana principal, el statblock del turno en una ficha flotante (botón de su cabecera). */
	turnStatblockFloat: boolean;
	/**
	 * Columnas de cada statblock (por la ruta de su nota; 2026-11-28), que se recuerdan con el botón de columnas:
	 * en las fichas flotantes, los que no van como en su nota: en una o en dos (sin entrada, las de la nota; 1.10, paso
	 * 11c.3b); en el panel del tracker en una ventana aparte,
	 * los que van en una o dos fijas (sin entrada, las del statblock o su preset). Siguen a la nota al renombrarla.
	 */
	popoverColumns: Record<string, 1 | 2>;
	/** Altura máxima de las fichas flotantes de statblock (px; 0 = el 60 % de la ventana), arrastrando su borde inferior. */
	statblockPopoverHeight: number;
	panelColumns: Record<string, 1 | 2>;
	/** Al arrastrar una ficha flotante de enlace o de statblock, se fija (2026-11-28). */
	pinPopoverOnDrag: boolean;
	/** Tracker (1.5.1): los botones + − T detrás del campo rápido de PG (sin ellos, solo el campo). */
	hpButtons: boolean;
	/** Quitar del combate a los enemigos derrotados al pasar al siguiente turno (1.12). */
	removeDefeated: boolean;
	/** Statblocks (1.6, paso 5): id de la plantilla general («dnd5e-2024» = «D&D 2024», la de serie). */
	statblockTemplate: string;
	/** Statblocks (1.6, paso 5): las plantillas del usuario (`template.ts`), hechas en el editor de plantillas. */
	statblockTemplates: StatblockTemplate[];
	/**
	 * Statblocks (1.6, paso 7): el formulario muestra todos los campos en su sitio. Desactivado (por defecto), los que la
	 * plantilla del statblock no dibuja van a la sección plegada «No se muestran en esta plantilla».
	 */
	statblockFormShowAll: boolean;
	/**
	 * El ancho de las vistas previas del formulario de statblocks y del editor de plantillas (1.10, pedido al probar el
	 * paso 6; los botones de su barra): el de la nota, una columna a todo el ancho o todas las columnas (`previewWidth.ts`).
	 */
	statblockPreviewWidth: "note" | "full" | "columns";
	/**
	 * Formularios y editor de plantillas (1.10, paso 11c.3f): dónde está la línea entre el formulario (o el panel de la
	 * plantilla) y la vista previa, en % del ancho; `null`, a la mitad (la de por defecto). La misma en los tres.
	 */
	formSplit: number | null;
	/** El último tamaño de la ventana del formulario (1.11, paso 6b); `null`, el de la primera vez. */
	formWindow: { width: number; height: number } | null;
	/** Formularios (1.10, paso 11c.3f): al entrar en un campo, la vista previa se desplaza hasta su parte. */
	formFollowField: boolean;
	/**
	 * Formularios (1.10, paso 11c.3f): las distancias se escriben en pies, en metros o en casillas de 5 pies; la nota guarda
	 * siempre pies.
	 */
	formDistanceUnit: "feet" | "meters" | "squares";
	/** Statblocks (1.6, paso 7): las habilidades del formulario, agrupadas por característica o en orden alfabético. */
	statblockSkillOrder: "ability" | "alpha";
	/** 1.10, paso 7b: la recuperación de los usos de las notas, ya pasada al formato nuevo (`migrateNotes`). */
	recoveryMigrated: boolean;
	/** 1.10, paso 11c.3h: las introducciones de las legendarias y de guarida de las notas, ya pasadas a entradas (`migrateNotes`). */
	introMigrated: boolean;
	/** «Traducir el contenido» (1.4): desactivado, solo se traduce la interfaz; el contenido sale en inglés. */
	translateContent: boolean;
	/** Español alternativo (1.9, paso 2): solo con el comando «Alternar el español alternativo», sin ajuste visible. */
	altSpanish: boolean;
	/** Enlaces (1.9, paso 3): color de los enlaces de cada tipo y de los rotos; sin elegir, el del tema. */
	linkColors: LinkColors;
	linkBrokenColors: LinkColors;
	/**
	 * Enlaces (1.10, paso 10b; maqueta 14): el color de cada condición (el del tracker, ajustado para leerse) en sus enlaces:
	 * no (por defecto, el color de enlace), solo en los statblocks y conjuros, o en todas partes.
	 */
	conditionLinkColors: ConditionLinkColors;
	/**
	 * Plantillas (1.10, paso 11c.3d, D10): el color de cada tipo de daño, de la curación, de los PG temporales y el rojo de
	 * «Rojo y verde», ajustado en cada modo para leerse (`damageColors.ts`); sin elegir, el de serie. La plantilla solo
	 * elige el modo (sin color, rojo y verde, por tipo).
	 */
	damageColors: DamageColors;
	/** Enlaces (1.9, pasos 3 y 4): al escribir «{» en una nota se completa la marca (`{@}`). */
	linkAutocomplete: boolean;
}

export const DEFAULT_SETTINGS: StrakesSettings = {
	playerBackground: "#000000",
	playerFontSize: 22,
	initiativeDisplay: "off",
	lastInitiativeDisplay: "overlay",
	cardSize: 200,
	cardGap: 12,
	initiativeTextSize: 20,
	portraitMemory: {},
	overlayPosition: "top-right",
	showPlayerHp: true,
	showNpcHp: false,

	displayUnit: "km",
	mapFolder: "",
	pinPreviewTitle: true,
	notPlayerTransparency: 60,
	mapZoomStep: 0.5,
	showPlayerFrame: true,
	laserColor: "#ff2a2a",
	laserFadeSeconds: 3,
	drawWidth: 4,
	lockAllEmbeds: false,
	zoneFillTransparency: 50,
	fogShowUnder: false,
	fogBrushSize: 60,
	fogBrushMode: "reveal",
	collapsedMapSections: [],
	mapPanelOpen: true,
	mapPanelView: "layers",
	customConditions: [],
	conditionOverrides: {},
	weaponOverrides: {},
	customWeapons: [],
	armorOverrides: {},
	customArmors: [],
	masteryOverrides: {},
	customMasteries: [],
	propertyOverrides: {},
	customProperties: [],
	travelPace: "normal",
	combat: { combatants: [], currentId: null, round: 1 },
	encounterSave: { hp: false, maxHp: false, tempHp: false, initiative: false, conditions: false, used: false, turn: false, players: false },
	encounterLoad: { replace: false, skipExisting: true },
	noticeDuration: 5,
	noticeHistory: true,
	pcInitiative: "empty",
	encounterGroupIgnore: { statblock: false, isPlayer: false, hidden: false, hp: false, maxHp: false, tempHp: false, initiative: true, conditions: false, used: false, unmarked: true },
	encounterColumnWidths: {},
	statblockPrefix: "ST-",
	statblockSuffix: "",
	statblockFolder: "Statblocks",
	pcFolder: "Statblocks/PC",
	pcPrefix: "PC-",
	attunementLimit: 3,
	spellPrefix: "SP-",
	spellSuffix: "",
	spellFolder: "Spells",
	spellTemplate: "spell-dnd5e-2024",
	trackerPopoutWidth: 360,
	turnStatblockFloat: false,
	popoverColumns: {},
	statblockPopoverHeight: 0,
	panelColumns: {},
	pinPopoverOnDrag: false,
	hpButtons: false,
	removeDefeated: false,
	statblockTemplate: "dnd5e-2024",
	statblockTemplates: [],
	statblockFormShowAll: false,
	statblockPreviewWidth: "note",
	formSplit: null,
	formWindow: null,
	formFollowField: true,
	formDistanceUnit: "feet",
	statblockSkillOrder: "ability",
	recoveryMigrated: false,
	introMigrated: false,
	translateContent: true,
	altSpanish: false,
	linkColors: {},
	linkBrokenColors: {},
	conditionLinkColors: "",
	damageColors: {},
	linkAutocomplete: false,
};

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];

export const MAP_EXTENSION = "smap";

export const VIEW_TYPE_PLAYER = "strakes-player-screen";
export const VIEW_TYPE_INITIATIVE = "strakes-initiative";
export const VIEW_TYPE_MAP = "strakes-map";import type { StatblockTemplate } from "./statblock/template";

