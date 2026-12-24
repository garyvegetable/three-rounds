/**
 * douyin-interact-bridge-sdk 本地运行兜底（符合 dy 3.0 契约）
 * 当使用 `douyin-interact-bridge-cli check / preview / upload` 构建时，
 * CLI 会自动以内置宿主 SDK 替换本文件。
 */
(function () {
  if (typeof window !== 'undefined' && window.dy) return;

  var params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  var currentScene = params.get('scene') === 'feed' ? 'feed' : 'detail';
  var isVisible = true;
  var lifecycleListeners = [];
  var safeAreaListeners = [];
  var archiveMemory = null;

  function computeSnapshot() {
    var w = (typeof window !== 'undefined' && window.innerWidth) || 390;
    var h = (typeof window !== 'undefined' && window.innerHeight) || 844;
    if (window.__dyHostSnapshot) return window.__dyHostSnapshot;
    if (currentScene === 'detail') {
      return {
        safeArea: {
          left: Math.round(w * 0.03),
          top: Math.round(h * 0.04),
          right: Math.round(w * 0.97),
          bottom: Math.round(h * 0.96),
        },
        avoidAreas: [],
      };
    }
    return {
      safeArea: {
        left: Math.round(w * 0.04),
        top: Math.round(h * 0.09),
        right: Math.round(w * 0.83),
        bottom: Math.round(h * 0.78),
      },
      avoidAreas: [],
    };
  }

  function emitLifecycle(type, extra) {
    var payload = Object.assign(
      { type: type, visible: isVisible, scene: currentScene },
      extra || {}
    );
    lifecycleListeners.slice().forEach(function (fn) {
      try {
        fn(payload);
      } catch (err) {
        console.error('[dy-sdk] lifecycle error:', err);
      }
    });
  }

  function emitSafeArea() {
    var snap = computeSnapshot();
    safeAreaListeners.slice().forEach(function (fn) {
      try {
        fn(snap);
      } catch (err) {
        console.error('[dy-sdk] safeArea error:', err);
      }
    });
  }

  var dy = {
    __isLocalFallback: true,
    createCanvas: function () {
      return document.createElement('canvas');
    },
    createImage: function () {
      return new Image();
    },
    deferFeedReady: function () {
      var fired = false;
      return function () {
        if (fired) return;
        fired = true;
        if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
          try {
            window.parent.postMessage({ type: 'dy:feedReady' }, '*');
          } catch (_) {}
        }
      };
    },
    getSafeArea: function () {
      return computeSnapshot();
    },
    onSafeAreaChange: function (fn) {
      if (typeof fn === 'function' && safeAreaListeners.indexOf(fn) === -1) {
        safeAreaListeners.push(fn);
      }
    },
    offSafeAreaChange: function (fn) {
      var idx = safeAreaListeners.indexOf(fn);
      if (idx >= 0) safeAreaListeners.splice(idx, 1);
    },
    watchSafeArea: function (fn) {
      if (typeof fn === 'function') {
        dy.onSafeAreaChange(fn);
        fn(computeSnapshot());
      }
      return {
        unsubscribe: function () {
          dy.offSafeAreaChange(fn);
        },
      };
    },
    onLifecycleChange: function (fn) {
      if (typeof fn !== 'function') return;
      if (lifecycleListeners.indexOf(fn) === -1) {
        lifecycleListeners.push(fn);
      }
      fn({ type: 'init', visible: isVisible, scene: currentScene });
    },
    offLifecycleChange: function (fn) {
      var idx = lifecycleListeners.indexOf(fn);
      if (idx >= 0) lifecycleListeners.splice(idx, 1);
    },
    vibrateShort: function (opts) {
      try {
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(18);
      } catch (_) {}
      if (opts && typeof opts.success === 'function') opts.success({});
      if (opts && typeof opts.complete === 'function') opts.complete({});
    },
    vibrateLong: function (opts) {
      try {
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(55);
      } catch (_) {}
      if (opts && typeof opts.success === 'function') opts.success({});
      if (opts && typeof opts.complete === 'function') opts.complete({});
    },
    loadArchive: async function () {
      try {
        if (!archiveMemory) return { ok: true, exist: false, data: '' };
        return { ok: true, exist: true, data: archiveMemory };
      } catch (e) {
        return { ok: false, code: 'SIM_READ_ERR', errMsg: String(e) };
      }
    },
    saveArchive: async function (text) {
      try {
        archiveMemory = String(text || '');
        return { ok: true };
      } catch (e) {
        return { ok: false, code: 'SIM_WRITE_ERR', errMsg: String(e) };
      }
    },
  };

  if (typeof window !== 'undefined') {
    window.dy = dy;
    window.addEventListener('resize', emitSafeArea);
    document.addEventListener('visibilitychange', function () {
      isVisible = document.visibilityState !== 'hidden';
      emitLifecycle(isVisible ? 'show' : 'hide', isVisible ? { showOptions: {} } : undefined);
    });
    window.addEventListener('message', function (ev) {
      var msg = ev && ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'dySim:setScene' && (msg.scene === 'feed' || msg.scene === 'detail')) {
        if (msg.snapshot) window.__dyHostSnapshot = msg.snapshot;
        currentScene = msg.scene;
        emitSafeArea();
        emitLifecycle('scene');
      } else if (msg.type === 'dySim:setSnapshot' && msg.snapshot) {
        window.__dyHostSnapshot = msg.snapshot;
        emitSafeArea();
      } else if (msg.type === 'dySim:visibility') {
        isVisible = Boolean(msg.visible);
        emitLifecycle(isVisible ? 'show' : 'hide', isVisible ? { showOptions: {} } : undefined);
      }
    });
  }
})();
