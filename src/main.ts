import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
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

const pmrem = new THREE.PMREMGenerator(renderer);
const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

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
const clockIcon = document.getElementById('clock-icon') as HTMLImageElement;
const clockLabel = document.getElementById('clock-label')!;
const btnQuests = document.getElementById('btn-quests')!;
const btnMap = document.getElementById('btn-map')!;
const minimapWrap = document.getElementById('minimap-wrap')!;
const btnTitleLandscape = document.getElementById('btn-title-landscape')!;
const btnTitleFullscreen = document.getElementById('btn-title-fullscreen')!;
const btnTitleShare = document.getElementById('btn-title-share')!;
const btnLandscape = document.getElementById('btn-landscape')!;
const btnFullscreen = document.getElementById('btn-fullscreen')!;
const btnZen = document.getElementById('btn-zen')!;
const btnZenExit = document.getElementById('btn-zen-exit')!;
const btnShare = document.getElementById('btn-share')!;
const btnSave = document.getElementById('btn-save')!;
const btnAudio = document.getElementById('btn-audio')!;
const btnAudioImg = document.getElementById('btn-audio-img') as HTMLImageElement;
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
const staminaWheel = document.getElementById('stamina-wheel')!;
const staminaArc = document.getElementById('stamina-arc') as unknown as SVGCircleElement;
const btnCombatMode = document.getElementById('btn-combat-mode')!;
const combatModeBadge = document.getElementById('combat-mode-badge')!;
const btnTouchDescend = document.getElementById('btn-touch-descend')!;
const btnTouchSprint = document.getElementById('btn-touch-sprint')!;
const btnTouchCarpet = document.getElementById('btn-touch-carpet')!;
const tagTouchCarpet = document.getElementById('tag-touch-carpet')!;
const btnTouchAttack = document.getElementById('btn-touch-attack')!;
const btnAttackImg = document.getElementById('btn-attack-img') as HTMLImageElement;
const tagTouchAttack = document.getElementById('tag-touch-attack')!;
const btnTouchJump = document.getElementById('btn-touch-jump')!;
const tagTouchJump = document.getElementById('tag-touch-jump')!;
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
const finaleActions = document.getElementById('finale-actions')!;
const btnSavePostcard = document.getElementById('btn-save-postcard')!;
const btnReplay = document.getElementById('btn-replay')!;
const portraitLandscapeModal = document.getElementById('portrait-landscape-modal')!;
const btnPortraitClose = document.getElementById('btn-portrait-close')!;
const btnPortraitGoLandscape = document.getElementById('btn-portrait-go-landscape')!;
const btnPortraitDismiss = document.getElementById('btn-portrait-dismiss')!;

let subtitleTimer: number | null = null;
let activeWorld: OpenWorldController | null = null;
let lastMapState: MinimapState | null = null;
let lastInv: InventoryState | null = null;
let activeQbTab: 'main' | 'side' = 'main';
let loadToken = 0;
let lastClockPhase: 'day' | 'night' = 'day';
let portraitPromptDismissed = false;
let hoveredMapPinId: string | null = null;

function captureCanvasDataUrl(): string {
  if (activeWorld) {
    renderer.render(activeWorld.scene, activeWorld.camera);
  }
  return canvas.toDataURL('image/png');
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

    btnTouchCarpet.classList.toggle('active', inv.flying);
    tagTouchCarpet.textContent = inv.flying ? '降落' : '飞毯';
    tagTouchJump.textContent = inv.flying ? '上升' : '跳跃';
    btnTouchDescend.classList.toggle('hidden', !inv.flying);
    btnTouchAttack.classList.toggle('hidden', inv.flying);
    btnCombatMode.classList.toggle('hidden', inv.flying);

    const modeMeta: Record<string, { badge: string; tag: string; icon: string }> = {
      scimitar: { badge: '⚔ 弯刀', tag: '弯刀', icon: './ui/btn_sword.png' },
      unarmed: { badge: '👊 拳脚', tag: '拳脚', icon: './ui/btn_fist.png' },
      magic: { badge: '✦ 秘法', tag: '秘法', icon: './ui/btn_magic.png' }
    };
    const mm = modeMeta[inv.combatMode] ?? modeMeta.scimitar;
    combatModeBadge.textContent = mm.badge;
    tagTouchAttack.textContent = mm.tag;
    if (!btnAttackImg.src.endsWith(mm.icon.replace('./', ''))) {
      btnAttackImg.src = mm.icon;
    }

    btnTouchSprint.classList.toggle('active', input.isSprinting() || inv.sprinting);
    const full = inv.stamina >= 0.99 && !inv.sprinting;
    staminaWheel.classList.toggle('full', full);
    staminaWheel.classList.toggle('low', inv.stamina < 0.28);
    staminaArc.style.strokeDashoffset = `${((1 - inv.stamina) * 94.25).toFixed(2)}`;
    clockLabel.textContent = inv.timeLabel;
    const phase = inv.clockPhase ?? 'day';
    if (phase !== lastClockPhase) {
      lastClockPhase = phase;
      clockIcon.src = phase === 'day' ? './ui/icon_clock_day.png' : './ui/icon_clock_night.png';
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

function setProgress(pct: number, stageText = '正在构建阿格拉巴全境'): void {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  loadingBar.style.width = `${v}%`;
  loadingLampThumb.style.left = `${v}%`;
  loadingPercent.textContent = `${stageText} · ${v}%`;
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

async function enterOpenWorld(
  id: ChapterId,
  fromSaved = false,
  mode: 'story' | 'saved' | 'cave_trial' | 'landmark' = fromSaved ? 'saved' : 'story'
): Promise<void> {
  const token = ++loadToken;
  const meta = CHAPTER_METAS[id];

  audio.unlock();
  titleScreen.classList.add('hidden');
  hud.classList.add('hidden');
  loadingScreen.classList.remove('hidden');
  loadingBg.style.backgroundImage = `url('${meta.backdrop}')`;
  loadingTag.textContent = mode === 'saved' ? '读取存档 · 阿格拉巴' : meta.tag;
  loadingTitle.textContent = mode === 'saved' ? '欢迎回到星夜城邦' : meta.title;
  loadingQuote.textContent = meta.quote;
  setProgress(10, '正在准备开放世界');

  ui.hideWishModal();
  ui.hideCavePostcardModal();
  ui.hideFinaleModal();
  ui.showRubOverlay(false);
  portraitLandscapeModal.classList.add('hidden');
  mapModal.classList.add('hidden');
  questBoardModal.classList.add('hidden');
  subtitleBar.classList.add('hidden');

  if (mode === 'saved' && activeWorld) {
    activeWorld.dispose();
    activeWorld = null;
  }

  // When launching Cave Trial or Landmark from Title Screen, hydrate any existing save first so main progress is never wiped
  const hydrateExistingSave = mode === 'saved' || ((mode === 'cave_trial' || mode === 'landmark') && hasSaveData());
  gameState.useSavedGame = hydrateExistingSave;
  gameState.entryMode = mode;

  if (!activeWorld) {
    try {
      const world = await createOpenWorld(ctx, (pct, label) => {
        if (token === loadToken) {
          setProgress(pct, label ?? '正在构建阿格拉巴全境');
        }
      });
      if (token !== loadToken) {
        world.dispose();
        return;
      }
      world.scene.environment = envTexture;
      world.scene.environmentIntensity = 0.28;
      activeWorld = world;
    } catch (err) {
      console.error('Failed to initialize OpenWorld:', err);
      setProgress(100, '加载恢复中，请重试');
      return;
    }
  }

  if (mode === 'cave_trial') {
    activeWorld.enterCaveTrial();
    syncDropdownSelection('ch2');
  } else if (mode !== 'saved') {
    activeWorld.jumpToChapterBeat(id);
    syncDropdownSelection(id);
  }
  resizeViewport();

  setProgress(100, '欢迎来到阿格拉巴');
  await new Promise((r) => setTimeout(r, 90));
  if (token !== loadToken) return;

  loadingScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  syncPortraitPrompt();
}

// --- Bind Title & HUD Events ---
populateFastTravelList();
refreshContinueButton();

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
  btnAudioImg.src = muted ? './ui/btn_audio_off.png' : './ui/btn_audio_on.png';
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
  btnTitleFullscreen.textContent = fsActive ? '✕ 退出全屏' : '⛶ 全屏游玩';

  btnLandscape.classList.toggle('active', forceLand || window.innerWidth > window.innerHeight);
  btnTitleLandscape.classList.toggle('active', isLandscape);
  btnTitleLandscape.textContent = forceLand ? '⟳ 恢复竖屏' : isLandscape ? '⟳ 横屏已开启' : '⟳ 横屏模式';
}

function syncPortraitPrompt(): void {
  const isPortrait = window.innerHeight > window.innerWidth && !document.body.classList.contains('force-landscape');
  const isLoading = !loadingScreen.classList.contains('hidden');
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
  if (e.code === 'Escape') {
    if (!mapModal.classList.contains('hidden')) {
      closeWorldMap();
      return;
    }
    if (!questBoardModal.classList.contains('hidden')) {
      questBoardModal.classList.add('hidden');
      return;
    }
  }
  if (e.code === 'KeyM' && !hud.classList.contains('hidden') && titleScreen.classList.contains('hidden')) {
    if (!mapModal.classList.contains('hidden')) {
      closeWorldMap();
    } else if (questBoardModal.classList.contains('hidden')) {
      openWorldMap();
    }
    return;
  }
  if (e.code === 'KeyF' && !hud.classList.contains('hidden')) {
    void toggleFullscreen();
  } else if (e.code === 'KeyH' && !hud.classList.contains('hidden')) {
    setZenMode(!document.body.classList.contains('zen-mode'));
  }
});

btnHome.addEventListener('click', () => {
  setZenMode(false);
  activeWorld?.saveNow();
  refreshContinueButton();
  ++loadToken;
  audio.stopAmbient();
  audio.stopVoice();
  hud.classList.add('hidden');
  closeWorldMap();
  questBoardModal.classList.add('hidden');
  wishModal.classList.add('hidden');
  wishModal.dataset.caveWish = '0';
  cavePostcardModal.classList.add('hidden');
  syncModalInputLock();
  titleScreen.classList.remove('hidden');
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
  return caveWishOpen || postcardOpen;
}

function syncModalInputLock(): void {
  const locked = isCaveModalInputLocked();
  input.setWorldInputLocked(locked);
  if (locked) {
    joyPointerId = null;
    descendPointerId = null;
    jumpPointerId = null;
    touchJoystick.classList.remove('is-active');
    touchJoystick.style.transform = 'translate(0px, 0px)';
    joyKnob.style.transform = 'translate(0px, 0px)';
    btnTouchSprint.classList.remove('active');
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

btnTouchSprint.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  const active = input.toggleTouchSprint();
  btnTouchSprint.classList.toggle('active', active);
});

btnTouchCarpet.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  activeWorld?.toggleCarpetFlight();
});

btnTouchJump.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (input.isWorldInputLocked()) return;
  if (jumpPointerId === null) {
    jumpPointerId = e.pointerId;
    try {
      btnTouchJump.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  }
  input.queueJump();
  input.ascendHeld = true;
});
const releaseJump = (e: PointerEvent) => {
  if (jumpPointerId === null || e.pointerId !== jumpPointerId) return;
  jumpPointerId = null;
  input.ascendHeld = false;
};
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
window.matchMedia?.('(orientation: portrait)').addEventListener?.('change', resizeViewport);
document.addEventListener('fullscreenchange', resizeViewport);
document.addEventListener('webkitfullscreenchange', resizeViewport);
resizeViewport();

const clock = new THREE.Clock();
let totalElapsed = 0;
let lastRafNow = 0;
let rafAvgMs = 16.67;
let rafTick = 0;
let isHighRefresh = false;
let renderFrameCount = 0;
let perfAccumMs = 0;
let perfFrames = 0;
let pendingDpr: number | null = null;
let pausedLastFrame = false;

(window as unknown as { __aladdinPerf?: () => unknown }).__aladdinPerf = () => {
  let activePointLights = 0;
  if (activeWorld) {
    activeWorld.scene.traverse((obj) => {
      if ((obj as THREE.PointLight).isPointLight && obj.visible) {
        activePointLights += 1;
      }
    });
  }
  return {
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    pixelRatio: currentDpr,
    renderFrames: renderFrameCount,
    activePointLights,
    shadowAutoUpdate: renderer.shadowMap.autoUpdate,
    highRefreshThrottle: isHighRefresh
  };
};

function isRenderPaused(): boolean {
  if (document.hidden) return true;
  if (!titleScreen.classList.contains('hidden')) return true;
  if (!mapModal.classList.contains('hidden')) return true;
  if (!questBoardModal.classList.contains('hidden')) return true;
  return false;
}

function animate(now = 0): void {
  requestAnimationFrame(animate);
  rafTick += 1;

  if (lastRafNow > 0 && now > lastRafNow) {
    const rawDelta = now - lastRafNow;
    if (rawDelta < 50) {
      rafAvgMs = rafAvgMs * 0.9 + rawDelta * 0.1;
      isHighRefresh = rafAvgMs < 11.5;
    }
  }
  lastRafNow = now;

  if (isRenderPaused()) {
    pausedLastFrame = true;
    return;
  }
  if (pausedLastFrame) {
    pausedLastFrame = false;
    clock.getDelta();
  }
  // On >=90Hz/120Hz displays, strictly skip odd ticks for steady 60Hz pacing without jitter; never skip on 60Hz
  if (isHighRefresh && rafTick % 2 === 1) {
    return;
  }

  if (pendingDpr !== null) {
    currentDpr = pendingDpr;
    pendingDpr = null;
    renderer.setPixelRatio(currentDpr);
    resizeViewport();
  }

  const t0 = performance.now();
  const dt = Math.min(0.05, clock.getDelta());
  totalElapsed += dt;

  if (activeWorld) {
    activeWorld.update(dt, totalElapsed);
    renderer.render(activeWorld.scene, activeWorld.camera);
    renderFrameCount += 1;

    const frameCost = performance.now() - t0;
    perfAccumMs += frameCost;
    perfFrames += 1;
    if (perfFrames >= 90) {
      const avg = perfAccumMs / perfFrames;
      if (avg > 30 && currentDpr > 0.9) {
        pendingDpr = Math.max(0.9, Number((currentDpr - 0.15).toFixed(2)));
      }
      perfAccumMs = 0;
      perfFrames = 0;
    }
  }
}

animate();
