import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { MIXED_ROUND_READY_SETUPS } from './mixedRound';

// #3209: what the web says before somebody withdraws from a round with new teams.
let admin: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin }));

import { withdrawalNotes } from './withdrawalNotes';

const NINA = { userId: 'nina', name: 'Nina' };
const JON = { userId: 'jon', name: 'Jon' };
const KARI = { userId: 'kari', name: null };
const upTo = (user_id: string, last: number) =>
  Array.from({ length: last }, (_, i) => ({ user_id, hole_number: i + 1, strokes: 4 }));

const game = (withdrawal: 'play_on' | 'stop' = 'play_on') => ({
  id: 'g1', course_id: 'c1', hole_from: 1, hole_to: 18,
  mode_config: { ...MIXED_ROUND_READY_SETUPS.three_by_six, withdrawal },
});
interface Row { users: { name: string; nickname: null }; user_id: string; team_number: number | null; withdrawn_at: string | null; submitted_at: string | null }
const AT = '2026-12-26T14:00:00Z';
const seat = (user_id: string, team_number: number | null, over: Partial<Row> = {}): Row =>
  ({ user_id, users: { name: user_id, nickname: null }, team_number, withdrawn_at: null, submitted_at: null, ...over });
const FOUR = [seat('nina', 1), seat('jon', 2), seat('kari', 3), seat('per', 4)];
/** Jon and Per have played 12 holes, Kari 11 and Nina 10. */
const PLAYED = [...upTo('nina', 10), ...upTo('jon', 12), ...upTo('kari', 11), ...upTo('per', 12)];
const COURSE = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1,
}));
const setUp = (over: { scores?: object; players?: Row[] } = {}) => {
  admin = buildSupabaseMock([], {}, {
    byTable: {
      scores: [over.scores ?? { data: PLAYED, error: null }],
      game_players: [{ data: over.players ?? FOUR, error: null }],
      course_holes: [{ data: COURSE, error: null }],
    },
  });
};
beforeEach(() => setUp());

const NINA_LACKS = 'Nina mangler score på hull 11–12. Er de spilt, før scorene først.';
const LAST_ONE = 'Trekkes alle unntatt én, får den siste ingen poeng for hull der de andre mangler score.';
const KARI_LACKS = 'Du mangler score på hull 12. Er det spilt, før scoren først.';

describe('withdrawalNotes', () => {
  it('names the holes, one sentence per player who lacks a score, from one read', async () => {
    const notes = await withdrawalNotes(game());
    expect(notes.missing([NINA, JON, KARI])).toEqual([NINA_LACKS, KARI_LACKS]);
    expect(admin.__fromCalls.filter((c) => c.table === 'scores' && c.method === 'select')).toHaveLength(1);
  });

  it('the page for one player says what they lose', async () => {
    const notes = await withdrawalNotes(game());
    expect(notes.dialog(NINA)).toEqual({
      text: 'Nina får ingen plassering. Poengene til og med hull 10 står. Nina får ingen poeng for hullene etter det.',
      missing: NINA_LACKS,
    });
    expect(notes.dialog(JON)).toEqual({ text: 'Jon får ingen plassering. Poengene som er vunnet, står.', missing: null });
    expect(notes.dialog(KARI).text).toContain('Poengene til og med hull 11 står. Du får ingen poeng for hullene etter det.');
  });

  // Nobody is ticked when the page is written.
  it('a list of players says what is lost if each of them withdraws', async () => {
    const notes = await withdrawalNotes(game());
    expect(notes.ending([NINA, JON, KARI])).toEqual({
      text: 'Trukne spillere får ingen plassering. Poengene til og med det siste hullet de har score på, står.',
      notes: [
        `${NINA_LACKS} Hvis Nina trekkes: Poengene til og med hull 10 står. Nina får ingen poeng for hullene etter det.`,
        `${KARI_LACKS} Hvis du trekker deg: Poengene til og med hull 11 står. Du får ingen poeng for hullene etter det.`,
        LAST_ONE,
      ],
    });
    expect(notes.ending([JON])).toEqual({
      text: 'Trukne spillere får ingen plassering. Poengene de har vunnet, står.',
      notes: [],
    });
  });

  it('in a round that stops, the lowest hole counts when several withdraw', async () => {
    const { notes } = (await withdrawalNotes(game('stop'))).ending([NINA, KARI]);
    expect(notes).toEqual([
      `${NINA_LACKS} Hvis Nina trekkes: Poengene til og med hull 10 står. Poeng etter det faller bort for alle.`,
      `${KARI_LACKS} Hvis du trekker deg: Poengene til og med hull 11 står. Poeng etter det faller bort for alle.`,
      'Trekkes flere, gjelder det laveste hullet.',
    ]);
  });

  // The last one has nobody to win from on the holes the others lack.
  it('the round plays on, and all but one can be ticked: says what that costs the last one', async () => {
    const PER = { userId: 'per', name: 'Per' };
    const notes = await withdrawalNotes(game());
    expect(notes.ending([NINA, KARI, PER]).notes.at(-1)).toBe(LAST_ONE);
    expect(notes.ending([NINA, KARI]).notes).not.toContain(LAST_ONE);
    // «Trekk» takes one at a time there, and each says it itself.
    expect(notes.playing([NINA, KARI, PER]).notes).not.toContain(LAST_ONE);
    expect((await withdrawalNotes(game('stop'))).ending([NINA, KARI, PER]).notes).not.toContain(LAST_ONE);
  });

  it('a round that has stopped already has no more to lose', async () => {
    setUp({ players: FOUR.map((p) => (p.user_id === 'nina' ? { ...p, withdrawn_at: AT } : p)) });
    const notes = await withdrawalNotes(game('stop'));
    expect(notes.ending([KARI])).toEqual({
      text: 'Trukne spillere får ingen plassering. Poengene de har vunnet, står.',
      notes: [KARI_LACKS],
    });
  });

  // On «Styr spillere» the round goes on, so nobody has to have played further.
  it('the round goes on after the withdrawal: a round that stops says so', async () => {
    const notes = await withdrawalNotes(game('stop'));
    expect(notes.dialog(JON).text).toBe(
      'Jon får ingen plassering. Poengene til og med hull 12 står. Poeng etter det faller bort for alle.',
    );
    expect(notes.playing([JON]).notes).toEqual([
      'Hvis Jon trekkes: Poengene til og med hull 12 står. Poeng etter det faller bort for alle.',
    ]);
    expect(notes.ending([JON]).notes).toEqual([]);
  });

  it('a delivered card must be opened before the score is entered', async () => {
    setUp({ players: FOUR.map((p) => ({ ...p, submitted_at: AT })) });
    expect((await withdrawalNotes(game())).dialog(NINA).missing).toBe(
      'Nina mangler score på hull 11–12, og kortet er levert. Er hullene spilt, åpne kortet og før scorene først.',
    );
  });

  it('a withdrawn player without a seat does not decide where the points end', async () => {
    setUp({ players: [...FOUR, seat('ola', null, { withdrawn_at: AT })] });
    expect((await withdrawalNotes(game('stop'))).dialog(JON).text).toContain('Poengene til og med hull 12 står.');
  });

  it('names the holes that are open when the round is finished, and whether a withdrawal saves the points', async () => {
    const nameOf = (id: string) => ({ nina: 'Nina', kari: 'Kari' })[id] ?? id;
    const notes = await withdrawalNotes(game());
    // Holes 10 to 12 are singles: Nina meets one, Kari the other.
    expect(notes.openHoles(nameOf)).toEqual([
      'Hull 11 mangler score fra Nina. Avslutter du nå, gir hullet ingen poeng i den singelen.',
      'Hull 12 mangler score fra Nina og Kari. Avslutter du nå, gir hullet ingen poeng.',
    ]);
    // Nina can be ticked, and the one she meets then wins the hole alone.
    expect(notes.openHoles(nameOf, ['nina'])).toEqual([
      'Hull 11 mangler score fra Nina. Avslutter du uten å trekke noen, gir hullet ingen poeng i den singelen.',
      'Hull 12 mangler score fra Nina og Kari. Avslutter du uten å trekke noen, gir hullet ingen poeng.',
    ]);
  });

  it('a failed read promises nothing about the holes, and is not «nobody lacks one»', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    setUp({ scores: { data: null, error: { message: 'boom' } } });
    const notes = await withdrawalNotes(game());
    const first = 'Mangler en spiller score på hull som er spilt, før scorene først.';
    expect(notes.missing([NINA])).toEqual([first]);
    expect(notes.dialog(NINA)).toEqual({
      text: 'Nina får ingen plassering. Poengene til og med det siste hullet Nina har score på, står.',
      missing: first,
    });
    expect(notes.ending([NINA])).toEqual({
      text: 'Trukne spillere får ingen plassering. Poengene til og med det siste hullet de har score på, står.',
      notes: [first],
    });
    expect(notes.openHoles(String)).toEqual([first]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('says nothing about a list with nobody in it', async () => {
    const notes = await withdrawalNotes(game());
    expect(notes.missing([])).toEqual([]);
    expect(notes.ending([]).notes).toEqual([]);
  });
});
