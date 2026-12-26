/**
 * Why an invitation gave no place on the list (#2212, #3174): the round had
 * started, or it belongs to a cup. Only the flag travels in the URL
 * (`invite_notice`, set by `afterLogin`), never a game name, so nobody can craft
 * a link that renders arbitrary text. The keys are under `onboarding`.
 */
export function inviteNoticeKey(flag: string | undefined): 'inviteNoticeGameStarted' | 'inviteNoticeCupRound' | null {
  if (flag === 'game_started') return 'inviteNoticeGameStarted';
  return flag === 'cup_round' ? 'inviteNoticeCupRound' : null;
}
