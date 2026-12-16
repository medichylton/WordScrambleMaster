# Word Scramble Master, mobile

React Native rebuild of the roguelike. This folder does not replace the Flask PWA or the Vite app in `src/`. Nothing here is wired to a screen yet.

`src/game/economy.ts` is the run economy: word points, the 15-level target curve, shop prices, and a sim of two players. Numbers are the knobs. Change them in that file and rerun the sim.

## Try the curve

Node 22 or newer, from the repo root:

```bash
node --experimental-strip-types mobile/scripts/simulate-economy.ts
```

No install. The script exits with an error if a profile no longer dies on the level the design says it does.

What the sim assumes, so you can throw it out when you disagree:

- A casual level is four 3-letter words and two 4-letter words (84 points before cards).
- A skilled level is two 3s, four 4s, three 5s and one 6 (206 points before cards).
- The same words happen every level. Real grids will swing this.
- Vowel Crusher is a 3x, not also +25 per vowel. With the extra +25, one common card clears the run.
- Only the minimum-word-length rules are on (level 6, level 13). Vowel Void, the clock and the diagonal ban are not in this pass.
- Cards die with the run. `lifetimeCoins` is not spent here.
