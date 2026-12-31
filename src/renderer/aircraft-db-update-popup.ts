// Pop-up modal de nueva versión de la base de datos de aeronaves (FAA ACD).
// Permite actualizar ahora (con indicador de progreso y toast al terminar),
// posponer el aviso en esta sesión o no volver a avisar de esta versión.
import type { VersionInfo } from '../shared/aircraft-db';
import type { TipoToast } from './toast';
import { mensajeDeError } from './util';

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

function formatearFecha(fecha: string | null | undefined): string {
  if (fecha === null || fecha === undefined || fecha.trim() === '') return 'No disponible';
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  const valor =
    coincidencia !== null
      ? new Date(Number(coincidencia[1]), Number(coincidencia[2]) - 1, Number(coincidencia[3]))
      : new Date(fecha);
  if (Number.isNaN(valor.getTime())) return fecha;
  return valor.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
}

export class PopupActualizacionAircraftDb {
  private readonly dialogo: HTMLDialogElement;
  private readonly fechaLocal: HTMLElement;
  private readonly fechaRemota: HTMLElement;
  private readonly progreso: HTMLElement;
  private readonly error: HTMLElement;
  private readonly noAvisar: HTMLInputElement;
  private readonly botonActualizar: HTMLButtonElement;
  private readonly botonMasTarde: HTMLButtonElement;
  private readonly notificar: (mensaje: string, tipo: TipoToast) => void;
  private versionRemota: VersionInfo | null = null;
  private ocupado = false;
  private avisadoEnSesion = false;

  constructor(
    dialogo: HTMLDialogElement,
    notificar: (mensaje: string, tipo: TipoToast) => void,
  ) {
    this.dialogo = dialogo;
    this.notificar = notificar;
    this.fechaLocal = obtenerElemento(dialogo, '#aircraft-db-fecha-local');
    this.fechaRemota = obtenerElemento(dialogo, '#aircraft-db-fecha-remota');
    this.progreso = obtenerElemento(dialogo, '#aircraft-db-progreso');
    this.error = obtenerElemento(dialogo, '#aircraft-db-error');
    this.noAvisar = obtenerElemento<HTMLInputElement>(dialogo, '#aircraft-db-no-avisar');
    this.botonActualizar = obtenerElemento<HTMLButtonElement>(dialogo, '#aircraft-db-actualizar');
    this.botonMasTarde = obtenerElemento<HTMLButtonElement>(dialogo, '#aircraft-db-mas-tarde');

    this.botonActualizar.addEventListener('click', () => void this.alActualizar());
    this.botonMasTarde.addEventListener('click', () => this.alMasTarde());
    // Mientras se descarga no se puede cerrar con Esc.
    this.dialogo.addEventListener('cancel', (evento) => {
      if (this.ocupado) evento.preventDefault();
    });
    this.dialogo.addEventListener('close', () => {
      this.versionRemota = null;
      this.ocupado = false;
    });
  }

  // Muestra el aviso una sola vez por sesión. Devuelve true si se abrió.
  mostrar(versionRemota: VersionInfo, versionLocal: VersionInfo | null): boolean {
    if (this.avisadoEnSesion) return false;
    this.avisadoEnSesion = true;
    this.versionRemota = versionRemota;
    this.fechaLocal.textContent = formatearFecha(versionLocal?.fechaActualizacion);
    this.fechaRemota.textContent = formatearFecha(versionRemota.fechaActualizacion);
    this.noAvisar.checked = false;
    this.mostrarError(null);
    this.botonActualizar.textContent = 'Actualizar ahora';
    this.establecerOcupado(false);
    if (!this.dialogo.open) this.dialogo.showModal();
    this.botonActualizar.focus();
    return true;
  }

  private alMasTarde(): void {
    if (this.ocupado) return;
    const version = this.versionRemota;
    if (this.noAvisar.checked && version !== null) {
      void window.standdeck.aircraftDb.postpone(version).catch((error: unknown) => {
        this.notificar(`No se pudo guardar la preferencia: ${mensajeDeError(error)}`, 'aviso');
      });
    }
    this.dialogo.close();
  }

  private async alActualizar(): Promise<void> {
    if (this.ocupado) return;
    this.establecerOcupado(true);
    this.mostrarError(null);
    this.botonActualizar.textContent = 'Actualizando…';
    try {
      await window.standdeck.aircraftDb.update();
      this.dialogo.close();
      this.notificar('Base de datos de aeronaves actualizada', 'exito');
      const revisiones = await window.standdeck.aircraftDb.revisiones().catch(() => []);
      if (revisiones.length > 0) {
        this.notificar(
          `Hay ${revisiones.length} aeronave${revisiones.length === 1 ? '' : 's'} con datos nuevos de la FAA para revisar en «Consultar base…»`,
          'aviso',
        );
      }
    } catch (error) {
      this.establecerOcupado(false);
      this.botonActualizar.textContent = 'Reintentar';
      this.mostrarError(`No se pudo actualizar la base de datos: ${mensajeDeError(error)}`);
    }
  }

  private establecerOcupado(ocupado: boolean): void {
    this.ocupado = ocupado;
    this.progreso.hidden = !ocupado;
    this.botonActualizar.disabled = ocupado;
    this.botonMasTarde.disabled = ocupado;
    this.noAvisar.disabled = ocupado;
  }

  private mostrarError(mensaje: string | null): void {
    if (mensaje === null) {
      this.error.hidden = true;
      this.error.textContent = '';
    } else {
      this.error.textContent = mensaje;
      this.error.hidden = false;
    }
  }
}
