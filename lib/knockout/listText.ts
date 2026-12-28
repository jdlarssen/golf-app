// The page for a whole knockout as a list (#3199): the reader's own match, and the
// two rounds ball by ball. Round 1 stands first until round 2 is set up. One home
// for web and app, so the two show the same matches in the same order with the
// same names.
//
// The sentences are `miniCup` in `messages/*.json`: the web passes next-intl's
// `t`, the app its hand copy. The caller says how a day and a clock are written.
//
// Pure file, no server imports: the app bundles it through Metro.
import { buildKnockoutBallConfig, type MiniCupMatchId } from '@/lib/games/miniCup';
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import { knockoutMatchName, knockoutPlace, type KnockoutMatchName } from './bracket';
import { knockoutStepFor, type KnockoutStep } from './knockoutStep';
import { ballLabel } from './roundPlan';
import { BALL_PLAYERS, knockoutBallCount, type KnockoutRound } from './setup';
import { canDecideMatch, type KnockoutBallView, type KnockoutMatchView, type KnockoutView, type UpcomingSeat } from './view';

export type KnockoutListOptions = {
  t: MiniCupT;
  /** The name shown for a player. */
  nameOf: (userId: string) => string;
  /** `null` for a reader who is not logged in. */
  viewerId: string | null;
  canManage: boolean;
  /** «søndag 10.10» and «09:20», in the time zone of the round. */
  when: (teeOffAt: string, timeZone: string | null) => { day: string; clock: string } | null;
};

export type KnockoutListSide = {
  name: string;
  won: boolean;
  /** `false`: the name is a place in a ball that is still out, or nobody. */
  isPlayer: boolean;
};

/** Which match: the ball it is in, and its place there. */
export type MatchAt = { gameId: string; matchId: MiniCupMatchId };

export type KnockoutListRow = {
  key: string;
  matchId: MiniCupMatchId;
  /** «Finale:» */
  name: string;
  sides: [KnockoutListSide, KnockoutListSide] | null;
  /** «vinnerne møtes», when the matches before this one are not decided. */
  unknown: string | null;
  /** «2&1», «1 opp» or «Likt» once the match has a winner from the course. */
  result: string | null;
  why: string;
  /** What the organiser can do with it, and where. `label` has the names, for a screen reader. */
  decide: (MatchAt & { text: string; label: string }) | null;
  /** The match hole by hole (`matchSheet`). `null` when there is nothing to open. */
  open: MatchAt | null;
  /** The row as one sentence for a screen reader. */
  label: string;
};

export type KnockoutListBall = {
  key: string;
  title: string;
  time: string | null;
  note: string | null;
  rows: KnockoutListRow[];
};

export type KnockoutListRound = {
  round: KnockoutRound;
  title: string;
  /** Round 1 is one row once round 2 is set up. */
  isFolded: boolean;
  /** «8 matcher ferdige», on the folded row. */
  summary: string | null;
  balls: KnockoutListBall[];
};

export type KnockoutList = {
  /** The next match of the reader, or the place they ended on. */
  top: { title: string; sub: string | null } | null;
  note: string | null;
  organiserGone: string | null;
  canSetUpRound2: boolean;
  rounds: KnockoutListRound[];
};

export function knockoutList(view: KnockoutView, opts: KnockoutListOptions): KnockoutList {
  const { t } = opts;
  const hasRound2 = view.balls.some((ball) => ball.round === 2);
  const round = (no: KnockoutRound, isFolded: boolean): KnockoutListRound => {
    const matches = view.balls.filter((ball) => ball.round === no).flatMap((ball) => ball.matches);
    const done = matches.filter((match) => match.status === 'decided').length;
    return {
      round: no,
      title: t('list.round', { round: no }),
      isFolded,
      summary: isFolded ? t('list.matchesDone', { n: done }) : null,
      balls: Array.from({ length: knockoutBallCount(view.size, no, view.round2For) }, (_, i) =>
        listBall(view, no, i + 1, opts),
      ),
    };
  };
  return {
    top: topOf(view, opts),
    note: view.state === 'stopped' ? t('list.stopped') : null,
    organiserGone: view.organiserGone ? t('list.organiserGone') : null,
    canSetUpRound2: opts.canManage && view.state === 'round1_done',
    rounds: hasRound2
      ? [round(2, false), round(1, true)]
      : // A stopped knockout has no round 2 to wait for.
        view.state === 'stopped'
        ? [round(1, false)]
        : [round(1, false), round(2, false)],
  };
}

// ---------------------------------------------------------------------------
// The card on top
// ---------------------------------------------------------------------------

function topOf(view: KnockoutView, opts: KnockoutListOptions): KnockoutList['top'] {
  const { t, viewerId } = opts;
  const step = viewerId === null ? null : knockoutStepFor(view, viewerId);
  switch (step?.kind) {
    case 'match':
      return { title: matchTitle(step, opts), sub: matchWhen(view, step, opts) };
    case 'done':
      return { title: t(step.shared ? 'list.shared' : 'list.place', { place: step.place }), sub: null };
    case 'waiting': {
      const last = view.balls.filter((ball) => ball.players.some((p) => p.userId === viewerId)).at(-1)!;
      return { title: t('list.waits', { ball: ballLabel(last.round, last.ball) }), sub: t('list.waitsWhy') };
    }
    case 'no_seat':
      return { title: t('list.noSeat'), sub: t('list.noSeatWhy') };
    case 'out':
      return { title: t('list.out'), sub: t('list.outWhy') };
    default:
      // `stopped`: the page or the ball says it.
      return null;
  }
}

type MatchStep = Extract<KnockoutStep, { kind: 'match' }>;

/** «Du møter Eva i finalen», and «Du er i finalen» while nobody knows who it is. */
export function matchTitle(
  { name, opponent }: Pick<MatchStep, 'name' | 'opponent'>,
  { t, nameOf }: Pick<KnockoutListOptions, 't' | 'nameOf'>,
): string {
  return 'open' in opponent
    ? t('youPlayNext', named(name))
    : t('list.meets', { ...named(name), name: seatName(opponent, { t, nameOf }) });
}

/** «Søndag 10.10 · ball 1 · kl. 09:20» */
function matchWhen(view: KnockoutView, { gameId, round, ball }: MatchStep, { t, when }: KnockoutListOptions): string {
  const game = view.balls.find((b) => b.gameId === gameId);
  if (!game) return t('list.round2NotSet');
  const at = startOf(game, when);
  const text = [at?.day, t('list.inBall', { ball: ballLabel(round, ball) }), at && t('list.clock', { time: at.clock })]
    .filter(Boolean)
    .join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** When the ball went out, and until then when it is due: the rule the round page has (`roundStartIso`). */
function startOf({ startedAt, teeOffAt, timeZone }: KnockoutBallView, when: KnockoutListOptions['when']) {
  const at = startedAt ?? teeOffAt;
  return at ? when(at, timeZone) : null;
}

export const named = (match: KnockoutMatchName) => ({
  match: match.name,
  place: match.name === 'for_place' ? match.place : 0,
});

/** The player, or «vinneren av ball B» and «nr. 3 i ball B» while that ball is out. */
export function seatName(seat: UpcomingSeat, { t, nameOf }: Pick<KnockoutListOptions, 't' | 'nameOf'>): string {
  if ('userId' in seat) return nameOf(seat.userId);
  const ball = ballLabel(1, seat.ball);
  return seat.rank === 1 ? t('list.winnerOf', { ball }) : t('list.rankIn', { rank: seat.rank, ball });
}

// ---------------------------------------------------------------------------
// The balls
// ---------------------------------------------------------------------------

function listBall(
  view: KnockoutView,
  round: KnockoutRound,
  ball: number,
  opts: KnockoutListOptions,
): KnockoutListBall {
  const { t, when } = opts;
  const played = view.balls.find((b) => b.round === round && b.ball === ball);
  const upcoming = round === 2 ? view.upcoming[ball - 1] : undefined;
  const at = played ? startOf(played, when) : null;
  return {
    key: `${round}-${ball}`,
    title: ballTitle(view, round, ball, t),
    time: at && t('list.clock', { time: at.clock }),
    note: noteOf(round, played, upcoming !== undefined, t),
    rows: played
      ? played.matches.map((match) => playedRow(view, played, match, opts))
      : upcoming
        ? upcomingRows(view, ball, upcoming, opts)
        : [],
  };
}

/** «Ball A» in round 1, and «Ball 2 · plass 5–8» in round 2. */
export function ballTitle(view: Pick<KnockoutView, 'size'>, round: KnockoutRound, ball: number, t: MiniCupT): string {
  const from = knockoutPlace({ size: view.size, round, ball }, 1);
  const label = ballLabel(round, ball);
  return from === null
    ? t('list.ball', { ball: label })
    : t('list.ballPlaces', { ball: label, from, to: from + BALL_PLAYERS - 1 });
}

function noteOf(
  round: KnockoutRound,
  played: KnockoutBallView | undefined,
  isUpcoming: boolean,
  t: MiniCupT,
): string | null {
  if (played) return played.changedAfterLock ? t('list.corrected') : null;
  if (isUpcoming) return null;
  return t(round === 1 ? 'list.ballDeleted' : 'list.round2BallDeleted');
}

function playedRow(
  view: KnockoutView,
  ball: KnockoutBallView,
  match: KnockoutMatchView,
  opts: KnockoutListOptions,
): KnockoutListRow {
  const { t, nameOf } = opts;
  const isKnown = match.isSeatEmpty || !match.sides.includes(null);
  const side = (userId: string | null): KnockoutListSide => ({
    name: userId === null ? t('openSeat') : nameOf(userId),
    won: userId !== null && userId === match.winnerUserId,
    isPlayer: userId !== null,
  });
  const decide = decideOf(view, ball, match, opts);
  return row(opts.t, {
    key: `${ball.gameId}-${match.id}`,
    match: match.name,
    sides: isKnown ? [side(match.sides[0]), side(match.sides[1])] : null,
    matchId: match.id,
    result: resultOf(match, t),
    why: whyOf(match, opts),
    decide,
    open: canOpen(match, decide) ? { gameId: ball.gameId, matchId: match.id } : null,
  });
}

function upcomingRows(
  view: KnockoutView,
  ball: number,
  seats: UpcomingSeat[],
  opts: KnockoutListOptions,
): KnockoutListRow[] {
  const bracket = { size: view.size, round: 2, ball } as const;
  return buildKnockoutBallConfig({ bracket }).matches.flatMap(({ id, from, to, sides }) => {
    const name = knockoutMatchName(bracket, id);
    if (!name) return [];
    const known = sides.flatMap((side) => ('seat' in side ? [seats[side.seat - 1]] : []));
    const side = (seat: UpcomingSeat): KnockoutListSide => ({
      name: seatName(seat, opts),
      won: false,
      isPlayer: 'userId' in seat,
    });
    return row(opts.t, {
      key: `2-${ball}-${id}`,
      match: name,
      sides: known.length === 2 ? [side(known[0]), side(known[1])] : null,
      matchId: id,
      result: null,
      why: opts.t('holes', { from, to }),
      decide: null,
      open: null,
    });
  });
}

function row(
  t: MiniCupT,
  { match, matchId, ...rest }: Pick<KnockoutListRow, 'key' | 'sides' | 'result' | 'why' | 'decide' | 'open'> & {
    match: KnockoutMatchName;
    matchId: MiniCupMatchId;
  },
): KnockoutListRow {
  const name = `${t('matchName', named(match))}:`;
  const unknown = rest.sides ? null : t(matchId === 'bronze' ? 'list.losersMeet' : 'list.winnersMeet');
  const who = rest.sides ? t('versus', { a: rest.sides[0].name, b: rest.sides[1].name }) : unknown;
  const winner = rest.sides?.find((side) => side.won);
  return {
    ...rest,
    matchId,
    name,
    unknown,
    label: [`${name} ${who}`, winner && t('aWon', { name: winner.name }), rest.result, rest.why.replaceAll(' · ', ', ')]
      .filter(Boolean)
      .join(', '),
  };
}

/** «2&1», «1 opp» or «Likt», once the match has a winner from the course. */
export function resultOf({ status, decision, score }: KnockoutMatchView, t: MiniCupT): string | null {
  if (status !== 'decided' || !score || decision?.by === 'organiser') return null;
  if (decision?.by !== 'play') return t('level');
  // «2&1» was won before the last hole. The lead counts every hole, so it is the margin only when it was not.
  return score.result?.includes('&') ? score.result : t('up', { n: Math.abs(score.holesUp) });
}

function whyOf(match: KnockoutMatchView, { t, nameOf }: KnockoutListOptions): string {
  const { from, to, status, decision, score, sides, winnerUserId } = match;
  const holes = t('holes', { from, to });
  if (status === 'decided') {
    if (!decision || !winnerUserId || decision.by === 'play') return holes;
    return decision.by === 'organiser'
      ? t('byOrganiser')
      : t(`tieShort.${decision.by}`, { who: 'other', name: nameOf(winnerUserId) });
  }
  if (!score || score.holesPlayed === 0) return holes;
  const leader = score.holesUp === 0 ? null : sides[score.holesUp > 0 ? 0 : 1];
  const standing = leader
    ? t('list.leads', { name: nameOf(leader), n: Math.abs(score.holesUp) })
    : t('list.level');
  return `${holes} · ${standing}`;
}

export function decideOf(
  view: KnockoutView,
  ball: KnockoutBallView,
  match: KnockoutMatchView,
  { t, nameOf, canManage }: Pick<KnockoutListOptions, 't' | 'nameOf' | 'canManage'>,
): KnockoutListRow['decide'] {
  if (!canManage || !canDecideMatch(view, ball, match)) return null;
  const text = t(match.status === 'decided' ? 'list.changeDecision' : 'list.decide');
  // Both players are known in a match that can be decided.
  const [a, b] = (match.sides as [string, string]).map(nameOf);
  return { text, label: `${text}, ${t('versus', { a, b })}`, gameId: ball.gameId, matchId: match.id };
}

/** A match with a hole both have strokes on, and for the organiser also one to decide. */
export const canOpen = ({ holes, score }: KnockoutMatchView, decide: KnockoutListRow['decide']): boolean =>
  holes !== undefined && (decide !== null || (score?.holesPlayed ?? 0) > 0);
