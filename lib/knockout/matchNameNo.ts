import type { KnockoutMatchName } from './bracket';

const NAMES: Record<Exclude<KnockoutMatchName['name'], 'for_place'>, string> = {
  round_of_16: 'åttedelsfinalen',
  quarter_final: 'kvartfinalen',
  semifinal: 'semifinalen',
  final: 'finalen',
  bronze_final: 'bronsefinalen',
  placing: 'plasskampen',
};

/** The match inside a Norwegian sentence, for the two texts that exist only in Norwegian (#3199): the round report and the app's own notice. */
export function matchNameNo(match: KnockoutMatchName): string {
  return match.name === 'for_place' ? `matchen om ${match.place}. plass` : NAMES[match.name];
}
