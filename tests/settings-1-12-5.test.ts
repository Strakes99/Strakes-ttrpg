// 1.12, paso 5: el reparto de los ajustes, el formato de la iniciativa y el botón de la pantalla de jugadores del tracker.
import { dom } from "./jsdom-dom";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS } from "../src/types";
import { StrakesSettingTab } from "../src/settings";
import { initiativeShown, toggleInitiative } from "../src/player/initiativeDisplay";
import { setLocale, t } from "./helpers";

(globalThis as unknown as Record<string, unknown>).createFragment ??= () => Object.assign(dom.window.document.createDocumentFragment(), { appendText: () => {}, createEl: () => {} });
setLocale("es");
type AnyObj = Record<string, any>;
const settings: AnyObj = structuredClone(DEFAULT_SETTINGS);
let leaves = 0;
let opened = 0;
const fired: string[] = [];
const plugin: AnyObj = {
	settings,
	registerEvent: () => {},
	events: { on: () => ({}), trigger: (n: string) => fired.push(n) },
	icons: { names: () => [], dir: "icons" },
	saveSettings: async () => {},
	app: { workspace: { getLeavesOfType: () => Array(leaves).fill({}) } },
	openPlayerScreen: async () => void ((leaves = 1), opened++),
};
const tab = new StrakesSettingTab({} as never, plugin as never) as unknown as AnyObj;
tab.update = () => {};
const defs = (): AnyObj[] => tab.getSettingDefinitions();
const page = (name: string) => defs().find((d) => d.name === name)!;
const groups = (name: string) => page(name).items.map((g: AnyObj) => [g.heading ?? "", g.items.map((i: AnyObj) => i.name)]);

// ---------- Reparto ----------
t("Generales arriba y las páginas en orden", defs().map((d) => d.name ?? d.heading ?? d.items.map((i: AnyObj) => i.name)), [
	["Traducir el contenido", "Duración de los avisos", "Botón del historial de avisos", "Iconos SVG para marcadores y condiciones"],
	"Iniciativa", "Condiciones", "Pantalla de jugadores", "Mapas", "Statblocks", "Conjuros", "Armas y armaduras", "Formularios y plantillas", "Enlaces", "Atribución",
]);
t("Pantalla de jugadores", groups("Pantalla de jugadores"), [
	["", ["Color de fondo", "Tamaño de letra de las notas"]],
	["Iniciativa", ["Formato", "Posición de la lista", "Tamaño del texto", "Tamaño de las tarjetas", "Separación entre tarjetas", "Mostrar PG de los PJ y aliados", "Mostrar PG de los enemigos"]],
	["Mapas", ["Mostrar elementos bajo la niebla"]],
]);
t("Grupos de las demás", ["Iniciativa", "Mapas", "Statblocks", "Conjuros", "Formularios y plantillas"].map((p) => groups(p).map((g: AnyObj) => g[0])), [
	["", "Encuentros", "Ignorar al agrupar los iguales"],
	["", "Mapas nuevos", "Pantalla de jugadores", "Láser y lápiz"],
	["", "Notas nuevas", "Personajes"],
	["", "Notas nuevas"],
	["Plantillas", "Formularios", "Colores del daño"],
]);

// ---------- Nombres ----------
for (const lang of ["es", "en"]) {
	const texts = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, "utf8")) as Record<string, string>;
	const names = [...readFileSync("src/settings.ts", "utf8").matchAll(/(?:name|heading): T\("([^"]+)"/g)].map((m) => texts[m[1]]);
	t(`Ningún nombre es una frase (${lang})`, names.filter((n) => /^(lo que|cómo|cuándo|quién|what|how|when|who)\b/i.test(n) || /\b(lo que|what)\b/i.test(n)), []);
}

void (async () => {
	// ---------- Formato ----------
	const disabled = () => page("Pantalla de jugadores").items[1].items.filter((i: AnyObj) => (typeof i.control.disabled === "function" ? i.control.disabled() : false)).map((i: AnyObj) => i.name);
	settings.lastInitiativeDisplay = "overlay";
	const list = disabled();
	await tab.setControlValue("initiativeFormat", "cards");
	t("Lo del otro formato, desactivado", [list, disabled()], [["Tamaño de las tarjetas", "Separación entre tarjetas"], ["Posición de la lista"]]);
	t("Oculta, sigue oculta con el formato nuevo", [settings.initiativeDisplay, tab.getControlValue("initiativeFormat")], ["off", "cards"]);

	// ---------- Botón ----------
	const seen: unknown[] = [];
	const click = async () => seen.push([await toggleInitiative(plugin as never), settings.initiativeDisplay, opened]);
	await click();
	await click();
	await click();
	t("Muestra (y abre la ventana), oculta y vuelve a mostrar", seen, [[true, "cards", 1], [false, "off", 1], [true, "cards", 2]]);
	await tab.setControlValue("initiativeFormat", "overlay");
	t("Visible, cambia al momento", settings.initiativeDisplay, "overlay");
	leaves = 0;
	t("Con la ventana cerrada, no se ve", initiativeShown(plugin as never), false);
	t("Y el botón la muestra y la abre", [await toggleInitiative(plugin as never), settings.initiativeDisplay, leaves], [true, "overlay", 1]);
	const src = readFileSync("src/initiative/InitiativeView.ts", "utf8");
	t("Arriba, las herramientas; abajo, el combate", src.indexOf("const tools = grid") < src.indexOf("const combat = grid"), true);
})();
