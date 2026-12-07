/* ==========================================================================
   Motion Engine — Scoped Observers, Spring Ripple, Sliding Pill, Wavy Track
   ========================================================================== */

MD3E.MotionEngine = (function () {
  var started = false;
  var navIndicator = null;
  var lastPillEl = null;
  var lastPillKey = '';
  var scanTimer = null;
  var footerScanTimer = null;
  var sidebarPillTimer = null;
  var glareTargets = [];
  var glarePerf = typeof performance !== 'undefined' && performance.now ? function () { return performance.now(); } : function () { return Date.now(); };
  var vinylSettleTimer = null;
  var vinylClosingUntil = 0;
  var vinylTransitionTimer = null;
  var vinylDetectTimer = null;
  var vinylToggleTimer1 = null;
  var vinylToggleTimer2 = null;
  var observedSidebar = null;
  var sidebarObserver = null;
  var sidebarResizeObserver = null;
  var observedFooter = null;
  var footerObserver = null;
  var htmlMinibarObserver = null;
  var lastHasMinibar = false;
  var playbarRevealPending = false;
  var playbarRevealTimer = null;
  var playbarEnterEndTimer = null;
  var playbarRevealSeq = 0;
  var observedVinyl = null;
  var vinylObserver = null;
  var bodyClassObserver = null;
  var lastBodyVinylMode = false;
  var cachedReduxStore = null;
  var lastStoreProbeAt = 0;
  var storeSubscribed = false;
  var portalObserver = null;
  var observedPortal = null;
  var lastModeGuardAt = 0;
  var lastPlaybarToggleAt = 0;
  var isSyntheticPlaybarClick = false;
  var playbarPointerDown = null;
  var playbarMoved = false;
  var lastAmCoverUrl = '';
  var MAX_TRACK_IMG_CACHE = 24;
  var trackImgCache = typeof Map !== 'undefined' ? new Map() : null;

  var RIPPLE_TARGETS = [
    '.cmd-button',
    '[class*="LeftScrollContainer_"] [class*="ItemContainer_"]:not([class*="NavItemContainer_"])',
    '[class*="LeftScrollContainer_"] [class*="PlayListItemContent_"] .background',
    '[class*="StyledCategorysEntrance_"] .item',
    '.md3e-btn',
    '.md3e-seg-btn',
    '.md3e-preset-card',
    '.md3e-tab-btn',
    '.plugin-btn:not(.plugin-btn-disabled)'
  ].join(', ');

  function generateSpringKeyframes(fromVal, toVal, opts) {
    var stiffness = (opts && opts.stiffness) || 260;
    var damping = (opts && opts.damping) || 20;
    var mass = (opts && opts.mass) || 1;
    var steps = (opts && opts.steps) || 24;
    var dt = 1 / 60;
    var x = fromVal;
    var v = 0;
    var frames = [];

    for (var i = 0; i <= steps; i++) {
      var fSpring = -stiffness * (x - toVal);
      var fDamp = -damping * v;
      var a = (fSpring + fDamp) / mass;
      v += a * dt;
      x += v * dt;
      frames.push(x);
    }
    frames[0] = fromVal;
    frames[frames.length - 1] = toVal;
    return frames;
  }

  function peekCfg() {
    return MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
  }

  function animateSpringScale(el, fromScale, toScale, durationMs) {
    if (!el || typeof el.animate !== 'function') return;
    var cfg = peekCfg();
    if (cfg.motionIntensity === 'reduced') return;
    var values = generateSpringKeyframes(fromScale, toScale, {
      stiffness: cfg.motionIntensity === 'expressive' ? 320 : 280,
      damping: cfg.motionIntensity === 'expressive' ? 19 : 25,
      steps: 20
    });
    var keyframes = values.map(function (s) {
      return { transform: 'scale(' + s.toFixed(4) + ')' };
    });
    try {
      el.animate(keyframes, {
        duration: durationMs || 380,
        easing: 'linear',
        fill: 'none'
      });
    } catch (e) {}
  }

  function handlePointerDown(ev) {
    var cfg = peekCfg();
    if (!cfg.enableRipple || cfg.motionIntensity === 'reduced') return;
    if (ev.button !== 0) return;
    var target = ev.target && ev.target.closest ? ev.target.closest(RIPPLE_TARGETS) : null;
    if (!target) return;

    var rect = target.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;

    if (!target.__md3ePosChecked) {
      target.__md3ePosChecked = true;
      if (window.getComputedStyle(target).position === 'static') {
        target.style.position = 'relative';
      }
    }

    var host = target.querySelector(':scope > .md3e-ripple-host');
    if (!host) {
      host = document.createElement('span');
      host.className = 'md3e-ripple-host';
      target.appendChild(host);
    }

    var size = Math.max(rect.width, rect.height) * 2.1;
    var cx = ev.clientX - rect.left;
    var cy = ev.clientY - rect.top;

    var ripple = document.createElement('span');
    ripple.className = 'md3e-ripple';
    ripple.style.width = size + 'px';
    ripple.style.height = size + 'px';
    ripple.style.left = (cx - size / 2) + 'px';
    ripple.style.top = (cy - size / 2) + 'px';
    host.appendChild(ripple);

    if (typeof ripple.animate === 'function') {
      var anim = ripple.animate([
        { transform: 'scale(0.08)', opacity: 0.65 },
        { transform: 'scale(1)', opacity: 0 }
      ], {
        duration: 480,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
        fill: 'forwards'
      });
      anim.onfinish = function () {
        if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
      };
    } else {
      setTimeout(function () {
        if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
      }, 500);
    }
  }

  function bindGlareTarget(el) {
    if (!el) return;
    if (!el.classList.contains('md3e-glare-target')) {
      el.classList.add('md3e-glare-target');
    }
    if (el.__md3eGlareBound) return;
    el.__md3eGlareBound = true;
    glareTargets.push(el);
    var glareRafId = null;
    var pendingX = 0;
    var pendingY = 0;
    var lastMoveAt = 0;
    var lastMx = -9999;
    var lastMy = -9999;

    el.addEventListener('pointerenter', function () {
      el.__md3eGlareRect = el.getBoundingClientRect();
    }, { passive: true });

    el.addEventListener('pointermove', function (ev) {
      if (document.hidden) return;
      var cfg = peekCfg();
      if (!cfg.enableGlare || cfg.motionIntensity !== 'expressive') return;
      pendingX = ev.clientX;
      pendingY = ev.clientY;
      if (glareRafId !== null) return;
      glareRafId = requestAnimationFrame(function () {
        glareRafId = null;
        var now = glarePerf();
        if (now - lastMoveAt < 32) return;
        lastMoveAt = now;
        var rect = el.__md3eGlareRect || el.getBoundingClientRect();
        el.__md3eGlareRect = rect;
        var mx = Math.round(pendingX - rect.left);
        var my = Math.round(pendingY - rect.top);
        if (Math.abs(mx - lastMx) < 2 && Math.abs(my - lastMy) < 2) return;
        lastMx = mx;
        lastMy = my;
        el.style.setProperty('--md3e-mx', mx + 'px');
        el.style.setProperty('--md3e-my', my + 'px');
      });
    }, { passive: true });
  }

  function invalidateGlareRects() {
    for (var i = 0; i < glareTargets.length; i++) {
      glareTargets[i].__md3eGlareRect = null;
    }
  }

  function initCursorGlare() {
    var footer = document.querySelector('footer');
    if (footer) bindGlareTarget(footer);
    var studio = document.getElementById('md3e-studio-panel');
    if (studio) bindGlareTarget(studio);
  }

  function updateSidebarSlidingPill() {
    var cfg = peekCfg();
    var scroller = document.querySelector('[class*="LeftScrollContainer_"]');
    if (!scroller) return;

    if (!cfg.enableSlidingPill || cfg.motionIntensity === 'reduced') {
      document.body.classList.remove('md3e-sliding-pill-ready');
      lastPillEl = null;
      lastPillKey = '';
      if (navIndicator) navIndicator.style.opacity = '0';
      return;
    }

    var selected = scroller.querySelector('[class*="ItemContainer_"].selected:not([class*="NavItemContainer_"])');
    if (!selected) {
      lastPillEl = null;
      lastPillKey = '';
      if (navIndicator) navIndicator.style.opacity = '0';
      return;
    }

    if (!scroller.__md3ePosChecked) {
      scroller.__md3ePosChecked = true;
      if (window.getComputedStyle(scroller).position === 'static') {
        scroller.style.position = 'relative';
      }
    }

    if (!navIndicator || navIndicator.parentElement !== scroller) {
      navIndicator = document.createElement('div');
      navIndicator.className = 'md3e-nav-indicator';
      scroller.insertBefore(navIndicator, scroller.firstChild);
      lastPillEl = null;
      lastPillKey = '';
    }

    var cRect = scroller.getBoundingClientRect();
    var sRect = selected.getBoundingClientRect();
    if (sRect.width === 0 || sRect.height === 0) return;

    var top = sRect.top - cRect.top + scroller.scrollTop;
    var left = sRect.left - cRect.left + scroller.scrollLeft;
    var pillKey = left.toFixed(1) + '|' + top.toFixed(1) + '|' + sRect.width.toFixed(1) + '|' + sRect.height.toFixed(1);

    if (selected !== lastPillEl || pillKey !== lastPillKey || navIndicator.style.opacity !== '1') {
      lastPillEl = selected;
      lastPillKey = pillKey;
      navIndicator.style.width = sRect.width + 'px';
      navIndicator.style.height = sRect.height + 'px';
      navIndicator.style.transform = 'translate3d(' + left.toFixed(1) + 'px, ' + top.toFixed(1) + 'px, 0)';
      navIndicator.style.opacity = '1';
    }
    document.body.classList.add('md3e-sliding-pill-ready');
  }

  function ensureFlowProgress() {
    var tracks = document.querySelectorAll(
      'footer [class*="StyledSliderContainer_"] .track, ' +
      'footer .slider-default .track, ' +
      '#page_pc_mini_bar .track'
    );
    for (var i = 0; i < tracks.length; i++) {
      var track = tracks[i];
      if (!track.querySelector('.md3e-flow-beam')) {
        var beam = document.createElement('div');
        beam.className = 'md3e-flow-beam';
        track.appendChild(beam);
      }
    }
  }

  var STRICT_PLAY_BTN_SELECTOR =
    '#btn_pc_minibar_play, [data-testid="tid_playbar_play_btn"], #demo-play-toggle, #demo-vinyl-play-toggle, [data-testid="tid_play_btn"], [data-testid="tid_pause_btn"]';

  function tagPlayButtonInRoot(rootEl) {
    if (!rootEl) return;
    var playBtn = rootEl.querySelector(STRICT_PLAY_BTN_SELECTOR);
    var existing = rootEl.querySelectorAll('.md3e-play-fab');
    for (var i = 0; i < existing.length; i++) {
      if (existing[i] !== playBtn) {
        existing[i].classList.remove('md3e-play-fab');
      }
    }
    if (playBtn) {
      var hostBtn = playBtn.closest('button') || playBtn;
      if (!hostBtn.classList.contains('md3e-play-fab')) {
        hostBtn.classList.add('md3e-play-fab');
        hostBtn.addEventListener('click', function () {
          animateSpringScale(hostBtn, 0.88, 1, 340);
        });
      }
    }
  }

  function ensureStoreSubscription(store) {
    if (storeSubscribed || !store || typeof store.subscribe !== 'function') return;
    storeSubscribed = true;
    var lastPageState = null;
    var lastDisplayMode = null;
    var lastResourceId = null;
    var lastCurPlaying = null;
    var lastPlayingState = null;
    var lastTrackId = '';
    var lastYrcRaw = null;
    var lastLyricCount = -1;
    var lastLyricOffset = null;
    try {
      var initState = store.getState();
      if (initState && initState['page:vinylPage']) lastPageState = initState['page:vinylPage'].pageState;
      if (initState && initState['page:vinylEffect']) {
        lastDisplayMode = initState['page:vinylEffect'].displayMode;
        lastResourceId = initState['page:vinylEffect'].currentResourceId;
      }
      if (initState && initState.playing) {
        lastCurPlaying = initState.playing.curPlaying || null;
        lastPlayingState = initState.playing.playingState;
        lastTrackId = (initState.playing.curTrack && initState.playing.curTrack.id) || initState.playing.resourceTrackId || '';
      }
      if (initState && initState['async:lyric']) {
        var alInit = initState['async:lyric'];
        lastYrcRaw = alInit.yrcInfo ? alInit.yrcInfo.yrc : null;
        lastLyricCount = alInit.lyricLines ? alInit.lyricLines.length : 0;
        lastLyricOffset = alInit.offset;
      }
    } catch (e) {}

    store.subscribe(function () {
      try {
        var st = store.getState();
        var vp = st && st['page:vinylPage'];
        var ve = st && st['page:vinylEffect'];
        var pl = st && st.playing;
        var al = st && st['async:lyric'];
        var ps = vp ? vp.pageState : null;
        var dm = ve ? ve.displayMode : null;
        var rid = ve ? ve.currentResourceId : null;
        if (ps !== lastPageState) {
          var wasOpenBefore = document.body.classList.contains('md3e-vinyl-open');
          lastPageState = ps;
          if (ps === 'opening' || ps === 'closing') {
            beginVinylTransition(420);
          } else if (ps === 'opened' || ps === 'closed') {
            endVinylTransition();
          }
          if (ps === 'opened') {
            scheduleVinylSettled(1200);
          } else if (ps === 'closing') {
            clearVinylSettled(true);
          } else {
            if (ps === 'opening') {
              vinylClosingUntil = 0;
              if (MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
                MD3E.LyricEngine.prepareForVinylOpen();
              }
            }
            clearVinylSettled();
          }
          detectVinylOpen();
          if ((ps === 'opening' || ps === 'opened') && wasOpenBefore &&
              MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylOpening === 'function') {
            MD3E.LyricEngine.onVinylOpening();
          }
          if (ps === 'opened' || ps === 'closed') {
            scheduleScan();
          }
        }
        if ((dm !== lastDisplayMode || rid !== lastResourceId) && (ps === 'opened' || ps === 'opening')) {
          lastDisplayMode = dm;
          lastResourceId = rid;
          enforceAppleMusicPlayerMode();
        } else {
          lastDisplayMode = dm;
          lastResourceId = rid;
        }
        if (pl) {
          if (pl.curPlaying && !lastCurPlaying && !lastHasMinibar) {
            lastCurPlaying = pl.curPlaying;
            if (typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(syncPlaybarAndFab);
            } else {
              syncPlaybarAndFab();
            }
          } else {
            lastCurPlaying = pl.curPlaying || null;
          }
          var nextTrackId = (pl.curTrack && pl.curTrack.id) || pl.resourceTrackId || '';
          if (nextTrackId) {
            var nextTrackStr = String(nextTrackId);
            if (lastTrackId && nextTrackStr !== String(lastTrackId)) {
              lastTrackId = nextTrackStr;
              if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onTrackChange === 'function') {
                MD3E.LyricEngine.onTrackChange(nextTrackStr);
              }
            } else if (!lastTrackId) {
              lastTrackId = nextTrackStr;
            }
          }
          if (pl.playingState !== lastPlayingState) {
            lastPlayingState = pl.playingState;
            if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onPlayingStateChange === 'function') {
              MD3E.LyricEngine.onPlayingStateChange(pl.playingState);
            }
          }
        }
        if (al) {
          var nextYrcRaw = al.yrcInfo ? al.yrcInfo.yrc : null;
          var nextLyricCount = al.lyricLines ? al.lyricLines.length : 0;
          var nextLyricOffset = al.offset;
          if (nextYrcRaw !== lastYrcRaw || nextLyricCount !== lastLyricCount || nextLyricOffset !== lastLyricOffset) {
            lastYrcRaw = nextYrcRaw;
            lastLyricCount = nextLyricCount;
            lastLyricOffset = nextLyricOffset;
            if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onLyricDataChange === 'function') {
              MD3E.LyricEngine.onLyricDataChange();
            }
          }
        }
      } catch (e) {}
    });
  }

  function isVinylOpenNow() {
    var store = getReduxStore();
    if (store && typeof store.getState === 'function') {
      ensureStoreSubscription(store);
      try {
        var vp = store.getState()['page:vinylPage'];
        if (vp && typeof vp.pageState === 'string') {
          return vp.pageState === 'opened' || vp.pageState === 'opening';
        }
      } catch (e) {}
    }

    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (vinyl) {
      var cs = window.getComputedStyle(vinyl);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.05) {
        return false;
      }
      if (vinyl.classList.contains('is-open') || document.body.classList.contains('is-vinyl-open')) {
        return true;
      }
      if (vinyl.style && vinyl.style.transform && vinyl.style.transform.indexOf('100%') !== -1) {
        return false;
      }
      var rect = vinyl.getBoundingClientRect();
      return rect.height > 120 && rect.top < (window.innerHeight * 0.5) && rect.bottom > 100;
    }
    return document.body.classList.contains('vinyl-mode');
  }

  function enforceAppleMusicPlayerMode() {
    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
    if (!cfg.vinylGlass || !cfg.appleMusicPlayer || isRnp) return;

    var now = Date.now();
    if (now - lastModeGuardAt < 350) return;

    var store = getReduxStore();
    if (!store || typeof store.getState !== 'function' || typeof store.dispatch !== 'function') return;
    try {
      var ve = store.getState()['page:vinylEffect'];
      if (!ve) return;
      if (ve.displayMode && ve.displayMode !== 'classic') {
        lastModeGuardAt = now;
        store.dispatch({
          type: 'page:vinylEffect/updateDisplayMode',
          payload: { newDisplayMode: 'classic' }
        });
      } else if (ve.currentResourceId && ve.currentResourceId !== 'default') {
        lastModeGuardAt = now;
        store.dispatch({
          type: 'page:vinylEffect/startEffect',
          payload: { displayMode: 'classic', resourceId: 'default', fallbackToDefaultIfNoPrivilege: true }
        });
      }
    } catch (e) {}
  }

  function getStageLocaleText(key, fallback) {
    if (MD3E.I18n && typeof MD3E.I18n.t === 'function') {
      var val = MD3E.I18n.t(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function renderStageOptionsBanner(banner, cfg) {
    var curLocale = (cfg && cfg.language) || 'zh-TW';
    if (banner.getAttribute('data-md3e-panel') !== 'stage-options' || banner.getAttribute('data-locale') !== curLocale) {
      banner.setAttribute('data-md3e-panel', 'stage-options');
      banner.setAttribute('data-locale', curLocale);
      banner.innerHTML =
        '<div class="md3e-stage-opt-header">' +
          '<span class="md3e-stage-opt-title">' + getStageLocaleText('stagePanel.title', 'MD3E 播放舞台選項') + '</span>' +
          '<span class="md3e-stage-opt-badge" data-role="source-badge"></span>' +
        '</div>' +
        '<div class="md3e-stage-opt-sub">' + getStageLocaleText('stagePanel.subtitle', '') + '</div>' +
        '<div class="md3e-stage-opt-list">' +
          '<div class="md3e-stage-opt-group">' +
            '<label class="md3e-stage-opt-row">' +
              '<span class="md3e-stage-opt-text">' +
                '<span class="md3e-stage-opt-label-line">' +
                  '<span class="md3e-stage-opt-label">' + getStageLocaleText('stagePanel.audioReactive', '背景跟隨音訊律動') + '</span>' +
                  '<span class="md3e-stage-opt-pill" data-role="audio-mode-badge"></span>' +
                '</span>' +
                '<span class="md3e-stage-opt-desc">' + getStageLocaleText('stagePanel.audioReactiveDesc', '') + '</span>' +
              '</span>' +
              '<span class="md3e-stage-opt-switch"><input type="checkbox" data-cfg-toggle="bgAudioReactive"><span class="md3e-stage-opt-slider-track"></span></span>' +
            '</label>' +
            '<div class="md3e-stage-opt-subrow" data-role="audio-intensity-row">' +
              '<span class="md3e-stage-opt-sublabel">' + getStageLocaleText('stagePanel.audioIntensity', '律動強度') + '</span>' +
              '<input type="range" class="md3e-stage-opt-range" min="20" max="160" step="5" data-cfg-range="bgAudioIntensity">' +
              '<span class="md3e-stage-opt-val" data-role="intensity-val">100%</span>' +
            '</div>' +
          '</div>' +
          '<label class="md3e-stage-opt-row">' +
            '<span class="md3e-stage-opt-text">' +
              '<span class="md3e-stage-opt-label">' + getStageLocaleText('stagePanel.amllTtml', 'AMLL TTML 歌詞源') + '</span>' +
              '<span class="md3e-stage-opt-desc">' + getStageLocaleText('stagePanel.amllTtmlDesc', '') + '</span>' +
            '</span>' +
            '<span class="md3e-stage-opt-switch"><input type="checkbox" data-cfg-toggle="lyricAmllTtml"><span class="md3e-stage-opt-slider-track"></span></span>' +
          '</label>' +
          '<label class="md3e-stage-opt-row">' +
            '<span class="md3e-stage-opt-text">' +
              '<span class="md3e-stage-opt-label">' + getStageLocaleText('stagePanel.duetAlign', '對唱左右雙聲道對齊') + '</span>' +
              '<span class="md3e-stage-opt-desc">' + getStageLocaleText('stagePanel.duetAlignDesc', '') + '</span>' +
            '</span>' +
            '<span class="md3e-stage-opt-switch"><input type="checkbox" data-cfg-toggle="lyricDuetAlign"><span class="md3e-stage-opt-slider-track"></span></span>' +
          '</label>' +
          '<label class="md3e-stage-opt-row">' +
            '<span class="md3e-stage-opt-text">' +
              '<span class="md3e-stage-opt-label">' + getStageLocaleText('stagePanel.bgVocals', '背景人聲小字（和聲）') + '</span>' +
              '<span class="md3e-stage-opt-desc">' + getStageLocaleText('stagePanel.bgVocalsDesc', '') + '</span>' +
            '</span>' +
            '<span class="md3e-stage-opt-switch"><input type="checkbox" data-cfg-toggle="lyricBgVocals"><span class="md3e-stage-opt-slider-track"></span></span>' +
          '</label>' +
          '<label class="md3e-stage-opt-row">' +
            '<span class="md3e-stage-opt-text">' +
              '<span class="md3e-stage-opt-label">' + getStageLocaleText('stagePanel.romaji', '顯示羅馬音音譯') + '</span>' +
              '<span class="md3e-stage-opt-desc">' + getStageLocaleText('stagePanel.romajiDesc', '') + '</span>' +
            '</span>' +
            '<span class="md3e-stage-opt-switch"><input type="checkbox" data-cfg-toggle="lyricRomaji"><span class="md3e-stage-opt-slider-track"></span></span>' +
          '</label>' +
        '</div>' +
        '<div class="md3e-stage-opt-hint" data-role="ttml-hint"></div>' +
        '<button type="button" class="md3e-stage-opt-footer-btn" data-action="disable-stage">' +
          getStageLocaleText('stagePanel.disableStageBtn', '關閉大封面版面以使用原版樣式') +
        '</button>';

      if (!banner.__md3eBound) {
        banner.__md3eBound = true;
        banner.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var btn = ev.target && ev.target.closest ? ev.target.closest('[data-action="disable-stage"]') : null;
          if (btn && MD3E.Config && typeof MD3E.Config.set === 'function') {
            ev.preventDefault();
            MD3E.Config.set({ appleMusicPlayer: false });
          }
        });
        banner.addEventListener('change', function (ev) {
          var target = ev.target;
          if (!target || !MD3E.Config || typeof MD3E.Config.set !== 'function') return;
          var toggleKey = target.getAttribute('data-cfg-toggle');
          if (toggleKey) {
            var patch = {};
            patch[toggleKey] = Boolean(target.checked);
            MD3E.Config.set(patch);
            return;
          }
          var rangeKey = target.getAttribute('data-cfg-range');
          if (rangeKey) {
            var rPatch = {};
            rPatch[rangeKey] = Number(target.value);
            MD3E.Config.set(rPatch);
          }
        });
        banner.addEventListener('input', function (ev) {
          var target = ev.target;
          if (!target || target.getAttribute('data-cfg-range') !== 'bgAudioIntensity') return;
          var valEl = banner.querySelector('[data-role="intensity-val"]');
          if (valEl) valEl.textContent = Math.round(Number(target.value) || 100) + '%';
          if (MD3E.Config && typeof MD3E.Config.set === 'function') {
            MD3E.Config.set({ bgAudioIntensity: Number(target.value) });
          }
        });
      }
    }

    var toggles = banner.querySelectorAll('input[data-cfg-toggle]');
    for (var ti = 0; ti < toggles.length; ti++) {
      var tk = toggles[ti].getAttribute('data-cfg-toggle');
      var checked = (tk === 'lyricDuetAlign' || tk === 'lyricBgVocals')
        ? (cfg[tk] !== false)
        : Boolean(cfg[tk]);
      if (toggles[ti].checked !== checked) toggles[ti].checked = checked;
    }

    var intensityRow = banner.querySelector('[data-role="audio-intensity-row"]');
    var rangeEl = banner.querySelector('input[data-cfg-range="bgAudioIntensity"]');
    var valEl = banner.querySelector('[data-role="intensity-val"]');
    var intensityVal = cfg.bgAudioIntensity != null ? Number(cfg.bgAudioIntensity) : 100;
    if (intensityRow) {
      intensityRow.style.display = cfg.bgAudioReactive ? 'flex' : 'none';
    }
    if (rangeEl && Number(rangeEl.value) !== intensityVal) {
      rangeEl.value = String(intensityVal);
    }
    if (valEl) {
      valEl.textContent = Math.round(intensityVal) + '%';
    }

    var audioBadge = banner.querySelector('[data-role="audio-mode-badge"]');
    if (audioBadge) {
      if (!cfg.bgAudioReactive) {
        audioBadge.style.display = 'none';
      } else {
        var audioMode = (MD3E.BgManager && typeof MD3E.BgManager.getAudioReactiveMode === 'function')
          ? MD3E.BgManager.getAudioReactiveMode()
          : 'rhythm';
        audioBadge.style.display = 'inline-flex';
        audioBadge.textContent = audioMode === 'fft'
          ? getStageLocaleText('stagePanel.audioModeFft', '即時 FFT')
          : getStageLocaleText('stagePanel.audioModeRhythm', '節奏律動');
      }
    }

    var sourceBadge = banner.querySelector('[data-role="source-badge"]');
    if (sourceBadge) {
      var srcInfo = (MD3E.LyricEngine && typeof MD3E.LyricEngine.getActiveSourceInfo === 'function')
        ? MD3E.LyricEngine.getActiveSourceInfo()
        : { source: 'yrc' };
      var badgeKey = srcInfo.source === 'ttml'
        ? 'stagePanel.sourceTtml'
        : (srcInfo.source === 'yrc' ? 'stagePanel.sourceYrc' : 'stagePanel.sourceLrc');
      sourceBadge.textContent = getStageLocaleText(badgeKey, '');
      sourceBadge.classList.toggle('is-ttml', srcInfo.source === 'ttml');
    }

    var hintEl = banner.querySelector('[data-role="ttml-hint"]');
    if (hintEl) {
      var needHint = Boolean(!cfg.lyricAmllTtml && (cfg.lyricDuetAlign !== false || cfg.lyricBgVocals !== false));
      hintEl.style.display = needHint ? 'block' : 'none';
      if (needHint) {
        hintEl.textContent = getStageLocaleText('stagePanel.needTtmlHint', '');
      }
    }
  }

  function syncModeSwitcherShieldBanner() {
    var panel = document.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]');
    if (!panel) return;
    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
    var shouldShield = Boolean(cfg.vinylGlass && cfg.appleMusicPlayer) && !isRnp;
    panel.classList.toggle('md3e-mode-shielded', shouldShield);

    var banner = panel.querySelector('.md3e-mode-shield-banner');
    if (shouldShield) {
      if (!banner) {
        banner = document.createElement('div');
        banner.className = 'md3e-mode-shield-banner';
        panel.insertBefore(banner, panel.firstChild);
      }
      renderStageOptionsBanner(banner, cfg);
    } else if (banner && banner.parentNode === panel) {
      panel.removeChild(banner);
    }
  }

  function endVinylTransition() {
    if (vinylTransitionTimer !== null) {
      clearTimeout(vinylTransitionTimer);
      vinylTransitionTimer = null;
    }
    if (document.body && document.body.classList.contains('md3e-vinyl-transitioning')) {
      document.body.classList.remove('md3e-vinyl-transitioning');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
  }

  function beginVinylTransition(durationMs) {
    if (vinylTransitionTimer !== null) {
      clearTimeout(vinylTransitionTimer);
      vinylTransitionTimer = null;
    }
    if (document.body && !document.body.classList.contains('md3e-vinyl-transitioning')) {
      document.body.classList.add('md3e-vinyl-transitioning');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
    vinylTransitionTimer = setTimeout(function () {
      vinylTransitionTimer = null;
      endVinylTransition();
    }, typeof durationMs === 'number' ? durationMs : 420);
  }

  function clearVinylSettled(markClosing) {
    if (markClosing) {
      vinylClosingUntil = Date.now() + 900;
    }
    if (vinylSettleTimer !== null) {
      clearTimeout(vinylSettleTimer);
      vinylSettleTimer = null;
    }
    if (document.body.classList.contains('md3e-vinyl-settled')) {
      document.body.classList.remove('md3e-vinyl-settled');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
  }

  function isVinylCoveringViewport() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (!vinyl) return false;
    var cs = window.getComputedStyle(vinyl);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.95) {
      return false;
    }
    var rect = vinyl.getBoundingClientRect();
    return rect.top <= 2 && rect.height >= ((window.innerHeight || 600) - 8);
  }

  function scheduleVinylSettled(delayMs) {
    if (vinylSettleTimer !== null) {
      clearTimeout(vinylSettleTimer);
      vinylSettleTimer = null;
    }
    if (!isVinylOpenNow()) {
      clearVinylSettled();
      return;
    }
    var now = Date.now();
    if (now < vinylClosingUntil) {
      var waitMs = Math.max(vinylClosingUntil - now, typeof delayMs === 'number' ? delayMs : 520);
      vinylSettleTimer = setTimeout(function () {
        vinylSettleTimer = null;
        if (Date.now() >= vinylClosingUntil && isVinylOpenNow() && isVinylCoveringViewport()) {
          document.body.classList.add('md3e-vinyl-settled');
          if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
            MD3E.BgManager.syncAuroraAnimationState();
          }
        }
      }, waitMs);
      return;
    }
    if (delayMs === 0 && isVinylCoveringViewport()) {
      document.body.classList.add('md3e-vinyl-settled');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
      return;
    }
    vinylSettleTimer = setTimeout(function () {
      vinylSettleTimer = null;
      if (Date.now() >= vinylClosingUntil && isVinylOpenNow() && isVinylCoveringViewport()) {
        document.body.classList.add('md3e-vinyl-settled');
        if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
          MD3E.BgManager.syncAuroraAnimationState();
        }
      }
    }, typeof delayMs === 'number' ? delayMs : 520);
  }

  function detectVinylOpen() {
    var wasOpen = document.body.classList.contains('md3e-vinyl-open');
    var isOpen = isVinylOpenNow();
    if (isOpen !== wasOpen) {
      document.body.classList.toggle('md3e-vinyl-open', isOpen);
      if (!isOpen) {
        clearVinylSettled();
      } else {
        scheduleVinylSettled(1200);
      }
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    } else if (!isOpen) {
      clearVinylSettled();
    }
    if (isOpen) {
      enforceAppleMusicPlayerMode();
      if (!wasOpen) {
        syncAppleMusicPlayer();
        if (MD3E.BgManager && typeof MD3E.BgManager.flushPendingPlayerBg === 'function') {
          MD3E.BgManager.flushPendingPlayerBg();
        }
      }
    }
    if (isOpen !== wasOpen && MD3E.LyricEngine) {
      if (isOpen && typeof MD3E.LyricEngine.onVinylOpening === 'function') {
        MD3E.LyricEngine.onVinylOpening();
      } else if (!isOpen && typeof MD3E.LyricEngine.onVinylClosing === 'function') {
        MD3E.LyricEngine.onVinylClosing();
      } else if (typeof MD3E.LyricEngine.scanNow === 'function') {
        MD3E.LyricEngine.scanNow();
      }
    }
    return isOpen;
  }

  function syncAppleMusicPlayer(coverUrl) {
    var trackerState = MD3E.CoverTracker ? MD3E.CoverTracker.getState() : {};
    var fallbackUrl = trackerState.coverSrc || '';
    var targetUrl = (typeof coverUrl === 'string' && coverUrl) ? coverUrl : (trackerState.highResCover || fallbackUrl);
    if (targetUrl) {
      lastAmCoverUrl = targetUrl;
    }

    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
    if (!cfg.vinylGlass || !cfg.appleMusicPlayer || isRnp) {
      var allVinylHosts = document.querySelectorAll('[class*="VinylPageContainer_"] .vinyl, #page_pc_songplay .vinyl');
      for (var vh = 0; vh < allVinylHosts.length; vh++) {
        allVinylHosts[vh].classList.remove('md3e-am-active');
      }
      var allStages = document.querySelectorAll('[class*="VinylPageContainer_"] .md3e-am-cover-stage, #page_pc_songplay .md3e-am-cover-stage');
      for (var stIdx = 0; stIdx < allStages.length; stIdx++) {
        var stEl = allStages[stIdx];
        if (stEl && stEl.parentNode) stEl.parentNode.removeChild(stEl);
      }
      return;
    }

    var isVinylVisible = document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode');
    if (!isVinylVisible) return;

    var vinylHost = document.querySelector('[class*="VinylPageContainer_"] .vinyl') ||
      document.querySelector('#page_pc_songplay .vinyl');
    if (!vinylHost) return;

    vinylHost.classList.add('md3e-am-active');
    var stage = vinylHost.querySelector('.md3e-am-cover-stage');
    if (!stage) {
      var coverTitle = (MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t('motion.coverTitle') : '點擊切換播放/暫停';
      stage = document.createElement('div');
      stage.className = 'md3e-am-cover-stage';
      stage.innerHTML =
        '<div class="md3e-am-cover-glow"></div>' +
        '<div class="md3e-am-cover-frame" title="' + coverTitle.replace(/"/g, '&quot;') + '"><img class="md3e-am-cover-img" alt=""></div>';
      stage.addEventListener('click', function (ev) {
        ev.stopPropagation();
      });
      var frame = stage.querySelector('.md3e-am-cover-frame');
      frame.addEventListener('click', function (ev) {
        ev.stopPropagation();
        ev.preventDefault();
        animateSpringScale(frame, 0.94, 1, 380);
        var fab = document.querySelector(
          'footer #btn_pc_minibar_play, footer [data-testid="tid_playbar_play_btn"], footer .md3e-play-fab'
        );
        if (fab) fab.click();
      });
      vinylHost.appendChild(stage);
    }

    var img = stage.querySelector('.md3e-am-cover-img');
    if (img && lastAmCoverUrl && img.getAttribute('data-src') !== lastAmCoverUrl) {
      var candidateUrl = lastAmCoverUrl;
      img.setAttribute('data-src', candidateUrl);

      function applyImgWithFade(url) {
        if (img.getAttribute('src') && cfg.motionIntensity !== 'reduced' && typeof requestAnimationFrame === 'function') {
          img.style.opacity = '0.72';
          img.src = url;
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              img.style.opacity = '1';
            });
          });
        } else {
          img.src = url;
        }
      }

      if (candidateUrl.indexOf('data:') === 0 || candidateUrl.indexOf('blob:') === 0) {
        applyImgWithFade(candidateUrl);
        return;
      }
      var stageUrl = candidateUrl.replace(/([?&])(param|thumbnail|resize)=800y800/gi, '$1$2=512y512');
      if (!img.getAttribute('src') && fallbackUrl && fallbackUrl !== stageUrl) {
        img.src = fallbackUrl;
      }
      var preloader = new Image();
      preloader.decoding = 'async';
      preloader.onload = function () {
        var commit = function () {
          if (img.getAttribute('data-src') === candidateUrl) {
            applyImgWithFade(stageUrl);
          }
        };
        if (typeof preloader.decode === 'function') {
          preloader.decode().then(commit, commit);
        } else {
          commit();
        }
      };
      preloader.onerror = function () {
        if (img.getAttribute('data-src') === candidateUrl && fallbackUrl && fallbackUrl !== stageUrl) {
          applyImgWithFade(fallbackUrl);
        }
      };
      preloader.src = stageUrl;
    }
  }

  function hasMinibarContent(footer) {
    if (!footer) return false;
    if (footer.querySelector('#page_pc_mini_bar, .default-bar-wrapper, [class*="DefaultBarWrapper_"], [class*="StyledSliderContainer_"], .slider-default')) {
      return true;
    }
    return Boolean(footer.childElementCount > 0 && footer.scrollHeight > 20);
  }

  function preparePlaybarImages(footer, onReady) {
    if (!footer) {
      if (typeof onReady === 'function') onReady();
      return;
    }
    var imgs = footer.querySelectorAll('#page_pc_mini_bar img');
    var pendingCount = 0;
    for (var i = 0; i < imgs.length; i++) {
      (function (img) {
        var readyNow = Boolean(img.complete && img.naturalWidth > 0);
        if (readyNow) {
          if (img.classList.contains('md3e-img-pending')) {
            img.classList.remove('md3e-img-pending');
          }
          return;
        }
        if (!img.classList.contains('md3e-img-pending')) {
          img.classList.add('md3e-img-pending');
        }
        pendingCount++;
        if (img.__md3ePendingHooked) return;
        img.__md3ePendingHooked = true;
        var done = false;
        function finish() {
          if (done) return;
          done = true;
          img.__md3ePendingHooked = false;
          if (img.classList.contains('md3e-img-pending')) {
            img.classList.remove('md3e-img-pending');
          }
          pendingCount--;
          if (pendingCount <= 0 && typeof onReady === 'function') onReady();
        }
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
      })(imgs[i]);
    }
    if (pendingCount === 0 && typeof onReady === 'function') {
      onReady();
    }
  }

  function revealPlaybarSmoothly(footer) {
    if (!footer || !hasMinibarContent(footer) || playbarRevealPending) return;
    playbarRevealPending = true;
    tagPlayButtonInRoot(footer);
    ensureFlowProgress();
    bindGlareTarget(footer);

    var seq = ++playbarRevealSeq;
    var rafReady = false;
    var imgReady = false;
    var committed = false;

    function commitReveal() {
      if (committed || seq !== playbarRevealSeq) return;
      if (!footer.isConnected || !hasMinibarContent(footer)) {
        playbarRevealPending = false;
        return;
      }
      committed = true;
      playbarRevealPending = false;
      if (playbarRevealTimer !== null) {
        clearTimeout(playbarRevealTimer);
        playbarRevealTimer = null;
      }
      tagPlayButtonInRoot(footer);
      ensureFlowProgress();
      var imgs = footer.querySelectorAll('#page_pc_mini_bar img.md3e-img-pending');
      for (var i = 0; i < imgs.length; i++) {
        if (imgs[i].complete && imgs[i].naturalWidth > 0 && imgs[i].classList.contains('md3e-img-pending')) {
          imgs[i].classList.remove('md3e-img-pending');
        }
      }
      lastHasMinibar = true;
      if (footer.classList.contains('md3e-playbar-entering')) {
        footer.classList.remove('md3e-playbar-entering');
      }
      void footer.offsetWidth;
      footer.classList.add('md3e-playbar-entering');
      document.body.classList.add('md3e-has-minibar');

      if (playbarEnterEndTimer !== null) {
        clearTimeout(playbarEnterEndTimer);
      }
      function cleanupEnter() {
        if (playbarEnterEndTimer !== null) {
          clearTimeout(playbarEnterEndTimer);
          playbarEnterEndTimer = null;
        }
        if (footer.classList.contains('md3e-playbar-entering')) {
          footer.classList.remove('md3e-playbar-entering');
        }
      }
      footer.addEventListener('animationend', cleanupEnter, { once: true });
      playbarEnterEndTimer = setTimeout(cleanupEnter, 580);
    }

    preparePlaybarImages(footer, function () {
      imgReady = true;
      if (rafReady) commitReveal();
    });

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        rafReady = true;
        if (imgReady) commitReveal();
      });
    } else {
      rafReady = true;
      if (imgReady) commitReveal();
    }

    if (playbarRevealTimer !== null) clearTimeout(playbarRevealTimer);
    playbarRevealTimer = setTimeout(commitReveal, 140);
  }

  function syncPlaybarAndFab() {
    var footer = document.querySelector('footer');
    var hasMinibar = hasMinibarContent(footer);

    if (!hasMinibar) {
      playbarRevealSeq++;
      playbarRevealPending = false;
      if (playbarRevealTimer !== null) {
        clearTimeout(playbarRevealTimer);
        playbarRevealTimer = null;
      }
      if (playbarEnterEndTimer !== null) {
        clearTimeout(playbarEnterEndTimer);
        playbarEnterEndTimer = null;
      }
      if (footer && footer.classList.contains('md3e-playbar-entering')) {
        footer.classList.remove('md3e-playbar-entering');
      }
      lastHasMinibar = false;
      document.body.classList.remove('md3e-has-minibar');
    } else if (!lastHasMinibar && !document.body.classList.contains('md3e-has-minibar')) {
      if (!playbarRevealPending) {
        revealPlaybarSmoothly(footer);
      }
    } else {
      playbarRevealPending = false;
      lastHasMinibar = true;
      document.body.classList.add('md3e-has-minibar');
      preparePlaybarImages(footer);
      if (footer) {
        bindGlareTarget(footer);
        tagPlayButtonInRoot(footer);
      }
    }

    var pageFooter = document.querySelector('[class*="VinylPageContainer_"] .page-footer');
    if (pageFooter) {
      tagPlayButtonInRoot(pageFooter);
    }

    var studio = document.getElementById('md3e-studio-panel');
    if (studio) {
      bindGlareTarget(studio);
    }
  }

  function scheduleFooterScan() {
    if (footerScanTimer !== null) return;
    footerScanTimer = setTimeout(function () {
      footerScanTimer = null;
      syncPlaybarAndFab();
      ensureFlowProgress();
    }, 80);
  }

  function scheduleSidebarPillUpdate() {
    if (sidebarPillTimer !== null) return;
    sidebarPillTimer = setTimeout(function () {
      sidebarPillTimer = null;
      updateSidebarSlidingPill();
    }, 48);
  }

  function hasModeSwitcherNode(nodes) {
    if (!nodes || !nodes.length) return false;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.matches && n.matches('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]')) {
        return true;
      }
      if (n.querySelector && n.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]')) {
        return true;
      }
    }
    return false;
  }

  function attachScopedObservers() {
    if (!observedSidebar || !observedSidebar.isConnected) {
      var scroller = document.querySelector('[class*="LeftScrollContainer_"]');
      if (scroller && scroller !== observedSidebar) {
        observedSidebar = scroller;
        if (!sidebarObserver) {
          sidebarObserver = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
              var m = mutations[i];
              var t = m.target;
              if (t && (t === navIndicator || (t.classList && t.classList.contains('md3e-nav-indicator')))) {
                continue;
              }
              if (m.type === 'childList') {
                scheduleSidebarPillUpdate();
                return;
              }
              if (t && t.classList && (t.classList.contains('selected') || t === lastPillEl)) {
                scheduleSidebarPillUpdate();
                return;
              }
            }
          });
        } else {
          sidebarObserver.disconnect();
        }
        sidebarObserver.observe(scroller, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class']
        });
        if (typeof ResizeObserver !== 'undefined') {
          if (!sidebarResizeObserver) {
            sidebarResizeObserver = new ResizeObserver(function () {
              scheduleSidebarPillUpdate();
            });
          } else {
            sidebarResizeObserver.disconnect();
          }
          sidebarResizeObserver.observe(scroller);
        }
      }
    }

    if (!observedFooter || !observedFooter.isConnected) {
      var footer = document.querySelector('footer');
      if (footer && footer !== observedFooter) {
        observedFooter = footer;
        if (!footerObserver) {
          footerObserver = new MutationObserver(function (mutations) {
            if (!lastHasMinibar || playbarRevealPending) {
              var hasNow = hasMinibarContent(footer);
              if (!lastHasMinibar && !playbarRevealPending && hasNow) {
                syncPlaybarAndFab();
              } else if (playbarRevealPending && !hasNow) {
                syncPlaybarAndFab();
              }
              return;
            }
            var structuralRemoval = false;
            var relevant = false;
            for (var i = 0; i < mutations.length; i++) {
              var m = mutations[i];
              var t = m.target;
              if (!t || t.nodeType !== 1) continue;
              if (m.type === 'childList' && m.removedNodes && m.removedNodes.length > 0 &&
                  (t === footer || t.id === 'page_pc_mini_bar')) {
                structuralRemoval = true;
              }
              if (t === footer && m.type === 'attributes') continue;
              if (t.tagName === 'IMG' && m.type === 'attributes') continue;
              if (t.closest && t.closest('.md3e-flow-beam, .slider-default, [class*="StyledSliderContainer_"], .thumb, [class*="Time_"], [class*="Duration_"], [class*="Progress_"], [class*="CurrentTime_"], [class*="TotalTime_"], .current-time, .total-time, .time')) {
                continue;
              }
              relevant = true;
            }
            if (structuralRemoval && !hasMinibarContent(footer)) {
              syncPlaybarAndFab();
              return;
            }
            if (relevant) {
              scheduleFooterScan();
            }
          });
        } else {
          footerObserver.disconnect();
        }
        footerObserver.observe(footer, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'title']
        });
      }
    }

    if (!htmlMinibarObserver && document.documentElement && typeof MutationObserver !== 'undefined') {
      htmlMinibarObserver = new MutationObserver(function () {
        var footerNow = document.querySelector('footer');
        var hasNow = hasMinibarContent(footerNow);
        if (playbarRevealPending && hasNow) return;
        if (hasNow !== lastHasMinibar) {
          syncPlaybarAndFab();
        } else {
          scheduleFooterScan();
        }
      });
      htmlMinibarObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class']
      });
    }

    if (!observedVinyl || !observedVinyl.isConnected) {
      var vinylContainer = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (vinylContainer && vinylContainer !== observedVinyl) {
        observedVinyl = vinylContainer;
        if (!vinylObserver) {
          vinylObserver = new MutationObserver(function () {
            if (vinylDetectTimer !== null) return;
            vinylDetectTimer = setTimeout(function () {
              vinylDetectTimer = null;
              detectVinylOpen();
            }, 50);
          });
        } else {
          vinylObserver.disconnect();
        }
        vinylObserver.observe(vinylContainer, {
          attributes: true,
          attributeFilter: ['style', 'class']
        });
        vinylContainer.addEventListener('transitionend', function (ev) {
          if (ev && ev.target && ev.target !== vinylContainer) return;
          if (!ev || !ev.propertyName || ev.propertyName === 'transform' || ev.propertyName === 'opacity') {
            endVinylTransition();
            detectVinylOpen();
            if (isVinylOpenNow()) {
              scheduleVinylSettled(1200);
            } else {
              clearVinylSettled();
            }
          }
        });
      }
    }

    if (!bodyClassObserver && document.body) {
      lastBodyVinylMode = document.body.classList.contains('vinyl-mode');
      bodyClassObserver = new MutationObserver(function () {
        var nowVinylMode = document.body.classList.contains('vinyl-mode');
        if (nowVinylMode !== lastBodyVinylMode) {
          lastBodyVinylMode = nowVinylMode;
          detectVinylOpen();
          scheduleScan();
        }
      });
      bodyClassObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class']
      });
    }

    if (!observedPortal || !observedPortal.isConnected) {
      var portalRoot = document.querySelector('.cmd-portal, [class*="PortalWrapper_"]');
      if (portalRoot && portalRoot !== observedPortal) {
        observedPortal = portalRoot;
        if (!portalObserver) {
          portalObserver = new MutationObserver(function (mutations) {
            if (!document.body.classList.contains('md3e-vinyl-open')) return;
            var cfg = peekCfg();
            if (!cfg.vinylGlass || !cfg.appleMusicPlayer) return;
            for (var i = 0; i < mutations.length; i++) {
              if (hasModeSwitcherNode(mutations[i].addedNodes)) {
                syncModeSwitcherShieldBanner();
                return;
              }
            }
          });
        } else {
          portalObserver.disconnect();
        }
        portalObserver.observe(portalRoot, {
          childList: true,
          subtree: true
        });
      }
    }
  }

  function extractStoreFromFiber(fiber) {
    if (!fiber || typeof fiber !== 'object') return null;
    var mp = fiber.memoizedProps;
    if (mp) {
      if (mp.store && typeof mp.store.dispatch === 'function' && typeof mp.store.getState === 'function') return mp.store;
      if (mp.value && mp.value.store && typeof mp.value.store.dispatch === 'function' && typeof mp.value.store.getState === 'function') {
        return mp.value.store;
      }
    }
    var sn = fiber.stateNode;
    if (sn && sn.store && typeof sn.store.dispatch === 'function' && typeof sn.store.getState === 'function') return sn.store;
    return null;
  }

  function getFiberFromElement(el) {
    if (!el) return null;
    var keys = Object.keys(el);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactInternalInstance$') === 0 || k.indexOf('__reactContainer$') === 0) {
        return el[k];
      }
    }
    if (el._reactRootContainer && el._reactRootContainer._internalRoot && el._reactRootContainer._internalRoot.current) {
      return el._reactRootContainer._internalRoot.current;
    }
    return null;
  }

  function getReduxStore(startEl) {
    if (cachedReduxStore) return cachedReduxStore;
    var tNow = Date.now();
    if (lastStoreProbeAt && (tNow - lastStoreProbeAt) < 400) return null;
    lastStoreProbeAt = tNow;

    var cur = getFiberFromElement(startEl);
    var hops = 0;
    while (cur && hops < 120) {
      var s = extractStoreFromFiber(cur);
      if (s) {
        cachedReduxStore = s;
        return s;
      }
      cur = cur.return;
      hops++;
    }

    var rootEl = document.getElementById('root');
    var rootFiber = getFiberFromElement(rootEl);
    if (rootFiber) {
      var queue = [rootFiber];
      var visited = 0;
      while (queue.length > 0 && visited < 250) {
        var node = queue.shift();
        visited++;
        var found = extractStoreFromFiber(node);
        if (found) {
          cachedReduxStore = found;
          return found;
        }
        if (node.child) queue.push(node.child);
        if (node.sibling) queue.push(node.sibling);
      }
    }
    return null;
  }

  function findReduxDispatch(startEl) {
    var store = getReduxStore(startEl);
    return store && typeof store.dispatch === 'function' ? store.dispatch : null;
  }

  function initLyricClickToSeek() {
    document.addEventListener('click', function (ev) {
      if (ev.button !== 0) return;
      var cfg = peekCfg();
      if (!cfg.vinylGlass) return;
      if (!ev.target || !ev.target.closest) return;
      if (ev.target.closest('.action-link, a, button')) return;
      if (window.getSelection && String(window.getSelection()).trim().length > 0) return;

      var lineEl = ev.target.closest(
        '[class*="LyricDisplayInnerContainer_"] .lyric li.line[data-time], ' +
        '[class*="LyricDefaultPageContainer_"] .lyric li.line[data-time], ' +
        '.lyric-line[data-time]'
      );
      if (!lineEl) return;

      var sec = parseFloat(lineEl.getAttribute('data-time'));
      if (!Number.isFinite(sec) || sec < 0) return;

      var dispatch = findReduxDispatch(lineEl);
      if (dispatch) {
        try {
          dispatch({ type: 'playing/setPlayingPosition', payload: { duration: sec } });
          if (!document.body.classList.contains('md3e-is-playing')) {
            dispatch({ type: 'playing/resume', payload: { triggerScene: 'unknown' } });
          }
        } catch (e) {}
      }

      var container = lineEl.closest('.lyric, [class*="LyricDisplayInnerContainer_"], [class*="LyricDefaultPageContainer_"]') || lineEl.parentElement;
      if (container) {
        var lines = container.querySelectorAll('.line, .lyric-line');
        for (var i = 0; i < lines.length; i++) {
          lines[i].classList.remove('current', 'active');
        }
      }
      lineEl.classList.add('current');

      try {
        window.dispatchEvent(new CustomEvent('md3e:lyric-seek', { detail: { time: sec } }));
      } catch (e) {}
      if (MD3E.LyricEngine && typeof MD3E.LyricEngine.scanNow === 'function') {
        MD3E.LyricEngine.scanNow();
      }
    });
  }

  function scanDom() {
    attachScopedObservers();
    detectVinylOpen();
    syncPlaybarAndFab();
    ensureFlowProgress();
    syncAppleMusicPlayer();
    syncModeSwitcherShieldBanner();
    if (MD3E.BgManager && MD3E.CoverTracker) {
      var ts = MD3E.CoverTracker.getState();
      MD3E.BgManager.syncPlayerStageBackground(ts.highResCover, peekCfg(), ts.coverImgEl);
    }
    updateSidebarSlidingPill();
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanDom();
    }, 80);
  }

  function setExclusiveClass(el, target, candidates) {
    if (!el || !el.classList) return;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c === target) {
        if (!el.classList.contains(c)) el.classList.add(c);
      } else if (el.classList.contains(c)) {
        el.classList.remove(c);
      }
    }
  }

  function toggleClassIfNeeded(el, cls, next) {
    if (!el || !el.classList) return;
    var flag = Boolean(next);
    if (el.classList.contains(cls) !== flag) {
      el.classList.toggle(cls, flag);
    }
  }

  function syncBodyClasses(cfg) {
    setExclusiveClass(document.body, 'md3e-motion-' + cfg.motionIntensity, [
      'md3e-motion-expressive', 'md3e-motion-balanced', 'md3e-motion-reduced'
    ]);
    toggleClassIfNeeded(document.body, 'md3e-ripple-enabled', Boolean(cfg.enableRipple) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-glare-enabled', Boolean(cfg.enableGlare) && cfg.motionIntensity === 'expressive');
    toggleClassIfNeeded(document.body, 'md3e-flow-enabled', Boolean(cfg.enableFlowProgress) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-morph-enabled', Boolean(cfg.enableShapeMorph) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-am-player-on', Boolean(cfg.vinylGlass && cfg.appleMusicPlayer));
    syncAppleMusicPlayer();
    if (cfg.vinylGlass && cfg.appleMusicPlayer && isVinylOpenNow()) {
      enforceAppleMusicPlayerMode();
    }
    syncModeSwitcherShieldBanner();
    updateSidebarSlidingPill();
  }

  function clearVinylToggleTimers() {
    if (vinylToggleTimer1 !== null) {
      clearTimeout(vinylToggleTimer1);
      vinylToggleTimer1 = null;
    }
    if (vinylToggleTimer2 !== null) {
      clearTimeout(vinylToggleTimer2);
      vinylToggleTimer2 = null;
    }
  }

  function triggerCloseVinylPage() {
    clearVinylToggleTimers();
    beginVinylTransition(420);
    clearVinylSettled(true);
    var closeBtn = document.querySelector(
      '[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"], ' +
      '[class*="VinylPageContainer_"] .page-header .left .close button, ' +
      '[class*="VinylPageContainer_"] .page-header .close-btn, ' +
      '#demo-close-player'
    );
    if (closeBtn) closeBtn.click();
    vinylToggleTimer1 = setTimeout(detectVinylOpen, 60);
    vinylToggleTimer2 = setTimeout(detectVinylOpen, 450);
  }

  function triggerOpenVinylPage(footer) {
    clearVinylToggleTimers();
    vinylClosingUntil = 0;
    beginVinylTransition(420);
    if (document.body) {
      document.body.classList.add('md3e-vinyl-open');
    }
    if (MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
      MD3E.LyricEngine.prepareForVinylOpen();
    }
    var coverTrigger = footer && footer.querySelector('[data-testid="tid_btn_pc_minibar_vinyl"], .miniVinylWrapper, #demo-mini-cover');
    if (coverTrigger) {
      isSyntheticPlaybarClick = true;
      try {
        coverTrigger.click();
      } finally {
        isSyntheticPlaybarClick = false;
      }
    }
    vinylToggleTimer1 = setTimeout(detectVinylOpen, 60);
    vinylToggleTimer2 = setTimeout(detectVinylOpen, 450);
  }

  function classifyPlaybarTarget(target) {
    var commentBtn = target.closest('[data-testid="tid_playbar_comment_btn"], [title="查看评论"], [title="查看評論"], #demo-comment-btn');
    var isCoverExpand = Boolean(target.closest('[data-testid="tid_btn_pc_minibar_vinyl"], .miniVinylWrapper, [class*="vinylImgCls_"], #demo-mini-cover'));
    var isInteractive = Boolean(target.closest(
      'button, a, input, [role="button"], [role="slider"], ' +
      '[class*="StyledSliderContainer_"], [class*="SpaceContainer_"], .slider-default, .hotzone-overlay, .thumb, ' +
      '[data-testid="tid_playbar_soundquality"], [data-testid="tid_playbar_comment_btn"], ' +
      '[data-testid="tid_playbar_play_btn"], #btn_pc_minibar_play, ' +
      '.cmd-button, .cmd-icon, [class*="TrackName"], [class*="Artist"], [class*="Like"], [class*="TitleWrapper_"], ' +
      '#demo-mini-title, #demo-mini-artist'
    ));
    return {
      commentBtn: commentBtn,
      isCoverExpand: isCoverExpand,
      isInteractive: isInteractive
    };
  }

  function toggleInlineVinylComment(commentBtn) {
    var store = getReduxStore(commentBtn);
    if (store && typeof store.getState === 'function' && typeof store.dispatch === 'function') {
      try {
        var state = store.getState();
        var vState = state && state['page:vinylPage'];
        var nextTab = (vState && vState.classicModeTab === 'comment') ? 'default' : 'comment';
        store.dispatch({
          type: 'page:vinylPage/onUpdate',
          payload: { classicModeTab: nextTab }
        });
      } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent('md3e:vinyl-comment-toggle'));
    } catch (e) {}
  }

  function initPlaybarVinylControls() {
    var playbarMoveListening = false;

    function onPlaybarMouseMove(ev) {
      if (!playbarPointerDown || playbarMoved) return;
      if (Math.abs(ev.clientX - playbarPointerDown.x) > 6 || Math.abs(ev.clientY - playbarPointerDown.y) > 6) {
        playbarMoved = true;
        detachPlaybarMove();
      }
    }

    function detachPlaybarMove() {
      if (!playbarMoveListening) return;
      playbarMoveListening = false;
      document.removeEventListener('mousemove', onPlaybarMouseMove, true);
    }

    document.addEventListener('mousedown', function (ev) {
      if (ev.button !== 0 || !ev.target || !ev.target.closest) return;
      if (ev.target.closest(
        '[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"], ' +
        '[class*="VinylPageContainer_"] .page-header .left .close, ' +
        '[class*="VinylPageContainer_"] .page-header .close-btn, ' +
        '#demo-close-player'
      )) {
        beginVinylTransition(420);
        clearVinylSettled(true);
      }
      if (ev.target.closest('footer')) {
        playbarPointerDown = { x: ev.clientX, y: ev.clientY };
        playbarMoved = false;
        if (!playbarMoveListening) {
          playbarMoveListening = true;
          document.addEventListener('mousemove', onPlaybarMouseMove, { capture: true, passive: true });
        }
        if (!isVinylOpenNow() && MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
          MD3E.LyricEngine.prepareForVinylOpen();
        }
      }
    }, true);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', function () {
        playbarPointerDown = null;
        detachPlaybarMove();
      }, { passive: true });
    }

    document.addEventListener('mouseup', function (ev) {
      var wasMoved = playbarMoved;
      playbarPointerDown = null;
      playbarMoved = false;
      detachPlaybarMove();
      if (isSyntheticPlaybarClick || ev.button !== 0 || wasMoved) return;

      var cfg = peekCfg();
      if (!cfg.vinylGlass) return;
      var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
      if (isRnp || !ev.target || !ev.target.closest) return;

      var footer = ev.target.closest('footer');
      if (!footer) return;

      var info = classifyPlaybarTarget(ev.target);
      var openNow = isVinylOpenNow();
      if (info.commentBtn && openNow) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        return;
      }

      if (info.isCoverExpand || !info.isInteractive) {
        if (openNow) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          lastPlaybarToggleAt = Date.now();
          triggerCloseVinylPage();
        } else if (footer.querySelector('[data-testid="tid_btn_pc_minibar_vinyl"], .miniVinylWrapper, #demo-mini-cover')) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          lastPlaybarToggleAt = Date.now();
          triggerOpenVinylPage(footer);
        }
      }
    }, true);

    document.addEventListener('click', function (ev) {
      if (isSyntheticPlaybarClick || ev.button !== 0) return;
      if (!ev.target || !ev.target.closest) return;

      if (ev.target.closest('[data-testid="tid_vinyl_unfold_btn"], [class*="VinylPageContainer_"] .close-btn, #demo-close-player')) {
        clearVinylSettled();
      }

      if (ev.target.closest('[class*="DidplayModeEntryStyle"], #demo-mode-btn')) {
        setTimeout(syncModeSwitcherShieldBanner, 50);
        setTimeout(syncModeSwitcherShieldBanner, 220);
      }

      var cfg = peekCfg();
      var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');

      if (cfg.vinylGlass && cfg.appleMusicPlayer && !isRnp) {
        var shieldedItem = ev.target.closest(
          '.md3e-mode-shielded .modes, ' +
          '.md3e-mode-shielded .effect-wrapper, ' +
          '.md3e-mode-shielded [class*="Header_h1ftwja3"]'
        );
        if (shieldedItem) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          enforceAppleMusicPlayerMode();
          return;
        }
      }

      if (!cfg.vinylGlass || isRnp) return;

      var footer = ev.target.closest('footer');
      if (!footer) return;

      var info = classifyPlaybarTarget(ev.target);
      var openNow = isVinylOpenNow();
      if (info.commentBtn && openNow) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        toggleInlineVinylComment(info.commentBtn);
        return;
      }

      if (info.isCoverExpand || !info.isInteractive) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        if (Date.now() - lastPlaybarToggleAt < 420) {
          return;
        }
        lastPlaybarToggleAt = Date.now();
        if (openNow) {
          triggerCloseVinylPage();
        } else {
          triggerOpenVinylPage(footer);
        }
      }
    }, true);
  }

  function initPopupToggleGuards() {
    var SIDESHEET_PAIRS = [
      {
        trigger: '[data-testid="tid_playbar_playlist_btn"], #demo-queue-btn',
        panel: '[class*="CurPlayingListTrackWrapper_"], [class*="HeaderWrapper_h35th7g"]'
      },
      {
        trigger: '#page_pc_main_nav [data-testid*="message"], #page_pc_main_nav [title="消息"], #page_pc_main_nav [title="私信"], #page_pc_main_nav .cmd-icon-mail, #demo-msg-btn',
        panel: '[class*="MessageWrapper_"]'
      },
      {
        trigger: '[class*="DidplayModeEntryStyle"], #demo-mode-btn',
        panel: '[class*="ModeSwitcherSideContainer_"], #page_pc_songplay_style_card_choose'
      }
    ];

    var POPOVER_TRIGGER_SELECTOR =
      '[data-testid="tid_playbar_soundquality"], #demo-popover-btn, ' +
      '#page_pc_main_nav [class^="Bar_"], #demo-user-menu-btn, ' +
      '[data-testid*="volume"], [aria-haspopup], [aria-expanded]';

    var swallowTrigger = null;
    var lastSheetMaskClose = null;
    var pendingPopoverGuard = null;
    var lastClickedPopoverCandidate = null;
    var popoverOwnerMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

    function isNodeOrDescendant(el, root) {
      return Boolean(el && root && (el === root || (root.contains && root.contains(el))));
    }

    function findVisibleSideSheetForPanel(panelSelector) {
      var panels = document.querySelectorAll(panelSelector);
      for (var i = 0; i < panels.length; i++) {
        var sheet = panels[i].closest ? panels[i].closest('.cmd-sidesheet') : null;
        if (!sheet || sheet.classList.contains('cmd-sidesheet-hidden')) continue;
        var sheetCs = window.getComputedStyle(sheet);
        if (sheetCs.display === 'none' || sheetCs.visibility === 'hidden') continue;
        var inner = sheet.querySelector('.cmd-sidesheet-inner');
        if (!inner) continue;
        var innerCs = window.getComputedStyle(inner);
        if (innerCs.display === 'none' || inner.classList.contains('cmd-sidesheet-animation-content_hide_right')) continue;
        var rect = inner.getBoundingClientRect();
        if (rect.width > 20 && rect.height > 20) return sheet;
      }
      return null;
    }

    function closeSideSheetCleanly(sheet) {
      if (!sheet) return;
      var closeEl = sheet.querySelector('.cmd-sidesheet-close') ||
        sheet.querySelector('.cmd-sidesheet-mask') ||
        sheet.querySelector('[data-close-drawer]');
      if (closeEl && typeof closeEl.click === 'function') {
        closeEl.click();
      } else {
        var mask = sheet.querySelector('.cmd-sidesheet-mask');
        if (mask && typeof mask.dispatchEvent === 'function') {
          mask.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
      }
    }

    function findOpenPopoverOutside(target) {
      if (!document.querySelector('.cmd-popover-wrapper-show')) return null;
      var pops = document.querySelectorAll('.cmd-popover-wrapper.cmd-popover-wrapper-show:not(.cmd-popover-animation-hide)');
      for (var i = 0; i < pops.length; i++) {
        var p = pops[i];
        if (p.contains(target)) continue;
        var cs = window.getComputedStyle(p);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        var rect = p.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) return p;
      }
      return null;
    }

    document.addEventListener('mousedown', function (ev) {
      if (ev.button !== 0 || !ev.target || !ev.target.closest) return;

      var openPop = findOpenPopoverOutside(ev.target);
      var cand = ev.target.closest(POPOVER_TRIGGER_SELECTOR) ||
        ev.target.closest('button, [role="button"], [data-testid], .cmd-tag, .cmd-button, [class^="Bar_"]');

      if (ev.target.closest('.cmd-sidesheet-mask')) {
        lastSheetMaskClose = { at: Date.now(), x: ev.clientX, y: ev.clientY };
        return;
      }

      for (var i = 0; i < SIDESHEET_PAIRS.length; i++) {
        var pair = SIDESHEET_PAIRS[i];
        var trig = ev.target.closest(pair.trigger);
        if (trig) {
          var openSheet = findVisibleSideSheetForPanel(pair.panel);
          if (openSheet) {
            swallowTrigger = { el: trig, at: Date.now() };
            closeSideSheetCleanly(openSheet);
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
        }
      }

      if (openPop && cand) {
        var owner = popoverOwnerMap ? popoverOwnerMap.get(openPop) : null;
        var isKnownPopoverTrigger = Boolean(ev.target.closest(POPOVER_TRIGGER_SELECTOR));
        if (isKnownPopoverTrigger || (owner && isNodeOrDescendant(ev.target, owner))) {
          pendingPopoverGuard = { popover: openPop, trigger: cand, at: Date.now() };
          return;
        }
      }
      if (cand && Boolean(ev.target.closest(POPOVER_TRIGGER_SELECTOR))) {
        lastClickedPopoverCandidate = { el: cand, at: Date.now() };
        setTimeout(function () {
          if (!popoverOwnerMap || !lastClickedPopoverCandidate) return;
          var pops = document.querySelectorAll('.cmd-popover-wrapper.cmd-popover-wrapper-show:not(.cmd-popover-animation-hide)');
          for (var j = 0; j < pops.length; j++) {
            if (!popoverOwnerMap.get(pops[j]) && (Date.now() - lastClickedPopoverCandidate.at) < 400) {
              popoverOwnerMap.set(pops[j], lastClickedPopoverCandidate.el);
            }
          }
        }, 40);
      }
    }, true);

    document.addEventListener('mouseup', function (ev) {
      if (ev.button !== 0 || !swallowTrigger) return;
      if ((Date.now() - swallowTrigger.at) < 450 && isNodeOrDescendant(ev.target, swallowTrigger.el)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
      }
    }, true);

    document.addEventListener('click', function (ev) {
      if (ev.button !== 0) return;

      if (swallowTrigger) {
        var sw = swallowTrigger;
        swallowTrigger = null;
        if ((Date.now() - sw.at) < 450 && isNodeOrDescendant(ev.target, sw.el)) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
      }

      if (lastSheetMaskClose) {
        var maskInfo = lastSheetMaskClose;
        lastSheetMaskClose = null;
        if ((Date.now() - maskInfo.at) < 420 && ev.target && ev.target.closest) {
          var dx = ev.clientX - maskInfo.x;
          var dy = ev.clientY - maskInfo.y;
          if (Math.sqrt(dx * dx + dy * dy) <= 20) {
            for (var j = 0; j < SIDESHEET_PAIRS.length; j++) {
              if (ev.target.closest(SIDESHEET_PAIRS[j].trigger)) {
                if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
                ev.stopPropagation();
                ev.preventDefault();
                return;
              }
            }
          }
        }
      }

      if (pendingPopoverGuard) {
        var g = pendingPopoverGuard;
        pendingPopoverGuard = null;
        if ((Date.now() - g.at) < 450 && isNodeOrDescendant(ev.target, g.trigger)) {
          var p = g.popover;
          var alreadyClosed = !p || !p.isConnected ||
            window.getComputedStyle(p).display === 'none' ||
            p.classList.contains('cmd-popover-animation-hide') ||
            !p.classList.contains('cmd-popover-wrapper-show');
          if (alreadyClosed) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
        }
      }
    }, true);
  }

  function onImgLoadCapture(ev) {
    var img = ev && ev.target;
    if (!img || img.tagName !== 'IMG') return;
    if (img.decoding !== 'async') {
      img.decoding = 'async';
    }
    if (!img.closest || !img.closest('.tbody .tr')) return;
    if (!trackImgCache) return;
    var nw = img.naturalWidth || 0;
    if (nw <= 0 || nw > 96) return;
    var src = img.currentSrc || img.src || '';
    if (!src || (src.indexOf('http') !== 0 && src.indexOf('orpheus://') !== 0)) return;
    if (trackImgCache.has(src)) {
      var cachedPin = trackImgCache.get(src);
      trackImgCache.delete(src);
      trackImgCache.set(src, cachedPin);
      return;
    }
    if (trackImgCache.size >= MAX_TRACK_IMG_CACHE) {
      var oldestKey = trackImgCache.keys().next().value;
      trackImgCache.delete(oldestKey);
    }
    var pin = new Image();
    pin.decoding = 'async';
    pin.src = src;
    trackImgCache.set(src, pin);
  }

  function start() {
    if (started) return;
    started = true;
    initCursorGlare();
    initPopupToggleGuards();
    initPlaybarVinylControls();
    initLyricClickToSeek();
    document.addEventListener('load', onImgLoadCapture, true);
    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && trackImgCache) {
        trackImgCache.clear();
      }
    });
    window.addEventListener('resize', function () {
      invalidateGlareRects();
      scheduleScan();
    }, { passive: true });

    syncBodyClasses(MD3E.Config.get());
    scanDom();
    setInterval(function () {
      if (document.hidden) return;
      attachScopedObservers();
    }, 12000);
  }

  function refreshLocale() {
    syncModeSwitcherShieldBanner();
    var frame = document.querySelector('.md3e-am-cover-frame');
    if (frame && MD3E.I18n && typeof MD3E.I18n.t === 'function') {
      frame.title = MD3E.I18n.t('motion.coverTitle');
    }
  }

  return {
    start: start,
    scanDom: scanDom,
    syncPlaybarAndFab: syncPlaybarAndFab,
    detectVinylOpen: detectVinylOpen,
    syncBodyClasses: syncBodyClasses,
    syncAppleMusicPlayer: syncAppleMusicPlayer,
    syncModeSwitcherShieldBanner: syncModeSwitcherShieldBanner,
    refreshLocale: refreshLocale,
    generateSpringKeyframes: generateSpringKeyframes,
    animateSpringScale: animateSpringScale,
    getReduxStore: getReduxStore
  };
})();
