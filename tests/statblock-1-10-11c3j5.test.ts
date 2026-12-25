// 1.10, paso 11c.3j5 (pedido el 2026-12-17): al elegir un bloque en el editor de plantillas, la vista previa va hasta lo que
// dibuja y lo resalta un momento, como «Seguir al campo» en los formularios; sin el contorno fijo de antes. La vista no se
// dibuja en los tests: se comprueba su código.
import { readFileSync } from "node:fs";
import { t } from "./helpers";

const view = readFileSync("src/statblock/TemplateEditorView.ts", "utf8");
const css = readFileSync("src/styles.css", "utf8");
const reveal = view.slice(view.indexOf("private revealBlock"), view.indexOf("private async renderPreview"));

t("sin el contorno fijo", [/is-tpl-selected/.test(view), /is-tpl-selected/.test(css), /highlightPreview/.test(view)], [false, false, false]);
t("va hasta él si no está a la vista, y lo resalta un momento como el formulario", [/scrollIntoView\(/.test(reveal), /addClass\("strakes-sb-flash"\)/.test(reveal), /removeClass\("strakes-sb-flash"\)/.test(reveal)], [true, true, true]);
t("al elegirlo, y uno nuevo cuando se dibuja", [/this\.revealBlock\(\);\n\t\telse this\.revealPending = b;/.test(view), /if \(chosen && chosen !== this\.block\) this\.revealPending = chosen;/.test(view), /this\.revealPending === this\.block\) \{\n\t\t\tthis\.revealPending = null;\n\t\t\tthis\.revealBlock\(\);/.test(view)], [true, true, true]);
t("el resalte no depende de la vista previa del formulario", /^\.strakes-sb-flash \{/m.test(css), true);

// Al probarlo: con su botón, como el formulario (el mismo ajuste); apagado, no se mueve, pero se resalta.
{
	const es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
	t("el botón «Seguir al bloque», en la cabecera y con el ajuste de «Seguir al campo»", [view.includes('addFollowAction(this, this.plugin, "templateEditor.followBlock", "templateEditor.unfollowBlock")'), /s\.formFollowField = !s\.formFollowField;/.test(readFileSync("src/statblock/previewActions.ts", "utf8"))], [true, true]);
	t("dice lo que hará el clic", [es["templateEditor.followBlock"], es["templateEditor.unfollowBlock"]], ["Seguir al bloque", "Dejar de seguir al bloque"]);
	t("apagado, sin desplazarse", /this\.plugin\.settings\.formFollowField && \(boxTop < top/.test(reveal), true);
}
