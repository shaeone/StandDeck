// Tests de la unión de resultados del parser de varios documentos del AIP.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StandAIP } from './types';
import { combinarResultadosAip } from './combinar-aip';

function stand(designador: string, rampa: string, lat: number): StandAIP {
  return {
    icao: 'LEMD',
    designador,
    rampa,
    lat,
    lon: -3.56,
    salida: 'autonoma',
    maxAcft: '',
    incompatibilidades: [],
  };
}

describe('combinarResultadosAip', () => {
  it('une los stands de dos documentos en orden y suma sus avisos', () => {
    const resultado = combinarResultadosAip([
      {
        nombre: 'pdc-1.pdf',
        stands: [stand('7', 'R-1', 40.48), stand('50', 'R-5', 40.47)],
        avisos: [],
      },
      {
        nombre: 'pdc-2.pdf',
        stands: [stand('300', 'R-12', 40.49), stand('526', 'R-12', 40.5)],
        avisos: [{ mensaje: 'Aviso de la PDC 2' }],
      },
    ]);

    assert.deepEqual(
      resultado.stands.map((s) => s.designador),
      ['7', '50', '300', '526'],
    );
    assert.equal(resultado.stands.length, 4);
    assert.equal(resultado.avisos.length, 1);
    // Con varios documentos, el aviso indica de qué archivo viene.
    assert.equal(resultado.avisos[0]?.mensaje, '[pdc-2.pdf] Aviso de la PDC 2');
  });

  it('conserva el primer stand si un designador se repite entre documentos', () => {
    const resultado = combinarResultadosAip([
      {
        nombre: 'pdc-1.pdf',
        stands: [stand('50', 'R-5', 40.47), stand('51', 'R-5', 40.47)],
        avisos: [],
      },
      {
        nombre: 'pdc-2.pdf',
        stands: [stand('50', 'R-5', 0)],
        avisos: [],
      },
    ]);

    assert.deepEqual(
      resultado.stands.map((s) => s.designador),
      ['50', '51'],
    );
    assert.equal(resultado.stands[0]?.rampa, 'R-5');
    assert.equal(resultado.avisos.length, 1);
    assert.match(
      resultado.avisos[0]?.mensaje ?? '',
      /duplicado "50" \(rampa R-5\) en pdc-2\.pdf.*pdc-1\.pdf/i,
    );
  });

  it('conserva el mismo designador si viene en rampas distintas', () => {
    const resultado = combinarResultadosAip([
      {
        nombre: 'pdc-1.pdf',
        stands: [stand('1', 'R-1', 40.47), stand('1', 'R-4', 40.48)],
        avisos: [],
      },
      {
        nombre: 'pdc-2.pdf',
        stands: [stand('1', 'R-1', 40.47)],
        avisos: [],
      },
    ]);
    assert.deepEqual(
      resultado.stands.map((s) => [s.designador, s.rampa]),
      [['1', 'R-1'], ['1', 'R-4']],
    );
    assert.equal(resultado.avisos.length, 1);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /duplicado "1" \(rampa R-1\) en pdc-2\.pdf/);
  });

  it('une las incompatibilidades no descifrables de todos los documentos', () => {
    const resultado = combinarResultadosAip([
      {
        nombre: 'pdc-1.html',
        stands: [stand('5', 'R-1', 40.48)],
        avisos: [],
        noDescifrables: [{ designador: '5', texto: 'entrada si PRKG 4 está ocupado' }],
      },
      {
        nombre: 'pdc-2.html',
        stands: [stand('574', 'R-2', 40.49)],
        avisos: [],
        noDescifrables: [{ designador: '574', texto: 'y si hay un B762' }],
      },
    ]);
    assert.deepEqual(resultado.noDescifrables, [
      { designador: '5', texto: 'entrada si PRKG 4 está ocupado' },
      { designador: '574', texto: 'y si hay un B762' },
    ]);
  });

  it('no modifica los stands de entrada y no marca los avisos si hay un solo documento', () => {
    const original = stand('7', 'R-1', 40.48);
    const resultado = combinarResultadosAip([
      { nombre: 'unico.pdf', stands: [original], avisos: [{ mensaje: 'Aviso' }] },
    ]);

    assert.notEqual(resultado.stands[0], original);
    resultado.stands[0]!.rampa = 'CAMBIADA';
    assert.equal(original.rampa, 'R-1');
    assert.equal(resultado.avisos[0]?.mensaje, 'Aviso');
  });
});
