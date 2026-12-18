/**
 * The rule behind the wizard's default tee-off (#1171, #2438): the first
 * upcoming Saturday at 09:00. On a Saturday before 09:00 that is today, later
 * on a Saturday it is next week.
 *
 * Wall-clock parts in, days out, with no imports and no time zone: the web
 * reads the parts on Oslo's clock (`defaultTeeOffAt`), the app (#3097 PR 4)
 * reads them on the phone's own, because Hermes has no ICU time zones.
 */
export const DEFAULT_TEE_OFF_HOUR = 9;

/** Saturday, as `Date#getDay` and `osloParts` count (Sunday 0). */
const SATURDAY = 6;

/** Days from today to the default tee-off. `weekday`: Sunday 0 … Saturday 6. */
export function daysToDefaultTeeOff(weekday: number, hour: number): number {
  if (weekday === SATURDAY) return hour < DEFAULT_TEE_OFF_HOUR ? 0 : 7;
  return SATURDAY - weekday;
}
