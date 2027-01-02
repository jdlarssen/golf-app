// #2262: den ene render-testen (Type C) på det klassiske scorekortet.
//
// Den låser STRUKTUR, ikke tall: tallene er `lib/scorecard/scorecardGrid.test.ts`
// sine. Det som bare kan svares her:
//
// 1. Ett kort per halvdel, og bare for halvdelene som har hull.
// 2. Radene står i den rekkefølgen skjermen ber om, og hver kolonne har én
//    celle per rad — ni hull og SUM, altså ti kolonner.
// 3. Skjermleseren får kolonnene, ikke etikettene: hvert hull er ett element
//    med samlet tekst, og radetikettene er skjult.
import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { buildScorecardGrid } from '../../../../../lib/scorecard/scorecardGrid';
import { textsAbove } from '../../test/textCaps';
import { CARD_LABEL_TEXT_CAP, CARD_NUMBER_TEXT_CAP } from './cardTextCap';
import { ScorecardGrid, scorecardContentWidth } from './ScorecardGrid';
import { ScorecardTotals } from './ScorecardTotals';

const HIDDEN = { includeHiddenElements: true };

const ROWS = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1,
  par: 4,
  strokes: i === 4 ? null : 4 + (i % 3) - 1,
  extra: 1,
}));

describe('ScorecardGrid', () => {
  it('tegner UT og INN med radene i rekkefølge, ti kolonner, og kolonnene som skjermleser-elementer', async () => {
    const grid = buildScorecardGrid({ rows: ROWS, pointsFn: null });
    const { rerender } = await render(
      <ScorecardGrid
        grid={grid}
        rows={['strokes', 'net', 'enteredBy']}
        enteredBy={new Map([[1, { initials: 'KN', fullName: 'Kari Nordmann' }]])}
      />,
    );

    // 1: to kort.
    expect(screen.getByTestId('scorecard-half-out')).toBeTruthy();
    expect(screen.getByTestId('scorecard-half-in')).toBeTruthy();

    // 2: etikettene i rekkefølge på hvert kort, og ti kolonner med like mange
    // celler som etiketter.
    for (const key of ['out', 'in'] as const) {
      const labels = within(screen.getByTestId(`scorecard-labels-${key}`, HIDDEN)).getAllByTestId(
        /^scorecard-row-label-/,
        HIDDEN,
      );
      expect(labels.map((label) => label.props.testID)).toEqual([
        'scorecard-row-label-hole',
        'scorecard-row-label-par',
        'scorecard-row-label-strokes',
        'scorecard-row-label-net',
        'scorecard-row-label-enteredBy',
      ]);
      const half = within(screen.getByTestId(`scorecard-half-${key}`));
      const columns = [
        ...half.getAllByTestId(/^scorecard-col-\d+$/),
        half.getByTestId(`scorecard-sum-${key}`),
      ];
      expect(columns).toHaveLength(10);
      for (const column of columns) {
        expect(column.children).toHaveLength(labels.length);
      }
    }

    // 3: kolonnene er skjermleser-elementer med tekst; etikettene er skjult.
    const hole1 = screen.getByTestId('scorecard-col-1');
    expect(hole1.props.accessible).toBe(true);
    expect(hole1.props.accessibilityLabel).toEqual(expect.stringContaining('Kari Nordmann'));
    expect(screen.queryByTestId('scorecard-labels-out')).toBeNull();

    // En ni-hullsrunde har bare ett kort.
    await rerender(
      <ScorecardGrid
        grid={buildScorecardGrid({ rows: ROWS.slice(9), pointsFn: null })}
        rows={['strokes']}
      />,
    );
    expect(screen.queryByTestId('scorecard-half-out')).toBeNull();
    expect(screen.getByTestId('scorecard-half-in')).toBeTruthy();
  });
});

// #3030: kortet står i en skjerm med 20 pt padding, går 8 pt ut på hver side og
// har kant 1 og polstring 10 inni. På 360 pt er det 360 - 40 + 16 - 2 - 20 = 314 pt
// til innholdet. Er innholdet bredere, havner sum-kolonnen bak høyrekanten.
// #3042 K16-2: prikkene for slagene på hullet. Regelen (én prikk per slag,
// ingen for 0, ukjent eller plusshandicap) låses her, der den tegnes.
describe('ScorecardGrid — prikker for slagene på hullet', () => {
  const extras = [1, 2, 0, null, -1, 3, 1, 1, 1];
  const grid = buildScorecardGrid({
    rows: extras.map((extra, i) => ({ holeNumber: i + 1, par: 4, strokes: 5, extra })),
    pointsFn: null,
  });

  it('er av som standard: ingen prikker, og etiketten sier ingenting om slagene', async () => {
    await render(<ScorecardGrid grid={grid} rows={['strokes', 'net']} />);
    expect(screen.queryAllByTestId(/^scorecard-dots-/)).toHaveLength(0);
    expect(screen.getByTestId('scorecard-col-1').props.accessibilityLabel).toBe('Hull 1, par 4, 5 slag, netto 4');
  });

  it('på: én prikk per slag, ingen for 0 og ukjent, og en strek for et slag som gis bort', async () => {
    await render(<ScorecardGrid grid={grid} rows={['strokes', 'net']} strokeDots />);
    const dots = (hole: number) => screen.queryAllByTestId(`scorecard-dot-${hole}`, HIDDEN).length;
    expect([1, 2, 3, 4, 5, 6].map(dots)).toEqual([1, 2, 0, 0, 0, 3]);
    expect(screen.queryByTestId('scorecard-dots-3', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('scorecard-dots-4', HIDDEN)).toBeNull();
    expect(screen.queryAllByTestId('scorecard-give-5', HIDDEN)).toHaveLength(1);
  });

  it('skjermleseren får slagene på hullet med hullsidens ord', async () => {
    await render(<ScorecardGrid grid={grid} rows={['strokes', 'net']} strokeDots />);
    const label = (hole: number) => screen.getByTestId(`scorecard-col-${hole}`).props.accessibilityLabel;
    expect(label(1)).toBe('Hull 1, par 4, får 1 slag på hullet, 5 slag, netto 4');
    expect(label(2)).toBe('Hull 2, par 4, får 2 slag på hullet, 5 slag, netto 3');
    expect(label(3)).toBe('Hull 3, par 4, 5 slag, netto 5');
    expect(label(5)).toBe('Hull 5, par 4, gir bort 1 slag på hullet, 5 slag, netto 6');
  });
});

describe('scorecardContentWidth', () => {
  const SPACE_AT_360 = 360 - 2 * 20 + 2 * 8 - 2 * 1 - 2 * 10;

  it('holder innholdet innenfor plassen på 360 pt, med og uten utslagsraden', () => {
    expect(SPACE_AT_360).toBe(314);
    expect(scorecardContentWidth(false)).toBeLessThanOrEqual(SPACE_AT_360);
    expect(scorecardContentWidth(true)).toBeLessThanOrEqual(SPACE_AT_360);
  });

  it('er bredere med utslagsraden, siden etikettkolonnen er 8 pt bredere', () => {
    expect(scorecardContentWidth(true) - scorecardContentWidth(false)).toBe(8);
  });
});

// #3044: radene og kolonnene har faste mål, så teksten i dem må ha et tak. Summene
// under har ikke det: de går på flere linjer når de ikke får plass ved siden av hverandre.
describe('ScorecardGrid — den største skriften', () => {
  const grid = buildScorecardGrid({ rows: ROWS, pointsFn: null });

  it('tallene og etikettene har tak', async () => {
    await render(
      <ScorecardGrid
        grid={grid}
        rows={['strokes', 'net', 'points', 'teeShots', 'enteredBy']}
        enteredBy={new Map([[1, { initials: 'KN', fullName: 'Kari Nordmann' }]])}
        teeShots={new Map([
          [1, { initials: 'KN', fullName: 'Kari Nordmann', short: false }],
          [2, { initials: 'OL', fullName: 'Ola Lie', short: true }],
        ])}
      />,
    );
    expect(textsAbove('scorecard-grid', CARD_NUMBER_TEXT_CAP)).toEqual([]);
    expect(textsAbove('scorecard-labels-out', CARD_LABEL_TEXT_CAP)).toEqual([]);
  });

  it('summene bryter, og poengene holder seg til høyre', async () => {
    await render(<ScorecardTotals totals={grid.totals} showNet showPoints />);
    const row = screen.getByTestId('scorecard-totals-row');
    expect(row).toHaveStyle({ flexWrap: 'wrap' });
    const styleOf = (index: number) => StyleSheet.flatten((row.children[index] as typeof row).props.style);
    expect(styleOf(0)).toMatchObject({ flexWrap: 'wrap', flexShrink: 1 });
    expect(styleOf(1)).toMatchObject({ marginLeft: 'auto' });
  });
});

// #3209: modifisert stableford går under null. Hullet, summen og totalen har tavlas minustegn.
it('poeng under null har det lange minustegnet, også for skjermleseren', async () => {
  const grid = buildScorecardGrid({ rows: ROWS, pointsFn: () => -1 });
  await render(
    <>
      <ScorecardGrid grid={grid} rows={['strokes', 'points']} />
      <ScorecardTotals totals={grid.totals} showNet={false} showPoints />
    </>,
  );
  expect(within(screen.getByTestId('scorecard-col-1')).getByText('−1')).toBeTruthy();
  expect(screen.getByTestId('scorecard-col-1').props.accessibilityLabel).toMatch(/, −1 poeng$/);
  expect(within(screen.getByTestId('scorecard-sum-out')).getByText('−8')).toBeTruthy();
  expect(screen.getByTestId('scorecard-sum-out').props.accessibilityLabel).toMatch(/, −8 poeng$/);
  expect(screen.getByTestId('total-poeng')).toHaveTextContent('−17');
  expect(screen.getByLabelText('Poeng −17')).toBeTruthy();
});
