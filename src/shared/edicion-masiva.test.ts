import assert from 'node:assert/strict';
import test from 'node:test';
import { aplicarEdicionMasiva } from './edicion-masiva';
import { valoresGrPluginPorDefecto } from './defaults';
import type { AircraftCharacteristics, AircraftDatabase } from './aircraft-db';
import type { Stand } from './types';

function crearStand(id: string, designador: string, extra: Partial<Stand> = {}): Stand {
  return {
    id,
    icao: 'LEMD',
    designador,
    origen: 'aip',
    rampa: 'R1',
    salida: 'desconocida',
    maxAcft: 'B738',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    lat: 40.47,
    lon: -3.56,
    ...extra,
  };
}

test('aplica USE=H a 10 stands seleccionados sin tocar los demás ni mutar los originales', () => {
  const stands = Array.from({ length: 12 }, (_, indice) =>
    crearStand(`id-${indice + 1}`, `S${indice + 1}`),
  );
  const seleccionados = new Set(stands.slice(0, 10).map((stand) => stand.id));

  const resultado = aplicarEdicionMasiva(stands, seleccionados, { use: 'H' });

  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 10);
  assert.equal(resultado.stands.length, 12);
  for (const [indice, stand] of resultado.stands.entries()) {
    const esperado = indice < 10 ? 'H' : '';
    assert.equal(stand.use, esperado, `stand ${stand.designador}`);
  }
  // Los no seleccionados conservan la misma referencia; los modificados son copias nuevas.
  assert.equal(resultado.stands[10], stands[10]);
  assert.equal(resultado.stands[11], stands[11]);
  assert.notEqual(resultado.stands[0], stands[0]);
  assert.equal(stands[0]?.use, '', 'el stand original no debe mutarse');
});

test('aplica todos los campos comunes a la vez y conserva el resto y el origen', () => {
  const stand = crearStand('a', '7', {
    origen: 'grplugin',
    aipOriginal: {
      icao: 'LEMD',
      designador: '7',
      rampa: 'R1',
      salida: 'desconocida',
      maxAcft: 'B738',
      incompatibilidades: [],
      lat: 40.47,
      lon: -3.56,
    },
    remarks: [['STS/STATE']],
    wingspanMin: 25,
    lengthMin: 30,
  });
  const dbB789: AircraftDatabase = {
    B789: {
      icaoCode: 'B789',
      manufacturer: 'BOEING',
      model: 'Boeing 787-9',
      wingspanM: 60.12,
      wingspanWithWingletsM: null,
      lengthM: 62.8,
      tailHeightM: null,
      wtcIcao: null,
      wtcFaa: null,
      mtowKg: null,
      approachSpeedKt: null,
      sourceVersion: 'test',
    },
  };
  const resultado = aplicarEdicionMasiva([stand], new Set(['a']), {
    use: 'a, h',
    wtc: 'lm',
    notWtc: 'hj',
    engineType: 'jr',
    notEngineType: 'p',
    callsign: ['IBE', 'RYR'],
    notCallsign: ['ANE'],
    schengen: 'schengen',
    atyp: ['A320', 'B738*'],
    notAtyp: ['B747'],
    adep: ['LEMD'],
    notAdep: ['LEGR'],
    via: ['BARDI'],
    notVia: ['NANDO'],
    priority: -2,
    wingspanMin: 20,
    wingspanMax: 36.5,
    lengthMin: 25,
    lengthMax: 45,
    heightMin: 5,
    heightMax: 15,
    mtowMin: 10000,
    mtowMax: 200000,
    codeMin: 'B',
    codeMax: 'D',
    remarks: [['STS/STATE', 'RMK']],
    notRemarks: [['LOCAL']],
    manual: true,
    area: true,
    heading: { grados: 90, tolerancia: 25 },
    radio: 50,
    salida: 'ambas',
    maxAcft: 'B789',
    rampa: 'R2',
    incompatibilidades: ['E1'],
  }, dbB789);

  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  const nuevo = resultado.stands[0];
  assert.ok(nuevo);
  assert.equal(nuevo.origen, 'grplugin');
  assert.deepEqual(nuevo.aipOriginal, stand.aipOriginal);
  assert.equal(nuevo.use, 'AH');
  assert.equal(nuevo.wtc, 'LM');
  assert.equal(nuevo.notWtc, 'HJ');
  assert.equal(nuevo.engineType, 'JR');
  assert.equal(nuevo.notEngineType, 'P');
  assert.deepEqual(nuevo.callsign, ['IBE', 'RYR']);
  assert.deepEqual(nuevo.notCallsign, ['ANE']);
  assert.equal(nuevo.schengen, 'schengen');
  assert.deepEqual(nuevo.atyp, ['A320', 'B738*']);
  assert.deepEqual(nuevo.notAtyp, ['B747']);
  assert.deepEqual(nuevo.adep, ['LEMD']);
  assert.deepEqual(nuevo.notAdep, ['LEGR']);
  assert.deepEqual(nuevo.via, ['BARDI']);
  assert.deepEqual(nuevo.notVia, ['NANDO']);
  assert.equal(nuevo.priority, -2);
  assert.equal(nuevo.wingspanMin, 20);
  assert.equal(nuevo.wingspanMax, 36.5);
  assert.equal(nuevo.lengthMin, 25);
  assert.equal(nuevo.lengthMax, 45);
  assert.equal(nuevo.heightMin, 5);
  assert.equal(nuevo.heightMax, 15);
  assert.equal(nuevo.mtowMin, 10000);
  assert.equal(nuevo.mtowMax, 200000);
  assert.equal(nuevo.codeMin, 'B');
  assert.equal(nuevo.codeMax, 'D');
  assert.deepEqual(nuevo.remarks, [['STS/STATE', 'RMK']]);
  assert.deepEqual(nuevo.notRemarks, [['LOCAL']]);
  assert.equal(nuevo.manual, true);
  assert.equal(nuevo.area, true);
  assert.deepEqual(nuevo.heading, { grados: 90, tolerancia: 25 });
  assert.equal(nuevo.radio, 50);
  assert.equal(nuevo.salida, 'ambas');
  assert.equal(nuevo.maxAcft, 'B789');
  assert.equal(nuevo.rampa, 'R2');
  assert.deepEqual(nuevo.incompatibilidades, ['E1']);
  assert.equal(stand.use, '');
  assert.equal(stand.callsign.length, 0);
  assert.deepEqual(stand.remarks, [['STS/STATE']]);
});

test('permite vaciar listas, códigos, heading y límites de todos los campos', () => {
  const stand = crearStand('a', '7', {
    use: 'H',
    wtc: 'M',
    notWtc: 'H',
    engineType: 'J',
    notEngineType: 'P',
    callsign: ['IBE'],
    notCallsign: ['ANE'],
    atyp: ['A320'],
    notAtyp: ['B747'],
    adep: ['LEMD'],
    notAdep: ['LEGR'],
    via: ['BARDI'],
    notVia: ['NANDO'],
    wingspanMin: null,
    wingspanMax: 40,
    lengthMin: null,
    lengthMax: 50,
    heightMin: 5,
    heightMax: 10,
    mtowMin: 1000,
    mtowMax: 2000,
    codeMin: 'B',
    codeMax: 'D',
    remarks: [['STS/STATE']],
    notRemarks: [['LOCAL']],
    manual: true,
    area: true,
    heading: { grados: 90, tolerancia: 20 },
    radio: 40,
    salida: 'ambas',
    maxAcft: 'B738',
    rampa: 'R1',
    incompatibilidades: ['E1'],
  });
  const resultado = aplicarEdicionMasiva([stand], new Set(['a']), {
    use: '',
    wtc: '',
    notWtc: '',
    engineType: '',
    notEngineType: '',
    callsign: [],
    notCallsign: [],
    atyp: [],
    notAtyp: [],
    adep: [],
    notAdep: [],
    via: [],
    notVia: [],
    wingspanMin: null,
    wingspanMax: null,
    lengthMin: null,
    lengthMax: null,
    heightMin: null,
    heightMax: null,
    mtowMin: null,
    mtowMax: null,
    codeMin: '',
    codeMax: '',
    remarks: [],
    notRemarks: [],
    manual: false,
    area: false,
    heading: null,
    maxAcft: '',
    rampa: '',
    incompatibilidades: [],
  });

  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  const nuevo = resultado.stands[0];
  assert.ok(nuevo);
  assert.equal(nuevo.use, '');
  assert.equal(nuevo.wtc, '');
  assert.equal(nuevo.notWtc, '');
  assert.equal(nuevo.engineType, '');
  assert.equal(nuevo.notEngineType, '');
  assert.deepEqual(nuevo.callsign, []);
  assert.deepEqual(nuevo.notCallsign, []);
  assert.deepEqual(nuevo.atyp, []);
  assert.deepEqual(nuevo.notAtyp, []);
  assert.deepEqual(nuevo.adep, []);
  assert.deepEqual(nuevo.notAdep, []);
  assert.deepEqual(nuevo.via, []);
  assert.deepEqual(nuevo.notVia, []);
  assert.equal(nuevo.wingspanMin, null);
  assert.equal(nuevo.wingspanMax, null);
  assert.equal(nuevo.lengthMin, null);
  assert.equal(nuevo.lengthMax, null);
  assert.equal(nuevo.heightMin, null);
  assert.equal(nuevo.heightMax, null);
  assert.equal(nuevo.mtowMin, null);
  assert.equal(nuevo.mtowMax, null);
  assert.equal(nuevo.codeMin, '');
  assert.equal(nuevo.codeMax, '');
  assert.deepEqual(nuevo.remarks, []);
  assert.deepEqual(nuevo.notRemarks, []);
  assert.equal(nuevo.manual, false);
  assert.equal(nuevo.area, false);
  assert.equal(nuevo.heading, null);
  assert.equal(nuevo.maxAcft, '');
  assert.equal(nuevo.rampa, '');
  assert.deepEqual(nuevo.incompatibilidades, []);
});

test('no marca como modificados los stands que ya tenían los valores', () => {
  const stands = [crearStand('a', '7', { use: 'H' }), crearStand('b', '8', { use: '' })];
  const resultado = aplicarEdicionMasiva(stands, new Set(['a', 'b']), { use: 'H' });
  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  assert.equal(resultado.stands[0], stands[0]);
  assert.equal(resultado.stands[1]?.use, 'H');
});

test('valida los campos y no aplica nada si hay errores', () => {
  const stands = [crearStand('a', '7')];
  const ids = new Set(['a']);

  assert.match(
    aplicarEdicionMasiva(stands, ids, { use: 'X' }).errores.join('\n'),
    /USE solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { wtc: 'C' }).errores.join('\n'),
    /WTC solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notWtc: 'C' }).errores.join('\n'),
    /NOTWTC solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { engineType: 'X' }).errores.join('\n'),
    /ENGINETYPE solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notEngineType: 'X' }).errores.join('\n'),
    /NOTENGINETYPE solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { priority: 1.5 }).errores.join('\n'),
    /PRIORITY debe ser un entero/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { priority: 4 }).errores.join('\n'),
    /PRIORITY debe ser un entero/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { radio: -1 }).errores.join('\n'),
    /El radio debe estar/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { wingspanMax: 1000 }).errores.join('\n'),
    /WINGSPAN máximo debe estar/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { wingspanMin: 20 }).errores.join('\n'),
    /Stand 7: WINGSPAN mínimo \(20\) requiere un máximo/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { heightMin: 1000 }).errores.join('\n'),
    /HEIGHT mínimo debe estar/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { mtowMax: 10000001 }).errores.join('\n'),
    /MTOW máximo debe estar entre 0 y 10000000 kg/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { callsign: ['IBE:1'] }).errores.join('\n'),
    /CALLSIGN/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notCallsign: [''] }).errores.join('\n'),
    /NOTCALLSIGN/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notAdep: [''] }).errores.join('\n'),
    /NOTADEP/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { adep: ['LE:MD'] }).errores.join('\n'),
    /ADEP/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { via: ['A:B'] }).errores.join('\n'),
    /VIA/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notVia: [''] }).errores.join('\n'),
    /NOTVIA/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { remarks: [['']] }).errores.join('\n'),
    /REMARKS/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notRemarks: [['A:B']] }).errores.join('\n'),
    /NOTREMARKS/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { heading: { grados: 400, tolerancia: 20 } }).errores.join('\n'),
    /HEADING: el rumbo debe estar entre 0 y 360 grados/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { heading: { grados: 90, tolerancia: 200 } }).errores.join('\n'),
    /HEADING: la tolerancia debe estar entre 0 y 180 grados/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { salida: 'invalida' as never }).errores.join('\n'),
    /La salida no es válida/,
  );
  const vacio = aplicarEdicionMasiva(stands, ids, {});
  assert.deepEqual(vacio.errores, ['Marca al menos un campo para aplicar.']);
  assert.equal(vacio.modificados, 0);
  assert.equal(vacio.stands[0], stands[0]);

  const sinSeleccion = aplicarEdicionMasiva(stands, new Set(), { use: 'H' });
  assert.deepEqual(sinSeleccion.errores, ['No hay stands seleccionados.']);
});

test('valida CODE mínimo y máximo y su coherencia', () => {
  const sinCodigo = crearStand('a', '7');
  const ids = new Set(['a']);

  assert.match(
    aplicarEdicionMasiva([sinCodigo], ids, { codeMin: 'D' }).errores.join('\n'),
    /Stand 7: CODE: si indicas un código mínimo, indica también el máximo/,
  );
  assert.match(
    aplicarEdicionMasiva([sinCodigo], ids, { codeMin: 'D', codeMax: 'B' }).errores.join('\n'),
    /Stand 7: CODE: el código mínimo \(D\) no puede ser mayor que el máximo \(B\)/,
  );
  assert.match(
    aplicarEdicionMasiva([sinCodigo], ids, { codeMin: 'G' }).errores.join('\n'),
    /CODE mínimo: "G" no es válido/,
  );
  assert.match(
    aplicarEdicionMasiva([sinCodigo], ids, { codeMax: 'X' }).errores.join('\n'),
    /CODE máximo: "X" no es válido/,
  );

  const valido = aplicarEdicionMasiva([sinCodigo], ids, { codeMin: 'B', codeMax: 'D' });
  assert.deepEqual(valido.errores, []);
  assert.equal(valido.stands[0]?.codeMin, 'B');
  assert.equal(valido.stands[0]?.codeMax, 'D');

  const conMinimo = crearStand('b', '8', { codeMin: 'D', codeMax: 'F' });
  assert.match(
    aplicarEdicionMasiva([conMinimo], new Set(['b']), { codeMax: '' }).errores.join('\n'),
    /Stand 8: CODE: si indicas un código mínimo, indica también el máximo/,
  );
  assert.deepEqual(
    aplicarEdicionMasiva([conMinimo], new Set(['b']), { codeMin: '', codeMax: '' }).errores,
    [],
  );
  assert.deepEqual(
    aplicarEdicionMasiva([conMinimo], new Set(['b']), { codeMin: 'A' }).errores,
    [],
  );
});

test('rechaza límites incompatibles con los existentes en todas las medidas', () => {
  const conRangos = crearStand('a', '7', {
    wingspanMin: 30,
    wingspanMax: 50,
    lengthMin: 40,
    lengthMax: 60,
    heightMin: 5,
    heightMax: 10,
    mtowMin: 1000,
    mtowMax: 2000,
  });
  const ids = new Set(['a']);

  const menor = aplicarEdicionMasiva([conRangos], ids, { wingspanMax: 20 });
  assert.equal(menor.modificados, 0);
  assert.match(menor.errores.join('\n'), /Stand 7: WINGSPAN máximo \(20\) no puede ser menor que su mínimo \(30\)/);

  const quitar = aplicarEdicionMasiva([conRangos], ids, { lengthMax: null });
  assert.equal(quitar.modificados, 0);
  assert.match(quitar.errores.join('\n'), /Stand 7: no se puede quitar LENGTH máximo porque tiene un mínimo de 40/);

  assert.match(
    aplicarEdicionMasiva([conRangos], ids, { wingspanMin: 60 }).errores.join('\n'),
    /Stand 7: WINGSPAN mínimo \(60\) no puede ser mayor que su máximo \(50\)/,
  );
  assert.match(
    aplicarEdicionMasiva([conRangos], ids, { heightMax: 2 }).errores.join('\n'),
    /Stand 7: HEIGHT máximo \(2\) no puede ser menor que su mínimo \(5\)/,
  );
  assert.match(
    aplicarEdicionMasiva([conRangos], ids, { mtowMin: 3000 }).errores.join('\n'),
    /Stand 7: MTOW mínimo \(3000\) no puede ser mayor que su máximo \(2000\)/,
  );

  const correcto = aplicarEdicionMasiva([conRangos], ids, {
    wingspanMin: 30,
    wingspanMax: 30,
    lengthMin: 60,
    lengthMax: 60,
    heightMin: 10,
    heightMax: 10,
    mtowMin: 2000,
    mtowMax: 2000,
  });
  assert.deepEqual(correcto.errores, []);
  assert.equal(correcto.modificados, 1);
});

test('normaliza incompatibilidades con guiones salvo designadores conocidos', () => {
  const stands = [crearStand('a', '7'), crearStand('b', 'PE-15')];
  const resultado = aplicarEdicionMasiva(stands, new Set(['a']), {
    incompatibilidades: ['PE-15, 8-10'],
  });
  assert.deepEqual(resultado.errores, []);
  assert.deepEqual(resultado.stands[0]?.incompatibilidades, ['PE-15', '8', '10']);
});

function aeronavePrueba(icaoCode: string, wingspanM: number): AircraftCharacteristics {
  return {
    icaoCode,
    manufacturer: 'TEST',
    model: icaoCode,
    wingspanM,
    wingspanWithWingletsM: null,
    lengthM: null,
    tailHeightM: null,
    wtcIcao: null,
    wtcFaa: null,
    mtowKg: null,
    approachSpeedKt: null,
    sourceVersion: 'test',
  };
}

const DB: AircraftDatabase = {
  A320: aeronavePrueba('A320', 35.81),
  A388: aeronavePrueba('A388', 79.77),
  C172: aeronavePrueba('C172', 11),
};

test('Máx. aeronave en masa se valida contra la base de aeronaves', () => {
  const stands = [crearStand('a', '1', { maxAcft: 'A320' })];
  const ids = new Set(['a']);
  const invalido = aplicarEdicionMasiva(stands, ids, { maxAcft: 'GLEX' }, DB);
  assert.match(invalido.errores.join('\n'), /Máx. aeronave: «GLEX» no válido/);
  assert.equal(invalido.modificados, 0);
  const conGlex: AircraftDatabase = { ...DB, GLEX: aeronavePrueba('GLEX', 28.65) };
  const valido = aplicarEdicionMasiva(stands, ids, { maxAcft: 'glex' }, conGlex);
  assert.deepEqual(valido.errores, []);
  assert.equal(valido.stands[0]?.maxAcft, 'GLEX');
});

test('al cambiar Máx. aeronave en masa recalcula CODE máximo según la envergadura', () => {
  const stands = [crearStand('a', '1', { maxAcft: 'A320', codeMin: 'A', codeMax: 'C' })];
  const ids = new Set(['a']);
  const resultado = aplicarEdicionMasiva(stands, ids, { maxAcft: 'A388' }, DB);
  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  assert.equal(resultado.stands[0]?.maxAcft, 'A388');
  assert.equal(resultado.stands[0]?.codeMax, 'F');
  assert.equal(stands[0]?.codeMax, 'C', 'el stand original no debe mutarse');

  // Si también se elige CODE máximo a la vez, se conserva el elegido.
  const conCode = aplicarEdicionMasiva(stands, ids, { maxAcft: 'A388', codeMax: 'B' }, DB);
  assert.deepEqual(conCode.errores, []);
  assert.equal(conCode.stands[0]?.codeMax, 'B');

  // El nuevo CODE deducido se valida contra el CODE mínimo.
  const conMin = [crearStand('b', '2', { maxAcft: 'A320', codeMin: 'C', codeMax: 'C' })];
  const invalido = aplicarEdicionMasiva(conMin, new Set(['b']), { maxAcft: 'C172' }, DB);
  assert.match(
    invalido.errores.join('\n'),
    /Stand 2: CODE: el código mínimo \(C\) no puede ser mayor que el máximo \(A\)/,
  );
  assert.equal(invalido.modificados, 0);
  assert.equal(conMin[0]?.codeMax, 'C');
});
