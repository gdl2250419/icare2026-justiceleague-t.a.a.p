/**
 * Historical analog tropical cyclones.
 *
 * ⚠ ILLUSTRATIVE / EXTERNAL DATA. The ICARE repository does NOT contain tropical-cyclone tracks
 * (the README mentions them, but no file ships). These waypoints were hand-approximated from
 * public best-track summaries (PAGASA / JTWC), keyed to well-documented landfall points, so
 * positions may be off by tens of km. Impact figures are rounded, as publicly reported in NDRRMC
 * final reports, and must be checked before anyone cites them.
 *
 * In the UI these are always shown with the "Illustrative data" badge. Replace them with
 * IBTrACS or PAGASA best-track data through GET /api/cyclones (see API_CONTRACT.md).
 */
export interface TrackPoint {
  /** hours since the first point */
  t: number;
  lat: number;
  lon: number;
  /** approximate 10-min sustained wind, km/h */
  wind: number;
  /** damaging-wind radius, km (IBTrACS / JTWC 50-kt radius, or the illustrative rule); absent = use windRadiusKm */
  r?: number;
  /** central pressure, hPa */
  pres?: number | null;
}

export interface AnalogCyclone {
  id: string;
  name: string;
  localName: string;
  year: number;
  month: string;
  peakWindKmh: number;
  landfall: string;
  /** Reported deaths, rounded (NDRRMC). External; verify before citing. */
  deathsReported: number;
  impactNote: string;
  track: TrackPoint[];
  illustrative: true;
}

export const ANALOG_CYCLONES: AnalogCyclone[] = [
  {
    id: 'haiyan-2013', name: 'Haiyan', localName: 'Yolanda', year: 2013, month: 'Nov', peakWindKmh: 235,
    landfall: 'Guiuan (E. Samar), Tolosa (Leyte), N. Cebu, Panay, N. Palawan',
    deathsReported: 6300,
    impactNote: 'Storm surge in Leyte Gulf / Tacloban caused most fatalities.',
    illustrative: true,
    track: [
      { t: 0, lat: 7.5, lon: 134.5, wind: 230 }, { t: 18, lat: 9.5, lon: 130.5, wind: 235 },
      { t: 30, lat: 10.9, lon: 126.2, wind: 235 }, { t: 33, lat: 11.0, lon: 125.7, wind: 235 },
      { t: 36, lat: 11.2, lon: 125.0, wind: 230 }, { t: 39, lat: 11.2, lon: 124.0, wind: 215 },
      { t: 42, lat: 11.2, lon: 123.2, wind: 200 }, { t: 48, lat: 11.6, lon: 121.5, wind: 185 },
      { t: 52, lat: 12.1, lon: 120.0, wind: 175 }, { t: 60, lat: 12.8, lon: 117.5, wind: 165 },
    ],
  },
  {
    id: 'rai-2021', name: 'Rai', localName: 'Odette', year: 2021, month: 'Dec', peakWindKmh: 195,
    landfall: 'Siargao, Dinagat, S. Leyte, Bohol, Cebu, Negros, Palawan',
    deathsReported: 410,
    impactNote: 'Rapid intensification shortly before landfall; widespread housing and power damage.',
    illustrative: true,
    track: [
      { t: 0, lat: 9.6, lon: 129.5, wind: 150 }, { t: 12, lat: 9.8, lon: 127.0, wind: 195 },
      { t: 18, lat: 9.85, lon: 126.1, wind: 195 }, { t: 20, lat: 10.1, lon: 125.6, wind: 185 },
      { t: 22, lat: 10.0, lon: 125.1, wind: 175 }, { t: 26, lat: 9.95, lon: 124.2, wind: 165 },
      { t: 29, lat: 10.1, lon: 123.5, wind: 155 }, { t: 32, lat: 10.0, lon: 122.6, wind: 150 },
      { t: 42, lat: 9.9, lon: 118.8, wind: 150 }, { t: 50, lat: 10.5, lon: 116.5, wind: 165 },
    ],
  },
  {
    id: 'bopha-2012', name: 'Bopha', localName: 'Pablo', year: 2012, month: 'Dec', peakWindKmh: 185,
    landfall: 'Baganga (Davao Oriental), then across Mindanao, Negros, Palawan',
    deathsReported: 1067,
    impactNote: 'Rare Mindanao landfall; flash floods and debris flows in Davao de Oro / Davao Oriental.',
    illustrative: true,
    track: [
      { t: 0, lat: 7.0, lon: 130.0, wind: 175 }, { t: 16, lat: 7.6, lon: 126.6, wind: 185 },
      { t: 21, lat: 8.0, lon: 125.3, wind: 160 }, { t: 26, lat: 8.8, lon: 124.0, wind: 140 },
      { t: 31, lat: 9.4, lon: 122.8, wind: 140 }, { t: 40, lat: 10.0, lon: 119.5, wind: 140 },
      { t: 50, lat: 11.0, lon: 117.0, wind: 140 },
    ],
  },
  {
    id: 'mangkhut-2018', name: 'Mangkhut', localName: 'Ompong', year: 2018, month: 'Sep', peakWindKmh: 205,
    landfall: 'Baggao (Cagayan), across Apayao / Ilocos',
    deathsReported: 82,
    impactNote: 'Landslides in the Cordillera (Benguet) after landfall; large crop losses in Cagayan Valley.',
    illustrative: true,
    track: [
      { t: 0, lat: 16.0, lon: 129.0, wind: 205 }, { t: 18, lat: 17.3, lon: 124.5, wind: 205 },
      { t: 24, lat: 18.0, lon: 122.0, wind: 205 }, { t: 30, lat: 18.3, lon: 120.9, wind: 170 },
      { t: 36, lat: 18.8, lon: 119.5, wind: 150 }, { t: 48, lat: 20.0, lon: 116.5, wind: 150 },
    ],
  },
  {
    id: 'haima-2016', name: 'Haima', localName: 'Lawin', year: 2016, month: 'Oct', peakWindKmh: 225,
    landfall: 'Peñablanca (Cagayan), across Northern Luzon',
    deathsReported: 19,
    impactNote: 'Severe wind damage in Cagayan and Isabela.',
    illustrative: true,
    track: [
      { t: 0, lat: 16.0, lon: 127.5, wind: 225 }, { t: 15, lat: 17.6, lon: 122.2, wind: 225 },
      { t: 20, lat: 18.0, lon: 121.0, wind: 175 }, { t: 25, lat: 18.5, lon: 120.0, wind: 150 },
      { t: 33, lat: 19.5, lon: 118.0, wind: 140 },
    ],
  },
  {
    id: 'goni-2020', name: 'Goni', localName: 'Rolly', year: 2020, month: 'Nov', peakWindKmh: 225,
    landfall: 'Bato (Catanduanes), Tiwi (Albay), San Narciso (Quezon), Lobo (Batangas)',
    deathsReported: 25,
    impactNote: 'Lahar flows from Mayon in Albay; severe damage in Catanduanes.',
    illustrative: true,
    track: [
      { t: 0, lat: 14.0, lon: 128.0, wind: 215 }, { t: 12, lat: 13.7, lon: 125.5, wind: 225 },
      { t: 16, lat: 13.6, lon: 124.3, wind: 225 }, { t: 18, lat: 13.4, lon: 123.7, wind: 210 },
      { t: 22, lat: 13.6, lon: 122.6, wind: 165 }, { t: 26, lat: 13.6, lon: 121.2, wind: 120 },
      { t: 32, lat: 14.0, lon: 119.8, wind: 110 }, { t: 42, lat: 14.5, lon: 117.0, wind: 100 },
    ],
  },
  {
    id: 'vamco-2020', name: 'Vamco', localName: 'Ulysses', year: 2020, month: 'Nov', peakWindKmh: 155,
    landfall: 'Patnanungan / General Nakar (Quezon), across Central Luzon',
    deathsReported: 101,
    impactNote: 'Major river flooding in Cagayan Valley and Marikina.',
    illustrative: true,
    track: [
      { t: 0, lat: 14.0, lon: 126.5, wind: 130 }, { t: 12, lat: 14.6, lon: 124.0, wind: 150 },
      { t: 18, lat: 14.8, lon: 122.2, wind: 155 }, { t: 21, lat: 14.9, lon: 121.6, wind: 150 },
      { t: 24, lat: 14.8, lon: 120.9, wind: 130 }, { t: 28, lat: 15.0, lon: 120.0, wind: 120 },
      { t: 34, lat: 15.4, lon: 118.5, wind: 120 },
    ],
  },
  {
    id: 'kammuri-2019', name: 'Kammuri', localName: 'Tisoy', year: 2019, month: 'Dec', peakWindKmh: 175,
    landfall: 'Gubat (Sorsogon), Marinduque, Mindoro',
    deathsReported: 17,
    impactNote: 'Pre-emptive evacuation in Bicol is credited with limiting fatalities.',
    illustrative: true,
    track: [
      { t: 0, lat: 12.6, lon: 127.5, wind: 175 }, { t: 12, lat: 12.9, lon: 124.1, wind: 175 },
      { t: 15, lat: 13.0, lon: 123.2, wind: 165 }, { t: 19, lat: 13.2, lon: 122.2, wind: 155 },
      { t: 23, lat: 13.1, lon: 121.3, wind: 130 }, { t: 30, lat: 13.0, lon: 119.5, wind: 120 },
    ],
  },
  {
    id: 'noru-2022', name: 'Noru', localName: 'Karding', year: 2022, month: 'Sep', peakWindKmh: 195,
    landfall: 'Burdeos (Polillo), Dingalan (Aurora), across Central Luzon',
    deathsReported: 12,
    impactNote: 'Explosive intensification within 24 hours of landfall.',
    illustrative: true,
    track: [
      { t: 0, lat: 15.3, lon: 125.5, wind: 195 }, { t: 8, lat: 14.9, lon: 122.0, wind: 195 },
      { t: 11, lat: 15.4, lon: 121.4, wind: 195 }, { t: 15, lat: 15.6, lon: 120.5, wind: 140 },
      { t: 20, lat: 15.6, lon: 119.2, wind: 130 },
    ],
  },
];

/**
 * Hypothetical forecast scenarios for the simulation. Each one is a SYNTHETIC track built by
 * shifting a historical analog. It is not a real forecast, and the UI says so.
 */
export interface ForecastScenario {
  id: string;
  label: string;
  description: string;
  basedOn: string; // analog id
  /** lat/lon offset applied to the analog track (degrees) */
  shift: [number, number];
  /** historical analogs offered for comparison with this scenario */
  analogIds: string[];
}

export const FORECAST_SCENARIOS: ForecastScenario[] = [
  {
    id: 'ev-approach', label: 'Eastern Visayas approach',
    description: 'A hypothetical super typhoon approaching Samar–Leyte from the Philippine Sea, modelled on the Haiyan track.',
    basedOn: 'haiyan-2013', shift: [0.15, 0], analogIds: ['haiyan-2013', 'rai-2021', 'bopha-2012'],
  },
  {
    id: 'bicol-approach', label: 'Bicol / Southern Luzon approach',
    description: 'A hypothetical typhoon crossing Catanduanes and Albay towards Batangas, modelled on the Goni track.',
    basedOn: 'goni-2020', shift: [-0.1, 0], analogIds: ['goni-2020', 'kammuri-2019', 'vamco-2020'],
  },
  {
    id: 'north-luzon', label: 'Northern Luzon approach',
    description: 'A hypothetical typhoon making landfall in Cagayan, modelled on the Mangkhut track.',
    basedOn: 'mangkhut-2018', shift: [-0.2, 0], analogIds: ['mangkhut-2018', 'haima-2016', 'noru-2022'],
  },
  {
    id: 'mindanao', label: 'Eastern Mindanao approach',
    description: 'A hypothetical low-latitude typhoon striking Davao Oriental, modelled on the Bopha track.',
    basedOn: 'bopha-2012', shift: [0.1, 0], analogIds: ['bopha-2012', 'rai-2021', 'haiyan-2013'],
  },
];
