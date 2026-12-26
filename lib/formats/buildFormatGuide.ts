import 'server-only';
import { getTranslations } from 'next-intl/server';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import { PUBLIC_FORMAT_SLUGS } from './formatVisibility';
import { formatDisplayLabelKey } from '@/lib/games/formatLabel';
import type { FormatGuideEntry } from '@/components/FormatGuideList';

/**
 * Bygger format-oppslagsverket server-side til serialiserbare rader (#498).
 *
 * Eier den pedagogiske rekkefølgen (CATALOG) og leser navn + innhold fra
 * meldingskatalogen: etiketten fra `modes.*`, sammendrag + punkter fra
 * `formatGuide.content.<key>` (i18n Fase D, #592). Slik deler både
 * oppslagssiden /spillformater og «?»-arket i veiviseren én kilde, og innholdet
 * er tospråklig uten DB-oppslag. Resultatet er ren data (ingen server-only-
 * binding), så det kan sendes inn i den klient-rendrede veiviseren som prop.
 */

type CatalogEntry = {
  key: string;
  mode: GameMode;
  /**
   * Valgfri config for variant-bevisste oppføringer. 4BBB Stableford (#282)
   * deler game_mode med solo-Stableford, så den får en egen katalog-rad med
   * team_size 2 slik at den viser 4BBB-navn + -forklaring.
   */
  modeConfig?: GameModeConfig;
  /**
   * Valgfri seksjons-nøkkel (i `formatGuide`-namespacet) for oppslagssiden
   * /spillformater (#781). Settes kun på første format i bolken. `FormatGuideList`
   * med `showSections=true` rendrer en synlig seksjonsoverskrift foran disse.
   */
  sectionKey?: string;
};

// Pedagogisk rekkefølge: de vanligste klubb-/kompis-formatene først, de mer
// spesielle veddemåls-/lag-formatene til slutt. Eksplisitt array framfor
// Object.keys så rekkefølgen er bevisst, ikke avhengig av union-rekkefølge.
// Seksjons-bolker (#781): sectionKey merker første rad i hver bolk.
const CATALOG: CatalogEntry[] = [
  { key: 'stableford', mode: 'stableford', sectionKey: 'sectionSolo' },
  {
    key: 'stableford-4bbb',
    mode: 'stableford',
    modeConfig: { kind: 'stableford', team_size: 2, points_table: 'standard' },
  },
  { key: 'modified_stableford', mode: 'modified_stableford' },
  { key: 'solo_strokeplay', mode: 'solo_strokeplay' },
  { key: 'best_ball', mode: 'best_ball', sectionKey: 'sectionLag' },
  { key: 'texas_scramble', mode: 'texas_scramble' },
  { key: 'ambrose', mode: 'ambrose' },
  { key: 'florida_scramble', mode: 'florida_scramble' },
  { key: 'shamble', mode: 'shamble' },
  { key: 'patsome', mode: 'patsome' },
  { key: 'singles_matchplay', mode: 'singles_matchplay', sectionKey: 'sectionMatchplay' },
  { key: 'fourball_matchplay', mode: 'fourball_matchplay' },
  { key: 'foursomes_matchplay', mode: 'foursomes_matchplay' },
  { key: 'greensome_matchplay', mode: 'greensome_matchplay' },
  { key: 'chapman_matchplay', mode: 'chapman_matchplay' },
  { key: 'gruesome_matchplay', mode: 'gruesome_matchplay' },
  { key: 'mini_cup', mode: 'mini_cup' },
  { key: 'mixed_round', mode: 'mixed_round' },
  { key: 'nassau', mode: 'nassau', sectionKey: 'sectionVeddemaal' },
  { key: 'skins', mode: 'skins' },
  { key: 'wolf', mode: 'wolf' },
  { key: 'bingo_bango_bongo', mode: 'bingo_bango_bongo' },
  { key: 'nines', mode: 'nines' },
  { key: 'round_robin', mode: 'round_robin' },
  { key: 'acey_deucey', mode: 'acey_deucey' },
];

/** The rows the guide shows: a format nobody can play yet waits (`formatVisibility.ts`). */
const SHOWN = CATALOG.filter((entry) => PUBLIC_FORMAT_SLUGS.includes(entry.mode));

export async function getFormatGuideEntries(): Promise<FormatGuideEntry[]> {
  const tModes = await getTranslations('modes');
  const tContent = await getTranslations('formatGuide');

  return SHOWN.map((entry) => {
    const teamSize =
      entry.modeConfig && 'team_size' in entry.modeConfig
        ? entry.modeConfig.team_size
        : 1;
    const labelKey = entry.modeConfig
      ? formatDisplayLabelKey(entry.mode, entry.modeConfig)
      : entry.mode;
    const label = tModes(labelKey as Parameters<typeof tModes>[0]);
    const content = tContent.raw(
      `content.${entry.key}` as Parameters<typeof tContent.raw>[0],
    ) as {
      summary: string;
      points: string[];
    };

    return {
      key: entry.key,
      mode: entry.mode,
      label,
      summary: content.summary,
      points: content.points,
      playStyleTeamSize: entry.modeConfig ? teamSize : undefined,
      sectionLabel: entry.sectionKey
        ? tContent(entry.sectionKey as Parameters<typeof tContent>[0])
        : undefined,
    };
  });
}
