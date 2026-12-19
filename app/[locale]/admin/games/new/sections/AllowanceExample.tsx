'use client';

/**
 * AllowanceExample — «Slik blir det på Gul tee» under the share pills in the
 * Handicap sheet (#2455, Nyttspill-forslag-hcp-eksempel): up to four selected
 * players, or the ones with the highest and the lowest handicap in a bigger
 * group, and their strokes at the chosen share against 100 %. The note under
 * them says the share applies to everyone. The numbers come from
 * `allowanceExample`, the same pipeline the game freezes at start.
 *
 * The artboard's kicker is in capitals; the wizard writes its kickers in
 * sentence case (owner, 31.10), so this one is too.
 */

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import type { GameFormState } from '../useGameFormState';
import { allowanceExample, type AllowanceExample as Example } from '@/lib/games/allowanceExample';
import { teeChoiceToDb } from '@/lib/games/teeChoice';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';
import { playerShortName } from '@/lib/names/playerName';

/** The example for the wizard's current tee, players and share; null = none to show. */
export function useAllowanceExample(state: GameFormState): Example | null {
  const tPlayers = useTranslations('wizard.sections.players');
  const pendingName = tPlayers('grid.pendingName');
  const tee = state.availableTees.find((t) => t.id === state.teeBoxId) ?? null;
  const selected = state.selectedPlayerIds.flatMap((pid) => {
    const p = state.allPlayers.find((x) => x.id === pid);
    return p ? [p] : [];
  });
  return allowanceExample({
    players: selected.map((p) => {
      const others = selected.filter((o) => o !== p).map((o) => o.name);
      return {
        id: p.id,
        // The first name, as the picker's tiles and the artboard («Marte»);
        // the full name when another in the group shares it (#2286).
        name: (p.pending ? null : playerShortName(p, others)) ?? pendingName,
        hcpIndex: p.hcp_index,
        // What the hidden field sends, so the set is the one the start uses.
        gender: teeChoiceToDb(state.teeChoiceFor(p.id)),
        // #3105: and on the tee the player plays from.
        ratings: state.playerTeeFor(p.id)?.ratings,
      };
    }),
    tee,
    pct: state.hcpAllowance,
  });
}

export function AllowanceExample({ example }: { example: Example }) {
  const t = useTranslations('wizard.allowanceExample');
  const locale = useLocale() as AppLocale;
  return (
    <div
      data-testid="allowance-example"
      className="flex flex-col gap-1.5 rounded-xl bg-surface-2 px-3 py-2.5 font-sans text-[13px] leading-[normal] text-text"
    >
      <p className="text-xs font-semibold text-muted">{t('heading', { tee: example.teeName })}</p>
      {example.rows.map((r) => (
        <p key={r.playerId} className="flex justify-between gap-3">
          <span className="min-w-0">
            {t('player', { name: r.name, hcp: formatHcpDisplay(r.hcpIndex, locale) })}
          </span>{' '}
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            <b className="font-semibold">{t('strokes', { count: r.strokes })}</b>
            {/* «19 slag i stedet for 19» says nothing, so the part after the
                strokes shows only when the share moves them (never at 100 %). */}
            {r.strokes !== r.strokesAtFull && (
              <>
                {' '}
                <span className="text-muted">{t('insteadOf', { count: r.strokesAtFull })}</span>
              </>
            )}
          </span>
        </p>
      ))}
      <p className="text-xs text-muted">
        {t('appliesToAll')}
        {example.hiddenCount > 0 && <> {t('hiddenNote', { count: example.hiddenCount })}</>}
      </p>
    </div>
  );
}
