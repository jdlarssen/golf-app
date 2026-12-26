import messages from '../../../../messages/no.json';
import { SIDE_CONTEST_TEXT } from './sideContestCopy';
import { givenTo, UNSAVED_CHOICE_TEXT, unsavedChoiceLine } from './unsavedChoiceCopy';
import { WOLF_CHANGE_TEXT } from './wolfHole';

// Samme rad og samme varsel på begge flater, tegn for tegn.
describe('tekstene om et valg som ikke ble lagret, er webbens', () => {
  it('varselet', () => {
    // «Lukk» er synlig tekst bare på nett; appen har et kryss.
    const { close, ...web } = messages.holes.unsavedChoice;
    expect(close).toBe('Lukk');
    expect(UNSAVED_CHOICE_TEXT).toEqual(web);
  });

  it('raden og «Endre valget»', () => {
    expect(SIDE_CONTEST_TEXT.rowNotSaved).toBe(messages.holes.sideContest.rowNotSaved);
    expect(WOLF_CHANGE_TEXT.change).toBe(messages.holes.wolf.change);
    expect(WOLF_CHANGE_TEXT.current).toBe(messages.holes.wolf.current);
  });

  it('setter inn hull og valg, også når navnet har tegn som betyr noe for replace', () => {
    expect(unsavedChoiceLine(7, givenTo('Bingo', 'Nina'))).toBe('Hull 7: Bingo til Nina ble ikke lagret.');
    expect(unsavedChoiceLine(7, givenTo('Bingo', null))).toBe('Hull 7: Bingo ble ikke lagret.');
    expect(unsavedChoiceLine(7, givenTo('Bingo', '$&'))).toBe('Hull 7: Bingo til $& ble ikke lagret.');
  });
});
