// Tests de la comprobación de coherencia entre el documento del AIP y el aeropuerto.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  comprobarIcaoDocumento,
  detectarIcaoEnHtml,
  detectarIcaoEnNombre,
  detectarIcaoEnTexto,
} from './coherencia';

const leerFixture = (nombre: string): string =>
  readFileSync(path.resolve(__dirname, '../../tests/fixtures', nombre), 'utf8');

describe('detectarIcaoEnTexto', () => {
  it('encuentra el ICAO en las cabeceras "AD 2-XXXX" del AIP', () => {
    assert.equal(detectarIcaoEnTexto('AD 2-LEMD PDC 1.3'), 'LEMD');
    assert.equal(detectarIcaoEnTexto('ENAIRE AIP AD 2-LEPA-LESJ PDC 1'), 'LEPA');
    assert.equal(detectarIcaoEnTexto('ad 2-lebb pdc 2'), 'LEBB');
    assert.equal(detectarIcaoEnTexto('AD 2 GCRR PDC 1'), 'GCRR');
  });

  it('devuelve null si no hay identificación de aeropuerto', () => {
    assert.equal(detectarIcaoEnTexto('WEF 29-OCT-26'), null);
    assert.equal(detectarIcaoEnTexto('LEPA_LESJ'), null);
    assert.equal(detectarIcaoEnTexto('AD 2-LE'), null);
  });
});

describe('detectarIcaoEnHtml', () => {
  it('lee el aeropuerto del <title> de los HTML reales del AIP', () => {
    assert.equal(detectarIcaoEnHtml(leerFixture('LEPA-pdc-1.html')), 'LEPA');
    assert.equal(detectarIcaoEnHtml(leerFixture('LEBB-pdc-2.html')), 'LEBB');
  });

  it('usa los encabezados si no hay título con el aeropuerto', () => {
    const html = '<html><head><title>Tabla de puestos</title></head><body><h1>AD 2-LEMD PDC 1</h1></body></html>';
    assert.equal(detectarIcaoEnHtml(html), 'LEMD');
    const soloEncabezado = '<h2>Características · AD 2-LEPA-LESJ</h2>';
    assert.equal(detectarIcaoEnHtml(soloEncabezado), 'LEPA');
  });

  it('devuelve null si el HTML no identifica al aeropuerto', () => {
    assert.equal(detectarIcaoEnHtml(leerFixture('aip-ejemplo.html')), null);
    assert.equal(detectarIcaoEnHtml('<table></table>'), null);
  });
});

describe('detectarIcaoEnNombre', () => {
  it('lee "AD_2_XXXX" en nombres de fichero y URLs del AIP', () => {
    assert.equal(detectarIcaoEnNombre('LE_AD_2_LEMD_PDC_1_en.pdf'), 'LEMD');
    assert.equal(
      detectarIcaoEnNombre('https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEPA_LESJ/LE_AD_2_LEPA_LESJ_PDC_1_es.html'),
      'LEPA',
    );
    assert.equal(
      detectarIcaoEnNombre('URL https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEBB/LE_AD_2_LEBB_PDC_2_es.html'),
      'LEBB',
    );
    assert.equal(detectarIcaoEnNombre('LEMD-pdc-1.pdf'), null);
    assert.equal(detectarIcaoEnNombre('GRpluginStands.txt'), null);
  });
});

describe('comprobarIcaoDocumento', () => {
  it('no hace nada si el documento coincide o no se pudo identificar', () => {
    assert.doesNotThrow(() => comprobarIcaoDocumento('LEPA', 'LEPA'));
    assert.doesNotThrow(() => comprobarIcaoDocumento('lepa', 'LEPA'));
    assert.doesNotThrow(() => comprobarIcaoDocumento('LEAS', null));
  });

  it('lanza un error claro si el documento es de otro aeropuerto', () => {
    assert.throws(
      () => comprobarIcaoDocumento('LEAS', 'LEPA'),
      (error: unknown) =>
        error instanceof Error &&
        /corresponde a LEPA/.test(error.message) &&
        /seleccionado es LEAS/.test(error.message) &&
        /No se ha guardado nada/.test(error.message),
    );
  });
});
