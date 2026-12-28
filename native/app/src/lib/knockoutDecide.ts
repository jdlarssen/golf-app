// #3199 (tegningen «Avgjør matchen»): matchen arrangøren skal avgjøre, og hva hvert
// valg fører til. Bare appen har siden, så ordene står her og ikke i `messages/`.
import type { MiniCupMatchId } from '../../../../lib/games/miniCup';
import {
  ballInRound2,
  knockoutMatchName,
  knockoutPlace,
  sharedPlaceAfterRound1,
  type BallRank,
  type KnockoutMatchName,
} from '../../../../lib/knockout/bracket';
import { matchNameNo } from '../../../../lib/knockout/matchNameNo';
import { ballLabel } from '../../../../lib/knockout/roundPlan';
import { canDecideMatch, type KnockoutBallView, type KnockoutMatchView, type KnockoutView } from '../../../../lib/knockout/view';
import { miniCupT } from './miniCupCopy';

export type MatchToDecide = {
  /** «Semifinale · runde 1, ball B» */
  about: string;
  names: [string, string];
  standing: string;
  question: string;
  options: { userId: string; name: string; then: string }[];
  /** Den arrangøren har valgt før. */
  winnerUserId: string | null;
  note: string;
};

/** `null`: matchen finnes ikke, er vunnet på banen, eller spillerne er ikke kjent. */
export function matchToDecide(
  view: KnockoutView,
  gameId: string,
  matchId: string,
  nameOf: (userId: string) => string,
): MatchToDecide | null {
  const ball = view.balls.find((b) => b.gameId === gameId);
  const match = ball?.matches.find((m) => m.id === matchId);
  if (!ball || !match || !canDecideMatch(view, ball, match)) return null;
  const [one, other] = match.sides as [string, string];
  const goesOn = ball.round === 1 || isFirstNine(match.id);
  const place = match.name.name === 'for_place' ? match.name.place : 0;
  return {
    about: `${miniCupT('matchName', { match: match.name.name, place })} · runde ${ball.round}, ball ${ballLabel(ball.round, ball.ball)}`,
    names: [nameOf(one), nameOf(other)],
    standing: standingOf(match, nameOf),
    question: goesOn ? 'Hvem går videre?' : 'Hvem vinner matchen?',
    options: [
      [one, other],
      [other, one],
    ].map(([winner, loser]) => ({
      userId: winner,
      name: nameOf(winner),
      then: consequence(view, ball, match.id, nameOf(winner), nameOf(loser)),
    })),
    winnerUserId: match.winnerUserId,
    note: `Matchen får merket «Avgjort av arrangøren». Du kan endre valget ${ball.round === 1 ? 'til runde 2 er satt opp' : 'senere'}.`,
  };
}

const isFirstNine = (id: MiniCupMatchId) => id === 'sf1' || id === 'sf2';

/** «Hull 17 og 18 mangler slag. Eva leder med 1 hull.» */
function standingOf({ openHoles, score, sides }: KnockoutMatchView, nameOf: (userId: string) => string): string {
  if (!score || score.holesPlayed === 0) return 'Ingen hull har slag fra begge ennå.';
  const leader = sides[score.holesUp > 0 ? 0 : 1]!;
  const lead = score.holesUp === 0 ? 'Det er likt.' : `${nameOf(leader)} leder med ${Math.abs(score.holesUp)}\u00A0hull.`;
  if (openHoles.length === 0) return lead;
  const holes = [openHoles.slice(0, -1).join(', '), openHoles.at(-1)].filter(Boolean).join(' og ');
  return `Hull ${holes} mangler slag. ${lead}`;
}

function consequence(view: KnockoutView, { round, ball }: KnockoutBallView, id: MiniCupMatchId, winner: string, loser: string): string {
  const bracket = { size: view.size, round, ball };
  if (isFirstNine(id)) {
    const [won, lost] = (['final', 'bronze'] as const).map((next) => matchPhrase(knockoutMatchName(bracket, next)));
    return `${winner} spiller ${won} på hull 10–18. ${loser} spiller ${lost}.`;
  }
  const rank: BallRank = id === 'final' ? 1 : 3;
  const below = (rank + 1) as BallRank;
  if (round === 2) {
    return `${winner} får ${knockoutPlace(bracket, rank)}. plass. ${loser} får ${knockoutPlace(bracket, below)}. plass.`;
  }
  const shared = [rank, below].map((r) => sharedPlaceAfterRound1(view.size, view.round2For, r));
  if (shared[0] !== null && shared[0] === shared[1]) {
    return `${winner} og ${loser} er ferdige og deler ${shared[0]}. plass.`;
  }
  const then = (name: string, r: BallRank, place: number | null, when = '') =>
    place === null
      ? `${name} spiller ${round2Phrase(view, r)}${when}.`
      : `${name} er ferdig og deler ${place}. plass.`;
  return `${then(winner, rank, shared[0], ' i runde 2')} ${then(loser, below, shared[1])}`;
}

/** Det en plass i ballen fører til i runde 2: «finalen», «semifinale» eller «om plass 5–8». */
function round2Phrase({ size }: KnockoutView, rank: BallRank): string {
  const bracket = { size, round: 2, ball: ballInRound2(size, rank) } as const;
  if (size === 8) return matchPhrase(knockoutMatchName(bracket, rank % 2 === 1 ? 'final' : 'bronze'));
  if (bracket.ball === 1) return 'semifinale';
  return `om plass ${knockoutPlace(bracket, 1)}–${knockoutPlace(bracket, 4)}`;
}

const matchPhrase = (name: KnockoutMatchName) =>
  name.name === 'for_place' ? `om ${name.place}. plass` : matchNameNo(name);
