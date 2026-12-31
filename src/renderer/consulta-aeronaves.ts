// Diálogo de consulta de la base de aeronaves: busca por código ICAO o por
// nombre (igual que el autocompletado de «Máx. aeronave»), muestra todos los
// datos de la aeronave y permite editarla o eliminarla con confirmación.
import {
  buscarAeronavesFaa,
  CAMPOS_COMPARACION_AERONAVE,
  type AircraftCharacteristics,
  type AircraftDatabase,
  type CampoRevisionAeronave,
  type DatosEdicionAeronave,
  type RevisionAeronave,
} from '../shared/aircraft-db';
import type { NivelLog } from './log';
import type { OpcionesConfirmacion } from './modales';
import type { TipoToast } from './toast';
import { escaparHtml, mensajeDeError } from './util';

export interface OpcionesConsultaAeronaves {
  notificar: (mensaje: string, tipo: TipoToast) => void;
  registrar: (mensaje: string, nivel: NivelLog) => void;
  confirmar: (opciones: OpcionesConfirmacion) => void;
  alCambiar: () => void;
}

function unElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

const SIN_DATO = 'Sin dato';
const WTC_ICAO_VALIDOS: ReadonlyArray<'L' | 'M' | 'H' | 'J'> = ['L', 'M', 'H', 'J'];

function formatearNumero(valor: number | null): string {
  if (valor === null || !Number.isFinite(valor)) return SIN_DATO;
  return valor.toLocaleString('es-ES', { maximumFractionDigits: 2 });
}

function formatearMedida(valor: number | null): string {
  return valor === null ? SIN_DATO : `${formatearNumero(valor)} m`;
}

function formatearTexto(valor: string | null | undefined): string {
  if (valor === null || valor === undefined || valor.trim() === '') return SIN_DATO;
  return valor.trim();
}

function nombreAeronave(aeronave: AircraftCharacteristics): string {
  const nombre = [aeronave.manufacturer, aeronave.model]
    .filter((parte) => parte.trim() !== '')
    .join(' ');
  return nombre === '' ? SIN_DATO : nombre;
}

function htmlDato(etiqueta: string, valor: string): string {
  return `<div class="consulta-aeronaves__dato"><dt>${escaparHtml(etiqueta)}</dt><dd>${escaparHtml(valor)}</dd></div>`;
}

function formatearCampoRevision(aeronave: AircraftCharacteristics, campo: CampoRevisionAeronave): string {
  switch (campo) {
    case 'manufacturer':
    case 'model':
    case 'wtcFaa':
      return formatearTexto(aeronave[campo]);
    case 'wtcIcao':
      return formatearTexto(aeronave.wtcIcao);
    case 'wingspanM':
    case 'wingspanWithWingletsM':
    case 'lengthM':
    case 'tailHeightM':
      return formatearMedida(aeronave[campo]);
    case 'mtowKg':
      return aeronave.mtowKg === null ? SIN_DATO : `${formatearNumero(aeronave.mtowKg)} kg`;
    case 'approachSpeedKt':
      return aeronave.approachSpeedKt === null
        ? SIN_DATO
        : `${formatearNumero(aeronave.approachSpeedKt)} kt`;
    default:
      return SIN_DATO;
  }
}

function etiquetaCampoRevision(campo: CampoRevisionAeronave): string {
  return CAMPOS_COMPARACION_AERONAVE.find((item) => item.campo === campo)?.etiqueta ?? campo;
}

export class DialogoConsultaAeronaves {
  private readonly dialogo: HTMLDialogElement;
  private readonly dialogoEditar: HTMLDialogElement;
  private readonly dialogoRevisar: HTMLDialogElement;
  private readonly buscador: HTMLInputElement;
  private readonly lista: HTMLElement;
  private readonly contador: HTMLElement;
  private readonly vacio: HTMLElement;
  private readonly ficha: HTMLElement;
  private readonly fichaCodigo: HTMLElement;
  private readonly fichaNombre: HTMLElement;
  private readonly datos: HTMLElement;
  private readonly botonEditar: HTMLButtonElement;
  private readonly botonEliminar: HTMLButtonElement;
  private readonly botonExportar: HTMLButtonElement;
  private readonly error: HTMLElement;
  private readonly botonCerrar: HTMLButtonElement;
  private readonly avisoRevisiones: HTMLElement;
  private readonly textoRevisiones: HTMLElement;
  private readonly botonRevisar: HTMLButtonElement;
  private readonly fichaRevision: HTMLElement;
  private readonly formEditar: HTMLFormElement;
  private readonly subtituloEditar: HTMLElement;
  private readonly campoFabricante: HTMLInputElement;
  private readonly campoModelo: HTMLInputElement;
  private readonly campoEnvergadura: HTMLInputElement;
  private readonly campoEnvergaduraWinglets: HTMLInputElement;
  private readonly campoLongitud: HTMLInputElement;
  private readonly campoAltura: HTMLInputElement;
  private readonly campoWtcIcao: HTMLSelectElement;
  private readonly campoWtcFaa: HTMLInputElement;
  private readonly campoMtow: HTMLInputElement;
  private readonly campoVelocidad: HTMLInputElement;
  private readonly errorEditar: HTMLElement;
  private readonly botonCancelarEditar: HTMLButtonElement;
  private readonly botonGuardarEditar: HTMLButtonElement;
  private readonly subtituloRevision: HTMLElement;
  private readonly cambiosRevision: HTMLElement;
  private readonly errorRevision: HTMLElement;
  private readonly botonRevisionCerrar: HTMLButtonElement;
  private readonly botonRevisionDescartar: HTMLButtonElement;
  private readonly botonRevisionAplicar: HTMLButtonElement;
  private readonly opciones: OpcionesConsultaAeronaves;
  private db: AircraftDatabase | null = null;
  private revisiones: Record<string, RevisionAeronave> = {};
  private seleccion: string | null = null;
  private editando: string | null = null;
  private revisando: string | null = null;
  private ocupado = false;
  private ocupadoRevision = false;
  private exportando = false;

  constructor(
    dialogo: HTMLDialogElement,
    dialogoEditar: HTMLDialogElement,
    dialogoRevisar: HTMLDialogElement,
    opciones: OpcionesConsultaAeronaves,
  ) {
    this.dialogo = dialogo;
    this.dialogoEditar = dialogoEditar;
    this.dialogoRevisar = dialogoRevisar;
    this.opciones = opciones;
    this.buscador = unElemento<HTMLInputElement>(dialogo, '#consulta-aeronaves-buscar');
    this.lista = unElemento(dialogo, '#consulta-aeronaves-lista');
    this.contador = unElemento(dialogo, '#consulta-aeronaves-contador');
    this.vacio = unElemento(dialogo, '#consulta-aeronaves-vacio');
    this.ficha = unElemento(dialogo, '#consulta-aeronaves-ficha');
    this.fichaCodigo = unElemento(dialogo, '#consulta-aeronaves-ficha-icao');
    this.fichaNombre = unElemento(dialogo, '#consulta-aeronaves-ficha-nombre');
    this.datos = unElemento(dialogo, '#consulta-aeronaves-datos');
    this.botonEditar = unElemento<HTMLButtonElement>(dialogo, '#consulta-aeronaves-editar');
    this.botonEliminar = unElemento<HTMLButtonElement>(dialogo, '#consulta-aeronaves-eliminar');
    this.botonExportar = unElemento<HTMLButtonElement>(dialogo, '#consulta-aeronaves-exportar');
    this.error = unElemento(dialogo, '#consulta-aeronaves-error');
    this.botonCerrar = unElemento<HTMLButtonElement>(dialogo, '#consulta-aeronaves-cerrar');
    this.avisoRevisiones = unElemento(dialogo, '#consulta-aeronaves-revisiones');
    this.textoRevisiones = unElemento(dialogo, '#consulta-aeronaves-revisiones-texto');
    this.botonRevisar = unElemento<HTMLButtonElement>(dialogo, '#consulta-aeronaves-revisar');
    this.fichaRevision = unElemento(dialogo, '#consulta-aeronaves-ficha-revision');

    this.formEditar = unElemento<HTMLFormElement>(dialogoEditar, '#form-editar-aeronave');
    this.subtituloEditar = unElemento(dialogoEditar, '#editar-aeronave-subtitulo');
    this.campoFabricante = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-fabricante');
    this.campoModelo = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-modelo');
    this.campoEnvergadura = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-envergadura');
    this.campoEnvergaduraWinglets = unElemento<HTMLInputElement>(
      dialogoEditar,
      '#editar-aeronave-envergadura-winglets',
    );
    this.campoLongitud = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-longitud');
    this.campoAltura = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-altura');
    this.campoWtcIcao = unElemento<HTMLSelectElement>(dialogoEditar, '#editar-aeronave-wtc-icao');
    this.campoWtcFaa = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-wtc-faa');
    this.campoMtow = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-mtow');
    this.campoVelocidad = unElemento<HTMLInputElement>(dialogoEditar, '#editar-aeronave-velocidad');
    this.errorEditar = unElemento(dialogoEditar, '#editar-aeronave-error');
    this.botonCancelarEditar = unElemento<HTMLButtonElement>(dialogoEditar, '#editar-aeronave-cancelar');
    this.botonGuardarEditar = unElemento<HTMLButtonElement>(dialogoEditar, '#editar-aeronave-guardar');

    this.subtituloRevision = unElemento(dialogoRevisar, '#revisar-aeronave-subtitulo');
    this.cambiosRevision = unElemento(dialogoRevisar, '#revisar-aeronave-cambios');
    this.errorRevision = unElemento(dialogoRevisar, '#revisar-aeronave-error');
    this.botonRevisionCerrar = unElemento<HTMLButtonElement>(dialogoRevisar, '#revisar-aeronave-cerrar');
    this.botonRevisionDescartar = unElemento<HTMLButtonElement>(dialogoRevisar, '#revisar-aeronave-descartar');
    this.botonRevisionAplicar = unElemento<HTMLButtonElement>(dialogoRevisar, '#revisar-aeronave-aplicar');

    this.buscador.addEventListener('input', () => this.renderizarLista());
    this.lista.addEventListener('click', (evento) => {
      const objetivo =
        evento.target instanceof Element ? evento.target.closest<HTMLElement>('[data-icao]') : null;
      const icao = objetivo?.dataset['icao'];
      if (icao !== undefined) this.seleccionar(icao);
    });
    this.botonCerrar.addEventListener('click', () => this.dialogo.close());
    this.botonEditar.addEventListener('click', () => this.abrirEdicion());
    this.botonEliminar.addEventListener('click', () => this.pedirEliminar());
    this.botonExportar.addEventListener('click', () => void this.exportarBase());
    this.botonRevisar.addEventListener('click', () => this.abrirRevision());
    this.botonRevisionCerrar.addEventListener('click', () => this.dialogoRevisar.close());
    this.botonRevisionDescartar.addEventListener('click', () => void this.resolverRevision(false));
    this.botonRevisionAplicar.addEventListener('click', () => void this.resolverRevision(true));
    this.dialogoRevisar.addEventListener('cancel', (evento) => {
      if (this.ocupadoRevision) evento.preventDefault();
    });
    this.dialogoRevisar.addEventListener('close', () => {
      this.revisando = null;
      this.ocupadoRevision = false;
      this.mostrarErrorRevision(null);
    });
    this.botonCancelarEditar.addEventListener('click', () => this.dialogoEditar.close());
    this.formEditar.addEventListener('submit', (evento) => {
      evento.preventDefault();
      void this.guardarEdicion();
    });
    this.dialogoEditar.addEventListener('close', () => {
      this.editando = null;
      this.mostrarErrorEditar(null);
    });
  }

  async abrir(): Promise<void> {
    if (this.dialogo.open) return;
    this.buscador.value = '';
    this.seleccion = null;
    this.db = null;
    this.revisiones = {};
    this.mostrarError(null);
    this.mostrarRevisiones();
    this.lista.replaceChildren();
    this.contador.textContent = 'Cargando…';
    this.ficha.hidden = true;
    this.fichaRevision.hidden = true;
    this.vacio.hidden = false;
    this.botonEditar.disabled = true;
    this.botonEliminar.disabled = true;
    this.botonExportar.disabled = true;
    this.dialogo.showModal();
    this.buscador.focus();
    try {
      const [db, revisiones] = await Promise.all([
        window.standdeck.aircraftDb.get(),
        window.standdeck.aircraftDb.revisiones().catch(() => [] as RevisionAeronave[]),
      ]);
      this.db = db;
      this.revisiones = this.mapearRevisiones(revisiones);
    } catch (error) {
      this.mostrarError(`No se pudo leer la base de aeronaves: ${mensajeDeError(error)}`);
      this.db = null;
      this.revisiones = {};
    }
    if (this.db === null) {
      this.mostrarError('No hay base de aeronaves local. Descárgala con «Actualizar base de aeronaves».');
      this.contador.textContent = '';
      this.vacio.hidden = false;
      this.botonExportar.disabled = true;
      this.mostrarRevisiones();
      return;
    }
    this.botonExportar.disabled = this.exportando;
    this.renderizarLista();
  }

  private aeronaveSeleccionada(): AircraftCharacteristics | null {
    if (this.db === null || this.seleccion === null) return null;
    return this.db[this.seleccion] ?? null;
  }

  private seleccionar(icao: string): void {
    if (this.db === null || this.db[icao] === undefined) return;
    this.seleccion = icao;
    for (const boton of this.lista.querySelectorAll<HTMLButtonElement>('[data-icao]')) {
      const activo = boton.dataset['icao'] === icao;
      boton.classList.toggle('consulta-aeronaves__item--activo', activo);
      boton.setAttribute('aria-pressed', String(activo));
    }
    this.mostrarDetalle(this.db[icao] ?? null);
  }

  private mapearRevisiones(lista: RevisionAeronave[]): Record<string, RevisionAeronave> {
    const mapa: Record<string, RevisionAeronave> = {};
    for (const revision of lista) mapa[revision.icaoCode] = revision;
    return mapa;
  }

  private async recargarRevisiones(): Promise<void> {
    try {
      this.revisiones = this.mapearRevisiones(await window.standdeck.aircraftDb.revisiones());
    } catch {
      // Se conserva la lista anterior.
    }
  }

  private mostrarRevisiones(): void {
    const total = Object.keys(this.revisiones).length;
    if (total === 0) {
      this.avisoRevisiones.hidden = true;
      this.textoRevisiones.textContent = '';
      return;
    }
    this.avisoRevisiones.hidden = false;
    this.textoRevisiones.textContent =
      total === 1
        ? '1 aeronave tiene datos nuevos de la FAA para revisar.'
        : `${total} aeronaves tienen datos nuevos de la FAA para revisar.`;
  }

  private renderizarLista(): void {
    const db = this.db;
    if (db === null) return;
    this.mostrarRevisiones();
    const resultados = buscarAeronavesFaa(this.buscador.value, db, Number.POSITIVE_INFINITY);
    const total = Object.keys(db).length;
    this.contador.textContent =
      resultados.length === total
        ? `${total} aeronave${total === 1 ? '' : 's'}`
        : `${resultados.length} de ${total} aeronave${total === 1 ? '' : 's'}`;
    if (resultados.length === 0) {
      this.seleccion = null;
      this.lista.innerHTML =
        '<p class="consulta-aeronaves__sin-resultados">Sin resultados. Prueba con otro código ICAO o nombre.</p>';
      this.mostrarDetalle(null);
      return;
    }
    if (this.seleccion === null || !resultados.some((aeronave) => aeronave.icaoCode === this.seleccion)) {
      this.seleccion = resultados[0]?.icaoCode ?? null;
    }
    this.lista.innerHTML = resultados
      .map((aeronave) => {
        const activo = aeronave.icaoCode === this.seleccion;
        const revisar = this.revisiones[aeronave.icaoCode] !== undefined;
        return `<button type="button" class="consulta-aeronaves__item${activo ? ' consulta-aeronaves__item--activo' : ''}" data-icao="${escaparHtml(aeronave.icaoCode)}" aria-pressed="${activo}">
          <span class="consulta-aeronaves__item-icao">${escaparHtml(aeronave.icaoCode)}</span>
          <span class="consulta-aeronaves__item-nombre">${escaparHtml(nombreAeronave(aeronave))}</span>
          ${revisar ? '<span class="consulta-aeronaves__item-aviso">Revisar</span>' : ''}
        </button>`;
      })
      .join('');
    this.mostrarDetalle(this.aeronaveSeleccionada());
  }

  private mostrarDetalle(aeronave: AircraftCharacteristics | null): void {
    if (aeronave === null) {
      this.vacio.hidden = false;
      this.ficha.hidden = true;
      this.fichaRevision.hidden = true;
      this.botonEditar.disabled = true;
      this.botonEliminar.disabled = true;
      return;
    }
    this.vacio.hidden = true;
    this.ficha.hidden = false;
    this.fichaRevision.hidden = this.revisiones[aeronave.icaoCode] === undefined;
    this.fichaCodigo.textContent = aeronave.icaoCode;
    this.fichaNombre.textContent = nombreAeronave(aeronave);
    this.datos.innerHTML = [
      htmlDato('Código ICAO', aeronave.icaoCode),
      htmlDato('Fabricante', formatearTexto(aeronave.manufacturer)),
      htmlDato('Modelo', formatearTexto(aeronave.model)),
      htmlDato('Envergadura sin winglets', formatearMedida(aeronave.wingspanM)),
      htmlDato('Envergadura con winglets', formatearMedida(aeronave.wingspanWithWingletsM)),
      htmlDato('Longitud', formatearMedida(aeronave.lengthM)),
      htmlDato('Altura de cola', formatearMedida(aeronave.tailHeightM)),
      htmlDato('WTC ICAO', formatearTexto(aeronave.wtcIcao)),
      htmlDato('WTC FAA', formatearTexto(aeronave.wtcFaa)),
      htmlDato(
        'MTOW',
        aeronave.mtowKg === null ? SIN_DATO : `${formatearNumero(aeronave.mtowKg)} kg`,
      ),
      htmlDato(
        'Velocidad de aproximación',
        aeronave.approachSpeedKt === null ? SIN_DATO : `${formatearNumero(aeronave.approachSpeedKt)} kt`,
      ),
      htmlDato('Versión de origen', formatearTexto(aeronave.sourceVersion)),
    ].join('');
    this.botonEditar.disabled = this.ocupado;
    this.botonEliminar.disabled = this.ocupado;
  }

  // --- Edición --------------------------------------------------------------

  private abrirEdicion(): void {
    const aeronave = this.aeronaveSeleccionada();
    if (aeronave === null || this.dialogoEditar.open) return;
    this.editando = aeronave.icaoCode;
    this.subtituloEditar.textContent = `Código ICAO ${aeronave.icaoCode}. La versión de origen (${formatearTexto(aeronave.sourceVersion)}) no cambia.`;
    this.campoFabricante.value = aeronave.manufacturer;
    this.campoModelo.value = aeronave.model;
    this.campoEnvergadura.value = this.valorCampo(aeronave.wingspanM);
    this.campoEnvergaduraWinglets.value = this.valorCampo(aeronave.wingspanWithWingletsM);
    this.campoLongitud.value = this.valorCampo(aeronave.lengthM);
    this.campoAltura.value = this.valorCampo(aeronave.tailHeightM);
    this.campoWtcIcao.value = aeronave.wtcIcao ?? '';
    this.campoWtcFaa.value = aeronave.wtcFaa ?? '';
    this.campoMtow.value = this.valorCampo(aeronave.mtowKg);
    this.campoVelocidad.value = this.valorCampo(aeronave.approachSpeedKt);
    this.mostrarErrorEditar(null);
    this.botonGuardarEditar.disabled = false;
    this.dialogoEditar.showModal();
    this.campoFabricante.focus();
  }

  private valorCampo(valor: number | null): string {
    return valor === null ? '' : String(valor);
  }

  private leerNumero(input: HTMLInputElement, etiqueta: string, errores: string[]): number | null {
    const texto = input.value.trim().replace(',', '.');
    if (texto === '') return null;
    const valor = Number(texto);
    if (!Number.isFinite(valor)) {
      errores.push(`${etiqueta} debe ser un número`);
      return null;
    }
    return valor;
  }

  private leerFormularioEdicion(): DatosEdicionAeronave | string {
    if (this.editando === null) return 'No hay una aeronave seleccionada';
    const errores: string[] = [];
    const wtcIcao = WTC_ICAO_VALIDOS.find((valor) => valor === this.campoWtcIcao.value) ?? null;
    const wtcFaa = this.campoWtcFaa.value.trim();
    const datos: DatosEdicionAeronave = {
      icaoCode: this.editando,
      manufacturer: this.campoFabricante.value.trim(),
      model: this.campoModelo.value.trim(),
      wingspanM: this.leerNumero(this.campoEnvergadura, 'La envergadura sin winglets', errores),
      wingspanWithWingletsM: this.leerNumero(
        this.campoEnvergaduraWinglets,
        'La envergadura con winglets',
        errores,
      ),
      lengthM: this.leerNumero(this.campoLongitud, 'La longitud', errores),
      tailHeightM: this.leerNumero(this.campoAltura, 'La altura de cola', errores),
      wtcIcao,
      wtcFaa: wtcFaa === '' ? null : wtcFaa,
      mtowKg: this.leerNumero(this.campoMtow, 'El MTOW', errores),
      approachSpeedKt: this.leerNumero(this.campoVelocidad, 'La velocidad de aproximación', errores),
    };
    return errores.length > 0 ? errores.join('. ') : datos;
  }

  private async guardarEdicion(): Promise<void> {
    if (this.editando === null || this.db === null || this.ocupado) return;
    const datos = this.leerFormularioEdicion();
    if (typeof datos === 'string') {
      this.mostrarErrorEditar(datos);
      return;
    }
    this.ocupado = true;
    this.botonGuardarEditar.disabled = true;
    this.mostrarErrorEditar(null);
    try {
      const actualizada = await window.standdeck.aircraftDb.editar(datos);
      this.db = { ...this.db, [actualizada.icaoCode]: actualizada };
      await this.recargarRevisiones();
      this.seleccion = actualizada.icaoCode;
      this.dialogoEditar.close();
      this.renderizarLista();
      this.lista
        .querySelector<HTMLElement>('.consulta-aeronaves__item--activo')
        ?.scrollIntoView({ block: 'nearest' });
      this.opciones.notificar(`Aeronave ${actualizada.icaoCode} actualizada`, 'exito');
      this.opciones.registrar(
        `Base de aeronaves: editada ${actualizada.icaoCode} (${nombreAeronave(actualizada)}).`,
        'info',
      );
      this.opciones.alCambiar();
    } catch (error) {
      this.mostrarErrorEditar(`No se pudo guardar la aeronave: ${mensajeDeError(error)}`);
    } finally {
      this.ocupado = false;
      this.botonGuardarEditar.disabled = false;
      this.mostrarDetalle(this.aeronaveSeleccionada());
    }
  }

  private mostrarErrorEditar(mensaje: string | null): void {
    if (mensaje === null) {
      this.errorEditar.hidden = true;
      this.errorEditar.textContent = '';
    } else {
      this.errorEditar.textContent = mensaje;
      this.errorEditar.hidden = false;
    }
  }

  // --- Borrado --------------------------------------------------------------

  private pedirEliminar(): void {
    const aeronave = this.aeronaveSeleccionada();
    if (aeronave === null || this.ocupado) return;
    const icao = aeronave.icaoCode;
    this.opciones.confirmar({
      titulo: 'Eliminar aeronave',
      mensaje: `¿Quieres eliminar ${icao} (${nombreAeronave(aeronave)}) de la base de aeronaves?\n\nLa aeronave dejará de aparecer en la consulta y en la búsqueda de «Máx. aeronave». Esta acción no se puede deshacer.`,
      textoConfirmar: 'Eliminar aeronave',
      destructivo: true,
      alConfirmar: () => {
        void this.eliminar(icao);
      },
    });
  }

  private async eliminar(icao: string): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    this.mostrarDetalle(this.aeronaveSeleccionada());
    try {
      await window.standdeck.aircraftDb.eliminar(icao);
      if (this.db !== null) {
        const copia: AircraftDatabase = { ...this.db };
        delete copia[icao];
        this.db = copia;
      }
      await this.recargarRevisiones();
      if (this.seleccion === icao) this.seleccion = null;
      this.mostrarError(null);
      this.renderizarLista();
      this.opciones.notificar(`Aeronave ${icao} eliminada`, 'exito');
      this.opciones.registrar(`Base de aeronaves: eliminada ${icao}.`, 'info');
      this.opciones.alCambiar();
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.mostrarError(`No se pudo eliminar la aeronave: ${mensaje}`);
      this.opciones.notificar(`No se pudo eliminar la aeronave: ${mensaje}`, 'error');
      this.opciones.registrar(`No se pudo eliminar la aeronave ${icao}: ${mensaje}`, 'error');
    } finally {
      this.ocupado = false;
      this.mostrarDetalle(this.aeronaveSeleccionada());
    }
  }

  // --- Revisión de datos de la FAA ------------------------------------------

  private codigosRevision(): string[] {
    return Object.keys(this.revisiones).sort((a, b) => a.localeCompare(b));
  }

  private abrirRevision(): void {
    if (this.db === null) return;
    const primera = this.codigosRevision()[0] ?? null;
    if (primera === null) return;
    this.revisando = primera;
    this.ocupadoRevision = false;
    this.mostrarErrorRevision(null);
    if (!this.dialogoRevisar.open) this.dialogoRevisar.showModal();
    this.mostrarRevisionActual();
  }

  private botonesRevision(ocupado: boolean): void {
    this.botonRevisionAplicar.disabled = ocupado;
    this.botonRevisionDescartar.disabled = ocupado;
    this.botonRevisionCerrar.disabled = ocupado;
  }

  private mostrarRevisionActual(): void {
    const db = this.db;
    if (db === null) {
      if (this.dialogoRevisar.open) this.dialogoRevisar.close();
      return;
    }
    let codigo = this.revisando;
    if (codigo === null || this.revisiones[codigo] === undefined) {
      codigo = this.codigosRevision()[0] ?? null;
      this.revisando = codigo;
    }
    if (codigo === null) {
      if (this.dialogoRevisar.open) this.dialogoRevisar.close();
      return;
    }
    const revision = this.revisiones[codigo];
    const actual = db[codigo];
    if (revision === undefined || actual === undefined) {
      if (this.dialogoRevisar.open) this.dialogoRevisar.close();
      return;
    }
    const restantes = this.codigosRevision().length;
    this.subtituloRevision.textContent = `${codigo} · ${nombreAeronave(actual)} · ${
      restantes === 1 ? '1 aviso pendiente' : `${restantes} avisos pendientes`
    }`;
    this.cambiosRevision.innerHTML = revision.campos
      .map((campo) => {
        const etiqueta = etiquetaCampoRevision(campo);
        const valorActual = formatearCampoRevision(actual, campo);
        const valorFaa = formatearCampoRevision(revision.propuesta, campo);
        return `<div class="revisar-aeronave__campo">
          <dt>${escaparHtml(etiqueta)}</dt>
          <dd>
            <span class="revisar-aeronave__valor"><span>Base actual</span>${escaparHtml(valorActual)}</span>
            <span class="revisar-aeronave__valor revisar-aeronave__valor--faa"><span>FAA (${escaparHtml(revision.version)})</span>${escaparHtml(valorFaa)}</span>
          </dd>
        </div>`;
      })
      .join('');
    this.botonRevisionAplicar.textContent = 'Aplicar datos FAA';
    this.botonRevisionDescartar.textContent = 'Descartar datos FAA';
    this.botonesRevision(this.ocupadoRevision);
  }

  private async resolverRevision(aplicar: boolean): Promise<void> {
    if (this.ocupadoRevision || this.revisando === null || this.db === null) return;
    const codigo = this.revisando;
    this.ocupadoRevision = true;
    this.botonesRevision(true);
    this.botonRevisionAplicar.textContent = aplicar ? 'Aplicando…' : 'Aplicar datos FAA';
    this.botonRevisionDescartar.textContent = aplicar ? 'Descartar datos FAA' : 'Descartando…';
    this.mostrarErrorRevision(null);
    try {
      this.db = await window.standdeck.aircraftDb.revisar(codigo, aplicar);
      await this.recargarRevisiones();
      this.seleccion = codigo;
      this.ocupadoRevision = false;
      this.opciones.notificar(
        aplicar ? `Datos de la FAA aplicados a ${codigo}` : `Datos actuales de ${codigo} conservados`,
        'exito',
      );
      this.opciones.registrar(
        `Base de aeronaves: revisión FAA de ${codigo} ${aplicar ? 'aplicada' : 'descartada'}.`,
        'info',
      );
      this.opciones.alCambiar();
      this.renderizarLista();
      if (this.codigosRevision().length === 0) {
        this.dialogoRevisar.close();
      } else {
        this.revisando = null;
        this.mostrarRevisionActual();
      }
    } catch (error) {
      this.ocupadoRevision = false;
      this.mostrarErrorRevision(`No se pudo guardar la revisión: ${mensajeDeError(error)}`);
      this.mostrarRevisionActual();
    }
  }

  private mostrarErrorRevision(mensaje: string | null): void {
    if (mensaje === null) {
      this.errorRevision.hidden = true;
      this.errorRevision.textContent = '';
    } else {
      this.errorRevision.textContent = mensaje;
      this.errorRevision.hidden = false;
    }
  }

  // --- Exportación ----------------------------------------------------------

  private async exportarBase(): Promise<void> {
    if (this.db === null || this.exportando) return;
    this.exportando = true;
    this.botonExportar.disabled = true;
    this.botonExportar.textContent = 'Exportando…';
    this.mostrarError(null);
    try {
      const resultado = await window.standdeck.aircraftDb.exportar();
      if (resultado !== null) {
        this.opciones.notificar(`Base de aeronaves exportada: ${resultado.fichero}`, 'exito');
        this.opciones.registrar(
          `Base de aeronaves exportada (${resultado.registros} aeronaves): ${resultado.ruta}.`,
          'info',
        );
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      this.mostrarError(`No se pudo exportar la base de aeronaves: ${mensaje}`);
      this.opciones.notificar(`No se pudo exportar la base de aeronaves: ${mensaje}`, 'error');
      this.opciones.registrar(`No se pudo exportar la base de aeronaves: ${mensaje}`, 'error');
    } finally {
      this.exportando = false;
      this.botonExportar.disabled = this.db === null;
      this.botonExportar.textContent = 'Exportar base…';
    }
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
