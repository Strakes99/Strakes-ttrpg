// 1.9.3: resaltar a mano, entradas plegables, «Lanzamiento de conjuros» sin repetir, el alcance de 5 pies, los Sentidos con
// solo la Percepción pasiva y las sugerencias de `{@Name}`. El dibujo, en jsdom.
import { dom } from "./jsdom-dom";
import { MarkdownRenderer } from "obsidian";
import { setTranslateContent } from "../src/i18n";
import { applyName, tagContext } from "../src/links/linkSuggest";
import { nameTagSuggestions } from "../src/links/linkSuggestions";
import { readStatblock } from "../src/statblock/data";
import { toggleHighlight } from "../src/statblock/highlight";
import { statblockLayout, StatblockLayout } from "../src/statblock/layout";
import { cleanDraft } from "../src/statblock/notes";
import { Block, BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
const lay = (fm: Record<string, unknown>, template: Partial<StatblockTemplate> = {}): StatblockLayout =>
	statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", ...fm }, "X"), { template: { ...BUILTIN_TEMPLATE, ...template }, catalog });

// ---------- Resaltar ----------
{
	/** Resalta lo que va entre «[» y «]»; devuelve el texto, con lo que queda seleccionado entre corchetes. */
	const hl = (s: string) => {
		const a = s.indexOf("[");
		const b = s.indexOf("]") - 1;
		const text = s.replace(/[[\]]/g, "");
		const e = toggleHighlight(text, a, b);
		return e && `${text.slice(0, e.from)}[${e.insert}]${text.slice(e.to)}`;
	};
	t("resaltar: una palabra", hl("un [7 (2d6)] de daño"), "un [==7 (2d6)==] de daño");
	t("resaltar: los espacios de los bordes, fuera", hl("un[ 7 ]de"), "un [==7==] de");
	t("resaltar: sin nada seleccionado", [hl("un [] dado"), hl("un [ ] dado")], [null, null]);
	t("resaltar: quitarlo, con las marcas seleccionadas", hl("un [==7==] de"), "un [7] de");
	t("resaltar: quitarlo, con solo lo de dentro seleccionado", hl("un ==[7]== de"), "un [7] de");
	t("resaltar: entre dos resaltados no se quita nada", hl("==a== [b] ==c=="), "==a== [==b==] ==c==");
	t("resaltar: pegado entre dos resaltados", hl("==a==[b]==c=="), "==a==[==b==]==c==");
	t("resaltar: lo que ya lleva una parte resaltada, entero y sin marcas dentro", hl("[a ==b== c]"), "[==a b c==]");
	t("resaltar: cada línea, sin sus viñetas", hl("[- uno\n- dos\n\ntres]"), "[- ==uno==\n- ==dos==\n\n==tres==]");
	t("resaltar: varias líneas ya resaltadas", hl("[- ==uno==\n- ==dos==]"), "[- uno\n- dos]");
	t("resaltar: desde media línea", hl("un [dos\n1. tres]"), "un [==dos==\n1. ==tres==]");
}

// ---------- Sugerencias del nombre ----------
{
	const names = (q: string) => nameTagSuggestions(q, "el aboleth").map((x) => [x.label, x.detail]);
	const both = [
		["{@Name}", "El aboleth"],
		["{@name}", "el aboleth"],
	];
	t("nombre: tras «{@», las dos marcas", names(""), both);
	t("nombre: al escribirlo, con mayúscula o sin ella", [names("na"), names("Na")], [both, both]);
	t("nombre: con otra cosa, ninguna", names("sp"), []);
	const e = applyName("{@n}", 3, tagContext("{@n}", 3)!, "name");
	t("nombre: elegida, la marca queda cerrada", ["{@n}".slice(0, e.from) + e.text + "{@n}".slice(e.to), e.cursor], ["{@name}", 7]);
}

// ---------- Alcance de 5 pies ----------
{
	const phrase = (attack: Record<string, unknown>, template: Partial<StatblockTemplate> = { hideMeleeReach: true }) =>
		lay({ entries: [{ kind: "actions", name: "A", attack: { to_hit: 2, damage: [], ...attack } }] }, template).sections[0].entries[0].body.replace(/<[^>]+>/g, "");
	t("alcance 5: oculto en cuerpo a cuerpo", phrase({ kind: "melee", range: "5" }), "*Tirada de ataque cuerpo a cuerpo:* +2.");
	t("alcance 5: sin la opción, sale", phrase({ kind: "melee", range: "5" }, {}), "*Tirada de ataque cuerpo a cuerpo:* +2, alcance 5 pies.");
	t("alcance 5: con metros, también oculto", phrase({ kind: "melee", range: "5" }, { hideMeleeReach: true, alsoUnits: ["meters"] }), "*Tirada de ataque cuerpo a cuerpo:* +2.");
	t("alcance 10: sale", phrase({ kind: "melee", range: "10" }), "*Tirada de ataque cuerpo a cuerpo:* +2, alcance 10 pies.");
	t("alcance 5: los objetivos se quedan", phrase({ kind: "melee", range: "5", targets: { count: 2, what: "target" } }), "*Tirada de ataque cuerpo a cuerpo:* +2, dos objetivos.");
	t("alcance 5: en «cuerpo a cuerpo o a distancia» se queda", phrase({ kind: "both", range: "5, 20/60" }).includes("alcance 5 pies"), true);
	t("alcance 5: a distancia se queda", phrase({ kind: "ranged", range: "5" }).includes("5 pies"), true);
	t("alcance 5: la opción se lee de los ajustes", [true, "sí", undefined].map((v) => normalizeTemplate({ name: "T", blocks: [], hideMeleeReach: v }, "x")?.hideMeleeReach), [true, undefined, undefined]);
}

// ---------- Texto antes de la salvación de un ataque ----------
t(
	"salvación de un ataque: su texto, delante",
	lay({ entries: [{ kind: "actions", name: "Pico", attack: { kind: "melee", to_hit: 5, range: "5", damage: [], save: { before: "Si es un humanoide:", ability: "con", dc: 10 } } }] })
		.sections[0].entries[0].body.replace(/<[^>]+>/g, "")
		.includes("*Impacto:* Si es un humanoide: *Tirada de salvación de Constitución:*"),
	true,
);

// ---------- Sentidos ----------
{
	const senses = (fm: Record<string, unknown>, opts: Record<string, unknown>) =>
		lay({ wis: 10, ...fm }, { blocks: [{ type: "property", field: "senses", ...opts }] }).values.senses?.value;
	t("sentidos: solo la Percepción pasiva, vacío con la opción", [senses({}, {}), senses({}, { passiveEmpty: true })], ["Percepción pasiva 10", undefined]);
	t("sentidos: con «Ocultar si está vacío» desactivado, «—»", senses({}, { passiveEmpty: true, hideEmpty: false }), "—");
	t("sentidos: con otro sentido, como siempre", senses({ senses: { darkvision: 60 } }, { passiveEmpty: true })?.includes("Percepción pasiva 10"), true);
	t("sentidos: la opción se lee de los ajustes", normalizeTemplate({ name: "T", blocks: [{ type: "property", field: "senses", passiveEmpty: true }] }, "x")?.blocks[0], { type: "property", field: "senses", passiveEmpty: true });
}

// ---------- Entradas plegables: los datos ----------
{
	const read = (v: unknown) => readStatblock({ statblock: "dnd5e-2024", entries: [{ name: "A", text: "x", collapsible: v }] }, "X").entries[0].collapsible;
	t("plegable: cerrada, abierta o ninguna", [read("closed"), read("open"), read("nada"), read(undefined)], ["closed", "open", undefined, undefined]);
	t("plegable: se guarda con la entrada", (cleanDraft({ statblock: "dnd5e-2024", entries: [{ name: "A", collapsible: "closed" }] }).entries as unknown[])[0], { name: "A", collapsible: "closed" });
	t("plegable: sin nombre, no", lay({ entries: [{ kind: "traits", text: "x", collapsible: "closed" }] }).sections[0].entries[0].collapsible, undefined);
}

// ---------- El dibujo ----------
// Un Markdown con lo que hace falta: «***nombre***» y «==resaltado==».
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	const p = el.appendChild(dom.window.document.createElement("p"));
	const html = text.replace(/\*\*\*(.+?)\*\*\*/g, "<em><strong>$1</strong></em>").replace(/==(.+?)==/g, "<mark>$1</mark>");
	p.append(...Array.from(new dom.window.DOMParser().parseFromString(html, "text/html").body.childNodes));
	return Promise.resolve();
};

let notes = 0;
async function draw(fm: Record<string, unknown>, template: Partial<StatblockTemplate> = {}, path = `nota-${notes++}.md`): Promise<HTMLElement> {
	const parent = dom.window.document.createElement("div");
	await renderStatblock({} as never, parent, lay(fm, template), path, {} as never, 1);
	return parent.querySelector(".strakes-statblock") as HTMLElement;
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;

void (async () => {
	// Resaltado.
	const marked = await draw({ entries: [{ kind: "traits", name: "A", text: "recibe ==7 (2d6)== de daño" }] });
	t("resaltado: con el estilo de los ataques, sin <mark>", [text(marked.querySelector(".strakes-stat-hl")), marked.querySelectorAll("mark").length], ["7 (2d6)", 0]);

	// Plegables.
	const breath = { kind: "actions", name: "Aliento", text: "Fuego.", recharge: 5 };
	const closed = await draw({ entries: [{ ...breath, collapsible: "closed" }] });
	const details = closed.querySelector("details") as HTMLDetailsElement;
	t("plegable: cerrada, con el nombre y la recarga en el título y el texto dentro", [details.open, text(details.querySelector("summary")), text(details.querySelector(":scope > div"))], [false, "Aliento (Recarga 5–6)", "Fuego."]);
	t("plegable: sus casillas, en el título", closed.querySelectorAll("summary input").length, 1);
	t("plegable: el nombre, con su estilo", text(closed.querySelector("summary .strakes-stat-entry-name")), "Aliento (Recarga 5–6)");
	t("plegable: sin ello, como siempre", (await draw({ entries: [breath] })).querySelector("details"), null);
	t("plegable: abierta", (await draw({ entries: [{ ...breath, collapsible: "open" }] })).querySelector("details")?.open, true);
	// Se recuerda al volver a dibujarla, en esa nota; al cambiar cómo empieza, no.
	const fm = { entries: [{ ...breath, collapsible: "closed" }] };
	(await draw(fm, {}, "a.md")).querySelector("summary")?.dispatchEvent(new dom.window.Event("click"));
	const again = async (f: Record<string, unknown>, path: string) => (await draw(f, {}, path)).querySelector("details")?.open;
	t("plegable: recuerda que se abrió, solo en su nota", [await again(fm, "a.md"), await again(fm, "b.md")], [true, false]);
	// En tarjeta.
	const cards: Block[] = [{ type: "section", field: "actions", cards: true }];
	const card = (await draw({ entries: [{ ...breath, collapsible: "closed" }] }, { blocks: cards })).querySelector("details.strakes-stat-card");
	t("plegable: en tarjeta, con su título", [text(card?.querySelector("summary.strakes-stat-card-title")), card?.querySelectorAll("details").length, text(card?.querySelector(".strakes-stat-entry"))], ["Aliento (Recarga 5–6)", 0, "Fuego."]);

	// Lanzamiento de conjuros.
	const spells = (block: Record<string, unknown>, section: Record<string, unknown> = {}) =>
		draw({ spellcasting: [{ levels: [{ level: 0, spells: ["Luz"] }], ...block }] }, { blocks: [{ type: "section", field: "spellcasting", ...section }] });
	const all = async (...a: Parameters<typeof spells>) => text(await spells(...a));
	t("conjuros: sin repetir el nombre bajo el título de la sección", await all({ text: "Es un druida." }), "Lanzamiento de ConjurosEs un druida.Trucos: Luz");
	t("conjuros: sin texto, ni una línea vacía", [await all({}), (await spells({})).querySelectorAll("p").length], ["Lanzamiento de ConjurosTrucos: Luz", 0]);
	t("conjuros: con nombre propio, sale", await all({ name: "Magia innata" }), "Lanzamiento de ConjurosMagia innata:Trucos: Luz");
	t("conjuros: con usos, sale el de siempre", (await all({ uses: 3, recovery: ["day"] }))?.startsWith("Lanzamiento de ConjurosLanzamiento de conjuros (3/día)"), true);
	t("conjuros: sin el título de la sección, sale", await all({}, { showTitle: false }), "Lanzamiento de conjuros:Trucos: Luz");
	// Plegable.
	const folded = (await spells({ text: "Es un druida.", footer: "Fin.", collapsible: "closed" })).querySelector("details");
	t("conjuros: plegable, con el nombre (aunque se repita) y todo dentro", [folded?.open, text(folded?.querySelector("summary")), text(folded)], [false, "Lanzamiento de conjuros", "Lanzamiento de conjurosEs un druida.Trucos: LuzFin."]);
	t("conjuros: plegable y abierto, con su nombre", [(await spells({ name: "Magia innata", collapsible: "open" })).querySelector("details")?.open, text((await spells({ name: "Magia innata", collapsible: "open" })).querySelector("summary"))], [true, "Magia innata"]);
	t("conjuros: plegable, también en tarjeta", (await spells({ collapsible: "closed" }, { cards: true })).querySelectorAll("details.strakes-stat-card summary").length, 1);
	t("conjuros: en tarjeta, tampoco se repite", await all({}, { cards: true }), "Lanzamiento de ConjurosTrucos: Luz");
})();
