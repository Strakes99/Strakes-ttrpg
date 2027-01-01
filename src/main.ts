import { Component, debounce, Editor, Events, MarkdownView, Menu, normalizePath, Notice, Plugin, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { addHistoryCommands } from "./ui/history";
import { SplitWindowView, VIEW_TYPE_SPLIT_WINDOW } from "./ui/splitWindow";
import { initNotify, notify } from "./ui/notify";
import { currentLanguage, setAltSpanish, setTranslateContent, T } from "./i18n";
import { normalizeUserTemplates } from "./statblock/template";
import { InitiativeTracker } from "./initiative/tracker";
import { NoteProps } from "./initiative/noteProps";
import { NoteUses } from "./initiative/noteUses";
import { InitiativeView } from "./initiative/InitiativeView";
import { IconLibrary, setIconLibrary } from "./map/icons";
import { applyAutoNames, AutoNamePin } from "./map/autoName";
import { linkpathMatchesPath, parseWikilink, wikilinkFor } from "./map/links";
import { emptyMap, unitOptions } from "./map/mapData";
import { LaserState, Stroke } from "./map/drawing";
import { EmbedContext, MapEmbed } from "./map/MapEmbed";
import { MapView } from "./map/MapView";
import { addSectionItem, connectHeadingMenus, sectionOfLine } from "./player/sectionMenu";
import { PlayerScreenView } from "./player/PlayerScreenView";
import { toggleInitiative } from "./player/initiativeDisplay";
import { StrakesSettingTab } from "./settings";
import {
	Combatant,
	DEFAULT_SETTINGS,
	Encounter,
	EncounterGroupIgnore,
	EncounterLoadSettings,
	EncounterSaveOptions,
	IMAGE_EXTENSIONS,
	LabelState,
	MAP_EXTENSION,
	MapRegion,
	PlayerContent,
	StrakesSettings,
	VIEW_TYPE_INITIATIVE,
	VIEW_TYPE_MAP,
	VIEW_TYPE_PLAYER,
} from "./types";
import { DraftOrigin, EncountersPanel } from "./initiative/EncountersPanel";
import { applyRenames, listEncounters, writeEncounter } from "./initiative/encounters";
import { renameLinks } from "./initiative/linkData";
import { askIconConflict, ImagePickerModal, isImageFile, loadImageSize } from "./ui/modals";
import { registerStatblockBlock } from "./statblock/processor";
import { registerSpellBlock } from "./spells/processor";
import { isStatblock } from "./statblock/data";
import { isSpell } from "./spells/data";
import { linkifyElement, refreshBrokenLinks } from "./links/linkify";
import { forgetNoteLooks } from "./links/popoverColumns";
import { CreatureIndex, SpellIndex } from "./links/linkResolve";
import { linkLivePreview } from "./links/livePreview";
import { closeAllPopovers } from "./links/linkPopover";
import { applyLinkColors, applyLinkColorsTo } from "./links/linkColors";
import { LinkEditorSuggest, linkAutocomplete, linkCloseSkip } from "./links/linkEditorSuggest";
import { TagIndex } from "./links/tagIndex";
import { connectBrokenLinkRepair } from "./links/brokenLinkProvider";
import { RenameBatch } from "./links/renameBatch";
import { updateTagsAfterRenames } from "./links/tagRenameUpdate";
import { movedPortraitPaths, STATBLOCK_PORTRAIT_PREFIX } from "./initiative/portrait";
import { statblockAt } from "./initiative/statblockPicker";
import { addLinkAsItems } from "./links/linkMenu";
import { wrapLinkTag } from "./links/linkTags";
import { newStatblock, statblockFrontmatter } from "./statblock/actions";
import { newSpell, spellFrontmatter } from "./spells/notes";
import { openSpellEditor, SpellEditorView, VIEW_TYPE_SPELL } from "./spells/SpellEditorView";
import { importSpells } from "./spells/importUi";
import { createSpellBase } from "./spells/base";
import { isEditingForm, NoteFormView } from "./statblock/NoteFormView";
import { collapseOpenProperties, migrateNotes, migratePresetProperty } from "./statblock/notes";
import { importStatblocks } from "./statblock/importUi";
import { openStatblockEditor, StatblockEditorView, VIEW_TYPE_STATBLOCK } from "./statblock/StatblockEditorView";
import { openTemplateEditor, TemplateEditorView, VIEW_TYPE_TEMPLATE_EDITOR } from "./statblock/TemplateEditorView";

export default class StrakesTTRPG extends Plugin {
	settings!: StrakesSettings;
	/**
	 * Eventos internos:
	 *  - "player-content": cambió lo que muestra la pantalla de jugadores (playerContent).
	 *  - "player-map-view" (animate): cambió la región del mapa que ven los jugadores.
	 *  - "player-resize": cambió el tamaño de la pantalla de jugadores.
	 *  - "player-labels" (path): cambiaron las etiquetas de los jugadores de un mapa.
	 *  - "map-data" (path, data): un mapa cambió en el editor (antes de guardarse).
	 *  - "map-laser" / "map-pen" (path): cambió el láser o el lápiz de un mapa.
	 *  - "combat": cambió el combate o las condiciones.
	 *  - "settings": cambió algún ajuste.
	 *  - "icons": hay que redibujar los iconos SVG.
	 *  - "encounters": cambió la lista de encuentros guardados (1.5, paso 7).
	 */
	events = new Events();
	playerContent: PlayerContent = null;
	/**
	 * Pestaña de ajustes. Obsidian guarda sus definiciones al registrarla y solo las recalcula con
	 * `update()`: lo que cambie la lista de condiciones personalizadas fuera de ella tiene que llamarlo.
	 */
	settingTab!: StrakesSettingTab;
	tracker!: InitiativeTracker;
	/** Los usos que un combatiente comparte con su nota (1.10, paso 12a). */
	noteUses!: NoteUses;
	/** Notas de statblock por nombre, para los enlaces `{@creature …}` (1.4). */
	creatures = new CreatureIndex(this);
	/** Las notas de conjuro por nombre (1.8, paso 6): enlaces `{@spell}` y sugerencias de las listas de conjuros. */
	spells = new SpellIndex(this);
	/** Las marcas de criaturas, conjuros y condiciones escritas en la bóveda (1.9, paso 4): sugerir las que no llevan a nada. */
	tagIndex!: TagIndex;
	icons!: IconLibrary;

	/** Vuelve a leer la carpeta de iconos y redibuja los mapas abiertos. */
	async reloadIcons(): Promise<void> {
		await this.icons.load();
		this.events.trigger("icons");
	}

	/**
	 * Abre el selector de archivos del sistema para importar SVG a la carpeta de iconos. El campo de
	 * archivo va (oculto) en el documento de la ventana activa, como hace Obsidian: suelto, sin añadirlo
	 * al documento, el selector no llegaba a abrirse. Se quita al elegir o al cancelar.
	 */
	importIcons(onDone?: () => void): void {
		const input = activeDocument.body.createEl("input", { type: "file", cls: "strakes-file-input", attr: { accept: ".svg,image/svg+xml", multiple: "" } });
		input.addEventListener("cancel", () => input.remove());
		input.onchange = async () => {
			input.remove();
			if (!input.files?.length) return;
			const n = await this.icons.importFiles(input.files, "", (conflict) => askIconConflict(this.app, conflict));
			this.events.trigger("icons");
			notify(
				n
					? T("main.iconsImported", { count: n })
					: T("main.noIconsWereImported"),
			);
			onDone?.();
		};
		input.click();
	}

	async onload(): Promise<void> {
		await this.loadSettings();
		// Los avisos del plugin: su duración (ajuste) y su historial (la campana del tracker).
		initNotify(this);
		this.register(() => initNotify(null));
		// Las columnas de cada nota en las fichas flotantes se guardan hasta que cambien los ajustes (1.10, paso 11c.8a, L3);
		// antes que nadie más escuche el evento, para que lo vean ya olvidado.
		this.registerEvent(this.events.on("settings", forgetNoteLooks));
		this.tracker = new InitiativeTracker(this);
		// Los avisos del tracker (1.5) leen el statblock de cada combatiente.
		this.tracker.statblockOf = (c) => (c.statblock ? statblockAt(this, c.statblock) : null);
		this.noteUses = new NoteUses(this);
		this.tracker.arrive = (list) => this.noteUses.arrive(list);
		this.tracker.stepped = (back, was, now) => this.noteUses.stepped(back, was, now);
		this.noteUses.start();

		// Iconos SVG personalizados (carpeta icons/ dentro del plugin). Se leen cuando
		// Obsidian termina de arrancar, sin retrasar la carga del plugin (con miles de SVG
		// tarda). Al acabar, el evento "icons" redibuja mapas, iniciativa y pantalla de jugadores.
		this.icons = new IconLibrary(this.app, this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`);
		setIconLibrary(this.icons);
		this.register(() => setIconLibrary(null));
		this.app.workspace.onLayoutReady(() => {
			this.reloadIcons().catch((e) => console.error("Strakes TTRPG: could not load icons", e));
			this.repairMovedPortraits().catch((e) => console.error("Strakes TTRPG: could not repair portraits", e));
			migratePresetProperty(this).catch((e) => console.error("Strakes TTRPG: could not rename the preset property", e));
			this.migrateStatblocks().catch((e) => console.error("Strakes TTRPG: could not update the statblock notes", e));
		});

		this.registerView(VIEW_TYPE_PLAYER, (leaf) => new PlayerScreenView(leaf, this));
		this.registerView(VIEW_TYPE_INITIATIVE, (leaf) => new InitiativeView(leaf, this));
		this.registerView(VIEW_TYPE_MAP, (leaf) => new MapView(leaf, this));
		this.registerView(VIEW_TYPE_STATBLOCK, (leaf) => new StatblockEditorView(leaf, this));
		this.registerView(VIEW_TYPE_SPELL, (leaf) => new SpellEditorView(leaf, this));
		this.registerView(VIEW_TYPE_SPLIT_WINDOW, (leaf) => new SplitWindowView(leaf, this));
		this.registerView(VIEW_TYPE_TEMPLATE_EDITOR, (leaf) => new TemplateEditorView(leaf, this));
		// La ventana Encuentros, si está abierta, se cierra con el plugin.
		// Al cerrar Obsidian o el plugin, los cambios sin guardar de un encuentro se descartan (sin preguntar).
		this.register(() => void this.encountersPanel?.close(false));
		this.registerExtensions([MAP_EXTENSION], VIEW_TYPE_MAP);
		this.registerMapEmbeds();
		registerStatblockBlock(this);
		registerSpellBlock(this);
		// Enlaces {@condition}, {@creature}, {@spell} (1.4, paso 6): modo lectura (y todo lo que dibuja
		// MarkdownRenderer) y Live Preview. El índice de criaturas se rehace tras cualquier cambio.
		this.registerMarkdownPostProcessor((el) => linkifyElement(this, el));
		// Enviar una sección desde su título, en modo lectura (1.11, paso 5c).
		this.registerMarkdownPostProcessor((el, ctx) => connectHeadingMenus(this, el, ctx));
		this.registerEditorExtension(linkLivePreview(this));
		// Completar y sugerir las marcas al escribir (1.9, paso 4).
		this.registerEditorExtension(linkAutocomplete(this));
		this.registerEditorExtension(linkCloseSkip());
		this.tagIndex = new TagIndex(this);
		// Las marcas rotas, para el plugin Broken Link Repair si está instalado (1.9).
		this.register(connectBrokenLinkRepair(this));
		this.registerEditorSuggest(new LinkEditorSuggest(this));
		// Colores de los enlaces por tipo (1.9, paso 3), en todas las ventanas: las abiertas y las que se abran.
		this.applyLinkColors();
		this.app.workspace.onLayoutReady(() => this.applyLinkColors());
		this.registerEvent(
			this.app.workspace.on("window-open", (_win, win) => applyLinkColorsTo(win.document, this.settings.linkColors, this.settings.linkBrokenColors, this.settings.conditionLinkColors, this.settings.damageColors)),
		);
		this.register(() => applyLinkColors(this.app.workspace, {}, {}, "", {}, true));
		this.registerEvent(this.app.workspace.on("window-close", (_win, win) => closeAllPopovers(win.document)));
		this.register(() => closeAllPopovers());
		// Los índices solo se rehacen si cambia algo suyo (revisión del 14b de la 1.10, V3; antes, con cualquier nota).
		const indexes = [this.creatures, this.spells];
		const noteProps = new NoteProps(this.app);
		// Al aparecer lo que nombran (una nota o, en los ajustes, una condición, un arma…), los enlaces rotos a la vista dejan de
		// estarlo (1.11, punto 5.8).
		const refreshLinks = debounce(() => refreshBrokenLinks(this), 100, true);
		this.register(() => refreshLinks.cancel());
		for (const event of ["settings", "combat"] as const) this.registerEvent(this.events.on(event, () => refreshLinks()));
		const learnProps = () => noteProps.learn(this.settings.combat.combatants);
		this.registerEvent(this.events.on("combat", learnProps));
		this.app.workspace.onLayoutReady(() => {
			for (const x of indexes) x.invalidate();
			learnProps();
		});
		this.registerEvent(
			this.app.metadataCache.on("changed", (file, _data, cache) => {
				for (const x of indexes) x.noteChanged(file, cache.frontmatter);
				if (isSpell(cache.frontmatter) || isStatblock(cache.frontmatter)) refreshLinks();
				// Las propiedades de la nota de un combatiente, editadas: se ve lo nuevo (statblock del turno, sus fichas; paso 9:
				// antes, hasta el siguiente turno). Sus PG y sus casillas, que van en el bloque, los lleva `noteUses`.
				if (this.settings.combat.combatants.some((c) => c.statblock === file.path) && noteProps.changed(file, cache.frontmatter)) this.events.trigger("combat");
			}),
		);
		const moved = (file: TAbstractFile) => {
			for (const x of indexes) x.noteMoved(file);
		};
		this.registerEvent(this.app.vault.on("rename", moved));
		this.registerEvent(this.app.vault.on("delete", moved));
		this.registerEvent(
			this.app.vault.on("create", (file) => {
				if (file instanceof TFile && file.extension === "md") for (const x of indexes) x.invalidate();
			}),
		);
		this.registerHoverLinkSource("strakes-ttrpg", { display: T("main.strakesTtrpgMaps"), defaultMod: true });

		// Los botones de la barra lateral, cuando Obsidian ha cargado todos los plugins: así salen por defecto al final de
		// la barra (2026-12-06, pedido del desarrollador; antes quedaban delante de los de los plugins que cargan después).
		// Obsidian no tiene otra forma de ordenarlos; si el usuario los reordena, manda su orden.
		this.app.workspace.onLayoutReady(() => {
			this.addRibbonIcon("monitor", T("main.openPlayerScreen"), () => this.openPlayerScreen(true));
			this.addRibbonIcon("swords", T("main.openInitiativeTracker"), () => this.openInitiative());
			this.addRibbonIcon("map", T("main.createNewMap"), () => this.pickImageForMap());
			this.addRibbonIcon("scroll-text", T("main.createStatblock"), () => void newStatblock(this));
			this.addRibbonIcon("wand-sparkles", T("main.createSpell"), () => void newSpell(this));
		});

		this.registerCommands();
		this.registerMenus();
		this.registerEvent(this.app.vault.on("rename", (f, old) => void this.onRename(f, old)));
		this.registerNoteReadingMode();
		this.register(() => {
			for (const batch of [this.encounterRenames, this.tagRenames, this.mapRenames]) void batch.flush();
		});
		this.settingTab = new StrakesSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
	}

	/** Al desactivar o recargar el plugin también se cierran sus vistas: no es que se cierre la pantalla de jugadores. */
	private unloaded = false;

	onunload(): void {
		// Obsidian cierra las vistas registradas automáticamente.
		this.unloaded = true;
	}

	/**
	 * 1.10, pasos 7b y 11c.3h: una sola vez, las notas de statblock al formato nuevo (`migrateNotes`): la recuperación de los
	 * usos y las introducciones de las acciones legendarias y de guarida. Avisa de cuántas cambió cada parte, si alguna.
	 */
	private async migrateStatblocks(): Promise<void> {
		const s = this.settings;
		const what = { recovery: !s.recoveryMigrated, intro: !s.introMigrated };
		if (!what.recovery && !what.intro) return;
		const changed = await migrateNotes(this, what);
		s.recoveryMigrated = true;
		s.introMigrated = true;
		await this.saveSettings();
		if (changed.recovery > 0) new Notice(T("main.recoveryMigrated", { count: changed.recovery }));
		if (changed.intro > 0) new Notice(T("main.introMigrated", { count: changed.intro }));
	}

	async loadSettings(): Promise<void> {
		const raw: unknown = await this.loadData();
		if (raw === undefined) await this.keepDamagedData();
		this.readSettings(raw);
	}

	/** Los ajustes de lo leído, `raw`: con lo de por defecto donde falte y sin lo que no valga. */
	private readSettings(raw: unknown): void {
		const loaded: Partial<StrakesSettings> = raw && typeof raw === "object" ? raw : {};
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
		// Los ajustes que se quitaron en versiones anteriores.
		const all = this.settings as unknown as Record<string, unknown>;
		for (const key of Object.keys(all)) if (!(key in DEFAULT_SETTINGS)) delete all[key];
		// El prefijo de los PJ (1.10, paso 2), sin guardar: el del idioma.
		if (typeof loaded.pcPrefix !== "string") this.settings.pcPrefix = T("settings.pcPrefixDefault");
		setTranslateContent(this.settings.translateContent !== false);
		setAltSpanish(this.settings.altSpanish === true);
		/** Una copia propia de un objeto de `data.json` (vacío si no lo es). */
		const record = <V>(v: unknown): Record<string, V> => (v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, V>) } : {});
		// Copias propias: si no, se modificarían los objetos de DEFAULT_SETTINGS.
		this.settings.linkColors = record(loaded.linkColors);
		this.settings.linkBrokenColors = record(loaded.linkBrokenColors);
		// El color de cada condición en sus enlaces (1.10, paso 10b): solo los valores conocidos.
		if (loaded.conditionLinkColors !== "statblocks" && loaded.conditionLinkColors !== "all") this.settings.conditionLinkColors = "";
		this.settings.damageColors = record(loaded.damageColors);
		this.settings.combat = Object.assign({}, DEFAULT_SETTINGS.combat, loaded.combat);
		// Encuentros guardados (1.5, paso 7): lo último elegido al guardar y al cargar.
		const save: Partial<EncounterSaveOptions> = loaded.encounterSave ?? {};
		const def = DEFAULT_SETTINGS.encounterSave;
		const flag = (k: keyof EncounterSaveOptions) => (typeof save[k] === "boolean" ? save[k] : def[k]);
		this.settings.encounterSave = { hp: flag("hp"), maxHp: flag("maxHp"), tempHp: flag("tempHp"), initiative: flag("initiative"), conditions: flag("conditions"), used: flag("used"), turn: flag("turn"), players: flag("players") };
		const load: Partial<EncounterLoadSettings> = loaded.encounterLoad ?? {};
		this.settings.encounterLoad = { replace: load.replace === true, skipExisting: load.skipExisting !== false };
		if (loaded.pcInitiative !== "roll") this.settings.pcInitiative = "empty";
		const secs = loaded.noticeDuration;
		this.settings.noticeDuration = typeof secs === "number" && secs >= 0 ? Math.round(secs) : DEFAULT_SETTINGS.noticeDuration;
		const ignore: Partial<Record<string, unknown>> = { ...(loaded.encounterGroupIgnore ?? {}) };
		const ignoreDef = DEFAULT_SETTINGS.encounterGroupIgnore;
		this.settings.encounterGroupIgnore = Object.fromEntries(Object.entries(ignoreDef).map(([k, v]) => [k, typeof ignore[k] === "boolean" ? ignore[k] : v])) as unknown as EncounterGroupIgnore;
		this.settings.encounterColumnWidths = Object.fromEntries(Object.entries(loaded.encounterColumnWidths ?? {}).filter(([, w]) => typeof w === "number" && w >= 24));
		// Copia propia: si no, se modificaría el array de DEFAULT_SETTINGS al plegar secciones.
		this.settings.collapsedMapSections = Array.isArray(loaded.collapsedMapSections) ? [...loaded.collapsedMapSections] : [];
		this.settings.mapPanelOpen = loaded.mapPanelOpen !== false;
		if (loaded.mapPanelView !== "types") this.settings.mapPanelView = "layers";
		this.settings.customConditions = Array.isArray(loaded.customConditions) ? [...loaded.customConditions] : [];
		this.settings.conditionOverrides = loaded.conditionOverrides && typeof loaded.conditionOverrides === "object" ? { ...loaded.conditionOverrides } : {};
		// Armas, armaduras, maestrías y propiedades (1.7, paso 2): copias propias; las propias sin id o sin nombre se descartan.
		const named = <V extends { id: string; name: string }>(v: unknown): V[] =>
			Array.isArray(v) ? (v as V[]).filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && x.name.trim() !== "") : [];
		this.settings.weaponOverrides = record(loaded.weaponOverrides);
		this.settings.customWeapons = named(loaded.customWeapons);
		this.settings.armorOverrides = record(loaded.armorOverrides);
		this.settings.customArmors = named(loaded.customArmors);
		this.settings.masteryOverrides = record(loaded.masteryOverrides);
		this.settings.customMasteries = named(loaded.customMasteries);
		this.settings.propertyOverrides = record(loaded.propertyOverrides);
		this.settings.customProperties = named(loaded.customProperties);
		// Unidad de los mapas nuevos: lo que no sea una de las opciones (el antiguo «Las de cada mapa»,
		// leguas…) pasa a km (si no, el desplegable saldría vacío).
		if (!unitOptions().some((o) => o.value === this.settings.displayUnit)) this.settings.displayUnit = "km";
		// Plantillas de los statblocks (1.6, paso 5): lo que no se pueda leer se descarta.
		this.settings.statblockTemplates = normalizeUserTemplates(loaded.statblockTemplates);
		if (typeof this.settings.statblockTemplate !== "string") this.settings.statblockTemplate = DEFAULT_SETTINGS.statblockTemplate;
		if (typeof this.settings.spellTemplate !== "string") this.settings.spellTemplate = DEFAULT_SETTINGS.spellTemplate;
		// Columnas por statblock (1.5): copias propias, solo con valores válidos.
		const cols = (v: unknown, ok: number[]) =>
			Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([, n]) => ok.includes(n as number)));
		this.settings.popoverColumns = cols(loaded.popoverColumns, [1, 2]);
		this.settings.panelColumns = cols(loaded.panelColumns, [1, 2]);
		this.settings.portraitMemory = loaded.portraitMemory && typeof loaded.portraitMemory === "object" ? { ...loaded.portraitMemory } : {};
		// Condiciones de los combatientes: lista de { id, level }. Lo que no lo sea se descarta.
		// La CA, la escrita a mano en la fila: solo si es un número (sin ella, la de su statblock).
		this.settings.combat.combatants = (this.settings.combat.combatants ?? []).map(({ ac, ...c }: Combatant) => ({
			...c,
			...(typeof ac === "number" && Number.isFinite(ac) ? { ac } : {}),
			// Las entradas con `auto` eran la Inconsciente que guardaba el plugin hasta la 1.0.x:
			// ahora las automáticas se calculan, así que se descartan.
			conditions: Array.isArray(c.conditions) ? c.conditions.filter((x) => x && typeof x.id === "string" && !(x as { auto?: unknown }).auto) : [],
			tempHp: typeof c.tempHp === "number" && c.tempHp > 0 ? c.tempHp : null,
		}));
	}

	/**
	 * Un `data.json` que no se puede leer (`loadData` da undefined; null si no existe): se guarda una copia, para poder
	 * repararlo a mano, porque lo siguiente que se guarde lo sustituye (1.12, punto 2).
	 */
	private async keepDamagedData(): Promise<void> {
		const dir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const name = `data-damaged-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
		try {
			await this.app.vault.adapter.copy(`${dir}/data.json`, `${dir}/${name}`);
			notify(T("main.damagedSettings", { name }), 0);
		} catch (e) {
			console.error("Strakes TTRPG: could not copy the damaged data.json", e);
		}
	}

	/**
	 * `data.json` cambió desde fuera (Sync u otro programa): se vuelve a leer, para no guardar encima lo de antes (1.12, punto 46).
	 * Los ajustes siguen siendo el mismo objeto, que tienen guardado muchas partes, y lo que no cambió, también el mismo valor
	 * (el bloque elegido en el editor de plantillas). Si el archivo no se puede leer (a medio copiar), no se hace nada.
	 */
	async onExternalSettingsChange(): Promise<void> {
		const raw: unknown = await this.loadData();
		if (!raw || typeof raw !== "object") return;
		const live = this.settings as unknown as Record<string, unknown>;
		this.readSettings(raw);
		const now = this.settings as unknown as Record<string, unknown>;
		for (const key of Object.keys(now)) if (JSON.stringify(now[key]) !== JSON.stringify(live[key])) live[key] = now[key];
		this.settings = live as unknown as StrakesSettings;
		this.tracker.reloaded();
		this.applyLinkColors();
		this.events.trigger("settings");
		this.events.trigger("combat");
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/**
	 * Comando «Alternar el español alternativo» (1.9, paso 2; ver `setAltSpanish`). Lo abierto se actualiza como al cambiar
	 * un ajuste; los nombres de los comandos y de la cinta, al reiniciar Obsidian (el aviso lo dice).
	 */
	private async toggleAltSpanish(): Promise<void> {
		this.settings.altSpanish = !this.settings.altSpanish;
		setAltSpanish(this.settings.altSpanish);
		await this.saveSettings();
		this.events.trigger("settings");
		const state = T(this.settings.altSpanish ? "main.altSpanishOn" : "main.altSpanishOff");
		notify(`${state} ${T(currentLanguage() === "es" ? "main.altSpanishRestart" : "main.altSpanishOnlyEs")}`);
	}

	/**
	 * Aplica los colores de los enlaces (ajustes → Enlaces), el color de cada condición y los del daño (ajustes → Plantillas)
	 * en todas las ventanas abiertas.
	 */
	applyLinkColors(): void {
		applyLinkColors(this.app.workspace, this.settings.linkColors, this.settings.linkBrokenColors, this.settings.conditionLinkColors, this.settings.damageColors);
	}

	// ---------- Comandos ----------

	private registerCommands(): void {
		addHistoryCommands(this);
		this.addCommand({ id: "open-player-screen", name: T("main.openPlayerScreen"), callback: () => this.openPlayerScreen(true) });
		this.addCommand({
			id: "player-screen-fullscreen",
			name: T("main.playerScreenToggleFullscreen"),
			callback: async () => (await this.openPlayerScreen(false))?.toggleFullscreen(),
		});
		this.addCommand({ id: "clear-player-screen", name: T("main.clearPlayerScreen"), callback: () => this.sendToPlayers(null) });
		this.addCommand({
			id: "send-active-file",
			name: T("main.sendActiveNoteImageTo"),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				const content = file ? this.contentForFile(file) : null;
				if (!content) return false;
				if (!checking) void this.sendToPlayers(content);
				return true;
			},
		});
		this.addCommand({
			id: "send-current-section",
			name: T("main.sendSectionToPlayerScreen"),
			editorCallback: (editor: Editor, view) => {
				const file = view.file;
				if (!file) return;
				const section = sectionOfLine(this, file, editor.getCursor().line);
				if (!section) {
					notify(T("main.theCursorIsntUnderAny"));
					void this.sendToPlayers({ kind: "note", path: file.path });
					return;
				}
				void this.sendToPlayers(section);
			},
		});
		this.addCommand({
			id: "send-selection",
			name: T("main.sendSelectionToPlayerScreen"),
			editorCheckCallback: (checking, editor, view) => {
				const sel = editor.getSelection();
				if (!sel.trim()) return false;
				if (!checking) void this.sendToPlayers({ kind: "text", markdown: sel, sourcePath: view.file?.path ?? "" });
				return true;
			},
		});
		this.addCommand({
			id: "send-image",
			name: T("main.pickAnImageAndSend"),
			callback: () => new ImagePickerModal(this.app, (f) => void this.sendToPlayers({ kind: "image", path: f.path })).open(),
		});
		this.addCommand({ id: "open-initiative", name: T("main.openInitiativeTracker"), callback: () => this.openInitiative() });
		this.addCommand({ id: "initiative-next", name: T("main.initiativeNextTurn"), callback: () => this.tracker.next() });
		this.addCommand({ id: "initiative-prev", name: T("main.initiativePreviousTurn"), callback: () => this.tracker.prev() });
		this.addCommand({
			id: "initiative-cycle-display",
			name: T("main.initiativeShowHideOnThe"),
			callback: async () => notify(T((await toggleInitiative(this)) ? "main.initiativeShownOnThePlayer" : "main.initiativeHiddenOnThePlayer")),
		});
		this.addCommand({ id: "create-map", name: T("main.createNewMapFromAn"), callback: () => this.pickImageForMap() });
		this.addCommand({
			id: "toggle-map-mode",
			name: T("main.toggleMapMode"),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MapView);
				if (!view?.mapData) return false;
				if (!checking) view.toggleEditing();
				return true;
			},
		});
		this.addCommand({ id: "create-statblock", name: T("main.createStatblock"), callback: () => void newStatblock(this) });
		this.addCommand({ id: "create-player-character", name: T("main.createCharacter"), callback: () => void newStatblock(this, undefined, true) });
		this.addCommand({ id: "create-spell", name: T("main.createSpell"), callback: () => void newSpell(this) });
		this.addCommand({ id: "import-spells", name: T("main.importSpells"), callback: () => importSpells(this) });
		this.addCommand({ id: "create-spell-base", name: T("main.createSpellBase"), callback: () => void createSpellBase(this) });
		this.addCommand({ id: "import-statblocks", name: T("main.importStatblocks"), callback: () => importStatblocks(this) });
		this.addCommand({ id: "open-template-editor", name: T("main.openTemplateEditor"), callback: () => void openTemplateEditor(this) });
		this.addCommand({ id: "toggle-alt-spanish", name: T("main.toggleAltSpanish"), callback: () => void this.toggleAltSpanish() });
		this.addCommand({
			id: "edit-statblock",
			name: T("main.editStatblock"),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || !statblockFrontmatter(this, file) || isEditingForm(this, file)) return false;
				// En la pestaña de la nota, que queda sustituida por el formulario.
				if (!checking) void openStatblockEditor(this, file, this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf ?? "tab");
				return true;
			},
		});
		// 1.8, paso 5: el formulario de conjuros, como el de statblocks.
		this.addCommand({
			id: "edit-spell",
			name: T("main.editSpell"),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || !spellFrontmatter(this, file) || isEditingForm(this, file)) return false;
				if (!checking) void openSpellEditor(this, file, this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf ?? "tab");
				return true;
			},
		});
	}

	/** Pestañas que acaban de dejar un formulario: la nota que abran, aunque sea la de antes, sale en modo lectura. */
	readonly formLeaves = new Set<WorkspaceLeaf>();

	/**
	 * Las notas de statblock y, desde la 1.9.3, las de conjuro se abren en modo lectura y con las propiedades plegadas (pedido del desarrollador:
	 * se ven en el bloque dibujado; las propiedades, desde la 1.5.2, también en las notas que no creó el plugin).
	 * Solo al abrir la nota en una pestaña, no al volver a ella: si se pasa a editar o se despliegan las
	 * propiedades, se respeta hasta que se abra otra nota en esa pestaña o se vuelva del formulario (1.9.3). Las demás
	 * notas no se tocan.
	 */
	private registerNoteReadingMode(): void {
		const lastFile = new WeakMap<WorkspaceLeaf, string>();
		const opened = (view: MarkdownView) => {
			const { leaf, file } = view;
			if (!file || lastFile.get(leaf) === file.path) return;
			lastFile.set(leaf, file.path);
			if (!statblockFrontmatter(this, file) && !spellFrontmatter(this, file)) return;
			// En modo lectura y con las propiedades plegadas (1.5.2, paso 7); el pliegue, después del cambio de modo.
			// Si mientras cambia de modo la pestaña ya abrió otra nota, esa no se pliega.
			void (async () => {
				if (view.getMode() === "source") await view.setState({ ...view.getState(), mode: "preview" }, { history: false });
				if (view.file === file) collapseOpenProperties(this, view, file);
			})().catch((e: unknown) => console.error("Strakes TTRPG: note reading view", e));
		};
		this.registerEvent(
			this.app.workspace.on("file-open", (file) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (file && view?.file === file) opened(view);
			}),
		);
		// Al volver de un formulario: Obsidian puede no avisar de que se abre la nota (si cree que es la misma de antes).
		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				for (const leaf of this.formLeaves) {
					const { view } = leaf;
					// Aún no ha dejado el formulario (salvo que se haya cerrado la pestaña).
					if (view instanceof NoteFormView && leaf.parent) continue;
					if (view instanceof MarkdownView) {
						if (!view.file) continue; // aún la está abriendo
						lastFile.delete(leaf);
						opened(view);
					}
					this.formLeaves.delete(leaf);
				}
			}),
		);
	}

	private registerMenus(): void {
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile, _source: string, leaf?: WorkspaceLeaf) => {
				if (file instanceof TFolder)
					menu.addItem((i) =>
						i
							.setTitle(T("main.newStatblock"))
							.setIcon("scroll-text")
							.setSection("action")
							.onClick(() => void newStatblock(this, file.path)),
					);
				if (!(file instanceof TFile)) return;
				// Menú de una nota de statblock o de personaje (1.12, 4.9): abre su formulario.
				if (statblockFrontmatter(this, file) && !(leaf?.view instanceof NoteFormView))
					menu.addItem((i) =>
						i
							.setTitle(T("sbForm.edit"))
							.setIcon("pencil")
							.setSection("action")
							.onClick(() => void openStatblockEditor(this, file)),
					);
				// Menú de una nota de conjuro (maqueta final de conjuros, 6): abre su formulario.
				if (spellFrontmatter(this, file) && !(leaf?.view instanceof NoteFormView))
					menu.addItem((i) =>
						i
							.setTitle(T("spellForm.edit"))
							.setIcon("pencil")
							.setSection("action")
							.onClick(() => void openSpellEditor(this, file)),
					);
				const content = this.contentForFile(file);
				if (content)
					menu.addItem((i) =>
						i
							.setTitle(T("main.sendToPlayerScreen"))
							.setIcon("monitor-up")
							.setSection("action")
							.onClick(() => void this.sendToPlayers(content)),
					);
				if (isImageFile(file))
					menu.addItem((i) =>
						i
							.setTitle(T("main.createMapFromThisImage"))
							.setIcon("map")
							.setSection("action")
							.onClick(() => void this.createMap(file)),
					);
			}),
		);
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor, view) => {
				if (!(view instanceof MarkdownView)) return;
				const sel = editor.getSelection();
				if (sel.trim())
					menu.addItem((i) =>
						i
							.setTitle(T("main.sendSelectionToPlayerScreen"))
							.setIcon("monitor-up")
							.onClick(() => void this.sendToPlayers({ kind: "text", markdown: sel, sourcePath: view.file?.path ?? "" })),
					);
				if (view.file) addSectionItem(this, menu, sectionOfLine(this, view.file, editor.getCursor().line));
				if (!sel.trim()) return;
				// «Enlazar como» Conjuro / Criatura / Condición (2026-11-26; `links/linkMenu.ts`).
				addLinkAsItems(menu, true, (kind) => editor.replaceSelection(wrapLinkTag(sel, kind)));
			}),
		);
	}

	private contentForFile(file: TFile): PlayerContent {
		if (file.extension === "md") return { kind: "note", path: file.path };
		if (isImageFile(file)) return { kind: "image", path: file.path };
		if (file.extension === MAP_EXTENSION) return { kind: "map", path: file.path, region: null };
		return null;
	}

	// ---------- Pantalla de jugadores ----------

	/** Abre (o reutiliza) la ventana de la pantalla de jugadores. */
	async openPlayerScreen(focus: boolean): Promise<PlayerScreenView | null> {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
		let leaf: WorkspaceLeaf;
		if (existing) {
			leaf = existing;
		} else {
			leaf = this.app.workspace.openPopoutLeaf({ size: { width: 1280, height: 720 } });
			await leaf.setViewState({ type: VIEW_TYPE_PLAYER, active: true });
			this.events.trigger("player-screen");
		}
		await leaf.loadIfDeferred();
		if (focus) await this.app.workspace.revealLeaf(leaf);
		return leaf.view instanceof PlayerScreenView ? leaf.view : null;
	}

	/**
	 * Se cerró una pantalla de jugadores. Si ya no queda ninguna, se olvida lo que mostraba: los
	 * editores quitan el marco y la atenuación, y enviar algo vuelve a abrir la ventana. Se comprueba
	 * un instante después, cuando la hoja cerrada ya no cuenta (y por si solo se movió de ventana).
	 */
	playerScreenClosed(): void {
		window.setTimeout(() => {
			if (this.unloaded) return;
			// Con la ventana cerrada nadie ve la iniciativa: queda oculta, para que no salga sola al enviar algo (1.12, T1).
			if (this.settings.initiativeDisplay !== "off" && !this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER).length) {
				this.settings.initiativeDisplay = "off";
				void this.saveSettings();
				this.events.trigger("settings");
			}
			this.events.trigger("player-screen");
			if (this.playerContent === null || this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER).length) return;
			this.playerContent = null;
			this.events.trigger("player-content");
		}, 0);
	}

	async sendToPlayers(content: PlayerContent): Promise<void> {
		this.playerContent = content;
		if (content) await this.openPlayerScreen(false);
		this.events.trigger("player-content");
	}

	/**
	 * Pone un mapa en la pantalla de jugadores con la región indicada. Si ese mapa ya se está
	 * mostrando, solo cambia la región (sin volver a crear el mapa), con animación si se pide.
	 */
	async sendMapToPlayers(path: string, region: MapRegion | null, animate: boolean): Promise<void> {
		const pc = this.playerContent;
		if (pc && pc.kind === "map" && pc.path === path) {
			pc.region = region;
			this.events.trigger("player-map-view", animate);
			return;
		}
		await this.sendToPlayers({ kind: "map", path, region });
	}

	/**
	 * Etiquetas que ven los jugadores en cada mapa (por ruta del .smap). Solo en memoria: mostrar
	 * etiquetas es circunstancial y no se guarda (decisión del desarrollador). Al empezar, ninguna.
	 */
	private playerLabelState = new Map<string, LabelState>();

	playerLabels(path: string): LabelState {
		return this.playerLabelState.get(path) ?? { pins: false, routes: false, zones: false };
	}

	setPlayerLabels(path: string, state: LabelState): void {
		this.playerLabelState.set(path, state);
		this.events.trigger("player-labels", path);
	}

	/**
	 * Láser y lápiz de cada mapa (por ruta del .smap). Solo en memoria: los dibujos no se guardan y
	 * se borran al cerrar Obsidian (aunque se cierre y reabra el mapa, siguen ahí).
	 */
	private laserStates = new Map<string, LaserState>();
	private penStates = new Map<string, Stroke[]>();
	/** Color del lápiz elegido en la barra en esta sesión (null = el del láser). */
	penColor: string | null = null;

	laserFor(path: string): LaserState {
		let st = this.laserStates.get(path);
		if (!st) {
			st = { pointer: null, color: this.settings.laserColor, strokes: [] };
			this.laserStates.set(path, st);
		}
		return st;
	}

	penFor(path: string): Stroke[] {
		let st = this.penStates.get(path);
		if (!st) {
			st = [];
			this.penStates.set(path, st);
		}
		return st;
	}

	/** Al renombrar o mover un mapa, su estado en memoria (etiquetas de jugadores, láser, lápiz) pasa a la ruta nueva. */
	private moveMapState(oldPath: string, newPath: string): void {
		const move = <T>(map: Map<string, T>): boolean => {
			const value = map.get(oldPath);
			if (value === undefined) return false;
			map.delete(oldPath);
			map.set(newPath, value);
			return true;
		};
		if (move(this.playerLabelState)) this.events.trigger("player-labels", newPath);
		if (move(this.laserStates)) this.events.trigger("map-laser", newPath);
		if (move(this.penStates)) this.events.trigger("map-pen", newPath);
	}

	/** Proporción (ancho / alto) de la pantalla de jugadores, o null si no está abierta. */
	playerAspect(): number | null {
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0]?.view;
		return view instanceof PlayerScreenView ? view.contentAspect() : null;
	}

	// ---------- Iniciativa ----------

	/**
	 * Ventana Encuentros (1.5, paso 7): flotante, en la ventana desde la que se abre (`EncountersPanel`). Si ya está
	 * abierta ahí, pasa al frente; si estaba en otra ventana, se cierra allí. Desde los ajustes, se cierran
	 * (`app.setting` no es pública: si falta, quedan abiertos). Con `draft` (2026-11-28, «Guardar como
	 * encuentro…»), abre ese encuentro nuevo sin nombre para editarlo y guardarlo.
	 */
	async openEncounters(draft?: Encounter, origin?: DraftOrigin): Promise<void> {
		(this.app as unknown as { setting?: { close?: () => void } }).setting?.close?.();
		let panel = this.encountersPanel;
		if (panel?.isIn(activeDocument)) panel.toFront();
		else {
			if (panel && !(await panel.close())) return;
			panel = this.encountersPanel = new EncountersPanel(this, activeDocument);
			await panel.show();
		}
		if (draft) await panel.openDraft(draft, origin);
	}

	/** La ventana Encuentros abierta (una a la vez). */
	encountersPanel: EncountersPanel | null = null;

	// Renombrados pendientes de aplicar (ver `onRename`): a los encuentros guardados, a las marcas de enlace (1.9, paso 6) y a los mapas.
	private encounterRenames = new RenameBatch<[string, string]>((batch) => this.updateEncountersAfterRenames(batch));
	private tagRenames = new RenameBatch<{ file: TFile; oldPath: string }>((batch) => updateTagsAfterRenames(this, batch));
	private mapRenames = new RenameBatch<{ file: TFile; oldPath: string }>((batch) => this.updateMapsAfterRenames(batch));

	/**
	 * Los statblocks y los retratos de los encuentros guardados siguen a sus archivos al
	 * renombrarlos o moverlos: el encuentro abierto en la ventana Encuentros, en memoria; los demás, en su JSON.
	 */
	private async updateEncountersAfterRenames(renames: [string, string][]): Promise<void> {
		// El abierto en la ventana, en pantalla (y en su copia guardada); todos los archivos, aquí.
		this.encountersPanel?.applyVaultRenames(renames);
		for (const f of await listEncounters(this)) if (applyRenames(f.encounter, renames)) await writeEncounter(this, f.encounter, f.path);
	}

	/**
	 * Retratos cuya imagen ya no está en su ruta (1.5.1, paso 3): se buscan con `movedPortraitPaths` y, si aparece,
	 * la ruta se corrige como en un renombrado: en el combate (y sus copias de deshacer) y en los retratos recordados
	 * (los encuentros no guardan retratos desde el paso 3b). Al arrancar (con la bóveda ya leída) y al cargar un encuentro (por si las imágenes
	 * llegaron después, p. ej. al sincronizar), con un aviso si corrige alguno. Devuelve lo corregido.
	 */
	async repairMovedPortraits(): Promise<[string, string][]> {
		const paths: string[] = [];
		for (const c of this.settings.combat.combatants) if (c.portrait) paths.push(c.portrait.path);
		for (const p of Object.values(this.settings.portraitMemory)) paths.push(p.path);
		const images = this.app.vault
			.getFiles()
			.filter((f) => IMAGE_EXTENSIONS.includes(f.extension.toLowerCase()))
			.map((f) => f.path);
		const moves = movedPortraitPaths(paths, images);
		if (!moves.length) return moves;
		for (const [oldPath, newPath] of moves) {
			this.tracker.rewriteHistory((s) => {
				for (const c of s.combatants) if (c.portrait?.path === oldPath) c.portrait.path = newPath;
			}, JSON.stringify(oldPath));
			for (const p of Object.values(this.settings.portraitMemory)) if (p.path === oldPath) p.path = newPath;
		}
		await this.saveSettings();
		this.events.trigger("combat");
		notify(T("portrait.movedPortraitsRepaired", { count: moves.length }), 8000);
		return moves;
	}

	async openInitiative(): Promise<void> {
		let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_INITIATIVE)[0];
		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf("split");
			await leaf.setViewState({ type: VIEW_TYPE_INITIATIVE, active: true });
		}
		await this.app.workspace.revealLeaf(leaf);
	}

	// ---------- Mapas ----------

	/**
	 * Permite incrustar mapas en notas con ![[mapa.smap]].
	 * Usa `app.embedRegistry`, una API interna de Obsidian (la misma que usan Canvas y Bases);
	 * si algún día cambia, el plugin sigue funcionando y solo se pierde el embed.
	 */
	private registerMapEmbeds(): void {
		type EmbedRegistry = {
			registerExtension(ext: string, creator: (ctx: EmbedContext, file: TFile, subpath: string) => Component): void;
			unregisterExtension(ext: string): void;
			isExtensionRegistered?(ext: string): boolean;
		};
		const registry = (this.app as unknown as { embedRegistry?: EmbedRegistry }).embedRegistry;
		if (!registry?.registerExtension) {
			console.warn("Strakes TTRPG: this Obsidian version doesn't support map embeds.");
			return;
		}
		try {
			if (registry.isExtensionRegistered?.(MAP_EXTENSION)) registry.unregisterExtension(MAP_EXTENSION);
			registry.registerExtension(MAP_EXTENSION, (ctx, file, subpath) => new MapEmbed(this, ctx, file, subpath ?? ""));
			this.register(() => registry.unregisterExtension(MAP_EXTENSION));
		} catch (e) {
			console.error("Strakes TTRPG: could not register map embeds", e);
		}
	}

	private pickImageForMap(): void {
		new ImagePickerModal(this.app, (f) => void this.createMap(f), T("main.chooseTheMapImage")).open();
	}

	async createMap(image: TFile): Promise<void> {
		let size = { width: 0, height: 0 };
		try {
			size = await loadImageSize(this.app.vault.getResourcePath(image));
		} catch {
			notify(T("main.couldntReadTheImageIt"));
		}
		const folder = this.settings.mapFolder || image.parent?.path || "";
		if (folder && !(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) await this.app.vault.createFolder(folder);
		let path = normalizePath(`${folder}/${image.basename}.${MAP_EXTENSION}`);
		for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder}/${image.basename} ${n}.${MAP_EXTENSION}`);
		const data = emptyMap(image.path, size.width, size.height, this.settings.displayUnit);
		const file = await this.app.vault.create(path, JSON.stringify(data, null, "\t"));
		const leaf = this.app.workspace.getLeaf(true);
		await leaf.openFile(file);
		// Los mapas se abren en Visualización; el recién creado, listo para preparar.
		if (leaf.view instanceof MapView) leaf.view.setEditing(true);
		notify(T("main.mapCreated", { path: file.path }));
	}

	/** Al renombrar o mover un archivo: actualiza lo que muestra la pantalla de jugadores, el estado en memoria de los mapas, los retratos y los mapas que lo enlazan. */
	private async onRename(file: TAbstractFile, oldPath: string): Promise<void> {
		if (!(file instanceof TFile)) return;
		const pc = this.playerContent;
		if (pc && pc.kind !== "text" && pc.path === oldPath) {
			pc.path = file.path;
			// Se redibuja para que el título de la nota mostrada lleve el nombre nuevo.
			this.events.trigger("player-content");
		}
		// Etiquetas de los jugadores, láser y lápiz de un mapa: van por la ruta del .smap, así que
		// pasan a la nueva (si no, al renombrar o mover un mapa abierto dejarían de verse).
		this.moveMapState(oldPath, file.path);

		// Retratos y statblocks (1.5) de los combatientes: en el combate y en sus copias de deshacer (paso 9: si no,
		// deshacer devolvía la ruta vieja).
		let portraitsChanged = this.tracker.rewriteHistory((s) => {
			for (const c of s.combatants) {
				if (c.portrait && c.portrait.path === oldPath) c.portrait.path = file.path;
				if (c.statblock === oldPath) c.statblock = file.path;
			}
			renameLinks(s, new Map([[oldPath, file.path]]));
		}, JSON.stringify(oldPath));
		// Retratos recordados por nombre.
		for (const p of Object.values(this.settings.portraitMemory)) {
			if (p.path === oldPath) {
				p.path = file.path;
				portraitsChanged = true;
			}
		}
		// Columnas de las fichas flotantes y del panel, por statblock: siguen a la nota.
		for (const map of [this.settings.popoverColumns, this.settings.panelColumns] as Record<string, number>[])
			if (oldPath in map) {
				map[file.path] = map[oldPath];
				delete map[oldPath];
				portraitsChanged = true;
			}
		// Retratos recordados por statblock: siguen a la nota.
		const oldKey = `${STATBLOCK_PORTRAIT_PREFIX}${oldPath}`;
		const memory = this.settings.portraitMemory;
		if (memory[oldKey]) {
			memory[`${STATBLOCK_PORTRAIT_PREFIX}${file.path}`] = memory[oldKey];
			delete memory[oldKey];
			portraitsChanged = true;
		}
		if (portraitsChanged) {
			await this.saveSettings();
			this.events.trigger("combat");
		}
		// Encuentros guardados (1.5, paso 7): sus statblocks y retratos.
		this.encounterRenames.push([oldPath, file.path]);

		// Marcas de enlace (1.9, paso 6): las que llevaban a una nota de criatura o de conjuro renombrada pasan al nombre nuevo.
		if (file.extension === "md") this.tagRenames.push({ file, oldPath });

		// Mapas: solo pueden enlazar notas, otros mapas, lienzos e imágenes (la del mapa). Renombrar
		// cualquier otra cosa no los afecta. Los renombrados se agrupan (mover una carpeta genera
		// uno por archivo) y cada mapa se revisa una sola vez por grupo.
		if (MAP_LINKABLE_EXTENSIONS.has(file.extension.toLowerCase())) this.mapRenames.push({ file, oldPath });
	}

	/**
	 * Aplica a los mapas un grupo de renombrados: lee cada .smap una vez y solo reescribe los
	 * que mencionan alguna de las rutas o nombres antiguos (imagen del mapa y enlaces de marcadores,
	 * rutas y zonas, con los nombres automáticos de los que tienen AUTO).
	 */
	private async updateMapsAfterRenames(batch: { file: TFile; oldPath: string }[]): Promise<void> {
		// Búsqueda rápida: ¿el mapa menciona la ruta o el nombre antiguo de alguno?
		const needles = batch.map((r) => ({
			path: JSON.stringify(r.oldPath).slice(1, -1),
			base: (r.oldPath.split("/").pop() ?? r.oldPath).replace(/\.md$/, "").toLowerCase(),
		}));
		for (const f of this.app.vault.getFiles()) {
			if (f.extension !== MAP_EXTENSION) continue;
			let text: string;
			try {
				text = await this.app.vault.cachedRead(f);
			} catch {
				continue; // Borrado mientras se revisaban los demás.
			}
			const lower = text.toLowerCase();
			if (!needles.some((n) => text.includes(n.path) || lower.includes(n.base))) continue;
			await this.app.vault.process(f, (current) => {
				try {
					const d = JSON.parse(current) as { image?: unknown; pins?: unknown; routes?: unknown; zones?: unknown };
					const pins = Array.isArray(d.pins) ? (d.pins as { link?: unknown }[]) : [];
					// Las rutas y las zonas también enlazan notas (1.3).
					const routes = Array.isArray(d.routes) ? (d.routes as { link?: unknown }[]) : [];
					const zones = Array.isArray(d.zones) ? (d.zones as { link?: unknown }[]) : [];
					let changed = false;
					// En orden: si un archivo se renombró dos veces seguidas, se aplican las dos.
					for (const { file, oldPath } of batch) {
						if (d.image === oldPath) {
							d.image = file.path;
							changed = true;
						}
						for (const p of [...pins, ...routes, ...zones]) {
							if (typeof p.link !== "string") continue;
							const w = parseWikilink(p.link);
							if (!linkpathMatchesPath(w.linkpath, oldPath)) continue;
							// Si el nombre sigue resolviendo a otra nota distinta, ese enlace no era a la renombrada.
							const still = this.app.metadataCache.getFirstLinkpathDest(w.linkpath, f.path);
							if (still && still !== file) continue;
							const updated = wikilinkFor(this.app, file, f.path, w.subpath, w.alias);
							if (updated !== p.link) {
								p.link = updated;
								changed = true;
							}
						}
					}
					// Marcadores con AUTO: el nombre sigue a la nota renombrada (y los portales a ellos).
					// Rutas y zonas con AUTO: igual, desde su enlace.
					if (changed)
						for (const list of [pins, routes, zones]) applyAutoNames(list.filter((p): p is AutoNamePin => typeof (p as { id?: unknown }).id === "string"));
					return changed ? JSON.stringify(d, null, "\t") : current;
				} catch {
					return current;
				}
			});
		}
	}
}

/** Archivos que un mapa puede enlazar: notas, mapas y lienzos (marcadores) e imágenes (la del mapa). */
const MAP_LINKABLE_EXTENSIONS = new Set(["md", MAP_EXTENSION, "canvas", ...IMAGE_EXTENSIONS]);
