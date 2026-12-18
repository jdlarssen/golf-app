import QRCode from 'qrcode';
import { redirect } from '@/i18n/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { formatTeeOffLongParts } from '@/lib/i18n/format';
import { teeOffZoneSuffix } from '@/lib/format/zoneTime';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { roundInviteLinkPath } from '@/lib/appLinks/appLinkPaths';
import { isPubliclyViewable, signupShareUrl } from '@/lib/games/publicSignupVisibility';
import { localizeGameName } from '@/lib/games/autoGameName';
import { BrandMark } from '@/components/ui/BrandMark';
import { PrintButton } from './PrintButton';

type Params = Promise<{ shortId: string; locale: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { locale } = await params;
  const t = await getTranslations({
    locale: locale as AppLocale,
    namespace: 'signup.public',
  });
  return { title: t('posterMetaTitle') };
}

/**
 * Print-klar turneringsplakat (#1022) til oppslagstavla i klubbhuset: stor
 * QR-kode inn til påmeldingssiden (med `?src=plakat` for kilde-attribusjon),
 * spillnavn, bane og tee-tid. A4-tenkt via print-CSS — ingen PDF-generering.
 *
 * Offentlig route (arver /signup-segmentet i proxy.ts sitt
 * PUBLIC_PATH_PATTERN); samme synlighets-gate som landingssiden. Alt som ikke
 * er offentlig synlig sendes til selve påmeldingssiden, som eier auth-gaten
 * (#559) og status-meldingene.
 */
export default async function PlakatPage({ params }: { params: Params }) {
  const { shortId } = await params;
  const locale = await getLocale();
  const t = await getTranslations('signup.public');
  const tModes = await getTranslations('modes');

  const game = await getGameByShortId(shortId);
  if (!game || !isPubliclyViewable(game)) {
    redirect({ href: `/signup/${shortId}`, locale });
  }

  // Absolutt prod-URL med vilje (signupShareUrl, #2570) — plakaten skal virke
  // uansett hvor den ble generert fra.
  const signupUrl = `${signupShareUrl(shortId)}?src=plakat`;
  const qrSvg = await QRCode.toString(signupUrl, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 0,
    color: { dark: '#1B4332', light: '#FFFFFF' },
  });

  const gameName = localizeGameName(
    game.name,
    game.courses?.name ?? null,
    locale,
  );

  // #2270: Oslo wall-clock, not the UTC server's — otherwise 09:20 shows as 07:20.
  // #3099: the round's own clock; «lokal tid» goes on a small line of its own.
  const teeOffParts = game.scheduled_tee_off_at
    ? formatTeeOffLongParts(game.scheduled_tee_off_at, locale, {
        weekday: true,
        zone: game.timezone,
      })
    : null;
  const zoneNote = teeOffZoneSuffix(game.timezone, locale).trim();
  const teeOff = teeOffParts ? `${teeOffParts.date} · ${teeOffParts.time}` : null;

  return (
    <main className="min-h-screen bg-bg px-4 py-8 print:bg-white print:p-0">
      <div
        className="mx-auto flex max-w-[520px] flex-col items-center rounded-2xl border border-border bg-surface px-8 py-10 text-center print:max-w-none print:rounded-none print:border-0"
        data-testid="poster"
      >
        <BrandMark size="md" />

        <p className="mt-8 font-sans text-xs font-semibold text-muted">
          {tModes(game.game_mode as Parameters<typeof tModes>[0])}
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium leading-tight tracking-[-0.015em] text-text">
          {gameName}
        </h1>

        <div className="mt-3 space-y-1 font-sans text-base text-muted">
          {game.courses?.name && <p>{game.courses.name}</p>}
          {teeOff && <p>{teeOff}</p>}
          {teeOff && zoneNote && <p className="text-xs">{zoneNote}</p>}
        </div>

        <div
          className="mt-8 w-[220px] print:w-[240px]"
          // Server-generert SVG fra qrcode-biblioteket — statisk innhold fra
          // vår egen URL, ingen brukerdata.
          dangerouslySetInnerHTML={{ __html: qrSvg }}
          data-testid="poster-qr"
        />

        <p className="mt-4 font-sans text-sm font-medium text-text">
          {t('posterScanHint')}
        </p>
        <p className="mt-1 font-sans text-xs text-muted">
          tornygolf.no{roundInviteLinkPath(shortId)}
        </p>

        <p className="mt-8 font-sans text-xs text-muted">
          {t('posterFooter')}
        </p>
      </div>

      <div className="mx-auto mt-6 max-w-[520px]">
        <PrintButton />
      </div>
    </main>
  );
}
