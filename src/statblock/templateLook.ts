import { App, ExtraButtonComponent, Setting } from "obsidian";
import { numberLocale, T, TranslationKey } from "../i18n";
import { keepScroll } from "../ui/keepScroll";
import { confirmDialog } from "../ui/modals";
import { appearanceCss, appearanceValue, cssColor, isDamageColorMode, setAppearanceValue, setSameAsText, unsetSameAsText } from "./appearance";
import { readColumns } from "./data";
import { Block, DISTANCE_UNITS, DistanceUnit, innerBlocks, StatblockTemplate, templateKind } from "./template";
import { NameSuggest, pcTag } from "./templateOptions";
import { LookMeasured, LookSample, resolveColor } from "./lookPick";
import { addFoldIcon } from "../ui/fold";
import { resetArrow, stepRow } from "../ui/settingRows";

/**
 * Las pestañas «General» y «Apariencia» del editor de plantillas (1.6, paso 5c; maqueta aprobada el 2026-12-02).
 * General: columnas, medidas (ancho de columna y altura mínima; desde el 2026-12-06, antes en Apariencia), metros, pies
 * y etiquetas largas. Apariencia: un grupo plegable por cada texto (fuente, tamaño, grosor, versalitas, cursiva y
 * color), el marco y otros. Todo empieza «Por defecto» (hasta el paso 7b de la 1.8, «Del tema»): lo que vuelve a él se
 * borra de la plantilla (`setAppearanceValue`).
 *
 * Paso 7b de la 1.8 (decidido por el desarrollador el 2026-12-06): lo que no se ha cambiado enseña delante el valor que
 * se ve en la vista previa («16 px (por defecto)», `LookContext.measured`), y lo que va en veces, sus px al lado
 * («×1,2 del texto de la nota (19 px)»). Las plantillas se guardan igual (en veces).
 */
export interface LookContext {
	app: App;
	/** Una plantilla de serie: se ve, pero no se cambia. */
	readOnly: boolean;
	/**
	 * Un cambio: se aplica y es un paso de deshacer; con `redraw` (por defecto), se redibuja el panel. «Apariencia» no lo
	 * redibuja: rehace solo sus grupos abiertos (1.10, paso 11c.3e, R1 y R2).
	 */
	commit: (apply: () => void, redraw?: boolean) => void;
	/** Mientras se escribe o se arrastra: se aplica y se ve en la vista previa, sin paso de deshacer. */
	live: (apply: () => void) => void;
	/** Al terminar de escribir o de arrastrar: el paso de deshacer (`redraw`: también se redibuja el panel). */
	done: (redraw: boolean) => void;
	/** Los grupos de «Apariencia» abiertos (se recuerdan al redibujar). */
	open: Set<string>;
	/** Lo que se ve en la vista previa (`measureLook`); sin ella, nada. */
	measured?: LookMeasured;
}

/**
 * Las fuentes instaladas en el sistema, para sugerirlas en «Fuente» (2026-12-06), con `queryLocalFonts` de Chromium:
 * se piden una vez, al escribir en el campo (necesita un gesto del usuario). Si no se puede, ninguna.
 */
let installedFonts: Promise<string[]> | undefined;
function systemFonts(): Promise<string[]> {
	if (installedFonts) return installedFonts;
	const w = window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> };
	if (!w.queryLocalFonts) return Promise.resolve([]);
	const fonts = w
		.queryLocalFonts()
		.then((list) => [...new Set(list.map((x) => x.family))].sort((x, y) => x.localeCompare(y)))
		.catch((): string[] => {
			// Sin permiso o sin gesto: se vuelve a intentar con la próxima tecla.
			installedFonts = undefined;
			return [];
		});
	installedFonts = fonts;
	return fonts;
}

const L = (key: string, vars?: Record<string, string | number>) => T(`templateEditor.look.${key}` as TranslationKey, vars);
const num = (n: number) => n.toLocaleString(numberLocale(), { maximumFractionDigits: 2 });
const round = (n: number) => Math.round(n * 10) / 10;
/** El valor que se ve si no se elige otro («16 px»; T16, 11c.3j1: sin «(por defecto)»); sin valor medido, «Por defecto». */
const byDefault = (value: string | undefined) => (value === undefined ? L("theme") : L("defaultValue", { value }));
/** En veces la letra de la nota, con sus px si se sabe la letra. */
const timesText = (v: number, base: number | undefined) => (base ? L("timesPx", { n: num(v), px: num(round(v * base)) }) : L("times", { n: num(v) }));

/**
 * Un número de la apariencia (`path`) con una barra y un botón para volver al del tema. Mientras se arrastra, se ve en
 * la vista previa; al soltar, es un paso de deshacer.
 */
function numberSetting(
	parent: HTMLElement,
	t: StatblockTemplate,
	ctx: LookContext,
	name: string,
	path: string[],
	/**
	 * `unit`: un valor en palabras; `seen`: el que se ve sin cambiarlo, en las unidades de la barra (paso 7b): la barra
	 * empieza en él (antes, en `start`: decía 1 y era 1,5, y subirlo a 1,1 lo encogía; visto por el desarrollador el
	 * 2026-12-06) y se enseña con «(por defecto)».
	 */
	o: { min: number; max: number; step: number; start: number; unit: (v: number) => string; seen?: number },
): void {
	const now = appearanceValue(t.appearance, path);
	const value = typeof now === "number" ? now : undefined;
	const seen = o.seen === undefined || !Number.isFinite(o.seen) ? undefined : Math.round(o.seen * 100) / 100;
	const s = new Setting(parent).setName(name);
	const show = (v: number | undefined) => s.setDesc(v !== undefined ? o.unit(v) : byDefault(seen === undefined ? undefined : o.unit(seen)));
	show(value);
	s.addSlider((c) => {
		c.setLimits(o.min, o.max, o.step)
			.setValue(value ?? seen ?? o.start)
			.setDisabled(ctx.readOnly);
		c.sliderEl.addEventListener("input", () => {
			const v = Math.round(c.getValue() * 100) / 100;
			show(v);
			ctx.live(() => setAppearanceValue(t, path, v));
		});
		c.sliderEl.addEventListener("change", () => ctx.done(true));
	});
	resetArrow(s, value === undefined, ctx.readOnly, () => ctx.commit(() => setAppearanceValue(t, path, undefined)));
}

/** Una opción de sí o no que se escribe solo encendida. */
function flagRow(el: HTMLElement, t: StatblockTemplate, key: "longLabels" | "shortRecharge" | "showOrigin", ctx: LookContext): Setting {
	return new Setting(el).setName(L(key)).setDesc(L(key === "longLabels" && templateKind(t) === "spell" ? "longLabelsDescSpell" : `${key}Desc`)).addToggle((c) =>
		c
			.setValue(!!t[key])
			.setDisabled(ctx.readOnly)
			.onChange((v) =>
				ctx.commit(() => {
					if (v) t[key] = true;
					else delete t[key];
				}),
			),
	);
}

export function renderGeneral(el: HTMLElement, t: StatblockTemplate, ctx: LookContext): void {
	const { readOnly } = ctx;
	const spell = t.kind === "spell";
	// Por secciones (1.10, paso 5; maqueta 10): Disposición, Medidas y Textos (las de conjuro, solo con lo que les sirve).
	const heading = (key: string) => new Setting(el).setName(L(key)).setHeading();
	heading("sectionLayout");
	const columns = new Setting(el)
		.setName(L("columns"))
		.setDesc(L(spell ? "columnsDescSpell" : "columnsDesc"))
		.addDropdown((d) =>
			d
				.addOption("1", L("columnsOne"))
				.addOption("2", L("columnsTwo"))
				.addOption("3", L("columnsThree"))
				.addOption("4", L("columnsFour"))
				.setValue(String(t.columns))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => (t.columns = readColumns(Number(v)) ?? 1))),
		);
	// La flecha de restablecer (paso 11c.3i3b, T17): una columna, la de una plantilla nueva.
	resetArrow(columns, t.columns === 1, readOnly, () => ctx.commit(() => (t.columns = 1)));
	// Las medidas, en veces el tamaño del texto de la nota (2026-12-06: pasaron de Apariencia a General).
	const m = ctx.measured;
	const times = (v: number) => timesText(v, m?.base);
	const inTimes = (n: number | undefined) => (n === undefined || !m?.base ? undefined : n / m.base);
	numberSetting(el, t, ctx, L("columnWidth"), ["columnWidth"], { min: 10, max: 80, step: 1, start: 30, unit: times, seen: inTimes(m?.columnWidth) });
	numberSetting(el, t, ctx, L("minHeight"), ["minHeight"], { min: 5, max: 100, step: 1, start: 30, unit: times, seen: inTimes(m?.minHeight) });
	heading("sectionMeasures");
	// Las distancias (1.10, paso 11c.3i3e; sustituye a «También en metros» y a «Pies»): la unidad principal y, debajo y
	// en escalón (S24), cómo se escribe y un interruptor por cada una de las otras dos para escribirlas detrás, entre
	// paréntesis; cada una que se use, con su «Cómo se escribe» debajo. El formato va con la unidad, no con la fila.
	const main = t.distanceUnit ?? "feet";
	const setAlso = (list: DistanceUnit[]) => {
		const also = DISTANCE_UNITS.filter((u) => u !== (t.distanceUnit ?? "feet") && list.includes(u));
		if (also.length) t.alsoUnits = also;
		else delete t.alsoUnits;
	};
	const setMain = (v: DistanceUnit) =>
		ctx.commit(() => {
			if (v === "feet") delete t.distanceUnit;
			else t.distanceUnit = v;
			setAlso(t.alsoUnits ?? []);
		});
	const unit = new Setting(el)
		.setName(L("distanceUnit"))
		.setDesc(L("distanceUnitDesc"))
		.addDropdown((d) => {
			for (const u of DISTANCE_UNITS) d.addOption(u, L(`unit.${u}`));
			d.setValue(main)
				.setDisabled(readOnly)
				.onChange((v) => setMain(v as DistanceUnit));
		});
	resetArrow(unit, main === "feet", readOnly, () => setMain("feet"));
	/** Cómo se escribe una unidad: un desplegable con su flecha; la primera opción es la de por defecto (sin la clave). */
	const style = (u: DistanceUnit, depth: number) => {
		const key = u === "feet" ? "feet" : u === "meters" ? "meters" : "squares";
		const options: [string, string][] =
			u === "feet"
				? [["word", L("feetWord")], ["ft", L("feetFt")], ["symbol", L("feetSymbol")]]
				: u === "meters"
					? [["symbol", L("metersSymbol")], ["word", L("metersWord")]]
					: [["word", L("squaresWord")], ["symbol", L("squaresSymbol")]];
		const set = (v: string | undefined) =>
			ctx.commit(() => {
				if (v === undefined || v === options[0][0]) delete t[key];
				else (t as unknown as Record<string, string>)[key] = v;
			});
		const s = new Setting(el).setName(L("unitStyle")).addDropdown((d) => {
			for (const [value, label] of options) d.addOption(value, label);
			d.setValue(t[key] ?? options[0][0])
				.setDisabled(readOnly)
				.onChange((v) => set(v));
		});
		stepRow(s, depth);
		resetArrow(s, t[key] === undefined, readOnly, () => set(undefined));
	};
	style(main, 1);
	for (const u of DISTANCE_UNITS) {
		if (u === main) continue;
		const also = new Setting(el).setName(L(`alsoUnit.${u}`)).addToggle((c) =>
			c
				.setValue(!!t.alsoUnits?.includes(u))
				.setDisabled(readOnly)
				.onChange((on) => ctx.commit(() => setAlso(on ? [...(t.alsoUnits ?? []), u] : (t.alsoUnits ?? []).filter((x) => x !== u)))),
		);
		stepRow(also, 1);
		if (t.alsoUnits?.includes(u)) style(u, 2);
	}
	// Solo en las de statblock: los conjuros no tienen alcance de ataque ni recarga.
	heading("sectionTexts");
	flagRow(el, t, "longLabels", ctx);
	if (spell) return;
	// Las frases de los ataques y las salvaciones (1.10, paso 1): las de 2024 o las de 2014.
	const phrases = new Setting(el)
		.setName(L("attackPhrases"))
		.setDesc(L("attackPhrasesDesc"))
		.addDropdown((d) =>
			d
				.addOption("roll", L("attackPhrasesRoll"))
				.addOption("weapon", L("attackPhrasesWeapon"))
				.setValue(t.attackPhrases ?? "roll")
				.setDisabled(readOnly)
				.onChange((v) =>
					ctx.commit(() => {
						if (v === "weapon") t.attackPhrases = "weapon";
						else delete t.attackPhrases;
					}),
				),
		);
	resetArrow(phrases, t.attackPhrases === undefined, readOnly, () => ctx.commit(() => delete t.attackPhrases));
	// Encendido por defecto, por el nombre (S14): apagado, `hideMeleeReach`.
	new Setting(el)
		.setName(L("meleeReach"))
		.setDesc(L("meleeReachDesc"))
		.addToggle((c) =>
			c
				.setValue(!t.hideMeleeReach)
				.setDisabled(readOnly)
				.onChange((v) =>
					ctx.commit(() => {
						if (v) delete t.hideMeleeReach;
						else t.hideMeleeReach = true;
					}),
				),
		);
}

/**
 * La pestaña «Entradas» (1.10, paso 11c.3i2; aprobada el 2026-12-17), solo en las de statblock: lo que era la sección
 * «Entradas» de General, la forma de las casillas y los iconos de acción (antes en «Otros», de Apariencia).
 */
export function renderEntries(el: HTMLElement, t: StatblockTemplate, ctx: LookContext): void {
	const { readOnly } = ctx;
	/** Un desplegable cuyo primer valor (`""`) no se escribe. */
	const pick = (key: "recovery" | "usesDisplay" | "counterShows" | "optionsShow", options: [string, string][]) => {
		const s = new Setting(el).setName(L(key)).setDesc(L(`${key}Desc`));
		s.addDropdown((d) => {
			for (const [v, label] of options) d.addOption(v, label);
			d.setValue((t[key] as string | undefined) ?? "")
				.setDisabled(readOnly)
				.onChange((v) =>
					ctx.commit(() => {
						if (v) (t as unknown as Record<string, unknown>)[key] = v;
						else delete t[key];
					}),
				);
		});
		resetArrow(s, t[key] === undefined, readOnly, () => ctx.commit(() => delete t[key]));
		return s;
	};
	// Por secciones, como General (pedido al probar el 11c.3i2): lo de junto al nombre, los usos y las opciones.
	const heading = (key: string) => new Setting(el).setName(L(key)).setHeading();
	heading("entriesContent");
	// Solo en un PJ: con la etiqueta «PJ» (U1, paso 11c.8c).
	const origin = flagRow(el, t, "showOrigin", ctx);
	pcTag(origin.nameEl);
	lookToggle(el, t, ctx, L("icons"), ["icons"], L("iconsDesc"));
	// Los datos destacados de las entradas (1.10, paso 7c): en línea (por defecto desde la prueba del 11c.3i2) o no se ven; en
	// las tarjetas con «Fila de datos», en la fila.
	new Setting(el)
		.setName(L("highlights"))
		.setDesc(L("highlightsDesc"))
		.addToggle((c) =>
			c
				.setValue(t.highlights !== "hidden")
				.setDisabled(readOnly)
				.onChange((v) =>
					ctx.commit(() => {
						if (v) delete t.highlights;
						else t.highlights = "hidden";
					}),
				),
		);
	heading("entriesUses");
	pick("recovery", [
		["", L("recoveryAfter")],
		["below", L("recoveryBelow")],
	]);
	flagRow(el, t, "shortRecharge", ctx);
	// Cómo se ven los usos de todas las entradas (1.10, paso 7; maqueta 5.3); cada una puede cambiarlo («Mostrar como»).
	pick("usesDisplay", [
		["", L("usesDisplayAuto")],
		["boxes", L("usesDisplayBoxes")],
		["counter", L("usesDisplayCounter")],
	]);
	pick("counterShows", [
		["", L("counterRemaining")],
		["used", L("counterUsed")],
	]);
	// Las opciones de las entradas (1.10, paso 8; maqueta 5.4): qué se ve, cómo se ven las elegidas y cómo las sin elegir
	// (maqueta de las opciones en la hoja, versión 3, aprobada el 2026-12-23; antes, primero la forma). Los valores guardados,
	// los de antes.
	heading("entriesOptions");
	// Qué se ve. Solo en un PJ: con la etiqueta «PJ» (paso 11c.3i3a, D6).
	pcTag(
		pick("optionsShow", [
			["all", L("optionsWith")],
			["folded", L("optionsApart")],
			["", L("optionsHidden")],
		]).nameEl,
	);
	// Cómo se ven las elegidas y, debajo, su casilla: con «Solo los nombres», uno por línea; si no, en tarjetas.
	// La forma y su reparto, en un solo desplegable (1.12, paso 5; eran tres filas): `look` y, detrás de «+», la casilla que le toca
	// («en tarjetas» o, con «Solo los nombres», «en lista»).
	const lookRow = (name: string, look: "optionsLook" | "optionsUnchosen", list: "optionsList" | "optionsUnchosenList", cards: "optionsCards" | "optionsUnchosenCards", options: [string, string][]) => {
		const flag = (v: string | undefined) => (v === "names" ? list : cards);
		const written = `${t[look] ?? ""}${t[flag(t[look])] ? "+" : ""}`;
		// Una casilla que no cuenta en este momento no cambia lo que se ve: la forma, sin ella.
		const now = options.some(([v]) => v === written) ? written : (t[look] ?? "");
		const set = (v: string) =>
			ctx.commit(() => {
				const shape = v.replace("+", "");
				delete t[look];
				delete t[list];
				delete t[cards];
				if (shape) (t as unknown as Record<string, unknown>)[look] = shape;
				if (v.endsWith("+")) t[flag(shape)] = true;
			});
		const s = new Setting(el).setName(L(look)).addDropdown((d) => {
			for (const [v, label] of options) d.addOption(v, label);
			d.setValue(now).setDisabled(readOnly).onChange(set);
		});
		if (name) s.setDesc(name);
		return resetArrow(s, now === "", readOnly, () => set("")), s;
	};
	const folded: [string, string][] = [
		["folded", L("optionsFolded")],
		["folded+", L("optionsFoldedCards")],
	];
	const names: [string, string][] = [
		["names", L("optionsNamesRow")],
		["names+", L("optionsNamesList")],
	];
	lookRow(L("optionsLookDesc"), "optionsLook", "optionsList", "optionsCards", [["", L("optionsOpen")], ["+", L("optionsOpenCards")], ...folded, ...names]);
	// La de las sin elegir (paso 11c.9): sin escalón, porque depende de dos filas (S24). Con las demás, los nombres van como los de
	// las elegidas: sin «en lista».
	if (t.optionsShow)
		pcTag(lookRow("", "optionsUnchosen", "optionsUnchosenList", "optionsUnchosenCards", [["", L("optionsSame")], ...folded, ...(t.optionsShow === "folded" ? names : [["names", L("optionsNames")] as [string, string]])]).nameEl);
}

const hasFrame = (t: StatblockTemplate) => appearanceCss(t.appearance).classes.includes("has-frame");

/** Sí o no de la apariencia; «no» no se escribe. */
function lookToggle(parent: HTMLElement, t: StatblockTemplate, ctx: LookContext, name: string, path: string[], desc?: string): void {
	const s = new Setting(parent).setName(name);
	if (desc) s.setDesc(desc);
	s.addToggle((c) =>
		c
			.setValue(appearanceValue(t.appearance, path) === true)
			.setDisabled(ctx.readOnly)
			.onChange((v) => ctx.commit(() => setAppearanceValue(t, path, v ? true : undefined))),
	);
}

/** «Forma de las casillas» (antes «Casillas de usos», C29): las de usos, las de Ritual y Concentración y los círculos de los componentes. */
function boxShape(el: HTMLElement, t: StatblockTemplate, ctx: LookContext): void {
	const s = new Setting(el)
		.setName(L("counters"))
		.setDesc(L(templateKind(t) === "spell" ? "countersSpellDesc" : "countersDesc"))
		.addDropdown((d) =>
			d
				.addOption("checkbox", L("countersCheckbox"))
				.addOption("circle", L("countersCircle"))
				.setValue(appearanceValue(t.appearance, ["counters"]) === "circle" ? "circle" : "checkbox")
				.setDisabled(ctx.readOnly)
				.onChange((v) => ctx.commit(() => setAppearanceValue(t, ["counters"], v === "circle" ? "circle" : undefined))),
		);
	resetArrow(s, appearanceValue(t.appearance, ["counters"]) === undefined, ctx.readOnly, () => ctx.commit(() => setAppearanceValue(t, ["counters"], undefined)));
}

/** Los textos del statblock, en el orden de «Apariencia». */
const TEXT_SECTIONS = [
	["sectionHead", ["title", "subtitle", "heading"]],
	["sectionProperties", ["label", "boxLabel", "value", "large"]],
	["sectionEntries", ["text", "entryName", "optionName", "counter", "highlight", "recovery"]],
] as const;

/** La plantilla tiene algo con «Títulos de sección»: un Plegable o una tabla con título (1.10, paso 11c.3d, E8). */
const usesHeading = (blocks: readonly Block[]): boolean =>
	blocks.some((b) => b.type === "collapsible" || ((b.type === "spellTable" || b.type === "weaponTable") && b.showTitle !== false) || usesHeading(innerBlocks(b)));
/** Un texto de la plantilla usa el estilo de «Nombres de entrada»: en las de conjuro, lo único que lo hace (1.12, punto 30). */
const usesEntryName = (blocks: readonly Block[]): boolean =>
	blocks.some((b) => ((b.type === "text" || b.type === "compound") && b.style === "entryName") || usesEntryName(innerBlocks(b)));
const THEME_COLORS = ["accent", "text", "muted", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
/** Las claves de la apariencia del grupo «Marco y líneas». */
const FRAME_KEYS = ["background", "border", "bar", "padding"];

export function renderAppearance(el: HTMLElement, t: StatblockTemplate, outer: LookContext): void {
	const { readOnly } = outer;
	const get = (path: string[]) => appearanceValue(t.appearance, path);
	const put = (path: string[], value: unknown) => setAppearanceValue(t, path, value);
	/**
	 * La velocidad (1.10, paso 11c.3e, R1 y R2): cada grupo se crea la primera vez que se abre, y un cambio no rehace el
	 * panel, solo los grupos abiertos (lo de uno puede cambiar otro: «Igual a Texto» enseña lo del Texto); los cerrados que
	 * ya se habían creado se vacían y se rehacen al volver a abrirlos.
	 */
	const groups: { keys: string[]; details: HTMLDetailsElement; body: HTMLElement; build: () => void; built: boolean; reset?: ExtraButtonComponent }[] = [];
	/** Algo cambiado en las claves de un grupo (un objeto con algo dentro, o un valor). */
	const changed = (keys: string[]) =>
		keys.some((k) => {
			const v = get([k]);
			return v !== undefined && (typeof v !== "object" || v === null || Object.keys(v).length > 0);
		});
	const syncResets = () => {
		for (const g of groups) g.reset?.setDisabled(readOnly || !changed(g.keys));
	};
	const refresh = () => {
		syncResets();
		// Al rehacer los grupos, lo que se ve no se mueve (pedido al probar el 11c.3i2).
		const restoreScroll = keepScroll(el);
		for (const g of groups) {
			g.body.empty();
			g.built = g.details.open;
			if (g.built) g.build();
		}
		restoreScroll();
	};
	const ctx: LookContext = {
		...outer,
		commit: (apply) => {
			outer.commit(apply, false);
			refresh();
		},
		done: (redraw) => {
			outer.done(false);
			if (redraw) refresh();
			// Sin redibujar, al menos los «Restablecer todo» (1.12, punto 48).
			else syncResets();
		},
	};

	/**
	 * Un grupo plegable; se recuerda si estaba abierto (`key`). «Restablecer todo» (1.10, paso 5, maqueta 12; en todos los
	 * grupos desde el paso 11c.3i3b, T17): un ⟲ al lado del nombre que borra `keys` (por defecto, `key`), con
	 * confirmación; sin nada cambiado, desactivado.
	 */
	const group = (key: string, title: string, desc: string | undefined, build: (body: HTMLElement) => void, keys = [key]) => {
		// `data-look-group`: para abrirlo desde la vista previa (1.8, paso 7b).
		const details = el.createEl("details", { cls: "strakes-tpl-group", attr: { "data-look-group": key } });
		details.open = ctx.open.has(key);
		const summary = details.createEl("summary", { text: title });
		addFoldIcon(details, summary);
		const reset = new ExtraButtonComponent(summary.createSpan("strakes-tpl-group-reset"));
		reset.extraSettingsEl.addClass("strakes-extra");
		reset
			.setIcon("rotate-ccw")
			.setTooltip(L("resetAll"))
			.setDisabled(readOnly || !changed(keys))
			.onClick(() => {
				if (readOnly) return;
				void confirmDialog(ctx.app, L("resetAll"), L("resetAllConfirm", { name: title }), L("resetAll")).then((ok) => {
					if (ok) ctx.commit(() => keys.forEach((k) => put([k], undefined)));
				});
			});
		// Que pulsarlo no abra ni cierre el grupo.
		reset.extraSettingsEl.addEventListener("click", (e) => e.preventDefault());
		const body = details.createDiv("strakes-tpl-group-body");
		const g = {
			keys,
			details,
			body,
			reset,
			built: false,
			build: () => {
				if (desc) body.createDiv({ cls: "strakes-tpl-hint", text: desc });
				build(body);
			},
		};
		groups.push(g);
		details.addEventListener("toggle", () => {
			if (!details.open) return void ctx.open.delete(key);
			ctx.open.add(key);
			if (g.built) return;
			g.built = true;
			g.build();
		});
		if (details.open) {
			g.built = true;
			g.build();
		}
	};
	/**
	 * Una lista con «Por defecto» primero (borra la opción; con el valor que se ve, `measured`) y los de `options`. Si lo
	 * que se ve ya es una de ellas (T16, 11c.3j1: «Sí» y «Sí»), sin la primera: sale esa, y la flecha dice si es la de por
	 * defecto. `off`: bloqueada («Igual a Texto»).
	 */
	const choice = (parent: HTMLElement, name: string, path: string[], options: [unknown, string][], measured?: string, off = false) => {
		const now = get(path);
		const i = options.findIndex(([v]) => v === now);
		const same = measured === undefined ? -1 : options.findIndex(([, label]) => label === measured);
		const s = new Setting(parent).setName(name).addDropdown((d) => {
			if (same < 0) d.addOption("", byDefault(measured));
			options.forEach(([, label], n) => {
				d.addOption(String(n), label);
			});
			d.setValue(i >= 0 ? String(i) : same >= 0 ? String(same) : "")
				.setDisabled(readOnly || off)
				.onChange((v) => ctx.commit(() => put(path, v === "" ? undefined : options[Number(v)][0])));
		});
		resetArrow(s, i < 0, readOnly || off, () => ctx.commit(() => put(path, undefined)));
		return s;
	};
	/** Sí o no; «no» no se escribe. */
	const toggle = (parent: HTMLElement, name: string, path: string[], desc?: string) => {
		const s = new Setting(parent).setName(name);
		if (desc) s.setDesc(desc);
		s.addToggle((c) =>
			c
				.setValue(get(path) === true)
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(path, v ? true : undefined))),
		);
	};
	const number = (parent: HTMLElement, name: string, path: string[], o: Parameters<typeof numberSetting>[5]) => numberSetting(parent, t, ctx, name, path, o);
	/** «Sí» o «No», con «Por defecto» primero (lo que se ve, `seen`). */
	const yesNoChoice = (parent: HTMLElement, name: string, path: string[], seen: boolean | undefined, off: boolean) =>
		choice(
			parent,
			name,
			path,
			[
				[true, L("yes")],
				[false, L("no")],
			],
			seen === undefined ? undefined : L(seen ? "yes" : "no"),
			off,
		);
	/** La fuente de un texto (`path`; `value`, la escrita): con las del sistema sugeridas. */
	const fontSetting = (parent: HTMLElement, path: string[], value: string, seen: string | undefined, off: boolean) => {
		let arrow = (_: boolean) => {};
		const s = new Setting(parent)
			.setName(L("font"))
			.setDesc(L("fontDesc"))
			.addText((c) => {
				c.setValue(value).setPlaceholder(byDefault(seen)).setDisabled(off);
				c.onChange((v) =>
					ctx.live(() => {
						put(path, v.trim() ? v.trim() : undefined);
						arrow(!v.trim());
					}),
				);
				c.inputEl.addEventListener("change", () => ctx.done(false));
				if (!off) new NameSuggest(ctx.app, c.inputEl, systemFonts, (v) => ctx.commit(() => put(path, v)));
			});
		arrow = resetArrow(s, !value.trim(), off, () => ctx.commit(() => put(path, undefined)));
	};
	/** El tamaño de un texto, en veces la letra de la nota (`seen`: el que se ve, en px). `off`: bloqueado. */
	const sizeSetting = (parent: HTMLElement, path: string[], seen: number | undefined, off: boolean) => {
		const base = ctx.measured?.base;
		numberSetting(parent, t, off ? { ...ctx, readOnly: true } : ctx, L("size"), path, {
			min: 0.5,
			max: 3,
			step: 0.05,
			start: 1,
			unit: (v) => timesText(v, base),
			seen: seen !== undefined && base ? seen / base : undefined,
		});
	};
	/**
	 * Un color: los del tema (cambian con el modo claro u oscuro) o uno propio. El selector de al lado enseña siempre el
	 * tono que se ve; cambiarlo lo hace «Propio». `fallback`: el color de
	 * CSS que se ve por defecto cuando no se puede medir (los del daño: su tono de la paleta).
	 */
	const color = (parent: HTMLElement, name: string, path: string[], measured?: string, off = false, fallback?: string, desc?: string) => {
		const now = get(path);
		const current = typeof now === "string" ? now : undefined;
		const own = current !== undefined && !(THEME_COLORS as readonly string[]).includes(current);
		/**
		 * El color que se veía, en hexadecimal, para que «Propio» empiece en él (1.10, paso 10a; pedido del desarrollador):
		 * el del tema elegido, el medido por defecto o el de `fallback`.
		 */
		const seen = (): string | undefined => {
			const theme = current === undefined ? undefined : cssColor(current);
			if (theme) return resolveColor(parent, theme);
			if (measured && /^#[0-9a-f]{6}/i.test(measured)) return measured.slice(0, 7);
			return resolveColor(parent, fallback ?? "var(--text-normal)");
		};
		const s = new Setting(parent).setName(name);
		if (desc) s.setDesc(desc);
		s.addDropdown((d) => {
			d.addOption("", byDefault(measured));
			for (const c of THEME_COLORS) d.addOption(c, L(`color.${c}`));
			d.addOption("own", L("colorOwn"));
			d.setValue(own ? "own" : (current ?? ""))
				.setDisabled(readOnly || off)
				.onChange((v) => ctx.commit(() => put(path, v === "" ? undefined : v === "own" ? (own ? current : (seen() ?? "#888888")) : v)));
		});
		// El selector siempre, con el tono que se ve (tras la primera prueba del paso 10a; pedido del desarrollador): al
		// cambiarlo, el color pasa a «Propio».
		s.addColorPicker((c) =>
			c
				.setValue(own && /^#[0-9a-f]{6}$/i.test(current) ? current : (seen() ?? "#888888"))
				.setDisabled(readOnly || off)
				.onChange((v) => ctx.commit(() => put(path, v))),
		);
		resetArrow(s, current === undefined, readOnly || off, () => ctx.commit(() => put(path, undefined)));
	};

	// ---------------------------------------------------------------- textos
	// En una plantilla de conjuro (1.8, paso 4; maqueta final, 5.5), la línea de tipo es la «Línea de nivel»; los títulos de
	// sección, solo si tiene un Plegable o una tabla con título (1.10, paso 11c.3d, E8).
	const spell = templateKind(t) === "spell";
	const m = ctx.measured;
	const weightLabel = (w: number) => (w === 400 ? L("weightNormal") : w === 700 ? L("weightBold") : String(w));
	const heading = (key: string) => new Setting(el).setName(L(key)).setHeading();
	for (const [section, parts] of TEXT_SECTIONS) {
		heading(section);
		for (const part of parts) {
			// En los conjuros, ni entradas con usos ni opciones de clase.
			if (spell && ((part === "heading" && !usesHeading(t.blocks)) || (part === "entryName" && !usesEntryName(t.blocks)) || part === "recovery" || part === "counter" || part === "optionName")) continue;
			const level = spell && part === "subtitle";
			group(part, L(level ? "part.levelLine" : `part.${part}`), L(level ? "part.levelLineDesc" : spell && part === "title" ? "part.titleDescSpell" : `part.${part}Desc`), (body) => {
				// «Igual a Texto» (1.10, paso 5; maqueta 12): las opciones, bloqueadas y con las del Texto.
				const same = part !== "text" && get([part, "sameAsText"]) === true;
				if (part !== "text")
					new Setting(body)
						.setName(L("sameAsText"))
						.setDesc(L("sameAsTextDesc"))
						.addToggle((c) =>
							c
								.setValue(same)
								.setDisabled(readOnly)
								.onChange((v) => ctx.commit(() => (v ? setSameAsText(t, part) : unsetSameAsText(t, part, m?.text.text, m?.base)))),
						);
				const from = same ? "text" : part;
				const seen: LookSample = m?.text[from] ?? {};
				const off = readOnly || same;
				fontSetting(body, [part, "font"], (get([from, "font"]) as string | undefined) ?? "", seen.font, off);
				sizeSetting(body, [from, "size"], seen.size, same);
				choice(
					body,
					L("weight"),
					[from, "weight"],
					WEIGHTS.map((w): [number, string] => [w, weightLabel(w)]),
					seen.weight === undefined ? undefined : weightLabel(seen.weight),
					same,
				);
				yesNoChoice(body, L("smallCaps"), [from, "smallCaps"], seen.smallCaps, same);
				yesNoChoice(body, L("italic"), [from, "italic"], seen.italic, same);
				color(body, L("color"), [from, "color"], seen.color, same);
				if (part === "heading") toggle(body, L("lineBelow"), ["heading", "lineBelow"]);
			});
		}
	}

	// ---------------------------------------------------------------- daño y curación (1.10, paso 10a; maqueta 13)
	// Tras la segunda prueba (pedido del desarrollador el 2026-12-14): un estilo como los de texto (el grosor, después), entre
	// «Contador» y «Marco», con el modo de color al final (los colores, en los ajustes desde el paso 11c.3d, D10). También en las de conjuro (lo resaltado a mano y sus campos «Daño» y
	// «Curación»).
	group("damage", L("damage"), L("damageDesc"), (damage) => {
		const dSeen: LookSample = m?.damage ?? {};
		fontSetting(damage, ["damage", "font"], (get(["damage", "font"]) as string | undefined) ?? "", dSeen.font, readOnly);
		sizeSetting(damage, ["damage", "size"], dSeen.size, false);
		choice(
			damage,
			L("weight"),
			["damage", "weight"],
			WEIGHTS.map((w): [number, string] => [w, weightLabel(w)]),
			dSeen.weight === undefined ? undefined : weightLabel(dSeen.weight),
		);
		yesNoChoice(damage, L("smallCaps"), ["damage", "smallCaps"], dSeen.smallCaps, false);
		yesNoChoice(damage, L("italic"), ["damage", "italic"], dSeen.italic, false);
		const now = get(["damage", "colors"]);
		const mode = isDamageColorMode(now) ? now : undefined;
		// Los colores de cada tipo, en los ajustes (1.10, paso 11c.3d, D10); sin color, dice cómo se ve (E2). «Color de
		// resaltado», el del «Resaltado» (pedido del desarrollador tras probar el paso 11c.3d).
		const colors = new Setting(damage)
			.setName(L("color"))
			.setDesc(L(mode === "highlight" ? "damageHighlightDesc" : mode ? "damageColorsDesc" : "damageNoneDesc"))
			.addDropdown((d) =>
				d
					.addOption("", L("damageNone"))
					.addOption("highlight", L("damageHighlight"))
					.addOption("red", L("damageRed"))
					.addOption("type", L("damageType"))
					.setValue(mode ?? "")
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => put(["damage", "colors"], isDamageColorMode(v) ? v : undefined))),
			);
		resetArrow(colors, mode === undefined, readOnly, () => ctx.commit(() => put(["damage", "colors"], undefined)));
	});

	// ---------------------------------------------------------------- marco y líneas
	// Desde el paso 11c.3i2 (aprobado el 2026-12-17), «Marco y líneas», con el fondo de los cuadros; los iconos y la forma de
	// las casillas, a «Entradas» (ya no hay «Otros»).
	const px = (v: number) => L("px", { n: num(v) });
	// «Restablecer todo» (T17): lo de este grupo está en varias claves de la apariencia (`FRAME_KEYS`).
	heading("sectionFrame");
	group("frame", L("frame"), undefined, (frame) => {
		// Sin medir (el fondo transparente, el borde o la barra sin dibujar), el selector enseña el color que se ve por
		// defecto, no el del texto (visto por el desarrollador tras probar el paso 11c.3d).
		color(frame, L("background"), ["background"], m?.background, false, "var(--background-primary)");
		color(frame, L("borderColor"), ["border", "color"], m?.border?.color, false, "var(--background-modifier-border)");
		number(frame, L("borderWidth"), ["border", "width"], { min: 0, max: 10, step: 1, start: 1, unit: px, seen: m?.border?.width });
		number(frame, L("borderRadius"), ["border", "radius"], { min: 0, max: 30, step: 1, start: 4, unit: px, seen: m?.radius });
		// La barra tapa el borde de arriba y de abajo (C12).
		color(frame, L("barColor"), ["bar", "color"], m?.bar?.color, false, "var(--text-accent)", L("barDesc"));
		number(frame, L("barWidth"), ["bar", "width"], { min: 0, max: 12, step: 1, start: 4, unit: px, seen: m?.bar?.width });
		// El margen interior, en veces el de siempre (12 × 16 px), con sus px al lado; solo con marco, que es cuando se nota
		// (C13). En el 11c.3i2 pasó a General; al probarlo volvió aquí, junto a lo que lo hace visible (decidido el 2026-12-19).
		if (hasFrame(t)) {
			const pad = (y: number, x: number) => L("pxPair", { y: num(round(y)), x: num(round(x)) });
			const unit = m?.paddingUnit;
			number(frame, L("padding"), ["padding"], {
				min: 0,
				max: 2,
				step: 0.05,
				start: 1,
				unit: (v) => (unit ? L("timesPair", { n: num(v), px: pad(v * unit[0], v * unit[1]) }) : L("timesPlain", { n: num(v) })),
				seen: m?.padding && unit?.[0] ? m.padding[0] / unit[0] : undefined,
			});
		}
	}, FRAME_KEYS);
	group("lines", L("linesGroup"), undefined, (frame) => {
		color(frame, L("linesColor"), ["lines", "color"], m?.lines?.color);
		number(frame, L("linesWidth"), ["lines", "width"], { min: 0, max: 6, step: 1, start: 1, unit: px, seen: m?.lines?.width });
		// Solo con marco, que es cuando se nota (C13).
		if (hasFrame(t)) toggle(frame, L("linesFull"), ["lines", "fullWidth"], L("linesFullDesc"));
	});
	group("boxes", L("boxesGroup"), undefined, (frame) => {
		color(frame, L("boxes"), ["boxes", "background"], m?.boxes);
		boxShape(frame, t, ctx);
	}, ["boxes", "counters"]);
}
