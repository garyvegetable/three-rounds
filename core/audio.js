// 预烘焙 MP3 音效与循环节拍 BGM 播放器（零运行时 AudioContext 合成，支持前后台自动暂停恢复）

const SFX_NAMES = [
  'dash',
  'wall',
  'lock',
  'spawn',
  'overdrive_ready',
  'slay',
  'death',
  'collect_1',
  'collect_2',
  'collect_3',
  'collect_4',
  'collect_5',
  'collect_6',
  'collect_7',
  'collect_8',
  'graze_1',
  'graze_2',
  'graze_3',
  'graze_4',
  'graze_5',
];

const pools = new Map();
let bgmAudio = null;
let bgmWanted = false;
let unlocked = false;
let paused = false;

function getClipUrl(name) {
  return new URL(`../assets/sfx/${name}.mp3`, import.meta.url).href;
}

function getPool(name) {
  if (!pools.has(name)) {
    const url = getClipUrl(name);
    const list = [];
    for (let i = 0; i < 3; i++) {
      const a = new Audio(url);
      a.preload = 'auto';
      list.push(a);
    }
    pools.set(name, { list, idx: 0 });
  }
  return pools.get(name);
}

function ensureBgm() {
  if (bgmAudio || typeof Audio === 'undefined') return bgmAudio;
  bgmAudio = new Audio(getClipUrl('bgm_pulse'));
  bgmAudio.loop = true;
  bgmAudio.preload = 'auto';
  bgmAudio.volume = 0.28;
  return bgmAudio;
}

export function unlockAudio() {
  if (typeof Audio === 'undefined') return;
  if (!unlocked) {
    unlocked = true;
    for (const name of SFX_NAMES) {
      getPool(name);
    }
    ensureBgm();
  }
  bgmWanted = true;
  if (!paused && bgmAudio && bgmAudio.paused) {
    try {
      const p = bgmAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }
}

export function setAudioPaused(nextPaused) {
  paused = Boolean(nextPaused);
  if (paused) {
    if (bgmAudio && !bgmAudio.paused) {
      try {
        bgmAudio.pause();
      } catch (_) {}
    }
    for (const { list } of pools.values()) {
      for (const a of list) {
        if (!a.paused) {
          try {
            a.pause();
          } catch (_) {}
        }
      }
    }
  } else if (unlocked && bgmWanted && bgmAudio && bgmAudio.paused) {
    try {
      const p = bgmAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }
}

export function playSfx(name, volume = 0.8) {
  if (paused || typeof Audio === 'undefined') return;
  unlockAudio();
  const pool = getPool(name);
  const a = pool.list[pool.idx % pool.list.length];
  pool.idx += 1;
  try {
    a.currentTime = 0;
    a.volume = Math.max(0, Math.min(1, volume));
    const p = a.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {}
}

export function playCollectStep(comboIndex) {
  const step = ((Math.max(1, comboIndex) - 1) % 8) + 1;
  playSfx(`collect_${step}`, 0.86);
}

export function playGrazeStep(streak) {
  const step = Math.min(5, Math.max(1, streak));
  playSfx(`graze_${step}`, 0.9);
}

export function vibrate(type = 'light') {
  try {
    if (typeof window !== 'undefined' && window.dy) {
      if (type === 'heavy' && window.dy.vibrateLong) {
        window.dy.vibrateLong();
        return;
      }
      if (window.dy.vibrateShort) {
        window.dy.vibrateShort({ type: type === 'medium' ? 'medium' : 'light' });
        return;
      }
    }
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(type === 'heavy' ? 45 : type === 'medium' ? 18 : 10);
    }
  } catch (_) {}
}
