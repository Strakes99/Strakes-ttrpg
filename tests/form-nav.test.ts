// 1.11, paso 0 (5.16): desde un formulario, otra nota del mismo tipo sale en su formulario, y la flecha atrás vuelve al anterior.
// La pestaña copia lo que hace Obsidian 1.16.2 en `setViewState`, `recordHistory` y `history.back`.
import "./jsdom-dom";
import { FileView, TFile, WorkspaceLeaf } from "obsidian";
import { formOpenAction } from "../src/statblock/formNav";
import { NoteFormView } from "../src/statblock/NoteFormView";
import { t } from "./helpers";

type Req = { type: string; state?: Record<string, unknown>; active?: boolean; popstate?: boolean };
type AnyObj = Record<string, any>;

{
	const tab = { path: "a.md", leaving: false, sameKind: (p: string) => p === "b.md" };
	const md = (file: string, more: Partial<Req> = {}): Req => ({ type: "markdown", state: { file }, ...more });
	t("otra del mismo tipo: su formulario", formOpenAction(md("b.md"), tab), "form");
	t("otra de otro tipo: como Obsidian", formOpenAction(md("c.md"), tab), "pass");
	t("la misma: nada", formOpenAction(md("a.md"), tab), "stay");
	t("la misma, con «Abrir la nota»", formOpenAction(md("a.md"), { ...tab, leaving: true }), "pass");
	t("atrás o adelante, a una nota en lectura", formOpenAction(md("b.md", { popstate: true }), tab), "pass");
	t("otra vista", formOpenAction({ type: "strakes-spell-editor", state: { file: "b.md" } }, tab), "pass");
	t("sin archivo", formOpenAction({ type: "markdown" }, tab), "pass");
}

const files: AnyObj = {};
const cache: AnyObj = {};
for (const [name, fm] of Object.entries({ A: { spell: "x", name: "A" }, B: { spell: "x", name: "B" }, C: { spell: "x", name: "C" }, S: { statblock: "x" } })) {
	files[`${name}.md`] = Object.assign(new (TFile as any)(), { path: `${name}.md`, basename: name, extension: "md" });
	cache[`${name}.md`] = fm;
}
const writes: string[] = [];
let slow = 0;
let others: AnyObj[] = [];
let revealed: AnyObj[] = [];
const app: AnyObj = {
	vault: { getAbstractFileByPath: (p: string) => files[p] ?? null, getFileByPath: (p: string) => files[p] ?? null },
	metadataCache: { getFileCache: (f: AnyObj) => ({ frontmatter: cache[f.path] }) },
	fileManager: {
		processFrontMatter: async (f: AnyObj, fn: (fm: AnyObj) => void) => {
			await new Promise((r) => setTimeout(r, slow));
			const fm = { ...cache[f.path] };
			fn(fm);
			cache[f.path] = fm;
			writes.push(`${f.path}: ${fm.name}`);
		},
	},
	workspace: { getLeavesOfType: () => others, setActiveLeaf: () => {}, revealLeaf: async (l: AnyObj) => void revealed.push(l) },
};

class Form extends (NoteFormView as any) {
	keys = ["spell", "name"];
	kindKey = "spell";
	isKind = (fm: AnyObj) => !!fm?.spell;
	getViewType = () => "form";
	fallbackName = () => "";
	buildForm(): void {}
	preparePreview = async () => async () => {};
	/** Escribir en el formulario. */
	type(name: string): void {
		(this as AnyObj).draft.name = name;
		(this as AnyObj).onFormChange();
	}
}
class Note extends (FileView as any) {
	getViewType = () => "markdown";
}

const leaf: AnyObj = new (WorkspaceLeaf as any)();
leaf.app = app;
leaf.backHistory = [];
leaf.forwardHistory = [];
const stateOf = () => ({ type: leaf.view.getViewType(), state: leaf.view.getState() });
(WorkspaceLeaf.prototype as AnyObj).setViewState = async function (req: Req): Promise<void> {
	if (leaf.working) return;
	leaf.working = true;
	const before = leaf.view ? stateOf() : null;
	const result = { history: false };
	if (leaf.view?.getViewType() !== req.type) {
		if (leaf.view) {
			leaf.view.cleanup?.();
			await leaf.view.onClose();
		}
		leaf.view = req.type === "form" ? new (Form as any)(leaf, { app, formLeaves: new Set(), settings: {} }) : new (Note as any)(leaf);
		leaf.view.watchLeaf?.();
		result.history = true;
	}
	await leaf.view.setState(req.state ?? {}, result);
	if (before && result.history && !req.popstate) {
		leaf.backHistory.push(before);
		leaf.forwardHistory = [];
	}
	leaf.working = false;
};
const go = async (from: "backHistory" | "forwardHistory", to: "backHistory" | "forwardHistory") => {
	const target = leaf[from].pop();
	leaf[to].push(stateOf());
	await leaf.setViewState({ ...target, popstate: true });
};
const back = () => go("backHistory", "forwardHistory");
const forward = () => go("forwardHistory", "backHistory");
const open = (file: string, active = true) => leaf.setViewState({ type: "markdown", state: { file }, active });
const now = () => `${stateOf().type} ${stateOf().state.file}`;

void (async () => {
	await open("A.md");
	await leaf.setViewState({ type: "form", state: { file: "A.md" } });
	await open("B.md");
	t("de formulario a formulario", now(), "form B.md");
	t("con el borrador de la nueva", leaf.view.draft.name, "B");
	await open("C.md");
	await back();
	t("atrás: el formulario anterior", now(), "form B.md");
	await back();
	t("atrás otra vez", now(), "form A.md");
	await forward();
	t("adelante", now(), "form B.md");
	await back();
	await back();
	t("y al final, la nota en lectura de la que se partió", now(), "markdown A.md");
	t("la pestaña queda como estaba", Object.hasOwn(leaf, "setViewState"), false);

	await forward();
	leaf.view.type("A2");
	await open("B.md");
	t("lo pendiente se guarda en su nota antes de cambiar", writes, ["A.md: A2"]);
	t("y la nueva no lo recibe", [cache["B.md"].name, leaf.view.draft.name], ["B", "B"]);

	// Un guardado ya empezado (lento) y otro cambio mientras tanto.
	writes.length = 0;
	slow = 30;
	leaf.view.type("B2");
	void leaf.view.flushSave();
	const opening = open("C.md");
	leaf.view.type("B3");
	await opening;
	t("un guardado a medias también acaba en su nota", [cache["B.md"].name, cache["C.md"].name], ["B3", "C"]);
	t("y nunca se escribe en la nueva", writes.every((w) => w.startsWith("B.md")), true);
	t("en el formulario de la nueva", [now(), leaf.view.draft.name], ["form C.md", "C"]);
	slow = 0;

	const steps = leaf.backHistory.length;
	await open("C.md");
	t("la misma nota: sigue el formulario, sin paso en el historial", [now(), leaf.backHistory.length], ["form C.md", steps]);

	others = [{ getViewState: () => ({ state: { file: "A.md" } }) }];
	await open("A.md");
	t("ya abierto en otra pestaña: a esa, y esta no cambia", [now(), revealed.length], ["form C.md", 1]);
	await open("A.md", false);
	t("con las flechas del teclado en el explorador, en esta", [now(), revealed.length], ["form A.md", 1]);
	others = [];

	await open("S.md");
	t("otro tipo de nota, en lectura", now(), "markdown S.md");
	await open("B.md");
	t("y desde la lectura, en lectura", now(), "markdown B.md");
})();
