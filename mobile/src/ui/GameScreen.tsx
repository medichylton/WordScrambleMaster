import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  clearColumn,
  createBoard,
  diagonalBlocked,
  dripTile,
  extendPath,
  findWords,
  levelSeed,
  mulberry32,
  playFound,
  printedPoints,
  resolveTrace,
  shake,
  type Board,
  type PlayMods,
  type Pos,
  type Tile,
} from "../game/board.ts";
import {
  BOSSES,
  bossWeights,
  buyBrand,
  buyCharm,
  buyRelic,
  buyWider,
  gagLength,
  openCamp,
  pickWeighted,
  rerollRelics,
  sellRelic,
  sleepingRelic,
  swapRelic,
  type BossId,
  type CampPurse,
} from "../game/camp.ts";
import {
  BRAND_CAP,
  BRAND_COST,
  CARDS,
  CHARMS,
  CHARM_HAND,
  HANDS_FULL,
  STILLNESS_SECONDS,
  STARTING_COINS,
  WIDER_BELT_COST,
  beltCapacity,
  clearReward,
  climbTarget,
  isBossFloor,
  levelSeconds,
  levelTarget,
  minimumWordLength,
  rerollCost,
  sellValue,
  widerOfferAvailable,
  RUN_LEVELS,
  type CardId,
  type CharmId,
} from "../game/economy.ts";

const ink = "#0F380F";
const shade = "#306230";
const mid = "#8BAC0F";
const paper = "#9BBB0F";
const mono = Platform.select({ ios: "Courier", android: "monospace", default: "monospace" });

const BLURB: Record<CardId, string> = {
  vowel: "A word with a vowel scores \u00d73",
  storm: "3 and 4 letter words score \u00d73",
  titan: "6 letter words and up score \u00d74",
  doubler: "Every word scores \u00d72.5",
  avalanche: "Every 3rd word that scores is \u00d75",
  god: "+4 on every letter, in belt order",
  afterimage: "The word scores, then scores again at half",
};
