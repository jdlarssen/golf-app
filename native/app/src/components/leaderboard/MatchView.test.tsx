// Native (#1842, #1990): den ene render-testen (Type C) på duellkortet.
//
// Den asserter STRUKTUR, ikke stilling. Standing, linje og cellenes utfall er
// dekket av `leaderboardModel`s egne tester; å telle dem om igjen her ville
// låst samme regel to steder.
//
// Det denne testen alene kan svare på, er to ting om layout:
//
// 1. At et langt sidenavn fortsatt står helt på kortet. Toppraden klippet den
//    høyre siden fordi ingen av navnene hadde noe flex-grunnlag å krympe fra
//    (#1842). Derfor låser vi de tre tingene som gjør at navnet får bryte over
//    linjer i stedet for å bli kuttet.
// 2. At hele banen står på skjermen samtidig (#1990). Stripen lå i en sidelengs
//    ScrollView, og på en vanlig iPhone fikk nøyaktig åtte ruter plass — resten
//    lå utenfor uten noe hint om at det fantes mer. Nå er den et rutenett med ni
//    ruter per rad, og uspilte hull står som tomme ruter.
//
// RNTL 14 er asynkron hele veien: `render` returnerer en promise, og `screen` er
// tom til den er ventet på.
import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { PALETTES } from '../../theme';
import { cellFill, cellHoleInk, MatchView } from './MatchView';

const NAMES: Record<string, string> = {
  a: 'Test Spiller',
  b: 'Bjørn Bunkersen',
  c: 'Kari Treputt',
  d: 'Ola Nordmann Hansen',
};

const SIDE1_LABEL = 'Test Spiller & Bjørn Bunkersen';
const SIDE2_LABEL = 'Kari Treputt & Ola Nordmann Hansen';

// Seksten avgjorte hull og to som gjenstår — en match som fortsatt går.
const DECIDED = ['side1_wins', 'side2_wins', 'tied'] as const;
const EIGHTEEN_HOLES = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1,
  result: i < 16 ? DECIDED[i % 3]! : ('unplayed' as const),
}));

describe('MatchView', () => {
  it('viser de lange sidenavnene i sin helhet, og hele banen i rader på ni uten sidelengs scrolling', async () => {
    const { rerender } = await render(
      <MatchView
        side1={{ sideNumber: 1, userIds: ['a', 'b'] }}
        side2={{ sideNumber: 2, userIds: ['c', 'd'] }}
        holes={[]}
        holesUp={0}
        holesPlayed={0}
        result={null}
        nameOf={(userId) => NAMES[userId] ?? userId}
      />,
    );

    const side1 = screen.getByTestId('match-side1-name');
    const side2 = screen.getByTestId('match-side2-name');

    // 1: hele navnet står der — ingen forkortelse på veien inn.
    expect(side1).toHaveTextContent(SIDE1_LABEL);
    expect(side2).toHaveTextContent(SIDE2_LABEL);

    // 2: ingen `numberOfLines`, og begge navnene har et flex-grunnlag å krympe
    // fra, slik at teksten bryter over linjer i stedet for å renne ut av kortet.
    for (const name of [side1, side2]) {
      expect(name.props.numberOfLines).toBeUndefined();
      expect(StyleSheet.flatten(name.props.style)).toMatchObject({ flex: 1 });
    }

    // «mot» skal aldri klemmes bort mellom to lange navn.
    expect(StyleSheet.flatten(screen.getByText('mot').props.style)).toMatchObject({
      flexShrink: 0,
    });

    // 3: uten hull fra motoren er det ingen stripe å tegne, bare ventenoten.
    expect(screen.getByTestId('match-strip-empty')).toBeTruthy();
    expect(screen.queryByTestId('match-strip')).toBeNull();

    await rerender(
      <MatchView
        side1={{ sideNumber: 1, userIds: ['a', 'b'] }}
        side2={{ sideNumber: 2, userIds: ['c', 'd'] }}
        holes={EIGHTEEN_HOLES}
        holesUp={1}
        holesPlayed={16}
        result={null}
        nameOf={(userId) => NAMES[userId] ?? userId}
      />,
    );

    // 4: én rute per hull på banen, også de to som ikke er spilt.
    expect(screen.queryByTestId('match-strip-empty')).toBeNull();
    expect(screen.getAllByTestId(/^match-strip-\d+$/)).toHaveLength(18);

    // 5: ni ruter per rad — hull 1–9 i første rad, 10–18 i andre.
    const firstRow = screen.getByTestId('match-strip-row-1');
    const secondRow = screen.getByTestId('match-strip-row-2');
    for (let hole = 1; hole <= 18; hole++) {
      const row = hole <= 9 ? firstRow : secondRow;
      const otherRow = hole <= 9 ? secondRow : firstRow;
      expect(within(row).getByTestId(`match-strip-${hole}`)).toBeTruthy();
      expect(within(otherRow).queryByTestId(`match-strip-${hole}`)).toBeNull();
    }

    // 6: de uspilte hullene står som tomme ruter med strek, ikke som hull
    // som mangler.
    for (const hole of [17, 18]) {
      expect(within(screen.getByTestId(`match-strip-${hole}`)).getByText('—')).toBeTruthy();
    }

    // 7: ingen sidelengs scrolling — stripen er en vanlig View, ikke en
    // horisontal ScrollView som skjuler hullene utenfor skjermen.
    expect(screen.getByTestId('match-strip').props.horizontal).toBeUndefined();
  });

  // #2756: setningen over kortet står for resultatet, så «3&2» står én gang.
  it('med resultatet i setningen sier kortet bare hvem som møttes', async () => {
    await render(
      <MatchView
        side1={{ sideNumber: 1, userIds: ['a'] }}
        side2={{ sideNumber: 2, userIds: ['c'] }}
        holes={EIGHTEEN_HOLES}
        holesUp={3}
        holesPlayed={16}
        result={{ winner: 'side1', formatted: '3&2' } as never}
        nameOf={(id) => NAMES[id]}
        resultInSentence
      />,
    );
    expect(screen.getByTestId('match-side1-name')).toBeTruthy();
    expect(screen.queryByTestId('match-standing')).toBeNull();
    expect(screen.queryByTestId('match-standing-line')).toBeNull();
    expect(screen.queryByText(/3&2/)).toBeNull();
    expect(screen.getByTestId('match-strip')).toBeTruthy();
  });
});

// K8-7 (#3042): the hole number on a won hole was `muted` on the gold tile: 1.62:1 in
// dark mode. Type A: the contrast of every tile's hole number, computed from the
// palette tokens, in both themes.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('the hole number on a strip tile', () => {
  const OUTCOMES = ['W', 'L', 'T', '—'] as const;

  it.each(['light', 'dark'] as const)('reads at 4.5:1 or more on every tile in %s mode', (scheme) => {
    const colors = PALETTES[scheme];
    for (const outcome of OUTCOMES) {
      expect(contrast(cellHoleInk(outcome, colors), cellFill(outcome, colors))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('a won hole uses the ink that stands on gold; the others keep the muted ink', () => {
    const colors = PALETTES.dark;
    expect(cellHoleInk('W', colors)).toBe(colors.onAccent);
    for (const outcome of ['L', 'T', '—'] as const) expect(cellHoleInk(outcome, colors)).toBe(colors.muted);
  });
});
