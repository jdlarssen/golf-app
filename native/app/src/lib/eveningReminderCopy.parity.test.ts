// #2450: «Minn gjengen på runden» i appen bruker nettets ord. Bryteren er
// `wizard.ready.reminder.*`, varselet `inbox.kinds.playerEveningReminder.*` i
// messages/no.json. Varselets maler fylles her med enkel innsetting (ingen
// av dem har flertallsformer), og appens tekst må bli den samme.
import source from '../../../../messages/no.json';
import { EVENING_REMINDER_TEXT, REMINDER_TIME, eveningReminderPreviewText } from './eveningReminderCopy';

const reminder = source.wizard.ready.reminder;
const kind = source.inbox.kinds.playerEveningReminder;

/** `{navn}` byttet med verdiene, som next-intl gjør for maler uten ICU-former. */
function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_m, key: string) => {
    if (!(key in values)) throw new Error(`mangler verdi for {${key}}`);
    return String(values[key]);
  });
}

function names(shown: readonly string[], more: number): string {
  const parts = [...shown, ...(more > 0 ? [fill(kind.more, { count: more })] : [])];
  const [a, b, c, d] = parts;
  if (parts.length === 1) return a!;
  if (parts.length === 2) return fill(kind.list2, { a: a!, b: b! });
  if (parts.length === 3) return fill(kind.list3, { a: a!, b: b!, c: c! });
  return fill(kind.list4, { a: a!, b: b!, c: c!, d: d! });
}

// Lørdag 3. oktober 2026 kl. 09:00 på telefonens klokke.
const teeOffAt = new Date(2026, 9, 3, 9, 0).toISOString();
const time = '09:00';
const base = {
  gameName: 'Lørdagsrunden',
  teeOffAt,
  courseName: 'Byneset North' as string | null,
  teeName: 'Gul' as string | null,
  flight: 1 as number | null,
  mates: ['Marte', 'Jonas', 'Anders'] as string[],
  more: 0,
};

describe('«Minn gjengen på runden»: appens ord er nettets', () => {
  it('bryteren, linja under, overskriftene og avsenderen', () => {
    expect(EVENING_REMINDER_TEXT.kicker).toBe(reminder.kicker);
    expect(EVENING_REMINDER_TEXT.title).toBe(reminder.title);
    expect(EVENING_REMINDER_TEXT.when).toBe(fill(reminder.when, { time: REMINDER_TIME }));
    expect(EVENING_REMINDER_TEXT.previewKicker).toBe(reminder.previewKicker);
    expect(EVENING_REMINDER_TEXT.sender).toBe(reminder.sender);
    expect(REMINDER_TIME).toBe('20:00');
  });

  it('tittelen og tidspunktet for varselet', () => {
    const text = eveningReminderPreviewText(base)!;
    expect(text.title).toBe(fill(kind.title, { gameName: 'Lørdagsrunden' }));
    // Fredag kveld før lørdagsrunden.
    expect(text.stamp).toBe(fill(reminder.stamp, { weekday: 'fre.', time: REMINDER_TIME }));
  });

  const lead = fill(kind.lead, { time, courseName: 'Byneset North' });
  it.each([
    ['med flight og medspillere', base, fill(kind.detailFlightTee, { lead, teeName: 'Gul', n: 1, names: names(base.mates, 0) })],
    ['over tre medspillere', { ...base, mates: ['Kari', 'Ola', 'Per'], more: 2 }, fill(kind.detailFlightTee, { lead, teeName: 'Gul', n: 1, names: names(['Kari', 'Ola', 'Per'], 2) })],
    ['flight uten andre', { ...base, mates: [] }, fill(kind.detailFlightTeeAlone, { lead, teeName: 'Gul', n: 1 })],
    ['flight uten tee', { ...base, teeName: null }, fill(kind.detailFlight, { lead, n: 1, names: names(base.mates, 0) })],
    ['flight uten tee og uten andre', { ...base, teeName: null, mates: [] }, fill(kind.detailFlightAlone, { lead, n: 1 })],
    ['ute samlet', { ...base, flight: null, mates: [] }, fill(kind.detailTee, { lead, teeName: 'Gul' })],
    ['ute samlet uten tee', { ...base, flight: null, mates: [], teeName: null }, fill(kind.detailPlain, { lead })],
    ['uten bane', { ...base, courseName: null, flight: null, mates: [] }, fill(kind.detailTee, { lead: fill(kind.leadNoCourse, { time }), teeName: 'Gul' })],
  ])('%s', (_label, input, expected) => {
    expect(eveningReminderPreviewText(input)!.detail).toBe(expected);
  });

  it('teksten fra tegningen, ord for ord', () => {
    expect(eveningReminderPreviewText(base)!.detail).toBe(
      '09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas og Anders.',
    );
  });

  it('uten tidspunkt finnes ingen forhåndsvisning', () => {
    expect(eveningReminderPreviewText({ ...base, teeOffAt: 'ikke en dato' })).toBeNull();
  });
});
