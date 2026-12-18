// #3097 PR 6: kvitteringens lesing (Type C). Spørringene er nettets
// (`klar/page.tsx`): runden, rosteret og e-postinvitasjonene uten konto.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { queryStub, routeFrom, stepArgs } from '../test/supabaseMock';
import { fetchGameReceipt } from './gameReceipt';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const GAME = {
  id: 'g1',
  name: 'Fredagsrunden',
  status: 'scheduled',
  game_mode: 'stableford',
  mode_config: {},
  scheduled_tee_off_at: '2026-12-19T09:20:00.000Z',
  created_by: 'me',
  short_id: 'abcd1234',
  registration_mode: 'open',
  signups_closed_at: null,
  signup_deadline: '2026-12-19T07:00:00.000Z',
  courses: { name: 'Losby Golfklubb' },
  tee_boxes: { name: 'Gul' },
};
const PLAYERS = [{ user_id: 'p1', withdrawn_at: null, users: { name: 'Marte Moe', nickname: null, is_guest: false } }];

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => jest.restoreAllMocks());

it('leser runden, rosteret og e-postinvitasjonene som ikke er tatt imot', async () => {
  const invitations = queryStub({ data: null, error: null, count: 2 });
  routeFrom({
    games: [queryStub({ data: GAME, error: null })],
    game_players: [queryStub({ data: PLAYERS, error: null })],
    invitations: [invitations],
  });
  const result = await fetchGameReceipt('g1');
  expect(result).toEqual({
    ok: true,
    receipt: expect.objectContaining({
      name: 'Fredagsrunden',
      shortId: 'abcd1234',
      registrationMode: 'open',
      signupDeadline: '2026-12-19T07:00:00.000Z',
      courseName: 'Losby Golfklubb',
      teeName: 'Gul',
      players: PLAYERS,
      emailInvites: 2,
    }),
  });
  expect(stepArgs(invitations, 'eq')).toEqual([['game_id', 'g1']]);
  expect(stepArgs(invitations, 'is')).toEqual([['accepted_at', null]]);
  expect(stepArgs(invitations, 'select')).toEqual([['id', { count: 'exact', head: true }]]);
});

it('en feilet telling tar bort e-postdelen i stedet for å stoppe kvitteringen', async () => {
  routeFrom({
    games: [queryStub({ data: GAME, error: null })],
    game_players: [queryStub({ data: PLAYERS, error: null })],
    invitations: [queryStub({ data: null, error: { message: 'nei' } })],
  });
  const result = await fetchGameReceipt('g1');
  expect(result.ok && result.receipt.emailInvites).toBe(0);
});

it('ingen rad er «finnes ikke», en feil er «fikk ikke hentet»', async () => {
  routeFrom({
    games: [queryStub({ data: null, error: null }), queryStub({ data: null, error: { message: 'nett' } })],
    game_players: [queryStub({ data: [], error: null }), queryStub({ data: [], error: null })],
    invitations: [queryStub({ data: null, error: null }), queryStub({ data: null, error: null })],
  });
  expect(await fetchGameReceipt('g1')).toEqual({ ok: false, reason: 'not_found' });
  expect(await fetchGameReceipt('g1')).toEqual({ ok: false, reason: 'load_failed' });
});
