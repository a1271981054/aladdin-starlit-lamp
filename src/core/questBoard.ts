import { questArtwork, type QuestArtwork } from './questArtwork';
import type { QuestInfo } from './types';

export class QuestBoard {
  private quests: QuestInfo[] = [];
  private category: QuestInfo['category'] = 'main';
  private trackedId = '';
  private selected?: QuestInfo;
  private slides: QuestArtwork[] = [];
  private slide = 0;
  private touchStart?: { x: number; y: number };
  private restoreFocus?: HTMLElement;
  private readonly list: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly back: HTMLButtonElement;
  private readonly track: HTMLButtonElement;
  private readonly art: HTMLImageElement;
  private readonly count: HTMLElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly selectionByCategory: Partial<Record<QuestInfo['category'], string>> = {};

  constructor(private readonly root: HTMLElement, onTrack: (id: string) => void) {
    this.list = this.element('qb-list');
    this.detail = this.element('qb-detail');
    this.back = this.element('qb-back');
    this.track = this.element('qb-track');
    this.art = this.element('qb-art');
    this.count = this.element('qb-image-count');
    this.prev = this.element('qb-prev');
    this.next = this.element('qb-next');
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
      this.category = i === 0 ? 'main' : 'side';
      this.renderList();
    }));
    this.back.addEventListener('click', () => {
      this.root.classList.remove('qb-detail-open');
      this.list.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
    });
    this.prev.addEventListener('click', () => this.moveSlide(-1));
    this.next.addEventListener('click', () => this.moveSlide(1));
    this.element('qb-gallery').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      this.moveSlide(e.key === 'ArrowLeft' ? -1 : 1);
    });
    this.art.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.touchStart = { x: e.clientX, y: e.clientY };
      this.art.setPointerCapture(e.pointerId);
    });
    this.art.addEventListener('pointerup', (e) => {
      const start = this.touchStart;
      this.touchStart = undefined;
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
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
    this.renderList();
    this.tabs[this.category === 'main' ? 0 : 1].focus({ preventScroll: true });
  }

  close(): void {
    this.root.classList.add('hidden');
    this.restoreFocus?.focus({ preventScroll: true });
    this.restoreFocus = undefined;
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
    this.element('qb-main-count').textContent = String(this.quests.filter((q) => q.category === 'main' && !q.completed).length);
    this.element('qb-side-count').textContent = String(this.quests.filter((q) => q.category === 'side' && !q.completed).length);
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
        this.root.classList.add('qb-detail-open');
        if (this.back.getClientRects().length) this.back.focus();
      });
      this.list.append(button);
    }
    this.list.scrollTop = 0;
    this.root.classList.remove('qb-detail-open');
    const initial = filtered.find((q) => q.id === this.selectionByCategory[this.category]) ??
      filtered.find((q) => q.id === this.trackedId) ?? filtered.find((q) => !q.completed) ?? filtered[0];
    this.selected = undefined;
    this.detail.classList.toggle('hidden', !initial);
    if (initial) {
      this.select(initial);
      this.list.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    }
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
    this.renderDots();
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
      icon.className = 'utility-art';
      icon.dataset.art = label.includes('金币') ? 'coin' : label.includes('魔戒') ? 'ring' : label.includes('灯') ? 'lamp' : 'star';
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

  private renderDots(): void {
    const dots = this.element('qb-gallery-dots');
    dots.replaceChildren();
    if (this.slides.length < 2) return;
    for (let i = 0; i < this.slides.length; i++) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', `查看第 ${i + 1} 张插图`);
      dot.addEventListener('click', () => {
        this.slide = i;
        this.renderSlide();
      });
      dots.append(dot);
    }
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
    this.prev.classList.toggle('hidden', !multiple);
    this.next.classList.toggle('hidden', !multiple);
    this.element('qb-gallery-controls').classList.toggle('hidden', !multiple);
    Array.from(this.element('qb-gallery-dots').children).forEach((dot, i) => dot.setAttribute('aria-current', String(this.slide === i)));
    this.count.textContent = `${this.slide + 1}/${this.slides.length}`;
  }
}
