import { T, TranslationKey } from "../i18n";
import { AREA_SHAPES } from "./data";
import type { FormKit } from "./formKit";

type Obj = Record<string, unknown>;

/** Un trozo del área: lo que dibuja en su fila y si se estira (el texto de «Especial»). */
export interface AreaPart {
	build: (el: HTMLElement) => void;
	grow?: boolean;
}

/**
 * El área, la misma en la salvación de un statblock y en un conjuro (G5 del 11d, paso 11c.8d; S9): «Área» (vacía,
 * «Ninguna»; las formas y «Especial»); con una forma, Tamaño, en pies o millas (o en m o km), y, con «Línea», Ancho; con
 * «Especial», lo que se dice en su lugar (vacío, «Especial» en gris; sin enlaces, K2 de la revisión final del 11c). Cada
 * trozo, para la fila de quien la usa.
 */
export function areaParts(kit: Pick<FormKit<unknown[]>, "keySelect" | "field" | "growText" | "distanceField" | "rerender">, area: Obj, system: "feet" | "meters" | "squares"): AreaPart[] {
	const { keySelect, field, growText, distanceField, rerender } = kit;
	const shape = typeof area.shape === "string" && area.shape ? area.shape : "";
	const shapes: [string, string][] = [["", T("spellForm.noArea")], ...AREA_SHAPES.map((s): [string, string] => [s, T(`sbForm.shape.${s}` as TranslationKey)]), ["special", T("spellForm.areaSpecial")]];
	const parts: AreaPart[] = [{ build: (el) => void keySelect(field(el, T("sbForm.area")), area, "shape", shapes, rerender) }];
	if (shape === "special") parts.push({ grow: true, build: (el) => void growText(field(el, T("spellForm.text"), "is-grow"), area, "text", T("spellForm.areaSpecial")) });
	else if (shape)
		parts.push({
			build: (el) => {
				// La unidad, detrás del último.
				const line = shape === "line";
				distanceField(field(el, T("sbForm.size")), area, "size", { system, miles: true, onUnit: rerender, ...(line ? { unit: "none" as const } : {}) });
				if (line) distanceField(field(el, T("spellForm.width")), area, "width", { system, miles: true, onUnit: rerender });
			},
		});
	return parts;
}
