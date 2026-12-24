// 双轨零卡顿预烘焙 MP3 音频引擎：
// - 纯网页 / iPhone Safari：离线 MP3 预解码进内存 AudioBuffer（0.03ms 零阻塞真混音、真实音量控制、零运行时合成）
// - 真抖音小站容器：严格零 AudioContext，惰性精简 <audio> 池（<=8 活跃槽位 + 35ms 同类节流）

const PRIORITY_PRELOAD = ['dash', 'slay', 'collect_1', 'wall', 'overdrive_ready', 'graze_1', 'death', 'spawn'];
const HIGH_FREQ_SFX = new Set(['dash', 'wall', 'slay']);
const SFX_MIN_INTERVAL_MS = 35;
const MAX_DOM_AUDIO_POOLS = 8;

const domPools = new Map(); // name -> { list, idx, lastUsed }
const lastPlayTime = new Map(); // name -> ms
const webBuffers = new Map(); // name -> AudioBuffer
const webLoading = new Set();

let webCtx = null;
let webBgmNode = null;
let webBgmGain = null;
let domBgmAudio = null;
let bgmWanted = false;
let unlocked = false;
let paused = false;

export function isDouyinHost() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.dy && !window.dy.__isLocalFallback);
}

function getClipUrl(name) {
  return new URL(`../assets/sfx/${name}.mp3`, import.meta.url).href;
}

export function shouldThrottleSfx(name, nowMs, minIntervalMs = SFX_MIN_INTERVAL_MS) {
  const prev = lastPlayTime.get(name);
  if (prev != null && nowMs - prev < minIntervalMs) return true;
  lastPlayTime.set(name, nowMs);
  return false;
}

function ensureWebCtx() {
  if (webCtx || isDouyinHost() || typeof window === 'undefined') return webCtx;
  const Ctor = window['AudioContext'] || window['webkitAudioContext'];
  if (!Ctor) return null;
  try {
    webCtx = new Ctor();
  } catch (_) {
    webCtx = null;
  }
  return webCtx;
}

function decodeClipToWebBuffer(name) {
  if (!webCtx || webBuffers.has(name) || webLoading.has(name)) return;
  if (typeof fetch !== 'function') return;
  webLoading.add(name);
  fetch(getClipUrl(name))
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => {
      if (!buf || !webCtx) return null;
      return webCtx.decodeAudioData(buf);
    })
    .then((decoded) => {
      if (!decoded) return;
      webBuffers.set(name, decoded);
      if (name === 'bgm_pulse' && bgmWanted && !paused) {
        startWebBgm();
      }
    })
    .catch(() => {})
    .finally(() => {
      webLoading.delete(name);
    });
}

function startWebBgm() {
  if (!webCtx || paused || webBgmNode) return;
  const buf = webBuffers.get('bgm_pulse');
  if (!buf) {
    decodeClipToWebBuffer('bgm_pulse');
    return;
  }
  try {
    const src = webCtx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = webCtx.createGain();
    gain.gain.value = 0.28;
    src.connect(gain);
    gain.connect(webCtx.destination);
    src.start(0);
    webBgmNode = src;
    webBgmGain = gain;
  } catch (_) {}
}

function stopWebBgm() {
  if (webBgmNode) {
    try {
      webBgmNode.stop();
      webBgmNode.disconnect();
    } catch (_) {}
    webBgmNode = null;
  }
  if (webBgmGain) {
    try {
      webBgmGain.disconnect();
    } catch (_) {}
    webBgmGain = null;
  }
}

function getDomPool(name) {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (domPools.has(name)) {
    const entry = domPools.get(name);
    entry.lastUsed = now;
    return entry;
  }
  // 严格控制同时存在的 <audio> 槽位数，避免 iOS AVPlayer 管线过载
  if (domPools.size >= MAX_DOM_AUDIO_POOLS) {
    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [k, v] of domPools.entries()) {
      if (v.lastUsed < oldestTime) {
        oldestTime = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      const old = domPools.get(oldestKey);
      for (const a of old.list) {
        try {
          a.pause();
          a.src = '';
        } catch (_) {}
      }
      domPools.delete(oldestKey);
    }
  }

  const url = getClipUrl(name);
  const slots = HIGH_FREQ_SFX.has(name) ? 2 : 1;
  const list = [];
  for (let i = 0; i < slots; i++) {
    const a = new Audio(url);
    a.preload = 'none';
    list.push(a);
  }
  const entry = { list, idx: 0, lastUsed: now };
  domPools.set(name, entry);
  return entry;
}

function ensureDomBgm() {
  if (domBgmAudio || typeof Audio === 'undefined') return domBgmAudio;
  domBgmAudio = new Audio(getClipUrl('bgm_pulse'));
  domBgmAudio.loop = true;
  domBgmAudio.preload = 'metadata';
  domBgmAudio.volume = 0.28;
  return domBgmAudio;
}

export function unlockAudio() {
  bgmWanted = true;

  // 纯网页 / iPhone Safari 轨：0 同步阻塞，后台异步解码预烘焙 MP3
  const ctx = ensureWebCtx();
  if (ctx) {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
    if (!unlocked) {
      unlocked = true;
      decodeClipToWebBuffer('bgm_pulse');
      // 错峰预热最常用音效，不抢占首点帧
      for (let i = 0; i < PRIORITY_PRELOAD.length; i++) {
        const clip = PRIORITY_PRELOAD[i];
        setTimeout(() => decodeClipToWebBuffer(clip), 20 + i * 35);
      }
    }
    if (!paused) startWebBgm();
    return;
  }

  // 真抖音容器轨：惰性精简 <audio>，首点绝不预建 61 个媒体实例
  if (typeof Audio === 'undefined') return;
  if (!unlocked) {
    unlocked = true;
    ensureDomBgm();
  }
  if (!paused && domBgmAudio && domBgmAudio.paused) {
    try {
      const p = domBgmAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }
}

export function setAudioPaused(nextPaused) {
  paused = Boolean(nextPaused);
  if (webCtx) {
    if (paused) {
      stopWebBgm();
      if (webCtx.state === 'running' && typeof webCtx.suspend === 'function') {
        try {
          webCtx.suspend().catch(() => {});
        } catch (_) {}
      }
    } else {
      if (webCtx.state === 'suspended' && typeof webCtx.resume === 'function') {
        try {
          webCtx.resume().catch(() => {});
        } catch (_) {}
      }
      if (unlocked && bgmWanted) startWebBgm();
    }
    return;
  }

  if (paused) {
    if (domBgmAudio && !domBgmAudio.paused) {
      try {
        domBgmAudio.pause();
      } catch (_) {}
    }
    for (const { list } of domPools.values()) {
      for (const a of list) {
        if (!a.paused) {
          try {
            a.pause();
          } catch (_) {}
        }
      }
    }
  } else if (unlocked && bgmWanted && domBgmAudio && domBgmAudio.paused) {
    try {
      const p = domBgmAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }
}

export function playSfx(name, volume = 0.8) {
  if (paused) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (shouldThrottleSfx(name, now)) return;

  unlockAudio();

  if (webCtx) {
    const buf = webBuffers.get(name);
    if (!buf) {
      decodeClipToWebBuffer(name);
      return;
    }
    try {
      const src = webCtx.createBufferSource();
      src.buffer = buf;
      const gain = webCtx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, volume));
      src.connect(gain);
      gain.connect(webCtx.destination);
      src.start(0);
    } catch (_) {}
    return;
  }

  if (typeof Audio === 'undefined') return;
  const pool = getDomPool(name);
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

export function getAudioStats() {
  let domAudioCount = domBgmAudio ? 1 : 0;
  for (const { list } of domPools.values()) domAudioCount += list.length;
  return {
    mode: webCtx ? 'web-audio-buffer' : 'dom-audio-pool',
    domAudioCount,
    decodedBuffers: webBuffers.size,
  };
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
