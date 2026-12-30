// The page for a whole knockout as a tree (#3199): the way to the final column by
// column, and the matches for places under it. One home for web and app.
//
// The matches are the rows of the list (`listText.ts`), so the two never show
// another match or another name. Only a player nobody knows yet has words of its
// own here: the card has no other match beside it that says «vinnerne møtes».
//
// Pure file, no server imports: the app bundles it through Metro.
import { buildKnockoutBallConfig, type MatchSideRef, type MiniCupMatchId } from '@/lib/games/miniCup';
import { knockoutMatchName, nextRoundBalls, type BallSeats } from './bracket';
import {
  knockoutList,
  named,
  seatName,
  type KnockoutListBall,
  type KnockoutListOptions,
  type KnockoutListRound,
  type KnockoutListRow,
  type KnockoutListSide,
} from './listText';
import { ballLabel } from './roundPlan';
import { knockoutBallCount, type KnockoutRound, type KnockoutSize } from './setup';
import type { KnockoutView, UpcomingSeat } from './view';

export type KnockoutTreeMatch = Pick<KnockoutListRow, 'key' | 'result' | 'decide' | 'open' | 'label'> & {
  /** The winner first. `null` when the ball is deleted. */
  sides: [KnockoutListSide, KnockoutListSide] | null;
  /** «Ballen er slettet» */
  note: string | null;
};

export type KnockoutTreeColumn = { key: string; title: string; matches: KnockoutTreeMatch[] };

export type KnockoutTree = {
  /** Match `n` in a column has the winners of match `2n` and `2n + 1` in the one before. */
  columns: KnockoutTreeColumn[];
  /** For the organiser: the matches nobody won in a ball that is finished. */
  undecided: KnockoutListBall[];
  /** «Ball A · Rettet etter at runde 2 ble satt opp»: why its winner is not the one in the next column. */
  corrected: string[];
  /** Round 2 without the matches in the tree. */
  places: { title: string; balls: KnockoutListBall[] };
  /**
   * The same for round 1. `note` has the four in the ball until the match for places has
   * its players, so the page always says who plays in ball A. `isOpen`: round 1 is not
   * over, or one of the matches waits for the organiser.
   */
  placings: { title: string; summary: string; isOpen: boolean; balls: KnockoutListBall[] };
};

/** Where a match in the tree is played. */
type Place = { round: KnockoutRound; ball: number; id: MiniCupMatchId };

/** `null` when the knockout is stopped: then no match leads to a final. */
export function knockoutTree(view: KnockoutView, opts: KnockoutListOptions): KnockoutTree | null {
  if (view.state === 'stopped') return null;
  const { t } = opts;
  const { rounds } = knockoutList(view, opts);
  const columns = columnsOf(view.size);
  const inTree = new Set(columns.flat().map(placeKey));

  const without = (no: KnockoutRound) =>
    roundOf(rounds, no).balls.map((ball, i) => ({
      ...ball,
      rows: ball.rows.filter((row) => !inTree.has(placeKey({ round: no, ball: i + 1, id: row.matchId }))),
    }));
  const placings = without(1).map((ball, i) =>
    ball.rows.some((row) => row.unknown !== null) ? { ...ball, note: fourIn(view, i + 1, opts) } : ball,
  );
  const undecided = view.balls
    .filter((ball) => ball.status === 'finished')
    .flatMap(({ round, ball }) => {
      const shown = roundOf(rounds, round).balls[ball - 1];
      const rows = shown.rows.filter(waitsForOrganiser);
      return rows.length > 0 ? [{ ...shown, note: null, rows }] : [];
    });

  return {
    columns: columns.map((places) => {
      const { round, ball, id } = places[0];
      const { name } = knockoutMatchName({ size: view.size, round, ball }, id)!;
      return {
        key: name,
        title: t('tree.column', { match: name }),
        matches: places.map((place) => treeMatch(view, rounds, place, opts)),
      };
    }),
    undecided,
    corrected: view.balls
      .filter((ball) => ball.round === 1 && ball.changedAfterLock)
      .map(({ ball }) => `${roundOf(rounds, 1).balls[ball - 1].title} · ${t('list.corrected')}`),
    places: {
      title: t('tree.places'),
      balls: without(2).map((ball, i) => (i === 0 ? { ...ball, rows: ball.rows.map((row) => bronzeWords(row, opts)) } : ball)),
    },
    placings: {
      title: t('tree.placings'),
      summary: t('list.matchesDone', { n: placings.flatMap((ball) => ball.rows).filter(hasWinner).length }),
      isOpen:
        view.balls.some((ball) => ball.round === 1 && ball.status !== 'finished') ||
        undecided.some((ball) => ball.rows.some((row) => placings.some((b) => b.rows.includes(row)))),
      balls: placings,
    },
  };
}

/** «Anna, Dina, Bo, Cato», as they are drawn. */
const fourIn = (view: KnockoutView, ball: number, { nameOf }: KnockoutListOptions) =>
  [...view.balls.find((b) => b.round === 1 && b.ball === ball)!.players]
    .sort((a, b) => a.seat - b.seat)
    .map(({ userId }) => nameOf(userId))
    .join(', ');

const placeKey = ({ round, ball, id }: Place) => `${round}-${ball}-${id}`;
const roundOf = (rounds: KnockoutListRound[], no: KnockoutRound) => rounds.find((round) => round.round === no)!;
const hasWinner = ({ sides }: KnockoutListRow) => sides?.some((side) => side.won) ?? false;
/** A match the organiser can decide, and nobody has won. */
export const waitsForOrganiser = (row: KnockoutListRow) => row.decide !== null && !hasWinner(row);

/** The way to the final, from the first column. */
function columnsOf(size: KnockoutSize): Place[][] {
  const round1 = Array.from({ length: knockoutBallCount(size, 1, 'all') }, (_, i) => i + 1);
  const final: Place = { round: 2, ball: 1, id: 'final' };
  return [
    round1.flatMap((ball): Place[] => [{ round: 1, ball, id: 'sf1' }, { round: 1, ball, id: 'sf2' }]),
    round1.map((ball): Place => ({ round: 1, ball, id: 'final' })),
    ...(size === 16 ? [[{ ...final, id: 'sf1' }, { ...final, id: 'sf2' }] satisfies Place[]] : []),
    [final],
  ];
}

function treeMatch(
  view: KnockoutView,
  rounds: KnockoutListRound[],
  place: Place,
  opts: KnockoutListOptions,
): KnockoutTreeMatch {
  const { t } = opts;
  const { round, ball, id } = place;
  const shown = roundOf(rounds, round).balls[ball - 1];
  const row = shown.rows.find(({ matchId }) => matchId === id);
  // The card has no room for the ball. A list has it over the matches; here only a screen reader says it.
  const inBall = round === 1 ? [t('list.inBall', { ball: ballLabel(1, ball) }), shown.time, shown.note] : [];
  const spoken = (label: string) => [inBall.length ? label.replace(/\.$/, '') : label, ...inBall].filter(Boolean).join(', ');
  const bracket = { size: view.size, round, ball };
  const name = `${t('matchName', named(knockoutMatchName(bracket, id)!))}:`;
  if (!row && round === 1) {
    const note = t('list.ballDeleted');
    return { key: placeKey(place), sides: null, note, result: null, decide: null, open: null, label: `${name} ${note}` };
  }
  if (row?.sides) {
    const [first, second] = row.sides;
    return { ...pick(row), label: spoken(row.label), sides: second.won ? [second, first] : [first, second], note: null };
  }
  const { from, to, sides: refs } = buildKnockoutBallConfig({ bracket }).matches.find((match) => match.id === id)!;
  const sides = refs.map((ref) => sideOf(view, place, ref, opts)) as [KnockoutListSide, KnockoutListSide];
  const who = t('versus', { a: sides[0].name, b: sides[1].name });
  return {
    ...(row ? pick(row) : { key: placeKey(place), result: null, decide: null, open: null }),
    sides,
    note: null,
    label: spoken(`${name} ${who}, ${row?.why.replaceAll(' · ', ', ') ?? t('holes', { from, to })}`),
  };
}

const pick = ({ key, result, decide, open, label }: KnockoutListRow) => ({ key, result, decide, open, label });

/** The player, or who it can still be: «Anna eller Eva», «vinneren av ball A eller B». */
function sideOf(
  view: KnockoutView,
  { round, ball }: Omit<Place, 'id'>,
  ref: MatchSideRef<MiniCupMatchId>,
  opts: KnockoutListOptions,
): KnockoutListSide {
  const { t, nameOf } = opts;
  const played = view.balls.find((b) => b.round === round && b.ball === ball);
  const config = buildKnockoutBallConfig({ bracket: { size: view.size, round, ball } });
  const known = (matchId: MiniCupMatchId, side: number) => played?.matches.find((m) => m.id === matchId)?.sides[side] ?? null;
  const seatOf = (side: MatchSideRef<MiniCupMatchId>): UpcomingSeat | null =>
    'seat' in side && !played ? round2Seats(view)[ball - 1][side.seat - 1] : null;

  if ('seat' in ref) {
    const seat = seatOf(ref);
    return { name: seat ? seatName(seat, opts) : t('openSeat'), won: false, isPlayer: seat !== null && 'userId' in seat };
  }

  // The winner of an earlier match in the same ball: known as soon as that one is
  // decided, though the engine seats the two first when both are.
  const from = 'winner_of' in ref ? ref.winner_of : ref.loser_of;
  const winner = 'winner_of' in ref ? played?.matches.find((m) => m.id === from)?.winnerUserId : null;
  if (winner) return { name: nameOf(winner), won: false, isPlayer: true };
  const before = config.matches.find((match) => match.id === from)!;
  const seats = before.sides.map((side, i): UpcomingSeat | null => {
    const userId = known(from, i);
    return userId === null ? seatOf(side) : { userId };
  });
  const [a, b] = seats;
  const isBall = (seat: UpcomingSeat | null): seat is Extract<UpcomingSeat, { ball: number }> => seat !== null && 'ball' in seat;
  if (isBall(a) && isBall(b) && a.rank === 1 && b.rank === 1) {
    return { name: t('tree.winnerOfEither', { a: ballLabel(1, a.ball), b: ballLabel(1, b.ball) }), won: false, isPlayer: false };
  }
  // «vinneren av ball A eller Eva» reads as one ball or a player, so the name is first.
  const [first, second] = isBall(a) ? [b, a] : [a, b];
  const words = (seat: UpcomingSeat | null) => (seat ? seatName(seat, opts) : t('tree.openSeat'));
  return { name: t('tree.either', { a: words(first), b: words(second) }), won: false, isPlayer: false };
}

/** Who sits where in round 2, also when the first ball there is deleted: then the places in round 1 say it. */
function round2Seats(view: KnockoutView): UpcomingSeat[][] {
  if (view.upcoming.length > 0) return view.upcoming;
  const seats = new Map<string, UpcomingSeat>();
  const orders = Array.from({ length: knockoutBallCount(view.size, 1, 'all') }, (_, i) => {
    const order = view.balls.find((b) => b.round === 1 && b.ball === i + 1)?.order;
    return ([1, 2, 3, 4] as const).map((rank) => {
      const key = `${i + 1}:${rank}`;
      seats.set(key, order ? { userId: order[rank - 1] } : { rank, ball: i + 1 });
      return key;
    }) as BallSeats;
  });
  return nextRoundBalls(view.size, view.round2For, orders).map((ball) => ball.map((key) => seats.get(key)!));
}

/** The bronze final stands alone under the tree, so it says which losers it waits for. */
function bronzeWords(row: KnockoutListRow, { t }: KnockoutListOptions): KnockoutListRow {
  if (row.unknown === null) return row;
  const unknown = t('tree.semifinalLosers');
  return { ...row, unknown, label: row.label.replace(row.unknown, unknown) };
}
