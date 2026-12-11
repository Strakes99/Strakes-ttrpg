import en from "../i18n/locales/en.json";
import { T, translationsOf } from "../i18n";
import { allConditions } from "../initiative/conditions";
import { allArmors, allWeapons } from "../statblock/equipment";
import type StrakesTTRPG from "../main";
import { LINK_KIND_LABEL } from "./linkColors";
import { findCondition } from "./linkResolve";
import { brokenEntries, countUses, filterEntries, INDEXED_KINDS, NameEntry, noteEntries, TAG_KINDS, TagUse, UseCounts } from "./linkSuggest";
import type { LinkKind } from "./linkTags";

/**
 * Las sugerencias de las marcas de enlace (1.9, pasos 4 y 5), compartidas por el editor de notas (`LinkEditorSuggest`) y los
 * cuadros de texto de los formularios (`textareaSuggest.ts`): los tipos en el idioma de la interfaz y los nombres, buscando
 * en los dos idiomas. Se escribe el nombre en inglés de las condiciones, armas y armaduras integradas (las propias, su
 * nombre) y el de la nota de las criaturas y los conjuros; detrás, los nombres de criaturas, conjuros y condiciones que ya se
 * usan en alguna marca pero no llevan a nada (como enlaces rotos, «Sin crear»).
 */

const english = (key: string) => (en as Record<string, string>)[key] ?? "";

/** `nameTag`: la marca del nombre de la criatura (`{@Name}`, `{@name}`; 1.9.3), solo en el formulario de statblocks. */
export type LinkSuggestItem = ({ type: "kind"; kind: LinkKind } | { type: "name" } | { type: "nameTag" }) & NameEntry;

/**
 * Lo que cuenta de la nota que se escribe para los «Sin crear»: se quitan sus marcas guardadas (las del índice para `file`,
 * leídas cuando el índice ya está hecho) y se ponen las de ahora (`live`).
 */
export interface LiveUses {
	file: string | null;
	live: TagUse[];
}

/** Los tipos, en el orden de «Enlazar como»; se encuentran por la palabra de la marca y su nombre en los dos idiomas. */
export function kindSuggestions(query: string): LinkSuggestItem[] {
	const all: LinkSuggestItem[] = TAG_KINDS.map((kind) => ({ type: "kind" as const, kind, label: T(LINK_KIND_LABEL[kind]), detail: kind, write: kind, search: [kind, ...translationsOf(LINK_KIND_LABEL[kind])] }));
	const found = new Set(filterEntries(all, query));
	return all.filter((x) => found.has(x));
}

/** Las marcas del nombre de la criatura (`nameTags.ts`), con cómo se verán detrás (`ref`: «el aboleth»). */
export function nameTagSuggestions(query: string, ref: string): LinkSuggestItem[] {
	const item = (write: string, detail: string): LinkSuggestItem => ({ type: "nameTag", label: `{@${write}}`, detail, write, search: [write] });
	const all = [item("Name", ref.charAt(0).toLocaleUpperCase() + ref.slice(1)), item("name", ref)];
	const found = new Set(filterEntries(all, query));
	return all.filter((x) => found.has(x));
}

/** Los nombres de un tipo que contienen lo escrito: los que existen y, detrás, los «Sin crear». */
export async function nameSuggestions(plugin: StrakesTTRPG, kind: LinkKind, query: string, uses: LiveUses): Promise<LinkSuggestItem[]> {
	const existing = filterEntries(existingNames(plugin, kind), query);
	const broken = INDEXED_KINDS.includes(kind) ? filterEntries(await brokenNames(plugin, kind, uses), query) : [];
	return [...existing, ...broken].map((e) => ({ type: "name" as const, ...e }));
}

/**
 * Los nombres de ese tipo escritos en alguna marca de la bóveda que no llevan a nada. De la nota que se escribe cuentan sus
 * marcas de ahora (`uses.live`, sin la del cursor: si no, lo escrito a medias se sugeriría), no las guardadas.
 */
async function brokenNames(plugin: StrakesTTRPG, kind: LinkKind, uses: LiveUses): Promise<NameEntry[]> {
	const all = await plugin.tagIndex.all();
	// Sobre una copia de las de ese tipo: la cuenta del índice no se toca (restar algo que no tuviera la dejaría cambiada).
	const counts: UseCounts = new Map([[kind, new Map([...(all.get(kind) ?? [])].map(([name, forms]) => [name, new Map(forms)]))]]);
	const mine = (list: TagUse[]) => list.filter((u) => u.kind === kind);
	countUses(counts, mine(uses.file ? plugin.tagIndex.usesOf(uses.file) : []), -1);
	countUses(counts, mine(uses.live));
	const found = (name: string, source?: string) =>
		kind === "spell" ? !!plugin.spells.find(name, source) : kind === "creature" ? !!plugin.creatures.find(name, source) : !!findCondition(name, plugin.settings);
	return brokenEntries(counts, kind, found, T("links.notCreated"));
}

/** Lo que existe de un tipo: lo que se ve, lo que se escribe en la marca y con qué más se encuentra. */
export function existingNames(plugin: StrakesTTRPG, kind: LinkKind): NameEntry[] {
	const s = plugin.settings;
	/** Una integrada se escribe en inglés y se ve con su nombre (el inglés, detrás si es otro); una propia, con el suyo. */
	const builtin = (label: string, key: string, custom: boolean, id: string, more: string[] = []): NameEntry => {
		const write = custom ? label : english(key) || label;
		return { label, detail: write !== label ? write : "", write, search: custom ? [] : [id, ...translationsOf(key), ...more] };
	};
	switch (kind) {
		case "condition":
			return allConditions(s).map((c) => builtin(c.name, `srd.condition.${c.id}.name`, c.custom, c.id));
		case "weapon":
			return allWeapons(s).map((w) => builtin(w.name, `statblock.weapon.${w.id}`, w.custom, w.id));
		case "armor":
			return allArmors(s).map((a) => builtin(a.name, `statblock.armorName.${a.id}`, a.custom, a.id, translationsOf(`statblock.armor.${a.id}`)));
		case "creature":
			return noteEntries(plugin.creatures.notes().map((n) => ({ noteName: n.noteNames[0], name: n.name, source: n.source })));
		case "spell":
			return noteEntries(
				plugin.spells.notes().map((n) => ({
					noteName: n.noteNames[0],
					name: n.name,
					source: n.source,
					...(n.level !== undefined ? { detail: n.level === 0 ? T("spellForm.cantrip") : T("spell.levelOnly", { level: n.level }) } : {}),
				})),
			);
		default:
			return [];
	}
}

/**
 * Los conjuros «Sin crear» para las listas de conjuros de los statblocks (1.9, paso 5; pedido del desarrollador al probarlo):
 * como opciones de sus sugerencias, que no pueden esperar al índice. Si aún no está hecho, se empieza (el formulario lo pide
 * al dibujarse) y salen en cuanto esté. Lo que se guarda es su marca, con su libro si lo llevaba; por nombre.
 */
export function brokenSpellOptions(plugin: StrakesTTRPG): { value: string; label: string; detail: string; broken: true }[] {
	const counts = plugin.tagIndex.ready();
	if (!counts) return [];
	return brokenEntries(counts, "spell", (name, source) => !!plugin.spells.find(name, source), T("links.notCreated"))
		.sort((a, b) => a.label.localeCompare(b.label))
		.map((e) => ({ value: e.source ? `{@spell ${e.write}||${e.source}}` : `{@spell ${e.write}}`, label: e.label, detail: e.detail, broken: true as const }));
}

/** Dibuja una sugerencia como las de Obsidian; un «Sin crear», como un enlace roto de su tipo (`kind`, el de la marca). */
export function renderLinkSuggestion(item: LinkSuggestItem, el: HTMLElement, kind: LinkKind | undefined): void {
	el.addClass("mod-complex");
	const content = el.createDiv("suggestion-content");
	const title = content.createDiv("suggestion-title");
	if (item.broken) title.createSpan({ cls: ["strakes-link", `is-${kind ?? "condition"}`, "is-unresolved"], text: item.label });
	else title.setText(item.label);
	if (item.detail) content.createDiv({ cls: "suggestion-note", text: item.detail });
}
