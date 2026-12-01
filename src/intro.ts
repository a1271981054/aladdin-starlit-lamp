/**
 * 启动片头：全屏播放 10 秒片头影片（横屏 / 竖屏各一条，按当前屏幕方向自动选）。
 * - 同一标签页会话内只播一次（sessionStorage），刷新不再打扰
 * - 自动播放被拦时降级为静音播放，并给一个「开声」按钮
 * - 跳过按钮 / Esc / 播放结束 均淡出到标题页
 * - 资源加载失败或超时直接放行，不会卡死在黑屏
 */
const SESSION_KEY = 'aladdin.introPlayed';
// 用相对路径，兼容根目录与子路径部署（vite base: './'）
const BASE = '';
const FADE_MS = 620;

export function setupIntroSplash(): void {
  const screen = document.getElementById('intro-screen');
  const video = document.getElementById('intro-video') as HTMLVideoElement | null;
  if (!screen || !video) return;

  let alreadyPlayed = false;
  try {
    alreadyPlayed = sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    /* 隐私模式下读不到，就照常播 */
  }
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (alreadyPlayed || reduceMotion) {
    screen.remove();
    return;
  }

  const wide = window.innerWidth >= window.innerHeight;
  const file = wide ? 'opening-16x9' : 'opening-9x16';
  const poster = `${BASE}video/${file}.jpg`;
  screen.style.backgroundImage = `url("${poster}")`;
  video.poster = poster;
  video.src = `${BASE}video/${file}.mp4`;

  const skipBtn = document.getElementById('intro-skip');
  const soundBtn = document.getElementById('intro-sound');
  const progressBar = document.getElementById('intro-progress-bar');

  let done = false;

  const finish = (): void => {
    if (done) return;
    done = true;
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      /* 忽略 */
    }
    video.pause();
    screen.classList.add('is-leaving');
    window.setTimeout(() => {
      video.removeAttribute('src');
      video.load();
      screen.remove();
    }, FADE_MS);
  };

  const play = async (): Promise<void> => {
    try {
      // 先试着带声音播（浏览器若已放行就不用降级）
      video.muted = false;
      await video.play();
      soundBtn?.classList.add('hidden');
    } catch {
      // 通行做法：静音自动播放，把开声权交还给用户
      video.muted = true;
      soundBtn?.classList.remove('hidden');
      try {
        await video.play();
      } catch {
        finish();
      }
    }
  };

  let started = false;
  const start = (): void => {
    if (started || done) return;
    started = true;
    void play();
  };

  video.addEventListener('canplay', start, { once: true });
  video.addEventListener('ended', finish);
  video.addEventListener('error', finish);

  video.addEventListener('timeupdate', () => {
    if (!progressBar || !video.duration) return;
    const pct = Math.min(video.currentTime / video.duration, 1);
    progressBar.style.transform = `scaleX(${pct})`;
  });

  skipBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    finish();
  });

  soundBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    video.muted = false;
    video.volume = 1;
    void video.play().catch(() => undefined);
    soundBtn.classList.add('hidden');
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || event.key === 'Enter') finish();
  });

  // 网络慢或资源缺失时别把人困在黑屏里
  window.setTimeout(() => {
    if (!started) finish();
  }, 8000);
}
