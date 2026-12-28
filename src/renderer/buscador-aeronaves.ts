// Autocompletado del campo «Máx. aeronave»: busca por código ICAO o por nombre
// (fabricante y modelo) en la base de datos FAA y permite escribir libremente,
// incluidos valores en metros como «30 m».
import {
  buscarAeronavesFaa,
  type AircraftCharacteristics,
  type AircraftDatabase,
} from '../shared/aircraft-db';
import { escaparHtml } from './util';

export class BuscadorAeronaves {
  private readonly entrada: HTMLInputElement;
  private readonly lista: HTMLElement;
  private readonly listaId: string;
  private readonly maxSugerencias: number;
  private db: AircraftDatabase | null = null;
  private sugerencias: AircraftCharacteristics[] = [];
  private indice = -1;
  private abierto = false;
  private seleccionando = false;

  constructor(entrada: HTMLInputElement, lista: HTMLElement, maxSugerencias = 12) {
    this.entrada = entrada;
    this.lista = lista;
    this.listaId = lista.id;
    this.maxSugerencias = maxSugerencias;

    this.entrada.addEventListener('input', () => {
      if (this.seleccionando) return;
      if (this.abierto) this.refrescarLista();
      else this.abrirLista();
    });
    this.entrada.addEventListener('focus', () => this.abrirLista());
    this.entrada.addEventListener('keydown', (evento) => this.alPulsarTecla(evento));
    this.entrada.addEventListener('blur', () => this.cerrarLista());
    // Mantener el foco en el input al pulsar una sugerencia.
    this.lista.addEventListener('mousedown', (evento) => evento.preventDefault());
    this.lista.addEventListener('click', (evento) => {
      const objetivo =
        evento.target instanceof Element ? evento.target.closest<HTMLElement>('[data-indice]') : null;
      if (objetivo === null) return;
      const indice = Number(objetivo.dataset['indice']);
      if (Number.isInteger(indice)) this.seleccionar(indice);
    });
    this.lista.addEventListener('mousemove', (evento) => {
      const objetivo =
        evento.target instanceof Element ? evento.target.closest<HTMLElement>('[data-indice]') : null;
      if (objetivo === null) return;
      const indice = Number(objetivo.dataset['indice']);
      if (Number.isInteger(indice) && indice !== this.indice) this.marcarIndice(indice, false);
    });
  }

  actualizarDb(db: AircraftDatabase | null): void {
    this.db = db;
    if (db === null) {
      this.cerrarLista();
      return;
    }
    if (this.abierto || document.activeElement === this.entrada) this.abrirLista();
  }

  cerrar(): void {
    this.cerrarLista();
  }

  private abrirLista(): void {
    if (this.db === null || this.seleccionando) return;
    if (this.entrada.disabled || this.entrada.readOnly) return;
    this.abierto = true;
    this.refrescarLista();
  }

  private refrescarLista(): void {
    if (this.db === null) {
      this.cerrarLista();
      return;
    }
    this.sugerencias = buscarAeronavesFaa(this.entrada.value, this.db, this.maxSugerencias);
    this.indice = -1;
    if (this.sugerencias.length === 0) {
      this.cerrarLista();
      return;
    }
    this.lista.innerHTML = this.sugerencias
      .map((aeronave, indice) => {
        const nombre = [aeronave.manufacturer, aeronave.model].filter((parte) => parte !== '').join(' ');
        const envergadura = aeronave.wingspanWithWingletsM ?? aeronave.wingspanM;
        const dato = envergadura === null ? '' : `${envergadura} m`;
        return `<div class="editor-sugerencia" role="option" id="${this.listaId}-opcion-${indice}" data-indice="${indice}" aria-selected="false">
          <span class="editor-sugerencia__icao">${escaparHtml(aeronave.icaoCode)}</span>
          <span class="editor-sugerencia__nombre">${escaparHtml(nombre)}</span>
          <span class="editor-sugerencia__dato">${escaparHtml(dato)}</span>
        </div>`;
      })
      .join('');
    this.lista.hidden = false;
    this.entrada.setAttribute('aria-expanded', 'true');
    this.entrada.removeAttribute('aria-activedescendant');
  }

  private cerrarLista(): void {
    this.abierto = false;
    this.indice = -1;
    this.sugerencias = [];
    this.lista.hidden = true;
    this.lista.innerHTML = '';
    this.entrada.setAttribute('aria-expanded', 'false');
    this.entrada.removeAttribute('aria-activedescendant');
  }

  private marcarIndice(indice: number, desplazar: boolean): void {
    const opciones = this.lista.querySelectorAll<HTMLElement>('[data-indice]');
    if (indice < 0 || indice >= this.sugerencias.length) return;
    this.indice = indice;
    opciones.forEach((opcion, i) => opcion.setAttribute('aria-selected', String(i === indice)));
    this.entrada.setAttribute('aria-activedescendant', `${this.listaId}-opcion-${indice}`);
    if (desplazar) opciones[indice]?.scrollIntoView({ block: 'nearest' });
  }

  private alPulsarTecla(evento: KeyboardEvent): void {
    if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
      if (!this.abierto) this.abrirLista();
      if (!this.abierto || this.sugerencias.length === 0) return;
      evento.preventDefault();
      const paso = evento.key === 'ArrowDown' ? 1 : -1;
      let siguiente = this.indice + paso;
      if (siguiente < 0) siguiente = this.sugerencias.length - 1;
      if (siguiente >= this.sugerencias.length) siguiente = 0;
      this.marcarIndice(siguiente, true);
      return;
    }
    if (evento.key === 'Enter') {
      if (this.abierto && this.indice >= 0) {
        evento.preventDefault();
        this.seleccionar(this.indice);
      } else {
        this.cerrarLista();
      }
      return;
    }
    if (evento.key === 'Escape') {
      if (this.abierto) {
        evento.preventDefault();
        evento.stopPropagation();
        this.cerrarLista();
      }
      return;
    }
    if (evento.key === 'Tab') this.cerrarLista();
  }

  private seleccionar(indice: number): void {
    const aeronave = this.sugerencias[indice];
    if (aeronave === undefined) return;
    this.seleccionando = true;
    try {
      this.entrada.focus();
      this.entrada.value = aeronave.icaoCode;
      // Notifica al formulario (cambios vs originales, deshacer, etc.).
      this.entrada.dispatchEvent(new Event('input', { bubbles: true }));
      this.entrada.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      this.seleccionando = false;
    }
    this.cerrarLista();
  }
}
