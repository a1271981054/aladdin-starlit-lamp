/**
 * Local save schema.
 *
 * IMPORTANT: `version` stays at `1` for full backwards compatibility with
 * existing players. New fields are optional and get safe defaults on load.
 * `storyVersion` marks which main-quest stage model the save was written with:
 *   - missing / 1 => legacy 7-step story (storyStage 0..6)
 *   - 2          => expanded 12-step story (storyStage 0..12)
 * `migrateSaveData()` upgrades legacy saves in memory on first load.
 */
export interface SaveData {
  version: number;
  savedAt: number;
  playerPos: { x: number; y: number; z: number };
  playerYaw: number;
  worldHour: number;
  storyStage: number;
  trackedQuestId: string;
  completedQuests: string[];
  shardsCollected: number[];
  ringsCleared: number[];
  chestsOpened: number[];
  gold: number;
  exp: number;
  hasRing: boolean;
  hasLamp: boolean;
  hasHerb: boolean;
  hasCape: boolean;
  hasCarpet: boolean;
  flying: boolean;
  magicianAsleep: boolean;
  genieActivated: boolean;
  fountainWished: boolean;
  ferrymanTalked: boolean;
  saffronFound: boolean;
  spiceDelivered: boolean;
  weaverTalked: boolean;
  astronomerTalked: boolean;
  caveWindDone?: boolean;
  caveLightDone?: boolean;
  caveRewardClaimed?: boolean;
  pendingCavePostcardRoute?: 'wind' | 'light' | null;
  caveChallengeActive?: boolean;
  caveActiveWish?: 'wind' | 'light' | null;
  caveNeedWish?: boolean;
  caveRingsCleared?: number[];
  mirror1Step?: number;
  mirror2Step?: number;
  muralDiscovered?: boolean;
  cameraYaw?: number;
  cameraPitch?: number;
  finaleChoice?: 'free_genie' | 'bless_city' | 'adventure' | null;
  combatMode?: 'scimitar' | 'unarmed' | 'magic';
  banditsDefeated?: number;
  sentinelsDefeated?: number;
  shadowBossDefeated?: boolean;

  /* ---------------- 12-step main quest additions (all optional) ---------------- */
  /** 2 = expanded 12-step story model */
  storyVersion?: number;
  /** m2 road opened */
  banditRoadCleared?: boolean;
  roadClearedVia?: 'combat' | 'harbor' | null;
  banditLeaderDefeated?: boolean;
  /** m6 royal date */
  royalDateDone?: boolean;
  dateRingsCleared?: number[];
  /** m7 lamp heist */
  heistTriggered?: boolean;
  heistCluesFound?: string[];
  lampStolen?: boolean;
  /** m8 day/night prep */
  dayPrepDone?: boolean;
  nightPrepDone?: boolean;
  sundialHour?: number;
  /** m9 palace breach */
  palaceGateBreached?: boolean;
  palaceRoutesDone?: string[];
  /** m10 princess coop */
  princessCoopDone?: boolean;
  coopPlan?: 'tea' | 'gong' | null;
  princessRescued?: boolean;
  /** m11 three lamps + two-phase boss */
  threeLampsSolved?: boolean;
  colossusDefeated?: boolean;
  bossPhase?: number;
  /** m12 finale & meta collection */
  finaleSeen?: boolean;
  unlockedPostcards?: string[];
  fateTreeVisited?: string[];
  /** misc new item flags */
  hasRoyalBadge?: boolean;
  hasStarToken?: boolean;
  /** region progression */
  ruinsSecretOpen?: boolean;
  skyIslandsVisited?: boolean;
}

const SAVE_KEY = 'aladdin_openworld_save_v1';

/** 12-step story stage thresholds shared by save migration and OpenWorld. */
export const STORY_STAGE = {
  START: 0,
  RING: 1,
  ROAD_CLEAR: 2,
  LAMP: 3,
  ESCAPED: 4,
  TERRACE: 5,
  DATE: 6,
  HEIST: 7,
  DAYNIGHT: 8,
  BREACH: 9,
  COOP: 10,
  LAMP_WON: 11,
  FINALE: 12
} as const;

/**
 * Maps a legacy 7-step `storyStage` (0..6) to the expanded 12-step model.
 * Pure: depends only on the old stage plus legacy item flags.
 */
export function migrateLegacyStage(oldStage: number, hasCarpet: boolean, hasLamp: boolean): number {
  const s = Number.isFinite(oldStage) ? Math.max(0, Math.min(6, Math.floor(oldStage))) : 0;
  switch (s) {
    case 0:
      return STORY_STAGE.START;
    case 1:
      return STORY_STAGE.RING;
    case 2:
      return STORY_STAGE.ROAD_CLEAR;
    case 3:
    case 4:
      // Legacy stage 3/4 was the whole "lamp + genie + palace" window.
      // If the player already owned the permanent carpet they had escaped the cave.
      return hasLamp ? (hasCarpet ? STORY_STAGE.ESCAPED : STORY_STAGE.LAMP) : STORY_STAGE.LAMP;
    case 5:
      return STORY_STAGE.LAMP_WON;
    case 6:
      return STORY_STAGE.FINALE;
    default:
      return STORY_STAGE.START;
  }
}

/** Normalizes any parsed save into the current schema, upgrading legacy stages. */
export function migrateSaveData(raw: Partial<SaveData> | null | undefined): SaveData | null {
  if (!raw || typeof raw !== 'object' || !raw.playerPos) return null;
  const hasCarpet = Boolean(raw.hasCarpet);
  const hasLamp = Boolean(raw.hasLamp);
  const legacy = (raw.storyVersion ?? 1) < 2;
  const storyStage = legacy
    ? migrateLegacyStage(raw.storyStage ?? 0, hasCarpet, hasLamp)
    : Math.max(0, Math.min(12, Math.floor(raw.storyStage ?? 0)));

  const data: SaveData = {
    version: 1,
    savedAt: raw.savedAt ?? Date.now(),
    playerPos: {
      x: Number(raw.playerPos.x) || 0,
      y: Number(raw.playerPos.y) || 0,
      z: Number(raw.playerPos.z) || 0
    },
    playerYaw: raw.playerYaw ?? Math.PI,
    worldHour: raw.worldHour ?? 18,
    storyStage,
    trackedQuestId: raw.trackedQuestId ?? 'm1_uncle',
    completedQuests: Array.isArray(raw.completedQuests) ? raw.completedQuests : [],
    shardsCollected: Array.isArray(raw.shardsCollected) ? raw.shardsCollected : [],
    ringsCleared: Array.isArray(raw.ringsCleared) ? raw.ringsCleared : [],
    chestsOpened: Array.isArray(raw.chestsOpened) ? raw.chestsOpened : [],
    gold: raw.gold ?? 0,
    exp: raw.exp ?? 0,
    hasRing: Boolean(raw.hasRing),
    hasLamp,
    hasHerb: Boolean(raw.hasHerb),
    hasCape: Boolean(raw.hasCape),
    hasCarpet,
    flying: Boolean(raw.flying),
    magicianAsleep: Boolean(raw.magicianAsleep),
    genieActivated: Boolean(raw.genieActivated),
    fountainWished: Boolean(raw.fountainWished),
    ferrymanTalked: Boolean(raw.ferrymanTalked),
    saffronFound: Boolean(raw.saffronFound),
    spiceDelivered: Boolean(raw.spiceDelivered),
    weaverTalked: Boolean(raw.weaverTalked),
    astronomerTalked: Boolean(raw.astronomerTalked),
    caveWindDone: Boolean(raw.caveWindDone),
    caveLightDone: Boolean(raw.caveLightDone),
    caveRewardClaimed: Boolean(raw.caveRewardClaimed),
    pendingCavePostcardRoute: raw.pendingCavePostcardRoute ?? null,
    caveChallengeActive: Boolean(raw.caveChallengeActive),
    caveActiveWish: raw.caveActiveWish ?? null,
    caveNeedWish: Boolean(raw.caveNeedWish),
    caveRingsCleared: Array.isArray(raw.caveRingsCleared) ? raw.caveRingsCleared : [],
    mirror1Step: raw.mirror1Step ?? 0,
    mirror2Step: raw.mirror2Step ?? 0,
    muralDiscovered: Boolean(raw.muralDiscovered),
    cameraYaw: raw.cameraYaw,
    cameraPitch: raw.cameraPitch,
    finaleChoice: raw.finaleChoice ?? null,
    combatMode: raw.combatMode ?? 'scimitar',
    banditsDefeated: raw.banditsDefeated ?? 0,
    sentinelsDefeated: raw.sentinelsDefeated ?? 0,
    shadowBossDefeated: Boolean(raw.shadowBossDefeated),
    storyVersion: 2,
    banditRoadCleared: Boolean(raw.banditRoadCleared) || (raw.storyStage ?? 0) >= 2,
    roadClearedVia: raw.roadClearedVia ?? null,
    banditLeaderDefeated: Boolean(raw.banditLeaderDefeated),
    royalDateDone: Boolean(raw.royalDateDone),
    dateRingsCleared: Array.isArray(raw.dateRingsCleared) ? raw.dateRingsCleared : [],
    heistTriggered: Boolean(raw.heistTriggered) || (raw.storyStage ?? 0) >= 5,
    heistCluesFound: Array.isArray(raw.heistCluesFound) ? raw.heistCluesFound : [],
    lampStolen: raw.lampStolen ?? false,
    dayPrepDone: Boolean(raw.dayPrepDone),
    nightPrepDone: Boolean(raw.nightPrepDone),
    sundialHour: raw.sundialHour,
    palaceGateBreached: Boolean(raw.palaceGateBreached) || (raw.storyStage ?? 0) >= 5,
    palaceRoutesDone: Array.isArray(raw.palaceRoutesDone) ? raw.palaceRoutesDone : [],
    princessCoopDone: Boolean(raw.princessCoopDone),
    coopPlan: raw.coopPlan ?? null,
    princessRescued: Boolean(raw.princessRescued),
    threeLampsSolved: Boolean(raw.threeLampsSolved) || (raw.storyStage ?? 0) >= 5,
    colossusDefeated: Boolean(raw.colossusDefeated),
    bossPhase: raw.bossPhase ?? 0,
    finaleSeen: Boolean(raw.finaleSeen),
    unlockedPostcards: Array.isArray(raw.unlockedPostcards) ? raw.unlockedPostcards : [],
    fateTreeVisited: Array.isArray(raw.fateTreeVisited) ? raw.fateTreeVisited : [],
    hasRoyalBadge: Boolean(raw.hasRoyalBadge),
    hasStarToken: Boolean(raw.hasStarToken),
    ruinsSecretOpen: Boolean(raw.ruinsSecretOpen),
    skyIslandsVisited: Boolean(raw.skyIslandsVisited)
  };

  // Legacy players who already finished the game get the finale postcard set.
  if (storyStage >= STORY_STAGE.FINALE && data.unlockedPostcards!.length === 0) {
    data.unlockedPostcards = ['p1_fountain', 'p2_cave_wind', 'p8_finale'];
  }
  return data;
}

export function hasSaveData(): boolean {
  try {
    return window.localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadSaveData(): SaveData | null {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (!parsed || parsed.version !== 1) return null;
    return migrateSaveData(parsed);
  } catch {
    return null;
  }
}

export function writeSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify({ ...data, storyVersion: 2, version: 1 }));
  } catch {
    // Ignore storage quota / private mode failures gracefully
  }
}

export function clearSaveData(): void {
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore
  }
}
