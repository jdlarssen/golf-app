// native/app/src/lib/formatStepCopy.ts
// #3097 tillegg 5: ordene på de sammenfoldede linjene på steg 2. Resten av
// teksten på steget (formatnavn, «Reglene», spørsmålene, oppsettets valg) er
// nettets og står i `formatPickCopy.ts` og `formatSetupCopy.ts`.
import { HELPER_TEXT } from './formatPickCopy';
import type { Goal, Level } from '../../../../lib/formats/recommendFormat';

export const FORMAT_LINE_TEXT = {
  /** Linja som viser valgt format, og som åpner lista. */
  label: 'Spillform',
  /** Overskriften over oppsettet når formatet ikke har egen («Nassau-oppsett»). */
  rulesTitle: 'Spilleregler',
  /** Verdien på «Usikker? To spørsmål» før noe er besvart. */
  questionsPlaceholder: 'Svar for å få et forslag',
} as const;

/** «Ganske like · Konkurranse»: svarene på de to spørsmålene, eller plassholderen. */
export function questionsValueText(level: Level | null, goal: Goal | null): string {
  const answers = [level ? HELPER_TEXT.levels[level] : null, goal ? HELPER_TEXT.goals[goal] : null].filter(
    (answer): answer is string => answer !== null,
  );
  return answers.length > 0 ? answers.join(' · ') : FORMAT_LINE_TEXT.questionsPlaceholder;
}
