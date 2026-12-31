// Barra de herramientas con el estado de la base FAA de aeronaves y el botón
// para forzar su descarga y actualización.
import {
  resumirBaseAeronaves,
  type AircraftDatabase,
  type EstadoBaseAeronaves,
} from '../shared/aircraft-db';
import type { NivelLog } from './log';
import type { TipoToast } from './toast';
import { mensajeDeError } from './util';

function formatearFechaCorta(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso.trim() === '') return 'sin fecha';
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return coincidencia === null ? iso.trim() : `${coincidencia[3]}/${coincidencia[2]}/${coincidencia[1]}`;
}

export interface OpcionesBarraAeronaves {
  notificar: (mensaje: string, tipo: TipoToast) => void;
  registrar: (mensaje: string, nivel: NivelLog) => void;
}

export class BarraAeronaves {
  private readonly texto: HTMLElement;
  private readonly insignia: HTMLElement;
  private readonly boton: HTMLButtonElement;
  private readonly spinner: HTMLElement;
  private readonly textoBoton: HTMLElement;
  private readonly opciones: OpcionesBarraAeronaves;
  private db: AircraftDatabase | null = null;
  private estado: EstadoBaseAeronaves | null = null;
  private ocupado = false;
  private errorActualizacion: string | null = null;

  constructor(
    texto: HTMLElement,
    insignia: HTMLElement,
    boton: HTMLButtonElement,
    spinner: HTMLElement,
    textoBoton: HTMLElement,
    opciones: OpcionesBarraAeronaves,
  ) {
    this.texto = texto;
    this.insignia = insignia;
    this.boton = boton;
    this.spinner = spinner;
    this.textoBoton = textoBoton;
    this.opciones = opciones;
    this.boton.addEventListener('click', () => void this.actualizar());
  }

  // Carga la base local y el último estado conocido (arranque, recarga de la
  // ventana o actualización previa). Si el arranque sigue comprobando, el
  // evento onEstado de la aplicación actualizará la barra al terminar.
  async iniciar(): Promise<void> {
    this.pintar();
    const [db, estado] = await Promise.all([
      window.standdeck.aircraftDb.get().catch(() => null),
      window.standdeck.aircraftDb.estado().catch(() => null),
    ]);
    this.db = db;
    if (estado !== null) this.estado = estado;
    this.pintar();
  }

  recibirEstado(estado: EstadoBaseAeronaves): void {
    this.estado = estado;
    this.errorActualizacion = null;
    void window.standdeck.aircraftDb
      .get()
      .then((db) => {
        this.db = db;
        this.pintar();
      })
      .catch(() => this.pintar());
  }

  // Vuelve a leer la base local (por ejemplo, después de editar o eliminar una
  // aeronave desde la consulta) y actualiza el contador de la barra.
  async refrescar(): Promise<void> {
    try {
      this.db = await window.standdeck.aircraftDb.get();
    } catch {
      // Se conserva el estado anterior.
    }
    this.pintar();
  }

  private async actualizar(): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    this.errorActualizacion = null;
    this.pintar();
    try {
      const db = await window.standdeck.aircraftDb.update();
      const revisiones = await window.standdeck.aircraftDb.revisiones().catch(() => []);
      const estado = await window.standdeck.aircraftDb.estado().catch(() => null);
      this.db = db;
      const resumen = resumirBaseAeronaves(db);
      this.estado = estado ?? {
        fechaLocal: resumen.fecha,
        fechaRemota: null,
        hayActualizacion: false,
        actualizada: true,
      };
      this.opciones.registrar(
        `Base de aeronaves FAA actualizada: ${resumen.registros} aeronaves (${formatearFechaCorta(this.estado.fechaLocal ?? resumen.fecha)}).`,
        'info',
      );
      this.opciones.notificar('Base de aeronaves actualizada', 'exito');
      if (revisiones.length > 0) {
        this.opciones.notificar(
          `Hay ${revisiones.length} aeronave${revisiones.length === 1 ? '' : 's'} con datos nuevos de la FAA para revisar en «Consultar base…»`,
          'aviso',
        );
        this.opciones.registrar(
          `Base de aeronaves: ${revisiones.length} aeronave${revisiones.length === 1 ? '' : 's'} con datos de la FAA pendientes de revisar.`,
          'aviso',
        );
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.errorActualizacion = mensaje;
      this.opciones.registrar(`No se pudo actualizar la base de aeronaves: ${mensaje}`, 'error');
      this.opciones.notificar(`No se pudo actualizar la base de aeronaves: ${mensaje}`, 'error');
    } finally {
      this.ocupado = false;
      this.pintar();
    }
  }

  private pintar(): void {
    const resumen = resumirBaseAeronaves(this.db);
    const hayBase = this.db !== null;
    const estado = this.estado;

    if (hayBase) {
      const fechaMostrada = estado?.fechaLocal ?? resumen.fecha;
      this.texto.textContent = `${formatearFechaCorta(fechaMostrada)} · ${resumen.registros} aeronave${resumen.registros === 1 ? '' : 's'}`;
    } else {
      this.texto.textContent = estado === null ? 'Cargando…' : 'Sin base local';
    }

    let textoInsignia = 'Comprobando…';
    let claseInsignia = 'insignia--vacio';
    let tituloInsignia = 'Comprobando el estado de la base de aeronaves…';
    if (this.ocupado) {
      textoInsignia = 'Actualizando…';
      claseInsignia = 'insignia--datos';
      tituloInsignia = 'Descargando y procesando la base de datos FAA de aeronaves…';
    } else if (this.errorActualizacion !== null) {
      textoInsignia = 'Error al actualizar';
      claseInsignia = 'insignia--error';
      tituloInsignia = this.errorActualizacion;
    } else if (estado === null) {
      if (!hayBase) {
        textoInsignia = 'Descargando…';
        claseInsignia = 'insignia--datos';
        tituloInsignia = 'Descargando la base de datos FAA inicial…';
      }
    } else if (estado.actualizada === true) {
      textoInsignia = 'Actualizada';
      claseInsignia = 'insignia--ok';
      tituloInsignia = 'La base de aeronaves se acaba de actualizar.';
    } else if (estado.error !== undefined && estado.error !== '') {
      textoInsignia = 'Sin conexión';
      claseInsignia = 'insignia--error';
      tituloInsignia = estado.error;
    } else if (estado.hayActualizacion) {
      textoInsignia = 'Nueva versión disponible';
      claseInsignia = 'insignia--aviso';
      tituloInsignia = `Nueva versión FAA: ${formatearFechaCorta(estado.fechaRemota)} · instalada: ${formatearFechaCorta(estado.fechaLocal ?? resumen.fecha)}`;
    } else {
      textoInsignia = 'Al día';
      claseInsignia = 'insignia--ok';
      tituloInsignia = `No hay una versión más reciente en la FAA (${formatearFechaCorta(estado.fechaRemota ?? estado.fechaLocal ?? resumen.fecha)}).`;
    }
    this.insignia.textContent = textoInsignia;
    this.insignia.className = `insignia ${claseInsignia}`;
    this.insignia.title = tituloInsignia;

    this.boton.disabled = this.ocupado;
    this.spinner.hidden = !this.ocupado;
    this.textoBoton.textContent = this.ocupado
      ? 'Actualizando…'
      : hayBase
        ? 'Actualizar base de aeronaves'
        : 'Descargar base de aeronaves';
    this.boton.title = hayBase
      ? 'Fuerza la descarga y actualización de la base de datos FAA de aeronaves'
      : 'Descarga la base de datos FAA de aeronaves';
  }
}
