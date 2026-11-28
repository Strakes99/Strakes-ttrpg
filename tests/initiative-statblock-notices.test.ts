// 1.5, paso 3: avisos del tracker con el statblock de cada combatiente (inmunidades, daño, usos recuperados).
import { InitiativeTracker } from "../src/initiative/tracker";
import { readStatblock } from "../src/statblock/data";
import { setTranslateContent } from "../src/i18n";
import { clearNotices, fakePlugin, notices, setLocale, t } from "./helpers";

setLocale("es");
setTranslateContent(true);
const golem = readStatblock(
	{
		statblock: "dnd5e-2024",
		name: "Gólem",
		condition_immunities: ["charmed", "Envenenado"],
		vulnerabilities: ["cold"],
		resistances: ["fire", "piercing"],
		immunities: ["poison"],
		reactions: [{ name: "Parada", text: "x", uses: 1, uses_per: "round" }],
		bonus_actions: [{ name: "{@spell Paso brumoso}", text: "x", uses: 1, uses_per: "round" }],
	},
	"Gólem",
);
const tr = new InitiativeTracker(fakePlugin());
tr.statblockOf = (c) => (c.statblock ? golem : null);
const A = tr.add({ name: "Ana", initiative: 20, isPlayer: true, hp: 10, maxHp: 10 });
const G = tr.add({ name: "Gólem", initiative: 10, hp: 50, maxHp: 50, statblock: "S/ST-Gólem.md" });

clearNotices();
tr.addCondition(G.id, "charmed");
tr.addCondition(G.id, "poisoned");
tr.addCondition(G.id, "prone");
t("inmune: avisa y se aplica igualmente (por id o por nombre en otro idioma)", [notices(), tr.combatants.find((c) => c.id === G.id)?.conditions.map((e) => e.id)], [
	["ATENCIÓN: Gólem es inmune a Hechizado", "ATENCIÓN: Gólem es inmune a Envenenado"],
	["charmed", "poisoned", "prone"],
]);
clearNotices();
tr.addCondition(A.id, "charmed");
t("inmune: sin statblock, nada", notices(), []);

clearNotices();
tr.damage(G.id, 5);
t("daño: recuerda vulnerabilidades, resistencias e inmunidades", notices(), ["Gólem: vulnerable a Frío · resistente a Fuego, Perforante · inmune a Veneno"]);
clearNotices();
tr.damage(A.id, 1);
t("daño: sin statblock, nada", notices(), []);

tr.setCurrent(A.id);
tr.setUsed(G.id, "reactions.0", 1, true);
tr.setUsed(G.id, "bonus_actions.0", 1, true);
clearNotices();
tr.next(); // turno del Gólem
t("usos recuperados: avisa con los nombres (sin marcas)", notices().filter((n) => n.includes("recupera")), ["Gólem recupera: Parada, Paso brumoso"]);
clearNotices();
tr.next();
tr.next();
t("usos recuperados: si no había nada gastado, sin aviso", notices().filter((n) => n.includes("recupera")), []);
