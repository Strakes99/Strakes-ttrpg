// 1.8, paso 5: formulario de conjuros. Qué campos muestra cada plantilla de serie (lo demás va a «No se muestran en
// esta plantilla») y el borrador con las propiedades de conjuro (limpieza, orden y las ajenas detrás al guardar).
import type StrakesTTRPG from "../src/main";
import { normalizeSpellDraft, SPELL_KEYS } from "../src/spells/data";
import { SpellFormVis, spellShownBy, spellTemplateUsage } from "../src/statblock/formVisibility";
import { cleanDraft, draftFromFrontmatter, writeDraft } from "../src/statblock/notes";
import { builtinSpellTemplates, StatblockTemplate } from "../src/statblock/template";
import { t } from "./helpers";

const ALL: SpellFormVis[] = [
	"always",
	"level",
	"school",
	"ritual",
	"castingTime",
	"trigger",
	"range",
	"area",
	"targets",
	"components",
	"materials",
	"duration",
	"concentration",
	"description",
	"higherLevel",
	"attack",
	"save",
	"damage",
	"healing",
	"conditions",
	"origin",
	"book",
];
const hidden = (tpl: Pick<StatblockTemplate, "blocks">) => {
	const u = spellTemplateUsage(tpl);
	return ALL.filter((v) => !spellShownBy(u, v));
};
const builtin = (id: string) => builtinSpellTemplates().find((x) => x.id === id) as StatblockTemplate;
const effects = ["attack", "save", "damage", "healing", "conditions", "origin"];

t("2024: sin efectos, origen ni libro (el ritual, por el tiempo de lanzamiento; el área y los materiales, por sus campos)", hidden(builtinSpellTemplates()[0]), [...effects, "book"]);
t("2014: igual (el ritual, por la línea de nivel)", hidden(builtin("spell-dnd5e-2014")), [...effects, "book"]);
t("Compacta: con el libro", hidden(builtin("spell-compact")), effects);
t("Tarjeta: sin escuela (no lleva línea de nivel)", hidden(builtin("spell-card")), ["school", "targets", ...effects, "book"]);
t("sin nada: solo lo de siempre", hidden({ blocks: [] }), ALL.filter((v) => v !== "always"));
t(
	"opciones: sin desencadenante, área ni materiales en sus campos, esos se van",
	hidden({
		blocks: [
			{ type: "property", field: "castingTime", withTrigger: false },
			{ type: "property", field: "range", rangeArea: "none" },
			{ type: "property", field: "components", withMaterials: false },
		],
	}).filter((v) => ["castingTime", "trigger", "range", "area", "components", "materials", "ritual"].includes(v)),
	["ritual", "trigger", "area", "materials"],
);
t("concentración: con el campo de duración o el suyo", [hidden({ blocks: [{ type: "property", field: "duration" }] }).includes("concentration"), hidden({ blocks: [{ type: "property", field: "concentration" }] }).includes("concentration")], [false, false]);

t(
	"cleanDraft de conjuro: solo sus propiedades, en su orden, sin lo vacío del formulario (tiempo, daño, curación)",
	cleanDraft({ name: "Rayo", tags: ["x"], spell: "dnd5e-2024", level: 0, casting_time: [{}], damage: [{ parts: [] }], healing: {}, components: ["v"], ritual: false }, SPELL_KEYS),
	{ spell: "dnd5e-2024", name: "Rayo", level: 0, components: ["v"] },
);
t("draftFromFrontmatter de conjuro: sin las ajenas", Object.keys(draftFromFrontmatter({ spell: "dnd5e-2024", tags: ["x"], statblock: "y", school: "evocation" }, SPELL_KEYS)), ["spell", "school"]);
{
	const fm: Record<string, unknown> = { tags: ["conjuro"], level: 3, name: "Viejo", spell: "dnd5e-2024" };
	const plugin = {
		app: { fileManager: { processFrontMatter: (_f: unknown, fn: (fm: Record<string, unknown>) => void) => Promise.resolve(fn(fm)) } },
	} as unknown as StrakesTTRPG;
	void writeDraft(plugin, {} as never, { spell: "dnd5e-2024", name: "Bola de Fuego", level: 3, school: "evocation" }, SPELL_KEYS).then(() => {
		t("writeDraft de conjuro: en orden y las ajenas detrás", Object.keys(fm), ["spell", "name", "level", "school", "tags"]);
	});
}

// Revisión del paso 8: lo que readSpell acepta escrito de otra manera pasa al formato del formulario (antes, el formulario
// lo enseñaba vacío y lo borraba al guardar otro cambio).
{
	const d: Record<string, unknown> = {
		components: ["V", "S", "M"],
		save: "DEX",
		ritual: "yes",
		materials: ["a bit of fleece", { text: "a diamond", cost: "300 gp", consumed: "true" }],
		duration: { type: "timed", amount: 1, unit: "minute", concentration: "yes" },
		healing: { dice: "2d8", mod: "true" },
	};
	normalizeSpellDraft(d);
	t("normalizeSpellDraft: minúsculas, materiales sueltos como objeto y «yes»/«true» como true", d, {
		components: ["v", "s", "m"],
		save: ["dex"],
		ritual: true,
		materials: [{ text: "a bit of fleece" }, { text: "a diamond", required: true }],
		duration: { type: "timed", amount: 1, unit: "minute", concentration: true },
		healing: [{ parts: [{ dice: "2d8", mod: true }] }],
	});
	const once = JSON.stringify(d);
	normalizeSpellDraft(d);
	t("normalizeSpellDraft: dos veces, igual", JSON.stringify(d), once);
	const m: Record<string, unknown> = { materials: "a feather" };
	normalizeSpellDraft(m);
	t("normalizeSpellDraft: un material suelto como texto", m.materials, [{ text: "a feather" }]);
	// Segunda revisión del paso 8.
	const more: Record<string, unknown> = {
		materials: { text: "a gem", consumed: "yes" },
		duration: { type: "permanent", ends: ["Dispel", "TRIGGER"] },
		damage: [{ parts: [{ dice: "1d6", type: "fire", mod: "yes" }] }],
	};
	normalizeSpellDraft(more);
	t("normalizeSpellDraft: material suelto como objeto, «ends» en minúsculas, «+ caract.» del daño", more, {
		materials: [{ text: "a gem", required: true }],
		duration: { type: "permanent", ends: ["dispel", "trigger"] },
		damage: [{ parts: [{ dice: "1d6", type: "fire", mod: true }] }],
	});
}
