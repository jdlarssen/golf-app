// native/app/src/lib/readyCopy.test.ts
// #3097 PR 2: paritets-porten mellom ordene på appens «Klar?» og nettets
// `messages/no.json`. Likheten kreves tegn for tegn, som i `guestCopy.test.ts`.
// Plassholderne fylles inn som nettets ICU-maler, så malene sammenlignes også.
import source from '../../../../messages/no.json';
import {
  cardWhenText,
  checklistTeeOffText,
  deadlineProblemText,
  invitationWhen,
  playersSummaryText,
  READY_TEXT,
  SEATS_TEXT,
  settingsValueText,
  SETTINGS_TEXT,
  SHEET_FIELDS,
  teeName,
} from './readyCopy';

const ready = source.wizard.ready;
const basics = source.wizard.sections.basics;
const advanced = source.wizard.sections.advanced;
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
/** Nettets `{n, plural, one {…} other {…}}` med `#` for tallet. */
const plural = (template: string, count: number) => {
  const match = /one \{([^}]*)\} other \{([^}]*)\}/.exec(template)!;
  return (count === 1 ? match[1]! : match[2]!).replace('#', String(count));
};

describe('paritet med messages/no.json', () => {
  it('overskrift, kort og knapp', () => {
    expect(READY_TEXT.title).toBe(source.wizard.stepTitle['5']);
    expect(READY_TEXT.subtitle).toBe(source.wizard.stepSubText.step5);
    expect(READY_TEXT.gameNameLabel).toBe(ready.gameNameLabel);
    expect(READY_TEXT.gameNamePlaceholder).toBe(ready.gameNamePlaceholder);
    expect(READY_TEXT.nameHint).toBe(ready.nameHint);
    expect(READY_TEXT.cardKicker).toBe(ready.card.kicker);
    expect(READY_TEXT.publishButton).toBe(ready.publishButton);
    expect(READY_TEXT.publishPending).toBe(ready.publishPending);
    expect(READY_TEXT.missingPrefix('bane')).toBe(fill(ready.missingPrefix, { items: 'bane' }));
    expect(READY_TEXT.teeOffPast).toBe(basics.teeOffPastError);
    expect(teeName('Gul')).toBe(fill(ready.card.tee, { name: 'Gul' }));
  });

  it('sjekklista', () => {
    expect(READY_TEXT.courseLabel).toBe(ready.courseLabel);
    expect(READY_TEXT.formatLabel).toBe(ready.formatLabel);
    expect(READY_TEXT.teeOffLabel).toBe(ready.teeOffLabel);
    expect(READY_TEXT.playersLabel).toBe(ready.playersLabel);
    expect(READY_TEXT.teeOffNow).toBe(ready.teeOffNow);
    expect(READY_TEXT.edit).toBe(ready.checklist.edit);
    expect(READY_TEXT.statusOk).toBe(ready.checklist.statusOk);
    expect(READY_TEXT.statusWarn).toBe(ready.checklist.statusWarn);
    expect(READY_TEXT.statusBlock).toBe(ready.checklist.statusBlock);
    expect(READY_TEXT.source).toEqual(ready.checklist.source);
    expect(READY_TEXT.teamSize2).toBe(ready.teamSize2);
    expect(READY_TEXT.teamSize3).toBe(ready.teamSize3);
    expect(READY_TEXT.teamSize4).toBe(ready.teamSize4);
    expect(READY_TEXT.playersWarn(2, 4)).toBe(fill(ready.checklist.playersWarn, { selected: 2, expected: 4 }));
    for (const n of [1, 3]) {
      expect(READY_TEXT.pendingProfiles(n)).toBe(plural(ready.checklist.pendingProfiles, n));
    }
  });

  it('datoene følger nettets maler', () => {
    const when = { weekday: 'lørdag', date: '3. okt', time: '09:00' };
    expect(cardWhenText(when)).toBe(fill(ready.card.when, { ...when, weekday: 'Lørdag' }));
    expect(checklistTeeOffText(when)).toBe(fill(ready.checklist.teeOff, when));
  });

  it('INNSTILLINGER og verdiene', () => {
    const s = ready.settings;
    expect(SETTINGS_TEXT.kicker).toBe(s.kicker);
    expect(SETTINGS_TEXT.rows).toEqual(s.rows);
    expect(SETTINGS_TEXT.done).toBe(s.done);
    expect(SETTINGS_TEXT.close).toBe(s.close);
    const v = s.values;
    expect(SETTINGS_TEXT.handicapNet(85)).toBe(fill(v.handicapNet, { pct: 85 }));
    expect(SETTINGS_TEXT.handicapGross).toBe(v.handicapGross);
    expect(SETTINGS_TEXT.handicapTeamAverage(40)).toBe(fill(v.handicapTeamAverage, { pct: 40 }));
    expect(SETTINGS_TEXT.handicapTeamNgf).toBe(v.handicapTeamNgf);
    expect(SETTINGS_TEXT.feeNone).toBe(v.feeNone);
    expect(SETTINGS_TEXT.feeAmount(200)).toBe(fill(v.feeAmount, { kr: 200 }));
    expect(SETTINGS_TEXT.visibilityLive).toBe(v.visibilityLive);
    expect(SETTINGS_TEXT.visibilityReveal).toBe(v.visibilityReveal);
    expect(SETTINGS_TEXT.peerApproval).toBe(v.peerApproval);
    expect(SETTINGS_TEXT.sideOff).toBe(v.sideOff);
    expect(SETTINGS_TEXT.sideOn).toBe(v.sideOn);
    for (const n of [1, 2]) expect(SETTINGS_TEXT.prizes(n)).toBe(plural(v.prizes, n));
  });

  it('feltene i arkene er nettets', () => {
    expect(SHEET_FIELDS.peerApprovalTitle).toBe(advanced.peerApprovalTitle);
    expect(SHEET_FIELDS.peerApprovalDesc).toBe(advanced.peerApprovalDesc);
    expect(SHEET_FIELDS.visibilityLegend).toBe(basics.visibilityLegend);
    expect(SHEET_FIELDS.visibilityLiveTitle).toBe(basics.visibilityLiveTitle);
    expect(SHEET_FIELDS.visibilityLiveDesc).toBe(basics.visibilityLiveDesc);
    expect(SHEET_FIELDS.visibilityRevealTitle).toBe(basics.visibilityRevealTitle);
    expect(SHEET_FIELDS.visibilityRevealDesc).toBe(basics.visibilityRevealDesc);
    expect(SHEET_FIELDS.sideTournamentLegend).toBe(basics.sideTournamentLegend);
    expect(SHEET_FIELDS.sideTournamentTitle).toBe(basics.sideTournamentTitle);
    expect(SHEET_FIELDS.sideTournamentDesc).toBe(basics.sideTournamentDesc);
    expect(SHEET_FIELDS.sideLdLegend).toBe(basics.sideLdLegend);
    expect(SHEET_FIELDS.sideCtpLegend).toBe(basics.sideCtpLegend);
    expect(SHEET_FIELDS.sideNeedsContest).toBe(basics.sideNeedsContest);
  });

  it('«Plasser og frist»', () => {
    const { seatsFlights, seatsFormatMax, ...plain } = ready.seatsAndDeadline;
    const { seatsFlights: appFlights, seatsFormatMax: appFormatMax, ...appPlain } = SEATS_TEXT;
    expect(appPlain).toEqual(plain);
    for (const n of [1, 3]) expect(appFlights(n)).toBe(plural(seatsFlights, n));
    expect(appFormatMax(4)).toBe(fill(seatsFormatMax, { max: 4 }));
  });

  it('Spillere-radens verdier', () => {
    expect(playersSummaryText({ key: 'playersSolo', values: { count: 1 } })).toBe(fill(ready.playersSolo, { count: 1 }));
    expect(playersSummaryText({ key: 'playersPlural', values: { count: 4 } })).toBe(fill(ready.playersPlural, { count: 4 }));
    expect(playersSummaryText({ key: 'players1v1', values: {} })).toBe(ready.players1v1);
    expect(playersSummaryText({ key: 'playersUnassignedMatchplay', values: {} })).toBe(ready.playersUnassignedMatchplay);
    expect(playersSummaryText({ key: 'teamsBestBall', values: { teams: 2 } })).toBe(fill(ready.teamsBestBall, { teams: 2 }));
    expect(playersSummaryText({ key: 'teamsScramble', values: { teams: 2, size: 4 } })).toBe(
      fill(ready.teamsScramble, { teams: 2, size: 4 }),
    );
    expect(playersSummaryText({ key: 'playersUnassigned', values: { count: 3 } })).toBe('3 spillere (ikke fordelt)');
    expect(
      playersSummaryText({ key: 'teamsScrambleUneven', values: { full: 1, size: 4, short: 2, shortSize: 3 } }),
    ).toBe('ett lag à 4 og 2 à 3 spillere');
  });
});

describe('verdiene', () => {
  // #3199: the row says why before the tap, as the web's `SeatsAndDeadlineCard`.
  it('deadlineProblemText: after the tee-off, or a time that has passed', () => {
    const now = new Date('2026-08-01T12:00:00.000Z');
    const teeOff = '2026-08-02T08:00:00.000Z';
    expect(deadlineProblemText(null, teeOff, now)).toBeNull();
    expect(deadlineProblemText('2026-08-01T18:00:00.000Z', teeOff, now)).toBeNull();
    expect(deadlineProblemText('2026-08-02T09:00:00.000Z', teeOff, now)).toBe('må være før tee-off');
    expect(deadlineProblemText('2026-08-01T11:00:00.000Z', teeOff, now)).toBe('må være fram i tid');
    expect(deadlineProblemText('2026-08-01T11:00:00.000Z', null, now)).toBe('må være fram i tid');
  });

  it('settingsValueText setter sammen «Under runden» og sideturneringen', () => {
    expect(
      settingsValueText({
        key: 'duringRound',
        visible: true,
        value: { visibility: 'reveal', peerApproval: true },
      }),
    ).toBe('Avslør på slutten · Godkjenning fra flighten');
    expect(
      settingsValueText({ key: 'sideAndPrizes', visible: true, value: { sideEnabled: false, prizeCount: 0 } }),
    ).toBe('Av');
  });

  it('invitationWhen bruker telefonens lokaltid og tåler tomt og ugyldig', () => {
    const d = new Date(2026, 9, 3, 9, 5);
    expect(invitationWhen(d.toISOString())).toEqual({ weekday: 'lørdag', date: '3. okt', time: '09:05' });
    expect(invitationWhen(null)).toBeNull();
    expect(invitationWhen('ikke en dato')).toBeNull();
  });
});
