// native/app/src/lib/guestResultCopy.test.ts
// #3138: paritets-porten mellom appens ord for «Send resultatet til gjesten» og
// nettets `messages/no.json`. Likheten kreves tegn for tegn, som i
// `guestCopy.test.ts`.
import source from '../../../../messages/no.json';
import type { SendGuestResultFailure } from '../data/guestResult';
import {
  describeSendGuestResultFailure,
  GUEST_RESULT,
  guestResultMailFailed,
  guestResultReceipt,
  guestResultSentTo,
} from './guestResultCopy';

const players = source.game.players;
const EMAIL = 'gina@example.com';

describe('paritet med messages/no.json', () => {
  it('seksjonen er game.players.guestClaim, ordrett', () => {
    const { sentTo, ...rest } = players.guestClaim;
    expect(GUEST_RESULT).toEqual(rest);
    expect(guestResultSentTo(EMAIL)).toBe(sentTo.replace('{email}', EMAIL));
  });

  it('kvitteringen er statusMessages.guest_claim_sent', () => {
    expect(guestResultReceipt(EMAIL)).toBe(players.statusMessages.guest_claim_sent.replace('{email}', EMAIL));
  });

  it('en feilet e-post er errorMessages.guest_claim_mail_failed', () => {
    expect(guestResultMailFailed(EMAIL)).toBe(
      players.errorMessages.guest_claim_mail_failed.replace('{email}', EMAIL),
    );
  });

  it.each([
    'guest_claim_not_finished',
    'guest_claim_invalid_email',
    'guest_claim_not_guest',
    'guest_email_taken',
    'disposable_email',
    'not_found',
    'rate_limited',
    'guest_claim_failed',
  ] as const)('%s er game.players.errorMessages, ordrett', (code) => {
    expect(describeSendGuestResultFailure(code, 'Ole')).toBe(players.errorMessages[code]);
  });
});

it('den som la til gjesten, sender: errorMessages.guest_claim_not_maker med navnet', () => {
  expect(describeSendGuestResultFailure('guest_claim_not_maker', 'Ole')).toBe(
    players.errorMessages.guest_claim_not_maker.replace('{name}', 'Ole'),
  );
});

describe('hver kode har en setning', () => {
  const codes: SendGuestResultFailure[] = [
    'offline',
    'network',
    'no-web-base-url',
    'unauthorized',
    'invalid_body',
    'guest_claim_invalid_email',
    'disposable_email',
    'forbidden',
    'guest_claim_not_guest',
    'guest_claim_not_maker',
    'not_found',
    'guest_claim_not_finished',
    'guest_email_taken',
    'rate_limited',
    'guest_claim_failed',
  ];
  it.each(codes)('%s', (code) => {
    expect(describeSendGuestResultFailure(code, 'Ole').length).toBeGreaterThan(0);
  });
});
