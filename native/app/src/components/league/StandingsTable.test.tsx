// #3042 K18 (Type C): fra fire åpnede runder ruller bare rundene. Plass, navn og
// sum står utenfor rullefeltet, og skjermleseren får én rad om gangen.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { leagueRound, leagueView, participant } from '../../test/leagueFixtures';
import { StandingsTable } from './StandingsTable';

const HIDDEN = { includeHiddenElements: true };

const row = (userId: string, rank: number | null, value: number, rounds: number[]) => ({
  userId,
  rank,
  value,
  ranked: rank !== null,
  roundsPlayed: rounds.length,
  perRound: rounds.map((score, i) => ({
    roundId: `r${i + 1}`,
    value: score,
    points: null,
    penalised: false,
    gameId: `g-${userId}-r${i + 1}`,
  })),
});

async function renderTable() {
  const onOpenCard = jest.fn();
  const onOpenPerson = jest.fn();
  const view = leagueView({
    rounds: [leagueRound(1, -60), leagueRound(2, -46), leagueRound(3, -32), leagueRound(4, -4)],
    participants: [participant('anna', 'Anna'), participant('bo', 'Bo'), participant('cato', 'Cato')],
    standings: [row('anna', 1, 74, [38, 36]), row('bo', 2, 69, [37, 32]), row('cato', null, 0, [])],
    me: { userId: 'bo' },
  });
  await render(<StandingsTable view={view} now={new Date()} onOpenCard={onOpenCard} onOpenPerson={onOpenPerson} />);
  return { onOpenCard, onOpenPerson };
}

it('bare rundene ligger i rullefeltet', async () => {
  await renderTable();
  const scroll = within(screen.getByTestId('league-standings-scroll'));
  for (const text of ['R1', 'R4', '38', '32']) expect(scroll.getAllByText(text, HIDDEN)).toHaveLength(1);

  const table = within(screen.getByTestId('league-standings'));
  for (const text of ['#', '1', '2', 'Spiller', 'Anna', 'Bo', 'Cato', 'Beste 5', '74', '69', 'Ikke rangert ennå']) {
    expect(scroll.queryByText(text, HIDDEN)).toBeNull();
    expect(table.getAllByText(text, HIDDEN)).toHaveLength(1);
  }
});

it('skjermleseren får raden på navnet, og kortene som handlinger', async () => {
  const { onOpenCard, onOpenPerson } = await renderTable();
  const anna = screen.getByLabelText('Plass 1, Anna, Beste 5: 74, Runde 1: 38, Runde 2: 36, Runde 3: ikke spilt, Runde 4: ikke spilt');
  // Bare runder med et kort bak seg.
  expect(anna.props.accessibilityActions).toEqual([
    { name: 'card-r1', label: 'Se kortet til Anna, Runde 1' },
    { name: 'card-r2', label: 'Se kortet til Anna, Runde 2' },
  ]);
  await fireEvent(anna, 'accessibilityAction', { nativeEvent: { actionName: 'card-r2' } });
  expect(onOpenCard.mock.calls).toEqual([[{ gameId: 'g-anna-r2', userId: 'anna' }]]);
  await fireEvent.press(anna);
  expect(onOpenPerson.mock.calls).toEqual([['anna']]);

  // Din egen rad er ingen knapp, men har de samme handlingene.
  const bo = screen.getByLabelText(/^Plass 2, Bo, /);
  expect(bo.props.accessibilityRole).toBeUndefined();
  await fireEvent(bo, 'accessibilityAction', { nativeEvent: { actionName: 'card-r1' } });
  expect(onOpenCard).toHaveBeenLastCalledWith({ gameId: 'g-bo-r1', userId: 'bo' });
  // Ingen av tallene leses en gang til.
  for (const text of ['74', '38', '1']) expect(screen.queryByText(text)).toBeNull();
});

it('en plass med to sifre står på én linje, så raden kan ha fast høyde', async () => {
  const view = leagueView({
    rounds: [leagueRound(1, -60), leagueRound(2, -46), leagueRound(3, -32), leagueRound(4, -4)],
    participants: [participant('anna', 'Anna')],
    standings: [row('anna', 20, 74, [38, 36])],
    me: { userId: 'bo' },
  });
  await render(<StandingsTable view={view} now={new Date()} />);
  const rank = screen.getByText('20', HIDDEN);
  expect(rank.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
});
