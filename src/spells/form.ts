import { TFile } from "obsidian";
import { currentLanguage, T, TranslationKey } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { ABILITIES, AREA_SHAPES, ATTACK_KINDS, DAMAGE_TYPES, parseDice, SKILLS } from "../statblock/data";
import { createFormKit, display, FormSection, Host, listAt, Obj, objAt, stringsAt, SuggestOption, tk } from "../statblock/formKit";
import { SpellFormVis, spellShownBy, spellTemplateUsage } from "../statblock/formVisibility";
import { Draft } from "../statblock/notes";
import { allSpellTemplates, defaultSpellTemplate, spellTemplateFor } from "../statblock/template";
import { openTemplateEditor } from "../statblock/TemplateEditorView";
import { coinsText, readCoins, storedCoins } from "./coins";
import { autoHigherLevel } from "./layout";
import { CAST_UNITS, checkId, COMPONENTS, defaultScalingWhen, parseLevels, SCALING_WHEN, ScalingWhen, DURATION_ENDS, DURATION_TYPES, DURATION_UNITS, isSpell, normalizeSpellDraft, RANGE_TYPES, readSpell, SCHOOLS, Spell } from "./data";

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

/** Dibuja el formulario en `container`. */
/** Una columna de la tabla del daño o de la fila de la curación. */
type AmountColumn = { label: string; width: string; center?: boolean; build: (cell: HTMLElement, part: Obj) => void };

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
	const { changed, rerender, input, textarea, check, boolCheck, select, keySelect, intField, tags, suggestField, addButton, iconButton, iconRemove, field, group, row, growText, distanceField, damageTable, mark } = kit;

	const usage = spellTemplateUsage(spellTemplateFor(settings, typeof draft.layout === "string" ? draft.layout : undefined));
	const showAll = settings.statblockFormShowAll;

	/** Una fila de un solo hueco, a todo el ancho. */
	const one = (h: Host<SpellFormVis>, vis: SpellFormVis, target: string | undefined, build: (el: HTMLElement) => void) => h.line([{ vis, target, cls: "is-grow", build }]);
	/** Dados («2d8») o un número fijo; con `bonus`, también «1d4+1». Lo demás se marca. */
	const diceField = (parent: HTMLElement, obj: Obj, key: string, bonus: boolean) => {
		const el = input(parent, obj, key, { cls: "is-tiny" });
		const checkDice = () => {
			const d = parseDice(el.value);
			el.toggleClass("is-invalid", el.value.trim() !== "" && (!d || (!bonus && d.bonus !== 0)));
		};
		el.addEventListener("input", checkDice);
		checkDice();
		return el;
	};
	/**
	 * Las columnas del daño y de la curación (paso 11c.3i4: las mismas, del mismo tamaño): dados, «+ Característica», extra,
	 * `type` (el tipo, solo en el daño), repeticiones y lo que sube (`perLevelBonus`: con bono, «1d4+1»).
	 */
	const amountColumns = (perLevelBonus: boolean, type?: AmountColumn): AmountColumn[] => {
		return [
			{ label: T("spellForm.dice"), width: "minmax(3.5em, 4.5em)", build: (c, p) => void diceField(c, p, "dice", true) },
			{ label: T("spellForm.plusAbility"), width: "auto", center: true, build: (c, p) => void boolCheck(c, "", p, "mod") },
			{ label: T("sbForm.extra"), width: "minmax(2.5em, 3.5em)", build: (c, p) => void intField(c, p, "bonus") },
			...(type ? [type] : []),
			{ label: T("spellForm.count"), width: "auto", center: true, build: (c, p) => void input(c, p, "count", { kind: "int", cls: "is-num" }) },
			{ label: T("spellForm.perLevel"), width: "minmax(3.5em, 4.5em)", build: (c, p) => void diceField(c, p, "per_level", perLevelBonus) },
		];
	};
	/** Lo que ya se usa en las demás notas de conjuro (orígenes, fuentes), para sugerirlo; se lee al usarlo. */
	const usedElsewhere = (read: (sp: Spell) => (string | undefined)[]) => {
		let found: SuggestOption[] | undefined;
		return () => {
			if (!found) {
				const seen = new Map<string, string>();
				for (const file of app.vault.getMarkdownFiles()) {
					if (file === ctx.file) continue;
					const fm: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
					if (!isSpell(fm)) continue;
					for (const x of read(readSpell(fm as Record<string, unknown>, ""))) if (x && !seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
				}
				found = [...seen.values()].sort((a, b) => a.localeCompare(b)).map((x) => ({ value: x, label: x }));
			}
			return found;
		};
	};

	// ------------------------------------------------------------ Configuración

	const config = (h: Host<SpellFormVis>) =>
		h.line([
			{
				vis: "always",
				build: (el) => {
					// Plantilla (`layout`), por nombre, entre las de conjuro; una que ya no existe se sigue ofreciendo (como en los statblocks).
					const templates = allSpellTemplates(settings).map((t): [string, string] => [t.name, t.name]);
					const current = typeof draft.layout === "string" ? draft.layout : "";
					if (current && !templates.some(([n]) => n === current)) templates.push([current, current]);
					select(field(el, T("sbForm.template")), [["", T("spellForm.templateDefault", { name: defaultSpellTemplate(settings).name })], ...templates], () => display(draft.layout), (v) => (v ? (draft.layout = v) : delete draft.layout)).addEventListener(
						"change",
						rerender,
					);
				},
			},
			{
				vis: "always",
				build: (el) => {
					select(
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
					);
				},
			},
			{
				vis: "always",
				cls: "is-end",
				build: (el) => {
					iconButton(el, "layout-template", T("main.openTemplateEditor"), () => void openTemplateEditor(plugin, "spell", ctx.file ? { file: ctx.file, draft } : undefined));
				},
			},
		]);

	// ------------------------------------------------------------ General

	const general = (h: Host<SpellFormVis>) => {
		one(h, "always", "name", (el) => void input(field(el, T("sbForm.name"), "is-grow"), draft, "name", { placeholder: ctx.fallbackName, cls: "is-wide" }));
		h.line([
			{
				vis: "level",
				target: "level",
				build: (el) => {
					const levels: [string, string][] = [["", "—"], ["0", T("spellForm.cantrip")], ...Array.from({ length: 9 }, (_, i): [string, string] => [String(i + 1), String(i + 1)])];
					// Con el nivel cambia lo de por defecto de «Cuándo» (paso 11c.3i4): se vuelve a dibujar.
					select(field(el, T("spellForm.level")), levels, () => display(draft.level), (v) => (v === "" ? delete draft.level : (draft.level = Number(v)))).addEventListener("change", rerender);
				},
			},
			{
				vis: "school",
				target: "school",
				build: (el) => void keySelect(field(el, T("spellForm.school")), draft, "school", [["", "—"], ...opts(SCHOOLS, (s) => `spellForm.schoolName.${s}`)]),
			},
		]);
		one(h, "origin", "origin", (el) => void tags(field(el, T("spellForm.origin"), "is-grow"), draft, "origin", { suggest: usedElsewhere((sp) => sp.origin) }));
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
			grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.time") });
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
		one(h, "trigger", "trigger", (el) => void growText(field(el, T("spellForm.trigger"), "is-grow"), draft, "trigger"));
	};

	// ------------------------------------------------------------ Alcance y área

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
		const area = objAt(draft, "area");
		const shape = typeof area.shape === "string" && area.shape ? area.shape : "";
		h.line([
			{
				vis: "area",
				target: "area",
				build: (el) =>
					void keySelect(field(el, T("sbForm.area")), area, "shape", [["", T("spellForm.noArea")], ...opts(AREA_SHAPES, (s) => `sbForm.shape.${s}`), ["special", T("spellForm.areaSpecial")]], rerender),
			},
			// Con «Especial», lo que se dice en su lugar; vacío, «Especial» (en gris).
			...(shape === "special"
				? [{ vis: "area" as const, target: "area", cls: "is-grow", build: (el: HTMLElement) => void growText(field(el, T("spellForm.text"), "is-grow"), area, "text", T("spellForm.areaSpecial")) }]
				: []),
			// El tamaño, con una forma; el ancho, con «Línea»; la unidad, detrás del último.
			...(shape && shape !== "special"
				? [
						{
							vis: "area" as const,
							target: "area",
							build: (el: HTMLElement) => {
								const line = shape === "line";
								distanceField(field(el, T("sbForm.size")), area, "size", { system, miles: true, onUnit: rerender, ...(line ? { unit: "none" as const } : {}) });
								if (line) distanceField(field(el, T("spellForm.width")), area, "width", { system, miles: true, onUnit: rerender });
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
				grid.setCssProps({ "--strakes-f-columns": "minmax(8em, 1fr) 6.5em auto auto" });
				grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.text") });
				grid.createDiv({ cls: "strakes-f-label", text: T("spellForm.cost") });
				grid.createDiv();
				grid.createDiv();
				list.forEach((m, i) => {
					growText(grid, m, "text");
					costField(grid, m);
					boolCheck(grid.createDiv("strakes-f-cell"), T("spellForm.consumed"), m, "consumed");
					kit.cardButtons(grid.createDiv("strakes-f-cell"), list, i);
				});
			}
			addButton(row(g, "strakes-f-buttons"), T("spellForm.addMaterial"), () => list.push({ text: "" }));
		});
	};

	/**
	 * El coste: se escribe en cualquier moneda y combinación («25 po», «24 pp + 2 pc») y se guarda con sus monedas, en
	 * inglés («24 sp 2 cp»; paso 8, antes en cobre); al salir del campo se ve ordenado en el idioma de la interfaz
	 * («24 pp, 2 pc»), sin convertir. Lo que no se entiende se marca y no se guarda.
	 */
	const costField = (parent: HTMLElement, m: Obj) => {
		const el = parent.createEl("input", { type: "text", cls: "strakes-sb-input" });
		const show = () => (el.value = typeof m.cost === "string" || typeof m.cost === "number" ? coinsText(readCoins(String(m.cost), "en") ?? []) : "");
		show();
		el.addEventListener("input", () => {
			const text = el.value.trim();
			const parts = text ? readCoins(text, currentLanguage()) : undefined;
			el.toggleClass("is-invalid", !!text && parts === undefined);
			if (parts?.length) m.cost = storedCoins(parts);
			else delete m.cost;
			kit.changed();
		});
		el.addEventListener("blur", () => {
			if (!el.hasClass("is-invalid")) show();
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
				? DURATION_ENDS.map((end) => ({
						vis: "duration" as const,
						target: "duration:ends",
						build: (el: HTMLElement) =>
							void check(
								row(el),
								T(`spellForm.durationEnd.${end}` as TranslationKey),
								() => ends().includes(end),
								(on) => (d.ends = DURATION_ENDS.filter((x) => (x === end ? on : ends().includes(x)))),
							),
					}))
				: []),
			// Con Especial, lo que se dice en su lugar; vacío, «Especial» (en gris).
			...(d.type === "special"
				? [{ vis: "duration" as const, target: "duration", cls: "is-grow", build: (el: HTMLElement) => void growText(field(el, T("spellForm.text"), "is-grow"), d, "text", T("spellForm.durationType.special")) }]
				: []),
		]);
	};

	// ------------------------------------------------------------ Descripción

	const description = (h: Host<SpellFormVis>) => {
		one(h, "description", "description", (el) => void textarea(field(el, T("spellForm.text"), "is-grow"), draft, "description"));
		// Vacío, en gris, el que se escribe solo con lo que sube (paso 11c.3i4).
		one(h, "higherLevel", "higherLevel", (el) => void textarea(field(el, T("spellForm.higherLevel"), "is-grow"), draft, "higher_level", (sp) => autoHigherLevel(sp)));
	};

	// ------------------------------------------------------------ Efectos

	const effects = (h: Host<SpellFormVis>) => {
		// Una línea dice para qué sirven (con los campos de la sección, donde estén).
		one(h, "effectsHint", undefined, (el) => void el.createDiv({ cls: "strakes-sb-hint", text: T("spellForm.effectsHint") }));
		h.line([
			{ vis: "attack", target: "attack", build: (el) => void keySelect(field(el, T("sbForm.attackKind")), draft, "attack", [["", "—"], ...opts(ATTACK_KINDS, (k) => `sbForm.kind.${k}`)]) },
			{
				vis: "save",
				target: "save",
				cls: "is-grow",
				// Las seis características y, detrás, las habilidades; o lo que se escriba.
				build: (el) => {
					const checks: SuggestOption[] = [...ABILITIES.map((a) => ({ value: a, label: tk(`sbAttack.ability.${a}`) })), ...Object.keys(SKILLS).map((s) => ({ value: s, label: tk(`statblock.skill.${s}`) }))];
					const names = new Map(checks.map((o) => [o.value, o.label]));
					tags(field(el, T("spellForm.saveOrCheck"), "is-grow"), draft, "save", { suggest: () => checks, label: (x) => names.get(checkId(x) ?? "") ?? x });
				},
			},
		]);
		// El daño: una tabla con los nombres de sus columnas una vez, arriba. Las columnas se estrechan hasta su mínimo antes de
		// salirse del formulario.
		one(h, "damage", "damage", (el) => {
			const damageTypes = DAMAGE_TYPES.map((t) => ({ value: t, label: tk(`statblock.damage.${t}`) }));
			const type: AmountColumn = { label: T("spellForm.damageType"), width: "minmax(4.5em, 9em)", build: (c, p) => void suggestField(c, p, "type", damageTypes, "is-grow") };
			damageTable(group(el, T("sbForm.damage"), "is-grow"), draft, "damage", amountColumns(true, type));
		});
		// La curación: una fila con las mismas columnas que el daño (sin el tipo), del mismo tamaño (paso 11c.3i4).
		one(h, "healing", "healing", (el) => {
			const heal = objAt(draft, "healing");
			const columns = amountColumns(false);
			const grid = group(el, T("spellForm.healing")).createDiv("strakes-f-table strakes-f-damage");
			grid.setCssProps({ "--strakes-f-columns": columns.map((c) => c.width).join(" ") });
			for (const c of columns) grid.createDiv({ cls: `strakes-f-label${c.center ? " is-center" : ""}`, text: c.label });
			for (const c of columns) c.build(grid.createDiv(`strakes-f-cell${c.center ? " is-center" : ""}`), heal);
		});
		scalingLine(h);
		one(h, "conditions", "conditions", (el) => {
			const all = allConditions(settings).map((c) => ({ value: c.custom ? c.name : c.id, label: c.name }));
			const names = new Map(all.map((o) => [o.value.toLowerCase(), o.label]));
			tags(field(el, T("spellForm.conditions"), "is-grow"), draft, "conditions", { suggest: () => all, label: (x) => names.get(x.toLowerCase()) ?? x });
		});
		one(h, "shortEffect", "shortEffect", (el) => void growText(field(el, T("spellForm.shortEffect"), "is-grow"), draft, "short_effect"));
	};

	/**
	 * Cuándo sube lo que sube del daño y de la curación (1.10, paso 11c.3i4): una vez por conjuro, debajo de los dos. Lo de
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
								const box = field(el, T("spellForm.scalingLevels")).createEl("input", { type: "text", cls: "strakes-sb-input is-short", attr: { placeholder: "5, 11, 17" } });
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
				? [{ vis: "scaling" as const, target: "damage", cls: "is-grow", build: (el: HTMLElement) => void growText(field(el, T("spellForm.scalingText"), "is-grow"), sc, "text") }]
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
	// Lo que hay, leído (el formulario deja listas y objetos vacíos en el borrador, que no se guardan).
	const sp = readSpell(draft, ctx.fallbackName);
	const sections: FormSection<SpellFormVis>[] = [
		{ key: "sbForm.section.config", target: "config", build: config },
		{ key: "sbForm.section.general", target: "general", build: general },
		{ key: "spellForm.section.casting", target: "casting", build: casting },
		{ key: "spellForm.section.rangeArea", target: "rangeArea", build: rangeArea },
		{ key: "spellForm.section.components", target: "components", build: components },
		{ key: "spellForm.section.duration", target: "duration", build: duration },
		{ key: "spellForm.section.description", target: "description", build: description },
		{
			key: "spellForm.section.effects",
			target: "effects",
			empty: !sp.attack && !sp.save.length && !sp.damage.length && !sp.healing && !sp.conditions.length && !sp.short_effect,
			build: effects,
		},
		{ key: "spellForm.section.book", target: "book", empty: !hasValue("source", "page"), build: book },
	];
	kit.renderSections(sections, (v) => spellShownBy(usage, v), showAll, false);
}
