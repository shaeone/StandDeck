// Tests de la migración de datos guardados y de la validación de la edición individual.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizarStandGuardado } from './grplugin';
import { validarStand } from './edicion';
import {
  CATEGORIAS_WTC,
  CODIGOS_OACI,
  ETIQUETA_CODIGO_OACI,
  ETIQUETA_MOTOR,
  ETIQUETA_PRIORIDAD,
  ETIQUETA_USO,
  ETIQUETA_WTC,
  PRIORIDADES,
  TIPOS_MOTOR,
  USOS,
  valoresGrPluginPorDefecto,
} from './defaults';
import type { Stand } from './types';

function standBase(cambios: Partial<Stand> = {}): Stand {
  return {
    id: 'id-1',
    icao: 'LEMD',
    designador: '614',
    rampa: '',
    lat: 40.493925,
    lon: -3.563844,
    salida: 'desconocida',
    maxAcft: '',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    origen: 'aip',
    ...cambios,
  };
}

describe('normalizarStandGuardado · migración desde la Fase 2', () => {
  it('migra nonSchengen, notadep, wingspan y length al modelo actual', () => {
    const legacy = {
      id: 'id-1',
      icao: 'LEPA',
      designador: '301',
      rampa: 'R1',
      lat: 39.54,
      lon: 2.71,
      salida: 'autonoma',
      maxAcft: 'B738',
      incompatibilidades: ['302'],
      use: 'PB',
      wtc: 'LM',
      callsign: ['RYR'],
      nonSchengen: true,
      notadep: 'EG',
      priority: -1,
      wingspan: 41.1,
      length: 47.3,
      radio: 20,
      origen: 'aip',
      aipOriginal: {
        icao: 'LEPA',
        designador: '301',
        rampa: 'R1',
        lat: 39.54,
        lon: 2.71,
        salida: 'autonoma',
        maxAcft: 'B738',
        incompatibilidades: ['302'],
      },
    };
    const stand = normalizarStandGuardado(legacy, 'LEPA');
    assert.equal(stand.schengen, 'non-schengen');
    assert.deepEqual(stand.notAdep, ['EG']);
    assert.equal(stand.wingspanMin, null);
    assert.equal(stand.wingspanMax, 41.1);
    assert.equal(stand.lengthMin, null);
    assert.equal(stand.lengthMax, 47.3);
    // Los valores guardados se respetan (no se sustituyen por los defaults).
    assert.equal(stand.use, 'PB');
    assert.equal(stand.wtc, 'LM');
    assert.equal(stand.priority, -1);
    assert.equal(stand.radio, 20);
    // Campos nuevos con sus defaults.
    assert.equal(stand.notWtc, '');
    assert.equal(stand.codeMax, '');
    assert.equal(stand.heightMax, null);
    assert.equal(stand.mtowMax, null);
    assert.deepEqual(stand.remarks, []);
    assert.equal(stand.manual, false);
    assert.equal(stand.heading, null);
    assert.deepEqual(stand.blocks, []);
    assert.deepEqual(stand.limits, []);
    assert.equal('nonSchengen' in stand, false);
    assert.equal('notadep' in stand, false);
    assert.equal('wingspan' in stand, false);
    assert.ok(stand.aipOriginal !== undefined);
  });

  it('wingspan y length antiguos a 0 se convierten en "sin límite" (null)', () => {
    const stand = normalizarStandGuardado(
      { ...standBase(), wingspan: 0, length: 0 },
      'LEMD',
    );
    assert.equal(stand.wingspanMin, null);
    assert.equal(stand.wingspanMax, null);
    assert.equal(stand.lengthMin, null);
    assert.equal(stand.lengthMax, null);
  });

  it('un stand ya en el modelo actual se normaliza sin cambios (idempotente)', () => {
    const original = standBase({
      use: 'AC',
      wtc: 'HJ',
      notWtc: 'L',
      callsign: ['IBE', 'AEA'],
      schengen: 'schengen',
      atyp: ['A320'],
      priority: 2,
      wingspanMin: 15.5,
      wingspanMax: 79.8,
      lengthMin: 20,
      lengthMax: 75.3,
      heightMin: 3,
      heightMax: 8.5,
      mtowMin: 5000,
      mtowMax: 560000,
      codeMin: 'B',
      codeMax: 'F',
      adep: ['LEMD'],
      notAdep: ['EG'],
      via: ['ZMR'],
      remarks: [['STS/STATE', 'VIP']],
      notRemarks: [['CARGO']],
      manual: true,
      area: true,
      heading: { grados: 90, tolerancia: 15 },
      coord: [{ lat: 40.49, lon: -3.56 }],
      blocks: [{ stands: ['615'], wingspan: 'C', length: 45 }],
      limits: [
        { stands: ['620'], wingspan: '36.5', limitado: 'D', length: 40, longitudLimitada: 25.5 },
      ],
      radio: 40,
      origen: 'mixto',
    });
    const normalizado = normalizarStandGuardado(original, 'LEMD');
    assert.deepEqual(normalizado, original);
    assert.deepEqual(normalizarStandGuardado(normalizado, 'LEMD'), normalizado);
  });

  it('migra los BLOCKS sin umbral (datos de la Fase 3) a incompatibilidades', () => {
    const antiguo = {
      ...standBase({ origen: 'grplugin' }),
      incompatibilidades: ['305'],
      blocks: [
        { stands: ['302', '303'], wingspan: '', length: null },
        { stands: ['304'], wingspan: 'C', length: 45 },
      ],
    };
    const migrado = normalizarStandGuardado(antiguo, 'LEMD');
    assert.deepEqual(migrado.incompatibilidades, ['305', '302', '303']);
    assert.deepEqual(migrado.blocks, [{ stands: ['304'], wingspan: 'C', length: 45 }]);
    assert.deepEqual(normalizarStandGuardado(migrado, 'LEMD'), migrado);

    // El grplugin-original guardado con la interpretación anterior también se migra.
    const conOriginal = normalizarStandGuardado(
      {
        ...standBase(),
        grpluginOriginal: {
          icao: 'LEMD',
          designador: '614',
          lat: 40.49,
          lon: -3.56,
          radio: 32,
          blocks: [{ stands: ['9'], wingspan: '', length: null }],
        },
      },
      'LEMD',
    );
    assert.deepEqual(conOriginal.grpluginOriginal?.incompatibilidades, ['9']);
    assert.deepEqual(conOriginal.grpluginOriginal?.blocks, []);
  });

  it('acepta un stand sin coordenadas guardadas (lat/lon null)', () => {
    const stand = normalizarStandGuardado({ ...standBase(), lat: null, lon: null }, 'LEMD');
    assert.equal(Number.isNaN(stand.lat), true);
    assert.equal(Number.isNaN(stand.lon), true);
  });

  it('acepta un stand sin coordenadas en memoria (lat/lon NaN) y tras guardarlo en JSON', () => {
    const stand = normalizarStandGuardado(
      { ...standBase(), lat: Number.NaN, lon: Number.NaN },
      'LEMD',
    );
    assert.equal(Number.isNaN(stand.lat), true);
    assert.equal(Number.isNaN(stand.lon), true);
    const recargado = normalizarStandGuardado(JSON.parse(JSON.stringify(stand)), 'LEMD');
    assert.equal(Number.isNaN(recargado.lat), true);
    assert.equal(Number.isNaN(recargado.lon), true);
    assert.throws(
      () => normalizarStandGuardado({ ...standBase(), lat: Number.NaN, lon: -3.5 }, 'LEMD'),
      /no es válido \(lat\/lon/,
    );
  });

  it('conserva el estado activo o desactivado al guardar y recargar', () => {
    const activo = normalizarStandGuardado(standBase(), 'LEMD');
    assert.equal(activo.activo, undefined);
    const inactivo = normalizarStandGuardado({ ...standBase(), activo: false }, 'LEMD');
    assert.equal(inactivo.activo, false);
    const recargado = normalizarStandGuardado(JSON.parse(JSON.stringify(inactivo)), 'LEMD');
    assert.equal(recargado.activo, false);
    const reactivado = normalizarStandGuardado({ ...recargado, activo: true }, 'LEMD');
    assert.equal(reactivado.activo, true);
  });

  it('rechaza un stand con aeropuerto incorrecto o campos imprescindibles no válidos', () => {
    assert.throws(() => normalizarStandGuardado(standBase(), 'LEPA'), /no es válido \(icao/);
    assert.throws(
      () => normalizarStandGuardado({ ...standBase(), lat: 'norte' }, 'LEMD'),
      /no es válido \(lat\/lon/,
    );
    assert.throws(
      () => normalizarStandGuardado({ ...standBase(), id: '' }, 'LEMD'),
      /no es válido \(id/,
    );
  });
});

describe('validarStand', () => {
  it('acepta un stand con todos los campos válidos', () => {
    const stand = standBase({
      use: 'AC',
      wtc: 'HJ',
      schengen: 'non-schengen',
      priority: -3,
      wingspanMin: 15,
      wingspanMax: 80,
      lengthMax: 75.3,
      codeMin: 'B',
      codeMax: 'F',
      incompatibilidades: ['615'],
      blocks: [{ stands: ['615'], wingspan: '36.5', length: 45 }],
      limits: [
        { stands: ['620'], wingspan: '36.5', limitado: 'D', length: null, longitudLimitada: null },
        { stands: ['622'], wingspan: 'C', limitado: 'B', length: 40, longitudLimitada: 25.5 },
      ],
      heading: { grados: 360, tolerancia: 20 },
      coord: [{ lat: 40.49, lon: -3.56 }],
    });
    assert.deepEqual(validarStand(stand, ['615', '616']), []);
  });

  it('detecta designador vacío, con dos puntos o duplicado', () => {
    assert.match(validarStand(standBase({ designador: '' }), []).join('\n'), /vacío/);
    assert.match(validarStand(standBase({ designador: 'A:B' }), []).join('\n'), /dos puntos|":/);
    const duplicado = validarStand(standBase({ designador: '615' }), ['615']).join('\n');
    assert.match(duplicado, /Ya existe otro stand con el designador 615/);
  });

  it('valida coordenadas, radio y restricciones de letras', () => {
    assert.match(validarStand(standBase({ lat: 91 }), []).join('\n'), /latitud/);
    assert.match(validarStand(standBase({ lon: -181 }), []).join('\n'), /longitud/);
    // Sin coordenadas (lat y lon NaN): válido; el aviso lo da la aplicación.
    assert.deepEqual(validarStand(standBase({ lat: Number.NaN, lon: Number.NaN }), []), []);
    assert.match(validarStand(standBase({ radio: -1 }), []).join('\n'), /radio/);
    assert.match(validarStand(standBase({ use: 'AZ' }), []).join('\n'), /USE solo admite/);
    assert.match(validarStand(standBase({ wtc: 'HC' }), []).join('\n'), /WTC solo admite/);
    assert.deepEqual(validarStand(standBase({ engineType: 'JT' }), []), []);
    assert.match(validarStand(standBase({ engineType: 'JX' }), []).join('\n'), /ENGINETYPE solo admite/);
    assert.match(validarStand(standBase({ priority: 4 }), []).join('\n'), /PRIORITY debe ser un entero/);
    assert.match(validarStand(standBase({ priority: 1.5 }), []).join('\n'), /PRIORITY debe ser un entero/);
    assert.match(validarStand(standBase({ schengen: 'otra' as never }), []).join('\n'), /Schengen no es válida/);
  });

  it('valida los rangos de tamaño y CODE', () => {
    assert.match(
      validarStand(standBase({ wingspanMin: 15, wingspanMax: null }), []).join('\n'),
      /WINGSPAN: si indicas un mínimo, indica también el máximo/,
    );
    assert.match(
      validarStand(standBase({ wingspanMin: 80, wingspanMax: 50 }), []).join('\n'),
      /WINGSPAN: el mínimo \(80\) no puede ser mayor que el máximo \(50\)/,
    );
    assert.match(
      validarStand(standBase({ lengthMax: 1000 }), []).join('\n'),
      /LENGTH: el máximo debe estar entre 0 y 999\.9/,
    );
    assert.match(
      validarStand(standBase({ mtowMax: 20_000_000 }), []).join('\n'),
      /MTOW: el máximo debe estar entre 0 y 10000000/,
    );
    assert.match(
      validarStand(standBase({ codeMin: 'C', codeMax: '' }), []).join('\n'),
      /CODE: si indicas un código mínimo/,
    );
    assert.match(
      validarStand(standBase({ codeMin: 'D', codeMax: 'B' }), []).join('\n'),
      /CODE: el código mínimo \(D\) no puede ser mayor que el máximo \(B\)/,
    );
    assert.match(validarStand(standBase({ codeMax: 'G' }), []).join('\n'), /CODE: el código máximo "G"/);
  });

  it('valida HEADING, COORD, BLOCKS y LIMITS', () => {
    assert.match(
      validarStand(standBase({ heading: { grados: 400, tolerancia: 20 } }), []).join('\n'),
      /rumbo debe estar entre 0 y 360/,
    );
    assert.match(
      validarStand(standBase({ heading: { grados: 90, tolerancia: 200 } }), []).join('\n'),
      /tolerancia debe estar entre 0 y 180/,
    );
    assert.match(
      validarStand(standBase({ coord: [{ lat: 95, lon: 0 }] }), []).join('\n'),
      /COORD: el vértice 1/,
    );
    assert.match(
      validarStand(standBase({ blocks: [{ stands: [], wingspan: '', length: null }] }), []).join('\n'),
      /BLOCKS 1: indica al menos un stand/,
    );
    assert.match(
      validarStand(standBase({ blocks: [{ stands: ['1'], wingspan: '', length: 40 }] }), []).join('\n'),
      /BLOCKS 1: indica la envergadura o código antes de la longitud/,
    );
    assert.match(
      validarStand(standBase({ blocks: [{ stands: ['1'], wingspan: 'G', length: null }] }), []).join('\n'),
      /BLOCKS 1 \(envergadura o código\)/,
    );
    // Un BLOCKS con umbral necesita envergadura o código; los BLOCKS sin umbral van en Incompatibilidades.
    assert.match(
      validarStand(standBase({ blocks: [{ stands: ['1'], wingspan: '', length: null }] }), []).join('\n'),
      /BLOCKS 1: indica la envergadura o código \(los BLOCKS sin umbral van en Incompatibilidades\)/,
    );
    assert.match(
      validarStand(
        standBase({ limits: [{ stands: ['1'], wingspan: 'C', limitado: 'B', length: 40, longitudLimitada: null }] }),
        [],
      ).join('\n'),
      /LIMITS 1: indica la longitud limitada junto con la longitud/,
    );
    assert.match(
      validarStand(
        standBase({ limits: [{ stands: ['1'], wingspan: 'C', limitado: 'B', length: null, longitudLimitada: 25 }] }),
        [],
      ).join('\n'),
      /LIMITS 1: indica la longitud junto con la longitud limitada/,
    );
  });

  it('valida los textos de listas y REMARKS', () => {
    assert.match(
      validarStand(standBase({ callsign: ['IBE', 'A,EA'] }), []).join('\n'),
      /CALLSIGN: "A,EA" no puede contener/,
    );
    assert.match(
      validarStand(standBase({ adep: [''] }), []).join('\n'),
      /ADEP: hay un elemento vacío/,
    );
    assert.match(
      validarStand(standBase({ remarks: [['VIP', 'A:B']] }), []).join('\n'),
      /REMARKS: "A:B" no es un texto válido/,
    );
    assert.match(
      validarStand(standBase({ notRemarks: [[]] }), []).join('\n'),
      /NOTREMARKS: hay una línea sin textos/,
    );
  });
});

describe('opciones circulares del editor', () => {
  it('cada letra y prioridad tiene su leyenda con el prefijo de la opción', () => {
    for (const letra of USOS) assert.ok(ETIQUETA_USO[letra]?.startsWith(`${letra} · `), `USE ${letra}`);
    for (const letra of CATEGORIAS_WTC) {
      assert.ok(ETIQUETA_WTC[letra]?.startsWith(`${letra} · `), `WTC ${letra}`);
    }
    for (const letra of TIPOS_MOTOR) {
      assert.ok(ETIQUETA_MOTOR[letra]?.startsWith(`${letra} · `), `ENGINETYPE ${letra}`);
    }
    for (const letra of CODIGOS_OACI) {
      assert.ok(ETIQUETA_CODIGO_OACI[letra]?.startsWith(`${letra} · `), `CODE ${letra}`);
    }
    assert.deepEqual(PRIORIDADES, [-3, -2, -1, 0, 1, 2, 3]);
    for (const valor of PRIORIDADES) {
      const signo = valor > 0 ? `+${valor}` : valor < 0 ? `−${Math.abs(valor)}` : '0';
      assert.ok(ETIQUETA_PRIORIDAD[String(valor)]?.startsWith(`${signo} · `), `PRIORITY ${valor}`);
    }
  });
});
