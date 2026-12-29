import assert from 'node:assert/strict';
import test from 'node:test';
import { coincideConsulta, coincidePatron, listaCoincide } from './busqueda';

test('sin comodines busca el texto en cualquier posición, sin distinguir mayúsculas', () => {
  assert.equal(coincidePatron('T12', 't'), true);
  assert.equal(coincidePatron('12T', 'T'), true);
  assert.equal(coincidePatron('1T2', 't'), true);
  assert.equal(coincidePatron('123', 'T'), false);
  assert.equal(coincidePatron('A10', '  a1 '), true);
  assert.equal(coincidePatron('A10', ''), true);
});

test('* al principio muestra los designadores terminados en el texto', () => {
  assert.equal(coincidePatron('A', '*A'), true);
  assert.equal(coincidePatron('12A', '*A'), true);
  assert.equal(coincidePatron('31A', '*a'), true);
  assert.equal(coincidePatron('A12', '*A'), false);
  assert.equal(coincidePatron('312', '*A'), false);
});

test('* al final muestra los que empiezan por el texto y cada * extra exige un carácter más', () => {
  assert.equal(coincidePatron('3', '3*'), true);
  assert.equal(coincidePatron('31', '3*'), true);
  assert.equal(coincidePatron('312', '3*'), true);
  assert.equal(coincidePatron('A3', '3*'), false);
  assert.equal(coincidePatron('3', '3**'), false);
  assert.equal(coincidePatron('31', '3**'), false);
  assert.equal(coincidePatron('312', '3**'), true);
  assert.equal(coincidePatron('3124', '3**'), true);
});

test('las comas separan alternativas: basta con que una coincida', () => {
  assert.equal(coincideConsulta('AEA', 'AEA,VLG'), true);
  assert.equal(coincideConsulta('VLG', 'AEA, VLG'), true);
  assert.equal(coincideConsulta('RYR', 'AEA,VLG'), false);
  assert.equal(coincideConsulta('A10', 'B*,*0'), true);
  assert.equal(coincideConsulta('cualquiera', ' , '), true);
});

test('en listas (CALLSIGN, NOTADEP) coincide cualquier elemento con cualquier alternativa', () => {
  const callsigns = ['IBE', 'AEA', 'VLG'];
  assert.equal(listaCoincide(callsigns, 'AEA,VLG'), true);
  assert.equal(listaCoincide(callsigns, 'AE*'), true);
  assert.equal(listaCoincide(callsigns, '*G'), true);
  assert.equal(listaCoincide(callsigns, 'RYR'), false);
  assert.equal(listaCoincide([], ''), true);
  assert.equal(listaCoincide([], 'IBE'), false);
});
