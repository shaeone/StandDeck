import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actualizarRadioAip,
  aNumeroAircraft,
  aplicarAjustesAeronaves,
  aplicarRevisionAeronave,
  buscarAeronavesFaa,
  calcularDimensionesFaa,
  camposDiferentesEntreAeronaves,
  codigoMaximoDeMaxAcft,
  crearArchivoAeronavesInicial,
  codigoOaciDesdeEnvergadura,
  combinarDimensiones,
  completarCodigoMaximoAip,
  descubrirUrlDescargaFaa,
  descartarRevisionAeronave,
  dimensionesAipDeStandAip,
  esAeronaveMayorQue,
  esBaseAeronavesArchivo,
  esBaseDatosAircraft,
  esFechaIsoValida,
  fechaIsoDeCabeceraHttp,
  FORMATO_ARCHIVO_AERONAVES,
  fusionarDimensionesAipEnStands,
  hayVersionMasReciente,
  interpretarHeightAip,
  interpretarLengthAip,
  interpretarUsoAip,
  interpretarWingspanAip,
  interpretarWingspanMaxAcft,
  interpretarWingspanObservaciones,
  integrarFaaEnArchivo,
  librasAKilogramos,
  mismaVersion,
  normalizarAjustesAeronaves,
  normalizarArchivoAeronaves,
  normalizarMaxAcft,
  normalizarVersionInfo,
  normalizarWtcIcao,
  parsearFechaActualizacionFaa,
  parsearFilasAircraftDatabase,
  piesAMetros,
  prepararStandsParaExportar,
  radioAipDeStand,
  radioDesdeDimensiones,
  radioDesdeMaxAcft,
  recalcularCodigoMaximoAlCambiarMaxAcft,
  recalcularDerivadosAlCambiarMaxAcft,
  recalcularRadioAlCambiarMaxAcft,
  redondearMetrosAlAlza,
  resolverCodigoAeronave,
  resumirBaseAeronaves,
  validarDatosEdicionAeronave,
  type AircraftCharacteristics,
  type AircraftDatabase,
  type BaseAeronavesArchivo,
  type RevisionAeronave,
  type VersionInfo,
} from './aircraft-db';
import { crearStandDesdeAip, crearStandDesdeGrPlugin } from './fusion';
import { valoresGrPluginPorDefecto } from './defaults';
import {
  AERONAVES_ESPECIALES,
  AERONAVES_ICAO,
  HELICOPTEROS,
  VERSION_ICAO_DOC8643,
  completarAeronavesConEspeciales,
  completarAeronavesConHelicopteros,
  completarAeronavesConSuplemento,
} from './aeronaves-especiales';
import { exportarStandsGRPlugin } from './grplugin';
import type { Stand, StandAIP, StandGRPlugin } from './types';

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

test('codigoOaciDesdeEnvergadura: letras A-F por límites de envergadura OACI', () => {
  assert.equal(codigoOaciDesdeEnvergadura(null), null);
  assert.equal(codigoOaciDesdeEnvergadura(undefined), null);
  assert.equal(codigoOaciDesdeEnvergadura(0), null);
  assert.equal(codigoOaciDesdeEnvergadura(10), 'A');
  assert.equal(codigoOaciDesdeEnvergadura(14.99), 'A');
  assert.equal(codigoOaciDesdeEnvergadura(15), 'B');
  assert.equal(codigoOaciDesdeEnvergadura(23.99), 'B');
  assert.equal(codigoOaciDesdeEnvergadura(24), 'C');
  assert.equal(codigoOaciDesdeEnvergadura(35.99), 'C');
  assert.equal(codigoOaciDesdeEnvergadura(36), 'D');
  assert.equal(codigoOaciDesdeEnvergadura(51.99), 'D');
  assert.equal(codigoOaciDesdeEnvergadura(52), 'E');
  assert.equal(codigoOaciDesdeEnvergadura(64.99), 'E');
  assert.equal(codigoOaciDesdeEnvergadura(65), 'F');
  assert.equal(codigoOaciDesdeEnvergadura(80), 'F');
  assert.equal(codigoOaciDesdeEnvergadura(80.01), null);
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

test('aviones anfibios: suplemento CL2T y CL4T sin pisar los datos de la ACD', () => {
  assert.deepEqual(Object.keys(AERONAVES_ESPECIALES).sort(), ['CL2T', 'CL4T']);
  const cl2t = AERONAVES_ESPECIALES['CL2T'];
  assert.equal(cl2t?.icaoCode, 'CL2T');
  assert.equal(cl2t?.manufacturer, 'Canadair');
  assert.equal(cl2t?.wingspanM, 28.6);
  assert.equal(cl2t?.wingspanWithWingletsM, null);
  assert.equal(cl2t?.lengthM, 19.82);
  assert.equal(cl2t?.tailHeightM, 8.9);
  assert.equal(cl2t?.mtowKg, 19731);
  assert.equal(cl2t?.wtcIcao, 'M');
  assert.equal(cl2t?.wtcFaa, 'Large');
  assert.equal(cl2t?.approachSpeedKt, null);
  assert.equal(cl2t?.sourceVersion, '2024-12-15');
  const cl4t = AERONAVES_ESPECIALES['CL4T'];
  assert.equal(cl4t?.icaoCode, 'CL4T');
  assert.equal(cl4t?.manufacturer, 'Canadair');
  assert.equal(cl4t?.wingspanM, 28.6);
  assert.equal(cl4t?.wingspanWithWingletsM, null);
  assert.equal(cl4t?.lengthM, 20.4);
  assert.equal(cl4t?.tailHeightM, 8.98);
  assert.equal(cl4t?.mtowKg, 19890);
  assert.equal(cl4t?.wtcIcao, 'M');
  assert.equal(cl4t?.wtcFaa, 'Large');
  assert.equal(cl4t?.approachSpeedKt, null);
  assert.equal(cl4t?.sourceVersion, '2020-08-05');

  assert.equal(completarAeronavesConEspeciales(null), null);
  assert.equal(DB['CL2T'], undefined);
  const completa = completarAeronavesConSuplemento(DB);
  assert.ok(completa !== null);
  assert.equal(completa['CL2T']?.icaoCode, 'CL2T');
  assert.equal(completa['CL4T']?.icaoCode, 'CL4T');
  assert.equal(completa['S61']?.icaoCode, 'S61'); // también los helicópteros
  assert.equal(completa['A320']?.model, DB['A320']?.model); // datos FAA intactos
  assert.equal(DB['CL2T'], undefined); // no modifica la base original
  // Un código que ya existe no se pisa.
  const existente = { ...DB, CL2T: { ...cl2t!, model: 'entrada FAA' } };
  assert.equal(completarAeronavesConEspeciales(existente)?.['CL2T']?.model, 'entrada FAA');

  // Alias CL215/CL-215 → CL2T y búsqueda por código, alias y nombre.
  assert.deepEqual(buscarAeronavesFaa('CL215', completa).map((a) => a.icaoCode), ['CL2T']);
  // CL-215 también encuentra CL2P (CL-215 de pistones) del documento ICAO.
  assert.equal(buscarAeronavesFaa('CL-215', completa)[0]?.icaoCode, 'CL2T');
  assert.ok(buscarAeronavesFaa('CL-215', completa).some((a) => a.icaoCode === 'CL2P'));
  assert.deepEqual(buscarAeronavesFaa('CL2T', completa).map((a) => a.icaoCode), ['CL2T']);
  const canadair = buscarAeronavesFaa('Canadair', completa).map((a) => a.icaoCode);
  assert.ok(canadair.includes('CL2T'));
  assert.ok(canadair.includes('CL4T'));
  assert.deepEqual(calcularDimensionesFaa('CL215', completa), {
    wingspanMax: 28.6,
    lengthMax: 19.82,
    heightMax: 8.9,
  });
  assert.deepEqual(calcularDimensionesFaa('CL-215', completa), {
    wingspanMax: 28.6,
    lengthMax: 19.82,
    heightMax: 8.9,
  });
  assert.deepEqual(normalizarMaxAcft('CL-215 (2)', completa), { valor: 'CL2T', tipo: 'icao' });
});

test('ICAO Doc 8643: designadores que faltan unificados en el mismo suplemento', () => {
  // 2161 designadores del documento ICAO que no están en la base FAA ni en los
  // suplementos de helicópteros y Canadair.
  assert.equal(Object.keys(AERONAVES_ICAO).length, 2161);
  for (const [codigo, aeronave] of Object.entries(AERONAVES_ICAO)) {
    assert.equal(aeronave.icaoCode, codigo);
    assert.ok(aeronave.manufacturer !== '', `${codigo}: fabricante`);
    assert.ok(aeronave.model !== '', `${codigo}: modelo`);
    assert.equal(aeronave.sourceVersion, VERSION_ICAO_DOC8643);
    assert.equal(aeronave.wingspanM, null);
    assert.equal(aeronave.wingspanWithWingletsM, null);
    assert.equal(aeronave.lengthM, null);
    assert.equal(aeronave.tailHeightM, null);
    assert.equal(aeronave.mtowKg, null);
    assert.equal(aeronave.wtcFaa, null);
    assert.equal(aeronave.approachSpeedKt, null);
  }
  const b3xm = AERONAVES_ICAO['B3XM'];
  assert.equal(b3xm?.manufacturer, 'BOEING');
  assert.equal(b3xm?.model, '737 MAX 10');
  assert.equal(b3xm?.wtcIcao, 'M');
  const crjx = AERONAVES_ICAO['CRJX'];
  assert.equal(crjx?.manufacturer, 'BOMBARDIER');
  assert.equal(crjx?.model, 'CL-600 Regional Jet CRJ-1000');
  // Los helicópteros del documento ICAO están en el mismo módulo/suplemento.
  assert.equal(HELICOPTEROS['NH90'], undefined);
  const nh90 = AERONAVES_ICAO['NH90'];
  assert.equal(nh90?.manufacturer, 'NHI');
  assert.equal(nh90?.model, 'NH-90');
  assert.equal(nh90?.wtcIcao, 'M');
  // WTC ambiguo L/M del documento ICAO: queda null.
  assert.equal(AERONAVES_ICAO['M28']?.wtcIcao, null);
  // CL2P (CL-215 de pistones) también entra desde el documento ICAO.
  assert.equal(AERONAVES_ICAO['CL2P']?.manufacturer, 'CANADAIR');

  const soloSuplemento = completarAeronavesConSuplemento({}) ?? {};
  assert.equal(Object.keys(soloSuplemento).length, 2161 + 67 + 2);
  const completa = completarAeronavesConSuplemento(DB);
  assert.ok(completa !== null);
  assert.equal(completa['B3XM']?.icaoCode, 'B3XM');
  assert.equal(completa['CRJX']?.icaoCode, 'CRJX');
  assert.equal(completa['CL2T']?.wingspanM, 28.6); // Canadair mantiene sus medidas
  assert.equal(completa['EC45']?.wingspanM, 11); // helicóptero con medidas
  assert.deepEqual(calcularDimensionesFaa('B3XM', completa), {
    wingspanMax: null,
    lengthMax: null,
    heightMax: null,
  });
  assert.equal(buscarAeronavesFaa('b3xm', completa)[0]?.icaoCode, 'B3XM');
  assert.equal(buscarAeronavesFaa('CRJ-1000', completa)[0]?.icaoCode, 'CRJX');
  assert.equal(buscarAeronavesFaa('NH-90', completa)[0]?.icaoCode, 'NH90');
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

test('fusionarDimensionesAipEnStands: escribe ancho, largo y alto del AIP en campos GRPlugin (prevalece el AIP) y avisa diferencias', () => {
  const existentes = [
    standMinimo({ designador: '1', wingspanMax: 50, lengthMax: 20, heightMax: 8 }),
    standMinimo({ designador: '2', wingspanMax: 30, lengthMax: 50, heightMax: 5 }),
    standMinimo({ designador: '9', wingspanMax: 12 }),
  ];
  const aipNuevo = [aipMinimo('A320', { designador: '1' }), aipMinimo('A320', { designador: '2' })];
  const resultado = fusionarDimensionesAipEnStands(existentes, aipNuevo, DB);
  assert.equal(resultado.modificados, 2);
  assert.deepEqual(resultado.avisos.length, 6);
  // Los dos stands toman las medidas del AIP; si difieren, prevalece el AIP.
  assert.equal(resultado.stands[0]?.wingspanMax, 35.81);
  assert.equal(resultado.stands[0]?.lengthMax, 37.57);
  assert.equal(resultado.stands[0]?.heightMax, 11.76);
  assert.equal(resultado.stands[0]?.codeMax, 'C');
  assert.equal(resultado.stands[0]?.radio, 26);
  assert.equal(resultado.stands[1]?.wingspanMax, 35.81);
  assert.equal(resultado.stands[1]?.lengthMax, 37.57);
  assert.equal(resultado.stands[1]?.heightMax, 11.76);
  assert.equal(resultado.stands[1]?.codeMax, 'C');
  assert.equal(resultado.stands[1]?.radio, 26);
  // Stand sin AIP: no se toca.
  assert.equal(resultado.stands[2]?.wingspanMax, 12);
  assert.equal(resultado.stands[2]?.codeMax, '');
  assert.equal(resultado.stands[2]?.radio, 32);
  const texto = resultado.avisos.join('\n');
  assert.match(texto, /Stand 1: WINGSPAN distinto entre el valor existente \(50 m\) y AIP \(35\.81 m\); prevalece AIP \(35\.81 m\)/);
  assert.match(texto, /Stand 2: WINGSPAN distinto entre el valor existente \(30 m\) y AIP \(35\.81 m\); prevalece AIP \(35\.81 m\)/);

  // Si el stand ya tenía CODE máximo distinto, prevalece el AIP y se avisa.
  const conCodigo = fusionarDimensionesAipEnStands(
    [standMinimo({ designador: '1', codeMax: 'F' })],
    [aipMinimo('A320', { designador: '1' })],
    DB,
  );
  assert.equal(conCodigo.stands[0]?.codeMax, 'C');
  assert.equal(conCodigo.modificados, 1);
  assert.match(
    conCodigo.avisos.join('\n'),
    /Stand 1: CODE máximo distinto entre el valor existente \(F\) y AIP \(C\); prevalece AIP \(C\)/,
  );

  // Un radio editado a mano se conserva al recargar el AIP.
  const conRadioManual = fusionarDimensionesAipEnStands(
    [standMinimo({ designador: '1', radio: 45 })],
    [aipMinimo('A320', { designador: '1' })],
    DB,
  );
  assert.equal(conRadioManual.stands[0]?.radio, 45);
});

test('CODE máximo deducido del MAX ACFT del AIP al crear y al completar stands guardados', () => {
  // Al crear desde AIP con base FAA: envergadura máxima sin redondear.
  assert.equal(crearStandDesdeAip(aipMinimo('A320'), () => 'a', DB).codeMax, 'C');
  assert.equal(crearStandDesdeAip(aipMinimo('A388'), () => 'b', DB).codeMax, 'F');
  assert.equal(crearStandDesdeAip(aipMinimo('C172'), () => 'c', DB).codeMax, 'A');
  // Sin base FAA no se puede deducir de un código ICAO.
  assert.equal(crearStandDesdeAip(aipMinimo('A320'), () => 'd').codeMax, '');
  // Metros explícitos de MAX ACFT o de las observaciones (manda lo explícito).
  assert.equal(crearStandDesdeAip(aipMinimo('30 m (4)'), () => 'e').codeMax, 'C');
  assert.equal(crearStandDesdeAip(aipMinimo('30 m (4)'), () => 'f', DB).codeMax, 'C');
  assert.equal(crearStandDesdeAip(aipMinimo('PA34', { wingspanM: 23.5 }), () => 'g').codeMax, 'B');
  assert.equal(crearStandDesdeAip(aipMinimo('A320', { wingspanM: 15 }), () => 'h', DB).codeMax, 'B');
  assert.equal(codigoMaximoDeMaxAcft('A320', DB), 'C');
  assert.equal(codigoMaximoDeMaxAcft('30 m', null), 'C');
  assert.equal(codigoMaximoDeMaxAcft('', DB), null);

  // Stands guardados: se completa solo codeMax vacío; no se pisa un código existente.
  const base = crearStandDesdeAip(aipMinimo('A320', { designador: '1' }), () => 'x', DB);
  const sinCodigo: Stand = { ...base, codeMax: '' };
  // Código ICAO que no está en la base FAA: se usa la envergadura guardada del stand.
  const desconocido: Stand = {
    ...crearStandDesdeAip(aipMinimo('B747', { designador: '4' }), () => 'y', DB),
    wingspanMax: 68.4,
    codeMax: '',
  };
  const existente = standMinimo({
    designador: '2',
    codeMax: 'F',
    aipOriginal: aipMinimo('A320', { designador: '2' }),
  });
  const sinDatos = standMinimo({ designador: '3' });
  const completados = completarCodigoMaximoAip([sinCodigo, existente, sinDatos, desconocido], DB);
  assert.equal(completados.modificados, 2);
  assert.equal(completados.stands[0]?.codeMax, 'C');
  assert.equal(completados.stands[1]?.codeMax, 'F');
  assert.equal(completados.stands[2]?.codeMax, '');
  assert.equal(completados.stands[3]?.codeMax, 'F');
});

test('radioDesdeDimensiones y radioDesdeMaxAcft: círculo que contiene la aeronave', () => {
  assert.equal(radioDesdeDimensiones({ wingspanMax: null, lengthMax: null }), null);
  assert.equal(radioDesdeDimensiones({ wingspanMax: 30, lengthMax: null }), null);
  assert.equal(radioDesdeDimensiones({ wingspanMax: null, lengthMax: 20 }), null);
  assert.equal(radioDesdeDimensiones({ wingspanMax: 0, lengthMax: 20 }), null);
  // 3-4-5: mitad de la diagonal = 2.5 → 3 m.
  assert.equal(radioDesdeDimensiones({ wingspanMax: 3, lengthMax: 4 }), 3);
  assert.equal(radioDesdeDimensiones({ wingspanMax: 6, lengthMax: 8 }), 5);
  assert.equal(radioDesdeMaxAcft('A320', DB), 26);
  assert.equal(radioDesdeMaxAcft('A388', DB), 54);
  assert.equal(radioDesdeMaxAcft('C172', DB), 7);
  assert.equal(radioDesdeMaxAcft('PA34', DB), 8);
  assert.equal(radioDesdeMaxAcft('B738 (2)', DB), 27);
  // '30 m' solo da envergadura: sin longitud no se puede calcular.
  assert.equal(radioDesdeMaxAcft('30 m', DB), null);
  assert.equal(radioDesdeMaxAcft('B3XM', DB), null);
  assert.equal(radioDesdeMaxAcft('', DB), null);
  assert.equal(radioDesdeMaxAcft('A320', null), null);
});

test('radio del stand: desde MAX ACFT y FAA al crear y al abrir guardados; sin datos 32 m', () => {
  const a320 = crearStandDesdeAip(aipMinimo('A320'), () => 'a', DB);
  assert.equal(a320.radio, 26);
  const a388 = crearStandDesdeAip(aipMinimo('A388'), () => 'b', DB);
  assert.equal(a388.radio, 54);
  // Sin base FAA y con un código ICAO no se puede calcular: 32 m por defecto.
  assert.equal(crearStandDesdeAip(aipMinimo('A320'), () => 'c').radio, 32);
  // Metros explícitos de MAX ACFT sin longitud: 32 m.
  assert.equal(crearStandDesdeAip(aipMinimo('30 m (4)'), () => 'd', DB).radio, 32);
  // Medidas explícitas del AIP: envergadura 23.5 y largo 19.5 → 16 m.
  const hel = crearStandDesdeAip(
    aipMinimo('23.5 m', { wingspanM: 23.5, lengthM: 19.5 }),
    () => 'e',
  );
  assert.equal(hel.radio, 16);
  // Un ICAO desconocido usa las medidas guardadas del stand si están.
  const desconocido: Stand = {
    ...crearStandDesdeAip(aipMinimo('B747', { designador: '4' }), () => 'f', DB),
    wingspanMax: 68.4,
    lengthMax: 70.6,
  };
  assert.equal(radioAipDeStand(desconocido, DB), Math.ceil(Math.hypot(68.4, 70.6) / 2));

  // Al abrir guardados: el radio de GRPlugin se descarta y el 32 m se recalcula.
  const gr: StandGRPlugin = {
    icao: 'LEMD',
    designador: '1',
    lat: 40,
    lon: -3,
    ...valoresGrPluginPorDefecto(),
    radio: 40,
    incompatibilidades: [],
  };
  const conGrPlugin: Stand = { ...a320, radio: 40, grpluginOriginal: gr };
  const porDefecto: Stand = { ...a320, radio: 32 };
  const manual: Stand = { ...a320, radio: 45 };
  const soloGr: Stand = { ...crearStandDesdeGrPlugin(gr, () => 'g'), radio: 40 };
  const actualizados = actualizarRadioAip([conGrPlugin, porDefecto, manual, soloGr], DB);
  assert.equal(actualizados.modificados, 3);
  assert.equal(actualizados.stands[0]?.radio, 26);
  assert.equal(actualizados.stands[1]?.radio, 26);
  assert.equal(actualizados.stands[2]?.radio, 45);
  assert.equal(actualizados.stands[3]?.radio, 32);

  // Al exportar también se corrige el radio de GRPlugin o el de por defecto.
  const exportados = prepararStandsParaExportar([conGrPlugin, manual], DB);
  assert.equal(exportados[0]?.radio, 26);
  assert.equal(exportados[1]?.radio, 45);
});

test('recalcularRadioAlCambiarMaxAcft: editor y revisión', () => {
  const base = crearStandDesdeAip(aipMinimo('A320'), () => 'a', DB);
  assert.equal(base.radio, 26);
  // Cambia MAX ACFT A320 → A388 sin tocar el radio: 26 → 54.
  assert.equal(recalcularRadioAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388' }, DB).radio, 54);
  // Si en la misma edición se cambia el radio, se respeta.
  assert.equal(
    recalcularRadioAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388', radio: 30 }, DB).radio,
    30,
  );
  // Si MAX ACFT no cambia, no se recalcula (se conserva un radio cambiado a mano).
  assert.equal(recalcularRadioAlCambiarMaxAcft(base, { ...base, radio: 30 }, DB).radio, 30);
  // Nuevo MAX ACFT sin medidas: el radio deducido vuelve a 32 m.
  assert.equal(recalcularRadioAlCambiarMaxAcft(base, { ...base, maxAcft: '' }, DB).radio, 32);
  // Un radio manual se conserva si el nuevo MAX ACFT no permite calcularlo.
  const manual = { ...base, radio: 30 };
  assert.equal(recalcularRadioAlCambiarMaxAcft(manual, { ...manual, maxAcft: '' }, DB).radio, 30);
  // Sin base FAA no se puede calcular: se conserva el radio actual.
  assert.equal(recalcularRadioAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388' }, null).radio, 26);
  // El recálculo conjunto actualiza CODE máximo y radio.
  const juntos = recalcularDerivadosAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388' }, DB);
  assert.equal(juntos.codeMax, 'F');
  assert.equal(juntos.radio, 54);
});

test('recalcularCodigoMaximoAlCambiarMaxAcft: editor y revisión', () => {
  const base = crearStandDesdeAip(aipMinimo('A320'), () => 'a', DB);
  assert.equal(base.codeMax, 'C');
  // Cambia MAX ACFT (A320 → A388) sin tocar CODE: C → F.
  assert.equal(recalcularCodigoMaximoAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388' }, DB).codeMax, 'F');
  // Con metros explícitos: 30 m → 55 m (C → E).
  const metros = crearStandDesdeAip(aipMinimo('30 m'), () => 'b');
  assert.equal(metros.codeMax, 'C');
  assert.equal(
    recalcularCodigoMaximoAlCambiarMaxAcft(metros, { ...metros, maxAcft: '55 m' }, DB).codeMax,
    'E',
  );
  // Si MAX ACFT no cambia, no se recalcula (se conserva un CODE cambiado a mano).
  assert.equal(recalcularCodigoMaximoAlCambiarMaxAcft(base, { ...base, codeMax: 'A' }, DB).codeMax, 'A');
  // Si también se cambia CODE en la misma edición, se respeta la elección del usuario.
  assert.equal(
    recalcularCodigoMaximoAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388', codeMax: 'A' }, DB).codeMax,
    'A',
  );
  // Nuevo MAX ACFT vacío: se vacía el CODE deducido; un CODE manual se conserva.
  assert.equal(recalcularCodigoMaximoAlCambiarMaxAcft(base, { ...base, maxAcft: '' }, DB).codeMax, '');
  const manual = { ...base, codeMax: 'B' };
  assert.equal(
    recalcularCodigoMaximoAlCambiarMaxAcft(manual, { ...manual, maxAcft: '' }, DB).codeMax,
    'B',
  );
  // Sin base FAA y con un código ICAO no se puede deducir: se conserva el CODE actual.
  assert.equal(
    recalcularCodigoMaximoAlCambiarMaxAcft(base, { ...base, maxAcft: 'A388' }, null).codeMax,
    'C',
  );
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
  assert.equal(a320.codeMax, '');
  const preparados = prepararStandsParaExportar([a320], DB);
  assert.equal(preparados[0]?.radio, 26);
  assert.equal(preparados[0]?.wingspanMax, 36);
  assert.equal(preparados[0]?.lengthMax, 38);
  assert.equal(preparados[0]?.heightMax, 12);
  assert.equal(preparados[0]?.codeMax, 'C');
  const texto = exportarStandsGRPlugin('LEMD', preparados, undefined, FECHA_PRUEBA);
  assert.match(texto, /\nWINGSPAN:36\n/);
  assert.match(texto, /\nLENGTH:38\n/);
  assert.match(texto, /\nHEIGHT:12\n/);
  assert.match(texto, /\nCODE:C\n/);
  // Un CODE máximo ya designado se conserva al exportar.
  assert.equal(prepararStandsParaExportar([{ ...a320, codeMax: 'F' }], DB)[0]?.codeMax, 'F');
  // Un radio editado a mano se conserva al exportar.
  assert.equal(prepararStandsParaExportar([{ ...a320, radio: 45 }], DB)[0]?.radio, 45);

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
  const conAliasYLetras: AircraftDatabase = {
    ...DB,
    H60: aeronave('H60', 'SIKORSKY', 'Sikorsky UH-60', 16.36),
    A109: aeronave('A109', 'AGUSTA', 'Agusta A109', 11),
    CL2T: aeronave('CL2T', 'CANADAIR', 'Canadair CL-215', 28.6),
    CRJX: aeronave('CRJX', 'BOMBARDIER', 'Bombardier CRJ-1000', 26.18),
    GLEX: aeronave('GLEX', 'BOMBARDIER', 'Bombardier Global Express', 28.65),
  };
  assert.equal(resolverCodigoAeronave('EC-145', conAliasYLetras), 'EC45');
  assert.equal(resolverCodigoAeronave('ec145', conAliasYLetras), 'EC45');
  assert.equal(resolverCodigoAeronave('S-70', conAliasYLetras), 'H60');
  assert.equal(resolverCodigoAeronave('A-109', conAliasYLetras), 'A109');
  assert.equal(resolverCodigoAeronave('CL215', conAliasYLetras), 'CL2T');
  assert.equal(resolverCodigoAeronave('CL-215', conAliasYLetras), 'CL2T');
  assert.equal(resolverCodigoAeronave('CRJX', conAliasYLetras), 'CRJX');
  assert.equal(resolverCodigoAeronave('GLEX', conAliasYLetras), 'GLEX');
  // Solo son válidos los códigos que existen en la base consultada.
  assert.equal(resolverCodigoAeronave('GLEX', DB), null);
  assert.equal(resolverCodigoAeronave('CRJX', DB), null);
  assert.equal(resolverCodigoAeronave('GLEX', null), null);
  assert.equal(resolverCodigoAeronave('B738', null), null);
  assert.equal(resolverCodigoAeronave('S-70', DB), null);
  assert.equal(resolverCodigoAeronave('HEL', conAliasYLetras), null);
  assert.equal(resolverCodigoAeronave('MAX', conAliasYLetras), null);
  assert.equal(resolverCodigoAeronave('19.50', conAliasYLetras), null);
});

test('normalizarMaxAcft: solo medida en metros o código ICAO, con notas fuera', () => {
  assert.deepEqual(normalizarMaxAcft('30 m (4)', DB), { valor: '30 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('30m', DB), { valor: '30 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('D = 23 m', DB), { valor: '23 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('HEL MAX DIM 14 m', DB), { valor: '14 m', tipo: 'medida' });
  assert.deepEqual(normalizarMaxAcft('A320', DB), { valor: 'A320', tipo: 'icao' });
  const dbConGlex = { ...DB, GLEX: aeronave('GLEX', 'BOMBARDIER', 'Bombardier Global Express', 28.65) };
  assert.deepEqual(normalizarMaxAcft('glex', dbConGlex), { valor: 'GLEX', tipo: 'icao' });
  assert.equal(normalizarMaxAcft('GLEX', DB).valor, '');
  assert.equal(normalizarMaxAcft('GLEX', null).valor, '');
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
  // Sin base de datos ningún código es válido: se omite el texto.
  assert.equal(normalizarMaxAcft('A320/A321', null).valor, '');
});

test('ajustes locales: validación de la edición y borrado sin modificar la base', () => {
  const base = {
    A320: {
      icaoCode: 'A320',
      manufacturer: 'Airbus',
      model: 'A320',
      wingspanM: 34.1,
      wingspanWithWingletsM: null,
      lengthM: 37.57,
      tailHeightM: 11.76,
      wtcIcao: 'M',
      wtcFaa: 'Large',
      mtowKg: 78000,
      approachSpeedKt: 137,
      sourceVersion: '2025-01-07',
    },
    B738: {
      icaoCode: 'B738',
      manufacturer: 'Boeing',
      model: '737-800',
      wingspanM: 35.8,
      wingspanWithWingletsM: 35.9,
      lengthM: 39.5,
      tailHeightM: 12.5,
      wtcIcao: 'M',
      wtcFaa: 'Large',
      mtowKg: 79016,
      approachSpeedKt: 140,
      sourceVersion: '2025-01-07',
    },
  } satisfies AircraftDatabase;

  const datos = validarDatosEdicionAeronave({
    icaoCode: 'a320',
    manufacturer: ' Airbus ',
    model: 'A320',
    wingspanM: 34.1000000000001,
    wingspanWithWingletsM: null,
    lengthM: 37.57,
    tailHeightM: 11.76,
    wtcIcao: 'M',
    wtcFaa: 'Large',
    mtowKg: 78000,
    approachSpeedKt: 137,
  });
  assert.equal(datos.icaoCode, 'A320');
  assert.equal(datos.manufacturer, 'Airbus');
  assert.equal(datos.wingspanM, 34.1);
  assert.throws(
    () => validarDatosEdicionAeronave({ ...datos, wingspanM: -1 }),
    /envergadura sin winglets debe ser mayor que 0/,
  );
  assert.throws(() => validarDatosEdicionAeronave({ ...datos, wtcIcao: 'X' }), /L, M, H o J/);
  assert.throws(
    () => validarDatosEdicionAeronave({ ...datos, manufacturer: '', model: '' }),
    /fabricante o el modelo/,
  );

  const ajustes = normalizarAjustesAeronaves({
    ediciones: {
      A320: { ...datos, model: 'A320neo', sourceVersion: '2025-01-07' },
      ROTA: { ...datos, icaoCode: 'OTRO' },
    },
    eliminados: ['b738', 'B738', '  '],
  });
  assert.ok(ajustes !== null);
  assert.deepEqual(Object.keys(ajustes.ediciones), ['A320']);
  assert.deepEqual(ajustes.eliminados, ['B738']);
  const resultado = aplicarAjustesAeronaves(base, ajustes);
  assert.equal(resultado['B738'], undefined);
  assert.equal(resultado['A320']?.model, 'A320neo');
  assert.equal(resultado['A320']?.sourceVersion, '2025-01-07');
  assert.equal(base.A320.model, 'A320');
});

function fichaAeronave(
  icaoCode: string,
  extra: Partial<AircraftCharacteristics> = {},
): AircraftCharacteristics {
  return {
    icaoCode,
    manufacturer: 'Fabricante',
    model: 'Modelo',
    wingspanM: 10,
    wingspanWithWingletsM: null,
    lengthM: 12,
    tailHeightM: 4,
    wtcIcao: 'L',
    wtcFaa: 'Small',
    mtowKg: 5000,
    approachSpeedKt: 100,
    sourceVersion: '2025-01-07',
    ...extra,
  };
}

test('archivo único: integra la FAA con altas automáticas, revisión y bajas conservadas', () => {
  const revisionVieja: RevisionAeronave = {
    icaoCode: 'SOLO',
    propuesta: fichaAeronave('SOLO', { model: 'Modelo FAA antiguo' }),
    campos: ['model'],
    version: '2025-01-07',
  };
  const inicial: BaseAeronavesArchivo = {
    formato: FORMATO_ARCHIVO_AERONAVES,
    version: version('2025-01-07'),
    pospuesta: version('2025-02-01'),
    aeronaves: {
      A320: fichaAeronave('A320'),
      C172: fichaAeronave('C172', { manufacturer: 'Cessna', model: 'C172' }),
      SOLO: fichaAeronave('SOLO', { sourceVersion: '2024-01-01' }),
    },
    eliminadas: { OLDA: fichaAeronave('OLDA') },
    revisiones: { SOLO: revisionVieja },
  };
  const faa: AircraftDatabase = {
    A320: fichaAeronave('A320', { sourceVersion: '2026-01-01' }),
    C172: fichaAeronave('C172', {
      manufacturer: 'Cessna',
      model: 'C172S',
      wingspanM: 11,
      sourceVersion: '2026-01-01',
    }),
    NEW1: fichaAeronave('NEW1', { sourceVersion: '2026-01-01' }),
    OLDA: fichaAeronave('OLDA', { sourceVersion: '2026-01-01' }),
  };

  const resultado = integrarFaaEnArchivo(inicial, faa, version('2026-01-01'));
  assert.deepEqual(resultado.nuevas, ['NEW1']);
  assert.deepEqual(resultado.revisadas, ['C172']);
  assert.equal(resultado.sinCambios, 1);
  assert.deepEqual(resultado.conservadas, ['SOLO']);
  assert.deepEqual(resultado.eliminadasIgnoradas, ['OLDA']);

  const archivo = resultado.archivo;
  assert.equal(archivo.formato, FORMATO_ARCHIVO_AERONAVES);
  assert.equal(archivo.version?.fechaActualizacion, '2026-01-01');
  assert.equal(archivo.pospuesta, null);
  // Alta automática y actualización de versión si los datos son iguales.
  assert.equal(archivo.aeronaves['NEW1']?.icaoCode, 'NEW1');
  assert.equal(archivo.aeronaves['A320']?.sourceVersion, '2026-01-01');
  // Código existente con datos distintos: no se pisa; queda pendiente de revisar.
  assert.equal(archivo.aeronaves['C172']?.model, 'C172');
  assert.deepEqual(archivo.revisiones['C172']?.campos, ['model', 'wingspanM']);
  assert.equal(archivo.revisiones['C172']?.propuesta.model, 'C172S');
  assert.equal(archivo.revisiones['C172']?.version, '2026-01-01');
  // Código ausente en la FAA: se conserva activo y sin revisión antigua.
  assert.equal(archivo.aeronaves['SOLO']?.model, 'Modelo');
  assert.equal(archivo.revisiones['SOLO'], undefined);
  // Código eliminado por el usuario: sigue en eliminadas y no vuelve a activas.
  assert.equal(archivo.aeronaves['OLDA'], undefined);
  assert.equal(archivo.eliminadas['OLDA']?.icaoCode, 'OLDA');
  // No modifica el archivo de entrada.
  assert.equal(inicial.aeronaves['A320']?.sourceVersion, '2025-01-07');
  assert.equal(inicial.revisiones['SOLO']?.icaoCode, 'SOLO');
  assert.equal(inicial.pospuesta?.fechaActualizacion, '2025-02-01');

  // Aplicar guarda los datos de la FAA y quita la revisión.
  const aplicada = aplicarRevisionAeronave(archivo, 'c172');
  assert.equal(aplicada.aeronaves['C172']?.model, 'C172S');
  assert.equal(aplicada.aeronaves['C172']?.wingspanM, 11);
  assert.equal(aplicada.aeronaves['C172']?.sourceVersion, '2026-01-01');
  assert.equal(aplicada.revisiones['C172'], undefined);
  assert.equal(archivo.aeronaves['C172']?.model, 'C172');
  // Descartar conserva los datos actuales y quita la revisión.
  const descartada = descartarRevisionAeronave(archivo, 'C172');
  assert.equal(descartada.aeronaves['C172']?.model, 'C172');
  assert.equal(descartada.revisiones['C172'], undefined);
  assert.equal(archivo.revisiones['C172']?.icaoCode, 'C172');

  assert.deepEqual(
    camposDiferentesEntreAeronaves(fichaAeronave('X'), fichaAeronave('X', { sourceVersion: '2030-01-01' })),
    [],
  );
});

test('archivo único: migración de ajustes, eliminadas conservadas y validación', () => {
  const base: AircraftDatabase = {
    A320: fichaAeronave('A320'),
    B738: fichaAeronave('B738'),
  };
  const ajustes = normalizarAjustesAeronaves({
    ediciones: {
      A320: { ...fichaAeronave('A320', { model: 'A320neo' }), sourceVersion: '2025-01-07' },
    },
    eliminados: ['b738'],
  });
  assert.ok(ajustes !== null);
  const archivo = crearArchivoAeronavesInicial(
    base,
    ajustes,
    version('2025-01-07'),
    version('2025-02-01'),
  );
  assert.equal(archivo.formato, FORMATO_ARCHIVO_AERONAVES);
  assert.equal(archivo.aeronaves['A320']?.model, 'A320neo');
  assert.equal(archivo.aeronaves['B738'], undefined);
  assert.equal(archivo.eliminadas['B738']?.model, 'Modelo');
  assert.equal(archivo.version?.fechaActualizacion, '2025-01-07');
  assert.equal(archivo.pospuesta?.fechaActualizacion, '2025-02-01');
  assert.equal(base['B738']?.icaoCode, 'B738');
  assert.equal(esBaseAeronavesArchivo(archivo), true);

  const revision: RevisionAeronave = {
    icaoCode: 'A320',
    propuesta: fichaAeronave('A320'),
    campos: ['model'],
    version: '2026-01-01',
  };
  const conRevision: BaseAeronavesArchivo = { ...archivo, revisiones: { A320: revision } };
  assert.equal(esBaseAeronavesArchivo(conRevision), true);
  assert.deepEqual(normalizarArchivoAeronaves(conRevision), conRevision);

  assert.equal(esBaseAeronavesArchivo(null), false);
  assert.equal(normalizarArchivoAeronaves({ ...archivo, formato: 1 }), null);
  assert.equal(
    esBaseAeronavesArchivo({
      ...archivo,
      eliminadas: { ...archivo.eliminadas, A320: fichaAeronave('A320') },
    }),
    false,
  );
});
