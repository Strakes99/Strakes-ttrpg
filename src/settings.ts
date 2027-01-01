import { resetArrow } from "./ui/settingRows";
import { App, ButtonComponent, ColorComponent, debounce, PluginSettingTab, RGB, Setting, SettingDefinitionItem, SettingDefinitionPage, SettingGroupItem, setIcon, setTooltip } from "obsidian";
import { notify } from "./ui/notify";
import { setTranslateContent, T, TC, TranslationKey } from "./i18n";
import type StrakesTTRPG from "./main";
import { DEFAULT_SETTINGS, EncounterGroupIgnore } from "./types";
import { ConditionModal, deleteCustomCondition, renderConditionIcon } from "./initiative/conditionUi";
import { allConditions, CC_BY_URL, customInfo, SRD_URL } from "./initiative/conditions";
import { sliderWithNumber } from "./ui/controls";
import { confirmDialog } from "./ui/modals";
import { unitOptions } from "./map/mapData";
import { importStatblocks } from "./statblock/importUi";
import { importSpells } from "./spells/importUi";
import { createSpellBase } from "./spells/base";
import { createBestiaryBase, createPcBase } from "./statblock/bestiary";
import { allSpellTemplates, allTemplates } from "./statblock/template";
import { openTemplateEditor } from "./statblock/TemplateEditorView";
import { armorAcText } from "./statblock/armor";
import { allArmors, allMasteries, allProperties, allWeapons } from "./statblock/equipment";
import { ArmorModal, deleteFromList, renderBuiltinGrid, RuleModal, WeaponModal } from "./statblock/equipmentUi";
import { LINK_KIND_LABEL, LINK_KINDS } from "./links/linkColors";
import { DAMAGE_COLOR_DEFAULTS, DAMAGE_SETTING_KEYS, DamageSettingKey } from "./statblock/damageColors";
import type { LinkKind } from "./links/linkTags";

/** El color de enlace (o de enlace roto) del tema en ese documento, para mostrarlo en el selector mientras no se elija otro. */
function themeLinkColor(doc: Document, broken: boolean): RGB | null {
	const probe = doc.body.createSpan({ cls: broken ? "strakes-link-probe is-unresolved" : "strakes-link-probe" });
	const color = doc.defaultView?.getComputedStyle(probe).color ?? "";
	probe.remove();
	if (!color) return null;
	// Pintado en un píxel: vale para cualquier forma del color (rgb(), oklch(), color(srgb …) de un color-mix() del tema…).
	// El lienzo, suelto (`createEl` global): `doc.createEl` lo metía en el documento, que lanzaba un error y dejaba sin
	// funcionar toda la ventana de ajustes (1.9.0). Y, pase lo que pase, sin color del tema en vez de un error.
	try {
		const canvas = createEl("canvas", { attr: { width: 1, height: 1 } });
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) return null;
		ctx.fillStyle = color;
		ctx.fillRect(0, 0, 1, 1);
		const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
		return { r, g, b };
	} catch (e) {
		console.error("Strakes TTRPG: could not read the theme's link color", e);
		return null;
	}
}

/** Claves de «Ignorar al agrupar los iguales»: `groupIgnore:<campo>` (`encounterGroupIgnore`). */
const GROUP_IGNORE: (keyof EncounterGroupIgnore)[] = ["statblock", "isPlayer", "hidden", "hp", "maxHp", "tempHp", "initiative", "conditions", "used", "unmarked"];

/** Primera línea con texto de una descripción en Markdown, sin marcas de formato (para la lista). */
function firstLine(markdown: string): string {
	const line = markdown.split("\n").find((l) => l.trim()) ?? "";
	return line.replace(/^#+\s*/, "").replace(/\*\*|__|\*|`/g, "").trim();
}

/**
 * Una carpeta escrita en los ajustes, sin la «/» final. En la de los mapas, «/» es la raíz de la bóveda, porque vacía es la
 * carpeta de la imagen (1.11, 4.4); en las demás, la raíz es vacía.
 */
export function folderValue(key: string, value: string): string {
	const folder = value.trim().replace(/\/+$/, "");
	return key === "mapFolder" && !folder && value.trim() ? "/" : folder;
}

let rowNames = 0;

/**
 * Un botón que se llama igual en varias filas («Crear base», «Importar…», «Abrir»): los lectores de pantalla leen también el
 * nombre de su fila (1.12, 4.10). Con `aria-labelledby` y no `aria-label`, que en Obsidian saca un aviso al pasar el ratón.
 */
function withRowName(setting: Setting, b: ButtonComponent): ButtonComponent {
	const id = `strakes-row-${++rowNames}`;
	setting.nameEl.id = `${id}-name`;
	b.buttonEl.id = `${id}-button`;
	b.buttonEl.setAttr("aria-labelledby", `${id}-button ${id}-name`);
	return b;
}

/**
 * Pestaña de ajustes con la API declarativa de Obsidian 1.13 (`getSettingDefinitions`):
 * Obsidian dibuja los controles, los incluye en su buscador de ajustes y lee y escribe los
 * valores con `getControlValue` / `setControlValue`. Las partes a medida (cuadrícula de
 * condiciones, condiciones personalizadas, iconos SVG) usan `render`. Para volver a
 * dibujar la pestaña tras un cambio de estructura se llama a `this.update()`.
 */
export class StrakesSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: StrakesTTRPG,
	) {
		super(app, plugin);
		// Las opciones de los desplegables de plantillas se guardan al hacer los ajustes: una plantilla nueva, borrada o
		// renombrada en el editor no salía hasta reiniciar Obsidian (visto por el desarrollador el 2026-12-07).
		let templates = this.templateList();
		plugin.registerEvent(
			plugin.events.on("settings", () => {
				const now = this.templateList();
				if (now === templates) return;
				templates = now;
				this.update();
			}),
		);
	}

	/** Las plantillas de statblock y de conjuro, con su nombre, en una línea (para saber si la lista cambió). */
	private templateList(): string {
		const s = this.plugin.settings;
		return JSON.stringify([allTemplates(s), allSpellTemplates(s)].map((list) => list.map((t) => [t.id, t.name])));
	}

	/**
	 * Guarda cada cambio de un control y avisa a las vistas abiertas (pantalla de jugadores,
	 * iniciativa, mapas) para que se actualicen al momento.
	 */
	getControlValue(key: string): unknown {
		const g = /^groupIgnore:(.+)$/.exec(key);
		if (g) return this.plugin.settings.encounterGroupIgnore[g[1] as keyof EncounterGroupIgnore];
		if (key === "initiativeFormat") return this.plugin.settings.lastInitiativeDisplay;
		return super.getControlValue(key);
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const g = /^groupIgnore:(.+)$/.exec(key);
		if (g) {
			this.plugin.settings.encounterGroupIgnore[g[1] as keyof EncounterGroupIgnore] = value === true;
			await this.save();
			return;
		}
		// Lista o Tarjetas (1.12, paso 5): el tracker solo las muestra o las oculta. Cambia qué ajustes se pueden tocar.
		if (key === "initiativeFormat") {
			const s = this.plugin.settings;
			s.lastInitiativeDisplay = value === "cards" ? "cards" : "overlay";
			if (s.initiativeDisplay !== "off") s.initiativeDisplay = s.lastInitiativeDisplay;
			await this.save();
			this.update();
			return;
		}
		if ((key === "mapFolder" || key === "statblockFolder" || key === "pcFolder" || key === "spellFolder") && typeof value === "string") value = folderValue(key, value);
		(this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
		if (key === "translateContent") setTranslateContent(value === true);
		await this.save();
		// El color de cada condición (1.10, paso 10b): una clase del `body` de cada ventana.
		if (key === "conditionLinkColors") this.plugin.applyLinkColors();
		// Los nombres de las condiciones del SRD de esta pestaña cambian de idioma.
		if (key === "translateContent") this.update();
	}

	private async save(): Promise<void> {
		await this.plugin.saveSettings();
		this.plugin.events.trigger("settings");
	}

	getSettingDefinitions(): SettingDefinitionItem<string>[] {
		/** Número entero dentro de un rango (píxeles; o segundos, la duración de los avisos); fuera de él, Obsidian muestra el error y no lo guarda. */
		const px = (key: "cardSize" | "cardGap" | "initiativeTextSize" | "attunementLimit" | "noticeDuration", min: number, max: number) => ({
			type: "number" as const,
			key,
			// Al vaciar el campo, su valor por defecto; sin él, Obsidian guarda 0 (1.11, 4.2).
			defaultValue: DEFAULT_SETTINGS[key],
			min,
			max,
			step: 1,
			validate: (v: number) =>
				!Number.isInteger(v) || v < min || v > max ? T("settings.aWholeNumberBetweenAnd", { min, max }) : undefined,
		});
		// Cada sección es una página de los ajustes (1.4): la API de Obsidian no tiene secciones plegables, y
		// así la lista no queda tan agrupada. La atribución del SRD va al final de todo, fuera de las páginas.
		/** Lo que solo sirve para el otro formato de la iniciativa, desactivado. */
		const cards = () => this.plugin.settings.lastInitiativeDisplay === "cards";
		// El reparto (1.12, paso 5): cada ajuste, donde se nota su efecto; lo que afecta a varias partes, arriba. Primero, lo que
		// se usa durante la partida; después, lo que se usa para prepararla.
		return [
			// Generales, arriba y sin título (O2).
			{
				type: "group",
				items: [
					{ name: T("settings.translateContent"), desc: T("settings.translateContentDesc"), control: { type: "toggle", key: "translateContent" } },
					{ name: T("settings.noticeDuration"), desc: T("settings.noticeDurationDesc"), control: px("noticeDuration", 0, 600) },
					{ name: T("settings.noticeHistory"), desc: T("settings.noticeHistoryDesc"), control: { type: "toggle", key: "noticeHistory" } },
					{
						name: T("settings.svgIconsForMarkersAnd"),
						desc: this.iconsDescription(),
						render: (setting) => {
							const icons = this.plugin.icons;
							setting
								.addButton((b) => b.setButtonText(T("settings.importSvg")).onClick(() => this.plugin.importIcons(() => this.update())))
								.addButton((b) => b.setButtonText(T("settings.openFolder")).onClick(() => icons.openFolder()))
								.addButton((b) =>
									b.setButtonText(T("settings.reload")).onClick(async () => {
										await this.plugin.reloadIcons();
										this.update();
									}),
								);
						},
					},
				],
			},
			{
				type: "page",
				name: T("settings.initiative"),
				desc: T("settings.initiativePageDesc"),
				items: [
					{
						type: "group",
						items: [
							{
								name: T("settings.hpButtons"),
								desc: T("settings.hpButtonsDesc"),
								control: { type: "toggle", key: "hpButtons" },
							},
							{
								name: T("settings.removeDefeated"),
								desc: T("settings.removeDefeatedDesc"),
								control: { type: "toggle", key: "removeDefeated" },
							},
							{
								name: T("settings.pcInitiative"),
								desc: T("settings.pcInitiativeDesc"),
								control: { type: "dropdown", key: "pcInitiative", options: { empty: T("settings.pcInitiativeEmpty"), roll: T("settings.pcInitiativeRoll") } },
							},
						],
					},
					{
						type: "group",
						heading: T("settings.encountersHeading"),
						items: [
							{
								name: T("settings.encounters"),
								desc: T("settings.encountersDesc"),
								render: (setting: Setting) => {
									setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.encountersButton")).onClick(() => void this.plugin.openEncounters()));
								},
							},
							{
								// Los anchos que se arrastran en las tablas de encuentros, otra vez los de por defecto (2026-11-28).
								name: T("settings.encounterWidths"),
								desc: T("settings.encounterWidthsDesc"),
								render: (setting: Setting) => {
									setting.addButton((b) =>
										b.setButtonText(T("settings.encounterWidthsButton")).onClick(async () => {
											// Varios valores a la vez: se confirma si hay alguno cambiado (Z14).
											if (Object.keys(this.plugin.settings.encounterColumnWidths).length && !(await confirmDialog(this.app, T("settings.encounterWidths"), T("settings.encounterWidthsConfirm"), T("settings.encounterWidthsButton")))) return;
											this.plugin.settings.encounterColumnWidths = {};
											await this.save();
											notify(T("settings.encounterWidthsDone"));
										}),
									);
								},
							},
						],
					},
					// Reglas de «Agrupar los iguales» (2026-11-28): todo en positivo, marcado = se ignora.
					{
						type: "group",
						heading: T("settings.groupIgnore"),
						items: [
							{ name: T("settings.groupIgnoreHow"), desc: T("settings.groupIgnoreHowDesc") },
							...GROUP_IGNORE.map((k) => ({
								name: T(`settings.groupIgnore_${k}` as TranslationKey),
								...(k === "initiative" || k === "unmarked" ? { desc: T(`settings.groupIgnore_${k}Desc` as TranslationKey) } : {}),
								control: { type: "toggle" as const, key: `groupIgnore:${k}` },
							})),
						],
					},
				],
			},
			{
				type: "page",
				name: T("settings.conditions"),
				desc: T("settings.conditionsPageDesc"),
				items: [{ type: "group", items: [
					{
						name: T("settings.basicRulesConditions"),
						desc: T("settings.clickOneToFullyEdit"),
						render: (setting) => this.renderBuiltinConditions(setting),
					},
					{
						name: T("settings.customConditions"),
						desc: T("settings.theyAreAddedToThe"),
						render: (setting) => {
							setting.addButton((b) =>
								b
									.setButtonText(T("settings.newCondition"))
									.setCta()
									.onClick(() => new ConditionModal(this.app, this.plugin, { kind: "custom", cond: null }).open()),
							);
						},
					},
				] },
				// Una fila por condición personalizada: editar con el lápiz, eliminar con la papelera de la lista.
				{
					type: "list",
					visible: () => this.plugin.settings.customConditions.length > 0,
					onDelete: (index) => void this.deleteCustomCondition(index),
					items: this.plugin.settings.customConditions.map((cond) => ({
						name: cond.name,
						desc: firstLine(cond.description),
						render: (setting: Setting) => {
							setting.settingEl.addClass("strakes-custom-cond-row");
							// La fila puede reutilizarse en update(): sin duplicar el icono.
							setting.nameEl.querySelector(".strakes-custom-cond-icon")?.remove();
							const iconEl = createSpan({ cls: "strakes-custom-cond-icon" });
							renderConditionIcon(iconEl, customInfo(cond));
							setting.nameEl.prepend(iconEl);
							setting.addExtraButton((b) =>
								b
									.setIcon("pencil")
									.setTooltip(T("settings.edit"))
									.onClick(() => new ConditionModal(this.app, this.plugin, { kind: "custom", cond }).open()),
							);
						},
					})),
				}],
			},
			{
				type: "page",
				name: T("settings.playerScreen"),
				desc: T("settings.playerScreenPageDesc"),
				items: [
					{
						type: "group",
						items: [
							{ name: T("settings.backgroundColor"), control: { type: "color", key: "playerBackground", defaultValue: DEFAULT_SETTINGS.playerBackground } },
							{
								name: T("settings.fontSize"),
								desc: T("settings.baseTextSizeOfThe"),
								control: { type: "slider", key: "playerFontSize", defaultValue: DEFAULT_SETTINGS.playerFontSize, min: 12, max: 48, step: 1 },
							},
						],
					},
					{
						type: "group",
						heading: T("settings.initiative"),
						items: [
							{
								name: T("settings.initiativeFormat"),
								control: { type: "dropdown", key: "initiativeFormat", options: { overlay: T("initiativeView.list"), cards: T("initiativeView.cards") } },
							},
							{
								name: T("settings.listPosition"),
								control: {
									type: "dropdown",
									key: "overlayPosition",
									disabled: cards,
									options: {
										"top-left": T("settings.topLeft"),
										"top-right": T("settings.topRight"),
										"bottom-left": T("settings.bottomLeft"),
										"bottom-right": T("settings.bottomRight"),
									},
								},
							},
							{
								name: T("settings.textSize"),
								desc: T("settings.initiativeTextOnThePlayer"),
								control: px("initiativeTextSize", 8, 96),
							},
							{
								name: T("settings.cardSize"),
								desc: T("settings.cardsModeWidthAndHeight"),
								control: { ...px("cardSize", 60, 800), disabled: () => !cards() },
							},
							{
								name: T("settings.cardSpacing"),
								desc: T("settings.cardsModeSpaceBetweenCards"),
								control: { ...px("cardGap", 0, 200), disabled: () => !cards() },
							},
							{
								name: T("settings.showHpOfPcsAnd"),
								desc: T("settings.playersSeeTheHitPoints"),
								control: { type: "toggle", key: "showPlayerHp" },
							},
							{
								name: T("settings.showHpOfEnemies"),
								desc: T("settings.playersSeeTheHitPoints2"),
								control: { type: "toggle", key: "showNpcHp" },
							},
						],
					},
					{
						type: "group",
						heading: T("settings.maps"),
						items: [
							{
								name: T("settings.showWhatsUnderTheFog"),
								desc: T("settings.thePlayerScreenShowsThe"),
								control: { type: "toggle", key: "fogShowUnder" },
							},
						],
					},
				],
			},
			{
				type: "page",
				name: T("settings.maps"),
				desc: T("settings.mapsPageDesc"),
				items: [
					{
						type: "group",
						items: [
							{
								name: T("settings.zoomStep"),
								desc: T("settings.howMuchEachMouseWheel"),
								render: (setting) => this.sliderSetting(setting, "mapZoomStep", 0.1, 2, 0.05),
							},
							{
								name: T("settings.lockEmbeddedMaps"),
								desc: T("settings.locksZoomAndDraggingOn"),
								control: { type: "toggle", key: "lockAllEmbeds" },
							},
							{
								name: T("settings.titleInMarkerPreviews"),
								desc: T("settings.showsTheNoteNameAbove"),
								control: { type: "toggle", key: "pinPreviewTitle" },
							},
							{
								name: T("settings.zoneFillTransparency"),
								desc: T("settings.transparencyOfEveryZonesFill"),
								render: (setting) => this.sliderSetting(setting, "zoneFillTransparency", 0, 100, 5),
							},
						],
					},
					{
						type: "group",
						heading: T("settings.newMaps"),
						items: [
							{
								name: T("settings.unitForNewMaps"),
								desc: T("settings.newMapsAreCreatedWith"),
								control: {
									type: "dropdown",
									key: "displayUnit",
									options: Object.fromEntries(unitOptions().map((o) => [o.value, o.label])),
								},
							},
							{
								name: T("settings.folderForNewMaps"),
								desc: T("settings.emptyTheSameFolderAs"),
								control: { type: "text", key: "mapFolder", placeholder: T("settings.mapFolderEmpty") },
							},
						],
					},
					{
						type: "group",
						heading: T("settings.playerScreen"),
						items: [
							{
								name: T("settings.playerViewFrame"),
								desc: T("settings.withAMapOnThe"),
								control: { type: "toggle", key: "showPlayerFrame" },
							},
							{
								name: T("settings.transparencyOfWhatPlayersCant"),
								desc: T("settings.withAMapOnThe2"),
								render: (setting) => this.sliderSetting(setting, "notPlayerTransparency", 0, 95, 1),
							},
						],
					},
					{
						type: "group",
						heading: T("settings.laserAndPen"),
						items: [
							{
								name: T("settings.laserColor"),
								desc: T("settings.colorOfTheLaserDot"),
								control: { type: "color", key: "laserColor", defaultValue: DEFAULT_SETTINGS.laserColor },
							},
							{
								name: T("settings.laserFadeTime"),
								desc: T("settings.secondsItTakesForLaser"),
								render: (setting) => this.sliderSetting(setting, "laserFadeSeconds", 0.5, 10, 0.5),
							},
							{
								name: T("settings.laserAndPenThickness"),
								desc: T("settings.thicknessOfTheStrokesYou"),
								render: (setting) => this.sliderSetting(setting, "drawWidth", 1, 20, 1),
							},
						],
					},
				],
			},
			{
				type: "page",
				name: T("settings.statblocks"),
				desc: T("settings.statblocksPageDesc"),
				items: [
					{
						type: "group",
						items: [
							{
								name: T("settings.importStatblocks"),
								desc: T("settings.importStatblocksDesc"),
								render: (setting: Setting) => {
									setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.importStatblocksButton")).onClick(() => importStatblocks(this.plugin)));
								},
							},
							{
								name: T("settings.bestiaryBase"),
								desc: T("settings.bestiaryBaseDesc"),
								render: (setting: Setting) => {
									setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.bestiaryBaseButton")).onClick(() => void createBestiaryBase(this.plugin)));
								},
							},
						],
					},
					{
						type: "group",
						heading: T("settings.newNotes"),
						items: [
							{
								name: T("settings.statblockFolder"),
								desc: T("settings.statblockFolderDesc"),
								control: { type: "text", key: "statblockFolder", placeholder: "/" },
							},
							{
								name: T("settings.statblockPrefix"),
								desc: T("settings.statblockPrefixDesc"),
								control: { type: "text", key: "statblockPrefix" },
							},
							{
								name: T("settings.statblockSuffix"),
								desc: T("settings.statblockSuffixDesc"),
								control: { type: "text", key: "statblockSuffix" },
							},
						],
					},
					{
						type: "group",
						heading: T("settings.characters"),
						items: [
							{
								name: T("settings.pcFolder"),
								desc: T("settings.pcFolderDesc"),
								control: { type: "text", key: "pcFolder", placeholder: "/" },
							},
							{
								name: T("settings.pcPrefix"),
								desc: T("settings.pcPrefixDesc"),
								control: { type: "text", key: "pcPrefix" },
							},
							{
								name: T("settings.attunementLimit"),
								desc: T("settings.attunementLimitDesc"),
								control: px("attunementLimit", 0, 99),
							},
							{
								name: T("settings.pcBase"),
								desc: T("settings.pcBaseDesc"),
								render: (setting: Setting) => {
									setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.bestiaryBaseButton")).onClick(() => void createPcBase(this.plugin)));
								},
							},
						],
					},
				],
			},
			this.spellsPage(),
			this.equipmentPage(),
			this.templatesPage(),
			this.linksPage(),
			// Atribución del SRD 5.2 (exigida por su licencia), al final de todo: habrá más datos del SRD.
			{ type: "group", heading: T("settings.srdAttribution"), items: [{ name: "SRD 5.2", desc: srdAttribution() }] },
		];
	}

	/**
	 * «Conjuros» (1.8; maqueta final de conjuros, sección 6): carpeta, prefijo y sufijo de las notas de conjuro (paso 1) y
	 * la plantilla por defecto (paso 2) y la Base de conjuros (paso 7).
	 */
	private spellsPage(): SettingDefinitionPage<string> {
		return {
			type: "page",
			name: T("settings.spells"),
			desc: T("settings.spellsPageDesc"),
			items: [
				{
					type: "group",
					items: [
						{
							name: T("settings.importSpells"),
							desc: T("settings.importSpellsDesc"),
							render: (setting: Setting) => {
								setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.importStatblocksButton")).onClick(() => importSpells(this.plugin)));
							},
						},
						{
							name: T("settings.spellBase"),
							desc: T("settings.spellBaseDesc"),
							render: (setting: Setting) => void setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.bestiaryBaseButton")).onClick(() => void createSpellBase(this.plugin))),
						},
					],
				},
				{
					type: "group",
					heading: T("settings.newNotes"),
					items: [
						{ name: T("settings.spellFolder"), desc: T("settings.spellFolderDesc"), control: { type: "text", key: "spellFolder", placeholder: "/" } },
						{ name: T("settings.spellPrefix"), desc: T("settings.spellPrefixDesc"), control: { type: "text", key: "spellPrefix" } },
						{ name: T("settings.spellSuffix"), desc: T("settings.spellSuffixDesc"), control: { type: "text", key: "spellSuffix" } },
					],
				},
			],
		};
	}

	/**
	 * «Enlaces» (1.9, paso 3): completar las marcas al escribir «{» (paso 4), «Fijar las fichas flotantes al moverlas» (antes,
	 * entre los generales) y el color de los enlaces de cada tipo y de los rotos, con su botón para volver al del tema.
	 */
	private linksPage(): SettingDefinitionPage<string> {
		const s = this.plugin.settings;
		/**
		 * Se ven al momento y se guardan sin el evento `settings` (no hay que redibujar nada), tras 300 ms sin cambios: el
		 * selector cambia mientras se arrastra.
		 */
		const save = debounce(() => void this.plugin.saveSettings(), 300, true);
		const saveColors = () => {
			this.plugin.applyLinkColors();
			save();
		};
		/** Una fila por tipo (pedido del desarrollador: los dos colores lado a lado): «Enlace» y «Roto», cada uno con su botón. */
		const colorRow = (kind: LinkKind): SettingGroupItem<string> => ({
			name: T(LINK_KIND_LABEL[kind]),
			render: (setting: Setting) => {
				const own = (broken: boolean) => (broken ? s.linkBrokenColors : s.linkColors)[kind];
				/** Sin color propio, la descripción dice cuál sale del tema. */
				const describe = () => {
					const link = !own(false);
					const broken = !own(true);
					setting.setDesc(link && broken ? T("settings.themeColors") : link ? T("settings.themeLinkColor") : broken ? T("settings.themeBrokenColor") : "");
				};
				const addPicker = (broken: boolean) => {
					const colors = () => (broken ? s.linkBrokenColors : s.linkColors);
					setting.controlEl.createSpan({ cls: "strakes-link-color-label", text: T(broken ? "settings.linkColorBroken" : "settings.linkColorNormal") });
					let picker: ColorComponent | null = null;
					let arrow = (_isDefault: boolean) => {};
					const show = () => {
						const value = colors()[kind];
						if (value) picker?.setValue(value);
						else {
							const theme = themeLinkColor(setting.settingEl.doc, broken);
							if (theme) picker?.setValueRgb(theme);
						}
						arrow(!value);
						describe();
					};
					setting.addColorPicker((c) => {
						picker = c;
						c.onChange((value) => {
							colors()[kind] = value;
							saveColors();
							arrow(false);
							describe();
						});
					});
					arrow = resetArrow(
						setting,
						true,
						false,
						() => {
							delete colors()[kind];
							saveColors();
							show();
						},
						T("settings.resetToTheme"),
					);
					show();
				};
				addPicker(false);
				addPicker(true);
			},
		});
		return {
			type: "page",
			name: T("settings.links"),
			desc: T("settings.linksPageDesc"),
			items: [
				{
					type: "group",
					items: [
						{ name: T("settings.linkAutocomplete"), desc: T("settings.linkAutocompleteDesc"), control: { type: "toggle", key: "linkAutocomplete" } },
						{ name: T("settings.pinPopoverOnDrag"), desc: T("settings.pinPopoverOnDragDesc"), control: { type: "toggle", key: "pinPopoverOnDrag" } },
					],
				},
				{
					type: "group",
					heading: T("settings.linkColors"),
					// Debajo de «Condiciones», el color de cada condición (1.10, paso 10b; maqueta 14.1).
					items: LINK_KINDS.flatMap((k) =>
						k === "condition"
							? [
									colorRow(k),
									{
										name: T("settings.conditionLinkColors"),
										desc: T("settings.conditionLinkColorsDesc"),
										control: {
											type: "dropdown" as const,
											key: "conditionLinkColors",
											options: {
												"": T("settings.conditionLinkColorsNone"),
												statblocks: T("settings.conditionLinkColorsStatblocks"),
												all: T("settings.conditionLinkColorsAll"),
											},
										},
									},
								]
							: [colorRow(k)],
					),
				},
			],
		};
	}

	/**
	 * «Plantillas» (1.6, paso 5; desde el 11c.3j3, una página como Statblocks y Conjuros): las plantillas por defecto de los
	 * statblocks y de los conjuros (solo aquí), un solo botón del editor de plantillas y los colores del daño.
	 */
	private templatesPage(): SettingDefinitionPage<string> {
		const s = this.plugin.settings;
		// Los colores del daño (1.10, paso 11c.3d, D10): se ven al momento y se guardan tras 300 ms sin cambios, como los de
		// los enlaces.
		const save = debounce(() => void this.plugin.saveSettings(), 300, true);
		const damageName = (k: DamageSettingKey): string =>
			k === "red" ? T("settings.damageColorRed") : k === "physical" ? T("settings.damageColorPhysical") : k === "healing" ? T("settings.damageColorHealing") : k === "temp" ? T("settings.damageColorTemp") : k === "max" ? T("settings.damageColorMax") : TC(`statblock.damage.${k}`);
		/** Un color con su botón para volver al de serie (desactivado si no se ha cambiado). */
		const damageRow = (k: DamageSettingKey): SettingGroupItem<string> => ({
			name: damageName(k),
			render: (setting: Setting) => {
				setting.addColorPicker((c) => {
					c.setValue(s.damageColors[k] ?? DAMAGE_COLOR_DEFAULTS[k]).onChange((value) => {
						s.damageColors[k] = value;
						this.plugin.applyLinkColors();
						save();
						arrow(false);
					});
					const arrow = resetArrow(
						setting,
						s.damageColors[k] === undefined,
						false,
						() => {
							delete s.damageColors[k];
							this.plugin.applyLinkColors();
							save();
							c.setValue(DAMAGE_COLOR_DEFAULTS[k]);
							arrow(true);
						},
						T("settings.damageColorReset"),
					);
				});
			},
		});
		return {
			type: "page",
			name: T("settings.formsAndTemplates"),
			desc: T("settings.formsAndTemplatesDesc"),
			items: [
				{
					type: "group",
					heading: T("settings.templates"),
					items: [
						{
							name: T("settings.defaultTemplate"),
							desc: T("settings.defaultTemplateDesc"),
							control: { type: "dropdown", key: "statblockTemplate", options: Object.fromEntries(allTemplates(s).map((t) => [t.id, t.name])) },
						},
						{
							name: T("settings.spellTemplate"),
							desc: T("settings.spellTemplateDesc"),
							control: { type: "dropdown", key: "spellTemplate", options: Object.fromEntries(allSpellTemplates(s).map((t) => [t.id, t.name])) },
						},
						{
							name: T("main.openTemplateEditor"),
							desc: T("settings.templateEditorDesc"),
							render: (setting: Setting) => void setting.addButton((b) => withRowName(setting, b).setButtonText(T("settings.templateEditorButton")).onClick(() => void openTemplateEditor(this.plugin))),
						},
					],
				},
				// Valen para los formularios de statblocks y de conjuros (1.12, paso 5).
				{
					type: "group",
					heading: T("settings.forms"),
					items: [
						{
							name: T("settings.formDistanceUnit"),
							desc: T("settings.formDistanceUnitDesc"),
							control: { type: "dropdown", key: "formDistanceUnit", options: { feet: T("settings.formDistanceFeet"), meters: T("settings.formDistanceMeters"), squares: T("settings.formDistanceSquares") } },
						},
						{
							name: T("settings.statblockFormShowAll"),
							desc: T("settings.statblockFormShowAllDesc"),
							control: { type: "toggle", key: "statblockFormShowAll" },
						},
					],
				},
				{
					type: "group",
					heading: T("settings.damageColors"),
					items: [{ name: T("settings.damageColorsHow"), desc: T("settings.damageColorsDesc") }, ...DAMAGE_SETTING_KEYS.map(damageRow)],
				},
			],
		};
	}

	/**
	 * Página «Armas y armaduras» (1.7, paso 2), como la de Condiciones: por cada tipo, la cuadrícula de las integradas
	 * (un clic abre su diálogo), el botón para crear una propia y la lista de las propias (lápiz y papelera).
	 */
	private equipmentPage(): SettingDefinitionItem<string> {
		const s = this.plugin.settings;
		type Kind = "weapon" | "armor" | "mastery" | "property";
		const open = (kind: Kind, target: { kind: "builtin"; id: string } | { kind: "custom"; id: string | null }) => {
			if (kind === "weapon") new WeaponModal(this.app, this.plugin, target.kind === "builtin" ? target : { kind: "custom", item: s.customWeapons.find((w) => w.id === target.id) ?? null }).open();
			else if (kind === "armor") new ArmorModal(this.app, this.plugin, target.kind === "builtin" ? target : { kind: "custom", item: s.customArmors.find((a) => a.id === target.id) ?? null }).open();
			else {
				const list = kind === "mastery" ? s.customMasteries : s.customProperties;
				new RuleModal(this.app, this.plugin, kind, target.kind === "builtin" ? target : { kind: "custom", item: list.find((r) => r.id === target.id) ?? null }).open();
			}
		};
		const section = (kind: Kind, heading: TranslationKey, builtinDesc: TranslationKey, ownDesc: TranslationKey, newText: TranslationKey, all: (opts: { includeHidden: true }) => { id: string; name: string; custom: boolean; hidden: boolean; modified: boolean }[], desc: (id: string) => string): SettingDefinitionItem<string>[] => {
			const own = all({ includeHidden: true }).filter((x) => x.custom);
			return [
				{
					type: "group",
					heading: T(heading),
					items: [
						{
							name: T("equipment.builtin"),
							desc: T(builtinDesc),
							render: (setting) => renderBuiltinGrid(setting, all({ includeHidden: true }).filter((x) => !x.custom), (id) => open(kind, { kind: "builtin", id })),
						},
						{
							name: T("equipment.own"),
							desc: T(ownDesc),
							render: (setting) => void setting.addButton((b) => b.setButtonText(T(newText)).setCta().onClick(() => open(kind, { kind: "custom", id: null }))),
						},
					],
				},
				{
					type: "list",
					visible: () => own.length > 0,
					onDelete: (index) => void deleteFromList(this.plugin, kind, own[index].id),
					items: own.map((x) => ({
						name: x.name,
						desc: desc(x.id),
						render: (setting: Setting) =>
							void setting.addExtraButton((b) =>
								b
									.setIcon("pencil")
									.setTooltip(T("settings.edit"))
									.onClick(() => open(kind, { kind: "custom", id: x.id })),
							),
					})),
				},
			];
		};
		const weapons = (o: { includeHidden: true }) => allWeapons(s, o);
		const armors = (o: { includeHidden: true }) => allArmors(s, o);
		const masteries = (o: { includeHidden: true }) => allMasteries(s, o);
		const properties = (o: { includeHidden: true }) => allProperties(s, o);
		return {
			type: "page",
			name: T("settings.equipment"),
			desc: T("settings.equipmentPageDesc"),
			items: [
				...section("weapon", "equipment.heading.weapon", "equipment.builtinDesc", "equipment.ownDesc.weapon", "equipment.newButton.weapon", weapons, (id) => {
					const w = weapons({ includeHidden: true }).find((x) => x.id === id);
					return w ? `${T(w.category === "martial" ? "equipment.martial" : "equipment.simple")} · ${w.dice} ${TC(`statblock.damage.${w.type}` as TranslationKey)}` : "";
				}),
				...section("armor", "equipment.heading.armor", "equipment.builtinDesc", "equipment.ownDesc.armor", "equipment.newButton.armor", armors, (id) => {
					const a = armors({ includeHidden: true }).find((x) => x.id === id);
					return a ? `${T("equipment.ac")} ${armorAcText(a)}` : "";
				}),
				...section("mastery", "equipment.heading.mastery", "equipment.builtinDesc", "equipment.ownDesc.mastery", "equipment.newButton.mastery", masteries, (id) => firstLine(masteries({ includeHidden: true }).find((x) => x.id === id)?.text ?? "")),
				...section("property", "equipment.heading.property", "equipment.builtinDesc", "equipment.ownDesc.property", "equipment.newButton.property", properties, (id) => firstLine(properties({ includeHidden: true }).find((x) => x.id === id)?.text ?? "")),
			],
		};
	}

	/**
	 * Deslizador con su número. Mientras se arrastra se aplica en directo y se guarda al soltar; lo escrito, al escribirlo,
	 * como los demás ajustes. Obsidian reutiliza la fila al llamar a `update()`: se vacían los controles antes de volver a
	 * crearlos.
	 */
	private sliderSetting(setting: Setting, key: "mapZoomStep" | "notPlayerTransparency" | "laserFadeSeconds" | "drawWidth" | "zoneFillTransparency", min: number, max: number, step: number): void {
		const el = setting.controlEl;
		el.empty();
		const s = this.plugin.settings;
		// La flecha de restablecer (P10; 1.12, punto 37).
		let arrow = (_: boolean) => {};
		const sync = () => arrow(s[key] === DEFAULT_SETTINGS[key]);
		const slider = sliderWithNumber(el, {
			min,
			max,
			step,
			value: () => s[key],
			drag: (v) => {
				s[key] = v;
				sync();
				this.plugin.events.trigger("settings");
			},
			release: () => void this.setControlValue(key, s[key]),
			typed: (v) => {
				void this.setControlValue(key, v);
				sync();
			},
			whileTyping: true,
		});
		arrow = resetArrow(setting, s[key] === DEFAULT_SETTINGS[key], false, () => {
			void this.setControlValue(key, DEFAULT_SETTINGS[key]);
			slider.refresh();
			sync();
		});
	}

	private iconsDescription(): string {
		const icons = this.plugin.icons;
		const n = icons.names().length;
		return T("settings.iconsInFolder", { count: n, dir: icons.dir });
	}

	/**
	 * Cuadrícula de condiciones integradas, bajo su fila. Obsidian reutiliza la fila al llamar a
	 * `update()` y vuelve a ejecutar este `render`: el bloque anterior se quita primero (y al
	 * desmontar la fila), para no duplicarlo.
	 */
	private renderBuiltinConditions(setting: Setting): () => void {
		const s = this.plugin.settings;
		setting.settingEl.addClass("strakes-setting-wide");
		for (const old of Array.from(setting.settingEl.querySelectorAll(":scope > .strakes-setting-block"))) old.remove();
		const block = setting.settingEl.createDiv("strakes-setting-block");
		const grid = block.createDiv("strakes-builtin-cond-grid");
		// También las ocultas (atenuadas): es el único sitio desde el que se vuelven a mostrar.
		for (const info of allConditions(s, { includeHidden: true }).filter((x) => !x.custom)) {
			const b = grid.createEl("button", { cls: "strakes-builtin-cond" });
			b.toggleClass("is-hidden", info.hidden);
			renderConditionIcon(b.createSpan(), info);
			b.createSpan({ text: info.name });
			if (info.hidden) {
				const eye = b.createSpan({ cls: "strakes-builtin-cond-hidden" });
				setIcon(eye, "eye-off");
				setTooltip(b, T("settings.hiddenNotShownInAny"));
			} else if (s.conditionOverrides[info.id]) {
				b.createSpan({ cls: "strakes-builtin-cond-mark", text: "•" });
				setTooltip(b, T("conditionUi.changedTip"));
			}
			b.onclick = () => new ConditionModal(this.app, this.plugin, { kind: "builtin", id: info.id }).open();
		}
		return () => block.remove();
	}

	/** Papelera de la lista de condiciones personalizadas: pide confirmación y la quita también de los combatientes. */
	private async deleteCustomCondition(index: number): Promise<void> {
		const cond = this.plugin.settings.customConditions[index];
		// Si se eliminó, la función ya redibuja la pestaña; si se canceló, se redibuja para que la fila vuelva.
		if (!cond || !(await deleteCustomCondition(this.plugin, cond.id))) this.update();
	}
}

/** Atribución exigida por la licencia CC-BY-4.0 del SRD 5.2 (texto oficial, en inglés), con sus enlaces. */
function srdAttribution(): DocumentFragment {
	const frag = createFragment();
	frag.appendText("This work includes material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at ");
	frag.createEl("a", { text: SRD_URL, href: SRD_URL });
	frag.appendText(". The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at ");
	frag.createEl("a", { text: CC_BY_URL, href: CC_BY_URL });
	frag.appendText(".");
	return frag;
}
