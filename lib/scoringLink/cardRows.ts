import type { LinkCard, LinkGame } from './types';

/**
 * Who has a row on a hole (#3174): one per player, or one per team where the
 * team plays one ball. A team's strokes are on one player's row, the same one
 * the app and the matches read.
 */
export type CardRow = {
  /** The player the strokes are saved on. */
  ownerId: string;
  name: string;
  /** «Furu» under a team's row, null for a player. */
  teamName: string | null;
  isGuest: boolean;
  /** Locked: the player, or somebody on the team, has delivered. */
  delivered: boolean;
  /** The player, or everybody on the team, has delivered: nobody is asked for a stroke. */
  finished: boolean;
  par: number;
};

const TEAM_BALL: readonly LinkGame[] = ['foursomes', 'greensome'];

/** What the group plays on a hole. Empty on a card a phone kept from before there was team ball. */
export function gamesOn(card: LinkCard, hole: number): readonly LinkGame[] {
  return card.holeGames?.[hole - 1] ?? [];
}

export function sharesBallOn(card: LinkCard, hole: number): boolean {
  return gamesOn(card, hole).some((game) => TEAM_BALL.includes(game));
}

export function rowsOn(card: LinkCard, hole: number): CardRow[] {
  if (!sharesBallOn(card, hole)) {
    return card.players.map((player) => ({
      ownerId: player.id,
      name: player.name,
      teamName: null,
      isGuest: player.isGuest,
      delivered: player.delivered,
      finished: player.delivered,
      par: player.pars[hole - 1]!,
    }));
  }
  return (card.teams ?? []).flatMap((team) => {
    const members = card.players.filter((player) => team.playerIds.includes(player.id));
    const owner = members.find((player) => player.id === team.ownerId);
    if (!owner) return [];
    return {
      ownerId: owner.id,
      name: members.map((player) => player.name).join(' / '),
      teamName: team.name,
      isGuest: false,
      delivered: members.some((player) => player.delivered),
      finished: members.every((player) => player.delivered),
      par: owner.pars[hole - 1]!,
    };
  });
}

/** Whose row has the player's strokes on a hole: their own, or the team's. */
export function rowOwner(card: LinkCard, playerId: string, hole: number): string {
  if (!sharesBallOn(card, hole)) return playerId;
  return card.teams?.find((team) => team.playerIds.includes(playerId))?.ownerId ?? playerId;
}
