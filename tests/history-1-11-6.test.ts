// 1.11, paso 6a: Ctrl+Z y Ctrl+Y en las ventanas del plugin, y los comandos «Deshacer» y «Rehacer».
import "./jsdom-dom";
import { Platform, Scope } from "obsidian";
import { addHistoryCommands, historyKey, isTextField, registerHistoryKeys } from "../src/ui/history";
import { setLocale, t } from "./helpers";

setLocale("es");
const platform = Platform as unknown as { isMacOS: boolean; isLinux: boolean };
const on = (mac: boolean, linux: boolean) => Object.assign(platform, { isMacOS: mac, isLinux: linux });
type Keys = { keys: { modifiers: string[]; key: string; run: () => unknown }[] };

const steps: string[] = [];
const owner = (name: string) => ({ stepHistory: (back: boolean) => steps.push(`${name} ${back ? "↶" : "↷"}`) });
const taken = () => steps.splice(0);
const panel = { ...owner("encuentros"), inUse: false, isIn: (d: Document) => d === document };
const commands: Record<string, (checking: boolean) => boolean> = {};
let active: unknown = null;
const editor = { undo: () => steps.push("nota ↶"), redo: () => steps.push("nota ↷") };
const plugin = {
	app: { scope: {}, workspace: { getActiveViewOfType: () => active, activeEditor: { editor } } },
	encountersPanel: panel,
	addCommand: (c: { id: string; hotkeys?: unknown; checkCallback: (checking: boolean) => boolean }) => {
		if (c.hotkeys) throw new Error("con atajo");
		commands[c.id] = c.checkCallback;
	},
};
const makeView = (scope?: unknown) => ({ ...owner("vista"), app: plugin.app, containerEl: { doc: document }, scope });
const keysOf = (view: { scope?: unknown }) => (view.scope as Keys).keys;
const shown = (view: { scope?: unknown }) => keysOf(view).map((k) => [...k.modifiers, k.key].join("+"));
const register = (view: unknown) => registerHistoryKeys(plugin as never, view as never);

// ---------- Teclas ----------
const systems = [
	[false, false],
	[true, false],
	[false, true],
].map(([mac, linux]) => {
	on(mac, linux);
	const v = makeView();
	register(v);
	return shown(v);
});
t("Las del editor de Obsidian en Windows, Mac y Linux", systems, [["Mod+z", "Mod+y"], ["Mod+z", "Mod+Shift+z"], ["Mod+z", "Mod+y", "Mod+Shift+z"]]);
on(false, false);
{
	const own = new Scope();
	const v = makeView(own);
	register(v);
	t("Se añaden a las teclas que ya tenía la vista", v.scope === own, true);
}

const view = makeView();
register(view);
const press = (key: string) => keysOf(view).find((k) => k.key === key)?.run();
/** Con el foco en un elemento recién puesto en la página. */
const focused = <R>(html: string, run: () => R): R => {
	const box = document.createElement("div");
	box.innerHTML = html;
	document.body.appendChild(box);
	(box.querySelector("[data-f]") as HTMLElement).focus();
	const r = run();
	box.remove();
	return r;
};
t("Fuera de un campo, los pasos de la vista, y la tecla no sigue", [press("z"), press("y"), taken()], [false, false, ["vista ↶", "vista ↷"]]);
t("En un campo de texto, la tecla es del campo", focused("<input type=text data-f>", () => [press("z"), taken()]), [undefined, []]);
t("En una casilla, de la vista", focused("<input type=checkbox data-f>", () => [press("z"), taken()]), [false, ["vista ↶"]]);
{
	const field = (html: string) => {
		const d = document.createElement("div");
		d.innerHTML = html;
		return isTextField(d.querySelector("[data-f]"));
	};
	t(
		"Qué es un campo de texto",
		["<textarea data-f></textarea>", "<input type=number data-f>", '<div contenteditable="true"><b data-f></b></div>', '<div contenteditable="false" data-f></div>', "<select data-f></select>", "<button data-f></button>", "<input type=range data-f>"].map(field),
		[true, true, true, false, false, false, false],
	);
}
panel.inUse = true;
press("z");
t("Con los encuentros en uso, los suyos, aunque la vista activa sea otra", taken(), ["encuentros ↶"]);
{
	const other = { ...makeView(), containerEl: { doc: {} } };
	register(other);
	keysOf(other)[0].run();
	t("Pero no en otra ventana de Obsidian", taken(), ["vista ↶"]);
}
panel.inUse = false;

const key = (k: string, init: KeyboardEventInit = { ctrlKey: true }) => historyKey(new window.KeyboardEvent("keydown", { key: k, ...init }));
t("Las teclas fuera de una vista", [key("z"), key("Z"), key("y"), key("z", { ctrlKey: true, shiftKey: true }), key("z", {}), key("z", { ctrlKey: true, altKey: true }), key("x")], [true, true, false, null, null, null, null]);

// ---------- Comandos ----------
addHistoryCommands(plugin as never);
(globalThis as Record<string, unknown>).activeDocument = document;
const exec: string[] = [];
(document as unknown as { execCommand: (c: string) => boolean }).execCommand = (c) => !!exec.push(c);
t("En una vista que no es del plugin, no salen en la paleta", [commands.undo(true), commands.redo(true)], [false, false]);
active = view;
t("En una del plugin, sí", [commands.undo(true), commands.redo(true), taken()], [true, true, []]);
commands.undo(false);
commands.redo(false);
t("Hacen los pasos de la vista", taken(), ["vista ↶", "vista ↷"]);
focused("<textarea data-f></textarea>", () => [commands.undo(false), commands.redo(false)]);
t("En un campo, el deshacer del campo", [exec.splice(0), taken()], [["undo", "redo"], []]);
active = null;
focused('<div class="cm-editor"><div contenteditable="true" tabindex="0" data-f></div></div>', () => [commands.undo(false), commands.redo(false)]);
t("Con Ctrl+Z puesto al comando, la nota sigue deshaciendo", [exec, taken()], [[], ["nota ↶", "nota ↷"]]);
