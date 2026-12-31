// Círculo geodésico de 24 puntos alrededor de un centro (lat/lon en grados
// decimales) a una distancia (radio en metros) sobre la esfera terrestre.
import { formatearCoordenadaGRPlugin, type Coordenada } from './coords';

export const RADIO_TIERRA_METROS = 6378137;
export const PUNTOS_CIRCULO = 24;
const RADIANES = Math.PI / 180;

// Puntos del círculo, empezando por el norte y en sentido horario (cada 15° con
// 24 puntos). Cada vértice queda a `radioMetros` del centro.
export function generarPuntosCirculo(
  centro: Coordenada,
  radioMetros: number,
  cantidad: number = PUNTOS_CIRCULO,
): Coordenada[] {
  if (
    !Number.isFinite(centro.lat) ||
    !Number.isFinite(centro.lon) ||
    centro.lat < -90 ||
    centro.lat > 90 ||
    centro.lon < -180 ||
    centro.lon > 180
  ) {
    throw new Error('El centro del círculo no es una coordenada válida.');
  }
  if (!Number.isFinite(radioMetros) || radioMetros <= 0) {
    throw new Error('El radio del círculo debe ser mayor que 0 metros.');
  }
  if (!Number.isInteger(cantidad) || cantidad < 3) {
    throw new Error('El círculo debe tener al menos 3 puntos.');
  }
  const lat1 = centro.lat * RADIANES;
  const lon1 = centro.lon * RADIANES;
  const angulo = radioMetros / RADIO_TIERRA_METROS;
  const sinAngulo = Math.sin(angulo);
  const cosAngulo = Math.cos(angulo);
  const puntos: Coordenada[] = [];
  for (let i = 0; i < cantidad; i += 1) {
    const rumbo = (2 * Math.PI * i) / cantidad;
    const lat2 = Math.asin(
      Math.sin(lat1) * cosAngulo + Math.cos(lat1) * sinAngulo * Math.cos(rumbo),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(rumbo) * sinAngulo * Math.cos(lat1),
        cosAngulo - Math.sin(lat1) * Math.sin(lat2),
      );
    puntos.push({
      lat: lat2 / RADIANES,
      lon: ((lon2 / RADIANES + 540) % 360) - 180,
    });
  }
  return puntos;
}

// Texto con un punto por línea en formato GRPlugin (el mismo que admite COORD).
export function textoPuntosCirculoGRPlugin(
  centro: Coordenada,
  radioMetros: number,
  cantidad: number = PUNTOS_CIRCULO,
): string {
  return generarPuntosCirculo(centro, radioMetros, cantidad)
    .map((punto) => {
      const { lat, lon } = formatearCoordenadaGRPlugin(punto.lat, punto.lon);
      return `${lat} ${lon}`;
    })
    .join('\n');
}
