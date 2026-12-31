import { TFile } from "obsidian";
import { T, TranslationKey } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { ATTACK_KINDS, parseDice } from "../statblock/data";
import { createFormKit, display, FormColumn, FormSection, Host, listAt, Obj, objAt, stringsAt, tk } from "../statblock/formKit";
import { areaParts } from "../statblock/formArea";
import { checkTags, configSlots, linkedOptions, oneSlot, usedInNotes } from "../statblock/formShared";
import { plainLinks } from "../statblock/layout";
import { SpellFormVis, spellShownBy, spellTemplateUsage } from "../statblock/formVisibility";
import { Draft } from "../statblock/notes";
import { allSpellTemplates, defaultSpellTemplate, spellTemplateFor } from "../statblock/template";
import { autoHigherLevel, targetName } from "./layout";
import { CANTRIP_LEVELS, CAST_UNITS, COMPONENTS, defaultScalingWhen, parseFromLevel, parseLevels, SCALING_WHEN, ScalingWhen, DURATION_ENDS, DURATION_TYPES, DURATION_UNITS, HEALING_TYPES, healingText, isHealingText, isSpell, normalizeSpellDraft, parseRepeats, RANGE_TYPES, readPerLevel, readSpell, SAVE_SUCCESS, SCHOOLS, Spell, TARGET_KINDS } from "./data";

/**
 * Formulario de un conjuro (1.8, paso 5; rehecho en la 1.10, paso 11c.3f, con la maqueta de formularios V2). Usa las
 * piezas del de los statblocks (`formKit.ts`) y las normas de la V2:
 *  - el nombre de cada campo, encima; las casillas, detrás, a la altura del campo;
 *  - lo que no aplica en ese momento no se ve (lo escrito se conserva): la distancia sin «Distancia», el tamaño sin
 *    forma, los materiales sin M, la cantidad sin «Con tiempo»…;
 *  - lo que la plantilla del conjuro no dibuja (`spellShownBy`) va a «No se muestran en esta plantilla», sin dejar hueco,
 *    salvo con el ajuste «Mostrar todos los campos en el formulario» (el de los statblocks);
 *  - las distancias, en pies o en metros (el ajuste `formDistanceUnit`); la nota, siempre en pies.
 *
 * Los cambios que cambian qué se puede escribir (el tipo de alcance, la forma del área, M, el tipo de duración, la
 * concentración) vuelven a dibujar el formulario.
 */

export interface SpellFormContext {
	plugin: StrakesTTRPG;
	draft: Draft;
	/** Nombre de la nota sin prefijo ni sufijo: el nombre si `name` está vacío. */
	fallbackName: string;
	/** La nota del conjuro (para no sugerir sus propios orígenes y fuentes como de otros). */
	file: TFile | null;
	changed(): void;
	rerender(): void;
	openSections: Map<string, boolean>;
}

const opts = <K extends string>(ids: readonly K[], key: (id: K) => string): [string, string][] => ids.map((id): [string, string] => [id, T(key(id) as TranslationKey)]);

const SUCCESS_LABELS = { half: "sbForm.successHalf", none: "sbForm.successNone", text: "sbForm.successText" } as const satisfies Record<string, TranslationKey>;

/** Dibuja el formulario en `container`. */
export function buildSpellForm(container: HTMLElement, ctx: SpellFormContext): void {
	const { draft, plugin } = ctx;
	normalizeSpellDraft(draft);
	const app = plugin.app;
	const settings = plugin.settings;
	const system = settings.formDistanceUnit;
	const kit = createFormKit<[Spell]>({
		app,
		container,
		changed: () => ctx.changed(),
		rerender: () => ctx.rerender(),
		openSections: ctx.openSections,
		compute: () => [readSpell(draft, ctx.fallbackName)],
		links: { plugin, file: () => ctx.file, draft: () => draft },
	});
	container.addClass("is-v2");
	const { changed, rerender, input, textarea, check, boolCheck, plusAbility, diceInput, select, keySelect, intField, tags, suggestField, addButton, iconRemove, field, group, row, growText, distanceField, damageTable, damageTypeColumn, mark, refreshers } = kit;

	const usage = spellTemplateUsage(spellTemplateFor(settings, typeof draft.layout === "string" ? draft.layout : undefined));
	const showAll = settings.statblockFormShowAll;

	const one = oneSlot<SpellFormVis>;
	/**
	 * Lo que sube (1.11, punto 5.9): dados, un número o repeticiones, que al salir del campo quedan «×1» (en la nota, «x1»).
	 * `bonus`, también «1d4+1». O desde qué nivel del personaje vale la opción (1.12): «N5» (en la nota, «level 5»), lo
	 * único que admite una curación con texto. Lo demás se marca.
	 */
	const perLevelField = (parent: HTMLElement, obj: Obj, bonus: boolean) => {
		const el = diceInput(parent, obj, "per_level", (text) => !!parseFromLevel(text) || (!healingText(obj.dice) && !!readPerLevel(text, bonus)));
		tidyOnBlur(el, obj, "per_level", (text) => {
			const from = parseFromLevel(text);
			if (from) return { value: `level ${from}`, shown: T("spellForm.fromLevel", { level: from }) };
			const n = parseRepeats(text);
			return n ? { value: `x${n}`, shown: `×${n}` } : undefined;
		});
	};
	/** Al salir de un campo (y al dibujarlo), lo que se reconoce se guarda como `value` y se ve como `shown`. */
	const tidyOnBlur = (el: HTMLInputElement, obj: Obj, key: string, tidy: (text: string) => { value: string; shown: string } | undefined) => {
		const show = () => {
			const r = tidy(display(obj[key]));
			if (r) el.value = r.shown;
			return r;
		};
		show();
		el.addEventListener("blur", () => {
			const r = show();
			if (!r || obj[key] === r.value) return;
			obj[key] = r.value;
			changed();
		});
	};
	/**
	 * Las columnas del daño y de la curación (paso 11c.3i4: las mismas): dados, «+ Característica», extra, `type` (el tipo),
	 * repeticiones y lo que sube. Con `bonus` (el daño), lo que sube admite bono («1d4+1»); los «Dados» de la curación, también
	 * texto (`healingDice`).
	 */
	const amountColumns = (dice: FormColumn, type: FormColumn, bonus: boolean): FormColumn[] => [
		dice,
		plusAbility(T("spellForm.modifierTip")),
		{ label: T("sbForm.extra"), width: "minmax(2.5em, 3.5em)", build: (c, p) => void intField(c, p, "bonus") },
		type,
		{ label: T("spellForm.count"), width: "auto", center: true, build: (c, p) => void input(c, p, "count", { kind: "int", cls: "is-num" }) },
		{ label: T("spellForm.perLevel"), tip: T("spellForm.perLevelTip"), always: true, width: "minmax(3.5em, 4.5em)", build: (c, p) => perLevelField(c, p, bonus) },
	];
	const damageDice: FormColumn = { label: T("spellForm.dice"), width: "minmax(3.5em, 4.5em)", build: (c, p) => void diceInput(c, p, "dice", (text) => !!parseDice(text)) };
	/** Los «Dados» de la curación (1.11, punto 5.22): dados, un número o texto; «Mitad del daño» y «Todos los PG» se guardan por su id. */
	const healingDice: FormColumn = {
		label: T("spellForm.dice"),
		tip: T("spellForm.healingTip"),
		width: "minmax(3.5em, 9em)",
		build: (c, p) => {
			const el = diceInput(c, p, "dice", (text) => !!parseDice(text) || !!healingText(text));
			tidyOnBlur(el, p, "dice", (text) => {
				const id = healingText(text);
				return id && isHealingText(id) ? { value: id, shown: tk(`spell.healingText.${id}`) } : undefined;
			});
		},
	};
	/** El «Tipo» de la curación (1.11): uno por fila; sin él en la nota, «Curación». */
	const healingType: FormColumn = {
		label: T("spellForm.damageType"),
		width: "minmax(7em, 10em)",
		build: (c, p) => void keySelect(c, p, "type", [["", T("spellForm.healing")], ...opts(HEALING_TYPES, (x) => `spellForm.healingType.${x}`)]),
	};
	/** Lo que ya se usa en las demás notas de conjuro (orígenes, fuentes), para sugerirlo; se lee al usarlo. */
	const usedElsewhere = (read: (sp: Spell) => (string | undefined)[]) => usedInNotes(app, ctx.file, (fm) => (isSpell(fm) ? read(readSpell(fm, "")) : []));

	// ------------------------------------------------------------ Configuración

	const config = (h: Host<SpellFormVis>) =>
		h.line(configSlots(kit, { plugin, draft, file: ctx.file, kind: "spell", templates: allSpellTemplates(settings), byDefault: { key: "spellForm.templateDefault", template: defaultSpellTemplate(settings) } }));

	// ------------------------------------------------------------ General

	const general = (h: Host<SpellFormVis>) => {
		one(h, "always", "name", (el) => void input(field(el, T("sbForm.name"), "is-grow"), draft, "name", { placeholder: ctx.fallbackName, cls: "is-wide" }));
		h.line([
			{
				vis: "level",
				target: "level",
				build: (el) => {
					const levels: [string, string][] = [["", "—"], ["0", T("spellForm.cantrip")], ...Array.from({ length: 9 }, (_, i): [string, string] => [String(i + 1), String(i + 1)])];
					// Con el nivel cambia lo de por defecto de «Tipo de aumento» (paso 11c.3i4): se vuelve a dibujar.
					select(field(el, T("spellForm.level")), levels, () => display(draft.level), (v) => (v === "" ? delete draft.level : (draft.level = Number(v)))).addEventListener("change", rerender);
				},
			},
			{
				vis: "school",
				target: "school",
				build: (el) => void keySelect(field(el, T("spellForm.school")), draft, "school", [["", "—"], ...opts(SCHOOLS, (s) => `spellForm.schoolName.${s}`)]),
			},
		]);
		// Con enlaces a notas (1.11, punto 5.14), que se ven sin corchetes.
		const origins = usedElsewhere((sp) => sp.origin);
		one(h, "origin", "origin", (el) => void tags(field(el, T("spellForm.origin"), "is-grow"), draft, "origin", { suggest: () => linkedOptions(origins()), notes: "add", label: plainLinks }));
	};

	// ------------------------------------------------------------ Tiempo de lanzamiento

	/** El ritual, detrás del primer tiempo (o solo, si los tiempos están en la otra parte del formulario). */
	const ritualCheck = (parent: HTMLElement) => {
		const label = boolCheck(parent, T("spellForm.ritual"), draft, "ritual").parentElement;
		if (label) mark(label, "ritual");
	};
	const casting = (h: Host<SpellFormVis>) => {
		h.area(["castingTime", "ritual"], (el, real) => {
			if (!real("castingTime")) {
				ritualCheck(row(el));
				return;
			}
			const times = listAt(draft, "casting_time");
			// Sin tiempo, una fila vacía (un objeto vacío no se guarda).
			if (!times.length) times.push({});
			const units: [string, string][] = [["", "—"], ...opts(CAST_UNITS, (u) => `spellForm.castUnit.${u}`), ["special", T("spellForm.castUnit.special")]];
			const joined = times.length > 1;
			// «Especial» (pedido al probar el 11c.3f): sin número y con su texto, en una columna que solo está si alguno lo es.
			const special = times.some((t) => t.unit === "special");
			const grid = mark(el.createDiv("strakes-f-table strakes-f-times"), "castingTime");
			grid.setCssProps({ "--strakes-f-columns": [...(joined ? ["2.2em"] : []), "4.5em", "minmax(8em, 12em)", ...(special ? ["minmax(8em, 1fr)"] : []), "auto"].join(" ") });
			if (joined) grid.createDiv();
			grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.amount") });
			grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.unit") });
			if (special) grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.text") });
			grid.createDiv();
			times.forEach((t, i) => {
				if (joined) grid.createDiv({ cls: "strakes-f-joiner", text: i > 0 ? T("spellForm.or") : "" });
				if (t.unit === "special") grid.createDiv();
				else intField(grid, t, "amount", "1");
				keySelect(grid, t, "unit", units, rerender);
				if (special) {
					if (t.unit === "special") growText(grid, t, "text", T("spellForm.castUnit.special"));
					else grid.createDiv();
				}
				const last = grid.createDiv("strakes-f-cell");
				if (i === 0) {
					if (real("ritual")) ritualCheck(last);
				} else iconRemove(last, () => times.splice(i, 1));
			});
			addButton(row(el, "strakes-f-buttons"), T("spellForm.addTime"), () => times.push({ amount: 1 }));
		});
		// El desencadenante, siempre a la vista (2026-12-06, pedido del desarrollador).
		one(h, "trigger", "trigger", (el) => void growText(field(el, T("spellForm.trigger"), "is-grow"), draft, "trigger", "", "buttons"));
	};

	// ------------------------------------------------------------ Alcance y objetivos (1.11, punto 5.18; antes, Alcance y área)

	const rangeArea = (h: Host<SpellFormVis>) => {
		const range = objAt(draft, "range");
		h.line([
			{
				vis: "range",
				target: "range",
				build: (el) => void keySelect(field(el, T("spellForm.range")), range, "type", [["", "—"], ...opts(RANGE_TYPES, (t) => `spellForm.rangeType.${t}`)], rerender),
			},
			// La distancia, solo con «Distancia».
			...(range.type === "distance" ? [{ vis: "range" as const, target: "range", build: (el: HTMLElement) => void distanceField(field(el, T("spellForm.distance")), range, "amount", { system, miles: true, onUnit: rerender }) }] : []),
			// Con «Especial», lo que se dice en su lugar; vacío, «Especial» (en gris).
			...(range.type === "special"
				? [{ vis: "range" as const, target: "range", cls: "is-grow", build: (el: HTMLElement) => void growText(field(el, T("spellForm.text"), "is-grow"), range, "text", T("spellForm.rangeType.special")) }]
				: []),
		]);
		// La misma pieza que el área de las salvaciones de los statblocks (G5, paso 11c.8d).
		h.line(areaParts(kit, objAt(draft, "area"), system).map((p) => ({ vis: "area" as const, target: "area", ...(p.grow ? { cls: "is-grow" } : {}), build: p.build })));
		// Los objetivos (1.11, punto 5.17): sin «Cantidad», no se muestra nada.
		const tg = objAt(draft, "targets");
		const who = TARGET_KINDS.map((id) => ({ value: id, label: targetName(id, true) }));
		one(h, "targets", "targets", (el) => {
			const r = row(group(el, T("spellForm.targets")));
			intField(field(r, T("spellForm.amount")), tg, "count");
			const f = suggestField(field(r, T("spellForm.targetsWhat")), tg, "what", who, "", targetName(undefined, true));
			// En singular («criatura») también es la de la lista.
			tidyOnBlur(f, tg, "what", (text) => {
				const typed = text.trim().toLowerCase();
				const o = who.find((x) => [x.value, x.label.toLowerCase(), targetName(x.value, false).toLowerCase()].includes(typed));
				return o && { value: o.value, shown: o.label };
			});
			boolCheck(r, T("spellForm.willing"), tg, "willing");
			intField(field(r, T("spellForm.perLevel")), tg, "per_level");
		});
		/** Un hueco que solo se ve con alguna salvación escrita; sin volver a dibujar, para no cerrar las sugerencias de las etiquetas. */
		const withSave = (el: HTMLElement) => refreshers.push(() => el.toggleClass("is-hidden", !stringsAt(draft, "save").length));
		h.line([
			{ vis: "attack", target: "attack", build: (el) => void keySelect(field(el, T("sbForm.attackKind")), draft, "attack", [["", "—"], ...opts(ATTACK_KINDS, (k) => `sbForm.kind.${k}`)]) },
			{
				vis: "save",
				target: "save",
				cls: "is-grow",
				// Las seis características y, detrás, las habilidades; o lo que se escriba.
				build: (el) => void tags(field(el, T("spellForm.saveOrCheck"), "is-grow"), draft, "save", checkTags()),
			},
			// Si la supera (1.11), como en las salvaciones de los statblocks; solo con alguna salvación escrita.
			{
				vis: "save",
				target: "save",
				build: (el) => {
					withSave(el);
					keySelect(field(el, T("sbForm.onSuccess")), draft, "save_success", [["", "—"], ...SAVE_SUCCESS.map((x): [string, string] => [x, T(SUCCESS_LABELS[x])])], rerender);
				},
			},
			...(draft.save_success === "text"
				? [
						{
							vis: "save" as const,
							target: "save",
							cls: "is-grow",
							build: (el: HTMLElement) => {
								withSave(el);
								growText(field(el, T("sbForm.successText"), "is-grow"), draft, "save_success_text", "", "buttons");
							},
						},
					]
				: []),
		]);
	};

	// ------------------------------------------------------------ Componentes

	const components = (h: Host<SpellFormVis>) => {
		const has = (c: string) => stringsAt(draft, "components").includes(c);
		one(h, "components", "components", (el) => {
			const r = row(el);
			for (const c of COMPONENTS)
				check(
					r,
					T(`spellForm.component.${c}` as TranslationKey),
					() => has(c),
					(on) => (draft.components = COMPONENTS.filter((x) => (x === c ? on : has(x)))),
					c === "m" ? rerender : undefined,
				);
		});
		// Los materiales, solo con M (lo escrito se conserva).
		if (!has("m")) return;
		one(h, "materials", "materials", (el) => {
			const g = group(el, T("spellForm.materials"), "is-grow");
			const list = listAt(draft, "materials");
			if (list.length) {
				const grid = g.createDiv("strakes-f-table strakes-f-materials");
				grid.setCssProps({ "--strakes-f-columns": "minmax(8em, 1fr) auto auto" });
				grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.text") });
				grid.createDiv();
				grid.createDiv();
				list.forEach((m, i) => {
					growText(grid, m, "text");
					// Obligatorio (1.11, punto 5.20; antes, el coste y «Se consume»).
					boolCheck(grid.createDiv("strakes-f-cell"), T("spellForm.required"), m, "required").parentElement?.setAttr("aria-label", T("spellForm.requiredTip"));
					kit.cardButtons(grid.createDiv("strakes-f-cell"), list, i);
				});
			}
			addButton(row(g, "strakes-f-buttons"), T("spellForm.addMaterial"), () => list.push({ text: "" }));
		});
	};

	// ------------------------------------------------------------ Duración

	const duration = (h: Host<SpellFormVis>) => {
		const d = objAt(draft, "duration");
		const timed = d.type === "timed";
		const permanent = d.type === "permanent";
		const ends = () => stringsAt(d, "ends");
		h.line([
			{ vis: "duration", target: "duration", build: (el) => void keySelect(field(el, T("spellForm.duration")), d, "type", [["", "—"], ...opts(DURATION_TYPES, (t) => `spellForm.durationType.${t}`)], rerender) },
			// Cantidad, Unidad y Hasta, solo con «Con tiempo»; Concentración, con «Con tiempo» y «Permanente».
			...(timed
				? [
						{ vis: "duration" as const, target: "duration", build: (el: HTMLElement) => void intField(field(el, T("spellForm.amount")), d, "amount") },
						{ vis: "duration" as const, target: "duration", build: (el: HTMLElement) => void keySelect(field(el, T("spellForm.unit")), d, "unit", [["", "—"], ...opts(DURATION_UNITS, (u) => `spellForm.durationUnit.${u}`)]) },
					]
				: []),
			...(timed || permanent
				? [
						{
							vis: "concentration" as const,
							target: "concentration",
							// Al marcarla, «Hasta» se marca sola (se puede quitar); al quitarla, «Hasta» vuelve a ser suyo.
							build: (el: HTMLElement) =>
								void check(
									row(el),
									T("spellForm.concentration"),
									() => d.concentration === true,
									(on) => {
										if (on) d.concentration = true;
										else delete d.concentration;
										if (d.up_to === false || on) delete d.up_to;
									},
									rerender,
								),
						},
					]
				: []),
			...(timed
				? [
						{
							vis: "duration" as const,
							target: "duration",
							// «Hasta»: con concentración, marcado salvo si se quitó (`up_to: false`).
							build: (el: HTMLElement) =>
								void check(
									row(el),
									T("spellForm.upTo"),
									() => (typeof d.up_to === "boolean" ? d.up_to : d.concentration === true),
									(on) => {
										if (d.concentration === true) on ? delete d.up_to : (d.up_to = false);
										else on ? (d.up_to = true) : delete d.up_to;
									},
								),
						},
					]
				: []),
			// Con Permanente, cómo termina, en la misma fila, detrás de Concentración (pedido del desarrollador al probar el 11c.3f).
			...(permanent
				? [
						{
							vis: "duration" as const,
							target: "duration:ends",
							build: (el: HTMLElement) => {
								const r = row(group(el, T("spellForm.durationEnds")));
								for (const end of DURATION_ENDS)
									check(
										r,
										T(`spellForm.durationEnd.${end}` as TranslationKey),
										() => ends().includes(end),
										(on) => (d.ends = DURATION_ENDS.filter((x) => (x === end ? on : ends().includes(x)))),
									);
							},
						},
					]
				: []),
			// Con Especial, lo que se dice en su lugar; vacío, «Especial» (en gris).
			...(d.type === "special"
				? [{ vis: "duration" as const, target: "duration", cls: "is-grow", build: (el: HTMLElement) => void growText(field(el, T("spellForm.text"), "is-grow"), d, "text", T("spellForm.durationType.special")) }]
				: []),
		]);
	};

	// ------------------------------------------------------------ Descripción (desde la 1.11, punto 5.18, con lo de «Efectos»)

	const description = (h: Host<SpellFormVis>) => {
		one(h, "description", "description", (el) => void textarea(field(el, T("spellForm.text"), "is-grow"), draft, "description"));
		// El daño: una tabla con los nombres de sus columnas una vez, arriba. Las columnas se estrechan hasta su mínimo antes de
		// salirse del formulario.
		one(h, "damage", "damage", (el) => {
			damageTable(group(el, T("sbForm.damage"), "is-grow"), draft, "damage", amountColumns(damageDice, damageTypeColumn(), true));
		});
		// La curación (1.11): la misma tabla, con su tipo. Con texto en «Dados», solo cuentan el texto y el tipo: lo demás de la
		// fila se desactiva (ocultarlo movería la fila).
		one(h, "healing", "healing", (el) => {
			damageTable(group(el, T("spellForm.healing"), "is-grow"), draft, "healing", amountColumns(healingDice, healingType, false), {
				addPart: T("spellForm.addHealing"),
				addOption: T("spellForm.addAltHealing"),
				onlyFirst: (p) => !!healingText(p.dice),
			});
		});
		// Por grupos (1.12, paso 5): lo que sube, junto al daño y la curación, y lo demás, aparte.
		h.titled(T("spellForm.scalingGroup"), () => {
			scalingLine(h);
			one(h, "higherLevel", "higherLevel", (el) => void textarea(field(el, T("spellForm.higherLevel"), "is-grow"), draft, "higher_level", (sp) => autoHigherLevel(sp)));
		});
		h.titled(T("spellForm.otherEffects"), () => otherEffects(h));
	};
	const otherEffects = (h: Host<SpellFormVis>) => {
		one(h, "conditions", "conditions", (el) => {
			const all = allConditions(settings).map((c) => ({ value: c.custom ? c.name : c.id, label: c.name }));
			const names = new Map(all.map((o) => [o.value.toLowerCase(), o.label]));
			tags(field(el, T("spellForm.conditions"), "is-grow"), draft, "conditions", { suggest: () => all, label: (x) => names.get(x.toLowerCase()) ?? x });
		});
		one(h, "shortEffect", "shortEffect", (el) => void growText(field(el, T("spellForm.shortEffect"), "is-grow"), draft, "short_effect", "", "buttons"));
		// Vacío, en gris, el que se escribe solo con lo que sube (paso 11c.3i4).
	};

	/**
	 * «Tipo de aumento»: cuándo sube lo que sube del daño, de la curación y de los objetivos (1.10, paso 11c.3i4): una vez por conjuro. Lo de
	 * por defecto (por nivel de espacio; en un truco, en los niveles del personaje) no se escribe en la nota; al cambiar,
	 * se quita lo de la opción anterior. Detrás, lo que pide cada una: cada cuántos niveles, en qué niveles o la condición.
	 */
	const scalingLine = (h: Host<SpellFormVis>) => {
		const sc = objAt(draft, "scaling");
		const def = defaultScalingWhen(draft.level);
		const when: ScalingWhen = (SCALING_WHEN as readonly string[]).includes(String(sc.when)) ? (sc.when as ScalingWhen) : def;
		const pick = (v: string) => {
			for (const k of ["when", "every", "levels", "text"]) delete sc[k];
			if (v !== def) sc.when = v;
		};
		h.line([
			{
				vis: "scaling",
				target: "damage",
				build: (el) => {
					const options = SCALING_WHEN.map((w): [string, string] => [w, T(`spellForm.scaling.${w}` as TranslationKey)]);
					select(field(el, T("spellForm.scalingWhen")), options, () => when, pick).addEventListener("change", rerender);
				},
			},
			...(when === "every"
				? [
						{
							vis: "scaling" as const,
							target: "damage",
							build: (el: HTMLElement) => {
								const c = field(el, T("spellForm.scalingEvery"));
								intField(c, sc, "every", "2");
								c.createSpan({ cls: "strakes-f-unit", text: T("spellForm.scalingEveryUnit") });
							},
						},
					]
				: []),
			...(when === "character"
				? [
						{
							vis: "scaling" as const,
							target: "damage",
							build: (el: HTMLElement) => {
								const box = field(el, T("spellForm.scalingLevels")).createEl("input", { type: "text", cls: "strakes-sb-input is-short", attr: { placeholder: CANTRIP_LEVELS.join(", ") } }); // El gris, del valor por defecto (G9, paso 11c.8d).
								box.value = parseLevels(sc.levels).join(", ");
								box.addEventListener("input", () => {
									const list = parseLevels(box.value);
									if (list.length) sc.levels = list;
									else delete sc.levels;
									changed();
								});
							},
						},
					]
				: []),
			...(when === "other"
				? [{ vis: "scaling" as const, target: "damage", cls: "is-grow", build: (el: HTMLElement) => void growText(field(el, T("spellForm.text"), "is-grow"), sc, "text") }]
				: []),
		]);
	};

	// ------------------------------------------------------------ Fuente

	const book = (h: Host<SpellFormVis>) => {
		h.line([
			{ vis: "book", target: "book", cls: "is-grow", build: (el) => void suggestField(field(el, T("spellForm.book"), "is-grow"), draft, "source", usedElsewhere((sp) => [sp.source]), "is-wide") },
			{ vis: "book", build: (el) => void input(field(el, T("sbForm.page")), draft, "page", { kind: "numOrText", cls: "is-tiny" }) },
		]);
	};

	// ------------------------------------------------------------ las secciones

	const hasValue = (...keys: string[]) => keys.some((k) => display(draft[k]).trim() !== "");
	const sections: FormSection<SpellFormVis>[] = [
		{ key: "sbForm.section.config", target: "config", build: config },
		{ key: "sbForm.section.general", target: "general", build: general },
		{ key: "spellForm.section.casting", target: "casting", build: casting },
		{ key: "spellForm.section.rangeArea", target: "rangeArea", build: rangeArea },
		{ key: "spellForm.section.components", target: "components", build: components },
		{ key: "spellForm.section.duration", target: "duration", build: duration },
		{ key: "spellForm.section.description", target: "description", build: description },
		{ key: "spellForm.section.book", target: "book", empty: !hasValue("source", "page"), build: book },
	];
	kit.renderSections(sections, (v) => spellShownBy(usage, v), showAll, false);
}
