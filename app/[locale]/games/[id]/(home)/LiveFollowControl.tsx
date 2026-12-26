'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { setLiveFollow } from '@/lib/games/spectate';
import { buildEmbedSnippet } from '@/lib/embed/snippet';
import { routing } from '@/i18n/routing';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { Switch } from '@/components/ui/Switch';

/** The outline buttons under the switch: share, embed code and the big screen. */
const OUTLINE_BUTTON = [
  'mt-2 flex w-full min-h-[44px] items-center justify-center gap-2',
  'rounded-2xl border border-border bg-transparent px-4',
  'text-sm font-medium text-text transition-colors hover:bg-primary-soft',
].join(' ');

/**
 * Arrangør-only kontroll for live-følg (#938).
 *
 * Viser toggle (på/av) og, når aktivert, en «Del live-lenke»-knapp som
 * bruker navigator.share med kopi-til-utklippstavle-fallback (samme mønster
 * som ShareResultButton). Montert kun for isCreator/isAdmin.
 *
 * `spectateToken` er null når live-følg er av; en uuid-streng når det er på.
 */
export function LiveFollowControl({
  gameId,
  spectateToken: initialToken,
  locale,
  gameName,
  embed,
}: {
  gameId: string;
  spectateToken: string | null;
  locale: string;
  /** #1024: brukes i embed-snuttens iframe-title. */
  gameName: string;
  /**
   * #2330: the embed frame from `embedSnippetHeight` — the compact card's own
   * height (by the game's sponsors), or 700 px for the full board.
   */
  embed: { compact: boolean; height: number };
}) {
  const t = useTranslations('spectate');
  const [token, setToken] = useState<string | null>(initialToken);
  // Live follow can be switched on another page or phone.
  const [followedToken, setFollowedToken] = useState(initialToken);
  if (followedToken !== initialToken) {
    setFollowedToken(initialToken);
    setToken(initialToken);
  }
  const [isPending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);

  const enabled = token !== null;

  // #1024: default-locale er uprefikset (localePrefix: 'as-needed') — og
  // header-regelen som tillater framing matcher /embed/..., ikke /no/embed/...
  const embedPrefix = locale === routing.defaultLocale ? '' : `/${locale}`;
  // Built when clicked, not while rendering: the server has no `window`, so a
  // render-time origin left the share and embed buttons out of the server HTML
  // and React had to redraw the card on hydration (#418, found on #2275).
  const spectateUrl = (live: string) => `${window.location.origin}/${locale}/spectate/${live}`;
  const embedUrl = (live: string) => `${window.location.origin}${embedPrefix}/embed/spill/${live}`;

  function handleToggle() {
    startTransition(async () => {
      try {
        const next = await setLiveFollow(gameId, !enabled);
        setToken(next);
      } catch (err) {
        console.error('[LiveFollowControl] setLiveFollow failed', err);
      }
    });
  }

  async function handleShare() {
    if (!token) return;
    const url = spectateUrl(token);
    const shareText = t('shareText');

    const canShare =
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function';

    if (canShare) {
      try {
        await navigator.share({ url, text: shareText });
        return;
      } catch (err) {
        // User dismissed the share sheet — not an error.
        if (err instanceof Error && err.name === 'AbortError') return;
        // Fall through to clipboard fallback.
      }
    }

    // Clipboard fallback (desktop / browsers without Web Share).
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write failed (e.g., missing permission) — silently ignore.
    }
  }

  return (
    <div className="pt-2">
      <Kicker tone="muted" className="mb-2">
        {t('liveFollowLabel')}
      </Kicker>

      {/* Toggle */}
      <Card className="min-h-[44px]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-base font-medium text-text">
              {enabled ? t('liveFollowOn') : t('liveFollowOff')}
            </p>
            <p className="mt-0.5 text-xs text-muted leading-relaxed">
              {t('liveFollowHint')}
            </p>
          </div>
          <Switch
            checked={enabled}
            onToggle={handleToggle}
            label={t('liveFollowLabel')}
            disabled={isPending}
          />
        </div>
      </Card>

      {/* Share button — only when enabled */}
      {token && (
        <button
          type="button"
          onClick={handleShare}
          className={OUTLINE_BUTTON}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
            <path d="M12 3v13" />
            <path d="m7 8 5-5 5 5" />
          </svg>
          {copied ? t('copiedLabel') : t('shareLinkLabel')}
        </button>
      )}

      {/* #1024: kopier-lim-klar iframe-snutt for klubbside/infoskjerm */}
      {token && (
        <button
          type="button"
          onClick={async () => {
            const snippet = buildEmbedSnippet(embedUrl(token), {
              height: embed.height,
              lightScheme: embed.compact,
              title: `Tørny – ${gameName}`,
            });
            try {
              await navigator.clipboard.writeText(snippet);
              setEmbedCopied(true);
              setTimeout(() => setEmbedCopied(false), 2000);
            } catch {
              // Clipboard write failed — silently ignore (same as share above).
            }
          }}
          className={OUTLINE_BUTTON}
        >
          {embedCopied ? t('copiedLabel') : t('copyEmbedLabel')}
        </button>
      )}
      {/* #2330: the compact card's frame is sized by today's sponsors. */}
      {token && embed.compact && (
        <p data-testid="embed-sponsor-note" className="mt-1.5 px-1 text-xs leading-relaxed text-muted">
          {t('copyEmbedSponsorNote')}
        </p>
      )}

      {/* #2275: the big screen for the clubhouse TV, in a new tab on the PC
          that drives it. Unprefixed for the default locale, like the embed. */}
      {enabled && (
        <a
          href={`${embedPrefix}/spectate/${token}/tv`}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="live-follow-tv"
          className={OUTLINE_BUTTON}
        >
          {t('tv.openLabel')}
        </a>
      )}

      {/* The label swaps alone are silent to screen readers; this announces
          them. The share button has no aria-label, so its name follows the
          visible label too. */}
      <span role="status" className="sr-only">
        {copied || embedCopied ? t('copiedLabel') : ''}
      </span>
    </div>
  );
}
