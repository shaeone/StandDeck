// Diálogo de exportación conjunta: permite marcar FIR completas y/o aeropuertos
// individuales para generar un único fichero GRpluginStands.txt.
import type { AeropuertoExportable, CodigoFir } from '../shared/types';
import { FIRS } from '../shared/aeropuertos';
import { escaparHtml } from './util';

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

interface GrupoExportacion {
  codigo: CodigoFir | null;
  nombre: string;
  items: AeropuertoExportable[];
}

export class DialogoExportarVarios {
  private readonly dialogo: HTMLDialogElement;
  private readonly contenido: HTMLElement;
  private readonly resumen: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonAceptar: HTMLButtonElement;
  private aeropuertos: AeropuertoExportable[] = [];
  private alExportar: ((icaos: string[]) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.contenido = obtenerElemento(dialogo, '#exportar-varios-contenido');
    this.resumen = obtenerElemento(dialogo, '#exportar-varios-resumen');
    this.error = obtenerElemento(dialogo, '#exportar-varios-error');
    this.botonAceptar = obtenerElemento<HTMLButtonElement>(dialogo, '#exportar-varios-aceptar');
    obtenerElemento<HTMLButtonElement>(dialogo, '#exportar-varios-cancelar').addEventListener('click', () =>
      this.dialogo.close(),
    );
    this.botonAceptar.addEventListener('click', () => this.confirmar());

    this.contenido.addEventListener('change', (evento) => {
      if (!(evento.target instanceof HTMLInputElement)) return;
      const casilla = evento.target;
      const fir = casilla.dataset['fir'];
      if (fir !== undefined && casilla.dataset['icao'] === undefined) {
        // Marcar una FIR marca o desmarca todos sus aeropuertos.
        for (const suya of this.contenido.querySelectorAll<HTMLInputElement>(
          `input[data-icao][data-fir="${fir}"]`,
        )) {
          if (!suya.disabled) suya.checked = casilla.checked;
        }
      }
      this.actualizar();
    });
    this.contenido.addEventListener('click', (evento) => {
      const boton = evento.target instanceof Element ? evento.target.closest('button') : null;
      if (boton === null) return;
      if (boton.id === 'exportar-varios-todo' || boton.id === 'exportar-varios-nada') {
        const marcar = boton.id === 'exportar-varios-todo';
        for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>('input[data-icao]')) {
          if (!casilla.disabled) casilla.checked = marcar;
        }
        this.actualizar();
      }
    });
    this.dialogo.addEventListener('close', () => {
      this.alExportar = null;
    });
  }

  abrir(aeropuertos: readonly AeropuertoExportable[], alExportar: (icaos: string[]) => void): void {
    this.aeropuertos = aeropuertos.filter((aeropuerto) => aeropuerto.problema === null && aeropuerto.stands > 0);
    this.alExportar = alExportar;
    this.mostrarError(null);

    const grupos: GrupoExportacion[] = [];
    const firsConocidas = new Set<string>(FIRS.map((fir) => fir.codigo));
    for (const fir of FIRS) {
      const items = this.aeropuertos.filter((aeropuerto) => aeropuerto.fir === fir.codigo);
      if (items.length > 0) {
        grupos.push({ codigo: fir.codigo, nombre: `FIR ${fir.codigo} — ${fir.nombre}`, items });
      }
    }
    // FIR escritas a mano que no están entre las conocidas.
    const firsPersonalizadas = [
      ...new Set(
        this.aeropuertos
          .map((aeropuerto) => aeropuerto.fir)
          .filter((fir): fir is string => fir !== null && !firsConocidas.has(fir)),
      ),
    ].sort((a, b) => a.localeCompare(b, 'es'));
    for (const codigo of firsPersonalizadas) {
      const items = this.aeropuertos.filter((aeropuerto) => aeropuerto.fir === codigo);
      grupos.push({ codigo, nombre: `FIR ${codigo}`, items });
    }
    const sinFir = this.aeropuertos.filter((aeropuerto) => aeropuerto.fir === null);
    if (sinFir.length > 0) {
      grupos.push({ codigo: null, nombre: 'Sin FIR (sin asignar)', items: sinFir });
    }
    const conProblema = aeropuertos.filter((aeropuerto) => aeropuerto.problema !== null);

    const secciones = grupos
      .map((grupo) => {
        const totalStands = grupo.items.reduce((suma, item) => suma + item.stands, 0);
        const cabeceraFir =
          grupo.codigo === null
            ? `<p class="exportar-varios-fir__titulo">${escaparHtml(grupo.nombre)}</p>`
            : `<label class="exportar-varios-fir__cabecera">
                <input type="checkbox" id="exportar-varios-fir-${grupo.codigo}" data-fir="${grupo.codigo}" checked />
                <span>
                  <strong>${escaparHtml(grupo.nombre)}</strong>
                  <small>${grupo.items.length} aeropuerto${grupo.items.length === 1 ? '' : 's'} · ${totalStands} stands</small>
                </span>
              </label>`;
        const aeropuertosHtml = grupo.items
          .map(
            (aeropuerto) => `<label class="grplugin-icao">
              <input type="checkbox" id="exportar-varios-icao-${aeropuerto.icao}" data-icao="${aeropuerto.icao}" data-fir="${grupo.codigo ?? ''}" checked />
              <span><strong>${aeropuerto.icao}</strong> · ${escaparHtml(aeropuerto.nombre)} · ${aeropuerto.stands} stands</span>
            </label>`,
          )
          .join('');
        return `<section class="exportar-varios-fir">${cabeceraFir}<div class="exportar-varios-aeropuertos">${aeropuertosHtml}</div></section>`;
      })
      .join('');

    const avisoProblemas =
      conProblema.length === 0
        ? ''
        : `<p class="dialogo__pista">No se pueden exportar: ${conProblema
            .map((aeropuerto) => `${escaparHtml(aeropuerto.icao)} (${escaparHtml(aeropuerto.problema ?? '')})`)
            .join('; ')}.</p>`;

    this.contenido.innerHTML = `
      <p class="dialogo__texto">
        Marca una o varias <strong>FIR</strong> completas, aeropuertos <strong>individuales</strong> o una mezcla de
        ambos. Los stands de todos los aeropuertos elegidos se escribirán en un único fichero
        <code>GRpluginStands-AAAAMMDD-HHmmss.txt</code> (y <code>GRpluginStands-latest.txt</code>) en la raíz de la
        carpeta de exportación. Cada aeropuerto conserva sus stands y sus <code>STANDLIST</code>.
      </p>
      <fieldset class="grplugin-grupo">
        <legend>FIR y aeropuertos</legend>
        <div class="grplugin-icaos-barra">
          <button type="button" id="exportar-varios-todo" class="boton boton--texto">Seleccionar todos</button>
          <button type="button" id="exportar-varios-nada" class="boton boton--texto">Deseleccionar todos</button>
        </div>
        <div id="exportar-varios-lista" class="exportar-varios-lista">${secciones}</div>
      </fieldset>
      ${avisoProblemas}`;

    this.actualizar();
    this.dialogo.showModal();
  }

  private seleccionados(): AeropuertoExportable[] {
    const marcados = new Set<string>();
    for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>('input[data-icao]:checked')) {
      if (!casilla.disabled) marcados.add(casilla.dataset['icao'] ?? '');
    }
    return this.aeropuertos.filter((aeropuerto) => marcados.has(aeropuerto.icao));
  }

  private actualizar(): void {
    const casillas = [...this.contenido.querySelectorAll<HTMLInputElement>('input[data-icao]')];
    for (const casillaFir of this.contenido.querySelectorAll<HTMLInputElement>(
      'input[data-fir]:not([data-icao])',
    )) {
      const fir = casillaFir.dataset['fir'] ?? '';
      const suyas = casillas.filter((casilla) => casilla.dataset['fir'] === fir && !casilla.disabled);
      const marcadas = suyas.filter((casilla) => casilla.checked).length;
      casillaFir.checked = suyas.length > 0 && marcadas === suyas.length;
      casillaFir.indeterminate = marcadas > 0 && marcadas < suyas.length;
    }
    const seleccionados = this.seleccionados();
    const stands = seleccionados.reduce((suma, aeropuerto) => suma + aeropuerto.stands, 0);
    this.botonAceptar.disabled = seleccionados.length === 0;
    if (seleccionados.length === 0) {
      this.resumen.textContent = 'Marca una FIR o uno o más aeropuertos para exportar.';
    } else {
      this.resumen.textContent =
        `Se exportarán ${seleccionados.length} aeropuerto${seleccionados.length === 1 ? '' : 's'} ` +
        `(${stands} stands) en un único archivo GRpluginStands-AAAAMMDD-HHmmss.txt y GRpluginStands-latest.txt.`;
    }
  }

  private confirmar(): void {
    const seleccionados = this.seleccionados();
    if (seleccionados.length === 0) {
      this.mostrarError('Marca al menos un aeropuerto o una FIR para exportar.');
      return;
    }
    const accion = this.alExportar;
    this.alExportar = null;
    this.dialogo.close();
    accion?.(seleccionados.map((aeropuerto) => aeropuerto.icao));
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
