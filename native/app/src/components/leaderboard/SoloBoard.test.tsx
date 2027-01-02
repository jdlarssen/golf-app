// #2579 (Type C): tavla tegner modellen den får. Tallene og tekstene er låst i
// `lib/soloBoard.test.ts`; her gjelder det formen: rader i modellens
// rekkefølge, gullskiva bare på lederen, prikkene og tegnforklaringen live,
// likt-linja og ingen hull-kolonne ferdig, «Vis alle» over seks rader, og
// stripas knapp.
import { Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { SoloBoardModel, SoloBoardRow } from '../../lib/soloBoard';
import { BOARD_APP_TEXT } from '../../lib/boardCopy';
import { BoardStrip, SoloBoard } from './SoloBoard';
import { textsAbove } from '../../test/textCaps';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';

let mockScheme: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

const row = (userId: string, rank: number, extra: Partial<SoloBoardRow> = {}): SoloBoardRow => ({
  userId,
  name: userId,
  shortName: userId,
  place: String(rank),
  leader: rank === 1,
  you: false,
  holesPlayed: 7,
  total: String(30 - rank),
  movement: 0,
  recent: ['under', 'par', 'over1', 'over2', 'par'],
  note: null,
  a11y: userId,
  ...extra,
});

const live: SoloBoardModel = {
  variant: 'live',
  pill: { text: 'pill', live: true },
  totalHeading: 'total',
  showHoles: true,
  rows: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) =>
    row(id, i + 1, id === 'g' ? { you: true, movement: 2 } : {}),
  ),
  viewerId: 'g',
  strip: null,
};

it('tegner live og ferdig tavle i modellens form, og stripas knapp virker', async () => {
  const { rerender } = await render(<SoloBoard model={live} />);

  // Sammenfoldet: de fem første, et hopp og din rad.
  expect(screen.getAllByTestId(/^board-row-[a-z]$/).map((r) => r.props.testID)).toEqual([
    'board-row-a',
    'board-row-b',
    'board-row-c',
    'board-row-d',
    'board-row-e',
    'board-row-g',
  ]);
  expect(screen.getByTestId('board-gap')).toBeTruthy();
  expect(screen.getAllByTestId('board-leader-disc')).toHaveLength(1);
  expect(screen.getAllByTestId('board-dot')).toHaveLength(6 * 5);
  expect(screen.getByTestId('board-legend')).toBeTruthy();
  expect(screen.getByTestId('board-row-g-holes')).toBeTruthy();
  // Skjermleseren får radens linje fra modellen, ikke skiltene hver for seg.
  expect(screen.getByTestId('board-row-g')).toHaveProp('accessibilityLabel', 'g');

  await fireEvent.press(screen.getByTestId('board-toggle'));
  expect(screen.getAllByTestId(/^board-row-[a-z]$/)).toHaveLength(8);
  expect(screen.queryByTestId('board-gap')).toBeNull();

  const finished: SoloBoardModel = {
    ...live,
    variant: 'finished',
    showHoles: false,
    rows: [row('a', 1), row('b', 2), row('c', 3, { you: true, note: 'note' })].map((r) => ({
      ...r,
      movement: null,
      recent: [],
    })),
    viewerId: 'c',
  };
  await rerender(<SoloBoard model={finished} />);
  expect(screen.queryByTestId('board-legend')).toBeNull();
  expect(screen.queryAllByTestId('board-dot')).toHaveLength(0);
  expect(screen.queryByTestId('board-toggle')).toBeNull();
  expect(screen.queryByTestId('board-row-a-holes')).toBeNull();
  expect(screen.getAllByTestId('board-tie-note')).toHaveLength(1);
  expect(screen.getAllByTestId('board-leader-disc')).toHaveLength(1);

  const onAction = jest.fn();
  await rerender(
    <BoardStrip
      strip={{ kicker: 'k', text: 't', action: { kind: 'scorecard', label: 'l' } }}
      finished
      bottom={20}
      onAction={onAction}
    />,
  );
  await fireEvent.press(screen.getByTestId('board-strip-action'));
  expect(onAction).toHaveBeenCalledTimes(1);
});

// #3113: på en avsluttet runde åpner raden kortet til spilleren, med pila
// ytterst. Uten `onOpenCard` (live, eller en som ikke spilte) er raden ingen
// knapp. Reaksjonene (#2754) er tatt ut av appen.
describe('raden åpner kortet (#3113)', () => {
  const finished: SoloBoardModel = {
    ...live,
    variant: 'finished',
    showHoles: false,
    rows: ['a', 'b'].map((id, i) => row(id, i + 1, { movement: null, recent: [], shortName: `${id}-kort` })),
  };

  it('uten onOpenCard er raden ingen knapp og har ingen pil', async () => {
    await render(<SoloBoard model={finished} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByTestId('board-row-a-chevron')).toBeNull();
    // Raden er ett element for skjermleseren, med modellens linje.
    expect(screen.getByTestId('board-row-a')).toHaveProp('accessible', true);
    expect(screen.getByTestId('board-row-a')).toHaveProp('accessibilityLabel', 'a');
  });

  it('med onOpenCard er hele raden én knapp, med pila og fornavnet i hintet', async () => {
    const onOpenCard = jest.fn();
    await render(<SoloBoard model={finished} onOpenCard={onOpenCard} />);
    expect(screen.getAllByRole('button').map((b) => b.props.testID)).toEqual(['board-row-a', 'board-row-b']);
    expect(screen.getByTestId('board-row-b-chevron')).toBeTruthy();
    expect(screen.getByTestId('board-row-b')).toHaveProp('accessibilityLabel', 'b');
    expect(screen.getByTestId('board-row-b')).toHaveProp('accessibilityHint', 'Se kortet til b-kort');
    await fireEvent.press(screen.getByTestId('board-row-b'));
    expect(onOpenCard).toHaveBeenCalledWith('b');
  });

  it('tavla har ingen reaksjoner: ingen skilt, ingen hjelpelinje', async () => {
    await render(<SoloBoard model={live} onOpenCard={jest.fn()} />);
    expect(screen.queryByTestId(/^reaction-plate-/, { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('reaction-hint')).toBeNull();
  });
});

// #2756, #3044: «Plass» i en kolonne på 44 deles over 1,42, og «104» i 58 over 1,35.
it('kolonnetitlene og tallene har tak på begge tavlene', async () => {
  const withNote = { ...live, rows: [row('a', 1), row('b', 2, { you: true, note: 'note' })] };
  const { rerender } = await render(<SoloBoard model={live} />);
  for (const model of [live, { ...withNote, variant: 'finished' as const }]) {
    await rerender(<SoloBoard model={model} />);
    // Bare «…» mellom radene følger telefonen.
    expect(textsAbove('solo-board', RESULT_TEXT_CAP).filter((text) => text !== '"…"' && !text.includes('Vis'))).toEqual([]);
    for (const title of ['Plass', 'total']) {
      expect(screen.getByText(title, { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_BOX_TEXT_CAP);
    }
    expect(textsAbove('board-row-a-total', RESULT_BOX_TEXT_CAP)).toEqual([]);
    expect(textsAbove('board-row-a-place', RESULT_BOX_TEXT_CAP)).toEqual([]);
  }
});

// #2931: den levende tavla har samme tynne kant som den ferdige om natta, ellers
// glir flaten (`#14201A`) inn i skjermen bak. I lys står den uten kant, som
// `Tavle-forslag`: kanten flytter innholdet 1 pt inn.
describe('kanten rundt tavla (#2931)', () => {
  const finished: SoloBoardModel = {
    ...live,
    variant: 'finished',
    showHoles: false,
    rows: [row('a', 1), row('b', 2)].map((r) => ({ ...r, movement: null, recent: [] })),
    viewerId: 'a',
  };
  const slab = () => StyleSheet.flatten(screen.getByTestId('leaderboard-table').props.style);

  afterEach(() => {
    mockScheme = 'light';
  });

  it('live tavle har ingen kant i lys', async () => {
    mockScheme = 'light';
    await render(<SoloBoard model={live} />);
    expect(slab().borderWidth).toBeUndefined();
  });

  it('live tavle har kanten fra den ferdige tavla om natta', async () => {
    mockScheme = 'dark';
    await render(<SoloBoard model={live} />);
    expect(slab()).toMatchObject({ borderWidth: 1, borderColor: '#2F3F34' });
  });

  it('ferdig tavle har kanten i begge draktene', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      mockScheme = scheme;
      const { unmount } = await render(<SoloBoard model={finished} />);
      expect(slab().borderWidth).toBe(1);
      await unmount();
    }
    mockScheme = 'dark';
    await render(<SoloBoard model={finished} />);
    expect(slab().borderColor).toBe('#2F3F34');
  });
});

// #3044: med stor tekst sto det «K7 Testpe…» på tavla. «Vinner» går under navnet, ellers
// har navnet bare rundt fem tegn på hver linje. Med vanlig tekst sto det «Kar…» på 320.
it.each(['live', 'finished'] as const)('navnet på tavla (%s) kuttes aldri', async (variant) => {
  const before = Dimensions.get('window');
  const model: SoloBoardModel = { ...live, variant, rows: [row('leder', 1), row('andre', 2, { you: true })], viewerId: 'andre' };
  const lines = () => ['leder', 'andre'].map((name) => screen.getByText(name, { exact: false }).props.numberOfLines);
  const cell = () => StyleSheet.flatten(screen.getByTestId('board-row-leder-name').props.style);
  try {
    await act(async () => Dimensions.set({ window: { ...before, fontScale: 1 } }));
    await render(<SoloBoard model={model} />);
    expect(lines()).toEqual([undefined, undefined]);
    // «Vinner» og pila går ned først når navnet trenger linja. `alignContent`: ellers står
    // en rad på én linje øverst i skiltet.
    if (variant === 'finished') expect(cell()).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center' });
    else expect(screen.getAllByTestId('board-name-line')[0]).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });
    await act(async () => Dimensions.set({ window: { ...before, fontScale: 1.35 } }));
    expect(lines()).toEqual([undefined, undefined]);
    if (variant === 'finished') expect([cell().flexDirection, cell().flexWrap]).toEqual([undefined, undefined]);
  } finally {
    await act(async () => Dimensions.set({ window: before }));
  }
});

/** Testmiljøet har fontScale 2; her er skriften vanlig. */
async function withPlainText(run: () => Promise<void>) {
  const before = Dimensions.get('window');
  await act(async () => Dimensions.set({ window: { ...before, fontScale: 1 } }));
  try {
    await run();
  } finally {
    await act(async () => Dimensions.set({ window: before }));
  }
}

it('vinneren er deg: navnet, «Du» og «Vinner» brytes hver for seg', () =>
  withPlainText(async () => {
    await render(<SoloBoard model={{ ...live, variant: 'finished', rows: [row('leder', 1, { you: true })], viewerId: 'leder' }} />);
    const cell = screen.getByTestId('board-row-leder-name');
    expect(cell.children.map((child) => (typeof child === 'string' ? child : child.children.join('')))).toEqual(['leder', 'Du', BOARD_APP_TEXT.winner]);
  }));

// #3044: «Du» og pila tok så mye av linja at «Nordmann» ble delt.
it.each([
  ['live', 'andre'],
  ['finished', 'andre'],
  ['finished', 'leder'],
] as const)('«Du» og pila står ikke ved siden av navnet med stor tekst (%s, %s)', async (variant, me) => {
  const before = Dimensions.get('window');
  const rows = [row('leder', 1, { movement: 1 }), row('andre', 2, { movement: 2 })].map((r) => ({ ...r, you: r.userId === me }));
  const arrows = () => screen.queryAllByTestId('board-dots-line').map((line) => within(line).queryAllByTestId('board-movement').length);
  try {
    await act(async () => Dimensions.set({ window: { ...before, fontScale: 1 } }));
    await render(<SoloBoard model={{ ...live, variant, rows, viewerId: me }} />);
    expect(screen.queryByTestId('board-you-below')).toBeNull();
    if (variant === 'live') {
      expect(arrows()).toEqual([0, 0]);
      expect(screen.getAllByTestId('board-dots-line')[0]).toHaveStyle({ height: 13 });
    }
    await act(async () => Dimensions.set({ window: { ...before, fontScale: 1.35 } }));
    expect(screen.getAllByText('Du')).toHaveLength(1);
    expect(within(screen.getByTestId(`board-row-${me}-name`)).getByTestId('board-you-below')).toBeTruthy();
    if (variant === 'live') {
      expect(arrows()).toEqual([1, 1]);
      expect(screen.getAllByTestId('board-movement')).toHaveLength(2);
      // Pila er høyere enn prikkene, så linja må få vokse.
      expect(screen.getAllByTestId('board-dots-line')[0]).toHaveStyle({ height: 'auto', minHeight: 13 });
    }
  } finally {
    await act(async () => Dimensions.set({ window: before }));
  }
});

// #3044: ved siden av «Lever scorekort» sto det «2. plass · 23 poeng…» på 375.
it('stripas linje kuttes aldri', () =>
  withPlainText(async () => {
    await render(<BoardStrip strip={{ kicker: 'k', text: 'linja', action: null }} finished bottom={0} onAction={() => {}} />);
    expect(screen.getByText('linja').props.numberOfLines).toBeUndefined();
  }));
