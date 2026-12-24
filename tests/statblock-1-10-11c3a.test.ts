// 1.10, paso 11c.3a: los fallos encontrados en la revisión de consistencia (11c.2): V1, C5, C25, guarida apagada y la
// concentración de los conjuros.
import { dom } from "./jsdom-dom";
import { setTranslateContent } from "../src/i18n";
import { readStatblock } from "../src/statblock/data";
import { derive } from "../src/statblock/compute";
import { convertMonster, legendaryGroupIndex } from "../src/statblock/import5e";
import { statblockLayout } from "../src/statblock/layout";
import { BUILTIN_TEMPLATE, isCheck, normalizeTemplate, StatblockTemplate, usesSpellNotes } from "../src/statblock/template";
import { templateUsage } from "../src/statblock/formVisibility";
import { readSpell } from "../src/spells/data";
import { spellLayout, spellValues } from "../src/spells/layout";
import { builtinSpellTemplates } from "../src/statblock/template";
import { setLocale, t } from "./helpers";

const { renderStatblock } = require("../src/statblock/render") as typeof import("../src/statblock/render");
const { BlockRender } = require("../src/statblock/blockRender") as typeof import("../src/statblock/blockRender");
(globalThis as Record<string, unknown>).createDiv = () => dom.window.document.createElement("div");

setLocale("es");
setTranslateContent(true);

const catalog = { customConditions: [], conditionOverrides: {} };
type Blocks = StatblockTemplate["blocks"];
const own = (blocks: unknown[]) => ({ ...BUILTIN_TEMPLATE, blocks: blocks as Blocks });

// ---------- V1: qué plantillas dependen de las notas de los conjuros ----------
t("V1: con Tabla de conjuros o con trucos en la de armas, también dentro de un grupo; sin ellos, no", [
	[{ type: "spellTable" }],
	[{ type: "weaponTable", cantrips: true }],
	[{ type: "group", blocks: [{ type: "weaponTable", cantrips: true }] }],
	[{ type: "weaponTable" }],
	[{ type: "section", field: "actions" }],
].map((b) => usesSpellNotes(b as Blocks)), [true, true, true, false, false]);

// ---------- V1: redibujar aparte y cambiarlo de una vez ----------
void (async () => {
	class Probe extends BlockRender {
		redraw(draw: (host: HTMLElement) => Promise<void> | void): Promise<void> {
			return super.redraw(draw);
		}
	}
	const el = dom.window.document.createElement("div");
	const probe = new Probe(el);
	const children = () => (probe as unknown as { children: unknown[] }).children.length;
	const waiting: (() => void)[] = [];
	/** Dibuja `text` y no termina hasta `finish`. */
	const slow = (text: string) =>
		probe.redraw(async (host) => {
			host.appendChild(dom.window.document.createElement("p")).textContent = text;
			await new Promise<void>((r) => waiting.push(r));
		});
	const finish = (i: number) => waiting[i]();
	const first = slow("uno");
	t("redibujar: la primera vez, en su sitio", el.textContent, "uno");
	finish(0);
	await first;
	const second = slow("dos");
	t("redibujar: mientras se dibuja lo nuevo, sigue lo de antes", el.textContent, "uno");
	finish(1);
	await second;
	t("redibujar: al terminar, se cambia; lo viejo se descarga", [el.textContent, children()], ["dos", 1]);
	const third = slow("tres");
	const fourth = slow("cuatro");
	finish(3);
	await fourth;
	finish(2);
	await third;
	t("redibujar: un dibujo viejo que termina tarde se descarta", [el.textContent, children()], ["cuatro", 1]);
	const failed = await probe.redraw(() => Promise.reject(new Error("x"))).catch(() => "error");
	t("redibujar: si falla, se queda lo que había", [failed, el.textContent, children()], ["error", "cuatro", 1]);
})();

// ---------- C5: «Casilla» en un campo que no la admite ----------
t("C5: al leer la plantilla, «Casilla» solo en Ritual y Concentración", normalizeTemplate({ name: "T", blocks: [{ type: "property", field: "ac", style: "check" }, { type: "property", field: "ritual", style: "check" }, { type: "property", field: "ac", style: "box" }] })?.blocks, [
	{ type: "property", field: "ac" },
	{ type: "property", field: "ritual", style: "check" },
	{ type: "property", field: "ac", labelAt: "above", inBox: true, subAt: "below", subDim: true },
]);
t("C5: isCheck", [isCheck({ type: "property", field: "concentration", style: "check" }), isCheck({ type: "property", field: "range", style: "check" }), isCheck({ type: "space" })], [true, false, false]);
void (async () => {
	const parent = dom.window.document.createElement("div");
	const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", ac: 15 }, "X");
	await renderStatblock({} as never, parent, statblockLayout(sb, { template: own([{ type: "property", field: "ac", style: "check" }]), catalog }), "x.md", {} as never, 1);
	t("C5: al dibujar, la propiedad sale en línea", parent.textContent?.includes("15"), true);
})();

// ---------- C25: lo que una rejilla no dibuja no cuenta (desde el 11c.4 dibuja todo menos las líneas) ----------
{
	// 11c.7a: marcada «En la tabla de armas» (antes, con «Otros ataques» en el bloque).
	const claw = { name: "Garra", kind: "actions", attack: { kind: "melee", ability: "str", weapon_table: true, damage: [{ parts: [{ dice: "1d4", type: "slashing" }] }] } };
	const sb = readStatblock({ statblock: "dnd5e-2024", name: "X", str: 10, entries: [claw, { name: "Furia", kind: "actions", text: "x" }] }, "X");
	const names = (inner: unknown[]) => statblockLayout(sb, { template: own([{ type: "section", field: "actions" }, { type: "grid", columns: 2, blocks: inner }]), catalog }).sections.map((s) => [s.key, s.entries.map((e) => e.name)]);
	t("11c.4: una tabla de armas en una rejilla se dibuja y se lleva los ataques de su sección", names([{ type: "weaponTable" }]), [["actions", ["Furia"]]]);
	t("11c.4: un bloque Entrada en una rejilla, igual", names([{ type: "entry", section: "actions", name: "Furia" }]), [["actions", ["Garra"]]]);
	t("11c.4: el formulario lo cuenta", [...templateUsage({ blocks: [{ type: "grid", columns: 1, blocks: [{ type: "section", field: "traits" }, { type: "property", field: "ac" }] }] }).sections], ["traits"]);
	t("C25: las propiedades de la rejilla, sí", [...templateUsage({ blocks: [{ type: "grid", columns: 1, blocks: [{ type: "property", field: "ac" }] }] }).fields], ["ac"]);
}

// ---------- Guarida apagada ----------
{
	const note = {
		statblock: "dnd5e-2024",
		name: "X",
		cr: "10",
		xp_lair: 9000,
		entries: [
			{ name: "Resistencia", kind: "traits", text: "x", uses: 3, uses_lair: 4, counters: [{ name: "C", uses: 1, uses_lair: 2 }], options: { items: [{ name: "O", uses: 1, uses_lair: 2 }] } },
			{ name: "Golpe", kind: "legendary_actions", text: "x" },
			{ kind: "legendary_actions", intro: true, uses: 3, uses_lair: 4 },
		],
		spellcasting: [{ name: "Conjuros", uses: 1, uses_lair: 2 }],
	};
	const read = (more: Record<string, unknown>) => {
		const sb = readStatblock({ ...note, ...more }, "X");
		const e = sb.entries[0];
		return [derive(sb).xpLair, e.uses_lair, e.counters?.[0].uses_lair, e.options?.items[0].uses_lair, sb.entries.find((x) => x.intro)?.uses_lair, sb.spellcasting[0].uses_lair].map((x) => x ?? null);
	};
	t("guarida encendida: todo cuenta", read({ lair: true }), [9000, 4, 2, 2, 4, 2]);
	t("guarida apagada: no cuenta nada de la guarida", read({}), [null, null, null, null, null, null]);
	t("guarida en un PJ (no tiene Desafío): no cuenta", read({ lair: true, pc: true }), [null, null, null, null, null, null]);
	const lay = (more: Record<string, unknown>) => statblockLayout(readStatblock({ ...note, ...more }, "X"), { template: BUILTIN_TEMPLATE, catalog });
	const totals = (l: ReturnType<typeof lay>) => [l.sections.find((s) => s.key === "traits")?.entries[0].boxes?.total, l.sections.find((s) => s.key === "legendary_actions")?.boxes?.total];
	t("guarida: casillas con ella y sin ella", [totals(lay({ lair: true })), totals(lay({}))], [[4, 4], [3, 3]]);
	const conv = (m: Record<string, unknown>) => convertMonster({ name: "Test Beast", source: "XMM", ...m }, { groups: legendaryGroupIndex([]), headings: { regionalEffects: "R" } }).data.lair;
	t("importar: con usos en la guarida, se enciende «Guarida»", [
		conv({ legendaryActionsLair: 4 }),
		conv({ trait: [{ name: "Legendary Resistance (3/Day, or 4/Day in Lair)", entries: ["x"] }] }),
		conv({ trait: [{ name: "Legendary Resistance (3/Day)", entries: ["x"] }] }),
	], [true, true, undefined]);
}

// ---------- Concentración ----------
{
	const template = builtinSpellTemplates()[0];
	const sp = (duration: unknown) => readSpell({ spell: "dnd5e-2024", duration }, "C");
	const text = (duration: unknown, withoutConcentration = false) =>
		spellValues(sp(duration), { template: withoutConcentration ? { ...template, blocks: [{ type: "property", field: "duration", withoutConcentration: true }] } : template, catalog }).duration?.value;
	const permanent = (ends?: string[]) => ({ type: "permanent", concentration: true, ...(ends ? { ends } : {}) });
	t("permanente con concentración: textos", [text(permanent()), text(permanent(["dispel"])), text(permanent(["dispel", "trigger"])), text(permanent(["dispel"]), true), text({ type: "permanent" })], [
		"Concentración, permanente",
		"Concentración, hasta que se disipe",
		"Concentración, hasta que se disipe o se desencadene",
		"Hasta que se disipe",
		"Permanente",
	]);
	const flag = (duration: unknown) => spellLayout(sp(duration), { template, catalog }).spell?.flags.concentration?.on;
	t("la concentración cuenta con tiempo y permanente; con instantánea y especial, no", [flag({ type: "timed", concentration: true }), flag(permanent()), flag({ type: "instant", concentration: true }), flag({ type: "special", concentration: true })], [true, true, false, false]);
	setLocale("en");
	t("permanente con concentración, en inglés", [text(permanent()), text(permanent(["dispel"]))], ["Concentration, permanent", "Concentration, until dispelled"]);
	setLocale("es");
}
