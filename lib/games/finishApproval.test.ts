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
    });
    expect(state(players, ['gjest-a'])).toMatchObject({ anyCanApprove: true, fellowCanApprove: false });
  });

  it('a fellow player with an account can approve one of the cards', () => {
    const players = [player(PER), player('kari'), guest('gjest-a', PER)];
    expect(state(players, [PER, 'gjest-a'])).toEqual({
      anyCanApprove: true,
      ownCardRow: 'own_card_needs_peer',
      fellowCanApprove: true,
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
    });
  });
});
