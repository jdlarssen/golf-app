// #3199 (tegningen «Raden på Hjem»): hva raden sier til den som ser på. Arrangørens
// egen oppgave går først, for ingen andre kan gjøre den.
import { matchTitle } from '../../../../lib/knockout/listText';
import { matchNameNo } from '../../../../lib/knockout/matchNameNo';
import { ballLabel } from '../../../../lib/knockout/roundPlan';
import type { BallTime, MyKnockout } from '../../../../lib/knockout/wire';
import { BOARD_COMMON_TEXT } from './boardCopy';
import { knockoutWhen } from './knockoutCopy';
import { miniCupT } from './miniCupCopy';

export type KnockoutHomeRow = { title: string; sub: string };

export function knockoutHomeRow(knockout: MyKnockout): KnockoutHomeRow {
  const { name, size, state, isOrganiser, step, opponentName, ball, round2, hasOpenMatch } = knockout;
  const row = (title: string, ...sub: (string | null)[]) => ({ title, sub: [name, ...sub].filter(Boolean).join(' · ') });
  const players = `${size} spillere`;

  if (state === 'stopped') return row('En ball er slettet', 'kan ikke fortsette');
  if (isOrganiser && state === 'round1_done') return row('Runde 1 er ferdig. Sett opp runde 2', players);
  if (isOrganiser && hasOpenMatch) return row('En match har ingen vinner ennå', 'du kan avgjøre den');
  switch (step?.kind) {
    case 'match': {
      const title = matchTitle(step, { t: miniCupT, nameOf: () => opponentName ?? BOARD_COMMON_TEXT.unknownPlayer });
      if (step.gameId === null) return row(title, 'runde 2 er ikke satt opp ennå');
      if (ball?.status !== 'active') return row(title, ball && whenText(ball));
      return row(opponentName ? `${capitalized(matchNameNo(step.name))} mot ${opponentName} er i gang` : title, `runde ${step.round}`);
    }
    case 'waiting':
      return row(miniCupT('list.waits', { ball: ball ? ballLabel(ball.round, ball.ball) : '' }), ball && `runde ${ball.round}`);
    case 'done': {
      if (!step.shared) return row(miniCupT('list.place', { place: step.place }), 'runde 2');
      const day = round2?.status === 'scheduled' && round2.teeOffAt ? knockoutWhen(round2.teeOffAt, round2.timeZone)?.day : null;
      const sub = day ? `runde 2 spilles ${day}` : round2 ? 'runde 2' : 'runde 2 er ikke satt opp ennå';
      return row(miniCupT('list.shared', { place: step.place }), sub);
    }
    case 'no_seat':
      return row(miniCupT('list.noSeat'));
    case 'out':
      return row(miniCupT('list.out'));
    case 'stopped':
      return row('En ball er slettet', 'runde 2');
    default:
      return row(`Runde ${round2 ? 2 : 1}`, players);
  }
}

function whenText({ teeOffAt, timeZone }: BallTime): string | null {
  const at = teeOffAt === null ? null : knockoutWhen(teeOffAt, timeZone);
  return at && `${at.day} kl. ${at.clock}`;
}

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
