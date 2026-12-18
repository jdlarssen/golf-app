'use client';

/**
 * TeamsAssignmentSection — alt som kommer ETTER spiller-velgeren og FØR
 * advanced-innstillingene.
 *
 * Ansvar: per modus rendrer denne seksjonen relevante under-blokker:
 *  - matchplay → sider-grid (side 1 + side 2)
 *  - best-ball-netto → lag-grid (opptil 20 par) + «Trekk tilfeldig»/«Tøm lag» + flights
 *  - par-stableford → lag-grid (opptil 20 par) + «Trekk tilfeldig»/«Tøm lag» + per-spiller-tee
 *  - scramble-familien (texas/ambrose/florida/shamble) → lag-grid (2–4 per lag
 *    for texas/ambrose, 3–4 for florida/shamble, jf. TEAM_FORMAT_TEAM_SIZES;
 *    antall lagkort vokser med valgte spillere, jf. `teamGridShape`, #2148, #2079)
 *    + «Trekk tilfeldig»/«Tøm lag» + per-spiller-tee (#2012)
 *  - patsome / lag-matchplay → lag-grid + «Jevne lag»/«Tøm lag», ingen
 *    tilfeldig trekning (#2478)
 *  - every other format (stableford, solo strokeplay, Wolf, Nassau, Skins,
 *    Bingo Bango Bongo, Nines, Round Robin, Acey Deucey) → only tee per player
 *
 * Tee per player shows in every format but best ball, which carries the M/D/J
 * toggle in its flights part (#2437). Which parts show is
 * `teamsAssignmentParts`.
 *
 * Nummerering speiler GameForm-stacked-layouten («4. Lag», «5. Flights»,
 * «5. Tee per spiller»). Wizard-en kan be om å droppe det nummeriske
 * prefiket via `hideNumbering`-flagget — wizard-stegene har sin egen
 * stepper-tittel.
 *
 * #2321: drawn as the step 4 artboards (`Nyttspill-4-lag`, `-4-sider` and the
 * TEE PER SPILLER block on `-4-tee-gjest`), in the wizard's second screen and
 * in GameForm alike. Each part is a kicker (`FormSection`, its `<h2>` inside
 * the legend) over team cards (`SlotCard`) or a row list. Every part keeps a
 * `<section>` around it. The logic is unchanged.
 *
 * #2456: the team and side cards are filled by tapping — the player first, then
 * the team (`Nyttspill-forslag-lag-tapp`), as the Startlista does for flights
 * (#2289). A picked player turns forest green and a strip says who is picked;
 * a team with room gets a dashed «Flytt hit» row, a tap on a player on another
 * team swaps the two, and players without a team stand under «Uten lag». The
 * state is the same: `assignPlayerToSlot`, `assignPlayerToSide` and the new
 * `swapPlayerTeams` write `teamByPlayer`/`flightByPlayer` as the lists did.
 *
 * #2478: «Jevne lag» comes first in the button row (`Nyttspill-forslag-jevne-lag`):
 * it deals the players by handicap index, the best with the weakest
 * (`drawBalancedTeams`). Patsome and team matchplay get it too, without the
 * random draw. Each tile on a team card shows the player's index, each card
 * with a counted player the team's sum, or average when the teams differ in
 * size, and a line under the buttons says how far apart the teams are. The
 * numbers follow whatever the layout is, so they stay true after a random draw
 * or moves by tap; the line explains the deal only while the teams are what it
 * gave. The button is a secondary chip like the others, not a filled toggle.
 *
 * #2451: with more than one start group a fifth part shows each group's start
 * time and the minutes between them (`Nyttspill-forslag-starttider`): best
 * ball under the flights, the other team formats under the teams. The groups
 * come from `state.startGroups` (the shared rule in `flightTeeTimes.ts`); the
 * choice is posted by the always-mounted `tee_interval_minutes` mirror.
 */

import { useEffect, useId, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { TEE_INTERVAL_CHOICES } from '@/lib/games/flightTeeTimes';
import type { PlayerOption } from '../GameForm';
import type { GameFormState } from '../useGameFormState';
import { Button } from '@/components/ui/Button';
import { CardSelect } from '@/components/ui/CardField';
import { FormSection } from '@/components/ui/FormSection';
import { MiniChip } from '@/components/ui/MiniChip';
import { UNAVAILABLE_OPTION_CLASSES } from '@/components/ui/SegmentedField';
import { SlotCard } from '@/components/ui/SlotCard';
import { useRovingFocus } from '@/hooks/useRovingFocus';
import {
  maxTeamsForSize,
  teamGridShape,
  teamNumberRange,
} from '@/lib/games/teamFormatLimits';
import { formatHcpDisplay } from '@/lib/handicap/signFormat';
import {
  formatListLocale,
  formatNumber,
  formatTeeOffClockLocale,
  formatTeeOffTimeLocale,
} from '@/lib/i18n/format';
import { playerName, playerShortName } from '@/lib/names/playerName';
import { PlayerTile } from './PlayerTile';
import { playerOptionShortName } from './playerLabels';

type Props = {
  state: GameFormState;
  players: PlayerOption[];
  /**
   * Når true, dropper «4. »/«5. »-prefikser i headings. Wizard-en bruker
   * stepper-header for nummerering, så heading-en blir kun «Lag»/«Sider»
   * inne i wizard-stegene.
   */
  hideNumbering?: boolean;
  /**
   * #2321: the count of selected players right-aligned in the first part's
   * kicker («8 spillere valgt», «2 av 2 spillere valgt»). Only the wizard's
   * second screen turns it on: GameForm shows the count in its VALGTE row.
   */
  showSelectedCount?: boolean;
};

const GENDER_CATEGORIES = ['M', 'D', 'J'] as const;

/**
 * M/D/J-kategorivelger for én spiller. Brukt to steder (flight-grid og
 * tee-per-spiller), så logikken for å disable en kategori tee-en mangler
 * rating for (#721) bor ett sted. En utilgjengelig kategori er `disabled`
 * med en forklarende `title`; klem-ved-tee-bytte i hooken sørger for at
 * ingen spiller står igjen på en utilgjengelig kategori.
 *
 * #2240: a radiogroup named after the player (roving tabindex + arrow keys),
 * and every selected category uses the primary pair — the old «J» fill
 * (bg-muted + text-text) read at 1.4:1, and «D» (accent + text) at 1.5:1 in
 * the dark theme.
 *
 * #2321: 44 × 44 px tiles as the step 4 artboards draw them, so the hit area
 * needs no tap-extend. An unavailable category is a dashed, faded tile
 * (`UNAVAILABLE_OPTION_CLASSES`, shared with the guest form's pills, #2437).
 */
function PlayerGenderToggle({
  pid,
  teeChoiceFor,
  setPlayerGenders,
  teeGenderAvailability,
  ariaLabel,
  unavailableTitle,
}: {
  pid: string;
  teeChoiceFor: GameFormState['teeChoiceFor'];
  setPlayerGenders: GameFormState['setPlayerGenders'];
  teeGenderAvailability: GameFormState['teeGenderAvailability'];
  ariaLabel: string;
  unavailableTitle: string;
}) {
  // #2209: the same value `PlayerTeeChoiceInputs` sends — what is shown is
  // what the server gets.
  const current = teeChoiceFor(pid);
  const select = (g: (typeof GENDER_CATEGORIES)[number]) =>
    setPlayerGenders((prev) => ({ ...prev, [pid]: g }));
  const rovingProps = useRovingFocus(
    GENDER_CATEGORIES,
    current,
    select,
    (g) => !teeGenderAvailability[g],
  );
  return (
    <div className="flex shrink-0 gap-1.5" role="radiogroup" aria-label={ariaLabel}>
      {GENDER_CATEGORIES.map((g, idx) => {
        const unavailable = !teeGenderAvailability[g];
        const selected = current === g;
        return (
          <button
            key={g}
            {...rovingProps(idx)}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={unavailable}
            title={unavailable ? unavailableTitle : undefined}
            onClick={() => select(g)}
            // pb-0.5: the letter sits 1 px higher in the 44 px tile, as the artboards draw it.
            className={`flex h-11 w-11 items-center justify-center rounded-xl pb-0.5 font-sans text-sm font-semibold leading-[normal] transition-colors ${
              unavailable
                ? UNAVAILABLE_OPTION_CLASSES
                : selected
                  ? 'bg-primary text-white dark:text-bg'
                  : 'border border-border bg-surface text-text hover:bg-primary-soft'
            }`}
          >
            {g}
          </button>
        );
      })}
    </div>
  );
}

type PartsState = Pick<
  GameFormState,
  | 'selectedPlayerIds'
  | 'isMatchplay'
  | 'requiresTeams'
  | 'isBestBall'
  | 'isParStableford'
  | 'isPatsome'
  | 'isTeamMatchplay'
  | 'isTexas'
  | 'isAmbrose'
  | 'isFlorida'
  | 'isShamble'
  | 'teamSize'
  | 'teamsComplete'
>;

/**
 * Which of the four parts (sides / team grid / flights / tee per player) the
 * section renders for the current state. The component and
 * `teamsAssignmentHasContent` both read it, so the guards live in one place.
 */
export function teamsAssignmentParts(state: PartsState): {
  sides: boolean;
  teams: boolean;
  flights: boolean;
  tee: boolean;
} {
  const n = state.selectedPlayerIds.length;
  return {
    sides: state.isMatchplay && n > 0,
    teams:
      state.requiresTeams &&
      ((state.isBestBall && n >= 2) ||
        (state.isParStableford && n >= 2) ||
        (state.isTexas && n >= state.teamSize) ||
        (state.isAmbrose && n >= state.teamSize) ||
        (state.isFlorida && n >= state.teamSize) ||
        (state.isShamble && n >= state.teamSize) ||
        (state.isPatsome && n >= 2) ||
        (state.isTeamMatchplay && n >= 2)),
    flights: state.isBestBall && state.teamsComplete,
    // #2437: the publish guard (`playersWithUnratedCategory`) checks every
    // selected player in every format, so the M/D/J toggle must exist wherever
    // players are picked. Best ball carries it in the flights part.
    tee: n > 0 && !state.isBestBall,
  };
}

/**
 * #909: forteller om TeamsAssignmentSection vil rendre noe innhold for
 * gjeldende state. GameForm bruker den til å bestemme om «Inndeling»-
 * Disclosure-panelet skal vises i det hele tatt (et tomt panel ville vært
 * forvirrende). Both this and the component read `teamsAssignmentParts`.
 */
export function teamsAssignmentHasContent(state: GameFormState): boolean {
  const { sides, teams, flights, tee } = teamsAssignmentParts(state);
  return sides || teams || flights || tee;
}

/**
 * #2478: the line under the buttons once a team has players: why the teams
 * look as they do (only while they are what «Jevne lag» gave and everyone on
 * the cards is counted), how far apart the strongest and the weakest fully
 * counted teams are (two or more of them), and how many players were left out.
 * Team matchplay is two sides of two: while one side is short its cards show
 * averages, and «samlet handicap mellom sidene» would not fit, so that part
 * waits for 2 + 2. Mounted at all times so a screen reader hears it appear;
 * empty, it has no height.
 */
function BalanceLine({
  teamHcp,
  sides,
  explain,
  uncountedCount,
}: {
  teamHcp: GameFormState['teamHcp'];
  sides: boolean;
  explain: boolean;
  uncountedCount: number;
}) {
  const t = useTranslations('wizard.sections.teams');
  const locale = useLocale() as AppLocale;
  const spreadKey = sides
    ? 'balanceSpreadSides'
    : teamHcp.mode === 'sum'
      ? 'balanceSpreadSum'
      : 'balanceSpreadAverage';
  const spreadText =
    teamHcp.spread !== null && (!sides || teamHcp.mode === 'sum')
      ? t(spreadKey, {
          spread: formatNumber(teamHcp.spread, locale, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }),
        })
      : null;
  const hasTeams = teamHcp.values.length > 0;
  const text = [
    explain && spreadText ? t(sides ? 'balanceExplainSides' : 'balanceExplain') : null,
    spreadText,
    hasTeams && uncountedCount > 0 ? t('balanceUncounted', { count: uncountedCount }) : null,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <p
      data-testid="balance-line"
      aria-live="polite"
      className="px-1 pb-2.5 font-sans text-xs leading-[1.45] text-muted empty:pb-0"
    >
      {text}
    </p>
  );
}

/** A part's kicker: the `<h2>` sits inside the legend so it stays a heading. */
function PartLegend({ children }: { children: ReactNode }) {
  return <h2>{children}</h2>;
}

/**
 * #2451: «Starttider» and «Tid mellom flightene» (`Nyttspill-forslag-starttider`).
 * One row per start group: the clock time in Fraunces (or «+10 min» while the
 * round has no tee-off), the group under it («Flight 2», «Lag 3», «Lag 1 og
 * 2»), the names to the right. Under it the three choices, 44 px high. The
 * artboard's tracked capitals are the wizard's sentence-case kickers here, as
 * the unslop guard wants (#2728).
 */
function StartTimesPart({
  state,
  nameOf,
}: {
  state: GameFormState;
  nameOf: (pid: string) => string | null;
}) {
  const t = useTranslations('wizard.sections.teams');
  const locale = useLocale() as AppLocale;
  const { startGroups, teeIntervalMinutes, setTeeIntervalMinutes, isBestBall, teamByPlayer } = state;
  // #3099: the times are on the round's clock. The rows' narrow time column
  // shows the bare clock; the lines of text say «lokal tid».
  const zone = state.teeOffZone;
  const clock = (iso: string) => formatTeeOffTimeLocale(new Date(iso), locale, zone);
  const clockText = (iso: string) => formatTeeOffClockLocale(new Date(iso), locale, zone);
  const first = startGroups[0]?.teeOffAt ?? null;
  const aside =
    first == null
      ? undefined
      : teeIntervalMinutes == null
        ? t('startTimesAllOut', { time: clockText(first) })
        : t('startTimesFirstOut', { time: clockText(first) });
  /** The teams in a group, in order: «Lag 3», or «Lag 1 og 2» for two pairs. */
  const teamsOf = (players: readonly { user_id: string }[]) =>
    [...new Set(players.map((p) => teamByPlayer[p.user_id]).filter((n) => n !== undefined))].sort(
      (a, b) => a - b,
    );
  const groupLabel = (group: number, players: readonly { user_id: string }[]) => {
    if (isBestBall) return t('flightLabel', { flight: group });
    const teams = teamsOf(players);
    return t('startGroupTeams', {
      count: teams.length,
      teams: formatListLocale(teams.map(String), locale),
    });
  };
  const second = startGroups[1];
  const note =
    second?.teeOffAt == null || teeIntervalMinutes == null
      ? t('startTimesNote')
      : isBestBall
        ? t('startTimesNoteFlight', { time: clockText(second.teeOffAt), flight: second.group })
        : t('startTimesNoteTeam', { time: clockText(second.teeOffAt), team: teamsOf(second.players)[0] ?? second.group });

  return (
    <section data-testid="start-times">
      <FormSection variant="list" legend={<PartLegend>{t('startTimesHeading')}</PartLegend>} aside={aside}>
        {startGroups.map((g) => (
          <div key={g.group} className="flex min-h-[64px] items-center gap-3 px-3.5 py-2.5">
            <span className="w-16 shrink-0">
              <span className="block font-serif text-xl font-semibold tabular-nums leading-[normal]">
                {g.teeOffAt != null
                  ? clock(g.teeOffAt)
                  : g.offsetMinutes === 0
                    ? t('startTimesFirst')
                    : t('startTimesOffset', { minutes: g.offsetMinutes })}
              </span>
              <span className="block font-sans text-[11px] leading-[normal] text-muted">
                {groupLabel(g.group, g.players)}
              </span>
            </span>
            <span className="min-w-0 flex-1 font-sans text-sm leading-[1.4] text-text">
              {formatListLocale(
                g.players.map((p) => nameOf(p.user_id)).filter((n): n is string => n !== null),
                locale,
              )}
            </span>
          </div>
        ))}
      </FormSection>
      <FormSection variant="bare" legend={<PartLegend>{t('teeIntervalHeading')}</PartLegend>}>
        <div className="flex flex-wrap gap-2">
          {TEE_INTERVAL_CHOICES.map((minutes) => {
            const selected = teeIntervalMinutes === minutes;
            return (
              <button
                key={minutes}
                type="button"
                aria-pressed={selected}
                data-testid={`tee-interval-${minutes}`}
                onClick={() => setTeeIntervalMinutes(minutes)}
                className={`h-11 whitespace-nowrap rounded-full px-3.5 font-sans text-sm font-semibold leading-[normal] transition-colors ${
                  selected
                    ? 'bg-primary text-white dark:text-bg'
                    : 'border border-border bg-surface text-text hover:bg-primary-soft'
                }`}
              >
                {t('teeIntervalChoice', { minutes })}
              </button>
            );
          })}
        </div>
        <p className="px-1 pt-2.5 font-sans text-xs leading-[1.45] text-muted">{note}</p>
      </FormSection>
    </section>
  );
}

export function TeamsAssignmentSection({
  state,
  players,
  hideNumbering = false,
  showSelectedCount = false,
}: Props) {
  const t = useTranslations('wizard.sections.teams');
  const tPlayers = useTranslations('wizard.sections.players');
  const locale = useLocale() as AppLocale;
  const pendingLabel = tPlayers('pendingLabel');
  const idPrefix = useId();

  const shortName = (p: PlayerOption) => playerOptionShortName(p, pendingLabel);
  const {
    gameMode,
    selectedPlayerIds,
    teamByPlayer,
    flightByPlayer,
    teeChoiceFor,
    setPlayerGenders,
    teeGenderAvailability,
    playersByTeam,
    isBestBall,
    isParStableford,
    isMatchplay,
    isTexas,
    isAmbrose,
    isFlorida,
    isShamble,
    isPatsome,
    isTeamMatchplay,
    teamSize,
    canDrawRandomTeams,
    drawRandomTeams,
    canDrawBalancedTeams,
    drawBalancedTeams,
    isBalancedLayout,
    teamHcp,
    clearTeams,
    assignPlayerToSlot,
    assignPlayerToSide,
    swapPlayerTeams,
    setFlightForPlayer,
    teamDefaultFlight,
  } = state;
  const n = selectedPlayerIds.length;

  // #2456: tap a player, then a team. `selectedId` is dropped when the player
  // leaves the roster, so a stale pick never shows a strip.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const selectedId =
    pickedId !== null && selectedPlayerIds.includes(pickedId) ? pickedId : null;
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickedId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedId]);

  const playerById = (pid: string) => players.find((p) => p.id === pid);
  const fullName = (p: PlayerOption) =>
    p.pending ? (p.email ?? pendingLabel) : (playerName(p) ?? p.email ?? pendingLabel);
  // The tiles and the strip name a player by first name, the full name only
  // where two picked players share one (#2286), as the artboard draws «Marte».
  const pickedNames = selectedPlayerIds.map((pid) => {
    const p = playerById(pid);
    return p ? fullName(p) : null;
  });
  const tileName = (p: PlayerOption) =>
    p.pending ? shortName(p) : (playerShortName(p, pickedNames.filter((n) => n !== fullName(p))) ?? shortName(p));
  const selectedPlayer = selectedId ? playerById(selectedId) : undefined;
  const selectedTeam = selectedId ? teamByPlayer[selectedId] : undefined;
  // Singles matchplay fills one player per side through `assignPlayerToSide`;
  // every other card fills a slot through `assignPlayerToSlot`.
  const usesSideAssign = isMatchplay;
  const cardsAreSides = isMatchplay || isTeamMatchplay;
  const unassignedPlayers = selectedPlayerIds
    .filter((pid) => teamByPlayer[pid] === undefined)
    .map(playerById)
    .filter((p): p is PlayerOption => p !== undefined);

  function moveSelectedTo(team: number) {
    if (!selectedId) return;
    setPickedId(null);
    if (usesSideAssign) assignPlayerToSide(team as 1 | 2, selectedId);
    else assignPlayerToSlot(team, playersByTeam[team].length, selectedId);
  }

  /** A tap on a player standing on `team`: swap with the picked one, or pick this one. */
  function pressTeamPlayer(pid: string, team: number) {
    if (!selectedId || selectedId === pid) {
      setPickedId((cur) => (cur === pid ? null : pid));
      return;
    }
    if (selectedTeam === team) {
      setPickedId(pid);
      return;
    }
    setPickedId(null);
    if (usesSideAssign) {
      // Matchplay: the side takes the picked player, and the one standing there
      // goes to the picked player's side, or out when the picked one had none.
      assignPlayerToSide(team as 1 | 2, selectedId);
    } else if (selectedTeam === undefined) {
      assignPlayerToSlot(team, playersByTeam[team].indexOf(pid), selectedId);
    } else {
      swapPlayerTeams(selectedId, pid);
    }
  }

  // The strip is mounted at all times so a screen reader hears it appear. With
  // no team that can take the picked player, but a player on another team to
  // trade with, it says so: «Flytt hit» does not exist then, and the default
  // text would ask for a tap that does nothing.
  const renderPickStrip = () => {
    let stripText: ReactNode = null;
    if (selectedPlayer) {
      const cardTeams = showSides ? [1, 2] : teamNumberRange(gridTeamCount);
      const cardSlots = showSides ? 1 : slotCount;
      const hasMoveTarget = cardTeams.some(
        (team) => team !== selectedTeam && playersByTeam[team].length < cardSlots,
      );
      const canSwap = selectedPlayerIds.some(
        (pid) =>
          pid !== selectedId &&
          teamByPlayer[pid] !== undefined &&
          teamByPlayer[pid] !== selectedTeam,
      );
      const key =
        !hasMoveTarget && canSwap
          ? 'selectedStripSwap'
          : cardsAreSides
            ? 'selectedStripSide'
            : 'selectedStrip';
      stripText = t.rich(key, {
        name: tileName(selectedPlayer),
        b: (chunks) => <span className="font-semibold">{chunks}</span>,
      });
    }
    return (
      <>
        <p role="status" className="sr-only">
          {stripText}
        </p>
        {stripText && (
          <div
            data-focus-surface="strong"
            className="mb-2.5 flex items-center justify-between gap-2.5 rounded-xl bg-select-strip px-3 py-2.5 text-[13px] text-bg dark:text-bg-tint"
          >
            <span aria-hidden>{stripText}</span>
            <button
              type="button"
              onClick={() => setPickedId(null)}
              className="tap-extend h-9 shrink-0 rounded-full border border-[rgba(248,246,240,0.4)] px-2.5 text-[12px] font-semibold [--tap-extend:-5px_0]"
            >
              {t('cancel')}
            </button>
          </div>
        )}
      </>
    );
  };

  /**
   * One team or side card (#2456): its players as tiles, the first free slot as
   * the dashed «Flytt hit» row while a player from elsewhere is picked, and
   * quiet empty rows for the rest. A card with no room, or the picked player's
   * own, has the ordinary frame and no «Flytt hit».
   *
   * #2478: a team card (`withHcp`) shows each player's index and, once it has
   * players, the team's sum or average under a divider, or «–» while one of
   * them has no index. Singles matchplay's one-player sides do not.
   */
  const renderCard = (team: number, slots: number, withHcp = false) => {
    const members = playersByTeam[team]
      .map(playerById)
      .filter((p): p is PlayerOption => p !== undefined);
    const hasRoom = members.length < slots;
    const isTarget = selectedPlayer !== undefined && selectedTeam !== team && hasRoom;
    const label = cardsAreSides ? t('sideTeamLabel', { team }) : t('teamLabel', { team });
    const hcpValue = teamHcp.values[team - 1] ?? null;
    return (
      <SlotCard
        key={team}
        data-testid={`team-card-${team}`}
        target={isTarget}
        title={
          <span className="flex items-baseline justify-between gap-2">
            <span>{label}</span>
            {isBestBall && (
              <span className="font-sans text-[11px] font-normal text-muted">
                {t('flightLabel', { flight: teamDefaultFlight(team) })}
              </span>
            )}
          </span>
        }
      >
        {members.map((p) => (
          <PlayerTile
            key={p.id}
            name={tileName(p)}
            fullName={fullName(p)}
            pressed={p.id === selectedId}
            swapLabel={
              selectedPlayer && selectedTeam !== team
                ? t('swapLabel', { name: fullName(selectedPlayer), other: fullName(p) })
                : undefined
            }
            onPress={() => pressTeamPlayer(p.id, team)}
            // An invitee still carries the 54.0 default, not a real index.
            meta={withHcp ? (p.pending ? '–' : formatHcpDisplay(p.hcp_index, locale)) : undefined}
          />
        ))}
        {Array.from({ length: slots - members.length }, (_, i) =>
          isTarget && selectedPlayer && i === 0 ? (
            <button
              key={`free-${i}`}
              type="button"
              aria-label={t(cardsAreSides ? 'moveHereSideLabel' : 'moveHereLabel', {
                name: fullName(selectedPlayer),
                team,
              })}
              onClick={() => moveSelectedTo(team)}
              className="flex min-h-[44px] items-center justify-center rounded-xl border border-dashed border-border font-sans text-xs font-semibold leading-[normal] text-primary"
            >
              {t('moveHere')}
            </button>
          ) : (
            <div
              key={`free-${i}`}
              aria-hidden
              className="min-h-[44px] rounded-xl border border-dashed border-border"
            />
          ),
        )}
        {withHcp && members.length > 0 && (
          <div
            data-testid="team-hcp"
            className="flex justify-between gap-2 border-t border-row-divider-warm pt-1.5 font-sans text-xs leading-[normal] text-muted"
          >
            <span>{t(teamHcp.mode === 'sum' ? 'teamHcpSum' : 'teamHcpAverage')}</span>
            <span className="font-semibold tabular-nums text-text">
              {hcpValue === null ? '–' : formatHcpDisplay(hcpValue, locale)}
            </span>
          </div>
        )}
      </SlotCard>
    );
  };

  /** «Uten lag»/«Uten side»: everyone picked without a team; gone when all have one. */
  const renderUnassigned = () =>
    unassignedPlayers.length > 0 && (
      <div>
        <p className="px-1 pb-2 pt-[18px] font-sans text-xs font-semibold leading-[normal] text-muted">
          {t(cardsAreSides ? 'unassignedSidesHeading' : 'unassignedHeading')}
        </p>
        <div className="flex flex-wrap gap-2">
          {unassignedPlayers.map((p) => (
            <PlayerTile
              key={p.id}
              inline
              name={tileName(p)}
              fullName={fullName(p)}
              pressed={p.id === selectedId}
              onPress={() => setPickedId((cur) => (cur === p.id ? null : p.id))}
            />
          ))}
        </div>
      </div>
    );

  const numberPrefix = (num: string) => (hideNumbering ? '' : `${num}. `);
  // Tee-per-spiller-seksjonen får 5. når matchplay/par/texas (siden 4. Lag er over),
  // ellers 4. for solo. Wizard hopper over prefiket helt.
  const teePerPlayerPrefix = hideNumbering
    ? ''
    : isParStableford ||
        isMatchplay ||
        isTexas ||
        isAmbrose ||
        isFlorida ||
        isShamble ||
        isPatsome ||
        isTeamMatchplay
      ? '5. '
      : '4. ';

  const {
    sides: showSides,
    teams: showTeams,
    flights: showFlights,
    tee: showTee,
  } = teamsAssignmentParts(state);
  const firstPart = showSides ? 'sides' : showTeams ? 'teams' : showFlights ? 'flights' : 'tee';
  const countText = isMatchplay
    ? tPlayers('counterMatchplay', { count: n })
    : n === 1
      ? tPlayers('counterSingular', { count: n })
      : tPlayers('counterPlural', { count: n });
  const asideFor = (part: typeof firstPart) =>
    showSelectedCount && part === firstPart ? countText : undefined;

  // Lagnumre med spillere, stigende. Brukes av flight-seksjonen og for å
  // holde et lag med spillere synlig selv om rutenettet ellers ville krympet.
  const teamsWithPlayers = Object.keys(playersByTeam)
    .map(Number)
    .filter((team) => playersByTeam[team].length > 0)
    .sort((a, b) => a - b);
  const highestTeamWithPlayers = teamsWithPlayers.at(-1) ?? 0;
  // Plasser per lagkort og antall lagkort bor i `teamGridShape` (#2079), samme
  // regel som hooken løser spillere mot når formen krymper. #2148: rutenettet
  // vokser med valgte spillere, og et lag som alt har spillere vises alltid —
  // 13 lag trukket à 3 og så byttet til à 4 skal ikke skjule lag 11–13.
  // Lag-matchplay er 2v2 og har alltid to sider.
  const { slotsPerTeam: slotCount, teamCount: gridTeamCount } = teamGridShape(
    gameMode,
    teamSize,
    n,
    highestTeamWithPlayers,
  );
  // Best ball: to par per flight, så flight-valgene går til flighten det
  // høyeste laget hører hjemme i — eller høyere hvis arrangøren alt har
  // flyttet noen dit.
  const highestChosenFlight = Math.max(
    0,
    ...teamsWithPlayers.flatMap((team) =>
      playersByTeam[team].map((pid) => flightByPlayer[pid] ?? 0),
    ),
  );
  const flightOptions = teamNumberRange(
    Math.max(1, Math.ceil(highestTeamWithPlayers / 2), highestChosenFlight),
  );

  function teamsDescription(): string {
    if (isTeamMatchplay) return t('teamsDescTeamMatchplay');
    const maxTeams = maxTeamsForSize(slotCount);
    if (isParStableford) return t('teamsDescParStableford', { maxTeams });
    if (isTexas || isAmbrose || isFlorida) {
      if (teamSize === 2) return t('teamsDescTexas2', { maxTeams });
      if (teamSize === 3) return t('teamsDescTexas3', { maxTeams });
      return t('teamsDescTexas4', { maxTeams });
    }
    if (isShamble) {
      if (teamSize === 3) return t('teamsDescShamble3', { maxTeams });
      return t('teamsDescShamble4', { maxTeams });
    }
    if (isPatsome) return t('teamsDescPatsome', { maxTeams });
    return t('teamsDescBestBall', { maxTeams });
  }

  const showDrawButtons =
    isBestBall || isParStableford || isTexas || isAmbrose || isFlorida || isShamble;
  // #2478: patsome and team matchplay have «Jevne lag» but no random draw, and
  // «Tøm lag» once someone is assigned.
  const showBalanceOnly = isPatsome || isTeamMatchplay;
  const anyAssigned = selectedPlayerIds.some((pid) => teamByPlayer[pid] !== undefined);

  return (
    <>
      {/* Matchplay: side-tilordning. Vises så snart admin har valgt minst én
          spiller (slik at admin kan tilordne side mens spiller-listen fylles
          ut). Lag/flight-grid-en for team-modi rendres aldri for matchplay. */}
      {showSides && (
        <section>
          <FormSection
            variant="bare"
            legend={<PartLegend>{numberPrefix('4')}{t('sidesHeading')}</PartLegend>}
            aside={asideFor('sides')}
            asideFlush
            description={t('sidesDescription')}
          >
            {renderPickStrip()}
            <div className="grid grid-cols-2 gap-2">
              {([1, 2] as const).map((side) => renderCard(side, 1))}
            </div>
          </FormSection>
          {renderUnassigned()}
        </section>
      )}

      {/* Lag — kun for team-modi (teamSize ≥ 2), synlig fra to spillere (best
          ball, par-stableford, patsome, lag-matchplay) eller én lagstørrelse
          (scramble-familien). Antall lagkort og plasser leses fra
          `teamFormatLimits` (#2009, #2148), samme kilde som validatoren. */}
      {showTeams && (
        <section>
          <FormSection
            variant="bare"
            // Team matchplay's cards are «Side 1/2», so the heading says sides
            // too, as on `Nyttspill-4-sider` (#2436).
            legend={
              <PartLegend>
                {numberPrefix('4')}
                {t(isTeamMatchplay ? 'sidesHeading' : 'teamsHeading')}
              </PartLegend>
            }
            aside={asideFor('teams')}
            description={teamsDescription()}
          >
            {/* «Jevne lag» first (#2478), then «Trekk tilfeldig»/«Tøm lag» for best
                ball, par-stableford and the scramble family (#2012). The draw
                deals teams of the chosen size; the button is disabled while the
                count leaves a leftover or needs more teams than the player cap
                allows (`canDrawRandomTeams`). «Jevne lag» follows the same rule,
                and for patsome and team matchplay its own (`canDrawBalancedTeams`). */}
            {(showDrawButtons || showBalanceOnly) && (
              <div className="flex flex-wrap gap-2 pb-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="chip"
                  className="leading-[normal]"
                  onClick={drawBalancedTeams}
                  disabled={!canDrawBalancedTeams}
                  data-testid="balance-teams"
                >
                  {t('balanceButton')}
                </Button>
                {showDrawButtons && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="chip"
                    // The artboards set the label at line-height normal.
                    className="leading-[normal]"
                    onClick={drawRandomTeams}
                    disabled={!canDrawRandomTeams}
                    data-testid="draw-random-teams"
                  >
                    {t('drawRandomButton')}
                  </Button>
                )}
                {(showDrawButtons || anyAssigned) && (
                  <Button type="button" variant="secondary" size="chip" className="leading-[normal]" onClick={clearTeams}>
                    {t('clearTeamsButton')}
                  </Button>
                )}
              </div>
            )}
            <BalanceLine
              teamHcp={teamHcp}
              sides={isTeamMatchplay}
              // Not while someone on the cards is uncounted: the deal cannot
              // say who the weakest is.
              explain={
                isBalancedLayout &&
                !teamHcp.uncounted.some((pid) => teamByPlayer[pid] !== undefined)
              }
              uncountedCount={
                teamHcp.uncounted.filter((pid) => playerById(pid)?.pending).length
              }
            />

            {renderPickStrip()}
            <div className="grid grid-cols-2 gap-2">
              {teamNumberRange(gridTeamCount).map((team) => renderCard(team, slotCount, true))}
            </div>
          </FormSection>
          {renderUnassigned()}
        </section>
      )}

      {/* Flights — kun for best-ball (standard to par per flight, #2148).
          Par-stableford skipper denne seksjonen siden flight-tilordning
          auto-mapper til team_number i payloaden. */}
      {showFlights && (
        <section>
          <FormSection
            variant="list"
            legend={<PartLegend>{numberPrefix('5')}{t('flightsHeading')}</PartLegend>}
            aside={asideFor('flights')}
            description={t('flightsDescription')}
          >
            {teamsWithPlayers.flatMap((team) =>
              playersByTeam[team].map((pid) => {
                // #2210: a rostered player the options list does not carry is
                // skipped instead of crashing the section (same guard as the
                // per-player tee list below).
                const p = players.find((x) => x.id === pid);
                if (!p) return null;
                const flight = flightByPlayer[pid] ?? teamDefaultFlight(team);
                return (
                  <div key={pid} className="flex flex-col gap-2 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MiniChip tone="neutral">{t('teamBadge', { team })}</MiniChip>
                      <span className="min-w-0 truncate font-sans text-[15px] font-semibold leading-[normal] text-text">
                        {shortName(p)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <PlayerGenderToggle
                        pid={pid}
                        teeChoiceFor={teeChoiceFor}
                        setPlayerGenders={setPlayerGenders}
                        teeGenderAvailability={teeGenderAvailability}
                        ariaLabel={t('teeGroupAriaLabel', { name: shortName(p) })}
                        unavailableTitle={t('categoryNotRated')}
                      />
                      <CardSelect
                        size="compact"
                        labelHidden
                        // 112 px at the row's end; in a narrow panel (GameForm) the
                        // row wraps and it drops below M/D/J, right-aligned, whole.
                        wrapperClassName="ml-auto w-[112px]"
                        id={`${idPrefix}-flight-${pid}`}
                        data-testid={`flight-select-${pid}`}
                        label={t('flightSelectAria', { name: shortName(p) })}
                        value={flight}
                        onChange={(e) => setFlightForPlayer(pid, Number(e.target.value))}
                      >
                        {flightOptions.map((f) => (
                          <option key={f} value={f}>
                            {t('flightLabel', { flight: f })}
                          </option>
                        ))}
                      </CardSelect>
                    </div>
                  </div>
                );
              }),
            )}
          </FormSection>
        </section>
      )}

      {/* #2451: start times per flight once the round has more than one start
          group; under the flights (best ball) or the teams. */}
      {state.startGroups.length > 1 && (
        <StartTimesPart
          state={state}
          nameOf={(pid) => {
            const p = playerById(pid);
            return p ? tileName(p) : null;
          }}
        />
      )}

      {/* Tee per player in every format without flights (#2437) — solo, the
          side games (Wolf, Nassau, Skins, Bingo Bango Bongo, Nines, Round
          Robin, Acey Deucey), matchplay and the team formats. Every format
          plays off course handicap per player (slope/CR per category), and the
          publish guard checks every player's category. Best ball handles the
          tee inside the flights part above. */}
      {showTee && (
        <section>
          <FormSection
            variant="list"
            legend={
              <PartLegend>
                {teePerPlayerPrefix}
                {t('teePerPlayerHeading')}
              </PartLegend>
            }
            aside={asideFor('tee')}
            description={t('teePerPlayerDescription')}
          >
            {selectedPlayerIds.map((pid) => {
              const p = players.find((x) => x.id === pid);
              if (!p) return null;
              return (
                <div key={pid} className="flex min-h-[60px] items-center gap-2.5 px-3.5 py-2">
                  {/* 1 px up, as the artboard's row draws the name (the box stays). */}
                  <span className="relative -top-px min-w-0 flex-1 truncate font-sans text-[15px] font-semibold leading-[normal] text-text">
                    {shortName(p)}
                  </span>
                  <PlayerGenderToggle
                    pid={pid}
                    teeChoiceFor={teeChoiceFor}
                    setPlayerGenders={setPlayerGenders}
                    teeGenderAvailability={teeGenderAvailability}
                    ariaLabel={t('teeGroupAriaLabel', { name: shortName(p) })}
                    unavailableTitle={t('categoryNotRated')}
                  />
                </div>
              );
            })}
          </FormSection>
        </section>
      )}
    </>
  );
}
