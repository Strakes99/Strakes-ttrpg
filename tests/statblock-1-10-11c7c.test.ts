// 1.10, paso 11c.7c (maqueta del 11c.7, §4, §5 y §6): bonificador general e individual y ventaja en salvaciones y
// habilidades, la iniciativa con bonificador y ventaja, y la concentración como salvación.
import { readFileSync } from "node:fs";
import { MarkdownRenderer } from "obsidian";
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { derive } from "../src/statblock/compute";
import { bonusStored, bonusText, bonusValue, parseBonus, readStatblock } from "../src/statblock/data";
import { equipmentOf } from "../src/statblock/equipment";
import { statblockLayout } from "../src/statblock/layout";
import { cleanValue } from "../src/statblock/notes";
import { BUILTIN_TEMPLATE, normalizeTemplate, StatblockTemplate } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
(MarkdownRenderer as unknown as { render: (app: unknown, text: string, el: HTMLElement) => Promise<void> }).render = (_app, text, el) => {
	el.appendChild(dom.window.document.createTextNode(text));
	return Promise.resolve();
};

const catalog = { customConditions: [], conditionOverrides: {} };
const equipment = equipmentOf(catalog);
// Magnus (BC +3): Fue 17, Des 12, Con 16, Int 8, Sab 10, Car 13; competencia en Fue y Con.
const magnus = (extra: Record<string, unknown> = {}) =>
	readStatblock({ statblock: "dnd5e-2024", name: "Magnus", pc: true, pb: 3, str: 17, dex: 12, con: 16, int: 8, wis: 10, cha: 13, save_proficiencies: ["str", "con"], ...extra }, "Magnus");

// ---------- El bonificador ----------
{
	t("leer: un número", parseBonus(1), { n: 1, abilities: [] });
	t("leer: característica y número, por su id", parseBonus("wis + 1"), { n: 1, abilities: [{ ability: "wis", sign: 1 }] });
	t("leer: negativo y con −", [parseBonus("-1"), parseBonus("wis − 2")], [{ n: -1, abilities: [] }, { n: -2, abilities: [{ ability: "wis", sign: 1 }] }]);
	t("leer: 0 es «sin bonificador» (se guarda)", parseBonus(0), { n: 0, abilities: [] });
	t("leer: mal escrito, nada", [parseBonus("x"), parseBonus("wis 1"), parseBonus("1 +"), parseBonus(""), parseBonus("Sab")], [undefined, undefined, undefined, undefined, undefined]);
	const es = (x: string) => ({ sab: "wis", int: "int" } as Record<string, "wis" | "int">)[x.toLowerCase()];
	t("formulario: con abreviaturas", parseBonus("Sab + 1", es), { n: 1, abilities: [{ ability: "wis", sign: 1 }] });
	t("escrito: «Sab + 1», «-1», «0»", [bonusText(parseBonus("wis + 1")!, () => "Sab"), bonusText(parseBonus(-1)!), bonusText(parseBonus(0)!)], ["Sab + 1", "-1", "0"]);
	t("guardado: un número o el texto con ids", [bonusStored(parseBonus("Sab + 1", es)!), bonusStored(parseBonus(" 2 ")!)], ["wis + 1", 2]);
	t("valor", bonusValue(parseBonus("wis + 1")!, { wis: 3 }), 4);
}

// ---------- Salvaciones ----------
{
	const d = derive(magnus({ saves_bonus: 1 }));
	t("Magnus, general 1: los valores que tenía escritos", d.saves, { str: 7, dex: 2, con: 7, int: 0, wis: 1, cha: 2 });
	const own = derive(magnus({ saves_bonus: 1, save_bonus: { dex: 2, int: 0 } }));
	t("el individual sustituye al general; 0, sin bonificador", [own.saves.dex, own.saves.int, own.saves.str], [3, -1, 7]);
	t("el valor escrito sigue mandando", derive(magnus({ saves_bonus: 1, saves: { str: 10 } })).saves.str, 10);
	t("ventaja: la elegida; «none», ninguna", derive(magnus({ save_advantage: { dex: "advantage", wis: "none", cha: "x" } })).saveAdv, { dex: "advantage" });
}

// ---------- Concentración (§6) ----------
{
	t("por defecto, como Constitución (y su ventaja)", [derive(magnus({ saves_bonus: 1, save_advantage: { con: "advantage" } })).concentration, derive(magnus({ save_advantage: { con: "advantage" } })).concentrationAdv], [7, "advantage"]);
	t("sigue el valor escrito de Constitución", derive(magnus({ saves: { con: 9 } })).concentration, 9);
	t("con su bonificador, en lugar del de Constitución", derive(magnus({ saves_bonus: 1, concentration_bonus: 3 })).concentration, 9);
	t("su ventaja y su valor mandan", [derive(magnus({ save_advantage: { con: "advantage" }, concentration_advantage: "none" })).concentrationAdv, derive(magnus({ concentration: 12 })).concentration], [undefined, 12]);
}

// ---------- Habilidades ----------
{
	// Danavar (BC +3): Int 13, Sab 16; «Sab» en Naturaleza (Orden primal mágica).
	const danavar = readStatblock({ statblock: "dnd5e-2024", name: "Danavar", pc: true, pb: 3, int: 13, wis: 16, dex: 14, skill_proficiencies: { nature: "proficient", perception: "proficient" }, skill_bonus: { nature: "wis" } }, "Danavar");
	t("Danavar, «Sab» en Naturaleza: el valor que tenía escrito", derive(danavar).skills.nature, 7);
	const d = derive(magnus({ skill_proficiencies: { athletics: "proficient" }, skills_bonus: 1, skill_bonus: { history: 2, arcana: 0 }, skill_advantage: { insight: "advantage" } }));
	t("el general en las que salen; con bonificador propio o ventaja, salen sin competencia; 0, no", d.skills, { athletics: 7, history: 1, insight: 1 });
	t("con todas, el general en todas y 0 sin bonificador", [derive(magnus({ skills_bonus: 1, skill_bonus: { arcana: 0 } }), true).skills.arcana, derive(magnus({ skills_bonus: 1 }), true).skills.religion], [-1, 0]);
	t("percepción pasiva: ±5 con ventaja o desventaja", [derive(magnus()).passivePerception, derive(magnus({ skill_advantage: { perception: "advantage" } })).passivePerception, derive(magnus({ skill_advantage: { perception: "disadvantage" } })).passivePerception], [10, 15, 5]);
	t("percepción pasiva: con el general", derive(magnus({ skills_bonus: 1 })).passivePerception, 11);
	const armored = (extra: Record<string, unknown> = {}) => magnus({ gear: ["{@armor Cota de Malla}"], ...extra });
	t("Sigilo: desventaja sola por la armadura (con el equipo); sale en la línea", [derive(armored(), false, equipment).skillAdv.stealth, derive(armored(), false, equipment).skills.stealth, derive(armored(), false, equipment).stealthArmor], ["disadvantage", 1, true]);
	t("Sigilo: lo elegido manda («none», ninguna)", [derive(armored({ skill_advantage: { stealth: "none" } }), false, equipment).skillAdv.stealth, derive(armored({ skill_advantage: { stealth: "advantage" } }), false, equipment).skillAdv.stealth], [undefined, "advantage"]);
	t("Sigilo: sin el equipo, nada", derive(armored()).skillAdv.stealth, undefined);
}

// ---------- Iniciativa (§5) ----------
{
	const d = derive(magnus({ skills_bonus: 1, initiative_bonus: "wis + 2", initiative_advantage: "advantage" }));
	t("con su bonificador y sin el general de habilidades; su ventaja", [d.initiative, d.initiativeAdv], [1 + 0 + 2, "advantage"]);
}

// ---------- En la hoja ----------
{
	const layoutOf = (extra: Record<string, unknown>, blocks: unknown[] = [{ type: "property", field: "saves" }, { type: "property", field: "skills" }, { type: "property", field: "senses" }]) =>
		statblockLayout(magnus(extra), { template: { ...BUILTIN_TEMPLATE, blocks: blocks as StatblockTemplate["blocks"] }, catalog });
	const l = layoutOf({ saves_bonus: 1, save_advantage: { dex: "advantage" }, skill_advantage: { perception: "advantage", stealth: "disadvantage" }, skill_proficiencies: { perception: "proficient" } });
	t("línea de salvaciones: también con ventaja, con ella detrás", l.values.saves?.value, "Fue +7, Des +2 (Ventaja), Con +7");
	t("línea de habilidades", l.values.skills?.value, "Percepción +3 (Ventaja), Sigilo +1 (Desventaja)");
	t("sentidos: la pasiva con la ventaja", l.values.senses?.value, "Percepción pasiva 18");
	t("concentración en la línea solo si es distinta (J7)", [layoutOf({}).values.saves?.value, layoutOf({ concentration_bonus: 2 }).values.saves?.value, layoutOf({ concentration_advantage: "advantage" }).values.saves?.value], [
		"Fue +6, Con +6",
		"Fue +6, Con +6, Concentración +8",
		"Fue +6, Con +6, Concentración +6 (Ventaja)",
	]);
	const tables = layoutOf({ save_advantage: { con: "advantage" }, initiative_advantage: "disadvantage", concentration_shown: true }, [
		{ type: "property", field: "saves", all: true, concentration: true },
		{ type: "property", field: "skills", all: true, initiative: true },
	]);
	t("todas las salvaciones: la concentración, la última, con la competencia de Constitución", tables.allSaves?.at(-1), { label: "Concentración", value: "+6", prof: "proficient", adv: "advantage" });
	t("todas las habilidades: la iniciativa, en su lugar por orden alfabético (pedido al probarlo)", [tables.allSkills?.find((r) => r.label === "Iniciativa"), tables.allSkills?.map((r) => r.label).slice(4, 7)], [{ label: "Iniciativa", value: "+1", prof: "none", adv: "disadvantage" }, ["Historia", "Iniciativa", "Interpretación"]]);
	// Desde el 11c.8c (W7), la letra va aparte (`adv`) y la dibuja `render.ts` con la pieza de las tablas.
	t("propiedad Iniciativa: la ventaja, aparte del número", [layoutOf({ initiative_advantage: "advantage" }).values.initiative, layoutOf({ initiative_advantage: "disadvantage", initiative: "+3 con ventaja" }).values.initiative?.adv, layoutOf({}).values.initiative?.adv], [{ label: "Iniciativa", value: "+1 (11)", field: "initiative", parts: { main: "+1", sub: "11" }, adv: "advantage" }, "disadvantage", undefined]);
	t("sin las opciones, no", [layoutOf({}, [{ type: "property", field: "saves", all: true }]).allSaves?.length, layoutOf({}, [{ type: "property", field: "skills", all: true }]).allSkills?.some((r) => r.label === "Iniciativa")], [6, false]);
	const draw = async (extra: Record<string, unknown>, blocks: unknown[]) => {
		const el = dom.window.document.createElement("div");
		await renderStatblock({} as never, el, layoutOf(extra, blocks), "x.md", {} as never, 1);
		return el;
	};
	void (async () => {
		const el = await draw({ save_advantage: { dex: "advantage" } }, [{ type: "property", field: "saves", all: true, allColumns: 1 }]);
		const values = [...el.querySelectorAll(".strakes-stat-all-saves > div")].filter((_, i) => i >= 2 && i % 2 === 1).map((x) => [x.querySelector(".strakes-stat-adv")?.textContent, x.textContent]);
		t("tabla: la letra delante del número, con su hueco en todas las filas", values.slice(0, 2), [
			["", "+6"],
			["V", "V+1"],
		]);
		const none = await draw({}, [{ type: "property", field: "saves", all: true }]);
		t("tabla: sin ninguna letra, sin hueco", none.querySelector(".strakes-stat-adv"), null);
		const box = await draw({ save_advantage: { con: "advantage" }, skill_advantage: { acrobatics: "disadvantage" }, concentration_shown: true }, [{ type: "abilitySkills", initiative: true, concentration: true }]);
		const rows = [...box.querySelectorAll(".strakes-stat-ability-row")].map((r) => r.textContent);
		t("bloque: la concentración bajo la salvación de Constitución; la iniciativa, con las de Destreza por orden alfabético", [rows.includes("●V+6Concentración"), rows.indexOf("○+1Iniciativa") === rows.indexOf("○D+1Acrobacias") + 1 && rows.indexOf("○D+1Acrobacias") > 0], [true, true]);
		const row = await draw({ initiative_advantage: "advantage" }, [{ type: "property", field: "initiative", style: "row" }]);
		t("Iniciativa «Fila, con su marca»", row.querySelector(".strakes-stat-row-style")?.textContent, "○V+1Iniciativa");
	})();
	// «Mostrar» (pedido al probarlo): sin tocarla, solo si lanza conjuros; lo elegido manda; la línea no cambia (J7).
	const saveTable = [{ type: "property", field: "saves", all: true, concentration: true }];
	const hasRow = (extra: Record<string, unknown>) => layoutOf(extra, saveTable).allSaves?.some((r) => r.label === "Concentración");
	const caster = { spellcasting: [{ ability: "int" }] };
	t("Mostrar: sin tocarla, solo si lanza conjuros; marcada o desmarcada, manda", [hasRow({}), hasRow(caster), hasRow({ ...caster, concentration_shown: false }), hasRow({ concentration_shown: true })], [false, true, false, true]);
	t("Mostrar: también en «Características con habilidades»", [layoutOf({}, [{ type: "abilitySkills", concentration: true }]).abilitySkills?.[2].extra, layoutOf(caster, [{ type: "abilitySkills", concentration: true }]).abilitySkills?.[2].extra?.key], [undefined, "concentration"]);
	t("Mostrar: no cuenta para la línea (J7)", layoutOf({ concentration_bonus: 2, concentration_shown: false }).values.saves?.value, "Fue +6, Con +6, Concentración +8");
	t("Mostrar: al guardar se queda desmarcada", cleanValue({ concentration_shown: false }), { concentration_shown: false });
	t("plantilla: las opciones nuevas se leen; «Fila» solo es de la Iniciativa en el editor", (normalizeTemplate({ name: "T", blocks: [{ type: "property", field: "skills", all: true, initiative: true }, { type: "property", field: "initiative", style: "row" }, { type: "abilitySkills", concentration: true }] })?.blocks as unknown[]), [
		{ type: "property", field: "skills", all: true, initiative: true },
		{ type: "property", field: "initiative", style: "row" },
		{ type: "abilitySkills", concentration: true },
	]);
}

// ---------- Formulario ----------
{
	const form = readFileSync("src/statblock/form.ts", "utf8");
	t("Características: Bonif. y Ventaja entre Pericia y Valor; «Todas las salvaciones» bajo Bonif.; la concentración debajo", [
		form.includes("const cols = { score: 2, mod: 3, prof: 5, exp: 6, bonus: 7, adv: 8, save: 9 };"),
		form.includes('bonusInput(grid.createDiv("strakes-f-cell"), draft, "saves_bonus")'),
		form.includes('advSelect(grid.createDiv("strakes-f-cell"), draft, "concentration_advantage", (_sb, d) => d.saveAdv.con)'),
	], [true, true, true]);
	t("Habilidades: «Todas las habilidades» bajo Bonif.; Sigilo, la desventaja de la armadura en gris", [form.includes('bonusInput(grid.createDiv("strakes-f-cell"), draft, "skills_bonus");'), form.includes('id === "stealth" ? (_sb, d) => (d.stealthArmor ? "disadvantage" : undefined)')], [true, true]);
	t("Mostrar: en el hueco de Puntuación y Modificador, solo si la plantilla pone la concentración en una tabla", [form.includes("at(grid.createDiv(\"strakes-f-cell\"), R, cols.score, 2),"), form.includes("if (tableShowsConcentration) {")], [true, true]);
	t("Iniciativa: Bonif. y Ventaja", form.includes('bonusInput(fitField(r, T("sbForm.bonus"), T("sbForm.bonusColumn")), draft, "initiative_bonus");'), true);
}
