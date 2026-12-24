// 反派挑衅文案库 · 极简直给 + 三回合生死印 + 可晒分段战报

export function getRoundTaunt(rounds, opts = {}) {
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
  if (opts.isOpeningHook) return '点屏幕！一刀清全屏！';
  if (opts.justStrippedPower) return '剑气已空 · 躲红鬼，斩金玉！';
  if (rounds === 0) return '激光扫到金玉，点一下就斩！';
  if (rounds === 1) return '红鬼撞上就死 · 攒满 3 珠再反杀';
  return '';
}

const BULLSEYE_LINES = ['一闪穿心!', '正中死穴!', '斩!!', '绝杀穿心!'];
const GRAZE_SINGLE_LINES = ['危!! 差1毫米!', '刀尖舔血!', '鬼门关前!', '差点封喉!'];

export function getBullseyeFloater(comboIndex, gain) {
  const tag = BULLSEYE_LINES[Math.abs(comboIndex) % BULLSEYE_LINES.length];
  return `${tag} +${gain}`;
}

export function getGrazeFloater(streak, totalGrazes) {
  if (streak >= 3) return `危!! 疯子 ×${streak}`;
  if (streak === 2) return '危!! 双重死里逃生!';
  return GRAZE_SINGLE_LINES[Math.abs(totalGrazes) % GRAZE_SINGLE_LINES.length];
}

export function getOverdriveReadyText() {
  return '无敌就绪！斩红鬼清全屏！';
}

export function getSlayFloater(streak, bonus) {
  if (streak >= 2) return `连斩 ×${streak}!`;
  return `斩碎！+${bonus}`;
}

export function getFullClearFloater(count, wasOpeningHook = false) {
  if (wasOpeningHook) return `开刃！全屏斩尽 ×${count}!!`;
  if (count >= 6) return `万影斩灭 ×${count}!!`;
  if (count >= 3) return `全屏斩尽 ×${count}!!`;
  if (count === 2) return '全屏双斩清场!!';
  return '一闪清场!!';
}

export function getShockwaveFloater(count) {
  if (count >= 4) return `金环清屏 ×${count}!!`;
  if (count >= 2) return `金环清场 ×${count}!`;
  return '金环震碎！';
}

// 离线可晒分段战报（服务评论区炫耀与“差1刀破三印”执念）
export function getRankBadge(rounds) {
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
  if (rounds === 2) return '就差 1 刀！再来！';
  if (rounds < 3) return '不服？再来破三印。';
  if (rounds <= 9) return '再来一局冲榜。';
  return '继续，看你极限在哪。';
}
