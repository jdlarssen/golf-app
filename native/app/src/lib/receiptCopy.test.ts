// native/app/src/lib/receiptCopy.test.ts
// #3097 PR 6: paritets-porten mellom ordene på appens kvittering og nettets
// `messages/no.json` → `game.publishReceipt`. Malene kreves like tegn for tegn.
// Linja sammenlignes også med nettets oppramsing (`Intl.ListFormat` på node,
// som `formatListLocale`), så «og» og kommaene er de samme.
import source from '../../../../messages/no.json';
import { RECEIPT_TEXT, receiptLine, receiptShareText, receiptTitle } from './receiptCopy';

const web = source.game.publishReceipt;

describe('paritet med messages/no.json', () => {
  it('hver mal appen bruker, står ordrett på nettet', () => {
    for (const [key, value] of Object.entries(RECEIPT_TEXT)) {
      expect([key, value]).toEqual([key, web[key as keyof typeof web]]);
    }
  });

  it('«Legg i kalenderen» er den eneste nettteksten appen ikke har', () => {
    expect(Object.keys(web).filter((key) => !(key in RECEIPT_TEXT))).toEqual(['calendar']);
  });
});

const person = (userId: string, shortName: string | null) => ({ userId, shortName });
const webList = (parts: string[]) => new Intl.ListFormat('nb-NO', { type: 'conjunction' }).format(parts);

describe('linja under tittelen', () => {
  it('opptil tre fornavn, så «og N til», som nettets oppramsing', () => {
    const four = [person('a', 'Marte'), person('b', 'Jonas'), person('c', 'Anders'), person('d', 'Kari')];
    expect(receiptLine('names', four, 0)).toBe(`${webList(['Marte', 'Jonas', 'Anders', 'én til'])} har fått invitasjonen.`);
    expect(receiptLine('names', four, 0)).toBe('Marte, Jonas, Anders og én til har fått invitasjonen.');
    expect(receiptLine('names', [...four, person('e', 'Per')], 0)).toBe(
      'Marte, Jonas, Anders og 2 til har fått invitasjonen.',
    );
    expect(receiptLine('names', [person('a', 'Marte')], 0)).toBe('Marte har fått invitasjonen.');
    expect(receiptLine('names', [person('a', 'Marte'), person('b', 'Jonas')], 0)).toBe(
      'Marte og Jonas har fått invitasjonen.',
    );
  });

  it('e-postinvitasjonene står sist', () => {
    const two = [person('a', 'Marte'), person('b', 'Jonas')];
    expect(receiptLine('names_and_email', two, 1)).toBe('Marte, Jonas og én på e-post har fått invitasjonen.');
    expect(receiptLine('names_and_email', two, 3)).toBe(`${webList(['Marte', 'Jonas', '3 på e-post'])} har fått invitasjonen.`);
  });

  it('uten navn: antallet spillere', () => {
    expect(receiptLine('names', [person('a', null)], 0)).toBe('1 spiller har fått invitasjonen.');
    expect(receiptLine('names', [person('a', null), person('b', null)], 0)).toBe('2 spillere har fått invitasjonen.');
  });

  it('bare e-post, ingen med lenke, og ingen uten lenke', () => {
    expect(receiptLine('email_only', [], 1)).toBe('Én har fått invitasjonen på e-post.');
    expect(receiptLine('email_only', [], 4)).toBe('4 har fått invitasjonen på e-post.');
    expect(receiptLine('none_with_link', [], 0)).toBe(web.noneWithLink);
    expect(receiptLine('none', [], 0)).toBe(web.none);
  });
});

describe('tittel og delingstekst', () => {
  it('fyller nettets maler', () => {
    expect(receiptTitle('Losby 18. des')).toBe('Losby 18. des er klar');
    expect(receiptShareText('Fredagsrunden', { weekday: 'lørdag', date: '19. des', time: '09:20' })).toBe(
      'Bli med på Fredagsrunden, lørdag 19. des kl. 09:20',
    );
    expect(receiptShareText('Fredagsrunden', null)).toBe('Bli med på Fredagsrunden');
  });
});
