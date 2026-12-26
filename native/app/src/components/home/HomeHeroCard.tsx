// #2254: heltekortet på Hjem — det store skoggrønne kortet for runden du er
// midt i.
//
// Kortet tegner bare det `buildHeroModel` svarer (`lib/homeHero.ts`); det
// regner ingenting selv. Uten modell (bundelen er aldri hentet, og nettet er
// borte) står navn, bane og «Åpne runden →», og ringen og plassen kommer når
// bundelen er på plass.
//
// #2385 la kortet på designlerretet (`Hjem-forslag`): toppen er én rad med
// salvieprikken og «PÅGÅR NÅ» til venstre og «navn · bane» til høyre, ringen
// er 96 pt, og kortet har en tydelig skygge. Hjem v2 (#2385, den strenge
// lista): kortet slutter med knappen (tavla nås fra spillets side), «PÅGÅR NÅ»
// og «HULL» står i designets varme krem, og tallene er proporsjonale.
//
// **Skjermleseren.** Kortet er ikke ett stort trykkfelt: da ville VoiceOver
// lest det som én knapp, og ringen og knappene inni ville forsvunnet. Toppen
// (navn og bane) er knappen som åpner runden. Ringen er et bilde med egen
// etikett, og knappene er egne knapper. Midtpartiet kan fortsatt trykkes på
// (seende brukere treffer kortet hvor som helst), men er ikke et eget element
// for skjermleseren.
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import type { HomeCard } from '../../data/homeList';
import { ACTIVE_CARD_LABELS, LEAGUE_MARKER_STATE } from '../../lib/display';
import {
  HOME_TEXT,
  approvalsLine,
  continueOnHole,
  holesPlayedLine,
  placeLine,
  ringNextLabel,
  standingDetail,
  unplacedDetail,
} from '../../lib/homeCopy';
import type { HeroModel } from '../../lib/homeHero';
import { DISC_TEXT_CAP, FONTS, PILL, fraunces, heroShadow, interLine, TAP, useTheme } from '../../theme';
import { HoleRing } from '../icons/Icons';
import { LineText, useWrappingRow } from '../LineText';

export interface HomeHeroCardProps {
  card: HomeCard;
  /** `null` når bundelen ikke finnes på enheten ennå. */
  model: HeroModel | null;
  onOpenGame: () => void;
  /** `gameId` er satt når hullet ligger i den andre halvdelen (#2752). */
  onHole: (holeNumber: number, gameId?: string) => void;
  onSubmit: (gameId?: string) => void;
  onApprove: () => void;
}

export function HomeHeroCard({
  card,
  model,
  onOpenGame,
  onHole,
  onSubmit,
  onApprove,
}: HomeHeroCardProps) {
  const { colors, ui, scheme } = useTheme();
  const wrap = useWrappingRow();
  const ink = { color: colors.onStrong };
  // Samme dom som modellen: «åpne runden» betyr at appen ikke kan love mer enn
  // spillets side (stengt spill, ikke i rosteret, eller en bundel som ennå ikke
  // sier at runden er i gang). Da står verken ring eller plass. Unntaket er teksten
  // om et oppsett appen ikke kjenner (#3209): den må stå også uten føringsknapp.
  const playable = model !== null && (model.action?.kind !== 'open' || model.match !== null);

  return (
    <View testID="home-hero">
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surfaceStrong, boxShadow: heroShadow(scheme) },
        ]}
        testID={`home-hero-card-${card.gameId}`}
      >
        <Tap
          onPress={onOpenGame}
          accessibilityRole="button"
          accessibilityLabel={[HOME_TEXT.inProgress, card.name, card.courseName]
            .filter(Boolean)
            .join(', ')}
          style={[styles.head, wrap.row]}
          // Raden er én tekstlinje høy; slakken gir den 44 pt å treffe på.
          hitSlop={HEAD_SLOP}
          testID="home-hero-open"
        >
          <View style={styles.kickerRow}>
            <View style={[styles.liveDot, { backgroundColor: colors.live }]} />
            <Text style={[styles.kicker, { color: colors.onStrongWarm }]}>{HOME_TEXT.inProgress}</Text>
          </View>
          <LineText style={[styles.where, ink, wrap.text]} testID="home-hero-where">
            {[card.name, card.courseName].filter(Boolean).join(' · ')}
          </LineText>
        </Tap>

        {playable ? (
          <Tap
            onPress={onOpenGame}
            accessible={false}
            style={[styles.middle, wrap.row]}
            testID="home-hero-middle"
          >
            <Ring
              model={model}
              color={colors.onStrong}
              kickerColor={colors.onStrongWarm}
              arcColor={colors.live}
            />
            <View style={wrap.row ? styles.standingWraps : styles.standing} testID="home-hero-standing">
              <Standing model={model} />
            </View>
          </Tap>
        ) : null}

        <PrimaryAction
          model={model}
          onOpenGame={onOpenGame}
          onHole={onHole}
          onSubmit={onSubmit}
        />
      </View>

      {model && model.approvals > 0 ? (
        <Tap
          onPress={onApprove}
          accessibilityRole="button"
          style={[ui.banner, styles.approvals]}
          testID="home-hero-approvals"
        >
          <Text style={[ui.body, { color: colors.primary, fontFamily: FONTS.sansSemiBold }]}>
            {approvalsLine(model.approvals)}
          </Text>
        </Tap>
      ) : null}
    </View>
  );
}

/** Ringen med hullet du skal til, eller hvor mange du har spilt når alt er tastet. */
function Ring({
  model,
  color,
  kickerColor,
  arcColor,
}: {
  model: HeroModel;
  color: string;
  /** «HULL» i designets varme krem (#2385). */
  kickerColor: string;
  arcColor: string;
}) {
  const next = model.action?.kind === 'hole' ? model.action.holeNumber : null;
  const label =
    next !== null
      ? ringNextLabel(next, model.holeCount, model.played)
      : holesPlayedLine(model.played, model.holeCount);
  return (
    <View
      style={styles.ring}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      testID="home-hero-ring"
    >
      <HoleRing
        color={color}
        arcColor={arcColor}
        fraction={model.played / model.holeCount}
        size={RING_SIZE}
        testID="home-hero-ring-svg"
      />
      <View style={styles.ringCenter}>
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.ringKicker, { color: kickerColor }]}>
          {next !== null ? HOME_TEXT.holeKicker : HOME_TEXT.playedKicker}
        </Text>
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.ringNumber, { color }]} testID="home-hero-ring-number">
          {next ?? model.played}
        </Text>
      </View>
    </View>
  );
}

/** Plassen og linja under, eller hvor mange hull som er spilt uten plass. */
function Standing({ model }: { model: HeroModel }) {
  const { colors } = useTheme();
  const ink = { color: colors.onStrong };
  if (model.match) {
    // #3199: i en minicup er det matchen din som teller. #3209: i Byttelag er det plassen.
    return (
      <>
        <Text maxFontSizeMultiplier={MATCH_TEXT_CAP} style={[model.match.place ? styles.matchPlace : styles.match, ink]} testID="home-hero-match">
          {model.match.title}
        </Text>
        {model.match.sub ? (
          <Text style={[styles.detail, ink]} testID="home-hero-match-detail">
            {model.match.sub}
          </Text>
        ) : null}
      </>
    );
  }
  if (!model.standing || !model.unit) {
    // Uten neste hull sier ringens etikett alt det samme, så linja skjules for
    // skjermleseren i stedet for å bli lest to ganger.
    const echoesRing = model.action?.kind !== 'hole';
    return (
      <Text
        style={[styles.detail, ink]}
        accessibilityElementsHidden={echoesRing}
        importantForAccessibility={echoesRing ? 'no-hide-descendants' : 'auto'}
        testID="home-hero-played"
      >
        {holesPlayedLine(model.played, model.holeCount)}
      </Text>
    );
  }
  if (model.leagueFlight || model.standing.fieldSize === 1) {
    // #2712, #2850 (eieren 12.11): i en ligaflight er det ingen plass å vise,
    // bare poengene. #3199: det samme når du er alene i runden.
    return (
      <Text style={[styles.detail, ink]} testID="home-hero-detail">
        {unplacedDetail(model.standing, model.unit, model.holeCount)}
      </Text>
    );
  }
  const leads = model.standing.rank === 1;
  const detail = standingDetail(model.standing, model.unit);
  return (
    <>
      <View style={styles.placeRow}>
        {leads ? (
          <View
            style={[styles.gold, { backgroundColor: colors.accent }]}
            testID="home-hero-gold"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        <Text style={[styles.place, ink]} testID="home-hero-place">
          {placeLine(model.standing)}
        </Text>
      </View>
      <Text
        style={[styles.detail, ink]}
        // Komma, ikke «·»: VoiceOver leser midtpunktet høyt.
        accessibilityLabel={detail.split(' · ').join(', ')}
        testID="home-hero-detail"
      >
        {/* Én del per linje, som i designet. */}
        {detail.split(' · ').join('\n')}
      </Text>
    </>
  );
}

function PrimaryAction({
  model,
  onOpenGame,
  onHole,
  onSubmit,
}: {
  model: HeroModel | null;
  onOpenGame: () => void;
  /** `gameId` er satt når hullet ligger i den andre halvdelen (#2752). */
  onHole: (holeNumber: number, gameId?: string) => void;
  onSubmit: (gameId?: string) => void;
}) {
  const { colors } = useTheme();

  if (model && model.action === null) {
    // Levert, til godkjenning eller trukket: etiketten, ingen knapp.
    return (
      <View style={[styles.stateBadge, { borderColor: colors.onStrong }]} testID="home-hero-state">
        <Text style={[styles.stateText, { color: colors.onStrong }]}>
          {model.leagueMarkerLabel
            ? LEAGUE_MARKER_STATE[model.state]
            : ACTIVE_CARD_LABELS[model.state]}
        </Text>
      </View>
    );
  }
  const action = model?.action ?? ({ kind: 'open' } as const);

  const [label, onPress] =
    action.kind === 'hole'
      ? [continueOnHole(action.holeNumber), () => onHole(action.holeNumber, action.gameId)]
      : action.kind === 'submit'
        ? [HOME_TEXT.submit, () => onSubmit(action.gameId)]
        : [HOME_TEXT.openRound, onOpenGame];

  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.button, { backgroundColor: colors.onStrong }]}
      testID="home-hero-cta"
    >
      <Text style={[styles.buttonText, { color: colors.surfaceStrong }]}>
        {label}
      </Text>
    </Tap>
  );
}

/** Ringen er 96 pt ytterst (radius 44, strek 8), i en boks på 104 som i designet. */
const RING_SIZE = 96;
const RING_BOX = 104;

/** Toppraden er rundt 15 pt høy; 15 pt over og under gir 44 pt å treffe på. */
const HEAD_SLOP = { top: 15, bottom: 15 };

/** Setningen om matchen er stor fra før; over dette fyller den kortet. */
const MATCH_TEXT_CAP = 1.5;

const styles = StyleSheet.create({
  card: { borderRadius: 22, padding: 18, gap: 14, marginTop: 8 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  kicker: {
    fontSize: 12,
    fontFamily: FONTS.sansSemiBold,
  },
  where: { flexShrink: 1, fontSize: 12, fontFamily: FONTS.sans, opacity: 0.85 },
  middle: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  ring: { width: RING_BOX, height: RING_BOX, alignItems: 'center', justifyContent: 'center' },
  ringCenter: { position: 'absolute', alignItems: 'center' },
  // Designet: «HULL» 10 pt i nettleserens linje (12), og «8» på 40 med linje 1.
  ringKicker: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  ringNumber: {
    ...fraunces(600, 40, 40),
  },
  standing: { flex: 1, gap: 8 },
  // Med stor skrift: ved siden av ringen når plassen får rom der, ellers på egen linje.
  standingWraps: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%', gap: 8 },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gold: { width: 14, height: 14, borderRadius: 7 },
  // Designet: 26 pt med linje 1,1, og proporsjonale tall i begge linjene.
  place: {
    ...fraunces(500, 26, 28.6),
  },
  // Matchen er en setning og kan gå over to linjer, så den er mindre enn plassen.
  match: { ...fraunces(500, 20, 25, { multiline: true }) },
  // Plassen i Byttelag: som `place`, men «Delt 3. plass» kan gå over to linjer.
  matchPlace: { ...fraunces(500, 26, 28.6, { multiline: true }) },
  // To linjer Inter 13 med nettleserens `normal` (16) mellom dem, som i designet.
  detail: {
    ...interLine(13, 16, { multiline: true }),
    fontFamily: FONTS.sans,
    opacity: 0.9,
  },
  // Pille på 52 pt, som hovedknappen i designet for Hjem og i startbilletten.
  button: {
    minHeight: 52,
    borderRadius: PILL,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 16, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  stateBadge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  stateText: { fontSize: 14, fontFamily: FONTS.sansSemiBold },
  // Inni hero-kortet: mindre hjørner enn kortet rundt (nestet radius), så
  // raden beholder sine 10 når `ui.banner` går til 16 (#2716).
  approvals: { minHeight: TAP, justifyContent: 'center', borderRadius: 10 },
});
