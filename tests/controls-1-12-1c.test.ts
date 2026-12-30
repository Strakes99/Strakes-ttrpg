// 1.12, paso 1c: las piezas comunes (`segmented`, `sliderWithNumber`) y las medidas del CSS con variables de Obsidian (O6).
import { dom } from "./jsdom-dom";
import { readdirSync, readFileSync } from "node:fs";
import { segmented, sliderWithNumber, SliderNumberOptions } from "../src/ui/controls";
import { t } from "./helpers";

const doc = dom.window.document;
const host = () => doc.body.appendChild(doc.createElement("div"));
const fire = (el: HTMLElement, type: string) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true, cancelable: true }));

// ---------- Botones pegados ----------
let log: string[] = [];
const seg = segmented<"a" | "b" | "c">(
	host(),
	[
		{ value: "a", label: "A" },
		{ value: "b", label: "B" },
		{ value: "c", label: "C", blocked: { tip: "No se puede", onClick: () => log.push("bloqueado") } },
	],
	"b",
	(v) => log.push(v),
	"otra",
);
const active = () => [...seg.buttons].filter(([, b]) => b.classList.contains("is-active")).map(([k]) => k);
t("pegados: la clase común y la propia", seg.el.className, "strakes-segmented otra");
t("pegados: marcado el actual", active(), ["b"]);
for (const b of seg.buttons.values()) b.click();
t("pegados: el elegido también avisa; el bloqueado, solo de por qué", log, ["a", "b", "bloqueado"]);
seg.select("a");
t("pegados: se marca otro, y solo uno", active(), ["a"]);
const c = seg.buttons.get("c")!;
t("pegados: el bloqueado dice por qué", [c.classList.contains("is-disabled"), c.getAttribute("aria-disabled"), c.getAttribute("aria-label")], [true, "true", "No se puede"]);

// ---------- Deslizador con número ----------
const make = (extra: Partial<SliderNumberOptions> = {}) => {
	const x = { value: 50, calls: [] as string[] };
	const s = sliderWithNumber(host(), {
		min: 0,
		max: 95,
		step: 5,
		value: () => x.value,
		drag: (v) => (x.calls.push(`drag ${v}`), (x.value = v)),
		release: () => x.calls.push("release"),
		typed: (v) => (x.calls.push(`typed ${v}`), (x.value = v)),
		...extra,
	});
	const type = (text: string, leave = true) => {
		x.calls = [];
		s.number.value = text;
		fire(s.number, "input");
		if (leave) fire(s.number, "change");
		return [x.calls.join(", "), s.number.value, s.slider.value];
	};
	return { x, s, type };
};
const plain = make();
t("deslizador: empieza en su valor", [plain.s.slider.value, plain.s.number.value], ["50", "50"]);
t("número: con coma, y solo al salir", plain.type("12,5"), ["typed 12.5", "12.5", plain.s.slider.value]);
t("número: por encima, el máximo", plain.type("200").slice(0, 2), ["typed 95", "95"]);
t("número: por debajo, el mínimo", plain.type("-3").slice(0, 2), ["typed 0", "0"]);
t("número: lo que no es un número vuelve al de antes", plain.type("abc").slice(0, 2), ["", "0"]);
t("número: sin salir del campo no se aplica", plain.type("40", false)[0], "");
t("número: su propio Intro, que no acepta el diálogo", plain.s.number.classList.contains("strakes-own-enter"), true);

plain.x.calls = [];
plain.s.slider.value = "30";
fire(plain.s.slider, "input");
fire(plain.s.slider, "change");
t("deslizador: al arrastrar y al soltar", [plain.x.calls, plain.s.number.value], [["drag 30", "release"], "30"]);
const fill = (s: typeof plain.s) => s.slider.style.getPropertyValue("--slider-fill-ratio");
const half = make({ max: 100 });
t("la barra se llena hasta el tirador, al empezar", fill(half.s), "0.5");
half.type("80");
t("… al escribir", fill(half.s), "0.8");
half.s.slider.value = "25";
fire(half.s.slider, "input");
t("… y al arrastrar", fill(half.s), "0.25");
const arrow = (key: string) => plain.s.number.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, cancelable: true }));
arrow("ArrowUp");
t("flecha arriba: un paso", plain.s.number.value, "35");
arrow("ArrowDown");
arrow("ArrowDown");
t("flecha abajo: un paso", plain.s.number.value, "25");

const live = make({ whileTyping: true });
t("Ajustes: se aplica al escribir si vale", live.type("40", false), ["typed 40", "40", "40"]);
live.type("20", false);
t("Ajustes: 200 con un máximo de 95 deja 95, no 20", [live.type("200")[1], live.x.value], ["95", 95]);

const log10 = make({ min: 1, max: 1000, step: 1, scale: { min: 0, max: 300, toValue: (p) => Math.pow(10, p / 100), toPosition: (v) => Math.round(Math.log10(v) * 100) }, show: (v) => String(Math.round(v)) });
t("logarítmico: la posición sale del valor", log10.type("100"), ["typed 100", "100", "200"]);
log10.x.value = 10;
log10.s.refresh();
t("al cambiar por otro camino, los dos al día", [log10.s.slider.value, log10.s.number.value], ["100", "10"]);
log10.s.number.focus();
log10.s.number.value = "7";
log10.s.refreshNumber();
t("no toca el campo en el que se escribe", log10.s.number.value, "7");

// ---------- Una sola pieza ----------
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : f.name.endsWith(".ts") ? [`${dir}/${f.name}`] : []));
const uses = (re: RegExp) => files("src").filter((f) => re.test(readFileSync(f, "utf8")));
t("los botones pegados y los deslizadores nativos, solo en controls.ts", [uses(/["`]strakes-segmented/), uses(/type: "range", *(cls|attr)|type: "range",\s*cls/)], [["src/ui/controls.ts"], ["src/ui/controls.ts"]]);

// ---------- CSS ----------
const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
// Lo que se dibuja sobre el mapa se queda con sus medidas.
const ON_MAP = /^(\.leaflet-tooltip\.strakes-map-(tooltip|label)|\.strakes-seg-label(\.strakes-zone-label)? span)$/;
const fixed = (re: RegExp) => rules.filter((r) => re.test(r.body) && !ON_MAP.test(r.selector)).map((r) => r.selector);
t("ningún espacio fijo en px", fixed(/(?:^|[;\s])(?:padding|margin|gap|row-gap|column-gap)[a-z-]*:[^;]*(?<![\w.-])[1-9]\d*px/), []);
t("ningún grosor de letra fijo", fixed(/font-weight:\s*\d/), []);
const dimmed = rules.filter((r) => /disabled|is-locked$|is-off|is-excluded|\.strakes-(init-row|mass-row|builtin-cond)\.is-hidden$/.test(r.selector) && /(?:^|[;\s])opacity:/.test(r.body));
t("lo desactivado y lo oculto, con una sola transparencia", [dimmed.length, dimmed.filter((r) => !r.body.includes("opacity: var(--strakes-dimmed-opacity)")).map((r) => r.selector)], [15, []]);
