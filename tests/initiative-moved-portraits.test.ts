// 1.5.1, paso 3: retratos cuya imagen se movió sin que el plugin se enterase, y la columna Retrato desmarcada al cargar.
import { encounterCombatants, normalizeEncounter } from "../src/initiative/encounters";
import { movedPortraitPaths } from "../src/initiative/portrait";
import { EncounterLoadOptions, Portrait } from "../src/types";
import { t } from "./helpers";

const files = ["Aventuras/PJ/Imágenes/Magnus.png", "Aventuras/NPC/Ireena.png", "Otros/Ireena.png", "Arte/Lobo.webp"];

t("existe: nada que corregir", movedPortraitPaths(["Aventuras/NPC/Ireena.png"], files), []);
t("movida a otra carpeta: la única con ese nombre", movedPortraitPaths(["Aventuras/La Maldición/PC's/Imágenes/Magnus.png"], files), [["Aventuras/La Maldición/PC's/Imágenes/Magnus.png", "Aventuras/PJ/Imágenes/Magnus.png"]]);
t("varias con ese nombre: no se adivina", movedPortraitPaths(["Viejo/Ireena.png"], files), []);
t("ninguna con ese nombre: nada", movedPortraitPaths(["Viejo/Strahd.png"], files), []);
// La misma ruta con la tilde escrita de otra forma (NFD: «a» + tilde), como la deja un zip o un Mac.
const nfd = "Aventuras/PJ/Imágenes/Magnus.png".normalize("NFD");
t("misma ruta con otra forma de la tilde", movedPortraitPaths(["Aventuras/PJ/Imágenes/Magnus.png"], [nfd, "Otra/Magnus.png"]), [["Aventuras/PJ/Imágenes/Magnus.png", nfd]]);
t("rutas repetidas: una vez", movedPortraitPaths(["X/Lobo.webp", "X/Lobo.webp"], files), [["X/Lobo.webp", "Arte/Lobo.webp"]]);

// Cargar: el recordado (1.5.1, paso 3b: los encuentros no guardan retratos; uno viejo que lo tenga se ignora).
{
	const saved: Portrait = { path: "PJ/Magnus.png", x: 0, y: 0, scale: 1 };
	const remembered: Portrait = { path: "PJ/Magnus-recordado.png", x: 0, y: 0, scale: 1 };
	const enc = normalizeEncounter(
		{ name: "E", combatants: [{ name: "Magnus", initiative: 15, isPlayer: true, portrait: saved }, { name: "Goblin", initiative: 10 }] },
		"E",
	)!;
	const opts: EncounterLoadOptions = { replace: true, skipExisting: false, restoreTurn: false, use: { hp: true, maxHp: true, tempHp: true, initiative: true, conditions: true, used: true } };
	const without = encounterCombatants(enc, [], opts, { statsOf: () => null, portraitOf: () => null });
	t("sin recuerdo: ninguno (el del archivo viejo se ignora)", without.combatants.map((c) => c.portrait?.path ?? null), [null, null]);
	const withMemory = encounterCombatants(enc, [], opts, { statsOf: () => null, portraitOf: (c) => (c.name === "Magnus" ? remembered : null) });
	t("con recuerdo: el recordado", withMemory.combatants[0].portrait?.path, "PJ/Magnus-recordado.png");
}
