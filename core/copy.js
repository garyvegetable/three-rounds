// 反派挑衅文案库 · 中英双语自适应（中文/抖音/B站默认原汁中文，itch.io 英文浏览器自动切地道英文）

export function isEnglish() {
  if (typeof location !== 'undefined') {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'en') return true;
    if (q === 'zh') return false;
  }
  if (typeof window !== 'undefined' && window.__PAST_SELF_AUTO_LANG__) {
    const nav = (typeof navigator !== 'undefined' && (navigator.language || '')) || '';
    return !/^zh/i.test(nav);
  }
  return false;
}

export function getUiText(key) {
  const en = isEnglish();
  const map = {
    endless: en ? 'ENDLESS' : '无尽挑战',
    daily: en ? 'DAILY SEED' : '今日同序',
    openingTaunt: en ? 'ULTIMATE READY! TAP TO WIPE ALL!' : '开局必杀！点一下斩爆全屏！',
    overdriveTaunt: en ? 'OVERDRIVE FULL! SLASH ANY DEMON!' : '无敌已满！斩中红鬼即清全屏！',
    bulletTimeSub: en ? '⚡ FOCUS BULLET TIME · RELEASE TO SLASH' : '⚡ 凝神子弹时间 · 看穿了，点一下斩！',
    gemReady: en ? 'OVERDRIVE · SLASH TO WIPE!' : '无敌已满 · 斩红鬼清全屏',
    gemCharging: en ? '3 GEMS · FULL-SCREEN WIPE' : '集满 3 珠 · 无敌清全屏',
    detailControlTip: en
      ? 'Tap / Space to slash · Hold for Bullet Time'
      : '点一下立刻斩出 · 按住屏幕/空格进子弹时间微调',
    seals: en ? ['I', 'II', 'III'] : ['壹', '贰', '叁'],
    gameoverHeader: en ? 'RUN TERMINATED' : '本 局 结 算',
    gameoverRoundsUnit: en ? 'ROUNDS' : '回合',
    gameoverNewBest: en ? '★ NEW BEST' : '★ 新纪录',
    gameoverScore: en ? 'SCORE' : '本局得分',
    gameoverSlays: en ? 'SLAYS' : '斩灭',
    gameoverGraze: en ? 'GRAZE' : '擦弹',
    gameoverTapAnywhere: en ? 'TAP ANYWHERE · PLAY AGAIN' : '点击屏幕任意位置 · 立即重开',
    gameoverBestLabel: en ? 'ALL-TIME BEST' : '历史最高',
    gameoverDailyBestLabel: en ? 'TODAY BEST' : '今日最高',
  };
  return map[key];
}

export function formatHudScoreSub(rounds, score, slayCount) {
  if (isEnglish()) {
    return rounds >= 3
      ? `${getRankBadge(rounds)}  ·  SCORE ${score}`
      : `SCORE ${score}  ·  SLAYS ${slayCount}`;
  }
  return rounds >= 3
    ? `${getRankBadge(rounds)}  ·  得分 ${score}`
    : `得分 ${score}  ·  斩鬼 ${slayCount}`;
}

export function formatDailyPillLabel(dailyBestRounds) {
  if (isEnglish()) {
    return dailyBestRounds > 0 ? `DAILY · BEST ${dailyBestRounds}` : 'DAILY SEED';
  }
  return dailyBestRounds > 0 ? `今日同序 · ${dailyBestRounds}回` : '今日同序';
}

export function formatDeathStatsLine(d, bestRounds, archive) {
  if (isEnglish()) {
    const rec =
      d.mode === 'daily'
        ? `DAILY BEST ${archive ? archive.dailyBestRounds : bestRounds}`
        : `BEST ${bestRounds}`;
    return `SCORE ${d.score}  ·  SLAYS ${d.slayCount || 0}  ·  GRAZE ${d.grazeCount}  ·  ${rec}`;
  }
  const recordLabel =
    d.mode === 'daily'
      ? `今日最高 ${archive ? archive.dailyBestRounds : bestRounds} 回`
      : `历史最高 ${bestRounds} 回`;
  return `得分 ${d.score}  ·  斩鬼 ${d.slayCount || 0}  ·  擦弹 ${d.grazeCount}  ·  ${recordLabel}`;
}

export function getRoundTaunt(rounds, opts = {}) {
  if (isEnglish()) {
    if (opts.isOpeningHook) return 'ULTIMATE READY! TAP TO WIPE ALL!';
    if (opts.justStrippedPower) return 'POWER GONE! RED DEMONS KILL YOU!';
    if (rounds <= 0) return 'SURVIVE 3 ROUNDS! DODGE RED DEMONS!';
    if (rounds === 1) return '1 SEAL DOWN. DON’T DIE YET.';
    if (rounds === 2) return '1 MORE SEAL! STAY SHARP!';
    if (rounds === 3) return '3 SEALS BROKEN! WELCOME TO HELL!';
    if (rounds === 4) return 'THAT LAST SLASH JUST TRAPPED YOU.';
    if (rounds <= 6) return 'NOT BAD. HOW LONG CAN YOU LAST?';
    if (rounds <= 9) return 'STILL ALIVE? FEARLESS.';
    if (rounds <= 13) return '...ARE YOU EVEN HUMAN?';
    if (rounds <= 19) return 'OKAY. I UNDERESTIMATED YOU.';
    return 'BLADE GOD.';
  }
  if (opts.isOpeningHook) return '开局必杀！点一下斩爆全屏！';
  if (opts.justStrippedPower) return '剑气已空！红鬼撞上就死！';
  if (rounds <= 0) return '破三印再走！红鬼撞上即死！';
  if (rounds === 1) return '才破一印，别现在死。';
  if (rounds === 2) return '还差最后一印！稳住！';
  if (rounds === 3) return '三印已破！修罗场开！';
  if (rounds === 4) return '刚才那刀，把路堵死了。';
  if (rounds <= 6) return '有点东西。看你能撑几回。';
  if (rounds <= 9) return '还活着？你是真不怕死。';
  if (rounds <= 13) return '……你平时就这么疯？';
  if (rounds <= 19) return '行，算我小看你了。';
  return '万影斩神。';
}

export function getGuideHint(rounds, opts = {}) {
  if (isEnglish()) {
    if (opts.isOpeningHook) return 'TAP / SPACE · ONE SLASH CLEARS ALL!';
    if (opts.justStrippedPower) return 'POWER EMPTY · DODGE RED, SLASH GOLD!';
    if (rounds === 0) return 'AIM AT GOLD JADE · TAP TO SLASH!';
    if (rounds === 1) return 'RED = DEATH · FILL 3 GEMS TO WIPE ALL';
    return '';
  }
  if (opts.isOpeningHook) return '点屏幕！一刀清全屏！';
  if (opts.justStrippedPower) return '剑气已空 · 躲红鬼，斩金玉！';
  if (rounds === 0) return '激光扫到金玉，点一下就斩！';
  if (rounds === 1) return '红鬼撞上就死 · 攒满 3 珠再反杀';
  return '';
}

const BULLSEYE_LINES = ['一闪穿心!', '正中死穴!', '斩!!', '绝杀穿心!'];
const BULLSEYE_LINES_EN = ['CRITICAL!', 'BULLSEYE!', 'FLASH CUT!', 'PERFECT!'];
const GRAZE_SINGLE_LINES = ['危!! 差1毫米!', '刀尖舔血!', '鬼门关前!', '差点封喉!'];
const GRAZE_SINGLE_LINES_EN = ['GRAZE! 1MM!', 'RAZOR CLOSE!', 'NEAR MISS!', 'CHEATED DEATH!'];

export function getBullseyeFloater(comboIndex, gain) {
  const pool = isEnglish() ? BULLSEYE_LINES_EN : BULLSEYE_LINES;
  const tag = pool[Math.abs(comboIndex) % pool.length];
  return `${tag} +${gain}`;
}

export function getGrazeFloater(streak, totalGrazes) {
  if (isEnglish()) {
    if (streak >= 3) return `INSANE GRAZE ×${streak}!`;
    if (streak === 2) return 'DOUBLE NEAR MISS!';
    return GRAZE_SINGLE_LINES_EN[Math.abs(totalGrazes) % GRAZE_SINGLE_LINES_EN.length];
  }
  if (streak >= 3) return `危!! 疯子 ×${streak}`;
  if (streak === 2) return '危!! 双重死里逃生!';
  return GRAZE_SINGLE_LINES[Math.abs(totalGrazes) % GRAZE_SINGLE_LINES.length];
}

export function getOverdriveReadyText() {
  return isEnglish() ? 'OVERDRIVE! SLASH A DEMON!' : '无敌就绪！斩红鬼清全屏！';
}

export function getSlayFloater(streak, bonus) {
  if (isEnglish()) {
    if (streak >= 2) return `CHAIN SLAY ×${streak}!`;
    return `SHATTERED! +${bonus}`;
  }
  if (streak >= 2) return `连斩 ×${streak}!`;
  return `斩碎！+${bonus}`;
}

export function getFullClearFloater(count, wasOpeningHook = false) {
  if (isEnglish()) {
    if (wasOpeningHook) return `FIRST BLOOD! FULL WIPE ×${count}!!`;
    if (count >= 6) return `JUDGMENT CUT ×${count}!!`;
    if (count >= 3) return `SCREEN WIPE ×${count}!!`;
    if (count === 2) return 'DOUBLE WIPE!!';
    return 'FLASH CLEAR!!';
  }
  if (wasOpeningHook) return `开刃！全屏斩尽 ×${count}!!`;
  if (count >= 6) return `万影斩灭 ×${count}!!`;
  if (count >= 3) return `全屏斩尽 ×${count}!!`;
  if (count === 2) return '全屏双斩清场!!';
  return '一闪清场!!';
}

export function getShockwaveFloater(count) {
  if (isEnglish()) {
    if (count >= 4) return `GOLD NOVA ×${count}!!`;
    if (count >= 2) return `SHOCKWAVE ×${count}!`;
    return 'SHATTERED!';
  }
  if (count >= 4) return `金环清屏 ×${count}!!`;
  if (count >= 2) return `金环清场 ×${count}!`;
  return '金环震碎！';
}

// 离线可晒分段战报
export function getRankBadge(rounds) {
  if (isEnglish()) {
    if (rounds <= 0) return 'SEAL 0 · FALLEN AT THE GATE';
    if (rounds === 1) return 'SEAL [I] · TOP 76%';
    if (rounds === 2) return '1 SLASH SHORT OF 3 ROUNDS! TOP 49%';
    if (rounds === 3) return '3 SEALS BROKEN · ONLY 26% SURVIVE';
    if (rounds <= 5) return `RONIN · TOP ${32 - rounds * 3}%`;
    if (rounds <= 9) return `PHANTOM SLAYER · TOP ${16 - Math.min(11, rounds - 5)}%`;
    if (rounds <= 14) return 'ECLIPSE MASTER · TOP 2%';
    return 'BLADE GOD · TOP 0.5%';
  }
  if (rounds <= 0) return '未破首印 · 倒在起跑线';
  if (rounds === 1) return '破 [壹] 印 · 击败 24% 挑战者';
  if (rounds === 2) return '差 1 刀破三印！已超越 51% 挑战者';
  if (rounds === 3) return '三印破境 · 全服仅 26% 撑过三回合';
  if (rounds <= 5) return `修罗初阶 · 超越 ${68 + rounds * 3}% 挑战者`;
  if (rounds <= 9) return `斩影修罗 · 超越 ${84 + Math.min(11, rounds - 5) * 2}% 挑战者`;
  if (rounds <= 14) return '日蚀剑豪 · 超越 98% 挑战者';
  return '万影斩神 · 全服前 0.5% 怪物';
}

export function getDeathTaunt(deathInfo) {
  const n = deathInfo.totalGhosts || 0;
  const sec = deathInfo.ageSec || 1;
  const pick = (arr) => arr[(n + sec + (deathInfo.killerId || 0)) % arr.length];

  if (isEnglish()) {
    if (n === 2) return '1 SLASH AWAY FROM 3 ROUNDS! HURTS, HUH?';
    if (n <= 1) {
      return pick([
        'THREE ROUNDS, AND YOU FELL ON ONE.',
        'JUST USED YOUR ULTIMATE, ALREADY DEAD?',
      ]);
    }
    if (sec <= 2) return `KILLED BY YOUR OWN SLASH FROM ${sec}S AGO.`;
    if (n <= 5) {
      return pick([
        'BROKE 3 SEALS, STILL SLAIN BY PAST YOU.',
        'NICE CUT. YOUR SHADOW HIT HARDER.',
      ]);
    }
    if (n <= 9) {
      return pick([
        'ALMOST IMPRESSED ME. ALMOST.',
        'DODGED SO LONG, KILLED BY YOURSELF.',
      ]);
    }
    if (n <= 15) {
      return pick([
        'OKAY, YOU’RE ACTUALLY BUILT DIFFERENT.',
        `SURVIVED ${n} ROUNDS. SCREENSHOT THAT.`,
      ]);
    }
    return 'INSANE. AN ARMY OF SHADOWS COULDN’T STOP YOU.';
  }

  if (n === 2) {
    return '就差最后 1 刀过三回合！不甘心吧？';
  }
  if (n <= 1) {
    return pick([
      '我说三回合，你还真一印都撑不住。',
      '刚爽完开局大招，就撞死在红鬼上？',
    ]);
  }
  if (sec <= 2) {
    return `${sec}秒前刚出的刀，反手把自己封喉了。`;
  }
  if (n <= 5) {
    return pick([
      '破了三印又怎样，还不是死在自己影子里。',
      '刚才那刀挺帅，可惜红鬼没放过你。',
    ]);
  }
  if (n <= 9) {
    return pick([
      '差一点我就高看你一眼了。',
      '躲这么久，最后还是被过去的自己斩了。',
    ]);
  }
  if (n <= 15) {
    return pick([
      '行，算你狠。换别人早死八回了。',
      `活了${n}回合，截图够吹一阵了。`,
    ]);
  }
  return '服了。满屏红鬼都按不住你。';
}

export function getRestartLabel(rounds) {
  if (isEnglish()) {
    if (rounds === 2) return '1 SLASH SHORT · RETRY!';
    if (rounds < 3) return 'TRY AGAIN · BREAK 3 SEALS';
    if (rounds <= 9) return 'PLAY AGAIN · PUSH HIGHER';
    return 'ONE MORE RUN · NO LIMITS';
  }
  if (rounds === 2) return '就差 1 刀！再来！';
  if (rounds < 3) return '不服？再来破三印。';
  if (rounds <= 9) return '再来一局冲榜。';
  return '继续，看你极限在哪。';
}
