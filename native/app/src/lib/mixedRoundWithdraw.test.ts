// Type A: hva dialogene sier når noen trekker seg fra Byttelag.
import { buildMixedRoundConfig, type MixedRoundPart } from '../../../../lib/games/mixedRound';
import { cupBundle, cupScores } from '../test/miniCupFixtures';
import { mixedBundle, THREE_BY_SIX } from '../test/mixedRoundFixtures';
import { mixedRoundOpenHoles, mixedRoundWithdrawText } from './mixedRoundWithdraw';

// Alle har ført 12 hull. Even mangler hull 7 og 8, og et av dem er slettet igjen.
const scores = cupScores({ through: 12, lost: {} }).flatMap((row) =>
  row.userId !== 'even' || row.holeNumber < 7 || row.holeNumber > 8
    ? [row]
    : row.holeNumber === 8
      ? [{ ...row, strokes: null }]
      : [],
);

it('sier at poengene står, og nevner hullene spilleren mangler score på', () => {
  const text = mixedRoundWithdrawText(mixedBundle(), scores)!;
  expect(text.organiser('even')).toBe(
    'Even får ingen plassering. Poengene som er vunnet, står.\n\nEven mangler score på hull 7–8. Er de spilt, før scorene først.',
  );
  expect(text.organiser('tuva')).toBe('Tuva får ingen plassering. Poengene som er vunnet, står.');
  expect(text.self('even')).toMatch(/^Du trekker deg fra et pågående spill\..*\n\nDu mangler score på hull 7–8\./);
  expect(text.undo('even')).toMatch(/^Runden regnes som om Even aldri trakk seg\./);
  expect(text.undo(null)).toMatch(/^Runden regnes som om du aldri trakk deg\./);
});

it('sier hva som faller bort når de siste hullene mangler score', () => {
  const later = scores.filter((row) => row.userId !== 'even' || row.holeNumber < 7);
  const text = mixedRoundWithdrawText(mixedBundle(), later)!;
  expect(text.organiser('even')).toBe(
    'Even får ingen plassering. Poengene til og med hull 6 står. Even får ingen poeng for hullene etter det.\n\nEven mangler score på hull 7–12. Er de spilt, før scorene først.',
  );
  expect(text.ending(['tuva'])).toEqual({
    text: 'Trukne spillere får ingen plassering. Poengene de har vunnet, står.',
    notes: [],
  });
});

it('avslutningen der runden stopper: den første som gikk, sier hvor poengene slutter', () => {
  const bundle = mixedBundle({ game: { modeConfig: { ...THREE_BY_SIX, withdrawal: 'stop' } } });
  const lastHole: Record<string, number> = { even: 4, tuva: 6, aksel: 4 };
  const left = scores.filter((row) => row.holeNumber <= (lastHole[row.userId] ?? 12));
  const { notes } = mixedRoundWithdrawText(bundle, left)!.ending(['tuva', 'even', 'aksel']);
  expect(notes).toHaveLength(3);
  expect(notes.filter((note) => note.includes('faller bort'))).toEqual([
    'Even mangler score på hull 5–12. Er de spilt, før scorene først. Poengene til og med hull 4 står. Poeng etter det faller bort for alle.',
  ]);
});

it('der runden stopper, sier dialogen det også når ingen har spilt videre', () => {
  const bundle = mixedBundle({ game: { modeConfig: { ...THREE_BY_SIX, withdrawal: 'stop' } } });
  const text = mixedRoundWithdrawText(bundle, scores)!;
  expect(text.organiser('tuva')).toBe(
    'Tuva får ingen plassering. Poengene til og med hull 12 står. Poeng etter det faller bort for alle.',
  );
  expect(text.ending(['tuva']).text).toBe('Trukne spillere får ingen plassering. Poengene de har vunnet, står.');
});

it('er kortet levert, må det åpnes før scoren kan føres', () => {
  const bundle = mixedBundle();
  const players = bundle.players.map((p) => ({ ...p, submittedAt: '2026-09-01T09:00:00.000Z' }));
  expect(mixedRoundWithdrawText({ ...bundle, players }, scores)!.organiser('even')).toContain(
    'Even mangler score på hull 7–8, og kortet er levert. Er hullene spilt, åpne kortet og før scorene først.',
  );
});

it('hull som står åpne når alle har levert: i best ball bare når hele laget mangler score', () => {
  const bundle = mixedBundle();
  const players = bundle.players.map((p) => ({ ...p, submittedAt: '2026-09-01T09:00:00.000Z' }));
  // Hull 2 er best ball, hull 5 alle mot alle.
  const gaps = cupScores({ through: 12, lost: {} }).filter(
    (row) => row.userId !== 'even' || (row.holeNumber !== 2 && row.holeNumber !== 5),
  );
  expect(mixedRoundOpenHoles({ ...bundle, players }, gaps)).toEqual([
    'Hull 5 mangler score fra Even. Avslutter du nå, gir hullet ingen poeng.',
  ]);
  expect(mixedRoundOpenHoles(bundle, gaps)).toEqual([]);
});

it('en del med én samlet sum: slagene spillerne får, avgjør om det åpne hullet tar summen', () => {
  const parts = [
    { from: 1, to: 6, game: 'best_ball', pairing: '12-34', per: 'part', points: 5 },
    { from: 7, to: 18, game: 'all', per: 'hole', tie: 'none', points: 1 },
  ] satisfies MixedRoundPart[];
  const base = mixedBundle({ game: { modeConfig: buildMixedRoundConfig({ parts, scoring: 'net' }) } });
  // Alle har fire slag. De to på samme lag har enten fått ett slag på hvert hull, eller ingen.
  const withStrokes = (strokes: number) => ({
    ...base,
    players: base.players.map((p) => ({
      ...p,
      submittedAt: '2026-09-01T09:00:00.000Z',
      courseHandicap: (p.teamNumber ?? 0) <= 2 ? strokes : 0,
    })),
  });
  const other = new Set(base.players.filter((p) => (p.teamNumber ?? 0) > 2).map((p) => p.userId));
  const gap = cupScores({ through: 6, lost: {} }).filter((row) => row.holeNumber < 6 || !other.has(row.userId));
  expect(mixedRoundOpenHoles(withStrokes(18), gap)).toEqual([]);
  expect(mixedRoundOpenHoles(withStrokes(0), gap)).toEqual([
    expect.stringMatching(/^Hull 6 mangler score fra .+ og .+\. Avslutter du nå, gir hull 1–6 ingen poeng\.$/),
  ]);
});

it('en trukket spiller uten plass avgjør ikke hvor poengene slutter', () => {
  const base = mixedBundle({ game: { modeConfig: { ...THREE_BY_SIX, withdrawal: 'stop' } } });
  const extra = { ...base.players[0], userId: 'jon', teamNumber: null, withdrawnAt: '2026-09-01T09:00:00.000Z' };
  const text = mixedRoundWithdrawText({ ...base, players: [...base.players, extra] }, scores)!;
  expect(text.organiser('tuva')).toContain('Poengene til og med hull 12 står.');
});

it('uten slag på telefonen nevnes ingen hull, og teksten lover ikke mer enn den vet', () => {
  const text = mixedRoundWithdrawText(mixedBundle(), null)!;
  expect(text.organiser('even')).toBe(
    'Even får ingen plassering. Poengene til og med det siste hullet Even har score på, står.',
  );
  expect(text.ending(['even'])).toEqual({
    text: 'Trukne spillere får ingen plassering. Poengene til og med det siste hullet de har score på, står.',
    notes: [],
  });
});

it('andre formater beholder sine egne tekster', () => {
  expect(mixedRoundWithdrawText(cupBundle(), scores)).toBeNull();
});
