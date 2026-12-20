// native/app/src/lib/weatherCopy.test.ts
// #2464 PR 2: paritets-porten mellom værlinja i appen og nettets
// `messages/no.json` → `wizard.weather.*`, tegn for tegn.
import source from '../../../../messages/no.json';
import { WEATHER_SYMBOL_TEXT, WEATHER_TEXT, weatherPrecipText, weatherSymbolText, weatherTempText } from './weatherCopy';

const weather = source.wizard.weather;
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));

describe('paritet med messages/no.json', () => {
  it('tidsrommet, kreditten og etiketten', () => {
    expect(WEATHER_TEXT.window('10', '16')).toBe(fill(weather.window, { from: '10', to: '16' }));
    expect(WEATHER_TEXT.credit).toBe(weather.credit);
    expect(WEATHER_TEXT.creditNote).toBe(weather.creditNote);
    expect(WEATHER_TEXT.label).toBe(weather.label);
    expect(WEATHER_TEXT.until).toBe(weather.until);
  });

  it('alle symboltekstene, og ingen andre', () => {
    expect(WEATHER_SYMBOL_TEXT).toEqual(weather.symbols);
  });

  it('temperatur og nedbør med nettets maler', () => {
    expect(weatherTempText({ tempMinC: 4, tempMaxC: 7 })).toBe(fill(weather.temp, { temp: '4–7' }));
    expect(weatherTempText({ tempMinC: 3, tempMaxC: 3 })).toBe(fill(weather.temp, { temp: '3' }));
    expect(weatherTempText({ tempMinC: -3, tempMaxC: 1 })).toBe(fill(weather.temp, { temp: `\u22123 ${weather.until} 1` }));
    expect(weatherPrecipText(1.2)).toBe(fill(weather.precip, { mm: '1,2' }));
    expect(weatherPrecipText(0)).toBe(fill(weather.precip, { mm: '0' }));
  });

  it('symbolteksten slår opp koden uten døgnendelsen', () => {
    expect(weatherSymbolText('lightrain')).toBe('Lett regn');
    expect(weatherSymbolText('partlycloudy_night')).toBe('Delvis skyet');
    expect(weatherSymbolText('ukjentkode_day')).toBe(WEATHER_TEXT.label);
  });
});
