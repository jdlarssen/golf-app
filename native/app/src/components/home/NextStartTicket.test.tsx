// #2254: den ene render-testen (Type C) for billetten «Neste start».
//
// Datoene og nærheten er dekket av `homeDates.test.ts`. Her låses koblingen:
// stubben og linja til høyre kommer på skjermen, flighten gir deg og inntil to
// andre som skiver og «+N til», og hele billetten er ett trykkfelt med én
// samlet etikett.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { homeBundle, homeCard, homePlayer } from '../../test/homeFixtures';
import { TITLE_TEXT_CAP } from '../../theme';
import { NextStartTicket, dashCount } from './NextStartTicket';

const HIDDEN = { includeHiddenElements: true };

it('viser stubb, detaljer og flighten, og åpner spillet ved trykk', async () => {
  const now = new Date(2026, 8, 29, 12, 0);
  const teeOff = new Date(2026, 9, 2, 9, 30).toISOString();
  const card = homeCard({
    gameId: 'next',
    name: 'Klubbmesterskap',
    status: 'scheduled',
    scheduledTeeOffAt: teeOff,
    flightNumber: 2,
    gameMode: 'stableford',
  });
  const bundle = homeBundle({
    game: { id: 'next', status: 'scheduled' },
    players: [
      homePlayer({ userId: 'me', flightNumber: 2 }),
      homePlayer({ userId: 'marte', name: 'Marte Kirkerud', flightNumber: 2 }),
      homePlayer({ userId: 'ola', name: 'Ola Nordmann', flightNumber: 2 }),
      homePlayer({ userId: 'kari', name: 'Kari Nordmann', flightNumber: 2 }),
      homePlayer({ userId: 'per', name: 'Per Hansen', flightNumber: 2 }),
      homePlayer({ userId: 'siri', name: 'Siri Dahl', flightNumber: 2 }),
      homePlayer({ userId: 'annen', name: 'Annen Flight', flightNumber: 3 }),
      homePlayer({
        userId: 'trukket',
        name: 'Trukket Spiller',
        flightNumber: 2,
        withdrawnAt: '2026-09-28T10:00:00.000Z',
      }),
    ],
  });
  const onPress = jest.fn();

  const { rerender } = await render(
    <NextStartTicket card={card} bundle={bundle} userId="me" now={now} onPress={onPress} />,
  );

  expect(screen.getByTestId('home-ticket-date', HIDDEN)).toHaveTextContent('Fre 2. okt');
  expect(screen.getByTestId('home-ticket-clock', HIDDEN)).toHaveTextContent('09:30');
  expect(screen.getByTestId('home-ticket-proximity', HIDDEN)).toHaveTextContent('om 3 dager');
  // #3044: stubben er 92 inni. «08:00» er 86,6 med vanlig skrift, og «15:07» sto på fire linjer med stor.
  const clock = screen.getByTestId('home-ticket-clock', HIDDEN);
  expect(clock.props.numberOfLines).toBe(1);
  expect(86.6 * clock.props.maxFontSizeMultiplier).toBeLessThanOrEqual(92);
  for (const id of ['date', 'proximity']) {
    expect(screen.getByTestId(`home-ticket-${id}`, HIDDEN).props.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
  }
  expect(screen.getByTestId('home-ticket-detail', HIDDEN)).toHaveTextContent(
    'Losby · Flight 2 · Stableford',
  );
  // Fem andre i flighten (den trukne og den i flight 3 er ikke med): deg først,
  // to andre og «+3 til», som i designet.
  expect(screen.getByTestId('home-ticket-avatars-self', HIDDEN)).toBeTruthy();
  expect(screen.getAllByTestId('home-ticket-avatars-disc', HIDDEN)).toHaveLength(2);
  expect(screen.getByTestId('home-ticket-avatars-more', HIDDEN)).toHaveTextContent('+3 til');
  expect(screen.getByTestId('home-ticket-perforation', HIDDEN)).toBeTruthy();

  // Ett element for skjermleseren, med det øyet leser.
  const ticket = screen.getByTestId('home-ticket-next');
  expect(ticket.props.accessibilityLabel).toBe(
    'Neste start. Klubbmesterskap. Fre 2. okt kl. 09:30. om 3 dager. Losby, Flight\u00A02, Stableford. ' +
      'Flighten din: Marte Kirkerud, Ola Nordmann og 3 til',
  );
  await fireEvent.press(ticket);
  expect(onPress).toHaveBeenCalled();

  // Uten tee-off og uten bundel: «Tid ikke satt», ingen nærhet og ingen skiver.
  // Formatnavnet kommer fra appens opprett-formater (`APP_MODE_LABELS`); et
  // format utenfor dem står ikke i linja. #2753 D3 la solo_strokeplay til
  // dem, og #2755 la nassau til, så assertionen trenger nå et format som fortsatt mangler skjermer.
  await rerender(
    <NextStartTicket
      card={{ ...card, scheduledTeeOffAt: null, gameMode: 'nines' }}
      bundle={null}
      userId="me"
      now={now}
      onPress={onPress}
    />,
  );
  expect(screen.getByTestId('home-ticket-no-time', HIDDEN)).toHaveTextContent('Tid ikke satt');
  expect(screen.queryByTestId('home-ticket-proximity', HIDDEN)).toBeNull();
  expect(screen.queryByTestId('home-ticket-avatars', HIDDEN)).toBeNull();
  expect(screen.getByTestId('home-ticket-detail', HIDDEN)).toHaveTextContent('Losby · Flight 2');
});

it('#3199: en cuprunde viser ingen flight, for tallet er 1 for alle gruppene', async () => {
  const cup = { gameId: 'cup', name: 'Gruppe 2', status: 'scheduled', courseName: 'Losby', flightNumber: 1, tournamentId: 'cup-1' } as const;
  await render(
    <NextStartTicket card={homeCard(cup)} bundle={null} userId="me" now={new Date(2026, 11, 18, 12, 0)} onPress={jest.fn()} />,
  );
  expect(screen.getByTestId('home-ticket-detail', HIDDEN)).toHaveTextContent('Losby · Stableford');
});

it('#3199: en ball i et sluttspill viser ikke flightnummeret', async () => {
  const ball = { gameId: 'ball', name: 'Helgecupen, runde 2, ball 1', status: 'scheduled', courseName: 'Losby', gameMode: 'mini_cup', flightNumber: 1 };
  const card = homeCard({ ...ball, bracket: { size: 8, round: 2, ball: 1 } });
  await render(<NextStartTicket card={card} bundle={null} userId="me" now={new Date(2026, 11, 18, 12, 0)} onPress={jest.fn()} />);
  expect(screen.getByTestId('home-ticket-detail', HIDDEN)).toHaveTextContent(/^Losby/);
  expect(screen.getByTestId('home-ticket-detail', HIDDEN)).not.toHaveTextContent(/Flight/);
});

it('#3099: en Dubai-runde står på rundens klokke, med «lokal tid» under klokka og i etiketten', async () => {
  const now = new Date(2026, 11, 18, 12, 0);
  const card = homeCard({
    gameId: 'dubai',
    name: 'Ørkenrunden',
    status: 'scheduled',
    scheduledTeeOffAt: '2026-12-20T06:00:00.000Z',
    timezone: 'Asia/Dubai',
  });
  await render(<NextStartTicket card={card} bundle={null} userId="me" now={now} onPress={jest.fn()} />);

  expect(screen.getByTestId('home-ticket-date', HIDDEN)).toHaveTextContent('Søn 20. des');
  expect(screen.getByTestId('home-ticket-clock', HIDDEN)).toHaveTextContent('10:00');
  expect(screen.getByTestId('home-ticket-zone', HIDDEN)).toHaveTextContent('lokal tid');
  expect(screen.getByTestId('home-ticket-dubai').props.accessibilityLabel).toContain(
    'Søn 20. des kl. 10:00 lokal tid',
  );
});

it('perforeringen får streker fra ende til ende, som designets stiplede kant', () => {
  // Designets billett er 106,3 pt høy innvendig: 11 streker på 6 pt med rundt
  // 4 pt mellom, målt i nettleseren (Hjem v2, #2385).
  expect(dashCount(106.33)).toBe(11);
  // Aldri færre enn én strek i hver ende.
  expect(dashCount(0)).toBe(2);
});
