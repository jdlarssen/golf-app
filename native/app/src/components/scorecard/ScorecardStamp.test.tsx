// #2262: stempelet på et levert scorekort.
//
// Hvilken godkjenningslinje et kort får, er `lib/scorecard/scorecardStamp.test.ts`
// sitt. Her prøves at hver linje i sjekklista blir riktig tekst (`stampCopy`,
// ren funksjon), og to render-tester: stempelet er ett skjermleser-element med
// kort dato og klubbnavn, og sjekklista merker hvert steg som gjort eller
// gjenstående og hopper over godkjenningen når det ikke finnes en.
import { render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import type { ScorecardStamp as Stamp } from '../../../../../lib/scorecard/scorecardStamp';
import { ScorecardStampMark, ScorecardStatusList, stampCopy, stampShift } from './ScorecardStamp';

// 12:32Z; jest kjører med TZ=UTC, så klokka står som 12:32.
const BASE: Stamp = {
  signedAt: '2026-09-27T12:32:00.000Z',
  signedBy: { kind: 'self' },
  approval: { kind: 'none' },
  locked: false,
  leagueMarker: false,
};

describe('stampCopy', () => {
  it('«Signert av deg» med eierens navn', () => {
    expect(stampCopy(BASE, 'Kari Nordmann')).toEqual({
      signedBy: 'Signert av deg, Kari Nordmann',
      approval: null,
      lock: 'Arrangøren låser resultatet når alle har levert',
    });
  });

  it.each([
    { signedBy: { kind: 'other', fullName: 'Ola Nordmann' }, text: 'Signert av Ola Nordmann' },
    { signedBy: { kind: 'other', fullName: null }, text: 'Signert av en annen spiller' },
  ] as const)('$text', ({ signedBy, text }) => {
    expect(stampCopy({ ...BASE, signedBy }, 'Kari Nordmann').signedBy).toBe(text);
  });

  it.each([
    { approval: { kind: 'marker', name: 'Anders' }, text: 'Markør: Anders har godkjent' },
    { approval: { kind: 'organizer' }, text: 'Godkjent av arrangøren' },
    { approval: { kind: 'approved' }, text: 'Godkjent' },
    { approval: { kind: 'pending' }, text: 'Venter på at noen i flighten godkjenner' },
    // #3174: de andre i flighten er gjester, og en gjest godkjenner aldri.
    { approval: { kind: 'pending_no_peer' }, text: 'Venter på godkjenning' },
    // #2712: simulatorligaens markør står utenfor flighten.
    { approval: { kind: 'league_marker' }, text: 'Godkjent av markøren' },
    { approval: { kind: 'league_marker_pending' }, text: 'Venter på at markøren godkjenner' },
    { approval: { kind: 'none' }, text: null },
  ] as const)('godkjenning $approval.kind → $text', ({ approval, text }) => {
    expect(stampCopy({ ...BASE, approval }, 'Kari Nordmann').approval).toBe(text);
  });

  it('et avsluttet spill er låst', () => {
    expect(stampCopy({ ...BASE, locked: true }, 'Kari Nordmann').lock).toBe('Resultatet er låst');
  });

  // #2712: i en simulatorliga låser ingen arrangør flighten; markørens ja gjør det.
  it('et kort med ligamarkør teller når markøren har godkjent', () => {
    expect(stampCopy({ ...BASE, leagueMarker: true }, 'Kari Nordmann').lock).toBe(
      'Runden teller når markøren har godkjent',
    );
    expect(stampCopy({ ...BASE, leagueMarker: true, locked: true }, 'Kari Nordmann').lock).toBe(
      'Resultatet er låst',
    );
  });
});

const HIDDEN = { includeHiddenElements: true };

describe('ScorecardStampMark', () => {
  it('er ett skjermleser-element med kort dato, og «TØRNY» når banen ikke har klubbnavn', async () => {
    const { rerender } = await render(<ScorecardStampMark stamp={BASE} />);

    const stamp = screen.getByTestId('scorecard-stamp');
    expect(stamp.props.accessible).toBe(true);
    expect(stamp.props.accessibilityLabel).toBe('Signert, 27. september 2026 kl. 12:32');
    expect(screen.getByTestId('scorecard-stamp-date')).toHaveTextContent('27.09 · 12:32');
    expect(screen.getByText('TØRNY')).toBeTruthy();
    await rerender(<ScorecardStampMark stamp={BASE} clubName="Byneset GK" />);
    expect(screen.getByText('BYNESET GK')).toBeTruthy();
  });
});

describe('ScorecardStatusList', () => {
  it('hake når steget er gjort, stiplet sirkel når det gjenstår, og ingen godkjenningslinje uten godkjenning', async () => {
    // #2385: hvem som signerte er gjort, godkjenningen venter, og låsingen
    // gjenstår.
    const { rerender } = await render(
      <ScorecardStatusList stamp={{ ...BASE, approval: { kind: 'pending' } }} ownerFullName="Kari Nordmann" />,
    );
    expect(screen.getByTestId('scorecard-signed-by-done', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('scorecard-approval-pending', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('scorecard-lock-pending', HIDDEN)).toBeTruthy();
    await rerender(
      <ScorecardStatusList stamp={{ ...BASE, approval: { kind: 'pending_no_peer' } }} ownerFullName="Kari Nordmann" />,
    );
    expect(screen.getByTestId('scorecard-approval-pending', HIDDEN)).toBeTruthy();

    await rerender(<ScorecardStatusList stamp={BASE} ownerFullName="Kari Nordmann" />);
    expect(screen.queryByTestId('scorecard-approval')).toBeNull();
  });

  // #2712: et kort som venter på ligamarkøren, venter også: stiplet sirkel, ingen hake.
  it('kortet som venter på ligamarkøren, har stiplet sirkel', async () => {
    await render(
      <ScorecardStatusList
        stamp={{ ...BASE, approval: { kind: 'league_marker_pending' }, leagueMarker: true }}
        ownerFullName="Kari Nordmann"
      />,
    );
    expect(screen.getByTestId('scorecard-approval-pending', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('scorecard-approval-done', HIDDEN)).toBeNull();
  });
});

// K8-10 (#3042): the stamp and the totals are both anchored to the right edge, so on a
// card that shows «Poeng» the stamp sat on «Poeng» and the total. Type A: the rule.
describe('stampShift', () => {
  it('0 when the card shows no points: the stamp stays where the design puts it', () => {
    expect(stampShift({ pointsShown: false, fontScale: 1 })).toBe(0);
    expect(stampShift({ pointsShown: false, fontScale: 1.353 })).toBe(0);
  });

  it('with points, moves the stamp left of the points column, and grows with the text size', () => {
    // Column 37 pt wide at standard text (measured), plus 8 pt of air.
    expect(stampShift({ pointsShown: true, fontScale: 1 })).toBe(45);
    // The largest regular size, 1.353: column 50.06 pt, rounded up.
    expect(stampShift({ pointsShown: true, fontScale: 1.353 })).toBe(59);
    // Smaller text than standard never moves the stamp less than at 1.
    expect(stampShift({ pointsShown: true, fontScale: 0.8 })).toBe(45);
  });

  // The stamp's right edge is 18 pt from the card edge and the points column's
  // right edge 16 pt; the circle must end left of the column's left edge.
  it.each([1, 1.353])('the circle ends left of the points column at fontScale %s', (fontScale) => {
    const column = 16 + 37 * fontScale;
    const circleRight = 18 + stampShift({ pointsShown: true, fontScale });
    expect(circleRight).toBeGreaterThanOrEqual(column + 6);
  });
});

describe('ScorecardStampMark, layout at large text and with points', () => {
  const WINDOW = { ...Dimensions.get('window') };
  const transformOf = () => StyleSheet.flatten(screen.getByTestId('scorecard-stamp').props.style).transform;

  afterEach(() => {
    Dimensions.set({ window: WINDOW });
  });

  it('«SIGNERT» is never broken: one line that shrinks to fit the ring', async () => {
    await render(<ScorecardStampMark stamp={BASE} />);
    const signed = screen.getByTestId('scorecard-stamp-signed');
    expect(signed.props.numberOfLines).toBe(1);
    expect(signed.props.adjustsFontSizeToFit).toBe(true);
  });

  it('without points the stamp only has its angle, as in the design', async () => {
    Dimensions.set({ window: { ...WINDOW, fontScale: 1 } });
    await render(<ScorecardStampMark stamp={BASE} />);
    expect(transformOf()).toEqual([{ rotate: '-12deg' }]);
  });

  it('with points the stamp is moved left first, and then turned', async () => {
    Dimensions.set({ window: { ...WINDOW, fontScale: 1 } });
    await render(<ScorecardStampMark stamp={BASE} clearOfPoints />);
    expect(transformOf()).toEqual([{ translateX: -45 }, { rotate: '-12deg' }]);
  });

  it('with points and the largest text the shift follows the text size', async () => {
    Dimensions.set({ window: { ...WINDOW, fontScale: 1.353 } });
    await render(<ScorecardStampMark stamp={BASE} clearOfPoints />);
    expect(transformOf()).toEqual([{ translateX: -59 }, { rotate: '-12deg' }]);
  });
});
