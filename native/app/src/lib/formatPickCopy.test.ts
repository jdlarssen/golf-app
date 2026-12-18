// native/app/src/lib/formatPickCopy.test.ts
// #3097 PR 3 (Type A): paritets-porten mellom rammen og steg 2 i appens «Nytt
// spill» og nettets `messages/no.json`. Likheten kreves tegn for tegn. Malene
// med tall fylles ut her slik next-intl gjør (`{x}`, og `plural` med `one`,
// `other` og `#`), så både malen og funksjonen er låst.
import source from '../../../../messages/no.json';
import { formatLineupText, type FormatLineup } from '../../../../lib/wizard/formatLineup';
import { APP_SUPPORTED_MODES } from './appFormats';
import {
  FORMAT_CARD_TEXT,
  FORMAT_GRID_TEXT,
  HELPER_TEXT,
  HELPER_WHY,
  lineupTranslator,
  metaLineText,
  PLAY_STYLE_TEXT,
  PLAYER_COUNT_TEXT,
  WIZARD_TEXT,
  wizardKicker,
} from './formatPickCopy';

const wizard = source.wizard;
const grid = wizard.formatGrid;
const helper = source.formatGuide.helper;

/** Innholdet mellom klammen på `open` og den som lukker den. */
function inside(text: string, open: number): { body: string; end: number } {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) return { body: text.slice(open + 1, i), end: i };
  }
  throw new Error(`ulukket klamme i ${text}`);
}

/** Nettets ICU-mal fylt ut: `{x}` og `{x, plural, one {…} other {…}}` med `#`. */
function icu(template: string, values: Record<string, string | number>): string {
  let out = '';
  for (let i = 0; i < template.length; i++) {
    if (template[i] !== '{') {
      out += template[i];
      continue;
    }
    const { body, end } = inside(template, i);
    i = end;
    const plural = /^(\w+), plural, /.exec(body);
    if (!plural) {
      out += String(values[body.trim()]);
      continue;
    }
    const count = Number(values[plural[1]!]);
    const rest = body.slice(plural[0].length);
    const branches: Record<string, string> = {};
    for (let j = 0; j < rest.length; j++) {
      const key = /^(\w+) \{/.exec(rest.slice(j));
      if (!key) continue;
      const branch = inside(rest, j + key[1]!.length + 1);
      branches[key[1]!] = branch.body;
      j = branch.end;
    }
    const chosen = count === 1 && branches.one !== undefined ? branches.one : branches.other!;
    out += icu(chosen.replace(/#/g, String(count)), values);
  }
  return out;
}

describe('paritet med messages/no.json', () => {
  it('rammen', () => {
    expect(WIZARD_TEXT.entry).toBe(wizard.createDoor.kicker);
    expect(WIZARD_TEXT.back).toBe(wizard.back);
    expect(WIZARD_TEXT.next).toBe(wizard.footer.next);
    expect(WIZARD_TEXT.noFormat).toBe(wizard.disabledHint.step2NoFormat);
    expect(WIZARD_TEXT.formatTitle).toBe(wizard.stepTitle['2']);
    for (const step of [1, 3, 5]) {
      expect(wizardKicker(step, 5)).toBe(
        `${wizard.createDoor.kicker} · ${icu(wizard.stepCounter, { step, total: 5 })}`,
      );
    }
  });

  it('telleren', () => {
    const count = wizard.playerCount;
    expect(PLAYER_COUNT_TEXT.legend).toBe(count.legend);
    expect(PLAYER_COUNT_TEXT.prefix).toBe(count.prefix);
    expect(PLAYER_COUNT_TEXT.lessAriaLabel).toBe(count.lessAriaLabel);
    expect(PLAYER_COUNT_TEXT.moreAriaLabel).toBe(count.moreAriaLabel);
    for (const n of [1, 4]) {
      expect(PLAYER_COUNT_TEXT.suffix(n)).toBe(icu(count.suffix, { count: n }));
      expect(PLAYER_COUNT_TEXT.countAriaLabel(n)).toBe(icu(count.countAriaLabel, { count: n }));
    }
  });

  it('formatlista', () => {
    expect(FORMAT_GRID_TEXT.legend).toBe(grid.legend);
    expect(FORMAT_GRID_TEXT.groupPrimary).toBe(grid.groupPrimary);
    expect(FORMAT_GRID_TEXT.groupSecondary).toBe(grid.groupSecondary);
    expect(FORMAT_GRID_TEXT.emptyState).toBe(grid.emptyState);
    expect(FORMAT_GRID_TEXT.others).toBe(grid.others);
    expect(FORMAT_GRID_TEXT.rules).toBe(grid.rules);
    expect(FORMAT_GRID_TEXT.chosen).toBe(grid.chosen);
    expect(FORMAT_GRID_TEXT.change).toBe(grid.change);
    expect(FORMAT_GRID_TEXT.questionsKicker).toBe(grid.questions.kicker);
    expect(FORMAT_GRID_TEXT.versus).toBe(grid.lineup.versus);
    expect(FORMAT_GRID_TEXT.rulesAriaLabel('Wolf')).toBe(icu(grid.rulesAriaLabel, { name: 'Wolf' }));
    expect(FORMAT_GRID_TEXT.changeAriaLabel('Wolf')).toBe(icu(grid.changeAriaLabel, { name: 'Wolf' }));
    expect(FORMAT_GRID_TEXT.seeAll(12)).toBe(icu(grid.seeAll, { count: 12 }));
    for (const n of [1, 7]) {
      expect(FORMAT_GRID_TEXT.recommendedFor(n)).toBe(icu(grid.recommendedFor, { count: n }));
      expect(FORMAT_GRID_TEXT.noTeamFormat(n)).toBe(icu(grid.questions.noTeamFormat, { count: n }));
      expect(FORMAT_GRID_TEXT.noStakesFormat(n)).toBe(icu(grid.questions.noStakesFormat, { count: n }));
      expect(FORMAT_GRID_TEXT.notWithCount('Best ball', n)).toBe(
        icu(grid.questions.notWithCount, { name: 'Best ball', count: n }),
      );
    }
  });

  it.each<[string, FormatLineup]>([
    ['sides', { kind: 'sides', perSide: 2 }],
    ['teams, ett', { kind: 'teams', teams: 1, size: 2 }],
    ['teams, flere', { kind: 'teams', teams: 3, size: 4 }],
    ['unevenTeams, ett og ett', { kind: 'unevenTeams', full: 1, size: 4, short: 1 }],
    ['unevenTeams, flere', { kind: 'unevenTeams', full: 2, size: 4, short: 2 }],
    ['teamSizes, to', { kind: 'teamSizes', sizes: [2, 4] }],
    ['teamSizes, spenn', { kind: 'teamSizes', sizes: [2, 3, 4] }],
    ['wolf', { kind: 'wolf', opponents: 3 }],
    ['pot', { kind: 'pot', players: 1 }],
    ['solo', { kind: 'solo', players: 6 }],
  ])('oppstillingen %s', (_, lineup) => {
    const web = formatLineupText((key, values) => icu(grid.lineup[key], values), lineup);
    expect(formatLineupText(lineupTranslator, lineup)).toBe(web);
  });

  it('spillestilen og metalinja', () => {
    expect(PLAY_STYLE_TEXT).toEqual(source.modes.playStyle);
    expect(metaLineText('team', '2 mot 2')).toBe('Lag · 2 mot 2');
    expect(metaLineText('unknown', '2 mot 2')).toBe('2 mot 2');
  });

  it.each([...APP_SUPPORTED_MODES])('kortet for %s', (slug) => {
    expect(FORMAT_CARD_TEXT[slug]).toEqual(
      (wizard.formatCards as Record<string, { line: string; pitch: string; choose: string }>)[slug],
    );
  });

  it('de to spørsmålene', () => {
    expect(HELPER_TEXT.levelLegend).toBe(helper.levelLegend);
    expect(HELPER_TEXT.goalLegend).toBe(helper.goalLegend);
    expect(HELPER_TEXT.resultKicker).toBe(helper.resultKicker);
    expect(HELPER_TEXT.levels).toEqual({ even: helper.levelEven, uneven: helper.levelUneven });
    expect(HELPER_TEXT.goals).toEqual({
      compete: helper.goalCompete,
      team: helper.goalTeam,
      stakes: helper.goalStakes,
    });
  });

  it('hvorfor-setningen for hvert format appen har og nettet forklarer', () => {
    const why = helper.why as Record<string, string>;
    const webSlugs = APP_SUPPORTED_MODES.filter((slug) => why[slug] !== undefined);
    expect(Object.keys(HELPER_WHY).sort()).toEqual([...webSlugs].sort());
    for (const slug of webSlugs) expect(HELPER_WHY[slug]).toBe(why[slug]);
  });
});
