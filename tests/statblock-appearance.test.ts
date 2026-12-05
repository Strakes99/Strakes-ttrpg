// 1.6, paso 3: la apariencia de una plantilla como variables de CSS y clases del statblock (`appearance.ts`).
import { appearanceCss, cssColor } from "../src/statblock/appearance";
import { t } from "./helpers";

t("sin apariencia: nada", appearanceCss(undefined), { props: {}, classes: [] });
t("apariencia vacía: nada", appearanceCss({}), { props: {}, classes: [] });

t("colores: los del tema, sin distinguir mayúsculas", [cssColor("accent"), cssColor("Red"), cssColor(" muted ")], ["var(--text-accent)", "var(--color-red)", "var(--text-muted)"]);
t("colores: hexadecimales de 3, 4, 6 y 8 cifras", [cssColor("#abc"), cssColor("#abcd"), cssColor("#E69A28"), cssColor("#e69a2814")], ["#abc", "#abcd", "#e69a28", "#e69a2814"]);
t("colores: lo demás se ignora", [cssColor("rojo"), cssColor("#ggg"), cssColor("red; color: blue"), cssColor(3)], [undefined, undefined, undefined, undefined]);

t(
	"un texto: fuente con la del tema detrás, tamaño, grosor, versalitas, cursiva y color",
	appearanceCss({ title: { font: "Mrs Eaves", size: 1.8, weight: 700, smallCaps: false, italic: true, color: "red" } }).props,
	{
		"--sb-title-font": '"Mrs Eaves", var(--h2-font)',
		"--sb-title-size": "1.8em",
		"--sb-title-weight": "700",
		"--sb-title-variant": "normal",
		"--sb-title-style": "italic",
		"--sb-title-color": "var(--color-red)",
	},
);
t("fuente: sin comillas ni puntos y coma", appearanceCss({ text: { font: 'A"b;c' } }).props, { "--sb-text-font": '"Abc", var(--font-text)' });
t("tamaños relativos a la letra de la nota: divididos por el del texto", appearanceCss({ text: { size: 0.8 }, heading: { size: 1.2 } }).props, {
	"--sb-heading-size": "1.5em",
	"--sb-text-size": "0.8em",
});
t("valores fuera de rango o de otro tipo: se ignoran", appearanceCss({ label: { size: 0, weight: 1000, color: "nope" }, text: { size: 9 } }).props, {});

t("línea bajo los títulos: clase", appearanceCss({ heading: { lineBelow: true } }).classes, ["has-heading-line"]);
t("fondo: con margen interior", appearanceCss({ background: "#fff" }), { props: { "--sb-background": "#fff" }, classes: ["has-frame"] });
t("borde con color y sin grosor: borde (de 1 px por el CSS)", appearanceCss({ border: { color: "orange" } }), {
	props: { "--sb-border-color": "var(--color-orange)" },
	classes: ["has-border", "has-frame"],
});
t("borde de grosor 0: sin borde ni margen", appearanceCss({ border: { color: "orange", width: 0, radius: 4 } }), {
	props: { "--sb-border-color": "var(--color-orange)", "--sb-border-width": "0px", "--sb-border-radius": "4px" },
	classes: [],
});
t("barra", appearanceCss({ bar: { color: "#e69a28", width: 5 } }), { props: { "--sb-bar-color": "#e69a28", "--sb-bar-width": "5px" }, classes: ["has-bar", "has-frame"] });
t("barra vacía: nada", appearanceCss({ bar: {} }), { props: {}, classes: [] });
t("líneas y sombra", appearanceCss({ lines: { color: "red", width: 2 }, shadow: true }), {
	props: { "--sb-lines-color": "var(--color-red)", "--sb-lines-width": "2px" },
	classes: ["has-shadow"],
});
t("ancho de columna: una y dos columnas, relativo a la letra de la nota", appearanceCss({ columnWidth: 24, text: { size: 0.8 } }).props, {
	"--sb-text-size": "0.8em",
	"--sb-width-1": "30em",
	"--sb-width-2": "calc(30em * 2 + var(--size-4-8))",
});

// Paso 4a.
t("líneas de borde a borde, altura mínima, fondo de los cuadros e iconos", appearanceCss({ lines: { fullWidth: true }, minHeight: 30, boxes: { background: "muted" }, icons: true, text: { size: 1.5 } }), {
	props: { "--sb-text-size": "1.5em", "--sb-min-height": "20em", "--sb-box-background": "var(--text-muted)" },
	classes: ["has-full-lines", "has-icons"],
});
t("valores (paso 4c): su color, con la fuente del texto detrás", appearanceCss({ value: { color: "red", font: "Georgia" } }).props, {
	"--sb-value-font": '"Georgia", var(--font-text)',
	"--sb-value-color": "var(--color-red)",
});
t("texto grande (2026-12-04): su estilo, con la fuente del título detrás", appearanceCss({ large: { font: "Mrs Eaves", size: 1.3, weight: 700 } }).props, {
	"--sb-large-font": '"Mrs Eaves", var(--sb-title-font, var(--h2-font))',
	"--sb-large-size": "1.3em",
	"--sb-large-weight": "700",
});
