// Agrupación de los stands visibles por los valores comunes de un campo
// (CALLSIGN, NOTCALLSIGN o ADEP). Cada grupo reúne los stands con el mismo
// conjunto de valores del campo. Dentro de cada grupo, los stands se separan
// por cercanía: cada polígono incluye solo los stands más cercanos (a
// DISTANCIA_MAXIMA_POLIGONO_METROS o menos entre vecinos) y deja fuera los que
// están lejos.
import type { Coordenada, Stand } from './types';
import { tieneCoordenadas } from './coords';

export type CampoGrupo = 'callsign' | 'notCallsign' | 'adep';

// Campos que se pueden agrupar, en el mismo orden que las casillas de la leyenda.
export const CAMPOS_GRUPO: readonly CampoGrupo[] = ['callsign', 'adep', 'notCallsign'];

// Nombre del campo GRPlugin (para textos y mensajes).
export const NOMBRE_CAMPO_GRUPO: Record<CampoGrupo, string> = {
  callsign: 'CALLSIGN',
  notCallsign: 'NOTCALLSIGN',
  adep: 'ADEP',
};

export interface PoligonoGrupo {
  campo: CampoGrupo;
  valores: string[];
  ids: string[];
  puntos: Coordenada[];
  // Esquina inferior derecha (sur-este) del polígono, para la etiqueta.
  etiqueta: Coordenada;
}

export interface GrupoMapa {
  campo: CampoGrupo;
  valores: string[];
  ids: string[]; // todos los stands visibles con estos valores en el campo
  color: string;
  poligonos: PoligonoGrupo[];
}

// Distancia máxima entre dos stands del mismo grupo para compartir polígono.
export const DISTANCIA_MAXIMA_POLIGONO_METROS = 200;

const PALETA_GRUPOS = [
  '#38bdf8',
  '#f59e0b',
  '#22c55e',
  '#c084fc',
  '#f87171',
  '#2dd4bf',
  '#facc15',
  '#f472b6',
  '#a3e635',
  '#818cf8',
  '#fb923c',
  '#4ade80',
];

function colorGrupo(indice: number): string {
  const fijo = PALETA_GRUPOS[indice];
  if (fijo !== undefined) return fijo;
  const tono = Math.round((indice * 137.508) % 360);
  return `hsl(${tono} 72% 58%)`;
}

function compararValores(a: string, b: string): number {
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}

function valoresDe(stand: Stand, campo: CampoGrupo): string[] {
  const unicos = new Set<string>();
  for (const valor of stand[campo]) {
    const texto = valor.trim().toUpperCase();
    if (texto !== '') unicos.add(texto);
  }
  return [...unicos].sort(compararValores);
}

function claveValores(campo: CampoGrupo, valores: readonly string[]): string {
  return `${campo}\u0000${valores.join('\u0000')}`;
}

// Ids de todos los stands que tienen exactamente esos valores en el campo.
export function idsDeStandsConValores(
  stands: readonly Stand[],
  campo: CampoGrupo,
  valores: readonly string[],
): string[] {
  const buscados = new Set<string>();
  for (const valor of valores) {
    const texto = valor.trim().toUpperCase();
    if (texto !== '') buscados.add(texto);
  }
  if (buscados.size === 0) return [];
  const claveBuscada = claveValores(campo, [...buscados].sort(compararValores));
  return stands
    .filter((stand) => claveValores(campo, valoresDe(stand, campo)) === claveBuscada)
    .map((stand) => stand.id);
}

function distanciaMetros(a: Coordenada, b: Coordenada): number {
  const radioTierra = 6_371_000;
  const latMedia = ((a.lat + b.lat) * Math.PI) / 360;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const este = dLon * Math.cos(latMedia);
  return Math.sqrt(dLat * dLat + este * este) * radioTierra;
}

// Separación en grupos de stands cercanos (componentes conexas por distancia).
function agruparCercanos(stands: readonly Stand[]): Stand[][] {
  const padre = stands.map((_, indice) => indice);
  const encontrar = (indice: number): number => {
    let actual = indice;
    while (padre[actual] !== actual) actual = padre[actual] as number;
    let cursor = indice;
    while (padre[cursor] !== actual) {
      const siguiente = padre[cursor] as number;
      padre[cursor] = actual;
      cursor = siguiente;
    }
    return actual;
  };
  const unir = (a: number, b: number): void => {
    const raizA = encontrar(a);
    const raizB = encontrar(b);
    if (raizA !== raizB) padre[raizB] = raizA;
  };
  for (let i = 0; i < stands.length; i += 1) {
    const a = stands[i] as Stand;
    for (let j = i + 1; j < stands.length; j += 1) {
      const b = stands[j] as Stand;
      if (distanciaMetros(a, b) <= DISTANCIA_MAXIMA_POLIGONO_METROS) unir(i, j);
    }
  }
  const porRaiz = new Map<number, Stand[]>();
  stands.forEach((stand, indice) => {
    const raiz = encontrar(indice);
    const lista = porRaiz.get(raiz);
    if (lista === undefined) porRaiz.set(raiz, [stand]);
    else lista.push(stand);
  });
  return [...porRaiz.values()];
}

function puntosAlrededor(stand: Stand): Coordenada[] {
  const radio =
    (Number.isFinite(stand.radio) && stand.radio > 0 ? Math.min(stand.radio, 999.9) : 32) + 8;
  const metrosPorGradoLat = 111_320;
  const metrosPorGradoLon = 111_320 * Math.max(Math.cos((stand.lat * Math.PI) / 180), 0.000001);
  const puntos: Coordenada[] = [];
  for (let indice = 0; indice < 12; indice += 1) {
    const angulo = (indice / 12) * Math.PI * 2;
    puntos.push({
      lat: stand.lat + (Math.sin(angulo) * radio) / metrosPorGradoLat,
      lon: stand.lon + (Math.cos(angulo) * radio) / metrosPorGradoLon,
    });
  }
  return puntos;
}

// Envolvente convexa (algoritmo de cadena monótona) de los puntos indicados.
function convexHull(puntos: readonly Coordenada[]): Coordenada[] {
  const ordenados = [...puntos].sort((a, b) => (a.lon === b.lon ? a.lat - b.lat : a.lon - b.lon));
  if (ordenados.length <= 1) return ordenados;
  const cruz = (o: Coordenada, a: Coordenada, b: Coordenada): number =>
    (a.lon - o.lon) * (b.lat - o.lat) - (a.lat - o.lat) * (b.lon - o.lon);
  const inferior: Coordenada[] = [];
  for (const punto of ordenados) {
    while (
      inferior.length >= 2 &&
      cruz(
        inferior[inferior.length - 2] as Coordenada,
        inferior[inferior.length - 1] as Coordenada,
        punto,
      ) <= 0
    ) {
      inferior.pop();
    }
    inferior.push(punto);
  }
  const superior: Coordenada[] = [];
  for (let indice = ordenados.length - 1; indice >= 0; indice -= 1) {
    const punto = ordenados[indice] as Coordenada;
    while (
      superior.length >= 2 &&
      cruz(
        superior[superior.length - 2] as Coordenada,
        superior[superior.length - 1] as Coordenada,
        punto,
      ) <= 0
    ) {
      superior.pop();
    }
    superior.push(punto);
  }
  inferior.pop();
  superior.pop();
  return [...inferior, ...superior];
}

// Crea los grupos de cada campo marcado. Solo agrupa los stands visibles que se
// pasan; los stands sin valores en el campo no entran en ningún grupo.
export function crearGruposMapa(
  visibles: readonly Stand[],
  todos: readonly Stand[],
  campos: readonly CampoGrupo[],
): GrupoMapa[] {
  // Color estable: se calcula con todos los stands y todos los campos marcados
  // para que no cambie al filtrar y no se repita entre campos.
  const clavesTodos = new Set<string>();
  for (const campo of campos) {
    for (const stand of todos) {
      const valores = valoresDe(stand, campo);
      if (valores.length > 0) clavesTodos.add(claveValores(campo, valores));
    }
  }
  const colores = new Map<string, string>();
  [...clavesTodos].sort(compararValores).forEach((clave, indice) => {
    colores.set(clave, colorGrupo(indice));
  });

  const grupos: GrupoMapa[] = [];
  for (const campo of campos) {
    const gruposVisibles = new Map<string, Stand[]>();
    for (const stand of visibles) {
      const valores = valoresDe(stand, campo);
      if (valores.length === 0) continue;
      const clave = claveValores(campo, valores);
      const lista = gruposVisibles.get(clave);
      if (lista === undefined) gruposVisibles.set(clave, [stand]);
      else lista.push(stand);
    }
    for (const [clave, miembros] of gruposVisibles) {
      const valores = valoresDe(miembros[0] as Stand, campo);
      const conCoordenadas = miembros.filter(tieneCoordenadas);
      const poligonos: PoligonoGrupo[] = [];
      for (const cluster of agruparCercanos(conCoordenadas)) {
        if (cluster.length < 2) continue;
        const puntos = convexHull(cluster.flatMap((stand) => puntosAlrededor(stand)));
        if (puntos.length < 3) continue;
        const latitudes = puntos.map((punto) => punto.lat);
        const longitudes = puntos.map((punto) => punto.lon);
        poligonos.push({
          campo,
          valores,
          ids: cluster.map((stand) => stand.id),
          puntos,
          etiqueta: {
            lat: Math.min(...latitudes),
            lon: Math.max(...longitudes),
          },
        });
      }
      grupos.push({
        campo,
        valores,
        ids: miembros.map((stand) => stand.id),
        color: colores.get(clave) ?? colorGrupo(0),
        poligonos,
      });
    }
  }
  grupos.sort((a, b) => {
    const porCampo = CAMPOS_GRUPO.indexOf(a.campo) - CAMPOS_GRUPO.indexOf(b.campo);
    if (porCampo !== 0) return porCampo;
    return compararValores(a.valores.join(','), b.valores.join(','));
  });
  return grupos;
}
