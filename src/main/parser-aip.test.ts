// Tests del parser del HTML del AIP (tabla PRKG).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  ERROR_TABLA_PRKG,
  analizarIncompatibilidades,
  extraerIncompatibilidades,
  interpretarSalida,
  parsearAIPDetallado,
} from './parser-aip';
import type { AircraftCharacteristics, AircraftDatabase } from '../shared/aircraft-db';

const leerFixture = (nombre: string): string =>
  readFileSync(path.resolve(__dirname, '../../tests/fixtures', nombre), 'utf8');

function avionPrueba(icaoCode: string, wingspanM: number, lengthM: number): AircraftCharacteristics {
  return {
    icaoCode,
    manufacturer: 'PRUEBA',
    model: icaoCode,
    wingspanM,
    wingspanWithWingletsM: null,
    lengthM,
    tailHeightM: null,
    wtcIcao: null,
    wtcFaa: null,
    mtowKg: null,
    approachSpeedKt: null,
    sourceVersion: '2026-01-01',
  };
}

// Base de prueba con las aeronaves que usan los fixtures del AIP.
const DB_PRUEBA: AircraftDatabase = {
  A124: avionPrueba('A124', 73.3, 69.1),
  A139: avionPrueba('A139', 13.8, 13.53),
  A320: avionPrueba('A320', 35.81, 37.57),
  A321: avionPrueba('A321', 35.81, 44.51),
  A333: avionPrueba('A333', 60.3, 63.69),
  A339: avionPrueba('A339', 64, 63.66),
  A346: avionPrueba('A346', 63.46, 75.35),
  A359: avionPrueba('A359', 64.75, 66.8),
  A35K: avionPrueba('A35K', 64.74, 73.58),
  A388: avionPrueba('A388', 79.77, 72.73),
  A21N: avionPrueba('A21N', 35.81, 44.5),
  AT72: avionPrueba('AT72', 27.05, 27.17),
  B3XM: avionPrueba('B3XM', 35.9, 39.5),
  B412: avionPrueba('B412', 14.9, 14.1),
  B738: avionPrueba('B738', 35.79, 39.47),
  B744: avionPrueba('B744', 59.65, 70.68),
  B748: avionPrueba('B748', 68.4, 76.26),
  B752: avionPrueba('B752', 38.05, 47.32),
  B753: avionPrueba('B753', 38.05, 54.25),
  B762: avionPrueba('B762', 47.57, 47.24),
  B763: avionPrueba('B763', 50.9, 54.96),
  B764: avionPrueba('B764', 51.9, 61.37),
  B772: avionPrueba('B772', 60.93, 63.73),
  BE20: avionPrueba('BE20', 16.61, 13.36),
  C172: avionPrueba('C172', 11, 8.28),
  CRJ9: avionPrueba('CRJ9', 24.85, 36.4),
  CRJX: avionPrueba('CRJX', 26.18, 39.04),
  E135: avionPrueba('E135', 20.04, 26.33),
  E190: avionPrueba('E190', 28.72, 36.24),
  EC45: avionPrueba('EC45', 11, 13),
  F900: avionPrueba('F900', 19.33, 20.21),
  G200: avionPrueba('G200', 17.7, 18.9),
  GL7T: avionPrueba('GL7T', 31.7, 33.5),
  GLF4: avionPrueba('GLF4', 23.7, 26.9),
  MD88: avionPrueba('MD88', 32.8, 45.06),
  PA34: avionPrueba('PA34', 11.86, 8.72),
  S61: avionPrueba('S61', 18.9, 17.4),
};

const CERCA = (actual: number, esperado: number, tolerancia = 1e-6): void => {
  assert.ok(
    Math.abs(actual - esperado) <= tolerancia,
    `Se esperaba ${esperado} ± ${tolerancia} y se obtuvo ${actual}`,
  );
};

describe('parsearAIP con HTML de ejemplo (formato AIP con separadores)', () => {
  const html = leerFixture('aip-ejemplo.html');
  const resultado = parsearAIPDetallado(html, 'LEMD', DB_PRUEBA);

  it('encuentra la tabla PRKG entre varias tablas y extrae los stands válidos', () => {
    // El 426 no tiene coordenada válida: se avisa, pero también se añade.
    assert.deepEqual(resultado.stands.map((stand) => stand.designador), [
      '421',
      '422',
      '423',
      '424',
      '426',
    ]);
    assert.ok(resultado.stands.every((stand) => stand.icao === 'LEMD'));
    const sinCoordenadas = resultado.stands.find((stand) => stand.designador === '426');
    assert.equal(Number.isFinite(sinCoordenadas?.lat ?? 0), false);
    assert.equal(Number.isFinite(sinCoordenadas?.lon ?? 0), false);
  });

  it('extrae rampa, salida, aeronave máxima e incompatibilidades', () => {
    const [s421, s422, s423, s424] = resultado.stands;
    assert.ok(s421 && s422 && s423 && s424);

    CERCA(s421.lat, 41.288169);
    CERCA(s421.lon, 2.079425);
    assert.equal(s421.rampa, 'R17');
    assert.equal(s421.salida, 'autonoma');
    assert.equal(s421.maxAcft, 'B763');
    assert.deepEqual(s421.incompatibilidades, ['420', '422']);

    CERCA(s422.lat, 40.471986);
    CERCA(s422.lon, -3.560797);
    assert.equal(s422.salida, 'remolcada');
    assert.deepEqual(s422.incompatibilidades, ['421']);

    assert.equal(s423.rampa, '');
    assert.equal(s423.salida, 'desconocida');
    assert.equal(s423.maxAcft, '');
    assert.deepEqual(s423.incompatibilidades, []);

    assert.equal(s424.salida, 'autonoma');
    assert.equal(s424.maxAcft, 'B738');
    // El párrafo PUSH-BACK posterior no se mezcla con la lista de incompatibilidades.
    assert.deepEqual(s424.incompatibilidades, ['421', '422']);
  });

  it('avisa de las filas incompletas, con coordenada inválida, sin designador o duplicadas', () => {
    assert.equal(resultado.avisos.length, 4);
    assert.deepEqual(resultado.avisos.map((aviso) => aviso.fila), [5, 6, 7, 8]);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /se esperaban 8 celdas y hay 4/);
    assert.match(resultado.avisos[1]?.mensaje ?? '', /426.*coordenada no válida/);
    assert.match(resultado.avisos[1]?.mensaje ?? '', /se añade sin coordenadas/);
    assert.match(resultado.avisos[2]?.mensaje ?? '', /sin designador/);
    assert.match(resultado.avisos[3]?.mensaje ?? '', /duplicado "421"/);
  });

  it('parsearAIPDetallado devuelve los stands y sus avisos', () => {
    assert.equal(parsearAIPDetallado(html, 'LEMD', DB_PRUEBA).stands.length, 5);
  });
});

describe('parsearAIP con HTML real del AIP de ENAIRE', () => {
  it('LEPA PDC 1 (cabecera con rowspan/colspan y celdas con colspan): 164 stands', () => {
    const resultado = parsearAIPDetallado(leerFixture('LEPA-pdc-1.html'), 'LEPA', DB_PRUEBA);
    // 7 MAX ACFT con dos aeronaves: se elige la de mayor tamaño y se avisa.
    assert.equal(resultado.avisos.length, 7, JSON.stringify(resultado.avisos.slice(0, 3)));
    assert.equal(resultado.stands.length, 164);

    const primero = resultado.stands.find((stand) => stand.designador === '02');
    assert.ok(primero !== undefined);
    assert.equal(primero?.rampa, 'R3');
    CERCA(primero?.lat ?? Number.NaN, 39 + 32 / 60 + 53.57 / 3600);
    CERCA(primero?.lon ?? Number.NaN, 2 + 43 / 60 + 23.17 / 3600);
    assert.equal(primero?.salida, 'remolcada');
    assert.equal(primero?.maxAcft, 'A321');
    assert.deepEqual(primero?.incompatibilidades, []);

    // Todos los stands están dentro de la isla de Mallorca.
    for (const stand of resultado.stands) {
      assert.ok(stand.lat > 39.4 && stand.lat < 39.7, `lat fuera de rango: ${stand.lat}`);
      assert.ok(stand.lon > 2.5 && stand.lon < 2.95, `lon fuera de rango: ${stand.lon}`);
    }
    // Hay stands de salida autónoma (A) y remolcada (R). Las notas tipo "R (7)" no
    // impiden interpretar el código.
    const salidas = new Set(resultado.stands.map((stand) => stand.salida));
    assert.deepEqual([...salidas].sort(), ['autonoma', 'remolcada']);
    assert.equal(resultado.stands.find((stand) => stand.maxAcft === '20 m')?.salida, 'remolcada');
    // MAX ACFT en metros: se guarda también la envergadura en metros.
    assert.equal(resultado.stands.find((stand) => stand.maxAcft === '20 m')?.wingspanM, 20);
    assert.equal(resultado.stands.find((stand) => stand.maxAcft === '30 m')?.wingspanM, 30);
    assert.equal(resultado.stands.find((stand) => stand.maxAcft === 'A321')?.wingspanM, undefined);
    // Con dos aeronaves se elige la de mayor tamaño según la base FAA.
    const stand = (designador: string) => resultado.stands.find((s) => s.designador === designador);
    assert.equal(stand('54')?.maxAcft, 'A346');
    assert.equal(stand('118')?.maxAcft, 'A388');
    assert.equal(stand('308')?.maxAcft, 'B763');
    // CRJX es un código ICAO de solo letras que existe en la base: no se omite.
    assert.equal(stand('123B')?.maxAcft, 'CRJX');
    assert.equal(resultado.maxAcftAjustes.length, 7);
    assert.ok(resultado.maxAcftAjustes.every((ajuste) => ajuste.motivo === 'aeronave-mayor'));
  });

  it('LEBB PDC 2 (cabecera "COOR" y celdas td en thead): extrae incompatibilidades e interpreta A/R', () => {
    const resultado = parsearAIPDetallado(leerFixture('LEBB-pdc-2.html'), 'LEBB', DB_PRUEBA);
    // 16 MAX ACFT con dos códigos: se elige la de mayor tamaño y se avisa.
    assert.equal(resultado.avisos.length, 16, JSON.stringify(resultado.avisos.slice(0, 3)));
    assert.ok(resultado.stands.length >= 30, `${resultado.stands.length} stands`);

    const s1 = resultado.stands.find((stand) => stand.designador === '1');
    const s7 = resultado.stands.find((stand) => stand.designador === '7');
    const s8 = resultado.stands.find((stand) => stand.designador === '8');
    const s9 = resultado.stands.find((stand) => stand.designador === '9');
    assert.ok(s1 && s7 && s8 && s9);
    assert.equal(s1?.rampa, '');
    assert.equal(s1?.salida, 'remolcada');
    assert.equal(s1?.maxAcft, 'B763');
    assert.equal(s7?.salida, 'ambas'); // A/R: autónoma y remolcada posibles
    assert.deepEqual(s7?.incompatibilidades, ['78']);
    assert.deepEqual(s8?.incompatibilidades, ['78', '89']);
    assert.deepEqual(s9?.incompatibilidades, ['89']);
    CERCA(s1?.lat ?? Number.NaN, 43 + 18 / 60 + 17.84 / 3600);
    CERCA(s1?.lon ?? Number.NaN, -(2 + 54 / 60 + 28.69 / 3600));
  });
});

describe('parsearAIP: designador duplicado según la rampa', () => {
  it('conserva el mismo designador en rampas distintas y descarta el duplicado de la misma rampa', () => {
    const html = `<table><thead><tr><th>PRKG</th><th>RAMPA</th><th>COORD</th><th>SALIDA</th></tr></thead><tbody>
      <tr><td>1</td><td></td><td>372516.63N 0055421.93W</td><td>-</td></tr>
      <tr><td>1</td><td>R-1</td><td>372516.81N 0055402.39W</td><td>R</td></tr>
      <tr><td>2</td><td>R-4</td><td>372516.06N 0055421.92W</td><td>-</td></tr>
      <tr><td>2</td><td>R-4</td><td>372515.06N 0055421.92W</td><td>-</td></tr>
    </tbody></table>`;
    const resultado = parsearAIPDetallado(html, 'LEZL');
    assert.deepEqual(
      resultado.stands.map((stand) => [stand.designador, stand.rampa]),
      [['1', ''], ['1', 'R-1'], ['2', 'R-4']],
    );
    assert.equal(resultado.avisos.length, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /designador duplicado "2" \(rampa R-4\)/);
  });
});

describe('parsearAIP con incompatibilidades condicionales (LECO PDC 1)', () => {
  const resultado = parsearAIPDetallado(leerFixture('LECO-pdc-1.html'), 'LECO', DB_PRUEBA);
  const stand = (designador: string) => resultado.stands.find((s) => s.designador === designador);

  it('importa todos los stands y solo los designadores legibles de sus incompatibilidades', () => {
    assert.equal(resultado.stands.length, 16);
    assert.deepEqual(stand('5')?.incompatibilidades, ['5A', '5B', '5C']);
    assert.deepEqual(stand('5A')?.incompatibilidades, ['5', '5C']);
    assert.deepEqual(stand('5B')?.incompatibilidades, ['5', '5C']);
    assert.deepEqual(stand('5C')?.incompatibilidades, ['5', '5A', '5B']);
    assert.deepEqual(stand('6')?.incompatibilidades, ['H3']);
    assert.deepEqual(stand('11')?.incompatibilidades, ['11A', 'H2']);
    assert.deepEqual(stand('H1')?.incompatibilidades, ['11A', '12', '13']);
    assert.deepEqual(stand('H2')?.incompatibilidades, ['11', '11A', '12']);
    assert.deepEqual(stand('H3')?.incompatibilidades, ['6']);
  });

  it('no mete palabras del texto condicional ni notas de medidas como designadores', () => {
    const conocidos = new Set(resultado.stands.map((s) => s.designador));
    for (const s of resultado.stands) {
      for (const incompat of s.incompatibilidades) {
        assert.ok(conocidos.has(incompat), `${s.designador}: designador no válido "${incompat}"`);
      }
    }
    const texto = resultado.stands.flatMap((s) => s.incompatibilidades).join(' ');
    assert.doesNotMatch(texto, /MAX|SPAN|ENTRADA|OPERACIONES|AERONAVES|BELL|EC-225|WITH/i);
  });

  it('notifica las incompatibilidades condicionales omitidas como no descifrables', () => {
    assert.deepEqual(resultado.noDescifrables, [
      { designador: '5C', texto: 'entrada si PRKG 4 está ocupado' },
      { designador: 'H1', texto: 'con operaciones simultáneas en H2, salvo Bell 212 y EC-225 remolcado' },
      { designador: 'H2', texto: 'con operaciones simultáneas en H1' },
      { designador: 'H3', texto: 'con aeronaves con calle de entrada a hangar escuela de vuelo' },
    ]);
    // 4 incompatibilidades condicionales + 2 MAX ACFT omitidos (H1 y H2 son notas «(2)» y «(3)»).
    assert.equal(resultado.avisos.length, 6);
    const avisos = resultado.avisos.map((aviso) => `${aviso.fila} ${aviso.mensaje}`).join('\n');
    assert.match(avisos, /5C.*no descifrable.*entrada si PRKG 4 está ocupado/);
    assert.match(avisos, /H1.*no descifrable/);
    assert.match(avisos, /H2.*no descifrable/);
    assert.match(avisos, /H3.*no descifrable/);
    assert.match(avisos, /H1.*MAX ACFT «\(2\)».*se omite/);
    assert.match(avisos, /H2.*MAX ACFT «\(3\)».*se omite/);
    assert.deepEqual(
      resultado.maxAcftAjustes.map((ajuste) => [ajuste.designador, ajuste.texto, ajuste.resultado, ajuste.motivo]),
      [
        ['H1', '(2)', '', 'omitido'],
        ['H2', '(3)', '', 'omitido'],
      ],
    );
    assert.equal(resultado.stands.find((stand) => stand.designador === 'H3')?.maxAcft, 'EC45');
  });
});

describe('parsearAIP: errores controlados', () => {
  it('lanza "No se detectó la tabla PRKG en el HTML" si no hay tabla PRKG', () => {
    const html = '<html><body><table><tr><th>RWY</th><th>Longitud</th></tr><tr><td>14L</td><td>3500</td></tr></table></body></html>';
    assert.throws(() => parsearAIPDetallado(html, 'LEMD'), (error: unknown) => {
      return error instanceof Error && error.message === ERROR_TABLA_PRKG;
    });
    // El texto PRKG en una celda suelta no basta: hacen falta las cabeceras.
    const senuelo = '<table><tr><th>Notas</th></tr><tr><td>PRKG 1 a 10 según COORD</td></tr></table>';
    assert.throws(() => parsearAIPDetallado(senuelo, 'LEMD'), new RegExp(ERROR_TABLA_PRKG));
  });

  it('lanza error con HTML vacío o ICAO no válido', () => {
    assert.throws(() => parsearAIPDetallado('   ', 'LEMD'), /vacío/);
    assert.throws(() => parsearAIPDetallado('<table></table>', 'LE'), /Código de aeropuerto/);
    assert.throws(() => parsearAIPDetallado('<table></table>', '../LEMD'), /Código de aeropuerto/);
  });

  it('añade el stand sin coordenadas (con aviso) si la tabla PRKG tiene una fila con coordenada inválida', () => {
    const html = '<table><thead><tr><th>PRKG</th><th>RAMPA</th><th>COORD</th></tr></thead><tbody><tr><td>1</td><td>R1</td><td>mal</td></tr></tbody></table>';
    const resultado = parsearAIPDetallado(html, 'LEMD');
    assert.equal(resultado.stands.length, 1);
    assert.equal(resultado.stands[0]?.designador, '1');
    assert.equal(Number.isFinite(resultado.stands[0]?.lat ?? 0), false);
    assert.equal(resultado.avisos.length, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /se añade sin coordenadas/);
  });
});

describe('interpretarSalida', () => {
  it('interpreta textos y códigos de ENAIRE', () => {
    assert.equal(interpretarSalida(''), 'desconocida');
    assert.equal(interpretarSalida('-'), 'desconocida');
    assert.equal(interpretarSalida('–'), 'desconocida');
    assert.equal(interpretarSalida('Autónoma'), 'autonoma');
    assert.equal(interpretarSalida('AUTONOMA'), 'autonoma');
    assert.equal(interpretarSalida('auto'), 'autonoma');
    assert.equal(interpretarSalida('Remolcada'), 'remolcada');
    assert.equal(interpretarSalida('R'), 'remolcada');
    assert.equal(interpretarSalida('R (7)'), 'remolcada');
    assert.equal(interpretarSalida('A'), 'autonoma');
    assert.equal(interpretarSalida('A/R'), 'ambas');
    assert.equal(interpretarSalida('A-R'), 'ambas');
    assert.equal(interpretarSalida('A - R'), 'ambas');
    assert.equal(interpretarSalida('A–R (2)'), 'ambas');
    assert.equal(interpretarSalida('R/A'), 'ambas');
    assert.equal(interpretarSalida('A y R'), 'ambas');
    assert.equal(interpretarSalida('A o R'), 'ambas');
    assert.equal(interpretarSalida('Ambas'), 'ambas');
    assert.equal(interpretarSalida('Autónoma y remolcada'), 'ambas');
    assert.equal(interpretarSalida('Remolcada o autónoma'), 'ambas');
    assert.equal(interpretarSalida('- (1)'), 'desconocida');
    assert.equal(interpretarSalida('otra cosa'), 'desconocida');
  });
});

describe('extraerIncompatibilidades', () => {
  it('extrae tokens alfanuméricos tras INCOMP. separados por comas o espacios', () => {
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 420, 422'), ['420', '422']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP 420 422'), ['420', '422']);
    assert.deepEqual(extraerIncompatibilidades('400 Hz – A/C, INCOMP. T7'), ['T7']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 13B, 13C'), ['13B', '13C']);
    // Una nota entre paréntesis tras el designador no excluye la incompatibilidad.
    assert.deepEqual(extraerIncompatibilidades('HEL MAX DIM 14 mINCOMP. 7D (6)'), ['7D']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 7A (6)'), ['7A']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 7A (8)'), ['7A']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 7A (8) (8)'), ['7A']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 10, 10A (1)'), ['10', '10A']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 06A, 06B (5)'), ['06A', '06B']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 78\nPUSH-BACK si PRKG 8 ocupado (2)'), ['78']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 421, 421'), ['421']);
    // Comas o guiones: "50-52" son dos stands independientes (50 y 52).
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 50-52'), ['50', '52']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. T12-T13, 14'), ['T12', 'T13', '14']);
    assert.deepEqual(extraerIncompatibilidades('INCOMP. 523–525'), ['523', '525']);
    // Un designador conocido con guion (PE-15) se conserva entero.
    assert.deepEqual(extraerIncompatibilidades('INCOMP. PE-15, 50-52', new Set(['PE-15'])), [
      'PE-15',
      '50',
      '52',
    ]);
    assert.deepEqual(extraerIncompatibilidades('Sin observaciones'), []);
    assert.deepEqual(extraerIncompatibilidades('–'), []);
  });
});

describe('analizarIncompatibilidades', () => {
  it('separa la lista legible de la condición y omite las palabras que no son stands', () => {
    const conocidos = new Set(['4', '5', '5A', '5B', '5C', 'H2']);
    assert.deepEqual(
      analizarIncompatibilidades(
        'INCOMP. 5, 5A, 5B INCOMP. entrada si PRKG 4 está ocupado // entry if PRKG 4 is occupied.',
        conocidos,
      ),
      { designadores: ['5', '5A', '5B'], noDescifrables: ['entrada si PRKG 4 está ocupado'] },
    );
    assert.deepEqual(
      analizarIncompatibilidades(
        'INCOMP. con operaciones simultáneas en H2, salvo Bell 212 y EC-225 remolcado // with simultaneous operations on H2, except for Bell 212 and EC-225 when towed.',
        conocidos,
      ),
      {
        designadores: [],
        noDescifrables: ['con operaciones simultáneas en H2, salvo Bell 212 y EC-225 remolcado'],
      },
    );
  });

  it('ignora las notas de medidas tras la lista de designadores sin avisar', () => {
    assert.deepEqual(analizarIncompatibilidades('INCOMP. 5, 5C MAX SPAN 19 m (1)', new Set(['5', '5C'])), {
      designadores: ['5', '5C'],
      noDescifrables: [],
    });
    assert.deepEqual(analizarIncompatibilidades('INCOMP. 10, 10A (1)', new Set(['10', '10A'])), {
      designadores: ['10', '10A'],
      noDescifrables: [],
    });
    assert.deepEqual(analizarIncompatibilidades('INCOMP. 7A (6)', new Set(['7A'])), {
      designadores: ['7A'],
      noDescifrables: [],
    });
    // El designador con nota se importa y el texto condicional se avisa aparte.
    assert.deepEqual(
      analizarIncompatibilidades(
        'INCOMP. 7A (8) Si realiza salida desde PRKG 7A ACFT de letra de clave D o superior.',
        new Set(['7A']),
      ),
      {
        designadores: ['7A'],
        noDescifrables: ['Si realiza salida desde PRKG 7A ACFT de letra de clave D o superior'],
      },
    );
    assert.deepEqual(analizarIncompatibilidades('INCOMP. H3 MAX SPAN 18 m', new Set(['H3'])), {
      designadores: ['H3'],
      noDescifrables: [],
    });
  });

  it('admite varias listas INCOMP en el mismo párrafo y conectores entre designadores', () => {
    assert.deepEqual(
      analizarIncompatibilidades('INCOMP. 5, 5A, 5B INCOMP. entrada si PRKG 4 está ocupado', new Set(['4', '5', '5A', '5B'])),
      { designadores: ['5', '5A', '5B'], noDescifrables: ['entrada si PRKG 4 está ocupado'] },
    );
    assert.deepEqual(analizarIncompatibilidades('INCOMP. 5 y 6', new Set(['5', '6'])), {
      designadores: ['5', '6'],
      noDescifrables: [],
    });
  });
});

describe('parsearAIP: aeronave máxima, USE desde HEL/GA y envergadura en metros', () => {
  const html = `<!DOCTYPE html><html><head><title>AIP LEMD</title></head><body>
  <table class="table_normal">
    <thead><tr>
      <th><p>PRKG</p></th><th><p>RAMP</p></th><th><p>COORD</p></th><th><p>EXIT</p></th>
      <th><p>MAX_ACFT</p></th><th><p>NOSE_TO</p></th><th><p>REMARKS</p></th>
    </tr></thead>
    <tbody>
      <tr><td><p>01</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>A</p></td><td><p>A320</p></td><td><p>–</p></td><td><p>INCOMP. 02.</p></td></tr>
      <tr><td><p>02</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>R</p></td><td><p>30 m (4)</p></td><td><p>–</p></td><td><p>–</p></td></tr>
      <tr><td><p>03</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>A</p></td><td><p>PA34</p></td><td><p>–</p></td><td><p>GA MAX SPAN 11.86 m</p><p>INCOMP. 02.</p></td></tr>
      <tr><td><p>04</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>R</p></td><td><p>EC45</p></td><td><p>–</p></td><td><p>Uso exclusivo HEL // Exclusive HEL use.</p></td></tr>
      <tr><td><p>05</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>R</p></td><td><p>B738</p></td><td><p>–</p></td><td><p>HEL MAX DIM 14 m</p><p>INCOMP. 04.</p></td></tr>
      <tr><td><p>06</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>R</p></td><td><p>C172</p></td><td><p>–</p></td><td><p>AVIACIÓN GENERAL</p></td></tr>
      <tr><td><p>07</p></td><td><p>A</p></td><td><p>393253.57N 0024323.17E</p></td><td><p>R</p></td><td><p>HEL MAX LEN 19.50 m</p></td><td><p>–</p></td><td><p>–</p></td></tr>
    </tbody>
  </table></body></html>`;

  const resultado = parsearAIPDetallado(html, 'LEMD', DB_PRUEBA);
  const stand = (designador: string) => resultado.stands.find((s) => s.designador === designador);

  it('lee la columna REMARKS y extrae MAX ACFT limpio (solo metros o código ICAO)', () => {
    // Solo el stand 07 tiene un MAX ACFT no válido (texto de longitud, no medida pura).
    assert.equal(resultado.avisos.length, 1, JSON.stringify(resultado.avisos));
    assert.match(resultado.avisos[0]?.mensaje ?? '', /07.*MAX ACFT.*no válido|07.*MAX ACFT «HEL MAX LEN 19\.50 m»/);
    assert.equal(resultado.stands.length, 7);
    assert.equal(stand('01')?.maxAcft, 'A320');
    assert.equal(stand('01')?.wingspanM, undefined);
    assert.equal(stand('01')?.use, undefined);
    assert.deepEqual(stand('01')?.incompatibilidades, ['02']);
    assert.equal(stand('02')?.maxAcft, '30 m');
    assert.equal(stand('02')?.wingspanM, 30);
    assert.equal(stand('02')?.use, undefined);
    assert.deepEqual(resultado.maxAcftAjustes, [
      {
        designador: '07',
        texto: 'HEL MAX LEN 19.50 m',
        resultado: '',
        motivo: 'omitido',
        detalle: 'sin código ICAO ni medida en metros',
      },
    ]);
  });

  it('deduce USE P de GA/AVIACIÓN GENERAL y la envergadura de MAX SPAN', () => {
    assert.equal(stand('03')?.use, 'P');
    assert.equal(stand('03')?.wingspanM, 11.86);
    assert.deepEqual(stand('03')?.incompatibilidades, ['02']);
    assert.equal(stand('06')?.use, 'P');
    assert.equal(stand('06')?.wingspanM, undefined);
  });

  it('deduce USE H de HEL y omite MAX ACFT con texto de longitud no válido', () => {
    assert.equal(stand('04')?.use, 'H');
    assert.equal(stand('04')?.wingspanM, undefined);
    assert.equal(stand('05')?.use, 'H');
    assert.equal(stand('05')?.wingspanM, 14);
    assert.deepEqual(stand('05')?.incompatibilidades, ['04']);
    // MAX ACFT solo admite un código ICAO o una medida en metros: "HEL MAX LEN 19.50 m" se omite.
    assert.equal(stand('07')?.maxAcft, '');
    assert.equal(stand('07')?.use, undefined);
    assert.equal(stand('07')?.wingspanM, undefined);
    assert.equal(stand('07')?.lengthM, undefined);
    assert.equal(stand('07')?.heightM, undefined);
  });
});
