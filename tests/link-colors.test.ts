// Colores de los enlaces por tipo (1.9, paso 3): las variables CSS que se ponen en el body de cada ventana.
import { LINK_KINDS, linkColorProps } from "../src/links/linkColors";
import { t } from "./helpers";

const none = linkColorProps({}, {});
t("sin elegir: todas las variables vacías (sale el color del tema)", Object.values(none).every((v) => v === ""), true);
t("cuatro variables por tipo", Object.keys(none).length, LINK_KINDS.length * 4);
t("los siete tipos, en el orden de los ajustes", LINK_KINDS, ["condition", "creature", "spell", "weapon", "armor", "mastery", "property"]);

const some = linkColorProps({ spell: "#aa00ff" }, { creature: "#ff0000" });
t("color de un tipo", some["--strakes-link-spell"], "#aa00ff");
t("los demás tipos, sin color", some["--strakes-link-condition"], "");
t("roto con color propio", some["--strakes-link-broken-creature"], "#ff0000");
t("roto con color propio: sin la opacidad del tema", some["--strakes-link-broken-opacity-creature"], "1");
t("roto con color propio: sin el filtro del tema", some["--strakes-link-broken-filter-creature"], "none");
t("roto sin color propio: la opacidad del tema", some["--strakes-link-broken-opacity-spell"], "");
