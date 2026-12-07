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
  var MAX_TRACK_IMG_CACHE = 24;
  var trackImgCache = typeof Map !== 'undefined' ? new Map() : null;
  var nativeStageFreezeEl = null;
  var nativeStageFreezeTimer = null;
  var nativeStageWarmTimer = null;
  var nativeStageFadeTimer = null;
  var nativeStageSnapCache = null;
  var nativeStageCloseRaf = 0;
  var nativeStageReadyRaf = 0;
  var nativeStageFadingOut = false;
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

  function shouldSkipNcmWebglFrame(gl) {
    if (!gl) return false;
    if (!gl.__md3eFrameActive) {
      gl.__md3eFrameActive = true;
      if (typeof Promise === 'function') {
        Promise.resolve().then(function () {
          gl.__md3eFrameActive = false;
        });
      } else {
        gl.__md3eFrameActive = false;
      }
      if (keepAliveParked) {
        gl.__md3eSkipThisFrame = true;
      } else if ((gl.__md3eRenderedFrames || 0) >= 12) {
        var now = glarePerf();
        var isSlide = Boolean(document.body && document.body.classList.contains('md3e-vinyl-transitioning'));
        var cfgNow = peekCfg();
        var minInterval = isSlide ? 48 : (cfgNow && cfgNow.perfBoost !== false ? 28 : 0);
        if (minInterval > 0 && (now - (gl.__md3eLastRenderedAt || 0)) < minInterval) {
          gl.__md3eSkipThisFrame = true;
        } else {
          gl.__md3eSkipThisFrame = false;
          gl.__md3eLastRenderedAt = now;
          gl.__md3eRenderedFrames = (gl.__md3eRenderedFrames || 0) + 1;
        }
      } else {
        gl.__md3eSkipThisFrame = false;
        gl.__md3eLastRenderedAt = glarePerf();
        gl.__md3eRenderedFrames = (gl.__md3eRenderedFrames || 0) + 1;
      }
    }
    return Boolean(gl.__md3eSkipThisFrame);
  }

  function wrapNcmWebglContext(gl) {
    if (!gl || gl.__md3eGpuGuarded) return gl;
    gl.__md3eGpuGuarded = true;
    var methodNames = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'blitFramebuffer'];
    for (var i = 0; i < methodNames.length; i++) {
      (function (name) {
        var orig = gl[name];
        if (typeof orig !== 'function') return;
        gl[name] = function () {
          if (shouldSkipNcmWebglFrame(this)) return;
          return orig.apply(this, arguments);
        };
      })(methodNames[i]);
    }
    return gl;
  }

  function wrapNcm2dContext(ctx, canvasEl) {
    if (!ctx || ctx.__md3e2dGuarded) return ctx;
    ctx.__md3e2dGuarded = true;
    var methodNames = ['clearRect', 'drawImage', 'fillRect'];
    for (var i = 0; i < methodNames.length; i++) {
      (function (name) {
        var orig = ctx[name];
        if (typeof orig !== 'function') return;
        ctx[name] = function () {
          if (keepAliveParked && canvasEl && canvasEl.isConnected && canvasEl.closest && canvasEl.closest('[class*="VinylPageContainer_"]')) {
            return;
          }
          return orig.apply(this, arguments);
        };
      })(methodNames[i]);
    }
    return ctx;
  }

  function installWebglPreserveBufferHook() {
    try {
      if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype) return;
      var proto = HTMLCanvasElement.prototype;
      if (proto.__md3ePreserveHooked) return;
      var origGetContext = proto.getContext;
      if (typeof origGetContext !== 'function') return;
      proto.__md3ePreserveHooked = true;
      proto.getContext = function (type, attrs) {
        var isMd3eOwned = Boolean(
          (this.id && String(this.id).indexOf('md3e-') === 0) ||
          (typeof this.className === 'string' && (this.className.indexOf('md3e-') !== -1 || this.className.indexOf('md3e-stage-freeze') !== -1)) ||
          (typeof this.getAttribute === 'function' && this.getAttribute('data-md3e-internal') === '1')
        );
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
          if (!isMd3eOwned) {
            var nextAttrs = {};
            if (attrs && typeof attrs === 'object') {
              for (var k in attrs) {
                if (Object.prototype.hasOwnProperty.call(attrs, k)) {
                  nextAttrs[k] = attrs[k];
                }
              }
            }
            nextAttrs.preserveDrawingBuffer = true;
            var gl = origGetContext.call(this, type, nextAttrs);
            return wrapNcmWebglContext(gl);
          }
        } else if (type === '2d' && !isMd3eOwned) {
          var ctx2d = origGetContext.call(this, type, attrs);
          return wrapNcm2dContext(ctx2d, this);
        }
        return origGetContext.call(this, type, attrs);
      };
    } catch (e) {}
  }

  installWebglPreserveBufferHook();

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
        var curBgKey = getNativeStageBgKey();
        if (dm !== lastDisplayMode || rid !== lastResourceId) {
          if (pendingCardClickKind && (Date.now() - pendingCardClickAt) < 2500 &&
              ((rid && rid !== lastResourceId) || (dm && dm !== lastDisplayMode))) {
            recordVinylStyleKind(rid, pendingCardClickKind, dm);
            pendingCardClickKind = '';
          }
          lastDisplayMode = dm;
          lastResourceId = rid;
          syncVinylEffectState(store);
          curBgKey = getNativeStageBgKey();
          if (nativeStageSnapCache && nativeStageSnapCache.bgKey !== curBgKey) {
            nativeStageSnapCache = null;
          }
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
              if (nativeStageSnapCache && nativeStageSnapCache.bgKey === curBgKey && nativeStageSnapCache.bgCanvas) {
                nativeStageSnapCache = {
                  key: '',
                  bgKey: nativeStageSnapCache.bgKey,
                  canvas: null,
                  bgCanvas: nativeStageSnapCache.bgCanvas,
                  width: nativeStageSnapCache.width,
                  height: nativeStageSnapCache.height
                };
              } else {
                nativeStageSnapCache = null;
              }
              cancelNativeStageWarmCapture();
              if (isVinylOpenNow() && isNativePlayerBgShowing()) {
                scheduleNativeStageWarmCapture(750);
              }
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
          if (ps === 'opening' || ps === 'closing') {
            beginVinylTransition(420);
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
              if (MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
                MD3E.LyricEngine.prepareForVinylOpen();
              }
            }
            clearVinylSettled();
          }
          syncNativeStageForPageState(ps);
          detectVinylOpen();
          if ((ps === 'opening' || ps === 'opened') && wasOpenBefore &&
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
            if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onLyricDataChange === 'function') {
              MD3E.LyricEngine.onLyricDataChange();
            }
          }
        }
      } catch (e) {}
    });
  }

  function isVinylOpenNow() {
    if (keepAliveCollapsed) return false;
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
    var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
    var coverActive = Boolean(cfg.vinylGlass && cfg.appleMusicPlayer && !isRnp && nextKind === 'record-cover');
    var yieldBg = Boolean(!isRnp && nextKind === 'special-bg');
    var prevYield = document.body.classList.contains('md3e-player-native-bg-yield');
    var prevCoverActive = document.body.classList.contains('md3e-am-cover-active');

    var prevKind = currentVinylEffectKind;
    currentVinylEffectKind = nextKind;
    persistLastVinylKind(nextKind);
    if (prevKind !== nextKind) {
      nativeStageSnapCache = null;
      cancelNativeStageWarmCapture();
      clearNativeStageFreeze(0);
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
    var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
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
          '<div class="md3e-drawer-row-label"></div>' +
          '<div class="md3e-drawer-seg">' +
            '<button type="button" class="md3e-drawer-pill" data-bg="cover-mesh"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-bg="theme-bg"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-bg="native"></button>' +
          '</div>' +
          '<div class="md3e-drawer-chips">' +
            '<button type="button" class="md3e-drawer-pill" data-toggle="appleMusicPlayer"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-toggle="bgAudioReactive"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-toggle="lyricAmllTtml"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-toggle="lyricDuetAlign"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-toggle="lyricBgVocals"></button>' +
            '<button type="button" class="md3e-drawer-pill" data-toggle="lyricRomaji"></button>' +
          '</div>' +
          '<div class="md3e-drawer-slider-row">' +
            '<span class="md3e-drawer-slider-label"></span>' +
            '<input type="range" class="md3e-drawer-range" data-range="bgAudioIntensity" min="20" max="160" step="5">' +
            '<span class="md3e-drawer-slider-val"></span>' +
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
          return;
        }
        var toggleBtn = ev.target && ev.target.closest ? ev.target.closest('[data-toggle]') : null;
        if (toggleBtn) {
          var tKey = toggleBtn.getAttribute('data-toggle');
          var cur = peekCfg();
          var patch = {};
          patch[tKey] = !Boolean(cur[tKey]);
          MD3E.Config.set(patch);
        }
      });

      var rangeEl = box.querySelector('input[data-range="bgAudioIntensity"]');
      if (rangeEl) {
        rangeEl.addEventListener('input', function () {
          var v = Number(rangeEl.value);
          var valSpan = box.querySelector('.md3e-drawer-slider-val');
          if (valSpan) valSpan.textContent = v + '%';
          MD3E.Config.set({ bgAudioIntensity: v });
        });
      }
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
    var intensityVal = cfg.bgAudioIntensity != null ? Number(cfg.bgAudioIntensity) : 100;
    var nextSig = (cfg.language || '') + '|' + (drawerStageCollapsed ? 1 : 0) + '|' + (isYield ? 1 : 0) + '|' + activeBg + '|' +
      (cfg.appleMusicPlayer ? 1 : 0) + '|' + (cfg.bgAudioReactive ? 1 : 0) + '|' + (cfg.lyricAmllTtml ? 1 : 0) + '|' +
      (cfg.lyricDuetAlign !== false ? 1 : 0) + '|' + (cfg.lyricBgVocals !== false ? 1 : 0) + '|' + (cfg.lyricRomaji ? 1 : 0) + '|' +
      intensityVal + '|' + (cfg.playerCustomBg !== false ? 1 : 0);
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
    var rowLabel = box.querySelector('.md3e-drawer-row-label');
    if (rowLabel) rowLabel.textContent = drawerTr('drawerStage.bgLabel', '播放頁背景');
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
      appleMusicPlayer: { label: drawerTr('drawerStage.amCover', '大封面替換'), on: Boolean(cfg.appleMusicPlayer) },
      bgAudioReactive: { label: drawerTr('drawerStage.audioReactive', '音訊律動'), on: Boolean(cfg.bgAudioReactive) },
      lyricAmllTtml: { label: drawerTr('drawerStage.amllTtml', 'AMLL 歌詞'), on: Boolean(cfg.lyricAmllTtml) },
      lyricDuetAlign: { label: drawerTr('drawerStage.duet', '對唱分列'), on: cfg.lyricDuetAlign !== false },
      lyricBgVocals: { label: drawerTr('drawerStage.bgVocals', '和聲小字'), on: cfg.lyricBgVocals !== false },
      lyricRomaji: { label: drawerTr('drawerStage.romaji', '羅馬音'), on: Boolean(cfg.lyricRomaji) }
    };
    var tBtns = box.querySelectorAll('[data-toggle]');
    for (var ti = 0; ti < tBtns.length; ti++) {
      var tk = tBtns[ti].getAttribute('data-toggle');
      var meta = toggleMeta[tk];
      if (!meta) continue;
      tBtns[ti].textContent = meta.label;
      tBtns[ti].classList.toggle('is-active', meta.on);
    }

    var sliderRow = box.querySelector('.md3e-drawer-slider-row');
    var showSlider = Boolean(cfg.bgAudioReactive && cfg.playerCustomBg !== false);
    if (sliderRow) sliderRow.classList.toggle('is-visible', showSlider);
    var sliderLabel = box.querySelector('.md3e-drawer-slider-label');
    if (sliderLabel) sliderLabel.textContent = drawerTr('drawerStage.intensity', '律動強度');
    var rangeInput = box.querySelector('input[data-range="bgAudioIntensity"]');
    if (rangeInput && document.activeElement !== rangeInput) {
      rangeInput.value = String(intensityVal);
    }
    var valText = box.querySelector('.md3e-drawer-slider-val');
    if (valText) valText.textContent = intensityVal + '%';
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
    if (body.classList.contains('rnp-lyric-page-open') || body.classList.contains('refined-now-playing')) {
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

  function getNativeStageSnapKey() {
    return [
      currentVinylEffectKind || '',
      lastResourceId || '',
      lastAmCoverUrl || '',
      lastTrackId || ''
    ].join('|');
  }

  function getNativeStageBgKey() {
    return [
      currentVinylEffectKind || '',
      lastResourceId || ''
    ].join('|');
  }

  function storeNativeStageSnap(snap, key) {
    if (!snap || !snap.hasPixels) return;
    nativeStageSnapCache = {
      key: key || getNativeStageSnapKey(),
      bgKey: getNativeStageBgKey(),
      canvas: snap.canvas,
      bgCanvas: snap.bgCanvas || null,
      width: snap.width,
      height: snap.height
    };
  }

  function cancelNativeStageWarmCapture() {
    if (nativeStageWarmTimer !== null) {
      clearTimeout(nativeStageWarmTimer);
      nativeStageWarmTimer = null;
    }
  }

  function clearNativeStageFreeze(fadeDelayMs) {
    if (nativeStageReadyRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(nativeStageReadyRaf);
      nativeStageReadyRaf = 0;
    }
    if (nativeStageCloseRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(nativeStageCloseRaf);
      nativeStageCloseRaf = 0;
    }
    if (nativeStageFreezeTimer !== null) {
      clearTimeout(nativeStageFreezeTimer);
      nativeStageFreezeTimer = null;
    }
    if (nativeStageFadeTimer !== null) {
      clearTimeout(nativeStageFadeTimer);
      nativeStageFadeTimer = null;
    }

    function removeNow() {
      nativeStageFadingOut = false;
      var el = nativeStageFreezeEl;
      nativeStageFreezeEl = null;
      if (el && el.parentNode) {
        if (el.parentNode.classList) el.parentNode.classList.remove('md3e-has-stage-freeze', 'md3e-freeze-opening', 'md3e-freeze-closing', 'md3e-freeze-full');
        el.parentNode.removeChild(el);
      }
      var leftovers = document.querySelectorAll('.md3e-stage-freeze');
      for (var i = 0; i < leftovers.length; i++) {
        var lf = leftovers[i];
        if (lf.parentNode) {
          if (lf.parentNode.classList) lf.parentNode.classList.remove('md3e-has-stage-freeze', 'md3e-freeze-opening', 'md3e-freeze-closing', 'md3e-freeze-full');
          lf.parentNode.removeChild(lf);
        }
      }
      var looseHost = document.querySelector('[class*="VinylPageContainer_"]');
      if (looseHost && looseHost.classList) {
        looseHost.classList.remove('md3e-has-stage-freeze', 'md3e-freeze-opening', 'md3e-freeze-closing', 'md3e-freeze-full');
      }
    }

    if (!nativeStageFreezeEl) {
      removeNow();
      return;
    }
    if (typeof fadeDelayMs === 'number' && fadeDelayMs > 0) {
      nativeStageFadingOut = true;
      var targetEl = nativeStageFreezeEl;
      nativeStageFadeTimer = setTimeout(function () {
        nativeStageFadeTimer = null;
        if (targetEl && targetEl.parentNode && targetEl.parentNode.classList) {
          targetEl.parentNode.classList.remove('md3e-freeze-opening', 'md3e-freeze-closing', 'md3e-freeze-full');
        }
        nativeStageFreezeTimer = setTimeout(function () {
          nativeStageFreezeTimer = null;
          removeNow();
        }, 260);
      }, fadeDelayMs);
      return;
    }
    removeNow();
  }

  function getEffectiveOpacity(el, stopRoot) {
    var eff = 1;
    var cur = el;
    while (cur && cur !== stopRoot && cur !== document.body && cur !== document.documentElement) {
      var cs = window.getComputedStyle(cur);
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return 0;
      var op = parseFloat(cs.opacity || '1');
      if (isNaN(op) || op <= 0.02) return 0;
      eff *= op;
      if (eff <= 0.02) return 0;
      cur = cur.parentElement;
    }
    return eff;
  }

  function isExcludedStageSnapEl(el) {
    if (!el || !el.closest) return false;
    return Boolean(el.closest(
      '.page-header, .page-footer, .lyric, [class*="LyricDisplay"], [class*="LyricDefault"], ' +
      '[class*="TrackTitleContainer_"], [class*="TrackDisplayContainer_"], ' +
      '[class*="CommentTabContainer_"], [class*="CommentAreaContainer_"], ' +
      '[class*="LyricOperatorContainer_"], [class*="ModeSwitcher"], ' +
      '[class*="Avatar"], [class*="avatar"], [class*="Together"], [class*="together"], ' +
      '[class*="ListenWith"], [class*="Invite"], [class*="Badge"], [class*="Loading"], [class*="Spinner"], ' +
      '#md3e-player-bg, .md3e-stage-freeze, .md3e-am-cover-stage, .md3e-mode-drawer-stage, button'
    ));
  }

  function parseRotationRadians(transformStr) {
    if (!transformStr || transformStr === 'none') return 0;
    if (transformStr.indexOf('matrix(') === 0) {
      var parts = transformStr.slice(7, -1).split(',');
      if (parts.length >= 2) {
        var a = parseFloat(parts[0]);
        var b = parseFloat(parts[1]);
        if (!isNaN(a) && !isNaN(b)) return Math.atan2(b, a);
      }
    }
    return 0;
  }

  function extractCssUrl(bgImage) {
    if (!bgImage || bgImage === 'none') return '';
    var match = /url\(\s*["']?([^"')]+)["']?\s*\)/i.exec(bgImage);
    return match ? match[1] : '';
  }

  function findLoadedImgBySrc(url) {
    if (!url) return null;
    var imgs = document.images;
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i];
      if ((im.currentSrc === url || im.src === url) && im.complete && im.naturalWidth > 0) {
        return im;
      }
    }
    var probe = new Image();
    probe.src = url;
    if (probe.complete && probe.naturalWidth > 0) return probe;
    return null;
  }

  function drawMediaFitted(ctx, media, mw, mh, dx, dy, dw, dh, mode) {
    if (!media || !mw || !mh || !dw || !dh) return false;
    try {
      if (mode === 'contain') {
        var cScale = Math.min(dw / mw, dh / mh);
        var tw = mw * cScale;
        var th = mh * cScale;
        ctx.drawImage(media, dx + (dw - tw) / 2, dy + (dh - th) / 2, tw, th);
      } else if (mode === 'fill') {
        ctx.drawImage(media, dx, dy, dw, dh);
      } else {
        var mediaRatio = mw / mh;
        var destRatio = dw / dh;
        var sx = 0;
        var sy = 0;
        var sw = mw;
        var sh = mh;
        if (mediaRatio > destRatio) {
          sw = mh * destRatio;
          sx = (mw - sw) / 2;
        } else if (mediaRatio < destRatio) {
          sh = mw / destRatio;
          sy = (mh - sh) / 2;
        }
        ctx.drawImage(media, sx, sy, sw, sh, dx, dy, dw, dh);
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function captureNativeStageCanvas(vinyl) {
    if (!vinyl || !vinyl.getBoundingClientRect) return null;
    var vinylRect = vinyl.getBoundingClientRect();
    var vw = vinylRect.width;
    var vh = vinylRect.height;
    if (vw < 80 || vh < 80) return null;

    var scale = Math.min(1, 1280 / vw, 720 / vh);
    var cw = Math.max(2, Math.round(vw * scale));
    var ch = Math.max(2, Math.round(vh * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);

    var drawnBgMedia = 0;

    function drawNodeVisual(el, defaultFitMode, isBgPass) {
      if (!el || isExcludedStageSnapEl(el)) return;
      var rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      if (rect.right < vinylRect.left || rect.left > vinylRect.right ||
          rect.bottom < vinylRect.top || rect.top > vinylRect.bottom) {
        return;
      }
      var op = getEffectiveOpacity(el, vinyl);
      if (op <= 0.02) return;
      var cs = window.getComputedStyle(el);

      var dx = rect.left - vinylRect.left;
      var dy = rect.top - vinylRect.top;
      var dw = rect.width;
      var dh = rect.height;
      var isLargeBg = Boolean(isBgPass || (dw >= vw * 0.5 && dh >= vh * 0.5));
      var rad = parseFloat(cs.borderRadius || '0') || 0;
      var rot = parseRotationRadians(cs.transform);

      ctx.save();
      ctx.globalAlpha = op;
      if (cs.filter && cs.filter !== 'none' && 'filter' in ctx) {
        ctx.filter = cs.filter;
      }
      var blend = cs.mixBlendMode;
      if (blend === 'screen' || blend === 'lighter' || blend === 'multiply' || blend === 'overlay') {
        ctx.globalCompositeOperation = blend;
      }
      if (rot) {
        var cx = dx + dw / 2;
        var cy = dy + dh / 2;
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.translate(-cx, -cy);
      }
      if (rad > 2) {
        var r = Math.min(rad, dw / 2, dh / 2);
        ctx.beginPath();
        if (r >= Math.min(dw, dh) * 0.48 && Math.abs(dw - dh) < 4) {
          ctx.arc(dx + dw / 2, dy + dh / 2, r, 0, Math.PI * 2);
        } else {
          ctx.moveTo(dx + r, dy);
          ctx.lineTo(dx + dw - r, dy);
          ctx.quadraticCurveTo(dx + dw, dy, dx + dw, dy + r);
          ctx.lineTo(dx + dw, dy + dh - r);
          ctx.quadraticCurveTo(dx + dw, dy + dh, dx + dw - r, dy + dh);
          ctx.lineTo(dx + r, dy + dh);
          ctx.quadraticCurveTo(dx, dy + dh, dx, dy + dh - r);
          ctx.lineTo(dx, dy + r);
          ctx.quadraticCurveTo(dx, dy, dx + r, dy);
        }
        ctx.closePath();
        ctx.clip();
      }

      var bgUrl = extractCssUrl(cs.backgroundImage);
      if (bgUrl) {
        var bgImg = findLoadedImgBySrc(bgUrl);
        if (bgImg) {
          var bgFit = cs.backgroundSize === 'contain' ? 'contain' : (cs.backgroundSize === '100% 100%' ? 'fill' : 'cover');
          if (drawMediaFitted(ctx, bgImg, bgImg.naturalWidth, bgImg.naturalHeight, dx, dy, dw, dh, bgFit) && isLargeBg) {
            drawnBgMedia++;
          }
        }
      }

      var tag = el.tagName;
      if (tag === 'CANVAS') {
        if (el.width > 0 && el.height > 0) {
          try {
            ctx.drawImage(el, dx, dy, dw, dh);
            if (isLargeBg) drawnBgMedia++;
          } catch (e) {}
        }
      } else if (tag === 'VIDEO') {
        if (el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0) {
          var vFit = cs.objectFit || defaultFitMode || 'cover';
          if (drawMediaFitted(ctx, el, el.videoWidth, el.videoHeight, dx, dy, dw, dh, vFit) && isLargeBg) {
            drawnBgMedia++;
          }
        }
      } else if (tag === 'IMG') {
        if (el.complete && el.naturalWidth > 0) {
          var iFit = cs.objectFit || defaultFitMode || 'cover';
          if (drawMediaFitted(ctx, el, el.naturalWidth, el.naturalHeight, dx, dy, dw, dh, iFit) && isLargeBg) {
            drawnBgMedia++;
          }
        }
      }
      ctx.restore();
    }

    // Walk full tree cleanly: Pass 1 captures fullscreen/native bg layers, Pass 2 captures left-stage vinyl & artwork
    var allNodes = vinyl.querySelectorAll('*');
    var bgPassNodes = [];
    var fgPassNodes = [];
    for (var nIdx = 0; nIdx < allNodes.length; nIdx++) {
      var node = allNodes[nIdx];
      if (!node || isExcludedStageSnapEl(node)) continue;
      var nTag = node.tagName;
      if (nTag === 'PATH' || nTag === 'CIRCLE' || nTag === 'RECT' || nTag === 'LINE' || nTag === 'POLYGON' || nTag === 'SPAN' || nTag === 'P' || nTag === 'LI' || nTag === 'UL') {
        continue;
      }
      var isMediaTag = (nTag === 'CANVAS' || nTag === 'VIDEO' || nTag === 'IMG');
      var nCs = isMediaTag ? null : window.getComputedStyle(node);
      var hasCssBg = Boolean(!isMediaTag && nCs && nCs.backgroundImage && nCs.backgroundImage !== 'none');
      if (!isMediaTag && !hasCssBg) continue;
      var nRect = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
      var parentCls = (node.parentElement && typeof node.parentElement.className === 'string') ? node.parentElement.className : '';
      var nodeCls = (typeof node.className === 'string') ? node.className : '';
      var isDirectCoverBgChild = parentCls.indexOf('CoverBackgroundContainer_') !== -1 && nodeCls.indexOf('ClassicPageContainer_') === -1;
      var inBgContainer = Boolean(
        isDirectCoverBgChild ||
        (node.closest && node.closest('[class*="BgContainer_"], [class*="EffectBackground"]'))
      );
      var coversStage = Boolean(nRect && nRect.width >= vw * 0.55 && nRect.height >= vh * 0.55);
      if (inBgContainer || coversStage) {
        bgPassNodes.push(node);
      } else {
        var isStageArtwork = Boolean(node.closest && node.closest(
          '.vinyl, [class*="VinylCoverContainer_"], [class*="Disc"], [class*="Needle"], [class*="AlbumCover"]'
        ));
        if (isStageArtwork && nRect && nRect.width >= 64 && nRect.height >= 64) {
          fgPassNodes.push(node);
        }
      }
    }
    for (var i = 0; i < bgPassNodes.length; i++) {
      drawNodeVisual(bgPassNodes[i], 'cover', true);
    }
    var bgCanvas = document.createElement('canvas');
    bgCanvas.width = cw;
    bgCanvas.height = ch;
    var bgCtx = bgCanvas.getContext('2d');
    if (bgCtx) {
      try {
        bgCtx.drawImage(canvas, 0, 0);
      } catch (e) {}
    }
    for (var j = 0; j < fgPassNodes.length; j++) {
      var fn = fgPassNodes[j];
      var fTag = fn.tagName;
      drawNodeVisual(fn, (fTag === 'IMG' || fTag === 'CANVAS' || fTag === 'VIDEO') ? 'contain' : 'cover', false);
    }

    // Verify rendered canvas actually has non-flat artwork/pixels (catch blank WebGL backbuffer or teal slab)
    var hasPixels = false;
    var tainted = false;
    var minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
    var anyAlpha = false;
    var coords = [0.2, 0.5, 0.8];
    try {
      for (var pyi = 0; pyi < coords.length; pyi++) {
        for (var pxi = 0; pxi < coords.length; pxi++) {
          var px = Math.min(cw - 1, Math.max(0, Math.floor(cw * coords[pxi])));
          var py = Math.min(ch - 1, Math.max(0, Math.floor(ch * coords[pyi])));
          var d = ctx.getImageData(px, py, 1, 1).data;
          if (d[3] > 8) {
            anyAlpha = true;
            if (d[0] < minR) minR = d[0];
            if (d[0] > maxR) maxR = d[0];
            if (d[1] < minG) minG = d[1];
            if (d[1] > maxG) maxG = d[1];
            if (d[2] < minB) minB = d[2];
            if (d[2] > maxB) maxB = d[2];
          }
        }
      }
    } catch (e) {
      tainted = true;
    }

    if (tainted) {
      hasPixels = drawnBgMedia > 0;
    } else if (anyAlpha) {
      var variance = Math.max(maxR - minR, maxG - minG, maxB - minB);
      hasPixels = variance >= 6;
    }

    if (hasPixels) {
      var coverBgHost = vinyl.querySelector ? vinyl.querySelector('[class*="CoverBackgroundContainer_"]') : null;
      var coverBgCs = coverBgHost ? window.getComputedStyle(coverBgHost) : null;
      var vinylCs = window.getComputedStyle(vinyl);
      var coverBgColor = coverBgCs && coverBgCs.backgroundColor;
      var vinylBgColor = vinylCs && vinylCs.backgroundColor;
      var baseBg = (coverBgColor && coverBgColor !== 'rgba(0, 0, 0, 0)' && coverBgColor !== 'transparent')
        ? coverBgColor
        : vinylBgColor;
      if (baseBg && baseBg !== 'rgba(0, 0, 0, 0)' && baseBg !== 'transparent') {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = baseBg;
        ctx.fillRect(0, 0, vw, vh);
        ctx.restore();
        if (bgCtx) {
          bgCtx.save();
          bgCtx.globalCompositeOperation = 'destination-over';
          bgCtx.fillStyle = baseBg;
          bgCtx.fillRect(0, 0, cw, ch);
          bgCtx.restore();
        }
      }
    }

    return {
      canvas: canvas,
      bgCanvas: bgCanvas,
      width: cw,
      height: ch,
      hasPixels: hasPixels
    };
  }

  function mountNativeStageFreeze(vinyl, sourceCanvas, phase, isFullSnap) {
    if (!vinyl || !sourceCanvas) return null;
    if (nativeStageFreezeEl && nativeStageFreezeEl.isConnected && nativeStageFreezeEl.parentNode === vinyl &&
        !nativeStageFadingOut && phase === 'opening' && vinyl.classList.contains('md3e-freeze-opening')) {
      return nativeStageFreezeEl;
    }
    nativeStageFadingOut = false;
    clearNativeStageFreeze(0);
    var freezeCanvas = document.createElement('canvas');
    freezeCanvas.className = 'md3e-stage-freeze';
    freezeCanvas.width = sourceCanvas.width;
    freezeCanvas.height = sourceCanvas.height;
    var fCtx = freezeCanvas.getContext('2d');
    if (!fCtx) return null;
    try {
      fCtx.drawImage(sourceCanvas, 0, 0);
    } catch (e) {
      return null;
    }
    vinyl.classList.add('md3e-has-stage-freeze');
    vinyl.classList.remove('md3e-freeze-opening', 'md3e-freeze-closing', 'md3e-freeze-full');
    if (isFullSnap !== false) {
      vinyl.classList.add('md3e-freeze-full');
    }
    if (phase === 'opening') {
      vinyl.classList.add('md3e-freeze-opening');
    } else if (phase === 'closing') {
      vinyl.classList.add('md3e-freeze-closing');
    }
    if (vinyl.firstChild && typeof vinyl.insertBefore === 'function') {
      vinyl.insertBefore(freezeCanvas, vinyl.firstChild);
    } else {
      vinyl.appendChild(freezeCanvas);
    }
    nativeStageFreezeEl = freezeCanvas;
    nativeStageFreezeTimer = setTimeout(function () {
      nativeStageFreezeTimer = null;
      clearNativeStageFreeze(0);
    }, 2000);
    return freezeCanvas;
  }

  function isLiveNativeStageReady(vinyl) {
    if (!vinyl || !vinyl.querySelectorAll || !vinyl.getBoundingClientRect) return false;
    var vinylRect = vinyl.getBoundingClientRect();
    if (vinylRect.width < 120 || vinylRect.height < 120) return false;

    function probeMediaHasArtwork(el) {
      try {
        var probeCanvas = document.createElement('canvas');
        probeCanvas.width = 6;
        probeCanvas.height = 6;
        var pCtx = probeCanvas.getContext('2d');
        if (!pCtx) return false;
        pCtx.drawImage(el, 0, 0, 6, 6);
        try {
          var imgData = pCtx.getImageData(0, 0, 6, 6).data;
          var opaqueCount = 0;
          var minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
          for (var p = 0; p < imgData.length; p += 4) {
            if (imgData[p + 3] > 8) {
              opaqueCount++;
              var r = imgData[p];
              var g = imgData[p + 1];
              var b = imgData[p + 2];
              if (r < minR) minR = r;
              if (r > maxR) maxR = r;
              if (g < minG) minG = g;
              if (g > maxG) maxG = g;
              if (b < minB) minB = b;
              if (b > maxB) maxB = b;
            }
          }
          if (opaqueCount >= 18) {
            var variance = Math.max(maxR - minR, maxG - minG, maxB - minB);
            return variance >= 16;
          }
        } catch (secErr) {
          return true;
        }
      } catch (e) {}
      return false;
    }

    var largeCanvases = [];
    var largeVideos = [];
    var largeImgs = [];
    var media = vinyl.querySelectorAll('canvas, video, img');
    for (var i = 0; i < media.length; i++) {
      var el = media[i];
      if (!el || (el.classList && el.classList.contains('md3e-stage-freeze')) || isExcludedStageSnapEl(el)) continue;
      var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!rect || rect.width < vinylRect.width * 0.55 || rect.height < vinylRect.height * 0.55) continue;
      var elCs = window.getComputedStyle(el);
      if (!elCs || elCs.display === 'none' || elCs.visibility === 'hidden') continue;
      var tag = el.tagName;
      if (tag === 'CANVAS') {
        largeCanvases.push(el);
      } else if (tag === 'VIDEO') {
        largeVideos.push(el);
      } else if (tag === 'IMG') {
        largeImgs.push(el);
      }
    }

    if (largeCanvases.length > 0) {
      for (var c = 0; c < largeCanvases.length; c++) {
        var cv = largeCanvases[c];
        if (cv.width > 0 && cv.height > 0 && probeMediaHasArtwork(cv)) return true;
      }
      return false;
    }
    if (largeVideos.length > 0) {
      for (var v = 0; v < largeVideos.length; v++) {
        var vd = largeVideos[v];
        if (vd.readyState >= 2 && vd.videoWidth > 0 && probeMediaHasArtwork(vd)) return true;
      }
      return false;
    }
    if (largeImgs.length > 0) {
      for (var m = 0; m < largeImgs.length; m++) {
        var im = largeImgs[m];
        if (im.complete && im.naturalWidth > 0 && probeMediaHasArtwork(im)) return true;
      }
      return false;
    }
    return false;
  }

  function waitForNativeStageReadyAndClear(maxWaitMs) {
    if (nativeStageReadyRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(nativeStageReadyRaf);
      nativeStageReadyRaf = 0;
    }
    if (!nativeStageFreezeEl || nativeStageFadingOut) return;
    var startAt = Date.now();
    var limit = typeof maxWaitMs === 'number' ? maxWaitMs : 1500;
    var readyStreak = 0;
    function checkFrame() {
      nativeStageReadyRaf = 0;
      if (!nativeStageFreezeEl || nativeStageFadingOut) return;
      var elapsed = Date.now() - startAt;
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (elapsed >= 120) {
        if (isLiveNativeStageReady(vinyl)) readyStreak++;
        else readyStreak = 0;
      }
      if (elapsed >= limit || readyStreak >= 2) {
        clearNativeStageFreeze(16);
        return;
      }
      if (typeof requestAnimationFrame === 'function') {
        nativeStageReadyRaf = requestAnimationFrame(checkFrame);
      } else {
        clearNativeStageFreeze(16);
      }
    }
    if (typeof requestAnimationFrame === 'function') {
      nativeStageReadyRaf = requestAnimationFrame(checkFrame);
    } else {
      clearNativeStageFreeze(16);
    }
  }

  function scheduleNativeStageWarmCapture(delayMs) {
    try {
      cancelNativeStageWarmCapture();
      if (!isVinylOpenNow() || !isNativePlayerBgShowing()) return;
      nativeStageWarmTimer = setTimeout(function () {
        nativeStageWarmTimer = null;
        try {
          if (!isVinylOpenNow() || !isNativePlayerBgShowing()) return;
          var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
          var snap = captureNativeStageCanvas(vinyl);
          storeNativeStageSnap(snap, getNativeStageSnapKey());
        } catch (e) {}
      }, typeof delayMs === 'number' ? delayMs : 650);
    } catch (e) {}
  }

  function freezeNativeStageForClose(allowRetry) {
    try {
      cancelNativeStageWarmCapture();
      if (!isNativePlayerBgShowing()) return;
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (!vinyl) return;

      var key = getNativeStageSnapKey();
      var snap = captureNativeStageCanvas(vinyl);
      if (snap && snap.hasPixels) {
        storeNativeStageSnap(snap, key);
        mountNativeStageFreeze(vinyl, snap.canvas, 'closing', true);
        return;
      }

      if (nativeStageSnapCache && nativeStageSnapCache.key === key && nativeStageSnapCache.canvas) {
        mountNativeStageFreeze(vinyl, nativeStageSnapCache.canvas, 'closing', true);
        return;
      }
      if (nativeStageSnapCache && nativeStageSnapCache.bgKey === getNativeStageBgKey() && nativeStageSnapCache.bgCanvas) {
        mountNativeStageFreeze(vinyl, nativeStageSnapCache.bgCanvas, 'closing', false);
        return;
      }

      if (allowRetry !== false && typeof requestAnimationFrame === 'function') {
        if (nativeStageCloseRaf && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(nativeStageCloseRaf);
        }
        nativeStageCloseRaf = requestAnimationFrame(function () {
          nativeStageCloseRaf = 0;
          freezeNativeStageForClose(false);
        });
      }
    } catch (e) {}
  }

  function syncNativeStageForPageState(ps) {
    if (ps === 'opened') {
      if (isNativePlayerBgShowing()) {
        waitForNativeStageReadyAndClear(1500);
        scheduleNativeStageWarmCapture(650);
      } else {
        clearNativeStageFreeze(0);
      }
    } else if (ps === 'closing') {
      cancelNativeStageWarmCapture();
      if (!nativeStageFreezeEl || !nativeStageFreezeEl.isConnected) {
        freezeNativeStageForClose();
      }
    } else if (ps === 'opening') {
      showNativeStageFreezeForOpen();
    } else if (ps === 'closed') {
      clearNativeStageFreeze(0);
    }
  }

  function showNativeStageFreezeForOpen() {
    try {
      if (!isNativePlayerBgShowing()) return;
      if (!nativeStageSnapCache) return;
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (!vinyl) return;
      if (nativeStageSnapCache.key === getNativeStageSnapKey() && nativeStageSnapCache.canvas) {
        mountNativeStageFreeze(vinyl, nativeStageSnapCache.canvas, 'opening', true);
      } else if (nativeStageSnapCache.bgKey === getNativeStageBgKey() && nativeStageSnapCache.bgCanvas) {
        mountNativeStageFreeze(vinyl, nativeStageSnapCache.bgCanvas, 'opening', false);
      }
    } catch (e) {}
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
    if (htmlEl && htmlEl.classList) {
      if (saveFlags) {
        keepAliveSavedHtmlVinylMode = htmlEl.classList.contains('vinyl-mode');
        keepAliveSavedHtmlMainHidden = htmlEl.classList.contains('vinyl-mainpage-hidden');
      }
      htmlEl.classList.remove('vinyl-mode', 'vinyl-mainpage-hidden');
    }
    if (bodyEl && bodyEl.classList) {
      if (saveFlags) {
        keepAliveSavedBodyVinylMode = bodyEl.classList.contains('vinyl-mode');
        keepAliveSavedBodyMainHidden = bodyEl.classList.contains('vinyl-mainpage-hidden');
      }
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
  }

  function canUseKeepAliveStage() {
    var cfg = peekCfg();
    var body = document.body;
    if (!cfg || !cfg.vinylGlass || !body) return false;
    if (body.classList.contains('rnp-lyric-page-open') || body.classList.contains('refined-now-playing')) {
      return false;
    }
    if (currentVinylEffectKind !== 'special-bg') return false;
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
    var startY = 0;
    if (vinyl && typeof vinyl.getBoundingClientRect === 'function') {
      var curRect = vinyl.getBoundingClientRect();
      var vh = window.innerHeight || 720;
      startY = Math.max(0, Math.min(vh, Math.round(curRect.top || 0)));
    }
    clearKeepAliveTimers();
    clearNativeStageFreeze(0);
    cancelNativeStageWarmCapture();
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
    beginVinylTransition(420);
    clearVinylSettled(true);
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
        document.body.classList.remove('md3e-stage-keepalive-animating');
      }
      cancelKeepAliveAnim();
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
            duration: 380,
            easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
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
    keepAliveParkTimer = setTimeout(finishCollapse, 410);
  }

  function expandKeepAliveStage() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    var startTransform = 'translate3d(0, 100%, 0)';
    if (!keepAliveParked && vinyl && typeof vinyl.getBoundingClientRect === 'function') {
      var curRect = vinyl.getBoundingClientRect();
      var vh = window.innerHeight || 720;
      var curY = Math.max(0, Math.min(vh, Math.round(curRect.top || 0)));
      startTransform = 'translate3d(0, ' + curY + 'px, 0)';
    }
    clearKeepAliveTimers();
    keepAliveCollapsed = false;
    keepAliveParked = false;
    setKeepAliveVideosPaused(false);
    if (MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
      MD3E.LyricEngine.prepareForVinylOpen();
    }
    var body = document.body;
    var htmlEl = document.documentElement;
    if (body && body.classList) {
      body.classList.remove('md3e-stage-keepalive-parked', 'md3e-stage-keepalive-hidden');
      body.classList.add('md3e-stage-keepalive-animating', 'md3e-vinyl-open');
    }
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('md3e-stage-keepalive-hidden');
    }
    restoreNcmVinylShellClassesFromKeepAlive(false);
    beginVinylTransition(420);
    if (MD3E.LyricEngine) {
      if (typeof MD3E.LyricEngine.onVinylOpening === 'function') {
        MD3E.LyricEngine.onVinylOpening();
      }
      if (typeof MD3E.LyricEngine.scanNow === 'function') {
        MD3E.LyricEngine.scanNow();
      }
    }
    if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
      MD3E.BgManager.syncAuroraAnimationState();
    }
    var finished = false;
    function finishExpand() {
      if (finished) return;
      finished = true;
      if (keepAliveExpandTimer !== null) {
        clearTimeout(keepAliveExpandTimer);
        keepAliveExpandTimer = null;
      }
      if (keepAliveCollapsed) return;
      if (document.body && document.body.classList) {
        document.body.classList.remove('md3e-stage-keepalive-animating');
      }
      cancelKeepAliveAnim();
      restoreNcmVinylShellClassesFromKeepAlive(true);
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
            duration: 380,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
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
    keepAliveExpandTimer = setTimeout(finishExpand, 410);
  }

  function exitKeepAliveState(restoreNative) {
    clearKeepAliveTimers();
    setKeepAliveVideosPaused(false);
    keepAliveCollapsed = false;
    keepAliveParked = false;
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
      if (targetUrl !== lastAmCoverUrl) {
        nativeStageSnapCache = null;
        cancelNativeStageWarmCapture();
        if (isVinylOpenNow() && isNativePlayerBgShowing()) {
          scheduleNativeStageWarmCapture(750);
        }
      }
      lastAmCoverUrl = targetUrl;
    }

    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
    var coverModeOn = Boolean(cfg.vinylGlass && cfg.appleMusicPlayer && !isRnp && currentVinylEffectKind === 'record-cover');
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
    var footer = document.querySelector('footer');
    var hasMinibar = hasMinibarContent(footer);

    if (!hasMinibar) {
      if (lastHasMinibar && footer && footer.isConnected) {
        if (playbarHideGraceTimer === null) {
          playbarHideGraceTimer = setTimeout(function () {
            playbarHideGraceTimer = null;
            var liveFooter = document.querySelector('footer');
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
        if (keepAliveCollapsed) {
          var hCl = document.documentElement.classList;
          if (hCl && (hCl.contains('vinyl-mode') || hCl.contains('vinyl-mainpage-hidden'))) {
            stripNcmVinylShellClassesForKeepAlive(false);
          }
        }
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
          if (keepAliveCollapsed) return;
          if (!ev || !ev.propertyName || ev.propertyName === 'transform' || ev.propertyName === 'opacity') {
            endVinylTransition();
            detectVinylOpen();
            if (isVinylOpenNow()) {
              scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
              if (isNativePlayerBgShowing()) {
                waitForNativeStageReadyAndClear(1500);
                scheduleNativeStageWarmCapture(650);
              } else {
                clearNativeStageFreeze(0);
              }
            } else {
              clearVinylSettled();
              clearNativeStageFreeze(0);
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
    toggleClassIfNeeded(document.body, 'md3e-glare-enabled', Boolean(cfg.enableGlare) && cfg.motionIntensity === 'expressive');
    toggleClassIfNeeded(document.body, 'md3e-flow-enabled', Boolean(cfg.enableFlowProgress) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-morph-enabled', Boolean(cfg.enableShapeMorph) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-am-player-on', Boolean(cfg.vinylGlass && cfg.appleMusicPlayer));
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
    freezeNativeStageForClose();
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
    showNativeStageFreezeForOpen();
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
        freezeNativeStageForClose();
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
        } else if (isVinylOpenNow() && isNativePlayerBgShowing() && !canUseKeepAliveStage()) {
          try {
            var downInfo = classifyPlaybarTarget(ev.target);
            if (downInfo.isCoverExpand || !downInfo.isInteractive) {
              var downVinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
              var downSnap = captureNativeStageCanvas(downVinyl);
              storeNativeStageSnap(downSnap, getNativeStageSnapKey());
            }
          } catch (e) {}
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
        freezeNativeStageForClose();
        beginVinylTransition(420);
        clearVinylSettled(true);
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
      var kaRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');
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
        if (keepAliveCollapsed && ev.target.closest('footer [data-testid="tid_btn_pc_minibar_vinyl"], footer .miniVinylWrapper, footer #demo-mini-cover, footer [class*="vinylImgCls_"]')) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          lastPlaybarToggleAt = Date.now();
          expandKeepAliveStage();
          return;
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
      var isRnp = document.body.classList.contains('rnp-lyric-page-open') || document.body.classList.contains('refined-now-playing');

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
    installWebglPreserveBufferHook();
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

    if (MD3E.Config && typeof MD3E.Config.subscribe === 'function') {
      MD3E.Config.subscribe(function () {
        syncVinylEffectState();
        syncModeDrawerStagePanel();
      });
    }
    syncBodyClasses(MD3E.Config.get());
    scanDom();
    setInterval(function () {
      if (document.hidden) return;
      attachScopedObservers();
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
