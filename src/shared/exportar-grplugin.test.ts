// Tests de la exportación a GRpluginStands.txt y del round-trip exportar → parsear.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parsearGRPlugin } from '../main/parser-grplugin';
import {
  exportarStandsGRPlugin,
  exportarVariosAeropuertosGRPlugin,
  formatearNumero,
  lineasDeStandGRPlugin,
} from './grplugin';
import { valoresGrPluginPorDefecto } from './defaults';
import type { DatosGlobalesGrPlugin, Stand, StandGRPlugin } from './types';

function aStand(gr: StandGRPlugin): Stand {
  return {
    id: `${gr.icao}-${gr.designador}`,
    rampa: '',
    salida: 'desconocida',
    maxAcft: '',
    origen: 'grplugin',
    ...gr,
  };
}

function standBasico(icao: string, designador: string, extra: Partial<Stand> = {}): Stand {
  return {
    id: `${icao}-${designador}`,
    icao,
    designador,
    rampa: '',
    lat: 40.5,
    lon: -3.6,
    salida: 'desconocida',
    maxAcft: '',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    origen: 'grplugin',
    ...extra,
  };
}

// Copia sin lat/lon para comparar el resto de campos con deepEqual.
function sinCoordenadas(stand: StandGRPlugin): Record<string, unknown> {
  const copia: Record<string, unknown> = { ...stand };
  delete copia['lat'];
  delete copia['lon'];
  return copia;
}

const FECHA_FIJA = new Date('2026-01-02T03:04:05.000Z');

describe('exportarStandsGRPlugin', () => {
  it('hace round-trip de un stand con todos los campos GRPlugin', () => {
    const campos = {
      use: 'AC',
      wtc: 'HJ',
      notWtc: 'L',
      callsign: ['EIN', 'DAH'],
      notCallsign: ['RYR'],
      schengen: 'non-schengen' as const,
      atyp: ['A320', 'B738*'],
      notAtyp: ['A380'],
      engineType: 'JT',
      notEngineType: 'R',
      priority: -2,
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
      adep: ['LE', 'LEMD'],
      notAdep: ['EG'],
      via: ['ZMR', 'BARDI'],
      notVia: ['NOR'],
      remarks: [['STS/STATE', 'VIP'], ['STS/HEAD']],
      notRemarks: [['CARGO', 'TEST']],
      manual: true,
      area: true,
      heading: { grados: 90, tolerancia: 15 },
      coord: [],
      // BLOCKS sin umbral = incompatibilidades; BLOCKS con umbral = blocks.
      incompatibilidades: ['618'],
      blocks: [
        { stands: ['615', '616'], wingspan: '36.5', length: 45 },
        { stands: ['617'], wingspan: 'C', length: null },
      ],
      limits: [
        { stands: ['620'], wingspan: '36.5', limitado: 'D', length: null, longitudLimitada: null },
        { stands: ['622'], wingspan: '36.5', limitado: 'C', length: 40, longitudLimitada: 25.5 },
      ],
      radio: 32,
    };
    const esperado: StandGRPlugin = {
      icao: 'LEMD',
      designador: '614',
      lat: 40.493925,
      lon: -3.563844,
      ...campos,
    };
    const stand: Stand = {
      id: 'id-1',
      rampa: 'R17',
      salida: 'remolcada',
      maxAcft: 'B763',
      origen: 'mixto',
      aipOriginal: {
        icao: 'LEMD',
        designador: '614',
        rampa: 'R17',
        lat: 40.493925,
        lon: -3.563844,
        salida: 'remolcada',
        maxAcft: 'B763',
        incompatibilidades: [],
      },
      ...esperado,
    };

    assert.equal(
      lineasDeStandGRPlugin(stand)[0],
      'STAND:LEMD:614:N040.29.38.130:W003.33.49.838:32',
    );
    const texto = exportarStandsGRPlugin('LEMD', [stand], undefined, FECHA_FIJA);
    assert.match(texto, /^\/\/ Generado por StandDeck\n/);
    assert.match(texto, /STAND:LEMD:614:N040\.29\.38\.130:W003\.33\.49\.838:32\n/);
    assert.match(texto, /\nWINGSPAN:15\.5:79\.8\n/);
    assert.match(texto, /\nLENGTH:20:75\.3\n/);
    assert.match(texto, /\nHEIGHT:3:8\.5\n/);
    assert.match(texto, /\nMTOW:5000:560000\n/);
    assert.match(texto, /\nCODE:B:F\n/);
    assert.match(texto, /\nPRIORITY:-2\n/);
    assert.match(texto, /\nNOTWTC:L\n/);
    assert.match(texto, /\nNON-SCHENGEN\n/);
    assert.match(texto, /\nHEADING:90:15\n/);
    assert.match(texto, /\nMANUAL\nAREA\n/);
    assert.match(texto, /\nREMARKS:STS\/STATE:VIP\nREMARKS:STS\/HEAD\n/);
    // Primero los stands incompatibles (BLOCKS sin umbral) y después los BLOCKS con umbral.
    assert.match(texto, /\nBLOCKS:618\nBLOCKS:615,616:36\.5:45\nBLOCKS:617:C\n/);
    assert.match(texto, /\nLIMITS:620:36\.5:D\nLIMITS:622:36\.5:C:40:25\.5\n/);

    const re = parsearGRPlugin(texto);
    assert.deepEqual(re.errores, []);
    assert.deepEqual(re.avisos, []);
    assert.equal(re.stands.length, 1);
    const obtenido = re.stands[0];
    assert.ok(obtenido !== undefined);
    if (obtenido === undefined) return;
    // La exportación redondea a milésimas de segundo (±0,0005 s ≈ 0,015 m).
    assert.ok(Math.abs(obtenido.lat - esperado.lat) < 1e-6);
    assert.ok(Math.abs(obtenido.lon - esperado.lon) < 1e-6);
    assert.deepEqual(sinCoordenadas(obtenido), sinCoordenadas(esperado));
  });

  it('omite las líneas con valores por defecto (USE/WTC vacíos, PRIORITY 0, sin límites)', () => {
    const stand: Stand = {
      id: 'id-1',
      icao: 'LEMD',
      designador: '700',
      rampa: '',
      lat: 40.5,
      lon: -3.6,
      salida: 'desconocida',
      maxAcft: '',
      incompatibilidades: [],
      ...valoresGrPluginPorDefecto(),
      origen: 'aip',
    };
    const texto = exportarStandsGRPlugin('LEMD', [stand], undefined, FECHA_FIJA);
    const lineas = texto
      .split('\n')
      .filter((linea) => !linea.startsWith('//') && linea.trim() !== '');
    assert.deepEqual(lineas, ['STAND:LEMD:700:N040.30.00.000:W003.36.00.000:32']);
  });

  it('no exporta stands desactivados en un aeropuerto ni en el archivo conjunto', () => {
    const activo = standBasico('LEMD', '10');
    const inactivo = standBasico('LEMD', '11', { activo: false });
    const texto = exportarStandsGRPlugin('LEMD', [activo, inactivo], undefined, FECHA_FIJA);
    assert.match(texto, /STAND:LEMD:10:/);
    assert.equal(texto.includes('STAND:LEMD:11'), false);
    assert.match(texto, /Aeropuerto: LEMD · 1 stands/);
    assert.deepEqual(lineasDeStandGRPlugin(inactivo), []);

    const conjunto = exportarVariosAeropuertosGRPlugin(
      [{ icao: 'LEMD', stands: [activo, inactivo] }],
      FECHA_FIJA,
    );
    assert.match(conjunto, /STAND:LEMD:10:/);
    assert.equal(conjunto.includes('STAND:LEMD:11'), false);
    assert.match(conjunto, /LEMD \(1\)/);
  });

  it('exporta un stand sin coordenadas sin línea de posición y lo reimporta con aviso', () => {
    const stand = standBasico('LEMD', '701', { lat: Number.NaN, lon: Number.NaN });
    const texto = exportarStandsGRPlugin('LEMD', [stand], undefined, FECHA_FIJA);
    assert.match(texto, /\nSTAND:LEMD:701\n/);
    const re = parsearGRPlugin(texto);
    assert.deepEqual(re.errores, []);
    assert.equal(re.stands.length, 1);
    assert.equal(re.stands[0]?.designador, '701');
    assert.equal(Number.isFinite(re.stands[0]?.lat ?? 0), false);
    assert.equal(re.avisos.some((aviso) => /sin coordenadas/i.test(aviso.mensaje)), true);
  });

  it('formatea números sin ceros sobrantes y coordenadas canónicas', () => {
    assert.equal(formatearNumero(79.8), '79.8');
    assert.equal(formatearNumero(45), '45');
    assert.equal(formatearNumero(0.1 + 0.2), '0.3');
    assert.equal(formatearNumero(26.18), '26.18');
  });

  it('exporta STAND sin lat/lon/radio y con COORD cuando el stand tiene polígono', () => {
    const stand: Stand = {
      id: 'id-1',
      icao: 'LEMD',
      designador: 'AREA1',
      rampa: '',
      lat: 40.494444,
      lon: -3.555556,
      salida: 'desconocida',
      maxAcft: '',
      incompatibilidades: [],
      ...valoresGrPluginPorDefecto(),
      coord: [
        { lat: 40 + 29 / 60, lon: -(3 + 33 / 60) },
        { lat: 40 + 30 / 60, lon: -(3 + 33 / 60) },
        { lat: 40 + 30 / 60, lon: -(3 + 34 / 60) },
      ],
      origen: 'grplugin',
    };
    const texto = exportarStandsGRPlugin('LEMD', [stand], undefined, FECHA_FIJA);
    assert.match(texto, /\nSTAND:LEMD:AREA1\nCOORD:N040\.29\.00\.000:W003\.33\.00\.000\n/);
    assert.equal(texto.includes('STAND:LEMD:AREA1:'), false);
    const re = parsearGRPlugin(texto);
    assert.deepEqual(re.errores, []);
    const leido = re.stands[0];
    assert.equal(leido?.coord.length, 3);
    assert.ok(Math.abs((leido?.lat ?? 0) - stand.lat) < 1e-5);
    assert.ok(Math.abs((leido?.lon ?? 0) - stand.lon) < 1e-5);
    assert.equal(leido?.radio, 0);
  });

  it('incluye GROUP y STANDLIST del aeropuerto', () => {
    const stand: Stand = {
      id: 'id-1',
      icao: 'LEBL',
      designador: '95',
      rampa: '',
      lat: 41.29,
      lon: 2.08,
      salida: 'desconocida',
      maxAcft: '',
      incompatibilidades: [],
      ...valoresGrPluginPorDefecto(),
      origen: 'grplugin',
    };
    const globales: DatosGlobalesGrPlugin = {
      grupos: { BASES: ['LEMD', 'LEMG'] },
      standlists: [
        { icao: 'LEBL', callsigns: ['EJU'], puntos: 10000, stands: ['95', '96'] },
        { icao: 'LEMD', callsigns: ['IBE'], puntos: 10000, stands: ['1'] },
      ],
    };
    const texto = exportarStandsGRPlugin('LEBL', [stand], globales, FECHA_FIJA);
    assert.match(texto, /\nGROUP:BASES:LEMD:LEMG\n/);
    assert.match(texto, /\nSTANDLIST:LEBL:EJU:10000:95,96\n/);
    assert.equal(texto.includes('STANDLIST:LEMD'), false);
    const re = parsearGRPlugin(texto);
    assert.deepEqual(re.errores, []);
    assert.deepEqual(re.grupos, { BASES: ['LEMD', 'LEMG'] });
    assert.deepEqual(re.standlists, [
      { icao: 'LEBL', callsigns: ['EJU'], puntos: 10000, stands: ['95', '96'] },
    ]);
  });

  it('no exporta dos stands con el mismo designador (aunque tengan rampas distintas)', () => {
    const uno = standBasico('LEZL', '1', { rampa: 'R-1' });
    const dos = standBasico('LEZL', '1', { rampa: 'R-4' });
    assert.throws(
      () => exportarStandsGRPlugin('LEZL', [uno, dos], undefined, FECHA_FIJA),
      /designador 1 está repetido.*R-1.*R-4.*mismo designador/,
    );
    // Un duplicado desactivado no se exporta y no bloquea.
    const texto = exportarStandsGRPlugin(
      'LEZL',
      [uno, { ...dos, activo: false }],
      undefined,
      FECHA_FIJA,
    );
    assert.equal((texto.match(/\nSTAND:LEZL:1:/g) ?? []).length, 1);
    // La exportación conjunta aplica la misma regla.
    assert.throws(
      () =>
        exportarVariosAeropuertosGRPlugin(
          [
            { icao: 'LEZL', stands: [uno, dos] },
            { icao: 'LEMD', stands: [standBasico('LEMD', '1')] },
          ],
          FECHA_FIJA,
        ),
      /No se puede exportar LEZL: el designador 1 está repetido/,
    );
  });

  it('lanza un error explícito si no se puede representar un rango o un BLOCKS', () => {
    const base: Stand = {
      id: 'id-1',
      icao: 'LEMD',
      designador: '1',
      rampa: '',
      lat: 40.5,
      lon: -3.6,
      salida: 'desconocida',
      maxAcft: '',
      incompatibilidades: [],
      ...valoresGrPluginPorDefecto(),
      origen: 'aip',
    };
    assert.throws(
      () => exportarStandsGRPlugin('LEMD', [{ ...base, wingspanMin: 15 }]),
      /WINGSPAN tiene mínimo sin máximo/,
    );
    assert.throws(
      () => exportarStandsGRPlugin('LEMD', [{ ...base, codeMin: 'C' }]),
      /CODE tiene mínimo sin máximo/,
    );
    assert.throws(
      () =>
        exportarStandsGRPlugin('LEMD', [
          { ...base, blocks: [{ stands: ['2'], wingspan: '', length: 40 }] },
        ]),
      /BLOCKS con longitud pero sin envergadura/,
    );
    assert.throws(
      () =>
        exportarStandsGRPlugin('LEMD', [
          { ...base, blocks: [{ stands: ['2'], wingspan: '', length: null }] },
        ]),
      /BLOCKS con umbral sin envergadura o código/,
    );
    assert.throws(
      () => exportarStandsGRPlugin('LEMD', [{ ...base, incompatibilidades: ['2,3'] }]),
      /designador de incompatibilidad no válido/,
    );
    assert.throws(
      () => exportarStandsGRPlugin('LEBA', [{ ...base, icao: 'LEMD' }]),
      /no pertenece a LEBA/,
    );
  });

  it('hace round-trip de los stands reales de LEBL (LECB) con sus STANDLIST', () => {
    const ruta = path.resolve(__dirname, '../../GRPlugin/LECB/GRpluginStands.txt');
    const original = parsearGRPlugin(readFileSync(ruta, 'utf8'));
    const lebl = original.stands.filter((stand) => stand.icao === 'LEBL');
    assert.equal(lebl.length, 245);
    const globales: DatosGlobalesGrPlugin = {
      grupos: original.grupos,
      standlists: original.standlists.filter((linea) => linea.icao === 'LEBL'),
    };
    const exportado = exportarStandsGRPlugin('LEBL', lebl.map(aStand), globales, FECHA_FIJA);
    assert.match(exportado, /\nSTANDLIST:LEBL:TOM:10000:118,119,120,121,121A,122,124,124A,125,126,126A,127,128,128A,129\n/);
    const re = parsearGRPlugin(exportado);
    assert.deepEqual(re.errores, []);
    assert.deepEqual(re.avisos, []);
    assert.equal(re.stands.length, lebl.length);
    assert.deepEqual(re.standlists, globales.standlists);
    for (let indice = 0; indice < lebl.length; indice += 1) {
      const esperado = lebl[indice];
      const obtenido = re.stands[indice];
      assert.ok(esperado !== undefined && obtenido !== undefined);
      if (esperado === undefined || obtenido === undefined) continue;
      assert.ok(Math.abs(obtenido.lat - esperado.lat) < 1e-6, `lat ${esperado.designador}`);
      assert.ok(Math.abs(obtenido.lon - esperado.lon) < 1e-6, `lon ${esperado.designador}`);
      assert.deepEqual(sinCoordenadas(obtenido), sinCoordenadas(esperado), esperado.designador);
    }
  });

  it('hace round-trip de los stands reales de LEMD (LECM)', () => {
    const ruta = path.resolve(__dirname, '../../GRPlugin/LECM/GRpluginStands.txt');
    const original = parsearGRPlugin(readFileSync(ruta, 'utf8'));
    const lemd = original.stands.filter((stand) => stand.icao === 'LEMD');
    assert.equal(lemd.length, 410);
    const exportado = exportarStandsGRPlugin('LEMD', lemd.map(aStand), undefined, FECHA_FIJA);
    const re = parsearGRPlugin(exportado);
    assert.deepEqual(re.errores, []);
    assert.deepEqual(re.avisos, []);
    assert.equal(re.stands.length, lemd.length);
    for (let indice = 0; indice < lemd.length; indice += 1) {
      const esperado = lemd[indice];
      const obtenido = re.stands[indice];
      assert.ok(esperado !== undefined && obtenido !== undefined);
      if (esperado === undefined || obtenido === undefined) continue;
      // LECM usa milésimas de segundo: se conservan al exportar.
      assert.ok(Math.abs(obtenido.lat - esperado.lat) < 1e-5, `lat ${esperado.designador}`);
      assert.ok(Math.abs(obtenido.lon - esperado.lon) < 1e-5, `lon ${esperado.designador}`);
      assert.deepEqual(sinCoordenadas(obtenido), sinCoordenadas(esperado), esperado.designador);
    }
    const pe10 = re.stands.find((stand) => stand.icao === 'LEMD' && stand.designador === 'PE-10');
    assert.deepEqual(pe10?.incompatibilidades, ['PE-15']);
  });
});

describe('exportarVariosAeropuertosGRPlugin', () => {
  it('junta varios aeropuertos en un único fichero con sus stands, GROUP y STANDLIST', () => {
    const lemd = standBasico('LEMD', '1');
    const lepa = standBasico('LEPA', 'A1', { use: 'C' });
    const globalesLemd: DatosGlobalesGrPlugin = {
      grupos: { BASES: ['LEMD', 'LEMG'], VIP: ['LEMD'] },
      standlists: [
        { icao: 'LEMD', callsigns: ['IBE'], puntos: 10000, stands: ['1'] },
        { icao: 'LEPA', callsigns: ['NO'], puntos: 5000, stands: ['X'] },
      ],
    };
    const globalesLepa: DatosGlobalesGrPlugin = {
      grupos: { BASES: ['LEMD', 'LEPA'], OTRO: ['LEPA'] },
      standlists: [{ icao: 'LEPA', callsigns: ['RYR'], puntos: 5000, stands: ['A1'] }],
    };
    const texto = exportarVariosAeropuertosGRPlugin(
      [
        { icao: 'LEMD', stands: [lemd], globales: globalesLemd },
        { icao: 'LEPA', stands: [lepa], globales: globalesLepa },
      ],
      FECHA_FIJA,
    );
    assert.match(
      texto,
      /^\/\/ Generado por StandDeck\n\/\/ Aeropuertos: LEMD \(1\), LEPA \(1\) · 2 aeropuertos · 2 stands · 2026-01-02T03:04:05\.000Z\n/,
    );
    // GROUP unidos por nombre y sin ítems duplicados.
    assert.match(texto, /\nGROUP:BASES:LEMD:LEMG:LEPA\nGROUP:VIP:LEMD\nGROUP:OTRO:LEPA\n/);
    // Los stands y las STANDLIST de cada aeropuerto van juntos y en orden.
    assert.ok(texto.indexOf('STAND:LEMD:1') < texto.indexOf('STANDLIST:LEMD:IBE'));
    assert.ok(texto.indexOf('STANDLIST:LEMD:IBE') < texto.indexOf('STAND:LEPA:A1'));
    assert.ok(texto.indexOf('STAND:LEPA:A1') < texto.indexOf('STANDLIST:LEPA:RYR'));
    assert.equal(texto.includes('STANDLIST:LEPA:NO'), false);

    const re = parsearGRPlugin(texto);
    assert.deepEqual(re.errores, []);
    assert.deepEqual(re.avisos, []);
    assert.deepEqual(re.stands.map((stand) => `${stand.icao}:${stand.designador}`), ['LEMD:1', 'LEPA:A1']);
    assert.deepEqual(re.standlists, [
      { icao: 'LEMD', callsigns: ['IBE'], puntos: 10000, stands: ['1'] },
      { icao: 'LEPA', callsigns: ['RYR'], puntos: 5000, stands: ['A1'] },
    ]);
    assert.deepEqual(re.grupos, { BASES: ['LEMD', 'LEMG', 'LEPA'], VIP: ['LEMD'], OTRO: ['LEPA'] });
  });

  it('rechaza listas vacías, aeropuertos repetidos y stands de otro aeropuerto', () => {
    const lemd = standBasico('LEMD', '1');
    assert.throws(() => exportarVariosAeropuertosGRPlugin([]), /No hay aeropuertos que exportar/);
    assert.throws(
      () =>
        exportarVariosAeropuertosGRPlugin([
          { icao: 'LEMD', stands: [lemd] },
          { icao: 'lemd', stands: [lemd] },
        ]),
      /repetido/,
    );
    assert.throws(
      () => exportarVariosAeropuertosGRPlugin([{ icao: 'LEPA', stands: [lemd] }]),
      /no pertenece a LEPA/,
    );
  });
});
