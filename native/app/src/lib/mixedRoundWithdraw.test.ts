// Type A: hva dialogene sier når noen trekker seg fra Byttelag.
import { cupBundle, cupScores } from '../test/miniCupFixtures';
import { mixedBundle, THREE_BY_SIX } from '../test/mixedRoundFixtures';
import { mixedRoundWithdrawText } from './mixedRoundWithdraw';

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
