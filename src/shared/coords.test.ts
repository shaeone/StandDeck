// Tests de conversión de coordenadas AIP ↔ GRPlugin ↔ decimal.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatearCoordenadaDMS,
  formatearCoordenadaGRPlugin,
  parsearCoordenadaDMS,
  parsearCoordenadaGRPlugin,
} from './coords';

const CERCA = (actual: number, esperado: number, tolerancia = 1e-6): void => {
  assert.ok(
    Math.abs(actual - esperado) <= tolerancia,
    `Se esperaba ${esperado} ± ${tolerancia} y se obtuvo ${actual}`,
  );
};

describe('parsearCoordenadaDMS', () => {
  it('parsea el formato AIP con grados partidos: 4*1*17:17.41"N 002*04*45.93"E', () => {
    const resultado = parsearCoordenadaDMS('4*1*17:17.41"N 002*04*45.93"E');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 41.288169);
    CERCA(resultado?.lon ?? Number.NaN, 2.079425);
  });

  it('parsea el formato AIP con separadores: 40*28*19.15"N 003*33*38.87"W', () => {
    const resultado = parsearCoordenadaDMS('40*28*19.15"N 003*33*38.87"W');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 40.471986);
    CERCA(resultado?.lon ?? Number.NaN, -3.560797);
  });

  it('parsea el formato compacto de ENAIRE: 393253.57N 0024323.17E', () => {
    const resultado = parsearCoordenadaDMS('393253.57N 0024323.17E');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 39 + 32 / 60 + 53.57 / 3600);
    CERCA(resultado?.lon ?? Number.NaN, 2 + 43 / 60 + 23.17 / 3600);
  });

  it('normaliza comillas tipográficas, espacios y CRLF', () => {
    const resultado = parsearCoordenadaDMS('  40*28*19.15\u201dN\r\n  003*33*38.87\u2033W  ');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 40.471986);
    CERCA(resultado?.lon ?? Number.NaN, -3.560797);
  });

  it('devuelve null con entradas inválidas', () => {
    const invalidas = [
      '',
      'hola',
      '41°17\'17.41"N',
      '95*00*00.00"N 000*00*00.00"E',
      '40*60*00.00"N 003*00*00.00"W',
      '40*28*60.00"N 003*00*00.00"W',
      'N040.29.38.13',
      '40*28*19.15"N 190*00*00.00"E',
      '40*28*19.15"X 003*33*38.87"W',
      '002*04*45.93"E 4*1*17:17.41"N',
      '393253.57X 0024323.17E',
    ];
    for (const entrada of invalidas) {
      assert.equal(parsearCoordenadaDMS(entrada), null, `Debía ser inválida: ${JSON.stringify(entrada)}`);
    }
  });
});

describe('parsearCoordenadaGRPlugin', () => {
  it('N040.29.38.13 → 40.493925', () => {
    const resultado = parsearCoordenadaGRPlugin('N040.29.38.13');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 40.493925, 1e-9);
  });

  it('W003.33.49.84 → -3.563844', () => {
    const resultado = parsearCoordenadaGRPlugin('W003.33.49.84');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lon ?? Number.NaN, -3.563844, 1e-6);
  });

  it('parsea el par de coordenadas del bloque GRPlugin', () => {
    const resultado = parsearCoordenadaGRPlugin('N040.29.38.13:W003.33.49.84');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 40.493925, 1e-9);
    CERCA(resultado?.lon ?? Number.NaN, -3.563844, 1e-6);
  });

  it('admite milésimas de segundo', () => {
    const resultado = parsearCoordenadaGRPlugin('N036.44.36.590 W006.04.00.740');
    assert.notEqual(resultado, null);
    CERCA(resultado?.lat ?? Number.NaN, 36 + 44 / 60 + 36.59 / 3600, 1e-9);
    CERCA(resultado?.lon ?? Number.NaN, -(6 + 4 / 60 + 0.74 / 3600), 1e-9);
  });

  it('devuelve null con entradas inválidas', () => {
    const invalidas = [
      '',
      'N40.29.38.13',
      'N040.60.38.13',
      'N040.29.60.13',
      'X040.29.38.13',
      'N091.00.00.00 W003.00.00.00',
      'N040.29.38.13 N003.33.49.84',
      'W003.33.49.84 N040.29.38.13',
      '4*1*17:17.41"N 002*04*45.93"E',
    ];
    for (const entrada of invalidas) {
      assert.equal(parsearCoordenadaGRPlugin(entrada), null, `Debía ser inválida: ${JSON.stringify(entrada)}`);
    }
  });
});

describe('formatearCoordenadaDMS', () => {
  it('genera el formato canónico del AIP', () => {
    assert.equal(formatearCoordenadaDMS(41.288169, 2.079425), '41*17*17.41"N 002*04*45.93"E');
    assert.equal(formatearCoordenadaDMS(40.471986, -3.560797), '40*28*19.15"N 003*33*38.87"W');
  });

  it('round-trip DMS → decimal → DMS con error menor de 0,001"', () => {
    const originales = ['4*1*17:17.41"N 002*04*45.93"E', '40*28*19.15"N 003*33*38.87"W'];
    for (const original of originales) {
      const decimal = parsearCoordenadaDMS(original);
      assert.notEqual(decimal, null);
      if (decimal === null) continue;
      const reformateada = formatearCoordenadaDMS(decimal.lat, decimal.lon);
      const deNuevo = parsearCoordenadaDMS(reformateada);
      assert.notEqual(deNuevo, null);
      if (deNuevo === null) continue;
      const errorLat = Math.abs(deNuevo.lat - decimal.lat) * 3600;
      const errorLon = Math.abs(deNuevo.lon - decimal.lon) * 3600;
      assert.ok(errorLat < 0.001, `Error de latitud ${errorLat}" en ${reformateada}`);
      assert.ok(errorLon < 0.001, `Error de longitud ${errorLon}" en ${reformateada}`);
    }
  });

  it('acumula el acarreo al redondear a 60 segundos', () => {
    assert.equal(formatearCoordenadaDMS(40.999999, -0.999999), '41*00*00.00"N 001*00*00.00"W');
  });
});

describe('formatearCoordenadaGRPlugin', () => {
  it('genera el formato GRPlugin DD.MM.SS.sss con 3 decimales en los segundos', () => {
    assert.deepEqual(formatearCoordenadaGRPlugin(40.493925, -3.563844), {
      lat: 'N040.29.38.130',
      lon: 'W003.33.49.838',
    });
    assert.deepEqual(formatearCoordenadaGRPlugin(-33.8688, 151.2093), {
      lat: 'S033.52.07.680',
      lon: 'E151.12.33.480',
    });
  });

  it('convierte los segundos decimales del AIP a milésimas en GRPlugin', () => {
    // 402738.99N 0033400.45W equivale a N040.27.38.990 W003.34.00.450.
    const decimal = parsearCoordenadaDMS('402738.99N 0033400.45W');
    assert.notEqual(decimal, null);
    if (decimal === null) return;
    assert.deepEqual(formatearCoordenadaGRPlugin(decimal.lat, decimal.lon), {
      lat: 'N040.27.38.990',
      lon: 'W003.34.00.450',
    });
    // Las centésimas del GRPlugin antiguo se completan con un cero.
    const antiguo = parsearCoordenadaGRPlugin('N040.27.38.99 W003.34.00.45');
    assert.notEqual(antiguo, null);
    if (antiguo === null) return;
    assert.deepEqual(formatearCoordenadaGRPlugin(antiguo.lat, antiguo.lon), {
      lat: 'N040.27.38.990',
      lon: 'W003.34.00.450',
    });
  });

  it('round-trip GRPlugin → decimal → GRPlugin exacto', () => {
    const original = { lat: 'N040.29.38.130', lon: 'W003.33.49.840' };
    const decimal = parsearCoordenadaGRPlugin(`${original.lat} ${original.lon}`);
    assert.notEqual(decimal, null);
    if (decimal === null) return;
    const reformateada = formatearCoordenadaGRPlugin(decimal.lat, decimal.lon);
    assert.deepEqual(reformateada, original);
    const deNuevo = parsearCoordenadaGRPlugin(`${reformateada.lat} ${reformateada.lon}`);
    assert.notEqual(deNuevo, null);
    CERCA(deNuevo?.lat ?? Number.NaN, decimal.lat, 1e-9);
    CERCA(deNuevo?.lon ?? Number.NaN, decimal.lon, 1e-9);
  });
});
