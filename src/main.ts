import { COMBAT_SKILLS, COMBAT_SKILL_SLOTS } from './core/combatSkills';
import { QuestBoard } from './core/questBoard';
import { dialoguePortrait } from './core/dialoguePortraits';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ProceduralAudio } from './core/audio';
import { InputController } from './core/input';
import { ENTRY_MODEL_NAMES } from './core/modelManifest';
import { preloadGameAssets, type PreloadProgress } from './core/preloader';
import { hasSaveData } from './core/saveSystem';
import { ALL_TEXTURE_URLS } from './core/textureManifest';
import {
  CHAPTER_METAS,
  type CavePostcardOptions,
  type ChapterContext,
  type ChapterId,
  type FateTreeOptions,
  type GameUI,
  type InventoryState,
  type OpenWorldController,
  type PostcardGalleryOptions,
  type SundialModalOptions,
  type WishCardOption
} from './core/types';
import { WorldMapRenderer, type MinimapState } from './world/Minimap';
import { createOpenWorld, WORLD_PINS } from './world/OpenWorld';
import type { WorldPostProcessing } from './world/WorldPostProcessing';
import { setupIntroSplash } from './intro';
import { setupTitleBackdrop } from './titleBackdrop';

// 启动片头：尽早开跑，别等 Three.js 初始化
setupIntroSplash();
// 标题页动态背景（惰性加载，片头退场后才开始）
setupTitleBackdrop();

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'default',
  preserveDrawingBuffer: false
});
const isCompactViewport =
  window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) <= 768;
const maxDeviceDpr = Math.min(window.devicePixelRatio || 1, isCompactViewport ? 1.25 : 1.5);
let currentDpr = maxDeviceDpr;
renderer.setPixelRatio(currentDpr);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

function createWorldEnvironment(): THREE.WebGLRenderTarget {
  const generator = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  try {
    return generator.fromScene(room, 0.04);
  } finally {
    room.dispose();
    generator.dispose();
  }
}

let worldEnvironment = createWorldEnvironment();

const input = new InputController(canvas);
const audio = new ProceduralAudio();

// DOM refs
const titleScreen = document.getElementById('title-screen')!;
const btnContinueSave = document.getElementById('btn-continue-save')!;
const loadingScreen = document.getElementById('loading-screen')!;
const loadingBg = document.getElementById('loading-bg')!;
const loadingTag = document.getElementById('loading-chapter-tag')!;
const loadingTitle = document.getElementById('loading-title')!;
const loadingQuote = document.getElementById('loading-quote')!;
const loadingBar = document.getElementById('loading-bar')!;
const loadingLampThumb = document.getElementById('loading-lamp-thumb') as HTMLImageElement;
const loadingPercent = document.getElementById('loading-percent')!;
const btnLoadingHome = document.getElementById('btn-loading-home')!;
const assetLoadingScreen = document.getElementById('asset-loading-screen')!;
const assetLoadingBar = document.getElementById('asset-loading-bar')!;
const assetLoadingLampThumb = document.getElementById('asset-loading-lamp-thumb') as HTMLImageElement;
const assetLoadingPercent = document.getElementById('asset-loading-percent')!;
const assetLoadingDetail = document.getElementById('asset-loading-detail')!;

const hud = document.getElementById('hud')!;
const hudQuestCard = document.getElementById('hud-quest-card')!;
const hudChapter = document.getElementById('hud-chapter')!;
const hudQuest = document.getElementById('hud-quest')!;
const hudSubhint = document.getElementById('hud-subhint')!;
const btnClock = document.getElementById('btn-clock')!;
const clockIcon = document.getElementById('clock-icon')!;
const clockLabel = document.getElementById('clock-label')!;
const hudTools = document.getElementById('hud-tools') as HTMLDetailsElement;
const btnQuests = document.getElementById('btn-quests')!;
const btnMap = document.getElementById('btn-map')!;
const minimapWrap = document.getElementById('minimap-wrap')!;
const btnTitleLandscape = document.getElementById('btn-title-landscape')!;
const btnTitleFullscreen = document.getElementById('btn-title-fullscreen')!;
const titleLandscapeLabel = btnTitleLandscape.querySelector('.title-util-label')!;
const titleFullscreenLabel = btnTitleFullscreen.querySelector('.title-util-label')!;
const btnTitleShare = document.getElementById('btn-title-share')!;
const btnLandscape = document.getElementById('btn-landscape')!;
const btnFullscreen = document.getElementById('btn-fullscreen')!;
const btnZen = document.getElementById('btn-zen')!;
const btnZenExit = document.getElementById('btn-zen-exit')!;
const btnShare = document.getElementById('btn-share')!;
const btnSave = document.getElementById('btn-save')!;
const btnAudio = document.getElementById('btn-audio')!;
const btnPostEffects = document.getElementById('btn-post-effects') as HTMLButtonElement;
const audioIcon = document.getElementById('btn-audio-icon')!;
const btnHome = document.getElementById('btn-home')!;
const chapterDropdown = document.getElementById('chapter-dropdown')!;
const chapterDropdownBtn = document.getElementById('chapter-dropdown-btn')!;
const chapterDropdownLabel = document.getElementById('chapter-dropdown-label')!;
const chapterDropdownMenu = document.getElementById('chapter-dropdown-menu')!;
const chapterDropdownItems = Array.from(chapterDropdownMenu.querySelectorAll<HTMLButtonElement>('.dd-item'));
const interactPrompt = document.getElementById('interact-prompt')!;
const interactLabel = document.getElementById('interact-label')!;
const subtitleBar = document.getElementById('subtitle-bar')!;
const subtitleText = document.getElementById('subtitle-text')!;
const subtitlePortrait = document.getElementById('subtitle-portrait')!;
const subtitleSpeaker = document.getElementById('subtitle-speaker')!;

const invLevel = document.getElementById('inv-level')!;
const invGold = document.getElementById('inv-gold')!;
const invShards = document.getElementById('inv-shards')!;
const invRings = document.getElementById('inv-rings')!;
const chipLamp = document.getElementById('chip-lamp')!;
const chipRing = document.getElementById('chip-ring')!;

const joyTouchZone = document.getElementById('joy-touch-zone')!;
const touchJoystick = document.getElementById('touch-joystick')!;
const joyKnob = document.getElementById('joy-knob') as HTMLImageElement;
const damageFlash = document.getElementById('damage-flash')!;
const hudHpFill = document.getElementById('hud-hp-fill')!;
const hudHpText = document.getElementById('hud-hp-text')!;
const hudBossBar = document.getElementById('hud-boss-bar')!;
const hudBossName = document.getElementById('hud-boss-name')!;
const hudBossHpText = document.getElementById('hud-boss-hp-text')!;
const hudBossFill = document.getElementById('hud-boss-fill')!;
const touchActions = document.getElementById('touch-actions')!;
const btnCombatMode = document.getElementById('btn-combat-mode')!;
const combatModeBadge = document.getElementById('combat-mode-badge')!;
const weaponIcon = document.getElementById('weapon-icon') as HTMLImageElement;
const hudQuestWrap = document.getElementById('hud-quest-wrap')!;
const hudQuestToggle = document.getElementById('hud-quest-toggle')!;
const btnTouchDescend = document.getElementById('btn-touch-descend')!;
const btnTouchCarpet = document.getElementById('btn-touch-carpet')!;
const tagTouchCarpet = document.getElementById('tag-touch-carpet')!;
const btnTouchAttack = document.getElementById('btn-touch-attack')!;
const skillButtons = COMBAT_SKILL_SLOTS.map((slot) => {
  const button = document.getElementById(`btn-skill-${slot}`) as HTMLButtonElement;
  return {
    slot,
    button,
    label: button.querySelector<HTMLElement>('.action-tag')!,
    count: button.querySelector<HTMLElement>('.skill-cooldown')!
  };
});
const btnTouchJump = document.getElementById('btn-touch-jump')!;
const tagTouchJump = document.getElementById('tag-touch-jump')!;
const btnTouchInteract = document.getElementById('btn-touch-interact')!;

const questBoardModal = document.getElementById('quest-board-modal')!;
const btnCloseQb = document.getElementById('btn-close-qb')!;

const mapModal = document.getElementById('map-modal')!;
const btnCloseMap = document.getElementById('btn-close-map')!;
const fastTravelList = document.getElementById('fast-travel-list')!;
const mapStatShards = document.getElementById('map-stat-shards')!;
const mapStatZone = document.getElementById('map-stat-zone')!;
const miniCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const fullCanvas = document.getElementById('fullmap-canvas') as HTMLCanvasElement;
const mapRenderer = new WorldMapRenderer(miniCanvas, fullCanvas);

const rubOverlay = document.getElementById('rub-overlay')!;
const rubProgressFill = document.getElementById('rub-progress-fill')!;
const rubPercentText = document.getElementById('rub-percent-text')!;
const wishModal = document.getElementById('wish-modal')!;
const wishGrid = document.getElementById('wish-cards-grid')!;
const storyModal = document.getElementById('story-modal')!;
const btnStoryContinue = document.getElementById('btn-story-continue')!;
const cavePostcardModal = document.getElementById('cave-postcard-modal')!;
const cavePcEyebrow = document.getElementById('cave-pc-eyebrow')!;
const cavePcTitle = document.getElementById('cave-pc-title')!;
const cavePcSub = document.getElementById('cave-pc-sub')!;
const caveResonanceBadge = document.getElementById('cave-resonance-badge')!;
const cavePostcardGrid = document.getElementById('cave-postcard-grid')!;
const caveActionsRow = cavePostcardModal.querySelector('.finale-actions')!;
const btnCaveRetryWish = document.getElementById('btn-cave-retry-wish')!;
const btnCaveContinue = document.getElementById('btn-cave-continue')!;
const btnCaveExport = document.getElementById('btn-cave-export')!;
const finaleModal = document.getElementById('finale-modal')!;
const finaleChoices = document.getElementById('finale-choices')!;
const finaleNote = document.getElementById('finale-note')!;
const finaleActions = document.getElementById('finale-actions')!;
const btnSavePostcard = document.getElementById('btn-save-postcard')!;
const btnReplay = document.getElementById('btn-replay')!;
const portraitLandscapeModal = document.getElementById('portrait-landscape-modal')!;
const btnPortraitClose = document.getElementById('btn-portrait-close')!;
const btnPortraitGoLandscape = document.getElementById('btn-portrait-go-landscape')!;
const btnPortraitDismiss = document.getElementById('btn-portrait-dismiss')!;

// Expanded main-quest UI: star dial, fate tree, postcard gallery, toasts
const sundialModal = document.getElementById('sundial-modal')!;
const sundialGrid = document.getElementById('sundial-grid')!;
const sundialCurrent = document.getElementById('sundial-current')!;
const btnCloseSundial = document.getElementById('btn-close-sundial')!;
const btnCloseSundialFoot = document.getElementById('btn-close-sundial-foot')!;
const fateTreeModal = document.getElementById('fate-tree-modal')!;
const fateNodes = document.getElementById('fate-nodes')!;
const fateStageLabel = document.getElementById('fate-stage-label')!;
const fateStageCount = document.getElementById('fate-stage-count')!;
const fateProgressFill = document.getElementById('fate-progress-fill')!;
const btnCloseFateTree = document.getElementById('btn-close-fate-tree')!;
const btnCloseFateTreeFoot = document.getElementById('btn-close-fate-tree-foot')!;
const btnFateGallery = document.getElementById('btn-fate-gallery')!;
const postcardGalleryModal = document.getElementById('postcard-gallery-modal')!;
const postcardGrid = document.getElementById('postcard-grid')!;
const galleryCount = document.getElementById('gallery-count')!;
const btnCloseGallery = document.getElementById('btn-close-gallery')!;
const btnCloseGalleryFoot = document.getElementById('btn-close-gallery-foot')!;
const toastLayer = document.getElementById('toast-layer')!;
const btnFateTree = document.getElementById('btn-fate-tree')!;
const btnPostcards = document.getElementById('btn-postcards')!;
const btnOpenSundial = document.getElementById('btn-open-sundial')!;
const hudRoyalBadge = document.getElementById('hud-royal-badge')!;

let subtitleTimer: number | null = null;
let activeWorld: OpenWorldController | null = null;
let worldRenderState: 'idle' | 'pending' | 'playing' = 'idle';
let graphicsContextLost = false;
let worldPostProcessing: WorldPostProcessing | null = null;
let lastMapState: MinimapState | null = null;
let loadToken = 0;
let lastClockPhase: 'day' | 'night' = 'day';
let portraitPromptDismissed = false;
let hoveredMapPinId: string | null = null;
let sundialCloseHandler: (() => void) | null = null;
let fateTreeCloseHandler: (() => void) | null = null;
let galleryCloseHandler: (() => void) | null = null;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 10 -> "10:00", 23.5 -> "23:30" */
function formatClockHour(hour: number): string {
  const totalMinutes = Math.max(0, Math.round(hour * 60));
  const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

function captureCanvasDataUrl(): string {
  if (activeWorld) drawWorld(activeWorld, 0);
  return canvas.toDataURL('image/png');
}

function drawWorld(world: OpenWorldController, dt: number): void {
  if (worldPostProcessing) {
    try {
      worldPostProcessing.render(world.scene, world.camera, dt);
      return;
    } catch (error) {
      disablePostEffects();
      console.warn('Could not render enhanced graphics', error);
    }
  }
  renderer.render(world.scene, world.camera);
}

function disablePostEffects(): void {
  worldPostProcessing?.dispose();
  worldPostProcessing = null;
  btnPostEffects.classList.remove('active');
  btnPostEffects.setAttribute('aria-pressed', 'false');
}

const gameState: ChapterContext['state'] = {
  hasRoyalOutfit: false,
  useSavedGame: false
};

function refreshContinueButton(): void {
  btnContinueSave.classList.toggle('hidden', !hasSaveData());
}

const ui: GameUI = {
  setQuest(chapterLabel: string, questText: string, distanceText?: string) {
    hudChapter.textContent = chapterLabel;
    hudQuest.textContent = questText;
    if (distanceText) hudSubhint.textContent = distanceText;
  },
  showSubtitle(text: string, durationMs = 3600, speaker) {
    const portrait = speaker ? dialoguePortrait(speaker) : undefined;
    subtitleBar.classList.toggle('has-speaker', Boolean(portrait));
    subtitlePortrait.classList.toggle('hidden', !portrait);
    subtitleSpeaker.classList.toggle('hidden', !portrait);
    subtitleSpeaker.textContent = portrait?.name ?? '';
    if (portrait) subtitlePortrait.style.setProperty('--portrait-position', portrait.position);
    subtitleText.textContent = portrait ? text.replace(/^[^：]{1,24}：(?=“)/, '') : text;
    subtitleBar.classList.remove('hidden');
    if (subtitleTimer !== null) window.clearTimeout(subtitleTimer);
    subtitleTimer = window.setTimeout(() => {
      subtitleBar.classList.add('hidden');
    }, durationMs);
  },
  setInteractPrompt(label: string | null) {
    if (!label) {
      interactPrompt.classList.add('hidden');
      btnTouchInteract.classList.add('hidden');
      return;
    }
    interactLabel.textContent = label;
    interactPrompt.classList.remove('hidden');
    btnTouchInteract.classList.remove('hidden');
  },
  showRubOverlay(visible: boolean, percent = 0) {
    if (!visible) {
      rubOverlay.classList.add('hidden');
      return;
    }
    rubOverlay.classList.remove('hidden');
    rubProgressFill.style.width = `${percent}%`;
    rubPercentText.textContent = `${percent}%`;
  },
  showWishModal(options: WishCardOption[], onSelect: (id: string) => void, isCaveWish = false) {
    wishModal.dataset.caveWish = isCaveWish ? '1' : '0';
    wishGrid.innerHTML = '';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.className = `wish-card-btn${opt.done ? ' done' : ''}${opt.recommended ? ' recommended' : ''}`;
      const tagHtml = opt.statusTag
        ? `<span class="wish-status-tag${opt.done ? ' is-done' : opt.recommended ? ' is-rec' : ''}">${opt.statusTag}</span>`
        : '';
      btn.innerHTML = `<div class="wish-card-head"><h4>${opt.title}</h4>${tagHtml}</div><p>${opt.description}</p>`;
      btn.onclick = () => onSelect(opt.id);
      wishGrid.appendChild(btn);
    }
    wishModal.classList.remove('hidden');
    syncModalInputLock();
  },
  hideWishModal() {
    wishModal.classList.add('hidden');
    wishModal.dataset.caveWish = '0';
    syncModalInputLock();
  },
  showCavePostcardModal(opts: CavePostcardOptions) {
    const doneCount = (opts.windDone ? 1 : 0) + (opts.lightDone ? 1 : 0);
    const bothDone = opts.windDone && opts.lightDone;
    cavePcEyebrow.textContent = bothDone
      ? '✦ 奇迹狮窟 · 双线全亮（2/2）'
      : `✦ 奇迹狮窟 · 旅途明信片（${doneCount}/2）`;
    cavePcTitle.textContent =
      opts.justCompleted === 'wind'
        ? `✦ 借风而行：你从狮首眼眶飞出了洞窟！（${doneCount}/2）`
        : `✦ 借光引路：你走出了秘宝密室！（${doneCount}/2）`;
    cavePcSub.textContent = bothDone
      ? '风铃与壁画的秘密已在心中连成一线！可前往月光露台继续主线，也可随时回灯重温。'
      : opts.windDone
      ? '自由飞毯已认你为主人！另一条未探索的「借光」路线仍待尝试，点击下方即可回灯换愿。'
      : '自由飞毯已认你为主人！另一条未探索的「借风」路线仍待尝试，点击下方即可回灯换愿。';
    caveResonanceBadge.classList.toggle('hidden', !bothDone);
    cavePostcardGrid.innerHTML = `
      <div class="pc-slot${opts.windDone ? '' : ' locked'}">
        <div class="pc-img-wrap">
          <img src="./ui/postcard_wind.jpg" alt="风之路" />
          <span class="pc-tag">${opts.windDone ? '✔ 已通关 · 借风之路' : '✧ 未探索 · 借风线索'}</span>
        </div>
        <div class="pc-slot-body">
          <h4>${opts.windDone ? '飞毯掠过狮首与旧风铃' : '未探索 · 乘风高飞出口'}</h4>
          <p>${
            opts.windDone
              ? '乘上升气流穿过高环飞出狮首眼眶，俯瞰阿格拉巴夜市，旧风铃唤醒了灯神的半句旋律。'
              : '操作线索：洞口高窗风幕涌动，回灯前向灯神「借一阵风」，驾飞毯穿过两道高空光环即可冲出。'
          }</p>
        </div>
      </div>
      <div class="pc-slot${opts.lightDone ? '' : ' locked'}">
        <div class="pc-img-wrap">
          <img src="./ui/postcard_light.jpg" alt="光之路" />
          <span class="pc-tag">${opts.lightDone ? '✔ 已通关 · 借光之路' : '✧ 未探索 · 借光线索'}</span>
        </div>
        <div class="pc-slot-body">
          <h4>${opts.lightDone ? '青铜古镜与自由灯神壁画' : '未探索 · 古镜光束密道'}</h4>
          <p>${
            opts.lightDone
              ? '转动两面铜镜点亮月牙石阶，发现壁画中未戴金镯前的灯神，手里正握着相同的风铃。'
              : '操作线索：底座旁立有青铜古镜，回灯前求灯神「照亮藏起来的路」，校准铜镜即可开启侧门。'
          }</p>
        </div>
      </div>
    `;

    if (bothDone) {
      btnCaveContinue.textContent = '✦ 前往月光露台（继续主线）';
      btnCaveContinue.className = 'btn-primary btn-highlight';
      btnCaveRetryWish.textContent = '✦ 回灯重温双愿';
      btnCaveRetryWish.className = 'btn-secondary';
      caveActionsRow.append(btnCaveContinue, btnCaveRetryWish, btnCaveExport);
    } else {
      btnCaveRetryWish.textContent = opts.windDone ? '✦ 试试借光' : '✦ 试试借风';
      btnCaveRetryWish.className = 'btn-primary btn-highlight';
      btnCaveContinue.textContent = '先去月光露台';
      btnCaveContinue.className = 'btn-secondary';
      caveActionsRow.append(btnCaveRetryWish, btnCaveContinue, btnCaveExport);
    }

    btnCaveRetryWish.onclick = () => {
      cavePostcardModal.classList.add('hidden');
      syncModalInputLock();
      opts.onRetryWish();
    };
    btnCaveContinue.onclick = () => {
      cavePostcardModal.classList.add('hidden');
      syncModalInputLock();
      opts.onContinueTerrace();
    };
    btnCaveExport.onclick = opts.onExportPostcard;
    cavePostcardModal.classList.remove('hidden');
    syncModalInputLock();
  },
  hideCavePostcardModal() {
    cavePostcardModal.classList.add('hidden');
    syncModalInputLock();
  },
  isCaveModalOpen() {
    return isCaveModalInputLocked();
  },
  showStoryModal(onContinue: () => void) {
    storyModal.classList.remove('hidden');
    btnStoryContinue.onclick = () => {
      storyModal.classList.add('hidden');
      onContinue();
    };
  },
  showFinaleModal(
    choices: WishCardOption[],
    onSelect: (id: string) => void,
    onExportPostcard: () => void,
    onReplay: () => void
  ) {
    finaleChoices.innerHTML = '';
    finaleChoices.classList.remove('hidden');
    finaleActions.classList.add('hidden');
    finaleNote.textContent = '';
    finaleNote.classList.add('hidden');
    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wish-card-btn';
      btn.textContent = ch.title;
      if (ch.unavailableReason) btn.setAttribute('aria-disabled', 'true');
      btn.onclick = () => {
        finaleNote.textContent = ch.unavailableReason ?? ch.description;
        finaleNote.classList.remove('hidden');
        if (ch.unavailableReason) return;
        finaleChoices.classList.add('hidden');
        finaleActions.classList.remove('hidden');
        onSelect(ch.id);
      };
      finaleChoices.appendChild(btn);
    }
    btnSavePostcard.onclick = onExportPostcard;
    btnReplay.onclick = onReplay;
    finaleModal.classList.remove('hidden');
  },
  hideFinaleModal() {
    finaleModal.classList.add('hidden');
  },
  showSundialModal(opts: SundialModalOptions) {
    sundialCurrent.textContent = `当前：${opts.currentLabel}`;
    sundialGrid.innerHTML = '';
    for (const opt of opts.options) {
      const prepared = opt.id === 'day' ? opts.dayPrepared : opts.nightPrepared;
      const disabled = opt.disabled === true;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `sundial-option${opt.done ? ' done' : ''}${disabled ? ' disabled' : ''}${
        prepared ? ' is-prepared' : ''
      }`;
      card.dataset.sundialId = opt.id;
      card.disabled = disabled;
      card.setAttribute('aria-pressed', opt.done ? 'true' : 'false');
      const tagHtml = opt.statusTag
        ? `<span class="wish-status-tag${opt.done ? ' is-done' : ''}">${escapeHtml(opt.statusTag)}</span>`
        : '';
      card.innerHTML = `
        <span class="sundial-option-glyph" aria-hidden="true">${opt.id === 'day' ? '☀' : '✦'}</span>
        <span class="sundial-option-title">${escapeHtml(opt.title)}</span>
        <span class="sundial-option-hour">${formatClockHour(opt.hour)}</span>
        <span class="sundial-option-desc">${escapeHtml(opt.description)}</span>
        <span class="sundial-option-foot">${tagHtml}${
          opt.done
            ? '<span class="sundial-done-mark">✔ 已拨动</span>'
            : '<span class="sundial-done-mark is-todo">✧ 待拨动</span>'
        }</span>
      `;
      card.onclick = () => {
        if (disabled) return;
        sundialModal.classList.add('hidden');
        sundialCloseHandler = null;
        syncModalInputLock();
        opts.onSelect(opt.id);
      };
      sundialGrid.appendChild(card);
    }
    sundialCloseHandler = opts.onClose;
    btnCloseSundial.onclick = dismissSundialModal;
    btnCloseSundialFoot.onclick = dismissSundialModal;
    sundialModal.classList.remove('hidden');
    syncModalInputLock();
  },
  hideSundialModal() {
    sundialModal.classList.add('hidden');
    sundialCloseHandler = null;
    syncModalInputLock();
  },
  showFateTreeModal(opts: FateTreeOptions) {
    const stage = Math.max(0, Math.min(12, Math.round(opts.stage)));
    fateStageLabel.textContent = opts.stageLabel;
    fateStageCount.textContent = `${stage} / 12`;
    fateProgressFill.style.width = `${(stage / 12) * 100}%`;
    fateNodes.innerHTML = '';
    for (const node of opts.nodes) {
      const nodeEl = document.createElement('div');
      nodeEl.className = `fate-node${node.unlocked ? '' : ' locked'}`;
      nodeEl.dataset.nodeId = node.id;
      const branchesHtml = node.branches
        .map(
          (branch) => `
            <div class="fate-branch${branch.done ? ' is-done' : ''}">
              <div class="fate-branch-info">
                <span class="fate-branch-label">${branch.done ? '✔ ' : '✧ '}${escapeHtml(branch.label)}</span>
                <span class="fate-branch-detail">${escapeHtml(branch.detail)}</span>
              </div>
              <button class="fate-replay-btn" type="button" data-branch-id="${escapeHtml(branch.id)}"${
                node.unlocked ? '' : ' disabled'
              }>↺ 无损重玩</button>
            </div>`
        )
        .join('');
      nodeEl.innerHTML = `
        <div class="fate-node-head">
          <span class="fate-node-badge" aria-hidden="true">${node.id}</span>
          <div class="fate-node-titles">
            <h3 class="fate-node-title">${escapeHtml(node.title)}</h3>
            <p class="fate-node-subtitle">${escapeHtml(node.subtitle)}</p>
          </div>
          <span class="fate-node-state">${node.unlocked ? '已解锁' : '未解锁'}</span>
        </div>
        <div class="fate-branch-list">${branchesHtml}</div>
      `;
      for (const replayBtn of nodeEl.querySelectorAll<HTMLButtonElement>('.fate-replay-btn')) {
        replayBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!node.unlocked) return;
          const branchId = replayBtn.dataset.branchId;
          if (!branchId) return;
          opts.onReplay(node.id, branchId);
        });
      }
      fateNodes.appendChild(nodeEl);
    }
    fateTreeCloseHandler = opts.onClose;
    btnCloseFateTree.onclick = dismissFateTreeModal;
    btnCloseFateTreeFoot.onclick = dismissFateTreeModal;
    btnFateGallery.onclick = () => {
      ui.hideFateTreeModal();
      opts.onOpenGallery();
    };
    fateTreeModal.classList.remove('hidden');
    syncModalInputLock();
  },
  hideFateTreeModal() {
    fateTreeModal.classList.add('hidden');
    fateTreeCloseHandler = null;
    syncModalInputLock();
  },
  showPostcardGallery(opts: PostcardGalleryOptions) {
    const total = 8;
    const unlocked = Math.max(0, Math.min(total, Math.round(opts.unlockedCount)));
    galleryCount.textContent = `${unlocked} / ${total}`;
    postcardGrid.innerHTML = '';
    for (const pc of opts.postcards) {
      const card = document.createElement('div');
      card.className = `gallery-card${pc.unlocked ? '' : ' is-locked'}`;
      card.dataset.postcardId = pc.id;
      const imageSrc = pc.image ? pc.image : './ui/icon_star.png';
      const captionHtml = pc.unlocked ? `<p class="gallery-caption">${escapeHtml(pc.caption)}</p>` : '';
      const actionHtml = pc.unlocked
        ? `<button class="gallery-export-btn" type="button" data-postcard-id="${escapeHtml(pc.id)}">⤓ 导出明信片</button>`
        : '<span class="gallery-locked-hint">继续旅程以解锁</span>';
      card.innerHTML = `
        <div class="gallery-thumb">
          <img src="${escapeHtml(imageSrc)}" alt="${escapeHtml(pc.title)}" loading="lazy" draggable="false" />
          ${
            pc.unlocked
              ? ''
              : '<div class="gallery-lock" aria-hidden="true"><span class="gallery-lock-icon">🔒</span><span class="gallery-lock-text">未解锁</span></div>'
          }
          <span class="gallery-stamp">${escapeHtml(pc.stamp)}</span>
        </div>
        <div class="gallery-body">
          <span class="gallery-index">No.${String(pc.index).padStart(2, '0')} · ${pc.unlocked ? '已解锁' : '待解锁'}</span>
          <h3 class="gallery-title">${escapeHtml(pc.title)}</h3>
          ${captionHtml}
          ${actionHtml}
        </div>
      `;
      const exportBtn = card.querySelector<HTMLButtonElement>('.gallery-export-btn');
      exportBtn?.addEventListener('click', () => opts.onExport(pc.id));
      postcardGrid.appendChild(card);
    }
    galleryCloseHandler = opts.onClose;
    btnCloseGallery.onclick = dismissPostcardGallery;
    btnCloseGalleryFoot.onclick = dismissPostcardGallery;
    postcardGalleryModal.classList.remove('hidden');
    syncModalInputLock();
  },
  hidePostcardGallery() {
    postcardGalleryModal.classList.add('hidden');
    galleryCloseHandler = null;
    syncModalInputLock();
  },
  showToast(text: string, kind: 'info' | 'unlock' | 'warn' = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${kind}`;
    toast.setAttribute('role', 'status');
    toast.textContent = text;
    toastLayer.appendChild(toast);
    while (toastLayer.children.length > 4) {
      toastLayer.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      toast.classList.add('toast-out');
      window.setTimeout(() => toast.remove(), 340);
    }, 2600);
  },
  updateHudState(inv: InventoryState, mapState: MinimapState) {
    invLevel.textContent = `Lv.${inv.level}`;
    invGold.textContent = `${inv.gold}`;
    invShards.textContent = `${inv.shards}/${inv.maxShards}`;
    invRings.textContent = `${inv.ringsCleared}/${inv.maxRings}`;
    chipLamp.classList.toggle('locked', !inv.hasLamp);
    chipLamp.classList.toggle('stolen', inv.heistActive === true);
    chipRing.classList.toggle('locked', !inv.hasRing);
    hudRoyalBadge.classList.toggle('hidden', inv.hasRoyalBadge !== true);

    const hpPct = Math.max(0, Math.min(100, (inv.hp / Math.max(1, inv.maxHp)) * 100));
    hudHpFill.style.width = `${hpPct.toFixed(1)}%`;
    hudHpText.textContent = `${inv.hp}/${inv.maxHp}`;
    hudHpFill.classList.toggle('low', hpPct < 35);

    if (inv.activeBoss) {
      hudBossBar.classList.remove('hidden');
      hudBossName.textContent = inv.activeBoss.name;
      hudBossHpText.textContent = `${Math.round(inv.activeBoss.hp)}/${inv.activeBoss.maxHp}`;
      const bpct = Math.max(0, Math.min(100, (inv.activeBoss.hp / Math.max(1, inv.activeBoss.maxHp)) * 100));
      hudBossFill.style.width = `${bpct.toFixed(1)}%`;
    } else {
      hudBossBar.classList.add('hidden');
    }

    if (touchActions.classList.contains('is-flying') !== inv.flying) {
      touchActions.classList.toggle('is-flying', inv.flying);
      touchActions.setAttribute('aria-label', inv.flying ? '飞毯操作' : '地面操作');
      tagTouchJump.textContent = inv.flying ? '上升' : '跳跃';
      btnTouchJump.setAttribute('aria-label', tagTouchJump.textContent);
      btnTouchDescend.classList.toggle('hidden', !inv.flying);
      btnTouchAttack.classList.toggle('hidden', inv.flying);
      btnCombatMode.classList.toggle('hidden', inv.flying);
    }
    const carpetLabel = inv.carpetLanding ? '降落中' : inv.flying ? '降落' : '飞毯';
    if (tagTouchCarpet.textContent !== carpetLabel) {
      tagTouchCarpet.textContent = carpetLabel;
      btnTouchCarpet.setAttribute('aria-label', carpetLabel);
      btnTouchCarpet.title = `${carpetLabel}（G）`;
    }

    const modeNames = { scimitar: '弯刀', unarmed: '拳脚', magic: '秘法' };
    const modeIcons = { scimitar: './ui/btn_sword.png', unarmed: './ui/btn_fist.png', magic: './ui/btn_magic.png' };
    combatModeBadge.textContent = modeNames[inv.combatMode];
    weaponIcon.src = modeIcons[inv.combatMode];
    touchActions.dataset.combatMode = inv.combatMode;
    for (const { slot, button, label, count } of skillButtons) {
      const skill = COMBAT_SKILLS[inv.combatMode][slot];
      const remaining = Math.max(0, inv.skillCooldowns?.[slot] ?? 0);
      const seconds = Math.ceil(remaining);
      label.textContent = skill.name;
      count.textContent = seconds ? String(seconds) : '';
      button.style.setProperty('--cooldown-remaining', `${remaining / skill.cooldown * 100}%`);
      button.classList.toggle('is-cooling', remaining > 0);
      button.classList.toggle('hidden', inv.flying);
      button.setAttribute('aria-disabled', String(remaining > 0));
      button.setAttribute('aria-label', seconds ? `${skill.name}，冷却 ${seconds} 秒` : skill.name);
      button.title = `${skill.name} · ${skill.cooldown} 秒冷却（${slot === 'quick' ? 'U' : 'I'}）`;
    }

    clockLabel.textContent = inv.timeLabel;
    const phase = inv.clockPhase ?? 'day';
    if (phase !== lastClockPhase) {
      lastClockPhase = phase;
      clockIcon.dataset.art = phase === 'day' ? 'sun' : 'moon';
    }
    lastMapState = mapState;
    mapRenderer.renderMinimap(mapState);
    if (!mapModal.classList.contains('hidden')) {
      mapRenderer.renderFullMap(mapState, hoveredMapPinId);
      updateWorldMapMeta();
    }
  },
  captureScreenshot: captureCanvasDataUrl,
  flashDamage() {
    damageFlash.classList.remove('active');
    void damageFlash.offsetWidth;
    damageFlash.classList.add('active');
    window.setTimeout(() => damageFlash.classList.remove('active'), 360);
  },
  goToChapter(id: ChapterId) {
    void enterOpenWorld(id, false);
  }
};

const ctx: ChapterContext = {
  input,
  audio,
  ui,
  state: gameState
};

function dismissSundialModal(): void {
  const onClose = sundialCloseHandler;
  ui.hideSundialModal();
  onClose?.();
}

function dismissFateTreeModal(): void {
  const onClose = fateTreeCloseHandler;
  ui.hideFateTreeModal();
  onClose?.();
}

function dismissPostcardGallery(): void {
  const onClose = galleryCloseHandler;
  ui.hidePostcardGallery();
  onClose?.();
}

function isAnyNewUiModalOpen(): boolean {
  return (
    !sundialModal.classList.contains('hidden') ||
    !fateTreeModal.classList.contains('hidden') ||
    !postcardGalleryModal.classList.contains('hidden')
  );
}

function setProgress(pct: number, stageText = '正在构建阿格拉巴全境'): void {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  loadingBar.style.width = `${v}%`;
  loadingLampThumb.style.left = `${v}%`;
  loadingPercent.textContent = `${stageText} · ${v}%`;
}

interface PreloadWindow extends Window {
  __skipPreload?: boolean;
}

/** Hard ceiling for the asset stage: on a very slow link we fail open. */
const PRELOAD_WATCHDOG_MS = 60000;

let assetPreloadPromise: Promise<boolean> | null = null;

function isAssetPreloadSkipped(): boolean {
  return Boolean((window as PreloadWindow).__skipPreload);
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function updateAssetLoadingProgress(progress: PreloadProgress): void {
  const v = Math.max(0, Math.min(100, Math.round(progress.percent)));
  assetLoadingBar.style.width = `${v}%`;
  assetLoadingLampThumb.style.left = `${v}%`;
  assetLoadingPercent.textContent = `${progress.label} · ${v}%`;
  const bytes =
    progress.total > 0
      ? `${formatMegabytes(progress.loaded)} / ${formatMegabytes(progress.total)}`
      : formatMegabytes(progress.loaded);
  assetLoadingDetail.textContent = bytes;
}

/**
 * Prepare the opening scene and common textures before entering the world.
 * Region models stream through the regular model loader. Runs once per
 * page load; `window.__skipPreload = true` bypasses it for automated tests that
 * construct the world directly. Always resolves (fail-open): a broken preload
 * hands control back to the existing lazy-loading path instead of blocking.
 */
function preloadAssetsOnce(): Promise<boolean> {
  if (isAssetPreloadSkipped()) return Promise.resolve(false);
  if (assetPreloadPromise) return assetPreloadPromise;

  assetLoadingScreen.classList.remove('hidden');
  assetLoadingBar.style.width = '0%';
  assetLoadingLampThumb.style.left = '0%';
  assetLoadingPercent.textContent = '正在预载千夜资源 · 0%';
  assetLoadingDetail.textContent = `模型 0/${ENTRY_MODEL_NAMES.length} · 贴图 0/${ALL_TEXTURE_URLS.length}`;

  const abort = new AbortController();
  const watchdog = window.setTimeout(() => {
    abort.abort(new Error(`资源预载超过 ${PRELOAD_WATCHDOG_MS / 1000}s，回退到按需加载`));
  }, PRELOAD_WATCHDOG_MS);

  assetPreloadPromise = preloadGameAssets({
    models: ENTRY_MODEL_NAMES,
    images: ALL_TEXTURE_URLS,
    signal: abort.signal,
    onProgress: updateAssetLoadingProgress
  })
    .then((result) => {
      const imageFailures = result.failures.filter((failure) => failure.kind === 'image').length;
      assetLoadingBar.style.width = '100%';
      assetLoadingLampThumb.style.left = '100%';
      assetLoadingPercent.textContent = '资源就绪 · 100%';
      assetLoadingDetail.textContent = `${result.models.size} 个模型 · ${ALL_TEXTURE_URLS.length - imageFailures} 张贴图 · ${formatMegabytes(result.bytesDownloaded)} · ${(result.durationMs / 1000).toFixed(1)}s`;
      console.info('[preload] 资源预载完成', {
        models: result.models.size,
        bytes: result.bytesDownloaded,
        durationMs: Math.round(result.durationMs),
        failures: result.failures.length
      });
      if (result.failures.length > 0) {
        console.warn(
          `[preload] ${result.failures.length} 个资源预载失败，游戏照常启动（按需加载兜底）`,
          result.failures
        );
      }
      return true;
    })
    .catch((error: unknown) => {
      // Fail-open: even a catastrophic preload error must not block the game.
      console.warn('[preload] 资源预载异常，回退到按需加载', error);
      assetLoadingBar.style.width = '100%';
      assetLoadingLampThumb.style.left = '100%';
      assetLoadingPercent.textContent = '资源预载未完成 · 直接进入场景';
      return false;
    })
    .finally(() => {
      window.clearTimeout(watchdog);
      // Keep the completed rail readable for a beat, then reveal world build.
      window.setTimeout(() => assetLoadingScreen.classList.add('hidden'), 280);
    });

  return assetPreloadPromise;
}

function setMapHoverPin(pinId: string | null): void {
  if (hoveredMapPinId === pinId) return;
  hoveredMapPinId = pinId;
  for (const card of fastTravelList.querySelectorAll<HTMLButtonElement>('.ft-btn')) {
    card.classList.toggle('is-hovered', card.dataset.pinId === pinId);
  }
  if (lastMapState && !mapModal.classList.contains('hidden')) {
    mapRenderer.renderFullMap(lastMapState, hoveredMapPinId);
  }
}

function updateWorldMapMeta(): void {
  if (!lastMapState) return;
  const collected = lastMapState.shards.filter((s) => s.collected).length;
  const total = lastMapState.shards.length || 12;
  mapStatShards.textContent = `${collected}/${total}`;

  let nearestId = WORLD_PINS[0]?.id ?? '';
  let nearestLabel = WORLD_PINS[0]?.label ?? '集市喷泉';
  let nearestDist = Infinity;

  for (const pin of WORLD_PINS) {
    const d = Math.round(Math.hypot(lastMapState.playerX - pin.x, lastMapState.playerZ - pin.z));
    if (d < nearestDist) {
      nearestDist = d;
      nearestId = pin.id;
      nearestLabel = pin.label;
    }
    const distEl = fastTravelList.querySelector<HTMLElement>(`[data-pin-dist="${pin.id}"]`);
    if (distEl) {
      distEl.textContent = d < 24 ? '当前所在' : `距 ${d}m`;
    }
  }

  mapStatZone.textContent = nearestLabel;
  for (const card of fastTravelList.querySelectorAll<HTMLButtonElement>('.ft-btn')) {
    card.classList.toggle('is-here', card.dataset.pinId === nearestId && nearestDist < 28);
  }
}

function closeWorldMap(): void {
  hoveredMapPinId = null;
  for (const card of fastTravelList.querySelectorAll<HTMLButtonElement>('.ft-btn')) {
    card.classList.remove('is-hovered');
  }
  mapModal.classList.add('hidden');
}

function populateFastTravelList(): void {
  fastTravelList.innerHTML = '';
  for (const pin of WORLD_PINS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ft-btn';
    btn.dataset.pinId = pin.id;
    btn.style.setProperty('--pin-color', pin.color);
    btn.innerHTML = `
      <img class="ft-bg" src="${pin.image}" alt="${pin.label}" loading="eager" />
      <span class="ft-scrim" aria-hidden="true"></span>
      <span class="ft-content">
        <span class="ft-row-top">
          <strong class="ft-name"><i class="ft-gem"></i>${pin.label}</strong>
          <span class="ft-dist" data-pin-dist="${pin.id}">距 --m</span>
        </span>
        <span class="ft-row-bot">
          <span class="ft-sub">${pin.sublabel}</span>
          <span class="ft-go">瞬移 ▸</span>
        </span>
      </span>
    `;
    btn.addEventListener('pointerenter', () => setMapHoverPin(pin.id));
    btn.addEventListener('pointerleave', () => {
      if (hoveredMapPinId === pin.id) setMapHoverPin(null);
    });
    btn.onclick = () => {
      activeWorld?.fastTravelTo(pin.id);
      closeWorldMap();
    };
    fastTravelList.appendChild(btn);
  }
}

function syncDropdownSelection(id: ChapterId): void {
  for (const item of chapterDropdownItems) {
    const match = item.dataset.chapter === id;
    item.classList.toggle('active', match);
    if (match) chapterDropdownLabel.textContent = item.textContent?.trim() ?? id;
  }
}


function showGraphicsRecovery(): void {
  hud.classList.add('hidden');
  loadingScreen.classList.remove('hidden');
  setProgress(98, '正在恢复图形连接');
  btnLoadingHome.classList.remove('hidden');
}

function showWorldLoadError(error: unknown): void {
  console.error('Failed to run OpenWorld:', error);
  worldRenderState = 'idle';
  hud.classList.add('hidden');
  loadingScreen.classList.remove('hidden');
  loadingPercent.textContent = '场景加载失败，请返回标题页重试';
  btnLoadingHome.classList.remove('hidden');
  syncPortraitPrompt();
}

async function enterOpenWorld(
  id: ChapterId,
  fromSaved = false,
  mode: 'story' | 'saved' | 'cave_trial' | 'landmark' = fromSaved ? 'saved' : 'story'
): Promise<void> {
  const token = ++loadToken;
  const meta = CHAPTER_METAS[id];

  worldRenderState = 'idle';
  audio.unlock();
  titleScreen.classList.add('hidden');
  hud.classList.add('hidden');
  portraitLandscapeModal.classList.add('hidden');
  btnLoadingHome.classList.add('hidden');

  // --- Phase 1: preload entry models and shared textures (skippable for tests) ---
  // Runs before any world geometry exists, so the asset cost lands on the asset
  // overlay below instead of streaming in mid-play. Fail-open, never throws.
  await preloadAssetsOnce();
  if (token !== loadToken) return;

  loadingScreen.classList.remove('hidden');
  loadingBg.style.backgroundImage = `url('${meta.backdrop}')`;
  loadingTag.textContent = mode === 'saved' ? '读取存档 · 阿格拉巴' : meta.tag;
  loadingTitle.textContent = mode === 'saved' ? '欢迎回到星夜城邦' : meta.title;
  loadingQuote.textContent = meta.quote;
  setProgress(10, '正在准备开放世界');

  ui.hideWishModal();
  ui.hideCavePostcardModal();
  ui.hideFinaleModal();
  ui.hideSundialModal();
  ui.hideFateTreeModal();
  ui.hidePostcardGallery();
  ui.showRubOverlay(false);
  portraitLandscapeModal.classList.add('hidden');
  mapModal.classList.add('hidden');
  questBoard.close(false);
  subtitleBar.classList.add('hidden');

  if (mode === 'saved' && activeWorld) {
    activeWorld.dispose();
    activeWorld = null;
  }

  // When launching Cave Trial or Landmark from Title Screen, hydrate any existing save first so main progress is never wiped
  const hydrateExistingSave = mode === 'saved' || ((mode === 'cave_trial' || mode === 'landmark') && hasSaveData());
  gameState.useSavedGame = hydrateExistingSave;
  gameState.entryMode = mode;

  try {
    if (!activeWorld) {
      const world = await createOpenWorld(ctx, (pct, label) => {
        if (token === loadToken) {
          setProgress(10 + pct * 0.85, label);
        }
      });
      if (token !== loadToken) {
        world.dispose();
        return;
      }
      world.scene.environment = worldEnvironment.texture;
      world.scene.environmentIntensity = 0.28;
      activeWorld = world;
    }
    setProgress(95, '正在定位角色与视野');
    if (mode === 'cave_trial') {
      activeWorld.enterCaveTrial();
      syncDropdownSelection('ch2');
    } else if (mode !== 'saved') {
      activeWorld.jumpToChapterBeat(id);
      syncDropdownSelection(id);
    }
    resizeViewport();

    setProgress(98, '正在绘制首帧画面');
    // Give the loading label a paint before the render driver submits the first frame.
    requestAnimationFrame(() => {
      if (token !== loadToken) return;
      worldRenderState = 'pending';
      if (graphicsContextLost) showGraphicsRecovery();
    });
  } catch (error) {
    if (token === loadToken) showWorldLoadError(error);
  }
}

// --- Bind Title & HUD Events ---
populateFastTravelList();
refreshContinueButton();

btnPostEffects.disabled = !renderer.extensions.has('EXT_color_buffer_float');
btnPostEffects.addEventListener('click', async () => {
  if (worldPostProcessing) {
    disablePostEffects();
    return;
  }
  btnPostEffects.disabled = true;
  try {
    const { WorldPostProcessing } = await import('./world/WorldPostProcessing');
    if (graphicsContextLost) return;
    worldPostProcessing = new WorldPostProcessing(renderer);
    btnPostEffects.classList.add('active');
    btnPostEffects.setAttribute('aria-pressed', 'true');
  } catch (error) {
    console.warn('Could not start enhanced graphics', error);
  } finally {
    btnPostEffects.disabled = !renderer.extensions.has('EXT_color_buffer_float');
  }
});

btnContinueSave.addEventListener('click', () => {
  void enterOpenWorld('ch1', true, 'saved');
});

document.getElementById('btn-start-game')!.addEventListener('click', () => {
  void enterOpenWorld('ch1', false, 'story');
});

document.getElementById('btn-quick-cave')!.addEventListener('click', () => {
  void enterOpenWorld('ch2', false, 'cave_trial');
});

document.querySelectorAll<HTMLButtonElement>('.landmark-orb-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ch = btn.dataset.chapter as ChapterId | undefined;
    if (ch) void enterOpenWorld(ch, false, ch === 'ch2' ? 'cave_trial' : 'landmark');
  });
});

chapterDropdownBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = !chapterDropdownMenu.classList.contains('hidden');
  chapterDropdownMenu.classList.toggle('hidden', isOpen);
  chapterDropdownBtn.setAttribute('aria-expanded', String(!isOpen));
});

for (const item of chapterDropdownItems) {
  item.addEventListener('click', () => {
    const ch = item.dataset.chapter as ChapterId | undefined;
    chapterDropdownMenu.classList.add('hidden');
    chapterDropdownBtn.setAttribute('aria-expanded', 'false');
    if (ch) {
      syncDropdownSelection(ch);
      activeWorld?.jumpToChapterBeat(ch);
    }
  });
}

document.addEventListener('pointerdown', (e) => {
  const target = e.target as Element;
  if (!hudTools.contains(target)) hudTools.open = false;
  if (!chapterDropdown.contains(target)) {
    chapterDropdownMenu.classList.add('hidden');
    chapterDropdownBtn.setAttribute('aria-expanded', 'false');
  }
});

hudTools.addEventListener('click', (event) => {
  if ((event.target as Element).closest('.hud-tools-grid button')) hudTools.open = false;
});

btnClock.addEventListener('click', () => {
  activeWorld?.skipTimeHours(4);
});

const questBoard = new QuestBoard(questBoardModal, (id) => {
  if (activeWorld?.getQuests().trackedId !== id) activeWorld?.trackQuest(id);
  closeQuestBoard();
});
function openQuestBoard(): void {
  if (!activeWorld) return;
  const { quests, trackedId } = activeWorld.getQuests();
  const map = lastMapState;
  questBoard.open(quests, trackedId, {
    playerX: map?.playerX,
    playerZ: map?.playerZ,
    shards: map ? map.shards.filter((shard) => shard.collected).length : undefined,
    maxShards: map?.shards.length
  });
  syncModalInputLock();
}
function closeQuestBoard(): void {
  questBoard.close();
  syncModalInputLock();
}
hudQuestCard.addEventListener('click', openQuestBoard);
hudQuestToggle.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  const collapsed = hudQuestWrap.classList.toggle('collapsed');
  hudQuestToggle.setAttribute('aria-expanded', String(!collapsed));
  hudQuestToggle.setAttribute('aria-label', collapsed ? '展开当前任务' : '收起当前任务');
});
btnQuests.addEventListener('click', openQuestBoard);
btnCloseQb.addEventListener('click', closeQuestBoard);
questBoardModal.addEventListener('click', (event) => {
  if (event.target === questBoardModal && !questBoard.dismissList()) closeQuestBoard();
});

btnSave.addEventListener('click', () => activeWorld?.saveNow());

// Expanded main-quest panels: fate tree / postcard gallery / star dial
btnFateTree.addEventListener('click', () => {
  if (!activeWorld) return;
  activeWorld.openFateTree?.();
});
btnPostcards.addEventListener('click', () => {
  if (!activeWorld) return;
  activeWorld.openPostcardGallery?.();
});
btnOpenSundial.addEventListener('click', () => {
  closeWorldMap();
  activeWorld?.openSundialPanel?.();
});

function openWorldMap(): void {
  hoveredMapPinId = null;
  updateWorldMapMeta();
  if (lastMapState) mapRenderer.renderFullMap(lastMapState, null);
  mapModal.classList.remove('hidden');
}

function getFullMapCanvasUV(e: PointerEvent | MouseEvent): [number, number] {
  const rect = fullCanvas.getBoundingClientRect();
  const u = input.forceLandscapeRotated ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width;
  const v = input.forceLandscapeRotated ? (rect.right - e.clientX) / rect.width : (e.clientY - rect.top) / rect.height;
  return [u, v];
}

minimapWrap.addEventListener('click', openWorldMap);
btnMap.addEventListener('click', openWorldMap);
btnCloseMap.addEventListener('click', closeWorldMap);
mapModal.addEventListener('click', (e) => {
  if (e.target === mapModal) closeWorldMap();
});

fullCanvas.addEventListener('pointermove', (e) => {
  const [u, v] = getFullMapCanvasUV(e);
  const pin = mapRenderer.hitTestFullMapPin(u, v, WORLD_PINS);
  fullCanvas.style.cursor = pin ? 'pointer' : 'default';
  setMapHoverPin(pin ? pin.id : null);
});
fullCanvas.addEventListener('pointerleave', () => {
  fullCanvas.style.cursor = 'default';
  setMapHoverPin(null);
});
fullCanvas.addEventListener('click', (e) => {
  const [u, v] = getFullMapCanvasUV(e);
  const pin = mapRenderer.hitTestFullMapPin(u, v, WORLD_PINS);
  if (pin) {
    activeWorld?.fastTravelTo(pin.id);
    closeWorldMap();
  }
});

btnAudio.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  audioIcon.dataset.art = muted ? 'muted' : 'audio';
  btnAudio.setAttribute('aria-pressed', String(muted));
  btnAudio.classList.toggle('muted', muted);
});

async function shareGameLink(): Promise<void> {
  const url = `${window.location.origin}${window.location.pathname}`;
  const title = '阿拉丁：星夜神灯 · 3D 开放世界';
  const text = '来阿格拉巴乘魔毯探险！点开链接就能直接在浏览器里玩：';
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch {
      // Fall through to clipboard copy when share sheet is dismissed or unsupported
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    ui.showSubtitle(`✦ 已复制分享链接：${url}`, 3200);
    btnTitleShare.textContent = '✓ 已复制游戏链接';
    window.setTimeout(() => {
      btnTitleShare.textContent = '🔗 分享给好友';
    }, 2400);
  } catch {
    ui.showSubtitle(`✦ 请复制浏览器地址栏分享：${url}`, 4000);
  }
}

btnShare.addEventListener('click', () => void shareGameLink());
btnTitleShare.addEventListener('click', () => void shareGameLink());

function getDocFullscreenElement(): Element | null {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return document.fullscreenElement || doc.webkitFullscreenElement || null;
}

function getLogicalViewport(): { w: number; h: number; forced: boolean } {
  const isPortrait = window.innerHeight > window.innerWidth;
  if (!isPortrait && document.body.classList.contains('force-landscape')) {
    document.body.classList.remove('force-landscape');
  }
  const forced = document.body.classList.contains('force-landscape') && isPortrait;
  return {
    w: forced ? window.innerHeight : window.innerWidth,
    h: forced ? window.innerWidth : window.innerHeight,
    forced
  };
}

function syncDisplayModeButtons(): void {
  const fsActive = Boolean(getDocFullscreenElement()) || document.body.classList.contains('immersive-fs');
  const forceLand = document.body.classList.contains('force-landscape');
  const isLandscape = window.innerWidth > window.innerHeight || forceLand;

  btnFullscreen.classList.toggle('active', fsActive);
  btnTitleFullscreen.classList.toggle('active', fsActive);
  titleFullscreenLabel.textContent = fsActive ? '退出全屏' : '全屏游玩';

  btnLandscape.classList.toggle('active', forceLand || window.innerWidth > window.innerHeight);
  btnTitleLandscape.classList.toggle('active', isLandscape);
  titleLandscapeLabel.textContent = forceLand ? '恢复竖屏' : isLandscape ? '横屏已开启' : '横屏模式';
}

function syncPortraitPrompt(): void {
  const isPortrait = window.innerHeight > window.innerWidth && !document.body.classList.contains('force-landscape');
  const isLoading = !loadingScreen.classList.contains('hidden') || !assetLoadingScreen.classList.contains('hidden');
  const shouldShow = isPortrait && !portraitPromptDismissed && !isLoading;
  portraitLandscapeModal.classList.toggle('hidden', !shouldShow);
}

function dismissPortraitPrompt(): void {
  portraitPromptDismissed = true;
  portraitLandscapeModal.classList.add('hidden');
}

async function enterFullscreenLandscapeFromPrompt(): Promise<void> {
  dismissPortraitPrompt();
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  const orient = screen.orientation as ScreenOrientation & {
    lock?: (o: string) => Promise<void>;
  };

  let enteredFs = Boolean(getDocFullscreenElement());
  if (!enteredFs) {
    try {
      if (root.requestFullscreen) {
        await withTimeout(root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions), 350);
        enteredFs = Boolean(getDocFullscreenElement());
      } else if (root.webkitRequestFullscreen) {
        await Promise.resolve(root.webkitRequestFullscreen());
        enteredFs = Boolean(getDocFullscreenElement());
      }
    } catch {
      enteredFs = false;
    }
  }
  if (!enteredFs) {
    document.body.classList.add('immersive-fs');
    window.scrollTo(0, 1);
  }

  let lockedNatively = false;
  if (window.innerHeight > window.innerWidth) {
    try {
      if (orient?.lock) {
        await withTimeout(orient.lock('landscape'), 300);
        lockedNatively = window.innerWidth > window.innerHeight;
      }
    } catch {
      lockedNatively = false;
    }
  }
  if ((!lockedNatively || window.innerHeight >= window.innerWidth) && window.innerHeight > window.innerWidth) {
    document.body.classList.add('force-landscape');
  }

  resizeViewport();
  ui.showSubtitle('✦ 已开启全屏横屏视野！', 2800);
}

function resizeViewport(): void {
  const { w, h, forced } = getLogicalViewport();
  input.forceLandscapeRotated = forced;
  renderer.setSize(w, h, false);
  if (activeWorld) {
    activeWorld.camera.aspect = w / h;
    activeWorld.camera.updateProjectionMatrix();
  }
  syncDisplayModeButtons();
  syncPortraitPrompt();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function toggleFullscreen(): Promise<void> {
  const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  if (getDocFullscreenElement()) {
    try {
      if (document.exitFullscreen) await withTimeout(document.exitFullscreen(), 350);
      else if (doc.webkitExitFullscreen) await Promise.resolve(doc.webkitExitFullscreen());
    } catch {
      // Ignore exit errors
    }
    document.body.classList.remove('immersive-fs');
    resizeViewport();
    return;
  }

  let enteredNative = false;
  try {
    if (root.requestFullscreen) {
      await withTimeout(root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions), 350);
      enteredNative = Boolean(getDocFullscreenElement());
    } else if (root.webkitRequestFullscreen) {
      await Promise.resolve(root.webkitRequestFullscreen());
      enteredNative = Boolean(getDocFullscreenElement());
    }
  } catch {
    enteredNative = false;
  }

  if (!enteredNative) {
    const next = !document.body.classList.contains('immersive-fs');
    document.body.classList.toggle('immersive-fs', next);
    window.scrollTo(0, 1);
    if (next) {
      ui.showSubtitle('✦ 已开启沉浸视界（iOS 浏览器点分享「添加到主屏幕」可全屏无地址栏）', 3600);
    }
  } else {
    ui.showSubtitle('✦ 已进入全屏沉浸模式（再次点击全屏按钮或按 Esc 退出）', 2600);
  }
  resizeViewport();
}

async function toggleLandscapeMode(): Promise<void> {
  const orient = screen.orientation as ScreenOrientation & {
    lock?: (o: string) => Promise<void>;
    unlock?: () => void;
  };

  if (document.body.classList.contains('force-landscape')) {
    document.body.classList.remove('force-landscape');
    try {
      orient?.unlock?.();
    } catch {
      // Ignore unsupported unlock
    }
    resizeViewport();
    ui.showSubtitle('✦ 已恢复默认竖屏视角', 2200);
    return;
  }

  if (window.innerHeight > window.innerWidth) {
    // Attempt native orientation lock quickly where supported (Android Chrome in fullscreen)
    let lockedNatively = false;
    try {
      const root = document.documentElement;
      if (!getDocFullscreenElement() && root.requestFullscreen) {
        await withTimeout(root.requestFullscreen(), 300);
      }
      if (orient?.lock) {
        await withTimeout(orient.lock('landscape'), 300);
        lockedNatively = window.innerWidth > window.innerHeight;
      }
    } catch {
      lockedNatively = false;
    }

    if (!lockedNatively || window.innerHeight >= window.innerWidth) {
      document.body.classList.add('force-landscape');
      ui.showSubtitle('✦ 已切换横屏宽视野模式（横握手机体验更佳，再点横屏按钮恢复）', 3200);
    } else {
      ui.showSubtitle('✦ 已切换至原生横屏全屏模式', 2600);
    }
    resizeViewport();
    return;
  }

  ui.showSubtitle('✦ 当前已处于横屏宽视野，点击全屏按钮可切换全屏沉浸模式', 2600);
  syncDisplayModeButtons();
}

function setZenMode(active: boolean): void {
  document.body.classList.toggle('zen-mode', active);
  btnZen.classList.toggle('active', active);
  btnZenExit.classList.toggle('hidden', !active);
}

btnFullscreen.addEventListener('click', () => void toggleFullscreen());
btnTitleFullscreen.addEventListener('click', () => void toggleFullscreen());
btnLandscape.addEventListener('click', () => void toggleLandscapeMode());
btnTitleLandscape.addEventListener('click', () => void toggleLandscapeMode());
btnZen.addEventListener('click', () => setZenMode(!document.body.classList.contains('zen-mode')));
btnZenExit.addEventListener('click', () => setZenMode(false));
btnPortraitClose.addEventListener('click', dismissPortraitPrompt);
btnPortraitDismiss.addEventListener('click', dismissPortraitPrompt);
portraitLandscapeModal.addEventListener('click', (e) => {
  if (e.target === portraitLandscapeModal) dismissPortraitPrompt();
});
btnPortraitGoLandscape.addEventListener('click', () => void enterFullscreenLandscapeFromPrompt());

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (isTypingTarget(e.target)) return;
  if (e.code === 'Escape') {
    if (!sundialModal.classList.contains('hidden')) {
      dismissSundialModal();
      return;
    }
    if (!fateTreeModal.classList.contains('hidden')) {
      dismissFateTreeModal();
      return;
    }
    if (!postcardGalleryModal.classList.contains('hidden')) {
      dismissPostcardGallery();
      return;
    }
    if (!mapModal.classList.contains('hidden')) {
      closeWorldMap();
      return;
    }
    if (!questBoardModal.classList.contains('hidden')) {
      if (!questBoard.dismissList()) closeQuestBoard();
      return;
    }
  }
  if (e.code === 'KeyM' && !hud.classList.contains('hidden') && titleScreen.classList.contains('hidden')) {
    if (isAnyNewUiModalOpen()) return;
    if (!mapModal.classList.contains('hidden')) {
      closeWorldMap();
    } else if (questBoardModal.classList.contains('hidden')) {
      openWorldMap();
    }
    return;
  }
  if (e.code === 'KeyG' && !hud.classList.contains('hidden')) {
    e.preventDefault();
    if (!mapModal.classList.contains('hidden') || !questBoardModal.classList.contains('hidden')) {
      ui.showSubtitle('请先关闭当前面板，再操作飞毯。', 2400);
    } else {
      activeWorld?.toggleCarpetFlight();
    }
    return;
  }
  const newUiModalOpen = isAnyNewUiModalOpen();
  // F = fate tree, P = postcard gallery. Fullscreen stays reachable on Shift+F
  // because bare F is now the fate-tree shortcut (was the fullscreen key).
  if (e.code === 'KeyF' && !hud.classList.contains('hidden')) {
    if (e.shiftKey) {
      void toggleFullscreen();
    } else if (!fateTreeModal.classList.contains('hidden')) {
      dismissFateTreeModal();
    } else if (!newUiModalOpen) {
      activeWorld?.openFateTree?.();
    }
  } else if (e.code === 'KeyP' && !hud.classList.contains('hidden')) {
    if (!postcardGalleryModal.classList.contains('hidden')) {
      dismissPostcardGallery();
    } else if (!newUiModalOpen) {
      activeWorld?.openPostcardGallery?.();
    }
  } else if (e.code === 'KeyH' && !hud.classList.contains('hidden')) {
    setZenMode(!document.body.classList.contains('zen-mode'));
  }
});

function returnToTitle(): void {
  ++loadToken;
  worldRenderState = 'idle';
  setZenMode(false);
  refreshContinueButton();
  audio.stopAmbient();
  audio.stopVoice();
  hud.classList.add('hidden');
  loadingScreen.classList.add('hidden');
  closeWorldMap();
  questBoard.close(false);
  wishModal.classList.add('hidden');
  wishModal.dataset.caveWish = '0';
  cavePostcardModal.classList.add('hidden');
  ui.hideSundialModal();
  ui.hideFateTreeModal();
  ui.hidePostcardGallery();
  syncModalInputLock();
  titleScreen.classList.remove('hidden');
  syncPortraitPrompt();
}

btnHome.addEventListener('click', () => {
  activeWorld?.saveNow();
  returnToTitle();
});

btnLoadingHome.addEventListener('click', () => {
  activeWorld?.dispose();
  activeWorld = null;
  returnToTitle();
});

// Honor-of-Kings Dynamic Floating Virtual Joystick:
// - Visual disc clamps inward so it stays visible inside the touch zone.
// - Input origin is ALWAYS the true initial touch point (zero drift on edge taps).
// - All held touch controls track their own pointerId so multi-touch never cross-resets.
let joyPointerId: number | null = null;
let descendPointerId: number | null = null;
let jumpPointerId: number | null = null;
let joyOriginX = 0;
let joyOriginY = 0;
const JOY_DEADZONE = 0.18;

function isCaveModalInputLocked(): boolean {
  const caveWishOpen = !wishModal.classList.contains('hidden') && wishModal.dataset.caveWish === '1';
  const postcardOpen = !cavePostcardModal.classList.contains('hidden');
  return caveWishOpen || postcardOpen || isAnyNewUiModalOpen();
}

function syncModalInputLock(): void {
  const locked = isCaveModalInputLocked() || !questBoardModal.classList.contains('hidden');
  input.setWorldInputLocked(locked);
  if (locked) {
    joyPointerId = null;
    descendPointerId = null;
    jumpPointerId = null;
    touchJoystick.classList.remove('is-active');
    touchJoystick.style.transform = 'translate(0px, 0px)';
    joyKnob.style.transform = 'translate(0px, 0px)';
  }
}

function updateJoystickFromPointer(clientX: number, clientY: number): void {
  const rect = touchJoystick.getBoundingClientRect();
  const maxR = Math.max(44, Math.min(rect.width, rect.height) * 0.42);
  const sdx = clientX - joyOriginX;
  const sdy = clientY - joyOriginY;
  const dx = input.forceLandscapeRotated ? sdy : sdx;
  const dy = input.forceLandscapeRotated ? -sdx : sdy;
  const dist = Math.hypot(dx, dy);

  let visX = dx;
  let visY = dy;
  if (dist > maxR) {
    visX = (dx / dist) * maxR;
    visY = (dy / dist) * maxR;
  }
  joyKnob.style.transform = `translate(${visX}px, ${visY}px)`;

  const rawMag = Math.min(1, dist / maxR);
  if (rawMag <= JOY_DEADZONE || dist < 1e-4) {
    input.setJoystickVector(0, 0);
    return;
  }
  const norm = (rawMag - JOY_DEADZONE) / (1 - JOY_DEADZONE);
  const curved = Math.pow(norm, 1.45);
  input.setJoystickVector((dx / dist) * curved, (dy / dist) * curved);
}

joyTouchZone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  if (joyPointerId !== null || e.pointerId === descendPointerId || e.pointerId === jumpPointerId) return;
  joyPointerId = e.pointerId;
  try {
    joyTouchZone.setPointerCapture(e.pointerId);
  } catch {
    // Ignore synthetic/non-active pointer capture failures
  }

  // Clamp only the visual disc inside the zone; keep raw contact as input zero point.
  touchJoystick.style.transform = 'translate(0px, 0px)';
  const restRect = touchJoystick.getBoundingClientRect();
  const zoneRect = joyTouchZone.getBoundingClientRect();
  const padX = restRect.width * 0.5 + 4;
  const padY = restRect.height * 0.5 + 4;
  const targetX = Math.max(zoneRect.left + padX, Math.min(zoneRect.right - padX, e.clientX));
  const targetY = Math.max(zoneRect.top + padY, Math.min(zoneRect.bottom - padY, e.clientY));
  const sdx = targetX - (restRect.left + restRect.width * 0.5);
  const sdy = targetY - (restRect.top + restRect.height * 0.5);
  const tx = input.forceLandscapeRotated ? sdy : sdx;
  const ty = input.forceLandscapeRotated ? -sdx : sdy;
  touchJoystick.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
  touchJoystick.classList.add('is-active');

  joyOriginX = e.clientX;
  joyOriginY = e.clientY;
  updateJoystickFromPointer(e.clientX, e.clientY);
});

joyTouchZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointerId) return;
  e.preventDefault();
  updateJoystickFromPointer(e.clientX, e.clientY);
});

const resetJoy = (e: PointerEvent) => {
  if (joyPointerId === null || e.pointerId !== joyPointerId) return;
  joyPointerId = null;
  touchJoystick.classList.remove('is-active');
  touchJoystick.style.transform = 'translate(0px, 0px)';
  joyKnob.style.transform = 'translate(0px, 0px)';
  input.setJoystickVector(0, 0);
};
joyTouchZone.addEventListener('pointerup', resetJoy);
joyTouchZone.addEventListener('pointercancel', resetJoy);
joyTouchZone.addEventListener('lostpointercapture', resetJoy);
window.addEventListener('pointerup', resetJoy);
window.addEventListener('pointercancel', resetJoy);

btnCombatMode.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  input.queueSwitchCombatMode('next');
});

btnTouchAttack.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  input.queueAttack();
});

for (const { button, slot } of skillButtons) {
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (button.getAttribute('aria-disabled') === 'true') return;
    input.queueAttack(slot);
  });
  button.addEventListener('click', (e) => {
    if (e.detail === 0 && button.getAttribute('aria-disabled') !== 'true') input.queueAttack(slot);
  });
}

btnTouchCarpet.addEventListener('click', (event) => {
  event.stopPropagation();
  if (!hud.classList.contains('hidden')) activeWorld?.toggleCarpetFlight();
});

btnTouchDescend.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  if (descendPointerId === null) {
    descendPointerId = e.pointerId;
    try {
      btnTouchDescend.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  }
  input.descendHeld = true;
});
const releaseDescend = (e: PointerEvent) => {
  if (descendPointerId === null || e.pointerId !== descendPointerId) return;
  descendPointerId = null;
  input.descendHeld = false;
};
btnTouchDescend.addEventListener('pointerup', releaseDescend);
btnTouchDescend.addEventListener('pointercancel', releaseDescend);
btnTouchDescend.addEventListener('lostpointercapture', releaseDescend);
window.addEventListener('pointerup', releaseDescend);
window.addEventListener('pointercancel', releaseDescend);

btnTouchJump.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  if (jumpPointerId === null) {
    jumpPointerId = e.pointerId;
    try {
      btnTouchJump.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures.
    }
  }
  input.queueJump();
  input.ascendHeld = true;
});

function releaseJump(e: PointerEvent): void {
  if (e.pointerId !== jumpPointerId) return;
  jumpPointerId = null;
  input.ascendHeld = false;
}

btnTouchJump.addEventListener('pointerup', releaseJump);
btnTouchJump.addEventListener('pointercancel', releaseJump);
btnTouchJump.addEventListener('lostpointercapture', releaseJump);
window.addEventListener('pointerup', releaseJump);
window.addEventListener('pointercancel', releaseJump);

window.addEventListener('blur', () => {
  joyPointerId = null;
  descendPointerId = null;
  jumpPointerId = null;
  input.descendHeld = false;
  input.ascendHeld = false;
  touchJoystick.classList.remove('is-active');
  touchJoystick.style.transform = 'translate(0px, 0px)';
  joyKnob.style.transform = 'translate(0px, 0px)';
  input.setJoystickVector(0, 0);
});

btnTouchInteract.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  input.queueInteract();
});

interactPrompt.addEventListener('click', (e) => {
  e.stopPropagation();
  input.queueInteract();
});

window.addEventListener('resize', resizeViewport);
window.addEventListener('orientationchange', resizeViewport);
window.visualViewport?.addEventListener('resize', resizeViewport);
window.matchMedia('(orientation: portrait)').addEventListener('change', resizeViewport);
document.addEventListener('fullscreenchange', resizeViewport);
document.addEventListener('webkitfullscreenchange', resizeViewport);
resizeViewport();

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  graphicsContextLost = true;
  if (worldRenderState === 'idle') return;
  worldRenderState = 'pending';
  showGraphicsRecovery();
});

canvas.addEventListener('webglcontextrestored', () => {
  graphicsContextLost = false;
  try {
    disablePostEffects();
    btnPostEffects.disabled = !renderer.extensions.has('EXT_color_buffer_float');
    worldEnvironment.dispose();
    worldEnvironment = createWorldEnvironment();
    if (activeWorld) activeWorld.scene.environment = worldEnvironment.texture;
    resizeViewport();
    if (worldRenderState === 'pending') setProgress(98, '正在重新绘制场景');
  } catch (error) {
    showWorldLoadError(error);
  }
});

let totalElapsed = 0;
let lastRafAt = 0;
let lastWorldFrameAt: number | null = null;
let rafAvgMs = 16.67;
let rafTick = 0;
let renderFrameCount = 0;
let perfAccumMs = 0;
let perfFrames = 0;

(window as Window & { __aladdinPerf?: () => unknown }).__aladdinPerf = () => {
  let activePointLights = 0;
  const world = activeWorld;
  if (world) {
    world.scene.traverseVisible((object) => {
      if ((object as THREE.PointLight).isPointLight && object.layers.test(world.camera.layers)) activePointLights += 1;
    });
  }
  return {
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
    pixelRatio: currentDpr,
    renderFrames: renderFrameCount,
    activePointLights,
    postProcessing: worldPostProcessing !== null,
    shadowAutoUpdate: renderer.shadowMap.autoUpdate,
    highRefreshThrottle: rafAvgMs < 11.5
  };
};

function animate(now: number): void {
  requestAnimationFrame(animate);
  rafTick += 1;
  const rafDelta = now - lastRafAt;
  if (lastRafAt > 0 && rafDelta > 0 && rafDelta < 50) {
    rafAvgMs = rafAvgMs * 0.9 + rafDelta * 0.1;
  }
  lastRafAt = now;

  const world = activeWorld;
  if (!world || worldRenderState === 'idle' || graphicsContextLost || document.hidden ||
    !mapModal.classList.contains('hidden') || !questBoardModal.classList.contains('hidden')) {
    lastWorldFrameAt = null;
    return;
  }
  const firstFrame = worldRenderState === 'pending';
  if (!firstFrame && rafAvgMs < 11.5 && rafTick % 2 === 1) return;

  const start = performance.now();
  const dt = lastWorldFrameAt === null ? 1 / 60 : Math.min(0.05, (now - lastWorldFrameAt) / 1000);
  lastWorldFrameAt = now;
  totalElapsed += dt;
  const previousFrame = renderer.info.render.frame;
  try {
    world.update(dt, totalElapsed);
    drawWorld(world, dt);
  } catch (error) {
    showWorldLoadError(error);
    return;
  }
  if (firstFrame && (renderer.info.render.frame === previousFrame || renderer.getContext().isContextLost())) return;
  renderFrameCount += 1;

  if (firstFrame) {
    worldRenderState = 'playing';
    setProgress(100, '欢迎来到阿格拉巴');
    btnLoadingHome.classList.add('hidden');
    const token = loadToken;
    window.setTimeout(() => {
      if (token !== loadToken || worldRenderState !== 'playing') return;
      loadingScreen.classList.add('hidden');
      hud.classList.remove('hidden');
      syncPortraitPrompt();
    }, 280);
  }

  perfAccumMs += performance.now() - start;
  perfFrames += 1;
  if (perfFrames >= 90) {
    if (perfAccumMs / perfFrames > 30 && currentDpr > 0.9) {
      currentDpr = Math.max(0.9, Number((currentDpr - 0.15).toFixed(2)));
      renderer.setPixelRatio(currentDpr);
      resizeViewport();
    }
    perfAccumMs = 0;
    perfFrames = 0;
  }
}

requestAnimationFrame(animate);
