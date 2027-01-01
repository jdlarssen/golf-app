// #2840 del 3: tekstene på lagsiden (Type A). Tegningen v3.1, «3. Lagsiden», står ordrett.
import type { AppTeamPageMember, AppTeamPageTeam } from '../../../../lib/games/appRoundInviteView';
import source from '../../../../messages/no.json';
import { ROUND_INVITE_TEXT } from './roundInviteCopy';
import {
  TEAM_PAGE_TEXT,
  addFriendLabel,
  attachBody,
  captainStatusLine,
  describeTeamPageFailure,
  describeTeamPageLoadFailure,
  isRetryableTeamPageFailure,
  memberStatusLine,
  pickerMeta,
  removeBody,
  removeButton,
  removeTitle,
  resentLine,
  teamLinkLine,
  teamMetaLine,
  teamNoteLine,
  transferBody,
  teamProgressLine,
  transferTitle,
} from './teamPageCopy';

const member = (name: string, status: AppTeamPageMember['status']): AppTeamPageMember => ({
  requestId: `r-${name}`,
  userId: `u-${name}`,
  displayName: name,
  status,
  isGuest: false,
});

function team(overrides: Partial<AppTeamPageTeam> = {}): AppTeamPageTeam {
  return {
    kind: 'captain',
    game: {
      id: 'g1',
      shortId: 'abcd2345',
      name: 'Onsdagsgolfen',
      courseName: null,
      joinEffect: 'instant',
      signupsClosed: false,
      started: false,
      teamSize: 4,
      teeOffAt: null,
    },
    myRowId: 'r-meg',
    myStatus: 'approved',
    teamName: 'Birdie-jegerne',
    captain: { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'approved' },
    members: [member('Ola Kompis', 'approved'), member('Kari Nord', 'pending'), member('Per Hansen', 'rejected')],
    ...overrides,
  };
}

describe('tegningens ord', () => {
  it.each([
    ['approved', 'Med på laget'],
    ['pending', 'Venter på svar'],
  ] as const)('%s er «%s»', (status, text) => {
    expect(memberStatusLine({ status })).toBe(text);
  });

  it.each([
    ['rejected', 'self', 'Takket nei'],
    ['withdrawn', 'self', 'Takket nei'],
    ['rejected', 'organiser', 'Ikke påmeldt'],
    ['withdrawn', undefined, 'Ikke påmeldt'],
  ] as const)('#3192: raden sier hvem som svarte: %s av %s er «%s», som på nettet', (status, closedBy, text) => {
    expect(memberStatusLine({ status, closedBy })).toBe(text);
    const web = source.signup.memberStatus;
    expect(text).toBe(closedBy === 'self' ? web.rejected : web.notSignedUp);
  });

  it('kapteinen: «Onsdagsgolfen · påmeldt · 2 av 3 har svart ja»', () => {
    expect(teamMetaLine(team())).toBe('Onsdagsgolfen · påmeldt · 2 av 3 har svart ja');
  });

  it.each([
    [false, 'Laget ditt · 1 av 2 har svart ja'],
    [true, 'Laget ditt · 1 av 1 har svart ja'],
  ])('#3192: en som ikke er med i runden, teller bare før start (startet: %s)', (started, line) => {
    const value = team({
      game: { ...team().game, teamSize: 2, started },
      members: [{ ...member('Ola Kompis', 'approved'), notInRound: true }],
    });
    expect(teamLinkLine(value)).toBe(line);
  });

  it('med en ledig plass: «Onsdagsgolfen · påmeldt · 1 plass ledig»', () => {
    const value = team({ members: [member('Ola Kompis', 'approved'), member('Kari Nord', 'pending')] });
    expect(teamMetaLine(value)).toBe('Onsdagsgolfen · påmeldt · 1 plass ledig');
  });

  it('kapteinen som venter på arrangøren, og to ledige plasser', () => {
    const value = team({ myStatus: 'pending', members: [member('Ola Kompis', 'approved')] });
    expect(teamMetaLine(value)).toBe('Onsdagsgolfen · venter på arrangøren · 2 plasser ledig');
  });

  it.each(['rejected', 'withdrawn'] as const)('#3192: kapteinens forespørsel er %s: nettets setning, uten plasser', (status) => {
    const captain = { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status };
    expect(teamMetaLine(team({ myStatus: status, captain, members: [] }))).toBe('Onsdagsgolfen · laget er ikke påmeldt');
    expect(TEAM_PAGE_TEXT.metaCaptainOut).toBe(source.signup.teamPage.captainOut.toLowerCase());
  });

  it('#3192: raden til en kaptein sier om hen har trukket laget, med nettets ord', () => {
    expect(captainStatusLine({ status: 'approved' })).toBe('Kaptein');
    expect(captainStatusLine({ status: 'rejected', closedBy: 'organiser' })).toBe('Kaptein');
    expect(captainStatusLine({ status: 'withdrawn', closedBy: 'self' })).toBe('Har trukket laget');
    expect(captainStatusLine({ status: 'approved', notInRound: true })).toBe('Ikke påmeldt');
    expect(source.signup.teamPage.captainWithdrew).toBe('Har trukket laget');
  });

  it('#3192: en kaptein som trakk laget og er lagt til igjen, står som kaptein på et påmeldt lag', () => {
    const captain = { ...team().captain!, status: 'withdrawn' as const, closedBy: 'self' as const, hasSeat: true as const };
    const value = team({ captain, members: [] });
    expect(captainStatusLine(captain)).toBe('Kaptein');
    expect(teamMetaLine({ ...value, myStatus: 'withdrawn' })).toBe('Onsdagsgolfen · påmeldt · 1 av 1 har svart ja');
    expect(teamLinkLine(value)).toBe('Laget ditt · 1 av 1 har svart ja');
  });

  it('#3192: kapteinen er tatt ut av runden: ingen plasser og ingen tall', () => {
    const value = team({ captain: { ...team().captain!, notInRound: true }, members: [member('Ola Kompis', 'approved')] });
    expect(teamMetaLine(value)).toBe('Onsdagsgolfen · du er ikke påmeldt');
    expect(teamLinkLine(value)).toBe('Laget ditt · du er ikke påmeldt');
  });

  it('#3192: serverens nei til en ny kaptein er nettets setning', () => {
    expect(describeTeamPageFailure('not_approved')).toBe(source.signup.errors.teamDashNotApproved);
  });

  it.each([
    ['approved', 'Onsdagsgolfen · du er med på laget'],
    ['pending', 'Onsdagsgolfen · du har ikke svart ennå'],
  ] as const)('medspilleren, %s: «%s»', (myStatus, line) => {
    expect(teamMetaLine(team({ kind: 'member', myStatus }))).toBe(line);
  });

  it.each([
    ['self', 'approved', 'memberDeclined', 'du takket nei'],
    ['organiser', 'rejected', 'memberTeamTurnedDown', 'arrangøren sa nei til laget'],
    ['organiser', 'approved', 'memberTurnedDown', 'arrangøren sa nei til at du ble med'],
    [undefined, 'approved', 'memberOut', 'du er ikke påmeldt'],
  ] as const)('#3192: medspillerens linje sier hvem som svarte: %s, kapteinen %s', (closedBy, captainStatus, key, line) => {
    const value = team({
      kind: 'member',
      myRowId: 'r-Per Hansen',
      myStatus: 'rejected',
      captain: {
        requestId: 'r-meg',
        userId: 'u-meg',
        displayName: 'Martin Berg',
        status: captainStatus,
        ...(captainStatus === 'rejected' ? { closedBy: 'organiser' as const } : {}),
      },
      members: [{ ...member('Per Hansen', 'rejected'), ...(closedBy ? { closedBy } : {}) }],
    });
    expect(teamMetaLine(value)).toBe(`Onsdagsgolfen · ${line}`);
    expect(source.signup.teamPage[key].toLowerCase()).toBe(line);
  });

  it('#3192: en spiller med plass på et annet lag er med i runden, som på nettet', () => {
    const value = team({
      kind: 'member',
      myRowId: 'r-Per Hansen',
      myStatus: 'rejected',
      members: [{ ...member('Per Hansen', 'rejected'), closedBy: 'self', hasSeat: true }],
    });
    expect(teamMetaLine(value)).toBe('Onsdagsgolfen · du er med i runden, men ikke på dette laget');
    expect(source.signup.teamPage.memberElsewhere).toBe('Du er med i runden, men ikke på dette laget');
  });

  it.each([
    ['approved', { onOtherTeam: true }, 'du er med i runden, men ikke på dette laget'],
    ['pending', { onOtherTeam: true }, 'du er med i runden, men ikke på dette laget'],
    ['approved', { notInRound: true }, 'du er ikke påmeldt'],
  ] as const)('#3192: din egen åpne forespørsel, %s med %j: «%s»', (myStatus, place, line) => {
    const value = team({ kind: 'member', myRowId: 'r-Per Hansen', myStatus, members: [{ ...member('Per Hansen', myStatus), ...place }] });
    expect(teamMetaLine(value)).toBe(`Onsdagsgolfen · ${line}`);
  });

  it('#3192: en som sa ja, men er tatt ut av runden, er «Ikke påmeldt» og ikke et ja', () => {
    const ola = { ...member('Ola Kompis', 'approved'), notInRound: true as const };
    expect(memberStatusLine(ola)).toBe('Ikke påmeldt');
    expect(teamProgressLine(team({ members: [ola, member('Kari Nord', 'approved'), member('Per Hansen', 'pending')] }))).toBe('2 av 4 har svart ja');
  });

  it('raden på runden: «Laget ditt · 2 av 3 har svart ja»', () => {
    expect(teamLinkLine(team())).toBe('Laget ditt · 2 av 3 har svart ja');
  });

  it('#3192: raden for et lag arrangøren har avslått, sier det i stedet for «0 av 0»', () => {
    const captain = { requestId: 'r-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'rejected' as const };
    expect(teamLinkLine(team({ myStatus: 'rejected', captain, members: [] }))).toBe('Laget ditt · laget er ikke påmeldt');
  });

  it('velgeren: «Birdie-jegerne · 1 plass ledig» og «Legg Ingrid til på laget»', () => {
    expect(pickerMeta('Birdie-jegerne', 1)).toBe('Birdie-jegerne · 1 plass ledig');
    expect(addFriendLabel('Ingrid Næss')).toBe('Legg Ingrid til på laget');
  });

  it('bekreftelsen før fjerning, for en som ikke har svart', () => {
    expect(removeTitle('Kari Nord')).toBe('Fjerne Kari Nord fra laget?');
    expect(removeBody('Kari Nord', 'Birdie-jegerne', true)).toBe(
      'Kari er ikke lenger med på Birdie-jegerne, og invitasjonen faller bort. Plassen blir ledig, og du kan velge en annen venn etterpå.',
    );
    expect(removeButton('Kari Nord')).toBe('Fjern Kari Nord');
  });

  it('for en som har sagt ja, faller ingen invitasjon bort', () => {
    expect(removeBody('Ola Kompis', 'Birdie-jegerne', false)).toBe(
      'Ola er ikke lenger med på Birdie-jegerne. Plassen blir ledig, og du kan velge en annen venn etterpå.',
    );
  });

  it('bekreftelsen før kapteinsbyttet', () => {
    expect(transferTitle('Ola Kompis')).toBe('Gi kapteinsrollen til Ola Kompis?');
    expect(transferBody('Ola Kompis', 'Birdie-jegerne')).toBe(
      'Ola blir kaptein for Birdie-jegerne. Du blir en vanlig medspiller og kan ikke lenger endre laget.',
    );
  });

  it('uten navn og lagnavn står reserveordene', () => {
    expect(removeTitle(null)).toBe('Fjerne medspilleren fra laget?');
    expect(transferBody(null, null)).toBe(
      'Medspilleren blir kaptein for laget. Du blir en vanlig medspiller og kan ikke lenger endre laget.',
    );
  });

  it('en gammel invitasjon på e-post', () => {
    expect(attachBody('instant')).toBe('Invitasjonen kom på e-post. Du blir med i runden med en gang.');
    expect(attachBody('approval')).toMatch(/må arrangøren godta laget/);
  });

  it('«Send på nytt» gikk', () => {
    expect(resentLine('Kari Nord')).toBe('Kari har fått varselet på nytt.');
  });
});

describe('#3192: boksen nederst på lagsiden', () => {
  const game = team().game;
  const CLOSED = { ...game, signupsClosed: true };
  const meg = { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'approved' as const };
  const ute = { ...meg, notInRound: true as const };
  const ola = { ...member('Ola', 'approved'), notInRound: true as const };
  const asOla = { kind: 'member' as const, myRowId: 'r-Ola' };

  it.each([
    ['kapteinen', {}, TEAM_PAGE_TEXT.captainNote],
    ['en medspiller', { ...asOla, members: [member('Ola', 'approved')] }, TEAM_PAGE_TEXT.memberNote],
    ['en kaptein som er tatt ut', { captain: ute }, source.signup.errors.organiser_must_add],
    ['en medspiller som er tatt ut', { ...asOla, members: [ola] }, source.signup.errors.organiser_must_add],
    ['tatt ut, og påmeldingen er stengt', { captain: ute, game: CLOSED }, source.signup.errors.organiser_must_add],
    ['tatt ut, og runden er i en cup', { captain: ute, game: { ...CLOSED, inCup: true } }, ROUND_INVITE_TEXT.closedCup],
    ['tatt ut, og runden har startet', { captain: ute, game: { ...CLOSED, started: true } }, TEAM_PAGE_TEXT.started],
    ['en medspiller når kapteinen er tatt ut', { ...asOla, captain: ute, members: [member('Ola', 'approved')] }, null],
    ['kapteinen når påmeldingen er stengt', { game: CLOSED }, ROUND_INVITE_TEXT.closed],
    ['en medspiller når påmeldingen er stengt', { ...asOla, game: CLOSED, members: [member('Ola', 'approved')] }, ROUND_INVITE_TEXT.closed],
  ] as const)('%s', (_label, over, text) => {
    expect(teamNoteLine(team(over as Partial<AppTeamPageTeam>))).toBe(text);
  });
});

describe('feilene', () => {
  it.each([
    ['game_locked', ROUND_INVITE_TEXT.locked],
    ['signup_closed', ROUND_INVITE_TEXT.closed],
    // #3192: som nettet.
    ['cup_round', source.signup.errors.cup_round],
    ['captain_is_guest', TEAM_PAGE_TEXT.captainIsGuest],
    ['not_approved', TEAM_PAGE_TEXT.notApproved],
    ['already_registered', TEAM_PAGE_TEXT.friendTaken],
    ['friend_unavailable', source.signup.teamPage.friendUnavailable],
    ['network', ROUND_INVITE_TEXT.saveFailed],
  ] as const)('%s', (reason, text) => {
    expect(describeTeamPageFailure(reason)).toBe(text);
  });

  it.each([
    ['network', true],
    ['offline', true],
    ['db_error', true],
    ['team_full', false],
    ['captain_is_guest', false],
  ] as const)('%s kan prøves igjen: %s', (reason, retry) => {
    expect(isRetryableTeamPageFailure(reason)).toBe(retry);
  });

  it('en henting som feiler, sier at laget ikke kom, og en ukjent runde er påmeldingens tekst', () => {
    expect(describeTeamPageLoadFailure('network')).toBe(TEAM_PAGE_TEXT.loadFailed);
    expect(describeTeamPageLoadFailure('not_found')).toBe(ROUND_INVITE_TEXT.notFound);
  });
});
