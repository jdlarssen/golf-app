import { APP_BASE_URL } from './i18n';

/**
 * The way out of the two mails nobody has to get: the monthly digest and the
 * questionnaire about a league. Both read `product_updates_unsubscribed_at`,
 * and the link sets it (`app/api/unsubscribe/product-update/route.ts`). An API
 * route, so no locale in the path.
 */
export function unsubscribeLink(token: string): { url: string; headers: Record<string, string> } {
  const url = `${APP_BASE_URL}/api/unsubscribe/product-update?token=${encodeURIComponent(token)}`;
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
