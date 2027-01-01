// Type B (#3209): hver side i oppsettet av Byttelag, og ett steg tilbake fra hver.
// Reglene for delene står i `lib/games/mixedRoundDraft.test.ts`.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import type { MixedRoundPart } from '../../../../../lib/games/mixedRound';
import { draftForTemplate } from '../../../../../lib/games/mixedRoundDraft';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import { mixedRoundBack } from './MixedRoundFlow';
import { MixedRoundGamePicker } from './MixedRoundGamePicker';
import { MixedRoundPartSheet } from './MixedRoundPartSheet';
import { MixedRoundStep } from './MixedRoundStep';
import { MixedRoundTemplates } from './MixedRoundTemplates';

const NAMES = ['Selma', 'Aksel', 'Tuva', 'Even'];
const window = { width: 375, height: 812, scale: 3 };
beforeEach(() => Dimensions.set({ window: { ...window, fontScale: 1 }, screen: { ...window, fontScale: 1 } }));

const part = (fields: object) =>
  ({ from: 1, to: 9, per: 'hole', points: 1, ...(fields as { game: string }) }) as MixedRoundPart;
const BEST_BALL = part({ game: 'best_ball', pairing: '12-34' });
const SINGLES = part({ game: 'singles', pairing: '12-34', tie: 'none' });
const ALL = part({ game: 'all', tie: 'none' });
const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled === true;

describe('«Velg oppsett»', () => {
  it('ett kort er valgt, og et trykk på et annet velger det', async () => {
    const onChoose = jest.fn();
    await render(<MixedRoundTemplates chosen="nine_nine" onChoose={onChoose} onNext={jest.fn()} />);
    const checked = screen.getAllByRole('radio').map((card) => card.props.accessibilityState.checked);
    expect(checked).toEqual([true, false, false]);
    await fireEvent.press(screen.getByTestId('mixed-template-three_by_six'));
    expect(onChoose).toHaveBeenCalledWith('three_by_six');
    expect(disabled('mixed-next')).toBe(false);
  });
});

describe('«Oppsettet for runden»', () => {
  const step = (draft: Parameters<typeof MixedRoundStep>[0]['draft'], over: object = {}) => (
    <MixedRoundStep
      draft={draft}
      names={NAMES}
      onParts={jest.fn()}
      onPart={jest.fn()}
      onEmpty={jest.fn()}
      onNext={jest.fn()}
      {...over}
    />
  );

  it('9 + 9 er tom: to felt, grå «Neste» og ingen «Bland lagene»', async () => {
    const onEmpty = jest.fn();
    await render(step(draftForTemplate('nine_nine'), { onEmpty }));
    expect(screen.getByLabelText('Hull 1–9. Velg spill')).toBeTruthy();
    expect(screen.getByLabelText('Hull 10–18. Velg spill')).toBeTruthy();
    expect(disabled('mixed-next')).toBe(true);
    expect(screen.getByTestId('mixed-missing')).toHaveTextContent(/Begge delene/);
    expect(screen.queryByTestId('mixed-shuffle')).toBeNull();
    expect(screen.queryByTestId('mixed-notes')).toBeNull();
    await fireEvent.press(screen.getByTestId('mixed-empty-10'));
    expect(onEmpty).toHaveBeenCalledWith({ from: 10, to: 18 });
  });

  it('halvferdig: delen og det tomme feltet, og «Bland lagene» når noen er på lag', async () => {
    const draft = { ...draftForTemplate('nine_nine'), parts: [{ ...BEST_BALL, to: 4 }] };
    await render(step(draft));
    expect(screen.getByTestId('mixed-part-1')).toBeTruthy();
    expect(screen.getByTestId('mixed-empty-5')).toBeTruthy();
    expect(screen.getByTestId('mixed-empty-10')).toBeTruthy();
    expect(screen.getByTestId('mixed-shuffle')).toBeTruthy();
    expect(screen.getByTestId('mixed-setup-name')).toHaveTextContent('Eget oppsett');
    expect(screen.getByTestId('mixed-missing')).toHaveTextContent(/Alle 18 hull/);
  });

  it('ferdig: hver blokk sier hull, spill, hvem og poeng, og «Bland lagene» leses opp', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const onParts = jest.fn();
    const ready = draftForTemplate('six_six_six');
    const parts = [...ready.parts.slice(0, 2), part({ ...ALL, from: 13, to: 18, per: 'part', points: 3 })];
    await render(step({ ...ready, parts }, { onParts }));
    expect(screen.getByLabelText('Hull 1–6. Best ball. Selma og Aksel mot Tuva og Even')).toBeTruthy();
    expect(screen.getByLabelText('Hull 13–18. Alle mot alle. Laveste netto tar hullet. 3 poeng samlet')).toBeTruthy();
    expect(disabled('mixed-next')).toBe(false);
    expect(screen.getByTestId('mixed-notes')).toHaveTextContent(new RegExp(START_HOLE_NOTE));
    await fireEvent.press(screen.getByTestId('mixed-shuffle'));
    expect(onParts.mock.calls[0][0].map((p: { pairing?: string }) => p.pairing)).toEqual(['13-24', '14-23', undefined]);
    expect(announce).toHaveBeenCalledTimes(1);
    announce.mockRestore();
  });

  it('stor tekst setter hullene over blokka', async () => {
    const directionOf = () => {
      const row = screen.getByTestId('mixed-part-1').parent!.parent!;
      return StyleSheet.flatten(row.props.style).flexDirection;
    };
    const ready = draftForTemplate('six_six_six');
    const { unmount } = await render(step(ready));
    expect(directionOf()).toBe('row');
    await unmount();
    Dimensions.set({ window: { ...window, fontScale: 2 }, screen: { ...window, fontScale: 2 } });
    await render(step(ready));
    expect(directionOf()).toBe('column');
  });
});

describe('«Hva spiller dere?»', () => {
  it('tre spill, og trykket velger', async () => {
    const onPick = jest.fn();
    await render(<MixedRoundGamePicker stretch={{ from: 12, to: 12 }} scoring="gross" onPick={onPick} />);
    expect(screen.getByTestId('round-title')).toHaveTextContent('Hull 12');
    expect(screen.getByTestId('mixed-game-all')).toHaveTextContent(/Laveste score tar hullet/);
    await fireEvent.press(screen.getByTestId('mixed-game-singles'));
    expect(onPick).toHaveBeenCalledWith('singles');
  });
});

describe('arket', () => {
  const sheet = (p: MixedRoundPart, onChange = jest.fn()) => (
    <MixedRoundPartSheet part={p} names={NAMES} scoring="net" onChange={onChange} onGame={jest.fn()} onSave={jest.fn()} />
  );
  const choices = () => screen.getAllByRole('radio').map((row) => row.props.testID.replace('mixed-', ''));
  const PAIRS = ['pairing-12-34', 'pairing-13-24', 'pairing-14-23'];
  const PER = ['per-hole', 'per-part'];
  const TIES = ['tie-none', 'tie-half'];

  it.each<[string, MixedRoundPart, string[]]>([
    ['best ball', BEST_BALL, [...PAIRS, ...PER]],
    ['best ball, samlet', part({ ...BEST_BALL, per: 'part' }), [...PAIRS, ...PER]],
    ['best ball, ett hull', part({ ...BEST_BALL, to: 1 }), PAIRS],
    ['singler', SINGLES, [...PAIRS, ...PER, ...TIES]],
    ['singler, ett hull', part({ ...SINGLES, to: 1 }), [...PAIRS, ...TIES]],
    ['alle mot alle', ALL, [...PER, ...TIES, 'tie-carry']],
    ['alle mot alle, samlet', part({ ...ALL, per: 'part' }), [...PER, ...TIES]],
    ['alle mot alle, ett hull', part({ ...ALL, to: 1 }), TIES],
  ])('%s viser bare valgene som gjelder', async (_name, p, expected) => {
    await render(sheet(p));
    expect(choices()).toEqual(expected);
    expect(screen.queryByText(/Er det likt til slutt/) !== null).toBe(p.game === 'best_ball' && p.per === 'part');
  });

  it('halve poengsummen følger poengene, og stegvelgeren går fra 1 til 5', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(sheet(part({ ...ALL, points: 3 }), onChange));
    expect(screen.getByTestId('mixed-tie-half')).toHaveTextContent(/1,5 poeng/);
    await fireEvent.press(screen.getByTestId('mixed-points-plus'));
    expect(onChange).toHaveBeenCalledWith({ points: 4 });
    await rerender(sheet(part({ ...ALL, points: 5 })));
    expect(disabled('mixed-points-plus')).toBe(true);
    await rerender(sheet(ALL));
    expect(disabled('mixed-points-minus')).toBe(true);
  });

  it('et valg melder bare det som ble valgt', async () => {
    const onChange = jest.fn();
    await render(sheet(SINGLES, onChange));
    await fireEvent.press(screen.getByTestId('mixed-pairing-14-23'));
    await fireEvent.press(screen.getByTestId('mixed-per-part'));
    await fireEvent.press(screen.getByTestId('mixed-tie-half'));
    expect(onChange.mock.calls).toEqual([[{ pairing: '14-23' }], [{ per: 'part' }], [{ tie: 'half' }]]);
  });
});

describe('ett steg tilbake', () => {
  const stretch = { from: 1, to: 9 };
  const fresh = { part: BEST_BALL, saved: null };
  const same = { part: BEST_BALL, saved: BEST_BALL };
  const changed = { part: part({ ...BEST_BALL, points: 2 }), saved: BEST_BALL };
  it.each<[string, Parameters<typeof mixedRoundBack>[0], ReturnType<typeof mixedRoundBack>]>([
    ['«Velg oppsett» går til spillerlista', { at: 'templates' }, null],
    ['oppsettet går til kortene', { at: 'setup' }, { at: 'templates' }],
    ['spillene fra et tomt felt', { at: 'game', stretch, edit: null }, { at: 'setup' }],
    ['spillene fra arket beholder delen', { at: 'game', stretch, edit: changed }, { at: 'part', edit: changed }],
    ['en ny del går til spillene uten spørsmål', { at: 'part', edit: fresh }, { at: 'game', stretch, edit: null }],
    ['en urørt del går til oppsettet', { at: 'part', edit: same }, { at: 'setup' }],
    ['en endret del spør først', { at: 'part', edit: changed }, { at: 'part', edit: changed, asking: true }],
  ])('%s', (_name, page, back) => {
    expect(mixedRoundBack(page)).toEqual(back);
  });
});
