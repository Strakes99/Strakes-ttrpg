// 1.10, paso 10b: el color de cada condición en sus enlaces (maqueta 14): los tonos para leerse y la clase del body.
import { dom } from "./jsdom-dom";
import { applyConditionColorClass, contrast, readableTones } from "../src/links/conditionColors";
import { BUILTIN_CONDITIONS } from "../src/initiative/conditions";
import { t } from "./helpers";

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const WHITE: [number, number, number] = [255, 255, 255];
const DARK: [number, number, number] = [0x1e, 0x1e, 0x1e];

// Los de la maqueta (14.2), con un margen de 5 por canal (la maqueta se hizo con un poco más de margen que 4,5).
const near = (a: string, b: string) => rgb(a).every((v, i) => Math.abs(v - rgb(b)[i]) <= 5);
const MOCKUP: [string, string, string][] = [
	["#868e96", "#71777e", "#868e96"],
	["#c92a2a", "#c92a2a", "#d76161"],
	["#dee2e6", "#737678", "#dee2e6"],
	["#4dabf7", "#377bb2", "#4dabf7"],
	["#e64980", "#ca4071", "#e74d83"],
	["#f08c00", "#ad6500", "#f08c00"],
	["#9c36b5", "#9c36b5", "#b66ac8"],
	["#a9714b", "#9f6a47", "#ae7a56"],
	["#fcc419", "#92720e", "#fcc419"],
	["#748ffc", "#5a70c5", "#748ffc"],
];
t(
	"tonos: los de la maqueta",
	MOCKUP.map(([c, light, dark]) => {
		const tones = readableTones(c);
		return [near(tones.light, light), near(tones.dark, dark)];
	}),
	MOCKUP.map(() => [true, true]),
);
t(
	"tonos: todas las condiciones se leen (contraste de 4,5 o más) en los dos modos",
	BUILTIN_CONDITIONS.filter((c) => c.color.startsWith("#")).every((c) => {
		const tones = readableTones(c.color);
		return contrast(rgb(tones.light), WHITE) >= 4.5 && contrast(rgb(tones.dark), DARK) >= 4.5;
	}),
	true,
);
t("tonos: si ya se lee, el mismo", readableTones("#c92a2a").light, "#c92a2a");
t("tonos: «#rgb» y lo que no es hexadecimal", [readableTones("#fff").dark, readableTones("var(--color-red)")], ["#ffffff", { light: "var(--color-red)", dark: "var(--color-red)" }]);

// La clase del body: una sola, la del ajuste; «No», ninguna.
(dom.window.HTMLElement.prototype as unknown as Record<string, unknown>).toggleClass = function (this: HTMLElement, c: string, on: boolean) {
	this.classList.toggle(c, on);
};
const body = dom.window.document.createElement("body");
const classes = () => [...body.classList].sort();
applyConditionColorClass(body, "statblocks");
const a = classes();
applyConditionColorClass(body, "all");
const b = classes();
applyConditionColorClass(body, "");
t("body: la clase del ajuste", [a, b, classes()], [["strakes-cond-colors-statblocks"], ["strakes-cond-colors-all"], []]);
