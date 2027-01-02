// Mapa Leaflet con un marcador por stand. La capa base puede ser OpenStreetMap
// (por defecto), Google Maps o Satélite; el modo oscuro se consigue con un
// filtro CSS sobre las teselas, solo cuando la capa base es OpenStreetMap.
import * as L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';
import type { Coordenada, Stand } from '../shared/types';
import { ETIQUETA_SALIDA } from '../shared/defaults';
import { designadoresIncompatibles } from '../shared/grplugin';
import { tieneCoordenadas } from '../shared/coords';
import { COLOR_SIN_DATOS, colorTema, type TemaMapa } from '../shared/tema-mapa';
import { NOMBRE_CAMPO_GRUPO, type CampoGrupo, type GrupoMapa } from '../shared/grupos-indicativos';
import {
  definicionCapaOsm,
  etiquetaElementoOsm,
  normalizarCapasOsm,
  type CapaOsmId,
  type ElementoOsmCapa,
} from '../shared/capas-osm';
import { escaparHtml } from './util';

export interface OpcionesMapa {
  onSeleccion: (id: string, ctrlOMeta: boolean, shift: boolean) => void;
  onEditar: (id: string) => void;
  onEliminar: (id: string) => void;
  onContextMenu: (id: string, evento: MouseEvent) => void;
  onSeleccionRectangulo: (ids: string[]) => void;
  onEditarGeometria: (id: string) => void;
  onEditarGrupo: (campo: CampoGrupo, valores: string[]) => void;
}

export interface CambiosGeometria {
  lat: number;
  lon: number;
  radio: number;
  coord: Coordenada[];
}

export interface OpcionesGeometria {
  onCambio: (cambios: CambiosGeometria) => void;
}

export type TipoMapa = 'osm' | 'google' | 'satelite';

export const ETIQUETA_TIPO_MAPA: Record<TipoMapa, string> = {
  osm: 'OpenStreetMap',
  google: 'Google Maps',
  satelite: 'Satélite',
};

const ATRIBUCION_GOOGLE =
  '&copy; <a href="https://www.google.com/maps" target="_blank" rel="noopener">Google</a>';

const CAPAS_MAPA: Record<TipoMapa, { url: string; atribucion: string; zoomMaximo: number }> = {
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    atribucion:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    zoomMaximo: 19,
  },
  google: {
    url: 'https://mt1.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}',
    atribucion: ATRIBUCION_GOOGLE,
    zoomMaximo: 20,
  },
  satelite: {
    url: 'https://mt1.google.com/vt/lyrs=s&hl=es&x={x}&y={y}&z={z}',
    atribucion: ATRIBUCION_GOOGLE,
    zoomMaximo: 20,
  },
};

const ZOOM_CENTRADO = 16;
const ZOOM_GEOMETRIA = 17;
// A partir de este zoom se muestra el designador al lado de cada marcador.
const ZOOM_ETIQUETAS = 16;
const PANE_OSM = 'osmAeropuerto';
const PANE_GRUPOS = 'gruposIndicativos';
const PANE_GRUPOS_ETIQUETAS = 'gruposIndicativosEtiquetas';
const COLOR_GRUPO_BORDE = '#3b82f6';

function crearIcono(stand: Stand, seleccionado: boolean, color: string): L.DivIcon {
  const activo = stand.activo !== false;
  const punto = activo
    ? `<span class="stand-marker__punto" style="background:${color}"></span>`
    : '<span class="stand-marker__punto stand-marker__punto--inactivo"></span>';
  return L.divIcon({
    className: `stand-marker stand-marker--${stand.salida}${activo ? '' : ' stand-marker--inactivo'}${seleccionado ? ' stand-marker--seleccionado' : ''}`,
    html:
      punto +
      `<span class="stand-marker__etiqueta">${escaparHtml(stand.designador)}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -10],
  });
}

function contenidoPopup(stand: Stand): string {
  const incompatibles = designadoresIncompatibles(stand);
  const incompat = incompatibles.length > 0 ? escaparHtml(incompatibles.join(', ')) : '—';
  return `
    <div class="popup-stand">
      <div class="popup-stand__titulo">${escaparHtml(stand.icao)} · Stand ${escaparHtml(stand.designador)}</div>
      <dl class="popup-stand__datos">
        <dt>Rampa</dt><dd>${escaparHtml(stand.rampa || '—')}</dd>
        <dt>Máx. aeronave</dt><dd>${escaparHtml(stand.maxAcft || '—')}</dd>
        <dt>Salida</dt><dd>${ETIQUETA_SALIDA[stand.salida]}</dd>
        <dt>Incompat.</dt><dd>${incompat}</dd>
        ${stand.activo === false ? '<dt>Estado</dt><dd>Desactivado (no se exporta)</dd>' : ''}
      </dl>
      <div class="popup-stand__acciones">
        <button type="button" class="popup-stand__editar" data-accion="editar-stand" data-id="${escaparHtml(stand.id)}">Editar stand</button>
        <button type="button" class="popup-stand__geometria" data-accion="editar-geometria" data-id="${escaparHtml(stand.id)}">Geometría</button>
        <button type="button" class="popup-stand__eliminar" data-accion="eliminar-stand" data-id="${escaparHtml(stand.id)}">Eliminar stand</button>
      </div>
    </div>`;
}

function conTooltip<T extends L.Layer>(capa: T, texto: string): T {
  capa.bindTooltip(escaparHtml(texto), { sticky: true, direction: 'top', opacity: 0.95 });
  return capa;
}

function iconoGeometriaCentro(): L.DivIcon {
  return L.divIcon({
    className: 'geometria-centro-marker',
    html: '<span class="geometria-centro-marker__punto"></span>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function iconoGeometriaRadio(): L.DivIcon {
  return L.divIcon({
    className: 'geometria-radio-marker',
    html: '<span class="geometria-radio-marker__punto"></span>',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

// Punto al este del centro a la distancia indicada (para el tirador del radio).
function puntoEste(lat: number, lon: number, distancia: number): L.LatLng {
  const radioTierra = 6378137;
  const grados = (distancia / radioTierra) * (180 / Math.PI);
  const latRad = (lat * Math.PI) / 180;
  const lonDelta = grados / Math.max(Math.cos(latRad), 0.000001);
  return L.latLng(lat, lon + lonDelta);
}

function puntosDePoligono(capa: L.Polygon): Coordenada[] {
  const crudos = capa.getLatLngs() as unknown[];
  if (crudos.length === 0) return [];
  const primero = crudos[0];
  const anillo = Array.isArray(primero) ? (primero as L.LatLng[]) : (crudos as L.LatLng[]);
  return anillo
    .filter((punto): punto is L.LatLng => punto instanceof L.LatLng)
    .map((punto) => ({ lat: punto.lat, lon: punto.lng }));
}

interface EstadoGeometria {
  id: string;
  lat: number;
  lon: number;
  radio: number;
  usarPoligono: boolean;
  centro: L.Marker;
  circulo: L.Circle;
  tirador: L.Marker;
  poligono: L.Polygon | null;
  onCambio: (cambios: CambiosGeometria) => void;
}

export class MapaStands {
  private readonly mapa: L.Map;
  private capaBase: L.TileLayer;
  private tipoMapa: TipoMapa = 'osm';
  private readonly capa: L.LayerGroup;
  private readonly capaOsm: L.LayerGroup;
  private datosOsm: readonly ElementoOsmCapa[] = [];
  private capasOsm: readonly CapaOsmId[] = [];
  private readonly marcadores = new Map<string, L.Marker>();
  private readonly capaGrupos: L.LayerGroup;
  private readonly coloresGrupos = new Map<string, string>();
  private agrupandoGrupos = false;
  private readonly stands = new Map<string, Stand>();
  private readonly seleccionados = new Set<string>();
  private modoMasivo = false;
  private controlesGeoman = false;
  private tema: TemaMapa = 'salida';
  private arrastre: {
    inicio: L.Point;
    inicioLatLng: L.LatLng;
    arrastrando: boolean;
  } | null = null;
  private rectanguloArrastre: L.Rectangle | null = null;
  private readonly onMouseDownMapa: (evento: MouseEvent) => void;
  private readonly onMouseMoveDocumento: (evento: MouseEvent) => void;
  private readonly onMouseUpDocumento: (evento: MouseEvent) => void;
  private readonly onSeleccion: (id: string, ctrlOMeta: boolean, shift: boolean) => void;
  private readonly onEditar: (id: string) => void;
  private readonly onEliminar: (id: string) => void;
  private readonly onContextMenu: (id: string, evento: MouseEvent) => void;
  private readonly onSeleccionRectangulo: (ids: string[]) => void;
  private readonly onEditarGeometria: (id: string) => void;
  private readonly onEditarGrupo: (campo: CampoGrupo, valores: string[]) => void;
  private readonly capaGeometriaPoligono: L.LayerGroup;
  private readonly capaGeometriaCirculo: L.LayerGroup;
  private geometria: EstadoGeometria | null = null;
  private marcadorOculto: string | null = null;
  private seleccionPosicion: ((evento: L.LeafletMouseEvent) => void) | null = null;

  constructor(contenedor: HTMLElement, opciones: OpcionesMapa) {
    this.onSeleccion = opciones.onSeleccion;
    this.onEditar = opciones.onEditar;
    this.onEliminar = opciones.onEliminar;
    this.onContextMenu = opciones.onContextMenu;
    this.onSeleccionRectangulo = opciones.onSeleccionRectangulo;
    this.onEditarGeometria = opciones.onEditarGeometria;
    this.onEditarGrupo = opciones.onEditarGrupo;
    this.onMouseDownMapa = (evento) => this.iniciarArrastre(evento);
    this.onMouseMoveDocumento = (evento) => this.moverArrastre(evento);
    this.onMouseUpDocumento = (evento) => this.soltarArrastre(evento);

    // Delegación: el contenido del popup se regenera al abrir cada popup.
    contenedor.addEventListener('click', (evento) => {
      if (!(evento.target instanceof Element)) return;
      const botonEditar = evento.target.closest('[data-accion="editar-stand"]');
      const idEditar = botonEditar?.getAttribute('data-id') ?? '';
      if (botonEditar !== null && idEditar !== '') {
        this.onEditar(idEditar);
        return;
      }
      const botonGeometria = evento.target.closest('[data-accion="editar-geometria"]');
      const idGeometria = botonGeometria?.getAttribute('data-id') ?? '';
      if (botonGeometria !== null && idGeometria !== '') {
        this.onEditarGeometria(idGeometria);
        return;
      }
      const boton = evento.target.closest('[data-accion="eliminar-stand"]');
      const id = boton?.getAttribute('data-id') ?? '';
      if (boton !== null && id !== '') this.onEliminar(id);
    });
    this.mapa = L.map(contenedor, { zoomControl: true, minZoom: 3, maxZoom: 20 });
    this.mapa.setView([40.4, -3.6], 6);
    this.mapa.on('zoomend', () => this.actualizarEtiquetasZoom());
    this.actualizarEtiquetasZoom();
    // Panel propio para las capas OSM: encima de las teselas y debajo de los stands.
    this.mapa.createPane(PANE_OSM);
    const paneOsm = this.mapa.getPane(PANE_OSM);
    if (paneOsm !== undefined) paneOsm.style.zIndex = '350';
    // Polígonos de grupos por valores comunes: encima de OSM y debajo de los stands.
    this.mapa.createPane(PANE_GRUPOS);
    const paneGrupos = this.mapa.getPane(PANE_GRUPOS);
    if (paneGrupos !== undefined) paneGrupos.style.zIndex = '360';
    // Etiquetas de los grupos: encima de los marcadores.
    this.mapa.createPane(PANE_GRUPOS_ETIQUETAS);
    const paneGruposEtiquetas = this.mapa.getPane(PANE_GRUPOS_ETIQUETAS);
    if (paneGruposEtiquetas !== undefined) paneGruposEtiquetas.style.zIndex = '650';

    this.aplicarClaseTipoMapa();
    this.capaBase = this.crearCapaBase(this.tipoMapa);
    this.capaBase.addTo(this.mapa);

    this.capaOsm = L.layerGroup();
    this.capa = L.layerGroup().addTo(this.mapa);
    this.capaGrupos = L.layerGroup();
    this.capaGeometriaPoligono = L.layerGroup();
    this.capaGeometriaCirculo = L.layerGroup();
    this.mapa.pm.setLang('es');

    // Rectángulo dibujado con Leaflet-Geoman: selecciona los stands visibles
    // que quedan dentro y se retira el rectángulo para no ensuciar el mapa.
    // Polígono dibujado en modo geometría: pasa a ser el COORD editable.
    this.mapa.on('pm:create', (evento) => {
      if (this.geometria !== null && evento.shape === 'Polygon') {
        const capa = evento.layer;
        this.mapa.removeLayer(capa);
        if (capa instanceof L.Polygon) this.mapa.pm.disableDraw();
        if (capa instanceof L.Polygon) this.adoptarPoligono(puntosDePoligono(capa));
        return;
      }
      if (!this.modoMasivo || evento.shape !== 'Rectangle') return;
      const capa = evento.layer;
      this.mapa.removeLayer(capa);
      if (!(capa instanceof L.Rectangle)) return;
      this.onSeleccionRectangulo(this.idsDentroDe(capa.getBounds()));
    });

    // Arrastrar con el botón izquierdo en modo masivo también dibuja el
    // rectángulo (el clic-clic nativo de Geoman sigue funcionando).
    contenedor.addEventListener('mousedown', this.onMouseDownMapa);

    // Leaflet necesita saber cuándo cambia el tamaño del contenedor.
    new ResizeObserver(() => this.mapa.invalidateSize()).observe(contenedor);
  }

  // Activa o desactiva el modo de edición masiva: muestra solo el control de
  // rectángulo de Geoman y deja el dibujo listo para arrastrar (clic-clic o arrastre).
  activarModoMasivo(activo: boolean): void {
    if (this.modoMasivo === activo) return;
    this.modoMasivo = activo;
    if (activo) {
      this.cancelarSeleccionPosicion();
      this.mapa.dragging.disable();
      this.activarDibujoGeoman();
    } else {
      this.limpiarArrastre();
      this.mapa.dragging.enable();
      this.mapa.pm.disableDraw();
      this.mapa.pm.removeControls();
      this.controlesGeoman = false;
    }
  }

  private activarDibujoGeoman(): void {
    if (!this.controlesGeoman) {
      this.mapa.pm.addControls({
        position: 'topleft',
        drawMarker: false,
        drawCircleMarker: false,
        drawPolyline: false,
        drawRectangle: true,
        drawPolygon: false,
        drawCircle: false,
        drawText: false,
        editMode: false,
        dragMode: false,
        cutPolygon: false,
        removalMode: false,
        rotateMode: false,
        editControls: false,
      });
      this.controlesGeoman = true;
    }
    this.mapa.pm.enableDraw('Rectangle', {
      snappable: false,
      continueDrawing: false,
      templineStyle: { color: '#38bdf8' },
      pathOptions: {
        color: '#38bdf8',
        fillColor: '#38bdf8',
        fillOpacity: 0.08,
        weight: 1.5,
        dashArray: '4 4',
      },
    });
  }

  private idsDentroDe(limites: L.LatLngBounds): string[] {
    const ids: string[] = [];
    this.marcadores.forEach((marcador, id) => {
      if (this.capa.hasLayer(marcador) && limites.contains(marcador.getLatLng())) ids.push(id);
    });
    return ids;
  }

  private iniciarArrastre(evento: MouseEvent): void {
    if (!this.modoMasivo || evento.button !== 0 || this.arrastre !== null) return;
    const objetivo = evento.target instanceof Element ? evento.target : null;
    if (
      objetivo !== null &&
      objetivo.closest('.leaflet-control, .leaflet-pm-toolbar, .leaflet-popup, .stand-marker, .leyenda') !== null
    ) {
      return;
    }
    this.arrastre = {
      inicio: this.mapa.mouseEventToContainerPoint(evento),
      inicioLatLng: this.mapa.mouseEventToLatLng(evento),
      arrastrando: false,
    };
    document.addEventListener('mousemove', this.onMouseMoveDocumento);
    document.addEventListener('mouseup', this.onMouseUpDocumento);
  }

  private moverArrastre(evento: MouseEvent): void {
    const arrastre = this.arrastre;
    if (arrastre === null) return;
    const punto = this.mapa.mouseEventToContainerPoint(evento);
    const actual = this.mapa.mouseEventToLatLng(evento);
    if (!arrastre.arrastrando) {
      if (arrastre.inicio.distanceTo(punto) < 6) return;
      arrastre.arrastrando = true;
      this.rectanguloArrastre = L.rectangle(L.latLngBounds(arrastre.inicioLatLng, actual), {
        color: '#38bdf8',
        fillColor: '#38bdf8',
        fillOpacity: 0.08,
        weight: 1.5,
        dashArray: '4 4',
        interactive: false,
      }).addTo(this.mapa);
    }
    evento.preventDefault();
    this.rectanguloArrastre?.setBounds(L.latLngBounds(arrastre.inicioLatLng, actual));
  }

  private soltarArrastre(evento: MouseEvent): void {
    const arrastre = this.arrastre;
    if (arrastre === null) return;
    this.quitarOyentesArrastre();
    this.arrastre = null;
    if (!arrastre.arrastrando) {
      this.limpiarRectanguloArrastre();
      return;
    }
    const fin = this.mapa.mouseEventToLatLng(evento);
    const limites = L.latLngBounds(arrastre.inicioLatLng, fin);
    this.limpiarRectanguloArrastre();
    // El clic posterior al arrastre puede activar el dibujo clic-clic de Geoman:
    // se reinicia en el siguiente turno para dejar el modo limpio.
    window.setTimeout(() => {
      if (!this.modoMasivo) return;
      this.mapa.pm.disableDraw();
      this.activarDibujoGeoman();
    }, 0);
    this.onSeleccionRectangulo(this.idsDentroDe(limites));
  }

  private quitarOyentesArrastre(): void {
    document.removeEventListener('mousemove', this.onMouseMoveDocumento);
    document.removeEventListener('mouseup', this.onMouseUpDocumento);
  }

  private limpiarRectanguloArrastre(): void {
    if (this.rectanguloArrastre !== null) {
      this.mapa.removeLayer(this.rectanguloArrastre);
      this.rectanguloArrastre = null;
    }
  }

  private limpiarArrastre(): void {
    this.quitarOyentesArrastre();
    this.arrastre = null;
    this.limpiarRectanguloArrastre();
  }

  // Crea los marcadores de un aeropuerto. No los añade al mapa: eso lo hace setVisibles.
  // Si no hay stands y se indica un centro, el mapa se coloca en ese punto.
  cargar(stands: readonly Stand[], centro?: { lat: number; lon: number }): void {
    this.salirGeometria();
    this.mapa.closePopup();
    this.limpiarArrastre();
    this.capa.clearLayers();
    this.capaGrupos.clearLayers();
    if (this.mapa.hasLayer(this.capaGrupos)) this.mapa.removeLayer(this.capaGrupos);
    this.coloresGrupos.clear();
    this.agrupandoGrupos = false;
    this.marcadores.clear();
    this.stands.clear();
    this.seleccionados.clear();

    if (stands.length === 0 && centro !== undefined) {
      this.mapa.setView([centro.lat, centro.lon], 12, { animate: false });
    }

    for (const stand of stands) {
      this.stands.set(stand.id, stand);
      // Sin coordenadas: el stand está en el listado, pero no tiene marcador en el mapa.
      if (!tieneCoordenadas(stand)) continue;
      const marcador = L.marker([stand.lat, stand.lon], {
        icon: crearIcono(stand, false, this.colorStand(stand, this.tema, stands)),
        keyboard: false,
        pmIgnore: true,
        title: `${stand.designador} · ${stand.maxAcft}`,
      });
      marcador.bindPopup(contenidoPopup(stand), { closeButton: false, offset: [0, -6] });
      marcador.on('click', (evento) => {
        const original = evento.originalEvent;
        const ctrlOMeta = original.ctrlKey || original.metaKey;
        const shift = original.shiftKey;
        this.onSeleccion(stand.id, ctrlOMeta, shift);
        // Con Mayús/Ctrl+Clic no se abre el popup: se está formando una selección múltiple.
        if (ctrlOMeta || shift) marcador.closePopup();
      });
      marcador.on('contextmenu', (evento) => {
        evento.originalEvent.preventDefault();
        marcador.closePopup();
        this.onContextMenu(stand.id, evento.originalEvent);
      });
      marcador.on('dblclick', () => this.onEditar(stand.id));
      this.marcadores.set(stand.id, marcador);
    }
  }

  private crearCapaBase(tipo: TipoMapa): L.TileLayer {
    const capa = CAPAS_MAPA[tipo];
    return L.tileLayer(capa.url, { maxZoom: capa.zoomMaximo, attribution: capa.atribucion });
  }

  // Marca el contenedor con el tipo de mapa activo. El filtro oscuro de las
  // teselas solo se aplica con OpenStreetMap.
  private aplicarClaseTipoMapa(): void {
    const contenedorMapa = this.mapa.getContainer();
    for (const tipo of Object.keys(CAPAS_MAPA) as TipoMapa[]) {
      contenedorMapa.classList.toggle(`mapa--base-${tipo}`, tipo === this.tipoMapa);
    }
  }

  // Cambia el mapa base: OpenStreetMap, Google Maps o Satélite. Las capas de
  // aeropuerto de OSM solo se muestran con el mapa base de OpenStreetMap.
  setTipoMapa(tipo: TipoMapa): void {
    if (tipo === this.tipoMapa) return;
    this.tipoMapa = tipo;
    this.aplicarClaseTipoMapa();
    this.mapa.removeLayer(this.capaBase);
    this.capaBase = this.crearCapaBase(tipo);
    this.capaBase.addTo(this.mapa);
    this.dibujarCapasOsm();
  }

  // Guarda qué capas de aeropuerto de OSM están activas y las redibuja.
  setCapasOsm(capas: readonly CapaOsmId[]): void {
    this.capasOsm = normalizarCapasOsm(capas);
    this.dibujarCapasOsm();
  }

  // Datos OSM del aeropuerto actual (todas las capas); se filtran al dibujar.
  setDatosOsm(elementos: readonly ElementoOsmCapa[]): void {
    this.datosOsm = [...elementos];
    this.dibujarCapasOsm();
  }

  limpiarCapasOsm(): void {
    this.datosOsm = [];
    this.capaOsm.clearLayers();
    if (this.mapa.hasLayer(this.capaOsm)) this.mapa.removeLayer(this.capaOsm);
  }

  private dibujarCapasOsm(): void {
    this.capaOsm.clearLayers();
    const seleccionadas = new Set<CapaOsmId>(this.capasOsm);
    if (this.tipoMapa !== 'osm' || seleccionadas.size === 0) {
      if (this.mapa.hasLayer(this.capaOsm)) this.mapa.removeLayer(this.capaOsm);
      return;
    }
    const prioridad = { poligono: 0, linea: 1, punto: 2 } as const;
    const elementos = this.datosOsm
      .filter((elemento) => seleccionadas.has(elemento.capa))
      .sort((a, b) => prioridad[a.geometria.tipo] - prioridad[b.geometria.tipo]);
    for (const elemento of elementos) {
      const capa = this.crearCapaElementoOsm(elemento);
      if (capa !== null) this.capaOsm.addLayer(capa);
    }
    if (!this.mapa.hasLayer(this.capaOsm)) this.capaOsm.addTo(this.mapa);
  }

  private crearCapaElementoOsm(elemento: ElementoOsmCapa): L.Layer | null {
    const definicion = definicionCapaOsm(elemento.capa);
    const color = definicion.color;
    const texto = etiquetaElementoOsm(elemento);
    const geometria = elemento.geometria;
    if (geometria.tipo === 'punto') {
      const radio = elemento.capa === 'estacionamiento' ? 4 : 3.5;
      const marcador = L.circleMarker([geometria.lat, geometria.lon], {
        pane: PANE_OSM,
        radius: radio,
        color: '#0f172a',
        weight: 1,
        opacity: 0.9,
        fillColor: color,
        fillOpacity: 0.95,
      });
      return conTooltip(marcador, texto);
    }
    if (geometria.tipo === 'linea') {
      if (geometria.puntos.length < 2) return null;
      const latlngs = geometria.puntos.map((punto) => [punto.lat, punto.lon] as [number, number]);
      const peso =
        elemento.capa === 'pistas'
          ? 4
          : elemento.capa === 'calles-rodaje'
            ? 2
            : elemento.capa === 'pasarelas'
              ? 2.5
              : 1.5;
      const opciones: L.PolylineOptions = { pane: PANE_OSM, color, weight: peso, opacity: 0.9 };
      if (elemento.capa === 'estacionamiento') {
        // Los parking_position en línea terminan en el punto donde para el tren de morro.
        opciones.dashArray = '3 3';
        const linea = conTooltip(L.polyline(latlngs, opciones), texto);
        const grupo = L.layerGroup([linea]);
        const ultimo = geometria.puntos[geometria.puntos.length - 1];
        if (ultimo !== undefined) {
          const punta = L.circleMarker([ultimo.lat, ultimo.lon], {
            pane: PANE_OSM,
            radius: 3.5,
            color: '#0f172a',
            weight: 1,
            fillColor: color,
            fillOpacity: 0.95,
          });
          grupo.addLayer(conTooltip(punta, texto));
        }
        return grupo;
      }
      return conTooltip(L.polyline(latlngs, opciones), texto);
    }
    if (geometria.anillos.length === 0) return null;
    const anillos = geometria.anillos.map((anillo) =>
      anillo.map((punto) => [punto.lat, punto.lon] as [number, number]),
    );
    const poligono = L.polygon(anillos, {
      pane: PANE_OSM,
      color,
      weight: 1.5,
      opacity: 0.85,
      fillColor: color,
      fillOpacity: 0.16,
    });
    return conTooltip(poligono, texto);
  }

  private colorStand(stand: Stand, tema: TemaMapa, todos: readonly Stand[]): string {
    if (this.agrupandoGrupos) return this.coloresGrupos.get(stand.id) ?? COLOR_SIN_DATOS;
    return colorTema(stand, tema, todos);
  }

  // Cambia el campo que colorea los marcadores (salida, Schengen, prioridad, WTC,
  // USE, CODE mínimo o CODE máximo).
  setTema(tema: TemaMapa): void {
    this.tema = tema;
    const todos = [...this.stands.values()];
    this.marcadores.forEach((marcador, id) => {
      const stand = this.stands.get(id);
      if (stand === undefined) return;
      marcador.setIcon(crearIcono(stand, this.seleccionados.has(id), this.colorStand(stand, tema, todos)));
    });
  }

  // Agrupa los stands visibles por valores comunes de CALLSIGN, ADEP o
  // NOTCALLSIGN: colorea cada grupo y dibuja un polígono azul discontinuo
  // alrededor de los stands más cercanos de cada grupo, con sus valores en la
  // esquina inferior derecha. null quita la agrupación y vuelve al tema normal.
  setGruposMapa(grupos: readonly GrupoMapa[] | null): void {
    this.agrupandoGrupos = grupos !== null;
    this.coloresGrupos.clear();
    this.capaGrupos.clearLayers();
    if (grupos !== null) {
      for (const grupo of grupos) {
        for (const id of grupo.ids) {
          if (!this.coloresGrupos.has(id)) this.coloresGrupos.set(id, grupo.color);
        }
        for (const poligono of grupo.poligonos) {
          const capa = L.polygon(
            poligono.puntos.map((punto) => [punto.lat, punto.lon] as [number, number]),
            {
              pane: PANE_GRUPOS,
              color: COLOR_GRUPO_BORDE,
              weight: 2,
              opacity: 0.95,
              dashArray: '8 6',
              fillColor: COLOR_GRUPO_BORDE,
              fillOpacity: 0.06,
              interactive: false,
            },
          );
          const etiqueta = L.marker([poligono.etiqueta.lat, poligono.etiqueta.lon], {
            pane: PANE_GRUPOS_ETIQUETAS,
            interactive: true,
            keyboard: false,
            icon: L.divIcon({
              className: 'grupo-indicativos-marca',
              html: `<button type="button" class="grupo-indicativos__etiqueta" title="Edita todos los stands con ${escaparHtml(NOMBRE_CAMPO_GRUPO[poligono.campo])} ${escaparHtml(poligono.valores.join(', '))}">${escaparHtml(poligono.valores.join(', '))}</button>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0],
            }),
          });
          // Al pasar el ratón por la etiqueta se resalta el polígono afectado.
          etiqueta.on('mouseover', () => {
            capa.bringToFront();
            capa.setStyle({
              color: '#60a5fa',
              weight: 4,
              opacity: 1,
              fillColor: COLOR_GRUPO_BORDE,
              fillOpacity: 0.18,
            });
          });
          etiqueta.on('mouseout', () => {
            capa.setStyle({
              color: COLOR_GRUPO_BORDE,
              weight: 2,
              opacity: 0.95,
              fillColor: COLOR_GRUPO_BORDE,
              fillOpacity: 0.06,
            });
          });
          etiqueta.on('click', () => this.onEditarGrupo(poligono.campo, poligono.valores));
          this.capaGrupos.addLayer(capa);
          this.capaGrupos.addLayer(etiqueta);
        }
      }
    }
    if (this.capaGrupos.getLayers().length > 0) this.capaGrupos.addTo(this.mapa);
    else if (this.mapa.hasLayer(this.capaGrupos)) this.mapa.removeLayer(this.capaGrupos);
    const todos = [...this.stands.values()];
    this.marcadores.forEach((marcador, id) => {
      const stand = this.stands.get(id);
      if (stand === undefined) return;
      marcador.setIcon(
        crearIcono(stand, this.seleccionados.has(id), this.colorStand(stand, this.tema, todos)),
      );
    });
  }

  // Muestra u oculta las etiquetas de designador según el zoom actual.
  private actualizarEtiquetasZoom(): void {
    const mostrar = this.mapa.getZoom() >= ZOOM_ETIQUETAS;
    this.mapa.getContainer().classList.toggle('mapa--etiquetas', mostrar);
  }

  // Muestra solo los marcadores indicados (resultado de los filtros).
  setVisibles(ids: ReadonlySet<string>): void {
    this.marcadores.forEach((marcador, id) => {
      const visible = ids.has(id);
      const enMapa = this.capa.hasLayer(marcador);
      if (visible && !enMapa) this.capa.addLayer(marcador);
      else if (!visible && enMapa) this.capa.removeLayer(marcador);
    });
  }

  // Resalta todos los stands indicados y quita el resaltado a los anteriores.
  setSeleccionados(ids: ReadonlySet<string>): void {
    const afectados = new Set<string>();
    for (const id of this.seleccionados) {
      if (!ids.has(id)) afectados.add(id);
    }
    for (const id of ids) {
      if (!this.seleccionados.has(id)) afectados.add(id);
    }

    const todos = [...this.stands.values()];
    for (const id of afectados) {
      const marcador = this.marcadores.get(id);
      const datos = this.stands.get(id);
      if (marcador === undefined || datos === undefined) continue;
      const seleccionado = ids.has(id);
      marcador.setIcon(crearIcono(datos, seleccionado, this.colorStand(datos, this.tema, todos)));
      marcador.setZIndexOffset(seleccionado ? 1000 : 0);
    }

    this.seleccionados.clear();
    for (const id of ids) this.seleccionados.add(id);
  }

  centrarEn(id: string): void {
    const marcador = this.marcadores.get(id);
    if (!marcador) return;
    this.mapa.setView(marcador.getLatLng(), Math.max(this.mapa.getZoom(), ZOOM_CENTRADO), { animate: true });
  }

  centrarEnPunto(lat: number, lon: number): void {
    this.mapa.setView([lat, lon], Math.max(this.mapa.getZoom(), ZOOM_CENTRADO), { animate: true });
  }

  // Modo "Seleccionar en mapa": el siguiente clic sobre el mapa devuelve lat/lon.
  iniciarSeleccionPosicion(onElegir: (lat: number, lon: number) => void): void {
    this.cancelarSeleccionPosicion();
    const onClick = (evento: L.LeafletMouseEvent): void => {
      if (this.seleccionPosicion !== onClick) return;
      const lat = Math.round(evento.latlng.lat * 1e6) / 1e6;
      const lon = Math.round(evento.latlng.lng * 1e6) / 1e6;
      this.cancelarSeleccionPosicion();
      onElegir(lat, lon);
    };
    this.seleccionPosicion = onClick;
    this.mapa.on('click', onClick);
    this.mapa.getContainer().classList.add('mapa--seleccionando-posicion');
  }

  cancelarSeleccionPosicion(): void {
    const onClick = this.seleccionPosicion;
    if (onClick === null) return;
    this.seleccionPosicion = null;
    this.mapa.off('click', onClick);
    this.mapa.getContainer().classList.remove('mapa--seleccionando-posicion');
  }

  // --- Edición de geometría (posición, radio y COORD) ------------------------

  iniciarGeometria(stand: Stand, opciones: OpcionesGeometria): void {
    this.cancelarSeleccionPosicion();
    this.salirGeometria();
    if (this.modoMasivo) this.activarModoMasivo(false);

    // Sin coordenadas: el editor de geometría empieza en el centro del mapa o
    // en el centro del polígono COORD si lo hay.
    let lat: number;
    let lon: number;
    if (tieneCoordenadas(stand)) {
      lat = stand.lat;
      lon = stand.lon;
    } else if (stand.coord.length > 0) {
      const suma = stand.coord.reduce(
        (acumulador, punto) => ({ lat: acumulador.lat + punto.lat, lon: acumulador.lon + punto.lon }),
        { lat: 0, lon: 0 },
      );
      lat = suma.lat / stand.coord.length;
      lon = suma.lon / stand.coord.length;
    } else {
      const centro = this.mapa.getCenter();
      lat = centro.lat;
      lon = centro.lng;
    }
    const radio =
      Number.isFinite(stand.radio) && stand.radio >= 0 && stand.radio <= 999.9 ? stand.radio : 32;
    const usarPoligono = stand.coord.length >= 3;

    const circulo = L.circle([lat, lon], {
      radius: radio,
      color: '#38bdf8',
      weight: 2,
      fillColor: '#38bdf8',
      fillOpacity: 0.12,
      interactive: false,
      className: 'geometria-circulo',
    });
    const centro = L.marker([lat, lon], {
      draggable: true,
      autoPan: true,
      pmIgnore: true,
      keyboard: false,
      icon: iconoGeometriaCentro(),
      title: 'Arrastra para mover el centro',
    });
    const tirador = L.marker(puntoEste(lat, lon, radio), {
      draggable: true,
      autoPan: true,
      pmIgnore: true,
      keyboard: false,
      icon: iconoGeometriaRadio(),
      title: 'Arrastra para cambiar el radio',
    });

    const estado: EstadoGeometria = {
      id: stand.id,
      lat,
      lon,
      radio,
      usarPoligono,
      centro,
      circulo,
      tirador,
      poligono: null,
      onCambio: opciones.onCambio,
    };
    this.geometria = estado;

    this.capaGeometriaCirculo.clearLayers();
    this.capaGeometriaPoligono.clearLayers();
    circulo.addTo(this.capaGeometriaCirculo);
    centro.addTo(this.capaGeometriaCirculo);
    tirador.addTo(this.capaGeometriaCirculo);

    centro.on('drag', () => {
      if (this.geometria !== estado) return;
      const posicion = centro.getLatLng();
      estado.lat = posicion.lat;
      estado.lon = posicion.lng;
      estado.circulo.setLatLng(posicion);
      estado.tirador.setLatLng(puntoEste(estado.lat, estado.lon, estado.radio));
      this.emitirGeometria();
    });
    tirador.on('drag', () => {
      if (this.geometria !== estado) return;
      const posicion = tirador.getLatLng();
      const centroActual = estado.circulo.getLatLng();
      const distancia = this.mapa.distance(centroActual, posicion);
      const radioNuevo = Math.min(999.9, Math.max(0, Math.round(distancia * 10) / 10));
      estado.radio = radioNuevo;
      estado.circulo.setRadius(radioNuevo);
      this.emitirGeometria();
    });
    tirador.on('dragend', () => {
      if (this.geometria !== estado) return;
      tirador.setLatLng(puntoEste(estado.lat, estado.lon, estado.radio));
      this.emitirGeometria();
    });

    this.capaGeometriaCirculo.addTo(this.mapa);
    this.capaGeometriaPoligono.addTo(this.mapa);
    this.mapa.getContainer().classList.add('mapa--geometria');
    this.ocultarMarcadorOriginal(stand.id);
    this.mapa.setView([lat, lon], Math.max(this.mapa.getZoom(), ZOOM_GEOMETRIA), { animate: true });

    if (usarPoligono) {
      this.crearPoligono(stand.coord);
      this.mostrarCapaPoligono();
    } else {
      this.mostrarCapaCirculo();
    }
    this.emitirGeometria();
  }

  private ocultarMarcadorOriginal(id: string): void {
    if (this.marcadorOculto !== null) this.restaurarMarcadorOculto();
    const marcador = this.marcadores.get(id);
    if (marcador === undefined) return;
    this.marcadorOculto = id;
    marcador.setOpacity(0);
    const elemento = marcador.getElement();
    if (elemento !== undefined) elemento.style.pointerEvents = 'none';
  }

  private restaurarMarcadorOculto(): void {
    if (this.marcadorOculto === null) return;
    const marcador = this.marcadores.get(this.marcadorOculto);
    this.marcadorOculto = null;
    if (marcador === undefined) return;
    marcador.setOpacity(1);
    const elemento = marcador.getElement();
    if (elemento !== undefined) elemento.style.pointerEvents = '';
  }

  private crearPoligono(coord: readonly Coordenada[]): void {
    const estado = this.geometria;
    if (estado === null) return;
    if (estado.poligono !== null) {
      estado.poligono.pm.disable();
      this.capaGeometriaPoligono.removeLayer(estado.poligono);
      estado.poligono = null;
    }
    if (coord.length < 3) return;
    const poligono = L.polygon(
      coord.map((punto) => [punto.lat, punto.lon] as [number, number]),
      {
        color: '#38bdf8',
        weight: 2,
        fillColor: '#38bdf8',
        fillOpacity: 0.12,
        className: 'geometria-poligono',
      },
    );
    poligono.addTo(this.capaGeometriaPoligono);
    poligono.pm.enable({ allowSelfIntersection: false });
    poligono.on('pm:edit pm:markerdragend pm:vertexadded pm:vertexremoved', () => {
      if (this.geometria === estado) this.emitirGeometria();
    });
    estado.poligono = poligono;
    estado.usarPoligono = true;
  }

  private mostrarCapaCirculo(): void {
    this.capaGeometriaPoligono.removeFrom(this.mapa);
    this.capaGeometriaCirculo.addTo(this.mapa);
  }

  private mostrarCapaPoligono(): void {
    this.capaGeometriaCirculo.removeFrom(this.mapa);
    this.capaGeometriaPoligono.addTo(this.mapa);
  }

  // Pasa las coordenadas del polígono dibujado con Geoman a COORD editable.
  private adoptarPoligono(coord: Coordenada[]): void {
    const estado = this.geometria;
    if (estado === null) return;
    if (coord.length < 3) return;
    this.crearPoligono(coord);
    estado.usarPoligono = true;
    this.mostrarCapaPoligono();
    this.emitirGeometria();
  }

  // Activa el dibujo de un polígono nuevo con Leaflet-Geoman.
  dibujarPoligono(): void {
    const estado = this.geometria;
    if (estado === null) return;
    if (estado.poligono !== null) estado.poligono.pm.disable();
    this.mapa.pm.enableDraw('Polygon', {
      snappable: false,
      continueDrawing: false,
      templineStyle: { color: '#38bdf8' },
      pathOptions: {
        color: '#38bdf8',
        fillColor: '#38bdf8',
        fillOpacity: 0.12,
        weight: 2,
      },
    });
  }

  // Vuelve al área circular usando la última posición y radio conocidos.
  usarCirculo(): void {
    const estado = this.geometria;
    if (estado === null) return;
    this.mapa.pm.disableDraw();
    if (estado.poligono !== null) {
      estado.poligono.pm.disable();
      this.capaGeometriaPoligono.removeLayer(estado.poligono);
      estado.poligono = null;
    }
    estado.usarPoligono = false;
    estado.circulo.setLatLng([estado.lat, estado.lon]);
    estado.circulo.setRadius(estado.radio);
    estado.centro.setLatLng([estado.lat, estado.lon]);
    estado.tirador.setLatLng(puntoEste(estado.lat, estado.lon, estado.radio));
    this.mostrarCapaCirculo();
    this.emitirGeometria();
  }

  establecerRadio(radio: number): void {
    const estado = this.geometria;
    if (estado === null || !Number.isFinite(radio) || radio < 0 || radio > 999.9) return;
    estado.radio = radio;
    estado.circulo.setRadius(radio);
    estado.tirador.setLatLng(puntoEste(estado.lat, estado.lon, radio));
    this.emitirGeometria();
  }

  leerGeometria(): CambiosGeometria | null {
    const estado = this.geometria;
    if (estado === null) return null;
    if (estado.usarPoligono && estado.poligono !== null) {
      return {
        lat: estado.lat,
        lon: estado.lon,
        radio: estado.radio,
        coord: puntosDePoligono(estado.poligono),
      };
    }
    return { lat: estado.lat, lon: estado.lon, radio: estado.radio, coord: [] };
  }

  private emitirGeometria(): void {
    const estado = this.geometria;
    if (estado === null) return;
    const cambios = this.leerGeometria();
    if (cambios !== null) estado.onCambio(cambios);
  }

  // Termina el modo geometría sin aplicar cambios.
  salirGeometria(): void {
    if (this.geometria === null) return;
    const estado = this.geometria;
    this.geometria = null;
    if (estado.poligono !== null) estado.poligono.pm.disable();
    this.mapa.pm.disableDraw();
    this.capaGeometriaPoligono.clearLayers();
    this.capaGeometriaCirculo.clearLayers();
    this.capaGeometriaPoligono.removeFrom(this.mapa);
    this.capaGeometriaCirculo.removeFrom(this.mapa);
    this.mapa.getContainer().classList.remove('mapa--geometria');
    this.restaurarMarcadorOculto();
  }

  // Ajusta el encuadre a los marcadores visibles.
  ajustarVista(): void {
    const puntos: L.LatLng[] = [];
    this.marcadores.forEach((marcador) => {
      if (this.capa.hasLayer(marcador)) puntos.push(marcador.getLatLng());
    });
    if (puntos.length === 0) return;
    this.mapa.fitBounds(L.latLngBounds(puntos), { padding: [40, 40], maxZoom: 17, animate: false });
  }
}
