// #3101: ordene i Klubbhuset. «Klubbhuset» og «Ingen baner heter det» er nettets.
import source from '../../../../messages/no.json';
import { KLUBBHUS_TEXT, courseMeta, teeCountText } from './klubbhusCopy';

it('deler ordene med nettet', () => {
  expect(KLUBBHUS_TEXT.heading).toBe(source.nav.clubhouse);
  expect(KLUBBHUS_TEXT.noMatch).toBe(source.wizard.sections.basics.noMatch);
});

it('linja under en bane, som tegningen', () => {
  expect(courseMeta({ holeCount: 18, par: 72, teeCount: 1 })).toBe('18 hull · par 72 · 1 tee');
  expect(courseMeta({ holeCount: 9, par: 35, teeCount: 2 })).toBe('9 hull · par 35 · 2 tee-er');
  expect(teeCountText(0)).toBe('0 tee-er');
});
