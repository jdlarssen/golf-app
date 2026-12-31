// #3174: hullene i en lagret runde eller et lagret kort fra bygg 18 og eldre.
//
// De lagret `games.hole_segment`, navnet på strekningen. I dag lagrer appen
// strekningen selv (`holeRange`). Tre av navnene sier nøyaktig hvilke hull det
// er. Alt annet (`range`, eller et felt som mangler) sier det ikke, og da er
// svaret `null`: feil hull er verre enn å hente på nytt.
import { rangeForSegment, type HoleRange } from '../../../../lib/scoring/holeSegment';

export function rangeFromStoredSegment(segment: unknown): HoleRange | null {
  return segment === 'full' || segment === 'front9' || segment === 'back9' ? rangeForSegment(segment) : null;
}
