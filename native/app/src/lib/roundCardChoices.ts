// #3113: kortene etter runden — hvem som har en brikke, hvilket kort som er
// valgt først, og når kortene vises.
//
// Porten (`roundCardBlock`) har ett hjem her. Rundesidens «Scorekort», tavlas
// rader og selve skjermen spør den samme funksjonen, så de tre kan ikke være
// uenige om hvem som ser kortene. RLS er den ekte porten (`scores select
// gating per mode`, låst i `supabase/tests/scores_finished_game_select_rls_test.sql`):
// en deltaker leser alle slag i et avsluttet spill, en arrangør som ikke spiller
// får ingen.
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { GameBundle } from '../data/gameBundle';
import { displayName } from './display';
import { isScoringSupported } from './formatGate';
import { nameLookup, shortNameLookup } from './leaderboardModel';
import { toRoster } from './roster';
import { isDerivedGame } from './segmentRound';
import { buildTeamCards } from './teamPlay';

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
    const teams = buildTeamCards(toRoster(bundle.players), nameLookup(bundle.players));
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

/**
 * `null` når kortene vises: runden er avsluttet, du står i spillet, formatet
 * føres i appen, og kampen har egne slag (ikke avledet, #2752). En som har
 * trukket seg, står fortsatt i spillet og får slagene av RLS.
 */
export function roundCardBlock(bundle: GameBundle, viewerId: string): RoundCardBlock | null {
  if (!isScoringSupported(bundle.game) || isDerivedGame(bundle.game)) return 'unsupported';
  if (bundle.game.status !== 'finished') return 'not-finished';
  if (!bundle.players.some((player) => player.userId === viewerId)) return 'not-player';
  return null;
}

/** Vises kortene? Svaret rundesiden og tavla spør om. */
export function roundCardOpen(bundle: GameBundle, viewerId: string): boolean {
  return roundCardBlock(bundle, viewerId) === null;
}
