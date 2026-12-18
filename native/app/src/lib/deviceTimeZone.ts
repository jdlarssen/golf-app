// #3099: sona til telefonen, til `games.timezone` på en ny runde.
//
// `Intl.DateTimeFormat().resolvedOptions().timeZone` fungerer i Hermes på iOS og
// Android (sjekket i #3099, PR #3103), så appen trenger ikke `expo-localization`.
// Navnet går gjennom `resolveTimeZone`, den samme porten som nettet bruker: bare et
// IANA-navn som både `Intl` og Postgres leser likt slipper gjennom. En forskyvning som
// «+03:00», et tomt svar eller en feil gir Oslo, som er rundens sone før #3099.
import { resolveTimeZone } from '../../../../lib/format/zoneTime';

const FALLBACK_ZONE = 'Europe/Oslo';

/** Telefonens sone som IANA-navn («Asia/Dubai»), ellers `Europe/Oslo`. */
export function deviceTimeZone(): string {
  try {
    return resolveTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return FALLBACK_ZONE;
  }
}
