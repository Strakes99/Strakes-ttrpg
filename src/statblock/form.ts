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
import { createFormKit, display, Host, isObj, listAt, Obj, objAt, OptionSuggest, parseIntOrUndefined, placeholder, Slot, stringsAt, tk } from "./formKit";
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
	const { refreshers, peers, changed, rerender, mark, fieldRow, lab, input, textarea, check, boolCheck, select, keySelect, intField, toggles, tags, suggestField, cardButtons, addButton, iconButton, iconRemove } = kit;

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
	 * segunda si no va junto a la primera (las celdas de la tabla de características).
	 */
	const profChecks = (parent: HTMLElement, get: () => Proficiency, set: (p: Proficiency) => void, second?: HTMLElement) => {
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
	};

	/**
	 * Listas de conjuros: lo escrito se guarda con su marca de conjuro y la nota fuera, y se ve sin marcas. Sugiere los
	 * conjuros de la bóveda, con su nivel (1.8, paso 6; maqueta final de conjuros, 8) y, detrás, los «Sin crear» (1.9, paso 5:
	 * los escritos en alguna marca que no llevan a nada; el índice se empieza a hacer aquí, para tenerlo al escribir).
	 */
	void plugin.tagIndex.all();
	const spellTags = () => ({
		placeholder: T("sbForm.addSpell"),
		toValue: spellItemFromInput,
		label: spellItemLabel,
		suggest: () => [...spellSuggestions(plugin.spells.notes(), T("spellForm.cantrip")), ...brokenSpellOptions(plugin)],
	});

	/** Las condiciones de la recuperación (1.10, paso 7b; maqueta 11.4), en el orden del «+». */
	const RECOVERY_OPTIONS: (RecoveryWord | number)[] = [...RECOVERY_WORDS, ...RECOVERY_DICE];
	const recoveryLabel = (v: string | number): string =>
		typeof v === "number" ? (v >= 6 ? T("sbForm.recoveryOpt.dice6") : T("sbForm.recoveryOpt.dice", { n: v })) : T(`sbForm.recoveryOpt.${v.replace(/_(\w)/, (_m, c: string) => c.toUpperCase())}` as TranslationKey);

	/**
	 * La fila de usos (regla 4 de la maqueta), igual en todas partes: `Usos [ ]   En guarida [ ]   Recuperación [×] [+]`
	 * (1.10, paso 7b: un solo campo con varias condiciones, `recovery`; sin ninguna, no se recupera). En las listas de
	 * conjuros, con «Cada uno» y «A voluntad» (`will`, que va sola y desactiva lo demás); en los niveles, «Espacios»
	 * (`key: slots`). `title` va delante y `lead`, entre él y los usos.
	 */
	const usesRow = (
		parent: HTMLElement,
		obj: Obj,
		o: {
			key?: "uses" | "slots";
			lair?: boolean;
			each?: boolean;
			/** «A voluntad» entre las condiciones (las listas de conjuros). */
			will?: boolean;
			title?: string;
			lead?: (r: HTMLElement) => void;
			/** «Mostrar como» (1.10, paso 7; maqueta 5.3): según la plantilla, casillas o contador. */
			display?: boolean;
		},
	): HTMLElement => {
		const r = fieldRow(parent, "strakes-sb-uses");
		if (o.title) lab(r, o.title);
		o.lead?.(r);
		lab(r, o.key === "slots" ? T("sbForm.slots") : T("sbForm.uses"));
		const uses = input(r, obj, o.key ?? "uses", { kind: "int", cls: "is-tiny" });
		if (o.lair) {
			lab(r, T("sbForm.usesLair"));
			input(r, obj, "uses_lair", { kind: "int", cls: "is-tiny" });
		}
		const each = o.each ? boolCheck(r, T("sbForm.each"), obj, "each") : undefined;
		// La recuperación: una etiqueta por condición, con su ×, y el «+» con lo que no choca con lo puesto (un periodo o
		// descanso de cada tipo y una recarga de dado). La etiqueta y lo suyo, juntos.
		const rec = r.createSpan("strakes-sb-recovery");
		lab(rec, T("sbForm.recovery"));
		const raw = (): unknown[] => (Array.isArray(obj.recovery) ? obj.recovery : obj.recovery === undefined || obj.recovery === null || obj.recovery === "" ? [] : [obj.recovery]);
		const isWill = (x: unknown) => typeof x === "string" && x.trim().toLowerCase() === "will";
		const will = raw().some(isWill);
		const chips = rec.createSpan("strakes-sb-tag-list");
		raw().forEach((x, i) => {
			const c = readCondition(x);
			const chip = chips.createSpan("strakes-sb-tag");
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
			const add = select(rec, [["", T("sbForm.recoveryAdd")], ...options.map((v): [string, string] => [String(v), recoveryLabel(v)])], () => "", (v) => {
				if (!v) return;
				obj.recovery = v === "will" ? ["will"] : [...raw(), /^\d$/.test(v) ? Number(v) : v];
			});
			add.setAttr("aria-label", T("sbForm.recoveryAddLabel"));
			add.addEventListener("change", rerender);
		}
		// «A voluntad»: sin usos ni «cada uno» (desactivados en su sitio; lo escrito se conserva). Una lista sin usos tiene uno
		// (lo que dibuja el statblock), salvo con solo recarga de dado.
		uses.disabled = will;
		if (each) each.disabled = will;
		const onlyDice = kinds.size === 1 && kinds.has("dice");
		if (o.each) uses.placeholder = will || onlyDice ? "" : "1";
		if (o.display) {
			const v = r.createSpan("strakes-sb-recharge");
			lab(v, T("sbForm.usesDisplay"));
			select(v, USES_VIEWS, () => display(obj.uses_display), (x) => (x ? (obj.uses_display = x) : delete obj.uses_display));
		}
		return r;
	};
	const USES_VIEWS: [string, string][] = [["", T("sbForm.usesDisplayTemplate")], ...USES_DISPLAYS.map((d): [string, string] => [d, T(`sbForm.usesDisplay${d === "boxes" ? "Boxes" : "Counter"}`)])];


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
	 * «—» desactivan el segundo; «Otro…» lo cambia por un campo de texto. Lo elegido a medias se recuerda (`Stash`).
	 */
	const alignmentEditor = (el: HTMLElement) => {
		lab(el, T("sbForm.alignment"));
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
		const lawSel = select(el, lawOptions, () => law, (v) => {
			const toggled = (v === "__other") !== (law === "__other");
			law = v;
			st.alignOther = v === "__other";
			if (v !== "__other") apply();
			if (toggled) window.setTimeout(rerender);
		});
		if (law === "__other") {
			const text = el.createEl("input", { type: "text", cls: "strakes-sb-input is-wide" });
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
		const moralSel = select(el, [["", "—"], ...ALIGNMENT_MORAL.map((id): [string, string] => [id, tk(`sbForm.alignMoral.${id}`)])], () => moral, (v) => {
			moral = v;
			apply();
		});
		const syncMoral = () => (moralSel.disabled = !law || law === "unaligned");
		lawSel.addEventListener("change", syncMoral);
		syncMoral();
		const preview = el.createSpan("strakes-sb-hint strakes-sb-alignment-preview");
		refreshers.push((sb) => preview.setText(sb.alignment ? `→ ${alignmentName(sb.alignment, gender(sb))}` : ""));
	};

	const general = (h: Host<FormVis>) => {
		h.line([
			{
				vis: "always",
				target: "name",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("sbForm.name"));
					input(el, draft, "name", { placeholder: ctx.fallbackName, cls: "is-wide" });
				},
			},
		]);
		h.line([
			{
				vis: "always",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("sbForm.shortName"));
					input(el, draft, "short_name", { computed: (sb) => creatureRef({ ...sb, short_name: "" }), cls: "is-wide" });
				},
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
				{
					vis: "always",
					target: "species",
					cls: "is-grow",
					build: (el) => {
						lab(el, T("sbForm.species"));
						input(el, draft, "species", { cls: "is-wide" });
					},
				},
				{
					vis: "always",
					target: "background",
					cls: "is-grow",
					build: (el) => {
						lab(el, T("sbForm.background"));
						input(el, draft, "background", { cls: "is-wide" });
					},
				},
			]);
		// Lo que forma la línea de tipo del statblock: un clic en ella resalta el grupo entero (sin poner el cursor en ninguno).
		h.group(
			"subtitle",
			() => {
				h.line([
					{
						vis: "size",
						target: "size",
						cls: "is-grow",
						build: (el) => {
							lab(el, T("sbForm.size"));
							tags(el, draft, "size", { label: sizeLabel, suggest: sizeOptions, strict: true });
						},
					},
					{
						vis: "type",
						target: "type",
						cls: "is-grow",
						build: (el) => {
							lab(el, T("sbForm.type"));
							tags(el, draft, "type", { label: typeLabel, suggest: () => CREATURE_TYPES.map((t) => ({ value: t, label: tk(`statblock.type.${t}`) })) });
						},
					},
				]);
				// Enjambre: la casilla muestra el tamaño de sus criaturas. Al desmarcarla se quita de la nota (nada más dice si es un
				// enjambre) y se recuerda mientras el formulario esté abierto (1.10, paso 11c.3a).
				const st = stash(draft);
				const swarmOn = st.swarm ?? stringsAt(draft, "swarm_creature_size").length > 0;
				h.line([
					{
						vis: "subtype",
						cls: "is-grow",
						build: (el) => {
							lab(el, T("sbForm.subtype"));
							tags(el, draft, "subtype");
						},
					},
					{
						vis: "type",
						build: (el) =>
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
							),
					},
					{
						vis: "type",
						cls: "is-grow",
						build: (el) => {
							el.toggleClass("is-hidden", !swarmOn);
							lab(el, T("sbForm.swarmCreatureSize"));
							tags(el, draft, "swarm_creature_size", { label: sizeLabel, suggest: sizeOptions, strict: true });
							const warn = el.createDiv({ cls: "strakes-sb-warning" });
							refreshers.push((sb) => {
								const idx = (s: string) => (SIZES as readonly string[]).indexOf(s);
								const swarm = Math.min(...sb.size.map(idx));
								const bad = sb.size.length > 0 && sb.swarm_creature_size.some((s) => idx(s) >= swarm);
								warn.setText(bad ? T("sbForm.swarmWarning") : "");
								warn.toggleClass("is-hidden", !bad);
							});
						},
					},
				]);
				h.line([{ vis: "alignment", target: "alignment", cls: "is-grow", build: alignmentEditor }]);
			},
			true,
		);
		// Marca de PJ (1.10, paso 2): cambia las secciones del formulario; lo escrito en las otras se conserva en la nota.
		h.line([{ vis: "always", target: "pc", build: (el) => boolCheck(el, T("sbForm.pc"), draft, "pc", rerender) }]);
	};

	// ------------------------------------------------------------ Clases (PJ)

	/** Clase (sugiere las del SRD y pone su dado), nivel, subclase y dado de golpe. */
	const classesEditor = (el: HTMLElement) => {
		const list = listAt(draft, "classes");
		list.forEach((c, i) => {
			const r = fieldRow(el, "strakes-sb-class");
			lab(r, T("sbForm.class"));
			const name = input(r, c, "class", { cls: "is-short" });
			lab(r, T("sbForm.classLevel"));
			intField(r, c, "level");
			lab(r, T("sbForm.subclass"));
			input(r, c, "subclass", { cls: "is-short" });
			lab(r, T("sbForm.hitDie"));
			const die = select(r, [["", "—"], ...HIT_DICE.map((d): [string, string] => [String(d), `d${d}`])], () => display(c.hit_die), (v) => (v ? (c.hit_die = Number(v)) : delete c.hit_die));
			new OptionSuggest(
				app,
				name,
				() => Object.keys(SRD_CLASSES).map((id) => ({ value: id, label: tk(`sbForm.className.${id}`) })),
				(id, label) => {
					c.class = label;
					name.value = label;
					c.hit_die = SRD_CLASSES[id];
					die.value = String(SRD_CLASSES[id]);
					changed();
				},
			);
			// Las casillas de dados de golpe de las clases de detrás siguen a la suya (1.10, paso 4).
			iconRemove(r, () => {
				list.splice(i, 1);
				ctx.remapUsed("hit_dice", removeMove(i));
			});
		});
		addButton(el, T("sbForm.addClass"), () => list.push({ class: "" }));
	};

	const classes = (h: Host<FormVis>) => {
		h.line([{ vis: "always", target: "classes", cls: "is-grow is-column", build: classesEditor }]);
		h.line([
			{
				vis: "challenge",
				target: "challenge",
				build: (el) => {
					lab(el, T("sbForm.level"));
					input(el, draft, "cr", { cls: "is-tiny", computed: (_s, d) => (d.level !== undefined ? display(d.level) : "") });
				},
			},
			{
				vis: "pb",
				target: "pb",
				build: (el) => {
					lab(el, tk("statblock.pb"));
					input(el, draft, "pb", { kind: "numOrText", cls: "is-tiny", computed: (_s, d) => (d.pb !== undefined ? signedValue(d.pb) : "") });
				},
			},
			{
				vis: "challenge",
				target: "xp",
				build: (el) => {
					lab(el, T("sbForm.experience"));
					input(el, draft, "xp", { kind: "numOrText", cls: "is-short" });
				},
			},
		]);
	};

	// ------------------------------------------------------------ Desafío

	const challenge = (h: Host<FormVis>) => {
		h.line([
			{
				vis: "challenge",
				target: "challenge",
				build: (el) => {
					lab(el, tk("statblock.cr"));
					const crInput = input(el, draft, "cr", { cls: "is-tiny" });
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
				build: (el) => {
					lab(el, tk("statblock.pb"));
					input(el, draft, "pb", { kind: "numOrText", cls: "is-tiny", computed: (_s, d) => (d.pb !== undefined ? signedValue(d.pb) : "") });
				},
			},
			{
				vis: "challenge",
				target: "xp",
				build: (el) => {
					lab(el, tk("statblock.xp"));
					input(el, draft, "xp", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.xp !== undefined ? display(d.xp) : "") });
				},
			},
		]);
		h.line([
			{ vis: "challenge", build: (el) => boolCheck(el, T("sbForm.lair"), draft, "lair", rerender) },
			{
				vis: "challenge",
				build: (el) => {
					el.toggleClass("is-hidden", draft.lair !== true);
					lab(el, T("sbForm.xpLair"));
					input(el, draft, "xp_lair", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.xpLair !== undefined ? display(d.xpLair) : "") });
				},
			},
		]);
	};

	// ------------------------------------------------------------ Combate

	const combat = (h: Host<FormVis>) => {
		h.line([
			{
				vis: "ac",
				target: "ac",
				cls: "is-grow",
				build: (el) => {
					lab(el, tk("statblock.ac"));
					// 1.7, paso 4 (maqueta 3.1): vacías, la CA y la nota salen de las armaduras del equipo, en gris. Con la CA
					// escrita, la nota no se calcula.
					// 1.10, paso 3: con la «Defensa sin armadura», la nota calculada la nombra (con los escudos detrás).
					input(el, draft, "ac", { kind: "numOrText", cls: "is-tiny", computed: (sb) => String(gearArmorClass(sb, settings).ac ?? "") });
					lab(el, T("sbForm.acNote"));
					input(el, draft, "ac_note", {
						cls: "is-wide",
						computed: (sb) => {
							if (sb.ac !== undefined) return "";
							const g = gearArmorClass(sb, settings);
							return [...(g.unarmored ? [tk("statblock.unarmoredDefense")] : []), ...g.armors.filter((a) => !g.unarmored || a.armor.adds).map((a) => a.armor.name)].join(", ");
						},
					});
				},
			},
		]);
		h.line([
			{
				// «Defensa sin armadura» (1.10, paso 3; maqueta 3, Combate), en su línea: la característica que se suma (cualquiera,
				// con su nombre entero) y si vale con escudo.
				vis: "ac",
				target: "ac",
				build: (el) => {
					lab(el, T("sbForm.unarmored"));
					keySelect(el, draft, "ac_unarmored", abilityList("—"));
					boolCheck(el, T("sbForm.unarmoredNoShield"), draft, "ac_unarmored_no_shield");
				},
			},
		]);
		h.line([
			{
				vis: "hp",
				target: "hp",
				cls: "is-grow",
				build: (el) => {
					lab(el, tk("statblock.hp"));
					input(el, draft, "hp", {
						kind: "numOrText",
						cls: "is-tiny",
						computed: (sb) => {
							const avg = sb.hp_formula ? averageHp(sb.hp_formula) : undefined;
							return avg !== undefined ? String(avg) : "";
						},
					});
					lab(el, T("sbForm.hpFormula"));
					input(el, draft, "hp_formula", { cls: "is-wide" });
				},
			},
			{
				// Junto a los PG desde la 1.10 (paso 3): la línea de la CA lleva la defensa sin armadura.
				vis: "initiative",
				target: "initiative",
				build: (el) => {
					lab(el, tk("statblock.initiative"));
					profChecks(el, () => readProf(draft.initiative_proficiency), (p) => (p === "none" ? delete draft.initiative_proficiency : (draft.initiative_proficiency = p)));
					input(el, draft, "initiative", { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (typeof d.initiative === "number" ? signed(d.initiative) : "") });
				},
			},
		]);
		const speed = objAt(draft, "speed");
		const sp = (s: (typeof SPEEDS)[number]): Slot<FormVis> => ({
			vis: "speed",
			build: (el) => {
				lab(el, s === "walk" ? T("sbForm.walk") : tk(`statblock.speed.${s}`));
				input(el, speed, s, { kind: "numOrText", cls: "is-short", placeholder: T("sbForm.feet") });
			},
		});
		const title = (text: string): Slot<FormVis> => ({ vis: "speed", build: (el) => lab(el, text) });
		h.group("speed", () => {
			// En el orden del statblock; Flotar, junto a Volar.
			h.line([title(T("sbForm.speed")), sp("walk"), sp("burrow"), sp("climb")], "is-columns");
			h.line([title(""), sp("fly"), { vis: "speed", build: (el) => boolCheck(el, T("sbForm.hover"), draft, "hover") }, sp("swim")], "is-columns");
			h.line([
				{
					vis: "speed",
					cls: "is-grow",
					build: (el) => {
						lab(el, T("sbForm.otherSpeeds"));
						tags(el, draft, "speed_other");
					},
				},
			]);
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
	 * Sigue al estilo del bloque de características de la plantilla: «2024», dos bloques de tres filas (Punt. | Mod | C | P
	 * | Salv); los demás (o sin bloque), cuatro filas (puntuación, Mod, competencia y pericia, Salv). Lo que no es de esta
	 * parte del formulario: en dos bloques, celdas invisibles; en filas, la fila no está.
	 */
	const abilitiesEditor = (el: HTMLElement, real: (v: FormVis) => boolean) => {
		const saves = objAt(draft, "saves");
		const ph = <E extends HTMLElement>(x: E, v: FormVis): E => {
			if (!real(v)) placeholder(x);
			return x;
		};
		const score = (p: HTMLElement, a: Ability) => input(mark(p, `ability:${a}`), draft, a, { kind: "int", cls: "is-tiny", placeholder: "10" });
		const mod = (p: HTMLElement, a: Ability) => {
			const m = p.createDiv({ cls: "strakes-sb-computed" });
			refreshers.push((_sb, d) => m.setText(d.mods[a] !== undefined ? signed(d.mods[a]) : "—"));
		};
		const save = (p: HTMLElement, a: Ability) =>
			input(mark(p, "saves"), saves, a, { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (d.saves[a] !== undefined ? signedValue(d.saves[a]) : "") });
		const name = (p: HTMLElement, a: Ability) => p.createDiv({ cls: "strakes-sb-ability-name", text: tk(`statblock.ability.${a}`) });
		const cell = (p: HTMLElement) => p.createDiv("strakes-sb-abilities-cell");

		if ((usage.abilities?.style ?? "table") === "2024") {
			const wrap = el.createDiv("strakes-sb-abilities-2024");
			for (const group of [ABILITIES.slice(0, 3), ABILITIES.slice(3)]) {
				const g = wrap.createDiv("strakes-sb-abilities-block");
				g.createDiv();
				const head = (text: string, v: FormVis) => ph(g.createDiv({ cls: "strakes-sb-abilities-head", text }), v);
				head(T("sbForm.score"), "scores");
				head(T("sbForm.mod"), "mods");
				head(T("sbForm.profShort"), "saves");
				head(T("sbForm.expShort"), "saves");
				head(tk("statblock.save"), "saves");
				for (const a of group) {
					name(g, a);
					const sc = cell(g);
					score(sc, a);
					ph(sc, "scores");
					const md = cell(g);
					mod(md, a);
					ph(md, "mods");
					const c = cell(g);
					const p = cell(g);
					profChecks(c, () => saveProf(a), (v) => setSaveProf(a, v), p);
					ph(c, "saves");
					ph(p, "saves");
					const sv = cell(g);
					save(sv, a);
					ph(sv, "saves");
				}
			}
			return;
		}
		const t = el.createDiv("strakes-sb-abilities-rows");
		for (const a of ABILITIES) name(t, a);
		t.createDiv();
		const rowLabel = (text: string) => t.createDiv({ cls: "strakes-sb-abilities-row-label", text });
		if (real("scores")) {
			for (const a of ABILITIES) score(cell(t), a);
			rowLabel(T("sbForm.scoreRow"));
		}
		if (real("mods")) {
			for (const a of ABILITIES) mod(cell(t), a);
			rowLabel(T("sbForm.mod"));
		}
		if (real("saves")) {
			for (const a of ABILITIES) profChecks(cell(t), () => saveProf(a), (v) => setSaveProf(a, v));
			rowLabel(T("sbForm.profRow"));
			for (const a of ABILITIES) save(cell(t), a);
			rowLabel(tk("statblock.save"));
		}
	};

	const abilities = (h: Host<FormVis>) => h.area(["scores", "mods", "saves"], abilitiesEditor);

	// ------------------------------------------------------------ Competencias

	/** Habilidades, por característica o en orden alfabético (`statblockSkillOrder`, para todos los statblocks). */
	const skillsEditor = (el: HTMLElement) => {
		const head = fieldRow(el);
		lab(head, T("sbForm.skills"));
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
		const skillRow = (p: HTMLElement, id: string) => {
			const r = p.createDiv("strakes-sb-skill");
			r.createSpan({ cls: "strakes-sb-skill-name", text: tk(`statblock.skill.${id}`) });
			profChecks(r, () => readProf(profs[id]), (v) => (v === "none" ? delete profs[id] : (profs[id] = v)));
			input(r, values, id, { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (d.skills[id] !== undefined ? signedValue(d.skills[id]) : "") });
		};
		if (order === "alpha") {
			const list = el.createDiv("strakes-sb-skill-alpha");
			for (const id of Object.keys(SKILLS).sort(byName)) skillRow(list, id);
			return;
		}
		const groups = el.createDiv("strakes-sb-skill-groups");
		for (const a of ABILITIES) {
			const skills = Object.entries(SKILLS)
				.filter(([, ab]) => ab === a)
				.map(([id]) => id)
				.sort(byName);
			if (!skills.length) continue;
			const g = groups.createDiv("strakes-sb-skill-group");
			g.createDiv({ cls: "strakes-sb-skill-ability", text: tk(`statblock.ability.${a}`) });
			for (const id of skills) skillRow(g, id);
		}
	};

	/** Herramientas: nombre (sugiere las del Manual del Jugador con su característica), característica, C, P y valor. */
	const toolsEditor = (el: HTMLElement) => {
		lab(el, tk("statblock.tools"));
		const list = listAt(draft, "tools");
		list.forEach((t, i) => {
			const r = fieldRow(el, "strakes-sb-tool");
			const name = r.createEl("input", { type: "text", cls: "strakes-sb-input is-wide" });
			name.value = typeof t.name === "string" ? toolName(t.name) : "";
			name.addEventListener("input", () => {
				t.name = toolFromInput(name.value);
				changed();
			});
			const ability = keySelect(r, t, "ability", abilityList("—"));
			new OptionSuggest(
				app,
				name,
				() => Object.keys(TOOLS).map((id) => ({ value: id, label: tk(`statblock.tool.${id}`) })),
				(id, label) => {
					t.name = toolFromInput(label);
					t.ability = TOOLS[id];
					ability.value = TOOLS[id];
					changed();
				},
			);
			profChecks(r, () => readProf(t.proficiency), (p) => (p === "none" ? delete t.proficiency : (t.proficiency = p)));
			input(r, t, "value", {
				kind: "numOrText",
				cls: "is-tiny",
				computed: (sb, d) => {
					const a = typeof t.ability === "string" ? (t.ability as Ability) : undefined;
					const m = a ? d.mods[a] : undefined;
					const times = t.proficiency === "expertise" ? 2 : t.proficiency === "proficient" ? 1 : 0;
					return m !== undefined ? signed(m + times * (d.pbNum ?? 0)) : "";
				},
			});
			iconRemove(r, () => list.splice(i, 1));
		});
		addButton(el, T("sbForm.addTool"), () => list.push({ name: "" }));
	};

	const proficiencies = (h: Host<FormVis>) => {
		h.line([{ vis: "skills", target: "skills", cls: "is-grow is-column", build: skillsEditor }]);
		h.line([
			{
				vis: "languages",
				target: "languages",
				cls: "is-grow",
				build: (el) => {
					lab(el, tk("statblock.languages"));
					tags(el, draft, "languages");
				},
			},
		]);
		// Conjunto corto y cerrado (regla 2): botones y, al final, «Otra» para escribir.
		const training = (key: string, field: "armorProficiencies" | "weaponProficiencies", ids: readonly string[], prefix: string, more: Parameters<typeof tags>[3] = {}): Slot<FormVis> => ({
			vis: field,
			target: field,
			cls: "is-grow",
			build: (el) => {
				lab(el, tk(`statblock.${field}`));
				toggles(el, () => stringsAt(draft, key), (l) => (draft[key] = l), ids.map((id) => [id, tk(`${prefix}.${id}`)]));
				tags(el, draft, key, { only: (x) => !ids.includes(x.toLowerCase()), placeholder: T("sbForm.otherF"), ...more });
				// «Maestría con armas» (1.10, paso 11b, al probarlo): del personaje; cada ataque marca la suya.
				if (key === "weapon_proficiencies") boolCheck(el, T("sbForm.weaponMastery"), draft, "weapon_mastery");
			},
		});
		h.line([training("armor_proficiencies", "armorProficiencies", ARMOR_TRAINING, "statblock.armorProf")]);
		// «Otra» en Armas (paso 7b): sugiere las armas del SRD, en plural («Espadas cortas»); se guardan por su id. Desde la
		// 1.7, también las propias, por su nombre (no tienen plural), sin las ocultas.
		const weaponPlural = (id: string) => tk(`statblock.weaponProf.${id}`);
		h.line([
			training("weapon_proficiencies", "weaponProficiencies", WEAPON_TRAINING, "statblock.weaponProf", {
				label: (x) => (WEAPON_IDS.includes(x.toLowerCase()) ? weaponPlural(x.toLowerCase()) : x),
				suggest: () => allWeapons(settings).map((w) => (w.custom ? { value: w.name, label: w.name } : { value: w.id, label: weaponPlural(w.id) })),
				toValue: (x) => {
					const hit = findWeapon(x, settings);
					return hit ? (hit.info.custom ? hit.info.name : hit.info.id) : (weaponId(x) ?? x);
				},
			}),
		]);
		h.line([{ vis: "tools", target: "tools", cls: "is-grow is-column", build: toolsEditor }]);
	};

	const gear = (h: Host<FormVis>) =>
		h.line([
			{
				vis: "gear",
				target: "gear",
				cls: "is-grow",
				build: (el) => {
					lab(el, tk("statblock.gear"));
					// 1.7, paso 4 (maqueta 3.2): sugiere las armas y armaduras (sin las ocultas); elegir una guarda su marca, y lo
					// escrito que es exactamente una (con o sin cantidad, «Jabalina (6)») pasa a su marca. La etiqueta se ve sin la
					// marca, como los conjuros de las listas («Jabalina (6)»; pedido del desarrollador el 2026-12-06).
					const wrap = tags(el, draft, "gear", {
						label: plainTags,
						suggest: () => [...allWeapons(settings).map((w) => ({ value: `{@weapon ${w.name}}`, label: w.name })), ...allArmors(settings).map((a) => ({ value: `{@armor ${a.name}}`, label: a.name }))],
						toValue: (x) => gearMark(x, settings),
						// 1.10, paso 3 (maqueta 3, Equipo): los objetos pueden ser `{ item, attuned: true }`; en un PJ, el icono los
						// sintoniza, con un aviso si pasan del límite de los ajustes (0, sin aviso).
						objects: { item: "item", ...(pc ? { flag: { key: "attuned", icon: "sparkle", label: T("sbForm.attune") } } : {}) },
					});
					// «Crear ataques de las armas» (1.10, paso 4; maqueta 15.1), en todos los statblocks: detrás de la última Acción.
					addButton(el, T("sbForm.weaponAttacks"), () => {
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
					if (!pc) return;
					// Debajo de las etiquetas y del campo, no a su lado.
					const warn = wrap.createDiv({ cls: "strakes-sb-warning is-row" });
					refreshers.push((sb) => {
						const limit = settings.attunementLimit;
						const over = limit > 0 && sb.attuned.length > limit;
						warn.setText(over ? T("sbForm.attunedOver", { count: sb.attuned.length, limit }) : "");
						warn.toggleClass("is-hidden", !over);
					});
				},
			},
		]);

	// ------------------------------------------------------------ Sentidos

	const senses = (h: Host<FormVis>) => {
		const values = objAt(draft, "senses");
		const sense = (s: (typeof SENSES)[number]): Slot<FormVis> => ({
			vis: "senses",
			build: (el) => {
				lab(el, tk(`statblock.sense.${s}`));
				input(el, values, s, { kind: "numOrText", cls: "is-short", placeholder: T("sbForm.feet") });
			},
		});
		const title = (text: string): Slot<FormVis> => ({ vis: "senses", build: (el) => lab(el, text) });
		h.group("senses", () => {
			h.line([title(tk("statblock.senses")), sense("blindsight"), sense("darkvision"), sense("tremorsense")], "is-columns");
			h.line(
				[
					title(""),
					sense("truesight"),
					{
						vis: "senses",
						build: (el) => {
							lab(el, T("sbForm.passivePerception"));
							input(el, draft, "passive_perception", {
								kind: "numOrText",
								cls: "is-short",
								computed: (_sb, d) => (d.passivePerception !== undefined ? display(d.passivePerception) : ""),
							});
						},
					},
				],
				"is-columns",
			);
			h.line([
				{
					vis: "senses",
					cls: "is-grow",
					build: (el) => {
						lab(el, T("sbForm.otherSenses"));
						tags(el, draft, "senses_other");
					},
				},
			]);
		});
	};

	// ------------------------------------------------------------ Defensas

	const defenses = (h: Host<FormVis>) => {
		const damageIds = DAMAGE_TYPES as readonly string[];
		// Los tipos de daño y las tres frases de daño no mágico (guardadas en inglés, con la frase de los Manuales).
		const damageOptions: [string, string][] = [
			...DAMAGE_TYPES.map((t): [string, string] => [t, tk(`statblock.damage.${t}`)]),
			...DEFENSE_PHRASE_IDS.map((id): [string, string] => [defensePhraseText(id) ?? id, tk(`statblock.defenseShort.${id}`)]),
		];
		for (const key of ["vulnerabilities", "resistances", "immunities"] as const)
			h.line([
				{
					vis: key,
					target: key,
					cls: "is-grow",
					build: (el) => {
						lab(el, tk(`statblock.${key}`));
						toggles(el, () => stringsAt(draft, key), (l) => (draft[key] = l), damageOptions);
						tags(el, draft, key, { only: (x) => !damageIds.includes(x.toLowerCase()) && !defensePhrase(x), placeholder: T("sbForm.otherM") });
					},
				},
			]);
		const all = allConditions(settings);
		const conditionIds = all.map((c) => (c.custom ? c.name : c.id));
		h.line([
			{
				vis: "conditionImmunities",
				target: "conditionImmunities",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("sbForm.conditionImmunities"));
					toggles(el, () => stringsAt(draft, "condition_immunities"), (l) => (draft.condition_immunities = l), all.map((c) => [c.custom ? c.name : c.id, c.name]));
					tags(el, draft, "condition_immunities", { only: (x) => !conditionIds.some((c) => c.toLowerCase() === x.toLowerCase()), placeholder: T("sbForm.otherF") });
				},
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

	/** Plegable o no (1.9.3), en las entradas y en los bloques de conjuros. */
	const FOLDS: [string, string][] = [
		["", T("sbForm.foldNo")],
		["closed", T("sbForm.foldClosed")],
		["open", T("sbForm.foldOpen")],
	];
	const LEVELS: [string, string][] = Array.from({ length: 10 }, (_, n): [string, string] => [String(n), n === 0 ? T("sbForm.cantrips") : T(`sbForm.levelOrdinal.${n}` as TranslationKey)]);

	/**
	 * Lo preparado de los conjuros de un nivel de un PJ (1.10, paso 9; maqueta 6.2): ○ disponible (texto), ● preparado
	 * (`{ spell, prepared: true }`; en los trucos, conocido) y ★ siempre preparado (`{ spell, always: true }`; sin origen
	 * desde el 2026-12-14, decidido al probarlo). Al pulsar ○ o ●, cambia; con clic derecho (o al pulsar ★), «Siempre
	 * preparado» o quitarlo.
	 */
	const preparedMark = (cantrip: boolean) => ({
		state: (x: unknown) => {
			const o = isObj(x) ? x : undefined;
			if (o?.always === true) return { icon: "star", label: T("sbForm.spellAlways"), on: true };
			const on = o?.prepared === true;
			return { icon: "circle", label: cantrip ? T(on ? "sbForm.cantripKnown" : "sbForm.cantripUnknown") : T(on ? "sbForm.spellPrepared" : "sbForm.spellUnprepared"), on };
		},
		click: (x: unknown, text: string) => (isObj(x) && x.always === true ? undefined : isObj(x) && x.prepared === true ? text : { spell: text, prepared: true }),
		menu: (menu: Menu, x: unknown, text: string, set: (v: unknown) => void) => {
			const always = isObj(x) && x.always === true;
			menu.addItem((it) =>
				it
					.setTitle(T(always ? "sbForm.spellAlwaysRemove" : "sbForm.spellAlways"))
					.setIcon(always ? "star-off" : "star")
					.onClick(() => set(always ? text : { spell: text, always: true })),
			);
		},
	});

	/**
	 * Los máximos de un PJ (1.10, paso 9; maqueta 6.2): «Trucos máx. [3] Preparados máx. [9]» y la cuenta de lo marcado
	 * («Trucos 3 / 3 · Preparados 9 / 9»; sin los siempre preparados), en color de aviso si pasa de un máximo.
	 */
	const spellMaxRow = (card: HTMLElement, b: Obj, i: number) => {
		const r = fieldRow(card, "strakes-sb-spell-max");
		lab(r, T("sbForm.cantripsMax"));
		input(r, b, "cantrips_max", { kind: "int", cls: "is-tiny" });
		lab(r, T("sbForm.preparedMax"));
		input(r, b, "prepared_max", { kind: "int", cls: "is-tiny" });
		const count = r.createSpan("strakes-sb-options-count");
		refreshers.push((sb) => {
			const block = sb.spellcasting.find((x) => x.index === i);
			if (!block) return count.setText("");
			const part = (cantrips: boolean, label: string, max?: number) => {
				const n = block.levels.filter((l) => (l.level === 0) === cantrips).reduce((s, l) => s + l.marks.filter((m) => m.prepared && !m.always).length, 0);
				return { text: max ? `${label} ${n} / ${max}` : `${label} ${n}`, over: max !== undefined && n > max };
			};
			const parts = [part(true, T("sbForm.cantripsCount"), block.cantrips_max), part(false, T("sbForm.preparedCount"), block.prepared_max)];
			count.setText(`→ ${parts.map((p) => p.text).join(" · ")}`);
			count.toggleClass("is-over", parts.some((p) => p.over));
		});
	};

	const spellcastingEditor = (body: HTMLElement) => {
		const blocks = listAt(draft, "spellcasting");
		blocks.forEach((b, i) => {
			const card = mark(body.createDiv("strakes-sb-card"), `spell:${i}`);
			const top = card.createDiv("strakes-sb-card-top");
			input(top, b, "name", { placeholder: tk("statblock.spellcastingName"), cls: "is-wide" });
			cardButtons(top, blocks, i, "spellcasting");
			// «En guarida», solo si el statblock tiene guarida (1.10, paso 7).
			usesRow(card, b, { lair: draft.lair === true });
			textarea(card, b, "text").placeholder = T("sbForm.spellText");
			// Característica, CD y ataque (con el calculado en gris; regla 1).
			const st = mark(fieldRow(card), `spell:${i}:stats`);
			lab(st, T("sbForm.spellAbility"));
			keySelect(st, b, "ability", [["", "—"], ...ABILITIES.map((a): [string, string] => [a, tk(`statblock.ability.${a}`)])]);
			const mod = (d: Derived) => (typeof b.ability === "string" ? d.mods[b.ability as Ability] : undefined);
			lab(st, T("sbForm.dc"));
			input(st, b, "dc", {
				kind: "int",
				cls: "is-tiny",
				computed: (_sb, d) => {
					const m = mod(d);
					return m !== undefined && d.pbNum !== undefined ? String(8 + d.pbNum + m) : "";
				},
			});
			lab(st, T("sbForm.spellAttackBonus"));
			input(st, b, "attack", {
				kind: "int",
				cls: "is-tiny",
				computed: (_sb, d) => {
					const m = mod(d);
					return m !== undefined && d.pbNum !== undefined ? signed(d.pbNum + m) : "";
				},
			});
			// Pegado a la derecha (pedido del desarrollador el 2026-12-11).
			keySelect(st, b, "collapsible", FOLDS).addClass("is-end");
			if (pc) spellMaxRow(card, b, i);

			// Las listas, con su fila de usos («A voluntad» es un periodo más) y sus conjuros.
			const perDay = listAt(b, "per_day");
			perDay.forEach((p, j) => {
				const r = mark(card.createDiv("strakes-sb-spell-list"), `spell:${i}:perDay:${j}`);
				const line = usesRow(r, p, { title: T("sbForm.list"), each: true, will: true });
				cardButtons(line, perDay, j, `spellcasting.${i}.per_day`);
				tags(r, p, "spells", spellTags());
			});
			// Los niveles: «Trucos, 1.º … 9.º», espacios y cuándo vuelven (por defecto, tras un descanso largo).
			const levels = listAt(b, "levels");
			levels.forEach((l, j) => {
				const r = mark(card.createDiv("strakes-sb-spell-list"), `spell:${i}:level:${j}`);
				const line = usesRow(r, l, {
					title: T("sbForm.levelRow"),
					key: "slots",
					// «Mostrar como» (1.10, paso 9b; maqueta 6.5): en la tarjeta, un nivel en contador va en celdas.
					display: true,
					lead: (row) => select(row, LEVELS, () => String(typeof l.level === "number" ? l.level : Number(l.level) || 0), (v) => (l.level = Number(v))),
				});
				cardButtons(line, levels, j, `spellcasting.${i}.levels`);
				// En un PJ (1.10, paso 9; maqueta 6.2), cada conjuro con lo que tiene preparado: ○ / ● se pulsa; ★ (siempre
				// preparado) se pone con clic derecho.
				tags(r, l, "spells", { ...spellTags(), ...(pc ? { objects: { item: "spell", mark: preparedMark(Number(l.level) === 0) } } : {}) });
			});
			const adds = card.createDiv("strakes-sb-card-top");
			// Una lista nueva, de uno al día; un nivel nuevo, sin recuperación (2026-12-14, como las listas: se elige al rellenarlo).
			addButton(adds, T("sbForm.addList"), () => perDay.push({ uses: 1, spells: [] }));
			addButton(adds, T("sbForm.addLevel"), () => levels.push({ level: levels.length ? Math.min(9, Math.max(...levels.map((x) => Number(x.level) || 0)) + 1) : 0, spells: [] }));
			mark(textarea(card, b, "footer"), `spell:${i}:footer`).placeholder = T("sbForm.footer");
		});
		addButton(body, T("sbForm.addSpellcasting"), () => blocks.push({ name: "" }));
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
			usesRow(card, e, { lair: draft.lair === true, display: true });
			// Los contadores con nombre (1.10, paso 7; maqueta 5.2): «Contador [nombre] Usos [n] / [periodo] Además [ ] ↑ ↓ 🗑».
			const counters: Obj[] = Array.isArray(e.counters) ? (e.counters as Obj[]) : [];
			counters.forEach((c, j) => {
				if (!isObj(c)) return;
				const line = usesRow(card, c, {
					display: true,
					lead: (row) => {
						lab(row, T("sbForm.counter"));
						input(row, c, "name", { placeholder: T("sbForm.counterName") });
					},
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
			keySelect(where, e, "collapsible", FOLDS);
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

	// ------------------------------------------------------------ Legendarias y de guarida; Bestiario

	const legendary = (h: Host<FormVis>) => {
		h.line([{ vis: "legendary", build: (el) => el.createDiv({ cls: "strakes-sb-subtitle", text: tk("statblock.section.legendary_actions") }) }]);
		h.line([
			{
				vis: "legendary",
				target: "legendary_uses",
				build: (el) => {
					lab(el, T("sbForm.legendaryUses"));
					input(el, draft, "legendary_uses", { kind: "int", cls: "is-tiny", placeholder: String(DEFAULT_LEGENDARY_USES) });
					el.createSpan({ text: T("sbForm.perRoundShort") });
					// «En guarida», solo si el statblock tiene guarida (1.10, paso 7); lo escrito se conserva.
					if (draft.lair === true) {
						lab(el, T("sbForm.usesLair"));
						input(el, draft, "legendary_uses_lair", { kind: "int", cls: "is-tiny" });
					}
				},
			},
		]);
		h.line([{ vis: "legendary", target: "legendary_header", cls: "is-grow", build: (el) => textarea(el, draft, "legendary_header", (sb) => legendaryIntro({ ...sb, legendary_header: "" })) }]);
		h.line([{ vis: "lair", build: (el) => el.createDiv({ cls: "strakes-sb-subtitle", text: tk("statblock.section.lair_actions") }) }]);
		h.line([
			{
				vis: "lair",
				target: "lair_actions_header",
				cls: "is-grow",
				build: (el) => (textarea(el, draft, "lair_actions_header").placeholder = T("sbForm.lairActionsHeader")),
			},
		]);
	};

	const bestiary = (h: Host<FormVis>) => {
		const label = (prefix: string, ids: string[]) => (x: string) => (ids.includes(x.toLowerCase()) ? tk(`${prefix}.${x.toLowerCase()}`) : x);
		h.line([
			{
				vis: "source",
				target: "source",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("sbForm.source"));
					input(el, draft, "source", { cls: "is-wide" });
				},
			},
			{
				vis: "page",
				target: "page",
				build: (el) => {
					lab(el, T("sbForm.page"));
					input(el, draft, "page", { kind: "int", cls: "is-tiny" });
				},
			},
		]);
		h.line([
			{
				vis: "habitat",
				target: "habitat",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("sbForm.habitat"));
					tags(el, draft, "habitat", { label: label("sbForm.habitatName", HABITATS), suggest: () => HABITATS.map((x) => ({ value: x, label: tk(`sbForm.habitatName.${x}`) })) });
				},
			},
		]);
		h.line([
			{
				vis: "treasure",
				target: "treasure",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("sbForm.treasure"));
					tags(el, draft, "treasure", { label: label("sbForm.treasureName", TREASURES), suggest: () => TREASURES.map((x) => ({ value: x, label: tk(`sbForm.treasureName.${x}`) })) });
				},
			},
		]);
	};

	// ------------------------------------------------------------ las secciones

	const config = (h: Host<FormVis>) =>
		h.line([
			{
				vis: "always",
				build: (el) => {
					// Plantilla (propiedad `layout`), por nombre. Una que ya no existe (borrada o renombrada) se sigue ofreciendo,
					// para que se vea qué tiene escrito la nota; mientras, se dibuja con la general. Al cambiarla, cambia qué se ve.
					lab(el, T("sbForm.template"));
					const templates = allTemplates(settings).map((t): [string, string] => [t.name, t.name]);
					const current = typeof draft.layout === "string" ? draft.layout : "";
					if (current && !templates.some(([n]) => n === current)) templates.push([current, current]);
					select(el, [["", T("sbForm.templateDefault", { name: defaultTemplate(settings).name })], ...templates], () => display(draft.layout), (v) => (v ? (draft.layout = v) : delete draft.layout)).addEventListener(
						"change",
						rerender,
					);
				},
			},
			{
				vis: "always",
				build: (el) => {
					lab(el, T("sbForm.columns"));
					select(
						el,
						[
							["", T("sbForm.columnsDefault")],
							["1", T("settings.oneColumn")],
							["2", T("settings.twoColumns")],
							["3", T("settings.threeColumns")],
							["4", T("settings.fourColumns")],
						],
						() => display(draft.columns),
						(v) => (v ? (draft.columns = Number(v)) : delete draft.columns),
					);
				},
			},
			{
				vis: "always",
				cls: "is-end",
				build: (el) => {
					iconButton(el, "layout-template", T("main.openTemplateEditor"), () => void openTemplateEditor(plugin, "statblock", ctx.file ? { file: ctx.file, draft } : undefined));
				},
			},
		]);

	const hasValue = (...keys: string[]) => keys.some((k) => display(draft[k]).trim() !== "");
	const listed = (k: string) => Array.isArray(draft[k]) && (draft[k] as unknown[]).length > 0;
	const entries = listAt(draft, "entries");
	type Section = { key: string; target: string; empty?: boolean; build: (h: Host<FormVis>) => void };
	// Un PJ (1.10, paso 2): Clases en lugar de Desafío, y sin las acciones legendarias ni el bestiario.
	const sections: Section[] = [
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
			? []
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

	kit.renderSections(sections, (v) => shownBy(usage, v), showAll);
}
