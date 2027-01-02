// #2262: stempelet på et levert scorekort og linjene under det.
//
// #2385 la begge på designlerretet (`Scorekort-forslag`), identisk:
// - **Stempelet** (`ScorecardStampMark`) er en sirkel på 116 pt som ligger
//   over scorekortets nedre høyre hjørne, rotert −12°, med dobbel ring i
//   skoggrønt blekk (75 % dekning) og en nesten hvit flate (86 %). Linjene er
//   klubbnavnet (eller «TØRNY» når banen ikke har noe), «SIGNERT» og datoen i
//   designets korte form («27.09 · 14:32», den delte `formatStampDate`).
//   Skjermleseren får den lange formen («27. september 2026 kl. 14:32»).
// - **Sjekklista** (`ScorecardStatusList`) står til venstre under kortet.
//   «Signert av deg, …» først; et steg som er gjort, har en blekgrønn skive
//   med hake, og et steg som gjenstår (godkjenning som venter, resultatet som
//   ikke er låst ennå), har en stiplet sirkel (`DashedRing`, designets
//   mønster). Merkene er dekor: teksten sier det samme til skjermleseren.
//
// **Stempelet dekker aldri poengsummen (K8-10, #3042).** Stempelet og summene
// nederst står begge forankret til høyre, så et kort med «Poeng» i summene fikk
// stempelet rett over «Poeng» og tallet, på alle bredder. Når kortet viser
// poeng, står stempelet derfor flyttet til venstre for poengkolonnen
// (`stampShift`); uten poeng står det som i designet. «SIGNERT» krymper til det
// passer i ringen i stedet for å brytes midt i ordet med største tekst (K8-4).
//
// Skoggrønt (`primary`), ikke gull: gull er seier i Tørny, og et levert kort er
// ikke en seier. Hvilke linjer som vises, avgjør den delte
// `resolveScorecardStamp`; her blir de bare tekst.
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { approvalPending, type ScorecardStamp as Stamp } from '../../../../../lib/scorecard/scorecardStamp';
import { formatSignedAt, formatStampDateLocal } from '../../lib/display';
import { DISC_TEXT_CAP, FONTS, fraunces, useTheme, withAlpha } from '../../theme';
import { DashedRing, HakeIcon } from '../icons/Icons';

/**
 * Stempelets ytre diameter. Designet er 112 pt innenfor rammen på 2 pt (CSS
 * teller rammen utenpå), altså 116 pt i alt.
 */
const STAMP = 116;
const STAMP_ANGLE = '-12deg';
/** Den indre ringen: 4 pt luft innenfor den ytre, og 1,5 pt strek. */
const INNER_INSET = 4;
/** Ordet øverst i stempelet når banen ikke har noe klubbnavn. */
export const STAMP_FALLBACK_CLUB = 'TØRNY';

/**
 * Poengkolonnen i summene (`ScorecardTotals`) er like bred som den bredeste av
 * «Poeng» (Inter 600, 12 pt: 37,0 pt) og totalen (Fraunces 600, 30 pt, to siffer:
 * 34–37 pt), målt med fontfilene. Begge følger tekststørrelsen.
 */
const POINTS_COLUMN = 37;
/**
 * Stempelet står 18 pt fra kortets høyrekant (`ScorecardGrid` sin `overlay`),
 * poengkolonnen 16 pt (kortets 10 + summenes 6). Luften som skal stå igjen
 * mellom sirkelen og kolonnen, i tillegg til de to punktene.
 */
const POINTS_AIR = 8;

/**
 * Hvor langt til venstre stempelet flyttes (i pt) så det ikke dekker
 * poengkolonnen i summene. 0 når kortet ikke viser poeng: da dekker stempelet
 * ingenting, og plasseringen er som i designet (#2262, #2385).
 */
export function stampShift({ pointsShown, fontScale }: { pointsShown: boolean; fontScale: number }): number {
  if (!pointsShown) return 0;
  return Math.ceil(POINTS_COLUMN * Math.max(fontScale, 1)) + POINTS_AIR;
}

export interface StampCopy {
  signedBy: string;
  approval: string | null;
  lock: string;
}

/** Linjene i sjekklista under stempelet. `ownerFullName` er kortets eier. */
export function stampCopy(stamp: Stamp, ownerFullName: string | null): StampCopy {
  const signedBy =
    stamp.signedBy.kind === 'self'
      ? ownerFullName
        ? `Signert av deg, ${ownerFullName}`
        : 'Signert av deg'
      : stamp.signedBy.fullName
        ? `Signert av ${stamp.signedBy.fullName}`
        : 'Signert av en annen spiller';

  const approval = (() => {
    switch (stamp.approval.kind) {
      case 'marker':
        return `Markør: ${stamp.approval.name} har godkjent`;
      case 'organizer':
        return 'Godkjent av arrangøren';
      case 'approved':
        return 'Godkjent';
      case 'pending':
        return 'Venter på at noen i flighten godkjenner';
      // #3174: de andre i flighten er gjester, og en gjest godkjenner aldri.
      case 'pending_no_peer':
        return 'Venter på godkjenning';
      // #2712: simulatorligaens markør står som regel utenfor flighten.
      case 'league_marker':
        return 'Godkjent av markøren';
      case 'league_marker_pending':
        return 'Venter på at markøren godkjenner';
      case 'none':
        return null;
    }
  })();

  return {
    signedBy,
    approval,
    lock: stamp.locked
      ? 'Resultatet er låst'
      : stamp.leagueMarker
        ? // #2712: markørens ja avslutter flighten; ingen arrangør låser den.
          'Runden teller når markøren har godkjent'
        : 'Arrangøren låser resultatet når alle har levert',
  };
}

/**
 * Det runde stempelet. Det ligger over scorekortets nedre høyre hjørne
 * (`ScorecardGrid` sin `overlay`), og er ett skjermleser-element.
 */
export function ScorecardStampMark({
  stamp,
  clubName,
  clearOfPoints = false,
}: {
  stamp: Stamp;
  /** Banens klubb, når den har et navn; ellers står «TØRNY». */
  clubName?: string | null;
  /** Kortet viser «Poeng» i summene: stempelet flyttes så det ikke dekker dem (K8-10). */
  clearOfPoints?: boolean;
}) {
  const { colors, ui } = useTheme();
  const { fontScale } = useWindowDimensions();
  const shift = stampShift({ pointsShown: clearOfPoints, fontScale });
  const ink = { color: colors.primary };
  const ring = withAlpha(colors.primary, 0.75);
  const signedAt = formatSignedAt(stamp.signedAt);
  const date = formatStampDateLocal(stamp.signedAt);
  return (
    <View
      style={[
        styles.stamp,
        { borderColor: ring, backgroundColor: withAlpha(colors.surface, 0.86) },
        // Først flyttingen, så vinkelen: stempelet glir rett til venstre.
        shift > 0 ? { transform: [{ translateX: -shift }, { rotate: STAMP_ANGLE }] } : null,
      ]}
      accessible
      accessibilityLabel={['Signert', signedAt?.replace(' · ', ' kl. ')].filter(Boolean).join(', ')}
      testID="scorecard-stamp"
    >
      {/* Designets 4 pt hvite bånd innenfor rammen, og så den indre ringen. */}
      <View style={[styles.band, { borderColor: colors.surface }]} />
      <View style={[styles.innerRing, { borderColor: ring }]} />
      <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.club, ink]} numberOfLines={1}>
        {(clubName?.trim() || STAMP_FALLBACK_CLUB).toUpperCase()}
      </Text>
      <Text
        maxFontSizeMultiplier={DISC_TEXT_CAP}
        style={[styles.signed, ink]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        testID="scorecard-stamp-signed"
      >
        SIGNERT
      </Text>
      {date ? (
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.date, ui.num, ink]} testID="scorecard-stamp-date">
          {date}
        </Text>
      ) : null}
    </View>
  );
}

/** Sjekklista under kortet: hvem som signerte, godkjenningen og låsingen. */
export function ScorecardStatusList({
  stamp,
  ownerFullName,
  style,
}: {
  stamp: Stamp;
  ownerFullName: string | null;
  /** Plasseringen der lista står et annet sted enn under kortet (godkjenningen, #2577). */
  style?: StyleProp<ViewStyle>;
}) {
  const copy = stampCopy(stamp, ownerFullName);
  return (
    <View style={[styles.checklist, style]} testID="scorecard-stamp-section">
      <StatusLine done text={copy.signedBy} testID="scorecard-signed-by" />
      {copy.approval ? (
        <StatusLine
          done={!approvalPending(stamp.approval)}
          text={copy.approval}
          testID="scorecard-approval"
        />
      ) : null}
      <StatusLine done={stamp.locked} text={copy.lock} testID="scorecard-lock" />
    </View>
  );
}

/** Én linje i sjekklista: hake i blekgrønt når steget er gjort, stiplet sirkel ellers. */
function StatusLine({ done, text, testID }: { done: boolean; text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.statusLine} testID={testID}>
      <View
        style={[
          styles.mark,
          done ? { backgroundColor: colors.primarySoft } : null,
        ]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID={`${testID}-${done ? 'done' : 'pending'}`}
      >
        {done ? (
          <HakeIcon color={colors.primary} size={14} strokeWidth={2.4} />
        ) : (
          <DashedRing color={colors.scoreUnsetFg} />
        )}
      </View>
      <Text style={[styles.lineText, { color: done ? colors.text : colors.muted }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stamp: {
    width: STAMP,
    height: STAMP,
    borderRadius: STAMP / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: STAMP_ANGLE }],
  },
  band: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: STAMP / 2,
    borderWidth: INNER_INSET,
  },
  innerRing: {
    position: 'absolute',
    top: INNER_INSET,
    left: INNER_INSET,
    right: INNER_INSET,
    bottom: INNER_INSET,
    borderRadius: STAMP / 2,
    borderWidth: 1.5,
  },
  // Linjehøydene er nettleserens avrundede `normal` for hver størrelse.
  club: {
    fontSize: 9,
    lineHeight: 11,
    fontFamily: FONTS.sansSemiBold,
    letterSpacing: 1.8,
    maxWidth: STAMP - 24,
  },
  // «SIGNERT» er 101 pt bredt (med bokstavavstanden) og får 104 inne i ringene.
  // Med største tekst krymper det til det passer, i stedet for å brytes (K8-4).
  signed: { ...fraunces(600, 20, 25), letterSpacing: 1.2, maxWidth: STAMP - 12 },
  date: { fontSize: 10, lineHeight: 12, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  // Designet: 30 pt under kortet (stempelet stikker 34 ned) og 16 pt fra kanten.
  checklist: { gap: 8, marginTop: 22, marginHorizontal: -4 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: FONTS.sans },
});
