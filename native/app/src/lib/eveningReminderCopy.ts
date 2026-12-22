// native/app/src/lib/eveningReminderCopy.ts
// #2450 «Minn gjengen på runden» på «Klar?», og «Slik ser den ut» under bryteren.
// Samme ord som nettet: bryteren er `wizard.ready.reminder.*`, varselet
// `inbox.kinds.playerEveningReminder.*` i messages/no.json, og
// `eveningReminderCopy.parity.test.ts` holder dem like.
//
// **Enhetens lokaltid, ingen `Intl`.** Klokkeslettet og ukedagen leses med
// telefonens egne gettere, som `repeatWeeklyCopy.ts`: veiviserens runde står i
// telefonens tid. Selve varselet kvelden før formateres av serveren på rundens
// klokke (`buildNotificationText`); forhåndsvisningen viser det samme for en
// runde i telefonens sone.
import { PLAYER_REMINDER_HOUR } from '../../../../lib/games/eveningBeforeRules';

const pad = (n: number) => String(n).padStart(2, '0');

/** Klokkeslettet påminnelsen kommer, «20:00». */
export const REMINDER_TIME = `${pad(PLAYER_REMINDER_HOUR)}:00`;

export const EVENING_REMINDER_TEXT = {
  kicker: 'Påminnelse',
  title: 'Minn gjengen på runden',
  when: `Kvelden før, kl. ${REMINDER_TIME}`,
  previewKicker: 'Slik ser den ut',
  sender: 'Tørny',
} as const;

/** Det varselet sier, for forhåndsvisningen. */
export interface EveningReminderPreviewInput {
  gameName: string;
  /** Tee-off for flighten, ISO. */
  teeOffAt: string;
  courseName: string | null;
  teeName: string | null;
  /** Startgruppen, `null` når runden går ut samlet. */
  flight: number | null;
  /** Fornavnene på de andre i flighten; tomme navn telles i `more`. */
  mates: readonly string[];
  more: number;
}

export interface EveningReminderPreviewText {
  /** «fre. kl. 20:00». */
  stamp: string;
  /** «I morgen: Lørdagsrunden». */
  title: string;
  /** «09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas og Anders.» */
  detail: string;
}

/** `nb-NO`-forkortelsene `Intl` gir for `weekday: 'short'`, søndag først. */
const WEEKDAYS_SHORT = ['søn.', 'man.', 'tir.', 'ons.', 'tor.', 'fre.', 'lør.'] as const;

/** «Kari», «Kari og Ola», «Kari, Ola og Per», «Kari, Ola, Per og 2 til». */
function nameList(shown: readonly string[], more: number): string {
  const parts = [...shown];
  if (more > 0) parts.push(`${more} til`);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} og ${parts[parts.length - 1]}`;
}

/** Varselet slik en spiller får det kvelden før, eller `null` uten tidspunkt. */
export function eveningReminderPreviewText(input: EveningReminderPreviewInput): EveningReminderPreviewText | null {
  const teeOff = new Date(input.teeOffAt);
  if (Number.isNaN(teeOff.getTime())) return null;
  const evening = new Date(teeOff.getFullYear(), teeOff.getMonth(), teeOff.getDate() - 1, 12);
  const time = `${pad(teeOff.getHours())}:${pad(teeOff.getMinutes())}`;
  const lead = input.courseName ? `${time} på ${input.courseName}` : time;
  const tee = input.teeName;
  let detail: string;
  if (input.flight == null) {
    detail = tee ? `${lead}, ${tee} tee.` : `${lead}.`;
  } else {
    const flight = `flight ${input.flight}`;
    const withMates = input.mates.length > 0 ? ` med ${nameList(input.mates, input.more)}` : '';
    detail = tee
      ? `${lead}. ${tee} tee, og du går ut i ${flight}${withMates}.`
      : `${lead}. Du går ut i ${flight}${withMates}.`;
  }
  return {
    stamp: `${WEEKDAYS_SHORT[evening.getDay()]} kl. ${REMINDER_TIME}`,
    title: `I morgen: ${input.gameName.trim() || '…'}`,
    detail,
  };
}
