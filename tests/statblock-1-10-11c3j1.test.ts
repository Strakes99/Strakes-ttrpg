// 1.10, paso 11c.3j1: los textos del editor de plantillas (Resultado del 11c.2, 2.5): un nombre para la tarjeta (T3),
// «Forma» y los contadores (T4), «Restablecer» (T11), comillas en inglés (T13, F19), mayúsculas (T14), «Sin bloques» (T15),
// lo de dentro de los campos (T16), «…» en los botones que abren un diálogo (T18) y las descripciones cortas (P25).
import en from "../src/i18n/locales/en.json";
import es from "../src/i18n/locales/es.json";
import alt from "../src/i18n/locales/es-alt.json";
import { Block } from "../src/statblock/template";
import { gridDefaultWidths } from "../src/statblock/templateOptions";
import { t } from "./helpers";

const esMap = es as Record<string, string>;
const enMap = en as Record<string, string>;
const altMap = alt as Record<string, string>;

// ---------- P25: una frase, hasta 120 caracteres ----------
{
	const descs = Object.keys(esMap).filter((k) => /^templateEditor\./.test(k) && /(Desc|Hint|hint)$/.test(k));
	const long = (m: Record<string, string>) => descs.filter((k) => (m[k] ?? "").length > 120);
	t("las descripciones del editor, hasta 120 caracteres (español, inglés y alternativo)", [long(esMap), long(enMap), long(altMap)], [[], [], []]);
	// Tras la primera prueba: directas, sin «Las de…» ni «Los de…», y sin las que solo decían lo de por defecto.
	t("ninguna empieza por «Las de» o «Los de»", descs.filter((k) => /^(Las|Los) de /.test(esMap[k])), []);
	t("sin las que sobraban", ["templateEditor.opt.labelDesc", "templateEditor.opt.titleDesc", "templateEditor.opt.higherTitleDesc"].map((k) => esMap[k]), [undefined, undefined, undefined]);
}

// ---------- T13 y F19: comillas "…" en inglés ----------
{
	const scope = /^(templateEditor|sbForm|sbImport|spellForm|spell|statblock|sbAttack)\./;
	t("sin «» en los textos en inglés de statblocks, conjuros y el editor", Object.keys(enMap).filter((k) => scope.test(k) && /[«»]/.test(enMap[k])), []);
	t("«Salv», una sola forma", [esMap["statblock.save"], /Salv\./.test(esMap["templateEditor.opt.rowLabels"])], ["Salv", false]);
}

// ---------- Nombres (T3, T4, T11, T14, T15, T18) ----------
{
	t("T3: «En tarjeta» en las secciones y en las entradas sueltas", [esMap["templateEditor.opt.cards"], esMap["templateEditor.opt.card"]], ["En tarjeta", "En tarjeta"]);
	t(
		"T4: «Forma» en los bloques; cada contador con su nombre",
		[esMap["templateEditor.opt.style"], esMap["templateEditor.look.usesDisplayCounter"], esMap["templateEditor.look.counterShows"], esMap["templateEditor.look.part.counter"]],
		["Forma", "Contador", "Contador de usos", "Usos con nombre"],
	);
	t("T11: «Restablecer», también en la pregunta", [esMap["templateEditor.look.reset"], /^¿Restablecer/.test(esMap["templateEditor.look.resetAllConfirm"]), /^Reset/.test(enMap["templateEditor.look.resetAllConfirm"])], ["Restablecer", true, true]);
	t("T11: las unidades con palabra, igual en los dos idiomas", [esMap["templateEditor.look.feetWord"], enMap["templateEditor.look.feetWord"]], ["Palabra («30 pies»)", "Abbreviation (“30 ft.”)"]);
	const caps = /Acciones Adicionales|Acción Adicional|de Guarida|de Ritual, de Concentración/;
	const t14 = ["templateEditor.look.iconsDesc", "templateEditor.opt.withIconDesc", "templateEditor.look.countersSpellDesc"];
	t("T14: en español, mayúscula solo al principio; en el alternativo, en cada palabra", [t14.filter((k) => caps.test(esMap[k])), t14.filter((k) => !caps.test(altMap[k] ?? ""))], [[], []]);
	t("T15: «Sin bloques» dice qué hacer", esMap["templateEditor.noBlocks"], "Sin bloques. Añade uno con +.");
	t("T18: los botones que abren un diálogo, con «…»", ["templateEditor.rename", "templateEditor.importOpen", "templateEditor.exportOpen"].map((k) => [esMap[k].endsWith("…"), enMap[k].endsWith("…")]), [[true, true], [true, true], [true, true]]);
	t("T16: sin ejemplos dentro de los campos ni «(por defecto)»", [esMap["templateEditor.importPlaceholder"], esMap["templateEditor.opt.partTextPlaceholder"], esMap["templateEditor.look.defaultValue"]], [undefined, undefined, "{{value}}"]);
}

// ---------- T16: el reparto de la rejilla, en gris ----------
{
	const prop = (field: string, style?: string) => ({ type: "property", field, ...(style ? { style } : {}) });
	const grid = (columns: number, blocks: unknown[]) => ({ type: "grid", columns, blocks }) as Extract<Block, { type: "grid" }>;
	t(
		"un 1 por columna; «auto» en las de solo casillas; una sola columna, 1",
		[
			gridDefaultWidths(grid(3, [prop("range"), prop("duration"), prop("ritual", "check"), prop("components"), prop("castingTime"), prop("concentration", "check")])),
			gridDefaultWidths(grid(2, [prop("range"), prop("ritual", "check"), prop("duration"), prop("components")])),
			gridDefaultWidths(grid(1, [prop("ritual", "check")])),
		],
		["1 1 auto", "1 1", "1"],
	);
}
