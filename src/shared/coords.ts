// Conversión de coordenadas entre los formatos del AIP, GRPlugin y grados decimales.
//
// Formatos AIP admitidos (latitud y longitud separadas por un espacio):
//   - Con separadores:  4*1*17:17.41"N 002*04*45.93"E  ·  40*28*19.15"N 003*33*38.87"W
//   - Compacto ENAIRE:  393253.57N 0024323.17E  ·  402820N 0033339W
// En el formato con separadores los grados pueden venir partidos en varios grupos
// (4*1 equivale a 41); se concatenan. Los minutos y segundos se separan con * o :.
//
// Formato GRPlugin: N040.27.38.990 / W003.34.00.450 (grados 3 dígitos, minutos 2,
// segundos 2 y milésimas de segundo 3: DD.MM.SS.sss). Al leer se admiten
// centésimas o milésimas. Los segundos decimales del AIP se pasan tal cual:
// 402738.99N 0033400.45W → N040.27.38.990 W003.34.00.450.

export interface Coordenada {
  lat: number;
  lon: number;
}

const NUMERO_GRADOS = '([0-9]+(?:\\s*[*°]\\s*[0-9]+)*?)';
const NUMERO_MINUTOS = '([0-9]{1,2})';
const NUMERO_SEGUNDOS = '([0-9]{1,2}(?:[.,][0-9]+)?)';
const SEPARADOR_GRADOS_MINUTOS = '\\s*[*°]\\s*';
const SEPARADOR_MINUTOS_SEGUNDOS = '\\s*[*°:]\\s*';
const COMILLA_OPCIONAL = '\\s*(?:"|\'\'|\')?\\s*';
const SEPARADOR_PAR = '(?:\\s*[,;/]\\s*|\\s+)';

const PATRON_AIP_SEPARADORES = new RegExp(
  `^${NUMERO_GRADOS}${SEPARADOR_GRADOS_MINUTOS}${NUMERO_MINUTOS}${SEPARADOR_MINUTOS_SEGUNDOS}${NUMERO_SEGUNDOS}${COMILLA_OPCIONAL}([NS])` +
    `${SEPARADOR_PAR}` +
    `${NUMERO_GRADOS}${SEPARADOR_GRADOS_MINUTOS}${NUMERO_MINUTOS}${SEPARADOR_MINUTOS_SEGUNDOS}${NUMERO_SEGUNDOS}${COMILLA_OPCIONAL}([EW])$`,
);

const PATRON_AIP_COMPACTO =
  /^(\d{2})(\d{2})(\d{2}(?:[.,]\d+)?)([NS])(?:\s*[,;/]\s*|\s+)(\d{3})(\d{2})(\d{2}(?:[.,]\d+)?)([EW])$/;

// Minutos y segundos admiten 1 o 2 dígitos al leer (hay ficheros con "E000.3.54.24").
const PATRON_GRPLUGIN_LAT = /^([NS])(\d{3})\.(\d{1,2})\.(\d{1,2})\.(\d{2,3})$/;
const PATRON_GRPLUGIN_LON = /^([EW])(\d{3})\.(\d{1,2})\.(\d{1,2})\.(\d{2,3})$/;

// Normaliza espacios, CRLF y comillas tipográficas.
export function normalizarTextoCoordenada(texto: string): string {
  return texto
    .replace(/\r\n?/g, ' ')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u201c\u201d\u201e\u201f\u2033\u2036\u00a8\u02ba]/g, '"')
    .replace(/[\u2018\u2019\u201a\u201b\u2032\u2035\u00b4`]/g, "'")
    .replace(/[\u00ba\u00b0]/g, '°')
    .replace(/\s+/g, ' ')
    .trim();
}

function convertirComponente(
  gradosTexto: string,
  minutosTexto: string,
  segundosTexto: string,
  hemisferio: string,
  tipo: 'lat' | 'lon',
): number | null {
  const grados = Number(gradosTexto);
  const minutos = Number(minutosTexto);
  const segundos = Number(segundosTexto.replace(',', '.'));
  if (!Number.isFinite(grados) || !Number.isFinite(minutos) || !Number.isFinite(segundos)) return null;
  if (minutos >= 60 || segundos >= 60) return null;

  const maximo = tipo === 'lat' ? 90 : 180;
  if (grados > maximo) return null;
  if (grados === maximo && (minutos > 0 || segundos > 0)) return null;

  const valor = grados + minutos / 60 + segundos / 3600;
  return hemisferio === 'S' || hemisferio === 'W' ? -valor : valor;
}

// AIP: "4*1*17:17.41\"N 002*04*45.93\"E" o "393253.57N 0024323.17E" → { lat, lon }.
export function parsearCoordenadaDMS(dms: string): Coordenada | null {
  if (typeof dms !== 'string') return null;
  const texto = normalizarTextoCoordenada(dms).toUpperCase();

  const compacto = PATRON_AIP_COMPACTO.exec(texto);
  if (compacto !== null) {
    const lat = convertirComponente(
      compacto[1] ?? '',
      compacto[2] ?? '',
      compacto[3] ?? '',
      compacto[4] ?? '',
      'lat',
    );
    const lon = convertirComponente(
      compacto[5] ?? '',
      compacto[6] ?? '',
      compacto[7] ?? '',
      compacto[8] ?? '',
      'lon',
    );
    if (lat === null || lon === null) return null;
    return { lat, lon };
  }

  const separado = PATRON_AIP_SEPARADORES.exec(texto);
  if (separado === null) return null;
  // Los grados pueden venir en varios grupos ("4*1"); se concatenan sus dígitos.
  const lat = convertirComponente(
    (separado[1] ?? '').replace(/\D/g, ''),
    separado[2] ?? '',
    separado[3] ?? '',
    separado[4] ?? '',
    'lat',
  );
  const lon = convertirComponente(
    (separado[5] ?? '').replace(/\D/g, ''),
    separado[6] ?? '',
    separado[7] ?? '',
    separado[8] ?? '',
    'lon',
  );
  if (lat === null || lon === null) return null;
  return { lat, lon };
}

interface PartesDMS {
  grados: number;
  minutos: number;
  segundos: number;
  fraccion: number;
}

// Redondea a `decimales` decimales de segundo acarreando minutos y grados si hace falta.
function descomponerDMS(valor: number, decimales: 2 | 3): PartesDMS {
  const unidades = decimales === 2 ? 100 : 1000;
  const total = Math.round(Math.abs(valor) * 3600 * unidades);
  const porGrado = 3600 * unidades;
  const porMinuto = 60 * unidades;
  const grados = Math.floor(total / porGrado);
  const restoGrados = total % porGrado;
  const minutos = Math.floor(restoGrados / porMinuto);
  const restoMinutos = restoGrados % porMinuto;
  const segundos = Math.floor(restoMinutos / unidades);
  const fraccion = restoMinutos % unidades;
  return { grados, minutos, segundos, fraccion };
}

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0');
}

function formatearComponenteDMS(valor: number, tipo: 'lat' | 'lon'): string {
  const partes = descomponerDMS(valor, 2);
  const hemisferio = tipo === 'lat' ? (valor < 0 ? 'S' : 'N') : valor < 0 ? 'W' : 'E';
  const grados = tipo === 'lon' ? String(partes.grados).padStart(3, '0') : String(partes.grados);
  return `${grados}*${dosDigitos(partes.minutos)}*${dosDigitos(partes.segundos)}.${dosDigitos(partes.fraccion)}"${hemisferio}`;
}

// Indica si el par lat/lon tiene coordenadas numéricas utilizables.
export function tieneCoordenadas(valor: { lat: number; lon: number }): boolean {
  return Number.isFinite(valor.lat) && Number.isFinite(valor.lon);
}

function validarCoordenada(lat: number, lon: number): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('Coordenada no válida: latitud y longitud deben ser números finitos');
  }
  if (lat < -90 || lat > 90) throw new Error(`Latitud fuera de rango: ${lat}`);
  if (lon < -180 || lon > 180) throw new Error(`Longitud fuera de rango: ${lon}`);
}

// { lat, lon } → "41*17*17.41\"N 002*04*45.93\"E" (formato canónico del AIP).
export function formatearCoordenadaDMS(lat: number, lon: number): string {
  validarCoordenada(lat, lon);
  return `${formatearComponenteDMS(lat, 'lat')} ${formatearComponenteDMS(lon, 'lon')}`;
}

function formatearComponenteGRPlugin(valor: number, tipo: 'lat' | 'lon'): string {
  const partes = descomponerDMS(valor, 3);
  const hemisferio = tipo === 'lat' ? (valor < 0 ? 'S' : 'N') : valor < 0 ? 'W' : 'E';
  return `${hemisferio}${String(partes.grados).padStart(3, '0')}.${dosDigitos(partes.minutos)}.${dosDigitos(partes.segundos)}.${String(partes.fraccion).padStart(3, '0')}`;
}

// { lat, lon } → "N040.27.38.990" / "W003.34.00.450" (DD.MM.SS.sss).
export function formatearCoordenadaGRPlugin(lat: number, lon: number): { lat: string; lon: string } {
  validarCoordenada(lat, lon);
  return {
    lat: formatearComponenteGRPlugin(lat, 'lat'),
    lon: formatearComponenteGRPlugin(lon, 'lon'),
  };
}

function parsearComponenteGRPlugin(texto: string, tipo: 'lat' | 'lon'): number | null {
  const patron = tipo === 'lat' ? PATRON_GRPLUGIN_LAT : PATRON_GRPLUGIN_LON;
  const coincidencia = patron.exec(texto);
  if (coincidencia === null) return null;
  const hemisferio = coincidencia[1] ?? '';
  const grados = coincidencia[2] ?? '';
  const minutos = coincidencia[3] ?? '';
  const segundos = coincidencia[4] ?? '';
  const decimales = coincidencia[5] ?? '';
  return convertirComponente(grados, minutos, `${segundos}.${decimales}`, hemisferio, tipo);
}

// Acepta el formato GRPlugin ("N040.27.38.990 W003.34.00.450") o grados decimales
// ("40.4939 -3.5639"); se usa en COORD y en el editor de stands.
export function parsearCoordenadaFlexible(texto: string): Coordenada | null {
  const grplugin = parsearCoordenadaGRPlugin(texto);
  if (grplugin !== null && Number.isFinite(grplugin.lat) && Number.isFinite(grplugin.lon)) {
    return { lat: grplugin.lat, lon: grplugin.lon };
  }
  const partes = texto
    .replace(/\r\n?/g, ' ')
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter((parte) => parte !== '');
  if (partes.length !== 2) return null;
  const lat = Number(partes[0]);
  const lon = Number(partes[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

// "N040.27.38.990" / "W003.34.00.450" → { lat, lon }.
// Admite las dos componentes juntas ("N040.27.38.990 W003.34.00.450" o separadas por
// ":" o ",") o una sola: en ese caso el campo que falta vale NaN.
export function parsearCoordenadaGRPlugin(s: string): Coordenada | null {
  if (typeof s !== 'string') return null;
  const texto = s.replace(/\r\n?/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  if (texto === '') return null;

  const partes = texto.split(/[\s,;:]+/).filter((parte) => parte !== '');
  if (partes.length === 1) {
    const unica = partes[0] ?? '';
    if (unica.startsWith('N') || unica.startsWith('S')) {
      const lat = parsearComponenteGRPlugin(unica, 'lat');
      return lat === null ? null : { lat, lon: Number.NaN };
    }
    if (unica.startsWith('E') || unica.startsWith('W')) {
      const lon = parsearComponenteGRPlugin(unica, 'lon');
      return lon === null ? null : { lat: Number.NaN, lon };
    }
    return null;
  }

  if (partes.length !== 2) return null;
  const lat = parsearComponenteGRPlugin(partes[0] ?? '', 'lat');
  const lon = parsearComponenteGRPlugin(partes[1] ?? '', 'lon');
  if (lat === null || lon === null) return null;
  return { lat, lon };
}
