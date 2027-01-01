import type { StartType } from './startType';

/**
 * The formats where the order of the holes decides who wins what. The engines walk
 * hole 1 to 18. In skins and wolf a halved hole carries over to the next one. In
 * byttelag (#3209) it can too, and a withdrawal counts from the last hole played.
 */
const ORDER_DECIDES: ReadonlySet<string> = new Set(['skins', 'wolf', 'mixed_round']);

/**
 * When to ask the group to start on hole 1 (#3174): before the round has begun,
 * in the formats above. Not in a shotgun, where every group has its own hole.
 *
 * The one home for the rule, on the web and in the app: the setup (no `status`
 * yet) and the round's page. The words are `wizard.sections.startHole.note`.
 */
export function showsStartHoleNote({
  mode,
  startType = 'first_tee',
  status = 'draft',
}: {
  mode: string;
  startType?: StartType;
  status?: string;
}): boolean {
  const beforeStart = status === 'draft' || status === 'scheduled';
  return beforeStart && startType !== 'shotgun' && ORDER_DECIDES.has(mode);
}
