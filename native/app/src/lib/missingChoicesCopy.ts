// Tekstene om hull uten Wolf- eller bingovalg. De er webbens
// `game.missingChoices.*` tegn for tegn (`missingChoicesCopy.test.ts` låser dem).
import { missingChoicesMessage, type MissingChoices } from '../../../../lib/games/missingChoices';
import { playerName } from '../../../../lib/names/playerName';
import { formatNameList, shortNamesByUserId } from './display';
import { formatMessage } from './kavalkadeCopy';

export const MISSING_CHOICES_TEXT = {
  wolfNamed: 'Hull {holes} mangler Wolf-valget til {name}. Hullet gir ingen poeng.',
  wolf: 'Hull {holes} mangler Wolf-valget. {count, plural, one {Hullet gir} other {Hullene gir}} ingen poeng.',
  bingo: 'Hull {holes} mangler bingo, bango og bongo. {count, plural, one {Hullet gir} other {Hullene gir}} ingen poeng.',
  undo: 'Dette kan bare angres av arrangøren.',
  goToHole: 'Gå til hull {hole}',
  deliverAnyway: 'Lever likevel',
} as const;

/** Bare i appen: på nettet er valgene lest før knappen kan trykkes. */
export const CHOICES_CHECK_TEXT = {
  checking: 'Sjekker valgene …',
  stopped: 'Kortet er ikke levert. Trykk «Lever» igjen.',
} as const;

/** «Hull 5 mangler Wolf-valget til Kari. Hullet gir ingen poeng.» */
export function missingChoicesLine(
  missing: MissingChoices,
  players: Parameters<typeof shortNamesByUserId>[0],
): string {
  const known = players.filter((p) => playerName(p));
  const names = shortNamesByUserId(known);
  const message = missingChoicesMessage(missing, (id) => names.get(id) ?? null, formatNameList);
  return formatMessage(MISSING_CHOICES_TEXT[message.key], message.values);
}

export function goToHoleLabel(hole: number): string {
  return formatMessage(MISSING_CHOICES_TEXT.goToHole, { hole });
}
