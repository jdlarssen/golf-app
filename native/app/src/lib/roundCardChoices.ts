// #3113: kortene etter runden — hvem som har en brikke, hvilket kort som er
// valgt først, og når kortene vises.
//
// Porten (`roundCardBlock`) har ett hjem her. Rundesidens «Scorekort», tavlas
// rader og selve skjermen spør den samme funksjonen, så de tre kan ikke være
// uenige om hvem som ser kortene. RLS er den ekte porten (`scores select
// gating per mode`, låst i `supabase/tests/scores_finished_game_select_rls_test.sql`):
// en deltaker leser alle slag i et avsluttet spill, og en admin leser alle slag
// (`is_admin()`, første gren). En arrangør som verken spiller eller er admin,
// får ingen (#3042 K16-4).
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { GameBundle } from '../data/gameBundle';
import { displayName } from './display';
import { isScoringSupported } from './formatGate';
import { nameLookup, shortNameLookup } from './leaderboardModel';
import { toRoster } from './roster';
import { isDerivedGame } from './segmentRound';
import { buildTeamCards } from './teamPlay';
import { teamNameOf } from './teamDisplay';

/** Én brikke i navneraden. */
export interface RoundCardChoice {
  /** Kortet regnes for denne (`playerCardFor`): spilleren, eller lagets kaptein. */
  ownerId: string;
  /** Spillerne kortet gjelder: én, eller laget. */
  memberIds: string[];
  /** Brikkens tekst: fornavnet, eller lagets navn. */
  label: string;
  /** Navnet i overskriften: fullt navn, eller lagets navn. */
  name: string;
}

/**
 * Brikkene, i rekkefølge. Ditt kort først, så de andre alfabetisk på
 * fornavnet. Der laget leverer ett kort (scramble-familien, foursomes og
 * greensome), er det én brikke per lag, og ditt lag først. Patsome har én per
 * spiller, for der leverer hver sitt eget kort. En som har trukket seg, har
 * ingen brikke.
 */
export function roundCardChoices(bundle: GameBundle, viewerId: string): RoundCardChoice[] {
  const mode = bundle.game.gameMode as GameMode;
  if (deliveryCoversWholeTeam(mode)) {
    const teams = buildTeamCards(toRoster(bundle.players), nameLookup(bundle.players), undefined, teamNameOf(bundle.game));
    if (teams.length > 0) {
      const mine = teams.filter((team) => team.memberIds.includes(viewerId));
      const others = teams.filter((team) => !team.memberIds.includes(viewerId));
      return [...mine, ...others].map((team) => ({
        ownerId: team.captainId,
        memberIds: team.memberIds,
        label: team.label,
        name: team.label,
      }));
    }
  }

  const shortName = shortNameLookup(bundle.players);
  const choices = bundle.players
    .filter((player) => player.withdrawnAt == null)
    .map((player) => ({
      ownerId: player.userId,
      memberIds: [player.userId],
      label: shortName(player.userId),
      name: displayName(player),
    }));
  const mine = choices.filter((choice) => choice.ownerId === viewerId);
  const others = choices
    .filter((choice) => choice.ownerId !== viewerId)
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label, 'nb') ||
        (a.ownerId < b.ownerId ? -1 : a.ownerId > b.ownerId ? 1 : 0),
    );
  return [...mine, ...others];
}

/**
 * Kortet som er valgt når skjermen åpnes: spilleren tavla åpnet (`userId` i
 * ruta), ellers ditt eget, og står du ikke på lista, det første. `null` uten
 * brikker.
 */
export function roundCardStart(
  choices: readonly RoundCardChoice[],
  routeUserId: string | undefined,
  viewerId: string,
): string | null {
  const holding = (userId: string | undefined) =>
    userId == null ? undefined : choices.find((choice) => choice.memberIds.includes(userId));
  return (holding(routeUserId) ?? holding(viewerId) ?? choices[0])?.ownerId ?? null;
}

/** Hvorfor kortene ikke vises. */
export type RoundCardBlock = 'not-finished' | 'not-player' | 'unsupported';

/** Det porten vet om seeren utover id-en. */
export interface RoundCardViewer {
  /**
   * `users.is_admin` (`useIsAdmin`). `null` mens svaret hentes, og uten svar
   * slipper porten ingen inn som ikke spiller.
   */
  isAdmin?: boolean | null;
}

/**
 * `null` når kortene vises: runden er avsluttet, du står i spillet eller er
 * admin, formatet føres i appen, og kampen har egne slag (ikke avledet, #2752).
 * En som har trukket seg, står fortsatt i spillet og får slagene av RLS.
 */
export function roundCardBlock(
  bundle: GameBundle,
  viewerId: string,
  viewer: RoundCardViewer = {},
): RoundCardBlock | null {
  if (!isScoringSupported(bundle.game) || isDerivedGame(bundle.game)) return 'unsupported';
  if (bundle.game.status !== 'finished') return 'not-finished';
  if (viewer.isAdmin !== true && !bundle.players.some((player) => player.userId === viewerId)) {
    return 'not-player';
  }
  return null;
}

/** Vises kortene? Svaret rundesiden og tavla spør om. */
export function roundCardOpen(bundle: GameBundle, viewerId: string, viewer: RoundCardViewer = {}): boolean {
  return roundCardBlock(bundle, viewerId, viewer) === null;
}

/**
 * Avgjør adminsvaret porten? Bare for en som ikke spiller, i en avsluttet
 * runde der kortene ellers vises. Da hentes svaret, og kortskjermen venter på
 * det. For alle andre hentes ingenting.
 */
export function roundCardAwaitsAdmin(bundle: GameBundle, viewerId: string): boolean {
  return roundCardBlock(bundle, viewerId) === 'not-player';
}

/**
 * Går «Scorekort» på rundesiden til kortene? Ja når porten er åpen, og mens
 * adminsvaret hentes: da venter kortskjermen på svaret i stedet for at et
 * tidlig trykk havner på eget kort. Ellers går flisa til eget kort, som før.
 */
export function roundCardFromTile(bundle: GameBundle, viewerId: string, viewer: RoundCardViewer): boolean {
  if (roundCardOpen(bundle, viewerId, viewer)) return true;
  return viewer.isAdmin == null && roundCardAwaitsAdmin(bundle, viewerId);
}
