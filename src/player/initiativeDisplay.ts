import type StrakesTTRPG from "../main";
import { VIEW_TYPE_PLAYER } from "../types";

/** ¿Ven los jugadores la iniciativa? Encendida y con su ventana abierta (1.12, paso 5). */
export function initiativeShown(plugin: StrakesTTRPG): boolean {
	return plugin.settings.initiativeDisplay !== "off" && plugin.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER).length > 0;
}

/**
 * El botón del tracker y su comando: muestra la iniciativa a los jugadores, en el formato de los ajustes (abre su ventana si
 * hace falta), o la oculta. Devuelve si se ve.
 */
export async function toggleInitiative(plugin: StrakesTTRPG): Promise<boolean> {
	const { settings } = plugin;
	const show = !initiativeShown(plugin);
	settings.initiativeDisplay = show ? settings.lastInitiativeDisplay : "off";
	await plugin.saveSettings();
	plugin.events.trigger("settings");
	if (show) await plugin.openPlayerScreen(false);
	return show;
}
