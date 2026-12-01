import type { QuestInfo } from './types';

export interface QuestBoardStatus {
  playerX?: number;
  playerZ?: number;
  shards?: number;
  maxShards?: number;
}

const CATEGORY_LABEL: Record<QuestInfo['category'], string> = {
  main: '主线任务',
  side: '支线任务'
};

function pretty(text: string): string {
  return text.replace(/[【“]/g, '「').replace(/[】”]/g, '」');
}

function questTitle(text: string): string {
  return pretty(text.replace(/^\s*(?:【[^】]*】|「[^」]*」)\s*/, ''));
}

export class QuestBoard {
  private quests: QuestInfo[] = [];
  private trackedId = '';
  private category: QuestInfo['category'] = 'main';
  private selected?: QuestInfo;
  private status: QuestBoardStatus = {};
  private restoreFocus?: HTMLElement;
  private readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly mobileList: HTMLElement;
  private readonly art: HTMLImageElement;
  private readonly titleEl: HTMLElement;
  private readonly metaEl: HTMLElement;
  private readonly descEl: HTMLElement;
  private readonly countEl: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly rewardsEl: HTMLElement;
  private readonly trackBtn: HTMLButtonElement;
  private readonly trackLabel: HTMLElement;
  private readonly shardsEl: HTMLElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly onTrack: (id: string) => void;
  private readonly onViewportChange = (): void => this.syncOrientation();

  constructor(root: HTMLElement, onTrack: (id: string) => void) {
    this.root = root;
    this.onTrack = onTrack;
    this.list = this.element('qb2-list');
    this.mobileList = this.element('qb2-list-mobile');
    this.art = this.element<HTMLImageElement>('qb2-art');
    this.titleEl = this.element('qb2-title');
    this.metaEl = this.element('qb2-meta');
    this.descEl = this.element('qb2-desc');
    this.countEl = this.element('qb2-count');
    this.bar = this.element('qb2-bar');
    this.rewardsEl = this.element('qb2-rewards');
    this.trackBtn = this.element<HTMLButtonElement>('qb2-track');
    this.trackLabel = this.element('qb2-track-label');
    this.shardsEl = this.element('qb2-shards');
    this.tabs = [this.element<HTMLButtonElement>('tab-qb-main'), this.element<HTMLButtonElement>('tab-qb-side')];

    this.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => {
        const category = index === 0 ? 'main' : 'side';
        if (this.category === category) return;
        this.category = category;
        this.renderList();
        const next = this.filtered().find((q) => q.id === this.trackedId) ?? this.filtered()[0];
        if (next) this.select(next);
        else this.clearDetail();
      });
    });

    this.trackBtn.addEventListener('click', () => {
      if (!this.selected || this.selected.completed) return;
      this.onTrack(this.selected.id);
    });

    for (const list of [this.list, this.mobileList]) {
      list.addEventListener('click', (event) => {
        const button = (event.target as Element).closest<HTMLElement>('[data-quest-id]');
        if (!button) return;
        const quest = this.quests.find((q) => q.id === button.dataset.questId);
        if (quest) this.select(quest);
      });
    }

    this.root.addEventListener('keydown', (event) => this.trapFocus(event));
    window.addEventListener('resize', this.onViewportChange);
    window.addEventListener('orientationchange', this.onViewportChange);
    new MutationObserver(this.onViewportChange).observe(document.body, {
      attributes: true,
      attributeFilter: ['class']
    });
  }

  open(quests: QuestInfo[], trackedId: string, status: QuestBoardStatus = {}): void {
    this.restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.quests = quests;
    this.trackedId = trackedId;
    this.status = status;
    this.category = quests.find((q) => q.id === trackedId)?.category ?? 'main';
    this.root.classList.remove('hidden');
    this.syncOrientation();
    this.renderList();
    const pool = this.filtered();
    const initial = pool.find((q) => q.id === trackedId) ?? pool.find((q) => !q.completed) ?? pool[0];
    if (initial) this.select(initial);
    else this.clearDetail();
    this.shardsEl.textContent = `${status.shards ?? 0} / ${status.maxShards ?? 12}`;
    this.tabs[this.category === 'main' ? 0 : 1].focus({ preventScroll: true });
  }

  close(restoreFocus = true): void {
    this.root.classList.add('hidden');
    if (restoreFocus) this.restoreFocus?.focus({ preventScroll: true });
    this.restoreFocus = undefined;
  }

  dismissList(): boolean {
    return false;
  }

  private element<T extends HTMLElement = HTMLElement>(id: string): T {
    return this.root.querySelector<T>(`#${id}`)!;
  }

  private filtered(): QuestInfo[] {
    return this.quests.filter((q) => q.category === this.category);
  }

  private renderList(): void {
    const pool = this.filtered();
    for (const list of [this.list, this.mobileList]) {
      list.replaceChildren();
      for (const quest of pool) list.append(this.renderItem(quest));
    }
    this.tabs.forEach((tab, index) => {
      const active = index === (this.category === 'main' ? 0 : 1);
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));
    });
    this.updateActive();
  }

  private renderItem(quest: QuestInfo): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'qb2-item';
    button.dataset.questId = quest.id;
    button.setAttribute('role', 'option');

    const thumb = document.createElement('img');
    thumb.className = 'qb2-thumb';
    thumb.src = `./quests/${quest.id}.webp`;
    thumb.alt = '';
    thumb.loading = 'lazy';
    thumb.addEventListener('error', () => {
      thumb.src = './ui/title_key_art.jpg';
    }, { once: true });

    const main = document.createElement('span');
    main.className = 'qb2-item-main';
    const title = document.createElement('span');
    title.className = 'qb2-item-title';
    title.textContent = questTitle(quest.title);
    const sub = document.createElement('span');
    sub.className = 'qb2-item-sub';
    sub.textContent = this.subText(quest);

    const state = document.createElement('span');
    state.className = 'qb2-item-state';
    state.textContent = quest.completed ? '已完成' : quest.id === this.trackedId ? '追踪中' : '未追踪';
    state.dataset.state = quest.completed ? 'done' : quest.id === this.trackedId ? 'tracked' : 'open';

    const foot = document.createElement('span');
    foot.className = 'qb2-item-foot';
    foot.append(sub, state);
    main.append(title, foot);

    button.append(thumb, main);
    return button;
  }

  private select(quest: QuestInfo): void {
    this.selected = quest;
    this.setArt(quest);
    this.titleEl.textContent = questTitle(quest.title);
    const distance = this.distance(quest);
    this.metaEl.textContent = `${CATEGORY_LABEL[quest.category]}${distance === null ? '' : ` · 目标距离 ${distance}m`}`;
    this.descEl.textContent = pretty(quest.description);
    const current = Math.min(quest.current, quest.target);
    this.countEl.textContent = `${current} / ${quest.target}`;
    const fill = this.bar.firstElementChild as HTMLElement | null;
    if (fill) fill.style.width = `${quest.target ? Math.min(100, (quest.current / quest.target) * 100) : 0}%`;
    this.bar.setAttribute('aria-valuemax', String(quest.target));
    this.bar.setAttribute('aria-valuenow', String(current));
    this.renderRewards(quest.rewardText);
    const tracked = quest.id === this.trackedId && !quest.completed;
    this.trackLabel.textContent = quest.completed ? '已完成' : tracked ? '继续任务' : '追踪任务';
    this.trackBtn.disabled = quest.completed;
    this.updateActive();
  }

  private clearDetail(): void {
    this.selected = undefined;
    this.titleEl.textContent = '暂无任务';
    this.metaEl.textContent = '';
    this.descEl.textContent = '';
    this.countEl.textContent = '';
    const fill = this.bar.firstElementChild as HTMLElement | null;
    if (fill) fill.style.width = '0%';
    this.rewardsEl.replaceChildren();
    this.trackLabel.textContent = '追踪任务';
    this.trackBtn.disabled = true;
    this.updateActive();
  }

  private setArt(quest: QuestInfo): void {
    this.art.onerror = () => {
      this.art.onerror = null;
      this.art.src = './ui/title_key_art.jpg';
    };
    this.art.src = `./quests/${quest.id}.webp`;
    this.art.alt = questTitle(quest.title);
  }

  private renderRewards(text: string): void {
    this.rewardsEl.replaceChildren();
    for (const raw of text.split('·')) {
      const label = raw.trim();
      if (!label) continue;
      const chip = document.createElement('span');
      chip.className = 'qb2-reward';
      const icon = document.createElement('span');
      icon.setAttribute('aria-hidden', 'true');
      if (label.includes('飞毯')) {
        icon.className = 'action-art';
        icon.style.setProperty('--art-x', '100%');
        icon.style.setProperty('--art-y', '0%');
      } else {
        icon.className = 'utility-art';
        icon.dataset.art = label.includes('金币') ? 'coin'
          : label.includes('魔戒') ? 'ring'
            : label.includes('灯') ? 'lamp'
              : 'star';
      }
      chip.append(icon, document.createTextNode(label));
      this.rewardsEl.append(chip);
    }
  }

  private updateActive(): void {
    for (const list of [this.list, this.mobileList]) {
      for (const item of list.querySelectorAll<HTMLElement>('[data-quest-id]')) {
        const active = item.dataset.questId === this.selected?.id;
        item.classList.toggle('active', active);
        item.setAttribute('aria-current', String(active));
      }
    }
  }

  private subText(quest: QuestInfo): string {
    const distance = this.distance(quest);
    return distance === null ? CATEGORY_LABEL[quest.category] : `距离 ${distance}m`;
  }

  private distance(quest: QuestInfo): number | null {
    const { playerX, playerZ } = this.status;
    if (typeof playerX !== 'number' || typeof playerZ !== 'number') return null;
    return Math.round(Math.hypot(quest.targetX - playerX, quest.targetZ - playerZ));
  }

  private syncOrientation(): void {
    const forced = document.body.classList.contains('force-landscape');
    const portrait = window.innerHeight > window.innerWidth && !forced;
    this.root.classList.toggle('qb2-portrait', portrait);
  }

  private trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const controls = Array.from(this.root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      .filter((button) => button.getClientRects().length);
    const boundary = event.shiftKey ? controls.at(0) : controls.at(-1);
    if (boundary !== document.activeElement) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls.at(0))?.focus();
  }
}
