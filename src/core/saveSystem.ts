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
  finaleChoice?: 'free_genie' | 'bless_city' | null;
  combatMode?: 'scimitar' | 'unarmed' | 'magic';
  banditsDefeated?: number;
  sentinelsDefeated?: number;
  shadowBossDefeated?: boolean;
}

const SAVE_KEY = 'aladdin_openworld_save_v1';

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
    const parsed = JSON.parse(raw) as SaveData;
    if (!parsed || parsed.version !== 1 || !parsed.playerPos) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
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
