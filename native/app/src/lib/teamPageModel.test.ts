// #2840 del 3: reglene på lagsiden (Type A). Tegningen v3.1, «3. Lagsiden», er fasiten.
import type { AppTeamPageMember, AppTeamPageTeam } from '../../../../lib/games/appRoundInviteView';
import {
  answeredYes,
  canEditTeam,
  canSwapMember,
  freeSlotCount,
  memberState,
  menuActions,
  orderedMembers,
  teamLineup,
} from './teamPageModel';

const member = (id: string, status: AppTeamPageMember['status'], isGuest = false): AppTeamPageMember => ({
  requestId: `r-${id}`,
  userId: `u-${id}`,
  displayName: id,
  status,
  isGuest,
  ...(status === 'approved' ? { hasSeat: true as const } : {}),
});

/** Tegningens lag: du er kaptein, Ola har sagt ja, Kari venter, Per takket nei. */
function team(overrides: Partial<AppTeamPageTeam> = {}): AppTeamPageTeam {
  return {
    kind: 'captain',
    game: {
      id: 'g1',
      shortId: 'abcd2345',
      name: 'Onsdagsgolfen',
      courseName: 'Byneset',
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
    members: [member('Per', 'rejected'), member('Kari', 'pending'), member('Ola', 'approved')],
    ...overrides,
  };
}

describe('statusen', () => {
  it.each([
    ['approved', 'approved'],
    ['pending', 'pending'],
    ['rejected', 'declined'],
    ['withdrawn', 'declined'],
  ] as const)('%s er %s', (status, state) => {
    expect(memberState(status)).toBe(state);
  });

  it('lista står ja, venter, nei, og ellers som serveren sendte den', () => {
    const ordered = orderedMembers([member('A', 'pending'), member('B', 'withdrawn'), member('C', 'approved'), member('D', 'pending')]);
    expect(ordered.map((m) => m.displayName)).toEqual(['C', 'A', 'D', 'B']);
  });
});

describe('ledige plasser', () => {
  it.each([
    ['tegningen: alle tre radene holder en plass', team(), 0],
    ['Kari fjernet (raden er slettet)', team({ members: [member('Ola', 'approved'), member('Per', 'rejected')] }), 1],
    ['bare kapteinen', team({ members: [] }), 3],
    [
      '#3192: en spiller arrangøren har avslått, holder ingen plass',
      team({ members: [member('Ola', 'approved'), { ...member('Per', 'rejected'), turnedDown: true }] }),
      2,
    ],
    ['uten lagstørrelse', team({ game: { ...team().game, teamSize: null } }), 0],
    ['flere rader enn plasser', team({ game: { ...team().game, teamSize: 2 } }), 0],
  ])('%s', (_label, value, free) => {
    expect(freeSlotCount(value)).toBe(free);
  });
});

describe('«n av m har svart ja»', () => {
  it('tegningen: du og Ola av deg, Ola og Kari', () => {
    expect(answeredYes(team())).toEqual({ yes: 2, of: 3 });
  });

  it('kapteinen som venter på arrangøren, teller som et ja', () => {
    expect(answeredYes(team({ captain: { ...team().captain!, status: 'pending' } }))).toEqual({ yes: 2, of: 3 });
  });

  it('uten kaptein teller bare medspillerne', () => {
    expect(answeredYes(team({ captain: null }))).toEqual({ yes: 1, of: 2 });
  });
});

describe('«•••»', () => {
  it.each([
    ['venter på svar', member('Kari', 'pending'), ['resend', 'remove']],
    ['med på laget', member('Ola', 'approved'), ['transfer', 'remove']],
    ['en gjest kan ikke bli kaptein (0228)', member('Gjest', 'approved', true), ['remove']],
    ['sagt ja, men venter på arrangøren og har ikke plass', { ...member('Ola', 'approved'), hasSeat: undefined }, ['remove']],
    ['satt på laget av arrangøren: ingen meny', { ...member('Ola', 'approved'), seatOnly: true as const }, []],
    ['takket nei: ingen meny, «Bytt med en venn» i stedet', member('Per', 'rejected'), []],
    ['trakk seg', member('Per', 'withdrawn'), []],
  ])('%s', (_label, value, actions) => {
    expect(menuActions(value, false)).toEqual(actions);
  });
});

describe('oppstillingen', () => {
  it('kapteinen med merket først, så ja, venter og nei, de to siste bleke', () => {
    expect(
      teamLineup(team()).map((e) => (e.kind === 'free' ? 'ledig' : [e.name, e.isYou, e.captain, e.faded])),
    ).toEqual([
      ['Martin Berg', true, true, false],
      ['Ola', false, false, false],
      ['Kari', false, false, true],
      ['Per', false, false, true],
    ]);
  });

  it('#3192: en som har trukket laget, står blek og uten kapteinsmerket; en arrangøren har avslått, beholder det', () => {
    const first = (status: 'withdrawn' | 'rejected', closedBy: 'self' | 'organiser') => {
      const [entry] = teamLineup(team({ captain: { ...team().captain!, status, closedBy } }));
      return entry?.kind === 'person' && [entry.captain, entry.faded];
    };
    expect(first('withdrawn', 'self')).toEqual([false, true]);
    expect(first('rejected', 'organiser')).toEqual([true, false]);
  });

  it('den som takket nei, er merket, så raden på runden kan la skiva være', () => {
    expect(teamLineup(team()).map((e) => e.kind === 'person' && e.declined)).toEqual([false, false, false, true]);
  });

  it('en ledig plass står stiplet til slutt', () => {
    const lineup = teamLineup(team({ members: [member('Ola', 'approved'), member('Kari', 'pending')] }));
    expect(lineup.map((e) => e.kind)).toEqual(['person', 'person', 'person', 'free']);
  });

  it('medspilleren ser seg selv blant de andre, og kapteinen er ikke deg', () => {
    const lineup = teamLineup(
      team({ kind: 'member', myRowId: 'r-Ola', captain: { requestId: 'r-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'approved' } }),
    );
    expect(lineup.filter((e) => e.kind === 'person' && e.isYou).map((e) => e.kind === 'person' && e.name)).toEqual(['Ola']);
  });
});

it('#3192: en arrangøren har avslått, står ikke i oppstillingen, uten hos seg selv', () => {
  const members = [member('Ola', 'approved'), { ...member('Per', 'rejected'), turnedDown: true as const }];
  expect(teamLineup(team({ members })).map((e) => (e.kind === 'person' ? e.name : e.kind))).toEqual(['Martin Berg', 'Ola', 'free', 'free']);
  expect(teamLineup(team({ kind: 'member', myRowId: 'r-Per', members })).map((e) => (e.kind === 'person' ? e.name : e.kind))).toContain('Per');
});

it('#3192: en som er tatt ut av runden, holder plassen på laget og står blek, men ikke blant dem som er med', () => {
  const value = team({ members: [{ ...member('Ola', 'approved'), hasSeat: undefined, notInRound: true }, member('Kari', 'approved')] });
  expect(freeSlotCount(value)).toBe(1);
  expect(teamLineup(value).map((e) => (e.kind === 'person' ? [e.name, e.faded, e.declined] : e.kind))).toEqual([
    ['Martin Berg', false, false],
    ['Ola', true, true],
    ['Kari', false, false],
    'free',
  ]);
});

it('#3192: når runden har startet, er ingen plass ledig', () => {
  const game = { ...team().game, started: true };
  const value = team({ game, members: [{ ...member('Ola', 'approved'), hasSeat: undefined, notInRound: true }] });
  expect(freeSlotCount(value)).toBe(0);
  expect(answeredYes(value)).toEqual({ yes: 1, of: 1 });
});

const turnedDownTeam = team({
  myStatus: 'rejected',
  captain: { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'rejected' },
  members: [],
});

it('#3192: et lag arrangøren har avslått, har ingen ledige plasser', () => {
  expect(freeSlotCount(turnedDownTeam)).toBe(0);
  expect(teamLineup(turnedDownTeam).map((e) => e.kind)).toEqual(['person']);
});

it('#3192: en kaptein som er tatt ut av runden, har ingen plass å fylle eller bytte, og står blek', () => {
  const value = team({ captain: { ...team().captain!, notInRound: true }, members: [member('Ola', 'approved'), member('Per', 'rejected')] });
  expect(freeSlotCount(value)).toBe(0);
  expect(canSwapMember(value, value.members[1]!)).toBe(false);
  expect(teamLineup(value)[0]).toMatchObject({ captain: true, faded: true });
  const back = { ...team().captain!, status: 'withdrawn' as const, closedBy: 'self' as const, hasSeat: true as const };
  expect(teamLineup(team({ captain: back }))[0]).toMatchObject({ captain: true, faded: false, declined: false });
});

describe('hvem kan endre laget', () => {
  it.each([
    ['kapteinen', team(), true],
    ['kapteinen etter at påmeldingen er stengt', team({ game: { ...team().game, signupsClosed: true } }), false],
    ['medspilleren', team({ kind: 'member' }), false],
    ['kapteinen arrangøren har avslått (#3192)', turnedDownTeam, false],
  ])('%s', (_label, value, can) => {
    expect(canEditTeam(value)).toBe(can);
  });
});
