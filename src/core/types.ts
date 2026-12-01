import type { CombatSkillSlot } from './combatSkills';
import type { DialogueSpeaker } from './dialoguePortraits';
import * as THREE from 'three';
import type { ProceduralAudio } from './audio';
import type { InputController } from './input';
import type { MinimapState, WorldPin } from '../world/Minimap';
import type { TimeMood } from '../world/SkyAndAtmosphere';

/**
 * Chapter cards shown in the story atlas. `ch3c_date`, `ch3d_heist` and
 * `ch4a_ruins` were added for the 12-step main quest expansion. The original
 * `ch4` / `ch5` ids are kept unchanged so existing HTML dropdown entries and
 * localStorage bookmarks keep working.
 */
export type ChapterId =
  | 'ch1'
  | 'ch2'
  | 'ch3a'
  | 'ch3b'
  | 'ch3c_date'
  | 'ch3d_heist'
  | 'ch4a_ruins'
  | 'ch4'
  | 'ch5';

export interface ChapterMeta {
  id: ChapterId;
  tag: string;
  title: string;
  quote: string;
  backdrop: string;
}

export const CHAPTER_METAS: Record<ChapterId, ChapterMeta> = {
  ch1: {
    id: 'ch1',
    tag: '第一境 · 暮色集市',
    title: '阿格拉巴喷泉广场',
    quote: '“故事从飘满香料味、水光潋滟与飞鸟掠影的砂岩广场开始。”',
    backdrop: './scenes/scene_ch1_dusk_bazaar.jpg'
  },
  ch2: {
    id: 'ch2',
    tag: '第二境 · 秘宝狮窟',
    title: '绿洲沙丘与奇迹狮窟',
    quote: '“穿过东方椰林绿洲与巨狮石门，旧油灯静候在金币山巅。”',
    backdrop: './scenes/scene_ch2_treasure_cave.jpg'
  },
  ch3a: {
    id: 'ch3a',
    tag: '第三境 · 月光露台',
    title: '星夜露台与神灯苏醒',
    quote: '“擦去千年铜锈，紫蓝星雾中的灯神将赐予你真丝披风与飞毯。”',
    backdrop: './scenes/scene_ch3_rooftop_genie.jpg'
  },
  ch3b: {
    id: 'ch3b',
    tag: '自由巡游 · 星海天穹',
    title: '魔毯翱翔千夜城邦',
    quote: '“随时召唤飞毯腾空而起，穿过高空光环，俯瞰整片沙漠绿洲。”',
    backdrop: './scenes/scene_ch3_magic_carpet_sky.jpg'
  },
  ch3c_date: {
    id: 'ch3c_date',
    tag: '第三幕 · 星夜奇缘',
    title: '南阳台赴约 · 双人魔毯夜游',
    quote: '“她踏上飞毯的一瞬，整座城邦的星子都为你们让开了路。”',
    backdrop: './scenes/scene_ch3_magic_carpet_sky.jpg'
  },
  ch3d_heist: {
    id: 'ch3d_heist',
    tag: '第三幕 · 新灯换旧灯',
    title: '黑夜追踪 · 神灯失窃',
    quote: '“紫烟从集市北口升起，那盏旧油灯换来的，是整个城邦的噩梦。”',
    backdrop: './scenes/scene_ch4b_cliff_palace_heist.jpg'
  },
  ch4a_ruins: {
    id: 'ch4a_ruins',
    tag: '第四幕 · 古城星象',
    title: '半埋神庙与星象日晷',
    quote: '“白昼的黄沙之下藏着星图，只有拨动日晷的人才能在夜里看见路。”',
    backdrop: './scenes/scene_ch4a_sunset_palace.jpg'
  },
  ch4: {
    id: 'ch4',
    tag: '第四境 · 王宫圣殿',
    title: '大理石王宫智夺神灯',
    quote: '“用星夜安眠草或机智周旋，从魔法师手中夺回神灯。”',
    backdrop: './scenes/scene_ch4b_cliff_palace_heist.jpg'
  },
  ch5: {
    id: 'ch5',
    tag: '第五境 · 破晓露台',
    title: '晨曦海景与最后的愿望',
    quote: '“并肩坐在白玉长椅上，看破晓金光染红天际与星辰。”',
    backdrop: './scenes/scene_ch5_dawn_finale.jpg'
  }
};

export interface WishCardOption {
  id: string;
  title: string;
  description: string;
  done?: boolean;
  recommended?: boolean;
  statusTag?: string;
  unavailableReason?: string;
}

export interface QuestInfo {
  id: string;
  category: 'main' | 'side';
  title: string;
  description: string;
  targetX: number;
  targetZ: number;
  current: number;
  target: number;
  completed: boolean;
  rewardText: string;
}

export type CombatMode = 'scimitar' | 'unarmed' | 'magic';

export interface InventoryState {
  shards: number;
  maxShards: number;
  ringsCleared: number;
  maxRings: number;
  gold: number;
  level: number;
  hp: number;
  maxHp: number;
  combatMode: CombatMode;
  skillCooldowns?: Record<CombatSkillSlot, number>;
  activeBoss?: { name: string; hp: number; maxHp: number } | null;
  hasRing: boolean;
  hasLamp: boolean;
  hasHerb: boolean;
  hasCape: boolean;
  hasCarpet: boolean;
  flying: boolean;
  carpetLanding: boolean;
  sprinting: boolean;
  stamina: number;
  mood: TimeMood;
  timeLabel: string;
  clockPhase?: 'day' | 'night';
  /** 0..12 expanded main-story stage */
  storyStage?: number;
  /** "新灯换旧灯" night heist in progress (lamp stolen) */
  heistActive?: boolean;
  /** Dual-passenger royal date flight in progress */
  dateFlightActive?: boolean;
  /** Royal delivery badge currently carried */
  hasRoyalBadge?: boolean;
}

export interface CavePostcardOptions {
  justCompleted: 'wind' | 'light';
  windDone: boolean;
  lightDone: boolean;
  onRetryWish: () => void;
  onContinueTerrace: () => void;
  onExportPostcard: () => void;
}

/* ------------------------------------------------------------------ *
 * 星象日晷 · 昼夜切换弹窗
 * ------------------------------------------------------------------ */
export interface SundialOption {
  id: 'day' | 'night';
  hour: number;
  title: string;
  description: string;
  statusTag?: string;
  done?: boolean;
  disabled?: boolean;
}

export interface SundialModalOptions {
  currentLabel: string;
  dayPrepared: boolean;
  nightPrepared: boolean;
  options: SundialOption[];
  onSelect: (id: 'day' | 'night') => void;
  onClose: () => void;
}

/* ------------------------------------------------------------------ *
 * 星夜命运树 · 节点回溯面板
 * ------------------------------------------------------------------ */
export interface FateBranch {
  id: string;
  label: string;
  done: boolean;
  detail: string;
}

export interface FateNode {
  id: 'A' | 'B' | 'C';
  title: string;
  subtitle: string;
  branches: FateBranch[];
  unlocked: boolean;
}

export interface FateTreeOptions {
  stage: number;
  stageLabel: string;
  nodes: FateNode[];
  onReplay: (nodeId: string, branchId: string) => void;
  onOpenGallery: () => void;
  onClose: () => void;
}

/* ------------------------------------------------------------------ *
 * 旅途明信片图鉴（8 张）
 * ------------------------------------------------------------------ */
export interface PostcardInfo {
  id: string;
  index: number;
  title: string;
  caption: string;
  image: string;
  stamp: string;
  unlocked: boolean;
}

export interface PostcardGalleryOptions {
  postcards: PostcardInfo[];
  unlockedCount: number;
  onExport: (id: string) => void;
  onClose: () => void;
}

export interface GameUI {
  setQuest: (chapterLabel: string, questText: string, distanceText?: string) => void;
  showSubtitle: (text: string, durationMs?: number, speaker?: DialogueSpeaker) => void;
  setInteractPrompt: (label: string | null) => void;
  showRubOverlay: (visible: boolean, percent?: number) => void;
  showWishModal: (options: WishCardOption[], onSelect: (id: string) => void, isCaveWish?: boolean) => void;
  hideWishModal: () => void;
  showCavePostcardModal: (opts: CavePostcardOptions) => void;
  hideCavePostcardModal: () => void;
  isCaveModalOpen?: () => boolean;
  showStoryModal: (onContinue: () => void) => void;
  showFinaleModal: (
    choices: WishCardOption[],
    onSelect: (id: string) => void,
    onExportPostcard: () => void,
    onReplay: () => void
  ) => void;
  hideFinaleModal: () => void;
  /** 星象日晷：白昼 / 星夜切换（m8_day_night） */
  showSundialModal: (opts: SundialModalOptions) => void;
  hideSundialModal: () => void;
  /** 星夜命运树：检查点 A/B/C 分支完成度与无损重玩 */
  showFateTreeModal: (opts: FateTreeOptions) => void;
  hideFateTreeModal: () => void;
  /** 8 张旅途明信片图鉴 */
  showPostcardGallery: (opts: PostcardGalleryOptions) => void;
  hidePostcardGallery: () => void;
  /** 轻量横幅提醒（解锁明信片 / 获得腰牌等） */
  showToast?: (text: string, kind?: 'info' | 'unlock' | 'warn') => void;
  updateHudState: (inv: InventoryState, mapState: MinimapState) => void;
  captureScreenshot?: () => string;
  flashDamage?: () => void;
  goToChapter: (id: ChapterId) => void;
}

export interface OpenWorldController {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  getPins: () => WorldPin[];
  getQuests: () => { quests: QuestInfo[]; trackedId: string };
  trackQuest: (id: string) => void;
  saveNow: () => void;
  resetProgress: () => void;
  skipTimeHours: (deltaHours: number) => void;
  fastTravelTo: (pinId: string) => void;
  jumpToChapterBeat: (id: ChapterId) => void;
  enterCaveTrial: () => void;
  startCaveReplayCheckpoint: () => void;
  toggleCarpetFlight: () => void;
  triggerAttack: () => void;
  cycleCombatMode: (modeIndex?: number) => CombatMode;
  cycleMood: () => TimeMood;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
  /** 打开【拨动星辰时钟】昼夜面板 */
  openSundialPanel: () => void;
  /** 直接切换昼夜（面板回调 / 快捷键） */
  setDayNight: (phase: 'day' | 'night') => void;
  /** 打开【星夜命运树】 */
  openFateTree: () => void;
  /** 打开 8 张旅途明信片图鉴 */
  openPostcardGallery: () => void;
  /** 从命运树检查点无损重玩 */
  replayCheckpoint: (nodeId: string, branchId: string) => void;
  getStoryStage: () => number;
}

export interface ChapterContext {
  input: InputController;
  audio: ProceduralAudio;
  ui: GameUI;
  state: {
    hasRoyalOutfit: boolean;
    useSavedGame?: boolean;
    entryMode?: 'story' | 'saved' | 'cave_trial' | 'landmark';
  };
}

export interface ChapterInstance {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}
