// native/app/src/components/create/RegistrationChoice.tsx
// #2840 del 4: «Hvordan får dere spillere?» øverst i spillersteget for en kompisrunde.
//
// Tegningen v3.1, «4. Påmeldingsvalget i «Opprett spill»» (rammene createTeam og
// createApproval), og nettets steg 4 (`PlayerSourceChoice` og `RegistrationSection`
// med `part="type"`):
//  - tre kort med tittel og en linje under,
//  - bryteren «Slipp venner direkte inn» når «De ber om plass» er valgt,
//  - «Hva melder man på?» med Individuelt og Lag, bare for formater med lag,
//  - merknaden når arrangøren går av lista (`organiserStartsOnRoster`).
//
// #3097 tillegg 5: som steg 3 står valget som én sammenfoldet linje, «Påmelding»,
// med det valgte kortet som verdi; et trykk åpner de tre kortene på stedet.
// Bryteren og «Individuelt / Lag» står under linja, i samme kort, så de som
// gjelder står synlige uten et trykk. «Individuelt / Lag» er én segmentkontroll.
//
// Komponenten avgjør ingenting selv. Skjermen gir den valgene slik de lagres
// (`resolveRegistration`), og om merknaden skal stå.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import type { RegistrationMode } from '../../../../../lib/games/registration';
import {
  REGISTRATION_MODE_CARDS,
  REGISTRATION_MODES,
  REGISTRATION_TEXT,
  REGISTRATION_TYPE_LABELS,
  REGISTRATION_TYPES,
  type AppRegistrationType,
} from '../../lib/registrationCopy';
import { FONTS, interLine, useTheme, TITLE_TEXT_CAP } from '../../theme';
import { DesignSwitch, listSwitchOffColor } from '../DesignSwitch';
import { FoldLine } from './FoldLine';
import { Note } from './primitives';
import { SegmentedControl } from './SegmentedControl';

export function RegistrationChoice({
  mode,
  type,
  letFriendsSkipGate,
  supportsTeams,
  organiserOffRoster,
  onMode,
  onType,
  onLetFriendsSkipGate,
  subtitle = null,
}: {
  mode: RegistrationMode;
  type: AppRegistrationType;
  letFriendsSkipGate: boolean;
  /** `gameModeSupportsTeams` for det valgte formatet. Uten lag står ikke «Hva melder man på?». */
  supportsTeams: boolean;
  /** Arrangøren står ikke på lista (lagpåmelding via lenken). */
  organiserOffRoster: boolean;
  onMode: (mode: RegistrationMode) => void;
  onType: (type: AppRegistrationType) => void;
  onLetFriendsSkipGate: (value: boolean) => void;
  /** #3097 PR 5: linja under tittelen, som nettets undertekst på steg 4. */
  subtitle?: string | null;
}) {
  const { colors, scheme, ui } = useTheme();
  const [open, setOpen] = useState(false);

  const cardStyle = (active: boolean) => [
    styles.card,
    active
      ? { backgroundColor: colors.primarySoft, borderColor: colors.primary, ...styles.cardActive }
      : { backgroundColor: colors.surface, borderColor: colors.border },
  ];

  return (
    <View testID="create-registration">
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={ui.title}>{REGISTRATION_TEXT.sourceTitle}</Text>
      {subtitle ? (
        <Text style={[styles.subtitle, { color: colors.muted }]} testID="create-step-subtitle">
          {subtitle}
        </Text>
      ) : null}

      <View style={[ui.banner, styles.panel]} testID="create-registration-card">
        <FoldLine
          label={REGISTRATION_TEXT.summaryLabel}
          testID="create-registration-line"
          valueTestID="create-registration-value"
          valueText={REGISTRATION_MODE_CARDS[mode].title}
          open={open}
          onToggle={() => setOpen((current) => !current)}
        >
          <View style={styles.stack} accessibilityRole="radiogroup">
            {REGISTRATION_MODES.map((option) => {
              const active = option === mode;
              const card = REGISTRATION_MODE_CARDS[option];
              return (
                <View key={option} style={cardStyle(active)}>
                  <Tap
                    testID={`create-registration-${option}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active, checked: active }}
                    accessibilityLabel={`${card.title}. ${card.hint}`}
                    onPress={() => onMode(option)}
                    style={styles.cardPress}
                  >
                    <Text style={[styles.cardTitle, { color: colors.text }]}>{card.title}</Text>
                    <Text style={[styles.cardHint, { color: colors.muted }]}>{card.hint}</Text>
                  </Tap>
                </View>
              );
            })}
          </View>
        </FoldLine>

        {mode === 'manual_approval' ? (
          <View style={styles.toggle} testID="create-registration-friends">
            <View style={styles.toggleText}>
              <Text style={[styles.toggleTitle, { color: colors.text }]}>{REGISTRATION_TEXT.friendsSkipTitle}</Text>
              <Text style={[styles.cardHint, { color: colors.muted }]}>{REGISTRATION_TEXT.friendsSkipHint}</Text>
            </View>
            <DesignSwitch
              testID="create-registration-friends-switch"
              value={letFriendsSkipGate}
              disabled={false}
              onValueChange={onLetFriendsSkipGate}
              label={REGISTRATION_TEXT.friendsSkipTitle}
              onColor={colors.primary}
              offColor={listSwitchOffColor(colors, scheme)}
            />
          </View>
        ) : null}

        {supportsTeams ? (
          <View style={styles.what}>
            <Text style={[styles.whatLabel, { color: colors.text }]} testID="create-registration-what">
              {REGISTRATION_TEXT.whatLegend}
            </Text>
            <SegmentedControl<AppRegistrationType>
              role="radio"
              testID="create-registration-type"
              value={type}
              onChange={onType}
              options={REGISTRATION_TYPES.map((option) => ({
                value: option,
                label: REGISTRATION_TYPE_LABELS[option],
                testID: `create-registration-type-${option}`,
              }))}
            />
          </View>
        ) : null}
      </View>

      {organiserOffRoster ? (
        <Note testID="create-registration-organiser-note">{REGISTRATION_TEXT.organiserOffRoster}</Note>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Nettets undertekst: 13 pt dempet, 4 under tittelen.
  subtitle: { ...interLine(13, 17), marginTop: 4 },
  // Samme kort som steg 3: 16 fra kanten (trinnet har 20), 14 inni, 14 mellom linjene.
  panel: { marginTop: 12, marginHorizontal: -4, gap: 14 },
  stack: { gap: 8 },
  // `.opt`: 16 i hjørnene, 12/14 inni, minst 68 høy, 1 pt kant, valgt 2 pt skog på lys grønn.
  card: { borderRadius: 16, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 14, minHeight: 68 },
  // Kanten blir 1 pt tykkere når kortet velges; luften inni krymper like mye, så kortet står stille.
  cardActive: { borderWidth: 2, paddingVertical: 11, paddingHorizontal: 13 },
  cardPress: { flexGrow: 1, justifyContent: 'center', gap: 2 },
  cardTitle: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold },
  cardHint: { ...interLine(13, 17.5, { multiline: true }), fontFamily: FONTS.sans },
  // `.toggle`: minst 44 høy, 12 mellom teksten og bryteren.
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleText: { flex: 1, gap: 2 },
  toggleTitle: { ...interLine(15, 19), fontFamily: FONTS.sansSemiBold },
  // Etiketten over segmentene: 13 halvfet, som linjenes etiketter.
  what: { gap: 6 },
  whatLabel: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
});
