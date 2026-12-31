// #2840: svaret på laginvitasjonen, «Sendt» og «Runden er full» (Type C). Tekstene og
// hvem som er deg har Type A-tester (`teamSignupCopy.test.ts`, `teamLineup.test.ts`).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { AppTeamSignupInvited } from '../../../../../lib/games/appRoundInviteView';
import type { TeamSignupResult } from '../../data/roundInvite';
import { ROUND_INVITE_TEXT } from '../../lib/roundInviteCopy';
import { TEAM_SIGNUP_TEXT, inviteBody } from '../../lib/teamSignupCopy';
import no from '../../../../../messages/no.json';
import { TeamInviteAnswer, TeamInviteAnswered, TeamRoundFull, TeamSent } from './TeamAnswer';
import { expectBarFollowsTheRule } from '../../test/fixedBar';

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());
jest.mock('../../session', () => ({
  useSession: () => ({ userId: 'me', email: 'martin@example.com' }),
}));
jest.mock('../../data/profile', () => ({
  fetchOwnProfile: jest.fn(async () => ({ name: 'Martin Berg' })),
}));
jest.mock('../../data/roundInvite', () => ({
  acceptTeamInvite: jest.fn(async () => mockAnswer),
  declineTeamInvite: jest.fn(async () => mockAnswer),
}));

let mockAnswer: TeamSignupResult;
const { acceptTeamInvite, declineTeamInvite } = jest.requireMock('../../data/roundInvite') as {
  acceptTeamInvite: jest.Mock;
  declineTeamInvite: jest.Mock;
};

const ROUND = {
  name: 'Onsdagsgolfen',
  modeLabel: 'Texas scramble',
  courseName: 'Byneset',
  teeName: null,
  teeOffAt: '2026-11-19T17:30:00.000Z',
  entryFeeKr: 0,
};

const INVITED: AppTeamSignupInvited = {
  kind: 'invited',
  requestId: 'req-1',
  captainName: 'Kari Nord',
  teamName: 'Birdie-jegerne',
  joinEffect: 'instant',
  members: [
    { name: 'Kari Nord', isCaptain: true, isYou: false, status: 'approved' },
    { name: 'Ola Kompis', isCaptain: false, isYou: false, status: 'approved' },
    { name: 'Martin Berg', isCaptain: false, isYou: true, status: 'pending' },
    { name: 'Per Hansen', isCaptain: false, isYou: false, status: 'pending' },
  ],
};

const onDone = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockAnswer = { ok: true, status: 'team_accepted' };
});

describe('svaret på invitasjonen', () => {
  it('lagnavnet, runden, oppstillingen med kapteinen og deg, og hva et ja gjør', async () => {
    await render(<TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={INVITED} onDone={onDone} />);
    expect(screen.getByTestId('team-invite-title')).toHaveTextContent('Birdie-jegerne');
    expect(screen.getByTestId('team-invite-place')).toHaveTextContent('Onsdagsgolfen · tor 19. nov kl. 17:30');
    expect(screen.getByTestId('team-invite-member-0')).toHaveTextContent(`KN${TEAM_SIGNUP_TEXT.captainBadge}Kari`);
    expect(await screen.findByTestId('team-invite-self')).toHaveTextContent(`?${TEAM_SIGNUP_TEXT.you}`);
    expect(screen.getByTestId('team-invite-member-3')).toHaveTextContent('PHPer');
    expect(screen.getByTestId('team-invite-ask')).toHaveTextContent('Kari vil ha deg med på laget');
    expect(screen.getByTestId('team-invite-effect')).toHaveTextContent(inviteBody('instant'));
  });

  it('ved godkjenning sier teksten at arrangøren bestemmer', async () => {
    await render(
      <TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={{ ...INVITED, joinEffect: 'approval' }} onDone={onDone} />,
    );
    expect(screen.getByTestId('team-invite-effect')).toHaveTextContent(inviteBody('approval'));
  });

  it.each([
    ['team-invite-accept', acceptTeamInvite],
    ['team-invite-decline', declineTeamInvite],
  ])('%s sender din forespørsel, og skjermen spør på nytt', async (testID, call) => {
    await render(<TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={INVITED} onDone={onDone} />);
    await fireEvent.press(screen.getByTestId(testID));
    expect(call).toHaveBeenCalledWith('k3x9pq', 'req-1');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(testID === 'team-invite-accept' ? 'accepted' : 'declined');
  });

  it.each([
    ['closed', ROUND_INVITE_TEXT.closed],
    ['cup', ROUND_INVITE_TEXT.closedCup],
    ['started', ROUND_INVITE_TEXT.locked],
  ] as const)('#3192: kan ingen svare lenger (%s), står det hvorfor, og knappene er borte', async (closed, text) => {
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const show = (invited: AppTeamSignupInvited) => <TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={invited} onDone={onDone} />;
    // Skjermen spør på nytt etter trykket, og svaret kommer inn i den samme skjermen.
    const { rerender } = await render(show(INVITED));
    expect(spoken).not.toHaveBeenCalled();
    await rerender(show({ ...INVITED, closed }));
    expect(screen.getByTestId('team-invite-effect')).toHaveTextContent(text);
    expect(screen.queryByTestId('team-invite-accept')).toBeNull();
    expect(screen.queryByTestId('team-invite-decline')).toBeNull();
    expect(spoken.mock.calls).toEqual([[text]]);
    spoken.mockRestore();
  });

  it('uten nett står feilen, og knappen du trykket sier «Prøv igjen»', async () => {
    mockAnswer = { ok: false, reason: 'offline' };
    await render(<TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={INVITED} onDone={onDone} />);
    await fireEvent.press(screen.getByTestId('team-invite-accept'));
    expect(screen.getByTestId('team-invite-error')).toBeTruthy();
    expect(screen.getByTestId('team-invite-accept')).toHaveTextContent(ROUND_INVITE_TEXT.retry);
    expect(screen.getByTestId('team-invite-decline')).toHaveTextContent(TEAM_SIGNUP_TEXT.noThanks);
    expect(onDone).not.toHaveBeenCalled();
  });

  it.each([
    ['team-invite-accept', 'not_found', 'decided'],
    ['team-invite-decline', 'not_found', 'decided'],
    ['team-invite-accept', 'game_full', 'changed'],
    ['team-invite-decline', 'signup_closed', 'changed'],
  ] as const)('#3192: %s med svaret %s er «%s» for skjermen', async (testID, reason, outcome) => {
    mockAnswer = { ok: false, reason };
    await render(<TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={INVITED} onDone={onDone} />);
    await fireEvent.press(screen.getByTestId(testID));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(outcome);
  });
});

describe('#3192: invitasjonen er besvart', () => {
  it.each([
    ['decided', 'Invitasjonen er alt avgjort.'],
    ['declined', 'Du takket nei.'],
  ] as const)('%s: «%s», med veien til laget og til påmeldingen', async (outcome, text) => {
    const onSeeTeam = jest.fn();
    const onToSignup = jest.fn();
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await render(
      <TeamInviteAnswered round={ROUND} answered={{ outcome, teamName: 'Birdie-jegerne' }} onSeeTeam={onSeeTeam} onToSignup={onToSignup} />,
    );
    expect(screen.getByTestId('team-answered-title')).toHaveTextContent('Birdie-jegerne');
    expect(screen.getByTestId('team-answered-text')).toHaveTextContent(text);
    // iPhone har ingen live-region, så beskjeden leses opp én gang når den kommer.
    expect(spoken.mock.calls).toEqual([[text]]);
    spoken.mockRestore();
    await fireEvent.press(screen.getByTestId('team-answered-see-team'));
    expect(onSeeTeam).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('team-answered-to-signup'));
    expect(onToSignup).toHaveBeenCalledTimes(1);
  });

  it('den første setningen er nettsidens', () => {
    expect(no.signup.errors.teamDashNotPending.startsWith(TEAM_SIGNUP_TEXT.inviteDecided)).toBe(true);
  });
});

describe('sendt til arrangøren', () => {
  it('svaret per venn, og «Se laget» åpner lagsiden', async () => {
    const onSeeTeam = jest.fn();
    await render(
      <TeamSent
        onSeeTeam={onSeeTeam}
        round={ROUND}
        sent={{
          teamName: 'Birdie-jegerne',
          rows: [
            { userId: 'ola', name: 'Ola Kompis', result: { ok: true, userId: 'ola', name: 'Ola Kompis' } },
            {
              userId: 'per',
              name: 'Per Hansen',
              result: { ok: false, userId: 'per', name: 'Per Hansen', reason: 'alreadyRegistered' },
            },
          ],
        }}
      />,
    );
    expect(screen.getByTestId('team-sent-name')).toHaveTextContent('Birdie-jegerne');
    expect(screen.getByTestId('team-sent-title')).toHaveTextContent(TEAM_SIGNUP_TEXT.sentTitle);
    expect(screen.getByTestId('team-sent-row-ola')).toHaveTextContent(`OKOla Kompis${TEAM_SIGNUP_TEXT.willBeNotified}`);
    expect(screen.getByTestId('team-sent-row-per-failed')).toHaveTextContent(TEAM_SIGNUP_TEXT.slotAlreadyRegistered);
    await fireEvent.press(screen.getByTestId('team-sent-see-team'));
    expect(onSeeTeam).toHaveBeenCalledTimes(1);
  });
});

describe('runden er full', () => {
  it('runden, plassene og setningen, uten knapp', async () => {
    await render(<TeamRoundFull view={{ round: ROUND, seats: { kind: 'capped', cap: 12, held: 12 } }} />);
    expect(screen.getByTestId('team-full-title')).toHaveTextContent('Onsdagsgolfen');
    expect(screen.getByTestId('team-full-place')).toHaveTextContent('Tor 19. nov kl. 17:30 · 12 av 12 plasser · fullt');
    expect(screen.getByTestId('team-full-body')).toHaveTextContent(TEAM_SIGNUP_TEXT.full);
  });
});

it('svarknappene står fast bare når det er plass (#3044)', async () => {
  await render(<TeamInviteAnswer shortId="k3x9pq" round={ROUND} invited={INVITED} onDone={jest.fn()} />);
  await expectBarFollowsTheRule({ area: 'team-invite', scroll: 'team-invite-scroll', bar: 'team-dock' });
});

it('knappene under et besvart svar står fast bare når det er plass (#3044)', async () => {
  await render(
    <TeamInviteAnswered round={ROUND} answered={{ outcome: 'decided', teamName: null }} onSeeTeam={jest.fn()} onToSignup={jest.fn()} />,
  );
  await expectBarFollowsTheRule({ area: 'team-answered', scroll: 'team-answered-scroll', bar: 'team-dock' });
});

it('«Se laget» står fast bare når det er plass (#3044)', async () => {
  await render(<TeamSent onSeeTeam={jest.fn()} round={ROUND} sent={{ teamName: 'Birdie-jegerne', rows: [] }} />);
  await expectBarFollowsTheRule({ area: 'team-sent', scroll: 'team-sent-scroll', bar: 'team-dock' });
});
