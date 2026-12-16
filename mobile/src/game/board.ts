/**
 * Falling Boggle board.
 * A found word clears those tiles. Tiles above drop down their column.
 * The holes at the top are filled from the level's letter bag, and a few of
 * those new tiles are worth more, or carry an enchantment.
 *
 * Same word may be found again later: the old tiles are gone, so the
 * "already found" lock does not apply. A word shorter than the level's
 * minimum still clears (a dump) but scores 0, so a stuck board can be dug
 * through. Shop cards die with the run; a tile's enchantment is spent when
 * the tile is cleared.
 */

import { LEXICON } from "./lexicon.ts";
import {
  GOD_PER_TILE,
  RUN_LEVELS,
  STARTING_COINS,
  type CardId,
  type LevelRow,
  type RunResult,
  type Stake,
  buyNext,
  cardMultiplier,
  clearReward,
  levelTarget,
  minimumWordLength,
} from "./economy.ts";

export type Tier = "plain" | "silver" | "gold";
export type Enchant = "ember" | "wild" | "coin" | "echo";
export type Skill = "casual" | "skilled";

export interface Tile {
  id: number;
  letter: string;
  tier: Tier;
  enchant: Enchant | null;
}

export interface Pos {
  row: number;
  col: number;
}

export interface Board {
  size: number;
  grid: Tile[][];
  nextId: number;
  /** Multiplier waiting on the next word that scores. 1 means none. */
  echo: number;
  level: number;
  rng: () => number;
}

export interface Found {
  word: string;
  path: Pos[];
  tiles: Tile[];
}

/** Finds in a 120s level. Level 5 cuts the clock by 30s, so the budget drops by a quarter. */
export const FINDS_PER_LEVEL: Record<Skill, number> = { casual: 6, skilled: 11 };

export const SPAWN_TABLE = [
  { kind: "plain", weight: 780 },
  { kind: "silver", weight: 120 },
  { kind: "gold", weight: 50 },
  { kind: "ember", weight: 22 },
  { kind: "wild", weight: 14 },
  { kind: "coin", weight: 9 },
  { kind: "echo", weight: 5 },
] as const;

export const COIN_TILE_PAYOUT = 4;

/** Flat on purpose: a gold tile should matter more than an uncommon letter. */
export const LETTER_POINTS: Record<string, number> = {};
for (const letter of "AEIOURSTLN") LETTER_POINTS[letter] = 2;
for (const letter of "DGHCMBFP") LETTER_POINTS[letter] = 3;
for (const letter of "YWVK") LETTER_POINTS[letter] = 5;
for (const letter of "JQXZ") LETTER_POINTS[letter] = 8;

/** Makes a long trace worth more than several short ones that refill the same tiles. */
export const LENGTH_BONUS: Record<number, number> = {
  3: 1,
  4: 1.6,
  5: 2.4,
  6: 3.4,
  7: 4.6,
  8: 6,
};

const BASE_FREQ: Record<string, number> = {
  A: 8, B: 2, C: 3, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9,
  J: 1, K: 1, L: 4, M: 2, N: 6, O: 8, P: 2, Q: 1, R: 6,
  S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1,
};

const DIRS_8: Pos[] = [
  { row: -1, col: -1 }, { row: -1, col: 0 }, { row: -1, col: 1 },
  { row: 0, col: -1 }, { row: 0, col: 1 },
  { row: 1, col: -1 }, { row: 1, col: 0 }, { row: 1, col: 1 },
];
const DIRS_4: Pos[] = [
  { row: -1, col: 0 }, { row: 0, col: -1 }, { row: 0, col: 1 }, { row: 1, col: 0 },
];

interface TrieNode {
  next: Record<string, TrieNode>;
  word: boolean;
}

function buildTrie(): TrieNode {
  const root: TrieNode = { next: {}, word: false };
  for (const word of LEXICON) {
    let node = root;
    for (const letter of word) {
      node = node.next[letter] ??= { next: {}, word: false };
    }
    node.word = true;
  }
  return root;
}

const TRIE = buildTrie();

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Letter Lockdown (3) and Diagonal Denial (7), matching getLevelEffects. */
export function diagonalBlocked(level: number): boolean {
  const slot = level % 16;
  return slot === 3 || slot === 7;
}

export function findBudget(level: number, skill: Skill): number {
  const base = FINDS_PER_LEVEL[skill];
  if (level % 16 === 5) return Math.max(1, Math.floor(base * 0.75));
  return base;
}

/** The same bag generateLevelAdjustedGrid builds, including vowel cuts and the prefix/suffix levels. */
export function letterBag(level: number): string[] {
  const freq: Record<string, number> = { ...BASE_FREQ };
  const slot = level % 16;
  const vowelCut = slot === 2 ? 0.3 : slot === 4 ? 0.6 : 0;
  if (vowelCut > 0) {
    for (const vowel of ["A", "E", "I", "O", "U"]) {
      freq[vowel] = Math.max(1, Math.floor(freq[vowel] * (1 - vowelCut)));
    }
  }
  if (slot === 14) {
    freq.U *= 2;
    freq.R *= 2;
    freq.P *= 2;
  }
  if (slot === 15) {
    freq.I *= 2;
    freq.E *= 2;
    freq.S *= 2;
  }
  const bag: string[] = [];
  for (const [letter, count] of Object.entries(freq)) {
    for (let i = 0; i < count; i += 1) bag.push(letter);
  }
  return bag;
}

function spawn(board: Board, bag: string[]): Tile {
  const roll = Math.floor(board.rng() * 1000);
  let cursor = 0;
  let kind: (typeof SPAWN_TABLE)[number]["kind"] = "plain";
  for (const row of SPAWN_TABLE) {
    cursor += row.weight;
    if (roll < cursor) {
      kind = row.kind;
      break;
    }
  }
  const enchant: Enchant | null = kind === "ember" || kind === "wild" || kind === "coin" || kind === "echo" ? kind : null;
  const tier: Tier = kind === "silver" ? "silver" : kind === "gold" ? "gold" : "plain";
  const letter = kind === "wild" ? "*" : bag[Math.floor(board.rng() * bag.length)];
  return { id: board.nextId++, letter, tier, enchant };
}

export function createBoard(level: number, seed: number): Board {
  const board: Board = {
    size: 4,
    grid: [],
    nextId: 1,
    echo: 1,
    level,
    rng: mulberry32(seed),
  };
  const bag = letterBag(level);
  for (let row = 0; row < 4; row += 1) {
    board.grid[row] = [];
    for (let col = 0; col < 4; col += 1) board.grid[row][col] = spawn(board, bag);
  }
  return board;
}

/** Survivors keep their order and sit on the bottom of the column. New tiles fill the top. */
export function clearAndFall(board: Board, cells: Pos[]): void {
  const doomed = new Set(cells.map((cell) => `${cell.row},${cell.col}`));
  const bag = letterBag(board.level);
  for (let col = 0; col < board.size; col += 1) {
    const survivors: Tile[] = [];
    for (let row = 0; row < board.size; row += 1) {
      if (!doomed.has(`${row},${col}`)) survivors.push(board.grid[row][col]);
    }
    const missing = board.size - survivors.length;
    for (let row = 0; row < missing; row += 1) board.grid[row][col] = spawn(board, bag);
    for (let i = 0; i < survivors.length; i += 1) board.grid[missing + i][col] = survivors[i];
  }
}

export function tilePoints(tile: Tile, cards: CardId[]): number {
  let points = tile.enchant === "wild" ? 2 : (LETTER_POINTS[tile.letter] ?? 2);
  if (tile.tier === "silver") points *= 2;
  if (tile.tier === "gold") points *= 3;
  if (cards.includes("god")) points += GOD_PER_TILE;
  return points;
}

export function wordScore(tiles: Tile[], cards: CardId[], echo: number, scoringIndex: number): number {
  let embers = 0;
  let hasVowel = false;
  let sum = 0;
  for (const tile of tiles) {
    sum += tilePoints(tile, cards);
    if (tile.enchant === "ember") embers += 1;
    if ("AEIOU".includes(tile.letter)) hasVowel = true;
  }
  const lengthBonus = LENGTH_BONUS[tiles.length] ?? LENGTH_BONUS[8];
  const multiplier = lengthBonus * echo * 2 ** embers * cardMultiplier(tiles.length, hasVowel, cards, scoringIndex);
  return Math.round(sum * multiplier);
}

export function findWords(board: Board): Found[] {
  const dirs = diagonalBlocked(board.level) ? DIRS_4 : DIRS_8;
  const best = new Map<string, Found>();

  function consider(word: string, path: Pos[]): void {
    if (word.length < 3) return;
    const tiles = path.map((pos) => board.grid[pos.row][pos.col]);
    const value = tiles.reduce((total, tile) => total + tilePoints(tile, []), 0);
    const previous = best.get(word);
    if (!previous) {
      best.set(word, { word, path, tiles });
      return;
    }
    const previousValue = previous.tiles.reduce((total, tile) => total + tilePoints(tile, []), 0);
    if (value > previousValue) best.set(word, { word, path, tiles });
  }

  function walk(row: number, col: number, node: TrieNode, word: string, path: Pos[], used: boolean[][]): void {
    const tile = board.grid[row][col];
    used[row][col] = true;
    const steps: { letter: string; next: TrieNode }[] = [];
    if (tile.enchant === "wild") {
      for (const letter of Object.keys(node.next)) steps.push({ letter, next: node.next[letter] });
    } else {
      const next = node.next[tile.letter];
      if (next) steps.push({ letter: tile.letter, next });
    }
    for (const step of steps) {
      const nextWord = word + step.letter;
      const nextPath = path.concat([{ row, col }]);
      if (step.next.word) consider(nextWord, nextPath);
      if (nextWord.length >= 8) continue;
      for (const dir of dirs) {
        const nextRow = row + dir.row;
        const nextCol = col + dir.col;
        if (nextRow < 0 || nextCol < 0 || nextRow >= board.size || nextCol >= board.size) continue;
        if (used[nextRow][nextCol]) continue;
        walk(nextRow, nextCol, step.next, nextWord, nextPath, used);
      }
    }
    used[row][col] = false;
  }

  for (let row = 0; row < board.size; row += 1) {
    for (let col = 0; col < board.size; col += 1) {
      const used = Array.from({ length: board.size }, () => Array<boolean>(board.size).fill(false));
      walk(row, col, TRIE, "", [], used);
    }
  }
  return [...best.values()];
}

export interface PlayResult {
  word: string;
  score: number;
  coins: number;
  dump: boolean;
}

/**
 * Clear the path, drop the column, refill. A dump scores 0 and does not
 * spend a pending echo. An echo tile arms the next word that scores.
 */
export function playFound(board: Board, found: Found, cards: CardId[], scoringIndex: number, minLength: number): PlayResult {
  const dump = found.word.length < minLength;
  const armed = board.echo;
  const score = dump ? 0 : wordScore(found.tiles, cards, armed, scoringIndex);
  const coins = found.tiles.filter((tile) => tile.enchant === "coin").length * COIN_TILE_PAYOUT;
  if (!dump && armed > 1) board.echo = 1;
  const armsEcho = found.tiles.some((tile) => tile.enchant === "echo");
  clearAndFall(board, found.path);
  if (armsEcho) board.echo = 1.5;
  return { word: found.word, score, coins, dump };
}

function tileValue(found: Found): number {
  return found.tiles.reduce((total, tile) => total + tilePoints(tile, []), 0);
}

/**
 * Casual takes the shortest word that still scores, and does not chase a gold tile.
 * Skilled takes the highest-scoring word. With nothing that scores, both dump:
 * casual the shortest word, skilled the cheapest tiles, so a gold tile is not thrown away.
 */
export function chooseWord(board: Board, found: Found[], cards: CardId[], scoringIndex: number, minLength: number, skill: Skill): Found | null {
  const scoring = found.filter((item) => item.word.length >= minLength);
  const pool = scoring.length > 0 ? scoring : found;
  if (pool.length === 0) return null;
  if (skill === "skilled") {
    if (scoring.length > 0) {
      return pool.reduce((best, item) => (
        wordScore(item.tiles, cards, board.echo, scoringIndex) > wordScore(best.tiles, cards, board.echo, scoringIndex) ? item : best
      ));
    }
    return pool.reduce((best, item) => (tileValue(item) < tileValue(best) ? item : best));
  }
  const shortest = Math.min(...pool.map((item) => item.word.length));
  const shorts = pool.filter((item) => item.word.length === shortest);
  return shorts[Math.floor(board.rng() * shorts.length)];
}

/** Deal 16 new tiles in place. Used when the board has no word of three or more letters. */
export function shake(board: Board): void {
  const bag = letterBag(board.level);
  for (let row = 0; row < board.size; row += 1) {
    for (let col = 0; col < board.size; col += 1) board.grid[row][col] = spawn(board, bag);
  }
}

export interface LevelPlay {
  score: number;
  coins: number;
  dumps: number;
  locked: boolean;
  words: string[];
}

export function playLevel(level: number, seed: number, skill: Skill, cards: CardId[]): LevelPlay {
  const board = createBoard(level, seed);
  const minLength = minimumWordLength(level);
  const budget = findBudget(level, skill);
  let score = 0;
  let coins = 0;
  let dumps = 0;
  let scoringIndex = 0;
  const words: string[] = [];
  let locked = false;

  for (let find = 0; find < budget; find += 1) {
    let available = findWords(board);
    // The offline list is 132 three-letter words, so a dealt board can have none.
    // One shake per find, then the clock still moves on if the new deal is empty too.
    if (available.length === 0) {
      shake(board);
      available = findWords(board);
    }
    const choice = chooseWord(board, available, cards, scoringIndex, minLength, skill);
    if (!choice) {
      locked = true;
      break;
    }
    const played = playFound(board, choice, cards, scoringIndex, minLength);
    words.push(played.word);
    if (played.dump) dumps += 1;
    else {
      score += played.score;
      scoringIndex += 1;
    }
    coins += played.coins;
  }

  return { score, coins, dumps, locked, words };
}

export function levelSeed(runSeed: number, level: number): number {
  return (Math.imul(runSeed, 1000003) + level * 9176) >>> 0;
}

/**
 * One run on the falling board. Each level gets its own seed, so the shop
 * does not change the letters of a level already played.
 * Coin tiles are banked only when the level is cleared.
 */
export function simulateFallingRun(skill: Skill, plan: CardId[], runSeed: number, stake: Stake = "apprentice"): RunResult {
  let coins = STARTING_COINS;
  let cards: CardId[] = [];
  const rows: LevelRow[] = [];

  for (let level = 1; level <= RUN_LEVELS; level += 1) {
    const choice = buyNext(coins, cards, plan);
    coins = choice.coins;
    cards = choice.cards;
    const played = playLevel(level, levelSeed(runSeed, level), skill, cards);
    const target = levelTarget(level, stake);
    const cleared = played.score >= target;
    rows.push({
      level,
      minLength: minimumWordLength(level),
      target,
      score: played.score,
      coins,
      bought: choice.bought,
      cards: [...cards],
      cleared,
    });
    if (!cleared) return { rows, cleared: false, diedAt: level };
    coins += clearReward(level) + played.coins;
  }

  return { rows, cleared: true, diedAt: null };
}

export function formatTile(tile: Tile): string {
  if (tile.enchant === "wild") return "*  ";
  const mark = tile.enchant === "ember" ? "^" : tile.enchant === "coin" ? "$" : tile.enchant === "echo" ? "~" : tile.tier === "gold" ? ":" : tile.tier === "silver" ? "." : " ";
  return `${tile.letter}${mark}`.padEnd(3, " ");
}

export function formatBoard(board: Board): string {
  return board.grid.map((row) => row.map(formatTile).join(" ")).join("\n");
}
