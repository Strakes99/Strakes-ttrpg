import * as L from "leaflet";
import { segmented, setIconDisabled, sliderWithNumber } from "../ui/controls";
import { HistoryOwner, registerHistoryKeys } from "../ui/history";
import { notify } from "../ui/notify";
import { Keymap, Menu, PaneType, Scope, setIcon, Setting, setTooltip, TextFileView, TFile, WorkspaceLeaf } from "obsidian";
import { numberLocale, T } from "../i18n";
import type StrakesTTRPG from "../main";
import { LabelState, MapRegion, uid, VIEW_TYPE_MAP } from "../types";
import { menuPlace, showMenu } from "../ui/menu";
import { holdButton } from "../ui/typing";
import { choiceDialog, loadImageSize, promptText } from "../ui/modals";
import { DrawingLayer, laserStrokeExpired, Stroke } from "./drawing";
import { constrainAngle, curvePoint, distToSegment, Pt } from "./geometry";
// Mayús pulsada antes de hacer clic también arrastra (para alinear): ver leafletPatch.ts.
import "./leafletPatch";
import { ensureZonePane, nodeMarker, portalArrowLayers, pinIcon, pinTooltipOptions, segmentLabel, tooltipText, zoneNameLabel, zoneStyle } from "./render";
import { pointInPolygon } from "./geometry";
import { onMiddleClick, PinHoverParent } from "./hover";
import { applyAutoNames } from "./autoName";
import { linktextOf, parseWikilink, resolveWikilink } from "./links";
import {
	bendsOf,
	ItemType,
	isItemVisible,
	isPlayerVisible,
	legsTime,
	deleteNode,
	distanceTime,
	formatDistance,
	paceSpeed,
	fastestPath,
	formatTotal,
	convertMapUnit,
	portalLinks,
	unitOptions,
	unitFactor,
	formatHours,
	formatTravelTime,
	MapData,
	MapLayer,
	MapPin,
	MapRoute,
	MapZone,
	nearestSegment,
	nodeMap,
	normalizeMap,
	Pace,
	PACES,
	parseDistanceInput,
	withoutRoute,
	PathResult,
	pathGeometry,
	DEFAULT_ICON_COLOR,
	DEFAULT_PIN_COLOR,
	DEFAULT_ZONE_COLOR,
	pixelDistance,
	pruneNodes,
	reverseRoute,
	ROUTE_COLORS,
	routePath,
	routeTime,
	routeTotal,
	samePath,
	RouteNode,
	segmentControlPoints,
	shortestPath,
	splitSegment,
} from "./mapData";
import { applyEdits, applyRouteEdits, checkLayer } from "./dialogEdits";
import { containerText, layerKey, MapPanel, revealedLines } from "./MapPanel";
import { alsoRevealed, hiddenBy, MapItem, revealedBy, setItemShown, showAround, Who } from "./panelData";
import { editSegmentDialog, mapProps, MapPropsModal, PinModal, RouteModal, ZoneModal } from "./mapModals";
import { regionBounds } from "../player/PlayerMap";
import { FogLayer } from "./fogLayer";
import { mapSettingsChanged } from "./mapSettings";
import { addZoomButtons } from "./zoomButtons";
import { BRUSH_STEPS, brushPosition, brushSizeAt, brushSizeRange, clampBrushSize, DEFAULT_FOG_COLOR, FogStroke } from "./fogData";

/** ¿Mayús pulsada en este evento de Leaflet? (al arrastrar, su originalEvent es el del ratón) */
const shiftHeld = (e: L.LeafletEvent): boolean => (e as { originalEvent?: MouseEvent }).originalEvent?.shiftKey === true;

type Mode = "navigate" | "pin" | "route" | "zone" | "measure" | "laser" | "pen" | "eraser" | "fog" | "calibrate" | "pick-target";

/** Herramientas de un solo modo del mapa (1.12, paso 3a); las demás están en Visualización y en Edición. */
const EDIT_TOOLS: ReadonlySet<Mode> = new Set<Mode>(["pin", "route", "zone", "calibrate", "pick-target"]);
const VIEW_TOOLS: ReadonlySet<Mode> = new Set<Mode>(["laser", "pen", "eraser"]);
const toolAllowed = (mode: Mode, editing: boolean): boolean => !(editing ? VIEW_TOOLS : EDIT_TOOLS).has(mode);

function modeHint(mode: Mode): string {
	switch (mode) {
		case "navigate":
			return "";
		case "pin":
			return T("mapView.clickTheMapToPlace");
		case "route":
			return T("mapView.clickAddANodeClicking");
		case "zone":
			return T("mapView.zoneClickToAddVertices");
		case "measure":
			return T("mapView.clickTwoNodesToCalculate");
		case "laser":
			return T("mapView.laserMoveTheCursorTo");
		case "pen":
			return T("mapView.penHoldTheClickAnd");
		case "eraser":
			return T("mapView.eraserClickOrDragOver");
		case "fog":
			return T("mapView.fogHoldTheClickAnd");
		case "calibrate":
			return T("mapView.clickTwoPointsWhoseReal");
		case "pick-target":
			return T("mapView.clickTheMapOrAnother");
	}
}

/** Asidero de una ruta o de una zona (vértice, punto de curva o fantasma), con el color de la suya. */
const handleIcon = (cls: string) => L.divIcon({ className: cls, html: "", iconSize: [12, 12], iconAnchor: [6, 6] });
const colorHandle = (m: L.Marker, color: string) => m.on("add", () => m.getElement()?.setCssProps({ "--route-color": color }));

/** Borra un marcador; los portales que llevaban a él se quedan sin destino. */
function deletePin(data: MapData, id: string): void {
	data.pins = data.pins.filter((x) => x.id !== id);
	for (const o of data.pins) if (o.targetPinId === id) o.targetPinId = undefined;
}

/** Vista de los archivos .smap: mapa de imagen con pines, capas, rutas y portales. */
export class MapView extends TextFileView implements HistoryOwner {
	mapData: MapData | null = null;

	private map: L.Map | null = null;
	private imageOverlay: L.ImageOverlay | null = null;
	private loadedImage = "";
	private groups = new Map<string, { pins: L.LayerGroup; routes: L.LayerGroup; zones: L.LayerGroup }>();
	private routeLines = new Map<string, L.Polyline>();
	/** Polígono de Leaflet de cada zona. */
	private zonePolygons = new Map<string, L.Polygon>();
	/** Círculo que indica dónde se pegará el vértice de zona (un nodo o un vértice de otra zona), o el punto con Mayús. */
	private snapIndicator: L.CircleMarker | null = null;
	/** Zona seleccionada (sus vértices, en edición) y vértices de la que se dibuja. */
	private selectedZoneId: string | null = null;
	private draftZone: Pt[] = [];
	/** Marcadores de Leaflet de cada pin y de cada nodo (uno por ruta que lo usa), para moverlos al arrastrar. */
	private pinMarkers = new Map<string, L.Marker>();
	private nodeMarkers = new Map<string, L.Marker[]>();
	/** Nodo al que se anclaría el marcador que se está arrastrando. */
	private snapTarget: RouteNode | null = null;
	/** Marcador al que se anclaría el nodo que se está arrastrando. */
	private pinSnapTarget: MapPin | null = null;
	/**
	 * Anclaje automático (botón del ancla, solo en Edición). Apagado, no se crean
	 * anclas nuevas; las que ya existen siguen funcionando. No se guarda: al abrir el mapa, encendido.
	 */
	private autoAnchor = true;
	private overlay: L.LayerGroup | null = null; // medición y efectos
	private draftLayer: L.LayerGroup | null = null; // vista previa al dibujar rutas
	private pendingBends: Pt[] = [];
	/** Cuadro abierto de la barra («Tu vista» o «Jugadores») y cómo dejar de esperar el clic fuera. */
	private seeOpen: "dm" | "players" | null = null;
	private seeRelease: (() => void) | null = null;
	/** La ruta que se extiende, como estaba antes: «Descartar» la deja así. En una nueva, null. */
	private routeBefore: { route: MapRoute; nodes: RouteNode[]; snapshot: string | null } | null = null;

	private mode: Mode = "navigate";
	/**
	 * Edición (true) o Visualización (1.12, paso 3a), como los modos de una nota. En Visualización no se crea, mueve, edita ni
	 * elimina nada; sí se muestra y se oculta, y se pinta la niebla. No se guarda: un mapa se abre en Visualización.
	 */
	private editing = false;
	private modeBtn: HTMLElement | null = null;
	private propsBtn: HTMLElement | null = null;
	/** Tus etiquetas (botón de las etiquetas de la barra). No se guardan: al abrir el mapa, apagadas. */
	private labels: LabelState = { pins: false, routes: false, zones: false };
	/** Capa activa: si es una capa del usuario, los pines y rutas nuevos van ahí. */
	private currentLayerId: string | null = null;
	private selectedRouteId: string | null = null;

	private activeRouteId: string | null = null;
	private activeRouteIsNew = false;
	/** true = los nodos nuevos se añaden al principio de la ruta («Extender desde el inicio»). */
	private extendAtStart = false;
	private measureFrom: { pt: Pt; nodeId?: string } | null = null;
	/** Mensaje de la medición en sus opciones («Elige el punto de llegada…», «No hay camino…»). */
	private measureMessage = "";
	/** Puntos de salida y llegada de la medición, para dibujarlos. */
	private measurePoints: Pt[] = [];
	/**
	 * Última medición, para recalcular los textos si cambia el paso. En un camino,
	 * `fastest` es null si coincide con el más corto; `show` es el que se resalta en el mapa.
	 */
	private lastMeasure:
		| { kind: "path"; shortest: PathResult; fastest: PathResult | null; show: "shortest" | "fastest" }
		| { kind: "line"; from: Pt; to: Pt; distance: number }
		| null = null;
	private calibrateFrom: Pt | null = null;
	private pickTargetPin: MapPin | null = null;
	private pinHover = new PinHoverParent(() => this.plugin.settings.pinPreviewTitle);
	private needsFit = true;
	/** Tiempo real: mientras está activo, los jugadores siguen esta vista. */
	private livePlayers = false;
	private liveFrame = 0;
	/** Flechas de los portales encendidas (botón de la barra). Solo en memoria: empieza apagado al abrir el mapa. */
	private portalArrows = false;
	private portalArrowLayer: L.LayerGroup | null = null;
	/** Última posición del ratón sobre el mapa (para la guía de Mayús al pulsarla o soltarla sin moverlo). */
	private lastMouse: L.LatLng | null = null;
	/** Línea discontinua de la guía de Mayús al dibujar, medir y calibrar. */
	private alignGuide: L.Polyline | null = null;
	/** Marco de la vista de jugadores (div fijo sobre el mapa) y rectángulo de lo que ven ahora. */
	private frameEl: HTMLElement | null = null;
	private playerRect: L.LayerGroup | null = null;
	/** Capa del láser y el lápiz; trazo o borrado en curso; avisos pendientes. */
	private drawLayer: DrawingLayer | null = null;
	private drawing: { kind: "laser" | "pen" | "eraser" | "fog"; stroke: Stroke | null; fogStroke?: FogStroke; pointerId: number } | null = null;
	/** Niebla de guerra (semitransparente: vista del DM) y círculo del pincel que sigue al cursor. */
	private fogLayer: FogLayer | null = null;
	private brushCursor: L.Circle | null = null;
	/** Niebla oculta en tu vista (botón de la nube): no se borra; los jugadores la siguen viendo. No se guarda. */
	private fogHidden = false;
	private drawFrame = 0;
	private drawDirty = { laser: false, pen: false };
	/** true mientras se adapta tu vista a un cambio de tamaño: esos movimientos no se envían. */
	private adapting = false;

	private toolbarEl!: HTMLElement;
	private mapEl!: HTMLElement;
	private panelEl!: HTMLElement;
	private panel!: MapPanel;
	/** Lo que señala un elemento oculto (`pointOut`). */
	private spot: { layer: L.Layer; timer: number } | null = null;
	/** Opciones de la herramienta activa, en una línea sobre el mapa (`renderOptions`), y la caja del mapa que las contiene. */
	private optionsEl!: HTMLElement;
	private stageEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private panelOpen = true;
	/**
	 * Texto original de un .smap que no se pudo leer (JSON no válido o que no es un objeto).
	 * Mientras no es null, el mapa no se muestra ni se edita y getViewData() devuelve este
	 * texto tal cual: así ningún guardado de Obsidian puede sobrescribir el archivo dañado.
	 */
	private brokenText: string | null = null;
	/** Aviso de imagen no encontrada. Va en una línea debajo del mapa (ver renderStatus). */
	private imageWarning = "";

	constructor(leaf: WorkspaceLeaf, private plugin: StrakesTTRPG) {
		super(leaf);
		// Como Canvas y Bases (también JSON): si el archivo cambia en disco mientras hay cambios sin
		// guardar, Obsidian no intenta combinarlos línea a línea (eso puede quitar bloques enteros del
		// JSON, p. ej. todo lo de una capa): carga la versión del disco tal cual. No está en la API pública.
		(this as unknown as { isPlaintext: boolean }).isPlaintext = false;
		this.scope = new Scope(this.app.scope);
		registerHistoryKeys(plugin, this);
		// La tecla de Obsidian para cambiar de modo en una nota, fija también aquí (P23).
		this.scope.register(["Mod"], "e", () => {
			this.toggleEditing();
			return false;
		});
		this.scope.register([], "Escape", () => {
			this.escape();
			return false;
		});
		this.scope.register([], "Enter", () => {
			// Con el teclado en un botón o un campo de la barra, el recuadro, el panel o la cabecera, Intro es suyo («Descartar»; 1.12, M3).
			const focused = this.contentEl.doc.activeElement as HTMLElement | null;
			const own = [this.toolbarEl, this.optionsEl, this.panelEl, this.undoBtn, this.redoBtn, this.propsBtn, this.modeBtn];
			if (focused && own.some((x) => x?.contains(focused)) && focused.matches(":focus-visible")) return true;
			if (this.mode === "zone") {
				this.finishZone();
				return false;
			}
			if (this.mode !== "route") return true;
			this.finishRoute();
			return false;
		});
	}

	getViewType(): string {
		return VIEW_TYPE_MAP;
	}
	getDisplayText(): string {
		return this.file?.basename ?? T("mapView.map");
	}
	getIcon(): string {
		return "map";
	}

	// ---------- Ciclo de vida ----------

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass("strakes-map-view");
		// Iconos SVG importados o recargados: redibujar los pines.
		this.registerEvent(
			this.plugin.events.on("icons", () => {
				this.panel.invalidate();
				this.renderAll();
			}),
		);
		// Pantalla de jugadores: qué muestra, qué región y de qué tamaño es su ventana.
		this.registerEvent(this.plugin.events.on("player-content", () => this.renderAll()));
		this.registerEvent(this.plugin.events.on("player-map-view", () => this.updatePlayerFrame()));
		this.registerEvent(this.plugin.events.on("player-resize", () => this.updatePlayerFrame()));
		// Etiquetas de los jugadores cambiadas (desde este u otro editor del mismo mapa).
		this.registerEvent(
			this.plugin.events.on("player-labels", (path) => {
				if (path === this.file?.path) this.renderToolbar();
			}),
		);
		const changed = mapSettingsChanged(() => this.plugin.settings);
		this.registerEvent(
			this.plugin.events.on("settings", () => {
				if (!changed()) return;
				this.panel.invalidate();
				this.applyMapSettings();
				this.renderAll();
			}),
		);
		this.toolbarEl = root.createDiv("strakes-map-toolbar");
		const body = root.createDiv("strakes-map-body");
		this.stageEl = body.createDiv("strakes-map-stage");
		this.mapEl = this.stageEl.createDiv("strakes-map-canvas");
		this.optionsEl = this.stageEl.createDiv("strakes-map-options");
		this.panelEl = this.stageEl.createDiv("strakes-map-panel");
		this.panelOpen = this.plugin.settings.mapPanelOpen;
		this.panel = this.createPanel(this.panelEl);
		this.errorEl = body.createDiv("strakes-map-error");
		this.errorEl.hide();
		this.statusEl = root.createDiv("strakes-map-status");

		// La cabecera, como en los formularios (P18): modo, propiedades, Deshacer y Rehacer. `addAction` pone cada botón delante
		// de los anteriores: van al revés.
		this.redoBtn = this.addAction("redo-2", T("mapView.redo"), () => this.redo());
		this.undoBtn = this.addAction("undo-2", T("mapView.undo"), () => this.undo());
		this.updateHistoryButtons();
		this.propsBtn = this.addAction("settings", T("mapView.mapProperties"), () => this.openProps());
		this.modeBtn = this.addAction("edit-3", T("mapView.switchToEditing"), () => this.toggleEditing());
		this.updateModeButtons();
	}

	async onClose(): Promise<void> {
		this.closeSee();
		this.clearSpot();
		if (this.liveFrame) this.mapEl.win.cancelAnimationFrame(this.liveFrame);
		if (this.drawFrame) this.mapEl.win.cancelAnimationFrame(this.drawFrame);
		this.fogLayer?.remove();
		this.drawLayer?.remove();
		this.map?.remove();
		this.map = null;
		// Deja el archivo (`onUnloadFile`): lo último se guarda ya, sin esperar los 2 segundos.
		await super.onClose();
	}

	/** Al cerrar el mapa o abrir otro en la pestaña, antes de guardarlo. */
	async onUnloadFile(file: TFile): Promise<void> {
		this.dropLaser();
		this.endDrawing();
		await super.onUnloadFile(file);
	}

	/** El punto del láser deja la pantalla de jugadores al momento: después, el archivo ya es otro. */
	private dropLaser(): void {
		const path = this.file?.path;
		if (!path) return;
		const st = this.plugin.laserFor(path);
		if (!st.pointer) return;
		st.pointer = null;
		this.plugin.events.trigger("map-laser", path);
	}

	/** Lo que se estaba dibujando, sin diálogos: una zona que ya se podía cerrar se queda; una ruta con un solo nodo, no. */
	private endDrawing(): void {
		const data = this.mapData;
		const route = this.activeRoute();
		this.leaveRoute();
		const pts = this.leaveZone();
		if (!data) return;
		if (route && route.nodeIds.length < 2) {
			data.routes = data.routes.filter((r) => r.id !== route.id);
			pruneNodes(data);
		}
		if (pts.length < 3) return;
		const zone = this.newZone(pts);
		data.zones.push(zone);
		showAround(data, "zones", zone.layerId, "dm");
	}

	onResize(): void {
		this.afterResize();
	}

	/**
	 * Tras cambiar el tamaño del editor. En tiempo real, se adapta tu vista (el zoom) para
	 * seguir mostrando la región de los jugadores: lo que ven ellos no cambia sin querer.
	 */
	private afterResize(): void {
		this.placeSee();
		this.fitOptions();
		const map = this.map;
		if (!map) return;
		const pc = this.plugin.playerContent;
		const keep = this.livePlayers && this.isOnPlayerScreen() && pc?.kind === "map" ? pc.region : null;
		this.adapting = true;
		try {
			map.invalidateSize();
			// Zoom exacto (sin redondear al incremento): la región tiene que quedar igual.
			if (keep) this.exactZoom(() => map.fitBounds(regionBounds(keep), { animate: false }));
		} finally {
			this.adapting = false;
		}
		this.updatePlayerFrame();
	}

	/**
	 * Ejecuta un encuadre sin redondear el zoom al incremento (`zoomSnap`), para que lo
	 * encuadrado quepa exacto. Con flyToBounds basta: el zoom de destino se calcula al llamarlo.
	 */
	private exactZoom(fit: () => void): void {
		const map = this.map;
		if (!map) return;
		const snap = map.options.zoomSnap;
		map.options.zoomSnap = 0;
		try {
			fit();
		} finally {
			map.options.zoomSnap = snap;
		}
	}

	/**
	 * Ajustes del plugin que afectan al mapa: el incremento del zoom (rueda y botones) y la
	 * transparencia de lo que no ven los jugadores.
	 */
	private applyMapSettings(): void {
		const s = this.plugin.settings;
		const map = this.map;
		if (map) {
			const step = s.mapZoomStep > 0 ? s.mapZoomStep : 0.5;
			map.options.zoomSnap = step;
			map.options.zoomDelta = step;
			// Así cada paso de la rueda da exactamente un incremento (Leaflet redondea hacia arriba a zoomSnap).
			map.options.wheelPxPerZoomLevel = 100 / step;
		}
		this.mapEl.setCssProps({ "--strakes-not-player-opacity": String(1 - s.notPlayerTransparency / 100) });
	}

	getViewData(): string {
		if (this.brokenText !== null) return this.brokenText;
		return JSON.stringify(this.mapData ?? {}, null, "\t");
	}

	setViewData(text: string, clear: boolean): void {
		let raw: unknown = {};
		let problem: string | null = null;
		try {
			raw = text.trim() ? JSON.parse(text) : {};
			if (!raw || typeof raw !== "object" || Array.isArray(raw)) problem = T("mapView.itDoesntContainAJson");
		} catch (e) {
			problem = e instanceof Error ? e.message : String(e);
		}
		if (problem !== null) {
			this.showBroken(text, problem);
			return;
		}
		this.hideBroken();
		this.mapData = normalizeMap(raw, this.plugin.settings.displayUnit);
		if (clear) {
			this.panel?.reset();
			this.editing = false;
			this.selectedRouteId = null;
			this.selectedZoneId = null;
			this.updateModeButtons();
			this.labels = { pins: false, routes: false, zones: false };
			this.portalArrows = false;
			this.needsFit = true;
			this.mode = "navigate";
			this.draftZone = [];
			this.syncMapHandlers();
			this.activeRouteId = null;
			this.clearMeasure();
			this.fogHidden = false;
		}
		// Los objetos de antes ya no son los del mapa: se deja de elegir el destino de un portal (1.12, M6).
		this.pickTargetPin = null;
		if (this.mode === "pick-target") {
			this.mode = "navigate";
			this.syncMapHandlers();
		}
		// Archivo cargado (al abrirlo o porque cambió fuera del editor): historial nuevo.
		this.undoStack = [];
		this.redoStack = [];
		this.sealHistory();
		this.lastSnapshot = JSON.stringify(this.mapData);
		this.keepRouteBefore();
		this.updateHistoryButtons();
		// Si la capa activa ya no existe, lo nuevo se crea sin capa.
		if (this.currentLayerId && !this.mapData.layers.some((l) => l.id === this.currentLayerId)) this.currentLayerId = null;
		void this.refresh();
	}

	/**
	 * Archivo dañado: en lugar del mapa, un aviso. Nada se edita ni se guarda, y el
	 * historial de deshacer se vacía para que no pueda restaurar un mapa anterior encima.
	 */
	private showBroken(text: string, problem: string): void {
		this.brokenText = text;
		this.mapData = null;
		this.undoStack = [];
		this.redoStack = [];
		this.lastSnapshot = null;
		this.activeRouteId = null;
		this.draftZone = [];
		this.showSnap(null);
		this.mode = "navigate";
		this.syncMapHandlers();
		this.toolbarEl.hide();
		this.stageEl.hide();
		this.statusEl.hide();
		this.errorEl.empty();
		new Setting(this.errorEl).setName(T("mapView.thisMapCantBeOpened")).setHeading();
		this.errorEl.createEl("p", {
			text: T("mapView.theFileIsntValidJson"),
		});
		this.errorEl.createEl("p", { cls: "strakes-map-error-detail", text: problem });
		this.errorEl.show();
		notify(T("mapView.theMapFileIsntValid"));
		console.error(`Strakes TTRPG: invalid map file "${this.file?.path ?? ""}": ${problem}`);
	}

	private hideBroken(): void {
		if (this.brokenText === null) return;
		this.brokenText = null;
		this.errorEl.hide();
		this.errorEl.empty();
		this.toolbarEl.show();
		this.stageEl.show();
		this.needsFit = true;
		window.setTimeout(() => this.map?.invalidateSize(), 50);
	}

	clear(): void {
		this.hideBroken();
		this.mapData = null;
		this.groups.forEach((g) => {
			g.pins.remove();
			g.routes.remove();
			g.zones.remove();
		});
		this.groups.clear();
	}

	/**
	 * Guarda el mapa y apunta el cambio en el historial de deshacer: cada guardado con
	 * cambios reales es un paso (colocar, mover o borrar marcadores, nodos, curvas, capas…).
	 */
	private persist(): void {
		if (this.brokenText !== null || !this.mapData) return;
		const now = JSON.stringify(this.mapData);
		if (this.lastSnapshot !== null && now !== this.lastSnapshot) {
			this.undoStack.push(this.lastSnapshot);
			if (this.undoStack.length > MapView.HISTORY_LIMIT) {
				this.undoStack.shift();
				this.undoFloor = Math.max(0, this.undoFloor - 1);
			}
			this.redoStack = [];
			this.redoFloor = 0;
		}
		this.lastSnapshot = now;
		this.requestSave();
		this.updateHistoryButtons();
		this.announceData();
	}

	/** Avisa del estado actual del mapa (la pantalla de jugadores lo redibuja sin esperar al guardado). */
	private announceData(): void {
		if (this.file && this.mapData) this.plugin.events.trigger("map-data", this.file.path, this.mapData);
	}

	// ---------- Deshacer / rehacer ----------

	private static readonly HISTORY_LIMIT = 100;
	private undoStack: string[] = [];
	private redoStack: string[] = [];
	/** En Visualización, los pasos de antes de entrar: no se deshacen ni se rehacen hasta volver a Edición. */
	private undoFloor = 0;
	private redoFloor = 0;
	/** Estado del mapa tras el último guardado (base para el siguiente paso del historial). */
	private lastSnapshot: string | null = null;
	private undoBtn: HTMLElement | null = null;
	private redoBtn: HTMLElement | null = null;

	/** Ctrl+Z y Ctrl+Y (`ui/history.ts`). */
	stepHistory(back: boolean): void {
		if (back) this.undo();
		else this.redo();
	}

	private undo(): void {
		// Dibujando una zona, deshacer quita el último vértice puesto (sin vértices, deshace como siempre).
		if (this.mode === "zone" && this.draftZone.length) {
			this.draftZone.pop();
			this.renderAll();
			return;
		}
		if (this.undoStack.length <= this.undoFloor || this.lastSnapshot === null) return;
		const prev = this.undoStack.pop()!;
		this.redoStack.push(this.lastSnapshot);
		const drawing = this.activeRouteIsNew ? this.activeRouteId : null;
		this.restoreSnapshot(prev);
		// Quitado el primer nodo de una ruta nueva: descartada, como una zona sin vértices; Rehacer no la trae.
		if (drawing && !this.activeRouteId) {
			this.activeRouteIsNew = false;
			this.forgetRoute(drawing);
			this.updateHistoryButtons();
		}
	}

	/** Dibujando una zona no se rehace: se perderían los vértices puestos (1.11, 3.5). */
	private canRedo(): boolean {
		return this.redoStack.length > this.redoFloor && !(this.mode === "zone" && this.draftZone.length > 0);
	}

	private redo(): void {
		if (!this.canRedo()) return;
		const next = this.redoStack.pop();
		if (next === undefined || this.lastSnapshot === null) return;
		this.undoStack.push(this.lastSnapshot);
		this.restoreSnapshot(next);
	}

	private restoreSnapshot(snapshot: string): void {
		this.draftZone = [];
		this.mapData = normalizeMap(JSON.parse(snapshot));
		this.lastSnapshot = snapshot;
		// Lo que se estaba haciendo puede haber dejado de existir.
		if (this.activeRouteId && !this.mapData.routes.some((r) => r.id === this.activeRouteId)) {
			this.activeRouteId = null;
			this.pendingBends = [];
			if (this.mode === "route") this.mode = "navigate";
		}
		this.keepRouteBefore();
		// Eligiendo el destino de un portal: el marcador era del mapa de antes, así que se deja de elegir (1.11, 3.3).
		this.pickTargetPin = null;
		if (this.mode === "pick-target") this.mode = "navigate";
		// Sin niebla, su pincel no pinta nada.
		if (this.mode === "fog" && !this.mapData.fog?.enabled) {
			this.mode = "navigate";
			this.showBrush(null);
		}
		this.syncMapHandlers();
		if (this.selectedRouteId && !this.mapData.routes.some((r) => r.id === this.selectedRouteId)) this.selectedRouteId = null;
		if (this.currentLayerId && !this.mapData.layers.some((l) => l.id === this.currentLayerId)) this.currentLayerId = null;
		this.clearMeasure();
		this.requestSave();
		this.updateHistoryButtons();
		this.announceData();
		void this.refresh();
	}

	/** En Visualización, lo hecho hasta ahora deja de poder deshacerse; en Edición, todo se puede. */
	private sealHistory(): void {
		this.undoFloor = this.editing ? 0 : this.undoStack.length;
		this.redoFloor = this.editing ? 0 : this.redoStack.length;
	}

	/** Guarda lo aceptado en un diálogo de edición. Si se abrió al pasar a Visualización, tampoco se deshace en ella. */
	private persistDialog(): void {
		this.persist();
		if (!this.editing) {
			this.sealHistory();
			this.updateHistoryButtons();
		}
	}

	private updateHistoryButtons(): void {
		setIconDisabled(this.undoBtn, !(this.undoStack.length > this.undoFloor || (this.mode === "zone" && this.draftZone.length > 0)));
		setIconDisabled(this.redoBtn, !this.canRedo());
	}

	// ---------- Mapa base ----------

	private ensureMap(): L.Map {
		if (this.map) return this.map;
		const map = L.map(this.mapEl, {
			crs: L.CRS.Simple,
			minZoom: -6,
			maxZoom: 5,
			zoomSnap: 0.25,
			zoomDelta: 0.5,
			wheelPxPerZoomLevel: 100,
			attributionControl: false,
			boxZoom: false,
			// Los nuestros (`addZoomButtons`).
			zoomControl: false,
		});
		addZoomButtons(map);
		map.on("click", (e: L.LeafletMouseEvent) => this.onMapClick(e));
		map.on("move", () => this.followLive());
		// Dibujando una zona: el círculo indica dónde se pegaría el próximo vértice. Con Mayús (rutas,
		// zonas, medir y calibrar), dónde quedaría el punto en línea recta con el anterior.
		map.on("mousemove", (e: L.LeafletMouseEvent) => {
			this.lastMouse = e.latlng;
			this.updateAlignGuide(e.originalEvent.shiftKey);
		});
		map.on("mouseout", () => {
			this.lastMouse = null;
			this.updateAlignGuide(false);
		});
		// Pulsar o soltar Mayús sin mover el ratón también muestra o quita la guía.
		const onShift = (e: KeyboardEvent) => {
			if (e.key === "Shift" && this.lastMouse) this.updateAlignGuide(e.shiftKey);
		};
		const listen = (doc: Document) => {
			for (const type of ["keydown", "keyup"] as const) doc.addEventListener(type, onShift);
			return () => {
				for (const type of ["keydown", "keyup"] as const) doc.removeEventListener(type, onShift);
			};
		};
		let release = listen(this.mapEl.doc);
		this.register(() => release());
		// La pestaña pasa a otra ventana: se escucha en ella, y lo que se iba a dibujar en la de antes ya no llega.
		this.register(
			this.mapEl.onWindowMigrated(() => {
				release();
				release = listen(this.mapEl.doc);
				this.liveFrame = 0;
				this.drawFrame = 0;
			}),
		);
		map.on("contextmenu", (e: L.LeafletMouseEvent) => this.onMapContextMenu(e));
		this.overlay = L.layerGroup().addTo(map);
		this.portalArrowLayer = L.layerGroup().addTo(map);
		this.draftLayer = L.layerGroup().addTo(map);
		this.map = map;
		ensureZonePane(map);
		this.fogLayer = new FogLayer(map, 0.5);
		this.applyMapSettings();
		this.setupDrawing(map);
		// El contenedor puede tener tamaño 0 al abrir la pestaña.
		window.setTimeout(() => map.invalidateSize(), 50);
		return map;
	}

	private async refresh(): Promise<void> {
		const data = this.mapData;
		if (!data) return;
		const map = this.ensureMap();

		if (data.image !== this.loadedImage || !this.imageOverlay) {
			this.imageOverlay?.remove();
			this.imageOverlay = null;
			this.loadedImage = data.image;
			const file = this.app.vault.getAbstractFileByPath(data.image);
			if (!(file instanceof TFile)) {
				this.imageWarning = T("mapView.imageNotFoundOpenIt", { image: data.image });
			} else {
				this.imageWarning = "";
				const src = this.app.vault.getResourcePath(file);
				if (!data.width || !data.height) {
					// Mientras se leía, otro mapa, otra imagen o deshacer: lo nuevo ya se dibuja aparte (1.12, punto 11).
					const image = data.image;
					const replaced = () => this.mapData !== data || data.image !== image;
					try {
						const size = await loadImageSize(src);
						if (replaced()) return;
						data.width = size.width;
						data.height = size.height;
						// Dato técnico, no un cambio del usuario: se guarda sin pasar por el historial.
						this.lastSnapshot = JSON.stringify(this.mapData);
						this.requestSave();
						this.announceData();
					} catch {
						if (replaced()) return;
						notify(T("mapView.couldntReadTheImageSize"));
						return;
					}
				}
				// La imagen va en el panel más bajo de Leaflet: por encima quedan zonas, rutas y marcadores.
				(this.imageOverlay as L.ImageOverlay | null)?.remove();
				this.imageOverlay = L.imageOverlay(src, this.bounds(), { interactive: false, pane: "tilePane" }).addTo(map);
				this.imageOverlay.bringToBack();
				map.setMaxBounds(this.bounds().pad(0.5));
			}
		}
		if (this.needsFit && data.width && data.height) {
			this.needsFit = false;
			map.invalidateSize();
			this.exactZoom(() => map.fitBounds(this.bounds()));
		}
		this.renderAll();
	}

	private bounds(): L.LatLngBounds {
		const d = this.mapData!;
		return L.latLngBounds([0, 0], [d.height, d.width]);
	}

	private ll(p: Pt): L.LatLng {
		return L.latLng(p.y, p.x);
	}

	private pt(ll: L.LatLng): Pt {
		return { x: ll.lng, y: ll.lat };
	}

	// ---------- Render ----------

	private renderAll(): void {
		const data = this.mapData;
		const map = this.map;
		if (!data || !map) return;

		for (const g of this.groups.values()) {
			g.pins.remove();
			g.routes.remove();
			g.zones.remove();
		}
		this.groups.clear();
		this.routeLines.clear();
		this.zonePolygons.clear();
		this.pinMarkers.clear();
		this.nodeMarkers.clear();
		this.snapTarget = null;
		this.pinSnapTarget = null;

		// Un grupo por capa más uno para «sin capa» (clave ""). Cada grupo se muestra
		// según el interruptor de su tipo (Pines / Rutas) y la visibilidad de la capa.
		for (const layerId of ["", ...data.layers.map((l) => l.id)]) {
			const g = { pins: L.layerGroup(), routes: L.layerGroup(), zones: L.layerGroup() };
			this.groups.set(layerId, g);
			if (isItemVisible(data, "zones", layerId || null)) g.zones.addTo(map);
			if (isItemVisible(data, "routes", layerId || null)) g.routes.addTo(map);
			if (isItemVisible(data, "pins", layerId || null)) g.pins.addTo(map);
		}

		// Zonas (en su propio panel de Leaflet, por debajo de rutas y marcadores).
		if (this.selectedZoneId && !data.zones.some((z) => z.id === this.selectedZoneId)) this.selectedZoneId = null;
		for (const zone of data.zones) this.renderZone(zone);
		const nodes = nodeMap(data);
		for (const route of data.routes) this.renderRoute(route, nodes);
		for (const pin of data.pins) this.renderPin(pin);
		this.renderPortalArrows();

		this.renderDraft();
		this.renderToolbar();
		this.renderPanel();
		this.renderStatus();
		this.mapEl.toggleClass("is-editing", this.editing);
		this.mapEl.dataset.mode = this.mode;
		this.fogLayer?.set(this.fogHidden ? undefined : data.fog, this.bounds(), data.zones);
		if (this.file) {
			this.drawLayer?.setPen(this.plugin.penFor(this.file.path));
			this.drawLayer?.setLaser(this.plugin.laserFor(this.file.path));
		}
		this.updatePlayerFrame();
	}

	private renderPin(pin: MapPin): void {
		const g = this.groups.get(pin.layerId ?? "");
		if (!g || pin.hidden) return;
		const marker = L.marker(this.ll(pin), {
			icon: pinIcon(pin),
			draggable: this.canShape(),
			keyboard: false,
			riseOnHover: true,
		});
		marker.bindTooltip(tooltipText(pin.name), pinTooltipOptions(pin, this.labels.pins));
		// Con el mapa en la pantalla de jugadores, lo que ellos no ven sale semitransparente.
		if (this.isOnPlayerScreen() && !isPlayerVisible(this.mapData!, "pins", pin)) marker.on("add", () => marker.getElement()?.addClass("strakes-not-player"));
		marker.on("click", (e: L.LeafletMouseEvent) => this.onPinClick(pin, e.originalEvent));
		this.onMiddleLink(marker, pin);
		marker.on("contextmenu", (e: L.LeafletMouseEvent) => {
			L.DomEvent.stop(e.originalEvent);
			this.pinMenu(pin, e.originalEvent);
		});
		// Anclado a un nodo: se mueven juntos. Suelto: al soltarlo cerca de un nodo, se ancla a él.
		let origin: Pt | null = null;
		marker.on("dragstart", () => (origin = { x: pin.x, y: pin.y }));
		marker.on("drag", (e) => {
			// Mayús: en línea recta desde donde estaba (salvo, suelto, junto a un nodo al que anclarse).
			this.alignDrag(marker, origin, e, !this.anchorNode(pin) && this.autoAnchor && !!this.nearestNode(marker.getLatLng()));
			this.onPinDrag(pin, marker);
		});
		marker.on("dragend", () => this.onPinDragEnd(pin, marker));
		marker.on("mouseover", (e: L.LeafletMouseEvent) =>
			this.pinHover.show(this.app, pin, e.originalEvent, marker.getElement(), this.file?.path ?? ""),
		);
		this.pinMarkers.set(pin.id, marker);
		g.pins.addLayer(marker);
	}

	private renderRoute(route: MapRoute, nodes: Map<string, RouteNode>): void {
		const data = this.mapData!;
		const g = this.groups.get(route.layerId ?? "");
		// Oculta con el ojo: no se dibuja, salvo la que se está trazando o extendiendo.
		if (!g || (route.hidden && this.activeRouteId !== route.id)) return;
		const latlngs = routePath(route, nodes).map((p) => this.ll(p));
		const selected = this.selectedRouteId === route.id || this.activeRouteId === route.id;
		const line = L.polyline(latlngs, {
			color: route.color || ROUTE_COLORS[0],
			weight: selected ? 6 : 4,
			opacity: 0.9,
			bubblingMouseEvents: false,
			className: this.isOnPlayerScreen() && !isPlayerVisible(data, "routes", route) ? "strakes-route-line strakes-not-player" : "strakes-route-line",
		});
		const total = routeTotal(data, route, nodes);
		// Tooltip: nombre, distancia total y tiempo al paso elegido en la herramienta Medir.
		const pace = this.plugin.settings.travelPace;
		const time = routeTime(data, route, pace);
		const paceName = PACES[pace].label.toLowerCase();
		const timeTxt =
			time.unknown === route.segments.length
				? ""
				: T("mapView.routeTimeAtPace", { time: formatHours(time.hours), pace: paceName, incomplete: time.unknown ? T("mapView.incomplete") : "" });
		line.bindTooltip(tooltipText(`${route.name} · ${formatTotal(total, data.unit)}${timeTxt}`), {
			sticky: true,
			className: "strakes-map-tooltip",
		});
		line.on("click", (e: L.LeafletMouseEvent) => {
			if (this.mode === "pin" || this.mode === "zone" || this.mode === "calibrate" || this.mode === "pick-target" || this.mode === "measure") {
				this.onMapClick(e);
				return;
			}
			if (this.mode === "route") return;
			// En Visualización, su nota; en Edición, la selecciona (para curvarla) y con Ctrl/Cmd abre la nota.
			const where = Keymap.isModEvent(e.originalEvent);
			if (!this.editing || (route.link && where)) {
				void this.openPinLink(route, where);
				return;
			}
			this.select("routes", this.selectedRouteId === route.id ? null : route.id);
		});
		this.onMiddleLink(line, route);
		line.on("mouseover", (e: L.LeafletMouseEvent) => {
			if (route.link) this.pinHover.show(this.app, route, e.originalEvent, undefined, this.file?.path ?? "");
		});
		line.on("contextmenu", (e: L.LeafletMouseEvent) => {
			L.DomEvent.stop(e.originalEvent);
			this.routeMenu(route, e.originalEvent, this.pt(e.latlng));
		});
		g.routes.addLayer(line);
		this.routeLines.set(route.id, line);

		// Etiquetas de tramo («número · ruta») en el centro de cada tramo.
		if (this.labels.routes) {
			for (let i = 0; i < route.nodeIds.length - 1; i++) {
				// Etiqueta «número · ruta» (el número es el del diálogo de la ruta). Si la ruta muestra
				// sus puntos de curva, la etiqueta sube un poco para no tapar el punto del centro.
				const withHandles = this.canShape() && this.selectedRouteId === route.id;
				const label = segmentLabel(route, i, nodes, withHandles);
				if (!label) continue;
				label.on("click", () => void this.editSegment(route, i));
				g.routes.addLayer(label);
			}
		}

		// Nodos (arrastrables en Edición, con Navegar).
		route.nodeIds.forEach((id) => {
			const n = nodes.get(id);
			if (!n) return;
			const marker = nodeMarker(n, route.color, { draggable: this.canShape(), selected: this.measureFrom?.nodeId === id });
			marker.on("click", (e: L.LeafletMouseEvent) => this.onNodeClick(n, e));
			marker.on("contextmenu", (e: L.LeafletMouseEvent) => {
				L.DomEvent.stop(e.originalEvent);
				this.nodeMenu(n, e.originalEvent);
			});
			// Con el ancla encendida, los vértices de zona en el mismo punto que el nodo se mueven con él.
			let zoneVertices: { zone: MapZone; index: number }[] = [];
			const moveZoneVertices = (p: Pt) => {
				for (const v of zoneVertices) {
					v.zone.points[v.index] = { x: p.x, y: p.y };
					this.zonePolygons.get(v.zone.id)?.setLatLngs(v.zone.points.map((q) => this.ll(q)));
				}
			};
			let origin: Pt | null = null;
			marker.on("dragstart", () => {
				zoneVertices = this.autoAnchor ? this.sharedVertices(null, n) : [];
				origin = { x: n.x, y: n.y };
			});
			marker.on("drag", (e) => {
				// Mayús: en línea recta desde donde estaba (salvo junto a un marcador al que anclarse).
				this.alignDrag(marker, origin, e, this.autoAnchor && !!this.nearestLoosePin(marker.getLatLng()));
				const p = this.pt(marker.getLatLng());
				n.x = p.x;
				n.y = p.y;
				for (const r of data.routes) if (r.nodeIds.includes(n.id)) this.redrawRouteLine(r, nodes);
				moveZoneVertices(p);
				// Los marcadores anclados a este nodo lo siguen.
				for (const pin of data.pins)
					if (pin.nodeId === n.id) {
						pin.x = p.x;
						pin.y = p.y;
						this.pinMarkers.get(pin.id)?.setLatLng(this.ll(pin));
					}
				// Cerca de un marcador suelto: se resalta, y al soltar quedan anclados.
				this.setPinSnapTarget(this.autoAnchor ? this.nearestLoosePin(marker.getLatLng()) : null);
			});
			marker.on("dragend", () => {
				const target = this.pinSnapTarget;
				this.setPinSnapTarget(null);
				if (target && !this.nodeTaken(n.id, target)) {
					// El nodo se pega al marcador.
					n.x = target.x;
					n.y = target.y;
					target.nodeId = n.id;
					for (const pin of data.pins)
						if (pin.nodeId === n.id) {
							pin.x = n.x;
							pin.y = n.y;
						}
				}
				moveZoneVertices(n);
				zoneVertices = [];
				this.persist();
				this.renderAll();
			});
			const list = this.nodeMarkers.get(n.id) ?? [];
			list.push(marker);
			this.nodeMarkers.set(n.id, list);
			g.routes.addLayer(marker);
		});

		// Puntos de curva: solo en edición y para la ruta seleccionada (para no saturar el mapa).
		if (this.canShape() && this.selectedRouteId === route.id) this.renderBendHandles(route, nodes, g.routes);
	}

	private redrawRouteLine(route: MapRoute, nodes: Map<string, RouteNode>): void {
		this.routeLines.get(route.id)?.setLatLngs(routePath(route, nodes).map((p) => this.ll(p)));
	}

	/**
	 * Tiradores para dar forma a la ruta sin crear nodos:
	 *  - ● puntos de curva existentes: se arrastran; doble clic o clic derecho para quitarlos.
	 *  - ◦ puntos fantasma a mitad de cada tramo: al arrastrarlos se crea un punto de curva nuevo.
	 */
	private renderBendHandles(route: MapRoute, nodes: Map<string, RouteNode>, group: L.LayerGroup): void {
		const setColor = (m: L.Marker) => colorHandle(m, route.color);
		const finish = () => {
			this.persist();
			this.renderAll();
		};

		for (let i = 0; i < route.nodeIds.length - 1; i++) {
			const ctrl = segmentControlPoints(route, i, nodes);
			if (!ctrl) continue;
			const bends = bendsOf(route, i);

			bends.forEach((b, j) => {
				const m = L.marker(this.ll(b), { icon: handleIcon("strakes-bend"), draggable: true, keyboard: false });
				setColor(m);
				m.bindTooltip(T("mapView.curvePointDoubleClickTo"), { direction: "top", offset: [0, -8], className: "strakes-map-tooltip" });
				let origin: Pt | null = null;
				m.on("dragstart", () => (origin = { x: b.x, y: b.y }));
				m.on("drag", (e) => {
					this.alignDrag(m, origin, e);
					bends[j] = this.pt(m.getLatLng());
					this.redrawRouteLine(route, nodes);
				});
				m.on("dragend", finish);
				const remove = () => {
					bends.splice(j, 1);
					finish();
				};
				m.on("dblclick", (e: L.LeafletMouseEvent) => {
					L.DomEvent.stop(e.originalEvent);
					remove();
				});
				m.on("contextmenu", (e: L.LeafletMouseEvent) => {
					L.DomEvent.stop(e.originalEvent);
					const menu = new Menu();
					menu.addItem((it) =>
						it
							.setTitle(T("mapView.convertToNode"))
							.setIcon("circle-dot")
							.onClick(() => {
								bends.splice(j, 1);
								splitSegment(this.mapData!, route, i, b);
								finish();
							}),
					);
					menu.addSeparator();
					menu.addItem((it) => it.setTitle(T("mapView.removeCurvePoint")).setIcon("x").onClick(remove));
					menu.showAtMouseEvent(e.originalEvent);
				});
				group.addLayer(m);
			});

			for (let k = 0; k < ctrl.length - 1; k++) {
				// Fantasma en el punto medio de la curva visible entre dos puntos de control.
				const mid =
					route.smooth === false
						? { x: (ctrl[k].x + ctrl[k + 1].x) / 2, y: (ctrl[k].y + ctrl[k + 1].y) / 2 }
						: curvePoint(ctrl, k, 0.5);
				const ghost = L.marker(this.ll(mid), { icon: handleIcon("strakes-bend-ghost"), draggable: true, keyboard: false });
				setColor(ghost);
				ghost.bindTooltip(T("mapView.dragToCurve"), { direction: "top", offset: [0, -8], className: "strakes-map-tooltip" });
				let inserted = false;
				const ghostOrigin = { ...mid };
				ghost.on("dragstart", () => {
					bends.splice(k, 0, this.pt(ghost.getLatLng()));
					inserted = true;
				});
				ghost.on("drag", (e) => {
					if (!inserted) return;
					this.alignDrag(ghost, ghostOrigin, e);
					bends[k] = this.pt(ghost.getLatLng());
					this.redrawRouteLine(route, nodes);
				});
				ghost.on("dragend", finish);
				group.addLayer(ghost);
			}
		}
	}

	// ---------- Barra de herramientas, panel y estado ----------

	/** La barra (1.12, paso 3b): herramientas, Ver, Jugadores y el panel. Las opciones de cada herramienta, en `renderOptions`. */
	private renderToolbar(): void {
		const tb = this.toolbarEl;
		const back = holdButton(tb);
		tb.empty();
		this.updateHistoryButtons();
		const tool = (mode: Mode, icon: string, label: string) => {
			if (!toolAllowed(mode, this.editing)) return;
			this.toolButton(tb, icon, label, () => this.setMode(this.mode === mode ? "navigate" : mode)).toggleClass("is-active", this.mode === mode);
		};
		tool("navigate", "hand", T("mapView.navigate"));
		tool("pin", "map-pin", T("mapView.addMarker"));
		tool("route", "route", T("mapView.createRoute"));
		tool("zone", "pentagon", T("mapView.createZone"));
		tool("measure", "ruler", T("mapView.measureDistanceAndTravelTime"));
		tool("calibrate", "drafting-compass", T("mapView.scaleAndUnit"));
		// Niebla de guerra: pincel para descubrir o cubrir (si el mapa no tiene la niebla activada, el botón la activa).
		this.toolButton(tb, "cloud-fog", T("mapView.fogOfWarBrushTo"), () => {
			if (this.mode === "fog") return this.setMode("navigate");
			const data = this.mapData;
			if (!data) return;
			// Con la niebla apagada, el pincel la activa (como en las propiedades del mapa: la primera vez,
			// el mapa entero cubierto; si ya tenía trazos, se conservan). Se puede deshacer.
			if (!data.fog?.enabled) {
				this.enableFog();
				this.persist();
			}
			// Para pintar hay que verla.
			this.fogHidden = false;
			this.setMode("fog");
		}).toggleClass("is-active", this.mode === "fog");
		// Láser, lápiz y borrador (los dibujos no se guardan).
		tool("laser", "crosshair", T("mapView.laserPointWithTheCursor"));
		tool("pen", "pen", T("mapView.penDrawingsArentSavedTheyre"));
		tool("eraser", "eraser", T("mapView.eraserErasesPenStrokes"));
		if (this.editing)
			this.toolButton(tb, "anchor", this.autoAnchor ? T("mapView.autoAnchoringOnWhatYou") : T("mapView.autoAnchoringOffNothingSnaps"), () => {
				this.autoAnchor = !this.autoAnchor;
				this.renderToolbar();
			}).toggleClass("is-active", this.autoAnchor);

		// Ver: lo que se ve en tu vista. Lo que tiene varias opciones, en su cuadro; lo que solo se enciende o se apaga, un botón.
		tb.createDiv("strakes-toolbar-sep");
		this.renderSee(tb, "dm");
		// Flechas de los portales: hacia dónde lleva cada uno, sin usarlos. Solo para el DM; no se guarda.
		this.toolButton(tb, "signpost", this.portalArrows ? T("mapView.portalAndStairsArrowsShown") : T("mapView.showWherePortalsAndStairs"), () => {
			this.portalArrows = !this.portalArrows;
			this.renderPortalArrows();
			this.renderToolbar();
		}).toggleClass("is-active", this.portalArrows);
		// Ocultar la niebla en tu vista (no la borra; los jugadores la siguen viendo). Sin niebla, desactivado: la barra no se mueve.
		const hasFog = this.mapData?.fog?.enabled === true;
		const hidden = hasFog && this.fogHidden;
		const fogTip = !hasFog ? T("mapView.theMapHasNoFog") : hidden ? T("mapView.fogHiddenInYourView") : T("mapView.hideTheFogInYour");
		const fogBtn = this.toolButton(tb, hidden ? "cloud-off" : "cloud", fogTip, () => {
			if (!hasFog) return;
			this.fogHidden = !this.fogHidden;
			if (this.fogHidden && this.mode === "fog") this.setMode("navigate");
			else this.renderAll();
		});
		fogBtn.toggleClass("is-active", hidden);
		setIconDisabled(fogBtn, !hasFog);
		this.toolButton(tb, "fullscreen", T("mapView.fitTheWholeMap"), () => this.exactZoom(() => this.map?.flyToBounds(this.bounds(), { duration: 0.5 })));

		// Pantalla de jugadores: enviar lo que hay dentro del marco, seguir tu vista en tiempo real o encuadrar el mapa entero.
		tb.createDiv("strakes-toolbar-sep");
		this.renderSee(tb, "players");
		this.toolButton(tb, "monitor-up", this.isOnPlayerScreen() ? T("mapView.sendThisViewToThe") : T("mapView.sendTheMapToThe"), () => this.sendViewToPlayers());
		this.toolButton(tb, "cast", this.livePlayers ? T("mapView.liveViewOnThePlayers") : T("mapView.liveViewMakeThePlayers"), () => this.toggleLivePlayers()).toggleClass("is-active", this.livePlayers);
		this.toolButton(tb, "proportions", T("mapView.fitTheWholeMapForPlayers"), () => this.fitForPlayers());

		tb.createDiv("strakes-toolbar-spacer");
		this.toolButton(tb, "layers", this.panelOpen ? T("mapView.hidePanel") : T("mapView.showHidePanel"), () => {
			this.panelOpen = !this.panelOpen;
			// Se recuerda para el próximo mapa; los que ya están abiertos siguen como estaban.
			this.plugin.settings.mapPanelOpen = this.panelOpen;
			void this.plugin.saveSettings();
			this.renderPanel();
			this.renderToolbar();
		}).toggleClass("is-active", this.panelOpen);
		back();
		this.placeSee();
		this.renderOptions();
	}

	/**
	 * «Tu vista» y «Jugadores»: un botón con su cuadro, con una casilla por tipo y otra para sus nombres. Los
	 * tipos se guardan en el mapa; los nombres, no (son circunstanciales). Sigue abierto mientras se marcan casillas.
	 */
	private renderSee(tb: HTMLElement, who: "dm" | "players"): void {
		const wrap = tb.createDiv("strakes-see");
		const title = who === "dm" ? T("mapView.whatYouSee") : T("mapView.whatPlayersSee");
		const open = this.seeOpen === who;
		const button = this.toolButton(wrap, who === "dm" ? "eye" : "monitor", title, () => {
			const wasOpen = this.seeOpen === who;
			this.closeSee();
			if (!wasOpen) this.openSee(who);
		});
		setIcon(button.createSpan("strakes-see-arrow"), "chevron-down");
		button.toggleClass("is-active", open);
		button.setAttr("aria-expanded", String(open));
		const data = this.mapData;
		if (!open || !data) return;

		const menu = wrap.createDiv("strakes-see-menu");
		menu.createDiv({ cls: "strakes-see-title", text: title });
		const check = (name: string, text: string, on: boolean, off: boolean, set: (v: boolean) => void) => {
			const label = menu.createEl("label", { cls: "strakes-see-check" });
			const box = label.createEl("input", { type: "checkbox" });
			box.checked = on;
			box.disabled = off;
			box.setAttr("aria-label", name);
			label.toggleClass("is-disabled", off);
			label.createSpan({ text });
			box.addEventListener("change", () => {
				// La barra se rehace al cambiar algo: el foco vuelve a la misma casilla, para seguir con el teclado.
				const i = this.seeChecks().indexOf(box);
				set(box.checked);
				this.seeChecks()[i]?.focus();
			});
		};
		const path = this.file?.path ?? "";
		const names = who === "dm" ? this.labels : this.plugin.playerLabels(path);
		const row = (key: keyof LabelState, text: string, shown: boolean, setShown: (v: boolean) => void) => {
			check(text, text, shown, false, (v) => {
				setShown(v);
				this.persist();
				this.renderAll();
			});
			// Sin el tipo no hay nombres que enseñar; se conserva lo elegido.
			check(`${text}: ${T("mapView.withName")}`, T("mapView.withName"), names[key], !shown, (v) => {
				const next = { ...names, [key]: v };
				if (who === "dm") {
					this.labels = next;
					this.renderAll();
				} else if (path) this.plugin.setPlayerLabels(path, next);
			});
		};
		if (who === "dm") {
			row("pins", T("mapView.markers"), data.showPins, (v) => (data.showPins = v));
			row("routes", T("mapView.routes"), data.showRoutes, (v) => (data.showRoutes = v));
			row("zones", T("mapView.zones"), data.showZones, (v) => (data.showZones = v));
		} else {
			row("pins", T("mapView.markers"), data.playerPins, (v) => (data.playerPins = v));
			row("routes", T("mapView.routes"), data.playerRoutes, (v) => (data.playerRoutes = v));
			row("zones", T("mapView.zones"), data.playerZones, (v) => (data.playerZones = v));
			menu.createDiv({ cls: "strakes-see-note", text: T("mapView.theyOnlySeeWhatIs") });
		}
	}

	private seeChecks(): HTMLInputElement[] {
		return Array.from(this.toolbarEl.querySelectorAll<HTMLInputElement>(".strakes-see-menu input"));
	}

	private openSee(who: "dm" | "players"): void {
		this.seeOpen = who;
		// Un clic en cualquier otro sitio lo cierra. El documento, el de ahora: la pestaña puede pasar a otra ventana.
		const doc = this.toolbarEl.doc;
		const onDown = (e: Event) => {
			if (!(e.target as HTMLElement | null)?.closest?.(".strakes-see")) this.closeSee();
		};
		doc.addEventListener("pointerdown", onDown, true);
		this.seeRelease = () => doc.removeEventListener("pointerdown", onDown, true);
		this.renderToolbar();
	}

	/** Quita solo el cuadro, sin rehacer la barra: el clic que lo cierra puede ser en otro de sus botones, y se perdería. */
	private closeSee(): void {
		if (!this.seeOpen) return;
		this.seeOpen = null;
		this.seeRelease?.();
		this.seeRelease = null;
		const menu = this.toolbarEl.querySelector(".strakes-see-menu");
		const button = menu?.parentElement?.querySelector("button");
		button?.removeClass("is-active");
		button?.setAttribute("aria-expanded", "false");
		menu?.remove();
	}

	/** El cuadro empieza bajo su botón; si se sale por la derecha, se corre lo justo. */
	private placeSee(): void {
		const menu = this.toolbarEl.querySelector<HTMLElement>(".strakes-see-menu");
		if (!menu) return;
		menu.setCssProps({ "--strakes-see-shift": "0px" });
		const over = menu.getBoundingClientRect().right - this.toolbarEl.getBoundingClientRect().right;
		if (over > 0) menu.setCssProps({ "--strakes-see-shift": `${-Math.ceil(over)}px` });
	}

	/** «100 px = 5 km», o que no hay escala. */
	private scaleText(): string {
		const data = this.mapData;
		return data?.scale ? `100 px = ${formatDistance(data.scale * 100, data.unit)}` : T("mapView.noScale");
	}

	// ---------- Opciones de la herramienta (1.12, paso 3b) ----------

	/**
	 * Lo que se puede elegir con la herramienta activa y qué hacer con ella, siempre en una línea, con los botones al final. Va
	 * sobre el mapa: al cambiar de herramienta, el mapa no se mueve. Con Navegar, solo si hay una ruta o una zona seleccionada.
	 */
	private renderOptions(): void {
		const back = holdButton(this.optionsEl);
		this.drawOptions();
		back();
	}

	private drawOptions(): void {
		const el = this.optionsEl;
		el.empty();
		const data = this.mapData;
		if (!data) return;
		const box = el.createDiv("strakes-options-box");
		const start = (icon: string, tip = modeHint(this.mode)) => {
			const i = box.createSpan("strakes-options-icon");
			setIcon(i, icon);
			if (tip) setTooltip(i, tip);
		};
		// La ayuda es lo primero que se acorta si no cabe: entera, al pasar el cursor.
		const hint = (text: string) => setTooltip(box.createSpan({ cls: "strakes-options-hint", text }), text);
		const button = (text: string, onClick: () => void, tip = "") => {
			const b = box.createEl("button", { text });
			if (tip) setTooltip(b, tip);
			b.onclick = onClick;
			return b;
		};
		const drawing = (started: boolean, finish: () => void, discard: () => void) => {
			button(T("mapView.finish"), finish, T("mapView.enterOrEsc")).addClass("mod-cta");
			button(T("mapView.discard"), discard, T("mapView.removeWhatYouDrew")).disabled = !started;
		};
		const selected = (icon: string, name: string, text: string) => {
			start(icon, "");
			box.createSpan({ cls: "strakes-options-name", text: name });
			hint(text);
		};
		switch (this.mode) {
			case "navigate": {
				const route = data.routes.find((r) => r.id === this.selectedRouteId);
				const zone = data.zones.find((z) => z.id === this.selectedZoneId);
				if (route) selected("route", route.name, T("mapView.dragToCurveOrMove"));
				else if (zone) selected("pentagon", zone.name.trim() || T("mapView.unnamed"), T("mapView.dragToMoveOrAddVertex"));
				else {
					box.remove();
					return;
				}
				break;
			}
			case "pin":
				start("map-pin");
				hint(T("mapView.clickToPlaceIt"));
				this.layerNote(box);
				break;
			case "route":
				start("route");
				hint(T("mapView.routeKeys"));
				drawing(this.activeRoute() !== null, () => this.finishRoute(), () => this.discardRoute());
				break;
			case "zone":
				start("pentagon");
				hint(T("mapView.zoneKeys"));
				drawing(this.draftZone.length > 0, () => this.finishZone(), () => this.discardZone());
				break;
			case "measure":
				start("ruler", `${modeHint("measure")} · ${T("mapView.scale")}: ${this.scaleText()}`);
				this.measureOptions(box, hint);
				break;
			case "fog":
				start("cloud-fog");
				this.fogOptions(box);
				button(T("mapView.revealAll"), () => this.fogAll("reveal"));
				button(T("mapView.coverAll"), () => this.fogAll("cover"));
				break;
			case "laser":
				start("crosshair");
				hint(T("mapView.pointOrDragToDraw"));
				break;
			case "pen": {
				start("pen");
				const color = box.createEl("input", { type: "color", cls: "strakes-pen-color" });
				color.value = this.penColor();
				setTooltip(color, T("mapView.penColor"));
				color.addEventListener("input", () => (this.plugin.penColor = color.value));
				hint(T("mapView.drawingsArentSaved"));
				button(T("mapView.clearAllDrawings"), () => this.clearDrawings());
				break;
			}
			case "eraser":
				start("eraser");
				hint(T("mapView.clickOrDragOverStroke"));
				button(T("mapView.clearAllDrawings"), () => this.clearDrawings());
				break;
			case "calibrate":
				start("drafting-compass", "");
				box.createSpan({ cls: "strakes-options-value", text: this.scaleText() });
				this.renderUnitSelect(box);
				hint(T("mapView.clickTwoPointsWhoseReal"));
				break;
			case "pick-target":
				start("orbit", "");
				hint(T("mapView.clickTheMapOrAnother"));
				break;
		}
		this.fitOptions();
	}

	/** Si las opciones no caben en su línea: primero, sin «Tamaño»; después, sin nada de lo que se puede quitar (`strakes-options-extra`) y más juntas. */
	private fitOptions(): void {
		const box = this.optionsEl.firstElementChild;
		if (!box) return;
		const steps = ["is-tight", "is-compact"];
		box.removeClasses(steps);
		for (const cls of steps) if (box.scrollWidth > box.clientWidth) box.addClass(cls);
	}

	/** La capa en la que se creará lo nuevo, si hay una activa. */
	private layerNote(box: HTMLElement): void {
		const layer = this.mapData?.layers.find((l) => l.id === this.currentLayerId);
		if (layer) box.createSpan({ cls: "strakes-options-hint", text: T("mapView.layerName", { name: layer.name }) });
	}

	/** Pincel de niebla: descubrir o cubrir, y su tamaño. */
	private fogOptions(box: HTMLElement): void {
		const s = this.plugin.settings;
		segmented<"reveal" | "cover">(
			box,
			[
				{ value: "reveal", label: T("mapView.reveal") },
				{ value: "cover", label: T("mapView.cover") },
			],
			s.fogBrushMode,
			(mode) => {
				s.fogBrushMode = mode;
				void this.plugin.saveSettings();
				this.renderOptions();
			},
			"strakes-fog-mode",
		);
		box.createSpan({ cls: "strakes-options-size", text: T("mapView.size") });
		// Tamaño del pincel en píxeles de la imagen: deslizador logarítmico y campo numérico, con las
		// unidades del mapa al lado si tiene escala (texto, no se escriben).
		const range = this.fogBrushRange();
		const size = sliderWithNumber(box, {
			...range,
			step: 1,
			scale: { min: 0, max: BRUSH_STEPS, toValue: (p) => brushSizeAt(p, range), toPosition: (v) => brushPosition(v, range) },
			value: () => this.fogBrushSize(),
			show: (v) => String(Math.round(v)),
			drag: (v) => {
				s.fogBrushSize = v;
				refresh();
			},
			release: () => void this.plugin.saveSettings(),
			typed: (v) => {
				s.fogBrushSize = clampBrushSize(v, range);
				void this.plugin.saveSettings();
				refresh();
			},
			sliderCls: "strakes-fog-size strakes-options-extra",
		});
		setTooltip(size.number, T("mapView.brushSize"));
		box.createSpan({ cls: "strakes-fog-size-unit strakes-options-extra", text: "px" });
		const unitsEl = box.createSpan({ cls: "strakes-fog-size-unit strakes-options-extra" });
		const refresh = () => {
			const data = this.mapData;
			const units = data?.scale ? formatDistance(this.fogBrushSize() * data.scale, data.unit) : "";
			unitsEl.setText(units ? `(≈ ${units})` : "");
		};
		refresh();
	}

	// ---------- Zonas (1.3) ----------

	private renderZone(zone: MapZone): void {
		const data = this.mapData!;
		const g = this.groups.get(zone.layerId ?? "");
		if (!g || zone.hidden) return;
		const selected = this.selectedZoneId === zone.id;
		// Con el mapa en la pantalla de jugadores, lo que ellos no ven sale semitransparente.
		const dim = this.isOnPlayerScreen() && !isPlayerVisible(data, "zones", zone);
		const poly = L.polygon(
			zone.points.map((p) => this.ll(p)),
			{ ...zoneStyle(zone, this.plugin.settings.zoneFillTransparency), weight: selected ? 3 : 2, bubblingMouseEvents: false, className: dim ? "strakes-zone strakes-not-player" : "strakes-zone" },
		);
		// Nombre: en el centro con las etiquetas de zona; si no, al pasar el cursor.
		if (this.labels.zones) {
			const label = zoneNameLabel(zone);
			if (label) g.zones.addLayer(label);
		} else if (zone.name.trim()) poly.bindTooltip(tooltipText(zone.name), { sticky: true, className: "strakes-map-tooltip" });
		poly.on("click", (e: L.LeafletMouseEvent) => this.onZoneClick(e));
		// Con zonas solapadas, la de arriba no tiene por qué ser la que se quiere: el menú, como con el clic.
		onMiddleClick(poly, (e) => {
			if (this.mode === "navigate" && this.map) this.pickZone(this.zonesAt(this.pt(this.map.mouseEventToLatLng(e))), e, (z) => void this.openPinLink(z, Keymap.isModEvent(e)));
		});
		poly.on("contextmenu", (e: L.LeafletMouseEvent) => {
			L.DomEvent.stop(e.originalEvent);
			this.pickZone(this.zonesAt(this.pt(e.latlng)), e.originalEvent, (z) => this.zoneMenu(z, e.originalEvent));
		});
		poly.on("mouseover", (e: L.LeafletMouseEvent) => {
			if (zone.link) this.pinHover.show(this.app, zone, e.originalEvent, undefined, this.file?.path ?? "");
		});
		this.zonePolygons.set(zone.id, poly);
		g.zones.addLayer(poly);
		if (this.canShape()) this.renderZoneHandles(zone, poly, g.zones, selected);
		else if (this.mode === "zone")
			for (const p of zone.points)
				g.zones.addLayer(L.circleMarker(this.ll(p), { pane: "markerPane", radius: 3, color: zone.borderColor, fillColor: "#fff", fillOpacity: 1, weight: 2, interactive: false }));
	}

	/** El clic central en un marcador o una ruta: su nota, en otra pestaña. */
	private onMiddleLink(layer: L.Marker | L.Path, x: { link?: string }): void {
		onMiddleClick(layer, (e) => {
			if (this.mode === "navigate") void this.openPinLink(x, Keymap.isModEvent(e));
		});
	}

	/** Zonas visibles en tu vista que contienen el punto, de la de más arriba a la de más abajo. */
	private zonesAt(p: Pt): MapZone[] {
		const data = this.mapData;
		if (!data) return [];
		return data.zones.filter((z) => !z.hidden && isItemVisible(data, "zones", z.layerId) && pointInPolygon(p, z.points)).reverse();
	}

	/** Con varias zonas solapadas en el punto, un menú para elegir cuál; con una, directamente. */
	private pickZone(zones: MapZone[], evt: MouseEvent, act: (z: MapZone) => void): void {
		if (!zones.length) return;
		if (zones.length === 1) {
			act(zones[0]);
			return;
		}
		const m = new Menu();
		for (const z of zones) m.addItem((i) => i.setTitle(z.name.trim() || T("mapView.unnamedZone")).setIcon("pentagon").onClick(() => act(z)));
		m.showAtMouseEvent(evt);
	}

	/**
	 * Clic en una zona. Fuera de Navegar no estorba: el clic va al mapa (colocar un marcador, una
	 * ruta, medir, dibujar otra zona…). En Navegar, en Edición la selecciona (para
	 * mover sus vértices; con Ctrl/Cmd, abre su nota); en Visualización, abre su nota.
	 */
	private onZoneClick(e: L.LeafletMouseEvent): void {
		if (this.mode !== "navigate") {
			this.onMapClick(e);
			return;
		}
		const evt = e.originalEvent;
		// En Visualización solo cuentan las que tienen nota: las demás no hacen nada.
		const zones = this.zonesAt(this.pt(e.latlng)).filter((z) => this.editing || z.link);
		this.pickZone(zones, evt, (zone) => {
			const where = Keymap.isModEvent(evt);
			if (!this.editing || (zone.link && where)) void this.openPinLink(zone, where);
			else this.select("zones", this.selectedZoneId === zone.id ? null : zone.id);
		});
	}

	/** Selecciona una ruta o una zona (null: ninguna). Solo una cosa a la vez: la otra deja de estarlo. */
	private select(type: "routes" | "zones", id: string | null): void {
		this.selectedRouteId = type === "routes" ? id : null;
		this.selectedZoneId = type === "zones" ? id : null;
		this.renderAll();
	}

	/**
	 * Punto al que se pega un vértice de zona: el nodo de ruta o el vértice de otra zona visible más
	 * cercano, a menos de SNAP_PX en pantalla (sin vínculo: solo toma su posición). Con el anclaje
	 * automático apagado, ninguno. `exceptZone`: la zona del vértice que se arrastra (no se pega a sí
	 * misma); `skip`: vértices que se mueven con él («idZona:índice»), que tampoco cuentan.
	 */
	private zoneSnapPoint(ll: L.LatLng, exceptZone?: string, skip?: Set<string>): Pt | null {
		const map = this.map;
		const data = this.mapData;
		if (!map || !data || !this.autoAnchor) return null;
		const c = map.latLngToContainerPoint(ll);
		let best: Pt | null = null;
		let bestD = MapView.SNAP_PX;
		const consider = (p: Pt) => {
			const d = map.latLngToContainerPoint(this.ll(p)).distanceTo(c);
			if (d <= bestD) {
				bestD = d;
				best = { x: p.x, y: p.y };
			}
		};
		const node = this.nearestNode(ll);
		if (node) consider(node);
		for (const z of data.zones) {
			if (z.id === exceptZone || z.hidden || !isItemVisible(data, "zones", z.layerId)) continue;
			z.points.forEach((p, i) => {
				if (!skip?.has(`${z.id}:${i}`)) consider(p);
			});
		}
		return best;
	}

	/**
	 * Vértices de zonas visibles (salvo `zone`) que están exactamente en el punto `p`: los compartidos
	 * por dos zonas contiguas, o los que están sobre un nodo. Al arrastrar el vértice o el nodo se
	 * mueven con él (solo con el ancla encendida). No se guarda ningún vínculo.
	 */
	private sharedVertices(zone: MapZone | null, p: Pt): { zone: MapZone; index: number }[] {
		const data = this.mapData;
		if (!data || !p) return [];
		const out: { zone: MapZone; index: number }[] = [];
		for (const z of data.zones) {
			if (z === zone || z.hidden || !isItemVisible(data, "zones", z.layerId)) continue;
			z.points.forEach((q, index) => {
				if (Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6) out.push({ zone: z, index });
			});
		}
		return out;
	}

	/** Tamaño del pincel de niebla, en píxeles de la imagen, dentro de los límites del deslizador. */
	private fogBrushSize(): number {
		return clampBrushSize(this.plugin.settings.fogBrushSize, this.fogBrushRange());
	}

	/** Límites del tamaño del pincel: según el tamaño de la imagen (hasta una quinta parte de su lado mayor). */
	private fogBrushRange(): { min: number; max: number } {
		const d = this.mapData;
		return brushSizeRange(d?.width ?? 0, d?.height ?? 0);
	}

	/** Círculo del tamaño del pincel de niebla que sigue al cursor (null: se quita). En píxeles de la imagen: crece con el zoom. */
	private showBrush(p: Pt | null): void {
		if (!p || this.mode !== "fog" || !this.map) {
			this.brushCursor?.remove();
			this.brushCursor = null;
			return;
		}
		const radius = this.fogBrushSize() / 2;
		if (this.brushCursor) this.brushCursor.setLatLng(this.ll(p)).setRadius(radius);
		else this.brushCursor = L.circle(this.ll(p), { radius, className: "strakes-fog-brush", interactive: false, fill: false, weight: 2, pane: "markerPane" }).addTo(this.map);
	}

	/**
	 * «Descubrir todo» y «Cubrir todo»: el mapa entero de una vez. Cubrir todo quita los trazos;
	 * descubrir todo deja un único trazo que abarca la imagen entera. Se puede deshacer.
	 */
	private fogAll(mode: "reveal" | "cover"): void {
		const data = this.mapData;
		const fog = data?.fog;
		if (!data || !fog) return;
		const diagonal = Math.hypot(data.width, data.height) || 1;
		fog.strokes = mode === "cover" ? [] : [{ mode: "reveal", width: diagonal * 2 + 10, points: [{ x: data.width / 2, y: data.height / 2 }] }];
		this.persist();
		this.renderAll();
	}

	/** Muestra (o quita, con null) el círculo de dónde se pegará el vértice. */
	private showSnap(p: Pt | null): void {
		if (!p) {
			this.snapIndicator?.remove();
			this.snapIndicator = null;
			return;
		}
		if (!this.map) return;
		if (this.snapIndicator) this.snapIndicator.setLatLng(this.ll(p));
		else this.snapIndicator = L.circleMarker(this.ll(p), { radius: 9, className: "strakes-snap-indicator", interactive: false, fill: false, weight: 3, pane: "markerPane" }).addTo(this.map);
	}

	/**
	 * Clic en modo Zona: añade un vértice (pegado a un nodo o a otro vértice cercano) o, en el primero, cierra
	 * la zona. Con `shift` y nada donde pegarse, en línea recta con el vértice anterior.
	 */
	private addZoneVertex(ll: L.LatLng, shift = false): void {
		const map = this.map;
		if (!map) return;
		const first = this.draftZone[0];
		if (first && this.draftZone.length >= 3 && map.latLngToContainerPoint(this.ll(first)).distanceTo(map.latLngToContainerPoint(ll)) <= MapView.SNAP_PX) {
			this.finishZone();
			return;
		}
		// Cerca de un nodo o del vértice de otra zona (con el anclaje automático): toma su posición, sin
		// vínculo. Así dos zonas contiguas (habitaciones, provincias) comparten vértices y no se cruzan.
		const last = this.draftZone[this.draftZone.length - 1];
		this.draftZone.push(this.zoneSnapPoint(ll) ?? (shift && last ? constrainAngle(last, this.pt(ll)) : this.pt(ll)));
		this.showSnap(null);
		this.renderAll();
	}

	/** Deja la herramienta Zona y devuelve los vértices puestos. */
	private leaveZone(): Pt[] {
		const pts = this.draftZone;
		this.draftZone = [];
		if (this.mode === "zone") {
			this.mode = "navigate";
			this.syncMapHandlers();
		}
		this.alignGuide?.remove();
		this.alignGuide = null;
		this.showSnap(null);
		return pts;
	}

	private newZone(points: Pt[]): MapZone {
		// Como en las rutas: un color de la paleta, rotando; el mismo para el relleno y el borde.
		const color = ROUTE_COLORS[this.mapData!.zones.length % ROUTE_COLORS.length];
		return { id: uid(), name: "", points, layerId: this.currentLayerId, color, borderColor: color, autoName: true };
	}

	/**
	 * Termina la zona que se está dibujando (Intro, Esc, clic en el primer vértice u otra herramienta) y abre su diálogo. Como
	 * una ruta (Z10): ya está en el mapa, y cancelar el diálogo la deja. Con menos de 3 vértices aún no es una zona.
	 */
	private finishZone(): void {
		const data = this.mapData;
		if (!data) return;
		const pts = this.leaveZone();
		if (pts.length < 3) {
			if (pts.length) notify(T("mapView.aZoneNeedsAtLeast"));
			this.renderAll();
			return;
		}
		const zone = this.newZone(pts);
		data.zones.push(zone);
		showAround(data, "zones", zone.layerId, "dm");
		this.persist();
		this.renderAll();
		this.openZoneModal(zone, true);
	}

	/** «Descartar» de la zona a medias. Si ya se podía cerrar, Deshacer la trae cerrada. */
	private discardZone(): void {
		const data = this.mapData;
		if (!data) return;
		const pts = this.leaveZone();
		if (pts.length >= 3) {
			data.zones.push(this.newZone(pts));
			this.persist();
			data.zones.pop();
			this.persist();
		}
		this.renderAll();
	}

	private openZoneModal(zone: MapZone, isNew: boolean): void {
		const before = structuredClone(zone);
		new ZoneModal(this.app, this.mapData!, zone, isNew, this.file?.path ?? "", (r) => {
			const data = this.dialogTarget(r.newLayers);
			if (!data) return;
			const current = data.zones.find((z) => z.id === zone.id);
			if (r.action === "delete") {
				if (current) this.deleteZone(current);
			} else {
				if (current) applyEdits(current, before, r.zone);
				else data.zones.push(r.zone);
				checkLayer(data, current ?? r.zone);
			}
			if (this.selectedZoneId && !data.zones.some((z) => z.id === this.selectedZoneId)) this.selectedZoneId = null;
			this.persistDialog();
			this.renderAll();
		}).open();
	}

	/**
	 * El mapa en el que guardar un diálogo, con las capas creadas en él: el de ahora, y no el de cuando se abrió, que Obsidian
	 * cambia por otro si el archivo se modifica desde fuera (3.8). Si el archivo ha quedado dañado, avisa: null.
	 */
	private dialogTarget(newLayers: MapLayer[]): MapData | null {
		const data = this.mapData;
		if (!data) {
			notify(T("mapView.theMapFileIsntValid"));
			return null;
		}
		for (const layer of newLayers) if (!data.layers.some((l) => l.id === layer.id)) data.layers.push(layer);
		return data;
	}

	/**
	 * Asideros de una zona (en Edición, con Navegar): ● vértices, en todas las zonas, que se
	 * arrastran y se quitan con doble clic o clic derecho (mínimo 3); ◦ fantasmas a mitad de cada
	 * lado, solo en la seleccionada, que al arrastrarlos crean un vértice. Un vértice soltado cerca de
	 * un nodo o del vértice de otra zona toma su posición (sin vínculo).
	 */
	private renderZoneHandles(zone: MapZone, poly: L.Polygon, group: L.LayerGroup, withGhosts: boolean): void {
		const setColor = (m: L.Marker) => colorHandle(m, zone.borderColor);
		const tip = { direction: "top" as const, offset: [0, -8] as L.PointExpression, className: "strakes-map-tooltip" };
		const redraw = () => poly.setLatLngs(zone.points.map((p) => this.ll(p)));
		let snap: Pt | null = null;
		/** Vértices de otras zonas visibles en el mismo punto que el que se arrastra: se mueven con él. */
		let shared: { zone: MapZone; index: number }[] = [];
		const moveShared = (p: Pt) => {
			for (const v of shared) {
				v.zone.points[v.index] = { ...p };
				this.zonePolygons.get(v.zone.id)?.setLatLngs(v.zone.points.map((q) => this.ll(q)));
			}
		};
		const snapWhileDragging = (m: L.Marker) => {
			snap = this.zoneSnapPoint(m.getLatLng(), zone.id, new Set(shared.map((v) => `${v.zone.id}:${v.index}`)));
			this.showSnap(snap);
		};
		const finish = (j: number) => {
			this.showSnap(null);
			if (snap && zone.points[j]) {
				zone.points[j] = { ...snap };
				moveShared(snap);
			}
			snap = null;
			shared = [];
			this.persist();
			this.renderAll();
		};

		zone.points.forEach((pt, j) => {
			const m = L.marker(this.ll(pt), { icon: handleIcon("strakes-bend"), draggable: true, keyboard: false });
			setColor(m);
			m.bindTooltip(T("mapView.vertexDoubleClickOrRight"), tip);
			// Con el ancla apagada, cada vértice se mueve solo aunque otro esté en el mismo punto.
			let origin: Pt | null = null;
			m.on("dragstart", () => {
				shared = this.autoAnchor ? this.sharedVertices(zone, zone.points[j]) : [];
				origin = { ...zone.points[j] };
			});
			m.on("drag", (e) => {
				// Mayús: en línea recta desde donde estaba (salvo si hay algo donde pegarse: manda el ancla).
				this.alignDrag(m, origin, e, !!this.zoneSnapPoint(m.getLatLng(), zone.id, new Set(shared.map((v) => `${v.zone.id}:${v.index}`))));
				const p = this.pt(m.getLatLng());
				zone.points[j] = p;
				redraw();
				moveShared(p);
				snapWhileDragging(m);
			});
			m.on("dragend", () => finish(j));
			const remove = () => {
				if (zone.points.length <= 3) {
					notify(T("mapView.aZoneNeedsAtLeast"));
					return;
				}
				zone.points.splice(j, 1);
				this.persist();
				this.renderAll();
			};
			m.on("dblclick", (e: L.LeafletMouseEvent) => {
				L.DomEvent.stop(e.originalEvent);
				remove();
			});
			// Clic derecho: lo quita directamente (no hay más opciones).
			m.on("contextmenu", (e: L.LeafletMouseEvent) => {
				L.DomEvent.stop(e.originalEvent);
				remove();
			});
			group.addLayer(m);
		});

		if (!withGhosts) return;
		zone.points.forEach((a, k) => {
			const b = zone.points[(k + 1) % zone.points.length];
			const ghost = L.marker(this.ll({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), { icon: handleIcon("strakes-bend-ghost"), draggable: true, keyboard: false });
			setColor(ghost);
			ghost.bindTooltip(T("mapView.dragToAddAVertex"), tip);
			let inserted = false;
			const ghostOrigin = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			ghost.on("dragstart", () => {
				zone.points.splice(k + 1, 0, this.pt(ghost.getLatLng()));
				inserted = true;
			});
			ghost.on("drag", (e) => {
				if (!inserted) return;
				this.alignDrag(ghost, ghostOrigin, e, !!this.zoneSnapPoint(ghost.getLatLng(), zone.id));
				zone.points[k + 1] = this.pt(ghost.getLatLng());
				redraw();
				snapWhileDragging(ghost);
			});
			ghost.on("dragend", () => finish(k + 1));
			group.addLayer(ghost);
		});
	}

	private zoneMenu(zone: MapZone, evt: MouseEvent): void {
		const m = new Menu();
		if (zone.link) {
			m.addItem((i) => i.setTitle(T("mapView.openNote")).setIcon("file-text").onClick(() => void this.openPinLink(zone, this.editing ? "tab" : false)));
			m.addItem((i) =>
				i
					.setTitle(T("mapView.sendNoteToPlayerScreen"))
					.setIcon("monitor-up")
					.onClick(() => this.sendPinToPlayers(zone)),
			);
		}
		if (this.editing) {
			m.addItem((i) => i.setTitle(T("mapView.edit")).setIcon("pencil").onClick(() => this.openZoneModal(zone, false)));
			m.addItem((i) =>
				i
					.setTitle(T("mapView.editShape"))
					.setIcon("pentagon")
					.onClick(() => {
						// Con Navegar y seleccionada: aparecen sus vértices.
						this.setMode("navigate");
						this.showForEditing("zones", zone);
						this.select("zones", zone.id);
					}),
			);
		}
		this.addPlayersItem(m, "zones", zone);
		if (this.editing) {
			this.addMoveToLayerItem(m, evt, "zones", zone);
			m.addSeparator();
			m.addItem((i) =>
				i
					.setTitle(T("mapView.delete"))
					.setIcon("trash-2")
					.setWarning(true)
					.onClick(() => {
						this.deleteZone(zone);
						this.persist();
						this.renderAll();
					}),
			);
		}
		showMenu(m, evt);
	}

	/**
	 * Borra una zona. Con la casilla «Niebla» marcada, su área sigue cubierta: queda como niebla de
	 * pincel (un polígono que cubre), que el pincel puede descubrir después.
	 */
	private deleteZone(zone: MapZone): void {
		const data = this.mapData;
		if (!data) return;
		if (zone.fog && data.fog) data.fog.strokes.push({ mode: "cover", width: 0, points: zone.points.map((p) => ({ ...p })), polygon: true });
		data.zones = data.zones.filter((z) => z.id !== zone.id);
		if (this.selectedZoneId === zone.id) this.selectedZoneId = null;
	}

	/** Al activar la niebla del mapa (desde apagada), todas las zonas quedan con la casilla «Niebla» marcada. */
	private enableFog(): void {
		const data = this.mapData;
		if (!data || data.fog?.enabled) return;
		data.fog = { enabled: true, color: data.fog?.color ?? DEFAULT_FOG_COLOR, strokes: data.fog?.strokes ?? [] };
		for (const z of data.zones) z.fog = true;
	}

	// ---------- Marcadores anclados a nodos ----------

	/**
	 * Distancia (px de pantalla) a la que algo se pega al soltarlo o al dibujar: marcadores y nodos entre
	 * sí, vértices de zona a nodos y vértices, y el clic que cierra una zona.
	 */
	private static readonly SNAP_PX = 15;

	/** Nodo de una ruta visible más cercano a un punto, a menos de SNAP_PX en pantalla. */
	private nearestNode(ll: L.LatLng): RouteNode | null {
		const map = this.map;
		const data = this.mapData;
		if (!map || !data) return null;
		const visible = new Set(this.visibleRoutes().flatMap((r) => r.nodeIds));
		const c = map.latLngToContainerPoint(ll);
		let best: RouteNode | null = null;
		let bestD = MapView.SNAP_PX;
		for (const n of data.nodes) {
			if (!visible.has(n.id)) continue;
			const d = map.latLngToContainerPoint(this.ll(n)).distanceTo(c);
			if (d <= bestD) {
				bestD = d;
				best = n;
			}
		}
		return best;
	}

	/** Resalta el nodo al que se anclaría el marcador que se está arrastrando. */
	private setSnapTarget(node: RouteNode | null): void {
		if (this.snapTarget?.id === node?.id) return;
		for (const m of this.nodeMarkers.get(this.snapTarget?.id ?? "") ?? []) m.getElement()?.removeClass("is-snap-target");
		this.snapTarget = node;
		for (const m of this.nodeMarkers.get(node?.id ?? "") ?? []) m.getElement()?.addClass("is-snap-target");
	}

	/**
	 * Marcador suelto y visible más cercano a un punto, a menos de SNAP_PX en pantalla (al
	 * arrastrar un nodo). Los anclados a otro nodo no se roban.
	 */
	private nearestLoosePin(ll: L.LatLng): MapPin | null {
		const map = this.map;
		const data = this.mapData;
		if (!map || !data) return null;
		const c = map.latLngToContainerPoint(ll);
		let best: MapPin | null = null;
		let bestD = MapView.SNAP_PX;
		for (const pin of data.pins) {
			if (this.anchorNode(pin) || pin.hidden || !isItemVisible(data, "pins", pin.layerId)) continue;
			const d = map.latLngToContainerPoint(this.ll(pin)).distanceTo(c);
			if (d <= bestD) {
				bestD = d;
				best = pin;
			}
		}
		return best;
	}

	/** Resalta el marcador al que se anclaría el nodo que se está arrastrando. */
	private setPinSnapTarget(pin: MapPin | null): void {
		if (this.pinSnapTarget?.id === pin?.id) return;
		this.pinMarkers.get(this.pinSnapTarget?.id ?? "")?.getElement()?.removeClass("is-snap-target");
		this.pinSnapTarget = pin;
		this.pinMarkers.get(pin?.id ?? "")?.getElement()?.addClass("is-snap-target");
	}

	/**
	 * Un nodo solo puede tener un marcador anclado. Si `nodeId` ya tiene uno (distinto de `except`),
	 * avisa de que hay que desanclarlo primero y devuelve true (no se debe anclar).
	 */
	private nodeTaken(nodeId: string, except?: MapPin): boolean {
		const other = this.mapData?.pins.find((p) => p.nodeId === nodeId && p !== except);
		if (!other) return false;
		const name = other.name.trim() || T("mapView.anotherMarker");
		notify(
			T("mapView.thatNodeAlreadyHasAnchored", { name }),
		);
		return true;
	}

	/** Nodo al que está anclado el marcador, si sigue existiendo. */
	private anchorNode(pin: MapPin): RouteNode | undefined {
		return pin.nodeId ? this.mapData?.nodes.find((n) => n.id === pin.nodeId) : undefined;
	}

	/**
	 * Mientras se arrastra un marcador: si está anclado, su nodo (y las rutas) van con él; si no,
	 * se resalta el nodo al que se anclaría al soltarlo.
	 */
	private onPinDrag(pin: MapPin, marker: L.Marker): void {
		const data = this.mapData;
		if (!data) return;
		const node = this.anchorNode(pin);
		if (!node) {
			this.setSnapTarget(this.autoAnchor ? this.nearestNode(marker.getLatLng()) : null);
			return;
		}
		const p = this.pt(marker.getLatLng());
		node.x = p.x;
		node.y = p.y;
		for (const m of this.nodeMarkers.get(node.id) ?? []) m.setLatLng(this.ll(node));
		const nodes = nodeMap(data);
		for (const r of data.routes) if (r.nodeIds.includes(node.id)) this.redrawRouteLine(r, nodes);
	}

	/** Al soltar un marcador: anclado, mueve también el nodo; suelto y cerca de un nodo, se ancla a él. */
	private onPinDragEnd(pin: MapPin, marker: L.Marker): void {
		const p = this.pt(marker.getLatLng());
		const target = this.snapTarget;
		this.setSnapTarget(null);
		const node = this.anchorNode(pin);
		if (node) {
			node.x = p.x;
			node.y = p.y;
			pin.x = p.x;
			pin.y = p.y;
		} else if (target && !this.nodeTaken(target.id, pin)) {
			pin.nodeId = target.id;
			pin.x = target.x;
			pin.y = target.y;
		} else {
			pin.nodeId = undefined;
			pin.x = p.x;
			pin.y = p.y;
		}
		this.persist();
		this.renderAll();
	}

	// ---------- Láser, lápiz y borrador ----------

	/** ¿Está activa una herramienta de dibujo? (clic izquierdo: dibujar o borrar; derecho y arrastrar: mover el mapa) */
	private isDrawMode(): boolean {
		return this.mode === "laser" || this.mode === "pen" || this.mode === "eraser" || this.mode === "fog";
	}

	/** Color del lápiz en esta sesión: el elegido en la barra o, si no, el del láser. */
	private penColor(): string {
		return this.plugin.penColor ?? this.plugin.settings.laserColor;
	}

	/**
	 * Avisa de cambios del láser o del lápiz (como mucho una vez por fotograma mientras se mueve
	 * el ratón). Lo escuchan este editor y la pantalla de jugadores.
	 */
	private scheduleDrawEmit(kind: "laser" | "pen"): void {
		this.drawDirty[kind] = true;
		if (this.drawFrame) return;
		this.drawFrame = this.mapEl.win.requestAnimationFrame(() => {
			this.drawFrame = 0;
			const path = this.file?.path;
			const dirty = this.drawDirty;
			this.drawDirty = { laser: false, pen: false };
			if (!path) return;
			if (dirty.laser) this.plugin.events.trigger("map-laser", path);
			if (dirty.pen) this.plugin.events.trigger("map-pen", path);
		});
	}

	private eventPt(e: MouseEvent): Pt | null {
		return this.map ? this.pt(this.map.mouseEventToLatLng(e)) : null;
	}

	/** Instala la capa y los manejadores de las herramientas de dibujo (una vez, al crear el mapa). */
	private setupDrawing(map: L.Map): void {
		const el = this.mapEl;
		this.drawLayer = new DrawingLayer(
			map,
			() => this.plugin.settings.laserFadeSeconds * 1000,
			() => this.plugin.settings.drawWidth,
		);
		const onControl = (e: Event) => {
			const t = e.target as Node | null;
			return !!t && t.instanceOf(HTMLElement) && !!t.closest(".leaflet-control");
		};
		// Con una herramienta de dibujo, el clic izquierdo no abre notas ni enseña vistas previas: se
		// cortan clic, doble clic y paso del ratón antes de que lleguen a marcadores, rutas y nodos.
		// El clic derecho (menús) sigue funcionando.
		for (const type of ["click", "dblclick", "auxclick", "mouseover"] as const)
			this.registerDomEvent(
				el,
				type,
				(e) => {
					if (this.isDrawMode() && !onControl(e)) e.stopPropagation();
				},
				{ capture: true },
			);
		this.registerDomEvent(
			el,
			"pointerdown",
			(e) => {
				if (!onControl(e)) this.onDrawDown(e);
			},
			{ capture: true },
		);
		this.registerDomEvent(el, "pointermove", (e) => this.onDrawMove(e));
		this.registerDomEvent(el, "pointerup", (e) => this.onDrawUp(e));
		this.registerDomEvent(el, "pointercancel", (e) => this.onDrawUp(e));
		this.registerDomEvent(el, "pointerleave", () => {
			if (this.mode === "laser") this.setLaserPointer(null);
			this.showBrush(null);
		});
		this.registerEvent(
			this.plugin.events.on("map-laser", (path) => {
				if (this.file && path === this.file.path) this.drawLayer?.setLaser(this.plugin.laserFor(this.file.path));
			}),
		);
		this.registerEvent(
			this.plugin.events.on("map-pen", (path) => {
				if (this.file && path === this.file.path) this.drawLayer?.setPen(this.plugin.penFor(this.file.path));
			}),
		);
	}

	/** Punto del láser (null = el cursor salió del mapa o se dejó el láser). */
	private setLaserPointer(p: Pt | null): void {
		const path = this.file?.path;
		if (!path) return;
		const st = this.plugin.laserFor(path);
		if (!p && !st.pointer) return;
		st.pointer = p;
		st.color = this.plugin.settings.laserColor;
		this.scheduleDrawEmit("laser");
	}

	private onDrawDown(e: PointerEvent): void {
		if (!this.isDrawMode() || !this.map || !this.file) return;
		if (e.button === 2) {
			this.startRightPan(e);
			return;
		}
		if (e.button !== 0) return;
		// Sin esto, el clic llegaría a los marcadores (arrastre) y al arrastre del mapa de Leaflet.
		e.preventDefault();
		e.stopPropagation();
		const p = this.eventPt(e);
		if (!p) return;
		this.mapEl.setPointerCapture(e.pointerId);
		const path = this.file.path;
		if (this.mode === "eraser") {
			this.drawing = { kind: "eraser", stroke: null, pointerId: e.pointerId };
			this.eraseAt(e);
			return;
		}
		if (this.mode === "fog") {
			// Trazo de niebla: el tamaño del pincel está en píxeles de la imagen (abarca lo mismo con cualquier zoom).
			const fog = this.mapData?.fog;
			if (!fog?.enabled) return;
			const s = this.plugin.settings;
			const fogStroke: FogStroke = { mode: s.fogBrushMode, width: this.fogBrushSize(), points: [p] };
			fog.strokes.push(fogStroke);
			this.fogLayer?.appendStroke(fogStroke);
			this.drawing = { kind: "fog", stroke: null, fogStroke, pointerId: e.pointerId };
			return;
		}
		const stroke: Stroke = {
			id: uid(),
			color: this.mode === "pen" ? this.penColor() : this.plugin.settings.laserColor,
			width: this.plugin.settings.drawWidth,
			points: [p],
		};
		if (this.mode === "laser") {
			const st = this.plugin.laserFor(path);
			const fade = this.plugin.settings.laserFadeSeconds * 1000;
			st.strokes = st.strokes.filter((s) => !laserStrokeExpired(s, fade));
			st.strokes.push(stroke);
			this.drawing = { kind: "laser", stroke, pointerId: e.pointerId };
			this.scheduleDrawEmit("laser");
		} else {
			this.plugin.penFor(path).push(stroke);
			this.drawing = { kind: "pen", stroke, pointerId: e.pointerId };
			this.scheduleDrawEmit("pen");
		}
	}

	private onDrawMove(e: PointerEvent): void {
		if (!this.isDrawMode()) return;
		const p = this.eventPt(e);
		if (!p) return;
		if (this.mode === "laser") this.setLaserPointer(p);
		if (this.mode === "fog") this.showBrush(p);
		const d = this.drawing;
		if (!d || d.pointerId !== e.pointerId) return;
		if (d.kind === "eraser") {
			this.eraseAt(e);
			return;
		}
		if (d.kind === "fog") {
			const st = d.fogStroke;
			if (!st) return;
			const last = st.points[st.points.length - 1];
			// Un punto nuevo cada octavo de pincel, como mínimo (en píxeles de la imagen): los trazos ocupan menos en el archivo.
			if (Math.hypot(p.x - last.x, p.y - last.y) < this.fogBrushSize() / 8) return;
			st.points.push(p);
			this.fogLayer?.updateLastStroke();
			return;
		}
		d.stroke?.points.push(p);
		this.scheduleDrawEmit(d.kind);
	}

	private onDrawUp(e: PointerEvent): void {
		const d = this.drawing;
		if (!d || d.pointerId !== e.pointerId) return;
		this.drawing = null;
		if (this.mapEl.hasPointerCapture(e.pointerId)) this.mapEl.releasePointerCapture(e.pointerId);
		if (d.kind === "fog") {
			// Un clic (sin arrastrar) sobre una zona alterna su casilla «Niebla». Al marcarla, la zona queda
			// cubierta y protegida del pincel. Al desmarcarla, se descubre entera también por debajo (un trazo
			// con su forma), y luego el pincel puede volver a cubrir partes. El punto no se pinta.
			// Cuentan todas las zonas del punto, también las ocultas con el ojo (la niebla no depende de tu
			// vista); con varias, un menú para elegir cuál.
			const st = d.fogStroke;
			const fog = this.mapData?.fog;
			const p0 = st && st.points.length === 1 ? st.points[0] : null;
			const zones = p0 ? (this.mapData?.zones ?? []).filter((z) => pointInPolygon(p0, z.points)).reverse() : [];
			if (zones.length && st && fog) {
				fog.strokes = fog.strokes.filter((x) => x !== st);
				this.renderAll();
				this.pickZone(zones, e, (zone) => {
					if (zone.fog) fog.strokes.push({ mode: "reveal", width: 0, points: zone.points.map((q) => ({ ...q })), polygon: true });
					zone.fog = zone.fog ? undefined : true;
					this.persist();
					this.renderAll();
				});
				return;
			}
			// Se guarda (y entra en deshacer) al soltar; la pantalla de jugadores se actualiza entonces.
			this.persist();
			return;
		}
		if (d.kind === "laser" && d.stroke) {
			// Desde aquí, el trazo del láser se desvanece.
			d.stroke.releasedAt = Date.now();
			this.scheduleDrawEmit("laser");
		} else if (d.kind === "pen") this.scheduleDrawEmit("pen");
	}

	/** Borrador: quita los trazos del lápiz que pasan a menos de unos píxeles del cursor (trazos enteros). */
	private eraseAt(e: MouseEvent): void {
		const map = this.map;
		const path = this.file?.path;
		if (!map || !path) return;
		const c = map.mouseEventToContainerPoint(e);
		const strokes = this.plugin.penFor(path);
		const hit = (s: Stroke) => {
			const pts = s.points.map((p) => map.latLngToContainerPoint(this.ll(p)));
			if (pts.length === 1) return pts[0].distanceTo(c) <= MapView.ERASER_PX;
			for (let i = 0; i < pts.length - 1; i++) if (distToSegment(c, pts[i], pts[i + 1]) <= MapView.ERASER_PX) return true;
			return false;
		};
		const keep = strokes.filter((s) => !hit(s));
		if (keep.length === strokes.length) return;
		// Mismo array: es el que guarda el plugin.
		strokes.splice(0, strokes.length, ...keep);
		this.scheduleDrawEmit("pen");
	}

	private static readonly ERASER_PX = 10;

	/** «Borrar todos los dibujos» (botón de las opciones del borrador): el lápiz y lo que quede del láser. */
	private clearDrawings(): void {
		const path = this.file?.path;
		if (!path) return;
		this.plugin.penFor(path).length = 0;
		this.plugin.laserFor(path).strokes = [];
		this.scheduleDrawEmit("pen");
		this.scheduleDrawEmit("laser");
	}

	/**
	 * Con una herramienta de dibujo, el mapa se mueve arrastrando con el botón derecho. Si se
	 * llegó a mover, se anula el menú contextual de ese clic; si no, sale el menú de siempre.
	 */
	private startRightPan(e: PointerEvent): void {
		const map = this.map;
		if (!map) return;
		const win = this.mapEl.win;
		const start = { x: e.clientX, y: e.clientY };
		let last = start;
		let moved = false;
		const move = (ev: PointerEvent) => {
			if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
			moved = true;
			map.panBy([last.x - ev.clientX, last.y - ev.clientY], { animate: false });
			last = { x: ev.clientX, y: ev.clientY };
		};
		const up = () => {
			win.removeEventListener("pointermove", move);
			win.removeEventListener("pointerup", up);
			if (!moved) return;
			// El menú que saldría al soltar, también si es encima del panel (1.12, M5); el de otro clic, no.
			const stop = (ev: Event) => {
				ev.preventDefault();
				ev.stopPropagation();
			};
			win.addEventListener("contextmenu", stop, true);
			win.setTimeout(() => win.removeEventListener("contextmenu", stop, true), 50);
		};
		win.addEventListener("pointermove", move);
		win.addEventListener("pointerup", up);
	}

	// ---------- Pantalla de jugadores ----------

	/** ¿Se está mostrando este mapa en la pantalla de jugadores? */
	private isOnPlayerScreen(): boolean {
		const pc = this.plugin.playerContent;
		return !!this.file && pc?.kind === "map" && pc.path === this.file.path;
	}

	/**
	 * Marco de la vista de jugadores, en píxeles del contenedor del mapa: el mayor rectángulo
	 * con la proporción de su ventana (no su resolución) que cabe en tu vista, centrado.
	 * Sin pantalla de jugadores abierta, 16:9.
	 */
	private frameRect(): { x: number; y: number; w: number; h: number } | null {
		const W = this.mapEl.clientWidth;
		const H = this.mapEl.clientHeight;
		if (!W || !H) return null;
		const aspect = this.plugin.playerAspect() ?? 16 / 9;
		const w = W / H > aspect ? H * aspect : W;
		const h = w / aspect;
		return { x: (W - w) / 2, y: (H - h) / 2, w, h };
	}

	/** Región del mapa que hay dentro del marco. */
	private frameRegion(): MapRegion | null {
		const map = this.map;
		const f = this.frameRect();
		if (!map || !f) return null;
		const a = map.containerPointToLatLng([f.x, f.y]);
		const b = map.containerPointToLatLng([f.x + f.w, f.y + f.h]);
		return { south: Math.min(a.lat, b.lat), north: Math.max(a.lat, b.lat), west: Math.min(a.lng, b.lng), east: Math.max(a.lng, b.lng) };
	}

	/** Envía el mapa con lo que hay dentro del marco. Si ya está en la pantalla, la vista vuela allí. */
	private sendViewToPlayers(): void {
		if (!this.file || !this.map) return;
		void this.plugin.sendMapToPlayers(this.file.path, this.frameRegion(), this.isOnPlayerScreen());
	}

	/**
	 * Unidad del mapa, en las opciones de Escala. Cambiarla convierte la escala y las distancias y áreas
	 * escritas a mano (conserva el tamaño real) y se puede deshacer.
	 */
	private renderUnitSelect(parent: HTMLElement): void {
		const data = this.mapData;
		if (!data) return;
		const row = parent.createEl("label", { cls: "strakes-unit-select" });
		row.createSpan({ text: T("mapView.unit") });
		const select = row.createEl("select", { cls: "dropdown" });
		const options = unitOptions();
		for (const o of options) select.createEl("option", { value: o.value, text: o.value });
		// Una unidad escrita a mano (p. ej. «días») se conserva como opción.
		if (data.unit && !options.some((o) => o.value === data.unit)) select.createEl("option", { value: data.unit, text: data.unit });
		select.value = data.unit;
		setTooltip(row, T("mapView.mapUnitChangingItConverts"));
		select.addEventListener("change", () => {
			convertMapUnit(data, select.value);
			this.clearMeasure();
			this.persist();
			this.renderAll();
		});
	}

	/** Flechas de los portales visibles en tu vista (si el botón está encendido). */
	private renderPortalArrows(): void {
		const layer = this.portalArrowLayer;
		const data = this.mapData;
		if (!layer) return;
		layer.clearLayers();
		if (!this.portalArrows || !data) return;
		const visible = (pin: MapPin) => !pin.hidden && isItemVisible(data, "pins", pin.layerId);
		for (const l of portalArrowLayers(portalLinks(data.pins, visible))) layer.addLayer(l);
	}

	/**
	 * Al cambiar la unidad del mapa: una medida hecha antes (o el primer punto de una calibración)
	 * estaría en la unidad anterior, así que se quita y se vuelve a medir.
	 */
	private clearMeasure(): void {
		this.measureFrom = null;
		this.calibrateFrom = null;
		this.lastMeasure = null;
		this.measurePoints = [];
		this.measureMessage = "";
		this.drawMeasure();
	}

	/**
	 * El mapa entero en la pantalla de jugadores.
	 *  - En tiempo real: tu vista se mueve para que el marco de los jugadores lo abarque (y ellos la siguen).
	 *  - Si no: se les envía el mapa entero sin mover tu vista (si ya lo ven, vuela; si la ventana está cerrada, se abre).
	 */
	private fitForPlayers(): void {
		const map = this.map;
		if (!this.file || !map || !this.mapData) return;
		if (this.livePlayers && this.isOnPlayerScreen()) {
			const f = this.frameRect();
			if (!f) return;
			// El marco está centrado: sus márgenes son el relleno del encuadre.
			const pad: L.PointTuple = [f.x, f.y];
			this.exactZoom(() => map.flyToBounds(this.bounds(), { duration: 0.5, paddingTopLeft: pad, paddingBottomRight: pad }));
			return;
		}
		void this.plugin.sendMapToPlayers(this.file.path, null, this.isOnPlayerScreen());
	}

	private toggleLivePlayers(): void {
		this.livePlayers = !this.livePlayers;
		if (this.livePlayers) this.sendViewToPlayers();
		this.renderAll();
	}

	/** En tiempo real, cada movimiento de tu vista se envía (como mucho uno por fotograma). */
	private followLive(): void {
		if (!this.livePlayers || this.adapting || this.liveFrame || !this.isOnPlayerScreen()) return;
		this.liveFrame = this.mapEl.win.requestAnimationFrame(() => {
			this.liveFrame = 0;
			const region = this.frameRegion();
			if (region && this.file && this.isOnPlayerScreen()) void this.plugin.sendMapToPlayers(this.file.path, region, false);
		});
	}

	/**
	 * Con el mapa en la pantalla de jugadores: el marco (lo que se enviaría; en tiempo real, lo
	 * que ven) y, si no es en tiempo real, el rectángulo de lo que ven ahora.
	 */
	private updatePlayerFrame(): void {
		const on = this.isOnPlayerScreen();
		// El mapa dejó la pantalla de jugadores (o se cerró): el tiempo real se apaga, también su botón.
		if (!on && this.livePlayers) {
			this.livePlayers = false;
			this.renderToolbar();
		}
		const show = on && this.plugin.settings.showPlayerFrame;
		const f = show ? this.frameRect() : null;
		if (f) {
			this.frameEl ??= this.mapEl.createDiv("strakes-player-frame");
			this.frameEl.setCssStyles({ left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
		} else {
			this.frameEl?.remove();
			this.frameEl = null;
		}
		this.playerRect?.remove();
		this.playerRect = null;
		const pc = this.plugin.playerContent;
		if (show && !this.livePlayers && this.map && pc?.kind === "map") {
			const bounds = pc.region ? regionBounds(pc.region) : this.bounds();
			// Línea del color de acento sobre un halo oscuro: se ve sobre cualquier fondo.
			this.playerRect = L.layerGroup([
				L.rectangle(bounds, { className: "strakes-player-rect-halo", interactive: false, fill: false, weight: 7 }),
				L.rectangle(bounds, { className: "strakes-player-rect", interactive: false, fill: false, weight: 3 }),
			]).addTo(this.map);
		}
	}

	private toolButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLElement {
		const b = parent.createEl("button", { cls: "clickable-icon strakes-tool" });
		setIcon(b, icon);
		if (!b.querySelector("svg")) b.setText(label.slice(0, 2));
		setTooltip(b, label);
		b.onclick = onClick;
		return b;
	}

	// ---------- Panel (1.12, paso 3c; `MapPanel.ts`) ----------

	private createPanel(el: HTMLElement): MapPanel {
		return new MapPanel(el, {
			data: () => this.mapData,
			isEditing: () => this.editing,
			currentLayer: () => this.currentLayerId,
			setCurrentLayer: (id) => {
				this.currentLayerId = id;
				// La herramienta Marcador dice en qué capa se creará.
				this.renderOptions();
			},
			isSelected: (type, item) => item.id === (type === "routes" ? this.selectedRouteId : type === "zones" ? this.selectedZoneId : null),
			changed: () => {
				this.persist();
				this.renderAll();
			},
			goTo: (type, item) => this.goToItem(type, item),
			toggleItem: (type, id, who) => void this.toggleItem(type, id, who),
			moveToLayer: (type, id, layerId) => this.moveToLayer(type, id, layerId),
			itemMenu: (type, item, evt) => {
				if (type === "pins") this.pinMenu(item as MapPin, evt);
				else if (type === "routes") this.routeMenu(item as MapRoute, evt);
				else this.zoneMenu(item as MapZone, evt);
			},
			layerMenu: (id, evt) => this.layerMenu(id, evt),
			addLayer: () => void this.addLayer(),
			settings: () => this.plugin.settings,
			saveSettings: () => void this.plugin.saveSettings(),
		});
	}

	private renderPanel(): void {
		this.panelEl.toggle(this.panelOpen);
		// Las opciones de la herramienta le dejan sitio.
		this.stageEl.toggleClass("has-panel", this.panelOpen);
		if (this.panelOpen) this.panel.render();
	}

	/** Clic en una fila del panel: el mapa va al elemento y, en Edición, lo selecciona. Uno oculto se señala un momento, sin mostrarlo. */
	private goToItem(type: ItemType, item: MapItem): void {
		const map = this.map;
		const data = this.mapData;
		if (!map || !data) return;
		const hidden = hiddenBy(data, type, item, "dm") !== null;
		const points = (type === "pins" ? [item as MapPin] : type === "routes" ? routePath(item as MapRoute, nodeMap(data)) : (item as MapZone).points).map((p) => this.ll(p));
		if (points.length === 1) map.flyTo(points[0], Math.max(map.getZoom(), 0), { duration: 0.6 });
		else if (points.length) {
			// En lo que deja libre el panel; en un mapa estrecho ocupa casi todo, y no se cuenta con él.
			const side = map.getSize().x > 640 ? this.panelEl.offsetWidth : 0;
			map.flyToBounds(L.latLngBounds(points).pad(0.3), { duration: 0.5, paddingBottomRight: [side, 0] });
		}
		if (hidden) this.pointOut(type, points);
		else if (this.editing && this.mode === "navigate" && type !== "pins") this.select(type, item.id);
	}

	/** Dibuja un momento dónde está algo que no se ve. */
	private pointOut(type: ItemType, points: L.LatLng[]): void {
		this.clearSpot();
		if (!this.map || !points.length) return;
		const style = { className: "strakes-map-spot", weight: 4, interactive: false };
		const spot = points.length === 1 ? L.circleMarker(points[0], { ...style, radius: 20 }) : type === "zones" ? L.polygon(points, style) : L.polyline(points, { ...style, fill: false });
		this.spot = { layer: spot.addTo(this.map), timer: window.setTimeout(() => this.clearSpot(), 2500) };
	}

	private clearSpot(): void {
		if (!this.spot) return;
		window.clearTimeout(this.spot.timer);
		this.spot.layer.remove();
		this.spot = null;
	}

	/**
	 * El ojo o la pantalla de un elemento. Si se ve, lo oculta; si no, lo muestra con todo lo que lo oculta (él, su capa y su
	 * tipo) y dice qué más ha encendido. Si los jugadores fueran a ver algo más, pregunta antes.
	 */
	private async toggleItem(type: ItemType, id: string, who: Who): Promise<void> {
		const find = () => (this.mapData?.[type] as MapItem[] | undefined)?.find((x) => x.id === id);
		let item = find();
		if (!this.mapData || !item) return;
		const why = hiddenBy(this.mapData, type, item, who);
		let asked = false;
		if (why && who === "players") {
			const more = alsoRevealed(this.mapData, type, item);
			if (more.length) {
				const message = T("mapView.playersWillAlsoSee", { what: containerText(why, type), count: more.length });
				asked = (await choiceDialog(this.app, T("mapView.showToPlayers"), message, [{ text: T("mapView.show"), value: true, cta: true }], revealedLines(more))) === true;
				if (!asked) return;
				// Con el diálogo abierto, el archivo pudo cambiar: el elemento de ahora.
				item = find();
				if (!this.mapData || !item) return;
			}
		}
		if (why) {
			const opened = containerText(showAround(this.mapData, type, item.layerId, who), type);
			if (opened && !asked) notify(who === "dm" ? T("mapView.alsoShown", { what: opened }) : T("mapView.alsoShownToPlayers", { what: opened }));
		}
		setItemShown(item, who, why !== null);
		this.persist();
		this.renderAll();
	}

	/** Muestra en tu vista lo que se va a dibujar o a cambiar de forma, si estaba oculto (desde el panel; 1.12, M7). */
	private showForEditing(type: ItemType, item: MapItem): void {
		const data = this.mapData;
		if (!data || !hiddenBy(data, type, item, "dm")) return;
		showAround(data, type, item.layerId, "dm");
		setItemShown(item, "dm", true);
		this.persist();
	}

	/** Un cambio de capas: si los jugadores fueran a ver algo que ahora no ven, pregunta antes (1.12, M2). */
	private async changeLayers(title: string, button: string, change: (data: MapData) => void): Promise<void> {
		if (!this.mapData) return;
		const seen = revealedBy(this.mapData, change);
		const ask = () => choiceDialog(this.app, title, T("mapView.playersWillSee", { count: seen.length }), [{ text: button, value: true, cta: true }], revealedLines(seen));
		if (seen.length && !(await ask())) return;
		// Con el diálogo abierto, el archivo pudo cambiar: el mapa de ahora.
		if (!this.mapData) return;
		change(this.mapData);
		this.persist();
		this.renderAll();
	}

	private moveToLayer(type: ItemType, id: string, layerId: string | null): void {
		void this.changeLayers(T("mapView.moveToLayer"), T("mapView.move"), (data) => {
			const item = (data[type] as MapItem[]).find((x) => x.id === id);
			if (item) item.layerId = layerId;
		});
	}

	/** «Mostrar a los jugadores» u «Ocultar a los jugadores», como la pantalla de su fila del panel. */
	private addPlayersItem(m: Menu, type: ItemType, item: MapItem): void {
		const shown = hiddenBy(this.mapData!, type, item, "players") === null;
		m.addItem((i) =>
			i
				.setTitle(shown ? T("mapView.hideFromPlayers") : T("mapView.showToPlayers"))
				.setIcon(shown ? "monitor-off" : "monitor")
				.onClick(() => void this.toggleItem(type, item.id, "players")),
		);
	}

	/** Debajo del mapa, solo el aviso de imagen no encontrada (la ayuda de cada herramienta, en `renderOptions`). */
	private renderStatus(): void {
		this.statusEl.empty();
		this.statusEl.toggle(!!this.imageWarning);
		if (!this.imageWarning) return;
		setIcon(this.statusEl.createSpan("strakes-warning-icon"), "triangle-alert");
		this.statusEl.appendText(this.imageWarning);
	}

	// ---------- Modos ----------

	/** Si lo que hay en el mapa se puede arrastrar y cambiar de forma: en Edición, sin otra herramienta activa. */
	private canShape(): boolean {
		return this.editing && this.mode === "navigate";
	}

	/** De Visualización a Edición, o al revés (el botón de la cabecera, Ctrl+E y el comando). */
	toggleEditing(): void {
		this.setEditing(!this.editing);
	}

	/**
	 * Cambia de modo. La herramienta activa que no esté en el modo nuevo se deja; lo que se estaba dibujando se termina, como
	 * con Intro.
	 */
	setEditing(on: boolean): void {
		if (!this.mapData || on === this.editing) return;
		if (!toolAllowed(this.mode, on)) this.setMode("navigate");
		this.editing = on;
		if (!on) {
			this.selectedRouteId = null;
			this.selectedZoneId = null;
		}
		this.sealHistory();
		this.updateModeButtons();
		this.renderAll();
	}

	/** Los de la cabecera: cambiar de modo, como el de las notas, y las propiedades, que son solo de Edición. */
	private updateModeButtons(): void {
		if (this.modeBtn) {
			setIcon(this.modeBtn, this.editing ? "book-open" : "edit-3");
			setTooltip(this.modeBtn, this.editing ? T("mapView.switchToViewing") : T("mapView.switchToEditing"));
		}
		setIconDisabled(this.propsBtn, !this.editing);
		if (this.propsBtn) setTooltip(this.propsBtn, this.editing ? T("mapView.mapProperties") : T("mapView.mapPropertiesSwitchToEditing"));
	}

	private setMode(mode: Mode): void {
		if (!toolAllowed(mode, this.editing)) return;
		// El cuadro taparía las opciones de la herramienta.
		this.closeSee();
		// Lo que se estaba dibujando se termina, como con Intro.
		if (this.mode === "route" && mode !== "route") this.finishRoute();
		if (this.mode === "zone" && mode !== "zone") this.finishZone();
		// Se sale de «elegir destino» sin elegirlo (Esc u otra herramienta): si el portal se
		// quedó sin nombre (AUTO sin destino todavía), se vuelve a abrir su diálogo.
		const abandoned = this.mode === "pick-target" && mode !== "pick-target" ? this.pickTargetPin : null;
		if (abandoned) this.pickTargetPin = null;
		const calibrating = this.mode === "calibrate" && mode !== "calibrate";
		this.mode = mode;
		// La guía de Mayús es de la herramienta anterior.
		this.alignGuide?.remove();
		this.alignGuide = null;
		if (mode !== "zone") {
			this.draftZone = [];
			this.showSnap(null);
		}
		this.measureFrom = null;
		this.calibrateFrom = null;
		// Al pasar de calibrar a medir, el primer punto de la calibración también se quita.
		if (mode !== "measure" || calibrating) {
			this.overlay?.clearLayers();
			this.measureMessage = "";
			this.lastMeasure = null;
			this.measurePoints = [];
		}
		this.syncMapHandlers();
		if (mode !== "laser") this.setLaserPointer(null);
		if (mode !== "fog") this.showBrush(null);
		this.renderAll();
		if (abandoned) this.askNameIfMissing(abandoned);
	}

	/** El zoom con doble clic y el arrastre del mapa, según la herramienta. Hay que llamarla siempre que cambie `mode`. */
	private syncMapHandlers(): void {
		this.map?.doubleClickZoom[this.mode === "navigate" ? "enable" : "disable"]();
		// Con las herramientas de dibujo, el arrastre izquierdo dibuja: el mapa se mueve con el derecho.
		this.map?.dragging[this.isDrawMode() ? "disable" : "enable"]();
	}

	/**
	 * Entra en modo ruta para empezar o extender otra ruta desde un menú. Si ya se estaba
	 * dibujando una, primero se termina (como al pulsar Enter), en lugar de seguir añadiendo
	 * nodos a esa.
	 */
	private startRouteMode(): void {
		if (this.mode === "route") this.finishRoute();
		this.setMode("route");
	}

	private escape(): void {
		if (this.seeOpen) this.closeSee();
		else if (this.mode === "route") this.finishRoute();
		else this.setMode("navigate");
	}

	private onMapClick(e: L.LeafletMouseEvent): void {
		const p = this.pt(e.latlng);
		const shift = e.originalEvent?.shiftKey === true;
		// Con Mayús, en línea recta con el punto anterior (rutas, medir y calibrar; las zonas, en addZoneVertex).
		const origin = shift ? this.drawOrigin() : null;
		const aligned = origin ? constrainAngle(origin, p) : p;
		switch (this.mode) {
			case "pin":
				this.createPin(p);
				break;
			case "route":
				if (e.originalEvent?.altKey) this.addPendingBend(aligned);
				else this.addRoutePoint(aligned);
				break;
			case "zone":
				this.addZoneVertex(e.latlng, shift);
				break;
			case "measure":
				this.measurePick(aligned);
				break;
			case "calibrate":
				void this.calibratePick(aligned);
				break;
			case "pick-target":
				this.setPortalTarget(p);
				break;
			default:
				if (this.selectedRouteId || this.selectedZoneId) {
					this.selectedRouteId = null;
					this.selectedZoneId = null;
					this.renderAll();
				}
		}
		this.updateAlignGuide(shift);
	}

	/** Punto anterior al dibujar, medir o calibrar la escala, desde el que Mayús alinea el siguiente (null: no hay). */
	private drawOrigin(): Pt | null {
		const data = this.mapData;
		if (!data) return null;
		if (this.mode === "zone") return this.draftZone[this.draftZone.length - 1] ?? null;
		if (this.mode === "measure") return this.measureFrom?.pt ?? null;
		if (this.mode === "calibrate") return this.calibrateFrom;
		if (this.mode !== "route") return null;
		const route = this.activeRoute();
		if (!route || !route.nodeIds.length) return null;
		// El último punto de curva pendiente, o el nodo del extremo que se está extendiendo.
		const bend = this.pendingBends[this.pendingBends.length - 1];
		if (bend) return bend;
		return nodeMap(data).get(this.extendAtStart ? route.nodeIds[0] : route.nodeIds[route.nodeIds.length - 1]) ?? null;
	}

	/**
	 * Arrastrando con Mayús: el marcador queda en línea recta (0°, 45°, 90°…) desde donde empezó.
	 * `anchored`: hay algo donde pegarse junto al cursor; manda el ancla y no se alinea.
	 */
	private alignDrag(marker: L.Marker, origin: Pt | null, e: L.LeafletEvent, anchored = false): void {
		if (!origin || anchored || !shiftHeld(e)) return;
		marker.setLatLng(this.ll(constrainAngle(origin, this.pt(marker.getLatLng()))));
	}

	/**
	 * Vista previa al dibujar (rutas, zonas), medir y calibrar. En zonas, el círculo marca dónde se pegaría el vértice;
	 * si no hay nada donde pegarse y Mayús está pulsada, el círculo y una línea discontinua marcan dónde
	 * quedaría el punto en línea recta con el anterior.
	 */
	private updateAlignGuide(shift: boolean): void {
		this.alignGuide?.remove();
		this.alignGuide = null;
		const ll = this.lastMouse;
		const map = this.map;
		const drawing = this.mode === "zone" || this.mode === "route" || this.mode === "measure" || this.mode === "calibrate";
		if (!ll || !map || !drawing) {
			if (drawing) this.showSnap(null);
			return;
		}
		const snap = this.mode === "zone" ? this.zoneSnapPoint(ll) : null;
		const origin = shift && !snap ? this.drawOrigin() : null;
		if (!origin) {
			this.showSnap(snap);
			return;
		}
		const p = constrainAngle(origin, this.pt(ll));
		this.showSnap(p);
		this.alignGuide = L.polyline([this.ll(origin), this.ll(p)], { className: "strakes-align-guide", weight: 2, dashArray: "4 6", interactive: false }).addTo(map);
	}

	private onMapContextMenu(e: L.LeafletMouseEvent): void {
		// Todo lo que ofrece crea algo.
		if (!this.editing) return;
		const p = this.pt(e.latlng);
		const m = new Menu();
		m.addItem((i) => i.setTitle(T("mapView.addMarkerHere")).setIcon("map-pin").onClick(() => this.createPin(p)));
		m.addItem((i) =>
			i
				.setTitle(T("mapView.startRouteHere"))
				.setIcon("route")
				.onClick(() => {
					this.startRouteMode();
					this.addRoutePoint(p);
				}),
		);
		m.addItem((i) =>
			i
				.setTitle(T("mapView.startZoneHere"))
				.setIcon("pentagon")
				.onClick(() => {
					this.setMode("zone");
					this.addZoneVertex(e.latlng);
				}),
		);
		m.showAtMouseEvent(e.originalEvent);
	}

	// ---------- Pines ----------

	/** Marcador nuevo en un punto; con `nodeId` (clic sobre un nodo), nace anclado a ese nodo. */
	private createPin(p: Pt, nodeId?: string): void {
		const data = this.mapData;
		if (!data) return;
		// Los colores del último creado (van al final de la lista).
		const last = data.pins[data.pins.length - 1];
		const pin: MapPin = {
			id: uid(),
			name: "",
			x: p.x,
			y: p.y,
			layerId: this.currentLayerId,
			portal: false,
			color: last?.color ?? DEFAULT_PIN_COLOR,
			icon: "",
			iconColor: last ? last.iconColor : DEFAULT_ICON_COLOR,
			// Los marcadores nuevos toman el nombre automático; escribir uno lo desactiva.
			autoName: true,
			nodeId,
		};
		this.openPinModal(pin, true);
	}

	private openPinModal(pin: MapPin, isNew: boolean): void {
		const before = structuredClone(pin);
		new PinModal(
			this.app,
			this.mapData!,
			pin,
			isNew,
			this.file?.path ?? "",
			({ action, pin: edited, newLayers }) => {
				const data = this.dialogTarget(newLayers);
				if (!data) return;
				const current = data.pins.find((x) => x.id === edited.id);
				if (action === "delete") {
					deletePin(data, edited.id);
				} else {
					if (current) applyEdits(current, before, edited);
					else data.pins.push(edited);
					const saved = current ?? edited;
					checkLayer(data, saved);
					// Lo nuevo se ve: si no, parecería que no se ha creado.
					if (isNew) showAround(data, "pins", saved.layerId, "dm");
					if (action === "pick-target") {
						// El diálogo pudo quedar abierto al pasar a Visualización: el destino se elige en Edición.
						this.setEditing(true);
						this.pickTargetPin = saved;
						this.setMode("pick-target");
					}
				}
				// Los portales con AUTO que apuntan a este marcador toman su nombre nuevo.
				applyAutoNames(data.pins);
				this.persistDialog();
				this.renderAll();
			},
			{
				reload: () => this.plugin.reloadIcons(),
			},
		).open();
	}

	private onPinClick(pin: MapPin, evt: MouseEvent): void {
		switch (this.mode) {
			case "route": {
				// Anclado: conecta con su nodo. Suelto: añade un nodo justo en la posición del pin.
				const node = this.anchorNode(pin);
				if (node) this.appendNode(this.ensureActiveRoute(), node.id);
				// Suelto: el nodo nuevo se crea en su punto y el marcador queda anclado a él.
				else this.addRoutePoint({ x: pin.x, y: pin.y }, this.autoAnchor ? pin : undefined);
				return;
			}
			case "zone":
				this.addZoneVertex(this.ll(pin));
				return;
			case "pick-target":
				if (this.pickTargetPin && this.pickTargetPin.id !== pin.id) {
					const portal = this.pickTargetPin;
					portal.targetPinId = pin.id;
					portal.target = undefined;
					this.pickTargetPin = null;
					if (this.mapData) applyAutoNames(this.mapData.pins);
					notify(T("mapView.portalStairsLinkedTo", { name: this.pinName(pin) }));
					this.persist();
					this.setMode("navigate");
					this.askNameIfMissing(portal);
				}
				return;
			case "measure": {
				// Anclado: cuenta como su nodo (se mide por las rutas).
				const node = this.anchorNode(pin);
				if (node) this.measurePick(node, node.id);
				else this.onMapClick({ latlng: this.ll(pin) } as L.LeafletMouseEvent);
				return;
			}
			case "calibrate":
				this.onMapClick({ latlng: this.ll(pin) } as L.LeafletMouseEvent);
				return;
			case "pin":
				this.openPinModal(pin, false);
				return;
		}
		// Clic principal: en Visualización, su nota o, si no tiene y es un portal, usarlo; en Edición, su diálogo (con Ctrl/Cmd, la
		// nota). Un portal con nota se usa desde el menú.
		const where = Keymap.isModEvent(evt);
		if (!this.editing && !pin.link && pin.portal) return this.goPortal(pin);
		if (!this.editing || (pin.link && where)) void this.openPinLink(pin, where);
		else this.openPinModal(pin, false);
	}

	/** Su nombre en un aviso: sin él, «(sin nombre)». */
	private pinName(pin: MapPin): string {
		return pin.name.trim() || T("mapView.unnamed");
	}

	private goPortal(pin: MapPin): void {
		const data = this.mapData!;
		let dest: Pt | null = null;
		let zoom = this.map!.getZoom();
		if (pin.targetPinId) {
			const t = data.pins.find((x) => x.id === pin.targetPinId);
			if (t) dest = t;
		} else if (pin.target) {
			dest = pin.target;
			zoom = pin.target.zoom;
		}
		if (!dest) {
			notify(T("mapView.thisPortalStairsHasNo"));
			return;
		}
		this.map!.flyTo(this.ll(dest), zoom, { duration: 0.9 });
		// Pulso visual en el destino.
		const ring = L.circleMarker(this.ll(dest), { radius: 30, className: "strakes-pulse", interactive: false }).addTo(this.map!);
		window.setTimeout(() => ring.remove(), 2200);
	}

	/**
	 * Abre la nota enlazada de un marcador, una ruta o una zona, como un `[[enlace]]` (1.11): si no existe, la crea. `where` es
	 * lo que da `Keymap.isModEvent`: Ctrl/Cmd → pestaña nueva, Ctrl/Cmd+Alt → división, Ctrl/Cmd+Alt+Mayús → ventana nueva.
	 * Sin teclas (false), en la pestaña del mapa.
	 */
	private async openPinLink(pin: { link?: string }, where: PaneType | boolean): Promise<void> {
		if (pin.link) await this.app.workspace.openLinkText(linktextOf(pin.link), this.file?.path ?? "", where);
	}

	/** Envía a la pantalla de jugadores la nota enlazada de un marcador, una ruta o una zona. */
	private sendPinToPlayers(pin: { link?: string }): void {
		if (!pin.link) return;
		const file = resolveWikilink(this.app, pin.link, this.file?.path ?? "");
		if (!file) {
			notify(T("mapView.noteNotFound", { link: pin.link }));
			return;
		}
		const { subpath } = parseWikilink(pin.link);
		void this.plugin.sendToPlayers({ kind: "note", path: file.path, subpath: subpath || undefined });
	}

	private setPortalTarget(p: Pt): void {
		const pin = this.pickTargetPin;
		if (!pin || !this.map) return;
		pin.target = { x: p.x, y: p.y, zoom: this.map.getZoom() };
		pin.targetPinId = undefined;
		this.pickTargetPin = null;
		notify(T("mapView.destinationOfPortalStairsSaved", { name: this.pinName(pin) }));
		this.persist();
		this.setMode("navigate");
		this.askNameIfMissing(pin);
	}

	/**
	 * Portal con AUTO al que no le salió nombre del destino elegido (un punto fijo o un
	 * marcador sin nombre propio): se vuelve a abrir su diálogo para ponérselo.
	 */
	private askNameIfMissing(pin: MapPin): void {
		if (!pin.name.trim()) this.openPinModal(pin, false);
	}

	private pinMenu(pin: MapPin, evt: MouseEvent): void {
		const m = new Menu();
		if (pin.portal) {
			m.addItem((i) => i.setTitle(T("mapView.usePortalStairs")).setIcon("orbit").onClick(() => this.goPortal(pin)));
		}
		if (pin.link) {
			m.addItem((i) => i.setTitle(T("mapView.openNote")).setIcon("file-text").onClick(() => void this.openPinLink(pin, this.editing ? "tab" : false)));
			m.addItem((i) =>
				i
					.setTitle(T("mapView.sendNoteToPlayerScreen"))
					.setIcon("monitor-up")
					.onClick(() => this.sendPinToPlayers(pin)),
			);
		}
		if (this.editing) m.addItem((i) => i.setTitle(T("mapView.edit")).setIcon("pencil").onClick(() => this.openPinModal(pin, false)));
		this.addPlayersItem(m, "pins", pin);
		if (this.editing) {
			this.addMoveToLayerItem(m, evt, "pins", pin);
			if (this.anchorNode(pin))
				m.addItem((i) =>
					i
						.setTitle(T("mapView.unanchorFromNode"))
						.setIcon("unlink")
						.onClick(() => {
							pin.nodeId = undefined;
							this.persist();
							this.renderAll();
						}),
				);
			m.addItem((i) =>
				i
					.setTitle(T("mapView.duplicate"))
					.setIcon("copy")
					.onClick(() => {
						// La copia, desplazada, nace suelta.
						const copy: MapPin = {
							...structuredClone(pin),
							id: uid(),
							x: pin.x + 20,
							y: pin.y - 20,
							name: pin.name.trim() ? T("mapView.copy", { name: pin.name }) : "",
							autoName: undefined,
							nodeId: undefined,
						};
						this.mapData!.pins.push(copy);
						this.persist();
						this.renderAll();
					}),
			);
			m.addSeparator();
			m.addItem((i) =>
				i
					.setTitle(T("mapView.delete"))
					.setWarning(true)
					.setIcon("trash-2")
					.onClick(() => {
						deletePin(this.mapData!, pin.id);
						this.persist();
						this.renderAll();
					}),
			);
		}
		showMenu(m, evt);
	}

	// ---------- Rutas ----------

	private activeRoute(): MapRoute | null {
		return this.mapData?.routes.find((r) => r.id === this.activeRouteId) ?? null;
	}

	private ensureActiveRoute(): MapRoute {
		const data = this.mapData!;
		let route = this.activeRoute();
		if (!route) {
			const layerId = this.currentLayerId;
			route = {
				id: uid(),
				name: T("mapView.route", { n: data.routes.length + 1 }),
				layerId,
				color: ROUTE_COLORS[data.routes.length % ROUTE_COLORS.length],
				nodeIds: [],
				segments: [],
				bends: [],
				smooth: true,
			};
			data.routes.push(route);
			this.activeRouteId = route.id;
			this.activeRouteIsNew = true;
			this.routeBefore = null;
			this.extendAtStart = false;
			// Asegura que la capa de la ruta se vea mientras se dibuja.
			showAround(data, "routes", layerId, "dm");
		}
		return route;
	}

	/** Nodo nuevo en un punto, añadido a la ruta activa; con `anchorPin`, ese marcador queda anclado a él. */
	private addRoutePoint(p: Pt, anchorPin?: MapPin): void {
		const data = this.mapData!;
		const node: RouteNode = { id: uid(), x: p.x, y: p.y };
		data.nodes.push(node);
		if (anchorPin) anchorPin.nodeId = node.id;
		this.appendNode(this.ensureActiveRoute(), node.id);
	}

	private appendNode(route: MapRoute, nodeId: string): void {
		if (this.extendAtStart) {
			// Por el inicio: el tramo nuevo va del nodo nuevo al antiguo primero, así que
			// los puntos de curva (dibujados desde el primero hacia fuera) van al revés.
			if (route.nodeIds[0] === nodeId) return;
			if (route.nodeIds.length) {
				route.segments.unshift(null);
				(route.times ??= []).unshift(null);
				route.bends = route.bends ?? [];
				route.bends.unshift([...this.pendingBends].reverse());
			}
			route.nodeIds.unshift(nodeId);
		} else {
			if (route.nodeIds[route.nodeIds.length - 1] === nodeId) return;
			if (route.nodeIds.length) {
				route.segments.push(null);
				route.times ??= [];
				while (route.times.length < route.segments.length) route.times.push(null);
				bendsOf(route, route.segments.length - 1).push(...this.pendingBends);
			}
			route.nodeIds.push(nodeId);
		}
		this.pendingBends = [];
		this.persist();
		this.renderAll();
	}

	/** Alt+clic al dibujar: punto de curva para el tramo que se cerrará con el próximo nodo. */
	private addPendingBend(p: Pt): void {
		const route = this.activeRoute();
		if (!route || !route.nodeIds.length) {
			notify(T("mapView.firstPlaceTheRoutesStarting"));
			return;
		}
		this.pendingBends.push(p);
		this.renderDraft();
	}

	/** Vista previa discontinua desde el extremo que se está extendiendo por los puntos de curva pendientes. */
	private renderDraft(): void {
		const layer = this.draftLayer;
		if (!layer) return;
		layer.clearLayers();
		// Zona a medias: sus lados y vértices; el primero, más grande cuando ya se puede cerrar.
		if (this.mode === "zone" && this.draftZone.length) {
			const pts = this.draftZone.map((p) => this.ll(p));
			if (pts.length > 1) L.polyline(pts, { color: DEFAULT_ZONE_COLOR, weight: 3, dashArray: "6 6", interactive: false }).addTo(layer);
			this.draftZone.forEach((p, i) =>
				L.circleMarker(this.ll(p), {
					radius: i === 0 && this.draftZone.length >= 3 ? 7 : 4,
					color: DEFAULT_ZONE_COLOR,
					fillColor: "#fff",
					fillOpacity: 1,
					interactive: false,
				}).addTo(layer),
			);
			return;
		}
		const route = this.activeRoute();
		const data = this.mapData;
		if (this.mode !== "route" || !route || !data || !this.pendingBends.length) return;
		const end = nodeMap(data).get(this.extendAtStart ? route.nodeIds[0] : route.nodeIds[route.nodeIds.length - 1]);
		if (!end) return;
		const pts = [end, ...this.pendingBends];
		L.polyline(
			pts.map((p) => this.ll(p)),
			{ color: route.color, weight: 3, dashArray: "6 6", interactive: false },
		).addTo(layer);
		for (const b of this.pendingBends)
			L.circleMarker(this.ll(b), { radius: 4, color: route.color, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(layer);
	}

	/** Deja la herramienta Ruta. */
	private leaveRoute(): void {
		this.activeRouteId = null;
		this.activeRouteIsNew = false;
		this.extendAtStart = false;
		this.routeBefore = null;
		// Puntos de curva sin nodo final: se descartan.
		this.pendingBends = [];
		if (this.mode === "route") {
			this.mode = "navigate";
			this.syncMapHandlers();
		}
	}

	/** Apunta cómo está la ruta que se extiende, con sus nodos, para «Descartar». */
	private rememberRoute(route: MapRoute): void {
		const ids = new Set(route.nodeIds);
		this.routeBefore = structuredClone({ route, nodes: this.mapData!.nodes.filter((n) => ids.has(n.id)), snapshot: this.lastSnapshot });
	}

	/** Al deshacer hasta antes de empezar a extenderla (o si el archivo cambió), «Descartar» vuelve a lo que hay ahora (1.12, M1). */
	private keepRouteBefore(): void {
		const { snapshot } = this.routeBefore ?? {};
		if (snapshot === undefined || snapshot === null || snapshot === this.lastSnapshot || this.undoStack.includes(snapshot)) return;
		const route = this.activeRoute();
		if (route) this.rememberRoute(route);
	}

	/** «Descartar» de la ruta a medias: la nueva se quita y la que se extendía vuelve a como estaba. Se puede deshacer. */
	private discardRoute(): void {
		const data = this.mapData;
		const route = this.activeRoute();
		// Con un solo nodo aún no es una ruta: como al terminarla, sin rastro en el historial.
		if (!data || !route || (this.activeRouteIsNew && route.nodeIds.length < 2)) {
			this.finishRoute();
			return;
		}
		const before = this.routeBefore;
		this.leaveRoute();
		data.routes = data.routes.flatMap((r) => (r.id !== route.id ? [r] : before ? [before.route] : []));
		// Los nodos que se eliminaron mientras tanto (1.12, M1).
		const have = new Set(data.nodes.map((n) => n.id));
		if (before) data.nodes.push(...before.nodes.filter((n) => !have.has(n.id)));
		pruneNodes(data);
		this.persist();
		this.renderAll();
	}

	private finishRoute(): void {
		const data = this.mapData;
		const route = this.activeRoute();
		const wasNew = this.activeRouteIsNew;
		this.leaveRoute();
		if (data && route) {
			if (route.nodeIds.length < 2) {
				data.routes = data.routes.filter((r) => r.id !== route.id);
				pruneNodes(data);
				if (wasNew) this.forgetRoute(route.id);
			} else if (wasNew) {
				this.forgetRoute(route.id, true);
				this.openRouteModal(route, true);
			}
			this.persist();
		}
		this.renderAll();
	}

	/**
	 * Una ruta nueva descartada con un solo nodo no deja pasos en el historial (1.11, 3.4), como una zona. `onlyStart`: al
	 * terminarla, se quita solo el paso del primer nodo.
	 */
	private forgetRoute(id: string, onlyStart = false): void {
		if (this.lastSnapshot === null) return;
		const undo = withoutRoute([...this.undoStack, this.lastSnapshot], id, onlyStart);
		const last = undo.pop()!;
		this.redoStack = withoutRoute([last, ...this.redoStack.reverse()], id, onlyStart).slice(1).reverse();
		this.undoStack = undo;
		this.lastSnapshot = last;
	}

	private openRouteModal(route: MapRoute, isNew = false): void {
		const before = structuredClone(route);
		new RouteModal(this.app, this.mapData!, route, isNew, this.file?.path ?? "", (edited, newLayers) => {
			const current = this.mapData?.routes.find((r) => r.id === route.id);
			// Borrada desde fuera, con sus nodos: no hay dónde guardar.
			if (this.mapData && edited && !current) {
				notify(T("mapView.routeNoLongerThere"));
				return;
			}
			const data = this.dialogTarget(newLayers);
			if (!data) return;
			if (!edited) {
				data.routes = data.routes.filter((r) => r.id !== route.id);
				pruneNodes(data);
			} else if (current) {
				applyRouteEdits(current, before, edited);
				checkLayer(data, current);
			}
			this.persistDialog();
			this.renderAll();
		}).open();
	}

	private async editSegment(route: MapRoute, i: number): Promise<void> {
		if (!this.editing || (this.mode !== "navigate" && this.mode !== "pin")) return;
		const before = structuredClone(route);
		const result = await editSegmentDialog(this.app, this.mapData!, route, i);
		if (!result) return;
		const after = structuredClone(before);
		after.segments[i] = result.distance;
		after.times ??= [];
		while (after.times.length < after.segments.length) after.times.push(null);
		after.times[i] = result.time;
		// La ruta de ahora, con los mismos tramos: con el diálogo abierto, el archivo pudo cambiar.
		const current = this.mapData?.routes.find((r) => r.id === route.id);
		if (!current || current.nodeIds.join() !== before.nodeIds.join()) {
			notify(T("mapView.routeNoLongerThere"));
			return;
		}
		applyRouteEdits(current, before, after);
		this.persist();
		this.renderAll();
	}

	/** «Mover a capa»: submenú con «Sin capa» y las capas del usuario. */
	private addMoveToLayerItem(m: Menu, evt: MouseEvent, type: ItemType, item: MapItem): void {
		const place = menuPlace(evt);
		m.addItem((i) =>
			i
				.setTitle(T("mapView.moveToLayer"))
				.setIcon("layers")
				.onClick(() => {
					const sub = new Menu();
					const choose = (id: string | null) => this.moveToLayer(type, item.id, id);
					sub.addItem((si) => si.setTitle(T("mapView.noLayer")).setIcon("ban").setChecked(!item.layerId).onClick(() => choose(null)));
					if (this.mapData!.layers.length) sub.addSeparator();
					for (const l of this.mapData!.layers)
						sub.addItem((si) => si.setTitle(l.name).setIcon("layers").setChecked(l.id === item.layerId).onClick(() => choose(l.id)));
					place(sub);
				}),
		);
	}

	private routeMenu(route: MapRoute, evt: MouseEvent, at?: Pt): void {
		const data = this.mapData!;
		const m = new Menu();
		if (route.link) {
			m.addItem((i) => i.setTitle(T("mapView.openNote")).setIcon("file-text").onClick(() => void this.openPinLink(route, this.editing ? "tab" : false)));
			m.addItem((i) =>
				i
					.setTitle(T("mapView.sendNoteToPlayerScreen"))
					.setIcon("monitor-up")
					.onClick(() => this.sendPinToPlayers(route)),
			);
		}
		if (this.editing) {
			m.addItem((i) => i.setTitle(T("mapView.editRouteAndDistances")).setIcon("pencil").onClick(() => this.openRouteModal(route)));
			const extend = (atStart: boolean) => {
				this.startRouteMode();
				this.activeRouteId = route.id;
				this.activeRouteIsNew = false;
				this.showForEditing("routes", route);
				this.rememberRoute(route);
				this.extendAtStart = atStart;
				this.renderAll();
			};
			m.addItem((i) =>
				i
					.setTitle(T("mapView.curveThisRoute"))
					.setIcon("spline")
					.onClick(() => {
						this.setMode("navigate");
						this.showForEditing("routes", route);
						this.select("routes", route.id);
					}),
			);
			m.addItem((i) => i.setTitle(T("mapView.extendFromTheStart")).setIcon("route").onClick(() => extend(true)));
			m.addItem((i) => i.setTitle(T("mapView.extendFromTheEnd")).setIcon("route").onClick(() => extend(false)));
			if (at)
				m.addItem((i) =>
					i
						.setTitle(T("mapView.insertNodeHere"))
						.setIcon("plus-circle")
						.onClick(() => {
							splitSegment(data, route, nearestSegment(data, route, at), at);
							this.persist();
							this.renderAll();
						}),
				);
			m.addItem((i) =>
				i
					.setTitle(T("mapView.reverseDirection"))
					.setIcon("arrow-left-right")
					.onClick(() => {
						// El inicio pasa a ser el final: cambia la numeración de los tramos.
						reverseRoute(route);
						this.persist();
						this.renderAll();
					}),
			);
			if ((route.bends ?? []).some((b) => b.length))
				m.addItem((i) =>
					i
						.setTitle(T("mapView.removeAllCurves"))
						.setIcon("x")
						.onClick(() => {
							route.bends = route.bends!.map(() => []);
							this.persist();
							this.renderAll();
						}),
				);
		}
		this.addPlayersItem(m, "routes", route);
		if (this.editing) {
			m.addItem((i) =>
				i
					.setTitle(T("mapView.smoothCurves"))
					.setIcon("waves")
					.setChecked(route.smooth !== false)
					.onClick(() => {
						route.smooth = route.smooth === false;
						this.persist();
						this.renderAll();
					}),
			);
			this.addMoveToLayerItem(m, evt, "routes", route);
			m.addSeparator();
			m.addItem((i) =>
				i
					.setTitle(T("mapView.deleteRoute"))
					.setWarning(true)
					.setIcon("trash-2")
					.onClick(() => {
						data.routes = data.routes.filter((r) => r.id !== route.id);
						pruneNodes(data);
						this.persist();
						this.renderAll();
					}),
			);
		}
		showMenu(m, evt);
	}

	private onNodeClick(node: RouteNode, e: L.LeafletMouseEvent): void {
		switch (this.mode) {
			case "route":
				this.appendNode(this.ensureActiveRoute(), node.id);
				return;
			case "measure":
				this.measurePick(node, node.id);
				return;
			case "zone":
				this.addZoneVertex(this.ll(node));
				return;
			case "pin":
				// El marcador nuevo nace anclado al nodo (si el anclaje automático está activado).
				this.createPin({ x: node.x, y: node.y }, this.autoAnchor && !this.nodeTaken(node.id) ? node.id : undefined);
				return;
			case "calibrate":
			case "pick-target":
				this.onMapClick(e);
				return;
		}
	}

	private nodeMenu(node: RouteNode, evt: MouseEvent): void {
		const data = this.mapData!;
		const m = new Menu();
		if (this.editing) {
			m.addItem((i) =>
				i
					.setTitle(T("mapView.startRouteFromThisNode"))
					.setIcon("route")
					.onClick(() => {
						this.startRouteMode();
						this.appendNode(this.ensureActiveRoute(), node.id);
					}),
			);
		}
		m.addItem((i) =>
			i
				.setTitle(T("mapView.measureFromHere"))
				.setIcon("ruler")
				.onClick(() => {
					this.setMode("measure");
					this.measurePick(node, node.id);
				}),
		);
		if (this.editing) {
			m.addSeparator();
			m.addItem((i) =>
				i
					.setTitle(T("mapView.deleteNode"))
					.setWarning(true)
					.setIcon("trash-2")
					.onClick(() => {
						deleteNode(data, node.id);
						this.persist();
						this.renderAll();
					}),
			);
		}
		m.showAtMouseEvent(evt);
	}

	// ---------- Medición y escala ----------

	private visibleRoutes(): MapRoute[] {
		const data = this.mapData!;
		return data.routes.filter((r) => !r.hidden && isItemVisible(data, "routes", r.layerId));
	}

	/**
	 * Clic con la herramienta Medir: el primero fija la salida; el segundo calcula. Entre dos
	 * nodos, el camino más corto y el más rápido por las rutas visibles (si coinciden, solo uno);
	 * entre dos puntos con escala, la línea recta. El resultado sale en las opciones de Medir.
	 */
	private measurePick(p: Pt, nodeId?: string): void {
		const data = this.mapData!;
		if (!this.measureFrom) {
			this.measureFrom = { pt: { x: p.x, y: p.y }, nodeId };
			this.measurePoints = [{ x: p.x, y: p.y }];
			this.lastMeasure = null;
			this.measureMessage = T("mapView.chooseTheEndPoint");
			this.drawMeasure();
			this.renderAll();
			return;
		}
		const from = this.measureFrom;
		this.measureFrom = null;
		this.measurePoints = [from.pt, { x: p.x, y: p.y }];
		this.lastMeasure = null;
		this.measureMessage = "";
		if (from.nodeId && nodeId) {
			const routes = this.visibleRoutes();
			const shortest = shortestPath(data, routes, from.nodeId, nodeId);
			if (!shortest) {
				this.measureMessage = T("mapView.theresNoPathBetweenThose");
			} else {
				const fastest = fastestPath(data, routes, from.nodeId, nodeId);
				this.lastMeasure = { kind: "path", shortest, fastest: fastest && !samePath(shortest, fastest) ? fastest : null, show: "shortest" };
			}
		} else if (data.scale) {
			this.lastMeasure = { kind: "line", from: from.pt, to: { x: p.x, y: p.y }, distance: pixelDistance(from.pt, p) * data.scale };
		} else {
			this.measureMessage = T("mapView.mapWithoutScaleMeasureBetween");
		}
		this.drawMeasure();
		this.renderAll();
	}

	/** Dibuja en el mapa la medición: los puntos y el camino elegido en las opciones (o la línea recta). */
	private drawMeasure(): void {
		const overlay = this.overlay;
		const data = this.mapData;
		if (!overlay || !data) return;
		overlay.clearLayers();
		const m = this.lastMeasure;
		if (m?.kind === "path") {
			const res = m.show === "fastest" && m.fastest ? m.fastest : m.shortest;
			L.polyline(
				pathGeometry(data, res).map((n) => this.ll(n)),
				{ className: "strakes-measure-line", weight: 8, interactive: false },
			).addTo(overlay);
		} else if (m?.kind === "line") {
			L.polyline([this.ll(m.from), this.ll(m.to)], { className: "strakes-measure-line is-straight", weight: 4, interactive: false }).addTo(overlay);
		}
		for (const pt of this.measurePoints) L.circleMarker(this.ll(pt), { radius: 8, className: "strakes-measure-point", interactive: false }).addTo(overlay);
	}

	/**
	 * Opciones de Medir: el paso de viaje y el resultado. Si el camino más corto y el más rápido son distintos, los dos; el
	 * elegido (por defecto, el más corto) se resalta en el mapa. Los textos se recalculan al cambiar de paso, sin volver a medir
	 * (al cambiar la unidad del mapa, la medida se quita).
	 */
	private measureOptions(box: HTMLElement, hint: (text: string) => void): void {
		const data = this.mapData;
		if (!data) return;
		const pace = this.plugin.settings.travelPace;
		// Paso del viaje: cambia el tiempo calculado (se recuerda entre sesiones).
		segmented<Pace>(
			box,
			(Object.keys(PACES) as Pace[]).map((p) => {
				const perDay = PACES[p].hoursPerDay.toLocaleString(numberLocale());
				// Velocidad en el sistema del mapa (km/h en los métricos, millas/h en el resto).
				const speed = paceSpeed(PACES[p].mph, data.unit);
				return { value: p, label: PACES[p].label, tip: T("mapView.hOfTravelPerDay", { speed, perDay }) };
			}),
			pace,
			(p) => {
				this.plugin.settings.travelPace = p;
				void this.plugin.saveSettings();
				this.renderAll();
			},
			"strakes-pace",
		);

		const m = this.lastMeasure;
		if (!m) {
			hint(this.measureMessage || T("mapView.clickTwoNodesOrPoints"));
			return;
		}
		const result = (title: string, { dist, time }: { dist: string; time: string }, choice?: { selected: boolean; pick: () => void }) => {
			const r = box.createEl(choice ? "button" : "span", { cls: "strakes-measure-result" });
			if (title) r.createSpan({ cls: "strakes-measure-title", text: `${title}: ` });
			r.appendText(`${dist} · ${time}`);
			const all = `${title ? `${title}: ` : ""}${dist} · ${time}`;
			setTooltip(r, all);
			if (!choice) return;
			r.toggleClass("is-selected", choice.selected);
			r.onclick = () => {
				choice.pick();
				this.drawMeasure();
				this.renderOptions();
			};
		};

		if (m.kind === "line") {
			const t = distanceTime(data, m.distance, pace);
			const time = t === null ? T("mapView.noTimeTheUnitIsnt", { unit: data.unit }) : formatTravelTime(t, pace);
			result(T("mapView.straightLine"), { dist: formatDistance(m.distance, data.unit), time });
			return;
		}
		const shortest = this.pathTexts(m.shortest, pace);
		if (!m.fastest) {
			result("", shortest);
			return;
		}
		result(T("mapView.shortest"), shortest, { selected: m.show === "shortest", pick: () => (m.show = "shortest") });
		result(T("mapView.fastest"), this.pathTexts(m.fastest, pace), { selected: m.show === "fastest", pick: () => (m.show = "fastest") });
	}

	/** Distancia (con los tramos sin distancia) y tiempo de viaje de un camino, al paso indicado. */
	private pathTexts(res: PathResult, pace: Pace): { dist: string; time: string } {
		const data = this.mapData!;
		const segs = (n: number) => T("mapView.segments", { count: n });
		const extra = res.unknown ? T("mapView.withoutDistance", { segments: segs(res.unknown) }) : "";
		const dist = `${formatDistance(res.distance, data.unit)}${extra} · ${segs(res.legs.length)}`;
		const t = legsTime(data, res.legs, pace);
		const time =
			t.unknown === res.legs.length
				? T("mapView.noTimeAddTimesTo")
				: formatTravelTime(t.hours, pace) + (t.unknown ? T("mapView.withoutTime", { segments: segs(t.unknown) }) : "");
		return { dist, time };
	}

	private async calibratePick(p: Pt): Promise<void> {
		const opened = this.mapData!;
		if (!this.calibrateFrom) {
			this.calibrateFrom = p;
			this.overlay!.clearLayers();
			L.circleMarker(this.ll(p), { radius: 8, className: "strakes-measure-point", interactive: false }).addTo(this.overlay!);
			return;
		}
		const a = this.calibrateFrom;
		this.calibrateFrom = null;
		L.polyline([this.ll(a), this.ll(p)], { className: "strakes-measure-line is-straight", weight: 4, interactive: false }).addTo(this.overlay!);
		const px = pixelDistance(a, p);
		const val = await promptText(this.app, T("mapView.calibrateScale"), {
			label: T("mapView.realDistanceBetween"),
			description: T("mapView.whatsTheRealDistanceBetween", { unit: opened.unit }),
		});
		this.overlay!.clearLayers();
		const data = this.mapData;
		if (!data) return;
		const parsed = val ? parseDistanceInput(val) : null;
		if (parsed && parsed.value > 0 && px > 0) {
			// Con otra unidad de longitud, el mapa se queda en la suya y el valor se convierte (5 ft en un
			// mapa en m: 1,524 m). Si alguna no se reconoce (p. ej. «3 días»), el mapa adopta la escrita.
			const f = parsed.unit ? unitFactor(parsed.unit, data.unit) : 1;
			if (f !== null) data.scale = (parsed.value * f) / px;
			else {
				data.scale = parsed.value / px;
				data.unit = parsed.unit;
			}
			const per100 = formatDistance(data.scale * 100, data.unit);
			notify(T("mapView.scale100Px", { per100 }));
			this.persist();
		} else if (val !== null) {
			notify(T("mapView.invalidDistance"));
		}
		this.setMode("navigate");
	}

	// ---------- Capas y propiedades ----------

	private async addLayer(): Promise<void> {
		const name = await promptText(this.app, T("mapView.newLayer"), { label: T("mapModals.name") });
		if (!name?.trim() || !this.mapData) return;
		const layer = { id: uid(), name: name.trim(), visible: true };
		this.mapData.layers.push(layer);
		this.currentLayerId = layer.id;
		this.panel.setView("layers");
		this.persist();
		this.renderAll();
	}

	private layerMenu(layerId: string, evt: MouseEvent): void {
		const data = this.mapData!;
		const layer = data.layers.find((l) => l.id === layerId);
		if (!layer) return;
		const m = new Menu();
		if (this.editing) {
			m.addItem((i) =>
				i
					.setTitle(T("mapView.rename"))
					.setIcon("pencil")
					.onClick(async () => {
						const name = await promptText(this.app, T("mapView.renameLayer"), { value: layer.name, label: T("mapModals.name") });
						const current = this.mapData?.layers.find((l) => l.id === layerId);
						if (name?.trim() && current) {
							current.name = name.trim();
							this.persist();
							this.renderAll();
						}
					}),
			);
		}
		m.addItem((i) =>
			i
				.setTitle(layer.visible ? T("mapView.hideLayer") : T("mapView.showLayer"))
				.setIcon(layer.visible ? "eye-off" : "eye")
				.onClick(() => {
					layer.visible = !layer.visible;
					this.persist();
					this.renderAll();
				}),
		);
		m.addItem((i) =>
			i
				.setTitle(T("mapView.showOnlyThisLayer"))
				.setIcon("focus")
				.onClick(() => {
					for (const l of data.layers) l.visible = l.id === layerId;
					this.persist();
					this.renderAll();
				}),
		);
		m.addItem((i) =>
			i
				.setTitle(T("mapView.showAll"))
				.setIcon("layers")
				.onClick(() => {
					for (const l of data.layers) l.visible = true;
					this.persist();
					this.renderAll();
				}),
		);
		if (this.editing) {
			m.addSeparator();
			m.addItem((i) =>
				i
					.setTitle(T("mapView.deleteLayer"))
					.setWarning(true)
					.setIcon("trash-2")
					.onClick(() => {
						// Lo que contiene se queda en el mapa, sin capa; se deshace, así que solo pregunta si los jugadores fueran a
						// ver algo (P9; 1.12, M2).
						void this.changeLayers(T("mapView.deleteLayer"), T("mapView.delete"), (d) => {
							for (const x of [...d.pins, ...d.routes, ...d.zones]) if (x.layerId === layerId) x.layerId = null;
							d.layers = d.layers.filter((l) => l.id !== layerId);
							if (d !== this.mapData) return;
							this.forgetFold(layerKey(layerId));
							if (this.currentLayerId === layerId) this.currentLayerId = null;
						});
					}),
			);
		}
		showMenu(m, evt);
	}

	private forgetFold(key: string): void {
		const folded = this.plugin.settings.collapsedMapSections;
		const i = folded.indexOf(key);
		if (i < 0) return;
		folded.splice(i, 1);
		void this.plugin.saveSettings();
	}

	private openProps(): void {
		if (!this.mapData || !this.editing) return;
		const before = mapProps(this.mapData);
		new MapPropsModal(
			this.app,
			this.mapData,
			(p) => {
				const data = this.dialogTarget([]);
				if (!data) return;
				// Solo lo que se cambió: lo demás pudo cambiar desde fuera con el diálogo abierto.
				if (p.image !== before.image && p.image !== data.image) {
					data.image = p.image;
					data.width = 0;
					data.height = 0;
					this.needsFit = true;
				}
				// Otra unidad: las distancias y áreas escritas a mano se convierten (conservan su tamaño
				// real). La escala también, salvo si se escribió: entonces está en la unidad nueva.
				if (p.unit !== before.unit && p.unit !== data.unit) {
					this.clearMeasure();
					convertMapUnit(data, p.unit);
				}
				if (p.scaleTyped) data.scale = p.scale;
				// Niebla: al activarla por primera vez, el mapa entero empieza cubierto (sin trazos); al
				// activarla (desde apagada), todas las zonas quedan con su casilla «Niebla» marcada.
				const fogOn = p.fogEnabled !== before.fogEnabled ? p.fogEnabled : data.fog?.enabled === true;
				const fogColor = p.fogColor !== before.fogColor ? p.fogColor : (data.fog?.color ?? DEFAULT_FOG_COLOR);
				if (fogOn && !data.fog?.enabled) this.enableFog();
				// El color se guarda aunque la niebla esté apagada (también en un mapa que nunca la tuvo).
				if (data.fog || fogColor !== DEFAULT_FOG_COLOR) data.fog = { enabled: fogOn, color: fogColor, strokes: data.fog?.strokes ?? [] };
				this.persistDialog();
				void this.refresh();
			},
			() => this.setMode("calibrate"),
		).open();
	}
}
