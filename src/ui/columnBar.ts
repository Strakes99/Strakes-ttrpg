import { numberLocale, T } from "../i18n";
import { parseDecimal } from "./dom";

/**
 * La barra de «Anchos de columna» (1.11, paso 4c; punto 5.7), común a las rejillas y a las tablas de conjuros y de armas del
 * editor de plantillas: un tramo por columna, con líneas que se arrastran, y debajo cada columna con su porcentaje, que se
 * puede escribir. Mover una línea solo reparte entre sus dos columnas. Trabaja con partes de 1 (`null`: la columna se ajusta a
 * su contenido y no entra en el reparto); cada bloque las guarda a su manera, sin redondear.
 */
export type Share = number | null;

/** Lo más estrecha que puede quedar una columna (salvo que ya lo fuera). */
export const MIN_SHARE = 0.05;
/** A qué distancia de un imán se pega la línea. */
const PULL = 0.012;
const MAGNETS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];

/** Los pesos, en partes que suman 1. */
export function toShares(weights: readonly Share[]): Share[] {
	const total = weights.reduce<number>((sum, w) => sum + (w ?? 0), 0);
	return weights.map((w) => (w === null ? null : w / total));
}

/**
 * Las partes, en los pesos más sencillos que las dan exactas («1 2», no 33 y 67); si no los hay (hasta 100, lo que admite una
 * plantilla), en porcentajes sin redondear.
 */
export function toWeights(shares: readonly Share[]): Share[] {
	const numbers = shares.filter((s): s is number => s !== null);
	for (let d = 1; d <= 1200; d++) {
		const whole = numbers.map((s) => Math.round(s * d));
		if (whole.some((w) => w > 100)) break;
		if (whole.every((w, i) => w > 0 && Math.abs(w / d - numbers[i]) < 1e-9)) return shares.map((s) => (s === null ? null : Math.round(s * d)));
	}
	return shares.map((s) => (s === null ? null : s * 100));
}

/** La columna con la que reparte `i`: la siguiente que no se ajusta al contenido o, en la última, la anterior. */
export function partnerOf(shares: readonly Share[], i: number): number {
	for (let j = i + 1; j < shares.length; j++) if (shares[j] !== null) return j;
	for (let j = i - 1; j >= 0; j--) if (shares[j] !== null) return j;
	return -1;
}

/** `i` pasa a medir `share`, y `j` se queda con lo que sobra de las dos. */
export function withShare(shares: readonly Share[], i: number, j: number, share: number): Share[] {
	const sum = (shares[i] ?? 0) + (shares[j] ?? 0);
	const min = Math.min(MIN_SHARE, sum / 2);
	const now = Math.min(sum - min, Math.max(min, share));
	return shares.map((s, k) => (k === i ? now : k === j ? sum - now : s));
}

/** Al arrastrar: de 1 % en 1 %, con imanes (de cualquiera de las dos columnas) en mitades, tercios, cuartos y partes iguales. */
export function snapShare(shares: readonly Share[], i: number, j: number, share: number, magnets: boolean): number {
	const sum = (shares[i] ?? 0) + (shares[j] ?? 0);
	if (magnets) {
		const marks = [...MAGNETS, 1 / shares.filter((s) => s !== null).length].flatMap((m) => [m, sum - m]).concat(sum / 2);
		const near = marks.filter((m) => m > 0 && m < sum).sort((a, b) => Math.abs(a - share) - Math.abs(b - share))[0];
		if (near !== undefined && Math.abs(near - share) <= PULL) return near;
	}
	return Math.round(share * 100) / 100;
}

/** Lo escrito en un porcentaje; con decimales, la fracción que se enseña así («33,3», un tercio exacto). */
export function readPercent(text: string): number | null {
	const n = parseDecimal(text.replace("%", "").trim());
	if (!Number.isFinite(n) || n <= 0) return null;
	if (!Number.isInteger(n))
		for (let d = 3; d <= 12; d++) {
			const k = Math.round((n / 100) * d);
			if (k > 0 && Math.abs((k / d) * 100 - n) < 0.05) return k / d;
		}
	return n / 100;
}

/** `i` se ajusta a su contenido (las demás se reparten su sitio) o vuelve al reparto con `share` (sin él, una parte igual). */
export function withAuto(shares: readonly Share[], i: number, auto: boolean, share?: number): Share[] {
	const others = shares.filter((s, k) => s !== null && k !== i).length;
	const own = auto ? null : others ? Math.min(0.9, share ?? 1 / (others + 1)) : 1;
	const rest = shares.reduce<number>((sum, s, k) => sum + (k === i ? 0 : (s ?? 0)), 0);
	return shares.map((s, k) => (k === i ? own : s === null ? null : (s / rest) * (1 - (own ?? 0))));
}

const percent = (s: number) => new Intl.NumberFormat(numberLocale(), { maximumFractionDigits: 1 }).format(s * 100);

export interface BarColumn {
	name: string;
	/** Lo que pone en su tramo (la cabecera de la tabla); sin él, su nombre. */
	label?: string;
	/** De ancho fijo (P, R y C): ocupa su sitio en la barra, pero no reparte ni tiene fila. Su parte es `null`. */
	fixed?: boolean;
	/** La plantilla la enseña, pero la nota de la vista previa no la tiene: en gris; su sitio lo ocupa la de delante. */
	absent?: boolean;
}

export interface ColumnBarOptions {
	columns: readonly BarColumn[];
	shares: readonly Share[];
	/** Lo que ocupa de la barra (partes de 1) cada columna que no reparte; sin saberlo, lo que mida su texto. */
	sizes: readonly Share[];
	readOnly: boolean;
	/** Mientras se arrastra o se escribe: se ve en la vista previa, sin paso de deshacer; `done`, al terminar. */
	live: (shares: Share[]) => void;
	done: () => void;
	/** «Ajustar al contenido», una casilla por columna; sin ella, no sale. */
	auto?: (i: number, on: boolean) => void;
}

export interface ColumnBar {
	el: HTMLElement;
	/** Se está moviendo una línea: no se rehace. */
	busy: () => boolean;
	/** Las mismas columnas, con otros anchos (la vista previa se ha vuelto a dibujar o mide otra cosa). */
	update: (shares: readonly Share[], sizes: readonly Share[]) => void;
}

export function columnBar(el: HTMLElement, o: ColumnBarOptions): ColumnBar {
	let shares = [...o.shares];
	let sizes = [...o.sizes];
	let dragging = false;
	let pressed = false;
	const wrap = el.createDiv("strakes-col-widths");
	const bar = wrap.createDiv("strakes-col-bar");
	const segments: HTMLElement[] = [];
	const inputs = new Map<number, HTMLInputElement>();
	const handles: { el: HTMLElement; left: number }[] = [];
	const show = () => {
		shares.forEach((s, i) => {
			const c = o.columns[i];
			const text = s !== null ? `${percent(s)} %` : T(c.fixed ? "templateEditor.opt.widthFixed" : "templateEditor.opt.widthAutoShort");
			segments[i].setAttr("aria-label", `${c.name}: ${text}${c.absent ? ` (${T("templateEditor.opt.widthMissing")})` : ""}`);
			const size = sizes[i] ?? null;
			segments[i].setCssProps(s !== null ? { "--strakes-col-share": String(s * 100) } : { "--strakes-col-size": size === null ? "auto" : `${size * 100}%` });
			const input = inputs.get(i);
			if (input) input.value = s === null ? "" : percent(s);
		});
		for (const h of handles) h.el.setAttr("aria-valuenow", String(Math.round((shares[h.left] ?? 0) * 100)));
	};
	const change = (next: Share[]) => {
		if (next.every((s, i) => s === shares[i])) return false;
		shares = next;
		o.live(shares);
		show();
		return true;
	};
	const handle = (left: number, right: number) => {
		const h = bar.createDiv({
			cls: "strakes-col-handle",
			attr: { role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": T("templateEditor.opt.widthLine", { left: o.columns[left].name, right: o.columns[right].name }) },
		});
		handles.push({ el: h, left });
		h.addEventListener("pointerdown", (down) => {
			if (down.button !== 0) return;
			down.preventDefault();
			h.focus();
			h.setPointerCapture(down.pointerId);
			h.addClass("is-dragging");
			dragging = true;
			const from = shares[left] ?? 0;
			const width = segments.reduce((sum, s, i) => sum + (shares[i] === null ? 0 : s.getBoundingClientRect().width), 0);
			let changed = false;
			const move = (e: PointerEvent) => {
				if (!width || (!changed && e.clientX === down.clientX)) return;
				if (change(withShare(shares, left, right, snapShare(shares, left, right, from + (e.clientX - down.clientX) / width, !e.shiftKey)))) changed = true;
			};
			const up = () => {
				h.removeEventListener("pointermove", move);
				h.removeEventListener("pointerup", up);
				h.removeEventListener("pointercancel", up);
				h.removeClass("is-dragging");
				dragging = false;
				if (changed) o.done();
			};
			h.addEventListener("pointermove", move);
			h.addEventListener("pointerup", up);
			h.addEventListener("pointercancel", up);
		});
		// Con el teclado, sin imanes: 1 % (5 % con Mayús). Manteniendo la tecla, un solo paso de deshacer.
		const end = () => {
			if (!pressed) return;
			pressed = false;
			o.done();
		};
		h.addEventListener("keydown", (e) => {
			if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
			e.preventDefault();
			const step = (e.shiftKey ? 0.05 : 0.01) * (e.key === "ArrowLeft" ? -1 : 1);
			if (change(withShare(shares, left, right, snapShare(shares, left, right, (shares[left] ?? 0) + step, false)))) pressed = true;
		});
		h.addEventListener("keyup", end);
		h.addEventListener("blur", end);
	};
	const list = wrap.createDiv("strakes-col-list");
	let before = -1;
	shares.forEach((s, i) => {
		const c = o.columns[i];
		// Una línea en cada borde: con una columna que no reparte en medio, los dos mueven lo mismo y ella va detrás.
		const after = shares.findIndex((x, k) => k >= i && x !== null);
		if (before >= 0 && after >= 0 && !o.readOnly) handle(before, after);
		if (s !== null) before = i;
		segments.push(bar.createDiv({ cls: `strakes-col-segment${s === null ? " is-auto" : ""}${c.fixed ? " is-fixed" : ""}${c.absent ? " is-absent" : ""}`, text: c.label ?? c.name }));
		if (c.fixed) return;
		const line = list.createDiv("strakes-col-line");
		line.createSpan({ cls: "strakes-col-name", text: c.name });
		if (c.absent) line.createSpan({ cls: "strakes-col-absent", text: T("templateEditor.opt.widthMissing") });
		const input = line.createEl("input", { type: "text", cls: "strakes-col-input", attr: { inputmode: "decimal", "aria-label": T("templateEditor.opt.widthOf", { name: c.name }) } });
		inputs.set(i, input);
		line.createSpan({ cls: "strakes-col-unit", text: "%" });
		const partner = partnerOf(shares, i);
		input.disabled = o.readOnly || s === null || partner < 0;
		input.addEventListener("change", () => {
			const n = readPercent(input.value);
			if (n !== null && change(withShare(shares, i, partner, n))) o.done();
			else show();
		});
		if (!o.auto) return;
		const label = line.createEl("label", "strakes-col-auto");
		const check = label.createEl("input", { type: "checkbox" });
		check.checked = s === null;
		check.disabled = o.readOnly;
		check.addEventListener("change", () => o.auto?.(i, check.checked));
		label.appendText(T("templateEditor.opt.widthAuto"));
	});
	show();
	return {
		el: wrap,
		busy: () => dragging || pressed,
		update: (next, nextSizes) => {
			const same = (a: readonly Share[], b: readonly Share[]) => a.every((x, i) => Math.abs((x ?? 0) - (b[i] ?? 0)) < 1e-4);
			// Sin cambios, nada: podría haber un porcentaje a medio escribir.
			if (same(next, shares) && same(nextSizes, sizes)) return;
			shares = [...next];
			sizes = [...nextSizes];
			show();
		},
	};
}
