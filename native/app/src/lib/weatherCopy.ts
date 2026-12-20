// native/app/src/lib/weatherCopy.ts
// #2464 PR 2: ordene i værlinja på appens «Hvor og når?».
//
// Speilet ordrett fra nettets `messages/no.json` → `wizard.weather.*`.
// `weatherCopy.test.ts` krever likhet tegn for tegn, så en endring på nettet gjør
// CI rød til appen følger etter. Symboltekstene er MET sine (metno/weathericons,
// `weather/legend.csv`), med symbolkoden uten `_day`/`_night` som nøkkel.
import { tempRangeText, type RoundWeather } from '../../../../lib/weather/forecastWindow';
import { symbolBase } from '../../../../lib/weather/weatherIcons';

export const WEATHER_TEXT = {
  window: (from: string, to: string) => `kl. ${from}–${to}:`,
  credit: 'Værdata fra Meteorologisk institutt.',
  creditNote: 'Varselet blir mer presist jo nærmere runden dere kommer.',
  label: 'Været for runden',
  until: 'til',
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

/** Skjermlesertekst for symbolet; en kode MET legger til senere får «Været for runden». */
export function weatherSymbolText(symbolCode: string): string {
  return WEATHER_SYMBOL_TEXT[symbolBase(symbolCode)] ?? WEATHER_TEXT.label;
}

/** «4–7°», «4°» eller «−3 til 1°», som nettets `wizard.weather.temp` med `tempRangeText`. */
export function weatherTempText(weather: Pick<RoundWeather, 'tempMinC' | 'tempMaxC'>): string {
  return `${tempRangeText(weather, WEATHER_TEXT.until)}°`;
}

/** «1,2 mm», som nettets `wizard.weather.precip`. */
export function weatherPrecipText(precipMm: number): string {
  return `${String(precipMm).replace('.', ',')} mm`;
}
