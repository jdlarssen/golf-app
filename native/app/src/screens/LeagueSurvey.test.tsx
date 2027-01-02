// native/app/src/screens/LeagueSurvey.test.tsx
// #3044: spørreskjemaet i en ekte navigator (Type C): `usePreventRemove`, ruteren
// og native-stack er ekte, så tilbake er det pila (`pop`) og Androids knapp
// (`goBack`) sender. Sveipet på iPhone kan ikke kjøres i jest.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { NavigationContainer, StackActions, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { View } from 'react-native';
import { LEAGUE_SURVEY } from '../../../../lib/league/survey';
import type { LeagueSurveyResult, LeagueSurveySendResult } from '../data/leagueSurvey';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import type { RootStackParamList } from '../navigation';
import { SurveyCard } from '../components/league/SurveyCard';
import { expectDescenderRoom } from '../test/descenderRoom';
import { bottomPadding, setBottomInset } from '../test/safeAreaMock';
import { expectTouchTarget } from '../test/touchTarget';
import { LeagueSurvey } from './LeagueSurvey';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/leagueSurvey', () => ({ fetchLeagueSurvey: jest.fn(), sendLeagueSurvey: jest.fn() }));

const { fetchLeagueSurvey, sendLeagueSurvey } = jest.requireMock('../data/leagueSurvey') as {
  fetchLeagueSurvey: jest.Mock<Promise<LeagueSurveyResult>>;
  sendLeagueSurvey: jest.Mock<Promise<LeagueSurveySendResult>>;
};

const TOTAL = LEAGUE_SURVEY.questions.length;
const page = (state: 'open' | 'answered' | 'closed'): LeagueSurveyResult => ({
  ok: true,
  survey: { leagueName: 'Vinterligaen', state, closesAt: '2027-04-11T21:59:59.000Z' },
});

const Stack = createNativeStackNavigator<RootStackParamList>();
const ref = createNavigationContainerRef<RootStackParamList>();
const Stub = () => <View />;
const stack = () => ref.getRootState()?.routes.map((r) => r.name);

async function open(params: Partial<RootStackParamList['LeagueSurvey']> = {}) {
  await render(
    <NavigationContainer ref={ref}>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={Stub} />
        <Stack.Screen name="League" component={Stub} />
        <Stack.Screen name="LeagueSurvey" component={LeagueSurvey} />
        <Stack.Screen name="CreateGame" component={Stub} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
  await act(async () => ref.navigate('League', { leagueId: 'l1' }));
  await act(async () => ref.navigate('LeagueSurvey', { leagueId: 'l1', ...params }));
}

const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const at = (n: number) => expect(screen.getByTestId('survey-progress')).toHaveTextContent(`Spørsmål ${n} av ${TOTAL}`);
const goBack = () => act(async () => ref.goBack());

/** Klokka skjermen leser. `later()`: spilleren har rukket å se spørsmålet. */
let skew = 0;
const now = Date.now;
const later = () => (skew += 2000);

/** Svarer 4 på det første og går til det siste. */
async function toTheLast() {
  await press('survey-option-4');
  for (let n = 2; n <= TOTAL; n += 1) await press('survey-forward');
  at(TOTAL);
  later();
}

beforeEach(() => {
  jest.clearAllMocks();
  skew = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => now() + skew);
  fetchLeagueSurvey.mockResolvedValue(page('open'));
  sendLeagueSurvey.mockResolvedValue({ ok: true, alreadyAnswered: false });
});

describe('skjemaet', () => {
  it('det første spørsmålet har tittelen, anslaget og løftet, og må besvares', async () => {
    await open();
    at(1);
    expect(useMarkVisitRead).toHaveBeenCalledWith('leagueSurvey', 'l1', true);
    expect(screen.getByText('Vinterligaen')).toBeTruthy();
    expect(screen.getByText('Det tar omtrent 3 minutter.')).toBeTruthy();
    expect(screen.getByTestId('survey-privacy')).toBeTruthy();
    expect(screen.queryByTestId('survey-back')).toBeNull();

    await press('survey-forward');
    at(1);
    expect(screen.getByTestId('survey-error')).toHaveTextContent('Velg et svar før du går videre.');

    await press('survey-option-4');
    expect(screen.queryByTestId('survey-error')).toBeNull();
    expect(screen.getByTestId('survey-option-4')).toBeChecked();
    // Et svar som må være der, kan byttes, men ikke fjernes.
    expect(screen.queryByTestId('survey-clear')).toBeNull();
    await press('survey-forward');
    at(2);
    expect(screen.queryByTestId('survey-privacy')).toBeNull();
  });

  it('alle svarene sendes samlet, og kvitteringen tar skjemaets plass', async () => {
    await open();
    await press('survey-option-4');
    await press('survey-forward');
    await fireEvent.changeText(screen.getByTestId('survey-text'), 'Gjengen');
    await press('survey-forward');
    // Feltet er nytt for hvert spørsmål.
    expect(screen.getByTestId('survey-text').props.value).toBe('');
    await press('survey-forward');
    await press('survey-option-2');
    await press('survey-forward');
    await press('survey-option-not_done');
    for (let n = 6; n <= TOTAL; n += 1) await press('survey-forward');
    at(TOTAL);
    later();
    expect(screen.getByText('Under 1 min igjen')).toBeTruthy();
    expect(screen.getByText('Du kan ikke endre svarene etter at du har sendt dem.')).toBeTruthy();
    await press('survey-option-ios');
    expect(screen.getByTestId('survey-forward')).toHaveTextContent('Send svarene');
    expect(screen.getByText('Send svarene')).toHaveStyle({ textAlign: 'center' });
    await press('survey-forward');

    expect(sendLeagueSurvey).toHaveBeenCalledTimes(1);
    expect(sendLeagueSurvey).toHaveBeenCalledWith('l1', {
      league_satisfaction: 4,
      league_best: 'Gjengen',
      scoring_ease: 2,
      marker_ease: 'not_done',
      platform: 'ios',
    });
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
    expect(screen.getByText('Takk for svarene!')).toBeTruthy();
    expect(screen.getByText('De er lagret uten navnet ditt.')).toBeTruthy();
    await press('survey-to-league');
    expect(stack()).toEqual(['Home', 'League']);
  });

  it('et valgfritt svar kan fjernes, og er da ikke med', async () => {
    await open();
    await toTheLast();
    await press('survey-option-web');
    await press('survey-clear');
    expect(screen.getByTestId('survey-option-web')).not.toBeChecked();
    expect(screen.queryByTestId('survey-clear')).toBeNull();
    await press('survey-forward');
    expect(JSON.parse(JSON.stringify(sendLeagueSurvey.mock.calls[0]))).toEqual(['l1', { league_satisfaction: 4 }]);
  });
});

describe('tilbake', () => {
  it('går ett spørsmål om gangen med svarene på plass, og ut av skjemaet fra det første', async () => {
    await open();
    await press('survey-option-4');
    await press('survey-forward');
    await fireEvent.changeText(screen.getByTestId('survey-text'), 'Gjengen');
    await press('survey-forward');
    at(3);
    await goBack();
    at(2);
    expect(screen.getByTestId('survey-text').props.value).toBe('Gjengen');
    await act(async () => ref.dispatch(StackActions.pop()));
    at(1);
    expect(screen.getByTestId('survey-option-4')).toBeChecked();
    expect(stack()).toEqual(['Home', 'League', 'LeagueSurvey']);
    await goBack();
    expect(stack()).toEqual(['Home', 'League']);
  });

  it('fra kvitteringen er ett steg tilbake ligaen', async () => {
    await open();
    await toTheLast();
    await press('survey-forward');
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
    await goBack();
    expect(stack()).toEqual(['Home', 'League']);
  });
});

describe('«Opprett spill» i kvitteringen', () => {
  const SAVED = 'De er lagret uten navnet ditt.';
  const ALREADY = 'Du har alt svart. Det er de første svarene dine som gjelder.';

  it.each([
    [false, SAVED],
    [true, ALREADY],
  ])('alt svart %s: åpner «Nytt spill», og kvitteringen står når du kommer tilbake', async (alreadyAnswered, text) => {
    sendLeagueSurvey.mockResolvedValueOnce({ ok: true, alreadyAnswered });
    await open();
    await toTheLast();
    await press('survey-forward');
    expect(screen.getByTestId('survey-create-game')).toHaveTextContent('Opprett spill');
    expectTouchTarget(screen.getByTestId('survey-create-game').props);
    // Hele teksten på én linje: 94,7 bredt i 16 pt, og 214 inni knappen på en skjerm som er 320 bred.
    const { maxFontSizeMultiplier: cap } = screen.getByText('Opprett spill').props;
    expect(94.7 * cap).toBeLessThanOrEqual(214);
    expect(screen.getByText('Til ligaen').props.maxFontSizeMultiplier).toBe(cap);
    await press('survey-create-game');
    expect(stack()).toEqual(['Home', 'League', 'LeagueSurvey', 'CreateGame']);

    // Skjermen henter på nytt når den får fokus. Et gammelt «åpent» svar åpner ikke skjemaet igjen.
    await goBack();
    expect(stack()).toEqual(['Home', 'League', 'LeagueSurvey']);
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByTestId('survey-form')).toBeNull();
  });

  it('har du svart før, står den også, men ikke når skjemaet er stengt', async () => {
    fetchLeagueSurvey.mockResolvedValue(page('answered'));
    await open();
    expect(screen.getByTestId('survey-create-game')).toBeTruthy();
    await screen.unmount();

    fetchLeagueSurvey.mockResolvedValue(page('closed'));
    await open();
    expect(screen.getByTestId('survey-to-league')).toBeTruthy();
    expect(screen.queryByTestId('survey-create-game')).toBeNull();
  });
});

describe('innsendingen', () => {
  it('to raske trykk på spørsmål 11 viser spørsmål 12 og sender ingenting', async () => {
    await open();
    await press('survey-option-4');
    for (let n = 2; n < TOTAL; n += 1) await press('survey-forward');
    at(TOTAL - 1);
    await press('survey-forward');
    await press('survey-forward');
    at(TOTAL);
    expect(sendLeagueSurvey).not.toHaveBeenCalled();
    later();
    await press('survey-forward');
    expect(sendLeagueSurvey).toHaveBeenCalledTimes(1);
  });

  it('gjelder et tidligere svar, sier kvitteringen det, og ikke at disse er lagret', async () => {
    sendLeagueSurvey.mockResolvedValueOnce({ ok: true, alreadyAnswered: true });
    await open();
    await toTheLast();
    await press('survey-forward');
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
    expect(screen.getByText('Du har alt svart. Det er de første svarene dine som gjelder.')).toBeTruthy();
    expect(screen.queryByText('De er lagret uten navnet ditt.')).toBeNull();
  });

  it.each([
    ['offline', 'Vi fikk ikke bekreftet at svarene ble lagret. Prøv igjen.'],
    ['network', 'Vi fikk ikke bekreftet at svarene ble lagret. Prøv igjen.'],
    ['unauthorized', 'Svarene ble ikke lagret. Prøv igjen. Hjelper det ikke, må du logge inn og svare på nytt.'],
  ] as const)('%s: svarene står, og et nytt trykk sender dem', async (reason, text) => {
    sendLeagueSurvey.mockResolvedValueOnce({ ok: false, reason });
    await open();
    await toTheLast();
    await press('survey-option-web');
    await press('survey-forward');
    expect(screen.getByTestId('survey-error')).toHaveTextContent(text);
    expect(screen.getByTestId('survey-option-web')).toBeChecked();

    await press('survey-forward');
    expect(sendLeagueSurvey.mock.calls[1]).toEqual(sendLeagueSurvey.mock.calls[0]);
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
  });

  it('to raske trykk er én innsending, og skjemaet står stille mens den går', async () => {
    let finish: (result: LeagueSurveySendResult) => void = () => {};
    sendLeagueSurvey.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await open();
    await toTheLast();
    const button = screen.getByTestId('survey-forward');
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(sendLeagueSurvey).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('survey-forward')).toBeDisabled();
    expect(screen.getByTestId('survey-forward')).toHaveTextContent('Sender');
    await goBack();
    at(TOTAL);
    await act(async () => finish({ ok: true, alreadyAnswered: false }));
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
  });

  it.each([
    ['closed', 'Svarene ble ikke lagret, fordi skjemaet er stengt.'],
    ['not_participant', 'Svarene ble ikke lagret, fordi du ikke kan svare på dette skjemaet lenger.'],
  ] as const)('avvist (%s): skjermen sier at ingenting ble lagret, og skjemaet står', async (reason, text) => {
    sendLeagueSurvey.mockResolvedValueOnce({ ok: false, reason });
    await open();
    await toTheLast();
    await press('survey-forward');
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByTestId('survey-form')).toBeTruthy();
  });
});

describe('uten et åpent skjema', () => {
  it('har du svart, står kvitteringen', async () => {
    fetchLeagueSurvey.mockResolvedValue(page('answered'));
    await open();
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
    expect(screen.queryByTestId('survey-form')).toBeNull();
  });

  it('er skjemaet stengt, står datoen', async () => {
    fetchLeagueSurvey.mockResolvedValue(page('closed'));
    await open();
    expect(screen.getByText('Skjemaet er stengt')).toBeTruthy();
    expect(screen.getByText('Det stengte 11. april.')).toBeTruthy();
  });

  it('er du ikke med i ligaen, finnes den ikke', async () => {
    fetchLeagueSurvey.mockResolvedValue({ ok: false, reason: 'not_found' });
    await open();
    expect(screen.getByTestId('league-not-found')).toBeTruthy();
  });

  it('feiler hentingen, henter «Prøv igjen» på nytt', async () => {
    fetchLeagueSurvey.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await open();
    await press('league-retry');
    at(1);
  });
});

it('en ny henting som feiler, tar ikke skjemaet og svarene', async () => {
  await open();
  await press('survey-option-4');
  await press('survey-forward');
  fetchLeagueSurvey.mockResolvedValue({ ok: false, reason: 'offline' });
  await act(async () => ref.dispatch(StackActions.push('Home')));
  await act(async () => ref.goBack());
  expect(fetchLeagueSurvey).toHaveBeenCalledTimes(2);
  at(2);
});

describe('når skjemaet åpnet seg selv', () => {
  const marks = () => (useMarkVisitRead as jest.Mock).mock.calls.map(([, , enabled]) => enabled);

  it('«Ikke nå» står bare da, og fristen bare på det første spørsmålet', async () => {
    await open();
    expect(screen.queryByTestId('survey-not-now')).toBeNull();
    expect(screen.queryByTestId('survey-not-now-hint')).toBeNull();
    await screen.unmount();

    await open({ selfOpened: true });
    expectTouchTarget(screen.getByTestId('survey-not-now').props);
    expect(screen.getByText('Du kan svare til 11. april. Du finner skjemaet i innboksen i Tørny.')).toBeTruthy();
    await press('survey-option-4');
    await press('survey-forward');
    expect(screen.getByTestId('survey-not-now')).toBeTruthy();
    expect(screen.queryByTestId('survey-not-now-hint')).toBeNull();
  });

  it.each([1, 5])('«Ikke nå» på spørsmål %i går rett til Hjem', async (n) => {
    await open({ selfOpened: true });
    await press('survey-option-4');
    for (let i = 1; i < n; i += 1) await press('survey-forward');
    at(n);
    await press('survey-not-now');
    expect(stack()).toEqual(['Home']);
    expect(sendLeagueSurvey).not.toHaveBeenCalled();
  });

  it('vanlig tilbake går fortsatt ett spørsmål', async () => {
    await open({ selfOpened: true });
    await press('survey-option-4');
    await press('survey-forward');
    await goBack();
    at(1);
  });

  it('«Ikke nå» er av mens svarene sendes', async () => {
    let finish: (result: LeagueSurveySendResult) => void = () => {};
    sendLeagueSurvey.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await open({ selfOpened: true });
    await toTheLast();
    await press('survey-forward');
    expect(screen.getByTestId('survey-not-now')).toBeDisabled();
    await act(async () => finish({ ok: false, reason: 'network' }));
    expect(screen.getByTestId('survey-not-now')).toBeEnabled();
  });

  it('varselet står ulest fra første tegning og til svarene er lagret', async () => {
    await open({ selfOpened: true });
    await toTheLast();
    expect(new Set(marks())).toEqual(new Set([false]));
    await press('survey-forward');
    expect(screen.getByTestId('survey-receipt')).toBeTruthy();
    expect(marks().at(-1)).toBe(true);
  });

  it('er skjemaet alt stengt, blir varselet lest', async () => {
    fetchLeagueSurvey.mockResolvedValue(page('closed'));
    await open({ selfOpened: true });
    expect(marks()[0]).toBe(false);
    expect(marks().at(-1)).toBe(true);
  });
});

describe('plassen rundt teksten på Android', () => {
  afterEach(() => setBottomInset(0));

  it('«Neste» kan rulles opp over knapperaden', async () => {
    setBottomInset(48);
    await open();
    expect(bottomPadding('survey-form')).toBe(48 + 24);
  });

  it('halen på «g» får plass i overskriftene med stor tekst', async () => {
    await open();
    expectDescenderRoom(screen.getByText('Hva syntes du om ligaen?'));
    await screen.unmount();

    fetchLeagueSurvey.mockResolvedValue(page('closed'));
    await open();
    expectDescenderRoom(screen.getByText('Hva syntes du om ligaen?'));
    expectDescenderRoom(screen.getByText('Skjemaet er stengt'));
    await screen.unmount();

    await render(<SurveyCard closesAt="2027-04-11T21:59:59.000Z" onOpen={jest.fn()} />);
    expectDescenderRoom(screen.getByText('Hva syntes du om ligaen?'));
  });
});
