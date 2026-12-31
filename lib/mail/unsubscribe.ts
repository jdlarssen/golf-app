import { routing } from '@/i18n/routing';
import { APP_BASE_URL, resolveMailLocale } from './i18n';

/**
 * The address of the unsubscribe page. An API route, so no locale in the path:
 * a mail that is not in Norwegian has it in the query, and the page is in the
 * same language. A link without it is Norwegian, like every link sent before #3174.
 */
export function unsubscribePath(token: string, locale: string | null | undefined): string {
  const loc = resolveMailLocale(locale);
  const language = loc === routing.defaultLocale ? '' : `&locale=${loc}`;
  return `/api/unsubscribe/product-update?token=${encodeURIComponent(token)}${language}`;
}

/**
 * The way out of the two mails nobody has to get: the monthly digest and the
 * questionnaire about a league. Both read `product_updates_unsubscribed_at`,
 * and the link sets it (`app/api/unsubscribe/product-update/route.ts`).
 */
export function unsubscribeLink(
  token: string,
  locale: string | null | undefined,
): { url: string; headers: Record<string, string> } {
  const url = `${APP_BASE_URL}${unsubscribePath(token, locale)}`;
  return {
    url,
    // RFC 8058 one-click unsubscribe, which Gmail and Yahoo ask bulk senders
    // for. It works only when both headers are there.
    headers: {
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
