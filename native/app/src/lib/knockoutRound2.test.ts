// #3199: runde 2 slik arrangøren setter den opp (Type A): hvem som står på plassene,
// og hva som mangler før knappen virker.
import { knockoutFixture, ROUND_1 } from '../test/knockoutFixtures';
import { round2Draft, whatIsMissing } from './knockoutRound2';

const view = knockoutFixture({ balls: ROUND_1 });
const siri = { id: 'siri', name: 'Siri Aa', hcpIndex: 14.2 };

describe('round2Draft', () => {
  it('alle kan bli med: ballene er de runde 1 gir', () => {
    const draft = round2Draft(view, new Set(), {});
    expect(draft.openSeats).toEqual([]);
    expect(draft.balls).toEqual([
      ['anna', 'eva', 'bo', 'finn'],
      ['cato', 'geir', 'dina', 'hanne'],
    ]);
  });

  it('en som ikke kan bli med: plassen er tom til arrangøren har valgt en annen', () => {
    const empty = round2Draft(view, new Set(['geir']), {});
    expect(empty.openSeats).toEqual([
      { userId: 'geir', ball: 2, matchKey: '2-2-final', seat: { rank: 3, ball: 2 }, opponent: { userId: 'cato' }, replacement: null },
    ]);
    expect(empty.balls).toBeNull();
    expect(empty.view.upcoming[1][1]).toEqual({ rank: 3, ball: 2 });

    const filled = round2Draft(view, new Set(['geir']), { geir: siri });
    expect(filled.balls![1]).toEqual(['cato', 'siri', 'dina', 'hanne']);
    expect(filled.openSeats[0].replacement).toEqual(siri);
    expect(filled.view.players.siri).toEqual({ name: 'Siri Aa' });
    // Et valg på en plass som er ledig igjen, teller ikke.
    expect(round2Draft(view, new Set(), { geir: siri }).balls![1][1]).toBe('geir');
  });
});

describe('whatIsMissing', () => {
  const ready = { day: true, time: true, passed: false, course: true, tee: true, emptyBall: null };
  it.each([
    [{ day: false, time: false }, 'Velg dag og tid først.'],
    [{ day: false }, 'Velg dag først.'],
    [{ time: false }, 'Velg tid først.'],
    [{ passed: true }, 'Tiden har passert. Velg en ny.'],
    [{ course: false, tee: false }, 'Velg bane først.'],
    [{ tee: false }, 'Velg tee først.'],
    [{ emptyBall: 2 }, 'Velg en spiller i ball 2 først.'],
    [{}, null],
  ])('%j gir %s', (over, expected) => {
    expect(whatIsMissing({ ...ready, ...over })).toBe(expected);
  });
});
