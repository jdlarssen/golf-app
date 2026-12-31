// native/app/src/components/create/TeeCategorySign.tsx
// #3097 tillegg 3: kategoritegnet på en spillerrad. Eieren 18.12: «et tegn for
// "tee" og et tegn for "mann/dame/junior" som man kan trykke på om man skal gjøre
// endring, så åpner det seg noe.» Tegnet viser «Herre», «Dame» eller «Junior»;
// et trykk åpner arket med de tre, med teens tall for hver kategori og
// banehandicapet spilleren får. En kategori teen ikke rater er grå med nettets
// linje (`categoryNotRated`), så ingen kan velge et sett som stopper starten.
//
// Tee-tegnet («● Gul») står ved siden av (`TeeSign`, #3105). Har banen flere
// tee-er, sier arket hvilken tee tallene gjelder (nettets `categoryNote`).
//
// Tegnet er nøytralt. Grønt betyr «avviker fra rundens tee» (#3105), og
// kategorien har ingen rundens verdi å avvike fra. ASSUMPTION, se PR-en.
//
// Spillersteget og «Styr spillere» bruker samme komponent: valget skrives av
// den som eier det (utkastet eller `setPlayerTeeGender`).
import { useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { calculateCourseHandicap } from '../../../../../lib/scoring/courseHandicap';
import { getRatingForGender, type TeeBoxRatings } from '../../../../../lib/games/teeRating';
import { teeChoiceToDb } from '../../../../../lib/games/teeChoice';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import { CATEGORY_TEXT, TEAMS_TEXT, TEE_TEXT } from '../../lib/teamsCopy';
import type { TeeGenderUi } from '../../lib/wizardPayload';
import { FONTS, PILL, interLine, TAP, useTheme } from '../../theme';
import { ChevronIcon, HakeIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { SettingsSheet } from './SettingsSheet';

const CATEGORIES: readonly TeeGenderUi[] = ['M', 'D', 'J'];

/** Tallene for kategorien på teen, eller `null` når teen ikke har dem. */
function ratingFor(ratings: TeeBoxRatings | null | undefined, g: TeeGenderUi) {
  return ratings ? getRatingForGender(ratings, teeChoiceToDb(g)) : null;
}

/** Banehandicapet fra kategorien, eller `null` uten indeks eller tall. */
export function courseHandicapFor(
  ratings: TeeBoxRatings | null | undefined,
  g: TeeGenderUi,
  hcpIndex: number | null,
): number | null {
  const rating = ratingFor(ratings, g);
  if (!rating || hcpIndex === null) return null;
  return calculateCourseHandicap({ hcpIndex, ...rating });
}

export function TeeCategorySign({
  testID,
  playerName,
  value,
  availability,
  ratings,
  hcpIndex,
  teeName = null,
  disabled = false,
  onPick,
}: {
  testID: string;
  playerName: string;
  value: TeeGenderUi;
  availability: TeeGenderAvailability;
  /** Teens tall per kategori. Uten dem viser arket bare kategoriene. */
  ratings?: TeeBoxRatings | null;
  /** `null` for en som ikke har fullført profilen: ingen linje om banehandicap. */
  hcpIndex: number | null;
  /** Teen tallene gjelder, når banen har flere å velge mellom. */
  teeName?: string | null;
  disabled?: boolean;
  onPick: (g: TeeGenderUi) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const label = CATEGORY_TEXT.labels[value];
  const handicap = courseHandicapFor(ratings, value, hcpIndex);

  return (
    <>
      <Tap
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={TEAMS_TEXT.categoryChipAria(playerName, label)}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => {
          // Et ark som åpnes mens tastaturet er oppe, løftes ikke over det.
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[styles.sign, { borderColor: colors.border, backgroundColor: colors.surface }, disabled && styles.dimmed]}
      >
        <Text style={[styles.signText, { color: colors.text }]}>{label}</Text>
        <ChevronIcon color={colors.muted} size={16} />
      </Tap>

      <SettingsSheet
        open={open}
        title={CATEGORY_TEXT.sheetTitle(playerName)}
        onClose={() => setOpen(false)}
        testID={`${testID}-sheet`}
      >
        <View style={[styles.list, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {CATEGORIES.map((g, i) => {
            const selected = g === value;
            const rated = availability[g];
            const rating = ratingFor(ratings, g);
            return (
              <Tap
                key={g}
                testID={`${testID}-option-${g}`}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !rated }}
                disabled={!rated}
                onPress={() => {
                  setOpen(false);
                  if (!selected) onPick(g);
                }}
                style={[
                  styles.option,
                  i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                  selected && { backgroundColor: colors.primarySoft },
                  !rated && styles.dimmed,
                ]}
              >
                <View style={styles.optionText}>
                  <Text style={[styles.optionLabel, { color: colors.text }]}>{CATEGORY_TEXT.labels[g]}</Text>
                  <Text style={[styles.optionSub, { color: colors.muted }]}>
                    {!rated
                      ? TEAMS_TEXT.categoryNotRated
                      : rating
                        ? CATEGORY_TEXT.rating(rating.courseRating, rating.slope)
                        : ''}
                  </Text>
                </View>
                {selected ? <HakeIcon color={colors.primary} size={18} /> : null}
              </Tap>
            );
          })}
        </View>
        {teeName ? (
          <Text style={[styles.handicap, { color: colors.muted }]} testID={`${testID}-tee-note`}>
            {TEE_TEXT.categoryNote(teeName)}
          </Text>
        ) : null}
        {handicap !== null ? (
          <Text style={[styles.handicap, { color: colors.text }]} testID={`${testID}-handicap`}>
            {CATEGORY_TEXT.courseHandicap(handicap)}
          </Text>
        ) : null}
      </SettingsSheet>
    </>
  );
}

const styles = StyleSheet.create({
  // Minst 44 høyt (tillegg 3), pilleform som nettets tegn.
  sign: {
    minHeight: TAP,
    minWidth: 92,
    borderWidth: 1,
    borderRadius: PILL,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  signText: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold },
  dimmed: { opacity: 0.5 },
  list: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  option: { minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  optionSub: { ...interLine(12, 16) },
  handicap: { ...interLine(14, 20), marginTop: 12 },
});
