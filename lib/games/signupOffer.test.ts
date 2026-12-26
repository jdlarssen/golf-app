import { describe, expect, it } from 'vitest';
import { resolveRegistrationTypeView } from '@/app/[locale]/signup/[shortId]/registrationTypeView';
import { isMatchplayMode } from '@/lib/games/matchplaySides';
import { gameModeSupportsTeams } from '@/lib/games/registration';
import { SIGNUP_FACTS_MATRIX_ROWS, signupFactsMatrix } from '@/lib/games/testing/signupFactsMatrix';
import {
  hasWayIn,
  isDirectJoinView,
  offerForView,
  signupOffer,
  signupView,
  teamSignupFor,
  type SignupFacts,
  type SignupOffer,
  type SignupView,
} from './signupOffer';

/**
 * Type A (#2748): what the signup page shows and what the app is offered have
 * one home. `legacyRenderBody` below is the branch order `renderBody` had in
 * `app/[locale]/signup/[shortId]/page.tsx` before the rule moved, typed out
 * from that file: the moved rule has to land on the same branch for every row.
 * #2837 adds one branch on top: a form that signs you up directly turns into
 * the request on a full round, unless a side is picked there (matchplay).
 */

function legacyRenderBody(f: SignupFacts): SignupView {
  const { game } = f;
  const gameLocked = game.status === 'active' || game.status === 'finished';
  const signupsClosed = !gameLocked && game.signups_closed_at != null;
  if (f.isAlreadyRegistered) return 'already_registered';
  if (f.requestView === 'captain_invited') return 'captain_invited';
  if (f.requestView === 'self_request') return 'self_request';
  if (f.requestView === 'team_awaiting_approval') return 'team_awaiting_approval';
  if (gameLocked) return 'locked';
  if (signupsClosed) return 'closed';
  if (f.isClubMember && game.registration_type === 'solo') return 'club_member_form';
  if (
    f.viewerIsFriend &&
    game.registration_mode === 'manual_approval' &&
    game.let_friends_skip_gate === true &&
    game.registration_type === 'solo'
  ) {
    return 'friend_form';
  }
  if (game.registration_mode === 'invite_only') {
    if (f.hasPendingInvitation) return 'invite_has_invitation';
    if (game.registration_type === 'team') return 'invite_team_only';
    return 'invite_request_form';
  }
  const typeView = resolveRegistrationTypeView(
    game.registration_type,
    gameModeSupportsTeams(game.game_mode),
  );
  if (typeView.kind === 'team_unsupported_mode') return 'team_unsupported_mode';
  if (typeView.kind === 'team_form') return 'team_form';
  return game.registration_mode === 'open' ? 'solo_open_form' : 'solo_manual_form';
}

type RowOverrides = Partial<Omit<SignupFacts, 'game'>> & { game?: Partial<SignupFacts['game']> };

function row(over: RowOverrides = {}): SignupFacts {
  return {
    isAlreadyRegistered: false,
    requestView: 'none',
    hasPendingInvitation: false,
    isClubMember: false,
    viewerIsFriend: false,
    isFull: false,
    ...over,
    game: {
      status: 'scheduled',
      registration_mode: 'open',
      registration_type: 'solo',
      game_mode: 'stableford',
      signups_closed_at: null,
      let_friends_skip_gate: false,
      ...over.game,
    },
  };
}

describe('signupView', () => {
  it('lands on the branch renderBody had, for every row of the matrix', () => {
    let rows = 0;
    for (const facts of signupFactsMatrix()) {
      rows += 1;
      const actual = signupView(facts);
      const legacy = legacyRenderBody(facts);
      const expected =
        facts.isFull && isDirectJoinView(legacy) && !isMatchplayMode(facts.game.game_mode)
          ? 'solo_open_full'
          : legacy;
      if (actual !== expected) {
        expect.fail(`${JSON.stringify(facts)}: ${actual}, expected ${expected}`);
      }
    }
    expect(rows).toBe(SIGNUP_FACTS_MATRIX_ROWS);
    expect(rows).toBe(55_296);
  });
});

const HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const IN_AN_HOUR = new Date(Date.now() + 60 * 60 * 1000).toISOString();

// #3174: `hasPendingInvitation` is false on a cup round with matches.
describe('a game in a cup', () => {
  it.each([
    ['an open invitation that gives a place', true, 'invite_has_invitation', 'web'],
    ['no invitation', false, 'closed', 'closed'],
  ])('%s', (_what, hasPendingInvitation, view, offer) => {
    const facts = row({ hasPendingInvitation, game: { tournament_id: 'cup', registration_mode: 'invite_only' } });
    expect([signupView(facts), signupOffer(facts)]).toEqual([view, offer]);
  });

  it('closed by hand is closed also with an invitation', () => {
    expect(signupView(row({ hasPendingInvitation: true, game: { signups_closed_at: '2026-12-01T00:00:00Z' } }))).toBe('closed');
  });
});

describe('signupOffer', () => {
  it.each<[string, RowOverrides, SignupOffer]>([
    ['on the list', { isAlreadyRegistered: true }, 'in_game'],
    ['on the list in a finished round', { isAlreadyRegistered: true, game: { status: 'finished' } }, 'in_game'],
    ['asked already', { requestView: 'self_request' }, 'pending'],
    ['said yes, the team waits', { requestView: 'team_awaiting_approval' }, 'pending'],
    ['a captain put you on a team', { requestView: 'captain_invited' }, 'web'],
    ['started', { game: { status: 'active' } }, 'locked'],
    ['finished', { game: { status: 'finished' } }, 'locked'],
    ['closed by the organiser', { game: { signups_closed_at: '2026-11-01T10:00:00Z' } }, 'closed'],
    ['started and closed', { game: { status: 'active', signups_closed_at: '2026-11-01T10:00:00Z' } }, 'locked'],
    ['open solo', {}, 'join'],
    ['open, both on a solo format', { game: { registration_type: 'both' } }, 'join'],
    ['open, capped format', { game: { game_mode: 'wolf' } }, 'join'],
    ['open team', { game: { registration_type: 'team', game_mode: 'best_ball' } }, 'web'],
    ['open, both on a team format', { game: { registration_type: 'both', game_mode: 'best_ball' } }, 'web'],
    ['team on a format without teams', { game: { registration_type: 'team' } }, 'web'],
    ['open matchplay picks a side', { game: { game_mode: 'singles_matchplay' } }, 'web'],
    ['manual approval', { game: { registration_mode: 'manual_approval' } }, 'request'],
    ['manual approval on matchplay has no side', { game: { registration_mode: 'manual_approval', game_mode: 'singles_matchplay' } }, 'request'],
    ['manual approval, friend, gate open', { viewerIsFriend: true, game: { registration_mode: 'manual_approval', let_friends_skip_gate: true } }, 'join'],
    ['manual approval, friend, gate shut', { viewerIsFriend: true, game: { registration_mode: 'manual_approval' } }, 'request'],
    ['manual approval, friend, matchplay', { viewerIsFriend: true, game: { registration_mode: 'manual_approval', let_friends_skip_gate: true, game_mode: 'singles_matchplay' } }, 'web'],
    ['invite only, uninvited', { game: { registration_mode: 'invite_only' } }, 'request'],
    ['invite only, invited: the inbox', { hasPendingInvitation: true, game: { registration_mode: 'invite_only' } }, 'web'],
    ['invite only team', { game: { registration_mode: 'invite_only', registration_type: 'team', game_mode: 'best_ball' } }, 'web'],
    ['invite only, both on a team format: the form the solo gate refuses', { game: { registration_mode: 'invite_only', registration_type: 'both', game_mode: 'best_ball' } }, 'web'],
    ['invite only, both on a solo format', { game: { registration_mode: 'invite_only', registration_type: 'both' } }, 'request'],
    ['invite only, club member', { isClubMember: true, game: { registration_mode: 'invite_only' } }, 'join'],
    ['invite only, club member with an invitation', { isClubMember: true, hasPendingInvitation: true, game: { registration_mode: 'invite_only' } }, 'join'],
    ['invite only, club member on matchplay', { isClubMember: true, game: { registration_mode: 'invite_only', game_mode: 'singles_matchplay' } }, 'web'],
    ['invite only, club member, both on a solo format', { isClubMember: true, game: { registration_mode: 'invite_only', registration_type: 'both' } }, 'request'],
    // #2837: a full round asks instead of signing up.
    ['open solo, full', { isFull: true, game: { game_mode: 'wolf' } }, 'request'],
    ['open solo, seats left', { isFull: false, game: { game_mode: 'wolf' } }, 'join'],
    ['full and closed', { isFull: true, game: { game_mode: 'wolf', signups_closed_at: '2026-11-01T10:00:00Z' } }, 'closed'],
    ['full and started', { isFull: true, game: { game_mode: 'wolf', status: 'active' } }, 'locked'],
    ['full matchplay picks a side', { isFull: true, game: { game_mode: 'singles_matchplay' } }, 'web'],
    ['full, club member', { isFull: true, isClubMember: true, game: { game_mode: 'wolf', registration_mode: 'invite_only' } }, 'request'],
    ['full, friend through the gate', { isFull: true, viewerIsFriend: true, game: { game_mode: 'wolf', registration_mode: 'manual_approval', let_friends_skip_gate: true } }, 'request'],
    ['full team round', { isFull: true, game: { registration_type: 'team', game_mode: 'best_ball' } }, 'web'],
    ['full, asked already', { isFull: true, requestView: 'self_request', game: { game_mode: 'wolf' } }, 'pending'],
    ['full, asked already, then closed', { isFull: true, requestView: 'self_request', game: { game_mode: 'wolf', signups_closed_at: '2026-11-01T10:00:00Z' } }, 'pending'],
    ['full manual approval', { isFull: true, game: { game_mode: 'wolf', registration_mode: 'manual_approval' } }, 'request'],
    // #2482: the organiser's deadline closes like «Steng påmeldingen». Offsets
    // from the clock, never fixed dates (#1000).
    ['deadline passed', { game: { signup_deadline: HOUR_AGO } }, 'closed'],
    ['deadline ahead', { game: { signup_deadline: IN_AN_HOUR } }, 'join'],
    ['deadline passed, started', { game: { status: 'active', signup_deadline: HOUR_AGO } }, 'locked'],
    ['deadline passed, full', { isFull: true, game: { game_mode: 'wolf', signup_deadline: HOUR_AGO } }, 'closed'],
    ['deadline passed, asked already', { requestView: 'self_request', game: { signup_deadline: HOUR_AGO } }, 'pending'],
    ['deadline passed, manual approval', { game: { registration_mode: 'manual_approval', signup_deadline: HOUR_AGO } }, 'closed'],
  ])('%s', (_name, over, expected) => {
    expect(signupOffer(row(over))).toBe(expected);
  });

  it('join is the plain solo form only, and every view has one offer', () => {
    for (const facts of signupFactsMatrix()) {
      const offer = signupOffer(facts);
      expect(offer).toBe(offerForView(signupView(facts), facts.game));
      if (offer === 'join') {
        expect(isMatchplayMode(facts.game.game_mode)).toBe(false);
        expect(['club_member_form', 'friend_form', 'solo_open_form']).toContain(signupView(facts));
        expect(facts.isFull).toBe(false);
      }
    }
  });
});

// #2840: the app's own team screens. A rule beside `offerForView`, which stays
// as it is: old app builds still read `web` on a team round.
describe('teamSignupFor', () => {
  it('the team form for team_form, the yes/no for captain_invited, nothing else', () => {
    const seen = new Set<SignupView>();
    for (const facts of signupFactsMatrix()) {
      const view = signupView(facts);
      seen.add(view);
      const expected = view === 'team_form' ? 'form' : view === 'captain_invited' ? 'invited' : null;
      if (teamSignupFor(view) !== expected) {
        expect.fail(`${view}: ${teamSignupFor(view)}, expected ${expected}`);
      }
    }
    expect(seen).toContain('team_form');
    expect(seen).toContain('captain_invited');
  });

  it('leaves the old offer on a team round: web', () => {
    for (const facts of signupFactsMatrix()) {
      const view = signupView(facts);
      if (teamSignupFor(view) !== null) expect(offerForView(view, facts.game)).toBe('web');
    }
  });
});

describe('hasWayIn (#3192)', () => {
  it('has an answer for every view the page can show', () => {
    const unplaced = new Set<SignupView>();
    let wayIn = 0;
    for (const facts of signupFactsMatrix()) {
      const view = signupView(facts);
      const answer: unknown = hasWayIn(view, facts.game);
      if (typeof answer !== 'boolean') unplaced.add(view);
      // What the app can do itself is always a way in; «locked» and «closed» never are.
      const offer = offerForView(view, facts.game);
      if ((offer === 'join' || offer === 'request') && answer !== true) expect.fail(view);
      if ((offer === 'locked' || offer === 'closed') && answer !== false) expect.fail(view);
      if (answer === true) wayIn += 1;
    }
    expect([...unplaced]).toEqual([]);
    expect(wayIn).toBeGreaterThan(0);
  });

  it.each<[string, RowOverrides, boolean]>([
    ['a team form', { game: { registration_type: 'team', game_mode: 'best_ball' } }, true],
    ['an invitation waits', { hasPendingInvitation: true, game: { registration_mode: 'invite_only' } }, true],
    ['only invited teams', { game: { registration_mode: 'invite_only', registration_type: 'team', game_mode: 'best_ball' } }, false],
    ['a request form the server refuses', { game: { registration_mode: 'invite_only', registration_type: 'both', game_mode: 'best_ball' } }, false],
    ['a team round on a format without teams', { game: { registration_type: 'team' } }, false],
  ])('%s → %s', (_label, over, expected) => {
    const facts = row(over);
    expect(hasWayIn(signupView(facts), facts.game)).toBe(expected);
  });
});
