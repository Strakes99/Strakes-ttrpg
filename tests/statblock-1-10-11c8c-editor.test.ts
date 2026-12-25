// 1.10, paso 11c.8c («Resultado del 11d»): editor de plantillas (U1–U3, U6–U9, U11; el orden de Q4 y U7, en
// `11c3i3a`), iconos (Q7, I2–I4, en `11c3j4`, `11c3j5` y `11c3f`), la ficha flotante de una nota sin propiedades (W6) y el
// panel del turno que cambia de una vez (W9). Lo de las vistas, leyendo el código.
import { readFileSync } from "node:fs";
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import alt from "../src/i18n/locales/es-alt.json";
import { MENU_LINK_KINDS } from "../src/links/linkMenu";
import { setLocale, t } from "./helpers";

setLocale("es");
const esMap = es as Record<string, string>;
const enMap = en as Record<string, string>;
const altMap = alt as Record<string, string>;
const src = (f: string) => readFileSync(`src/${f}`, "utf8");

// ---------- Editor de plantillas ----------
{
	const look = src("statblock/templateLook.ts");
	t("U1: «Mostrar el origen de las entradas», con «PJ» y sin decirlo en la descripción", [look.includes("pcTag(origin.nameEl);"), esMap["templateEditor.look.showOriginDesc"], enMap["templateEditor.look.showOriginDesc"]], [
		true,
		"Clase, subclase, especie, trasfondo o «Dote», a la derecha del nombre de cada entrada.",
		"Class, subclass, species, background or “Feat”, to the right of each entry's name.",
	]);
	const options = src("statblock/templateOptions.ts");
	t("U2: «Preparado», con «PJ», y fuera de la explicación de las columnas", [options.includes('if (c === "prepared") pc(col);'), esMap["templateEditor.opt.spellTableColumns"], altMap["templateEditor.opt.spellTableColumns"]], [
		true,
		"Las columnas que se ven. El nombre del conjuro se ve siempre.",
		"Las columnas que se ven. El nombre del hechizo se ve siempre.",
	]);
	t("U3: los interruptores del editor, sin texto al pasar el ratón; con el nombre de su fila para los lectores de pantalla", [
		/addToggle\([^]{0,200}setTooltip/.test(options),
		options.includes('t.toggleEl.setAttr("aria-label", opt("title"));'),
		options.includes('t.toggleEl.setAttr("aria-label", opt("partLabelName"));'),
		[esMap["templateEditor.opt.showTitle"], esMap["templateEditor.opt.partLabelShow"], esMap["templateEditor.opt.partLabelHide"]],
	], [false, true, true, [undefined, undefined, undefined]]);
	t("U6: la lista de «Notas» de la tabla de armas, bajo su columna y con escalón", options.includes('if (c === "notes" && !b.hide?.includes(c)) under(() => showList(weaponNoteItems(b)'), true);
	t("U8: «Nivel escrito» de Clases, con escalón", /else\n\t+under\(\(\) =>\n\t+dropdown\(opt\("classLevel"\)/.test(options), true);
	t("U9: el número de espacios, con escalón bajo «Espacios en la tarjeta»", options.includes("if (afterSlots) under(afterSlots);"), true);
	t("U11: «Columnas» de la rejilla, con su flecha a 2", options.includes("resetArrow(columns, b.columns === 2, readOnly, () => ctx.commit(() => (b.columns = 2)));"), true);
}

// ---------- Iconos y el botón de enlazar ----------
{
	t("I4: el botón de enlazar, en el orden de «Enlazar como»", [MENU_LINK_KINDS.map(([k]) => k), src("statblock/formKit.ts").includes("for (const [kind, label] of MENU_LINK_KINDS) add(T(label), kind);")], [["spell", "creature", "condition", "weapon", "armor"], true]);
	t("I2: «Seguir al campo» y «Seguir al bloque», con `locate-fixed`", [src("statblock/previewActions.ts").includes('addAction("locate-fixed"'), src("statblock/NoteFormView.ts").includes("addFollowAction(this"), src("statblock/TemplateEditorView.ts").includes("addFollowAction(this")], [true, true, true]);
}

// ---------- La hoja en las fichas flotantes y en el panel del turno ----------
{
	const popover = src("links/linkPopover.ts");
	t("W6: una nota sin propiedades, con el texto de la nota", [popover.includes('text: file ? T("statblock.noData") : T("links.notFound", { name: tag.name })'), popover.includes('await empty(T("spell.noData"))')], [true, true]);
	const turn = src("initiative/turnStatblock.ts");
	t("W9: el panel del turno dibuja la hoja en un `LiveBlock` y, con el mismo combatiente, solo la cambia", [turn.includes("new LiveBlock(body)"), turn.includes("headKey === this.headKey"), turn.includes("host.empty();")], [true, true, true]);
}

// ---------- Pedido al probarlo: «Nueva plantilla → Statblock» con el icono del statblock ----------
{
	const view = src("statblock/TemplateEditorView.ts");
	t("con `scroll-text`, como en el resto del plugin (`skull` es la condición «Muerto»)", [view.includes('setTitle(T("templateEditor.newStatblock")).setIcon("scroll-text")'), view.includes('"skull"')], [true, false]);
}
