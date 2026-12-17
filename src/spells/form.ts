import { TFile } from "obsidian";
import { currentLanguage, T, TranslationKey } from "../i18n";
import { allConditions } from "../initiative/conditions";
import type StrakesTTRPG from "../main";
import { ABILITIES, AREA_SHAPES, ATTACK_KINDS, parseDice } from "../statblock/data";
import { createFormKit, display, FormSection, Host, listAt, Obj, objAt, Slot, stringsAt, tk } from "../statblock/formKit";
import { SpellFormVis, spellShownBy, spellTemplateUsage } from "../statblock/formVisibility";
import { Draft } from "../statblock/notes";
import { allSpellTemplates, defaultSpellTemplate, spellTemplateFor } from "../statblock/template";
import { openTemplateEditor } from "../statblock/TemplateEditorView";
import { coinsText, readCoins, storedCoins } from "./coins";
import { CAST_UNITS, COMPONENTS, DISTANCE_UNITS, DURATION_ENDS, DURATION_TYPES, DURATION_UNITS, isSpell, normalizeSpellDraft, RANGE_TYPES, readSpell, SCHOOLS, Spell } from "./data";

/**
 * Formulario de un conjuro (1.8, paso 5; maqueta final de conjuros, 4). Usa las piezas del de los statblocks
 * (`formKit.ts`) y sus reglas: cada campo ligado a una propiedad del borrador; conjuntos cortos y cerrados como botones,
 * abiertos en un desplegable; partes opcionales con «Añadir…»; lo que no aplica, desactivado en su sitio (y lo escrito se
 * conserva); lo que la plantilla del conjuro no dibuja (`spellShownBy`), en «No se muestran en esta plantilla», salvo con
 * el ajuste «Mostrar todos los campos en el formulario» (el de los statblocks).
 *
 * Los cambios que cambian qué se puede escribir (el tipo de alcance, la forma del área, M, el
 * tipo de duración, la concentración) vuelven a dibujar el formulario.
 */

export interface SpellFormContext {
	plugin: StrakesTTRPG;
	draft: Draft;
	/** Nombre de la nota sin prefijo ni sufijo: el nombre si `name` está vacío. */
	fallbackName: string;
	/** La nota del conjuro (para no sugerir sus propios orígenes como de otros). */
	file: TFile | null;
	changed(): void;
	rerender(): void;
	openSections: Map<string, boolean>;
}

const opts = <K extends string>(ids: readonly K[], key: (id: K) => string): [string, string][] => ids.map((id): [string, string] => [id, T(key(id) as TranslationKey)]);

/** Dibuja el formulario en `container`. */
export function buildSpellForm(container: HTMLElement, ctx: SpellFormContext): void {
	const { draft, plugin } = ctx;
	normalizeSpellDraft(draft);
	const app = plugin.app;
	const settings = plugin.settings;
	const kit = createFormKit<[Spell]>({
		app,
		container,
		changed: () => ctx.changed(),
		rerender: () => ctx.rerender(),
		openSections: ctx.openSections,
		compute: () => [readSpell(draft, ctx.fallbackName)],
		links: { plugin, file: () => ctx.file, draft: () => draft },
	});
	const { changed, rerender, fieldRow, lab, input, textarea, check, boolCheck, select, keySelect, intField, toggles, tags, cardButtons, addButton, iconButton, iconRemove } = kit;

	const usage = spellTemplateUsage(spellTemplateFor(settings, typeof draft.layout === "string" ? draft.layout : undefined));
	const showAll = settings.statblockFormShowAll;

	/** Una fila de un solo hueco. */
	const one = (h: Host<SpellFormVis>, vis: SpellFormVis, target: string, build: (el: HTMLElement) => void, cls = "is-grow") => h.line([{ vis, target, cls, build }]);
	/** Desactiva un trozo entero en su sitio (los materiales sin M). */
	const disable = (el: HTMLElement, off: boolean) => {
		el.toggleClass("strakes-sb-disabled", off);
		if (off) el.setAttr("inert", "");
	};
	/** Un número que admite decimales (tamaños de área, distancias): lo que no es un número se marca y no se guarda. */
	const numField = (parent: HTMLElement, obj: Obj, key: string) => {
		const el = input(parent, obj, key, { kind: "numOrText", cls: "is-tiny" });
		// También con la coma decimal («0,5»).
		const check = () => {
			const t = el.value.trim();
			if (/^\d+,\d+$/.test(t)) obj[key] = Number(t.replace(",", "."));
			el.toggleClass("is-invalid", t !== "" && typeof obj[key] !== "number");
		};
		el.addEventListener("input", check);
		check();
		return el;
	};
	/** Dados («2d8») o un número fijo; con `bonus`, también «1d4+1». Lo demás se marca. */
	const diceField = (parent: HTMLElement, obj: Obj, key: string, bonus: boolean, placeholder = "") => {
		const el = input(parent, obj, key, { placeholder, cls: "is-tiny" });
		const check = () => {
			const d = parseDice(el.value);
			el.toggleClass("is-invalid", el.value.trim() !== "" && (!d || (!bonus && d.bonus !== 0)));
		};
		el.addEventListener("input", check);
		check();
		return el;
	};

	// ------------------------------------------------------------ Configuración

	const config = (h: Host<SpellFormVis>) =>
		h.line([
			{
				vis: "always",
				build: (el) => {
					// Plantilla (`layout`), por nombre, entre las de conjuro; una que ya no existe se sigue ofreciendo (como en los statblocks).
					lab(el, T("sbForm.template"));
					const templates = allSpellTemplates(settings).map((t): [string, string] => [t.name, t.name]);
					const current = typeof draft.layout === "string" ? draft.layout : "";
					if (current && !templates.some(([n]) => n === current)) templates.push([current, current]);
					select(el, [["", T("spellForm.templateDefault", { name: defaultSpellTemplate(settings).name })], ...templates], () => display(draft.layout), (v) => (v ? (draft.layout = v) : delete draft.layout)).addEventListener(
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
					iconButton(el, "layout-template", T("main.openTemplateEditor"), () => void openTemplateEditor(plugin, "spell", ctx.file ? { file: ctx.file, draft } : undefined));
				},
			},
		]);

	// ------------------------------------------------------------ General

	/** Los orígenes de los demás conjuros, para sugerirlos (se leen al escribir la primera vez). */
	let origins: { value: string; label: string }[] | undefined;
	const originSuggestions = () => {
		if (!origins) {
			const seen = new Map<string, string>();
			for (const file of app.vault.getMarkdownFiles()) {
				if (file === ctx.file) continue;
				const fm: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
				if (!isSpell(fm)) continue;
				for (const o of readSpell(fm as Record<string, unknown>, "").origin) if (!seen.has(o.toLowerCase())) seen.set(o.toLowerCase(), o);
			}
			origins = [...seen.values()].sort((a, b) => a.localeCompare(b)).map((o) => ({ value: o, label: o }));
		}
		return origins;
	};

	const general = (h: Host<SpellFormVis>) => {
		one(h, "always", "name", (el) => {
			lab(el, T("sbForm.name"));
			input(el, draft, "name", { placeholder: ctx.fallbackName, cls: "is-wide" });
		});
		h.line([
			{
				vis: "level",
				target: "level",
				build: (el) => {
					lab(el, T("spellForm.level"));
					const levels: [string, string][] = [["", "—"], ["0", T("spellForm.cantrip")], ...Array.from({ length: 9 }, (_, i): [string, string] => [String(i + 1), String(i + 1)])];
					select(el, levels, () => display(draft.level), (v) => (v === "" ? delete draft.level : (draft.level = Number(v))));
				},
			},
			{
				vis: "school",
				target: "school",
				build: (el) => {
					lab(el, T("spellForm.school"));
					keySelect(el, draft, "school", [["", "—"], ...opts(SCHOOLS, (s) => `spellForm.schoolName.${s}`)]);
				},
			},
			{ vis: "ritual", target: "ritual", build: (el) => void boolCheck(el, T("spellForm.ritual"), draft, "ritual") },
		]);
		one(h, "origin", "origin", (el) => {
			lab(el, T("spellForm.origin"));
			tags(el, draft, "origin", { suggest: originSuggestions });
		});
	};

	// ------------------------------------------------------------ Lanzamiento

	const casting = (h: Host<SpellFormVis>) => {
		const times = listAt(draft, "casting_time");
		// Sin tiempo, una fila vacía (un objeto vacío no se guarda).
		if (!times.length) times.push({});
		const units: [string, string][] = [["", "—"], ...opts(CAST_UNITS, (u) => `spellForm.castUnit.${u}`)];
		one(h, "castingTime", "castingTime", (el) => {
			const col = el.createDiv("strakes-sb-subgroup");
			times.slice(0, 2).forEach((t, i) => {
				const r = fieldRow(col);
				lab(r, i === 0 ? T("spellForm.time") : T("spellForm.or"));
				intField(r, t, "amount", "1");
				keySelect(r, t, "unit", units);
				if (i > 0) iconRemove(r, () => times.splice(i, 1));
			});
			if (times.length < 2) addButton(col, T("spellForm.addTime"), () => times.push({ amount: 1 }));
		});
		// El desencadenante, siempre activo (2026-12-06, pedido del desarrollador).
		one(h, "trigger", "trigger", (el) => {
			lab(el, T("spellForm.trigger"));
			input(el, draft, "trigger", { cls: "is-wide" });
		});
	};

	// ------------------------------------------------------------ Alcance y área

	const distanceUnits: [string, string][] = opts(DISTANCE_UNITS, (u) => `spellForm.unit.${u}`);
	const rangeArea = (h: Host<SpellFormVis>) => {
		const range = objAt(draft, "range");
		one(h, "range", "range", (el) => {
			lab(el, T("spellForm.range"));
			keySelect(el, range, "type", [["", "—"], ...opts(RANGE_TYPES, (t) => `spellForm.rangeType.${t}`)], rerender);
			const off = range.type !== "distance";
			numField(el, range, "amount").disabled = off;
			select(el, distanceUnits, () => (range.unit === "miles" ? "miles" : "feet"), (v) => (v === "miles" ? (range.unit = v) : delete range.unit)).disabled = off;
		});
		const area = objAt(draft, "area");
		one(h, "area", "area", (el) => {
			lab(el, T("sbForm.area"));
			keySelect(el, area, "shape", [["", T("spellForm.noArea")], ...opts(AREA_SHAPES, (s) => `sbForm.shape.${s}`)], rerender);
			const none = typeof area.shape !== "string" || !area.shape;
			numField(el, area, "size").disabled = none;
			lab(el, T("sbForm.width"));
			numField(el, area, "width").disabled = none || area.shape !== "line";
			select(el, distanceUnits, () => (area.unit === "miles" ? "miles" : "feet"), (v) => (v === "miles" ? (area.unit = v) : delete area.unit)).disabled = none;
		});
	};

	// ------------------------------------------------------------ Componentes

	const components = (h: Host<SpellFormVis>) => {
		const has = (c: string) => stringsAt(draft, "components").includes(c);
		one(h, "components", "components", (el) => {
			lab(el, T("spellForm.components"));
			for (const c of COMPONENTS)
				check(
					el,
					T(`spellForm.component.${c}` as TranslationKey),
					() => has(c),
					(on) => (draft.components = COMPONENTS.filter((x) => (x === c ? on : has(x)))),
					c === "m" ? rerender : undefined,
				);
		});
		one(h, "materials", "materials", (el) => {
			const col = el.createDiv("strakes-sb-subgroup strakes-sb-spell-materials");
			lab(col, T("spellForm.materials"));
			const list = listAt(draft, "materials");
			list.forEach((m, i) => {
				const card = col.createDiv("strakes-sb-card");
				const top = card.createDiv("strakes-sb-card-top");
				input(top, m, "text", { cls: "is-wide" });
				cardButtons(top, list, i);
				const r = fieldRow(card);
				lab(r, T("spellForm.cost"));
				costField(r, m);
				boolCheck(r, T("spellForm.consumed"), m, "consumed");
			});
			addButton(col, T("spellForm.addMaterial"), () => list.push({ text: "" }));
			disable(col, !has("m"));
		});
	};

	/**
	 * El coste: se escribe en cualquier moneda y combinación («25 po», «24 pp + 2 pc») y se guarda con sus monedas, en
	 * inglés («24 sp 2 cp»; paso 8, antes en cobre); al salir del campo se ve ordenado en el idioma de la interfaz
	 * («24 pp, 2 pc»), sin convertir. Lo que no se entiende se marca y no se guarda.
	 */
	const costField = (parent: HTMLElement, m: Obj) => {
		const el = parent.createEl("input", { type: "text", cls: "strakes-sb-input is-short" });
		const show = () => (el.value = typeof m.cost === "string" || typeof m.cost === "number" ? coinsText(readCoins(String(m.cost), "en") ?? []) : "");
		show();
		el.addEventListener("input", () => {
			const text = el.value.trim();
			const parts = text ? readCoins(text, currentLanguage()) : undefined;
			el.toggleClass("is-invalid", !!text && parts === undefined);
			if (parts?.length) m.cost = storedCoins(parts);
			else delete m.cost;
			changed();
		});
		el.addEventListener("blur", () => {
			if (!el.hasClass("is-invalid")) show();
		});
	};

	// ------------------------------------------------------------ Duración

	const duration = (h: Host<SpellFormVis>) => {
		const d = objAt(draft, "duration");
		const timed = d.type === "timed";
		const concentration = timed && d.concentration === true;
		h.line([
			{
				vis: "duration",
				target: "duration",
				build: (el) => {
					lab(el, T("spellForm.duration"));
					keySelect(el, d, "type", [["", "—"], ...opts(DURATION_TYPES, (t) => `spellForm.durationType.${t}`)], rerender);
					intField(el, d, "amount").disabled = !timed;
					keySelect(el, d, "unit", [["", "—"], ...opts(DURATION_UNITS, (u) => `spellForm.durationUnit.${u}`)]).disabled = !timed;
				},
			},
			{
				vis: "concentration",
				target: "concentration",
				build: (el) => {
					// Con «Con tiempo» y con «Permanente» (1.10, paso 11c.3a). Con tiempo, «hasta» va siempre: marcado y desactivado.
					boolCheck(el, T("spellForm.concentration"), d, "concentration", rerender).disabled = !timed && d.type !== "permanent";
				},
			},
			{
				vis: "duration",
				build: (el) => {
					const upTo = concentration ? check(el, T("spellForm.upTo"), () => true, () => {}) : boolCheck(el, T("spellForm.upTo"), d, "up_to");
					upTo.disabled = !timed || concentration;
				},
			},
		]);
		// Con Permanente: cómo termina.
		one(h, "duration", "duration:ends", (el) => {
			lab(el, "");
			const ends = () => stringsAt(d, "ends");
			for (const end of DURATION_ENDS)
				check(
					el,
					T(`spellForm.durationEnd.${end}` as TranslationKey),
					() => ends().includes(end),
					(on) => (d.ends = DURATION_ENDS.filter((x) => (x === end ? on : ends().includes(x)))),
				).disabled = d.type !== "permanent";
		});
	};

	// ------------------------------------------------------------ Descripción

	const description = (h: Host<SpellFormVis>) => {
		one(h, "description", "description", (el) => void textarea(el, draft, "description"), "is-grow is-column");
		one(
			h,
			"higherLevel",
			"higherLevel",
			(el) => {
				lab(el, T("spellForm.higherLevel"));
				textarea(el, draft, "higher_level");
			},
			"is-grow is-column",
		);
	};

	// ------------------------------------------------------------ Efectos

	const effects = (h: Host<SpellFormVis>) => {
		one(h, "attack", "attack", (el) => {
			lab(el, T("sbForm.attackKind"));
			keySelect(el, draft, "attack", [["", "—"], ...opts(ATTACK_KINDS, (k) => `sbForm.kind.${k}`)]);
		});
		one(h, "save", "save", (el) => {
			lab(el, T("spellForm.save"));
			toggles(el, () => stringsAt(draft, "save"), (l) => (draft.save = ABILITIES.filter((a) => l.includes(a))), ABILITIES.map((a): [string, string] => [a, tk(`statblock.ability.${a}`)]));
		});
		// El daño de los ataques de los statblocks, con «+ caract.» y, detrás, las veces y lo que sube por nivel.
		one(
			h,
			"damage",
			"damage",
			(el) =>
				kit.damageEditor(el, draft, "damage", {
					validDice: (text) => !!parseDice(text),
					mod: true,
					tail: (r, p) => {
						lab(r, T("spellForm.count"));
						input(r, p, "count", { kind: "int", cls: "is-mini" });
						lab(r, T("spellForm.perLevel"));
						diceField(r, p, "per_level", true);
					},
				}),
			"is-grow is-column",
		);
		one(h, "healing", "healing", (el) => {
			const heal = objAt(draft, "healing");
			lab(el, T("spellForm.healing"));
			diceField(el, heal, "dice", false);
			boolCheck(el, `+${T("sbForm.abilityShort")}`, heal, "mod");
			lab(el, T("spellForm.perLevel"));
			diceField(el, heal, "per_level", false);
		});
		const all = allConditions(settings);
		const conditionIds = all.map((c) => (c.custom ? c.name : c.id));
		one(h, "conditions", "conditions", (el) => {
			lab(el, T("spellForm.conditions"));
			toggles(el, () => stringsAt(draft, "conditions"), (l) => (draft.conditions = l), all.map((c) => [c.custom ? c.name : c.id, c.name]));
			tags(el, draft, "conditions", { only: (x) => !conditionIds.some((c) => c.toLowerCase() === x.toLowerCase()), placeholder: T("sbForm.otherF") });
		});
	};

	// ------------------------------------------------------------ Libro

	const book = (h: Host<SpellFormVis>) => {
		const slots: Slot<SpellFormVis>[] = [
			{
				vis: "book",
				target: "book",
				cls: "is-grow",
				build: (el) => {
					lab(el, T("spellForm.book"));
					input(el, draft, "source", { cls: "is-wide" });
				},
			},
			{
				vis: "book",
				build: (el) => {
					lab(el, T("sbForm.page"));
					input(el, draft, "page", { kind: "numOrText", cls: "is-tiny" });
				},
			},
		];
		h.line(slots);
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
			empty: !sp.attack && !sp.save.length && !sp.damage.length && !sp.healing && !sp.conditions.length,
			build: effects,
		},
		{ key: "spellForm.section.book", target: "book", empty: !hasValue("source", "page"), build: book },
	];
	kit.renderSections(sections, (v) => spellShownBy(usage, v), showAll);
}
