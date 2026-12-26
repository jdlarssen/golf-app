// Setningene om det som mangler når en runde avsluttes. De skal være de samme som
// på nettsiden, så testen leser nettets katalog.
import noMessages from '../../../../messages/no.json';
import type { BundlePlayer } from '../data/gameBundle';
import { HOLES_LEFT_NOTE, leagueFinishLines, withHoles } from './finishGapsCopy';

const web = noMessages.game.finishGaps;
const AT = '2026-12-26T12:00:00Z';

function player(name: string, over: Partial<BundlePlayer> = {}): BundlePlayer {
  return {
    userId: name.toLowerCase(),
    name,
    nickname: null,
    submittedAt: null,
    approvedAt: null,
    withdrawnAt: null,
    ...over,
  } as BundlePlayer;
}

const LEAGUE = { leagueRoundId: 'r1', requirePeerApproval: false };

it('says how many holes, and leaves the line alone without a number', () => {
  const holes = { total: 18, byUser: { even: 13 } };
  expect(withHoles('Marker som trukket', holes, 'even')).toBe('13 av 18 hull ført · Marker som trukket');
  expect(withHoles('Marker som trukket', holes, 'jon')).toBe('Marker som trukket');
  expect(withHoles('Marker som trukket', null, 'even')).toBe('Marker som trukket');
  expect(web.holesFilled).toBe('{filled} av {total} hull ført');
  expect(HOLES_LEFT_NOTE).toBe(web.holesLeft);
});

describe('leagueFinishLines', () => {
  const jon = player('Jon', { submittedAt: AT });
  const even = player('Even');

  it('one delivered card: the round counts for neither', () => {
    expect(leagueFinishLines([jon, even], LEAGUE)).toBe(
      'Even har ikke levert, så runden teller ikke for Even i ligaen. ' +
        'Den teller heller ikke for Jon, for en ligarunde må ha minst to leverte kort.',
    );
  });

  it('two delivered cards: only the one without a card is out', () => {
    expect(leagueFinishLines([jon, player('Kari', { submittedAt: AT }), even], LEAGUE)).toBe(
      'Even har ikke levert, så runden teller ikke for Even i ligaen.',
    );
  });

  it('nobody is missing, but only one card is left', () => {
    expect(leagueFinishLines([jon, player('Even', { withdrawnAt: AT })], LEAGUE)).toBe(
      'Runden teller ikke for Jon i ligaen. En ligarunde må ha minst to leverte kort.',
    );
  });

  it('a simulator league counts one card', () => {
    const simulator = { leagueRoundId: 'r1', requirePeerApproval: true };
    const approved = player('Jon', { submittedAt: AT, approvedAt: AT });
    expect(leagueFinishLines([approved, even, player('Tuva')], simulator)).toBe(
      'Even og Tuva har ikke levert, så runden teller ikke for dem i ligaen.',
    );
  });

  it('a delivered card that lacks holes', () => {
    const kari = player('Kari', { submittedAt: AT });
    expect(leagueFinishLines([jon, kari], LEAGUE, ['kari'])).toBe(
      'Kortet til Kari mangler hull, så runden teller ikke for Kari i ligaen. ' +
        'Skal den telle, må du åpne kortet igjen før du avslutter.',
    );
    expect(leagueFinishLines([player('Ola', { submittedAt: AT }), kari, jon], LEAGUE, ['kari', 'jon'])).toBe(
      'Kortene til Kari og Jon mangler hull, så runden teller ikke for dem i ligaen. ' +
        'Skal den telle, må du åpne kortene igjen før du avslutter.',
    );
    expect(leagueFinishLines([jon, kari], { ...LEAGUE, leagueRoundId: null }, ['kari'])).toBeNull();
  });

  it('says nothing outside a league, or when every card counts', () => {
    expect(leagueFinishLines([jon, even], { ...LEAGUE, leagueRoundId: null })).toBeNull();
    expect(leagueFinishLines([jon, player('Kari', { submittedAt: AT })], LEAGUE)).toBeNull();
  });

  it('has the same sentences as the web page', () => {
    expect(web).toMatchObject({
      leagueMissing:
        '{count, plural, one {{names} har ikke levert, så runden teller ikke for {names} i ligaen.} other {{names} har ikke levert, så runden teller ikke for dem i ligaen.}}',
      leagueShort:
        '{count, plural, one {Kortet til {names} mangler hull, så runden teller ikke for {names} i ligaen. Skal den telle, må du åpne kortet igjen før du avslutter.} other {Kortene til {names} mangler hull, så runden teller ikke for dem i ligaen. Skal den telle, må du åpne kortene igjen før du avslutter.}}',
      leagueTooFewToo:
        'Den teller heller ikke for {names}, for en ligarunde må ha minst to leverte kort.',
      leagueTooFew:
        'Runden teller ikke for {names} i ligaen. En ligarunde må ha minst to leverte kort.',
    });
  });
});
