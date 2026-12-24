// 《三回合》原生 WebGL2 + Analytical SDF 实例化渲染器（零外部依赖）
// 3 Pass 架构：
//   Pass 1 (1 Draw Call): 全屏背景渐变 + 128 BPM 旋转竞技场 + 3格剑气弧 + 漫画半调网点 + 44条放射速度线 + RGB色散 + 黑白一闪帧
//   Pass 2 (1 Draw Call): GPU Instanced SDF 实体/特效合批（刀灵/四棘竖瞳红鬼/八角金玉/激光/切弦/拖尾/次元斩/闪电弧/火花粒子/冲击波/流光金珠）
//   Pass 3 (1~2 Draw Calls): 脏检查离屏 HUD 层 + 启动预烘焙巨型日漫拟声词印章图集

import {
  ARENA_RADIUS,
  PLAYER_RADIUS,
  GHOST_RADIUS,
  TARGET_RADIUS,
  GHOST_WARMUP_SEC,
  BULLSEYE_DIST,
  OVERDRIVE_MAX_CHARGE,
  OVERDRIVE_SHOCKWAVE_RADIUS,
  getAimChord,
  distPointToSegment,
} from './engine.js';
import { DESIGN_W, DESIGN_H, getHeatTier } from './renderer.js';
import { createHudLayer, createKanjiAtlas } from './hud-layer.js';
import { getSpriteBank, getFlipbookCell, getGhostSpinAngle, SPRITE_KEYS } from './sprite-atlas.js';

const BPM_PERIOD = 60 / 128;
export const MAX_INSTANCES = 1024;
export const INSTANCE_STRIDE = 16; // 4 x vec4 = 16 floats = 64 bytes per instance

// 4 档回合热度色板（预解析归一化 RGB，零每帧字符串拼接/解析）
const HEAT_GL_THEMES = [
  {
    bgInner: [0.075, 0.094, 0.18],
    bgMid: [0.035, 0.047, 0.094],
    bgOuter: [0.016, 0.02, 0.043],
    arenaInner: [0.071, 0.094, 0.188],
    ring: [0.49, 0.878, 1.0],
    grid: [0.49, 0.686, 1.0],
    rotSpeed: 0.04,
  },
  {
    bgInner: [0.141, 0.067, 0.133],
    bgMid: [0.063, 0.031, 0.078],
    bgOuter: [0.024, 0.016, 0.039],
    arenaInner: [0.102, 0.063, 0.141],
    ring: [1.0, 0.337, 0.525],
    grid: [1.0, 0.4, 0.569],
    rotSpeed: 0.14,
  },
  {
    bgInner: [0.125, 0.071, 0.22],
    bgMid: [0.055, 0.031, 0.122],
    bgOuter: [0.02, 0.016, 0.051],
    arenaInner: [0.094, 0.063, 0.204],
    ring: [0.737, 0.463, 1.0],
    grid: [0.706, 0.502, 1.0],
    rotSpeed: 0.28,
  },
  {
    bgInner: [0.173, 0.11, 0.043],
    bgMid: [0.078, 0.047, 0.024],
    bgOuter: [0.024, 0.016, 0.016],
    arenaInner: [0.125, 0.086, 0.051],
    ring: [1.0, 0.831, 0.322],
    grid: [1.0, 0.776, 0.361],
    rotSpeed: 0.42,
  },
];

// 颜色字符串预解析缓存（避免热点路径重复 parseInt）
const hexCache = new Map();
function parseHexRgb(hex, fallback = [1, 1, 1]) {
  if (!hex || typeof hex !== 'string') return fallback;
  let cached = hexCache.get(hex);
  if (cached) return cached;
  if (hex[0] === '#' && hex.length === 7) {
    cached = [
      parseInt(hex.slice(1, 3), 16) / 255,
      parseInt(hex.slice(3, 5), 16) / 255,
      parseInt(hex.slice(5, 7), 16) / 255,
    ];
  } else {
    cached = fallback;
  }
  hexCache.set(hex, cached);
  return cached;
}

function mangaSlamScale(age, fromScale = 2.45) {
  if (age < 0.08) {
    const k = age / 0.08;
    return fromScale + (0.9 - fromScale) * (k * k);
  }
  if (age < 0.16) {
    const k = (age - 0.08) / 0.08;
    return 0.9 + 0.18 * Math.sin(k * Math.PI * 0.5);
  }
  if (age < 0.24) {
    const k = (age - 0.16) / 0.08;
    return 1.08 - 0.08 * k;
  }
  return 1.0;
}

// ---------- Pass 1 Shader：全屏背景 + 竞技场 SDF + 速度线 + 半调网点 + 暗角 + 黑白一闪帧 ----------
const BG_VERT_SRC = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const BG_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uCanvasSize;
uniform vec3 uDesignTransform; // (scale, ox, oy)
uniform vec2 uArenaCenter;     // 含震屏/踢屏偏移后的设计坐标
uniform float uArenaScale;
uniform float uArenaR;         // 设计单位下的 ARENA_RADIUS
uniform float uElapsed;
uniform float uBeatPulse;
uniform float uRotSpeed;
uniform float uFocusAmt;
uniform float uChromatic;
uniform float uHalftoneAlpha;
uniform float uSpeedlines;
uniform vec3 uSpeedlineColor;
uniform vec3 uBgInner;
uniform vec3 uBgMid;
uniform vec3 uBgOuter;
uniform vec3 uArenaInner;
uniform vec3 uRingColor;
uniform vec3 uGridColor;
uniform float uIsOverdrive;
uniform float uIsDead;
uniform float uChargeCount;
uniform float uMaxCharge;
uniform float uScreenFlash;
uniform vec3 uFlashColor;
uniform vec4 uWallFlashes[4];  // (angle, k, active, 0)

// 黑白漫画一闪帧（Impact Frame）专用 uniforms
uniform float uImpactActive;   // 0 或 1
uniform float uImpactPhase;    // 0..1
uniform vec4 uImpactSlash;     // (ax, ay, bx, by) in arena space
uniform vec3 uImpactFocus;     // (fx, fy, multiSlash)
uniform vec3 uImpactAccent;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

float angleDiff(float a, float b) {
  float d = mod(a - b + PI, TAU) - PI;
  return abs(d);
}

float computeSpeedlines(vec2 dPos, float innerBase, float intensity, float seedPhase) {
  if (intensity <= 0.01) return 0.0;
  float r = length(dPos);
  if (r < innerBase) return 0.0;
  float ang = atan(dPos.y, dPos.x);
  float count = 44.0;
  float sector = TAU / count;
  float idx = floor((ang + PI) / sector);
  float centerA = -PI + (idx + 0.5) * sector + (mod(idx, 3.0) - 1.0) * 0.018;
  float jitter = sin(idx * 19.3 + seedPhase * 22.0) * 0.5 + 0.5;
  float innerR = innerBase + jitter * 115.0;
  if (r < innerR) return 0.0;
  float t = clamp((r - innerR) / 560.0, 0.0, 1.0);
  float spread = (0.008 + jitter * 0.02) * t;
  float ad = angleDiff(ang, centerA);
  float aa = max(0.0025, 1.6 / max(r, 1.0));
  return (1.0 - smoothstep(spread - aa, spread + aa, ad)) * min(0.92, intensity * 0.62);
}

void main() {
  // 屏幕像素坐标（左上角原点，与 Canvas 2D 完全一致）
  vec2 px = vec2(vUv.x * uCanvasSize.x, (1.0 - vUv.y) * uCanvasSize.y);
  // 设计空间坐标 (720 x 1560)
  vec2 dp = (px - uDesignTransform.yz) / uDesignTransform.x;
  // 竞技场逻辑坐标（原点在竞技场中心，单位 = ARENA_RADIUS）
  vec2 ap = (dp - uArenaCenter) / max(uArenaScale, 1e-4);
  float r = length(ap);
  float ang = atan(ap.y, ap.x);
  float pxArena = 1.0 / max(uDesignTransform.x * uArenaScale, 1e-4);

  // ===== 黑白漫画一闪帧（Impact Frame）=====
  if (uImpactActive > 0.5) {
    bool firstHalf = uImpactPhase < 0.52;
    vec3 col = firstHalf ? vec3(0.012, 0.012, 0.024) : vec3(0.969, 0.973, 0.988);
    vec3 ink = firstHalf ? vec3(1.0) : vec3(0.02, 0.024, 0.047);

    float sl = computeSpeedlines(dp - uArenaCenter, uArenaR * uArenaScale * 0.65, 1.45, uImpactPhase * 90.0);
    col = mix(col, ink, sl);

    // 粗墨外环
    float ringD = abs(r - uArenaR) - 4.0;
    col = mix(col, ink, 1.0 - smoothstep(-pxArena, pxArena, ringD));

    // 主斩线
    vec2 sa = uImpactSlash.xy;
    vec2 sb = uImpactSlash.zw;
    vec2 sdir = normalize(sb - sa + vec2(1e-5, 0.0));
    float sd = sdSeg(ap, sa - sdir * 240.0, sb + sdir * 240.0);
    float outerW = firstHalf ? 13.0 : 8.0;
    col = mix(col, ink, 1.0 - smoothstep(outerW - pxArena, outerW + pxArena, sd));
    col = mix(col, uImpactAccent, 1.0 - smoothstep(4.0 - pxArena, 4.0 + pxArena, sd));

    // 全屏多道次元斩
    if (uImpactFocus.z > 0.5) {
      float angles[5] = float[5](-0.62, 0.48, -1.25, 1.12, 0.05);
      for (int i = 0; i < 5; i++) {
        float a = angles[i];
        float off = (float(i) - 2.0) * 58.0;
        vec2 mid = uImpactFocus.xy * 0.4 + vec2(-sin(a), cos(a)) * off;
        vec2 dv = vec2(cos(a), sin(a)) * (uArenaR * 1.9);
        float msd = sdSeg(ap, mid - dv, mid + dv);
        float mw = (i % 2 == 0) ? 9.0 : 5.0;
        vec3 mc = (i % 2 == 0) ? ink : uImpactAccent;
        col = mix(col, mc, 1.0 - smoothstep(mw - pxArena, mw + pxArena, msd));
      }
    }

    // 冲击星芒核心
    vec2 fp = ap - uImpactFocus.xy;
    float starMask = 0.0;
    for (int i = 0; i < 4; i++) {
      float ra = float(i) * (PI * 0.25) + (firstHalf ? 0.0 : 0.2);
      float ca = cos(ra), sa2 = sin(ra);
      vec2 rp = vec2(fp.x * ca + fp.y * sa2, -fp.x * sa2 + fp.y * ca);
      float rLen = (i % 2 == 0) ? 160.0 : 95.0;
      float rWid = (i % 2 == 0) ? 14.0 : 8.0;
      float dStar = abs(rp.x) / rLen + abs(rp.y) / rWid - 1.0;
      starMask = max(starMask, 1.0 - smoothstep(-0.04, 0.04, dStar));
    }
    col = mix(col, uImpactAccent, starMask);
    col = mix(col, ink, 1.0 - smoothstep(26.0 - pxArena, 26.0 + pxArena, length(fp)));

    fragColor = vec4(col, 1.0);
    return;
  }

  // ===== 1. 全屏动态径向渐变背景（无缝铺满，零黑条）=====
  float bgDist = length(dp - uArenaCenter);
  float bgT = clamp((bgDist - 40.0) / (1560.0 * 0.78 - 40.0), 0.0, 1.0);
  vec3 col = bgT < 0.55
    ? mix(uBgInner, uBgMid, bgT / 0.55)
    : mix(uBgMid, uBgOuter, (bgT - 0.55) / 0.45);

  // ===== 1.1 少年漫画半调网点（Analytical Halftone Dots，上下斜角漫画带）=====
  if (uHalftoneAlpha > 0.02) {
    float topLine = mix(320.0, 240.0, clamp(dp.x / 720.0, 0.0, 1.0));
    float botLine = mix(1560.0 - 220.0, 1560.0 - 320.0, clamp(dp.x / 720.0, 0.0, 1.0));
    float inBand = max(
      1.0 - smoothstep(topLine - 2.0, topLine + 2.0, dp.y),
      smoothstep(botLine - 2.0, botLine + 2.0, dp.y)
    );
    if (inBand > 0.01) {
      vec2 cell = mod(dp, 16.0);
      float d1 = length(cell - vec2(4.0, 4.0)) - 2.2;
      float d2 = length(cell - vec2(12.0, 12.0)) - 2.2;
      float dotMask = 1.0 - smoothstep(-0.7, 0.7, min(d1, d2));
      col = mix(col, vec3(1.0), dotMask * inBand * min(0.8, uHalftoneAlpha) * 0.22);
    }
  }

  // ===== 1.5 外围 44 条日漫放射集中速度线 =====
  float sl = computeSpeedlines(dp - uArenaCenter, uArenaR * uArenaScale + 18.0, uSpeedlines, uElapsed);
  col = mix(col, uSpeedlineColor, sl);

  // ===== 2. 竞技场圆盘 + 128 BPM 旋转刻度（零 clip()！）=====
  float diskMask = 1.0 - smoothstep(uArenaR - pxArena, uArenaR + pxArena, r);
  if (diskMask > 0.001) {
    float arT = clamp((r - 12.0) / (uArenaR - 12.0), 0.0, 1.0);
    vec3 diskCol = arT < 0.84
      ? mix(uArenaInner, vec3(0.035, 0.047, 0.102), arT / 0.84)
      : mix(vec3(0.035, 0.047, 0.102), vec3(0.024, 0.031, 0.071), (arT - 0.84) / 0.16);

    // 2 道脉冲同心圆
    float gridAlpha = uFocusAmt > 0.18 ? 0.20 : 0.08 + uBeatPulse * 0.12;
    vec3 gCol = uFocusAmt > 0.18 ? vec3(0.392, 0.91, 1.0) : uGridColor;
    float gw = 0.75 + uBeatPulse * 0.6;
    float c1 = abs(r - uArenaR * (0.35 + uBeatPulse * 0.014)) - gw;
    float c2 = abs(r - uArenaR * (0.68 + uBeatPulse * 0.014)) - gw;
    float ringGrid = 1.0 - smoothstep(-pxArena, pxArena, min(c1, c2));
    diskCol = mix(diskCol, gCol, ringGrid * gridAlpha);

    // 旋转十字线 + 12 刻度
    float rotA = -uElapsed * uRotSpeed;
    float cr = cos(rotA), sr = sin(rotA);
    vec2 rap = vec2(ap.x * cr - ap.y * sr, ap.x * sr + ap.y * cr);
    float crossD = min(abs(rap.x), abs(rap.y)) - 0.75;
    float crossM = 1.0 - smoothstep(-pxArena, pxArena, crossD);

    float tickSector = TAU / 12.0;
    float rAng = atan(rap.y, rap.x);
    float tickIdx = floor((rAng + PI + tickSector * 0.5) / tickSector);
    float tickA = -PI + tickIdx * tickSector;
    float tickInner = uArenaR - (mod(tickIdx, 3.0) < 0.5 ? 18.0 : 10.0);
    float tickArcDist = angleDiff(rAng, tickA) * r;
    float tickM = (1.0 - smoothstep(0.75 - pxArena, 0.75 + pxArena, tickArcDist))
      * smoothstep(tickInner - pxArena, tickInner + pxArena, r);
    diskCol = mix(diskCol, uGridColor, max(crossM, tickM) * (0.07 + uBeatPulse * 0.07));

    col = mix(col, diskCol, diskMask);
  }

  // ===== 3. 竞技场外框 + 真解析 HDR 霓虹辉光 + RGB 色散 =====
  if (uChromatic > 0.04) {
    float shift = uChromatic * 9.0;
    float dRed = abs(length(ap - vec2(-shift, 0.0)) - uArenaR) - 2.25;
    float dCyan = abs(length(ap - vec2(shift, 0.0)) - uArenaR) - 2.25;
    col += vec3(1.0, 0.118, 0.353) * (1.0 - smoothstep(-pxArena, pxArena, dRed)) * uChromatic * 0.78;
    col += vec3(0.173, 0.941, 1.0) * (1.0 - smoothstep(-pxArena, pxArena, dCyan)) * uChromatic * 0.78;
  }

  float ringDist = abs(r - uArenaR);
  // 免费解析 HDR 外辉光（比 Canvas shadowBlur 快 100 倍！）
  float glowSigma = (uIsOverdrive > 0.5 ? 14.0 : 10.5) + uBeatPulse * 4.5;
  float glowAmt = exp(-ringDist / glowSigma) * (uIsOverdrive > 0.5 ? 0.62 : 0.38 + uBeatPulse * 0.24);
  col += uRingColor * glowAmt;

  float coreW = (uIsOverdrive > 0.5 ? 3.2 : 2.2) + uBeatPulse * 0.75;
  float coreM = 1.0 - smoothstep(coreW - pxArena, coreW + pxArena, ringDist);
  vec3 coreRingCol = uIsOverdrive > 0.5 ? vec3(1.0, 0.93, 0.55) : mix(uRingColor, vec3(1.0), 0.35);
  col = mix(col, coreRingCol, coreM * (uIsDead > 0.5 ? 0.85 : 0.95));

  // ===== 4. 3 格剑气外弧 + 子弹时间虚线外环 =====
  if (uIsDead < 0.5) {
    if (uFocusAmt > 0.08) {
      float fR = uArenaR + 23.0;
      float fD = abs(r - fR) - 1.6;
      float fAng = mod(ang + uElapsed * 0.55 + TAU * 4.0, TAU);
      float dashWave = step(0.45, fract(fAng * 32.0 / TAU));
      float fMask = (1.0 - smoothstep(-pxArena, pxArena, fD)) * dashWave;
      col += vec3(0.43, 0.95, 1.0) * fMask * uFocusAmt * 0.75;
    }

    float segR = uArenaR + 11.0 + uBeatPulse * 2.0;
    float segStep = TAU / max(uMaxCharge, 1.0);
    float normA = mod(ang + PI * 0.5 + TAU, TAU);
    float segIdx = floor(normA / segStep);
    float localA = mod(normA, segStep);
    float gap = 0.07;
    if (localA > gap && localA < segStep - gap) {
      bool filled = (uIsOverdrive > 0.5) || (segIdx < uChargeCount - 0.1);
      float sw = filled ? 3.0 : 1.5;
      float sdArc = abs(r - segR);
      float arcM = 1.0 - smoothstep(sw - pxArena, sw + pxArena, sdArc);
      vec3 arcCol = filled
        ? (uIsOverdrive > 0.5 ? vec3(1.0, 0.953, 0.627) : vec3(1.0, 0.824, 0.247))
        : vec3(0.55, 0.69, 0.90);
      if (filled) col += arcCol * exp(-sdArc / 7.5) * 0.42;
      col = mix(col, arcCol, arcM * (filled ? 0.96 : 0.2));
    }
  }

  // ===== 5. 撞壁弧光 =====
  for (int i = 0; i < 4; i++) {
    vec4 wf = uWallFlashes[i];
    if (wf.z > 0.5) {
      float k = wf.y;
      float span = 0.2 + k * 0.5;
      float ad = angleDiff(ang, wf.x);
      if (ad < span) {
        float taper = 1.0 - ad / span;
        float wHalf = 4.5 * (1.0 - k * 0.5) * taper;
        float dWf = abs(r - uArenaR);
        float mWf = (1.0 - smoothstep(wHalf - pxArena, wHalf + pxArena, dWf)) + exp(-dWf / 12.0) * 0.45 * taper;
        col += vec3(0.706, 0.988, 1.0) * mWf * (1.0 - k);
      }
    }
  }

  // ===== 6. 全屏闪白 + 子弹时间冷蓝暗角 =====
  if (uScreenFlash > 0.005) {
    col = mix(col, uFlashColor, min(0.4, uScreenFlash * 0.28));
  }
  if (uFocusAmt > 0.12 && uIsDead < 0.5) {
    float vigT = clamp((bgDist - uArenaR * uArenaScale * 0.85) / (1560.0 * 0.72 - uArenaR * uArenaScale * 0.85), 0.0, 1.0);
    col = mix(col, vec3(0.016, 0.094, 0.173), vigT * uFocusAmt * 0.44);
  }

  fragColor = vec4(col, 1.0);
}
`;

// ---------- Pass 2 Shader：GPU Instanced Analytical SDF 实体与特效合批 ----------
const INST_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;  // [-1..1] quad corner
layout(location = 1) in vec4 aGeom;    // kind 0: (ax, ay, bx, by); else: (cx, cy, hx, hy)
layout(location = 2) in vec4 aParams;  // (kind, angle, p1, p2)
layout(location = 3) in vec4 aColor;   // (r, g, b, alpha)
layout(location = 4) in vec4 aCore;    // (cr, cg, cb, glow)

uniform vec2 uCanvasSize;
uniform vec3 uDesignTransform; // (scale, ox, oy)

out vec2 vLocal;
out vec2 vHalfSize;
out vec4 vParams;
out vec4 vColor;
out vec4 vCore;
out float vSegLen;
out vec2 vWorldDesign;

void main() {
  float kind = aParams.x;
  vec2 worldDesign;

  if (kind < 0.5) {
    // kind 0: 解析胶囊/光刃/激光/拖尾/次元斩（aGeom = ax, ay, bx, by）
    vec2 a = aGeom.xy;
    vec2 b = aGeom.zw;
    vec2 mid = (a + b) * 0.5;
    vec2 delta = b - a;
    float len = length(delta);
    vec2 dir = len > 1e-4 ? (delta / len) : vec2(1.0, 0.0);
    vec2 norm = vec2(-dir.y, dir.x);
    float pad = aParams.z + aCore.w * 2.8 + 3.0;
    float halfL = len * 0.5 + pad;
    vSegLen = len * 0.5;
    vHalfSize = vec2(halfL, pad);
    vLocal = vec2(aCorner.x * halfL, aCorner.y * pad);
    worldDesign = mid + dir * vLocal.x + norm * vLocal.y;
  } else {
    // kind 1..6: 旋转缩放包围盒（aGeom = cx, cy, hx, hy）
    vec2 center = aGeom.xy;
    float pad = aCore.w * 2.6 + 6.0;
    vec2 boxHalf = aGeom.zw + vec2(pad);
    vHalfSize = aGeom.zw;
    vSegLen = 0.0;
    vLocal = aCorner * boxHalf;
    float ca = cos(aParams.y);
    float sa = sin(aParams.y);
    vec2 rot = vec2(vLocal.x * ca - vLocal.y * sa, vLocal.x * sa + vLocal.y * ca);
    worldDesign = center + rot;
  }

  vParams = aParams;
  vColor = aColor;
  vCore = aCore;
  vWorldDesign = worldDesign;

  vec2 px = worldDesign * uDesignTransform.x + uDesignTransform.yz;
  vec2 ndc = vec2(
    (px.x / uCanvasSize.x) * 2.0 - 1.0,
    1.0 - (px.y / uCanvasSize.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const INST_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vLocal;
in vec2 vHalfSize;
in vec4 vParams;
in vec4 vColor;
in vec4 vCore;
in float vSegLen;
in vec2 vWorldDesign;

out vec4 fragColor;

uniform float uPxPerDesign;
uniform vec3 uArenaClip; // (acx, acy, arenaR * arenaScale)

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float sdPolygon4(vec2 p, vec2 v0, vec2 v1, vec2 v2, vec2 v3) {
  vec2 pts[4] = vec2[4](v0, v1, v2, v3);
  float d = dot(p - pts[0], p - pts[0]);
  float s = 1.0;
  for (int i = 0, j = 3; i < 4; j = i, i++) {
    vec2 e = pts[j] - pts[i];
    vec2 w = p - pts[i];
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 cond = bvec3(p.y >= pts[i].y, p.y < pts[j].y, e.x * w.y > e.y * w.x);
    if (all(cond) || all(not(cond))) s *= -1.0;
  }
  return s * sqrt(d);
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  float kind = vParams.x;
  float aa = max(0.85, 1.25 / max(uPxPerDesign, 0.25));
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (kind < 0.5) {
    // ===== kind 0: 解析发光胶囊光刃 / 激光 / 拖尾 / 次元斩 =====
    float halfW = max(0.6, vParams.z);
    float coreRatio = vParams.w;
    float dx = max(abs(vLocal.x) - vSegLen, 0.0);
    float d = length(vec2(dx, vLocal.y));

    float body = 1.0 - smoothstep(halfW - aa, halfW + aa, d);
    float coreW = halfW * coreRatio;
    float core = coreW > 0.1 ? (1.0 - smoothstep(coreW - aa, coreW + aa, d)) : 0.0;
    float glow = vCore.w > 0.1 ? exp(-max(d - halfW * 0.4, 0.0) / max(vCore.w, 1.0)) * 0.55 : 0.0;

    alpha = clamp(max(body, glow), 0.0, 1.0) * vColor.a;
    if (alpha < 0.004) discard;
    col = mix(vColor.rgb, vCore.rgb, clamp(core, 0.0, 1.0));
    col += vColor.rgb * glow * 0.55;
    fragColor = vec4(col, alpha);
    return;
  }

  if (kind < 1.5) {
    // ===== kind 1: 纯粹 HDR 液态流光刀气（无硬黑描边，纯白极锋剑芒 + 青蓝/炽金解析光晕）=====
    vec2 p = vLocal / max(vHalfSize, vec2(1.0));
    float dBody = sdPolygon4(p, vec2(0.92, 0.0), vec2(-0.14, -0.44), vec2(-0.56, 0.0), vec2(-0.14, 0.44));
    float dRidge = sdPolygon4(p, vec2(0.72, 0.0), vec2(-0.10, -0.18), vec2(-0.38, 0.0), vec2(-0.10, 0.18));
    float dPx = dBody * min(vHalfSize.x, vHalfSize.y);
    float dRidgePx = dRidge * min(vHalfSize.x, vHalfSize.y);

    float glow = vCore.w > 0.1 ? exp(-max(dPx, 0.0) / max(vCore.w, 1.0)) * 0.72 : 0.0;
    float fillM = 1.0 - smoothstep(-aa, aa * 1.4, dPx);
    float ridgeM = 1.0 - smoothstep(-aa, aa * 1.2, dRidgePx);

    vec3 bodyCol = mix(vColor.rgb, vCore.rgb, fillM * 0.85);
    bodyCol = mix(bodyCol, vec3(1.0), ridgeM * 0.92);

    alpha = clamp(max(fillM, glow), 0.0, 1.0) * vColor.a;
    if (alpha < 0.004) discard;
    col = mix(vColor.rgb, bodyCol, fillM) + vColor.rgb * glow * 0.42;
    fragColor = vec4(col, alpha);
    return;
  }

  if (kind < 2.5) {
    // ===== kind 2: 猩红四棘竖瞳红鬼（1 实例画完鬼刺 + 竖瞳 + 血晕 + 金色✕斩杀锁！）=====
    float r = vParams.z;          // 基础半径（设计空间）
    float flags = vParams.w;      // bit0(>=1): overdriveLock; bit1(>=2): focusRing; bit2(>=4): killer
    bool hasLock = mod(flags, 2.0) >= 0.5;
    bool hasFocus = mod(floor(flags * 0.5), 2.0) >= 0.5;
    bool isKiller = flags >= 3.5;

    float d = length(vLocal);
    // 外层解析血气光环
    float aura = exp(-max(d - r * 0.7, 0.0) / max(vCore.w, 6.0)) * (isKiller ? 0.62 : 0.45);
    vec3 outCol = isKiller ? vec3(1.0) : vColor.rgb;
    float outA = aura;

    // 四刃旋转鬼刺（vParams.y 已旋转局部坐标，所以这里用 vLocal 直接画 4 棘星！）
    float ang = atan(vLocal.y, vLocal.x);
    float starRad = r * (0.98 + 0.36 * cos(ang * 4.0));
    float dStar = d - starRad;
    float strokeM = 1.0 - smoothstep(2.2 - aa, 2.2 + aa, dStar);
    float fillM = 1.0 - smoothstep(-0.3 - aa, -0.3 + aa, dStar);

    vec3 starCol = mix(vec3(0.02, 0.024, 0.047), vColor.rgb, fillM);
    outCol = mix(outCol, starCol, strokeM);
    outA = max(outA, strokeM);

    // 竖瞳光核（反转回世界垂直方向，生物敌意拉满！）
    float ca = cos(-vParams.y), sa = sin(-vParams.y);
    vec2 upright = vec2(vLocal.x * ca - vLocal.y * sa, vLocal.x * sa + vLocal.y * ca);
    float eyeOuter = length(upright / vec2(r * 0.28, r * 0.56)) - 1.0;
    float eyeInner = length(upright / vec2(r * 0.11, r * 0.36)) - 1.0;
    float eyeM = 1.0 - smoothstep(-0.14, 0.14, eyeOuter);
    float pupilM = 1.0 - smoothstep(-0.22, 0.22, eyeInner);
    outCol = mix(outCol, vCore.rgb, eyeM);
    outCol = mix(outCol, vec3(0.08, 0.01, 0.03), pupilM);

    // 无敌满格：金色闪烁圆环 + ✕ 猎物斩杀锁！
    if (hasLock) {
      float lockR = r + 10.0;
      float ringM = 1.0 - smoothstep(1.5 - aa, 1.5 + aa, abs(d - lockR));
      float c = r * 0.72;
      float x1 = sdSegment(upright, vec2(-c, -c), vec2(c, c)) - 1.6;
      float x2 = sdSegment(upright, vec2(c, -c), vec2(-c, c)) - 1.6;
      float xM = 1.0 - smoothstep(-aa, aa, min(x1, x2));
      outCol = mix(outCol, vec3(1.0, 0.914, 0.478), ringM);
      outCol = mix(outCol, vec3(1.0, 0.98, 0.85), xM);
      outA = max(outA, max(ringM, xM));
    } else if (hasFocus) {
      float fM = 1.0 - smoothstep(1.3 - aa, 1.3 + aa, abs(d - (r + 7.0)));
      outCol = mix(outCol, vec3(0.384, 0.941, 1.0), fM * 0.85);
      outA = max(outA, fM * 0.85);
    }

    alpha = clamp(outA, 0.0, 1.0) * vColor.a;
    if (alpha < 0.004) discard;
    fragColor = vec4(outCol, alpha);
    return;
  }

  if (kind < 3.5) {
    // ===== kind 3: 八角裂纹封印金玉（带脉冲金晕 + 崩裂白纹 + 星芒锁定框）=====
    float r = vParams.z;
    float lockState = vParams.w; // 0: 普通, 1: locked, 2: bullseye
    float d = length(vLocal);
    float ang = atan(vLocal.y, vLocal.x);

    float glow = exp(-max(d - r * 0.8, 0.0) / max(vCore.w, 8.0)) * (lockState > 1.5 ? 0.65 : 0.42);
    vec3 outCol = vColor.rgb;
    float outA = glow;

    // 八角切面
    float octRad = r * (0.95 + 0.11 * cos(ang * 4.0));
    float dOct = d - octRad;
    float strokeM = 1.0 - smoothstep(2.2 - aa, 2.2 + aa, dOct);
    float fillM = 1.0 - smoothstep(-0.3 - aa, -0.3 + aa, dOct);
    vec3 gemCol = mix(vec3(0.02, 0.024, 0.047), vColor.rgb, fillM);

    // 内晶核菱形
    float dCore = (abs(vLocal.x) / (r * 0.42) + abs(vLocal.y) / (r * 0.46) - 1.0) * r * 0.42;
    gemCol = mix(gemCol, vec3(1.0), 1.0 - smoothstep(-aa, aa, dCore));

    // 锁定时浮现炽白崩裂斩纹 + 星芒十字
    if (lockState > 0.5) {
      float cr1 = sdSegment(vLocal, vec2(-r * 0.85, -r * 0.3), vec2(0.0, 2.0)) - 1.3;
      float cr2 = sdSegment(vLocal, vec2(0.0, 2.0), vec2(r * 0.85, r * 0.35)) - 1.3;
      gemCol = mix(gemCol, vec3(1.0), (1.0 - smoothstep(-aa, aa, min(cr1, cr2))) * fillM);
    }

    outCol = mix(outCol, gemCol, strokeM);
    outA = max(outA, strokeM);

    if (lockState > 0.5) {
      // 四角锁定准星框
      float boxR = r + (lockState > 1.5 ? 14.0 : 10.5);
      vec2 ap = abs(vLocal);
      float boxEdge = abs(max(ap.x, ap.y) - boxR) - (lockState > 1.5 ? 1.8 : 1.3);
      float cornerMask = step(boxR - 8.5, min(ap.x, ap.y));
      float lockM = (1.0 - smoothstep(-aa, aa, boxEdge)) * cornerMask;
      vec3 lCol = lockState > 1.5 ? vec3(1.0) : vec3(1.0, 0.85, 0.35);
      outCol = mix(outCol, lCol, lockM);
      outA = max(outA, lockM);

      if (lockState > 1.5) {
        // 穿心十字星芒
        float sx = abs(vLocal.x) / (r * 1.9) + abs(vLocal.y) / 3.4 - 1.0;
        float sy = abs(vLocal.y) / (r * 1.9) + abs(vLocal.x) / 3.4 - 1.0;
        float starM = 1.0 - smoothstep(-0.08, 0.08, min(sx, sy));
        outCol = mix(outCol, vec3(1.0), starM);
        outA = max(outA, starM);
      }
    }

    alpha = clamp(outA, 0.0, 1.0) * vColor.a;
    if (alpha < 0.004) discard;
    fragColor = vec4(outCol, alpha);
    return;
  }

  if (kind < 4.5) {
    // ===== kind 4: 冲击波圆环 / 预警虚线圆 / 水波 =====
    float rad = vParams.z;
    float halfW = max(0.8, vHalfSize.x - rad);
    float d = abs(length(vLocal) - rad);
    float dashCount = vParams.w;
    float dashMask = 1.0;
    if (dashCount > 0.5) {
      if (length(vWorldDesign - uArenaClip.xy) > uArenaClip.z) discard;
      float a = atan(vLocal.y, vLocal.x) + PI;
      dashMask = step(0.45, fract(a * dashCount / TAU));
    }
    float ringM = (1.0 - smoothstep(halfW - aa, halfW + aa, d)) * dashMask;
    float glow = vCore.w > 0.1 ? exp(-d / max(vCore.w, 1.0)) * 0.45 * dashMask : 0.0;
    alpha = clamp(max(ringM, glow), 0.0, 1.0) * vColor.a;
    if (alpha < 0.004) discard;
    col = mix(vColor.rgb, vCore.rgb, ringM * 0.5);
    fragColor = vec4(col, alpha);
    return;
  }

  if (kind < 5.5) {
    // ===== kind 5: 锐利刀片火花粒子 / 火星 / 流光金珠 / 实心光点 =====
    float mode = vParams.z; // 0: 菱形刀片火花, 1: 发光圆珠
    float d;
    if (mode > 0.5) {
      d = length(vLocal) - vHalfSize.x;
    } else {
      vec2 q = vLocal / max(vHalfSize, vec2(1.0));
      d = (abs(q.x) + abs(q.y) - 1.0) * min(vHalfSize.x, vHalfSize.y);
    }
    float body = 1.0 - smoothstep(-aa, aa, d);
    float glow = vCore.w > 0.1 ? exp(-max(d, 0.0) / max(vCore.w, 1.0)) * 0.62 : 0.0;
    alpha = clamp(max(body, glow), 0.0, 1.0) * vColor.a;
    if (alpha < 0.004) discard;
    col = mix(vColor.rgb, vCore.rgb, body * 0.65);
    fragColor = vec4(col, alpha);
    return;
  }

  // ===== kind 6: 拦腰斩断飞散的红鬼半壳 =====
  {
    float rad = vParams.z;
    float side = vParams.w; // -1 或 +1
    float dCircle = length(vLocal) - rad;
    float dHalf = side < 0.0 ? vLocal.y : -vLocal.y;
    float dShell = max(dCircle, dHalf);
    float shellM = 1.0 - smoothstep(-aa, aa, dShell);
    float cutLine = (1.0 - smoothstep(1.8 - aa, 1.8 + aa, abs(vLocal.y))) * step(abs(vLocal.x), rad);
    alpha = max(shellM, cutLine) * vColor.a;
    if (alpha < 0.004) discard;
    col = mix(vColor.rgb, vec3(1.0, 0.976, 0.839), cutLine);
    fragColor = vec4(col, alpha);
  }
}
`;

// ---------- Pass 3 Shader：纹理合成（脏检查 HUD + 预烘焙巨型日漫印章）----------
const TEX_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;   // 设计坐标
layout(location = 1) in vec2 aUv;
layout(location = 2) in float aAlpha;

uniform vec2 uCanvasSize;
uniform vec3 uDesignTransform;

out vec2 vUv;
out float vAlpha;

void main() {
  vUv = aUv;
  vAlpha = aAlpha;
  vec2 px = aPos * uDesignTransform.x + uDesignTransform.yz;
  vec2 ndc = vec2(
    (px.x / uCanvasSize.x) * 2.0 - 1.0,
    1.0 - (px.y / uCanvasSize.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const TEX_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in float vAlpha;
out vec4 fragColor;

uniform sampler2D uTex;

void main() {
  vec4 c = texture(uTex, vUv);
  float a = c.a * vAlpha;
  if (a < 0.004) discard;
  fragColor = vec4(c.rgb, a);
}
`;

// ---------- Pass 2.5 Shader：2.0 赛博和风实体贴图 + TsubuNova 16 帧序列帧合成 ----------
const SPRITE_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;   // 设计坐标
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aTint;  // (r, g, b, alpha)

uniform vec2 uCanvasSize;
uniform vec3 uDesignTransform;

out vec2 vUv;
out vec4 vTint;

void main() {
  vUv = aUv;
  vTint = aTint;
  vec2 px = aPos * uDesignTransform.x + uDesignTransform.yz;
  vec2 ndc = vec2(
    (px.x / uCanvasSize.x) * 2.0 - 1.0,
    1.0 - (px.y / uCanvasSize.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const SPRITE_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vTint;
out vec4 fragColor;

uniform sampler2D uTex;

void main() {
  vec4 c = texture(uTex, vUv);
  float a = c.a * vTint.a;
  if (a < 0.004) discard;
  fragColor = vec4(c.rgb * vTint.rgb, a);
}
`;

// ---------- 纯函数：零堆分配实例打包器（可在 Node 单元测试直接实证！）----------
export function packSceneInstances(buf, state, fx, layout, opts = {}) {
  let count = 0;
  const maxN = Math.floor(buf.length / INSTANCE_STRIDE);

  const focusAmt = Math.max(state.focusBulletTime || 0, opts.bulletTime ? 1 : 0);
  const isDead = state.phase === 'gameover';
  const isOverdrive = state.overdriveReady || state.player.overdriveActive;
  const deathZoom = isDead ? Math.min(0.09, fx.deathAge * 0.36) : 0;
  const nearMissZoom = fx.nearMissSlowmo > 0 ? 0.055 : 0;
  const zoomFactor = 1 + fx.zoomPunch + deathZoom + nearMissZoom;
  const arenaScale = layout.arenaScale * zoomFactor;

  const randSx = opts.deterministic ? 0 : fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 1.6 : 0;
  const randSy = opts.deterministic ? 0 : fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 1.6 : 0;
  let focusOx = 0;
  let focusOy = 0;
  if (isDead && state.deathInfo) {
    const focusK = Math.min(1, fx.deathAge * 4.5);
    focusOx = -state.deathInfo.x * arenaScale * 0.16 * focusK;
    focusOy = -state.deathInfo.y * arenaScale * 0.16 * focusK;
  }
  const acx = layout.arenaCx + fx.kickX + randSx + focusOx;
  const acy = layout.arenaCy + fx.kickY + randSy + focusOy;

  const pushInst = (g0, g1, g2, g3, kind, angle, p1, p2, r, g, b, a, cr, cg, cb, glow) => {
    if (count >= maxN) return;
    const o = count * INSTANCE_STRIDE;
    buf[o] = g0;
    buf[o + 1] = g1;
    buf[o + 2] = g2;
    buf[o + 3] = g3;
    buf[o + 4] = kind;
    buf[o + 5] = angle;
    buf[o + 6] = p1;
    buf[o + 7] = p2;
    buf[o + 8] = r;
    buf[o + 9] = g;
    buf[o + 10] = b;
    buf[o + 11] = a;
    buf[o + 12] = cr;
    buf[o + 13] = cg;
    buf[o + 14] = cb;
    buf[o + 15] = glow;
    count += 1;
  };

  const ax = (x) => acx + x * arenaScale;
  const ay = (y) => acy + y * arenaScale;
  const s = arenaScale;

  // 1. 飘浮火星（屏幕设计坐标）
  for (let i = 0; i < fx.embers.length; i++) {
    const e = fx.embers[i];
    const c = parseHexRgb(e.color);
    const alpha = Math.min(0.85, (e.life / e.maxLife) * 1.3);
    pushInst(e.x, e.y, e.size * 0.9, e.size * 1.9, 5, 0, 0, 0, c[0], c[1], c[2], alpha, 1, 1, 1, 3.5);
  }

  // 2. 历史切弦星图（战斗中保持擂台纯黑纯净无残留红线，仅死亡定格高亮致命轨迹供复盘）
  const killerId = state.deathInfo ? state.deathInfo.killerId : -1;
  if (isDead) {
    for (let i = 0; i < state.chordsHistory.length; i++) {
      const ch = state.chordsHistory[i];
      const isKiller = ch.id === killerId;
      if (isKiller) {
        pushInst(ax(ch.ax), ay(ch.ay), ax(ch.bx), ay(ch.by), 0, 0, 3.0 * s, 0.45, 1.0, 0.227, 0.424, 0.96, 1, 0.85, 0.9, 8 * s);
      } else if (ch.slain) {
        pushInst(ax(ch.ax), ay(ch.ay), ax(ch.bx), ay(ch.by), 0, 0, 0.9 * s, 0, 1.0, 0.85, 0.35, 0.22, 1, 0.85, 0.35, 0);
      } else {
        pushInst(ax(ch.ax), ay(ch.ay), ax(ch.bx), ay(ch.by), 0, 0, 1.2 * s, 0, 1.0, 0.36, 0.54, 0.36, 1, 0.36, 0.54, 0);
      }
    }
  }

  // 3. 居合刀光撕裂弦（含 RGB 色散双影 + 解析 HDR 辉光）
  for (let i = 0; i < fx.slashTears.length; i++) {
    const st = fx.slashTears[i];
    const k = st.age / st.dur;
    const fade = Math.max(0, 1 - k);
    const wHalf = st.width * 0.5 * (1 - k * 0.85) * (k < 0.18 ? 1.45 : 1) * s;
    const c = parseHexRgb(st.color);
    const cc = parseHexRgb(st.coreColor);
    if (fx.chromatic > 0.1 || st.overdrive) {
      const off = (3 + fx.chromatic * 6) * s;
      pushInst(ax(st.ax) - off, ay(st.ay), ax(st.bx) - off, ay(st.by), 0, 0, wHalf * 0.72, 0, 1, 0.12, 0.35, fade * 0.55, 1, 0.12, 0.35, 6 * s);
      pushInst(ax(st.ax) + off, ay(st.ay), ax(st.bx) + off, ay(st.by), 0, 0, wHalf * 0.72, 0, 0.22, 0.94, 1, fade * 0.55, 0.22, 0.94, 1, 6 * s);
    }
    pushInst(ax(st.ax), ay(st.ay), ax(st.bx), ay(st.by), 0, 0, wHalf, 0.5, c[0], c[1], c[2], fade, cc[0], cc[1], cc[2], 14 * s);
  }

  // 4. 全屏次元乱斩交叉剑网（高曝真辉光）
  for (let i = 0; i < fx.dimensionSlashes.length; i++) {
    const ds = fx.dimensionSlashes[i];
    if (ds.delay > 0) continue;
    const k = ds.age / ds.dur;
    const fade = Math.max(0, 1 - k);
    const wHalf = ds.width * 0.5 * (k < 0.16 ? 1.55 : 1 - k * 0.88) * s;
    const c = parseHexRgb(ds.color);
    pushInst(ax(ds.ax), ay(ds.ay), ax(ds.bx), ay(ds.by), 0, 0, wHalf, 0.52, c[0], c[1], c[2], fade, 1, 1, 1, 18 * s);
  }

  // 5. 实时预瞄激光线 + 落点 + 无敌清屏虚线圈
  const p = state.player;
  let targetLocked = false;
  let targetBullseye = false;
  let playerHeading = p.mode === 'dash' ? Math.atan2(p.dashUy, p.dashUx) : p.angle + Math.PI;

  if (!isDead && p.mode === 'orbit') {
    const chord = getAimChord(p);
    playerHeading = chord.dirAngle;
    const dLine = distPointToSegment(state.target.x, state.target.y, p.x, p.y, chord.endX, chord.endY);
    targetLocked = dLine <= PLAYER_RADIUS + TARGET_RADIUS + 5;
    targetBullseye = dLine <= BULLSEYE_DIST;

    if (state.overdriveReady) {
      pushInst(ax(p.x), ay(p.y), ax(chord.endX), ay(chord.endY), 0, 0, (targetBullseye ? 4.5 : 3.2) * s, 0.55, 1.0, 0.82, 0.25, 0.96, 1.0, 0.97, 0.72, 13 * s);
    } else if (targetBullseye) {
      pushInst(ax(p.x), ay(p.y), ax(chord.endX), ay(chord.endY), 0, 0, 3.6 * s, 0.65, 1.0, 0.85, 0.3, 0.98, 1, 1, 1, 12 * s);
    } else if (targetLocked) {
      pushInst(ax(p.x), ay(p.y), ax(chord.endX), ay(chord.endY), 0, 0, 2.5 * s, 0.5, 1.0, 0.83, 0.34, 0.92, 1, 0.96, 0.78, 8 * s);
    } else {
      const bt = focusAmt > 0.18;
      pushInst(ax(p.x), ay(p.y), ax(chord.endX), ay(chord.endY), 0, 0, 1.7 * s, 0.45, 0.45, 0.94, 1.0, bt ? 0.92 : 0.82, 0.78, 0.98, 1.0, (bt ? 8 : 5.5) * s);
    }

    const endR = (targetBullseye ? 9.5 : targetLocked || state.overdriveReady ? 8 : 5.2) * s;
    const endC = targetBullseye ? [1, 1, 1] : state.overdriveReady || targetLocked ? [1, 0.85, 0.35] : [0.45, 0.94, 1];
    pushInst(ax(chord.endX), ay(chord.endY), endR, endR, 5, 0, 1, 0, endC[0], endC[1], endC[2], 0.98, 1, 1, 1, 6 * s);

    if (state.overdriveReady) {
      const shockR = OVERDRIVE_SHOCKWAVE_RADIUS * s;
      pushInst(ax(chord.endX), ay(chord.endY), shockR + 2.2 * s, shockR + 2.2 * s, 4, state.elapsed * 0.4, shockR, 24, 1.0, 0.85, 0.35, 0.56, 1, 0.94, 0.65, 5 * s);
    }
  }

  // 6. 点击水波
  for (let i = 0; i < fx.tapRipples.length; i++) {
    const tr = fx.tapRipples[i];
    const k = tr.age / tr.dur;
    const rr = (10 + k * 34) * s;
    pushInst(ax(tr.x), ay(tr.y), rr + 1.8 * s, rr + 1.8 * s, 4, 0, rr, 0, 0.51, 0.94, 1.0, (1 - k) * 0.72, 1, 1, 1, 4 * s);
  }

  // 7. 炽金日冕圣火光核 + 脉冲波环
  const energyMode = Boolean(opts.energyMode);
  if (!isDead) {
    const tgt = state.target;
    const wave = (state.elapsed * 1.5) % 1;
    const waveR = (TARGET_RADIUS + wave * 30) * s;
    pushInst(ax(tgt.x), ay(tgt.y), waveR + 1.6 * s, waveR + 1.6 * s, 4, 0, waveR, 0, 1.0, 0.84, 0.28, (1 - wave) * 0.58, 1, 0.95, 0.6, 4 * s);

    const pulse = 1 + Math.sin(tgt.pulse) * 0.11;
    const gemR = TARGET_RADIUS * pulse * s;
    const lockState = targetBullseye ? 2 : targetLocked ? 1 : 0;
    const gemCol = targetBullseye ? [1.0, 0.98, 0.82] : [1.0, 0.84, 0.30];
    if (energyMode) {
      // 纯光焰模式：高曝白金星芒内核 + 宽解析金辉（外焰由 Pass 2.5a 双层 TsubuNova 3D 火轮驱动）
      const tx = ax(tgt.x);
      const ty = ay(tgt.y);
      pushInst(tx, ty, gemR * 0.68, gemR * 0.68, 5, 0, 1, 0, gemCol[0], gemCol[1], gemCol[2], 0.96, 1, 1, 0.96, (targetBullseye ? 22 : 16) * s);
      // 柔和旋转四角星芒晶核
      const starA = state.elapsed * 1.6;
      const starLen = gemR * (targetBullseye ? 1.45 : 1.05);
      const starWid = gemR * 0.24;
      pushInst(tx, ty, starLen, starWid, 5, starA, 0, 0, 1.0, 0.92, 0.55, 0.92, 1, 1, 1, 6 * s);
      pushInst(tx, ty, starLen, starWid, 5, starA + Math.PI * 0.5, 0, 0, 1.0, 0.92, 0.55, 0.92, 1, 1, 1, 6 * s);
    } else {
      const boxR = gemR + (lockState === 2 ? 22 * s : 16 * s);
      pushInst(ax(tgt.x), ay(tgt.y), boxR, boxR, 3, state.elapsed * 2.1, gemR, lockState, gemCol[0], gemCol[1], gemCol[2], 1.0, 1, 1, 1, 11 * s);
    }
  }

  // 8. 猩红狂焰能量体（纯光焰无常驻红线；仅高速冲刺时留极细柔焰流光，低速/静止零硬棒）
  for (let i = 0; i < state.ghosts.length; i++) {
    const g = state.ghosts[i];
    const isKiller = isDead && g.id === killerId;
    const warmupRatio = Math.min(1, g.age / GHOST_WARMUP_SEC);
    const gAlpha = g.armed ? 1 : 0.36 + warmupRatio * 0.45;

    if (g.armed && g.dashing && g.trail.length > 2) {
      const startIdx = Math.max(1, g.trail.length - 6);
      const span = g.trail.length - startIdx;
      for (let t = startIdx; t < g.trail.length; t++) {
        const aPt = g.trail[t - 1];
        const bPt = g.trail[t];
        if (!aPt.dashing || !bPt.dashing) continue;
        if (Math.hypot(bPt.x - aPt.x, bPt.y - aPt.y) < 3) continue;
        const frac = (t - startIdx + 1) / span;
        const hw = GHOST_RADIUS * 0.28 * frac * frac * s;
        const ta = frac * frac * 0.42;
        pushInst(ax(aPt.x), ay(aPt.y), ax(bPt.x), ay(bPt.y), 0, 0, hw, 0.25, 1.0, 0.24, 0.38, ta, 1.0, 0.72, 0.56, 5.5 * s);
      }
    }

    const r = (isKiller ? GHOST_RADIUS + 4 : GHOST_RADIUS + 1) * s;
    const bodyCol = isKiller ? [1, 0.14, 0.34] : g.dashing ? [1, 0.18, 0.32] : [0.92, 0.12, 0.28];
    if (energyMode) {
      // 纯光焰模式：高曝白红熔核 + 高速旋转血色十字芒（外焰由 Pass 2.5a 双层 TsubuNova 3D 旋转火轮驱动）
      const gx = ax(g.x);
      const gy = ay(g.y);
      const spin = getGhostSpinAngle(g, isDead);
      const coreR = r * (g.dashing ? 0.64 : 0.54);
      pushInst(gx, gy, coreR, coreR, 5, 0, 1, 0, bodyCol[0], bodyCol[1], bodyCol[2], gAlpha * 0.96, 1.0, 0.86, 0.82, (isKiller ? 22 : g.dashing ? 18 : 13) * s);
      const flareLen = r * (g.dashing ? 1.48 : 1.08);
      const flareWid = r * (g.dashing ? 0.22 : 0.18);
      pushInst(gx, gy, flareLen, flareWid, 5, spin, 0, 0, 1.0, 0.26, 0.42, gAlpha * 0.88, 1.0, 0.9, 0.86, 5 * s);
      pushInst(gx, gy, flareLen, flareWid, 5, spin + Math.PI * 0.5, 0, 0, 1.0, 0.26, 0.42, gAlpha * 0.88, 1.0, 0.9, 0.86, 5 * s);
    } else {
      const rot = g.age * (g.dashing ? 8.5 : 3.2) + g.id * 1.3;
      const flags =
        (isOverdrive && !isDead ? 1 : 0) +
        (!isOverdrive && g.armed && focusAmt > 0.22 && !isDead ? 2 : 0) +
        (isKiller ? 4 : 0);
      const eyeCol = isKiller ? [1, 1, 1] : [1, 0.8, 0.85];
      const boxHalf = r * 1.6 + 13 * s;
      pushInst(ax(g.x), ay(g.y), boxHalf, boxHalf, 2, rot, r, flags, bodyCol[0], bodyCol[1], bodyCol[2], gAlpha, eyeCol[0], eyeCol[1], eyeCol[2], (isKiller ? 14 : 9) * s);
    }

    if (!g.armed) {
      const wr = r + (1 - warmupRatio) * 22 * s;
      pushInst(ax(g.x), ay(g.y), wr + 1.5 * s, wr + 1.5 * s, 4, 0, wr, 0, 1.0, 0.42, 0.58, gAlpha, 1, 0.7, 0.8, 3 * s);
    }
  }

  // 8.5 拦腰斩断飞散的猩红焰核残片
  for (let i = 0; i < fx.slicedGhosts.length; i++) {
    const sg = fx.slicedGhosts[i];
    const k = sg.age / sg.dur;
    const c = parseHexRgb(sg.color);
    const sr = sg.r * s;
    pushInst(ax(sg.x), ay(sg.y), sr + 2 * s, sr + 2 * s, 6, sg.angle, sr, sg.side, c[0], c[1], c[2], Math.max(0, 1 - k * k), 1, 0.98, 0.84, 8 * s);
  }

  // 9. 擦弹高压锯齿闪电弧
  for (let i = 0; i < fx.grazeArcs.length; i++) {
    const ga = fx.grazeArcs[i];
    const k = ga.age / ga.dur;
    const alpha = Math.max(0, 1 - k);
    const flicker = Math.floor(ga.age * 60) * 1.7 + ga.seed;
    const dx = ga.x2 - ga.x1;
    const dy = ga.y2 - ga.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const segs = 6;
    let px0 = ga.x1;
    let py0 = ga.y1;
    for (let j = 1; j <= segs; j++) {
      const t = j / segs;
      const wave = j < segs ? Math.sin(flicker * 13.7 + j * 7.1) * 16 : 0;
      const px1 = ga.x1 + dx * t + nx * wave;
      const py1 = ga.y1 + dy * t + ny * wave;
      pushInst(ax(px0), ay(py0), ax(px1), ay(py1), 0, 0, (3.2 * (1 - k * 0.45)) * s, 0.52, 0.24, 0.93, 1.0, alpha, 1, 1, 1, 10 * s);
      px0 = px1;
      py0 = py1;
    }
  }

  // 10. 玩家冲刺幻影 + 拖尾 + 居合刀灵本体
  for (let i = 0; i < fx.afterimages.length; i++) {
    const af = fx.afterimages[i];
    const k = af.age / af.dur;
    const r = (PLAYER_RADIUS + 2) * s;
    const c = af.overdrive ? [1.0, 0.82, 0.25] : [0.35, 0.93, 1.0];
    pushInst(ax(af.x), ay(af.y), r * 2.1 * (1 - k * 0.25), r * 0.65, 1, af.angle, 0, 0, c[0], c[1], c[2], (1 - k) * 0.42, c[0], c[1], c[2], 6 * s);
  }

  if (p.trail.length > 1) {
    for (let i = 1; i < p.trail.length; i++) {
      const aPt = p.trail[i - 1];
      const bPt = p.trail[i];
      const frac = i / p.trail.length;
      const gold = bPt.overdrive || isOverdrive;
      const hw = (gold ? PLAYER_RADIUS * 1.05 : p.mode === 'dash' ? PLAYER_RADIUS * 0.8 : PLAYER_RADIUS * 0.48) * frac * s;
      const col = gold ? [1.0, 0.84, 0.28] : p.mode === 'dash' ? [0.5, 0.96, 1.0] : [0.84, 0.95, 1.0];
      const ta = gold ? frac * 0.92 : p.mode === 'dash' ? frac * 0.86 : frac * 0.42;
      pushInst(ax(aPt.x), ay(aPt.y), ax(bPt.x), ay(bPt.y), 0, 0, hw, 0.4, col[0], col[1], col[2], ta, 1, 1, 1, (gold ? 9 : 4.5) * s);
    }
  }

  {
    const baseR = (isOverdrive ? PLAYER_RADIUS + 4 : PLAYER_RADIUS + 2) * s * 1.82;
    let hx = baseR;
    let hy = baseR;
    let rot = playerHeading;
    if (p.mode === 'dash') {
      hx = baseR * 2.35;
      hy = baseR * 0.64;
    } else if (fx.squashAmt > 0.01) {
      rot = fx.squashAngle;
      hx = baseR * (1 - fx.squashAmt * 0.36);
      hy = baseR * (1 + fx.squashAmt * 0.4);
    }
    const glowCol = isOverdrive ? [1.0, 0.78, 0.18] : [0.28, 0.92, 1.0];
    const bladeCol = isOverdrive ? [1.0, 0.95, 0.65] : [1.0, 1.0, 1.0];
    pushInst(ax(p.x), ay(p.y), hx, hy, 1, rot, 0, 0, glowCol[0], glowCol[1], glowCol[2], 1.0, bladeCol[0], bladeCol[1], bladeCol[2], (isOverdrive ? 18 : 13) * s);
  }

  // 11. 冲击波圆环 + 死亡锁焦点
  for (let i = 0; i < fx.rings.length; i++) {
    const r = fx.rings[i];
    const k = r.age / r.dur;
    const rr = (r.r + (r.maxR - r.r) * k) * s;
    const hw = Math.max(0.8, r.width * 0.5 * (1 - k * 0.6)) * s;
    const c = parseHexRgb(r.color);
    pushInst(ax(r.x), ay(r.y), rr + hw, rr + hw, 4, 0, rr, 0, c[0], c[1], c[2], Math.max(0, 1 - k), 1, 1, 1, 7 * s);
  }

  if (isDead && state.deathInfo) {
    const d = state.deathInfo;
    const pr = 26 * (1 + Math.sin(fx.deathAge * 7) * 0.15) * s;
    pushInst(ax(d.x), ay(d.y), pr + 2.2 * s, pr + 2.2 * s, 4, 0, pr, 0, 1, 1, 1, 0.95, 1, 1, 1, 8 * s);
  }

  // 12. 锐利刀片火花粒子（零 save/restore，纯 GPU 旋转！）
  for (let i = 0; i < fx.particles.length; i++) {
    const pt = fx.particles[i];
    const alpha = Math.max(0, pt.life / pt.maxLife);
    const c = parseHexRgb(pt.color);
    const spd = Math.hypot(pt.vx, pt.vy);
    if (pt.sharp && spd > 18) {
      const ang = Math.atan2(pt.vy, pt.vx);
      const len = Math.max(pt.size * 2.2, Math.min(34, spd * 0.075)) * s;
      const wid = pt.size * 0.52 * (0.4 + alpha * 0.6) * s;
      pushInst(ax(pt.x), ay(pt.y), len, wid, 5, ang, 0, 0, c[0], c[1], c[2], alpha, 1, 1, 1, 4.5 * s);
    } else {
      const pr = pt.size * 0.7 * s;
      pushInst(ax(pt.x), ay(pt.y), pr, pr, 5, 0, 1, 0, c[0], c[1], c[2], alpha, 1, 1, 1, 4 * s);
    }
  }

  // 13. 因果飞行流光金珠（设计坐标，从爆点划弧砸进顶部 3 颗大金珠！）
  for (let i = 0; i < fx.chargeOrbs.length; i++) {
    const orb = fx.chargeOrbs[i];
    const t = orb.age / orb.dur;
    const inv = 1 - t;
    const ox = inv * inv * orb.sx + 2 * inv * t * orb.cx + t * t * orb.ex;
    const oy = inv * inv * orb.sy + 2 * inv * t * orb.cy + t * t * orb.ey;
    const r = 11 * (1 - t * 0.25);
    pushInst(ox, oy, r, r, 5, 0, 1, 0, 1.0, 0.82, 0.24, 1.0, 1.0, 0.98, 0.78, 12);
  }

  return { count, acx, acy, arenaScale, focusAmt, zoomFactor, targetLocked, targetBullseye, playerHeading };
}

// ---------- WebGL2 工具函数 ----------
function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`[gl-renderer] shader compile failed: ${info}`);
  }
  return sh;
}

function linkProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`[gl-renderer] program link failed: ${info}`);
  }
  return prog;
}

function createLinearTexture(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// ---------- 工厂：创建原生 WebGL2 渲染器实例 ----------
export function createGlRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const hudLayer = createHudLayer();
  const kanjiAtlas = createKanjiAtlas();
  const spriteBank = getSpriteBank();
  const instanceData = new Float32Array(MAX_INSTANCES * INSTANCE_STRIDE);
  const overlayData = new Float32Array(128 * INSTANCE_STRIDE); // 贴图上层的锁定准星与切口高光
  const wallFlashData = new Float32Array(16); // 4 x vec4
  const texQuadData = new Float32Array(6 * 5 * 8); // 最多 8 个 HUD/印章 Quad（每顶点 x,y,u,v,alpha）
  const MAX_SPRITE_QUADS = 128;
  const spriteQuadData = new Float32Array(6 * 8 * MAX_SPRITE_QUADS); // 每顶点 x,y,u,v,r,g,b,a

  let contextLost = false;
  let res = null;
  let lastDrawCalls = 0;
  let lastInstanceCount = 0;
  let lastHudUploaded = false;
  let lastSpritesLoaded = 0;

  function initResources() {
    const bgProg = linkProgram(gl, BG_VERT_SRC, BG_FRAG_SRC);
    const instProg = linkProgram(gl, INST_VERT_SRC, INST_FRAG_SRC);
    const texProg = linkProgram(gl, TEX_VERT_SRC, TEX_FRAG_SRC);
    const spriteProg = linkProgram(gl, SPRITE_VERT_SRC, SPRITE_FRAG_SRC);

    // Pass 1 VAO（空 VAO，使用 gl_VertexID 全屏大三角形）
    const bgVao = gl.createVertexArray();

    // Pass 2 VAO + 单位 Quad VBO + 动态实例 VBO
    const instVao = gl.createVertexArray();
    gl.bindVertexArray(instVao);

    const quadCorners = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    const quadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, quadCorners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const instVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, instanceData.byteLength, gl.DYNAMIC_DRAW);
    const strideBytes = INSTANCE_STRIDE * 4;
    for (let loc = 1; loc <= 4; loc++) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, strideBytes, (loc - 1) * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    // Pass 2.5 VAO（实体贴图 + 16 帧序列帧合成，每顶点 8 floats = 32 bytes）
    const spriteVao = gl.createVertexArray();
    gl.bindVertexArray(spriteVao);
    const spriteVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteVbo);
    gl.bufferData(gl.ARRAY_BUFFER, spriteQuadData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);

    // Pass 3 VAO（HUD + 拟声词印章纹理 Quad）
    const texVao = gl.createVertexArray();
    gl.bindVertexArray(texVao);
    const texVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texVbo);
    gl.bufferData(gl.ARRAY_BUFFER, texQuadData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);

    gl.bindVertexArray(null);

    // 纹理：脏检查 HUD + 启动一次性上传的印章图集 + 2.0 实体与序列帧贴图槽
    const hudTex = createLinearTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, hudLayer.canvas);

    const kanjiTex = createLinearTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, kanjiAtlas.canvas);

    const spriteTexMap = {};
    const spriteUploadedVer = {};
    const emptyPixel = new Uint8Array([0, 0, 0, 0]);
    for (const key of SPRITE_KEYS) {
      const tex = createLinearTexture(gl);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPixel);
      spriteTexMap[key] = tex;
      spriteUploadedVer[key] = 0;
    }

    const bgLoc = {};
    for (const name of [
      'uCanvasSize',
      'uDesignTransform',
      'uArenaCenter',
      'uArenaScale',
      'uArenaR',
      'uElapsed',
      'uBeatPulse',
      'uRotSpeed',
      'uFocusAmt',
      'uChromatic',
      'uHalftoneAlpha',
      'uSpeedlines',
      'uSpeedlineColor',
      'uBgInner',
      'uBgMid',
      'uBgOuter',
      'uArenaInner',
      'uRingColor',
      'uGridColor',
      'uIsOverdrive',
      'uIsDead',
      'uChargeCount',
      'uMaxCharge',
      'uScreenFlash',
      'uFlashColor',
      'uWallFlashes[0]',
      'uImpactActive',
      'uImpactPhase',
      'uImpactSlash',
      'uImpactFocus',
      'uImpactAccent',
    ]) {
      bgLoc[name] = gl.getUniformLocation(bgProg, name);
    }

    const instLoc = {
      uCanvasSize: gl.getUniformLocation(instProg, 'uCanvasSize'),
      uDesignTransform: gl.getUniformLocation(instProg, 'uDesignTransform'),
      uPxPerDesign: gl.getUniformLocation(instProg, 'uPxPerDesign'),
      uArenaClip: gl.getUniformLocation(instProg, 'uArenaClip'),
    };

    const texLoc = {
      uCanvasSize: gl.getUniformLocation(texProg, 'uCanvasSize'),
      uDesignTransform: gl.getUniformLocation(texProg, 'uDesignTransform'),
      uTex: gl.getUniformLocation(texProg, 'uTex'),
    };

    const spriteLoc = {
      uCanvasSize: gl.getUniformLocation(spriteProg, 'uCanvasSize'),
      uDesignTransform: gl.getUniformLocation(spriteProg, 'uDesignTransform'),
      uTex: gl.getUniformLocation(spriteProg, 'uTex'),
    };

    hudLayer.invalidate();

    res = {
      bgProg,
      instProg,
      texProg,
      spriteProg,
      bgVao,
      instVao,
      quadVbo,
      instVbo,
      spriteVao,
      spriteVbo,
      texVao,
      texVbo,
      hudTex,
      kanjiTex,
      spriteTexMap,
      spriteUploadedVer,
      bgLoc,
      instLoc,
      texLoc,
      spriteLoc,
    };
  }

  initResources();

  function syncSpriteTextures() {
    let loaded = 0;
    for (const key of SPRITE_KEYS) {
      const entry = spriteBank[key];
      if (!entry || !entry.ready || !entry.img) continue;
      if (res.spriteUploadedVer[key] !== entry.version) {
        gl.bindTexture(gl.TEXTURE_2D, res.spriteTexMap[key]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, entry.img);
        res.spriteUploadedVer[key] = entry.version;
      }
      loaded += 1;
    }
    lastSpritesLoaded = loaded;
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    initResources();
  });

  function writeQuad(out, offset, cx, cy, hw, hh, angle, u0, v0, u1, v1, alpha) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const rotX = (lx, ly) => cx + lx * ca - ly * sa;
    const rotY = (lx, ly) => cy + lx * sa + ly * ca;

    const x0 = rotX(-hw, -hh);
    const y0 = rotY(-hw, -hh);
    const x1 = rotX(hw, -hh);
    const y1 = rotY(hw, -hh);
    const x2 = rotX(-hw, hh);
    const y2 = rotY(-hw, hh);
    const x3 = rotX(hw, hh);
    const y3 = rotY(hw, hh);

    let o = offset;
    // tri 1: 0, 1, 2
    out[o++] = x0; out[o++] = y0; out[o++] = u0; out[o++] = v0; out[o++] = alpha;
    out[o++] = x1; out[o++] = y1; out[o++] = u1; out[o++] = v0; out[o++] = alpha;
    out[o++] = x2; out[o++] = y2; out[o++] = u0; out[o++] = v1; out[o++] = alpha;
    // tri 2: 2, 1, 3
    out[o++] = x2; out[o++] = y2; out[o++] = u0; out[o++] = v1; out[o++] = alpha;
    out[o++] = x1; out[o++] = y1; out[o++] = u1; out[o++] = v0; out[o++] = alpha;
    out[o++] = x3; out[o++] = y3; out[o++] = u1; out[o++] = v1; out[o++] = alpha;
    return o;
  }

  function writeSpriteQuad(out, offset, cx, cy, x0l, y0l, x1l, y1l, angle, u0, v0, u1, v1, r, g, b, a) {
    if (offset + 48 > out.length) return offset;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const rx = (lx, ly) => cx + lx * ca - ly * sa;
    const ry = (lx, ly) => cy + lx * sa + ly * ca;

    const p0x = rx(x0l, y0l), p0y = ry(x0l, y0l);
    const p1x = rx(x1l, y0l), p1y = ry(x1l, y0l);
    const p2x = rx(x0l, y1l), p2y = ry(x0l, y1l);
    const p3x = rx(x1l, y1l), p3y = ry(x1l, y1l);

    let o = offset;
    out[o++] = p0x; out[o++] = p0y; out[o++] = u0; out[o++] = v0; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    out[o++] = p1x; out[o++] = p1y; out[o++] = u1; out[o++] = v0; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    out[o++] = p2x; out[o++] = p2y; out[o++] = u0; out[o++] = v1; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;

    out[o++] = p2x; out[o++] = p2y; out[o++] = u0; out[o++] = v1; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    out[o++] = p1x; out[o++] = p1y; out[o++] = u1; out[o++] = v0; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    out[o++] = p3x; out[o++] = p3y; out[o++] = u1; out[o++] = v1; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    return o;
  }

  function flushSpriteBatch(tex, endOffset, additive) {
    if (endOffset <= 0) return 0;
    if (additive) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.spriteVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, spriteQuadData.subarray(0, endOffset));
    gl.drawArrays(gl.TRIANGLES, 0, endOffset / 8);
    return 1;
  }

  function render(state, fx, layout, metrics, opts = {}) {
    if (contextLost || !res || !layout) return;

    syncSpriteTextures();
    const energyMode = Boolean(res.spriteUploadedVer.orbFire > 0);

    const { width, height, scale, ox, oy } = metrics;
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    let drawCalls = 0;

    const isDead = state.phase === 'gameover';
    const isOverdrive = state.overdriveReady || state.player.overdriveActive;
    const heatTier = getHeatTier(state.collectedCount);
    const theme = HEAT_GL_THEMES[heatTier];
    const focusAmt = Math.max(state.focusBulletTime || 0, opts.bulletTime ? 1 : 0);
    const beatPhase = (state.elapsed % BPM_PERIOD) / BPM_PERIOD;
    const beatPulse = isDead ? 0 : Math.pow(1 - beatPhase, 3.2) * (1 - focusAmt * 0.55);

    const packed = fx.impactFrame
      ? {
          count: 0,
          acx: layout.arenaCx,
          acy: layout.arenaCy,
          arenaScale: layout.arenaScale * (1 + fx.zoomPunch),
          focusAmt,
          zoomFactor: 1 + fx.zoomPunch,
          targetLocked: false,
          targetBullseye: false,
          playerHeading: 0,
        }
      : packSceneInstances(instanceData, state, fx, layout, { ...opts, energyMode });

    // ===== PASS 1：全屏背景 + 竞技场 SDF（1 Draw Call，1.0x Overdraw）=====
    gl.disable(gl.BLEND);
    gl.useProgram(res.bgProg);
    gl.bindVertexArray(res.bgVao);

    const bl = res.bgLoc;
    gl.uniform2f(bl.uCanvasSize, width, height);
    gl.uniform3f(bl.uDesignTransform, scale, ox, oy);
    gl.uniform2f(bl.uArenaCenter, packed.acx, packed.acy);
    gl.uniform1f(bl.uArenaScale, packed.arenaScale);
    gl.uniform1f(bl.uArenaR, ARENA_RADIUS);
    gl.uniform1f(bl.uElapsed, state.elapsed);
    gl.uniform1f(bl.uBeatPulse, beatPulse);
    gl.uniform1f(bl.uRotSpeed, theme.rotSpeed);
    gl.uniform1f(bl.uFocusAmt, focusAmt);
    gl.uniform1f(bl.uChromatic, fx.chromatic);

    const htAlpha = Math.max(fx.halftoneFlash * 0.75, isDead ? 0.35 : isOverdrive ? 0.18 : 0);
    gl.uniform1f(bl.uHalftoneAlpha, htAlpha);

    const baseLines = isDead ? 0.3 : isOverdrive ? 0.18 + beatPulse * 0.12 : 0;
    const speedIntensity = Math.max(fx.speedlines, baseLines);
    const slCol = parseHexRgb(
      fx.speedlines > baseLines ? fx.speedlineColor : isOverdrive ? '#ffd23f' : '#ff235d'
    );
    gl.uniform1f(bl.uSpeedlines, speedIntensity);
    gl.uniform3f(bl.uSpeedlineColor, slCol[0], slCol[1], slCol[2]);

    const bgIn = focusAmt > 0.18 ? [0.059, 0.157, 0.259] : isOverdrive ? [0.176, 0.122, 0.039] : theme.bgInner;
    const arIn = isDead ? [0.125, 0.063, 0.141] : focusAmt > 0.18 ? [0.051, 0.149, 0.243] : theme.arenaInner;
    const ringCol = isDead ? [1.0, 0.259, 0.447] : isOverdrive ? [1.0, 0.85, 0.32] : theme.ring;

    gl.uniform3f(bl.uBgInner, bgIn[0], bgIn[1], bgIn[2]);
    gl.uniform3f(bl.uBgMid, theme.bgMid[0], theme.bgMid[1], theme.bgMid[2]);
    gl.uniform3f(bl.uBgOuter, theme.bgOuter[0], theme.bgOuter[1], theme.bgOuter[2]);
    gl.uniform3f(bl.uArenaInner, arIn[0], arIn[1], arIn[2]);
    gl.uniform3f(bl.uRingColor, ringCol[0], ringCol[1], ringCol[2]);
    gl.uniform3f(bl.uGridColor, theme.grid[0], theme.grid[1], theme.grid[2]);
    gl.uniform1f(bl.uIsOverdrive, isOverdrive ? 1 : 0);
    gl.uniform1f(bl.uIsDead, isDead ? 1 : 0);
    gl.uniform1f(bl.uChargeCount, state.overdriveCharge);
    gl.uniform1f(bl.uMaxCharge, OVERDRIVE_MAX_CHARGE);
    gl.uniform1f(bl.uScreenFlash, fx.screenFlash);
    const flCol = parseHexRgb(fx.flashColor);
    gl.uniform3f(bl.uFlashColor, flCol[0], flCol[1], flCol[2]);

    wallFlashData.fill(0);
    const wfCount = Math.min(4, fx.wallFlashes.length);
    for (let i = 0; i < wfCount; i++) {
      const wf = fx.wallFlashes[i];
      wallFlashData[i * 4] = wf.angle;
      wallFlashData[i * 4 + 1] = wf.age / wf.dur;
      wallFlashData[i * 4 + 2] = 1;
    }
    gl.uniform4fv(bl['uWallFlashes[0]'], wallFlashData);

    if (fx.impactFrame) {
      const imp = fx.impactFrame;
      const ac = parseHexRgb(imp.accent);
      gl.uniform1f(bl.uImpactActive, 1);
      gl.uniform1f(bl.uImpactPhase, imp.age / imp.dur);
      gl.uniform4f(bl.uImpactSlash, imp.ax, imp.ay, imp.bx, imp.by);
      gl.uniform3f(bl.uImpactFocus, imp.fx, imp.fy, imp.multiSlash ? 1 : 0);
      gl.uniform3f(bl.uImpactAccent, ac[0], ac[1], ac[2]);
    } else {
      gl.uniform1f(bl.uImpactActive, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls += 1;

    // 黑白漫画一闪帧直接收尾（全屏反色冲击）
    if (fx.impactFrame) {
      lastDrawCalls = drawCalls;
      lastInstanceCount = 0;
      lastHudUploaded = false;
      return;
    }

    // ===== PASS 2：GPU Instanced Analytical SDF 实体与特效合批（1 Draw Call！）=====
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (packed.count > 0) {
      gl.useProgram(res.instProg);
      gl.bindVertexArray(res.instVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, res.instVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instanceData.subarray(0, packed.count * INSTANCE_STRIDE));

      gl.uniform2f(res.instLoc.uCanvasSize, width, height);
      gl.uniform3f(res.instLoc.uDesignTransform, scale, ox, oy);
      gl.uniform1f(res.instLoc.uPxPerDesign, scale);
      gl.uniform3f(res.instLoc.uArenaClip, packed.acx, packed.acy, ARENA_RADIUS * packed.arenaScale);

      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, packed.count);
      drawCalls += 1;
    }

    // ===== PASS 2.5a：纯光焰能量体（双层错相 TsubuNova 3D 体积旋转火轮，1 次加色合批！）=====
    const s = packed.arenaScale;
    const ax = (x) => packed.acx + x * s;
    const ay = (y) => packed.acy + y * s;
    const killerId = state.deathInfo ? state.deathInfo.killerId : -1;

    gl.useProgram(res.spriteProg);
    gl.bindVertexArray(res.spriteVao);
    gl.uniform2f(res.spriteLoc.uCanvasSize, width, height);
    gl.uniform3f(res.spriteLoc.uDesignTransform, scale, ox, oy);
    gl.uniform1i(res.spriteLoc.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);

    if (energyMode) {
      const fireSpec = spriteBank.orbFire.spec;
      let fireOff = 0;

      // 1) 金核：双层错相炽金日冕圣火（微型燃烧恒星）
      if (!isDead) {
        const tgt = state.target;
        const tx = ax(tgt.x);
        const ty = ay(tgt.y);
        const pulse = 1 + Math.sin(tgt.pulse) * 0.1 + beatPulse * 0.08;
        const pOuter = (state.elapsed * 1.05) % 1;
        const pInner = (pOuter + 0.5) % 1;
        const cOuter = getFlipbookCell(fireSpec, pOuter);
        const cInner = getFlipbookCell(fireSpec, pInner);
        const hOuter = TARGET_RADIUS * (packed.targetBullseye ? 2.65 : packed.targetLocked ? 2.38 : 2.15) * pulse * s;
        const hInner = hOuter * 0.68;

        fireOff = writeSpriteQuad(
          spriteQuadData, fireOff, tx, ty, -hOuter, -hOuter, hOuter, hOuter,
          -state.elapsed * 1.15, cOuter.u0, cOuter.v0, cOuter.u1, cOuter.v1,
          packed.targetBullseye ? 1.48 : 1.28, packed.targetBullseye ? 1.24 : 0.94, packed.targetBullseye ? 0.62 : 0.28, 0.92
        );
        fireOff = writeSpriteQuad(
          spriteQuadData, fireOff, tx, ty, -hInner, -hInner, hInner, hInner,
          state.elapsed * 2.1, cInner.u0, cInner.v0, cInner.u1, cInner.v1,
          1.45, 1.32, 0.85, 0.86
        );
      }

      // 2) 红鬼：双层错相猩红狂焰（移动/冲刺时高速狂转 + 烈焰膨胀提亮！）
      for (let i = 0; i < state.ghosts.length; i++) {
        const g = state.ghosts[i];
        const gx = ax(g.x);
        const gy = ay(g.y);
        const isKiller = isDead && g.id === killerId;
        const warmupRatio = Math.min(1, g.age / GHOST_WARMUP_SEC);
        const gAlpha = g.armed ? 1 : 0.34 + warmupRatio * 0.52;
        const r = (isKiller ? GHOST_RADIUS + 4 : GHOST_RADIUS + 1) * s;
        const spin = getGhostSpinAngle(g, isDead);

        const pOuter = ((state.elapsed * (g.dashing ? 1.75 : 1.12) + g.id * 0.29) % 1 + 1) % 1;
        const pInner = (pOuter + 0.5) % 1;
        const cOuter = getFlipbookCell(fireSpec, pOuter);
        const cInner = getFlipbookCell(fireSpec, pInner);
        const hOuter = r * (g.dashing ? 2.68 : 2.25);
        const hInner = hOuter * 0.62;

        fireOff = writeSpriteQuad(
          spriteQuadData, fireOff, gx, gy, -hOuter, -hOuter, hOuter, hOuter,
          spin * 0.65, cOuter.u0, cOuter.v0, cOuter.u1, cOuter.v1,
          isKiller ? 1.65 : g.dashing ? 1.56 : 1.38, isKiller ? 0.32 : g.dashing ? 0.22 : 0.16, isKiller ? 0.38 : 0.24, gAlpha * (g.dashing ? 0.96 : 0.86)
        );
        fireOff = writeSpriteQuad(
          spriteQuadData, fireOff, gx, gy, -hInner, -hInner, hInner, hInner,
          -spin * 0.95, cInner.u0, cInner.v0, cInner.u1, cInner.v1,
          1.62, 0.54, 0.36, gAlpha * 0.88
        );
      }

      // 3) 玩家：紧凑流动青蓝冷焰 / 满珠炽金圣焰刀气核
      {
        const p = state.player;
        const px = ax(p.x);
        const py = ay(p.y);
        const pFire = (state.elapsed * (p.mode === 'dash' ? 2.0 : 1.25)) % 1;
        const cPlayer = getFlipbookCell(fireSpec, pFire);
        const pHalf = (isOverdrive ? PLAYER_RADIUS + 4 : PLAYER_RADIUS + 2) * (p.mode === 'dash' ? 1.85 : 1.65) * s;
        const pr = isOverdrive ? 1.52 : 0.24;
        const pg = isOverdrive ? 1.15 : 1.18;
        const pb = isOverdrive ? 0.28 : 1.55;
        fireOff = writeSpriteQuad(
          spriteQuadData, fireOff, px, py, -pHalf, -pHalf, pHalf, pHalf,
          packed.playerHeading + state.elapsed * 3.2, cPlayer.u0, cPlayer.v0, cPlayer.u1, cPlayer.v1,
          pr, pg, pb, isOverdrive ? 0.90 : 0.72
        );
      }

      drawCalls += flushSpriteBatch(res.spriteTexMap.orbFire, fireOff, true);
    }

    // ===== PASS 2.5b：上层锐利锁定标志（满珠红焰金色旋转猎杀环 / 金焰穿心十字星芒）=====
    let ovCount = 0;
    const pushOv = (g0, g1, g2, g3, kind, angle, p1, p2, r, g, b, a, cr, cg, cb, glow) => {
      if (ovCount >= 128) return;
      const o = ovCount * INSTANCE_STRIDE;
      overlayData[o] = g0; overlayData[o + 1] = g1; overlayData[o + 2] = g2; overlayData[o + 3] = g3;
      overlayData[o + 4] = kind; overlayData[o + 5] = angle; overlayData[o + 6] = p1; overlayData[o + 7] = p2;
      overlayData[o + 8] = r; overlayData[o + 9] = g; overlayData[o + 10] = b; overlayData[o + 11] = a;
      overlayData[o + 12] = cr; overlayData[o + 13] = cg; overlayData[o + 14] = cb; overlayData[o + 15] = glow;
      ovCount += 1;
    };

    if (energyMode && !isDead && packed.targetLocked) {
      const tgt = state.target;
      const tx = ax(tgt.x);
      const ty = ay(tgt.y);
      const lockR = (TARGET_RADIUS + (packed.targetBullseye ? 16 : 12)) * s;
      const col = packed.targetBullseye ? [1, 1, 1] : [1.0, 0.86, 0.36];
      pushOv(tx, ty, lockR + 2 * s, lockR + 2 * s, 4, -state.elapsed * 3.5, lockR, 8, col[0], col[1], col[2], 0.95, 1, 1, 1, 6 * s);
      if (packed.targetBullseye) {
        const arm = TARGET_RADIUS * 2.05 * s;
        pushOv(tx - arm, ty, tx + arm, ty, 0, 0, 2.2 * s, 0.7, 1, 0.96, 0.7, 0.96, 1, 1, 1, 8 * s);
        pushOv(tx, ty - arm, tx, ty + arm, 0, 0, 2.2 * s, 0.7, 1, 0.96, 0.7, 0.96, 1, 1, 1, 8 * s);
      }
    }

    if (energyMode && !isDead) {
      for (let i = 0; i < state.ghosts.length; i++) {
        const g = state.ghosts[i];
        const gx = ax(g.x);
        const gy = ay(g.y);
        const r = (GHOST_RADIUS + 1) * s;
        if (isOverdrive) {
          const lockR = r * 1.78 + (4 + Math.sin(state.elapsed * 18) * 2.5) * s;
          pushOv(gx, gy, lockR + 2 * s, lockR + 2 * s, 4, state.elapsed * 2.6, lockR, 8, 1.0, 0.88, 0.38, 0.94, 1, 0.98, 0.8, 6 * s);
          const innerT = lockR - 5 * s;
          const outerT = lockR + 7 * s;
          for (let k = 0; k < 4; k++) {
            const ta = state.elapsed * 1.8 + k * (Math.PI * 0.5) + Math.PI * 0.25;
            const ca = Math.cos(ta);
            const sa = Math.sin(ta);
            pushOv(gx + ca * innerT, gy + sa * innerT, gx + ca * outerT, gy + sa * outerT, 0, 0, 2.0 * s, 0.65, 1.0, 0.94, 0.62, 0.96, 1, 1, 1, 5 * s);
          }
        } else if (g.armed && focusAmt > 0.22) {
          const fr = r * 1.72 + 5 * s;
          pushOv(gx, gy, fr + 1.5 * s, fr + 1.5 * s, 4, 0, fr, 0, 0.38, 0.94, 1.0, focusAmt * 0.82, 1, 1, 1, 4 * s);
        }
      }
    }

    if (ovCount > 0) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(res.instProg);
      gl.bindVertexArray(res.instVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, res.instVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, overlayData.subarray(0, ovCount * INSTANCE_STRIDE));
      gl.uniform2f(res.instLoc.uCanvasSize, width, height);
      gl.uniform3f(res.instLoc.uDesignTransform, scale, ox, oy);
      gl.uniform1f(res.instLoc.uPxPerDesign, scale);
      gl.uniform3f(res.instLoc.uArenaClip, packed.acx, packed.acy, ARENA_RADIUS * packed.arenaScale);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, ovCount);
      drawCalls += 1;
    }

    // ===== PASS 2.5c：TsubuNova 16 帧透明 PNG 序列帧爆发（加色混合，3D 体积火焰 + 刀光 + 闪爆）=====
    if (fx.flipbooks && fx.flipbooks.length > 0) {
      gl.useProgram(res.spriteProg);
      gl.bindVertexArray(res.spriteVao);
      gl.uniform2f(res.spriteLoc.uCanvasSize, width, height);
      gl.uniform3f(res.spriteLoc.uDesignTransform, scale, ox, oy);
      gl.uniform1i(res.spriteLoc.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);

      for (const fbKind of ['flameBurst', 'slashHit', 'flashBurst']) {
        if (!res.spriteUploadedVer[fbKind]) continue;
        const entry = spriteBank[fbKind];
        let off = 0;
        for (let i = 0; i < fx.flipbooks.length; i++) {
          const fb = fx.flipbooks[i];
          if (fb.kind !== fbKind) continue;
          const k = Math.max(0, Math.min(0.9999, fb.age / fb.dur));
          const cell = getFlipbookCell(entry.spec, k);
          const fade = k > 0.78 ? Math.max(0, 1 - (k - 0.78) / 0.22) : 1;
          const half = fb.size * 0.5 * s;
          const tint = parseHexRgb(fb.tint);
          off = writeSpriteQuad(
            spriteQuadData,
            off,
            ax(fb.x),
            ay(fb.y),
            -half,
            -half,
            half,
            half,
            fb.angle,
            cell.u0,
            cell.v0,
            cell.u1,
            cell.v1,
            tint[0],
            tint[1],
            tint[2],
            fade * fb.alpha
          );
        }
        drawCalls += flushSpriteBatch(res.spriteTexMap[fbKind], off, true);
      }
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    // ===== PASS 3a：预烘焙巨型日漫拟声词印章（仅当存在印章时 1 Draw Call）=====
    // 确保从 Pass 2.5 加色混合切回标准 Alpha 混合，防止 HUD/暗幕误用 additive 透出底层发光体
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(res.texProg);
    gl.bindVertexArray(res.texVao);
    gl.uniform2f(res.texLoc.uCanvasSize, width, height);
    gl.uniform3f(res.texLoc.uDesignTransform, scale, ox, oy);
    gl.uniform1i(res.texLoc.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);

    if (fx.kanjiStamps.length > 0) {
      let off = 0;
      let quads = 0;
      for (let i = 0; i < fx.kanjiStamps.length && quads < 8; i++) {
        const ks = fx.kanjiStamps[i];
        const uv = kanjiAtlas.uvMap.get(ks.text);
        if (!uv) continue;
        const k = ks.age / ks.dur;
        const sc = mangaSlamScale(ks.age, 2.7);
        const alpha = k > 0.68 ? Math.max(0, 1 - (k - 0.68) / 0.32) : 1;
        const hh = ks.size * 0.92 * sc;
        const hw = hh * uv.aspect;
        off = writeQuad(texQuadData, off, ks.x, ks.y, hw, hh, ks.angle, uv.u0, uv.v0, uv.u1, uv.v1, alpha);
        quads += 1;
      }
      if (quads > 0) {
        gl.bindTexture(gl.TEXTURE_2D, res.kanjiTex);
        gl.bindBuffer(gl.ARRAY_BUFFER, res.texVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, texQuadData.subarray(0, off));
        gl.drawArrays(gl.TRIANGLES, 0, quads * 6);
        drawCalls += 1;
      }
    }

    // ===== PASS 3b：脏检查离屏 HUD 层（1 Draw Call，常规 95%+ 帧 0 次纹理上传！）=====
    const hudDirty = hudLayer.sync(state, fx, layout, opts);
    gl.bindTexture(gl.TEXTURE_2D, res.hudTex);
    if (hudDirty) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, hudLayer.canvas);
    }
    const hudEnd = writeQuad(texQuadData, 0, DESIGN_W * 0.5, DESIGN_H * 0.5, DESIGN_W * 0.5, DESIGN_H * 0.5, 0, 0, 0, 1, 1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.texVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, texQuadData.subarray(0, hudEnd));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    drawCalls += 1;

    lastDrawCalls = drawCalls;
    lastInstanceCount = packed.count;
    lastHudUploaded = hudDirty;
  }

  return {
    type: 'webgl2-sdf',
    render,
    getStats() {
      return {
        backend: 'webgl2-sdf',
        drawCalls: lastDrawCalls,
        instances: lastInstanceCount,
        spritesLoaded: lastSpritesLoaded,
        hudUploaded: lastHudUploaded,
        hudTotalRedraws: hudLayer.getRedrawCount(),
      };
    },
  };
}
