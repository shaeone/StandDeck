// Tests de las listas de designadores incompatibles separadas por comas o guiones.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizarListaDesignadores,
  partirListaDesignadores,
  separarTokenDesignadores,
} from './designadores';

describe('designadores incompatibles', () => {
  it('separa por comas y guiones: "50-52" son dos stands independientes (50 y 52)', () => {
    assert.deepEqual(partirListaDesignadores('50-52'), ['50', '52']);
    assert.deepEqual(partirListaDesignadores('50, 52'), ['50', '52']);
    assert.deepEqual(partirListaDesignadores('50,52-53'), ['50', '52', '53']);
    assert.deepEqual(partirListaDesignadores('T12-T13'), ['T12', 'T13']);
    assert.deepEqual(partirListaDesignadores(' 50 - 52 '), ['50', '52']);
    assert.deepEqual(partirListaDesignadores('50–52'), ['50', '52']);
    assert.deepEqual(partirListaDesignadores('50, 50-52'), ['50', '52']);
    assert.deepEqual(partirListaDesignadores(''), []);
  });

  it('conserva los designadores del aeropuerto que llevan guion (p. ej. PE-15)', () => {
    const conocidos = new Set(['PE-10', 'PE-15']);
    assert.deepEqual(partirListaDesignadores('PE-15', conocidos), ['PE-15']);
    assert.deepEqual(partirListaDesignadores('PE-10, PE-15', conocidos), ['PE-10', 'PE-15']);
    assert.deepEqual(partirListaDesignadores('50-52, PE-15', conocidos), ['50', '52', 'PE-15']);
    assert.deepEqual(normalizarListaDesignadores(['10-12', 'PE-15'], conocidos), [
      '10',
      '12',
      'PE-15',
    ]);
    assert.deepEqual(separarTokenDesignadores('PE-10', conocidos), ['PE-10']);
    assert.deepEqual(separarTokenDesignadores('10-12', conocidos), ['10', '12']);
  });
});
