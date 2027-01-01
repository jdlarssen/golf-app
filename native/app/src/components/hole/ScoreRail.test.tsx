// #2252: den ene render-testen (Type C) for skinna. Tallene og navnene på
// resultatene kommer fra kalleren og fra delt kode (scoreRail, railPoints),
// så her er det formen: knappene har temaets høyde, et trykk sender tallet,
// rettingen dukker opp først når det står en score, og skinna krymper når
// alle har score. #2385: navnet står alene med slagene til høyre, par er
// forslaget før noen score står, de tonede knappene har ingen kant, «Annet»
// har underlinja, og nederste rad har putte-valget og «Neste». #2735: knappene
// viser bare navnet på resultatet, aldri poeng, heller ikke i sollys.
// `railStrokesLine` er en ren funksjon (Type A).
import { fireEvent, render, screen } from '@testing-library/react-native';
import source from '../../../../../messages/no.json';
import { SUNLIGHT_THEME, ThemeScope, themeFor } from '../../theme';
import { setBottomInset } from '../../test/safeAreaMock';
import { PUTTS_LABEL, ScoreRail, railStrokesLine, type ScoreRailProps } from './ScoreRail';

jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene
  require('../../test/safeAreaMock').safeAreaMock(),
);

function props(over: Partial<ScoreRailProps> = {}): ScoreRailProps {
  return {
    active: { seatId: 'p1', name: 'Marte', extraStrokes: 1, score: null, putts: null },
    par: 4,
    options: [
      { strokes: 3, term: 'birdie' },
      { strokes: 4, term: 'par' },
      { strokes: 8, term: 'over' },
    ],
    puttsTracking: false,
    puttsAvailable: true,
    skipTo: 'Tore',
    skipPlace: 'Marte',
    otherTop: '8+',
    otherHint: '8+ eller stryk',
    onPick: jest.fn(),
    onOther: jest.fn(),
    onStep: jest.fn(),
    onUndo: jest.fn(),
    onSkip: jest.fn(),
    onPutts: jest.fn(),
    onPuttsToggle: jest.fn(),
    nextLabel: 'Neste hull',
    onNext: jest.fn(),
    countdown: null,
    onStay: jest.fn(),
    ...over,
  };
}

describe('ScoreRail', () => {
  it('tegner knappene med resultat, sender trykkene videre, og krymper når alle har score', async () => {
    const onPick = jest.fn();
    const onStep = jest.fn();
    const onPuttsToggle = jest.fn();
    const { rerender } = await render(<ScoreRail {...props({ onPick, onPuttsToggle })} />);

    expect(screen.getByTestId('score-rail-heading').props.children).toBe('Marte');
    expect(screen.getByTestId('score-rail-strokes').props.children).toBe('Får 1 slag');
    expect(screen.getByLabelText('får 1 slag på hullet')).toBeTruthy();
    expect(screen.getByTestId('score-rail-skip')).toBeTruthy();
    expect(screen.getByTestId('rail-option-4-detail').props.children).toBe('Par');
    expect(screen.getByTestId('rail-option-8-detail').props.children).toBe('+4');
    expect(screen.getByTestId('rail-option-4')).toHaveStyle({
      minHeight: themeFor('light').hole.railButton,
    });
    expect(screen.getByLabelText('Sett 3 slag for Marte: Birdie')).toBeTruthy();
    // Uten score er det ingenting å rette, og par er forslaget.
    expect(screen.queryByTestId('rail-undo')).toBeNull();
    expect(screen.getByTestId('rail-option-4')).toHaveStyle({ borderWidth: 2 });
    expect(screen.getByTestId('rail-option-3')).toHaveStyle({ borderWidth: 0 });
    expect(screen.getByTestId('rail-other-hint').props.children).toBe('8+ eller stryk');
    await fireEvent.press(screen.getByTestId('rail-putts-toggle'));
    expect(onPuttsToggle).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('rail-option-3'));
    expect(onPick).toHaveBeenCalledWith(3);

    await rerender(
      <ScoreRail
        {...props({
          onStep,
          puttsTracking: true,
          active: { seatId: 'p1', name: 'Marte', extraStrokes: 1, score: 4, putts: null },
        })}
      />,
    );
    expect(screen.getByTestId('rail-option-4-detail').props.children).toBe('Par');
    expect(screen.getByTestId('rail-option-4')).toBeSelected();
    await fireEvent.press(screen.getByTestId('rail-step-up'));
    expect(onStep).toHaveBeenCalledWith(1);
    expect(screen.getByTestId('rail-undo')).toBeTruthy();
    expect(screen.getByTestId('rail-putts')).toBeTruthy();

    await rerender(<ScoreRail {...props({ active: null, options: [] })} />);
    expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy();
    expect(screen.queryByTestId('rail-other')).toBeNull();
  });
});

it('alle har score: «Neste hull» er knappen videre, og siste hull sier «Lever scorekort» (#2688)', async () => {
  const onNext = jest.fn();
  const { rerender } = await render(<ScoreRail {...props({ active: null, options: [], onNext })} />);
  expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull');
  await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
  expect(onNext).toHaveBeenCalledTimes(1);

  await rerender(
    <ScoreRail {...props({ active: null, options: [], onNext, nextLabel: 'Lever scorekort' })} />,
  );
  expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Lever scorekort');
});

// #2929: i sollys går siden selv til neste hull. Varselet sier fra i
// 2 sekunder, med en strek som fylles og en «Bli her» som stopper hoppet.
describe('varselet før hullsiden går videre (#2929)', () => {
  it('viser «Går til hull n …» og «Bli her», og «Neste hull» står som før', async () => {
    const onStay = jest.fn();
    const onNext = jest.fn();
    await render(
      <ScoreRail
        {...props({ active: null, options: [], countdown: { hole: 3, ms: 2000 }, onStay, onNext })}
      />,
    );
    expect(screen.getByTestId('score-rail-countdown-text')).toHaveTextContent('Går til hull 3 …');
    expect(screen.getByTestId('score-rail-countdown-bar', { hidden: true })).toBeTruthy();
    expect(screen.queryByTestId('score-rail-all-scored')).toBeNull();
    expect(screen.getByTestId('score-rail-next-hole')).toHaveTextContent('Neste hull');

    await fireEvent.press(screen.getByTestId('score-rail-stay'));
    expect(onStay).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('score-rail-next-hole'));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('uten varsel står dagens tekst, og ingen «Bli her»', async () => {
    await render(<ScoreRail {...props({ active: null, options: [] })} />);
    expect(screen.getByTestId('score-rail-all-scored')).toBeTruthy();
    expect(screen.queryByTestId('score-rail-countdown-text')).toBeNull();
    expect(screen.queryByTestId('score-rail-stay')).toBeNull();
  });
});

it('en seat som mangler score: ingen «Neste hull»-knapp', async () => {
  await render(<ScoreRail {...props()} />);
  expect(screen.queryByTestId('score-rail-next-hole')).toBeNull();
});

// #3174: forsvinner raden hos siste spiller, flytter tallknappene seg 56 pt ned.
describe('raden under tallknappene hos siste spiller', () => {
  const place = () => screen.queryByTestId('score-rail-skip-place', { includeHiddenElements: true });

  it.each([
    ['uten putter', false, false],
    ['med «Registrer putter»', true, false],
    ['med putte-chipsene', true, true],
  ])('%s: plassen til «Neste: …» står, skjult for skjermleseren', async (_what, puttsAvailable, puttsTracking) => {
    await render(<ScoreRail {...props({ skipTo: null, puttsAvailable, puttsTracking })} />);
    expect(screen.queryByTestId('score-rail-skip')).toBeNull();
    expect(place()).toHaveStyle({ minHeight: 44, opacity: 0 });
    expect(place()).toHaveTextContent('Neste: Marte');
    expect(screen.queryByText('Neste: Marte')).toBeNull();
  });

  it('bare én plass om gangen', async () => {
    await render(<ScoreRail {...props()} />);
    expect(screen.getByTestId('score-rail-skip')).toBeTruthy();
    expect(place()).toBeNull();
  });

  it('er du alene på skinna, er det ingen tom rad', async () => {
    await render(<ScoreRail {...props({ skipTo: null, skipPlace: null, puttsAvailable: false })} />);
    expect(place()).toBeNull();
  });
});

it('putter på: designets «1», «2» og «3+», og stepperen går ned til 0 for en chip-in', async () => {
  const onPutts = jest.fn();
  const active = { seatId: 'p1', name: 'Marte', extraStrokes: 1, score: 4, putts: null };
  const { rerender } = await render(<ScoreRail {...props({ puttsTracking: true, onPutts, active })} />);

  expect(screen.getByTestId('rail-putts-1')).toBeTruthy();
  expect(screen.getByTestId('rail-putts-2')).toBeTruthy();
  expect(screen.queryByTestId('rail-putts-0')).toBeNull();
  await fireEvent.press(screen.getByTestId('rail-putts-plus'));
  expect(onPutts).toHaveBeenLastCalledWith(3);
  expect(screen.getByTestId('rail-putts-stepper')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('rail-putts-minus'));
  expect(onPutts).toHaveBeenLastCalledWith(2);

  // En chip-in står i stepperen, og «−» stopper der.
  await rerender(<ScoreRail {...props({ puttsTracking: true, onPutts, active: { ...active, putts: 0 } })} />);
  expect(screen.getByTestId('rail-putts-minus')).toBeDisabled();
});

it('«Putter» er webbens ord tegn for tegn', () => {
  expect(PUTTS_LABEL).toBe(source.holes.putts.fieldLabel);
});

// #2635, eierens valg C: kort tekst, ingen «netto par», og plusshandicap
// viser at slag gis bort.
describe('railStrokesLine', () => {
  it.each([
    [1, { text: 'Får 1 slag', label: 'får 1 slag på hullet' }],
    [2, { text: 'Får 2 slag', label: 'får 2 slag på hullet' }],
    [-1, { text: 'Mister 1 slag', label: 'gir bort 1 slag på hullet' }],
    [-2, { text: 'Mister 2 slag', label: 'gir bort 2 slag på hullet' }],
    [0, null],
    [null, null],
  ] as const)('%s slag gir %o', (extra, line) => {
    expect(railStrokesLine(extra)).toEqual(line);
  });

  it('er webbens tekst tegn for tegn', () => {
    const rail = source.holes.scoreRail;
    expect(railStrokesLine(2)).toEqual({
      text: rail.strokesGet.replace('{n}', '2'),
      label: rail.strokesGetAriaLabel.replace('{n}', '2'),
    });
    expect(railStrokesLine(-1)).toEqual({
      text: rail.strokesGive.replace('{n}', '1'),
      label: rail.strokesGiveAriaLabel.replace('{n}', '1'),
    });
  });
});

// #1954 D3: arket står i bunnen av hullsiden. Med tre knapper på Android ligger
// navigasjonslinja over den nederste raden (putterne), og på iPhone
// hjemindikatoren. Designets 22 pt luft (Main) og sollysets 24 pt står over
// systemlinja, som bunnluften på de andre skjermene (`20 + insets.bottom`).
describe('bunnluften over systemlinja', () => {
  afterEach(() => setBottomInset(0));

  it('arket: 22 pt over navigasjonslinja', async () => {
    setBottomInset(48);
    await render(<ScoreRail {...props()} />);
    expect(screen.getByTestId('score-rail')).toHaveStyle({ paddingBottom: 22 + 48 });
  });

  it('sollys: 24 pt over navigasjonslinja', async () => {
    setBottomInset(48);
    await render(
      <ThemeScope theme={SUNLIGHT_THEME}>
        <ScoreRail {...props()} />
      </ThemeScope>,
    );
    expect(screen.getByTestId('score-rail')).toHaveStyle({ paddingBottom: 24 + 48 });
    // #2735: bare navnet på resultatet i sollys òg.
    expect(screen.getByTestId('rail-option-4-detail').props.children).toBe('Par');
    expect(screen.getByLabelText('Sett 4 slag for Marte: Par')).toBeTruthy();
  });

  it('når alle har score, står den krympede skinna like høyt', async () => {
    setBottomInset(48);
    await render(<ScoreRail {...props({ active: null })} />);
    expect(screen.getByTestId('score-rail')).toHaveStyle({ paddingBottom: 22 + 48 });
  });
});
