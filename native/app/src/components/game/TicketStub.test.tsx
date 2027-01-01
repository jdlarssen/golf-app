// #2255: stubben på startbilletten (Type C) — én render per gren.
//
// Hvilken gren som velges, er låst i `gameTicket.test.ts` (`ticketStub`). Her
// låses at hver gren tegner sin testID og at knappene går dit de skal. Gull
// brukes bare på egen seier, og da som ett merke.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert, Dimensions, Linking, StyleSheet } from 'react-native';
import type { TicketStub as TicketStubModel } from '../../lib/gameTicket';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import { PALETTES } from '../../theme';
import { TicketStub } from './TicketStub';
import type { GameBundle } from '../../data/gameBundle';
import { homeBundle, homePlayer } from '../../test/homeFixtures';
import { mixedBundle } from '../../test/mixedRoundFixtures';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
// Venterommet lytter på spillets status; ingen kanal i en render-test.
jest.mock('../../data/realtime', () => ({
  subscribeGameStatus: jest.fn(() => () => undefined),
}));
// Kalendermodulen er native; skjermtesten ser bare svaret (#2255 PR 2).
const mockAddToCalendar = jest.fn();
jest.mock('../../lib/addToCalendar', () => ({
  addToCalendar: (...args: unknown[]) => mockAddToCalendar(...args),
}));

const EVENT = {
  title: 'Klubbmesterskap',
  location: 'Losby Golf',
  startDate: '2026-10-03T07:30:00.000Z',
  endDate: '2026-10-03T12:00:00.000Z',
  notes: 'Gul tee · Stableford',
};

async function renderStub(
  stub: TicketStubModel,
  flightCta: string | null = null,
  calendarEvent: typeof EVENT | null = EVENT,
  runningTotal: string | null = null,
  bundle?: GameBundle,
) {
  const onNavigate = jest.fn();
  const view = await render(
    <TicketStub
      stub={stub}
      gameId="g1"
      courseName="Losby Golf"
      teeOffAt={new Date(Date.now() + 30 * 60_000).toISOString()}
      calendarEvent={calendarEvent}
      runningTotal={runningTotal}
      flightCta={flightCta}
      onChanged={jest.fn()}
      onNavigate={onNavigate}
      bundle={bundle}
    />,
  );
  return { onNavigate, view };
}

// #3174: når setningen vises, er Type A i `lib/games/startHoleNote.test.ts`.
it.each([
  ['skins før start', { kind: 'scheduled', ownTeeOff: null }, { gameMode: 'skins', status: 'scheduled' }, true],
  ['wolf som utkast', { kind: 'draft' }, { gameMode: 'wolf', status: 'draft' }, true],
  ['byttelag før start (#3209)', { kind: 'scheduled', ownTeeOff: null }, { gameMode: 'mixed_round', status: 'scheduled' }, true],
  ['skins med shotgun', { kind: 'scheduled', ownTeeOff: null }, { gameMode: 'skins', status: 'scheduled', startType: 'shotgun' }, false],
  ['stableford før start', { kind: 'scheduled', ownTeeOff: null }, { gameMode: 'stableford', status: 'scheduled' }, false],
] as const)('«Start på hull 1» på billetten, %s', async (_navn, stub, game, shown) => {
  await renderStub(stub, null, null, null, homeBundle({ game, players: [homePlayer({ userId: 'me' })] }));
  expect(screen.queryByText(START_HOLE_NOTE) !== null).toBe(shown);
});

it('trukket av seg selv der spillet ikke lar det angres: ingen knapp som alltid feiler (#2752)', async () => {
  await renderStub({ kind: 'withdrawn', bySelf: true, canUndo: false });
  expect(screen.getByTestId('withdrawn-banner')).toHaveTextContent('Du er trukket fra dette spillet.');
  expect(screen.queryByTestId('withdrawn-undo')).toBeNull();
});

it('trukket fra en cup-kamp før start: sier hvem som kan angre, og tilbyr ingen angring (#2752)', async () => {
  await renderStub({ kind: 'cupWithdrawn', bySelf: true });
  expect(screen.getByTestId('cup-withdrawn-banner')).toHaveTextContent(/må arrangøren angre trekket/);
  expect(screen.queryByTestId('withdrawn-undo')).toBeNull();
});

it('Byttelag: å angre trekket sier hva som skjer med poengene (#3209)', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await render(
    <TicketStub
      stub={{ kind: 'withdrawn', bySelf: true, canUndo: true }}
      bundle={mixedBundle()}
      gameId="g1"
      courseName="Losby Golf"
      teeOffAt={null}
      calendarEvent={null}
      runningTotal={null}
      flightCta={null}
      onChanged={jest.fn()}
      onNavigate={jest.fn()}
    />,
  );
  await fireEvent.press(screen.getByTestId('withdrawn-undo'));
  expect(alert.mock.calls.at(-1)?.[1]).toMatch(/^Angrer du, regnes runden som om du aldri trakk deg\./);
  alert.mockRestore();
});

it('et oppsett appen ikke kjenner: teksten, og ingen knapp som fører slag (#3209)', async () => {
  await renderStub({ kind: 'unknownSetup' });
  expect(screen.getByTestId('unknown-setup')).toHaveTextContent(/^Appen kjenner ikke dette oppsettet ennå\. Oppdater appen\.$/);
  expect(screen.queryByTestId('primary-cta')).toBeNull();
});

it.each<[string, TicketStubModel, string]>([
  ['stengt format', { kind: 'gated', reason: 'mode' }, 'format-gate-link'],
  ['ikke spiller', { kind: 'notPlayer' }, 'not-a-player'],
  ['trukket av seg selv', { kind: 'withdrawn', bySelf: true, canUndo: true }, 'withdrawn-undo'],
  ['trukket fra en cup-kamp før start', { kind: 'cupWithdrawn', bySelf: true }, 'cup-withdrawn-banner'],
  ['utkast', { kind: 'draft' }, 'ticket-draft'],
  ['planlagt', { kind: 'scheduled', ownTeeOff: null }, 'waiting-room'],
  ['avsluttet uten plass', { kind: 'finished', result: null }, 'finished-banner'],
  [
    'levert, venter på makker',
    { kind: 'active', state: 'submitted_pending_approval', played: 18, total: 18, nextHole: 1 },
    'submitted-banner',
  ],
])('%s tegner sin gren', async (_case, stub, testID) => {
  await renderStub(stub);
  expect(screen.getByTestId(testID)).toBeTruthy();
});

it('planlagt: påmeldt, venterom og «Vis på kart» med banenavnet som søk', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await renderStub({ kind: 'scheduled', ownTeeOff: null });
  expect(screen.getByTestId('ticket-registered')).toBeTruthy();
  expect(screen.getByTestId('waiting-room-countdown')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('view-on-map'));
  expect(open).toHaveBeenCalledWith(expect.stringContaining('Losby%20Golf'));
  open.mockRestore();
  // #2451: uten egen starttid står ingen linje.
  expect(screen.queryByTestId('waiting-room-own-tee-off')).toBeNull();
});

it('planlagt med egen starttid: linja står under nedtellingen (#2451)', async () => {
  await renderStub({ kind: 'scheduled', ownTeeOff: { clock: '09:24', flight: 3, team: null } });
  expect(screen.getByTestId('waiting-room-countdown')).toBeTruthy();
  expect(screen.getByTestId('waiting-room-own-tee-off')).toHaveTextContent(/09:24/);
});

it.each<[string, TicketStubModel, string, object]>([
  [
    'fortsett på neste tomme hull',
    { kind: 'active', state: 'in_progress', played: 7, total: 18, nextHole: 8 },
    'Hole',
    { gameId: 'g1', holeNumber: 8 },
  ],
  [
    'start runden på hull 1',
    { kind: 'active', state: 'not_started', played: 0, total: 18, nextHole: 1 },
    'Hole',
    { gameId: 'g1', holeNumber: 1 },
  ],
  [
    'alle hull ført: gjennomgå og lever',
    { kind: 'active', state: 'ready_to_submit', played: 18, total: 18, nextHole: 1 },
    'Scorecard',
    { gameId: 'g1' },
  ],
  ['avsluttet: se tavla', { kind: 'finished', result: null }, 'Leaderboard', { gameId: 'g1' }],
])('%s', async (_case, stub, route, params) => {
  const { onNavigate } = await renderStub(stub);
  const button = screen.queryByTestId('primary-cta') ?? screen.getByTestId('ticket-board');
  await fireEvent.press(button);
  expect(onNavigate).toHaveBeenCalledWith(route, params);
});

it.each([
  ['scorekortet til en gruppe i en slettet cup: ingen dør til tavla (#3174)', { team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] }, false],
  ['en vanlig runde: døra står', {}, true],
])('%s', async (_case, config, shown) => {
  const bundle = homeBundle({ game: { gameMode: 'solo_strokeplay', modeConfig: { kind: 'solo_strokeplay', team_size: 1, ...config } }, players: [] });
  await render(
    <TicketStub
      stub={{ kind: 'finished', result: null }}
      gameId="g1"
      courseName="Losby Golf"
      teeOffAt={null}
      calendarEvent={null}
      runningTotal={null}
      flightCta={null}
      bundle={bundle}
      onChanged={jest.fn()}
      onNavigate={jest.fn()}
    />,
  );
  expect(screen.queryByTestId('ticket-board') !== null).toBe(shown);
});

it('fremdriftslinja er skjult for skjermleseren; teksten over sier det samme', async () => {
  await renderStub({ kind: 'active', state: 'in_progress', played: 7, total: 18, nextHole: 8 });
  expect(screen.getByTestId('ticket-played')).toBeTruthy();
  expect(screen.queryByTestId('ticket-progress')).toBeNull();
  // Kremfarget spor som i designet, ikke kantfargen.
  expect(screen.getByTestId('ticket-progress', { includeHiddenElements: true })).toHaveStyle({
    backgroundColor: PALETTES.light.trackBg,
  });
});

it('tavlas tall står til høyre for fremdriften når skjermen har ett, ellers ingenting', async () => {
  const active: TicketStubModel = { kind: 'active', state: 'in_progress', played: 7, total: 18, nextHole: 8 };
  const { view } = await renderStub(active, null, EVENT, '15\u00A0p');
  expect(screen.getByTestId('ticket-total')).toHaveTextContent('15 p');

  await view.rerender(
    <TicketStub
      stub={active}
      gameId="g1"
      courseName={null}
      teeOffAt={null}
      calendarEvent={null}
      runningTotal={null}
      flightCta={null}
      onChanged={jest.fn()}
      onNavigate={jest.fn()}
    />,
  );
  expect(screen.queryByTestId('ticket-total')).toBeNull();
});

it('gull bare på egen seier: medaljen i teksten og teksten i gullets lesbare tone, ingen ekstra skive', async () => {
  const { view } = await renderStub({ kind: 'finished', result: { text: 'Du vant', isWin: true } });
  expect(screen.getByTestId('ticket-result')).toHaveTextContent('Du vant');
  expect(screen.getByTestId('ticket-result')).toHaveStyle({ color: PALETTES.light.accentText });

  await view.rerender(
    <TicketStub
      stub={{ kind: 'finished', result: { text: '3. plass av 12', isWin: false } }}
      gameId="g1"
      courseName={null}
      teeOffAt={null}
      calendarEvent={null}
      flightCta={null}
      onChanged={jest.fn()}
      onNavigate={jest.fn()}
    />,
  );
  expect(screen.getByTestId('ticket-result')).toHaveStyle({ color: PALETTES.light.text });
});

it('med et makkerkort å levere står knappen over levert-teksten (#2200)', async () => {
  const { onNavigate } = await renderStub(
    { kind: 'active', state: 'submitted_approved', played: 18, total: 18, nextHole: 1 },
    'Lever kortet du har ført',
  );
  expect(screen.getByTestId('submitted-banner')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('deliver-flight-cta'));
  expect(onNavigate).toHaveBeenCalledWith('Scorecard', { gameId: 'g1' });
});

describe('«Legg til i kalender» (#2255 PR 2)', () => {
  beforeEach(() => mockAddToCalendar.mockReset());

  it('sender hendelsen til kalenderen, og et ja gir ingen melding', async () => {
    mockAddToCalendar.mockResolvedValue({ ok: true });
    await renderStub({ kind: 'scheduled', ownTeeOff: null });
    await fireEvent.press(screen.getByTestId('add-to-calendar'));
    expect(mockAddToCalendar).toHaveBeenCalledWith(EVENT);
    expect(screen.queryByTestId('scheduled-action-notice')).toBeNull();
  });

  it.each([
    ['nei til tilgang', { ok: false, reason: 'denied' }],
    ['feil fra modulen', { ok: false, reason: 'failed' }],
  ])('%s gir en rolig melding under knappene, ingen krasj', async (_case, result) => {
    mockAddToCalendar.mockResolvedValue(result);
    await renderStub({ kind: 'scheduled', ownTeeOff: null });
    await fireEvent.press(screen.getByTestId('add-to-calendar'));
    expect(screen.getByTestId('scheduled-action-notice')).toBeTruthy();
  });

  it('uten tee-off står ikke knappen, men kartet gjør det', async () => {
    await renderStub({ kind: 'scheduled', ownTeeOff: null }, null, null);
    expect(screen.queryByTestId('add-to-calendar')).toBeNull();
    expect(screen.getByTestId('view-on-map')).toBeTruthy();
  });

  // #3174: knappen følger setningen i venterommet over den.
  it.each([
    ['et trekk har avgjort matchen', 'cup-1', 'active', '2026-12-20T10:00:00.000Z', false],
    ['cupen er avsluttet før matchen startet', 'cup-1', 'finished', null, false],
    ['ingen har trukket seg', 'cup-1', 'active', null, true],
    ['en runde utenfor cup, med et trekk', null, null, '2026-12-20T10:00:00.000Z', true],
  ])('%s', async (_case, tournamentId, cupStatus, withdrawnAt, offered) => {
    const bundle = homeBundle({
      game: { status: 'scheduled', gameMode: 'singles_matchplay', tournamentId, cupStatus },
      players: [homePlayer({ userId: 'kari', teamNumber: 1 }), homePlayer({ userId: 'nina', teamNumber: 2, withdrawnAt })],
    });
    await renderStub({ kind: 'scheduled', ownTeeOff: null }, null, EVENT, null, bundle);
    expect(screen.queryByText(/^Denne matchen blir ikke spilt\.|^Cupen er avsluttet\./) === null).toBe(offered);
    expect(screen.queryByTestId('add-to-calendar') !== null).toBe(offered);
    expect(screen.getByTestId('view-on-map')).toBeTruthy();
  });
});

it.each<[string, TicketStubModel, string]>([
  ['stengt format', { kind: 'gated', reason: 'mode' }, 'format-gate'],
  ['ikke spiller', { kind: 'notPlayer' }, 'not-a-player'],
  ['utkast', { kind: 'draft' }, 'ticket-draft'],
  ['avsluttet uten plass', { kind: 'finished', result: null }, 'finished-banner'],
  [
    'levert',
    { kind: 'active', state: 'submitted_pending_approval', played: 18, total: 18, nextHole: 1 },
    'submitted-banner',
  ],
  ['trukket', { kind: 'withdrawn', bySelf: true, canUndo: true }, 'withdrawn-banner'],
  ['trukket fra en cup-kamp', { kind: 'cupWithdrawn', bySelf: true }, 'cup-withdrawn-banner'],
])('%s: brødteksten er 13 pt i muted, som i designet', async (_case, stub, testID) => {
  await renderStub(stub);
  // Første tekst i blokken er setningen; knapper kommer etter den.
  const [sentence] = within(screen.getByTestId(testID)).getAllByText(/./);
  expect(sentence).toHaveStyle({ fontSize: 13, color: PALETTES.light.muted });
});

// #3199: «Gjennomgå» er 88,5 bredt, og knappen er 214 inni på den smaleste telefonen.
it('«Gjennomgå og lever» har et tak, så «Gjennomgå» aldri deles', async () => {
  await renderStub({ kind: 'active', state: 'ready_to_submit', played: 18, total: 18, nextHole: 1 });
  expect(88.5 * screen.getByText('Gjennomgå og lever').props.maxFontSizeMultiplier).toBeLessThanOrEqual(214);
});

// #3199: ved siden av hverandre delte de to knappene «kalender» og «kart» midt i ordet.
it.each([
  [1, 'row', 1.4, 1],
  [1.2, 'row', 1.4, 1],
  [1.3, 'column', 0, 0],
  [3.5, 'column', 0, 0],
])('kalender og kart med skrift %s: %s', async (fontScale, direction, calendar, map) => {
  const before = Dimensions.get('window');
  await renderStub({ kind: 'scheduled', ownTeeOff: null });
  await act(async () => Dimensions.set({ window: { ...before, fontScale } }));
  const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
  expect([styleOf('scheduled-actions').flexDirection, styleOf('add-to-calendar').flex, styleOf('view-on-map').flex]).toEqual([direction, calendar, map]);
  // «kalender» er 67,5 bredt, og knappen er 230 inni på den smaleste telefonen.
  expect(67.5 * screen.getByText('Legg til i kalender').props.maxFontSizeMultiplier).toBeLessThanOrEqual(230);
  await act(async () => Dimensions.set({ window: before }));
});
