/**
 * Run economy for Word Scramble Master.
 * Every number is a starting value. Change it here, then rerun the sim.
 *
 * Prices are the top of the bands in the README (common 15-20, uncommon 25-40,
 * rare 50-80, legendary 100-150), so the next rarity is not free in the same shop.
 * The score of a level comes from the falling board, not from a fixed word list.
 * Targets are round(50 * 1.42^(level-1)). Across seeds 1 to 40 that is the
 * curve where a casual run dies on level 2, the short-word shop dies on
 * level 8, an unbuilt skilled run dies on level 5, and Vowel Crusher plus
 * Score Doubler plus Word God dies on level 13.
 *
 * The median sim still grants one planned relic per camp and parks Word God
 * on the left. It does not pay interest, deal charms, or fight bosses.
 * Folding the open camp into that sim would move the deaths without a new
 * curve, so the targets stay. The playable camp is the other layer: it stays
 * open until Descend, pays interest, and lets the player drag the belt.
 */

export const STARTING_COINS = 15;
export const RUN_LEVELS = 15;
export const TARGET_BASE = 50;
export const TARGET_GROWTH = 1.42;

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

/** 1 coin per 5 held when camp opens, never more than 5. 36 held pays 5. */
export const INTEREST_STEP = 5;
export const INTEREST_CAP = 5;

export function interestOn(coins: number): number {
  if (coins <= 0) return 0;
  return Math.min(INTEREST_CAP, Math.floor(coins / INTEREST_STEP));
}

/** First reroll of a camp is 8, then 10, then 12, and it stays at 12. */
export function rerollCost(alreadyRerolled: number): number {
  const steps = [PRICES.reroll, 10, 12];
  return steps[Math.min(Math.max(alreadyRerolled, 0), steps.length - 1)];
}

export const BELT_SIZE = 4;
export const WIDER_BELT_SIZE = 5;
export const WIDER_BELT_COST = 60;

export function beltCapacity(wider: boolean): number {
  return wider ? WIDER_BELT_SIZE : BELT_SIZE;
}

/** The camp after floor 3, once. Skipped and it does not come back. */
export function widerOfferAvailable(clearedFloor: number, wider: boolean, seen: boolean): boolean {
  return clearedFloor === 3 && !wider && !seen;
}

export const CHARM_HAND = 2;
export const STILLNESS_SECONDS = 15;
export const BRAND_COST = 20;
export const BRAND_CAP = 3;
export const HANDS_FULL = "Hands full.";

export const BOSS_FLOORS = [5, 10, 15] as const;

export function isBossFloor(level: number): boolean {
  return level === 5 || level === 10 || level === 15;
}

/** The Climb. The ordinary goal times 1.5, rounded. Torch is untouched. */
export function climbTarget(level: number, stake: Stake = "apprentice"): number {
  return Math.round(levelTarget(level, stake) * 1.5);
}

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

/** 120s clock. Level 5 cuts 30s, matching getLevelTimeLimit. */
export function levelSeconds(level: number): number {
  return level % 16 === 5 ? 90 : 120;
}

export type CardId = "vowel" | "storm" | "titan" | "doubler" | "avalanche" | "god" | "afterimage";

export type CharmId = "stretch" | "stillness" | "rain" | "crack";

export interface Charm {
  id: CharmId;
  name: string;
  cost: number;
  blurb: string;
}

export const CHARMS: Record<CharmId, Charm> = {
  stretch: { id: "stretch", name: "Stretch", cost: 12, blurb: "The next word ignores the length rule" },
  stillness: { id: "stillness", name: "Stillness", cost: 8, blurb: "The torch pauses for 15 seconds" },
  rain: { id: "rain", name: "Vowel rain", cost: 10, blurb: "The next drop is all vowels" },
  crack: { id: "crack", name: "Crack", cost: 15, blurb: "Pick a column. It clears and refills" },
};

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
  afterimage: { id: "afterimage", name: "Afterimage", rarity: "rare", cost: PRICES.rare },
};

/**
 * Median sim only. Word God on the left is the higher of the two worked
 * orders, which is where a score-chasing player drags it. The playable belt
 * stays in the order the player left it.
 */
export function parkGod(belt: CardId[]): CardId[] {
  const god = belt.filter((id) => id === "god");
  const rest = belt.filter((id) => id !== "god");
  return [...god, ...rest];
}

/**
 * Added to every tile in the word, before the length bonus and the other cards.
 * The old +100 per word was tuned for one static board. A refilled board is ten
 * words, and +100 on each of them ends the run at the first shop.
 */
export const GOD_PER_TILE = 4;

/**
 * Product of the multiplier relics, ignoring belt order.
 * Scoring uses the belt in wordScore. This stays for a quick factor check.
 */
export function cardMultiplier(length: number, hasVowel: boolean, cards: CardId[], scoringIndex: number): number {
  let multiplier = 1;
  if (cards.includes("vowel") && hasVowel) multiplier *= 3;
  if (cards.includes("storm") && (length === 3 || length === 4)) multiplier *= 3;
  if (cards.includes("titan") && length >= 6) multiplier *= 4;
  if (cards.includes("doubler")) multiplier *= 2.5;
  if (cards.includes("avalanche") && (scoringIndex + 1) % 3 === 0) multiplier *= 5;
  return multiplier;
}

export interface ShopChoice {
  bought: CardId | null;
  coins: number;
  cards: CardId[];
}

/**
 * Median sim only: the next affordable planned relic, one per camp.
 * The playable camp does not close on a buy. Do not teach this function the shop layout.
 */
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
