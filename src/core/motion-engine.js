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
  var glareEnabledNow = false;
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
  var playbarHideGraceTimer = null;
  var playbarRevealSeq = 0;
  var drawerStageCollapsed = false;
  var observedVinyl = null;
  var vinylObserver = null;
  var bodyClassObserver = null;
  var lastBodyVinylMode = false;
  var cachedReduxStore = null;
  var lastStoreProbeAt = 0;
  var storeSubscribed = false;
  var portalObserver = null;
  var observedPortal = null;
  var lastPlaybarToggleAt = 0;
  var isSyntheticPlaybarClick = false;
  var playbarPointerDown = null;
  var playbarMoved = false;
  var playbarDownInteractive = false;
  var lastAmCoverUrl = '';
  var lastResourceId = null;
  var lastTrackId = '';
  var VINYL_STYLE_MAP_KEY = 'md3e-glass-theme.vinylStyleMap.v1';
  var LAST_VINYL_KIND_KEY = 'md3e-glass-theme.lastVinylEffectKind.v1';
  var learnedStyleMap = null;
  var pendingCardClickKind = '';
  var pendingCardClickAt = 0;
  var currentVinylEffectKind = (function () {
    try {
      if (typeof localStorage !== 'undefined') {
        var savedKind = localStorage.getItem(LAST_VINYL_KIND_KEY);
        if (savedKind === 'classic-vinyl' || savedKind === 'record-cover' || savedKind === 'special-bg') {
          return savedKind;
        }
      }
    } catch (e) {}
    return 'classic-vinyl';
  })();
  var keepAliveCollapsed = false;
  var keepAliveParked = false;
  var keepAliveParkTimer = null;
  var keepAliveExpandTimer = null;
  var keepAliveExpandRaf = 0;
  var keepAliveAnim = null;
  var keepAliveSavedHtmlVinylMode = false;
  var keepAliveSavedHtmlMainHidden = false;
  var keepAliveSavedBodyVinylMode = false;
  var keepAliveSavedBodyMainHidden = false;
  var keepAliveShellClassesStripped = false;
  var DEFAULT_VINYL_MOTION = { duration: 320, easing: 'ease' };
  var cachedNativeVinylMotion = null;
  var lastVinylMotionVarSig = '';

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
    if (!cfg.vinylGlass && target.closest && target.closest('[class*="VinylPageContainer_"]')) return;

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
    if (!el.__md3eGlareRegistered) {
      el.__md3eGlareRegistered = true;
      glareTargets.push(el);
      var glareRafId = null;
      var pendingX = 0;
      var pendingY = 0;
      var lastMoveAt = 0;
      var lastMx = -9999;
      var lastMy = -9999;
      el.__md3eGlareHandlers = {
        onEnter: function () {
          el.__md3eGlareRect = el.getBoundingClientRect();
        },
        onMove: function (ev) {
          if (document.hidden || !glareEnabledNow) return;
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
        }
      };
    }
    if (glareEnabledNow && !el.__md3eGlareBound && typeof el.addEventListener === 'function') {
      el.__md3eGlareBound = true;
      el.addEventListener('pointerenter', el.__md3eGlareHandlers.onEnter, { passive: true });
      el.addEventListener('pointermove', el.__md3eGlareHandlers.onMove, { passive: true });
    }
  }

  function syncGlareListeners(enabled) {
    var next = Boolean(enabled);
    if (next === glareEnabledNow) return;
    glareEnabledNow = next;
    for (var i = 0; i < glareTargets.length; i++) {
      var el = glareTargets[i];
      if (!el || !el.__md3eGlareHandlers) continue;
      if (next && !el.__md3eGlareBound && typeof el.addEventListener === 'function') {
        el.__md3eGlareBound = true;
        el.addEventListener('pointerenter', el.__md3eGlareHandlers.onEnter, { passive: true });
        el.addEventListener('pointermove', el.__md3eGlareHandlers.onMove, { passive: true });
      } else if (!next && el.__md3eGlareBound && typeof el.removeEventListener === 'function') {
        el.__md3eGlareBound = false;
        el.removeEventListener('pointerenter', el.__md3eGlareHandlers.onEnter);
        el.removeEventListener('pointermove', el.__md3eGlareHandlers.onMove);
      }
    }
  }

  function invalidateGlareRects() {
    for (var i = 0; i < glareTargets.length; i++) {
      glareTargets[i].__md3eGlareRect = null;
    }
  }

  function initCursorGlare() {
    var footer = document.querySelector('footer:not(.page-footer)');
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
    if (document.body && document.body.classList.contains('apb-active')) return;
    var cfg = peekCfg();
    var tracks = document.querySelectorAll(
      'footer:not(.page-footer) [class*="StyledSliderContainer_"] .track, ' +
      'footer:not(.page-footer) .slider-default .track'
    );
    for (var i = 0; i < tracks.length; i++) {
      var track = tracks[i];
      if (!track.querySelector('.md3e-flow-beam')) {
        var beam = document.createElement('div');
        beam.className = 'md3e-flow-beam';
        track.appendChild(beam);
      }
    }
    if (!cfg || !cfg.vinylGlass) {
      var staleBeams = document.querySelectorAll('[class*="VinylPageContainer_"] .page-footer .md3e-flow-beam');
      for (var j = 0; j < staleBeams.length; j++) {
        if (staleBeams[j].parentNode) staleBeams[j].parentNode.removeChild(staleBeams[j]);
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
    lastResourceId = null;
    var lastCurPlaying = null;
    var lastPlayingState = null;
    lastTrackId = '';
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
        if (dm !== lastDisplayMode || rid !== lastResourceId) {
          if (pendingCardClickKind && (Date.now() - pendingCardClickAt) < 2500 &&
              ((rid && rid !== lastResourceId) || (dm && dm !== lastDisplayMode))) {
            recordVinylStyleKind(rid, pendingCardClickKind, dm);
            pendingCardClickKind = '';
          }
          lastDisplayMode = dm;
          lastResourceId = rid;
          syncVinylEffectState(store);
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
        if (ps !== lastPageState) {
          var wasOpenBefore = document.body.classList.contains('md3e-vinyl-open');
          lastPageState = ps;
          if (ps === 'closing' || ps === 'closed') {
            exitKeepAliveState(false);
          }
          if (ps === 'opening' || ps === 'closing' || ps === 'opened') {
            captureNativeVinylMotion();
          }
          if (ps === 'opening' || ps === 'closing') {
            beginVinylTransition(Math.max(420, readNativeVinylMotion().duration + 60));
          } else if (ps === 'opened' || ps === 'closed') {
            endVinylTransition();
          }
          if (ps === 'opened') {
            scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
          } else if (ps === 'closing') {
            clearVinylSettled(true);
          } else {
            if (ps === 'opening') {
              vinylClosingUntil = 0;
              syncVinylEffectState(store);
              if (peekCfg().vinylGlass && MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
                MD3E.LyricEngine.prepareForVinylOpen();
              }
            }
            clearVinylSettled();
          }
          detectVinylOpen();
          if ((ps === 'opening' || ps === 'opened') && wasOpenBefore && peekCfg().vinylGlass &&
              MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylOpening === 'function') {
            MD3E.LyricEngine.onVinylOpening();
          }
          if (ps === 'opened' || ps === 'closed') {
            scheduleScan();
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
            if (peekCfg().vinylGlass && MD3E.LyricEngine && typeof MD3E.LyricEngine.onLyricDataChange === 'function') {
              MD3E.LyricEngine.onLyricDataChange();
            }
          }
        }
      } catch (e) {}
    });
  }

  function isVinylOpenNow() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (keepAliveCollapsed) {
      if (!vinyl || vinyl.isConnected === false) {
        exitKeepAliveState(false);
      } else {
        return false;
      }
    }

    var canCheckDomGeometry = Boolean(!document.hidden && (window.innerHeight || 0) >= 120);
    var domVisible = null;
    if (vinyl) {
      var cs = window.getComputedStyle(vinyl);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.05) {
        domVisible = false;
      } else if (vinyl.style && vinyl.style.transform && vinyl.style.transform.indexOf('100%') !== -1) {
        domVisible = false;
      } else if (canCheckDomGeometry) {
        var rect = vinyl.getBoundingClientRect();
        domVisible = Boolean(rect.height > 120 && rect.top < (window.innerHeight * 0.5) && rect.bottom > 100);
      }
    }

    var store = getReduxStore();
    if (store && typeof store.getState === 'function') {
      ensureStoreSubscription(store);
      try {
        var vp = store.getState()['page:vinylPage'];
        if (vp && typeof vp.pageState === 'string') {
          var reduxOpen = (vp.pageState === 'opened' || vp.pageState === 'opening');
          if (canCheckDomGeometry && vp.pageState === 'opened' && vinyl && domVisible === false && Date.now() >= vinylClosingUntil) {
            return false;
          }
          if (canCheckDomGeometry && vp.pageState === 'closed' && vinyl && domVisible === true && Date.now() >= vinylClosingUntil) {
            return true;
          }
          return reduxOpen;
        }
      } catch (e) {}
    }

    if (vinyl) {
      if (domVisible === false) return false;
      if (vinyl.classList.contains('is-open') || document.body.classList.contains('is-vinyl-open')) {
        return true;
      }
      if (domVisible !== null) return Boolean(domVisible);
    }
    return Boolean(
      document.body.classList.contains('vinyl-mode') ||
      (document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('vinyl-mode'))
    );
  }

  function loadVinylStyleMap() {
    if (learnedStyleMap) return learnedStyleMap;
    learnedStyleMap = {};
    try {
      var raw = typeof localStorage !== 'undefined' && localStorage.getItem(VINYL_STYLE_MAP_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') learnedStyleMap = parsed;
      }
    } catch (e) {}
    return learnedStyleMap;
  }

  function persistLastVinylKind(kind) {
    if (!kind) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LAST_VINYL_KIND_KEY, kind);
      }
    } catch (e) {}
  }

  function recordVinylStyleKind(rid, kind, dm) {
    if (!kind) return;
    var map = loadVinylStyleMap();
    var changed = false;
    if (rid) {
      var rKey = String(rid);
      if (map[rKey] !== kind) {
        map[rKey] = kind;
        changed = true;
      }
    }
    if (dm && rid) {
      var cKey = String(dm) + '|' + String(rid);
      if (map[cKey] !== kind) {
        map[cKey] = kind;
        changed = true;
      }
    }
    persistLastVinylKind(kind);
    if (!changed) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VINYL_STYLE_MAP_KEY, JSON.stringify(map));
      }
    } catch (e) {}
  }

  function classifyStyleLabel(text) {
    var txt = String(text || '').replace(/\s+/g, '').trim();
    if (!txt) return '';
    if (txt.indexOf('唱片封面') !== -1 && txt.indexOf('全屏') === -1) return 'record-cover';
    if (txt.indexOf('经典黑胶') !== -1 || txt.indexOf('經典黑膠') !== -1 ||
        txt.indexOf('光影黑胶') !== -1 || txt.indexOf('光影黑膠') !== -1) {
      return 'classic-vinyl';
    }
    return 'special-bg';
  }

  function findEffectTitleInRedux(ve, rid) {
    if (!ve || typeof ve !== 'object' || !rid) return '';
    var keys = Object.keys(ve);
    for (var i = 0; i < keys.length; i++) {
      var val = ve[keys[i]];
      if (!Array.isArray(val)) continue;
      for (var j = 0; j < val.length; j++) {
        var item = val[j];
        if (!item || typeof item !== 'object') continue;
        var itemId = item.resourceId || item.id || item.effectId;
        if (itemId != null && String(itemId) === String(rid)) {
          return String(item.name || item.title || item.resourceName || '');
        }
      }
    }
    return '';
  }

  function detectVinylEffectKind(store) {
    var s = store || getReduxStore();
    var ve = null;
    if (s && typeof s.getState === 'function') {
      try {
        ve = s.getState()['page:vinylEffect'];
      } catch (e) {}
    }

    var vinylRoot = document.querySelector('[class*="VinylPageContainer_"], #page_pc_songplay, #vinyl-page-container');
    if (!ve && !vinylRoot) {
      return currentVinylEffectKind || 'classic-vinyl';
    }
    var rid = ve && ve.currentResourceId != null ? String(ve.currentResourceId) : '';
    var dm = ve && ve.displayMode != null ? String(ve.displayMode) : '';
    var map = loadVinylStyleMap();

    var panel = document.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]');
    if (panel) {
      var selCard = panel.querySelector('[class*="EffectCardContainer_"] .selected');
      if (selCard) {
        var cardWrap = selCard.closest ? selCard.closest('[class*="EffectCardContainer_"]') : null;
        var selKind = classifyStyleLabel(cardWrap ? cardWrap.textContent : '');
        if (selKind) {
          recordVinylStyleKind(rid, selKind, dm);
          return selKind;
        }
      }
    }

    if (dm && rid && map[dm + '|' + rid]) {
      return map[dm + '|' + rid];
    }
    if (rid && map[rid]) {
      return map[rid];
    }

    if (rid && ve) {
      var reduxTitle = findEffectTitleInRedux(ve, rid);
      if (reduxTitle) {
        var reduxKind = classifyStyleLabel(reduxTitle);
        if (reduxKind) {
          recordVinylStyleKind(rid, reduxKind, dm);
          return reduxKind;
        }
      }
    }

    if (vinylRoot) {
      if (vinylRoot.querySelector('[class*="CoverPageContainer_"], [class*="LyricEffectPageContainer_"], [class*="SoundEffectAnimationContainer_"]')) {
        return 'special-bg';
      }
      if (vinylRoot.querySelector('[class*="VinylCoverContainer_"]')) {
        return 'record-cover';
      }
    }

    if (rid && /^(?:album_?cover|vinyl_?cover|cover_?card|record_?cover|cover)$/i.test(rid)) {
      return 'record-cover';
    }
    if (dm && dm !== 'classic' && dm !== 'standard' && dm !== 'vinyl' && dm !== 'default') {
      return 'special-bg';
    }
    if (!rid || rid === 'default' || rid === 'classic') {
      return 'classic-vinyl';
    }
    return 'special-bg';
  }

  function syncVinylEffectState(store) {
    var s = store || getReduxStore();
    var vp = null;
    if (s && typeof s.getState === 'function') {
      try {
        vp = s.getState()['page:vinylPage'];
      } catch (e) {}
    }
    if ((vp && vp.pageState === 'closing') || Date.now() < vinylClosingUntil) {
      return;
    }

    var nextKind = detectVinylEffectKind(s);
    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    var coverActive = Boolean(cfg.vinylGlass && !isRnp && nextKind === 'record-cover');
    var yieldBg = Boolean(!isRnp && nextKind === 'special-bg');
    var prevYield = document.body.classList.contains('md3e-player-native-bg-yield');
    var prevCoverActive = document.body.classList.contains('md3e-am-cover-active');

    var prevKind = currentVinylEffectKind;
    currentVinylEffectKind = nextKind;
    if (nextKind !== prevKind) {
      persistLastVinylKind(nextKind);
    }
    if (document.body && document.body.classList) {
      if (prevCoverActive !== coverActive) document.body.classList.toggle('md3e-am-cover-active', coverActive);
      if (prevYield !== yieldBg) document.body.classList.toggle('md3e-player-native-bg-yield', yieldBg);
    }

    if (prevCoverActive !== coverActive) {
      syncAppleMusicPlayer();
    }
    if (prevYield !== yieldBg && MD3E.BgManager) {
      var ts = MD3E.CoverTracker ? MD3E.CoverTracker.getState() : {};
      if (typeof MD3E.BgManager.syncPlayerStageBackground === 'function') {
        MD3E.BgManager.syncPlayerStageBackground(ts.highResCover, cfg, ts.coverImgEl);
      }
      if (typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
    syncModeDrawerStagePanel();
  }

  function removeLegacyModeShieldBanner() {
    var banners = document.querySelectorAll('.md3e-mode-shield-banner');
    for (var i = 0; i < banners.length; i++) {
      if (banners[i] && banners[i].parentNode) banners[i].parentNode.removeChild(banners[i]);
    }
    var shielded = document.querySelectorAll('.md3e-mode-shielded');
    for (var j = 0; j < shielded.length; j++) {
      shielded[j].classList.remove('md3e-mode-shielded');
    }
  }

  function drawerTr(key, fallback) {
    if (MD3E.I18n && typeof MD3E.I18n.t === 'function') {
      var v = MD3E.I18n.t(key);
      if (v && v !== key) return v;
    }
    return fallback;
  }

  function syncModeDrawerStagePanel() {
    var panel = document.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]');
    if (!panel) return;

    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    if (!cfg.vinylGlass || isRnp) {
      var stale = panel.querySelectorAll('.md3e-drawer-stage');
      for (var sIdx = 0; sIdx < stale.length; sIdx++) {
        if (stale[sIdx].parentNode) stale[sIdx].parentNode.removeChild(stale[sIdx]);
      }
      return;
    }

    var wrapper = panel.querySelector('.effect-wrapper');
    var box = panel.querySelector('.md3e-drawer-stage');
    if (!box) {
      box = document.createElement('div');
      box.className = 'md3e-drawer-stage';
      box.innerHTML =
        '<div class="md3e-drawer-stage-head">' +
          '<div class="md3e-drawer-stage-title-wrap">' +
            '<span class="md3e-drawer-stage-title"></span>' +
            '<span class="md3e-drawer-stage-badge"></span>' +
          '</div>' +
          '<button type="button" class="md3e-drawer-stage-fold"></button>' +
        '</div>' +
        '<div class="md3e-drawer-stage-body">' +
          '<div class="md3e-drawer-group">' +
            '<div class="md3e-drawer-row-label" data-label="bg"></div>' +
            '<div class="md3e-drawer-seg">' +
              '<button type="button" class="md3e-drawer-pill" data-bg="cover-mesh"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-bg="theme-bg"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-bg="native"></button>' +
            '</div>' +
          '</div>' +
          '<div class="md3e-drawer-group is-separated">' +
            '<div class="md3e-drawer-row-label" data-label="lyric"></div>' +
            '<div class="md3e-drawer-chips">' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricAmllTtml"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricDuetAlign"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricBgVocals"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricRomaji"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricShadow"></button>' +
            '</div>' +
          '</div>' +
        '</div>';

      box.addEventListener('mousedown', function (ev) { ev.stopPropagation(); });
      box.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var foldBtn = ev.target && ev.target.closest ? ev.target.closest('.md3e-drawer-stage-fold') : null;
        if (foldBtn) {
          drawerStageCollapsed = !drawerStageCollapsed;
          syncModeDrawerStagePanel();
          return;
        }
        var bgBtn = ev.target && ev.target.closest ? ev.target.closest('[data-bg]') : null;
        if (bgBtn) {
          var bgVal = bgBtn.getAttribute('data-bg');
          if (bgVal === 'native') {
            MD3E.Config.set({ playerCustomBg: false });
          } else {
            MD3E.Config.set({
              playerCustomBg: true,
              playerBgMode: bgVal === 'theme-bg' ? 'theme-bg' : 'cover-mesh'
            });
          }
          syncModeDrawerStagePanel();
          return;
        }
        var toggleBtn = ev.target && ev.target.closest ? ev.target.closest('[data-toggle]') : null;
        if (toggleBtn) {
          var tKey = toggleBtn.getAttribute('data-toggle');
          var cur = peekCfg();
          var curVal = (tKey === 'lyricDuetAlign' || tKey === 'lyricBgVocals' || tKey === 'lyricShadow')
            ? (cur[tKey] !== false)
            : Boolean(cur[tKey]);
          var patch = {};
          patch[tKey] = !curVal;
          MD3E.Config.set(patch);
          syncModeDrawerStagePanel();
        }
      });
    }

    if (wrapper) {
      box.classList.remove('is-panel-direct');
      if (box.parentNode !== wrapper || wrapper.firstElementChild !== box) {
        wrapper.insertBefore(box, wrapper.firstChild);
      }
    } else {
      box.classList.add('is-panel-direct');
      var anchorLine = panel.querySelector('.line') || panel.querySelector('.modes');
      if (anchorLine && anchorLine.parentNode && box.previousElementSibling !== anchorLine) {
        anchorLine.parentNode.insertBefore(box, anchorLine.nextSibling);
      } else if (!box.parentNode) {
        panel.appendChild(box);
      }
    }

    var isYield = document.body.classList.contains('md3e-player-native-bg-yield');
    var activeBg = (cfg.playerCustomBg === false || isYield) ? 'native' : (cfg.playerBgMode === 'theme-bg' ? 'theme-bg' : 'cover-mesh');
    var nextSig = (cfg.language || '') + '|' + (drawerStageCollapsed ? 1 : 0) + '|' + (isYield ? 1 : 0) + '|' + activeBg + '|' +
      (cfg.lyricAmllTtml ? 1 : 0) + '|' + (cfg.lyricDuetAlign !== false ? 1 : 0) + '|' +
      (cfg.lyricBgVocals !== false ? 1 : 0) + '|' + (cfg.lyricRomaji ? 1 : 0) + '|' +
      (cfg.lyricShadow !== false ? 1 : 0) + '|' +
      (cfg.playerCustomBg !== false ? 1 : 0);
    if (box.__md3eSig === nextSig) return;
    box.__md3eSig = nextSig;

    box.classList.toggle('is-collapsed', drawerStageCollapsed);
    var titleEl = box.querySelector('.md3e-drawer-stage-title');
    if (titleEl) titleEl.textContent = drawerTr('drawerStage.title', 'MD3E 舞台與背景');
    var foldEl = box.querySelector('.md3e-drawer-stage-fold');
    if (foldEl) {
      foldEl.textContent = drawerStageCollapsed
        ? drawerTr('drawerStage.expand', '展開')
        : drawerTr('drawerStage.fold', '收合');
    }
    var badgeEl = box.querySelector('.md3e-drawer-stage-badge');
    if (badgeEl) {
      badgeEl.textContent = drawerTr('drawerStage.yieldHint', '原版特效背景');
      badgeEl.classList.toggle('is-visible', isYield);
    }
    var bgLabelEl = box.querySelector('.md3e-drawer-row-label[data-label="bg"]');
    if (bgLabelEl) bgLabelEl.textContent = drawerTr('drawerStage.bgLabel', '播放頁背景');
    var lyricLabelEl = box.querySelector('.md3e-drawer-row-label[data-label="lyric"]');
    if (lyricLabelEl) lyricLabelEl.textContent = drawerTr('drawerStage.lyricLabel', '歌詞選項');
    var bgLabels = {
      'cover-mesh': drawerTr('drawerStage.bgMesh', '流光混色'),
      'theme-bg': drawerTr('drawerStage.bgTheme', '跟隨主題'),
      'native': drawerTr('drawerStage.bgNative', '主題原版')
    };
    var bgBtns = box.querySelectorAll('[data-bg]');
    for (var bi = 0; bi < bgBtns.length; bi++) {
      var bKind = bgBtns[bi].getAttribute('data-bg');
      bgBtns[bi].textContent = bgLabels[bKind] || bKind;
      bgBtns[bi].classList.toggle('is-active', bKind === activeBg);
      bgBtns[bi].classList.toggle('is-yield', bKind === 'native' && isYield);
    }

    var toggleMeta = {
      lyricAmllTtml: { label: drawerTr('drawerStage.amllTtml', 'AMLL 歌詞'), on: Boolean(cfg.lyricAmllTtml) },
      lyricDuetAlign: { label: drawerTr('drawerStage.duet', '對唱分列'), on: cfg.lyricDuetAlign !== false },
      lyricBgVocals: { label: drawerTr('drawerStage.bgVocals', '和聲小字'), on: cfg.lyricBgVocals !== false },
      lyricRomaji: { label: drawerTr('drawerStage.romaji', '羅馬音'), on: Boolean(cfg.lyricRomaji) },
      lyricShadow: { label: drawerTr('drawerStage.shadow', '歌詞陰影'), on: cfg.lyricShadow !== false }
    };
    var tBtns = box.querySelectorAll('[data-toggle]');
    for (var ti = 0; ti < tBtns.length; ti++) {
      var tk = tBtns[ti].getAttribute('data-toggle');
      var meta = toggleMeta[tk];
      if (!meta) continue;
      tBtns[ti].textContent = meta.label;
      tBtns[ti].classList.toggle('is-active', meta.on);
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

  function isNativePlayerBgShowing() {
    var body = document.body;
    if (!body) return false;
    if (body.classList.contains('rnp-lyric-page-open')) {
      return false;
    }
    var cfg = peekCfg();
    return Boolean(
      !cfg.vinylGlass ||
      cfg.playerCustomBg === false ||
      currentVinylEffectKind === 'special-bg' ||
      body.classList.contains('md3e-player-bg-native') ||
      body.classList.contains('md3e-player-native-bg-yield')
    );
  }

  function splitCssList(str) {
    if (!str || typeof str !== 'string') return [];
    var out = [];
    var depth = 0;
    var start = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      else if (ch === ',' && depth === 0) {
        var part = str.slice(start, i).trim();
        if (part) out.push(part);
        start = i + 1;
      }
    }
    var tail = str.slice(start).trim();
    if (tail) out.push(tail);
    return out;
  }

  function parseCssDurationMs(token) {
    if (!token || typeof token !== 'string') return 0;
    var t = token.trim().toLowerCase();
    var num = parseFloat(t);
    if (!Number.isFinite(num) || num <= 0) return 0;
    if (t.slice(-2) === 'ms') return num;
    if (t.slice(-1) === 's') return num * 1000;
    return 0;
  }

  function isSafeWaapiEasing(val) {
    if (!val || typeof val !== 'string') return false;
    var v = val.trim();
    if (!v) return false;
    var lower = v.toLowerCase();
    if (lower === 'none' || lower === 'initial' || lower === 'inherit' || lower === 'unset') return false;
    if (lower === 'ease' || lower === 'ease-in' || lower === 'ease-out' || lower === 'ease-in-out' ||
        lower === 'linear' || lower === 'step-start' || lower === 'step-end') {
      return true;
    }
    return /^(?:cubic-bezier|steps)\([^)]+\)$/i.test(v);
  }

  function extractMotionFromStyle(cs) {
    if (!cs) return null;
    var props = splitCssList(cs.transitionProperty || '');
    var durs = splitCssList(cs.transitionDuration || '');
    var eases = splitCssList(cs.transitionTimingFunction || '');
    var bestPropRank = -1;
    var bestDur = 0;
    var bestEase = '';
    for (var i = 0; i < props.length; i++) {
      var prop = String(props[i] || '').trim().toLowerCase();
      if (prop === 'none') continue;
      var rank = prop === 'transform' ? 2 : (prop === 'all' ? 1 : 0);
      if (rank === 0) continue;
      var durToken = durs.length ? durs[i % durs.length] : '';
      var dur = parseCssDurationMs(durToken);
      if (dur < 60 || dur > 1200) continue;
      var easeToken = eases.length ? eases[i % eases.length] : '';
      var easing = isSafeWaapiEasing(easeToken) ? easeToken.trim() : DEFAULT_VINYL_MOTION.easing;
      if (rank > bestPropRank) {
        bestPropRank = rank;
        bestDur = dur;
        bestEase = easing;
      }
    }
    if (bestPropRank >= 1) {
      return { duration: Math.round(bestDur), easing: bestEase };
    }
    var animName = cs.animationName ? String(cs.animationName).trim().toLowerCase() : 'none';
    if (animName && animName !== 'none') {
      var animDurs = splitCssList(cs.animationDuration || '');
      var animEases = splitCssList(cs.animationTimingFunction || '');
      for (var j = 0; j < animDurs.length; j++) {
        var aDur = parseCssDurationMs(animDurs[j]);
        if (aDur >= 60 && aDur <= 1200) {
          var aEaseToken = animEases.length ? animEases[j % animEases.length] : '';
          return {
            duration: Math.round(aDur),
            easing: isSafeWaapiEasing(aEaseToken) ? aEaseToken.trim() : DEFAULT_VINYL_MOTION.easing
          };
        }
      }
    }
    return null;
  }

  function applyVinylMotionCssVars(motion) {
    if (!motion) return;
    var root = document.documentElement;
    if (!root || !root.style || typeof root.style.setProperty !== 'function') return;
    var sig = motion.duration + '|' + motion.easing;
    if (sig === lastVinylMotionVarSig) return;
    lastVinylMotionVarSig = sig;
    root.style.setProperty('--md3e-vinyl-motion-dur', motion.duration + 'ms');
    root.style.setProperty('--md3e-vinyl-motion-ease', motion.easing);
  }

  function captureNativeVinylMotion(vinylEl) {
    if (document.body && document.body.classList && document.body.classList.contains('md3e-stage-keepalive-animating')) {
      return cachedNativeVinylMotion;
    }
    var vinyl = vinylEl || document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (!vinyl || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return cachedNativeVinylMotion;
    }
    try {
      var cs = window.getComputedStyle(vinyl);
      var parsed = extractMotionFromStyle(cs);
      if (parsed) {
        cachedNativeVinylMotion = parsed;
        applyVinylMotionCssVars(parsed);
      }
    } catch (e) {}
    return cachedNativeVinylMotion;
  }

  function readNativeVinylMotion(vinylEl) {
    var captured = captureNativeVinylMotion(vinylEl);
    return captured || cachedNativeVinylMotion || DEFAULT_VINYL_MOTION;
  }

  function cancelKeepAliveAnim() {
    if (keepAliveAnim) {
      try { keepAliveAnim.onfinish = null; } catch (e) {}
      try { keepAliveAnim.cancel(); } catch (e) {}
      keepAliveAnim = null;
    }
  }

  function clearKeepAliveTimers() {
    cancelKeepAliveAnim();
    if (keepAliveParkTimer !== null) {
      clearTimeout(keepAliveParkTimer);
      keepAliveParkTimer = null;
    }
    if (keepAliveExpandTimer !== null) {
      clearTimeout(keepAliveExpandTimer);
      keepAliveExpandTimer = null;
    }
    if (keepAliveExpandRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(keepAliveExpandRaf);
      keepAliveExpandRaf = 0;
    }
  }

  function setKeepAliveVideosPaused(paused) {
    try {
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (!vinyl || !vinyl.querySelectorAll) return;
      var videos = vinyl.querySelectorAll('video');
      for (var i = 0; i < videos.length; i++) {
        var v = videos[i];
        if (!v) continue;
        if (paused) {
          if (!v.paused && typeof v.pause === 'function') {
            v.__md3ePausedByKeepAlive = true;
            try { v.pause(); } catch (e) {}
          }
        } else if (v.__md3ePausedByKeepAlive) {
          v.__md3ePausedByKeepAlive = false;
          if (typeof v.play === 'function') {
            try { v.play(); } catch (e) {}
          }
        }
      }
    } catch (e) {}
  }

  function stripNcmVinylShellClassesForKeepAlive(saveFlags) {
    var htmlEl = document.documentElement;
    var bodyEl = document.body;
    if (saveFlags && !keepAliveShellClassesStripped) {
      keepAliveSavedHtmlVinylMode = Boolean(htmlEl && htmlEl.classList && htmlEl.classList.contains('vinyl-mode'));
      keepAliveSavedHtmlMainHidden = Boolean(htmlEl && htmlEl.classList && htmlEl.classList.contains('vinyl-mainpage-hidden'));
      keepAliveSavedBodyVinylMode = Boolean(bodyEl && bodyEl.classList && bodyEl.classList.contains('vinyl-mode'));
      keepAliveSavedBodyMainHidden = Boolean(bodyEl && bodyEl.classList && bodyEl.classList.contains('vinyl-mainpage-hidden'));
    }
    keepAliveShellClassesStripped = true;
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('vinyl-mode', 'vinyl-mainpage-hidden');
    }
    if (bodyEl && bodyEl.classList) {
      bodyEl.classList.remove('vinyl-mode', 'vinyl-mainpage-hidden');
    }
  }

  function restoreNcmVinylShellClassesFromKeepAlive(includeMainHidden) {
    var htmlEl = document.documentElement;
    var bodyEl = document.body;
    if (htmlEl && htmlEl.classList) {
      if (keepAliveSavedHtmlVinylMode) htmlEl.classList.add('vinyl-mode');
      if (includeMainHidden && keepAliveSavedHtmlMainHidden) htmlEl.classList.add('vinyl-mainpage-hidden');
    }
    if (bodyEl && bodyEl.classList) {
      if (keepAliveSavedBodyVinylMode) bodyEl.classList.add('vinyl-mode');
      if (includeMainHidden && keepAliveSavedBodyMainHidden) bodyEl.classList.add('vinyl-mainpage-hidden');
    }
    if (includeMainHidden) {
      keepAliveShellClassesStripped = false;
    }
  }

  function installKeepAliveParkGuard() {
    if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype || HTMLCanvasElement.prototype.__md3eParkGuarded) return;
    var origGetContext = HTMLCanvasElement.prototype.getContext;
    if (typeof origGetContext !== 'function') return;
    HTMLCanvasElement.prototype.__md3eParkGuarded = true;
    HTMLCanvasElement.prototype.getContext = function (type, attrs) {
      var ctx = origGetContext.apply(this, arguments);
      if (!ctx || ctx.__md3eParkWrapped) return ctx;
      var canvasEl = this;
      var isMd3e = Boolean(canvasEl && canvasEl.id && String(canvasEl.id).indexOf('md3e-') === 0);
      if (isMd3e) return ctx;
      var cachedParent = null;
      var cachedInVinyl = false;
      function isVinylCanvas() {
        if (!canvasEl.isConnected) return false;
        var p = canvasEl.parentNode;
        if (p !== cachedParent) {
          cachedParent = p;
          cachedInVinyl = Boolean(canvasEl.closest && canvasEl.closest('[class*="VinylPageContainer_"]'));
        }
        return cachedInVinyl;
      }
      var methods = (type === '2d')
        ? ['clearRect', 'drawImage', 'fillRect']
        : (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')
          ? ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'blitFramebuffer']
          : null;
      if (!methods) return ctx;
      ctx.__md3eParkWrapped = true;
      for (var i = 0; i < methods.length; i++) {
        (function (m) {
          var fn = ctx[m];
          if (typeof fn !== 'function') return;
          ctx[m] = function () {
            if (keepAliveParked && isVinylCanvas()) return;
            return fn.apply(this, arguments);
          };
        })(methods[i]);
      }
      return ctx;
    };
  }

  function canUseKeepAliveStage() {
    var cfg = peekCfg();
    var body = document.body;
    if (!cfg || !cfg.vinylGlass || !body) return false;
    if (body.classList.contains('rnp-lyric-page-open')) {
      return false;
    }
    if (!isNativePlayerBgShowing()) return false;
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (!vinyl || vinyl.isConnected === false) return false;
    var store = getReduxStore();
    if (store && typeof store.getState === 'function') {
      ensureStoreSubscription(store);
      try {
        var vp = store.getState()['page:vinylPage'];
        if (vp && typeof vp.pageState === 'string') {
          return vp.pageState === 'opened';
        }
      } catch (e) {}
    }
    return isVinylOpenNow();
  }

  function collapseKeepAliveStage() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    var vh = window.innerHeight || 720;
    var startY = 0;
    if (vinyl && typeof vinyl.getBoundingClientRect === 'function') {
      var curRect = vinyl.getBoundingClientRect();
      startY = Math.max(0, Math.min(vh, Math.round(curRect.top || 0)));
    }
    var motion = readNativeVinylMotion(vinyl);
    var collapseRatio = vh > 0 ? Math.max(0.25, Math.min(1, (vh - startY) / vh)) : 1;
    var collapseDur = startY > 2 ? Math.max(90, Math.round(motion.duration * collapseRatio)) : motion.duration;
    clearKeepAliveTimers();
    keepAliveCollapsed = true;
    keepAliveParked = false;
    stripNcmVinylShellClassesForKeepAlive(true);
    var body = document.body;
    var htmlEl = document.documentElement;
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.add('md3e-stage-keepalive-hidden');
    }
    if (body && body.classList) {
      body.classList.remove('md3e-vinyl-open', 'md3e-vinyl-settled', 'md3e-stage-keepalive-parked');
      body.classList.add('md3e-stage-keepalive-animating', 'md3e-stage-keepalive-hidden');
    }
    beginVinylTransition(collapseDur + 40);
    clearVinylSettled(true);
    if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylClosing === 'function') {
      MD3E.LyricEngine.onVinylClosing();
    }
    if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
      MD3E.BgManager.syncAuroraAnimationState();
    }
    var finished = false;
    function finishCollapse() {
      if (finished) return;
      finished = true;
      if (keepAliveParkTimer !== null) {
        clearTimeout(keepAliveParkTimer);
        keepAliveParkTimer = null;
      }
      if (!keepAliveCollapsed) return;
      keepAliveParked = true;
      if (document.body && document.body.classList) {
        document.body.classList.add('md3e-stage-keepalive-parked');
      }
      cancelKeepAliveAnim();
      if (document.body && document.body.classList) {
        document.body.classList.remove('md3e-stage-keepalive-animating');
      }
      setKeepAliveVideosPaused(true);
    }
    if (vinyl && typeof vinyl.animate === 'function') {
      try {
        keepAliveAnim = vinyl.animate(
          [
            { transform: 'translate3d(0, ' + startY + 'px, 0)' },
            { transform: 'translate3d(0, 100%, 0)' }
          ],
          {
            duration: collapseDur,
            easing: motion.easing,
            fill: 'forwards'
          }
        );
        if (keepAliveAnim) {
          keepAliveAnim.onfinish = finishCollapse;
        }
      } catch (e) {
        keepAliveAnim = null;
      }
    }
    keepAliveParkTimer = setTimeout(finishCollapse, collapseDur + 40);
  }

  function expandKeepAliveStage() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    var vh = window.innerHeight || 720;
    var wasParked = keepAliveParked;
    var curY = vh;
    var startTransform = 'translate3d(0, 100%, 0)';
    if (!wasParked && vinyl && typeof vinyl.getBoundingClientRect === 'function') {
      var curRect = vinyl.getBoundingClientRect();
      curY = Math.max(0, Math.min(vh, Math.round(curRect.top || 0)));
      startTransform = 'translate3d(0, ' + curY + 'px, 0)';
    }
    var motion = readNativeVinylMotion(vinyl);
    var expandRatio = (!wasParked && vh > 0) ? Math.max(0.25, Math.min(1, curY / vh)) : 1;
    var expandDur = (!wasParked && curY < vh - 2) ? Math.max(90, Math.round(motion.duration * expandRatio)) : motion.duration;
    clearKeepAliveTimers();
    vinylClosingUntil = 0;
    keepAliveCollapsed = false;
    keepAliveParked = false;
    var body = document.body;
    var htmlEl = document.documentElement;
    if (body && body.classList) {
      body.classList.remove('md3e-stage-keepalive-parked', 'md3e-stage-keepalive-hidden');
      body.classList.add('md3e-stage-keepalive-animating', 'md3e-vinyl-open');
    }
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('md3e-stage-keepalive-hidden');
    }
    beginVinylTransition(expandDur + 40);
    var postCommitDone = false;
    function runPostCommitWakeups() {
      keepAliveExpandRaf = 0;
      if (postCommitDone || keepAliveCollapsed) return;
      postCommitDone = true;
      setKeepAliveVideosPaused(false);
      if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylOpening === 'function') {
        MD3E.LyricEngine.onVinylOpening();
      }
      if (MD3E.BgManager) {
        if (typeof MD3E.BgManager.flushPendingPlayerBg === 'function') {
          MD3E.BgManager.flushPendingPlayerBg();
        }
        if (typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
          MD3E.BgManager.syncAuroraAnimationState();
        }
      }
    }
    var finished = false;
    function finishExpand() {
      if (finished) return;
      finished = true;
      if (keepAliveExpandTimer !== null) {
        clearTimeout(keepAliveExpandTimer);
        keepAliveExpandTimer = null;
      }
      if (keepAliveExpandRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(keepAliveExpandRaf);
        keepAliveExpandRaf = 0;
      }
      if (keepAliveCollapsed) return;
      runPostCommitWakeups();
      cancelKeepAliveAnim();
      restoreNcmVinylShellClassesFromKeepAlive(true);
      if (document.body && document.body.classList) {
        document.body.classList.remove('md3e-stage-keepalive-animating');
      }
      endVinylTransition();
      scheduleVinylSettled(200);
    }
    if (vinyl && typeof vinyl.animate === 'function') {
      try {
        keepAliveAnim = vinyl.animate(
          [
            { transform: startTransform },
            { transform: 'translate3d(0, 0, 0)' }
          ],
          {
            duration: expandDur,
            easing: motion.easing,
            fill: 'forwards'
          }
        );
        if (keepAliveAnim) {
          keepAliveAnim.onfinish = finishExpand;
        }
      } catch (e) {
        keepAliveAnim = null;
      }
    }
    keepAliveExpandTimer = setTimeout(finishExpand, expandDur + 40);
    if (typeof requestAnimationFrame === 'function') {
      keepAliveExpandRaf = requestAnimationFrame(runPostCommitWakeups);
    } else {
      runPostCommitWakeups();
    }
  }

  function exitKeepAliveState(restoreNative) {
    clearKeepAliveTimers();
    setKeepAliveVideosPaused(false);
    keepAliveCollapsed = false;
    keepAliveParked = false;
    keepAliveShellClassesStripped = false;
    var body = document.body;
    var htmlEl = document.documentElement;
    if (body && body.classList) {
      body.classList.remove('md3e-stage-keepalive-hidden', 'md3e-stage-keepalive-parked', 'md3e-stage-keepalive-animating');
    }
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('md3e-stage-keepalive-hidden');
    }
    if (restoreNative) {
      restoreNcmVinylShellClassesFromKeepAlive(true);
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
    return rect.top <= 4 && rect.height >= ((window.innerHeight || 600) - 16);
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
        scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
      }
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    } else if (!isOpen) {
      clearVinylSettled();
    }
    if (isOpen) {
      syncVinylEffectState();
      if (!wasOpen) {
        syncAppleMusicPlayer();
        if (MD3E.BgManager && typeof MD3E.BgManager.flushPendingPlayerBg === 'function') {
          MD3E.BgManager.flushPendingPlayerBg();
        }
      }
    }
    if (isOpen !== wasOpen && MD3E.LyricEngine) {
      if (!isOpen && typeof MD3E.LyricEngine.onVinylClosing === 'function') {
        MD3E.LyricEngine.onVinylClosing();
      } else if (isOpen && peekCfg().vinylGlass) {
        if (typeof MD3E.LyricEngine.onVinylOpening === 'function') {
          MD3E.LyricEngine.onVinylOpening();
        } else if (typeof MD3E.LyricEngine.scanNow === 'function') {
          MD3E.LyricEngine.scanNow();
        }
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
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    var coverModeOn = Boolean(cfg.vinylGlass && !isRnp && currentVinylEffectKind === 'record-cover');
    if (!coverModeOn) {
      var allVinylHosts = document.querySelectorAll('[class*="VinylPageContainer_"] .vinyl, [class*="VinylPageContainer_"] [class*="VinylCoverContainer_"], #page_pc_songplay .vinyl');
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

    var vinylEl = document.querySelector('[class*="VinylPageContainer_"] .vinyl, #page_pc_songplay .vinyl');
    var coverEl = document.querySelector('[class*="VinylPageContainer_"] [class*="VinylCoverContainer_"], #page_pc_songplay [class*="VinylCoverContainer_"]');
    var vinylHost = (vinylEl && vinylEl.offsetWidth > 40 && vinylEl.offsetHeight > 40) ? vinylEl : (coverEl || vinylEl);
    if (!vinylHost) return;

    var staleHosts = document.querySelectorAll('[class*="VinylPageContainer_"] .vinyl.md3e-am-active, [class*="VinylPageContainer_"] [class*="VinylCoverContainer_"].md3e-am-active, #page_pc_songplay .vinyl.md3e-am-active');
    for (var sh = 0; sh < staleHosts.length; sh++) {
      if (staleHosts[sh] !== vinylHost) staleHosts[sh].classList.remove('md3e-am-active');
    }
    var staleStages = document.querySelectorAll('[class*="VinylPageContainer_"] .md3e-am-cover-stage, #page_pc_songplay .md3e-am-cover-stage');
    for (var ss = 0; ss < staleStages.length; ss++) {
      if (staleStages[ss].parentNode && staleStages[ss].parentNode !== vinylHost) {
        staleStages[ss].parentNode.removeChild(staleStages[ss]);
      }
    }

    vinylHost.classList.add('md3e-am-active');
    var stage = vinylHost.querySelector(':scope > .md3e-am-cover-stage') || vinylHost.querySelector('.md3e-am-cover-stage');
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
    var footer = document.querySelector('footer:not(.page-footer)');
    var hasMinibar = hasMinibarContent(footer);

    if (!hasMinibar) {
      if (lastHasMinibar && document.body &&
          (document.body.classList.contains('md3e-vinyl-transitioning') || Date.now() < vinylClosingUntil)) {
        return;
      }
      if (lastHasMinibar && footer && footer.isConnected) {
        if (playbarHideGraceTimer === null) {
          playbarHideGraceTimer = setTimeout(function () {
            playbarHideGraceTimer = null;
            var liveFooter = document.querySelector('footer:not(.page-footer)');
            if (!hasMinibarContent(liveFooter)) {
              lastHasMinibar = false;
              document.body.classList.remove('md3e-has-minibar');
            } else {
              syncPlaybarAndFab();
            }
          }, 180);
        }
        return;
      }
      if (playbarHideGraceTimer !== null) {
        clearTimeout(playbarHideGraceTimer);
        playbarHideGraceTimer = null;
      }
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
      if (playbarHideGraceTimer !== null) {
        clearTimeout(playbarHideGraceTimer);
        playbarHideGraceTimer = null;
      }
      if (!playbarRevealPending) {
        revealPlaybarSmoothly(footer);
      }
    } else {
      if (playbarHideGraceTimer !== null) {
        clearTimeout(playbarHideGraceTimer);
        playbarHideGraceTimer = null;
      }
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
      var pfCfg = peekCfg();
      if (pfCfg && pfCfg.vinylGlass) {
        tagPlayButtonInRoot(pageFooter);
      } else {
        var staleFabs = pageFooter.querySelectorAll('.md3e-play-fab');
        for (var sf = 0; sf < staleFabs.length; sf++) {
          staleFabs[sf].classList.remove('md3e-play-fab');
        }
        var staleBeams = pageFooter.querySelectorAll('.md3e-flow-beam');
        for (var sb = 0; sb < staleBeams.length; sb++) {
          if (staleBeams[sb].parentNode) staleBeams[sb].parentNode.removeChild(staleBeams[sb]);
        }
      }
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
      var footer = document.querySelector('footer:not(.page-footer)');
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
        if (keepAliveCollapsed) {
          var hCl = document.documentElement.classList;
          if (hCl && (hCl.contains('vinyl-mode') || hCl.contains('vinyl-mainpage-hidden'))) {
            stripNcmVinylShellClassesForKeepAlive(false);
          }
        }
        var footerNow = document.querySelector('footer:not(.page-footer)');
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
        captureNativeVinylMotion(vinylContainer);
        if (!cachedReduxStore) {
          var st = getReduxStore(vinylContainer);
          if (st) ensureStoreSubscription(st);
        }
        if (!vinylObserver) {
          vinylObserver = new MutationObserver(function () {
            if (!keepAliveCollapsed && document.body && isVinylOpenNow() !== document.body.classList.contains('md3e-vinyl-open')) {
              if (vinylDetectTimer !== null) {
                clearTimeout(vinylDetectTimer);
                vinylDetectTimer = null;
              }
              detectVinylOpen();
              return;
            }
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
          if (keepAliveCollapsed) return;
          if (!ev || !ev.propertyName || ev.propertyName === 'transform' || ev.propertyName === 'opacity') {
            endVinylTransition();
            detectVinylOpen();
            if (isVinylOpenNow()) {
              scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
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
        if (keepAliveCollapsed) {
          var bCl = document.body.classList;
          if (bCl && (bCl.contains('vinyl-mode') || bCl.contains('vinyl-mainpage-hidden'))) {
            stripNcmVinylShellClassesForKeepAlive(false);
          }
          return;
        }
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
            var cfg = peekCfg();
            if (!cfg.vinylGlass) return;
            for (var i = 0; i < mutations.length; i++) {
              if (hasModeSwitcherNode(mutations[i].addedNodes)) {
                syncModeDrawerStagePanel();
                setTimeout(syncModeDrawerStagePanel, 60);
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

      var store = getReduxStore(lineEl);
      var dispatch = store && typeof store.dispatch === 'function' ? store.dispatch : null;
      if (dispatch) {
        try {
          var seekSec = sec;
          var st = typeof store.getState === 'function' ? store.getState() : null;
          var ft = st && st.playing && st.playing.freeTrialInfo;
          if (ft && Number.isFinite(Number(ft.start)) && Number(ft.start) > 0) {
            seekSec = Math.max(0, sec - Number(ft.start));
          }
          dispatch({ type: 'playing/setPlayingPosition', payload: { duration: seekSec } });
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
    removeLegacyModeShieldBanner();
    syncVinylEffectState();
    detectVinylOpen();
    syncPlaybarAndFab();
    ensureFlowProgress();
    syncAppleMusicPlayer();
    syncModeDrawerStagePanel();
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
    var glareOn = Boolean(cfg.enableGlare) && cfg.motionIntensity === 'expressive';
    toggleClassIfNeeded(document.body, 'md3e-glare-enabled', glareOn);
    syncGlareListeners(glareOn);
    toggleClassIfNeeded(document.body, 'md3e-flow-enabled', Boolean(cfg.enableFlowProgress) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-morph-enabled', Boolean(cfg.enableShapeMorph) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-am-player-on', Boolean(cfg.vinylGlass));
    if (!cfg.vinylGlass && keepAliveCollapsed) {
      exitKeepAliveState(true);
      var closeBtn = findVinylCloseButton();
      if (closeBtn && typeof closeBtn.click === 'function') {
        try { closeBtn.click(); } catch (e) {}
      }
    }
    syncVinylEffectState();
    syncAppleMusicPlayer();
    syncModeDrawerStagePanel();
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

  function findVinylCloseButton() {
    return (
      document.querySelector('[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"]') ||
      document.querySelector('#page_pc_songplay [data-testid="tid_vinyl_unfold_btn"]') ||
      document.querySelector('[data-testid="tid_vinyl_unfold_btn"]') ||
      document.querySelector('[class*="VinylPageContainer_"] .page-header .left .close button') ||
      document.querySelector('[class*="VinylPageContainer_"] .page-header .close-btn') ||
      document.querySelector('#demo-close-player') ||
      document.querySelector('[class*="VinylPageContainer_"] .page-header .left .close')
    );
  }

  function findPlaybarCoverTrigger(footer) {
    if (!footer) return null;
    return (
      footer.querySelector('[data-testid="tid_btn_pc_minibar_vinyl"]') ||
      footer.querySelector('.miniVinylWrapper') ||
      footer.querySelector('#demo-mini-cover') ||
      footer.querySelector('[class*="vinylImgCls_"]')
    );
  }

  function triggerCloseVinylPage() {
    clearVinylToggleTimers();
    if (!keepAliveCollapsed && canUseKeepAliveStage()) {
      collapseKeepAliveStage();
      return;
    }
    beginVinylTransition(420);
    clearVinylSettled(true);
    var closeBtn = findVinylCloseButton();
    if (closeBtn) {
      closeBtn.click();
    } else {
      var vinylRoot = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('page_pc_songplay');
      if (vinylRoot && typeof vinylRoot.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
        try {
          vinylRoot.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
        } catch (e) {}
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          var retryBtn = findVinylCloseButton();
          if (retryBtn) retryBtn.click();
        });
      }
    }
    vinylToggleTimer1 = setTimeout(detectVinylOpen, 60);
    vinylToggleTimer2 = setTimeout(detectVinylOpen, 450);
  }

  function triggerOpenVinylPage(footer) {
    clearVinylToggleTimers();
    if (keepAliveCollapsed) {
      expandKeepAliveStage();
      return;
    }
    vinylClosingUntil = 0;
    syncVinylEffectState();
    beginVinylTransition(420);
    if (document.body) {
      document.body.classList.add('md3e-vinyl-open');
    }
    if (MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
      MD3E.LyricEngine.prepareForVinylOpen();
    }
    var coverTrigger = findPlaybarCoverTrigger(footer);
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
        if (!keepAliveCollapsed && canUseKeepAliveStage()) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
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
        var infoDown = classifyPlaybarTarget(ev.target);
        playbarDownInteractive = Boolean(infoDown.isInteractive && !infoDown.isCoverExpand);
        if (!keepAliveCollapsed && !isVinylOpenNow() && (infoDown.isCoverExpand || !infoDown.isInteractive) &&
            peekCfg().vinylGlass && MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
          MD3E.LyricEngine.prepareForVinylOpen();
        }
      }
    }, true);

    document.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape' && isVinylOpenNow()) {
        if (!keepAliveCollapsed && canUseKeepAliveStage()) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          collapseKeepAliveStage();
          return;
        }
        beginVinylTransition(420);
        clearVinylSettled(true);
      }
    }, true);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', function () {
        playbarPointerDown = null;
        playbarDownInteractive = false;
        detachPlaybarMove();
      }, { passive: true });
    }

    document.addEventListener('mouseup', function (ev) {
      var wasMoved = playbarMoved;
      var wasDownInteractive = playbarDownInteractive;
      playbarPointerDown = null;
      playbarMoved = false;
      playbarDownInteractive = false;
      detachPlaybarMove();
      if (isSyntheticPlaybarClick || ev.button !== 0 || wasMoved || wasDownInteractive) return;

      var cfg = peekCfg();
      if (!cfg.vinylGlass) return;
      var isRnp = document.body.classList.contains('rnp-lyric-page-open');
      if (isRnp || !ev.target || !ev.target.closest) return;

      var footer = ev.target.closest('footer');
      if (!footer) return;

      var info = classifyPlaybarTarget(ev.target);
      var openNow = isVinylOpenNow();
      if (info.commentBtn && (openNow || keepAliveCollapsed)) {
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
        } else if (keepAliveCollapsed || findPlaybarCoverTrigger(footer)) {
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

      var kaCfg = peekCfg();
      var kaRnp = document.body.classList.contains('rnp-lyric-page-open');
      if (kaCfg.vinylGlass && !kaRnp) {
        if (ev.target.closest('[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"], [class*="VinylPageContainer_"] .page-header .left .close, [class*="VinylPageContainer_"] .page-header .close-btn, #demo-close-player')) {
          if (!keepAliveCollapsed && canUseKeepAliveStage()) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            collapseKeepAliveStage();
            return;
          }
        }
        var coverClickTarget = ev.target.closest('footer [data-testid="tid_btn_pc_minibar_vinyl"], footer .miniVinylWrapper, footer #demo-mini-cover, footer [class*="vinylImgCls_"]');
        if (coverClickTarget) {
          if (Date.now() - lastPlaybarToggleAt < 420) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
          if (keepAliveCollapsed) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            lastPlaybarToggleAt = Date.now();
            expandKeepAliveStage();
            return;
          }
        }
      }

      if (ev.target.closest('[data-testid="tid_vinyl_unfold_btn"], [class*="VinylPageContainer_"] .close-btn, #demo-close-player')) {
        clearVinylSettled();
      }

      var effectCard = ev.target.closest('#page_pc_songplay_style_card_choose [class*="EffectCardContainer_"], [class*="ModeSwitcherSideContainer_"] [class*="EffectCardContainer_"]');
      if (effectCard) {
        var clickedKind = classifyStyleLabel(effectCard.textContent);
        if (clickedKind) {
          pendingCardClickKind = clickedKind;
          pendingCardClickAt = Date.now();
          setTimeout(function () { syncVinylEffectState(); }, 40);
          setTimeout(function () { syncVinylEffectState(); }, 180);
        }
      }

      if (ev.target.closest('[class*="DidplayModeEntryStyle"], #demo-mode-btn')) {
        setTimeout(function () { syncVinylEffectState(); syncModeDrawerStagePanel(); }, 60);
        setTimeout(function () { syncVinylEffectState(); syncModeDrawerStagePanel(); }, 240);
        setTimeout(syncModeDrawerStagePanel, 500);
      }

      var cfg = peekCfg();
      var isRnp = document.body.classList.contains('rnp-lyric-page-open');

      if (!cfg.vinylGlass || isRnp) return;

      var footer = ev.target.closest('footer');
      if (!footer) return;

      var info = classifyPlaybarTarget(ev.target);
      var openNow = isVinylOpenNow();
      if (info.commentBtn && (openNow || keepAliveCollapsed)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        if (keepAliveCollapsed) {
          expandKeepAliveStage();
        }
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

  var STAGE_CFG_KEYS = {
    vinylGlass: 1,
    appleMusicPlayer: 1,
    playerCustomBg: 1,
    playerBgMode: 1,
    playerBgBrightness: 1,
    playerBgContrast: 1,
    playerBgScrim: 1,
    language: 1
  };

  var DRAWER_CFG_KEYS = {
    lyricAmllTtml: 1,
    lyricDuetAlign: 1,
    lyricBgVocals: 1,
    lyricRomaji: 1,
    lyricShadow: 1
  };

  function hasStageCfgChange(changedKeys) {
    if (!Array.isArray(changedKeys) || !changedKeys.length) return true;
    for (var i = 0; i < changedKeys.length; i++) {
      if (STAGE_CFG_KEYS[changedKeys[i]]) return true;
    }
    return false;
  }

  function hasDrawerCfgChange(changedKeys) {
    if (!Array.isArray(changedKeys) || !changedKeys.length) return true;
    for (var i = 0; i < changedKeys.length; i++) {
      if (DRAWER_CFG_KEYS[changedKeys[i]]) return true;
    }
    return false;
  }

  function start() {
    if (started) return;
    started = true;
    installKeepAliveParkGuard();
    initCursorGlare();
    initPopupToggleGuards();
    initPlaybarVinylControls();
    initLyricClickToSeek();
    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('resize', function () {
      invalidateGlareRects();
      scheduleScan();
    }, { passive: true });

    if (MD3E.Config && typeof MD3E.Config.subscribe === 'function') {
      MD3E.Config.subscribe(function (cfg, changedKeys) {
        var stageChanged = hasStageCfgChange(changedKeys);
        var drawerChanged = stageChanged || hasDrawerCfgChange(changedKeys);
        if (stageChanged) syncVinylEffectState();
        if (drawerChanged) syncModeDrawerStagePanel();
      });
    }
    syncBodyClasses(MD3E.Config.get());
    scanDom();
    setInterval(function () {
      if (document.hidden) return;
      attachScopedObservers();
      if (keepAliveCollapsed) {
        var liveVinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
        if (!liveVinyl || liveVinyl.isConnected === false) {
          exitKeepAliveState(false);
        }
      }
      syncPlaybarAndFab();
      ensureFlowProgress();
    }, 12000);
  }

  function refreshLocale() {
    var frame = document.querySelector('.md3e-am-cover-frame');
    if (frame && MD3E.I18n && typeof MD3E.I18n.t === 'function') {
      frame.title = MD3E.I18n.t('motion.coverTitle');
    }
    syncModeDrawerStagePanel();
  }

  return {
    start: start,
    scanDom: scanDom,
    syncPlaybarAndFab: syncPlaybarAndFab,
    detectVinylOpen: detectVinylOpen,
    syncVinylEffectState: syncVinylEffectState,
    syncModeDrawerStagePanel: syncModeDrawerStagePanel,
    syncBodyClasses: syncBodyClasses,
    syncAppleMusicPlayer: syncAppleMusicPlayer,
    refreshLocale: refreshLocale,
    generateSpringKeyframes: generateSpringKeyframes,
    animateSpringScale: animateSpringScale,
    getReduxStore: getReduxStore
  };
})();
