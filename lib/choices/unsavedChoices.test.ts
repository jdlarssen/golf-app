import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearUnsavedChoices,
  dismissUnsavedChoices,
  failedHit,
  getUnsavedChoices,
  startChoiceSave,
  subscribeUnsavedChoices,
  unsavedError,
  unsavedHoles,
} from './unsavedChoices';

const bingo = (what = 'Bingo til Nina', holeNumber = 7) =>
  startChoiceSave({ gameId: 'g1', holeNumber, keys: ['bingoUserId'], what });
const notices = (onScreen: { gameId: string; holeNumber: number } | null = null, gameIds = ['g1']) =>
  unsavedHoles(getUnsavedChoices(), gameIds, onScreen);

beforeEach(() => clearUnsavedChoices());

describe('unsavedChoices', () => {
  it('a failed choice stays until the same choice is saved', () => {
    bingo().failed('nett');
    expect(notices()).toEqual([{ gameId: 'g1', holeNumber: 7, whats: ['Bingo til Nina'] }]);
    const again = bingo();
    expect(notices()).toEqual([]);
    again.saved();
    expect(notices()).toEqual([]);
  });

  it('only the newest save of a choice reports: an old failure that answers late is not shown', () => {
    const first = bingo('Bingo til Nina');
    const second = bingo('Bingo til Ada');
    second.saved();
    first.failed('nett');
    expect(getUnsavedChoices()).toEqual([]);
  });

  it('an old success that answers late does not take away a newer failure', () => {
    const first = bingo('Bingo til Nina');
    const second = bingo('Bingo til Ada');
    second.failed('nett');
    first.saved();
    expect(notices()[0]?.whats).toEqual(['Bingo til Ada']);
  });

  it('a save that has answered cannot answer again', () => {
    const save = bingo();
    save.saved();
    save.failed('the read after the save failed');
    expect(getUnsavedChoices()).toEqual([]);
  });

  it('the hole on screen is left out, other holes come in order, and other rounds stay out', () => {
    bingo('Bingo til Nina', 9).failed('nett');
    bingo('Bingo til Ada', 7).failed('nett');
    startChoiceSave({ gameId: 'g2', holeNumber: 10, keys: ['wolf'], what: 'Wolf-valget' }).failed('nett');
    expect(notices().map((h) => h.holeNumber)).toEqual([7, 9]);
    expect(notices({ gameId: 'g1', holeNumber: 7 }).map((h) => h.holeNumber)).toEqual([9]);
    // The other half of a cup day is the same round for the player.
    expect(notices(null, ['g1', 'g2']).map((h) => h.holeNumber)).toEqual([7, 9, 10]);
  });

  it('GIR for two players is one line, and each ball is saved on its own', () => {
    const gir = (users: string[]) =>
      startChoiceSave({ gameId: 'g1', holeNumber: 3, keys: users.map((u) => `gir:${u}`), what: 'GIR' });
    gir(['nina', 'ada']).failed('nett');
    expect(notices()[0]?.whats).toEqual(['GIR']);
    gir(['nina']).saved();
    expect(getUnsavedChoices().map((e) => e.key)).toEqual(['gir:ada']);
  });

  it('closing a hole takes away its choices; one choice can be taken away alone', () => {
    startChoiceSave({ gameId: 'g1', holeNumber: 7, keys: ['bangoUserId'], what: 'Bango til Ada' }).failed('a');
    bingo().failed('b');
    const errorOf = (key: string) => unsavedError(getUnsavedChoices(), 'g1', 7, (k) => k === key);
    expect([errorOf('bangoUserId'), errorOf('bingoUserId'), errorOf('bongoUserId')]).toEqual(['a', 'b', null]);
    dismissUnsavedChoices('g1', 7, 'bangoUserId');
    expect([errorOf('bangoUserId'), errorOf('bingoUserId')]).toEqual([null, 'b']);
    dismissUnsavedChoices('g1', 7);
    expect(getUnsavedChoices()).toEqual([]);
  });

  it('after a clear, a save from before cannot report to the next player', () => {
    const save = bingo();
    clearUnsavedChoices();
    save.failed('nett');
    expect(getUnsavedChoices()).toEqual([]);
  });

  it('tells its listeners, and the list is the same object until something changes', () => {
    const listener = vi.fn();
    const stop = subscribeUnsavedChoices(listener);
    const before = getUnsavedChoices();
    bingo().saved();
    expect(getUnsavedChoices()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    bingo().failed('nett');
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    clearUnsavedChoices();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('remembers what the last failed tap on a ball said, until the choice is sent again', () => {
    const tap = (hit?: boolean) => startChoiceSave({ gameId: 'g', holeNumber: 5, keys: ['gir:a', 'gir:b'], what: 'GIR', hit });
    tap(true).failed('nett');
    expect(failedHit(getUnsavedChoices(), 'g', 5, ['gir:b'])).toBe(true);
    expect(failedHit(getUnsavedChoices(), 'g', 6, ['gir:b'])).toBeUndefined();
    tap(false).failed('nett');
    expect(failedHit(getUnsavedChoices(), 'g', 5, ['gir:b'])).toBe(false);
    tap().failed('nett');
    expect(failedHit(getUnsavedChoices(), 'g', 5, ['gir:b'])).toBeUndefined();
  });
});
