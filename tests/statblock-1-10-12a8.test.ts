// 1.10, paso 12a: la plantilla de serie «Hoja de personaje 2024».
import { setTranslateContent } from "../src/i18n";
import { Block, innerBlocks, isBuiltinTemplate, normalizeTemplate, sheetTemplate, templateFor } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const texts = (blocks: readonly Block[]): string[] =>
	blocks.flatMap((b) => {
		const x = b as { text?: string; label?: string; title?: string };
		return [x.text, x.label, x.title].filter((s): s is string => !!s).concat(texts(innerBlocks(b)));
	});
const canon = (x: unknown): unknown =>
	Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canon(v)])) : x;

setTranslateContent(true);
setLocale("es");
const sheet = sheetTemplate();
t("hoja: de serie, no se edita", isBuiltinTemplate(sheet.id), true);
t("hoja: por su nombre en `layout`", templateFor({ statblockTemplate: "dnd5e-2024", statblockTemplates: [] }, "hoja de personaje 2024").id, sheet.id);
t("hoja: al duplicarla o exportarla no se pierde nada", canon(normalizeTemplate(JSON.parse(JSON.stringify(sheet)))), canon(sheet));
t("hoja: sus títulos, en español", texts(sheet.blocks), ["PX", "Entrenamiento con equipo y competencias", "Armas y trucos de daño", "Otros rasgos", "Trucos y conjuros preparados"]);
setLocale("en");
t("hoja: y en inglés", texts(sheetTemplate().blocks), ["XP", "Equipment Training & Proficiencies", "Weapons & Damage Cantrips", "Other Traits", "Cantrips & Prepared Spells"]);
setLocale("es");
