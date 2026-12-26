// native/app/src/lib/syncBannerCopy.ts
// Native #1980: tekstene i appens SyncBanner (`components/sync/SyncBanner.tsx`).
//
// Samme arbeidsdeling som de andre `*Copy.ts`: skjermen viser, teksten bor her.
// Alt er webbens `messages/no.json → SyncBanner` tegn for tegn, og
// `syncBannerCopy.test.ts` låser det: et slag som ikke kom fram skal forklares
// likt på begge flater. ICU-flertallet kan ikke leses i appen, så grenene står
// hver for seg og testen sjekker at begge finnes i kilden.
import type { ConflictGroup, ConflictReason } from '../../../../lib/sync/conflictGroups';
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
    'Kortet er levert eller runden er over, så endringen kom ikke med. Arrangøren kan åpne kortet igjen så lenge runden er i gang.',
  quarantineDetailsTitle: 'Tekniske detaljer',
  quarantineDismiss: 'Fjern varselet',
  quarantineDismissConfirm:
    'Vil du fjerne varselet? Slagene er ikke sendt til arrangøren. Tallene blir bare stående på denne telefonen.',
  retry: 'Prøv igjen',
  retrying: 'Sender…',
  conflictNotice:
    'Hull {holes} ble endret av en medspiller. Det nyeste tallet gjelder nå.',
  conflictNoticeMarker:
    'Hull {holes}: tallet du førte for en medspiller ble endret. Det nyeste gjelder nå.',
  conflictNoticeTeamDelivered:
    'Hull {holes}: Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.',
  /** Samme grunn under linja om slag fra en annen runde. */
  conflictTeamDeliveredHint:
    'Laget har levert, så endringen kom ikke med. Har du et eget kort som ikke er levert, må du fortsatt levere det.',
  conflictDismiss: 'OK',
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

const CONFLICT_TEXT = {
  'team-delivered': SYNC_BANNER_TEXT.conflictNoticeTeamDelivered,
  marker: SYNC_BANNER_TEXT.conflictNoticeMarker,
  own: SYNC_BANNER_TEXT.conflictNotice,
} as const satisfies Record<ConflictReason, string>;

export function conflictText({ reason, holes }: Pick<ConflictGroup, 'reason' | 'holes'>): string {
  return CONFLICT_TEXT[reason].replace('{holes}', formatHoleList(holes));
}
