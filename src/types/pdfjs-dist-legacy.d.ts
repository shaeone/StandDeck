// Tipos mínimos de pdfjs-dist (build legacy, ESM) usados por el parser de PDF.
// El paquete no publica tipos para este subcamino del build legacy.
declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export interface PdfTextItem {
    str: string;
    transform: number[];
    width: number;
    height?: number;
  }

  export interface PdfTextContent {
    items: unknown[];
  }

  export interface PdfPage {
    getTextContent(): Promise<PdfTextContent>;
  }

  export interface PdfDocument {
    numPages: number;
    getPage(numero: number): Promise<PdfPage>;
  }

  export interface PdfLoadingTask {
    promise: Promise<PdfDocument>;
    destroy(): Promise<void>;
  }

  export function getDocument(opciones: Record<string, unknown>): PdfLoadingTask;
}

// El worker solo se importa por su efecto lateral (registra globalThis.pdfjsWorker).
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs';
