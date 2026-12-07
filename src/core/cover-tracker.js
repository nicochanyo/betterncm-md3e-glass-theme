/* ==========================================================================
   Cover & Playback Tracker — Scoped Observers for NCM v3 Cover, Play & Mode
   ========================================================================== */

MD3E.CoverTracker = (function () {
  var COVER_SELECTORS = [
    'footer [class*="vinylImgCls_"] img',
    'footer .miniVinylWrapper img',
    '#page_pc_mini_bar img',
    '[class*="VinylPageContainer_"] .vinyl img:not(.md3e-am-cover-img)',
    '#VINYL_COVER_ELEMENT_ID img',
    '.cover-container-rotate img',
    '.cover-area img',
    '[class*="TrackInfoContainer_"] img',
    'footer img'
  ];

  var lastCoverSrc = '';
  var lastHighResCover = '';
  var lastCoverImgEl = null;
  var lastCoverRgb = null;
  var lastCoverAccents = null;
  var MAX_COVER_RGB_CACHE = 48;
  var coverRgbCache = typeof Map !== 'undefined' ? new Map() : null;
  var lastPlaying = null;
  var lastNativeMode = null;
  var lastHtmlStyleAttr = '';
  var scanTimer = null;
  var rgbExtractTimer = null;
  var observedFooter = null;
  var footerObserver = null;
  var observedVinyl = null;
  var vinylObserver = null;

  var callbacks = {
    onCoverChange: null,
    onPlayStateChange: null,
    onNativeModeChange: null,
    onNativeStyleChange: null
  };

  function toHighResCoverUrl(src) {
    if (!src) return '';
    if (src.startsWith('blob:') || src.startsWith('data:')) return src;
    var clean = src;
    if (clean.indexOf('orpheus://cache/?') === 0) {
      var unwrapped = clean.slice('orpheus://cache/?'.length);
      if (unwrapped.indexOf('http://') === 0 || unwrapped.indexOf('https://') === 0) {
        clean = unwrapped;
      }
    }
    var hasParam = /([?&])(param|thumbnail|resize)=\d+y\d+/i.test(clean);
    clean = clean
      .replace(/([?&])param=\d+y\d+/gi, '$1param=800y800')
      .replace(/([?&])thumbnail=\d+y\d+/gi, '$1thumbnail=800y800')
      .replace(/([?&])resize=\d+y\d+/gi, '$1resize=800y800');
    if (!hasParam && /music\.126\.net/i.test(clean)) {
      clean += (clean.indexOf('?') === -1 ? '?' : '&') + 'param=800y800';
    }
    return clean;
  }

  function findActiveCoverImg() {
    var fallback = null;
    for (var i = 0; i < COVER_SELECTORS.length; i++) {
      var imgs = document.querySelectorAll(COVER_SELECTORS[i]);
      for (var j = 0; j < imgs.length; j++) {
        var img = imgs[j];
        if (!img || !img.src) continue;
        if (!img.src.startsWith('http') && !img.src.startsWith('orpheus://') && !img.src.startsWith('blob:') && !img.src.startsWith('data:')) {
          continue;
        }
        if (i < 8) return img;
        if (img.naturalWidth >= 24 || img.width >= 24) {
          if (!fallback) fallback = img;
          continue;
        }
        var rect = img.getBoundingClientRect();
        if (!fallback && rect.width >= 24 && rect.height >= 24) fallback = img;
      }
    }
    return fallback;
  }

  function detectPlayingState() {
    if (document.body.classList.contains('md3e-demo-playing')) return true;
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var pl = store && typeof store.getState === 'function' ? store.getState().playing : null;
        if (pl && typeof pl.playingState === 'number') {
          return pl.playingState === 2;
        }
      } catch (e) {}
    }
    var footer = document.querySelector('footer, #page_pc_mini_bar');
    if (!footer) return false;
    var pauseBtn = footer.querySelector(
      '#btn_pc_minibar_play.play-pause-btn, [data-testid="tid_playbar_play_btn"].play-pause-btn, button[title^="暂停"], button[title^="暫停"], [title^="暂停"], [title^="暫停"], [aria-label="暂停"], [aria-label="Pause"], [data-testid="tid_pause_btn"], .cmd-icon-pause'
    );
    if (pauseBtn) return true;
    var playBtn = footer.querySelector(
      'button[title^="播放"], [title^="播放"], [aria-label="播放"], [aria-label="Play"], [data-testid="tid_play_btn"], .cmd-icon-play'
    );
    if (playBtn) return false;
    return Boolean(lastPlaying);
  }

  function detectNativeThemeMode() {
    var styleAttr = document.documentElement.getAttribute('style') || '';
    var m = styleAttr.match(/--colorBackground:\s*rgba?\(([^)]+)\)/);
    if (m) {
      var parts = m[1].split(',').map(function (s) { return parseFloat(s); });
      if (parts.length >= 3 && !isNaN(parts[0])) {
        var lum = (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) / 255;
        return lum > 0.5 ? 'light' : 'dark';
      }
    }
    try {
      var curTheme = typeof localStorage !== 'undefined' && localStorage.getItem('currentTheme');
      if (curTheme === 'dark' || curTheme === 'customskin' || curTheme === 'transparentglass') {
        return 'dark';
      }
      if (curTheme === 'light' || curTheme === 'red') {
        return 'light';
      }
    } catch (e) {}
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  }

  function isIgnoredMutationTarget(t) {
    return Boolean(
      t && t.closest &&
      t.closest('.md3e-yrc-line, .lyric, [class*="LyricDisplay"], [class*="LyricOperatorContainer_"], .slider-default, [class*="StyledSliderContainer_"], .md3e-flow-beam, [class*="Time_"], [class*="Duration_"], .time, [class*="CommentTabContainer_"], [class*="CommentAreaContainer_"], .CommentCardWrapper_ck1ls5x, [class*="SimilarSongsCardContainer_"], [class*="IncludeSongCardContainer_"], [class*="BaiKeCardContainer_"]')
    );
  }

  function hasRelevantNodeInList(list, includeButtons) {
    if (!list || !list.length) return false;
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.tagName === 'IMG') return true;
      if (includeButtons && n.tagName === 'BUTTON') return true;
      if (n.querySelector && n.querySelector(includeButtons ? 'img, button' : 'img')) return true;
    }
    return false;
  }

  function hasRelevantCoverMutation(mutations, isVinyl) {
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      var t = m.target;
      if (!t || t.nodeType !== 1 || isIgnoredMutationTarget(t)) continue;
      if (m.type === 'attributes') {
        if (t.tagName === 'IMG' && m.attributeName === 'src') return true;
        if (!isVinyl && (m.attributeName === 'class' || m.attributeName === 'title' || m.attributeName === 'aria-label')) {
          if (t.tagName === 'BUTTON' || t.id === 'btn_pc_minibar_play' ||
              (t.closest && t.closest('#btn_pc_minibar_play, [data-testid*="play"], .cmd-icon, button'))) {
            return true;
          }
        }
      } else if (m.type === 'childList') {
        if (hasRelevantNodeInList(m.addedNodes, !isVinyl) || hasRelevantNodeInList(m.removedNodes, !isVinyl)) {
          return true;
        }
      }
    }
    return false;
  }

  function attachFooterObserver() {
    if (!observedFooter || !observedFooter.isConnected) {
      var target = document.querySelector('footer') || document.querySelector('#page_pc_mini_bar');
      if (target && target !== observedFooter) {
        observedFooter = target;
        if (!footerObserver) {
          footerObserver = new MutationObserver(function (mutations) {
            if (hasRelevantCoverMutation(mutations, false)) scheduleScan();
          });
        } else {
          footerObserver.disconnect();
        }
        footerObserver.observe(target, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['src', 'title', 'aria-label', 'class']
        });
      }
    }

    if (!observedVinyl || !observedVinyl.isConnected) {
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (vinyl && vinyl !== observedVinyl) {
        observedVinyl = vinyl;
        if (!vinylObserver) {
          vinylObserver = new MutationObserver(function (mutations) {
            if (hasRelevantCoverMutation(mutations, true)) scheduleScan();
          });
        } else {
          vinylObserver.disconnect();
        }
        vinylObserver.observe(vinyl, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['src']
        });
      }
    }
  }

  function cacheCoverRgb(src, entry) {
    if (!coverRgbCache || !src || !entry) return;
    if (coverRgbCache.has(src)) {
      coverRgbCache.delete(src);
    } else if (coverRgbCache.size >= MAX_COVER_RGB_CACHE) {
      var oldest = coverRgbCache.keys().next().value;
      coverRgbCache.delete(oldest);
    }
    coverRgbCache.set(src, entry);
  }

  function cancelRgbExtract() {
    if (rgbExtractTimer !== null) {
      if (typeof cancelIdleCallback === 'function' && rgbExtractTimer.idle) {
        cancelIdleCallback(rgbExtractTimer.id);
      } else {
        clearTimeout(rgbExtractTimer.id);
      }
      rgbExtractTimer = null;
    }
  }

  function scheduleRgbExtract(imgEl, src) {
    cancelRgbExtract();
    if (!imgEl || !src) return;
    var run = function () {
      rgbExtractTimer = null;
      if (lastCoverSrc !== src) return;
      if (!imgEl.complete || !(imgEl.naturalWidth > 0)) return;
      var pal = (typeof MD3E.ColorEngine.extractCoverPaletteFromImage === 'function')
        ? MD3E.ColorEngine.extractCoverPaletteFromImage(imgEl)
        : null;
      var rgb = pal ? pal.dominant : MD3E.ColorEngine.extractDominantColorFromImage(imgEl);
      var accents = pal && Array.isArray(pal.accents) ? pal.accents : (rgb ? [rgb] : null);
      if (rgb && lastCoverSrc === src) {
        lastCoverRgb = rgb;
        lastCoverAccents = accents;
        cacheCoverRgb(src, { rgb: rgb, accents: accents });
        if (typeof callbacks.onCoverChange === 'function') {
          callbacks.onCoverChange({
            src: lastCoverSrc,
            highResUrl: lastHighResCover,
            imgEl: imgEl,
            dominantRgb: rgb,
            coverAccents: accents,
            paletteOnly: true
          });
        }
      }
    };
    if (typeof requestIdleCallback === 'function') {
      rgbExtractTimer = { idle: true, id: requestIdleCallback(run, { timeout: 220 }) };
    } else {
      rgbExtractTimer = { idle: false, id: setTimeout(run, 160) };
    }
  }

  function scanNow() {
    attachFooterObserver();

    var isPlaying = detectPlayingState();
    if (isPlaying !== lastPlaying) {
      lastPlaying = isPlaying;
      if (document.body.classList.contains('md3e-is-playing') !== Boolean(isPlaying)) {
        document.body.classList.toggle('md3e-is-playing', isPlaying);
      }
      if (typeof callbacks.onPlayStateChange === 'function') {
        callbacks.onPlayStateChange(isPlaying);
      }
    }

    var nativeMode = detectNativeThemeMode();
    var modeChanged = nativeMode !== lastNativeMode;
    if (modeChanged) {
      lastNativeMode = nativeMode;
      if (typeof callbacks.onNativeModeChange === 'function') {
        callbacks.onNativeModeChange(nativeMode);
      }
    }

    var htmlStyleAttr = (document.documentElement.getAttribute('style') || '')
      .replace(/--md3e-[^:;]+:\s*[^;]*;?/g, '')
      .trim();
    if (htmlStyleAttr !== lastHtmlStyleAttr) {
      var hadPrevStyle = lastHtmlStyleAttr !== '';
      lastHtmlStyleAttr = htmlStyleAttr;
      if (hadPrevStyle && !modeChanged && typeof callbacks.onNativeStyleChange === 'function') {
        callbacks.onNativeStyleChange(nativeMode);
      }
    }

    var img = findActiveCoverImg();
    if (img && img.src && img.src !== lastCoverSrc) {
      var nextSrc = img.src;
      lastCoverSrc = nextSrc;
      lastHighResCover = toHighResCoverUrl(nextSrc);
      lastCoverImgEl = img;
      cancelRgbExtract();

      var cachedEntry = coverRgbCache && coverRgbCache.get(nextSrc);
      var cachedRgb = cachedEntry ? (Array.isArray(cachedEntry) ? cachedEntry : cachedEntry.rgb) : null;
      var cachedAccents = (cachedEntry && !Array.isArray(cachedEntry)) ? cachedEntry.accents : (cachedRgb ? [cachedRgb] : null);
      if (cachedRgb) {
        lastCoverRgb = cachedRgb;
        lastCoverAccents = cachedAccents;
      } else {
        lastCoverAccents = null;
        if (img.complete && img.naturalWidth > 0) {
          scheduleRgbExtract(img, nextSrc);
        } else {
          img.addEventListener('load', function () {
            if (lastCoverSrc !== nextSrc) return;
            scheduleRgbExtract(img, nextSrc);
          }, { once: true });
        }
      }
      if (typeof callbacks.onCoverChange === 'function') {
        callbacks.onCoverChange({
          src: lastCoverSrc,
          highResUrl: lastHighResCover,
          imgEl: img,
          dominantRgb: cachedRgb || null,
          coverAccents: cachedAccents || null,
          paletteOnly: false
        });
      }
    }
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanNow();
    }, 150);
  }

  function start(opts) {
    if (opts) {
      callbacks.onCoverChange = opts.onCoverChange || null;
      callbacks.onPlayStateChange = opts.onPlayStateChange || null;
      callbacks.onNativeModeChange = opts.onNativeModeChange || null;
      callbacks.onNativeStyleChange = opts.onNativeStyleChange || null;
    }

    new MutationObserver(scheduleScan).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class']
    });

    if (window.matchMedia) {
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', scheduleScan);
      } catch (e) {}
    }

    scanNow();
    setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      scanNow();
    }, 20000);
  }

  function getState() {
    return {
      coverSrc: lastCoverSrc,
      highResCover: lastHighResCover,
      coverImgEl: lastCoverImgEl,
      coverRgb: lastCoverRgb,
      coverAccents: lastCoverAccents,
      isPlaying: Boolean(lastPlaying),
      nativeMode: lastNativeMode || 'dark'
    };
  }

  return {
    start: start,
    scanNow: scanNow,
    getState: getState,
    toHighResCoverUrl: toHighResCoverUrl
  };
})();
