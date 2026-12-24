// 1.10, paso 11c.3h2: Ataque y Salvación de la maqueta de formularios V2 («Extra» en lugar de «Mágico», «Y además»,
// «Salvación o prueba» sin límite), la maestría de cada ataque con «Preparada» y las «Notas» de la tabla de armas.
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent, TC } from "../src/i18n";
import { attackBonus, attackMarkdown, checksText, PhraseContext, saveMarkdown } from "../src/statblock/attacks";
import { readAttackRoll, readSaveRoll, readStatblock } from "../src/statblock/data";
import { statblockLayout } from "../src/statblock/layout";
import { convertMagic } from "../src/statblock/notes";
import { setMark } from "../src/statblock/prepare";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { fillAttackFrom, WEAPONS } from "../src/statblock/weapons";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
// El Markdown, con la cursiva y la negrita (lo mínimo para encontrar «*Maestría:*»).
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	const p = dom.window.document.createElement("p");
	p.innerHTML = text.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
	el.appendChild(p);
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };

/** Como el del statblock: Fue 16, Des 14, Sab 12, competencia +2; lo resaltado, entre corchetes. */
function ctx(lang: "en" | "es", classic = false): PhraseContext {
	setLocale(lang);
	setTranslateContent(true);
	const unit = lang === "en" ? "ft." : "pies";
	return {
		scores: { str: 16, dex: 14, wis: 12 },
		pb: 2,
		t: TC,
		distance: (feet, long) => (long !== undefined ? `${feet}/${long} ${unit}` : `${feet} ${unit}`),
		areaSize: (feet) => TC("sbAttack.areaSize", { n: feet }),
		hl: (s) => `[${s}]`,
		classic,
	};
}
const atk = (v: Record<string, unknown>) => readAttackRoll(v)!;
const sv = (v: Record<string, unknown>) => readSaveRoll(v)!;
const sword = { kind: "melee", ability: "str", range: "5", damage: [{ parts: [{ dice: "1d8", mod: true, type: "slashing" }] }] };

// ---------- «Mágico» se lee como «Extra» ----------
{
	const c = ctx("en");
	const old = atk({ ...sword, magic: 1 });
	const now = atk({ ...sword, adjust: 1, damage: [{ parts: [{ dice: "1d8", mod: true, bonus: 1, type: "slashing" }] }] });
	t("mágico: en el «Extra» del bonificador y de las partes con «+ Caract.»", [old.adjust, old.damage[0].parts[0].bonus], [1, 1]);
	t("mágico: los mismos resultados", [attackBonus(old, c), attackMarkdown(old, c)], [attackBonus(now, c), attackMarkdown(now, c)]);
	t("mágico: se suma al extra escrito; una parte sin «+ Caract.», no", atk({ ...sword, magic: 2, adjust: 1, damage: [{ parts: [{ dice: "1d8", mod: true }, { dice: "1d6" }] }] }).damage[0].parts.map((p) => p.bonus), [2, undefined]);
	t("mágico del bonificador alternativo: a su extra", atk({ ...sword, to_hit_alt: { text: "x", magic: 1, adjust: 1 } }).to_hit_alt?.adjust, 2);
	const draft: Record<string, unknown> = { ...sword, magic: 1, mastery: true, to_hit_alt: { text: "x", magic: 1 }, damage: [{ parts: [{ dice: "1d8", mod: true, bonus: 1 }, { dice: "1d6" }] }] };
	convertMagic(draft);
	t("al abrir en el formulario: a «Extra», y la maestría de antes se quita", draft, {
		kind: "melee",
		ability: "str",
		range: "5",
		damage: [{ parts: [{ dice: "1d8", mod: true, bonus: 2 }, { dice: "1d6" }] }],
		to_hit_alt: { text: "x", adjust: 1 },
		adjust: 1,
	});
}

// ---------- «Y además» ----------
{
	t("en: «Y además» sigue la frase del daño", attackMarkdown(atk({ ...sword, and: ", and the target has the Prone condition" }), ctx("en")), "*Melee Attack Roll:* [+5], reach 5 ft. *Hit:* [7 (1d8 + 3) Slashing damage], and the target has the Prone condition.");
	t("es: con espacio si no empieza por coma", attackMarkdown(atk({ ...sword, and: "y queda Derribado" }), ctx("es")), "*Tirada de ataque cuerpo a cuerpo:* [+5], alcance 5 pies. *Impacto:* [7 (1d8 + 3) de daño cortante] y queda Derribado.");
	t("en: en mayúscula, otra frase", attackMarkdown(atk({ ...sword, and: "The target is pushed." }), ctx("en")).endsWith("Slashing damage]. The target is pushed."), true);
	t("2014: también", attackMarkdown(atk({ ...sword, and: ", and the target is grappled" }), ctx("en", true)).endsWith("slashing damage], and the target is grappled."), true);
}

// ---------- Salvación o prueba ----------
{
	const en = ctx("en");
	const head = (ability: unknown, c = en) => saveMarkdown(sv({ ability, dc: 14 }), c);
	t("en: una salvación", head("dex"), "*[Dexterity] Saving Throw:* [DC 14].");
	t("en: tres, con comas y «or»", head(["dex", "str", "con"]), "*[Dexterity], [Strength] or [Constitution] Saving Throw:* [DC 14].");
	t("en: una prueba, con su característica", head("history"), "*[Intelligence (History)] Check:* [DC 14].");
	t("en: salvación y prueba", head(["str", "athletics"]), "*[Strength] Saving Throw or [Strength (Athletics)] Check:* [DC 14].");
	t("en: otro texto, tal cual", head("Wisdom (Insight) or Charisma check"), "*Wisdom (Insight) or Charisma check:* [DC 14].");
	const es = ctx("es");
	t("es: una salvación", head("dex", es), "*Tirada de salvación de [Destreza]:* [CD 14].");
	t("es: dos", head(["dex", "str"], es), "*Tirada de salvación de [Destreza] o [Fuerza]:* [CD 14].");
	t("es: una prueba", head("history", es), "*Prueba de [Inteligencia (Historia)]:* [CD 14].");
	t("es: salvación y prueba, la segunda en minúscula", head(["str", "athletics"], es), "*Tirada de salvación de [Fuerza] o prueba de [Fuerza (Atletismo)]:* [CD 14].");
	t("checksText: las salvaciones juntas aunque vayan separadas", checksText(["dex", "athletics", "str"], es, false), "Tirada de salvación de [Destreza] o [Fuerza] o prueba de [Fuerza (Atletismo)]");
	const classic = ctx("en", true);
	t("2014: solo salvaciones, como siempre (resaltada la CD con la característica)", saveMarkdown(sv({ ability: "dex", dc: 13, targets: { count: 1 } }), classic), "A creature must make a [DC 13 Dexterity] saving throw.");
	t("2014: una prueba", saveMarkdown(sv({ ability: "athletics", dc: 13, targets: { count: 1 } }), classic), "A creature must make a [DC 13 Strength (Athletics) check].");
	const classicEs = ctx("es", true);
	t("2014, es: solo salvaciones, como siempre", saveMarkdown(sv({ ability: "dex", dc: 13, targets: { count: 1 } }), classicEs), "Una criatura debe realizar una tirada de salvación de [Destreza CD 13].");
	t("2014, es: una prueba", saveMarkdown(sv({ ability: "athletics", dc: 13, targets: { count: 1 } }), classicEs), "Una criatura debe realizar una [prueba de Fuerza (Atletismo) CD 13].");
}

// ---------- Tabla de armas: «Notas» ----------
setLocale("es");
const scores = { str: 16, dex: 14 };
const weapon = (id: string, extra: Record<string, unknown> = {}) => {
	const a: Record<string, unknown> = {};
	fillAttackFrom(a, WEAPONS[id], scores, true);
	return { ...a, ...extra };
};
const tableOf = (entries: unknown[], fm: Record<string, unknown> = {}, block: Record<string, unknown> = {}, template: Partial<StatblockTemplate> = {}) =>
	statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", str: 16, dex: 14, pb: 2, entries, ...fm }, "X"), {
		template: { ...BUILTIN_TEMPLATE, ...template, blocks: [{ type: "weaponTable", ...block }] as StatblockTemplate["blocks"] },
		catalog,
	});
{
	const longsword = {
		name: "{@weapon Espada Larga}",
		kind: "actions",
		text: "Detrás.",
		attack: weapon("longsword", {
			before: "Con la espada:",
			to_hit_alt: { ability: "dex", text: "con destreza" },
			targets: { count: 2 },
			save: { ability: "str", dc: 13 },
			and: "y lo derriba",
		}),
	};
	const rows = tableOf([longsword]).weaponTable ?? [];
	t("notas: cada dato con su clave, en su orden", rows[0].notes.map((n) => n.key), ["before", "altBonus", "distance", "targets", "save", "and", "properties", "text"]);
	t("notas: los textos", rows[0].notes.map((n) => n.text), [
		"Con la espada:",
		"o +4 con destreza",
		"alcance 5 pies",
		"dos criaturas",
		"CD 13 Fuerza",
		"y lo derriba",
		"{@property versatile|Versátil} (1d10)",
		"Detrás.",
	]);
	t("notas: el alcance de 5 pies, no, si la plantilla lo oculta", tableOf([longsword], {}, {}, { hideMeleeReach: true }).weaponTable?.[0].notes.some((n) => n.key === "distance"), false);
	t("notas: una propiedad que da la distancia (arrojadiza), sin alcance ni rango", tableOf([{ name: "{@weapon Lanza}", kind: "actions", attack: weapon("spear") }]).weaponTable?.[0].notes.map((n) => n.key), ["properties"]);
	t("notas: un objetivo, no; la salvación con varias, con «o»", tableOf([{ name: "Garra", kind: "actions", attack: { ...sword, weapon_table: true, targets: { count: 1 }, save: { ability: ["dex", "athletics"], dc: 12 } } }]).weaponTable?.[0].notes.map((n) => n.text), ["alcance 5 pies", "CD 12 Destreza o Atletismo"]);
	t("plantilla: «hideNotes» ya no se lee (desde el 11c.7a, `notes`)", normalizeTemplate({ ...BUILTIN_TEMPLATE, blocks: [{ type: "weaponTable", hideNotes: ["text"] }] }).blocks[0], { type: "weaponTable" });
}

// ---------- Maestría ----------
{
	const spear = (extra: Record<string, unknown>) => ({ name: "{@weapon Lanza}", kind: "actions", attack: weapon("spear", extra) });
	const pcRows = tableOf([spear({ mastery: ["sap", "Mía"], mastery_ready: true })], { pc: true }).weaponTable ?? [];
	t("tabla: las del ataque, con su enlace; en un PJ, preparada", pcRows[0].mastery, { link: "{@mastery sap|Debilitar}, Mía", on: true, ref: { kind: "mastery", list: "entries", entry: 0 } });
	t("tabla: sin «Preparada», ○", tableOf([spear({ mastery: ["sap"] })], { pc: true }).weaponTable?.[0].mastery?.on, false);
	t("tabla: en una criatura, sin símbolo", tableOf([spear({ mastery: ["sap"], mastery_ready: true })]).weaponTable?.[0].mastery?.on, undefined);
	t("leer: «Preparada» solo con maestría", [atk({ mastery: ["sap"], mastery_ready: true }).mastery_ready, atk({ mastery_ready: true }).mastery_ready], [true, undefined]);
	const fm = { entries: [{ name: "A", attack: { kind: "melee", mastery: ["sap"] } }] };
	t("hoja: preparar y quitar, en la nota", [setMark(fm, { kind: "mastery", list: "entries", entry: 0 }, true), { ...fm.entries[0].attack }, setMark(fm, { kind: "mastery", list: "entries", entry: 0 }, false), fm.entries[0].attack], [
		true,
		{ kind: "melee", mastery: ["sap"], mastery_ready: true },
		true,
		{ kind: "melee", mastery: ["sap"] },
	]);

	// En la entrada: «*Maestría:* ● Debilitar», con el símbolo en un PJ.
	const draw = async (fm: Record<string, unknown>) => {
		const el = dom.window.document.createElement("div");
		const layout = statblockLayout(readStatblock({ statblock: "dnd5e-2024", name: "X", str: 16, entries: [{ name: "Mordisco", kind: "actions", attack: { ...sword, mastery: ["sap"] } }], ...fm }, "X"), { template: BUILTIN_TEMPLATE, catalog });
		await renderStatblock({} as never, el, layout, "x.md", {} as never, 1);
		return el;
	};
	void (async () => {
		const pc = await draw({ pc: true });
		const sym = pc.querySelector(".strakes-stat-entry .strakes-stat-mark-symbol");
		t("entrada de un PJ: ○ tras «Maestría:»", [sym?.textContent, sym?.previousSibling?.textContent, sym?.previousSibling?.previousSibling?.textContent], ["○", " ", "Maestría:"]);
		const creature = await draw({});
		t("entrada de una criatura: sin símbolo", creature.querySelector(".strakes-stat-entry .strakes-stat-mark-symbol"), null);
	})();
}

// ---------- Área «Especial» (pedido al probarlo) ----------
{
	const special = (text?: string) => sv({ ability: "dex", dc: 14, targets: { area: { shape: "special", size: 20, ...(text ? { text } : {}) } } });
	t("especial: se lee solo con su texto", special("un radio de 10 pies").targets?.area, { shape: "special", text: "un radio de 10 pies" });
	t("especial, es: lo escrito, resaltado", saveMarkdown(special("un radio de 10 pies alrededor"), ctx("es")).includes("cada criatura en [un radio de 10 pies alrededor]"), true);
	// K1 de la revisión final del 11c: antes, sin área.
	// El inglés, antes: `ctx` cambia el idioma del contenido, y lo de arriba que se dibuja después lo espera en español.
	t("especial sin texto, en: «in a special area»", saveMarkdown(special(), ctx("en")).includes(" in a [special area]"), true);
	t("especial sin texto: «en un área especial»", saveMarkdown(special(), ctx("es")).includes("cada criatura en un [área especial]"), true);
}
