# Word Scramble Master, mobile

React Native rebuild of the roguelike. This folder does not replace the Flask PWA or the Vite app in `src/`. The screen is Expo, and it plays the same board and economy the sim does.

A word clears its tiles. Tiles above fall down the column, and the gaps at the top are filled from the level's letter bag. Some of those tiles are worth more. A few are enchanted. Relics are bought at camp between levels, held in a belt of 4 (5 after Wider belt), and resolve left to right. Charms and brands die with the run too. An enchantment is spent when its tile is cleared.

The same word can be found again later, because the tiles that spelled it are gone. A word shorter than the level's minimum scores 0 but still clears, so a board with no legal word can be dug through. If a deal has no word of three or more letters at all, the board shakes once.

`src/game/board.ts` is the board. `src/game/economy.ts` is the shop and the target curve. Numbers are the knobs. Change them and rerun the sim.

## Run the grid

Node 22 or newer. Expo Go on the phone has to be the SDK 58 build.

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go. Press `w` for the browser build. The clock is 2:00, and 1:30 when the level mod 16 is 5, including the floor 5 boss. Hit the target and you can bank the level early. Camp stays open: buy relics, charms, and brands until the belt is full or you descend. There is no camp before floor 1. A word shorter than the level minimum scores 0 and still clears. Floors 5, 10, and 15 name a boss on the clear screen before camp.

## Check the curve

Node 22 or newer, from the repo root:

```bash
node --experimental-strip-types mobile/scripts/simulate-economy.ts
```

No install. The script prints four words on one seeded board, checks that a cleared column drops the survivors to the bottom, and exits with an error if a profile's median run no longer dies on the level below.

Marks on the printed board: `E` plain, `E.` silver (that letter ×2), `E:` gold (×3), `E^` ember (the word ×2), `*` wild, `E$` coin (+4, banked only if the level is cleared), `E~` echo (the next word that scores ×1.5).

## What the curve says

Forty runs, seeds 1 to 40. The median is the middle run.

- Casual, buys nothing: dies on level 2.
- Casual, Vowel Crusher then Perfect Storm: dies on level 8. Level 6 (no 3-letter words) does not end this run. A 4-letter word pays more, and the board refills.
- Skilled, buys nothing: dies on level 5. The longest of these runs reach level 7, and none go past it.
- Skilled, opens on Word Titan: also dies on level 5. A 4×4 almost never offers the 6-letter word Titan pays on, so the early walls arrive with no card helping.
- Skilled, Vowel Crusher then Score Doubler then Word God: dies on level 13, the first level that demands 5-letter words.

Word God is +4 on every tile of the word, and it resolves in belt order with the other relics. The old +100 a word was tuned for one static board. On a board that refills, that bonus ends the run at the first camp. The median sim still buys one planned relic per camp and does not pay interest or fight bosses, so those deaths stay put. `scripts/check-camp.ts` checks the belt, the interest, Afterimage, the charms, the brands, and the bosses.

The sim uses the offline word list in `src/utils/wordDictionary.ts` (1,117 words, 132 of them three letters long). A fuller dictionary will find more words on the same letters. Vowel Void, the clock and the diagonal ban are in. Palindrome bonus, symmetry and the consonant bonus are not.
