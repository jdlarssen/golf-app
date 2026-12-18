import { expectedFirstScoreTime, formatTeeOffTime } from '@/lib/format/teeOff';
import { OSLO_ZONE, teeOffZoneSuffix } from '@/lib/format/zoneTime';

/**
 * The two clock times on the pre-round leaderboard (state #3), on the
 * round's own clock (#3099): the tee column's bare «HH:MM», and the first
 * score expected, which carries « lokal tid» for a round outside Norway (the
 * heading has room; the column does not). `zone` is `games.timezone`;
 * null is a round from before #3099, which is Norwegian.
 */
export function preRoundTimes(
  teeOffAt: string | null,
  zone: string | null | undefined,
  locale: string,
): { teeOffLabel: string; firstScoreTime: string | null } {
  if (!teeOffAt) return { teeOffLabel: '—', firstScoreTime: null };
  const z = zone || OSLO_ZONE;
  const d = new Date(teeOffAt);
  return {
    teeOffLabel: formatTeeOffTime(d, z),
    firstScoreTime: `${expectedFirstScoreTime(d, z)}${teeOffZoneSuffix(z, locale)}`,
  };
}
