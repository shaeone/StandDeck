// Punto de entrada del renderer: estado de la aplicación y coordinación de
// carga de AIP, importación GRPlugin, mapa, lista y registro.
import 'leaflet/dist/leaflet.css';
import '@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css';
import './styles.css';
import type {
  Aeropuerto,
  AvisoParseo,
  Configuracion,
  DatosAeropuerto,
  EntradaHistorial,
  EstrategiaFusion,
  MovimientoHistorial,
  RestriccionSchengen,
  ResultadoCargaAip,
  RevisionAip,
  Salida,
  SeleccionRevisionAip,
  Stand,
} from '../shared/types';
import {
  CATEGORIAS_WTC,
  ETIQUETA_MOTOR,
  ETIQUETA_SALIDA,
  ETIQUETA_USO,
  ETIQUETA_WTC,
  PRIORIDAD_MAXIMA,
  PRIORIDAD_MINIMA,
  RESTRICCIONES_SCHENGEN,
  SALIDAS,
  TIPOS_MOTOR,
  USOS,
  crearStandNuevo,
} from '../shared/defaults';
import type { AircraftDatabase } from '../shared/aircraft-db';
import { FILTROS_VACIOS, filtrarStands, type Filtros } from '../shared/filtros';
import { tieneCoordenadas } from '../shared/coords';
import { buscarAeropuerto } from '../shared/aeropuertos';
import {
  CAPAS_OSM,
  definicionCapaOsm,
  limitesDeStands,
  normalizarCapasOsm,
  type CapaOsmId,
  type ElementoOsmCapa,
} from '../shared/capas-osm';
import { validarStand } from '../shared/edicion';
import { designadoresIncompatibles } from '../shared/grplugin';
import {
  restaurarOriginalesEnStands,
  tieneOriginal,
  type FuenteOriginal,
} from '../shared/originales';
import { analizarSalud, type ProblemaSalud } from '../shared/salud';
import { corregirBloqueosNoReciprocos } from '../shared/bloqueos-reciprocos';
import {
  crearLeyendaTema,
  ETIQUETA_TEMA_MAPA,
  resolverTemaMapa,
  type SeleccionTemaMapa,
  type TemaMapa,
} from '../shared/tema-mapa';
import {
  crearGruposMapa,
  idsDeStandsConValores,
  NOMBRE_CAMPO_GRUPO,
  type CampoGrupo,
  type GrupoMapa,
} from '../shared/grupos-indicativos';
import {
  aplicarEdicionMasiva,
  CAMPOS_EDICION_MASIVA,
  type CambiosMasivos,
} from '../shared/edicion-masiva';
import {
  ETIQUETA_TIPO_MAPA,
  MapaStands,
  type CambiosGeometria,
  type TipoMapa,
} from './map';
import { ListaStands, esCampoOrden, type CampoOrden, type Orden } from './list';
import { Registro } from './log';
import { Toasts } from './toast';
import {
  DialogoAeropuerto,
  DialogoAipArchivo,
  DialogoConfirmacion,
  DialogoGrPlugin,
  DialogoUrl,
} from './modales';
import { DialogoRevision } from './revision';
import { DialogoExportarVarios } from './exportar-varios';
import { DialogoComprobacionAip } from './comprobacion-aip';
import { EditorStand } from './editor';
import { DialogoEdicionMasiva } from './masiva';
import { PopupActualizacionAircraftDb } from './aircraft-db-update-popup';
import { BarraAeronaves } from './barra-aeronaves';
import { DialogoConsultaAeronaves } from './consulta-aeronaves';
import {
  DialogoHistorial,
  DialogoRestaurarOriginales,
  DialogoSalud,
} from './paneles';
import { opcionesDeLetras, opcionesDePrioridad, type OpcionCirculo } from './campos-opciones';
import { escaparHtml, mensajeDeError } from './util';

const MAX_AVISOS_EN_PANEL = 60;
const ANCHO_PANEL_DEFECTO = 540;
const ANCHO_PANEL_MIN = 340;
const ANCHO_MAPA_MIN = 320;
const ANCHO_DIVISOR_PANELES = 6;
const CLAVE_ANCHO_PANEL = 'standdeck.panel-lista-ancho';
const CLAVE_TIPO_MAPA = 'standdeck.tipo-mapa';

const ETIQUETA_ESTRATEGIA: Record<EstrategiaFusion, string> = {
  fusionar: 'fusionar',
  reemplazar: 'reemplazar',
  'solo-nuevos': 'solo añadir nuevos',
};

const ETIQUETA_FILTRO_SCHENGEN: Record<RestriccionSchengen, string> = {
  cualquiera: 'Cualquiera',
  schengen: 'Schengen',
  'non-schengen': 'No Schengen',
};

function generarIdStand(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `stand-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Filtro de letras marcables: cada círculo es una casilla de USE, WTC o ENGINE TYPE.
function htmlFiltroLetras(opciones: readonly OpcionCirculo[]): string {
  return opciones
    .map(
      (opcion) =>
        `<label class="filtro-letra" title="${escaparHtml(opcion.titulo)}"><input type="checkbox" value="${escaparHtml(opcion.valor)}" aria-label="${escaparHtml(opcion.titulo)}" /><span class="filtro-letra__circulo">${escaparHtml(opcion.texto)}</span></label>`,
    )
    .join('');
}

interface Estado {
  aeropuerto: string;
  cargando: boolean;
  stands: Stand[];
  hayDatos: boolean;
  seleccionadoId: string | null;
  seleccionados: Set<string>;
  anclaSeleccion: string | null;
  modoMasivo: boolean;
  filtros: Filtros;
  orden: Orden;
  temaMapa: SeleccionTemaMapa;
  urlsAip: string[];
  historial: EntradaHistorial[];
  movimientos: MovimientoHistorial[];
  modoGeometriaId: string | null;
  modoPosicionId: string | null;
}

const ORDEN_INICIAL: Orden = { campo: 'designador', direccion: 'asc' };

function obtenerElemento<T extends HTMLElement>(selector: string): T {
  const elemento = document.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

function valorOrden(stand: Stand, campo: CampoOrden): string {
  switch (campo) {
    case 'designador':
      return stand.designador;
    case 'rampa':
      return stand.rampa;
    case 'maxAcft':
      return stand.maxAcft;
    case 'salida':
      return ETIQUETA_SALIDA[stand.salida];
    case 'use':
      return stand.use;
    case 'prioridad':
      return String(stand.priority);
    case 'incompatibilidades':
      return designadoresIncompatibles(stand).join(', ');
  }
}

function ordenarStands(stands: readonly Stand[], orden: Orden): Stand[] {
  const factor = orden.direccion === 'asc' ? 1 : -1;
  return [...stands].sort((a, b) => {
    const comparacion =
      orden.campo === 'prioridad'
        ? a.priority - b.priority
        : valorOrden(a, orden.campo).localeCompare(valorOrden(b, orden.campo), 'es', {
            numeric: true,
            sensitivity: 'base',
          });
    if (comparacion !== 0) return comparacion * factor;
    const desempate = a.designador.localeCompare(b.designador, 'es', { numeric: true });
    return desempate !== 0 ? desempate * factor : a.id.localeCompare(b.id);
  });
}

// Campos que han cambiado entre dos versiones de un stand (para el registro).
function camposCambiados(anterior: Stand, nuevo: Stand): string[] {
  const omitir = new Set<string>(['id', 'icao', 'origen', 'aipOriginal', 'grpluginOriginal']);
  const cambios: string[] = [];
  for (const clave of Object.keys(nuevo) as Array<keyof Stand>) {
    if (omitir.has(String(clave))) continue;
    if (JSON.stringify(anterior[clave] ?? null) !== JSON.stringify(nuevo[clave] ?? null)) {
      cambios.push(String(clave));
    }
  }
  return cambios;
}

function valoresUnicos(stands: readonly Stand[], obtener: (stand: Stand) => string): string[] {
  const valores = new Set<string>();
  for (const stand of stands) {
    const valor = obtener(stand);
    if (valor !== '') valores.add(valor);
  }
  return [...valores].sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }));
}

function rellenarSelect(select: HTMLSelectElement, opciones: ReadonlyArray<{ valor: string; texto: string }>): void {
  select.replaceChildren(
    ...opciones.map(({ valor, texto }) => {
      const opcion = document.createElement('option');
      opcion.value = valor;
      opcion.textContent = texto;
      return opcion;
    }),
  );
}

class Aplicacion {
  private readonly registro: Registro;
  private readonly toasts: Toasts;
  private readonly dialogoUrl: DialogoUrl;
  private readonly dialogoAipArchivo: DialogoAipArchivo;
  private readonly dialogoAeropuerto: DialogoAeropuerto;
  private readonly dialogoGrPlugin: DialogoGrPlugin;
  private readonly dialogoConfirmacion: DialogoConfirmacion;
  private readonly dialogoRevision: DialogoRevision;
  private readonly dialogoExportarVarios: DialogoExportarVarios;
  private readonly dialogoComprobacionAip: DialogoComprobacionAip;
  private readonly dialogoEditor: EditorStand;
  private readonly dialogoMasivo: DialogoEdicionMasiva;
  private readonly dialogoHistorial: DialogoHistorial;
  private readonly dialogoSalud: DialogoSalud;
  private readonly dialogoRestaurar: DialogoRestaurarOriginales;
  private readonly popupAircraftDb: PopupActualizacionAircraftDb;
  private readonly barraAeronaves: BarraAeronaves;
  private readonly dialogoConsultaAeronaves: DialogoConsultaAeronaves;
  private readonly selectorAeropuerto: HTMLSelectElement;
  private readonly botonAnadirAeropuerto: HTMLButtonElement;
  private readonly botonEditarNombreAeropuerto: HTMLButtonElement;
  private readonly insignia: HTMLElement;
  private readonly filtroRampa: HTMLSelectElement;
  private readonly filtroMaxAcft: HTMLSelectElement;
  private readonly filtroCodeMin: HTMLSelectElement;
  private readonly filtroCodeMax: HTMLSelectElement;
  private readonly filtroSalida: HTMLSelectElement;
  private readonly filtroSchengen: HTMLSelectElement;
  private readonly filtroWtc: HTMLDivElement;
  private readonly filtroUse: HTMLDivElement;
  private readonly filtroEnginetype: HTMLDivElement;
  private readonly filtroPrioridad: HTMLDivElement;
  private readonly filtroCallsign: HTMLInputElement;
  private readonly filtroNotAdep: HTMLInputElement;
  private readonly botonLimpiar: HTMLButtonElement;
  private readonly botonCentrar: HTMLButtonElement;
  private readonly botonCargarUrl: HTMLButtonElement;
  private readonly botonCargarArchivo: HTMLButtonElement;
  private readonly botonImportar: HTMLButtonElement;
  private readonly botonExportar: HTMLButtonElement;
  private readonly botonExportarVarios: HTMLButtonElement;
  private readonly botonComprobarAipTodos: HTMLButtonElement;
  private readonly versionApp: HTMLElement;
  private readonly botonAbrirCarpeta: HTMLButtonElement;
  private readonly botonResetear: HTMLButtonElement;
  private readonly botonEliminarAeropuerto: HTMLButtonElement;
  private readonly botonModoMasivo: HTMLButtonElement;
  private readonly botonEditarSeleccion: HTMLButtonElement;
  private readonly botonSeleccionarVisibles: HTMLButtonElement;
  private readonly botonAnadirStand: HTMLButtonElement;
  private readonly botonGeometria: HTMLButtonElement;
  private readonly botonRecargarAip: HTMLButtonElement;
  private readonly botonSalud: HTMLButtonElement;
  private readonly botonCorregirBloqueos: HTMLButtonElement;
  private readonly botonRestaurarOriginales: HTMLButtonElement;
  private readonly botonHistorial: HTMLButtonElement;
  private readonly botonDeshacer: HTMLButtonElement;
  private readonly textoCarpetaExportacion: HTMLElement;
  private readonly botonCambiarCarpetaExportacion: HTMLButtonElement;
  private readonly buscadorDesignador: HTMLInputElement;
  private readonly selectorTemaMapa: HTMLSelectElement;
  private readonly selectorTipoMapa: HTMLSelectElement;
  private readonly selectorCapasOsm: HTMLDetailsElement;
  private readonly capasOsmResumen: HTMLElement;
  private readonly capasOsmLista: HTMLElement;
  private readonly leyendaTitulo: HTMLElement;
  private readonly leyendaItems: HTMLElement;
  private readonly geometriaControles: HTMLElement;
  private readonly geometriaStand: HTMLElement;
  private readonly geometriaInfo: HTMLElement;
  private readonly geometriaRadio: HTMLInputElement;
  private readonly geometriaDibujar: HTMLButtonElement;
  private readonly geometriaCirculo: HTMLButtonElement;
  private readonly seleccionPosicionControles: HTMLElement;
  private readonly seleccionPosicionStand: HTMLElement;
  private readonly contenido: HTMLElement;
  private readonly panelLista: HTMLElement;
  private readonly divisorPaneles: HTMLElement;
  private readonly menuContextual: HTMLElement;
  private readonly mapa: MapaStands;
  private readonly lista: ListaStands;
  private anchoPanelLista = ANCHO_PANEL_DEFECTO;
  private tipoMapa: TipoMapa = 'osm';
  private capasOsm: CapaOsmId[] = [];
  private datosOsm: readonly ElementoOsmCapa[] = [];
  private datosOsmClave = '';
  private capaOsmCargando = '';
  private seleccionRevisionMapa: {
    alElegir: (lat: number, lon: number) => void;
    alCancelar: () => void;
  } | null = null;
  private tokenCapasOsm = 0;
  private arrastrandoDivisor = false;
  private ultimaListaVisible: Stand[] = [];
  private gruposMapa: GrupoMapa[] = [];
  private dbAeronaves: AircraftDatabase | null = null;
  private configuracion: Configuracion = {
    carpetaExportacion: null,
    carpetaGrPlugin: null,
    carpetaAip: null,
    capasOsm: [],
  };

  private estado: Estado = {
    aeropuerto: '',
    cargando: false,
    stands: [],
    hayDatos: false,
    seleccionadoId: null,
    seleccionados: new Set<string>(),
    anclaSeleccion: null,
    modoMasivo: false,
    filtros: { ...FILTROS_VACIOS },
    orden: { ...ORDEN_INICIAL },
    temaMapa: 'auto',
    urlsAip: [],
    historial: [],
    movimientos: [],
    modoGeometriaId: null,
    modoPosicionId: null,
  };

  constructor() {
    this.registro = new Registro(
      obtenerElemento('#registro'),
      obtenerElemento('#registro-cuerpo'),
      obtenerElemento('#registro-contador'),
      obtenerElemento<HTMLButtonElement>('#registro-toggle'),
    );
    this.toasts = new Toasts(obtenerElemento('#toasts'));
    this.menuContextual = obtenerElemento('#menu-contextual');
    document.addEventListener('pointerdown', (evento) => {
      if (this.menuContextual.hidden) return;
      if (evento.target instanceof Node && this.menuContextual.contains(evento.target)) return;
      this.cerrarMenuContextual();
    });
    document.addEventListener('keydown', (evento) => {
      if (evento.key === 'Escape') this.cerrarMenuContextual();
    });
    this.menuContextual.addEventListener('click', (evento) => {
      const boton =
        evento.target instanceof Element
          ? evento.target.closest<HTMLButtonElement>('button[data-accion]')
          : null;
      if (boton === null) return;
      this.cerrarMenuContextual();
      if (boton.dataset['accion'] === 'editar-seleccionados') this.abrirEdicionMasiva();
    });
    this.dialogoUrl = new DialogoUrl(
      obtenerElemento<HTMLDialogElement>('#dialogo-url'),
      (icao) => window.standdeck.obtenerUrlsAip(icao),
    );
    this.dialogoAipArchivo = new DialogoAipArchivo(
      obtenerElemento<HTMLDialogElement>('#dialogo-aip-archivo'),
    );
    this.dialogoAeropuerto = new DialogoAeropuerto(
      obtenerElemento<HTMLDialogElement>('#dialogo-aeropuerto'),
    );
    this.dialogoGrPlugin = new DialogoGrPlugin(obtenerElemento<HTMLDialogElement>('#dialogo-grplugin'));
    this.dialogoConfirmacion = new DialogoConfirmacion(obtenerElemento<HTMLDialogElement>('#dialogo-confirmar'));
    this.dialogoRevision = new DialogoRevision(obtenerElemento<HTMLDialogElement>('#dialogo-revision'));
    this.dialogoExportarVarios = new DialogoExportarVarios(
      obtenerElemento<HTMLDialogElement>('#dialogo-exportar-varios'),
    );
    this.dialogoComprobacionAip = new DialogoComprobacionAip(
      obtenerElemento<HTMLDialogElement>('#dialogo-comprobacion-aip'),
    );
    this.dialogoEditor = new EditorStand(obtenerElemento<HTMLDialogElement>('#dialogo-editar'));
    this.dialogoMasivo = new DialogoEdicionMasiva(obtenerElemento<HTMLDialogElement>('#dialogo-masivo'));
    this.dialogoHistorial = new DialogoHistorial(obtenerElemento<HTMLDialogElement>('#dialogo-historial'));
    this.dialogoSalud = new DialogoSalud(obtenerElemento<HTMLDialogElement>('#dialogo-salud'));
    this.dialogoRestaurar = new DialogoRestaurarOriginales(
      obtenerElemento<HTMLDialogElement>('#dialogo-restaurar'),
    );
    this.popupAircraftDb = new PopupActualizacionAircraftDb(
      obtenerElemento<HTMLDialogElement>('#dialogo-aircraft-db'),
      (mensaje, tipo) => this.toasts.mostrar(mensaje, tipo),
    );
    this.barraAeronaves = new BarraAeronaves(
      obtenerElemento('#aircraft-db-estado-texto'),
      obtenerElemento('#aircraft-db-estado-insignia'),
      obtenerElemento<HTMLButtonElement>('#boton-actualizar-aircraft-db'),
      obtenerElemento('#aircraft-db-boton-spinner'),
      obtenerElemento('#aircraft-db-boton-texto'),
      {
        notificar: (mensaje, tipo) => this.toasts.mostrar(mensaje, tipo),
        registrar: (mensaje, nivel) => {
          if (nivel === 'error') this.registro.error(mensaje);
          else if (nivel === 'aviso') this.registro.aviso(mensaje);
          else this.registro.info(mensaje);
        },
      },
    );
    this.dialogoConsultaAeronaves = new DialogoConsultaAeronaves(
      obtenerElemento<HTMLDialogElement>('#dialogo-consulta-aeronaves'),
      obtenerElemento<HTMLDialogElement>('#dialogo-editar-aeronave'),
      obtenerElemento<HTMLDialogElement>('#dialogo-revisar-aeronave'),
      {
        notificar: (mensaje, tipo) => this.toasts.mostrar(mensaje, tipo),
        registrar: (mensaje, nivel) => {
          if (nivel === 'error') this.registro.error(mensaje);
          else if (nivel === 'aviso') this.registro.aviso(mensaje);
          else this.registro.info(mensaje);
        },
        confirmar: (opciones) => this.dialogoConfirmacion.abrir(opciones),
        alCambiar: () => void this.barraAeronaves.refrescar(),
      },
    );

    this.selectorAeropuerto = obtenerElemento<HTMLSelectElement>('#selector-aeropuerto');
    this.botonAnadirAeropuerto = obtenerElemento<HTMLButtonElement>('#boton-anadir-aeropuerto');
    this.botonEditarNombreAeropuerto = obtenerElemento<HTMLButtonElement>('#boton-editar-nombre-aeropuerto');
    this.insignia = obtenerElemento('#insignia-estado');
    this.filtroRampa = obtenerElemento<HTMLSelectElement>('#filtro-rampa');
    this.filtroMaxAcft = obtenerElemento<HTMLSelectElement>('#filtro-maxacft');
    this.filtroCodeMin = obtenerElemento<HTMLSelectElement>('#filtro-code-min');
    this.filtroCodeMax = obtenerElemento<HTMLSelectElement>('#filtro-code-max');
    this.filtroSalida = obtenerElemento<HTMLSelectElement>('#filtro-salida');
    this.filtroSchengen = obtenerElemento<HTMLSelectElement>('#filtro-schengen');
    this.filtroWtc = obtenerElemento<HTMLDivElement>('#filtro-wtc');
    this.filtroUse = obtenerElemento<HTMLDivElement>('#filtro-use');
    this.filtroEnginetype = obtenerElemento<HTMLDivElement>('#filtro-enginetype');
    this.filtroPrioridad = obtenerElemento<HTMLDivElement>('#filtro-prioridad');
    this.filtroCallsign = obtenerElemento<HTMLInputElement>('#filtro-callsign');
    this.filtroNotAdep = obtenerElemento<HTMLInputElement>('#filtro-notadep');
    this.botonLimpiar = obtenerElemento<HTMLButtonElement>('#filtro-limpiar');
    this.botonCentrar = obtenerElemento<HTMLButtonElement>('#boton-centrar');
    this.botonCargarUrl = obtenerElemento<HTMLButtonElement>('#boton-cargar-aip-url');
    this.botonCargarArchivo = obtenerElemento<HTMLButtonElement>('#boton-cargar-aip-archivo');
    this.botonImportar = obtenerElemento<HTMLButtonElement>('#boton-importar-grplugin');
    this.botonExportar = obtenerElemento<HTMLButtonElement>('#boton-exportar-grplugin');
    this.botonExportarVarios = obtenerElemento<HTMLButtonElement>('#boton-exportar-varios');
    this.botonComprobarAipTodos = obtenerElemento<HTMLButtonElement>('#boton-comprobar-aip-todos');
    this.versionApp = obtenerElemento('#version-app');
    this.versionApp.textContent = `v${__VERSION_APP__}`;
    this.versionApp.title = `Versión de la aplicación: ${__VERSION_APP__}`;
    this.botonAbrirCarpeta = obtenerElemento<HTMLButtonElement>('#boton-abrir-carpeta');
    this.botonResetear = obtenerElemento<HTMLButtonElement>('#boton-resetear');
    this.botonEliminarAeropuerto = obtenerElemento<HTMLButtonElement>('#boton-eliminar-aeropuerto');
    this.botonModoMasivo = obtenerElemento<HTMLButtonElement>('#boton-modo-masivo');
    this.botonEditarSeleccion = obtenerElemento<HTMLButtonElement>('#boton-editar-seleccion');
    this.botonSeleccionarVisibles = obtenerElemento<HTMLButtonElement>('#boton-seleccionar-visibles');
    this.botonAnadirStand = obtenerElemento<HTMLButtonElement>('#boton-anadir-stand');
    this.botonGeometria = obtenerElemento<HTMLButtonElement>('#boton-geometria');
    this.botonRecargarAip = obtenerElemento<HTMLButtonElement>('#boton-recargar-aip');
    this.botonSalud = obtenerElemento<HTMLButtonElement>('#boton-salud');
    this.botonCorregirBloqueos = obtenerElemento<HTMLButtonElement>('#boton-corregir-bloqueos');
    this.botonRestaurarOriginales = obtenerElemento<HTMLButtonElement>('#boton-restaurar-originales');
    this.botonHistorial = obtenerElemento<HTMLButtonElement>('#boton-historial');
    this.botonDeshacer = obtenerElemento<HTMLButtonElement>('#boton-deshacer');
    this.textoCarpetaExportacion = obtenerElemento('#export-carpeta-texto');
    this.botonCambiarCarpetaExportacion = obtenerElemento<HTMLButtonElement>(
      '#boton-cambiar-carpeta-exportacion',
    );
    this.buscadorDesignador = obtenerElemento<HTMLInputElement>('#buscador-designador');
    this.selectorTemaMapa = obtenerElemento<HTMLSelectElement>('#selector-tema-mapa');
    this.selectorTipoMapa = obtenerElemento<HTMLSelectElement>('#selector-tipo-mapa');
    this.selectorCapasOsm = obtenerElemento<HTMLDetailsElement>('#selector-capas-osm');
    this.capasOsmResumen = obtenerElemento('#capas-osm-resumen');
    this.capasOsmLista = obtenerElemento('#capas-osm-lista');
    this.leyendaTitulo = obtenerElemento('#leyenda-titulo');
    this.leyendaItems = obtenerElemento('#leyenda-items');
    this.geometriaControles = obtenerElemento('#geometria-controles');
    this.geometriaStand = obtenerElemento('#geometria-stand');
    this.geometriaInfo = obtenerElemento('#geometria-info');
    this.geometriaRadio = obtenerElemento<HTMLInputElement>('#geometria-radio');
    this.geometriaDibujar = obtenerElemento<HTMLButtonElement>('#geometria-dibujar');
    this.geometriaCirculo = obtenerElemento<HTMLButtonElement>('#geometria-circulo');
    this.seleccionPosicionControles = obtenerElemento('#seleccion-posicion-controles');
    this.seleccionPosicionStand = obtenerElemento('#seleccion-posicion-stand');
    this.contenido = obtenerElemento<HTMLElement>('.contenido');
    this.panelLista = obtenerElemento<HTMLElement>('.panel-lista');
    this.divisorPaneles = obtenerElemento<HTMLElement>('#divisor-paneles');

    this.lista = new ListaStands(
      {
        cuerpo: obtenerElemento<HTMLTableSectionElement>('#lista-cuerpo'),
        tabla: obtenerElemento<HTMLTableElement>('#lista-tabla'),
        contador: obtenerElemento('#lista-contador'),
        vacia: obtenerElemento('#lista-vacia'),
        cabeceras: document.querySelectorAll<HTMLTableCellElement>('#lista-tabla th[data-campo]'),
      },
      {
        onSeleccion: (id, ctrlOMeta, shift) => this.seleccionar(id, 'lista', ctrlOMeta, shift),
        onOrdenar: (campo) => this.ordenarPor(campo),
        onSeleccionarEnMapa: (id) => this.elegirPosicionEnMapa(id),
        onAlternarActivo: (id) => void this.alternarActivoStand(id),
        onEditar: (id) => this.editarStand(id),
        onEliminar: (id) => void this.eliminarStand(id),
        onContextMenu: (id, evento) => this.abrirContextoStand(id, 'lista', evento),
      },
    );

    this.mapa = new MapaStands(obtenerElemento('#mapa'), {
      onSeleccion: (id, ctrlOMeta, shift) => this.seleccionar(id, 'mapa', ctrlOMeta, shift),
      onEditar: (id) => this.editarStand(id),
      onEliminar: (id) => void this.eliminarStand(id),
      onContextMenu: (id, evento) => this.abrirContextoStand(id, 'mapa', evento),
      onSeleccionRectangulo: (ids) => this.seleccionarRectangulo(ids),
      onEditarGeometria: (id) => this.editarGeometriaDesdeMapa(id),
      onEditarGrupo: (campo, valores) => this.abrirEdicionMasivaGrupo(campo, valores),
    });

    this.tipoMapa = this.leerTipoMapaGuardado();
    this.mapa.setTipoMapa(this.tipoMapa);
    this.inicializarDivisorPaneles();
    this.conectarEventos();
    this.rellenarFiltrosFijos();
    this.rellenarSelectorTemaMapa();
    this.rellenarSelectorTipoMapa();
    this.rellenarSelectorCapasOsm();
    this.actualizarVisibilidadCapasOsm();
    this.actualizarInsignia();
    this.actualizarBotonModoMasivo();
    this.actualizarBotonesEstado();
    this.actualizarBarraConfiguracion();
  }

  async iniciar(): Promise<void> {
    this.registro.info(`Iniciando aplicación (v${__VERSION_APP__}).`);
    if (window.standdeck === undefined) {
      const mensaje = 'API de Electron no disponible. Arranca la app con "npm start".';
      this.registro.error(mensaje);
      this.mostrarErrorLista(mensaje);
      this.marcarCargando(false);
      return;
    }

    // Aviso de nueva versión de la base de datos de aeronaves: lo envía el
    // proceso principal cuando termina la comprobación de la FAA al arrancar.
    window.standdeck.aircraftDb.onUpdateAvailable((aviso) => {
      this.popupAircraftDb.mostrar(aviso.versionRemota, aviso.versionLocal);
    });
    window.standdeck.aircraftDb.onEstado((estado) => {
      this.barraAeronaves.recibirEstado(estado);
      void this.recargarBaseAeronaves();
    });
    void this.barraAeronaves.iniciar().catch(() => undefined);
    try {
      this.dbAeronaves = await window.standdeck.aircraftDb.get();
    } catch {
      this.dbAeronaves = null;
    }

    // Los controles se bloquean sin tocar estado.cargando: cargarAeropuerto()
    // comprueba ese indicador y debe poder ejecutarse.
    this.habilitarControles(false);
    try {
      this.configuracion = await window.standdeck.obtenerConfiguracion();
    } catch (error) {
      this.registro.aviso(`No se pudo leer la configuración: ${mensajeDeError(error)}`);
    }
    this.capasOsm = normalizarCapasOsm(this.configuracion.capasOsm);
    this.actualizarSelectorCapasOsm();
    this.mapa.setCapasOsm(this.capasOsm);
    this.actualizarBarraConfiguracion();
    try {
      const aeropuertos = await window.standdeck.obtenerAeropuertos();
      this.rellenarSelectorAeropuertos(aeropuertos);
      if (this.selectorAeropuerto.value !== '') {
        await this.cargarAeropuerto(this.selectorAeropuerto.value);
      } else {
        this.aplicarStands('', []);
        this.registro.info(
          'No hay aeropuertos guardados. Añade uno con «Añadir aeropuerto…», carga un AIP o importa un GRPlugin.',
        );
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo iniciar la aplicación: ${mensaje}`);
      this.mostrarErrorLista(`No se pudo iniciar la aplicación: ${mensaje}`);
    } finally {
      this.marcarCargando(false);
    }
  }

  // Recarga la base de aeronaves y recalcula la salud si ya hay datos.
  private async recargarBaseAeronaves(): Promise<void> {
    try {
      this.dbAeronaves = await window.standdeck.aircraftDb.get();
    } catch {
      return;
    }
    if (this.estado.hayDatos) this.renderizar();
  }

  private marcarCargando(cargando: boolean): void {
    this.estado.cargando = cargando;
    document.body.dataset['cargando'] = String(cargando);
    this.habilitarControles(!cargando);
  }

  private habilitarControles(habilitado: boolean): void {
    this.selectorAeropuerto.disabled = !habilitado || this.selectorAeropuerto.options.length <= 1;
    this.botonAnadirAeropuerto.disabled = !habilitado;
    this.botonEditarNombreAeropuerto.disabled = !habilitado || this.estado.aeropuerto === '';
    this.botonCargarUrl.disabled = !habilitado;
    this.botonCargarArchivo.disabled = !habilitado;
    this.botonImportar.disabled = !habilitado;
    this.botonExportar.disabled = !habilitado || !this.estado.hayDatos;
    this.botonExportarVarios.disabled = !habilitado;
    this.botonComprobarAipTodos.disabled = !habilitado;
    this.botonAbrirCarpeta.disabled = !habilitado;
    this.botonCambiarCarpetaExportacion.disabled = !habilitado;
    this.botonResetear.disabled = !habilitado || !this.estado.hayDatos;
    this.botonEliminarAeropuerto.disabled = !habilitado || this.estado.aeropuerto === '';
    this.botonModoMasivo.disabled = !habilitado || !this.estado.hayDatos;
    this.actualizarBotonesEstado(habilitado);
  }

  private conectarEventos(): void {
    this.selectorAeropuerto.addEventListener('change', () => {
      void this.cargarAeropuerto(this.selectorAeropuerto.value);
    });
    // La rueda del ratón no debe cambiar de aeropuerto por accidente: cada cambio recarga.
    this.selectorAeropuerto.addEventListener('wheel', (evento) => evento.preventDefault(), { passive: false });
    this.botonAnadirAeropuerto.addEventListener('click', () => {
      void this.abrirAnadirAeropuerto();
    });
    this.botonEditarNombreAeropuerto.addEventListener('click', () => {
      void this.abrirEditarAeropuerto();
    });
    this.filtroRampa.addEventListener('change', () => {
      this.actualizarFiltros({ rampa: this.filtroRampa.value });
    });
    this.filtroMaxAcft.addEventListener('change', () => {
      this.actualizarFiltros({ maxAcft: this.filtroMaxAcft.value });
    });
    this.filtroCodeMin.addEventListener('change', () => {
      this.actualizarFiltros({ codeMin: this.filtroCodeMin.value });
    });
    this.filtroCodeMax.addEventListener('change', () => {
      this.actualizarFiltros({ codeMax: this.filtroCodeMax.value });
    });
    this.filtroSalida.addEventListener('change', () => {
      const valor = this.filtroSalida.value;
      const salida: '' | Salida = SALIDAS.find((candidata) => candidata === valor) ?? '';
      this.actualizarFiltros({ salida });
    });
    this.filtroSchengen.addEventListener('change', () => {
      const valor = this.filtroSchengen.value;
      const schengen: '' | RestriccionSchengen =
        RESTRICCIONES_SCHENGEN.find((candidata) => candidata === valor) ?? '';
      this.actualizarFiltros({ schengen });
    });
    this.filtroWtc.addEventListener('change', () => {
      this.actualizarFiltros({ wtc: this.leerLetrasFiltro(this.filtroWtc, CATEGORIAS_WTC) });
    });
    this.filtroUse.addEventListener('change', () => {
      this.actualizarFiltros({ use: this.leerLetrasFiltro(this.filtroUse, USOS) });
    });
    this.filtroEnginetype.addEventListener('change', () => {
      this.actualizarFiltros({
        engineType: this.leerLetrasFiltro(this.filtroEnginetype, TIPOS_MOTOR),
      });
    });
    // Prioridad: un solo círculo marcado a la vez; volver a pulsarlo lo quita.
    this.filtroPrioridad.addEventListener('change', (evento) => {
      const objetivo = evento.target;
      if (!(objetivo instanceof HTMLInputElement)) return;
      if (objetivo.checked) {
        for (const casilla of this.filtroPrioridad.querySelectorAll<HTMLInputElement>(
          'input[type=checkbox]',
        )) {
          if (casilla !== objetivo) casilla.checked = false;
        }
      }
      const marcada = this.filtroPrioridad.querySelector<HTMLInputElement>(
        'input[type=checkbox]:checked',
      );
      const valor = marcada?.value ?? '';
      if (valor === '') {
        this.actualizarFiltros({ prioridad: '' });
        return;
      }
      const numero = Number(valor);
      const valida =
        Number.isInteger(numero) && numero >= PRIORIDAD_MINIMA && numero <= PRIORIDAD_MAXIMA;
      this.actualizarFiltros({ prioridad: valida ? numero : '' });
    });
    this.filtroCallsign.addEventListener('input', () => {
      this.actualizarFiltros({ callsign: this.filtroCallsign.value });
    });
    this.filtroNotAdep.addEventListener('input', () => {
      this.actualizarFiltros({ notAdep: this.filtroNotAdep.value });
    });
    this.selectorTemaMapa.addEventListener('change', () => {
      const valor = this.selectorTemaMapa.value;
      const seleccion: SeleccionTemaMapa =
        valor in ETIQUETA_TEMA_MAPA ? (valor as SeleccionTemaMapa) : 'auto';
      this.estado.temaMapa = seleccion;
      const campo = this.campoGrupoDeSeleccion(seleccion);
      if (campo !== null) {
        const nombre = NOMBRE_CAMPO_GRUPO[campo];
        this.registro.info(
          campo === 'callsign'
            ? 'Mapa agrupado por indicativos comunes (CALLSIGN).'
            : `Mapa agrupado por ${nombre} comunes.`,
        );
      }
      this.renderizar();
    });
    this.selectorTipoMapa.addEventListener('change', () => {
      const valor = this.selectorTipoMapa.value;
      const tipo: TipoMapa = valor in ETIQUETA_TIPO_MAPA ? (valor as TipoMapa) : 'osm';
      if (tipo === this.tipoMapa) return;
      this.tipoMapa = tipo;
      this.mapa.setTipoMapa(tipo);
      this.actualizarVisibilidadCapasOsm();
      this.guardarTipoMapa();
      if (tipo === 'osm') void this.sincronizarCapasOsm();
    });
    window.addEventListener('beforeunload', () => this.guardarTipoMapa());
    this.buscadorDesignador.addEventListener('input', () => {
      this.actualizarFiltros({ designador: this.buscadorDesignador.value });
    });
    // Enter selecciona y centra el primer stand visible con el filtro actual.
    this.buscadorDesignador.addEventListener('keydown', (evento) => {
      if (evento.key !== 'Enter') return;
      evento.preventDefault();
      const primero = this.ultimaListaVisible[0];
      if (primero === undefined) return;
      this.estado.seleccionados = new Set([primero.id]);
      this.estado.seleccionadoId = primero.id;
      this.estado.anclaSeleccion = primero.id;
      this.renderizar();
      this.mapa.centrarEn(primero.id);
    });
    this.botonLimpiar.addEventListener('click', () => this.limpiarFiltros());
    this.botonCentrar.addEventListener('click', () => this.mapa.ajustarVista());

    this.botonCargarUrl.addEventListener('click', () => {
      if (this.estado.cargando) return;
      this.dialogoUrl.abrir(
        this.estado.aeropuerto,
        (icao, urls) => {
          void this.cargarAip(icao, () => window.standdeck.cargarAipUrl(icao, urls));
        },
        this.estado.urlsAip,
      );
    });
    this.botonRecargarAip.addEventListener('click', () => {
      if (this.estado.cargando || this.estado.urlsAip.length === 0) return;
      const icao = this.estado.aeropuerto;
      const urls = [...this.estado.urlsAip];
      void this.cargarAip(icao, () => window.standdeck.cargarAipUrl(icao, urls));
    });
    this.botonCargarArchivo.addEventListener('click', () => {
      if (this.estado.cargando) return;
      this.dialogoAipArchivo.abrir(this.estado.aeropuerto, (icao) => {
        void this.cargarAip(icao, () => window.standdeck.cargarAipArchivo(icao));
      });
    });
    this.botonSalud.addEventListener('click', () => this.abrirSalud());
    this.botonCorregirBloqueos.addEventListener('click', () => this.solicitarCorregirBloqueos());
    this.botonRestaurarOriginales.addEventListener('click', () => this.abrirRestaurarOriginales());
    this.botonHistorial.addEventListener('click', () => void this.abrirHistorial());
    this.botonDeshacer.addEventListener('click', () => void this.deshacerUltimoCambio());
    this.botonSeleccionarVisibles.addEventListener('click', () => this.seleccionarVisibles());
    this.botonAnadirStand.addEventListener('click', () => this.anadirStand());
    this.botonGeometria.addEventListener('click', () => {
      if (this.estado.modoGeometriaId !== null) this.salirModoGeometria();
      else this.iniciarModoGeometria();
    });
    this.geometriaRadio.addEventListener('change', () => {
      const valor = Number(this.geometriaRadio.value.trim().replace(',', '.'));
      if (Number.isFinite(valor)) this.mapa.establecerRadio(valor);
    });
    this.geometriaDibujar.addEventListener('click', () => {
      this.mapa.dibujarPoligono();
      this.registro.info('Dibuja un polígono COORD en el mapa. Haz doble clic o pulsa el primer vértice para cerrarlo.');
    });
    this.geometriaCirculo.addEventListener('click', () => this.mapa.usarCirculo());
    obtenerElemento('#geometria-cancelar').addEventListener('click', () => this.salirModoGeometria());
    obtenerElemento('#geometria-aplicar').addEventListener('click', () => void this.aplicarGeometria());
    obtenerElemento('#seleccion-posicion-cancelar').addEventListener('click', () =>
      this.cancelarSeleccionPosicion(),
    );
    document.addEventListener('keydown', (evento) => {
      if (
        evento.key !== 'Escape' ||
        (this.estado.modoPosicionId === null && this.seleccionRevisionMapa === null)
      ) {
        return;
      }
      evento.preventDefault();
      this.cancelarSeleccionPosicion();
    });
    this.botonImportar.addEventListener('click', () => {
      void this.importarGrPlugin();
    });
    this.botonExportar.addEventListener('click', () => {
      void this.exportarGrPlugin();
    });
    this.botonExportarVarios.addEventListener('click', () => {
      void this.abrirExportarVarios();
    });
    this.botonComprobarAipTodos.addEventListener('click', () => {
      void this.comprobarAipTodos();
    });
    this.botonAbrirCarpeta.addEventListener('click', () => {
      void this.abrirCarpetaDatos();
    });
    obtenerElemento<HTMLButtonElement>('#boton-consultar-aircraft-db').addEventListener('click', () => {
      void this.dialogoConsultaAeronaves.abrir();
    });
    this.botonCambiarCarpetaExportacion.addEventListener('click', () => {
      void this.cambiarCarpetaExportacion();
    });
    this.botonResetear.addEventListener('click', () => this.resetearAeropuerto());
    this.botonEliminarAeropuerto.addEventListener('click', () => this.eliminarAeropuerto());
    this.botonModoMasivo.addEventListener('click', () => this.alternarModoMasivo());
    this.botonEditarSeleccion.addEventListener('click', () => this.abrirEdicionMasiva());
    // Clic en un grupo de indicativos de la leyenda: selecciona sus stands y abre la edición masiva.
    this.leyendaItems.addEventListener('click', (evento) => {
      const objetivo =
        evento.target instanceof Element
          ? evento.target.closest<HTMLButtonElement>('button[data-grupo-indicativos]')
          : null;
      if (objetivo === null) return;
      const indice = Number(objetivo.dataset['grupoIndicativos']);
      const grupo = Number.isInteger(indice) ? this.gruposMapa[indice] : undefined;
      if (grupo === undefined) return;
      this.abrirEdicionMasivaGrupo(grupo.campo, grupo.valores);
    });

    // Ctrl/Cmd+F lleva el foco al buscador rápido de designador.
    document.addEventListener('keydown', (evento) => {
      if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'f') {
        if (document.querySelector('dialog[open]') !== null) return;
        evento.preventDefault();
        this.buscadorDesignador.focus();
        this.buscadorDesignador.select();
      }
    });

    // Ctrl/Cmd+Z fuera de los diálogos deshace el último cambio guardado.
    document.addEventListener('keydown', (evento) => {
      if (!(evento.ctrlKey || evento.metaKey) || evento.altKey || evento.shiftKey) return;
      if (evento.key.toLowerCase() !== 'z') return;
      if (document.querySelector('dialog[open]') !== null) return;
      const objetivo = evento.target;
      if (
        objetivo instanceof HTMLElement &&
        (objetivo.tagName === 'INPUT' ||
          objetivo.tagName === 'TEXTAREA' ||
          objetivo.tagName === 'SELECT' ||
          objetivo.isContentEditable)
      ) {
        return;
      }
      if (this.estado.cargando || this.estado.historial.length === 0) return;
      evento.preventDefault();
      void this.deshacerUltimoCambio();
    });

    // Supr elimina el stand seleccionado en la lista (con confirmación).
    document.addEventListener('keydown', (evento) => {
      if (evento.key !== 'Delete' || evento.ctrlKey || evento.metaKey || evento.altKey) return;
      if (document.querySelector('dialog[open]') !== null) return;
      const objetivo = evento.target;
      if (
        objetivo instanceof HTMLElement &&
        (objetivo.tagName === 'INPUT' ||
          objetivo.tagName === 'TEXTAREA' ||
          objetivo.tagName === 'SELECT' ||
          objetivo.isContentEditable)
      ) {
        return;
      }
      const id = this.estado.seleccionadoId;
      if (id === null || this.estado.cargando) return;
      evento.preventDefault();
      void this.eliminarStand(id);
    });
  }

  // --- Redimensionado de la tabla y el mapa ---------------------------------

  private inicializarDivisorPaneles(): void {
    this.aplicarAnchoPanel(this.leerAnchoPanelGuardado() ?? ANCHO_PANEL_DEFECTO);
    this.divisorPaneles.addEventListener('pointerdown', (evento) => {
      if (evento.button !== 0) return;
      evento.preventDefault();
      this.arrastrandoDivisor = true;
      this.divisorPaneles.classList.add('divisor-paneles--arrastrando');
      document.body.classList.add('redimensionando');
      this.divisorPaneles.focus({ preventScroll: true });
      this.aplicarAnchoPanel(this.anchoDesdeCliente(evento.clientX));
    });
    document.addEventListener('pointermove', (evento) => {
      if (!this.arrastrandoDivisor) return;
      evento.preventDefault();
      this.aplicarAnchoPanel(this.anchoDesdeCliente(evento.clientX));
    });
    const terminar = (): void => {
      if (!this.arrastrandoDivisor) return;
      this.arrastrandoDivisor = false;
      this.divisorPaneles.classList.remove('divisor-paneles--arrastrando');
      document.body.classList.remove('redimensionando');
      this.guardarAnchoPanel();
    };
    document.addEventListener('pointerup', terminar);
    document.addEventListener('pointercancel', terminar);
    window.addEventListener('blur', terminar);
    this.divisorPaneles.addEventListener('dblclick', () => {
      this.aplicarAnchoPanel(ANCHO_PANEL_DEFECTO);
      this.guardarAnchoPanel();
    });
    this.divisorPaneles.addEventListener('keydown', (evento) => {
      const paso = evento.shiftKey ? 64 : 16;
      let ancho: number | null = null;
      if (evento.key === 'ArrowLeft') ancho = this.anchoPanelLista - paso;
      else if (evento.key === 'ArrowRight') ancho = this.anchoPanelLista + paso;
      else if (evento.key === 'Home') ancho = ANCHO_PANEL_MIN;
      else if (evento.key === 'End') ancho = this.contenido.clientWidth;
      if (ancho === null) return;
      evento.preventDefault();
      this.aplicarAnchoPanel(ancho);
      this.guardarAnchoPanel();
    });
    window.addEventListener('resize', () => this.aplicarAnchoPanel(this.anchoPanelLista));
  }

  private anchoDesdeCliente(clientX: number): number {
    return clientX - this.contenido.getBoundingClientRect().left;
  }

  private aplicarAnchoPanel(ancho: number): void {
    const total = this.contenido.clientWidth;
    const maximo = Math.max(ANCHO_PANEL_MIN, total - ANCHO_MAPA_MIN - ANCHO_DIVISOR_PANELES);
    const seguro = Number.isFinite(ancho) ? ancho : ANCHO_PANEL_DEFECTO;
    const limitado = Math.min(Math.max(Math.round(seguro), ANCHO_PANEL_MIN), maximo);
    this.anchoPanelLista = limitado;
    this.panelLista.style.flexBasis = `${limitado}px`;
    this.panelLista.style.width = `${limitado}px`;
    this.divisorPaneles.setAttribute('aria-valuemin', String(ANCHO_PANEL_MIN));
    this.divisorPaneles.setAttribute('aria-valuemax', String(Math.round(maximo)));
    this.divisorPaneles.setAttribute('aria-valuenow', String(limitado));
    this.divisorPaneles.setAttribute(
      'aria-valuetext',
      `${limitado} píxeles de tabla y ${Math.max(0, Math.round(total - limitado - ANCHO_DIVISOR_PANELES))} de mapa`,
    );
  }

  private leerAnchoPanelGuardado(): number | null {
    try {
      const valor = Number(window.localStorage.getItem(CLAVE_ANCHO_PANEL));
      return Number.isFinite(valor) && valor > 0 ? valor : null;
    } catch {
      return null;
    }
  }

  private guardarAnchoPanel(): void {
    try {
      window.localStorage.setItem(CLAVE_ANCHO_PANEL, String(this.anchoPanelLista));
    } catch {
      // Sin almacenamiento local: el ancho solo dura esta sesión.
    }
  }

  private rellenarSelectorAeropuertos(aeropuertos: readonly Aeropuerto[]): void {
    if (aeropuertos.length === 0) {
      rellenarSelect(this.selectorAeropuerto, [{ valor: '', texto: 'Sin aeropuertos' }]);
      return;
    }
    rellenarSelect(
      this.selectorAeropuerto,
      aeropuertos.map((aeropuerto) => ({
        valor: aeropuerto.icao,
        texto: `${aeropuerto.icao} — ${aeropuerto.nombre}`,
      })),
    );
  }

  private firsDeAeropuertos(aeropuertos: readonly Aeropuerto[]): string[] {
    return [
      ...new Set(
        aeropuertos
          .map((aeropuerto) => aeropuerto.fir)
          .filter((fir): fir is string => fir !== null && fir !== ''),
      ),
    ];
  }

  // Abre el diálogo para añadir un aeropuerto a mano.
  private async abrirAnadirAeropuerto(): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const aeropuertos = await window.standdeck.obtenerAeropuertos();
      this.dialogoAeropuerto.abrirCrear(
        aeropuertos.map((aeropuerto) => aeropuerto.icao),
        this.firsDeAeropuertos(aeropuertos),
        (icao, datos) => {
          void this.crearAeropuerto(icao, datos);
        },
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo abrir el alta de aeropuerto: ${mensaje}`);
      this.toasts.mostrar(`No se pudo abrir el alta de aeropuerto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async crearAeropuerto(icao: string, datos: DatosAeropuerto): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const aeropuertos = await window.standdeck.crearAeropuerto(icao, datos);
      this.rellenarSelectorAeropuertos(aeropuertos);
      this.selectorAeropuerto.value = icao;
      this.registro.info(`Aeropuerto ${icao} añadido.`);
      this.toasts.mostrar(`Aeropuerto ${icao} añadido`, 'exito');
      this.marcarCargando(false);
      await this.cargarAeropuerto(icao);
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo añadir el aeropuerto ${icao}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo añadir el aeropuerto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // Abre el diálogo para cambiar el nombre o el FIR del aeropuerto actual.
  private async abrirEditarAeropuerto(): Promise<void> {
    if (this.estado.cargando) return;
    const icao = this.estado.aeropuerto;
    if (icao === '') return;
    this.marcarCargando(true);
    try {
      const aeropuertos = await window.standdeck.obtenerAeropuertos();
      const actual = aeropuertos.find((aeropuerto) => aeropuerto.icao === icao);
      this.dialogoAeropuerto.abrirEditar(
        icao,
        { nombre: actual?.nombre ?? '', fir: actual?.fir ?? '' },
        this.firsDeAeropuertos(aeropuertos),
        (codigo, datos) => {
          void this.guardarEdicionAeropuerto(codigo, datos);
        },
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo abrir la edición del aeropuerto: ${mensaje}`);
      this.toasts.mostrar(`No se pudo abrir la edición del aeropuerto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async guardarEdicionAeropuerto(icao: string, datos: DatosAeropuerto): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const aeropuertos = await window.standdeck.editarAeropuerto(icao, datos);
      const seleccionado = this.estado.aeropuerto !== '' ? this.estado.aeropuerto : icao;
      this.rellenarSelectorAeropuertos(aeropuertos);
      this.selectorAeropuerto.value = seleccionado;
      const actualizado = aeropuertos.find((aeropuerto) => aeropuerto.icao === icao);
      const nombre = actualizado?.nombre ?? '';
      const fir = actualizado?.fir ?? 'sin FIR';
      this.registro.info(`Aeropuerto ${icao} actualizado: ${nombre} · FIR ${fir}.`);
      this.toasts.mostrar(`Aeropuerto ${icao} actualizado`, 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo actualizar el aeropuerto ${icao}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo actualizar el aeropuerto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private rellenarSelectorTemaMapa(): void {
    rellenarSelect(
      this.selectorTemaMapa,
      (Object.keys(ETIQUETA_TEMA_MAPA) as SeleccionTemaMapa[]).map((valor) => ({
        valor,
        texto: ETIQUETA_TEMA_MAPA[valor],
      })),
    );
    this.selectorTemaMapa.value = this.estado.temaMapa;
  }

  private rellenarSelectorTipoMapa(): void {
    rellenarSelect(
      this.selectorTipoMapa,
      (Object.keys(ETIQUETA_TIPO_MAPA) as TipoMapa[]).map((valor) => ({
        valor,
        texto: ETIQUETA_TIPO_MAPA[valor],
      })),
    );
    this.selectorTipoMapa.value = this.tipoMapa;
  }

  // Lista de capas de aeropuerto de OpenStreetMap; solo se muestra con OSM.
  private rellenarSelectorCapasOsm(): void {
    const opciones = CAPAS_OSM.map((capa) => {
      const etiqueta = document.createElement('label');
      etiqueta.className = 'capas-osm__opcion';
      etiqueta.title = `Capa de OpenStreetMap: ${capa.etiquetaOsm}`;
      const casilla = document.createElement('input');
      casilla.type = 'checkbox';
      casilla.value = capa.id;
      casilla.addEventListener('change', () => this.cambiarCapasOsm());
      const punto = document.createElement('span');
      punto.className = 'capas-osm__punto';
      punto.style.background = capa.color;
      const texto = document.createElement('span');
      texto.textContent = capa.nombre;
      etiqueta.append(casilla, punto, texto);
      return etiqueta;
    });
    this.capasOsmLista.replaceChildren(...opciones);
    this.actualizarSelectorCapasOsm();
  }

  private actualizarSelectorCapasOsm(): void {
    for (const casilla of this.capasOsmLista.querySelectorAll<HTMLInputElement>(
      'input[type=checkbox]',
    )) {
      casilla.checked = this.capasOsm.includes(casilla.value as CapaOsmId);
    }
    const nombres = this.capasOsm.map((id) => definicionCapaOsm(id).nombre);
    this.capasOsmResumen.textContent =
      this.capasOsm.length === 0 ? 'Capas OSM' : `Capas OSM (${this.capasOsm.length})`;
    this.capasOsmResumen.title =
      this.capasOsm.length === 0
        ? 'Capas de aeropuerto de OpenStreetMap (ninguna seleccionada)'
        : `Capas de aeropuerto de OpenStreetMap: ${nombres.join(', ')}`;
  }

  private actualizarVisibilidadCapasOsm(): void {
    const mostrar = this.tipoMapa === 'osm';
    this.selectorCapasOsm.hidden = !mostrar;
    if (!mostrar) this.selectorCapasOsm.open = false;
  }

  private cambiarCapasOsm(): void {
    const marcadas = [
      ...this.capasOsmLista.querySelectorAll<HTMLInputElement>('input[type=checkbox]:checked'),
    ].map((casilla) => casilla.value);
    this.capasOsm = normalizarCapasOsm(marcadas);
    this.actualizarSelectorCapasOsm();
    this.mapa.setCapasOsm(this.capasOsm);
    void this.guardarCapasOsm();
    void this.sincronizarCapasOsm();
  }

  private async guardarCapasOsm(): Promise<void> {
    try {
      this.configuracion = await window.standdeck.guardarCapasOsm(this.capasOsm);
    } catch (error) {
      this.registro.aviso(
        `No se pudo guardar la configuración de capas OSM: ${mensajeDeError(error)}`,
      );
    }
  }

  // Descarga las capas de OSM del aeropuerto actual si hay alguna seleccionada
  // y el mapa base es OpenStreetMap. El resultado se guarda en el mapa.
  private async sincronizarCapasOsm(): Promise<void> {
    const icao = this.estado.aeropuerto;
    if (this.tipoMapa !== 'osm' || icao === '' || this.capasOsm.length === 0) return;
    const limites = limitesDeStands(this.estado.stands, buscarAeropuerto(icao));
    if (limites === null) return;
    const clave = [icao, limites.sur, limites.oeste, limites.norte, limites.este].join('|');
    if (clave === this.datosOsmClave) {
      this.mapa.setDatosOsm(this.datosOsm);
      return;
    }
    if (clave === this.capaOsmCargando) return;
    const token = ++this.tokenCapasOsm;
    this.capaOsmCargando = clave;
    try {
      const respuesta = await window.standdeck.obtenerCapasOsm(icao, limites);
      if (token !== this.tokenCapasOsm || this.estado.aeropuerto !== icao) return;
      this.datosOsm = respuesta.elementos;
      this.datosOsmClave = clave;
      this.mapa.setDatosOsm(respuesta.elementos);
      this.registro.info(
        `Capas de OpenStreetMap cargadas para ${icao}: ${respuesta.elementos.length} elementos.`,
      );
    } catch (error) {
      if (token !== this.tokenCapasOsm) return;
      this.registro.aviso(
        `No se pudieron cargar las capas de OpenStreetMap: ${mensajeDeError(error)}`,
      );
      this.toasts.mostrar('No se pudieron cargar las capas de OpenStreetMap', 'aviso', 5000);
    } finally {
      if (token === this.tokenCapasOsm) this.capaOsmCargando = '';
    }
  }

  // El tipo de mapa se recuerda entre sesiones; sin valor guardado, OpenStreetMap.
  private leerTipoMapaGuardado(): TipoMapa {
    try {
      const valor = window.localStorage.getItem(CLAVE_TIPO_MAPA);
      if (valor !== null && valor in ETIQUETA_TIPO_MAPA) return valor as TipoMapa;
    } catch {
      // Sin almacenamiento local: OpenStreetMap por defecto.
    }
    return 'osm';
  }

  private guardarTipoMapa(): void {
    try {
      window.localStorage.setItem(CLAVE_TIPO_MAPA, this.tipoMapa);
    } catch {
      // Sin almacenamiento local: el tipo de mapa solo dura esta sesión.
    }
  }

  private rellenarFiltrosFijos(): void {
    rellenarSelect(this.filtroSalida, [
      { valor: '', texto: 'Todas' },
      ...SALIDAS.map((salida) => ({ valor: salida, texto: ETIQUETA_SALIDA[salida] })),
    ]);
    rellenarSelect(this.filtroSchengen, [
      { valor: '', texto: 'Todos' },
      ...RESTRICCIONES_SCHENGEN.map((valor) => ({
        valor,
        texto: ETIQUETA_FILTRO_SCHENGEN[valor],
      })),
    ]);
    this.filtroWtc.innerHTML = htmlFiltroLetras(opcionesDeLetras(CATEGORIAS_WTC, ETIQUETA_WTC));
    this.filtroUse.innerHTML = htmlFiltroLetras(opcionesDeLetras(USOS, ETIQUETA_USO));
    this.filtroEnginetype.innerHTML = htmlFiltroLetras(
      opcionesDeLetras(TIPOS_MOTOR, ETIQUETA_MOTOR),
    );
    this.filtroPrioridad.innerHTML = htmlFiltroLetras(opcionesDePrioridad());
  }

  private rellenarFiltros(stands: readonly Stand[]): void {
    rellenarSelect(this.filtroRampa, [
      { valor: '', texto: 'Todas las rampas' },
      ...valoresUnicos(stands, (stand) => stand.rampa).map((rampa) => ({ valor: rampa, texto: rampa })),
    ]);
    rellenarSelect(this.filtroMaxAcft, [
      { valor: '', texto: 'Todas' },
      ...valoresUnicos(stands, (stand) => stand.maxAcft).map((acft) => ({ valor: acft, texto: acft })),
    ]);
    rellenarSelect(this.filtroCodeMin, [
      { valor: '', texto: 'Todos' },
      ...valoresUnicos(stands, (stand) => stand.codeMin).map((codigo) => ({
        valor: codigo,
        texto: codigo,
      })),
    ]);
    rellenarSelect(this.filtroCodeMax, [
      { valor: '', texto: 'Todos' },
      ...valoresUnicos(stands, (stand) => stand.codeMax).map((codigo) => ({
        valor: codigo,
        texto: codigo,
      })),
    ]);
    this.filtroRampa.value = this.estado.filtros.rampa;
    this.filtroMaxAcft.value = this.estado.filtros.maxAcft;
    this.filtroCodeMin.value = this.estado.filtros.codeMin;
    this.filtroCodeMax.value = this.estado.filtros.codeMax;
    this.filtroSalida.value = this.estado.filtros.salida;
    this.filtroSchengen.value = this.estado.filtros.schengen;
    this.filtroCallsign.value = this.estado.filtros.callsign;
    this.filtroNotAdep.value = this.estado.filtros.notAdep;
    this.buscadorDesignador.value = this.estado.filtros.designador;
    this.sincronizarFiltrosLetras();
  }

  private async cargarAeropuerto(icao: string): Promise<void> {
    if (this.estado.cargando) return;
    if (icao === '') {
      this.aplicarStands('', []);
      return;
    }

    this.marcarCargando(true);
    this.registro.info(`Cargando stands guardados de ${icao}...`);
    const anterior = this.estado.aeropuerto;

    try {
      const resultado = await window.standdeck.cargarStands(icao);
      this.selectorAeropuerto.value = resultado.icao;
      this.aplicarStands(resultado.icao, resultado.stands);
      await this.refrescarDatosAeropuerto(resultado.icao);
      if (resultado.hayDatos) {
        this.registro.info(`${resultado.stands.length} stands cargados de ${resultado.icao}.`);
      } else {
        this.registro.info(
          `No hay stands guardados para ${resultado.icao}. Carga el AIP (URL o archivo) o importa un GRPlugin.`,
        );
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`Error al cargar ${icao}: ${mensaje}`);
      this.toasts.mostrar(`No se pudieron cargar los stands de ${icao}: ${mensaje}`, 'error', 7000);
      // El selector vuelve al aeropuerto que sigue en pantalla.
      this.selectorAeropuerto.value = anterior !== '' ? anterior : icao;
    } finally {
      this.marcarCargando(false);
    }
  }

  // Vuelca los stands de un aeropuerto en el estado, el mapa, la lista y la insignia.
  private aplicarStands(icao: string, stands: Stand[]): void {
    const centro = buscarAeropuerto(icao);
    this.cancelarSeleccionPosicion(true);
    if (this.estado.modoGeometriaId !== null) {
      this.mapa.salirGeometria();
      this.geometriaControles.hidden = true;
    }
    if (this.estado.modoMasivo) this.mapa.activarModoMasivo(false);
    this.buscadorDesignador.value = '';
    this.estado = {
      ...this.estado,
      aeropuerto: icao,
      stands,
      hayDatos: stands.length > 0,
      seleccionadoId: null,
      seleccionados: new Set<string>(),
      anclaSeleccion: null,
      modoMasivo: false,
      filtros: { ...FILTROS_VACIOS },
      temaMapa: 'auto',
      urlsAip: [],
      historial: [],
      movimientos: [],
      modoGeometriaId: null,
      modoPosicionId: null,
    };
    this.actualizarBotonModoMasivo();
    // El aeropuerto cambia: se descartan los datos OSM del anterior.
    this.tokenCapasOsm += 1;
    this.capaOsmCargando = '';
    this.datosOsm = [];
    this.datosOsmClave = '';
    this.mapa.limpiarCapasOsm();
    this.mapa.cargar(stands, centro ? { lat: centro.lat, lon: centro.lon } : undefined);
    this.rellenarFiltros(stands);
    this.actualizarInsignia();
    this.renderizar();
    if (stands.length > 0) this.mapa.ajustarVista();
    void this.sincronizarCapasOsm();
  }

  private actualizarInsignia(): void {
    const { aeropuerto, stands } = this.estado;
    if (stands.length > 0) {
      this.insignia.className = 'insignia insignia--datos';
      this.insignia.textContent = `${aeropuerto} · ${stands.length} stands`;
      this.insignia.title = `Datos guardados de ${aeropuerto}`;
    } else {
      this.insignia.className = 'insignia insignia--vacio';
      this.insignia.textContent = 'Sin datos';
      this.insignia.title = 'No hay stands guardados para este aeropuerto';
    }
  }

  // --- Carga de AIP ---------------------------------------------------------

  private async cargarAip(
    icao: string,
    operacion: () => Promise<ResultadoCargaAip | null>,
  ): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    this.registro.limpiar();
    this.registro.info(`Cargando AIP de ${icao}...`);

    try {
      const resultado = await operacion();
      if (resultado === null) {
        this.registro.info('Carga cancelada.');
        return;
      }
      // La carga crea el aeropuerto si no existía: refresca el selector.
      const aeropuertos = await window.standdeck.obtenerAeropuertos();
      this.rellenarSelectorAeropuertos(aeropuertos);
      const existe = aeropuertos.some((aeropuerto) => aeropuerto.icao === resultado.icao);
      if (existe) this.selectorAeropuerto.value = resultado.icao;
      if (existe && this.estado.aeropuerto !== resultado.icao) {
        // El AIP se cargó para otro aeropuerto: cámbialo antes de mostrar el resultado.
        this.marcarCargando(false);
        await this.cargarAeropuerto(resultado.icao);
        this.marcarCargando(true);
      }
      this.mostrarResultadoAip(resultado, existe);
      if (this.estado.aeropuerto === resultado.icao) {
        await this.refrescarDatosAeropuerto(resultado.icao);
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo cargar el AIP de ${icao}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo cargar el AIP: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private mostrarResultadoAip(resultado: ResultadoCargaAip, aplicarCarga = true): void {
    const { icao, estado, mensaje, resumen } = resultado;
    const lineaResumen = `${resumen.stands} stands parseados, ${resumen.avisos} warnings, ${resumen.errores} errores`;

    this.registro.limpiar();
    this.registro.info(`AIP parseado: ${lineaResumen}.`);
    if (estado === 'revision-pendiente' || (estado === 'cargada' && resumen.stands === 0)) {
      this.registro.aviso(mensaje);
    } else {
      this.registro.info(mensaje);
      if (estado === 'cargada') {
        this.registro.info(`AIP de ${icao} cargado y guardado (${resultado.stands.length} stands).`);
      }
    }

    this.registrarAvisos(resultado.avisos, ` (ver logs/${icao}-parseo.log)`);
    this.registrarAvisos(resultado.avisosMedidas ?? [], ` (ver logs/${icao}-parseo.log)`);
    this.registrarErrores(resultado.errores, ` (ver logs/${icao}-parseo.log)`);
    const diferenciasMedidas = resultado.avisosMedidas?.length ?? 0;
    const noDescifrables = resultado.noDescifrables?.length ?? 0;
    const ajustesMaxAcft = resultado.maxAcftAjustes?.length ?? 0;
    const notasCarga: string[] = [];
    if (diferenciasMedidas > 0) notasCarga.push(`${diferenciasMedidas} diferencias de medidas o CODE`);
    if (noDescifrables > 0) {
      notasCarga.push(
        noDescifrables === 1
          ? '1 texto condicional no descifrable omitido'
          : `${noDescifrables} textos condicionales no descifrables omitidos`,
      );
    }
    if (ajustesMaxAcft > 0) {
      notasCarga.push(
        ajustesMaxAcft === 1
          ? '1 ajuste de MAX ACFT'
          : `${ajustesMaxAcft} ajustes de MAX ACFT`,
      );
    }

    if (estado === 'cargada') {
      if (resumen.stands === 0) {
        this.toasts.mostrar(`El AIP de ${icao} no contiene stands válidos`, 'aviso', 6000);
      } else if (notasCarga.length > 0) {
        this.toasts.mostrar(
          `AIP de ${icao} cargado: ${resultado.stands.length} stands (${notasCarga.join('; ')})`,
          'aviso',
          6500,
        );
      } else {
        this.toasts.mostrar(`AIP de ${icao} cargado: ${resultado.stands.length} stands`, 'exito');
      }
      if (aplicarCarga) this.aplicarStands(icao, resultado.stands);
      return;
    }
    if (estado === 'sin-cambios') {
      this.toasts.mostrar(mensaje, notasCarga.length > 0 ? 'aviso' : 'exito', 6000);
      return;
    }
    // 'revision-pendiente': con revisión se abre el diálogo; sin ella (0 stands) solo se avisa.
    if (resultado.revision !== undefined && resultado.idRevision !== undefined) {
      void this.abrirRevisionAip(resultado.idRevision, resultado.revision);
      return;
    }
    this.toasts.mostrar(mensaje, 'aviso', 6500);
  }

  // --- Revisión de cambios del AIP (Fase 3.5) -------------------------------

  private async abrirRevisionAip(idRevision: string, revision: RevisionAip): Promise<void> {
    let db: AircraftDatabase | null = null;
    try {
      db = await window.standdeck.aircraftDb.get();
    } catch {
      db = null;
    }
    this.dialogoRevision.abrir(
      revision,
      {
        alAplicar: (seleccion) => {
          void this.aplicarRevisionAip(idRevision, seleccion);
        },
        alCancelar: () => {
          void this.descartarRevisionAip(idRevision);
        },
        alSeleccionarEnMapa: (designador, alElegir, alCancelar) =>
          this.iniciarSeleccionMapaParaRevision(designador, alElegir, alCancelar),
      },
      db,
    );
  }

  private async aplicarRevisionAip(idRevision: string, seleccion: SeleccionRevisionAip): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const aeropuertoPrevio = this.estado.aeropuerto;
      const eraImportacionInicial =
        aeropuertoPrevio === '' || (this.estado.stands.length === 0 && this.estado.hayDatos === false);
      const resultado = await window.standdeck.aplicarRevisionAip(idRevision, seleccion);
      const aeropuertos = await window.standdeck.obtenerAeropuertos();
      this.rellenarSelectorAeropuertos(aeropuertos);
      if (aeropuertos.some((aeropuerto) => aeropuerto.icao === resultado.icao)) {
        this.selectorAeropuerto.value = resultado.icao;
      }
      // Un AIP nuevo crea el aeropuerto al aplicarlo: hay que cambiar a él para
      // mostrar sus stands aunque antes no estuviera en el selector.
      const cambioDeAeropuerto = resultado.icao !== aeropuertoPrevio;
      const importacionInicial = eraImportacionInicial || cambioDeAeropuerto;
      if (importacionInicial) {
        this.aplicarStands(resultado.icao, resultado.stands);
        if (resultado.stands.length > 0) this.mapa.ajustarVista();
      } else {
        this.aplicarCambioEnStands(resultado.stands);
      }
      await this.refrescarDatosAeropuerto(resultado.icao);
      if (this.dialogoHistorial.abierto()) {
        this.dialogoHistorial.actualizar(this.estado.historial, this.estado.movimientos);
      }
      const plural = (cantidad: number, singular: string, pluralForma: string): string =>
        `${cantidad} ${cantidad === 1 ? singular : pluralForma}`;
      const resumen = `${plural(resultado.aplicados, 'campo', 'campos')}, ${plural(resultado.altas, 'alta', 'altas')}, ${plural(resultado.bajas, 'baja', 'bajas')}`;
      const extra = resultado.descartados > 0 ? `, ${resultado.descartados} sin aplicar` : '';
      if (importacionInicial) {
        this.registro.info(`Importación inicial del AIP de ${resultado.icao} aplicada: ${resumen}${extra}.`);
        this.toasts.mostrar(`AIP de ${resultado.icao} importado: ${resumen}`, 'exito', 6000);
      } else {
        this.registro.info(`Revisión de AIP de ${resultado.icao} aplicada: ${resumen}${extra}.`);
        this.toasts.mostrar(`AIP de ${resultado.icao} actualizado: ${resumen}`, 'exito', 6000);
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo aplicar la revisión del AIP: ${mensaje}`);
      this.toasts.mostrar(`No se pudo aplicar la revisión del AIP: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async descartarRevisionAip(idRevision: string): Promise<void> {
    try {
      await window.standdeck.descartarRevisionAip(idRevision);
      this.registro.info('Revisión de AIP descartada; no se ha modificado nada.');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo descartar la revisión del AIP: ${mensaje}`);
      this.toasts.mostrar(`No se pudo descartar la revisión del AIP: ${mensaje}`, 'error', 7000);
    }
  }

  private registrarAvisos(avisos: readonly AvisoParseo[], sufijo = ''): void {
    for (const aviso of avisos.slice(0, MAX_AVISOS_EN_PANEL)) this.registro.aviso(aviso.mensaje);
    if (avisos.length > MAX_AVISOS_EN_PANEL) {
      this.registro.aviso(`… y ${avisos.length - MAX_AVISOS_EN_PANEL} avisos más${sufijo}`);
    }
  }

  private registrarErrores(errores: readonly AvisoParseo[], sufijo = ''): void {
    for (const error of errores.slice(0, MAX_AVISOS_EN_PANEL)) this.registro.error(error.mensaje);
    if (errores.length > MAX_AVISOS_EN_PANEL) {
      this.registro.error(`… y ${errores.length - MAX_AVISOS_EN_PANEL} errores más${sufijo}`);
    }
  }

  // --- Importación GRPlugin -------------------------------------------------

  private async importarGrPlugin(): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const analisis = await window.standdeck.importarGrPlugin();
      if (analisis === null) return;

      this.marcarCargando(false);
      this.registro.limpiar();

      const totalStands = analisis.icaos.reduce((suma, entrada) => suma + entrada.cantidad, 0);
      this.registro.info(
        `Fichero GRPlugin "${analisis.fichero}": ${analisis.bloques} bloques, ${totalStands} stands válidos en ` +
          `${analisis.icaos.length} aeropuertos, ${analisis.avisos.length} avisos, ${analisis.errores.length} errores.`,
      );

      // En el panel se muestran los avisos del aeropuerto actual y los que no tienen
      // ICAO (cabeceras, bloques huérfanos). El resto se ve en el diálogo de importación.
      const icaoActual = this.estado.aeropuerto;
      const delActual = (aviso: AvisoParseo): boolean => aviso.icao === undefined || aviso.icao === icaoActual;
      const erroresActual = analisis.errores.filter(delActual);
      const avisosActual = analisis.avisos.filter(delActual);
      const deOtros = analisis.errores.length - erroresActual.length + (analisis.avisos.length - avisosActual.length);
      this.registrarErrores(erroresActual);
      this.registrarAvisos(avisosActual);
      if (deOtros > 0) {
        this.registro.info(
          `${deOtros} avisos o errores de otros aeropuertos del fichero (se listan en el diálogo de importación).`,
        );
      }

      if (analisis.icaos.length === 0) {
        this.registro.aviso('El fichero no contiene ningún bloque STAND válido.');
        this.toasts.mostrar('El fichero GRPlugin no contiene stands válidos', 'aviso', 6000);
        return;
      }

      this.dialogoGrPlugin.abrir(
        analisis,
        (icaos, estrategia) => {
          void this.aplicarImportacion(analisis.id, icaos, estrategia);
        },
        (icaos, estrategia) =>
          window.standdeck.previsualizarGrPlugin(analisis.id, icaos, estrategia),
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo importar el fichero GRPlugin: ${mensaje}`);
      this.toasts.mostrar(`No se pudo importar el GRPlugin: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async aplicarImportacion(
    idAnalisis: string,
    icaos: string[],
    estrategia: EstrategiaFusion,
  ): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const resultado = await window.standdeck.aplicarGrPlugin(idAnalisis, icaos, estrategia);
      let nuevos = 0;
      let actualizados = 0;
      let ignorados = 0;
      let eliminados = 0;

      for (const fila of resultado.porIcao) {
        nuevos += fila.nuevos;
        actualizados += fila.actualizados;
        ignorados += fila.ignorados;
        eliminados += fila.eliminados;
        const extra = fila.eliminados > 0 ? `, ${fila.eliminados} eliminados` : '';
        this.registro.info(
          `${fila.icao}: ${fila.nuevos} nuevos, ${fila.actualizados} actualizados, ${fila.ignorados} ignorados${extra}.`,
        );
      }
      // Refresca el selector con los aeropuertos importados y sus nombres.
      const aeropuertos = await window.standdeck.obtenerAeropuertos();
      this.rellenarSelectorAeropuertos(aeropuertos);
      if (
        this.estado.aeropuerto !== '' &&
        aeropuertos.some((aeropuerto) => aeropuerto.icao === this.estado.aeropuerto)
      ) {
        this.selectorAeropuerto.value = this.estado.aeropuerto;
      }
      const extraTotal = eliminados > 0 ? `, ${eliminados} eliminados` : '';
      const avisosMedidas = resultado.avisos.length;
      const extraAvisos = avisosMedidas > 0 ? `, ${avisosMedidas} diferencias de medidas` : '';
      this.registro.info(
        `Importación GRPlugin (${ETIQUETA_ESTRATEGIA[estrategia]}) completada: ` +
          `${nuevos} nuevos, ${actualizados} actualizados, ${ignorados} ignorados${extraTotal}${extraAvisos}.`,
      );
      this.registrarAvisos(resultado.avisos);
      this.toasts.mostrar(
        `GRPlugin importado: ${nuevos} nuevos, ${actualizados} actualizados, ${ignorados} ignorados` +
          (avisosMedidas > 0 ? ` (${avisosMedidas} diferencias de medidas)` : ''),
        avisosMedidas > 0 ? 'aviso' : 'exito',
        avisosMedidas > 0 ? 7000 : undefined,
      );

      const importados = resultado.porIcao.map((fila) => fila.icao);
      this.marcarCargando(false);

      let destino: string | null = null;
      if (importados.includes(this.estado.aeropuerto)) {
        destino = this.estado.aeropuerto;
      } else if (!this.estado.hayDatos && importados[0] !== undefined) {
        destino = importados[0];
      }
      if (destino !== null) {
        this.selectorAeropuerto.value = destino;
        await this.cargarAeropuerto(destino);
      } else {
        this.registro.info(
          `Aeropuertos importados disponibles en el selector: ${importados.join(', ')}.`,
        );
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo aplicar la importación GRPlugin: ${mensaje}`);
      this.toasts.mostrar(`No se pudo aplicar la importación: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Eliminación de stands -------------------------------------------------

  private eliminarStand(id: string): void {
    if (this.estado.cargando) return;
    const stand = this.estado.stands.find((candidato) => candidato.id === id);
    if (stand === undefined) return;
    const delAip = stand.origen === 'aip';
    this.dialogoConfirmacion.abrir({
      titulo: delAip ? 'Eliminar stand del AIP' : 'Eliminar stand',
      mensaje: delAip
        ? `El stand ${stand.designador} de ${stand.icao} procede del AIP original. Se eliminará del estado guardado; si vuelves a cargar el AIP, volverá a aparecer como nuevo.`
        : `Se eliminará el stand ${stand.designador} de ${stand.icao} del estado guardado.`,
      textoConfirmar: 'Eliminar stand',
      destructivo: true,
      alConfirmar: () => {
        void this.confirmarEliminarStand(id);
      },
    });
  }

  private async confirmarEliminarStand(id: string): Promise<void> {
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    const stand = stands.find((candidato) => candidato.id === id);
    if (stand === undefined) return;
    const nuevos = stands.filter((candidato) => candidato.id !== id);
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(aeropuerto, nuevos, `Eliminar stand ${stand.designador}`);
      this.aplicarCambioEnStands(nuevos);
      await this.refrescarHistorial();
      this.registro.info(`Stand ${stand.designador} eliminado. Quedan ${nuevos.length} stands en ${aeropuerto}.`);
      this.toasts.mostrar(`Stand ${stand.designador} eliminado`, 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo eliminar el stand ${stand.designador}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo eliminar el stand: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // Activa o desactiva un stand: desactivado se ve en lista y mapa, pero no se
  // exporta a GRPlugin.
  private async alternarActivoStand(id: string): Promise<void> {
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    const stand = stands.find((candidato) => candidato.id === id);
    if (stand === undefined) return;
    const nuevoActivo = stand.activo === false;
    const actualizado: Stand = { ...stand, activo: nuevoActivo };
    const nuevos = stands.map((candidato) => (candidato.id === id ? actualizado : candidato));
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(
        aeropuerto,
        nuevos,
        `${nuevoActivo ? 'Activar' : 'Desactivar'} stand ${stand.designador}`,
      );
      this.aplicarCambioEnStands(nuevos);
      await this.refrescarHistorial();
      const estado = nuevoActivo ? 'activado' : 'desactivado';
      this.registro.info(
        `Stand ${stand.designador} ${estado}${nuevoActivo ? '' : ' (no se exportará a GRPlugin)'}.`,
      );
      this.toasts.mostrar(`Stand ${stand.designador} ${estado}`, 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(
        `No se pudo ${nuevoActivo ? 'activar' : 'desactivar'} el stand ${stand.designador}: ${mensaje}`,
      );
      this.toasts.mostrar(`No se pudo cambiar el estado del stand: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private eliminarAeropuerto(): void {
    if (this.estado.cargando || this.estado.aeropuerto === '') return;
    const { aeropuerto, stands } = this.estado;
    const datosStands =
      stands.length > 0
        ? `Se borrarán los ${stands.length} stands de ${aeropuerto} y todos sus datos guardados `
        : `Se borrará ${aeropuerto} del listado y todos sus datos guardados `;
    this.dialogoConfirmacion.abrir({
      titulo: `Eliminar aeropuerto ${aeropuerto}`,
      mensaje:
        `${datosStands}(stands.json, aip-original.json, grplugin-original.json, caché del AIP, ` +
        'nombre y FIR). Las URL del AIP recordadas se conservan. Las exportaciones guardadas en la ' +
        'carpeta elegida no se borran. El registro de actividad se conserva. Esta acción no se puede deshacer.',
      textoConfirmar: 'Eliminar aeropuerto',
      destructivo: true,
      alConfirmar: () => {
        void this.confirmarEliminarAeropuerto();
      },
    });
  }

  private async confirmarEliminarAeropuerto(): Promise<void> {
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    this.marcarCargando(true);
    try {
      const aeropuertos = await window.standdeck.eliminarAeropuerto(aeropuerto);
      this.rellenarSelectorAeropuertos(aeropuertos);
      this.registro.info(
        `Aeropuerto ${aeropuerto} eliminado: se han borrado ${stands.length} stands y todos sus datos guardados.`,
      );
      this.toasts.mostrar(`Aeropuerto ${aeropuerto} eliminado`, 'exito');
      const siguiente = this.selectorAeropuerto.value;
      this.marcarCargando(false);
      if (siguiente !== '') {
        await this.cargarAeropuerto(siguiente);
      } else {
        this.aplicarStands('', []);
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo eliminar el aeropuerto ${aeropuerto}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo eliminar el aeropuerto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // Sustituye los stands del aeropuerto actual (tras editar, eliminar o aplicar
  // la edición masiva) sin mover la vista del mapa y conservando la selección
  // y el modo masivo si los stands siguen existiendo.
  private aplicarCambioEnStands(stands: Stand[]): void {
    this.cancelarSeleccionPosicion(true);
    if (this.estado.modoGeometriaId !== null) {
      this.mapa.salirGeometria();
      this.geometriaControles.hidden = true;
    }
    const { aeropuerto, seleccionadoId, filtros, seleccionados, anclaSeleccion, modoMasivo } =
      this.estado;
    const centro = buscarAeropuerto(aeropuerto);
    const idsVigentes = new Set(stands.map((stand) => stand.id));
    const seleccionadosNuevos = new Set([...seleccionados].filter((id) => idsVigentes.has(id)));
    const modoMasivoNuevo = stands.length > 0 && modoMasivo;
    if (modoMasivo && !modoMasivoNuevo) {
      this.mapa.activarModoMasivo(false);
      this.actualizarBotonModoMasivo();
    }
    const vigente =
      seleccionadoId !== null && seleccionadosNuevos.has(seleccionadoId) ? seleccionadoId : null;
    const anclaNueva =
      anclaSeleccion !== null && seleccionadosNuevos.has(anclaSeleccion) ? anclaSeleccion : null;
    const rampas = valoresUnicos(stands, (stand) => stand.rampa);
    const maxAcft = valoresUnicos(stands, (stand) => stand.maxAcft);
    const codigosMin = valoresUnicos(stands, (stand) => stand.codeMin);
    const codigosMax = valoresUnicos(stands, (stand) => stand.codeMax);
    const filtrosNuevos: Filtros = {
      ...filtros,
      rampa: filtros.rampa !== '' && rampas.includes(filtros.rampa) ? filtros.rampa : '',
      maxAcft: filtros.maxAcft !== '' && maxAcft.includes(filtros.maxAcft) ? filtros.maxAcft : '',
      codeMin: filtros.codeMin !== '' && codigosMin.includes(filtros.codeMin) ? filtros.codeMin : '',
      codeMax: filtros.codeMax !== '' && codigosMax.includes(filtros.codeMax) ? filtros.codeMax : '',
    };
    this.estado = {
      ...this.estado,
      stands,
      hayDatos: stands.length > 0,
      seleccionadoId: vigente,
      seleccionados: seleccionadosNuevos,
      anclaSeleccion: anclaNueva,
      modoMasivo: modoMasivoNuevo,
      filtros: filtrosNuevos,
      modoGeometriaId: null,
      modoPosicionId: null,
    };
    this.mapa.cargar(stands, centro ? { lat: centro.lat, lon: centro.lon } : undefined);
    this.rellenarFiltros(stands);
    this.actualizarInsignia();
    this.renderizar();
    this.habilitarControles(!this.estado.cargando);
  }

  // --- Edición individual ---------------------------------------------------

  // Abre el editor en blanco para dar de alta un stand nuevo a mano.
  private anadirStand(): void {
    if (this.estado.cargando) return;
    const icao = this.estado.aeropuerto;
    if (icao === '') {
      this.toasts.mostrar('Selecciona un aeropuerto antes de añadir un stand', 'aviso', 4500);
      return;
    }
    this.salirModoGeometria();
    const nuevo = crearStandNuevo(icao, generarIdStand());
    this.dialogoEditor.abrir(nuevo, {
      icao,
      esNuevo: true,
      otrosDesignadores: this.estado.stands.map((stand) => stand.designador),
      alGuardar: (editado) => this.guardarStandNuevo(editado),
      alRegistrar: (mensaje) => this.registro.info(mensaje),
    });
  }

  // Valida y guarda un stand nuevo; si no tiene coordenadas, avisa pero lo añade.
  private async guardarStandNuevo(editado: Stand): Promise<void> {
    if (this.estado.cargando) throw new Error('Hay otra operación en curso. Espera a que termine.');
    const { aeropuerto, stands } = this.estado;
    if (editado.icao !== aeropuerto) throw new Error(`El stand no pertenece a ${aeropuerto}.`);
    if (stands.some((candidato) => candidato.id === editado.id)) {
      throw new Error('Ya existe un stand con ese identificador.');
    }
    const errores = validarStand(
      editado,
      stands.map((candidato) => candidato.designador),
    );
    if (errores.length > 0) throw new Error(errores[0] ?? 'El stand no es válido.');
    const nuevos = [...stands, editado];
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(aeropuerto, nuevos, `Añadir stand ${editado.designador}`);
      // Se limpian los filtros para que el stand nuevo quede visible en la lista.
      this.estado.filtros = { ...FILTROS_VACIOS };
      this.aplicarCambioEnStands(nuevos);
      this.estado.seleccionadoId = editado.id;
      this.estado.seleccionados = new Set([editado.id]);
      this.estado.anclaSeleccion = editado.id;
      this.renderizar();
      await this.refrescarHistorial();
      const sinCoordenadas = !tieneCoordenadas(editado);
      this.registro.info(
        `Stand ${editado.designador} añadido${sinCoordenadas ? ' sin coordenadas' : ''}.`,
      );
      if (sinCoordenadas) {
        this.registro.aviso(
          `El stand ${editado.designador} no tiene coordenadas: está en el listado, pero no se muestra en el mapa.`,
        );
        this.toasts.mostrar(
          `Stand ${editado.designador} añadido sin coordenadas (aviso)`,
          'aviso',
          6500,
        );
      } else {
        this.toasts.mostrar(`Stand ${editado.designador} añadido`, 'exito');
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo añadir el stand ${editado.designador}: ${mensaje}`);
      throw new Error(mensaje);
    } finally {
      this.marcarCargando(false);
    }
  }

  private editarStand(id: string): void {
    if (this.estado.cargando) return;
    this.salirModoGeometria();
    const stand = this.estado.stands.find((candidato) => candidato.id === id);
    if (stand === undefined) return;
    const otrosDesignadores = this.estado.stands
      .filter((candidato) => candidato.id !== id)
      .map((candidato) => candidato.designador);
    this.dialogoEditor.abrir(stand, {
      icao: this.estado.aeropuerto,
      otrosDesignadores,
      alGuardar: (editado) => this.guardarStandEditado(editado),
      alRegistrar: (mensaje) => this.registro.info(mensaje),
    });
  }

  // Valida, guarda en disco y aplica el stand editado. Si el guardado falla, lanza
  // el error (el editor lo muestra) y no se cambia nada en memoria.
  private async guardarStandEditado(editado: Stand): Promise<void> {
    if (this.estado.cargando) throw new Error('Hay otra operación en curso. Espera a que termine.');
    const { aeropuerto, stands } = this.estado;
    if (editado.icao !== aeropuerto) throw new Error(`El stand no pertenece a ${aeropuerto}.`);
    const anterior = stands.find((candidato) => candidato.id === editado.id);
    if (anterior === undefined) throw new Error('El stand ya no existe en la lista actual.');
    const nuevos = stands.map((candidato) => (candidato.id === editado.id ? editado : candidato));
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(aeropuerto, nuevos, `Editar stand ${editado.designador}`);
      this.aplicarCambioEnStands(nuevos);
      await this.refrescarHistorial();
      const cambios = camposCambiados(anterior, editado);
      this.registro.info(
        cambios.length > 0
          ? `Stand ${editado.designador} actualizado (${cambios.join(', ')}).`
          : `Stand ${editado.designador} guardado sin cambios.`,
      );
      if (!tieneCoordenadas(editado)) {
        this.registro.aviso(
          `El stand ${editado.designador} no tiene coordenadas: está en el listado, pero no se muestra en el mapa.`,
        );
        this.toasts.mostrar(
          `Stand ${anterior.designador} guardado sin coordenadas`,
          'aviso',
          6500,
        );
      } else {
        this.toasts.mostrar(`Stand ${anterior.designador} guardado`, 'exito');
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo guardar el stand ${anterior.designador}: ${mensaje}`);
      throw new Error(mensaje);
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Edición masiva (Fase 4) ----------------------------------------------

  private alternarModoMasivo(): void {
    if (this.estado.cargando) return;
    if (!this.estado.hayDatos) {
      this.toasts.mostrar('Carga o importa stands antes de usar la edición masiva', 'aviso', 5000);
      return;
    }
    this.salirModoGeometria();
    const activo = !this.estado.modoMasivo;
    this.estado.modoMasivo = activo;
    this.mapa.activarModoMasivo(activo);
    this.actualizarBotonModoMasivo();
    this.registro.info(
      activo
        ? 'Modo edición masiva activado: arrastra un rectángulo sobre el mapa para seleccionar stands.'
        : 'Modo edición masiva desactivado.',
    );
  }

  private actualizarBotonModoMasivo(): void {
    const activo = this.estado.modoMasivo;
    this.botonModoMasivo.setAttribute('aria-pressed', String(activo));
    this.botonModoMasivo.classList.toggle('boton--activo', activo);
    this.botonModoMasivo.title = activo
      ? 'Modo edición masiva activo: arrastra un rectángulo sobre el mapa. Pulsa para salir.'
      : 'Activa el dibujo de un rectángulo en el mapa para seleccionar stands; también puedes seleccionar con Ctrl/Shift+Clic en la lista o Mayús+Clic en el mapa; con el botón derecho editas los seleccionados';
  }

  private actualizarBotonEditarSeleccion(listo = !this.estado.cargando): void {
    const total = this.estado.seleccionados.size;
    this.botonEditarSeleccion.disabled = !listo || !this.estado.hayDatos || total === 0;
    this.botonEditarSeleccion.textContent =
      total > 0 ? `Editar selección (${total})` : 'Editar selección';
    const visibles = this.ultimaListaVisible.length;
    this.botonSeleccionarVisibles.disabled =
      !listo || !this.estado.hayDatos || visibles === 0;
    this.botonSeleccionarVisibles.textContent =
      visibles > 0 ? `Seleccionar visibles (${visibles})` : 'Seleccionar visibles';
    const enGeometria = this.estado.modoGeometriaId !== null;
    this.botonGeometria.disabled = !listo || total !== 1 || !this.estado.hayDatos;
    this.botonGeometria.textContent = enGeometria ? 'Salir de geometría' : 'Geometría';
    this.botonGeometria.setAttribute('aria-pressed', String(enGeometria));
    this.botonGeometria.classList.toggle('boton--activo', enGeometria);
    this.botonGeometria.title = enGeometria
      ? 'Cancela la edición de geometría en curso'
      : 'Edita en el mapa la posición, el radio o el polígono COORD del stand seleccionado';
  }

  private actualizarBotonesEstado(
    listo = !this.estado.cargando,
    problemasSalud?: readonly ProblemaSalud[],
  ): void {
    this.botonRecargarAip.disabled = !listo || this.estado.urlsAip.length === 0;
    this.botonAnadirStand.disabled = !listo || this.estado.aeropuerto === '';
    this.botonSalud.disabled = !listo || !this.estado.hayDatos;
    const problemas =
      problemasSalud ??
      (this.estado.hayDatos ? analizarSalud(this.estado.stands, this.dbAeronaves) : []);
    const errores = problemas.filter((problema) => problema.severidad === 'error').length;
    const avisos = problemas.length - errores;
    this.botonSalud.textContent = problemas.length > 0 ? `Salud (${problemas.length})` : 'Salud';
    this.botonSalud.title = !this.estado.hayDatos
      ? 'Carga o importa stands para revisar la salud del aeropuerto'
      : `${errores} error${errores === 1 ? '' : 'es'} y ${avisos} aviso${avisos === 1 ? '' : 's'} antes de exportar`;
    this.botonSalud.classList.toggle('boton--alerta', errores > 0);
    const bloqueosNoReciprocos = problemas.filter(
      (problema) => problema.codigo === 'bloqueo-no-reciproco',
    ).length;
    this.botonCorregirBloqueos.disabled = !listo || bloqueosNoReciprocos === 0;
    this.botonCorregirBloqueos.textContent =
      bloqueosNoReciprocos > 0
        ? `Corregir bloqueos (${bloqueosNoReciprocos})`
        : 'Corregir bloqueos';
    this.botonCorregirBloqueos.title = !this.estado.hayDatos
      ? 'Carga o importa stands para corregir bloqueos no recíprocos'
      : bloqueosNoReciprocos === 0
        ? 'No hay bloqueos no recíprocos que corregir'
        : `Corrige ${bloqueosNoReciprocos} bloqueo${bloqueosNoReciprocos === 1 ? '' : 's'} no recíproco${bloqueosNoReciprocos === 1 ? '' : 's'}: añade el bloqueo que falta en el otro sentido (pide confirmación)`;
    this.botonRestaurarOriginales.disabled =
      !listo || !this.estado.hayDatos || this.ultimaListaVisible.length === 0;
    this.botonHistorial.disabled = !listo || this.estado.aeropuerto === '';
    const totalHistorial = this.estado.historial.length;
    this.botonHistorial.textContent =
      totalHistorial > 0 ? `Historial (${totalHistorial})` : 'Historial';
    this.botonDeshacer.disabled = !listo || totalHistorial === 0;
    this.actualizarBotonEditarSeleccion(listo);
  }

  private async refrescarDatosAeropuerto(icao: string): Promise<void> {
    const [urls, historial, movimientos] = await Promise.all([
      window.standdeck.obtenerUrlsAip(icao).catch(() => [] as string[]),
      window.standdeck.obtenerHistorial(icao).catch(() => [] as EntradaHistorial[]),
      window.standdeck.obtenerMovimientosHistorial(icao).catch(() => [] as MovimientoHistorial[]),
    ]);
    if (this.estado.aeropuerto !== icao) return;
    this.estado.urlsAip = urls;
    this.estado.historial = historial;
    this.estado.movimientos = movimientos;
    this.actualizarBotonesEstado();
  }

  private async refrescarHistorial(): Promise<void> {
    const icao = this.estado.aeropuerto;
    if (icao === '') return;
    const [historial, movimientos] = await Promise.all([
      window.standdeck.obtenerHistorial(icao).catch(() => [] as EntradaHistorial[]),
      window.standdeck.obtenerMovimientosHistorial(icao).catch(() => [] as MovimientoHistorial[]),
    ]);
    if (this.estado.aeropuerto !== icao) return;
    this.estado.historial = historial;
    this.estado.movimientos = movimientos;
    if (this.estado.modoGeometriaId === null) this.actualizarBotonesEstado();
  }

  // Selecciona todos los stands del aeropuerto con esos valores en el campo,
  // aunque un filtro los oculte en el mapa y en la lista, y abre la edición
  // masiva.
  private abrirEdicionMasivaGrupo(campo: CampoGrupo, valores: readonly string[]): void {
    if (this.estado.cargando) return;
    const ids = idsDeStandsConValores(this.estado.stands, campo, valores);
    if (ids.length === 0) return;
    this.estado.seleccionados = new Set(ids);
    this.estado.seleccionadoId = ids[0] ?? null;
    this.estado.anclaSeleccion = ids[0] ?? null;
    this.registro.info(
      `Grupo ${NOMBRE_CAMPO_GRUPO[campo]} ${valores.join(', ')}: ${ids.length} stand${ids.length === 1 ? '' : 's'} seleccionado${ids.length === 1 ? '' : 's'} para edición masiva.`,
    );
    this.renderizar();
    this.abrirEdicionMasiva();
  }

  private abrirEdicionMasiva(): void {
    if (this.estado.cargando) return;
    const seleccionados = this.estado.stands.filter((stand) =>
      this.estado.seleccionados.has(stand.id),
    );
    if (seleccionados.length === 0) {
      this.toasts.mostrar('Selecciona uno o varios stands para editarlos en masa', 'aviso', 4500);
      return;
    }
    const ids = new Set(seleccionados.map((stand) => stand.id));
    this.dialogoMasivo.abrir(seleccionados, {
      alAplicar: (cambios) => this.guardarEdicionMasiva(ids, cambios),
    });
  }

  private async guardarEdicionMasiva(
    ids: ReadonlySet<string>,
    cambios: CambiosMasivos,
  ): Promise<string[]> {
    if (this.estado.cargando) return ['Hay otra operación en curso. Espera a que termine.'];
    const { aeropuerto, stands } = this.estado;
    let db: AircraftDatabase | null = null;
    try {
      db = await window.standdeck.aircraftDb.get();
    } catch {
      db = null;
    }
    const resultado = aplicarEdicionMasiva(stands, ids, cambios, db);
    if (resultado.errores.length > 0) return resultado.errores;
    if (resultado.modificados === 0) {
      this.registro.info('Edición masiva sin cambios: los stands seleccionados ya tenían esos valores.');
      this.toasts.mostrar('Sin cambios: los stands ya tenían esos valores', 'aviso', 4500);
      return [];
    }
    const campos = CAMPOS_EDICION_MASIVA.filter((campo) => cambios[campo] !== undefined);
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(
        aeropuerto,
        resultado.stands,
        `Edición masiva (${resultado.modificados} stands)`,
      );
      this.aplicarCambioEnStands(resultado.stands);
      await this.refrescarHistorial();
      this.registro.info(
        `Edición masiva aplicada a ${resultado.modificados} stands (${campos.join(', ')}).`,
      );
      this.toasts.mostrar(
        `Edición masiva aplicada a ${resultado.modificados} stand${resultado.modificados === 1 ? '' : 's'}`,
        'exito',
      );
      return [];
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo aplicar la edición masiva: ${mensaje}`);
      this.toasts.mostrar(`No se pudo aplicar la edición masiva: ${mensaje}`, 'error', 7000);
      return [`No se pudo guardar: ${mensaje}`];
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Configuración de la carpeta de exportación y exportación GRPlugin ---

  private actualizarBarraConfiguracion(): void {
    const ruta = this.configuracion.carpetaExportacion;
    if (ruta === null) {
      this.textoCarpetaExportacion.textContent = 'Sin carpeta seleccionada';
      this.textoCarpetaExportacion.title =
        'Elige la carpeta donde se guardarán las exportaciones GRPlugin, una subcarpeta por ICAO';
      this.botonCambiarCarpetaExportacion.textContent = 'Elegir carpeta…';
      this.botonExportar.title =
        'Exporta los stands en formato GRpluginStands.txt; la primera vez pedirá la carpeta de exportación';
    } else {
      this.textoCarpetaExportacion.textContent = ruta;
      this.textoCarpetaExportacion.title = `Carpeta de exportación: ${ruta}`;
      this.botonCambiarCarpetaExportacion.textContent = 'Cambiar carpeta…';
      this.botonExportar.title = `Exporta los stands a ${ruta}\\{ICAO}\\ en formato GRpluginStands.txt`;
    }
  }

  private async cambiarCarpetaExportacion(): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const configuracion = await window.standdeck.seleccionarCarpetaExportacion();
      if (configuracion === null) {
        this.registro.info('Selección de carpeta de exportación cancelada.');
        return;
      }
      this.configuracion = configuracion;
      this.actualizarBarraConfiguracion();
      this.registro.info(
        `Carpeta de exportación configurada: ${configuracion.carpetaExportacion ?? ''}.`,
      );
      this.toasts.mostrar('Carpeta de exportación actualizada', 'exito', 4500);
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo configurar la carpeta de exportación: ${mensaje}`);
      this.toasts.mostrar(`No se pudo configurar la carpeta de exportación: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async exportarGrPlugin(): Promise<void> {
    if (this.estado.cargando) return;
    const icao = this.estado.aeropuerto;
    if (!this.estado.hayDatos) {
      this.registro.aviso(`No hay stands guardados para ${icao}: no hay nada que exportar.`);
      return;
    }
    const activos = this.estado.stands.filter((stand) => stand.activo !== false);
    if (activos.length === 0) {
      this.registro.aviso(`No hay stands activos para exportar en ${icao}: activa al menos un stand.`);
      this.toasts.mostrar('No hay stands activos para exportar', 'aviso', 5000);
      return;
    }
    const problemas = analizarSalud(activos, this.dbAeronaves);
    const errores = problemas.filter((problema) => problema.severidad === 'error');
    if (errores.length > 0) {
      const texto = `${errores.length} error${errores.length === 1 ? '' : 'es'}`;
      this.registro.error(`Exportación de ${icao} detenida: ${texto} en la salud del aeropuerto.`);
      this.toasts.mostrar(`No se puede exportar: ${texto} en la salud del aeropuerto`, 'error', 6500);
      this.abrirSalud(`No se puede exportar todavía: hay ${texto}.`);
      return;
    }
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      const resultado = await window.standdeck.exportarGrPlugin(icao);
      if (resultado === null) {
        this.registro.aviso(
          `Exportación GRPlugin de ${icao} cancelada: no se eligió carpeta de exportación.`,
        );
        this.toasts.mostrar('Exportación cancelada: falta elegir la carpeta de exportación', 'aviso', 5000);
        return;
      }
      this.configuracion = { ...this.configuracion, carpetaExportacion: resultado.carpetaExportacion };
      this.actualizarBarraConfiguracion();
      this.registro.info(
        `Exportación GRPlugin de ${resultado.icao}: ${resultado.stands} stands en ${resultado.ruta}.`,
      );
      this.toasts.mostrar(`Exportado GRPlugin de ${icao}: ${resultado.fichero}`, 'exito', 6000);
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo exportar ${icao} a GRPlugin: ${mensaje}`);
      this.toasts.mostrar(`No se pudo exportar a GRPlugin: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Exportación conjunta: varios aeropuertos en un único GRpluginStands.txt ---

  private async abrirExportarVarios(): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    try {
      const aeropuertos = await window.standdeck.listarAeropuertosExportables();
      const validos = aeropuertos.filter((aeropuerto) => aeropuerto.problema === null && aeropuerto.stands > 0);
      if (validos.length === 0) {
        this.registro.aviso('No hay aeropuertos con stands guardados para exportar en un archivo conjunto.');
        this.toasts.mostrar('No hay aeropuertos con stands guardados para exportar', 'aviso', 5000);
        return;
      }
      this.dialogoExportarVarios.abrir(aeropuertos, (icaos) => {
        void this.exportarVariosGrPlugin(icaos);
      });
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudieron listar los aeropuertos para exportar: ${mensaje}`);
      this.toasts.mostrar(`No se pudieron listar los aeropuertos: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async exportarVariosGrPlugin(icaos: readonly string[]): Promise<void> {
    if (this.estado.cargando || icaos.length === 0) return;
    const lista = icaos.join(', ');
    this.salirModoGeometria();
    this.marcarCargando(true);
    this.registro.info(
      `Exportando ${icaos.length} aeropuerto${icaos.length === 1 ? '' : 's'} en un único GRPlugin (${lista})...`,
    );
    try {
      const resultado = await window.standdeck.exportarVariosGrPlugin([...icaos]);
      if (resultado === null) {
        this.registro.aviso(
          `Exportación GRPlugin conjunta de ${lista} cancelada: no se eligió carpeta de exportación.`,
        );
        this.toasts.mostrar('Exportación cancelada: falta elegir la carpeta de exportación', 'aviso', 5000);
        return;
      }
      this.configuracion = { ...this.configuracion, carpetaExportacion: resultado.carpetaExportacion };
      this.actualizarBarraConfiguracion();
      this.registro.info(
        `Exportación GRPlugin conjunta de ${resultado.icaos.join(', ')}: ${resultado.stands} stands en ${resultado.ruta}.`,
      );
      this.toasts.mostrar(
        `Exportados ${resultado.icaos.length} aeropuerto${resultado.icaos.length === 1 ? '' : 's'}: ${resultado.fichero}`,
        'exito',
        6000,
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo exportar el archivo conjunto de GRPlugin: ${mensaje}`);
      this.toasts.mostrar(`No se pudo exportar el archivo conjunto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Comprobación de cambios del AIP de todos los aeropuertos --------------

  private async comprobarAipTodos(): Promise<void> {
    if (this.estado.cargando) return;
    this.marcarCargando(true);
    this.registro.info('Comprobando cambios del AIP de todos los aeropuertos (sin modificar datos)...');
    try {
      const resultado = await window.standdeck.comprobarAipTodos();
      if (resultado.resultados.length === 0) {
        const mensaje = 'No hay aeropuertos con datos ni URL del AIP recordada que comprobar.';
        this.registro.aviso(mensaje);
        this.toasts.mostrar(mensaje, 'aviso', 5500);
        return;
      }
      for (const item of resultado.resultados) {
        if (item.estado === 'cambios') {
          this.registro.aviso(`AIP de ${item.icao}: cambios detectados (${item.mensaje}).`);
        } else if (item.estado === 'error') {
          this.registro.error(`AIP de ${item.icao}: ${item.mensaje}`);
        } else {
          this.registro.info(`AIP de ${item.icao}: ${item.mensaje}`);
        }
      }
      const conCambios = resultado.resultados.filter((item) => item.estado === 'cambios').length;
      this.toasts.mostrar(
        conCambios > 0
          ? `Comprobación del AIP terminada: ${conCambios} aeropuerto${conCambios === 1 ? '' : 's'} con cambios`
          : 'Comprobación del AIP terminada: sin cambios',
        conCambios > 0 ? 'aviso' : 'exito',
        6000,
      );
      this.dialogoComprobacionAip.abrir(resultado, (icao) => {
        void this.revisarAeropuertoDesdeComprobacion(icao);
      });
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo comprobar el AIP de todos los aeropuertos: ${mensaje}`);
      this.toasts.mostrar(`No se pudo comprobar el AIP de todos los aeropuertos: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // Abre la revisión de un aeropuerto con cambios: lo selecciona si hace falta y
  // recarga su AIP desde las URL recordadas (el flujo normal abre el diálogo de revisión).
  private async revisarAeropuertoDesdeComprobacion(icao: string): Promise<void> {
    if (this.estado.cargando) return;
    if (![...this.selectorAeropuerto.options].some((opcion) => opcion.value === icao)) {
      this.registro.aviso(`El aeropuerto ${icao} no está en el selector; no se puede abrir su revisión.`);
      return;
    }
    if (this.selectorAeropuerto.value !== icao) {
      this.selectorAeropuerto.value = icao;
      await this.cargarAeropuerto(icao);
    }
    if (this.estado.aeropuerto !== icao) return;
    if (this.estado.urlsAip.length === 0) {
      this.registro.aviso(`No hay URL del AIP recordada para ${icao}; no se puede abrir la revisión.`);
      return;
    }
    const urls = [...this.estado.urlsAip];
    await this.cargarAip(icao, () => window.standdeck.cargarAipUrl(icao, urls));
  }

  // --- Reset del aeropuerto -------------------------------------------------

  private resetearAeropuerto(): void {
    if (this.estado.cargando || !this.estado.hayDatos) return;
    const { aeropuerto, stands } = this.estado;
    this.dialogoConfirmacion.abrir({
      titulo: `Reset de ${aeropuerto}`,
      mensaje:
        `Se borrarán los ${stands.length} stands guardados de ${aeropuerto}, los originales de GRPlugin ` +
        'y el historial de cambios (stands.json, grplugin-original.json, grplugin-global.json e historial). ' +
        'Se conservan el AIP original (aip-original.json), las exportaciones, la caché del AIP y las URL recordadas. ' +
        'Esta acción no se puede deshacer.',
      textoConfirmar: 'Reset aeropuerto',
      destructivo: true,
      alConfirmar: () => {
        void this.confirmarResetAeropuerto();
      },
    });
  }

  private async confirmarResetAeropuerto(): Promise<void> {
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    this.marcarCargando(true);
    try {
      await window.standdeck.resetearAeropuerto(aeropuerto);
      this.aplicarCambioEnStands([]);
      await this.refrescarDatosAeropuerto(aeropuerto);
      this.registro.info(
        `Reset de ${aeropuerto} completado: se han borrado ${stands.length} stands, los datos GRPlugin y el historial; ` +
          'se conservan el AIP original, las exportaciones, la caché y las URL recordadas.',
      );
      this.toasts.mostrar(`Aeropuerto ${aeropuerto} reseteado`, 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo resetear ${aeropuerto}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo resetear el aeropuerto: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Carpeta de datos -----------------------------------------------------

  private async abrirCarpetaDatos(): Promise<void> {
    try {
      const icao = this.estado.aeropuerto.trim();
      await window.standdeck.abrirCarpetaDatos(icao === '' ? undefined : icao);
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(mensaje);
      this.toasts.mostrar(mensaje, 'error', 6000);
    }
  }

  // --- Selección, orden y filtros -------------------------------------------

  private seleccionar(
    id: string,
    origen: 'mapa' | 'lista',
    ctrlOMeta = false,
    shift = false,
  ): void {
    if (!this.estado.stands.some((stand) => stand.id === id)) return;
    const anteriores = this.estado.seleccionados;
    const antes = anteriores.size;

    // Mayús+Clic en el mapa: añade el stand a la selección actual.
    if (shift && origen === 'mapa') {
      if (!anteriores.has(id)) {
        const conjunto = new Set(anteriores);
        conjunto.add(id);
        this.estado.seleccionados = conjunto;
        this.estado.seleccionadoId = id;
        this.estado.anclaSeleccion = id;
        this.renderizar();
      }
      this.registro.info(
        `${this.estado.seleccionados.size} stands seleccionados (Mayús+Clic en el mapa).`,
      );
      return;
    }

    // Mayús+Clic en la lista: rango entre el ancla y la fila pulsada.
    if (shift && origen === 'lista' && this.estado.anclaSeleccion !== null) {
      const ids = this.ultimaListaVisible.map((stand) => stand.id);
      const desde = ids.indexOf(this.estado.anclaSeleccion);
      const hasta = ids.indexOf(id);
      if (desde !== -1 && hasta !== -1) {
        const inicio = Math.min(desde, hasta);
        const fin = Math.max(desde, hasta);
        const rango = ids.slice(inicio, fin + 1);
        this.estado.seleccionados = ctrlOMeta
          ? new Set([...this.estado.seleccionados, ...rango])
          : new Set(rango);
        this.estado.seleccionadoId = id;
        this.renderizar();
        this.registro.info(
          `${this.estado.seleccionados.size} stands seleccionados (selección múltiple).`,
        );
        return;
      }
    }

    // Ctrl/Cmd+Clic: añade o quita la fila de la selección.
    if (ctrlOMeta) {
      const conjunto = new Set(this.estado.seleccionados);
      if (conjunto.has(id)) {
        conjunto.delete(id);
        const actual = this.estado.seleccionadoId;
        if (actual === null || !conjunto.has(actual)) {
          const restantes = [...conjunto];
          this.estado.seleccionadoId = restantes[restantes.length - 1] ?? null;
        }
        this.estado.anclaSeleccion = null;
      } else {
        conjunto.add(id);
        this.estado.seleccionadoId = id;
        this.estado.anclaSeleccion = id;
      }
      this.estado.seleccionados = conjunto;
    } else {
      this.estado.seleccionados = new Set([id]);
      this.estado.seleccionadoId = id;
      this.estado.anclaSeleccion = id;
    }

    this.renderizar();
    if (origen === 'lista' && !ctrlOMeta) this.mapa.centrarEn(id);
    if (!ctrlOMeta && !shift) {
      if (antes !== 1 || !anteriores.has(id)) {
        this.registro.info(`Stand ${this.etiquetaStand(id)} seleccionado.`);
      }
    } else {
      this.registro.info(
        `${this.estado.seleccionados.size} stands seleccionados (selección múltiple).`,
      );
    }
  }

  // Menú contextual (botón derecho) sobre un stand del mapa o de la lista.
  private abrirContextoStand(id: string, origen: 'mapa' | 'lista', evento: MouseEvent): void {
    if (this.estado.cargando) return;
    if (!this.estado.stands.some((stand) => stand.id === id)) return;
    evento.preventDefault();
    if (!this.estado.seleccionados.has(id)) {
      this.seleccionar(id, origen, false, false);
    }
    const total = this.estado.seleccionados.size;
    const texto = total === 1 ? 'Editar stand seleccionado' : `Editar ${total} stands seleccionados`;
    this.menuContextual.innerHTML = `<button type="button" class="menu-contextual__item" role="menuitem" data-accion="editar-seleccionados">${escaparHtml(texto)}</button>`;
    this.menuContextual.style.left = `${evento.clientX}px`;
    this.menuContextual.style.top = `${evento.clientY}px`;
    this.menuContextual.hidden = false;
    const rect = this.menuContextual.getBoundingClientRect();
    const left = Math.max(4, Math.min(evento.clientX, window.innerWidth - rect.width - 8));
    const top = Math.max(4, Math.min(evento.clientY, window.innerHeight - rect.height - 8));
    this.menuContextual.style.left = `${left}px`;
    this.menuContextual.style.top = `${top}px`;
    this.menuContextual.querySelector<HTMLButtonElement>('button')?.focus();
  }

  private cerrarMenuContextual(): void {
    if (this.menuContextual.hidden) return;
    this.menuContextual.hidden = true;
    this.menuContextual.innerHTML = '';
  }

  private seleccionarRectangulo(ids: readonly string[]): void {
    const validos = ids.filter((id) => this.estado.stands.some((stand) => stand.id === id));
    this.estado.seleccionados = new Set(validos);
    this.estado.seleccionadoId = validos[0] ?? null;
    this.estado.anclaSeleccion = validos[0] ?? null;
    this.renderizar();
    if (validos.length === 0) {
      this.registro.aviso('El rectángulo no contiene stands visibles.');
      this.toasts.mostrar('El rectángulo no contiene stands visibles', 'aviso', 5000);
      return;
    }
    this.registro.info(`${validos.length} stands seleccionados con el rectángulo.`);
    this.abrirEdicionMasiva();
  }

  private etiquetaStand(id: string): string {
    const stand = this.estado.stands.find((candidato) => candidato.id === id);
    return stand ? `${stand.icao} ${stand.designador}` : id;
  }

  private ordenarPor(campo: CampoOrden): void {
    if (!esCampoOrden(campo)) return;
    const actual = this.estado.orden;
    const direccion = actual.campo === campo && actual.direccion === 'asc' ? 'desc' : 'asc';
    this.estado.orden = { campo, direccion };
    this.renderizar();
  }

  private actualizarFiltros(cambios: Partial<Filtros>): void {
    this.estado.filtros = { ...this.estado.filtros, ...cambios };
    this.renderizar();
  }

  // Campo de agrupación asociado a la opción del desplegable de tema del mapa.
  private campoGrupoDeSeleccion(seleccion: SeleccionTemaMapa): CampoGrupo | null {
    if (seleccion === 'grupoCallsign') return 'callsign';
    if (seleccion === 'grupoAdep') return 'adep';
    if (seleccion === 'grupoNotCallsign') return 'notCallsign';
    return null;
  }

  private leerLetrasFiltro(grupo: HTMLElement, permitidas: readonly string[]): string {
    const marcadas = new Set(
      [...grupo.querySelectorAll<HTMLInputElement>('input[type=checkbox]:checked')].map(
        (casilla) => casilla.value,
      ),
    );
    return permitidas.filter((letra) => marcadas.has(letra)).join('');
  }

  private sincronizarFiltrosLetras(): void {
    const marcar = (grupo: HTMLElement, letras: string): void => {
      const activas = new Set(letras.toUpperCase().split(''));
      for (const casilla of grupo.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) {
        casilla.checked = activas.has(casilla.value);
      }
    };
    marcar(this.filtroWtc, this.estado.filtros.wtc);
    marcar(this.filtroUse, this.estado.filtros.use);
    marcar(this.filtroEnginetype, this.estado.filtros.engineType);
    const prioridad =
      this.estado.filtros.prioridad === '' ? '' : String(this.estado.filtros.prioridad);
    for (const casilla of this.filtroPrioridad.querySelectorAll<HTMLInputElement>(
      'input[type=checkbox]',
    )) {
      casilla.checked = casilla.value === prioridad;
    }
  }

  private vaciarControlesFiltros(): void {
    for (const control of [
      this.buscadorDesignador,
      this.filtroRampa,
      this.filtroMaxAcft,
      this.filtroCodeMin,
      this.filtroCodeMax,
      this.filtroSalida,
      this.filtroSchengen,
      this.filtroCallsign,
      this.filtroNotAdep,
    ]) {
      control.value = '';
    }
    this.sincronizarFiltrosLetras();
  }

  private limpiarFiltros(): void {
    this.estado.filtros = { ...FILTROS_VACIOS };
    this.vaciarControlesFiltros();
    this.renderizar();
  }

  // Ordena y filtra el estado y lo vuelca en la lista y el mapa.
  private renderizar(): void {
    const { stands, filtros, orden, seleccionadoId, seleccionados, aeropuerto, hayDatos } =
      this.estado;
    const filtrados = ordenarStands(filtrarStands(stands, filtros), orden);
    this.ultimaListaVisible = filtrados;

    if (this.estado.modoGeometriaId !== null) {
      const idGeometria = this.estado.modoGeometriaId;
      const sigueVisible =
        seleccionados.size === 1 &&
        seleccionados.has(idGeometria) &&
        filtrados.some((stand) => stand.id === idGeometria);
      if (!sigueVisible) this.salirModoGeometria();
    }
    if (this.estado.modoPosicionId !== null) {
      const idPosicion = this.estado.modoPosicionId;
      const sigueVisible =
        seleccionados.size === 1 &&
        seleccionados.has(idPosicion) &&
        filtrados.some((stand) => stand.id === idPosicion);
      if (!sigueVisible) this.cancelarSeleccionPosicion();
    }

    const vacio = hayDatos
      ? undefined
      : `Sin stands guardados para ${aeropuerto}.\nCarga el AIP (HTML o PDF) o importa un fichero GRPlugin (.txt).`;
    const problemasSalud = stands.length > 0 ? analizarSalud(stands, this.dbAeronaves) : [];
    const alertas = new Map<string, 'error' | 'aviso'>();
    // Sin coordenadas se marca en rojo, aunque en Salud sea un aviso.
    for (const stand of stands) {
      if (!tieneCoordenadas(stand)) alertas.set(stand.id, 'error');
    }
    for (const problema of problemasSalud) {
      if (alertas.get(problema.standId) === 'error') continue;
      alertas.set(problema.standId, problema.severidad === 'error' ? 'error' : 'aviso');
    }
    this.lista.render(
      filtrados,
      stands.length,
      seleccionados,
      seleccionadoId,
      orden,
      vacio,
      alertas,
    );
    const tema = resolverTemaMapa(filtros, this.estado.temaMapa);
    const campoGrupo = this.campoGrupoDeSeleccion(this.estado.temaMapa);
    const grupos =
      campoGrupo !== null ? crearGruposMapa(filtrados, stands, [campoGrupo]) : null;
    this.gruposMapa = grupos ?? [];
    this.selectorTemaMapa.value = this.estado.temaMapa;
    this.mapa.setVisibles(new Set(filtrados.map((stand) => stand.id)));
    this.mapa.setTema(tema);
    this.mapa.setGruposMapa(grupos);
    this.mapa.setSeleccionados(seleccionados);
    this.actualizarLeyendaMapa(tema, stands, filtrados, grupos, campoGrupo);
    this.actualizarBotonesEstado(!this.estado.cargando, problemasSalud);
  }

  private actualizarLeyendaMapa(
    tema: TemaMapa,
    stands: readonly Stand[],
    filtrados: readonly Stand[],
    grupos: readonly GrupoMapa[] | null,
    campoGrupo: CampoGrupo | null,
  ): void {
    if (grupos !== null && campoGrupo !== null) {
      const nombre = NOMBRE_CAMPO_GRUPO[campoGrupo];
      this.leyendaTitulo.textContent =
        campoGrupo === 'callsign' ? 'Indicativos comunes' : `${nombre} comunes`;
      const items = grupos.map((grupo, indice) => {
        const texto = grupo.valores.join(', ');
        return `<button type="button" class="leyenda__item leyenda__item--grupo" data-grupo-indicativos="${indice}" title="Selecciona todos los stands con ${escaparHtml(nombre)} ${escaparHtml(texto)} y abre la edición masiva"><i class="leyenda__punto" style="background:${grupo.color}"></i>${escaparHtml(texto)} <span class="leyenda__cuenta">(${grupo.ids.length})</span></button>`;
      });
      const sinDatos = filtrados.filter((stand) =>
        stand[campoGrupo].every((valor) => valor.trim() === ''),
      ).length;
      if (sinDatos > 0) {
        const etiqueta = campoGrupo === 'callsign' ? 'Sin indicativos' : `Sin ${nombre}`;
        items.push(
          `<span class="leyenda__item" title="${sinDatos} stands sin ${nombre}"><i class="leyenda__punto" style="background:#94a3b8"></i>${etiqueta} <span class="leyenda__cuenta">(${sinDatos})</span></span>`,
        );
      }
      this.leyendaItems.innerHTML =
        items.length === 0
          ? '<span class="leyenda__vacio">Sin stands visibles</span>'
          : items.join('');
      return;
    }
    const leyenda = crearLeyendaTema(tema, stands, filtrados);
    this.leyendaTitulo.textContent = leyenda.titulo;
    this.leyendaItems.innerHTML =
      leyenda.categorias.length === 0
        ? '<span class="leyenda__vacio">Sin stands visibles</span>'
        : leyenda.categorias
            .map(
              (categoria) =>
                `<span class="leyenda__item"><i class="leyenda__punto" style="background:${categoria.color}"></i>${escaparHtml(categoria.etiqueta)}</span>`,
            )
            .join('');
  }

  // --- Selección de visibles y búsqueda rápida -----------------------------

  private seleccionarVisibles(): void {
    if (this.estado.cargando) return;
    const visibles = this.ultimaListaVisible;
    if (visibles.length === 0) {
      this.toasts.mostrar('No hay stands visibles con los filtros actuales', 'aviso', 4500);
      return;
    }
    this.salirModoGeometria();
    const ids = visibles.map((stand) => stand.id);
    this.estado.seleccionados = new Set(ids);
    this.estado.seleccionadoId = ids[0] ?? null;
    this.estado.anclaSeleccion = ids[0] ?? null;
    this.renderizar();
    this.registro.info(`${ids.length} stands visibles seleccionados (selección múltiple).`);
  }

  // --- Salud del aeropuerto -------------------------------------------------

  private abrirSalud(avisoPrevio = ''): void {
    if (!this.estado.hayDatos) return;
    const problemas = analizarSalud(this.estado.stands, this.dbAeronaves);
    const errores = problemas.filter((problema) => problema.severidad === 'error').length;
    const avisos = problemas.length - errores;
    if (avisoPrevio === '') {
      this.registro.info(
        `Salud de ${this.estado.aeropuerto}: ${errores} error${errores === 1 ? '' : 'es'}, ` +
          `${avisos} aviso${avisos === 1 ? '' : 's'}.`,
      );
    }
    this.dialogoSalud.abrir(problemas, (standId) => this.editarStand(standId), avisoPrevio);
  }

  // --- Corrección de bloqueos no recíprocos -------------------------------

  private solicitarCorregirBloqueos(): void {
    if (this.estado.cargando || !this.estado.hayDatos) return;
    const resultado = corregirBloqueosNoReciprocos(this.estado.stands);
    const total = resultado.correcciones.length;
    if (total === 0) {
      this.registro.info('Corrección de bloqueos no recíprocos: no hay nada que corregir.');
      this.toasts.mostrar('No hay bloqueos no recíprocos que corregir', 'aviso', 4500);
      return;
    }
    const maxLista = 20;
    const lineas = resultado.correcciones
      .slice(0, maxLista)
      .map(
        (correccion) =>
          `• ${correccion.designador} pasará a bloquear a ${correccion.bloqueaA}.`,
      );
    if (total > maxLista) lineas.push(`… y ${total - maxLista} más.`);
    this.dialogoConfirmacion.abrir({
      titulo: 'Corregir bloqueos no recíprocos',
      mensaje:
        `${total} bloqueo${total === 1 ? '' : 's'} no recíproco${total === 1 ? '' : 's'}: ` +
        'un stand bloquea a otro y el otro no lo bloquea a él. Se añadirá el bloqueo que falta en el otro sentido.\n\n' +
        lineas.join('\n'),
      textoConfirmar: 'Corregir bloqueos',
      alConfirmar: () => {
        void this.confirmarCorregirBloqueos();
      },
    });
  }

  private async confirmarCorregirBloqueos(): Promise<void> {
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    if (aeropuerto === '' || !this.estado.hayDatos) return;
    const resultado = corregirBloqueosNoReciprocos(stands);
    const total = resultado.correcciones.length;
    if (total === 0) {
      this.toasts.mostrar('No hay bloqueos no recíprocos que corregir', 'aviso', 4500);
      return;
    }
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(
        aeropuerto,
        resultado.stands,
        `Corregir bloqueos no recíprocos (${total} ${total === 1 ? 'cambio' : 'cambios'})`,
      );
      this.aplicarCambioEnStands(resultado.stands);
      await this.refrescarHistorial();
      const detalle = resultado.correcciones
        .slice(0, 8)
        .map((correccion) => `${correccion.designador} bloquea a ${correccion.bloqueaA}`)
        .join('; ');
      this.registro.info(
        `Bloqueos no recíprocos corregidos en ${aeropuerto}: ${total} bloqueo${total === 1 ? '' : 's'} añadido${total === 1 ? '' : 's'} en el otro sentido (${detalle}${total > 8 ? '; …' : ''}).`,
      );
      this.toasts.mostrar(
        `Bloqueos no recíprocos corregidos (${total} ${total === 1 ? 'cambio' : 'cambios'})`,
        'exito',
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudieron corregir los bloqueos no recíprocos: ${mensaje}`);
      this.toasts.mostrar(
        `No se pudieron corregir los bloqueos no recíprocos: ${mensaje}`,
        'error',
        7000,
      );
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Historial de cambios -------------------------------------------------

  private async abrirHistorial(): Promise<void> {
    if (this.estado.cargando || this.estado.aeropuerto === '') return;
    const icao = this.estado.aeropuerto;
    try {
      const [entradas, movimientos] = await Promise.all([
        window.standdeck.obtenerHistorial(icao),
        window.standdeck.obtenerMovimientosHistorial(icao),
      ]);
      if (this.estado.aeropuerto !== icao) return;
      this.estado.historial = entradas;
      this.estado.movimientos = movimientos;
      this.actualizarBotonesEstado();
      this.dialogoHistorial.abrir(
        icao,
        entradas,
        movimientos,
        (id) => this.restaurarVersionHistorial(id),
        () => this.deshacerUltimoCambio(),
        () => this.solicitarEliminarHistorial(),
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo cargar el historial de ${icao}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo cargar el historial: ${mensaje}`, 'error', 7000);
    }
  }

  private solicitarEliminarHistorial(): Promise<string | null> {
    if (this.estado.cargando || this.estado.aeropuerto === '') return Promise.resolve(null);
    const icao = this.estado.aeropuerto;
    this.dialogoConfirmacion.abrir({
      titulo: `Eliminar historial de ${icao}`,
      mensaje:
        `Se borrarán todas las copias anteriores y los movimientos del historial de ${icao}. ` +
        'Los stands actuales no se modifican ni se revierten. Esta acción no se puede deshacer.',
      textoConfirmar: 'Eliminar historial',
      destructivo: true,
      alConfirmar: () => {
        void this.confirmarEliminarHistorial(icao);
      },
    });
    return Promise.resolve(null);
  }

  private async confirmarEliminarHistorial(icao: string): Promise<void> {
    if (this.estado.cargando || this.estado.aeropuerto !== icao) return;
    try {
      await window.standdeck.eliminarHistorial(icao);
      await this.refrescarHistorial();
      if (this.dialogoHistorial.abierto()) {
        this.dialogoHistorial.actualizar(this.estado.historial, this.estado.movimientos);
        this.dialogoHistorial.mostrarError(null);
      }
      this.registro.info(
        `Historial de cambios de ${icao} eliminado; los stands actuales no se modifican.`,
      );
      this.toasts.mostrar('Historial de cambios eliminado', 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo eliminar el historial de ${icao}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo eliminar el historial: ${mensaje}`, 'error', 7000);
      if (this.dialogoHistorial.abierto()) this.dialogoHistorial.mostrarError(mensaje);
    }
  }

  private async restaurarVersionHistorial(id: string): Promise<string | null> {
    if (this.estado.cargando) return 'Hay otra operación en curso. Espera a que termine.';
    const icao = this.estado.aeropuerto;
    this.salirModoGeometria();
    try {
      const resultado = await window.standdeck.restaurarHistorial(icao, id);
      if (this.estado.aeropuerto !== icao) return null;
      this.aplicarCambioEnStands(resultado.stands);
      await this.refrescarHistorial();
      if (this.dialogoHistorial.abierto()) {
        this.dialogoHistorial.actualizar(this.estado.historial, this.estado.movimientos);
      }
      this.registro.info(
        `Versión restaurada: ${resultado.entrada.stands} stands (cambio posterior: ${resultado.entrada.motivo}).`,
      );
      this.toasts.mostrar('Versión restaurada', 'exito');
      return null;
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo restaurar la versión: ${mensaje}`);
      this.toasts.mostrar(`No se pudo restaurar la versión: ${mensaje}`, 'error', 7000);
      return mensaje;
    }
  }

  private async deshacerUltimoCambio(): Promise<string | null> {
    if (this.estado.cargando || this.estado.aeropuerto === '') return null;
    const icao = this.estado.aeropuerto;
    this.salirModoGeometria();
    try {
      const resultado = await window.standdeck.deshacerUltimoCambio(icao);
      if (this.estado.aeropuerto !== icao) return null;
      this.aplicarCambioEnStands(resultado.stands);
      await this.refrescarHistorial();
      if (this.dialogoHistorial.abierto()) {
        this.dialogoHistorial.actualizar(this.estado.historial, this.estado.movimientos);
      }
      this.registro.info(
        `Deshecho el último cambio (${resultado.entrada.motivo}): ${resultado.entrada.stands} stands restaurados.`,
      );
      this.toasts.mostrar('Último cambio deshecho', 'exito');
      return null;
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo deshacer el último cambio: ${mensaje}`);
      this.toasts.mostrar(`No se pudo deshacer: ${mensaje}`, 'error', 7000);
      return mensaje;
    }
  }

  // --- Restaurar valores originales ----------------------------------------

  private abrirRestaurarOriginales(): void {
    if (this.estado.cargando || !this.estado.hayDatos) return;
    const visibles = this.ultimaListaVisible;
    if (visibles.length === 0) {
      this.toasts.mostrar('No hay stands visibles con los filtros actuales', 'aviso', 4500);
      return;
    }
    const conAip = visibles.filter((stand) => tieneOriginal(stand, 'aip')).length;
    const conGrplugin = visibles.filter((stand) => tieneOriginal(stand, 'grplugin')).length;
    if (conAip === 0 && conGrplugin === 0) {
      this.registro.info('Restaurar originales: los stands visibles no tienen valores originales guardados.');
      this.toasts.mostrar('Los stands visibles no tienen valores originales guardados', 'aviso', 5000);
      return;
    }
    this.salirModoGeometria();
    this.dialogoRestaurar.abrir(
      this.estado.aeropuerto,
      visibles.length,
      conAip,
      conGrplugin,
      (fuentes) => {
        void this.guardarRestauracionOriginales(fuentes);
      },
    );
  }

  private async guardarRestauracionOriginales(fuentes: readonly FuenteOriginal[]): Promise<void> {
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    const ids = new Set(this.ultimaListaVisible.map((stand) => stand.id));
    const resultado = restaurarOriginalesEnStands(stands, ids, fuentes);
    if (resultado.errores.length > 0) {
      const mensaje = resultado.errores.join(' ');
      this.registro.error(`No se pudieron restaurar los originales: ${mensaje}`);
      this.toasts.mostrar(mensaje, 'error', 7000);
      return;
    }
    if (resultado.modificados === 0) {
      this.registro.info('Restaurar originales sin cambios: los stands visibles ya tenían los valores originales.');
      this.toasts.mostrar('Sin cambios: los stands visibles ya tenían los valores originales', 'aviso', 4500);
      return;
    }
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(
        aeropuerto,
        resultado.stands,
        `Restaurar originales (${resultado.modificados} stands)`,
      );
      this.aplicarCambioEnStands(resultado.stands);
      await this.refrescarHistorial();
      const nombreFuentes = fuentes
        .map((fuente) => (fuente === 'aip' ? 'AIP' : 'GRPlugin'))
        .join(' y ');
      this.registro.info(
        `Restaurados ${resultado.cambios} campos originales (${nombreFuentes}) en ${resultado.modificados} stand${resultado.modificados === 1 ? '' : 's'}.`,
      );
      this.toasts.mostrar(
        `Originales restaurados en ${resultado.modificados} stand${resultado.modificados === 1 ? '' : 's'}`,
        'exito',
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudieron restaurar los originales: ${mensaje}`);
      this.toasts.mostrar(`No se pudieron restaurar los originales: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  // --- Edición de geometría en el mapa -------------------------------------

  private editarGeometriaDesdeMapa(id: string): void {
    if (this.estado.cargando) return;
    if (!this.estado.stands.some((stand) => stand.id === id)) return;
    this.salirModoGeometria();
    this.estado.seleccionados = new Set([id]);
    this.estado.seleccionadoId = id;
    this.estado.anclaSeleccion = id;
    this.renderizar();
    this.mapa.centrarEn(id);
    this.iniciarModoGeometria();
  }

  private iniciarModoGeometria(): void {
    if (this.estado.cargando) return;
    if (this.estado.seleccionados.size !== 1) {
      this.toasts.mostrar('Selecciona un único stand para editar su geometría', 'aviso', 4500);
      return;
    }
    const id = [...this.estado.seleccionados][0];
    if (id === undefined) return;
    const stand = this.estado.stands.find((candidato) => candidato.id === id);
    if (stand === undefined) return;
    if (this.estado.modoMasivo) {
      this.estado.modoMasivo = false;
      this.mapa.activarModoMasivo(false);
      this.actualizarBotonModoMasivo();
    }
    this.estado.modoGeometriaId = id;
    this.geometriaControles.hidden = false;
    this.geometriaStand.textContent = stand.designador;
    this.geometriaRadio.disabled = false;
    this.geometriaRadio.value = String(Math.round(stand.radio * 10) / 10);
    this.geometriaInfo.textContent = '';
    this.geometriaCirculo.hidden = true;
    this.geometriaDibujar.textContent = stand.coord.length >= 3 ? 'Redibujar COORD' : 'Dibujar COORD';
    this.mapa.iniciarGeometria(stand, {
      onCambio: (cambios) => this.actualizarInfoGeometria(cambios),
    });
    this.actualizarBotonEditarSeleccion();
    this.registro.info(
      `Editando geometría de ${stand.designador}: arrastra el marcador o el borde del círculo; puedes dibujar COORD.`,
    );
  }

  private actualizarInfoGeometria(cambios: CambiosGeometria): void {
    if (this.estado.modoGeometriaId === null) return;
    const radio = Math.round(cambios.radio * 10) / 10;
    if (document.activeElement !== this.geometriaRadio) this.geometriaRadio.value = String(radio);
    const esPoligono = cambios.coord.length > 0;
    this.geometriaRadio.disabled = esPoligono;
    this.geometriaCirculo.hidden = !esPoligono;
    this.geometriaDibujar.textContent = esPoligono ? 'Redibujar COORD' : 'Dibujar COORD';
    this.geometriaInfo.textContent = esPoligono
      ? `${cambios.coord.length} vértices COORD`
      : `Lat ${cambios.lat.toFixed(5)} · Lon ${cambios.lon.toFixed(5)} · Radio ${radio} m`;
  }

  private salirModoGeometria(): void {
    this.cancelarSeleccionPosicion();
    if (this.estado.modoGeometriaId === null) return;
    this.estado.modoGeometriaId = null;
    this.mapa.salirGeometria();
    this.geometriaControles.hidden = true;
    this.geometriaInfo.textContent = '';
    this.actualizarBotonEditarSeleccion();
  }

  // --- Seleccionar posición en el mapa -------------------------------------

  // Entra en modo de selección para un stand sin coordenadas: el siguiente clic en
  // el mapa le asigna lat/lon y guarda el cambio.
  private elegirPosicionEnMapa(id: string): void {
    if (this.estado.cargando) return;
    const stand = this.estado.stands.find((candidato) => candidato.id === id);
    if (stand === undefined || tieneCoordenadas(stand)) return;
    this.salirModoGeometria();
    if (this.estado.modoMasivo) {
      this.estado.modoMasivo = false;
      this.mapa.activarModoMasivo(false);
      this.actualizarBotonModoMasivo();
    }
    this.estado.modoPosicionId = id;
    this.estado.seleccionados = new Set([id]);
    this.estado.seleccionadoId = id;
    this.estado.anclaSeleccion = id;
    this.renderizar();
    const centro = buscarAeropuerto(this.estado.aeropuerto);
    if (centro !== undefined) this.mapa.centrarEnPunto(centro.lat, centro.lon);
    this.seleccionPosicionStand.textContent = stand.designador;
    this.seleccionPosicionControles.hidden = false;
    this.mapa.iniciarSeleccionPosicion((lat, lon) => {
      void this.asignarPosicionDesdeMapa(id, lat, lon);
    });
    this.registro.info(
      `Elige la posición de ${stand.designador}: haz clic en el mapa. Pulsa Esc o Cancelar para salir.`,
    );
  }

  // Elección de posición para un alta del resumen de importación: el diálogo se
  // oculta mientras tanto y se reabre con las coordenadas al elegir el punto.
  private iniciarSeleccionMapaParaRevision(
    designador: string,
    alElegir: (lat: number, lon: number) => void,
    alCancelar: () => void,
  ): void {
    this.salirModoGeometria();
    if (this.estado.modoMasivo) {
      this.estado.modoMasivo = false;
      this.mapa.activarModoMasivo(false);
      this.actualizarBotonModoMasivo();
    }
    this.seleccionRevisionMapa = { alElegir, alCancelar };
    this.seleccionPosicionStand.textContent = designador;
    this.seleccionPosicionControles.hidden = false;
    this.mapa.iniciarSeleccionPosicion((lat, lon) => {
      const pendiente = this.seleccionRevisionMapa;
      this.seleccionRevisionMapa = null;
      this.seleccionPosicionControles.hidden = true;
      this.seleccionPosicionStand.textContent = '';
      if (pendiente === null) return;
      this.registro.info(
        `Posición de ${designador} elegida en el mapa (${lat.toFixed(6)}, ${lon.toFixed(6)}).`,
      );
      pendiente.alElegir(lat, lon);
    });
    this.registro.info(
      `Elige la posición de ${designador}: haz clic en el mapa. Pulsa Esc o Cancelar para volver al resumen.`,
    );
  }

  private cancelarSeleccionPosicion(silenciosa = false): void {
    const revision = this.seleccionRevisionMapa;
    const estaba = this.estado.modoPosicionId !== null || revision !== null;
    this.seleccionRevisionMapa = null;
    this.estado.modoPosicionId = null;
    this.mapa.cancelarSeleccionPosicion();
    this.seleccionPosicionControles.hidden = true;
    this.seleccionPosicionStand.textContent = '';
    if (revision !== null) {
      if (!silenciosa) {
        this.registro.info('Selección de posición en el mapa cancelada.');
        revision.alCancelar();
      }
      return;
    }
    if (estaba && !silenciosa) {
      this.registro.info('Selección de posición en el mapa cancelada.');
    }
  }

  private async asignarPosicionDesdeMapa(id: string, lat: number, lon: number): Promise<void> {
    this.cancelarSeleccionPosicion(true);
    if (this.estado.cargando) return;
    const { aeropuerto, stands } = this.estado;
    const stand = stands.find((candidato) => candidato.id === id);
    if (stand === undefined) return;
    const actualizado: Stand = { ...stand, lat, lon };
    const otros = stands.filter((candidato) => candidato.id !== id).map((c) => c.designador);
    const errores = validarStand(actualizado, otros);
    if (errores.length > 0) {
      const mensaje = errores.join(' ');
      this.registro.error(`No se pudo asignar la posición de ${stand.designador}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo asignar la posición: ${mensaje}`, 'error', 7000);
      return;
    }
    const nuevos = stands.map((candidato) =>
      candidato.id === id ? actualizado : candidato,
    );
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(
        aeropuerto,
        nuevos,
        `Asignar posición a ${stand.designador}`,
      );
      this.aplicarCambioEnStands(nuevos);
      await this.refrescarHistorial();
      this.registro.info(
        `Posición de ${stand.designador} asignada desde el mapa (${lat.toFixed(6)}, ${lon.toFixed(6)}).`,
      );
      this.toasts.mostrar(`Posición de ${stand.designador} asignada`, 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo guardar la posición de ${stand.designador}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo guardar la posición: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private async aplicarGeometria(): Promise<void> {
    if (this.estado.cargando) return;
    const id = this.estado.modoGeometriaId;
    if (id === null) return;
    const stand = this.estado.stands.find((candidato) => candidato.id === id);
    const cambios = this.mapa.leerGeometria();
    if (stand === undefined || cambios === null) return;
    if (cambios.coord.length > 0 && cambios.coord.length < 3) {
      const mensaje = 'Un polígono COORD necesita al menos 3 vértices.';
      this.registro.error(mensaje);
      this.toasts.mostrar(mensaje, 'error', 5000);
      return;
    }
    const actualizado: Stand = {
      ...stand,
      lat: cambios.lat,
      lon: cambios.lon,
      radio: cambios.radio,
      coord: cambios.coord,
    };
    const otros = this.estado.stands.filter((candidato) => candidato.id !== id).map((c) => c.designador);
    const errores = validarStand(actualizado, otros);
    if (errores.length > 0) {
      this.registro.error(`No se puede aplicar la geometría de ${stand.designador}: ${errores[0]}`);
      this.toasts.mostrar(`No se puede aplicar: ${errores[0]}`, 'error', 6500);
      return;
    }
    const nuevos = this.estado.stands.map((candidato) =>
      candidato.id === id ? actualizado : candidato,
    );
    const icao = this.estado.aeropuerto;
    this.salirModoGeometria();
    this.marcarCargando(true);
    try {
      await window.standdeck.guardarStands(icao, nuevos, `Editar geometría de ${stand.designador}`);
      this.aplicarCambioEnStands(nuevos);
      await this.refrescarHistorial();
      const detalle =
        cambios.coord.length > 0
          ? `${cambios.coord.length} vértices COORD`
          : `lat ${cambios.lat.toFixed(5)}, lon ${cambios.lon.toFixed(5)}, radio ${Math.round(cambios.radio * 10) / 10} m`;
      this.registro.info(`Geometría de ${stand.designador} actualizada (${detalle}).`);
      this.toasts.mostrar(`Geometría de ${stand.designador} actualizada`, 'exito');
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.registro.error(`No se pudo guardar la geometría de ${stand.designador}: ${mensaje}`);
      this.toasts.mostrar(`No se pudo guardar la geometría: ${mensaje}`, 'error', 7000);
    } finally {
      this.marcarCargando(false);
    }
  }

  private mostrarErrorLista(mensaje: string): void {
    const vacia = obtenerElemento('#lista-vacia');
    vacia.classList.add('lista-vacia--error');
    vacia.textContent = mensaje;
    vacia.hidden = false;
    obtenerElemento<HTMLTableElement>('#lista-tabla').hidden = true;
  }
}

const aplicacion = new Aplicacion();
void aplicacion.iniciar().catch((error: unknown) => {
  console.error('Error no controlado al iniciar:', error);
  document.body.dataset['cargando'] = 'false';
});
