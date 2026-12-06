import { T, TranslationKey } from "../i18n";

/**
 * El coste de los materiales (1.8; idea del desarrollador del 2026-12-06): se escribe en cualquier moneda y combinación
 * («25 po», «24 pp + 2 pc», «1000po»), se guarda en piezas de cobre y se ve convertido en oro, plata y cobre, de mayor
 * a menor («2 po, 4 pp, 2 pc»), nunca en electro ni en platino (los libros escriben «1000 po», no «100 ppt»).
 *
 * Las abreviaturas siguen el idioma: en español, pc, pp (plata), pe, po y ppt (platino); en inglés, cp, sp, ep, gp y pp
 * (platino). Las del otro idioma también valen si no chocan: «pp» es siempre la del idioma de la interfaz.
 */

/** Lo que vale cada moneda en piezas de cobre. */
const VALUE = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 } as const;
type Coin = keyof typeof VALUE;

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

/**
 * Lee un coste escrito («24 pp + 2 pc», «25 po», «1,5 gp») y lo da en piezas de cobre. Un número sin moneda es oro.
 * Las partes se separan con «+», «,», «y» o «and», o solo con espacios. Vacío o algo que no se entiende: undefined.
 */
export function parseCoins(text: string, lang: string): number | undefined {
	const abbr = abbreviations(lang);
	// La coma entre cifras es decimal («1,5 po»); las demás separan partes.
	const s = text
		.toLowerCase()
		.replace(/(\d),(\d)/g, "$1.$2")
		.replace(/\b(y|and)\b/g, " ")
		.replace(/[+,;]/g, " ")
		.trim();
	if (!s) return undefined;
	const re = /(\d+(?:\.\d+)?)\s*([a-z]*)/gy;
	let total = 0;
	let pos = 0;
	for (;;) {
		while (s[pos] === " ") pos++;
		if (pos >= s.length) break;
		re.lastIndex = pos;
		const m = re.exec(s);
		if (!m || m[0] === "") return undefined;
		const coin: Coin | undefined = m[2] ? abbr[m[2]] : "gp";
		if (!coin) return undefined;
		total += Number(m[1]) * VALUE[coin];
		pos = re.lastIndex;
	}
	return Math.round(total);
}

/**
 * Un coste en piezas de cobre, en oro, plata y cobre de mayor a menor: «2 po, 4 pp, 2 pc». `translate` da el texto de
 * cada moneda (`T` en la interfaz, `TC` en el contenido). Cero o nada: «».
 */
export function formatCoins(copper: number | undefined, translate: (key: TranslationKey) => string = T): string {
	if (!copper || copper <= 0) return "";
	const gp = Math.floor(copper / 100);
	const sp = Math.floor((copper % 100) / 10);
	const cp = copper % 10;
	const parts: string[] = [];
	if (gp) parts.push(`${gp} ${translate("spell.coin.gp")}`);
	if (sp) parts.push(`${sp} ${translate("spell.coin.sp")}`);
	if (cp) parts.push(`${cp} ${translate("spell.coin.cp")}`);
	return parts.join(", ");
}
