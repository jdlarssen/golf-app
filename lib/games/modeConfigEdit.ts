import { isKnockoutBall } from '@/lib/games/miniCup';
import type { GameModeConfig } from '@/lib/scoring/modes/types';
import { supportsNetToParRanking, supportsRulebookCountback } from '@/lib/scoring/tiebreaker';

/**
 * `mode_config`-nøkler som IKKE eies av redigeringsskjemaet.
 *
 * De settes av andre flyter — cup-generatoren skriver `team_strokes_override`
 * (arrangørens manuelle lag-slag for greensome, #1441 D10) rett inn i
 * `games.mode_config` — og har ingen felt i edit-skjemaet. Validatoren i
 * `gamePayload.ts` kjenner dem derfor ikke, og bygger en config uten dem.
 *
 * `team_strokes_override_auto` er med her på forhånd: den kommer med #1628,
 * og hører til samme eier (cup-/startflyten, aldri skjemaet). Står den i
 * lista fra før, arver den riktig oppførsel den dagen den lander.
 *
 * `withdrawal_play_on` (#1814) hører hjemme her av nøyaktig samme grunn:
 * arrangørens «makkeren spiller alene»-valg på en cup-fourball skrives av
 * trekk-flyten, ikke av edit-skjemaet. Uten den i lista nullet en lagring av
 * kampen valget, og en avgjort kamp våknet stille til live igjen.
 *
 * `ranking` (#2253) is stamped when a game is created, or when a draft
 * switches format (`stampNewGameModeConfig`, `editedModeConfig`), and has no
 * form field. Carrying it keeps a net-to-par game on its rule through an
 * edit; an older game has no key to carry, so an edit that keeps the format
 * never moves it to the new rule.
 *
 * `wolf_rotation` (#2314) follows the same pattern: stamped on a new wolf
 * game, carried through an edit, and never added to a game created before.
 *
 * `match_strokes` (owner-ordered audit 2026-11-20, #2997) too: stamped on a
 * new singles, four-ball or Round Robin match (`stampNewMatchConfig`), carried
 * through an edit, and never added to a match created before.
 *
 * `countback` (#2940) the same way: stamped on a new game that ranks through
 * `rankTeams`, carried through an edit, never added to a game created before.
 *
 * `par_strokes` (#2941) too: stamped on every new match play game
 * (`stampNewMatchConfig`), carried through an edit, never added to a match
 * created before.
 *
 * `team_ball` (#3174) is written by the cup's round setup: the holes a round
 * card shares a ball on. The matches on the card read the same holes, so a save
 * that dropped it would score them from one partner's own ball.
 *
 * `team_handicap_rule` (scramble) and `fourball_allowance_pct` (patsome,
 * #3002) are written by the create and edit forms, never stamped. They are
 * here for a client without the field (an app build from before #3002): its
 * edit must not drop the organiser's choice. A form that sends the field wins,
 * and a game created without the key never gets it from an edit.
 */
export const PRESERVED_MODE_CONFIG_KEYS = [
  'team_strokes_override',
  'team_strokes_override_auto',
  'withdrawal_play_on',
  'ranking',
  'wolf_rotation',
  'match_strokes',
  'countback',
  'par_strokes',
  'team_handicap_rule',
  'fourball_allowance_pct',
  'team_ball',
] as const;

/**
 * The rules a NEW match play game is created with:
 *  - singles, four-ball, Round Robin and the minicup's matches (#3199) give
 *    the lowest handicap 0 strokes and the others the share of the difference
 *    (`match_strokes: 'difference'`, read by `matchDifferenceStrokes` in the engine; singles from the
 *    owner-ordered audit 2026-11-20, four-ball and Round Robin from #2997,
 *    NGF vedlegg C s. 76);
 *  - those three and the foursomes family (foursomes, greensome, chapman,
 *    gruesome) give the player or side on the higher par extra strokes equal
 *    to the difference (`par_strokes: 'difference'`, read by
 *    `usesParDifference`; #2941, NGF 6.2b(i) s. 56).
 * Its own function so the cup, which keeps the original ranking rule on best
 * ball (#2625), stamps its match formats without stamping anything else. Any
 * other config is returned unchanged.
 */
export function stampNewMatchConfig(config: GameModeConfig): GameModeConfig {
  switch (config.kind) {
    case 'singles_matchplay':
    case 'fourball_matchplay':
    case 'round_robin':
    case 'mini_cup':
      return { ...config, match_strokes: 'difference', par_strokes: 'difference' };
    case 'foursomes_matchplay':
    case 'greensome_matchplay':
    case 'chapman_matchplay':
    case 'gruesome_matchplay':
      return { ...config, par_strokes: 'difference' };
    default:
      return config;
  }
}

/** True for the formats `stampNewMatchConfig` stamps. */
function isStampedMatchFormat(config: GameModeConfig): boolean {
  return stampNewMatchConfig(config) !== config;
}

/**
 * #2253 / #2625 / #2314 / #2940: stamps the rules a NEW game is created with
 * onto its `mode_config`. Today there are four:
 *  - solo strokeplay, the team strokeplay formats (best ball,
 *    Texas/Ambrose/Florida scramble, shamble) and Nassau rank on net to par
 *    (`ranking: 'net_to_par'`, read by `ranksByNetToPar` in the scoring
 *    engine). The points formats rank on points only and are not stamped
 *    (#2738);
 *  - wolf gives the last holes to the player in last place only with a gap of
 *    n points (`wolf_rotation: 'catch_up'`, read by `wolfForHole` in
 *    `lib/scoring/modes/wolfTurn.ts`);
 *  - singles, four-ball and Round Robin give the lowest 0 and the others the
 *    difference, and every match play format gives the higher par extra
 *    strokes (`stampNewMatchConfig`, audit 2026-11-20, #2997, #2941);
 *  - every format that ranks through `rankTeams` (the strokeplay formats
 *    above, stableford, modified stableford and patsome) counts a tie back by
 *    the rule book (`countback: 'rulebook'`, read by `countsBackByRulebook`).
 * Every other config is returned unchanged.
 *
 * Called at every insert site that can create one of those formats — the
 * list, and why the others are exempt, lives in `gamesInsertSites.test.ts`.
 * At creation, or when a draft switches format (`editedModeConfig`). An edit
 * that keeps the format carries the key via `PRESERVED_MODE_CONFIG_KEYS` and
 * never adds it, so a game played under the old rule keeps it.
 */
export function stampNewGameModeConfig(config: GameModeConfig): GameModeConfig {
  if (config.kind === 'wolf') return { ...config, wolf_rotation: 'catch_up' };
  if (isStampedMatchFormat(config)) return stampNewMatchConfig(config);
  if (!supportsRulebookCountback(config)) return config;
  const stamped: GameModeConfig = { ...config, countback: 'rulebook' };
  if (!supportsNetToParRanking(stamped)) return stamped;
  return { ...stamped, ranking: 'net_to_par' };
}

/**
 * #2625: the `mode_config` an edit of a game saves. A draft that switches
 * format is still a new game, so the new format is stamped like at creation;
 * otherwise the keys the form does not own are carried over
 * (`carryPreservedModeConfigKeys`), and an edit never adds the flag to a game
 * created without it. Only a draft can switch format (the edit action's
 * mode-lock).
 *
 * A ball in a knockout for eight or sixteen (#3199) keeps its setup as it is
 * stored: the form would build the matches of a knockout for four.
 */
export function editedModeConfig(existing: unknown, next: GameModeConfig): GameModeConfig {
  const previousKind =
    existing !== null && typeof existing === 'object' && !Array.isArray(existing)
      ? (existing as Record<string, unknown>).kind
      : undefined;
  if (previousKind !== undefined && previousKind !== next.kind) {
    return stampNewGameModeConfig(next);
  }
  if (isKnockoutBall(existing)) return existing as GameModeConfig;
  return carryPreservedModeConfigKeys(existing, next);
}

/**
 * Bærer de ikke-skjemaeide nøklene fra den lagrede `mode_config` over i den
 * skjemaet nettopp bygde, slik at en redigering ikke sletter dem.
 *
 * #1677: edit-actionen skrev `mode_config: payload.mode_config` og ERSTATTET
 * dermed hele JSONB-en med validator-output. Enhver redigering av en planlagt
 * cup-greensome — også «lagre uten å endre noe» — nullet arrangørens
 * lag-slag-forslag.
 *
 * Bevisst IKKE en generell `{...existing, ...next}`-merge: skjemaet skal kunne
 * FJERNE nøkler det eier (`kr_per_unit` utelates når feltet tømmes,
 * `gamePayload.ts`), og en blind merge ville gjenopplivet dem. Kun nøklene i
 * `PRESERVED_MODE_CONFIG_KEYS` bæres over, og bare når:
 *
 *  - `existing` faktisk er et objekt (rader kan ha `null`/rusk i JSONB-en), og
 *  - `existing.kind === next.kind` — en draft kan bytte modus, og et
 *    greensome-felt har ingen mening i en best-ball-config, og
 *  - nøkkelen mangler i `next` — skriver skjemaet den selv en dag, vinner den.
 *
 * Ellers returneres `next` uendret.
 */
export function carryPreservedModeConfigKeys(
  existing: unknown,
  next: GameModeConfig,
): GameModeConfig {
  if (existing === null || typeof existing !== 'object') return next;
  if (Array.isArray(existing)) return next;

  const previous = existing as Record<string, unknown>;
  const candidate = next as unknown as Record<string, unknown>;
  if (previous.kind !== candidate.kind) return next;

  let carried: Record<string, unknown> | null = null;
  for (const key of PRESERVED_MODE_CONFIG_KEYS) {
    if (!(key in previous)) continue;
    if (key in candidate) continue;
    carried ??= { ...candidate };
    carried[key] = previous[key];
  }

  return (carried ?? next) as GameModeConfig;
}
