// Diálogo de revisión de cambios al recargar el AIP (Fase 3.5).
// Muestra los campos modificados, los stands nuevos y los que desaparecen del AIP,
// y aplica solo lo que el usuario marque. Los campos editados en la app llegan sin marcar.
import type { CampoAip, RevisionAip, SeleccionRevisionAip, StandAIP } from '../shared/types';
import { ETIQUETA_SALIDA } from '../shared/defaults';
import { escaparHtml } from './util';

export interface AccionesRevision {
  alAplicar: (seleccion: SeleccionRevisionAip) => void;
  alCancelar: () => void;
}

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

function valorHtml(valor: string): string {
  return valor === '' ? '<span class="vacio">—</span>' : escaparHtml(valor);
}

function resumenAlta(aip: StandAIP): string {
  const partes = [aip.rampa || '—', aip.maxAcft || '—', ETIQUETA_SALIDA[aip.salida]];
  return partes.map((parte) => escaparHtml(parte)).join(' · ');
}

export class DialogoRevision {
  private readonly dialogo: HTMLDialogElement;
  private readonly contenido: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly botonAplicar: HTMLButtonElement;
  private alAplicar: ((seleccion: SeleccionRevisionAip) => void) | null = null;
  private alCancelar: (() => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.contenido = obtenerElemento(dialogo, '#revision-contenido');
    this.error = obtenerElemento(dialogo, '#revision-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#revision-cancelar');
    this.botonAplicar = obtenerElemento<HTMLButtonElement>(dialogo, '#revision-aplicar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.botonAplicar.addEventListener('click', () => this.confirmar());

    this.contenido.addEventListener('click', (evento) => {
      const boton = evento.target instanceof Element ? evento.target.closest('button') : null;
      if (boton === null || boton.id === '') return;
      if (boton.id === 'revision-marcar-todo' || boton.id === 'revision-desmarcar-todo') {
        const marcar = boton.id === 'revision-marcar-todo';
        for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo]')) {
          casilla.checked = marcar;
        }
        this.actualizarContador();
      }
    });
    this.contenido.addEventListener('change', (evento) => {
      if (evento.target instanceof HTMLInputElement && evento.target.dataset['tipo'] !== undefined) {
        this.actualizarContador();
      }
    });

    // Esc o Cancelar descartan la revisión. Tras aplicar, alCancelar ya es null.
    this.dialogo.addEventListener('close', () => {
      const cancelar = this.alCancelar;
      this.alAplicar = null;
      this.alCancelar = null;
      cancelar?.();
    });
  }

  abrir(revision: RevisionAip, acciones: AccionesRevision): void {
    this.alAplicar = acciones.alAplicar;
    this.alCancelar = acciones.alCancelar;
    this.mostrarError(null);

    const totalCampos = revision.modificados.reduce((suma, stand) => suma + stand.cambios.length, 0);
    const partes: string[] = [];

    if (revision.modificados.length > 0) {
      const filas = revision.modificados
        .map((modificado) => {
          const filaConflicto = modificado.cambios.some((cambio) => cambio.conflicto);
          const cambios = modificado.cambios
            .map((cambio) => {
              const aviso = cambio.conflicto
                ? ' <span class="revision-aviso" title="El valor actual no viene del AIP anterior. Márcalo solo si quieres sustituirlo por el del AIP nuevo.">editado en la app</span>'
                : '';
              return `<label class="revision-cambio${cambio.conflicto ? ' revision-cambio--conflicto' : ''}">
                <input type="checkbox" data-tipo="campo" data-id="${escaparHtml(modificado.id)}" data-campo="${cambio.campo}" data-stand="${escaparHtml(modificado.designador)}"${cambio.conflicto ? '' : ' checked'} aria-label="Aplicar ${escaparHtml(cambio.etiqueta)} del stand ${escaparHtml(modificado.designador)}" />
                <span class="revision-campo">${escaparHtml(cambio.etiqueta)}:</span>
                <span class="revision-valor-grupo" title="Valor actual en la app">
                  <span class="revision-etiqueta">App</span>
                  <span class="revision-valor">${valorHtml(cambio.actual)}</span>
                </span>
                <span class="revision-flecha" aria-hidden="true">→</span>
                <span class="revision-valor-grupo" title="Valor del AIP nuevo (prevalece)">
                  <span class="revision-etiqueta revision-etiqueta--aip">AIP</span>
                  <span class="revision-valor revision-valor--nuevo">${valorHtml(cambio.nuevo)}</span>
                </span>${aviso}
              </label>`;
            })
            .join('');
          return `<tr class="revision-fila${filaConflicto ? ' revision-fila--conflicto' : ''}">
            <td class="revision-designador">${escaparHtml(modificado.designador)}</td>
            <td><div class="revision-cambios">${cambios}</div></td>
          </tr>`;
        })
        .join('');
      partes.push(`<h3>Campos modificados (${totalCampos} en ${revision.modificados.length} stands)</h3>
        <p class="dialogo__pista">Una línea por stand. Marca cada cambio que quieras aplicar: a la izquierda el valor actual en la app y a la derecha el del AIP nuevo, que prevalece.</p>
        <table class="revision-tabla">
          <thead><tr><th>Stand</th><th>Cambios (App → AIP nuevo; prevalece el AIP)</th></tr></thead>
          <tbody>${filas}</tbody>
        </table>`);
    }

    if (revision.altas.length > 0) {
      const items = revision.altas
        .map(
          (aip) => `<li><label><input type="checkbox" data-tipo="alta" value="${escaparHtml(aip.designador)}" checked /> <strong>${escaparHtml(aip.designador)}</strong> · ${resumenAlta(aip)}</label></li>`,
        )
        .join('');
      partes.push(`<h3>Nuevos en el AIP (${revision.altas.length})</h3>
        <ul class="revision-lista-simple">${items}</ul>`);
    }

    if (revision.bajas.length > 0) {
      const items = revision.bajas
        .map(
          (baja) => `<li><label><input type="checkbox" data-tipo="baja" value="${escaparHtml(baja.id)}" data-stand="${escaparHtml(baja.designador)}" checked /> <strong>${escaparHtml(baja.designador)}</strong></label></li>`,
        )
        .join('');
      partes.push(`<h3>Desaparecen del AIP (${revision.bajas.length})</h3>
        <p class="dialogo__pista">Venía del AIP y ya no está en el documento nuevo. Si no lo marcas, el stand se conserva tal cual. Los stands que solo vienen de GRPlugin no se incluyen.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }

    if (revision.omitidos > 0) {
      partes.push(
        `<p class="dialogo__pista">${revision.omitidos} stand(s) eliminados en la app siguen en el AIP: no se vuelven a añadir.</p>`,
      );
    }

    const totalNoDescifrables = revision.noDescifrables.length;
    if (totalNoDescifrables > 0) {
      const items = revision.noDescifrables
        .map(
          (entrada) =>
            `<li><strong>${escaparHtml(entrada.designador)}</strong> · no legible o descifrable: «${escaparHtml(entrada.texto)}»</li>`,
        )
        .join('');
      partes.push(`<h3>Incompatibilidades no descifrables (${totalNoDescifrables})</h3>
        <p class="dialogo__pista">El AIP incluye incompatibilidades condicionales que el parser no puede descifrar. Se omiten y no se importan; solo se importan los stands que sí se pueden leer.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }
    const notaNoDescifrables =
      totalNoDescifrables === 0
        ? ''
        : totalNoDescifrables === 1
          ? ' Además, <strong>1</strong> incompatibilidad condicional no descifrable se omite y no se importa.'
          : ` Además, <strong>${totalNoDescifrables}</strong> incompatibilidades condicionales no descifrables se omiten y no se importan.`;

    this.contenido.innerHTML = `
      <p id="revision-resumen" class="dialogo__texto">
        El AIP de <strong>${escaparHtml(revision.icao)}</strong> tiene ${revision.standsAip} stands; hay
        ${revision.standsActuales} guardados. Se han detectado <strong>${totalCampos}</strong> campos modificados
        en ${revision.modificados.length} stands, <strong>${revision.altas.length}</strong> stands nuevos y
        <strong>${revision.bajas.length}</strong> que desaparecen del AIP.${notaNoDescifrables} Todavía no se ha modificado nada.
      </p>
      <div class="revision-barra">
        <button type="button" id="revision-marcar-todo" class="boton boton--secundario">Marcar todo</button>
        <button type="button" id="revision-desmarcar-todo" class="boton boton--secundario">Desmarcar todo</button>
        <span id="revision-contador" class="revision-contador" aria-live="polite"></span>
      </div>
      <div id="revision-lista" class="revision-lista">${partes.join('')}</div>`;

    this.dialogo.showModal();
    this.actualizarContador();
    this.botonCancelar.focus();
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

  private actualizarContador(): void {
    const total = this.contenido.querySelectorAll('input[data-tipo]').length;
    const marcados = this.contenido.querySelectorAll('input[data-tipo]:checked').length;
    const contador = this.contenido.querySelector<HTMLElement>('#revision-contador');
    if (contador !== null) contador.textContent = `${marcados} de ${total} cambios marcados`;
    this.botonAplicar.disabled = marcados === 0;
  }

  private confirmar(): void {
    const campos = new Map<string, CampoAip[]>();
    for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>(
      'input[data-tipo="campo"]:checked',
    )) {
      const id = casilla.dataset['id'] ?? '';
      const campo = casilla.dataset['campo'] as CampoAip | undefined;
      if (id === '' || campo === undefined) continue;
      campos.set(id, [...(campos.get(id) ?? []), campo]);
    }
    const altas = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo="alta"]:checked'),
    ].map((casilla) => casilla.value);
    const bajas = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo="baja"]:checked'),
    ].map((casilla) => casilla.value);

    if (campos.size === 0 && altas.length === 0 && bajas.length === 0) {
      this.mostrarError('Marca al menos un cambio para aplicar. Para no aplicar nada, pulsa Cancelar.');
      return;
    }

    const accion = this.alAplicar;
    this.alAplicar = null;
    this.alCancelar = null;
    this.dialogo.close();
    accion?.({
      campos: [...campos.entries()].map(([id, lista]) => ({ id, campos: lista })),
      altas,
      bajas,
    });
  }
}
