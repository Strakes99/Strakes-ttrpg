import { AbstractInputSuggest, App, Menu, setIcon } from "obsidian";
import { notify } from "../ui/notify";
import { contentLanguage, T, TC, TranslationKey } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { abilityMod, averageHp, Derived, derive, signed, signedValue } from "./compute";
import {
	ABILITIES,
	Ability,
	CREATURE_TYPES,
	DAMAGE_TYPES,
	ENTRY_SECTIONS,
	readStatblock,
	SENSES,
	SIZES,
	SKILLS,
	SPEEDS,
	Statblock,
} from "./data";
import { ALIGNMENTS, alignmentFromInput, alignmentName, creatureRef, legendaryIntro, spellItemFromInput, spellItemLabel } from "./layout";
import { Draft } from "./notes";
import { LinkKind, wrapLinkTag } from "../links/linkTags";
import { addLinkAsItems } from "../links/linkMenu";
import { IndexMove, removeMove, swapMove } from "./uses";
import { allTemplates, defaultTemplate } from "./template";
import { attackBonus, partAverage, PhraseContext, saveDc } from "./attacks";
import { AREA_SHAPES, ATTACK_KINDS, readAttackRoll, readDamagePart, readSaveRoll } from "./data";

/**
 * Formulario de un statblock (1.4, §10.2). Cada campo está ligado a una propiedad del borrador (`Draft`,
 * las propiedades de la nota tal cual) y lo modifica al escribir; `changed()` avisa a la vista, que
 * redibuja la vista previa, guarda y actualiza los valores calculados.
 *
 * Valores calculados: el campo vacío muestra en gris (placeholder) lo que se calcula; si se escribe
 * algo, manda lo escrito. Los placeholders se recalculan con `refresh()` tras cada cambio.
 */

type Obj = Record<string, unknown>;
type Refresher = (sb: Statblock, d: Derived) => void;

/**
 * Lo que el formulario recuerda mientras la nota siga abierta (ver `FormContext.stashed`): en una entrada, el ataque y
 * la salvación quitados con el selector; en un ataque, el último alcance y rango (al cambiar de tipo y volver).
 */
export interface Stash {
	attack?: unknown;
	save?: unknown;
	reach?: string;
	range?: string;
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
	 * Lo que se quitó de una entrada al pasarla a «Texto» (o de ataque a salvación): vuelve si se elige otra vez.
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

/** La lista `obj[key]` (creándola si no lo es), solo con objetos. */
function listAt(obj: Obj, key: string): Obj[] {
	const list = Array.isArray(obj[key]) ? (obj[key] as unknown[]).filter(isObj) : [];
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
	const t = text.trim();
	return /^[+-]?\d+$/.test(t) ? Number(t) : undefined;
}

/** Número si el texto lo es («+9» → 9, «12» → 12); si no, el texto. */
function numOrText(text: string): number | string {
	const t = text.trim().replace(/^−/, "-");
	return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : text.trim();
}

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
const HABITATS = ["any", "arctic", "coastal", "desert", "forest", "grassland", "hill", "mountain", "planar", "swamp", "underdark", "underwater", "urban"];
const TREASURES = ["any", "arcana", "armaments", "implements", "individual", "relics"];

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

/** Dibuja el formulario en `container`. */
export function buildForm(container: HTMLElement, ctx: FormContext): void {
	const { draft, plugin } = ctx;
	const app = plugin.app;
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
	container.empty();
	container.addClass("strakes-sb-form");

	// ------------------------------------------------------------ piezas

	/** Campos de texto de cada propiedad (para los que salen dos veces). */
	const peers = new WeakMap<Obj, Map<string, HTMLInputElement[]>>();
	/** Marca un campo con el destino de los clics de la vista previa (`data-sb-target`). */
	const mark = <E extends HTMLElement>(el: E, target: string): E => {
		el.setAttr("data-sb-target", target);
		return el;
	};
	/**
	 * Una sección plegable. Por defecto sale abierta, salvo las de Rasgos en adelante si están vacías
	 * (`empty`; pedido del desarrollador, 2026-11-26, al crear y al editar). Lo que el usuario abra o cierre
	 * se recuerda (`ctx.openSections`) aunque el formulario se vuelva a dibujar.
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
	const row = (parent: HTMLElement, label?: string, cls = ""): HTMLElement => {
		const r = parent.createDiv(`strakes-sb-field ${cls}`.trim());
		if (label) r.createSpan({ cls: "strakes-sb-label", text: label });
		return r;
	};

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
		// Si el mismo campo sale en dos sitios (el BC, arriba y junto al VD), lo escrito en uno pasa al otro.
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
		const lab = parent.createEl("label", { cls: "strakes-sb-check" });
		const cb = lab.createEl("input", { type: "checkbox" });
		cb.checked = get();
		lab.appendText(label);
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

	/** Botones que alternan valores de una lista (tamaños, tipos, daños, condiciones). */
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
	 * Etiquetas de texto libre (subtipos, idiomas, equipo…): cada una con su ×; se añaden con Intro o al
	 * salir del campo. `only` filtra cuáles se muestran (las demás de la lista se conservan); `label`
	 * traduce las conocidas; `suggest` ofrece opciones.
	 */
	const tags = (
		parent: HTMLElement,
		obj: Obj,
		key: string,
		opts: {
			only?: (x: string) => boolean;
			label?: (x: string) => string;
			suggest?: () => { value: string; label: string }[];
			placeholder?: string;
			/** Cómo se guarda lo escrito (p. ej. con la marca de conjuro). */
			toValue?: (x: string) => string;
		} = {},
	) => {
		const wrap = parent.createDiv("strakes-sb-tags");
		const chips = wrap.createDiv("strakes-sb-tag-list");
		const field = wrap.createEl("input", { type: "text", cls: "strakes-sb-input strakes-sb-tag-input", placeholder: opts.placeholder ?? T("sbForm.addTag") });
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
		const add = (value: string) => {
			let v = value.trim();
			if (!v) return;
			// Escrito con su nombre traducido («Infraoscuridad»): se guarda su valor («underdark»).
			const match = opts.suggest?.().find((o) => o.label.toLowerCase() === v.toLowerCase());
			if (match) v = match.value;
			else if (opts.toValue) v = opts.toValue(v);
			const list = stringsAt(obj, key);
			if (!list.includes(v)) obj[key] = [...list, v];
			field.value = "";
			draw();
			changed();
		};
		field.addEventListener("keydown", (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			add(field.value);
		});
		// Al salir del campo se añade lo escrito, con un retraso: si se eligió una sugerencia con el ratón,
		// ya se añadió ella y el campo está vacío.
		field.addEventListener("blur", () => window.setTimeout(() => add(field.value), 200));
		const suggest = opts.suggest;
		if (suggest) new OptionSuggest(app, field, suggest, (value) => add(value));
		draw();
		return wrap;
	};

	/**
	 * Listas de conjuros: lo escrito se guarda con su marca de conjuro y la nota fuera (`spellItemFromInput`),
	 * y se ve sin marcas (`spellItemLabel`).
	 */
	const spellTags = () => ({ placeholder: T("sbForm.addSpell"), toValue: spellItemFromInput, label: spellItemLabel });

	// ------------------------------------------------------------ 1. Cabecera

	{
		const body = section("sbForm.section.header", "header");
		input(mark(row(body, T("sbForm.name")), "name"), draft, "name", { placeholder: ctx.fallbackName, cls: "is-wide" });
		const sn = row(body, T("sbForm.shortName"));
		input(sn, draft, "short_name", { computed: (sb) => creatureRef({ ...sb, short_name: "" }), cls: "is-wide" });
		const named = row(body);
		boolCheck(named, T("sbForm.named"), draft, "named");
		named.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.namedHint") });
		select(
			row(body, T("sbForm.columns")),
			[
				["", T("sbForm.columnsDefault")],
				["1", T("settings.oneColumn")],
				["2", T("settings.twoColumns")],
			],
			() => display(draft.columns),
			(v) => (v ? (draft.columns = Number(v)) : delete draft.columns),
		);
		// Plantilla (propiedad `layout`; hasta la 1.6, `preset`), por nombre. Una que ya no existe (borrada o renombrada)
		// se sigue ofreciendo, para que se vea qué tiene escrito la nota; mientras, se dibuja con la general.
		const templates = allTemplates(ctx.plugin.settings).map((t): [string, string] => [t.name, t.name]);
		const current = typeof draft.layout === "string" ? draft.layout : "";
		if (current && !templates.some(([n]) => n === current)) templates.push([current, current]);
		select(
			row(body, T("sbForm.template")),
			[["", T("sbForm.templateDefault", { name: defaultTemplate(ctx.plugin.settings).name })], ...templates],
			() => display(draft.layout),
			(v) => (v ? (draft.layout = v) : delete draft.layout),
		);

		// Tamaño, tipo, subtipos, enjambre y alineamiento: lo que forma la línea de tipo del statblock. Un clic
		// en esa línea de la vista previa resalta el grupo entero (sin poner el cursor en ninguno).
		const sub = mark(body.createDiv("strakes-sb-subgroup"), "subtitle");
		sub.setAttr("data-sb-nofocus", "");
		const size = row(sub, T("sbForm.size"));
		const sizeLabels = (s: string) => tk(`statblock.size.${s}`);
		toggles(size, () => stringsAt(draft, "size"), (l) => (draft.size = l), SIZES.map((s) => [s, sizeLabels(s)]));
		const type = row(sub, T("sbForm.type"));
		toggles(type, () => stringsAt(draft, "type"), (l) => (draft.type = l), CREATURE_TYPES.map((t) => [t, tk(`statblock.type.${t}`)]));
		tags(row(sub, T("sbForm.subtype")), draft, "subtype");

		// Enjambre: la casilla muestra el tamaño de sus criaturas; al desmarcarla, se borra.
		const swarmRow = row(sub);
		const swarmBox = sub.createDiv("strakes-sb-subfield");
		const warn = swarmBox.createDiv({ cls: "strakes-sb-warning" });
		let swarmOn = stringsAt(draft, "swarm_creature_size").length > 0;
		const showSwarm = () => swarmBox.toggleClass("is-hidden", !swarmOn);
		check(
			swarmRow,
			T("sbForm.swarm"),
			() => swarmOn,
			(v) => {
				swarmOn = v;
				if (!v) delete draft.swarm_creature_size;
			},
			showSwarm,
		);
		const csRow = row(swarmBox, T("sbForm.swarmCreatureSize"));
		toggles(csRow, () => stringsAt(draft, "swarm_creature_size"), (l) => (draft.swarm_creature_size = l), SIZES.map((s) => [s, sizeLabels(s)]));
		swarmBox.appendChild(warn);
		refreshers.push((sb) => {
			const idx = (s: string) => (SIZES as readonly string[]).indexOf(s);
			const swarm = Math.min(...sb.size.map(idx));
			const bad = sb.size.length > 0 && sb.swarm_creature_size.some((s) => idx(s) >= swarm);
			warn.setText(bad ? T("sbForm.swarmWarning") : "");
			warn.toggleClass("is-hidden", !bad);
		});
		showSwarm();

		// Alineamiento: se escribe; las frases conocidas se sugieren traducidas y se guardan en inglés.
		const al = row(sub, T("sbForm.alignment"));
		const alInput = al.createEl("input", { type: "text", cls: "strakes-sb-input is-wide" });
		const gender = () => {
			const sb = readStatblock(draft, ctx.fallbackName);
			return sb.type.length && sb.type.every((t) => tk(`statblock.type.${t.toLowerCase()}.gender`) === "f") ? "f" : "m";
		};
		alInput.value = typeof draft.alignment === "string" ? alignmentName(draft.alignment, gender()) : "";
		alInput.placeholder = T("sbForm.alignmentPlaceholder");
		const setAlignment = (text: string) => {
			const v = alignmentFromInput(text);
			if (v) draft.alignment = v;
			else delete draft.alignment;
			changed();
		};
		alInput.addEventListener("input", () => setAlignment(alInput.value));
		new OptionSuggest(
			app,
			alInput,
			() => ALIGNMENTS.map((id) => ({ value: id, label: alignmentName(id, gender()) })),
			(_v, label) => setAlignment(label),
		);
	}

	// ------------------------------------------------------------ 2. Defensa
	// En el orden y la posición del statblock (pedido del desarrollador): CA | Iniciativa; PG | BC; Velocidad.

	{
		const body = section("sbForm.section.defense", "defense");
		const pairs = body.createDiv("strakes-sb-pairs");
		const ac = mark(pairs.createDiv("strakes-sb-pair"), "ac");
		input(row(ac, tk("statblock.ac")), draft, "ac", { kind: "numOrText", cls: "is-short" });
		input(row(ac, T("sbForm.acNote")), draft, "ac_note", { placeholder: T("sbForm.acNotePlaceholder"), cls: "is-wide" });

		const init = mark(pairs.createDiv("strakes-sb-pair"), "initiative");
		input(row(init, tk("statblock.initiative")), draft, "initiative", {
			kind: "numOrText",
			cls: "is-short",
			computed: (_sb, d) => (typeof d.initiative === "number" ? signed(d.initiative) : ""),
		});
		const profRow = row(init);
		const prof = () => (typeof draft.initiative_proficiency === "string" ? draft.initiative_proficiency : "none");
		const setProf = (v: string) => (v === "none" ? delete draft.initiative_proficiency : (draft.initiative_proficiency = v));
		const ip = check(profRow, T("sbForm.proficient"), () => prof() !== "none", (v) => setProf(v ? "proficient" : "none"), () => (ie.checked = prof() === "expertise"));
		const ie = check(profRow, T("sbForm.expertise"), () => prof() === "expertise", (v) => setProf(v ? "expertise" : ip.checked ? "proficient" : "none"), () => (ip.checked = prof() !== "none"));

		const hp = mark(pairs.createDiv("strakes-sb-pair"), "hp");
		input(row(hp, tk("statblock.hp")), draft, "hp", {
			kind: "numOrText",
			cls: "is-short",
			computed: (sb) => {
				const avg = sb.hp_formula ? averageHp(sb.hp_formula) : undefined;
				return avg !== undefined ? String(avg) : "";
			},
		});
		input(row(hp, T("sbForm.hpFormula")), draft, "hp_formula", { placeholder: "2d8 + 2", cls: "is-wide" });

		const pb = mark(pairs.createDiv("strakes-sb-pair"), "pb");
		input(row(pb, tk("statblock.pb")), draft, "pb", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.pb !== undefined ? signedValue(d.pb) : "") });

		const speed = objAt(draft, "speed");
		const sp = mark(body.createDiv("strakes-sb-grid"), "speed");
		for (const s of SPEEDS) input(row(sp, s === "walk" ? T("sbForm.walk") : tk(`statblock.speed.${s}`)), speed, s, { kind: "numOrText", cls: "is-short", placeholder: T("sbForm.feet") });
		boolCheck(row(body), T("sbForm.hover"), draft, "hover");
	}

	// ------------------------------------------------------------ 3. Características y salvaciones

	{
		const body = section("sbForm.section.abilities", "abilities");
		const table = body.createDiv("strakes-sb-abilities");
		const saves = objAt(draft, "saves");
		for (const a of ABILITIES) {
			const col = mark(table.createDiv("strakes-sb-ability"), `ability:${a}`);
			col.createDiv({ cls: "strakes-sb-ability-name", text: tk(`statblock.ability.${a}`) });
			input(col, draft, a, { kind: "int", cls: "is-short", placeholder: "10" });
			const mod = col.createDiv({ cls: "strakes-sb-computed" });
			refreshers.push((_sb, d) => mod.setText(d.mods[a] !== undefined ? signed(d.mods[a]) : "—"));
			check(
				col,
				tk("statblock.save"),
				() => stringsAt(draft, "save_proficiencies").includes(a),
				(v) => {
					const l = stringsAt(draft, "save_proficiencies").filter((x) => x !== a);
					draft.save_proficiencies = v ? ABILITIES.filter((x) => x === a || l.includes(x)) : l;
				},
			);
			input(col, saves, a, { kind: "numOrText", cls: "is-short", computed: (_sb, d) => (d.saves[a] !== undefined ? signedValue(d.saves[a]) : "") });
		}
	}

	// ------------------------------------------------------------ 4. Competencias y defensas
	// En el orden de las líneas del statblock: Habilidades, Vulnerabilidades, Resistencias, Inmunidades,
	// Equipo, Sentidos e Idiomas.

	{
		const body = section("sbForm.section.proficiencies", "proficiencies");
		const profs = objAt(draft, "skill_proficiencies");
		const values = objAt(draft, "skills");
		const groups = mark(body.createDiv("strakes-sb-skill-groups"), "skills");
		const collator = new Intl.Collator(contentLanguage());
		for (const a of ABILITIES) {
			const skills = Object.entries(SKILLS)
				.filter(([, ab]) => ab === a)
				.map(([id]) => id)
				.sort((x, y) => collator.compare(tk(`statblock.skill.${x}`), tk(`statblock.skill.${y}`)));
			if (!skills.length) continue;
			const g = groups.createDiv("strakes-sb-skill-group");
			g.createDiv({ cls: "strakes-sb-skill-ability", text: tk(`statblock.ability.${a}`) });
			for (const id of skills) {
				const r = g.createDiv("strakes-sb-skill");
				r.createSpan({ cls: "strakes-sb-skill-name", text: tk(`statblock.skill.${id}`) });
				const p = () => (typeof profs[id] === "string" ? profs[id] : "none");
				const set = (v: string) => (v === "none" ? delete profs[id] : (profs[id] = v));
				const cp = check(r, "", () => p() !== "none", (v) => set(v ? "proficient" : "none"), () => (ce.checked = p() === "expertise"));
				cp.title = T("sbForm.proficient");
				const ce = check(r, "", () => p() === "expertise", (v) => set(v ? "expertise" : cp.checked ? "proficient" : "none"), () => (cp.checked = p() !== "none"));
				ce.title = T("sbForm.expertise");
				input(r, values, id, { kind: "numOrText", cls: "is-short", computed: (_sb, d) => (d.skills[id] !== undefined ? signedValue(d.skills[id]) : "") });
			}
		}
		groups.createDiv({ cls: "strakes-sb-hint", text: T("sbForm.skillsHint") });

		const damageIds = DAMAGE_TYPES as readonly string[];
		const isDamage = (x: string) => damageIds.includes(x.toLowerCase());
		for (const key of ["vulnerabilities", "resistances", "immunities"] as const) {
			const r = mark(row(body, tk(`statblock.${key}`), "is-block"), key);
			toggles(r, () => stringsAt(draft, key), (l) => (draft[key] = l), DAMAGE_TYPES.map((t) => [t, tk(`statblock.damage.${t}`)]));
			tags(r, draft, key, { only: (x) => !isDamage(x), placeholder: T("sbForm.otherText") });
		}
		const conds = row(body, T("sbForm.conditionImmunities"), "is-block");
		const all = allConditions(plugin.settings);
		toggles(
			conds,
			() => stringsAt(draft, "condition_immunities"),
			(l) => (draft.condition_immunities = l),
			all.map((c) => [c.custom ? c.name : c.id, c.name]),
		);

		tags(mark(row(body, tk("statblock.gear")), "gear"), draft, "gear");

		const sensesBox = mark(body.createDiv("strakes-sb-subgroup"), "senses");
		const senses = objAt(draft, "senses");
		const sg = sensesBox.createDiv("strakes-sb-grid");
		for (const s of SENSES) input(row(sg, tk(`statblock.sense.${s}`)), senses, s, { kind: "numOrText", cls: "is-short", placeholder: T("sbForm.feet") });
		tags(row(sensesBox, T("sbForm.otherSenses")), draft, "senses_other");
		input(row(sensesBox, T("sbForm.passivePerception")), draft, "passive_perception", {
			kind: "numOrText",
			cls: "is-short",
			computed: (_sb, d) => (d.passivePerception !== undefined ? display(d.passivePerception) : ""),
		});

		tags(mark(row(body, tk("statblock.languages")), "languages"), draft, "languages");
	}

	// ------------------------------------------------------------ 5. Desafío
	// Como la última línea del statblock: VD (PX…). El BC sale también aquí, enlazado con el de arriba.

	{
		const body = section("sbForm.section.challenge", "challenge");
		const cr = body.createDiv("strakes-sb-grid");
		const crInput = input(mark(row(cr, tk("statblock.cr")), "cr"), draft, "cr", { cls: "is-short" });
		new OptionSuggest(app, crInput, () => CR_OPTIONS.map((c) => ({ value: c, label: c })), (v) => {
			draft.cr = v;
			for (const other of peers.get(draft)?.get("cr") ?? []) other.value = v;
			changed();
		});
		input(mark(row(cr, tk("statblock.xp")), "xp"), draft, "xp", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.xp !== undefined ? display(d.xp) : "") });
		input(row(cr, tk("statblock.pb")), draft, "pb", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.pb !== undefined ? signedValue(d.pb) : "") });
		const lairRow = row(body);
		const lairBox = body.createDiv("strakes-sb-subfield");
		const showLair = () => lairBox.toggleClass("is-hidden", draft.lair !== true);
		boolCheck(lairRow, T("sbForm.lair"), draft, "lair", showLair);
		input(row(lairBox, T("sbForm.xpLair")), draft, "xp_lair", { kind: "numOrText", cls: "is-short", computed: (_s, d) => (d.xpLair !== undefined ? display(d.xpLair) : "") });
		showLair();
	}

	// ------------------------------------------------------------ 5 y 6. Rasgos, conjuros y acciones

	const RECHARGE: [string, string][] = [
		["", T("sbForm.noRecharge")],
		["6", tk("statblock.recharge6")],
		...["5", "4", "3", "2"].map((n): [string, string] => [n, tk("statblock.recharge", { n })]),
		["short", tk("statblock.rechargeShort")],
		["long", tk("statblock.rechargeLong")],
		["short_or_long", tk("statblock.rechargeShortOrLong")],
	];
	const USES_PER: [string, string][] = [
		["day", T("sbForm.perDay")],
		["short", T("sbForm.perShortRest")],
		["long", T("sbForm.perLongRest")],
		["round", T("sbForm.perRound")],
	];

	/** Botones de una tarjeta de lista: subir, bajar y quitar. */
	/** Mover y quitar. `path` es la lista en las claves de lo gastado (`traits`, `spellcasting.0.levels`…). */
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
				ctx.rerender();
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
			ctx.rerender();
		});
	};

	// ------------------------------------------------------------ ataques y salvaciones (1.5.2, paso 5)

	const stashed = ctx.stashed;
	/** Solo para los cálculos (bono, CD, promedios) que se ven en el formulario. */
	const calc = (sb: Statblock, d: Derived): PhraseContext => ({ scores: sb.scores, pb: d.pbNum, t: () => "", distance: () => "", areaSize: () => "", hl: (x) => x });
	/** Un entero de un campo, o se borra la clave. */
	const intField = (parent: HTMLElement, obj: Obj, key: string, placeholder = "") => input(parent, obj, key, { kind: "int", cls: "is-tiny", placeholder });
	const textField = (parent: HTMLElement, obj: Obj, key: string, placeholder = "") => input(parent, obj, key, { placeholder, cls: "is-wide" });
	/** Un desplegable ligado a `obj[key]`; el valor vacío borra la clave. */
	const keySelect = (parent: HTMLElement, obj: Obj, key: string, options: [string, string][], after?: () => void) => {
		const el = select(parent, options, () => display(obj[key]), (v) => (v ? (obj[key] = v) : delete obj[key]));
		if (after) el.addEventListener("change", after);
		return el;
	};
	const abilityList = (empty?: string): [string, string][] => [...(empty !== undefined ? ([["", empty]] as [string, string][]) : []), ...ABILITIES.map((a): [string, string] => [a, tk(`sbAttack.ability.${a}`)])];
	const rerender = () => ctx.rerender();

	/** Los objetivos (`obj.targets`), en el orden de la frase: «hasta», cuántos, qué, área (con `area`) y la condición. */
	const targetsEditor = (parent: HTMLElement, obj: Obj, withArea: boolean) => {
		const tg = objAt(obj, "targets");
		const r = row(parent, T("sbForm.targets"));
		boolCheck(r, T("sbForm.upTo"), tg, "up_to");
		const counts: [string, string][] = [["", "—"], ["each", T("sbForm.targetsEach")], ...Array.from({ length: 10 }, (_, i): [string, string] => [String(i + 1), String(i + 1)])];
		// Un número mayor escrito a mano en la nota también sale en la lista (si no, se vería vacía).
		if (typeof tg.count === "number" && tg.count > 10) counts.push([String(tg.count), String(tg.count)]);
		select(r, counts, () => display(tg.count), (v) => (v === "" ? delete tg.count : (tg.count = v === "each" ? "each" : Number(v))));
		const known = ["creature", "target"];
		const whatValue = () => (tg.what === undefined || tg.what === "" ? "" : known.includes(display(tg.what)) ? display(tg.what) : "__other");
		select(
			r,
			[["", "—"], ["creature", T("sbForm.creature")], ["target", T("sbForm.target")], ["__other", T("sbForm.other")]],
			whatValue,
			(v) => (v === "" ? delete tg.what : v === "__other" ? (tg.what = known.includes(display(tg.what)) || !tg.what ? " " : tg.what) : (tg.what = v)),
		).addEventListener("change", rerender);
		if (whatValue() === "__other") textField(r, tg, "what", T("sbForm.whatPlaceholder"));
		if (withArea) {
			const a = objAt(tg, "area");
			const ar = row(parent, T("sbForm.area"));
			keySelect(ar, a, "shape", [["", "—"], ...AREA_SHAPES.map((sh): [string, string] => [sh, T(`sbForm.shape.${sh}` as TranslationKey)])], rerender);
			intField(ar, a, "size", T("sbForm.feet"));
			if (a.shape === "line") intField(ar, a, "width", T("sbForm.width"));
		}
		textField(row(parent, T("sbForm.targetsText")), tg, "text", T("sbForm.targetsTextPlaceholder"));
	};

	/** Las opciones del daño (`obj[key]`): cada una con sus partes, y cada parte con su texto de detrás; `attack`, para los promedios. */
	const damageEditor = (parent: HTMLElement, obj: Obj, key: string, attack?: Obj) => {
		const options = listAt(obj, key);
		if (!options.length) options.push({ parts: [] });
		const box = parent.createDiv("strakes-sb-damage");
		box.createDiv({ cls: "strakes-sb-label", text: T("sbForm.damage") });
		options.forEach((o, oi) => {
			const opt = box.createDiv("strakes-sb-damage-option");
			if (oi > 0) opt.createDiv({ cls: "strakes-sb-hint", text: T("sbForm.orOption") });
			const parts = listAt(o, "parts");
			parts.forEach((p, pi) => {
				const pr = opt.createDiv("strakes-sb-field strakes-sb-damage-part");
				// El promedio delante, como en la frase («5 (1d6 + 2)»): vacío, muestra el calculado en gris.
				const manual = intField(pr, p, "average", T("sbForm.averageManual"));
				// «NdM» o un número, y lo que se sume detrás («1d6+3») cuenta como extra (`readDamagePart`); lo que no se
				// entiende se marca.
				const dice = input(pr, p, "dice", { placeholder: "1d6", cls: "is-tiny" });
				const checkDice = () => dice.toggleClass("is-invalid", !!dice.value.trim() && !readDamagePart({ dice: dice.value }));
				checkDice();
				dice.addEventListener("input", checkDice);
				if (attack) check(pr, `+${T("sbForm.abilityShort")}`, () => p.mod === true, (v) => (v ? (p.mod = true) : delete p.mod));
				intField(pr, p, "bonus", T("sbForm.extra"));
				const types: [string, string][] = [["", "—"], ...DAMAGE_TYPES.map((t): [string, string] => [t, tk(`statblock.damage.${t}`)]), ["__other", T("sbForm.other")]];
				const typeValue = () => (!p.type ? "" : (DAMAGE_TYPES as readonly string[]).includes(display(p.type)) ? display(p.type) : "__other");
				select(pr, types, typeValue, (v) => (v === "" ? delete p.type : v === "__other" ? (p.type = typeValue() === "__other" ? p.type : " ") : (p.type = v))).addEventListener("change", rerender);
				if (typeValue() === "__other") input(pr, p, "type", { placeholder: T("sbForm.damageTypePlaceholder"), cls: "is-short" });
				input(pr, p, "text", { placeholder: T("sbForm.partTextPlaceholder"), cls: "is-wide" });
				refreshers.push((sb) => {
					const a = attack ? readAttackRoll(attack) : undefined;
					const score = a?.ability ? sb.scores[a.ability] : undefined;
					const m = score === undefined ? 0 : abilityMod(score);
					// El calculado, aunque haya uno a mano (es el marcador del campo del promedio).
					const part = readDamagePart({ ...p, average: undefined });
					const value = part ? partAverage(part, m, a?.magic ?? 0) : undefined;
					manual.placeholder = value !== undefined ? String(value) : T("sbForm.averageManual");
				});
				iconRemove(pr, () => parts.splice(pi, 1));
			});
			const tail = opt.createDiv("strakes-sb-field");
			addButton(tail, T("sbForm.addPart"), () => parts.push({ dice: "" }));
			if (options.length > 1) iconRemove(tail, () => options.splice(oi, 1));
		});
		addButton(box, T("sbForm.addOption"), () => options.push({ parts: [{ dice: "" }] }));
	};
	/** Botón de quitar (una parte, una opción). */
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

	/** Una salvación (`obj[key]`), en el orden de la frase: texto de antes, característica, CD, a quién (con área), si falla y si la supera. */
	const saveEditor = (parent: HTMLElement, obj: Obj, key: string, withBefore = true) => {
		const sv = objAt(obj, key);
		if (!sv.ability) sv.ability = "dex";
		if (withBefore) textField(row(parent, T("sbForm.before")), sv, "before", T("sbForm.beforePlaceholder"));
		const r1 = row(parent, T("sbForm.saveAbility"));
		select(r1, abilityList(), () => display(sv.ability), (v) => (sv.ability = v));
		const dc = intField(r1, sv, "dc", T("sbForm.dc"));
		r1.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.dcOrComputed") });
		keySelect(r1, sv, "dc_ability", abilityList("—"));
		const dcValue = r1.createSpan("strakes-sb-hint");
		refreshers.push((sb, d) => {
			const s2 = readSaveRoll(sv);
			const value = s2 ? saveDc({ ...s2, dc: undefined }, calc(sb, d)) : undefined;
			dcValue.setText(value !== undefined ? `= ${value}` : "");
			dc.placeholder = value !== undefined ? String(value) : T("sbForm.dc");
		});
		targetsEditor(parent, sv, true);
		const fail = objAt(sv, "fail");
		parent.createDiv({ cls: "strakes-sb-label", text: T("sbForm.onFail") });
		damageEditor(parent, fail, "damage");
		textField(row(parent, T("sbForm.failText")), fail, "text", T("sbForm.failTextPlaceholder"));
		const r4 = row(parent, T("sbForm.onSuccess"));
		keySelect(r4, sv, "success", [["", "—"], ["half", T("sbForm.successHalf")], ["none", T("sbForm.successNone")], ["text", T("sbForm.successText")]], rerender);
		if (sv.success === "text") textField(r4, sv, "success_text");
	};

	/** Un ataque (`e.attack`), con todos sus campos a la vista (opción A del desarrollador, 2026-12-01). */
	const attackEditor = (parent: HTMLElement, e: Obj) => {
		const a = objAt(e, "attack");
		if (!a.kind) a.kind = "melee";
		// En el orden de la frase (pedido del desarrollador el 2026-12-01): texto de antes, tipo, bono, distancia,
		// objetivos, daño y la salvación tras el impacto.
		textField(row(parent, T("sbForm.before")), a, "before", T("sbForm.beforePlaceholder"));
		const r1 = row(parent, T("sbForm.attackKind"));
		// Al cambiar el tipo, la distancia se rehace con lo que valga del tipo anterior (el alcance o el rango): si no,
		// quedaría la del otro tipo, y el formulario y el statblock la leerían distinto (revisión de la 1.5.2).
		const setKind = (to: string) => {
			const from = display(a.kind);
			const old = display(a.range).split(",").map((x) => x.trim()).filter(Boolean);
			// Lo que no tenga el tipo de ahora, lo último que tuvo (cuerpo a cuerpo → a distancia → ambos recupera los dos).
			const keep = stashed.get(a) ?? {};
			const reach = (from === "ranged" ? undefined : old[0]) ?? keep.reach;
			const rng = (from === "both" ? old[1] : from === "ranged" ? old[old.length - 1] : undefined) ?? keep.range;
			stashed.set(a, { ...keep, reach, range: rng });
			const value = to === "melee" ? reach : to === "ranged" ? rng : reach && rng ? `${reach}, ${rng}` : (reach ?? rng);
			if (value) a.range = value;
			else delete a.range;
			a.kind = to;
		};
		select(r1, ATTACK_KINDS.map((k): [string, string] => [k, T(`sbForm.kind.${k}` as TranslationKey)]), () => display(a.kind), setKind).addEventListener("change", rerender);
		keySelect(r1, a, "ability", abilityList("—"));
		boolCheck(r1, T("sbForm.spellAttack"), a, "spell");
		// La distancia: alcance y/o rango normal/largo, guardados juntos en `range` («5», «80/320», «5, 20/60»).
		const parts = display(a.range).split(",").map((x) => x.trim());
		const both = a.kind === "both";
		const ranged = a.kind === "ranged";
		const dist = { reach: both || !ranged ? (parts[0] ?? "") : "", normal: "", long: "" };
		const rangePart = both ? parts[1] : ranged ? parts[parts.length - 1] : undefined;
		if (rangePart) [dist.normal, dist.long = ""] = rangePart.split("/");
		const save2 = () => {
			const reach = dist.reach.trim();
			const rng = dist.normal.trim() ? `${dist.normal.trim()}${dist.long.trim() ? `/${dist.long.trim()}` : ""}` : "";
			const value = both ? (reach && rng ? `${reach}, ${rng}` : reach || rng) : ranged ? rng : reach;
			if (value) a.range = value;
			else delete a.range;
			changed();
		};
		const distInput = (parentEl: HTMLElement, field: keyof typeof dist, placeholder: string) => {
			const el = parentEl.createEl("input", { type: "text", cls: "strakes-sb-input is-tiny", attr: { placeholder, inputmode: "numeric" } });
			el.value = dist[field];
			el.addEventListener("input", () => {
				dist[field] = el.value;
				save2();
			});
		};
		const r3 = row(parent, T("sbForm.bonus"));
		const bonus = r3.createSpan("strakes-sb-computed");
		// Como lo lee el statblock («no» o «false» escritos a mano también quitan la competencia).
		check(r3, T("sbForm.proficient"), () => readAttackRoll(a)?.proficient !== false, (v) => (v ? delete a.proficient : (a.proficient = false)));
		intField(r3, a, "magic", T("sbForm.magic"));
		intField(r3, a, "adjust", T("sbForm.adjust"));
		const manual = intField(r3, a, "to_hit", T("sbForm.manual"));
		refreshers.push((sb, d) => {
			const at = readAttackRoll({ ...a, to_hit: undefined });
			const value = at ? attackBonus(at, calc(sb, d)) : undefined;
			bonus.setText(value !== undefined ? signed(value) : "");
			manual.placeholder = value !== undefined ? signed(value) : T("sbForm.manual");
		});
		const alt = objAt(a, "to_hit_alt");
		const r4 = row(parent, T("sbForm.altBonus"));
		intField(r4, alt, "value");
		textField(r4, alt, "text", T("sbForm.altBonusPlaceholder"));
		const r2 = row(parent, T("sbForm.distance"));
		if (!ranged) {
			r2.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.reach") });
			distInput(r2, "reach", "5");
		}
		if (ranged || both) {
			r2.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.range") });
			distInput(r2, "normal", "80");
			r2.appendText("/");
			distInput(r2, "long", "320");
		}
		r2.createSpan({ cls: "strakes-sb-hint", text: T("sbForm.feet") });
		targetsEditor(parent, a, false);
		damageEditor(parent, a, "damage", a);
		const r5 = row(parent);
		check(r5, T("sbForm.saveAfterHit"), () => isObj(a.save), (v) => (v ? (a.save = { ability: "con" }) : delete a.save), rerender);
		if (isObj(a.save)) {
			const sub = parent.createDiv("strakes-sb-subcard");
			saveEditor(sub, a, "save", false);
		}
	};

	/** El selector Texto | Ataque | Salvación de una entrada (debajo de los usos) y sus campos. */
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
		for (const [k, label] of [["text", T("sbForm.kindText")], ["attack", T("sbForm.kindAttack")], ["save", T("sbForm.kindSave")]] as const) {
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

	/**
	 * Las entradas (1.6, paso 6): una sola lista, en el orden en que se ven. Cada una con su tipo (la sección a la que va;
	 * «Ninguno»: a «Entradas sueltas») y «Fuera de su sección». Una entrada nueva, del tipo de la última.
	 */
	{
		const list = listAt(draft, "entries");
		const body = section("sbForm.section.entries", "entries", !list.length);
		const kinds: [string, string][] = [["", T("sbForm.entryTypeNone")], ...ENTRY_SECTIONS.map((k): [string, string] => [k, tk(`statblock.section.${k}`)])];
		list.forEach((e, i) => {
			const card = mark(body.createDiv("strakes-sb-card"), `entry:entries:${i}`);
			const top = card.createDiv("strakes-sb-card-top");
			input(top, e, "name", { placeholder: T("sbForm.entryName"), cls: "is-wide" });
			cardButtons(top, list, i, "entries");
			const where = card.createDiv("strakes-sb-grid");
			select(row(where, T("sbForm.entryType")), kinds, () => display(e.kind), (v) => {
				if (v) e.kind = v;
				else {
					delete e.kind;
					delete e.loose;
				}
				rerender();
			});
			const loose = boolCheck(row(where), T("sbForm.entryLoose"), e, "loose");
			loose.disabled = !e.kind;
			const uses = card.createDiv("strakes-sb-grid");
			input(row(uses, T("sbForm.uses")), e, "uses", { kind: "int", cls: "is-short" });
			input(row(uses, T("sbForm.usesLair")), e, "uses_lair", { kind: "int", cls: "is-short" });
			select(row(uses, T("sbForm.usesPer")), USES_PER, () => (typeof e.uses_per === "string" ? e.uses_per : "day"), (v) => (v === "day" ? delete e.uses_per : (e.uses_per = v)));
			select(row(uses, T("sbForm.recharge")), RECHARGE, () => display(e.recharge), (v) => (v ? (e.recharge = /^\d$/.test(v) ? Number(v) : v) : delete e.recharge));
			const kind = entryKind(card, e);
			textarea(card, e, "text").placeholder = kind === "text" ? T("sbForm.entryText") : T("sbForm.textAfter");
		});
		addButton(body, T("sbForm.addEntry"), () => {
			const last = list[list.length - 1]?.kind;
			list.push({ ...(typeof last === "string" && last ? { kind: last } : {}), name: "", text: "" });
		});
	}

	// Lanzamiento de conjuros: bloques con característica, listas y texto final. Sin tipo de uso (acción,
	// reacción…): se quitó del formulario el 2026-11-23; los conjuros de reacción o acción adicional van en
	// las listas, y su marca saldrá del propio conjuro (1.6).
	{
		const blocks = listAt(draft, "spellcasting");
		const body = section("statblock.section.spellcasting", "spellcasting", !blocks.length);
		const abilityOptions: [string, string][] = [["", "—"], ...ABILITIES.map((a): [string, string] => [a, tk(`statblock.ability.${a}`)])];
		blocks.forEach((b, i) => {
			const card = mark(body.createDiv("strakes-sb-card"), `spell:${i}`);
			const top = card.createDiv("strakes-sb-card-top");
			input(top, b, "name", { placeholder: tk("statblock.spellcastingName"), cls: "is-wide" });
			cardButtons(top, blocks, i, "spellcasting");
			const bu = card.createDiv("strakes-sb-grid");
			input(row(bu, T("sbForm.uses")), b, "uses", { kind: "int", cls: "is-short" });
			input(row(bu, T("sbForm.usesLair")), b, "uses_lair", { kind: "int", cls: "is-short" });
			select(row(bu, T("sbForm.usesPer")), USES_PER, () => (typeof b.uses_per === "string" ? b.uses_per : "day"), (v) => (v === "day" ? delete b.uses_per : (b.uses_per = v)));
			select(row(bu, T("sbForm.recharge")), RECHARGE, () => display(b.recharge), (v) => (v ? (b.recharge = /^\d$/.test(v) ? Number(v) : v) : delete b.recharge));
			textarea(card, b, "text").placeholder = T("sbForm.spellText");
			const g = card.createDiv("strakes-sb-grid");
			select(mark(row(g, T("sbForm.spellAbility")), `spell:${i}:stats`), abilityOptions, () => display(b.ability), (v) => (v ? (b.ability = v) : delete b.ability));
			check(row(g), T("sbForm.showDc"), () => b.hide_dc !== true, (v) => (v ? delete b.hide_dc : (b.hide_dc = true)));
			const dc = card.createDiv({ cls: "strakes-sb-hint" });
			refreshers.push((_sb, d) => {
				const a = typeof b.ability === "string" ? (b.ability as Ability) : undefined;
				const mod = a ? d.mods[a] : undefined;
				dc.setText(
					mod !== undefined && d.pbNum !== undefined
						? `${tk("statblock.spellSaveDc")} ${8 + d.pbNum + mod} · ${tk("statblock.spellAttack")} ${signed(d.pbNum + mod)}`
						: "",
				);
			});
			tags(mark(row(card, tk("statblock.atWill")), `spell:${i}:atWill`), b, "at_will", spellTags());

			const perDay = listAt(b, "per_day");
			perDay.forEach((p, j) => {
				const r = mark(row(card, T("sbForm.perDayList"), "is-block"), `spell:${i}:perDay:${j}`);
				const line = r.createDiv("strakes-sb-card-top");
				input(line, p, "uses", { kind: "int", cls: "is-short", placeholder: "1" });
				line.createSpan({ text: T("sbForm.perDaySuffix") });
				boolCheck(line, T("sbForm.each"), p, "each");
				cardButtons(line, perDay, j, `spellcasting.${i}.per_day`);
				tags(r, p, "spells", spellTags());
			});
			const levels = listAt(b, "levels");
			levels.forEach((l, j) => {
				const r = mark(row(card, T("sbForm.levelList"), "is-block"), `spell:${i}:level:${j}`);
				const line = r.createDiv("strakes-sb-card-top");
				input(line, l, "level", { kind: "int", cls: "is-short", placeholder: "0" });
				line.createSpan({ text: T("sbForm.slots") });
				input(line, l, "slots", { kind: "int", cls: "is-short" });
				cardButtons(line, levels, j, `spellcasting.${i}.levels`);
				tags(r, l, "spells", spellTags());
			});
			const adds = card.createDiv("strakes-sb-card-top");
			addButton(adds, T("sbForm.addPerDay"), () => perDay.push({ uses: 1, spells: [] }));
			addButton(adds, T("sbForm.addLevel"), () => levels.push({ level: levels.length ? Math.max(...levels.map((x) => Number(x.level) || 0)) + 1 : 0, spells: [] }));
			mark(textarea(card, b, "footer"), `spell:${i}:footer`).placeholder = T("sbForm.footer");
		});
		addButton(body, T("sbForm.addSpellcasting"), () => blocks.push({ name: "" }));
	}

	const hasValue = (...keys: string[]) => keys.some((k) => display(draft[k]).trim() !== "");
	// Acciones legendarias y de guarida (paso 6): sus usos y sus introducciones (las entradas van en «Entradas»).
	{
		const hasEntries = listAt(draft, "entries").some((e) => e.kind === "legendary_actions" || e.kind === "lair_actions");
		const body = section("sbForm.section.legendary", "legendary", !hasEntries && !hasValue("legendary_uses", "legendary_uses_lair", "legendary_header", "lair_actions_header"));
		const g = mark(body.createDiv("strakes-sb-grid"), "legendary_uses");
		input(row(g, T("sbForm.legendaryUses")), draft, "legendary_uses", { kind: "int", cls: "is-short", placeholder: "3" });
		input(row(g, T("sbForm.legendaryUsesLair")), draft, "legendary_uses_lair", { kind: "int", cls: "is-short" });
		const r = mark(row(body, T("sbForm.legendaryHeader"), "is-block"), "legendary_header");
		textarea(r, draft, "legendary_header", (sb) => legendaryIntro({ ...sb, legendary_header: "" }));
		const lair = mark(row(body, T("sbForm.lairActionsHeader"), "is-block"), "lair_actions_header");
		textarea(lair, draft, "lair_actions_header").placeholder = T("sbForm.lairActionsHeaderPlaceholder");
	}

	// ------------------------------------------------------------ 7. Otros datos

	{
		const listed = (k: string) => Array.isArray(draft[k]) && (draft[k] as unknown[]).length > 0;
		const body = section("sbForm.section.other", "other", !hasValue("source", "page") && !listed("habitat") && !listed("treasure"));
		body.createDiv({ cls: "strakes-sb-hint", text: T("sbForm.otherHint") });
		const g = body.createDiv("strakes-sb-grid");
		input(row(g, T("sbForm.source")), draft, "source");
		input(row(g, T("sbForm.page")), draft, "page", { kind: "int", cls: "is-short" });
		const label = (prefix: string, ids: string[]) => (x: string) => (ids.includes(x.toLowerCase()) ? tk(`${prefix}.${x.toLowerCase()}`) : x);
		tags(row(body, T("sbForm.habitat")), draft, "habitat", {
			label: label("sbForm.habitatName", HABITATS),
			suggest: () => HABITATS.map((h) => ({ value: h, label: tk(`sbForm.habitatName.${h}`) })),
		});
		tags(row(body, T("sbForm.treasure")), draft, "treasure", {
			label: label("sbForm.treasureName", TREASURES),
			suggest: () => TREASURES.map((h) => ({ value: h, label: tk(`sbForm.treasureName.${h}`) })),
		});
	}

	refresh();
}
