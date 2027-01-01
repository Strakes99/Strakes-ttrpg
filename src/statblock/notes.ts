import { EquipmentCatalog, findWeapon, gearMark } from "./equipment";
import { App, getFrontMatterInfo, MarkdownView, normalizePath, parseYaml, TFile, TFolder } from "obsidian";
import type StrakesTTRPG from "../main";
import { ABILITIES, defensePhrase, defensePhraseText, ENTRY_SECTIONS, isStatblock, STATBLOCK_BLOCK } from "./data";
import { isObj } from "./readers";
import { migrateRecovery } from "./recovery";
import { weaponId } from "./weapons";
import { convertLegendary, needsLegendaryConversion } from "./legendary";
import { renameUsedKeys } from "./uses";
import { isSpell } from "../spells/data";
import type { TemplateKind } from "./template";

/**
 * Pliega el bloque de propiedades de una nota recién creada (pedido del desarrollador: los statblocks se ven
 * en el bloque dibujado). Obsidian guarda por nota lo que está plegado (`foldManager`, no público); las
 * propiedades plegadas son el pliegue `{ from: 0, to: 0 }`. Si no existe, no se hace nada.
 */
export function collapseProperties(plugin: StrakesTTRPG, file: TFile, content: string): void {
	foldManager(plugin)?.save?.(file, { folds: [{ from: 0, to: 0 }], lines: content.split("\n").length });
}

interface FoldInfo {
	folds: { from: number; to: number }[];
	lines: number;
}
/** El `foldManager` de Obsidian (no público): guarda por nota lo que está plegado. */
const foldManager = (plugin: StrakesTTRPG) =>
	(plugin.app as unknown as { foldManager?: { load?: (file: TFile) => FoldInfo | null; save?: (file: TFile, info: FoldInfo) => void } }).foldManager;

/**
 * Pliega las propiedades de una nota de statblock abierta en `view` (1.5.2, paso 7: también las que no creó el
 * plugin). Guarda el pliegue `{ from: 0, to: 0 }` sin tocar los demás pliegues de la nota y pliega el editor de
 * propiedades de la vista (`metadataEditor.setCollapse`, no público: es lo que hace Obsidian al cambiar de modo).
 * Va después del cambio a modo lectura: al cambiar de modo, Obsidian vuelve a aplicar el pliegue que tenía.
 */
export function collapseOpenProperties(plugin: StrakesTTRPG, view: MarkdownView, file: TFile): void {
	if (view.file !== file) return;
	const lines = view.getViewData().split("\n").length;
	const saved = foldManager(plugin)?.load?.(file);
	// Los pliegues guardados con otro número de líneas ya no valen (Obsidian tampoco los aplica).
	const others = saved && saved.lines === lines ? saved.folds.filter((x) => x.from !== 0) : [];
	foldManager(plugin)?.save?.(file, { folds: [{ from: 0, to: 0 }, ...others], lines });
	(view as unknown as { metadataEditor?: { setCollapse?: (collapsed: boolean, animate: boolean) => void } }).metadataEditor?.setCollapse?.(true, false);
}

/** Valor de `statblock` de las notas nuevas. */
const DEFAULT_SYSTEM = "dnd5e-2024";

/**
 * Propiedades de un statblock, en el orden en que se escriben en la nota (el del statblock dibujado).
 * Al guardar, el formulario reescribe estas claves en este orden y deja detrás las demás propiedades
 * de la nota (etiquetas, alias…), sin tocarlas. Las listas de entradas de antes de la 1.6 (`traits`, `actions`…)
 * siguen aquí para que se lean y, al guardar ya en `entries` (`convertEntries`), se borren.
 */
export const STATBLOCK_KEYS = [
	"statblock",
	"layout",
	"columns",
	"name",
	"short_name",
	"named",
	"pc",
	"species",
	"background",
	"size",
	"type",
	"subtype",
	"swarm_creature_size",
	"alignment",
	"ac",
	"ac_note",
	"ac_unarmored",
	"ac_unarmored_no_shield",
	"initiative_proficiency",
	"initiative",
	"initiative_bonus",
	"initiative_advantage",
	"hp",
	"hp_formula",
	"speed",
	"speed_other",
	"hover",
	"classes",
	"cr",
	"xp",
	"pb",
	"lair",
	"xp_lair",
	"str",
	"dex",
	"con",
	"int",
	"wis",
	"cha",
	"save_proficiencies",
	"save_expertise",
	"saves",
	"saves_bonus",
	"save_bonus",
	"save_advantage",
	"concentration",
	"concentration_bonus",
	"concentration_advantage",
	"concentration_shown",
	"skill_proficiencies",
	"skills",
	"skills_bonus",
	"skill_bonus",
	"skill_advantage",
	"vulnerabilities",
	"resistances",
	"immunities",
	"condition_immunities",
	"gear",
	"senses",
	"senses_other",
	"passive_perception",
	"languages",
	"armor_proficiencies",
	"weapon_proficiencies",
	"weapon_mastery",
	"tools",
	"entries",
	"traits",
	"spellcasting",
	"actions",
	"bonus_actions",
	"reactions",
	"legendary_uses",
	"legendary_uses_lair",
	"legendary_header",
	"legendary_actions",
	"lair_actions_header",
	"lair_actions",
	"source",
	"page",
	"habitat",
	"treasure",
] as const;

export type Draft = Record<string, unknown>;

/** Las listas cuyo lo gastado va por posición (`entries.2`, `spellcasting.0.per_day.1`, `entries.3.counters.0`, `entries.3.options.items.2`, `hit_dice.1`, la de su clase…; ver `uses.ts`). */
const POSITIONAL = new Set(["classes", "entries", "spellcasting", "per_day", "levels", "counters", "items"]);
const isEmptyObject = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x) && !Object.keys(x).length;

/**
 * Quita lo vacío de un valor del borrador, para no escribir propiedades sin nada: textos vacíos,
 * `false`, listas y objetos vacíos, y entradas de listas sin contenido. Devuelve `undefined` si no
 * queda nada. `key` es la clave del valor (para las listas de `POSITIONAL`).
 */
export function cleanValue(v: unknown, key?: string): unknown {
	if (v === null || v === undefined || v === false || v === "") return undefined;
	if (typeof v === "string") return v.trim() === "" ? undefined : v;
	if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
	if (Array.isArray(v)) {
		if (key !== undefined && POSITIONAL.has(key)) {
			// Lo gastado va por posición: un elemento vacío con otros detrás se queda como `{}` (el statblock no lo dibuja y
			// los de detrás no cambian de posición); los vacíos del final, no (revisión de la 1.6, decidido por el desarrollador).
			const items = v.map((x) => cleanValue(x) ?? (x && typeof x === "object" ? {} : undefined)).filter((x) => x !== undefined);
			while (items.length && isEmptyObject(items[items.length - 1])) items.pop();
			return items.length ? items : undefined;
		}
		const items = v.map((x) => cleanValue(x)).filter((x) => x !== undefined);
		return items.length ? items : undefined;
	}
	if (typeof v === "object") {
		const out: Record<string, unknown> = {};
		for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
			// `proficient: false` (un ataque sin competencia, 1.5.2) sí se guarda: sin él, se suma. `up_to: false` (la duración
			// de un conjuro con concentración sin «hasta», 1.10, paso 11c.3f), también: sin él, va el «hasta». Y `weapon_table:
			// false` (un arma fuera de la tabla de armas, paso 11c.7a): sin él, va en la tabla.
			if ((k === "proficient" || k === "up_to" || k === "weapon_table" || k === "concentration_shown") && x === false) {
				out[k] = false;
				continue;
			}
			const c = cleanValue(x, k);
			if (c !== undefined) out[k] = c;
			// Las propiedades de un ataque, vacías (paso 11c.7a): ninguna, no las del arma.
			else if (k === "properties" && Array.isArray(x)) out[k] = [];
		}
		return Object.keys(out).length ? out : undefined;
	}
	return v;
}

/**
 * Las propiedades del borrador, limpias y en el orden de `keys`: las de statblock (`STATBLOCK_KEYS`) o, en el formulario de
 * conjuros (1.8, paso 5), las de conjuro (`SPELL_KEYS`).
 */
export function cleanDraft(draft: Draft, keys: readonly string[] = STATBLOCK_KEYS): Draft {
	const out: Draft = {};
	for (const k of keys) {
		let v = cleanValue(draft[k], k);
		if (k === "initiative_proficiency" && v === "none") v = undefined;
		// «Mostrar» de la concentración, quitada a mano: sin ella, se muestra si lanza conjuros.
		if (k === "concentration_shown" && draft[k] === false) v = false;
		if (v !== undefined) out[k] = v;
	}
	return out;
}

/** Las propiedades de statblock de una nota (copia, para editarla sin tocar la caché de Obsidian). */
export function draftFromFrontmatter(fm: Record<string, unknown> | undefined, keys: readonly string[] = STATBLOCK_KEYS): Draft {
	const out: Draft = {};
	if (!fm) return out;
	for (const k of keys) if (fm[k] !== undefined) out[k] = structuredClone(fm[k]);
	return out;
}

/**
 * Pasa las listas de entradas de antes (`traits`, `actions`…) a `entries` (1.6, paso 6), cada entrada con su tipo:
 * detrás de las que ya hubiera en `entries`, sección a sección. Cambia el borrador y devuelve las claves de lo gastado
 * de antes y su clave nueva («actions.2» → «entries.5»; ver `uses.ts`). Sin listas de antes, no hace nada.
 */
export function convertEntries(draft: Draft): Map<string, string> {
	const keys = new Map<string, string>();
	if (!ENTRY_SECTIONS.some((s) => draft[s] !== undefined)) return keys;
	// Un objeto suelto cuenta como lista de uno, como en el formulario (`listAt`; revisión de la 1.6).
	const asList = (v: unknown): unknown[] | undefined => (Array.isArray(v) ? v : isObj(v) ? [v] : undefined);
	const list: unknown[] = asList(draft.entries) ?? [];
	for (const s of ENTRY_SECTIONS) {
		const items = asList(draft[s]);
		delete draft[s];
		if (!items) continue;
		items.forEach((x, i) => {
			keys.set(`${s}.${i}`, `entries.${list.length}`);
			if (x && typeof x === "object" && !Array.isArray(x)) {
				const { kind: _kind, loose: _loose, ...rest } = x as Record<string, unknown>;
				list.push({ kind: s, ...rest });
			} else list.push(x);
		});
	}
	draft.entries = list;
	return keys;
}

/**
 * Pasa una nota de antes al formato de ahora al abrirla en el formulario (se escribe al guardar): las entradas
 * (`convertEntries`, 1.6, paso 6) y, desde el paso 7a,
 * - la recuperación de antes (`uses_per` y `recharge`) pasa a `recovery` (1.10, paso 7b; `migrateRecovery`);
 * - la lista `at_will` de cada bloque de conjuros pasa a ser su primera lista, con `recovery: [will]` (las demás bajan
 *   una posición, y lo gastado con ellas);
 * - `hide_dc` se quita (la CD se muestra sola en el primer bloque de cada característica);
 * - el `value` del bonificador alternativo de los ataques pasa a `to_hit`;
 * - en las competencias con armas, las armas del SRD escritas con su nombre («Espadas cortas») pasan a su id (paso 7b);
 * - las salvaciones, habilidades y secciones escritas con mayúsculas pasan a minúsculas, y las herramientas escritas
 *   como texto, a objetos con su nombre (revisión del paso 8);
 * - con `catalog` (1.7, paso 4), cada etiqueta del equipo que es exactamente un arma o una armadura, con o sin cantidad,
 *   pasa a su marca (`gearMark`: «Jabalina (6)» → «{@weapon Jabalina} (6)»).
 * Devuelve las claves de lo gastado de antes y su clave nueva (ver `uses.ts`, `renameKeys`).
 */
export function convertDraft(draft: Draft, catalog?: EquipmentCatalog): Map<string, string> {
	const keys = convertEntries(draft);
	// Las introducciones de las legendarias y de guarida de antes, a entradas de tipo «Introducción» (1.10, paso 11c.3h).
	for (const [from, to] of convertLegendary(draft)) keys.set(from, to);
	migrateRecovery(draft);
	if (Array.isArray(draft.spellcasting))
		draft.spellcasting.forEach((b, i) => {
			if (!isObj(b)) return;
			delete b.hide_dc;
			// Una lista o un conjuro suelto («at_will: Mage Hand», que el statblock también lee; revisión de la 1.6).
			const atWill: unknown[] = Array.isArray(b.at_will) ? b.at_will : typeof b.at_will === "string" && b.at_will.trim() ? [b.at_will] : [];
			delete b.at_will;
			if (!atWill.length) return;
			const lists: unknown[] = Array.isArray(b.per_day) ? b.per_day : isObj(b.per_day) ? [b.per_day] : [];
			lists.forEach((_, j) => keys.set(`spellcasting.${i}.per_day.${j}`, `spellcasting.${i}.per_day.${j + 1}`));
			b.per_day = [{ recovery: ["will"], spells: atWill }, ...lists];
		});
	// Las frases de daño no mágico, con la de sus botones del formulario (paso 7): «from nonmagical weapons» pasa a
	// «… attacks», y las mayúsculas, a las de los Manuales.
	for (const key of ["vulnerabilities", "resistances", "immunities"]) {
		const list: unknown = draft[key];
		if (!Array.isArray(list)) continue;
		draft[key] = (list as unknown[]).map((x): unknown => {
			const id = typeof x === "string" ? defensePhrase(x) : undefined;
			return (id && defensePhraseText(id)) ?? x;
		});
	}
	// Lo escrito a mano con mayúsculas («Dex», «Perception: Proficient», «kind: Actions»), que el statblock lee igual:
	// en minúsculas, como lo compara el formulario (revisión de la 1.6).
	const lowerKnown = (x: unknown, ids: readonly string[]): unknown => (typeof x === "string" && ids.includes(x.toLowerCase()) ? x.toLowerCase() : x);
	for (const key of ["save_proficiencies", "save_expertise"]) if (Array.isArray(draft[key])) draft[key] = (draft[key] as unknown[]).map((x) => lowerKnown(x, ABILITIES));
	for (const key of ["skill_proficiencies", "skills"]) {
		const rec = draft[key];
		if (!isObj(rec)) continue;
		draft[key] = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k.toLowerCase(), key === "skills" ? v : lowerKnown(v, ["proficient", "expertise", "none"])]));
	}
	if (Array.isArray(draft.entries)) for (const e of draft.entries) if (isObj(e) && e.kind !== undefined) e.kind = lowerKnown(e.kind, ENTRY_SECTIONS);
	for (const key of ["speed", "senses", "saves"]) {
		const rec = draft[key];
		if (isObj(rec)) draft[key] = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k.toLowerCase(), v]));
	}
	// Un texto suelto en una lista de objetos pasa a ser uno con ese texto: el formulario solo admite objetos, y se perdía (1.12, punto 48).
	for (const [key, field] of [["entries", "text"], ["spellcasting", "text"], ["classes", "class"]] as const) {
		const list = draft[key];
		if (Array.isArray(list)) draft[key] = (list as unknown[]).map((x): unknown => (typeof x === "string" && x.trim() ? { [field]: x.trim() } : x));
	}
	// Una herramienta escrita como texto pasa a ser una con ese nombre.
	if (Array.isArray(draft.tools)) draft.tools = (draft.tools as unknown[]).map((x): unknown => (typeof x === "string" && x.trim() ? { name: x.trim() } : x));
	if (catalog && Array.isArray(draft.gear)) draft.gear = (draft.gear as unknown[]).map((x): unknown => (typeof x === "string" ? gearMark(x, catalog) : x));
	// Con el catálogo, un arma propia se queda con su nombre (aunque se llame como una integrada oculta).
	const weaponValue = (x: string): string => {
		const hit = catalog ? findWeapon(x, catalog) : null;
		return hit ? (hit.info.custom ? hit.info.name : hit.info.id) : (weaponId(x) ?? x);
	};
	if (Array.isArray(draft.weapon_proficiencies)) draft.weapon_proficiencies = (draft.weapon_proficiencies as unknown[]).map((x): unknown => (typeof x === "string" ? weaponValue(x) : x));
	if (Array.isArray(draft.entries))
		for (const e of draft.entries) {
			if (!isObj(e) || !isObj(e.attack)) continue;
			convertMagic(e.attack);
			const alt = e.attack.to_hit_alt;
			if (!isObj(alt) || alt.value === undefined) continue;
			if (alt.to_hit === undefined) alt.to_hit = alt.value;
			delete alt.value;
		}
	return keys;
}

/**
 * «Mágico» (`magic`) pasa a «Extra» (1.10, paso 11c.3h2; maqueta V2): al del bonificador (`adjust`) y al de cada parte
 * del daño con «+ Caract.» (`bonus`), con los mismos resultados (como lo lee `readAttackRoll`); el del bonificador
 * alternativo, a su «Extra». La maestría de antes (`mastery: true`, la del arma) se quita: ahora se añade en el ataque.
 */
export function convertMagic(attack: Record<string, unknown>): void {
	const n = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\s*-?\d+\s*$/.test(v) ? Number(v) : 0);
	const sum = (o: Record<string, unknown>, key: string, add: number) => {
		const total = n(o[key]) + add;
		if (total) o[key] = total;
		else delete o[key];
	};
	if (typeof attack.mastery === "boolean") delete attack.mastery;
	const alt = attack.to_hit_alt;
	if (isObj(alt) && alt.magic !== undefined) {
		sum(alt, "adjust", n(alt.magic));
		delete alt.magic;
	}
	if (attack.magic === undefined) return;
	const magic = n(attack.magic);
	delete attack.magic;
	if (!magic) return;
	sum(attack, "adjust", magic);
	const options: unknown[] = Array.isArray(attack.damage) ? attack.damage : isObj(attack.damage) ? [attack.damage] : [];
	for (const o of options) {
		const parts: unknown[] = isObj(o) && Array.isArray(o.parts) ? o.parts : [];
		for (const p of parts) if (isObj(p) && p.mod === true) sum(p, "bonus", magic);
	}
}

/** Escribe el borrador en las propiedades de la nota: las de statblock en su orden y, detrás, las demás. */
export async function writeDraft(plugin: StrakesTTRPG, file: TFile, draft: Draft, keys: readonly string[] = STATBLOCK_KEYS): Promise<void> {
	const clean = cleanDraft(draft, keys);
	await plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		const others: [string, unknown][] = Object.entries(fm).filter(([k]) => !keys.includes(k));
		for (const k of Object.keys(fm)) delete fm[k];
		Object.assign(fm, clean);
		for (const [k, v] of others) fm[k] = v;
	});
}

/** Carpeta de las notas nuevas: la de los ajustes («Statblocks»), creada si no existe. */
export async function ensureFolder(plugin: StrakesTTRPG, folder: string): Promise<string> {
	const path = normalizePath(folder.trim() || "/");
	if (path === "/" || path === "") return "";
	if (!(plugin.app.vault.getAbstractFileByPath(path) instanceof TFolder)) await plugin.app.vault.createFolder(path);
	return path;
}

/** Ruta libre para una nota (o un archivo de otra extensión): si ya existe, añade un número («ST-Goblin 2»). Nunca se sobrescribe nada. */
export function freeNotePath(plugin: StrakesTTRPG, folder: string, base: string, ext = "md"): string {
	const clean = base.replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || "Statblock";
	const at = (name: string) => normalizePath(folder ? `${folder}/${name}.${ext}` : `${name}.${ext}`);
	let path = at(clean);
	for (let n = 2; plugin.app.vault.getAbstractFileByPath(path); n++) path = at(`${clean} ${n}`);
	return path;
}

/**
 * Crea una nota de statblock con estos datos y el bloque que la dibuja. `folder` vacío = la carpeta de
 * los ajustes. El nombre de la nota lleva el prefijo y el sufijo de los ajustes.
 */
export async function createStatblockNote(plugin: StrakesTTRPG, name: string, data: Draft, folder?: string): Promise<TFile> {
	const s = plugin.settings;
	// Un PJ (1.10, paso 2): en su carpeta y con su prefijo.
	const pc = data.pc === true;
	const dir = await ensureFolder(plugin, folder ?? (pc ? s.pcFolder : s.statblockFolder));
	const path = freeNotePath(plugin, dir, `${pc ? s.pcPrefix : s.statblockPrefix}${name}${s.statblockSuffix}`);
	const file = await plugin.app.vault.create(path, `\`\`\`${STATBLOCK_BLOCK}\n\`\`\`\n`);
	await writeDraft(plugin, file, { statblock: DEFAULT_SYSTEM, ...data, name });
	collapseProperties(plugin, file, await plugin.app.vault.read(file));
	return file;
}

/**
 * `preset` → `layout` en las propiedades de una nota, en el mismo sitio; si ya hay un `layout` (o `preset` está vacío),
 * solo se quita `preset`. Cambia el objeto (es lo que pide `processFrontMatter`).
 */
export function renamePresetKey(data: Record<string, unknown>): void {
	const keep = data.layout !== undefined;
	const entries = Object.entries(data).flatMap(([k, v]): [string, unknown][] => (k !== "preset" ? [[k, v]] : keep || v === "" || v === null ? [] : [["layout", v]]));
	for (const k of Object.keys(data)) delete data[k];
	for (const [k, v] of entries) data[k] = v;
}

/**
 * 1.6, paso 1: la propiedad `preset` de las notas de statblock pasa a llamarse `layout` (la plantilla). Es una
 * excepción a no migrar, pedida por el desarrollador el 2026-11-29. Al cargar el plugin, en cada nota de statblock
 * con `preset`, su valor pasa a `layout` en el mismo sitio (si la nota no tiene ya un `layout`) y se borra `preset`.
 * Devuelve cuántas notas cambió.
 */
export async function migratePresetProperty(plugin: StrakesTTRPG): Promise<number> {
	let changed = 0;
	for (const file of plugin.app.vault.getMarkdownFiles()) {
		const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!fm || !isStatblock(fm) || !Object.prototype.hasOwnProperty.call(fm, "preset")) continue;
		await plugin.app.fileManager.processFrontMatter(file, renamePresetKey);
		changed++;
	}
	return changed;
}

/**
 * Las propiedades de una nota leídas del archivo, para cuando la caché de Obsidian aún no las tiene (al arrancar);
 * undefined, si no tiene o no se pueden leer.
 */
export async function frontmatterFromDisk(app: App, file: TFile): Promise<Record<string, unknown> | undefined> {
	const text = await app.vault.cachedRead(file);
	const info = getFrontMatterInfo(text);
	if (!info.exists) return undefined;
	try {
		const fm: unknown = parseYaml(info.frontmatter);
		return isObj(fm) ? fm : undefined;
	} catch {
		return undefined;
	}
}

/** Qué se pasa al formato de la 1.10 en las notas de statblock (`migrateNotes`). */
interface NoteMigrations {
	/** Paso 7b: la recuperación de los usos (`migrateRecovery`). */
	recovery: boolean;
	/** Paso 11c.3h: las introducciones de las acciones legendarias y de guarida (`convertLegendary`). */
	intro: boolean;
}

/**
 * Pasa al formato de la 1.10 todas las notas de statblock. Cada parte se hace una sola vez, al arrancar por primera vez la
 * 1.10 o una posterior (`recoveryMigrated` e `introMigrated` en los ajustes); cada nota se escribe una vez, aunque necesite
 * las dos (revisión del 14b, V7).
 * - Recuperación: con usos y sin periodo, el de antes (`day`, `long` en los niveles).
 * - Introducciones: entradas de tipo «Introducción» (con las que tenían 3 usos sin escribirlos), y lo gastado de los usos de
 *   acción legendaria, a su entrada.
 * Las notas que la caché de Obsidian aún no tiene se leen del archivo: como no se vuelve a hacer, se quedarían sin pasar.
 * Devuelve cuántas notas cambió cada parte.
 */
export async function migrateNotes(plugin: StrakesTTRPG, what: NoteMigrations): Promise<{ recovery: number; intro: number }> {
	const { app } = plugin;
	const changed = { recovery: 0, intro: 0 };
	for (const file of app.vault.getMarkdownFiles()) {
		const cache = app.metadataCache.getFileCache(file);
		const fm: unknown = cache ? cache.frontmatter : await frontmatterFromDisk(app, file);
		if (!fm || !isStatblock(fm)) continue;
		const copy = structuredClone(fm) as Record<string, unknown>;
		const recovery = what.recovery && migrateRecovery(copy, true);
		const intro = what.intro && needsLegendaryConversion(copy);
		if (!recovery && !intro) continue;
		let keys = new Map<string, string>();
		await app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
			if (recovery) migrateRecovery(data, true);
			if (intro) keys = convertLegendary(data, true);
		});
		if (keys.size) await renameUsedKeys(app, file, keys);
		if (recovery) changed.recovery++;
		if (intro) changed.intro++;
	}
	return changed;
}

/**
 * 1.6, paso 5: las notas de statblock cuya propiedad `layout` es este nombre de plantilla (sin distinguir mayúsculas,
 * como `templateFor`). Para avisar al eliminarla y para renombrarla en las notas.
 */
export function notesWithLayout(plugin: StrakesTTRPG, name: string, kind: TemplateKind = "statblock"): TFile[] {
	const wanted = name.trim().toLowerCase();
	// Las notas del tipo de la plantilla (1.8, paso 4): una de conjuro solo la usan los conjuros.
	const ofKind = kind === "spell" ? isSpell : isStatblock;
	return plugin.app.vault.getMarkdownFiles().filter((file) => {
		const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!fm || !ofKind(fm)) return false;
		const layout = (fm as Record<string, unknown>).layout;
		return typeof layout === "string" && layout.trim().toLowerCase() === wanted;
	});
}

/**
 * Al renombrar una plantilla (decidido el 2026-12-02): las notas que usaban el nombre anterior pasan a tener el nuevo
 * en `layout`. Devuelve cuántas cambió.
 */
export async function renameLayout(plugin: StrakesTTRPG, oldName: string, newName: string, kind: TemplateKind = "statblock"): Promise<number> {
	const files = notesWithLayout(plugin, oldName, kind);
	for (const file of files)
		await plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			fm.layout = newName;
		});
	return files.length;
}

/** Las propiedades de una nota si son de un tipo (`is`: statblock o conjuro), o null. */
export function frontmatterIf(plugin: StrakesTTRPG, file: TFile | null, is: (fm: unknown) => boolean): Record<string, unknown> | null {
	if (!file || file.extension !== "md") return null;
	const fm: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
	return is(fm) ? (fm as Record<string, unknown>) : null;
}
