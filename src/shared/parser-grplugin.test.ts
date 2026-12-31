// Tests del parser de ficheros GRpluginStands.txt (guía GRPlugin, apartado 3.6).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parsearGRPlugin } from '../main/parser-grplugin';

const CERCA = (actual: number, esperado: number, tolerancia = 1e-6): void => {
  assert.ok(
    Math.abs(actual - esperado) <= tolerancia,
    `Se esperaba ${esperado} ± ${tolerancia} y se obtuvo ${actual}`,
  );
};

const BLOQUE_COMPLETO = `STAND:LEMD:614:N040.29.38.13:W003.33.49.84:32
HEADING:90:15
MANUAL
AREA
USE:CA
WTC:HJ
NOTWTC:L
SCHENGEN
ATYP:A320,B738*
NOTATYP:A380
ENGINETYPE:JT
NOTENGINETYPE:R
WINGSPAN:15.5:79.8
LENGTH:20:75.3
HEIGHT:3:8.5
MTOW:5000:560000
CODE:B:F
PRIORITY:-1
CALLSIGN:EIN, DAH
NOTCALLSIGN:RYR
ADEP:LE, LEMD
NOTADEP:EG
VIA:ZMR, BARDI
NOTVIA:NOR
REMARKS:STS/STATE:VIP
REMARKS:STS/HEAD
NOTREMARKS:CARGO:TEST
BLOCKS:615,616:36.5:45
BLOCKS:617:C
BLOCKS:618
LIMITS:620,621:36.5:D
LIMITS:622:36.5:C:40:25.5`;

describe('parsearGRPlugin', () => {
  it('parsea un bloque con todas las líneas de la guía 3.6', () => {
    const resultado = parsearGRPlugin(BLOQUE_COMPLETO);
    assert.deepEqual(resultado.errores, []);
    assert.deepEqual(resultado.avisos, []);
    assert.equal(resultado.bloques, 1);
    assert.equal(resultado.stands.length, 1);
    const stand = resultado.stands[0];
    assert.ok(stand !== undefined);
    if (stand === undefined) return;

    assert.equal(stand.icao, 'LEMD');
    assert.equal(stand.designador, '614');
    CERCA(stand.lat, 40.493925, 1e-9);
    CERCA(stand.lon, -3.563844, 1e-6);
    assert.equal(stand.radio, 32);
    assert.deepEqual(stand.heading, { grados: 90, tolerancia: 15 });
    assert.equal(stand.manual, true);
    assert.equal(stand.area, true);
    assert.equal(stand.use, 'AC');
    assert.equal(stand.wtc, 'HJ');
    assert.equal(stand.notWtc, 'L');
    assert.equal(stand.schengen, 'schengen');
    assert.deepEqual(stand.atyp, ['A320', 'B738*']);
    assert.deepEqual(stand.notAtyp, ['A380']);
    assert.equal(stand.engineType, 'JT');
    assert.equal(stand.notEngineType, 'R');
    assert.equal(stand.wingspanMin, 15.5);
    assert.equal(stand.wingspanMax, 79.8);
    assert.equal(stand.lengthMin, 20);
    assert.equal(stand.lengthMax, 75.3);
    assert.equal(stand.heightMin, 3);
    assert.equal(stand.heightMax, 8.5);
    assert.equal(stand.mtowMin, 5000);
    assert.equal(stand.mtowMax, 560000);
    assert.equal(stand.codeMin, 'B');
    assert.equal(stand.codeMax, 'F');
    assert.equal(stand.priority, -1);
    assert.deepEqual(stand.callsign, ['EIN', 'DAH']);
    assert.deepEqual(stand.notCallsign, ['RYR']);
    assert.deepEqual(stand.adep, ['LE', 'LEMD']);
    assert.deepEqual(stand.notAdep, ['EG']);
    assert.deepEqual(stand.via, ['ZMR', 'BARDI']);
    assert.deepEqual(stand.notVia, ['NOR']);
    assert.deepEqual(stand.remarks, [['STS/STATE', 'VIP'], ['STS/HEAD']]);
    assert.deepEqual(stand.notRemarks, [['CARGO', 'TEST']]);
    // BLOCKS sin umbral = stands incompatibles; con umbral = bloqueo condicional.
    assert.deepEqual(stand.incompatibilidades, ['618']);
    assert.deepEqual(stand.blocks, [
      { stands: ['615', '616'], wingspan: '36.5', length: 45 },
      { stands: ['617'], wingspan: 'C', length: null },
    ]);
    assert.deepEqual(stand.limits, [
      { stands: ['620', '621'], wingspan: '36.5', limitado: 'D', length: null, longitudLimitada: null },
      {
        stands: ['622'],
        wingspan: '36.5',
        limitado: 'C',
        length: 40,
        longitudLimitada: 25.5,
      },
    ]);
    assert.deepEqual(stand.coord, []);

    const presentes = resultado.presentes[0] ?? [];
    for (const campo of [
      'radio',
      'heading',
      'manual',
      'area',
      'use',
      'wtc',
      'notWtc',
      'schengen',
      'atyp',
      'notAtyp',
      'engineType',
      'notEngineType',
      'wingspanMin',
      'wingspanMax',
      'lengthMin',
      'lengthMax',
      'heightMin',
      'heightMax',
      'mtowMin',
      'mtowMax',
      'codeMin',
      'codeMax',
      'priority',
      'callsign',
      'notCallsign',
      'adep',
      'notAdep',
      'via',
      'notVia',
      'remarks',
      'notRemarks',
      'blocks',
      'limits',
    ]) {
      assert.ok(presentes.includes(campo as never), `Falta el campo presente ${campo}`);
    }
    assert.equal(presentes.includes('coord'), false);
  });

  it('aplica los valores por defecto de la guía cuando faltan campos', () => {
    const resultado = parsearGRPlugin('STAND:LEMD:700:N040.29.38.13:W003.33.49.84:18\n');
    const stand = resultado.stands[0];
    assert.ok(stand !== undefined);
    if (stand === undefined) return;
    assert.equal(stand.use, '');
    assert.equal(stand.wtc, '');
    assert.equal(stand.notWtc, '');
    assert.deepEqual(stand.callsign, []);
    assert.equal(stand.schengen, 'cualquiera');
    assert.equal(stand.priority, 0);
    assert.equal(stand.wingspanMin, null);
    assert.equal(stand.wingspanMax, null);
    assert.equal(stand.lengthMax, null);
    assert.equal(stand.heightMax, null);
    assert.equal(stand.mtowMax, null);
    assert.equal(stand.codeMin, '');
    assert.equal(stand.codeMax, '');
    assert.equal(stand.manual, false);
    assert.equal(stand.area, false);
    assert.equal(stand.heading, null);
    assert.deepEqual(stand.incompatibilidades, []);
    assert.deepEqual(stand.blocks, []);
    assert.deepEqual(stand.limits, []);
    assert.deepEqual(stand.coord, []);
    assert.equal(stand.radio, 18);
    assert.deepEqual(resultado.presentes[0], ['radio']);
    assert.equal(resultado.errores.length, 0);
  });

  it('añade un STAND sin coordenadas ni COORD con aviso', () => {
    const texto = [
      'STAND:LEMD:614',
      'USE:H',
      '',
      'STAND:LEMD:615:N040.30.00.00:W003.34.00.00:40',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.deepEqual(resultado.errores, []);
    assert.equal(resultado.stands.length, 2);
    const sinCoords = resultado.stands[0];
    assert.equal(sinCoords?.designador, '614');
    assert.equal(Number.isFinite(sinCoords?.lat ?? 0), false);
    assert.equal(Number.isFinite(sinCoords?.lon ?? 0), false);
    assert.equal(sinCoords?.use, 'H');
    assert.equal(resultado.avisos.length, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /sin coordenadas/i);
    assert.equal(resultado.avisos[0]?.icao, 'LEMD');
  });

  it('parsea 2 stands separados por línea en blanco y sin ella', () => {
    const texto = [
      'STAND:LEMD:615:N040.30.00.00:W003.34.00.00:40',
      'USE:H',
      '',
      'STAND:LEMD:616:N040.30.00.10:W003.34.00.10:20',
      'NON-SCHENGEN',
      'STAND:LEMD:617:N040.30.00.20:W003.34.00.20:20',
      'SCHENGEN',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.stands.length, 3);
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.stands[0]?.radio, 40);
    assert.equal(resultado.stands[0]?.use, 'H');
    assert.equal(resultado.stands[1]?.schengen, 'non-schengen');
    assert.equal(resultado.stands[2]?.schengen, 'schengen');
    assert.deepEqual(resultado.presentes[0], ['radio', 'use']);
  });

  it('devuelve un stand parcial y errores con número de línea ante valores inválidos', () => {
    const texto = [
      'STAND:LEMD:614:N040.29.38.13:W003.33.49.84:32', // 1
      'USE:H', // 2
      'WINGSPAN:abc', // 3
      'PRIORITY:1.5', // 4
      'LENGTH:75.30', // 5
      'PRIORITY:5', // 6
      'USE:Z', // 7
      'CODE:G', // 8
      'HEADING:400', // 9
      'BLOCKS', // 10
      'LIMITS:A:B', // 11
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.stands.length, 1);
    const stand = resultado.stands[0];
    assert.ok(stand !== undefined);
    if (stand === undefined) return;
    assert.equal(stand.use, 'H');
    assert.equal(stand.priority, 0);
    assert.equal(stand.wingspanMax, null);
    assert.equal(stand.lengthMax, 75.3);
    assert.equal(stand.codeMax, '');
    assert.equal(stand.heading, null);
    assert.equal(resultado.errores.length, 8);
    assert.deepEqual(resultado.errores.map((error) => error.linea), [3, 4, 6, 7, 8, 9, 10, 11]);
    assert.ok(resultado.errores.every((error) => error.icao === 'LEMD'));
    assert.match(resultado.errores[0]?.mensaje ?? '', /WINGSPAN/);
    assert.match(resultado.errores[1]?.mensaje ?? '', /PRIORITY/);
    // Los campos con error no cuentan como presentes.
    const presentes = resultado.presentes[0] ?? [];
    assert.equal(presentes.includes('wingspanMax'), false);
    assert.equal(presentes.includes('priority'), false);
    assert.equal(presentes.includes('use'), true);
  });

  it('interpreta WINGSPAN:Min:Max y LENGTH:Min:Max según la guía', () => {
    const texto = [
      'STAND:LEMD:1:N040.29.38.13:W003.33.49.84:32',
      'WINGSPAN:26.18:34.09',
      '',
      'STAND:LEMD:2:N040.29.38.14:W003.33.49.85:32',
      'WINGSPAN:34.1',
      'LENGTH:47.6:50',
      'HEIGHT:8',
      'MTOW:75000',
      '',
      'STAND:LEMD:3:N040.29.38.15:W003.33.49.86:32',
      'WINGSPAN:35:25',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.errores.length, 1);
    assert.equal(resultado.errores[0]?.icao, 'LEMD');
    const [primero, segundo] = resultado.stands;
    assert.ok(primero && segundo);
    assert.equal(primero.wingspanMin, 26.18);
    assert.equal(primero.wingspanMax, 34.09);
    assert.equal(primero.lengthMax, null);
    assert.equal(segundo.wingspanMin, null);
    assert.equal(segundo.wingspanMax, 34.1);
    assert.equal(segundo.lengthMin, 47.6);
    assert.equal(segundo.lengthMax, 50);
    assert.equal(segundo.heightMax, 8);
    assert.equal(segundo.mtowMax, 75000);
  });

  it('tolera WTC con letras desconocidas (ficheros reales) con un aviso', () => {
    const resultado = parsearGRPlugin(
      'STAND:LEMG:F2:N036.40.52.20:W004.29.24.85:20\nWTC:MHC\nUSE:CT\n',
    );
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.avisos.length, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /WTC.*C/);
    assert.equal(resultado.stands[0]?.wtc, 'MHC');
    assert.equal(resultado.stands[0]?.use, 'CT');
  });

  it('ignora líneas no reconocidas con un aviso y número de línea', () => {
    const texto = [
      'STAND:LEMD:614:N040.29.38.13:W003.33.49.84:32',
      'USE:A',
      'FOOBAR:1', // línea 3
      'WTC:HJ',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.stands.length, 1);
    assert.equal(resultado.stands[0]?.wtc, 'HJ');
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.avisos.length, 1);
    assert.equal(resultado.avisos[0]?.linea, 3);
    assert.equal(resultado.avisos[0]?.icao, 'LEMD');
    assert.match(resultado.avisos[0]?.mensaje ?? '', /FOOBAR:1/);
  });

  it('avisa una vez y ignora un bloque sin línea STAND inicial', () => {
    const texto = ['USE:A', 'WTC:HJ', '', 'STAND:LEMD:1:N040.29.38.13:W003.33.49.84:32', 'USE:H'].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.stands.length, 1);
    assert.equal(resultado.stands[0]?.use, 'H');
    assert.equal(resultado.avisos.length, 1);
    assert.equal(resultado.avisos[0]?.linea, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /sin línea STAND/i);
  });

  it('registra error y no añade el stand si la línea STAND no es válida', () => {
    const texto = [
      'STAND:LEMD:614:N040.29.38.13:W003.33.49.84', // falta el radio (1)
      'USE:A',
      '',
      'STAND:LEMD:615:N040.29.38.13:W003.33.49.84:32', // 4
      'USE:H',
      '',
      'STAND:LEMD:616:N040.60.38.13:W003.33.49.84:32', // 7: latitud inválida
      '',
      'STAND:LEMD:617:N040.29.38.13:W003.33.49.84:20´', // 9: comilla tolerada
      'STAND:LEMD:N040.29.38.13:W003.33.49.84:20', // 10: 4 campos
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.bloques, 5);
    assert.deepEqual(
      resultado.stands.map((stand) => stand.designador),
      ['615', '617'],
    );
    assert.equal(resultado.stands[1]?.radio, 20);
    assert.deepEqual(resultado.errores.map((error) => error.linea), [1, 7, 10]);
  });

  it('tolera CRLF, BOM, espacios al final y comentarios // # ; /* */', () => {
    const texto = [
      '\uFEFF// Comentario de cabecera',
      '# Otro comentario',
      ';------------------ comentario con punto y coma',
      '/* comentario',
      '   de varias líneas */',
      'STAND:LEMD:614:N040.29.38.13:W003.33.49.84:32   ',
      'USE:H  // uso de helicópteros',
      '// comentario dentro del bloque (no lo cierra)',
      'WTC:M',
      'CALLSIGN:IBE, AEA ,',
      'NON-SCHENGEN',
      'NOTADEP:LE # solo nacional',
      'PRIORITY:3',
      'WINGSPAN:15.5',
      'LENGTH:14',
      '',
      '# Comentario final',
    ].join('\r\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.avisos.length, 0);
    const stand = resultado.stands[0];
    assert.ok(stand !== undefined);
    if (stand === undefined) return;
    assert.equal(stand.use, 'H');
    assert.equal(stand.wtc, 'M');
    assert.deepEqual(stand.callsign, ['IBE', 'AEA']);
    assert.equal(stand.schengen, 'non-schengen');
    assert.deepEqual(stand.notAdep, ['LE']);
    assert.equal(stand.priority, 3);
    assert.equal(stand.wingspanMax, 15.5);
    assert.equal(stand.lengthMax, 14);
  });

  it('parsea la versión 2 de STAND con COORD y calcula el centro como media', () => {
    const texto = [
      'STAND:LEMD:AREA1',
      'COORD:N040.29.00.00:W003.33.00.00',
      'COORD:N040.30.00.00:W003.33.00.00',
      'COORD:N040.30.00.00:W003.34.00.00',
      'USE:P',
      '',
      'STAND:LEMD:SINCOORD',
      'USE:P',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    // El bloque sin COORD también se añade, con un aviso.
    assert.equal(resultado.stands.length, 2);
    const area = resultado.stands[0];
    assert.ok(area !== undefined);
    if (area === undefined) return;
    assert.equal(area.designador, 'AREA1');
    assert.equal(area.coord.length, 3);
    CERCA(area.lat, 40 + 29.6666667 / 60, 1e-5);
    CERCA(area.lon, -(3 + 33.3333333 / 60), 1e-5);
    assert.equal(area.radio, 0);
    const sinCoord = resultado.stands[1];
    assert.equal(sinCoord?.designador, 'SINCOORD');
    assert.equal(Number.isFinite(sinCoord?.lat ?? 0), false);
    assert.equal(sinCoord?.use, 'P');
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.avisos.length, 1);
    assert.equal(resultado.avisos[0]?.linea, 7);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /sin coordenadas/i);
  });

  it('expande GROUP_ en listas de texto y avisa si el grupo no existe', () => {
    const texto = [
      'GROUP:BASES:LEMD:LEMG:LEBL',
      'GROUP:AEROLINEAS:IBE:AEA',
      'STAND:LEMD:1:N040.29.38.13:W003.33.49.84:32',
      'CALLSIGN:GROUP_AEROLINEAS,VLG',
      'ADEP:GROUP_BASES',
      'REMARKS:GROUP_AEROLINEAS:VIP',
      'NOTVIA:GROUP_NOEXISTE',
      '',
      'STANDLIST:LEMD:GROUP_AEROLINEAS:10000:1,2',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.stands.length, 1);
    const stand = resultado.stands[0];
    assert.deepEqual(stand?.callsign, ['IBE', 'AEA', 'VLG']);
    assert.deepEqual(stand?.adep, ['LEMD', 'LEMG', 'LEBL']);
    assert.deepEqual(stand?.remarks, [['IBE', 'AEA', 'VIP']]);
    assert.deepEqual(stand?.notVia, []);
    assert.equal(resultado.avisos.length, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /GROUP_NOEXISTE/);
    assert.deepEqual(resultado.grupos['BASES'], ['LEMD', 'LEMG', 'LEBL']);
    assert.deepEqual(resultado.standlists, [
      { icao: 'LEMD', callsigns: ['IBE', 'AEA'], puntos: 10000, stands: ['1', '2'] },
    ]);
  });

  it('parsea STANDLIST y rechaza las que no son válidas', () => {
    const texto = [
      'STANDLIST:LEBL:EJU:10000:95,96,100',
      'STANDLIST:LEBL:EJU:5000:91,92',
      'STANDLIST:LEBL:EJU:abc:91',
      'STANDLIST:LEBL:EJU:10000:',
      'STANDLIST:XX:AA:100:1',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.standlists.length, 2);
    assert.equal(resultado.errores.length, 3);
    assert.equal(resultado.standlists[0]?.puntos, 10000);
    assert.deepEqual(resultado.standlists[1]?.stands, ['91', '92']);
  });

  it('une los BLOCKS sin umbral de un mismo stand en incompatibilidades sin duplicados', () => {
    const texto = [
      'STAND:LEMD:1:N040.29.38.13:W003.33.49.84:32',
      'BLOCKS:2,3',
      'BLOCKS:3,4',
      'BLOCKS:5:D:40',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.deepEqual(resultado.errores, []);
    const stand = resultado.stands[0];
    assert.deepEqual(stand?.incompatibilidades, ['2', '3', '4']);
    assert.deepEqual(stand?.blocks, [{ stands: ['5'], wingspan: 'D', length: 40 }]);
  });

  it('separa las incompatibilidades por comas o guiones y conserva designadores con guion', () => {
    const texto = [
      'STAND:LEMD:1:N040.29.38.13:W003.33.49.84:32',
      'BLOCKS:2-3',
      'BLOCKS:4,5-6',
      'BLOCKS:7-8:D',
      '',
      'STAND:LEMD:PE-10:N040.29.58.70:W003.35.11.85:20',
      'BLOCKS:PE-15',
      '',
      'STAND:LEMD:PE-15:N040.29.58.20:W003.35.11.56:20',
      'BLOCKS:PE-10',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.deepEqual(resultado.errores, []);
    const [uno, pe10, pe15] = resultado.stands;
    assert.deepEqual(uno?.incompatibilidades, ['2', '3', '4', '5', '6']);
    assert.deepEqual(uno?.blocks, [{ stands: ['7', '8'], wingspan: 'D', length: null }]);
    assert.deepEqual(pe10?.incompatibilidades, ['PE-15']);
    assert.deepEqual(pe15?.incompatibilidades, ['PE-10']);
  });

  it('COPY hereda los campos del bloque anterior salvo los excluidos por la guía', () => {
    const texto = [
      'STAND:LEMD:1:N040.29.38.13:W003.33.49.84:32',
      'USE:PB',
      'WTC:L',
      'PRIORITY:1',
      'CALLSIGN:IBE',
      'ADEP:LEMD',
      'REMARKS:VIP',
      'SCHENGEN',
      'BLOCKS:2',
      'COPY',
      '',
      'STAND:LEMD:2:N040.29.39.00:W003.33.50.00:25',
      'PRIORITY:-1',
    ].join('\n');
    const resultado = parsearGRPlugin(texto);
    assert.equal(resultado.errores.length, 0);
    assert.equal(resultado.stands.length, 2);
    const primero = resultado.stands[0];
    const copia = resultado.stands[1];
    assert.equal(primero?.use, 'BP'); // letras ordenadas según la guía
    assert.equal(copia?.designador, '2');
    assert.equal(copia?.radio, 25);
    assert.equal(copia?.use, 'BP');
    assert.equal(copia?.wtc, 'L');
    assert.equal(copia?.priority, -1);
    assert.deepEqual(copia?.incompatibilidades, ['2']);
    assert.deepEqual(copia?.blocks, []);
    assert.deepEqual(copia?.callsign, []);
    assert.deepEqual(copia?.adep, []);
    assert.deepEqual(copia?.remarks, []);
    assert.equal(copia?.schengen, 'cualquiera');
    const presentesCopia = resultado.presentes[1] ?? [];
    assert.equal(presentesCopia.includes('priority'), true);
    assert.equal(presentesCopia.includes('callsign'), false);
    assert.equal(presentesCopia.includes('schengen'), false);
  });

  it('parsea los ficheros GRPlugin reales del proyecto sin errores ni líneas desconocidas', () => {
    const rutaLecb = path.resolve(__dirname, '../../GRPlugin/LECB/GRpluginStands.txt');
    const rutaLecm = path.resolve(__dirname, '../../GRPlugin/LECM/GRpluginStands.txt');
    const lecb = parsearGRPlugin(readFileSync(rutaLecb, 'utf8'));
    const lecm = parsearGRPlugin(readFileSync(rutaLecm, 'utf8'));

    assert.deepEqual(lecb.errores, []);
    assert.equal(lecb.stands.length, 896);
    assert.equal(lecb.standlists.length, 89);
    assert.ok(lecb.avisos.every((aviso) => !aviso.mensaje.startsWith('Línea no reconocida')));
    // Único aviso real: un BLOCKS huérfano tras una línea en blanco en LECB.
    assert.equal(lecb.avisos.length, 1);
    assert.match(lecb.avisos[0]?.mensaje ?? '', /sin línea STAND inicial/i);

    assert.deepEqual(lecm.errores, []);
    assert.equal(lecm.stands.length, 1078);
    assert.equal(lecm.bloques, 1078);
    assert.ok(lecm.avisos.every((aviso) => !aviso.mensaje.startsWith('Línea no reconocida')));
    assert.equal(lecm.avisos.length, 2); // WTC:MHC en LEMG
    assert.ok(lecm.stands.every((stand) => Number.isFinite(stand.lat) && Number.isFinite(stand.lon)));

    const leal1a = lecb.stands.find((stand) => stand.icao === 'LEAL' && stand.designador === '1A');
    assert.ok(leal1a !== undefined);
    assert.equal(leal1a.use, 'BC');
    assert.equal(leal1a.radio, 20);
    assert.equal(leal1a.wingspanMin, null);
    assert.equal(leal1a.wingspanMax, 41.1);
    assert.equal(leal1a.lengthMax, 47.3);
    assert.equal(leal1a.priority, -1);
    assert.equal(leal1a.wtc, '');
    assert.deepEqual(leal1a.incompatibilidades, ['E1']);
    assert.deepEqual(leal1a.blocks, []);
    const indiceLeal1a = lecb.stands.findIndex((stand) => stand.icao === 'LEAL' && stand.designador === '1A');
    assert.deepEqual(lecb.presentes[indiceLeal1a], [
      'radio',
      'use',
      'priority',
      'wingspanMin',
      'wingspanMax',
      'lengthMin',
      'lengthMax',
      'blocks',
    ]);

    const lepa306 = lecb.stands.find((stand) => stand.icao === 'LEPA' && stand.designador === '306');
    assert.deepEqual(lepa306?.atyp, ['A124']);
    assert.equal(lepa306?.use, 'BP');
    assert.deepEqual(lepa306?.incompatibilidades, ['301', '302', '303', '307', '307B', '308', '309']);
    assert.deepEqual(lepa306?.blocks, []);
    // En los ficheros reales todos los BLOCKS son sin umbral: son incompatibilidades.
    assert.ok(lecb.stands.every((stand) => stand.blocks.length === 0));
    assert.ok(lecm.stands.every((stand) => stand.blocks.length === 0));
    assert.ok(lecb.stands.some((stand) => stand.incompatibilidades.length > 0));
    assert.ok(lecm.stands.some((stand) => stand.incompatibilidades.length > 0));

    const lemdPe10 = lecm.stands.find((stand) => stand.icao === 'LEMD' && stand.designador === 'PE-10');
    assert.deepEqual(lemdPe10?.remarks, [['STS/STATE'], ['STS/HEAD']]);
    // BLOCKS:PE-15 es el stand PE-15, no los stands PE y 15.
    assert.deepEqual(lemdPe10?.incompatibilidades, ['PE-15']);

    const lemgF2 = lecm.stands.find((stand) => stand.icao === 'LEMG' && stand.designador === 'F2');
    assert.equal(lemgF2?.wtc, 'MHC');

    // Radio con errata de cierre ("20´") en el fichero real de LECM.
    const lemg84 = lecm.stands.find((stand) => stand.icao === 'LEMG' && stand.designador === '84');
    assert.equal(lemg84?.radio, 20);
  });
});
