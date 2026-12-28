import type { AircraftDbApi } from '../shared/aircraft-db';
import type { ApiStandDeck } from '../shared/types';

declare global {
  interface Window {
    // Expuesta por src/main/preload.ts
    standdeck: ApiStandDeck;
    // Alias de la API de la base de datos de aeronaves (window.api.aircraftDb).
    api: {
      aircraftDb: AircraftDbApi;
    };
  }
}

export {};
