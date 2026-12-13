import { App, Setting } from "obsidian";
import { numberLocale, T, TranslationKey } from "../i18n";
import { appearanceValue, setAppearanceValue } from "./appearance";
import { FeetStyle, StatblockTemplate, templateKind } from "./template";
import { NameSuggest } from "./templateOptions";
import { LookMeasured, LookSample } from "./lookPick";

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
	/** Un cambio: se aplica, es un paso de deshacer y se redibuja el panel. */
	commit: (apply: () => void) => void;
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
/** «16 px (por defecto)»; sin valor medido, «Por defecto». */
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
	s.addExtraButton((b) =>
		b
			.setIcon("rotate-ccw")
			.setTooltip(L("reset"))
			.setDisabled(ctx.readOnly || value === undefined)
			.onClick(() => ctx.commit(() => setAppearanceValue(t, path, undefined))),
	);
}

export function renderGeneral(el: HTMLElement, t: StatblockTemplate, ctx: LookContext): void {
	const { readOnly } = ctx;
	new Setting(el)
		.setName(L("columns"))
		.setDesc(L("columnsDesc"))
		.addDropdown((d) =>
			d
				.addOption("1", L("columnsOne"))
				.addOption("2", L("columnsTwo"))
				.setValue(String(t.columns))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => (t.columns = v === "2" ? 2 : 1))),
		);
	// Las medidas, en veces el tamaño del texto de la nota (2026-12-06: pasaron de Apariencia a General).
	const m = ctx.measured;
	const times = (v: number) => timesText(v, m?.base);
	const inTimes = (n: number | undefined) => (n === undefined || !m?.base ? undefined : n / m.base);
	numberSetting(el, t, ctx, L("columnWidth"), ["columnWidth"], { min: 10, max: 80, step: 1, start: 30, unit: times, seen: inTimes(m?.columnWidth) });
	numberSetting(el, t, ctx, L("minHeight"), ["minHeight"], { min: 5, max: 100, step: 1, start: 30, unit: times, seen: inTimes(m?.minHeight) });
	new Setting(el)
		.setName(L("metric"))
		.setDesc(L("metricDesc"))
		.addToggle((c) =>
			c
				.setValue(t.metric)
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => (t.metric = v))),
		);
	new Setting(el).setName(L("feet")).addDropdown((d) => {
		const options: [FeetStyle, string][] = [
			["word", L("feetWord")],
			["ft", L("feetFt")],
			["symbol", L("feetSymbol")],
		];
		for (const [value, label] of options) d.addOption(value, label);
		d.setValue(t.feet ?? "word")
			.setDisabled(readOnly)
			.onChange((v) =>
				ctx.commit(() => {
					if (v === "ft" || v === "symbol") t.feet = v;
					else delete t.feet;
				}),
			);
	});
	new Setting(el)
		.setName(L("longLabels"))
		.setDesc(L("longLabelsDesc"))
		.addToggle((c) =>
			c
				.setValue(!!t.longLabels)
				.setDisabled(readOnly)
				.onChange((v) =>
					ctx.commit(() => {
						if (v) t.longLabels = true;
						else delete t.longLabels;
					}),
				),
		);
	// Solo en las de statblock: los conjuros no tienen recarga ni alcance de ataque.
	if (t.kind === "spell") return;
	for (const key of ["shortRecharge", "hideMeleeReach"] as const)
		new Setting(el)
			.setName(L(key))
			.setDesc(L(`${key}Desc`))
			.addToggle((c) =>
				c
					.setValue(!!t[key])
					.setDisabled(readOnly)
					.onChange((v) =>
						ctx.commit(() => {
							if (v) t[key] = true;
							else delete t[key];
						}),
					),
			);
	// Las frases de los ataques y las salvaciones (1.10, paso 1): las de 2024 o las de 2014.
	new Setting(el)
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
}

/** Los textos del statblock, en el orden de «Apariencia». */
const TEXT_GROUPS = ["title", "subtitle", "heading", "label", "boxLabel", "value", "text", "entryName", "highlight", "large"] as const;
const THEME_COLORS = ["accent", "text", "muted", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

export function renderAppearance(el: HTMLElement, t: StatblockTemplate, ctx: LookContext): void {
	const { readOnly } = ctx;
	const get = (path: string[]) => appearanceValue(t.appearance, path);
	const put = (path: string[], value: unknown) => setAppearanceValue(t, path, value);

	/** Un grupo plegable; se recuerda si estaba abierto. */
	const group = (key: string, title: string, desc?: string) => {
		// `data-look-group`: para abrirlo desde la vista previa (1.8, paso 7b).
		const details = el.createEl("details", { cls: "strakes-tpl-group", attr: { "data-look-group": key } });
		details.open = ctx.open.has(key);
		details.addEventListener("toggle", () => (details.open ? ctx.open.add(key) : ctx.open.delete(key)));
		details.createEl("summary", { text: title });
		const body = details.createDiv("strakes-tpl-group-body");
		if (desc) body.createDiv({ cls: "strakes-tpl-hint", text: desc });
		return body;
	};
	/** Una lista con «Por defecto» primero (borra la opción; con el valor que se ve, `measured`) y los de `options`. */
	const choice = (parent: HTMLElement, name: string, path: string[], options: [unknown, string][], measured?: string) =>
		new Setting(parent).setName(name).addDropdown((d) => {
			d.addOption("", byDefault(measured));
			options.forEach(([, label], i) => {
				d.addOption(String(i), label);
			});
			const now = get(path);
			const i = options.findIndex(([v]) => v === now);
			d.setValue(i < 0 ? "" : String(i))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(path, v === "" ? undefined : options[Number(v)][0])));
		});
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
	/** Un color: los del tema (cambian con el modo claro u oscuro) o uno propio, con su selector. */
	const color = (parent: HTMLElement, name: string, path: string[], measured?: string) => {
		const now = get(path);
		const current = typeof now === "string" ? now : undefined;
		const own = current !== undefined && !(THEME_COLORS as readonly string[]).includes(current);
		const s = new Setting(parent).setName(name);
		s.addDropdown((d) => {
			d.addOption("", byDefault(measured));
			for (const c of THEME_COLORS) d.addOption(c, L(`color.${c}`));
			d.addOption("own", L("colorOwn"));
			d.setValue(own ? "own" : (current ?? ""))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(path, v === "" ? undefined : v === "own" ? (own ? current : "#888888") : v)));
		});
		if (own)
			s.addColorPicker((c) =>
				c
					.setValue(/^#[0-9a-f]{6}$/i.test(current) ? current : "#888888")
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => put(path, v))),
			);
	};

	// ---------------------------------------------------------------- textos
	// En una plantilla de conjuro (1.8, paso 4; maqueta final, 5.5), la línea de tipo es la «Línea de nivel» y no hay
	// títulos de sección.
	const spell = templateKind(t) === "spell";
	const m = ctx.measured;
	const weightLabel = (w: number) => (w === 400 ? L("weightNormal") : w === 700 ? L("weightBold") : String(w));
	const yesNo = (v: boolean | undefined) => (v === undefined ? undefined : L(v ? "yes" : "no"));
	for (const part of TEXT_GROUPS) {
		const seen: LookSample = m?.text[part] ?? {};
		if (spell && part === "heading") continue;
		const body = spell && part === "subtitle" ? group(part, L("part.levelLine"), L("part.levelLineDesc")) : group(part, L(`part.${part}`), L(`part.${part}Desc`));
		const font = (get([part, "font"]) as string | undefined) ?? "";
		new Setting(body)
			.setName(L("font"))
			.setDesc(L("fontDesc"))
			.addText((c) => {
				c.setValue(font).setPlaceholder(byDefault(seen.font)).setDisabled(readOnly);
				c.onChange((v) => ctx.live(() => put([part, "font"], v.trim() ? v.trim() : undefined)));
				c.inputEl.addEventListener("change", () => ctx.done(false));
				if (!readOnly) new NameSuggest(ctx.app, c.inputEl, systemFonts, (v) => ctx.commit(() => put([part, "font"], v)));
			});
		number(body, L("size"), [part, "size"], { min: 0.5, max: 3, step: 0.05, start: 1, unit: (v) => timesText(v, m?.base), seen: seen.size !== undefined && m?.base ? seen.size / m.base : undefined });
		choice(
			body,
			L("weight"),
			[part, "weight"],
			WEIGHTS.map((w): [number, string] => [w, weightLabel(w)]),
			seen.weight === undefined ? undefined : weightLabel(seen.weight),
		);
		choice(
			body,
			L("smallCaps"),
			[part, "smallCaps"],
			[
				[true, L("yes")],
				[false, L("no")],
			],
			yesNo(seen.smallCaps),
		);
		choice(
			body,
			L("italic"),
			[part, "italic"],
			[
				[true, L("yes")],
				[false, L("no")],
			],
			yesNo(seen.italic),
		);
		color(body, L("color"), [part, "color"], seen.color);
		if (part === "heading") toggle(body, L("lineBelow"), ["heading", "lineBelow"]);
	}

	// ---------------------------------------------------------------- marco
	const px = (v: number) => L("px", { n: num(v) });
	const frame = group("frame", L("frame"));
	color(frame, L("background"), ["background"], m?.background);
	color(frame, L("borderColor"), ["border", "color"], m?.border?.color);
	number(frame, L("borderWidth"), ["border", "width"], { min: 0, max: 10, step: 1, start: 1, unit: px, seen: m?.border?.width });
	number(frame, L("borderRadius"), ["border", "radius"], { min: 0, max: 30, step: 1, start: 4, unit: px, seen: m?.radius });
	color(frame, L("barColor"), ["bar", "color"], m?.bar?.color);
	number(frame, L("barWidth"), ["bar", "width"], { min: 0, max: 12, step: 1, start: 4, unit: px, seen: m?.bar?.width });
	color(frame, L("linesColor"), ["lines", "color"], m?.lines?.color);
	number(frame, L("linesWidth"), ["lines", "width"], { min: 0, max: 6, step: 1, start: 1, unit: px, seen: m?.lines?.width });
	toggle(frame, L("linesFull"), ["lines", "fullWidth"], L("linesFullDesc"));
	// El margen interior, en veces el de siempre (12 × 16 px): con sus px al lado.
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

	// ---------------------------------------------------------------- otros
	const other = group("other", L("other"));
	color(other, L("boxes"), ["boxes", "background"], m?.boxes);
	toggle(other, L("icons"), ["icons"], L("iconsDesc"));
	new Setting(other).setName(L("counters")).setDesc(L("countersDesc")).addDropdown((d) =>
		d
			.addOption("checkbox", L("countersCheckbox"))
			.addOption("circle", L("countersCircle"))
			.setValue(get(["counters"]) === "circle" ? "circle" : "checkbox")
			.setDisabled(readOnly)
			.onChange((v) => ctx.commit(() => put(["counters"], v === "circle" ? "circle" : undefined))),
	);
}
