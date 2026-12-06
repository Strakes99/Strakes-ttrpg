// 1.6, paso 5b: cambios en el árbol de bloques de una plantilla (`templateEdit.ts`), los del editor de plantillas.
import { Block, BUILTIN_TEMPLATE } from "../src/statblock/template";
import {
	blockAt,
	duplicateBlock,
	findPath,
	insertBlock,
	isPrefix,
	listAt,
	moveBlock,
	newBlock,
	removeBlock,
	sectionToEntries,
	shiftBlock,
	unwrapBlock,
	wrapBlock,
} from "../src/statblock/templateEdit";
import { t } from "./helpers";

/** Un árbol de prueba: a, grupo[b, c], d. */
const tree = (): Block[] => [{ type: "line" }, { type: "group", blocks: [{ type: "title", field: "name" }, { type: "space" }] }, { type: "text", text: "d" }];
/** El árbol resumido: «line», «group[title,space]»… */
const outline = (blocks: readonly Block[]): string => blocks.map((b) => ("blocks" in b ? `${b.type}[${outline(b.blocks)}]` : b.type)).join(",");

{
	const root = tree();
	t("caminos: blockAt y findPath", [blockAt(root, [1, 1])?.type, findPath(root, root[2]), blockAt(root, []), blockAt(root, [5])], ["space", [2], null, null]);
	t("caminos: la lista de un contenedor; de algo que no lo es, null", [listAt(root, [1])?.length, listAt(root, [0]), listAt(root, [])?.length], [2, null, 3]);
	t("caminos: isPrefix", [isPrefix([1], [1, 0]), isPrefix([1, 0], [1]), isPrefix([], [2]), isPrefix([1], [2])], [true, false, true, false]);
}
{
	const root = tree();
	t("mover hacia delante en la misma lista (el índice se cuenta antes de quitarlo)", [moveBlock(root, [0], [], 3), outline(root)], [true, "group[title,space],text,line"]);
}
{
	const root = tree();
	t("mover hacia atrás en la misma lista", [moveBlock(root, [2], [], 0), outline(root)], [true, "text,line,group[title,space]"]);
}
{
	const root = tree();
	t("mover dentro de un contenedor", [moveBlock(root, [0], [1], 1), outline(root)], [true, "group[title,line,space],text"]);
}
{
	const root = tree();
	t("sacar de un contenedor a la raíz, detrás de él", [unwrapBlock(root, [1, 0]), outline(root)], [true, "line,group[space],title,text"]);
	t("sacar algo que no está en un contenedor: no", unwrapBlock(root, [0]), false);
}
{
	const root = tree();
	t("no se mete un bloque dentro de sí mismo", [moveBlock(root, [1], [1], 0), moveBlock(root, [1], [1, 0], 0), outline(root)], [false, false, "line,group[title,space],text"]);
}
{
	const root = tree();
	t("subir y bajar dentro de su lista; en el borde, no", [shiftBlock(root, [1, 1], -1), shiftBlock(root, [1, 0], -1), shiftBlock(root, [2], 1), outline(root)], [true, false, false, "line,group[space,title],text"]);
}
{
	const root = tree();
	const copy = duplicateBlock(root, [1]);
	t("duplicar: justo detrás, con lo de dentro y sin compartirlo", [outline(root), copy === root[2], copy !== root[1] && "blocks" in root[2] && "blocks" in root[1] && root[2].blocks !== root[1].blocks], [
		"line,group[title,space],group[title,space],text",
		true,
		true,
	]);
}
{
	const root = tree();
	const w = wrapBlock(root, [2], "grid");
	const c = wrapBlock(root, [0], "collapsible", "Más");
	t("meter en un contenedor, en su mismo sitio (rejilla de 2; plegable con título)", [outline(root), w?.type === "grid" && w.columns, c?.type === "collapsible" && c.title], ["collapsible[line],group[title,space],grid[text]", 2, "Más"]);
}
{
	const root = tree();
	t("quitar: con lo de dentro", [removeBlock(root, [1])?.type, outline(root), removeBlock(root, [9])], ["group", "line,text", null]);
	t("poner: al final o en una posición; en algo que no es contenedor, no", [insertBlock(root, [], { type: "space" }), insertBlock(root, [], { type: "line" }, 0), insertBlock(root, [1], { type: "line" }), outline(root)], [
		[2],
		[0],
		null,
		"line,line,text,space",
	]);
}
{
	const blocks = BUILTIN_TEMPLATE.blocks;
	t("nuevo: la propiedad, con el primer campo que la plantilla no tiene", newBlock("property", blocks), { type: "property", field: "size" });
	t("nuevo en una de conjuro: la propiedad, con el primer campo de conjuro que no tiene", [newBlock("property", [], "", "spell"), newBlock("property", [{ type: "property", field: "level" }], "", "spell")], [{ type: "property", field: "level" }, { type: "property", field: "school" }]);
	t("nuevo: la sección, con la primera que no tiene; si las tiene todas, Rasgos", [newBlock("section", []), newBlock("section", blocks)], [
		{ type: "section", field: "traits" },
		{ type: "section", field: "traits" },
	]);
	t("nuevo: contenedores vacíos (rejilla de 2, plegable con título)", [newBlock("group", []), newBlock("grid", []), newBlock("collapsible", [], "Plegable")], [
		{ type: "group", blocks: [] },
		{ type: "grid", columns: 2, blocks: [] },
		{ type: "collapsible", title: "Plegable", blocks: [] },
	]);
	t("nuevo: título, subtítulo, texto y entrada", [newBlock("title", []), newBlock("subtitle", []), newBlock("text", []), newBlock("entry", [])], [
		{ type: "title", field: "name" },
		{ type: "subtitle", field: "typeLine" },
		{ type: "text", text: "" },
		{ type: "entry", section: "traits", name: "" },
	]);
}
{
	// Convertir una sección en entradas (2026-12-04): en su mismo sitio, tarjetas si la sección las tenía.
	const root: Block[] = [{ type: "line" }, { type: "group", blocks: [{ type: "section", field: "actions", cards: true }, { type: "space" }] }];
	const made = sectionToEntries(root, [1, 0], ["Mordisco", "Garra"]);
	t("sección a entradas: cambia la sección por una entrada por nombre", [made?.length, outline(root)], [2, "line,group[entry,entry,space]"]);
	t("sección a entradas: con la sección y las tarjetas de la sección", blockAt(root, [1, 1]), { type: "entry", section: "actions", name: "Garra", card: true });
	const plain: Block[] = [{ type: "section", field: "traits" }];
	sectionToEntries(plain, [0], ["Anfibio"]);
	t("sección a entradas: sin tarjetas, sin `card`", plain, [{ type: "entry", section: "traits", name: "Anfibio" }]);
	const kept: Block[] = [{ type: "section", field: "traits" }, { type: "line" }];
	t("sección a entradas: sin nombres o sin sección, no cambia nada", [sectionToEntries(kept, [0], []), sectionToEntries(kept, [1], ["X"]), outline(kept)], [null, null, "section,line"]);
}
