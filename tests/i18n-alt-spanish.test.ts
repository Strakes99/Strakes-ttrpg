// Español alternativo (1.9, paso 2): locales/es-alt.json, con solo los textos del español que cambian.
import es from "../src/i18n/locales/es.json";
import esAlt from "../src/i18n/locales/es-alt.json";
import { setAltSpanish, setTranslateContent, T, TC, translationsOf } from "../src/i18n";
import { setLocale, t } from "./helpers";

const esMap = es as Record<string, string>;
const altMap = esAlt as Record<string, string>;

/** Los términos del español normal que el alternativo cambia: CD, PG / Puntos de golpe, CA / Clase de Armadura y conjuro. */
const NORMAL = /(?<![\p{L}\d])(?:CD|PG|CA|[Pp]untos de [Gg]olpe|[Cc]lase de [Aa]rmadura|[Cc]onjuros?)(?![\p{L}\d])/u;

t(
	"todo texto del español con uno de los términos tiene su versión alternativa",
	Object.keys(esMap).filter((k) => NORMAL.test(esMap[k]) && !(k in altMap)),
	[],
);
t("ningún texto alternativo conserva un término del español normal", Object.keys(altMap).filter((k) => NORMAL.test(altMap[k])), []);
t("solo claves de es.json", Object.keys(altMap).filter((k) => !(k in esMap)), []);
t("ningún texto alternativo igual al normal", Object.keys(altMap).filter((k) => altMap[k] === esMap[k]), []);

setTranslateContent(true);
setLocale("es");
setAltSpanish(false);
t("desactivado: español normal", T("statblock.hp"), "PG");
t("desactivado: contenido normal", TC("statblock.long.ac"), "Clase de Armadura");
setAltSpanish(true);
t("activado: la interfaz", T("statblock.hp"), "PV");
t("activado: el contenido", TC("statblock.long.ac"), "Armadura");
t("activado: plural", T("spellImport.import", { count: 2 }), "Importar 2 hechizos");
t("activado: con valores", T("sbAttack.dc", { dc: 15 }), "Dificultad 15");
t("activado: lo que no cambia sale del español", T("mapView.navigate"), "Navegar");
setTranslateContent(false);
t("activado, sin traducir el contenido: el contenido en inglés", TC("statblock.long.ac"), "Armor Class");
setTranslateContent(true);
setLocale("en");
t("activado con Obsidian en inglés: inglés", T("statblock.hp"), "HP");
setLocale("es");
t("translationsOf incluye el alternativo", translationsOf("statblock.long.hp").includes("Puntos de vida"), true);
setAltSpanish(false);
