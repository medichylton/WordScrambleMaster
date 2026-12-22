/**
 * The six camp rules, checked without the median sim.
 * Run: node --experimental-strip-types mobile/scripts/check-camp.ts
 */
import {
  applyBrand,
  clearAndFall,
  createBoard,
  dripTile,
  findWords,
  playFound,
  printedPoints,
  wordScore,
  type Tile,
} from "../src/game/board.ts";
import {
  bossWeights,
  buyBrand,
  buyCharm,
  buyRelic,
  buyWider,
  dealRelics,
  gagLength,
  openCamp,
  pickWeighted,
  rerollRelics,
  sellRelic,
  sleepingRelic,
  swapRelic,
} from "../src/game/camp.ts";
import {
  HANDS_FULL,
  STARTING_COINS,
  beltCapacity,
  clearReward,
  climbTarget,
  interestOn,
  isBossFloor,
  levelSeconds,
  levelTarget,
  minimumWordLength,
  rerollCost,
  sellValue,
  widerOfferAvailable,
  type CardId,
} from "../src/game/economy.ts";
import { mulberry32 } from "../src/game/board.ts";

function readsFlag(value: boolean): boolean {
  return value;
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const firstPurse = STARTING_COINS + clearReward(1);
assert(firstPurse === 36, "a first camp with no coin tiles is 15 + 21");
assert(interestOn(36) === 5, "36 held pays 5 interest, not the uncapped 7");
assert(firstPurse + interestOn(firstPurse) === 41, "36 plus 5 interest is 41");
assert(interestOn(4) === 0 && interestOn(5) === 1 && interestOn(24) === 4, "1 coin per 5 held");
assert(interestOn(25) === 5 && interestOn(1000) === 5, "interest caps at 5");
assert(rerollCost(0) === 8 && rerollCost(1) === 10 && rerollCost(2) === 12 && rerollCost(9) === 12, "reroll climbs 8, 10, 12");
assert(sellValue(20) === 8 && sellValue(40) === 16 && sellValue(80) === 32 && sellValue(140) === 56, "sell is 40 percent, rounded down");

assert(levelSeconds(5) === 90 && levelSeconds(10) === 120 && levelSeconds(15) === 120, "floor 5 keeps the 1:30 torch");
assert(isBossFloor(5) && isBossFloor(10) && isBossFloor(15) && !isBossFloor(4) && !isBossFloor(16), "bosses are floors 5, 10 and 15");
assert(climbTarget(5) === Math.round(levelTarget(5) * 1.5) && climbTarget(5) === 305, "floor 5 climb goal is 203 × 1.5, rounded");
assert(widerOfferAvailable(3, false, false) && !widerOfferAvailable(4, false, false) && !widerOfferAvailable(3, false, true), "wider belt is offered once, after floor 3");
assert(beltCapacity(false) === 4 && beltCapacity(true) === 5, "the belt is 4, then 5");

const dealt = createBoard(1, 7);
const before = findWords(dealt).find((item) => item.word === "BEFORE");
if (!before) throw new Error("seed 7 still deals BEFORE");
const base = before.tiles.reduce((total, tile) => total + printedPoints(tile), 0);
assert(base === 13, "BEFORE base is 13");
assert(wordScore(before.tiles, [], 1, 0, "BEFORE") === 44, "BEFORE with no relics is still 44");

const godThen = wordScore(before.tiles, ["god", "doubler"], 1, 0, "BEFORE");
const doublerThen = wordScore(before.tiles, ["doubler", "god"], 1, 0, "BEFORE");
assert(godThen === Math.round((13 + 24) * 3.4 * 2.5) && godThen === 315, "Word God then Score Doubler is (13 + 24) × 3.4 × 2.5");
assert(doublerThen === Math.round(13 * 3.4 * 2.5 + 24) && doublerThen === 135, "the other way is 13 × 3.4 × 2.5, then +24");
assert(godThen !== doublerThen, "belt order changes the score");

const image = wordScore(before.tiles, ["afterimage"], 1, 0, "BEFORE");
assert(image === 44 + 22, "BEFORE at 44 also adds 22");
const echoedFirst = wordScore(before.tiles, [], 1.5, 0, "BEFORE");
const echoedImage = wordScore(before.tiles, ["afterimage"], 1.5, 0, "BEFORE");
assert(echoedFirst === 66, "echo is on the first score");
assert(echoedImage === 66 + 33, "the half is not multiplied by echo again");

const asleep = wordScore(before.tiles, ["afterimage"], 1, 0, "BEFORE", { asleep: "afterimage" });
assert(asleep === 44, "a sleeping Afterimage does not score twice");

const cat: Tile[] = [
  { id: 1, letter: "C", tier: "plain", enchant: null },
  { id: 2, letter: "*", tier: "plain", enchant: "wild" },
  { id: 3, letter: "T", tier: "plain", enchant: null },
];
assert(wordScore(cat, ["vowel"], 1, 0, "CAT") === 21, "a wild read as A counts for Vowel Crusher");
assert(wordScore(cat, ["vowel"], 1, 0, "CAT", { seal: true }) === 15, "the Seal zeros that vowel and the crusher still sees it");
assert(wordScore(cat, [], 1, 0, "CAT", { seal: true }) === 5, "a sealed vowel, wild or not, contributes 0");

const short = createBoard(6, 1);
const panTiles: Tile[] = "PAN".split("").map((letter, id) => ({ id, letter, tier: "plain" as const, enchant: null }));
short.grid[0][0] = panTiles[0];
short.grid[0][1] = panTiles[1];
short.grid[0][2] = panTiles[2];
const dumped = playFound(short, { word: "PAN", path: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }], tiles: panTiles }, ["afterimage"], 0, minimumWordLength(6));
assert(dumped.dump && dumped.score === 0, "a word under the minimum scores 0, twice");
const stretched = playFound(
  short,
  { word: "PAN", path: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }], tiles: panTiles },
  [],
  0,
  minimumWordLength(6),
  { ignoreMinimum: true },
);
assert(!stretched.dump && stretched.score > 0, "Stretch lets the short word score");

assert(gagLength([]) === 4, "the Gag is 4 when nothing has scored");
assert(gagLength([0, 0, 0, 1, 4, 4]) === 5, "a tie takes the longer length");
assert(sleepingRelic(["doubler", "titan"]) === "titan", "a price tie sleeps the rightmost relic");
assert(sleepingRelic(["god", "doubler"]) === "god", "the dearest relic sleeps");
assert(sleepingRelic([]) === null, "an empty belt has nothing to sleep");

const plain: Tile = { id: 1, letter: "A", tier: "plain", enchant: null };
const gold: Tile = { id: 2, letter: "A", tier: "gold", enchant: null };
const wild: Tile = { id: 3, letter: "*", tier: "plain", enchant: "wild" };
assert(applyBrand(plain, ["A"]).tier === "silver", "a branded letter falls in silver");
assert(applyBrand(gold, ["A"]).tier === "gold", "a gold roll stays gold");
assert(applyBrand(wild, ["*"]).enchant === "wild" && applyBrand(wild, ["*"]).letter === "*", "wilds cannot be branded");

const branded = createBoard(1, 1);
const sequence = [0, 0];
let cursor = 0;
branded.rng = () => sequence[cursor++] ?? 0;
branded.brands = ["A"];
clearAndFall(branded, [{ row: 0, col: 0 }]);
assert(branded.grid[0][0].letter === "A" && branded.grid[0][0].tier === "silver", "a spawned branded A is silver");

const gilded = createBoard(1, 1);
const goldRolls = [0.9, 0];
cursor = 0;
gilded.rng = () => goldRolls[cursor++] ?? 0;
gilded.brands = ["A"];
clearAndFall(gilded, [{ row: 0, col: 0 }]);
assert(gilded.grid[0][0].letter === "A" && gilded.grid[0][0].tier === "gold", "a spawned gold A stays gold when branded");

const rain = createBoard(1, 1);
rain.vowelRain = true;
rain.rng = () => 0;
clearAndFall(rain, [{ row: 0, col: 0 }]);
assert("AEIOU".includes(rain.grid[0][0].letter) && readsFlag(rain.vowelRain) === false, "vowel rain is the next drop only");

const drip = createBoard(1, 1);
const beforeIds = new Set(drip.grid.flat().map((tile) => tile.id));
drip.rng = () => 0;
dripTile(drip);
const afterIds = drip.grid.flat().map((tile) => tile.id);
assert(afterIds.filter((id) => !beforeIds.has(id)).length === 1, "the Drip drops exactly one new letter");

const camp = openCamp(36, [], false, [], [], mulberry32(1));
assert(camp.purse === 36 && camp.interest === 5 && camp.coins === 41, "camp pays interest before any buy");
assert(camp.offers.length === 3 && camp.charmOffers.length === 2, "three relics and two charms");
const charmsBefore = camp.charmOffers.join(",");
let step = rerollRelics(camp, mulberry32(2));
assert(step.camp.coins === 41 - 8 && step.camp.rerolls === 1, "the first reroll costs 8");
assert(step.camp.charmOffers.join(",") === charmsBefore, "reroll does not replace the charms");
const pile = openCamp(100, [], false, [], [], mulberry32(8));
let rolling = pile;
for (const cost of [8, 10, 12, 12]) {
  const before = rolling.coins;
  const rolled = rerollRelics(rolling, mulberry32(rolling.rerolls + 3));
  assert(before - rolled.camp.coins === cost, `reroll number ${rolling.rerolls + 1} costs ${cost}`);
  rolling = rolled.camp;
}

const rich = openCamp(500, [], false, [], [], mulberry32(9));
rich.offers = ["vowel", "storm", "titan", "doubler", "god", "afterimage"];
let held = rich;
const bought: CardId[] = [];
for (const id of ["vowel", "storm", "titan", "doubler"] as CardId[]) {
  const buy = buyRelic(held, id);
  assert(buy.notice.startsWith("Bought"), `${id} can be bought while the camp stays open`);
  held = buy.camp;
  bought.push(id);
}
assert(held.belt.join(",") === bought.join(","), "four buys, and the camp did not close");
const blocked = buyRelic(held, "god");
assert(blocked.notice === "Belt full." && blocked.camp.belt.length === 4, "the fifth relic waits for a wider belt");
const wider = buyWider(held);
assert(wider.camp.wider && wider.camp.coins === held.coins - 60, "wider belt costs 60 and is not a relic");
const fifth = buyRelic(wider.camp, "god");
assert(fifth.camp.belt.length === 5 && fifth.camp.belt.at(-1) === "god", "the row becomes 5");
const swapped = swapRelic(fifth.camp, 4, 0);
assert(swapped.camp.belt[0] === "god" && swapped.camp.belt[4] === "vowel", "a drag swaps two relics");
const sold = sellRelic(swapped.camp, 0);
assert(sold.camp.belt[0] === "storm" && sold.camp.coins === swapped.camp.coins + 56, "Word God sells for 56");

let hand = openCamp(40, [], false, [], [], mulberry32(4));
hand.charmOffers = ["stretch", "stillness", "rain", "crack"];
const firstCharm = buyCharm(hand, "stretch");
const secondCharm = buyCharm(firstCharm.camp, "stillness");
const thirdCharm = buyCharm(secondCharm.camp, "rain");
assert(secondCharm.camp.charms.length === 2, "the hand holds 2");
assert(thirdCharm.notice === HANDS_FULL && thirdCharm.camp.charms.length === 2, "a full hand says Hands full.");

let brands = openCamp(80, [], false, [], [], mulberry32(5));
for (const letter of ["A", "E", "T"]) {
  const brand = buyBrand(brands, letter);
  assert(brand.notice.includes("silver"), `${letter} brands`);
  brands = brand.camp;
}
const fourth = buyBrand(brands, "O");
assert(fourth.camp.brands.length === 3 && fourth.notice === "3 brands for the run.", "3 brands for the run");
assert(buyBrand(openCamp(20, [], false, [], [], mulberry32(6)), "*").notice === "Wilds cannot be branded.", "a wild cannot be branded");

const emptyBuild = { belt: [] as CardId[], lengthCounts: [], scoringWords: 0, vowelWords: 0 };
const vowelBuild = { ...emptyBuild, belt: ["vowel"] as CardId[] };
assert(bossWeights(emptyBuild).drip > bossWeights(emptyBuild).seal, "an empty belt leans toward the Drip");
assert(bossWeights(vowelBuild).seal > bossWeights(vowelBuild).drip, "Vowel Crusher leans toward the Seal");
const picked = pickWeighted(bossWeights(vowelBuild), () => 0);
assert(picked === "gag", "a roll of 0 takes the first positive weight, which is still the Gag");

const offers = dealRelics(mulberry32(1), ["vowel"]);
assert(offers.length === 3 && !offers.includes("vowel") && new Set(offers).size === 3, "reroll stock excludes a held relic");

console.log("Camp rules hold: belt, interest, afterimage, charms, brands, bosses.");
