import { AbstractInputSuggest, App, Setting } from "obsidian";
import { T, TranslationKey } from "../i18n";
import { Block, FIELD_IDS, FieldId, SectionId } from "./template";
import { SECTION_IDS } from "./templateEdit";

/**
 * Las opciones de un bloque en el editor de plantillas (1.6, paso 5b), debajo de su fila del árbol. Una opción que
 * vuelve a su valor por defecto se borra del bloque (no se escribe): la plantilla guardada solo lleva lo cambiado.
 */
export interface OptionsContext {
	app: App;
	/** Una plantilla de serie: se ven, pero no se cambian. */
	readOnly: boolean;
	/** Un cambio de un desplegable o un interruptor: se aplica, es un paso de deshacer y se redibuja el panel. */
	commit: (apply: () => void) => void;
	/** Mientras se escribe en un campo de texto: se aplica y se ve en la vista previa, sin paso de deshacer. */
	live: (apply: () => void) => void;
	/** Al terminar de escribir (salir del campo o Intro): el paso de deshacer. */
	done: () => void;
	/** Los nombres de las entradas de una sección en el statblock de la vista previa (para el bloque «entrada»). */
	entryNames: (section: SectionId) => string[];
}

/** Los campos con su nombre en el editor: el largo si lo tiene («Clase de Armadura»), si no, el corto. */
export const FIELD_LABELS: Record<FieldId, TranslationKey> = {
	ac: "statblock.long.ac",
	initiative: "statblock.initiative",
	hp: "statblock.long.hp",
	pb: "statblock.long.pb",
	speed: "statblock.speed",
	size: "statblock.sizeField",
	saves: "statblock.long.saves",
	skills: "statblock.skills",
	vulnerabilities: "statblock.long.vulnerabilities",
	resistances: "statblock.long.resistances",
	immunities: "statblock.immunities",
	damageImmunities: "statblock.damageImmunities",
	conditionImmunities: "statblock.conditionImmunities",
	gear: "statblock.gear",
	senses: "statblock.senses",
	languages: "statblock.languages",
	challenge: "statblock.long.cr",
};

/** Las etiquetas cortas del plugin (las de un bloque sin etiqueta propia), para el texto de ejemplo del campo. */
const SHORT_LABELS: Partial<Record<FieldId, TranslationKey>> = { ac: "statblock.ac", hp: "statblock.hp", pb: "statblock.pb", saves: "statblock.saves", challenge: "statblock.cr" };

export const sectionName = (id: SectionId): string => T(`statblock.section.${id}` as TranslationKey);

/** Pone una opción en un bloque; `undefined` la borra (su valor por defecto). */
function put(o: object, key: string, value: unknown): void {
	const r = o as Record<string, unknown>;
	if (value === undefined) delete r[key];
	else r[key] = value;
}

const opt = (key: string) => T(`templateEditor.opt.${key}` as TranslationKey);

export function renderBlockOptions(el: HTMLElement, b: Block, ctx: OptionsContext): void {
	const { readOnly } = ctx;
	const row = (name: string, desc?: string) => {
		const s = new Setting(el).setName(name);
		if (desc) s.setDesc(desc);
		return s;
	};
	/** Sí o no; `def`: el valor si no está escrito (y entonces no se escribe). */
	const toggle = (name: string, key: string, def: boolean, desc?: string) =>
		row(name, desc).addToggle((t) =>
			t
				.setValue(((b as unknown as Record<string, unknown>)[key] as boolean | undefined) ?? def)
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(b, key, v === def ? undefined : v))),
		);
	/** Una lista; la primera opción es la de por defecto (no se escribe). */
	const dropdown = (name: string, key: string, options: [string, string][], parse: (v: string) => unknown = (v) => v) =>
		row(name).addDropdown((d) => {
			for (const [value, label] of options) d.addOption(value, label);
			const now = (b as unknown as Record<string, unknown>)[key] as string | number | undefined;
			d.setValue(now === undefined ? options[0][0] : String(now))
				.setDisabled(readOnly)
				.onChange((v) => ctx.commit(() => put(b, key, v === options[0][0] ? undefined : parse(v))));
		});
	/** Un texto; vacío, se borra. */
	const text = (name: string, key: string, placeholder: string, desc?: string, area = false) => {
		const now = (b as unknown as Record<string, unknown>)[key];
		const setup = (c: { setValue(v: string): unknown; setPlaceholder(v: string): unknown; setDisabled(v: boolean): unknown; onChange(f: (v: string) => unknown): unknown; inputEl: HTMLElement }) => {
			c.setValue(typeof now === "string" ? now : "");
			c.setPlaceholder(placeholder);
			c.setDisabled(readOnly);
			c.onChange((v) => ctx.live(() => put(b, key, v.trim() ? v : undefined)));
			c.inputEl.addEventListener("change", () => ctx.done());
			return c;
		};
		const s = row(name, desc);
		if (area) s.addTextArea((c) => void setup(c).inputEl.addClass("strakes-tpl-textarea"));
		else s.addText((c) => void setup(c));
		return s;
	};
	const hint = (key: string) => el.createDiv({ cls: "strakes-tpl-hint", text: opt(key) });

	switch (b.type) {
		case "group":
			toggle(opt("keepTogether"), "keepTogether", false, opt("keepTogetherDesc"));
			return;
		case "grid":
			row(opt("columns")).addDropdown((d) => {
				for (let n = 1; n <= 6; n++) d.addOption(String(n), String(n));
				d.setValue(String(b.columns))
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.columns = Number(v))));
			});
			toggle(opt("columnLines"), "columnLines", false);
			hint("gridHint");
			return;
		case "title":
			dropdown(opt("titleSize"), "size", [
				["2", opt("titleSizeDefault")],
				...[1, 3, 4, 5, 6].map((n): [string, string] => [String(n), T("templateEditor.opt.heading", { n })]),
			], Number);
			return;
		case "property": {
			row(opt("field")).addDropdown((d) => {
				for (const f of FIELD_IDS) d.addOption(f, T(FIELD_LABELS[f]));
				d.setValue(b.field)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.field = v as FieldId)));
			});
			text(opt("label"), "label", T(SHORT_LABELS[b.field] ?? FIELD_LABELS[b.field]), opt("labelDesc"));
			dropdown(opt("style"), "style", [
				["line", opt("styleLine")],
				["box", opt("styleBox")],
				["value", opt("styleValue")],
				["large", opt("styleLarge")],
			]);
			dropdown(opt("align"), "align", [
				["start", opt("alignStart")],
				["end", opt("alignEnd")],
			]);
			if (b.field === "ac" || b.field === "hp" || b.field === "initiative" || b.field === "challenge") toggle(opt("detail"), "detail", true, opt("detailDesc"));
			if (b.field === "senses") toggle(opt("passive"), "passive", true);
			if (b.field === "skills") toggle(opt("allSkills"), "all", false, opt("allSkillsDesc"));
			if (b.field === "skills" && b.all)
				row(opt("allOneColumn")).addToggle((t) =>
					t
						.setValue(b.allColumns === 1)
						.setDisabled(readOnly)
						.onChange((v) => ctx.commit(() => put(b, "allColumns", v ? 1 : undefined))),
				);
			if (b.field === "challenge") {
				toggle(opt("cr"), "cr", true);
				toggle(opt("xp"), "xp", true);
				toggle(opt("xpLair"), "xpLair", true);
				dropdown(opt("xpStyle"), "xpStyle", [
					["2024", opt("xpStyle2024")],
					["2014", opt("xpStyle2014")],
				]);
			}
			text(opt("ifMissing"), "ifMissing", "—", opt("ifMissingDesc"));
			toggle(opt("hideEmpty"), "hideEmpty", true, opt("hideEmptyDesc"));
			toggle(opt("lineAfter"), "lineAfter", false);
			hint("firstBlockHint");
			return;
		}
		case "text":
			text(opt("text"), "text", "", opt("textDesc"), true);
			return;
		case "abilities":
			dropdown(opt("style"), "style", [
				["table", opt("abilitiesTable")],
				["2014", opt("abilities2014")],
			]);
			if (b.style !== "2014") toggle(opt("rowLabels"), "rowLabels", true);
			if (b.style !== "2014") toggle(opt("saves"), "saves", true);
			toggle(opt("scores"), "scores", true);
			return;
		case "section":
			row(opt("section")).addDropdown((d) => {
				for (const s of SECTION_IDS) d.addOption(s, sectionName(s));
				d.setValue(b.field)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.field = v as SectionId)));
			});
			text(opt("sectionTitle"), "label", sectionName(b.field), opt("labelDesc"));
			toggle(opt("showTitle"), "showTitle", true);
			if (b.field === "legendary_actions") toggle(opt("intro"), "intro", true);
			toggle(opt("cards"), "cards", false);
			toggle(opt("lineAfter"), "lineAfter", false);
			toggle(opt("atBottom"), "atBottom", false, opt("atBottomDesc"));
			return;
		case "vline":
			hint("vlineHint");
			return;
		case "collapsible":
			text(opt("collapsibleTitle"), "title", "");
			toggle(opt("collapsed"), "collapsed", false);
			return;
		case "entry": {
			row(opt("section")).addDropdown((d) => {
				for (const s of SECTION_IDS) d.addOption(s, sectionName(s));
				d.setValue(b.section)
					.setDisabled(readOnly)
					.onChange((v) => ctx.commit(() => (b.section = v as SectionId)));
			});
			row(opt("entryName"), opt("entryNameDesc")).addText((c) => {
				c.setValue(b.name).setDisabled(readOnly);
				c.onChange((v) => ctx.live(() => (b.name = v)));
				c.inputEl.addEventListener("change", () => ctx.done());
				if (!readOnly)
					new NameSuggest(ctx.app, c.inputEl, () => ctx.entryNames(b.section), (v) => {
						ctx.live(() => (b.name = v));
						ctx.done();
					});
			});
			toggle(opt("card"), "card", false);
			return;
		}
		default:
			hint("noOptions");
	}
}

/** Sugerencias para el nombre de una entrada: las de su sección en el statblock de la vista previa. */
class NameSuggest extends AbstractInputSuggest<string> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private names: () => string[],
		private pick: (name: string) => void,
	) {
		super(app, input);
	}

	getSuggestions(query: string): string[] {
		const q = query.trim().toLowerCase();
		return this.names().filter((n) => n.toLowerCase().includes(q));
	}

	renderSuggestion(name: string, el: HTMLElement): void {
		el.setText(name);
	}

	selectSuggestion(name: string): void {
		this.input.value = name;
		this.pick(name);
		this.close();
	}
}
