// Diagnóstico de las mejoras 1 a 8 (STANDDECK_DIAGNOSTICO_MEJORAS=1):
// selección de visibles, búsqueda, mapa temático, salud, originales,
// historial/deshacer y geometría en el mapa. Deja el estado como estaba.
import type { BrowserWindow } from 'electron';

export interface UtilidadesDiagnosticoMejoras {
  evaluar: (ventana: BrowserWindow, codigo: string) => Promise<unknown>;
  volcarEstado: (ventana: BrowserWindow) => Promise<string>;
  esperar: (
    ventana: BrowserWindow,
    descripcion: string,
    condicion: string,
    timeoutMs?: number,
  ) => Promise<void>;
  esperarOperacion: (
    ventana: BrowserWindow,
    descripcion: string,
    condicionFinal: string,
    timeoutMs?: number,
  ) => Promise<void>;
  clic: (ventana: BrowserWindow, selector: string) => Promise<void>;
  finEdicion: string;
}

const REGISTRO_CONTIENE = (patron: string): string =>
  `[...document.querySelectorAll('.registro__linea')].some((linea) => ${patron}.test(linea.textContent ?? ''))`;

const FIN_HISTORIAL_RESTAURADO =
  `document.body.dataset.cargando === 'false' && ${REGISTRO_CONTIENE('/Versión restaurada|No se pudo restaurar la versión/')}`;
const FIN_HISTORIAL_DESECHO =
  `document.body.dataset.cargando === 'false' && ${REGISTRO_CONTIENE('/Deshecho el último cambio|No se pudo deshacer/')}`;
const FIN_GEOMETRIA =
  `document.body.dataset.cargando === 'false' && ${REGISTRO_CONTIENE('/Geometría de .* actualizada|No se pudo guardar la geometría|No se puede aplicar/')}`;

export async function ejecutarDiagnosticoMejoras(
  ventana: BrowserWindow,
  hayStands: boolean,
  utilidades: UtilidadesDiagnosticoMejoras,
): Promise<void> {
  if (!hayStands || process.env['STANDDECK_DIAGNOSTICO_MEJORAS'] !== '1') return;
  const { evaluar, volcarEstado, esperar, esperarOperacion, clic, finEdicion } = utilidades;
  const icao = String(
    await evaluar(ventana, "document.querySelector('#selector-aeropuerto')?.value ?? ''"),
  );
  console.log(`[diagnostico:mejoras-inicio]\n${await volcarEstado(ventana)}`);

  // 1. Seleccionar todos los filtrados/visibles y editar en masa.
  const seleccion = await evaluar(
    ventana,
    `(() => {
      const cambiar = (id, valor) => {
        const select = document.getElementById(id);
        if (!(select instanceof HTMLSelectElement)) throw new Error('No existe ' + id);
        select.value = valor;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      };
      document.getElementById('filtro-limpiar')?.click();
      cambiar('filtro-prioridad', '0');
      const visibles = document.querySelectorAll('#lista-cuerpo tr').length;
      const boton = document.getElementById('boton-seleccionar-visibles');
      const textoBoton = boton?.textContent?.trim() ?? '';
      const deshabilitado = boton?.disabled ?? null;
      boton?.click();
      const resultado = {
        visibles,
        textoBoton,
        deshabilitado,
        filasSeleccionadas: document.querySelectorAll('#lista-cuerpo tr.seleccionada').length,
        marcadoresSeleccionados: document.querySelectorAll('.stand-marker--seleccionado').length,
        editarTexto: document.querySelector('#boton-editar-seleccion')?.textContent?.trim() ?? '',
        editarDeshabilitado: document.querySelector('#boton-editar-seleccion')?.disabled ?? null,
      };
      document.getElementById('filtro-limpiar')?.click();
      resultado.filasTrasLimpiar = document.querySelectorAll('#lista-cuerpo tr').length;
      resultado.editarTrasLimpiar = document.querySelector('#boton-editar-seleccion')?.textContent?.trim() ?? '';
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-seleccion] ${String(seleccion)}`);

  // 2. Búsqueda rápida por designador (también limpia filtros si el stand está oculto).
  const busqueda = await evaluar(
    ventana,
    `(() => {
      const input = document.getElementById('buscador-designador');
      if (!(input instanceof HTMLInputElement)) throw new Error('No existe el buscador');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const fila = document.querySelector('#lista-cuerpo tr');
      const designador = (fila?.querySelector('.col-designador')?.textContent ?? '').trim();
      if (designador === '') throw new Error('No hay fila para buscar');
      const selectSchengen = document.getElementById('filtro-schengen');
      if (!(selectSchengen instanceof HTMLSelectElement)) throw new Error('No existe filtro Schengen');
      selectSchengen.value = 'non-schengen';
      selectSchengen.dispatchEvent(new Event('change', { bubbles: true }));
      input.value = designador;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const resultado = {
        designador,
        seleccionada: (document.querySelector('#lista-cuerpo tr.seleccionada .col-designador')?.textContent ?? '').trim(),
        marcadoresSeleccionados: document.querySelectorAll('.stand-marker--seleccionado').length,
        filtroSchengenTrasBuscar: selectSchengen.value,
        contador: (document.querySelector('#lista-contador')?.textContent ?? '').trim(),
        opcionesDatalist: document.querySelectorAll('#lista-designadores option').length,
        botonGeometriaHabilitado: document.querySelector('#boton-geometria')?.disabled === false,
        originalesBotonHabilitado: document.querySelector('#boton-restaurar-originales')?.disabled === false,
      };
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('filtro-limpiar')?.click();
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-busqueda] ${String(busqueda)}`);

  // 3. Mapa temático según filtro activo y selector manual.
  const tema = await evaluar(
    ventana,
    `(() => {
      const cambiar = (id, valor) => {
        const elemento = document.getElementById(id);
        if (!(elemento instanceof HTMLSelectElement)) throw new Error('No existe ' + id);
        elemento.value = valor;
        elemento.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const leer = () => ({
        selector: document.getElementById('selector-tema-mapa')?.value ?? '',
        titulo: document.getElementById('leyenda-titulo')?.textContent ?? '',
        items: [...document.querySelectorAll('#leyenda-items .leyenda__item')].map((item) => (item.textContent ?? '').trim()),
        colores: [...document.querySelectorAll('#leyenda-items .leyenda__punto')].map((punto) => (punto instanceof HTMLElement ? punto.style.background : '')),
        marcadores: document.querySelectorAll('.stand-marker').length,
      });
      document.getElementById('filtro-limpiar')?.click();
      const inicial = leer();
      cambiar('filtro-wtc', 'M');
      const wtc = leer();
      cambiar('filtro-wtc', '');
      cambiar('filtro-use', 'H');
      const use = leer();
      cambiar('filtro-use', '');
      cambiar('selector-tema-mapa', 'schengen');
      const explicito = leer();
      cambiar('selector-tema-mapa', 'auto');
      document.getElementById('filtro-limpiar')?.click();
      const final = leer();
      return JSON.stringify({ inicial, wtc, use, explicito, final });
    })()`,
  );
  console.log(`[diagnostico:mejoras-tema] ${String(tema)}`);

  // 4. Salud del aeropuerto.
  await clic(ventana, '#boton-salud');
  await esperar(
    ventana,
    'diálogo de salud abierto',
    "document.querySelector('#dialogo-salud')?.open === true",
    5000,
  );
  const salud = await evaluar(
    ventana,
    `(() => {
      const resultado = {
        resumen: (document.querySelector('#salud-resumen')?.textContent ?? '').trim(),
        problemas: document.querySelectorAll('#salud-lista .salud-item').length,
        primero: (document.querySelector('#salud-lista .salud-item')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
        tieneBotonEditar: document.querySelector('#salud-lista button[data-stand-id]') !== null,
        botonSalud: (document.querySelector('#boton-salud')?.textContent ?? '').trim(),
      };
      document.getElementById('salud-cerrar')?.click();
      resultado.abiertoTrasCerrar = document.querySelector('#dialogo-salud')?.open === true;
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-salud] ${String(salud)}`);

  // 5. Editor: cambios frente a originales y restauración por fuente.
  const primeraFila = await evaluar(
    ventana,
    `(() => {
      const fila = document.querySelector('#lista-cuerpo tr');
      if (fila === null) throw new Error('No hay filas');
      const boton = fila.querySelector('[data-accion="editar"]');
      if (!(boton instanceof HTMLElement)) throw new Error('No hay botón editar');
      const designador = (fila.querySelector('.col-designador')?.textContent ?? '').trim();
      boton.click();
      return designador;
    })()`,
  );
  await esperar(ventana, 'editor abierto', "document.querySelector('#dialogo-editar')?.open === true", 5000);
  const editorInicial = await volcarEstado(ventana);
  console.log(`[diagnostico:mejoras-editor-inicial] designador=${String(primeraFila)}\n${editorInicial}`);
  const opcionesEditor = await evaluar(
    ventana,
    `(() => {
      const grupos = ['ed-use', 'ed-wtc', 'ed-notwtc', 'ed-enginetype', 'ed-notenginetype', 'ed-code-min', 'ed-code-max', 'ed-priority'].map((id) => {
        const controles = [...document.querySelectorAll('input[data-grupo="' + id + '"], input[type="radio"][name="' + id + '"]')];
        const campo = controles[0]?.closest('.editor-campo') ?? null;
        return {
          id,
          tipo: controles[0]?.getAttribute('type') ?? '',
          circulos: controles.filter((control) => control instanceof HTMLInputElement).length,
          leyenda: campo?.querySelectorAll('.editor-opciones__leyenda li').length ?? 0,
          seleccionados: controles.filter((control) => control instanceof HTMLInputElement && control.checked).map((control) => control.value).join(''),
        };
      });
      return JSON.stringify(grupos);
    })()`,
  );
  console.log(`[diagnostico:editor-opciones] ${String(opcionesEditor)}`);

  const edicionOriginales = await evaluar(
    ventana,
    `(() => {
      const set = (id, valor) => {
        const elemento = document.getElementById(id);
        if (!(elemento instanceof HTMLInputElement)) throw new Error('No existe ' + id);
        elemento.value = valor;
        elemento.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const elegir = (nombre, valor) => {
        const radio = document.querySelector('input[type="radio"][name="' + nombre + '"][value="' + valor + '"]');
        if (!(radio instanceof HTMLInputElement)) throw new Error('No existe ' + nombre + '=' + valor);
        if (!radio.checked) radio.click();
      };
      set('ed-rampa', 'R-DIAG');
      elegir('ed-priority', '2');
      const prioridad = () => document.querySelector('input[type="radio"][name="ed-priority"]:checked')?.value ?? '';
      const conCambios = {
        resumen: (document.querySelector('#editar-originales .editor-originales__cabecera')?.textContent ?? '').trim(),
        filas: [...document.querySelectorAll('#editar-originales .editor-original__fila')].map((fila) => (fila.textContent ?? '').replace(/\\s+/g, ' ').trim()),
      };
      const restaurarAip = document.querySelector('#editar-originales button[data-accion-original="restaurar-fuente"][data-fuente="aip"]');
      if (!(restaurarAip instanceof HTMLButtonElement)) throw new Error('No existe botón Restaurar todo AIP');
      restaurarAip.click();
      const trasRestaurarAip = {
        rampa: document.getElementById('ed-rampa')?.value ?? '',
        priority: prioridad(),
        resumen: (document.querySelector('#editar-originales .editor-originales__cabecera')?.textContent ?? '').trim(),
        filas: [...document.querySelectorAll('#editar-originales .editor-original__fila')].map((fila) => (fila.textContent ?? '').replace(/\\s+/g, ' ').trim()),
      };
      const form = document.getElementById('form-editar');
      if (!(form instanceof HTMLFormElement)) throw new Error('No existe form-editar');
      form.requestSubmit();
      return JSON.stringify({ conCambios, trasRestaurarAip });
    })()`,
  );
  console.log(`[diagnostico:mejoras-originales] ${String(edicionOriginales)}`);
  await esperarOperacion(ventana, 'guardado del stand editado', finEdicion);

  // 6. Historial: entradas, deshacer último cambio, restaurar una versión y deshacer.
  await clic(ventana, '#boton-historial');
  await esperar(
    ventana,
    'diálogo de historial abierto',
    "document.querySelector('#dialogo-historial')?.open === true",
    5000,
  );
  const historial = await evaluar(
    ventana,
    `(async () => {
      const estadoAntes = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const primera = estadoAntes.stands[0] ?? null;
      const entradas = [...document.querySelectorAll('#historial-lista .historial-entrada')].map((entrada) => (entrada.textContent ?? '').replace(/\\s+/g, ' ').trim());
      return JSON.stringify({
        entradas,
        deshacerDeshabilitado: document.querySelector('#historial-deshacer')?.disabled ?? null,
        primera: primera ? { designador: primera.designador, rampa: primera.rampa, priority: primera.priority, use: primera.use, radio: primera.radio } : null,
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-historial-antes] ${String(historial)}`);

  await clic(ventana, '#historial-deshacer');
  await esperarOperacion(ventana, 'deshacer último cambio', FIN_HISTORIAL_DESECHO);
  const historialDespuesDeshacer = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const primera = estado.stands[0] ?? null;
      return JSON.stringify({
        entradas: [...document.querySelectorAll('#historial-lista .historial-entrada')].map((entrada) => (entrada.textContent ?? '').replace(/\\s+/g, ' ').trim()),
        primera: primera ? { designador: primera.designador, rampa: primera.rampa, priority: primera.priority, use: primera.use, radio: primera.radio } : null,
        deshacerDeshabilitado: document.querySelector('#historial-deshacer')?.disabled ?? null,
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-historial-deshacer] ${String(historialDespuesDeshacer)}`);

  // Restaurar la versión más antigua disponible y después deshacer para volver.
  const botonRestaurar = await evaluar(
    ventana,
    `(() => {
      const botones = [...document.querySelectorAll('#historial-lista button[data-id]')];
      const boton = botones[botones.length - 1];
      if (!(boton instanceof HTMLButtonElement)) return null;
      const id = boton.getAttribute('data-id') ?? '';
      boton.click();
      return id;
    })()`,
  );
  console.log(`[diagnostico:mejoras-historial-restaurar-id] ${String(botonRestaurar)}`);
  await esperarOperacion(ventana, 'restaurar versión del historial', FIN_HISTORIAL_RESTAURADO);
  const historialRestaurado = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const primera = estado.stands[0] ?? null;
      return JSON.stringify({
        entradas: [...document.querySelectorAll('#historial-lista .historial-entrada')].map((entrada) => (entrada.textContent ?? '').replace(/\\s+/g, ' ').trim()),
        primera: primera ? { designador: primera.designador, rampa: primera.rampa, priority: primera.priority, use: primera.use, radio: primera.radio } : null,
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-historial-restaurado] ${String(historialRestaurado)}`);

  await clic(ventana, '#historial-deshacer');
  await esperarOperacion(ventana, 'deshacer restauración', FIN_HISTORIAL_DESECHO);
  const historialFinal = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const primera = estado.stands[0] ?? null;
      const resultado = {
        entradas: [...document.querySelectorAll('#historial-lista .historial-entrada')].map((entrada) => (entrada.textContent ?? '').replace(/\\s+/g, ' ').trim()),
        primera: primera ? { designador: primera.designador, rampa: primera.rampa, priority: primera.priority, use: primera.use, radio: primera.radio } : null,
      };
      document.getElementById('historial-cerrar')?.click();
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-historial-final] ${String(historialFinal)}`);

  // 7. Geometría en el mapa: radio, arrastre/marcadores y aplicar + deshacer.
  const geometriaAntes = await evaluar(
    ventana,
    `(async () => {
      const fila = document.querySelector('#lista-cuerpo tr');
      if (fila === null) throw new Error('No hay filas');
      fila.click();
      const id = fila.dataset.id ?? '';
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const stand = estado.stands.find((candidato) => candidato.id === id) ?? null;
      document.getElementById('boton-geometria')?.click();
      const resultado = {
        id,
        designador: stand?.designador ?? '',
        radioAntes: stand?.radio ?? null,
        controlesVisibles: document.querySelector('#geometria-controles')?.hidden === false,
        botonGeometria: (document.querySelector('#boton-geometria')?.textContent ?? '').trim(),
        marcadorCentro: document.querySelectorAll('.geometria-centro-marker').length,
        marcadorRadio: document.querySelectorAll('.geometria-radio-marker').length,
        circulo: document.querySelectorAll('.geometria-circulo').length,
        info: (document.querySelector('#geometria-info')?.textContent ?? '').trim(),
      };
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-geometria-antes] ${String(geometriaAntes)}`);

  const geometriaRadio = await evaluar(
    ventana,
    `(() => {
      const input = document.getElementById('geometria-radio');
      if (!(input instanceof HTMLInputElement)) throw new Error('No existe geometria-radio');
      input.value = '55';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      const resultado = {
        info: (document.querySelector('#geometria-info')?.textContent ?? '').trim(),
        radio: input.value,
        botonPoligono: (document.querySelector('#geometria-dibujar')?.textContent ?? '').trim(),
        botonCirculoOculto: document.querySelector('#geometria-circulo')?.hidden ?? null,
      };
      document.getElementById('geometria-aplicar')?.click();
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-geometria-radio] ${String(geometriaRadio)}`);
  await esperarOperacion(ventana, 'aplicar geometría', FIN_GEOMETRIA);
  const geometriaAplicada = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const id = document.querySelector('#lista-cuerpo tr.seleccionada')?.dataset.id ?? '';
      const stand = estado.stands.find((candidato) => candidato.id === id) ?? null;
      const resultado = {
        controlesVisibles: document.querySelector('#geometria-controles')?.hidden === false,
        radioGuardado: stand?.radio ?? null,
        historialEntradas: [...document.querySelectorAll('#historial-lista .historial-entrada')].length,
        botonDeshacerDeshabilitado: document.querySelector('#boton-deshacer')?.disabled ?? null,
      };
      document.getElementById('boton-deshacer')?.click();
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-geometria-aplicada] ${String(geometriaAplicada)}`);
  await esperarOperacion(ventana, 'deshacer geometría', FIN_HISTORIAL_DESECHO);
  const geometriaDeshecha = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const id = document.querySelector('#lista-cuerpo tr.seleccionada')?.dataset.id ?? '';
      const stand = estado.stands.find((candidato) => candidato.id === id) ?? null;
      return JSON.stringify({
        radioGuardado: stand?.radio ?? null,
        botonDeshacerDeshabilitado: document.querySelector('#boton-deshacer')?.disabled ?? null,
        botonHistorial: (document.querySelector('#boton-historial')?.textContent ?? '').trim(),
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-geometria-deshecha] ${String(geometriaDeshecha)}`);

  // 8. Polígono COORD: dibujar con Geoman usando eventos de ratón reales,
  // aplicar y deshacer.
  const pausa = (ms: number): Promise<void> => new Promise((resolver) => setTimeout(resolver, ms));
  const visibleAntesPoligono = ventana.isVisible();
  if (!visibleAntesPoligono) {
    ventana.show();
    ventana.focus();
    await pausa(350);
  }
  const clicReal = (x: number, y: number): void => {
    const xr = Math.round(x);
    const yr = Math.round(y);
    ventana.webContents.sendInputEvent({ type: 'mouseMove', x: xr, y: yr });
    ventana.webContents.sendInputEvent({ type: 'mouseDown', x: xr, y: yr, button: 'left', clickCount: 1 });
    ventana.webContents.sendInputEvent({ type: 'mouseUp', x: xr, y: yr, button: 'left', clickCount: 1 });
  };
  const poligonoPreparado = await evaluar(
    ventana,
    `(async () => {
      document.getElementById('boton-geometria')?.click();
      const dibujar = document.getElementById('geometria-dibujar');
      if (!(dibujar instanceof HTMLButtonElement)) throw new Error('No existe geometria-dibujar');
      dibujar.click();
      await new Promise((resolver) => setTimeout(resolver, 100));
      const mapa = document.getElementById('mapa');
      if (mapa === null) throw new Error('No hay mapa');
      const rect = mapa.getBoundingClientRect();
      const libre = (x, y) => {
        if (x < rect.left + 24 || x > rect.right - 24 || y < rect.top + 24 || y > rect.bottom - 24) return false;
        const elemento = document.elementFromPoint(x, y);
        if (elemento === null || elemento.closest('#mapa') === null) return false;
        return elemento.closest(
          '.stand-marker, .geometria-centro-marker, .geometria-radio-marker, .leaflet-control, .leaflet-popup, .leyenda, .geometria-controles, .leaflet-marker-icon, .leaflet-interactive',
        ) === null;
      };
      const candidatos = [];
      for (let dy = -Math.floor(rect.height / 2) + 40; dy <= Math.floor(rect.height / 2) - 40; dy += 26) {
        for (let dx = -Math.floor(rect.width / 2) + 40; dx <= Math.floor(rect.width / 2) - 40; dx += 26) {
          const x = Math.round(rect.left + rect.width / 2 + dx);
          const y = Math.round(rect.top + rect.height / 2 + dy);
          if (libre(x, y)) candidatos.push([x, y]);
        }
      }
      if (candidatos.length < 3) throw new Error('No hay 3 puntos libres en el mapa');
      const distancia = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
      const primero = candidatos[0];
      const segundo = candidatos.reduce((mejor, punto) => (distancia(punto, primero) > distancia(mejor, primero) ? punto : mejor), primero);
      let tercero = null;
      let mejorArea = 0;
      for (const punto of candidatos) {
        const area = Math.abs(
          (segundo[0] - primero[0]) * (punto[1] - primero[1]) - (punto[0] - primero[0]) * (segundo[1] - primero[1]),
        );
        if (area > mejorArea) {
          mejorArea = area;
          tercero = punto;
        }
      }
      if (tercero === null || mejorArea < 800) throw new Error('Sin tercer punto no colineal');
      return JSON.stringify({
        puntos: [primero, segundo, tercero],
        libres: candidatos.length,
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-poligono-inicio] ${String(poligonoPreparado)}`);
  const puntosPoligono = JSON.parse(String(poligonoPreparado)) as { puntos: number[][] };
  for (const [x, y] of puntosPoligono.puntos) {
    clicReal(x ?? 0, y ?? 0);
    await pausa(140);
  }
  const poligonoVertices = await evaluar(
    ventana,
    `(() => {
      const iconos = [...document.querySelectorAll('.marker-icon:not(.cursor-marker)')];
      const primero = iconos[0];
      const rect = primero instanceof HTMLElement ? primero.getBoundingClientRect() : null;
      return JSON.stringify({
        marcadoresVertice: iconos.length,
        primerVertice: rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null,
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-poligono-vertices] ${String(poligonoVertices)}`);
  const vertices = JSON.parse(String(poligonoVertices)) as {
    primerVertice: { x: number; y: number } | null;
  };
  if (vertices.primerVertice !== null) {
    clicReal(vertices.primerVertice.x, vertices.primerVertice.y);
    await pausa(220);
  }
  const poligonoDibujo = await evaluar(
    ventana,
    `(() => JSON.stringify({
      poligono: document.querySelectorAll('.geometria-poligono').length,
      info: (document.querySelector('#geometria-info')?.textContent ?? '').trim(),
      botonDibujar: (document.querySelector('#geometria-dibujar')?.textContent ?? '').trim(),
      radioDeshabilitado: document.querySelector('#geometria-radio')?.disabled ?? null,
      botonCirculoOculto: document.querySelector('#geometria-circulo')?.hidden ?? null,
      circulo: document.querySelectorAll('.geometria-circulo').length,
    }))()`,
  );
  console.log(`[diagnostico:mejoras-poligono-dibujo] ${String(poligonoDibujo)}`);
  const poligonoAplicado = await evaluar(
    ventana,
    `(() => {
      document.getElementById('geometria-aplicar')?.click();
      return true;
    })()`,
  );
  console.log(`[diagnostico:mejoras-poligono-aplicar] ${String(poligonoAplicado)}`);
  await esperarOperacion(ventana, 'aplicar polígono COORD', FIN_GEOMETRIA);
  const poligonoGuardado = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const id = document.querySelector('#lista-cuerpo tr.seleccionada')?.dataset.id ?? '';
      const stand = estado.stands.find((candidato) => candidato.id === id) ?? null;
      const resultado = {
        id,
        coord: stand?.coord.length ?? null,
        radio: stand?.radio ?? null,
        botonDeshacerDeshabilitado: document.querySelector('#boton-deshacer')?.disabled ?? null,
      };
      document.getElementById('boton-deshacer')?.click();
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:mejoras-poligono-guardado] ${String(poligonoGuardado)}`);
  await esperarOperacion(ventana, 'deshacer polígono COORD', FIN_HISTORIAL_DESECHO);
  const poligonoDeshecho = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const id = document.querySelector('#lista-cuerpo tr.seleccionada')?.dataset.id ?? '';
      const stand = estado.stands.find((candidato) => candidato.id === id) ?? null;
      return JSON.stringify({
        coord: stand?.coord.length ?? null,
        radio: stand?.radio ?? null,
        botonDeshacerDeshabilitado: document.querySelector('#boton-deshacer')?.disabled ?? null,
      });
    })()`,
  );
  console.log(`[diagnostico:mejoras-poligono-deshecho] ${String(poligonoDeshecho)}`);
  if (!visibleAntesPoligono) ventana.hide();
}

// Diagnóstico del editor con deshacer y de la disposición de paneles
// (STANDDECK_DIAGNOSTICO_EDITOR=1): tabla a la izquierda, divisor redimensionable,
// deshacer en el formulario (botón y Ctrl+Z), deshacer guardado con Ctrl+Z e
// histórico de movimientos. Deja el estado como estaba.
export async function ejecutarDiagnosticoEditor(
  ventana: BrowserWindow,
  hayStands: boolean,
  utilidades: UtilidadesDiagnosticoMejoras,
): Promise<void> {
  if (!hayStands || process.env['STANDDECK_DIAGNOSTICO_EDITOR'] !== '1') return;
  const { evaluar, esperar, esperarOperacion, clic } = utilidades;
  const icao = String(
    await evaluar(ventana, "document.querySelector('#selector-aeropuerto')?.value ?? ''"),
  );

  // A. Tabla a la izquierda del mapa y divisor redimensionable (arrastre y doble clic).
  const disposicion = await evaluar(
    ventana,
    `(() => {
      const contenido = document.querySelector('.contenido');
      const lista = document.querySelector('.panel-lista');
      const mapa = document.querySelector('.panel-mapa');
      const divisor = document.getElementById('divisor-paneles');
      if (!(lista instanceof HTMLElement) || !(mapa instanceof HTMLElement) || !(divisor instanceof HTMLElement)) {
        throw new Error('No se encontró la disposición de paneles');
      }
      const rectLista = lista.getBoundingClientRect();
      const rectMapa = mapa.getBoundingClientRect();
      const antes = { anchoLista: Math.round(rectLista.width), anchoMapa: Math.round(rectMapa.width) };
      const x = rectLista.right + 3;
      const y = rectLista.top + rectLista.height / 2;
      divisor.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
      document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: x + 140, clientY: y }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: x + 140, clientY: y }));
      const tras = {
        anchoLista: Math.round(lista.getBoundingClientRect().width),
        anchoMapa: Math.round(mapa.getBoundingClientRect().width),
        guardado: window.localStorage.getItem('standdeck.panel-lista-ancho'),
        aria: divisor.getAttribute('aria-valuenow'),
        arrastrando: document.body.classList.contains('redimensionando'),
      };
      divisor.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      const restaurado = {
        anchoLista: Math.round(lista.getBoundingClientRect().width),
        anchoMapa: Math.round(mapa.getBoundingClientRect().width),
      };
      return JSON.stringify({
        primerHijoEsLista: contenido?.firstElementChild === lista,
        listaALaIzquierda: rectLista.right <= rectMapa.left + 1,
        antes,
        tras,
        restaurado,
      });
    })()`,
  );
  console.log(`[diagnostico:editor-disposicion] ${String(disposicion)}`);

  // B. Deshacer en el editor: botón y Ctrl+Z sobre distintos tipos de control.
  await evaluar(
    ventana,
    `(() => {
      const fila = document.querySelector('#lista-cuerpo tr');
      if (fila === null) throw new Error('No hay filas');
      const boton = fila.querySelector('[data-accion="editar"]');
      if (!(boton instanceof HTMLElement)) throw new Error('No hay botón editar');
      boton.click();
      return true;
    })()`,
  );
  await esperar(ventana, 'editor abierto', "document.querySelector('#dialogo-editar')?.open === true", 5000);
  const deshacerEditor = await evaluar(
    ventana,
    `(() => {
      const leer = () => ({
        rampa: document.getElementById('ed-rampa')?.value ?? '',
        prioridad: document.querySelector('input[type="radio"][name="ed-priority"]:checked')?.value ?? '',
        manual: document.getElementById('ed-manual')?.checked ?? null,
        bloqueos: document.querySelectorAll('#ed-bloqueos .editor-fila').length,
        deshacerDeshabilitado: document.getElementById('editar-deshacer')?.disabled ?? null,
        resumen: (document.querySelector('#editar-originales .editor-originales__cabecera')?.textContent ?? '').trim(),
      });
      const inicial = leer();
      const input = document.getElementById('ed-rampa');
      if (!(input instanceof HTMLInputElement)) throw new Error('No existe ed-rampa');
      input.value = 'R-CAMBIADA';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const prioridad = document.querySelector('input[type="radio"][name="ed-priority"][value="3"]');
      if (!(prioridad instanceof HTMLInputElement)) throw new Error('No existe la opción ed-priority=3');
      if (!prioridad.checked) prioridad.click();
      const manual = document.getElementById('ed-manual');
      if (!(manual instanceof HTMLInputElement)) throw new Error('No existe ed-manual');
      manual.checked = !manual.checked;
      manual.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('ed-anadir-bloqueo')?.click();
      const editado = leer();
      const boton = document.getElementById('editar-deshacer');
      if (!(boton instanceof HTMLButtonElement)) throw new Error('No existe editar-deshacer');
      boton.click();
      const trasBoton = leer();
      const manualEl = document.getElementById('ed-manual');
      manualEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      const trasCtrlZ = leer();
      boton.click();
      const trasBoton2 = leer();
      boton.click();
      const trasBoton3 = leer();
      const registro = [...document.querySelectorAll('.registro__linea')]
        .map((linea) => (linea.textContent ?? '').trim())
        .filter((texto) => texto.includes('cambio deshecho'))
        .slice(-1)[0] ?? '';
      document.getElementById('editar-cancelar')?.click();
      return JSON.stringify({ inicial, editado, trasBoton, trasCtrlZ, trasBoton2, trasBoton3, registro });
    })()`,
  );
  console.log(`[diagnostico:editor-deshacer] ${String(deshacerEditor)}`);

  // C. Guardar una edición, deshacerla con Ctrl+Z fuera de diálogos y verla en el histórico.
  const antesGuardar = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const primera = estado.stands[0] ?? null;
      const historial = await window.standdeck.obtenerHistorial(${JSON.stringify(icao)});
      const movimientos = await window.standdeck.obtenerMovimientosHistorial(${JSON.stringify(icao)});
      document.querySelector('#lista-cuerpo tr [data-accion="editar"]')?.click();
      return JSON.stringify({
        designador: primera?.designador ?? '',
        rampa: primera?.rampa ?? '',
        historial: historial.length,
        movimientos: movimientos.length,
      });
    })()`,
  );
  console.log(`[diagnostico:editor-guardar-antes] ${String(antesGuardar)}`);
  await esperar(ventana, 'editor abierto para guardar', "document.querySelector('#dialogo-editar')?.open === true", 5000);
  await evaluar(
    ventana,
    `(() => {
      const input = document.getElementById('ed-rampa');
      if (!(input instanceof HTMLInputElement)) throw new Error('No existe ed-rampa');
      input.value = 'R-CTRLZ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const form = document.getElementById('form-editar');
      if (!(form instanceof HTMLFormElement)) throw new Error('No existe form-editar');
      form.requestSubmit();
      return true;
    })()`,
  );
  const FIN_GUARDAR_EDITOR =
    `(document.querySelector('#dialogo-editar')?.open ?? false) === false && document.body.dataset.cargando === 'false' && ${REGISTRO_CONTIENE('/Stand .* actualizado/')}`;
  await esperarOperacion(ventana, 'guardado del stand editado (Ctrl+Z)', FIN_GUARDAR_EDITOR);
  const guardado = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const historial = await window.standdeck.obtenerHistorial(${JSON.stringify(icao)});
      const movimientos = await window.standdeck.obtenerMovimientosHistorial(${JSON.stringify(icao)});
      return JSON.stringify({
        rampa: estado.stands[0]?.rampa ?? '',
        historial: historial.length,
        movimientos: movimientos.length,
        ultimo: movimientos[0] ?? null,
        deshacerHabilitado: document.querySelector('#boton-deshacer')?.disabled === false,
      });
    })()`,
  );
  console.log(`[diagnostico:editor-guardar] ${String(guardado)}`);

  await evaluar(
    ventana,
    `(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      return true;
    })()`,
  );
  await esperarOperacion(ventana, 'deshacer con Ctrl+Z', FIN_HISTORIAL_DESECHO);
  const deshecho = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      const historial = await window.standdeck.obtenerHistorial(${JSON.stringify(icao)});
      const movimientos = await window.standdeck.obtenerMovimientosHistorial(${JSON.stringify(icao)});
      document.getElementById('boton-historial')?.click();
      return JSON.stringify({
        rampa: estado.stands[0]?.rampa ?? '',
        historial: historial.length,
        movimientos: movimientos.length,
        ultimo: movimientos[0] ?? null,
        registro: [...document.querySelectorAll('.registro__linea')]
          .map((linea) => (linea.textContent ?? '').trim())
          .filter((texto) => texto.includes('Deshecho el último cambio'))
          .slice(-1)[0] ?? '',
      });
    })()`,
  );
  console.log(`[diagnostico:editor-guardar-deshacer] ${String(deshecho)}`);
  await esperar(ventana, 'diálogo de historial abierto', "document.querySelector('#dialogo-historial')?.open === true", 5000);
  const historial = await evaluar(
    ventana,
    `(() => {
      const movimientos = [...document.querySelectorAll('#historial-movimientos .historial-movimiento')].map((item) => (item.textContent ?? '').replace(/\\s+/g, ' ').trim());
      const resultado = {
        movimientos: movimientos.slice(0, 4),
        contieneDeshecho: movimientos.some((texto) => texto.startsWith('Deshecho')),
        versiones: [...document.querySelectorAll('#historial-lista .historial-entrada')].map((item) => (item.textContent ?? '').replace(/\\s+/g, ' ').trim()).slice(0, 3),
      };
      document.getElementById('historial-cerrar')?.click();
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:editor-historial] ${String(historial)}`);
  void clic;
}

// Diagnóstico del bloqueo de exportación con errores de salud
// (STANDDECK_DIAGNOSTICO_SALUD_ERROR=1). Deja el aeropuerto como estaba.
export async function ejecutarDiagnosticoSaludError(
  ventana: BrowserWindow,
  hayStands: boolean,
  utilidades: UtilidadesDiagnosticoMejoras,
): Promise<void> {
  if (!hayStands || process.env['STANDDECK_DIAGNOSTICO_SALUD_ERROR'] !== '1') return;
  const { evaluar, esperar, clic } = utilidades;
  const icao = String(
    await evaluar(ventana, "document.querySelector('#selector-aeropuerto')?.value ?? ''"),
  );

  const preparado = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      if (estado.stands.length === 0) throw new Error('No hay stands guardados');
      const stands = estado.stands.map((stand) => ({ ...stand }));
      stands[0].priority = 99;
      stands[0].rampa = 'R-ERROR';
      await window.standdeck.guardarStands(${JSON.stringify(icao)}, stands, 'Diagnóstico de salud');
      const selector = document.getElementById('selector-aeropuerto');
      if (!(selector instanceof HTMLSelectElement)) throw new Error('No hay selector');
      selector.dispatchEvent(new Event('change', { bubbles: true }));
      return JSON.stringify({ designador: stands[0].designador, priority: stands[0].priority });
    })()`,
  );
  console.log(`[diagnostico:salud-error-preparado] ${String(preparado)}`);
  await esperar(
    ventana,
    'recarga con error de salud',
    `document.body.dataset.cargando === 'false' && (document.querySelector('#boton-salud')?.textContent ?? '').includes('Salud (')`,
    5000,
  );
  const boton = await evaluar(
    ventana,
    `(() => {
      const boton = document.getElementById('boton-salud');
      return JSON.stringify({
        texto: (boton?.textContent ?? '').trim(),
        title: boton?.getAttribute('title') ?? '',
        alerta: boton?.classList.contains('boton--alerta') ?? false,
        exportarDeshabilitado: document.querySelector('#boton-exportar-grplugin')?.disabled ?? null,
      });
    })()`,
  );
  console.log(`[diagnostico:salud-error-boton] ${String(boton)}`);

  await clic(ventana, '#boton-exportar-grplugin');
  await esperar(
    ventana,
    'diálogo de salud abierto al bloquear la exportación',
    "document.querySelector('#dialogo-salud')?.open === true",
    5000,
  );
  const bloqueo = await evaluar(
    ventana,
    `(() => {
      const resultado = {
        resumen: (document.querySelector('#salud-resumen')?.textContent ?? '').trim(),
        severidad: (document.querySelector('#salud-lista .salud-item__severidad')?.textContent ?? '').trim(),
        primero: (document.querySelector('#salud-lista .salud-item__datos')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
        erroresListados: document.querySelectorAll('#salud-lista .salud-item--error').length,
        registro: [...document.querySelectorAll('.registro__linea')]
          .map((linea) => (linea.textContent ?? '').trim())
          .filter((texto) => texto.includes('Exportación de'))
          .slice(-1)[0] ?? '',
      };
      const editar = document.querySelector('#salud-lista button[data-stand-id]');
      if (editar instanceof HTMLElement) editar.click();
      resultado.saludAbiertaTrasEditar = document.querySelector('#dialogo-salud')?.open === true;
      return JSON.stringify(resultado);
    })()`,
  );
  console.log(`[diagnostico:salud-error-bloqueo] ${String(bloqueo)}`);
  await esperar(
    ventana,
    'editor abierto desde el panel de salud',
    "document.querySelector('#dialogo-editar')?.open === true",
    5000,
  );
  await evaluar(
    ventana,
    "(() => { document.getElementById('editar-cancelar')?.click(); return true; })()",
  );

  const restaurado = await evaluar(
    ventana,
    `(async () => {
      const resultado = await window.standdeck.deshacerUltimoCambio(${JSON.stringify(icao)});
      const selector = document.getElementById('selector-aeropuerto');
      if (selector instanceof HTMLSelectElement) selector.dispatchEvent(new Event('change', { bubbles: true }));
      return JSON.stringify({
        restaurado: resultado !== null,
        stands: resultado?.stands.length ?? 0,
        historial: (await window.standdeck.obtenerHistorial(${JSON.stringify(icao)})).length,
      });
    })()`,
  );
  console.log(`[diagnostico:salud-error-restaurado] ${String(restaurado)}`);
  await esperar(
    ventana,
    'recarga tras deshacer el error de salud',
    `document.body.dataset.cargando === 'false' && (document.querySelector('#boton-salud')?.textContent ?? '').trim() === 'Salud' && document.querySelector('#boton-exportar-grplugin')?.disabled === false`,
    5000,
  );
  const final = await evaluar(
    ventana,
    `(async () => {
      const estado = await window.standdeck.cargarStands(${JSON.stringify(icao)});
      return JSON.stringify({
        salud: (document.querySelector('#boton-salud')?.textContent ?? '').trim(),
        priority: estado.stands[0]?.priority ?? null,
        rampa: estado.stands[0]?.rampa ?? '',
        historial: (await window.standdeck.obtenerHistorial(${JSON.stringify(icao)})).length,
      });
    })()`,
  );
  console.log(`[diagnostico:salud-error-final] ${String(final)}`);
}
