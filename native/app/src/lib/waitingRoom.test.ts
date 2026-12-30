// #2219: venterommet på spill-hjem i appen (Type A).
//
// Webben sier «Scorekortet åpner ved tee-off.» og teller ned, eller
// «Scorekortet åpner når arrangøren starter runden.» når ingen tee-off er satt.
// Appen sa det siste også når tee-off var satt, og da starter runden av seg
// selv. Begge overskriftene hentes fra `messages/no.json` og sammenlignes tegn
// for tegn, som i `loginCopy.test.ts`.
import source from '../../../../messages/no.json';
import { NO_START_TEXT, OPEN_ROUND_LABEL, WAITING_ROOM_TEXT, waitingRoomView, type WaitingRoomBlock } from './waitingRoom';

const NOW = Date.parse('2026-09-29T08:00:00.000Z');
const MINUTE = 60_000;

describe('waitingRoomView', () => {
  // #3174: starttiden har kommet eller ikke, setningen er den samme, og ingen teller ned.
  it.each([
    ['waits_for_round', WAITING_ROOM_TEXT.startsWithRound],
    ['cup_finished', source.admin.game.errors.cup_finished],
  ] as const)('%s: setningen, og ingen nedtelling', (block, headline) => {
    for (const minutes of [12, -5]) {
      const teeOff = new Date(NOW + minutes * MINUTE).toISOString();
      expect(waitingRoomView(teeOff, NOW, block)).toEqual({ headline, countdown: null, teeOffPassed: minutes < 0 });
    }
  });

  it.each<[string, string | null, ReturnType<typeof waitingRoomView>]>([
    [
      'uten tee-off',
      null,
      {
        headline: WAITING_ROOM_TEXT.opensWhenOrganizerStarts,
        countdown: null,
        teeOffPassed: false,
      },
    ],
    [
      'tee-off om 12 min',
      new Date(NOW + 12 * MINUTE).toISOString(),
      {
        headline: WAITING_ROOM_TEXT.opensAtTeeOff,
        countdown: 'Starter om 12 min',
        teeOffPassed: false,
      },
    ],
    [
      'tee-off akkurat nå',
      new Date(NOW).toISOString(),
      {
        headline: WAITING_ROOM_TEXT.opensAtTeeOff,
        countdown: 'Starter snart',
        teeOffPassed: true,
      },
    ],
    [
      'tee-off passert',
      new Date(NOW - 5 * MINUTE).toISOString(),
      {
        headline: WAITING_ROOM_TEXT.opensAtTeeOff,
        countdown: 'Starter snart',
        teeOffPassed: true,
      },
    ],
    [
      'tee-off med tidssone-offset leses som samme øyeblikk',
      '2026-09-29T10:12:00+02:00',
      {
        headline: WAITING_ROOM_TEXT.opensAtTeeOff,
        countdown: 'Starter om 12 min',
        teeOffPassed: false,
      },
    ],
    [
      'ugyldig dato',
      'ikke-en-dato',
      {
        headline: WAITING_ROOM_TEXT.opensWhenOrganizerStarts,
        countdown: null,
        teeOffPassed: false,
      },
    ],
  ])('%s', (_label, teeOffAt, expected) => {
    expect(waitingRoomView(teeOffAt, NOW)).toEqual(expected);
  });

  // #2204: står runden fast, lover ikke venterommet «Starter snart».
  it.each<[string, string, WaitingRoomBlock, ReturnType<typeof waitingRoomView>]>([
    [
      'sperre etter tee-off',
      new Date(NOW - 5 * MINUTE).toISOString(),
      'structural',
      { headline: WAITING_ROOM_TEXT.opensWhenFixed, countdown: null, teeOffPassed: true },
    ],
    [
      'kamp som ikke blir spilt',
      new Date(NOW - 5 * MINUTE).toISOString(),
      'decided_by_withdrawal',
      { headline: WAITING_ROOM_TEXT.willNotBePlayed, countdown: null, teeOffPassed: true },
    ],
    [
      'kamp som ikke blir spilt, før tee-off (#3174)',
      new Date(NOW + 12 * MINUTE).toISOString(),
      'decided_by_withdrawal',
      { headline: WAITING_ROOM_TEXT.willNotBePlayed, countdown: null, teeOffPassed: false },
    ],
    [
      'et trekk som venter på et valg, før tee-off (#3174)',
      new Date(NOW + 12 * MINUTE).toISOString(),
      'play_on_pending',
      { headline: WAITING_ROOM_TEXT.opensWhenFixed, countdown: null, teeOffPassed: false },
    ],
    [
      'sperre før tee-off teller fortsatt ned',
      new Date(NOW + 12 * MINUTE).toISOString(),
      'structural',
      {
        headline: WAITING_ROOM_TEXT.opensAtTeeOff,
        countdown: 'Starter om 12 min',
        teeOffPassed: false,
      },
    ],
  ])('%s', (_label, teeOffAt, block, expected) => {
    expect(waitingRoomView(teeOffAt, NOW, block)).toEqual(expected);
  });

  it('sier nøyaktig det samme som webben', () => {
    expect(WAITING_ROOM_TEXT).toEqual({
      opensAtTeeOff: source.game.home.scorecardOpensAtTeeOff,
      opensWhenOrganizerStarts: source.game.home.scorecardOpensWhenOrganizerStarts,
      opensWhenFixed: source.game.home.scorecardOpensWhenFixed,
      willNotBePlayed: source.game.home.matchWillNotBePlayed,
      startsWithRound: source.admin.game.errors.waits_for_round.split('. ')[0] + '.',
    });
    expect(OPEN_ROUND_LABEL).toBe(source.admin.game.cta.roundLink);
    expect(NO_START_TEXT.play_on_pending).toBe(source.admin.game.errors.play_on_pending);
  });
});
