// Tests del parser de PDF del AIP (tabla PRKG de las páginas PDC de LEMD).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ERROR_PDF_ILEGIBLE, ERROR_TABLA_PRKG_PDF, esPdf, parsearAIPDesdePdf } from './parser-aip-pdf';
import { combinarResultadosAip } from '../shared/combinar-aip';

const leerPdf = (nombre: string): Uint8Array =>
  new Uint8Array(readFileSync(path.resolve(__dirname, '../../tests/fixtures', nombre)));

const CERCA = (actual: number, esperado: number, tolerancia = 1e-6): void => {
  assert.ok(
    Math.abs(actual - esperado) <= tolerancia,
    `Se esperaba ${esperado} ± ${tolerancia} y se obtuvo ${actual}`,
  );
};

// PDF mínimo válido de una página con un texto: sirve para probar el error de tabla ausente.
function crearPdfMinimo(texto: string): Uint8Array {
  return crearPdfConFlujo(`BT /F1 12 Tf 20 100 Td (${escaparPdf(texto)}) Tj ET\n`);
}

function escaparPdf(texto: string): string {
  return texto.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function crearPdfConFlujo(flujo: string): Uint8Array {
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${flujo.length} >>\nstream\n${flujo}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let salida = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objetos.forEach((cuerpo, indice) => {
    offsets.push(salida.length);
    salida += `${indice + 1} 0 obj\n${cuerpo}\nendobj\n`;
  });
  const inicioXref = salida.length;
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objetos.length; i += 1) {
    salida += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  return new TextEncoder().encode(salida);
}

// PDF mínimo con una tabla PRKG: cada texto se coloca en su posición.
function crearPdfTabla(fragmentos: ReadonlyArray<{ texto: string; x: number; y: number }>): Uint8Array {
  const flujo = fragmentos
    .map(
      (fragmento) =>
        `BT /F1 10 Tf 1 0 0 1 ${fragmento.x} ${fragmento.y} Tm (${escaparPdf(fragmento.texto)}) Tj ET\n`,
    )
    .join('');
  return crearPdfConFlujo(flujo);
}

describe('parsearAIPDesdePdf con los PDF reales de LEMD (PDC 1 y PDC 2)', () => {
  it('PDC 1: 221 stands, sin avisos, con el aeropuerto detectado y coordenadas en Madrid', async () => {
    const resultado = await parsearAIPDesdePdf(leerPdf('LEMD-pdc-1.pdf'), 'LEMD');
    assert.equal(resultado.paginas, 14);
    assert.equal(resultado.icaoDetectado, 'LEMD');
    assert.equal(resultado.avisos.length, 0, JSON.stringify(resultado.avisos.slice(0, 3)));
    assert.equal(resultado.stands.length, 221);
    assert.ok(resultado.stands.every((stand) => stand.icao === 'LEMD'));

    // Designadores únicos y todos con rampa.
    const designadores = new Set(resultado.stands.map((stand) => stand.designador));
    assert.equal(designadores.size, 221);
    assert.ok(resultado.stands.every((stand) => stand.rampa !== ''));

    // Coordenadas dentro del aeropuerto de Madrid-Barajas.
    for (const stand of resultado.stands) {
      assert.ok(stand.lat > 40.44 && stand.lat < 40.5, `lat fuera de rango: ${stand.designador} ${stand.lat}`);
      assert.ok(stand.lon > -3.6 && stand.lon < -3.54, `lon fuera de rango: ${stand.designador} ${stand.lon}`);
    }

    // Primera fila de la tabla: 7 | R-1 | 402831.61N 0033416.28W | A | – | – | –
    const s7 = resultado.stands.find((stand) => stand.designador === '7');
    assert.ok(s7 !== undefined);
    assert.equal(s7?.rampa, 'R-1');
    assert.equal(s7?.salida, 'autonoma');
    assert.equal(s7?.maxAcft, '');
    assert.equal(s7?.use, undefined);
    assert.equal(s7?.wingspanM, undefined);
    assert.deepEqual(s7?.incompatibilidades, []);
    CERCA(s7?.lat ?? Number.NaN, 40 + 28 / 60 + 31.61 / 3600);
    CERCA(s7?.lon ?? Number.NaN, -(3 + 34 / 60 + 16.28 / 3600));

    // Filas con INCOMP. en la celda de observaciones.
    const s50 = resultado.stands.find((stand) => stand.designador === '50');
    const s51 = resultado.stands.find((stand) => stand.designador === '51');
    const s125a = resultado.stands.find((stand) => stand.designador === '125A');
    assert.deepEqual(s50?.incompatibilidades, ['51']);
    // "INCOMP. 50-52": el guion separa dos stands independientes (50 y 52).
    assert.deepEqual(s51?.incompatibilidades, ['50', '52']);
    assert.deepEqual(s125a?.incompatibilidades, ['124', '125']);
    assert.equal(s50?.rampa, 'R-5');
    assert.equal(s50?.salida, 'autonoma');

    // Observaciones repartidas en dos líneas: T13W tiene "400 Hz-A/C (1)" en su fila y
    // "INCOMP. T12-T13" en la línea siguiente de la misma columna.
    const t13w = resultado.stands.find((stand) => stand.designador === 'T13W');
    const t14 = resultado.stands.find((stand) => stand.designador === 'T14');
    assert.ok(t13w !== undefined && t14 !== undefined);
    assert.deepEqual(t13w?.incompatibilidades, ['T12', 'T13']);
    assert.equal(t13w?.salida, 'remolcada');
    assert.deepEqual(t14?.incompatibilidades, []);
    CERCA(t13w?.lat ?? Number.NaN, 40 + 27 / 60 + 57.78 / 3600);

    // La tabla no incluye las notas al pie de la página 7 ni el pie de página.
    assert.equal(resultado.stands.some((stand) => stand.designador.startsWith('(')), false);
    // Última fila de la tabla.
    assert.equal(resultado.stands[resultado.stands.length - 1]?.designador, 'T36');

    // Mezcla de salidas A (autónoma), R (remolcada) y A/R (ambas posibles).
    const salidas = new Set(resultado.stands.map((stand) => stand.salida));
    assert.deepEqual([...salidas].sort(), ['ambas', 'autonoma', 'remolcada']);
    assert.equal(resultado.stands.filter((stand) => stand.salida === 'ambas').length, 5);
  });

  it('PDC 2: 192 stands, con rampa, coordenadas en la zona norte y avisos de incompatibilidades condicionales', async () => {
    const resultado = await parsearAIPDesdePdf(leerPdf('LEMD-pdc-2.pdf'), 'LEMD');
    assert.equal(resultado.icaoDetectado, 'LEMD');
    // Los stands 574 y 576 tienen una incompatibilidad condicional ("y si hay un
    // B762, B763 o B764"): se omite y se avisa como no descifrable.
    assert.equal(resultado.avisos.length, 2, JSON.stringify(resultado.avisos.slice(0, 3)));
    assert.deepEqual(resultado.noDescifrables, [
      { designador: '574', texto: 'y si hay un B762, B763 o B764' },
      { designador: '576', texto: 'y si hay un B762, B763 o B764' },
    ]);
    assert.match(resultado.avisos[0]?.mensaje ?? '', /574.*no descifrable/);
    assert.equal(resultado.stands.length, 192);
    assert.equal(new Set(resultado.stands.map((stand) => stand.designador)).size, 192);

    for (const stand of resultado.stands) {
      assert.ok(stand.lat > 40.47 && stand.lat < 40.51, `lat fuera de rango: ${stand.designador} ${stand.lat}`);
      assert.ok(stand.lon > -3.61 && stand.lon < -3.55, `lon fuera de rango: ${stand.designador} ${stand.lon}`);
    }

    const s300 = resultado.stands.find((stand) => stand.designador === '300');
    const s526 = resultado.stands.find((stand) => stand.designador === '526');
    assert.equal(s300?.rampa, 'R-12');
    assert.equal(s300?.salida, 'remolcada');
    CERCA(s300?.lat ?? Number.NaN, 40 + 29 / 60 + 38.81 / 3600);
    CERCA(s300?.lon ?? Number.NaN, -(3 + 35 / 60 + 30.98 / 3600));
    // "(1) INCOMP. 523-525": los paréntesis de la nota no se mezclan con los tokens
    // y el guion separa dos stands independientes (523 y 525).
    assert.deepEqual(s526?.incompatibilidades, ['523', '525']);
    // Los tipos de aeronave de la condición no se importan como stands.
    assert.deepEqual(resultado.stands.find((stand) => stand.designador === '574')?.incompatibilidades, ['573', '576']);
    assert.deepEqual(resultado.stands.find((stand) => stand.designador === '576')?.incompatibilidades, ['577', '574']);
    const incompatibilidades = resultado.stands.flatMap((stand) => stand.incompatibilidades);
    assert.ok(incompatibilidades.every((designador) => !/^B76[234]$/.test(designador)));
  });

  it('PDC 1 + PDC 2 combinados: 413 stands únicos, sin duplicados y con los avisos de la PDC 2', async () => {
    const pdc1 = await parsearAIPDesdePdf(leerPdf('LEMD-pdc-1.pdf'), 'LEMD');
    const pdc2 = await parsearAIPDesdePdf(leerPdf('LEMD-pdc-2.pdf'), 'LEMD');
    const combinado = combinarResultadosAip([
      { nombre: 'LEMD-pdc-1.pdf', stands: pdc1.stands, avisos: pdc1.avisos, noDescifrables: pdc1.noDescifrables },
      { nombre: 'LEMD-pdc-2.pdf', stands: pdc2.stands, avisos: pdc2.avisos, noDescifrables: pdc2.noDescifrables },
    ]);

    assert.equal(combinado.stands.length, 413);
    assert.equal(new Set(combinado.stands.map((stand) => stand.designador)).size, 413);
    assert.equal(combinado.avisos.length, 2, JSON.stringify(combinado.avisos.slice(0, 3)));
    assert.equal(combinado.noDescifrables.length, 2);
    assert.match(combinado.avisos[0]?.mensaje ?? '', /^\[LEMD-pdc-2\.pdf\].*no descifrable/);
    assert.ok(combinado.stands.some((stand) => stand.designador === 'T36'));
    // PDC 2 conserva sus datos al unirse después de la PDC 1.
    const s526 = combinado.stands.find((stand) => stand.designador === '526');
    assert.equal(s526?.rampa, 'R-23');
    assert.deepEqual(s526?.incompatibilidades, ['523', '525']);
  });

  it('el mismo búfer se puede parsear dos veces (pdfjs no lo consume)', async () => {
    const datos = leerPdf('LEMD-pdc-2.pdf');
    const primero = await parsearAIPDesdePdf(datos, 'LEMD');
    const segundo = await parsearAIPDesdePdf(datos, 'LEMD');
    assert.equal(datos.byteLength > 0, true);
    assert.equal(primero.stands.length, segundo.stands.length);
    assert.deepEqual(primero.stands[0], segundo.stands[0]);
  });
});

describe('parsearAIPDesdePdf: filas sin coordenada válida', () => {
  it('añade los parking con coordenada "-" (no válida) sin coordenadas y avisa', async () => {
    const pdf = crearPdfTabla([
      { texto: 'PRKG', x: 20, y: 160 },
      { texto: 'RAMPA', x: 70, y: 160 },
      { texto: 'COORD', x: 120, y: 160 },
      { texto: 'SALIDA', x: 200, y: 160 },
      { texto: 'OBSERVACIONES', x: 270, y: 160 },
      { texto: 'H0', x: 20, y: 140 },
      { texto: 'R1', x: 70, y: 140 },
      { texto: '-', x: 120, y: 140 },
      { texto: 'A', x: 200, y: 140 },
      { texto: 'INCOMP. H1', x: 270, y: 140 },
      { texto: 'H1', x: 20, y: 120 },
      { texto: 'R1', x: 70, y: 120 },
      { texto: '-', x: 120, y: 120 },
      { texto: 'R', x: 200, y: 120 },
    ]);
    const resultado = await parsearAIPDesdePdf(pdf, 'LEVX');
    assert.equal(resultado.stands.length, 2);
    const h0 = resultado.stands.find((stand) => stand.designador === 'H0');
    const h1 = resultado.stands.find((stand) => stand.designador === 'H1');
    assert.ok(h0 !== undefined && h1 !== undefined);
    assert.equal(Number.isFinite(h0?.lat ?? 0), false);
    assert.equal(Number.isFinite(h0?.lon ?? 0), false);
    assert.equal(Number.isFinite(h1?.lat ?? 0), false);
    assert.deepEqual(h0?.incompatibilidades, ['H1']);
    assert.equal(resultado.avisos.length, 2, JSON.stringify(resultado.avisos));
    assert.match(resultado.avisos[0]?.mensaje ?? '', /H0.*coordenada no válida "-".*se añade sin coordenadas/);
    assert.match(resultado.avisos[1]?.mensaje ?? '', /H1.*coordenada no válida "-".*se añade sin coordenadas/);
  });
});

describe('parsearAIPDesdePdf: errores controlados', () => {
  it('lanza "No se detectó la tabla PRKG en el PDF" si el PDF no tiene la tabla', async () => {
    const pdf = crearPdfMinimo('Sin tabla de puestos de estacionamiento');
    await assert.rejects(() => parsearAIPDesdePdf(pdf, 'LEMD'), (error: unknown) => {
      return error instanceof Error && error.message === ERROR_TABLA_PRKG_PDF;
    });
  });

  it('rechaza datos vacíos, que no son PDF, ICAO no válido y PDF dañado', async () => {
    await assert.rejects(() => parsearAIPDesdePdf(new Uint8Array(), 'LEMD'), /vacío/);
    await assert.rejects(
      () => parsearAIPDesdePdf(new TextEncoder().encode('<html></html>'), 'LEMD'),
      /no es un PDF/,
    );
    await assert.rejects(() => parsearAIPDesdePdf(new TextEncoder().encode('%PDF-1.4 x'), 'LE'), /Código de aeropuerto/);
    await assert.rejects(
      () => parsearAIPDesdePdf(new TextEncoder().encode('%PDF-1.4 esto no es un pdf'), 'LEMD'),
      new RegExp(ERROR_PDF_ILEGIBLE),
    );
  });

  it('esPdf reconoce la cabecera %PDF- aunque haya bytes previos', () => {
    assert.equal(esPdf(new TextEncoder().encode('%PDF-1.7 ...')), true);
    assert.equal(esPdf(new TextEncoder().encode('  basura %PDF-1.4 ...')), true);
    assert.equal(esPdf(new TextEncoder().encode('<!doctype html>')), false);
    assert.equal(esPdf(new Uint8Array()), false);
  });
});
