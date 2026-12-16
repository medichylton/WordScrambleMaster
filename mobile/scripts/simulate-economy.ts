/**
 * Run with Node 22+, from the repo root:
 *   node --experimental-strip-types mobile/scripts/simulate-economy.ts
 *
 * Prints one falling board, then checks the five run medians the design claims.
 * Seeds 1 through 40. The median is the middle run once deaths are sorted.
 */
import {
  chooseWord,
  clearAndFall,
  createBoard,
  findWords,
  formatBoard,
  playFound,
  simulateFallingRun,
} from "../src/game/board.ts";
import { levelTarget, minimumWordLength, type CardId } from "../src/game/economy.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const gravity = createBoard(1, 1);
for (let row = 0; row < 4; row += 1) {
  gravity.grid[row][0] = { id: 100 + row, letter: "AEIM"[row], tier: "plain", enchant: null };
}
clearAndFall(gravity, [
  { row: 1, col: 0 },
  { row: 3, col: 0 },
]);
assert(gravity.grid[2][0].letter === "A" && gravity.grid[2][0].id === 100, "A should drop onto row 2");
assert(gravity.grid[3][0].letter === "I" && gravity.grid[3][0].id === 102, "I should drop onto row 3");
assert(gravity.grid[0][0].id < 100 && gravity.grid[1][0].id < 100, "the top of the column is two new tiles");
assert(gravity.grid[0][0].id !== gravity.grid[1][0].id, "the two new tiles are not the same tile");

const demo = createBoard(1, 7);
console.log("Marks: E plain, E. silver x2, E: gold x3, E^ ember (word x2), * wild, E$ +4 coins, E~ next word x1.5");
console.log("\nLevel 1, seed 7, before the first word");
console.log(formatBoard(demo));
const minLength = minimumWordLength(1);
let scoringIndex = 0;
for (let turn = 0; turn < 4; turn += 1) {
  let available = findWords(demo);
  const choice = chooseWord(demo, available, [], scoringIndex, minLength, "skilled");
  if (!choice) break;
  const played = playFound(demo, choice, [], scoringIndex, minLength);
  if (!played.dump) scoringIndex += 1;
  console.log(`\n${played.dump ? "dump" : "score " + played.score}  ${played.word}`);
  console.log(formatBoard(demo));
}

const SEEDS = 40;
const profiles: { name: string; skill: "casual" | "skilled"; plan: CardId[]; expect: number }[] = [
  { name: "Casual, buys nothing", skill: "casual", plan: [], expect: 2 },
  { name: "Casual, Vowel Crusher then Perfect Storm", skill: "casual", plan: ["vowel", "storm"], expect: 8 },
  { name: "Skilled, buys nothing", skill: "skilled", plan: [], expect: 5 },
  { name: "Skilled, opens on Word Titan", skill: "skilled", plan: ["titan", "doubler", "god"], expect: 5 },
  { name: "Skilled, Vowel Crusher, Score Doubler, Word God", skill: "skilled", plan: ["vowel", "doubler", "god"], expect: 13 },
];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

console.log("\nApprentice targets");
console.log("  " + Array.from({ length: 15 }, (_, i) => levelTarget(i + 1)).join(" "));

let failed = 0;
for (const profile of profiles) {
  const stops: number[] = [];
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const run = simulateFallingRun(profile.skill, profile.plan, seed);
    stops.push(run.cleared ? 16 : (run.diedAt ?? 16));
  }
  const got = median(stops);
  const ok = got === profile.expect;
  if (!ok) failed += 1;
  console.log(`${ok ? "ok" : "DRIFT"}  ${profile.name}: median death L${got}, expected L${profile.expect}`);
}

if (failed > 0) {
  console.error(`\n${failed} profile(s) drifted from the design.`);
  process.exit(1);
}
console.log("\nGravity holds, and all five profiles match the design.");
