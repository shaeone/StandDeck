// Avisos flotantes (toasts) en la esquina inferior derecha.

export type TipoToast = 'info' | 'exito' | 'aviso' | 'error';

const DURACION_POR_DEFECTO_MS = 5000;

export class Toasts {
  private readonly contenedor: HTMLElement;

  constructor(contenedor: HTMLElement) {
    this.contenedor = contenedor;
  }

  mostrar(mensaje: string, tipo: TipoToast = 'info', duracionMs = DURACION_POR_DEFECTO_MS): void {
    const toast = document.createElement('div');
    toast.className = `toast toast--${tipo}`;
    toast.setAttribute('role', tipo === 'error' ? 'alert' : 'status');

    const texto = document.createElement('span');
    texto.className = 'toast__texto';
    texto.textContent = mensaje;

    const cerrar = document.createElement('button');
    cerrar.type = 'button';
    cerrar.className = 'toast__cerrar';
    cerrar.textContent = '×';
    cerrar.title = 'Cerrar aviso';
    cerrar.setAttribute('aria-label', 'Cerrar aviso');
    cerrar.addEventListener('click', () => toast.remove());

    toast.append(texto, cerrar);
    this.contenedor.append(toast);
    window.setTimeout(() => toast.remove(), duracionMs);
  }
}
