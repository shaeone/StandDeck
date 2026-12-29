// Diálogo de revisión de cambios al recargar el AIP (Fase 3.5) y resumen de la
// importación inicial. Muestra los campos modificados, los stands nuevos y los
// que desaparecen del AIP, permite editar los valores AIP y los stands nuevos
// antes de aplicarlos e importa solo lo que el usuario marque.
import type {
  CambioCampoAip,
  CampoAip,
  EdicionCampoAip,
  EdicionStandAip,
  RevisionAip,
  SeleccionRevisionAip,
  StandAIP,
} from '../shared/types';
import { ETIQUETA_SALIDA, SALIDAS } from '../shared/defaults';
import { normalizarMaxAcft } from '../shared/aircraft-db';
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

function opcionesSalida(seleccionada: StandAIP['salida']): string {
  return SALIDAS.map(
    (salida) =>
      `<option value="${salida}"${salida === seleccionada ? ' selected' : ''}>${escaparHtml(ETIQUETA_SALIDA[salida])}</option>`,
  ).join('');
}

function salidaDeEtiqueta(etiqueta: string): StandAIP['salida'] {
  return SALIDAS.find((salida) => ETIQUETA_SALIDA[salida] === etiqueta) ?? 'desconocida';
}

// Control editable del valor AIP de un campo modificado.
function controlCambioAip(id: string, designador: string, cambio: CambioCampoAip): string {
  const datos = `data-edicion-campo="${cambio.campo}" data-id="${escaparHtml(id)}"`;
  const aria = `aria-label="${escaparHtml(`${cambio.etiqueta} del stand ${designador} (valor AIP)`)}"`;
  if (cambio.campo === 'salida') {
    return `<select ${datos} class="revision-entrada revision-entrada--cambio" ${aria}>${opcionesSalida(salidaDeEtiqueta(cambio.nuevo))}</select>`;
  }
  if (cambio.campo === 'posicion') {
    const [lat = '', lon = ''] = cambio.nuevo.split(',').map((parte) => parte.trim());
    return `<span class="revision-cambio__posicion">
      <input type="number" step="any" ${datos} data-posicion="lat" class="revision-entrada revision-entrada--coord" value="${escaparHtml(lat)}" ${aria} autocomplete="off" />
      <input type="number" step="any" ${datos} data-posicion="lon" class="revision-entrada revision-entrada--coord" value="${escaparHtml(lon)}" ${aria} autocomplete="off" />
    </span>`;
  }
  const ancho =
    cambio.campo === 'maxAcft'
      ? 'revision-entrada--max'
      : cambio.campo === 'incompatibilidades'
        ? 'revision-entrada--incomp'
        : 'revision-entrada--corta';
  const placeholder = cambio.campo === 'maxAcft' ? ' placeholder="ICAO o metros"' : '';
  return `<input type="text" ${datos} class="revision-entrada revision-entrada--cambio ${ancho}" value="${escaparHtml(cambio.nuevo)}"${placeholder} ${aria} autocomplete="off" />`;
}

// Fila editable de un stand nuevo en el resumen de la importación.
function filaAlta(aip: StandAIP): string {
  const designador = escaparHtml(aip.designador);
  return `<tr class="revision-alta" data-alta="${designador}">
    <td class="revision-alta__marca"><input type="checkbox" data-tipo="alta" value="${designador}" checked aria-label="Importar el stand ${designador}" /></td>
    <td class="revision-designador">${designador}</td>
    <td><input type="text" data-edicion="rampa" class="revision-entrada revision-entrada--corta" value="${escaparHtml(aip.rampa)}" aria-label="Rampa del stand ${designador}" autocomplete="off" /></td>
    <td><input type="text" data-edicion="maxAcft" class="revision-entrada revision-entrada--max" value="${escaparHtml(aip.maxAcft)}" placeholder="ICAO o metros" title="Solo código ICAO o medida en metros; con dos aeronaves se elige la mayor" aria-label="Máx. aeronave del stand ${designador}" autocomplete="off" /></td>
    <td><select data-edicion="salida" class="revision-entrada" aria-label="Salida del stand ${designador}">${opcionesSalida(aip.salida)}</select></td>
    <td><input type="text" data-edicion="incompatibilidades" class="revision-entrada revision-entrada--incomp" value="${escaparHtml(aip.incompatibilidades.join(', '))}" placeholder="Separados por comas" aria-label="Incompatibilidades del stand ${designador}" autocomplete="off" /></td>
    <td><input type="number" data-edicion="lat" class="revision-entrada revision-entrada--coord" step="any" value="${aip.lat}" aria-label="Latitud del stand ${designador}" autocomplete="off" /></td>
    <td><input type="number" data-edicion="lon" class="revision-entrada revision-entrada--coord" step="any" value="${aip.lon}" aria-label="Longitud del stand ${designador}" autocomplete="off" /></td>
  </tr>`;
}

export class DialogoRevision {
  private readonly dialogo: HTMLDialogElement;
  private readonly titulo: HTMLElement;
  private readonly contenido: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly botonAplicar: HTMLButtonElement;
  private alAplicar: ((seleccion: SeleccionRevisionAip) => void) | null = null;
  private alCancelar: (() => void) | null = null;
  private altasOriginales = new Map<string, StandAIP>();
  private cambiosOriginales = new Map<string, CambioCampoAip>();

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.titulo = obtenerElemento(dialogo, '#revision-titulo');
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
    this.altasOriginales = new Map(revision.altas.map((aip) => [aip.designador, aip]));
    this.cambiosOriginales = new Map(
      revision.modificados.flatMap((modificado) =>
        modificado.cambios.map((cambio) => [`${modificado.id}\u0000${cambio.campo}`, cambio] as const),
      ),
    );

    const importacionInicial =
      revision.standsActuales === 0 &&
      revision.modificados.length === 0 &&
      revision.bajas.length === 0 &&
      revision.altas.length > 0;
    this.titulo.textContent = importacionInicial ? 'Resumen de la importación' : 'Revisión de cambios del AIP';
    this.botonAplicar.textContent = importacionInicial ? 'Importar seleccionados' : 'Aplicar seleccionados';

    const totalCampos = revision.modificados.reduce((suma, stand) => suma + stand.cambios.length, 0);
    const totalAjustesMax = revision.maxAcftAjustes.length;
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
              const idCasilla = `revision-campo-${escaparHtml(modificado.id)}-${cambio.campo}`;
              return `<div class="revision-cambio${cambio.conflicto ? ' revision-cambio--conflicto' : ''}" data-cambio-id="${escaparHtml(modificado.id)}" data-cambio-campo="${cambio.campo}">
                <input type="checkbox" id="${idCasilla}" data-tipo="campo" data-id="${escaparHtml(modificado.id)}" data-campo="${cambio.campo}" data-stand="${escaparHtml(modificado.designador)}"${cambio.conflicto ? '' : ' checked'} aria-label="Aplicar ${escaparHtml(cambio.etiqueta)} del stand ${escaparHtml(modificado.designador)}" />
                <label class="revision-cambio__etiqueta" for="${idCasilla}">
                  <span class="revision-campo">${escaparHtml(cambio.etiqueta)}:</span>
                  <span class="revision-valor-grupo" title="Valor actual en la app">
                    <span class="revision-etiqueta">App</span>
                    <span class="revision-valor">${valorHtml(cambio.actual)}</span>
                  </span>
                </label>
                <span class="revision-flecha" aria-hidden="true">→</span>
                <span class="revision-valor-grupo" title="Valor del AIP nuevo (editable; prevalece sobre el de la app)">
                  <span class="revision-etiqueta revision-etiqueta--aip">AIP</span>
                  ${controlCambioAip(modificado.id, modificado.designador, cambio)}
                </span>${aviso}
              </div>`;
            })
            .join('');
          return `<tr class="revision-fila${filaConflicto ? ' revision-fila--conflicto' : ''}">
            <td class="revision-designador">${escaparHtml(modificado.designador)}</td>
            <td><div class="revision-cambios">${cambios}</div></td>
          </tr>`;
        })
        .join('');
      partes.push(`<h3>Campos modificados (${totalCampos} en ${revision.modificados.length} stands)</h3>
        <p class="dialogo__pista">Una línea por stand. Marca cada cambio que quieras aplicar y, si hace falta, edita el valor del AIP nuevo (a la izquierda tienes el valor actual de la app).</p>
        <table class="revision-tabla">
          <thead><tr><th>Stand</th><th>Cambios (App → AIP nuevo editable; prevalece el AIP)</th></tr></thead>
          <tbody>${filas}</tbody>
        </table>`);
    }

    if (revision.altas.length > 0) {
      const filas = revision.altas.map((aip) => filaAlta(aip)).join('');
      partes.push(`<h3>${importacionInicial ? `Stands a importar (${revision.altas.length})` : `Nuevos en el AIP (${revision.altas.length})`}</h3>
        <p class="dialogo__pista">Puedes editar los datos de cada stand antes de importarlo. En «Máx. aeronave» solo se admite un código ICAO o una medida en metros; si hay dos aeronaves, se elige la de mayor tamaño. Desmarca los que no quieras importar.</p>
        <div class="revision-altas-scroll">
          <table class="revision-tabla revision-tabla--altas">
            <thead><tr><th>Importar</th><th>Stand</th><th>Rampa</th><th>Máx. aeronave</th><th>Salida</th><th>Incompatibles</th><th>Lat</th><th>Lon</th></tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>`);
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

    const incongruencias = revision.incongruencias ?? [];
    if (incongruencias.length > 0) {
      const items = incongruencias
        .map(
          (incongruencia) => `<li><strong>${escaparHtml(incongruencia.designador)}</strong> · ${escaparHtml(incongruencia.campo)}: AIP «${escaparHtml(incongruencia.aip)}» / GRPlugin «${escaparHtml(incongruencia.grplugin)}». ${escaparHtml(incongruencia.nota)}</li>`,
        )
        .join('');
      partes.push(`<h3>Incongruencias entre el AIP y el GRPlugin (${incongruencias.length})</h3>
        <p class="dialogo__pista">El AIP y el GRPlugin guardado no coinciden en estos datos. Al aplicar la revisión prevalece lo que indica el AIP.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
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

    if (totalAjustesMax > 0) {
      const items = revision.maxAcftAjustes
        .map((ajuste) => {
          const resultado =
            ajuste.resultado === ''
              ? 'se omite'
              : `se importa como <strong>${escaparHtml(ajuste.resultado)}</strong>`;
          return `<li><strong>${escaparHtml(ajuste.designador)}</strong> · «${escaparHtml(ajuste.texto)}» → ${resultado}: ${escaparHtml(ajuste.detalle)}</li>`;
        })
        .join('');
      partes.push(`<h3>Ajustes de MAX ACFT (${totalAjustesMax})</h3>
        <p class="dialogo__pista">En MAX ACFT solo se admite un código ICAO o una medida en metros. Si el AIP indica dos aeronaves se elige la de mayor tamaño; los textos que no cumplen la regla se omiten. Estos ajustes ya están aplicados en los datos que se importan.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }
    const notaAjustesMax =
      totalAjustesMax === 0
        ? ''
        : totalAjustesMax === 1
          ? ' Además, se ha ajustado u omitido <strong>1</strong> valor de MAX ACFT (ver detalle).'
          : ` Además, se han ajustado u omitido <strong>${totalAjustesMax}</strong> valores de MAX ACFT (ver detalle).`;

    const notaIncongruencias =
      incongruencias.length === 0
        ? ''
        : incongruencias.length === 1
          ? ' Además, hay <strong>1</strong> incongruencia entre el AIP y el GRPlugin (prevalece el AIP).'
          : ` Además, hay <strong>${incongruencias.length}</strong> incongruencias entre el AIP y el GRPlugin (prevalece el AIP).`;

    const textoResumen = importacionInicial
      ? `El AIP de <strong>${escaparHtml(revision.icao)}</strong> tiene <strong>${revision.standsAip}</strong> stands nuevos. Puedes editar sus datos antes de importarlos; desmarca los que no quieras importar.${notaNoDescifrables}${notaAjustesMax}${notaIncongruencias} Todavía no se ha modificado nada.`
      : `El AIP de <strong>${escaparHtml(revision.icao)}</strong> tiene ${revision.standsAip} stands; hay
        ${revision.standsActuales} guardados. Se han detectado <strong>${totalCampos}</strong> campos modificados
        en ${revision.modificados.length} stands, <strong>${revision.altas.length}</strong> stands nuevos y
        <strong>${revision.bajas.length}</strong> que desaparecen del AIP.${notaNoDescifrables}${notaAjustesMax}${notaIncongruencias} Todavía no se ha modificado nada.`;

    this.contenido.innerHTML = `
      <p id="revision-resumen" class="dialogo__texto">${textoResumen}</p>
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

  // Lee y valida las ediciones de un alta seleccionada. Devuelve null y muestra
  // el error en el diálogo si algún dato no es válido.
  private leerEdicionAlta(casilla: HTMLInputElement): EdicionStandAip | null {
    const fila = casilla.closest<HTMLTableRowElement>('tr[data-alta]');
    const designador = fila?.dataset['alta'] ?? casilla.value;
    if (fila === null) {
      this.mostrarError(`No se encontró la fila del stand ${designador}.`);
      return null;
    }
    const valor = (campo: string): string =>
      fila.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-edicion="${campo}"]`)?.value.trim() ?? '';

    const maxAcft = valor('maxAcft');
    if (maxAcft !== '' && normalizarMaxAcft(maxAcft, null).valor === '') {
      this.mostrarError(
        `Máx. aeronave del stand ${designador} no válido: «${maxAcft}». Escribe un código ICAO o una medida en metros.`,
      );
      return null;
    }
    const salida = valor('salida') as EdicionStandAip['salida'];
    if (!SALIDAS.includes(salida)) {
      this.mostrarError(`Salida no válida para el stand ${designador}.`);
      return null;
    }
    const latTexto = valor('lat').replace(',', '.');
    const lonTexto = valor('lon').replace(',', '.');
    const lat = Number(latTexto);
    const lon = Number(lonTexto);
    if (latTexto === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      this.mostrarError(`Latitud no válida para el stand ${designador}: debe estar entre -90 y 90.`);
      return null;
    }
    if (lonTexto === '' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      this.mostrarError(`Longitud no válida para el stand ${designador}: debe estar entre -180 y 180.`);
      return null;
    }
    const incompatibilidades = valor('incompatibilidades')
      .split(',')
      .map((parte) => parte.trim())
      .filter((parte) => parte !== '');
    return {
      designador,
      rampa: valor('rampa'),
      maxAcft,
      salida,
      incompatibilidades,
      lat,
      lon,
    };
  }

  // Valida y devuelve el valor editado de un campo modificado, o null si el
  // valor no es válido (deja el error visible en el diálogo).
  private leerEdicionCampo(
    contenedor: HTMLElement,
    id: string,
    designador: string,
    campo: CampoAip,
  ): EdicionCampoAip | null {
    const controles = [
      ...contenedor.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-edicion-campo]'),
    ];
    let valor = '';
    if (campo === 'posicion') {
      const latTexto = (contenedor.querySelector<HTMLInputElement>('[data-posicion="lat"]')?.value ?? '')
        .trim()
        .replace(',', '.');
      const lonTexto = (contenedor.querySelector<HTMLInputElement>('[data-posicion="lon"]')?.value ?? '')
        .trim()
        .replace(',', '.');
      const lat = Number(latTexto);
      const lon = Number(lonTexto);
      if (latTexto === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
        this.mostrarError(`Latitud no válida para el stand ${designador}: debe estar entre -90 y 90.`);
        return null;
      }
      if (lonTexto === '' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        this.mostrarError(`Longitud no válida para el stand ${designador}: debe estar entre -180 y 180.`);
        return null;
      }
      valor = `${lat}, ${lon}`;
    } else {
      const control = controles[0];
      valor = (control?.value ?? '').trim();
      if (campo === 'maxAcft' && valor !== '' && normalizarMaxAcft(valor, null).valor === '') {
        this.mostrarError(
          `Máx. aeronave del stand ${designador} no válido: «${valor}». Escribe un código ICAO o una medida en metros.`,
        );
        return null;
      }
      if (campo === 'salida' && !SALIDAS.includes(valor as EdicionStandAip['salida'])) {
        this.mostrarError(`Salida no válida para el stand ${designador}.`);
        return null;
      }
    }
    return { id, campo, valor };
  }

  private confirmar(): void {
    this.mostrarError(null);
    const campos = new Map<string, CampoAip[]>();
    for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>(
      'input[data-tipo="campo"]:checked',
    )) {
      const id = casilla.dataset['id'] ?? '';
      const campo = casilla.dataset['campo'] as CampoAip | undefined;
      if (id === '' || campo === undefined) continue;
      campos.set(id, [...(campos.get(id) ?? []), campo]);
    }

    // Ediciones de los valores AIP de campos modificados (solo si el cambio está marcado).
    const edicionesCampos: EdicionCampoAip[] = [];
    for (const contenedor of this.contenido.querySelectorAll<HTMLElement>('[data-cambio-id]')) {
      const casilla = contenedor.querySelector<HTMLInputElement>('input[data-tipo="campo"]');
      if (casilla === null || !casilla.checked) continue;
      const id = contenedor.dataset['cambioId'] ?? '';
      const campo = contenedor.dataset['cambioCampo'] as CampoAip | undefined;
      if (id === '' || campo === undefined) continue;
      const cambio = this.cambiosOriginales.get(`${id}\u0000${campo}`);
      if (cambio === undefined) continue;
      const designador = casilla.dataset['stand'] ?? '';
      const edicion = this.leerEdicionCampo(contenedor, id, designador, campo);
      if (edicion === null) return;
      if (campo === 'posicion') {
        const [latOriginal = NaN, lonOriginal = NaN] = cambio.nuevo
          .split(',')
          .map((parte) => Number(parte.trim()));
        const [latEditada = NaN, lonEditada = NaN] = edicion.valor
          .split(',')
          .map((parte) => Number(parte.trim()));
        if (latEditada === latOriginal && lonEditada === lonOriginal) continue;
      } else {
        const valorOriginal =
          campo === 'salida' ? salidaDeEtiqueta(cambio.nuevo) : cambio.nuevo.trim();
        if (edicion.valor === valorOriginal) continue;
      }
      edicionesCampos.push(edicion);
    }

    const casillasAltas = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo="alta"]:checked'),
    ];
    const altas = casillasAltas.map((casilla) => casilla.value);
    const ediciones: EdicionStandAip[] = [];
    for (const casilla of casillasAltas) {
      const edicion = this.leerEdicionAlta(casilla);
      if (edicion === null) return;
      const original = this.altasOriginales.get(edicion.designador);
      if (
        original !== undefined &&
        edicion.rampa === original.rampa &&
        edicion.maxAcft === original.maxAcft &&
        edicion.salida === original.salida &&
        edicion.incompatibilidades.join('\u0000') === original.incompatibilidades.join('\u0000') &&
        edicion.lat === original.lat &&
        edicion.lon === original.lon
      ) {
        continue;
      }
      ediciones.push(edicion);
    }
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
      ediciones,
      edicionesCampos,
    });
  }
}
