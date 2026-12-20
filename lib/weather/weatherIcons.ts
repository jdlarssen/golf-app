/**
 * The weather symbols on «Hvor og når?» (#2464) — pure data, no imports.
 *
 * Drawn in the stroke style of the artboard `Nyttspill-forslag-vaeret`
 * (24×24 view box, stroke 2, `currentColor`), which draws the sun, the cloud
 * and the rain cloud; the rest follow the same hand. MET has 41 symbol codes
 * (github.com/metno/weathericons, weather/legend.csv); they fall into the 9
 * shapes below. The web draws them as `<path>` and `<circle>`, and the app can
 * draw the same data with react-native-svg.
 */

export type WeatherIconShape = {
  paths: readonly string[];
  circles?: readonly { cx: number; cy: number; r: number }[];
};

const CLOUD_HIGH = 'M7 15h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 7 15z';
const SUN_RAYS = 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4';

export const WEATHER_ICONS = {
  sun: { paths: [SUN_RAYS], circles: [{ cx: 12, cy: 12, r: 4 }] },
  moon: { paths: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'] },
  partlySun: {
    paths: ['M8 2.5v1.5M2.5 8H4M4.1 4.1l1 1M11.9 4.1l-1 1', 'M10 20h7a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.4 1.2A3 3 0 0 0 10 20z'],
    circles: [{ cx: 8, cy: 8, r: 2.5 }],
  },
  partlyMoon: {
    paths: ['M10.5 4.5A4 4 0 1 0 6 10.5a3.5 3.5 0 0 1 4.5-6z', 'M10 20h7a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.4 1.2A3 3 0 0 0 10 20z'],
  },
  cloud: { paths: ['M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 7 18z'] },
  rain: { paths: [CLOUD_HIGH, 'M9 18l-1 3M13 18l-1 3M17 18l-1 3'] },
  sleet: { paths: [CLOUD_HIGH, 'M9 18l-1 3M17 18l-1 3', 'M13 19.5h.01'] },
  snow: { paths: [CLOUD_HIGH, 'M8 18.5h.01M12 18.5h.01M16 18.5h.01M10 21.5h.01M14 21.5h.01'] },
  thunder: { paths: [CLOUD_HIGH, 'M13 16l-2 3.5h3l-2 3.5'] },
  fog: { paths: ['M4 8h16M4 12h16M6 16h12M8 20h8'] },
} as const satisfies Record<string, WeatherIconShape>;

export type WeatherIconName = keyof typeof WEATHER_ICONS;

/** The code without `_day`, `_night` or `_polartwilight`: the key of its text. */
export function symbolBase(symbolCode: string): string {
  return symbolCode.replace(/_(day|night|polartwilight)$/, '');
}

/** Which of the 9 shapes a MET symbol code is drawn as. */
export function weatherIconName(symbolCode: string): WeatherIconName {
  const base = symbolBase(symbolCode);
  const night = symbolCode.endsWith('_night');
  if (base === 'clearsky' || base === 'fair') return night ? 'moon' : 'sun';
  if (base === 'partlycloudy') return night ? 'partlyMoon' : 'partlySun';
  if (base === 'fog') return 'fog';
  if (base.includes('thunder')) return 'thunder';
  if (base.includes('sleet')) return 'sleet';
  if (base.includes('snow')) return 'snow';
  if (base.includes('rain')) return 'rain';
  return 'cloud';
}
