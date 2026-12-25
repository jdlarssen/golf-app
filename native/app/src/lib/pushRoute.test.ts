// #2256 PR 4: et trykk på et spillvarsel åpner spillet eller den undersiden appen har, et ligavarsel ligaen (#2638), alt annet åpner Hjem.
import { notificationDestination } from '../../../../lib/notifications/deeplink';
import type { NotificationKind, NotificationPayload } from '../../../../lib/notifications/types';
import { pushNotificationId, pushTarget, pushUrl } from './pushRoute';

const GAME = '0f8e6c1a-2b3d-4e5f-8a9b-0c1d2e3f4a5b';
const NOTE = '5f0c1b2a-3d4e-4f60-8a71-92b3c4d5e6f7';

describe('pushUrl', () => {
  it('leser url fra APNs-payloaden, der vår server legger den', () => {
    expect(
      pushUrl({
        content: { data: null },
        trigger: { type: 'push', payload: { aps: {}, url: `/games/${GAME}`, kind: 'invite' } },
      }),
    ).toBe(`/games/${GAME}`);
  });

  // Formen er målt på emulatoren (#2758): appen lukket og i bakgrunnen gir det samme.
  it('leser url fra et trykk på Android', () => {
    const url = `/games/${GAME}?varsel=${NOTE}`;
    const request = {
      identifier: '0:1793655117861793%b53ae27eb53ae27e',
      trigger: { channelId: null, type: 'push' },
      content: {
        title: null,
        data: {
          collapse_key: 'no.tornygolf.dev',
          kind: 'invite',
          url,
          from: '772825459977',
          'google.message_id': '0:1793655117861793%b53ae27eb53ae27e',
          'google.original_priority': 'high',
        },
      },
    };

    expect(pushUrl(request)).toBe(url);
    expect(pushNotificationId(url)).toBe(NOTE);
    expect(pushTarget(url)).toEqual({ name: 'GameHome', params: { gameId: GAME } });
  });

  it('faller tilbake til content.data, og gir null uten url', () => {
    expect(pushUrl({ content: { data: { url: '/profile' } }, trigger: { type: 'push' } })).toBe('/profile');
    expect(pushUrl({ content: { data: {} }, trigger: { type: 'push', payload: { url: 42 } } })).toBeNull();
    expect(pushUrl(null)).toBeNull();
  });
});

describe('pushTarget — cupen (#2752)', () => {
  const CUP = '22222222-2222-4222-8222-222222222222';

  it.each([
    [`/admin/cup/${CUP}/spillere`],
    [`/klubber/${GAME}/cup/${CUP}/spillere`],
    [`/en/admin/cup/${CUP}/spillere`],
    [`/admin/cup/${CUP}/spillere?varsel=${NOTE}`],
  ])('%s åpner spillerlista', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'CupParticipants', params: { cupId: CUP } });
  });

  it.each([
    [`/cup/${CUP}`],
    [`/cup/${CUP}/resultater`],
    [`/no/cup/${CUP}`],
    [`/en/cup/${CUP}/resultater`],
    [`/cup/${CUP}?varsel=${NOTE}`],
    [`/cup/${CUP}/`],
  ])('%s åpner cup-rommet', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'Cup', params: { cupId: CUP } });
  });

  it.each([
    ['/cup/bli-med/ABC123'],
    ['/no/cup/bli-med/ABC123'],
    ['/cups'],
  ])('%s er ikke et cup-rom, og åpner Hjem', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'Home' });
  });

  // Serverens egne mål, ikke en kopi av dem i testen.
  function destinationOf<K extends NotificationKind>(kind: K, payload: NotificationPayload<K>) {
    return notificationDestination({ kind, payload });
  }

  it.each([
    ['cup_started', destinationOf('cup_started', { tournament_id: CUP, tournament_name: 'C' })],
    ['cup_finished', destinationOf('cup_finished', { tournament_id: CUP, tournament_name: 'C' })],
    [
      'cup_lineup_revealed',
      destinationOf('cup_lineup_revealed', {
        tournament_id: CUP,
        tournament_name: 'C',
        session_format: 'Foursome',
        match_count: 2,
      }),
    ],
  ])('varselet %s åpner cup-rommet', (_kind, destination) => {
    expect(pushTarget(destination)).toEqual({ name: 'Cup', params: { cupId: CUP } });
  });
});

describe('pushTarget', () => {
  it.each([
    [`/games/${GAME}`],
    [`/no/games/${GAME}`],
    [`/games/${GAME}/trekk-fra`],
  ])('%s åpner spillets side', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'GameHome', params: { gameId: GAME } });
  });

  // #2759: de samme skjermene som i innboksen, med eller uten språk, markør, skråstrek og anker.
  it.each([
    ['approve', 'Approve'],
    ['submit', 'Scorecard'],
    ['avslutt', 'EndGame'],
  ])('/%s åpner %s', (suffix, name) => {
    for (const url of [
      `/games/${GAME}/${suffix}`,
      `/no/games/${GAME}/${suffix}`,
      `/games/${GAME}/${suffix}/`,
      `/games/${GAME}/${suffix}?varsel=${NOTE}`,
      `/games/${GAME}/${suffix}#x`,
    ]) {
      expect(pushTarget(url)).toEqual({ name, params: { gameId: GAME } });
    }
    expect(pushTarget(`/games/${GAME}/${suffix}-noe-annet`)).toEqual({ name: 'GameHome', params: { gameId: GAME } });
  });

  it.each([
    ['/profile/venner'],
    ['/no/profile/venner'],
    [`/profile/venner?varsel=${NOTE}`],
  ])('%s åpner vennene', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'Friends', params: { from: 'notification' } });
  });

  it.each([['/profile/historikk'], [`/profile/historikk?varsel=${NOTE}`]])('%s åpner statistikken', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'RoundStats' });
  });

  // #2894: varselet om et sjeldent slag til alle (PR 3) åpner Æreslista, som bare finnes i appen.
  it.each([['/aeresliste'], ['/no/aeresliste'], [`/aeresliste?varsel=${NOTE}`], ['/aeresliste/']])(
    '%s åpner æreslista',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'Aeresliste', params: { from: 'notification' } });
    },
  );

  it('/aeresliste-noe-annet er ikke æreslista', () => {
    expect(pushTarget('/aeresliste-noe-annet')).toEqual({ name: 'Home' });
  });

  // #3043: «Kavalkaden er klar» åpner Kavalkaden, som viser året appen kjenner.
  it.each([['/kavalkade/2026'], ['/no/kavalkade/2026'], [`/kavalkade/2026?varsel=${NOTE}`], ['/kavalkade/2026/']])(
    '%s åpner Kavalkaden',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'Kavalkade' });
    },
  );

  // Skjermen kan bare vise ett år, så et annet år er ingen skjerm i appen.
  it.each([['/kavalkade/2025'], ['/kavalkade/20266'], ['/kavalkade'], ['/kavalkade-noe-annet']])(
    '%s er ikke Kavalkaden for i år',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'Home' });
    },
  );

  // #2632: «Resultatet er klart» peker på tavla, med eller uten språk, markør, skråstrek eller anker.
  it.each([
    [`/games/${GAME}/leaderboard`],
    [`/no/games/${GAME}/leaderboard`],
    [`/games/${GAME}/leaderboard?varsel=${NOTE}`],
    [`/games/${GAME}/leaderboard/`],
    [`/games/${GAME}/leaderboard#historien`],
  ])('%s åpner tavla', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'Leaderboard', params: { gameId: GAME } });
  });

  it('en sti som bare ligner på /leaderboard åpner spillets side', () => {
    expect(pushTarget(`/games/${GAME}/leaderboards`)).toEqual({
      name: 'GameHome',
      params: { gameId: GAME },
    });
  });

  // #2268: påminnelsen om et hull uten slag peker på hullet.
  it.each([
    [`/games/${GAME}/holes/10`, 10],
    [`/en/games/${GAME}/holes/1`, 1],
    [`/games/${GAME}/holes/18?from=push`, 18],
  ])('%s åpner hull %d', (url, holeNumber) => {
    expect(pushTarget(url)).toEqual({ name: 'Hole', params: { gameId: GAME, holeNumber } });
  });

  it.each([[`/games/${GAME}/holes/0`], [`/games/${GAME}/holes/19`], [`/games/${GAME}/holes/x`]])(
    '%s er ikke et hull og åpner spillets side',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'GameHome', params: { gameId: GAME } });
    },
  );

  // `/games/%E0%A4%A` er en ødelagt `%`-sekvens: `decodeURIComponent` kaster.
  it.each([['/'], [`/admin/games/${GAME}`], ['/profile'], ['/profile/vennerne'], ['/games/'], ['/games/%E0%A4%A'], [null]])(
    '%p åpner Hjem',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'Home' });
    },
  );
});

// #2638: begge ligavarslene (runden er åpen, fristen nærmer seg) peker på
// ligasiden, og trykket åpner ligaen i appen.
describe('ligavarslene', () => {
  const LEAGUE = '7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5';

  it.each([
    [`/liga/${LEAGUE}`],
    [`/no/liga/${LEAGUE}`],
    [`/liga/${LEAGUE}?varsel=${NOTE}`],
    [`/liga/${LEAGUE}/runde/r1`],
    [`/liga/${LEAGUE}/runde/r1/spillere`],
  ])('%s åpner ligaen', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'League', params: { leagueId: LEAGUE } });
  });

  it.each([['/liga/'], [`/admin/liga/${LEAGUE}`], [`/klubber/k1/liga/${LEAGUE}`], ['/liga/%E0%A4%A']])(
    '%s åpner Hjem',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'Home' });
    },
  );

  it('markøren leses også fra en ligalenke', () => {
    expect(pushNotificationId(`/liga/${LEAGUE}?varsel=${NOTE}`)).toBe(NOTE);
  });

  // #2661: «Anders har valgt deg som markør» åpner markørens kort.
  it.each([
    [`/liga/${LEAGUE}/godkjenn/g1/u1`],
    [`/no/liga/${LEAGUE}/godkjenn/g1/u1?varsel=${NOTE}`],
  ])('%s åpner markørens kort', (url) => {
    expect(pushTarget(url)).toEqual({
      name: 'MarkerApprove',
      params: { leagueId: LEAGUE, gameId: 'g1', userId: 'u1' },
    });
  });

  // #2675: åpningsvarselet og fristvarselet peker på startsiden for runden.
  it.each([
    [`/liga/${LEAGUE}/runde/r1/spill`],
    [`/no/liga/${LEAGUE}/runde/r1/spill?varsel=${NOTE}`],
    [`/liga/${LEAGUE}/runde/r1/spill#start`],
    [`/liga/${LEAGUE}/runde/r1/spill/`],
  ])('%s åpner startsiden for runden', (url) => {
    expect(pushTarget(url)).toEqual({
      name: 'LeagueRoundStart',
      params: { leagueId: LEAGUE, roundId: 'r1' },
    });
  });

  // #3044: varselet om spørreskjemaet, og påminnelsen, åpner skjemaet.
  it.each([
    [`/liga/${LEAGUE}/sporreskjema`],
    [`/no/liga/${LEAGUE}/sporreskjema?varsel=${NOTE}`],
    [`/liga/${LEAGUE}/sporreskjema/`],
  ])('%s åpner spørreskjemaet', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'LeagueSurvey', params: { leagueId: LEAGUE } });
  });

  it('en sti som bare begynner likt, åpner ligaen', () => {
    expect(pushTarget(`/liga/${LEAGUE}/sporreskjemaet`)).toEqual({ name: 'League', params: { leagueId: LEAGUE } });
  });

  it('en ødelagt %-sekvens i runde-id-en åpner ligaen, ikke Hjem', () => {
    expect(pushTarget(`/liga/${LEAGUE}/runde/%E0%A4%A/spill`)).toEqual({
      name: 'League',
      params: { leagueId: LEAGUE },
    });
  });

  it('en ødelagt %-sekvens i liga-id-en åpner Hjem', () => {
    expect(pushTarget('/liga/%E0%A4%A/runde/r1/spill')).toEqual({ name: 'Home' });
  });

  it('en halv markørlenke åpner ligaen', () => {
    expect(pushTarget(`/liga/${LEAGUE}/godkjenn/g1`)).toEqual({ name: 'League', params: { leagueId: LEAGUE } });
  });
});

// #2201 PR 2: serveren legger `?varsel=<id>` på lenka, så trykket kan merke
// akkurat det varselet som lest. Markøren skal ikke endre hvor trykket går.
describe('?varsel= på lenka', () => {
  it.each([
    [`/games/${GAME}?varsel=${NOTE}`, { name: 'GameHome', params: { gameId: GAME } }],
    [`/games/${GAME}/holes/3?varsel=${NOTE}`, { name: 'Hole', params: { gameId: GAME, holeNumber: 3 } }],
    [`/?varsel=${NOTE}`, { name: 'Home' }],
  ])('%s åpner samme skjerm som uten markør', (url, target) => {
    expect(pushTarget(url)).toEqual(target);
  });

  it.each<[string | null, string | null]>([
    [`/games/${GAME}?varsel=${NOTE}`, NOTE],
    [`/games/${GAME}/approve?from=x&varsel=${NOTE}`, NOTE],
    [`/?varsel=${NOTE}`, NOTE],
    [`/games/${GAME}?varsel=${NOTE}#top`, NOTE],
    [`/games/${GAME}`, null],
    [`/games/${GAME}?varsel=ikke-en-id`, null],
    [null, null],
  ])('pushNotificationId(%s) → %s', (url, id) => {
    expect(pushNotificationId(url)).toBe(id);
  });
});

// #2840: lagvarslene peker på `/signup/<kode>/team` og åpner lagsiden (del 3). Selve
// påmeldingssiden, `/signup/<kode>`, åpner påmeldingsskjermen.
describe('påmeldingen og lagsiden', () => {
  it.each([
    '/signup/abcd1234',
    '/signup/abcd1234/',
    `/signup/abcd1234?varsel=${NOTE}`,
    '/en/signup/abcd1234',
  ])('%s åpner påmeldingen med koden', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'RoundInvite', params: { shortId: 'abcd1234', src: null } });
  });

  it.each([
    '/signup/abcd1234/team',
    '/signup/abcd1234/team/',
    `/signup/abcd1234/team?varsel=${NOTE}`,
    '/en/signup/abcd1234/team',
  ])('%s åpner lagsiden med koden', (url) => {
    expect(pushTarget(url)).toEqual({ name: 'TeamPage', params: { shortId: 'abcd1234' } });
  });

  it.each([
    '/signup/abcd1234/noe',
    '/signup/abcd1234/teams',
    '/signup/ABCD1234',
    '/signup/ABCD1234/team',
    '/signup/kort',
    '/signup/',
    '/signupx/abcd1234',
  ])(
    '%s er ingen påmelding, og går til Hjem',
    (url) => {
      expect(pushTarget(url)).toEqual({ name: 'Home' });
    },
  );

  it('laginvitasjonen fra serveren åpner lagsiden', () => {
    const url = notificationDestination({
      kind: 'team_invite',
      payload: { game_short_id: 'abcd1234' } as NotificationPayload<'team_invite'>,
    });
    expect(pushTarget(url)).toEqual({ name: 'TeamPage', params: { shortId: 'abcd1234' } });
  });
});
