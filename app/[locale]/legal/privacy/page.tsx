import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Link } from '@/i18n/navigation';
import { routing, type AppLocale } from '@/i18n/routing';
import { canonicalPath } from '@/lib/seo/canonical';
import { DATA_CONTROLLER_NAME } from '../dataController';

type Params = Promise<{ locale: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = routing.locales.includes(rawLocale as AppLocale)
    ? (rawLocale as AppLocale)
    : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: 'legal.privacy' });
  return {
    title: t('metaTitle'),
    alternates: { canonical: canonicalPath(locale, '/legal/privacy') },
  };
}

export default async function PrivacyPage() {
  const t = await getTranslations('legal.privacy');
  const locale = await getLocale();

  const mailto = (chunks: React.ReactNode) => (
    <a
      href="mailto:personvern@tornygolf.no"
      className="font-medium text-primary underline underline-offset-2"
    >
      {chunks}
    </a>
  );
  const term = (chunks: React.ReactNode) => (
    <span className="font-medium text-text">{chunks}</span>
  );
  // #2561: s4 links to the public deletion page (locale-aware), s5 to the
  // Norwegian Data Protection Authority.
  const deletePageLink = (chunks: React.ReactNode) => (
    <Link
      href="/legal/slett-konto"
      className="font-medium text-primary underline underline-offset-2"
    >
      {chunks}
    </Link>
  );
  const datatilsynetLink = (chunks: React.ReactNode) => (
    <a
      href={locale === 'en' ? 'https://www.datatilsynet.no/en/' : 'https://www.datatilsynet.no'}
      className="font-medium text-primary underline underline-offset-2"
    >
      {chunks}
    </a>
  );

  return (
    <AppShell>
      <TopBar
        backHref="/"
        backLabel={t('backLabel')}
        kicker={t('kicker')}
        kickerIsPageTitle
        back="history"
      />

      <div className="space-y-8 break-words text-sm leading-relaxed text-text">

        {/* Behandlingsansvarlig (#2234) */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('controllerHeading')}
          </h2>
          <p className="text-text">
            {t.rich('controllerBody', { name: DATA_CONTROLLER_NAME, mailto })}
          </p>
        </section>

        {/* Section 1 */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('s1Heading')}
          </h2>
          <ul className="list-disc list-outside pl-5 space-y-1 text-text">
            <li>{t('s1Item1')}</li>
            <li>{t('s1Item2')}</li>
            <li>{t('s1Item3')}</li>
            <li>{t('s1Item8')}</li>
            <li>{t('s1Item4')}</li>
            <li>{t('s1Item5')}</li>
            <li>{t('s1Item6')}</li>
            <li>{t('s1Item7')}</li>
            <li>{t('s1Item9')}</li>
            <li>{t('s1Item10')}</li>
            <li>{t('s1Item11')}</li>
            <li>{t('s1Item12')}</li>
            <li>{t('s1Item13')}</li>
            <li>{t('s1Item14')}</li>
            <li>{t('s1Item15')}</li>
            <li>{t('s1Item16')}</li>
            <li>{t('s1Item17')}</li>
            <li>{t('s1Item18')}</li>
            <li>{t('s1Item19')}</li>
          </ul>
        </section>

        {/* Section 2 */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('s2Heading')}
          </h2>
          <p className="text-text">
            {t.rich('s2Body', { supabase: term })}
          </p>
        </section>

        {/* Varsler (#2561, #2758): push_subscriptions, apns_tokens og fcm_tokens */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('pushHeading')}
          </h2>
          <p className="text-text">{t('pushBody')}</p>
        </section>

        {/* Posisjon ved greenen (#2561): green_pins og avstand til green */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('greenPinHeading')}
          </h2>
          <p className="text-text">{t('greenPinBody')}</p>
        </section>

        {/* Spørreskjemaet til en ligas deltakere (#3044): league_survey_receipts og league_survey_answers */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('leagueSurveyHeading')}
          </h2>
          <p className="text-text">{t('leagueSurveyBody')}</p>
        </section>

        {/* Underleverandører (#2234) */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('processorsHeading')}
          </h2>
          <p className="text-text mb-2">{t('processorsIntro')}</p>
          <ul className="list-disc list-outside pl-5 space-y-1 text-text mb-2">
            <li>{t.rich('processorSupabase', { term })}</li>
            <li>{t.rich('processorVercel', { term })}</li>
            <li>{t.rich('processorResend', { term })}</li>
            <li>{t.rich('processorGithub', { term })}</li>
            <li>{t.rich('processorAnthropic', { term })}</li>
            {/* #2464: the course's place and its weather. No personal data goes there. */}
            <li>{t.rich('processorOpenStreetMap', { term })}</li>
            <li>{t.rich('processorMet', { term })}</li>
          </ul>
          <p className="text-text mb-2">{t('pushRecipients')}</p>
          <p className="text-text">{t('processorsOutsideEea')}</p>
        </section>

        {/* Besøksstatistikk (#1036) — cookieless Vercel Web Analytics */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('analyticsHeading')}
          </h2>
          <p className="text-text">{t('analyticsBody')}</p>
        </section>

        {/* Section 3 */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('s3Heading')}
          </h2>
          <div className="space-y-2 text-text">
            <p>{t('s3Para1')}</p>
            <p>{t('s3Para2')}</p>
            <p>{t('s3Para3')}</p>
            <p>{t('s3Para4')}</p>
            <p>{t('s3Para5')}</p>
            <p>{t('s3Para6')}</p>
            <p>{t('s3Para7')}</p>
            <p>{t('s3Para8')}</p>
            <p>{t('s3Para9')}</p>
            <p>{t('s3Para10')}</p>
          </div>
        </section>

        {/* Rettslig grunnlag (#2561), ett punkt per formål */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('legalBasisHeading')}
          </h2>
          <p className="text-text mb-2">{t('legalBasisIntro')}</p>
          <ul className="list-disc list-outside pl-5 space-y-1 text-text">
            <li>{t.rich('legalBasisAccount', { term })}</li>
            <li>{t.rich('legalBasisNotifications', { term })}</li>
            <li>{t.rich('legalBasisPayment', { term })}</li>
            <li>{t.rich('legalBasisDigest', { term })}</li>
            <li>{t.rich('legalBasisAi', { term })}</li>
            <li>{t.rich('legalBasisInvitations', { term })}</li>
            <li>{t.rich('legalBasisGuests', { term })}</li>
            <li>{t.rich('legalBasisIdeas', { term })}</li>
            <li>{t.rich('legalBasisContact', { term })}</li>
            <li>{t.rich('legalBasisSafety', { term })}</li>
            <li>{t.rich('legalBasisAnalytics', { term })}</li>
            <li>{t.rich('legalBasisAfterDeletion', { term, link: deletePageLink })}</li>
          </ul>
        </section>

        {/* Section 4 */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('s4Heading')}
          </h2>
          <p className="text-text">
            {t.rich('s4Body', { link: deletePageLink })}
          </p>
        </section>

        {/* Section 5 */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('s5Heading')}
          </h2>
          <p className="text-text mb-2">{t('s5Intro')}</p>
          <ul className="list-disc list-outside pl-5 space-y-1 text-text">
            <li>{t.rich('s5Right1', { term })}</li>
            <li>{t.rich('s5Right2', { term })}</li>
            <li>{t.rich('s5Right3', { term })}</li>
            <li>{t.rich('s5Right4', { term })}</li>
          </ul>
          <p className="text-text mt-2">
            {t.rich('s5Complaint', { link: datatilsynetLink })}
          </p>
        </section>

        {/* Section 6 */}
        <section>
          <h2 className="font-serif text-xl font-medium text-text mb-3">
            {t('s6Heading')}
          </h2>
          <p className="text-text">
            {t.rich('s6Body', { mailto })}
          </p>
        </section>

      </div>
    </AppShell>
  );
}
