import { describe, it, expect } from 'vitest';
import { createTranslator } from 'next-intl';
import noMessages from '@/messages/no.json';
import enMessages from '@/messages/en.json';
import { buildNotificationText, courseChangeLines } from './cardContent';
import { formatKr } from '@/lib/format/formatKr';
import type { NotificationKind, NotificationPayload } from './types';
import type { NotificationTranslator } from './cardContent';
import { BODY_MAX, TITLE_MAX } from './push/clampText';

// A fake translator: returns "key" or "key|json(values)" so assertions can check
// which catalog key + interpolation values each kind resolves to, without loading
// the real next-intl catalog. Mirrors the (key, values) call shape both
// useTranslations('inbox') and createTranslator(...namespace:'inbox') expose.
const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key}|${JSON.stringify(values)}` : key;

const cases: Array<{ kind: NotificationKind; payload: NotificationPayload; title: string }> = [
  {
    kind: 'invite',
    payload: { game_id: 'g', game_name: 'Vinter-cup', invited_by_name: 'Jørgen' } as NotificationPayload,
    title: 'kinds.invite.title|{"invitedByName":"Jørgen"}',
  },
  {
    kind: 'game_finished',
    payload: { game_id: 'g', game_name: 'Sommercup' } as NotificationPayload,
    title: 'kinds.gameFinished.title',
  },
  {
    kind: 'idea_built',
    payload: { submission_id: 's' } as NotificationPayload,
    title: 'kinds.ideaBuilt.title',
  },
];

describe('buildNotificationText', () => {
  it.each(cases)('$kind → resolves the inbox title key', ({ kind, payload, title }) => {
    expect(buildNotificationText(kind, payload, t).title).toBe(title);
  });

  it('club_join_request without a requester name: the fallback in the reader\'s language', () => {
    const en = createTranslator({ locale: 'en', messages: enMessages, namespace: 'inbox' });
    const text = buildNotificationText(
      'club_join_request',
      { group_id: 'g', group_name: 'Byneset', requester_name: null } as NotificationPayload,
      en as unknown as NotificationTranslator,
    );
    expect(text.title).toBe(
      en('kinds.clubJoinRequest.title', { requesterName: en('somePlayerFallback') }),
    );
    expect(text.title).not.toContain('En bruker');
  });

  // #2749: the app shows the entry fee, so the reminder names the amount on
  // every channel.
  it('#2749: payment_reminder names the amount', () => {
    const payload = { game_id: 'g', game_name: 'Sommercup', entry_fee_kr: 200 } as NotificationPayload;
    expect(buildNotificationText('payment_reminder', payload, t)).toEqual({
      title: 'kinds.paymentReminder.title',
      detail: `kinds.paymentReminder.detail|${JSON.stringify({ gameName: 'Sommercup', amount: formatKr(200) })}`,
    });
  });

  // #2482: a seat from the waiting list says so; the organiser's «Godta» keeps
  // its own line.
  it('#2482: registration_approved fromWaitlist uses the detailFromWaitlist key', () => {
    const base = { game_id: 'g', game_name: 'Lørdagsrunden' };
    expect(
      buildNotificationText('registration_approved', { ...base, fromWaitlist: true } as NotificationPayload, t)
        .detail,
    ).toBe('kinds.registrationApproved.detailFromWaitlist');
    expect(buildNotificationText('registration_approved', base as NotificationPayload, t).detail).toBe(
      'kinds.registrationApproved.detail',
    );
  });

  // #2632: the start of the round report rides in the payload and shows in the
  // push text; without it the text is what it always was.
  it('#2632: game_finished with report_start uses the detailWithReport key', () => {
    const payload = {
      game_id: 'g',
      game_name: 'Sommercup',
      report_start: 'Ada tok den på 18.',
    } as NotificationPayload;
    const expected = {
      title: 'kinds.gameFinished.title',
      detail:
        'kinds.gameFinished.detailWithReport|{"gameName":"Sommercup","reportStart":"Ada tok den på 18."}',
    };
    expect(buildNotificationText('game_finished', payload, t)).toEqual(expected);
  });

  it('#2632: game_finished without report_start keeps the plain detail', () => {
    const payload = { game_id: 'g', game_name: 'Sommercup' } as NotificationPayload;
    expect(buildNotificationText('game_finished', payload, t).detail).toBe(
      'kinds.gameFinished.detail|{"gameName":"Sommercup"}',
    );
  });

  it('product_update renders DB content verbatim (no catalog key)', () => {
    const out = buildNotificationText(
      'product_update',
      { source_id: 's', title: 'Nyhet', body: 'Tekst' } as NotificationPayload,
      t,
    );
    expect(out).toEqual({ title: 'Nyhet', detail: 'Tekst' });
  });

  it('#2568: idea_built shows what was built, the stock line for old rows', () => {
    expect(
      buildNotificationText(
        'idea_built',
        { submission_id: 's', summary: 'Ryder Cup-oppsettet er klart' } as NotificationPayload,
        t,
      ),
    ).toEqual({ title: 'kinds.ideaBuilt.title', detail: 'Ryder Cup-oppsettet er klart' });
    expect(
      buildNotificationText('idea_built', { submission_id: 's' } as NotificationPayload, t).detail,
    ).toBe('kinds.ideaBuilt.detail');
  });

  it('scorecard_approved uten navn velger fallback etter rolle (#1598)', () => {
    const detailFor = (payload: Record<string, unknown>) =>
      buildNotificationText(
        'scorecard_approved',
        { game_id: 'g', game_name: 'Vinter-cup', ...payload } as NotificationPayload,
        t,
      ).detail;
    const expected = (approverName: string) =>
      `kinds.scorecardApproved.detail|${JSON.stringify({
        approverName,
        gameName: 'Vinter-cup',
      })}`;

    // En navnløs arrangør er ikke «En spiller» — rollen avgjør fallbacken.
    expect(detailFor({ approver_role: 'organizer' })).toBe(expected('organizerFallback'));
    expect(detailFor({ approver_role: 'peer' })).toBe(expected('somePlayerFallback'));
    // Historisk payload (skrevet før #1598) → nøytral fallback som før.
    expect(detailFor({})).toBe(expected('somePlayerFallback'));
    // Har vi navnet, brukes det uansett rolle.
    expect(detailFor({ approver_name: 'Kari', approver_role: 'organizer' })).toBe(
      expected('Kari'),
    );
  });

  it('scorecard_rejected til den som leverte kortet for en annen, sier hvem kortet tilhører (#2200)', () => {
    const detailFor = (payload: Record<string, unknown>) =>
      buildNotificationText(
        'scorecard_rejected',
        { game_id: 'g', game_name: 'Vinter-cup', rejecter_name: 'Per', reason: 'hull 7', ...payload } as NotificationPayload,
        t,
      ).detail;

    // The card's owner: the plain sentence, as before.
    expect(detailFor({})).toBe(
      `kinds.scorecardRejected.detail|${JSON.stringify({ rejecterName: 'Per', gameName: 'Vinter-cup', reason: 'hull 7' })}`,
    );
    // A deliverer's copy without a readable name still says it was someone
    // else's card, with the locale fallback, never the owner's sentence.
    expect(detailFor({ player_name: null })).toBe(
      `kinds.scorecardRejected.detailFor|${JSON.stringify({
        rejecterName: 'Per',
        playerName: 'somePlayerFallback',
        gameName: 'Vinter-cup',
        reason: 'hull 7',
      })}`,
    );
    // The one who delivered it for Ola: the sentence names Ola's card.
    expect(detailFor({ player_name: 'Ola' })).toBe(
      `kinds.scorecardRejected.detailFor|${JSON.stringify({
        rejecterName: 'Per',
        playerName: 'Ola',
        gameName: 'Vinter-cup',
        reason: 'hull 7',
      })}`,
    );
  });

  it('deliver_reminder for kort føreren har ført for andre, har egen tekst (#2200)', () => {
    const textFor = (payload: Record<string, unknown>) =>
      buildNotificationText(
        'deliver_reminder',
        { game_id: 'g', game_name: 'Vinter-cup', ...payload } as NotificationPayload,
        t,
      );

    expect(textFor({})).toEqual({
      title: 'kinds.deliverReminder.title',
      detail: `kinds.deliverReminder.detail|${JSON.stringify({ gameName: 'Vinter-cup' })}`,
    });
    expect(textFor({ others_count: 2 })).toEqual({
      title: 'kinds.deliverReminder.titleKept',
      detail: `kinds.deliverReminder.detailKept|${JSON.stringify({ gameName: 'Vinter-cup' })}`,
    });
  });

  it('deliver_reminder for et kort en flightkamerat har ført og overlevert, har egen tekst (#2814)', () => {
    expect(
      buildNotificationText(
        'deliver_reminder',
        { game_id: 'g', game_name: 'Vinter-cup', marker_name: 'Anders' } as NotificationPayload,
        t,
      ),
    ).toEqual({
      title: `kinds.deliverReminder.titleHandedOver|${JSON.stringify({ markerName: 'Anders' })}`,
      detail: `kinds.deliverReminder.detailHandedOver|${JSON.stringify({ gameName: 'Vinter-cup' })}`,
    });
  });

  it('missing_score_reminder gir første hull og antallet hull til (#2268)', () => {
    const textFor = (holes: number[]) =>
      buildNotificationText(
        'missing_score_reminder',
        { game_id: 'g', game_name: 'Vinter-cup', holes } as NotificationPayload,
        t,
      );

    expect(textFor([10])).toEqual({
      title: `kinds.missingScoreReminder.title|${JSON.stringify({ hole: 10, extra: 0 })}`,
      detail: `kinds.missingScoreReminder.detail|${JSON.stringify({ gameName: 'Vinter-cup' })}`,
    });
    expect(textFor([10, 11, 13]).title).toBe(
      `kinds.missingScoreReminder.title|${JSON.stringify({ hole: 10, extra: 2 })}`,
    );
  });

  it('cup_signup velger tittel på retningen, med locale-fallback for navnet (#1490)', () => {
    const titleFor = (payload: Record<string, unknown>) =>
      buildNotificationText(
        'cup_signup',
        {
          tournament_id: 't',
          tournament_name: 'Vinter-cup',
          group_id: null,
          ...payload,
        } as NotificationPayload,
        t,
      ).title;

    expect(titleFor({ action: 'joined', participant_name: 'Kari' })).toBe(
      'kinds.cupSignup.titleJoined|{"participantName":"Kari"}',
    );
    expect(titleFor({ action: 'left', participant_name: 'Kari' })).toBe(
      'kinds.cupSignup.titleLeft|{"participantName":"Kari"}',
    );
    // Navnløs payload → katalogens fallback fylles ved render, ikke ved skriving.
    expect(titleFor({ action: 'joined' })).toBe(
      'kinds.cupSignup.titleJoined|{"participantName":"somePlayerFallback"}',
    );
  });

  it('achievement_unlocked bundles moments with a neutral title (#947)', () => {
    const out = buildNotificationText(
      'achievement_unlocked',
      {
        game_id: 'g',
        game_name: 'Lørdagscup',
        moments: [
          { kind: 'hole_in_one', count: 1 },
          { kind: 'snowman', count: 2 },
        ],
      } as NotificationPayload,
      t,
    );
    expect(out.title).toBe('kinds.achievementUnlocked.title');
    // Single moment → no «×N»; repeated moment → «×N»; joined with «, ».
    expect(out.detail).toBe(
      `kinds.achievementUnlocked.detail|${JSON.stringify({
        moments:
          'kinds.achievementUnlocked.moments.holeInOne, kinds.achievementUnlocked.moments.snowman ×2',
        gameName: 'Lørdagscup',
      })}`,
    );
  });
});

// #2666: a simulator league's opening message names the course and tee; the
// text is read through the real catalog, in both languages.
describe('buildNotificationText — the opening message of a simulator league (#2666)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const base = {
    league_id: '00000000-0000-4000-a000-000000000001',
    league_name: 'Vinterligaen',
    round_id: '00000000-0000-4000-a000-000000000002',
    round_label: 'Runde 5',
    closes_at: '2027-01-10T22:59:00.000Z',
  };
  const sim = { ...base, is_simulator: true, course_name: 'St Andrews', tee_name: 'Gul' };

  it('names the course and tee, then the deadline', () => {
    expect(buildNotificationText('league_round_open', sim as NotificationPayload, real('no'))).toEqual({
      title: 'Runde 5 i Vinterligaen er åpen',
      detail:
        'St Andrews, tee Gul. Trykk for å se hva du skal stille inn i Trackman. Fristen er søndag 10. jan. kl. 23:59.',
    });
    expect(buildNotificationText('league_round_open', sim as NotificationPayload, real('en')).detail).toBe(
      'St Andrews, Gul tee. Tap to see what to set in Trackman. The deadline is Sunday, Jan 10 at 23:59.',
    );
  });

  it('keeps the plain text for a regular league, an older row, and a simulator row without a tee', () => {
    const plain = 'Spill den når det passer deg. Fristen er søndag 10. jan. kl. 23:59.';
    for (const payload of [base, { ...base, is_simulator: false }, { ...sim, tee_name: undefined }]) {
      expect(buildNotificationText('league_round_open', payload as NotificationPayload, real('no')).detail).toBe(plain);
    }
  });

  it('the closing reminder keeps its text in a simulator league', () => {
    expect(buildNotificationText('league_round_closing', sim as NotificationPayload, real('no'))).toEqual({
      title: 'Runde 5 i Vinterligaen stenger søndag 10. jan. kl. 23:59',
      detail: 'Du har ikke spilt den ennå.',
    });
  });

  it('title and detail fit the push caps with an ordinary long course name', () => {
    const long = { ...sim, course_name: 'Oslo Golfklubb – Bogstad, den lange banen', league_name: 'Vinterligaen 2026–2027' };
    const text = buildNotificationText('league_round_open', long as NotificationPayload, real('no'));
    expect([text.title.length <= TITLE_MAX, text.detail.length <= BODY_MAX]).toEqual([true, true]);
  });
});

// #2480: a moved round names the new tee-off in the recipient's language and
// Oslo time, on both sides of the clock change, through the real catalog.
describe('buildNotificationText — a moved round (#2480)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const moved = {
    game_id: '00000000-0000-4000-a000-000000000001',
    game_name: 'Lørdagsrunden',
    tee_off_at: '2026-10-04T07:00:00.000Z',
    course_changed: false,
    moved_by_name: 'Jørgen',
  };

  it('names the game and the new time, and says the course and tees stay', () => {
    expect(buildNotificationText('game_moved', moved as NotificationPayload, real('no'))).toEqual({
      title: 'Lørdagsrunden er flyttet',
      detail: 'Ny tid: søndag 4. okt. kl. 09:00. Samme bane og tee.',
    });
    expect(buildNotificationText('game_moved', moved as NotificationPayload, real('en'), 'en')).toEqual({
      title: 'Lørdagsrunden has moved',
      detail: 'New time: Sunday, Oct 4 at 09:00. Same course and tees.',
    });
  });

  it('reads the time in Oslo after the clock change too', () => {
    const winter = { ...moved, tee_off_at: '2026-11-08T08:00:00.000Z' };
    expect(buildNotificationText('game_moved', winter as NotificationPayload, real('no')).detail).toBe(
      'Ny tid: søndag 8. nov. kl. 09:00. Samme bane og tee.',
    );
  });

  it('drops «Samme bane og tee» when the course or tee changed as well', () => {
    const changed = { ...moved, course_changed: true };
    expect(buildNotificationText('game_moved', changed as NotificationPayload, real('no')).detail).toBe(
      'Ny tid: søndag 4. okt. kl. 09:00. Bane eller tee er også endret.',
    );
  });

  it('title and detail fit the push caps with the longest game name on staging (51 characters)', () => {
    const long = { ...moved, game_name: 'TEST-Mode-singles_matchplay-1786714894544-matchplay', course_changed: true };
    const text = buildNotificationText('game_moved', long as NotificationPayload, real('no'));
    expect([text.title.length <= TITLE_MAX, text.detail.length <= BODY_MAX]).toEqual([true, true]);
  });
});

// #3043: «Kavalkaden er klar», through the real catalog. The year goes in as
// text: a number would be grouped («2 026»).
describe('buildNotificationText — kavalkade_open (#3043)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;

  it('names the year without a space, in both languages, and fits the push caps', () => {
    const no = buildNotificationText('kavalkade_open', { year: 2026 } as NotificationPayload, real('no'));
    expect(no).toEqual({
      title: 'Kavalkaden er klar',
      detail: 'Golfåret 2026 ditt er samlet i kort. Bla gjennom dem og del dem du liker.',
    });
    const en = buildNotificationText('kavalkade_open', { year: 2026 } as NotificationPayload, real('en'));
    expect(en.detail).toContain('2026');
    for (const text of [no, en]) {
      expect([text.title.length <= TITLE_MAX, text.detail.length <= BODY_MAX]).toEqual([true, true]);
    }
  });
});

// #2451: the player's own start time, in the invitation, a moved round and
// the new tee_time_changed, through the real catalog in Oslo time.
describe('buildNotificationText — own start time per flight (#2451)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const game = { game_id: '00000000-0000-4000-a000-000000000001', game_name: 'Lørdagsrunden' };

  it('the invitation says when the player goes out, and reads as before without a time', () => {
    const invite = { ...game, invited_by_name: 'Jørgen' };
    const timed = { ...invite, tee_off_at: '2026-11-21T08:10:00.000Z' };
    expect(buildNotificationText('invite', timed as NotificationPayload, real('no')).detail).toBe(
      'Lørdagsrunden · du går ut 09:10',
    );
    expect(buildNotificationText('invite', timed as NotificationPayload, real('en'), 'en').detail).toBe(
      'Lørdagsrunden · you tee off at 09:10',
    );
    expect(buildNotificationText('invite', invite as NotificationPayload, real('no')).detail).toBe('Lørdagsrunden');
  });

  it('a moved round tells a later flight its own time in the same varsel', () => {
    const moved = {
      ...game,
      tee_off_at: '2026-11-21T08:30:00.000Z',
      course_changed: false,
      moved_by_name: 'Jørgen',
      own_tee_off_at: '2026-11-21T08:40:00.000Z',
    };
    expect(buildNotificationText('game_moved', moved as NotificationPayload, real('no')).detail).toBe(
      'Ny tid: lørdag 21. nov. kl. 09:30. Du går ut kl. 09:40. Samme bane og tee.',
    );
    expect(
      buildNotificationText('game_moved', { ...moved, course_changed: true } as NotificationPayload, real('en'), 'en').detail,
    ).toBe('New time: Saturday, Nov 21 at 09:30. You tee off at 09:40. The course or tees changed too.');
  });

  it('tee_time_changed names the game and the new time', () => {
    const changed = { ...game, tee_off_at: '2026-11-21T08:12:00.000Z' };
    expect(buildNotificationText('tee_time_changed', changed as NotificationPayload, real('no'))).toEqual({
      title: 'Starttiden din er endret',
      detail: 'Lørdagsrunden · du går ut 09:12',
    });
    expect(buildNotificationText('tee_time_changed', changed as NotificationPayload, real('en'), 'en')).toEqual({
      title: 'Your tee time has changed',
      detail: 'Lørdagsrunden · you tee off at 09:12',
    });
  });

  it('fits the push caps with the longest game name on staging (51 characters)', () => {
    const long = { game_id: game.game_id, game_name: 'TEST-Mode-singles_matchplay-1786714894544-matchplay' };
    const texts = [
      buildNotificationText(
        'invite',
        { ...long, invited_by_name: 'Jørgen', tee_off_at: '2026-11-21T08:10:00.000Z' } as NotificationPayload,
        real('no'),
      ),
      buildNotificationText(
        'game_moved',
        {
          ...long,
          tee_off_at: '2026-11-21T08:30:00.000Z',
          course_changed: true,
          moved_by_name: 'Jørgen',
          own_tee_off_at: '2026-11-21T08:40:00.000Z',
        } as NotificationPayload,
        real('no'),
      ),
      buildNotificationText(
        'tee_time_changed',
        { ...long, tee_off_at: '2026-11-21T08:12:00.000Z' } as NotificationPayload,
        real('no'),
      ),
    ];
    for (const text of texts) {
      expect([text.title.length <= TITLE_MAX, text.detail.length <= BODY_MAX]).toEqual([true, true]);
    }
  });
});

// #2481: the cancellation notice in both languages, through the real catalog.
// The push text: the greeting when there is one, else who cancelled and when.
describe('buildNotificationText — game_cancelled (#2481)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const base = {
    game_name: 'Lørdagsrunden',
    tee_off_at: '2026-10-03T07:00:00.000Z',
    organizer_name: 'Jørgen',
  };

  it('with a greeting: the organiser’s own words', () => {
    const payload = { ...base, message: 'Banen er stengt.' } as NotificationPayload;
    expect(buildNotificationText('game_cancelled', payload, real('no'))).toEqual({
      title: 'Lørdagsrunden er avlyst',
      detail: 'Jørgen: «Banen er stengt.»',
    });
    expect(buildNotificationText('game_cancelled', payload, real('en'))).toEqual({
      title: 'Lørdagsrunden has been cancelled',
      detail: 'Jørgen: “Banen er stengt.”',
    });
  });

  it('without a greeting: who cancelled and the round’s day and time in Oslo', () => {
    expect(buildNotificationText('game_cancelled', base as NotificationPayload, real('no')).detail).toBe(
      'Jørgen har avlyst runden lørdag 3. okt. kl. 09:00',
    );
    expect(buildNotificationText('game_cancelled', base as NotificationPayload, real('en'), 'en').detail).toBe(
      'Jørgen cancelled the round on Saturday, Oct 3 at 09:00',
    );
  });

  it('without a date or a name', () => {
    const payload = { game_name: 'Lørdagsrunden', tee_off_at: null } as NotificationPayload;
    expect(buildNotificationText('game_cancelled', payload, real('no')).detail).toBe('Arrangøren har avlyst runden');
    expect(buildNotificationText('game_cancelled', payload, real('en')).detail).toBe('The organiser cancelled the round');
  });
});

// #2800: a friend's or a league player's gross brag, through the real catalog
// in both languages. The best moment names the title; the holes follow in order.
describe('buildNotificationText — friend_achievement (#2800)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const base = {
    game_id: '11111111-1111-1111-1111-111111111111',
    player_id: '22222222-2222-2222-2222-222222222222',
    player_name: 'Ola Nordmann',
    course_name: 'Bogstad',
    league_id: null,
  };
  const text = (payload: object, locale: 'no' | 'en') =>
    buildNotificationText('friend_achievement', payload as NotificationPayload, real(locale));

  it('one moment: who, what, which hole and course', () => {
    const payload = { ...base, moments: [{ kind: 'eagle', hole_number: 4 }] };
    expect(text(payload, 'no')).toEqual({ title: 'Ola Nordmann fikk eagle', detail: 'Hull 4 på Bogstad' });
    expect(text(payload, 'en')).toEqual({ title: 'Ola Nordmann got an eagle', detail: 'Hole 4 at Bogstad' });
  });

  it('an albatross and a hole-in-one keep their own names', () => {
    const albatross = { ...base, moments: [{ kind: 'albatross', hole_number: 9 }] };
    expect(text(albatross, 'no').title).toBe('Ola Nordmann fikk albatross');
    expect(text(albatross, 'en').title).toBe('Ola Nordmann got an albatross');
    const ace = { ...base, moments: [{ kind: 'hole_in_one', hole_number: 7 }] };
    expect(text(ace, 'no').title).toBe('Ola Nordmann fikk hole-in-one');
    expect(text(ace, 'en').title).toBe('Ola Nordmann got a hole-in-one');
  });

  it('several moments: the best one names the title, every hole in the detail', () => {
    const payload = {
      ...base,
      moments: [
        { kind: 'eagle', hole_number: 4 },
        { kind: 'hole_in_one', hole_number: 12 },
        { kind: 'eagle', hole_number: 15 },
      ],
    };
    expect(text(payload, 'no')).toEqual({
      title: 'Ola Nordmann fikk hole-in-one',
      detail: 'Hull 4, 12 og 15 på Bogstad',
    });
    expect(text(payload, 'en')).toEqual({
      title: 'Ola Nordmann got a hole-in-one',
      detail: 'Holes 4, 12 and 15 at Bogstad',
    });
  });

  it('without a course: just the holes', () => {
    const payload = {
      ...base,
      course_name: null,
      moments: [
        { kind: 'eagle', hole_number: 4 },
        { kind: 'eagle', hole_number: 12 },
      ],
    };
    expect(text(payload, 'no').detail).toBe('Hull 4 og 12');
    expect(text(payload, 'en').detail).toBe('Holes 4 and 12');
  });

  it('without a name: «En venn» to a friend, «En spiller» in a league', () => {
    const moments = [{ kind: 'eagle', hole_number: 4 }];
    expect(text({ ...base, player_name: null, moments }, 'no').title).toBe('En venn fikk eagle');
    expect(text({ ...base, player_name: null, moments }, 'en').title).toBe('A friend got an eagle');
    const league = { ...base, player_name: null, league_id: '33333333-3333-3333-3333-333333333333', moments };
    expect(text(league, 'no').title).toBe('En spiller fikk eagle');
    expect(text(league, 'en').title).toBe('A player got an eagle');
  });
});

// #2483: the organiser's status the evening before, in both languages. The
// Norwegian chain from the roster is in eveningBeforeRules.test.ts.
describe('buildNotificationText — organizer_evening_status (#2483)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const base = {
    game_id: '11111111-1111-1111-1111-111111111111',
    game_name: 'Lørdagsrunden',
    tee_off_at: '2026-11-21T08:00:00.000Z',
    confirmed: 7,
    total: 8,
    unanswered_names: ['Kari'],
    unanswered_more: 0,
  };
  const text = (p: object, locale: 'no' | 'en') =>
    buildNotificationText('organizer_evening_status', p as NotificationPayload, real(locale));

  it('one, two and many who have not answered, in English with the right verb', () => {
    expect(text(base, 'en')).toEqual({
      title: 'Tomorrow: Lørdagsrunden',
      detail: "7 of 8 have confirmed. Kari hasn't answered.",
    });
    expect(text({ ...base, confirmed: 6, unanswered_names: ['Kari', 'Ola'] }, 'en').detail).toBe(
      "6 of 8 have confirmed. Kari and Ola haven't answered.",
    );
    expect(
      text({ ...base, confirmed: 3, unanswered_names: ['Kari', 'Ola', 'Per'], unanswered_more: 2 }, 'en').detail,
    ).toBe("3 of 8 have confirmed. Kari, Ola, Per and 2 more haven't answered.");
  });

  it('a nameless player is counted, not named', () => {
    expect(text({ ...base, unanswered_names: ['Kari'], unanswered_more: 1, confirmed: 6 }, 'no').detail).toBe(
      '6 av 8 har bekreftet. Kari og 1 til har ikke svart.',
    );
    expect(text({ ...base, unanswered_names: [], unanswered_more: 1 }, 'no').detail).toBe(
      '7 av 8 har bekreftet.',
    );
  });

  it('everyone confirmed', () => {
    const all = { ...base, confirmed: 8, unanswered_names: [] };
    expect([text(all, 'no').detail, text(all, 'en').detail]).toEqual([
      'Alle 8 har bekreftet.',
      'All 8 have confirmed.',
    ]);
  });

  it('title and detail fit the push caps with the longest game name on staging (51 characters)', () => {
    const long = {
      ...base,
      game_name: 'TEST-Mode-singles_matchplay-1786714894544-matchplay',
      confirmed: 3,
      unanswered_names: ['Kristoffer', 'Alexandra', 'Margrethe'],
      unanswered_more: 12,
    };
    const t = text(long, 'no');
    expect([t.title.length <= TITLE_MAX, t.detail.length <= BODY_MAX]).toEqual([true, true]);
  });
});

// #2450: the players' reminder the evening before, through the real catalog in
// both languages. The time is the one in the payload (the player's own start
// time, `playerReminderPayload`), on the round's clock.
describe('buildNotificationText — player_evening_reminder (#2450)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  // Saturday 3 October 2026, 09:00 Oslo (summer, UTC+2).
  const base = {
    game_id: '11111111-1111-1111-1111-111111111111',
    game_name: 'Lørdagsrunden',
    tee_off_at: '2026-10-03T07:00:00.000Z',
    timezone: 'Europe/Oslo',
    course_name: 'Byneset North',
    tee_name: 'Gul',
    flight_number: 1,
    flight_mates: ['Marte', 'Jonas', 'Anders'],
    flight_mates_more: 0,
  };
  const text = (p: object, locale: 'no' | 'en' = 'no') =>
    buildNotificationText('player_evening_reminder', p as NotificationPayload, real(locale), locale);

  it('with a flight: the drawn text, word for word', () => {
    expect(text(base)).toEqual({
      title: 'I morgen: Lørdagsrunden',
      detail: '09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas og Anders.',
    });
    expect(text(base, 'en')).toEqual({
      title: 'Tomorrow: Lørdagsrunden',
      detail: '09:00 at Byneset North. Gul tees, and you tee off in flight 1 with Marte, Jonas and Anders.',
    });
  });

  it('a later flight says its own time; one or two mates, and more than three', () => {
    const later = { ...base, tee_off_at: '2026-10-03T07:10:00.000Z', flight_number: 2 };
    expect(text({ ...later, flight_mates: ['Kari'] }).detail).toBe(
      '09:10 på Byneset North. Gul tee, og du går ut i flight 2 med Kari.',
    );
    expect(text({ ...later, flight_mates: ['Kari', 'Ola'] }).detail).toBe(
      '09:10 på Byneset North. Gul tee, og du går ut i flight 2 med Kari og Ola.',
    );
    expect(text({ ...later, flight_mates: ['Kari', 'Ola', 'Per'], flight_mates_more: 2 }).detail).toBe(
      '09:10 på Byneset North. Gul tee, og du går ut i flight 2 med Kari, Ola, Per og 2 til.',
    );
  });

  it('a flight without anyone else, or with only nameless mates, says the flight alone', () => {
    expect(text({ ...base, flight_mates: [] }).detail).toBe(
      '09:00 på Byneset North. Gul tee, og du går ut i flight 1.',
    );
    expect(text({ ...base, flight_mates: [], flight_mates_more: 2 }).detail).toBe(
      '09:00 på Byneset North. Gul tee, og du går ut i flight 1.',
    );
  });

  it('a round that goes out as one group has no flight', () => {
    const one = { ...base, flight_number: null, flight_mates: [] };
    expect(text(one).detail).toBe('09:00 på Byneset North, Gul tee.');
    expect(text(one, 'en').detail).toBe('09:00 at Byneset North, Gul tees.');
  });

  it('without a tee the tee drops out, with and without a flight', () => {
    expect(text({ ...base, tee_name: null }).detail).toBe(
      '09:00 på Byneset North. Du går ut i flight 1 med Marte, Jonas og Anders.',
    );
    expect(text({ ...base, tee_name: null, flight_mates: [] }).detail).toBe(
      '09:00 på Byneset North. Du går ut i flight 1.',
    );
    expect(text({ ...base, tee_name: null, flight_number: null, flight_mates: [] }).detail).toBe(
      '09:00 på Byneset North.',
    );
  });

  it('without a course the time stands alone', () => {
    expect(text({ ...base, course_name: null, flight_number: null, flight_mates: [] }).detail).toBe(
      '09:00, Gul tee.',
    );
  });

  it('the time is on the round\'s clock, with «lokal tid» outside Norway', () => {
    // 07:00Z is 08:00 in London (BST, UTC+1) on 3 October 2026.
    const london = { ...base, timezone: 'Europe/London', flight_number: null, flight_mates: [] };
    expect(text(london).detail).toBe('08:00 lokal tid på Byneset North, Gul tee.');
  });

  it('title and detail fit the push caps with the longest game name on staging (51 characters)', () => {
    const long = {
      ...base,
      game_name: 'TEST-Mode-singles_matchplay-1786714894544-matchplay',
      course_name: 'Oslo Golfklubb Bogstad 18 hull',
      tee_name: 'Gul (herrer)',
      flight_number: 12,
      flight_mates: ['Kristoffer', 'Alexandra', 'Margrethe'],
      flight_mates_more: 1,
    };
    const t = text(long);
    expect([t.title.length <= TITLE_MAX, t.detail.length <= BODY_MAX]).toEqual([true, true]);
  });
});

// #3104 B6: the admin's card for a course proposal, and the player's answer,
// read through the real catalog in both languages.
describe('buildNotificationText — course proposals (#3104)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const proposed = {
    proposal_id: '00000000-0000-4000-a000-000000000001',
    course_id: '00000000-0000-4000-a000-000000000002',
    course_name: 'Losby',
    requester_id: '00000000-0000-4000-a000-000000000003',
    requester_name: 'Kari',
    changes: [
      { kind: 'teeAdded', name: 'Rød', ratings: [{ gender: 'ladies', slope: 126, courseRating: 71.4 }] },
      { kind: 'par', hole: 7, gender: 'mens', from: 4, to: 5 },
      { kind: 'index', hole: 3, from: 7, to: 11 },
    ],
    more_changes: 2,
    finished_rounds: 1,
  } satisfies NotificationPayload<'course_change_proposed'>;

  it('proposed: who and which course, then the changes, the rest and the finished rounds', () => {
    expect(buildNotificationText('course_change_proposed', proposed, real('no'))).toEqual({
      title: 'Kari foreslår en endring på Losby',
      detail:
        'Ny tee: Rød · dame slope 126 · CR 71,4 · Hull 7: par 4 → 5 · Hull 3: indeks 7 → 11 · ' +
        '+ 2 endringer til · 1 ferdig runde på banen får nye poeng på tavla.',
    });
    expect(buildNotificationText('course_change_proposed', proposed, real('en')).title).toBe(
      'Kari suggests a change to Losby',
    );
  });

  it('proposed without a name: the fallback', () => {
    const text = buildNotificationText(
      'course_change_proposed',
      { ...proposed, requester_name: null },
      real('no'),
    );
    expect(text.title).toBe('En spiller foreslår en endring på Losby');
  });

  it('courseChangeLines: one line per change kind, in Norwegian', () => {
    const lines = courseChangeLines(
      {
        changes: [
          { kind: 'name', from: 'Losby', to: 'Losby GK' },
          { kind: 'holeCount', nineHoles: true },
          { kind: 'holeCount', nineHoles: false },
          { kind: 'teeChanged', name: 'Gul', ratings: [{ gender: 'mens', slope: 130, courseRating: 71.2 }] },
          { kind: 'teeRemoved', name: 'Hvit' },
          { kind: 'par', hole: 7, gender: 'ladies', from: 4, to: 5 },
          { kind: 'par', hole: 7, gender: 'juniors', from: 4, to: 5 },
          { kind: 'teeAdded', name: 'Blå', ratings: [] },
        ],
        more_changes: 0,
        finished_rounds: 0,
      },
      real('no'),
    );
    expect(lines).toEqual([
      'Navn: Losby → Losby GK',
      '9 hull, spilles to ganger',
      '18 hull',
      'Endret tee: Gul · slope 130 · CR 71,2',
      'Tee tatt bort: Hvit',
      'Hull 7: damepar 4 → 5',
      'Hull 7: juniorpar 4 → 5',
      'Ny tee: Blå',
    ]);
  });

  it('courseChangeLines: «+ 1 endring til» and the plural of finished rounds', () => {
    expect(
      courseChangeLines({ changes: [], more_changes: 1, finished_rounds: 12 }, real('no')),
    ).toEqual(['+ 1 endring til', '12 ferdige runder på banen får nye poeng på tavla.']);
    expect(courseChangeLines({ changes: [], more_changes: 0, finished_rounds: 0 }, real('no'))).toEqual([]);
  });

  it.each([
    ['approved', 'Admin godkjente endringen din på Losby', 'Endringen gjelder fra nå.'],
    ['rejected', 'Admin tok ikke inn endringen din på Losby', 'Banen er som før.'],
  ] as const)('decided %s: the answer and what it means', (outcome, title, detail) => {
    const payload = {
      course_id: '00000000-0000-4000-a000-000000000002',
      course_name: 'Losby',
      course_slug: 'losby',
      outcome,
    } satisfies NotificationPayload<'course_change_decided'>;
    expect(buildNotificationText('course_change_decided', payload, real('no'))).toEqual({ title, detail });
  });

  it('the longest proposal fits the push caps', () => {
    const long = {
      ...proposed,
      course_name: 'Oslo Golfklubb Bogstad Nordre Sløyfe',
      requester_name: 'Kristoffer Alexandersen',
      changes: [
        {
          kind: 'teeChanged',
          name: 'Gul',
          ratings: [
            { gender: 'mens', slope: 130, courseRating: 71.2 },
            { gender: 'ladies', slope: 126, courseRating: 73.4 },
            { gender: 'juniors', slope: 120, courseRating: 69.8 },
          ],
        },
        { kind: 'name', from: 'Oslo Golfklubb Bogstad', to: 'Oslo Golfklubb Bogstad Nordre Sløyfe' },
        { kind: 'par', hole: 18, gender: 'juniors', from: 4, to: 5 },
      ],
      more_changes: 40,
      finished_rounds: 120,
    } satisfies NotificationPayload<'course_change_proposed'>;
    const text = buildNotificationText('course_change_proposed', long, real('no'));
    expect(text.title.length).toBeLessThanOrEqual(TITLE_MAX);
    // The push clamps the body (`clampText`); here only that it reads whole.
    expect(text.detail).toContain('+ 40 endringer til');
  });
});

// #3099: a round made on a phone in another zone shows its tee-off on that
// clock, with «lokal tid». A payload without `timezone` (a row from before)
// reads as Oslo, which the cases above pin.
describe('buildNotificationText — a round in another zone (#3099)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const game = { game_id: '00000000-0000-4000-a000-000000000001', game_name: 'Lørdagsrunden' };
  // 06:00Z on Sunday 20 December 2026: 10:00 in Dubai, 07:00 in Oslo.
  const dubai = { tee_off_at: '2026-12-20T06:00:00.000Z', timezone: 'Asia/Dubai' };

  it('the invitation says «10:00 lokal tid»', () => {
    const invite = { ...game, invited_by_name: 'Jørgen', ...dubai };
    expect(buildNotificationText('invite', invite as NotificationPayload, real('no')).detail).toBe(
      'Lørdagsrunden · du går ut 10:00 lokal tid',
    );
    expect(buildNotificationText('invite', invite as NotificationPayload, real('en'), 'en').detail).toBe(
      'Lørdagsrunden · you tee off at 10:00 local time',
    );
  });

  it('a moved round gives the day and both times on the round’s clock', () => {
    const moved = {
      ...game,
      ...dubai,
      course_changed: false,
      moved_by_name: 'Jørgen',
      own_tee_off_at: '2026-12-20T06:10:00.000Z',
    };
    expect(buildNotificationText('game_moved', moved as NotificationPayload, real('no')).detail).toBe(
      'Ny tid: søndag 20. des. kl. 10:00 lokal tid. Du går ut kl. 10:10 lokal tid. Samme bane og tee.',
    );
    expect(
      buildNotificationText('game_moved', { ...moved, own_tee_off_at: undefined } as NotificationPayload, real('en'), 'en')
        .detail,
    ).toBe('New time: Sunday, Dec 20 at 10:00 local time. Same course and tees.');
  });

  it('a late round is on the next day there', () => {
    // 22:30Z on the 20th is 02:30 on Monday 21 December in Dubai.
    const late = { ...game, tee_off_at: '2026-12-20T22:30:00.000Z', timezone: 'Asia/Dubai', course_changed: false, moved_by_name: null };
    expect(buildNotificationText('game_moved', late as NotificationPayload, real('no')).detail).toBe(
      'Ny tid: mandag 21. des. kl. 02:30 lokal tid. Samme bane og tee.',
    );
  });

  it('tee_time_changed and game_cancelled follow the zone too', () => {
    expect(
      buildNotificationText('tee_time_changed', { ...game, ...dubai } as NotificationPayload, real('no')).detail,
    ).toBe('Lørdagsrunden · du går ut 10:00 lokal tid');
    const cancelled = { game_name: 'Lørdagsrunden', organizer_name: 'Jørgen', ...dubai };
    expect(buildNotificationText('game_cancelled', cancelled as NotificationPayload, real('no')).detail).toBe(
      'Jørgen har avlyst runden søndag 20. des. kl. 10:00 lokal tid',
    );
    expect(buildNotificationText('game_cancelled', cancelled as NotificationPayload, real('en'), 'en').detail).toBe(
      'Jørgen cancelled the round on Sunday, Dec 20 at 10:00 local time',
    );
  });

  it('a Norwegian round names no zone', () => {
    const oslo = { ...game, tee_off_at: '2026-12-20T06:00:00.000Z', timezone: 'Europe/Oslo' };
    expect(buildNotificationText('tee_time_changed', oslo as NotificationPayload, real('no')).detail).toBe(
      'Lørdagsrunden · du går ut 07:00',
    );
  });
});

describe('buildNotificationText — rare_shot_shared (#2894)', () => {
  const real = (locale: 'no' | 'en') =>
    createTranslator({
      locale,
      messages: locale === 'no' ? noMessages : enMessages,
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator;
  const base = {
    player_id: '22222222-2222-2222-2222-222222222222',
    player_name: 'Marte L.',
    course_name: 'Bogstad',
  };
  const text = (payload: object, locale: 'no' | 'en') =>
    buildNotificationText('rare_shot_shared', payload as NotificationPayload, real(locale));

  it('the drawing\'s words: «Marte L. fikk hole-in-one», «Hull 7 på Bogstad»', () => {
    const payload = { ...base, moments: [{ kind: 'hole_in_one', hole_number: 7 }] };
    expect(text(payload, 'no')).toEqual({ title: 'Marte L. fikk hole-in-one', detail: 'Hull 7 på Bogstad' });
    expect(text(payload, 'en')).toEqual({ title: 'Marte L. got a hole-in-one', detail: 'Hole 7 at Bogstad' });
  });

  it('«Marte L. fikk albatross»; a hole-in-one names the title when there are both', () => {
    expect(text({ ...base, moments: [{ kind: 'albatross', hole_number: 9 }] }, 'no').title).toBe(
      'Marte L. fikk albatross',
    );
    const both = {
      ...base,
      moments: [
        { kind: 'hole_in_one', hole_number: 7 },
        { kind: 'albatross', hole_number: 9 },
      ],
    };
    expect(text(both, 'no')).toEqual({ title: 'Marte L. fikk hole-in-one', detail: 'Hull 7 og 9 på Bogstad' });
  });

  it('a missing name is «En spiller», a missing course leaves the course out', () => {
    const payload = { ...base, player_name: null, course_name: null, moments: [{ kind: 'hole_in_one', hole_number: 7 }] };
    expect(text(payload, 'no')).toEqual({ title: 'En spiller fikk hole-in-one', detail: 'Hull 7' });
  });
});

describe('#3192: a team notice says what happened', () => {
  const inNorwegian = createTranslator({ locale: 'no', messages: noMessages, namespace: 'inbox' }) as unknown as NotificationTranslator;
  const inEnglish = createTranslator({ locale: 'en', messages: enMessages, namespace: 'inbox' }) as unknown as NotificationTranslator;
  const member = (more: object) => ({
    game_id: 'g', game_short_id: 'abcd1234', game_name: 'Høstscramblen', withdrawn_player_name: 'Kari', team_name: 'Birdie', ...more,
  }) as NotificationPayload;
  const rejected = (reason_code: string) => ({ game_id: 'g', game_name: 'Høstscramblen', reason_code }) as NotificationPayload;

  it.each([
    ['a no to the invitation', member({ said_no: true }), 'Kari takket nei', 'Kari said no'],
    ['a yes taken back', member({}), 'Kari trakk seg', 'Kari withdrew'],
  ])('to the captain, %s', (_what, payload, no, en) => {
    expect(buildNotificationText('team_member_withdrew', payload, inNorwegian)).toEqual({ title: no, detail: 'Birdie i Høstscramblen' });
    expect(buildNotificationText('team_member_withdrew', payload, inEnglish).title).toBe(en);
  });

  it.each([
    ['captain_withdrew', 'Kapteinen har trukket seg, og invitasjonen gjelder ikke lenger.', 'The captain withdrew, and the invitation is no longer valid.'],
    ['team_removed', 'Kapteinen fjernet deg fra laget.', 'The captain removed you from the team.'],
  ])('to the teammate, %s', (code, no, en) => {
    expect(buildNotificationText('registration_rejected', rejected(code), inNorwegian)).toEqual({ title: 'Du kom ikke med i Høstscramblen', detail: no });
    expect(buildNotificationText('registration_rejected', rejected(code), inEnglish).detail).toBe(en);
  });

  it('to the teammate taken off the team, who is still in the round', () => {
    const payload = rejected('team_removed_still_in_round');
    expect(buildNotificationText('registration_rejected', payload, inNorwegian)).toEqual({
      title: 'Du er ikke lenger på laget',
      detail: 'Kapteinen fjernet deg fra laget. Du er fortsatt med i Høstscramblen.',
    });
    expect(buildNotificationText('registration_rejected', payload, inEnglish)).toEqual({
      title: 'You are no longer on the team',
      detail: 'The captain removed you from the team. You are still in Høstscramblen.',
    });
  });
});
