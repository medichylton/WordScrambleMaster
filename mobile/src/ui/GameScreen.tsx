import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  clearColumn,
  createBoard,
  diagonalBlocked,
  dripTile,
  extendPath,
  findWords,
  levelSeed,
  mulberry32,
  playFound,
  printedPoints,
  resolveTrace,
  shake,
  type Board,
  type PlayMods,
  type Pos,
  type Tile,
} from "../game/board.ts";
import {
  BOSSES,
  bossWeights,
  buyBrand,
  buyCharm,
  buyRelic,
  buyWider,
  gagLength,
  openCamp,
  pickWeighted,
  rerollRelics,
  sellRelic,
  sleepingRelic,
  swapRelic,
  type BossId,
  type CampPurse,
} from "../game/camp.ts";
import {
  BRAND_CAP,
  BRAND_COST,
  CARDS,
  CHARMS,
  CHARM_HAND,
  HANDS_FULL,
  STILLNESS_SECONDS,
  STARTING_COINS,
  WIDER_BELT_COST,
  beltCapacity,
  clearReward,
  climbTarget,
  isBossFloor,
  levelSeconds,
  levelTarget,
  minimumWordLength,
  rerollCost,
  sellValue,
  widerOfferAvailable,
  RUN_LEVELS,
  type CardId,
  type CharmId,
} from "../game/economy.ts";

const ink = "#0F380F";
const shade = "#306230";
const mid = "#8BAC0F";
const paper = "#9BBB0F";
const mono = Platform.select({ ios: "Courier", android: "monospace", default: "monospace" });

const BLURB: Record<CardId, string> = {
  vowel: "A word with a vowel scores ×3",
  storm: "3 and 4 letter words score ×3",
  titan: "6 letter words and up score ×4",
  doubler: "Every word scores ×2.5",
  avalanche: "Every 3rd word that scores is ×5",
  god: "+4 on every letter, in belt order",
  afterimage: "The word scores, then scores again at half",
};

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

type Phase = "play" | "clear" | "camp" | "dead" | "won";

interface Keep {
  charms: CharmId[];
  brands: string[];
  wider: boolean;
  widerSeen: boolean;
  lengthCounts: number[];
  scoringWords: number;
  vowelWords: number;
  nextBoss: BossId | null;
}

interface Run extends CampPurse {
  seed: number;
  level: number;
  score: number;
  pendingCoins: number;
  scoringIndex: number;
  timeLeft: number;
  pauseLeft: number;
  phase: Phase;
  notice: string;
  empty: boolean;
  stretch: boolean;
  rain: boolean;
  cracking: boolean;
  lengthCounts: number[];
  scoringWords: number;
  vowelWords: number;
  boss: BossId | null;
  nextBoss: BossId | null;
  gag: number | null;
  asleep: CardId | null;
  widerSeen: boolean;
}

function emptyKeep(): Keep {
  return {
    charms: [],
    brands: [],
    wider: false,
    widerSeen: false,
    lengthCounts: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    scoringWords: 0,
    vowelWords: 0,
    nextBoss: null,
  };
}

function snapshot(board: Board): Board {
  return {
    size: board.size,
    grid: board.grid.map((row) => row.map((tile) => ({ ...tile }))),
    nextId: board.nextId,
    echo: board.echo,
    level: board.level,
    rng: board.rng,
    brands: [...board.brands],
    vowelRain: board.vowelRain,
  };
}

function rowsOf(board: Board): Map<number, number> {
  const map = new Map<number, number>();
  board.grid.forEach((row, index) => row.forEach((tile) => map.set(tile.id, index)));
  return map;
}

function deal(level: number, seed: number, brands: readonly string[]): { board: Board; notice: string; empty: boolean } {
  const board = createBoard(level, levelSeed(seed, level), brands);
  let notice = "";
  if (findWords(board).length === 0) {
    shake(board);
    notice = findWords(board).length === 0 ? "No word on this deal." : "No word. Shuffled.";
  }
  return { board, notice, empty: findWords(board).length === 0 };
}

function blankCamp(coins: number): CampPurse {
  return {
    coins,
    belt: [],
    wider: false,
    charms: [],
    brands: [],
    offers: [],
    charmOffers: [],
    rerolls: 0,
    purse: coins,
    interest: 0,
  };
}

function fresh(seed: number): { board: Board; run: Run } {
  const dealt = deal(1, seed, []);
  return {
    board: dealt.board,
    run: {
      ...blankCamp(STARTING_COINS),
      seed,
      level: 1,
      score: 0,
      pendingCoins: 0,
      scoringIndex: 0,
      timeLeft: levelSeconds(1),
      pauseLeft: 0,
      phase: "play",
      notice: dealt.notice,
      empty: dealt.empty,
      stretch: false,
      rain: false,
      cracking: false,
      lengthCounts: emptyKeep().lengthCounts,
      scoringWords: 0,
      vowelWords: 0,
      boss: null,
      nextBoss: null,
      gag: null,
      asleep: null,
      widerSeen: false,
    },
  };
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${rest.toString().padStart(2, "0")}`;
}

function goalOf(run: Run): number {
  return run.boss === "climb" ? climbTarget(run.level) : levelTarget(run.level);
}

function rulesLine(level: number): string {
  const slot = level % 16;
  const parts: string[] = [];
  const minimum = minimumWordLength(level);
  if (minimum > 3) parts.push(`${minimum} letters minimum`);
  if (diagonalBlocked(level)) parts.push("no diagonals");
  if (slot === 2) parts.push("fewer vowels");
  if (slot === 4) parts.push("mostly consonants");
  if (slot === 5) parts.push("short torch");
  if (slot === 14) parts.push("more prefixes");
  if (slot === 15) parts.push("more suffixes");
  return parts.join("  ·  ");
}

function bossLine(run: Run): string {
  if (run.boss === "gag") return `The Gag. Only ${run.gag}-letter words score.`;
  if (run.boss === "drip") return "The Drip. One extra letter falls after each word.";
  if (run.boss === "seal") return "The Seal. Vowels score 0.";
  if (run.boss === "grudge") {
    return run.asleep ? `The Grudge. ${CARDS[run.asleep].name} sleeps.` : "The Grudge. Nothing to sleep.";
  }
  if (run.boss === "climb") return "The Climb. The goal is ×1.5.";
  return "";
}

function modsOf(run: Run): PlayMods {
  return {
    seal: run.boss === "seal",
    asleep: run.asleep,
    gagLength: run.gag,
    ignoreMinimum: run.stretch,
  };
}

function markOf(tile: Tile): string | null {
  if (tile.enchant === "ember") return "ember";
  if (tile.enchant === "coin") return "+4";
  if (tile.enchant === "echo") return "echo";
  return null;
}

function describe(tile: Tile): string {
  const name = tile.enchant === "wild" ? "wild" : tile.letter;
  const corner = printedPoints(tile);
  if (tile.enchant === "ember") return `${name}, ember, word times two, corner ${corner}`;
  if (tile.enchant === "coin") return `${name}, plus 4 coin if the floor clears, corner ${corner}`;
  if (tile.enchant === "echo") return `${name}, echo, next word times 1.5, corner ${corner}`;
  if (tile.tier === "silver") return `${name}, silver, corner ${corner}`;
  if (tile.tier === "gold") return `${name}, gold, corner ${corner}`;
  return `${name}, corner ${corner}`;
}

function pathLetters(board: Board, path: Pos[]): string {
  return path
    .map((cell) => {
      const tile = board.grid[cell.row][cell.col];
      return tile.enchant === "wild" ? "*" : tile.letter;
    })
    .join("");
}

function hasVowel(word: string): boolean {
  return [...word].some((letter) => "AEIOU".includes(letter));
}

function buzz(kind: "light" | "ok" | "no" | "warn"): void {
  const pending = kind === "light"
    ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    : Haptics.notificationAsync(
      kind === "ok"
        ? Haptics.NotificationFeedbackType.Success
        : kind === "warn"
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Error,
    );
  void pending.catch(() => undefined);
}

function campOf(run: Run): CampPurse {
  return {
    coins: run.coins,
    belt: run.belt,
    wider: run.wider,
    charms: run.charms,
    brands: run.brands,
    offers: run.offers,
    charmOffers: run.charmOffers,
    rerolls: run.rerolls,
    purse: run.purse,
    interest: run.interest,
  };
}

export function GameScreen() {
  const opening = useRef(fresh(Math.floor(Math.random() * 999983) + 1));
  const boardRef = useRef(opening.current.board);
  const [view, setView] = useState(() => snapshot(opening.current.board));
  const [run, setRun] = useState<Run>(opening.current.run);
  const [path, setPath] = useState<Pos[]>([]);
  const [branding, setBranding] = useState(false);

  const runRef = useRef(run);
  const pathRef = useRef(path);
  const settling = useRef(false);
  const falling = useRef(false);
  const drops = useRef<Record<number, Animated.Value>>({});
  const origin = useRef({ x: 0, y: 0 });
  const strideRef = useRef(1);
  const cellRef = useRef(1);
  const boardView = useRef<ViewInstance>(null);
  const campRng = useRef<() => number>(() => 0);

  runRef.current = run;
  pathRef.current = path;

  const { width, height } = useWindowDimensions();
  const boardWidth = Math.min(width - 48, height * 0.42, 420);
  const gap = Math.max(8, Math.round(boardWidth * 0.035));
  const cell = Math.floor((boardWidth - gap * 3) / 4);
  const stride = cell + gap;
  strideRef.current = stride;
  cellRef.current = cell;

  function setFinger(next: Pos[]): void {
    pathRef.current = next;
    setPath(next);
  }

  function rememberOrigin(): void {
    const node = boardView.current;
    if (node && typeof node.getBoundingClientRect === "function") {
      const rect = node.getBoundingClientRect();
      origin.current = { x: rect.left, y: rect.top };
      return;
    }
    node?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  }

  function cellAt(pageX: number, pageY: number): Pos | null {
    const localX = pageX - origin.current.x;
    const localY = pageY - origin.current.y;
    const col = Math.floor(localX / strideRef.current);
    const row = Math.floor(localY / strideRef.current);
    if (row < 0 || col < 0 || row > 3 || col > 3) return null;
    if (localX - col * strideRef.current > cellRef.current) return null;
    if (localY - row * strideRef.current > cellRef.current) return null;
    return { row, col };
  }

  function dropTiles(before: Map<number, number>, board: Board): void {
    const animations: Animated.CompositeAnimation[] = [];
    const keep = new Set<number>();
    board.grid.forEach((row, rowIndex) => {
      row.forEach((tile) => {
        keep.add(tile.id);
        const fromRow = before.get(tile.id);
        const start = (fromRow === undefined ? -(rowIndex + 1) : fromRow - rowIndex) * strideRef.current;
        let value = drops.current[tile.id];
        if (!value) {
          value = new Animated.Value(start);
          drops.current[tile.id] = value;
        } else {
          value.setValue(start);
        }
        if (start !== 0) {
          animations.push(Animated.timing(value, {
            toValue: 0,
            duration: 180,
            easing: Easing.out(Easing.quad),
            useNativeDriver: false,
          }));
        }
      });
    });
    for (const id of Object.keys(drops.current)) {
      if (!keep.has(Number(id))) delete drops.current[Number(id)];
    }
    falling.current = animations.length > 0;
    setView(snapshot(board));
    if (animations.length === 0) return;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      for (const id of Object.keys(drops.current)) drops.current[Number(id)]?.setValue(0);
      falling.current = false;
    };
    Animated.parallel(animations).start(done);
    setTimeout(done, 260);
  }

  function openLevel(level: number, seed: number, coins: number, belt: CardId[], keep: Keep): void {
    const boss = isBossFloor(level) ? keep.nextBoss : null;
    const dealt = deal(level, seed, keep.brands);
    boardRef.current = dealt.board;
    drops.current = {};
    settling.current = false;
    falling.current = false;
    setBranding(false);
    setFinger([]);
    setView(snapshot(dealt.board));
    setRun({
      ...blankCamp(coins),
      seed,
      level,
      coins,
      belt: [...belt],
      wider: keep.wider,
      charms: [...keep.charms],
      brands: [...keep.brands],
      score: 0,
      pendingCoins: 0,
      scoringIndex: 0,
      timeLeft: levelSeconds(level),
      pauseLeft: 0,
      phase: "play",
      notice: dealt.notice,
      empty: dealt.empty,
      stretch: false,
      rain: false,
      cracking: false,
      lengthCounts: keep.lengthCounts.slice(),
      scoringWords: keep.scoringWords,
      vowelWords: keep.vowelWords,
      boss,
      nextBoss: null,
      gag: boss === "gag" ? gagLength(keep.lengthCounts) : null,
      asleep: boss === "grudge" ? sleepingRelic(belt) : null,
      widerSeen: keep.widerSeen,
    });
  }

  function keepOf(current: Run, seen: boolean): Keep {
    return {
      charms: current.charms,
      brands: current.brands,
      wider: current.wider,
      widerSeen: seen,
      lengthCounts: current.lengthCounts,
      scoringWords: current.scoringWords,
      vowelWords: current.vowelWords,
      nextBoss: current.nextBoss,
    };
  }

  function finishLevel(): void {
    if (settling.current) return;
    settling.current = true;
    setFinger([]);
    setRun((current) => {
      if (current.phase !== "play") {
        settling.current = false;
        return current;
      }
      const target = goalOf(current);
      if (current.score >= target) {
        const coins = current.coins + clearReward(current.level) + current.pendingCoins;
        if (current.level >= RUN_LEVELS) {
          return { ...current, coins, phase: "won", timeLeft: 0, pauseLeft: 0, notice: "All 15 floors cleared." };
        }
        let nextBoss: BossId | null = null;
        const upcoming = current.level + 1;
        if (isBossFloor(upcoming)) {
          const rng = mulberry32((levelSeed(current.seed, upcoming) ^ 0xB055) >>> 0);
          nextBoss = pickWeighted(bossWeights({
            belt: current.belt,
            lengthCounts: current.lengthCounts,
            scoringWords: current.scoringWords,
            vowelWords: current.vowelWords,
          }), rng);
        }
        const notice = nextBoss ? `${BOSSES[nextBoss].name} waits on floor ${upcoming}.` : "Floor cleared.";
        return { ...current, coins, phase: "clear", timeLeft: 0, pauseLeft: 0, nextBoss, notice };
      }
      return { ...current, phase: "dead", timeLeft: 0, pauseLeft: 0, notice: "Short of the goal." };
    });
  }

  function enterCamp(): void {
    const current = runRef.current;
    if (current.phase !== "clear") return;
    const rng = mulberry32((levelSeed(current.seed, current.level) ^ 0x5a17) >>> 0);
    campRng.current = rng;
    const camp = openCamp(current.coins, current.belt, current.wider, current.charms, current.brands, rng);
    setBranding(false);
    setRun({ ...current, ...camp, phase: "camp", notice: current.notice });
  }

  function descend(): void {
    const current = runRef.current;
    if (current.phase !== "camp") return;
    const seen = current.widerSeen || current.level === 3;
    openLevel(current.level + 1, current.seed, current.coins, current.belt, keepOf(current, seen));
  }

  function applyCamp(step: { camp: CampPurse; notice: string }, buzzKind: "ok" | "no" | "warn" = "ok"): void {
    if (step.notice.length === 0 && step.camp === campOf(runRef.current)) return;
    setRun((current) => {
      if (current.phase !== "camp" && current.phase !== "play") return current;
      return { ...current, ...step.camp, notice: step.notice || current.notice };
    });
    if (step.notice.length > 0) buzz(buzzKind);
  }

  function releasePath(traced: Pos[]): void {
    const current = runRef.current;
    if (current.phase !== "play" || falling.current || current.cracking) return;
    const board = boardRef.current;
    const minimum = minimumWordLength(current.level);
    const mods = modsOf(current);
    const trace = resolveTrace(board, traced, current.belt, current.scoringIndex, minimum, mods);
    if (!trace) {
      setRun((prev) => ({ ...prev, notice: "Not a word." }));
      buzz("no");
      return;
    }
    const before = rowsOf(board);
    const played = playFound(board, trace.found, current.belt, current.scoringIndex, minimum, mods);
    if (current.boss === "drip") dripTile(board);
    let shuffled = false;
    if (findWords(board).length === 0) {
      shake(board);
      shuffled = true;
    }
    const stillEmpty = findWords(board).length === 0;
    dropTiles(before, board);
    const counts = current.lengthCounts.slice();
    let scoringWords = current.scoringWords;
    let vowelWords = current.vowelWords;
    if (!played.dump) {
      counts[played.word.length] = (counts[played.word.length] ?? 0) + 1;
      scoringWords += 1;
      if (hasVowel(played.word)) vowelWords += 1;
    }
    const wrongGag = current.gag != null && played.word.length !== current.gag;
    const note = played.dump
      ? (wrongGag ? `${played.word} does not score.` : `${played.word} is too short. Tiles cleared.`)
      : `${played.word}   +${played.score}`;
    setRun((prev) => ({
      ...prev,
      score: prev.score + played.score,
      pendingCoins: prev.pendingCoins + played.coins,
      scoringIndex: prev.scoringIndex + (played.dump ? 0 : 1),
      empty: stillEmpty,
      stretch: false,
      rain: board.vowelRain,
      lengthCounts: counts,
      scoringWords,
      vowelWords,
      notice: shuffled ? `${note}  Shuffled.` : note,
    }));
    buzz(played.dump ? "warn" : "ok");
  }

  function shuffleAgain(): void {
    if (falling.current || runRef.current.phase !== "play" || runRef.current.cracking) return;
    const board = boardRef.current;
    const before = rowsOf(board);
    shake(board);
    const stillEmpty = findWords(board).length === 0;
    dropTiles(before, board);
    setRun((prev) => ({
      ...prev,
      empty: stillEmpty,
      rain: board.vowelRain,
      notice: stillEmpty ? "Still no word." : "Shuffled.",
    }));
  }

  function useCharm(id: CharmId, index: number): void {
    const current = runRef.current;
    if (current.phase !== "play" || falling.current) return;
    if (id === "stretch" && current.stretch) {
      setRun((prev) => ({ ...prev, notice: "The next word already ignores the length rule." }));
      return;
    }
    if (id === "rain" && current.rain) {
      setRun((prev) => ({ ...prev, notice: "The next drop is already all vowels." }));
      return;
    }
    const charms = current.charms.slice();
    charms.splice(index, 1);
    if (id === "stretch") {
      setRun((prev) => ({ ...prev, charms, stretch: true, notice: "The next word ignores the length rule." }));
    } else if (id === "stillness") {
      setRun((prev) => ({ ...prev, charms, pauseLeft: STILLNESS_SECONDS, notice: "The torch is still." }));
    } else if (id === "rain") {
      boardRef.current.vowelRain = true;
      setRun((prev) => ({ ...prev, charms, rain: true, notice: "The next drop is all vowels." }));
    } else {
      setRun((prev) => ({ ...prev, charms, cracking: true, notice: "Pick a column." }));
    }
    buzz("ok");
  }

  function crackAt(col: number): void {
    if (runRef.current.phase !== "play" || !runRef.current.cracking || falling.current) return;
    const board = boardRef.current;
    const before = rowsOf(board);
    clearColumn(board, col);
    let shuffled = false;
    if (findWords(board).length === 0) {
      shake(board);
      shuffled = true;
    }
    dropTiles(before, board);
    setRun((prev) => ({
      ...prev,
      cracking: false,
      rain: board.vowelRain,
      empty: findWords(board).length === 0,
      notice: shuffled ? "Column cleared. Shuffled." : "Column cleared.",
    }));
    buzz("ok");
  }

  useEffect(() => {
    if (run.phase !== "play") return;
    const id = setInterval(() => {
      setRun((current) => {
        if (current.phase !== "play") return current;
        if (current.pauseLeft > 0) return { ...current, pauseLeft: current.pauseLeft - 1 };
        if (current.timeLeft <= 0) return current;
        return { ...current, timeLeft: current.timeLeft - 1 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [run.phase, run.level, run.seed]);

  useEffect(() => {
    if (run.phase === "play" && run.timeLeft === 0 && run.pauseLeft === 0) finishLevel();
  }, [run.phase, run.timeLeft, run.pauseLeft]);

  const touch = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => runRef.current.phase === "play" && !falling.current && !runRef.current.cracking,
    onMoveShouldSetPanResponder: () => runRef.current.phase === "play" && !falling.current && !runRef.current.cracking,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      if (runRef.current.phase !== "play" || falling.current || runRef.current.cracking) return;
      rememberOrigin();
      const cellHit = cellAt(event.nativeEvent.pageX, event.nativeEvent.pageY);
      if (!cellHit) return;
      setFinger([cellHit]);
      buzz("light");
    },
    onPanResponderMove: (event) => {
      if (runRef.current.phase !== "play" || falling.current || runRef.current.cracking) return;
      rememberOrigin();
      const cellHit = cellAt(event.nativeEvent.pageX, event.nativeEvent.pageY);
      if (!cellHit) return;
      const next = extendPath(runRef.current.level, pathRef.current, cellHit);
      if (next === pathRef.current) return;
      if (next.length > pathRef.current.length) buzz("light");
      setFinger(next);
    },
    onPanResponderRelease: () => {
      const traced = pathRef.current;
      setFinger([]);
      if (traced.length >= 3) releasePath(traced);
    },
    onPanResponderTerminate: () => setFinger([]),
  })).current;

  const minimum = minimumWordLength(run.level);
  const mods = modsOf(run);
  const preview = path.length >= 3
    ? resolveTrace(view, path, run.belt, run.scoringIndex, minimum, mods)
    : null;
  const reading = path.length === 0
    ? (run.cracking ? "Pick a column" : "Drag a word")
    : preview
      ? (preview.dump ? `${preview.word}   no score` : `${preview.word}   +${preview.score}`)
      : pathLetters(view, path);
  const target = goalOf(run);
  const rules = rulesLine(run.level);
  const boss = bossLine(run);
  const cleared = run.score >= target;
  const capacity = beltCapacity(run.wider);

  return (
    <SafeAreaView style={styles.root}>
      {run.phase === "play" && (
        <View style={styles.play}>
          <View style={styles.top}>
            <Text style={styles.kicker}>Floor {run.level} of {RUN_LEVELS}   ·   seed {run.seed}</Text>
            <View style={styles.statRow}>
              <Text style={styles.stat}>{run.score} / {target}</Text>
              <Text
                style={styles.clock}
                accessibilityLabel={run.pauseLeft > 0 ? `Torch still ${run.pauseLeft}` : `Torch ${clock(run.timeLeft)}`}
              >
                {run.pauseLeft > 0 ? `still ${run.pauseLeft}` : clock(run.timeLeft)}
              </Text>
            </View>
            <Text style={styles.meta}>
              {run.coins} coin
              {run.pendingCoins > 0 ? `   ·   +${run.pendingCoins} if you clear` : ""}
              {run.brands.length > 0 ? `   ·   silver ${run.brands.join(" ")}` : ""}
            </Text>
            {view.echo > 1 && <Text style={styles.meta}>Next word ×1.5</Text>}
            {run.stretch && <Text style={styles.meta}>Next word ignores the length rule</Text>}
            {run.rain && <Text style={styles.meta}>Next drop is all vowels</Text>}
            {boss.length > 0 && <Text style={styles.meta}>{boss}</Text>}
            {rules.length > 0 && <Text style={styles.meta}>{rules}</Text>}
          </View>

          <Belt
            belt={run.belt}
            capacity={capacity}
            asleep={run.asleep}
            sell={false}
            onSwap={(from, to) => applyCamp(swapRelic(campOf(runRef.current), from, to), "ok")}
          />

          {run.charms.length > 0 && (
            <View style={styles.charmRow}>
              {run.charms.map((id, index) => (
                <Pressable key={`${id}-${index}`} style={styles.charm} onPress={() => useCharm(id, index)}>
                  <Text style={styles.charmText}>{CHARMS[id].name}</Text>
                </Pressable>
              ))}
            </View>
          )}

          <Text allowFontScaling={false} style={[styles.reading, preview && !preview.dump ? styles.readingHit : null]}>{reading}</Text>

          <View
            ref={boardView}
            collapsable={false}
            onLayout={rememberOrigin}
            style={[styles.board, { width: cell * 4 + gap * 3, height: cell * 4 + gap * 3, gap }]}
            {...(run.cracking ? {} : touch.panHandlers)}
          >
            {view.grid.map((row, rowIndex) => row.map((tile, colIndex) => {
              const order = path.findIndex((cellPos) => cellPos.row === rowIndex && cellPos.col === colIndex);
              const selected = order >= 0;
              const mark = markOf(tile);
              const offset = drops.current[tile.id] ?? zeroDrop(drops.current, tile.id);
              const body = (
                <>
                  <Text allowFontScaling={false} style={[styles.letter, selected && styles.letterOn, { fontSize: Math.round(cell * 0.4) }]}>
                    {tile.enchant === "wild" ? "*" : tile.letter}
                  </Text>
                  {mark && <Text allowFontScaling={false} style={[styles.mark, selected && styles.markOn]}>{mark}</Text>}
                  <Text allowFontScaling={false} style={[styles.corner, selected && styles.markOn]}>{printedPoints(tile)}</Text>
                  {selected && <Text allowFontScaling={false} style={styles.order}>{order + 1}</Text>}
                </>
              );
              return (
                <Animated.View
                  key={tile.id}
                  accessible
                  accessibilityLabel={describe(tile)}
                  style={[
                    styles.tile,
                    selected && styles.tileOn,
                    {
                      width: cell,
                      height: cell,
                      left: colIndex * stride,
                      top: rowIndex * stride,
                      transform: [{ translateY: offset }],
                    },
                  ]}
                >
                  {run.cracking ? (
                    <Pressable style={styles.tilePress} onPress={() => crackAt(colIndex)}>{body}</Pressable>
                  ) : body}
                </Animated.View>
              );
            }))}
          </View>

          <Text style={styles.notice}>{run.notice}</Text>

          <View style={styles.actions}>
            {cleared && (
              <Pressable style={styles.button} onPress={finishLevel}>
                <Text style={styles.buttonText}>Bank the floor</Text>
              </Pressable>
            )}
            {run.empty && !run.cracking && (
              <Pressable style={styles.button} onPress={shuffleAgain}>
                <Text style={styles.buttonText}>Shuffle</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

      {run.phase === "clear" && (
        <View style={[styles.sheet, styles.sheetContent]}>
          <Text style={styles.kicker}>Floor {run.level} clear</Text>
          <Text style={styles.stat}>{run.coins} coin</Text>
          <Text style={styles.meta}>+{clearReward(run.level)} coin for the floor{run.pendingCoins > 0 ? `, and the coin letters` : ""}.</Text>
          {run.nextBoss && (
            <>
              <Text style={styles.statName}>{BOSSES[run.nextBoss].name}</Text>
              <Text style={styles.meta}>{BOSSES[run.nextBoss].line}</Text>
              <Text style={styles.meta}>Buy for it, then descend.</Text>
            </>
          )}
          <Pressable style={styles.button} onPress={enterCamp}>
            <Text style={styles.buttonText}>Enter camp</Text>
          </Pressable>
        </View>
      )}

      {run.phase === "camp" && (
        <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent}>
          <Text style={styles.kicker}>Camp   ·   floor {run.level} cleared</Text>
          {run.nextBoss && (
            <Text style={styles.meta}>Next is {BOSSES[run.nextBoss].name}. {BOSSES[run.nextBoss].line}</Text>
          )}
          <Text style={styles.stat}>{run.coins} coin</Text>
          {run.interest > 0 && (
            <Text style={styles.meta}>{run.purse} + {run.interest} interest</Text>
          )}
          <Text style={styles.meta}>Buy until the belt is full, or descend. Drag a relic to swap.</Text>
          <Belt
            belt={run.belt}
            capacity={capacity}
            asleep={null}
            sell
            onSwap={(from, to) => applyCamp(swapRelic(campOf(runRef.current), from, to))}
            onSell={(index) => applyCamp(sellRelic(campOf(runRef.current), index))}
          />
          <View style={styles.cardList}>
            {run.offers.map((id) => {
              const card = CARDS[id];
              const affordable = run.coins >= card.cost && run.belt.length < capacity;
              return (
                <Pressable
                  key={id}
                  style={[styles.card, !affordable && styles.cardDim]}
                  onPress={() => {
                    const step = buyRelic(campOf(runRef.current), id);
                    applyCamp(step, step.notice === "Belt full." || step.notice === "Not enough coin." ? "no" : "ok");
                  }}
                >
                  <View style={styles.cardTitle}>
                    <Text style={styles.cardName}>{card.name}</Text>
                    <Text style={styles.cardPrice}>{card.cost}</Text>
                  </View>
                  <Text style={styles.cardBlurb}>{BLURB[id]}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            style={styles.button}
            onPress={() => {
              const step = rerollRelics(campOf(runRef.current), campRng.current);
              applyCamp(step, step.notice === "Not enough coin." ? "no" : "ok");
            }}
          >
            <Text style={styles.buttonText}>Reroll relics {rerollCost(run.rerolls)}</Text>
          </Pressable>
          <Text style={styles.meta}>Charms. The hand holds {CHARM_HAND}. They do not sell.</Text>
          {run.charms.length >= CHARM_HAND && <Text style={styles.meta}>{HANDS_FULL}</Text>}
          <View style={styles.cardList}>
            {run.charmOffers.map((id) => {
              const charm = CHARMS[id];
              const open = run.charms.length < CHARM_HAND && run.coins >= charm.cost;
              return (
                <Pressable
                  key={id}
                  style={[styles.card, !open && styles.cardDim]}
                  onPress={() => {
                    const step = buyCharm(campOf(runRef.current), id);
                    applyCamp(step, step.notice === HANDS_FULL || step.notice === "Not enough coin." ? "no" : "ok");
                  }}
                >
                  <View style={styles.cardTitle}>
                    <Text style={styles.cardName}>{charm.name}</Text>
                    <Text style={styles.cardPrice}>{charm.cost}</Text>
                  </View>
                  <Text style={styles.cardBlurb}>{run.charms.length >= CHARM_HAND ? HANDS_FULL : charm.blurb}</Text>
                </Pressable>
              );
            })}
          </View>
          {run.brands.length < BRAND_CAP && (
            <Pressable style={styles.button} onPress={() => setBranding((value) => !value)}>
              <Text style={styles.buttonText}>Brand a letter · {BRAND_COST}</Text>
            </Pressable>
          )}
          {run.brands.length > 0 && <Text style={styles.meta}>Branded, for the run: {run.brands.join(" ")}. {run.brands.length} of {BRAND_CAP}.</Text>}
          {branding && (
            <View style={styles.letters}>
              {LETTERS.filter((letter) => !run.brands.includes(letter)).map((letter) => (
                <Pressable
                  key={letter}
                  style={styles.letterKey}
                  onPress={() => {
                    const step = buyBrand(campOf(runRef.current), letter);
                    applyCamp(step, step.notice === "Not enough coin." ? "no" : "ok");
                    if (step.notice.includes("silver")) setBranding(false);
                  }}
                >
                  <Text style={styles.letterKeyText}>{letter}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {widerOfferAvailable(run.level, run.wider, run.widerSeen) && (
            <Pressable
              style={[styles.card, run.coins < WIDER_BELT_COST && styles.cardDim]}
              onPress={() => applyCamp(buyWider(campOf(runRef.current)), run.coins < WIDER_BELT_COST ? "no" : "ok")}
            >
              <View style={styles.cardTitle}>
                <Text style={styles.cardName}>Wider belt</Text>
                <Text style={styles.cardPrice}>{WIDER_BELT_COST}</Text>
              </View>
              <Text style={styles.cardBlurb}>The row becomes 5. Not a relic. Offered once.</Text>
            </Pressable>
          )}
          <Pressable style={styles.button} onPress={descend}>
            <Text style={styles.buttonText}>Descend</Text>
          </Pressable>
          {run.notice.length > 0 && <Text style={styles.notice}>{run.notice}</Text>}
        </ScrollView>
      )}

      {(run.phase === "dead" || run.phase === "won") && (
        <View style={[styles.sheet, styles.sheetContent]}>
          <Text style={styles.stat}>{run.phase === "won" ? "Run cleared" : "Run over"}</Text>
          <Text style={styles.meta}>
            {run.phase === "won"
              ? `All ${RUN_LEVELS} floors. ${run.coins} coin.`
              : `Floor ${run.level}. ${run.score} against ${target}. ${run.coins} coin.`}
          </Text>
          {run.phase === "dead" && (
            <Text style={styles.meta}>Relics, charms, and brands die with the run.</Text>
          )}
          <Text style={styles.meta}>Seed {run.seed}</Text>
          <View style={styles.actions}>
            <Pressable style={styles.button} onPress={() => openLevel(1, run.seed, STARTING_COINS, [], emptyKeep())}>
              <Text style={styles.buttonText}>Same seed</Text>
            </Pressable>
            <Pressable
              style={styles.button}
              onPress={() => openLevel(1, Math.floor(Math.random() * 999983) + 1, STARTING_COINS, [], emptyKeep())}
            >
              <Text style={styles.buttonText}>New run</Text>
            </Pressable>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function Belt({
  belt,
  capacity,
  asleep,
  sell,
  onSwap,
  onSell,
}: {
  belt: CardId[];
  capacity: number;
  asleep: CardId | null;
  sell: boolean;
  onSwap: (from: number, to: number) => void;
  onSell?: (index: number) => void;
}) {
  const beltRef = useRef(belt);
  const swapRef = useRef(onSwap);
  const slots = useRef<{ x: number; w: number }[]>([]);
  const originX = useRef(0);
  const beltView = useRef<ViewInstance>(null);
  const from = useRef<number | null>(null);
  const picked = useRef<number | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  beltRef.current = belt;
  swapRef.current = onSwap;

  function rememberBelt(): void {
    const node = beltView.current;
    if (node && typeof node.getBoundingClientRect === "function") {
      originX.current = node.getBoundingClientRect().left;
      return;
    }
    node?.measureInWindow((x) => {
      originX.current = x;
    });
  }

  function hit(pageX: number): number | null {
    const local = pageX - originX.current;
    const index = slots.current.findIndex((slot) => slot && local >= slot.x && local <= slot.x + slot.w);
    if (index < 0 || index >= beltRef.current.length) return null;
    return index;
  }

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => beltRef.current.length > 0,
    onMoveShouldSetPanResponder: () => beltRef.current.length > 1,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      rememberBelt();
      const index = hit(event.nativeEvent.pageX);
      from.current = index;
      setHot(index);
    },
    onPanResponderMove: (event) => {
      if (from.current == null) return;
      rememberBelt();
      setHot(hit(event.nativeEvent.pageX));
    },
    onPanResponderRelease: (event) => {
      const start = from.current;
      const end = hit(event.nativeEvent.pageX);
      from.current = null;
      setHot(null);
      if (start == null) return;
      if (end != null && end !== start) {
        picked.current = null;
        setHeld(null);
        swapRef.current(start, end);
        return;
      }
      if (picked.current == null) {
        picked.current = start;
        setHeld(start);
        return;
      }
      if (picked.current === start) {
        picked.current = null;
        setHeld(null);
        return;
      }
      const other = picked.current;
      picked.current = null;
      setHeld(null);
      swapRef.current(other, start);
    },
    onPanResponderTerminate: () => {
      from.current = null;
      setHot(null);
    },
  })).current;

  return (
    <View>
      <View ref={beltView} collapsable={false} onLayout={rememberBelt} style={styles.belt} {...pan.panHandlers}>
        {Array.from({ length: capacity }, (_, index) => {
          const id = belt[index];
          const on = hot === index || held === index;
          return (
            <View
              key={index}
              onLayout={(event) => {
                slots.current[index] = { x: event.nativeEvent.layout.x, w: event.nativeEvent.layout.width };
              }}
              style={[styles.slot, on && styles.slotHot, !id && styles.slotEmpty, id != null && id === asleep && styles.slotAsleep]}
            >
              <Text style={styles.slotName} numberOfLines={2}>{id ? CARDS[id].name : ""}</Text>
              {id != null && id === asleep && <Text style={styles.slotMeta}>asleep</Text>}
            </View>
          );
        })}
      </View>
      {sell && onSell && belt.length > 0 && (
        <View style={styles.sellRow}>
          {belt.map((id, index) => (
            <Pressable key={`${id}-${index}`} onPress={() => onSell(index)} style={styles.sell}>
              <Text style={styles.sellText}>Sell {CARDS[id].name} {sellValue(CARDS[id].cost)}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function zeroDrop(drops: Record<number, Animated.Value>, id: number): Animated.Value {
  let value = drops[id];
  if (!value) {
    value = new Animated.Value(0);
    drops[id] = value;
  }
  return value;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ink },
  play: { flex: 1, alignItems: "center", paddingHorizontal: 20, paddingTop: 8 },
  sheet: { flex: 1 },
  sheetContent: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, gap: 10 },
  top: { alignSelf: "stretch", gap: 2 },
  kicker: { color: mid, fontFamily: mono, fontSize: 13, letterSpacing: 0.5 },
  statRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  stat: { color: paper, fontFamily: mono, fontSize: 28, fontWeight: "700" },
  statName: { color: paper, fontFamily: mono, fontSize: 22, fontWeight: "700" },
  clock: { color: paper, fontFamily: mono, fontSize: 28, fontWeight: "700" },
  meta: { color: mid, fontFamily: mono, fontSize: 13 },
  reading: {
    color: mid,
    fontFamily: mono,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: 2,
    marginVertical: 8,
    minHeight: 32,
  },
  readingHit: { color: paper },
  board: { backgroundColor: ink, position: "relative", userSelect: "none" },
  tile: {
    position: "absolute",
    backgroundColor: paper,
    borderWidth: 3,
    borderColor: ink,
    alignItems: "center",
    justifyContent: "center",
    userSelect: "none",
  },
  tilePress: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  tileOn: { backgroundColor: ink, borderColor: paper },
  letter: { color: ink, fontFamily: mono, fontWeight: "700" },
  letterOn: { color: paper },
  mark: { color: ink, fontFamily: mono, fontSize: 11, fontWeight: "700", marginTop: -2 },
  markOn: { color: paper },
  corner: {
    position: "absolute",
    right: 4,
    top: 2,
    color: ink,
    fontFamily: mono,
    fontSize: 11,
    fontWeight: "700",
  },
  order: {
    position: "absolute",
    left: 4,
    top: 2,
    color: paper,
    fontFamily: mono,
    fontSize: 11,
    fontWeight: "700",
  },
  notice: { color: mid, fontFamily: mono, fontSize: 14, marginTop: 12, minHeight: 22, textAlign: "center" },
  actions: { flexDirection: "row", gap: 10, marginTop: 8, flexWrap: "wrap", justifyContent: "center" },
  button: { borderWidth: 3, borderColor: paper, paddingVertical: 10, paddingHorizontal: 14, alignSelf: "flex-start" },
  buttonText: { color: paper, fontFamily: mono, fontSize: 16, fontWeight: "700" },
  cardList: { gap: 8, marginTop: 6 },
  card: { borderWidth: 3, borderColor: paper, paddingVertical: 8, paddingHorizontal: 10 },
  cardDim: { borderColor: shade, opacity: 0.55 },
  cardTitle: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  cardName: { color: paper, fontFamily: mono, fontSize: 16, fontWeight: "700", flexShrink: 1 },
  cardPrice: { color: paper, fontFamily: mono, fontSize: 16, fontWeight: "700" },
  cardBlurb: { color: mid, fontFamily: mono, fontSize: 13, marginTop: 2 },
  belt: { flexDirection: "row", gap: 6, alignSelf: "stretch", marginTop: 8 },
  slot: {
    flex: 1,
    minHeight: 48,
    borderWidth: 3,
    borderColor: paper,
    paddingHorizontal: 4,
    paddingVertical: 4,
    justifyContent: "center",
  },
  slotEmpty: { borderColor: shade },
  slotHot: { backgroundColor: shade },
  slotAsleep: { opacity: 0.45 },
  slotName: { color: paper, fontFamily: mono, fontSize: 11, fontWeight: "700" },
  slotMeta: { color: mid, fontFamily: mono, fontSize: 10 },
  sellRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  sell: { borderWidth: 2, borderColor: mid, paddingHorizontal: 6, paddingVertical: 4 },
  sellText: { color: mid, fontFamily: mono, fontSize: 12 },
  charmRow: { flexDirection: "row", gap: 8, alignSelf: "stretch", marginTop: 8 },
  charm: { borderWidth: 3, borderColor: paper, paddingHorizontal: 8, paddingVertical: 6 },
  charmText: { color: paper, fontFamily: mono, fontSize: 13, fontWeight: "700" },
  letters: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  letterKey: { borderWidth: 2, borderColor: paper, paddingHorizontal: 8, paddingVertical: 4 },
  letterKeyText: { color: paper, fontFamily: mono, fontSize: 14, fontWeight: "700" },
});
