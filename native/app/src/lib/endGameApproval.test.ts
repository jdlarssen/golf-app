// K7-18 (#3042): who can approve the cards that block «Avslutt runden» (Type A).
// The rule is `fellowPlayerCanApprove` and `ownCardApproval`; this only tells the
// failure text which way out to name.
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { BundlePlayer } from '../data/gameBundle';
import { approvalHelpFor } from './endGameApproval';
import { toRoster } from './roster';

const MODE: GameMode = 'stableford';
const PER = 'per';
const KARI = 'kari';
const OLA = 'ola';

function player(userId: string, over: Partial<BundlePlayer> = {}): BundlePlayer {
  return {
    userId,
    name: userId,
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: null,
    teeGender: 'mens',
    acceptedAt: null,
    submittedAt: '2026-12-03T10:00:00.000Z',
    approvedAt: null,
    rejectionReason: null,
    withdrawnAt: null,
    withdrawnByUserId: null,
    submittedByUserId: null,
    isGuest: false,
    ...over,
  } as BundlePlayer;
}

const help = (players: BundlePlayer[], blocked: string[]) =>
  approvalHelpFor(toRoster(players), MODE, PER, blocked);

describe('approvalHelpFor', () => {
  it('the organiser delivered both cards in a game for two: only «på vegne av gruppa» works for the other card', () => {
    const players = [
      player(PER, { submittedByUserId: PER }),
      player(KARI, { submittedByUserId: PER }),
    ];
    expect(help(players, [KARI])).toBe('on_behalf');
  });

  it('a fellow player can still approve: the old line stands', () => {
    const players = [
      player(PER, { submittedByUserId: PER }),
      player(KARI, { submittedByUserId: PER }),
      player(OLA, { submittedByUserId: OLA }),
    ];
    expect(help(players, [KARI])).toBe('peer');
  });

  it('the organiser own card with a fellow player to approve it: the old line stands', () => {
    const players = [
      player(PER, { submittedByUserId: PER }),
      player(KARI, { submittedByUserId: PER, approvedAt: '2026-12-03T11:00:00.000Z' }),
    ];
    expect(help(players, [PER])).toBe('peer');
  });

  it('the organiser own card with nobody to approve it: the way out for the own card', () => {
    const players = [
      player(PER, { submittedByUserId: KARI }),
      player(KARI, { submittedByUserId: KARI, withdrawnAt: '2026-12-03T09:00:00.000Z' }),
    ];
    expect(help(players, [PER])).toBe('own_card');
  });

  it('the organiser plays with guests only: nobody can approve the own card, and the guest card is approved on behalf of the group', () => {
    const players = [
      player(PER, { submittedByUserId: PER }),
      player(KARI, { submittedByUserId: PER, isGuest: true }),
      player(OLA, { submittedByUserId: PER, isGuest: true }),
    ];
    expect([help(players, [PER]), help(players, [KARI])]).toEqual(['own_card', 'on_behalf']);
  });

  it('a card that waits for its marker: neither a fellow player nor the organiser is named', () => {
    const players = [
      player(PER, { submittedByUserId: PER, markerUserId: 'marker' }),
      player(KARI, { submittedByUserId: PER, markerUserId: 'marker' }),
    ];
    expect([help(players, [KARI]), help(players, [PER]), help(players, [PER, KARI])]).toEqual(['marker', 'marker', 'marker']);
  });

  it('the own card and others, and no fellow player can approve any: each card has its own way out', () => {
    const delivered = [
      player(PER, { submittedByUserId: KARI }),
      player(KARI, { submittedByUserId: PER }),
    ];
    const guests = [
      player(PER, { submittedByUserId: PER }),
      player(KARI, { submittedByUserId: KARI, isGuest: true }),
    ];
    expect([help(delivered, [PER, KARI]), help(guests, [PER, KARI])]).toEqual(['per_card', 'per_card']);
  });

  it('a guest delivered the own card: only the organiser can approve it', () => {
    const players = [player(PER, { submittedByUserId: PER }), player(KARI, { submittedByUserId: KARI, isGuest: true })];
    expect(help(players, [KARI])).toBe('on_behalf');
  });

  it('a fellow player can approve one of them, or nothing is blocked: the old line stands', () => {
    const players = [
      player(PER, { submittedByUserId: PER }),
      player(KARI, { submittedByUserId: PER, isGuest: true }),
      player(OLA, { submittedByUserId: OLA }),
    ];
    expect(help(players, [PER, KARI])).toBe('peer');
    expect(help(players, [])).toBe('peer');
  });
});
