// Suplemento de helicópteros para la base de características de aeronaves.
//
// La FAA Aircraft Characteristics Database (ACD) solo trae aviones de ala fija,
// anfibios y el tiltrotor V-22: no incluye helicópteros. Este suplemento añade
// los helicópteros con la tabla pública «Helicopter Data» de la FAA (AC
// 150/5390-2D «Heliport Design», 5 de enero de 2023, Apéndice C; publicada
// también en Heliport-Dimensions-Tool_3.xlsx, hoja «Helicopter Data»).
//
// Criterios:
//   - Cada modelo de la FAA se asigna a su designador ICAO (Doc 8643 / base de
//     tipos de ICAO). Cuando un designador agrupa varios modelos de la tabla
//     (A109, A119, B06, H500, H269), se conserva el mayor valor de cada medida.
//   - Diámetro del rotor → wingspanM; largo total → lengthM; alto total →
//     tailHeightM; MTOW lb → kg. Sin winglets ni velocidad de aproximación.
//   - wtcIcao se deduce del MTOW (L ≤ 7000 kg; M < 136000 kg; H por encima) y
//     wtcFaa de la clase de peso de la FAA (Small ≤ 41000 lb; Large por encima).
//   - El V-22 Osprey no se repite: ya está en la base de la FAA (V22).
//   - Se añaden además modelos que no están en la tabla de la FAA: H160 y
//     H175/EC75 (con datos del fabricante y de la EASA) y el Westland WG30
//     (con datos del fabricante y de ICAO).
//
// El suplemento se fusiona al cargar la base local y después de cada descarga
// o actualización de la FAA (ver completarAeronavesConHelicopteros), de modo
// que las actualizaciones de la ACD no borran los helicópteros.
import {
  librasAKilogramos,
  piesAMetros,
  type AircraftCharacteristics,
  type AircraftDatabase,
} from './aircraft-db';

export const VERSION_HELICOPTEROS_FAA = '2023-01-05';

// [código ICAO, fabricante, modelo, MTOW lb, largo total ft, alto total ft, diámetro rotor ft]
type FilaHelicopteroFaa = readonly [string, string, string, number, number, number, number];

const HELICOPTEROS_FAA: readonly FilaHelicopteroFaa[] = [
  ['A109', 'AgustaWestland', 'A109 (A-109 / AW109)', 7000, 42.8, 11.5, 36.1],
  ['A119', 'AgustaWestland', 'AW119 Koala', 6283, 42.7, 12.4, 36.6],
  ['EH10', 'AgustaWestland', 'AW101', 34392, 74.8, 21.7, 61],
  ['A139', 'AgustaWestland', 'AW139', 14991, 54.7, 16.4, 42.6],
  ['A169', 'AgustaWestland', 'AW169', 10141, 48.1, 15, 39.8],
  ['A189', 'AgustaWestland', 'AW189', 18298, 57.8, 16.6, 47.9],
  ['B47G', 'Bell', '47G', 2950, 43.6, 9.3, 37.1],
  ['UH1', 'Bell', '205 / UH-1H / 210', 10500, 57.8, 14.5, 48],
  ['B06', 'Bell', '206B / 206L (JetRanger / LongRanger)', 4450, 42.4, 10.9, 37],
  ['B212', 'Bell', '212', 11200, 57.3, 14.9, 48.2],
  ['BSTP', 'Bell', '214ST', 17500, 62.2, 15.9, 52],
  ['B222', 'Bell', '222B', 8250, 50.3, 12.2, 42],
  ['B230', 'Bell', '230', 8400, 50.3, 11.7, 42],
  ['B407', 'Bell', '407', 5250, 41.4, 10.2, 35],
  ['B412', 'Bell', '412EP / 412SP / 412HP', 11900, 56.2, 14.9, 46],
  ['B427', 'Bell', '427', 6550, 42.6, 10.5, 37],
  ['B429', 'Bell', '429', 7000, 43, 13.3, 36],
  ['B430', 'Bell', '430', 9300, 50.3, 13.3, 42],
  ['B505', 'Bell', '505 Jet Ranger X', 3680, 42.48, 10.65, 37],
  ['H46', 'Boeing', '107 / CH-46', 24300, 84.3, 16.7, 51],
  ['H47', 'Boeing', '234 / CH-47', 54000, 99, 19, 60],
  ['BRB2', 'Brantly', 'B-2B', 1670, 28.1, 6.9, 23.8],
  ['B305', 'Brantly', '305', 2900, 32.9, 8.1, 28.7],
  ['EN28', 'Enstrom', 'F-28F / 280FX', 2600, 29.3, 9, 32],
  ['EN48', 'Enstrom', '480B / TH-28', 3000, 30.1, 9.7, 32],
  ['LAMA', 'Aérospatiale', 'SA-315 Lama', 5070, 42.3, 10.2, 36.2],
  ['ALO3', 'Aérospatiale', 'SA-316 / SA-319 Alouette III', 4850, 33.4, 9.7, 36.1],
  ['PUMA', 'Aérospatiale', 'SA-330 Puma', 16315, 59.6, 16.9, 49.5],
  ['AS32', 'Airbus Helicopters', 'AS-332 Super Puma / H215', 20172, 61.3, 16.3, 53.1],
  ['GAZL', 'Aérospatiale', 'SA-341 / SA-342 Gazelle', 4100, 39.3, 10.2, 34.5],
  ['AS50', 'Airbus Helicopters', 'AS-350 / H125', 4960, 42.5, 11, 35.1],
  ['AS55', 'Airbus Helicopters', 'AS-355 Twin Star', 5732, 42.5, 9.9, 35.9],
  ['S360', 'Aérospatiale', 'SA-360 Dauphin', 6600, 43.3, 11.5, 37.7],
  ['AS65', 'Airbus Helicopters', 'AS-365 Dauphin', 9480, 45.1, 13.3, 39.2],
  ['B105', 'MBB', 'BO-105', 5732, 38.9, 11.5, 32.3],
  ['BK17', 'MBB/Kawasaki', 'BK-117', 7385, 42.7, 12.6, 36.1],
  ['EC20', 'Airbus Helicopters', 'EC-120 / H120', 3780, 37.8, 11.2, 32.8],
  ['EC30', 'Airbus Helicopters', 'EC-130 / H130', 5291, 41.5, 11.8, 35.1],
  ['EC35', 'Airbus Helicopters', 'EC-135 / H135', 6250, 40, 11.5, 33.5],
  ['EC45', 'Airbus Helicopters', 'EC-145 / H145', 7904, 42.7, 13, 36.1],
  ['EC55', 'Airbus Helicopters', 'EC-155 / H155', 10692, 46.9, 14.27, 41.3],
  ['EC25', 'Airbus Helicopters', 'EC-225 / H225', 24332, 64, 16.3, 53.1],
  ['KMAX', 'Kaman', 'K-1200 K-Max', 7000, 52, 21, 48.2],
  ['H2', 'Kaman', 'SH-2G Seasprite', 14200, 52.5, 15.1, 44],
  ['H500', 'MD Helicopters', 'MD 500E / MD 530F', 3100, 32.1, 8.4, 27.4],
  ['MD52', 'MD Helicopters', 'MD 520N', 3350, 32.1, 9.7, 27.4],
  ['MD60', 'MD Helicopters', 'MD 600N', 4100, 36.9, 9.8, 27.5],
  ['EXPL', 'MD Helicopters', 'MD Explorer (902)', 6500, 38.8, 12, 33.8],
  ['R22', 'Robinson', 'R-22 Beta', 1370, 28.8, 8.9, 25.2],
  ['R44', 'Robinson', 'R-44 Raven', 2500, 38.3, 10.8, 33],
  ['R66', 'Robinson', 'R-66 Turbine', 2700, 38.3, 11.4, 33],
  ['UH12', 'Hiller', 'UH-12 / OH-23', 3100, 40.8, 10.2, 35.4],
  ['FH11', 'Rogerson Hiller', 'RH-1100', 3500, 41.3, 9.2, 35.3],
  ['H269', 'Schweizer', '269 / 300C', 2050, 30.8, 9, 26.8],
  ['S330', 'Schweizer', '330 / 333', 2550, 31.2, 11, 27.5],
  ['S434', 'Sikorsky', 'S-434', 2900, 31.2, 11, 27.5],
  ['S55P', 'Sikorsky', 'S-55 / H-19', 7900, 62.6, 13.1, 53],
  ['S58P', 'Sikorsky', 'S-58 / H-34', 14600, 65.8, 15.9, 56],
  ['S61', 'Sikorsky', 'S-61 / H-3', 22000, 72.8, 19, 62],
  ['S64', 'Sikorsky', 'S-64 Skycrane', 42000, 88.5, 18.6, 72],
  ['S76', 'Sikorsky', 'S-76', 11700, 52.5, 14.6, 44],
  ['S92', 'Sikorsky', 'S-92', 26500, 68.5, 17.9, 56.3],
  ['H60', 'Sikorsky', 'S-70 / UH-60 Black Hawk', 22000, 64.8, 16.8, 53.8],
  ['H53S', 'Sikorsky', 'CH-53K King Stallion', 74000, 99.5, 27.8, 79],
];

// Modelos que no están en la tabla de la FAA. Medidas ya en metros y kg:
//   H160: EASA TCDS EASA.R.516 (H160-B): rotor 13,40 m; D-value 15,67 m;
//         altura del fuselaje 4,92 m; MTOW 6.050 kg.
//   EC75 (H175): folleto Airbus Helicopters H175 (jul-2024): rotor 14,80 m;
//         D-value 18,06 m; altura total 5,34 m; MTOW 7.800 kg.
//   WG30 (Westland 30): hoja de datos de Westland Helicopters (W30 Series
//         100/160/200): rotor 13,31 m; largo 15,90 m; alto 4,74 m; MTOW 5.818 kg.
const HELICOPTEROS_ADICIONALES: readonly AircraftCharacteristics[] = [
  {
    icaoCode: 'H160',
    manufacturer: 'Airbus Helicopters',
    model: 'H160',
    wingspanM: 13.4,
    wingspanWithWingletsM: null,
    lengthM: 15.67,
    tailHeightM: 4.92,
    wtcIcao: 'L',
    wtcFaa: null,
    mtowKg: 6050,
    approachSpeedKt: null,
    sourceVersion: '2025-04-22',
  },
  {
    icaoCode: 'EC75',
    manufacturer: 'Airbus Helicopters',
    model: 'H175 (EC175)',
    wingspanM: 14.8,
    wingspanWithWingletsM: null,
    lengthM: 18.06,
    tailHeightM: 5.34,
    wtcIcao: 'M',
    wtcFaa: null,
    mtowKg: 7800,
    approachSpeedKt: null,
    sourceVersion: '2024-07-01',
  },
  {
    icaoCode: 'WG30',
    manufacturer: 'Westland Helicopters',
    model: 'Westland 30 (WG-30)',
    wingspanM: 13.31,
    wingspanWithWingletsM: null,
    lengthM: 15.91,
    tailHeightM: 4.74,
    wtcIcao: 'L',
    wtcFaa: null,
    mtowKg: 5818,
    approachSpeedKt: null,
    sourceVersion: '2001-01-23',
  },
];

function wtcIcaoPorMtow(mtowKg: number): 'L' | 'M' | 'H' {
  if (mtowKg <= 7000) return 'L';
  if (mtowKg < 136000) return 'M';
  return 'H';
}

function crearHelicopteros(): AircraftDatabase {
  const db: AircraftDatabase = {};
  for (const [icaoCode, manufacturer, model, mtowLb, lengthFt, heightFt, rotorFt] of HELICOPTEROS_FAA) {
    const mtowKg = librasAKilogramos(mtowLb);
    db[icaoCode] = {
      icaoCode,
      manufacturer,
      model,
      wingspanM: piesAMetros(rotorFt),
      wingspanWithWingletsM: null,
      lengthM: piesAMetros(lengthFt),
      tailHeightM: piesAMetros(heightFt),
      wtcIcao: wtcIcaoPorMtow(mtowKg),
      wtcFaa: mtowLb <= 41000 ? 'Small' : 'Large',
      mtowKg,
      approachSpeedKt: null,
      sourceVersion: VERSION_HELICOPTEROS_FAA,
    };
  }
  for (const helicoptero of HELICOPTEROS_ADICIONALES) {
    db[helicoptero.icaoCode] = { ...helicoptero };
  }
  return db;
}

// Claves ICAO de los helicópteros del suplemento (67: 64 de la tabla FAA y 3
// modelos adicionales: H160, EC75 y WG30). El V-22 no está: ya pertenece a la
// base de la FAA.
export const HELICOPTEROS: Readonly<AircraftDatabase> = crearHelicopteros();

// Devuelve la base con los helicópteros añadidos. No modifica la base original
// ni pisa códigos que ya existan (los datos de la FAA tienen prioridad). Si no
// hay base (null) devuelve null para no confundirla con una base descargada.
export function completarAeronavesConHelicopteros(
  db: AircraftDatabase | null,
): AircraftDatabase | null {
  if (db === null) return null;
  let resultado: AircraftDatabase | null = null;
  for (const [codigo, datos] of Object.entries(HELICOPTEROS)) {
    if (Object.prototype.hasOwnProperty.call(db, codigo)) continue;
    if (resultado === null) resultado = { ...db };
    resultado[codigo] = { ...datos };
  }
  return resultado ?? db;
}
