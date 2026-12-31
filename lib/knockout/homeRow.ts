// #3199 (the drawing «Raden på Hjem»): what a knockout for eight or sixteen says on Home,
// in the app and on the web. The organiser's own task comes first: nobody else can do it.
//
// Pure file, no server imports: the app bundles it through Metro.
import { matchTitle, named, type KnockoutListOptions } from './listText';
import { ballLabel } from './roundPlan';
import type { BallTime, MyKnockout } from './wire';

export type KnockoutHomeText = { title: string; sub: string };

export type KnockoutHomeOptions = Pick<KnockoutListOptions, 't' | 'when'> & {
  unknownPlayer: string;
  /** Where the organiser does it, when it is not where they read it. */
  elsewhere?: { setUpRound2: string; decide: string };
};

export function knockoutHomeRow(knockout: MyKnockout, { t, when, unknownPlayer, elsewhere }: KnockoutHomeOptions): KnockoutHomeText {
  const { name, size, state, isOrganiser, step, opponentName, ball, round2, hasOpenMatch } = knockout;
  const row = (title: string, ...sub: (string | null)[]) => ({ title, sub: [name, ...sub].filter(Boolean).join(' · ') });
  const players = t('home.players', { n: size });
  const startsAt = ({ teeOffAt, timeZone }: BallTime) => {
    const at = teeOffAt === null ? null : when(teeOffAt, timeZone);
    return at && `${at.day} ${t('list.clock', { time: at.clock })}`;
  };

  if (state === 'stopped') return row(t('home.deleted'), t('home.stopped'));
  if (isOrganiser && state === 'round1_done') return row(t('home.setUpRound2'), elsewhere?.setUpRound2 ?? players);
  if (isOrganiser && hasOpenMatch) return row(t('home.noWinner'), elsewhere?.decide ?? t('home.canDecide'));
  switch (step?.kind) {
    case 'match': {
      const title = matchTitle(step, { t, nameOf: () => opponentName ?? unknownPlayer });
      if (step.gameId === null) return row(title, t('home.round2NotSet'));
      if (ball?.status !== 'active') return row(title, ball && startsAt(ball));
      const underWay = opponentName ? t('home.underWay', { ...named(step.name), name: opponentName }) : title;
      return row(underWay, t('home.round', { round: step.round }));
    }
    case 'waiting':
      return row(
        t('list.waits', { ball: ball ? ballLabel(ball.round, ball.ball) : '' }),
        ball && t('home.round', { round: ball.round }),
      );
    case 'done': {
      if (!step.shared) return row(t('list.place', { place: step.place }), t('home.round', { round: 2 }));
      const title = t('list.shared', { place: step.place });
      if (!round2) return row(title, t('home.round2NotSet'));
      const day = round2.status === 'scheduled' && round2.teeOffAt ? when(round2.teeOffAt, round2.timeZone)?.day : null;
      return row(title, day ? t('home.round2On', { day }) : t('home.round', { round: 2 }));
    }
    case 'no_seat':
      return row(t('list.noSeat'));
    case 'out':
      return row(t('list.out'));
    case 'stopped':
      return row(t('home.deleted'), t('home.round', { round: 2 }));
    default:
      return row(t('list.round', { round: round2 ? 2 : 1 }), players);
  }
}
