/**
 * Run with Node 22+, from the repo root:
 *   node --experimental-strip-types mobile/scripts/simulate-economy.ts
 *
 * Prints one falling board, then checks the five run medians the design claims.
 * Seeds 1 through 40. The median is the middle run once deaths are sorted.
 * Camp rules are checked first, in check-camp.ts. This sim still buys one
 * planned relic and does not pay interest or fight bosses.
 */
import "./check-camp.ts";
import {
  chooseWord,
  clearAndFall,
  createBoard,
  extendPath,
  findWords,
  formatBoard,
  playFound,
  resolveTrace,
  simulateFallingRun,
  wordScore,
} from "../src/game/board.ts";
import { levelSeconds, levelTarget, minimumWordLength, type CardId } from "../src/game/economy.ts";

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

assert(levelSeconds(1) === 120 && levelSeconds(5) === 90 && levelSeconds(21) === 90, "level 5 cuts the clock to 90s");

const origin = { row: 0, col: 0 };
const right = { row: 0, col: 1 };
const downRight = { row: 1, col: 1 };
let finger = extendPath(1, [], origin);
finger = extendPath(1, finger, right);
finger = extendPath(1, finger, downRight);
assert(finger.length === 3, "a diagonal step is legal on level 1");
finger = extendPath(1, finger, right);
assert(finger.length === 2 && finger[1].row === 0, "sliding back drops the last tile");
assert(extendPath(3, [origin], downRight).length === 1, "level 3 refuses a diagonal");
const eight = [
  origin, right, { row: 0, col: 2 }, { row: 0, col: 3 },
  { row: 1, col: 3 }, { row: 2, col: 3 }, { row: 3, col: 3 }, { row: 3, col: 2 },
];
assert(extendPath(1, eight, { row: 3, col: 1 }).length === 8, "a path stops at 8 tiles");

const spelled = createBoard(1, 1);
const cat = ["C", "A", "T", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X"];
cat.forEach((letter, index) => {
  spelled.grid[Math.floor(index / 4)][index % 4] = { id: index + 1, letter, tier: "plain", enchant: null };
});
const catPath = [origin, right, { row: 0, col: 2 }];
const across = resolveTrace(spelled, catPath, [], 0, 3);
assert(across?.word === "CAT" && across.score > 0 && !across.dump, "CAT across the top scores");
spelled.level = 6;
const dumped = resolveTrace(spelled, catPath, [], 0, 4);
assert(dumped?.word === "CAT" && dumped.dump && dumped.score === 0, "CAT on level 6 is a dump");
spelled.level = 3;
const diagonalCat = resolveTrace(spelled, [origin, downRight, { row: 2, col: 2 }], [], 0, 3);
assert(diagonalCat === null, "the same letters on a diagonal spell nothing when diagonals are banned");
spelled.level = 1;
spelled.grid[1][1] = { id: 90, letter: "A", tier: "plain", enchant: null };
spelled.grid[2][2] = { id: 91, letter: "T", tier: "plain", enchant: null };
const diagonalOk = resolveTrace(spelled, [origin, downRight, { row: 2, col: 2 }], [], 0, 3);
assert(diagonalOk?.word === "CAT", "the diagonal spells CAT when diagonals are allowed");
assert(resolveTrace(spelled, [origin, { row: 0, col: 2 }], [], 0, 3) === null, "a path that skips a tile spells nothing");

spelled.grid[0][1] = { id: 92, letter: "*", tier: "plain", enchant: "wild" };
const wildCat = resolveTrace(spelled, catPath, [], 0, 3);
assert(wildCat !== null && wildCat.word[0] === "C" && wildCat.word[2] === "T", "a wild fills a dictionary letter");

const dealt = createBoard(1, 7);
const before = findWords(dealt).find((item) => item.word === "BEFORE");
if (!before) throw new Error("seed 7 still deals BEFORE");
const traced = resolveTrace(dealt, before.path, [], 0, 3);
assert(traced !== null && traced.score === wordScore(traced.found.tiles, [], dealt.echo, 0, traced?.word ?? ""), "a found path resolves to its score");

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
