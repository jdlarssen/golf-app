// Type A: hva dialogene sier når noen trekker seg fra Byttelag.
import { cupBundle, cupScores } from '../test/miniCupFixtures';
import { mixedBundle } from '../test/mixedRoundFixtures';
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
  expect(text.missing('tuva')).toBeNull();
  expect(text.undo('even')).toMatch(/^Runden regnes som om Even aldri trakk seg\./);
  expect(text.undo(null)).toMatch(/^Runden regnes som om du aldri trakk deg\./);
});

it('uten slag på telefonen nevnes ingen hull', () => {
  expect(mixedRoundWithdrawText(mixedBundle(), [])!.missing('even')).toBeNull();
});

it('andre formater beholder sine egne tekster', () => {
  expect(mixedRoundWithdrawText(cupBundle(), scores)).toBeNull();
});
