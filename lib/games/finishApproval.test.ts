// What the finish page can say about the cards that lack approval (Type A). The
// cards are read together: the lines stand on one page, so they must agree.
import { describe, expect, it } from 'vitest';
import { finishApproval } from './finishApproval';

type Player = Parameters<typeof finishApproval>[0][number];

const PER = 'per';
const player = (user_id: string, over: Partial<Player> = {}): Player => ({
  user_id,
  flight_number: null,
  withdrawn_at: null,
  submitted_by_user_id: user_id,
  is_guest: false,
  ...over,
});
const guest = (user_id: string, submittedBy: string | null) =>
  player(user_id, { is_guest: true, submitted_by_user_id: submittedBy });
const state = (players: Player[], waiting: string[], isAdmin = false) =>
  finishApproval(players, 'stableford', { userId: PER, isAdmin }, waiting);

describe('finishApproval', () => {
  it.each([
    ['the organiser delivered all the cards', PER],
    ['the guests delivered their own', null],
  ])('the organiser plays with guests only (%s): nobody else can approve', (_label, by) => {
    const players = [player(PER), guest('gjest-a', by), guest('gjest-b', by)];
    expect(state(players, [PER, 'gjest-a', 'gjest-b'])).toEqual({
      anyCanApprove: true,
      ownCardRow: 'own_card_no_peer',
      fellowCanApprove: false,
      markerCards: 0,
    });
    expect(state(players, ['gjest-a'])).toMatchObject({ anyCanApprove: true, fellowCanApprove: false });
  });

  it('a fellow player with an account can approve one of the cards', () => {
    const players = [player(PER), player('kari'), guest('gjest-a', PER)];
    expect(state(players, [PER, 'gjest-a'])).toEqual({
      anyCanApprove: true,
      ownCardRow: 'own_card_needs_peer',
      fellowCanApprove: true,
      markerCards: 0,
    });
  });

  it('two players: the organiser alone can approve the other one’s card', () => {
    expect(state([player(PER), player('kari')], ['kari'])).toMatchObject({
      anyCanApprove: true,
      fellowCanApprove: false,
    });
  });

  it('a simulator league: every card waits for its marker', () => {
    const players = [player(PER, { marker_user_id: 'm' }), player('kari', { marker_user_id: 'm' })];
    expect(state(players, [PER, 'kari'])).toEqual({
      anyCanApprove: false,
      ownCardRow: 'card_awaits_marker',
      fellowCanApprove: false,
      markerCards: 1,
    });
  });

  it('a simulator league: counts the cards that wait for a marker, without the own card', () => {
    const players = [PER, 'kari', 'ola'].map((id) => player(id, { marker_user_id: 'm' }));
    expect(state(players, [PER, 'kari', 'ola']).markerCards).toBe(2);
  });

  it('a simulator league, only the own card: its own line says it', () => {
    const players = [player(PER, { marker_user_id: 'm' }), player('kari', { marker_user_id: 'm' })];
    expect(state(players, [PER])).toMatchObject({ ownCardRow: 'card_awaits_marker', markerCards: 0 });
  });

  it('a simulator league, an admin: the marker first, and the admin can approve instead', () => {
    const players = [player(PER, { marker_user_id: 'm' }), player('kari', { marker_user_id: 'm' })];
    expect(state(players, [PER, 'kari'], true)).toMatchObject({ anyCanApprove: true, markerCards: 1 });
  });

  it('the one who delivered the card does not count as someone who can approve it', () => {
    const players = [player(PER), player('kari', { submitted_by_user_id: 'ola' }), player('ola')];
    expect(state(players, ['kari']).fellowCanApprove).toBe(false);
    expect(state(players, ['ola']).fellowCanApprove).toBe(true);
  });
});
