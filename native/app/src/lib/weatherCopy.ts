// native/app/src/lib/weatherCopy.ts
// #2464 PR 2: ordene i værlinja på appens «Hvor og når?».
//
// Speilet ordrett fra nettets `messages/no.json` → `wizard.weather.*`.
// `weatherCopy.test.ts` krever likhet tegn for tegn, så en endring på nettet gjør
// CI rød til appen følger etter. Symboltekstene er MET sine (metno/weathericons,
// `weather/legend.csv`), med symbolkoden uten `_day`/`_night` som nøkkel.
import { symbolBase } from '../../../../lib/weather/weatherIcons';

export const WEATHER_TEXT = {
  credit: 'Værdata fra Meteorologisk institutt.',
  creditNote: 'Varselet blir mer presist jo nærmere runden dere kommer.',
  label: 'Været ved tee-off',
} as const;

export const WEATHER_SYMBOL_TEXT: Record<string, string> = {
  clearsky: 'Klarvær',
  fair: 'Lettskyet',
  partlycloudy: 'Delvis skyet',
  cloudy: 'Skyet',
  lightrainshowers: 'Lette regnbyger',
  rainshowers: 'Regnbyger',
  heavyrainshowers: 'Kraftige regnbyger',
  lightrainshowersandthunder: 'Lette regnbyger og torden',
  rainshowersandthunder: 'Regnbyger og torden',
  heavyrainshowersandthunder: 'Kraftige regnbyger og torden',
  lightsleetshowers: 'Lette sluddbyger',
  sleetshowers: 'Sluddbyger',
  heavysleetshowers: 'Kraftige sluddbyger',
  lightssleetshowersandthunder: 'Lette sluddbyger og torden',
  sleetshowersandthunder: 'Sluddbyger og torden',
  heavysleetshowersandthunder: 'Kraftige sluddbyger og torden',
  lightsnowshowers: 'Lette snøbyger',
  snowshowers: 'Snøbyger',
  heavysnowshowers: 'Kraftige snøbyger',
  lightssnowshowersandthunder: 'Lette snøbyger og torden',
  snowshowersandthunder: 'Snøbyger og torden',
  heavysnowshowersandthunder: 'Kraftige snøbyger og torden',
  lightrain: 'Lett regn',
  rain: 'Regn',
  heavyrain: 'Kraftig regn',
  lightrainandthunder: 'Lett regn og torden',
  rainandthunder: 'Regn og torden',
  heavyrainandthunder: 'Kraftig regn og torden',
  lightsleet: 'Lett sludd',
  sleet: 'Sludd',
  heavysleet: 'Kraftig sludd',
  lightsleetandthunder: 'Lett sludd og torden',
  sleetandthunder: 'Sludd og torden',
  heavysleetandthunder: 'Kraftig sludd og torden',
  lightsnow: 'Lett snø',
  snow: 'Snø',
  heavysnow: 'Kraftig snø',
  lightsnowandthunder: 'Lett snø og torden',
  snowandthunder: 'Snø og torden',
  heavysnowandthunder: 'Kraftig snø og torden',
  fog: 'Tåke',
};

/** Skjermlesertekst for symbolet; en kode MET legger til senere får «Været ved tee-off». */
export function weatherSymbolText(symbolCode: string): string {
  return WEATHER_SYMBOL_TEXT[symbolBase(symbolCode)] ?? WEATHER_TEXT.label;
}

/** «3°», som nettets `wizard.weather.temp`. */
export function weatherTempText(tempC: number): string {
  return `${tempC}°`;
}

/** «0,2 mm», eller «2,4 mm på 6 t» for et 6-timers steg (nettets `precip`/`precip6h`). */
export function weatherPrecipText(precipMm: number, periodHours: 1 | 6): string {
  const mm = String(precipMm).replace('.', ',');
  return periodHours === 6 ? `${mm} mm på 6 t` : `${mm} mm`;
}
