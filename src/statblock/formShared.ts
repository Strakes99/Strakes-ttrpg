import { App, TFile } from "obsidian";
import { T, TranslationKey } from "../i18n";
import type StrakesTTRPG from "../main";
import { display, FormKit, Host, Obj, Slot, SuggestOption, tk } from "./formKit";
import { ABILITIES, checkId, SKILLS } from "./data";
import type { Draft } from "./notes";
import type { StatblockTemplate, TemplateKind } from "./template";
import { plainLinks } from "./layout";
import { openTemplateEditor } from "./TemplateEditorView";

/** Lo que los formularios de statblocks y de conjuros tienen igual y no es una pieza suelta (1.10, paso 14a; S9). */

/** Una fila de un solo hueco, a todo el ancho. */
export const oneSlot = <V extends string>(h: Host<V>, vis: V, target: string | undefined, build: (el: HTMLElement) => void): void => h.line([{ vis, target, cls: "is-grow", build }]);

/**
 * Lo que ya se usa en las demás notas (regla 2: subtipos, idiomas, orígenes, fuentes…), para sugerirlo, sin repetir y en
 * orden. `read`: los textos de las propiedades de una nota (ninguno, si no es de las suyas). Se lee la primera vez que hace
 * falta.
 */
export function usedInNotes(app: App, except: TFile | null, read: (fm: Obj) => (string | undefined)[]): () => SuggestOption[] {
	let found: SuggestOption[] | undefined;
	return () => {
		if (!found) {
			const seen = new Map<string, string>();
			for (const file of app.vault.getMarkdownFiles()) {
				if (file === except) continue;
				const fm = app.metadataCache.getFileCache(file)?.frontmatter;
				if (!fm) continue;
				for (const x of read(fm)) if (x && !seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
			}
			found = [...seen.values()].sort((a, b) => a.localeCompare(b)).map((x) => ({ value: x, label: x }));
		}
		return found;
	};
}

/**
 * Unas sugerencias que pueden ser enlaces a notas (1.11, punto 5.14): se ven y se buscan por su nombre, sin corchetes, y un
 * texto que también se usa como enlace no se repite: sale solo el enlace.
 */
export function linkedOptions(options: SuggestOption[]): SuggestOption[] {
	const links = new Set<string>();
	const named = options.map((o) => {
		const label = plainLinks(o.value);
		if (label !== o.value) links.add(label.toLowerCase());
		return { ...o, label };
	});
	return named.filter((o) => o.label !== o.value || !links.has(o.label.toLowerCase())).sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * La sección Configuración: la plantilla (propiedad `layout`, por nombre), las columnas y el botón del editor de plantillas.
 * Una plantilla que ya no existe (borrada o renombrada) se sigue ofreciendo, para que se vea qué tiene escrito la nota;
 * mientras, se dibuja con la general. Al cambiarla, cambia qué se ve.
 */
export function configSlots(
	kit: Pick<FormKit<unknown[]>, "select" | "field" | "iconButton" | "rerender">,
	o: { plugin: StrakesTTRPG; draft: Draft; file: TFile | null; kind: TemplateKind; templates: readonly StatblockTemplate[]; byDefault: { key: TranslationKey; template: StatblockTemplate }; extra?: Slot<"always">[] },
): Slot<"always">[] {
	const { select, field, iconButton, rerender } = kit;
	const { draft } = o;
	return [
		{
			vis: "always",
			build: (el) => {
				const templates = o.templates.map((t): [string, string] => [t.name, t.name]);
				const current = typeof draft.layout === "string" ? draft.layout : "";
				if (current && !templates.some(([n]) => n === current)) templates.push([current, current]);
				select(field(el, T("sbForm.template")), [["", T(o.byDefault.key, { name: o.byDefault.template.name })], ...templates], () => display(draft.layout), (v) =>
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
		...(o.extra ?? []),
		{
			vis: "always",
			cls: "is-end",
			build: (el) => void iconButton(el, "layout-template", T("main.openTemplateEditor"), () => void openTemplateEditor(o.plugin, o.kind, o.file ? { file: o.file, draft } : undefined)),
		},
	];
}

/**
 * «Salvación o prueba» (etiquetas): las características y las habilidades, con su nombre; lo escrito que es una de ellas se
 * guarda con su id, y otro texto, tal cual.
 */
export function checkTags(): { suggest: () => SuggestOption[]; label: (x: string) => string; toValue: (x: string) => string } {
	const checks: SuggestOption[] = [...ABILITIES.map((a) => ({ value: a, label: tk(`sbAttack.ability.${a}`) })), ...Object.keys(SKILLS).map((s) => ({ value: s, label: tk(`statblock.skill.${s}`) }))];
	const names = new Map(checks.map((o) => [o.value, o.label]));
	return { suggest: () => checks, label: (x) => names.get(checkId(x) ?? "") ?? x, toValue: (x) => checkId(x) ?? x };
}
