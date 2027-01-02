// #3097 PR 6: kvitteringen etter «Publiser» som skjerm (Type C).
//
// Reglene for hvem som står på linja og om runden har en lenke er nettets
// (`lib/games/publishReceipt.ts`, `isPubliclyViewable`) og testes der. Her låses
// det skjermen svarer for: tittelen, linja, kortet, at delingsknappene står bare
// med en offentlig lenke, at lenka er nettets, kopieringen, «Gå til spillet» og
// en runde som alt er i gang («Nå», PR 4).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Share, StyleSheet } from 'react-native';
import type { GameReceipt, GameReceiptResult } from '../data/gameReceipt';
import type { ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { stackNavigation } from '../test/stackNavigation';
import { GameReady } from './GameReady';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('../data/gameReceipt', () => ({ fetchGameReceipt: jest.fn(async () => mockLoad) }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    require('react').useEffect(callback, [callback]);
  },
}));

const { fetchGameReceipt } = jest.requireMock('../data/gameReceipt') as { fetchGameReceipt: jest.Mock };
const setStringAsync = Clipboard.setStringAsync as jest.Mock;

const GAME_ID = 'g-new';
const player = (userId: string, name: string | null, extra: { isGuest?: boolean; withdrawn?: boolean } = {}) => ({
  user_id: userId,
  withdrawn_at: extra.withdrawn ? '2026-12-18T10:00:00.000Z' : null,
  users: { name, nickname: null, is_guest: extra.isGuest === true },
});

function receipt(overrides: Partial<GameReceipt> = {}): GameReceipt {
  return {
    gameId: GAME_ID,
    name: 'Fredagsrunden',
    status: 'scheduled',
    gameMode: 'stableford',
    modeConfig: { kind: 'stableford', team_size: 1 },
    scheduledTeeOffAt: '2026-12-19T09:20:00.000Z',
    createdBy: 'me',
    shortId: 'abcd1234',
    registrationMode: 'open',
    signupsClosedAt: null,
    signupDeadline: null,
    courseName: 'Losby Golfklubb',
    teeName: 'Gul',
    players: [
      player('me', 'Jørgen Arrangør'),
      player('p1', 'Marte Moe'),
      player('p2', 'Jonas Berg'),
      player('p3', 'Anders Lie'),
      player('p4', 'Kari Dahl'),
      player('guest', 'Gjest Gjestesen', { isGuest: true }),
      player('gone', 'Per Trukket', { withdrawn: true }),
    ],
    emailInvites: 0,
    ...overrides,
  };
}

let mockLoad: GameReceiptResult = { ok: true, receipt: receipt() };

/** Kvitteringen rendret. `waitFor` er det testen venter på før den går videre. */
async function renderReady(waitFor = 'game-ready-screen', emailInvites?: { sent: number; refused: string[]; unknown: string[] }) {
  const params = { gameId: GAME_ID, ...(emailInvites && { emailInvites }) };
  const navigation = stackNavigation([{ name: 'Home' }, { name: 'GameReady', params }]);
  const props = { navigation, route: { key: 'ready', name: 'GameReady', params } };
  await render(
    <SessionProvider value={{ userId: 'me', email: 'arrangor@example.test' }}>
      <GameReady {...(props as unknown as ScreenProps<'GameReady'>)} />
    </SessionProvider>,
  );
  await screen.findByTestId(waitFor);
  return navigation;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLoad = { ok: true, receipt: receipt() };
});

describe('kvitteringen', () => {
  it('viser «✓ {navn} er klar», hvem som fikk invitasjonen, og kortet bare til lesing', async () => {
    await renderReady();
    expect(fetchGameReceipt).toHaveBeenCalledWith(GAME_ID);
    expect(screen.getByLabelText('Publisert')).toBeTruthy();
    // #3199: sirkelen er 56 høy og linja 32, så haken må ikke vokse forbi 1,75.
    expect(screen.getByText('✓').props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.75);
    expect(screen.getByTestId('game-ready-title')).toHaveTextContent('Fredagsrunden er klar');
    // Ikke arrangøren, ikke gjesten, ikke den som trakk seg. Tre fornavn, så «én til».
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent(
      'Marte, Jonas, Anders og én til har fått invitasjonen.',
    );
    expect(screen.getByTestId('ready-invitation-name')).toHaveTextContent('Fredagsrunden');
    expect(screen.getByTestId('ready-invitation')).toHaveTextContent(/Losby Golfklubb · Gul tee · Stableford/);
    // Kortet er til lesing: ikke noe felt og ikke noe hint om å endre navnet.
    expect(screen.queryByTestId('create-name')).toBeNull();
    expect(screen.queryByTestId('ready-name-hint')).toBeNull();
  });

  it('e-postinvitasjonene står sist på linja', async () => {
    mockLoad = { ok: true, receipt: receipt({ players: [player('me', 'Jørgen'), player('p1', 'Marte Moe')], emailInvites: 2 }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent('Marte og 2 på e-post har fått invitasjonen.');
  });

  it('ingen invitert: linja peker på lenka når runden har en', async () => {
    mockLoad = { ok: true, receipt: receipt({ players: [player('me', 'Jørgen')] }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent(
      'Ingen er invitert ennå. Del lenka, så kan gjengen melde seg på.',
    );
  });

  it('viser «Prøv igjen» når runden ikke kom, og et nytt forsøk viser kvitteringen', async () => {
    mockLoad = { ok: false, reason: 'load_failed' };
    await renderReady('game-retry');
    mockLoad = { ok: true, receipt: receipt() };
    await fireEvent.press(screen.getByTestId('game-retry'));
    expect(await screen.findByTestId('game-ready-title')).toBeTruthy();
  });

  it('en runde som er borte, sier det uten «Prøv igjen»', async () => {
    mockLoad = { ok: false, reason: 'not_found' };
    await renderReady('game-not-found');
    expect(screen.queryByTestId('game-retry')).toBeNull();
  });
});

// #3199: runden er publisert, men en e-postinvitasjon gikk ikke ut.
describe('e-postinvitasjonene som ikke gikk ut', () => {
  const both = { sent: 1, refused: ['anna@eksempel.no'], unknown: ['bo@eksempel.no'] };
  const shown = () => screen.queryAllByTestId('game-ready-email-invites').map((line) => line.props.children);

  it('planlagt runde: én linje for hver av de to, og runden er fortsatt klar', async () => {
    await renderReady('game-ready-screen', both);
    expect(screen.getByTestId('game-ready-title')).toHaveTextContent('Fredagsrunden er klar');
    expect(shown()).toEqual([
      'Invitasjonen til anna@eksempel.no gikk ikke ut. Åpne runden og send den på nytt.',
      'Vi vet ikke om invitasjonen til bo@eksempel.no gikk ut. Åpne runden, trykk «Legg til spiller» og så «Inviter på nettsiden» for å se hvem som er invitert.',
    ]);
  });

  it('startet runde: ingen linje ber deg sende på nytt', async () => {
    mockLoad = { ok: true, receipt: receipt({ status: 'active' }) };
    await renderReady('game-ready-screen', both);
    expect(shown()).toEqual([
      'Invitasjonen til anna@eksempel.no gikk ikke ut. Runden har startet, så du kan ikke sende den på nytt.',
      'Vi vet ikke om invitasjonen til bo@eksempel.no gikk ut.',
    ]);
  });

  it('«Nå», men starten feilet: runden står som planlagt, og du kan sende på nytt', async () => {
    // Klokka for start er passert. Statusen avgjør, ikke tiden og ikke det du trykket.
    mockLoad = { ok: true, receipt: receipt({ status: 'scheduled', scheduledTeeOffAt: '2026-01-01T10:00:00.000Z' }) };
    await renderReady('game-ready-screen', { sent: 0, refused: ['anna@eksempel.no'], unknown: [] });
    expect(shown()).toEqual(['Invitasjonen til anna@eksempel.no gikk ikke ut. Åpne runden og send den på nytt.']);
  });

  it('linja brytes og følger skriften: ikke kuttet, og uten tak', async () => {
    await renderReady('game-ready-screen', { sent: 0, refused: [`${'lang'.repeat(15)}@eksempel.no`], unknown: [] });
    const line = screen.getByTestId('game-ready-email-invites');
    expect(line.props.numberOfLines).toBeUndefined();
    expect(line.props.maxFontSizeMultiplier).toBeUndefined();
  });

  // The stored rows can have the one nobody knows about: 2 here, and 1 is known to be out.
  describe('den vanlige linja teller bare dem vi vet gikk ut', () => {
    const only = (emailInvites: number) => ({ ok: true as const, receipt: receipt({ players: [], emailInvites }) });

    it('én sendt, én avvist og én ukjent', async () => {
      mockLoad = only(2);
      await renderReady('game-ready-screen', both);
      expect(screen.getByTestId('game-ready-line')).toHaveTextContent('Én har fått invitasjonen på e-post.');
      expect(shown()).toHaveLength(2);
    });

    it('sammen med navnene på lista', async () => {
      mockLoad = { ok: true, receipt: receipt({ emailInvites: 2 }) };
      await renderReady('game-ready-screen', both);
      expect(screen.getByTestId('game-ready-line')).toHaveTextContent(/ og én på e-post har fått invitasjonen\.$/);
    });

    it.each(['open', 'invite_only'] as const)('bare ukjente (%s): ingen linje sier at ingen er invitert', async (registrationMode) => {
      mockLoad = { ok: true, receipt: receipt({ players: [], emailInvites: 1, registrationMode }) };
      await renderReady('game-ready-screen', { sent: 0, refused: [], unknown: ['bo@eksempel.no'] });
      expect(screen.queryByTestId('game-ready-line')).toBeNull();
      expect(shown()).toHaveLength(1);
    });

    it('alle avvist: da er det sant at ingen er invitert', async () => {
      mockLoad = only(0);
      await renderReady('game-ready-screen', { sent: 0, refused: ['anna@eksempel.no'], unknown: [] });
      expect(screen.getByTestId('game-ready-line')).toHaveTextContent(/^Ingen er invitert ennå\./);
    });

    it('uten problemer teller linja de lagrede, som før', async () => {
      mockLoad = only(2);
      await renderReady();
      expect(screen.getByTestId('game-ready-line')).toHaveTextContent('2 har fått invitasjonen på e-post.');
    });
  });

  it('gikk alle ut, står det ingenting', async () => {
    await renderReady();
    expect(shown()).toEqual([]);
  });
});

describe('delingsknappene', () => {
  it('står med åpen påmelding, og lenka er nettets (`signupShareUrl`)', async () => {
    await renderReady();
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    expect(screen.getByTestId('game-ready-share')).toHaveTextContent('Del i gruppechatten');
    expect(screen.getByTestId('game-ready-copy')).toHaveTextContent('Kopier lenke');

    await fireEvent.press(screen.getByTestId('game-ready-share'));
    expect(spy).toHaveBeenCalledWith({ message: expect.stringContaining('https://tornygolf.no/pamelding/abcd1234') });
    expect(spy.mock.calls[0]![0].message).toMatch(/^Bli med på Fredagsrunden, /);
    spy.mockRestore();

    await fireEvent.press(screen.getByTestId('game-ready-copy'));
    expect(setStringAsync).toHaveBeenCalledWith('https://tornygolf.no/pamelding/abcd1234');
    expect(screen.getByTestId('game-ready-copy')).toHaveTextContent('Kopiert');
  });

  it('står med godkjenning av påmeldinger', async () => {
    mockLoad = { ok: true, receipt: receipt({ registrationMode: 'manual_approval' }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-share')).toBeTruthy();
  });

  it.each([
    ['«Bare de jeg inviterer»', { registrationMode: 'invite_only' as const }],
    ['stengt påmelding', { signupsClosedAt: '2026-12-18T08:00:00.000Z' }],
    ['passert frist', { signupDeadline: '2020-01-01T08:00:00.000Z' }],
  ])('står ikke ved %s', async (_label, overrides) => {
    mockLoad = { ok: true, receipt: receipt(overrides) };
    await renderReady();
    expect(screen.queryByTestId('game-ready-share')).toBeNull();
    expect(screen.queryByTestId('game-ready-copy')).toBeNull();
    expect(screen.getByTestId('game-ready-go-to-game')).toBeTruthy();
  });

  it('en kopiering som feiler, sier det', async () => {
    setStringAsync.mockRejectedValueOnce(new Error('nei'));
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await renderReady();
    await fireEvent.press(screen.getByTestId('game-ready-copy'));
    expect(screen.getByTestId('game-ready-copy-failed')).toHaveTextContent('Fikk ikke kopiert lenka. Prøv igjen.');
    expect(screen.getByTestId('game-ready-copy')).toHaveTextContent('Kopier lenke');
    error.mockRestore();
  });
});

describe('knappene (#3097 tillegg 5, punkt 9)', () => {
  const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
  const textStyle = (id: string) => StyleSheet.flatten(within(screen.getByTestId(id)).getByText(/./).props.style);

  it('har én hovedknapp, og «Del» og «Kopier lenke» er like store, rolige knapper', async () => {
    await renderReady();
    const share = flat('game-ready-share');
    const copy = flat('game-ready-copy');
    // Like store: samme høyde, bredde (flex), skriftstørrelse og ramme.
    expect(share.minHeight).toBe(copy.minHeight);
    expect(share.flex).toBe(copy.flex);
    expect(share.borderWidth).toBe(copy.borderWidth);
    expect(share.backgroundColor).toBe(copy.backgroundColor);
    expect(textStyle('game-ready-share').fontSize).toBe(textStyle('game-ready-copy').fontSize);
    expect(textStyle('game-ready-share').fontFamily).toBe(textStyle('game-ready-copy').fontFamily);

    // Én hovedknapp: bare «Gå til spillet» er fylt med hovedfargen.
    const primary = flat('game-ready-go-to-game');
    expect(primary.backgroundColor).toBeTruthy();
    expect(share.backgroundColor).not.toBe(primary.backgroundColor);
    expect(copy.backgroundColor).not.toBe(primary.backgroundColor);
    expect(primary.minHeight).toBeGreaterThan(share.minHeight as number);
    // De to rolige står på samme rad som søsken, hovedknappen under.
    const row = screen.getByTestId('game-ready-share').parent;
    expect(row).toBe(screen.getByTestId('game-ready-copy').parent);
    expect(row).not.toBe(screen.getByTestId('game-ready-go-to-game').parent);
  });

  // Eierens valg 19.12 (C): ingen invitert ennå, så er delingen det første å gjøre.
  it('ingen invitert ennå: «Del i gruppechatten» er hovedknappen, «Kopier lenke» og «Gå til spillet» er like, rolige', async () => {
    mockLoad = { ok: true, receipt: receipt({ players: [player('me', 'Jørgen')] }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent(/Ingen er invitert ennå\. Del lenka/);
    const share = flat('game-ready-share');
    const copy = flat('game-ready-copy');
    const go = flat('game-ready-go-to-game');
    // Delingen er hovedknappen (fylt, høy); de to andre er rolige og like store.
    expect(share.backgroundColor).toBeTruthy();
    expect(copy.backgroundColor).not.toBe(share.backgroundColor);
    expect(go.backgroundColor).not.toBe(share.backgroundColor);
    expect(share.minHeight).toBeGreaterThan(copy.minHeight as number);
    expect(copy.minHeight).toBe(go.minHeight);
    expect(copy.flex).toBe(go.flex);
    expect(copy.borderWidth).toBe(go.borderWidth);
    expect(copy.backgroundColor).toBe(go.backgroundColor);
    expect(textStyle('game-ready-copy').fontSize).toBe(textStyle('game-ready-go-to-game').fontSize);
    // De to rolige står på samme rad, hovedknappen utenfor raden.
    const row = screen.getByTestId('game-ready-copy').parent;
    expect(row).toBe(screen.getByTestId('game-ready-go-to-game').parent);
    expect(row).not.toBe(screen.getByTestId('game-ready-share').parent);
  });

  it.each([
    ['åpen', 'Bo Strand og Bo Vik er med i runden. Del lenka, så kan flere melde seg på.', true],
    ['bare inviterte', 'Bo Strand og Bo Vik er med i runden.', false],
  ])('bare gjester, %s påmelding: linja sier hvem som er med, og «Gå til spillet» er hovedknappen (#3199)', async (_case, line, link) => {
    const players = [
      player('me', 'Jørgen'),
      player('g1', 'Bo Strand', { isGuest: true }),
      player('g2', 'Bo Vik', { isGuest: true }),
      player('g3', 'Cato Moen', { isGuest: true, withdrawn: true }),
    ];
    mockLoad = { ok: true, receipt: receipt({ players, registrationMode: link ? 'open' : 'invite_only' }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent(line);
    expect(screen.queryByTestId('game-ready-share') !== null).toBe(link);
    expect(flat('game-ready-go-to-game').minHeight).toBeGreaterThan(44);
  });

  it('«Gå til spillet» og «Kopier lenke» gjør det samme når ingen er invitert som ellers', async () => {
    mockLoad = { ok: true, receipt: receipt({ players: [player('me', 'Jørgen')] }) };
    const navigation = await renderReady();
    await fireEvent.press(screen.getByTestId('game-ready-go-to-game'));
    expect(navigation.replace).toHaveBeenCalledWith('GameHome', { gameId: GAME_ID });
  });

  it('uten lenke står bare hovedknappen', async () => {
    mockLoad = { ok: true, receipt: receipt({ registrationMode: 'invite_only' }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-go-to-game')).toBeTruthy();
    expect(screen.queryByTestId('game-ready-share')).toBeNull();
    expect(screen.queryByTestId('game-ready-copy')).toBeNull();
  });
});

describe('«Gå til spillet» og en runde i gang', () => {
  // Orkestratorens valg 19.12: spillet erstatter kvitteringen, så «… er klar»
  // aldri dukker opp igjen når du går tilbake fra en runde.
  it('«Gå til spillet» bytter kvitteringen ut med spillet', async () => {
    const navigation = await renderReady();
    expect(screen.getByTestId('game-ready-go-to-game')).toHaveTextContent('Gå til spillet');
    await fireEvent.press(screen.getByTestId('game-ready-go-to-game'));
    expect(navigation.replace).toHaveBeenCalledWith('GameHome', { gameId: GAME_ID });
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('en runde startet med «Nå» viser kvitteringen uten lenke å dele', async () => {
    mockLoad = { ok: true, receipt: receipt({ status: 'active', registrationMode: 'invite_only' }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-title')).toHaveTextContent('Fredagsrunden er klar');
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent(
      'Marte, Jonas, Anders og én til har fått invitasjonen.',
    );
    expect(screen.getByTestId('ready-invitation')).toBeTruthy();
    expect(screen.queryByTestId('game-ready-share')).toBeNull();
    expect(screen.queryByTestId('game-ready-copy')).toBeNull();
    expect(screen.getByTestId('game-ready-go-to-game')).toBeTruthy();
  });

  it('en runde i gang uten invitasjoner peker til spillet, ikke til en lenke', async () => {
    mockLoad = { ok: true, receipt: receipt({ status: 'active', registrationMode: 'open', players: [player('me', 'J')] }) };
    await renderReady();
    expect(screen.getByTestId('game-ready-line')).toHaveTextContent(
      'Ingen er invitert ennå. Gå til spillet for å legge til spillere.',
    );
    expect(screen.queryByTestId('game-ready-share')).toBeNull();
  });
});
