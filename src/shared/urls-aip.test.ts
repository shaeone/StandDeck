// Tests de las utilidades de carga del AIP desde URL.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { esUrlAipValida, separarUrlsAip } from './urls-aip';

describe('separarUrlsAip', () => {
  it('separa varias URL por líneas o espacios, quita vacías y repetidas y conserva el orden', () => {
    const texto = [
      '  https://aip.enaire.es/LE_AD_2_LEMD_PDC_1_en.pdf  ',
      '',
      'https://aip.enaire.es/LE_AD_2_LEMD_PDC_2_en.pdf',
      'https://aip.enaire.es/LE_AD_2_LEMD_PDC_1_en.pdf',
      'http://127.0.0.1:8080/otra.html http://127.0.0.1:8080/tercera.html',
    ].join('\n');
    assert.deepEqual(separarUrlsAip(texto), [
      'https://aip.enaire.es/LE_AD_2_LEMD_PDC_1_en.pdf',
      'https://aip.enaire.es/LE_AD_2_LEMD_PDC_2_en.pdf',
      'http://127.0.0.1:8080/otra.html',
      'http://127.0.0.1:8080/tercera.html',
    ]);
  });

  it('devuelve una lista vacía si no hay texto', () => {
    assert.deepEqual(separarUrlsAip('  \n \t '), []);
  });
});

describe('esUrlAipValida', () => {
  it('acepta http/https y rechaza otros protocolos o texto no válido', () => {
    assert.equal(esUrlAipValida('https://aip.enaire.es/LEMD.pdf'), true);
    assert.equal(esUrlAipValida('http://127.0.0.1:8080/a.html'), true);
    assert.equal(esUrlAipValida('ftp://aip.enaire.es/LEMD.pdf'), false);
    assert.equal(esUrlAipValida('javascript:alert(1)'), false);
    assert.equal(esUrlAipValida('no es una url'), false);
    assert.equal(esUrlAipValida(''), false);
  });
});
