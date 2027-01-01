// native/app/src/lib/receiptCopy.test.ts
// #3097 PR 6: paritets-porten mellom ordene på appens kvittering og nettets
// `messages/no.json` → `game.publishReceipt`. Malene kreves like tegn for tegn.
// Linja sammenlignes også med nettets oppramsing (`Intl.ListFormat` på node,
// som `formatListLocale`), så «og» og kommaene er de samme.
import source from '../../../../messages/no.json';
import {
  RECEIPT_TEXT,
  inviteesWithDistinctNames,
  receiptLine,
  receiptShareText,
  receiptTitle,
} from './receiptCopy';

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

  it('bare gjester: navnene står som i «har fått invitasjonen» (#3199)', () => {
    const guests = [person('a', 'Anna'), person('b', 'Bo'), person('c', 'Cato')];
    expect(receiptLine('guests', guests, 0)).toBe('Anna, Bo og Cato er med i runden.');
    expect(receiptLine('guests_with_link', [...guests, person('d', 'Geir')], 0)).toBe(
      'Anna, Bo, Cato og én til er med i runden. Del lenka, så kan flere melde seg på.',
    );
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

// #3097 punkt 10: to som heter Ola står ikke begge som «Ola» på linja.
describe('inviteesWithDistinctNames', () => {
  const rosterPlayer = (userId: string, name: string | null) => ({
    user_id: userId,
    withdrawn_at: null,
    users: { name, nickname: null, is_guest: false },
  });

  it('gir fullt navn til to med samme fornavn, og fornavnet til de andre', () => {
    const players = [rosterPlayer('a', 'Ola Nordmann'), rosterPlayer('b', 'Ola Hansen'), rosterPlayer('c', 'Marte Holm')];
    const invitees = [person('a', 'Ola'), person('b', 'Ola'), person('c', 'Marte')];
    const distinct = inviteesWithDistinctNames(invitees, players);
    expect(distinct.map((i) => i.shortName)).toEqual(['Ola Nordmann', 'Ola Hansen', 'Marte']);
    expect(receiptLine('names', distinct, 0)).toBe('Ola Nordmann, Ola Hansen og Marte har fått invitasjonen.');
  });

  it('en uten navn forblir uten navn', () => {
    const players = [rosterPlayer('a', null), rosterPlayer('b', 'Ola Hansen')];
    const distinct = inviteesWithDistinctNames([person('a', null), person('b', 'Ola')], players);
    expect(distinct.map((i) => i.shortName)).toEqual([null, 'Ola']);
  });
});
