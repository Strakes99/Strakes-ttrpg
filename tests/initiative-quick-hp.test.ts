// 1.5.1, paso 5: el campo rápido de PG («+51» cura, «36» o «−36» daña, «T12» da temporales).
import { parseQuickHp } from "../src/initiative/tracker";
import { t } from "./helpers";

t("con +, cura", parseQuickHp("+51"), { kind: "heal", amount: 51 });
t("sin signo, daña", parseQuickHp("36"), { kind: "damage", amount: 36 });
t("con - o −, daña", [parseQuickHp("-36"), parseQuickHp("−36")], [{ kind: "damage", amount: 36 }, { kind: "damage", amount: 36 }]);
t("con T o t, temporales", [parseQuickHp("T12"), parseQuickHp("t 12")], [{ kind: "temp", amount: 12 }, { kind: "temp", amount: 12 }]);
t("T detrás y T0 (1.12)", [parseQuickHp("15t"), parseQuickHp("15 T"), parseQuickHp("T0"), parseQuickHp("0t"), parseQuickHp("t5t"), parseQuickHp("+5t")], [{ kind: "temp", amount: 15 }, { kind: "temp", amount: 15 }, { kind: "temp", amount: 0 }, { kind: "temp", amount: 0 }, null, null]);
t("con espacios alrededor", parseQuickHp("  + 7 "), { kind: "heal", amount: 7 });
t("no se entiende: vacío, cero, letras, decimales", [parseQuickHp(""), parseQuickHp("0"), parseQuickHp("+0"), parseQuickHp("abc"), parseQuickHp("5.5"), parseQuickHp("X5")], [null, null, null, null, null, null]);
