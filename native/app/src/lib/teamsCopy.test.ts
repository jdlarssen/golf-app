// native/app/src/lib/teamsCopy.test.ts
// #3097 PR 5: paritets-porten mellom ordene på appens spillersteg og lagskjerm
// og nettets `messages/no.json`, tegn for tegn, som `readyCopy.test.ts`.
import source from '../../../../messages/no.json';
import {
  CATEGORY_TEXT,
  FOOTER_TEXT,
  oneDecimalNb,
  PLAYERS_TEXT,
  TEAMS_TEXT,
} from './teamsCopy';

const players = source.wizard.sections.players;
const teams = source.wizard.sections.teams;
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
/** Nettets `{n, plural, one {…} other {…}}` med `#` for tallet. */
const plural = (template: string, count: number) => {
  const match = /one \{([^}]*)\} other \{([^}]*)\}/.exec(template)!;
  return (count === 1 ? match[1]! : match[2]!).replace('#', String(count));
};
/** `t.rich` sin `<b>…</b>` som vanlig tekst. */
const plain = (template: string, values: Record<string, string>) =>
  fill(template.replace(/<\/?b>/g, ''), values);

describe('paritet med messages/no.json', () => {
  it('spillersteget og brettet', () => {
    expect(PLAYERS_TEXT.title).toBe(source.wizard.stepTitle['4']);
    expect(PLAYERS_TEXT.kickerFriends).toBe(players.grid.kickerFriends);
    expect(PLAYERS_TEXT.kickerClub).toBe(players.grid.kickerClub);
    expect(PLAYERS_TEXT.searchPlaceholder).toBe(players.grid.searchPlaceholder);
    expect(PLAYERS_TEXT.hcp('12,4')).toBe(fill(players.grid.hcp, { hcp: '12,4' }));
    expect(PLAYERS_TEXT.showAll(23)).toBe(fill(players.grid.showAll, { count: 23 }));
    expect(PLAYERS_TEXT.pendingName).toBe(players.grid.pendingName);
    expect(PLAYERS_TEXT.waitingChip).toBe(players.waitingChip);
    expect(PLAYERS_TEXT.noSearchResults).toBe(players.noSearchResults);
    expect(PLAYERS_TEXT.counterSingular(1)).toBe(fill(players.counterSingular, { count: 1 }));
    expect(PLAYERS_TEXT.counterPlural(3)).toBe(fill(players.counterPlural, { count: 3 }));
    expect(PLAYERS_TEXT.counterMatchplay(2)).toBe(fill(players.counterMatchplay, { count: 2 }));
    expect(PLAYERS_TEXT.trayCount(3, 4)).toBe(fill(players.tray.count, { selected: 3, target: 4 }));
    for (const n of [1, 2, 5]) {
      expect(PLAYERS_TEXT.trayMissing(n)).toBe(plural(players.tray.missing, n));
      expect(PLAYERS_TEXT.trayOver(n)).toBe(plural(players.tray.over, n));
    }
    expect(PLAYERS_TEXT.trayMore(3)).toBe(fill(players.tray.more, { count: 3 }));
    expect(FOOTER_TEXT).toEqual(source.wizard.footer);
  });

  it('lagskjermen', () => {
    expect(TEAMS_TEXT.sidesHeading).toBe(teams.sidesHeading);
    expect(TEAMS_TEXT.sidesDescription).toBe(teams.sidesDescription);
    expect(TEAMS_TEXT.sideTeamLabel(2)).toBe(fill(teams.sideTeamLabel, { team: 2 }));
    expect(TEAMS_TEXT.teamsHeading).toBe(teams.teamsHeading);
    expect(TEAMS_TEXT.teamsDescTeamMatchplay).toBe(teams.teamsDescTeamMatchplay);
    const desc: [string, number][] = [
      [teams.teamsDescParStableford, 2],
      [teams.teamsDescTexas2, 2],
      [teams.teamsDescTexas3, 3],
      [teams.teamsDescTexas4, 4],
      [teams.teamsDescShamble3, 3],
      [teams.teamsDescShamble4, 4],
      [teams.teamsDescBestBall, 2],
      [teams.teamsDescPatsome, 2],
    ];
    for (const [template, size] of desc) {
      expect(TEAMS_TEXT.teamsDesc(13, size)).toBe(fill(template, { maxTeams: 13 }));
    }
    expect(TEAMS_TEXT.drawRandomButton).toBe(teams.drawRandomButton);
    expect(TEAMS_TEXT.clearTeamsButton).toBe(teams.clearTeamsButton);
    expect(TEAMS_TEXT.balanceButton).toBe(teams.balanceButton);
    expect(TEAMS_TEXT.teamHcpSum).toBe(teams.teamHcpSum);
    expect(TEAMS_TEXT.teamHcpAverage).toBe(teams.teamHcpAverage);
    expect(TEAMS_TEXT.balanceExplain).toBe(teams.balanceExplain);
    expect(TEAMS_TEXT.balanceExplainSides).toBe(teams.balanceExplainSides);
    expect(TEAMS_TEXT.balanceSpreadSum('1,5')).toBe(fill(teams.balanceSpreadSum, { spread: '1,5' }));
    expect(TEAMS_TEXT.balanceSpreadAverage('1,5')).toBe(fill(teams.balanceSpreadAverage, { spread: '1,5' }));
    expect(TEAMS_TEXT.balanceSpreadSides('1,5')).toBe(fill(teams.balanceSpreadSides, { spread: '1,5' }));
    for (const n of [1, 2]) expect(TEAMS_TEXT.balanceUncounted(n)).toBe(plural(teams.balanceUncounted, n));
    const name = { name: 'Kari' };
    expect(`${TEAMS_TEXT.selectedLead('Kari')} ${TEAMS_TEXT.selectedTeam('Kari')}`).toBe(plain(teams.selectedStrip, name));
    expect(`${TEAMS_TEXT.selectedLead('Kari')} ${TEAMS_TEXT.selectedSide('Kari')}`).toBe(plain(teams.selectedStripSide, name));
    expect(`${TEAMS_TEXT.selectedLead('Kari')} ${TEAMS_TEXT.selectedSwap('Kari')}`).toBe(plain(teams.selectedStripSwap, name));
    expect(TEAMS_TEXT.cancel).toBe(teams.cancel);
    expect(TEAMS_TEXT.moveHere).toBe(teams.moveHere);
    expect(TEAMS_TEXT.moveHereLabel('Kari', 2)).toBe(fill(teams.moveHereLabel, { name: 'Kari', team: 2 }));
    expect(TEAMS_TEXT.moveHereSideLabel('Kari', 2)).toBe(fill(teams.moveHereSideLabel, { name: 'Kari', team: 2 }));
    expect(TEAMS_TEXT.swapLabel('Kari', 'Ola')).toBe(fill(teams.swapLabel, { name: 'Kari', other: 'Ola' }));
    expect(TEAMS_TEXT.unassignedHeading).toBe(teams.unassignedHeading);
    expect(TEAMS_TEXT.unassignedSidesHeading).toBe(teams.unassignedSidesHeading);
    expect(TEAMS_TEXT.teamLabel(3)).toBe(fill(teams.teamLabel, { team: 3 }));
    expect(TEAMS_TEXT.flightsHeading).toBe(teams.flightsHeading);
    expect(TEAMS_TEXT.flightsDescription).toBe(teams.flightsDescription);
    expect(TEAMS_TEXT.flightLabel(2)).toBe(fill(teams.flightLabel, { flight: 2 }));
    expect(TEAMS_TEXT.teamBadge(2)).toBe(fill(teams.teamBadge, { team: 2 }));
    expect(TEAMS_TEXT.teePerPlayerHeading).toBe(teams.teePerPlayerHeading);
    expect(TEAMS_TEXT.teeGroupAriaLabel('Kari')).toBe(fill(teams.teeGroupAriaLabel, { name: 'Kari' }));
    expect(TEAMS_TEXT.categoryNotRated).toBe(teams.categoryNotRated);
  });

  it('starttidene og «Tid mellom flightene»', () => {
    expect(TEAMS_TEXT.startTimesHeading).toBe(teams.startTimesHeading);
    expect(TEAMS_TEXT.startTimesFirstOut('09:00')).toBe(fill(teams.startTimesFirstOut, { time: '09:00' }));
    expect(TEAMS_TEXT.startTimesAllOut('09:00')).toBe(fill(teams.startTimesAllOut, { time: '09:00' }));
    expect(TEAMS_TEXT.startTimesFirst).toBe(teams.startTimesFirst);
    expect(TEAMS_TEXT.startTimesOffset(10)).toBe(fill(teams.startTimesOffset, { minutes: 10 }));
    expect(TEAMS_TEXT.startGroupTeams([3])).toBe('Lag 3');
    expect(TEAMS_TEXT.startGroupTeams([1, 2])).toBe('Lag 1 og 2');
    expect(teams.startGroupTeams).toBe('Lag {teams}');
    expect(TEAMS_TEXT.teeIntervalHeading).toBe(teams.teeIntervalHeading);
    expect(TEAMS_TEXT.teeIntervalChoice(8)).toBe(fill(teams.teeIntervalChoice, { minutes: 8 }));
    expect(TEAMS_TEXT.startTimesNote).toBe(teams.startTimesNote);
    expect(TEAMS_TEXT.startTimesNoteFlight('09:10', 2)).toBe(
      fill(teams.startTimesNoteFlight, { time: '09:10', flight: 2 }),
    );
    expect(TEAMS_TEXT.startTimesNoteTeam('09:10', 3)).toBe(fill(teams.startTimesNoteTeam, { time: '09:10', team: 3 }));
  });

  it('kategoriene i arket', () => {
    const form = source.game.players.guestForm;
    expect(CATEGORY_TEXT.sheetTitle).toBe(form.teeLabel);
    expect(CATEGORY_TEXT.labels).toEqual({ M: form.teeMens, D: form.teeLadies, J: form.teeJuniors });
  });
});

describe('app-egne former', () => {
  it('tall på bokmål uten Intl', () => {
    expect(oneDecimalNb(1.5)).toBe('1,5');
    expect(CATEGORY_TEXT.rating(70.1, 125)).toBe('CR 70,1 · Slope 125');
    expect(CATEGORY_TEXT.courseHandicap(16)).toBe('Banehandicap blir 16');
  });
});
