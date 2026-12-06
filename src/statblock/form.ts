import { AbstractInputSuggest, App, Menu, setIcon } from "obsidian";
import { notify } from "../ui/notify";
import { contentLanguage, T, TC, TranslationKey } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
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
import { LinkKind, wrapLinkTag } from "../links/linkTags";
import { addLinkAsItems } from "../links/linkMenu";
import { IndexMove, removeMove, swapMove } from "./uses";
import { allTemplates, defaultTemplate, templateFor } from "./template";
import { attackBonus, partAverage, PhraseContext, saveDc } from "./attacks";
import { FormVis, shownBy, templateUsage } from "./formVisibility";
import { fillAttackFrom, WEAPON_IDS, weaponId } from "./weapons";
import { allArmors, allWeapons, armorClass, findWeapon, gearArmors, gearMark, weaponProficientIn } from "./equipment";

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

type Obj = Record<string, unknown>;
type Refresher = (sb: Statblock, d: Derived) => void;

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
}

export interface FormContext {
	plugin: StrakesTTRPG;
	draft: Draft;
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
 * Valores del statblock (tamaños, tipos, daños, habilidades, condiciones, títulos de sección…): en el idioma
 * del contenido, para que lo que se edita se corresponda con lo que se ve (decisión del desarrollador).
 * Las etiquetas propias del formulario (`sbForm.*`) son interfaz y van con `T`.
 */
const tk = (key: string, vars?: Record<string, string | number>) => TC(key as TranslationKey, vars);

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** El objeto `obj[key]`, creándolo si no lo es (p. ej. `speed`). */
function objAt(obj: Obj, key: string): Obj {
	if (!isObj(obj[key])) obj[key] = {};
	return obj[key] as Obj;
}

/** La lista `obj[key]` (creándola si no lo es), solo con objetos. Un objeto suelto cuenta como lista de uno. */
function listAt(obj: Obj, key: string): Obj[] {
	const v = obj[key];
	const list = Array.isArray(v) ? (v as unknown[]).filter(isObj) : isObj(v) ? [v] : [];
	obj[key] = list;
	return list;
}

/** Lista de textos `obj[key]`; un texto suelto cuenta como lista de uno. */
function stringsAt(obj: Obj, key: string): string[] {
	const v = obj[key];
	const list = Array.isArray(v) ? v.map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : "")).filter(Boolean) : typeof v === "string" && v ? [v] : [];
	obj[key] = list;
	return list;
}

const display = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** Un número entero, o `undefined` si el texto no lo es. */
function parseIntOrUndefined(text: string): number | undefined {
	const t = text.trim().replace(/^−/, "-");
	return /^[+-]?\d+$/.test(t) ? Number(t) : undefined;
}

/** Número si el texto lo es («+9» → 9, «12» → 12); si no, el texto. */
function numOrText(text: string): number | string {
	const t = text.trim().replace(/^−/, "-");
	return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : text.trim();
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

/** Sugerencias para un campo de texto: una lista de opciones con su etiqueta. */
class OptionSuggest extends AbstractInputSuggest<{ value: string; label: string }> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private options: () => { value: string; label: string }[],
		private onPick: (value: string, label: string) => void,
	) {
		super(app, input);
	}

	getSuggestions(query: string): { value: string; label: string }[] {
		const q = query.trim().toLowerCase();
		return this.options().filter((o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
	}

	renderSuggestion(o: { value: string; label: string }, el: HTMLElement): void {
		el.setText(o.label);
	}

	selectSuggestion(o: { value: string; label: string }): void {
		this.input.value = o.label;
		this.onPick(o.value, o.label);
		this.close();
	}
}

const CR_OPTIONS = ["0", "1/8", "1/4", "1/2", ...Array.from({ length: 30 }, (_, i) => String(i + 1))];

/**
 * Botón de enlaces de un cuadro de texto (§10.2): con texto seleccionado, Condición, Criatura o Conjuro lo
 * envuelve en su marca (`{@condition texto}`…; sin selección, un aviso). El conjuro se ve como texto hasta
 * la 1.6. **Nombre de la criatura** (2026-11-26) pone `{@name}` en el cursor o en lugar de lo seleccionado
 * (ver `nameTags.ts`), y `{@Name}` si va al principio de una frase o lo seleccionado empieza en mayúscula.
 */
function linkButton(wrap: HTMLElement, el: HTMLTextAreaElement): void {
	const b = wrap.createEl("button", { cls: "clickable-icon strakes-sb-link-button", attr: { "aria-label": T("sbForm.link") } });
	setIcon(b, "link");
	b.addEventListener("click", (evt) => {
		evt.preventDefault();
		const s = textSelection(el);
		const menu = new Menu();
		const add = (label: string, kind: LinkKind) =>
			menu.addItem((i) =>
				i.setTitle(label).onClick(() => {
					if (!s.selected.trim()) {
						notify(T("sbForm.selectToLink"));
						return;
					}
					s.insert(wrapLinkTag(s.selected, kind));
				}),
			);
		add(T("sbForm.linkCondition"), "condition");
		add(T("sbForm.linkCreature"), "creature");
		add(T("sbForm.linkSpell"), "spell");
		add(T("sbForm.linkWeapon"), "weapon");
		add(T("sbForm.linkArmor"), "armor");
		menu.addSeparator();
		menu.addItem((i) => i.setTitle(T("sbForm.linkName")).onClick(() => s.insert(nameTagFor(s))));
		menu.showAtMouseEvent(evt);
	});

	/**
	 * Clic derecho en el cuadro de texto (2026-11-26): «Enlazar como» con su submenú (`linkMenu.ts`) y Nombre
	 * de la criatura. El menú propio sustituye al del sistema, que no se puede ampliar. Sin Cortar, Copiar ni
	 * Pegar: usaban el portapapeles y la revisión de la tienda de la 1.4.3 lo señalaba («Clipboard Access»);
	 * se quitaron a petición del desarrollador (siguen Ctrl+X, Ctrl+C y Ctrl+V).
	 */
	el.addEventListener("contextmenu", (evt) => {
		evt.preventDefault();
		const s = textSelection(el);
		const menu = new Menu();
		addLinkAsItems(menu, s.selected.trim() !== "", (kind) => s.insert(wrapLinkTag(s.selected, kind)));
		menu.addItem((i) => i.setTitle(T("sbForm.linkName")).setIcon("user").onClick(() => s.insert(nameTagFor(s))));
		menu.showAtMouseEvent(evt);
	});
}

/** La selección de un cuadro de texto al abrir un menú, y cómo cambiarla luego por otro texto. */
function textSelection(el: HTMLTextAreaElement): { selected: string; before: string; insert: (text: string) => void } {
	const { selectionStart: start, selectionEnd: end, value } = el;
	return {
		selected: value.slice(start, end),
		before: value.slice(0, start),
		insert: (text) => {
			el.setRangeText(text, start, end, "end");
			el.dispatchEvent(new Event("input"));
			el.focus();
		},
	};
}

/**
 * La marca del nombre para «Nombre de la criatura»: `{@Name}` al principio de una frase o si lo seleccionado
 * empieza en mayúscula; si no, `{@name}`. Los espacios de los bordes de la selección se quedan.
 */
function nameTagFor(s: { selected: string; before: string }): string {
	const has = s.selected.trim() !== "";
	const capital = has ? /^\s*\p{Lu}/u.test(s.selected) : sentenceStart(s.before);
	const tag = capital ? "{@Name}" : "{@name}";
	return has ? `${/^\s*/.exec(s.selected)?.[0] ?? ""}${tag}${/\s*$/.exec(s.selected)?.[0] ?? ""}` : tag;
}

/** ¿Empieza una frase lo que va detrás de este texto? (al principio, o tras «.», «!», «?» o un salto de línea). */
function sentenceStart(before: string): boolean {
	return /(^|[.!?\n])\s*$/.test(before);
}

/** Un hueco de la fila: su campo (o campos), de qué depende que se vea y, si lo tiene, el destino de los clics de la vista previa. */
interface Slot {
	vis: FormVis;
	build: (el: HTMLElement) => void;
	cls?: string;
	target?: string;
}

/** Dónde se dibuja una sección: en su sitio o, con los campos que la plantilla no muestra, en «No se muestran». */
interface Host {
	/** Una fila de huecos; los que no son de esta parte del formulario se dibujan invisibles. Sin ninguno que sí, no hay fila. */
	line(slots: Slot[], cls?: string): void;
	/** Filas agrupadas y marcadas (la línea de tipo, la velocidad, los sentidos), para los clics de la vista previa. */
	group(target: string, fn: () => void, nofocus?: boolean): void;
	/** Un trozo con forma propia (la tabla de características): `real(v)`, si lo de `v` es de esta parte del formulario. */
	area(vises: FormVis[], build: (el: HTMLElement, real: (v: FormVis) => boolean) => void): void;
}

/** Hace invisible e inerte un campo que deja su hueco (y sin destino de los clics de la vista previa). */
function placeholder(el: HTMLElement): void {
	el.addClass("is-placeholder");
	el.setAttr("inert", "");
	el.setAttr("aria-hidden", "true");
	el.removeAttribute("data-sb-target");
	for (const x of Array.from(el.querySelectorAll("[data-sb-target]"))) x.removeAttribute("data-sb-target");
}

/** Dibuja el formulario en `container`. */
export function buildForm(container: HTMLElement, ctx: FormContext): void {
	const { draft, plugin } = ctx;
	const app = plugin.app;
	const settings = plugin.settings;
	const refreshers: Refresher[] = [];
	const refresh = () => {
		const sb = readStatblock(draft, ctx.fallbackName);
		const d = derive(sb, true);
		for (const r of refreshers) r(sb, d);
	};
	const changed = () => {
		ctx.changed();
		refresh();
	};
	const rerender = () => ctx.rerender();
	container.empty();
	container.addClass("strakes-sb-form");

	// Lo que muestra la plantilla del statblock.
	const usage = templateUsage(templateFor(settings, typeof draft.layout === "string" ? draft.layout : undefined));
	const showAll = settings.statblockFormShowAll;
	const shown = (v: FormVis) => showAll || shownBy(usage, v);
	const stash = (o: object): Stash => {
		let s = ctx.stashed.get(o);
		if (!s) ctx.stashed.set(o, (s = {}));
		return s;
	};

	// ------------------------------------------------------------ piezas

	/** Campos de texto de cada propiedad (para los que salen dos veces: en su sitio y su hueco). */
	const peers = new WeakMap<Obj, Map<string, HTMLInputElement[]>>();
	/** Marca un campo con el destino de los clics de la vista previa (`data-sb-target`). */
	const mark = <E extends HTMLElement>(el: E, target: string): E => {
		el.setAttr("data-sb-target", target);
		return el;
	};
	/**
	 * Una sección plegable. Por defecto sale abierta, salvo las de Lanzamiento de conjuros en adelante si están vacías
	 * (`empty`; pedido del desarrollador, 2026-11-26, al crear y al editar) y «No se muestran». Lo que el usuario abra o
	 * cierre se recuerda (`ctx.openSections`) aunque el formulario se vuelva a dibujar.
	 */
	const section = (key: string, target: string, empty = false): HTMLElement => {
		const det = mark(container.createEl("details", { cls: "strakes-sb-section" }), `section:${target}`);
		const byDefault = !empty;
		det.open = ctx.openSections.get(target) ?? byDefault;
		// Solo se guarda lo distinto del valor por defecto (el evento también salta al abrirla aquí).
		det.addEventListener("toggle", () => (det.open === byDefault ? ctx.openSections.delete(target) : ctx.openSections.set(target, det.open)));
		det.createEl("summary", { text: tk(key) });
		return det.createDiv("strakes-sb-section-body");
	};
	/** Una fila suelta (dentro de las tarjetas de entradas y conjuros). */
	const fieldRow = (parent: HTMLElement, cls = ""): HTMLElement => parent.createDiv(`strakes-sb-field ${cls}`.trim());
	const lab = (parent: HTMLElement, text: string): HTMLElement => parent.createSpan({ cls: "strakes-sb-label", text });

	/**
	 * Campo de texto ligado a `obj[key]`. `kind`: `text` (texto), `int` (entero; otra cosa no se guarda y
	 * el campo se marca), `numOrText` (número si lo es, si no el texto). `computed` da el placeholder.
	 */
	const input = (
		parent: HTMLElement,
		obj: Obj,
		key: string,
		opts: { kind?: "text" | "int" | "numOrText"; placeholder?: string; computed?: (sb: Statblock, d: Derived) => string; cls?: string } = {},
	): HTMLInputElement => {
		const el = parent.createEl("input", { type: "text", cls: `strakes-sb-input ${opts.cls ?? ""}`.trim() });
		el.value = display(obj[key]);
		if (opts.placeholder) el.placeholder = opts.placeholder;
		// Si el mismo campo sale en dos sitios (en su sitio y, invisible, su hueco), lo escrito en uno pasa al otro.
		let byKey = peers.get(obj);
		if (!byKey) peers.set(obj, (byKey = new Map<string, HTMLInputElement[]>()));
		const same = byKey.get(key) ?? [];
		byKey.set(key, same);
		same.push(el);
		el.addEventListener("input", () => {
			for (const other of same) if (other !== el) other.value = el.value;
			const text = el.value;
			const kind = opts.kind ?? "text";
			el.removeClass("is-invalid");
			if (!text.trim()) delete obj[key];
			else if (kind === "int") {
				const n = parseIntOrUndefined(text);
				if (n === undefined) {
					el.addClass("is-invalid");
					delete obj[key];
				} else obj[key] = n;
			} else if (kind === "numOrText") obj[key] = numOrText(text);
			else obj[key] = text;
			changed();
		});
		const computed = opts.computed;
		if (computed) refreshers.push((sb, d) => (el.placeholder = computed(sb, d)));
		return el;
	};
	const textarea = (parent: HTMLElement, obj: Obj, key: string, placeholder?: (sb: Statblock, d: Derived) => string): HTMLTextAreaElement => {
		const wrap = parent.createDiv("strakes-sb-textarea-wrap");
		const el = wrap.createEl("textarea", { cls: "strakes-sb-textarea" });
		linkButton(wrap, el);
		el.value = display(obj[key]);
		el.rows = 3;
		el.addEventListener("input", () => {
			if (el.value.trim()) obj[key] = el.value;
			else delete obj[key];
			changed();
		});
		if (placeholder) refreshers.push((sb, d) => (el.placeholder = placeholder(sb, d)));
		return el;
	};
	const check = (parent: HTMLElement, label: string, get: () => boolean, set: (v: boolean) => void, after?: () => void): HTMLInputElement => {
		const l = parent.createEl("label", { cls: "strakes-sb-check" });
		const cb = l.createEl("input", { type: "checkbox" });
		cb.checked = get();
		l.appendText(label);
		cb.addEventListener("change", () => {
			set(cb.checked);
			changed();
			after?.();
		});
		return cb;
	};
	const boolCheck = (parent: HTMLElement, label: string, obj: Obj, key: string, after?: () => void) =>
		check(parent, label, () => obj[key] === true, (v) => (v ? (obj[key] = true) : delete obj[key]), after);
	const select = (parent: HTMLElement, options: [string, string][], get: () => string, set: (v: string) => void): HTMLSelectElement => {
		const el = parent.createEl("select", { cls: "dropdown strakes-sb-select" });
		for (const [value, label] of options) el.createEl("option", { value, text: label });
		el.value = get();
		el.addEventListener("change", () => {
			set(el.value);
			changed();
		});
		return el;
	};
	/** Un desplegable ligado a `obj[key]`; el valor vacío borra la clave. */
	const keySelect = (parent: HTMLElement, obj: Obj, key: string, options: [string, string][], after?: () => void) => {
		const el = select(parent, options, () => display(obj[key]), (v) => (v ? (obj[key] = v) : delete obj[key]));
		if (after) el.addEventListener("change", after);
		return el;
	};
	const intField = (parent: HTMLElement, obj: Obj, key: string, placeholder = "") => input(parent, obj, key, { kind: "int", cls: "is-tiny", placeholder });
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

	/** Botones que alternan valores de una lista (daños, condiciones, armaduras, armas). */
	const toggles = (parent: HTMLElement, list: () => string[], save: (l: string[]) => void, options: [string, string][]) => {
		const wrap = parent.createDiv("strakes-sb-toggles");
		for (const [value, label] of options) {
			const b = wrap.createEl("button", { cls: "strakes-sb-toggle", text: label });
			const on = () => list().some((x) => x.toLowerCase() === value.toLowerCase());
			b.toggleClass("is-active", on());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				const l = list();
				save(on() ? l.filter((x) => x.toLowerCase() !== value.toLowerCase()) : [...l, value]);
				b.toggleClass("is-active", on());
				changed();
			});
		}
		return wrap;
	};

	/**
	 * Etiquetas (tamaño, tipo, subtipos, idiomas, equipo…; regla 2 de la maqueta, conjunto abierto): cada una con su ×; se
	 * añaden con Intro, al elegir una sugerencia o al salir del campo. `only` filtra cuáles se muestran (las demás de la
	 * lista se conservan); `label` traduce las conocidas; `suggest` ofrece opciones (sin las que ya están); `strict`, solo
	 * las sugeridas (lo demás se marca y no se añade).
	 */
	const tags = (
		parent: HTMLElement,
		obj: Obj,
		key: string,
		opts: {
			only?: (x: string) => boolean;
			label?: (x: string) => string;
			suggest?: () => { value: string; label: string }[];
			strict?: boolean;
			placeholder?: string;
			/** Cómo se guarda lo escrito (p. ej. con la marca de conjuro). */
			toValue?: (x: string) => string;
		} = {},
	) => {
		const wrap = parent.createDiv("strakes-sb-tags");
		const chips = wrap.createDiv("strakes-sb-tag-list");
		const field = wrap.createEl("input", { type: "text", cls: "strakes-sb-input strakes-sb-tag-input", placeholder: opts.placeholder ?? "" });
		const draw = () => {
			chips.empty();
			for (const x of stringsAt(obj, key)) {
				if (opts.only && !opts.only(x)) continue;
				const chip = chips.createSpan({ cls: "strakes-sb-tag", text: opts.label ? opts.label(x) : x });
				const rm = chip.createSpan({ cls: "strakes-sb-tag-remove", attr: { "aria-label": T("sbForm.remove") } });
				setIcon(rm, "x");
				rm.addEventListener("click", () => {
					obj[key] = stringsAt(obj, key).filter((y) => y !== x);
					draw();
					changed();
				});
			}
		};
		const options = () => {
			const have = stringsAt(obj, key).map((x) => x.toLowerCase());
			return (opts.suggest?.() ?? []).filter((o) => !have.includes(o.value.toLowerCase()));
		};
		const add = (value: string) => {
			let v = value.trim();
			if (!v) return;
			// Escrito con su nombre traducido («Infraoscuridad») o su valor: se guarda su valor («underdark»).
			const match = opts.suggest?.().find((o) => o.label.toLowerCase() === v.toLowerCase() || o.value.toLowerCase() === v.toLowerCase());
			if (match) v = match.value;
			else if (opts.strict) {
				field.addClass("is-invalid");
				return;
			} else if (opts.toValue) v = opts.toValue(v);
			const list = stringsAt(obj, key);
			if (!list.some((x) => x.toLowerCase() === v.toLowerCase())) obj[key] = [...list, v];
			field.value = "";
			draw();
			changed();
		};
		field.addEventListener("input", () => field.removeClass("is-invalid"));
		field.addEventListener("keydown", (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			add(field.value);
		});
		// Al salir del campo se añade lo escrito, con un retraso: si se eligió una sugerencia con el ratón,
		// ya se añadió ella y el campo está vacío.
		field.addEventListener("blur", () => window.setTimeout(() => add(field.value), 200));
		if (opts.suggest) new OptionSuggest(app, field, options, (value) => add(value));
		draw();
		return wrap;
	};

	/**
	 * Un campo de texto con sugerencias que guarda un id si lo escrito es una de ellas (por su nombre o su id) y, si no, el
	 * texto (el tipo de daño de un ataque, «qué» de los objetivos).
	 */
	const suggestField = (parent: HTMLElement, obj: Obj, key: string, options: { value: string; label: string }[], cls = "is-short", placeholderText = "") => {
		const el = parent.createEl("input", { type: "text", cls: `strakes-sb-input ${cls}`, placeholder: placeholderText });
		const known = (text: string) => options.find((o) => o.label.toLowerCase() === text.toLowerCase() || o.value.toLowerCase() === text.toLowerCase());
		el.value = known(display(obj[key]))?.label ?? display(obj[key]);
		const set = (text: string) => {
			const t = text.trim();
			if (!t) delete obj[key];
			else obj[key] = known(t)?.value ?? t;
			changed();
		};
		el.addEventListener("input", () => set(el.value));
		new OptionSuggest(app, el, () => options, (_v, label) => set(label));
		return el;
	};

	/** Listas de conjuros: lo escrito se guarda con su marca de conjuro y la nota fuera, y se ve sin marcas. */
	const spellTags = () => ({ placeholder: T("sbForm.addSpell"), toValue: spellItemFromInput, label: spellItemLabel });

	const RECHARGE: [string, string][] = [
		["", "—"],
		["6", tk("statblock.recharge6")],
		...["5", "4", "3", "2"].map((n): [string, string] => [n, tk("statblock.recharge", { n })]),
		["short", tk("statblock.rechargeShort")],
		["long", tk("statblock.rechargeLong")],
		["short_or_long", tk("statblock.rechargeShortOrLong")],
		["short_one", tk("statblock.rechargeShortOne")],
		["short_half", tk("statblock.rechargeShortHalf")],
	];
	const USES_PER: [string, string][] = [
		["day", T("sbForm.perDay")],
		["short", T("sbForm.perShortRest")],
		["long", T("sbForm.perLongRest")],
		["round", T("sbForm.perRound")],
	];

	/**
	 * La fila de usos (regla 4 de la maqueta), igual en todas partes: `Usos [ ] / [Día >]   En guarida [ ]   Recarga [ >]`.
	 * En las listas de conjuros, con «Cada uno» y sin la guarida, y «A voluntad» desactiva lo demás; en los niveles,
	 * «Espacios» (`key: slots`) y por defecto tras un descanso largo. `title` va delante y `lead`, entre él y los usos.
	 */
	const usesRow = (
		parent: HTMLElement,
		obj: Obj,
		o: { per: [string, string][]; byDefault: string; key?: "uses" | "slots"; lair?: boolean; each?: boolean; title?: string; lead?: (r: HTMLElement) => void },
	): HTMLElement => {
		const r = fieldRow(parent, "strakes-sb-uses");
		if (o.title) lab(r, o.title);
		o.lead?.(r);
		lab(r, o.key === "slots" ? T("sbForm.slots") : T("sbForm.uses"));
		const uses = input(r, obj, o.key ?? "uses", { kind: "int", cls: "is-tiny" });
		r.createSpan({ text: "/" });
		const per = select(r, o.per, () => (typeof obj.uses_per === "string" ? obj.uses_per : o.byDefault), (v) => (v === o.byDefault ? delete obj.uses_per : (obj.uses_per = v)));
		if (o.lair) {
			lab(r, T("sbForm.usesLair"));
			input(r, obj, "uses_lair", { kind: "int", cls: "is-tiny" });
		}
		const each = o.each ? boolCheck(r, T("sbForm.each"), obj, "each") : undefined;
		lab(r, T("sbForm.recharge"));
		const recharge = select(r, RECHARGE, () => display(obj.recharge), (v) => (v ? (obj.recharge = /^\d$/.test(v) ? Number(v) : v) : delete obj.recharge));
		// «A voluntad»: sin usos, cada uno ni recarga (desactivados en su sitio; lo escrito se conserva).
		const sync = () => {
			const will = obj.uses_per === "will";
			for (const el of [uses, each, recharge]) if (el) el.disabled = will;
			// Una lista sin usos ni recarga es de uno al día (lo que dibuja el statblock; revisión de la 1.6).
			if (o.each) uses.placeholder = will || obj.recharge !== undefined ? "" : "1";
		};
		per.addEventListener("change", sync);
		recharge.addEventListener("change", sync);
		sync();
		return r;
	};

	/** Mover y quitar. `path` es la lista en las claves de lo gastado (`entries`, `spellcasting.0.levels`…). */
	const cardButtons = (card: HTMLElement, list: Obj[], i: number, path: string) => {
		const bar = card.createDiv("strakes-sb-card-buttons");
		const btn = (icon: string, label: string, disabled: boolean, move: IndexMove, run: () => void) => {
			const b = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
			setIcon(b, icon);
			if (disabled) b.disabled = true;
			b.addEventListener("click", (e) => {
				e.preventDefault();
				run();
				ctx.remapUsed(path, move);
				changed();
				rerender();
			});
		};
		btn("arrow-up", T("sbForm.moveUp"), i === 0, swapMove(i, i - 1), () => list.splice(i - 1, 0, ...list.splice(i, 1)));
		btn("arrow-down", T("sbForm.moveDown"), i === list.length - 1, swapMove(i, i + 1), () => list.splice(i + 1, 0, ...list.splice(i, 1)));
		btn("trash-2", T("sbForm.remove"), false, removeMove(i), () => list.splice(i, 1));
	};
	const addButton = (parent: HTMLElement, label: string, run: () => void) => {
		const b = parent.createEl("button", { cls: "strakes-sb-add", text: label });
		b.addEventListener("click", (e) => {
			e.preventDefault();
			run();
			changed();
			rerender();
		});
		return b;
	};
	/** Botón de quitar (una parte del daño, una herramienta, el bonificador alternativo…). */
	const iconRemove = (parent: HTMLElement, run: () => void) => {
		const b = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": T("sbForm.remove") } });
		setIcon(b, "x");
		b.addEventListener("click", (e) => {
			e.preventDefault();
			run();
			changed();
			rerender();
		});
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

	const general = (h: Host) => {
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
				// Enjambre: la casilla muestra el tamaño de sus criaturas; al desmarcarla, se borra.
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
									if (!v) delete draft.swarm_creature_size;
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
	};

	// ------------------------------------------------------------ Desafío

	const challenge = (h: Host) => {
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

	const combat = (h: Host) => {
		h.line([
			{
				vis: "ac",
				target: "ac",
				cls: "is-grow",
				build: (el) => {
					lab(el, tk("statblock.ac"));
					// 1.7, paso 4 (maqueta 3.1): vacías, la CA y la nota salen de las armaduras del equipo, en gris. Con la CA
					// escrita, la nota no se calcula.
					const armors = (sb: Statblock) => gearArmors(sb.gear, settings);
					input(el, draft, "ac", { kind: "numOrText", cls: "is-tiny", computed: (sb) => String(armorClass(armors(sb).map((a) => a.armor), sb.scores.dex) ?? "") });
					lab(el, T("sbForm.acNote"));
					input(el, draft, "ac_note", { cls: "is-wide", computed: (sb) => (sb.ac === undefined ? armors(sb).map((a) => a.armor.name).join(", ") : "") });
				},
			},
			{
				vis: "initiative",
				target: "initiative",
				build: (el) => {
					lab(el, tk("statblock.initiative"));
					profChecks(el, () => readProf(draft.initiative_proficiency), (p) => (p === "none" ? delete draft.initiative_proficiency : (draft.initiative_proficiency = p)));
					input(el, draft, "initiative", { kind: "numOrText", cls: "is-tiny", computed: (_sb, d) => (typeof d.initiative === "number" ? signed(d.initiative) : "") });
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
		]);
		const speed = objAt(draft, "speed");
		const sp = (s: (typeof SPEEDS)[number]): Slot => ({
			vis: "speed",
			build: (el) => {
				lab(el, s === "walk" ? T("sbForm.walk") : tk(`statblock.speed.${s}`));
				input(el, speed, s, { kind: "numOrText", cls: "is-short", placeholder: T("sbForm.feet") });
			},
		});
		const title = (text: string): Slot => ({ vis: "speed", build: (el) => lab(el, text) });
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

	const abilities = (h: Host) => h.area(["scores", "mods", "saves"], abilitiesEditor);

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

	const proficiencies = (h: Host) => {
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
		const training = (key: string, field: "armorProficiencies" | "weaponProficiencies", ids: readonly string[], prefix: string, more: Parameters<typeof tags>[3] = {}): Slot => ({
			vis: field,
			target: field,
			cls: "is-grow",
			build: (el) => {
				lab(el, tk(`statblock.${field}`));
				toggles(el, () => stringsAt(draft, key), (l) => (draft[key] = l), ids.map((id) => [id, tk(`${prefix}.${id}`)]));
				tags(el, draft, key, { only: (x) => !ids.includes(x.toLowerCase()), placeholder: T("sbForm.otherF"), ...more });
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

	const gear = (h: Host) =>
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
					tags(el, draft, "gear", {
						label: plainTags,
						suggest: () => [...allWeapons(settings).map((w) => ({ value: `{@weapon ${w.name}}`, label: w.name })), ...allArmors(settings).map((a) => ({ value: `{@armor ${a.name}}`, label: a.name }))],
						toValue: (x) => gearMark(x, settings),
					});
				},
			},
		]);

	// ------------------------------------------------------------ Sentidos

	const senses = (h: Host) => {
		const values = objAt(draft, "senses");
		const sense = (s: (typeof SENSES)[number]): Slot => ({
			vis: "senses",
			build: (el) => {
				lab(el, tk(`statblock.sense.${s}`));
				input(el, values, s, { kind: "numOrText", cls: "is-short", placeholder: T("sbForm.feet") });
			},
		});
		const title = (text: string): Slot => ({ vis: "senses", build: (el) => lab(el, text) });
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

	const defenses = (h: Host) => {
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
	const damageEditor = (parent: HTMLElement, obj: Obj, key: string, attack?: Obj) => {
		const options = listAt(obj, key);
		if (!options.length) options.push({ parts: [] });
		const box = parent.createDiv("strakes-sb-damage");
		const damageTypes = DAMAGE_TYPES.map((t) => ({ value: t, label: tk(`statblock.damage.${t}`) }));
		options.forEach((o, oi) => {
			const opt = box.createDiv("strakes-sb-damage-option");
			const parts = listAt(o, "parts");
			const first = oi === 0 ? T("sbForm.damage") : T("sbForm.orOption");
			parts.forEach((p, pi) => {
				const pr = fieldRow(opt, "strakes-sb-damage-part");
				lab(pr, pi === 0 ? first : T("sbForm.plus"));
				// El promedio delante, como en la frase («5 (1d6 + 2)»): vacío, muestra el calculado en gris.
				const manual = intField(pr, p, "average");
				// «NdM» o un número, y lo que se sume detrás («1d6+3») cuenta como extra (`readDamagePart`); lo que no se
				// entiende se marca.
				const dice = input(pr, p, "dice", { placeholder: "1d6", cls: "is-tiny" });
				const checkDice = () => dice.toggleClass("is-invalid", !!dice.value.trim() && !readDamagePart({ dice: dice.value }));
				checkDice();
				dice.addEventListener("input", checkDice);
				if (attack) check(pr, `+${T("sbForm.abilityShort")}`, () => p.mod === true, (v) => (v ? (p.mod = true) : delete p.mod));
				lab(pr, T("sbForm.extra"));
				intField(pr, p, "bonus");
				suggestField(pr, p, "type", damageTypes, "is-damage-type", T("sbForm.damageTypePlaceholder"));
				input(pr, p, "text", { placeholder: T("sbForm.partTextPlaceholder"), cls: "is-wide" });
				refreshers.push((sb) => {
					const a = attack ? readAttackRoll(attack) : undefined;
					const score = a?.ability ? sb.scores[a.ability] : undefined;
					const m = score === undefined ? 0 : abilityMod(score);
					// El calculado, aunque haya uno a mano (es el marcador del campo del promedio).
					const part = readDamagePart({ ...p, average: undefined });
					const value = part ? partAverage(part, m, a?.magic ?? 0) : undefined;
					manual.placeholder = value !== undefined ? String(value) : "";
				});
				// Sin partes, un daño alternativo desaparece entero.
				iconRemove(pr, () => {
					parts.splice(pi, 1);
					if (!parts.length && options.length > 1) options.splice(oi, 1);
				});
			});
			const tail = fieldRow(opt);
			if (!parts.length) lab(tail, first);
			addButton(tail, T("sbForm.addPart"), () => parts.push({ dice: "" }));
		});
		addButton(fieldRow(box), T("sbForm.addOption"), () => options.push({ parts: [{ dice: "" }] }));
	};

	/** Una salvación (`obj[key]`), en el orden de la frase: texto de antes, característica y CD, objetivos y área, si falla y si la supera. */
	const saveEditor = (parent: HTMLElement, obj: Obj, key: string, withBefore = true) => {
		const sv = objAt(obj, key);
		if (!sv.ability) sv.ability = "dex";
		if (withBefore) input(fieldRow(parent), sv, "before", { placeholder: T("sbForm.before"), cls: "is-wide" });
		const r1 = fieldRow(parent);
		lab(r1, T("sbForm.saveAbility"));
		select(r1, abilityList(), () => display(sv.ability), (v) => (sv.ability = v));
		lab(r1, T("sbForm.dc"));
		keySelect(r1, sv, "dc_ability", abilityList("—"));
		input(r1, sv, "dc", {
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
			saveEditor(sub, a, "save", false);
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

	const LEVEL_PER: [string, string][] = [
		["day", T("sbForm.perDay")],
		["short", T("sbForm.perShortRest")],
		["long", T("sbForm.perLongRest")],
		["round", T("sbForm.perRound")],
	];
	const LEVELS: [string, string][] = Array.from({ length: 10 }, (_, n): [string, string] => [String(n), n === 0 ? T("sbForm.cantrips") : T(`sbForm.levelOrdinal.${n}` as TranslationKey)]);

	const spellcastingEditor = (body: HTMLElement) => {
		const blocks = listAt(draft, "spellcasting");
		blocks.forEach((b, i) => {
			const card = mark(body.createDiv("strakes-sb-card"), `spell:${i}`);
			const top = card.createDiv("strakes-sb-card-top");
			input(top, b, "name", { placeholder: tk("statblock.spellcastingName"), cls: "is-wide" });
			cardButtons(top, blocks, i, "spellcasting");
			usesRow(card, b, { per: USES_PER, byDefault: "day", lair: true });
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

			// Las listas, con su fila de usos («A voluntad» es un periodo más) y sus conjuros.
			const perDay = listAt(b, "per_day");
			perDay.forEach((p, j) => {
				const r = mark(card.createDiv("strakes-sb-spell-list"), `spell:${i}:perDay:${j}`);
				const line = usesRow(r, p, { title: T("sbForm.list"), per: [["will", T("sbForm.perWill")], ...USES_PER], byDefault: "day", each: true });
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
					per: LEVEL_PER,
					byDefault: "long",
					lead: (row) => select(row, LEVELS, () => String(typeof l.level === "number" ? l.level : Number(l.level) || 0), (v) => (l.level = Number(v))),
				});
				cardButtons(line, levels, j, `spellcasting.${i}.levels`);
				tags(r, l, "spells", spellTags());
			});
			const adds = card.createDiv("strakes-sb-card-top");
			addButton(adds, T("sbForm.addList"), () => perDay.push({ uses: 1, spells: [] }));
			addButton(adds, T("sbForm.addLevel"), () => levels.push({ level: levels.length ? Math.min(9, Math.max(...levels.map((x) => Number(x.level) || 0)) + 1) : 0, spells: [] }));
			mark(textarea(card, b, "footer"), `spell:${i}:footer`).placeholder = T("sbForm.footer");
		});
		addButton(body, T("sbForm.addSpellcasting"), () => blocks.push({ name: "" }));
	};

	// ------------------------------------------------------------ Entradas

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
			usesRow(card, e, { per: USES_PER, byDefault: "day", lair: true });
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
			const kind = entryKind(card, e);
			textarea(card, e, "text").placeholder = kind === "text" ? T("sbForm.entryText") : T("sbForm.textAfter");
		});
		addButton(body, T("sbForm.addEntry"), () => {
			const last = list[list.length - 1]?.kind;
			list.push({ ...(typeof last === "string" && last ? { kind: last } : {}), name: "", text: "" });
		});
	};

	// ------------------------------------------------------------ Legendarias y de guarida; Bestiario

	const legendary = (h: Host) => {
		h.line([{ vis: "legendary", build: (el) => el.createDiv({ cls: "strakes-sb-subtitle", text: tk("statblock.section.legendary_actions") }) }]);
		h.line([
			{
				vis: "legendary",
				target: "legendary_uses",
				build: (el) => {
					lab(el, T("sbForm.legendaryUses"));
					input(el, draft, "legendary_uses", { kind: "int", cls: "is-tiny", placeholder: String(DEFAULT_LEGENDARY_USES) });
					el.createSpan({ text: T("sbForm.perRoundShort") });
					lab(el, T("sbForm.usesLair"));
					input(el, draft, "legendary_uses_lair", { kind: "int", cls: "is-tiny" });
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

	const bestiary = (h: Host) => {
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

	const config = (h: Host) =>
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
						],
						() => display(draft.columns),
						(v) => (v ? (draft.columns = Number(v)) : delete draft.columns),
					);
				},
			},
		]);

	const hasValue = (...keys: string[]) => keys.some((k) => display(draft[k]).trim() !== "");
	const listed = (k: string) => Array.isArray(draft[k]) && (draft[k] as unknown[]).length > 0;
	const entries = listAt(draft, "entries");
	const sections: { key: string; target: string; empty?: boolean; build: (h: Host) => void }[] = [
		{ key: "sbForm.section.config", target: "config", build: config },
		{ key: "sbForm.section.general", target: "general", build: general },
		{ key: "sbForm.section.challenge", target: "challenge", build: challenge },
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
		{
			key: "sbForm.section.legendary",
			target: "legendary",
			empty:
				!entries.some((e) => e.kind === "legendary_actions" || e.kind === "lair_actions") && !hasValue("legendary_uses", "legendary_uses_lair", "legendary_header", "lair_actions_header"),
			build: legendary,
		},
		{ key: "sbForm.section.bestiary", target: "bestiary", empty: !hasValue("source", "page") && !listed("habitat") && !listed("treasure"), build: bestiary },
	];

	const makeHost = (root: () => HTMLElement, hidden: boolean): Host => {
		const real = (v: FormVis) => shown(v) !== hidden;
		const parents: (() => HTMLElement)[] = [root];
		const parent = () => parents[parents.length - 1]();
		return {
			line(slots, cls = "") {
				if (!slots.some((s) => real(s.vis))) return;
				const r = parent().createDiv(`strakes-sb-line ${cls}`.trim());
				for (const s of slots) {
					const el = r.createDiv(`strakes-sb-slot ${s.cls ?? ""}`.trim());
					if (s.target) mark(el, s.target);
					s.build(el);
					if (!real(s.vis)) placeholder(el);
				}
			},
			group(target, fn, nofocus = false) {
				const outer = parents[parents.length - 1];
				let g: HTMLElement | undefined;
				parents.push(() => {
					if (!g) {
						g = mark(outer().createDiv("strakes-sb-subgroup"), target);
						if (nofocus) g.setAttr("data-sb-nofocus", "");
					}
					return g;
				});
				fn();
				parents.pop();
			},
			area(vises, build) {
				if (vises.some(real)) build(parent().createDiv("strakes-sb-area"), real);
			},
		};
	};

	for (const s of sections) {
		let body: HTMLElement | undefined;
		s.build(makeHost(() => (body ??= section(s.key, s.target, s.empty)), false));
	}
	// «No se muestran en esta plantilla»: plegada, con cada campo bajo el título de su sección.
	if (!showAll) {
		let hiddenBody: HTMLElement | undefined;
		for (const s of sections) {
			let sub: HTMLElement | undefined;
			s.build(
				makeHost(() => {
					if (!sub) {
						hiddenBody ??= section("sbForm.section.hidden", "hidden", true);
						const group = hiddenBody.createDiv("strakes-sb-hidden-group");
						group.createDiv({ cls: "strakes-sb-hidden-title", text: tk(s.key) });
						sub = group.createDiv("strakes-sb-section-body");
					}
					return sub;
				}, true),
			);
		}
	}

	refresh();
}
