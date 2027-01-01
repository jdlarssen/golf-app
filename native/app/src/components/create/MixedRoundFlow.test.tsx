// Type B (#3209): hver side i oppsettet av Byttelag, og ett steg tilbake fra hver.
// Reglene for delene står i `lib/games/mixedRoundDraft.test.ts`.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import type { MixedRoundPart } from '../../../../../lib/games/mixedRound';
import { draftForTemplate } from '../../../../../lib/games/mixedRoundDraft';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import { mixedRoundBack } from './MixedRoundFlow';
import { MixedRoundGamePicker } from './MixedRoundGamePicker';
import { MixedRoundHolesPage } from './MixedRoundHolesPage';
import { MixedRoundPartSheet } from './MixedRoundPartSheet';
import { MixedRoundRules } from './MixedRoundRules';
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
  it('kortene har hver sin tittel, og det fjerde heter «Bygg din egen»', async () => {
    await render(<MixedRoundTemplates chosen="nine_nine" onChoose={jest.fn()} onNext={jest.fn()} />);
    const titles = ['9 + 9', '6 + 6 + 6', '3 + 3 + 3 + 3 + 3 + 3', 'Bygg din egen'];
    screen.getAllByRole('radio').forEach((card, i) => {
      expect(within(card).getByText(titles[i]!)).toBeTruthy();
    });
  });

  it('ett kort er valgt, og et trykk på et annet velger det', async () => {
    const onChoose = jest.fn();
    await render(<MixedRoundTemplates chosen="nine_nine" onChoose={onChoose} onNext={jest.fn()} />);
    const checked = screen.getAllByRole('radio').map((card) => card.props.accessibilityState.checked);
    expect(checked).toEqual([true, false, false, false]);
    await fireEvent.press(screen.getByTestId('mixed-template-three_by_six'));
    expect(onChoose).toHaveBeenCalledWith('three_by_six');
    expect(disabled('mixed-next')).toBe(false);
  });

  // «16–18» er 31,5 bred i 12 punkter. Rammen og luften i ruta tar 7.
  it.each([320, 360, 375])('tallene i stripa er like store med den største skriften, og alle får plass: %i', async (width) => {
    const large = { ...window, width, fontScale: 3.1 };
    Dimensions.set({ window: large, screen: large });
    await render(<MixedRoundTemplates chosen="nine_nine" onChoose={jest.fn()} onNext={jest.fn()} />);
    const card = within(screen.getByTestId('mixed-template-three_by_six'));
    const caps = ['1–3', '4–6', '7–9', '10–12', '13–15', '16–18'].map(
      (holes) => card.getByText(holes, { includeHiddenElements: true }).props.maxFontSizeMultiplier,
    );
    expect(new Set(caps).size).toBe(1);
    const room = (width - 32 - 26 - 5 * 2) / 6 - 7;
    expect(31.5 * caps[0]).toBeLessThanOrEqual(room);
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

  it.each<[string, MixedRoundPart[], string]>([
    ['tomt', [], 'Del opp de 18 hullene som dere vil.'],
    ['én del', [part({ ...BEST_BALL, to: 4 })], 'Hull 1–4 er satt opp. 14 hull igjen.'],
    [
      'to strekk, og naboer er ett',
      [part({ ...BEST_BALL, to: 2 }), part({ ...ALL, from: 3, to: 4 }), part({ ...ALL, from: 10, to: 12 })],
      'Hull 1–4 og 10–12 er satt opp. 11 hull igjen.',
    ],
    ['ferdig', [BEST_BALL, part({ ...ALL, from: 10, to: 18 })], '9 + 9'],
  ])('«Bygg din egen», %s: linja sier hva som er satt opp', async (_name, parts, line) => {
    await render(step({ ...draftForTemplate('own'), parts }));
    expect(screen.getByTestId('mixed-setup-name')).toHaveTextContent(line);
    expect(disabled('mixed-next')).toBe(line !== '9 + 9');
  });

  it('«Bygg din egen» er ett tomt felt med «Legg til del»', async () => {
    await render(step(draftForTemplate('own')));
    expect(screen.getByLabelText('Hull 1–18. Legg til del')).toBeTruthy();
    expect(screen.getByTestId('mixed-missing')).toHaveTextContent(/Alle 18 hull/);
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

describe('«Velg hull»', () => {
  const holes = (mark: Parameters<typeof MixedRoundHolesPage>[0]['mark'], onMark = jest.fn()) => (
    <MixedRoundHolesPage mark={mark} onMark={onMark} onNext={jest.fn()} />
  );

  it('18 ruter i rader på seks, og «Neste» er grå til et hull er valgt', async () => {
    const { rerender } = await render(holes(null));
    expect(screen.getAllByLabelText(/^Hull \d+$/)).toHaveLength(18);
    expect(screen.getByTestId('mixed-holes').children).toHaveLength(3);
    expect(disabled('mixed-next')).toBe(true);
    await rerender(holes({ from: 4, to: 4, open: true }));
    expect(disabled('mixed-next')).toBe(false);
  });

  it('rutene sier om de er valgt, og strekket leses opp når det endres', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const onMark = jest.fn();
    await render(holes({ from: 4, to: 4, open: true }, onMark));
    const chosen = () => screen.getAllByLabelText(/^Hull \d+$/).filter((h) => h.props.accessibilityState.selected);
    expect(chosen().map((h) => h.props.accessibilityLabel)).toEqual(['Hull 4']);
    await fireEvent.press(screen.getByTestId('mixed-hole-2'));
    expect(onMark).toHaveBeenCalledWith({ from: 2, to: 4, open: false });
    expect(announce).toHaveBeenCalledWith('Hull 2–4');
    announce.mockRestore();
  });

  it.each([
    [320, 4],
    [375, 8],
  ])('på %s bredde er mellomrommet %s', async (width, gap) => {
    Dimensions.set({ window: { ...window, width, fontScale: 1 }, screen: { ...window, width, fontScale: 1 } });
    await render(holes(null));
    const row = screen.getByTestId('mixed-hole-1').parent!;
    expect(StyleSheet.flatten(row.props.style).gap).toBe(gap);
  });
});

describe('reglene på «Klar?»', () => {
  const RULES = draftForTemplate('nine_nine');

  it('netto viser andelene, og de går fra 0 til 100 i steg på 5', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(<MixedRoundRules rules={RULES} onChange={onChange} />);
    expect(screen.getByTestId('mixed-share-best-ball')).toHaveTextContent('90 %');
    expect(screen.getByTestId('mixed-share-own')).toHaveTextContent('100 %');
    expect(disabled('mixed-share-own-plus')).toBe(true);
    await fireEvent.press(screen.getByTestId('mixed-share-best-ball-minus'));
    expect(onChange).toHaveBeenCalledWith({ allowance: { best_ball: 85, own: 100 } });
    await rerender(<MixedRoundRules rules={{ ...RULES, allowance: { best_ball: 0, own: 100 } }} onChange={onChange} />);
    expect(disabled('mixed-share-best-ball-minus')).toBe(true);
  });

  it('brutto skjuler andelene uten å endre dem', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(<MixedRoundRules rules={RULES} onChange={onChange} />);
    await fireEvent.press(screen.getByTestId('mixed-scoring-gross'));
    expect(onChange).toHaveBeenCalledWith({ scoring: 'gross' });
    await rerender(<MixedRoundRules rules={{ ...RULES, scoring: 'gross' }} onChange={onChange} />);
    expect(screen.queryByTestId('mixed-share-own')).toBeNull();
  });

  it('når noen trekker seg, spiller dere videre til noe annet er valgt', async () => {
    const onChange = jest.fn();
    await render(<MixedRoundRules rules={RULES} onChange={onChange} />);
    expect(screen.getAllByRole('radio').map((row) => row.props.accessibilityState.checked)).toEqual([true, false]);
    expect(screen.getByTestId('mixed-withdrawal-stop')).toHaveTextContent(
      /Hullene etter det siste hullet spilleren har score på, gir ingen poeng til noen\. Poengene før det står\./,
    );
    await fireEvent.press(screen.getByTestId('mixed-withdrawal-stop'));
    expect(onChange).toHaveBeenCalledWith({ withdrawal: 'stop' });
  });

  it('stor tekst setter andelene under hverandre', async () => {
    Dimensions.set({ window: { ...window, fontScale: 2 }, screen: { ...window, fontScale: 2 } });
    await render(<MixedRoundRules rules={RULES} onChange={jest.fn()} />);
    expect(StyleSheet.flatten(screen.getByTestId('mixed-shares').props.style).flexDirection).toBe('column');
  });
});

describe('arket', () => {
  const sheet = (p: MixedRoundPart, onChange = jest.fn()) => (
    <MixedRoundPartSheet part={p} names={NAMES} scoring="net" onChange={onChange} onGame={jest.fn()} onHoles={jest.fn()} onSave={jest.fn()} />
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

  it('raden «Hull» sier hvilke hull delen har', async () => {
    await render(sheet(SINGLES));
    expect(screen.getByLabelText('Hull: 1–9')).toBeTruthy();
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
  const mark = { from: 2, to: 5 };
  it('i «Bygg din egen» går spillene fra et tomt felt til hullene', () => {
    expect(mixedRoundBack({ at: 'game', stretch, edit: null }, 'own')).toEqual({ at: 'holes', mark: stretch, edit: null });
  });
  it.each<[string, Parameters<typeof mixedRoundBack>[0], ReturnType<typeof mixedRoundBack>]>([
    ['hullene fra et tomt felt går til oppsettet', { at: 'holes', mark, edit: null }, { at: 'setup' }],
    ['hullene fra arket forkaster markeringen', { at: 'holes', mark, edit: same }, { at: 'part', edit: same }],
    ['«Velg oppsett» går til spillerlista', { at: 'templates' }, null],
    ['oppsettet går til kortene', { at: 'setup' }, { at: 'templates' }],
    ['spillene fra et tomt felt', { at: 'game', stretch, edit: null }, { at: 'setup' }],
    ['spillene fra arket beholder delen', { at: 'game', stretch, edit: changed }, { at: 'part', edit: changed }],
    ['en ny del går til spillene uten spørsmål', { at: 'part', edit: fresh }, { at: 'game', stretch, edit: null }],
    ['en urørt del går til oppsettet', { at: 'part', edit: same }, { at: 'setup' }],
    ['en endret del spør først', { at: 'part', edit: changed }, { at: 'part', edit: changed, asking: true }],
  ])('%s', (_name, page, back) => {
    expect(mixedRoundBack(page, 'nine_nine')).toEqual(back);
  });
});
