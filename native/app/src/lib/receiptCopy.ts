// native/app/src/lib/receiptCopy.ts
// #3097 PR 6: ordene på kvitteringen etter «Publiser», appens `GameReady`.
//
// Malene er speilet ordrett fra nettets `messages/no.json` → `game.publishReceipt`,
// og `receiptCopy.test.ts` krever tegn for tegn likhet. De fylles inn med
// `formatMessage`, som tar nettets ICU-flertall.
//
// Hvem som står på linja, og hvilken linje det blir, avgjør den delte regelen
// (`lib/games/publishReceipt.ts`). Oppramsingen bygges for hånd
// (`formatNameList`), for Hermes kan ikke stoles på for `Intl.ListFormat`.
import {
  receiptNameParts,
  type ReceiptInvitee,
  type ReceiptLineKind,
} from '../../../../lib/games/publishReceipt';
import { formatNameList } from './display';
import { formatMessage } from './kavalkadeCopy';

export const RECEIPT_TEXT = {
  title: '{name} er klar',
  checkLabel: 'Publisert',
  invited: '{names} har fått invitasjonen.',
  moreNames: '{count, plural, one {én til} other {# til}}',
  playersCount: '{count, plural, one {# spiller} other {# spillere}}',
  emailCount: '{count, plural, one {én} other {#}} på e-post',
  emailOnly: '{count, plural, one {Én} other {#}} har fått invitasjonen på e-post.',
  noneWithLink: 'Ingen er invitert ennå. Del lenka, så kan gjengen melde seg på.',
  none: 'Ingen er invitert ennå. Gå til spillet for å legge til spillere.',
  share: 'Del i gruppechatten',
  copy: 'Kopier lenke',
  copied: 'Kopiert',
  copyFailed: 'Fikk ikke kopiert lenka. Prøv igjen.',
  goToGame: 'Gå til spillet',
  shareText: 'Bli med på {name}, {weekday} {date} kl. {time}',
  shareTextNoTime: 'Bli med på {name}',
} as const;

/** «✓ {navn} er klar». */
export function receiptTitle(name: string): string {
  return formatMessage(RECEIPT_TEXT.title, { name });
}

/**
 * Linja under tittelen, som nettets `namesList` og `line` på `klar/page.tsx`:
 * «Marte, Jonas, Anders og 2 til har fått invitasjonen.», med «3 på e-post»
 * sist når det finnes. Uten navn: «3 spillere».
 */
export function receiptLine(
  kind: ReceiptLineKind,
  invitees: readonly ReceiptInvitee[],
  emailInvites: number,
): string {
  if (kind === 'email_only') return formatMessage(RECEIPT_TEXT.emailOnly, { count: emailInvites });
  if (kind === 'none_with_link') return RECEIPT_TEXT.noneWithLink;
  if (kind === 'none') return RECEIPT_TEXT.none;
  const { names, more } = receiptNameParts(invitees);
  const parts =
    names.length > 0
      ? [...names, ...(more > 0 ? [formatMessage(RECEIPT_TEXT.moreNames, { count: more })] : [])]
      : [formatMessage(RECEIPT_TEXT.playersCount, { count: more })];
  if (kind === 'names_and_email') parts.push(formatMessage(RECEIPT_TEXT.emailCount, { count: emailInvites }));
  return formatMessage(RECEIPT_TEXT.invited, { names: formatNameList(parts) });
}

/** Teksten som følger lenka i delingsarket. */
export function receiptShareText(
  name: string,
  when: { weekday: string; date: string; time: string } | null,
): string {
  return when
    ? formatMessage(RECEIPT_TEXT.shareText, { name, ...when })
    : formatMessage(RECEIPT_TEXT.shareTextNoTime, { name });
}
