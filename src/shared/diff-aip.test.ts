// Tests de la revisión de cambios al recargar el AIP (Fase 3.5).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CAMPOS_AIP,
  aplicarSeleccionRevisionAip,
  calcularRevisionAip,
  contarCambios,
  hayCambios,
  valorCampoAip,
} from './diff-aip';
import { crearStandDesdeAip, crearStandDesdeGrPlugin } from './fusion';
import { valoresGrPluginPorDefecto } from './defaults';
import type { AircraftCharacteristics, AircraftDatabase } from './aircraft-db';
import type { Stand, StandAIP, StandGRPlugin } from './types';

function aeronavePrueba(
  icaoCode: string,
  wingspanM: number,
  lengthM: number | null = null,
): AircraftCharacteristics {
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
    sourceVersion: 'prueba',
  };
}

const DB: AircraftDatabase = {
  A320: aeronavePrueba('A320', 35.81, 37.57),
  A388: aeronavePrueba('A388', 79.77, 72.72),
};

let secuencia = 0;
function id(): string {
  secuencia += 1;
  return `id-${secuencia}`;
}

function aip(designador: string, cambios: Partial<StandAIP> = {}): StandAIP {
  return {
    icao: 'LEPA',
    designador,
    rampa: 'R3',
    lat: 39.54,
    lon: 2.72,
    salida: 'remolcada',
    maxAcft: 'A321',
    incompatibilidades: [],
    ...cambios,
  };
}

function estadoDesde(...lista: StandAIP[]): Stand[] {
  return lista.map((stand) => crearStandDesdeAip(stand, id));
}

function grplugin(designador: string, cambios: Partial<StandGRPlugin> = {}): StandGRPlugin {
  return {
    icao: 'LEPA',
    designador,
    lat: 39.54,
    lon: 2.72,
    ...valoresGrPluginPorDefecto(),
    incompatibilidades: [],
    ...cambios,
  };
}

function camposDe(revision: ReturnType<typeof calcularRevisionAip>, designador: string): string[] {
  const stand = revision.modificados.find((modificado) => modificado.designador === designador);
  return (stand?.cambios ?? []).map((cambio) => cambio.campo);
}

describe('calcularRevisionAip · diff del AIP al recargar', () => {
  it('sin cambios no devuelve nada', () => {
    const a = aip('02');
    const b = aip('03', { rampa: 'R4' });
    const actuales = estadoDesde(a, b);
    const revision = calcularRevisionAip('LEPA', actuales, [a, b], [a, b]);
    assert.equal(hayCambios(revision), false);
    assert.equal(contarCambios(revision), 0);
    assert.deepEqual(revision.modificados, []);
    assert.deepEqual(revision.altas, []);
    assert.deepEqual(revision.bajas, []);
    assert.deepEqual(revision.altasPreviamenteEliminadas, []);
    assert.equal(revision.standsAip, 2);
    assert.equal(revision.standsActuales, 2);
  });

  it('detecta cambios en todos los campos AIP sin conflicto si no se editaron', () => {
    const previo = aip('02');
    const actuales = estadoDesde(previo);
    const nuevo = aip('02', {
      rampa: 'R4',
      maxAcft: 'B738',
      salida: 'autonoma',
      incompatibilidades: ['05', '07'],
      // Cambio de ~14 m: por debajo del umbral de aviso de 25 m.
      lat: 39.5401,
      lon: 2.7201,
    });
    const revision = calcularRevisionAip('LEPA', actuales, [nuevo], [previo]);
    assert.equal(hayCambios(revision), true);
    assert.equal(contarCambios(revision), 5);
    assert.deepEqual(camposDe(revision, '02'), ['rampa', 'maxAcft', 'salida', 'incompatibilidades', 'posicion']);
    const cambios = revision.modificados[0]?.cambios ?? [];
    assert.deepEqual(
      cambios.map((cambio) => [cambio.campo, cambio.etiqueta, cambio.actual, cambio.nuevo, cambio.conflicto]),
      [
        ['rampa', 'Rampa', 'R3', 'R4', false],
        ['maxAcft', 'Máx. aeronave', 'A321', 'B738', false],
        ['salida', 'Salida', 'Remolcada', 'Autónoma', false],
        ['incompatibilidades', 'Incompatibilidades', '', '05, 07', false],
        ['posicion', 'Posición', '39.540000, 2.720000', '39.540100, 2.720100', false],
      ],
    );
  });

  it('un campo editado en la app es conflicto aunque el AIP no lo haya cambiado', () => {
    const previo = aip('02');
    const actuales = estadoDesde(previo);
    actuales[0]!.rampa = 'EDITADA';
    actuales[0]!.maxAcft = 'A321';

    // El AIP cambia la rampa (editada por el usuario) y el máx. aeronave (sin editar).
    const revision = calcularRevisionAip(
      'LEPA',
      actuales,
      [aip('02', { rampa: 'R4', maxAcft: 'B738' })],
      [previo],
    );
    const cambios = revision.modificados[0]?.cambios ?? [];
    assert.deepEqual(
      cambios.map((cambio) => [cambio.campo, cambio.actual, cambio.nuevo, cambio.conflicto]),
      [
        ['rampa', 'EDITADA', 'R4', true],
        ['maxAcft', 'A321', 'B738', false],
      ],
    );

    // El AIP no cambia la rampa: la diferencia con la edición del usuario se lista
    // igualmente como conflicto y se puede aceptar o rechazar.
    const sinCambio = calcularRevisionAip('LEPA', actuales, [aip('02')], [previo]);
    assert.equal(hayCambios(sinCambio), true);
    const cambiosSin = sinCambio.modificados[0]?.cambios ?? [];
    assert.deepEqual(
      cambiosSin.map((cambio) => [cambio.campo, cambio.actual, cambio.nuevo, cambio.conflicto]),
      [['rampa', 'EDITADA', 'R3', true]],
    );

    // Si se rechaza el cambio, el stand conserva su valor; si se acepta, toma el del AIP.
    const rechazado = aplicarSeleccionRevisionAip(
      actuales,
      [aip('02')],
      { campos: [], altas: [], bajas: [] },
      id,
    );
    assert.equal(rechazado.stands[0]?.rampa, 'EDITADA');
    const aceptado = aplicarSeleccionRevisionAip(
      actuales,
      [aip('02')],
      { campos: [{ id: actuales[0]!.id, campos: ['rampa'] }], altas: [], bajas: [] },
      id,
    );
    assert.equal(aceptado.stands[0]?.rampa, 'R3');
  });

  it('sin AIP anterior propone los campos por defecto y un stand de GRPlugin no es conflicto', () => {
    const standGr = crearStandDesdeGrPlugin(grplugin('A1'), id);
    // Misma posición y sin incompatibilidades en el AIP: solo cambian rampa, máx. y salida.
    const mismoPunto = aip('A1', { incompatibilidades: [] });
    const revision = calcularRevisionAip('LEPA', [standGr], [mismoPunto], null);
    const cambios = revision.modificados[0]?.cambios ?? [];
    assert.deepEqual(
      cambios.map((cambio) => [cambio.campo, cambio.actual, cambio.nuevo, cambio.conflicto]),
      [
        ['rampa', '', 'R3', false],
        ['maxAcft', '', 'A321', false],
        ['salida', 'Desconocida', 'Remolcada', false],
      ],
    );

    // Si el AIP tiene otra posición a más de 25 m, la casilla de posición llega
    // desmarcada y con aviso para verificarla; el resto de campos no es conflicto.
    const otroPunto = aip('A1', { lat: 39.6, lon: 2.72, incompatibilidades: ['09'] });
    const revision2 = calcularRevisionAip('LEPA', [standGr], [otroPunto], null);
    const posicion = revision2.modificados[0]?.cambios.find((cambio) => cambio.campo === 'posicion');
    assert.equal(posicion?.conflicto, true);
    assert.match(posicion?.aviso ?? '', /25 m/);
    const incompat = revision2.modificados[0]?.cambios.find((cambio) => cambio.campo === 'incompatibilidades');
    assert.equal(incompat?.conflicto, false);

    // Si la posición está a menos de 25 m, prevalece el AIP y la casilla llega marcada.
    const cerca = aip('A1', { lat: 39.5401, lon: 2.72, incompatibilidades: ['09'] });
    const revision3 = calcularRevisionAip('LEPA', [standGr], [cerca], null);
    const posicionCerca = revision3.modificados[0]?.cambios.find((cambio) => cambio.campo === 'posicion');
    assert.equal(posicionCerca?.conflicto, false);
    assert.equal(posicionCerca?.aviso, undefined);
  });

  it('separa altas (incluye eliminados previos marcados) y bajas (solo lo que venía del AIP)', () => {
    const previo = [aip('02'), aip('03'), aip('04'), aip('09')];
    const mixto: Stand = { ...crearStandDesdeAip(aip('04'), id), origen: 'mixto' };
    const actuales: Stand[] = [crearStandDesdeAip(aip('02'), id), crearStandDesdeAip(aip('03'), id), mixto, crearStandDesdeGrPlugin(grplugin('G1'), id)];
    // '04' (mixto) y el GRPlugin 'G1' desaparecen del AIP; '09' no está en el estado
    // (se eliminó en la app) y sigue en el AIP; '10' es nuevo.
    const nuevo = [aip('02'), aip('03'), aip('09'), aip('10')];
    const revision = calcularRevisionAip('LEPA', actuales, nuevo, previo);

    assert.deepEqual(revision.modificados, []);
    assert.deepEqual(revision.altas.map((alta) => alta.designador), ['09', '10']);
    assert.deepEqual(revision.altasPreviamenteEliminadas, ['09']);
    assert.deepEqual(revision.bajas.map((baja) => baja.designador), ['04']);
    assert.equal(contarCambios(revision), 3);
    assert.equal(hayCambios(revision), true);
  });

  it('marca como eliminados previamente las altas que ya estuvieron en el estado', () => {
    const actuales = estadoDesde(aip('02'));
    const nuevo = [aip('02'), aip('10'), aip('11')];
    const revision = calcularRevisionAip(
      'LEPA',
      actuales,
      nuevo,
      [aip('02')],
      [],
      [],
      [],
      new Set(['10']),
    );
    assert.deepEqual(revision.altas.map((alta) => alta.designador), ['10', '11']);
    assert.deepEqual(revision.altasPreviamenteEliminadas, ['10']);
  });

  it('lista la posición de los parking sin coordenadas para poder introducirla', () => {
    const sin = aip('20', { lat: Number.NaN, lon: Number.NaN });
    const actuales = estadoDesde(sin);
    const revision = calcularRevisionAip('LEPA', actuales, [sin], [sin]);
    assert.equal(hayCambios(revision), true);
    assert.deepEqual(camposDe(revision, '20'), ['posicion']);
    const cambio = revision.modificados[0]?.cambios[0];
    assert.deepEqual(
      { campo: cambio?.campo, actual: cambio?.actual, nuevo: cambio?.nuevo, conflicto: cambio?.conflicto },
      { campo: 'posicion', actual: 'Sin coordenadas', nuevo: 'Sin coordenadas', conflicto: false },
    );

    // Con la posición editada en la revisión, se aplica al stand.
    const conCoordenadas = aip('20', { lat: 39.6, lon: 2.71 });
    const resultado = aplicarSeleccionRevisionAip(
      actuales,
      [conCoordenadas],
      { campos: [{ id: actuales[0]!.id, campos: ['posicion'] }], altas: [], bajas: [] },
      id,
    );
    assert.equal(resultado.aplicados, 1);
    assert.equal(resultado.stands[0]?.lat, 39.6);
    assert.equal(resultado.stands[0]?.lon, 2.71);
    assert.equal(resultado.stands[0]?.aipOriginal?.lat, 39.6);
  });

  it('protege las coordenadas de la app si el AIP no trae posición', () => {
    const previo = aip('20', { lat: Number.NaN, lon: Number.NaN });
    const actuales = estadoDesde(previo);
    actuales[0]!.lat = 39.6;
    actuales[0]!.lon = 2.71;
    const revision = calcularRevisionAip('LEPA', actuales, [previo], [previo]);
    const cambio = revision.modificados[0]?.cambios[0];
    assert.equal(cambio?.campo, 'posicion');
    assert.equal(cambio?.actual, '39.600000, 2.710000');
    assert.equal(cambio?.nuevo, 'Sin coordenadas');
    assert.equal(cambio?.conflicto, true);

    // Sin marcar la posición se conservan las coordenadas de la app.
    const resultado = aplicarSeleccionRevisionAip(
      actuales,
      [previo],
      { campos: [], altas: [], bajas: [] },
      id,
    );
    assert.equal(resultado.stands[0]?.lat, 39.6);
    assert.equal(resultado.stands[0]?.lon, 2.71);
  });

  it('empareja por rampa si viene especificada y elige la posición más cercana si falta', () => {
    // Mismo designador en dos rampas (como en LEZL): el stand de R-1 no se toca
    // con la posición del stand de la otra rampa.
    const enR1 = aip('1', { rampa: 'R-1', lat: 37.418, lon: -5.893 });
    const enR4 = aip('1', { rampa: 'R-4', lat: 37.417, lon: -5.894 });
    const actualR1 = crearStandDesdeAip(enR1, id);
    const revision = calcularRevisionAip('LEZL', [actualR1], [enR4, enR1], [enR1, enR4]);
    assert.deepEqual(revision.modificados, []);
    assert.deepEqual(revision.bajas, []);
    assert.deepEqual(revision.altas.map((alta) => [alta.designador, alta.rampa]), [['1', 'R-4']]);

    // Un stand de GRPlugin sin rampa elige la posición más cercana (R-1), no la
    // primera del AIP que comparte designador.
    const gr = crearStandDesdeGrPlugin(
      grplugin('1', { lat: 37.418, lon: -5.893 }),
      id,
    );
    const revisionGr = calcularRevisionAip('LEZL', [gr], [enR4, enR1], null);
    const cambios = revisionGr.modificados[0]?.cambios ?? [];
    assert.equal(cambios.some((cambio) => cambio.campo === 'posicion'), false);
    assert.equal(cambios.find((cambio) => cambio.campo === 'rampa')?.nuevo, 'R-1');
    assert.deepEqual(revisionGr.altas.map((alta) => alta.rampa), ['R-4']);
  });

  it('una posición a más de 25 m es conflicto con aviso y no se aplica por defecto', () => {
    const previo = aip('02');
    const actual = crearStandDesdeAip(previo, id);
    // El AIP mueve la posición más de 25 m (~111 m).
    const nuevo = aip('02', { lat: 39.541, lon: 2.72 });
    const revision = calcularRevisionAip('LEPA', [actual], [nuevo], [previo]);
    const cambio = revision.modificados[0]?.cambios.find((entrada) => entrada.campo === 'posicion');
    assert.equal(cambio?.conflicto, true);
    assert.match(cambio?.aviso ?? '', /25 m/);
    // Sin marcar la posición se conserva la posición actual.
    const resultado = aplicarSeleccionRevisionAip(
      [actual],
      [nuevo],
      { campos: [], altas: [], bajas: [] },
      id,
    );
    assert.equal(resultado.stands[0]?.lat, 39.54);
    assert.equal(resultado.stands[0]?.lon, 2.72);
  });

  it('ignora diferencias de posición por debajo de la tolerancia', () => {
    const previo = aip('02');
    const actuales = estadoDesde(previo);
    const nuevo = aip('02', { lat: previo.lat + 5e-7, lon: previo.lon - 5e-7 });
    const revision = calcularRevisionAip('LEPA', actuales, [nuevo], [previo]);
    assert.equal(hayCambios(revision), false);
  });
});

describe('aplicarSeleccionRevisionAip · aplicar solo lo marcado', () => {
  it('aplica campos marcados, altas y bajas; conserva lo no marcado y actualiza aipOriginal', () => {
    const previo = [aip('02'), aip('03'), aip('04')];
    const [s02, s03, s04] = estadoDesde(...previo);
    const s02Editado: Stand = { ...s02!, rampa: 'EDITADA' };
    const actuales: Stand[] = [s02Editado, s03!, s04!];
    const nuevo02 = aip('02', { rampa: 'R9' });
    const nuevo03 = aip('03', { rampa: 'R5' });
    const nuevo = [nuevo02, nuevo03, aip('10')];

    const revision = calcularRevisionAip('LEPA', actuales, nuevo, previo);
    assert.deepEqual(revision.altas.map((alta) => alta.designador), ['10']);
    assert.deepEqual(revision.bajas.map((baja) => baja.designador), ['04']);

    // Solo la rampa de '03' y el alta '10'; la baja de '04' y el conflicto de '02' sin marcar.
    const resultado = aplicarSeleccionRevisionAip(
      actuales,
      nuevo,
      { campos: [{ id: s03!.id, campos: ['rampa'] }], altas: ['10'], bajas: [] },
      id,
    );
    assert.equal(resultado.aplicados, 1);
    assert.equal(resultado.altas, 1);
    assert.equal(resultado.bajas, 0);
    assert.deepEqual(resultado.designadoresAltas, ['10']);
    assert.deepEqual(resultado.designadoresBajas, []);
    assert.deepEqual(resultado.detalle, [
      { designador: '03', campo: 'rampa', anterior: 'R3', nuevo: 'R5' },
    ]);

    const porDesignador = new Map(resultado.stands.map((stand) => [stand.designador, stand]));
    assert.equal(porDesignador.get('02')?.rampa, 'EDITADA');
    assert.equal(porDesignador.get('02')?.aipOriginal?.rampa, 'R9');
    assert.equal(porDesignador.get('03')?.rampa, 'R5');
    assert.equal(porDesignador.get('03')?.origen, 'aip');
    assert.ok(porDesignador.has('04'), 'la baja sin marcar conserva el stand');
    assert.equal(porDesignador.get('10')?.origen, 'aip');
    assert.equal(porDesignador.get('10')?.aipOriginal?.designador, '10');
    assert.equal(resultado.stands.length, 4);
  });

  it('con todo marcado aplica también el conflicto y la baja', () => {
    const previo = [aip('02'), aip('04')];
    const [s02, s04] = estadoDesde(...previo);
    const actuales: Stand[] = [{ ...s02!, rampa: 'EDITADA' }, s04!];
    const nuevo = [aip('02', { rampa: 'R9', lat: 39.55 })];
    const revision = calcularRevisionAip('LEPA', actuales, nuevo, previo);
    const campos02 = revision.modificados[0]!.cambios.map((cambio) => cambio.campo);
    const resultado = aplicarSeleccionRevisionAip(
      actuales,
      nuevo,
      { campos: [{ id: s02!.id, campos: campos02 }], altas: [], bajas: [s04!.id] },
      id,
    );
    assert.equal(resultado.aplicados, 2);
    assert.equal(resultado.bajas, 1);
    assert.deepEqual(resultado.designadoresBajas, ['04']);
    assert.equal(resultado.stands.length, 1);
    assert.equal(resultado.stands[0]?.rampa, 'R9');
    assert.equal(resultado.stands[0]?.lat, 39.55);
    assert.equal(resultado.stands[0]?.aipOriginal?.rampa, 'R9');
  });

  it('un stand de GRPlugin que recibe campos del AIP pasa a origen mixto; sin campos sigue grplugin', () => {
    const g1 = crearStandDesdeGrPlugin(grplugin('G1'), id);
    const g2 = crearStandDesdeGrPlugin(grplugin('G2'), id);
    const actuales: Stand[] = [g1, g2];
    const nuevo = [aip('G1', { lat: 39.54, lon: 2.72 }), aip('G2', { lat: 39.54, lon: 2.72 })];
    const revision = calcularRevisionAip('LEPA', actuales, nuevo, null);

    const resultado = aplicarSeleccionRevisionAip(
      actuales,
      nuevo,
      { campos: [{ id: g1.id, campos: ['rampa'] }], altas: [], bajas: [] },
      id,
    );
    const porDesignador = new Map(resultado.stands.map((stand) => [stand.designador, stand]));
    assert.equal(porDesignador.get('G1')?.origen, 'mixto');
    assert.equal(porDesignador.get('G1')?.rampa, 'R3');
    assert.equal(porDesignador.get('G2')?.origen, 'grplugin');
    assert.equal(porDesignador.get('G2')?.rampa, '');
    assert.equal(porDesignador.get('G2')?.aipOriginal?.rampa, 'R3');

    // Una baja sobre un stand GRPlugin puro nunca lo borra.
    const conBaja = aplicarSeleccionRevisionAip(
      actuales,
      nuevo,
      { campos: [{ id: g1.id, campos: ['rampa'] }], altas: [], bajas: [g2.id] },
      id,
    );
    assert.equal(conBaja.bajas, 0);
    assert.ok(conBaja.stands.some((stand) => stand.designador === 'G2'));
    // La revisión no ofrece bajas de stands GRPlugin puros.
    assert.deepEqual(revision.bajas, []);
  });

  it('no duplica altas ni re-aplica campos ya seleccionados sin efecto', () => {
    const actuales = estadoDesde(aip('02'));
    const nuevo = [aip('02'), aip('10')];
    const resultado = aplicarSeleccionRevisionAip(
      actuales,
      nuevo,
      { campos: [{ id: actuales[0]!.id, campos: ['rampa'] }], altas: ['10', '10'], bajas: [] },
      id,
    );
    assert.equal(resultado.aplicados, 0);
    assert.equal(resultado.altas, 1);
    assert.deepEqual(resultado.detalle, []);
    assert.equal(resultado.stands.length, 2);
  });

  it('al cambiar MAX ACFT recalcula CODE máximo en stands existentes y altas', () => {
    // Revisión con medidas en metros: C (30 m) → E (55 m).
    const previo = aip('02', { maxAcft: '30 m', wingspanM: 30 });
    const actual = crearStandDesdeAip(previo, id);
    assert.equal(actual.codeMax, 'C');
    const nuevo = aip('02', { maxAcft: '55 m', wingspanM: 55 });
    const revision = calcularRevisionAip('LEPA', [actual], [nuevo], [previo]);
    assert.ok(camposDe(revision, '02').includes('maxAcft'));
    const aplicado = aplicarSeleccionRevisionAip(
      [actual],
      [nuevo],
      { campos: [{ id: actual.id, campos: ['maxAcft'] }], altas: [], bajas: [] },
      id,
    );
    assert.equal(aplicado.stands[0]?.maxAcft, '55 m');
    assert.equal(aplicado.stands[0]?.codeMax, 'E');

    // Edición del MAX ACFT en la revisión con base FAA: A320 (C) → A388 (F).
    const previoICAO = aip('03', { maxAcft: 'A320' });
    const actualICAO = crearStandDesdeAip(previoICAO, id, DB);
    assert.equal(actualICAO.codeMax, 'C');
    assert.equal(actualICAO.radio, 26);
    const editado = aip('03', { maxAcft: 'A388' });
    const revisionICAO = calcularRevisionAip(
      'LEPA',
      [actualICAO],
      [aip('03', { maxAcft: 'A388' })],
      [previoICAO],
    );
    assert.ok(camposDe(revisionICAO, '03').includes('maxAcft'));
    const aplicadoICAO = aplicarSeleccionRevisionAip(
      [actualICAO],
      [editado],
      { campos: [{ id: actualICAO.id, campos: ['maxAcft'] }], altas: [], bajas: [] },
      id,
      DB,
    );
    assert.equal(aplicadoICAO.stands[0]?.maxAcft, 'A388');
    assert.equal(aplicadoICAO.stands[0]?.codeMax, 'F');
    assert.equal(aplicadoICAO.stands[0]?.radio, 54);

    // Altas: un stand nuevo con MAX ACFT A388 recibe CODE F y radio 54 m.
    const alta = aplicarSeleccionRevisionAip(
      [],
      [aip('10', { maxAcft: 'A388' })],
      { campos: [], altas: ['10'], bajas: [] },
      id,
      DB,
    );
    assert.equal(alta.stands[0]?.codeMax, 'F');
    assert.equal(alta.stands[0]?.radio, 54);
  });
});

describe('utilidades de la revisión', () => {
  it('valorCampoAip formatea posición, salida y campos vacíos', () => {
    const datos = { ...aip('02', { rampa: '  ', incompatibilidades: ['05', '07'] }) };
    assert.equal(valorCampoAip(datos, 'rampa'), '');
    assert.equal(valorCampoAip(datos, 'salida'), 'Remolcada');
    assert.equal(valorCampoAip(datos, 'incompatibilidades'), '05, 07');
    assert.equal(valorCampoAip(datos, 'posicion'), '39.540000, 2.720000');
    assert.equal(CAMPOS_AIP.length, 5);
  });
});
