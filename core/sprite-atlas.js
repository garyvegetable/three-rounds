// 《三回合 2.0 · 纯光焰能量体》TsubuNova 16 帧体积光效序列图集加载器
// 兼容 GitHub Pages 子路径（相对 import.meta.url 解析）及 Node 无头单测环境（自动降级）

export const SPRITE_MANIFEST = {
  orbFire: { file: 'vfx-orb-fire.png', type: 'flipbook', cols: 4, rows: 4, frames: 16, tile: 128, pad: 2 },
  flameBurst: { file: 'vfx-flame-burst.png', type: 'flipbook', cols: 4, rows: 4, frames: 16, tile: 128, pad: 2 },
  slashHit: { file: 'vfx-slash-hit.png', type: 'flipbook', cols: 4, rows: 4, frames: 16, tile: 128, pad: 2 },
  flashBurst: { file: 'vfx-flash-burst.png', type: 'flipbook', cols: 4, rows: 4, frames: 16, tile: 128, pad: 2 },
};

export const SPRITE_KEYS = Object.keys(SPRITE_MANIFEST);

let cachedBank = null;

function resolveSpriteUrl(file) {
  try {
    return new URL(`../assets/sprites/${file}`, import.meta.url).href;
  } catch {
    return `./assets/sprites/${file}`;
  }
}

export function getSpriteBank() {
  if (cachedBank) return cachedBank;

  const bank = {};
  const canLoad = typeof Image !== 'undefined';

  for (const key of SPRITE_KEYS) {
    const spec = SPRITE_MANIFEST[key];
    const entry = {
      key,
      spec,
      img: null,
      ready: false,
      failed: false,
      version: 0,
    };
    if (canLoad) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        entry.img = img;
        entry.ready = img.naturalWidth > 0 && img.naturalHeight > 0;
        entry.version += 1;
      };
      img.onerror = () => {
        entry.failed = true;
      };
      img.src = resolveSpriteUrl(spec.file);
    }
    bank[key] = entry;
  }

  cachedBank = bank;
  return bank;
}

// 计算 4×4 序列帧单格 UV 与像素裁剪框（跳过 2px 防出血 gutter）
export function getFlipbookCell(spec, progress) {
  const frames = spec.frames || spec.cols * spec.rows;
  const idx = Math.max(0, Math.min(frames - 1, Math.floor(progress * frames)));
  const col = idx % spec.cols;
  const row = Math.floor(idx / spec.cols);
  const tile = spec.tile;
  const pad = spec.pad || 0;
  const inner = tile - pad * 2;
  const atlasW = spec.cols * tile;
  const atlasH = spec.rows * tile;
  const sx = col * tile + pad;
  const sy = row * tile + pad;
  return {
    index: idx,
    sx,
    sy,
    sw: inner,
    sh: inner,
    u0: sx / atlasW,
    v0: sy / atlasH,
    u1: (sx + inner) / atlasW,
    v1: (sy + inner) / atlasH,
  };
}

// 猩红焰核连续自转积分器（移动/冲刺时飙到高速狂转，停顿时沉稳旋燃，零角度跳变）
const ghostSpinState = new WeakMap();
export function getGhostSpinAngle(g, isDead = false) {
  let rec = ghostSpinState.get(g);
  if (!rec) {
    rec = {
      angle: (g.id || 0) * 1.37,
      lastAge: g.age || 0,
      lastX: g.x || 0,
      lastY: g.y || 0,
    };
    ghostSpinState.set(g, rec);
    return rec.angle;
  }
  const da = Math.max(0, Math.min(0.1, (g.age || 0) - rec.lastAge));
  if (!isDead && da > 0) {
    const dist = Math.hypot((g.x || 0) - rec.lastX, (g.y || 0) - rec.lastY);
    const speed = dist / da;
    const isMovingFast = g.dashing || speed > 90;
    const omega = !g.armed ? 2.0 : isMovingFast ? 17.5 : 3.2;
    const dir = (g.id || 0) % 2 === 0 ? 1 : -1;
    rec.angle += da * omega * dir;
  }
  rec.lastAge = g.age || 0;
  rec.lastX = g.x || 0;
  rec.lastY = g.y || 0;
  return rec.angle;
}
