import { describe, expect, it } from 'vitest';
import { GAME_NAME_MAX, KNOCKOUT_NAME_MAX } from '@/lib/moderation/textLimits';
import { ballGameName, ballTeeOffs, readKnockoutRequest, readRoundPlan } from './roundPlan';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const seats = (from: number) => [from, from + 1, from + 2, from + 3].map(id);
const plan = {
  balls: [seats(1), seats(5)],
  courseId: id(50),
  teeBoxId: id(51),
  firstTeeOffAt: '2099-05-01T08:00:00.000Z',
  intervalMinutes: 10,
  timezone: 'Europe/Oslo',
};
const knockout = {
  ...plan,
  id: id(99),
  name: '  Vårcupen ',
  tie: 'last_hole_won',
  draw: 'random',
  round2For: 'all',
  allowancePct: 85,
  eveningReminder: false,
};

describe('the name and the tee time of each ball', () => {
  it('letters in round 1 and numbers in round 2', () => {
    expect(ballGameName('Vårcupen', 1, 4)).toBe('Vårcupen, runde 1, ball D');
    expect(ballGameName('Vårcupen', 2, 1)).toBe('Vårcupen, runde 2, ball 1');
  });

  it('the longest name a form may let in fits in the name of a game', () => {
    expect(ballGameName('x'.repeat(KNOCKOUT_NAME_MAX), 1, 1)).toHaveLength(GAME_NAME_MAX);
  });

  it('ball by ball, as many minutes apart as the organiser chose', () => {
    expect(ballTeeOffs('2099-05-01T08:00:00.000Z', 12, 4)).toEqual([
      '2099-05-01T08:00:00.000Z',
      '2099-05-01T08:12:00.000Z',
      '2099-05-01T08:24:00.000Z',
      '2099-05-01T08:36:00.000Z',
    ]);
  });
});

describe('what the app sends', () => {
  it('a whole knockout, with the spaces around the name taken off', () => {
    expect(readKnockoutRequest(knockout)).toEqual({ ...knockout, name: 'Vårcupen', size: 8 });
  });

  it('the same id and the same time are written the same way', () => {
    const upper = (value: string) => value.toUpperCase();
    const mixed = 'abcdef00-0000-4000-8000-000000000001';
    const sent = {
      ...knockout, id: upper(mixed), courseId: upper(mixed), teeBoxId: upper(mixed),
      balls: [[mixed, ...seats(2).slice(1)].map(upper), seats(5)], firstTeeOffAt: '2099-05-01T10:00:00+02:00',
    };
    expect(readKnockoutRequest(sent)).toMatchObject({
      id: mixed, courseId: mixed, teeBoxId: mixed, balls: [[mixed, ...seats(2).slice(1)], seats(5)], firstTeeOffAt: '2099-05-01T08:00:00.000Z',
    });
  });

  it('a round alone', () => {
    expect(readRoundPlan({ ...plan, somethingElse: 1 })).toEqual(plan);
  });

  it.each<[string, Record<string, unknown>]>([
    ['three balls', { balls: [seats(1), seats(5), seats(9)] }],
    ['no balls', { balls: [] }],
    ['a ball with three players', { balls: [seats(1), seats(5).slice(1)] }],
    ['a player that is not an id', { balls: [seats(1), [...seats(5).slice(1), 'anna']] }],
    ['no course', { courseId: null }],
    ['no tee', { teeBoxId: '' }],
    ['a time that is not one', { firstTeeOffAt: 'i morgen' }],
    ['a number for a time', { firstTeeOffAt: '1' }],
    ['a time without a zone', { firstTeeOffAt: '2099-05-01T08:00:00' }],
    ['a day that is not one', { firstTeeOffAt: '2099-13-41T08:00:00Z' }],
    ['nine minutes', { intervalMinutes: 9 }],
    ['a zone that is not one', { timezone: 'Hjemme' }],
    ['an id that is not one', { id: 'x' }],
    ['no name', { name: '  ' }],
    ['another rule', { tie: 'coin' }],
    ['another draw', { draw: 'luck' }],
    ['another round 2', { round2For: 'top_two' }],
    ['a share above 100', { allowancePct: 101 }],
    ['half a percent', { allowancePct: 0.5 }],
    ['no answer about the reminder', { eveningReminder: undefined }],
  ])('%s is not taken', (_name, wrong) => {
    expect(readKnockoutRequest({ ...knockout, ...wrong })).toBeNull();
  });
});
