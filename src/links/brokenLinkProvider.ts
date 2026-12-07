import { Events, TFile } from "obsidian";
import type StrakesTTRPG from "../main";
import { BrokenTag, brokenTagsOfNote, groupBrokenTags } from "./brokenTags";
import { findCondition } from "./linkResolve";
import { INDEXED_KINDS, TagUse } from "./linkSuggest";
import { existingNames } from "./linkSuggestions";
import type { LinkKind } from "./linkTags";
import { retargetTagsInText } from "./renameTags";
import { rewriteTagsInFiles } from "./tagRenameUpdate";

/**
 * Compatibilidad con el plugin Broken Link Repair (1.9; acordada el 2026-12-07): Strakes TTRPG le entrega las marcas de
 * criaturas, conjuros y condiciones que no llevan a nada, lo que existe de cada tipo, y hace la reparación. Ese plugin las
 * lista con los enlaces rotos de Obsidian, sugiere por parecido y pide reparar; no conoce la sintaxis `{@…}`.
 *
 * Los dos se encuentran con eventos del espacio de trabajo, sin funciones internas de Obsidian: él lanza
 * `broken-link-repair:ready` con su API al cargarse, y responde a `broken-link-repair:request-api` si ya lo estaba. Cada
 * uno funciona sin el otro. Los tipos de aquí repiten su interfaz (versión 1): no comparten código.
 */

const API_READY_EVENT = "broken-link-repair:ready";
const API_REQUEST_EVENT = "broken-link-repair:request-api";

interface ProviderOccurrence {
	sourcePath: string;
	original: string;
	position?: { start: number; end: number; line?: number };
	frontmatterKey?: string;
}

interface ProviderTarget {
	kind: string;
	name: string;
	occurrences: ProviderOccurrence[];
}

interface ProviderCandidate {
	id: string;
	name: string;
	aliases?: string[];
}

interface ProviderRepairRequest {
	kind: string;
	name: string;
	occurrences: ProviderOccurrence[];
	destination: { id?: string; name: string };
	keepText: boolean;
}

interface ProviderRepairResult {
	applied: number;
	skipped: number;
	files: number;
}

interface BrokenLinkProvider {
	id: string;
	name: string;
	kinds: { id: string; label: string; pluralLabel: string }[];
	scan(): Promise<ProviderTarget[]>;
	candidates(kind: string): Promise<ProviderCandidate[]>;
	repair(request: ProviderRepairRequest): Promise<ProviderRepairResult>;
}

interface BrokenLinkRepairApi {
	version: number;
	registerProvider(provider: BrokenLinkProvider): () => void;
}

/** Los tipos, como los nombra Broken Link Repair (su interfaz va solo en inglés). */
const KINDS: BrokenLinkProvider["kinds"] = [
	{ id: "spell", label: "spell", pluralLabel: "spells" },
	{ id: "creature", label: "creature", pluralLabel: "creatures" },
	{ id: "condition", label: "condition", pluralLabel: "conditions" },
];

/** Separa el nombre y el libro en el id de un candidato (dos notas con el mismo nombre). */
const ID_SOURCE = "||";

const isApi = (value: unknown): value is BrokenLinkRepairApi =>
	!!value && typeof value === "object" && typeof (value as BrokenLinkRepairApi).registerProvider === "function" && (value as BrokenLinkRepairApi).version >= 1;

/** Se registra en Broken Link Repair, ahora si ya está cargado o cuando se cargue. Devuelve cómo retirarse. */
export function connectBrokenLinkRepair(plugin: StrakesTTRPG): () => void {
	const provider = brokenLinkProvider(plugin);
	let unregister: (() => void) | null = null;
	const attach = (api: unknown) => {
		if (!isApi(api)) return;
		unregister?.();
		unregister = api.registerProvider(provider);
	};
	const events: Events = plugin.app.workspace;
	plugin.registerEvent(events.on(API_READY_EVENT, attach));
	events.trigger(API_REQUEST_EVENT, attach);
	return () => {
		unregister?.();
		unregister = null;
	};
}

function brokenLinkProvider(plugin: StrakesTTRPG): BrokenLinkProvider {
	const { app } = plugin;
	const isKind = (kind: string): kind is LinkKind => INDEXED_KINDS.includes(kind as LinkKind);

	/** ¿Lleva a algo esa marca? Una búsqueda por nombre y libro distintos. */
	const finder = () => {
		const known = new Map<string, boolean>();
		return (use: TagUse) => {
			const key = `${use.kind}\n${use.name}\n${use.source ?? ""}`;
			let found = known.get(key);
			if (found === undefined) {
				found = use.kind === "spell" ? !!plugin.spells.find(use.name, use.source) : use.kind === "creature" ? !!plugin.creatures.find(use.name, use.source) : !!findCondition(use.name, plugin.settings);
				known.set(key, found);
			}
			return found;
		};
	};

	return {
		id: plugin.manifest.id,
		name: plugin.manifest.name,
		kinds: KINDS,

		async scan() {
			// El índice dice qué notas tienen alguna marca rota: solo esas se leen para saber dónde.
			await plugin.tagIndex.all();
			const found = finder();
			const tags: (BrokenTag & { path: string })[] = [];
			for (const file of app.vault.getMarkdownFiles()) {
				if (plugin.tagIndex.usesOf(file.path).every(found)) continue;
				const text = await app.vault.cachedRead(file);
				const props = app.metadataCache.getFileCache(file)?.frontmatter;
				for (const tag of brokenTagsOfNote(text, props, found)) tags.push({ ...tag, path: file.path });
			}
			return groupBrokenTags(tags).map((group) => ({
				kind: group.kind,
				name: group.name,
				occurrences: group.tags.map((tag) => ({
					sourcePath: tag.path,
					original: tag.raw,
					...(tag.position ? { position: tag.position } : {}),
					...(tag.property ? { frontmatterKey: tag.property } : {}),
				})),
			}));
		},

		candidates(kind) {
			const out = new Map<string, ProviderCandidate>();
			for (const entry of isKind(kind) ? existingNames(plugin, kind) : []) {
				const id = entry.source ? `${entry.write}${ID_SOURCE}${entry.source}` : entry.write;
				if (out.has(id)) continue;
				const aliases = [...new Set([entry.write, ...entry.search])].filter((alias) => alias && alias !== entry.label);
				out.set(id, { id, name: entry.label, ...(aliases.length ? { aliases } : {}) });
			}
			return Promise.resolve([...out.values()]);
		},

		async repair(request) {
			const raws = new Map<string, Set<string>>();
			for (const occurrence of request.occurrences) {
				const set = raws.get(occurrence.sourcePath) ?? new Set<string>();
				raws.set(occurrence.sourcePath, set);
				set.add(occurrence.original);
			}
			// Lo que existe llega con su id (lo que se escribe en la marca y, con dos notas iguales, el libro); lo que aún no, con su nombre.
			const [name, source] = (request.destination.id ?? request.destination.name).split(ID_SOURCE);
			let applied = 0;
			let files = 0;
			for (const [path, set] of raws) {
				const file = app.vault.getAbstractFileByPath(path);
				if (!(file instanceof TFile)) continue;
				const done = await rewriteTagsInFiles(app, [file], (text) => retargetTagsInText(text, { raws: set, name, ...(source ? { source } : {}), keepText: request.keepText }));
				applied += done.links;
				files += done.notes;
			}
			return { applied, skipped: Math.max(0, request.occurrences.length - applied), files };
		},
	};
}
