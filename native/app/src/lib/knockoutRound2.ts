// #3199 (tegningen «Sett opp runde 2»): runde 2 før den er satt opp. Resultatet fra
// runde 1 gir plassene. Arrangøren velger bare en annen der spilleren ikke kan bli med.
import { buildKnockoutBallConfig } from '../../../../lib/games/miniCup';
import type { BallRank, BallSeats } from '../../../../lib/knockout/bracket';
import type { KnockoutView, UpcomingSeat } from '../../../../lib/knockout/view';

export type Replacement = { id: string; name: string; hcpIndex: number };

/** En plass der spilleren fra runde 1 ikke kan bli med. */
export type OpenSeat = {
  /** Spilleren resultatet gir. */
  userId: string;
  ball: number;
  /** Raden i lista med den første matchen for plassen (`KnockoutListRow.key`). */
  matchKey: string;
  /** Plassen i runde 1: «nr. 3 i ball B». */
  seat: Extract<UpcomingSeat, { rank: BallRank }>;
  opponent: UpcomingSeat;
  replacement: Replacement | null;
};

export type Round2Draft = {
  /** Sluttspillet med plassene slik de står nå, til lista på siden. */
  view: KnockoutView;
  openSeats: OpenSeat[];
  /** `null` til alle plassene er fylt. */
  balls: BallSeats[] | null;
};

export function round2Draft(
  view: KnockoutView,
  cannotGoOn: ReadonlySet<string>,
  replacements: Readonly<Record<string, Replacement>>,
): Round2Draft {
  const chosen = view.upcoming.flatMap((ball) =>
    ball.flatMap((seat) => ('userId' in seat && cannotGoOn.has(seat.userId) ? (replacements[seat.userId] ?? []) : [])),
  );
  const upcoming = view.upcoming.map((ball) =>
    ball.map((seat): UpcomingSeat => {
      if (!('userId' in seat) || !cannotGoOn.has(seat.userId)) return seat;
      const other = replacements[seat.userId];
      return other ? { userId: other.id } : placeInRound1(view, seat.userId);
    }),
  );
  const openSeats = view.upcoming.flatMap((ball, i) =>
    ball.flatMap((seat, j) => {
      if (!('userId' in seat) || !cannotGoOn.has(seat.userId)) return [];
      const { matchId, opponentSeat } = firstMatch(view, i + 1, j + 1);
      return {
        userId: seat.userId,
        ball: i + 1,
        matchKey: `2-${i + 1}-${matchId}`,
        seat: placeInRound1(view, seat.userId),
        opponent: upcoming[i][opponentSeat - 1],
        replacement: replacements[seat.userId] ?? null,
      };
    }),
  );
  const balls = upcoming.map((ball) => ball.flatMap((seat) => ('userId' in seat ? seat.userId : [])));
  return {
    view: {
      ...view,
      upcoming,
      players: { ...view.players, ...Object.fromEntries(chosen.map(({ id, name }) => [id, { name }])) },
    },
    openSeats,
    balls: balls.every((ball, i) => ball.length === upcoming[i].length) ? (balls as BallSeats[]) : null,
  };
}

function placeInRound1(view: KnockoutView, userId: string): OpenSeat['seat'] {
  const ball = view.balls.find((b) => b.round === 1 && b.order?.includes(userId))!;
  return { rank: (ball.order!.indexOf(userId) + 1) as BallRank, ball: ball.ball };
}

function firstMatch(view: KnockoutView, ball: number, seat: number) {
  const { matches } = buildKnockoutBallConfig({ bracket: { size: view.size, round: 2, ball } });
  for (const { id, sides } of matches) {
    const seats = sides.map((side) => ('seat' in side ? side.seat : null));
    const at = seats.indexOf(seat as (typeof seats)[number]);
    if (at >= 0) return { matchId: id, opponentSeat: seats[1 - at]! };
  }
  throw new Error(`No match for seat ${seat} in ball ${ball}`);
}

/** Linja over knappen: det første som mangler. `null`: alt er klart. */
export function whatIsMissing(has: {
  day: boolean;
  time: boolean;
  passed: boolean;
  course: boolean;
  tee: boolean;
  /** Den første ballen med en tom plass. */
  emptyBall: number | null;
}): string | null {
  if (!has.day && !has.time) return 'Velg dag og tid først.';
  if (!has.day) return 'Velg dag først.';
  if (!has.time) return 'Velg tid først.';
  if (has.passed) return 'Tiden har passert. Velg en ny.';
  if (!has.course) return 'Velg bane først.';
  if (!has.tee) return 'Velg tee først.';
  return has.emptyBall === null ? null : `Velg en spiller i ball ${has.emptyBall} først.`;
}
