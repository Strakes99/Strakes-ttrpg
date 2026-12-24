import { Menu, setIcon, type TFile } from "obsidian";
import { conditionKind, conditionValue, readCondition, Recovery, RECOVERY_DICE, RECOVERY_WORDS, RecoveryWord } from "./recovery";
import { contentLanguage, currentLanguage, T, TranslationKey, translationsOf } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { brokenSpellOptions } from "../links/linkSuggestions";
import { abilityMod, Adv, averageHp, Derived, derive, signed, signedValue } from "./compute";
import {
	ABILITIES,
	Ability,
	ARMOR_TRAINING,
	ATTACK_KINDS,
	checkId,
	CREATURE_TYPES,
	DAMAGE_TYPES,
	DEFENSE_PHRASE_IDS,
	defensePhrase,
	defensePhraseText,
	ENTRY_SECTIONS,
	HABITATS,
	HIT_DICE,
	ORIGIN_TYPES,
	USES_DISPLAYS,
	Proficiency,
	Advantage,
	Bonus,
	bonusStored,
	bonusText,
	parseBonus,
	gearValue,
	concentrationShown,
	readAttackRoll,
	readDamagePart,
	readSaveRoll,
	readStatblock,
	isStatblock,
	SENSES,
	SIZES,
	SKILLS,
	SPEEDS,
	Statblock,
	TOOLS,
	TREASURES,
	WEAPON_TRAINING,
} from "./data";
import {
	ALIGNMENT_LAW,
	ALIGNMENT_MORAL,
	AlignmentLaw,
	AlignmentMoral,
	alignmentFromInput,
	alignmentName,
	attackInTableByDefault,
	composeAlignment,
	creatureRef,
	legendaryIntro,
	parseAlignment,
	plainLinks,
	plainTags,
	spellItemFromInput,
	spellItemLabel,
	toolFromInput,
	toolName,
} from "./layout";
import { Draft } from "./notes";
import { IndexMove, removeMove } from "./uses";
import { notify } from "../ui/notify";
import { showMenu } from "../ui/menu";
import { createFormKit, display, FormSection, Host, isObj, listAt, Obj, objAt, OptionSuggest, parseIntOrUndefined, Slot, stringsAt, SuggestOption, tagRemove, tk } from "./formKit";
import { areaParts } from "./formArea";
import { allTemplates, Block, defaultTemplate, innerBlocks, templateFor } from "./template";
import { openTemplateEditor } from "./TemplateEditorView";
import { attackBonus, mod, partAverage, partDice, PhraseContext, saveDc } from "./attacks";
import { FormVis, shownBy, templateUsage } from "./formVisibility";
import { fillAttackFrom, WEAPON_IDS, weaponId } from "./weapons";
import { allArmors, allMasteries, allProperties, allWeapons, findWeapon, gearArmorClass, gearMark, markedWeapon, missingWeaponAttacks, weaponProficientIn } from "./equipment";
import { spellSuggestions } from "../links/linkResolve";

/**
 * Formulario de un statblock (1.4, §10.2; rehecho en el paso 7 de la 1.6 con la maqueta final del formulario). Cada campo
 * está ligado a una propiedad del borrador (`Draft`, las propiedades de la nota tal cual) y lo modifica al escribir;
 * `changed()` avisa a la vista, que redibuja la vista previa, guarda y actualiza los valores calculados.
 *
 * Valores calculados: el campo vacío muestra en gris (placeholder) lo que se calcula; si se escribe algo, manda lo
 * escrito. Los placeholders se recalculan con `refresh()` tras cada cambio.
 *
 * Visibilidad por campo (regla 6 de la maqueta): lo que la plantilla del statblock no dibuja (`formVisibility.ts`) deja
 * su hueco, invisible, y va a la sección plegada «No se muestran en esta plantilla», en la misma posición de su fila;
 * una fila sin nada visible desaparece. Con el ajuste «Mostrar todos los campos en el formulario», todo en su sitio.
 */


/**
 * Lo que el formulario recuerda mientras la nota siga abierta (ver `FormContext.stashed`): en una entrada, el ataque y
 * la salvación quitados con el selector; en un ataque, el último alcance y rango (al cambiar de tipo y volver); en el
 * borrador, el alineamiento a medio elegir (los dos selectores) o «Otro…», y la casilla Enjambre marcada sin tamaños.
 */
export interface Stash {
	attack?: unknown;
	save?: unknown;
	reach?: string;
	range?: string;
	law?: string;
	moral?: string;
	alignOther?: boolean;
	swarm?: boolean;
	swarmSizes?: string[];
	/** Una tarjeta abierta (los bloques de conjuros; 1.10, paso 11c.3g). */
	open?: boolean;
	/** La fila de la tabla de clases o de herramientas que acaba de salir de la fila vacía: el cursor sigue en ella. */
	focusClassLevel?: number;
	focusTool?: number;
	/** En una entrada, su «Origen» acaba de pasar a dote: el cursor va a su nombre (11c.6). */
	focusOriginFeat?: boolean;
}

export interface FormContext {
	plugin: StrakesTTRPG;
	draft: Draft;
	/** La nota del statblock (para las sugerencias de las marcas de sus cuadros de texto, 1.9, paso 5). */
	file: TFile | null;
	/** Nombre de la nota sin prefijo ni sufijo: el nombre si `name` está vacío. */
	fallbackName: string;
	/** Tras cualquier cambio de un valor. */
	changed(): void;
	/** Tras un cambio de estructura (añadir, quitar o mover una entrada): vuelve a dibujar el formulario. */
	rerender(): void;
	/** Al mover o quitar algo de la lista `list` de la nota: que lo gastado siga a su entrada. */
	remapUsed(list: string, move: IndexMove): void;
	/**
	 * Secciones que el usuario abrió o cerró al contrario de como salen por defecto (por su `target`). Es de
	 * la vista: se conserva al volver a dibujar el formulario y se vacía al abrir otra nota.
	 */
	openSections: Map<string, boolean>;
	/**
	 * Lo que se quitó de una entrada al pasarla a «Simple» (o de ataque a salvación): vuelve si se elige otra vez.
	 * Es de la vista, como `openSections`: el formulario se vuelve a construir en cada cambio de selector.
	 */
	stashed: WeakMap<object, Stash>;
}


/**
 * El alcance y el rango de la distancia de un ataque (`range`: «5», «80/320», «5, 20/60») según su tipo. En «ambos», una
 * sola parte con «/» es el rango (un alcance no lleva «/»; así guardaba la 1.5.2 un «ambos» sin alcance), como en el
 * statblock (`rangeText`).
 */
function splitDistance(range: string, kind: string): { reach?: string; rng?: string } {
	const parts = range.split(",").map((x) => x.trim()).filter(Boolean);
	if (kind === "ranged") return { rng: parts[parts.length - 1] };
	if (kind === "both") return parts.length === 1 && parts[0].includes("/") ? { rng: parts[0] } : { reach: parts[0], rng: parts[1] };
	return { reach: parts[0] };
}
/** La distancia de «ambos»: sin alcance escrito, 5 (lo de los Manuales; revisión de la 1.6, decidido por el desarrollador). */
const bothDistance = (reach: string, rng: string): string => (rng ? `${reach || "5"}, ${rng}` : reach);

/** La competencia de un ataque o de su bonificador alternativo, como la lee el statblock (`readAttackProficiency`). */
const attackProf = (v: unknown): Proficiency => (v === false || v === "false" || v === "no" ? "none" : v === "expertise" ? "expertise" : "proficient");
/** Y cómo se guarda: sin nada, competencia (lo normal en un ataque). */
const setAttackProf = (o: Obj, p: Proficiency) => (p === "proficient" ? delete o.proficient : (o.proficient = p === "none" ? false : "expertise"));
const readProf = (v: unknown): Proficiency => (v === "proficient" || v === "expertise" ? v : "none");

/** Una característica en un bonificador (1.10, paso 11c.7c): «Sab», como en las salvaciones de la hoja. */
const shortAbility = (a: Ability) => tk(`statblock.ability.${a}`);
/** La característica de una palabra de un bonificador: su id, su abreviatura o su nombre, en cualquier idioma. */
const abilityToken = (t: string): Ability | undefined => {
	const x = t.trim().toLowerCase();
	return ABILITIES.find((a) => a === x || [...translationsOf(`statblock.ability.${a}`), ...translationsOf(`sbAttack.ability.${a}`)].some((n) => n.toLowerCase() === x));
};


const CR_OPTIONS = ["0", "1/8", "1/4", "1/2", ...Array.from({ length: 30 }, (_, i) => String(i + 1))];

/** Las clases del SRD y su dado de golpe (1.10, paso 2): al elegir una en el formulario de un PJ, se pone su dado. */
const SRD_CLASSES: Record<string, (typeof HIT_DICE)[number]> = {
	barbarian: 12,
	bard: 8,
	cleric: 8,
	druid: 8,
	fighter: 10,
	monk: 8,
	paladin: 10,
	ranger: 10,
	rogue: 8,
	sorcerer: 6,
	warlock: 8,
	wizard: 6,
};


/** Dibuja el formulario en `container`. */
export function buildForm(container: HTMLElement, ctx: FormContext): void {
	const { draft, plugin } = ctx;
	const app = plugin.app;
	const settings = plugin.settings;
	const system = settings.formDistanceUnit;
	/**
	 * El borrador leído, una vez por dibujo (1.10, paso 11c.8a, L5): antes, cada ataque lo leía entero varias veces para
	 * saber si va en la tabla de armas. Se olvida al cambiar algo y al terminar la tarea en curso.
	 */
	let readMemo: Statblock | null = null;
	const readDraft = (): Statblock => {
		if (!readMemo) {
			readMemo = readStatblock(draft, ctx.fallbackName);
			queueMicrotask(() => (readMemo = null));
		}
		return readMemo;
	};
	// Las piezas, compartidas con el formulario de conjuros (1.8, paso 5; `formKit.ts`).
	const kit = createFormKit<[Statblock, Derived]>({
		app,
		container,
		changed: () => {
			readMemo = null;
			ctx.changed();
		},
		rerender: () => {
			readMemo = null;
			ctx.rerender();
		},
		openSections: ctx.openSections,
		remapUsed: (list, move) => ctx.remapUsed(list, move),
		compute: () => {
			const sb = readStatblock(draft, ctx.fallbackName);
			// Con el equipo, la desventaja en Sigilo de la armadura (paso 11c.7c).
			return [sb, derive(sb, true, settings)];
		},
		linkName: true,
		links: { plugin, file: () => ctx.file, draft: () => draft, creature: () => creatureRef(readStatblock(draft, ctx.fallbackName)) },
	});
	// Las normas de la maqueta de formularios V2 (1.10, paso 11c.3g), como el de conjuros.
	container.addClass("is-v2");
	const { refreshers, peers, changed, rerender, mark, input, textarea, check, boolCheck, select, keySelect, intField, tags, suggestField, cardButtons, addButton, iconButton, iconRemove, field, group, row, distanceField, growText, damageTable } = kit;

	/** Personaje jugador (1.10, paso 2). */
	const pc = draft.pc === true;
	// Lo que muestra la plantilla del statblock.
	const formTemplate = templateFor(settings, typeof draft.layout === "string" ? draft.layout : undefined);
	const usage = templateUsage(formTemplate);
	/**
	 * ¿Tiene la plantilla una tabla de armas con «Ataques» (1.10, paso 11c.7a)? Sin ella, «En la tabla de armas» y
	 * «Propiedades» no hacen nada y no salen (S6; lo escrito se conserva).
	 */
	const tableShowsAttacks = (function has(blocks: readonly Block[]): boolean {
		return blocks.some((b) => (b.type === "weaponTable" && b.attacks !== false) || has(innerBlocks(b)));
	})(formTemplate.blocks);
	/**
	 * ¿Pone la plantilla la concentración en alguna tabla (paso 11c.7c)? Sin ella, la casilla «Mostrar» no haría nada y no
	 * sale (como «En la tabla de armas»).
	 */
	const tableShowsConcentration = (function has(blocks: readonly Block[]): boolean {
		return blocks.some((b) => (b.type === "property" && b.field === "saves" && b.all === true && b.concentration === true) || (b.type === "abilitySkills" && b.concentration === true) || has(innerBlocks(b)));
	})(formTemplate.blocks);
	const showAll = settings.statblockFormShowAll;
	const stash = (o: object): Stash => {
		let s = ctx.stashed.get(o);
		if (!s) ctx.stashed.set(o, (s = {}));
		return s;
	};

	// ------------------------------------------------------------ piezas

	const abilityList = (empty?: string): [string, string][] => [...(empty !== undefined ? ([["", empty]] as [string, string][]) : []), ...ABILITIES.map((a): [string, string] => [a, tk(`sbAttack.ability.${a}`)])];

	/**
	 * Competencia y pericia (regla 5 de la maqueta): dos casillas, la segunda implica la primera. `second`, dónde va la
	 * segunda si no va junto a la primera (su columna de una tabla). Devuelve las dos.
	 */
	const profChecks = (parent: HTMLElement, get: () => Proficiency, set: (p: Proficiency) => void, second?: HTMLElement): [HTMLInputElement, HTMLInputElement] => {
		const box = (host: HTMLElement, title: string) => {
			// Un solo texto al pasar el ratón, el de Obsidian (G12, paso 11c.8d; antes también el nativo, `title`), en la casilla:
			// así es también su nombre para los lectores de pantalla.
			const l = host.createEl("label", { cls: "strakes-sb-check" });
			return l.createEl("input", { type: "checkbox", attr: { "aria-label": title } });
		};
		const c = box(parent, T("sbForm.proficient"));
		const p = box(second ?? parent, T("sbForm.expertise"));
		const sync = () => {
			const v = get();
			c.checked = v !== "none";
			p.checked = v === "expertise";
		};
		sync();
		c.addEventListener("change", () => {
			set(c.checked ? "proficient" : "none");
			sync();
			changed();
		});
		p.addEventListener("change", () => {
			set(p.checked ? "expertise" : "proficient");
			sync();
			changed();
		});
		return [c, p];
	};

	/**
	 * Un bonificador (1.10, paso 11c.7c; maqueta del 11c.7, §4): números y características abreviadas («Sab + 1»), que se
	 * guardan por su id («wis + 1»; sin características, un número). Mal escrito, en rojo y sin guardar. `general`: el que
	 * toma vacío (en gris), de lo calculado.
	 */
	const bonusInput = (parent: HTMLElement, obj: Obj, key: string, general?: (sb: Statblock) => Bonus | undefined): HTMLInputElement => {
		const el = parent.createEl("input", { type: "text", cls: "strakes-sb-input is-tiny" });
		const now = parseBonus(obj[key]);
		el.value = now ? bonusText(now, shortAbility) : display(obj[key]);
		el.addEventListener("input", () => {
			el.removeClass("is-invalid");
			const text = el.value.trim();
			const b = text ? parseBonus(text, abilityToken) : undefined;
			if (!text) delete obj[key];
			else if (!b) {
				el.addClass("is-invalid");
				delete obj[key];
			} else obj[key] = bonusStored(b);
			changed();
		});
		if (general)
			refreshers.push((sb) => {
				const g = general(sb);
				el.placeholder = g ? bonusText(g, shortAbility) : "";
			});
		return el;
	};

	/**
	 * Ventaja (1.10, paso 11c.7c, J5): «—», «V» o «D», con el nombre entero al pasar el ratón; solo lo permanente. `inherited`:
	 * la que viene de otra cosa (la armadura en Sigilo, Constitución en la concentración), en gris; entonces «—» la quita
	 * (`none`).
	 */
	const advSelect = (parent: HTMLElement, obj: Obj, key: string, inherited?: (sb: Statblock, d: Derived) => Adv | undefined): HTMLSelectElement => {
		const el = parent.createEl("select", { cls: "dropdown strakes-sb-select strakes-f-adv" });
		const letter = (a: Adv) => tk(`statblock.advShort.${a}`);
		const blank = el.createEl("option", { value: "", text: "—" });
		const none = el.createEl("option", { value: "none", text: "—" });
		for (const a of ["advantage", "disadvantage"] as const) el.createEl("option", { value: a, text: letter(a) });
		const v = obj[key];
		el.value = v === "advantage" || v === "disadvantage" || v === "none" ? v : "";
		let from: Adv | undefined;
		const show = () => {
			blank.text = from ? letter(from) : "—";
			none.hidden = !from;
			if (!from && el.value === "none") el.value = "";
			el.toggleClass("is-inherited", !!from && el.value === "");
			const shown = el.value === "" ? from : el.value === "none" ? undefined : (el.value as Adv);
			el.setAttr("aria-label", shown ? T(`sbForm.advantageName.${shown}` as TranslationKey) : T("sbForm.advantageName.none"));
		};
		el.addEventListener("change", () => {
			if (el.value) obj[key] = el.value as Advantage;
			else delete obj[key];
			show();
			changed();
		});
		show();
		if (inherited)
			refreshers.push((sb, d) => {
				from = inherited(sb, d);
				show();
			});
		return el;
	};

	/**
	 * El nombre de una columna que se abrevia si no cabe (regla 4 de «Nombres»): «Competencia» o «C». Cuál se ve lo decide
	 * el ancho de su tabla (CSS).
	 */
	const fitLabel = (parent: HTMLElement, long: string, short: string, cls = "") => {
		const l = parent.createDiv(`strakes-f-label strakes-f-fit ${cls}`.trim());
		l.createSpan({ cls: "is-long", text: long });
		l.createSpan({ cls: "is-short", text: short });
		return l;
	};

	/** Un campo cuyo nombre se abrevia si no cabe, con los demás de su fila a la vez (Q2, paso 11c.8d; S22). */
	const fitField = (parent: HTMLElement, long: string, short: string, cls = ""): HTMLElement => {
		const f = parent.createDiv(`strakes-f-field ${cls}`.trim());
		fitLabel(f, long, short);
		return f.createDiv("strakes-f-control");
	};

	/** Una fila de un solo hueco, a todo el ancho. */
	const one = (h: Host<FormVis>, vis: FormVis, target: string | undefined, build: (el: HTMLElement) => void) => h.line([{ vis, target, cls: "is-grow", build }]);

	/** Los textos de una propiedad (un texto o una lista de textos). */
	const textsOf = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x.trim() !== "");
	/**
	 * Lo que ya se usa en las demás notas de statblock (regla 2: subtipos, idiomas, otras velocidades, otros sentidos,
	 * subclase y fuente), para sugerirlo. Se lee la primera vez que hace falta.
	 */
	const usedElsewhere = (read: (fm: Obj) => string[]) => {
		let found: SuggestOption[] | undefined;
		return () => {
			if (!found) {
				const seen = new Map<string, string>();
				for (const file of app.vault.getMarkdownFiles()) {
					if (file === ctx.file) continue;
					const fm: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
					if (!isStatblock(fm)) continue;
					for (const x of read(fm as Obj)) if (!seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
				}
				found = [...seen.values()].sort((a, b) => a.localeCompare(b)).map((x) => ({ value: x, label: x }));
			}
			return found;
		};
	};

	/**
	 * Listas de conjuros: lo escrito se guarda con su marca de conjuro y la nota fuera, y se ve sin marcas. Sugiere los
	 * conjuros de la bóveda, con su nivel (1.8, paso 6; maqueta final de conjuros, 8) y, detrás, los «Sin crear» (1.9, paso 5:
	 * los escritos en alguna marca que no llevan a nada; el índice se empieza a hacer aquí, para tenerlo al escribir).
	 */
	void plugin.tagIndex.all();
	const spellTags = () => ({
		toValue: spellItemFromInput,
		label: spellItemLabel,
		suggest: () => [...spellSuggestions(plugin.spells.notes(), T("spellForm.cantrip")), ...brokenSpellOptions(plugin)],
	});

	/** Las condiciones de la recuperación (1.10, paso 7b; maqueta 11.4), en el orden del menú «Añadir». */
	const RECOVERY_OPTIONS: (RecoveryWord | number)[] = [...RECOVERY_WORDS, ...RECOVERY_DICE];
	const recoveryLabel = (v: string | number): string =>
		typeof v === "number" ? (v >= 6 ? T("sbForm.recoveryOpt.dice6") : T("sbForm.recoveryOpt.dice", { n: v })) : T(`sbForm.recoveryOpt.${v.replace(/_(\w)/, (_m, c: string) => c.toUpperCase())}` as TranslationKey);
	/** El icono de cada condición en el menú «Añadir» (G4 del 11d, 11c.8d; O4): los descansos, con todas sus variantes. */
	const recoveryIcon = (v: string | number): string =>
		typeof v === "number" ? "dice-6" : v === "day" ? "sun" : v === "round" ? "timer" : v === "will" ? "infinity" : v.startsWith("short") ? "coffee" : "bed";
	const USES_VIEWS: [string, string][] = [["", T("sbForm.usesDisplayTemplate")], ...USES_DISPLAYS.map((d): [string, string] => [d, T(`sbForm.usesDisplay${d === "boxes" ? "Boxes" : "Counter"}`)])];
	/** Plegable o no (1.9.3), en las entradas y en los bloques de conjuros. */
	const FOLDS: [string, string][] = [
		["", T("sbForm.foldSection")],
		["never", T("sbForm.foldNo")],
		["closed", T("sbForm.foldClosed")],
		["open", T("sbForm.foldOpen")],
	];

	/**
	 * La fila de usos (regla 4 de la maqueta V2), idéntica en todas partes, con el nombre de cada campo encima:
	 * `Usos   En guarida   Recuperación [×] {Añadir}   Mostrar como   Plegable`.
	 *  - «En guarida», solo con `lair` (la casilla «Guarida» de Desafío; lo escrito se conserva);
	 *  - en las listas de conjuros, «Cada uno» detrás de los usos y «A voluntad» entre las condiciones (`will`: va sola y
	 *    desactiva los usos y «Cada uno», que se quedan en su sitio); en los niveles, «Espacios» (`key: slots`);
	 *  - «Añadir» abre un menú con las condiciones que no chocan con las puestas (un periodo o descanso de cada tipo y una
	 *    recarga de dado; F7);
	 *  - `lead`, delante (el nivel); `end`, al final (subir, bajar y eliminar).
	 */
	const usesRow = (
		parent: HTMLElement,
		obj: Obj,
		o: {
			key?: "uses" | "slots";
			lair?: boolean;
			each?: boolean;
			will?: boolean;
			/** «Mostrar como» (1.10, paso 7; maqueta 5.3): según la plantilla, casillas o contador. */
			display?: boolean;
			/** «Plegable» (en las entradas y los bloques de conjuros). */
			fold?: boolean;
			lead?: (r: HTMLElement) => void;
			end?: (r: HTMLElement) => void;
			/** Sin usos, recuperación ni «Mostrar como» (los trucos, paso 11c.7e; maqueta del 11c.7, §8): solo `lead` y `end`. */
			bare?: boolean;
		},
	): HTMLElement => {
		const r = row(parent, "strakes-f-uses");
		o.lead?.(r);
		if (o.bare) {
			o.end?.(r);
			return r;
		}
		const uses = input(field(r, o.key === "slots" ? T("sbForm.slots") : T("sbForm.uses")), obj, o.key ?? "uses", { kind: "int", cls: "is-tiny" });
		if (o.lair) input(field(r, T("sbForm.usesLair")), obj, "uses_lair", { kind: "int", cls: "is-tiny" });
		const each = o.each ? boolCheck(r, T("sbForm.each"), obj, "each") : undefined;
		const { will, kinds } = recoveryChips(field(r, T("sbForm.recovery"), "is-grow strakes-f-recovery"), obj, o.will === true);
		// «A voluntad»: sin usos ni «cada uno» (desactivados en su sitio; lo escrito se conserva). Una lista sin usos tiene uno
		// (lo que dibuja el statblock), salvo con solo recarga de dado.
		uses.disabled = will;
		if (each) each.disabled = will;
		const onlyDice = kinds.size === 1 && kinds.has("dice");
		if (o.each) uses.placeholder = will || onlyDice ? "" : "1";
		if (o.display) usesDisplay(field(r, T("sbForm.usesDisplay")), obj);
		if (o.fold) keySelect(field(r, T("sbForm.collapsible")), obj, "collapsible", FOLDS);
		o.end?.(r);
		return r;
	};
	/** «Mostrar como» de una fila de usos: según la plantilla, casillas o contador. */
	const usesDisplay = (parent: HTMLElement, obj: Obj) => select(parent, USES_VIEWS, () => display(obj.uses_display), (x) => (x ? (obj.uses_display = x) : delete obj.uses_display));

	/**
	 * La recuperación de una fila de usos (en su campo): cada condición, con su ×, y «Añadir», que abre un menú con las que
	 * no chocan con las puestas (un periodo o descanso de cada tipo y una recarga de dado; F7). `will`: también «A
	 * voluntad» (las listas de conjuros). Devuelve si es «A voluntad» y los tipos puestos.
	 */
	const recoveryChips = (rec: HTMLElement, obj: Obj, withWill: boolean): { will: boolean; kinds: Set<string> } => {
		const raw = (): unknown[] => (Array.isArray(obj.recovery) ? obj.recovery : obj.recovery === undefined || obj.recovery === null || obj.recovery === "" ? [] : [obj.recovery]);
		const isWill = (x: unknown) => typeof x === "string" && x.trim().toLowerCase() === "will";
		const will = raw().some(isWill);
		raw().forEach((x, i) => {
			const c = readCondition(x);
			const chip = rec.createSpan("strakes-sb-tag");
			chip.createSpan({ text: isWill(x) ? recoveryLabel("will") : c ? recoveryLabel(conditionValue(c)) : display(x) });
			tagRemove(chip, () => {
				const rest = raw().filter((_y, j) => j !== i);
				if (rest.length) obj.recovery = rest;
				else delete obj.recovery;
				changed();
				rerender();
			});
		});
		const kinds = new Set(raw().map((x) => readCondition(x)).filter((c): c is Recovery => !!c).map(conditionKind));
		const options: (string | number)[] = will ? [] : RECOVERY_OPTIONS.filter((v) => !kinds.has(conditionKind(readCondition(v) as Recovery)));
		if (withWill && !raw().length) options.unshift("will");
		if (options.length) {
			const add = rec.createEl("button", { cls: "strakes-sb-add", text: T("sbForm.recoveryAdd"), attr: { "aria-label": T("sbForm.recoveryAddLabel") } });
			add.addEventListener("click", (ev) => {
				ev.preventDefault();
				const menu = new Menu();
				for (const v of options)
					menu.addItem((it) =>
						it
							.setTitle(recoveryLabel(v))
							.setIcon(recoveryIcon(v))
							.onClick(() => {
								obj.recovery = v === "will" ? ["will"] : [...raw(), v];
								changed();
								rerender();
							}),
					);
				// Bajo el botón con el teclado, como los menús del editor (G4 del 11d, 11c.8d).
				showMenu(menu, ev);
			});
		}
		return { will, kinds };
	};

	/**
	 * Una tarjeta que se pliega (los bloques de conjuros; las entradas, en el 11c.3h): abierta, su nombre en un campo;
	 * plegada, su nombre y un resumen en una línea. Se abre plegada, salvo la que se acaba de añadir (`stash(obj).open`) y la
	 * que se elige en la vista previa (la vista la abre con el evento `strakes-unfold`). Lo de dentro se dibuja siempre
	 * (oculto si está plegada), para que la vista previa encuentre sus campos. Devuelve dónde va lo de dentro.
	 */
	const foldCard = (
		parent: HTMLElement,
		obj: Obj,
		target: string,
		o: { name: (el: HTMLElement) => void; title: () => string; summary?: (sb: Statblock, d: Derived) => string; buttons: (el: HTMLElement) => void },
	): HTMLElement => {
		const st = stash(obj);
		const card = mark(parent.createDiv("strakes-sb-card strakes-f-card"), target);
		const head = card.createDiv("strakes-f-card-head");
		// El triángulo de plegar de Obsidian, como los demás plegables (G11, paso 11c.8d; B4, O10): antes, flechas, y
		// `chevron-right` es «Siguiente turno» en el tracker. Plegada, gira (CSS, `.is-folded`).
		const toggle = head.createEl("button", { cls: "clickable-icon collapse-icon strakes-f-fold" });
		setIcon(toggle, "right-triangle");
		o.name(head.createDiv("strakes-f-card-name"));
		const folded = head.createDiv("strakes-f-card-folded");
		const title = folded.createSpan("strakes-f-card-title");
		const summary = folded.createSpan("strakes-f-card-summary");
		refreshers.push((sb, d) => {
			title.setText(o.title());
			summary.setText(o.summary?.(sb, d) ?? "");
		});
		o.buttons(head);
		const body = card.createDiv("strakes-f-card-body");
		const apply = () => {
			const open = st.open === true;
			card.toggleClass("is-folded", !open);
			toggle.setAttr("aria-label", T(open ? "sbForm.fold" : "sbForm.unfold"));
			toggle.setAttr("aria-expanded", String(open));
		};
		const set = (open: boolean) => {
			st.open = open;
			apply();
		};
		toggle.addEventListener("click", (e) => {
			e.preventDefault();
			set(st.open !== true);
		});
		folded.addEventListener("click", () => set(true));
		card.addEventListener("strakes-unfold", () => set(true));
		apply();
		return body;
	};

	/**
	 * El origen de una entrada de un PJ (1.10, paso 6; maqueta 5.1): ninguno, clase, subclase, especie, trasfondo o dote.
	 * Con clase y más de una clase en la nota, cuál; con subclase y más de una subclase, cuál (por su nombre: puede
	 * haber dos veces la misma clase o una subclase sin clase); con dote, su nombre.
	 */
	const ORIGINS: [string, string][] = [["", "—"], ...ORIGIN_TYPES.map((t): [string, string] => [t, T(`sbForm.origin.${t}`)])];
	/**
	 * Maqueta de formularios V2 («Entradas»): Origen y, con clase, subclase o dote, un segundo campo con ese nombre que ocupa
	 * lo que queda de la fila (un nombre largo se corta con «…» y se lee entero al pasar el ratón). Los dos juntos: si no
	 * caben (unos 120 px para el segundo), bajan a la fila siguiente.
	 */
	const originFields = (parent: HTMLElement, e: Obj) => {
		const r = parent.createDiv("strakes-f-row strakes-f-origin");
		const origin = isObj(e.origin) ? e.origin : undefined;
		const type = typeof origin?.type === "string" ? origin.type : "";
		select(field(r, T("sbForm.origin")), ORIGINS, () => type, (v) => {
			if (!v) {
				delete e.origin;
				return;
			}
			// Lo de cada tipo se queda solo si sirve al nuevo.
			const keep = ({ class: "class", subclass: "subclass", feat: "name" } as Record<string, string>)[v];
			const value = keep ? origin?.[keep] : undefined;
			e.origin = { type: v, ...(keep && typeof value === "string" ? { [keep]: value } : {}) };
			if (v === "feat") stash(e).focusOriginFeat = true;
		}).addEventListener("change", rerender);
		if (!origin) return;
		if (type === "class" || type === "subclass") {
			const key = type;
			// Las de la nota, sin repetir y sin crear la lista si no la hay (`listAt` la crearía).
			const raw: unknown[] = Array.isArray(draft.classes) ? draft.classes : [draft.classes];
			const names = [
				...new Set(
					raw
						.filter(isObj)
						.map((c) => display(c[key]).trim())
						.filter(Boolean),
				),
			];
			const now = display(origin[key]);
			if (now && !names.includes(now)) names.push(now);
			// Sin clases (o subclases) en la nota, no sale, sin línea que lo explique (G8, paso 11c.8d; recargaría el formulario):
			// la hoja dice entonces «Clase» o «Subclase».
			if (!names.length) return;
			const second = field(r, T(`sbForm.origin.${key}`), "is-grow");
			const el = select(second, names.map((c): [string, string] => [c, c]), () => now || names[0], (v) => (origin[key] = v));
			const tip = () => el.setAttr("title", el.selectedOptions[0]?.text ?? "");
			tip();
			el.addEventListener("change", tip);
		}
		if (type === "feat") {
			const name = input(field(r, T("sbForm.origin.feat"), "is-grow"), origin, "name", { cls: "is-wide" });
			const st = stash(e);
			if (st.focusOriginFeat) {
				delete st.focusOriginFeat;
				window.setTimeout(() => name.focus({ preventScroll: true }));
			}
		}
	};

	// ------------------------------------------------------------ General

	const sizeLabel = (x: string) => ((SIZES as readonly string[]).includes(x.toLowerCase()) ? tk(`statblock.size.${x.toLowerCase()}`) : x);
	const sizeOptions = () => SIZES.map((s) => ({ value: s, label: tk(`statblock.size.${s}`) }));
	const typeLabel = (x: string) => ((CREATURE_TYPES as readonly string[]).includes(x.toLowerCase()) ? tk(`statblock.type.${x.toLowerCase()}`) : x);
	const gender = (sb: Statblock) => (sb.type.length && sb.type.every((t) => tk(`statblock.type.${t.toLowerCase()}.gender`) === "f") ? "f" : "m");

	/**
	 * Alineamiento (maqueta final): dos selectores (eje legal y eje moral) y lo que se escribirá. «Sin alineamiento» y
	 * «—» desactivan el segundo; «Otro…» los cambia por un campo de texto. Lo elegido a medias se recuerda (`Stash`).
	 */
	const alignmentEditor = (el: HTMLElement) => {
		const c = field(el, T("sbForm.alignment"), "is-grow");
		const st = stash(draft);
		const saved = typeof draft.alignment === "string" ? draft.alignment : "";
		const parsed = parseAlignment(saved);
		const other = st.alignOther ?? (saved.trim() !== "" && !parsed);
		let law = other ? "__other" : (parsed?.law ?? st.law ?? "");
		let moral: string = parsed?.moral ?? st.moral ?? "";
		const apply = () => {
			st.law = law;
			st.moral = moral;
			const v = composeAlignment((law || undefined) as AlignmentLaw | undefined, (moral || undefined) as AlignmentMoral | undefined);
			if (v) draft.alignment = v;
			else delete draft.alignment;
		};
		const lawOptions: [string, string][] = [["", "—"], ...ALIGNMENT_LAW.map((id): [string, string] => [id, tk(`sbForm.alignLaw.${id}`)]), ["__other", T("sbForm.other")]];
		const lawSel = select(c, lawOptions, () => law, (v) => {
			const toggled = (v === "__other") !== (law === "__other");
			law = v;
			st.alignOther = v === "__other";
			if (v !== "__other") apply();
			if (toggled) window.setTimeout(rerender);
		});
		if (law === "__other") {
			const text = c.createEl("input", { type: "text", cls: "strakes-sb-input is-wide" });
			const sb = readStatblock(draft, ctx.fallbackName);
			text.value = saved ? alignmentName(saved, gender(sb)) : "";
			text.addEventListener("input", () => {
				const v = alignmentFromInput(text.value);
				if (v) draft.alignment = v;
				else delete draft.alignment;
				changed();
			});
			return;
		}
		const moralSel = select(c, [["", "—"], ...ALIGNMENT_MORAL.map((id): [string, string] => [id, tk(`sbForm.alignMoral.${id}`)])], () => moral, (v) => {
			moral = v;
			apply();
		});
		const syncMoral = () => (moralSel.disabled = !law || law === "unaligned");
		lawSel.addEventListener("change", syncMoral);
		syncMoral();
		const preview = c.createSpan("strakes-sb-hint strakes-sb-alignment-preview");
		refreshers.push((sb) => preview.setText(sb.alignment ? `→ ${alignmentName(sb.alignment, gender(sb))}` : ""));
	};

	const general = (h: Host<FormVis>) => {
		one(h, "always", "name", (el) => void input(field(el, T("sbForm.name"), "is-grow"), draft, "name", { placeholder: ctx.fallbackName, cls: "is-wide" }));
		h.line([
			{
				vis: "always",
				cls: "is-grow",
				build: (el) => void input(field(el, T("sbForm.shortName"), "is-grow"), draft, "short_name", { computed: (sb) => creatureRef({ ...sb, short_name: "" }), cls: "is-wide" }),
			},
			{
				vis: "always",
				build: (el) => {
					boolCheck(el, T("sbForm.named"), draft, "named");
					el.setAttr("title", T("sbForm.namedHint"));
				},
			},
		]);
		// Un PJ (1.10, paso 2): especie y trasfondo, en texto libre.
		if (pc)
			h.line([
				{ vis: "always", target: "species", cls: "is-grow", build: (el) => void input(field(el, T("sbForm.species"), "is-grow"), draft, "species", { cls: "is-wide" }) },
				{ vis: "always", target: "background", cls: "is-grow", build: (el) => void input(field(el, T("sbForm.background"), "is-grow"), draft, "background", { cls: "is-wide" }) },
			]);
		// Lo que forma la línea de tipo del statblock: un clic en ella resalta el grupo entero (sin poner el cursor en ninguno).
		h.group(
			"subtitle",
			() => {
				h.line([
					{ vis: "size", target: "size", cls: "is-grow", build: (el) => void tags(field(el, T("sbForm.size"), "is-grow"), draft, "size", { label: sizeLabel, suggest: sizeOptions, strict: true }) },
					{
						vis: "type",
						target: "type",
						cls: "is-grow",
						build: (el) => void tags(field(el, T("sbForm.type"), "is-grow"), draft, "type", { label: typeLabel, suggest: () => CREATURE_TYPES.map((t) => ({ value: t, label: tk(`statblock.type.${t}`) })) }),
					},
					{ vis: "subtype", cls: "is-grow", build: (el) => void tags(field(el, T("sbForm.subtype"), "is-grow"), draft, "subtype", { suggest: usedElsewhere((fm) => textsOf(fm.subtype)) }) },
				]);
				h.line([{ vis: "alignment", target: "alignment", cls: "is-grow", build: alignmentEditor }]);
			},
			true,
		);
		// Enjambre: la casilla muestra el tamaño de sus criaturas. Al desmarcarla se quita de la nota (nada más dice si es un
		// enjambre) y se recuerda mientras el formulario esté abierto (1.10, paso 11c.3a). Es de la línea de tipo, pero va
		// fuera del grupo para compartir la fila con la marca de PJ (pegada a la derecha; pedido al probar el 11c.3g): un clic
		// en la línea de tipo la resalta igual (`data-sb-flash-with`), sin resaltar la marca de PJ.
		const st = stash(draft);
		const swarmOn = st.swarm ?? stringsAt(draft, "swarm_creature_size").length > 0;
		h.line([
			{
				vis: "type",
				cls: "is-grow",
				build: (el) => {
					el.setAttr("data-sb-flash-with", "subtitle");
					check(
						el,
						T("sbForm.swarm"),
						() => swarmOn,
						(v) => {
							st.swarm = v;
							if (v) {
								if (st.swarmSizes?.length) draft.swarm_creature_size = [...st.swarmSizes];
							} else {
								st.swarmSizes = [...stringsAt(draft, "swarm_creature_size")];
								delete draft.swarm_creature_size;
							}
						},
						rerender,
					);
					if (!swarmOn) return;
					const box = el.createDiv("strakes-sb-slot is-grow");
					tags(field(box, T("sbForm.swarmCreatureSize"), "is-grow"), draft, "swarm_creature_size", { label: sizeLabel, suggest: sizeOptions, strict: true });
					const warn = box.createDiv({ cls: "strakes-sb-warning" });
					refreshers.push((sb) => {
						const idx = (s: string) => (SIZES as readonly string[]).indexOf(s);
						const swarm = Math.min(...sb.size.map(idx));
						const bad = sb.size.length > 0 && sb.swarm_creature_size.some((s) => idx(s) >= swarm);
						warn.setText(bad ? T("sbForm.swarmWarning") : "");
						warn.toggleClass("is-hidden", !bad);
					});
				},
			},
			// Marca de PJ (1.10, paso 2): cambia las secciones del formulario; lo escrito en las otras se conserva en la nota.
			{ vis: "always", target: "pc", cls: "is-end", build: (el) => void boolCheck(el, T("sbForm.pc"), draft, "pc", rerender) },
		]);
	};

	// ------------------------------------------------------------ Clases (PJ)

	/**
	 * Clase (sugiere las del SRD y pone su dado), nivel, subclase y dado de golpe, en una tabla con los nombres una vez, arriba.
	 * Termina en una fila vacía (regla 3): al elegir una clase o salir del campo con algo escrito, pasa a la nota y sale otra
	 * debajo. Mientras está vacía, el resto de su fila está desactivado; no se guarda y no tiene ×.
	 */
	const classesEditor = (el: HTMLElement) => {
		const list = listAt(draft, "classes");
		const grid = el.createDiv("strakes-f-table strakes-f-classes");
		grid.setCssProps({ "--strakes-f-columns": "minmax(7em, 1fr) 3.5em minmax(7em, 1fr) minmax(4.5em, 6em) var(--input-height)" });
		for (const k of ["sbForm.class", "sbForm.classLevel", "sbForm.subclass", "sbForm.hitDie"] as const) grid.createDiv({ cls: "strakes-f-label", text: T(k) });
		grid.createDiv();
		const subclasses = usedElsewhere((fm) => (Array.isArray(fm.classes) ? fm.classes : [fm.classes]).filter(isObj).flatMap((c) => textsOf(c.subclass)));
		const st = stash(draft);
		const classRow = (c: Obj, i: number) => {
			const blank = i === list.length;
			const name = input(grid, c, "class", {});
			const level = intField(grid, c, "level");
			const sub = suggestField(grid, c, "subclass", subclasses, "");
			const die = select(grid, [["", "—"], ...HIT_DICE.map((d): [string, string] => [String(d), `d${d}`])], () => display(c.hit_die), (v) => (v ? (c.hit_die = Number(v)) : delete c.hit_die));
			let committed = false;
			const commit = () => {
				if (committed || !display(c.class).trim()) return;
				committed = true;
				list.push(c);
				st.focusClassLevel = i;
				changed();
				rerender();
			};
			new OptionSuggest(
				app,
				name,
				() => Object.keys(SRD_CLASSES).map((id) => ({ value: id, label: tk(`sbForm.className.${id}`) })),
				(id, label) => {
					c.class = label;
					name.value = label;
					c.hit_die = SRD_CLASSES[id];
					die.value = String(SRD_CLASSES[id]);
					if (blank) commit();
					else changed();
				},
			);
			if (!blank) {
				// Las casillas de dados de golpe de las clases de detrás siguen a la suya (1.10, paso 4).
				iconRemove(grid, () => {
					list.splice(i, 1);
					ctx.remapUsed("hit_dice", removeMove(i));
				});
				if (st.focusClassLevel === i) {
					delete st.focusClassLevel;
					window.setTimeout(() => level.focus());
				}
				return;
			}
			for (const x of [level, sub, die]) x.disabled = true;
			grid.createDiv();
			// Después de elegir una sugerencia con el ratón, que ya la pasó a la nota.
			name.addEventListener("blur", () => window.setTimeout(commit, 200));
		};
		list.forEach(classRow);
		classRow({}, list.length);
	};

	const classes = (h: Host<FormVis>) => {
		one(h, "always", "classes", classesEditor);
		h.line([
			{
				vis: "challenge",
				target: "challenge",
				build: (el) => void input(field(el, T("sbForm.totalLevel")), draft, "cr", { cls: "is-tiny", computed: (_s, d) => (d.level !== undefined ? display(d.level) : "") }),
			},
			{
				vis: "pb",
				target: "pb",
				build: (el) => void input(field(el, tk("statblock.pb")), draft, "pb", { kind: "numOrText", cls: "is-tiny", computed: (_s, d) => (d.pb !== undefined ? signedValue(d.pb) : "") }),
			},
			{ vis: "challenge", target: "xp", build: (el) => void input(field(el, T("sbForm.experience")), draft, "xp", { kind: "numOrText", cls: "is-short" }) },
		]);
	};

	// ------------------------------------------------------------ Desafío

	const challenge = (h: Host<FormVis>) => {
		h.line([
			{
				vis: "challenge",
				target: "challenge",
				build: (el) => {
					const crInput = input(field(el, tk("statblock.cr")), draft, "cr", { cls: "is-tiny" });
					new OptionSuggest(app, crInput, () => CR_OPTIONS.map((c) => ({ value: c, label: c })), (v) => {
						draft.cr = v;
						for (const other of peers.get(draft)?.get("cr") ?? []) other.value = v;
						changed();
					});
				},
			},
			{
				vis: "pb",
				target: "pb",
				build: (el) => void input(field(el, tk("statblock.pb")), draft, "pb", { kind: "numOrText", cls: "is-tiny", computed: (_s, d) => (d.pb !== undefined ? signedValue(d.pb) : "") }),
			},
			{
				vis: "challenge",
				target: "xp",
				build: (el) => void input(field(el, tk("statblock.xp")), draft, "xp", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.xp !== undefined ? display(d.xp) : "") }),
			},
			{ vis: "challenge", build: (el) => void boolCheck(el, T("sbForm.lair"), draft, "lair", rerender) },
			// «PX en guarida», solo con Guarida: es el último de la fila, así que no mueve nada.
			...(draft.lair === true
				? [
						{
							vis: "challenge" as const,
							build: (el: HTMLElement) =>
								void input(field(el, T("sbForm.xpLair")), draft, "xp_lair", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.xpLair !== undefined ? display(d.xpLair) : "") }),
						},
					]
				: []),
		]);
	};

	// ------------------------------------------------------------ Combate

	const combat = (h: Host<FormVis>) => {
		// CA, Armadura, Sin armadura y Sin escudo, en una fila. 1.7, paso 4 (maqueta 3.1): vacías, la CA y la armadura salen de
		// las del equipo, en gris; con la CA escrita, la armadura no se calcula. 1.10, paso 3: con la «Defensa sin armadura», la
		// armadura calculada la nombra (con los escudos detrás).
		h.line([
			{ vis: "ac", target: "ac", build: (el) => void input(field(el, tk("statblock.ac")), draft, "ac", { kind: "numOrText", cls: "is-tiny", computed: (sb) => String(gearArmorClass(sb, settings).ac ?? "") }) },
			{
				vis: "ac",
				target: "ac",
				cls: "is-grow",
				build: (el) =>
					void input(field(el, T("sbForm.acNote"), "is-grow"), draft, "ac_note", {
						cls: "is-wide",
						computed: (sb) => {
							if (sb.ac !== undefined) return "";
							const g = gearArmorClass(sb, settings);
							return [...(g.unarmored ? [tk("statblock.unarmoredDefense")] : []), ...g.armors.filter((a) => !g.unarmored || a.armor.adds).map((a) => a.armor.name)].join(", ");
						},
					}),
			},
			{ vis: "ac", target: "ac", build: (el) => void keySelect(field(el, T("sbForm.unarmored")), draft, "ac_unarmored", abilityList("—"), rerender) },
			// Siempre a la vista; sin característica elegida, desactivada.
			{
				vis: "ac",
				target: "ac",
				build: (el) => {
					const cb = boolCheck(el, T("sbForm.unarmoredNoShield"), draft, "ac_unarmored_no_shield");
					cb.disabled = typeof draft.ac_unarmored !== "string" || !draft.ac_unarmored;
				},
			},
		]);
		// Los puntos de golpe (la fórmula y después el valor, que sale de ella) y la iniciativa, pegada a la derecha.
		h.line([
			{
				vis: "hp",
				target: "hp",
				build: (el) => {
					const r = row(group(el, T("sbForm.hitPoints")));
					input(field(r, T("sbForm.hpFormula")), draft, "hp_formula", { cls: "strakes-f-formula" });
					input(field(r, T("sbForm.value")), draft, "hp", {
						kind: "numOrText",
						cls: "is-tiny",
						computed: (sb) => {
							const avg = sb.hp_formula ? averageHp(sb.hp_formula) : undefined;
							return avg !== undefined ? String(avg) : "";
						},
					});
				},
			},
			{
				vis: "initiative",
				target: "initiative",
				cls: "is-end",
				build: (el) => {
					// Competencia, Pericia y Bonificador se abrevian a la vez si no caben (Q2, paso 11c.8d).
					const r = row(group(el, tk("statblock.initiative"), "strakes-f-initiative"));
					profChecks(
						fitField(r, T("sbForm.proficient"), T("sbForm.profShort"), "is-center"),
						() => readProf(draft.initiative_proficiency),
						(p) => (p === "none" ? delete draft.initiative_proficiency : (draft.initiative_proficiency = p)),
						fitField(r, T("sbForm.expertise"), T("sbForm.expShort"), "is-center"),
					);
					// Bonif. y Ventaja (1.10, paso 11c.7c; maqueta del 11c.7, §5): sin el general de habilidades.
					bonusInput(fitField(r, T("sbForm.bonus"), T("sbForm.bonusColumn")), draft, "initiative_bonus");
					advSelect(field(r, T("sbForm.advantage")), draft, "initiative_advantage");
					input(field(r, T("sbForm.value")), draft, "initiative", { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (typeof d.initiative === "number" ? signed(d.initiative) : "") });
				},
			},
		]);
		// La velocidad, en el orden del statblock; Flotar, detrás de Volar. Debajo, las otras (más juntas: un grupo).
		one(h, "speed", "speed", (el) => {
			const g = group(el, T("sbForm.speed"), "is-grow");
			const speed = objAt(draft, "speed");
			const r = row(g);
			for (const s of SPEEDS) {
				const f = field(r, tk(`statblock.speed.${s}`));
				distanceField(f, speed, s, { system });
				if (s === "fly") boolCheck(f, T("sbForm.hover"), draft, "hover");
			}
			tags(field(g, T("sbForm.otherSpeeds"), "is-grow"), draft, "speed_other", { suggest: usedElsewhere((fm) => textsOf(fm.speed_other)) });
		});
	};

	// ------------------------------------------------------------ Características

	const saveProf = (a: Ability): Proficiency => (stringsAt(draft, "save_expertise").includes(a) ? "expertise" : stringsAt(draft, "save_proficiencies").includes(a) ? "proficient" : "none");
	/** La pericia va en `save_expertise` y también en `save_proficiencies` (la implica). */
	const setSaveProf = (a: Ability, p: Proficiency) => {
		const ordered = (l: string[]) => ABILITIES.filter((x) => l.includes(x));
		const prof = stringsAt(draft, "save_proficiencies").filter((x) => x !== a);
		const exp = stringsAt(draft, "save_expertise").filter((x) => x !== a);
		draft.save_proficiencies = ordered(p === "none" ? prof : [...prof, a]);
		draft.save_expertise = ordered(p === "expertise" ? [...exp, a] : exp);
	};

	/**
	 * Un bloque de seis filas, igual con todas las plantillas (maqueta V2): característica | Puntuación | Modificador |
	 * Salvación (Competencia, Pericia y Valor). Con poco ancho, los nombres se abrevian en dos pasos (CSS): primero las
	 * características y las columnas, después Competencia y Pericia. Las celdas se colocan una a una: así el tabulador baja
	 * por las seis puntuaciones antes de pasar a las salvaciones. Lo que no es de esta parte del formulario no está (las
	 * salvaciones que la plantilla no muestra van a «No se muestran», también como tabla).
	 */
	const abilitiesEditor = (el: HTMLElement, real: (v: FormVis) => boolean) => {
		const saves = objAt(draft, "saves");
		const wrap = el.createDiv("strakes-f-abilities");
		const grid = wrap.createDiv("strakes-f-ability-grid");
		const at = <E extends HTMLElement>(x: E, rowN: number, col: number, span = 1): E => {
			x.setCssStyles({ gridRow: String(rowN), gridColumn: span > 1 ? `${col} / span ${span}` : String(col) });
			return x;
		};
		// Bonif. y Ventaja (1.10, paso 11c.7c; maqueta del 11c.7, §4) entre Pericia y Valor; arriba, «Todas las salvaciones»
		// (su campo bajo la columna Bonif., J6), y debajo, la concentración (§6).
		const cols = { score: 2, mod: 3, prof: 5, exp: 6, bonus: 7, adv: 8, save: 9 };
		const withSaves = real("saves");
		const ROW0 = withSaves ? 4 : 3;
		ABILITIES.forEach((a, i) => {
			const n = at(grid.createDiv("strakes-f-ability-name strakes-f-fit"), ROW0 + i, 1);
			n.createSpan({ cls: "is-long", text: tk(`sbAttack.ability.${a}`) });
			n.createSpan({ cls: "is-short", text: tk(`statblock.ability.${a}`) });
		});
		if (real("scores")) {
			at(fitLabel(grid, T("sbForm.scoreRow"), T("sbForm.score")), 2, cols.score);
			ABILITIES.forEach((a, i) => at(input(mark(grid.createDiv("strakes-f-cell"), `ability:${a}`), draft, a, { kind: "int", cls: "is-tiny" }).parentElement as HTMLElement, ROW0 + i, cols.score));
		}
		if (real("mods")) {
			at(fitLabel(grid, T("sbForm.modifier"), T("sbForm.mod"), "is-center"), 2, cols.mod);
			ABILITIES.forEach((a, i) => {
				const m = at(grid.createDiv({ cls: "strakes-sb-computed strakes-f-cell is-center" }), ROW0 + i, cols.mod);
				refreshers.push((_sb, d) => m.setText(d.mods[a] !== undefined ? signed(d.mods[a]) : "—"));
			});
		}
		if (withSaves) {
			const bonuses = objAt(draft, "save_bonus");
			const advantages = objAt(draft, "save_advantage");
			at(mark(grid.createDiv({ cls: "strakes-f-group-title strakes-f-ability-saves", text: T("sbForm.saveColumn") }), "saves"), 1, cols.prof, 5);
			at(fitLabel(grid, T("sbForm.proficient"), T("sbForm.profShort"), "is-center"), 2, cols.prof);
			at(fitLabel(grid, T("sbForm.expertise"), T("sbForm.expShort"), "is-center"), 2, cols.exp);
			at(fitLabel(grid, T("sbForm.bonus"), T("sbForm.bonusColumn")), 2, cols.bonus);
			at(grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.advantage") }), 2, cols.adv);
			at(grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.value") }), 2, cols.save);
			// «Todas las salvaciones»: solo su campo, bajo Bonif. (J6).
			at(grid.createDiv({ cls: "strakes-f-ability-name strakes-f-all-row", text: T("sbForm.allSaves") }), 3, 1, cols.bonus - 1);
			at(mark(bonusInput(grid.createDiv("strakes-f-cell"), draft, "saves_bonus").parentElement as HTMLElement, "saves"), 3, cols.bonus);
			ABILITIES.forEach((a, i) => {
				const c = at(grid.createDiv("strakes-f-cell is-center"), ROW0 + i, cols.prof);
				const p = at(grid.createDiv("strakes-f-cell is-center"), ROW0 + i, cols.exp);
				profChecks(c, () => saveProf(a), (v) => setSaveProf(a, v), p);
				at(mark(bonusInput(grid.createDiv("strakes-f-cell"), bonuses, a, (sb) => sb.saves_bonus).parentElement as HTMLElement, "saves"), ROW0 + i, cols.bonus);
				at(mark(advSelect(grid.createDiv("strakes-f-cell"), advantages, a).parentElement as HTMLElement, "saves"), ROW0 + i, cols.adv);
				const s = at(mark(grid.createDiv("strakes-f-cell"), "saves"), ROW0 + i, cols.save);
				input(s, saves, a, { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (d.saves[a] !== undefined ? signedValue(d.saves[a]) : "") });
			});
			// La concentración (§6): la competencia de Constitución, sin cambiarla; Bonif., Ventaja y Valor, de Constitución en
			// gris hasta que se cambien.
			const R = ROW0 + ABILITIES.length;
			at(mark(grid.createDiv({ cls: "strakes-f-ability-name", text: tk("statblock.concentrationSave") }), "concentration"), R, 1);
			const c = at(grid.createDiv("strakes-f-cell is-center"), R, cols.prof);
			const p = at(grid.createDiv("strakes-f-cell is-center"), R, cols.exp);
			// «Mostrar» (pedido al probarlo), en el hueco de Puntuación y Modificador: sin tocarla, marcada si la hoja lanza
			// conjuros; lo que se elige, si no es eso, se guarda.
			if (tableShowsConcentration) {
				let auto = false;
				const show = check(
					at(grid.createDiv("strakes-f-cell"), R, cols.score, 2),
					T("sbForm.concentrationShown"),
					() => (typeof draft.concentration_shown === "boolean" ? draft.concentration_shown : auto),
					(v) => (v === auto ? delete draft.concentration_shown : (draft.concentration_shown = v)),
				);
				refreshers.push((sb) => {
					auto = sb.spellcasting.length > 0;
					show.checked = concentrationShown(sb);
				});
			}
			const checks = profChecks(c, () => saveProf("con"), () => undefined, p);
			for (const x of checks) x.disabled = true;
			refreshers.push(() => {
				checks[0].checked = saveProf("con") !== "none";
				checks[1].checked = saveProf("con") === "expertise";
			});
			at(mark(bonusInput(grid.createDiv("strakes-f-cell"), draft, "concentration_bonus", (sb) => sb.save_bonus.con ?? sb.saves_bonus).parentElement as HTMLElement, "concentration"), R, cols.bonus);
			at(mark(advSelect(grid.createDiv("strakes-f-cell"), draft, "concentration_advantage", (_sb, d) => d.saveAdv.con).parentElement as HTMLElement, "concentration"), R, cols.adv);
			input(at(mark(grid.createDiv("strakes-f-cell"), "concentration"), R, cols.save), draft, "concentration", { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (d.concentration !== undefined ? signedValue(d.concentration) : "") });
		}
	};

	const abilities = (h: Host<FormVis>) => h.area(["scores", "mods", "saves"], abilitiesEditor);

	// ------------------------------------------------------------ Competencias

	/**
	 * Habilidades, por característica o en orden alfabético (`statblockSkillOrder`, para todos los statblocks): bloques con
	 * los nombres de sus columnas arriba (la característica, o «Habilidad» en el orden alfabético, partido en dos).
	 */
	const skillsEditor = (el: HTMLElement) => {
		const g = el.createDiv("strakes-f-group is-grow");
		const head = g.createDiv("strakes-f-group-head");
		head.createDiv({ cls: "strakes-f-group-title", text: T("sbForm.skills") });
		const order = settings.statblockSkillOrder === "alpha" ? "alpha" : "ability";
		const seg = head.createDiv("strakes-segmented");
		for (const [k, label] of [
			["ability", T("sbForm.skillOrder.ability")],
			["alpha", T("sbForm.skillOrder.alpha")],
		] as const) {
			const b = seg.createEl("button", { text: label });
			b.toggleClass("is-active", order === k);
			b.addEventListener("click", (ev) => {
				ev.preventDefault();
				if (order === k) return;
				settings.statblockSkillOrder = k;
				void plugin.saveSettings();
				rerender();
			});
		}
		const profs = objAt(draft, "skill_proficiencies");
		const values = objAt(draft, "skills");
		// Bonif. y Ventaja (1.10, paso 11c.7c; maqueta del 11c.7, §4); la desventaja de la armadura en Sigilo, en gris.
		const bonuses = objAt(draft, "skill_bonus");
		const advantages = objAt(draft, "skill_advantage");
		let first = true;
		const collator = new Intl.Collator(contentLanguage());
		const byName = (x: string, y: string) => collator.compare(tk(`statblock.skill.${x}`), tk(`statblock.skill.${y}`));
		const blocks = g.createDiv("strakes-f-skills");
		const block = (title: string, ids: string[]) => {
			const grid = blocks.createDiv("strakes-f-skill-block").createDiv("strakes-f-skill-table");
			// «Todas las habilidades» encima de la primera tabla, sin nombres de columnas: su campo, bajo Bonif. (J6).
			if (first) {
				first = false;
				grid.createDiv({ cls: "strakes-f-skill-name strakes-f-all-row", text: T("sbForm.allSkills") }).setCssStyles({ gridColumn: "1 / span 3" });
				bonusInput(grid.createDiv("strakes-f-cell"), draft, "skills_bonus");
				grid.createDiv();
				grid.createDiv();
			}
			grid.createDiv({ cls: "strakes-f-group-title", text: title });
			fitLabel(grid, T("sbForm.proficient"), T("sbForm.profShort"), "is-center");
			fitLabel(grid, T("sbForm.expertise"), T("sbForm.expShort"), "is-center");
			fitLabel(grid, T("sbForm.bonus"), T("sbForm.bonusColumn"));
			grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.advantage") });
			grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.value") });
			for (const id of ids) {
				grid.createDiv({ cls: "strakes-f-skill-name", text: tk(`statblock.skill.${id}`) });
				const c = grid.createDiv("strakes-f-cell is-center");
				const p = grid.createDiv("strakes-f-cell is-center");
				profChecks(c, () => readProf(profs[id]), (v) => (v === "none" ? delete profs[id] : (profs[id] = v)), p);
				bonusInput(grid.createDiv("strakes-f-cell"), bonuses, id, (sb) => sb.skills_bonus);
				advSelect(grid.createDiv("strakes-f-cell"), advantages, id, id === "stealth" ? (_sb, d) => (d.stealthArmor ? "disadvantage" : undefined) : undefined);
				input(grid, values, id, { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (d.skills[id] !== undefined ? signedValue(d.skills[id]) : "") });
			}
		};
		if (order === "alpha") {
			const all = Object.keys(SKILLS).sort(byName);
			const half = Math.ceil(all.length / 2);
			block(T("sbForm.skill"), all.slice(0, half));
			block(T("sbForm.skill"), all.slice(half));
			return;
		}
		for (const a of ABILITIES) {
			const ids = Object.entries(SKILLS)
				.filter(([, ab]) => ab === a)
				.map(([id]) => id)
				.sort(byName);
			if (ids.length) block(tk(`sbAttack.ability.${a}`), ids);
		}
	};

	/**
	 * Herramientas: nombre (sugiere las del Manual del Jugador con su característica), característica, Competencia, Pericia
	 * y valor, en una tabla que termina en una fila vacía (regla 3). Al elegir una en ella, pasa a la nota con la competencia
	 * marcada y su característica puesta; al salir del campo con algo escrito, con lo escrito.
	 */
	const toolsEditor = (el: HTMLElement) => {
		const g = group(el, tk("statblock.tools"), "is-grow");
		const list = listAt(draft, "tools");
		const grid = g.createDiv("strakes-f-tools").createDiv("strakes-f-table");
		grid.setCssProps({ "--strakes-f-columns": "minmax(8em, 1fr) minmax(6em, 9em) auto auto 4.5em var(--input-height)" });
		grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.name") });
		grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.ability") });
		fitLabel(grid, T("sbForm.proficient"), T("sbForm.profShort"), "is-center");
		fitLabel(grid, T("sbForm.expertise"), T("sbForm.expShort"), "is-center");
		grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.value") });
		grid.createDiv();
		const st = stash(draft);
		const toolRow = (t: Obj, i: number) => {
			const blank = i === list.length;
			const name = grid.createEl("input", { type: "text", cls: "strakes-sb-input" });
			name.value = typeof t.name === "string" ? toolName(t.name) : "";
			const ability = keySelect(grid, t, "ability", abilityList("—"));
			const c = grid.createDiv("strakes-f-cell is-center");
			const p = grid.createDiv("strakes-f-cell is-center");
			const checks = profChecks(c, () => readProf(t.proficiency), (v) => (v === "none" ? delete t.proficiency : (t.proficiency = v)), p);
			const value = input(grid, t, "value", {
				kind: "numOrText",
				cls: "is-tiny",
				computed: (_sb, d) => {
					const a = typeof t.ability === "string" ? (t.ability as Ability) : undefined;
					const m = a ? d.mods[a] : undefined;
					const times = t.proficiency === "expertise" ? 2 : t.proficiency === "proficient" ? 1 : 0;
					return m !== undefined ? signed(m + times * (d.pbNum ?? 0)) : "";
				},
			});
			let committed = false;
			const commit = () => {
				if (committed || !display(t.name).trim()) return;
				committed = true;
				list.push(t);
				st.focusTool = i;
				changed();
				rerender();
			};
			name.addEventListener("input", () => {
				const v = toolFromInput(name.value);
				if (v.trim()) t.name = v;
				else delete t.name;
				if (!blank) changed();
			});
			new OptionSuggest(
				app,
				name,
				() => Object.keys(TOOLS).map((id) => ({ value: id, label: tk(`statblock.tool.${id}`) })),
				(id, label) => {
					t.name = toolFromInput(label);
					t.ability = TOOLS[id];
					if (blank) {
						t.proficiency = "proficient";
						commit();
						return;
					}
					ability.value = TOOLS[id];
					changed();
				},
			);
			if (!blank) {
				iconRemove(grid, () => list.splice(i, 1));
				if (st.focusTool === i) {
					delete st.focusTool;
					window.setTimeout(() => ability.focus());
				}
				return;
			}
			for (const x of [ability, ...checks, value]) x.disabled = true;
			grid.createDiv();
			name.addEventListener("blur", () => window.setTimeout(commit, 200));
		};
		list.forEach(toolRow);
		toolRow({}, list.length);
	};

	const proficiencies = (h: Host<FormVis>) => {
		one(h, "skills", "skills", skillsEditor);
		one(h, "languages", "languages", (el) => void tags(field(el, tk("statblock.languages"), "is-grow"), draft, "languages", { suggest: usedElsewhere((fm) => textsOf(fm.languages)) }));
		// Armaduras y Armas: campos para escribir que sugieren las de siempre (guardadas por su id) y, en Armas, también las
		// armas del SRD en plural («Espadas cortas»; paso 7b) y las propias, por su nombre (1.7), sin las ocultas.
		const armorLabel = (x: string) => ((ARMOR_TRAINING as readonly string[]).includes(x.toLowerCase()) ? tk(`statblock.armorProf.${x.toLowerCase()}`) : x);
		const weaponPlural = (id: string) => tk(`statblock.weaponProf.${id}`);
		const weaponLabel = (x: string) => ((WEAPON_TRAINING as readonly string[]).includes(x.toLowerCase()) || WEAPON_IDS.includes(x.toLowerCase()) ? weaponPlural(x.toLowerCase()) : x);
		h.line([
			{
				vis: "armorProficiencies",
				target: "armorProficiencies",
				cls: "is-grow",
				build: (el) =>
					void tags(field(el, tk("statblock.armorProficiencies"), "is-grow"), draft, "armor_proficiencies", {
						label: armorLabel,
						suggest: () => ARMOR_TRAINING.map((id) => ({ value: id, label: tk(`statblock.armorProf.${id}`) })),
					}),
			},
			{
				vis: "weaponProficiencies",
				target: "weaponProficiencies",
				cls: "is-grow",
				build: (el) =>
					void tags(field(el, tk("statblock.weaponProficiencies"), "is-grow"), draft, "weapon_proficiencies", {
						label: weaponLabel,
						suggest: () => [
							...WEAPON_TRAINING.map((id) => ({ value: id, label: weaponPlural(id) })),
							...allWeapons(settings).map((w) => (w.custom ? { value: w.name, label: w.name } : { value: w.id, label: weaponPlural(w.id) })),
						],
						toValue: (x) => {
							const hit = findWeapon(x, settings);
							return hit ? (hit.info.custom ? hit.info.name : hit.info.id) : (weaponId(x) ?? x);
						},
					}),
			},
		]);
		// «Maestría con armas» (1.10, paso 11b): del personaje, debajo. Pasa a cada ataque en el 11c.3h (maqueta V2).
		one(h, "tools", "tools", toolsEditor);
	};

	// ------------------------------------------------------------ Equipo

	const gear = (h: Host<FormVis>) =>
		one(h, "gear", "gear", (el) => {
			const f = el.createDiv("strakes-f-field is-grow");
			const head = f.createDiv("strakes-f-field-head");
			head.createDiv({ cls: "strakes-f-label", text: tk("statblock.gear") });
			// 1.7, paso 4 (maqueta 3.2): sugiere las armas y armaduras (sin las ocultas); elegir una guarda su marca, y lo escrito
			// que es exactamente una (con o sin cantidad, «Jabalina (6)») pasa a su marca. La etiqueta se ve sin la marca.
			tags(f.createDiv("strakes-f-control"), draft, "gear", {
				// 1.10, paso 11c.7d (maqueta del 11c.7, §7): con «[[», las notas; la etiqueta, sin los corchetes.
				label: (x) => plainLinks(plainTags(x)),
				notes: true,
				toItem: gearValue,
				suggest: () => [...allWeapons(settings).map((w) => ({ value: `{@weapon ${w.name}}`, label: w.name })), ...allArmors(settings).map((a) => ({ value: `{@armor ${a.name}}`, label: a.name }))],
				toValue: (x) => gearMark(x, settings),
				// 1.10, paso 3: los objetos pueden ser `{ item, attuned: true }`; en un PJ, el ✦ los sintoniza (F16: dice lo que hará).
				objects: { item: "item", count: "count", ...(pc ? { flag: { key: "attuned", icon: "sparkle", label: T("sbForm.attune"), labelOn: T("sbForm.unattune") } } : {}) },
			});
			// La leyenda del ✦ con su cuenta (regla 11), solo en un PJ; pasado el límite de los ajustes, en el color de aviso.
			if (pc) {
				const legend = head.createDiv("strakes-f-legend");
				setIcon(legend.createSpan("strakes-f-legend-icon is-on"), "sparkle");
				const text = legend.createSpan();
				refreshers.push((sb) => {
					const limit = settings.attunementLimit;
					const count = sb.attuned.length;
					text.setText(limit > 0 ? T("sbForm.attunedCount", { n: count, limit }) : T("sbForm.attunedCountNoLimit", { n: count }));
					legend.toggleClass("is-over", limit > 0 && count > limit);
				});
			}
			// «Crear ataques de las armas» (1.10, paso 4; maqueta 15.1), en todos los statblocks: detrás de la última Acción.
			addButton(row(f, "strakes-f-buttons"), T("sbForm.weaponAttacks"), () => {
				const sb = readStatblock(draft, ctx.fallbackName);
				const entries = listAt(draft, "entries");
				const added = missingWeaponAttacks(sb.gear, entries, settings, (attack, w) => fillAttackFrom(attack, w, sb.scores, weaponProficientIn(w, sb.weapon_proficiencies, settings)));
				if (!added.length) {
					notify(T("sbForm.weaponAttacksNone"));
					return;
				}
				const last = entries.map((e) => e.kind).lastIndexOf("actions");
				const at = last < 0 ? entries.length : last + 1;
				if (at < entries.length) ctx.remapUsed("entries", (x) => (x >= at ? x + added.length : x));
				entries.splice(at, 0, ...added);
				notify(T("sbForm.weaponAttacksAdded", { count: added.length }));
			});
		});

	// ------------------------------------------------------------ Sentidos

	/** Un nombre en dos líneas, partido por el espacio más cercano a la mitad (los de Sentidos). */
	const twoLines = (text: string): string => {
		const spaces = [...text.matchAll(/ /g)].map((m) => m.index);
		if (!spaces.length) return text;
		const mid = text.length / 2;
		const at = spaces.reduce((best, i) => (Math.abs(i - mid) <= Math.abs(best - mid) ? i : best));
		return `${text.slice(0, at)}\n${text.slice(at + 1)}`;
	};

	const senses = (h: Host<FormVis>) =>
		one(h, "senses", "senses", (el) => {
			const g = el.createDiv("strakes-f-group is-grow");
			const values = objAt(draft, "senses");
			const r = row(g, "strakes-f-senses");
			for (const s of SENSES) distanceField(field(r, twoLines(tk(`statblock.sense.${s}`))), values, s, { system });
			input(field(r, twoLines(T("sbForm.passivePerception"))), draft, "passive_perception", {
				kind: "numOrText",
				cls: "is-tiny",
				computed: (_sb, d) => (d.passivePerception !== undefined ? display(d.passivePerception) : ""),
			});
			tags(field(g, T("sbForm.otherSenses"), "is-grow"), draft, "senses_other", { suggest: usedElsewhere((fm) => textsOf(fm.senses_other)) });
		});

	// ------------------------------------------------------------ Defensas

	/** Cuatro campos para escribir (maqueta V2): sugieren los tipos de daño con las tres frases de daño no mágico, y las condiciones. */
	const defenses = (h: Host<FormVis>) => {
		const damageIds = DAMAGE_TYPES as readonly string[];
		const damageOptions = () => [
			...DAMAGE_TYPES.map((t) => ({ value: t, label: tk(`statblock.damage.${t}`) })),
			...DEFENSE_PHRASE_IDS.map((id) => ({ value: defensePhraseText(id) ?? id, label: tk(`statblock.defenseShort.${id}`) })),
		];
		const damageLabel = (x: string) => {
			if (damageIds.includes(x.toLowerCase())) return tk(`statblock.damage.${x.toLowerCase()}`);
			const phrase = defensePhrase(x);
			return phrase ? tk(`statblock.defenseShort.${phrase}`) : x;
		};
		const slot = (key: "vulnerabilities" | "resistances" | "immunities"): Slot<FormVis> => ({
			vis: key,
			target: key,
			cls: "is-grow is-half",
			build: (el) => void tags(field(el, tk(`statblock.${key}`), "is-grow"), draft, key, { label: damageLabel, suggest: damageOptions }),
		});
		const all = allConditions(settings);
		const conditionNames = new Map(all.map((c) => [(c.custom ? c.name : c.id).toLowerCase(), c.name]));
		h.line([slot("vulnerabilities"), slot("resistances")]);
		h.line([
			slot("immunities"),
			{
				vis: "conditionImmunities",
				target: "conditionImmunities",
				cls: "is-grow is-half",
				build: (el) =>
					void tags(field(el, T("sbForm.conditionImmunities"), "is-grow"), draft, "condition_immunities", {
						label: (x) => conditionNames.get(x.toLowerCase()) ?? x,
						suggest: () => all.map((c) => ({ value: c.custom ? c.name : c.id, label: c.name })),
					}),
			},
		]);
	};

	// ------------------------------------------------------------ ataques y salvaciones (1.5.2, paso 5; 1.6, paso 7)

	const stashed = ctx.stashed;
	/** Solo para los cálculos (bono, CD, promedios) que se ven en el formulario. */
	const calc = (sb: Statblock, d: Derived): PhraseContext => ({ scores: sb.scores, pb: d.pbNum, t: () => "", distance: () => "", areaSize: () => "", hl: (x) => x });

	/** Una fila de tabla: los nombres de sus columnas (`--strakes-f-columns`). */
	const table = (parent: HTMLElement, cls: string, columns: string[]) => {
		const grid = parent.createDiv(`strakes-f-table ${cls}`);
		grid.setCssProps({ "--strakes-f-columns": columns.join(" ") });
		return grid;
	};

	/**
	 * Los objetivos (`obj.targets`; maqueta V2, «Objetivos»): «Hasta» (desactivado con «cada»: es el primero de su fila),
	 * Cantidad (un número o «cada»), Qué (criatura, objetivo o un texto) y Condición.
	 */
	const targetsGroup = (parent: HTMLElement, obj: Obj) => {
		const tg = objAt(obj, "targets");
		const r = row(group(parent, T("sbForm.targets")));
		const upTo = boolCheck(r, T("spellForm.upTo"), tg, "up_to");
		const eachLabel = T("sbForm.targetsEach");
		const count = field(r, T("spellForm.amount")).createEl("input", { type: "text", cls: "strakes-sb-input is-tiny" });
		count.value = tg.count === "each" ? eachLabel : display(tg.count);
		const setCount = (text: string) => {
			const t = text.trim().toLowerCase();
			count.removeClass("is-invalid");
			if (!t) delete tg.count;
			else if (t === eachLabel.toLowerCase() || t === "each") tg.count = "each";
			else {
				const n = parseIntOrUndefined(t);
				if (n !== undefined && n >= 1) tg.count = n;
				else {
					count.addClass("is-invalid");
					delete tg.count;
				}
			}
			upTo.disabled = tg.count === "each";
			changed();
		};
		count.addEventListener("input", () => setCount(count.value));
		new OptionSuggest(
			app,
			count,
			() => [{ value: "each", label: eachLabel }, ...Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))],
			(_v, label) => setCount(label),
		);
		upTo.disabled = tg.count === "each";
		suggestField(field(r, T("sbForm.targetsWhat")), tg, "what", [
			{ value: "creature", label: T("sbForm.creature") },
			{ value: "target", label: T("sbForm.target") },
		]);
		input(field(r, T("sbForm.targetsText"), "is-grow"), tg, "text", { cls: "is-wide" });
	};

	/** El área de una salvación (`obj.targets.area`): la pieza de los conjuros, en una fila (G5, paso 11c.8d; antes, el grupo «Área» con «Forma», sin millas). */
	const areaGroup = (parent: HTMLElement, obj: Obj) => {
		const r = row(parent);
		for (const p of areaParts(kit, objAt(objAt(obj, "targets"), "area"), system)) p.build(r);
	};

	/**
	 * La tabla de daño de un ataque o de «Si falla» (maqueta V2, «Ataque»): Dados, + Caract. (solo en el ataque), Extra, Media
	 * (la calculada, en gris; se puede escribir), Tipo (los del libro o uno propio) y Texto detrás. `attack`, para las medias.
	 */
	const damageGroup = (parent: HTMLElement, obj: Obj, key: string, title: string, attack?: Obj) => {
		const damageTypes = DAMAGE_TYPES.map((t) => ({ value: t, label: tk(`statblock.damage.${t}`) }));
		const dice = (c: HTMLElement, p: Obj) => {
			const el = input(c, p, "dice", { cls: "is-tiny" });
			const checkDice = () => el.toggleClass("is-invalid", el.value.trim() !== "" && !readDamagePart({ dice: el.value }));
			el.addEventListener("input", checkDice);
			checkDice();
		};
		const average = (c: HTMLElement, p: Obj) => {
			const manual = intField(c, p, "average");
			refreshers.push((sb) => {
				const at = attack ? readAttackRoll(attack) : undefined;
				const score = at?.ability ? sb.scores[at.ability] : undefined;
				const part = readDamagePart({ ...p, average: undefined });
				manual.placeholder = part ? String(partAverage(part, score === undefined ? 0 : abilityMod(score))) : "";
			});
		};
		damageTable(group(parent, title), obj, key, [
			{ label: T("spellForm.dice"), width: "minmax(3.5em, 4.5em)", build: dice },
			...(attack ? [{ label: T("spellForm.plusAbility"), width: "auto", center: true, build: (c: HTMLElement, p: Obj) => void check(c, "", () => p.mod === true, (v) => (v ? (p.mod = true) : delete p.mod)).setAttr("aria-label", T("spellForm.plusAbility")) }] : []),
			{ label: T("sbForm.extra"), width: "minmax(2.5em, 3.5em)", build: (c, p) => void intField(c, p, "bonus") },
			{ label: T("sbForm.average"), width: "minmax(2.5em, 3.5em)", build: average },
			{ label: T("spellForm.damageType"), width: "minmax(4.5em, 8em)", build: (c, p) => void suggestField(c, p, "type", damageTypes, "is-grow") },
			{ label: T("sbForm.partTextPlaceholder"), width: "minmax(4em, 1fr)", build: (c, p) => void input(c, p, "text", { cls: "is-grow" }) },
		]);
	};

	/** Las seis características y, detrás, las habilidades (Salvación o prueba; maqueta V2). */
	const checkOptions = (): SuggestOption[] => [...ABILITIES.map((a) => ({ value: a, label: tk(`sbAttack.ability.${a}`) })), ...Object.keys(SKILLS).map((s) => ({ value: s, label: tk(`statblock.skill.${s}`) }))];

	/**
	 * Una salvación (`obj[key]`; maqueta V2, «Salvación»), en el orden de la frase: Texto antes; Salvación o prueba (sin
	 * límite: características, habilidades u otro texto), Caract. de la CD y CD; Objetivos; Área; Si falla (daño) y Y además;
	 * Si la supera (y su texto, solo con «Texto»). `after`, lo que va detrás (el texto de la entrada).
	 */
	const saveEditor = (parent: HTMLElement, obj: Obj, key: string, after?: (parent: HTMLElement) => void) => {
		const sv = objAt(obj, key);
		growText(field(parent, T("sbForm.before"), "is-grow"), sv, "before", "", "buttons");
		const r1 = row(parent);
		const names = new Map(checkOptions().map((o) => [o.value, o.label]));
		tags(field(r1, T("spellForm.saveOrCheck"), "is-grow"), sv, "ability", { suggest: checkOptions, label: (x) => names.get(checkId(x) ?? "") ?? x, toValue: (x) => checkId(x) ?? x });
		keySelect(field(r1, T("sbForm.dcAbility")), sv, "dc_ability", abilityList("—"));
		input(field(r1, T("sbForm.dc")), sv, "dc", {
			kind: "int",
			cls: "is-tiny",
			computed: (sb, d) => {
				const s2 = readSaveRoll(sv);
				const value = s2 ? saveDc({ ...s2, dc: undefined }, calc(sb, d)) : undefined;
				return value !== undefined ? String(value) : "";
			},
		});
		targetsGroup(parent, sv);
		areaGroup(parent, sv);
		const fail = objAt(sv, "fail");
		damageGroup(parent, fail, "damage", T("sbForm.onFail"));
		growText(field(parent, T("sbForm.and"), "is-grow"), fail, "text", "", "buttons");
		const r4 = row(parent);
		keySelect(field(r4, T("sbForm.onSuccess")), sv, "success", [["", "—"], ["half", T("sbForm.successHalf")], ["none", T("sbForm.successNone")], ["text", T("sbForm.successText")]], rerender);
		if (sv.success === "text") growText(field(r4, T("sbForm.successText"), "is-grow"), sv, "success_text", "", "buttons");
		after?.(parent);
	};

	/**
	 * Un ataque (`e.attack`; maqueta V2, «Ataque»), en el orden de la frase: Texto antes; Tipo de ataque, Con conjuro y la
	 * distancia (solo lo que usa el tipo: Alcance, Rango y Largo); Bonificador (y el alternativo, con «o» delante); Objetivos;
	 * Daño; Y además; la salvación tras el impacto; Texto detrás (`text`, el texto de la entrada); la maestría y los botones
	 * de añadir.
	 */
	const attackEditor = (parent: HTMLElement, e: Obj, text: (parent: HTMLElement) => void) => {
		const a = objAt(e, "attack");
		if (!a.kind) a.kind = "melee";
		growText(field(parent, T("sbForm.before"), "is-grow"), a, "before", "", "buttons");
		const r1 = row(parent);
		// Al cambiar el tipo, la distancia se rehace con lo que valga del tipo anterior (el alcance o el rango): si no,
		// quedaría la del otro tipo, y el formulario y el statblock la leerían distinto (revisión de la 1.5.2).
		const setKind = (to: string) => {
			const from = display(a.kind);
			const old = splitDistance(display(a.range), from);
			// Lo que no tenga el tipo de ahora, lo último que tuvo (cuerpo a cuerpo → a distancia → ambos recupera los dos).
			const keep = stashed.get(a) ?? {};
			const reach = old.reach ?? keep.reach;
			const rng = old.rng ?? keep.range;
			stashed.set(a, { ...keep, reach, range: rng });
			const value = to === "melee" ? reach : to === "ranged" ? rng : bothDistance(reach ?? "", rng ?? "");
			if (value) a.range = value;
			else delete a.range;
			a.kind = to;
		};
		select(field(r1, T("sbForm.attackKind")), ATTACK_KINDS.map((k): [string, string] => [k, T(`sbForm.kind.${k}` as TranslationKey)]), () => display(a.kind), setKind).addEventListener("change", rerender);
		boolCheck(r1, T("sbForm.spellAttack"), a, "spell");
		// La distancia: alcance y/o rango normal/largo, guardados juntos en `range` («5», «80/320», «5, 20/60»), al final de la fila.
		const both = a.kind === "both";
		const ranged = a.kind === "ranged";
		const read = splitDistance(display(a.range), display(a.kind));
		const [normal, long] = (read.rng ?? "").split("/");
		const num = (x: string | undefined) => (x && /^\d+$/.test(x.trim()) ? Number(x) : undefined);
		const dist: Obj = { reach: num(read.reach), normal: num(normal), long: num(long) };
		const saveDist = () => {
			const n = (k: string) => (typeof dist[k] === "number" ? String(dist[k]) : "");
			const rng = n("normal") ? `${n("normal")}${n("long") ? `/${n("long")}` : ""}` : "";
			const value = both ? bothDistance(n("reach"), rng) : ranged ? rng : n("reach");
			if (value) a.range = value;
			else delete a.range;
			changed();
		};
		const distanceAt = (label: string, k: string) => {
			const el = distanceField(field(r1, label), dist, k, { system });
			el.addEventListener("input", saveDist);
			return el;
		};
		const reachEl = !ranged ? distanceAt(T("sbForm.reach"), "reach") : null;
		// En «ambos», sin alcance escrito se guarda 5 (ver `bothDistance`); el gris, en la unidad del formulario: 1,5 m o 1
		// casilla (G6, paso 11c.8d; como los valores de `distanceField`).
		if (reachEl && both) reachEl.placeholder = (system === "meters" ? 1.5 : system === "squares" ? 1 : 5).toLocaleString(currentLanguage());
		if (ranged || both) {
			distanceAt(T("sbForm.range"), "normal");
			distanceAt(T("sbForm.rangeLong"), "long");
		}

		// Bonificador (maqueta V2): Característica, Competencia, Pericia, Extra y Valor (el calculado, en gris); con el
		// alternativo, una segunda fila con «o» delante, su Condición y su ×.
		const alt = isObj(a.to_hit_alt) ? a.to_hit_alt : undefined;
		// «Bonificador» entero en el título del grupo (G1, paso 11c.8d); Competencia y Pericia, a «C» y «P» si no caben (Q2).
		const bonus = table(group(parent, T("sbForm.bonus")), "strakes-f-bonus", [
			...(alt ? ["2.2em"] : []),
			"minmax(6em, 9em)",
			"auto",
			"auto",
			"minmax(2.5em, 3.5em)",
			"minmax(2.5em, 3.5em)",
			...(alt ? ["minmax(4em, 1fr)", "var(--input-height)"] : []),
		]);
		if (alt) bonus.createDiv();
		bonus.createDiv({ cls: "strakes-f-label", text: T("sbForm.ability") });
		fitLabel(bonus, T("sbForm.proficient"), T("sbForm.profShort"), "is-center");
		fitLabel(bonus, T("sbForm.expertise"), T("sbForm.expShort"), "is-center");
		bonus.createDiv({ cls: "strakes-f-label", text: T("sbForm.extra") });
		bonus.createDiv({ cls: "strakes-f-label", text: T("sbForm.value") });
		if (alt) {
			bonus.createDiv({ cls: "strakes-f-label", text: T("sbForm.targetsText") });
			bonus.createDiv();
		}
		const bonusRow = (o: Obj, value: (sb: Statblock, d: Derived) => string, joiner?: string) => {
			if (alt) bonus.createDiv({ cls: "strakes-f-joiner", text: joiner ?? "" });
			keySelect(bonus, o, "ability", abilityList("—"));
			const pc1 = bonus.createDiv("strakes-f-cell is-center");
			profChecks(pc1, () => attackProf(o.proficient), (p) => setAttackProf(o, p), bonus.createDiv("strakes-f-cell is-center"));
			intField(bonus, o, "adjust");
			input(bonus, o, "to_hit", { kind: "int", cls: "is-tiny", computed: value });
		};
		bonusRow(a, (sb, d) => {
			const at = readAttackRoll({ ...a, to_hit: undefined });
			return at ? signed(attackBonus(at, calc(sb, d))) : "";
		});
		if (alt) {
			bonus.createDiv();
			bonus.createDiv();
			bonusRow(
				alt,
				(sb, d) => {
					// Sin característica propia, la del ataque.
					const at = readAttackRoll({ ...a, ...alt, to_hit: undefined, ability: alt.ability ?? a.ability, to_hit_alt: undefined });
					return at ? signed(attackBonus(at, calc(sb, d))) : "";
				},
				T("sbForm.or"),
			);
			input(bonus, alt, "text", { cls: "is-wide" });
			iconRemove(bonus, () => delete a.to_hit_alt);
		}
		targetsGroup(parent, a);
		damageGroup(parent, a, "damage", T("sbForm.damage"), a);
		growText(field(parent, T("sbForm.and"), "is-grow"), a, "and", "", "buttons");
		// La salvación tras el impacto, entre «Y además» y «Texto detrás» (el orden de la hoja), con su ×.
		if (isObj(a.save)) {
			const sub = parent.createDiv("strakes-sb-subcard");
			const top = row(sub, "strakes-f-group-head");
			top.createDiv({ cls: "strakes-f-group-title", text: T("sbForm.saveAfterHit") });
			iconRemove(top, () => delete a.save);
			saveEditor(sub, a, "save");
		}
		text(parent);
		// La maestría (maqueta V2): solo en este ataque; sugiere todas, la del arma la primera. «Preparada», solo en un PJ.
		if (Array.isArray(a.mastery)) {
			const r = row(parent);
			const masteries = () => {
				const all = allMasteries(settings).map((m) => ({ value: m.id, label: m.name }));
				const own = typeof e.name === "string" ? markedWeapon(e.name, settings)?.weapon.mastery : undefined;
				return own ? [...all.filter((m) => m.value === own), ...all.filter((m) => m.value !== own)] : all;
			};
			const names = new Map<string, string>(allMasteries(settings, { includeHidden: true }).map((m) => [m.id, m.name]));
			tags(field(r, T("sbForm.mastery"), "is-grow"), a, "mastery", {
				suggest: masteries,
				label: (x) => names.get(x) ?? x,
				toValue: (x) => [...names].find(([, n]) => n.toLowerCase() === x.trim().toLowerCase())?.[0] ?? x,
			});
			if (pc) boolCheck(r, T("sbForm.masteryReady"), a, "mastery_ready");
			iconRemove(r, () => {
				delete a.mastery;
				delete a.mastery_ready;
			});
		}
		// Las propiedades del ataque en la tabla de armas (paso 11c.7a), como la maestría: solo si la tabla lo muestra.
		const inTable = attackInWeaponTable(e);
		if (inTable && Array.isArray(a.properties)) {
			const r = row(parent);
			const names = new Map<string, string>(allProperties(settings, { includeHidden: true }).map((p) => [p.id, p.name]));
			tags(field(r, T("sbForm.properties"), "is-grow"), a, "properties", {
				suggest: () => allProperties(settings).map((p) => ({ value: p.id, label: p.name })),
				label: (x) => names.get(x) ?? x,
				toValue: (x) => [...names].find(([, n]) => n.toLowerCase() === x.trim().toLowerCase())?.[0] ?? x,
			});
			iconRemove(r, () => delete a.properties);
		}
		const adds = row(parent, "strakes-f-buttons");
		if (!alt) addButton(adds, T("sbForm.addAltBonus"), () => (a.to_hit_alt = { ability: display(a.ability) || "str" }));
		if (!isObj(a.save)) addButton(adds, T("sbForm.addSaveAfterHit"), () => (a.save = { ability: "con" }));
		const weapon = typeof e.name === "string" ? markedWeapon(e.name, settings)?.weapon : undefined;
		if (!Array.isArray(a.mastery))
			addButton(adds, T("sbForm.addMastery"), () => {
				// Con la del arma puesta, si no está oculta (paso 11c.7a, punto 12 de la lista del 11d); si no, vacía.
				const own = weapon?.mastery;
				a.mastery = own && allMasteries(settings).some((m) => m.id === own) ? [own] : [];
				// Sale marcada al añadirla (en un PJ).
				if (pc) a.mastery_ready = true;
			});
		// Con las del arma puestas (las que no están ocultas), para quitar o añadir.
		if (inTable && !Array.isArray(a.properties))
			addButton(adds, T("sbForm.addProperties"), () => {
				const visible = new Set(allProperties(settings).map((p) => p.id));
				a.properties = (weapon?.properties ?? []).filter((p) => visible.has(p));
			});
	};

	/**
	 * ¿Sale el ataque de la entrada en la tabla de armas (paso 11c.7a)? La plantilla tiene una con «Ataques» y el ataque está
	 * marcado o, sin marcar, es un arma o el Golpe sin armas (`attackInTableByDefault`, con la entrada leída).
	 */
	const readEntry = (e: Obj) => {
		const i = listAt(draft, "entries").indexOf(e);
		return readDraft().entries.find((x) => x.list === "entries" && x.index === i);
	};
	const attackInWeaponTable = (e: Obj): boolean => {
		if (!tableShowsAttacks || !isObj(e.attack)) return false;
		if (typeof e.attack.weapon_table === "boolean") return e.attack.weapon_table;
		const read = readEntry(e);
		return !!read && attackInTableByDefault(read, settings);
	};

	/**
	 * «En la tabla de armas» (paso 11c.7a; maqueta del 11c.7, J1): en la fila de Sección y Origen, pegada a la derecha. Se
	 * guarda solo si se cambia: marcada sola en las armas y el Golpe sin armas.
	 */
	const weaponTableCheck = (where: HTMLElement, e: Obj) => {
		const a = e.attack;
		if (!tableShowsAttacks || !isObj(a)) return;
		const byDefault = () => {
			const read = readEntry(e);
			return !!read && attackInTableByDefault(read, settings);
		};
		const cb = check(
			where,
			T("sbForm.inWeaponTable"),
			() => attackInWeaponTable(e),
			(v) => (v === byDefault() ? delete a.weapon_table : (a.weapon_table = v)),
			// Las propiedades y su botón salen o se van con ella.
			rerender,
		);
		cb.parentElement?.addClass("strakes-f-push-end");
	};

	// ------------------------------------------------------------ Lanzamiento de conjuros

	const LEVELS: [string, string][] = Array.from({ length: 10 }, (_, n): [string, string] => [String(n), n === 0 ? T("sbForm.cantrips") : T(`sbForm.levelOrdinal.${n}` as TranslationKey)]);

	/**
	 * Lo preparado de los conjuros de un nivel de un PJ (1.10, paso 9; maqueta 6.2): ○ disponible (texto), ● preparado
	 * (`{ spell, prepared: true }`; en los trucos, conocido) y ★ siempre preparado (`{ spell, always: true }`). Cada clic
	 * pasa de ○ a ● y a ★, y vuelve a ○ (maqueta V2; F13: antes, ★ solo con el clic derecho). Es un botón: se llega con el
	 * teclado.
	 */
	const preparedMark = (cantrip: boolean) => ({
		state: (x: unknown) => {
			const o = isObj(x) ? x : undefined;
			// En los trucos, ★ es «Extra, no cuenta para el máximo» (paso 11c.7e; maqueta del 11c.7, §8).
			if (o?.always === true) return { icon: "star", label: T(cantrip ? "sbForm.cantripExtraMark" : "sbForm.spellAlwaysMark"), on: true };
			const on = o?.prepared === true;
			return { icon: "circle", label: cantrip ? T(on ? "sbForm.cantripKnown" : "sbForm.cantripUnknown") : T(on ? "sbForm.spellPrepared" : "sbForm.spellUnprepared"), on };
		},
		click: (x: unknown, text: string) => (isObj(x) && x.always === true ? text : isObj(x) && x.prepared === true ? { spell: text, always: true } : { spell: text, prepared: true }),
	});

	/**
	 * La leyenda de ○ ● ★ (regla 11), una vez, sobre los niveles de un PJ; con `cantrip`, la del nivel de Trucos, con sus
	 * nombres (paso 11c.7e; maqueta del 11c.7, §8): «No conocido», «Conocido» y «Extra, no cuenta para el máximo».
	 */
	const preparedLegend = (parent: HTMLElement, cantrip = false) => {
		const legend = parent.createDiv("strakes-f-legend");
		const items = cantrip
			? ([
					["circle", false, "statblock.cantripUnknown"],
					["circle", true, "statblock.cantripKnown"],
					["star", true, "statblock.cantripExtra"],
				] as const)
			: ([
					["circle", false, "sbForm.legendUnprepared"],
					["circle", true, "sbForm.legendPrepared"],
					["star", true, "sbForm.spellAlways"],
				] as const);
		for (const [icon, on, key] of items) {
			const item = legend.createSpan("strakes-f-legend-item");
			setIcon(item.createSpan({ cls: `strakes-f-legend-icon${on ? " is-on" : ""}` }), icon);
			item.createSpan({ text: T(key) });
		}
	};

	/**
	 * Los máximos de un PJ (1.10, paso 9; maqueta V2): «Trucos conocidos 3 / [3]» y «Conjuros preparados 9 / [9]», con lo
	 * marcado delante (sin los siempre preparados), en el color de aviso si pasa del máximo.
	 */
	const spellMax = (r: HTMLElement, b: Obj, i: number, cantrips: boolean) => {
		const c = field(r, T(cantrips ? "sbForm.cantripsKnown" : "sbForm.spellsPrepared"));
		const count = c.createSpan("strakes-f-count");
		c.createSpan({ cls: "strakes-f-unit", text: "/" });
		input(c, b, cantrips ? "cantrips_max" : "prepared_max", { kind: "int", cls: "is-tiny" });
		refreshers.push((sb) => {
			const block = sb.spellcasting.find((x) => x.index === i);
			const n = block ? block.levels.filter((l) => (l.level === 0) === cantrips).reduce((s, l) => s + l.marks.filter((m) => m.prepared && !m.always).length, 0) : 0;
			const max = block ? (cantrips ? block.cantrips_max : block.prepared_max) : undefined;
			count.setText(String(n));
			count.toggleClass("is-over", max !== undefined && n > max);
		});
	};

	/**
	 * Un bloque de conjuros (maqueta V2): una tarjeta que se pliega, con su nombre; la fila de usos con «Plegable»; la
	 * descripción; característica, CD y ataque (con el calculado en gris; regla 1) y, en un PJ, los máximos; las listas y los
	 * niveles, cada uno con su fila de usos (con «Mostrar como», F9) y sus conjuros; y el texto final.
	 */
	const spellcastingEditor = (body: HTMLElement) => {
		const blocks = listAt(draft, "spellcasting");
		blocks.forEach((b, i) => {
			const mod = (d: Derived) => (typeof b.ability === "string" ? d.mods[b.ability as Ability] : undefined);
			const dcOf = (d: Derived) => {
				const m = mod(d);
				return m !== undefined && d.pbNum !== undefined ? 8 + d.pbNum + m : undefined;
			};
			const attackOf = (d: Derived) => {
				const m = mod(d);
				return m !== undefined && d.pbNum !== undefined ? d.pbNum + m : undefined;
			};
			const card = foldCard(body, b, `spell:${i}`, {
				name: (el) => void input(field(el, T("sbForm.name"), "is-grow"), b, "name", { placeholder: tk("statblock.spellcastingName"), cls: "is-wide" }),
				title: () => display(b.name).trim() || tk("statblock.spellcastingName"),
				// Plegada: la característica, la CD y el ataque (los escritos o los calculados).
				summary: (_sb, d) => {
					const dc = typeof b.dc === "number" ? b.dc : dcOf(d);
					const attack = typeof b.attack === "number" ? b.attack : attackOf(d);
					return [
						typeof b.ability === "string" && (ABILITIES as readonly string[]).includes(b.ability) ? tk(`sbAttack.ability.${b.ability}`) : "",
						dc !== undefined ? `${T("sbForm.dc")} ${dc}` : "",
						attack !== undefined ? signed(attack) : "",
					]
						.filter(Boolean)
						.join(" · ");
				},
				buttons: (el) => void cardButtons(el, blocks, i, "spellcasting"),
			});
			// «En guarida», solo si el statblock tiene guarida (1.10, paso 7); un PJ no la tiene aunque la nota la conserve (11c.6).
			usesRow(card, b, { lair: draft.lair === true && !pc, display: true, fold: true });
			// En un PJ, su origen (paso 11c.7e; maqueta del 11c.7, §8): el mismo campo que en las entradas, en el mismo sitio.
			if (pc) originFields(card, b);
			textarea(field(card, T("sbForm.description"), "is-grow"), b, "text");
			const st = mark(row(card), `spell:${i}:stats`);
			keySelect(field(st, T("sbForm.ability")), b, "ability", [["", "—"], ...ABILITIES.map((a): [string, string] => [a, tk(`sbAttack.ability.${a}`)])]);
			input(field(st, T("sbForm.dc")), b, "dc", { kind: "int", cls: "is-tiny", computed: (_sb, d) => display(dcOf(d)) });
			input(field(st, T("sbForm.spellAttackBonus")), b, "attack", {
				kind: "int",
				cls: "is-tiny",
				computed: (_sb, d) => {
					const a = attackOf(d);
					return a !== undefined ? signed(a) : "";
				},
			});
			if (pc) {
				spellMax(st, b, i, true);
				spellMax(st, b, i, false);
			}

			// Las listas, con su fila de usos («A voluntad» es una condición más) y sus conjuros.
			const lists = group(card, T("sbForm.lists"));
			const perDay = listAt(b, "per_day");
			perDay.forEach((p, j) => {
				const r = mark(lists.createDiv("strakes-f-spell-list"), `spell:${i}:perDay:${j}`);
				usesRow(r, p, { each: true, will: true, display: true, end: (el) => void cardButtons(el, perDay, j, `spellcasting.${i}.per_day`) });
				tags(field(r, T("sbForm.spells"), "is-grow"), p, "spells", spellTags());
			});
			addButton(row(lists, "strakes-f-buttons"), T("sbForm.addList"), () => perDay.push({ uses: 1, spells: [] }));

			// Los niveles: «Trucos, 1.º … 9.º», espacios y cuándo vuelven. En un PJ, cada conjuro con lo que tiene preparado.
			const levelsGroup = card.createDiv("strakes-f-group");
			const head = levelsGroup.createDiv("strakes-f-group-head");
			head.createDiv({ cls: "strakes-f-group-title", text: T("sbForm.levels") });
			if (pc) preparedLegend(head);
			const levels = listAt(b, "levels");
			levels.forEach((l, j) => {
				const r = mark(levelsGroup.createDiv("strakes-f-spell-list"), `spell:${i}:level:${j}`);
				// Los trucos, sin espacios, recuperación ni «Mostrar como» (paso 11c.7e; maqueta del 11c.7, §8; S6: lo escrito se
				// conserva) y, en un PJ, con la leyenda de sus marcas. Al cambiar el nivel, se redibuja.
				const cantrip = Number(l.level) === 0;
				usesRow(r, l, {
					key: "slots",
					// «Mostrar como» (1.10, paso 9b; maqueta 6.5): en la tarjeta, un nivel en contador va en celdas.
					display: true,
					bare: cantrip,
					lead: (el) => {
						select(field(el, T("sbForm.levelRow")), LEVELS, () => String(typeof l.level === "number" ? l.level : Number(l.level) || 0), (v) => (l.level = Number(v))).addEventListener("change", rerender);
						if (cantrip && pc) preparedLegend(el, true);
					},
					end: (el) => void cardButtons(el, levels, j, `spellcasting.${i}.levels`),
				});
				tags(field(r, T("sbForm.spells"), "is-grow"), l, "spells", { ...spellTags(), ...(pc ? { objects: { item: "spell", mark: preparedMark(Number(l.level) === 0) } } : {}) });
			});
			// Un nivel nuevo, el siguiente al más alto y sin recuperación (2026-12-14: se elige al rellenarlo).
			addButton(row(levelsGroup, "strakes-f-buttons"), T("sbForm.addLevel"), () =>
				levels.push({ level: levels.length ? Math.min(9, Math.max(...levels.map((x) => Number(x.level) || 0)) + 1) : 0, spells: [] }),
			);
			textarea(mark(field(card, T("sbForm.footer"), "is-grow"), `spell:${i}:footer`), b, "footer");
		});
		// La nueva, abierta.
		addButton(row(body, "strakes-f-buttons"), T("sbForm.addSpellcasting"), () => {
			const b: Obj = { name: "" };
			stash(b).open = true;
			blocks.push(b);
		});
	};

	// ------------------------------------------------------------ Entradas (maqueta de formularios V2; 1.10, paso 11c.3h)

	/** Las secciones de una entrada; la primera, «Suelta (sin sección)» (sin la casilla «Suelta» de antes). */
	const SECTION_OPTIONS: [string, string][] = [["", T("sbForm.entryNoSection")], ...ENTRY_SECTIONS.map((k): [string, string] => [k, tk(`statblock.section.${k}`)])];
	const isSection = (k: unknown): k is string => typeof k === "string" && (ENTRY_SECTIONS as readonly string[]).includes(k);
	const introTitle = (e: Obj) => T("sbForm.introOf", { section: isSection(e.kind) ? tk(`statblock.section.${e.kind}`) : "" });
	/** La introducción de la sección `kind` que no es `self`, si la hay: cada sección tiene una como mucho. */
	const introOf = (list: Obj[], kind: unknown, self?: Obj) => list.find((x) => x !== self && x.intro === true && x.kind === kind);
	/** Una línea en gris: lo que no está aquí, o lo que hace lo de encima. */
	const hint = (parent: HTMLElement, text: string) => parent.createDiv({ cls: "strakes-f-hint", text });

	/** El tipo de daño como se ve en el resumen de una tarjeta plegada: el del libro, en minúscula, o el propio. */
	const damageLabel = (type: string | undefined) =>
		!type ? "" : (DAMAGE_TYPES as readonly string[]).includes(type) ? tk(`statblock.damage.${type}`).toLocaleLowerCase(contentLanguage()) : type;

	/**
	 * Lo que se ve de una entrada plegada (maqueta V2, «Con la tarjeta plegada»): su sección y, según su tipo, el bonificador
	 * y el primer daño de un ataque, o la salvación y su CD; detrás, sus usos y su recuperación. De una introducción, sus usos y
	 * su recuperación (en las legendarias, sin ninguna, por ronda).
	 */
	const entrySummary = (i: number, sb: Statblock, d: Derived): string => {
		const e = sb.entries.find((x) => x.list === "entries" && x.index === i);
		if (!e) return "";
		const out: string[] = [];
		if (!e.intro) out.push(e.kind && !e.loose ? tk(`statblock.section.${e.kind}`) : T("sbForm.entryLoose"));
		const c = calc(sb, d);
		if (e.attack) {
			const a = e.attack;
			out.push(T("sbForm.kindAttack"), signed(attackBonus(a, c)));
			const part = a.damage[0]?.parts[0];
			if (part?.dice) {
				const m = mod(c, a.ability);
				const avg = partAverage(part, m);
				const dice = /d/.test(part.dice) ? ` (${partDice(part, m)})` : "";
				out.push(`${avg}${dice} ${damageLabel(part.type)}`.trim());
			}
		}
		if (e.save) {
			const s = e.save;
			const dc = saveDc(s, c);
			const names = s.checks.map((x) => ((ABILITIES as readonly string[]).includes(x) ? tk(`sbAttack.ability.${x}`) : x in SKILLS ? tk(`statblock.skill.${x}`) : x));
			out.push([T("sbForm.kindSave"), names.join(T("sbForm.orJoin")), dc !== undefined ? `${T("sbForm.dc")} ${dc}` : ""].filter(Boolean).join(" "));
		}
		if (e.uses) out.push(T("sbForm.summaryUses", { count: e.uses }));
		const recovery = e.recovery.map((r) => recoveryLabel(conditionValue(r)));
		if (e.intro && e.kind === "legendary_actions" && !recovery.length) recovery.push(recoveryLabel("round"));
		out.push(...recovery);
		return out.filter(Boolean).join(" · ");
	};

	/**
	 * En un ataque, el nombre sugiere las armas (1.6, paso 7b; desde la 1.7, también las propias y con sus cambios, sin las
	 * ocultas): elegir una rellena el ataque (escribir, no) y guarda el nombre como su marca, `{@weapon Espada Larga}` (maqueta
	 * 3.3): el nombre del ataque es un enlace a su ficha. Para quitar el vínculo, se borra la marca.
	 */
	const weaponSuggest = (name: HTMLInputElement, e: Obj, attack: Obj) => {
		const weapons = () => allWeapons(settings);
		new OptionSuggest(app, name, () => weapons().map((w) => ({ value: w.id, label: w.name })), (id, label) => {
			const w = weapons().find((x) => x.id === id);
			if (!w) return;
			e.name = `{@weapon ${label}}`;
			const sb = readStatblock(draft, ctx.fallbackName);
			fillAttackFrom(attack, w, sb.scores, weaponProficientIn(w, sb.weapon_proficiencies, settings));
			stashed.delete(attack);
			changed();
			rerender();
		});
	};

	type EntryType = "text" | "attack" | "save" | "intro";
	/**
	 * El tipo de una entrada: Simple | Ataque | Salvación | Introducción (botones juntos: se elige uno, P26). Lo que se quita
	 * al cambiarlo (el ataque o la salvación) vuelve si se elige otra vez mientras la nota siga abierta. «Introducción» no se
	 * puede elegir en una entrada suelta ni si su sección ya tiene una: el botón lo dice al pasar el ratón y al pulsarlo.
	 */
	const typeSelector = (card: HTMLElement, list: Obj[], e: Obj, type: EntryType) => {
		const seg = card.createDiv("strakes-segmented strakes-sb-kind");
		const set = (to: EntryType) => {
			if (to === type) return;
			const keep = stashed.get(e) ?? {};
			if (e.attack !== undefined) keep.attack = e.attack;
			if (e.save !== undefined) keep.save = e.save;
			stashed.set(e, keep);
			delete e.attack;
			delete e.save;
			delete e.intro;
			if (to === "attack") e.attack = isObj(keep.attack) ? keep.attack : { kind: "melee", damage: [{ parts: [{ dice: "" }] }] };
			if (to === "save") e.save = isObj(keep.save) ? keep.save : { ability: "dex" };
			if (to === "intro") e.intro = true;
			changed();
			rerender();
		};
		// Por qué no puede ser introducción: un texto al pasar el ratón y otro, con su punto, para el aviso al pulsarlo (X15).
		const blocked = e.loose === true || !isSection(e.kind) ? "introLoose" : introOf(list, e.kind, e) ? "introTaken" : null;
		for (const [k, label] of [
			["text", T("sbForm.kindText")],
			["attack", T("sbForm.kindAttack")],
			["save", T("sbForm.kindSave")],
			["intro", T("sbForm.kindIntro")],
		] as const) {
			const b = seg.createEl("button", { text: label });
			b.toggleClass("is-active", type === k);
			const off = k === "intro" && type !== "intro" && !!blocked;
			if (off && blocked) {
				b.addClass("is-disabled");
				b.setAttr("aria-disabled", "true");
				b.setAttr("aria-label", T(`sbForm.${blocked}`));
			}
			b.addEventListener("click", (ev) => {
				ev.preventDefault();
				if (off && blocked) notify(T(`sbForm.${blocked}Notice`));
				else set(k);
			});
		}
	};

	/** Los usos con nombre de una entrada (antes, contadores): una tabla con los nombres de las columnas una vez, arriba. */
	const namedUses = (card: HTMLElement, e: Obj, i: number) => {
		if (!Array.isArray(e.counters) || !e.counters.length) return;
		const counters = listAt(e, "counters");
		const grid = group(card, T("sbForm.namedUses")).createDiv("strakes-f-table strakes-f-named-uses");
		grid.setCssProps({ "--strakes-f-columns": "minmax(6em, 1fr) 3.5em minmax(8em, 1.4fr) minmax(7em, 10em) auto auto" });
		for (const k of ["sbForm.name", "sbForm.uses", "sbForm.recovery", "sbForm.usesDisplay"] as const) grid.createDiv({ cls: "strakes-f-label", text: T(k) });
		grid.createDiv({ cls: "strakes-f-label is-center", text: T("sbForm.rowBreak") });
		grid.createDiv();
		counters.forEach((c, j) => {
			input(grid, c, "name", { links: true });
			input(grid, c, "uses", { kind: "int", cls: "is-tiny" });
			recoveryChips(grid.createDiv("strakes-f-cell strakes-f-recovery-cell"), c, false);
			usesDisplay(grid, c);
			rowBreak(grid, c);
			// Lo gastado sigue a cada uno al moverlo o eliminarlo.
			cardButtons(grid.createDiv("strakes-f-cell"), counters, j, `entries.${i}.counters`);
		});
	};

	/**
	 * «Salto de fila» (1.10, paso 11c.7b; maqueta del 11c.7, §3, J4): la casilla de la columna de los datos destacados y de los
	 * usos con nombre; en la fila de «Datos en grande», lo que sigue va en otra fila. Solo se guarda marcada.
	 */
	const rowBreak = (grid: HTMLElement, x: Obj) =>
		check(grid.createDiv("strakes-f-cell is-center"), "", () => x.break === true, (v) => (v ? (x.break = true) : delete x.break)).setAttr("aria-label", T("sbForm.rowBreak"));

	/** Los datos destacados (1.10, paso 7c): Etiqueta y Valor, en una tabla. Solo se ven en las tarjetas con «Datos en grande». */
	const highlightsTable = (card: HTMLElement, e: Obj) => {
		if (!Array.isArray(e.highlights) || !e.highlights.length) return;
		const highlights = listAt(e, "highlights");
		const grid = group(card, T("sbForm.highlights")).createDiv("strakes-f-table strakes-f-highlights");
		grid.setCssProps({ "--strakes-f-columns": "minmax(0, 1fr) minmax(0, 1fr) auto auto" });
		for (const k of ["sbForm.datumLabel", "sbForm.datumValue"] as const) grid.createDiv({ cls: "strakes-f-label", text: T(k) });
		grid.createDiv({ cls: "strakes-f-label is-center", text: T("sbForm.rowBreak") });
		grid.createDiv();
		highlights.forEach((h, j) => {
			input(grid, h, "label", { links: true });
			input(grid, h, "value", { links: true });
			rowBreak(grid, h);
			cardButtons(grid.createDiv("strakes-f-cell"), highlights, j);
		});
	};

	/**
	 * Las opciones de clase (1.10, paso 8): Título y Elegidas («2 / [3]», como los conjuros preparados; en el color de aviso si
	 * pasa del máximo) y una tabla: Elegida, Nombre, Texto (crece hacia abajo) y, al final, ⊕ («Añadir usos», si no los tiene),
	 * subir, bajar y eliminar. Con usos, su fila de usos debajo de la opción, con su ×.
	 */
	const optionsTable = (card: HTMLElement, e: Obj, i: number) => {
		if (!isObj(e.options)) return;
		const opts = e.options;
		const items = listAt(opts, "items");
		const path = `entries.${i}.options.items`;
		const hasUses = (x: Obj) => ["uses", "uses_lair", "recovery", "uses_display"].some((k) => x[k] !== undefined);
		const g = group(card, T("sbForm.options"));
		const head = row(g);
		head.addClass("strakes-f-options-head");
		input(field(head, T("sbForm.optionsTitle"), "is-grow"), opts, "title", { links: true, placeholder: tk("statblock.optionsTitle") });
		const chosen = field(head, T("sbForm.optionsChosenLabel"));
		const count = chosen.createSpan("strakes-f-count");
		chosen.createSpan({ cls: "strakes-f-unit", text: "/" });
		const max = input(chosen, opts, "max", { kind: "int", cls: "is-tiny" });
		const recount = () => {
			const n = items.filter((x) => x.chosen === true).length;
			count.setText(String(n));
			count.toggleClass("is-over", typeof opts.max === "number" && opts.max > 0 && n > opts.max);
		};
		max.addEventListener("input", recount);
		// «En la fila de datos» y «Salto de fila después» (1.10, paso 11c.7b; maqueta del 11c.7, §2), como «Mostrar como»: sin
		// elegir, lo de la plantilla («Opciones elegidas»).
		select(
			field(head, T("sbForm.optionsDataRow")),
			[
				["", T("sbForm.usesDisplayTemplate")],
				...(["none", "max", "chosen", "both"] as const).map((v): [string, string] => [v, T(`templateEditor.opt.optionsData${v[0].toUpperCase()}${v.slice(1)}` as TranslationKey)]),
			],
			() => (typeof opts.data_row === "string" ? opts.data_row : ""),
			(v) => (v ? (opts.data_row = v) : delete opts.data_row),
		);
		// «Salto de fila», como en los datos destacados y los usos con nombre (pedido al probarlo): la casilla con su nombre
		// encima, en la misma fila; el título se estrecha hasta un mínimo para que todo quepa (`styles.css`).
		check(field(head, T("sbForm.rowBreak"), "is-center"), "", () => opts.break === true, (v) => (v ? (opts.break = true) : delete opts.break)).setAttr("aria-label", T("sbForm.rowBreak"));
		// La × quita el bloque entero, con lo gastado de sus opciones (pedido al probar el 11c.3h1).
		iconRemove(head, () => {
			delete e.options;
			ctx.remapUsed(path, () => null);
		}).setAttr("aria-label", T("sbForm.removeOptions"));
		if (!items.length) return recount();
		const grid = g.createDiv("strakes-f-table strakes-f-options");
		grid.setCssProps({ "--strakes-f-columns": "auto minmax(6em, 1fr) minmax(8em, 2fr) auto" });
		grid.createDiv({ cls: "strakes-f-label is-center", text: T("sbForm.optionChosen") });
		grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.name") });
		grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.optionText") });
		grid.createDiv();
		items.forEach((x, j) => {
			const box = check(grid.createDiv("strakes-f-cell is-center"), "", () => x.chosen === true, (v) => (v ? (x.chosen = true) : delete x.chosen), recount);
			box.setAttr("aria-label", T("sbForm.optionChosen"));
			input(grid, x, "name", { links: true });
			// Sus botones de resaltar, atenuar y enlazar, en una barrita sobre el campo (A2 de la revisión final del 11c; antes, en la
			// cabecera de la columna: con el teclado no se llegaba y, con muchas, quedaba fuera de la vista).
			growText(grid, x, "text", "", "buttons", "float", true);
			const buttons = grid.createDiv("strakes-f-cell");
			if (!hasUses(x)) {
				const add = buttons.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("sbForm.addUses") } });
				setIcon(add, "circle-plus");
				add.addEventListener("click", (ev) => {
					ev.preventDefault();
					x.uses = 1;
					changed();
					rerender();
				});
			}
			cardButtons(buttons, items, j, path);
			if (!hasUses(x)) return;
			// Sus usos, debajo y a lo ancho de la tabla; la × los quita, con lo gastado (la opción se queda).
			const sub = group(grid.createDiv("strakes-f-option-uses"), T("sbForm.optionUses", { name: plainTags(display(x.name)) || T("sbForm.optionUnnamed", { n: j + 1 }) }));
			usesRow(sub, x, {
				display: true,
				end: (r) =>
					void iconRemove(r, () => {
						for (const k of ["uses", "uses_lair", "recovery", "uses_display"]) delete x[k];
						ctx.remapUsed(path, (n) => (n === j ? null : n));
					}),
			});
		});
		recount();
	};

	/**
	 * Una entrada (maqueta de formularios V2, «Entradas», con el orden de la V2.5 A): una tarjeta que se pliega, con su nombre
	 * arriba; la fila de usos; Sección (y Origen, en un PJ); el tipo con sus campos; los usos con nombre, los datos destacados,
	 * el texto (en un ataque o una salvación, «Texto detrás», con sus campos) y las opciones; y los botones de añadir. Una
	 * introducción no tiene nombre, plegable, origen, ni nada de lo que se añade.
	 */
	const entryCard = (body: HTMLElement, list: Obj[], e: Obj, i: number) => {
		const intro = e.intro === true;
		const type: EntryType = intro ? "intro" : isObj(e.attack) ? "attack" : isObj(e.save) ? "save" : "text";
		const card = foldCard(body, e, `entry:entries:${i}`, {
			name: (el) => {
				if (intro) {
					el.createDiv({ cls: "strakes-f-card-title strakes-f-card-fixed", text: introTitle(e) });
					return;
				}
				const name = input(field(el, T("sbForm.name"), "is-grow"), e, "name", { cls: "is-wide" });
				if (isObj(e.attack)) weaponSuggest(name, e, e.attack);
			},
			title: () => (intro ? introTitle(e) : plainTags(display(e.name)).trim() || T("sbForm.entryUnnamed")),
			summary: (sb, d) => entrySummary(i, sb, d),
			buttons: (el) => void cardButtons(el, list, i, "entries"),
		});
		// La fila de usos: «En guarida», solo con «Guarida» (en Desafío); «Plegable», salvo en una introducción.
		usesRow(card, e, { lair: draft.lair === true && !pc, display: true, fold: !intro });
		if (intro && draft.lair !== true && !pc) hint(card, T("sbForm.introLairHint"));
		// Sección y, en un PJ, el origen. Una introducción no puede ser suelta ni ir a una sección que ya tenga la suya.
		const where = row(card, "strakes-f-where");
		const sections = intro ? SECTION_OPTIONS.filter(([k]) => k && !introOf(list, k, e)) : SECTION_OPTIONS;
		select(field(where, T("sbForm.entrySection")), sections, () => (e.loose === true ? "" : display(e.kind)), (v) => {
			delete e.loose;
			if (v) e.kind = v;
			else delete e.kind;
		}).addEventListener("change", rerender);
		if (pc && !intro) originFields(where, e);
		if (!intro && type === "attack") weaponTableCheck(where, e);
		// La primera entrada legendaria, mientras no haya introducción: sin usos.
		const legendaryAt = list.findIndex((x) => x.kind === "legendary_actions" && x.intro !== true && x.loose !== true);
		if (legendaryAt === i && !introOf(list, "legendary_actions")) hint(card, T("sbForm.legendaryNoUses"));
		typeSelector(card, list, e, type);
		if (intro) hint(card, T("sbForm.introHint"));
		const withFields = type === "attack" || type === "save";
		// El texto, con su tipo. En la introducción de las legendarias, sin escribir, el del libro (en gris, y en la hoja). En
		// un ataque o una salvación, «Texto detrás», con sus campos (maqueta V2).
		const text = (parent: HTMLElement = card) =>
			void textarea(
				field(parent, T(withFields ? "sbForm.textAfterLabel" : "sbForm.textLabel"), "is-grow"),
				e,
				"text",
				intro && e.kind === "legendary_actions"
					? (sb) => {
							const read = sb.entries.find((x) => x.list === "entries" && x.index === i);
							return legendaryIntro(sb, read?.uses, read?.uses_lair);
						}
					: undefined,
			);
		if (type === "attack") attackEditor(card.createDiv("strakes-sb-subcard"), e, text);
		if (type === "save") saveEditor(card.createDiv("strakes-sb-subcard"), e, "save", text);
		if (intro) return text();
		namedUses(card, e, i);
		highlightsTable(card, e);
		if (!withFields) text();
		optionsTable(card, e, i);
		const adds = row(card, "strakes-f-buttons");
		addButton(adds, T("sbForm.addNamedUses"), () => listAt(e, "counters").push({ name: "" }));
		addButton(adds, T("sbForm.addHighlight"), () => listAt(e, "highlights").push({ label: "" }));
		addButton(adds, T("sbForm.addClassOption"), () => listAt(objAt(e, "options"), "items").push({ name: "" }));
	};

	/** Las entradas (1.6, paso 6): una sola lista, en el orden en que se ven. Una nueva, de la sección de la última y abierta. */
	const entriesEditor = (body: HTMLElement) => {
		const list = listAt(draft, "entries");
		list.forEach((e, i) => entryCard(body, list, e, i));
		addButton(row(body, "strakes-f-buttons"), T("sbForm.addEntry"), () => {
			const last = list[list.length - 1]?.kind;
			const e: Obj = { ...(isSection(last) ? { kind: last } : {}), name: "", text: "" };
			stash(e).open = true;
			list.push(e);
		});
	};

	// ------------------------------------------------------------ Bestiario o Fuente

	/** La fuente: sugiere las que ya se usan en otras notas (regla 2). */
	const sourceField = (el: HTMLElement) => void suggestField(field(el, T("sbForm.source"), "is-grow"), draft, "source", usedElsewhere((fm) => textsOf(fm.source)), "is-wide");

	const bestiary = (h: Host<FormVis>) => {
		const label = (prefix: string, ids: string[]) => (x: string) => (ids.includes(x.toLowerCase()) ? tk(`${prefix}.${x.toLowerCase()}`) : x);
		h.line([
			{ vis: "source", target: "source", cls: "is-grow", build: sourceField },
			// Un número o un texto, como en los conjuros (F12).
			{ vis: "page", target: "page", build: (el) => void input(field(el, T("sbForm.page")), draft, "page", { kind: "numOrText", cls: "is-tiny" }) },
		]);
		one(h, "habitat", "habitat", (el) =>
			void tags(field(el, T("sbForm.habitat"), "is-grow"), draft, "habitat", {
				label: label("sbForm.habitatName", HABITATS),
				suggest: () => HABITATS.map((x) => ({ value: x, label: tk(`sbForm.habitatName.${x}`) })),
			}),
		);
		one(h, "treasure", "treasure", (el) =>
			void tags(field(el, T("sbForm.treasure"), "is-grow"), draft, "treasure", {
				label: label("sbForm.treasureName", TREASURES),
				suggest: () => TREASURES.map((x) => ({ value: x, label: tk(`sbForm.treasureName.${x}`) })),
			}),
		);
	};

	/** Un PJ (maqueta V2): solo la fuente, en una sección con ese nombre. */
	const pcSource = (h: Host<FormVis>) => one(h, "source", "source", sourceField);

	// ------------------------------------------------------------ las secciones

	const config = (h: Host<FormVis>) =>
		h.line([
			{
				vis: "always",
				build: (el) => {
					// Plantilla (propiedad `layout`), por nombre. Una que ya no existe (borrada o renombrada) se sigue ofreciendo,
					// para que se vea qué tiene escrito la nota; mientras, se dibuja con la general. Al cambiarla, cambia qué se ve.
					const templates = allTemplates(settings).map((t): [string, string] => [t.name, t.name]);
					const current = typeof draft.layout === "string" ? draft.layout : "";
					if (current && !templates.some(([n]) => n === current)) templates.push([current, current]);
					select(field(el, T("sbForm.template")), [["", T("sbForm.templateDefault", { name: defaultTemplate(settings).name })], ...templates], () => display(draft.layout), (v) =>
						v ? (draft.layout = v) : delete draft.layout,
					).addEventListener("change", rerender);
				},
			},
			{
				vis: "always",
				build: (el) =>
					void select(
						field(el, T("sbForm.columns")),
						[
							["", T("sbForm.columnsDefault")],
							["1", T("settings.oneColumn")],
							["2", T("settings.twoColumns")],
							["3", T("settings.threeColumns")],
							["4", T("settings.fourColumns")],
						],
						() => display(draft.columns),
						(v) => (v ? (draft.columns = Number(v)) : delete draft.columns),
					),
			},
			{
				vis: "always",
				cls: "is-end",
				build: (el) => void iconButton(el, "layout-template", T("main.openTemplateEditor"), () => void openTemplateEditor(plugin, "statblock", ctx.file ? { file: ctx.file, draft } : undefined)),
			},
		]);

	const hasValue = (...keys: string[]) => keys.some((k) => display(draft[k]).trim() !== "");
	const listed = (k: string) => Array.isArray(draft[k]) && (draft[k] as unknown[]).length > 0;
	const entries = listAt(draft, "entries");
	// Un PJ (1.10, paso 2): Clases en lugar de Desafío, sin las acciones legendarias y, en lugar del bestiario, la fuente.
	const sections: FormSection<FormVis>[] = [
		{ key: "sbForm.section.config", target: "config", build: config },
		{ key: "sbForm.section.general", target: "general", build: general },
		pc ? { key: "sbForm.section.classes", target: "classes", build: classes } : { key: "sbForm.section.challenge", target: "challenge", build: challenge },
		{ key: "sbForm.section.combat", target: "combat", build: combat },
		{ key: "sbForm.section.abilities", target: "abilities", build: abilities },
		{ key: "sbForm.section.proficiencies", target: "proficiencies", build: proficiencies },
		{ key: "sbForm.section.gear", target: "gear", build: gear },
		{ key: "sbForm.section.senses", target: "senses", build: senses },
		{ key: "sbForm.section.defenses", target: "defenses", build: defenses },
		{
			key: "statblock.section.spellcasting",
			target: "spellcasting",
			empty: !listAt(draft, "spellcasting").length,
			build: (h) => h.line([{ vis: "spellcasting", cls: "is-grow is-column", build: spellcastingEditor }]),
		},
		{ key: "sbForm.section.entries", target: "entries", empty: !entries.length, build: (h) => h.line([{ vis: "always", cls: "is-grow is-column", build: entriesEditor }]) },
		// Las legendarias y de guarida ya no tienen sección: sus usos y su introducción son una entrada «Introducción» (11c.3h).
		pc
			? { key: "sbForm.section.source", target: "bestiary", empty: !hasValue("source"), build: pcSource }
			: { key: "sbForm.section.bestiary", target: "bestiary", empty: !hasValue("source", "page") && !listed("habitat") && !listed("treasure"), build: bestiary },
	];

	kit.renderSections(sections, (v) => shownBy(usage, v), showAll, false);
}
