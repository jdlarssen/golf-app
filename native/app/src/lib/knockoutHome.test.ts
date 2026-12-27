// #3199: raden «Sluttspill» på Hjem (Type A), med tekstene fra tegningen «Raden på Hjem».
import type { KnockoutMatchName } from '../../../../lib/knockout/bracket';
import type { BallTime, MyKnockout } from '../../../../lib/knockout/wire';
import { knockoutHomeRow } from './knockoutHome';

const ball = (over: Partial<BallTime> = {}): BallTime => ({
  round: 2, ball: 1, status: 'scheduled', teeOffAt: '2027-10-10T07:20:00Z', timeZone: 'Europe/Oslo', ...over,
});
const match = (over: object = {}, name: KnockoutMatchName = { name: 'final' }) =>
  ({ kind: 'match', round: 2, ball: 1, gameId: 'g', matchId: 'final', name, opponent: { userId: 'eva' }, ...over }) as MyKnockout['step'];
const row = (over: Partial<MyKnockout>) =>
  knockoutHomeRow({
    id: 'k1', name: 'Helgecupen', size: 8, state: 'round2', isOrganiser: false, gameIds: [], step: match(),
    opponentName: 'Eva', ball: ball(), round2: ball(), hasOpenMatch: false, ...over,
  });

it.each<[string, Partial<MyKnockout>, string, string]>([
  ['runde 2 er satt opp', {}, 'Du møter Eva i finalen', 'Helgecupen · søndag 10.10 kl. 09:20'],
  ['om en plass', { step: match({}, { name: 'for_place', place: 5 }), opponentName: 'Geir' }, 'Du møter Geir om 5. plass', 'Helgecupen · søndag 10.10 kl. 09:20'],
  ['matchen er i gang', { ball: ball({ status: 'active' }) }, 'Finalen mot Eva er i gang', 'Helgecupen · runde 2'],
  ['i gang, uten kjent motstander', { ball: ball({ status: 'active' }), opponentName: null, step: match({ opponent: { open: 'undecided' } }) }, 'Du er i finalen', 'Helgecupen · runde 2'],
  ['runde 2 er ikke satt opp', { state: 'round1_done', step: match({ gameId: null }), ball: ball({ round: 1, status: 'finished' }), round2: null }, 'Du møter Eva i finalen', 'Helgecupen · runde 2 er ikke satt opp ennå'],
  ['en annen ball er ikke ferdig', { state: 'round1', step: match({ gameId: null, opponent: { rank: 1, ball: 2 } }), opponentName: null, round2: null }, 'Du møter vinneren av ball B i finalen', 'Helgecupen · runde 2 er ikke satt opp ennå'],
  ['arrangøren', { state: 'round1_done', isOrganiser: true }, 'Runde 1 er ferdig. Sett opp runde 2', 'Helgecupen · 8 spillere'],
  ['arrangøren, med en match uten vinner', { state: 'round1', isOrganiser: true, hasOpenMatch: true }, 'En match har ingen vinner ennå', 'Helgecupen · du kan avgjøre den'],
  ['en spiller får ikke arrangørens oppgave', { state: 'round1', hasOpenMatch: true, step: { kind: 'waiting' }, ball: ball({ round: 1 }) }, 'Du er ferdig i ball A', 'Helgecupen · runde 1'],
  ['går ikke videre', { step: { kind: 'done', place: 5, shared: true } }, 'Ferdig. Delt 5. plass', 'Helgecupen · runde 2 spilles søndag 10.10'],
  ['går ikke videre, og runde 2 er i gang', { step: { kind: 'done', place: 5, shared: true }, round2: ball({ status: 'active' }) }, 'Ferdig. Delt 5. plass', 'Helgecupen · runde 2'],
  ['har fått plassen sin', { step: { kind: 'done', place: 6, shared: false } }, 'Du fikk 6. plass', 'Helgecupen · runde 2'],
  ['en slettet ball', { state: 'stopped', step: { kind: 'stopped' } }, 'En ball er slettet', 'Helgecupen · kan ikke fortsette'],
  ['en slettet ball, for arrangøren som ikke spiller', { state: 'stopped', step: null, isOrganiser: true }, 'En ball er slettet', 'Helgecupen · kan ikke fortsette'],
  ['ingen plass', { step: { kind: 'no_seat' } }, 'Du har ingen match ennå', 'Helgecupen'],
  ['ikke med i runde 2', { step: { kind: 'out' } }, 'Du er ikke med i runde 2', 'Helgecupen'],
  ['arrangøren spiller ikke', { state: 'round1', isOrganiser: true, step: null, ball: null, round2: null }, 'Runde 1', 'Helgecupen · 8 spillere'],
])('%s', (_name, over, title, sub) => {
  expect(row(over)).toEqual({ title, sub });
});
