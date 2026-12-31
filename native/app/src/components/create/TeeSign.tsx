// native/app/src/components/create/TeeSign.tsx
// #3097 tillegg 3: tee-tegnet på en spillerrad, ved siden av kategoritegnet
// (`TeeCategorySign`). Eieren 18.12: «et tegn for "tee" og et tegn for
// "mann/dame/junior" som man kan trykke på om man skal gjøre endring, så åpner
// det seg noe.» Tegnet viser fargeprikken og teens navn («● Gul»). Det er grønt
// når spilleren spiller fra en annen tee enn rundens (#3105), ellers nøytralt,
// som nettets `PlayerTeeChips`.
//
// Et trykk åpner arket med banens tee-er, CR og slope for spillerens kategori,
// rundens tee merket «rundens tee», og banehandicapet valget gir. Valget skrives
// av den som eier det (utkastet eller `setPlayerTee`).
//
// `PlayerTeeSigns` setter de to tegnene sammen for én rad: kategorien sjekkes
// mot spillerens egen tee, og tee-tegnet står bare når banen har flere tee-er
// og rundens er valgt, som på nettet. Spillersteget, lagskjermen og «Styr
// spillere» bruker den.
import { useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { teeDotColor } from '../../../../../lib/courses/teeColors';
import { getRatingForGender } from '../../../../../lib/games/teeRating';
import { teeChoiceToDb } from '../../../../../lib/games/teeChoice';
import type { TeeOption } from '../../data/createGame';
import { teeAvailability, type TeeGenderAvailability } from '../../lib/teeChoice';
import type { TeeBoxRatings } from '../../../../../lib/games/teeRating';
import { CATEGORY_TEXT, TEE_TEXT } from '../../lib/teamsCopy';
import type { TeeGenderUi } from '../../lib/wizardPayload';
import { FONTS, PILL, interLine, TAP, useTheme } from '../../theme';
import { ChevronIcon, HakeIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { SettingsSheet } from './SettingsSheet';
import { courseHandicapFor, TeeCategorySign } from './TeeCategorySign';
import { TeeDot } from './TeeDot';
import { LineText, useWrappingRow } from '../LineText';

/** CR og slope for kategorien på teen, «mangler tall», eller ingenting. */
function ratingText(tee: TeeOption, g: TeeGenderUi): string | null {
  const rating = tee.ratings ? getRatingForGender(tee.ratings, teeChoiceToDb(g)) : null;
  if (rating) return CATEGORY_TEXT.rating(rating.courseRating, rating.slope);
  return teeAvailability(tee)[g] ? null : TEE_TEXT.ratingMissing;
}

export function TeeSign({
  testID,
  playerName,
  tees,
  tee,
  roundTee,
  category,
  hcpIndex,
  disabled = false,
  onPick,
}: {
  testID: string;
  playerName: string;
  /** Banens tee-er, i rekkefølgen banesteget viser dem. */
  tees: readonly TeeOption[];
  /** Teen spilleren spiller fra: egen tee, ellers rundens. */
  tee: TeeOption;
  roundTee: TeeOption;
  category: TeeGenderUi;
  /** `null` for en som ikke har fullført profilen: ingen linje om banehandicap. */
  hcpIndex: number | null;
  disabled?: boolean;
  onPick: (teeBoxId: string) => void;
}) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  const [open, setOpen] = useState(false);
  const deviates = tee.id !== roundTee.id;
  const handicap = courseHandicapFor(tee.ratings, category, hcpIndex);
  const roundHandicap = deviates ? courseHandicapFor(roundTee.ratings, category, hcpIndex) : null;

  return (
    <>
      <Tap
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={TEE_TEXT.chipAria(playerName, tee.name)}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => {
          // Et ark som åpnes mens tastaturet er oppe, løftes ikke over det.
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[
          styles.sign,
          wrap.row && styles.signWide,
          deviates
            ? { borderColor: colors.primary, backgroundColor: colors.primarySoft }
            : { borderColor: colors.border, backgroundColor: colors.surface },
          disabled && styles.dimmed,
        ]}
      >
        <TeeDot color={teeDotColor({ color: tee.color ?? null, name: tee.name })} />
        <LineText
          style={[styles.signText, { color: colors.text }]}
          testID={`${testID}-name`}
        >
          {tee.name}
        </LineText>
        <ChevronIcon color={colors.muted} size={16} />
      </Tap>

      <SettingsSheet
        open={open}
        title={TEE_TEXT.sheetTitle(playerName)}
        onClose={() => setOpen(false)}
        testID={`${testID}-sheet`}
      >
        <View style={[styles.list, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {tees.map((choice, i) => {
            const selected = choice.id === tee.id;
            const rating = ratingText(choice, category);
            return (
              <Tap
                key={choice.id}
                testID={`${testID}-option-${choice.id}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => {
                  setOpen(false);
                  if (!selected) onPick(choice.id);
                }}
                style={[
                  styles.option,
                  i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                  selected && { backgroundColor: colors.primarySoft },
                ]}
              >
                <TeeDot color={teeDotColor({ color: choice.color ?? null, name: choice.name })} />
                <View style={styles.optionText}>
                  <Text style={[styles.optionLabel, { color: colors.text }]}>
                    {choice.name}
                    {choice.id === roundTee.id ? (
                      <Text style={[styles.roundTee, { color: colors.muted }]}>{` · ${TEE_TEXT.roundTee}`}</Text>
                    ) : null}
                  </Text>
                  {rating ? <Text style={[styles.optionSub, { color: colors.muted }]}>{rating}</Text> : null}
                </View>
                {selected ? <HakeIcon color={colors.primary} size={18} /> : null}
              </Tap>
            );
          })}
        </View>
        {handicap !== null ? (
          <Text style={[styles.handicap, { color: colors.text }]} testID={`${testID}-handicap`}>
            {roundHandicap !== null
              ? TEE_TEXT.courseHandicapFrom(handicap, roundTee.name, roundHandicap)
              : CATEGORY_TEXT.courseHandicap(handicap)}
          </Text>
        ) : null}
      </SettingsSheet>
    </>
  );
}

/**
 * Teen spilleren spiller fra: egen tee når den finnes på banen, ellers rundens.
 * En egen tee fra en annen bane (banen er byttet) teller ikke.
 */
export function playerTeeOf(
  tees: readonly TeeOption[],
  roundTee: TeeOption | null,
  teeBoxId: string | null | undefined,
): TeeOption | null {
  return (teeBoxId ? tees.find((t) => t.id === teeBoxId) : undefined) ?? roundTee;
}

/** Tee-tegnet og kategoritegnet på én spillerrad. */
export function PlayerTeeSigns({
  teeTestID,
  categoryTestID,
  playerName,
  tees,
  roundTee,
  teeBoxId,
  category,
  hcpIndex,
  fallbackAvailability,
  fallbackRatings = null,
  disabled = false,
  onTeeBox,
  onCategory,
}: {
  teeTestID: string;
  categoryTestID: string;
  playerName: string;
  /** Banens tee-er. Tom når de ikke er hentet: da står bare kategoritegnet. */
  tees: readonly TeeOption[];
  roundTee: TeeOption | null;
  /** Spillerens egen tee, `null` = rundens. */
  teeBoxId: string | null | undefined;
  category: TeeGenderUi;
  hcpIndex: number | null;
  /** Kategoriene og tallene når ingen tee er slått opp (rundens fra bundelen). */
  fallbackAvailability: TeeGenderAvailability;
  fallbackRatings?: TeeBoxRatings | null;
  disabled?: boolean;
  onTeeBox: (teeBoxId: string) => void;
  onCategory: (g: TeeGenderUi) => void;
}) {
  const wrap = useWrappingRow();
  const tee = playerTeeOf(tees, roundTee, teeBoxId);
  const showTee = tee !== null && roundTee !== null && tees.length > 1;
  return (
    <View style={[styles.signs, wrap.row, wrap.row && styles.signsWide]}>
      {showTee ? (
        <TeeSign
          testID={teeTestID}
          playerName={playerName}
          tees={tees}
          tee={tee}
          roundTee={roundTee}
          category={category}
          hcpIndex={hcpIndex}
          disabled={disabled}
          onPick={onTeeBox}
        />
      ) : null}
      <TeeCategorySign
        testID={categoryTestID}
        playerName={playerName}
        value={category}
        availability={tee ? teeAvailability(tee) : fallbackAvailability}
        ratings={tee ? (tee.ratings ?? null) : fallbackRatings}
        hcpIndex={hcpIndex}
        teeName={showTee ? tee.name : null}
        disabled={disabled}
        onPick={onCategory}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  signs: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  // Minst 44 høyt og samme pilleform som kategoritegnet ved siden av. Et langt
  // tee-navn kuttes i tegnet, ikke i spillerens navn (nettets `max-w-[9.5rem]`).
  sign: {
    minHeight: TAP,
    maxWidth: 152,
    borderWidth: 1,
    borderRadius: PILL,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // Halvfet som kategoritegnet; grønt bærer avviket.
  // Med stor skrift: hele navnet på teen, på flere linjer.
  // Med stor skrift fyller et langt tee-navn raden. Da står kategorien under, ikke utenfor kortet.
  signsWide: { maxWidth: '100%' },
  signWide: { maxWidth: '100%' },
  signText: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold, flexShrink: 1 },
  dimmed: { opacity: 0.5 },
  list: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  option: { minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  roundTee: { fontFamily: FONTS.sans },
  optionSub: { ...interLine(12, 16) },
  handicap: { ...interLine(14, 20), marginTop: 12 },
});
