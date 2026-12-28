// Proceso principal de Electron: crea la ventana, inicializa la carpeta de datos
// y registra los canales IPC.
import { app, BrowserWindow, dialog, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registrarIpc } from './ipc';
import { inicializarCarpetasDatos } from './persistencia';
import { comprobarAircraftDbAlArrancar } from './aircraft-db';
import type { AvisoActualizacionAircraftDb, EstadoBaseAeronaves } from '../shared/aircraft-db';
import { ejecutarDiagnosticoAircraftDb } from './diagnostico-aircraft-db';
import { modoDiagnosticoActivo, rutaDeDiagnostico } from './diagnostico';
import { ejecutarDiagnosticoMasiva } from './diagnostico-masiva';
import { carpetaDatosPortable } from './portable';
import { migrarCarpetaDatos, migrarDatosVersionAnterior } from './migracion-datos';
import {
  ejecutarDiagnosticoEditor,
  ejecutarDiagnosticoMejoras,
  ejecutarDiagnosticoSaludError,
} from './diagnostico-mejoras';

const modoDiagnostico = modoDiagnosticoActivo();
const abrirDevTools = process.env['STANDDECK_DEVTOOLS'] === '1';

// Mensaje que se muestra al arrancar si la carpeta de datos portable no se
// puede crear; en ese caso se usan los datos normales del usuario.
let avisoDatosPortable: string | null = null;

// Elige la carpeta de datos antes de arrancar la aplicación:
// - Modo diagnóstico: STANDDECK_DIAGNOSTICO_USER_DATA, la carpeta portable
//   (STANDDECK_DIAGNOSTICO_PORTABLE=1) o una carpeta temporal limpia, para no
//   tocar los datos reales.
// - Resto de ejecuciones: si existe PORTABLE_EXECUTABLE_DIR (lanzador portable
//   de electron-builder), <carpeta del .exe>/Datos, para que los datos viajen
//   con el ejecutable.
// En todos los casos, si existe la carpeta antigua "parking-aip-grplugin" y no
// la nueva "standdeck", se renombra para conservar los datos.
function configurarCarpetaDatos(): void {
  if (modoDiagnostico) {
    const indicada = process.env['STANDDECK_DIAGNOSTICO_USER_DATA'];
    let carpeta: string;
    let limpiar = false;
    if (indicada !== undefined && indicada.trim() !== '') {
      carpeta = path.resolve(indicada);
    } else if (process.env['STANDDECK_DIAGNOSTICO_PORTABLE'] === '1') {
      const portable = carpetaDatosPortable(process.env);
      if (portable === null) {
        throw new Error('STANDDECK_DIAGNOSTICO_PORTABLE=1 requiere ejecutar el .exe portable (PORTABLE_EXECUTABLE_DIR)');
      }
      carpeta = portable;
    } else {
      carpeta = path.join(os.tmpdir(), 'standdeck-diagnostico');
      limpiar = true;
    }
    if (limpiar) fs.rmSync(carpeta, { recursive: true, force: true });
    fs.mkdirSync(carpeta, { recursive: true });
    migrarCarpetaDatos(carpeta);
    app.setPath('userData', carpeta);
    return;
  }

  const carpetaPortable = carpetaDatosPortable(process.env);
  if (carpetaPortable !== null) {
    try {
      fs.mkdirSync(carpetaPortable, { recursive: true });
      migrarCarpetaDatos(carpetaPortable);
      app.setPath('userData', carpetaPortable);
      return;
    } catch (error) {
      const detalle = error instanceof Error ? error.message : String(error);
      avisoDatosPortable = `No se pudo crear la carpeta de datos portable "${carpetaPortable}": ${detalle}. Se usarán los datos normales del usuario.`;
    }
  }

  // Datos normales del usuario: migra la carpeta de la versión anterior si existe.
  const userData = app.getPath('userData');
  migrarDatosVersionAnterior(app.getPath('appData'), userData);
  migrarCarpetaDatos(userData);
}

configurarCarpetaDatos();

// --- Diagnóstico (STANDDECK_DIAGNOSTICO=1) -----------------------------------

const GUION_VOLCADO = `(() => {
  const texto = (selector) => document.querySelector(selector)?.textContent?.trim() ?? '';
  const marcadores = [...document.querySelectorAll('.stand-marker')];
  const porSalida = {};
  for (const marcador of marcadores) {
    for (const clase of marcador.classList) {
      if (clase.startsWith('stand-marker--') && clase !== 'stand-marker--seleccionado') {
        const clave = clase.replace('stand-marker--', '');
        porSalida[clave] = (porSalida[clave] ?? 0) + 1;
      }
    }
  }
  const vacia = document.querySelector('#lista-vacia');
  return {
    aeropuerto: document.querySelector('#selector-aeropuerto')?.value ?? '',
    version: texto('#version-app'),
    opcionesAeropuerto: [...document.querySelectorAll('#selector-aeropuerto option')].map((o) => o.value),
    cargando: document.body.dataset.cargando ?? '',
    insignia: texto('#insignia-estado'),
    filas: document.querySelectorAll('#lista-cuerpo tr').length,
    marcadores: marcadores.length,
    marcadoresPorSalida: porSalida,
    marcadoresSeleccionados: document.querySelectorAll('.stand-marker--seleccionado').length,
    filasSeleccionadas: document.querySelectorAll('#lista-cuerpo tr.seleccionada').length,
    popupsAbiertos: document.querySelectorAll('.leaflet-popup').length,
    contador: texto('#lista-contador'),
    listaVacia: { visible: vacia ? !vacia.hidden : false, texto: vacia?.textContent?.trim() ?? '' },
    primerasFilas: [...document.querySelectorAll('#lista-cuerpo tr')].slice(0, 6).map((fila) => (fila.textContent ?? '').replace(/\\s+/g, ' ').trim()),
    registro: [...document.querySelectorAll('.registro__linea')].map((linea) => linea.textContent ?? ''),
    toasts: [...document.querySelectorAll('.toast__texto')].map((toast) => toast.textContent ?? ''),
    dialogoAbierto: document.querySelector('dialog[open]')?.id ?? null,
    editor: {
      abierto: document.querySelector('#dialogo-editar')?.open === true,
      subtitulo: texto('#editar-subtitulo'),
      errores: [...document.querySelectorAll('#editar-errores li')].map((li) => li.textContent ?? ''),
      deshacerDeshabilitado: document.querySelector('#editar-deshacer')?.disabled ?? null,
    },
    revision: {
      abierto: document.querySelector('#dialogo-revision')?.open === true,
      resumen: texto('#revision-resumen'),
      contador: texto('#revision-contador'),
      campos: [...document.querySelectorAll('#dialogo-revision input[data-tipo="campo"]')].map((c) => (c.dataset.stand ?? '') + ':' + (c.dataset.campo ?? '') + '=' + (c.checked ? 1 : 0)),
      altas: [...document.querySelectorAll('#dialogo-revision input[data-tipo="alta"]')].map((c) => c.value + '=' + (c.checked ? 1 : 0)),
      bajas: [...document.querySelectorAll('#dialogo-revision input[data-tipo="baja"]')].map((c) => (c.dataset.stand ?? '') + '=' + (c.checked ? 1 : 0)),
      aplicarDeshabilitado: document.querySelector('#revision-aplicar')?.disabled ?? null,
      error: texto('#revision-error'),
    },
    botones: {
      exportarDeshabilitado: document.querySelector('#boton-exportar-grplugin')?.disabled ?? null,
      exportarVariosDeshabilitado: document.querySelector('#boton-exportar-varios')?.disabled ?? null,
      comprobarAipTodosDeshabilitado: document.querySelector('#boton-comprobar-aip-todos')?.disabled ?? null,
      resetDeshabilitado: document.querySelector('#boton-resetear')?.disabled ?? null,
      recargarAipDeshabilitado: document.querySelector('#boton-recargar-aip')?.disabled ?? null,
      saludDeshabilitado: document.querySelector('#boton-salud')?.disabled ?? null,
      saludTexto: texto('#boton-salud'),
      restaurarOriginalesDeshabilitado: document.querySelector('#boton-restaurar-originales')?.disabled ?? null,
      historialDeshabilitado: document.querySelector('#boton-historial')?.disabled ?? null,
      historialTexto: texto('#boton-historial'),
      deshacerDeshabilitado: document.querySelector('#boton-deshacer')?.disabled ?? null,
      seleccionarVisiblesDeshabilitado: document.querySelector('#boton-seleccionar-visibles')?.disabled ?? null,
      seleccionarVisiblesTexto: texto('#boton-seleccionar-visibles'),
      geometriaDeshabilitado: document.querySelector('#boton-geometria')?.disabled ?? null,
      geometriaTexto: texto('#boton-geometria'),
    },
    confirmar: {
      abierto: document.querySelector('#dialogo-confirmar')?.open === true,
      titulo: texto('#confirmar-titulo'),
      mensaje: texto('#confirmar-mensaje'),
      boton: texto('#confirmar-aceptar'),
    },
    filtros: {
      rampa: document.querySelector('#filtro-rampa')?.value ?? '',
      maxAcft: document.querySelector('#filtro-maxacft')?.value ?? '',
      salida: document.querySelector('#filtro-salida')?.value ?? '',
      schengen: document.querySelector('#filtro-schengen')?.value ?? '',
      wtc: document.querySelector('#filtro-wtc')?.value ?? '',
      use: document.querySelector('#filtro-use')?.value ?? '',
      prioridad: document.querySelector('#filtro-prioridad')?.value ?? '',
      callsign: document.querySelector('#filtro-callsign')?.value ?? '',
      notAdep: document.querySelector('#filtro-notadep')?.value ?? '',
    },
    buscador: document.querySelector('#buscador-designador')?.value ?? '',
    temaMapa: {
      selector: document.querySelector('#selector-tema-mapa')?.value ?? '',
      titulo: texto('#leyenda-titulo'),
      items: [...document.querySelectorAll('#leyenda-items .leyenda__item')].map((item) => (item.textContent ?? '').trim()),
    },
    historial: {
      abierto: document.querySelector('#dialogo-historial')?.open === true,
      entradas: [...document.querySelectorAll('#historial-lista .historial-entrada')].map((entrada) => (entrada.textContent ?? '').replace(/\\s+/g, ' ').trim()),
      movimientos: [...document.querySelectorAll('#historial-movimientos .historial-movimiento')].map((item) => (item.textContent ?? '').replace(/\\s+/g, ' ').trim()),
      error: texto('#historial-error'),
    },
    disposicion: {
      primerHijo: document.querySelector('.contenido')?.firstElementChild?.className ?? '',
      anchoLista: Math.round(document.querySelector('.panel-lista')?.getBoundingClientRect().width ?? 0),
      anchoMapa: Math.round(document.querySelector('.panel-mapa')?.getBoundingClientRect().width ?? 0),
      divisor: document.querySelectorAll('#divisor-paneles').length,
    },
    exportarVarios: {
      abierto: document.querySelector('#dialogo-exportar-varios')?.open === true,
      resumen: texto('#exportar-varios-resumen'),
      firs: [...document.querySelectorAll('#exportar-varios-lista input[data-fir]:not([data-icao])')].map((c) => (c.dataset.fir ?? '') + '=' + (c.checked ? 1 : 0) + (c.indeterminate ? '?' : '')),
      aeropuertos: [...document.querySelectorAll('#exportar-varios-lista input[data-icao]')].map((c) => (c.dataset.icao ?? '') + '=' + (c.checked ? 1 : 0)),
      aceptarDeshabilitado: document.querySelector('#exportar-varios-aceptar')?.disabled ?? null,
    },
    comprobacionAip: {
      abierto: document.querySelector('#dialogo-comprobacion-aip')?.open === true,
      resumen: texto('#comprobacion-resumen'),
      items: [...document.querySelectorAll('#comprobacion-lista .comprobacion-item')].map((item) => (item.textContent ?? '').trim()),
      botonesRevisar: [...document.querySelectorAll('#comprobacion-lista button[data-icao]')].map((boton) => boton.getAttribute('data-icao') ?? ''),
    },
    configuracion: {
      carpetaExportacion: texto('#export-carpeta-texto'),
      carpetaExportacionBoton: texto('#boton-cambiar-carpeta-exportacion'),
      carpetaExportacionTitulo: document.querySelector('#export-carpeta-texto')?.getAttribute('title') ?? '',
    },
    aircraftDb: {
      dialogoAbierto: document.querySelector('#dialogo-aircraft-db')?.open === true,
      fechaLocal: texto('#aircraft-db-fecha-local'),
      fechaRemota: texto('#aircraft-db-fecha-remota'),
      progresoVisible: document.querySelector('#aircraft-db-progreso')?.hidden === false,
      actualizarDeshabilitado: document.querySelector('#aircraft-db-actualizar')?.disabled ?? null,
      masTardeDeshabilitado: document.querySelector('#aircraft-db-mas-tarde')?.disabled ?? null,
      noAvisarDeshabilitado: document.querySelector('#aircraft-db-no-avisar')?.disabled ?? null,
      error: texto('#aircraft-db-error'),
      barraTexto: texto('#aircraft-db-estado-texto'),
      barraInsignia: texto('#aircraft-db-estado-insignia'),
      barraBoton: texto('#boton-actualizar-aircraft-db'),
      barraBotonDeshabilitado: document.querySelector('#boton-actualizar-aircraft-db')?.disabled ?? null,
    },
    salud: {
      abierto: document.querySelector('#dialogo-salud')?.open === true,
      resumen: texto('#salud-resumen'),
      problemas: document.querySelectorAll('#salud-lista .salud-item').length,
      primero: texto('#salud-lista .salud-item'),
    },
    originales: {
      resumen: texto('#editar-originales .editor-originales__cabecera'),
      grupos: [...document.querySelectorAll('#editar-originales .editor-original__grupo summary')].map((s) => (s.textContent ?? '').replace(/\\s+/g, ' ').trim()),
      filas: [...document.querySelectorAll('#editar-originales .editor-original__fila')].map((fila) => (fila.textContent ?? '').replace(/\\s+/g, ' ').trim()),
    },
    geometria: {
      visible: document.querySelector('#geometria-controles')?.hidden === false,
      stand: texto('#geometria-stand'),
      info: texto('#geometria-info'),
      radio: document.querySelector('#geometria-radio')?.value ?? '',
      radioDeshabilitado: document.querySelector('#geometria-radio')?.disabled ?? null,
      marcadorCentro: document.querySelectorAll('.geometria-centro-marker').length,
      marcadorRadio: document.querySelectorAll('.geometria-radio-marker').length,
      poligono: document.querySelectorAll('.geometria-poligono').length,
      circulo: document.querySelectorAll('.geometria-circulo').length,
      botonPoligono: texto('#geometria-dibujar'),
      botonCirculoOculto: document.querySelector('#geometria-circulo')?.hidden ?? null,
    },
    teselas: {
      total: document.querySelectorAll('.leaflet-tile').length,
      cargadas: [...document.querySelectorAll('.leaflet-tile')].filter(
        (img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0,
      ).length,
      ejemplo: document.querySelector('.leaflet-tile')?.getAttribute('src') ?? '',
    },
    masiva: {
      abierto: document.querySelector('#dialogo-masivo')?.open === true,
      subtitulo: texto('#masivo-subtitulo'),
      botonAplicar: texto('#masivo-aplicar'),
      modoPressed: document.querySelector('#boton-modo-masivo')?.getAttribute('aria-pressed') ?? null,
      modoDeshabilitado: document.querySelector('#boton-modo-masivo')?.disabled ?? null,
      editarSeleccionDeshabilitado: document.querySelector('#boton-editar-seleccion')?.disabled ?? null,
      editarSeleccionTexto: texto('#boton-editar-seleccion'),
      controlesGeoman: document.querySelectorAll('.leaflet-pm-toolbar .button-container').length,
      errores: [...document.querySelectorAll('#masivo-errores li')].map((li) => li.textContent ?? ''),
    },
  };
})()`;

async function evaluar(ventana: BrowserWindow, codigo: string): Promise<unknown> {
  return ventana.webContents.executeJavaScript(codigo) as Promise<unknown>;
}

async function volcarEstado(ventana: BrowserWindow): Promise<string> {
  const bruto = await evaluar(ventana, `JSON.stringify(${GUION_VOLCADO})`);
  if (typeof bruto !== 'string') return String(bruto);
  return JSON.stringify(JSON.parse(bruto), null, 2);
}

async function esperar(
  ventana: BrowserWindow,
  descripcion: string,
  condicion: string,
  timeoutMs = 15000,
): Promise<void> {
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    try {
      if ((await evaluar(ventana, `Boolean(${condicion})`)) === true) return;
    } catch {
      // La página puede estar ocupada; se reintenta.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Tiempo de espera agotado (${descripcion}).\n${await volcarEstado(ventana)}`);
}

async function esperarOperacion(
  ventana: BrowserWindow,
  descripcion: string,
  condicionFinal: string,
  timeoutMs = 45000,
): Promise<void> {
  // Deja que la interfaz empiece la operación antes de comprobar el final.
  await new Promise((resolve) => setTimeout(resolve, 250));
  await esperar(ventana, descripcion, condicionFinal, timeoutMs);
}

async function clic(ventana: BrowserWindow, selector: string): Promise<void> {
  await evaluar(
    ventana,
    `(() => {
      const elemento = document.querySelector(${JSON.stringify(selector)});
      if (elemento === null) throw new Error('No existe el elemento ${selector}');
      elemento.click();
      return true;
    })()`,
  );
}

const FIN_CARGA_AIP =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /stands parseados|No se pudo cargar|Carga cancelada/.test(linea.textContent ?? ''))";
const FIN_IMPORTACION =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Importación GRPlugin|No se pudo aplicar|No se pudo importar|no contiene ningún bloque/.test(linea.textContent ?? ''))";
const FIN_ELIMINAR_STAND =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Stand .* eliminado|No se pudo eliminar el stand/.test(linea.textContent ?? ''))";
const FIN_ELIMINAR_AEROPUERTO =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Aeropuerto .* eliminado|No se pudo eliminar el aeropuerto/.test(linea.textContent ?? ''))";
const FIN_EDICION =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Stand .* (actualizado|guardado sin cambios)|No se pudo guardar el stand/.test(linea.textContent ?? ''))";
const FIN_EXPORTACION =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Exportación GRPlugin de|No se pudo exportar/.test(linea.textContent ?? ''))";
const FIN_EXPORTACION_VARIOS =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Exportación GRPlugin conjunta de|No se pudo exportar el archivo conjunto/.test(linea.textContent ?? ''))";
const FIN_RESET =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Reset de .* completado|No se pudo resetear/.test(linea.textContent ?? ''))";
const FIN_REVISION =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Revisión de AIP (de \\S+ )?(aplicada|descartada)|No se pudo (aplicar|descartar) la revisión/.test(linea.textContent ?? ''))";
const FIN_MASIVA =
  "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /Edición masiva (aplicada a|sin cambios)|No se pudo aplicar la edición masiva/.test(linea.textContent ?? ''))";

// Resumen de los valores USE guardados en stands.json (solo para diagnóstico).
function resumenUsosGuardados(icao: string): string {
  const ruta = path.join(app.getPath('userData'), 'standdeck', 'data', icao, 'stands.json');
  try {
    const datos: unknown = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    if (!Array.isArray(datos)) return 'stands.json no contiene una lista';
    const porUse: Record<string, number> = {};
    for (const stand of datos) {
      const use = (stand as { use?: unknown }).use;
      const clave = typeof use === 'string' && use !== '' ? use : '(vacío)';
      porUse[clave] = (porUse[clave] ?? 0) + 1;
    }
    return JSON.stringify({ total: datos.length, porUse }, null, 2);
  } catch (error) {
    return `No se pudo leer stands.json: ${String(error)}`;
  }
}

async function ejecutarDiagnostico(ventana: BrowserWindow): Promise<void> {
  try {
    console.log(`[diagnostico] userData: ${app.getPath('userData')}`);
    await esperar(
      ventana,
      'inicio de la aplicación',
      "document.body.dataset.cargando === 'false' && document.querySelectorAll('#selector-aeropuerto option').length > 0",
    );
    console.log(`[diagnostico:inicio]\n${await volcarEstado(ventana)}`);

    // 0. Aeropuerto inicial distinto del primero del catálogo (STANDDECK_DIAGNOSTICO_AEROPUERTO).
    const icaoInicial = process.env['STANDDECK_DIAGNOSTICO_AEROPUERTO'];
    if (icaoInicial !== undefined && icaoInicial.trim() !== '') {
      const codigo = icaoInicial.trim().toUpperCase();
      await evaluar(
        ventana,
        `(() => {
          const selector = document.querySelector('#selector-aeropuerto');
          if (![...selector.options].some((opcion) => opcion.value === ${JSON.stringify(codigo)})) {
            throw new Error('Aeropuerto no disponible en el selector: ' + ${JSON.stringify(codigo)});
          }
          selector.value = ${JSON.stringify(codigo)};
          selector.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        })()`,
      );
      await esperarOperacion(
        ventana,
        'selección del aeropuerto inicial',
        "document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /stands cargados de|No hay stands guardados|Error al cargar/.test(linea.textContent ?? ''))",
      );
      console.log(`[diagnostico:aeropuerto-inicial]\n${await volcarEstado(ventana)}`);
    }

    // 1. Cargar AIP desde archivo (ruta fijada por STANDDECK_DIAGNOSTICO_AIP).
    if (rutaDeDiagnostico('aip') !== null) {
      await clic(ventana, '#boton-cargar-aip-archivo');
      await esperarOperacion(ventana, 'carga de AIP por archivo', FIN_CARGA_AIP);
      console.log(`[diagnostico:aip-archivo]\n${await volcarEstado(ventana)}`);
    }

    // 2. Cargar AIP desde URL real (STANDDECK_DIAGNOSTICO_AIP_URL).
    const url = process.env['STANDDECK_DIAGNOSTICO_AIP_URL'];
    if (url !== undefined && url.trim() !== '') {
      await clic(ventana, '#boton-cargar-aip-url');
      await esperar(ventana, 'diálogo de URL abierto', "document.querySelector('#dialogo-url')?.open === true", 5000);
      await evaluar(
        ventana,
        `(() => {
          document.querySelector('#url-aip').value = ${JSON.stringify(url)};
          document.querySelector('#form-url').requestSubmit();
          return true;
        })()`,
      );
      await esperarOperacion(ventana, 'carga de AIP por URL', FIN_CARGA_AIP);
      console.log(`[diagnostico:aip-url]\n${await volcarEstado(ventana)}`);

      // 2c. URL recordada y recarga con un clic (STANDDECK_DIAGNOSTICO_RECARGAR_URL=1).
      if (process.env['STANDDECK_DIAGNOSTICO_RECARGAR_URL'] === '1') {
        const recordada = await evaluar(
          ventana,
          `(async () => JSON.stringify({
            icao: document.querySelector('#selector-aeropuerto')?.value ?? '',
            recargarDeshabilitado: document.querySelector('#boton-recargar-aip')?.disabled ?? null,
            urls: await window.standdeck.obtenerUrlsAip(document.querySelector('#selector-aeropuerto')?.value ?? ''),
          }))()`,
        );
        console.log(`[diagnostico:url-recordada] ${String(recordada)}`);
        await clic(ventana, '#boton-recargar-aip');
        await esperarOperacion(ventana, 'recarga de AIP desde la URL recordada', FIN_CARGA_AIP);
        console.log(`[diagnostico:recargar-url]\n${await volcarEstado(ventana)}`);
      }
    }

    // 2b. Revisión de cambios del AIP (STANDDECK_DIAGNOSTICO_REVISION=aplicar|cancelar|marcar-todo).
    const modoRevision = (process.env['STANDDECK_DIAGNOSTICO_REVISION'] ?? '').trim().toLowerCase();
    const revisionAbierta =
      (await evaluar(ventana, "document.querySelector('#dialogo-revision')?.open === true")) === true;
    if (revisionAbierta) {
      console.log(`[diagnostico:revision-dialogo]\n${await volcarEstado(ventana)}`);
      if (modoRevision !== '') {
        if (modoRevision === 'cancelar') {
          await clic(ventana, '#revision-cancelar');
        } else {
          if (modoRevision === 'marcar-todo') await clic(ventana, '#revision-marcar-todo');
          await clic(ventana, '#revision-aplicar');
        }
        await esperarOperacion(ventana, 'revisión del AIP', FIN_REVISION, 20000);
        console.log(`[diagnostico:revision]\n${await volcarEstado(ventana)}`);
      }
    }

    // 3. Importar GRPlugin (ruta fijada por STANDDECK_DIAGNOSTICO_GRPLUGIN).
    if (rutaDeDiagnostico('grplugin') !== null) {
      await clic(ventana, '#boton-importar-grplugin');
      await esperar(ventana, 'diálogo de GRPlugin abierto', "document.querySelector('#dialogo-grplugin')?.open === true", 10000);
      console.log(`[diagnostico:grplugin-dialogo]\n${await volcarEstado(ventana)}`);

      const icaos = process.env['STANDDECK_DIAGNOSTICO_ICAOS'];
      if (icaos !== undefined && icaos.trim() !== '') {
        const lista = icaos
          .split(',')
          .map((codigo) => codigo.trim().toUpperCase())
          .filter((codigo) => codigo !== '');
        await evaluar(
          ventana,
          `(() => {
            const deseados = new Set(${JSON.stringify(lista)});
            for (const casilla of document.querySelectorAll('#grplugin-icaos input[type=checkbox]')) {
              casilla.checked = deseados.has(casilla.value);
            }
            return true;
          })()`,
        );
      }

      const estrategia = process.env['STANDDECK_DIAGNOSTICO_ESTRATEGIA'];
      if (estrategia !== undefined && ['fusionar', 'reemplazar', 'solo-nuevos'].includes(estrategia.trim())) {
        await clic(ventana, `#grplugin-estrategia-${estrategia.trim()}`);
      }

      await clic(ventana, '#grplugin-importar');
      await esperarOperacion(ventana, 'importación GRPlugin', FIN_IMPORTACION);
      console.log(`[diagnostico:grplugin]\n${await volcarEstado(ventana)}`);
    }

    // 4. Sincronía lista ↔ mapa, si hay stands cargados.
    const hayStands = (await evaluar(ventana, "document.querySelectorAll('#lista-cuerpo tr').length > 0")) === true;
    if (hayStands) {
      const interaccion = await evaluar(
        ventana,
        `(() => {
          const fila = document.querySelector('#lista-cuerpo tr:nth-child(5)');
          const idFila = fila?.dataset.id ?? null;
          fila?.click();
          const filaActivaTrasFila = document.querySelector('#lista-cuerpo tr.seleccionada');
          const trasFila = {
            filaSeleccionada: idFila !== null && filaActivaTrasFila?.dataset.id === idFila,
            marcadoresSeleccionados: document.querySelectorAll('.stand-marker--seleccionado').length,
          };
          const otroMarcador = document.querySelectorAll('.stand-marker')[8];
          otroMarcador?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          const filaActivaTrasMarcador = document.querySelector('#lista-cuerpo tr.seleccionada');
          return JSON.stringify({
            trasFila,
            trasMarcador: {
              marcadoresSeleccionados: document.querySelectorAll('.stand-marker--seleccionado').length,
              filaSeleccionada: idFila !== null && filaActivaTrasMarcador?.dataset.id !== idFila,
              popupsAbiertos: document.querySelectorAll('.leaflet-popup').length,
              botonEliminarEnPopup: document.querySelectorAll('.leaflet-popup [data-accion="eliminar-stand"]').length,
              botonEditarEnPopup: document.querySelectorAll('.leaflet-popup [data-accion="editar-stand"]').length,
            },
          }, null, 2);
        })()`,
      );
      console.log(`[diagnostico:interaccion] ${String(interaccion)}`);
    }

    // 4b. Edición masiva (STANDDECK_DIAGNOSTICO_MASIVO=lista|rectangulo|ambos).
    await ejecutarDiagnosticoMasiva(ventana, hayStands, {
      evaluar,
      volcarEstado,
      esperar,
      esperarOperacion,
      clic,
      finMasiva: FIN_MASIVA,
      resumenUsosGuardados,
    });

    // 4c. Filtros (STANDDECK_DIAGNOSTICO_FILTROS=1): prueba varios filtros y limpia.
    if (hayStands && process.env['STANDDECK_DIAGNOSTICO_FILTROS'] === '1') {
      const prueba = await evaluar(
        ventana,
        `(() => {
          const cambiar = (id, valor) => {
            const select = document.getElementById(id);
            if (!(select instanceof HTMLSelectElement)) throw new Error('No existe ' + id);
            select.value = valor;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const escribir = (id, valor) => {
            const input = document.getElementById(id);
            if (!(input instanceof HTMLInputElement)) throw new Error('No existe ' + id);
            input.value = valor;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          };
          const estados = [];
          const guardar = (paso) => estados.push({
            paso,
            filtros: {
              schengen: document.getElementById('filtro-schengen')?.value ?? '',
              wtc: document.getElementById('filtro-wtc')?.value ?? '',
              use: document.getElementById('filtro-use')?.value ?? '',
              prioridad: document.getElementById('filtro-prioridad')?.value ?? '',
              callsign: document.getElementById('filtro-callsign')?.value ?? '',
              notAdep: document.getElementById('filtro-notadep')?.value ?? '',
            },
            filas: document.querySelectorAll('#lista-cuerpo tr').length,
            marcadores: document.querySelectorAll('.stand-marker').length,
            contador: document.querySelector('#lista-contador')?.textContent ?? '',
          });
          guardar('sin-filtros');
          cambiar('filtro-prioridad', '0');
          guardar('prioridad-0');
          cambiar('filtro-prioridad', '');
          cambiar('filtro-wtc', 'M');
          guardar('wtc-m');
          cambiar('filtro-wtc', '');
          cambiar('filtro-use', 'H');
          guardar('use-h');
          cambiar('filtro-use', '');
          cambiar('filtro-schengen', 'schengen');
          guardar('schengen');
          cambiar('filtro-schengen', '');
          cambiar('filtro-schengen', 'non-schengen');
          guardar('no-schengen');
          cambiar('filtro-schengen', '');
          escribir('filtro-callsign', 'ryr');
          guardar('callsign-ryr');
          escribir('filtro-callsign', '');
          escribir('filtro-notadep', 'EG');
          guardar('notadep-eg');
          escribir('filtro-notadep', '   ');
          guardar('notadep-espacios');
          document.getElementById('filtro-limpiar')?.click();
          guardar('limpiar');
          return JSON.stringify(estados);
        })()`,
      );
      console.log(`[diagnostico:filtros] ${String(prueba)}`);
    }

    // 4d. Mejoras 1 a 8 (STANDDECK_DIAGNOSTICO_MEJORAS=1).
    await ejecutarDiagnosticoMejoras(ventana, hayStands, {
      evaluar,
      volcarEstado,
      esperar,
      esperarOperacion,
      clic,
      finEdicion: FIN_EDICION,
    });
    await ejecutarDiagnosticoSaludError(ventana, hayStands, {
      evaluar,
      volcarEstado,
      esperar,
      esperarOperacion,
      clic,
      finEdicion: FIN_EDICION,
    });
    await ejecutarDiagnosticoEditor(ventana, hayStands, {
      evaluar,
      volcarEstado,
      esperar,
      esperarOperacion,
      clic,
      finEdicion: FIN_EDICION,
    });

    // 4e. Base de datos FAA de aeronaves (STANDDECK_DIAGNOSTICO_AIRCRAFT_DB=1).
    await ejecutarDiagnosticoAircraftDb(ventana, {
      evaluar,
      volcarEstado,
      esperar,
      clic,
    });

    // 5. Editar un stand con el editor individual (STANDDECK_DIAGNOSTICO_EDITAR_STAND=1).
    if (hayStands && process.env['STANDDECK_DIAGNOSTICO_EDITAR_STAND'] === '1') {
      const designador = await evaluar(
        ventana,
        `(() => {
          const fila = document.querySelector('#lista-cuerpo tr:nth-child(3)');
          if (fila === null) return null;
          const boton = fila.querySelector('[data-accion="editar"]');
          if (boton === null) throw new Error('No hay botón de editar en la fila');
          boton.click();
          return (fila.querySelector('.col-designador')?.textContent ?? '').trim();
        })()`,
      );
      await esperar(ventana, 'diálogo de edición abierto', "document.querySelector('#dialogo-editar')?.open === true", 5000);
      console.log(`[diagnostico:editar-dialogo] designador=${String(designador)}\n${await volcarEstado(ventana)}`);
      await evaluar(
        ventana,
        `(() => {
          const set = (id, valor) => {
            const elemento = document.getElementById(id);
            if (elemento === null) throw new Error('No existe el campo ' + id);
            elemento.value = valor;
          };
          const elegir = (nombre, valor) => {
            const radio = document.querySelector('input[type="radio"][name="' + nombre + '"][value="' + valor + '"]');
            if (!(radio instanceof HTMLInputElement)) throw new Error('No existe la opción ' + nombre + '=' + valor);
            if (!radio.checked) radio.click();
          };
          const marcarLetras = (grupo, valores) => {
            for (const casilla of document.querySelectorAll('input[type="checkbox"][data-grupo="' + grupo + '"]')) {
              if (!(casilla instanceof HTMLInputElement)) continue;
              const activa = valores.includes(casilla.value);
              if (casilla.checked !== activa) casilla.click();
            }
          };
          set('ed-rampa', 'EDITADA');
          elegir('ed-priority', '2');
          marcarLetras('ed-use', 'C');
          marcarLetras('ed-wtc', 'LM');
          set('ed-schengen', 'schengen');
          set('ed-adep', 'LEMD, LEMG');
          set('ed-atyp', 'A320, B738');
          set('ed-remarks', 'STS/STATE:VIP');
          set('ed-wingspan-max', '36.5');
          elegir('ed-code-max', 'C');
          set('ed-heading-grados', '90');
          document.getElementById('ed-manual').checked = true;
          document.getElementById('ed-anadir-bloqueo').click();
          const fila = document.querySelector('#ed-bloqueos .editor-fila:last-child');
          fila.querySelector('[data-campo="stands"]').value = 'Z1,Z2';
          fila.querySelector('[data-campo="wingspan"]').value = '36.5';
          fila.querySelector('[data-campo="length"]').value = '45';
          document.getElementById('form-editar').requestSubmit();
          return true;
        })()`,
      );
      await esperarOperacion(ventana, 'guardado del stand editado', FIN_EDICION);
      console.log(`[diagnostico:editar-stand]\n${await volcarEstado(ventana)}`);
    }

    // 6. Eliminar un stand con la tecla Supr (STANDDECK_DIAGNOSTICO_ELIMINAR_STAND=1).
    if (hayStands && process.env['STANDDECK_DIAGNOSTICO_ELIMINAR_STAND'] === '1') {
      const designador = await evaluar(
        ventana,
        `(() => {
          const fila = document.querySelector('#lista-cuerpo tr:nth-child(3)');
          if (fila === null) return null;
          fila.click();
          const texto = fila.querySelector('.col-designador')?.textContent ?? '';
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
          return texto.trim();
        })()`,
      );
      await esperar(ventana, 'diálogo de confirmación de borrado', "document.querySelector('#dialogo-confirmar')?.open === true", 5000);
      console.log(`[diagnostico:confirmar-stand] designador=${String(designador)}\n${await volcarEstado(ventana)}`);
      await clic(ventana, '#confirmar-aceptar');
      await esperarOperacion(ventana, 'eliminación del stand', FIN_ELIMINAR_STAND);
      console.log(`[diagnostico:eliminar-stand]\n${await volcarEstado(ventana)}`);
    }

    // 7. Exportar a GRPlugin (STANDDECK_DIAGNOSTICO_EXPORTAR=1).
    if (hayStands && process.env['STANDDECK_DIAGNOSTICO_EXPORTAR'] === '1') {
      await clic(ventana, '#boton-exportar-grplugin');
      await esperarOperacion(ventana, 'exportación GRPlugin', FIN_EXPORTACION);
      console.log(`[diagnostico:exportar]\n${await volcarEstado(ventana)}`);
    }

    // 7b. Exportar varios aeropuertos en un único fichero
    // (STANDDECK_DIAGNOSTICO_EXPORTAR_VARIOS=LEPA,LEMD y/o STANDDECK_DIAGNOSTICO_EXPORTAR_FIRS=LECB).
    const varios = (process.env['STANDDECK_DIAGNOSTICO_EXPORTAR_VARIOS'] ?? '').trim();
    const firsVarios = (process.env['STANDDECK_DIAGNOSTICO_EXPORTAR_FIRS'] ?? '').trim();
    if (varios !== '' || firsVarios !== '') {
      await clic(ventana, '#boton-exportar-varios');
      await esperar(
        ventana,
        'diálogo de exportación conjunta abierto',
        "document.querySelector('#dialogo-exportar-varios')?.open === true",
        10000,
      );
      await evaluar(
        ventana,
        `(() => {
          for (const casilla of document.querySelectorAll('#exportar-varios-lista input[type=checkbox]')) {
            if (casilla.checked) casilla.click();
          }
          const icaos = ${JSON.stringify(varios.split(',').map((v) => v.trim().toUpperCase()).filter((v) => v !== ''))};
          const firs = ${JSON.stringify(firsVarios.split(',').map((v) => v.trim().toUpperCase()).filter((v) => v !== ''))};
          for (const icao of icaos) {
            const casilla = document.getElementById('exportar-varios-icao-' + icao);
            if (!(casilla instanceof HTMLInputElement)) throw new Error('No existe el aeropuerto ' + icao);
            casilla.click();
          }
          for (const fir of firs) {
            const casilla = document.getElementById('exportar-varios-fir-' + fir);
            if (!(casilla instanceof HTMLInputElement)) throw new Error('No existe el FIR ' + fir);
            casilla.click();
          }
          return true;
        })()`,
      );
      console.log(`[diagnostico:exportar-varios-dialogo]\n${await volcarEstado(ventana)}`);
      await clic(ventana, '#exportar-varios-aceptar');
      await esperarOperacion(ventana, 'exportación conjunta GRPlugin', FIN_EXPORTACION_VARIOS, 30000);
      console.log(`[diagnostico:exportar-varios]\n${await volcarEstado(ventana)}`);
    }

    // 7c. Comprobar cambios del AIP de todos los aeropuertos (STANDDECK_DIAGNOSTICO_COMPROBAR_AIP=1).
    if (process.env['STANDDECK_DIAGNOSTICO_COMPROBAR_AIP'] === '1') {
      await clic(ventana, '#boton-comprobar-aip-todos');
      await esperar(
        ventana,
        'diálogo de comprobación del AIP abierto',
        "document.querySelector('#dialogo-comprobacion-aip')?.open === true || (document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /No hay aeropuertos con datos ni URL|No se pudo comprobar el AIP/.test(linea.textContent ?? '')))",
        120000,
      );
      console.log(`[diagnostico:comprobar-aip]\n${await volcarEstado(ventana)}`);
      const revisar = (process.env['STANDDECK_DIAGNOSTICO_REVISAR_AIP'] ?? '').trim().toUpperCase();
      if (revisar !== '') {
        await clic(ventana, `#comprobacion-lista button[data-icao="${revisar}"]`);
        await esperar(
          ventana,
          'revisión del AIP abierta tras la comprobación',
          "document.querySelector('#dialogo-revision')?.open === true || (document.body.dataset.cargando === 'false' && [...document.querySelectorAll('.registro__linea')].some((linea) => /no tiene cambios|No se pudo cargar|No hay URL del AIP/.test(linea.textContent ?? '')))",
          90000,
        );
        console.log(`[diagnostico:comprobar-aip-revisar]\n${await volcarEstado(ventana)}`);
        const revisionAbierta =
          (await evaluar(ventana, "document.querySelector('#dialogo-revision')?.open === true")) === true;
        if (revisionAbierta) {
          await clic(ventana, '#revision-cancelar');
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      const comprobacionAbierta =
        (await evaluar(ventana, "document.querySelector('#dialogo-comprobacion-aip')?.open === true")) === true;
      if (comprobacionAbierta) await clic(ventana, '#comprobacion-cerrar');
    }

    // 8. Reset del aeropuerto (STANDDECK_DIAGNOSTICO_RESET=1).
    if (hayStands && process.env['STANDDECK_DIAGNOSTICO_RESET'] === '1') {
      await clic(ventana, '#boton-resetear');
      await esperar(
        ventana,
        'diálogo de confirmación del reset',
        "document.querySelector('#dialogo-confirmar')?.open === true",
        5000,
      );
      console.log(`[diagnostico:confirmar-reset]\n${await volcarEstado(ventana)}`);
      await clic(ventana, '#confirmar-aceptar');
      await esperarOperacion(ventana, 'reset del aeropuerto', FIN_RESET);
      console.log(`[diagnostico:reset]\n${await volcarEstado(ventana)}`);
    }

    // 9. Eliminar todos los datos del aeropuerto (STANDDECK_DIAGNOSTICO_ELIMINAR_AEROPUERTO=1).
    if (process.env['STANDDECK_DIAGNOSTICO_ELIMINAR_AEROPUERTO'] === '1') {
      await clic(ventana, '#boton-eliminar-aeropuerto');
      await esperar(
        ventana,
        'diálogo de confirmación de borrado del aeropuerto',
        "document.querySelector('#dialogo-confirmar')?.open === true",
        5000,
      );
      console.log(`[diagnostico:confirmar-aeropuerto]\n${await volcarEstado(ventana)}`);
      await clic(ventana, '#confirmar-aceptar');
      await esperarOperacion(ventana, 'eliminación del aeropuerto', FIN_ELIMINAR_AEROPUERTO);
      console.log(`[diagnostico:eliminar-aeropuerto]\n${await volcarEstado(ventana)}`);
    }
  } catch (error) {
    console.error('[diagnostico] Error:', error);
  }
  app.quit();
}

function crearVentana(): BrowserWindow {
  const ventana = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0b1220',
    title: 'StandDeck',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: !modoDiagnostico,
    },
  });

  ventana.setMenuBarVisibility(false);
  ventana.once('ready-to-show', () => {
    if (!modoDiagnostico) ventana.show();
  });

  // Los enlaces externos (p. ej. atribución del mapa) se abren en el navegador.
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  ventana.webContents.on('will-navigate', (evento, url) => {
    if (url !== ventana.webContents.getURL()) {
      evento.preventDefault();
      void shell.openExternal(url);
    }
  });

  if (abrirDevTools) {
    ventana.webContents.once('did-finish-load', () => ventana.webContents.openDevTools({ mode: 'detach' }));
  }

  if (modoDiagnostico) {
    ventana.webContents.on('console-message', (evento) => {
      console.log(`[renderer:${evento.level}] ${evento.message}`);
    });
    ventana.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void ejecutarDiagnostico(ventana);
      }, 300);
    });
  }

  void ventana.loadFile(path.join(__dirname, '../renderer/index.html'));
  return ventana;
}

// Envía eventos de la base de aeronaves cuando la página ya está cargada (el
// renderer registra su escucha al iniciar la aplicación).
function enviarEventoAircraftDb(ventana: BrowserWindow, canal: string, datos: unknown): void {
  const enviar = (): void => {
    if (ventana.isDestroyed() || ventana.webContents.isDestroyed()) return;
    ventana.webContents.send(canal, datos);
  };
  const webContents = ventana.webContents;
  if (webContents.isLoading() || webContents.getURL() === '') {
    webContents.once('did-finish-load', enviar);
  } else {
    enviar();
  }
}

function enviarAvisoAircraftDb(ventana: BrowserWindow, aviso: AvisoActualizacionAircraftDb): void {
  enviarEventoAircraftDb(ventana, 'aircraft-db:update-available', aviso);
}

function enviarEstadoAircraftDb(ventana: BrowserWindow, estado: EstadoBaseAeronaves): void {
  enviarEventoAircraftDb(ventana, 'aircraft-db:estado', estado);
}

void app.whenReady().then(() => {
  if (avisoDatosPortable !== null) {
    dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Datos portables',
      message: 'No se pueden guardar los datos junto al ejecutable portable',
      detail: avisoDatosPortable,
    });
  }
  try {
    inicializarCarpetasDatos();
  } catch (error) {
    console.error('No se pudo crear la carpeta de datos:', error);
  }
  registrarIpc();
  const ventana = crearVentana();
  // Comprobación de la base de datos de aeronaves al arrancar: no bloquea la
  // ventana; el aviso de nueva versión se envía al renderer cuando termina.
  void comprobarAircraftDbAlArrancar(
    (aviso) => enviarAvisoAircraftDb(ventana, aviso),
    (estado) => enviarEstadoAircraftDb(ventana, estado),
  );

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) crearVentana();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
