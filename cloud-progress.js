// 云存档管理（dy.loadArchive / dy.saveArchive，3.2s 节流，读档失败绝不覆盖旧档）

import { getTodayKey } from './core/engine.js';

const SAVE_INTERVAL_MS = 3200;

export function createDefaultArchive(todayKey = getTodayKey()) {
  return {
    v: 1,
    bestRounds: 0,
    bestScore: 0,
    bestSlays: 0,
    totalRuns: 0,
    dailyKey: todayKey,
    dailyBestRounds: 0,
    dailyBestScore: 0,
  };
}

export function mergeArchive(local, remote, todayKey = getTodayKey()) {
  const a = local || createDefaultArchive(todayKey);
  const b = remote || createDefaultArchive(todayKey);
  const merged = {
    v: 1,
    bestRounds: Math.max(Number(a.bestRounds) || 0, Number(b.bestRounds) || 0),
    bestScore: Math.max(Number(a.bestScore) || 0, Number(b.bestScore) || 0),
    bestSlays: Math.max(Number(a.bestSlays) || 0, Number(b.bestSlays) || 0),
    totalRuns: Math.max(Number(a.totalRuns) || 0, Number(b.totalRuns) || 0),
    dailyKey: todayKey,
    dailyBestRounds: 0,
    dailyBestScore: 0,
  };
  if (a.dailyKey === todayKey) {
    merged.dailyBestRounds = Math.max(merged.dailyBestRounds, Number(a.dailyBestRounds) || 0);
    merged.dailyBestScore = Math.max(merged.dailyBestScore, Number(a.dailyBestScore) || 0);
  }
  if (b.dailyKey === todayKey) {
    merged.dailyBestRounds = Math.max(merged.dailyBestRounds, Number(b.dailyBestRounds) || 0);
    merged.dailyBestScore = Math.max(merged.dailyBestScore, Number(b.dailyBestScore) || 0);
  }
  return merged;
}

export function createCloudStore() {
  const today = getTodayKey();
  const data = createDefaultArchive(today);
  let loadedOk = false;
  let dirty = false;
  let saving = false;
  let lastSaveAt = 0;
  let timer = null;

  function applyMerged(next) {
    Object.assign(data, next);
  }

  async function load(onSynced) {
    if (typeof dy === 'undefined' || typeof dy.loadArchive !== 'function') {
      loadedOk = true;
      return true;
    }
    try {
      const res = await dy.loadArchive();
      if (!res || !res.ok) {
        loadedOk = false;
        return false;
      }
      loadedOk = true;
      if (res.exist && typeof res.data === 'string' && res.data.trim()) {
        try {
          const parsed = JSON.parse(res.data);
          applyMerged(mergeArchive(data, parsed, getTodayKey()));
        } catch (_) {
          // 损坏记录不覆写
          loadedOk = false;
          return false;
        }
      }
      if (typeof onSynced === 'function') onSynced(data);
      if (dirty) scheduleSave();
      return true;
    } catch (_) {
      loadedOk = false;
      return false;
    }
  }

  async function flushSave() {
    if (!dirty || !loadedOk || saving) return;
    if (typeof dy === 'undefined' || typeof dy.saveArchive !== 'function') {
      dirty = false;
      return;
    }
    const now = Date.now();
    const wait = SAVE_INTERVAL_MS - (now - lastSaveAt);
    if (wait > 0) {
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          void flushSave();
        }, wait + 40);
      }
      return;
    }
    saving = true;
    dirty = false;
    const payload = JSON.stringify(data);
    try {
      const res = await dy.saveArchive(payload);
      lastSaveAt = Date.now();
      if (!res || !res.ok) {
        dirty = true;
        console.warn('[cloud] saveArchive failed', res && res.code, res && res.logid);
      }
    } catch (err) {
      dirty = true;
      console.warn('[cloud] saveArchive exception', err);
    } finally {
      saving = false;
      if (dirty) scheduleSave();
    }
  }

  function scheduleSave() {
    if (!loadedOk) return;
    const elapsed = Date.now() - lastSaveAt;
    if (elapsed >= SAVE_INTERVAL_MS && !saving) {
      void flushSave();
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        void flushSave();
      }, Math.max(80, SAVE_INTERVAL_MS - elapsed + 40));
    }
  }

  function recordRun({ rounds = 0, score = 0, slays = 0, mode = 'endless', dateKey = getTodayKey(), finished = false }) {
    const curToday = getTodayKey();
    if (data.dailyKey !== curToday) {
      data.dailyKey = curToday;
      data.dailyBestRounds = 0;
      data.dailyBestScore = 0;
    }
    let changed = false;
    if (rounds > data.bestRounds) {
      data.bestRounds = rounds;
      changed = true;
    }
    if (score > data.bestScore) {
      data.bestScore = score;
      changed = true;
    }
    if (slays > data.bestSlays) {
      data.bestSlays = slays;
      changed = true;
    }
    if (mode === 'daily' && dateKey === curToday) {
      if (rounds > data.dailyBestRounds) {
        data.dailyBestRounds = rounds;
        changed = true;
      }
      if (score > data.dailyBestScore) {
        data.dailyBestScore = score;
        changed = true;
      }
    }
    if (finished) {
      data.totalRuns += 1;
      changed = true;
    }
    if (changed) {
      dirty = true;
      scheduleSave();
    }
  }

  return {
    data,
    load,
    flushSave,
    recordRun,
  };
}
