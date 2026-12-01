/**
 * 标题页动态背景：一段极慢的循环影片，叠在静态主视觉之上。
 * - 惰性加载：等片头关掉、标题页真正露出来才开始下载，不和启动片头抢带宽
 * - 回到标题页（首页按钮）自动续播，进游戏 / 切到后台自动暂停
 * - 加载失败就保持静态主视觉，不出现黑块
 */
const SOURCE = 'video/title-bg.mp4';
const POSTER = 'video/title-bg.jpg';
// 片源是推镜 + 倒放拼成的无缝循环，放慢一点更像"呼吸"
const RATE = 0.6;
const FADE_MS = 900;

export function setupTitleBackdrop(): void {
  const screen = document.getElementById('title-screen');
  const video = document.getElementById('title-bg-video') as HTMLVideoElement | null;
  if (!screen || !video) return;

  let requested = false;
  let failed = false;

  const ensureLoaded = (): void => {
    if (requested || failed) return;
    requested = true;
    video.poster = POSTER;
    video.src = SOURCE;
    video.defaultPlaybackRate = RATE;
    video.playbackRate = RATE;
    video.load();
  };

  const sync = (): void => {
    const introGone = !document.getElementById('intro-screen');
    const titleVisible = !screen.classList.contains('hidden');
    if (failed) return;
    if (!introGone || !titleVisible || document.hidden) {
      if (!video.paused) video.pause();
      return;
    }
    ensureLoaded();
    void video.play().catch(() => {
      /* 自动播放被拦也无所谓，静态主视觉还在 */
    });
  };

  video.addEventListener(
    'canplay',
    () => {
      if (failed) return;
      video.playbackRate = RATE;
      video.classList.add('is-ready');
    },
    { once: true }
  );

  video.addEventListener('error', () => {
    failed = true;
    video.classList.remove('is-ready');
    video.removeAttribute('src');
    video.load();
  });

  new MutationObserver(sync).observe(screen, { attributes: true, attributeFilter: ['class'] });
  // 片头元素被移除的那一刻也同步一次
  const app = document.getElementById('app');
  if (app) new MutationObserver(sync).observe(app, { childList: true });
  document.addEventListener('visibilitychange', sync);

  window.setTimeout(() => {
    sync();
    // 片头还在播时，等它退场
    if (!document.getElementById('intro-screen')) return;
    const timer = window.setInterval(() => {
      if (document.getElementById('intro-screen')) return;
      window.clearInterval(timer);
      sync();
    }, 600);
    window.setTimeout(() => window.clearInterval(timer), FADE_MS + 16000);
  }, 400);
}
