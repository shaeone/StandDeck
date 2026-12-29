import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aNumeroAircraft,
  buscarAeronavesFaa,
  calcularDimensionesFaa,
  combinarDimensiones,
  descubrirUrlDescargaFaa,
  dimensionesAipDeStandAip,
  esAeronaveMayorQue,
  esBaseDatosAircraft,
  esFechaIsoValida,
  fechaIsoDeCabeceraHttp,
  fusionarDimensionesAipEnStands,
  hayVersionMasReciente,
  interpretarHeightAip,
  interpretarLengthAip,
  interpretarUsoAip,
  interpretarWingspanAip,
  interpretarWingspanMaxAcft,
  interpretarWingspanObservaciones,
  librasAKilogramos,
  mismaVersion,
  normalizarMaxAcft,
  normalizarVersionInfo,
  normalizarWtcIcao,
  parsearFechaActualizacionFaa,
  parsearFilasAircraftDatabase,
  piesAMetros,
  prepararStandsParaExportar,
  redondearMetrosAlAlza,
  resolverCodigoAeronave,
  resumirBaseAeronaves,
  type AircraftCharacteristics,
  type AircraftDatabase,
  type VersionInfo,
} from './aircraft-db';
import { crearStandDesdeAip } from './fusion';
import { valoresGrPluginPorDefecto } from './defaults';
import { completarAeronavesConHelicopteros, HELICOPTEROS } from './helicopteros';
import { exportarStandsGRPlugin } from './grplugin';
import type { Stand, StandAIP } from './types';

function version(fecha: string, extra: Partial<VersionInfo> = {}): VersionInfo {
  return { fechaActualizacion: fecha, urlDescarga: 'https://www.faa.gov/x', ...extra };
}

test('resumirBaseAeronaves: base vacía y base con versión FAA', () => {
  assert.deepEqual(resumirBaseAeronaves(null), { registros: 0, fecha: null });
  const db = {
    A320: { sourceVersion: '2025-01-07' },
    B738: { sourceVersion: '2025-01-07' },
  } as unknown as AircraftDatabase;
  assert.deepEqual(resumirBaseAeronaves(db), { registros: 2, fecha: '2025-01-07' });
});

test('conversiones: pies a metros (2 decimales) y libras a kg (entero)', () => {
  assert.equal(piesAMetros(112.6), 34.32);
  assert.equal(piesAMetros(117.4), 35.78);
  assert.equal(piesAMetros(129.5), 39.47);
  assert.equal(piesAMetros(41.4), 12.62);
  assert.equal(piesAMetros(1), 0.3);
  assert.equal(librasAKilogramos(174200), 79016);
  assert.equal(librasAKilogramos(12500), 5670);
  assert.equal(librasAKilogramos(1000), 454);
});

test('parser: cabeceras modernas de ACD_Data con y sin winglets', () => {
  const filas = [
    [
      'ICAO_Code',
      'FAA_Designator',
      'Manufacturer',
      'Model_FAA',
      'Model_BADA',
      'Approach_Speed_knot',
      'Approach_Speed_minimum_knot',
      'Wingspan_ft_without_winglets_sharklets',
      'Wingspan_ft_with_winglets_sharklets',
      'Length_ft',
      'Tail_Height_at_OEW_ft',
      'MTOW_lb',
      'ICAO_WTC',
      'FAA_Weight',
    ],
    [
      'B738',
      'B738',
      'BOEING',
      'Boeing 737-800',
      'Boeing B737-800',
      144,
      140,
      112.6,
      117.4,
      129.5,
      41.4,
      174200,
      'Medium',
      'Large',
    ],
    [
      'A388',
      'A388',
      'AIRBUS',
      'Airbus A380-800',
      'Airbus A380-841',
      138,
      135,
      261.7,
      null,
      238.6,
      79,
      1267658,
      'Super',
      'Super',
    ],
  ];
  const resultado = parsearFilasAircraftDatabase(filas, '2025-01-07');
  assert.deepEqual(resultado.avisos, []);
  assert.deepEqual(Object.keys(resultado.db).sort(), ['A388', 'B738']);
  assert.deepEqual(resultado.db['B738'], {
    icaoCode: 'B738',
    manufacturer: 'BOEING',
    model: 'Boeing 737-800',
    wingspanM: 34.32,
    wingspanWithWingletsM: 35.78,
    lengthM: 39.47,
    tailHeightM: 12.62,
    wtcIcao: 'M',
    wtcFaa: 'Large',
    mtowKg: 79016,
    approachSpeedKt: 144,
    sourceVersion: '2025-01-07',
  });
  assert.equal(resultado.db['A388'].wingspanM, 79.77);
  assert.equal(resultado.db['A388'].wingspanWithWingletsM, null);
  assert.equal(resultado.db['A388'].wtcIcao, 'J');
  assert.equal(resultado.db['A388'].wtcFaa, 'Super');
  assert.equal(resultado.db['A388'].mtowKg, Math.round(1267658 * 0.453592));
  assert.equal(resultado.db['A388'].sourceVersion, '2025-01-07');
});

test('parser: cabeceras antiguas, fila de cabecera no primera y una sola envergadura', () => {
  const filas = [
    ['Base de datos de aeronaves', null, null],
    [
      'ICAO Code',
      'Manufacturer',
      'Model',
      'Wingspan (ft)',
      'Length (ft)',
      'Tail Height (ft)',
      'ICAO WTC',
      'FAA WTC',
      'Maximum Takeoff Weight',
      'Approach Speed (kt)',
    ],
    ['A320', 'AIRBUS', 'Airbus A320', 117.5, 123.3, 39.6, 'Medium', 'Large', 171961, 136],
    ['B744', 'BOEING', 'Boeing 747-400', 211.4, 231.1, 63.4, 'H', 'Heavy', '875,000', '150'],
  ];
  const resultado = parsearFilasAircraftDatabase(filas, '2024-10-01');
  assert.deepEqual(resultado.avisos, []);
  const a320 = resultado.db['A320'];
  assert.equal(a320.wingspanM, 35.81);
  assert.equal(a320.wingspanWithWingletsM, null);
  assert.equal(a320.lengthM, 37.58);
  assert.equal(a320.tailHeightM, 12.07);
  assert.equal(a320.wtcIcao, 'M');
  assert.equal(a320.wtcFaa, 'Large');
  assert.equal(a320.mtowKg, Math.round(171961 * 0.453592));
  assert.equal(a320.approachSpeedKt, 136);
  const b744 = resultado.db['B744'];
  assert.equal(b744.wtcIcao, 'H');
  assert.equal(b744.mtowKg, Math.round(875000 * 0.453592));
  assert.equal(b744.approachSpeedKt, 150);
});

test('parser: columnas ausentes quedan como null con avisos y sin ICAO Code lanza error', () => {
  const resultado = parsearFilasAircraftDatabase(
    [
      ['ICAO Code', 'Model'],
      ['C172', 'Cessna 172'],
    ],
    'v1',
  );
  assert.deepEqual(resultado.db['C172'], {
    icaoCode: 'C172',
    manufacturer: '',
    model: 'Cessna 172',
    wingspanM: null,
    wingspanWithWingletsM: null,
    lengthM: null,
    tailHeightM: null,
    wtcIcao: null,
    wtcFaa: null,
    mtowKg: null,
    approachSpeedKt: null,
    sourceVersion: 'v1',
  });
  assert.ok(resultado.avisos.length >= 8);
  assert.ok(resultado.avisos.some((aviso) => aviso.includes('Manufacturer')));
  assert.ok(resultado.avisos.some((aviso) => aviso.includes('MTOW')));
  assert.throws(
    () =>
      parsearFilasAircraftDatabase(
        [
          ['Manufacturer', 'Model'],
          ['BOEING', '737-800'],
        ],
        'v1',
      ),
    /ICAO Code/,
  );
  assert.throws(() => parsearFilasAircraftDatabase([], 'v1'), /ICAO Code/);
  assert.throws(
    () =>
      parsearFilasAircraftDatabase(
        [
          ['ICAO Code', 'Model'],
          [null, 'sin código'],
          ['  ', 'vacío'],
        ],
        'v1',
      ),
    /filas con código ICAO/,
  );
});

test('parser: ignora filas vacías, conserva la última fila duplicada y tolera valores sucios', () => {
  const filas = [
    [
      'ICAO Code',
      'Manufacturer',
      'Model',
      'Wingspan (ft)',
      'Length (ft)',
      'Tail Height (ft)',
      'ICAO WTC',
      'FAA WTC',
      'MTOW (lb)',
      'Approach Speed (kt)',
    ],
    [null, null, null, null, null, null, null, null, null, null],
    ['B738', 'BOEING', '737-800 antiguo', 100, 100, 30, 'M', 'Large', 'N/A', 140],
    ['', 'NADIE', 'Vacío', 1, 1, 1, 'L', 'Small', 1, 1],
    ['b738', 'BOEING', 'Boeing 737-800', 112.6, 129.5, 41.4, 'Medium', 'Large', '174,200', '144'],
    ['BE20', 'BEECH', 'King Air 200', 54.5, 43.5, 14.3, 'Light/Medium', 'Small+', '12,500', 'tbd'],
    ['C172', 'CESSNA', 'Cessna 172', 'N/A', 27.2, 8.9, ' Light ', 'Small', '2,550', 61],
  ];
  const resultado = parsearFilasAircraftDatabase(filas, 'v2');
  assert.deepEqual(Object.keys(resultado.db).sort(), ['B738', 'BE20', 'C172']);
  const b738 = resultado.db['B738'];
  assert.equal(b738.model, 'Boeing 737-800');
  assert.equal(b738.wingspanM, 34.32);
  assert.equal(b738.mtowKg, 79016);
  assert.equal(b738.approachSpeedKt, 144);
  assert.equal(resultado.db['BE20'].wtcIcao, null);
  assert.equal(resultado.db['BE20'].wtcFaa, 'Small+');
  assert.equal(resultado.db['BE20'].mtowKg, 5670);
  assert.equal(resultado.db['BE20'].approachSpeedKt, null);
  assert.equal(resultado.db['C172'].wtcIcao, 'L');
  assert.equal(resultado.db['C172'].wingspanM, null);
  assert.equal(resultado.db['C172'].lengthM, 8.29);
  assert.ok(resultado.avisos.some((aviso) => aviso.includes('duplicado') && aviso.includes('B738')));
  assert.ok(resultado.avisos.some((aviso) => aviso.includes('Light/Medium')));
});

test('parser: WTC ICAO en letras o palabras y valores no reconocidos', () => {
  assert.equal(normalizarWtcIcao('L'), 'L');
  assert.equal(normalizarWtcIcao('m'), 'M');
  assert.equal(normalizarWtcIcao('J'), 'J');
  assert.equal(normalizarWtcIcao('Light'), 'L');
  assert.equal(normalizarWtcIcao('Medium'), 'M');
  assert.equal(normalizarWtcIcao('Heavy'), 'H');
  assert.equal(normalizarWtcIcao('Super'), 'J');
  assert.equal(normalizarWtcIcao('Light/Medium'), null);
  assert.equal(normalizarWtcIcao('NOWGT'), null);
  assert.equal(normalizarWtcIcao(null), null);
  assert.equal(normalizarWtcIcao(''), null);
});

test('parser: unidades en metros y kg si la cabecera lo indica', () => {
  const resultado = parsearFilasAircraftDatabase(
    [
      ['ICAO Code', 'Manufacturer', 'Wingspan (m)', 'Length (m)', 'Tail Height (m)', 'MTOW (kg)'],
      ['X1', 'TEST', '35.794', '39.47', '12.6', '79015.7'],
    ],
    'v3',
  );
  const avion = resultado.db['X1'];
  assert.equal(avion.wingspanM, 35.79);
  assert.equal(avion.lengthM, 39.47);
  assert.equal(avion.tailHeightM, 12.6);
  assert.equal(avion.mtowKg, 79016);
});

test('aNumeroAircraft: números, texto con separadores y valores vacíos', () => {
  assert.equal(aNumeroAircraft(12.5), 12.5);
  assert.equal(aNumeroAircraft('174,200'), 174200);
  assert.equal(aNumeroAircraft(' 129.5 '), 129.5);
  assert.equal(aNumeroAircraft('N/A'), null);
  assert.equal(aNumeroAircraft('tbd'), null);
  assert.equal(aNumeroAircraft(''), null);
  assert.equal(aNumeroAircraft('abc'), null);
  assert.equal(aNumeroAircraft(null), null);
  assert.equal(aNumeroAircraft(Number.NaN), null);
});

test('fecha "Last updated" de la FAA y Last-Modified HTTP', () => {
  assert.equal(
    parsearFechaActualizacionFaa('<div class="mb-4">Last updated: Tuesday, January 7, 2025</div>'),
    '2025-01-07',
  );
  assert.equal(parsearFechaActualizacionFaa('Last updated: January 7, 2025'), '2025-01-07');
  assert.equal(parsearFechaActualizacionFaa('last updated: 2025-01-07'), '2025-01-07');
  assert.equal(parsearFechaActualizacionFaa('Last updated: February 31, 2025'), null);
  assert.equal(parsearFechaActualizacionFaa('No hay fecha'), null);
  assert.equal(parsearFechaActualizacionFaa(''), null);
  assert.equal(fechaIsoDeCabeceraHttp('Fri, 03 Jan 2025 16:15:15 GMT'), '2025-01-03');
  assert.equal(fechaIsoDeCabeceraHttp('no es una fecha'), null);
  assert.equal(fechaIsoDeCabeceraHttp(null), null);
  assert.equal(esFechaIsoValida('2025-01-07'), true);
  assert.equal(esFechaIsoValida('2025-02-30'), false);
  assert.equal(esFechaIsoValida('07/01/2025'), false);
});

test('descubrirUrlDescargaFaa: enlace sin extensión, .xlsx directo y sin enlaces válidos', () => {
  const pagina =
    '<a href="/airports/engineering/aircraft_char_database/aircraft_data">Aircraft Characteristics (October 2024)</a>';
  assert.equal(
    descubrirUrlDescargaFaa(pagina, 'https://www.faa.gov/airports/engineering/aircraft_char_database'),
    'https://www.faa.gov/airports/engineering/aircraft_char_database/aircraft_data',
  );
  const conXlsx =
    '<a href="/sites/faa.gov/files/otra.pdf">PDF</a><a href="/sites/faa.gov/files/FAA-Aircraft-Char-DB.xlsx">Excel</a>';
  assert.equal(
    descubrirUrlDescargaFaa(conXlsx, 'https://www.faa.gov/airports/engineering/aircraft_char_database'),
    'https://www.faa.gov/sites/faa.gov/files/FAA-Aircraft-Char-DB.xlsx',
  );
  const ambos =
    '<a href="/airports/engineering/aircraft_char_database/aircraft_data">Datos</a><a href="/sites/faa.gov/files/ACD.xlsx">Excel</a>';
  assert.equal(
    descubrirUrlDescargaFaa(ambos, 'https://www.faa.gov/airports/engineering/aircraft_char_database'),
    'https://www.faa.gov/sites/faa.gov/files/ACD.xlsx',
  );
  assert.equal(descubrirUrlDescargaFaa('<a href="/otra-cosa.html">x</a>', 'https://www.faa.gov/x'), null);
  assert.equal(descubrirUrlDescargaFaa('<a href="mailto:a@b.c">mail</a>', 'https://www.faa.gov/x'), null);
});

test('comparación de versiones por fecha ISO, ETag y posposición', () => {
  assert.equal(hayVersionMasReciente(version('2025-01-07'), null), true);
  assert.equal(hayVersionMasReciente(version('2025-01-07'), version('2025-01-07')), false);
  assert.equal(hayVersionMasReciente(version('2025-02-01'), version('2025-01-07')), true);
  assert.equal(hayVersionMasReciente(version('2024-12-31'), version('2025-01-07')), false);
  assert.equal(
    hayVersionMasReciente(version('2025-01-07', { etag: 'b' }), version('2025-01-07', { etag: 'a' })),
    true,
  );
  assert.equal(
    hayVersionMasReciente(version('2025-01-07', { etag: 'a' }), version('2025-01-07', { etag: 'a' })),
    false,
  );
  assert.equal(
    hayVersionMasReciente(version('2024-12-31', { etag: 'b' }), version('2025-01-07', { etag: 'a' })),
    false,
  );
  assert.equal(
    hayVersionMasReciente(
      version('sin-fecha', { etag: 'nuevo' }),
      version('sin-fecha', { etag: 'viejo' }),
    ),
    true,
  );
  assert.equal(mismaVersion(version('2025-01-07'), version('2025-01-07')), true);
  assert.equal(
    mismaVersion(version('2025-01-07', { etag: 'a' }), version('2025-01-07', { etag: 'a' })),
    true,
  );
  assert.equal(
    mismaVersion(version('2025-01-07', { etag: 'a' }), version('2025-01-07', { etag: 'b' })),
    false,
  );
  assert.equal(mismaVersion(version('2025-01-07'), version('2025-02-01')), false);
});

test('normalizarVersionInfo y esBaseDatosAircraft validan datos de disco/IPC', () => {
  assert.deepEqual(
    normalizarVersionInfo({
      fechaActualizacion: ' 2025-01-07 ',
      urlDescarga: 'https://www.faa.gov/x',
      etag: ' "abc" ',
      lastModified: '',
    }),
    {
      fechaActualizacion: '2025-01-07',
      urlDescarga: 'https://www.faa.gov/x',
      etag: '"abc"',
    },
  );
  assert.equal(normalizarVersionInfo({ fechaActualizacion: '', urlDescarga: 'x' }), null);
  assert.equal(normalizarVersionInfo({ fechaActualizacion: '2025-01-07' }), null);
  assert.equal(normalizarVersionInfo(null), null);
  assert.equal(normalizarVersionInfo([]), null);

  const resultado = parsearFilasAircraftDatabase(
    [
      ['ICAO Code', 'Manufacturer'],
      ['C172', 'CESSNA'],
    ],
    'v1',
  );
  assert.equal(esBaseDatosAircraft(resultado.db), true);
  assert.equal(esBaseDatosAircraft({}), false);
  assert.equal(esBaseDatosAircraft({ C172: { icaoCode: 'B738' } }), false);
  assert.equal(esBaseDatosAircraft([]), false);
  assert.equal(esBaseDatosAircraft(null), false);
});

// --- AIP: USE desde HEL/GA, envergadura en metros y tabla FAA -----------------

function aeronave(
  icaoCode: string,
  manufacturer: string,
  model: string,
  wingspanM: number | null,
  wingspanWithWingletsM: number | null = null,
  lengthM: number | null = null,
  tailHeightM: number | null = null,
): AircraftCharacteristics {
  return {
    icaoCode,
    manufacturer,
    model,
    wingspanM,
    wingspanWithWingletsM,
    lengthM,
    tailHeightM,
    wtcIcao: null,
    wtcFaa: null,
    mtowKg: null,
    approachSpeedKt: null,
    sourceVersion: 'test',
  };
}

const DB: AircraftDatabase = {
  A320: aeronave('A320', 'AIRBUS', 'Airbus A320', 34.11, 35.81, 37.57, 11.76),
  A321: aeronave('A321', 'AIRBUS', 'Airbus A321', 34.11, 35.81, 44.51, 11.76),
  A388: aeronave('A388', 'AIRBUS', 'Airbus A380-800', 79.77, null, 72.72, 24.09),
  B738: aeronave('B738', 'BOEING', 'Boeing 737-800', 34.32, 35.78, 39.47, 12.62),
  C172: aeronave('C172', 'CESSNA', 'Cessna 172', 11, null, 8.28, 2.72),
  PA34: aeronave('PA34', 'PIPER', 'Piper PA-34 Seneca', 11.86, null, 8.72, 3.02),
  EC45: aeronave('EC45', 'AIRBUS HELICOPTERS', 'Eurocopter EC145', 11, null, 13, 3.8),
  T34: aeronave('T34', 'TEST', 'Sin winglets', 34.11),
};

function standMinimo(extra: Partial<Stand>): Stand {
  return {
    id: 'id-1',
    icao: 'LEMD',
    designador: '1',
    rampa: '',
    lat: 40,
    lon: -3,
    salida: 'desconocida',
    maxAcft: '',
    incompatibilidades: [],
    origen: 'aip',
    ...valoresGrPluginPorDefecto(),
    ...extra,
  };
}

function aipMinimo(maxAcft: string, extra: Partial<StandAIP> = {}): StandAIP {
  return {
    icao: 'LEMD',
    designador: '1',
    rampa: '',
    lat: 40,
    lon: -3,
    salida: 'desconocida',
    maxAcft,
    incompatibilidades: [],
    ...extra,
  };
}

const FECHA_PRUEBA = new Date('2026-01-02T03:04:05.000Z');

test('interpretarUsoAip: HEL→H, GA/AVIACIÓN GENERAL→P y otros usos de la guía', () => {
  assert.equal(interpretarUsoAip('Uso exclusivo HEL // Exclusive HEL use.'), 'H');
  assert.equal(interpretarUsoAip('HEL MAX DIM 14 m'), 'H');
  assert.equal(interpretarUsoAip('HEL MAX LEN 19.50 m'), 'H');
  assert.equal(interpretarUsoAip('GA MAX SPAN 11.86 m INCOMP. 10A.'), 'P');
  assert.equal(interpretarUsoAip('AVIACIÓN GENERAL'), 'P');
  assert.equal(interpretarUsoAip('General aviation'), 'P');
  assert.equal(interpretarUsoAip('AVIACIÓN DE NEGOCIOS'), 'B');
  assert.equal(interpretarUsoAip('CARGA'), 'C');
  assert.equal(interpretarUsoAip('MILITARY USE'), 'M');
  assert.equal(interpretarUsoAip('HELICÓPTEROS MILITARES'), 'I');
  assert.equal(interpretarUsoAip('400 Hz - A/C'), '');
  assert.equal(interpretarUsoAip('INCOMP. 50-52'), '');
  assert.equal(interpretarUsoAip('Uso exclusivo SAP (Servicio Aéreo Policía)'), '');
  assert.equal(interpretarUsoAip(''), '');
});

test('envergadura en metros: MAX ACFT y observaciones (sin confundir MAX LEN)', () => {
  assert.equal(interpretarWingspanMaxAcft('30 m (4)'), 30);
  assert.equal(interpretarWingspanMaxAcft('30m (4)'), 30);
  assert.equal(interpretarWingspanMaxAcft('20 m (4)'), 20);
  assert.equal(interpretarWingspanMaxAcft('23.5 m'), 23.5);
  assert.equal(interpretarWingspanMaxAcft('D = 23 m'), 23);
  assert.equal(interpretarWingspanMaxAcft('HEL MAX DIM 14 m'), 14);
  assert.equal(interpretarWingspanMaxAcft('A320'), null);
  assert.equal(interpretarWingspanMaxAcft('–'), null);
  assert.equal(interpretarWingspanMaxAcft('HEL MAX LEN 19.50 m'), null);
  assert.equal(interpretarWingspanMaxAcft('MAX LEN 45 m'), null);
  assert.equal(interpretarWingspanMaxAcft(''), null);

  assert.equal(interpretarWingspanObservaciones('GA MAX SPAN 11.86 m INCOMP. 10A.'), 11.86);
  assert.equal(interpretarWingspanObservaciones('400 Hz - A/C Max Span 47.57 m. (1)'), 47.57);
  assert.equal(interpretarWingspanObservaciones('INCOMP. 15 Max Span 24.0 m'), 24);
  assert.equal(interpretarWingspanObservaciones('MAX WINGSPAN: 13.03 m'), 13.03);
  assert.equal(interpretarWingspanObservaciones('Envergadura MAX: 13.03 m'), 13.03);
  assert.equal(interpretarWingspanObservaciones('HEL MAX DIM 14 mINCOMP. 7D'), 14);
  assert.equal(interpretarWingspanObservaciones('D = 23 m'), 23);
  assert.equal(interpretarWingspanObservaciones('HEL MAX LEN 19.50 m'), null);
  assert.equal(interpretarWingspanObservaciones('MAX LEN 44.51 m'), null);
  assert.equal(interpretarWingspanObservaciones('Longitud MAX 9 m'), null);
  assert.equal(interpretarWingspanObservaciones('MAX envergadura 15.'), null);

  assert.equal(interpretarWingspanAip('30 m (4)', ''), 30);
  assert.equal(interpretarWingspanAip('PA34', 'GA MAX SPAN 11.86 m INCOMP. 10A.'), 11.86);
  assert.equal(interpretarWingspanAip('A320', ''), null);
});

test('largo y alto en metros: MAX LEN/LONGITUD y MAX HEIGHT/HGT/ALTURA', () => {
  assert.equal(interpretarLengthAip('HEL MAX LEN 19.50 m', ''), 19.5);
  assert.equal(interpretarLengthAip('', 'MAX LEN 44.51 m'), 44.51);
  assert.equal(interpretarLengthAip('', 'Longitud MAX 9 m'), 9);
  assert.equal(interpretarLengthAip('', 'MAX LONITUD 10,5 m'), 10.5);
  assert.equal(interpretarLengthAip('A320', 'MAX SPAN 35 m'), null);
  assert.equal(interpretarLengthAip('30 m (4)', ''), null);
  assert.equal(interpretarHeightAip('', 'MAX HEIGHT 8.5 m'), 8.5);
  assert.equal(interpretarHeightAip('', 'MAX HGT: 12 m'), 12);
  assert.equal(interpretarHeightAip('', 'Altura MAX 6 m'), 6);
  assert.equal(interpretarHeightAip('A320', 'MAX SPAN 35 m'), null);
});

test('redondearMetrosAlAlza: la envergadura máxima FAA (con/sin winglets) se redondea al alza', () => {
  assert.equal(redondearMetrosAlAlza(34.11), 35);
  assert.equal(redondearMetrosAlAlza(35.81), 36);
  assert.equal(redondearMetrosAlAlza(36), 36);
  const envergaduraRedondeada = (maxAcft: string, db: AircraftDatabase | null): number | null => {
    const maximo = calcularDimensionesFaa(maxAcft, db).wingspanMax;
    return maximo === null ? null : redondearMetrosAlAlza(maximo);
  };
  assert.equal(envergaduraRedondeada('A320', DB), 36);
  assert.equal(envergaduraRedondeada('B738, A321', DB), 36);
  assert.equal(envergaduraRedondeada('B738 (2)', DB), 36);
  assert.equal(envergaduraRedondeada('T34', DB), 35);
  assert.equal(envergaduraRedondeada('A388', DB), 80);
  assert.equal(envergaduraRedondeada('C172', DB), 11);
  assert.equal(envergaduraRedondeada('A320W', DB), 36);
  assert.equal(envergaduraRedondeada('B3XM', DB), null);
  assert.equal(envergaduraRedondeada('30 m (4)', DB), null);
  assert.equal(envergaduraRedondeada('A320', null), null);
});

test('calcularDimensionesFaa: ancho, largo y alto máximos entre códigos y con/sin winglets', () => {
  assert.deepEqual(calcularDimensionesFaa('A320', DB), {
    wingspanMax: 35.81,
    lengthMax: 37.57,
    heightMax: 11.76,
  });
  assert.deepEqual(calcularDimensionesFaa('A320, A321', DB), {
    wingspanMax: 35.81,
    lengthMax: 44.51,
    heightMax: 11.76,
  });
  assert.deepEqual(calcularDimensionesFaa('B738 (2)', DB), {
    wingspanMax: 35.78,
    lengthMax: 39.47,
    heightMax: 12.62,
  });
  assert.deepEqual(calcularDimensionesFaa('', DB), {
    wingspanMax: null,
    lengthMax: null,
    heightMax: null,
  });
  assert.deepEqual(calcularDimensionesFaa('A320', null), {
    wingspanMax: null,
    lengthMax: null,
    heightMax: null,
  });
});

test('helicópteros: suplemento FAA y fusión sin pisar los datos de la ACD', () => {
  assert.equal(Object.keys(HELICOPTEROS).length, 67);
  for (const [codigo, helicoptero] of Object.entries(HELICOPTEROS)) {
    assert.equal(helicoptero.icaoCode, codigo);
    assert.ok((helicoptero.wingspanM ?? 0) > 0, `${codigo}: rotor`);
    assert.ok((helicoptero.lengthM ?? 0) > 0, `${codigo}: largo`);
    assert.ok((helicoptero.tailHeightM ?? 0) > 0, `${codigo}: alto`);
    assert.ok((helicoptero.mtowKg ?? 0) > 0, `${codigo}: MTOW`);
    assert.equal(helicoptero.wingspanWithWingletsM, null);
    assert.equal(helicoptero.approachSpeedKt, null);
  }
  assert.equal(HELICOPTEROS['V22'], undefined); // el V-22 ya está en la ACD
  const ec45 = HELICOPTEROS['EC45'];
  assert.equal(ec45?.wingspanM, 11); // rotor de 36,1 ft
  assert.equal(ec45?.lengthM, 13.01); // 42,7 ft
  assert.equal(ec45?.tailHeightM, 3.96); // 13 ft
  assert.equal(ec45?.mtowKg, 3585); // 7904 lb
  assert.equal(ec45?.wtcIcao, 'L');
  assert.equal(ec45?.wtcFaa, 'Small');
  assert.equal(ec45?.sourceVersion, '2023-01-05');
  assert.equal(HELICOPTEROS['A139']?.mtowKg, 6800);
  assert.equal(HELICOPTEROS['A139']?.wtcIcao, 'L');
  assert.equal(HELICOPTEROS['A189']?.wtcIcao, 'M');
  assert.equal(HELICOPTEROS['H47']?.wtcFaa, 'Large');
  assert.equal(HELICOPTEROS['H160']?.wtcIcao, 'L');
  assert.equal(HELICOPTEROS['EC75']?.wtcIcao, 'M');
  const wg30 = HELICOPTEROS['WG30'];
  assert.equal(wg30?.manufacturer, 'Westland Helicopters');
  assert.equal(wg30?.wingspanM, 13.31); // rotor principal
  assert.equal(wg30?.lengthM, 15.91);
  assert.equal(wg30?.tailHeightM, 4.74);
  assert.equal(wg30?.mtowKg, 5818);
  assert.equal(wg30?.wtcIcao, 'L');

  assert.equal(completarAeronavesConHelicopteros(null), null);
  const completa = completarAeronavesConHelicopteros(DB);
  assert.ok(completa !== null);
  // EC45 ya existe en la base de prueba: se conserva la entrada original.
  assert.equal(completa['EC45']?.model, 'Eurocopter EC145');
  assert.equal(completa['S61']?.icaoCode, 'S61');
  assert.equal(
    Object.keys(completa).length,
    Object.keys(DB).length + Object.keys(HELICOPTEROS).length - 1,
  );
  assert.equal(DB['S61'], undefined); // no modifica la base original
  const soloHelicopteros = completarAeronavesConHelicopteros({}) ?? {};
  assert.deepEqual(buscarAeronavesFaa('h145', soloHelicopteros).map((a) => a.icaoCode), ['EC45']);
  assert.deepEqual(buscarAeronavesFaa('aw139', soloHelicopteros).map((a) => a.icaoCode), ['A139']);
  assert.deepEqual(buscarAeronavesFaa('airbus h175', soloHelicopteros).map((a) => a.icaoCode), ['EC75']);
});

test('calcularDimensionesFaa: helicópteros con guion y alias de código AIP', () => {
  const completa = completarAeronavesConHelicopteros({}) ?? {};
  assert.deepEqual(calcularDimensionesFaa('EC-145 (4)', completa), {
    wingspanMax: 11,
    lengthMax: 13.01,
    heightMax: 3.96,
  });
  assert.deepEqual(calcularDimensionesFaa('H-145', completa), {
    wingspanMax: 11,
    lengthMax: 13.01,
    heightMax: 3.96,
  });
  assert.deepEqual(calcularDimensionesFaa('S61', completa), {
    wingspanMax: 18.9,
    lengthMax: 22.19,
    heightMax: 5.79,
  });
  assert.deepEqual(calcularDimensionesFaa('A-109', completa), {
    wingspanMax: 11,
    lengthMax: 13.05,
    heightMax: 3.51,
  });
  assert.deepEqual(calcularDimensionesFaa('S-70', completa), {
    wingspanMax: 16.4,
    lengthMax: 19.75,
    heightMax: 5.12,
  });
  assert.deepEqual(calcularDimensionesFaa('AW-139', completa), {
    wingspanMax: 12.98,
    lengthMax: 16.67,
    heightMax: 5,
  });
});

test('medidas comunes: el AIP explícito manda sobre FAA y combinar usa el mayor con aviso', () => {
  assert.deepEqual(dimensionesAipDeStandAip(aipMinimo('A320'), DB), {
    wingspanMax: 35.81,
    lengthMax: 37.57,
    heightMax: 11.76,
  });
  const explicito = aipMinimo('A320', { wingspanM: 30, lengthM: 20, heightM: 6 });
  assert.deepEqual(dimensionesAipDeStandAip(explicito, DB), {
    wingspanMax: 30,
    lengthMax: 20,
    heightMax: 6,
  });
  const pa34 = aipMinimo('PA34', { wingspanM: 11.86, lengthM: 8.72 });
  assert.deepEqual(dimensionesAipDeStandAip(pa34, DB), {
    wingspanMax: 11.86,
    lengthMax: 8.72,
    heightMax: 3.02,
  });

  const combinadas = combinarDimensiones(
    { wingspanMax: 36, lengthMax: 20, heightMax: 8 },
    { wingspanMax: 30, lengthMax: 25, heightMax: 8 },
    'AIP',
    'GRPlugin',
    '614',
  );
  assert.deepEqual(combinadas.dimensiones, { wingspanMax: 36, lengthMax: 25, heightMax: 8 });
  assert.equal(combinadas.cambiado, true);
  assert.equal(combinadas.avisos.length, 2);
  assert.match(
    combinadas.avisos[0] ?? '',
    /Stand 614: WINGSPAN distinto entre AIP \(36 m\) y GRPlugin \(30 m\); se usa el mayor \(36 m\)/,
  );
  assert.match(
    combinadas.avisos[1] ?? '',
    /Stand 614: LENGTH distinto entre AIP \(20 m\) y GRPlugin \(25 m\); se usa el mayor \(25 m\)/,
  );

  // Si solo una fuente tiene la medida, se escribe sin aviso.
  const soloUna = combinarDimensiones(
    { wingspanMax: null, lengthMax: null, heightMax: null },
    { wingspanMax: 30, lengthMax: null, heightMax: null },
    'AIP',
    'GRPlugin',
    '1',
  );
  assert.deepEqual(soloUna.dimensiones, { wingspanMax: 30, lengthMax: null, heightMax: null });
  assert.deepEqual(soloUna.avisos, []);
});

test('fusionarDimensionesAipEnStands: escribe ancho, largo y alto del AIP en campos GRPlugin y avisa diferencias', () => {
  const existentes = [
    standMinimo({ designador: '1', wingspanMax: 50, lengthMax: 20, heightMax: 8 }),
    standMinimo({ designador: '2', wingspanMax: 30, lengthMax: 50, heightMax: 5 }),
    standMinimo({ designador: '9', wingspanMax: 12 }),
  ];
  const aipNuevo = [aipMinimo('A320', { designador: '1' }), aipMinimo('A320', { designador: '2' })];
  const resultado = fusionarDimensionesAipEnStands(existentes, aipNuevo, DB);
  assert.equal(resultado.modificados, 2);
  assert.deepEqual(resultado.avisos.length, 6);
  // Stand 1: GRPlugin mayor en ancho; AIP mayor en largo y alto.
  assert.equal(resultado.stands[0]?.wingspanMax, 50);
  assert.equal(resultado.stands[0]?.lengthMax, 37.57);
  assert.equal(resultado.stands[0]?.heightMax, 11.76);
  // Stand 2: AIP mayor en ancho y alto; GRPlugin mayor en largo.
  assert.equal(resultado.stands[1]?.wingspanMax, 35.81);
  assert.equal(resultado.stands[1]?.lengthMax, 50);
  assert.equal(resultado.stands[1]?.heightMax, 11.76);
  // Stand sin AIP: no se toca.
  assert.equal(resultado.stands[2]?.wingspanMax, 12);
  const texto = resultado.avisos.join('\n');
  assert.match(texto, /Stand 1: WINGSPAN distinto entre el valor existente \(50 m\) y AIP \(35\.81 m\); se usa el mayor \(50 m\)/);
  assert.match(texto, /Stand 2: WINGSPAN distinto entre el valor existente \(30 m\) y AIP \(35\.81 m\); se usa el mayor \(35\.81 m\)/);
});

test('buscarAeronavesFaa: por ICAO o por nombre, sin acentos y con límite', () => {
  assert.deepEqual(buscarAeronavesFaa('A320', DB).map((a) => a.icaoCode), ['A320']);
  assert.equal(buscarAeronavesFaa('a320', DB)[0]?.icaoCode, 'A320');
  assert.deepEqual(buscarAeronavesFaa('airbus', DB, 10).map((a) => a.icaoCode), ['A320', 'A321', 'A388', 'EC45']);
  assert.deepEqual(buscarAeronavesFaa('airbus a320', DB).map((a) => a.icaoCode), ['A320']);
  assert.deepEqual(buscarAeronavesFaa('737', DB).map((a) => a.icaoCode), ['B738']);
  assert.deepEqual(buscarAeronavesFaa('cessna 172', DB).map((a) => a.icaoCode), ['C172']);
  assert.equal(buscarAeronavesFaa('  ', DB, 2).length, 2);
  assert.equal(buscarAeronavesFaa('no existe', DB).length, 0);
  assert.deepEqual(buscarAeronavesFaa('A320', null), []);
});

test('prepararStandsParaExportar: ancho, largo y alto mayores y redondeados al alza', () => {
  const a320 = crearStandDesdeAip(aipMinimo('A320'), () => 'a');
  const preparados = prepararStandsParaExportar([a320], DB);
  assert.equal(preparados[0]?.wingspanMax, 36);
  assert.equal(preparados[0]?.lengthMax, 38);
  assert.equal(preparados[0]?.heightMax, 12);
  const texto = exportarStandsGRPlugin('LEMD', preparados, undefined, FECHA_PRUEBA);
  assert.match(texto, /\nWINGSPAN:36\n/);
  assert.match(texto, /\nLENGTH:38\n/);
  assert.match(texto, /\nHEIGHT:12\n/);

  const treinta = crearStandDesdeAip(aipMinimo('30 m (4)', { wingspanM: 30 }), () => 'b');
  assert.equal(treinta.wingspanMax, 30);
  assert.equal(prepararStandsParaExportar([treinta], DB)[0]?.wingspanMax, 30);

  // El AIP da 11.86 m en las observaciones: se usa ese dato (no el código FAA) y se redondea al alza.
  const aipSpan = crearStandDesdeAip(aipMinimo('PA34', { wingspanM: 11.86, use: 'P' }), () => 'c');
  assert.equal(prepararStandsParaExportar([aipSpan], DB)[0]?.wingspanMax, 12);
  assert.equal(aipSpan.wingspanMax, 11.86);
  const textoHel = exportarStandsGRPlugin(
    'LEMD',
    prepararStandsParaExportar(
      [crearStandDesdeAip(aipMinimo('23.5 m', { wingspanM: 23.5, use: 'H', designador: '02H' }), () => 'd')],
      DB,
    ),
    undefined,
    FECHA_PRUEBA,
  );
  assert.match(textoHel, /\nUSE:H\n/);
  assert.match(textoHel, /\nWINGSPAN:24\n/);

  // Un valor manual mayor que el AIP manda; uno menor se completa con el AIP.
  assert.equal(prepararStandsParaExportar([{ ...a320, wingspanMax: 40 }], DB)[0]?.wingspanMax, 40);
  assert.equal(prepararStandsParaExportar([{ ...a320, wingspanMax: 30 }], DB)[0]?.wingspanMax, 36);
  // GRPlugin: se redondea al alza (79.8 → 80).
  const grplugin = standMinimo({ origen: 'grplugin', wingspanMax: 79.8, lengthMax: 75.3, heightMax: 8.5 });
  const grExport = prepararStandsParaExportar([grplugin], DB)[0];
  assert.equal(grExport?.wingspanMax, 80);
  assert.equal(grExport?.lengthMax, 76);
  assert.equal(grExport?.heightMax, 9);

  // Si se cambia MAX ACFT, se recalcula con el nuevo dato (también si baja).
  const editado = { ...crearStandDesdeAip(aipMinimo('PA34', { wingspanM: 11.86 }), () => 'e'), maxAcft: 'A320' };
  assert.equal(prepararStandsParaExportar([editado], DB)[0]?.wingspanMax, 36);
  const reducido = { ...crearStandDesdeAip(aipMinimo('PA34', { wingspanM: 11.86 }), () => 'f'), maxAcft: 'C172' };
  assert.equal(prepararStandsParaExportar([reducido], DB)[0]?.wingspanMax, 11);

  // Sin base FAA se conservan los metros del AIP; un código ICAO queda sin medidas.
  assert.equal(prepararStandsParaExportar([treinta], null)[0]?.wingspanMax, 30);
  assert.equal(prepararStandsParaExportar([a320], null)[0]?.wingspanMax, null);
  // Stands antiguos guardados sin wingspanM en aipOriginal: se deduce de MAX ACFT.
  const antiguo = standMinimo({ maxAcft: '30 m (4)' });
  assert.equal(prepararStandsParaExportar([antiguo], DB)[0]?.wingspanMax, 30);
});

test('resolverCodigoAeronave: alias con guion y códigos ICAO', () => {
  assert.equal(resolverCodigoAeronave('EC-145', DB), 'EC45');
  assert.equal(resolverCodigoAeronave('ec145', DB), 'EC45');
  assert.equal(resolverCodigoAeronave('S-70', DB), 'H60');
  assert.equal(resolverCodigoAeronave('A-109', DB), 'A109');
  assert.equal(resolverCodigoAeronave('CRJX', DB), 'CRJX');
  assert.equal(resolverCodigoAeronave('B738', null), 'B738');
  assert.equal(resolverCodigoAeronave('HEL', DB), null);
  assert.equal(resolverCodigoAeronave('MAX', DB), null);
  assert.equal(resolverCodigoAeronave('19.50', DB), null);
});

test('normalizarMaxAcft: solo medida en metros o código ICAO, con notas fuera', () => {
  assert.deepEqual(normalizarMaxAcft('30 m (4)', DB), { valor: '30 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('30m', DB), { valor: '30 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('D = 23 m', DB), { valor: '23 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('HEL MAX DIM 14 m', DB), { valor: '14 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('A320', DB), { valor: 'A320', tipo: 'icao' });
  assert.deepEqual(normalizarMaxAcft('EC-145 (4)', DB), { valor: 'EC45', tipo: 'icao' });
  assert.deepEqual(normalizarMaxAcft('B738 (2)', DB), { valor: 'B738', tipo: 'icao' });
  assert.equal(normalizarMaxAcft('', DB).valor, '');
  assert.equal(normalizarMaxAcft('–', DB).valor, '');

  const omitidoNota = normalizarMaxAcft('(2)', DB);
  assert.equal(omitidoNota.valor, '');
  assert.equal(omitidoNota.ajuste?.motivo, 'omitido');
  const omitidoTexto = normalizarMaxAcft('HEL MAX LEN 19.50 m', DB);
  assert.equal(omitidoTexto.valor, '');
  assert.equal(omitidoTexto.ajuste?.motivo, 'omitido');

  // Con texto válido y basura alrededor: se conserva el código y se avisa de lo omitido.
  const conBasura = normalizarMaxAcft('B738 SOLO', DB);
  assert.equal(conBasura.valor, 'B738');
  assert.equal(conBasura.ajuste?.motivo, 'texto-ignorado');
  assert.match(conBasura.ajuste?.detalle ?? '', /SOLO/);
});

test('normalizarMaxAcft: con dos aeronaves elige la de mayor tamaño', () => {
  assert.equal(esAeronaveMayorQue('A321', 'A320', DB), true);
  assert.equal(esAeronaveMayorQue('A320', 'A321', DB), false);
  assert.equal(normalizarMaxAcft('A320/A321', DB).valor, 'A321');
  assert.equal(normalizarMaxAcft('C172/A320', DB).valor, 'A320');
  assert.equal(normalizarMaxAcft('B738, A320', DB).valor, 'A320');
  const conDos = normalizarMaxAcft('A320/A321', DB);
  assert.equal(conDos.ajuste?.motivo, 'aeronave-mayor');
  assert.match(conDos.ajuste?.detalle ?? '', /A321 \(mayor tamaño entre A320, A321\)/);
  // Sin base de datos no se puede comparar: se conserva el primer código válido.
  assert.equal(normalizarMaxAcft('A320/A321', null).valor, 'A320');
});
