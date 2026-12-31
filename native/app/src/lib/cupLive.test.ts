import type { AppCupLiveMatch, AppCupMatch, AppCupView } from '../../../../lib/cup/appCupView';
import { cupMatch, liveCup } from '../test/cupFixtures';
import { cupLiveModel, myCardLine, pointsHeaderWithTotal, showAll } from './cupLive';

// Type A (#3174): ordene og rekkefølgen i cup-rommet for en bygget runde.
// Stillingen selv regnes på serveren (`lib/cup/cupLive.test.ts`).

const entry = (over: Partial<AppCupLiveMatch> = {}): AppCupLiveMatch => ({
  group: 0,
  type: 'Singel',
  holes: 'hull 1–9',
  firstHole: 1,
  lastHole: 9,
  side1: 'Selma',
  side2: 'Tuva',
  winPoints: 1,
  standing: { state: 'not_started' },
  points: null,
  ...over,
});

function view(entries: [string, AppCupLiveMatch, Partial<AppCupMatch>?][], through: number | null = 12): AppCupView {
  return {
    ...liveCup({
      team1Name: 'Furu',
      team2Name: 'Gran',
      matches: entries.map(([gameId, , over]) => cupMatch({ gameId, status: 'inProgress', ...over })),
    }),
    live: {
      groups: [
        { label: 'Gruppe 1', names: ['Selma', 'Aksel', 'Tuva', 'Even'], through, points: { team1: 10, team2: 8.5 }, mine: true, gameId: 'card' },
      ],
      matches: Object.fromEntries(entries.map(([gameId, live]) => [gameId, live])),
      score: { team1: 10, team2: 8.5, decided: 1 },
    },
  };
}

const lead = (n: number, unit: 'holes' | 'strokes' = 'holes') =>
  entry({ standing: { state: 'ongoing', unit, lead: n } });
const won = (lastHole: number) =>
  entry({
    lastHole,
    standing: { state: 'decided', unit: 'holes', winnerSide: 1, margin: 2, formatted: '2&1' },
    points: { team1: 1, team2: 0 },
  });

const texts = (v: AppCupView) => cupLiveModel(v)!.rest.map((row) => [row.match.gameId, row.sub, row.right]);

it('stillingen sies med lagets navn', () => {
  expect(texts(view([['a', lead(1)], ['b', lead(-2)], ['c', lead(0)], ['d', lead(3, 'strokes')], ['e', entry()]]))).toEqual([
    ['a', 'Etter hull 12 · 1 poeng', 'Furu 1 opp'],
    ['b', 'Etter hull 12 · 1 poeng', 'Gran 2 opp'],
    ['c', 'Etter hull 12 · 1 poeng', 'Likt'],
    ['d', 'Etter hull 12 · 1 poeng', 'Furu 3 slag foran'],
    ['e', '1 poeng', 'Ikke startet'],
  ]);
});

it('en gruppe midt i runden uten ett hull å vise, står som «pågår»', () => {
  const sub = (live: AppCupLiveMatch, through: number | null, status: AppCupMatch['status'] = 'inProgress') =>
    cupLiveModel(view([['a', live, { status }]], through))!.groups[0]!.sub;
  expect(sub({ ...lead(1), standingNow: true }, null)).toBe('Selma, Aksel, Tuva og Even · pågår');
  expect(sub({ ...lead(1), standingNow: true }, null, 'scorecardsSubmitted')).toBe('Selma, Aksel, Tuva og Even');
  expect(sub(lead(1), 12)).toBe('Selma, Aksel, Tuva og Even · hull 12');
  expect(sub(entry(), null)).toBe('Selma, Aksel, Tuva og Even');
});

it('stillingen nå står uten hullet', () => {
  expect(texts(view([['a', { ...lead(1), standingNow: true }]]))).toEqual([['a', '1 poeng', 'Furu 1 opp']]);
});

it('en avgjort match viser poengene og hvordan den ble vunnet', () => {
  const tied = entry({
    standing: { state: 'decided', unit: 'holes', winnerSide: 'tied', margin: 0, formatted: 'AS' },
    points: { team1: 0.5, team2: 0.5 },
  });
  const withdrawn = entry({ standing: null, points: { team1: 0, team2: 1 } });
  expect(
    texts(
      view([
        ['a', won(9)],
        ['b', tied],
        ['c', withdrawn, { status: 'decidedWalkover', withdrawnName: 'Selma', walkoverTeam: 'Gran' }],
      ]),
    ),
  ).toEqual([
    ['a', '2&1 til Furu · 1 poeng', '1–0'],
    ['b', 'Delt · 1 poeng', '0,5–0,5'],
    ['c', 'Walkover til Gran — Selma trakk seg · 1 poeng', '0–1'],
  ]);
});

it('en runde med skjult stilling sier bare det cupen alltid har sagt', () => {
  const hidden = view([['a', entry({ standing: null })]]);
  hidden.live = { ...hidden.live!, score: null, groups: [{ ...hidden.live!.groups[0]!, through: null, points: null }] };
  expect(texts(hidden)).toEqual([['a', '1 poeng', 'Pågår']]);
  expect(cupLiveModel(hidden)!.groups[0]).toMatchObject({ sub: 'Selma, Aksel, Tuva og Even', score: null });
});

it('en gruppe åpner med de som går og de tre siste avgjorte', () => {
  const model = cupLiveModel(
    view([
      ['venter', entry({ lastHole: 18 })],
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((hole): [string, AppCupLiveMatch] => [`ferdig-${hole}`, won(hole)]),
      ['mitt', lead(1), { mine: true }],
      ['går', lead(1)],
      ['stoppet', lead(1), { status: 'ended' }],
    ]),
  )!;
  const [group] = model.groups;
  expect(model.many).toBe(true);
  expect(group!.sub).toBe('Selma, Aksel, Tuva og Even · hull 12');
  expect(group!.score).toBe('10–8,5');
  expect(group!.rows.slice(0, group!.shown).map((row) => row.match.gameId)).toEqual([
    'mitt', 'går', 'ferdig-9', 'ferdig-8', 'ferdig-7',
  ]);
  expect(showAll(group!.rows.length)).toBe('Vis alle 13 matcher');
  expect(model.myCards).toEqual([{ gameId: 'card', label: 'Gruppe 1', count: 1, ongoing: 1 }]);
  expect(myCardLine(model.myCards[0]!)).toBe('1 match, 1 pågår nå');
});

it('matchene som går, står med hele runden først, som på spillets side', () => {
  const going = (firstHole: number, lastHole: number) => ({ ...lead(1), firstHole, lastHole });
  const model = cupLiveModel(view([['13–15', going(13, 15)], ['10–18', going(10, 18)], ['13–18', going(13, 18)], ['1–18', going(1, 18)]]))!;
  expect(model.rest.map((row) => row.match.gameId)).toEqual(['1–18', '10–18', '13–18', '13–15']);
});

it('en match utenfor den bygde runden vises som før', () => {
  const mixed = view([['a', lead(1)]]);
  mixed.matches.push(cupMatch({ gameId: 'vanlig' }));
  expect(cupLiveModel(mixed)!.others.map((match) => match.gameId)).toEqual(['vanlig']);
  expect(cupLiveModel(liveCup())).toBeNull();
});

it('poengmålet står med potten', () => {
  expect(pointsHeaderWithTotal(4.5)).toBe('Først til 4,5 av 8 poeng vinner');
  expect(pointsHeaderWithTotal(51)).toBe('Først til 51 av 101 poeng vinner');
});
