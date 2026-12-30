/* ==========================================================================
   Main Entrypoint — Orchestrates MD3E Glass Theme Lifecycle & Compatibility
   ========================================================================== */

(function bootstrapMd3eGlass() {
  var cssBundle = __MD3E_CSS_BUNDLE__;
  var lastWallpaperRgb = null;
  var lastMenuSyncKey = '';
  var lastMenuSyncRgb = null;
  var lastAppliedCoverRgb = null;
  var lastAppliedPalette = null;
  var nativeSkinTimer = null;
  var coverPaletteTimer = null;
  var lastNativeSkinCallAt = 0;
  var applyRafId = null;
  var applyFallbackTimer = null;

  function setExclusiveBodyClass(target, candidates) {
    var cl = document.body && document.body.classList;
    if (!cl) return;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c === target) {
        if (!cl.contains(c)) cl.add(c);
      } else if (cl.contains(c)) {
        cl.remove(c);
      }
    }
  }

  function toggleBodyClassIfNeeded(cls, next) {
    var cl = document.body && document.body.classList;
    if (!cl) return;
    var flag = Boolean(next);
    if (cl.contains(cls) !== flag) {
      cl.toggle(cls, flag);
    }
  }

  function rgbDist(a, b) {
    if (!a || !b) return Infinity;
    var dr = a[0] - b[0];
    var dg = a[1] - b[1];
    var db = a[2] - b[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function scheduleIdle(fn, timeoutMs) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(fn, { timeout: timeoutMs || 200 });
    } else {
      setTimeout(fn, Math.min(120, timeoutMs || 100));
    }
  }

  function injectCoreCss() {
    var style = document.getElementById('md3e-glass-core-css');
    if (!style) {
      style = document.createElement('style');
      style.id = 'md3e-glass-core-css';
      document.head.appendChild(style);
    }
    if (style.textContent !== cssBundle) {
      style.textContent = cssBundle;
    }
    document.documentElement.classList.add('md3e-glass-active');
    if (document.body) {
      document.body.classList.add('md3e-glass-theme');
    }
  }

  function detectEcosystemFlags() {
    // AdvancedPlayBar always injects #apb-style even when its bar is disabled;
    // prefer its explicit barEnabled state when available before falling back to DOM probes.
    var apbState = window.__advancedPlayBar && window.__advancedPlayBar.state;
    var apbStyleEl = document.getElementById('apb-style');
    var apb = apbState
      ? Boolean(apbState.barEnabled)
      : Boolean(
          (apbStyleEl && apbStyleEl.textContent && apbStyleEl.textContent.trim()) ||
          document.querySelector('.apb-blur-host') ||
          (typeof loadedPlugins !== 'undefined' && (loadedPlugins['advanced-playbar'] || loadedPlugins.AdvancedPlayBar))
        );
    document.body.classList.toggle('apb-active', apb);

    var rnp = Boolean(
      document.body.classList.contains('refined-now-playing') ||
      document.body.classList.contains('rnp-lyric-page-open') ||
      document.getElementById('rnp-view') ||
      (typeof loadedPlugins !== 'undefined' && loadedPlugins.RefinedNowPlayingNext)
    );
    document.body.classList.toggle('md3e-rnp-present', rnp);

    var hasMdu = Boolean(
      document.getElementById('md-theme-setting-btn') ||
      document.body.classList.contains('material-you-theme') ||
      (typeof loadedPlugins !== 'undefined' && loadedPlugins['material-u-theme-ncmv3'])
    );
    return { apb: apb, rnp: rnp, hasMaterialYouConflict: hasMdu };
  }

  function resolveSeedAndMode(cfg) {
    var tracker = MD3E.CoverTracker.getState();
    var mode = cfg.themeAppearance === 'auto' ? tracker.nativeMode : cfg.themeAppearance;
    var seedRgb = null;
    var customTertiary = null;
    var coverAccents = null;

    if (cfg.colorSource === 'cover' && tracker.coverRgb) {
      seedRgb = tracker.coverRgb;
      coverAccents = tracker.coverAccents || null;
    } else if (cfg.colorSource === 'wallpaper' && lastWallpaperRgb) {
      seedRgb = lastWallpaperRgb;
    } else if (cfg.colorSource === 'custom') {
      seedRgb = MD3E.ColorEngine.hexToRgb(cfg.customSeedHex);
    } else {
      var preset = MD3E.ColorEngine.getPresetById(cfg.presetId);
      seedRgb = MD3E.ColorEngine.hexToRgb(preset.hex);
      customTertiary = MD3E.ColorEngine.hexToRgb(preset.tertiaryHex);
    }

    return { seedRgb: seedRgb, customTertiary: customTertiary, coverAccents: coverAccents, mode: mode };
  }

  function syncNativeSkinPacket(palette, cfg) {
    if (!cfg.nativeMenuTint || !cfg.playerCustomBg) return;
    try {
      var curTheme = typeof localStorage !== 'undefined' && localStorage.getItem('currentTheme');
      if (curTheme && curTheme !== 'dark' && curTheme !== 'light' && curTheme !== 'red') return;
    } catch (e) {}
    if (typeof channel === 'undefined' || !channel || typeof channel.call !== 'function') return;
    var key = palette.mode + ':' + palette.primary.join(',');
    if (key === lastMenuSyncKey) return;
    if (lastMenuSyncRgb && lastMenuSyncKey.indexOf(palette.mode + ':') === 0 && rgbDist(palette.primary, lastMenuSyncRgb) < 12) {
      return;
    }
    if (nativeSkinTimer) clearTimeout(nativeSkinTimer);
    nativeSkinTimer = setTimeout(function () {
      nativeSkinTimer = null;
      if (key === lastMenuSyncKey) return;
      lastMenuSyncKey = key;
      lastMenuSyncRgb = palette.primary.slice();
      lastNativeSkinCallAt = Date.now();
      try {
        var hsl = MD3E.ColorEngine.rgbToHsl(palette.primary);
        var packet = palette.mode === 'dark' ? 'dark' : 'common';
        channel.call('app.loadSkinPackets', function () {}, ['common', packet, {
          btn_color: {
            h: Math.round(hsl[0]),
            s: Math.round(hsl[1]),
            l: Math.round(hsl[2])
          }
        }]);
      } catch (e) {}
    }, 2000);
  }

  function applyBodyConfigFlags(cfg) {
    setExclusiveBodyClass('md3e-corner-' + cfg.cornerStyle, [
      'md3e-corner-compact', 'md3e-corner-expressive', 'md3e-corner-ultra'
    ]);
    setExclusiveBodyClass('md3e-glass-' + cfg.glassQuality, [
      'md3e-glass-ultra-fast', 'md3e-glass-balanced', 'md3e-glass-deep-frost'
    ]);
    toggleBodyClassIfNeeded('md3e-perf-boost', cfg.perfBoost);
    toggleBodyClassIfNeeded('md3e-floating-playbar', cfg.floatingPlaybar);
    toggleBodyClassIfNeeded('md3e-vinyl-glass', cfg.vinylGlass);
    toggleBodyClassIfNeeded('md3e-grain-enabled', cfg.filmGrain);
    toggleBodyClassIfNeeded('md3e-hide-logo', cfg.hideLogo);
    var isImageBg = Boolean(cfg.bgMode && cfg.bgMode !== 'aurora');
    var activeSidebarOpacity = isImageBg
      ? (cfg.sidebarCustomOpacity != null ? Number(cfg.sidebarCustomOpacity) : 24)
      : (cfg.sidebarOpacity || 0);
    toggleBodyClassIfNeeded('md3e-bg-image', isImageBg);
    toggleBodyClassIfNeeded('md3e-sidebar-glass', isImageBg && activeSidebarOpacity > 0);
    toggleBodyClassIfNeeded('md3e-sidebar-tinted', activeSidebarOpacity > 0 || (cfg.sidebarBrightness != null ? cfg.sidebarBrightness : 100) !== 100);
    toggleBodyClassIfNeeded('md3e-lyric-blur-off', cfg.lyricBlur === false);
    toggleBodyClassIfNeeded('md3e-lyric-shadow-off', cfg.lyricShadow === false);
    toggleBodyClassIfNeeded('md3e-aurora-dynamic', Boolean(cfg.auroraDynamic) && cfg.motionIntensity !== 'reduced');
    toggleBodyClassIfNeeded('md3e-player-bg-native', cfg.playerCustomBg === false);
    toggleBodyClassIfNeeded('md3e-audio-reactive', Boolean(cfg.bgAudioReactive) && cfg.motionIntensity !== 'reduced');
    toggleBodyClassIfNeeded('md3e-lyric-duet-on', cfg.lyricDuetAlign !== false);
    toggleBodyClassIfNeeded('md3e-lyric-bg-vocals-on', cfg.lyricBgVocals !== false);
    toggleBodyClassIfNeeded('md3e-lyric-romaji-on', Boolean(cfg.lyricRomaji));
  }

  function applyPaletteOnly(cfg, tracker) {
    var curCfg = cfg || (MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get());
    var resolved = resolveSeedAndMode(curCfg);
    var palette = MD3E.ColorEngine.generatePalette(resolved.seedRgb, curCfg.colorScheme, resolved.mode, resolved.customTertiary, resolved.coverAccents);
    lastAppliedPalette = palette;
    MD3E.ColorEngine.applyPalette(palette, curCfg);
    MD3E.BgManager.syncAuroraPalette(palette);
    MD3E.StudioUI.updatePreviewBox();
    syncNativeSkinPacket(palette, curCfg);
    if (curCfg.colorSource === 'cover' && tracker && tracker.coverRgb) {
      lastAppliedCoverRgb = tracker.coverRgb.slice();
    }
    return palette;
  }

  function applyAllThemeState() {
    var cfg = MD3E.Config.get();
    var tracker = MD3E.CoverTracker.getState();

    applyBodyConfigFlags(cfg);
    var palette = applyPaletteOnly(cfg, tracker);
    MD3E.BgManager.syncFromConfig(cfg, tracker.highResCover);
    MD3E.BgManager.syncPlayerStageBackground(tracker.highResCover, cfg, tracker.coverImgEl);
    if (typeof MD3E.BgManager.syncAudioReactive === 'function') {
      MD3E.BgManager.syncAudioReactive(cfg);
    }
    MD3E.MotionEngine.syncBodyClasses(cfg);
    MD3E.MotionEngine.syncAppleMusicPlayer(tracker.highResCover);
    return palette;
  }

  function onTrackCoverChanged(payload) {
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var tracker = MD3E.CoverTracker.getState();
    var coverUrl = (payload && payload.highResUrl) || tracker.highResCover;
    var thumbImg = (payload && payload.imgEl) || tracker.coverImgEl;

    if (!(payload && payload.paletteOnly)) {
      MD3E.BgManager.syncPlayerStageBackground(coverUrl, cfg, thumbImg);
      MD3E.MotionEngine.syncAppleMusicPlayer(coverUrl);
      if (cfg.bgMode === 'cover') {
        MD3E.BgManager.syncFromConfig(cfg, coverUrl);
      }
    }

    var nextRgb = payload && payload.dominantRgb;
    if (cfg.colorSource === 'cover' && nextRgb && rgbDist(nextRgb, lastAppliedCoverRgb) > 8) {
      if (coverPaletteTimer !== null) clearTimeout(coverPaletteTimer);
      coverPaletteTimer = setTimeout(function () {
        coverPaletteTimer = null;
        var latestCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        if (latestCfg.colorSource !== 'cover') return;
        applyPaletteOnly(latestCfg, MD3E.CoverTracker.getState());
      }, 360);
    }
  }

  function scheduleApplyThemeState() {
    if (typeof requestAnimationFrame === 'function') {
      if (applyRafId !== null) return;
      applyRafId = requestAnimationFrame(function () {
        applyRafId = null;
        applyAllThemeState();
      });
    } else {
      if (applyFallbackTimer !== null) return;
      applyFallbackTimer = setTimeout(function () {
        applyFallbackTimer = null;
        applyAllThemeState();
      }, 0);
    }
  }

  function init() {
    injectCoreCss();
    MD3E.BgManager.ensureStage();

    var initCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    applyBodyConfigFlags(initCfg);
    MD3E.BgManager.applyVisualFilters(initCfg);

    MD3E.CoverTracker.start({
      onCoverChange: onTrackCoverChanged,
      onPlayStateChange: function (isPlaying) {
        if (!document.body.classList.contains('md3e-has-minibar') &&
            MD3E.MotionEngine && typeof MD3E.MotionEngine.syncPlaybarAndFab === 'function') {
          MD3E.MotionEngine.syncPlaybarAndFab();
        }
        if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onPlayingStateChange === 'function') {
          MD3E.LyricEngine.onPlayingStateChange(Boolean(isPlaying));
        }
        if (MD3E.BgManager && typeof MD3E.BgManager.onPlayStateChange === 'function') {
          MD3E.BgManager.onPlayStateChange(Boolean(isPlaying));
        }
      },
      onNativeModeChange: function () {
        var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        if (cfg.themeAppearance === 'auto') {
          applyPaletteOnly(cfg, MD3E.CoverTracker.getState());
        }
      },
      onNativeStyleChange: function () {
        if (Date.now() - lastNativeSkinCallAt < 1500) return;
        scheduleApplyThemeState();
      }
    });

    MD3E.BgManager.setOnWallpaperColor(function (rgb) {
      lastWallpaperRgb = rgb;
      var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
      if (cfg.colorSource === 'wallpaper') {
        applyPaletteOnly(cfg, MD3E.CoverTracker.getState());
      }
    });

    applyPaletteOnly(initCfg, MD3E.CoverTracker.getState());

    var KEY_GROUP_AURORA = { auroraDynamic: 1, auroraSpeed: 1, auroraFps: 1, auroraBrightness: 1, auroraContrast: 1, playerCustomBg: 1, playerBgMode: 1, playerBgBrightness: 1, playerBgContrast: 1, playerBgScrim: 1, bgAudioReactive: 1, bgAudioIntensity: 1 };
    var KEY_GROUP_STAGE_LYRIC = { lyricAmllTtml: 1, lyricDuetAlign: 1, lyricBgVocals: 1, lyricRomaji: 1 };
    var KEY_GROUP_MOTION = { enableRipple: 1, enableGlare: 1, enableSlidingPill: 1, enableFlowProgress: 1, enableShapeMorph: 1 };
    var KEY_GROUP_FLAGS = { lyricBlur: 1, lyricShadow: 1, filmGrain: 1, hideLogo: 1, floatingPlaybar: 1 };
    var KEY_GROUP_WP = { bgBlur: 1, bgScrimOpacity: 1, bgScrimStyle: 1, bgBrightness: 1, bgSaturate: 1, bgFit: 1, bgPosition: 1, bgKenBurns: 1, bgParallax: 1 };
    var KEY_GROUP_GLASS = { glassBlur: 1, glassOpacity: 1, glassRim: 1, glassTint: 1, glassQuality: 1, cornerStyle: 1, sidebarOpacity: 1, sidebarBrightness: 1, sidebarCustomOpacity: 1, perfBoost: 1 };

    function keysSubsetOf(keys, allowMap) {
      if (!Array.isArray(keys) || !keys.length) return false;
      for (var i = 0; i < keys.length; i++) {
        if (!allowMap[keys[i]]) return false;
      }
      return true;
    }

    MD3E.Config.subscribe(function (cfg, changedKeys) {
      var remaining = Array.isArray(changedKeys) ? changedKeys.slice() : [];
      var langIdx = remaining.indexOf('language');
      if (langIdx !== -1) {
        if (MD3E.StudioUI && typeof MD3E.StudioUI.refreshLocale === 'function') MD3E.StudioUI.refreshLocale();
        if (MD3E.LyricEngine && typeof MD3E.LyricEngine.refreshLocale === 'function') MD3E.LyricEngine.refreshLocale();
        if (MD3E.MotionEngine && typeof MD3E.MotionEngine.refreshLocale === 'function') MD3E.MotionEngine.refreshLocale();
        remaining.splice(langIdx, 1);
        if (!remaining.length) return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_AURORA)) {
        applyBodyConfigFlags(cfg);
        MD3E.BgManager.applyVisualFilters(cfg);
        if (remaining.indexOf('playerCustomBg') !== -1 || remaining.indexOf('playerBgMode') !== -1) {
          var trCur = MD3E.CoverTracker.getState();
          MD3E.BgManager.syncPlayerStageBackground(trCur.highResCover, cfg, trCur.coverImgEl);
        }
        if (remaining.indexOf('bgAudioReactive') !== -1 && typeof MD3E.BgManager.syncAudioReactive === 'function') {
          MD3E.BgManager.syncAudioReactive(cfg);
        }
        MD3E.BgManager.syncAuroraAnimationState();
        MD3E.StudioUI.updatePreviewBox();
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_STAGE_LYRIC)) {
        applyBodyConfigFlags(cfg);
        if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onStageOptionsChange === 'function') {
          MD3E.LyricEngine.onStageOptionsChange(cfg);
        }
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_MOTION)) {
        MD3E.MotionEngine.syncBodyClasses(cfg);
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_FLAGS)) {
        applyBodyConfigFlags(cfg);
        if (remaining.indexOf('floatingPlaybar') !== -1) {
          MD3E.MotionEngine.syncBodyClasses(cfg);
        }
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_WP)) {
        MD3E.BgManager.applyVisualFilters(cfg);
        MD3E.StudioUI.updatePreviewBox();
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_GLASS)) {
        applyBodyConfigFlags(cfg);
        if (lastAppliedPalette) {
          MD3E.ColorEngine.applyPalette(lastAppliedPalette, cfg);
        } else {
          applyPaletteOnly(cfg, MD3E.CoverTracker.getState());
        }
        MD3E.BgManager.applyVisualFilters(cfg);
        if (remaining.indexOf('glassQuality') !== -1 || remaining.indexOf('perfBoost') !== -1 ||
            remaining.indexOf('sidebarOpacity') !== -1 || remaining.indexOf('sidebarBrightness') !== -1 ||
            remaining.indexOf('sidebarCustomOpacity') !== -1) {
          MD3E.StudioUI.updatePreviewBox();
        }
        return;
      }

      if (remaining.indexOf('appleMusicPlayer') !== -1 || remaining.indexOf('vinylGlass') !== -1) {
        applyBodyConfigFlags(cfg);
        MD3E.MotionEngine.syncBodyClasses(cfg);
        MD3E.MotionEngine.syncAppleMusicPlayer(MD3E.CoverTracker.getState().highResCover);
        if (remaining.indexOf('vinylGlass') !== -1) {
          if (typeof MD3E.MotionEngine.syncPlaybarAndFab === 'function') MD3E.MotionEngine.syncPlaybarAndFab();
          if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylGlassChange === 'function') {
            MD3E.LyricEngine.onVinylGlassChange(cfg.vinylGlass);
          }
        }
      }

      scheduleApplyThemeState();
    });

    MD3E.MotionEngine.start();
    if (MD3E.LyricEngine) MD3E.LyricEngine.start();

    scheduleIdle(function () {
      MD3E.BgManager.initParallax();
      var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
      var tracker = MD3E.CoverTracker.getState();
      MD3E.BgManager.syncFromConfig(curCfg, tracker.highResCover);
      if (MD3E.ContextMenu) MD3E.ContextMenu.start();
      var flags = detectEcosystemFlags();
      MD3E.StudioUI.start(flags);
      var lateEcoTimer = setTimeout(detectEcosystemFlags, 1500);
      if (lateEcoTimer && typeof lateEcoTimer.unref === 'function') lateEcoTimer.unref();
    }, 180);

    function syncVisibilityState() {
      var isHidden = Boolean(document.hidden);
      toggleBodyClassIfNeeded('md3e-page-hidden', isHidden);
      if (!isHidden && MD3E.MotionEngine && typeof MD3E.MotionEngine.detectVinylOpen === 'function') {
        MD3E.MotionEngine.detectVinylOpen();
      }
      if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVisibilityChange === 'function') {
        MD3E.LyricEngine.onVisibilityChange(isHidden);
      }
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
    syncVisibilityState();
    document.addEventListener('visibilitychange', syncVisibilityState);

    function syncWindowFocusState() {
      var isUnfocused = typeof document.hasFocus === 'function' ? !document.hasFocus() : false;
      toggleBodyClassIfNeeded('md3e-window-unfocused', isUnfocused);
    }
    syncWindowFocusState();
    window.addEventListener('blur', function () {
      toggleBodyClassIfNeeded('md3e-window-unfocused', true);
      if (MD3E.BgManager && typeof MD3E.BgManager.onWindowFocusChange === 'function') {
        MD3E.BgManager.onWindowFocusChange(false);
      }
    }, { passive: true });
    window.addEventListener('focus', function () {
      toggleBodyClassIfNeeded('md3e-window-unfocused', false);
      if (MD3E.BgManager && typeof MD3E.BgManager.onWindowFocusChange === 'function') {
        MD3E.BgManager.onWindowFocusChange(true);
      }
      if (!document.hidden) {
        if (MD3E.MotionEngine && typeof MD3E.MotionEngine.detectVinylOpen === 'function') {
          MD3E.MotionEngine.detectVinylOpen();
        }
        if (MD3E.LyricEngine) {
          if (typeof MD3E.LyricEngine.onWindowFocus === 'function') {
            MD3E.LyricEngine.onWindowFocus();
          } else if (typeof MD3E.LyricEngine.onVisibilityChange === 'function') {
            MD3E.LyricEngine.onVisibilityChange(false);
          }
        }
      }
    }, { passive: true });

    setInterval(function () {
      if (document.hidden) return;
      var nextFlags = detectEcosystemFlags();
      MD3E.StudioUI.setConflictDetected(nextFlags.hasMaterialYouConflict);
    }, 24000);

    try {
      if (typeof plugin !== 'undefined' && plugin && typeof plugin.onConfig === 'function') {
        plugin.onConfig(function () {
          return MD3E.StudioUI.createQuickConfigView();
        });
      }
    } catch (e) {}

    window.__MD3E_GLASS__ = {
      version: __MD3E_VERSION__,
      Config: MD3E.Config,
      I18n: MD3E.I18n,
      ColorEngine: MD3E.ColorEngine,
      BgManager: MD3E.BgManager,
      CoverTracker: MD3E.CoverTracker,
      MotionEngine: MD3E.MotionEngine,
      LyricEngine: MD3E.LyricEngine,
      ContextMenu: MD3E.ContextMenu,
      StudioUI: MD3E.StudioUI,
      refresh: applyAllThemeState
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
