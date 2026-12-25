type ListFormatCtor = new (lang: string, o: { type: "conjunction" | "disjunction" }) => { format(items: string[]): string };
const ListFormat = (Intl as unknown as { ListFormat?: ListFormatCtor }).ListFormat;

/** «A, B y C» o «A, B o C», al estilo de un idioma (1.10, paso 14a). Sin `i18n`: también la usa el importador. */
export function joinList(items: string[], lang: string, type: "conjunction" | "disjunction"): string {
	return ListFormat ? new ListFormat(lang, { type }).format(items) : items.join(", ");
}
