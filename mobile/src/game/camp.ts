/**
 * Camp, between floors. It opens after a clear, never before floor 1.
 * Interest is paid once, before any buy. The player buys until the belt is
 * full or they tap Descend. Reroll replaces the three relic offers only.
 * Charms, brands and the wider belt are not relics and are not rerolled.
 */

import {
  BELT_SIZE,
  BRAND_CAP,
  BRAND_COST,
  CARDS,
  CHARMS,
  CHARM_HAND,
  HANDS_FULL,
  WIDER_BELT_COST,
  beltCapacity,
  interestOn,
  rerollCost,
  sellValue,
  type CardId,
  type CharmId,
} from "./economy.ts";

export type BossId = "gag" | "drip" | "seal" | "grudge" | "climb";

export const BOSSES: Record<BossId, { name: string; line: string }> = {
  gag: { name: "The Gag", line: "Only one word length scores." },
  drip: { name: "The Drip", line: "After each word, one extra letter falls off." },
  seal: { name: "The Seal", line: "Vowels score 0. A wild read as a vowel counts." },
  grudge: { name: "The Grudge", line: "The dearest relic sleeps this floor." },
  climb: { name: "The Climb", line: "The goal is \u00d71.5, rounded." },
};

export interface BuildPicture {
  belt: readonly CardId[];
  /** Index is the word length. Lengths under 3 stay 0. */
  lengthCounts: readonly number[];
  scoringWords: number;
  vowelWords: number;
}

/**
 * Weights lean toward the build the player already has. Every boss keeps at
 * least 1, so a counter is likely and not guaranteed.
 */
export function bossWeights(build: BuildPicture): Record<BossId, number> {
  const weights: Record<BossId, number> = { gag: 1, drip: 1, seal: 1, grudge: 1, climb: 1 };
  const belt = build.belt;
  if (belt.includes("vowel")) weights.seal += 4;
  if (belt.includes("storm") || belt.includes("titan")) weights.gag += 4;
  if (
    belt.includes("doubler")
    || belt.includes("avalanche")
    || belt.includes("god")
    || belt.includes("afterimage")
  ) weights.climb += 3;
  if (belt.length > 0) weights.grudge += 2;
  else weights.drip += 3;
  if (build.scoringWords >= 4) {
    let most = 0;
    for (let length = 3; length <= 8; length += 1) most = Math.max(most, build.lengthCounts[length] ?? 0);
    if (most / build.scoringWords >= 0.5) weights.gag += 3;
    if (build.vowelWords / build.scoringWords >= 0.6) weights.seal += 3;
  }
  return weights;
}

const BOSS_ORDER: BossId[] = ["gag", "drip", "seal", "grudge", "climb"];

export function pickWeighted(weights: Record<BossId, number>, rng: () => number): BossId {
  const sum = BOSS_ORDER.reduce((total, id) => total + weights[id], 0);
  let roll = rng() * sum;
  for (const id of BOSS_ORDER) {
    roll -= weights[id];
    if (roll < 0) return id;
  }
  return "climb";
}

/** The length scored most often, or 4 when nothing has scored. A tie takes the longer. */
export function gagLength(counts: readonly number[]): number {
  let bestLength = 4;
  let bestCount = 0;
  for (let length = 3; length <= 8; length += 1) {
    const count = counts[length] ?? 0;
    if (count > bestCount || (count === bestCount && count > 0)) {
      bestCount = count;
      bestLength = length;
    }
  }
  return bestCount === 0 ? 4 : bestLength;
}

/** The dearest relic. A tie sleeps the rightmost one. */
export function sleepingRelic(belt: readonly CardId[]): CardId | null {
  let best = -1;
  let index = -1;
  belt.forEach((id, i) => {
    const cost = CARDS[id].cost;
    if (cost >= best) {
      best = cost;
      index = i;
    }
  });
  return index < 0 ? null : belt[index];
}

export interface CampPurse {
  coins: number;
  belt: CardId[];
  wider: boolean;
  charms: CharmId[];
  brands: string[];
  offers: CardId[];
  charmOffers: CharmId[];
  rerolls: number;
  /** Coins in hand when camp opened, before interest. */
  purse: number;
  interest: number;
}

export interface CampStep {
  camp: CampPurse;
  notice: string;
}

function copy(camp: CampPurse): CampPurse {
  return {
    ...camp,
    belt: [...camp.belt],
    charms: [...camp.charms],
    brands: [...camp.brands],
    offers: [...camp.offers],
    charmOffers: [...camp.charmOffers],
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const swap = next[i];
    next[i] = next[j];
    next[j] = swap;
  }
  return next;
}

/** Three relics the player does not already hold. Fewer when the pool is thin. */
export function dealRelics(rng: () => number, owned: readonly CardId[]): CardId[] {
  const pool = (Object.keys(CARDS) as CardId[]).filter((id) => !owned.includes(id));
  return shuffle(pool, rng).slice(0, 3);
}

/** Two charms. Reroll does not touch these. */
export function dealCharms(rng: () => number): CharmId[] {
  return shuffle(Object.keys(CHARMS) as CharmId[], rng).slice(0, 2);
}

/** Interest first, then the offers. No buy has happened yet. */
export function openCamp(
  coins: number,
  belt: readonly CardId[],
  wider: boolean,
  charms: readonly CharmId[],
  brands: readonly string[],
  rng: () => number,
): CampPurse {
  const interest = interestOn(coins);
  const held = [...belt];
  return {
    coins: coins + interest,
    purse: coins,
    interest,
    belt: held,
    wider,
    charms: [...charms],
    brands: [...brands],
    offers: dealRelics(rng, held),
    charmOffers: dealCharms(rng),
    rerolls: 0,
  };
}

export function buyRelic(camp: CampPurse, id: CardId): CampStep {
  if (!camp.offers.includes(id) || camp.belt.includes(id)) return { camp, notice: "" };
  if (camp.belt.length >= beltCapacity(camp.wider)) return { camp, notice: "Belt full." };
  const cost = CARDS[id].cost;
  if (camp.coins < cost) return { camp, notice: "Not enough coin." };
  const next = copy(camp);
  next.coins -= cost;
  next.belt.push(id);
  next.offers = next.offers.filter((offer) => offer !== id);
  return { camp: next, notice: `Bought ${CARDS[id].name}.` };
}

export function sellRelic(camp: CampPurse, index: number): CampStep {
  const id = camp.belt[index];
  if (!id) return { camp, notice: "" };
  const gain = sellValue(CARDS[id].cost);
  const next = copy(camp);
  next.coins += gain;
  next.belt.splice(index, 1);
  return { camp: next, notice: `Sold ${CARDS[id].name} for ${gain}.` };
}

/** Drag swaps the two slots. It does not slide the row along. */
export function swapRelic(camp: CampPurse, from: number, to: number): CampStep {
  if (from === to || from < 0 || to < 0 || from >= camp.belt.length || to >= camp.belt.length) {
    return { camp, notice: "" };
  }
  const next = copy(camp);
  const held = next.belt[from];
  next.belt[from] = next.belt[to];
  next.belt[to] = held;
  return { camp: next, notice: "" };
}

/** Replaces the three relic offers. Charms, brands and the wider belt stay. */
export function rerollRelics(camp: CampPurse, rng: () => number): CampStep {
  const cost = rerollCost(camp.rerolls);
  if (camp.coins < cost) return { camp, notice: "Not enough coin." };
  const next = copy(camp);
  next.coins -= cost;
  next.rerolls += 1;
  next.offers = dealRelics(rng, next.belt);
  return { camp: next, notice: "New relics." };
}

export function buyCharm(camp: CampPurse, id: CharmId): CampStep {
  if (!camp.charmOffers.includes(id)) return { camp, notice: "" };
  if (camp.charms.length >= CHARM_HAND) return { camp, notice: HANDS_FULL };
  const cost = CHARMS[id].cost;
  if (camp.coins < cost) return { camp, notice: "Not enough coin." };
  const next = copy(camp);
  next.coins -= cost;
  next.charms.push(id);
  next.charmOffers = next.charmOffers.filter((offer) => offer !== id);
  return { camp: next, notice: `Bought ${CHARMS[id].name}.` };
}

export function buyBrand(camp: CampPurse, letter: string): CampStep {
  const brand = letter.toUpperCase();
  if (brand === "*" || brand.length !== 1 || !("ABCDEFGHIJKLMNOPQRSTUVWXYZ".includes(brand))) {
    return { camp, notice: "Wilds cannot be branded." };
  }
  if (camp.brands.includes(brand)) return { camp, notice: `${brand} is already branded.` };
  if (camp.brands.length >= BRAND_CAP) return { camp, notice: "3 brands for the run." };
  if (camp.coins < BRAND_COST) return { camp, notice: "Not enough coin." };
  const next = copy(camp);
  next.coins -= BRAND_COST;
  next.brands.push(brand);
  return { camp: next, notice: `${brand} will fall in silver.` };
}

export function buyWider(camp: CampPurse): CampStep {
  if (camp.wider) return { camp, notice: "" };
  if (camp.coins < WIDER_BELT_COST) return { camp, notice: "Not enough coin." };
  const next = copy(camp);
  next.coins -= WIDER_BELT_COST;
  next.wider = true;
  return { camp: next, notice: "The belt holds 5." };
}

export const BELT_START = BELT_SIZE;
