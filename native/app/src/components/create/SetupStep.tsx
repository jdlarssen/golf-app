// native/app/src/components/create/SetupStep.tsx
// Native N6a (#1854, #2753): reglene for runden. #3097 PR 3: formatets eget
// oppsett står på steg 2, under det valgte formatet (`FormatStep`), og ikke
// lenger som et eget steg.
//
// Feltene her er nøyaktig de `modeValidators` faktisk leser, og ikke ett til:
// et felt uten mottaker i den delte byggeren ville sett ut som en innstilling
// og vært pynt. Derfor er de modus-spesifikke feltene en switch på slug og
// ikke ett langt skjema.
//
// **Delene (#3097 PR 2).** Formatets eget oppsett står på steget. Handicap,
// «Under runden», sideturneringen, kontingenten og premiene står i hvert sitt
// bunn-ark på «Klar?», som på nettet; arket viser samme komponent med bare sin
// del (`sections`). Navnet står på invitasjonskortet der.
//
// De to talltekstene (HCP-andel, kroner per enhet) bæres som RÅTEKST fra
// skjermen. Et halvskrevet «1» i et felt som skal bli «100» er en gyldig
// mellomtilstand for arrangøren, men ville vært et gyldig TALL for
// validatoren — så teksten eier feltet, og tallet utledes først ved
// publisering.
import { isStablefordFamily } from '../../../../../lib/scoring/modes/types';
import { settlementUnitKeyFor } from '../../../../../lib/scoring/settlement';
import { SHOW_SETTLEMENT_IN_APP } from '../../../../../lib/launchRules';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  ALLOWANCE_TEXT,
  BRUTTO_HELPER,
  hasHcpAllowanceField,
} from '../../lib/allowanceCopy';
import type { AppGameMode } from '../../lib/appFormats';
import {
  NASSAU_SETUP_TEXT,
  PATSOME_TEXT,
  SHAMBLE_TEXT,
  SKINS_SETUP_TEXT,
  START_HOLE_NOTE,
  TEAM_HANDICAP_TEXT,
  TEAM_SIZE_TEXT,
  WOLF_SETUP_TEXT,
  sumEquivalentText,
  teamSizeReason,
} from '../../lib/formatSetupCopy';
import {
  defaultHcpAllowancePct,
  defaultPatsomeFourballAllowancePct,
  defaultTeamHandicapPct,
  defaultTeamHandicapRule,
  offersNgfWeighting,
} from '../../../../../lib/games/formatSetupDefaults';
import { showsStartHoleNote } from '../../../../../lib/games/startHoleNote';
import type { StartType } from '../../../../../lib/games/startType';
import { TEAM_FORMAT_TEAM_SIZES } from '../../../../../lib/games/teamFormatLimits';
import { averagePctToSumPct, sumPctToAveragePct } from '../../../../../lib/games/teamHandicapUnit';
import { SETTLEMENT_TEXT } from '../../lib/settlementCopy';
import { alwaysShowsStandings, effectiveTeamSize, isScrambleFamily, withSlotHole, type ModeSetup } from '../../lib/wizardPayload';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { useStackedText } from '../../lib/useStackedText';
import { FeeAndPrizes, type FeeDraft } from './FeeAndPrizes';
import { FORMAT_LINE_TEXT } from '../../lib/formatStepCopy';
import { FoldLine } from './FoldLine';
import { ChoiceCards, Chips, Field, ToggleRow } from './primitives';
import { SegmentedControl } from './SegmentedControl';
import { FULL_ROUND, type HoleRange } from '../../../../../lib/scoring/holeSegment';
import { longestDriveWhenOn, sideTournamentNeedsContest } from '../../../../../lib/games/sideCategories';
import { SideHoleRow, SideHoleSheet, type SideHoleSlot } from './SideHolePicker';
import { SIDE_HOLE_TEXT, type SideHoleCategory } from '../../lib/createGameCopy';
import { SHEET_FIELDS } from '../../lib/readyCopy';

/** En del av oppsettet: steget viser `format`, hvert ark på «Klar?» én av de andre. */
export type SetupSection = 'format' | 'handicap' | 'duringRound' | 'side' | 'fee' | 'prizes';

/** Fellesfeltene, samlet så skjermen kan sende dem videre som én bit. */
export interface CommonSetup {
  name: string;
  requirePeerApproval: boolean;
  scoreVisibility: 'live' | 'reveal';
  sideTournamentEnabled: boolean;
  sideLdCount: 0 | 1 | 2;
  /** #3198: skjemaet satte lengste drive til 1, ikke arrangøren (`longestDriveForHoles`). */
  sideLdRaised: boolean;
  sideCtpCount: 0 | 1 | 2;
  /**
   * #2283: hullet for hver plass, `null` = ikke valgt. Plassene over antallet
   * leses aldri, så et senket antall trenger ikke å rydde lista.
   */
  sideLdHoles: (number | null)[];
  sideCtpHoles: (number | null)[];
}

/** Talltekstene som ikke kan bo i `ModeSetup` uten å miste mellomtilstanden. */
export interface SetupText {
  allowance: string;
  krPerUnit: string;
}

const COUNT_OPTIONS = (kind: 'ld' | 'ctp') =>
  ([0, 1, 2] as const).map((n) => ({
    value: n,
    label: String(n),
    testID: `create-side-${kind}-${n}`,
  }));

/**
 * Feltet under valgkortene i andel og lag-handicap (`Nyttspill-5-avansert-a`):
 * 12 pt fra kortene (6 fra gruppa pluss 6 her) og 6 mellom etikett og felt.
 * `Field` ville lagt 26 pt, siden etiketten har egen toppluft.
 */
function NestedField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const { ui } = useTheme();
  return (
    <View style={styles.nestedField}>
      <Text style={[ui.label, styles.nestedLabel]}>{label}</Text>
      {children}
      {hint ? <Text style={ui.muted}>{hint}</Text> : null}
    </View>
  );
}

/**
 * Et felt i kortet «Spilleregler»: etikett (13 halvfet, som linjene), feltet og
 * en forklaring under. `Field` har egen luft over; kortet har allerede
 * mellomrommet mellom linjene.
 */
function CardField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const { colors, ui } = useTheme();
  return (
    <View style={styles.cardField}>
      <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>
      {children}
      {hint ? <Text style={ui.muted}>{hint}</Text> : null}
    </View>
  );
}

export function SetupStep({
  mode,
  common,
  onCommon,
  setup,
  onSetup,
  text,
  onText,
  fee,
  onFee,
  sections = ['format'],
  playerCount = null,
  holeRange = FULL_ROUND,
  startType,
}: {
  /** #3198: hullene runden spiller; sideturneringen kan bare stå på dem. Utelatt = alle 18. */
  holeRange?: HoleRange;
  /** «Shotgun-start» fra banesteget: da ber ikke oppsettet om start på hull 1 (#3174). */
  startType?: StartType;
  /**
   * #3097: kompis-antallet fra steg 2. Satt → lagstørrelsene som ikke går opp,
   * står grå med grunnen («trenger 6»), som nettets `TeamSizeSelector`.
   */
  playerCount?: number | null;
  /** Delene som vises. Utelatt = formatets oppsett, som steget viser det. */
  sections?: readonly SetupSection[];
  mode: AppGameMode;
  common: CommonSetup;
  onCommon: (patch: Partial<CommonSetup>) => void;
  setup: ModeSetup;
  onSetup: (patch: Partial<ModeSetup>) => void;
  text: SetupText;
  onText: (patch: Partial<SetupText>) => void;
  /** #2749: kontingent og premiebord nederst i steget. */
  fee: FeeDraft;
  onFee: (patch: Partial<FeeDraft>) => void;
}) {
  const { colors, ui } = useTheme();
  const stacked = useStackedText();
  // Hvilken linje i «Spilleregler» som står åpen: bare én om gangen (#3097 tillegg 5).
  const [openLine, setOpenLine] = useState<string | null>(null);
  const toggleLine = (id: string) => setOpenLine((current) => (current === id ? null : id));
  // #2283: plassen hullarket er åpent for, eller `null`.
  const [holeSlot, setHoleSlot] = useState<SideHoleSlot | null>(null);
  const holesOf = (category: SideHoleCategory) =>
    category === 'longest_drive' ? common.sideLdHoles : common.sideCtpHoles;
  // Tegningen sperrer ikke hullet den andre plassen har; det flyttes hit
  // (`withSlotHole`).
  const pickHole = (slot: SideHoleSlot, hole: number | null) => {
    const next = withSlotHole(holesOf(slot.category), slot.position, hole);
    // Et hull til lengste drive gjør konkurransen til arrangørens egen.
    onCommon(
      slot.category === 'longest_drive' ? { sideLdHoles: next, sideLdRaised: false } : { sideCtpHoles: next },
    );
  };
  const holeRows = (category: SideHoleCategory, count: number, holes: readonly (number | null)[]) =>
    count > 0 ? (
      <View style={styles.holeRows}>
        {Array.from({ length: count }, (_, i) => i + 1).map((position) => (
          <SideHoleRow
            key={position}
            category={category}
            position={position}
            count={count}
            hole={holes[position - 1] ?? null}
            onPress={() => setHoleSlot({ category, position, count })}
          />
        ))}
      </View>
    ) : null;
  const sideSetup = {
    enabled: common.sideTournamentEnabled,
    ldCount: common.sideLdCount,
    ctpCount: common.sideCtpCount,
  };
  const sideHoleNote = (
    <Text style={[styles.sideHoleNote, { color: colors.muted }]} testID="create-side-hole-note">
      {SIDE_HOLE_TEXT.note}
    </Text>
  );
  const stablefordFamily = isStablefordFamily(mode);
  const pairReason = teamSizeReason(mode, 2, playerCount, (setup.stablefordTeamSize ?? 1) === 2);
  const scoringSetup = mode === 'wolf' ? WOLF_SETUP_TEXT : mode === 'skins' ? SKINS_SETUP_TEXT : null;
  // Om formatet spiller om penger, og i hvilken enhet, er den delte regelen
  // resultattavla også leser (#2221): skins sier «per skin», ikke «per poeng».
  // #2561: appen spør ikke om kroner per enhet ved lansering (rot-
  // `lib/launchRules.ts`), for noe format; oppgjøret settes på nettet.
  const wagerUnit = SHOW_SETTLEMENT_IN_APP ? settlementUnitKeyFor(mode) : null;
  // #2753 D3b: lagstørrelse og lag-handicap (scramble) som nettets
  // TeamSizeSelector og TeamHandicapField. Arrangøren skriver prosent av lagets
  // snitt; lagret verdi er prosent av summen (`teamHandicapUnit`).
  const teamSize = effectiveTeamSize(mode, setup);
  const sizes = (TEAM_FORMAT_TEAM_SIZES[mode] ?? []) as readonly (2 | 3 | 4)[];
  const defaultSumPct = isScrambleFamily(mode) ? (defaultTeamHandicapPct(mode, teamSize) ?? 0) : 0;
  const teamHandicapSumPct =
    text.allowance === '' ? defaultSumPct : averagePctToSumPct(Number(text.allowance), teamSize);
  // #3002 (F23): «Netto» og «Brutto» som på nettet, og under Netto
  // «Standard» (NGFs vekting) eller «Egen prosent» (eieren 27.11.2026). Brutto
  // er prosenten 0 med regelen `pct`, så validatoren lagrer prosenten av summen.
  const teamHandicapRule = setup.teamHandicapRule ?? defaultTeamHandicapRule(mode);
  const teamHandicapGross = teamHandicapRule !== 'ngf' && text.allowance === '0';
  // What Netto had before Brutto, so «Netto» brings back the rule and the
  // share, as the web field does (`lastNetRule`/`lastSumPct` in
  // TeamHandicapField). Without it (a fresh mount on Brutto), Netto starts on
  // the format's start.
  // «B: formelen» (eieren 27.11): in Ambrose «Standard» is the formula (the
  // start share, an empty field), not a rule, so the choice is kept here.
  const weighting = offersNgfWeighting(mode);
  const [ambroseOwn, setAmbroseOwn] = useState(text.allowance !== '' && text.allowance !== '0');
  const standardChosen = weighting ? teamHandicapRule === 'ngf' : !ambroseOwn;
  const [lastNet, setLastNet] = useState<{ rule: ModeSetup['teamHandicapRule']; allowance: string } | null>(null);
  const shambleNet = (setup.shambleScoring ?? 'net') === 'net';
  const show = (section: SetupSection) => sections.includes(section);
  const needsContest = show('side') && sideTournamentNeedsContest(sideSetup, holeRange);
  // iPhone leser ikke live-region. Står linja der når arket åpnes, leses den med arket.
  const hadLine = useRef(needsContest);
  useEffect(() => {
    if (needsContest && !hadLine.current && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(SHEET_FIELDS.sideNeedsContest);
    }
    hadLine.current = needsContest;
  }, [needsContest]);
  const only = sections.length === 1 ? sections[0] : null;
  // I et kort på «Klar?» (#3097 tillegg 5) har første felt ingen luft over seg.
  const lead = (section: SetupSection) => sections[0] === section;
  const champagne = setup.shambleVariant === 'champagne';

  // En sammenfoldet linje med valgt verdi; valgkortene ligger bak et trykk.
  const line = (id: string, label: string, valueText: string, body: ReactNode) => (
    <FoldLine
      label={label}
      testID={`create-setup-line-${id}`}
      valueTestID={`create-setup-value-${id}`}
      valueText={valueText}
      open={openLine === id}
      onToggle={() => toggleLine(id)}
    >
      {body}
    </FoldLine>
  );
  // Tellemåten for Nassau, Wolf og Skins: forklaringen og to valgkort bak linja «Scoring».
  const scoringLine = (
    text: {
      scoringLabel: string;
      scoringDescription: string;
      scoringNet: string;
      scoringGross: string;
      scoringAriaLabel: string;
      startNote?: string;
    },
    value: 'net' | 'gross',
    onChange: (value: 'net' | 'gross') => void,
    testIdPrefix: string,
  ) => (
    <>
      {line(
        'scoring',
        text.scoringLabel,
        value === 'net' ? text.scoringNet : text.scoringGross,
        <>
          <Text style={[styles.cardDescription, { color: colors.muted }]}>{text.scoringDescription}</Text>
          <ChoiceCards
            columns={2}
            minHeight={60}
            wrapTitle
            stretch
            accessibilityLabel={text.scoringAriaLabel}
            value={value}
            onChange={onChange}
            options={[
              { value: 'net' as const, title: text.scoringNet, testID: `${testIdPrefix}-net` },
              { value: 'gross' as const, title: text.scoringGross, testID: `${testIdPrefix}-gross` },
            ]}
          />
        </>,
      )}
      {text.startNote ? <Text style={[styles.cardNote, { color: colors.muted }]}>{text.startNote}</Text> : null}
      {showsStartHoleNote({ mode, startType }) ? (
        <Text style={[styles.cardNote, { color: colors.muted }]}>{START_HOLE_NOTE}</Text>
      ) : null}
    </>
  );
  const formatCardTitle =
    mode === 'shamble'
      ? SHAMBLE_TEXT.legend
      : mode === 'patsome'
        ? PATSOME_TEXT.legend
        : mode === 'nassau'
          ? NASSAU_SETUP_TEXT.legend
          : (scoringSetup?.legend ?? FORMAT_LINE_TEXT.rulesTitle);
  const hasFormatCard =
    show('format') &&
    (stablefordFamily ||
      isScrambleFamily(mode) ||
      mode === 'shamble' ||
      mode === 'patsome' ||
      mode === 'nassau' ||
      scoringSetup !== null ||
      wagerUnit !== null);

  return (
    <View testID={only === 'format' ? 'create-step-setup' : `create-setup-${sections.join('-')}`}>
      {/* #3097 tillegg 5: formatets egne valg i ett kort. Hver linje viser valgt verdi;
          valgkortene åpnes på stedet, og bare én linje er åpen om gangen. */}
      {hasFormatCard ? (
        <>
          <Text style={[ui.kicker, styles.cardTitle]} accessibilityRole="header">
            {formatCardTitle}
          </Text>
          <View style={[ui.banner, styles.panel]} testID="create-setup-format-card">
            {stablefordFamily ? (
              <CardField
                label="Spilles alene eller i par?"
                hint="Par er 4BBB: to og to på lag, og beste score på hvert hull teller."
              >
                <SegmentedControl<'solo' | 'pair'>
                  role="radio"
                  testID="create-team-size"
                  value={(setup.stablefordTeamSize ?? 1) === 2 ? 'pair' : 'solo'}
                  onChange={(next) => onSetup({ stablefordTeamSize: next === 'pair' ? 2 : 1 })}
                  options={[
                    { value: 'solo', label: 'Alene', testID: 'create-team-size-1' },
                    { value: 'pair', label: 'Par', testID: 'create-team-size-2', disabled: pairReason !== null },
                  ]}
                />
                {/* Solo går alltid opp; par kan være grått med nettets grunn. */}
                {pairReason ? (
                  <Text style={ui.muted} testID="create-team-size-2-reason">
                    {`Par: ${pairReason}`}
                  </Text>
                ) : null}
              </CardField>
            ) : null}

            {isScrambleFamily(mode)
              ? line(
                  'team-size',
                  SHAMBLE_TEXT.teamSizeLabel,
                  TEAM_SIZE_TEXT.sizes[teamSize as 2 | 3 | 4],
                  // Kortene fra `Nyttspill-2-texas`: tre i bredden, 72 høye.
                  <ChoiceCards
                    columns={3}
                    minHeight={72}
                    titleSize={15}
                    paddingX={10}
                    accessibilityLabel={TEAM_SIZE_TEXT.legend}
                    value={teamSize}
                    onChange={(next) => {
                      onSetup({ teamSize: next });
                      // Ny størrelse, ny standard: nettet setter andelen på nytt.
                      onText({ allowance: '' });
                    }}
                    options={sizes.map((n) => ({
                      value: n,
                      title: TEAM_SIZE_TEXT.sizes[n],
                      hint: TEAM_SIZE_TEXT.hints[n],
                      testID: `create-team-size-${n}`,
                      reason: teamSizeReason(mode, n, playerCount, n === teamSize),
                    }))}
                  />,
                )
              : null}

            {/* #2753 D3b: shamble og Champagne Scramble, som nettets ShambleSetup. */}
            {mode === 'shamble' ? (
              <>
                {line(
                  'shamble-size',
                  SHAMBLE_TEXT.teamSizeLabel,
                  SHAMBLE_TEXT.teamSize[teamSize as 3 | 4],
                  // Kortene fra `Nyttspill-2-shamble`.
                  <ChoiceCards
                    columns={2}
                    minHeight={64}
                    value={teamSize}
                    onChange={(next) => onSetup({ teamSize: next })}
                    options={([3, 4] as const).map((n) => ({
                      value: n,
                      title: SHAMBLE_TEXT.teamSize[n],
                      hint: SHAMBLE_TEXT.teamSizeDesc[n],
                      testID: `create-shamble-size-${n}`,
                      reason: teamSizeReason(mode, n, playerCount, n === teamSize),
                    }))}
                  />,
                )}
                {line(
                  'shamble-variant',
                  SHAMBLE_TEXT.variantLabel,
                  champagne ? SHAMBLE_TEXT.variantChampagne : SHAMBLE_TEXT.variantShamble,
                  <ChoiceCards
                    columns={2}
                    minHeight={64}
                    value={setup.shambleVariant ?? 'shamble'}
                    onChange={(shambleVariant) => onSetup({ shambleVariant })}
                    options={[
                      {
                        value: 'shamble' as const,
                        title: SHAMBLE_TEXT.variantShamble,
                        hint: SHAMBLE_TEXT.variantShambleDesc,
                        testID: 'create-shamble-variant-shamble',
                      },
                      {
                        value: 'champagne' as const,
                        title: SHAMBLE_TEXT.variantChampagne,
                        hint: SHAMBLE_TEXT.variantChampagneDesc,
                        testID: 'create-shamble-variant-champagne',
                      },
                    ]}
                  />,
                )}
                {champagne
                  ? line(
                      'shamble-count',
                      SHAMBLE_TEXT.countLabel,
                      `${setup.shambleCount ?? 2} ${(setup.shambleCount ?? 2) === 1 ? SHAMBLE_TEXT.countSingle : SHAMBLE_TEXT.countPlural}`,
                      <ChoiceCards
                        columns={3}
                        minHeight={60}
                        centered
                        value={setup.shambleCount ?? 2}
                        onChange={(shambleCount) => onSetup({ shambleCount })}
                        options={([1, 2, 3] as const).map((n) => ({
                          value: n,
                          title: String(n),
                          hint: n === 1 ? SHAMBLE_TEXT.countSingle : SHAMBLE_TEXT.countPlural,
                          testID: `create-shamble-count-${n}`,
                        }))}
                      />,
                    )
                  : null}
                {line(
                  'shamble-scoring',
                  SHAMBLE_TEXT.scoringLabel,
                  shambleNet ? SHAMBLE_TEXT.net : SHAMBLE_TEXT.gross,
                  <ChoiceCards
                    columns={2}
                    minHeight={60}
                    value={setup.shambleScoring ?? 'net'}
                    onChange={(shambleScoring) => onSetup({ shambleScoring })}
                    options={[
                      { value: 'net' as const, title: SHAMBLE_TEXT.net, hint: SHAMBLE_TEXT.netDesc, testID: 'create-shamble-net' },
                      { value: 'gross' as const, title: SHAMBLE_TEXT.gross, hint: SHAMBLE_TEXT.grossDesc, testID: 'create-shamble-gross' },
                    ]}
                  />,
                )}
                {/* #2570: andelen står rett under tellemåten, bare med Netto. */}
                {shambleNet ? (
                  <CardField label={SHAMBLE_TEXT.allowanceLabel} hint={SHAMBLE_TEXT.allowanceHint}>
                    <TextInput
                      testID="create-shamble-allowance"
                      style={[ui.input, styles.input50]}
                      value={text.allowance}
                      onChangeText={(allowance) => onText({ allowance: allowance.replace(/[^0-9]/g, '') })}
                      keyboardType="number-pad"
                      placeholder="100"
                      placeholderTextColor={colors.muted}
                    />
                  </CardField>
                ) : null}
              </>
            ) : null}

            {/* #2753 D3: Patsome, som nettets PatsomeSetup. Lagstørrelsen er alltid 2. */}
            {mode === 'patsome' ? (
              <>
                {/* De tre delene av runden i en egen boks, som `Nyttspill-2-patsome`. */}
                <View style={[styles.segments, { backgroundColor: colors.surface2 }]}>
                  {PATSOME_TEXT.segments.map((segment) => (
                    <View key={segment.holes} style={[styles.segment, stacked && styles.segmentBelow]} testID={`create-patsome-${segment.holes}`}>
                      <Text style={[styles.segmentHoles, { color: colors.text }]}>{segment.holes}</Text>
                      <Text style={[styles.segmentBody, { color: colors.text }]}>
                        <Text style={styles.segmentFormat}>{segment.format}</Text>
                        {` ${segment.body}`}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text style={ui.muted}>{PATSOME_TEXT.handicapNote}</Text>
                {line(
                  'patsome-scoring',
                  PATSOME_TEXT.scoringFrom,
                  (setup.patsomeScoring ?? 'net') === 'net' ? PATSOME_TEXT.net : PATSOME_TEXT.gross,
                  <ChoiceCards
                    columns={2}
                    minHeight={60}
                    value={setup.patsomeScoring ?? 'net'}
                    onChange={(patsomeScoring) => onSetup({ patsomeScoring })}
                    options={[
                      { value: 'net' as const, title: PATSOME_TEXT.net, hint: PATSOME_TEXT.netDesc, testID: 'create-patsome-net' },
                      { value: 'gross' as const, title: PATSOME_TEXT.gross, hint: PATSOME_TEXT.grossDesc, testID: 'create-patsome-gross' },
                    ]}
                  />,
                )}
                {/* #3002 (F24): andelen på hull 1–6 under Netto, som shambles andel. */}
                {(setup.patsomeScoring ?? 'net') === 'net' ? (
                  <CardField label={PATSOME_TEXT.fourballAllowanceLabel} hint={PATSOME_TEXT.fourballAllowanceHint}>
                    <TextInput
                      testID="create-patsome-fourball-allowance"
                      style={[ui.input, styles.input50]}
                      value={text.allowance}
                      onChangeText={(allowance) => onText({ allowance: allowance.replace(/[^0-9]/g, '') })}
                      keyboardType="number-pad"
                      placeholder={String(defaultPatsomeFourballAllowancePct())}
                      placeholderTextColor={colors.muted}
                    />
                  </CardField>
                ) : null}
              </>
            ) : null}

            {/* #2755: Nassau, som `Nyttspill-2-nassau`. Kroner settes på nettet (#2561). */}
            {mode === 'nassau'
              ? scoringLine(
                  NASSAU_SETUP_TEXT,
                  setup.nassauScoring ?? 'net',
                  (nassauScoring) => onSetup({ nassauScoring }),
                  'create-nassau',
                )
              : null}

            {/* #2880: Wolf og Skins, som `Nyttspill-2-wolf` og `-skins`: samme linje som Nassau. */}
            {scoringSetup
              ? scoringLine(
                  scoringSetup,
                  (mode === 'wolf' ? setup.wolfScoring : setup.skinsScoring) ?? 'net',
                  (value) => onSetup(mode === 'wolf' ? { wolfScoring: value } : { skinsScoring: value }),
                  `create-${mode}`,
                )
              : null}

            {wagerUnit !== null ? (
              <CardField
                label={`Kroner per ${SETTLEMENT_TEXT.units[wagerUnit]}`}
                hint="La stå tomt hvis dere ikke spiller om penger."
              >
                <TextInput
                  testID="create-kr-per-unit"
                  style={[ui.input, styles.input50]}
                  value={text.krPerUnit}
                  onChangeText={(krPerUnit) => onText({ krPerUnit: krPerUnit.replace(/[^0-9]/g, '') })}
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor={colors.muted}
                />
              </CardField>
            ) : null}
          </View>
        </>
      ) : null}

      {show('handicap') && mode === 'greensome_matchplay' ? (
        <Field
          first={lead('handicap')}
          label="HCP-andel (%)"
          hint="100 følger WHS. Laget får uansett handicap etter 60/40-regelen."
        >
          <TextInput
            testID="create-allowance"
            style={ui.input}
            value={text.allowance}
            onChangeText={(allowance) =>
              onText({ allowance: allowance.replace(/[^0-9]/g, '') })
            }
            keyboardType="number-pad"
            placeholder="100"
            placeholderTextColor={colors.muted}
          />
        </Field>
      ) : null}

      {/* #1980: webbens AllowanceField for de fire formatene. «0» er brutto,
          som i webbens datamodell; tomt felt er formatets standard (#2942):
          85 for best ball og stableford i par, ellers 100. */}
      {show('handicap') && hasHcpAllowanceField(mode) ? (
        <Field first={lead('handicap')} label={ALLOWANCE_TEXT.legend}>
          {/* #2880: forklaringen over kortene og kortene 52 høye, som `Nyttspill-5-avansert-a`. */}
          <Text style={[styles.cardDescription, styles.descriptionAboveCards, { color: colors.muted }]}>
            {ALLOWANCE_TEXT.description}
          </Text>
          <ChoiceCards
            columns={2}
            minHeight={52}
            value={text.allowance === '0' ? 'brutto' : 'netto'}
            onChange={(choice) => onText({ allowance: choice === 'brutto' ? '0' : '' })}
            options={[
              { value: 'netto' as const, title: ALLOWANCE_TEXT.nettoLabel, testID: 'create-allowance-netto' },
              { value: 'brutto' as const, title: ALLOWANCE_TEXT.bruttoLabel, testID: 'create-allowance-brutto' },
            ]}
          />
          {text.allowance === '0' ? (
            <Text style={ui.muted} testID="create-allowance-brutto-helper">
              {BRUTTO_HELPER[mode]}
            </Text>
          ) : (
            <NestedField label={ALLOWANCE_TEXT.inputLabel} hint={ALLOWANCE_TEXT.nettoHelper}>
              <TextInput
                testID="create-allowance"
                style={[ui.input, styles.input50]}
                value={text.allowance}
                onChangeText={(allowance) =>
                  onText({ allowance: allowance.replace(/[^0-9]/g, '') })
                }
                keyboardType="number-pad"
                placeholder={String(defaultHcpAllowancePct(mode, setup.stablefordTeamSize ?? 1))}
                placeholderTextColor={colors.muted}
              />
            </NestedField>
          )}
        </Field>
      ) : null}

      {show('handicap') && isScrambleFamily(mode) ? (
          <Field first={lead('handicap')} label={TEAM_HANDICAP_TEXT.legend}>
            {/* Forklaringen står under overskriften, før valget, som på nettet. */}
            <Text style={[styles.cardDescription, styles.descriptionAboveCards, { color: colors.muted }]}>
              {TEAM_HANDICAP_TEXT.description}
            </Text>
            <ChoiceCards
              columns={2}
              minHeight={52}
              accessibilityLabel={TEAM_HANDICAP_TEXT.legend}
              value={teamHandicapGross ? 'brutto' : 'netto'}
              onChange={(choice) => {
                if (choice === 'brutto') {
                  setLastNet({ rule: setup.teamHandicapRule, allowance: text.allowance });
                  onSetup({ teamHandicapRule: 'pct' });
                  onText({ allowance: '0' });
                } else {
                  onSetup({ teamHandicapRule: lastNet?.rule });
                  onText({ allowance: lastNet?.allowance ?? '' });
                }
              }}
              options={[
                { value: 'netto' as const, title: ALLOWANCE_TEXT.nettoLabel, testID: 'create-team-hcp-netto' },
                { value: 'brutto' as const, title: ALLOWANCE_TEXT.bruttoLabel, testID: 'create-team-hcp-brutto' },
              ]}
            />
            {teamHandicapGross ? (
              <Text style={ui.muted} testID="create-team-hcp-brutto-helper">
                {TEAM_HANDICAP_TEXT.bruttoHelper}
              </Text>
            ) : (
              <Chips
                testID="create-team-hcp-rule"
                style={styles.ruleChips}
                value={standardChosen ? 'ngf' : 'pct'}
                onChange={(rule) => {
                  if (weighting) {
                    onSetup({ teamHandicapRule: rule });
                    return;
                  }
                  setAmbroseOwn(rule === 'pct');
                  if (rule === 'ngf') onText({ allowance: '' });
                }}
                options={[
                  { value: 'ngf' as const, label: TEAM_HANDICAP_TEXT.ruleNgfTitle, testID: 'create-team-hcp-ngf' },
                  { value: 'pct' as const, label: TEAM_HANDICAP_TEXT.rulePctTitle, testID: 'create-team-hcp-pct' },
                ]}
              />
            )}
            {teamHandicapGross ? null : standardChosen ? (
              <Text style={ui.muted} testID="create-team-hcp-ngf-helper">
                {weighting
                  ? TEAM_HANDICAP_TEXT.ngfHelper[teamSize as 2 | 3 | 4]
                  : TEAM_HANDICAP_TEXT.ambroseStandardHelper}
              </Text>
            ) : (
              <NestedField
                label={TEAM_HANDICAP_TEXT.inputLabel}
                hint={TEAM_HANDICAP_TEXT.nettoHelper[mode][teamSize]}
              >
                <TextInput
                  testID="create-team-hcp"
                  style={[ui.input, styles.input50]}
                  value={text.allowance}
                  onChangeText={(allowance) => {
                    // A typed 0 is not Brutto (Brutto is its own card): keep
                    // the last share, as the web field does.
                    const digits = allowance.replace(/[^0-9]/g, '');
                    if (digits !== '' && Number(digits) === 0) return;
                    onText({ allowance: digits });
                  }}
                  keyboardType="number-pad"
                  placeholder={String(sumPctToAveragePct(defaultSumPct, teamSize))}
                  placeholderTextColor={colors.muted}
                />
                <Text style={ui.muted} testID="create-team-hcp-sum">
                  {sumEquivalentText(teamHandicapSumPct)}
                </Text>
              </NestedField>
            )}
          </Field>
      ) : null}

      {show('duringRound') ? (
        <>
          {/* Nettets ord (`wizard.sections.advanced`, `…basics.visibility*`). */}
          <ToggleRow
            first={lead('duringRound')}
            testID="create-peer-approval"
            label={SHEET_FIELDS.peerApprovalTitle}
            hint={SHEET_FIELDS.peerApprovalDesc}
            value={common.requirePeerApproval}
            onChange={(requirePeerApproval) => onCommon({ requirePeerApproval })}
          />
          {/* #3199: finalene bygger på semifinalene, så der er stillingen alltid synlig. */}
          {alwaysShowsStandings(mode) ? null : (
            <Field label={SHEET_FIELDS.visibilityLegend}>
              <ChoiceCards
                columns={1}
                minHeight={60}
                value={common.scoreVisibility}
                onChange={(scoreVisibility) => onCommon({ scoreVisibility })}
                options={[
                  {
                    value: 'live' as const,
                    title: SHEET_FIELDS.visibilityLiveTitle,
                    hint: SHEET_FIELDS.visibilityLiveDesc,
                    testID: 'create-visibility-live',
                  },
                  {
                    value: 'reveal' as const,
                    title: SHEET_FIELDS.visibilityRevealTitle,
                    hint: SHEET_FIELDS.visibilityRevealDesc,
                    testID: 'create-visibility-reveal',
                  },
                ]}
              />
            </Field>
          )}
        </>
      ) : null}

      {show('side') ? (
        <ToggleRow
          first={lead('side')}
          testID="create-side-toggle"
          label={SHEET_FIELDS.sideTournamentTitle}
          hint={SHEET_FIELDS.sideTournamentDesc}
          value={common.sideTournamentEnabled}
          onChange={(sideTournamentEnabled) =>
            onCommon({
              sideTournamentEnabled,
              ...(sideTournamentEnabled && longestDriveWhenOn(common, common.sideCtpCount, holeRange)),
            })
          }
        />
      ) : null}

      {show('side') && common.sideTournamentEnabled ? (
        <>
          <Field label={SHEET_FIELDS.sideLdLegend}>
            <Chips
              value={common.sideLdCount}
              onChange={(sideLdCount) => onCommon({ sideLdCount, sideLdRaised: false })}
              options={COUNT_OPTIONS('ld')}
            />
            {holeRows('longest_drive', common.sideLdCount, common.sideLdHoles)}
            {common.sideLdCount > 0 && common.sideCtpCount === 0 ? sideHoleNote : null}
          </Field>
          <Field label={SHEET_FIELDS.sideCtpLegend}>
            <Chips
              value={common.sideCtpCount}
              onChange={(sideCtpCount) => onCommon({ sideCtpCount })}
              options={COUNT_OPTIONS('ctp')}
            />
            {holeRows('closest_to_pin', common.sideCtpCount, common.sideCtpHoles)}
            {common.sideCtpCount > 0 ? sideHoleNote : null}
            {needsContest ? (
              <Text
                style={[styles.sideHoleNote, { color: colors.muted }]}
                testID="create-side-needs-contest"
                accessibilityLiveRegion="polite"
              >
                {SHEET_FIELDS.sideNeedsContest}
              </Text>
            ) : null}
          </Field>
          <SideHoleSheet
            slot={holeSlot}
            range={holeRange}
            value={holeSlot ? (holesOf(holeSlot.category)[holeSlot.position - 1] ?? null) : null}
            onPick={(hole) => holeSlot && pickHole(holeSlot, hole)}
            onClose={() => setHoleSlot(null)}
          />
        </>
      ) : null}

      {show('fee') || show('prizes') ? (
      <FeeAndPrizes
        parts={sections.filter((x): x is 'fee' | 'prizes' => x === 'fee' || x === 'prizes')}
        mode={mode}
        side={{
          enabled: common.sideTournamentEnabled,
          ldCount: common.sideLdCount,
          ctpCount: common.sideCtpCount,
        }}
        fee={fee}
        onFee={onFee}
      />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Kortet «Spilleregler» (som steg 3 og 4): 16 fra kanten (skjermen har 20), 14 inni,
  // 14 mellom linjene. Overskriften over har 18 over og 8 under, som kickerne mellom kortene.
  cardTitle: { marginTop: 18, marginBottom: 8, paddingHorizontal: 4 },
  panel: { marginTop: 0, marginHorizontal: -4, gap: 14 },
  cardField: { gap: 6 },
  // Etiketten over feltet: 13 halvfet, som linjenes etiketter.
  fieldLabel: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  // #2283 (`Sidekonk-oppsett` O1): radene står 4 under brikkene og 8 fra hverandre.
  holeRows: { gap: 8, marginTop: 4 },
  sideHoleNote: { ...interLine(14, 17, { multiline: true }), fontFamily: FONTS.sans },
  // Forklaringen over kortene: 12 pt ned til dem (6 fra gruppa pluss 6 her), som `Nyttspill-5-avansert-a`.
  descriptionAboveCards: { marginBottom: 6 },
  nestedField: { gap: 6, marginTop: 6 },
  // #3002: «Standard» og «Egen prosent» under Netto, 12 pt fra kortene som feltet under.
  ruleChips: { marginTop: 6 },
  nestedLabel: { marginTop: 0 },
  // Tallfeltet under valgkortene er 50 høyt på tegningen (`ui.input` er 44).
  input50: { minHeight: 50 },
  cardDescription: { ...interLine(13, 18.85, { multiline: true }), fontFamily: FONTS.sans },
  cardNote: { ...interLine(12, 15), fontFamily: FONTS.sans },
  // `Nyttspill-2-patsome`: boksen med de tre delene av runden.
  segments: { borderRadius: 12, padding: 12, gap: 10 },
  segment: { flexDirection: 'row', gap: 10 },
  segmentBelow: { flexDirection: 'column', gap: 2 },
  segmentHoles: { ...fraunces(600, 13), minWidth: 74 },
  segmentBody: { ...interLine(13, 18.85, { multiline: true }), fontFamily: FONTS.sans, flexShrink: 1 },
  segmentFormat: { fontFamily: FONTS.sansSemiBold },
});
