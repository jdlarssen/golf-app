/**
 * When a round may confirm its course's place (#2464 part 3) — pure TS, no
 * imports (Type A). Shared by the server's position report and the app's
 * card, so both ask the same question.
 *
 * The contract says «a round going on at the course today». A game can stay
 * `active` for days when nobody ends it, so status alone is not enough: the
 * tee-off (or, without one, when the game was made) must lie within the last
 * 12 hours, and at most 1 hour ahead. A round in a simulator league is never
 * on the course, whatever course it names.
 */

export const REPORT_WINDOW_HOURS = 12;
const HOUR_MS = 3_600_000;

export function roundCanReportPosition(
  round: { teeOffAt: string | null; createdAt: string | null; simulator: boolean },
  nowMs: number,
): boolean {
  if (round.simulator) return false;
  const anchor = Date.parse(round.teeOffAt ?? round.createdAt ?? '');
  if (!Number.isFinite(anchor)) return false;
  return anchor >= nowMs - REPORT_WINDOW_HOURS * HOUR_MS && anchor <= nowMs + HOUR_MS;
}
