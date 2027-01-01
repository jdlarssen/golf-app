'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { addExistingPlayerToGame } from './inviteToGameActions';
import { addGuestToGame } from '@/app/[locale]/games/guestPlayerActions';
import { AddGuestForm } from '@/components/games/AddGuestForm';
import type { GuestInRound } from '@/components/games/useTypedGuest';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import { EmailInviteForm } from '@/components/ui/EmailInviteForm';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';
import {
  filterRosterCandidates,
  rosterDisplayName,
  type RosterCandidate,
} from '@/lib/games/rosterCandidates';

type Candidate = RosterCandidate & { hcpIndex: number };

type Props = {
  gameId: string;
  candidates: Candidate[];
  disabled: boolean;
  /** #3174: over «Legg til gjest». */
  earlierGuests: readonly EarlierGuest[] | null;
  inRound: readonly GuestInRound[];
  /** `inviteRefusalTexts`. */
  inviteReasons: Record<string, string>;
};

/**
 * Klient-komponenten for invite-card-en. Eier kun lokal-state for søk. «Legg til»
 * går via en server-action som redirecter; e-posten går via siden sin
 * `EmailInviteScope`, som viser et avslag under feltet.
 */
export function InviteToGameClient({ gameId, candidates, disabled, earlierGuests, inRound, inviteReasons }: Props) {
  const t = useTranslations('admin.game.invite');
  const locale = useLocale();
  const [search, setSearch] = useState('');

  const filtered = useMemo(
    () => filterRosterCandidates(candidates, search),
    [candidates, search],
  );

  const addAction = addExistingPlayerToGame.bind(null, gameId);
  const guestAction = addGuestToGame.bind(null, gameId);

  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-2 font-sans text-xs font-semibold text-muted">
          {t('registeredHeading')}
        </h3>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('searchPlaceholder')}
          disabled={disabled}
          className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-text placeholder-muted/70 transition-[border-color,box-shadow] duration-150 focus:border-accent disabled:opacity-50"
          aria-label={t('searchAriaLabel')}
        />
        {candidates.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            {t('allOnRoster')}
          </p>
        ) : filtered.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            {t('noResults', { query: search })}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {filtered.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-bg px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-medium text-text">
                      {rosterDisplayName(c)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs tabular-nums text-muted">
                    HCP {formatHcpDisplay(c.hcpIndex, locale)}
                  </p>
                </div>
                <form action={addAction} className="shrink-0">
                  <input type="hidden" name="recipient_user_id" value={c.id} />
                  <SubmitButton
                    disabled={disabled}
                    aria-label={t('addAria', { name: rosterDisplayName(c) })}
                    className="whitespace-nowrap px-4 py-2 text-sm"
                    pendingLabel={t('addingBusy')}
                  >
                    {t('addButton')}
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="font-sans text-xs font-semibold text-muted">
          {t('orSeparator')}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <div>
        <h3 className="mb-2 font-sans text-xs font-semibold text-muted">
          {t('emailHeading')}
        </h3>
        <EmailInviteForm
          id="invite-email"
          className="space-y-2"
          label={t('emailAriaLabel')}
          labelHidden
          placeholder={t('emailPlaceholder')}
          required
          disabled={disabled}
          reasons={inviteReasons}
          submitLabel={t('sendInviteButton')}
          pendingLabel={t('sendingBusy')}
        />
      </div>

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="font-sans text-xs font-semibold text-muted">
          {t('orSeparator')}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>

      {/* #1009: gjest uten konto — navn + hcp + tee, ingen e-post. */}
      <AddGuestForm
        action={guestAction}
        disabled={disabled}
        earlierGuests={earlierGuests}
        inRound={inRound}
      />
    </div>
  );
}
