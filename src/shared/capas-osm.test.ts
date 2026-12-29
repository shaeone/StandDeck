// Tests de las capas de aeropuerto de OpenStreetMap (reglas puras).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CAPAS_OSM,
  TODAS_LAS_CAPAS_OSM,
  capaDeAeroway,
  construirConsultaOverpass,
  convertirRespuestaOverpass,
  definicionCapaOsm,
  esCapaOsmId,
  etiquetaElementoOsm,
  limitesDeStands,
  limitesValidos,
  normalizarCapasOsm,
} from './capas-osm';

const LIMITES = { sur: 40.44, oeste: -3.62, norte: 40.52, este: -3.52 };

describe('catálogo de capas OSM', () => {
  it('todas las capas tienen id único, nombre claro, color y valores aeroway', () => {
    const ids = new Set<string>();
    for (const capa of CAPAS_OSM) {
      assert.equal(ids.has(capa.id), false, `id repetido: ${capa.id}`);
      ids.add(capa.id);
      assert.ok(capa.nombre.trim() !== '', capa.id);
      assert.ok(capa.etiquetaOsm.startsWith('aeroway='), capa.id);
      assert.match(capa.color, /^#[0-9a-f]{6}$/i);
      assert.ok(capa.valores.length > 0, capa.id);
    }
    assert.equal(CAPAS_OSM.length, 10);
  });

  it('normalizarCapasOsm filtra valores desconocidos, quita repetidos y ordena', () => {
    assert.deepEqual(normalizarCapasOsm(['pistas', 'inventada', 'pistas', 123, 'estacionamiento']), [
      'estacionamiento',
      'pistas',
    ]);
    assert.deepEqual(normalizarCapasOsm('pistas'), []);
    assert.deepEqual(normalizarCapasOsm(null), []);
    assert.equal(esCapaOsmId('plataformas'), true);
    assert.equal(esCapaOsmId('otra'), false);
  });

  it('capaDeAeroway reconoce las etiquetas de las capas y devuelve null para el resto', () => {
    assert.equal(capaDeAeroway('parking_position'), 'estacionamiento');
    assert.equal(capaDeAeroway('taxilane'), 'calles-rodaje');
    assert.equal(capaDeAeroway('APRON'), 'plataformas');
    assert.equal(capaDeAeroway('navigationaid'), null);
    assert.equal(capaDeAeroway(''), null);
    assert.equal(definicionCapaOsm('pistas').nombre, 'Pistas');
  });
});

describe('limitesDeStands', () => {
  it('calcula el recuadro con margen a partir de los stands', () => {
    const limites = limitesDeStands([
      { lat: 40.47, lon: -3.58 },
      { lat: 40.49, lon: -3.56 },
    ]);
    assert.ok(limites !== null);
    assert.ok(Math.abs((limites?.sur ?? 0) - (40.47 - 0.012)) < 1e-9);
    assert.ok(Math.abs((limites?.norte ?? 0) - (40.49 + 0.012)) < 1e-9);
    assert.ok(Math.abs((limites?.oeste ?? 0) - (-3.58 - 0.018)) < 1e-9);
    assert.ok(Math.abs((limites?.este ?? 0) - (-3.56 + 0.018)) < 1e-9);
    assert.equal(limitesValidos(limites), true);
  });

  it('usa el centro si no hay stands y devuelve null sin datos', () => {
    const limites = limitesDeStands([], { lat: 40.4722, lon: -3.5609 });
    assert.ok(limites !== null);
    assert.ok((limites?.sur ?? 0) < 40.4722 && (limites?.norte ?? 0) > 40.4722);
    assert.equal(limitesDeStands([], undefined), null);
    assert.equal(limitesDeStands([{ lat: Number.NaN, lon: 1 }]), null);
  });

  it('limitesValidos rechaza recuadros invertidos, enormes o con NaN', () => {
    assert.equal(limitesValidos(LIMITES), true);
    assert.equal(limitesValidos({ ...LIMITES, sur: 41 }), false);
    assert.equal(limitesValidos({ ...LIMITES, oeste: 0 }), false);
    assert.equal(limitesValidos({ sur: -1, oeste: -1, norte: 3, este: 1 }), false);
    assert.equal(limitesValidos({ ...LIMITES, sur: Number.NaN }), false);
    assert.equal(limitesValidos(null), false);
  });
});

describe('construirConsultaOverpass', () => {
  it('incluye solo las etiquetas de las capas seleccionadas y el recuadro', () => {
    const consulta = construirConsultaOverpass(LIMITES, ['pistas', 'estacionamiento']);
    assert.match(consulta, /^\[out:json\]\[timeout:25\];/);
    assert.ok(consulta.includes('"^(parking_position|runway)$"'));
    assert.ok(consulta.includes('(40.44,-3.62,40.52,-3.52)'));
    assert.ok(consulta.includes('out geom;'));
  });

  it('agrupa taxiway y taxilane en calles de rodaje y no repite valores', () => {
    const consulta = construirConsultaOverpass(LIMITES, ['calles-rodaje', 'calles-rodaje']);
    assert.ok(consulta.includes('"^(taxiway|taxilane)$"'));
    assert.equal(construirConsultaOverpass(LIMITES, []), '');
  });
});

describe('convertirRespuestaOverpass', () => {
  const respuesta = {
    osm3s: { timestamp_osm_base: '2026-12-29T16:55:47Z' },
    elements: [
      {
        type: 'node',
        id: 1,
        lat: 40.47,
        lon: -3.57,
        tags: { aeroway: 'parking_position', ref: '421' },
      },
      {
        type: 'way',
        id: 2,
        geometry: [
          { lat: 40.47, lon: -3.58 },
          { lat: 40.48, lon: -3.58 },
          { lat: 40.48, lon: -3.57 },
          { lat: 40.47, lon: -3.58 },
        ],
        tags: { aeroway: 'apron', ref: 'R-1' },
      },
      {
        type: 'way',
        id: 3,
        geometry: [
          { lat: 40.47, lon: -3.58 },
          { lat: 40.48, lon: -3.56 },
        ],
        tags: { aeroway: 'taxiway', ref: 'A' },
      },
      {
        type: 'way',
        id: 4,
        geometry: [
          { lat: 40.47, lon: -3.57 },
          { lat: 40.4705, lon: -3.5705 },
        ],
        tags: { aeroway: 'parking_position', ref: 'T34' },
      },
      {
        type: 'way',
        id: 5,
        geometry: [
          { lat: 40.47, lon: -3.57 },
          { lat: 40.4705, lon: -3.5705 },
        ],
        tags: { aeroway: 'navigationaid', ref: 'PAPI' },
      },
      {
        type: 'relation',
        id: 6,
        members: [
          {
            type: 'way',
            role: 'outer',
            geometry: [
              { lat: 40.46, lon: -3.58 },
              { lat: 40.46, lon: -3.57 },
              { lat: 40.47, lon: -3.57 },
              { lat: 40.47, lon: -3.58 },
              { lat: 40.46, lon: -3.58 },
            ],
          },
          {
            type: 'way',
            role: 'inner',
            geometry: [
              { lat: 40.462, lon: -3.578 },
              { lat: 40.462, lon: -3.576 },
              { lat: 40.464, lon: -3.576 },
              { lat: 40.464, lon: -3.578 },
              { lat: 40.462, lon: -3.578 },
            ],
          },
        ],
        tags: { aeroway: 'apron', ref: 'R-2' },
      },
    ],
  };

  it('convierte nodos, calles, anillos y relaciones multipolígono con huecos', () => {
    const resultado = convertirRespuestaOverpass(respuesta);
    assert.equal(resultado.fecha, '2026-12-29T16:55:47Z');
    assert.equal(resultado.elementos.length, 5);

    const stand = resultado.elementos.find((elemento) => elemento.clave === 'n1');
    assert.equal(stand?.capa, 'estacionamiento');
    assert.equal(stand?.ref, '421');
    assert.deepEqual(stand?.geometria, { tipo: 'punto', lat: 40.47, lon: -3.57 });

    const plataforma = resultado.elementos.find((elemento) => elemento.clave === 'w2');
    assert.equal(plataforma?.geometria.tipo, 'poligono');
    assert.equal(plataforma?.geometria.tipo === 'poligono' ? plataforma.geometria.anillos[0]?.length : 0, 3);

    const calle = resultado.elementos.find((elemento) => elemento.clave === 'w3');
    assert.equal(calle?.capa, 'calles-rodaje');
    assert.equal(calle?.geometria.tipo, 'linea');

    const posicion = resultado.elementos.find((elemento) => elemento.clave === 'w4');
    assert.equal(posicion?.geometria.tipo, 'linea');
    assert.equal(posicion?.ref, 'T34');

    const relacion = resultado.elementos.find((elemento) => elemento.clave === 'r6');
    assert.equal(relacion?.geometria.tipo, 'poligono');
    assert.equal(
      relacion?.geometria.tipo === 'poligono' ? relacion.geometria.anillos.length : 0,
      2,
    );
    // La etiqueta desconocida (navigationaid) no se convierte.
    assert.equal(resultado.elementos.some((elemento) => elemento.clave === 'w5'), false);
  });

  it('rechaza respuestas que no son de Overpass y muestra el remark de error', () => {
    assert.throws(() => convertirRespuestaOverpass(null), /no es válida/);
    assert.throws(() => convertirRespuestaOverpass({ elements: 'no' }), /no es válida/);
    assert.throws(
      () => convertirRespuestaOverpass({ remark: 'runtime error: Query timed out', elements: [] }),
      /Query timed out/,
    );
  });

  it('etiquetaElementoOsm muestra el nombre de la capa y la referencia', () => {
    assert.equal(
      etiquetaElementoOsm({
        clave: 'w2',
        capa: 'plataformas',
        ref: 'R-1',
        nombre: '',
        geometria: { tipo: 'linea', puntos: [] },
      }),
      'Plataformas · R-1',
    );
    assert.equal(
      etiquetaElementoOsm({
        clave: 'n1',
        capa: 'puertas',
        ref: '',
        nombre: '',
        geometria: { tipo: 'punto', lat: 0, lon: 0 },
      }),
      'Puertas de embarque',
    );
    assert.ok(TODAS_LAS_CAPAS_OSM.includes('torre'));
  });
});
