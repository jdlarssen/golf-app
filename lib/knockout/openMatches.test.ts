// @vitest-environment node
// Type A: what the organiser is told about matches without a winner before finishing (#3199).
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { miniCupRound } from '@/lib/games/__fixtures__/miniCupRound';
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import type { MiniCupMatchLine } from '@/lib/scoring/modes/miniCup';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import type { KnockoutMatchName } from './bracket';
import { knockoutList } from './listText';
import { openFinals, openFinalsLine, openMatchesLine } from './openMatches';
import { drawnKnockout } from './testing/drawnKnockout';
import type { KnockoutView } from './view';

const translator = (locale: 'no' | 'en') =>
  createTranslator({ locale, messages: { no, en }[locale], namespace: 'miniCup' }) as unknown as MiniCupT;
const t = translator('no');

describe('four players', () => {
  const FINAL = 'Finalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.';
  const BRONZE = 'Bronsefinalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.';
  const BOTH = 'Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.';
  const open = (...ids: MiniCupMatchLine['id'][]) => {
    const played = miniCupRound();
    return { ...played, matches: played.matches.map((m) => (ids.includes(m.id) ? { ...m, status: 'playing' as const } : m)) };
  };

  const line = (result: ReturnType<typeof miniCupRound>) => openFinalsLine(openFinals(result), t);

  it('names the finals without a winner', () => {
    expect(line(miniCupRound())).toBeNull();
    expect(line(open('final'))).toBe(FINAL);
    expect(line(open('bronze'))).toBe(BRONZE);
    expect(line(miniCupRound({ through: 12 }))).toBe(BOTH);
    // A semifinal without a winner leaves both finals without players.
    expect(line(miniCupRound({ through: 3 }))).toBe(BOTH);
  });

  it('says nothing about a setup it does not know', () => {
    expect(line({ ...miniCupRound(), matches: [] })).toBeNull();
  });
});

describe('a ball in a knockout for eight or sixteen', () => {
  const FINAL_LACKS = { Finn: [17, 18], Eva: [18] };
  const NINE = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  const BOTH_LACK = { ...FINAL_LACKS, Hanne: NINE, Geir: NINE };
  const SEMI_LACKS = { Eva: [9], Hanne: [7, 8, 9] };

  it.each<[string, KnockoutView, string, string | null]>([
    ['every match has a winner', drawnKnockout(), 'r1-2', null],
    [
      'one lacks strokes, and can be decided',
      drawnKnockout({ b: { lacks: FINAL_LACKS, status: 'active' } }),
      'r1-2',
      'Semifinalen har ingen vinner ennå. Avslutter du nå, kan du avgjøre den etterpå.',
    ],
    [
      'several can be decided',
      drawnKnockout({ b: { lacks: BOTH_LACK, status: 'active' } }),
      'r1-2',
      '2 matcher har ingen vinner ennå. Avslutter du nå, kan du avgjøre dem etterpå.',
    ],
    ['the organiser has decided it', drawnKnockout({ b: { lacks: FINAL_LACKS, awarded: [{ match: 'final', seat: 1 }] } }), 'r1-2', null],
    [
      'round 2 is set up',
      drawnKnockout({ b: { lacks: FINAL_LACKS, status: 'active' }, final: { through: 0 } }),
      'r1-2',
      'Semifinalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.',
    ],
    [
      // The two after it get their players when it is decided, so the line leaves them out.
      'one can be decided, and two wait for its players',
      drawnKnockout({ b: { lacks: SEMI_LACKS, status: 'active' } }),
      'r1-2',
      'Kvartfinalen har ingen vinner ennå. Avslutter du nå, kan du avgjøre den etterpå.',
    ],
    [
      'two can be decided, and two wait for their players',
      drawnKnockout({ b: { through: 0 } }),
      'r1-2',
      '2 matcher har ingen vinner ennå. Avslutter du nå, kan du avgjøre dem etterpå.',
    ],
    [
      'none can be decided: every match without a winner counts',
      drawnKnockout({ b: { lacks: SEMI_LACKS, status: 'active' }, final: { through: 0 } }),
      'r1-2',
      '3 matcher har ingen vinner ennå. Avslutter du nå, står de uten vinner.',
    ],
    [
      // Two matches over 18 holes. The ball has no semifinals to count.
      'round 2, where the ball has two matches',
      drawnKnockout({ final: { through: 5 } }),
      'r2-1',
      '2 matcher har ingen vinner ennå. Avslutter du nå, kan du avgjøre dem etterpå.',
    ],
    ['a ball that is not in it', drawnKnockout({ a: { through: 5 } }), 'r9-9', null],
  ])('%s', (_name, view, gameId, line) => {
    expect(openMatchesLine(view, gameId, t)).toBe(line);
  });

  it('is about the matches that have the button in the list, when there are any', () => {
    const views = [
      drawnKnockout({ a: { through: 5 }, b: { through: 12 } }),
      drawnKnockout({ a: { lacks: { Anna: [18], Bo: [18] } }, b: { lacks: BOTH_LACK } }),
      drawnKnockout({ a: { through: 9 }, b: { lacks: SEMI_LACKS }, final: { through: 4 }, places: { through: 0 } }),
    ];
    let seen = 0;
    for (const view of views) {
      const list = knockoutList(view, { t, nameOf: (id) => id, canManage: true, viewerId: null, when: () => null });
      for (const { gameId, round, ball, matches } of view.balls) {
        const line = openMatchesLine(view, gameId, t);
        if (!line) continue;
        seen += 1;
        const { rows } = list.rounds.find((r) => r.round === round)!.balls[ball - 1];
        const open = rows.filter((_, i) => matches[i].status !== 'decided');
        const withButton = open.filter((row) => row.decide !== null).length;
        const n = withButton || open.length;
        expect(line.includes('kan du avgjøre')).toBe(withButton > 0);
        expect(/^\d+/.exec(line)?.[0] ?? '1').toBe(String(n));
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it.each<[KnockoutMatchName, string, string]>([
    [{ name: 'round_of_16' }, 'Åttedelsfinalen', 'The round of 16 match'],
    [{ name: 'quarter_final' }, 'Kvartfinalen', 'The quarterfinal'],
    [{ name: 'semifinal' }, 'Semifinalen', 'The semifinal'],
    [{ name: 'final' }, 'Finalen', 'The final'],
    [{ name: 'placing' }, 'Plasskampen', 'The placing match'],
    [{ name: 'for_place', place: 5 }, 'Kampen om 5. plass', 'The match for 5th place'],
    [{ name: 'bronze_final' }, 'Bronsefinalen', 'The bronze final'],
  ])('names it %o', (name, norwegian, english) => {
    const view = drawnKnockout({ b: { lacks: FINAL_LACKS, status: 'active' } });
    const named = { ...view, balls: view.balls.map((b) => ({ ...b, matches: b.matches.map((m) => ({ ...m, name })) })) };
    expect(openMatchesLine(named, 'r1-2', t)).toBe(`${norwegian} har ingen vinner ennå. Avslutter du nå, kan du avgjøre den etterpå.`);
    expect(openMatchesLine(named, 'r1-2', translator('en'))).toBe(`${english} has no winner yet. If you finish now, you can decide it afterwards.`);
  });
});
