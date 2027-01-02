// native/app/src/lib/guestCopy.test.ts
// #3097: paritets-porten mellom appens gjeste- og e-post-ord og nettets
// `messages/no.json`. Kilden leses fra node-siden, og likheten kreves tegn for
// tegn, som i `createGameCopy.test.ts`.
import source from '../../../../messages/no.json';
import type { AddGuestRowsFailure, CreateGuestFailure } from '../data/guests';
import { GUEST_TEXT } from './cupSetupCopy';
import {
  describeAddGuestRowsFailure,
  describeCreateGuestFailure,
  EARLIER_GUESTS_HEADING,
  GUEST_FORM,
  GUESTS_ONLY_NOTE,
  guestGroupsNote,
  INVITE_EMAIL,
  PLAYER_GRID,
} from './guestCopy';

const players = source.game.players;
const wizardPlayers = source.wizard.sections.players;

describe('paritet med messages/no.json', () => {
  it('skjemaet er game.players.guestForm, ordrett', () => {
    expect(GUEST_FORM).toEqual(players.guestForm);
    expect(EARLIER_GUESTS_HEADING).toBe(players.earlierGuests.heading);
  });

  it('gjesteskjemaet i en cup sier det samme om AI-en som skjemaet i et spill', () => {
    const aboutAi = players.guestForm.hint.slice(players.guestForm.hint.indexOf('Navnet på gjesten'));
    expect(aboutAi).toContain('Claude fra Anthropic');
    expect(GUEST_TEXT.hint.endsWith(` ${aboutAi}`)).toBe(true);
  });

  it('kortene og linja under er wizard.sections.players.grid', () => {
    expect(PLAYER_GRID.guest).toBe(wizardPlayers.grid.guest);
    expect(PLAYER_GRID.email).toBe(wizardPlayers.grid.email);
    expect(PLAYER_GRID.hint).toBe(wizardPlayers.grid.hint);
  });

  it('e-postfeltet er wizard.sections.players.email', () => {
    const email = wizardPlayers.email;
    expect(INVITE_EMAIL.legend).toBe(email.legend);
    expect(INVITE_EMAIL.label).toBe(email.label);
    expect(INVITE_EMAIL.add).toBe(email.add);
    expect(INVITE_EMAIL.listLegend).toBe(email.listLegend);
    expect(INVITE_EMAIL.noRoom).toBe(email.noRoom);
    expect(INVITE_EMAIL.noRoomDescription).toBe(email.noRoomDescription);
    expect(INVITE_EMAIL.removeAria('ny@example.com')).toBe(email.removeAria.replace('{email}', 'ny@example.com'));
    // App-eget: nettets første setning, uten setningen om utkast.
    expect(email.hint.startsWith(INVITE_EMAIL.hint)).toBe(true);
  });

  it('sperren er wizard.ready.checklist.playersGuestsOnly', () => {
    expect(GUESTS_ONLY_NOTE).toBe(source.wizard.ready.checklist.playersGuestsOnly);
  });

  it.each([
    ['team', [2], '2'],
    ['team', [1, 3, 4], '1, 3 og 4'],
    ['flight', [2], '2'],
    ['flight', [1, 2], '1 og 2'],
  ] as const)('varselet om bare gjester: %s %j', (unit, numbers, names) => {
    const { guestTeams, guestFlights } = source.wizard.ready.checklist;
    const [, one, other] = /one \{([^}]*)\} other \{([^}]*)\}/.exec(
      (unit === 'team' ? guestTeams : guestFlights).replaceAll('{numbers}', names),
    )!;
    expect(guestGroupsNote({ unit, numbers: [...numbers] })).toBe(numbers.length === 1 ? one : other);
  });

  it.each([
    'guest_invalid_name',
    'guest_invalid_hcp',
    'guest_invalid_tee',
    'guest_auth_create_failed',
    'blocked_word',
  ] as const)('%s er game.players.errorMessages, ordrett', (code) => {
    expect(describeCreateGuestFailure(code)).toBe(players.errorMessages[code]);
  });

  it('en gjest som ikke kom inn i runden, er guest_roster_insert_failed', () => {
    expect(describeAddGuestRowsFailure('db_players')).toBe(
      players.errorMessages.guest_roster_insert_failed,
    );
    // #3199: appens egen, for ruta skiller ikke en ferdig runde fra en i gang.
    expect(describeAddGuestRowsFailure('game_locked')).toBe(
      'Spillet er i gang eller ferdig. Du kan ikke endre spillerne nå.',
    );
    expect(describeAddGuestRowsFailure('cup_roster_locked')).toBe(players.errorMessages.cup_roster_locked);
  });
});

describe('hver kode har en setning', () => {
  const create: CreateGuestFailure[] = [
    'offline',
    'network',
    'no-web-base-url',
    'unauthorized',
    'rate_limited',
    'guest_invalid_name',
    'guest_invalid_hcp',
    'guest_invalid_tee',
    'guest_auth_create_failed',
    'blocked_word',
  ];
  const add: AddGuestRowsFailure[] = [
    'offline',
    'network',
    'no-web-base-url',
    'unauthorized',
    'invalid_body',
    'forbidden',
    'not_guest',
    'foreign_guest',
    'not_found',
    'game_locked',
    'cup_roster_locked',
    'game_full',
    'db_players',
  ];

  it.each(create)('createGuest: %s', (code) => {
    const text = describeCreateGuestFailure(code);
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain(code);
  });

  it.each(add)('addGuestRows: %s', (code) => {
    const text = describeAddGuestRowsFailure(code);
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain(code);
  });
});
