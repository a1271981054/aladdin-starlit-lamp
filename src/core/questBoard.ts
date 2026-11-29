import { questArtwork, type QuestArtwork } from './questArtwork';
import type { QuestInfo } from './types';

const SLIDE_INTERVAL_MS = 4800;

export class QuestBoard {
  private quests: QuestInfo[] = [];
  private category: QuestInfo['category'] = 'main';
  private trackedId = '';
  private selected?: QuestInfo;
  private slides: QuestArtwork[] = [];
  private slide = 0;
  private touchStart?: { x: number; y: number };
  private restoreFocus?: HTMLElement;
  private slideTimer?: number;
  private playbackOverride?: boolean;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly browser: HTMLElement;
  private readonly list: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly listToggle: HTMLButtonElement;
  private readonly track: HTMLButtonElement;
  private readonly art: HTMLImageElement;
  private readonly count: HTMLElement;
  private readonly next: HTMLButtonElement;
  private readonly play: HTMLButtonElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly selectionByCategory: Partial<Record<QuestInfo['category'], string>> = {};

  constructor(private readonly root: HTMLElement, onTrack: (id: string) => void) {
    this.browser = this.element('qb-browser');
    this.list = this.element('qb-list');
    this.detail = this.element('qb-detail');
    this.listToggle = this.element('qb-toggle-list');
    this.track = this.element('qb-track');
    this.art = this.element('qb-art');
    this.count = this.element('qb-image-count');
    this.next = this.element('qb-next');
    this.play = this.element('qb-play');
    this.tabs = [this.element('tab-qb-main'), this.element('tab-qb-side')];
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(this.root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        .filter((button) => button.getClientRects().length);
      const boundary = event.shiftKey ? controls.at(0) : controls.at(-1);
      if (boundary !== document.activeElement) return;
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls.at(0))?.focus();
    });
    this.tabs.forEach((tab, i) => tab.addEventListener('click', () => {
      const category = i === 0 ? 'main' : 'side';
      if (this.category !== category) {
        this.category = category;
        this.renderList();
      }
      this.setListOpen(true);
    }));
    this.listToggle.addEventListener('click', () => this.setListOpen(this.browser.classList.contains('hidden')));
    this.element('qb-list-shade').addEventListener('click', () => this.dismissList());
    this.next.addEventListener('click', () => this.moveSlide(1));
    this.play.addEventListener('click', () => {
      this.playbackOverride = !this.isPlaying();
      this.updatePlayback();
    });
    this.reducedMotion.addEventListener('change', () => this.updatePlayback());
    document.addEventListener('visibilitychange', () => this.updatePlayback());
    this.element('qb-gallery').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      this.moveSlide(e.key === 'ArrowLeft' ? -1 : 1);
    });
    this.art.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.touchStart = { x: e.clientX, y: e.clientY };
      this.art.setPointerCapture(e.pointerId);
    });
    this.art.addEventListener('pointerup', (e) => {
      const start = this.touchStart;
      this.touchStart = undefined;
      if (!start) return;
      const rotated = document.body.classList.contains('force-landscape');
      const dx = rotated ? e.clientY - start.y : e.clientX - start.x;
      const dy = rotated ? start.x - e.clientX : e.clientY - start.y;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.4) this.moveSlide(dx < 0 ? 1 : -1);
    });
    this.art.addEventListener('pointercancel', () => { this.touchStart = undefined; });
    this.track.addEventListener('click', () => {
      if (!this.selected || this.selected.completed) return;
      onTrack(this.selected.id);
    });
  }

  open(quests: QuestInfo[], trackedId: string): void {
    this.restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.quests = quests;
    this.trackedId = trackedId;
    this.category = quests.find((q) => q.id === trackedId)?.category ?? 'main';
    this.selectionByCategory[this.category] = trackedId;
    this.root.classList.remove('hidden');
    this.setListOpen(false, false);
    this.renderList();
    this.tabs[this.category === 'main' ? 0 : 1].focus({ preventScroll: true });
  }

  close(restoreFocus = true): void {
    this.root.classList.add('hidden');
    this.setListOpen(false, false);
    if (restoreFocus) this.restoreFocus?.focus({ preventScroll: true });
    this.restoreFocus = undefined;
  }

  dismissList(): boolean {
    if (this.browser.classList.contains('hidden')) return false;
    this.setListOpen(false);
    return true;
  }

  private element<T extends HTMLElement = HTMLElement>(id: string): T {
    return this.root.querySelector<T>(`#${id}`)!;
  }

  private renderList(): void {
    const filtered = this.quests.filter((q) => q.category === this.category);
    this.tabs.forEach((tab, index) => {
      const active = index === (this.category === 'main' ? 0 : 1);
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));
    });
    this.element('qb-list-title').textContent = this.category === 'main' ? '主线任务' : '支线与探索';
    this.element('qb-stats').textContent = `${filtered.filter((q) => q.completed).length}/${filtered.length} 已完成`;
    this.list.replaceChildren();
    for (const q of filtered) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'qb-item';
      button.dataset.questId = q.id;
      button.innerHTML = '<span class="qb-item-marker" aria-hidden="true"></span><span class="qb-item-title"></span><span class="qb-item-status"></span>';
      const title = q.title.replace(/^【[^】]+】/, '');
      button.querySelector('.qb-item-title')!.textContent = title;
      button.addEventListener('click', () => {
        this.select(q);
        this.setListOpen(false);
      });
      this.list.append(button);
    }
    this.list.scrollTop = 0;
    const initial = filtered.find((q) => q.id === this.selectionByCategory[this.category]) ??
      filtered.find((q) => q.id === this.trackedId) ?? filtered.find((q) => !q.completed) ?? filtered[0];
    this.selected = undefined;
    this.detail.classList.toggle('hidden', !initial);
    if (initial) this.select(initial);
    else {
      this.slides = [];
      this.updatePlayback();
    }
  }

  private setListOpen(open: boolean, focus = true): void {
    this.browser.classList.toggle('hidden', !open);
    this.element('qb-list-shade').classList.toggle('hidden', !open);
    this.listToggle.setAttribute('aria-expanded', String(open));
    this.detail.inert = open;
    if (focus) {
      const selected = open ? this.list.querySelector<HTMLButtonElement>('[aria-current="true"]') : null;
      if (selected) selected.focus();
      else this.listToggle.focus({ preventScroll: true });
    }
    this.updatePlayback();
  }

  private select(q: QuestInfo): void {
    this.selected = q;
    this.selectionByCategory[q.category] = q.id;
    const title = q.title.replace(/^【[^】]+】/, '');
    this.element('qb-detail-title').textContent = title;
    this.element('qb-description').textContent = q.description;
    const progress = Math.min(q.current, q.target);
    this.element('qb-progress').textContent = `${progress} / ${q.target}`;
    const meter = this.element('qb-progressbar');
    meter.setAttribute('aria-valuemax', String(q.target));
    meter.setAttribute('aria-valuenow', String(progress));
    meter.style.setProperty('--qb-progress', `${q.target ? progress / q.target * 100 : 0}%`);
    this.renderRewards(q.rewardText);
    this.slides = questArtwork(q.id, title, q.category);
    this.slide = 0;
    this.renderSlide();
    this.updateStatus();
    this.detail.querySelector('.qb-detail-scroll')!.scrollTop = 0;
  }

  private renderRewards(text: string): void {
    const box = this.element('qb-reward');
    box.replaceChildren();
    for (const label of text.split('·').map((reward) => reward.trim()).filter(Boolean)) {
      const reward = document.createElement('span');
      reward.className = 'qb-reward';
      const icon = document.createElement('span');
      if (label.includes('飞毯')) {
        icon.className = 'action-art';
        icon.style.setProperty('--art-x', '100%');
        icon.style.setProperty('--art-y', '0%');
      } else {
        icon.className = 'utility-art';
        icon.dataset.art = label.includes('金币') ? 'coin' : label.includes('魔戒') ? 'ring' : label.includes('灯') ? 'lamp' : 'star';
      }
      icon.setAttribute('aria-hidden', 'true');
      reward.append(icon, label);
      box.append(reward);
    }
  }

  private updateStatus(): void {
    for (const button of this.list.querySelectorAll<HTMLButtonElement>('.qb-item')) {
      const q = this.quests.find((item) => item.id === button.dataset.questId)!;
      button.setAttribute('aria-current', String(q.id === this.selected?.id));
      const status = q.completed ? 'done' : q.id === this.trackedId ? 'tracked' : 'open';
      button.dataset.state = status;
      button.querySelector('.qb-item-status')!.textContent = status === 'done' ? '完成' :
        status === 'tracked' ? '追踪中' : q.target > 1 ? `${q.current}/${q.target}` : '';
    }
    const q = this.selected;
    if (!q) return;
    const tracked = q.id === this.trackedId && !q.completed;
    const state = this.element('qb-detail-state');
    state.textContent = q.completed ? '已完成' : tracked ? '追踪中' : q.category === 'main' ? '主线' : '支线';
    state.dataset.state = q.completed ? 'done' : tracked ? 'tracked' : 'open';
    this.track.disabled = q.completed;
    this.element('qb-track-label').textContent = q.completed ? '已完成' : tracked ? '继续任务' : '追踪并返回';
  }

  private moveSlide(step: number): void {
    if (this.slides.length < 2) return;
    this.slide = (this.slide + step + this.slides.length) % this.slides.length;
    this.renderSlide();
  }

  private renderSlide(): void {
    const art = this.slides[this.slide];
    this.art.src = art.src;
    this.art.alt = art.alt;
    const multiple = this.slides.length > 1;
    this.element('qb-gallery-controls').classList.toggle('hidden', !multiple);
    this.count.textContent = `${this.slide + 1}/${this.slides.length}`;
    this.next.setAttribute('aria-label', `下一张插图，当前第 ${this.slide + 1} 张，共 ${this.slides.length} 张`);
    this.updatePlayback();
  }

  private isPlaying(): boolean {
    return this.playbackOverride ?? !this.reducedMotion.matches;
  }

  private updatePlayback(): void {
    window.clearTimeout(this.slideTimer);
    this.slideTimer = undefined;
    const playing = this.isPlaying();
    this.play.dataset.playing = String(playing);
    this.play.setAttribute('aria-label', playing ? '暂停插图轮播' : '播放插图轮播');
    if (playing && this.slides.length > 1 && !document.hidden && this.browser.classList.contains('hidden') &&
      !this.root.classList.contains('hidden')) {
      this.slideTimer = window.setTimeout(() => this.moveSlide(1), SLIDE_INTERVAL_MS);
    }
  }
}
