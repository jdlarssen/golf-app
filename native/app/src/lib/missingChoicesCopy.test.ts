import source from '../../../../messages/no.json';
import { goToHoleLabel, MISSING_CHOICES_TEXT, missingChoicesLine } from './missingChoicesCopy';

const player = (userId: string, name: string | null) => ({ userId, name, nickname: null });
const players = [player('kari', 'Kari Prøve'), player('ola', 'Ola Prøve'), player('x', null)];
const wolf = (...holes: number[]) => ({
  kind: 'wolf' as const,
  holes: holes.map((holeNumber) => ({ holeNumber, wolfUserId: 'kari' })),
});

describe('missingChoicesCopy', () => {
  it('is the web’s texts, character for character', () => {
    expect(source.game.missingChoices).toMatchObject(MISSING_CHOICES_TEXT);
  });

  it('says which holes and whose choice', () => {
    expect(missingChoicesLine(wolf(5), players)).toBe('Hull 5 mangler Wolf-valget til Kari. Hullet gir ingen poeng.');
    expect(missingChoicesLine(wolf(5, 9, 14), players)).toBe('Hull 5, 9 og 14 mangler Wolf-valget. Hullene gir ingen poeng.');
    expect(missingChoicesLine({ kind: 'wolf', holes: [{ holeNumber: 5, wolfUserId: 'x' }] }, players)).toBe(
      'Hull 5 mangler Wolf-valget. Hullet gir ingen poeng.',
    );
    expect(missingChoicesLine({ kind: 'bingo_bango_bongo', holes: [{ holeNumber: 5 }] }, players)).toBe(
      'Hull 5 mangler bingo, bango og bongo. Hullet gir ingen poeng.',
    );
    expect(goToHoleLabel(5)).toBe('Gå til hull 5');
  });
});
