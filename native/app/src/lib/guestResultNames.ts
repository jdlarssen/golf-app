// To gjester med samme navn i «Send resultatet til gjesten» (#3174): linja under navnet
// som viser hvem som er hvem. Skrives adressen på feil rad, får feil person runden.
import { nameKey } from '../../../../lib/names/sameName';
import { cardModeOf, modeCollapsesToTeamCard, type GameMode } from '../../../../lib/scoring/modes/types';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { BOARD_TEAM_TEXT } from './boardCopy';
import { ticketSlot } from './gameTicket';
import { formatMessage } from './kavalkadeCopy';
import { handicapPartText } from './scorecardHeader';
import { teamNameOf } from './teamDisplay';
import { TICKET_TEXT } from './ticketCopy';

/** Laget slik billetten sier det. `null` når formatet ikke har lag. */
function teamText(bundle: GameBundle, userId: string): string | null {
  const slot = ticketSlot(bundle, userId);
  switch (slot.kind) {
    case 'named':
      return slot.name;
    case 'team':
      return teamNameOf(bundle.game)(slot.number);
    case 'side':
      return `${TICKET_TEXT.side} ${slot.number}`;
    default:
      return null;
  }
}

/**
 * «banehandicap 18»: det fulle, uten formatets andel. Scorekortets tall skiller ikke to i en
 * runde uten tildelte slag, for der er det 0 for alle.
 */
function handicapText(bundle: GameBundle, userId: string): string | null {
  const player = bundle.players.find((p) => p.userId === userId);
  const value = player?.fullCourseHandicap ?? player?.courseHandicap;
  return value == null ? null : handicapPartText({ kind: 'course', value });
}

/** Deler laget ball på minst ett hull, står slagene der på kapteinen alene. */
function sharesBall({ game }: GameBundle): boolean {
  const card = cardModeOf(game.gameMode as GameMode, game.modeConfig);
  return Array.from({ length: 18 }, (_, i) => i + 1).some((hole) => modeCollapsesToTeamCard(card, hole));
}

/** Slagene er på telefonen bare for den som får lese dem. Uten slag: `null`, ikke 0. */
function grossText(bundle: GameBundle, scores: readonly LocalScore[], userId: string): string | null {
  if (sharesBall(bundle)) return null;
  const total = scores.reduce((sum, s) => (s.userId === userId ? sum + (s.strokes ?? 0) : sum), 0);
  return total > 0 ? formatMessage(BOARD_TEAM_TEXT.srGross, { total }) : null;
}

const join = (...parts: (string | null)[]) => {
  const line = parts.filter((part) => part !== null).join(' · ');
  return line.charAt(0).toLocaleUpperCase('nb') + line.slice(1);
};

/**
 * Id → linja, bare for dem som har samme navn som en annen på lista: laget og
 * banehandicapet. De som er like der også, får bruttoslagene i tillegg når hver har sin egen ball.
 */
export function linesForSameName(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  guests: readonly { userId: string; name: string }[],
): Map<string, string> {
  const same = guests.filter(({ userId, name }) =>
    guests.some((other) => other.userId !== userId && nameKey(other.name) === nameKey(name)),
  );
  const rows = same.map(({ userId, name }) => ({
    userId,
    name: nameKey(name),
    team: teamText(bundle, userId),
    handicap: handicapText(bundle, userId),
  }));
  const lines = new Map<string, string>();
  for (const row of rows) {
    const isAlike = rows.some(
      (other) =>
        other.userId !== row.userId &&
        other.name === row.name &&
        other.team === row.team &&
        other.handicap === row.handicap,
    );
    const line = join(row.team, row.handicap, isAlike ? grossText(bundle, scores, row.userId) : null);
    if (line !== '') lines.set(row.userId, line);
  }
  return lines;
}
