/**
 * Delt bragd- og par-logikk for personlig statistikk (#946-uttrekk).
 *
 * Bragder (birdie/eagle/hole-in-one/turkey/snowman) utledes RENT av rå slag mot
 * kjønns-par per hull — handicap-uavhengig, format-uavhengig, og uavhengig av om
 * runden hadde en sideturnering (LD/CTP). Brukt av både «Mine tall» livstid
 * (`playerStats`) og sesong-recap (`seasonStats`, #946), så definisjonen har ÉN
 * hjemmel. Ren og I/O-fri (Type A, jf. `lib/scoring/AGENTS.md`).
 */
import type { CourseHoleRow } from '@/lib/supabase/queryFragments';
import type { ScoringGender } from '@/lib/scoring/modes/types';
import { strokeTerm } from '@/lib/scorecard/scoreRail';

/** Ett hull i en runde. `strokes === null` ⇒ uspilt hull. `par` er allerede
 *  kjønns-valgt ved kallstedet (via `parForGender`). */
export type HoleScore = {
  holeNumber: number;
  strokes: number | null;
  par: number;
};

/**
 * Antall per bragd, alle brutto mot kjønns-par. Snowman (8 slag) er et «moment»,
 * IKKE en bragd — feltet bor her, men kallflatene rammer det separat (#946).
 */
export type Achievements = {
  holeInOne: number;
  eagle: number;
  birdie: number;
  turkey: number;
  snowman: number;
};

export const EMPTY_ACHIEVEMENTS: Achievements = {
  holeInOne: 0,
  eagle: 0,
  birdie: 0,
  turkey: 0,
  snowman: 0,
};

/** En notabel hendelse fra én runde — verdt et eget unlock-varsel (#947). */
export type NotableMomentKind = 'hole_in_one' | 'eagle' | 'turkey' | 'snowman';
/** `times`: hullene, én liste per gang det skjedde ([4] for en eagle, [4, 5, 6] for en turkey). */
export type NotableMoment = { kind: NotableMomentKind; times: number[][] };

/**
 * Plukker ut de notable «øyeblikkene» fra én runde for unlock-varselet (#947):
 * hole-in-one, eagle og turkey. Birdie er bevisst UTELATT — den er for vanlig og
 * ville druknet innboksen. Snowman er bevisst UTELATT — en snømann (blow-up-hull)
 * er negativt ladet, og vi varsler ingen om egne tabber (surfaces ingen steder).
 *
 * Hver ace teller også som eagle i `countRoundAchievements` (underPar ≥ 2), så
 * en ace er aldri en eagle her — ellers ville et hole-in-one annonsert
 * «Hole-in-one og Eagle» for ett og samme slag. En eagle på et annet hull
 * overlever.
 *
 * Returnerer kun øyeblikk som har skjedd, med hullene, i fast rekkefølge
 * (hole-in-one → eagle → turkey) så varsel-copy blir forutsigbar.
 */
export function selectNotableMoments(holes: HoleScore[]): NotableMoment[] {
  const played = holes.filter(isPlayed).sort((a, b) => a.holeNumber - b.holeNumber);
  const moments: NotableMoment[] = [
    { kind: 'hole_in_one', times: played.filter((h) => h.strokes === 1).map((h) => [h.holeNumber]) },
    {
      kind: 'eagle',
      times: played
        .filter((h) => h.strokes !== 1 && underParKind(h.strokes, h.par) === 'eagle')
        .map((h) => [h.holeNumber]),
    },
    { kind: 'turkey', times: turkeyWindows(holes) },
  ];
  return moments.filter((m) => m.times.length > 0);
}

/** Kjønns-riktig par for et bane-hull. Default (null/`mens`) → herre-par. */
export function parForGender(
  hole: CourseHoleRow,
  gender: ScoringGender | null,
): number {
  switch (gender) {
    case 'ladies':
      return hole.par_ladies;
    case 'juniors':
      return hole.par_juniors;
    default:
      return hole.par_mens;
  }
}

/**
 * Score-rader → hull med kjønns-valgt par. Hull uten bane-rad får `par: 0`, som
 * `countRoundAchievements` og nemesis-regningen allerede hopper over — et manglende
 * par skal aldri bli en birdie. Delt av Kavalkaden og Æresbrettet (#2259).
 */
export function toHoleScores(
  scores: ReadonlyArray<{ hole_number: number; strokes: number | null }>,
  courseHoles: ReadonlyMap<number, CourseHoleRow> | undefined,
  gender: ScoringGender | null,
): HoleScore[] {
  return scores.map((score) => {
    const hole = courseHoles?.get(score.hole_number);
    return {
      holeNumber: score.hole_number,
      strokes: score.strokes,
      par: hole ? parForGender(hole, gender) : 0,
    };
  });
}

/**
 * The counting rule for an under-par hole: `'eagle'` for two or more under
 * (an albatross counts as an eagle — the brags have no albatross counter),
 * `'birdie'` for one under. Built on the hole page's `strokeTerm`, so the
 * thresholds have one home. `par <= 0` is invalid data and counts nothing.
 */
export function underParKind(strokes: number, par: number): 'eagle' | 'birdie' | null {
  if (par <= 0) return null;
  const term = strokeTerm(strokes, par);
  if (term === 'albatross' || term === 'eagle') return 'eagle';
  return term === 'birdie' ? 'birdie' : null;
}

export type UnderParMoment = 'hole_in_one' | 'albatross' | 'eagle' | 'birdie';

/**
 * The word for one under-par hole as the follow page (#2286) shows it: one
 * answer per hole, and a hole-in-one wins. Unlike `underParKind`, an albatross
 * keeps its own name, as on the hole page.
 */
export function underParMoment(strokes: number, par: number): UnderParMoment | null {
  if (par <= 0) return null;
  if (strokes === 1) return 'hole_in_one';
  const term = strokeTerm(strokes, par);
  return term === 'albatross' || term === 'eagle' || term === 'birdie' ? term : null;
}

/** En spilt score: ikke-null slag. */
function isPlayed(h: HoleScore): h is HoleScore & { strokes: number } {
  return h.strokes != null;
}

/**
 * Ikke-overlappende «turkey»-vinduer i én runde, hvert med sine hull: 3
 * sammenhengende hull (stigende hull-nr, hver birdie-eller-bedre).
 * Uspilt/manglende hull bryter rekka. Per runde, aldri over rundegrenser.
 */
function turkeyWindows(holes: HoleScore[]): number[][] {
  const qualifying = holes
    .filter((h) => isPlayed(h) && underParKind(h.strokes!, h.par) !== null)
    .map((h) => h.holeNumber)
    .sort((a, b) => a - b);

  const windows: number[][] = [];
  let run: number[] = [];
  for (const holeNumber of qualifying) {
    run = run.at(-1) === holeNumber - 1 ? [...run, holeNumber] : [holeNumber];
    if (run.length === 3) {
      windows.push(run);
      run = []; // non-overlapping window
    }
  }
  return windows;
}

/**
 * Bragder for ÉN runde: per-hull hole-in-one/eagle/birdie/snowman + ikke-
 * overlappende turkey-vinduer. Rent fra rå slag mot kjønns-par — ingen modus-
 * eller sideturnering-avhengighet.
 */
export function countRoundAchievements(holes: HoleScore[]): Achievements {
  const out: Achievements = { ...EMPTY_ACHIEVEMENTS };
  for (const h of holes) {
    if (!isPlayed(h)) continue;
    const strokes = h.strokes;
    if (strokes === 1) out.holeInOne += 1;
    if (strokes === 8) out.snowman += 1;
    const kind = underParKind(strokes, h.par);
    if (kind === 'eagle') out.eagle += 1;
    else if (kind === 'birdie') out.birdie += 1;
  }
  out.turkey = turkeyWindows(holes).length;
  return out;
}
