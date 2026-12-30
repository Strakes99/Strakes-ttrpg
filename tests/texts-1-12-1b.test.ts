// 1.12, paso 1b: textos e iconos (P7, P11, P13, P14, P22, O7, O8) en todo el plugin.
import { readdirSync, readFileSync } from "node:fs";
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import alt from "../src/i18n/locales/es-alt.json";
import { t } from "./helpers";

const E = en as Record<string, string>;
const S = es as Record<string, string>;
const A = alt as Record<string, string>;
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : f.name.endsWith(".ts") ? [`${dir}/${f.name}`] : []));
const sources = files("src").map((f) => readFileSync(f, "utf8"));
const code = sources.join("\n");
const src = (p: string) => readFileSync(`src/${p}`, "utf8");
const keys = (map: Record<string, string>, re: RegExp) => Object.keys(map).filter((k) => re.test(map[k]));

// Palabras y puntuación.
t("inglés: comillas curvas", keys(E, /"/), []);
t("español: sin comillas rectas", [...keys(S, /"/), ...keys(A, /"/)], []);
t("inglés: Couldn't, checked, gray", keys(E, /Could not|\bticked\b|\bunticked\b|\bgrey\b/i), []);
t("español: Intro, Esc, Vaciar y «debe ser»", [...keys(S, /\bEnter\b|\bEscape\b|\bLimpiar\b|tiene que ser/), ...keys(A, /\bEnter\b|\bEscape\b|\bLimpiar\b|tiene que ser/)], []);
t("sin caracteres como iconos en los textos", [...keys(E, /[📍〰⬠➕⚠⚙↻]/u), ...keys(S, /[📍〰⬠➕⚠⚙↻]/u)], []);
t("ni en el código (salvo los comentarios)", files("src").filter((f) => readFileSync(f, "utf8").split("\n").some((l) => !/^\s*(\/\/|\/?\*)/.test(l) && /[📍〰⬠➕⚠⚙↻]/u.test(l))), []);

// Avisos: con punto si son una frase, igual en los tres idiomas.
for (const k of ["initiativeView.invalidAc", "initiativeView.invalidHp", "encounters.nameTaken", "equipment.badAc", "mapView.noteNotFound", "tracker.usesSplit"])
	t(`punto final: ${k}`, [E, S, A].filter((m) => k in m && !m[k].endsWith(".")).length, 0);

// Comandos: sin prefijo y cortos.
const commands = [...src("main.ts").matchAll(/id: "([\w-]+)",\s*name: T\("([\w.]+)"\)/g)];
t("23 comandos", commands.length, 23);
t("los identificadores no cambian (los atajos de cada uno se conservan)", commands.map((c) => c[1]).join(" "),
	"open-player-screen player-screen-fullscreen clear-player-screen send-active-file send-current-section send-selection send-image open-initiative initiative-next initiative-prev initiative-cycle-display create-map toggle-map-mode create-statblock create-player-character create-spell import-spells create-spell-base import-statblocks open-template-editor toggle-alt-spanish edit-statblock edit-spell");
t("comandos: sin «:» y de 45 caracteres como mucho", commands.filter((c) => [E, S].some((m) => /:/.test(m[c[2]]) || m[c[2]].length > 45)).map((c) => c[1]), []);

// Interruptores: el texto dice lo que hará el clic.
t("interruptores: nada de «clic para…»", keys(S, /\bclic para (mostrar|ocultar|desactivar|desbloquear|activar)/i), []);

// Iconos.
const menuIcon = (file: string, key: string) => new RegExp(`T\\("${key.replace(".", "\\.")}"\\)[^;]*?setIcon\\("([\\w-]+)"\\)`).exec(src(file))?.[1];
t("enviar a los jugadores", [menuIcon("main.ts", "main.sendToPlayerScreen"), menuIcon("player/sectionMenu.ts", "main.sendSectionToPlayerScreen"), menuIcon("map/MapView.ts", "mapView.sendNoteToPlayerScreen")], ["monitor-up", "monitor-up", "monitor-up"]);
t("ver y quitar el statblock", [menuIcon("initiative/combatantRows.ts", "initiativeView.statblockView"), menuIcon("initiative/combatantRows.ts", "initiativeView.unlinkStatblock")], ["scroll-text", "unlink"]);
t("solo esta capa, y quitar curvas", [menuIcon("map/MapView.ts", "mapView.showOnlyThisLayer"), menuIcon("map/MapView.ts", "mapView.removeAllCurves"), menuIcon("map/MapView.ts", "mapView.removeCurvePoint")], ["focus", "x", "x"]);
t("el ojo, solo «en tu vista»: ni en el tracker ni en los encuentros", ["combatantRows", "EncountersPanel", "encounterTable"].filter((f) => /"eye(-off)?"/.test(src(`initiative/${f}.ts`))), []);
t("«más opciones», siempre igual", code.includes('"more-vertical"'), false);

// Orden de los menús (P11).
const order = (file: string, start: string, list: string[]) => {
	const text = src(file);
	const from = text.indexOf(start);
	// Lo que va con «(» es la pieza que añade la opción.
	const at = list.map((k) => text.indexOf(k.endsWith("(") ? k : `"${k}"`, from));
	return at.every((n, i) => n > 0 && (!i || n > at[i - 1]));
};
t("menú de una ruta", order("map/MapView.ts", "private routeMenu(", ["mapView.openNote", "mapView.editRouteAndDistances", "mapView.curveThisRoute", "mapView.extendFromTheStart", "mapView.reverseDirection", "mapView.removeAllCurves", "this.addPlayersItem(", "mapView.smoothCurves", "mapView.deleteRoute"]), true);
t("menú de un combatiente", order("initiative/combatantRows.ts", "export function rowMenu(", ["initiativeView.currentTurn", "initiativeView.frameOrChangePortrait", "initiativeView.changeStatblock", "initiativeView.markAsEnemy", "initiativeView.showToPlayers", "initiativeView.duplicate", "initiativeView.moveUp", "initiativeView.remove"]), true);
t("menú de un punto de curva: quitar, al final", order("map/MapView.ts", "m.on(\"contextmenu\"", ["mapView.convertToNode", "mapView.removeCurvePoint"]), true);
