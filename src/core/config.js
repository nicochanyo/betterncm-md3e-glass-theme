/* ==========================================================================
   Config Store — Schema, Persistence, Pub-Sub & JSON Export/Import
   ========================================================================== */

MD3E.Config = (function () {
  var STORAGE_KEY = 'md3e-glass-theme.config.v1';

  var DEFAULT_CONFIG = {
    // 介面語言
    language: 'zh-TW',           // 'zh-TW' | 'zh-CN' | 'en'

    // 背景與暗部遮罩
    bgMode: 'aurora',            // 'custom' | 'cover' | 'aurora' | 'url'
    bgCustomId: '',              // Active saved gallery wallpaper ID
    bgUrl: '',                   // Remote / local URL wallpaper
    bgBlur: 14,                  // 0 - 60 px
    bgScrimOpacity: 46,          // 0 - 90 %
    bgScrimStyle: 'vignette',    // 'vignette' | 'tonal' | 'solid'
    bgBrightness: 88,            // 30 - 130 %
    bgSaturate: 115,             // 50 - 180 %
    bgFit: 'cover',              // 'cover' | 'contain'
    bgPosition: 'center',        // 'center' | 'top' | 'bottom'
    bgKenBurns: false,
    bgParallax: false,
    auroraDynamic: true,
    auroraBrightness: 100,       // 40 - 160 %
    auroraContrast: 100,         // 50 - 160 %
    auroraSpeed: 100,            // 20 - 300 %
    auroraFps: 24,               // 10 - 60 FPS

    // 色彩與主題
    themeAppearance: 'auto',     // 'auto' | 'dark' | 'light'
    colorSource: 'cover',        // 'cover' | 'wallpaper' | 'preset' | 'custom'
    colorScheme: 'expressive',   // 'expressive' | 'vibrant' | 'tonal-spot' | 'fidelity'
    presetId: 'electric-violet',
    customSeedHex: '#9b7cff',
    nativeMenuTint: true,

    // 毛玻璃質感
    glassQuality: 'balanced',    // 'ultra-fast' | 'balanced' | 'deep-frost'
    glassBlur: 10,               // 0 - 28 px
    glassOpacity: 52,            // 10 - 92 %
    glassRim: 28,                // 0 - 100 %
    glassTint: 16,               // 0 - 50 %
    sidebarCustomOpacity: 24,    // 0 - 85 %
    sidebarOpacity: 0,           // 0 - 80 %
    sidebarBrightness: 100,      // 50 - 150 %
    cornerStyle: 'expressive',   // 'expressive' | 'compact' | 'ultra'
    floatingPlaybar: true,
    vinylGlass: true,
    appleMusicPlayer: true,
    lyricBlur: true,
    playerCustomBg: true,
    playerBgMode: 'cover-mesh',  // 'cover-mesh' | 'theme-bg'
    playerForceCustomOnSpecial: false,
    playerBgBrightness: 100,     // 40 - 160 %
    playerBgContrast: 100,       // 50 - 160 %
    playerBgScrim: 38,           // 0 - 85 %
    bgAudioReactive: false,
    bgAudioIntensity: 100,       // 20 - 160 %
    lyricAmllTtml: false,
    lyricDuetAlign: true,
    lyricBgVocals: true,
    lyricRomaji: false,
    filmGrain: false,
    hideLogo: false,
    perfBoost: true,

    // 動效引擎
    motionIntensity: 'expressive', // 'expressive' | 'balanced' | 'reduced'
    enableRipple: true,
    enableGlare: false,
    enableSlidingPill: true,
    enableFlowProgress: true,
    enableShapeMorph: true
  };

  var state = Object.assign({}, DEFAULT_CONFIG);
  var listeners = [];
  var persistTimer = null;
  var persistDirty = false;

  function persistNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
    try {
      if (typeof plugin !== 'undefined' && plugin && typeof plugin.setConfig === 'function') {
        plugin.setConfig('md3eConfig', state);
      }
    } catch (e) {}
  }

  function flushPersist() {
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!persistDirty) return;
    persistDirty = false;
    persistNow();
  }

  function schedulePersist(immediate) {
    if (immediate || typeof setTimeout !== 'function') {
      if (persistTimer !== null && typeof clearTimeout === 'function') {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      persistDirty = false;
      persistNow();
      return;
    }
    persistDirty = true;
    if (persistTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(flushPersist, 250);
    if (persistTimer && typeof persistTimer.unref === 'function') {
      persistTimer.unref();
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', flushPersist);
  }

  function clampNumber(val, min, max, fallback) {
    var num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function sanitize(raw) {
    var next = Object.assign({}, DEFAULT_CONFIG, raw && typeof raw === 'object' ? raw : {});
    if (['zh-TW', 'zh-CN', 'en'].indexOf(next.language) === -1) next.language = DEFAULT_CONFIG.language;
    if (['custom', 'cover', 'aurora', 'url'].indexOf(next.bgMode) === -1) next.bgMode = DEFAULT_CONFIG.bgMode;
    if (['vignette', 'tonal', 'solid'].indexOf(next.bgScrimStyle) === -1) next.bgScrimStyle = DEFAULT_CONFIG.bgScrimStyle;
    if (['cover', 'contain'].indexOf(next.bgFit) === -1) next.bgFit = DEFAULT_CONFIG.bgFit;
    if (['center', 'top', 'bottom'].indexOf(next.bgPosition) === -1) next.bgPosition = DEFAULT_CONFIG.bgPosition;
    if (['auto', 'dark', 'light'].indexOf(next.themeAppearance) === -1) next.themeAppearance = DEFAULT_CONFIG.themeAppearance;
    if (['cover', 'wallpaper', 'preset', 'custom'].indexOf(next.colorSource) === -1) next.colorSource = DEFAULT_CONFIG.colorSource;
    if (['expressive', 'vibrant', 'tonal-spot', 'fidelity'].indexOf(next.colorScheme) === -1) next.colorScheme = DEFAULT_CONFIG.colorScheme;
    if (['expressive', 'compact', 'ultra'].indexOf(next.cornerStyle) === -1) next.cornerStyle = DEFAULT_CONFIG.cornerStyle;
    if (['ultra-fast', 'balanced', 'deep-frost'].indexOf(next.glassQuality) === -1) next.glassQuality = DEFAULT_CONFIG.glassQuality;
    if (['cover-mesh', 'theme-bg'].indexOf(next.playerBgMode) === -1) next.playerBgMode = DEFAULT_CONFIG.playerBgMode;
    if (['expressive', 'balanced', 'reduced'].indexOf(next.motionIntensity) === -1) next.motionIntensity = DEFAULT_CONFIG.motionIntensity;
    if (raw && typeof raw === 'object' && typeof raw.enableFlowProgress === 'undefined' && typeof raw.enableWavyProgress === 'boolean') {
      next.enableFlowProgress = raw.enableWavyProgress;
    }
    delete next.enableWavyProgress;
    delete next.enableStaggerReveal;

    next.bgBlur = clampNumber(next.bgBlur, 0, 60, DEFAULT_CONFIG.bgBlur);
    next.bgScrimOpacity = clampNumber(next.bgScrimOpacity, 0, 90, DEFAULT_CONFIG.bgScrimOpacity);
    next.bgBrightness = clampNumber(next.bgBrightness, 30, 130, DEFAULT_CONFIG.bgBrightness);
    next.bgSaturate = clampNumber(next.bgSaturate, 50, 180, DEFAULT_CONFIG.bgSaturate);
    next.glassBlur = clampNumber(next.glassBlur, 0, 28, DEFAULT_CONFIG.glassBlur);
    next.glassOpacity = clampNumber(next.glassOpacity, 10, 92, DEFAULT_CONFIG.glassOpacity);
    next.glassRim = clampNumber(next.glassRim, 0, 100, DEFAULT_CONFIG.glassRim);
    next.glassTint = clampNumber(next.glassTint, 0, 50, DEFAULT_CONFIG.glassTint);
    next.auroraDynamic = Boolean(next.auroraDynamic);
    next.auroraBrightness = clampNumber(next.auroraBrightness, 40, 160, DEFAULT_CONFIG.auroraBrightness);
    next.auroraContrast = clampNumber(next.auroraContrast, 50, 160, DEFAULT_CONFIG.auroraContrast);
    next.auroraSpeed = clampNumber(next.auroraSpeed, 20, 300, DEFAULT_CONFIG.auroraSpeed);
    next.auroraFps = clampNumber(next.auroraFps, 10, 60, DEFAULT_CONFIG.auroraFps);
    next.sidebarCustomOpacity = clampNumber(next.sidebarCustomOpacity, 0, 85, DEFAULT_CONFIG.sidebarCustomOpacity);
    next.sidebarOpacity = clampNumber(next.sidebarOpacity, 0, 80, DEFAULT_CONFIG.sidebarOpacity);
    next.sidebarBrightness = clampNumber(next.sidebarBrightness, 50, 150, DEFAULT_CONFIG.sidebarBrightness);
    next.lyricBlur = Boolean(next.lyricBlur);
    next.playerCustomBg = next.playerCustomBg !== false;
    next.playerForceCustomOnSpecial = Boolean(next.playerForceCustomOnSpecial);
    next.playerBgBrightness = clampNumber(next.playerBgBrightness, 40, 160, DEFAULT_CONFIG.playerBgBrightness);
    next.playerBgContrast = clampNumber(next.playerBgContrast, 50, 160, DEFAULT_CONFIG.playerBgContrast);
    next.playerBgScrim = clampNumber(next.playerBgScrim, 0, 85, DEFAULT_CONFIG.playerBgScrim);
    next.bgAudioReactive = Boolean(next.bgAudioReactive);
    next.bgAudioIntensity = clampNumber(next.bgAudioIntensity, 20, 160, DEFAULT_CONFIG.bgAudioIntensity);
    next.lyricAmllTtml = Boolean(next.lyricAmllTtml);
    next.lyricDuetAlign = next.lyricDuetAlign !== false;
    next.lyricBgVocals = next.lyricBgVocals !== false;
    next.lyricRomaji = Boolean(next.lyricRomaji);
    if (typeof next.customSeedHex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(next.customSeedHex)) {
      next.customSeedHex = DEFAULT_CONFIG.customSeedHex;
    }
    return next;
  }

  function load() {
    var parsed = null;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (e) {}
    if (!parsed) {
      try {
        if (typeof plugin !== 'undefined' && plugin && typeof plugin.getConfig === 'function') {
          parsed = plugin.getConfig('md3eConfig', null);
        }
      } catch (e) {}
    }
    state = sanitize(parsed);
    return state;
  }

  function notify(changedKeys) {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](state, changedKeys);
      } catch (e) {
        console.error('[MD3E] Config listener error:', e);
      }
    }
  }

  function get() {
    return Object.assign({}, state);
  }

  function peek() {
    return state;
  }

  function set(partial) {
    if (!partial || typeof partial !== 'object') return state;
    var merged = sanitize(Object.assign({}, state, partial));
    var changedKeys = [];
    var keys = Object.keys(merged);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (merged[k] !== state[k]) changedKeys.push(k);
    }
    if (!changedKeys.length) return state;
    state = merged;
    schedulePersist(false);
    notify(changedKeys);
    return state;
  }

  function resetKeys(keys) {
    if (!Array.isArray(keys) || !keys.length) return state;
    var patch = {};
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, k)) {
        patch[k] = DEFAULT_CONFIG[k];
      }
    }
    return set(patch);
  }

  function reset() {
    var prev = state;
    state = Object.assign({}, DEFAULT_CONFIG, { language: prev.language });
    var changedKeys = Object.keys(state).filter(function (k) {
      return state[k] !== prev[k];
    });
    schedulePersist(true);
    notify(changedKeys);
    return state;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var idx = listeners.indexOf(fn);
      if (idx !== -1) listeners.splice(idx, 1);
    };
  }

  function exportJson() {
    return JSON.stringify(state, null, 2);
  }

  function importJson(jsonText) {
    var parsed = JSON.parse(jsonText);
    var prev = state;
    state = sanitize(parsed);
    var changedKeys = Object.keys(state).filter(function (k) {
      return state[k] !== prev[k];
    });
    schedulePersist(true);
    notify(changedKeys);
    return state;
  }

  load();

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    get: get,
    peek: peek,
    set: set,
    reset: reset,
    resetKeys: resetKeys,
    flushPersist: flushPersist,
    subscribe: subscribe,
    exportJson: exportJson,
    importJson: importJson
  };
})();
