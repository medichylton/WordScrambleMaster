/**
 * Run with Node 22+:
 *   node --experimental-strip-types mobile/scripts/simulate-economy.ts
 * Prints the first-hour curve and checks the five results the design claims.
 */
import { CARDS, type CardId, clearReward, levelTarget, simulateRun } from "../src/game/economy.ts";

const CASUAL = [3, 3, 3, 3, 4, 4];
const SKILLED = [3, 3, 4, 4, 4, 4, 5, 5, 5, 6];

interface Profile {
  name: string;
  words: number[];
  plan: CardId[];
  expect: "clear" | number;
}

const PROFILES: Profile[] = [
  { name: "Casual, buys nothing", words: CASUAL, plan: [], expect: 2 },
  { name: "Casual, Vowel Crusher then Perfect Storm", words: CASUAL, plan: ["vowel", "storm"], expect: 6 },
  { name: "Skilled, buys nothing", words: SKILLED, plan: [], expect: 5 },
  { name: "Skilled, opens on Word Titan", words: SKILLED, plan: ["titan", "doubler", "god"], expect: 6 },
  { name: "Skilled, Vowel Crusher, Score Doubler, Word God", words: SKILLED, plan: ["vowel", "doubler", "god"], expect: "clear" },
];

function pad(value: string | number, width: number): string {
  return String(value).padStart(width, " ");
}

console.log("Apprentice targets (level: points) and the coins a clear pays");
const targets = Array.from({ length: 15 }, (_, i) => levelTarget(i + 1));
const rewards = Array.from({ length: 15 }, (_, i) => clearReward(i + 1));
console.log("  target " + targets.join(" "));
console.log("  reward " + rewards.join(" "));
console.log("  prices  common %d  uncommon %d  rare %d  legendary %d  reroll %d  sell %d%%",
  CARDS.vowel.cost, CARDS.storm.cost, CARDS.doubler.cost, CARDS.god.cost, 8, 40);

let failed = 0;
for (const profile of PROFILES) {
  const run = simulateRun(profile.words, profile.plan);
  const got = run.cleared ? "clear" : run.diedAt;
  const ok = got === profile.expect;
  if (!ok) failed += 1;
  console.log("");
  console.log(`${ok ? "ok" : "DRIFT"}  ${profile.name}  (expected ${profile.expect}, got ${got})`);
  console.log("  Lv  min  target  score  coins  bought");
  for (const row of run.rows) {
    const bought = row.bought ? CARDS[row.bought].name : "-";
    console.log(
      `  ${pad(row.level, 2)}   ${pad(row.minLength, 2)}   ${pad(row.target, 5)}  ${pad(row.score, 5)}  ${pad(row.coins, 5)}  ${bought}${row.cleared ? "" : "  FAIL"}`,
    );
  }
}

if (failed > 0) {
  console.error(`\n${failed} profile(s) drifted from the design.`);
  process.exit(1);
}
console.log("\nAll five profiles match the design.");
