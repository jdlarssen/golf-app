// #3174: oppsettet av en cuprunde i appen: malvalget, oppsettet, ett spill og «Hvem mot
// hvem». Alt ligger i skjermen til du lagrer. Da sendes hele runden, og serveren sier hva som
// ikke går (`lib/cup/roundBuild.ts`). Skjermen regner aldri ut en regel selv.
//
// Et nytt forsøk etter at nettet falt ut, lager ikke to runder: `replaces` er rundekortene
// skjermen viste da den ble åpnet. Har cupen fått en runde siden, svarer ruta `round_changed`.
import { usePreventRemove } from '@react-navigation/native';
import { useMemo, useRef, useState, type RefObject } from 'react';
import { ScrollView } from 'react-native';
import type { AppCupGeneratePlan, AppCupGenerateView } from '../../../../../../lib/cup/appCupGenerateView';
import { groupsFromNumbers, type NumberedPlayer } from '../../../../../../lib/cup/cupGroups';
import { ROUND_TEMPLATES } from '../../../../../../lib/cup/cupTemplates';
import {
  draftFromSaved,
  draftTotals,
  newGame,
  pushedOutBy,
  regroup,
  swapOpponents,
  toRoundSetup,
  tradePlayers,
  withGame,
  type DraftGame,
  type DraftGroup,
  type DraftKind,
} from '../../../../../../lib/cup/roundDraft';
import { fetchCupGenerate, saveCupRound } from '../../../data/cupSetup';
import { formatNameList, shortNamesByUserId } from '../../../lib/display';
import { formatMessage } from '../../../lib/kavalkadeCopy';
import { ROUND_TEXT, groupCount, groupsReadyLine, matchCount, roundFailureText, roundSubtitle, swapQuestion } from '../../../lib/roundSetupCopy';
import { useTheme } from '../../../theme';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard } from '../../KeyboardInset';
import { GamePage } from './GamePage';
import { PairingPage } from './PairingPage';
import { DiscardSheet, LinkButton, PageHead } from './parts';
import { AddGameSheet, SetupPage } from './SetupPage';
import { SwapSheet } from './SwapSheet';
import { TemplatePage } from './TemplatePage';

type Page =
  | { name: 'template' | 'setup' | 'pairing' }
  | { name: 'game'; game: DraftGame; before: DraftGame; isNew: boolean };

type Pending = { leave: () => void };

/** Et fast tilfeldig løp fra ett frø, så gruppene ikke trekkes på nytt mens du ser på dem. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Gruppene etter numrene fra «Spillere». Har du byttet spillere her uten å lagre, gjelder
 * byttene for alle som ikke har fått et nytt nummer siden forrige lesing.
 */
function groupsAfterNumbers(
  groups: readonly DraftGroup[],
  players: AppCupGenerateView['players'],
  edited: AppCupGenerateView['players'] | null,
  plan: AppCupGeneratePlan,
  seed: number,
): DraftGroup[] {
  const before = new Map((edited ?? []).map((p) => [p.id, p.groupNumber ?? null]));
  const seat = new Map(groups.flatMap((g, i) => [...g.team1, ...g.team2].map((id) => [id, i + 1] as const)));
  const numbered = (team: 1 | 2): NumberedPlayer[] =>
    players
      .filter((p) => p.teamNumber === team)
      .map((p) => {
        const own = p.groupNumber ?? null;
        const keepsEdit = edited !== null && before.get(p.id) === own;
        return { id: p.id, hcpIndex: p.hcpIndex, groupNumber: keepsEdit ? (seat.get(p.id) ?? null) : own };
      });
  return groupsFromNumbers(groups, numbered(1), numbered(2), plan.strategy, seeded(seed));
}

// Lagringen skriver over to ting: kortene med spillerne og matchene, og gruppene under «Spillere».
const roundKey = (round: AppCupGenerateView['round']) => JSON.stringify([round?.cardIds, round?.groups]);
const placesKey = (players: readonly { id: string; groupNumber?: number | null }[]) =>
  players
    .flatMap((p) => (p.groupNumber ? [`${p.id}:${p.groupNumber}`] : []))
    .sort()
    .join();

/**
 * Har noen fått et nytt nummer, eller mistet det, skal det gjelde. Fletter de egne byttene dem et annet sted
 * enn numrene alene ville gjort, ville neste lagring skrevet over endringen uten at den synes.
 */
function hidesNewNumbers(
  merged: readonly DraftGroup[],
  plain: readonly DraftGroup[],
  players: AppCupGenerateView['players'],
  before: AppCupGenerateView['players'],
): boolean {
  const old = new Map(before.map((p) => [p.id, p.groupNumber ?? null]));
  const seat = (groups: readonly DraftGroup[], id: string) =>
    groups.findIndex((g) => g.team1.includes(id) || g.team2.includes(id));
  return players.some(
    (p) => (p.groupNumber ?? null) !== (old.get(p.id) ?? null) && seat(merged, p.id) !== seat(plain, p.id),
  );
}

const sameGame = (a: DraftGame, b: DraftGame) => JSON.stringify(a) === JSON.stringify(b);

export function RoundSetupFlow({
  view,
  plan,
  leaving,
  dispatch,
  onSaved,
  onReload,
  onPlayers,
  onAwards,
}: {
  view: AppCupGenerateView;
  plan: AppCupGeneratePlan;
  /** Satt når skjermen skal bort. Da slipper sperra tilbake gjennom. */
  leaving: RefObject<boolean>;
  /** Kjører tilbake-trykket sperra stanset. */
  dispatch: (action: unknown) => void;
  onSaved: (arrival: 'matches_generated' | 'links_off' | 'round_changed') => void;
  onReload: () => void;
  onPlayers: () => void;
  onAwards: () => void;
}) {
  const { colors } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();

  // Runden cupen hadde da skjermen åpnet. En ny lesing skriver ikke over det du har valgt.
  const [saved] = useState(() => view.round);
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const [start] = useState(() => {
    const hcp = new Map(view.players.map((p) => [p.id, p.hcpIndex]));
    const draft = saved
      ? draftFromSaved(saved, (id) => hcp.get(id) ?? Infinity)
      : { games: [] as DraftGame[], groups: [] as DraftGroup[] };
    return { games: draft.games, groups: groupsAfterNumbers(draft.groups, view.players, null, plan, seed) };
  });
  const [page, setPage] = useState<Page>({ name: saved ? 'setup' : 'template' });
  const [template, setTemplate] = useState(plan.presetId);
  /** Malen spillene kommer fra. Samme mal på nytt beholder endringene dine. */
  const [applied, setApplied] = useState<string | null>(null);
  const [games, setGames] = useState<DraftGame[]>(start.games);
  const [ownGroups, setOwnGroups] = useState<DraftGroup[]>(start.groups);
  const [touchedGroups, setTouchedGroups] = useState(false);
  const [touched, setTouched] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<Pending | null>(null);
  /** Spillet som venter på svar: det tar hullene til andre matcher. */
  const [swapping, setSwapping] = useState<DraftGame | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** De egne gruppebyttene falt bort. Beskjeden står til neste lagring, for den vises bare på oppsettsiden. */
  const [tradesLost, setTradesLost] = useState(false);
  const sending = useRef(false);
  /** Gruppene skjermen har sendt. Serveren lagrer dem før matchene, så de kan stå etter et nei. */
  const sentPlaces = useRef<string[]>([]);
  const nextId = useRef(1);

  // Tilbake fra «Spillere» kan noen ha fått et annet lag eller en annen gruppe.
  const [readPlayers, setReadPlayers] = useState(view.players);
  if (readPlayers !== view.players) {
    setReadPlayers(view.players);
    const plain = groupsAfterNumbers(ownGroups, view.players, null, plan, seed);
    const merged = touchedGroups ? groupsAfterNumbers(ownGroups, view.players, readPlayers, plan, seed) : plain;
    if (hidesNewNumbers(merged, plain, view.players, readPlayers)) {
      setOwnGroups(plain);
      setTouchedGroups(false);
      setTradesLost(true);
    } else {
      setOwnGroups(merged);
    }
  }

  const { groups, left, noTeam } = useMemo(() => {
    const team1 = view.players.filter((p) => p.teamNumber === 1);
    const team2 = view.players.filter((p) => p.teamNumber === 2);
    const made = regroup(ownGroups, team1, team2, plan.strategy, seeded(seed));
    const second = new Set(team2.map((p) => p.id));
    return {
      groups: made.groups,
      left: made.left.map((id) => ({ id, team: second.has(id) ? ('team2' as const) : ('team1' as const) })),
      noTeam: view.players.filter((p) => p.teamNumber !== 1 && p.teamNumber !== 2).map((p) => p.id),
    };
  }, [ownGroups, plan.strategy, seed, view.players]);

  const names = useMemo(
    () => shortNamesByUserId(view.players.map((p) => ({ userId: p.id, name: p.displayName, nickname: null }))),
    [view.players],
  );
  const nameOf = (id: string) => names.get(id) ?? '';

  const root = saved ? 'setup' : 'template';
  const editedGame = page.name === 'game' && !sameGame(page.game, page.before);

  const back = () => {
    if (page.name === 'game' && editedGame) {
      setAsking({ leave: () => setPage({ name: 'setup' }) });
      return;
    }
    setError(null);
    setPage({ name: page.name === 'setup' ? 'template' : 'setup' });
  };

  usePreventRemove(page.name !== root || touched || busy, ({ data }) => {
    if (leaving.current) {
      dispatch(data.action);
      return;
    }
    if (busy) return;
    if (page.name !== root) {
      back();
      return;
    }
    setAsking({
      leave: () => {
        leaving.current = true;
        dispatch(data.action);
      },
    });
  });

  const change = (next: DraftGame[]) => {
    setGames(next);
    setTouched(true);
    setError(null);
  };
  const changeGroups = (next: DraftGroup[]) => {
    setOwnGroups(next);
    setTouchedGroups(true);
    setTouched(true);
    setError(null);
  };

  const applyTemplate = () => {
    if (template !== applied) {
      setGames([...(ROUND_TEMPLATES.find((t) => t.presetId === template)?.games ?? [])]);
      setApplied(template);
      // Byttene hørte til spillene som nå er borte.
      setOwnGroups(ownGroups.map((group) => ({ ...group, swapped: [] })));
      setFresh(null);
    }
    setPage({ name: 'setup' });
  };

  const addGame = (kind: DraftKind) => {
    setAdding(false);
    const game = newGame(`spill-${nextId.current++}`, kind, 9);
    setPage({ name: 'game', game, before: game, isNew: true });
  };

  const putGame = (game: DraftGame) => {
    const next = withGame({ games, groups: ownGroups }, game);
    setOwnGroups(next.groups);
    change(next.games);
    setFresh(game.id);
  };

  const saveGame = (game: DraftGame) => {
    setPage({ name: 'setup' });
    if (pushedOutBy(games, game).length > 0) setSwapping(game);
    else putGame(game);
  };

  const submit = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setTradesLost(false);
    // Et bytte beholder kortet, så serveren ser det ikke. Derfor leses cupen rett før.
    const now = await fetchCupGenerate(view.id);
    const stop = !now.ok
      ? now.reason
      : roundKey(now.view.round) !== roundKey(saved)
        ? 'round_changed'
        : [placesKey(view.players), ...sentPlaces.current].includes(placesKey(now.view.players))
          ? null
          : 'places_changed';
    if (stop === null) {
      const seats = groups.flatMap((g, i) => [...g.team1, ...g.team2].map((id) => ({ id, groupNumber: i + 1 })));
      sentPlaces.current.push(placesKey(seats));
    }
    const result =
      stop === null
        ? await saveCupRound(view.id, { setup: toRoundSetup(games, groups), replaces: saved?.cardIds ?? [] })
        : { ok: false as const, reason: stop, message: undefined };
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      onSaved(result.linksOff ? 'links_off' : 'matches_generated');
      return;
    }
    if (result.reason === 'round_changed') {
      onSaved('round_changed');
      return;
    }
    setError(roundFailureText(result.reason, result.message));
    // Lista eller cupen er en annen enn den skjermen viser.
    if (['not_members', 'places_changed', 'round_started'].includes(result.reason)) onReload();
  };

  const total = draftTotals(games).matches * groups.length;
  const overCap = view.matchCap !== null && total > view.matchCap;
  const playerNotes = [
    left.length > 0
      ? { id: 'left', text: formatMessage(ROUND_TEXT.left, { names: formatNameList(left.map((p) => nameOf(p.id))) }) }
      : null,
    noTeam.length > 0
      ? { id: 'no-team', text: formatMessage(ROUND_TEXT.noTeam, { names: formatNameList(noTeam.map(nameOf)) }) }
      : null,
  ].filter((note) => note !== null);
  // Matcher fra nettets veiviser blir stående når runden lagres.
  const beside = view.existingMatchCount - (view.round?.groups.reduce((n, g) => n + g.matches.length, 0) ?? 0);
  const notes = [
    ...playerNotes,
    ...(beside > 0 ? [{ id: 'beside', text: formatMessage(ROUND_TEXT.beside, { matches: matchCount(beside) }) }] : []),
    ...(overCap ? [{ id: 'cap', text: formatMessage(ROUND_TEXT.overCap, { total, cap: view.matchCap! }) }] : []),
  ];

  const subtitle = roundSubtitle(plan.teeOffAt, plan.courseName, groups.length);
  const saveLabel = saved
    ? busy
      ? ROUND_TEXT.saving
      : ROUND_TEXT.save
    : busy
      ? ROUND_TEXT.creating
      : ROUND_TEXT.create;

  let body;
  if (groups.length === 0) {
    body = (
      <>
        <PageHead title={ROUND_TEXT.setupTitle} sub={ROUND_TEXT.noGroups} />
        <LinkButton label={ROUND_TEXT.openPlayers} onPress={onPlayers} testID="round-open-players" />
      </>
    );
  } else if (page.name === 'template') {
    body = <TemplatePage chosen={template} onChoose={setTemplate} onNext={applyTemplate} />;
  } else if (page.name === 'game') {
    body = (
      <GamePage
        game={page.game}
        isNew={page.isNew}
        onChange={(game) => setPage({ ...page, game })}
        onSave={() => saveGame(page.game)}
        onRemove={() => {
          change(games.filter((other) => other.id !== page.game.id));
          setPage({ name: 'setup' });
        }}
      />
    );
  } else if (page.name === 'pairing') {
    body = (
      <PairingPage
        games={games}
        groups={groups}
        left={left}
        nameOf={nameOf}
        notes={playerNotes}
        onSwap={(index, key) => changeGroups(groups.map((g, i) => (i === index ? swapOpponents(g, key) : g)))}
        onTrade={(a, b) => changeGroups(tradePlayers(groups, left.map((p) => p.id), a, b).groups)}
        onDone={() => setPage({ name: 'setup' })}
      />
    );
  } else {
    body = (
      <SetupPage
        subtitle={subtitle}
        games={games}
        fresh={fresh}
        pairingSub={
          touchedGroups || saved ? groupCount(groups.length) : groupsReadyLine(groups.length)
        }
        awardsSub={
          view.sideAwards.length > 0
            ? formatMessage(ROUND_TEXT.awardsCount, { count: view.sideAwards.length })
            : ROUND_TEXT.awardsNone
        }
        notes={notes}
        error={error ?? (tradesLost ? roundFailureText('places_changed') : null)}
        saveLabel={saveLabel}
        blocked={games.length === 0 || overCap}
        busy={busy}
        onAdd={() => setAdding(true)}
        onOpenGame={(id) => {
          const game = games.find((other) => other.id === id);
          if (game) setPage({ name: 'game', game, before: game, isNew: false });
        }}
        onPairing={() => setPage({ name: 'pairing' })}
        onAwards={onAwards}
        onSave={() => void submit()}
      />
    );
  }

  return (
    <>
      {/* Nøkkelen: hver side skal åpne øverst. */}
      <ScrollView
        key={page.name}
        {...KEYBOARD_SCROLL_PROPS}
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={{ flexGrow: 1, paddingTop: 8, paddingHorizontal: 16, paddingBottom: Math.max(40, 16 + bottomInset) }}
        testID="round-setup-screen"
      >
        {body}
      </ScrollView>
      {adding ? <AddGameSheet onPick={addGame} onClose={() => setAdding(false)} /> : null}
      {swapping ? (
        <SwapSheet
          question={swapQuestion(swapping, pushedOutBy(games, swapping), games, groups, nameOf)}
          onKeep={() => setSwapping(null)}
          onConfirm={() => {
            setSwapping(null);
            putGame(swapping);
          }}
        />
      ) : null}
      {asking ? (
        <DiscardSheet
          onKeep={() => setAsking(null)}
          onDiscard={() => {
            setAsking(null);
            asking.leave();
          }}
        />
      ) : null}
    </>
  );
}
