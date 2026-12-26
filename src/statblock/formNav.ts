/** Lo que se va a abrir en una pestaña (`WorkspaceLeaf.setViewState`). `popstate`: lo pone Obsidian al ir atrás o adelante. */
export interface OpenRequest {
	type: string;
	state?: Record<string, unknown>;
	popstate?: boolean;
}

/** La pestaña del formulario donde se va a abrir. */
export interface FormTab {
	/** La nota del formulario. */
	path: string | null;
	/** «Abrir la nota» o Escape: se sale del formulario. */
	leaving: boolean;
	/** Si la nota de esa ruta es del tipo del formulario. */
	sameKind: (path: string) => boolean;
}

/**
 * Qué hacer con lo que se abre en la pestaña de un formulario (1.11, paso 0; punto 5.16):
 *  - `form`: otra nota del mismo tipo, en su formulario;
 *  - `stay`: la nota del propio formulario, que ya está abierta: nada;
 *  - `pass`: lo demás, como lo haga Obsidian (otra nota, salir, la flecha atrás o adelante).
 */
export function formOpenAction(request: OpenRequest, tab: FormTab): "form" | "stay" | "pass" {
	const path = request.state?.file;
	if (tab.leaving || request.popstate || request.type !== "markdown" || typeof path !== "string") return "pass";
	if (path === tab.path) return "stay";
	return tab.sameKind(path) ? "form" : "pass";
}
