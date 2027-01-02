// native/app/src/components/create/TeeOffWeather.tsx
// #2464 PR 2: været på banen for runden, én linje under sonen («Norsk tid») i
// `TeeOffPicker`, som nettets `TeeOffWeather` på steg 3. Linja gjelder fra
// tee-off til 6 timer etter («kl. 10–16: 4–7°, 1,2 mm», eierens regel 20.12).
//
// Varselet hentes én gang per bane (`fetchCourseWeather`); å bytte dag eller
// klokkeslett regner en annen periode (`forecastWindow`, delt med nettet). Mens det
// hentes, uten nett, uten sted for banen eller for en dag utenfor varselet
// står ingenting: ingen plassholder og ingen feilmelding.
//
// Det finnes ikke noe app-artboard for været. Linja følger nettets mål
// (symbol 22, temperatur 15 halvfet, nedbør 11) og `TeeOffPicker` sin muted
// tekst. Kreditten åpner yr.no i nettleseren.
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { forecastWindow, windowClock, type WeatherStep } from '../../../../../lib/weather/forecastWindow';
import { WEATHER_ICONS, weatherIconName } from '../../../../../lib/weather/weatherIcons';
import { fetchCourseWeather } from '../../data/courseWeather';
import { useStackedText } from '../../lib/useStackedText';
import { WEATHER_TEXT, weatherPrecipText, weatherSymbolText, weatherTempText } from '../../lib/weatherCopy';
import { FONTS, TAP, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';

const YR_URL = 'https://www.yr.no/';

export function TeeOffWeather({ courseId, teeOffIso, zone }: { courseId: string; teeOffIso: string; zone: string }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const [loaded, setLoaded] = useState<{ courseId: string; steps: WeatherStep[] | null } | null>(null);

  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    void (async () => {
      const steps = await fetchCourseWeather(courseId);
      if (!cancelled) setLoaded({ courseId, steps });
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const steps = loaded?.courseId === courseId ? loaded.steps : null;
  const weather = forecastWindow(steps, teeOffIso);
  if (!courseId || !weather) return null;

  const icon = WEATHER_ICONS[weatherIconName(weather.symbolCode)];
  return (
    <View style={styles.stack} testID="create-teeoff-weather">
      <View style={[styles.row, stacked && styles.rowWraps]}>
        <Text style={[styles.window, { color: colors.muted }]} testID="create-teeoff-weather-window">
          {WEATHER_TEXT.window(windowClock(weather.fromIso, zone, '.'), windowClock(weather.toIso, zone, '.'))}
        </Text>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={weatherSymbolText(weather.symbolCode)}
          testID="create-teeoff-weather-symbol"
        >
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            {'circles' in icon ? icon.circles.map((c) => <Circle key={`${c.cx}-${c.cy}`} cx={c.cx} cy={c.cy} r={c.r} />) : null}
            {icon.paths.map((d) => (
              <Path key={d} d={d} />
            ))}
          </Svg>
        </View>
        <Text style={[styles.temp, { color: colors.text }]} testID="create-teeoff-weather-temp">
          {weatherTempText(weather)}
        </Text>
        {stacked ? null : (
          <Text style={[styles.precip, { color: colors.muted }]} importantForAccessibility="no" accessibilityElementsHidden>
            ·
          </Text>
        )}
        <Text style={[styles.precip, { color: colors.muted }]} testID="create-teeoff-weather-precip">
          {weatherPrecipText(weather.precipMm)}
        </Text>
      </View>
      <Tap
        accessibilityRole="link"
        // Both sentences, as the web reads them: a label replaces the text inside.
        accessibilityLabel={`${WEATHER_TEXT.credit} ${WEATHER_TEXT.creditNote}`}
        onPress={() => {
          void Linking.openURL(YR_URL).catch(() => {});
        }}
        style={styles.credit}
        testID="create-teeoff-weather-credit"
      >
        <Text style={[styles.creditText, { color: colors.muted }]}>
          <Text style={styles.creditLink}>{WEATHER_TEXT.credit}</Text> {WEATHER_TEXT.creditNote}
        </Text>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Med stor skrift går temperaturen og nedbøren ned når de ikke får plass (#3044). Da står «·» ikke.
  rowWraps: { flexWrap: 'wrap' },
  window: { ...interLine(13, 16), fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  temp: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold, fontVariant: ['tabular-nums'] },
  precip: { ...interLine(11, 14), fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  credit: { minHeight: TAP, justifyContent: 'center' },
  creditText: { ...interLine(12, 17.4, { multiline: true }), fontFamily: FONTS.sans },
  creditLink: { textDecorationLine: 'underline' },
});
