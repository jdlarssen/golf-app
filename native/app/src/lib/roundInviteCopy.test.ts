// #2748: tekstene på påmeldingsskjermen (Type A). Der nettsiden har samme tekst, er
// den låst mot `messages/no.json`, så de to ikke glir fra hverandre.
import source from '../../../../messages/no.json';
import { REGISTRATION_MESSAGE_MAX } from '../../../../lib/games/registration';
import { OFFLINE_NOTE } from './rosterCopy';
import {
  ROUND_INVITE_TEXT,
  describeRoundInviteFailure,
  describeRoundInviteLoadFailure,
  roundFeeLine,
  roundPlaceLine,
  roundSeatsLine,
  roundWhenLine,
} from './roundInviteCopy';


const web = source.signup;

const ROUND = {
  name: 'Lørdagsrunden',
  modeLabel: 'Stableford',
  courseName: 'Larvik GK',
  teeName: 'Gul',
  teeOffAt: null,
  entryFeeKr: 150,
};

describe('nettsidens ordlyd', () => {
  it.each([
    ['kicker', ROUND_INVITE_TEXT.kicker, web.kicker],
    ['joinIntro', ROUND_INVITE_TEXT.joinIntro, web.soloOpenIntro],
    ['joinButton', ROUND_INVITE_TEXT.joinButton, web.signUpButton],
    ['joinPending', ROUND_INVITE_TEXT.joinPending, web.signUpPending],
    ['requestIntro', ROUND_INVITE_TEXT.requestIntro, web.soloManualIntro],
    ['requestPending', ROUND_INVITE_TEXT.requestPending, web.sendRequestPending],
    ['messageLabel', ROUND_INVITE_TEXT.messageLabel, web.messageLabel],
    ['messagePlaceholder', ROUND_INVITE_TEXT.messagePlaceholder, web.messagePlaceholder],
    ['closed', ROUND_INVITE_TEXT.closed, web.signupsClosedBanner],
    ['closedCup', ROUND_INVITE_TEXT.closedCup, web.signupsClosedCupBanner],
    ['locked', ROUND_INVITE_TEXT.locked, web.errors.game_locked],
    ['notFound', ROUND_INVITE_TEXT.notFound, web.errors.game_not_found],
    ['wrongMode', ROUND_INVITE_TEXT.wrongMode, web.errors.wrong_mode],
    ['requestRejected', ROUND_INVITE_TEXT.requestRejected, web.errors.request_rejected],
    ['organiserMustAdd', ROUND_INVITE_TEXT.organiserMustAdd, web.errors.organiser_must_add],
    ['gameFull', ROUND_INVITE_TEXT.gameFull, web.errors.game_full],
    ['profileIncomplete', ROUND_INVITE_TEXT.profileIncomplete, web.errors.profile_incomplete],
    ['rateLimited', ROUND_INVITE_TEXT.rateLimited, web.errors.rate_limited],
    ['messageTooLong', ROUND_INVITE_TEXT.messageTooLong, web.errors.message_too_long],
    ['saveFailed', ROUND_INVITE_TEXT.saveFailed, web.errors.db_error],
  ])('%s er ordrett', (_key, app, site) => {
    expect(app).toBe(site);
  });

  it('teksten om lengden er taket i regelen', () => {
    expect(ROUND_INVITE_TEXT.messageTooLong).toContain(String(REGISTRATION_MESSAGE_MAX));
  });
});

describe('roundPlaceLine', () => {
  it('har format, bane og tee', () => {
    expect(roundPlaceLine(ROUND)).toBe('Stableford · Larvik GK · Gul tee');
  });

  it('hopper over det runden ikke har', () => {
    expect(roundPlaceLine({ ...ROUND, teeName: null })).toBe('Stableford · Larvik GK');
    expect(roundPlaceLine({ ...ROUND, courseName: null, teeName: null })).toBe('Stableford');
  });
});

describe('roundWhenLine', () => {
  it('har dag, dato og klokkeslett i lokaltid', () => {
    const local = new Date(2026, 10, 21, 9, 20).toISOString();
    expect(roundWhenLine(local)).toBe('Lørdag 21. november · kl. 09:20');
  });

  it('en Dubai-runde: rundens dag og klokke, med «lokal tid» (#3099)', () => {
    expect(roundWhenLine('2026-12-20T06:00:00.000Z', 'Asia/Dubai')).toBe(
      'Søndag 20. desember · kl. 10:00 lokal tid',
    );
  });

  it.each([[null], ['ikke en dato']])('%s gir ingen linje', (iso) => {
    expect(roundWhenLine(iso)).toBeNull();
  });
});

describe('roundFeeLine', () => {
  // #2749: kontingenten står i appen.
  it('har beløpet', () => {
    expect(roundFeeLine(150)).toBe('Startkontingent 150 kr');
  });

  it('har ingen linje på null kroner', () => {
    expect(roundFeeLine(0)).toBeNull();
  });

  it('skriver tusener med mellomrom, som kontingentkortet', () => {
    expect(roundFeeLine(1500)).toBe('Startkontingent 1 500 kr');
  });
});

describe('feilene', () => {
  it.each([
    ['wrong_mode', ROUND_INVITE_TEXT.wrongMode],
    // #3192: eierens ordlyd.
    ['request_rejected', 'Arrangøren har sagt nei til forespørselen din.'],
    ['organiser_must_add', 'Arrangøren må legge deg til i runden igjen.'],
    ['game_full', ROUND_INVITE_TEXT.gameFull],
    ['profile_incomplete', ROUND_INVITE_TEXT.profileIncomplete],
    ['rate_limited', ROUND_INVITE_TEXT.rateLimited],
    ['message_too_long', ROUND_INVITE_TEXT.messageTooLong],
    ['db_error', ROUND_INVITE_TEXT.saveFailed],
    ['network', ROUND_INVITE_TEXT.saveFailed],
    ['offline', OFFLINE_NOTE],
    ['unauthorized', ROUND_INVITE_TEXT.unauthorized],
  ] as const)('%s har sin tekst', (reason, text) => {
    expect(describeRoundInviteFailure(reason)).toBe(text);
  });

  it.each([
    ['not_found', ROUND_INVITE_TEXT.notFound],
    ['load_failed', ROUND_INVITE_TEXT.loadFailed],
    ['network', ROUND_INVITE_TEXT.loadFailed],
    ['offline', ROUND_INVITE_TEXT.loadFailed],
    ['unauthorized', ROUND_INVITE_TEXT.unauthorized],
  ] as const)('henting: %s har sin tekst', (reason, text) => {
    expect(describeRoundInviteLoadFailure(reason)).toBe(text);
  });
});

// #2837: plassene på en runde med tak. Tallene er de samme som terminlista teller med.
describe('roundSeatsLine', () => {
  it.each<[string, Parameters<typeof roundSeatsLine>[0], string | null]>([
    ['plass igjen', { kind: 'capped', cap: 12, held: 9 }, '9 av 12 plasser'],
    ['full', { kind: 'capped', cap: 12, held: 12 }, '12 av 12 plasser · fullt'],
    ['godkjent over taket står som full', { kind: 'capped', cap: 12, held: 13 }, '12 av 12 plasser · fullt'],
    ['ingen tatt', { kind: 'capped', cap: 4, held: 0 }, '0 av 4 plasser'],
    ['uten tak', null, null],
    ['matchplay har sidene sine', { kind: 'matchplay', full: true }, null],
  ])('%s', (_name, seats, line) => {
    expect(roundSeatsLine(seats)).toBe(line);
  });
});

describe('fullt og trekk', () => {
  it('teksten for full runde, og knappene', () => {
    expect(ROUND_INVITE_TEXT.fullIntro).toBe('Runden er full. Be om plass, så får arrangøren beskjed.');
    expect(ROUND_INVITE_TEXT.fullButton).toBe('Be om plass');
    expect(ROUND_INVITE_TEXT.cancelButton).toBe('Trekk forespørselen');
    expect(ROUND_INVITE_TEXT.cancelPending).toBe('Trekker forespørselen …');
  });

  it('nettsiden og appen sier det samme om en full runde', () => {
    expect(web.soloOpenFullBanner.startsWith('Runden er full.')).toBe(true);
    expect(ROUND_INVITE_TEXT.fullIntro.startsWith('Runden er full.')).toBe(true);
  });
});
