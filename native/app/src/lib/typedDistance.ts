// Hva tallet spilleren har skrevet i avstanden (Nærmest pinnen) betyr, før det er lagret.
// Grensene og steget eies av `lib/games/sideContest`. `typed` er teksten i feltet, eller
// `null` når spilleren ikke har skrevet noe som venter.
import { parseClaimDistance } from '../../../../lib/games/sideContest';
import { stepDistance } from './sideContestCopy';

/**
 * Avstanden etter + eller −, eller `null` når steget ikke finnes (knappen er grå).
 * Regnes fra det skrevne tallet når det er gyldig, ellers fra det lagrede. Et tomt
 * felt er gyldig og betyr ingen avstand.
 */
export function stepTyped(typed: string | null, saved: number | null, direction: -1 | 1): number | null {
  const parsed = typed === null ? null : parseClaimDistance(typed);
  return stepDistance(parsed?.ok ? parsed.distanceM : saved, direction);
}

export type LeftField =
  | { kind: 'save'; distanceM: number | null }
  | { kind: 'unchanged' }
  | { kind: 'invalid' };

/** Hva som skal skje med det skrevne når spilleren er ferdig i feltet. */
export function leaveTyped(typed: string | null, saved: number | null): LeftField {
  if (typed === null) return { kind: 'unchanged' };
  const parsed = parseClaimDistance(typed);
  if (!parsed.ok) return { kind: 'invalid' };
  return parsed.distanceM === saved ? { kind: 'unchanged' } : { kind: 'save', distanceM: parsed.distanceM };
}
