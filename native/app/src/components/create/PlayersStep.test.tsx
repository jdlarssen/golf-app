// native/app/src/components/create/PlayersStep.test.tsx
// Type B (#3097 PR 5): spillersteget som nettets velger — kortene i nettets
// rekkefølge (du først, så sist spilt først), «Vis alle», taket, og «Tee per
// spiller» med kategoritegnet og arket (tillegg 3, kriterium 20).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import type { RosterCandidate, TeeOption } from '../../data/createGame';
import { PALETTES } from '../../theme';
import type { TeeBoxRatings } from '../../../../../lib/games/teeRating';
import { teamLayoutFor } from '../../lib/rosterLimits';
import type { DraftPlayer } from '../../lib/wizardPayload';
import { EMPTY_TYPED_EMAIL } from '../../test/typedEmailStub';
import { EMPTY_TYPED_GUEST } from '../../test/typedGuestStub';
import { PlayersStep } from './PlayersStep';

jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useIsFocused: () => true }));
jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

function candidate(id: string, name = `Spiller ${id}`): RosterCandidate {
  return { id, name, nickname: null, hcpIndex: 18, gender: null, level: null, pending: false };
}
const me: DraftPlayer = { userId: 'me', teeGender: 'M', teamNumber: null };
const RATINGS: TeeBoxRatings = {
  slope_mens: 125,
  course_rating_mens: 70.1,
  par_total_mens: 72,
  slope_ladies: 112,
  course_rating_ladies: 64.6,
  par_total_ladies: 72,
  slope_juniors: null,
  course_rating_juniors: null,
  par_total_juniors: null,
};

// #3105: rundens tee er gul; rød har egne tall (Kari 23,6: 16 fra rød, 24 fra gul).
const GUL: TeeOption = { id: 'gul', name: 'Gul', color: 'yellow', hasMens: true, hasLadies: true, hasJuniors: false, ratings: RATINGS };
const ROD: TeeOption = {
  id: 'rod',
  name: 'Rød',
  color: 'red',
  hasMens: true,
  hasLadies: false,
  hasJuniors: false,
  ratings: { ...RATINGS, slope_mens: 112, course_rating_mens: 64.6, slope_ladies: null, course_rating_ladies: null, par_total_ladies: null },
};

async function renderStep({
  players = [me],
  candidates = [] as RosterCandidate[],
  mode = 'stableford' as const,
  lastPlayed = new Map<string, string | null>(),
  teePerPlayer = true,
  onToggle = jest.fn(),
  onTee = jest.fn(),
  onTeeBox = jest.fn(),
  tees = [] as TeeOption[],
  teeAvailability = { M: true, D: true, J: false },
  guests = [],
  typedGuest = EMPTY_TYPED_GUEST,
  typedEmail = EMPTY_TYPED_EMAIL,
}: Partial<{
  players: DraftPlayer[];
  candidates: RosterCandidate[];
  mode: 'stableford' | 'best_ball' | 'singles_matchplay' | 'mixed_round';
  typedEmail: typeof EMPTY_TYPED_EMAIL;
  lastPlayed: Map<string, string | null>;
  teePerPlayer: boolean;
  onToggle: jest.Mock;
  onTee: jest.Mock;
  onTeeBox: jest.Mock;
  tees: TeeOption[];
  teeAvailability: { M: boolean; D: boolean; J: boolean };
  guests: RosterCandidate[];
  typedGuest: typeof EMPTY_TYPED_GUEST;
}> = {}) {
  await render(
    <PlayersStep
      candidates={candidates}
      failed={false}
      meId="me"
      self={{ name: 'Kari Nordmann', nickname: null, hcpIndex: 23.6 }}
      selfPending={false}
      mode={mode}
      players={players}
      teamLayout={teamLayoutFor(mode, false)}
      teeAvailability={teeAvailability}
      teeRatings={RATINGS}
      tees={tees}
      roundTee={tees.length > 0 ? GUL : null}
      onTeeBox={onTeeBox}
      teePerPlayer={teePerPlayer}
      lastPlayed={lastPlayed}
      onToggle={onToggle}
      onTee={onTee}
      onRetry={jest.fn()}
      guests={guests}
      inviteEmails={[]}
      onAddGuest={jest.fn()}
      typedEmail={typedEmail}
      typedGuest={typedGuest}
      onRemoveEmail={jest.fn()}
    />,
  );
  return { onToggle, onTee, onTeeBox };
}

const cardOrder = () =>
  within(screen.getByTestId('create-player-grid'))
    .getAllByTestId(/^create-player-[^-]+$/)
    .map((el) => String(el.props.testID).replace('create-player-', ''));

// #3209: Byttelag tar ikke e-post. En halv adresse fra et annet format står ikke i veien for en gjest.
describe('en halvskrevet adresse', () => {
  const half = { ...EMPTY_TYPED_EMAIL, value: 'ola@', settle: () => false };

  it('i Byttelag: feltet vises ikke, og «+ Gjest» åpner', async () => {
    await renderStep({ mode: 'mixed_round', typedEmail: half });
    expect(screen.queryByTestId('create-email-form')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    expect(screen.getByTestId('create-guest-form')).toBeTruthy();
  });

  it('i andre formater: feltet står åpent til adressen er rettet', async () => {
    await renderStep({ typedEmail: half });
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    expect(screen.getByTestId('create-email-form')).toBeTruthy();
    expect(screen.queryByTestId('create-guest-form')).toBeNull();
  });
});

describe('kortene', () => {
  // Testmiljøet har skrift 2; kortene her gjelder vanlig skrift når ikke noe annet er sagt.
  const before = Dimensions.get('window');
  const setFontScale = (fontScale: number) => Dimensions.set({ window: { ...before, fontScale } });
  beforeEach(() => setFontScale(1));
  afterEach(() => act(async () => Dimensions.set({ window: before })));

  // #3044: side om side gikk «E-post» ut av knappen.
  it.each([
    ['vanlig', 1, false],
    ['1,2', 1.2, false],
    ['stor', 1.3, true],
    ['største', 3.1, true],
  ] as const)('med %s skrift: «+ Gjest» og «E-post»', async (_name, fontScale, stacked) => {
    setFontScale(fontScale);
    await renderStep({});
    expect(StyleSheet.flatten(screen.getByTestId('create-add-row').props.style).flexDirection).toBe(stacked ? 'column' : 'row');
    for (const id of ['create-guest-card', 'create-email-card']) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style).flex).toBe(stacked ? undefined : 1);
    }
  });

  it('du først, så sist spilt først, så resten etter navn', async () => {
    await renderStep({
      candidates: [candidate('a', 'Åse'), candidate('b', 'Bjørn'), candidate('c', 'Carl')],
      lastPlayed: new Map([['c', '2026-11-01T10:00:00Z'], ['a', '2026-12-01T10:00:00Z']]),
    });
    expect(cardOrder()).toEqual(['me', 'a', 'c', 'b']);
    expect(screen.getByTestId('create-players-kicker')).toHaveTextContent('Vennene dine · sist spilt først');
  });

  it('ditt kort er valgt og kan ikke tas bort; et trykk velger en annen', async () => {
    const { onToggle } = await renderStep({ candidates: [candidate('a')] });
    expect(screen.getByTestId('create-player-me').props.accessibilityState).toMatchObject({
      checked: true,
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('create-player-a'));
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  // #3097 punkt 10: to som heter Ola står ikke begge som «Ola» på kortene.
  it('to med samme fornavn får fullt navn, de andre bare fornavnet', async () => {
    await renderStep({
      candidates: [candidate('a', 'Ola Nordmann'), candidate('b', 'Ola Hansen'), candidate('c', 'Marte Holm')],
    });
    expect(within(screen.getByTestId('create-player-a')).getByText('Ola Nordmann')).toBeTruthy();
    expect(within(screen.getByTestId('create-player-b')).getByText('Ola Hansen')).toBeTruthy();
    expect(within(screen.getByTestId('create-player-c')).getByText('Marte')).toBeTruthy();
    // Ditt eget kort (Kari Nordmann) er ikke «Ola», og forblir fornavnet.
    expect(within(screen.getByTestId('create-player-me')).getByText('Kari')).toBeTruthy();
  });

  // Fornavn på 8–10 tegn skal ikke kuttes med «…» i et kort på ca. 69 pt tekstbredde.
  // Eierens regel: alle kortene i en rad har samme størrelse. Navnet krymper ikke
  // (det ga ulik skrift i samme rad); et langt navn kuttes med «…» på én linje.
  it('et langt og et kort navn står i samme skriftstørrelse, på én linje, uten krymping', async () => {
    await renderStep({ candidates: [candidate('a', 'Alexander Berg'), candidate('b', 'Ola Nordmann')] });
    const long = within(screen.getByTestId('create-player-a')).getByText('Alexander');
    const short = within(screen.getByTestId('create-player-b')).getByText('Ola');
    expect(long.props).toMatchObject({ numberOfLines: 1 });
    expect(long.props.adjustsFontSizeToFit).toBeUndefined();
    expect(StyleSheet.flatten(long.props.style).fontSize).toBe(StyleSheet.flatten(short.props.style).fontSize);
  });

  // Evaluatoren (#3097): (350 − 3 × 8) / 4 = 81,5 ble litt for bredt, og Yoga
  // brøt linja etter tre kort. Bredden rundes ned, så fire står på én rad.
  it('fire kort får plass på én rad på en vanlig telefon (390 pt minus 2 × 20)', async () => {
    await renderStep({ candidates: [candidate('a'), candidate('b'), candidate('c')] });
    const grid = screen.getByTestId('create-player-grid');
    await act(async () => {
      grid.props.onLayout({ nativeEvent: { layout: { width: 350, height: 0, x: 0, y: 0 } } });
    });
    const width = StyleSheet.flatten(screen.getByTestId('create-player-me').props.style).width as number;
    expect(Number.isInteger(width)).toBe(true);
    expect(4 * width + 3 * 8).toBeLessThanOrEqual(350);
    expect(5 * width + 4 * 8).toBeGreaterThan(350);
  });

  // #3044: i fire kolonner sto navnene som «A…» med den største skriften.
  it('to kort i bredden med stor skrift', async () => {
    setFontScale(1.35);
    await renderStep({ candidates: [candidate('a'), candidate('b'), candidate('c')] });
    await act(async () => {
      screen.getByTestId('create-player-grid').props.onLayout({ nativeEvent: { layout: { width: 335, height: 0, x: 0, y: 0 } } });
    });
    const width = StyleSheet.flatten(screen.getByTestId('create-player-me').props.style).width as number;
    expect(2 * width + 8).toBeLessThanOrEqual(335);
    expect(3 * width).toBeGreaterThan(335);
  });

  it('over 16 kort folder seg bak «Vis alle N»', async () => {
    const many = Array.from({ length: 20 }, (_, i) => candidate(`p${i + 10}`));
    await renderStep({ candidates: many });
    expect(cardOrder()).toHaveLength(16);
    expect(screen.getByTestId('create-players-show-all')).toHaveTextContent('Vis alle 21');
    await fireEvent.press(screen.getByTestId('create-players-show-all'));
    expect(cardOrder()).toHaveLength(21);
  });

  it('ved taket er de uvalgte kortene grå', async () => {
    await renderStep({
      mode: 'singles_matchplay',
      candidates: [candidate('a'), candidate('b')],
      players: [me, { userId: 'a', teeGender: 'M', teamNumber: null }],
    });
    expect(screen.getByTestId('create-player-b').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-roster-cap')).toBeTruthy();
  });
});

describe('«Gjest» og «E-post» (#3097 tillegg 5)', () => {
  it('står på én rad under rutene, ikke som kort i rutenettet', async () => {
    await renderStep({ candidates: [candidate('a'), candidate('b')] });
    const guest = screen.getByTestId('create-guest-card');
    const email = screen.getByTestId('create-email-card');
    // Samme rad: begge er barn av raden, og begge står utenfor rutenettet.
    expect(guest.parent).toBe(email.parent);
    expect(guest.parent?.props.testID).toBe('create-add-row');
    expect(within(screen.getByTestId('create-player-grid')).queryByTestId('create-guest-card')).toBeNull();
    expect(within(screen.getByTestId('create-player-grid')).queryByTestId('create-email-card')).toBeNull();
    // Like høye. Bredden følger skriften og låses under «kortene».
    const flat = (el: typeof guest) => StyleSheet.flatten(el.props.style);
    expect(flat(guest).minHeight).toBe(flat(email).minHeight);
    expect(flat(guest).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('spillerkortene er lavere: avatar på 36 pt og minst 44 pt å trykke på', async () => {
    await renderStep({ candidates: [candidate('a')] });
    const card = StyleSheet.flatten(screen.getByTestId('create-player-a').props.style);
    expect(card.minHeight).toBe(78);
    const avatar = within(screen.getByTestId('create-player-a')).getByText('SA').parent;
    expect(StyleSheet.flatten(avatar?.props.style)).toMatchObject({ width: 36, height: 36 });
  });
});

// Regelen er `lib/names/sameName.test.ts` sin. Her: hvem som regnes som med i runden.
it.each([
  ['deg selv', 'Kari Nordmann', true],
  ['en valgt spiller', 'Ola Valgt', true],
  ['en valgt gjest', 'Gina', true],
  ['en som ikke er valgt', 'Per Ikkevalgt', false],
])('gjesteskjemaet og et navn som er brukt: %s', async (_who, name, said) => {
  await renderStep({
    candidates: [candidate('ola', 'Ola Valgt'), candidate('per', 'Per Ikkevalgt')],
    guests: [{ ...candidate('gina', 'Gina'), isGuest: true }],
    players: [me, ...['ola', 'gina'].map((userId) => ({ userId, teeGender: 'M' as const, teamNumber: null }))],
    typedGuest: { ...EMPTY_TYPED_GUEST, name, isTyped: true },
  });
  expect(screen.queryByTestId('create-guest-form-same-name') !== null).toBe(said);
});

describe('«Tee per spiller» med kategoritegnet (kriterium 20)', () => {
  it('raden viser kategorien, og arket bytter den', async () => {
    const { onTee } = await renderStep();
    const sign = screen.getByTestId('create-tee-sign-me');
    expect(sign).toHaveTextContent('Herre');
    await fireEvent.press(sign);
    // Nettets `categorySheetTitle`, som tee-arkets «… spiller fra» (tegningen 18.12).
    expect(screen.getByTestId('create-tee-sign-me-sheet')).toHaveTextContent(/Kari Nordmann spiller som/);
    expect(screen.getByTestId('create-tee-sign-me-option-M')).toHaveTextContent(/CR 70,1 · Slope 125/);
    // 23,6 × 125 / 113 + (70,1 − 72) = 24,2 → 24.
    expect(screen.getByTestId('create-tee-sign-me-handicap')).toHaveTextContent('Banehandicap blir 24');
    expect(screen.getByTestId('create-tee-sign-me-option-J').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-tee-sign-me-option-J')).toHaveTextContent(/mangler rating/);
    await fireEvent.press(screen.getByTestId('create-tee-sign-me-option-D'));
    expect(onTee).toHaveBeenCalledWith('me', 'D');
  });

  it('formater med lagskjerm har ikke tee-raden her', async () => {
    await renderStep({ mode: 'best_ball', teePerPlayer: false });
    expect(screen.queryByTestId('create-tee-per-player')).toBeNull();
  });
});

describe('tee-tegnet ved siden av kategorien (#3105, kriterium 20)', () => {
  const borderOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).borderColor;

  it('viser rundens tee nøytralt, og arket gir en annen tee', async () => {
    const { onTeeBox } = await renderStep({ tees: [GUL, ROD] });
    expect(screen.getByTestId('create-tee-description')).toHaveTextContent('Trykk på teen eller kategorien for å bytte.');
    const chip = screen.getByTestId('create-tee-chip-me');
    expect(chip).toHaveTextContent('Gul');
    expect(chip.props.accessibilityLabel).toBe('Tee for Kari Nordmann: Gul');
    expect(borderOf('create-tee-chip-me')).toBe(PALETTES.light.border);
    await fireEvent.press(chip);
    expect(screen.getByTestId('create-tee-chip-me-sheet')).toHaveTextContent(/Kari Nordmann spiller fra/);
    expect(screen.getByTestId('create-tee-chip-me-option-gul')).toHaveTextContent('Gul · rundens teeCR 70,1 · Slope 125');
    expect(screen.getByTestId('create-tee-chip-me-option-rod')).toHaveTextContent('RødCR 64,6 · Slope 112');
    expect(screen.getByTestId('create-tee-chip-me-handicap')).toHaveTextContent('Banehandicap blir 24');
    await fireEvent.press(screen.getByTestId('create-tee-chip-me-option-rod'));
    expect(onTeeBox).toHaveBeenCalledWith('me', 'rod');
  });

  it('en egen tee er grønn, og begge arkene regner fra den', async () => {
    await renderStep({ tees: [GUL, ROD], players: [{ ...me, teeBoxId: 'rod' }] });
    expect(screen.getByTestId('create-tee-chip-me')).toHaveTextContent('Rød');
    expect(borderOf('create-tee-chip-me')).toBe(PALETTES.light.primary);
    await fireEvent.press(screen.getByTestId('create-tee-chip-me'));
    expect(screen.getByTestId('create-tee-chip-me-handicap')).toHaveTextContent('Banehandicap blir 16 (fra Gul: 24)');
    await fireEvent.press(screen.getByTestId('create-tee-sign-me'));
    expect(screen.getByTestId('create-tee-sign-me-option-M')).toHaveTextContent(/CR 64,6 · Slope 112/);
    // Rød rater ikke dame: grå, selv om rundens gule gjør det.
    expect(screen.getByTestId('create-tee-sign-me-option-D').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-tee-sign-me-tee-note')).toHaveTextContent('Tallene gjelder Rød.');
    expect(screen.getByTestId('create-tee-sign-me-handicap')).toHaveTextContent('Banehandicap blir 16');
  });

  it('en kategori teen ikke rater, står som «mangler tall» i tee-arket', async () => {
    await renderStep({ tees: [GUL, ROD], players: [{ ...me, teeGender: 'D' }] });
    await fireEvent.press(screen.getByTestId('create-tee-chip-me'));
    expect(screen.getByTestId('create-tee-chip-me-option-rod')).toHaveTextContent('Rødmangler tall');
  });

  it('en bane med én tee har bare kategoritegnet', async () => {
    await renderStep({ tees: [GUL] });
    expect(screen.queryByTestId('create-tee-chip-me')).toBeNull();
    expect(screen.getByTestId('create-tee-sign-me')).toBeTruthy();
    expect(screen.queryByTestId('create-tee-sign-me-tee-note')).toBeNull();
  });

  it('rater rundens tee ett sett, står tegnene likevel når banen har flere tee-er', async () => {
    await renderStep({ tees: [GUL, ROD], teeAvailability: { M: true, D: false, J: false } });
    expect(screen.queryByTestId('create-tee-note')).toBeNull();
    expect(screen.getByTestId('create-tee-chip-me')).toBeTruthy();
  });

  it('med én tee og ett sett står linja i stedet, som før', async () => {
    await renderStep({ tees: [GUL], teeAvailability: { M: true, D: false, J: false } });
    expect(screen.getByTestId('create-tee-note')).toHaveTextContent('Teen har bare herre-sett, så alle spiller derfra.');
    expect(screen.queryByTestId('create-tee-chip-me')).toBeNull();
  });
});
