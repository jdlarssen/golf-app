'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { withdrawFromGame, undoWithdraw } from '../withdrawActions';

/**
 * Form-handler wrapper rundt `withdrawFromGame`. Eksisterer kun fordi `<form
 * action={...}>` krever en FormData-signatur og withdrawFromGame tar
 * en gameId-string direkte (lettere å unit-teste). Ved suksess sender vi
 * brukeren til startsiden — påmeldingen finnes ikke lenger så `/games/[id]`
 * ville notFound() rendere.
 *
 * Ved feil: redirect tilbake til `/games/[id]/trekk-fra?error=<kode>` så
 * confirm-siden re-rendrer med en error-banner. `captain_has_team` (#2358) får
 * sin egen tekst — kapteinen skal vite hva som må til — og `game_locked` (#3199)
 * sin, siden det ikke hjelper å prøve igjen. Alt annet er `withdraw_failed`.
 */
export async function submitWithdraw(formData: FormData): Promise<void> {
  const locale = await getLocale();
  const gameId = String(formData.get('gameId') ?? '');
  if (!gameId) {
    redirect({ href: '/', locale });
  }

  const result = await withdrawFromGame(gameId);
  if (!result.ok) {
    // #2712: a delivered card in a simulator league has its own reason too.
    const code =
      result.error === 'captain_has_team' ||
      result.error === 'card_delivered' ||
      result.error === 'game_locked'
        ? result.error
        : 'withdraw_failed';
    redirect({ href: `/games/${gameId}/trekk-fra?error=${code}`, locale });
  }

  // Active withdrawal keeps the row → land on game home to show «Du har
  // trukket deg» + angre. Pre-start deletes the row → game home would 404,
  // so go to the app home instead.
  const kept = result.kept;
  redirect({ href: kept ? `/games/${gameId}` : '/', locale });
}

/**
 * Angre WD-knapp på game-home og hull-siden (#386 chunk 3).
 *
 * FormData-wrapper rundt `undoWithdraw`. Ved suksess redirecter vi til
 * `/games/[id]` slik at angre-banneret forsvinner og scorekort åpner på nytt.
 */
export async function submitUndoWithdraw(formData: FormData): Promise<void> {
  const locale = await getLocale();
  const gameId = String(formData.get('gameId') ?? '');
  if (!gameId) {
    redirect({ href: '/', locale });
  }

  const result = await undoWithdraw(gameId);
  if (!result.ok) {
    // Best-effort: gå tilbake til game home; brukeren kan prøve igjen.
    redirect({ href: `/games/${gameId}`, locale });
  }

  redirect({ href: `/games/${gameId}`, locale });
}
