// 1.10, paso 11c.8d («Resultado del 11d», 2.3): los formularios. Cabeceras que se abrevian a la vez (Q2) y «Bonificador»
// (G1), el área común (G5), el alcance en la unidad del formulario (G6), la línea de la división con el teclado (G7), el
// Origen sin clases (G8), el gris de los niveles de los trucos (G9), el nombre de «+ Característica» (G10), el triángulo de
// las tarjetas plegables (G11), un solo texto en las casillas de competencia (G12) y las distancias en General (G14). Lo
// de las vistas, leyendo el código.
import "./jsdom-dom";
import { readFileSync } from "node:fs";
import { setTranslateContent } from "../src/i18n";
import { readSaveRoll, readStatblock } from "../src/statblock/data";
import { distanceFactor } from "../src/statblock/formKit";
import { checkTags } from "../src/statblock/formShared";
import { areaSizeText, originText } from "../src/statblock/layout";
import { unitsOf } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);
const src = (f: string) => readFileSync(`src/${f}`, "utf8");
const form = src("statblock/form.ts");
const css = src("styles.css");

// ---------- Q2 y G1 ----------
{
	t("G1: el grupo del bonificador del ataque, «Bonificador»", form.includes('const bonus = table(group(parent, T("sbForm.bonus")), "strakes-f-bonus", ['), true);
	t("Q2: «Bonificador» entero en las cabeceras de Características y Habilidades y en la Iniciativa, «Bonif.» si no cabe", form.split('T("sbForm.bonus"), T("sbForm.bonusColumn")').length - 1, 3);
	t("Q2: Características, de una vez (sin el segundo paso)", [form.includes("strakes-f-fit-2"), css.includes("strakes-f-fit-2"), css.includes("@container strakes-abilities (max-width: 740px)")], [false, false, true]);
	t("Q2: Competencia y Pericia también se abrevian en la Iniciativa y en el bonificador del ataque", [form.includes('fitField(r, T("sbForm.proficient"), T("sbForm.profShort"), "is-center")'), form.includes('fitLabel(bonus, T("sbForm.proficient"), T("sbForm.profShort"), "is-center");'), css.includes(".strakes-f-bonus .strakes-f-fit > .is-short")], [true, true, true]);
}

// ---------- G5 ----------
{
	const both = [src("statblock/form.ts"), src("spells/form.ts")].map((x) => x.includes("areaParts(kit, "));
	t("G5: el área, la misma pieza en los dos formularios", both, [true, true]);
	const piece = src("statblock/formArea.ts");
	t("G5: «Área», «Ninguna», millas y «Especial» en gris", [piece.includes("field(el, T(\"sbForm.area\"))"), piece.includes("T(\"spellForm.noArea\")"), (piece.match(/miles: true/g) ?? []).length, piece.includes("\"text\", T(\"spellForm.areaSpecial\")")], [true, true, 2, true]);
	t("G5: el área de una salvación guarda las millas", readSaveRoll({ ability: "dex", dc: 15, targets: { area: { shape: "sphere", size: 1, unit: "miles" } } })?.targets?.area, { shape: "sphere", size: 1, unit: "miles" });
	const u = unitsOf({});
	t("G5: el tamaño en millas, como en los conjuros", [areaSizeText(1, u, true), areaSizeText(20, u)], ["1 milla", "20 pies"]);
}

// ---------- G6, G8–G12 ----------
{
	t("G6: el alcance por defecto, en la unidad del formulario", [form.includes("reachEl.placeholder = (5 * distanceFactor(system)).toLocaleString(currentLanguage());"), ...(["feet", "meters", "squares"] as const).map((u) => 5 * distanceFactor(u))], [true, 5, 1.5, 1]);
	t("G8: sin clases en la nota, el segundo desplegable no sale", form.includes("if (!names.length) return;"), true);
	const pc = readStatblock({ statblock: "dnd5e-2024", name: "X", pc: true }, "X");
	t(
		"G8: en la hoja, sin el dato, el tipo (como «Dote»)",
		[originText({ type: "class" }, pc), originText({ type: "subclass" }, pc), originText({ type: "species" }, pc), originText({ type: "background" }, pc), originText({ type: "feat" }, pc)],
		["Clase", "Subclase", "Especie", "Trasfondo", "Dote"],
	);
	const withData = readStatblock({ statblock: "dnd5e-2024", name: "X", pc: true, classes: [{ class: "Mago", level: 3 }], species: "Elfo" }, "X");
	t("G8: con el dato, el dato", [originText({ type: "class" }, withData), originText({ type: "species" }, withData)], ["Mago", "Elfo"]);
	t("G9: el gris de «Niveles», del valor por defecto", src("spells/form.ts").includes("placeholder: CANTRIP_LEVELS.join"), true);
	t("G10: «Modificador» (hasta la 1.12, «+ Característica») con su nombre", [src("statblock/formKit.ts").includes('.setAttr("aria-label", T("spellForm.plusAbility"))'), form.includes("plusAbility(T("), src("spells/form.ts").includes("plusAbility(T(")], [true, true, true]);
	t("G11: el triángulo de Obsidian, que gira plegada", [form.includes('setIcon(toggle, "right-triangle");'), form.includes("setIcon(toggle, open ? \"chevron"), css.includes(".strakes-f-card.is-folded > .strakes-f-card-head > .strakes-f-fold svg.svg-icon")], [true, false, true]);
	t("G12: un solo texto en las casillas de competencia (sin `title`)", [form.includes("cb.title = title;"), form.includes('return l.createEl("input", { type: "checkbox", attr: { "aria-label": title } });')], [false, true]);
}

// ---------- G7 y G14 ----------
{
	const split = src("ui/splitHandle.ts");
	t("G7: la línea, con el foco y las flechas; Inicio, a la mitad", [split.includes('tabindex: "0"'), split.includes('e.key === "Home"'), split.includes('e.key !== "ArrowLeft" && e.key !== "ArrowRight"'), css.includes(".strakes-split-handle:focus-visible::after")], [true, true, true, true]);
	const settings = src("settings.ts");
	t("G14: «Distancias en los formularios», en General, detrás de «Traducir el contenido»", settings.indexOf('key: "formDistanceUnit"') > settings.indexOf('key: "translateContent"'), true);
}

// Paso 14a: «Salvación o prueba», igual en los dos formularios: lo que es una característica se guarda con su id.
{
	const k = checkTags();
	t("14a: salvación o prueba, con su id y su nombre", [k.toValue("DEX"), k.toValue("algo suyo"), k.label("dex"), k.label("algo suyo")], ["dex", "algo suyo", "Destreza", "algo suyo"]);
}
