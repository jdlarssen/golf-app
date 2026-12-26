// #2252: reglene for hvem skinna taster (Type A). Hvilket sete som er neste,
// er den delte `nextRailSeat` og dekket i lib/scorecard/scoreRail.test.ts.
// Det som testes her, er tilstanden rundt: at skinna starter på mitt sete, går
// videre etter et trykk, blir stående når den skal, og regner vår egen
// skriving som ført før SQLite svarer.
import { act, renderHook } from '@testing-library/react-native';
import { RAIL_HOLD_MS } from '../../../../lib/scorecard/scoreRail';
import type { StrokeEntry } from '../../../../lib/scorecard/strokeEntry';
import { useScoreRail, type ScoreRailSeat } from './useScoreRail';

function seat(id: string, over: Partial<ScoreRailSeat> = {}): ScoreRailSeat {
  return { id, score: null, putts: null, locked: false, ...over };
}

type Props = { seats: ScoreRailSeat[]; puttsTracking?: boolean; mySeatId?: string | null; loaded?: boolean };

async function setup(initial: Props) {
  // Hver skriving svarer om den ble lagret (#2228). Standard: ja.
  const onSetScore = jest.fn(async (_seatId: string, _strokes: StrokeEntry) => true);
  const onSetPutts = jest.fn(async () => true);
  const clearScoreFor = jest.fn(async () => true);
  const hook = await renderHook(
    (props: Props) =>
      useScoreRail({
        seats: props.seats,
        loaded: props.loaded ?? true,
        mySeatId: props.mySeatId === undefined ? 'me' : props.mySeatId,
        par: 4,
        puttsTracking: props.puttsTracking ?? false,
        onSetScore,
        onSetPutts,
        clearScoreFor,
      }),
    { initialProps: initial },
  );
  return { ...hook, onSetScore, onSetPutts, clearScoreFor };
}

/** Det som blir lagret av hvert kall når telefonen har `stored` på hullet fra før. */
function written(
  onSetScore: jest.Mock<Promise<boolean>, [string, StrokeEntry]>,
  stored: number | null,
): Array<[string, number]> {
  return onSetScore.mock.calls.map(([seatId, entry]) => [
    seatId,
    typeof entry === 'number' ? entry : entry(stored),
  ]);
}

afterEach(() => jest.useRealTimers());

describe('useScoreRail', () => {
  it('has nothing to enter without seats', async () => {
    const { result } = await setup({ seats: [] });
    expect(result.current.activeSeatId).toBeNull();
    expect(result.current.skipToSeatId).toBeNull();
  });

  it('starts on my seat and moves on to the next seat without a score after a pick', async () => {
    const seats = [seat('a'), seat('me'), seat('b', { score: 5 }), seat('c')];
    const { result, onSetScore } = await setup({ seats });
    expect(result.current.activeSeatId).toBe('me');
    expect(result.current.skipToSeatId).toBe('c');

    await act(async () => result.current.pick(4));
    expect(onSetScore).toHaveBeenCalledWith('me', 4);
    // «b» har score alt, så skinna hopper til «c».
    expect(result.current.activeSeatId).toBe('c');
  });

  it('wraps around from the last seat and ends when everyone has a score', async () => {
    const seats = [seat('a'), seat('me', { score: 4 })];
    const { result } = await setup({ seats });
    expect(result.current.activeSeatId).toBe('a');
    // Bare det aktive setet mangler: ingen «Neste».
    expect(result.current.skipToSeatId).toBeNull();

    // Vår egen skriving teller før SQLite har svart: skinna går ikke tilbake.
    await act(async () => result.current.pick(5));
    expect(result.current.activeSeatId).toBeNull();
  });

  it('skips locked seats, and a locked row cannot be picked', async () => {
    const seats = [seat('me'), seat('done', { locked: true }), seat('c')];
    const { result } = await setup({ seats });
    expect(result.current.skipToSeatId).toBe('c');
    await act(async () => result.current.selectRow('done'));
    expect(result.current.activeSeatId).toBe('me');
    await act(async () => result.current.skip());
    expect(result.current.activeSeatId).toBe('c');
  });

  it('follows a score that arrives from a flight-mate, but keeps a row the user chose', async () => {
    jest.useFakeTimers();
    const seats = [seat('me'), seat('b'), seat('c')];
    const { result, rerender } = await setup({ seats });
    await rerender({ seats: [seat('me', { score: 4 }), seat('b'), seat('c')] });
    await act(async () => jest.advanceTimersByTime(RAIL_HOLD_MS));
    expect(result.current.activeSeatId).toBe('b');

    await act(async () => result.current.selectRow('c'));
    await rerender({ seats: [seat('me', { score: 4 }), seat('b'), seat('c', { score: 6 })] });
    await act(async () => jest.advanceTimersByTime(RAIL_HOLD_MS));
    // Valgt rad står, også når den har fått score.
    expect(result.current.activeSeatId).toBe('c');
    expect(result.current.activeScore).toBe(6);
  });

  it('steps from par and stays, and «Angre» clears and stays', async () => {
    const seats = [seat('me'), seat('b')];
    const { result, onSetScore, clearScoreFor } = await setup({ seats });
    await act(async () => result.current.step(1));
    expect(written(onSetScore, null)).toEqual([['me', 5]]);
    expect(result.current.activeSeatId).toBe('me');
    expect(result.current.activeScore).toBe(5);

    await act(async () => result.current.undo());
    expect(clearScoreFor).toHaveBeenCalledWith('me');
    expect(result.current.activeSeatId).toBe('me');
    expect(result.current.activeScore).toBeNull();
  });

  it('with putts on, waits for the putts, moves on after 0–4 and stays on 5+', async () => {
    const seats = [seat('me'), seat('b'), seat('c')];
    const { result, onSetPutts } = await setup({ seats, puttsTracking: true });
    await act(async () => result.current.pick(4));
    expect(result.current.activeSeatId).toBe('me');

    await act(async () => result.current.pickPutts(2));
    expect(onSetPutts).toHaveBeenCalledWith('me', 2);
    expect(result.current.activeSeatId).toBe('b');

    await act(async () => result.current.pick(5));
    await act(async () => result.current.pickPutts(5));
    expect(result.current.activeSeatId).toBe('b');
  });

  // #2228: telefonen fikk ikke lagret trykket. Da skal skinna ikke late som
  // scoren står der: tallet forsvinner, og skinna står fast på setet, så et nytt
  // trykk på tallet treffer riktig spiller.
  it('rolls back to the seat whose save failed, after a pick, a step and putts', async () => {
    const { result, onSetScore } = await setup({ seats: [seat('me'), seat('b')] });
    onSetScore.mockResolvedValueOnce(false);
    await act(async () => result.current.pick(4));
    expect(result.current.activeSeatId).toBe('me');
    expect(result.current.activeScore).toBeNull();

    onSetScore.mockResolvedValueOnce(false);
    await act(async () => result.current.step(1));
    expect(written(onSetScore, null)).toEqual([['me', 4], ['me', 5]]);
    expect(result.current.activeSeatId).toBe('me');
    expect(result.current.activeScore).toBeNull();

    const withPutts = await setup({ seats: [seat('me'), seat('b')], puttsTracking: true });
    await act(async () => withPutts.result.current.pick(4));
    withPutts.onSetPutts.mockResolvedValueOnce(false);
    await act(async () => withPutts.result.current.pickPutts(2));
    expect(withPutts.result.current.activeSeatId).toBe('me');
  });

  it('starts on the first seat when I have none on the hole', async () => {
    const { result } = await setup({ seats: [seat('a'), seat('b')], mySeatId: null });
    expect(result.current.activeSeatId).toBe('a');
  });
});

// Tallet til den aktive kommer fra telefonen hans mens jeg er på vei ned på
// knappen. Skinna står da på samme spiller i et sekund, så trykket treffer den
// jeg så.
describe('useScoreRail when the active seat gets a score from outside', () => {
  const open = () => [seat('ola'), seat('nina'), seat('kari')];
  const olaIn = (over: Partial<ScoreRailSeat> = {}) => [
    seat('ola', { score: 5, ...over }),
    seat('nina'),
    seat('kari'),
  ];
  beforeEach(() => {
    jest.useFakeTimers();
  });
  const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

  it('a tap right after goes to the same seat, and the rail looks the same meanwhile', async () => {
    const { result, rerender, onSetScore } = await setup({ seats: open(), mySeatId: 'ola' });
    await rerender({ seats: olaIn(), mySeatId: 'ola' });
    expect(result.current.activeSeatId).toBe('ola');
    // Uten dette kom «−», «+» og «Angre» fram, og tallknappene flyttet seg
    // under fingeren.
    expect(result.current.activeScore).toBeNull();

    await act(async () => result.current.pick(5));
    expect(onSetScore.mock.calls).toEqual([['ola', 5]]);
    // Vårt eget trykk flytter skinna med en gang.
    expect(result.current.activeSeatId).toBe('nina');
  });

  it('moves on after one second, counted from the first change', async () => {
    const { result, rerender } = await setup({ seats: open(), mySeatId: 'ola' });
    await rerender({ seats: olaIn(), mySeatId: 'ola' });
    await wait(RAIL_HOLD_MS - 1);
    expect(result.current.activeSeatId).toBe('ola');
    // Noe annet på siden endrer seg: Kari får score. Tiden går videre.
    await rerender({
      seats: [seat('ola', { score: 5 }), seat('nina'), seat('kari', { score: 6 })],
      mySeatId: 'ola',
    });
    expect(result.current.activeSeatId).toBe('ola');
    await wait(1);
    expect(result.current.activeSeatId).toBe('nina');
  });

  // «Neste: Nina» har sin egen rad under tallknappene. Forsvinner den, synker
  // knappene, og et trykk på 6 treffer 3.
  it('keeps «Neste» as it was meanwhile, also when that seat gets its score', async () => {
    const before = [seat('ola'), seat('nina'), seat('kari', { score: 4 })];
    const { result, rerender } = await setup({ seats: before, mySeatId: 'ola' });
    expect(result.current.skipToSeatId).toBe('nina');
    await rerender({
      seats: [seat('ola', { score: 5 }), seat('nina', { score: 6 }), before[2]!],
      mySeatId: 'ola',
    });
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.skipToSeatId).toBe('nina');
    await wait(RAIL_HOLD_MS);
    expect(result.current.activeSeatId).toBeNull();
    expect(result.current.skipToSeatId).toBeNull();
  });

  // Kari har valgt Ola selv. «−», «+» og «Angre» har sin egen rad, og den ville
  // skjøvet tallknappene opp under fingeren.
  it('waits with «− + Angre» when the row I chose gets its score', async () => {
    const { result, rerender, onSetScore } = await setup({ seats: open(), mySeatId: 'kari' });
    await act(async () => result.current.selectRow('ola'));
    await rerender({ seats: olaIn(), mySeatId: 'kari' });
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.activeScore).toBeNull();
    await wait(RAIL_HOLD_MS);
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.activeScore).toBe(5);

    // Et nytt tall på samme rad flytter ingenting, så det vises med en gang.
    await rerender({ seats: olaIn({ score: 7 }), mySeatId: 'kari' });
    expect(result.current.activeScore).toBe(7);
    await act(async () => result.current.step(1));
    expect(written(onSetScore, 7)).toEqual([['ola', 8]]);

    // Fjernes tallet på en annen telefon, står raden også sekundet ut.
    await rerender({ seats: open(), mySeatId: 'kari' });
    expect(result.current.activeScore).toBe(7);
    await wait(RAIL_HOLD_MS);
    expect(result.current.activeScore).toBeNull();
  });

  it('waits with «Neste» when the only other seat gets its score', async () => {
    const before = [seat('ola'), seat('nina'), seat('kari', { score: 4 })];
    const ninaIn = [before[0]!, seat('nina', { score: 6 }), before[2]!];
    const { result, rerender } = await setup({ seats: before, mySeatId: 'ola' });
    await rerender({ seats: ninaIn, mySeatId: 'ola' });
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.skipToSeatId).toBe('nina');
    await wait(RAIL_HOLD_MS);
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.skipToSeatId).toBeNull();
  });

  it('a tap on «Neste» meanwhile goes to the seat it named, though it has a score by now', async () => {
    const before = [seat('ola'), seat('nina'), seat('kari')];
    const { result, rerender } = await setup({ seats: before, mySeatId: 'ola' });
    await rerender({ seats: [before[0]!, seat('nina', { score: 6 }), before[2]!], mySeatId: 'ola' });
    expect(result.current.skipToSeatId).toBe('nina');
    await act(async () => result.current.skip());
    expect(result.current.activeSeatId).toBe('nina');
    expect(result.current.activeScore).toBe(6);
  });

  it('gives the active seat its own full second when «Neste» changed first', async () => {
    const before = [seat('ola'), seat('nina'), seat('kari')];
    const { result, rerender } = await setup({ seats: before, mySeatId: 'ola' });
    const nina = seat('nina', { score: 6 });
    await rerender({ seats: [before[0]!, nina, before[2]!], mySeatId: 'ola' });
    await wait(RAIL_HOLD_MS - 100);
    await rerender({ seats: [seat('ola', { score: 5 }), nina, before[2]!], mySeatId: 'ola' });
    await wait(RAIL_HOLD_MS - 1);
    expect(result.current.activeSeatId).toBe('ola');
    await wait(1);
    expect(result.current.activeSeatId).toBe('kari');
  });

  it('closes after the same second when it was the last score', async () => {
    const before = [seat('ola'), seat('nina', { score: 4 })];
    const { result, rerender } = await setup({ seats: before, mySeatId: 'ola' });
    await rerender({ seats: [seat('ola', { score: 5 }), before[1]!], mySeatId: 'ola' });
    expect(result.current.activeSeatId).toBe('ola');
    await wait(RAIL_HOLD_MS);
    expect(result.current.activeSeatId).toBeNull();
  });

  it('writes nothing when the active card is locked in the same moment', async () => {
    const { result, rerender, onSetScore, onSetPutts, clearScoreFor } = await setup({
      seats: open(),
      mySeatId: 'ola',
    });
    await rerender({ seats: olaIn({ locked: true }), mySeatId: 'ola' });
    await act(async () => {
      result.current.pick(5);
      result.current.step(1);
      result.current.undo();
      result.current.pickPutts(2);
    });
    expect(onSetScore).not.toHaveBeenCalled();
    expect(onSetPutts).not.toHaveBeenCalled();
    expect(clearScoreFor).not.toHaveBeenCalled();
    expect(result.current.activeSeatId).toBe('ola');
    await wait(RAIL_HOLD_MS);
    expect(result.current.activeSeatId).toBe('nina');
  });

  it('does not wait for the scores that were there when the hole was opened', async () => {
    const { result, rerender } = await setup({ seats: open(), mySeatId: 'ola', loaded: false });
    await rerender({ seats: olaIn(), mySeatId: 'ola', loaded: true });
    expect(result.current.activeSeatId).toBe('nina');
  });
});

// Telefonen svarer litt etter trykket. Det er mitt eget trykk, så skinna venter
// ikke, og tallet står ikke igjen imens.
describe('useScoreRail when I clear a score myself', () => {
  const before = [seat('ola', { score: 5 }), seat('nina'), seat('kari', { score: 4 })];
  const after = [seat('ola'), before[1]!, before[2]!];

  function answerLater(mock: jest.Mock<Promise<boolean>>): (ok: boolean) => void {
    let answer: (ok: boolean) => void = () => {};
    mock.mockReturnValueOnce(new Promise<boolean>((resolve) => (answer = resolve)));
    return (ok) => answer(ok);
  }

  it('«Angre» takes the number away at once, before the phone has answered', async () => {
    const { result, rerender, clearScoreFor } = await setup({ seats: before, mySeatId: 'nina' });
    await act(async () => result.current.selectRow('ola'));
    const answer = answerLater(clearScoreFor);
    await act(async () => result.current.undo());
    expect(result.current.activeScore).toBeNull();
    await act(async () => answer(true));
    expect(result.current.activeScore).toBeNull();
    await rerender({ seats: after, mySeatId: 'nina' });
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.activeScore).toBeNull();
  });

  it('X in the sheet for another seat gives «Neste» that seat at once', async () => {
    const { result, rerender, clearScoreFor } = await setup({ seats: before, mySeatId: 'nina' });
    expect(result.current.skipToSeatId).toBeNull();
    const answer = answerLater(clearScoreFor);
    await act(async () => result.current.clear('ola'));
    expect(clearScoreFor).toHaveBeenCalledWith('ola');
    expect(result.current.activeSeatId).toBe('nina');
    expect(result.current.skipToSeatId).toBe('ola');
    await act(async () => answer(true));
    expect(result.current.skipToSeatId).toBe('ola');
    await rerender({ seats: after, mySeatId: 'nina' });
    expect(result.current.skipToSeatId).toBe('ola');
  });

  it('shows the number again when the phone could not clear it', async () => {
    const { result, clearScoreFor } = await setup({ seats: before, mySeatId: 'nina' });
    await act(async () => result.current.selectRow('ola'));
    clearScoreFor.mockResolvedValueOnce(false);
    await act(async () => result.current.undo());
    expect(result.current.activeSeatId).toBe('ola');
    expect(result.current.activeScore).toBe(5);
  });
});

it('two quick taps on «+» give two strokes', async () => {
  const { result, onSetScore } = await setup({ seats: [seat('me', { score: 5 }), seat('b')] });
  await act(async () => result.current.selectRow('me'));
  await act(async () => {
    result.current.step(1);
    result.current.step(1);
  });
  // Hvert trykk regner fra det som er lagret når det skrives.
  const stored = onSetScore.mock.calls.reduce<number>(
    (n, [, entry]) => (typeof entry === 'number' ? entry : entry(n)),
    5,
  );
  expect(stored).toBe(7);
});
