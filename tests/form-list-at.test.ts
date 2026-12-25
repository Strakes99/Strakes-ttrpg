// Tras la 1.10.0: con una tabla de armas en la plantilla, «Añadir entrada», mover y eliminar no hacían nada en Entradas.
// `readEntry` volvía a pedir la lista al dibujar y `listAt` la cambiaba por una copia: los botones se quedaban con la vieja.
import "./jsdom-dom";
import { listAt, Obj } from "../src/statblock/formKit";
import { t } from "./helpers";

{
	const draft: Obj = { entries: [{ name: "Garra" }] };
	const list = listAt(draft, "entries"); // la de los botones
	listAt(draft, "entries"); // la de `readEntry`, al dibujar la casilla de la tabla de armas
	list.push({ name: "" });
	t("lo que se añade llega al borrador aunque la lista se vuelva a pedir", (draft.entries as Obj[]).length, 2);
	t("pedir la lista dos veces da la misma", listAt(draft, "entries") === list, true);
}
{
	const draft: Obj = {};
	const list = listAt(draft, "entries");
	listAt(draft, "entries");
	list.push({ name: "" });
	t("también si no había lista", (draft.entries as Obj[]).length, 1);
}
{
	const draft: Obj = { a: ["suelto", { name: "x" }], b: { name: "y" }, c: "texto" };
	t("lo que no son objetos se sigue quitando", listAt(draft, "a"), [{ name: "x" }]);
	t("un objeto suelto sigue contando como lista de uno", listAt(draft, "b"), [{ name: "y" }]);
	t("otra cosa, lista vacía", listAt(draft, "c"), []);
}
