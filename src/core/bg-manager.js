/* ==========================================================================
   Background Manager — Custom Wallpaper Upload, Dual Persistence, Blur & Scrim
   ========================================================================== */

MD3E.BgManager = (function () {
  var GALLERY_META_KEY = 'md3e-glass-theme.wallpapers.v1';
  var DB_NAME = 'md3e_glass_wallpapers_db';
  var DB_STORE = 'images';
  var FS_DIR = 'md3e-glass-theme/wallpapers';
  var MAX_GALLERY = 6;

  var stageEl = null;
  var bgVarsStyleEl = null;
  var auroraEl = null;
  var auroraLayerA = null;
  var auroraLayerB = null;
  var auroraActiveIdx = 0;
  var lastAuroraKey = '';
  var layerA = null;
  var layerB = null;
  var scrimEl = null;
  var activeLayerIndex = 0; // 0 = A, 1 = B
  var currentUrl = '';
  var activeSourceImg = null;
  var activeSourceUrl = '';
  var bakedObjectUrl = '';
  var bakedSidebarUrl = '';
  var bakeTimer = null;
  var sidebarBakeTimer = null;
  var sidebarResizeTimer = null;
  var lastBakeKey = '';
  var lastSidebarBakeKey = '';
  var playerBgEl = null;
  var playerLayerA = null;
  var playerLayerB = null;
  var playerActiveIdx = 0;
  var playerStableIdx = -1;
  var playerIncomingIdx = -1;
  var playerSwapStartAt = 0;
  var playerQueuedUrl = '';
  var currentPlayerRenderedUrl = '';
  var playerAuroraElRef = null;
  var playerAuroraRestoreTimer = null;
  var orbSwapSeq = 0;
  var orbSwapTimer = null;
  var playerSwapSeq = 0;
  var playerPrevHideTimer = null;
  var playerBakedUrl = '';
  var lastPlayerKey = '';
  var lastVisualFilterKey = '';
  var lastCssVarsKey = '';
  var prevLayerClearTimer = null;
  var mainSwapSeq = 0;
  var pendingRevokeMainUrl = '';
  var wallpaperBakeCanvas = null;
  var sidebarBakeCanvas = null;
  var blurMipCanvas = null;
  var blurPyramidCanvas = null;
  var playerMeshCanvas = null;
  var coverUploadCanvas = null;
  var coverUploadCtx = null;
  var floatSampleCanvas = null;
  var floatBlurBufR = null;
  var floatBlurBufG = null;
  var floatBlurBufB = null;
  var floatBlurTmpR = null;
  var floatBlurTmpG = null;
  var floatBlurTmpB = null;
  var ditherTileUrl = '';
  var ditherTilePromise = null;
  var ditherTileEls = [];
  var MAX_PLAYER_MESH_CACHE = 6;
  var playerMeshCache = typeof Map !== 'undefined' ? new Map() : null;
  var MAX_PLAYER_COVER_IMG_CACHE = 6;
  var playerCoverImgCache = typeof Map !== 'undefined' ? new Map() : null;
  var pendingPlayerBg = null;
  var playerBakeTimer = null;
  var releaseSourceImgTimer = null;
  var parallaxEnabled = false;
  var parallaxBound = false;
  var currentObjectUrls = {};
  var onWallpaperColorCb = null;
  var parallaxRaf = null;
  var targetPx = 0;
  var targetPy = 0;
  var parallaxWinW = typeof window !== 'undefined' ? (window.innerWidth || 1) : 1;
  var parallaxWinH = typeof window !== 'undefined' ? (window.innerHeight || 1) : 1;
  var lastParallaxAt = 0;
  var lastCommittedPx = -999;
  var lastCommittedPy = -999;
  var mainAuroraOrbs = [];
  var playerAuroraOrbs = [];
  var auroraRafId = null;
  var auroraTimerId = null;
  var lastAuroraFrameAt = 0;
  var mainAuroraPhase = 0;
  var playerAuroraPhase = 0;
  var auroraVelocity = 1;
  var lastAuroraMode = '';
  var lastUserScrollPerf = 0;
  var scrollYieldBound = false;
  var windowUnfocusedHibernated = false;
  var unfocusedHibernateTimer = null;
  var resizeCacheBound = false;
  var cachedStageW = 0;
  var cachedStageH = 0;
  var cachedVpBucketW = 0;
  var cachedVpBucketH = 0;
  var orbBaseAlphaLut = null;
  var orbBakeCanvas = null;
  var bakedOrbUrls = ['', '', ''];
  var lastOrbPaletteKey = '';
  var lastPaletteCache = null;
  var lastOrbsGpuScaled = null;
  var lastOrbsRef = null;
  var mainFluidCanvas = null;
  var mainFluidEngine = null;
  var playerFluidCanvas = null;
  var playerFluidEngine = null;
  var lastPlayerFluidCoverUrl = '';
  var isPlaybackActive = null;
  var audioReactiveMode = 'off';
  var audioCtx = null;
  var audioAnalyser = null;
  var audioFreqBuf = null;
  var connectedAudioEls = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
  var audioPulseSmoothed = 0;
  var audioBassAvg = 0.25;
  var vocalImpulse = 0;
  var lastAudioProbePerf = 0;
  var audioProbeMisses = 0;
  var lastAudioPulseStr = '';
  var cachedCoverGlowEl = null;
  var trackTempoBpm = 112;

  function hasBetterNcmFs() {
    return typeof betterncm !== 'undefined' && betterncm && betterncm.fs &&
      typeof betterncm.fs.writeFile === 'function' &&
      typeof betterncm.fs.readFile === 'function';
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function (ev) { resolve(ev.target.result); };
      req.onerror = function (ev) { reject(ev.target.error || new Error('IDB error')); };
    });
  }

  function idbPut(id, blob) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put({ id: id, blob: blob });
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    });
  }

  function idbGet(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var req = tx.objectStore(DB_STORE).get(id);
        req.onsuccess = function () { db.close(); resolve(req.result ? req.result.blob : null); };
        req.onerror = function () { db.close(); reject(req.error); };
      });
    });
  }

  function idbDelete(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); resolve(false); };
      });
    }).catch(function () { return false; });
  }

  function loadGalleryMeta() {
    try {
      var raw = localStorage.getItem(GALLERY_META_KEY);
      if (raw) {
        var list = JSON.parse(raw);
        if (Array.isArray(list)) return list;
      }
    } catch (e) {}
    return [];
  }

  function saveGalleryMeta(list) {
    try {
      localStorage.setItem(GALLERY_META_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  async function ensureFsDirs() {
    if (!hasBetterNcmFs()) return;
    try {
      if (!(await betterncm.fs.exists('md3e-glass-theme'))) {
        await betterncm.fs.mkdir('md3e-glass-theme');
      }
      if (!(await betterncm.fs.exists(FS_DIR))) {
        await betterncm.fs.mkdir(FS_DIR);
      }
    } catch (e) {}
  }

  async function resolveWallpaperBlobUrl(item) {
    if (!item) return null;
    if (currentObjectUrls[item.id]) return currentObjectUrls[item.id];

    var blob = null;
    if (hasBetterNcmFs() && item.fileName) {
      try {
        var path = FS_DIR + '/' + item.fileName;
        if (await betterncm.fs.exists(path)) {
          blob = await betterncm.fs.readFile(path);
        }
      } catch (e) {}
    }

    if (!blob || !(blob instanceof Blob) || blob.size === 0) {
      try {
        blob = await idbGet(item.id);
      } catch (e) {}
    }

    if (blob && blob instanceof Blob && blob.size > 0) {
      var url = URL.createObjectURL(blob);
      currentObjectUrls[item.id] = url;
      return url;
    }
    return null;
  }

  async function saveWallpaperFile(file) {
    if (!file) throw new Error((MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t('bg.noFileSelected') : '未選取圖片檔案');
    var extMatch = String(file.name || 'wallpaper.png').match(/\.(png|jpe?g|webp|gif|bmp|avif)$/i);
    var ext = extMatch ? extMatch[0].toLowerCase() : '.png';
    var id = 'wp_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    var fileName = id + ext;

    // Dual persist: BetterNCM fs + IndexedDB
    if (hasBetterNcmFs()) {
      try {
        await ensureFsDirs();
        await betterncm.fs.writeFile(FS_DIR + '/' + fileName, file);
      } catch (e) {
        console.warn('[MD3E] betterncm.fs writeFile fallback to IDB:', e);
      }
    }
    try {
      await idbPut(id, file);
    } catch (e) {
      console.warn('[MD3E] IDB save warning:', e);
    }

    var url = URL.createObjectURL(file);
    currentObjectUrls[id] = url;

    var dominantRgb = await MD3E.ColorEngine.extractDominantColorFromUrl(url);

    var gallery = loadGalleryMeta();
    gallery.unshift({
      id: id,
      name: (file.name || ((MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t('bg.defaultCustomName') : '自訂背景')).slice(0, 36),
      fileName: fileName,
      createdAt: Date.now(),
      dominantRgb: dominantRgb
    });

    // Trim oldest items beyond MAX_GALLERY
    while (gallery.length > MAX_GALLERY) {
      var removed = gallery.pop();
      await deleteStoredBlob(removed);
    }
    saveGalleryMeta(gallery);

    return { item: gallery[0], url: url, gallery: gallery };
  }

  async function deleteStoredBlob(item) {
    if (!item) return;
    if (currentObjectUrls[item.id]) {
      try { URL.revokeObjectURL(currentObjectUrls[item.id]); } catch (e) {}
      delete currentObjectUrls[item.id];
    }
    if (hasBetterNcmFs() && item.fileName) {
      try {
        var path = FS_DIR + '/' + item.fileName;
        if (await betterncm.fs.exists(path)) {
          await betterncm.fs.remove(path);
        }
      } catch (e) {}
    }
    await idbDelete(item.id);
  }

  async function removeWallpaper(id) {
    var gallery = loadGalleryMeta();
    var target = null;
    var next = [];
    for (var i = 0; i < gallery.length; i++) {
      if (gallery[i].id === id) target = gallery[i];
      else next.push(gallery[i]);
    }
    if (target) await deleteStoredBlob(target);
    saveGalleryMeta(next);
    return next;
  }

  function nowPerf() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function updateCachedStageSize() {
    var vpW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1320;
    var vpH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 820;
    cachedStageW = Math.max(320, Math.round(vpW * 1.12));
    cachedStageH = Math.max(240, Math.round(vpH * 1.12));
    cachedVpBucketW = Math.round(vpW / 32);
    cachedVpBucketH = Math.round(vpH / 32);
  }

  function bindGlobalPerfListeners() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (!scrollYieldBound) {
      scrollYieldBound = true;
      var scrollEndTimer = null;
      var markScroll = function (ev) {
        if (ev && ev.target && typeof ev.target.closest === 'function' &&
            ev.target.closest('[class*="VinylPageContainer_"], #page_pc_songplay, #vinyl-page-container, #mod_pc_lyric_record, .lyric')) {
          return;
        }
        if (ev && ev.type === 'scroll' && typeof document !== 'undefined' && document.body && document.body.classList &&
            (document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode'))) {
          return;
        }
        lastUserScrollPerf = nowPerf();
        if (typeof document !== 'undefined' && document.body && document.body.classList) {
          if (!document.body.classList.contains('md3e-scrolling')) {
            document.body.classList.add('md3e-scrolling');
          }
          if (scrollEndTimer !== null) clearTimeout(scrollEndTimer);
          scrollEndTimer = setTimeout(function () {
            scrollEndTimer = null;
            if (typeof document !== 'undefined' && document.body && document.body.classList) {
              document.body.classList.remove('md3e-scrolling');
            }
          }, 180);
          if (scrollEndTimer && typeof scrollEndTimer.unref === 'function') {
            scrollEndTimer.unref();
          }
        }
      };
      window.addEventListener('wheel', markScroll, { passive: true });
      window.addEventListener('scroll', markScroll, { passive: true, capture: true });
    }
    if (!resizeCacheBound) {
      resizeCacheBound = true;
      updateCachedStageSize();
      window.addEventListener('resize', function () {
        var prevBW = cachedVpBucketW;
        var prevBH = cachedVpBucketH;
        updateCachedStageSize();
        if ((prevBW !== cachedVpBucketW || prevBH !== cachedVpBucketH) && activeSourceImg && currentUrl) {
          if (sidebarResizeTimer !== null) clearTimeout(sidebarResizeTimer);
          sidebarResizeTimer = setTimeout(function () {
            sidebarResizeTimer = null;
            var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
            scheduleSidebarBake(curCfg);
          }, 240);
        }
      }, { passive: true });
    }
  }

  function cbrtVal(x) {
    return typeof Math.cbrt === 'function' ? Math.cbrt(x) : (x < 0 ? -Math.pow(-x, 1 / 3) : Math.pow(x, 1 / 3));
  }

  function srgbToLinearChan(v) {
    var c = Math.min(1, Math.max(0, (Number(v) || 0) / 255));
    return c <= 0.04045 ? (c / 12.92) : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function srgbToOklab(rgb, out, offset) {
    var r = rgb ? srgbToLinearChan(rgb[0]) : 0;
    var g = rgb ? srgbToLinearChan(rgb[1]) : 0;
    var b = rgb ? srgbToLinearChan(rgb[2]) : 0;
    var l = cbrtVal(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = cbrtVal(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = cbrtVal(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    var L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    var A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    var B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    if (out) {
      var idx = offset || 0;
      out[idx] = L;
      out[idx + 1] = A;
      out[idx + 2] = B;
      return out;
    }
    return [L, A, B];
  }

  function createDualKawaseEngine(canvas, opts) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }
    var OUT_W = 640;
    var OUT_H = 360;
    var FBO_SIZES = [128, 64, 32];
    canvas.width = OUT_W;
    canvas.height = OUT_H;

    var gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false,
        depth: false,
        stencil: false,
        antialias: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power'
      });
    } catch (e) {
      gl = null;
    }
    if (!gl) return null;

    var VS_TRI =
      '#version 300 es\n' +
      'out vec2 vUv;\n' +
      'void main() {\n' +
      '  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);\n' +
      '  vUv = pos;\n' +
      '  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);\n' +
      '}\n';

    var FS_AURORA =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform float uTime;\n' +
      'uniform float uWarpAmp;\n' +
      'uniform float uAudioPulse;\n' +
      'uniform vec3 uColor0;\n' +
      'uniform vec3 uColor1;\n' +
      'uniform vec3 uColor2;\n' +
      'uniform vec3 uColor3;\n' +
      'uniform vec3 uBandAlpha;\n' +
      'vec3 oklabToSrgb(vec3 c) {\n' +
      '  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;\n' +
      '  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;\n' +
      '  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;\n' +
      '  float l = l_ * l_ * l_;\n' +
      '  float m = m_ * m_ * m_;\n' +
      '  float s = s_ * s_ * s_;\n' +
      '  vec3 lin = vec3(\n' +
      '    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,\n' +
      '    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,\n' +
      '    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s\n' +
      '  );\n' +
      '  return pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));\n' +
      '}\n' +
      'void main() {\n' +
      '  vec2 uv = vUv;\n' +
      '  float t = uTime * 0.25;\n' +
      '  uv.x += (0.09 * sin(uv.y * 3.0 + t * 1.05) + 0.04 * cos(uv.y * 4.8 - t * 0.7)) * uWarpAmp;\n' +
      '  uv.y += (0.08 * cos(uv.x * 2.6 - t * 0.9)) * uWarpAmp;\n' +
      '  vec2 p1 = vec2(0.22 + 0.14 * sin(t * 0.75), 0.78 + 0.12 * cos(t * 0.58));\n' +
      '  vec2 p2 = vec2(0.82 + 0.13 * cos(t * 0.68), 0.72 + 0.14 * sin(t * 0.52));\n' +
      '  vec2 p3 = vec2(0.50 + 0.18 * sin(t * 0.55 + 2.1), 0.20 + 0.14 * cos(t * 0.72));\n' +
      '  vec2 d1 = (uv - p1) * vec2(1.0, 1.8);\n' +
      '  vec2 d2 = (uv - p2) * vec2(1.5, 1.0);\n' +
      '  vec2 d3 = (uv - p3) * vec2(1.2, 1.6);\n' +
      '  float w1 = exp(-dot(d1, d1) * 4.8) * uBandAlpha.x;\n' +
      '  float w2 = exp(-dot(d2, d2) * 4.4) * uBandAlpha.y;\n' +
      '  float w3 = exp(-dot(d3, d3) * 4.6) * uBandAlpha.z;\n' +
      '  float wSum = (w1 + w2 + w3) * (1.0 + uAudioPulse * 0.24);\n' +
      '  float cov = clamp(wSum, 0.0, 0.96);\n' +
      '  vec3 accentLab = (uColor1 * w1 + uColor2 * w2 + uColor3 * w3) / max(wSum, 0.0001);\n' +
      '  vec3 lab = mix(uColor0, accentLab, smoothstep(0.0, 0.94, cov));\n' +
      '  fragColor = vec4(oklabToSrgb(lab), 1.0);\n' +
      '}\n';

    var FS_COVER_MESH =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTexPrev;\n' +
      'uniform sampler2D uTexCurr;\n' +
      'uniform float uMix;\n' +
      'uniform float uTime;\n' +
      'uniform float uWarpAmp;\n' +
      'uniform float uAudioPulse;\n' +
      'vec3 samplePreBlur(sampler2D tex, vec2 uv) {\n' +
      '  vec3 sum = texture(tex, clamp(uv, 0.01, 0.99)).rgb * 4.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(-0.055, -0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.055, -0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(-0.055, 0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.055, 0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(-0.095, 0.0), 0.01, 0.99)).rgb;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.095, 0.0), 0.01, 0.99)).rgb;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.0, -0.095), 0.01, 0.99)).rgb;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.0, 0.095), 0.01, 0.99)).rgb;\n' +
      '  return sum / 16.0;\n' +
      '}\n' +
      'void main() {\n' +
      '  float amp = uWarpAmp * (1.0 + uAudioPulse * 0.65);\n' +
      '  float mx = sin(uTime * 0.45) * 0.028 * amp;\n' +
      '  float my = cos(uTime * 0.36) * 0.025 * amp;\n' +
      '  float sc = 0.84 - sin(uTime * 0.30) * 0.03 * uWarpAmp - uAudioPulse * 0.042;\n' +
      '  vec2 uv = (vUv - 0.5) * vec2(sc, sc * 0.82) + 0.5 + vec2(mx, my);\n' +
      '  vec2 flipped = vec2(uv.x, 1.0 - uv.y);\n' +
      '  vec3 currCol = samplePreBlur(uTexCurr, flipped);\n' +
      '  if (uMix >= 0.999) {\n' +
      '    fragColor = vec4(currCol, 1.0);\n' +
      '    return;\n' +
      '  }\n' +
      '  vec3 prevCol = samplePreBlur(uTexPrev, flipped);\n' +
      '  fragColor = vec4(mix(prevCol, currCol, smoothstep(0.0, 1.0, uMix)), 1.0);\n' +
      '}\n';

    var FS_DOWN =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTex;\n' +
      'uniform vec2 uHalfPixel;\n' +
      'uniform float uOffset;\n' +
      'void main() {\n' +
      '  vec4 sum = texture(uTex, vUv) * 4.0;\n' +
      '  sum += texture(uTex, vUv - uHalfPixel.xy * uOffset);\n' +
      '  sum += texture(uTex, vUv + uHalfPixel.xy * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x, -uHalfPixel.y) * uOffset);\n' +
      '  sum += texture(uTex, vUv - vec2(uHalfPixel.x, -uHalfPixel.y) * uOffset);\n' +
      '  fragColor = sum / 8.0;\n' +
      '}\n';

    var FS_UP =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTex;\n' +
      'uniform vec2 uHalfPixel;\n' +
      'uniform float uOffset;\n' +
      'void main() {\n' +
      '  vec4 sum = texture(uTex, vUv + vec2(-uHalfPixel.x * 2.0, 0.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(-uHalfPixel.x, uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  sum += texture(uTex, vUv + vec2(0.0, uHalfPixel.y * 2.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x, uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x * 2.0, 0.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x, -uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  sum += texture(uTex, vUv + vec2(0.0, -uHalfPixel.y * 2.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(-uHalfPixel.x, -uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  fragColor = sum / 12.0;\n' +
      '}\n';

    var FS_FINAL =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTex;\n' +
      'uniform float uBrightness;\n' +
      'uniform float uContrast;\n' +
      'uniform float uContrastPivot;\n' +
      'uniform float uSaturate;\n' +
      'uniform float uScrimInner;\n' +
      'uniform float uScrimOuter;\n' +
      'float ign(vec2 p) {\n' +
      '  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);\n' +
      '  return fract(magic.z * fract(dot(p, magic.xy)));\n' +
      '}\n' +
      'void main() {\n' +
      '  vec3 col = texture(uTex, vUv).rgb;\n' +
      '  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));\n' +
      '  col = mix(vec3(luma), col, uSaturate);\n' +
      '  col = (col - vec3(uContrastPivot)) * uContrast + vec3(uContrastPivot);\n' +
      '  col = clamp(col * uBrightness, 0.0, 1.0);\n' +
      '  if (uScrimOuter > 0.001) {\n' +
      '    vec2 d = (vUv - vec2(0.32, 0.55)) / vec2(0.68, 0.55);\n' +
      '    float vigT = clamp(length(d), 0.0, 1.0);\n' +
      '    vigT = vigT * vigT * (3.0 - 2.0 * vigT);\n' +
      '    col *= 1.0 - mix(uScrimInner, uScrimOuter, vigT);\n' +
      '  }\n' +
      '  float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);\n' +
      '  fragColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);\n' +
      '}\n';

    var currLab = new Float32Array(12);
    var targetLab = new Float32Array(12);
    srgbToOklab([10, 12, 22], currLab, 0);
    srgbToOklab([124, 92, 240], currLab, 3);
    srgbToOklab([224, 108, 198], currLab, 6);
    srgbToOklab([78, 168, 240], currLab, 9);
    for (var ci = 0; ci < 12; ci++) targetLab[ci] = currLab[ci];

    var state = {
      contextLost: false,
      ready: false,
      seeded: false,
      coverLoaded: false,
      coverCrossfading: false,
      coverMix: 1.0,
      morphing: false,
      dirty: true,
      paletteKey: ''
    };

    var glRes = null;

    function compileShader(type, src) {
      var sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    function linkProgram(vsSrc, fsSrc) {
      var vs = compileShader(gl.VERTEX_SHADER, vsSrc);
      var fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        return null;
      }
      var prog = gl.createProgram();
      if (!prog) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return null;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
      }
      return prog;
    }

    function initResources() {
      var progAurora = linkProgram(VS_TRI, FS_AURORA);
      var progCoverMesh = linkProgram(VS_TRI, FS_COVER_MESH);
      var progDown = linkProgram(VS_TRI, FS_DOWN);
      var progUp = linkProgram(VS_TRI, FS_UP);
      var progFinal = linkProgram(VS_TRI, FS_FINAL);
      if (!progAurora || !progCoverMesh || !progDown || !progUp || !progFinal) return false;

      var vao = typeof gl.createVertexArray === 'function' ? gl.createVertexArray() : null;
      if (vao && typeof gl.bindVertexArray === 'function') {
        gl.bindVertexArray(vao);
      }

      var internalFmt = gl.RGBA8 != null ? gl.RGBA8 : gl.RGBA;
      function createCoverTex() {
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        var seedPx = typeof Uint8Array !== 'undefined' ? new Uint8Array([12, 14, 22, 255]) : null;
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, seedPx);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return tex;
      }
      var coverTexPrev = createCoverTex();
      var coverTexCurr = createCoverTex();
      gl.bindTexture(gl.TEXTURE_2D, null);

      var fbos = [];
      for (var i = 0; i < FBO_SIZES.length; i++) {
        var fSize = FBO_SIZES[i];
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, fSize, fSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        if (typeof gl.checkFramebufferStatus === 'function' &&
            gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          return false;
        }
        fbos.push({ fbo: fbo, tex: tex, size: fSize });
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      glRes = {
        vao: vao,
        fbos: fbos,
        coverTexPrev: coverTexPrev,
        coverTexCurr: coverTexCurr,
        downOffset: 1.25,
        upOffset: 1.25,
        aurora: {
          prog: progAurora,
          uTime: gl.getUniformLocation(progAurora, 'uTime'),
          uWarpAmp: gl.getUniformLocation(progAurora, 'uWarpAmp'),
          uAudioPulse: gl.getUniformLocation(progAurora, 'uAudioPulse'),
          uColor0: gl.getUniformLocation(progAurora, 'uColor0'),
          uColor1: gl.getUniformLocation(progAurora, 'uColor1'),
          uColor2: gl.getUniformLocation(progAurora, 'uColor2'),
          uColor3: gl.getUniformLocation(progAurora, 'uColor3'),
          uBandAlpha: gl.getUniformLocation(progAurora, 'uBandAlpha')
        },
        coverMesh: {
          prog: progCoverMesh,
          uTexPrev: gl.getUniformLocation(progCoverMesh, 'uTexPrev'),
          uTexCurr: gl.getUniformLocation(progCoverMesh, 'uTexCurr'),
          uMix: gl.getUniformLocation(progCoverMesh, 'uMix'),
          uTime: gl.getUniformLocation(progCoverMesh, 'uTime'),
          uWarpAmp: gl.getUniformLocation(progCoverMesh, 'uWarpAmp'),
          uAudioPulse: gl.getUniformLocation(progCoverMesh, 'uAudioPulse')
        },
        down: {
          prog: progDown,
          uTex: gl.getUniformLocation(progDown, 'uTex'),
          uHalfPixel: gl.getUniformLocation(progDown, 'uHalfPixel'),
          uOffset: gl.getUniformLocation(progDown, 'uOffset')
        },
        up: {
          prog: progUp,
          uTex: gl.getUniformLocation(progUp, 'uTex'),
          uHalfPixel: gl.getUniformLocation(progUp, 'uHalfPixel'),
          uOffset: gl.getUniformLocation(progUp, 'uOffset')
        },
        finalPass: {
          prog: progFinal,
          uTex: gl.getUniformLocation(progFinal, 'uTex'),
          uBrightness: gl.getUniformLocation(progFinal, 'uBrightness'),
          uContrast: gl.getUniformLocation(progFinal, 'uContrast'),
          uContrastPivot: gl.getUniformLocation(progFinal, 'uContrastPivot'),
          uSaturate: gl.getUniformLocation(progFinal, 'uSaturate'),
          uScrimInner: gl.getUniformLocation(progFinal, 'uScrimInner'),
          uScrimOuter: gl.getUniformLocation(progFinal, 'uScrimOuter')
        }
      };

      // Hoist constant texture unit & Dual Kawase offset uniforms once at init
      gl.useProgram(glRes.coverMesh.prog);
      gl.uniform1i(glRes.coverMesh.uTexPrev, 0);
      gl.uniform1i(glRes.coverMesh.uTexCurr, 1);

      gl.useProgram(glRes.down.prog);
      gl.uniform1i(glRes.down.uTex, 0);
      gl.uniform1f(glRes.down.uOffset, 1.25);

      gl.useProgram(glRes.up.prog);
      gl.uniform1i(glRes.up.uTex, 0);
      gl.uniform1f(glRes.up.uOffset, 1.25);

      gl.useProgram(glRes.finalPass.prog);
      gl.uniform1i(glRes.finalPass.uTex, 0);

      state.ready = true;
      state.dirty = true;
      return true;
    }

    if (!initResources()) return null;

    function onContextLost(ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      state.contextLost = true;
      state.ready = false;
      if (opts && typeof opts.onLost === 'function') opts.onLost();
    }
    function onContextRestored() {
      state.contextLost = false;
      if (initResources()) {
        if (opts && typeof opts.onRestored === 'function') opts.onRestored();
      }
    }
    if (typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    }

    function setPalette(palette, instant) {
      if (!palette) return false;
      var base = (palette.auroraBase && palette.auroraBase.length >= 3)
        ? palette.auroraBase
        : ((palette.surfaceLowest && palette.surfaceLowest.length >= 3)
          ? palette.surfaceLowest
          : (palette.mode === 'light' ? [245, 247, 255] : [12, 14, 22]));
      var cList = Array.isArray(palette.auroraColors) && palette.auroraColors.length >= 3 ? palette.auroraColors : null;
      var primary = cList ? cList[0] : ((palette.primary && palette.primary.length >= 3) ? palette.primary : [124, 92, 240]);
      var tertiary = cList ? cList[1] : ((palette.tertiary && palette.tertiary.length >= 3) ? palette.tertiary : primary);
      var secondary = cList ? cList[2] : ((palette.secondary && palette.secondary.length >= 3) ? palette.secondary : primary);

      var nextKey = base.join(',') + '|' + primary.join(',') + '|' + tertiary.join(',') + '|' + secondary.join(',');
      if (state.seeded && nextKey === state.paletteKey && !instant) {
        return true;
      }
      state.paletteKey = nextKey;

      srgbToOklab(base, targetLab, 0);
      srgbToOklab(primary, targetLab, 3);
      srgbToOklab(tertiary, targetLab, 6);
      srgbToOklab(secondary, targetLab, 9);

      if (!state.seeded || instant) {
        for (var i = 0; i < 12; i++) currLab[i] = targetLab[i];
        state.seeded = true;
        state.morphing = false;
      } else {
        var maxDiff = 0;
        for (var k = 0; k < 12; k++) {
          var d = Math.abs(targetLab[k] - currLab[k]);
          if (d > maxDiff) maxDiff = d;
        }
        state.morphing = maxDiff >= 0.0005;
      }
      state.dirty = true;
      return true;
    }

    function setCoverImage(img, instant) {
      if (!state.ready || state.contextLost || !glRes || !img) return false;
      if (img.complete === false) return false;
      var w = img.naturalWidth || img.videoWidth || img.width || 0;
      var h = img.naturalHeight || img.videoHeight || img.height || 0;
      if (!(w > 0 && h > 0)) return false;

      var uploadSrc = img;
      try {
        if ((w > 128 || h > 128) && typeof document !== 'undefined' && typeof document.createElement === 'function') {
          try {
            if (!coverUploadCanvas) {
              coverUploadCanvas = document.createElement('canvas');
              coverUploadCanvas.width = 128;
              coverUploadCanvas.height = 128;
              coverUploadCtx = coverUploadCanvas.getContext ? coverUploadCanvas.getContext('2d') : null;
            }
            if (coverUploadCtx && typeof coverUploadCtx.drawImage === 'function') {
              coverUploadCtx.clearRect(0, 0, 128, 128);
              coverUploadCtx.drawImage(img, 0, 0, 128, 128);
              uploadSrc = coverUploadCanvas;
            }
          } catch (downErr) {
            uploadSrc = img;
          }
        }
        gl.activeTexture(gl.TEXTURE0);
        if (!state.coverLoaded || instant) {
          gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexPrev);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
          gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexCurr);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
          state.coverMix = 1.0;
          state.coverCrossfading = false;
          state.coverLoaded = true;
        } else {
          var tmp = glRes.coverTexPrev;
          glRes.coverTexPrev = glRes.coverTexCurr;
          glRes.coverTexCurr = tmp;
          gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexCurr);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
          state.coverMix = 0.0;
          state.coverCrossfading = true;
        }
        gl.bindTexture(gl.TEXTURE_2D, null);
        state.dirty = true;
        return true;
      } catch (e) {
        if (uploadSrc === coverUploadCanvas) {
          coverUploadCanvas = null;
          coverUploadCtx = null;
        }
        try { gl.bindTexture(gl.TEXTURE_2D, null); } catch (ignore) {}
        return false;
      }
    }

    function render(timeSec, dtSec, params) {
      if (!state.ready || state.contextLost || !glRes) return false;
      var stepSec = Math.min(0.12, Math.max(0.016, Number(dtSec) || 0.033));
      if (state.morphing) {
        var k = Math.min(1, 1 - Math.exp(-stepSec * 4.5));
        var maxDiff = 0;
        for (var i = 0; i < 12; i++) {
          var diff = targetLab[i] - currLab[i];
          currLab[i] += diff * k;
          var rem = Math.abs(targetLab[i] - currLab[i]);
          if (rem > maxDiff) maxDiff = rem;
        }
        if (maxDiff < 0.0005) {
          for (var j = 0; j < 12; j++) currLab[j] = targetLab[j];
          state.morphing = false;
        }
      }
      if (state.coverCrossfading) {
        state.coverMix = Math.min(1.0, state.coverMix + stepSec / 0.80);
        if (state.coverMix >= 0.999) {
          state.coverMix = 1.0;
          state.coverCrossfading = false;
        }
      }

      var fbos = glRes.fbos;
      var p = params || {};
      var bandA = p.bandAlpha || [0.76, 0.68, 0.60];
      var isCoverMode = Boolean(p.mode === 'cover-mesh' && state.coverLoaded);

      // Pass 0: 128x128 Cover-Mesh OR Oklab MD3E Aurora generation
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos[0].fbo);
      gl.viewport(0, 0, fbos[0].size, fbos[0].size);
      if (isCoverMode) {
        gl.useProgram(glRes.coverMesh.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexPrev);
        gl.activeTexture(gl.TEXTURE0 + 1);
        gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexCurr);
        gl.uniform1f(glRes.coverMesh.uMix, state.coverMix);
        gl.uniform1f(glRes.coverMesh.uTime, Number(timeSec) || 0);
        gl.uniform1f(glRes.coverMesh.uWarpAmp, p.warpAmp != null ? p.warpAmp : 1.0);
        gl.uniform1f(glRes.coverMesh.uAudioPulse, p.audioPulse != null ? p.audioPulse : 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        gl.useProgram(glRes.aurora.prog);
        gl.uniform1f(glRes.aurora.uTime, Number(timeSec) || 0);
        gl.uniform1f(glRes.aurora.uWarpAmp, p.warpAmp != null ? p.warpAmp : 1.0);
        gl.uniform1f(glRes.aurora.uAudioPulse, p.audioPulse != null ? p.audioPulse : 0.0);
        gl.uniform3f(glRes.aurora.uColor0, currLab[0], currLab[1], currLab[2]);
        gl.uniform3f(glRes.aurora.uColor1, currLab[3], currLab[4], currLab[5]);
        gl.uniform3f(glRes.aurora.uColor2, currLab[6], currLab[7], currLab[8]);
        gl.uniform3f(glRes.aurora.uColor3, currLab[9], currLab[10], currLab[11]);
        gl.uniform3f(glRes.aurora.uBandAlpha, bandA[0], bandA[1], bandA[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      var blurOffset = p.blurOffset != null ? p.blurOffset : (isCoverMode ? 1.85 : 0.62);

      // Pass 1..2: Dual Kawase Downsample 128 -> 64 -> 32
      gl.useProgram(glRes.down.prog);
      if (blurOffset !== glRes.downOffset) {
        glRes.downOffset = blurOffset;
        gl.uniform1f(glRes.down.uOffset, blurOffset);
      }
      gl.activeTexture(gl.TEXTURE0);
      for (var d = 0; d < 2; d++) {
        var srcD = fbos[d];
        var dstD = fbos[d + 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstD.fbo);
        gl.viewport(0, 0, dstD.size, dstD.size);
        gl.bindTexture(gl.TEXTURE_2D, srcD.tex);
        gl.uniform2f(glRes.down.uHalfPixel, 0.5 / dstD.size, 0.5 / dstD.size);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Pass 3..4: Dual Kawase Upsample 32 -> 64 -> 128
      gl.useProgram(glRes.up.prog);
      if (blurOffset !== glRes.upOffset) {
        glRes.upOffset = blurOffset;
        gl.uniform1f(glRes.up.uOffset, blurOffset);
      }
      for (var u = 2; u >= 1; u--) {
        var srcU = fbos[u];
        var dstU = fbos[u - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstU.fbo);
        gl.viewport(0, 0, dstU.size, dstU.size);
        gl.bindTexture(gl.TEXTURE_2D, srcU.tex);
        gl.uniform2f(glRes.up.uHalfPixel, 0.5 / dstU.size, 0.5 / dstU.size);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Final Pass: 128x128 -> Screen (640x360) with Saturation, Contrast, Vignette Scrim + IGN Dithering
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, OUT_W, OUT_H);
      gl.useProgram(glRes.finalPass.prog);
      gl.bindTexture(gl.TEXTURE_2D, fbos[0].tex);
      gl.uniform1f(glRes.finalPass.uBrightness, p.brightness != null ? p.brightness : 1.0);
      gl.uniform1f(glRes.finalPass.uContrast, p.contrast != null ? p.contrast : 1.0);
      gl.uniform1f(glRes.finalPass.uContrastPivot, p.contrastPivot != null ? p.contrastPivot : 0.30);
      gl.uniform1f(glRes.finalPass.uSaturate, p.saturate != null ? p.saturate : 1.0);
      var fallbackScrim = p.scrimAlpha != null ? p.scrimAlpha : 0.0;
      gl.uniform1f(glRes.finalPass.uScrimInner, p.scrimInner != null ? p.scrimInner : fallbackScrim);
      gl.uniform1f(glRes.finalPass.uScrimOuter, p.scrimOuter != null ? p.scrimOuter : fallbackScrim);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      state.dirty = false;
      return state.morphing || state.coverCrossfading;
    }

    function destroy() {
      if (typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('webglcontextlost', onContextLost, false);
        canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      }
      if (gl && glRes) {
        try {
          for (var i = 0; i < glRes.fbos.length; i++) {
            if (typeof gl.deleteFramebuffer === 'function') gl.deleteFramebuffer(glRes.fbos[i].fbo);
            if (typeof gl.deleteTexture === 'function') gl.deleteTexture(glRes.fbos[i].tex);
          }
          if (typeof gl.deleteTexture === 'function') {
            gl.deleteTexture(glRes.coverTexPrev);
            gl.deleteTexture(glRes.coverTexCurr);
          }
          if (glRes.vao && typeof gl.deleteVertexArray === 'function') {
            gl.deleteVertexArray(glRes.vao);
          }
          if (typeof gl.deleteProgram === 'function') {
            gl.deleteProgram(glRes.aurora.prog);
            gl.deleteProgram(glRes.coverMesh.prog);
            gl.deleteProgram(glRes.down.prog);
            gl.deleteProgram(glRes.up.prog);
            gl.deleteProgram(glRes.finalPass.prog);
          }
          var ext = typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_lose_context') : null;
          if (ext && typeof ext.loseContext === 'function') ext.loseContext();
        } catch (e) {}
      }
      glRes = null;
      state.ready = false;
      state.contextLost = true;
    }

    return {
      isReady: function () { return state.ready && !state.contextLost; },
      isMorphing: function () { return state.morphing; },
      isCrossfading: function () { return state.morphing || state.coverCrossfading; },
      isDirty: function () { return state.dirty; },
      hasTexture: function () { return state.seeded; },
      hasCover: function () { return state.coverLoaded; },
      setCoverLoaded: function (v) { state.coverLoaded = Boolean(v); },
      setCoverImage: setCoverImage,
      clearCoverFlag: function () {
        state.coverLoaded = false;
        state.coverCrossfading = false;
        state.coverMix = 1.0;
      },
      markDirty: function () { state.dirty = true; },
      setPalette: setPalette,
      render: render,
      destroy: destroy,
      _getLabs: function () { return { curr: currLab, target: targetLab }; }
    };
  }

  function ensureStage() {
    bindGlobalPerfListeners();
    if (stageEl && document.body.contains(stageEl)) return;
    stageEl = document.getElementById('md3e-bg-stage');
    if (!stageEl) {
      stageEl = document.createElement('div');
      stageEl.id = 'md3e-bg-stage';
      stageEl.innerHTML =
        '<div id="md3e-bg-aurora">' +
          '<canvas id="md3e-bg-fluid" class="md3e-fluid-canvas" width="640" height="360"></canvas>' +
          '<div class="md3e-aurora-layer is-a is-active"></div>' +
          '<div class="md3e-aurora-layer is-b"></div>' +
          '<div class="md3e-aurora-orb is-1"></div>' +
          '<div class="md3e-aurora-orb is-2"></div>' +
          '<div class="md3e-aurora-orb is-3"></div>' +
        '</div>' +
        '<div id="md3e-bg-layer-a" class="md3e-bg-layer"></div>' +
        '<div id="md3e-bg-layer-b" class="md3e-bg-layer"></div>' +
        '<div id="md3e-bg-scrim" class="scrim-vignette"></div>' +
        '<div id="md3e-bg-dither" class="md3e-bg-dither"></div>' +
        '<div id="md3e-bg-grain"></div>';
      if (document.body.firstChild) {
        document.body.insertBefore(stageEl, document.body.firstChild);
      } else {
        document.body.appendChild(stageEl);
      }
    }
    auroraEl = document.getElementById('md3e-bg-aurora');
    if (auroraEl) {
      mainFluidCanvas = auroraEl.querySelector('#md3e-bg-fluid');
      if (!mainFluidCanvas && typeof document.createElement === 'function') {
        mainFluidCanvas = document.createElement('canvas');
        mainFluidCanvas.id = 'md3e-bg-fluid';
        mainFluidCanvas.className = 'md3e-fluid-canvas';
        mainFluidCanvas.width = 640;
        mainFluidCanvas.height = 360;
        auroraEl.insertBefore(mainFluidCanvas, auroraEl.firstChild);
      }
    }
    auroraLayerA = auroraEl ? auroraEl.querySelector('.md3e-aurora-layer.is-a') : null;
    auroraLayerB = auroraEl ? auroraEl.querySelector('.md3e-aurora-layer.is-b') : null;
    mainAuroraOrbs = auroraEl ? auroraEl.querySelectorAll('.md3e-aurora-orb') : [];
    layerA = document.getElementById('md3e-bg-layer-a');
    layerB = document.getElementById('md3e-bg-layer-b');
    scrimEl = document.getElementById('md3e-bg-scrim');
    if (!document.body.classList.contains('md3e-has-wallpaper')) {
      ensureMainFluidEngine();
    }
    if (document.body.classList.contains('md3e-has-wallpaper') || !mainFluidEngine || !mainFluidEngine.isReady()) {
      attachDitherTile(stageEl.querySelector('#md3e-bg-dither'));
    }
    if (!mainFluidEngine || !mainFluidEngine.isReady()) {
      applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
    }
  }

  function ensureMainFluidEngine() {
    if (!mainFluidCanvas || !auroraEl) return null;
    if (!mainFluidEngine) {
      mainFluidEngine = createDualKawaseEngine(mainFluidCanvas, {
        onLost: function () {
          if (auroraEl && auroraEl.classList) auroraEl.classList.remove('is-webgl-fluid');
          if (stageEl) attachDitherTile(stageEl.querySelector('#md3e-bg-dither'));
          if (lastPaletteCache) applyBakedOrbTextures(lastPaletteCache);
          syncAuroraAnimationState();
        },
        onRestored: function () {
          if (auroraEl && auroraEl.classList) auroraEl.classList.add('is-webgl-fluid');
          if (lastPaletteCache) mainFluidEngine.setPalette(lastPaletteCache, true);
          mainFluidEngine.markDirty();
          syncAuroraAnimationState();
        }
      });
    }
    var ready = Boolean(mainFluidEngine && mainFluidEngine.isReady());
    if (auroraEl && auroraEl.classList) {
      auroraEl.classList.toggle('is-webgl-fluid', ready);
    }
    if (ready && lastPaletteCache && !mainFluidEngine.hasTexture()) {
      mainFluidEngine.setPalette(lastPaletteCache, true);
    }
    return mainFluidEngine;
  }

  function ign(x, y) {
    var v = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1);
    return v - Math.floor(v);
  }

  function applyDitherTileToEl(el, url) {
    if (!el || !url) return;
    el.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
  }

  function ensureDitherTileUrl() {
    if (ditherTileUrl) return Promise.resolve(ditherTileUrl);
    if (ditherTilePromise) return ditherTilePromise;
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return Promise.resolve('');
    }
    ditherTilePromise = new Promise(function (resolve) {
      try {
        var size = 128;
        var c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        var ctx = c.getContext('2d');
        if (!ctx || typeof ctx.createImageData !== 'function') {
          shrinkCanvas(c);
          resolve('');
          return;
        }
        var imgData = ctx.createImageData(size, size);
        var data = imgData.data;
        for (var y = 0; y < size; y++) {
          for (var x = 0; x < size; x++) {
            var p = (y * size + x) * 4;
            var t = ign(x, y) - ign(x + 17, y + 31);
            if (t >= 0) {
              data[p] = 255;
              data[p + 1] = 255;
              data[p + 2] = 255;
              data[p + 3] = Math.round(t * 5);
            } else {
              data[p] = 0;
              data[p + 1] = 0;
              data[p + 2] = 0;
              data[p + 3] = Math.round((-t) * 6);
            }
          }
        }
        ctx.putImageData(imgData, 0, 0);
        var finish = function (url) {
          shrinkCanvas(c);
          ditherTileUrl = url || '';
          if (ditherTileUrl) {
            for (var i = 0; i < ditherTileEls.length; i++) {
              applyDitherTileToEl(ditherTileEls[i], ditherTileUrl);
            }
          }
          resolve(ditherTileUrl);
        };
        if (typeof c.toBlob === 'function') {
          c.toBlob(function (blob) {
            finish(blob && blob.size > 0 ? URL.createObjectURL(blob) : '');
          }, 'image/png');
        } else if (typeof c.toDataURL === 'function') {
          finish(c.toDataURL('image/png'));
        } else {
          finish('');
        }
      } catch (e) {
        resolve('');
      }
    });
    return ditherTilePromise;
  }

  function attachDitherTile(el) {
    if (!el) return;
    if (ditherTileEls.indexOf(el) === -1) {
      ditherTileEls.push(el);
    }
    if (ditherTileUrl) {
      applyDitherTileToEl(el, ditherTileUrl);
    } else {
      ensureDitherTileUrl();
    }
  }

  function getOrbAlphaLut() {
    if (orbBaseAlphaLut) return orbBaseAlphaLut;
    var size = 160;
    var half = (size - 1) / 2;
    var lut = new Float32Array(size * size);
    for (var y = 0; y < size; y++) {
      var dy = (y - half) / half;
      for (var x = 0; x < size; x++) {
        var dx = (x - half) / half;
        var r = Math.sqrt(dx * dx + dy * dy);
        var a = 0;
        if (r < 1) {
          if (r <= 0.36) {
            var t1 = r / 0.36;
            var s1 = t1 * t1 * (3 - 2 * t1);
            a = 1.0 - s1 * 0.51;
          } else if (r <= 0.70) {
            var t2 = (r - 0.36) / 0.34;
            var s2 = t2 * t2 * (3 - 2 * t2);
            a = 0.49 - s2 * 0.36;
          } else {
            var t3 = (r - 0.70) / 0.30;
            var s3 = t3 * t3 * (3 - 2 * t3);
            a = 0.13 * (1 - s3);
          }
        }
        lut[y * size + x] = a;
      }
    }
    orbBaseAlphaLut = lut;
    return lut;
  }

  function revokeOrbUrls(urls) {
    if (!urls) return;
    for (var i = 0; i < urls.length; i++) {
      if (urls[i] && urls[i].indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(urls[i]); } catch (e) {}
      }
    }
  }

  function bakeOrbTexture(rgb, peakAlpha) {
    try {
      if (!rgb || rgb.length < 3 || typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return Promise.resolve('');
      }
      var size = 160;
      if (!orbBakeCanvas) {
        orbBakeCanvas = document.createElement('canvas');
      }
      orbBakeCanvas.width = size;
      orbBakeCanvas.height = size;
      var ctx = orbBakeCanvas.getContext('2d');
      if (!ctx || typeof ctx.createImageData !== 'function') {
        return Promise.resolve('');
      }
      var lut = getOrbAlphaLut();
      var imgData = ctx.createImageData(size, size);
      var data = imgData.data;
      var r = rgb[0] | 0;
      var g = rgb[1] | 0;
      var b = rgb[2] | 0;
      for (var y = 0; y < size; y++) {
        var rowOff = y * size;
        for (var x = 0; x < size; x++) {
          var idx = rowOff + x;
          var baseA = lut[idx] * peakAlpha * 255;
          if (baseA <= 0.05) continue;
          var dither = (ign(x, y) - 0.5) * 0.75;
          var aByte = Math.max(0, Math.min(255, Math.round(baseA + dither)));
          if (aByte === 0) continue;
          var p = idx * 4;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = aByte;
        }
      }
      ctx.putImageData(imgData, 0, 0);
      if (typeof orbBakeCanvas.toBlob === 'function') {
        return new Promise(function (resolve) {
          try {
            orbBakeCanvas.toBlob(function (blob) {
              resolve(blob && blob.size > 0 ? URL.createObjectURL(blob) : '');
            }, 'image/png');
          } catch (e) {
            resolve('');
          }
        });
      }
      if (typeof orbBakeCanvas.toDataURL === 'function') {
        return Promise.resolve(orbBakeCanvas.toDataURL('image/png'));
      }
      return Promise.resolve('');
    } catch (e) {
      return Promise.resolve('');
    }
  }

  function applyBakedOrbTexturesToOrbs(orbs) {
    if (!orbs || !orbs.length) return;
    for (var i = 0; i < 3 && i < orbs.length; i++) {
      var u = bakedOrbUrls[i];
      if (u) {
        orbs[i].style.backgroundImage = 'url("' + u + '")';
        orbs[i].style.backgroundSize = '100% 100%';
        orbs[i].style.backgroundRepeat = 'no-repeat';
      } else {
        orbs[i].style.backgroundImage = '';
        orbs[i].style.backgroundSize = '';
        orbs[i].style.backgroundRepeat = '';
      }
    }
  }

  function setAuroraSwapping(el, swapping) {
    if (!el || !el.classList) return;
    el.classList.toggle('is-orb-swapping', Boolean(swapping));
  }

  function clearPlayerAuroraRestoreTimer() {
    if (playerAuroraRestoreTimer !== null) {
      clearTimeout(playerAuroraRestoreTimer);
      playerAuroraRestoreTimer = null;
    }
  }

  function applyBakedOrbTextures(palette) {
    if (!palette) return;
    var pKey = palette.primary.join(',') + '|' + palette.tertiary.join(',') + '|' + palette.secondary.join(',');
    if (pKey === lastOrbPaletteKey && bakedOrbUrls[0]) {
      clearPlayerAuroraRestoreTimer();
      applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
      applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
      setAuroraSwapping(playerAuroraElRef, false);
      setAuroraSwapping(auroraEl, false);
      return;
    }
    lastOrbPaletteKey = pKey;
    var seq = ++orbSwapSeq;
    Promise.all([
      bakeOrbTexture(palette.primary, 0.64),
      bakeOrbTexture(palette.tertiary, 0.56),
      bakeOrbTexture(palette.secondary, 0.50)
    ]).then(function (urls) {
      if (orbBakeCanvas) {
        orbBakeCanvas.width = 1;
        orbBakeCanvas.height = 1;
      }
      if (lastOrbPaletteKey !== pKey || seq !== orbSwapSeq) {
        revokeOrbUrls(urls);
        return;
      }
      var hasAll = Boolean(urls[0] && urls[1] && urls[2]);
      if (!hasAll) {
        revokeOrbUrls(urls);
        revokeOrbUrls(bakedOrbUrls);
        bakedOrbUrls = ['', '', ''];
        clearPlayerAuroraRestoreTimer();
        applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
        applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
        setAuroraSwapping(playerAuroraElRef, false);
        setAuroraSwapping(auroraEl, false);
        return;
      }
      Promise.all([
        preDecodeImageUrl(urls[0]),
        preDecodeImageUrl(urls[1]),
        preDecodeImageUrl(urls[2])
      ]).then(function () {
        if (lastOrbPaletteKey !== pKey || seq !== orbSwapSeq) {
          revokeOrbUrls(urls);
          return;
        }
        var hadPrevOrbs = Boolean(bakedOrbUrls[0]);
        if (orbSwapTimer !== null) {
          clearTimeout(orbSwapTimer);
          orbSwapTimer = null;
        }
        clearPlayerAuroraRestoreTimer();

        var commitOrbSwap = function () {
          var oldUrls = bakedOrbUrls.slice();
          bakedOrbUrls = urls;
          applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
          applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
          var clearSwapClass = function () {
            if (seq !== orbSwapSeq) return;
            setAuroraSwapping(playerAuroraElRef, false);
            setAuroraSwapping(auroraEl, false);
          };
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(clearSwapClass);
          } else {
            clearSwapClass();
          }
          var revokeTimer = setTimeout(function () {
            revokeOrbUrls(oldUrls);
          }, 600);
          if (revokeTimer && typeof revokeTimer.unref === 'function') {
            revokeTimer.unref();
          }
        };

        var playerAlreadyDimmed = !playerAuroraElRef || playerAuroraElRef.classList.contains('is-orb-swapping');
        var mainHiddenOrDimmed = !auroraEl || document.body.classList.contains('md3e-has-wallpaper') || auroraEl.classList.contains('is-orb-swapping');
        if (!hadPrevOrbs || (playerAlreadyDimmed && mainHiddenOrDimmed)) {
          commitOrbSwap();
          return;
        }

        if (playerAuroraElRef) setAuroraSwapping(playerAuroraElRef, true);
        if (auroraEl && !document.body.classList.contains('md3e-has-wallpaper')) {
          setAuroraSwapping(auroraEl, true);
        }
        orbSwapTimer = setTimeout(function () {
          orbSwapTimer = null;
          if (lastOrbPaletteKey !== pKey || seq !== orbSwapSeq) {
            revokeOrbUrls(urls);
            return;
          }
          commitOrbSwap();
        }, 230);
        if (orbSwapTimer && typeof orbSwapTimer.unref === 'function') {
          orbSwapTimer.unref();
        }
      });
    });
  }

  function resolveDarkStagePalette(palette, cfg) {
    if (!palette) return null;
    if (palette.mode === 'dark') return palette;
    if (palette.seed && MD3E.ColorEngine && typeof MD3E.ColorEngine.generatePalette === 'function') {
      return MD3E.ColorEngine.generatePalette(palette.seed, (cfg && cfg.colorScheme) || 'expressive', 'dark');
    }
    return palette;
  }

  function syncAuroraPalette(palette) {
    if (!palette) return;
    lastPaletteCache = palette;
    ensureStage();
    var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var hasMainFluid = Boolean(!document.body.classList.contains('md3e-has-wallpaper') && ensureMainFluidEngine() && mainFluidEngine.isReady());
    if (hasMainFluid) {
      mainFluidEngine.setPalette(palette, !mainFluidEngine.hasTexture());
    }
    var hasPlayerFluid = Boolean(playerFluidEngine && playerFluidEngine.isReady());
    if (hasPlayerFluid) {
      playerFluidEngine.setPalette(resolveDarkStagePalette(palette, curCfg), !playerFluidEngine.hasTexture());
    }
    if (!hasMainFluid || (curCfg && curCfg.playerBgMode === 'theme-bg' && !hasPlayerFluid)) {
      applyBakedOrbTextures(palette);
    }
    if (!auroraLayerA || !auroraLayerB) return;

    var key = palette.mode + '|' + palette.primary.join(',') + '|' + palette.tertiary.join(',') + '|' + palette.secondary.join(',');
    if (key === lastAuroraKey) return;
    var hadPrev = Boolean(lastAuroraKey);
    lastAuroraKey = key;

    var isLight = palette.mode === 'light';
    var pRgb = palette.primary.join(', ');
    var tRgb = palette.tertiary.join(', ');
    var sRgb = palette.secondary.join(', ');
    var a1 = isLight ? '0.28' : '0.56';
    var a2 = isLight ? '0.22' : '0.44';
    var a3 = isLight ? '0.18' : '0.36';
    var grad =
      'radial-gradient(ellipse 68% 58% at 18% 20%, rgba(' + pRgb + ', ' + a1 + ') 0%, rgba(' + pRgb + ', 0) 70%), ' +
      'radial-gradient(ellipse 60% 54% at 86% 24%, rgba(' + tRgb + ', ' + a2 + ') 0%, rgba(' + tRgb + ', 0) 72%), ' +
      'radial-gradient(ellipse 70% 56% at 52% 90%, rgba(' + sRgb + ', ' + a3 + ') 0%, rgba(' + sRgb + ', 0) 72%)';

    if (!hadPrev) {
      var curLayer = auroraActiveIdx === 0 ? auroraLayerA : auroraLayerB;
      curLayer.style.background = grad;
      curLayer.classList.add('is-active');
    } else {
      var nextIdx = auroraActiveIdx === 0 ? 1 : 0;
      var nextLayer = nextIdx === 0 ? auroraLayerA : auroraLayerB;
      var prevLayer = auroraActiveIdx === 0 ? auroraLayerA : auroraLayerB;
      nextLayer.style.background = grad;
      nextLayer.classList.add('is-active');
      prevLayer.classList.remove('is-active');
      auroraActiveIdx = nextIdx;
    }
    syncAuroraAnimationState();
  }

  function revokeBakedUrl() {
    if (bakedObjectUrl) {
      try { URL.revokeObjectURL(bakedObjectUrl); } catch (e) {}
      bakedObjectUrl = '';
    }
  }

  function revokeSidebarBakedUrl() {
    if (bakedSidebarUrl) {
      if (bakedSidebarUrl.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(bakedSidebarUrl); } catch (e) {}
      }
      bakedSidebarUrl = '';
    }
    lastSidebarBakeKey = '';
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.remove('md3e-sidebar-baked');
    }
  }

  function buildSidebarBakeKey(url, cfg) {
    var vpW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1320;
    var vpH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 820;
    var isLight = typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-light');
    return [
      url || '',
      cfg.bgBlur,
      cfg.bgBrightness,
      cfg.bgSaturate,
      cfg.bgScrimOpacity,
      cfg.bgScrimStyle,
      cfg.bgFit,
      cfg.bgPosition,
      cfg.glassBlur != null ? cfg.glassBlur : 10,
      isLight ? 1 : 0,
      Math.round(vpW / 32),
      Math.round(vpH / 32)
    ].join('|');
  }

  function canUseSidebarBake(cfg) {
    if (!cfg || !currentUrl || cfg.bgMode === 'aurora') return false;
    if (cfg.perfBoost === false || cfg.glassQuality !== 'balanced') return false;
    var hasMotionBg = Boolean(cfg.bgKenBurns || cfg.bgParallax);
    if (hasMotionBg) return false;
    var activeSidebarOpacity = cfg.sidebarCustomOpacity != null ? Number(cfg.sidebarCustomOpacity) : 24;
    return activeSidebarOpacity > 0;
  }

  function shrinkCanvas(c) {
    if (c) {
      c.width = 1;
      c.height = 1;
    }
  }

  function preDecodeImageUrl(url) {
    if (!url || typeof Image !== 'function') return Promise.resolve();
    return new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (!settled) {
          settled = true;
          resolve();
        }
      }
      var probe = new Image();
      if (typeof probe.decode === 'function') {
        probe.onload = function () {
          probe.decode().then(done, done);
        };
      } else {
        probe.onload = done;
      }
      probe.onerror = done;
      probe.src = url;
      if (probe.complete && (probe.naturalWidth > 0)) {
        if (typeof probe.decode === 'function') {
          probe.decode().then(done, done);
        } else {
          done();
        }
      }
    });
  }

  function applyTriangularDither(ctx, w, h, strength) {
    if (!ctx || !ctx.getImageData || !ctx.putImageData) return;
    try {
      var imgData = ctx.getImageData(0, 0, w, h);
      var data = imgData.data;
      var amp = typeof strength === 'number' ? strength : 0.75;
      for (var y = 0; y < h; y++) {
        var rowOff = y * w;
        for (var x = 0; x < w; x++) {
          var d = (ign(x, y) - 0.5) * amp;
          var p = (rowOff + x) * 4;
          var r = Math.round(data[p] + d);
          var g = Math.round(data[p + 1] + d);
          var b = Math.round(data[p + 2] + d);
          data[p] = r < 0 ? 0 : (r > 255 ? 255 : r);
          data[p + 1] = g < 0 ? 0 : (g > 255 ? 255 : g);
          data[p + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } catch (e) {}
  }

  function scheduleReleaseSourceImg() {
    if (releaseSourceImgTimer !== null) {
      clearTimeout(releaseSourceImgTimer);
      releaseSourceImgTimer = null;
    }
    releaseSourceImgTimer = setTimeout(function () {
      releaseSourceImgTimer = null;
      if (!bakeTimer && !sidebarBakeTimer) {
        activeSourceImg = null;
      }
    }, 2000);
    if (releaseSourceImgTimer && typeof releaseSourceImgTimer.unref === 'function') {
      releaseSourceImgTimer.unref();
    }
  }

  function drawDownsampledBlur(img, dstCtx, dstW, dstH, blurPx, briNum, satNum, dx, dy, dw, dh, fillBg) {
    var briStr = Number(briNum || 1).toFixed(2);
    var satStr = Number(satNum || 1).toFixed(2);
    var colorFilter = '';
    if (briStr !== '1.00') colorFilter += 'brightness(' + briStr + ') ';
    if (satStr !== '1.00') colorFilter += 'saturate(' + satStr + ') ';

    if (!(blurPx >= 3) || dstW < 36 || dstH < 36) {
      var directFilter = (blurPx > 0.2 ? ('blur(' + blurPx.toFixed(1) + 'px) ') : '') + colorFilter;
      dstCtx.fillStyle = fillBg || '#0a0c14';
      dstCtx.fillRect(0, 0, dstW, dstH);
      dstCtx.imageSmoothingEnabled = true;
      dstCtx.imageSmoothingQuality = 'high';
      dstCtx.filter = directFilter ? directFilter.trim() : 'none';
      dstCtx.drawImage(img, dx, dy, dw, dh);
      dstCtx.filter = 'none';
      return;
    }

    var down = blurPx >= 18 ? 4 : (blurPx >= 7 ? 3 : 2);
    if (dstW <= 180 && down > 2) down = 2;
    var pw = Math.max(36, Math.round(dstW / down));
    var ph = Math.max(36, Math.round(dstH / down));
    var pScaleX = pw / dstW;
    var pScaleY = ph / dstH;
    var smallBlur = Math.max(1.0, blurPx * Math.min(pScaleX, pScaleY));
    var pad = Math.min(18, Math.max(4, Math.ceil(smallBlur * 2)));
    var bufW = pw + pad * 2;
    var bufH = ph + pad * 2;

    if (!blurMipCanvas) blurMipCanvas = document.createElement('canvas');
    if (!blurPyramidCanvas) blurPyramidCanvas = document.createElement('canvas');
    blurMipCanvas.width = bufW;
    blurMipCanvas.height = bufH;
    blurPyramidCanvas.width = bufW;
    blurPyramidCanvas.height = bufH;

    var mCtx = blurMipCanvas.getContext('2d');
    var pCtx = blurPyramidCanvas.getContext('2d');
    if (!mCtx || !pCtx) {
      shrinkCanvas(blurMipCanvas);
      shrinkCanvas(blurPyramidCanvas);
      return;
    }

    try {
      mCtx.fillStyle = fillBg || '#0a0c14';
      mCtx.fillRect(0, 0, bufW, bufH);
      mCtx.imageSmoothingEnabled = true;
      mCtx.imageSmoothingQuality = 'high';
      mCtx.drawImage(img, pad + dx * pScaleX, pad + dy * pScaleY, dw * pScaleX, dh * pScaleY);

      pCtx.fillStyle = fillBg || '#0a0c14';
      pCtx.fillRect(0, 0, bufW, bufH);
      pCtx.imageSmoothingEnabled = true;
      pCtx.imageSmoothingQuality = 'high';
      pCtx.filter = ('blur(' + smallBlur.toFixed(1) + 'px) ' + colorFilter).trim();
      pCtx.drawImage(blurMipCanvas, 0, 0, bufW, bufH);
      pCtx.filter = 'none';

      dstCtx.imageSmoothingEnabled = true;
      dstCtx.imageSmoothingQuality = 'high';
      dstCtx.drawImage(blurPyramidCanvas, pad, pad, pw, ph, 0, 0, dstW, dstH);
    } finally {
      shrinkCanvas(blurMipCanvas);
      shrinkCanvas(blurPyramidCanvas);
    }
  }

  function bakeSidebarFrostToCanvas(img, cfg) {
    if (!img || !img.complete || !(img.naturalWidth > 0)) return Promise.resolve(null);
    var srcW = img.naturalWidth;
    var srcH = img.naturalHeight;
    var vpW = Math.max(640, (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1320);
    var vpH = Math.max(480, (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 820);
    var sidebarW = 224;
    var outW = 128;
    var s = outW / sidebarW;
    var outH = Math.max(160, Math.min(560, Math.round(vpH * s)));

    if (!sidebarBakeCanvas) {
      sidebarBakeCanvas = document.createElement('canvas');
    }
    sidebarBakeCanvas.width = outW;
    sidebarBakeCanvas.height = outH;
    var ctx = sidebarBakeCanvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    var isLight = typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-light');
    var fitScale = cfg.bgFit === 'contain' ? Math.min(vpW / srcW, vpH / srcH) : Math.max(vpW / srcW, vpH / srcH);
    var overscale = 1.04 + (cfg.bgBlur || 0) * 0.004;
    var drawW = srcW * fitScale * overscale;
    var drawH = srcH * fitScale * overscale;
    var offsetX = (vpW - drawW) * 0.5;
    var posFactor = cfg.bgPosition === 'top' ? 0 : (cfg.bgPosition === 'bottom' ? 1 : 0.5);
    var offsetY = (vpH - drawH) * posFactor;

    var glassBlurPx = cfg.glassBlur != null ? Number(cfg.glassBlur) : 10;
    var totalBlur = Math.max(2, ((cfg.bgBlur || 0) + glassBlurPx + 2) * s);
    var satBoost = ((cfg.bgSaturate || 100) / 100) * (isLight ? 1.45 : 1.35);
    var briBoost = (cfg.bgBrightness || 100) / 100;

    try {
      drawDownsampledBlur(
        img, ctx, outW, outH, totalBlur, briBoost, satBoost,
        offsetX * s, offsetY * s, drawW * s, drawH * s,
        isLight ? '#eef2fc' : '#0a0c14'
      );

      var scrimRgb = isLight ? '246, 248, 255' : '6, 8, 14';
      var scrimBase = isLight
        ? (cfg.bgScrimOpacity <= 0 ? 0 : Math.min(0.86, Math.max(0.42, (cfg.bgScrimOpacity / 100) * 1.18)))
        : ((cfg.bgScrimOpacity || 0) / 100);
      if (scrimBase > 0.005) {
        if (cfg.bgScrimStyle === 'solid') {
          ctx.fillStyle = 'rgba(' + scrimRgb + ', ' + scrimBase.toFixed(3) + ')';
          ctx.fillRect(0, 0, outW, outH);
        } else if (cfg.bgScrimStyle === 'tonal' && lastPaletteCache) {
          var gTonal = ctx.createLinearGradient(0, 0, outW, outH);
          var slRgb = (lastPaletteCache.surfaceLowest || [10, 12, 20]).join(', ');
          var sfRgb = (lastPaletteCache.surface || [16, 18, 28]).join(', ');
          gTonal.addColorStop(0, 'rgba(' + slRgb + ', ' + (scrimBase * 0.88).toFixed(3) + ')');
          gTonal.addColorStop(1, 'rgba(' + sfRgb + ', ' + scrimBase.toFixed(3) + ')');
          ctx.fillStyle = gTonal;
          ctx.fillRect(0, 0, outW, outH);
        } else {
          var edgeMul = isLight ? 1.08 : 1.16;
          var midMul = isLight ? 0.98 : 0.94;
          var gVig = ctx.createLinearGradient(0, 0, 0, outH);
          gVig.addColorStop(0, 'rgba(' + scrimRgb + ', ' + Math.min(0.92, scrimBase * edgeMul).toFixed(3) + ')');
          gVig.addColorStop(0.5, 'rgba(' + scrimRgb + ', ' + Math.min(0.92, scrimBase * midMul).toFixed(3) + ')');
          gVig.addColorStop(1, 'rgba(' + scrimRgb + ', ' + Math.min(0.92, scrimBase * edgeMul).toFixed(3) + ')');
          ctx.fillStyle = gVig;
          ctx.fillRect(0, 0, outW, outH);
        }
      }
      applyTriangularDither(ctx, outW, outH, 0.85);
    } catch (e) {
      shrinkCanvas(sidebarBakeCanvas);
      return Promise.resolve(null);
    }

    return new Promise(function (resolve) {
      function shrinkSidebarCanvas() {
        shrinkCanvas(sidebarBakeCanvas);
      }
      try {
        if (typeof sidebarBakeCanvas.toBlob === 'function') {
          sidebarBakeCanvas.toBlob(function (blob) {
            shrinkSidebarCanvas();
            if (blob && blob.size > 0) {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve(null);
            }
          }, 'image/png');
        } else {
          var dataUrl = sidebarBakeCanvas.toDataURL('image/png');
          shrinkSidebarCanvas();
          resolve(dataUrl);
        }
      } catch (e) {
        shrinkSidebarCanvas();
        resolve(null);
      }
    });
  }

  function applySidebarFrostVar(url) {
    var val = url ? ('url("' + url.replace(/"/g, '\\"') + '")') : 'none';
    if (stageEl && stageEl.style) {
      stageEl.style.setProperty('--md3e-sidebar-frost-img', val);
    }
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style) {
      document.documentElement.style.setProperty('--md3e-sidebar-frost-img', val);
    }
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('md3e-sidebar-baked', Boolean(url));
    }
  }

  function scheduleSidebarBake(cfg) {
    if (sidebarBakeTimer) {
      clearTimeout(sidebarBakeTimer);
      sidebarBakeTimer = null;
    }
    if (!canUseSidebarBake(cfg)) {
      if (bakedSidebarUrl) {
        revokeSidebarBakedUrl();
        applySidebarFrostVar('');
      }
      return;
    }
    if (!activeSourceImg || !currentUrl) return;
    var targetUrl = currentUrl;
    var nextKey = buildSidebarBakeKey(targetUrl, cfg);
    if (nextKey === lastSidebarBakeKey && bakedSidebarUrl) return;

    sidebarBakeTimer = setTimeout(function () {
      sidebarBakeTimer = null;
      if (currentUrl !== targetUrl || !activeSourceImg || !canUseSidebarBake(cfg)) return;
      bakeSidebarFrostToCanvas(activeSourceImg, cfg).then(function (newSidebarUrl) {
        if (!newSidebarUrl || currentUrl !== targetUrl || !canUseSidebarBake(cfg)) {
          if (newSidebarUrl && newSidebarUrl.indexOf('blob:') === 0) {
            try { URL.revokeObjectURL(newSidebarUrl); } catch (e) {}
          }
          return;
        }
        revokeSidebarBakedUrl();
        bakedSidebarUrl = newSidebarUrl;
        lastSidebarBakeKey = nextKey;
        applySidebarFrostVar(newSidebarUrl);
        scheduleReleaseSourceImg();
      });
    }, 180);
    if (sidebarBakeTimer && typeof sidebarBakeTimer.unref === 'function') {
      sidebarBakeTimer.unref();
    }
  }

  function setLayerBackground(layer, bgUrl, isBaked) {
    if (!layer) return;
    layer.style.backgroundImage = bgUrl ? ('url("' + bgUrl.replace(/"/g, '\\"') + '")') : '';
    layer.classList.toggle('is-baked', Boolean(isBaked));
  }

  function bakeWallpaperToCanvas(img, cfg) {
    if (!img || !img.complete || !(img.naturalWidth > 0)) return Promise.resolve(null);
    var srcW = img.naturalWidth;
    var srcH = img.naturalHeight;
    var vpMax = Math.min(1152, Math.max(960, Math.round((typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1320) * 0.88)));
    var maxW = cfg.bgBlur >= 12 ? 320 : (cfg.bgBlur >= 6 ? 512 : (cfg.bgBlur >= 2 ? 840 : vpMax));
    var scaleRatio = srcW > maxW ? (maxW / srcW) : 1;
    var w = Math.max(1, Math.round(srcW * scaleRatio));
    var h = Math.max(1, Math.round(srcH * scaleRatio));

    if (!wallpaperBakeCanvas) {
      wallpaperBakeCanvas = document.createElement('canvas');
    }
    var canvas = wallpaperBakeCanvas;
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    var scaledBlur = Math.max(0, cfg.bgBlur * scaleRatio);
    var baseOverscale = 1.04 + cfg.bgBlur * 0.004;
    var overscale = (cfg.bgKenBurns || cfg.bgParallax) ? Math.max(1.08, baseOverscale) : baseOverscale;
    var dw = w * overscale;
    var dh = h * overscale;
    var dx = (w - dw) / 2;
    var dy = (h - dh) / 2;

    try {
      drawDownsampledBlur(
        img, ctx, w, h, scaledBlur,
        cfg.bgBrightness / 100, cfg.bgSaturate / 100,
        dx, dy, dw, dh, '#080a10'
      );
      if (cfg.bgBlur >= 6) {
        applyTriangularDither(ctx, w, h, 0.75);
      }
    } catch (e) {
      shrinkCanvas(wallpaperBakeCanvas);
      return Promise.resolve(null);
    }

    var wpMime = cfg.bgBlur >= 6 ? 'image/png' : 'image/jpeg';
    var wpQual = cfg.bgBlur >= 6 ? undefined : 0.90;

    return new Promise(function (resolve) {
      function shrinkBakeCanvas() {
        if (wallpaperBakeCanvas) {
          wallpaperBakeCanvas.width = 1;
          wallpaperBakeCanvas.height = 1;
        }
      }
      try {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(function (blob) {
            shrinkBakeCanvas();
            if (blob && blob.size > 0) {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve(null);
            }
          }, wpMime, wpQual);
        } else {
          var dataUrl = canvas.toDataURL(wpMime, wpQual);
          shrinkBakeCanvas();
          resolve(dataUrl);
        }
      } catch (e) {
        shrinkBakeCanvas();
        resolve(null);
      }
    });
  }

  function scheduleBake(cfg) {
    if (bakeTimer) clearTimeout(bakeTimer);
    if (!activeSourceImg || !currentUrl) return;
    var targetUrl = currentUrl;
    var bakeKey = targetUrl + '|' + cfg.bgBlur + '|' + cfg.bgBrightness + '|' + cfg.bgSaturate + '|' + Boolean(cfg.bgKenBurns || cfg.bgParallax);
    if (bakeKey === lastBakeKey && bakedObjectUrl) return;

    bakeTimer = setTimeout(function () {
      bakeTimer = null;
      if (currentUrl !== targetUrl || !activeSourceImg) return;
      bakeWallpaperToCanvas(activeSourceImg, cfg).then(function (newBakedUrl) {
        if (!newBakedUrl || currentUrl !== targetUrl) {
          if (newBakedUrl && newBakedUrl.indexOf('blob:') === 0) {
            try { URL.revokeObjectURL(newBakedUrl); } catch (e) {}
          }
          return;
        }
        revokeBakedUrl();
        bakedObjectUrl = newBakedUrl;
        lastBakeKey = bakeKey;
        var activeLayer = activeLayerIndex === 0 ? layerA : layerB;
        setLayerBackground(activeLayer, newBakedUrl, true);
        scheduleReleaseSourceImg();
      });
    }, 220);
    if (bakeTimer && typeof bakeTimer.unref === 'function') {
      bakeTimer.unref();
    }
  }

  function clearMainLayerInstant(layer) {
    if (!layer) return;
    layer.style.transition = 'none';
    layer.classList.remove('is-active');
    layer.style.zIndex = '0';
    setLayerBackground(layer, '', false);
    if (typeof layer.offsetWidth === 'number') void layer.offsetWidth;
    layer.style.transition = '';
  }

  function revokePendingMainUrl() {
    if (pendingRevokeMainUrl && pendingRevokeMainUrl !== bakedObjectUrl && pendingRevokeMainUrl.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(pendingRevokeMainUrl); } catch (e) {}
    }
    pendingRevokeMainUrl = '';
  }

  function scheduleClearInactiveLayer(prevLayer, nextLayer, urlToRevoke, swapSeq) {
    if (prevLayerClearTimer !== null) {
      clearTimeout(prevLayerClearTimer);
      prevLayerClearTimer = null;
      revokePendingMainUrl();
    }
    pendingRevokeMainUrl = urlToRevoke || '';
    if (!prevLayer) {
      if (nextLayer) nextLayer.style.zIndex = '0';
      revokePendingMainUrl();
      return;
    }
    prevLayerClearTimer = setTimeout(function () {
      prevLayerClearTimer = null;
      if (swapSeq !== mainSwapSeq) return;
      clearMainLayerInstant(prevLayer);
      if (nextLayer) nextLayer.style.zIndex = '0';
      revokePendingMainUrl();
    }, 600);
    if (prevLayerClearTimer && typeof prevLayerClearTimer.unref === 'function') {
      prevLayerClearTimer.unref();
    }
  }

  function commitMainLayerSwap(targetUrl, isBaked, prevBakedToRevoke, swapSeq, urlGuard) {
    preDecodeImageUrl(targetUrl).then(function () {
      if (swapSeq !== mainSwapSeq || currentUrl !== urlGuard) {
        if (isBaked && targetUrl && targetUrl !== bakedObjectUrl && targetUrl.indexOf('blob:') === 0) {
          try { URL.revokeObjectURL(targetUrl); } catch (e) {}
        }
        return;
      }
      if (prevLayerClearTimer !== null) {
        clearTimeout(prevLayerClearTimer);
        prevLayerClearTimer = null;
        var staleLayer = activeLayerIndex === 0 ? layerB : layerA;
        clearMainLayerInstant(staleLayer);
        var activeCur = activeLayerIndex === 0 ? layerA : layerB;
        if (activeCur) activeCur.style.zIndex = '0';
        revokePendingMainUrl();
      }
      var nextIdx = activeLayerIndex === 0 ? 1 : 0;
      var nextLayer = nextIdx === 0 ? layerA : layerB;
      var prevLayer = activeLayerIndex === 0 ? layerA : layerB;
      var hasPrev = Boolean(prevLayer && prevLayer.classList.contains('is-active') && prevLayer.style.backgroundImage);

      if (!hasPrev) {
        if (prevLayer) clearMainLayerInstant(prevLayer);
        nextLayer.style.zIndex = '0';
        setLayerBackground(nextLayer, targetUrl, isBaked);
        nextLayer.classList.add('is-active');
        activeLayerIndex = nextIdx;
        if (prevBakedToRevoke && prevBakedToRevoke !== bakedObjectUrl && prevBakedToRevoke.indexOf('blob:') === 0) {
          try { URL.revokeObjectURL(prevBakedToRevoke); } catch (e) {}
        }
        document.body.classList.add('md3e-has-wallpaper');
        syncAuroraAnimationState();
        scheduleReleaseSourceImg();
        return;
      }

      prevLayer.style.zIndex = '0';
      nextLayer.style.transition = 'none';
      nextLayer.classList.remove('is-active');
      nextLayer.style.zIndex = '1';
      setLayerBackground(nextLayer, targetUrl, isBaked);
      if (typeof nextLayer.offsetWidth === 'number') void nextLayer.offsetWidth;
      nextLayer.style.transition = '';

      var finishFade = function () {
        if (swapSeq !== mainSwapSeq || currentUrl !== urlGuard) return;
        nextLayer.classList.add('is-active');
        activeLayerIndex = nextIdx;
        scheduleClearInactiveLayer(prevLayer, nextLayer, prevBakedToRevoke, swapSeq);
        document.body.classList.add('md3e-has-wallpaper');
        syncAuroraAnimationState();
        scheduleReleaseSourceImg();
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          if (swapSeq !== mainSwapSeq || currentUrl !== urlGuard) return;
          requestAnimationFrame(finishFade);
        });
      } else {
        finishFade();
      }
    });
  }

  function crossfadeToUrl(url, cfg) {
    ensureStage();
    if (!url) {
      ++mainSwapSeq;
      if (prevLayerClearTimer !== null) {
        clearTimeout(prevLayerClearTimer);
        prevLayerClearTimer = null;
      }
      revokePendingMainUrl();
      if (sidebarBakeTimer) {
        clearTimeout(sidebarBakeTimer);
        sidebarBakeTimer = null;
      }
      currentUrl = '';
      activeSourceImg = null;
      activeSourceUrl = '';
      lastBakeKey = '';
      revokeBakedUrl();
      revokeSidebarBakedUrl();
      applySidebarFrostVar('');
      clearMainLayerInstant(layerA);
      clearMainLayerInstant(layerB);
      document.body.classList.remove('md3e-has-wallpaper');
      syncAuroraAnimationState();
      return;
    }
    if (url === currentUrl) return;
    currentUrl = url;
    var swapSeq = ++mainSwapSeq;
    lastBakeKey = '';
    lastSidebarBakeKey = '';
    if (stageEl) attachDitherTile(stageEl.querySelector('#md3e-bg-dither'));

    var img = new Image();
    if (!url.startsWith('blob:') && !url.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = function () {
      if (currentUrl !== url || swapSeq !== mainSwapSeq) return;
      activeSourceImg = img;
      activeSourceUrl = url;

      var rgb = MD3E.ColorEngine.extractDominantColorFromImage(img);
      if (rgb && typeof onWallpaperColorCb === 'function') {
        onWallpaperColorCb(rgb, url);
      }

      var curCfg = cfg || MD3E.Config.get();
      var startBake = function () {
        if (currentUrl !== url || swapSeq !== mainSwapSeq) return;
        scheduleSidebarBake(curCfg);
        bakeWallpaperToCanvas(img, curCfg).then(function (newBakedUrl) {
          if (currentUrl !== url || swapSeq !== mainSwapSeq) {
            if (newBakedUrl && newBakedUrl.indexOf('blob:') === 0) {
              try { URL.revokeObjectURL(newBakedUrl); } catch (e) {}
            }
            return;
          }
          var prevBakedToRevoke = bakedObjectUrl;
          var targetUrl;
          var isBaked = false;
          if (newBakedUrl) {
            bakedObjectUrl = newBakedUrl;
            lastBakeKey = url + '|' + curCfg.bgBlur + '|' + curCfg.bgBrightness + '|' + curCfg.bgSaturate + '|' + Boolean(curCfg.bgKenBurns || curCfg.bgParallax);
            targetUrl = newBakedUrl;
            isBaked = true;
          } else {
            bakedObjectUrl = '';
            targetUrl = url;
          }
          commitMainLayerSwap(targetUrl, isBaked, prevBakedToRevoke, swapSeq, url);
        });
      };
      if (curCfg.bgMode === 'cover' && curCfg.bgBlur > 0) {
        if (typeof requestIdleCallback === 'function') {
          requestIdleCallback(startBake, { timeout: 140 });
        } else {
          var bakeDelay = setTimeout(startBake, 100);
          if (bakeDelay && typeof bakeDelay.unref === 'function') bakeDelay.unref();
        }
      } else {
        startBake();
      }
    };
    img.onerror = function () {
      if (currentUrl !== url || swapSeq !== mainSwapSeq) return;
      activeSourceImg = null;
      activeSourceUrl = '';
      revokeSidebarBakedUrl();
      applySidebarFrostVar('');
      var prevBakedToRevoke = bakedObjectUrl;
      bakedObjectUrl = '';
      commitMainLayerSwap(url, false, prevBakedToRevoke, swapSeq, url);
    };
    img.src = url;
  }

  function ensureBgVarsStyleEl() {
    if (!bgVarsStyleEl || !document.head.contains(bgVarsStyleEl)) {
      bgVarsStyleEl = document.getElementById('md3e-bg-vars');
      if (!bgVarsStyleEl) {
        bgVarsStyleEl = document.createElement('style');
        bgVarsStyleEl.id = 'md3e-bg-vars';
        document.head.appendChild(bgVarsStyleEl);
      }
    }
    return bgVarsStyleEl;
  }

  function applyVisualFilters(cfg) {
    ensureStage();
    var blurPx = cfg.bgBlur;
    var overscale = (1.04 + blurPx * 0.0036).toFixed(3);
    var isLight = document.body.classList.contains('md3e-light');
    var effectiveScrimAlpha = isLight
      ? (cfg.bgScrimOpacity <= 0 ? 0 : Math.min(0.86, Math.max(0.42, (cfg.bgScrimOpacity / 100) * 1.18)))
      : (cfg.bgScrimOpacity / 100);
    var scrimAlphaStr = effectiveScrimAlpha.toFixed(2);
    var scrimRgbStr = isLight ? '246, 248, 255' : '6, 8, 14';
    var brightnessStr = (cfg.bgBrightness / 100).toFixed(2);
    var saturateStr = (cfg.bgSaturate / 100).toFixed(2);
    var auroraBriStr = ((cfg.auroraBrightness != null ? cfg.auroraBrightness : 100) / 100).toFixed(2);
    var auroraConStr = ((cfg.auroraContrast != null ? cfg.auroraContrast : 100) / 100).toFixed(2);
    var playerBriStr = ((cfg.playerBgBrightness != null ? cfg.playerBgBrightness : 100) / 100).toFixed(2);
    var playerConStr = ((cfg.playerBgContrast != null ? cfg.playerBgContrast : 100) / 100).toFixed(2);
    var auroraFilters = [];
    if (auroraBriStr !== '1.00') auroraFilters.push('brightness(' + auroraBriStr + ')');
    if (auroraConStr !== '1.00') auroraFilters.push('contrast(' + auroraConStr + ')');
    var auroraFilterStr = auroraFilters.length ? auroraFilters.join(' ') : 'none';
    var playerFilters = [];
    if (playerBriStr !== '1.00') playerFilters.push('brightness(' + playerBriStr + ')');
    if (playerConStr !== '1.00') playerFilters.push('contrast(' + playerConStr + ')');
    var playerFilterStr = playerFilters.length ? playerFilters.join(' ') : 'none';
    var playerScrimVal = (cfg.playerBgScrim != null ? cfg.playerBgScrim : 38) / 100;
    var playerScrimInner = (playerScrimVal * 0.36).toFixed(3);
    var playerScrimOuter = Math.min(0.92, playerScrimVal * 1.10).toFixed(3);
    var bgPosStr = 'center ' + cfg.bgPosition;
    var sidebarFrostVal = bakedSidebarUrl ? ('url("' + bakedSidebarUrl.replace(/"/g, '\\"') + '")') : 'none';

    var cssVarsKey = [
      blurPx, overscale, scrimAlphaStr, scrimRgbStr,
      brightnessStr, saturateStr, auroraBriStr, auroraConStr,
      playerBriStr, playerConStr, playerScrimInner, playerScrimOuter,
      cfg.bgFit, bgPosStr,
      Boolean(bakedSidebarUrl), sidebarFrostVal
    ].join('|');

    var visualKey = [
      cssVarsKey,
      cfg.bgScrimStyle, Boolean(cfg.bgKenBurns), Boolean(cfg.bgParallax),
      Boolean(cfg.auroraDynamic), cfg.auroraSpeed, cfg.auroraFps, cfg.motionIntensity,
      Boolean(cfg.perfBoost !== false), cfg.glassQuality, cfg.glassBlur,
      cfg.sidebarCustomOpacity
    ].join('|');

    if (visualKey !== lastVisualFilterKey) {
      lastVisualFilterKey = visualKey;
      if (cssVarsKey !== lastCssVarsKey) {
        lastCssVarsKey = cssVarsKey;
        var varsCss =
          ':root, html.md3e-glass-active, #md3e-bg-stage {\n' +
          '  --md3e-bg-blur: ' + blurPx + 'px !important;\n' +
          '  --md3e-bg-overscale: ' + overscale + ' !important;\n' +
          '  --md3e-bg-brightness: ' + brightnessStr + ' !important;\n' +
          '  --md3e-bg-saturate: ' + saturateStr + ' !important;\n' +
          '  --md3e-aurora-brightness: ' + auroraBriStr + ' !important;\n' +
          '  --md3e-aurora-contrast: ' + auroraConStr + ' !important;\n' +
          '  --md3e-aurora-filter: ' + auroraFilterStr + ' !important;\n' +
          '  --md3e-player-bg-brightness: ' + playerBriStr + ' !important;\n' +
          '  --md3e-player-bg-contrast: ' + playerConStr + ' !important;\n' +
          '  --md3e-player-bg-filter: ' + playerFilterStr + ' !important;\n' +
          '  --md3e-player-scrim-inner: ' + playerScrimInner + ' !important;\n' +
          '  --md3e-player-scrim-outer: ' + playerScrimOuter + ' !important;\n' +
          '  --md3e-bg-fit: ' + cfg.bgFit + ' !important;\n' +
          '  --md3e-bg-pos: ' + bgPosStr + ' !important;\n' +
          '  --md3e-scrim-opacity: ' + scrimAlphaStr + ' !important;\n' +
          '  --md3e-scrim-rgb: ' + scrimRgbStr + ' !important;\n' +
          '  --md3e-sidebar-frost-img: ' + sidebarFrostVal + ' !important;\n' +
          '}';
        var bgVarsEl = ensureBgVarsStyleEl();
        if (bgVarsEl.textContent !== varsCss) {
          bgVarsEl.textContent = varsCss;
        }
      }

      scrimEl.classList.remove('scrim-solid', 'scrim-tonal', 'scrim-vignette');
      scrimEl.classList.add('scrim-' + cfg.bgScrimStyle);

      document.body.classList.toggle('md3e-bg-kenburns', Boolean(cfg.bgKenBurns) && cfg.motionIntensity !== 'reduced');
      parallaxEnabled = Boolean(cfg.bgParallax && cfg.motionIntensity === 'expressive');
      syncParallaxListeners();
      if (!parallaxEnabled) {
        if (layerA) layerA.style.transform = '';
        if (layerB) layerB.style.transform = '';
      }
      if (mainFluidEngine) mainFluidEngine.markDirty();
      if (playerFluidEngine) playerFluidEngine.markDirty();
      syncAuroraAnimationState();
    }

    // During live slider adjustments, restore unbaked image for instant feedback then debounced re-bake
    var expectedKey = currentUrl ? (currentUrl + '|' + cfg.bgBlur + '|' + cfg.bgBrightness + '|' + cfg.bgSaturate + '|' + Boolean(cfg.bgKenBurns || cfg.bgParallax)) : '';
    var needsMainBake = Boolean(currentUrl && expectedKey !== lastBakeKey);
    var needsSidebarBake = Boolean(canUseSidebarBake(cfg) && buildSidebarBakeKey(currentUrl, cfg) !== lastSidebarBakeKey);

    if ((needsMainBake || needsSidebarBake) && activeSourceImg && activeSourceUrl === currentUrl) {
      if (needsMainBake) {
        var activeLayer = activeLayerIndex === 0 ? layerA : layerB;
        setLayerBackground(activeLayer, activeSourceUrl, false);
        scheduleBake(cfg);
      }
      if (needsSidebarBake) {
        scheduleSidebarBake(cfg);
      }
    } else if ((needsMainBake || needsSidebarBake) && currentUrl && !activeSourceImg) {
      var reloadUrl = currentUrl;
      var reloadImg = new Image();
      if (!reloadUrl.startsWith('blob:') && !reloadUrl.startsWith('data:')) {
        reloadImg.crossOrigin = 'anonymous';
      }
      reloadImg.onload = function () {
        if (currentUrl !== reloadUrl) return;
        activeSourceImg = reloadImg;
        activeSourceUrl = reloadUrl;
        var latestCfg = MD3E.Config.peek ? MD3E.Config.peek() : cfg;
        var latestExpected = reloadUrl + '|' + latestCfg.bgBlur + '|' + latestCfg.bgBrightness + '|' + latestCfg.bgSaturate + '|' + Boolean(latestCfg.bgKenBurns || latestCfg.bgParallax);
        if (latestExpected !== lastBakeKey) {
          scheduleBake(latestCfg);
        }
        scheduleSidebarBake(latestCfg);
      };
      reloadImg.src = reloadUrl;
    } else if (!canUseSidebarBake(cfg) && bakedSidebarUrl) {
      revokeSidebarBakedUrl();
      applySidebarFrostVar('');
    }
  }

  async function syncFromConfig(cfg, coverUrl) {
    ensureStage();
    applyVisualFilters(cfg);

    if (cfg.bgMode === 'aurora') {
      crossfadeToUrl('', cfg);
      return;
    }

    if (cfg.bgMode === 'cover') {
      crossfadeToUrl(coverUrl || '', cfg);
      return;
    }

    if (cfg.bgMode === 'url') {
      crossfadeToUrl(cfg.bgUrl || '', cfg);
      return;
    }

    if (cfg.bgMode === 'custom') {
      var gallery = loadGalleryMeta();
      var chosen = null;
      for (var i = 0; i < gallery.length; i++) {
        if (gallery[i].id === cfg.bgCustomId) {
          chosen = gallery[i];
          break;
        }
      }
      if (!chosen && gallery.length > 0) chosen = gallery[0];
      if (!chosen) {
        crossfadeToUrl('', cfg);
        return;
      }
      var blobUrl = await resolveWallpaperBlobUrl(chosen);
      crossfadeToUrl(blobUrl || '', cfg);
    }
  }

  function onParallaxResize() {
    parallaxWinW = window.innerWidth || 1;
    parallaxWinH = window.innerHeight || 1;
  }

  function onParallaxPointerMove(ev) {
    if (!parallaxEnabled || document.hidden || !currentUrl || document.body.classList.contains('md3e-vinyl-open')) return;
    var nx = (ev.clientX / parallaxWinW - 0.5) * -18;
    var ny = (ev.clientY / parallaxWinH - 0.5) * -12;
    if (Math.abs(nx - lastCommittedPx) < 0.35 && Math.abs(ny - lastCommittedPy) < 0.35) return;
    targetPx = nx;
    targetPy = ny;
    if (parallaxRaf === null) {
      parallaxRaf = requestAnimationFrame(function () {
        parallaxRaf = null;
        var now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
        var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        var minStep = curCfg.perfBoost ? 48 : 32;
        if (now - lastParallaxAt < minStep) return;
        lastParallaxAt = now;
        lastCommittedPx = targetPx;
        lastCommittedPy = targetPy;
        var activeL = (layerA && layerA.classList.contains('is-active')) ? layerA : layerB;
        var isBaked = Boolean(activeL && activeL.classList.contains('is-baked'));
        var overscale = isBaked ? '1.04' : (1.04 + curCfg.bgBlur * 0.0036).toFixed(3);
        var tf = 'translate3d(' + targetPx.toFixed(1) + 'px, ' + targetPy.toFixed(1) + 'px, 0) scale(' + overscale + ')';
        if (layerA && layerA.classList.contains('is-active')) layerA.style.transform = tf;
        if (layerB && layerB.classList.contains('is-active')) layerB.style.transform = tf;
      });
    }
  }

  function syncParallaxListeners() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (parallaxEnabled && !parallaxBound) {
      parallaxBound = true;
      onParallaxResize();
      window.addEventListener('resize', onParallaxResize, { passive: true });
      window.addEventListener('pointermove', onParallaxPointerMove, { passive: true });
    } else if (!parallaxEnabled && parallaxBound) {
      parallaxBound = false;
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onParallaxResize);
        window.removeEventListener('pointermove', onParallaxPointerMove);
      }
      if (parallaxRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(parallaxRaf);
        parallaxRaf = null;
      }
    }
  }

  function initParallax() {
    syncParallaxListeners();
  }

  function ensurePlayerStageBg() {
    var vinylContainer = document.querySelector('[class*="VinylPageContainer_"]') ||
      document.getElementById('page_pc_songplay') ||
      document.getElementById('vinyl-page-container');
    if (!vinylContainer) return null;

    playerBgEl = vinylContainer.querySelector('#md3e-player-bg');
    if (!playerBgEl) {
      playerBgEl = document.createElement('div');
      playerBgEl.id = 'md3e-player-bg';
      playerBgEl.innerHTML =
        '<div class="md3e-player-bg-layer is-a"></div>' +
        '<div class="md3e-player-bg-layer is-b"></div>' +
        '<div id="md3e-player-bg-aurora">' +
          '<div class="md3e-aurora-orb is-1"></div>' +
          '<div class="md3e-aurora-orb is-2"></div>' +
          '<div class="md3e-aurora-orb is-3"></div>' +
        '</div>' +
        '<canvas id="md3e-player-fluid" class="md3e-fluid-canvas" width="640" height="360"></canvas>' +
        '<div class="md3e-player-bg-scrim"></div>' +
        '<div class="md3e-bg-dither"></div>';
      if (vinylContainer.firstChild) {
        vinylContainer.insertBefore(playerBgEl, vinylContainer.firstChild);
      } else {
        vinylContainer.appendChild(playerBgEl);
      }
    } else {
      if (!playerBgEl.querySelector('#md3e-player-fluid') && typeof document.createElement === 'function') {
        var fEl = document.createElement('canvas');
        fEl.id = 'md3e-player-fluid';
        fEl.className = 'md3e-fluid-canvas';
        fEl.width = 640;
        fEl.height = 360;
        var dSibling = playerBgEl.querySelector('.md3e-bg-dither');
        playerBgEl.insertBefore(fEl, dSibling || null);
      }
      if (!playerBgEl.querySelector('.md3e-bg-dither')) {
        var dEl = document.createElement('div');
        dEl.className = 'md3e-bg-dither';
        playerBgEl.appendChild(dEl);
      }
    }
    playerLayerA = playerBgEl.querySelector('.md3e-player-bg-layer.is-a');
    playerLayerB = playerBgEl.querySelector('.md3e-player-bg-layer.is-b');
    playerAuroraElRef = playerBgEl.querySelector('#md3e-player-bg-aurora');
    playerFluidCanvas = playerBgEl.querySelector('#md3e-player-fluid');
    playerAuroraOrbs = playerAuroraElRef ? playerAuroraElRef.querySelectorAll('.md3e-aurora-orb') : [];
    if (!playerFluidEngine && playerFluidCanvas) {
      playerFluidEngine = createDualKawaseEngine(playerFluidCanvas, {
        onLost: function () {
          if (playerBgEl && playerBgEl.classList) playerBgEl.classList.remove('is-webgl-fluid');
          if (playerBgEl) attachDitherTile(playerBgEl.querySelector('.md3e-bg-dither'));
          syncAuroraAnimationState();
        },
        onRestored: function () {
          var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
          var mode = (curCfg && curCfg.playerBgMode) || 'cover-mesh';
          var useFluid = Boolean(mode !== 'theme-bg' || !document.body.classList.contains('md3e-has-wallpaper'));
          if (playerBgEl && playerBgEl.classList) playerBgEl.classList.toggle('is-webgl-fluid', useFluid);
          if (lastPaletteCache) playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, curCfg), true);
          if (mode !== 'theme-bg' && lastPlayerFluidCoverUrl && playerCoverImgCache && playerCoverImgCache.has(lastPlayerFluidCoverUrl)) {
            playerFluidEngine.setCoverImage(playerCoverImgCache.get(lastPlayerFluidCoverUrl), true);
          }
          playerFluidEngine.markDirty();
          syncAuroraAnimationState();
        }
      });
      if (playerFluidEngine && playerFluidEngine.isReady() && lastPaletteCache && !playerFluidEngine.hasTexture()) {
        var initCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, initCfg), true);
      }
    }
    if (!playerFluidEngine || !playerFluidEngine.isReady()) {
      attachDitherTile(playerBgEl.querySelector('.md3e-bg-dither'));
      applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
    }
    return playerBgEl;
  }

  function toMeshThumbUrl(src) {
    if (!src) return '';
    return src
      .replace(/([?&])param=\d+y\d+/gi, '$1param=200y200')
      .replace(/([?&])thumbnail=\d+y\d+/gi, '$1thumbnail=200y200')
      .replace(/([?&])resize=\d+y\d+/gi, '$1resize=200y200');
  }

  function cachePlayerCoverImg(url, img) {
    if (!playerCoverImgCache || !url || !img) return;
    if (playerCoverImgCache.has(url)) {
      playerCoverImgCache.delete(url);
    } else if (playerCoverImgCache.size >= MAX_PLAYER_COVER_IMG_CACHE) {
      var oldest = playerCoverImgCache.keys().next().value;
      playerCoverImgCache.delete(oldest);
    }
    playerCoverImgCache.set(url, img);
  }

  function cachePlayerMesh(cacheKey, bakedUrl) {
    if (!playerMeshCache || !cacheKey || !bakedUrl) return;
    if (playerMeshCache.has(cacheKey)) {
      playerMeshCache.delete(cacheKey);
    } else if (playerMeshCache.size >= MAX_PLAYER_MESH_CACHE) {
      var oldestKey = playerMeshCache.keys().next().value;
      var oldVal = playerMeshCache.get(oldestKey);
      playerMeshCache.delete(oldestKey);
      if (oldVal && oldVal.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(oldVal); } catch (e) {}
      }
    }
    playerMeshCache.set(cacheKey, bakedUrl);
  }

  function boxBlur1D(src, dst, w, h, radius, horizontal) {
    var rad = Math.max(1, radius | 0);
    var winSize = rad * 2 + 1;
    var inv = 1 / winSize;
    if (horizontal) {
      for (var y = 0; y < h; y++) {
        var off = y * w;
        var sum = src[off] * (rad + 1);
        for (var k = 1; k <= rad; k++) {
          sum += src[off + (k < w ? k : w - 1)];
        }
        for (var x = 0; x < w; x++) {
          dst[off + x] = sum * inv;
          var outX = x - rad;
          var inX = x + rad + 1;
          sum -= src[off + (outX > 0 ? outX : 0)];
          sum += src[off + (inX < w ? inX : w - 1)];
        }
      }
    } else {
      for (var cx = 0; cx < w; cx++) {
        var vsum = src[cx] * (rad + 1);
        for (var vk = 1; vk <= rad; vk++) {
          vsum += src[(vk < h ? vk : h - 1) * w + cx];
        }
        for (var cy = 0; cy < h; cy++) {
          dst[cy * w + cx] = vsum * inv;
          var outY = cy - rad;
          var inY = cy + rad + 1;
          vsum -= src[(outY > 0 ? outY : 0) * w + cx];
          vsum += src[(inY < h ? inY : h - 1) * w + cx];
        }
      }
    }
  }

  function bakeFloatGaussianMesh(img, outW, outH, scrimVal) {
    if (!img || !img.complete || !(img.naturalWidth > 0)) return Promise.resolve(null);
    var sw = 96;
    var sh = 60;
    if (!floatSampleCanvas) {
      floatSampleCanvas = document.createElement('canvas');
    }
    floatSampleCanvas.width = sw;
    floatSampleCanvas.height = sh;
    var sCtx = floatSampleCanvas.getContext('2d');
    if (!sCtx) {
      shrinkCanvas(floatSampleCanvas);
      return Promise.resolve(null);
    }

    var srcBytes;
    try {
      sCtx.fillStyle = '#0d0d14';
      sCtx.fillRect(0, 0, sw, sh);
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      var padX = sw * 0.16;
      var padY = sh * 0.16;
      var coverW = sw + padX * 2;
      var coverH = sh + padY * 2;
      var natW = img.naturalWidth || sw;
      var natH = img.naturalHeight || sh;
      var fitScale = Math.max(coverW / natW, coverH / natH);
      var dw = natW * fitScale;
      var dh = natH * fitScale;
      sCtx.drawImage(img, (sw - dw) * 0.5, (sh - dh) * 0.5, dw, dh);
      srcBytes = sCtx.getImageData(0, 0, sw, sh).data;
    } catch (e) {
      shrinkCanvas(floatSampleCanvas);
      return Promise.resolve(null);
    }
    shrinkCanvas(floatSampleCanvas);

    var n = sw * sh;
    if (!floatBlurBufR || floatBlurBufR.length !== n) {
      floatBlurBufR = new Float32Array(n);
      floatBlurBufG = new Float32Array(n);
      floatBlurBufB = new Float32Array(n);
      floatBlurTmpR = new Float32Array(n);
      floatBlurTmpG = new Float32Array(n);
      floatBlurTmpB = new Float32Array(n);
    }
    for (var i = 0; i < n; i++) {
      var p = i * 4;
      floatBlurBufR[i] = srcBytes[p];
      floatBlurBufG[i] = srcBytes[p + 1];
      floatBlurBufB[i] = srcBytes[p + 2];
    }

    var blurRadX = 11;
    var blurRadY = 8;
    for (var pass = 0; pass < 4; pass++) {
      boxBlur1D(floatBlurBufR, floatBlurTmpR, sw, sh, blurRadX, true);
      boxBlur1D(floatBlurTmpR, floatBlurBufR, sw, sh, blurRadY, false);
      boxBlur1D(floatBlurBufG, floatBlurTmpG, sw, sh, blurRadX, true);
      boxBlur1D(floatBlurTmpG, floatBlurBufG, sw, sh, blurRadY, false);
      boxBlur1D(floatBlurBufB, floatBlurTmpB, sw, sh, blurRadX, true);
      boxBlur1D(floatBlurTmpB, floatBlurBufB, sw, sh, blurRadY, false);
    }

    var bri = 0.82;
    var sat = 1.68;
    for (var k = 0; k < n; k++) {
      var r = floatBlurBufR[k];
      var g = floatBlurBufG[k];
      var b = floatBlurBufB[k];
      var luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = (luma + (r - luma) * sat) * bri;
      g = (luma + (g - luma) * sat) * bri;
      b = (luma + (b - luma) * sat) * bri;
      floatBlurBufR[k] = r < 0 ? 0 : (r > 255 ? 255 : r);
      floatBlurBufG[k] = g < 0 ? 0 : (g > 255 ? 255 : g);
      floatBlurBufB[k] = b < 0 ? 0 : (b > 255 ? 255 : b);
    }

    var sizeW = outW || 384;
    var sizeH = outH || 240;
    if (!playerMeshCanvas) {
      playerMeshCanvas = document.createElement('canvas');
    }
    playerMeshCanvas.width = sizeW;
    playerMeshCanvas.height = sizeH;
    var canvas = playerMeshCanvas;
    var ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.createImageData !== 'function') {
      shrinkCanvas(playerMeshCanvas);
      return Promise.resolve(null);
    }

    var sv = typeof scrimVal === 'number' ? scrimVal : 0.38;
    var innerA = sv * 0.34;
    var outerA = Math.min(0.90, sv * 1.05);
    var deltaA = outerA - innerA;

    var outImg = ctx.createImageData(sizeW, sizeH);
    var outData = outImg.data;
    var scaleX = (sw - 1) / Math.max(1, sizeW - 1);
    var scaleY = (sh - 1) / Math.max(1, sizeH - 1);
    var invWm1 = 1 / Math.max(1, sizeW - 1);
    var invHm1 = 1 / Math.max(1, sizeH - 1);
    for (var oy = 0; oy < sizeH; oy++) {
      var sy = oy * scaleY;
      var y0 = sy | 0;
      var y1 = y0 + 1 < sh ? y0 + 1 : y0;
      var fy = sy - y0;
      var fy0 = 1 - fy;
      var row0 = y0 * sw;
      var row1 = y1 * sw;
      var outRow = oy * sizeW;
      var ny = (oy * invHm1 - 0.45) / 0.55;
      var ny2 = ny * ny;
      for (var ox = 0; ox < sizeW; ox++) {
        var sx = ox * scaleX;
        var x0 = sx | 0;
        var x1 = x0 + 1 < sw ? x0 + 1 : x0;
        var fx = sx - x0;
        var fx0 = 1 - fx;

        var w00 = fx0 * fy0;
        var w10 = fx * fy0;
        var w01 = fx0 * fy;
        var w11 = fx * fy;

        var i00 = row0 + x0;
        var i10 = row0 + x1;
        var i01 = row1 + x0;
        var i11 = row1 + x1;

        var fr = floatBlurBufR[i00] * w00 + floatBlurBufR[i10] * w10 + floatBlurBufR[i01] * w01 + floatBlurBufR[i11] * w11;
        var fg = floatBlurBufG[i00] * w00 + floatBlurBufG[i10] * w10 + floatBlurBufG[i01] * w01 + floatBlurBufG[i11] * w11;
        var fb = floatBlurBufB[i00] * w00 + floatBlurBufB[i10] * w10 + floatBlurBufB[i01] * w01 + floatBlurBufB[i11] * w11;

        var nx = (ox * invWm1 - 0.32) / 0.68;
        var d2 = nx * nx + ny2;
        var vigT = d2 >= 1 ? 1 : Math.sqrt(d2);
        vigT = vigT * vigT * (3 - 2 * vigT);
        var vigMul = 1 - (innerA + deltaA * vigT);

        var d = (ign(ox, oy) - ign(ox + 17, oy + 31)) * 0.85;
        var rr = Math.round(fr * vigMul + d);
        var gg = Math.round(fg * vigMul + d);
        var bb = Math.round(fb * vigMul + d);
        var op = (outRow + ox) * 4;
        outData[op] = rr < 0 ? 0 : (rr > 255 ? 255 : rr);
        outData[op + 1] = gg < 0 ? 0 : (gg > 255 ? 255 : gg);
        outData[op + 2] = bb < 0 ? 0 : (bb > 255 ? 255 : bb);
        outData[op + 3] = 255;
      }
    }
    ctx.putImageData(outImg, 0, 0);

    return new Promise(function (resolve) {
      try {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(function (blob) {
            shrinkCanvas(playerMeshCanvas);
            resolve(blob && blob.size > 0 ? URL.createObjectURL(blob) : null);
          }, 'image/png');
        } else {
          var dataUrl = canvas.toDataURL('image/png');
          shrinkCanvas(playerMeshCanvas);
          resolve(dataUrl);
        }
      } catch (e) {
        shrinkCanvas(playerMeshCanvas);
        resolve(null);
      }
    });
  }

  function bakePlayerCoverMesh(img, cfg) {
    var scrimVal = (cfg && cfg.playerBgScrim != null ? Number(cfg.playerBgScrim) : 38) / 100;
    return bakeFloatGaussianMesh(img, 384, 240, scrimVal);
  }

  function clearPlayerLayerInstant(layer) {
    if (!layer) return;
    layer.style.transition = 'none';
    layer.classList.remove('is-active');
    layer.style.zIndex = '0';
    layer.style.backgroundImage = '';
    layer.style.transform = '';
    if (typeof layer.offsetWidth === 'number') void layer.offsetWidth;
    layer.style.transition = '';
  }

  function finalizePlayerTransition() {
    if (playerPrevHideTimer !== null) {
      clearTimeout(playerPrevHideTimer);
      playerPrevHideTimer = null;
    }
    if (playerIncomingIdx !== -1) {
      var oldStable = playerStableIdx === 0 ? playerLayerA : (playerStableIdx === 1 ? playerLayerB : null);
      var incomingLayer = playerIncomingIdx === 0 ? playerLayerA : playerLayerB;
      if (oldStable && oldStable !== incomingLayer) {
        clearPlayerLayerInstant(oldStable);
      }
      if (incomingLayer) {
        incomingLayer.style.zIndex = '0';
      }
      playerStableIdx = playerIncomingIdx;
      playerActiveIdx = playerIncomingIdx;
      playerIncomingIdx = -1;
    }
    if (playerQueuedUrl) {
      var nextQueued = playerQueuedUrl;
      playerQueuedUrl = '';
      swapPlayerBgLayer(nextQueued);
    }
  }

  function swapPlayerBgLayer(bgUrl) {
    if (!playerLayerA || !playerLayerB) return;
    if (!bgUrl) {
      ++playerSwapSeq;
      if (playerPrevHideTimer !== null) {
        clearTimeout(playerPrevHideTimer);
        playerPrevHideTimer = null;
      }
      playerQueuedUrl = '';
      playerStableIdx = -1;
      playerIncomingIdx = -1;
      currentPlayerRenderedUrl = '';
      clearPlayerLayerInstant(playerLayerA);
      clearPlayerLayerInstant(playerLayerB);
      return;
    }
    if (bgUrl === currentPlayerRenderedUrl && playerIncomingIdx === -1) return;

    if (playerIncomingIdx !== -1) {
      playerQueuedUrl = bgUrl;
      var elapsed = nowPerf() - playerSwapStartAt;
      if (elapsed >= 420) {
        finalizePlayerTransition();
      } else if (playerPrevHideTimer !== null) {
        clearTimeout(playerPrevHideTimer);
        var waitMs = Math.max(120, Math.round(440 - elapsed));
        var activeSeq = playerSwapSeq;
        playerPrevHideTimer = setTimeout(function () {
          playerPrevHideTimer = null;
          if (activeSeq !== playerSwapSeq) return;
          finalizePlayerTransition();
        }, waitMs);
        if (playerPrevHideTimer && typeof playerPrevHideTimer.unref === 'function') {
          playerPrevHideTimer.unref();
        }
      }
      return;
    }

    var seq = ++playerSwapSeq;
    preDecodeImageUrl(bgUrl).then(function () {
      if (seq !== playerSwapSeq || !playerLayerA || !playerLayerB) return;
      var safeUrl = 'url("' + bgUrl.replace(/"/g, '\\"') + '")';
      var stableLayer = playerStableIdx === 0 ? playerLayerA : (playerStableIdx === 1 ? playerLayerB : null);
      var hasStable = Boolean(stableLayer && stableLayer.classList.contains('is-active') && stableLayer.style.backgroundImage);

      if (!hasStable) {
        clearPlayerLayerInstant(playerLayerB);
        playerLayerA.style.transition = 'none';
        playerLayerA.style.zIndex = '0';
        playerLayerA.style.backgroundImage = safeUrl;
        playerLayerA.classList.add('is-active');
        if (typeof playerLayerA.offsetWidth === 'number') void playerLayerA.offsetWidth;
        playerLayerA.style.transition = '';
        playerStableIdx = 0;
        playerActiveIdx = 0;
        playerIncomingIdx = -1;
        currentPlayerRenderedUrl = bgUrl;
        return;
      }

      var nextIdx = playerStableIdx === 0 ? 1 : 0;
      var nextLayer = nextIdx === 0 ? playerLayerA : playerLayerB;
      stableLayer.style.zIndex = '0';
      nextLayer.style.transition = 'none';
      nextLayer.classList.remove('is-active');
      nextLayer.style.zIndex = '1';
      nextLayer.style.backgroundImage = safeUrl;
      if (stableLayer.style.transform) {
        nextLayer.style.transform = stableLayer.style.transform;
      }
      if (typeof nextLayer.offsetWidth === 'number') void nextLayer.offsetWidth;
      nextLayer.style.transition = '';

      var commitFade = function () {
        if (seq !== playerSwapSeq) return;
        nextLayer.classList.add('is-active');
        playerIncomingIdx = nextIdx;
        playerActiveIdx = nextIdx;
        playerSwapStartAt = nowPerf();
        currentPlayerRenderedUrl = bgUrl;
        playerPrevHideTimer = setTimeout(function () {
          playerPrevHideTimer = null;
          if (seq !== playerSwapSeq) return;
          finalizePlayerTransition();
        }, 720);
        if (playerPrevHideTimer && typeof playerPrevHideTimer.unref === 'function') {
          playerPrevHideTimer.unref();
        }
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          if (seq !== playerSwapSeq) return;
          requestAnimationFrame(commitFade);
        });
      } else {
        commitFade();
      }
    });
  }

  function isPlayerCustomBgAllowed(cfg) {
    var c = cfg || (MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get());
    if (!c || !c.vinylGlass || c.playerCustomBg === false) return false;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      if (document.body.classList.contains('md3e-player-bg-native') ||
          document.body.classList.contains('md3e-player-native-bg-yield')) {
        return false;
      }
    }
    return true;
  }

  function syncPlayerStageBackground(coverUrl, cfg, thumbImg) {
    if (document.body.classList.contains('rnp-lyric-page-open')) {
      return;
    }
    if (!cfg || !cfg.vinylGlass || !isPlayerCustomBgAllowed(cfg)) {
      pendingPlayerBg = null;
      if (playerFluidEngine && typeof playerFluidEngine.destroy === 'function') {
        playerFluidEngine.destroy();
        playerFluidEngine = null;
      }
      if (playerFluidCanvas && playerFluidCanvas.parentNode) {
        playerFluidCanvas.parentNode.removeChild(playerFluidCanvas);
      }
      playerFluidCanvas = null;
      if (playerBgEl && playerBgEl.style) {
        playerBgEl.style.display = 'none';
      }
      syncAuroraAnimationState();
      return;
    }
    var isVinylVisible = !document.body.classList.contains('md3e-stage-keepalive-hidden') &&
      (document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode'));
    if (!isVinylVisible) {
      pendingPlayerBg = { coverUrl: coverUrl, cfg: cfg, thumbImg: thumbImg || null };
      return;
    }
    pendingPlayerBg = null;

    var host = ensurePlayerStageBg();
    if (!host) return;
    if (host.style && host.style.display === 'none') {
      host.style.display = '';
    }

    var mode = cfg.playerBgMode || 'cover-mesh';
    host.classList.remove('is-theme-transparent');
    host.classList.toggle('is-cover-mesh', mode !== 'theme-bg');
    var hasWallpaper = document.body.classList.contains('md3e-has-wallpaper');
    var themeAuroraFluid = Boolean(mode === 'theme-bg' && !hasWallpaper);
    var useFluid = Boolean((mode !== 'theme-bg' || themeAuroraFluid) && playerFluidEngine && playerFluidEngine.isReady());
    host.classList.toggle('is-webgl-fluid', useFluid);

    if (mode === 'theme-bg') {
      if (useFluid) {
        if (lastPaletteCache) {
          playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
        }
        syncAuroraAnimationState();
        return;
      }
      var themeUrl = bakedObjectUrl || currentUrl || '';
      var themeKey = 'theme|' + themeUrl;
      if (themeKey === lastPlayerKey) return;
      if (playerBakeTimer !== null) {
        clearTimeout(playerBakeTimer);
        playerBakeTimer = null;
      }
      lastPlayerKey = themeKey;
      swapPlayerBgLayer(themeUrl);
      syncAuroraAnimationState();
      return;
    }

    clearPlayerAuroraRestoreTimer();
    if (playerAuroraElRef) setAuroraSwapping(playerAuroraElRef, false);

    if (useFluid) {
      if (coverUrl === lastPlayerFluidCoverUrl && (!coverUrl || playerFluidEngine.hasCover())) {
        playerFluidEngine.markDirty();
        syncAuroraAnimationState();
        return;
      }
      if (playerBakeTimer !== null) {
        clearTimeout(playerBakeTimer);
        playerBakeTimer = null;
      }
      lastPlayerFluidCoverUrl = coverUrl || '';
      if (!coverUrl) {
        playerFluidEngine.clearCoverFlag();
        if (lastPaletteCache) playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
        syncAuroraAnimationState();
        return;
      }

      if (!playerFluidEngine.hasTexture() && lastPaletteCache) {
        playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), true);
      }

      var commitFluidCoverImg = function (imgEl, cacheKeyUrl) {
        if (!imgEl || !playerFluidEngine || !playerFluidEngine.isReady()) return false;
        var ok = playerFluidEngine.setCoverImage(imgEl, !playerFluidEngine.hasCover());
        if (ok) {
          if (cacheKeyUrl) cachePlayerCoverImg(cacheKeyUrl, imgEl);
          syncAuroraAnimationState();
        }
        return ok;
      };

      var cachedCoverImg = playerCoverImgCache && playerCoverImgCache.get(coverUrl);
      if (cachedCoverImg && commitFluidCoverImg(cachedCoverImg, null)) {
        return;
      }

      var isInlineFluidCover = coverUrl.indexOf('blob:') === 0 || coverUrl.indexOf('data:') === 0;
      if (isInlineFluidCover && thumbImg && thumbImg.complete && thumbImg.naturalWidth > 0 &&
          (thumbImg.currentSrc === coverUrl || thumbImg.src === coverUrl) &&
          commitFluidCoverImg(thumbImg, coverUrl)) {
        return;
      }

      var activeFluidUrl = coverUrl;
      function fetchFluidCover(srcUrl, allowDirectRetry) {
        var img = new Image();
        img.decoding = 'async';
        if (!srcUrl.startsWith('blob:') && !srcUrl.startsWith('data:')) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = function () {
          if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
          var finishDecode = function () {
            if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
            if (!commitFluidCoverImg(img, activeFluidUrl)) {
              if (allowDirectRetry && srcUrl !== activeFluidUrl) {
                fetchFluidCover(activeFluidUrl, false);
              } else if (lastPaletteCache) {
                playerFluidEngine.clearCoverFlag();
                playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
                syncAuroraAnimationState();
              }
            }
          };
          if (typeof img.decode === 'function') {
            img.decode().then(finishDecode, finishDecode);
          } else {
            finishDecode();
          }
        };
        img.onerror = function () {
          if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
          if (allowDirectRetry && srcUrl !== activeFluidUrl) {
            fetchFluidCover(activeFluidUrl, false);
          } else if (lastPaletteCache) {
            playerFluidEngine.clearCoverFlag();
            playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
            syncAuroraAnimationState();
          }
        };
        img.src = srcUrl;
      }

      playerBakeTimer = setTimeout(function () {
        playerBakeTimer = null;
        if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
        fetchFluidCover(toMeshThumbUrl(activeFluidUrl), true);
      }, 24);
      if (playerBakeTimer && typeof playerBakeTimer.unref === 'function') {
        playerBakeTimer.unref();
      }
      return;
    }

    var scrimKey = cfg.playerBgScrim != null ? Math.round(Number(cfg.playerBgScrim)) : 38;
    var coverKey = 'cover|' + scrimKey + '|' + (coverUrl || '');
    if (coverKey === lastPlayerKey) return;
    if (playerBakeTimer !== null) {
      clearTimeout(playerBakeTimer);
      playerBakeTimer = null;
    }
    lastPlayerKey = coverKey;

    if (!coverUrl) {
      swapPlayerBgLayer('');
      return;
    }

    var cachedMesh = playerMeshCache && playerMeshCache.get(coverKey);
    if (cachedMesh) {
      swapPlayerBgLayer(cachedMesh);
      return;
    }

    function fallbackFetchAndBake(srcUrl, allowDirectRetry) {
      var img = new Image();
      img.decoding = 'async';
      if (!srcUrl.startsWith('blob:') && !srcUrl.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = function () {
        if (lastPlayerKey !== coverKey) return;
        bakePlayerCoverMesh(img, cfg).then(function (baked) {
          if (lastPlayerKey !== coverKey) return;
          if (baked) {
            cachePlayerMesh(coverKey, baked);
            playerBakedUrl = baked;
            swapPlayerBgLayer(baked);
          } else if (allowDirectRetry && srcUrl !== coverUrl) {
            fallbackFetchAndBake(coverUrl, false);
          }
        });
      };
      img.onerror = function () {
        if (lastPlayerKey !== coverKey) return;
        if (allowDirectRetry && srcUrl !== coverUrl) {
          fallbackFetchAndBake(coverUrl, false);
        }
      };
      img.src = srcUrl;
    }

    var isInlineCover = coverUrl.indexOf('blob:') === 0 || coverUrl.indexOf('data:') === 0;
    var thumbMatchesCover = Boolean(
      isInlineCover &&
      thumbImg &&
      thumbImg.complete &&
      thumbImg.naturalWidth > 0 &&
      (thumbImg.currentSrc === coverUrl || thumbImg.src === coverUrl)
    );

    playerBakeTimer = setTimeout(function () {
      playerBakeTimer = null;
      if (lastPlayerKey !== coverKey) return;
      if (thumbMatchesCover) {
        bakePlayerCoverMesh(thumbImg, cfg).then(function (baked) {
          if (lastPlayerKey !== coverKey) return;
          if (baked) {
            cachePlayerMesh(coverKey, baked);
            playerBakedUrl = baked;
            swapPlayerBgLayer(baked);
          } else {
            fallbackFetchAndBake(toMeshThumbUrl(coverUrl), true);
          }
        });
        return;
      }
      fallbackFetchAndBake(toMeshThumbUrl(coverUrl), true);
    }, 60);
    if (playerBakeTimer && typeof playerBakeTimer.unref === 'function') {
      playerBakeTimer.unref();
    }
  }

  function flushPendingPlayerBg() {
    if (!pendingPlayerBg) return;
    var p = pendingPlayerBg;
    pendingPlayerBg = null;
    syncPlayerStageBackground(p.coverUrl, p.cfg, p.thumbImg);
    syncAuroraAnimationState();
  }

  function resetAuroraOrbs(orbs) {
    if (!orbs || !orbs.length) return;
    for (var i = 0; i < orbs.length; i++) {
      orbs[i].classList.remove('is-gpu-scaled');
      orbs[i].style.transform = 'translate3d(0, 0, 0) scale(1)';
      orbs[i].style.opacity = '';
    }
  }

  function setOrbsGpuScaled(orbs, enabled) {
    if (!orbs || !orbs.length) return;
    var flag = Boolean(enabled);
    for (var i = 0; i < orbs.length; i++) {
      if (orbs[i].classList.contains('is-gpu-scaled') !== flag) {
        orbs[i].classList.toggle('is-gpu-scaled', flag);
      }
    }
  }

  function clearAuroraTimers() {
    if (auroraRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(auroraRafId);
    }
    auroraRafId = null;
    if (auroraTimerId !== null) {
      clearTimeout(auroraTimerId);
      auroraTimerId = null;
    }
  }

  function scheduleAuroraFrame(delayMs) {
    clearAuroraTimers();
    if (delayMs >= 24) {
      var wait = Math.max(8, Math.round(delayMs - 8));
      auroraTimerId = setTimeout(function () {
        auroraTimerId = null;
        if (typeof requestAnimationFrame === 'function') {
          auroraRafId = requestAnimationFrame(auroraStep);
        }
      }, wait);
      if (auroraTimerId && typeof auroraTimerId.unref === 'function') auroraTimerId.unref();
    } else if (typeof requestAnimationFrame === 'function') {
      auroraRafId = requestAnimationFrame(auroraStep);
    }
  }

  function isPlaybackActiveNow() {
    if (isPlaybackActive !== null) return isPlaybackActive;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      return document.body.classList.contains('md3e-is-playing') ||
        document.body.classList.contains('md3e-demo-playing');
    }
    return true;
  }

  function updateTrackTempoSeed(seedStr) {
    audioProbeMisses = 0;
    if (!seedStr) return;
    var hash = 0;
    for (var i = 0; i < seedStr.length; i++) {
      hash = ((hash * 31) + seedStr.charCodeAt(i)) & 0x7fffffff;
    }
    trackTempoBpm = 94 + (hash % 31);
  }

  function probeRealAudioSource() {
    var tNow = nowPerf();
    var backoffMs = audioProbeMisses >= 3 ? 30000 : (audioProbeMisses >= 1 ? 5000 : 1500);
    if (tNow - lastAudioProbePerf < backoffMs) return Boolean(audioAnalyser);
    lastAudioProbePerf = tNow;

    if (typeof window !== 'undefined') {
      var extAnalyser = window.__md3eAudioAnalyser ||
        (window.LibFrontendPlay && window.LibFrontendPlay.analyser);
      if (extAnalyser && typeof extAnalyser.getByteFrequencyData === 'function') {
        audioAnalyser = extAnalyser;
        audioProbeMisses = 0;
        if (!audioFreqBuf || audioFreqBuf.length !== (extAnalyser.frequencyBinCount || 128)) {
          audioFreqBuf = new Uint8Array(extAnalyser.frequencyBinCount || 128);
        }
        return true;
      }
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
      audioProbeMisses++;
      return false;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (typeof AudioCtx !== 'function') {
      audioProbeMisses++;
      return false;
    }

    try {
      var mediaEls = document.querySelectorAll('audio, video');
      var activeEl = null;
      for (var i = 0; i < mediaEls.length; i++) {
        var el = mediaEls[i];
        if (el && !el.paused && el.readyState >= 2) {
          activeEl = el;
          break;
        }
      }
      if (!activeEl) {
        if (!audioAnalyser) audioProbeMisses++;
        return Boolean(audioAnalyser);
      }
      if (connectedAudioEls && connectedAudioEls.has(activeEl)) {
        if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
          audioCtx.resume().catch(function () {});
        }
        audioProbeMisses = 0;
        return Boolean(audioAnalyser);
      }
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(function () {});
      }
      if (!audioAnalyser && typeof audioCtx.createAnalyser === 'function') {
        audioAnalyser = audioCtx.createAnalyser();
        audioAnalyser.fftSize = 256;
        audioAnalyser.smoothingTimeConstant = 0.78;
        audioFreqBuf = new Uint8Array(audioAnalyser.frequencyBinCount);
      }
      if (audioAnalyser && typeof audioCtx.createMediaElementSource === 'function') {
        var srcNode = audioCtx.createMediaElementSource(activeEl);
        srcNode.connect(audioAnalyser);
        audioAnalyser.connect(audioCtx.destination);
        if (connectedAudioEls) connectedAudioEls.add(activeEl);
        audioProbeMisses = 0;
        return true;
      }
    } catch (e) {}
    if (!audioAnalyser) audioProbeMisses++;
    return Boolean(audioAnalyser);
  }

  function pulseAudioImpulse(strength) {
    var s = Math.max(0, Math.min(1, Number(strength) || 0));
    if (s <= 0) return;
    vocalImpulse = Math.min(1.0, Math.max(vocalImpulse, vocalImpulse * 0.35 + s * 0.75));
  }

  function sampleAudioEnergy(now, dtSec, cfg) {
    var safeDt = Math.max(0.008, Math.min(0.2, Number(dtSec) || 0.033));
    if (!cfg || !cfg.bgAudioReactive || cfg.motionIntensity === 'reduced' || !isPlaybackActiveNow()) {
      audioPulseSmoothed *= Math.exp(-safeDt * 8);
      vocalImpulse *= Math.exp(-safeDt * 7);
      if (audioPulseSmoothed < 0.002) audioPulseSmoothed = 0;
      if (vocalImpulse < 0.002) vocalImpulse = 0;
      if (audioReactiveMode !== 'off' && (!cfg || !cfg.bgAudioReactive)) {
        audioReactiveMode = 'off';
      }
      return audioPulseSmoothed;
    }

    var rawEnergy = 0;
    var gotFft = false;
    if (audioAnalyser && audioFreqBuf) {
      try {
        audioAnalyser.getByteFrequencyData(audioFreqBuf);
        var bassSum = 0;
        var bassBins = Math.min(6, audioFreqBuf.length);
        for (var b = 1; b < bassBins; b++) {
          bassSum += audioFreqBuf[b];
        }
        var midSum = 0;
        var midEnd = Math.min(26, audioFreqBuf.length);
        for (var m = bassBins; m < midEnd; m++) {
          midSum += audioFreqBuf[m];
        }
        var bass = bassBins > 1 ? (bassSum / ((bassBins - 1) * 255)) : 0;
        var mid = midEnd > bassBins ? (midSum / ((midEnd - bassBins) * 255)) : 0;
        if (bass + mid > 0.015) {
          gotFft = true;
          audioReactiveMode = 'fft';
          audioBassAvg = audioBassAvg * 0.92 + bass * 0.08;
          var onset = Math.max(0, (bass - audioBassAvg * 1.04) * 2.4);
          rawEnergy = Math.min(1.25, bass * 0.75 + mid * 0.35 + onset);
        }
      } catch (e) {}
    }

    if (!gotFft) {
      probeRealAudioSource();
      audioReactiveMode = 'rhythm';
      var clockSec = (MD3E.LyricEngine && typeof MD3E.LyricEngine.getCurrentTimeMs === 'function')
        ? (MD3E.LyricEngine.getCurrentTimeMs() / 1000)
        : (playerAuroraPhase * 1.25);
      if (!Number.isFinite(clockSec) || clockSec <= 0) {
        clockSec = now / 1000;
      }
      var beatPhase = clockSec * (trackTempoBpm / 60) * Math.PI;
      var kick = Math.pow(Math.max(0, Math.sin(beatPhase)), 6) * 0.56;
      var groove = (0.5 + 0.5 * Math.sin(beatPhase * 0.5 + 0.4)) * 0.16;
      rawEnergy = Math.min(1.2, kick + groove + vocalImpulse * 0.62);
    }

    vocalImpulse *= Math.exp(-safeDt * 4.5);
    if (vocalImpulse < 0.002) vocalImpulse = 0;

    var intensity = Math.min(1.6, Math.max(0.2, (cfg.bgAudioIntensity != null ? Number(cfg.bgAudioIntensity) : 100) / 100));
    var targetEnergy = Math.min(1.35, rawEnergy * intensity);
    var rate = targetEnergy > audioPulseSmoothed ? 18 : 6.5;
    audioPulseSmoothed += (targetEnergy - audioPulseSmoothed) * Math.min(1, 1 - Math.exp(-safeDt * rate));
    return audioPulseSmoothed;
  }

  function applyCoverGlowAudioPulse(pulseStr) {
    if (pulseStr === lastAudioPulseStr) return;
    lastAudioPulseStr = pulseStr;
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    if (!cachedCoverGlowEl || cachedCoverGlowEl.isConnected === false) {
      cachedCoverGlowEl = document.querySelector('.md3e-am-cover-glow');
    }
    if (cachedCoverGlowEl && cachedCoverGlowEl.style) {
      cachedCoverGlowEl.style.setProperty('--md3e-audio-pulse', pulseStr);
    }
  }

  function syncAudioReactive(cfg) {
    var cur = cfg || (MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get());
    audioProbeMisses = 0;
    updateTrackTempoSeed(currentPlayerRenderedUrl || currentUrl || 'md3e');
    if (!cur || !cur.bgAudioReactive || cur.motionIntensity === 'reduced') {
      audioReactiveMode = 'off';
      audioPulseSmoothed = 0;
      vocalImpulse = 0;
      applyCoverGlowAudioPulse('0');
    } else {
      var hasFft = probeRealAudioSource();
      if (audioReactiveMode === 'off') {
        audioReactiveMode = hasFft ? 'fft' : 'rhythm';
      }
    }
    if (playerFluidEngine) playerFluidEngine.markDirty();
    if (mainFluidEngine) mainFluidEngine.markDirty();
    syncAuroraAnimationState();
  }

  function getActiveAuroraTarget() {
    if (document.hidden || windowUnfocusedHibernated) return null;
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    var isVinylVisible = !document.body.classList.contains('md3e-stage-keepalive-hidden') &&
      (document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode'));
    if (isVinylVisible && cfg.vinylGlass && !isRnp) {
      if (!isPlayerCustomBgAllowed(cfg)) return null;
      if (playerBgEl && playerBgEl.classList.contains('is-webgl-fluid') && playerFluidEngine && playerFluidEngine.isReady()) {
        return { mode: 'player-fluid', engine: playerFluidEngine };
      }
      if (playerBgEl && playerBgEl.classList.contains('is-cover-mesh') && (playerLayerA || playerLayerB)) {
        return { mode: 'player-mesh', layers: [playerLayerA, playerLayerB] };
      }
      if (!playerAuroraOrbs || !playerAuroraOrbs.length) ensurePlayerStageBg();
      return (playerAuroraOrbs && playerAuroraOrbs.length >= 3)
        ? { mode: 'player', orbs: playerAuroraOrbs }
        : null;
    }
    if (!document.body.classList.contains('md3e-has-wallpaper') && !document.body.classList.contains('md3e-vinyl-settled')) {
      if (!mainFluidEngine && mainFluidCanvas) {
        ensureMainFluidEngine();
      }
      if (auroraEl && auroraEl.classList.contains('is-webgl-fluid') && mainFluidEngine && mainFluidEngine.isReady()) {
        return { mode: 'main-fluid', engine: mainFluidEngine };
      }
      return (mainAuroraOrbs && mainAuroraOrbs.length >= 3)
        ? { mode: 'main', orbs: mainAuroraOrbs }
        : null;
    }
    return null;
  }

  function auroraStep(now) {
    auroraRafId = null;
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var target = getActiveAuroraTarget();
    if (!target) return;
    var isFluidTarget = (target.mode === 'player-fluid' || target.mode === 'main-fluid');
    var dynamicEnabled = Boolean(cfg.auroraDynamic && cfg.motionIntensity !== 'reduced');
    var fluidFlowActive = Boolean(dynamicEnabled && isPlaybackActiveNow());
    var fluidNeedsWork = Boolean(isFluidTarget && target.engine && (target.engine.isCrossfading() || target.engine.isDirty()));
    if (isFluidTarget ? (!fluidFlowActive && !fluidNeedsWork) : !dynamicEnabled) return;

    if (target.mode !== lastAuroraMode) {
      lastAuroraMode = target.mode;
      auroraVelocity = 0.25;
    }

    var isTransitioning = document.body.classList.contains('md3e-vinyl-transitioning');
    var isScrollingNow = lastUserScrollPerf > 0 && (now - lastUserScrollPerf) < 160 && cfg.perfBoost !== false;
    var isUnfocused = (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('md3e-window-unfocused')) ||
      (typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus());
    var baseFps = Math.min(60, Math.max(8, Number(cfg.auroraFps) || 24));
    if (isFluidTarget) {
      var isCrossfadeActive = Boolean(target.engine && target.engine.isCrossfading());
      if (isScrollingNow && !isCrossfadeActive) {
        scheduleAuroraFrame(160);
        return;
      }
      var fluidBaseFps = Math.min(cfg.perfBoost !== false ? 24 : 30, baseFps);
      var crossfadeFps = cfg.perfBoost !== false ? 30 : 60;
      var fluidFps = (isCrossfadeActive && !isUnfocused)
        ? crossfadeFps
        : ((isScrollingNow || isUnfocused || isTransitioning) ? Math.min(fluidBaseFps, 10) : fluidBaseFps);
      var fluidMinInterval = 1000 / fluidFps;
      if (lastAuroraFrameAt > 0 && (now - lastAuroraFrameAt) < (fluidMinInterval - 0.5)) {
        scheduleAuroraFrame(fluidMinInterval - (now - lastAuroraFrameAt));
        return;
      }
      var fluidDt = lastAuroraFrameAt ? Math.min(240, Math.max(0, now - lastAuroraFrameAt)) : fluidMinInterval;
      lastAuroraFrameAt = now;
      var audioEnergy = sampleAudioEnergy(now, fluidDt / 1000, cfg);
      if (cfg.bgAudioReactive && cfg.motionIntensity !== 'reduced' &&
          typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-am-cover-active')) {
        var pulseStr = audioEnergy > 0.015 ? (Math.round(audioEnergy * 50) / 50).toFixed(2) : '0';
        applyCoverGlowAudioPulse(pulseStr);
      } else if (lastAudioPulseStr !== '0') {
        applyCoverGlowAudioPulse('0');
      }
      var fVel = isTransitioning ? 0.35 : 1.0;
      auroraVelocity += (fVel - auroraVelocity) * Math.min(1, fluidDt / 260);
      var fSpeedMul = Math.min(3.0, Math.max(0.2, (cfg.auroraSpeed != null ? Number(cfg.auroraSpeed) : 100) / 100));
      var fDeltaPhase = fluidFlowActive ? ((fluidDt / 1000) * 0.85 * fSpeedMul * auroraVelocity * (1 + audioEnergy * 1.35)) : 0;
      if (target.mode === 'player-fluid') {
        playerAuroraPhase += fDeltaPhase;
        var useCoverMesh = Boolean((cfg.playerBgMode || 'cover-mesh') !== 'theme-bg' && target.engine.hasCover());
        var isThemeBgFluid = (cfg.playerBgMode === 'theme-bg');
        var playerScrimVal = (cfg.playerBgScrim != null ? Number(cfg.playerBgScrim) : 38) / 100;
        var playerBriVal = isThemeBgFluid
          ? ((cfg.auroraBrightness != null ? Number(cfg.auroraBrightness) : 100) / 100)
          : ((cfg.playerBgBrightness != null ? Number(cfg.playerBgBrightness) : 100) / 100);
        var playerConVal = isThemeBgFluid
          ? ((cfg.auroraContrast != null ? Number(cfg.auroraContrast) : 100) / 100)
          : ((cfg.playerBgContrast != null ? Number(cfg.playerBgContrast) : 100) / 100);
        var baseWarpAmp = dynamicEnabled ? 1.0 : (useCoverMesh ? 0.0 : 0.35);
        target.engine.render(playerAuroraPhase, fluidDt / 1000, {
          mode: useCoverMesh ? 'cover-mesh' : 'aurora',
          blurOffset: useCoverMesh ? 1.85 : 0.62,
          warpAmp: baseWarpAmp * (1 + audioEnergy * 0.75),
          audioPulse: audioEnergy,
          bandAlpha: [0.80, 0.80, 0.74],
          saturate: (useCoverMesh ? 1.62 : 1.18) + audioEnergy * 0.15,
          brightness: (useCoverMesh ? (0.88 * playerBriVal) : playerBriVal) * (1 + audioEnergy * 0.11),
          contrast: playerConVal,
          contrastPivot: useCoverMesh ? 0.36 : 0.30,
          scrimInner: isThemeBgFluid ? (playerScrimVal * 0.16) : (playerScrimVal * 0.28),
          scrimOuter: isThemeBgFluid ? Math.min(0.45, playerScrimVal * 0.50) : Math.min(0.86, playerScrimVal * 0.92)
        });
      } else {
        mainAuroraPhase += fDeltaPhase;
        var isLightMain = typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-light');
        var auroraBriVal = (cfg.auroraBrightness != null ? Number(cfg.auroraBrightness) : 100) / 100;
        var auroraConVal = (cfg.auroraContrast != null ? Number(cfg.auroraContrast) : 100) / 100;
        target.engine.render(mainAuroraPhase, fluidDt / 1000, {
          mode: 'aurora',
          blurOffset: 0.62,
          warpAmp: (dynamicEnabled ? 1.0 : 0.35) * (1 + audioEnergy * 0.65),
          audioPulse: audioEnergy,
          bandAlpha: isLightMain ? [0.34, 0.32, 0.26] : [0.80, 0.80, 0.72],
          saturate: (isLightMain ? 1.08 : 1.18) + audioEnergy * 0.12,
          brightness: auroraBriVal * (1 + audioEnergy * 0.09),
          contrast: auroraConVal,
          contrastPivot: isLightMain ? 0.68 : 0.30,
          scrimInner: 0.0,
          scrimOuter: 0.0
        });
      }
      if (fluidFlowActive || target.engine.isCrossfading() || target.engine.isDirty()) {
        scheduleAuroraFrame(fluidMinInterval);
      }
      return;
    }

    var effectiveBaseFps = (cfg.perfBoost !== false && cfg.glassQuality === 'balanced') ? Math.min(baseFps, 8) : baseFps;
    var fps = (isScrollingNow || isUnfocused) ? Math.min(effectiveBaseFps, 4) : (isTransitioning ? Math.min(effectiveBaseFps, 8) : effectiveBaseFps);
    var minInterval = 1000 / fps;
    if (lastAuroraFrameAt > 0 && (now - lastAuroraFrameAt) < (minInterval - 0.5)) {
      scheduleAuroraFrame(minInterval - (now - lastAuroraFrameAt));
      return;
    }

    var dt = lastAuroraFrameAt ? Math.min(240, Math.max(0, now - lastAuroraFrameAt)) : minInterval;
    lastAuroraFrameAt = now;
    var targetVel = isTransitioning ? 0.28 : 1.0;
    auroraVelocity += (targetVel - auroraVelocity) * Math.min(1, dt / 260);
    var speedMul = Math.min(3.0, Math.max(0.2, (cfg.auroraSpeed != null ? Number(cfg.auroraSpeed) : 100) / 100));
    var deltaPhase = (dt / 1000) * 0.58 * speedMul * auroraVelocity;
    if (target.mode === 'player' || target.mode === 'player-mesh') {
      playerAuroraPhase += deltaPhase;
    } else {
      mainAuroraPhase += deltaPhase;
    }

    var p = (target.mode === 'player' || target.mode === 'player-mesh') ? playerAuroraPhase : mainAuroraPhase;
    if (target.mode === 'player-mesh') {
      var mx = Math.sin(p * 0.55) * 2.2;
      var my = Math.cos(p * 0.43) * 2.0;
      var ms = 1.07 + Math.sin(p * 0.36) * 0.035;
      var mtf = 'translate3d(' + mx.toFixed(2) + '%, ' + my.toFixed(2) + '%, 0) scale(' + ms.toFixed(4) + ')';
      var layers = target.layers || [];
      for (var li = 0; li < layers.length; li++) {
        if (layers[li] && layers[li].classList.contains('is-active')) {
          layers[li].style.transform = mtf;
        }
      }
      scheduleAuroraFrame(minInterval);
      return;
    }

    var orbs = target.orbs;
    var x1 = Math.sin(p * 0.88) * 14.5;
    var y1 = Math.cos(p * 0.64) * 12.0;
    var s1 = 1.04 + Math.sin(p * 0.56) * 0.14;

    var x2 = Math.cos(p * 0.74 + 1.8) * 15.5;
    var y2 = Math.sin(p * 0.59 + 0.9) * 12.5;
    var s2 = 1.04 + Math.cos(p * 0.51 + 1.2) * 0.15;

    var x3 = Math.sin(p * 0.61 + 3.4) * 16.0;
    var y3 = Math.cos(p * 0.76 + 2.5) * 11.5;
    var s3 = 1.03 + Math.sin(p * 0.47 + 2.7) * 0.13;

    var useGpuScaled = cfg.perfBoost !== false;
    if (lastOrbsGpuScaled !== useGpuScaled || lastOrbsRef !== orbs) {
      lastOrbsGpuScaled = useGpuScaled;
      lastOrbsRef = orbs;
      setOrbsGpuScaled(orbs, useGpuScaled);
    }

    if (useGpuScaled) {
      if (!cachedStageW || !cachedStageH) updateCachedStageSize();
      var baseSx0 = (cachedStageW * 1.04) / 160;
      var baseSy0 = (cachedStageH * 0.84) / 128;
      var tx0 = (x1 / 100) * cachedStageW * 1.04;
      var ty0 = (y1 / 100) * cachedStageH * 0.84;

      var baseSx1 = (cachedStageW * 0.96) / 160;
      var baseSy1 = (cachedStageH * 0.82) / 128;
      var tx1 = (x2 / 100) * cachedStageW * 0.96;
      var ty1 = (y2 / 100) * cachedStageH * 0.82;

      var baseSx2 = (cachedStageW * 1.08) / 160;
      var baseSy2 = (cachedStageH * 0.82) / 128;
      var tx2 = (x3 / 100) * cachedStageW * 1.08;
      var ty2 = (y3 / 100) * cachedStageH * 0.82;

      orbs[0].style.transform = 'translate3d(' + tx0.toFixed(1) + 'px, ' + ty0.toFixed(1) + 'px, 0) scale(' + (baseSx0 * s1).toFixed(3) + ', ' + (baseSy0 * s1).toFixed(3) + ')';
      orbs[1].style.transform = 'translate3d(' + tx1.toFixed(1) + 'px, ' + ty1.toFixed(1) + 'px, 0) scale(' + (baseSx1 * s2).toFixed(3) + ', ' + (baseSy1 * s2).toFixed(3) + ')';
      orbs[2].style.transform = 'translate3d(' + tx2.toFixed(1) + 'px, ' + ty2.toFixed(1) + 'px, 0) scale(' + (baseSx2 * s3).toFixed(3) + ', ' + (baseSy2 * s3).toFixed(3) + ')';
    } else {
      var r1 = Math.sin(p * 0.42) * 14;
      var r2 = Math.cos(p * 0.38 + 1.1) * 16;
      var r3 = Math.sin(p * 0.35 + 2.4) * 12;
      orbs[0].style.transform = 'translate3d(' + x1.toFixed(2) + '%, ' + y1.toFixed(2) + '%, 0) rotate(' + r1.toFixed(2) + 'deg) scale(' + s1.toFixed(3) + ')';
      orbs[1].style.transform = 'translate3d(' + x2.toFixed(2) + '%, ' + y2.toFixed(2) + '%, 0) rotate(' + r2.toFixed(2) + 'deg) scale(' + s2.toFixed(3) + ')';
      orbs[2].style.transform = 'translate3d(' + x3.toFixed(2) + '%, ' + y3.toFixed(2) + '%, 0) rotate(' + r3.toFixed(2) + 'deg) scale(' + s3.toFixed(3) + ')';
    }

    scheduleAuroraFrame(minInterval);
  }

  function syncAuroraAnimationState() {
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var target = getActiveAuroraTarget();
    var isFluidTarget = Boolean(target && (target.mode === 'player-fluid' || target.mode === 'main-fluid'));
    var fluidFlowActive = Boolean(cfg.auroraDynamic && cfg.motionIntensity !== 'reduced' && isPlaybackActiveNow());
    var fluidNeedsWork = Boolean(isFluidTarget && target.engine && (target.engine.isCrossfading() || target.engine.isDirty()));
    var shouldRun = Boolean(target && (isFluidTarget ? (fluidFlowActive || fluidNeedsWork) : (cfg.auroraDynamic && cfg.motionIntensity !== 'reduced')));

    if (!shouldRun) {
      clearAuroraTimers();
      lastAuroraFrameAt = 0;
      if (!cfg.auroraDynamic || cfg.motionIntensity === 'reduced') {
        resetAuroraOrbs(mainAuroraOrbs);
        resetAuroraOrbs(playerAuroraOrbs);
        if (playerLayerA) playerLayerA.style.transform = '';
        if (playerLayerB) playerLayerB.style.transform = '';
      }
      return;
    }

    if (target.orbs) {
      setOrbsGpuScaled(target.orbs, cfg.perfBoost !== false);
    }

    if (isFluidTarget && target.engine && target.engine.isCrossfading() && auroraTimerId !== null) {
      clearTimeout(auroraTimerId);
      auroraTimerId = null;
      if (typeof requestAnimationFrame === 'function') {
        lastAuroraFrameAt = 0;
        auroraRafId = requestAnimationFrame(auroraStep);
        return;
      }
    }

    if (auroraRafId === null && auroraTimerId === null && typeof requestAnimationFrame === 'function') {
      lastAuroraFrameAt = 0;
      auroraRafId = requestAnimationFrame(auroraStep);
    }
  }

  function onPlayStateChange(isPlaying) {
    isPlaybackActive = Boolean(isPlaying);
    syncAuroraAnimationState();
  }

  function onWindowFocusChange(focused) {
    if (unfocusedHibernateTimer !== null) {
      clearTimeout(unfocusedHibernateTimer);
      unfocusedHibernateTimer = null;
    }
    if (focused) {
      var wasHibernated = windowUnfocusedHibernated;
      windowUnfocusedHibernated = false;
      if (wasHibernated) {
        syncAuroraAnimationState();
      }
      return;
    }
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    if (cfg && cfg.perfBoost === false) return;
    unfocusedHibernateTimer = setTimeout(function () {
      unfocusedHibernateTimer = null;
      var stillUnfocused = (typeof document !== 'undefined' && document.body && document.body.classList &&
        document.body.classList.contains('md3e-window-unfocused')) ||
        (typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus());
      if (!stillUnfocused) return;
      windowUnfocusedHibernated = true;
      clearAuroraTimers();
      lastAuroraFrameAt = 0;
    }, 2000);
    if (unfocusedHibernateTimer && typeof unfocusedHibernateTimer.unref === 'function') {
      unfocusedHibernateTimer.unref();
    }
  }

  function setOnWallpaperColor(cb) {
    onWallpaperColorCb = cb;
  }

  function getCurrentUrl() {
    return currentUrl;
  }

  return {
    ensureStage: ensureStage,
    syncAuroraPalette: syncAuroraPalette,
    loadGalleryMeta: loadGalleryMeta,
    resolveWallpaperBlobUrl: resolveWallpaperBlobUrl,
    saveWallpaperFile: saveWallpaperFile,
    removeWallpaper: removeWallpaper,
    applyVisualFilters: applyVisualFilters,
    syncFromConfig: syncFromConfig,
    syncPlayerStageBackground: syncPlayerStageBackground,
    flushPendingPlayerBg: flushPendingPlayerBg,
    syncAuroraAnimationState: syncAuroraAnimationState,
    syncAudioReactive: syncAudioReactive,
    pulseAudioImpulse: pulseAudioImpulse,
    getAudioReactiveMode: function () { return audioReactiveMode; },
    onPlayStateChange: onPlayStateChange,
    onWindowFocusChange: onWindowFocusChange,
    initParallax: initParallax,
    setOnWallpaperColor: setOnWallpaperColor,
    getCurrentUrl: getCurrentUrl,
    _srgbToOklab: srgbToOklab,
    _createDualKawaseEngine: createDualKawaseEngine
  };
})();
