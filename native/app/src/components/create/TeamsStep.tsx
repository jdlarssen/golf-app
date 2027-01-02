// native/app/src/components/create/TeamsStep.tsx
// #3097 PR 5: steg 4s andre skjerm — lag, sider og flights, som nettets
// `TeamsAssignmentSection` på `skjerm=lag` (artboardene `Nyttspill-4-lag`,
// `-4-sider` og tee-blokken på `-4-tee-gjest`; nettet og tillegg 3 vinner der de
// er nyere enn tegningene).
//
// - **Trykk spilleren, så laget** (#2456). Den valgte blir skoggrønn, en stripe
//   sier hvem som er valgt, et lag med plass får «Flytt hit», og et trykk på en
//   spiller på et annet lag bytter de to. Spillere uten lag står under «Uten lag».
// - **«Jevne lag»** først, så «Trekk tilfeldig» og «Tøm lag» (#2478). Hvert lagkort
//   viser indeksen per spiller og lagets sum (snitt når lagene er ulike), og en
//   linje under knappene sier hvor langt fra hverandre lagene er.
// - **Flights** i best ball: flighten per spiller, med kategoritegnet på raden.
// - **Starttider og «Tid mellom flightene»** (#2451) når runden har mer enn én
//   startgruppe: 8, 10 eller 12 minutter.
// - **Tee per spiller** med kategoritegnet (tillegg 3), i alle formater uten
//   flights.
//
// Reglene er de delte (`lib/teamScreen.ts`); skjermen gjør bare trykkene om.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { defaultFlightForTeam, maxTeamsForSize } from '../../../../../lib/games/teamFormatLimits';
import { TEE_INTERVAL_CHOICES, type StartGroup, type TeeInterval } from '../../../../../lib/games/flightTeeTimes';
import { TEAM_NAME_MAX } from '../../../../../lib/games/registration';
import type { TeamNames } from '../../../../../lib/games/teamNames';
import type { TeeBoxRatings } from '../../../../../lib/games/teeRating';
import type { TeeOption } from '../../data/createGame';
import { formatClock, formatNameList } from '../../lib/display';
import { formatHcpNb } from '../../lib/profileCopy';
import { oneDecimalNb, PLAYERS_TEXT, TEAMS_TEXT } from '../../lib/teamsCopy';
import {
  clearTeams,
  moveToSide,
  moveToTeam,
  setFlight,
  swapTeams,
  type TeamScreenModel,
} from '../../lib/teamScreen';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import type { DraftPlayer, TeeGenderUi } from '../../lib/wizardPayload';
import { DISC_TEXT_CAP, fraunces, FONTS, PILL, interLine, TAP, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { Chips, Note } from './primitives';
import { TeePerPlayer } from './PlayersStep';
import { PlayerTeeSigns } from './TeeSign';
import { useStackedText } from '../../lib/useStackedText';
import { LineText, useWrappingRow } from '../LineText';

export function TeamsStep({
  model,
  players,
  nameOf,
  hcpOf,
  onPlayers,
  onBalance,
  onRandom,
  startGroups,
  teeInterval,
  onTeeInterval,
  teeAvailability,
  teeRatings,
  tees = [],
  roundTee = null,
  teeNote,
  onTee,
  onTeeBox = () => {},
  teamNames,
  onTeamName,
}: {
  model: TeamScreenModel;
  /** De valgte, i valgt rekkefølge, med lag, flight og kategori. */
  players: readonly DraftPlayer[];
  /** Kortnavnet på flisene og radene. */
  nameOf: (userId: string) => string;
  /** Indeksen, `null` for en som ikke har fullført profilen. */
  hcpOf: (userId: string) => number | null;
  /** Nye lag og flights for lista (flytt, bytt, tøm, flight). */
  onPlayers: (next: DraftPlayer[]) => void;
  onBalance: () => void;
  onRandom: () => void;
  startGroups: readonly StartGroup[];
  teeInterval: TeeInterval;
  onTeeInterval: (minutes: TeeInterval) => void;
  teeAvailability: TeeGenderAvailability;
  teeRatings: TeeBoxRatings | null;
  /** #3105: banens tee-er og rundens, til tee-tegnet. Tom = bare kategoritegnet. */
  tees?: readonly TeeOption[];
  roundTee?: TeeOption | null;
  /** Linja i stedet for tegnene når det ikke er noe å velge (`teeChoiceNote`). */
  teeNote: string | null;
  onTee: (userId: string, teeGender: TeeGenderUi) => void;
  /** #3105: spilleren får en egen tee (rundens = ingen egen). */
  onTeeBox?: (userId: string, teeBoxId: string) => void;
  /** #2479: what the organiser has typed per team, raw (trimmed when the round is saved). */
  teamNames: TeamNames;
  /** #2479: new text in a team's name field. */
  onTeamName: (team: number, name: string) => void;
}) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  const stacked = useStackedText();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const ids = players.map((p) => p.userId);
  // Valget slippes når spilleren går ut av lista, så en gammel stripe aldri står.
  const selectedId = pickedId !== null && ids.includes(pickedId) ? pickedId : null;
  const teamOfId = (id: string) => players.find((p) => p.userId === id)?.teamNumber ?? null;
  const selectedTeam = selectedId ? teamOfId(selectedId) : null;
  const { format, parts, cardsAreSides } = model;
  const n = players.length;

  const countText = format.isMatchplay
    ? PLAYERS_TEXT.counterMatchplay(n)
    : n === 1
      ? PLAYERS_TEXT.counterSingular(n)
      : PLAYERS_TEXT.counterPlural(n);
  const firstPart = parts.sides ? 'sides' : parts.teams ? 'teams' : parts.flights ? 'flights' : 'tee';

  function moveSelectedTo(team: number) {
    if (!selectedId) return;
    setPickedId(null);
    onPlayers(format.isMatchplay ? moveToSide(players, selectedId, team as 1 | 2) : moveToTeam(players, selectedId, team));
  }

  /** Trykk på en spiller på `team`: bytt med den valgte, eller velg denne. */
  function pressTeamPlayer(id: string, team: number) {
    if (!selectedId || selectedId === id) {
      setPickedId((cur) => (cur === id ? null : id));
      return;
    }
    if (selectedTeam === team) {
      setPickedId(id);
      return;
    }
    setPickedId(null);
    if (format.isMatchplay) {
      onPlayers(moveToSide(players, selectedId, team as 1 | 2));
    } else if (selectedTeam === null) {
      // Den valgte tar plassen; den som sto der, står uten lag (`assignPlayerToSlot`).
      onPlayers(
        moveToTeam(players, selectedId, team).map((p) =>
          p.userId === id ? { ...p, teamNumber: null, flightNumber: null } : p,
        ),
      );
    } else {
      onPlayers(swapTeams(players, selectedId, id));
    }
  }

  const strip = (() => {
    if (!selectedId) return null;
    const cardSlots = model.slotsPerTeam;
    const hasMoveTarget = model.teams.some(
      (team) => team !== selectedTeam && (model.byTeam.get(team)?.length ?? 0) < cardSlots,
    );
    const canSwap = players.some(
      (p) => p.userId !== selectedId && p.teamNumber !== null && p.teamNumber !== selectedTeam,
    );
    const name = nameOf(selectedId);
    const rest =
      !hasMoveTarget && canSwap
        ? TEAMS_TEXT.selectedSwap(name)
        : cardsAreSides
          ? TEAMS_TEXT.selectedSide(name)
          : TEAMS_TEXT.selectedTeam(name);
    return (
      <View
        style={[styles.strip, { backgroundColor: colors.surfaceStrong }]}
        accessibilityLiveRegion="polite"
        testID="create-team-strip"
      >
        <Text style={[styles.stripText, { color: colors.onStrong }]}>
          <Text style={styles.stripLead}>{TEAMS_TEXT.selectedLead(name)}</Text> {rest}
        </Text>
        <Tap
          onPress={() => setPickedId(null)}
          accessibilityRole="button"
          testID="create-team-cancel"
          style={[styles.stripCancel, { borderColor: colors.onStrong }]}
        >
          <Text style={[styles.stripCancelText, { color: colors.onStrong }]}>{TEAMS_TEXT.cancel}</Text>
        </Tap>
      </View>
    );
  })();

  const card = (team: number, slots: number, withHcp: boolean) => {
    const members = model.byTeam.get(team) ?? [];
    const hasRoom = members.length < slots;
    const isTarget = selectedId !== null && selectedTeam !== team && hasRoom;
    const label = cardsAreSides ? TEAMS_TEXT.sideTeamLabel(team) : TEAMS_TEXT.teamLabel(team);
    const value = model.teamHcp.values[team - 1] ?? null;
    // #2479: a card with room for two or more gets a name field in place of the
    // label, with «Lag N» («Side N» in greensome) as the placeholder. A single's
    // side has none.
    const named = slots >= 2;
    return (
      <View
        key={team}
        testID={`create-team-card-${team}`}
        style={[
          styles.card,
          stacked ? null : styles.cardBeside,
          {
            borderColor: isTarget ? colors.primary : colors.border,
            backgroundColor: colors.surface,
            borderStyle: isTarget ? 'dashed' : 'solid',
          },
        ]}
      >
        {named ? (
          <View style={[styles.nameField, { borderColor: colors.fieldBorder, backgroundColor: colors.surface }]}>
            <TextInput
              testID={`create-team-name-${team}`}
              style={[styles.nameInput, { color: colors.text }]}
              value={teamNames[team] ?? ''}
              onChangeText={(text) => onTeamName(team, text)}
              placeholder={label}
              placeholderTextColor={colors.muted}
              accessibilityLabel={cardsAreSides ? TEAMS_TEXT.sideNameLabel(team) : TEAMS_TEXT.teamNameLabel(team)}
              maxLength={TEAM_NAME_MAX}
              autoCorrect={false}
              returnKeyType="done"
            />
            <Text
              style={[styles.namePencil, { color: colors.muted }]}
              accessibilityElementsHidden
              importantForAccessibility="no"
            >
              ✎
            </Text>
          </View>
        ) : null}
        {named && !format.isBestBall ? null : (
          <View style={styles.cardHead}>
            {named ? null : <Text style={[styles.cardTitle, { color: colors.text }]}>{label}</Text>}
            {format.isBestBall ? (
              <Text style={[styles.cardAside, { color: colors.muted }]}>
                {TEAMS_TEXT.flightLabel(defaultFlightForTeam(team))}
              </Text>
            ) : null}
          </View>
        )}
        {members.map((id) => {
          const pressed = id === selectedId;
          const hcp = hcpOf(id);
          return (
            <Tap
              key={id}
              testID={`create-team-tile-${id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: pressed }}
              accessibilityLabel={
                selectedId && selectedTeam !== team ? TEAMS_TEXT.swapLabel(nameOf(selectedId), nameOf(id)) : nameOf(id)
              }
              onPress={() => pressTeamPlayer(id, team)}
              style={[
                styles.tile,
                stacked && styles.tileWraps,
                pressed
                  ? { backgroundColor: colors.primary, borderColor: colors.primary }
                  : { backgroundColor: colors.bg, borderColor: colors.border },
              ]}
            >
              <LineText style={[styles.tileName, wrap.text, { color: pressed ? colors.onPrimary : colors.text }]}>
                {nameOf(id)}
              </LineText>
              {withHcp ? (
                <Text style={[styles.tileMeta, { color: pressed ? colors.onPrimary : colors.muted }]}>
                  {hcp === null ? '–' : formatHcpNb(hcp)}
                </Text>
              ) : null}
            </Tap>
          );
        })}
        {Array.from({ length: Math.max(0, slots - members.length) }, (_, i) =>
          isTarget && selectedId && i === 0 ? (
            <Tap
              key={`free-${i}`}
              testID={`create-team-move-${team}`}
              accessibilityRole="button"
              accessibilityLabel={(cardsAreSides ? TEAMS_TEXT.moveHereSideLabel : TEAMS_TEXT.moveHereLabel)(
                nameOf(selectedId),
                team,
              )}
              onPress={() => moveSelectedTo(team)}
              style={[styles.free, { borderColor: colors.primary }]}
            >
              <Text style={[styles.moveHere, { color: colors.primary }]}>{TEAMS_TEXT.moveHere}</Text>
            </Tap>
          ) : (
            <View key={`free-${i}`} style={[styles.free, { borderColor: colors.border }]} />
          ),
        )}
        {withHcp && members.length > 0 ? (
          <View style={[styles.hcpRow, wrap.row, { borderTopColor: colors.divider }]} testID={`create-team-hcp-${team}`}>
            <Text style={[styles.hcpLabel, { color: colors.muted }]}>
              {model.teamHcp.mode === 'sum' ? TEAMS_TEXT.teamHcpSum : TEAMS_TEXT.teamHcpAverage}
            </Text>
            <Text style={[styles.hcpValue, { color: colors.text }]}>{value === null ? '–' : formatHcpNb(value)}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  const unassigned = model.unassigned.length > 0 ? (
    <View>
      <Text style={[styles.subKicker, { color: colors.muted }]}>
        {cardsAreSides ? TEAMS_TEXT.unassignedSidesHeading : TEAMS_TEXT.unassignedHeading}
      </Text>
      <View style={styles.unassignedRow}>
        {model.unassigned.map((id) => (
          <Tap
            key={id}
            testID={`create-team-tile-${id}`}
            accessibilityRole="button"
            accessibilityState={{ selected: id === selectedId }}
            onPress={() => setPickedId((cur) => (cur === id ? null : id))}
            style={[
              styles.tile,
              styles.inlineTile,
              id === selectedId
                ? { backgroundColor: colors.primary, borderColor: colors.primary }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.tileName, { color: id === selectedId ? colors.onPrimary : colors.text }]}>
              {nameOf(id)}
            </Text>
          </Tap>
        ))}
      </View>
    </View>
  ) : null;

  const teamsDescription = () => {
    if (format.isTeamMatchplay) return TEAMS_TEXT.teamsDescTeamMatchplay;
    const text = model.shortTeamAllowed ? TEAMS_TEXT.teamsDescShort : TEAMS_TEXT.teamsDesc;
    return text(maxTeamsForSize(model.slotsPerTeam), format.teamSize);
  };

  const anyAssigned = players.some((p) => p.teamNumber !== null);
  const spread = model.teamHcp.spread;
  const sidesLine = format.isTeamMatchplay;
  const spreadText =
    spread !== null && (!sidesLine || model.teamHcp.mode === 'sum')
      ? (sidesLine
          ? TEAMS_TEXT.balanceSpreadSides
          : model.teamHcp.mode === 'sum'
            ? TEAMS_TEXT.balanceSpreadSum
            : TEAMS_TEXT.balanceSpreadAverage)(oneDecimalNb(spread))
      : null;
  const explain =
    model.isBalancedLayout && !model.teamHcp.uncounted.some((id) => teamOfId(id) !== null);
  const uncountedPending = model.teamHcp.uncounted.filter((id) => hcpOf(id) === null).length;
  const balanceLine = [
    explain && spreadText ? (sidesLine ? TEAMS_TEXT.balanceExplainSides : TEAMS_TEXT.balanceExplain) : null,
    spreadText,
    model.teamHcp.values.length > 0 && uncountedPending > 0 ? TEAMS_TEXT.balanceUncounted(uncountedPending) : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <View testID="create-step-teams">
      {parts.sides ? (
        <Part heading={TEAMS_TEXT.sidesHeading} aside={firstPart === 'sides' ? countText : null}>
          <Text style={[styles.description, { color: colors.muted }]}>{TEAMS_TEXT.sidesDescription}</Text>
          {strip}
          <View style={[styles.grid, stacked && styles.gridStacked]}>{[1, 2].map((side) => card(side, 1, false))}</View>
          {unassigned}
        </Part>
      ) : null}

      {parts.teams ? (
        <Part
          heading={format.isTeamMatchplay ? TEAMS_TEXT.sidesHeading : TEAMS_TEXT.teamsHeading}
          // #2479: the drawing's hint stands where the count stood; the count is in the line under the title.
          aside={model.slotsPerTeam >= 2 ? TEAMS_TEXT.teamNameHint : firstPart === 'teams' ? countText : null}
        >
          <Text style={[styles.description, { color: colors.muted }]}>{teamsDescription()}</Text>
          {model.showDrawButtons || model.showBalanceOnly ? (
            <View style={styles.buttons}>
              <ChipButton
                testID="create-teams-balance"
                label={TEAMS_TEXT.balanceButton}
                disabled={!model.canBalance}
                onPress={() => {
                  setPickedId(null);
                  onBalance();
                }}
              />
              {model.showDrawButtons ? (
                <ChipButton
                  testID="create-teams-random"
                  label={TEAMS_TEXT.drawRandomButton}
                  disabled={!model.canDrawRandom}
                  onPress={() => {
                    setPickedId(null);
                    onRandom();
                  }}
                />
              ) : null}
              {model.showDrawButtons || anyAssigned ? (
                <ChipButton
                  testID="create-teams-clear"
                  label={TEAMS_TEXT.clearTeamsButton}
                  onPress={() => {
                    setPickedId(null);
                    onPlayers(clearTeams(players));
                  }}
                />
              ) : null}
            </View>
          ) : null}
          {balanceLine ? (
            <Text style={[styles.balance, { color: colors.muted }]} accessibilityLiveRegion="polite" testID="create-balance-line">
              {balanceLine}
            </Text>
          ) : null}
          {strip}
          <View style={[styles.grid, stacked && styles.gridStacked]}>{model.teams.map((team) => card(team, model.slotsPerTeam, true))}</View>
          {unassigned}
        </Part>
      ) : null}

      {parts.flights ? (
        <Part heading={TEAMS_TEXT.flightsHeading} aside={firstPart === 'flights' ? countText : null}>
          <Text style={[styles.description, { color: colors.muted }]}>{TEAMS_TEXT.flightsDescription}</Text>
          {teeNote ? <Note testID="create-tee-note">{teeNote}</Note> : null}
          <View style={[styles.list, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            {[...players]
              .filter((p) => p.teamNumber !== null)
              .sort((a, b) => a.teamNumber! - b.teamNumber!)
              .map((p, i) => {
                const flight = p.flightNumber ?? defaultFlightForTeam(p.teamNumber!);
                return (
                  <View
                    key={p.userId}
                    style={[styles.flightRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
                    testID={`create-flight-row-${p.userId}`}
                  >
                    <View style={styles.flightHead}>
                      <View
                        style={[styles.flightWho, wrap.text, wrap.text && styles.flightWhoWraps]}
                        testID={`create-flight-who-${p.userId}`}
                      >
                        <View style={[styles.badge, { backgroundColor: colors.surface2 }]}>
                          <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.badgeText, { color: colors.muted }]}>
                            {TEAMS_TEXT.teamBadge(p.teamNumber!)}
                          </Text>
                        </View>
                        <LineText style={[styles.rowName, { color: colors.text }]}>
                          {nameOf(p.userId)}
                        </LineText>
                      </View>
                      {teeNote ? null : (
                        <PlayerTeeSigns
                          teeTestID={`create-tee-chip-${p.userId}`}
                          categoryTestID={`create-tee-sign-${p.userId}`}
                          playerName={nameOf(p.userId)}
                          tees={tees}
                          roundTee={roundTee}
                          teeBoxId={p.teeBoxId}
                          category={p.teeGender}
                          hcpIndex={hcpOf(p.userId)}
                          fallbackAvailability={teeAvailability}
                          fallbackRatings={teeRatings}
                          onTeeBox={(id) => onTeeBox(p.userId, id)}
                          onCategory={(g) => onTee(p.userId, g)}
                        />
                      )}
                    </View>
                    <Chips
                      testID={`create-flight-${p.userId}`}
                      value={flight}
                      onChange={(f) => onPlayers(setFlight(players, p.userId, f))}
                      options={model.flightOptions.map((f) => ({
                        value: f,
                        label: TEAMS_TEXT.flightLabel(f),
                        testID: `create-flight-${p.userId}-${f}`,
                      }))}
                    />
                  </View>
                );
              })}
          </View>
        </Part>
      ) : null}

      {startGroups.length > 1 ? (
        <StartTimes
          groups={startGroups}
          interval={teeInterval}
          onInterval={onTeeInterval}
          bestBall={format.isBestBall}
          teamOf={teamOfId}
          nameOf={nameOf}
        />
      ) : null}

      {parts.tee ? (
        <TeePerPlayer
          players={players}
          nameOf={nameOf}
          hcpOf={hcpOf}
          teeNote={teeNote}
          teeAvailability={teeAvailability}
          teeRatings={teeRatings}
          tees={tees}
          roundTee={roundTee}
          onTee={onTee}
          onTeeBox={onTeeBox}
        />
      ) : null}
    </View>
  );
}

/** «Starttider» og «Tid mellom flightene» (`Nyttspill-forslag-starttider`). */
function StartTimes({
  groups,
  interval,
  onInterval,
  bestBall,
  teamOf,
  nameOf,
}: {
  groups: readonly StartGroup[];
  interval: TeeInterval;
  onInterval: (minutes: TeeInterval) => void;
  bestBall: boolean;
  teamOf: (id: string) => number | null;
  nameOf: (id: string) => string;
}) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  const first = groups[0]?.teeOffAt ?? null;
  const aside = first ? TEAMS_TEXT.startTimesFirstOut(formatClock(first) ?? '') : null;
  const teamsIn = (players: readonly { user_id: string }[]) =>
    [...new Set(players.map((p) => teamOf(p.user_id)).filter((t): t is number => t !== null))].sort((a, b) => a - b);
  const second = groups[1];
  const note =
    second?.teeOffAt == null
      ? TEAMS_TEXT.startTimesNote
      : bestBall
        ? TEAMS_TEXT.startTimesNoteFlight(formatClock(second.teeOffAt) ?? '', second.group)
        : TEAMS_TEXT.startTimesNoteTeam(formatClock(second.teeOffAt) ?? '', teamsIn(second.players)[0] ?? second.group);
  return (
    <View testID="create-start-times">
      <Part heading={TEAMS_TEXT.startTimesHeading} aside={aside}>
        <View style={[styles.list, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {groups.map((g, i) => (
            <View
              key={g.group}
              style={[styles.startRow, wrap.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
              testID={`create-start-group-${g.group}`}
            >
              <View style={[styles.startTime, wrap.row && styles.startTimeWide]} testID={`create-start-time-${g.group}`}>
                <Text style={[styles.clock, { color: colors.text }]}>
                  {g.teeOffAt != null
                    ? formatClock(g.teeOffAt)
                    : g.offsetMinutes === 0
                      ? TEAMS_TEXT.startTimesFirst
                      : TEAMS_TEXT.startTimesOffset(g.offsetMinutes)}
                </Text>
                <Text style={[styles.groupLabel, { color: colors.muted }]}>
                  {bestBall ? TEAMS_TEXT.flightLabel(g.group) : TEAMS_TEXT.startGroupTeams(teamsIn(g.players))}
                </Text>
              </View>
              <Text style={[styles.groupNames, wrap.text, { color: colors.text }]}>
                {formatNameList(g.players.map((p) => nameOf(p.user_id)))}
              </Text>
            </View>
          ))}
        </View>
      </Part>
      <Part heading={TEAMS_TEXT.teeIntervalHeading} aside={null}>
        <View style={styles.buttons}>
          {TEE_INTERVAL_CHOICES.map((minutes) => {
            const selected = interval === minutes;
            return (
              <Tap
                key={minutes}
                testID={`create-tee-interval-${minutes}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onInterval(minutes)}
                style={[
                  styles.interval,
                  selected
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.intervalText, { color: selected ? colors.onPrimary : colors.text }]}>
                  {TEAMS_TEXT.teeIntervalChoice(minutes)}
                </Text>
              </Tap>
            );
          })}
        </View>
        <Text style={[styles.description, { color: colors.muted }]}>{note}</Text>
      </Part>
    </View>
  );
}

/** En del av skjermen: kicker i setningsform (DESIGN.md), og antallet til høyre på den første. */
function Part({ heading, aside, children }: { heading: string; aside: string | null; children: ReactNode }) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  return (
    <View style={styles.part}>
      <View style={[styles.partHead, wrap.row]}>
        <Text style={[styles.kicker, { color: colors.muted }]} accessibilityRole="header">
          {heading}
        </Text>
        {aside ? <Text style={[styles.aside, { color: colors.muted }]}>{aside}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/** Nettets sekundære chip-knapp: 44 høy, ramme, halvfet. */
function ChipButton({
  testID,
  label,
  disabled = false,
  onPress,
}: {
  testID: string;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }, disabled && styles.dimmed]}
    >
      <Text style={[styles.chipText, { color: colors.text }]}>{label}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  part: { marginTop: 18, gap: 8 },
  partHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  kicker: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  aside: { ...interLine(12, 16), flexShrink: 1 },
  description: { ...interLine(12, 17), paddingHorizontal: 4 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: TAP, paddingHorizontal: 14, borderRadius: PILL, borderWidth: 1, justifyContent: 'center' },
  chipText: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  dimmed: { opacity: 0.5 },
  balance: { ...interLine(12, 17), paddingHorizontal: 4 },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  stripText: { flex: 1, ...interLine(13, 18) },
  stripLead: { fontFamily: FONTS.sansSemiBold },
  // 44 høy (#3097 tillegg 5, punkt 11); stripa har 6 over og under i stedet for 10, så den er like høy som før.
  stripCancel: { minHeight: TAP, paddingHorizontal: 12, borderRadius: PILL, borderWidth: 1, justifyContent: 'center' },
  stripCancelText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderWidth: 1, borderRadius: 16, padding: 10, gap: 6 },
  // Med stor skrift ett kort i bredden, og handicapet under navnet når det ikke får plass (#3044).
  gridStacked: { flexDirection: 'column', flexWrap: 'nowrap' },
  cardBeside: { flexBasis: '48%', flexGrow: 1 },
  tileWraps: { flexWrap: 'wrap', paddingVertical: 8, rowGap: 2 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  cardTitle: { ...interLine(13, 17), fontFamily: FONTS.sansSemiBold },
  cardAside: { ...interLine(11, 14) },
  // #2479: the name field on the card (`Nyttspill-forslag-lagnavn`): 44 high, 10 radius, Fraunces 16.
  nameField: {
    minHeight: TAP,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nameInput: { flex: 1, minHeight: TAP, paddingVertical: 0, ...fraunces(600, 16, 20) },
  namePencil: { ...interLine(13, 16) },
  tile: {
    minHeight: TAP,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  inlineTile: { paddingHorizontal: 14 },
  tileName: { flexShrink: 1, ...interLine(13, 17), fontFamily: FONTS.sansSemiBold },
  tileMeta: { ...interLine(12, 16), fontVariant: ['tabular-nums'] },
  free: { minHeight: TAP, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  moveHere: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  hcpRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 6 },
  hcpLabel: { ...interLine(12, 16) },
  hcpValue: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, fontVariant: ['tabular-nums'] },
  subKicker: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, paddingHorizontal: 4, paddingTop: 10, paddingBottom: 8 },
  unassignedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  list: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  flightRow: { paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  // #3105: lagmerket og navnet står sammen og beholder plassen. Får ikke tegnene
  // plass ved siden av, går de til en egen linje (som spillersteget).
  flightHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 8 },
  flightWho: { flexDirection: 'row', alignItems: 'center', gap: 10, flexGrow: 1, flexShrink: 1, flexBasis: 170, minWidth: 170 },
  flightWhoWraps: { minWidth: 0 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { ...interLine(11, 14), fontFamily: FONTS.sansSemiBold },
  rowName: { flex: 1, ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  startRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  startTime: { width: 72 },
  startTimeWide: { width: 'auto', maxWidth: '100%' },
  clock: { ...fraunces(600, 20, 24), fontVariant: ['tabular-nums'] },
  groupLabel: { ...interLine(11, 14) },
  groupNames: { flex: 1, ...interLine(14, 20) },
  interval: { minHeight: TAP, paddingVertical: 8, paddingHorizontal: 14, borderRadius: PILL, borderWidth: 1, justifyContent: 'center' },
  intervalText: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
