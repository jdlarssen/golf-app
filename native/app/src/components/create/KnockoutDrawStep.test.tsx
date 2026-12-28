// native/app/src/components/create/KnockoutDrawStep.test.tsx
// Type C (#3199): skjermen «Trekningen» etter tegningen.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState, type ComponentProps } from 'react';
import { StyleSheet, Text } from 'react-native';
import { swapInDraw, type Draw } from '../../lib/knockoutSetup';
import { expectTouchTarget } from '../../test/touchTarget';
import { KnockoutDrawStep } from './KnockoutDrawStep';

jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

const NAMES = ['Anna', 'Bjørn', 'Cato', 'Dina', 'Erik', 'Frida', 'Geir', 'Hilde'];
const drawn: Draw = { way: 'random', isSwapped: false, balls: [['p0', 'p1', 'p2', 'p3'], ['p4', 'p5', 'p6', 'p7']] };
const on = { draw: jest.fn(), interval: jest.fn(), tie: jest.fn(), round2For: jest.fn() };

function Step({ start = drawn, ...over }: { start?: Draw } & Partial<ComponentProps<typeof KnockoutDrawStep>>) {
  const [draw, setDraw] = useState(start);
  return (
    <KnockoutDrawStep
      size={8}
      draw={draw}
      nameOf={(id) => NAMES[Number(id.slice(1))]}
      canDrawByHandicap
      teeOffAt={new Date(2099, 9, 9, 9, 0).toISOString()}
      intervalMinutes={10}
      tie="last_hole_won"
      round2For="all"
      allowancePct={100}
      allowanceField={<Text>Feltet for andelen</Text>}
      onDraw={on.draw}
      onSwap={(one, other) => setDraw((prev) => swapInDraw(prev, one, other))}
      onInterval={on.interval}
      onTie={on.tie}
      onRound2For={on.round2For}
      {...over}
    />
  );
}

const press = async (testID: string) => {
  await fireEvent.press(screen.getByTestId(testID));
};

beforeEach(() => jest.clearAllMocks());

describe('KnockoutDrawStep', () => {
  it('ballene har bokstav, tid og to kvartfinaler, og valgene står på én linje hver', async () => {
    await render(<Step />);
    const ballB = within(screen.getByTestId('draw-ball-2'));
    expect(ballB.getByText('Ball B')).toBeTruthy();
    expect(ballB.getByText('kl. 09:10')).toBeTruthy();
    expect(ballB.getAllByText('Kvartfinale')).toHaveLength(2);
    expect(ballB.getByLabelText('Erik, møter Frida i ball B')).toBeTruthy();
    for (const row of [
      'Hvem møter hvem, Trekk tilfeldig',
      'Ved likt, Sist vunnet hull',
      'Runde 2, Alle, om hver sin plass',
      'Mellom ballene, 10 minutter',
      'Andel av handicap, 100\u00a0%',
    ]) {
      expect(screen.getByLabelText(row)).toBeTruthy();
    }
    expectTouchTarget(screen.getByTestId('draw-player-p0').props);
    expectTouchTarget(screen.getByTestId('draw-again').props);
  });

  // En rad som kan brytes, legger linja øverst når ingenting sier noe annet.
  it('tittelen står midt i raden når knappen er borte', async () => {
    await render(<Step start={{ ...drawn, way: 'handicap' }} />);
    expect(StyleSheet.flatten(screen.getByTestId('create-step-title').parent!.props.style)).toMatchObject({ flexWrap: 'wrap', alignContent: 'center' });
  });

  it('to trykk bytter to spillere, også mellom ballene', async () => {
    await render(<Step />);
    expect(screen.getByTestId('draw-hint')).toHaveTextContent('Trykk på to navn for å bytte dem.');
    await press('draw-player-p2');
    expect(screen.getByTestId('draw-hint')).toHaveTextContent('Trykk på den som skal bytte plass med Cato.');
    expect(screen.queryByTestId('draw-again')).toBeNull();
    await press('draw-player-p4');
    expect(screen.getByLabelText('Erik, møter Dina i ball A')).toBeTruthy();
    expect(screen.getByLabelText('Cato, møter Frida i ball B')).toBeTruthy();
    expect(screen.getByLabelText('Hvem møter hvem, Byttet selv')).toBeTruthy();
    expect(screen.getByTestId('draw-hint')).toHaveTextContent('Trykk på to navn for å bytte dem.');
  });

  it('«Avbryt» slipper navnet uten å bytte', async () => {
    await render(<Step />);
    await press('draw-player-p2');
    await press('draw-cancel');
    await press('draw-player-p4');
    expect(screen.getByTestId('draw-hint')).toHaveTextContent('Trykk på den som skal bytte plass med Erik.');
    expect(screen.getByLabelText('Hvem møter hvem, Trekk tilfeldig')).toBeTruthy();
  });

  it('«Trekk på nytt» trekker tilfeldig, også når arrangøren har byttet selv', async () => {
    await render(<Step start={{ ...drawn, way: 'handicap', isSwapped: true }} />);
    await press('draw-again');
    expect(on.draw).toHaveBeenCalledWith('random');
  });

  it('etter handicap er det ingenting å trekke på nytt', async () => {
    await render(<Step start={{ ...drawn, way: 'handicap' }} />);
    expect(screen.queryByTestId('draw-again')).toBeNull();
  });

  it('hver rad åpner valgene sine rett under seg', async () => {
    await render(<Step />);
    await press('draw-row-way');
    await press('draw-way-handicap');
    expect(on.draw).toHaveBeenCalledWith('handicap');
    await press('draw-row-tie');
    expect(screen.queryByTestId('draw-way-handicap')).toBeNull();
    await press('draw-tie-fewest_strokes');
    expect(on.tie).toHaveBeenCalledWith('fewest_strokes');
    await press('draw-row-round2');
    expect(screen.getByText('De fire andre er ferdige etter runde 1 og deler 5.\u00a0plass.')).toBeTruthy();
    await press('draw-round2-top_four');
    expect(on.round2For).toHaveBeenCalledWith('top_four');
    await press('draw-row-interval');
    await press('draw-interval-12');
    expect(on.interval).toHaveBeenCalledWith(12);
    await press('draw-row-allowance');
    expect(screen.getByText('Feltet for andelen')).toBeTruthy();
  });

  it('mangler noen handicap, kan «Etter handicap» ikke velges', async () => {
    await render(<Step canDrawByHandicap={false} />);
    await press('draw-row-way');
    expect(screen.getByText('Noen mangler handicap.')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('draw-way-handicap'));
    });
    expect(on.draw).not.toHaveBeenCalled();
  });

  it('seksten: fire baller med åttedelsfinaler', async () => {
    const balls = [0, 4, 8, 12].map((from) => [from, from + 1, from + 2, from + 3].map((n) => `p${n}`)) as Draw['balls'];
    await render(<Step size={16} start={{ ...drawn, balls }} nameOf={(id) => id} />);
    expect(screen.getAllByText('Åttedelsfinale')).toHaveLength(8);
    expect(within(screen.getByTestId('draw-ball-4')).getByText('Ball D')).toBeTruthy();
    await press('draw-row-round2');
    expect(screen.getByText('De tolv andre er ferdige etter runde 1 og deler 5., 9. eller 13.\u00a0plass.')).toBeTruthy();
  });
});
