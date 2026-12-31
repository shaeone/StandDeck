// Diagnóstico de la base de datos FAA de aeronaves
// (STANDDECK_DIAGNOSTICO_AIRCRAFT_DB=1): espera la descarga inicial, resume la
// base local, prueba el pop-up de nueva versión ("Más tarde" y "Actualizar
// ahora" con toast) y la posposición por IPC. Si la base local es anterior a la
// FAA, usa el pop-up que abre la comprobación de arranque.
import type { BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AvisoActualizacionAircraftDb, VersionInfo } from '../shared/aircraft-db';
import { rutaAircraftDbLocal } from './aircraft-db';

export interface UtilidadesDiagnosticoAircraftDb {
  evaluar: (ventana: BrowserWindow, codigo: string) => Promise<unknown>;
  volcarEstado: (ventana: BrowserWindow) => Promise<string>;
  esperar: (ventana: BrowserWindow, descripcion: string, condicion: string, timeoutMs?: number) => Promise<void>;
  clic: (ventana: BrowserWindow, selector: string) => Promise<void>;
}

interface ArchivoAeronavesDiagnostico {
  version?: VersionInfo | null;
  pospuesta?: VersionInfo | null;
}

function leerArchivoAeronaves(rutaDb: string): ArchivoAeronavesDiagnostico | null {
  try {
    const datos: unknown = JSON.parse(fs.readFileSync(rutaDb, 'utf8'));
    if (typeof datos !== 'object' || datos === null) return null;
    return datos as ArchivoAeronavesDiagnostico;
  } catch {
    return null;
  }
}

function rutaLogAircraftDb(): string {
  return path.join(path.dirname(path.dirname(rutaAircraftDbLocal())), 'logs', 'aircraft-db.log');
}

async function esperarDescargaInicial(
  ventana: BrowserWindow,
  evaluar: UtilidadesDiagnosticoAircraftDb['evaluar'],
  rutaLog: string,
  timeoutMs: number,
): Promise<boolean> {
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    try {
      const lista =
        (await evaluar(ventana, '(async () => (await window.standdeck.aircraftDb.get()) !== null)()')) === true;
      if (lista) return true;
    } catch {
      // La ventana puede estar recargando; se reintenta.
    }
    try {
      if (fs.existsSync(rutaLog)) {
        const log = fs.readFileSync(rutaLog, 'utf8');
        if (log.includes('No se pudo descargar la base de datos inicial')) return false;
      }
    } catch {
      // Sin log disponible; se sigue esperando.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

export async function ejecutarDiagnosticoAircraftDb(
  ventana: BrowserWindow,
  utilidades: UtilidadesDiagnosticoAircraftDb,
): Promise<void> {
  if (process.env['STANDDECK_DIAGNOSTICO_AIRCRAFT_DB'] !== '1') return;
  const { evaluar, volcarEstado, esperar, clic } = utilidades;
  const rutaDb = rutaAircraftDbLocal();
  const rutaLog = rutaLogAircraftDb();
  const abierto = "document.querySelector('#dialogo-aircraft-db')?.open === true";

  const descargada = await esperarDescargaInicial(ventana, evaluar, rutaLog, 30000);
  const archivoInicial = leerArchivoAeronaves(rutaDb);
  console.log(
    `[diagnostico:aircraft-db-inicial] descargada=${descargada} db=${fs.existsSync(rutaDb)} version=${archivoInicial?.version != null}`,
  );
  if (!descargada) return;

  const resumen = await evaluar(
    ventana,
    `(async () => {
      const db = await window.standdeck.aircraftDb.get();
      const alias = typeof window.api?.aircraftDb?.get === 'function';
      const b738 = db?.B738 ?? null;
      const a320 = db?.A320 ?? null;
      const a388 = db?.A388 ?? null;
      return JSON.stringify({
        alias,
        registros: db ? Object.keys(db).length : 0,
        B738: b738,
        A320: a320 ? { wingspanM: a320.wingspanM, wingspanWithWingletsM: a320.wingspanWithWingletsM, lengthM: a320.lengthM, wtcIcao: a320.wtcIcao, mtowKg: a320.mtowKg } : null,
        A388: a388 ? { lengthM: a388.lengthM, wtcIcao: a388.wtcIcao, mtowKg: a388.mtowKg } : null,
      });
    })()`,
  );
  const versionLocal = archivoInicial?.version ?? null;
  console.log(`[diagnostico:aircraft-db-resumen] ${String(resumen)}`);
  console.log(`[diagnostico:aircraft-db-version] ${JSON.stringify(versionLocal)}`);
  if (versionLocal === null) return;

  let comprobacion: {
    hayActualizacion: boolean;
    versionRemota: VersionInfo;
    versionLocal: VersionInfo | null;
  } | null = null;
  try {
    comprobacion = JSON.parse(
      String(
        await evaluar(
          ventana,
          `(async () => JSON.stringify(await window.standdeck.aircraftDb.checkUpdate()))()`,
        ),
      ),
    ) as { hayActualizacion: boolean; versionRemota: VersionInfo; versionLocal: VersionInfo | null };
    console.log(`[diagnostico:aircraft-db-check] ${JSON.stringify(comprobacion)}`);
  } catch (error) {
    console.log(
      `[diagnostico:aircraft-db-check] error=${JSON.stringify(error instanceof Error ? error.message : String(error))}`,
    );
  }

  // 1. "Más tarde": si la base local es anterior, se usa el pop-up automático
  //    del arranque; si no, se simula una versión remota nueva.
  const avisoFalso: AvisoActualizacionAircraftDb = {
    versionRemota: {
      fechaActualizacion: '2099-01-01',
      urlDescarga: versionLocal.urlDescarga,
      etag: 'simulado',
    },
    versionLocal,
  };
  const porArranque = comprobacion?.hayActualizacion === true;
  if (porArranque) {
    await esperar(ventana, 'pop-up automático de actualización', abierto, 10000);
  } else {
    ventana.webContents.send('aircraft-db:update-available', avisoFalso);
    await esperar(ventana, 'pop-up de actualización abierto', abierto, 5000);
  }
  console.log(
    `[diagnostico:aircraft-db-popup] origen=${porArranque ? 'arranque' : 'simulado'}\n${await volcarEstado(ventana)}`,
  );

  // Sin red y con base local: el pop-up debe mostrar el error al actualizar y
  // dejar reintentar (Actualizar/Reintentar) o cancelar (Más tarde).
  if (comprobacion === null) {
    await clic(ventana, '#aircraft-db-actualizar');
    await esperar(
      ventana,
      'error de actualización en el pop-up',
      "document.querySelector('#dialogo-aircraft-db')?.open === true && document.querySelector('#aircraft-db-error')?.hidden === false && document.querySelector('#aircraft-db-actualizar')?.disabled === false && document.querySelector('#aircraft-db-mas-tarde')?.disabled === false",
      15000,
    );
    const estadoError = await evaluar(
      ventana,
      `(() => JSON.stringify({
        textoBoton: (document.querySelector('#aircraft-db-actualizar')?.textContent ?? '').trim(),
        error: (document.querySelector('#aircraft-db-error')?.textContent ?? '').trim(),
        progresoOculto: document.querySelector('#aircraft-db-progreso')?.hidden === true,
        masTardeTexto: (document.querySelector('#aircraft-db-mas-tarde')?.textContent ?? '').trim(),
      }))()`,
    );
    console.log(`[diagnostico:aircraft-db-error-actualizar] ${String(estadoError)}`);
    await clic(ventana, '#aircraft-db-mas-tarde');
    await esperar(
      ventana,
      'pop-up cerrado tras el error',
      "document.querySelector('#dialogo-aircraft-db')?.open !== true",
      3000,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    const log = fs.readFileSync(rutaLog, 'utf8');
    console.log(
      `[diagnostico:aircraft-db-offline] ${JSON.stringify({ errorEnLog: log.includes('No se pudo comprobar la versión') && log.includes('No se pudo actualizar la base de datos') })}`,
    );
    return;
  }

  if (!porArranque) {
    await evaluar(
      ventana,
      `(() => {
        const casilla = document.getElementById('aircraft-db-no-avisar');
        if (casilla instanceof HTMLInputElement) casilla.checked = true;
        return true;
      })()`,
    );
  }
  await clic(ventana, '#aircraft-db-mas-tarde');
  await esperar(
    ventana,
    'pop-up cerrado con Más tarde',
    "document.querySelector('#dialogo-aircraft-db')?.open !== true",
    3000,
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  const pospuesta = leerArchivoAeronaves(rutaDb)?.pospuesta ?? null;
  // Reenviar el aviso no debe reabrir el pop-up en la misma sesión.
  ventana.webContents.send('aircraft-db:update-available', avisoFalso);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const reabierto =
    (await evaluar(ventana, "document.querySelector('#dialogo-aircraft-db')?.open === true")) === true;
  console.log(
    `[diagnostico:aircraft-db-mas-tarde] ${JSON.stringify({
      pospuesta: pospuesta?.fechaActualizacion ?? null,
      reabiertoEnMismaSesion: reabierto,
    })}`,
  );

  // 2. Recargar la ventana (nueva sesión del pop-up) y pulsar "Actualizar ahora".
  const carga = new Promise<void>((resolve) => ventana.webContents.once('did-finish-load', () => resolve()));
  ventana.webContents.reload();
  await carga;
  await esperar(
    ventana,
    'recarga de la ventana',
    "document.body.dataset.cargando === 'false' && document.querySelectorAll('#selector-aeropuerto option').length > 0",
    10000,
  );
  ventana.webContents.send('aircraft-db:update-available', avisoFalso);
  await esperar(
    ventana,
    'pop-up de actualización abierto tras recargar',
    abierto,
    5000,
  );
  await clic(ventana, '#aircraft-db-actualizar');
  let estadoProgreso: string | null = null;
  const inicioProgreso = Date.now();
  while (Date.now() - inicioProgreso < 3000 && estadoProgreso === null) {
    const estado = await evaluar(
      ventana,
      `(() => {
        const dialogo = document.querySelector('#dialogo-aircraft-db');
        const progreso = document.querySelector('#aircraft-db-progreso');
        if (!(dialogo instanceof HTMLDialogElement) || !dialogo.open) return null;
        if (!(progreso instanceof HTMLElement) || progreso.hidden) return null;
        return JSON.stringify({
          progresoVisible: !progreso.hidden,
          textoBoton: (document.querySelector('#aircraft-db-actualizar')?.textContent ?? '').trim(),
          actualizarDeshabilitado: document.querySelector('#aircraft-db-actualizar')?.disabled ?? null,
          masTardeDeshabilitado: document.querySelector('#aircraft-db-mas-tarde')?.disabled ?? null,
          noAvisarDeshabilitado: document.querySelector('#aircraft-db-no-avisar')?.disabled ?? null,
        });
      })()`,
    );
    if (typeof estado === 'string') estadoProgreso = estado;
    else await new Promise((resolve) => setTimeout(resolve, 30));
  }
  console.log(`[diagnostico:aircraft-db-progreso] ${estadoProgreso ?? 'no-capturado'}`);
  await esperar(
    ventana,
    'actualización de la base de datos',
    "document.querySelector('#dialogo-aircraft-db')?.open !== true && [...document.querySelectorAll('.toast__texto')].some((toast) => (toast.textContent ?? '').includes('Base de datos de aeronaves actualizada'))",
    60000,
  );
  const trasActualizar = await evaluar(
    ventana,
    `(async () => {
      const db = await window.standdeck.aircraftDb.get();
      return JSON.stringify({
        registros: db ? Object.keys(db).length : 0,
        toasts: [...document.querySelectorAll('.toast__texto')].map((toast) => toast.textContent ?? ''),
      });
    })()`,
  );
  const archivoTrasActualizar = leerArchivoAeronaves(rutaDb);
  const versionFinal = archivoTrasActualizar?.version ?? versionLocal;
  console.log(
    `[diagnostico:aircraft-db-actualizar] ${String(trasActualizar)} pospuesta=${archivoTrasActualizar?.pospuesta != null} version=${versionFinal.fechaActualizacion}`,
  );

  // 2.b Barra de herramientas: refleja la base actualizada y permite forzar la
  //      descarga con su botón.
  const leerBarra = async (): Promise<string> =>
    String(
      await evaluar(
        ventana,
        `(() => JSON.stringify({
          texto: (document.querySelector('#aircraft-db-estado-texto')?.textContent ?? '').trim(),
          insignia: (document.querySelector('#aircraft-db-estado-insignia')?.textContent ?? '').trim(),
          boton: (document.querySelector('#boton-actualizar-aircraft-db')?.textContent ?? '').trim(),
          botonDeshabilitado: document.querySelector('#boton-actualizar-aircraft-db')?.disabled ?? null,
          spinnerOculto: document.querySelector('#aircraft-db-boton-spinner')?.hidden === true,
        }))()`,
      ),
    );
  await esperar(
    ventana,
    'barra de herramientas con la base actualizada',
    "document.querySelector('#aircraft-db-estado-insignia')?.textContent?.trim() === 'Actualizada' && /\\d+ aeronaves/.test(document.querySelector('#aircraft-db-estado-texto')?.textContent ?? '') && document.querySelector('#boton-actualizar-aircraft-db')?.disabled === false",
    5000,
  );
  console.log(`[diagnostico:aircraft-db-barra] ${await leerBarra()}`);
  await clic(ventana, '#boton-actualizar-aircraft-db');
  await esperar(
    ventana,
    'actualización forzada desde la barra de herramientas',
    "document.querySelector('#aircraft-db-estado-insignia')?.textContent?.trim() === 'Actualizada' && document.querySelector('#boton-actualizar-aircraft-db')?.disabled === false && document.querySelector('#aircraft-db-boton-spinner')?.hidden === true && [...document.querySelectorAll('.toast__texto')].some((toast) => (toast.textContent ?? '').trim() === 'Base de aeronaves actualizada')",
    60000,
  );
  console.log(`[diagnostico:aircraft-db-barra-forzada] ${await leerBarra()}`);

  // 3. Comprobación de versión y posposición reales por IPC.
  const versiones = await evaluar(
    ventana,
    `(async () => {
      const primera = await window.standdeck.aircraftDb.checkUpdate();
      await window.standdeck.aircraftDb.postpone(primera.versionRemota);
      const segunda = await window.standdeck.aircraftDb.checkUpdate();
      return JSON.stringify({
        primeraHayActualizacion: primera.hayActualizacion,
        fechaRemota: primera.versionRemota.fechaActualizacion,
        fechaLocal: primera.versionLocal?.fechaActualizacion ?? null,
        trasPosponerHayActualizacion: segunda.hayActualizacion,
      });
    })()`,
  );
  console.log(`[diagnostico:aircraft-db-versiones] ${String(versiones)}`);

  const lineas = fs.existsSync(rutaLog)
    ? fs
        .readFileSync(rutaLog, 'utf8')
        .trim()
        .split('\n')
        .filter((linea) => linea.trim() !== '')
        .map((linea) => {
          try {
            return JSON.parse(linea) as unknown;
          } catch {
            return linea;
          }
        })
    : [];
  console.log(`[diagnostico:aircraft-db-log] ${JSON.stringify(lineas)}`);
}
