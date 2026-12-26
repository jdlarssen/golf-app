// native/app/src/components/league/surveyHeading.ts
// #3044: overskriftene i spørreskjemaet og på kortet på ligasiden.
import { fraunces } from '../../theme';

const DESCENDER_ROOM = 10;

/**
 * Fra Android 14 vokser stor tekst mindre enn liten, og linjehøyden regnes om
 * som en enda større tekst. Linja blir lavere enn bokstavene, og Android klipper
 * halen på «g» i kanten av boksen. Halen får plass som ikke flytter noe, som i
 * `ResultHero`.
 */
export function surveyHeading(size: number, lineHeight: number) {
  const line = fraunces(500, size, lineHeight, { multiline: true });
  return {
    ...line,
    paddingBottom: DESCENDER_ROOM,
    marginBottom: line.marginBottom - DESCENDER_ROOM,
  };
}
