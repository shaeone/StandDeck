// Tests de las reglas de creación y fusión de stands (AIP + GRPlugin).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  crearStandDesdeAip,
  crearStandDesdeGrPlugin,
  fusionarGrPlugin,
  fusionarOriginalesGrPlugin,
  type EntradaGrPlugin,
} from './fusion';
import { valoresGrPluginPorDefecto } from './defaults';
import type { CampoGRPlugin, Stand, StandAIP, StandGRPlugin } from './types';

function generadorIds(): () => string {
  let siguiente = 0;
  return () => {
    siguiente += 1;
    return `id-${siguiente}`;
  };
}

const AIP_614: StandAIP = {
  icao: 'LEMD',
  designador: '614',
  rampa: 'R17',
  lat: 40.493925,
  lon: -3.563844,
  salida: 'remolcada',
  maxAcft: 'B763',
  incompatibilidades: ['613', '615'],
};

function gr614(cambios: Partial<StandGRPlugin> = {}): StandGRPlugin {
  return {
    icao: 'LEMD',
    designador: '614',
    lat: 40.493925,
    lon: -3.563844,
    ...valoresGrPluginPorDefecto(),
    radio: 40,
    incompatibilidades: [],
    ...cambios,
  };
}

const GR_614: StandGRPlugin = gr614({
  use: 'H',
  wtc: 'HJ',
  priority: -1,
  wingspanMax: 79.8,
});

function entrada(stand: StandGRPlugin, presentes: CampoGRPlugin[]): EntradaGrPlugin {
  return { stand, presentes };
}

describe('crearStandDesdeAip', () => {
  it('crea un stand con origen aip, defaults de la guía y copia del original', () => {
    const stand = crearStandDesdeAip(AIP_614, generadorIds());
    assert.equal(stand.id, 'id-1');
    assert.equal(stand.origen, 'aip');
    assert.equal(stand.rampa, 'R17');
    assert.equal(stand.salida, 'remolcada');
    assert.deepEqual(stand.incompatibilidades, ['613', '615']);
    // Defaults de la guía 3.6: sin USE/WTC todas las categorías, prioridad neutral.
    assert.equal(stand.use, '');
    assert.equal(stand.wtc, '');
    assert.equal(stand.notWtc, '');
    assert.deepEqual(stand.callsign, []);
    assert.equal(stand.schengen, 'cualquiera');
    assert.equal(stand.priority, 0);
    assert.equal(stand.wingspanMin, null);
    assert.equal(stand.wingspanMax, null);
    assert.equal(stand.lengthMax, null);
    assert.equal(stand.codeMax, '');
    assert.equal(stand.manual, false);
    assert.equal(stand.area, false);
    assert.equal(stand.heading, null);
    assert.deepEqual(stand.coord, []);
    assert.deepEqual(stand.blocks, []);
    assert.deepEqual(stand.limits, []);
    assert.equal(stand.radio, 32);
    assert.deepEqual(stand.aipOriginal, AIP_614);
    assert.notEqual(stand.aipOriginal, AIP_614);
    assert.notEqual(stand.aipOriginal?.incompatibilidades, AIP_614.incompatibilidades);
    // Los arrays no se comparten entre stands.
    const otro = crearStandDesdeAip(AIP_614, generadorIds());
    assert.notEqual(stand.callsign, otro.callsign);
  });

  it('copia USE y ancho, largo y alto en metros deducidos del AIP', () => {
    const aipHel: StandAIP = {
      ...AIP_614,
      maxAcft: '23.5 m',
      use: 'H',
      wingspanM: 23.5,
      lengthM: 19.5,
      heightM: 8,
    };
    const stand = crearStandDesdeAip(aipHel, generadorIds());
    assert.equal(stand.use, 'H');
    assert.equal(stand.wingspanMax, 23.5);
    assert.equal(stand.lengthMax, 19.5);
    assert.equal(stand.heightMax, 8);
    assert.equal(stand.aipOriginal?.use, 'H');
    assert.equal(stand.aipOriginal?.wingspanM, 23.5);
    assert.equal(stand.aipOriginal?.lengthM, 19.5);
    assert.equal(stand.aipOriginal?.heightM, 8);
    // Radio del círculo que contiene la aeronave: √(23.5² + 19.5²) / 2 → 16 m.
    assert.equal(stand.radio, 16);
  });
});

describe('fusionarGrPlugin · estrategia fusionar', () => {
  it('actualiza solo los campos GRPlugin presentes y conserva los campos AIP y los ausentes', () => {
    const ids = generadorIds();
    const base = crearStandDesdeAip(AIP_614, ids);
    // Ediciones previas del usuario que no están en el fichero GRPlugin.
    base.wtc = 'M';
    base.callsign = ['IBE'];
    base.schengen = 'non-schengen';
    base.priority = 3;
    base.lengthMax = 70.5;
    base.remarks = [['VIP']];
    base.radio = 45;
    const actuales: Stand[] = [base];

    const importado = gr614({
      use: 'H',
      wtc: 'LM',
      priority: -1,
      wingspanMin: 15,
      wingspanMax: 79.8,
      lengthMax: 75,
      schengen: 'schengen',
      blocks: [{ stands: ['615'], wingspan: 'C', length: 45 }],
      manual: true,
    });
    const resultado = fusionarGrPlugin(
      actuales,
      [entrada(importado, ['radio', 'use', 'wingspanMin', 'wingspanMax', 'schengen', 'blocks', 'manual'])],
      'fusionar',
      ids,
    );

    assert.equal(resultado.stands.length, 1);
    const fusionado = resultado.stands[0];
    assert.ok(fusionado !== undefined);
    if (fusionado === undefined) return;

    // Campos AIP intactos.
    assert.equal(fusionado.rampa, 'R17');
    assert.equal(fusionado.lat, 40.493925);
    assert.equal(fusionado.lon, -3.563844);
    assert.equal(fusionado.salida, 'remolcada');
    assert.equal(fusionado.maxAcft, 'B763');
    assert.deepEqual(fusionado.incompatibilidades, ['613', '615']);
    // Campos GRPlugin presentes en el fichero: se actualizan.
    assert.equal(fusionado.use, 'H');
    assert.equal(fusionado.wingspanMin, 15);
    assert.equal(fusionado.wingspanMax, 79.8);
    // El radio del fichero GRPlugin (40 m) se descarta y se conserva el manual.
    assert.equal(fusionado.radio, 45);
    assert.equal(fusionado.schengen, 'schengen');
    assert.deepEqual(fusionado.blocks, [{ stands: ['615'], wingspan: 'C', length: 45 }]);
    assert.equal(fusionado.manual, true);
    // Campos GRPlugin ausentes: NO se sobrescriben con los defaults del fichero.
    assert.equal(fusionado.wtc, 'M');
    assert.deepEqual(fusionado.callsign, ['IBE']);
    assert.equal(fusionado.priority, 3);
    assert.equal(fusionado.lengthMax, 70.5);
    assert.deepEqual(fusionado.remarks, [['VIP']]);
    // Origen y originales.
    assert.equal(fusionado.origen, 'mixto');
    assert.equal(fusionado.id, 'id-1');
    assert.deepEqual(fusionado.grpluginOriginal, importado);
    assert.ok(fusionado.aipOriginal !== undefined);
    // Contadores y entradas aplicadas.
    assert.equal(resultado.nuevos, 0);
    assert.equal(resultado.actualizados, 1);
    assert.equal(resultado.ignorados, 0);
    assert.equal(resultado.eliminados, 0);
    assert.equal(resultado.aplicados.length, 1);
    // Copia profunda: mutar el resultado no toca el original del fichero.
    fusionado.blocks[0]?.stands.push('999');
    assert.deepEqual(importado.blocks, [{ stands: ['615'], wingspan: 'C', length: 45 }]);

    // Los BLOCKS sin umbral del fichero son las incompatibilidades: si vienen y el
    // AIP tiene incompatibilidades, prevalecen las del AIP y se lista la incongruencia.
    const conIncompat = gr614({ incompatibilidades: ['617'] });
    const otra = fusionarGrPlugin(actuales, [entrada(conIncompat, ['blocks'])], 'fusionar', ids);
    assert.deepEqual(otra.stands[0]?.incompatibilidades, ['613', '615']);
    assert.deepEqual(otra.stands[0]?.blocks, []);
    assert.equal(otra.incongruencias.length, 1);
    assert.equal(otra.incongruencias[0]?.campo, 'Incompatibilidades');
    assert.equal(otra.incongruencias[0]?.aip, '613, 615');
    assert.equal(otra.incongruencias[0]?.grplugin, '617');
    // Sin BLOCKS en el fichero, las incompatibilidades actuales no se tocan.
    const sinBloqueos = gr614({ use: 'A' });
    const tercera = fusionarGrPlugin(actuales, [entrada(sinBloqueos, ['use'])], 'fusionar', ids);
    assert.deepEqual(tercera.stands[0]?.incompatibilidades, ['613', '615']);
  });

  it('crea un stand nuevo con origen grplugin cuando el designador no existe', () => {
    const ids = generadorIds();
    const nuevo = gr614({
      designador: '700',
      lat: 40.5,
      lon: -3.6,
      use: 'PB',
      radio: 18,
      incompatibilidades: ['701'],
      limits: [{ stands: ['702'], wingspan: 'C', limitado: 'B', length: null, longitudLimitada: null }],
      heading: { grados: 180, tolerancia: 20 },
    });
    const resultado = fusionarGrPlugin(
      [crearStandDesdeAip(AIP_614, ids)],
      [entrada(nuevo, ['radio', 'use', 'blocks', 'limits', 'heading'])],
      'fusionar',
      ids,
    );
    assert.equal(resultado.stands.length, 2);
    assert.equal(resultado.nuevos, 1);
    assert.equal(resultado.actualizados, 0);
    const creado = resultado.stands.find((stand) => stand.designador === '700');
    assert.ok(creado !== undefined);
    assert.equal(creado?.origen, 'grplugin');
    assert.equal(creado?.rampa, '');
    assert.equal(creado?.salida, 'desconocida');
    assert.equal(creado?.maxAcft, '');
    assert.deepEqual(creado?.incompatibilidades, ['701']);
    assert.equal(creado?.aipOriginal, undefined);
    assert.deepEqual(creado?.grpluginOriginal, nuevo);
    assert.equal(creado?.use, 'PB');
    // El radio de GRPlugin (18 m) se descarta: 32 m por defecto.
    assert.equal(creado?.radio, 32);
    assert.equal(creado?.wtc, '');
    assert.deepEqual(creado?.blocks, []);
    assert.deepEqual(creado?.limits, [
      { stands: ['702'], wingspan: 'C', limitado: 'B', length: null, longitudLimitada: null },
    ]);
    assert.deepEqual(creado?.heading, { grados: 180, tolerancia: 20 });
  });

  it('combina ancho, largo y alto: si el AIP y el GRPlugin difieren, prevalece el AIP y avisa', () => {
    const ids = generadorIds();
    const base = crearStandDesdeAip(
      { ...AIP_614, wingspanM: 36, lengthM: 40.5, heightM: 12 },
      ids,
    );
    const importado = gr614({ wingspanMax: 30, lengthMax: 45, heightMax: 10 });
    const resultado = fusionarGrPlugin(
      [base],
      [entrada(importado, ['radio', 'wingspanMax', 'lengthMax', 'heightMax'])],
      'fusionar',
      ids,
    );
    const stand = resultado.stands[0];
    assert.equal(stand?.wingspanMax, 36);
    assert.equal(stand?.lengthMax, 40.5);
    assert.equal(stand?.heightMax, 12);
    assert.equal(resultado.avisos.length, 3);
    assert.ok(resultado.avisos.every((aviso) => aviso.icao === 'LEMD'));
    assert.equal(resultado.incongruencias.length, 3);
    const texto = resultado.avisos.map((aviso) => aviso.mensaje).join('\n');
    assert.match(
      texto,
      /Stand 614: WINGSPAN distinto entre AIP \(36 m\) y GRPlugin \(30 m\); prevalece AIP \(36 m\)/,
    );
    assert.match(
      texto,
      /Stand 614: LENGTH distinto entre AIP \(40\.5 m\) y GRPlugin \(45 m\); prevalece AIP \(40\.5 m\)/,
    );
    assert.match(
      texto,
      /Stand 614: HEIGHT distinto entre AIP \(12 m\) y GRPlugin \(10 m\); prevalece AIP \(12 m\)/,
    );
    // El original GRPlugin guarda lo que traía el fichero, sin mezclar.
    assert.equal(stand?.grpluginOriginal?.wingspanMax, 30);
    assert.equal(stand?.grpluginOriginal?.lengthMax, 45);
  });

  it('sin diferencias no avisa; un stand nuevo de GRPlugin escribe sus medidas sin aviso', () => {
    const ids = generadorIds();
    const base = crearStandDesdeAip({ ...AIP_614, wingspanM: 36, lengthM: 40 }, ids);
    const igual = gr614({ wingspanMax: 36, lengthMax: 40 });
    const sinAvisos = fusionarGrPlugin([base], [entrada(igual, ['wingspanMax', 'lengthMax'])], 'fusionar', ids);
    assert.deepEqual(sinAvisos.avisos, []);
    assert.equal(sinAvisos.stands[0]?.wingspanMax, 36);
    assert.equal(sinAvisos.stands[0]?.lengthMax, 40);

    const nuevo = gr614({ designador: '700', wingspanMax: 79.8, lengthMax: 75.3, heightMax: 8.5 });
    const soloGr = fusionarGrPlugin(
      [base],
      [entrada(nuevo, ['wingspanMax', 'lengthMax', 'heightMax'])],
      'fusionar',
      ids,
    );
    assert.deepEqual(soloGr.avisos, []);
    const creado = soloGr.stands.find((stand) => stand.designador === '700');
    assert.equal(creado?.wingspanMax, 79.8);
    assert.equal(creado?.lengthMax, 75.3);
    assert.equal(creado?.heightMax, 8.5);
  });

  it('un stand que solo venía de GRPlugin sigue con origen grplugin al actualizarse', () => {
    const ids = generadorIds();
    const primero = fusionarGrPlugin([], [entrada(GR_614, ['radio', 'use'])], 'fusionar', ids);
    const segundo = fusionarGrPlugin(
      primero.stands,
      [entrada(gr614({ use: 'A', wtc: 'LM', priority: 0 }), ['radio', 'use', 'wtc', 'priority'])],
      'fusionar',
      ids,
    );
    const stand = segundo.stands[0];
    assert.equal(stand?.origen, 'grplugin');
    assert.equal(stand?.use, 'A');
    assert.equal(stand?.wtc, 'LM');
    assert.equal(stand?.priority, 0);
    assert.equal(stand?.aipOriginal, undefined);
    assert.equal(segundo.actualizados, 1);
  });

  it('con varios bloques del mismo designador gana el último', () => {
    const ids = generadorIds();
    const resultado = fusionarGrPlugin(
      [],
      [
        entrada(gr614({ use: 'A' }), ['radio', 'use']),
        entrada(gr614({ use: 'H', radio: 25 }), ['radio', 'use']),
      ],
      'fusionar',
      ids,
    );
    assert.equal(resultado.stands.length, 1);
    assert.equal(resultado.stands[0]?.use, 'H');
    // Gana el último bloque, pero su radio (25 m) se descarta: 32 m por defecto.
    assert.equal(resultado.stands[0]?.radio, 32);
  });
});

describe('fusionarGrPlugin · solo-nuevos y reemplazar', () => {
  it('solo-nuevos ignora los existentes y añade los que faltan', () => {
    const ids = generadorIds();
    const existente = crearStandDesdeAip(AIP_614, ids);
    existente.use = 'H';
    const nuevo = gr614({ designador: '700' });
    const resultado = fusionarGrPlugin(
      [existente],
      [entrada(gr614({ use: 'A' }), ['radio', 'use']), entrada(nuevo, ['radio'])],
      'solo-nuevos',
      ids,
    );
    assert.equal(resultado.stands.length, 2);
    assert.equal(resultado.nuevos, 1);
    assert.equal(resultado.actualizados, 0);
    assert.equal(resultado.ignorados, 1);
    assert.equal(resultado.aplicados.length, 1);
    assert.equal(resultado.aplicados[0]?.stand.designador, '700');
    // El existente no se toca.
    const conservado = resultado.stands.find((stand) => stand.designador === '614');
    assert.equal(conservado?.use, 'H');
    assert.equal(conservado?.origen, 'aip');
    assert.equal(conservado?.grpluginOriginal, undefined);
  });

  it('marca como eliminados previamente los stands nuevos que ya estuvieron en el estado', () => {
    const ids = generadorIds();
    const resultado = fusionarGrPlugin(
      [],
      [
        entrada(gr614({ designador: '700' }), ['radio']),
        entrada(gr614({ designador: '701' }), ['radio']),
      ],
      'solo-nuevos',
      ids,
      null,
      new Set(['700']),
    );
    const cambio700 = resultado.cambios.find((cambio) => cambio.designador === '700');
    const cambio701 = resultado.cambios.find((cambio) => cambio.designador === '701');
    assert.equal(cambio700?.tipo, 'nuevo');
    assert.equal(cambio700?.previamenteEliminado, true);
    assert.equal(cambio701?.previamenteEliminado, undefined);
  });

  it('reemplazar conserva el estado activo o desactivado del stand existente', () => {
    const ids = generadorIds();
    const existente: Stand = { ...crearStandDesdeAip(AIP_614, ids), activo: false };
    const resultado = fusionarGrPlugin(
      [existente],
      [entrada(gr614({ use: 'H' }), ['radio', 'use'])],
      'reemplazar',
      ids,
    );
    assert.equal(resultado.stands[0]?.activo, false);
  });

  it('reemplazar conserva los datos AIP y, si las medidas difieren, prevalece el AIP', () => {
    const ids = generadorIds();
    const existente = crearStandDesdeAip({ ...AIP_614, wingspanM: 36, lengthM: 40, heightM: 12 }, ids);
    const resultado = fusionarGrPlugin(
      [existente],
      [
        entrada(gr614({ wingspanMax: 30, lengthMax: 45, heightMax: 8, use: 'H' }), [
          'radio',
          'use',
          'wingspanMax',
          'lengthMax',
          'heightMax',
        ]),
      ],
      'reemplazar',
      ids,
    );
    const reemplazado = resultado.stands[0];
    assert.equal(reemplazado?.wingspanMax, 36);
    assert.equal(reemplazado?.lengthMax, 40);
    assert.equal(reemplazado?.heightMax, 12);
    // Radio calculado del AIP: √(36² + 40²) / 2 → 27 m; no el del GRPlugin.
    assert.equal(reemplazado?.radio, 27);
    assert.equal(resultado.avisos.length, 3);
    assert.match(
      resultado.avisos.map((aviso) => aviso.mensaje).join('\n'),
      /WINGSPAN distinto entre AIP \(36 m\) y GRPlugin \(30 m\); prevalece AIP \(36 m\)/,
    );
    // Los datos AIP se conservan; los campos GRPlugin se toman del fichero.
    assert.equal(reemplazado?.aipOriginal?.designador, '614');
    assert.equal(reemplazado?.origen, 'mixto');
    assert.equal(reemplazado?.rampa, 'R17');
    assert.equal(reemplazado?.lat, 40.493925);
    assert.deepEqual(reemplazado?.incompatibilidades, ['613', '615']);
    assert.equal(reemplazado?.use, 'H');
  });

  it('reemplazar elimina los stands que solo venían del GRPlugin y conserva los del AIP', () => {
    const ids = generadorIds();
    const existente = crearStandDesdeAip(AIP_614, ids);
    const otro: StandAIP = { ...AIP_614, designador: '999', incompatibilidades: [] };
    const grSolo = crearStandDesdeGrPlugin(gr614({ designador: '700' }), ids);
    const actuales = [existente, crearStandDesdeAip(otro, ids), grSolo];
    const resultado = fusionarGrPlugin(
      actuales,
      [entrada(gr614({ use: 'A', wtc: 'LM', schengen: 'non-schengen' }), ['radio', 'use', 'wtc', 'schengen'])],
      'reemplazar',
      ids,
    );
    assert.deepEqual(resultado.stands.map((stand) => stand.designador).sort(), ['614', '999']);
    const reemplazado = resultado.stands.find((stand) => stand.designador === '614');
    // Conserva el id y los datos AIP del stand existente con el mismo designador.
    assert.equal(reemplazado?.id, 'id-1');
    assert.equal(reemplazado?.origen, 'mixto');
    assert.equal(reemplazado?.rampa, 'R17');
    assert.equal(reemplazado?.salida, 'remolcada');
    assert.equal(reemplazado?.aipOriginal?.designador, '614');
    assert.equal(reemplazado?.use, 'A');
    assert.equal(reemplazado?.wtc, 'LM');
    assert.equal(reemplazado?.schengen, 'non-schengen');
    assert.equal(resultado.eliminados, 1);
    assert.equal(resultado.actualizados, 1);
    assert.equal(resultado.nuevos, 0);
    assert.deepEqual(resultado.conservarOriginales, ['999']);
    assert.ok(
      resultado.cambios.some((cambio) => cambio.tipo === 'eliminado' && cambio.designador === '700'),
    );
  });
});

describe('fusionarOriginalesGrPlugin', () => {
  it('con reemplazar devuelve solo los importados en la operación', () => {
    const previo = gr614({ designador: '1' });
    const aplicado = entrada(gr614({ designador: '2' }), ['radio']);
    const resultado = fusionarOriginalesGrPlugin([previo], [aplicado], true);
    assert.deepEqual(resultado.map((stand) => stand.designador), ['2']);
  });

  it('sin reemplazar conserva los originales no reimportados y sustituye por designador', () => {
    const previo1 = gr614({ designador: '1', use: 'A' });
    const previo2 = gr614({ designador: '2', use: 'A' });
    const aplicado1 = entrada(gr614({ designador: '1', use: 'H' }), ['radio', 'use']);
    const aplicado3 = entrada(gr614({ designador: '3', use: 'PB' }), ['radio', 'use']);
    const resultado = fusionarOriginalesGrPlugin([previo1, previo2], [aplicado1, aplicado3], false);
    assert.deepEqual(
      resultado.map((stand) => [stand.designador, stand.use]),
      [
        ['1', 'H'],
        ['2', 'A'],
        ['3', 'PB'],
      ],
    );
  });
});
