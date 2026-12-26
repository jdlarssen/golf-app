// native/app/src/lib/syncBannerCopy.ts
// Native #1980: tekstene i appens SyncBanner (`components/sync/SyncBanner.tsx`).
//
// Samme arbeidsdeling som de andre `*Copy.ts`: skjermen viser, teksten bor her.
// Alt er webbens `messages/no.json → SyncBanner` tegn for tegn, og
// `syncBannerCopy.test.ts` låser det: et slag som ikke kom fram skal forklares
// likt på begge flater. ICU-flertallet kan ikke leses i appen, så grenene står
// hver for seg og testen sjekker at begge finnes i kilden.
import { isOwnRecord, type lostCards } from '../../../../lib/sync/conflictGroups';
import type { LostRound } from '../../../../lib/sync/lostPerRound';
import type { RefusedPlayer, RefusedStroke, SyncPerson } from '../../../../lib/sync/refusedStrokes';
import type { ConflictRecord } from '../data/db';
import { formatNameList } from './display';

export const SYNC_BANNER_TEXT = {
  /** `quarantineHoles`, med `{holes}` byttet ut. */
  quarantineHoles: 'Hull {holes} ble ikke lagret.',
  /** `quarantineOtherGame`, grenene `one` og `other` (`#` er antallet). */
  quarantineOtherGameOne: 'Ett slag fra en annen runde ble ikke lagret.',
  quarantineOtherGameOther: '# slag fra en annen runde ble ikke lagret.',
  abandonedMessage: 'Kunne ikke lagre {count} slag. Kontakt arrangøren.',
  quarantineRecoveryHint:
    'Tast slaget på nytt mens runden er i gang, så prøver appen å sende det igjen.',
  /** #2211: all karantene er låste avslag (levert kort / runden er over). */
  quarantineLockedHint:
    'Kortet er levert eller runden er over, så endringen kom ikke med. Si fra til arrangøren hvis tallet må rettes.',
  quarantineDetailsTitle: 'Tekniske detaljer',
  quarantineDismiss: 'Fjern varselet',
  quarantineDismissConfirm: 'Vil du fjerne varselet? Da er tallene borte fra telefonen.',
  quarantineDismissOffline: 'Får ikke kontakt med Tørny nå. Prøv igjen når du har nett.',
  retry: 'Prøv igjen',
  retrying: 'Sender…',
  conflictNoticeTeamDelivered:
    'Hull {holes}: Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.',
  /** Samme grunn under linja om slag fra en annen runde. */
  conflictTeamDeliveredHint:
    'Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.',
  conflictDismiss: 'OK',
  /** Tall kortet ikke tok (`lib/sync/conflictGroups.ts`), og tall en annen telefon byttet ut. */
  lostTitleOwn: 'Kom ikke med på kortet ditt',
  lostTitle: 'Kom ikke med på kortet til {name}',
  lostLine: 'Hull {hole}: {typed} {now}',
  lostLineFor: '{name}, hull {hole}: {typed} {now}',
  lostTyped: 'du førte {strokes}.',
  lostTypedCleared: 'du tømte hullet.',
  lostCardHas: 'Kortet har {strokes}.',
  lostCardEmpty: 'Kortet er tomt der.',
  lostNowHas: 'Nå står det {strokes}.',
  lostNowEmpty: 'Nå er hullet tomt.',
  lostWithdrawnOwn: 'Du er trukket fra runden, så endringen kom ikke med.',
  lostWithdrawn: '{name} er trukket fra runden, så endringen kom ikke med.',
  lostUnknownName: 'Spilleren',
  /** Slag serveren sier nei til for en medspiller (`lib/sync/refusedStrokes.ts`). */
  refusedPlayer: 'Du kan ikke lenger føre for {name}. Ikke sendt: {list}.',
  refusedPlayerHint: 'Gi tallene til den som fører for {name} nå.',
  /** Spilleren er ikke i runden lenger, eller har ikke noe navn. */
  refusedUnknownPlayer: 'en medspiller',
  refusedUnknownHint: 'Gi tallene til arrangøren.',
  refusedStrokes: '{strokes} på hull {hole}',
  /** `refusedPutts`, grenene `one` og `other` (`#` er antallet). */
  refusedPuttsOne: '# putt på hull {hole}',
  refusedPuttsOther: '# putter på hull {hole}',
  refusedCleared: 'tomt på hull {hole}',
} as const;

/**
 * «3», «3 og 7», «3, 7 og 12» — det webbens `formatHoleList` får fra
 * `Intl.ListFormat('no')`. Oppramsingen er appens `formatNameList`.
 */
export function formatHoleList(holes: readonly number[]): string {
  return formatNameList(holes.map(String));
}

export function quarantineHolesText(holes: readonly number[]): string {
  return SYNC_BANNER_TEXT.quarantineHoles.replace('{holes}', formatHoleList(holes));
}

export function quarantineOtherGameText(count: number): string {
  return count === 1
    ? SYNC_BANNER_TEXT.quarantineOtherGameOne
    : SYNC_BANNER_TEXT.quarantineOtherGameOther.replace('#', String(count));
}

export function abandonedText(count: number): string {
  return SYNC_BANNER_TEXT.abandonedMessage.replace('{count}', String(count));
}

/** Laget har levert, i runden på skjermen. */
export function teamDeliveredText(holes: readonly number[]): string {
  return SYNC_BANNER_TEXT.conflictNoticeTeamDelivered.replace('{holes}', formatHoleList(holes));
}

const T = SYNC_BANNER_TEXT;

// Navnet settes inn som funksjon: et «$» i et navn er ikke et mønster.
function withName(template: string, name: string): string {
  return template.replace('{name}', () => name);
}

function nameOf(userId: string, people: readonly SyncPerson[], unknown: string): string {
  return people.find((p) => p.userId === userId)?.name || unknown;
}

function lostLine(template: string, { holeNumber, localStrokes }: ConflictRecord, now: string): string {
  const typed = localStrokes == null ? T.lostTypedCleared : T.lostTyped.replace('{strokes}', String(localStrokes));
  return template.replace('{hole}', String(holeNumber)).replace('{typed}', typed).replace('{now}', now);
}

/** Ett kort som ikke tok imot tall: overskriften, en linje per hull, og om spilleren er trukket. */
export function lostCardTexts(
  { userId, own, records }: ReturnType<typeof lostCards>[number],
  people: readonly SyncPerson[],
): { title: string; lines: string[]; withdrawn: string | null } {
  return {
    title: own ? T.lostTitleOwn : withName(T.lostTitle, nameOf(userId, people, T.refusedUnknownPlayer)),
    lines: records.map((r) =>
      lostLine(T.lostLine, r, r.serverStrokes == null ? T.lostCardEmpty : T.lostCardHas.replace('{strokes}', String(r.serverStrokes))),
    ),
    withdrawn: !records.some((r) => r.locked === 'withdrawn')
      ? null
      : own
        ? T.lostWithdrawnOwn
        : withName(T.lostWithdrawn, nameOf(userId, people, T.lostUnknownName)),
  };
}

/** «Kari, hull 5: du førte 6. Nå står det 4.» */
export function replacedText(record: ConflictRecord, people: readonly SyncPerson[]): string {
  const now = record.serverStrokes == null ? T.lostNowEmpty : T.lostNowHas.replace('{strokes}', String(record.serverStrokes));
  return isOwnRecord(record)
    ? lostLine(T.lostLine, record, now)
    : withName(lostLine(T.lostLineFor, record, now), nameOf(record.userId, people, T.lostUnknownName));
}

/** Linjene på Hjem. Nettet har ikke dem: der står varselet på alle sidene. */
export const HOME_LOST_TEXT = {
  lost: 'slag kom ikke med.',
  refused: 'slag er ikke sendt.',
  action: 'Se hvilke.',
  unknownRound: 'En annen runde',
} as const;

export function lostRoundTexts({ lost, refused }: LostRound, roundName: string | undefined): { message: string; action: string }[] {
  return ([[lost, HOME_LOST_TEXT.lost], [refused, HOME_LOST_TEXT.refused]] as const)
    .filter(([count]) => count > 0)
    .map(([count, what]) => ({
      message: `${roundName ?? HOME_LOST_TEXT.unknownRound}: ${count} ${what}`,
      action: HOME_LOST_TEXT.action,
    }));
}

function refusedStrokeText({ holeNumber, strokes, putts }: RefusedStroke): string {
  const template =
    strokes != null
      ? SYNC_BANNER_TEXT.refusedStrokes.replace('{strokes}', String(strokes))
      : putts != null
        ? (putts === 1 ? SYNC_BANNER_TEXT.refusedPuttsOne : SYNC_BANNER_TEXT.refusedPuttsOther).replace(
            '#',
            String(putts),
          )
        : SYNC_BANNER_TEXT.refusedCleared;
  return template.replace('{hole}', String(holeNumber));
}

/** Hvem slagene er for, hvilke hull og hvilke tall, og hvem som skal ha dem. */
export function refusedPlayerText(
  { userId, strokes }: RefusedPlayer,
  people: readonly SyncPerson[],
): { message: string; hint: string } {
  // Navnet settes inn som funksjon: et «$» i et navn er ikke et mønster.
  const known = people.find((p) => p.userId === userId)?.name;
  const name = () => known || SYNC_BANNER_TEXT.refusedUnknownPlayer;
  const list = formatNameList(strokes.map(refusedStrokeText));
  return {
    message: SYNC_BANNER_TEXT.refusedPlayer.replace('{list}', list).replace('{name}', name),
    hint: known ? SYNC_BANNER_TEXT.refusedPlayerHint.replace('{name}', name) : SYNC_BANNER_TEXT.refusedUnknownHint,
  };
}
