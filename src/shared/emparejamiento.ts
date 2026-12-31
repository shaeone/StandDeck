// Identidad y emparejamiento de stands entre el AIP, el estado guardado y
// GRPlugin. La rampa forma parte de la identidad cuando viene especificada:
// dos parking con el mismo designador en rampas distintas son distintos.
// Clave normalizada de un designador (sin rampa).
export function claveDesignador(designador: string): string {
  return designador.trim().toUpperCase();
}

export function normalizarRampa(rampa: string | undefined): string {
  return (rampa ?? '').trim().toUpperCase();
}

// Clave de identidad de un stand: designador + rampa si la rampa viene
// especificada. Sin rampa, la clave es solo el designador.
export function claveStand(designador: string, rampa?: string): string {
  const clave = claveDesignador(designador);
  const rampaNormalizada = normalizarRampa(rampa);
  return rampaNormalizada === '' ? clave : `${clave}|${rampaNormalizada}`;
}

function posicionValida(lat: number | undefined, lon: number | undefined): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon)
  );
}

// Distancia ortodrómica en metros entre dos coordenadas (haversine).
export function distanciaMetros(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  if (!posicionValida(lat1, lon1) || !posicionValida(lat2, lon2)) return Number.NaN;
  const aRad = (grados: number): number => (grados * Math.PI) / 180;
  const dLat = aRad(lat2 - lat1);
  const dLon = aRad(lon2 - lon1);
  const senoLat = Math.sin(dLat / 2);
  const senoLon = Math.sin(dLon / 2);
  const a =
    senoLat * senoLat +
    Math.cos(aRad(lat1)) * Math.cos(aRad(lat2)) * senoLon * senoLon;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface StandEmparejable {
  designador: string;
  rampa?: string;
  lat?: number;
  lon?: number;
}

function distanciaCuadrada(a: StandEmparejable, b: StandEmparejable): number {
  if (!posicionValida(a.lat, a.lon) || !posicionValida(b.lat, b.lon)) {
    return Number.POSITIVE_INFINITY;
  }
  const latMedia = (((a.lat as number) + (b.lat as number)) / 2) * (Math.PI / 180);
  const dLat = (a.lat as number) - (b.lat as number);
  const dLon = ((a.lon as number) - (b.lon as number)) * Math.cos(latMedia);
  return dLat * dLat + dLon * dLon;
}

function esMejorCandidato(
  a: StandEmparejable,
  b: StandEmparejable,
  mejorCandidato: StandEmparejable | null,
  distancia: number,
  mejorDistancia: number,
): boolean {
  if (mejorCandidato === null) return true;
  if (distancia < mejorDistancia) return true;
  if (distancia > mejorDistancia) return false;
  const rampaA = normalizarRampa(a.rampa);
  const rampaB = normalizarRampa(b.rampa);
  const rampaMejor = normalizarRampa(mejorCandidato.rampa);
  return rampaA === rampaB && rampaA !== rampaMejor;
}

// Empareja una lista A con una lista B por designador y rampa:
// 1. Primero empareja los que tienen la misma rampa especificada.
// 2. Después empareja el resto por designador (una rampa distinta puede ser un
//    cambio de rampa del AIP o un stand de GRPlugin sin rampa); si hay varios
//    candidatos, elige la posición más cercana.
// Devuelve, para cada elemento de A, el índice de B que le corresponde o -1.
export function emparejarStands<A extends StandEmparejable, B extends StandEmparejable>(
  listaA: readonly A[],
  listaB: readonly B[],
): number[] {
  const resultado = new Array<number>(listaA.length).fill(-1);
  const usados = new Set<number>();

  // 1. Mismo designador y misma rampa especificada (la posición más cercana si hay varias).
  for (let i = 0; i < listaA.length; i += 1) {
    const a = listaA[i] as A;
    const rampaA = normalizarRampa(a.rampa);
    if (rampaA === '') continue;
    let mejor: number = -1;
    let mejorStand: B | null = null;
    let mejorDistancia = Number.POSITIVE_INFINITY;
    for (let j = 0; j < listaB.length; j += 1) {
      if (usados.has(j)) continue;
      const b = listaB[j] as B;
      if (claveDesignador(b.designador) !== claveDesignador(a.designador)) continue;
      if (normalizarRampa(b.rampa) !== rampaA) continue;
      const distancia = distanciaCuadrada(a, b);
      if (esMejorCandidato(a, b, mejorStand, distancia, mejorDistancia)) {
        mejor = j;
        mejorStand = b;
        mejorDistancia = distancia;
      }
    }
    if (mejor !== -1) {
      resultado[i] = mejor;
      usados.add(mejor);
    }
  }

  // 2. Respaldo por designador: elige la posición más cercana (o la misma
  //    rampa si no hay coordenadas).
  for (let i = 0; i < listaA.length; i += 1) {
    if (resultado[i] !== -1) continue;
    const a = listaA[i] as A;
    let mejor: number = -1;
    let mejorStand: B | null = null;
    let mejorDistancia = Number.POSITIVE_INFINITY;
    for (let j = 0; j < listaB.length; j += 1) {
      if (usados.has(j)) continue;
      const b = listaB[j] as B;
      if (claveDesignador(b.designador) !== claveDesignador(a.designador)) continue;
      const distancia = distanciaCuadrada(a, b);
      if (esMejorCandidato(a, b, mejorStand, distancia, mejorDistancia)) {
        mejor = j;
        mejorStand = b;
        mejorDistancia = distancia;
      }
    }
    if (mejor !== -1) {
      resultado[i] = mejor;
      usados.add(mejor);
    }
  }

  return resultado;
}
