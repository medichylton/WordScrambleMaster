/**
 * Run economy for Word Scramble Master.
 * Every number is a starting value. Change it here, then rerun the sim.
 *
 * Prices are the top of the bands in the README (common 15-20, uncommon 25-40,
 * rare 50-80, legendary 100-150), so the next rarity is not free in the same shop.
 * Score targets replace the reducer formula floor(30 * 1.15^(level-1)), which a
 * single 3-letter word already beats.
 */

export const WORD_POINTS: Record<number, number> = {
  2: 8,
  3: 12,
  4: 18,
  5: 25,
  6: 35,
  7: 50,
  8: 70,
};

export function wordPoints(length: number): number {
  if (length < 2) return 0;
  if (length >= 8) return WORD_POINTS[8];
  return WORD_POINTS[length] ?? 0;
}

export const STARTING_COINS = 15;
export const RUN_LEVELS = 15;
export const TARGET_BASE = 75;
export const TARGET_GROWTH = 1.35;

/** Stake multipliers from gameReducer, not the 1-5x table in types/game.ts. */
export const STAKES = {
  apprentice: 1,
  scholar: 1.3,
  expert: 1.6,
  master: 2,
  grandmaster: 2.5,
} as const;

export type Stake = keyof typeof STAKES;

export function levelTarget(level: number, stake: Stake = "apprentice"): number {
  return Math.round(TARGET_BASE * TARGET_GROWTH ** (level - 1) * STAKES[stake]);
}

/** Coins for clearing a level. The reducer has no formula; this is the knob. */
export function clearReward(level: number): number {
  return 18 + 3 * level;
}

export const PRICES = {
  common: 20,
  uncommon: 40,
  rare: 80,
  legendary: 140,
  reroll: 8,
  sellRatio: 0.4,
} as const;

export function sellValue(price: number): number {
  return Math.floor(price * PRICES.sellRatio);
}

/**
 * Minimum word length from getLevelEffects. Only these three levels change it.
 * Level 6 Length Limit, level 13 Syllable Surge, level 16 (and multiples) Compound Craze.
 */
export function minimumWordLength(level: number): number {
  const slot = level % 16;
  if (slot === 6) return 4;
  if (slot === 13) return 5;
  if (slot === 0) return 6;
  return 3;
}

export type CardId = "vowel" | "storm" | "titan" | "doubler" | "avalanche" | "god";

export interface Card {
  id: CardId;
  name: string;
  rarity: "common" | "uncommon" | "rare" | "legendary";
  cost: number;
}

export const CARDS: Record<CardId, Card> = {
  vowel: { id: "vowel", name: "Vowel Crusher", rarity: "common", cost: PRICES.common },
  storm: { id: "storm", name: "Perfect Storm", rarity: "uncommon", cost: PRICES.uncommon },
  titan: { id: "titan", name: "Word Titan", rarity: "rare", cost: PRICES.rare },
  doubler: { id: "doubler", name: "Score Doubler", rarity: "rare", cost: PRICES.rare },
  avalanche: { id: "avalanche", name: "Score Avalanche", rarity: "legendary", cost: PRICES.legendary },
  god: { id: "god", name: "Word God", rarity: "legendary", cost: PRICES.legendary },
};

/**
 * Score one level from an ordered list of word lengths.
 * Vowel Crusher is the README's 3x only. The extra +25 per vowel is not applied:
 * on top of 3x it lets one common card clear the run, so the shop stops mattering.
 */
export function scoreWords(lengths: number[], level: number, cards: CardId[]): number {
  const min = minimumWordLength(level);
  const kept = lengths.filter((length) => length >= min);
  let total = 0;
  kept.forEach((length, index) => {
    let points = wordPoints(length);
    let multiplier = 1;
    if (cards.includes("vowel")) multiplier *= 3;
    if (cards.includes("storm") && (length === 3 || length === 4)) multiplier *= 3;
    if (cards.includes("titan") && length >= 6) multiplier *= 4;
    if (cards.includes("doubler")) multiplier *= 2.5;
    if (cards.includes("avalanche") && (index + 1) % 3 === 0) multiplier *= 5;
    // +100 is base score, so Vowel Crusher and Score Doubler multiply it.
    // Bought at level 9 that jumps a skilled board from about 1,500 to about 9,000,
    // and levels 10-15 become a lap. Move this +100 to after `multiplier` only
    // together with a lower level 13-15 target, or the run can no longer be cleared.
    if (cards.includes("god")) points += 100;
    total += points * multiplier;
  });
  return Math.round(total);
}

export interface ShopChoice {
  bought: CardId | null;
  coins: number;
  cards: CardId[];
}

/** Buy the first card in the plan that is not owned and is affordable. One buy per shop. */
export function buyNext(coins: number, owned: CardId[], plan: CardId[]): ShopChoice {
  const cards = [...owned];
  for (const id of plan) {
    if (cards.includes(id)) continue;
    const cost = CARDS[id].cost;
    if (coins >= cost) {
      return { bought: id, coins: coins - cost, cards: [...cards, id] };
    }
  }
  return { bought: null, coins, cards };
}

export interface LevelRow {
  level: number;
  minLength: number;
  target: number;
  score: number;
  coins: number;
  bought: CardId | null;
  cards: CardId[];
  cleared: boolean;
}

export interface RunResult {
  rows: LevelRow[];
  cleared: boolean;
  diedAt: number | null;
}

/**
 * One run. The player finds the same words every level (a model, not a playtest),
 * buys from `plan` when they can afford the next card, and dies when the score misses.
 * Cards are spent before the level, the same moment as leaving the shop.
 */
export function simulateRun(lengths: number[], plan: CardId[], stake: Stake = "apprentice"): RunResult {
  let coins = STARTING_COINS;
  let cards: CardId[] = [];
  const rows: LevelRow[] = [];

  for (let level = 1; level <= RUN_LEVELS; level += 1) {
    const choice = buyNext(coins, cards, plan);
    coins = choice.coins;
    cards = choice.cards;
    const target = levelTarget(level, stake);
    const score = scoreWords(lengths, level, cards);
    const cleared = score >= target && lengths.some((length) => length >= minimumWordLength(level));
    rows.push({
      level,
      minLength: minimumWordLength(level),
      target,
      score,
      coins,
      bought: choice.bought,
      cards: [...cards],
      cleared,
    });
    if (!cleared) return { rows, cleared: false, diedAt: level };
    coins += clearReward(level);
  }

  return { rows, cleared: true, diedAt: null };
}
