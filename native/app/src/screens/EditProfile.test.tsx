// native/app/src/screens/EditProfile.test.tsx
// Native #1906: den ene render-testen (Type C) for profil-skjemaet.
//
// Setningene er dekket av `lib/profileCopy.test.ts` (paritet mot webbens
// `messages/no.json`), status → feilkode av `data/profile.test.ts`, og selve
// valideringsregelen av `lib/users/profileInput.test.ts` i repo-rota. Ingenting
// av det gjentas her: testen leser copyen gjennom den samme funksjonen skjermen
// bruker, og den asserterer ikke et eneste tallformat.
//
// Det som blir igjen er koblingene bare en render kan bekrefte:
//
//  1. **«Lagre» er død til noe faktisk er endret.** Uten den porten kan en
//     spiller som bare åpnet skjemaet trykke lagre og få handicapets
//     ferskhets-stempel flyttet uten å ha ment noe med det.
//  2. **Plusshandicap sendes som magnitude + flagg**, aldri som et negativt
//     tall. Det er hele grunnen til at feltet har en «+»-knapp: sender vi
//     fortegnet i tallet OG flagget, blir verdien snudd to ganger — nøyaktig
//     feilen som ga fem slag for mye i tre aktive kamper i Ryder Cup 2026.
//  3. **En feilkode fra serveren blir en setning ved knappen**, og lagringen
//     navigerer ingen steder.
//  4. **En vellykket lagring går tilbake med kvitteringen**, som er det rommet
//     leser for å vise banneret og hente raden på nytt.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { fetchOwnProfile, readBeforeSave, saveProfile } from '../data/profile';
import { blockedWordLine } from '../lib/moderationCopy';
import { PROFILE_TEXT, describeProfileSaveFailure } from '../lib/profileCopy';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { fireForeground } from '../test/syncTriggersMock';
import { EditProfile, asGender, asLevel } from './EditProfile';
import { setBottomInset, bottomPadding } from '../test/safeAreaMock';

// `mock`-prefiks kreves: bare navn som starter med «mock» slipper inn i en
// heist jest.mock-fabrikk.
const mockMe = 'user-me';
const mockEmail = 'spiller@example.com';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../session', () => ({
  useSession: () => ({ userId: mockMe, email: mockEmail }),
}));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../data/profile', () => ({
  fetchOwnProfile: jest.fn(),
  readBeforeSave: jest.fn(),
  saveProfile: jest.fn(),
}));

const fetchOwnProfileMock = fetchOwnProfile as jest.Mock;
const readBeforeSaveMock = readBeforeSave as jest.Mock;
const saveProfileMock = saveProfile as jest.Mock;

// Lesingen før lagring gir samme rad som skjermen, til en test sier noe annet.
beforeEach(() => {
  readBeforeSaveMock.mockReset();
  readBeforeSaveMock.mockImplementation(async (userId: string) => ({ ok: true, profile: await fetchOwnProfile(userId) }));
});

const goBack = jest.fn();
// #2746: rommet ligger under skjemaet, så Lagre går tilbake dit.
const nav = stackNavigation([{ name: 'Home' }, { name: 'Profile' }, { name: 'EditProfile' }]);
const { navigate } = nav;

// Lagret −1,5 = plusshandicap 1,5. Feltet skal vise magnituden, «+»-knappen
// bærer fortegnet, og det er de to som skal ut på tråden.
const STORED_HCP = -1.5;
const MY_NAME = 'Jørgen Larssen';
const NEW_NAME = 'Jørgen L. Larssen';

/** Rendrer skjemaet og venter til raden har landet i feltene. */
async function renderScreen(routeParams: { returnTo?: 'CreateGame' } | undefined = undefined) {
  await render(
    <EditProfile
      {...({
        navigation: { ...nav, goBack, isFocused: () => true },
        // Navigatoren sender ALLTID `route`; fikstur uten den er ikke et
        // scenario appen kan havne i.
        route: { params: routeParams },
      } as unknown as ScreenProps<'EditProfile'>)}
    />,
  );
  await screen.findByTestId('edit-profile-name');
}

describe('EditProfile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fetchOwnProfileMock.mockResolvedValue({
      name: MY_NAME,
      nickname: null,
      hcpIndex: STORED_HCP,
      handicapUpdatedAt: new Date().toISOString(),
      gender: 'mens',
      level: 'normal',
    });
  });

  // #1954 D3: med tre knapper på Android ligger navigasjonslinja over bunnen av
  // skjermen. Innholdet skal ende over den, med samme luft som før.
  it('legger systemlinja til bunnluften', async () => {
    setBottomInset(48);
    try {
      await renderScreen();
      expect(bottomPadding('edit-profile-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  // Kontrollrunden på #2624: varianten når profilen ikke kunne hentes.
  it('profilen kom ikke: luften under står også over systemlinja', async () => {
    fetchOwnProfileMock.mockRejectedValueOnce(new Error('nett'));
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    setBottomInset(48);
    try {
      await render(
        <EditProfile
          {...({
            navigation: { navigate: jest.fn(), goBack: jest.fn() },
            route: { params: undefined },
          } as unknown as ScreenProps<'EditProfile'>)}
        />,
      );
      await screen.findByTestId('edit-profile-load-error');
      expect(bottomPadding('edit-profile-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
      quiet.mockRestore();
    }
  });

  it('profilen kom ikke: «Prøv igjen» henter den på nytt', async () => {
    fetchOwnProfileMock.mockRejectedValueOnce(new Error('nett'));
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await render(
        <EditProfile
          {...({
            navigation: { navigate: jest.fn(), goBack: jest.fn() },
            route: { params: undefined },
          } as unknown as ScreenProps<'EditProfile'>)}
        />,
      );
      await fireEvent.press(await screen.findByTestId('edit-profile-retry'));
      expect(await screen.findByTestId('edit-profile-save')).toBeTruthy();
      expect(screen.queryByTestId('edit-profile-load-error')).toBeNull();
      expect(fetchOwnProfileMock).toHaveBeenCalledTimes(2);
    } finally {
      quiet.mockRestore();
    }
  });

  // Kontrollrunden på #2624: med tastaturet oppe dekker tastaturet systemlinja,
  // og luften for linja skal ikke legges til i tillegg (som RejectSheet).
  it('dropper luften for systemlinja mens tastaturet er oppe', async () => {
    const listeners: Record<string, () => void> = {};
    const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: () => void) => {
      listeners[event] = cb;
      return { remove: () => undefined };
    }) as unknown as typeof Keyboard.addListener);
    setBottomInset(48);
    try {
      await renderScreen();
      expect(bottomPadding('edit-profile-screen')).toBe(20 + 48);
      await act(async () => listeners.keyboardWillShow?.());
      expect(bottomPadding('edit-profile-screen')).toBe(20);
    } finally {
      setBottomInset(0);
      spy.mockRestore();
    }
  });

  it('krever en endring, sender magnitude + plusshake, og sier fra når ruta avviser', async () => {
    await renderScreen();

    // Ingenting er rørt: knappen er død, og linja under sier hvorfor — ellers
    // leser en grå knapp som at appen er i stykker.
    expect(screen.getByTestId('edit-profile-save')).toBeDisabled();
    expect(screen.getByTestId('edit-profile-save-hint')).toHaveTextContent(
      PROFILE_TEXT.saveHint,
    );

    // `fireEvent` er asynkron i RNTL 14 — uten `await` er state-oppdateringen
    // ikke landet når neste linje leser knappen, og testen ville feilet på en
    // knapp som i virkeligheten er trykkbar.
    await fireEvent.changeText(screen.getByTestId('edit-profile-name'), NEW_NAME);
    expect(screen.getByTestId('edit-profile-save')).toBeEnabled();
    expect(screen.queryByTestId('edit-profile-save-hint')).toBeNull();

    // Ruta avviser. Skjermen viser setningen koden hører til og blir stående.
    saveProfileMock.mockResolvedValue({ ok: false, reason: 'hcp_invalid' });
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => {
      expect(saveProfileMock).toHaveBeenCalled();
    });

    // Kallet, felt for felt. `hcpIndex` er magnituden som streng og `hcpPlus`
    // bærer fortegnet — et negativt tall her ville blitt snudd én gang til av
    // parseren. Tomt kallenavn går som `null`, ikke som tom streng.
    expect(saveProfileMock).toHaveBeenCalledWith({
      name: NEW_NAME,
      nickname: null,
      hcpIndex: '1,5',
      hcpPlus: true,
      gender: 'mens',
      level: 'normal',
    });

    expect(screen.getByTestId('edit-profile-error')).toHaveTextContent(
      describeProfileSaveFailure('hcp_invalid'),
    );
    // Et avslag er ikke en lagring: rommet skal ikke få en kvittering.
    expect(nav.popTo).not.toHaveBeenCalled();
    // Og knappen må være trykkbar igjen — ellers står «Lagrer …» for godt.
    expect(screen.getByTestId('edit-profile-save')).toBeEnabled();

    // Andre forsøk går gjennom, og kvitteringen er det rommet leser for å vise
    // banneret og hente raden på nytt.
    saveProfileMock.mockResolvedValue({ ok: true });
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => {
      expect(nav.popTo).toHaveBeenCalledWith('Profile', { saved: true });
    });
    // Ikke et nytt rom oppå skjemaet du lagret (#2746).
    expect(navigate).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  // #1979: skjemaet nås nå også fra veiviserens siste steg, under merknaden om
  // at din egen profil ikke er fullført (#2441). Uten `returnTo` ville
  // Lagre lagt profil-rommet OPPÅ veiviseren, og arrangøren måtte trykke seg
  // bakover to ganger for å komme til knappen hen var på vei til.
  it('går tilbake til veiviseren i stedet for profil-rommet når den kom derfra', async () => {
    saveProfileMock.mockResolvedValue({ ok: true });
    await renderScreen({ returnTo: 'CreateGame' });

    await fireEvent.changeText(screen.getByTestId('edit-profile-name'), NEW_NAME);
    await fireEvent.press(screen.getByTestId('edit-profile-save'));

    await waitFor(() => {
      expect(goBack).toHaveBeenCalledTimes(1);
    });
    // Ingen kvittering til et rom som ikke er der du skal.
    expect(nav.popTo).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('fjerner feilen når spilleren retter feltet', async () => {
    // Sett i staging-runden: «99» ga «Handicap-index må være et tall mellom 0
    // og 54», og den røde linja ble stående etter at feltet var rettet. En feil
    // som gjelder verdier spilleren nettopp har endret, er ikke sann lenger.
    saveProfileMock.mockResolvedValue({ ok: false, reason: 'hcp_invalid' });
    await renderScreen();

    // `fireEvent` er asynkron i RNTL 14 — uten `await` er state-oppdateringen
    // ikke landet når neste linje leser skjermen.
    await fireEvent.changeText(screen.getByTestId('edit-profile-hcp'), '99');
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => {
      expect(screen.getByTestId('edit-profile-error')).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByTestId('edit-profile-hcp'), '4');
    expect(screen.queryByTestId('edit-profile-error')).toBeNull();
  });
});

// Skjemaet ligger levende under et varsel eller i lomma. Ruta skriver hele raden, så
// et felt spilleren ikke har rørt, skal alltid være det som står i basen nå.
describe('EditProfile: profilen er endret et annet sted', () => {
  const row = (hcpIndex: number) => ({
    name: MY_NAME, nickname: null, hcpIndex, handicapUpdatedAt: new Date().toISOString(), gender: 'mens', level: 'normal',
  });
  const field = (id: string) => screen.getByTestId(id).props.value as string;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchOwnProfileMock.mockReset();
    fetchOwnProfileMock.mockResolvedValue(row(18.4));
    saveProfileMock.mockReset();
    saveProfileMock.mockResolvedValue({ ok: true });
  });

  it('lagrer det nye handicapet når bare kallenavnet er endret, også uten at appen har sovet', async () => {
    await renderScreen();
    fetchOwnProfileMock.mockResolvedValue(row(-1.5));
    await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'Kari');
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => expect(saveProfileMock).toHaveBeenCalledTimes(1));
    expect(saveProfileMock).toHaveBeenCalledWith(expect.objectContaining({ hcpIndex: '1,5', hcpPlus: true, nickname: 'Kari' }));
  });

  it('henter på nytt når appen våkner, og lar det som er skrevet, stå', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'Kari');
    fetchOwnProfileMock.mockResolvedValue(row(14.2));
    await act(async () => fireForeground());
    expect(field('edit-profile-hcp')).toBe('14,2');
    expect(field('edit-profile-nickname')).toBe('Kari');
  });

  it('tallet og plusstegnet er ett felt: et tall som er skrevet, får ikke fortegnet fra basen', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('edit-profile-hcp'), '2');
    fetchOwnProfileMock.mockResolvedValue(row(-1.5));
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => expect(saveProfileMock).toHaveBeenCalledWith(expect.objectContaining({ hcpIndex: '2', hcpPlus: false })));
  });

  it.each(['offline', 'network'] as const)('feiler lesingen rett før lagring (%s), lagres ingenting, og knappen kan trykkes igjen', async (reason) => {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'Kari');
    readBeforeSaveMock.mockResolvedValue({ ok: false, reason });
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => expect(screen.getByTestId('edit-profile-error')).toHaveTextContent(describeProfileSaveFailure(reason)));
    expect(saveProfileMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('edit-profile-save')).toBeEnabled();
  });

  it('mens det lagres, kan ingenting endres: det ville ikke blitt med', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'Kari');
    readBeforeSaveMock.mockReturnValue(new Promise(() => {}));
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    for (const id of ['edit-profile-name', 'edit-profile-nickname', 'edit-profile-hcp']) {
      await fireEvent.changeText(screen.getByTestId(id), '11,5');
      expect(field(id)).not.toBe('11,5');
    }
    for (const id of ['edit-profile-gender-ladies', 'edit-profile-level-senior', 'edit-profile-hcp-plus']) {
      await fireEvent.press(screen.getByTestId(id));
      expect(screen.getByTestId(id)).not.toBeSelected();
    }
  });

  it('en eldre henting som svarer sent, legger ikke det gamle tallet tilbake', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'Kari');
    let late = (_: unknown) => {};
    fetchOwnProfileMock.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await act(async () => fireForeground());
    readBeforeSaveMock.mockResolvedValue({ ok: true, profile: row(11.1) });
    saveProfileMock.mockResolvedValue({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await act(async () => late(row(18.4)));
    expect(field('edit-profile-hcp')).toBe('11,1');
  });

  // Lagringen nådde fram, men svaret gjorde det ikke. `late`: svaret feiler først etter hentingen.
  describe.each([false, true])('svaret på lagringen kom ikke fram (hentingen kom først: %s)', (late) => {
    const saveThenWake = async (now: ReturnType<typeof row>, typed = '14,2') => {
      let fail = (_: unknown) => {};
      await renderScreen();
      await fireEvent.changeText(screen.getByTestId('edit-profile-hcp'), typed);
      saveProfileMock.mockReturnValueOnce(new Promise((resolve) => (fail = resolve)));
      await fireEvent.press(screen.getByTestId('edit-profile-save'));
      fetchOwnProfileMock.mockResolvedValue(now);
      const answer = () => act(async () => fail({ ok: false, reason: 'network' }));
      if (!late) await answer();
      await act(async () => fireForeground());
      if (late) await answer();
    };

    it('en ny henting viser at alt er lagret: feillinja er borte', async () => {
      await saveThenWake(row(14.2));
      expect(screen.queryByTestId('edit-profile-error')).toBeNull();
      expect(screen.getByTestId('edit-profile-save')).toBeDisabled();
    });

    it.each([['14.2', 14.2], ['15,0', 15]])('skrevet «%s», lagret som %s: det er det samme tallet', async (typed, hcp) => {
      await saveThenWake(row(hcp), typed);
      expect(screen.queryByTestId('edit-profile-error')).toBeNull();
      expect(screen.getByTestId('edit-profile-save')).toBeDisabled();
    });

    it('alt er lagret: endres tallet et annet sted etterpå, lagres ikke det gamle over det', async () => {
      await saveThenWake(row(14.2));
      fetchOwnProfileMock.mockResolvedValue(row(11.1));
      await act(async () => fireForeground());
      expect(field('edit-profile-hcp')).toBe('11,1');
      await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'Kari');
      await fireEvent.press(screen.getByTestId('edit-profile-save'));
      await waitFor(() => expect(saveProfileMock).toHaveBeenLastCalledWith(expect.objectContaining({ hcpIndex: '11,1', nickname: 'Kari' })));
    });

    it('noe er ikke lagret: feillinja står, og «Lagre» kan trykkes', async () => {
      await saveThenWake(row(18.4));
      expect(screen.getByTestId('edit-profile-error')).toHaveTextContent(describeProfileSaveFailure('network'));
      expect(screen.getByTestId('edit-profile-save')).toBeEnabled();
    });
  });

  it('feiler en ny henting, står skjemaet', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    await renderScreen();
    fetchOwnProfileMock.mockRejectedValue(new Error('nett'));
    await act(async () => fireForeground());
    expect(field('edit-profile-hcp')).toBe('18,4');
    quiet.mockRestore();
  });
});

describe('EditProfile: ordfilteret (#3019)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fetchOwnProfileMock.mockResolvedValue({
      name: MY_NAME,
      nickname: null,
      hcpIndex: STORED_HCP,
      handicapUpdatedAt: new Date().toISOString(),
      gender: 'mens',
      level: 'normal',
    });
  });

  // Tegning 14: linja står under «Lagre», med feltets navn først.
  it('sender ikke et kallenavn med et ord fra ordlista, og sier hvilket felt', async () => {
    await renderScreen();

    await fireEvent.changeText(screen.getByTestId('edit-profile-nickname'), 'The Wanker');
    await fireEvent.press(screen.getByTestId('edit-profile-save'));

    expect(screen.getByTestId('edit-profile-error')).toHaveTextContent(blockedWordLine('Kallenavnet'));
    expect(saveProfileMock).not.toHaveBeenCalled();
  });

  // Databasen sjekker bare det som endres. Et gammelt kallenavn stopper ikke en
  // lagring av handicapet.
  it('lar et kallenavn som alt står, være i fred', async () => {
    fetchOwnProfileMock.mockResolvedValue({
      name: MY_NAME,
      nickname: 'The Wanker',
      hcpIndex: STORED_HCP,
      handicapUpdatedAt: new Date().toISOString(),
      gender: 'mens',
      level: 'normal',
    });
    saveProfileMock.mockResolvedValue({ ok: true });
    await renderScreen();

    await fireEvent.changeText(screen.getByTestId('edit-profile-hcp'), '4');
    await fireEvent.press(screen.getByTestId('edit-profile-save'));

    await waitFor(() => {
      expect(saveProfileMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe('asGender / asLevel', () => {
  // Raden kommer fra databasen som løse strenger. En verdi chip-radene ikke
  // kjenner ville ellers ligget usynlig i skjemaet og blitt sendt inn igjen ved
  // neste lagring — hvorpå serveren avviste den med en feil spilleren ikke
  // kunne rette, fordi ingen chip så valgt ut.
  it.each([
    ['mens', 'mens'],
    ['ladies', 'ladies'],
    [null, null],
    ['', null],
    ['Mens', null],
    ['annet', null],
  ] as [string | null, string | null][])('asGender(%p) → %p', (raw, expected) => {
    expect(asGender(raw)).toBe(expected);
  });

  it.each([
    ['junior', 'junior'],
    ['normal', 'normal'],
    ['senior', 'senior'],
    [null, 'normal'],
    ['', 'normal'],
    ['veteran', 'normal'],
  ] as [string | null, string][])('asLevel(%p) → %p', (raw, expected) => {
    expect(asLevel(raw)).toBe(expected);
  });
});

// Svaret fra «Lagre» står under knappen, der tastaturet ville dekket det.
it('EditProfile: «Lagre» lukker tastaturet, også når ordfilteret sier nei', async () => {
  fetchOwnProfileMock.mockResolvedValue({
    name: MY_NAME,
    nickname: null,
    hcpIndex: STORED_HCP,
    handicapUpdatedAt: new Date().toISOString(),
    gender: 'mens',
    level: 'normal',
  });
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  try {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('edit-profile-name'), NEW_NAME);
    expect(dismiss).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    expect(dismiss).toHaveBeenCalledTimes(1);
  } finally {
    dismiss.mockRestore();
  }
});
