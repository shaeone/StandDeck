import assert from 'node:assert/strict';
import test from 'node:test';
import { parsearCoordenadaFlexible } from './coords';
import {
  PUNTOS_CIRCULO,
  RADIO_TIERRA_METROS,
  generarPuntosCirculo,
  textoPuntosCirculoGRPlugin,
} from './circulo';

const CENTRO = { lat: 40.493925, lon: -3.563844 };

function distanciaMetros(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_METROS * Math.asin(Math.sqrt(h));
}

test('generarPuntosCirculo: 24 puntos a la distancia del radio, repartidos cada 15°', () => {
  const radio = 26;
  const puntos = generarPuntosCirculo(CENTRO, radio);
  assert.equal(puntos.length, PUNTOS_CIRCULO);
  assert.equal(puntos.length, 24);
  for (const punto of puntos) {
    assert.ok(Math.abs(distanciaMetros(CENTRO, punto) - radio) < 1e-6);
  }
  // El primero queda al norte y el séptimo (90°) al este.
  const norte = puntos[0]!;
  assert.ok(norte.lat > CENTRO.lat);
  assert.ok(Math.abs(norte.lon - CENTRO.lon) < 1e-9);
  const este = puntos[6]!;
  assert.ok(este.lon > CENTRO.lon);
  assert.ok(Math.abs(este.lat - CENTRO.lat) < 1e-9);
  const sur = puntos[12]!;
  assert.ok(sur.lat < CENTRO.lat);
  // Un radio mayor da un círculo proporcionalmente mayor.
  const grande = generarPuntosCirculo(CENTRO, 54);
  for (const punto of grande) {
    assert.ok(Math.abs(distanciaMetros(CENTRO, punto) - 54) < 1e-6);
  }
});

test('generarPuntosCirculo: valida centro, radio y cantidad de puntos', () => {
  assert.throws(() => generarPuntosCirculo({ lat: 95, lon: 0 }, 10), /centro/);
  assert.throws(() => generarPuntosCirculo({ lat: 0, lon: 200 }, 10), /centro/);
  assert.throws(() => generarPuntosCirculo({ lat: Number.NaN, lon: 0 }, 10), /centro/);
  assert.throws(() => generarPuntosCirculo(CENTRO, 0), /radio/);
  assert.throws(() => generarPuntosCirculo(CENTRO, -5), /radio/);
  assert.throws(() => generarPuntosCirculo(CENTRO, Number.NaN), /radio/);
  assert.throws(() => generarPuntosCirculo(CENTRO, 10, 2), /3 puntos/);
  assert.throws(() => generarPuntosCirculo(CENTRO, 10, 3.5), /3 puntos/);
});

test('textoPuntosCirculoGRPlugin: 24 líneas en formato COORD, cada punto en el círculo', () => {
  const texto = textoPuntosCirculoGRPlugin(CENTRO, 54);
  const lineas = texto.split('\n');
  assert.equal(lineas.length, 24);
  for (const linea of lineas) {
    assert.match(linea, /^[NS]\d{3}\.\d{2}\.\d{2}\.\d{3} [EW]\d{3}\.\d{2}\.\d{2}\.\d{3}$/);
    const punto = parsearCoordenadaFlexible(linea);
    assert.ok(punto !== null);
    // El redondeo a milésimas de segundo del formato GRPlugin deja < 0,05 m de error.
    assert.ok(Math.abs(distanciaMetros(CENTRO, punto) - 54) < 0.05);
  }
});
