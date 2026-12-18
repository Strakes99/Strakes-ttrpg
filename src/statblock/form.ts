import { Menu, setIcon, type TFile } from "obsidian";
import { conditionKind, conditionValue, readCondition, Recovery, RECOVERY_DICE, RECOVERY_WORDS, RecoveryWord } from "./recovery";
import { contentLanguage, T, TranslationKey } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { brokenSpellOptions } from "../links/linkSuggestions";
import { abilityMod, averageHp, Derived, derive, signed, signedValue } from "./compute";
import {
	ABILITIES,
	Ability,
	AREA_SHAPES,
	ARMOR_TRAINING,
	ATTACK_KINDS,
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
	composeAlignment,
	creatureRef,
	DEFAULT_LEGENDARY_USES,
	legendaryIntro,
	parseAlignment,
	plainTags,
	spellItemFromInput,
	spellItemLabel,
	toolFromInput,
	toolName,
} from "./layout";
import { Draft } from "./notes";
import { IndexMove, removeMove } from "./uses";
import { notify } from "../ui/notify";
import { createFormKit, display, FormSection, Host, isObj, listAt, Obj, objAt, OptionSuggest, parseIntOrUndefined, Slot, stringsAt, SuggestOption, tk } from "./formKit";
import { allTemplates, defaultTemplate, templateFor } from "./template";
import { openTemplateEditor } from "./TemplateEditorView";
import { attackBonus, partAverage, PhraseContext, saveDc } from "./attacks";
import { FormVis, shownBy, templateUsage } from "./formVisibility";
import { fillAttackFrom, WEAPON_IDS, weaponId } from "./weapons";
import { allArmors, allWeapons, findWeapon, gearArmorClass, gearMark, markedWeapon, missingWeaponAttacks, weaponProficientIn } from "./equipment";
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
	// Las piezas, compartidas con el formulario de conjuros (1.8, paso 5; `formKit.ts`).
	const kit = createFormKit<[Statblock, Derived]>({
		app,
		container,
		changed: () => ctx.changed(),
		rerender: () => ctx.rerender(),
		openSections: ctx.openSections,
		remapUsed: (list, move) => ctx.remapUsed(list, move),
		compute: () => {
			const sb = readStatblock(draft, ctx.fallbackName);
			return [sb, derive(sb, true)];
		},
		linkName: true,
		links: { plugin, file: () => ctx.file, draft: () => draft, creature: () => creatureRef(readStatblock(draft, ctx.fallbackName)) },
	});
	// Las normas de la maqueta de formularios V2 (1.10, paso 11c.3g), como el de conjuros.
	container.addClass("is-v2");
	const { refreshers, peers, changed, rerender, mark, fieldRow, lab, input, textarea, check, boolCheck, select, keySelect, intField, tags, suggestField, cardButtons, addButton, iconButton, iconRemove, field, group, row, distanceField } = kit;

	/** Personaje jugador (1.10, paso 2). */
	const pc = draft.pc === true;
	// Lo que muestra la plantilla del statblock.
	const usage = templateUsage(templateFor(settings, typeof draft.layout === "string" ? draft.layout : undefined));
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
			const l = host.createEl("label", { cls: "strakes-sb-check", attr: { "aria-label": title } });
			const cb = l.createEl("input", { type: "checkbox" });
			cb.title = title;
			return cb;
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
	 * El nombre de una columna que se abrevia si no cabe (regla 4 de «Nombres»): «Competencia» o «C». Cuál se ve lo decide
	 * el ancho de su tabla (CSS).
	 */
	const fitLabel = (parent: HTMLElement, long: string, short: string, cls = "") => {
		const l = parent.createDiv(`strakes-f-label strakes-f-fit ${cls}`.trim());
		l.createSpan({ cls: "is-long", text: long });
		l.createSpan({ cls: "is-short", text: short });
		return l;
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
	const USES_VIEWS: [string, string][] = [["", T("sbForm.usesDisplayTemplate")], ...USES_DISPLAYS.map((d): [string, string] => [d, T(`sbForm.usesDisplay${d === "boxes" ? "Boxes" : "Counter"}`)])];
	/** Plegable o no (1.9.3), en las entradas y en los bloques de conjuros. */
	const FOLDS: [string, string][] = [
		["", T("sbForm.foldNo")],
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
		},
	): HTMLElement => {
		const r = row(parent, "strakes-f-uses");
		o.lead?.(r);
		const uses = input(field(r, o.key === "slots" ? T("sbForm.slots") : T("sbForm.uses")), obj, o.key ?? "uses", { kind: "int", cls: "is-tiny" });
		if (o.lair) input(field(r, T("sbForm.usesLair")), obj, "uses_lair", { kind: "int", cls: "is-tiny" });
		const each = o.each ? boolCheck(r, T("sbForm.each"), obj, "each") : undefined;
		const rec = field(r, T("sbForm.recovery"), "is-grow strakes-f-recovery");
		const raw = (): unknown[] => (Array.isArray(obj.recovery) ? obj.recovery : obj.recovery === undefined || obj.recovery === null || obj.recovery === "" ? [] : [obj.recovery]);
		const isWill = (x: unknown) => typeof x === "string" && x.trim().toLowerCase() === "will";
		const will = raw().some(isWill);
		raw().forEach((x, i) => {
			const c = readCondition(x);
			const chip = rec.createSpan("strakes-sb-tag");
			chip.createSpan({ text: isWill(x) ? recoveryLabel("will") : c ? recoveryLabel(conditionValue(c)) : display(x) });
			const rm = chip.createSpan({ cls: "strakes-sb-tag-remove", attr: { "aria-label": T("sbForm.remove") } });
			setIcon(rm, "x");
			rm.addEventListener("click", () => {
				const rest = raw().filter((_y, j) => j !== i);
				if (rest.length) obj.recovery = rest;
				else delete obj.recovery;
				changed();
				rerender();
			});
		});
		const kinds = new Set(raw().map((x) => readCondition(x)).filter((c): c is Recovery => !!c).map(conditionKind));
		const options: (string | number)[] = will ? [] : RECOVERY_OPTIONS.filter((v) => !kinds.has(conditionKind(readCondition(v) as Recovery)));
		if (o.will && !raw().length) options.unshift("will");
		if (options.length) {
			const add = rec.createEl("button", { cls: "strakes-sb-add", text: T("sbForm.recoveryAdd"), attr: { "aria-label": T("sbForm.recoveryAddLabel") } });
			add.addEventListener("click", (ev) => {
				ev.preventDefault();
				const menu = new Menu();
				for (const v of options)
					menu.addItem((it) =>
						it.setTitle(recoveryLabel(v)).onClick(() => {
							obj.recovery = v === "will" ? ["will"] : [...raw(), v];
							changed();
							rerender();
						}),
					);
				menu.showAtMouseEvent(ev);
			});
		}
		// «A voluntad»: sin usos ni «cada uno» (desactivados en su sitio; lo escrito se conserva). Una lista sin usos tiene uno
		// (lo que dibuja el statblock), salvo con solo recarga de dado.
		uses.disabled = will;
		if (each) each.disabled = will;
		const onlyDice = kinds.size === 1 && kinds.has("dice");
		if (o.each) uses.placeholder = will || onlyDice ? "" : "1";
		if (o.display) select(field(r, T("sbForm.usesDisplay")), USES_VIEWS, () => display(obj.uses_display), (x) => (x ? (obj.uses_display = x) : delete obj.uses_display));
		if (o.fold) keySelect(field(r, T("sbForm.collapsible")), obj, "collapsible", FOLDS);
		o.end?.(r);
		return r;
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
		const toggle = head.createEl("button", { cls: "clickable-icon strakes-f-fold" });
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
			setIcon(toggle, open ? "chevron-down" : "chevron-right");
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
	const originRow = (parent: HTMLElement, e: Obj) => {
		const r = fieldRow(parent, "strakes-sb-origin");
		lab(r, T("sbForm.origin"));
		const origin = isObj(e.origin) ? e.origin : undefined;
		const type = typeof origin?.type === "string" ? origin.type : "";
		select(r, ORIGINS, () => type, (v) => {
			if (!v) {
				delete e.origin;
				return;
			}
			// Lo de cada tipo se queda solo si sirve al nuevo.
			const keep = ({ class: "class", subclass: "subclass", feat: "name" } as Record<string, string>)[v];
			const value = keep ? origin?.[keep] : undefined;
			e.origin = { type: v, ...(keep && typeof value === "string" ? { [keep]: value } : {}) };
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
			const now = origin[key];
			if (names.length > 1) select(r, names.map((c): [string, string] => [c, c]), () => (typeof now === "string" ? now : names[0]), (v) => (origin[key] = v));
		}
		if (type === "feat") input(r, origin, "name", { placeholder: T("sbForm.originFeatName") });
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
					const r = row(group(el, tk("statblock.initiative")));
					profChecks(
						field(r, T("sbForm.proficient"), "is-center"),
						() => readProf(draft.initiative_proficiency),
						(p) => (p === "none" ? delete draft.initiative_proficiency : (draft.initiative_proficiency = p)),
						field(r, T("sbForm.expertise"), "is-center"),
					);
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
		const cols = { score: 2, mod: 3, prof: 5, exp: 6, save: 7 };
		const ROW0 = 3;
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
		if (real("saves")) {
			at(mark(grid.createDiv({ cls: "strakes-f-group-title strakes-f-ability-saves", text: T("sbForm.saveColumn") }), "saves"), 1, cols.prof, 3);
			at(fitLabel(grid, T("sbForm.proficient"), T("sbForm.profShort"), "is-center strakes-f-fit-2"), 2, cols.prof);
			at(fitLabel(grid, T("sbForm.expertise"), T("sbForm.expShort"), "is-center strakes-f-fit-2"), 2, cols.exp);
			at(grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.value") }), 2, cols.save);
			ABILITIES.forEach((a, i) => {
				const c = at(grid.createDiv("strakes-f-cell is-center"), ROW0 + i, cols.prof);
				const p = at(grid.createDiv("strakes-f-cell is-center"), ROW0 + i, cols.exp);
				profChecks(c, () => saveProf(a), (v) => setSaveProf(a, v), p);
				const s = at(mark(grid.createDiv("strakes-f-cell"), "saves"), ROW0 + i, cols.save);
				input(s, saves, a, { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (d.saves[a] !== undefined ? signedValue(d.saves[a]) : "") });
			});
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
		const collator = new Intl.Collator(contentLanguage());
		const byName = (x: string, y: string) => collator.compare(tk(`statblock.skill.${x}`), tk(`statblock.skill.${y}`));
		const blocks = g.createDiv("strakes-f-skills");
		const block = (title: string, ids: string[]) => {
			const grid = blocks.createDiv("strakes-f-skill-block").createDiv("strakes-f-skill-table");
			grid.createDiv({ cls: "strakes-f-group-title", text: title });
			fitLabel(grid, T("sbForm.proficient"), T("sbForm.profShort"), "is-center");
			fitLabel(grid, T("sbForm.expertise"), T("sbForm.expShort"), "is-center");
			grid.createDiv({ cls: "strakes-f-label", text: T("sbForm.value") });
			for (const id of ids) {
				grid.createDiv({ cls: "strakes-f-skill-name", text: tk(`statblock.skill.${id}`) });
				const c = grid.createDiv("strakes-f-cell is-center");
				const p = grid.createDiv("strakes-f-cell is-center");
				profChecks(c, () => readProf(profs[id]), (v) => (v === "none" ? delete profs[id] : (profs[id] = v)), p);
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
		h.line([{ vis: "weaponProficiencies", build: (el) => void boolCheck(el, T("sbForm.weaponMastery"), draft, "weapon_mastery") }]);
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
				label: plainTags,
				suggest: () => [...allWeapons(settings).map((w) => ({ value: `{@weapon ${w.name}}`, label: w.name })), ...allArmors(settings).map((a) => ({ value: `{@armor ${a.name}}`, label: a.name }))],
				toValue: (x) => gearMark(x, settings),
				// 1.10, paso 3: los objetos pueden ser `{ item, attuned: true }`; en un PJ, el ✦ los sintoniza (F16: dice lo que hará).
				objects: { item: "item", ...(pc ? { flag: { key: "attuned", icon: "sparkle", label: T("sbForm.attune"), labelOn: T("sbForm.unattune") } } : {}) },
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

	/**
	 * Los objetivos (`obj.targets`), en el orden de la frase: «hasta» (desactivado con «cada»), cuántos (un número o
	 * «cada»), qué (criatura, objetivo o un texto) y la condición; con `withArea`, el área (solo en las salvaciones).
	 */
	const targetsEditor = (parent: HTMLElement, obj: Obj, withArea: boolean) => {
		const tg = objAt(obj, "targets");
		const r = fieldRow(parent);
		lab(r, T("sbForm.targets"));
		const upTo = boolCheck(r, T("sbForm.upTo"), tg, "up_to");
		const eachLabel = T("sbForm.targetsEach");
		const count = r.createEl("input", { type: "text", cls: "strakes-sb-input is-tiny" });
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
		suggestField(r, tg, "what", [
			{ value: "creature", label: T("sbForm.creature") },
			{ value: "target", label: T("sbForm.target") },
		]);
		lab(r, T("sbForm.targetsText"));
		input(r, tg, "text", { cls: "is-wide" });
		if (!withArea) return;
		const a = objAt(tg, "area");
		const ar = fieldRow(parent);
		lab(ar, T("sbForm.area"));
		keySelect(ar, a, "shape", [["", "—"], ...AREA_SHAPES.map((sh): [string, string] => [sh, T(`sbForm.shape.${sh}` as TranslationKey)])], () => (width.disabled = a.shape !== "line"));
		intField(ar, a, "size");
		ar.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.feet") });
		lab(ar, T("sbForm.width"));
		const width = intField(ar, a, "width");
		width.disabled = a.shape !== "line";
	};

	/**
	 * El daño (`obj[key]`): opciones unidas por «o» (cada una, un daño alternativo) y en cada una sus partes, unidas por
	 * «más». Cada parte: promedio (calculado en gris), dados, + la característica (en los ataques), extra, tipo (se
	 * escribe o se elige) y el texto de detrás. `attack`, para los promedios.
	 */
	const damageEditor = (parent: HTMLElement, obj: Obj, key: string, attack?: Obj) =>
		kit.damageEditor(parent, obj, key, {
			validDice: (text) => !!readDamagePart({ dice: text }),
			mod: !!attack,
			// El promedio delante, como en la frase («5 (1d6 + 2)»): vacío, muestra el calculado en gris.
			lead: (pr, p) => {
				const manual = intField(pr, p, "average");
				refreshers.push((sb) => {
					const a = attack ? readAttackRoll(attack) : undefined;
					const score = a?.ability ? sb.scores[a.ability] : undefined;
					const m = score === undefined ? 0 : abilityMod(score);
					// El calculado, aunque haya uno a mano (es el marcador del campo del promedio).
					const part = readDamagePart({ ...p, average: undefined });
					const value = part ? partAverage(part, m, a?.magic ?? 0) : undefined;
					manual.placeholder = value !== undefined ? String(value) : "";
				});
			},
			tail: (pr, p) => void input(pr, p, "text", { placeholder: T("sbForm.partTextPlaceholder"), cls: "is-wide" }),
		});

	/** Una salvación (`obj[key]`), en el orden de la frase: texto de antes, característica y CD, objetivos y área, si falla y si la supera. */
	const saveEditor = (parent: HTMLElement, obj: Obj, key: string) => {
		const sv = objAt(obj, key);
		if (!sv.ability || (Array.isArray(sv.ability) && !sv.ability.length)) sv.ability = "dex";
		input(fieldRow(parent), sv, "before", { placeholder: T("sbForm.before"), cls: "is-wide" });
		const r1 = fieldRow(parent);
		lab(r1, T("sbForm.saveAbility"));
		// Una característica (`ability: dex`) o dos que la criatura elige (`ability: [str, dex]`; 2026-12-07): «+ o…» añade
		// la segunda, distinta de la primera, y × la quita.
		const abilities = (): string[] => (Array.isArray(sv.ability) ? sv.ability.map((a) => display(a)) : [display(sv.ability)]);
		const setAbilities = (list: string[]) => (sv.ability = list.length > 1 ? list.slice(0, 2) : list[0]);
		const first = select(r1, abilityList(), () => abilities()[0] ?? "", (v) => {
			const [, second] = abilities();
			setAbilities(second && second !== v ? [v, second] : [v]);
		});
		const [, second] = abilities();
		if (second) {
			// Elegir en la primera la que había en la segunda deja una sola: se redibuja sin la segunda.
			first.addEventListener("change", () => window.setTimeout(rerender));
			const or = r1.createSpan("strakes-sb-or");
			or.createSpan({ cls: "strakes-sb-label", text: T("sbForm.or") });
			select(
				or,
				abilityList().filter(([a]) => a !== abilities()[0]),
				() => abilities()[1] ?? "",
				(v) => setAbilities([abilities()[0] ?? "dex", v]),
			);
			iconRemove(or, () => setAbilities([abilities()[0] ?? "dex"]));
		} else {
			const add = addButton(r1, T("sbForm.addOr"), () => {
				const one = abilities()[0] ?? "dex";
				setAbilities([one, one === "dex" ? "str" : "dex"]);
			});
			add.setAttr("title", T("sbForm.addOrHint"));
		}
		const dcGroup = r1.createSpan("strakes-sb-dc");
		lab(dcGroup, T("sbForm.dc"));
		keySelect(dcGroup, sv, "dc_ability", abilityList("—"));
		input(dcGroup, sv, "dc", {
			kind: "int",
			cls: "is-tiny",
			computed: (sb, d) => {
				const s2 = readSaveRoll(sv);
				const value = s2 ? saveDc({ ...s2, dc: undefined }, calc(sb, d)) : undefined;
				return value !== undefined ? String(value) : "";
			},
		});
		targetsEditor(parent, sv, true);
		const fail = objAt(sv, "fail");
		parent.createDiv({ cls: "strakes-sb-label", text: T("sbForm.onFail") });
		const failBox = parent.createDiv("strakes-sb-subfield");
		damageEditor(failBox, fail, "damage");
		input(fieldRow(failBox), fail, "text", { placeholder: T("sbForm.failText"), cls: "is-wide" });
		const r4 = fieldRow(parent);
		lab(r4, T("sbForm.onSuccess"));
		keySelect(r4, sv, "success", [["", "—"], ["half", T("sbForm.successHalf")], ["none", T("sbForm.successNone")], ["text", T("sbForm.successText")]], () => (text.disabled = sv.success !== "text"));
		const text = input(r4, sv, "success_text", { cls: "is-wide" });
		text.disabled = sv.success !== "text";
	};

	/** Un ataque (`e.attack`), con todos sus campos a la vista (opción A del desarrollador, 2026-12-01), en el orden de la frase. */
	const attackEditor = (parent: HTMLElement, e: Obj) => {
		const a = objAt(e, "attack");
		if (!a.kind) a.kind = "melee";
		input(fieldRow(parent), a, "before", { placeholder: T("sbForm.before"), cls: "is-wide" });
		const r1 = fieldRow(parent);
		lab(r1, T("sbForm.attackKind"));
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
		select(r1, ATTACK_KINDS.map((k): [string, string] => [k, T(`sbForm.kind.${k}` as TranslationKey)]), () => display(a.kind), setKind).addEventListener("change", rerender);
		boolCheck(r1, T("sbForm.spellAttack"), a, "spell");

		// Bonificador: característica, competencia y pericia, mágico, ajuste y el valor (el calculado, en gris).
		const r2 = fieldRow(parent);
		lab(r2, T("sbForm.bonus"));
		keySelect(r2, a, "ability", abilityList("—"));
		profChecks(r2, () => attackProf(a.proficient), (p) => setAttackProf(a, p));
		lab(r2, T("sbForm.magic"));
		intField(r2, a, "magic");
		lab(r2, T("sbForm.adjust"));
		intField(r2, a, "adjust");
		input(r2, a, "to_hit", {
			kind: "int",
			cls: "is-tiny",
			computed: (sb, d) => {
				const at = readAttackRoll({ ...a, to_hit: undefined });
				return at ? signed(attackBonus(at, calc(sb, d))) : "";
			},
		});
		// «Maestría» (1.10, paso 4; maqueta 15.2): solo en los ataques cuyo nombre es un arma.
		// Solo se ve con «Maestría con armas» en el personaje (paso 11b, al probarlo).
		if (typeof e.name === "string" && markedWeapon(e.name, settings)) {
			const box = boolCheck(r2, T("sbForm.mastery"), a, "mastery").parentElement;
			if (box) refreshers.push((sb) => box.toggleClass("is-hidden", !sb.weapon_mastery));
		}
		// El bonificador alternativo: la misma fila que el principal, más su condición.
		const alt = isObj(a.to_hit_alt) ? a.to_hit_alt : undefined;
		if (alt) {
			const r = fieldRow(parent, "strakes-sb-alt-bonus");
			lab(r, T("sbForm.altBonus"));
			keySelect(r, alt, "ability", abilityList("—"));
			profChecks(r, () => attackProf(alt.proficient), (p) => setAttackProf(alt, p));
			lab(r, T("sbForm.magic"));
			intField(r, alt, "magic");
			lab(r, T("sbForm.adjust"));
			intField(r, alt, "adjust");
			input(r, alt, "to_hit", {
				kind: "int",
				cls: "is-tiny",
				computed: (sb, d) => {
					// Sin característica propia, la del ataque.
					const at = readAttackRoll({ ...a, ...alt, to_hit: undefined, ability: alt.ability ?? a.ability, to_hit_alt: undefined });
					return at ? signed(attackBonus(at, calc(sb, d))) : "";
				},
			});
			lab(r, T("sbForm.targetsText"));
			input(r, alt, "text", { cls: "is-wide" });
			iconRemove(r, () => delete a.to_hit_alt);
		}

		// La distancia: alcance y/o rango normal/largo, guardados juntos en `range` («5», «80/320», «5, 20/60»). Lo que no
		// tiene el tipo de ataque queda desactivado en su sitio.
		const both = a.kind === "both";
		const ranged = a.kind === "ranged";
		const read = splitDistance(display(a.range), display(a.kind));
		const dist = { reach: read.reach ?? "", normal: "", long: "" };
		if (read.rng) [dist.normal, dist.long = ""] = read.rng.split("/");
		const saveDist = () => {
			const reach = dist.reach.trim();
			const rng = dist.normal.trim() ? `${dist.normal.trim()}${dist.long.trim() ? `/${dist.long.trim()}` : ""}` : "";
			const value = both ? bothDistance(reach, rng) : ranged ? rng : reach;
			if (value) a.range = value;
			else delete a.range;
			changed();
		};
		const distInput = (parentEl: HTMLElement, field: keyof typeof dist, disabled: boolean) => {
			const el = parentEl.createEl("input", { type: "text", cls: "strakes-sb-input is-tiny", attr: { inputmode: "numeric" } });
			el.value = dist[field];
			el.disabled = disabled;
			// En «ambos», sin alcance escrito se guarda 5 (ver `bothDistance`).
			if (both && field === "reach") el.placeholder = "5";
			el.addEventListener("input", () => {
				dist[field] = el.value;
				saveDist();
			});
		};
		const r3 = fieldRow(parent);
		lab(r3, T("sbForm.reach"));
		distInput(r3, "reach", ranged);
		lab(r3, T("sbForm.range"));
		distInput(r3, "normal", !ranged && !both);
		r3.appendText("/");
		distInput(r3, "long", !ranged && !both);
		r3.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.feet") });
		targetsEditor(parent, a, false);
		damageEditor(parent, a, "damage", a);
		if (isObj(a.save)) {
			const sub = parent.createDiv("strakes-sb-subcard");
			const top = fieldRow(sub);
			lab(top, T("sbForm.saveAfterHit"));
			iconRemove(top, () => delete a.save);
			saveEditor(sub, a, "save");
		}
		const adds = fieldRow(parent);
		if (!alt) addButton(adds, T("sbForm.addAltBonus"), () => (a.to_hit_alt = { ability: display(a.ability) || "str" }));
		if (!isObj(a.save)) addButton(adds, T("sbForm.addSaveAfterHit"), () => (a.save = { ability: "con" }));
	};

	/** El selector Simple | Ataque | Salvación de una entrada (debajo de la sección) y sus campos. */
	const entryKind = (card: HTMLElement, e: Obj) => {
		const kind = isObj(e.attack) ? "attack" : isObj(e.save) ? "save" : "text";
		const seg = card.createDiv("strakes-segmented strakes-sb-kind");
		const set = (to: "text" | "attack" | "save") => {
			if (to === kind) return;
			const keep = stashed.get(e) ?? {};
			if (e.attack !== undefined) keep.attack = e.attack;
			if (e.save !== undefined) keep.save = e.save;
			stashed.set(e, keep);
			delete e.attack;
			delete e.save;
			if (to === "attack") e.attack = isObj(keep.attack) ? keep.attack : { kind: "melee", damage: [{ parts: [{ dice: "" }] }] };
			if (to === "save") e.save = isObj(keep.save) ? keep.save : { ability: "dex" };
			changed();
			rerender();
		};
		for (const [k, label] of [
			["text", T("sbForm.kindText")],
			["attack", T("sbForm.kindAttack")],
			["save", T("sbForm.kindSave")],
		] as const) {
			const b = seg.createEl("button", { text: label });
			b.toggleClass("is-active", kind === k);
			b.addEventListener("click", (ev) => {
				ev.preventDefault();
				set(k);
			});
		}
		if (kind === "attack") attackEditor(card.createDiv("strakes-sb-subcard"), e);
		if (kind === "save") saveEditor(card.createDiv("strakes-sb-subcard"), e, "save");
		return kind;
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
			if (o?.always === true) return { icon: "star", label: T("sbForm.spellAlwaysMark"), on: true };
			const on = o?.prepared === true;
			return { icon: "circle", label: cantrip ? T(on ? "sbForm.cantripKnown" : "sbForm.cantripUnknown") : T(on ? "sbForm.spellPrepared" : "sbForm.spellUnprepared"), on };
		},
		click: (x: unknown, text: string) => (isObj(x) && x.always === true ? text : isObj(x) && x.prepared === true ? { spell: text, always: true } : { spell: text, prepared: true }),
	});

	/** La leyenda de ○ ● ★ (regla 11), una vez, sobre los niveles de un PJ. */
	const preparedLegend = (parent: HTMLElement) => {
		const legend = parent.createDiv("strakes-f-legend");
		for (const [icon, on, key] of [
			["circle", false, "sbForm.legendUnprepared"],
			["circle", true, "sbForm.legendPrepared"],
			["star", true, "sbForm.spellAlways"],
		] as const) {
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
			// «En guarida», solo si el statblock tiene guarida (1.10, paso 7).
			usesRow(card, b, { lair: draft.lair === true, display: true, fold: true });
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
				usesRow(r, l, {
					key: "slots",
					// «Mostrar como» (1.10, paso 9b; maqueta 6.5): en la tarjeta, un nivel en contador va en celdas.
					display: true,
					lead: (el) => void select(field(el, T("sbForm.levelRow")), LEVELS, () => String(typeof l.level === "number" ? l.level : Number(l.level) || 0), (v) => (l.level = Number(v))),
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

	// ------------------------------------------------------------ Entradas

	/**
	 * Las opciones de clase de una entrada (1.10, paso 8; maqueta 5.4), debajo de su texto: «Opciones Título [..] Máximo [..]»
	 * con la cuenta de elegidas (en color de aviso si pasa del máximo) y una fila por opción: elegida, nombre y texto (los
	 * dos con sugerencias de enlaces), subir, bajar y quitar. Con contador propio, su fila de usos debajo de la opción.
	 */
	const optionsEditor = (card: HTMLElement, e: Obj, i: number) => {
		const path = `entries.${i}.options.items`;
		/** ¿Tiene la opción contador? Con algo en su fila de usos (al borrar el número, la fila sigue hasta quitarla). */
		const hasCounter = (x: Obj) => ["uses", "uses_lair", "recovery", "uses_display"].some((k) => x[k] !== undefined);
		if (isObj(e.options)) {
			const opts = e.options;
			const items = listAt(opts, "items");
			const head = fieldRow(card, "strakes-sb-options");
			lab(head, T("sbForm.options"));
			lab(head, T("sbForm.optionsTitle"));
			input(head, opts, "title", { placeholder: T("sbForm.optionsTitlePlaceholder"), links: true });
			lab(head, T("sbForm.optionsMax"));
			const max = input(head, opts, "max", { kind: "int", cls: "is-tiny" });
			const count = head.createSpan("strakes-sb-options-count");
			const refresh = () => {
				const chosen = items.filter((x) => x.chosen === true).length;
				const m = typeof opts.max === "number" && opts.max > 0 ? opts.max : undefined;
				count.setText(m ? T("sbForm.optionsCount", { chosen, max: m }) : T("sbForm.optionsChosen", { count: chosen }));
				count.toggleClass("is-over", m !== undefined && chosen > m);
			};
			max.addEventListener("input", refresh);
			items.forEach((x, j) => {
				const row = fieldRow(card, "strakes-sb-option");
				const chosen = check(row, "", () => x.chosen === true, (v) => (v ? (x.chosen = true) : delete x.chosen), refresh);
				chosen.setAttr("aria-label", T("sbForm.optionChosen"));
				input(row, x, "name", { placeholder: T("sbForm.optionName"), links: true });
				input(row, x, "text", { placeholder: T("sbForm.optionText"), cls: "is-wide", links: true });
				cardButtons(row, items, j, path);
				if (!hasCounter(x)) return;
				const uses = usesRow(card, x, { display: true, lead: (r) => lab(r, T("sbForm.optionCounter", { name: plainTags(display(x.name)) || T("sbForm.optionUnnamed", { n: j + 1 }) })) });
				uses.addClass("strakes-sb-option-uses");
				// Quitar el contador: sus usos y lo gastado (la opción se queda).
				const rm = uses.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("sbForm.optionCounterRemove") } });
				setIcon(rm, "trash-2");
				rm.addEventListener("click", (ev) => {
					ev.preventDefault();
					for (const k of ["uses", "uses_lair", "recovery", "uses_display"]) delete x[k];
					ctx.remapUsed(path, (n) => (n === j ? null : n));
					changed();
					rerender();
				});
			});
			refresh();
		}
		const adds = card.createDiv("strakes-sb-card-top");
		addButton(adds, T("sbForm.addClassOption"), () => listAt(objAt(e, "options"), "items").push({ name: "" }));
		// «Añadir contador a una opción»: la lista de las que no lo tienen; la elegida, con un uso.
		const without = isObj(e.options) ? listAt(e.options, "items").filter((x) => !hasCounter(x)) : [];
		if (without.length) {
			const b = adds.createEl("button", { cls: "strakes-sb-add", text: T("sbForm.addOptionCounter") });
			b.addEventListener("click", (ev) => {
				ev.preventDefault();
				const menu = new Menu();
				const items = listAt(e.options as Obj, "items");
				for (const x of without)
					menu.addItem((it) =>
						it.setTitle(plainTags(display(x.name)) || T("sbForm.optionUnnamed", { n: items.indexOf(x) + 1 })).onClick(() => {
							x.uses = 1;
							changed();
							rerender();
						}),
					);
				menu.showAtMouseEvent(ev);
			});
		}
	};

	/**
	 * Las entradas (1.6, paso 6): una sola lista, en el orden en que se ven. Cada una con su sección («Ninguna»: a
	 * «Entradas sueltas») y «Suelta» (fuera de su sección). Una entrada nueva, de la sección de la última.
	 */
	const entriesEditor = (body: HTMLElement) => {
		const list = listAt(draft, "entries");
		const kinds: [string, string][] = [["", T("sbForm.entryTypeNone")], ...ENTRY_SECTIONS.map((k): [string, string] => [k, tk(`statblock.section.${k}`)])];
		list.forEach((e, i) => {
			const card = mark(body.createDiv("strakes-sb-card"), `entry:entries:${i}`);
			const top = card.createDiv("strakes-sb-card-top");
			const name = input(top, e, "name", { placeholder: T("sbForm.entryName"), cls: "is-wide" });
			// En un ataque, el nombre sugiere las armas (paso 7b; desde la 1.7, también las propias y con sus cambios, sin las
			// ocultas): elegir una rellena el ataque (escribir, no) y guarda el nombre como su marca, `{@weapon Espada Larga}`
			// (maqueta 3.3): el nombre del ataque es un enlace a su ficha. Para quitar el vínculo, se borra la marca.
			if (isObj(e.attack)) {
				const attack = e.attack;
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
			}
			cardButtons(top, list, i, "entries");
			// «En guarida», solo si el statblock tiene guarida (pedido al probar el paso 7; la casilla de Desafío).
			usesRow(card, e, { lair: draft.lair === true, display: true, fold: true });
			// Los contadores con nombre (1.10, paso 7; maqueta 5.2): «Contador [nombre] Usos [n] / [periodo] Además [ ] ↑ ↓ 🗑».
			const counters: Obj[] = Array.isArray(e.counters) ? (e.counters as Obj[]) : [];
			counters.forEach((c, j) => {
				if (!isObj(c)) return;
				const line = usesRow(card, c, {
					display: true,
					lead: (row) => void input(field(row, T("sbForm.counter")), c, "name"),
				});
				// Subir, bajar y quitar (pedido al probar el paso 7); lo gastado sigue a cada contador.
				cardButtons(line, counters, j, `entries.${i}.counters`);
			});
			// Los datos destacados (1.10, paso 7c; maqueta 17.1): «Dato [etiqueta] [valor] ↑ ↓ 🗑». Solo se ven en las tarjetas
			// con «Datos en grande».
			const highlights: Obj[] = Array.isArray(e.highlights) ? (e.highlights as Obj[]) : [];
			highlights.forEach((h, j) => {
				if (!isObj(h)) return;
				const line = fieldRow(card, "strakes-sb-highlight");
				lab(line, T("sbForm.datum"));
				input(line, h, "label", { placeholder: T("sbForm.datumLabel") });
				input(line, h, "value", { placeholder: T("sbForm.datumValue") });
				cardButtons(line, highlights, j);
			});
			const adds = card.createDiv("strakes-sb-card-top");
			addButton(adds, T("sbForm.addCounter"), () => listAt(e, "counters").push({ name: "" }));
			addButton(adds, T("sbForm.addDatum"), () => listAt(e, "highlights").push({ label: "" }));
			const where = fieldRow(card);
			lab(where, T("sbForm.entrySection"));
			select(where, kinds, () => display(e.kind), (v) => {
				if (v) e.kind = v;
				else {
					delete e.kind;
					delete e.loose;
				}
			}).addEventListener("change", rerender);
			const loose = boolCheck(where, T("sbForm.entryLoose"), e, "loose");
			loose.disabled = !e.kind;
			if (pc) originRow(card, e);
			const kind = entryKind(card, e);
			textarea(card, e, "text").placeholder = kind === "text" ? T("sbForm.entryText") : T("sbForm.textAfter");
			optionsEditor(card, e, i);
		});
		addButton(body, T("sbForm.addEntry"), () => {
			const last = list[list.length - 1]?.kind;
			list.push({ ...(typeof last === "string" && last ? { kind: last } : {}), name: "", text: "" });
		});
	};

	// ------------------------------------------------------------ Legendarias y de guarida; Bestiario o Fuente

	/** Hasta el 11c.3h, que la cambia por las entradas de tipo «Introducción» (maqueta V2), con los nombres encima. */
	const legendary = (h: Host<FormVis>) => {
		one(h, "legendary", "legendary_uses", (el) => {
			const g = group(el, tk("statblock.section.legendary_actions"), "is-grow");
			const r = row(g);
			const uses = field(r, T("sbForm.uses"));
			input(uses, draft, "legendary_uses", { kind: "int", cls: "is-tiny", placeholder: String(DEFAULT_LEGENDARY_USES) });
			uses.createSpan({ cls: "strakes-f-unit", text: T("sbForm.perRoundShort") });
			// «En guarida», solo si el statblock tiene guarida (1.10, paso 7); lo escrito se conserva.
			if (draft.lair === true) input(field(r, T("sbForm.usesLair")), draft, "legendary_uses_lair", { kind: "int", cls: "is-tiny" });
			mark(textarea(field(g, T("sbForm.lairActionsHeader"), "is-grow"), draft, "legendary_header", (sb) => legendaryIntro({ ...sb, legendary_header: "" })), "legendary_header");
		});
		one(h, "lair", "lair_actions_header", (el) => {
			const g = group(el, tk("statblock.section.lair_actions"), "is-grow");
			textarea(field(g, T("sbForm.lairActionsHeader"), "is-grow"), draft, "lair_actions_header");
		});
	};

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
		...(pc
			? [{ key: "sbForm.section.source", target: "bestiary", empty: !hasValue("source"), build: pcSource }]
			: [
					{
						key: "sbForm.section.legendary",
						target: "legendary",
						empty:
							!entries.some((e) => e.kind === "legendary_actions" || e.kind === "lair_actions") &&
							!hasValue("legendary_uses", "legendary_uses_lair", "legendary_header", "lair_actions_header"),
						build: legendary,
					},
					{ key: "sbForm.section.bestiary", target: "bestiary", empty: !hasValue("source", "page") && !listed("habitat") && !listed("treasure"), build: bestiary },
				]),
	];

	kit.renderSections(sections, (v) => shownBy(usage, v), showAll, false);
}
