import { T, TranslationKey } from "../i18n";

/**
 * El coste de los materiales (1.8; idea del desarrollador del 2026-12-06): se escribe en cualquier moneda y combinación
 * («25 po», «24 pp + 2 pc», «1000po») y se guarda con sus monedas, no en cobre (pedido del desarrollador en el paso 8:
 * el número en cobre era lioso al editar la nota): `cost: 24 sp 2 cp`, con las abreviaturas en inglés, como los demás
 * valores de la nota (así «pp» no cambia de moneda con el idioma). Se ve como se escribió («24 pp, 2 pc») o, con la
 * opción «Convertir el coste» de la plantilla, en oro, plata y cobre de mayor a menor («2 po, 4 pp, 2 pc»), nunca en
 * electro ni en platino (los libros escriben «1000 po», no «100 ppt»).
 *
 * Las abreviaturas siguen el idioma: en español, pc, pp (plata), pe, po y ppt (platino); en inglés, cp, sp, ep, gp y pp
 * (platino). Las del otro idioma también valen si no chocan: «pp» es siempre la del idioma de la interfaz.
 */

/** Lo que vale cada moneda en piezas de cobre. */
const VALUE = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 } as const;
export type Coin = keyof typeof VALUE;
/** De mayor a menor. */
const COINS: Coin[] = ["pp", "gp", "ep", "sp", "cp"];

/** Una parte de un coste: «24 sp». */
export interface CoinAmount {
	amount: number;
	coin: Coin;
}

/** Las abreviaturas de cada idioma, a su moneda. */
const ABBREVIATIONS: Record<string, Record<string, Coin>> = {
	es: { pc: "cp", pp: "sp", pe: "ep", po: "gp", ppt: "pp" },
	en: { cp: "cp", sp: "sp", ep: "ep", gp: "gp", pp: "pp" },
};

/** Las abreviaturas que valen en `lang`: las suyas y, sin chocar con ellas, las del otro idioma. */
function abbreviations(lang: string): Record<string, Coin> {
	const own = ABBREVIATIONS[lang] ?? ABBREVIATIONS.en;
	const other = lang === "es" ? ABBREVIATIONS.en : ABBREVIATIONS.es;
	return { ...other, ...own };
}

/** `copper` piezas de cobre en las monedas de `coins` (de mayor a menor), lo más grandes que se pueda. */
function split(copper: number, coins: Coin[]): CoinAmount[] {
	const out: CoinAmount[] = [];
	let left = Math.round(copper);
	for (const coin of coins) {
		const n = Math.floor(left / VALUE[coin]);
		if (n > 0) out.push({ amount: n, coin });
		left -= n * VALUE[coin];
	}
	return out;
}

/**
 * Lee un coste escrito («24 pp + 2 pc», «25 po», «1,5 gp», «1,000 gp») en sus monedas, de mayor a menor y sin repetir
 * ninguna. Un número sin moneda es oro. Las partes se separan con «+», «,», «y» o «and», o solo con espacios. Una
 * parte con decimales pasa lo de detrás de la coma a monedas menores, sin electro («1,5 po» → 1 po y 5 pp). Vacío o algo
 * que no se entiende: undefined; todo a cero, una lista vacía.
 */
export function readCoins(text: string, lang: string): CoinAmount[] | undefined {
	const abbr = abbreviations(lang);
	// Miles (revisión del paso 8: antes «1,000 gp» era 1 po): un número que no empieza por 0, de una a tres cifras, con
	// grupos de tres tras un punto, una coma o un espacio («1,000 gp» del libro, «1.000 po», «10 000 po»; «12,345.5» es
	// 12345,5). Si no, la coma entre cifras es decimal («1,5 po», «0,500 po»); las demás separan partes.
	const s = text
		.toLowerCase()
		.replace(/(?<![\d.,])[1-9]\d{0,2}(?:[., ]\d{3})+(?!\d)/g, (n) => n.replace(/[., ]/g, ""))
		.replace(/(\d),(\d)/g, "$1.$2")
		.replace(/\b(y|and)\b/g, " ")
		.replace(/[+,;]/g, " ")
		.trim();
	if (!s) return undefined;
	const re = /(\d+(?:\.\d+)?)\s*([a-z]*)/gy;
	const total = new Map<Coin, number>();
	const add = (coin: Coin, n: number) => total.set(coin, (total.get(coin) ?? 0) + n);
	let pos = 0;
	for (;;) {
		while (s[pos] === " ") pos++;
		if (pos >= s.length) break;
		re.lastIndex = pos;
		const m = re.exec(s);
		if (!m || m[0] === "") return undefined;
		const coin: Coin | undefined = m[2] ? abbr[m[2]] : "gp";
		if (!coin) return undefined;
		const n = Number(m[1]);
		const whole = Math.floor(n);
		// Tan grande que no se guardaría como número («1e+23 gp»; segunda revisión del paso 8).
		if (!Number.isSafeInteger(whole)) return undefined;
		add(coin, whole);
		const below = COINS.filter((c) => VALUE[c] < VALUE[coin] && c !== "ep");
		for (const p of split((n - whole) * VALUE[coin], below)) add(p.coin, p.amount);
		pos = re.lastIndex;
	}
	return COINS.filter((c) => (total.get(c) ?? 0) > 0).map((coin) => ({ amount: total.get(coin) ?? 0, coin }));
}

/** Lo que vale un coste en piezas de cobre. */
export function coinsValue(parts: CoinAmount[]): number {
	return parts.reduce((sum, p) => sum + p.amount * VALUE[p.coin], 0);
}

/** Lee un coste escrito y lo da en piezas de cobre (`readCoins`). Vacío o algo que no se entiende: undefined. */
export function parseCoins(text: string, lang: string): number | undefined {
	const parts = readCoins(text, lang);
	return parts && coinsValue(parts);
}

/** Un coste como se guarda en la nota: «24 sp 2 cp» (abreviaturas en inglés). Sin partes: «». */
export function storedCoins(parts: CoinAmount[]): string {
	return parts.map((p) => `${p.amount} ${p.coin}`).join(" ");
}

/** Un coste en piezas de cobre (el del JSON importado) en oro, plata y cobre: 2550 → 25 gp y 5 sp. */
export function copperToCoins(copper: number): CoinAmount[] {
	return copper > 0 ? split(copper, ["gp", "sp", "cp"]) : [];
}

/**
 * Un coste con sus monedas, como se escribió: «24 pp, 2 pc». `translate` da el texto de cada moneda (`T` en la
 * interfaz, `TC` en el contenido). Sin partes: «».
 */
export function coinsText(parts: CoinAmount[], translate: (key: TranslationKey) => string = T): string {
	return parts.map((p) => `${p.amount} ${translate(`spell.coin.${p.coin}`)}`).join(", ");
}

/**
 * Un coste en piezas de cobre, en oro, plata y cobre de mayor a menor: «2 po, 4 pp, 2 pc» (la opción «Convertir el
 * coste» de la plantilla). Cero o nada: «».
 */
export function formatCoins(copper: number | undefined, translate: (key: TranslationKey) => string = T): string {
	return copper && copper > 0 ? coinsText(copperToCoins(copper), translate) : "";
}
