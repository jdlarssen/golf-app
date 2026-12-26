// Native (#1832): wolf-badgen og wolfens valg, på hullet.
//
// Kortet har to jobber, og bare den ene er en knapp. ALLE i flighten ser
// badgen — hvem som er Wolf, og hva som ble valgt. Bare den som faktisk ER
// Wolf på hullet får valg-knappene; de andre får ingen skrivekontroller i det
// hele tatt. RLS (`wolf_choices_insert/update` krever
// `wolf_user_id = auth.uid()`) ville avvist dem uansett, og en knapp som
// garantert feiler er verre enn ingen knapp.
//
// Innholdet er webbens `WolfChoiceModal`, ikke pikslene: samme tre valg, samme
// undertekster, samme tall (gevinsten ganger innsatsen, #2313). Tekstene er
// ferdig regnet i `wolfHoleState`, og i en blind runde som pågår står det ingen
// tall i dem (#2314). Formen er en inline-
// seksjon og ikke en modal — hull-skjermen er én rullende kolonne, og appen har
// ikke noe modal-mønster å låne fra ennå.
//
// #2314: over valgene står gangen i hullet (fire steg), siden «Velg før
// utslag» bare gjaldt Blind Wolf. De andre i flighten får gangen i én linje
// til valget er lagret. På et catch-up-hull står merket «CATCH-UP», og linja
// med avstanden — men i en blind runde som pågår står merket alene. Appen
// fører ikke rekkefølgen på tee: ja og nei sies muntlig.
//
// Valget går rett på nettet: det havner ALDRI i sync-køen. Feiler skrivingen,
// blir knappene stående slik at spilleren kan prøve igjen når nettet er
// tilbake — vi later ikke som om noe ble lagret. Feilen bor utenfor kortet
// (`lib/choices/unsavedChoices.ts`), så den står når spilleren har byttet hull.
//
// Et lagret valg endres med «Endre valget»: de samme knappene, med valget som
// gjelder merket. Bare ulven på hullet ser den, og bare mens runden pågår.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { dismissUnsavedChoices, startChoiceSave, unsavedError } from '../../../../../lib/choices/unsavedChoices';
import type { WolfChoice } from '../../../../../lib/scoring/modes/types';
import { setWolfChoice } from '../../data/choices';
import { describeChoiceFailure } from '../../lib/actionFeedback';
import {
  WOLF_CHANGE_TEXT,
  WOLF_FLOW_HINT,
  WOLF_FLOW_STEPS,
  type WolfHoleState,
} from '../../lib/wolfHole';
import { UNSAVED_CHOICE_TEXT } from '../../lib/unsavedChoiceCopy';
import { useUnsavedChoices } from '../../lib/useUnsavedChoices';
import { FONTS, TAP, useTheme } from '../../theme';
import { HOLE_TEXT_CAP } from './holeTextCap';

export function WolfChoiceCard({
  gameId,
  holeNumber,
  state,
  onSaved,
}: {
  gameId: string;
  holeNumber: number;
  state: WolfHoleState;
  /** Kalles etter et lagret valg — henter valgene på nytt. */
  onSaved: () => Promise<void>;
}) {
  const { colors, hole, ui } = useTheme();
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const error = unsavedError(useUnsavedChoices(), gameId, holeNumber, (key) => key === 'wolf');
  const changeOpen = state.canChange && changing;

  // Ingenting å si? Da sier vi ingenting. Et tomt kort med ramme rundt ser ut
  // som noe som ikke lastet ferdig, og det er en dårligere beskjed enn null.
  if (!state.badgeText && !state.notice && !state.showChoiceUi && !state.canChange && !error) return null;

  async function submit(choice: WolfChoice, partnerUserId: string | null) {
    if (saving || state.wolfUserId === null) return;
    setSaving(true);
    const save = startChoiceSave({ gameId, holeNumber, keys: ['wolf'], what: UNSAVED_CHOICE_TEXT.wolf });
    try {
      const result = await setWolfChoice({
        gameId,
        holeNumber,
        wolfUserId: state.wolfUserId,
        choice,
        partnerUserId,
      });
      if (result.ok) {
        save.saved();
        await onSaved();
        setChanging(false);
      } else {
        save.failed(describeChoiceFailure(result.error));
      }
    } catch {
      save.failed('Fikk ikke lagret valget. Sjekk nettet og prøv igjen.');
    } finally {
      setSaving(false);
    }
  }

  const isCurrent = (choice: WolfChoice, partnerUserId: string | null) =>
    changeOpen && state.choice?.choice === choice && (state.choice.partnerUserId ?? null) === partnerUserId;

  return (
    <View style={ui.card} testID="wolf-card">
      {state.catchUp ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP}
          style={[
            styles.tag,
            { color: colors.primary, borderColor: colors.primary, borderWidth: hole.borderW },
          ]}
          testID="wolf-catch-up"
        >
          Catch-up
        </Text>
      ) : null}

      {state.badgeText ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.body} testID="wolf-badge">
          {state.badgeText}
        </Text>
      ) : null}

      {state.catchUpLine ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.muted, styles.small]} testID="wolf-catch-up-line">
          {state.catchUpLine}
        </Text>
      ) : null}

      {state.flowLine ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.muted, styles.small]} testID="wolf-flow-line">
          {state.flowLine}
        </Text>
      ) : null}

      {state.notice ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted} testID="wolf-notice">
          {state.notice}
        </Text>
      ) : null}

      {state.canChange && !changing ? (
        <Tap
          onPress={() => setChanging(true)}
          style={styles.link}
          accessibilityRole="button"
          testID="wolf-change"
        >
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.linkText, { color: colors.primary }]}>
            {WOLF_CHANGE_TEXT.change}
          </Text>
        </Tap>
      ) : null}

      {state.showChoiceUi || changeOpen ? (
        <View style={styles.choices} testID="wolf-choices">
          {changeOpen ? null : (
            <>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.kicker} accessibilityRole="header">
                Slik går hullet
              </Text>
              <View
                accessibilityRole="list"
                style={[
                  styles.steps,
                  {
                    backgroundColor: colors.primarySoft,
                    // Sollys (#2252): flaten er hvit der, så kanten bærer boksen.
                    borderWidth: hole.borderW > 1 ? hole.borderW : 0,
                    borderColor: colors.border,
                  },
                ]}
                testID="wolf-flow-steps"
              >
                {WOLF_FLOW_STEPS.map((step, index) => (
                  <View key={step} style={styles.step} accessible accessibilityLabel={`${index + 1}. ${step}`}>
                    <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.stepNumber, { color: colors.primary }]}>{`${index + 1}.`}</Text>
                    <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.body, styles.stepText]}>{step}</Text>
                  </View>
                ))}
              </View>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.muted, styles.small]}>{WOLF_FLOW_HINT}</Text>
            </>
          )}
          {state.choiceTexts.stakeLine ? (
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted} testID="wolf-stake-line">
              {state.choiceTexts.stakeLine}
            </Text>
          ) : null}

          {state.partnerOptions.map((option) => (
            <ChoiceButton
              key={option.userId}
              testID={`wolf-partner-${option.userId}`}
              title={`Partner: ${option.name}`}
              aside={option.standing}
              accessibilityLabel={option.accessibilityLabel}
              subtitle={state.choiceTexts.partnerSubtitle}
              current={isCurrent('partner', option.userId)}
              disabled={saving}
              onPress={() => void submit('partner', option.userId)}
            />
          ))}

          <ChoiceButton
            testID="wolf-lone"
            title="Lone Wolf"
            subtitle={state.choiceTexts.loneSubtitle}
            current={isCurrent('lone', null)}
            accent
            disabled={saving}
            onPress={() => void submit('lone', null)}
          />
          <ChoiceButton
            testID="wolf-blind"
            title="Blind Wolf"
            subtitle={state.choiceTexts.blindSubtitle}
            current={isCurrent('blind', null)}
            accent
            disabled={saving}
            onPress={() => void submit('blind', null)}
          />
          {changeOpen ? (
            <Tap
              onPress={() => {
                // Ulven nøyer seg med valget som gjelder: en feil gjelder ikke lenger.
                dismissUnsavedChoices(gameId, holeNumber, 'wolf');
                setChanging(false);
              }}
              disabled={saving}
              style={styles.link}
              accessibilityRole="button"
              testID="wolf-keep"
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.linkText, { color: colors.primary }]}>
                {WOLF_CHANGE_TEXT.keep}
              </Text>
            </Tap>
          ) : null}
        </View>
      ) : null}

      {error ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.error} testID="wolf-error">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function ChoiceButton({
  testID,
  title,
  aside = null,
  accessibilityLabel,
  subtitle,
  accent = false,
  current = false,
  disabled,
  onPress,
}: {
  testID: string;
  title: string;
  /** Stillingen til høyre på knappen («1. · 14 p»), eller `null`. */
  aside?: string | null;
  accessibilityLabel?: string;
  subtitle?: string | null;
  accent?: boolean;
  /** Valget som gjelder nå, når ulven endrer det. */
  current?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, hole, ui } = useTheme();
  return (
    <Tap
      style={[
        styles.choice,
        {
          backgroundColor: current ? colors.chosenFill : colors.bg,
          borderColor: current ? colors.primary : accent ? colors.accent : colors.border,
          // Temaets kant: 3 i sollys (#2252), ellers 1. Én tykkere når valgt.
          borderWidth: current ? hole.borderW + 1 : hole.borderW,
        },
        disabled && styles.choiceDisabled,
      ]}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: current }}
      accessibilityLabel={
        current ? `${accessibilityLabel ?? [title, subtitle].filter(Boolean).join('. ')}. ${WOLF_CHANGE_TEXT.current}` : accessibilityLabel
      }
      testID={testID}
    >
      <View style={styles.choiceBody}>
        <View style={styles.choiceTitleRow}>
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.body, styles.choiceTitle]}>{title}</Text>
          {aside ? <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.muted, styles.tabular]}>{aside}</Text> : null}
        </View>
        {subtitle ? (
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.muted, current && { color: colors.text }]}>{subtitle}</Text>
        ) : null}
      </View>
      {current ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.current, { color: colors.text }]}>
          {WOLF_CHANGE_TEXT.current}
        </Text>
      ) : null}
    </Tap>
  );
}

const styles = StyleSheet.create({
  choices: { gap: 8 },
  tag: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontFamily: FONTS.sansSemiBold,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  small: { fontSize: 13 },
  steps: { borderRadius: 12, padding: 12, gap: 6 },
  step: { flexDirection: 'row', gap: 8 },
  stepNumber: { fontSize: 14, fontFamily: FONTS.sansSemiBold, minWidth: 16 },
  stepText: { flex: 1, fontSize: 14, lineHeight: 20 },
  choiceBody: { flex: 1, gap: 2 },
  choiceTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  choiceTitle: { flex: 1 },
  current: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  link: { minHeight: TAP, alignSelf: 'flex-start', justifyContent: 'center' },
  linkText: { fontSize: 14, fontFamily: FONTS.sansMedium, textDecorationLine: 'underline' },
  tabular: { fontVariant: ['tabular-nums'] },
  choice: {
    minHeight: TAP + 12,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  choiceDisabled: { opacity: 0.4 },
});
