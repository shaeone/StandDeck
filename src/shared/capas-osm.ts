// Capas de aeropuerto de OpenStreetMap que se pueden mostrar sobre el mapa base.
// Reglas puras: catálogo de capas, consulta a Overpass API y conversión de la
// respuesta a geometrías simples para dibujarlas con Leaflet.
import type { Coordenada } from './coords';

export type CapaOsmId =
  | 'estacionamiento'
  | 'plataformas'
  | 'calles-rodaje'
  | 'pistas'
  | 'terminales'
  | 'puertas'
  | 'pasarelas'
  | 'hangares'
  | 'torre'
  | 'puntos-espera';

export type GeometriaOsm =
  | { tipo: 'punto'; lat: number; lon: number }
  | { tipo: 'linea'; puntos: Coordenada[] }
  | { tipo: 'poligono'; anillos: Coordenada[][] };

export interface ElementoOsmCapa {
  clave: string;
  capa: CapaOsmId;
  ref: string;
  nombre: string;
  geometria: GeometriaOsm;
}

export interface LimitesOsm {
  sur: number;
  oeste: number;
  norte: number;
  este: number;
}

export interface RespuestaCapasOsm {
  fecha: string;
  elementos: ElementoOsmCapa[];
}

export interface CapaOsmDefinicion {
  id: CapaOsmId;
  nombre: string;
  etiquetaOsm: string;
  valores: readonly string[];
  color: string;
}

// Orden estable: se usa también en el selector y al guardar la configuración.
export const CAPAS_OSM: readonly CapaOsmDefinicion[] = [
  {
    id: 'estacionamiento',
    nombre: 'Puestos de estacionamiento',
    etiquetaOsm: 'aeroway=parking_position',
    valores: ['parking_position'],
    color: '#f59e0b',
  },
  {
    id: 'plataformas',
    nombre: 'Plataformas',
    etiquetaOsm: 'aeroway=apron',
    valores: ['apron'],
    color: '#38bdf8',
  },
  {
    id: 'calles-rodaje',
    nombre: 'Calles de rodaje',
    etiquetaOsm: 'aeroway=taxiway, aeroway=taxilane',
    valores: ['taxiway', 'taxilane'],
    color: '#facc15',
  },
  {
    id: 'pistas',
    nombre: 'Pistas',
    etiquetaOsm: 'aeroway=runway',
    valores: ['runway'],
    color: '#ef4444',
  },
  {
    id: 'terminales',
    nombre: 'Terminales',
    etiquetaOsm: 'aeroway=terminal',
    valores: ['terminal'],
    color: '#a78bfa',
  },
  {
    id: 'puertas',
    nombre: 'Puertas de embarque',
    etiquetaOsm: 'aeroway=gate',
    valores: ['gate'],
    color: '#34d399',
  },
  {
    id: 'pasarelas',
    nombre: 'Pasarelas',
    etiquetaOsm: 'aeroway=jet_bridge',
    valores: ['jet_bridge'],
    color: '#2dd4bf',
  },
  {
    id: 'hangares',
    nombre: 'Hangares',
    etiquetaOsm: 'aeroway=hangar',
    valores: ['hangar'],
    color: '#fb923c',
  },
  {
    id: 'torre',
    nombre: 'Torre de control',
    etiquetaOsm: 'aeroway=tower',
    valores: ['tower'],
    color: '#f472b6',
  },
  {
    id: 'puntos-espera',
    nombre: 'Puntos de espera',
    etiquetaOsm: 'aeroway=holding_position',
    valores: ['holding_position'],
    color: '#94a3b8',
  },
];

export const TODAS_LAS_CAPAS_OSM: readonly CapaOsmId[] = CAPAS_OSM.map((capa) => capa.id);

const DEFINICIONES = new Map<CapaOsmId, CapaOsmDefinicion>(
  CAPAS_OSM.map((capa) => [capa.id, capa]),
);

// Las capas que se dibujan como áreas cuando el camino de OSM es un anillo cerrado.
const CAPAS_POLIGONO = new Set<CapaOsmId>(['plataformas', 'terminales', 'hangares', 'torre']);

const MARGEN_LATITUD = 0.012;
const MARGEN_LONGITUD = 0.018;

export function esCapaOsmId(valor: unknown): valor is CapaOsmId {
  return typeof valor === 'string' && DEFINICIONES.has(valor as CapaOsmId);
}

// Deja solo capas conocidas, sin repetir y en el orden del catálogo.
export function normalizarCapasOsm(valor: unknown): CapaOsmId[] {
  if (!Array.isArray(valor)) return [];
  const deseadas = new Set<CapaOsmId>();
  for (const elemento of valor) {
    if (esCapaOsmId(elemento)) deseadas.add(elemento);
  }
  return TODAS_LAS_CAPAS_OSM.filter((id) => deseadas.has(id));
}

export function definicionCapaOsm(capa: CapaOsmId): CapaOsmDefinicion {
  return DEFINICIONES.get(capa) ?? CAPAS_OSM[0];
}

export function capaDeAeroway(aeroway: string): CapaOsmId | null {
  const valor = aeroway.trim().toLowerCase();
  for (const capa of CAPAS_OSM) {
    if (capa.valores.includes(valor)) return capa.id;
  }
  return null;
}

// Recuadro de búsqueda a partir de los stands (o del centro del aeropuerto si
// no hay stands), con un margen para incluir pistas, terminales y plataformas.
export function limitesDeStands(
  puntos: readonly { lat: number; lon: number }[],
  centro?: { lat: number; lon: number },
): LimitesOsm | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let hayPuntos = false;
  for (const punto of puntos) {
    if (!Number.isFinite(punto.lat) || !Number.isFinite(punto.lon)) continue;
    hayPuntos = true;
    minLat = Math.min(minLat, punto.lat);
    maxLat = Math.max(maxLat, punto.lat);
    minLon = Math.min(minLon, punto.lon);
    maxLon = Math.max(maxLon, punto.lon);
  }
  if (!hayPuntos && centro !== undefined && Number.isFinite(centro.lat) && Number.isFinite(centro.lon)) {
    minLat = centro.lat;
    maxLat = centro.lat;
    minLon = centro.lon;
    maxLon = centro.lon;
    hayPuntos = true;
  }
  if (!hayPuntos) return null;
  const redondear = (valor: number): number => Math.round(valor * 1e6) / 1e6;
  return {
    sur: redondear(Math.max(-90, minLat - MARGEN_LATITUD)),
    oeste: redondear(Math.max(-180, minLon - MARGEN_LONGITUD)),
    norte: redondear(Math.min(90, maxLat + MARGEN_LATITUD)),
    este: redondear(Math.min(180, maxLon + MARGEN_LONGITUD)),
  };
}

export function limitesValidos(limites: unknown): limites is LimitesOsm {
  if (typeof limites !== 'object' || limites === null) return false;
  const objeto = limites as Record<string, unknown>;
  const sur = objeto['sur'];
  const oeste = objeto['oeste'];
  const norte = objeto['norte'];
  const este = objeto['este'];
  if (
    typeof sur !== 'number' ||
    typeof oeste !== 'number' ||
    typeof norte !== 'number' ||
    typeof este !== 'number'
  ) {
    return false;
  }
  if (![sur, oeste, norte, este].every((valor) => Number.isFinite(valor))) return false;
  return (
    sur >= -90 &&
    norte <= 90 &&
    oeste >= -180 &&
    este <= 180 &&
    sur < norte &&
    oeste < este &&
    norte - sur <= 2 &&
    este - oeste <= 2
  );
}

// Consulta Overpass QL para las capas indicadas dentro del recuadro.
export function construirConsultaOverpass(
  limites: LimitesOsm,
  capas: readonly CapaOsmId[],
): string {
  const seleccionadas = normalizarCapasOsm(capas);
  if (seleccionadas.length === 0) return '';
  const valores = [
    ...new Set(seleccionadas.flatMap((id) => [...definicionCapaOsm(id).valores])),
  ];
  const recuadro = [limites.sur, limites.oeste, limites.norte, limites.este]
    .map((valor) => String(Math.round(valor * 1e6) / 1e6))
    .join(',');
  return [
    '[out:json][timeout:25];',
    '(',
    `  nwr["aeroway"~"^(${valores.join('|')})$"](${recuadro});`,
    ');',
    'out geom;',
  ].join('\n');
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function leerNumero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function leerTexto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : '';
}

function leerPunto(valor: unknown): Coordenada | null {
  if (!esObjeto(valor)) return null;
  const lat = leerNumero(valor['lat']);
  const lon = leerNumero(valor['lon']);
  if (lat === null || lon === null) return null;
  return { lat, lon };
}

function leerPuntos(valor: unknown): Coordenada[] {
  if (!Array.isArray(valor)) return [];
  const puntos: Coordenada[] = [];
  for (const elemento of valor) {
    const punto = leerPunto(elemento);
    if (punto !== null) puntos.push(punto);
  }
  return puntos;
}

// Devuelve el anillo sin el punto final repetido, o null si no está cerrado.
function anilloCerrado(puntos: readonly Coordenada[]): Coordenada[] | null {
  if (puntos.length < 4) return null;
  const primero = puntos[0];
  const ultimo = puntos[puntos.length - 1];
  if (primero === undefined || ultimo === undefined) return null;
  if (Math.abs(primero.lat - ultimo.lat) > 1e-9 || Math.abs(primero.lon - ultimo.lon) > 1e-9) {
    return null;
  }
  const anillo = puntos.slice(0, -1).map((punto) => ({ lat: punto.lat, lon: punto.lon }));
  return anillo.length >= 3 ? anillo : null;
}

function puntoEnAnillo(punto: Coordenada, anillo: readonly Coordenada[]): boolean {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i, i += 1) {
    const a = anillo[i];
    const b = anillo[j];
    if (a === undefined || b === undefined) continue;
    const cruza =
      a.lat > punto.lat !== b.lat > punto.lat &&
      punto.lon < ((b.lon - a.lon) * (punto.lat - a.lat)) / (b.lat - a.lat) + a.lon;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

// Convierte la respuesta JSON de Overpass (`out geom`) a elementos con geometría
// simple. Descarta etiquetas desconocidas y relaciones sin geometría útil.
export function convertirRespuestaOverpass(datos: unknown): RespuestaCapasOsm {
  if (!esObjeto(datos) || !Array.isArray(datos['elements'])) {
    throw new Error('La respuesta de OpenStreetMap no es válida');
  }
  const remark = leerTexto(datos['remark']);
  if (remark !== '') throw new Error(`OpenStreetMap: ${remark}`);
  let fecha = '';
  if (esObjeto(datos['osm3s'])) fecha = leerTexto(datos['osm3s']['timestamp_osm_base']);

  const elementos: ElementoOsmCapa[] = [];
  for (const bruto of datos['elements']) {
    if (!esObjeto(bruto)) continue;
    const tags = esObjeto(bruto['tags']) ? bruto['tags'] : {};
    const capa = capaDeAeroway(leerTexto(tags['aeroway']));
    if (capa === null) continue;
    const tipo = leerTexto(bruto['type']);
    const id = leerNumero(bruto['id']);
    const sufijoId = id === null ? '' : String(id);
    const ref = leerTexto(tags['ref']);
    const nombre = leerTexto(tags['name']);
    const base = { capa, ref, nombre };
    const poligono = CAPAS_POLIGONO.has(capa);

    if (tipo === 'node') {
      const punto = leerPunto(bruto);
      if (punto === null) continue;
      elementos.push({
        ...base,
        clave: `n${sufijoId}`,
        geometria: { tipo: 'punto', lat: punto.lat, lon: punto.lon },
      });
      continue;
    }

    if (tipo === 'way') {
      const puntos = leerPuntos(bruto['geometry']);
      if (puntos.length < 2) continue;
      const anillo = poligono ? anilloCerrado(puntos) : null;
      if (anillo !== null) {
        elementos.push({
          ...base,
          clave: `w${sufijoId}`,
          geometria: { tipo: 'poligono', anillos: [anillo] },
        });
      } else {
        elementos.push({
          ...base,
          clave: `w${sufijoId}`,
          geometria: { tipo: 'linea', puntos: puntos.map((punto) => ({ ...punto })) },
        });
      }
      continue;
    }

    if (tipo === 'relation') {
      const miembros = Array.isArray(bruto['members']) ? bruto['members'] : [];
      const exteriores: Coordenada[][] = [];
      const interiores: Coordenada[][] = [];
      const lineas: Coordenada[][] = [];
      for (const miembro of miembros) {
        if (!esObjeto(miembro)) continue;
        const puntos = leerPuntos(miembro['geometry']);
        if (puntos.length < 2) continue;
        const anillo = anilloCerrado(puntos);
        if (poligono && anillo !== null) {
          if (leerTexto(miembro['role']) === 'inner') interiores.push(anillo);
          else exteriores.push(anillo);
        } else {
          lineas.push(puntos);
        }
      }
      if (poligono) {
        exteriores.forEach((exterior, indice) => {
          const huecos =
            exteriores.length === 1
              ? interiores
              : interiores.filter((hueco) => {
                  const primero = hueco[0];
                  return primero !== undefined && puntoEnAnillo(primero, exterior);
                });
          elementos.push({
            ...base,
            clave: `r${sufijoId}${exteriores.length > 1 ? `-${indice + 1}` : ''}`,
            geometria: { tipo: 'poligono', anillos: [exterior, ...huecos] },
          });
        });
      } else {
        lineas.forEach((puntos, indice) => {
          elementos.push({
            ...base,
            clave: `r${sufijoId}-${indice + 1}`,
            geometria: { tipo: 'linea', puntos: puntos.map((punto) => ({ ...punto })) },
          });
        });
      }
    }
  }
  return { fecha, elementos };
}

// Texto para el tooltip de un elemento: capa, referencia y nombre.
export function etiquetaElementoOsm(elemento: ElementoOsmCapa): string {
  const definicion = definicionCapaOsm(elemento.capa);
  const detalles: string[] = [];
  if (elemento.ref !== '') detalles.push(elemento.ref);
  if (elemento.nombre !== '' && elemento.nombre !== elemento.ref) detalles.push(elemento.nombre);
  return detalles.length === 0 ? definicion.nombre : `${definicion.nombre} · ${detalles.join(' · ')}`;
}
