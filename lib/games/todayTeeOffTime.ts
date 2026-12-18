/**
 * «I dag» on «Hvor og når?» (#3097 PR 4, orchestrator's choice B): when the
 * time already set has passed today, it moves to the next whole quarter hour
 * after now. A time still ahead, or within the past-tee-off grace
 * (`TEE_OFF_PAST_GRACE_MS`, the same margin `isTeeOffInPast` allows), stays:
 * that time would publish, so moving it would only surprise the organiser.
 *
 * Minutes since midnight in, minutes out, with no time zone: the web reads
 * them on Oslo's wall clock, the app on the phone's (Hermes has no ICU time
 * zones). One home for both (trap 4).
 */
import { TEE_OFF_PAST_GRACE_MS } from './gamePayload';

/** The step the time moves to: whole quarter hours. */
export const TODAY_TEE_OFF_STEP_MINUTES = 15;

const GRACE_MINUTES = TEE_OFF_PAST_GRACE_MS / 60_000;
const DAY_MINUTES = 24 * 60;

/**
 * The time «I dag» keeps or moves to, as minutes since midnight. `null`: the
 * time stays, because no quarter hour is left today (after 23:45); the
 * past-tee-off error then says so.
 */
export function todayTeeOffMinutes(setMinutes: number, nowMinutes: number): number | null {
  // Strictly inside the grace: the past check counts seconds, so a time on the
  // edge (whole minutes equal) has already passed.
  if (setMinutes > nowMinutes - GRACE_MINUTES) return setMinutes;
  const next = (Math.floor(nowMinutes / TODAY_TEE_OFF_STEP_MINUTES) + 1) * TODAY_TEE_OFF_STEP_MINUTES;
  return next < DAY_MINUTES ? next : null;
}
