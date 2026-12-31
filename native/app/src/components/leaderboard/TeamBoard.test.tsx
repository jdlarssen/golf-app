// #2579 PR 2 (Type C): lagtavla tegner modellen den får. Tallene og tekstene
// er låst i `lib/teamBoard.test.ts`; her gjelder det formen: kortene i
// modellens rekkefølge, gullskiva og avatarene bare på lederen, prikkene der
// modellen gir dem, best balls overskrift, skraverte stav og låskort, likt-
// linja ferdig, «Ditt lag på hull N», og stripas knapp. #2580: utslagskortet
// på den ferdige tavla, med en spiller under minimum i `warningText`.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet, type TextStyle } from 'react-native';
import type { TeamBoardModel, TeamBoardRow } from '../../lib/teamBoard';
import { themeFor } from '../../theme';
import { textsAbove } from '../../test/textCaps';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';
import { TeamBoard, TeamStrip } from './TeamBoard';

const row = (teamNumber: number, rank: number, extra: Partial<TeamBoardRow> = {}): TeamBoardRow => ({
  teamNumber,
  name: `team ${teamNumber}`,
  place: String(rank),
  leader: rank === 1,
  you: false,
  members: 'members',
  initials: ['AA', 'BB', 'CC'],
  total: String(30 + rank),
  under: 'under',
  dots: null,
  holesNote: null,
  movement: null,
  note: null,
  a11y: `team ${teamNumber}`,
  cardUserId: `u${teamNumber}`,
  ...extra,
});

// Prikkene og avatarene er dekor for skjermleseren (kortets linje sier det).
const HIDDEN = { includeHiddenElements: true };

const recent = ['under', 'par', 'over1', 'over2', 'par'] as const;

const live: TeamBoardModel = {
  variant: 'live',
  pill: { text: 'pill', live: true },
  rows: [
    row(3, 1, { dots: [...recent], holesNote: 'holes' }),
    row(1, 2, { you: true, dots: [...recent], holesNote: 'holes', movement: 1 }),
    row(4, 3),
  ],
  viewerTeam: 1,
  halves: null,
  lock: null,
  holeCard: { heading: 'heading', lead: null, score: 'score' },
  teeShotCard: null,
  strip: null,
};

it('tegner live, best ball og ferdig lagtavle i modellens form, og stripas knapp virker', async () => {
  const { rerender } = await render(<TeamBoard model={live} />);

  expect(screen.getAllByTestId(/^team-row-\d+$/).map((r) => r.props.testID)).toEqual([
    'team-row-3',
    'team-row-1',
    'team-row-4',
  ]);
  expect(screen.getAllByTestId('board-leader-disc')).toHaveLength(1);
  // Lederen har avatarene i stedet for navnelinja; de andre har navnelinja.
  expect(screen.getAllByTestId('team-avatar', HIDDEN)).toHaveLength(3);
  expect(screen.getAllByTestId('team-members')).toHaveLength(2);
  expect(screen.getAllByTestId('team-you')).toHaveLength(1);
  expect(screen.getAllByTestId('board-dot', HIDDEN)).toHaveLength(2 * 5);
  expect(screen.queryByTestId('team-hatch', HIDDEN)).toBeNull();
  expect(screen.getByTestId('team-hole-card')).toBeTruthy();
  expect(screen.queryByTestId('leaderboard-first-half-locked')).toBeNull();
  // Skjermleseren får kortets linje fra modellen.
  expect(screen.getByTestId('team-row-1')).toHaveProp('accessibilityLabel', 'team 1');

  const nine = [...recent, 'par', 'under', 'over1', 'unset'] as const;
  const firstHalf: TeamBoardModel = {
    ...live,
    variant: 'first-half',
    rows: live.rows.map((r) => ({ ...r, dots: [...nine], holesNote: null, movement: null })),
    halves: { shown: 'shown', hidden: 'hidden' },
    lock: { heading: 'heading', sub: 'sub' },
  };
  await rerender(<TeamBoard model={firstHalf} />);
  expect(screen.getByTestId('team-board-halves')).toBeTruthy();
  // #3044: med største skrift er det teksten ved låsen som går over to linjer.
  const shrink = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as TextStyle).flexShrink ?? 0;
  expect([shrink(screen.getByText('shown')), shrink(screen.getByTestId('team-board-hidden')), shrink(screen.getByText('hidden'))]).toEqual([0, 1, 1]);
  expect(screen.getByTestId('leaderboard-first-half-locked')).toBeTruthy();
  expect(screen.getAllByTestId('board-dot', HIDDEN)).toHaveLength(3 * 9);
  expect(screen.getAllByTestId('team-hatch', HIDDEN)).toHaveLength(3);

  const finished: TeamBoardModel = {
    ...live,
    variant: 'finished',
    rows: [row(3, 1), row(1, 2, { you: true }), row(4, 3, { note: 'note' })],
    holeCard: null,
    teeShotCard: {
      heading: 'heading',
      minimum: 'minimum',
      players: [
        { userId: 'a', count: 7, name: 'a', short: null, a11y: 'a' },
        { userId: 'b', count: 2, name: 'b', short: 'short', a11y: 'b' },
      ],
    },
  };
  await rerender(<TeamBoard model={finished} />);
  expect(screen.getByTestId('team-tee-shot-card')).toBeTruthy();
  expect(screen.getAllByTestId('tee-shot-count')).toHaveLength(1);
  expect(screen.getByTestId('tee-shot-count-short')).toHaveStyle({
    color: themeFor('light').colors.warningText,
  });
  expect(screen.queryAllByTestId('board-dot', HIDDEN)).toHaveLength(0);
  expect(screen.queryAllByTestId('team-avatar', HIDDEN)).toHaveLength(0);
  expect(screen.getAllByTestId('board-tie-note')).toHaveLength(1);
  expect(screen.getAllByTestId('board-leader-disc')).toHaveLength(1);
  expect(screen.queryByTestId('team-hole-card')).toBeNull();

  const onAction = jest.fn();
  const strip = { kicker: 'kicker', place: 'place', detail: 'detail' };
  await rerender(
    <TeamStrip
      strip={{ ...strip, action: { kind: 'scorecard', label: 'label' } }}
      tabular
      bottomInset={0}
      onAction={onAction}
    />,
  );
  await fireEvent.press(screen.getByTestId('board-strip-action'));
  expect(onAction).toHaveBeenCalledTimes(1);
  await rerender(<TeamStrip strip={{ ...strip, action: null }} tabular={false} bottomInset={0} onAction={onAction} />);
  expect(screen.queryByTestId('board-strip-action')).toBeNull();
});

// #3113: på en avsluttet runde åpner kortet til laget scorekortet, med pila
// ytterst. Uten `onOpenCard` er kortet ingen knapp.
describe('kortet åpner scorekortet (#3113)', () => {
  const finished: TeamBoardModel = {
    ...live,
    variant: 'finished',
    rows: [row(2, 1, { cardUserId: 'anna' }), row(1, 2, { you: true, cardUserId: 'meg' }), row(3, 3, { cardUserId: null })],
    holeCard: null,
  };

  it('uten onOpenCard er kortet ingen knapp og har ingen pil', async () => {
    await render(<TeamBoard model={finished} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByTestId('team-row-2-chevron')).toBeNull();
    expect(screen.getByTestId('team-row-2')).toHaveProp('accessibilityLabel', 'team 2');
  });

  it('med onOpenCard er hele kortet én knapp, med pila, og åpner kortet raden peker på', async () => {
    const onOpenCard = jest.fn();
    await render(<TeamBoard model={finished} onOpenCard={onOpenCard} />);
    expect(screen.getAllByRole('button').map((b) => b.props.testID)).toEqual(['team-row-2', 'team-row-1']);
    expect(screen.getByTestId('team-row-1-chevron')).toBeTruthy();
    expect(screen.getByTestId('team-row-1')).toHaveProp('accessibilityHint', 'Se kortet til team 1');
    await fireEvent.press(screen.getByTestId('team-row-1'));
    expect(onOpenCard).toHaveBeenCalledWith('meg');
    // Et lag uten noen å åpne kortet til, er ingen knapp.
    expect(screen.queryByTestId('team-row-3-chevron')).toBeNull();
  });
});

// #3044: plassen, skiva og avatarene er bokser med fast bredde; resten av raden har mer rom.
it('radene har tak på teksten på alle lagtavlene', async () => {
  const { rerender } = await render(<TeamBoard model={live} />);
  for (const variant of ['live', 'first-half', 'finished'] as const) {
    await rerender(<TeamBoard model={{ ...live, variant }} />);
    expect(textsAbove('leaderboard-table', RESULT_TEXT_CAP)).toEqual([]);
    expect(textsAbove('board-leader-disc', RESULT_BOX_TEXT_CAP)).toEqual([]);
  }
});

// #3044: med stor tekst delte spillerne bredden, så navnet og «minst 3 hver» ble kuttet.
it('utslagskortet har spillerne under hverandre med stor tekst', async () => {
  const before = Dimensions.get('window');
  const model: TeamBoardModel = {
    ...live,
    variant: 'finished',
    rows: [row(1, 1)],
    holeCard: null,
    teeShotCard: { heading: 'tittel', minimum: 'grense', players: [{ userId: 'a', count: 7, name: 'navn', short: null, a11y: 'a' }] },
  };
  const lines = () => ['grense', 'navn'].map((text) => screen.getByText(text).props.numberOfLines);
  const directions = () =>
    ['team-tee-shot-head', 'team-tee-shot-players'].map((id) => StyleSheet.flatten(screen.getByTestId(id).props.style).flexDirection);
  try {
    await act(async () => Dimensions.set({ window: { ...before, fontScale: 1 } }));
    await render(<TeamBoard model={model} />);
    expect(lines()).toEqual([1, 1]);
    expect(directions()).toEqual(['row', 'row']);
    await act(async () => Dimensions.set({ window: { ...before, fontScale: 1.35 } }));
    expect(lines()).toEqual([undefined, undefined]);
    expect(directions()).toEqual(['column', 'column']);
  } finally {
    await act(async () => Dimensions.set({ window: before }));
  }
});
