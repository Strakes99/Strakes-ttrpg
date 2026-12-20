// 1.10, paso 11c.3j3: los ajustes (Resultado del 11c.2, 2.7): «base» en minúscula (B1), las descripciones de una frase
// (B2, P25) y la página «Plantillas», al nivel de Statblocks y Conjuros (aprobada el 2026-12-17).
import { readFileSync } from "node:fs";
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import alt from "../src/i18n/locales/es-alt.json";
import { t } from "./helpers";

const esMap = es as Record<string, string>;
const enMap = en as Record<string, string>;
const altMap = alt as Record<string, string>;

// ---------- B1: «base» en minúscula ----------
{
	t("los botones, «Crear base»", [esMap["settings.bestiaryBaseButton"], esMap["main.createSpellBase"], altMap["main.createSpellBase"]], ["Crear base", "Crear base de conjuros", "Crear base de hechizos"]);
	t("los nombres de las bases no cambian", [esMap["settings.bestiaryBase"], esMap["settings.pcBase"], esMap["settings.spellBase"]], ["Base de bestiario", "Base de personajes", "Base de conjuros"]);
	t("ninguna descripción dice «Base» en mayúscula", Object.keys(esMap).filter((k) => /Desc$|Hint$/.test(k) && /\bBases?\b/.test(esMap[k])), []);
}

// ---------- B2: una frase de hasta 120 caracteres, con los textos aprobados ----------
{
	const settings = readFileSync("src/settings.ts", "utf8");
	const pages = [
		settings.slice(settings.indexOf('name: T("settings.statblocks")'), settings.indexOf("this.spellsPage(),")),
		settings.slice(settings.indexOf("private spellsPage"), settings.indexOf("private linksPage")),
		// «Traducir el contenido», de los generales, también estaba en B2.
		'desc: T("settings.translateContentDesc")',
		settings.slice(settings.indexOf("private templatesPage"), settings.indexOf("private equipmentPage")),
	].join("");
	const keys = [...new Set([...pages.matchAll(/desc: T\("([^"]+)"/g)].map((m) => m[1]))];
	const bad = (m: Record<string, string>) => keys.filter((k) => m[k] !== undefined && (m[k].length > 120 || (m[k].match(/[.!?](\s|$)/g) ?? []).length > 1));
	t("Statblocks, Conjuros y Plantillas: una frase, hasta 120 caracteres", [bad(esMap), bad(enMap), bad(altMap)], [[], [], []]);
	t(
		"algunos de los textos aprobados",
		[esMap["settings.statblockFolderDesc"], esMap["settings.spellPrefixDesc"], altMap["settings.spellPrefixDesc"], esMap["settings.translateContentDesc"], esMap["settings.bestiaryBaseDesc"]],
		[
			"Dónde se crean las notas de statblock; vacío, en la raíz de la bóveda.",
			"Delante del nombre de las notas de conjuro («SP-Bola de Fuego»).",
			"Delante del nombre de las notas de hechizo («SP-Bola de Fuego»).",
			"Traduce las etiquetas y los términos de las reglas; tus textos no cambian.",
			"Crea una base con todas las notas de statblock, menos las de personajes.",
		],
	);
	t("sin «» en los textos en inglés de los ajustes", Object.keys(enMap).filter((k) => k.startsWith("settings.") && /[«»]/.test(enMap[k])), []);
	t("sin versión alternativa las que ya no dicen conjuro, CA ni PG", [altMap["settings.statblockFormShowAllDesc"], altMap["settings.pcBaseDesc"], altMap["settings.formDistanceUnitDesc"]], [undefined, undefined, undefined]);
}

// ---------- Página «Plantillas» ----------
{
	const settings = readFileSync("src/settings.ts", "utf8");
	const top = settings.slice(settings.indexOf("this.spellsPage(),"), settings.indexOf("this.linksPage(),"));
	t("al nivel de Statblocks y Conjuros, detrás de Conjuros", /this\.templatesPage\(\)/.test(top), true);
	t("una sola vez", settings.split("this.templatesPage()").length - 1, 1);
	const spells = settings.slice(settings.indexOf("private spellsPage"), settings.indexOf("private linksPage"));
	t("Conjuros, sin plantilla ni botón del editor", [/spellTemplate/.test(spells), /openTemplateEditor/.test(spells)], [false, false]);
	const templates = settings.slice(settings.indexOf("private templatesPage"), settings.indexOf("private equipmentPage"));
	t(
		"Plantillas: las dos por defecto y un solo botón, sin tipo",
		[/key: "statblockTemplate"/.test(templates), /key: "spellTemplate"/.test(templates), templates.split("openTemplateEditor(").length - 1, /openTemplateEditor\(this\.plugin\)\)/.test(templates)],
		[true, true, 1, true],
	);
	t("sus nombres", [esMap["settings.defaultTemplate"], esMap["settings.spellTemplate"], altMap["settings.spellTemplate"]], ["Plantilla de statblocks", "Plantilla de conjuros", "Plantilla de hechizos"]);
}
