// #2254: den ene render-testen (Type C) for «Forrige runde».
//
// Ordlyden er låst mot webben i `homeCopy.test.ts`. Her låses koblingen: plass
// og brutto står på raden, gull bare når du vant, og brutto bare når tallet
// hører til nettopp denne runden. Når tavla viser poeng, står poengene i
// stedet for brutto (Hjem v2, #2385).
import { fireEvent, render, screen } from '@testing-library/react-native';
import { homeCard } from '../../test/homeFixtures';
import { LastRoundCard } from './LastRoundCard';

const HIDDEN = { includeHiddenElements: true };

it('viser plass og brutto, gull bare ved seier, og brutto bare for sin egen runde', async () => {
  const second = homeCard({
    gameId: 'last',
    name: 'Høstpokalen',
    status: 'finished',
    resultSummary: { kind: 'placement', rank: 2, fieldSize: 8, isTeam: false },
  });
  const score = { gameId: 'last', brutto: 88, netto: 76, teamBall: false };
  const onPress = jest.fn();

  const { rerender } = await render(
    <LastRoundCard card={second} score={score} points={null} onPress={onPress} />,
  );
  expect(screen.getByTestId('home-last-round-line-last')).toHaveTextContent(
    '2. plass av 8 · 88 brutto',
  );
  expect(screen.getByTestId('home-last-round-medal', HIDDEN)).toHaveTextContent('2');
  expect(screen.queryByTestId('home-last-round-gold', HIDDEN)).toBeNull();
  await fireEvent.press(screen.getByLabelText('Høstpokalen. 2. plass av 8, 88 brutto'));
  expect(onPress).toHaveBeenCalled();

  // Stableford: poengene dine i stedet for brutto, som «34 poeng» i designet.
  await rerender(<LastRoundCard card={second} score={score} points={34} onPress={onPress} />);
  expect(screen.getByTestId('home-last-round-line-last')).toHaveTextContent(
    '2. plass av 8 · 34 poeng',
  );
  expect(screen.getByLabelText('Høstpokalen. 2. plass av 8, 34 poeng')).toBeTruthy();

  // Seier: gull skive med 1.
  await rerender(
    <LastRoundCard
      card={{ ...second, resultSummary: { kind: 'placement', rank: 1, fieldSize: 8, isTeam: false } }}
      score={score}
      points={null}
      onPress={onPress}
    />,
  );
  expect(screen.getByTestId('home-last-round-gold', HIDDEN)).toHaveTextContent('1');

  // Brutto fra en annen runde tas ikke med; lagball merkes som lagrunde.
  await rerender(
    <LastRoundCard
      card={second}
      score={{ ...score, gameId: 'other' }}
      points={null}
      onPress={onPress}
    />,
  );
  expect(screen.getByTestId('home-last-round-line-last')).toHaveTextContent('2. plass av 8');
  await rerender(
    <LastRoundCard
      card={second}
      score={{ ...score, teamBall: true }}
      points={null}
      onPress={onPress}
    />,
  );
  expect(screen.getByTestId('home-last-round-line-last')).toHaveTextContent(
    '2. plass av 8 · Lagrunde',
  );

  // Tapt match: ingen plass å vise i skiva, og ingen gull.
  await rerender(
    <LastRoundCard
      card={{ ...second, resultSummary: { kind: 'matchplay', outcome: 'loss', margin: '2&1' } }}
      score={null}
      points={null}
      onPress={onPress}
    />,
  );
  expect(screen.getByTestId('home-last-round-line-last')).toHaveTextContent('Du tapte 2&1');
  expect(screen.getByTestId('home-last-round-medal', HIDDEN)).not.toHaveTextContent(/\d/);
});

// #2712 (eieren 31.10): en ligaflight sier «Godkjent», ikke «Du vant»,
// og har ingen plass i medaljongen.
it('ligaflight alene: «Godkjent» og poengene, uten plass', async () => {
  const card = homeCard({
    gameId: 'liga',
    name: 'Vinterliga – Runde 1',
    status: 'finished',
    leagueRoundId: 'runde-1',
    resultSummary: { kind: 'placement', rank: 1, fieldSize: 1, isTeam: false },
  });
  await render(<LastRoundCard card={card} score={null} points={35} onPress={jest.fn()} />);
  expect(screen.getByTestId('home-last-round-line-liga')).toHaveTextContent('Godkjent · 35 poeng');
  expect(screen.queryByTestId('home-last-round-gold', HIDDEN)).toBeNull();
  expect(screen.getByTestId('home-last-round-medal', HIDDEN)).not.toHaveTextContent('1');
});

it('#3199: runde 1 av et sluttspill har «Runde 1 av 2» og ingen pokal', async () => {
  const card = homeCard({
    gameId: 'ball',
    name: 'Helgecupen, runde 1, ball A',
    status: 'finished',
    gameMode: 'mini_cup',
    bracket: { size: 8, round: 1, ball: 1 },
  });
  const score = { gameId: 'ball', brutto: 84, netto: 72, teamBall: false };
  await render(<LastRoundCard card={card} score={score} points={null} onPress={jest.fn()} />);
  expect(screen.getByTestId('home-last-round-line-ball')).toHaveTextContent('Runde 1 av 2 · 84 brutto');
  expect(screen.getByText('Helgecupen, runde 1, ball\u00A0A')).toBeTruthy();
  expect(screen.queryByTestId('home-last-round-medal', HIDDEN)).toBeNull();
});
