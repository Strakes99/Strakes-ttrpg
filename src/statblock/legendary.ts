/**
 * Las introducciones de sección (1.10, paso 11c.3h; maqueta de formularios V2, «Introducción»). Antes, las acciones
 * legendarias tenían sus usos y su introducción en propiedades propias (`legendary_uses`, `legendary_uses_lair`,
 * `legendary_header`) y las de guarida, la suya (`lair_actions_header`); ahora son entradas de tipo «Introducción»
 * (`intro: true`) de su sección, con su fila de usos como las demás.
 *
 * `convertLegendary` pasa una nota de antes al formato nuevo: al abrirla en el formulario (`convertDraft`), al importar y,
 * una vez, en toda la bóveda al arrancar (`migrateIntroNotes`, `main.ts`). Con acciones legendarias y sin usos escritos,
 * los de siempre (3): sin una introducción, la sección ya no tiene usos por defecto.
 */

/** Los usos de acción legendaria que se ponían si no había ninguno escrito (lo de los Manuales). */
export const DEFAULT_LEGENDARY_USES = 3;

/** Las propiedades de antes. */
export const LEGACY_INTRO_KEYS = ["legendary_uses", "legendary_uses_lair", "legendary_header", "lair_actions_header"] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const count = (v: unknown): number | undefined => {
	const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : undefined;
	return n !== undefined && n > 0 ? Math.round(n) : undefined;
};

/**
 * Las introducciones de antes, como entradas de tipo «Introducción» al final de `entries` (al final, para que lo gastado
 * de las demás no se mueva). Si la sección ya tiene una, no se añade otra. Quita las propiedades de antes. Devuelve las
 * claves de lo gastado que cambian (`legendary` → la de la entrada nueva; ver `uses.ts`, `renameKeys`).
 *
 * `all`: también las notas con acciones legendarias y sin ninguna propiedad de antes (tenían 3 usos sin escribirlos); así
 * se pasan la bóveda y lo importado. Al abrir una nota en el formulario, no: si se quitó la introducción a mano, no vuelve.
 * `before`: delante de la primera entrada de su sección (lo importado, que aún no tiene nada gastado).
 */
export function convertLegendary(data: Obj, all = false, before = false): Map<string, string> {
	const keys = new Map<string, string>();
	const legacy = LEGACY_INTRO_KEYS.some((k) => data[k] !== undefined);
	const raw: unknown[] = Array.isArray(data.entries) ? data.entries : isObj(data.entries) ? [data.entries] : [];
	const entries = raw.filter(isObj);
	const hasIntro = (kind: string) => entries.some((e) => e.intro === true && e.kind === kind);
	const oldList = (k: string) => (Array.isArray(data[k]) ? (data[k] as unknown[]).length > 0 : isObj(data[k]));
	const legendary = entries.some((e) => e.kind === "legendary_actions" && e.intro !== true) || oldList("legendary_actions");
	if (!legacy && !(all && legendary)) return keys;
	const list: unknown[] = Array.isArray(data.entries) ? data.entries : isObj(data.entries) ? [data.entries] : [];
	const add = (intro: Obj): number => {
		const at = before ? list.findIndex((e) => isObj(e) && e.kind === intro.kind) : -1;
		if (at < 0) return list.push(intro) - 1;
		list.splice(at, 0, intro);
		return at;
	};
	if ((legendary || count(data.legendary_uses) !== undefined || count(data.legendary_uses_lair) !== undefined || text(data.legendary_header)) && !hasIntro("legendary_actions")) {
		const intro: Obj = { kind: "legendary_actions", intro: true, uses: count(data.legendary_uses) ?? DEFAULT_LEGENDARY_USES };
		const lair = count(data.legendary_uses_lair);
		if (lair !== undefined) intro.uses_lair = lair;
		const header = text(data.legendary_header);
		if (header) intro.text = header;
		keys.set("legendary", `entries.${add(intro)}`);
	}
	const lairHeader = text(data.lair_actions_header);
	if (lairHeader && !hasIntro("lair_actions")) add({ kind: "lair_actions", intro: true, text: lairHeader });
	if (list.length) data.entries = list;
	for (const k of LEGACY_INTRO_KEYS) delete data[k];
	return keys;
}

/** ¿Cambiaría algo `convertLegendary`? (sin tocar la nota). */
export function needsLegendaryConversion(data: Obj): boolean {
	const copy = structuredClone(data);
	const before = JSON.stringify(copy);
	convertLegendary(copy, true);
	return JSON.stringify(copy) !== before;
}
