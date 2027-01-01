// #2752: veiviseren for en cup (Type C). Reglene er serverens; her låses stegene, hva hvert
// steg sender, at et utkast hopper over navn og lag, og at serverens nei stopper steget.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { TypedGuest } from '../components/create/useTypedGuest';
import type { AppCupSetupView } from '../../../../lib/cup/appCupSetupView';
import { createCup, fetchCupSetup, saveCupPlan, saveCupSideAwards } from '../data/cupSetup';
import { blockedWordLine } from '../lib/moderationCopy';
import type { ScreenProps } from '../navigation';
import { fireForeground } from '../test/syncTriggersMock';
import { CreateCup } from './CreateCup';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../session', () => ({ useSession: () => ({ userId: 'meg' }) }));
jest.mock('../data/profile', () => ({ fetchOwnProfile: jest.fn(async () => ({ isAdmin: false })) }));
jest.mock('../data/createGame', () => ({
  newGameId: jest.fn(() => `cup-id-${++mockIdCount}`),
  fetchCourses: jest.fn(async () => [
    { id: 'bane', name: 'Stiklestad Golfbane', tees: [{ id: 'tee', name: 'Gul', hasMens: true, hasLadies: false, hasJuniors: false }] },
  ]),
}));
jest.mock('../data/cupSetup', () => ({
  createCup: jest.fn(async () => ({ ok: true, id: 'ny' })),
  fetchCupSetup: jest.fn(),
  saveCupPlan: jest.fn(async () => ({ ok: true })),
  saveCupSideAwards: jest.fn(async () => ({ ok: true })),
}));
jest.mock('../components/cup/CupPlayersBody', () => ({
  CupPlayersBody: (props: { cupId: string; notice: string | null; typedGuest: TypedGuest }) => {
    const { Text } = require('react-native') as typeof import('react-native');
    const { CupGuestForm } =
      require('../components/cup/CupGuestForm') as typeof import('../components/cup/CupGuestForm');
    return (
      <>
        <Text testID="players-body">{`${props.cupId} ${props.notice ?? ''}`}</Text>
        {mockGuestForm.isOpen ? (
          <CupGuestForm
            typed={props.typedGuest}
            members={[]}
            team1Name="Nord"
            team2Name="Sør"
            usesGroups={false}
            busy={false}
            locked={false}
            earlierGuests={[]}
            onRetry={() => {}}
            onAdd={async () => null}
          />
        ) : null}
      </>
    );
  },
}));
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => {
    require('react').useEffect(callback, [callback]);
  },
  usePreventRemove: (enabled: boolean, callback: (event: { data: { action: { type: string } } }) => void) => {
    mockPrevent.enabled = enabled;
    mockPrevent.callback = callback;
  },
}));

const mockGuestForm = { isOpen: true };
let mockIdCount = 0;
const mockPrevent: {
  enabled: boolean;
  callback: ((event: { data: { action: { type: string } } }) => void) | null;
} = { enabled: false, callback: null };

const draft = (over: Partial<AppCupSetupView> = {}): AppCupSetupView => ({
  id: 'utkast',
  name: 'Klubbmesterskapet',
  status: 'draft',
  team1Name: 'Team Nord',
  team2Name: 'Team Sør',
  plan: {
    courseId: 'bane',
    teeBoxId: 'tee',
    teeOffAt: null,
    presetId: 'singler',
    customSessions: null,
    strategy: 'random',
    bestBallAllowancePct: null,
  },
  sideAwards: [{ kind: 'ctp', holeNumber: 7, points: 1, winnerCount: 2 }],
  ...over,
});

async function renderWizard(params?: Record<string, unknown>) {
  const navigation = {
    navigate: jest.fn(),
    popTo: jest.fn(),
    replace: jest.fn(),
    dispatch: jest.fn(),
    setParams: jest.fn(),
    getState: () => ({
      index: 2,
      routes: [{ name: 'Home' }, { name: 'Cup', params: { cupId: 'utkast' } }, { name: 'CreateCup', params }],
    }),
  };
  const element = () => (
    <CreateCup {...({ navigation, route: { key: 'c', name: 'CreateCup', params } } as unknown as ScreenProps<'CreateCup'>)} />
  );
  const view = await render(element());
  rerenderWizard = () => view.rerender(element());
  return navigation;
}
let rerenderWizard: () => Promise<void>;

const next = () => fireEvent.press(screen.getByTestId('create-cup-next'));
const wake = () => act(async () => fireForeground());
/** Endrer ett felt i steget: et urørt steg sendes ikke. */
const touchPlan = () => fireEvent(screen.getByTestId('create-teeoff-toggle'), 'valueChange', true);
const touchAwards = (hole = '9') => fireEvent.changeText(screen.getByTestId('create-cup-award-hole-lagret-0'), hole);
const backGesture = { type: 'GO_BACK' };
const back = () => act(async () => mockPrevent.callback?.({ data: { action: backGesture } }));

beforeEach(() => {
  jest.clearAllMocks();
  mockIdCount = 0;
  (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft() });
});

describe('en ny cup', () => {
  beforeEach(() => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft({ id: 'ny', plan: null, sideAwards: [] }) });
  });

  it('sender navn, lag og poeng, med punktum, og går videre', async () => {
    const navigation = await renderWizard();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 1 av 4 · Navn og lag');

    await fireEvent.changeText(screen.getByTestId('create-cup-name-input'), 'Høstcupen');
    await fireEvent.changeText(screen.getByTestId('create-cup-team1'), 'Nord');
    await fireEvent.changeText(screen.getByTestId('create-cup-team2'), 'Sør');
    await fireEvent.changeText(screen.getByTestId('create-cup-tie'), '0,5');
    await next();

    expect(createCup).toHaveBeenCalledWith({ id: 'cup-id-1', name: 'Høstcupen', team1Name: 'Nord', team2Name: 'Sør', winPoints: '', tiePoints: '0.5' });
    expect(navigation.setParams).toHaveBeenCalledWith({ cupId: 'ny' });
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 2 av 4 · Bane og oppsett');
  });

  it('tilbake etter navn og lag går til cupen. Det lages ingen cup til', async () => {
    const navigation = await renderWizard();
    expect(mockPrevent.enabled).toBe(false);
    await next();
    expect(mockPrevent.enabled).toBe(true);

    await back();
    expect(navigation.replace).toHaveBeenCalledWith('Cup', { cupId: 'ny' });
    expect(screen.queryByTestId('create-cup-details')).toBeNull();
    expect(createCup).toHaveBeenCalledTimes(1);

    // Navigasjonen som kommer etterpå, slipper forbi vakten.
    await back();
    expect(navigation.dispatch).toHaveBeenCalledWith(backGesture);
  });

  it('banevalget har ikke døra til «Ny bane», som går tilbake til «Nytt spill»', async () => {
    await renderWizard();
    await next();
    await screen.findByTestId('create-course-bane');
    expect(screen.queryByTestId('create-course-new')).toBeNull();
  });

  // #3097 PR 4 (orkestratorens valg A): cupen går gjennom det nye banesteget,
  // uten «Nå», shotgun, «Sist brukt» og «Legg til tee».
  it('velger bane, tee, dag og tid i det nye steget, og planen får dem', async () => {
    await renderWizard();
    await next();
    await fireEvent.press(await screen.findByTestId('create-course-bane'));
    await fireEvent.press(screen.getByTestId('create-tee-tee'));
    await fireEvent(screen.getByTestId('create-teeoff-toggle'), 'valueChange', true);

    // #3097 tillegg 5: linjene er sammenfoldet til de åpnes. Tee står åpen etter banevalget.
    expect(screen.queryByTestId('create-tee-add')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-teeoff-line'));
    expect(screen.queryByTestId('create-teeoff-now')).toBeNull();
    expect(screen.queryByTestId('create-teeoff-later')).toBeNull();
    expect(screen.queryByTestId('create-shotgun')).toBeNull();
    // Ingen «Sist brukt»: bare den valgte banen står som kort («Valgt»).
    await fireEvent.press(screen.getByTestId('create-course-line'));
    expect(screen.queryByText('Sist brukt')).toBeNull();
    expect(screen.getByTestId('create-recent-cards').children).toHaveLength(1);
    expect(screen.getByTestId('create-recent-bane')).toHaveTextContent(/Valgt/);

    await fireEvent.press(screen.getByTestId('create-teeoff-line'));
    await fireEvent.press(screen.getByTestId('create-teeoff-today'));
    expect(screen.getByTestId('create-teeoff-today').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-teeoff-other-day'));
    await fireEvent(screen.getByTestId('create-teeoff-calendar'), 'valueChange', {}, new Date(2030, 5, 15));
    await fireEvent.press(screen.getByTestId('create-teeoff-time'));
    await fireEvent(screen.getByTestId('create-teeoff-wheel'), 'valueChange', {}, new Date(2030, 0, 1, 14, 35));
    await next();

    expect(saveCupPlan).toHaveBeenCalledWith(
      'ny',
      expect.objectContaining({
        courseId: 'bane',
        teeBoxId: 'tee',
        teeOffAt: new Date(2030, 5, 15, 14, 35).toISOString(),
      }),
    );
  });

  it('tilbake mens cupen lages: du blir stående, og går videre når den er laget', async () => {
    let answer: (value: { ok: true; id: string }) => void = () => {};
    (createCup as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const navigation = await renderWizard();
    expect(mockPrevent.enabled).toBe(false);
    await next();
    expect(mockPrevent.enabled).toBe(true);

    await back();
    expect(navigation.dispatch).not.toHaveBeenCalled();
    expect(screen.getByTestId('create-cup-details')).toBeTruthy();

    await act(async () => answer({ ok: true, id: 'ny' }));
    expect(screen.getByTestId('create-cup-plan')).toBeTruthy();
  });

  it('to trykk på «Neste» før skjermen er tegnet på nytt: én cup', async () => {
    let answer: (value: { ok: true; id: string }) => void = () => {};
    (createCup as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await renderWizard();
    const button = screen.getByTestId('create-cup-next');
    await act(async () => {
      button.props.onClick?.({ preventDefault() {} });
      button.props.onClick?.({ preventDefault() {} });
    });
    expect(createCup).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: true, id: 'ny' }));
    expect(screen.getByTestId('create-cup-plan')).toBeTruthy();
  });

  // #3174: svaret på det første trykket kom aldri fram. Serveren kan ha laget cupen.
  it('et nytt trykk etter et tapt svar sender samme id, med navnet slik det er nå', async () => {
    (createCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await renderWizard();
    await fireEvent.changeText(screen.getByTestId('create-cup-name-input'), 'Høstcup');
    await next();
    await fireEvent.changeText(screen.getByTestId('create-cup-name-input'), 'Høstcupen');
    await next();

    expect((createCup as jest.Mock).mock.calls.map(([body]) => [body.id, body.name])).toEqual([
      ['cup-id-1', 'Høstcup'],
      ['cup-id-1', 'Høstcupen'],
    ]);
    expect(screen.getByTestId('create-cup-plan')).toBeTruthy();
  });

  it('serverens nei stopper steget, i nettets ord', async () => {
    (createCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'cup_team_dup' });
    await renderWizard();
    await next();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent('Lagene må ha forskjellige navn.');
    expect(screen.getByTestId('create-cup-details')).toBeTruthy();
  });

  // #3019, tegning 14: feltets navn først, der stegets feil står.
  it('sender ikke et lagnavn med et ord fra ordlista, og sier hvilket felt', async () => {
    await renderWizard();
    await fireEvent.changeText(screen.getByTestId('create-cup-name-input'), 'Høstcupen');
    await fireEvent.changeText(screen.getByTestId('create-cup-team1'), 'Nord');
    await fireEvent.changeText(screen.getByTestId('create-cup-team2'), 'Team Wanker');
    await next();

    expect(screen.getByTestId('create-cup-error')).toHaveTextContent(blockedWordLine('Lagnavnet'));
    expect(createCup).not.toHaveBeenCalled();
    expect(screen.getByTestId('create-cup-details')).toBeTruthy();
  });

  it('uten nett: setningen, og du står på steget', async () => {
    (createCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await renderWizard();
    await next();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent(/trenger nett/);
  });
});

describe('et utkast', () => {
  it('hopper over navn og lag, og fyller inn det som er lagret', async () => {
    await renderWizard({ cupId: 'utkast' });

    expect(fetchCupSetup).toHaveBeenCalledWith('utkast');
    expect(screen.getByTestId('create-cup-name')).toHaveTextContent('Klubbmesterskapet');
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 1 av 3 · Bane og oppsett');

    await touchPlan();
    await next();

    expect(saveCupPlan).toHaveBeenCalledWith('utkast', {
      courseId: 'bane',
      teeBoxId: 'tee',
      teeOffAt: expect.any(String),
      presetId: 'singler',
      customSessions: null,
      strategy: 'random',
      bestBallAllowancePct: null,
    });
    expect(createCup).not.toHaveBeenCalled();
  });

  // #3174: hva dere spiller, velges i oppsettet av runden. Malen det var, huskes til da.
  it('spør ikke om format, og planen er den samme etterpå', async () => {
    await renderWizard({ cupId: 'utkast' });
    expect(screen.getByTestId('create-cup-format')).toHaveTextContent('Hva dere spiller på hvilke hull, velger du når spillerne er på plass.');
    await touchPlan();
    await next();
    expect((saveCupPlan as jest.Mock).mock.calls[0][1]).toMatchObject({ presetId: 'singler' });
  });

  it('en cup uten plan starter med best ball og singler', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft({ plan: null }) });
    await renderWizard({ cupId: 'utkast' });
    await fireEvent.press(await screen.findByTestId('create-course-bane'));
    await fireEvent.press(screen.getByTestId('create-tee-tee'));
    await next();
    expect((saveCupPlan as jest.Mock).mock.calls[0][1]).toMatchObject({ presetId: 'fourball-singler', bestBallAllowancePct: null });
  });

  it('bare sidepoengene, åpnet fra oppsettet av runden: lagrer og går tilbake dit', async () => {
    const navigation = await renderWizard({ cupId: 'utkast', only: 'awards' });
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Sidepoeng');
    expect(screen.getByTestId('create-cup-next')).toHaveTextContent('Lagre');
    expect(mockPrevent.enabled).toBe(false);
    await touchAwards();
    await next();
    expect(saveCupSideAwards).toHaveBeenCalledWith('utkast', [{ kind: 'ctp', holeNumber: 9, points: 1, winnerCount: 2 }]);
    expect(saveCupPlan).not.toHaveBeenCalled();
    expect(navigation.replace).toHaveBeenCalledWith('CupGenerate', { cupId: 'utkast' });
  });

  it('starttiden er valgfri: slått på sendes den som UTC', async () => {
    await renderWizard({ cupId: 'utkast' });
    await fireEvent(screen.getByTestId('create-teeoff-toggle'), 'valueChange', true);
    await next();
    const body = (saveCupPlan as jest.Mock).mock.calls[0][1];
    expect(new Date(body.teeOffAt).toISOString()).toBe(body.teeOffAt);
  });

  it('en plan med egne økter fra nettet går tilbake som den er', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({
      ok: true,
      view: draft({ plan: { ...draft().plan!, presetId: 'tilpasset', customSessions: ['singles_matchplay'] } }),
    });
    await renderWizard({ cupId: 'utkast' });
    expect(screen.getByTestId('create-cup-preset-tilpasset')).toBeTruthy();
    await touchPlan();
    await next();
    expect((saveCupPlan as jest.Mock).mock.calls[0][1]).toMatchObject({
      presetId: 'tilpasset',
      customSessions: ['singles_matchplay'],
    });
  });

  it('velger du hull for hull, forsvinner de egne øktene', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({
      ok: true,
      view: draft({ plan: { ...draft().plan!, presetId: 'tilpasset', customSessions: ['singles_matchplay'] } }),
    });
    await renderWizard({ cupId: 'utkast' });
    await fireEvent.press(screen.getByTestId('create-cup-preset-round'));
    expect(screen.queryByTestId('create-cup-preset-tilpasset')).toBeNull();
    await next();
    expect((saveCupPlan as jest.Mock).mock.calls[0][1]).toMatchObject({ presetId: 'fourball-singler', customSessions: null });
  });

  it('handicap-andelen fra nettets oppsett går tilbake som den ble lest', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({
      ok: true,
      view: draft({ plan: { ...draft().plan!, presetId: 'splittet-cup-dag', bestBallAllowancePct: 90 } }),
    });
    await renderWizard({ cupId: 'utkast' });
    await touchPlan();
    await next();
    expect((saveCupPlan as jest.Mock).mock.calls[0][1]).toMatchObject({ presetId: 'splittet-cup-dag', bestBallAllowancePct: 90 });
  });

  it('serverens nei på planen stopper steget', async () => {
    (saveCupPlan as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'plan_tee' });
    await renderWizard({ cupId: 'utkast' });
    await touchPlan();
    await next();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent('Velg en tee som hører til banen.');
    expect(screen.getByTestId('create-cup-plan')).toBeTruthy();
  });

  it('sidepoengene: det lagrede står, kan endres, og hele lista sendes', async () => {
    await renderWizard({ cupId: 'utkast' });
    await next();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 2 av 3 · Sidepoeng');

    await fireEvent.changeText(screen.getByTestId('create-cup-award-hole-lagret-0'), '9');
    await fireEvent.press(screen.getByTestId('create-cup-award-add'));
    await fireEvent.press(screen.getByTestId('create-cup-award-kind-gir-ny-0'));
    await fireEvent.changeText(screen.getByTestId('create-cup-award-hole-ny-0'), '12');
    await fireEvent.changeText(screen.getByTestId('create-cup-award-points-ny-0'), '0,5');
    await fireEvent.changeText(screen.getByTestId('create-cup-award-count-ny-0'), '4');
    await next();

    expect(saveCupSideAwards).toHaveBeenCalledWith('utkast', [
      { kind: 'ctp', holeNumber: 9, points: 1, winnerCount: 2 },
      { kind: 'gir', holeNumber: 12, points: 0.5, maxPerTeam: 4 },
    ]);
    expect(screen.getByTestId('players-body')).toHaveTextContent(/utkast/);
  });

  it('en rad du fjerner, sendes ikke, og en tom liste er lov', async () => {
    await renderWizard({ cupId: 'utkast' });
    await next();
    await fireEvent.press(screen.getByTestId('create-cup-award-remove-lagret-0'));
    expect(screen.getByTestId('create-cup-awards-empty')).toBeTruthy();
    await next();
    expect(saveCupSideAwards).toHaveBeenCalledWith('utkast', []);
  });

  it('serverens nei på sidepoengene stopper steget', async () => {
    (saveCupSideAwards as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'duplicate_side_award' });
    await renderWizard({ cupId: 'utkast' });
    await next();
    await touchAwards();
    await next();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent(/Én rad per type og hull/);
    expect(screen.getByTestId('create-cup-awards')).toBeTruthy();
  });

  it('steget åpner øverst, også når du trykket «Neste» nederst på det forrige', async () => {
    await renderWizard({ cupId: 'utkast' });
    const before = screen.getByTestId('create-cup-screen');
    await next();
    expect(screen.getByTestId('create-cup-screen')).not.toBe(before);
  });

  it('tilbake går ett steg om gangen, og uten vakt fra første steg', async () => {
    const navigation = await renderWizard({ cupId: 'utkast' });
    expect(mockPrevent.enabled).toBe(false);
    await next();
    await next();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 3 av 3 · Spillere');

    await back();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 2 av 3 · Sidepoeng');
    await back();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 1 av 3 · Bane og oppsett');
    expect(mockPrevent.enabled).toBe(false);
    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(navigation.dispatch).not.toHaveBeenCalled();
  });

  it('tilbake mens et steg lagres: du blir stående', async () => {
    let answer: (value: { ok: true }) => void = () => {};
    (saveCupSideAwards as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await renderWizard({ cupId: 'utkast' });
    await next();
    await touchAwards();
    await next();
    await back();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 2 av 3 · Sidepoeng');
    await act(async () => answer({ ok: true }));
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 3 av 3 · Spillere');
  });

  it('mens et steg lagres, kan ingenting i det endres: det ville ikke blitt med', async () => {
    (saveCupPlan as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    await renderWizard({ cupId: 'utkast' });
    await touchPlan();
    await next();
    await fireEvent.press(screen.getByTestId('create-cup-strategy-handicap'));
    expect(screen.getByTestId('create-cup-strategy-handicap')).not.toBeSelected();
  });

  it('mens sidepoengene lagres: hullet og radene står fast', async () => {
    (saveCupSideAwards as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    await renderWizard({ cupId: 'utkast' });
    await next();
    await touchAwards('9');
    await next();
    await touchAwards('11');
    expect(screen.getByTestId('create-cup-award-hole-lagret-0').props.value).toBe('9');
    await fireEvent.press(screen.getByTestId('create-cup-award-remove-lagret-0'));
    expect(screen.getByTestId('create-cup-award-lagret-0')).toBeTruthy();
  });

  it('mens cupen lages, står navnet fast', async () => {
    (createCup as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    await renderWizard();
    await fireEvent.changeText(screen.getByTestId('create-cup-name-input'), 'Høstcup');
    await next();
    await fireEvent.changeText(screen.getByTestId('create-cup-name-input'), 'Vårcup');
    expect(screen.getByTestId('create-cup-name-input').props.value).toBe('Høstcup');
  });

  it('«Ferdig» går til cupen', async () => {
    const navigation = await renderWizard({ cupId: 'utkast' });
    await next();
    await next();
    expect(screen.getByTestId('create-cup-progress')).toHaveTextContent('Steg 3 av 3 · Spillere');

    await fireEvent.press(screen.getByTestId('create-cup-done'));
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'utkast' });
  });

  // #3174: «Ferdig» lukket siden, og gjesten ble borte uten et ord.
  describe('en gjest som er skrevet, men ikke lagt til', () => {
    const STOP = 'Trykk «Legg til gjest» først, eller tøm feltene.';
    afterEach(() => {
      mockGuestForm.isOpen = true;
    });
    const typeGuest = async () => {
      const navigation = await renderWizard({ cupId: 'utkast' });
      await next();
      await next();
      await fireEvent.changeText(screen.getByTestId('cup-guest-name'), 'Even');
      return navigation;
    };

    it('«Ferdig» stopper, sier hvorfor og leser det opp', async () => {
      const queued = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
      const navigation = await typeGuest();
      await fireEvent.press(screen.getByTestId('create-cup-done'));
      expect(navigation.popTo).not.toHaveBeenCalled();
      expect(screen.getByTestId('cup-guest-not-added')).toHaveTextContent(STOP);
      expect(queued.mock.calls).toEqual([[STOP, { queue: true }]]);
      queued.mockRestore();

      await fireEvent.changeText(screen.getByTestId('cup-guest-name'), '');
      expect(screen.queryByTestId('cup-guest-not-added')).toBeNull();
      await fireEvent.press(screen.getByTestId('create-cup-done'));
      expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'utkast' });
    });

    it('er skjemaet borte fordi en annen startet cupen, holder ikke «Ferdig» deg igjen', async () => {
      const navigation = await typeGuest();
      mockGuestForm.isOpen = false;
      await rerenderWizard();
      expect(screen.queryByTestId('cup-guest-form')).toBeNull();
      await fireEvent.press(screen.getByTestId('create-cup-done'));
      expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'utkast' });
    });
  });

  it('kvitteringen etter en fjerning går til lista', async () => {
    await renderWizard({ cupId: 'utkast', notice: 'participant_removed' });
    await next();
    await next();
    expect(screen.getByTestId('players-body')).toHaveTextContent(/Spilleren er fjernet\./);
  });

  it('kvitteringen kommer ikke igjen når du går tilbake fra lista', async () => {
    const navigation = await renderWizard({ cupId: 'utkast', notice: 'participant_removed' });
    await next();
    await next();
    await back();
    expect(navigation.setParams).toHaveBeenCalledWith({ notice: undefined });
  });

  it('en cup som har startet: låst, uten skjema', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft({ status: 'active' }) });
    await renderWizard({ cupId: 'utkast' });
    expect(screen.getByTestId('create-cup-locked')).toBeTruthy();
    expect(screen.queryByTestId('create-cup-next')).toBeNull();
  });

  it('startet av en annen mens du står på et senere steg: tilbake går rett ut', async () => {
    await renderWizard({ cupId: 'utkast' });
    await next();
    expect(mockPrevent.enabled).toBe(true);
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft({ status: 'active' }) });
    await act(async () => fireForeground());
    expect(screen.getByTestId('create-cup-locked')).toBeTruthy();
    expect(mockPrevent.enabled).toBe(false);
  });

  it('den som ikke styrer cupen: en setning, uten «Prøv igjen»', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: false, reason: 'not_manager' });
    await renderWizard({ cupId: 'utkast' });
    expect(screen.getByTestId('create-cup-failed')).toHaveTextContent('Det er arrangøren som setter opp cupen.');
    expect(screen.queryByTestId('create-cup-retry')).toBeNull();
  });

  it('uten nett: «Prøv igjen»', async () => {
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: false, reason: 'offline' });
    await renderWizard({ cupId: 'utkast' });
    expect(screen.getByTestId('create-cup-retry')).toBeTruthy();
  });
});

const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

// Serveren skriver hele planen og hele lista med sidepoeng, og veiviseren ligger levende
// i lomma mens en annen arrangør retter på nettet.
describe('oppsettet er endret av en annen imens', () => {
  const CHANGED = 'Oppsettet er endret av en annen. Se gjennom det, og trykk «Neste» igjen.';
  const theirs = (over: Partial<AppCupSetupView>) => (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft(over) });
  const newTime = { plan: { ...draft().plan!, teeOffAt: '2030-06-15T12:00:00+00:00' } };
  const twoAwards: AppCupSetupView['sideAwards'] = [...draft().sideAwards, { kind: 'ld', holeNumber: 3, points: 1, winnerCount: 1 }];
  // Linja for tid finnes bare når starttiden er på.
  const teeOffOn = () => screen.queryByTestId('create-teeoff-line') !== null;
  const hole = (row: number) => screen.getByTestId(`create-cup-award-hole-lagret-${row}`).props.value as string;

  it('et urørt steg sendes ikke, heller ikke etter «tilbake»', async () => {
    await renderWizard({ cupId: 'utkast' });
    await next();
    await next();
    expect(screen.getByTestId('players-body')).toBeTruthy();
    await back();
    await next();
    expect(saveCupPlan).not.toHaveBeenCalled();
    expect(saveCupSideAwards).not.toHaveBeenCalled();
  });

  it('banen er slettet etter at planen ble lagret: steget sendes, og serveren sier hva som mangler', async () => {
    const { plan } = draft();
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: true, view: draft({ plan: { ...plan!, courseId: null, teeBoxId: null } }) });
    await renderWizard({ cupId: 'utkast' });
    await next();
    expect(saveCupPlan).toHaveBeenCalledTimes(1);
  });

  it('appen våkner: urørte steg får det nye, og et felt du har endret, står', async () => {
    await renderWizard({ cupId: 'utkast' });
    expect(teeOffOn()).toBe(false);
    theirs(newTime);
    await wake();
    expect(teeOffOn()).toBe(true);

    await next();
    await touchAwards();
    theirs({ ...newTime, sideAwards: twoAwards });
    await wake();
    expect(hole(0)).toBe('9');
    expect(screen.queryByTestId('create-cup-award-hole-lagret-1')).toBeNull();
  });

  it('planen: endret begge steder lagres ikke. Feltene fylles på nytt, og det står hvorfor', async () => {
    await renderWizard({ cupId: 'utkast' });
    await touchPlan();
    theirs({ plan: { ...draft().plan!, presetId: 'tilpasset', customSessions: ['singles_matchplay'] } });
    await next();
    expect(saveCupPlan).not.toHaveBeenCalled();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent(CHANGED);
    expect(spoken).toHaveBeenLastCalledWith(CHANGED);
    expect(screen.getByTestId('create-cup-preset-tilpasset')).toBeTruthy();
    expect(teeOffOn()).toBe(false);
    await next();
    expect(screen.getByTestId('create-cup-awards')).toBeTruthy();
  });

  it('sidepoengene: det samme', async () => {
    await renderWizard({ cupId: 'utkast' });
    await next();
    await touchAwards();
    theirs({ sideAwards: twoAwards });
    await next();
    expect(saveCupSideAwards).not.toHaveBeenCalled();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent(CHANGED);
    expect([hole(0), hole(1)]).toEqual(['7', '3']);
  });

  it('din egen lagring er ikke en annens endring', async () => {
    await renderWizard({ cupId: 'utkast' });
    await next();
    await touchAwards('9');
    await next();
    theirs({ sideAwards: [{ kind: 'ctp', holeNumber: 9, points: 1, winnerCount: 2 }] });
    await back();
    await touchAwards('11');
    await next();
    expect(saveCupSideAwards).toHaveBeenCalledTimes(2);
    expect(saveCupSideAwards).toHaveBeenLastCalledWith('utkast', [expect.objectContaining({ holeNumber: 11 })]);
  });

  describe('lagret, men svaret kom ikke fram', () => {
    const noAnswer = { ok: false, reason: 'network' };
    const planWithTime = () => (saveCupPlan as jest.Mock).mock.lastCall![1] as NonNullable<AppCupSetupView['plan']>;
    const toggle = (on: boolean) => fireEvent(screen.getByTestId('create-teeoff-toggle'), 'valueChange', on);
    const awardsOn = (holeNumber: number): Partial<AppCupSetupView> => ({ sideAwards: [{ kind: 'ctp', holeNumber, points: 1, winnerCount: 2 }] });

    it('planen satt tilbake til det den var: den sendes likevel', async () => {
      await renderWizard({ cupId: 'utkast' });
      await touchPlan();
      (saveCupPlan as jest.Mock).mockResolvedValueOnce(noAnswer);
      await next();
      theirs({ plan: planWithTime() });
      await toggle(false);
      await next();
      expect(saveCupPlan).toHaveBeenCalledTimes(2);
      expect(planWithTime().teeOffAt).toBeNull();
      expect(screen.getByTestId('create-cup-awards')).toBeTruthy();
    });

    it('appen våkner etterpå: valget ditt byttes ikke', async () => {
      await renderWizard({ cupId: 'utkast' });
      await touchPlan();
      (saveCupPlan as jest.Mock).mockResolvedValueOnce(noAnswer);
      await next();
      theirs({ plan: planWithTime() });
      await toggle(false);
      await wake();
      expect(teeOffOn()).toBe(false);
    });

    it('sidepoengene: det serveren har, er ditt eget, også etter to forsøk uten svar', async () => {
      await renderWizard({ cupId: 'utkast' });
      await next();
      (saveCupSideAwards as jest.Mock).mockResolvedValueOnce(noAnswer).mockResolvedValueOnce(noAnswer);
      await touchAwards('9');
      await next();
      theirs(awardsOn(9));
      await touchAwards('10');
      await next();
      await touchAwards('11');
      await next();
      expect(saveCupSideAwards).toHaveBeenLastCalledWith('utkast', [expect.objectContaining({ holeNumber: 11 })]);
      expect(screen.queryByTestId('create-cup-error')).toBeNull();
    });

    it('serveren sa nei: det er ikke lagret, og steget satt tilbake går videre', async () => {
      await renderWizard({ cupId: 'utkast' });
      await touchPlan();
      (saveCupPlan as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'plan_tee_off_past' });
      await next();
      await toggle(false);
      await next();
      expect(saveCupPlan).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('create-cup-awards')).toBeTruthy();
    });

    it('hjulet stoppet mens planen ble lagret: du blir stående, det står hvorfor, og neste trykk sender den nye tiden', async () => {
      await renderWizard({ cupId: 'utkast' });
      await touchPlan();
      await fireEvent.press(screen.getByTestId('create-teeoff-line'));
      await fireEvent.press(screen.getByTestId('create-teeoff-time'));
      let answer = (_: { ok: true }) => {};
      (saveCupPlan as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await next();
      const at = new Date(2030, 0, 1, 14, 35);
      await fireEvent(screen.getByTestId('create-teeoff-wheel'), 'valueChange', {}, at);
      const sent = planWithTime();
      await act(async () => answer({ ok: true }));
      expect(screen.getByTestId('create-cup-plan')).toBeTruthy();
      expect(screen.getByTestId('create-cup-error')).toHaveTextContent(
        'Du endret cup-starten mens oppsettet ble lagret. Trykk «Neste» igjen, så lagres den nye tiden.',
      );
      theirs({ plan: sent });
      await next();
      expect(screen.queryByTestId('create-cup-error')).toBeNull();
      expect(saveCupPlan).toHaveBeenCalledTimes(2);
      expect(new Date(planWithTime().teeOffAt!).getHours()).toBe(14);
      expect(screen.getByTestId('create-cup-awards')).toBeTruthy();
    });

    it('en annens endring etterpå stopper fortsatt', async () => {
      await renderWizard({ cupId: 'utkast' });
      await next();
      (saveCupSideAwards as jest.Mock).mockResolvedValueOnce(noAnswer);
      await touchAwards('9');
      await next();
      theirs(awardsOn(3));
      await next();
      expect(saveCupSideAwards).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('create-cup-error')).toHaveTextContent(CHANGED);
      expect(hole(0)).toBe('3');
    });
  });

  it('feiler lesingen rett før lagring, lagres ingenting', async () => {
    await renderWizard({ cupId: 'utkast' });
    await touchPlan();
    (fetchCupSetup as jest.Mock).mockResolvedValue({ ok: false, reason: 'offline' });
    await next();
    expect(saveCupPlan).not.toHaveBeenCalled();
    expect(screen.getByTestId('create-cup-error')).toHaveTextContent(/trenger nett/);
    expect(teeOffOn()).toBe(true);
  });
});
