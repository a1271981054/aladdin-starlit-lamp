import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ProceduralAudio } from './core/audio';
import { InputController } from './core/input';
import { hasSaveData } from './core/saveSystem';
import {
  CHAPTER_METAS,
  type CavePostcardOptions,
  type ChapterContext,
  type ChapterId,
  type GameUI,
  type InventoryState,
  type OpenWorldController,
  type WishCardOption
} from './core/types';
import { WorldMapRenderer, type MinimapState } from './world/Minimap';
import { createOpenWorld, WORLD_PINS } from './world/OpenWorld';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const pmrem = new THREE.PMREMGenerator(renderer);
const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.3,
  0.45,
  0.86
);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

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

const hud = document.getElementById('hud')!;
const hudQuestCard = document.getElementById('hud-quest-card')!;
const hudChapter = document.getElementById('hud-chapter')!;
const hudQuest = document.getElementById('hud-quest')!;
const hudSubhint = document.getElementById('hud-subhint')!;
const btnClock = document.getElementById('btn-clock')!;
const btnQuests = document.getElementById('btn-quests')!;
const btnMap = document.getElementById('btn-map')!;
const minimapWrap = document.getElementById('minimap-wrap')!;
const btnTitleShare = document.getElementById('btn-title-share')!;
const btnShare = document.getElementById('btn-share')!;
const btnSave = document.getElementById('btn-save')!;
const btnAudio = document.getElementById('btn-audio')!;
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

const invLevel = document.getElementById('inv-level')!;
const invGold = document.getElementById('inv-gold')!;
const invShards = document.getElementById('inv-shards')!;
const invRings = document.getElementById('inv-rings')!;
const chipLamp = document.getElementById('chip-lamp')!;
const chipRing = document.getElementById('chip-ring')!;

const touchJoystick = document.getElementById('touch-joystick')!;
const joyKnob = document.getElementById('joy-knob') as HTMLImageElement;
const staminaWheel = document.getElementById('stamina-wheel')!;
const staminaArc = document.getElementById('stamina-arc') as unknown as SVGCircleElement;
const btnTouchSprint = document.getElementById('btn-touch-sprint')!;
const btnTouchCarpet = document.getElementById('btn-touch-carpet')!;
const btnTouchJump = document.getElementById('btn-touch-jump')!;
const btnTouchInteract = document.getElementById('btn-touch-interact')!;

const questBoardModal = document.getElementById('quest-board-modal')!;
const btnCloseQb = document.getElementById('btn-close-qb')!;
const btnQbSave = document.getElementById('btn-qb-save')!;
const qbStats = document.getElementById('qb-stats')!;
const tabQbMain = document.getElementById('tab-qb-main')!;
const tabQbSide = document.getElementById('tab-qb-side')!;
const qbList = document.getElementById('qb-list')!;

const mapModal = document.getElementById('map-modal')!;
const btnCloseMap = document.getElementById('btn-close-map')!;
const fastTravelList = document.getElementById('fast-travel-list')!;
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
const cavePcTitle = document.getElementById('cave-pc-title')!;
const cavePcSub = document.getElementById('cave-pc-sub')!;
const caveResonanceBadge = document.getElementById('cave-resonance-badge')!;
const cavePostcardGrid = document.getElementById('cave-postcard-grid')!;
const btnCaveRetryWish = document.getElementById('btn-cave-retry-wish')!;
const btnCaveContinue = document.getElementById('btn-cave-continue')!;
const btnCaveExport = document.getElementById('btn-cave-export')!;
const finaleModal = document.getElementById('finale-modal')!;
const finaleChoices = document.getElementById('finale-choices')!;
const finaleActions = document.getElementById('finale-actions')!;
const btnSavePostcard = document.getElementById('btn-save-postcard')!;
const btnReplay = document.getElementById('btn-replay')!;

let subtitleTimer: number | null = null;
let activeWorld: OpenWorldController | null = null;
let lastMapState: MinimapState | null = null;
let lastInv: InventoryState | null = null;
let activeQbTab: 'main' | 'side' = 'main';
let loadToken = 0;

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
  showSubtitle(text: string, durationMs = 3600) {
    subtitleText.textContent = text;
    subtitleBar.classList.remove('hidden');
    if (subtitleTimer !== null) window.clearTimeout(subtitleTimer);
    subtitleTimer = window.setTimeout(() => {
      subtitleBar.classList.add('hidden');
    }, durationMs);
  },
  setInteractPrompt(label: string | null) {
    if (!label) {
      interactPrompt.classList.add('hidden');
      btnTouchInteract.classList.remove('ready');
      return;
    }
    interactLabel.textContent = label;
    interactPrompt.classList.remove('hidden');
    btnTouchInteract.classList.add('ready');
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
  showWishModal(options: WishCardOption[], onSelect: (id: string) => void) {
    wishGrid.innerHTML = '';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.className = `wish-card-btn${opt.done ? ' done' : ''}`;
      btn.innerHTML = `<h4>${opt.title}</h4><p>${opt.description}</p>`;
      btn.onclick = () => onSelect(opt.id);
      wishGrid.appendChild(btn);
    }
    wishModal.classList.remove('hidden');
  },
  hideWishModal() {
    wishModal.classList.add('hidden');
  },
  showCavePostcardModal(opts: CavePostcardOptions) {
    cavePcTitle.textContent =
      opts.justCompleted === 'wind'
        ? '✦ 借风而行：你从狮首眼眶飞出了洞窟！'
        : '✦ 借光引路：你点亮铜镜壁画走出了密室！';
    cavePcSub.textContent =
      opts.windDone && opts.lightDone
        ? '风铃的半句旋律与密室壁画上的秘密在你心中连成一线，两条路都已经点亮。'
        : '自由飞毯已认你为主人！另一条未曾选过的路仍藏着灯神的旧日线索，随时可回到灯前换一个愿望。';
    caveResonanceBadge.classList.toggle('hidden', !(opts.windDone && opts.lightDone));
    cavePostcardGrid.innerHTML = `
      <div class="pc-slot${opts.windDone ? '' : ' locked'}">
        <div class="pc-img-wrap">
          <img src="./ui/postcard_wind.jpg" alt="风之路" />
          <span class="pc-tag">${opts.windDone ? '✔ 已点亮 · 借风之路' : '？ 未探索线索'}</span>
        </div>
        <div class="pc-slot-body">
          <h4>飞毯掠过狮首与旧风铃</h4>
          <p>${
            opts.windDone
              ? '乘上升气流穿过高环飞出狮首眼眶，俯瞰阿格拉巴夜市，旧风铃唤醒了灯神的半句旋律。'
              : '线索：石门上方蓝布条正顺风飘向狮首高窗，若向灯神“借一阵风”，或许能乘飞毯迎风而上……'
          }</p>
        </div>
      </div>
      <div class="pc-slot${opts.lightDone ? '' : ' locked'}">
        <div class="pc-img-wrap">
          <img src="./ui/postcard_light.jpg" alt="光之路" />
          <span class="pc-tag">${opts.lightDone ? '✔ 已点亮 · 借光之路' : '？ 未探索线索'}</span>
        </div>
        <div class="pc-slot-body">
          <h4>青铜古镜与自由灯神壁画</h4>
          <p>${
            opts.lightDone
              ? '转动两面铜镜点亮月牙石阶，发现壁画中未戴金镯前的灯神，手里正握着相同的风铃。'
              : '线索：铜镜底座闪烁着月牙微光，若求灯神“照亮藏起来的路”，墙背或许藏着另一个秘密……'
          }</p>
        </div>
      </div>
    `;
    btnCaveRetryWish.onclick = () => {
      cavePostcardModal.classList.add('hidden');
      opts.onRetryWish();
    };
    btnCaveContinue.onclick = () => {
      cavePostcardModal.classList.add('hidden');
      opts.onContinueTerrace();
    };
    btnCaveExport.onclick = opts.onExportPostcard;
    cavePostcardModal.classList.remove('hidden');
  },
  hideCavePostcardModal() {
    cavePostcardModal.classList.add('hidden');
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
    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.className = 'wish-card-btn';
      btn.innerHTML = `<h4>${ch.title}</h4><p>${ch.description}</p>`;
      btn.onclick = () => {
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
  updateHudState(inv: InventoryState, mapState: MinimapState) {
    lastInv = inv;
    invLevel.textContent = `Lv.${inv.level}`;
    invGold.textContent = `${inv.gold}`;
    invShards.textContent = `${inv.shards}/${inv.maxShards}`;
    invRings.textContent = `${inv.ringsCleared}/${inv.maxRings}`;
    chipLamp.classList.toggle('locked', !inv.hasLamp);
    chipRing.classList.toggle('locked', !inv.hasRing);
    btnTouchCarpet.classList.toggle('active', inv.flying);
    btnTouchSprint.classList.toggle('active', input.isSprinting() || inv.sprinting);
    const full = inv.stamina >= 0.99 && !inv.sprinting;
    staminaWheel.classList.toggle('full', full);
    staminaWheel.classList.toggle('low', inv.stamina < 0.28);
    staminaArc.style.strokeDashoffset = `${((1 - inv.stamina) * 94.25).toFixed(2)}`;
    btnClock.textContent = inv.timeLabel;
    lastMapState = mapState;
    mapRenderer.renderMinimap(mapState);
    if (!mapModal.classList.contains('hidden')) {
      mapRenderer.renderFullMap(mapState);
    }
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

function setProgress(pct: number): void {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  loadingBar.style.width = `${v}%`;
  loadingLampThumb.style.left = `${v}%`;
  loadingPercent.textContent = `正在构建阿格拉巴全境 · ${v}%`;
}

function populateFastTravelList(): void {
  fastTravelList.innerHTML = '';
  for (const pin of WORLD_PINS) {
    const btn = document.createElement('button');
    btn.className = 'ft-btn';
    btn.innerHTML = `<strong>✦ ${pin.label}</strong><span>${pin.sublabel} · 点击立即传送</span>`;
    btn.onclick = () => {
      activeWorld?.fastTravelTo(pin.id);
      mapModal.classList.add('hidden');
    };
    fastTravelList.appendChild(btn);
  }
}

function renderQuestBoard(): void {
  if (!activeWorld) return;
  const { quests, trackedId } = activeWorld.getQuests();
  const completedCount = quests.filter((q) => q.completed).length;
  qbStats.innerHTML = `
    <span>✦ 等级：<strong>Lv.${lastInv?.level ?? 1}</strong></span>
    <span>🪙 金币：<strong>${lastInv?.gold ?? 0}</strong></span>
    <span>📜 已完成任务：<strong>${completedCount}/${quests.length}</strong></span>
    <span>⭐ 星辉碎片：<strong>${lastInv?.shards ?? 0}/12</strong></span>
  `;

  qbList.innerHTML = '';
  for (const q of quests.filter((item) => item.category === activeQbTab)) {
    const isTracked = q.id === trackedId;
    const card = document.createElement('div');
    card.className = `qb-item${isTracked ? ' tracked' : ''}${q.completed ? ' done' : ''}`;
    card.innerHTML = `
      <div class="qb-item-info">
        <div class="qb-item-title">${q.completed ? '✔ ' : ''}${q.title}</div>
        <div class="qb-item-desc">${q.description}</div>
        <div class="qb-item-meta">
          <span>进度：${q.current}/${q.target}</span>
          <span>奖励：${q.rewardText}</span>
        </div>
      </div>
      <button class="qb-track-btn${isTracked ? ' is-tracked' : ''}" type="button">
        ${q.completed ? '已完成' : isTracked ? '追踪中' : '追踪指引'}
      </button>
    `;
    const btn = card.querySelector<HTMLButtonElement>('.qb-track-btn')!;
    btn.disabled = q.completed;
    btn.onclick = () => {
      activeWorld?.trackQuest(q.id);
      renderQuestBoard();
    };
    qbList.appendChild(card);
  }
}

function syncDropdownSelection(id: ChapterId): void {
  for (const item of chapterDropdownItems) {
    const match = item.dataset.chapter === id;
    item.classList.toggle('active', match);
    if (match) chapterDropdownLabel.textContent = item.textContent?.trim() ?? id;
  }
}

async function enterOpenWorld(id: ChapterId, fromSaved = false): Promise<void> {
  const token = ++loadToken;
  const meta = CHAPTER_METAS[id];

  audio.unlock();
  titleScreen.classList.add('hidden');
  hud.classList.add('hidden');
  loadingScreen.classList.remove('hidden');
  loadingBg.style.backgroundImage = `url('${meta.backdrop}')`;
  loadingTag.textContent = fromSaved ? '读取存档 · 阿格拉巴' : meta.tag;
  loadingTitle.textContent = fromSaved ? '欢迎回到星夜城邦' : meta.title;
  loadingQuote.textContent = meta.quote;
  setProgress(15);

  ui.hideWishModal();
  ui.hideCavePostcardModal();
  ui.hideFinaleModal();
  ui.showRubOverlay(false);
  mapModal.classList.add('hidden');
  questBoardModal.classList.add('hidden');
  subtitleBar.classList.add('hidden');

  if (fromSaved && activeWorld) {
    activeWorld.dispose();
    activeWorld = null;
  }

  gameState.useSavedGame = fromSaved;

  if (!activeWorld) {
    let pct = 18;
    const progressTimer = window.setInterval(() => {
      pct = Math.min(88, pct + 7);
      setProgress(pct);
    }, 120);

    try {
      const world = await createOpenWorld(ctx);
      window.clearInterval(progressTimer);
      if (token !== loadToken) {
        world.dispose();
        return;
      }
      world.scene.environment = envTexture;
      world.scene.environmentIntensity = 0.25;
      activeWorld = world;
    } catch (err) {
      window.clearInterval(progressTimer);
      console.error('Failed to initialize OpenWorld:', err);
      return;
    }
  }

  if (!fromSaved) {
    activeWorld.jumpToChapterBeat(id);
    syncDropdownSelection(id);
  }
  renderPass.scene = activeWorld.scene;
  renderPass.camera = activeWorld.camera;
  input.resetCamera(0, 0.28);

  setProgress(100);
  await new Promise((r) => setTimeout(r, 150));
  if (token !== loadToken) return;

  loadingScreen.classList.add('hidden');
  hud.classList.remove('hidden');
}

// --- Bind Title & HUD Events ---
populateFastTravelList();
refreshContinueButton();

btnContinueSave.addEventListener('click', () => {
  void enterOpenWorld('ch1', true);
});

document.getElementById('btn-start-game')!.addEventListener('click', () => {
  void enterOpenWorld('ch1', false);
});

document.getElementById('btn-quick-cave')!.addEventListener('click', () => {
  void enterOpenWorld('ch2', false);
});

document.querySelectorAll<HTMLButtonElement>('.landmark-orb-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ch = btn.dataset.chapter as ChapterId | undefined;
    if (ch) void enterOpenWorld(ch, false);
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
  if (!chapterDropdown.contains(e.target as Node)) {
    chapterDropdownMenu.classList.add('hidden');
    chapterDropdownBtn.setAttribute('aria-expanded', 'false');
  }
});

btnClock.addEventListener('click', () => {
  activeWorld?.skipTimeHours(4);
});

function openQuestBoard(): void {
  renderQuestBoard();
  questBoardModal.classList.remove('hidden');
}
hudQuestCard.addEventListener('click', openQuestBoard);
btnQuests.addEventListener('click', openQuestBoard);
btnCloseQb.addEventListener('click', () => questBoardModal.classList.add('hidden'));
btnQbSave.addEventListener('click', () => activeWorld?.saveNow());
tabQbMain.addEventListener('click', () => {
  activeQbTab = 'main';
  tabQbMain.classList.add('active');
  tabQbSide.classList.remove('active');
  renderQuestBoard();
});
tabQbSide.addEventListener('click', () => {
  activeQbTab = 'side';
  tabQbSide.classList.add('active');
  tabQbMain.classList.remove('active');
  renderQuestBoard();
});

btnSave.addEventListener('click', () => activeWorld?.saveNow());

function openWorldMap(): void {
  if (lastMapState) mapRenderer.renderFullMap(lastMapState);
  mapModal.classList.remove('hidden');
}
minimapWrap.addEventListener('click', openWorldMap);
btnMap.addEventListener('click', openWorldMap);
btnCloseMap.addEventListener('click', () => mapModal.classList.add('hidden'));

fullCanvas.addEventListener('click', (e) => {
  const rect = fullCanvas.getBoundingClientRect();
  const u = (e.clientX - rect.left) / rect.width;
  const v = (e.clientY - rect.top) / rect.height;
  const pin = mapRenderer.hitTestFullMapPin(u, v, WORLD_PINS);
  if (pin) {
    activeWorld?.fastTravelTo(pin.id);
    mapModal.classList.add('hidden');
  }
});

btnAudio.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  btnAudio.textContent = muted ? '🔇' : '🔊';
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

btnHome.addEventListener('click', () => {
  activeWorld?.saveNow();
  refreshContinueButton();
  ++loadToken;
  audio.stopAmbient();
  audio.stopVoice();
  hud.classList.add('hidden');
  mapModal.classList.add('hidden');
  questBoardModal.classList.add('hidden');
  cavePostcardModal.classList.add('hidden');
  titleScreen.classList.remove('hidden');
});

// Multi-touch Mobile Virtual Joystick (soft-origin + deadzone + nonlinear curve)
let joyPointerId: number | null = null;
let joyOriginX = 0;
let joyOriginY = 0;
const JOY_DEADZONE = 0.20;

function updateJoystickFromPointer(clientX: number, clientY: number): void {
  const rect = touchJoystick.getBoundingClientRect();
  const maxR = Math.max(44, rect.width * 0.42);
  const dx = clientX - joyOriginX;
  const dy = clientY - joyOriginY;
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
  const curved = Math.pow(norm, 1.55);
  input.setJoystickVector((dx / dist) * curved, (dy / dist) * curved);
}

touchJoystick.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (joyPointerId !== null) return;
  joyPointerId = e.pointerId;
  try {
    touchJoystick.setPointerCapture(e.pointerId);
  } catch {
    // Ignore synthetic/non-active pointer capture failures
  }
  const rect = touchJoystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  joyOriginX = Math.max(cx - 14, Math.min(cx + 14, e.clientX));
  joyOriginY = Math.max(cy - 14, Math.min(cy + 14, e.clientY));
  updateJoystickFromPointer(e.clientX, e.clientY);
});

touchJoystick.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointerId) return;
  e.preventDefault();
  updateJoystickFromPointer(e.clientX, e.clientY);
});

const resetJoy = (e: PointerEvent) => {
  if (e.pointerId !== joyPointerId) return;
  joyPointerId = null;
  joyKnob.style.transform = 'translate(0px, 0px)';
  input.setJoystickVector(0, 0);
};
touchJoystick.addEventListener('pointerup', resetJoy);
touchJoystick.addEventListener('pointercancel', resetJoy);
window.addEventListener('pointerup', resetJoy);
window.addEventListener('pointercancel', resetJoy);

btnTouchSprint.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  const active = input.toggleTouchSprint();
  btnTouchSprint.classList.toggle('active', active);
});

btnTouchCarpet.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  activeWorld?.toggleCarpetFlight();
});

btnTouchJump.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  input.queueJump();
  input.ascendHeld = true;
});
const releaseJump = () => {
  input.ascendHeld = false;
};
btnTouchJump.addEventListener('pointerup', releaseJump);
btnTouchJump.addEventListener('pointercancel', releaseJump);

btnTouchInteract.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  input.queueInteract();
});

interactPrompt.addEventListener('click', (e) => {
  e.stopPropagation();
  input.queueInteract();
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  if (activeWorld) {
    activeWorld.camera.aspect = w / h;
    activeWorld.camera.updateProjectionMatrix();
  }
});

const clock = new THREE.Clock();
let totalElapsed = 0;

function animate(): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  totalElapsed += dt;

  if (activeWorld) {
    activeWorld.update(dt, totalElapsed);
    composer.render();
  }
}

animate();
