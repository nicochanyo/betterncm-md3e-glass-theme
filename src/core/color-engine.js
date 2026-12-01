/* ==========================================================================
   Color Engine — MD3E Expressive Tonal Generator, Quantizer & NCM v3 Tokens
   ========================================================================== */

MD3E.ColorEngine = (function () {
  var PRESETS = [
    { id: 'electric-violet', name: '紫羅蘭', hex: '#9b7cff', tertiaryHex: '#f472b6' },
    { id: 'sakura-bloom',    name: '玫瑰紅', hex: '#fb7185', tertiaryHex: '#a78bfa' },
    { id: 'cyber-cyan',      name: '晴空藍', hex: '#38bdf8', tertiaryHex: '#34d399' },
    { id: 'sunset-coral',    name: '珊瑚橘', hex: '#fb923c', tertiaryHex: '#f472b6' },
    { id: 'matcha-mist',     name: '翡翠綠', hex: '#34d399', tertiaryHex: '#60a5fa' },
    { id: 'midnight-indigo', name: '靛藍', hex: '#6366f1', tertiaryHex: '#22d3ee' },
    { id: 'amber-velvet',    name: '琥珀黃', hex: '#fbbf24', tertiaryHex: '#f87171' },
    { id: 'monochrome-frost',name: '銀灰', hex: '#cbd5e1', tertiaryHex: '#94a3b8' }
  ];

  var styleEl = null;
  var currentRenderedPalette = null;
  var lastWrittenPaletteCss = '';
  var quantCanvas = null;
  var quantCtx = null;

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function hexToRgb(hex) {
    if (typeof hex !== 'string') return [155, 124, 255];
    var clean = hex.replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [155, 124, 255];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map(function (c) {
      return clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0');
    }).join('');
  }

  function mixRgb(a, b, t) {
    var k = clamp(t, 0, 1);
    return [
      Math.round(a[0] + (b[0] - a[0]) * k),
      Math.round(a[1] + (b[1] - a[1]) * k),
      Math.round(a[2] + (b[2] - a[2]) * k)
    ];
  }

  function rgbStr(rgb) {
    return rgb[0] + ', ' + rgb[1] + ', ' + rgb[2];
  }

  function rgbaStr(rgb, alpha) {
    return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + Number(alpha.toFixed(3)) + ')';
  }

  function rgbToHsl(rgb) {
    var r = rgb[0] / 255;
    var g = rgb[1] / 255;
    var b = rgb[2] / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var h = 0;
    var s = 0;
    var l = (max + min) / 2;

    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h * 360, s * 100, l * 100];
  }

  function hslToRgb(h, s, l) {
    var hue = ((h % 360) + 360) % 360 / 360;
    var sat = clamp(s, 0, 100) / 100;
    var lig = clamp(l, 0, 100) / 100;

    if (sat === 0) {
      var v = Math.round(lig * 255);
      return [v, v, v];
    }

    function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }

    var q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    var p = 2 * lig - q;
    return [
      Math.round(hue2rgb(p, q, hue + 1 / 3) * 255),
      Math.round(hue2rgb(p, q, hue) * 255),
      Math.round(hue2rgb(p, q, hue - 1 / 3) * 255)
    ];
  }

  function relativeLuminance(rgb) {
    var vals = rgb.map(function (c) {
      var v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * vals[0] + 0.7152 * vals[1] + 0.0722 * vals[2];
  }

  function contrastRatio(rgbA, rgbB) {
    var l1 = relativeLuminance(rgbA);
    var l2 = relativeLuminance(rgbB);
    var hi = Math.max(l1, l2);
    var lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function hueDistance(h1, h2) {
    var a = ((Number(h1) % 360) + 360) % 360;
    var b = ((Number(h2) % 360) + 360) % 360;
    var d = Math.abs(a - b);
    return d > 180 ? 360 - d : d;
  }

  function normalizeAuroraRgb(rgb, isDark) {
    var hsl = rgbToHsl(rgb);
    var hh = hsl[0];
    var ss = hsl[1];
    var ll = hsl[2];
    if (isDark) {
      var outS = ss >= 14 ? clamp(ss, 56, 90) : ss;
      var outL = clamp(ll, 56, 72);
      return hslToRgb(hh, outS, outL);
    }
    var lightS = ss >= 14 ? clamp(ss, 42, 80) : ss;
    var lightL = clamp(ll, 46, 62);
    return hslToRgb(hh, lightS, lightL);
  }

  function normalizeDeg(hue) {
    return ((hue % 360) + 360) % 360;
  }

  /**
   * Generate a full MD3E Expressive palette from a seed RGB color.
   * Ensures vibrant accents and readable foreground/background contrast.
   */
  function generatePalette(seedRgb, scheme, mode, customTertiaryRgb, coverAccents) {
    var isDark = mode !== 'light';
    var hsl = rgbToHsl(seedRgb);
    var h = hsl[0];
    var s = hsl[1];

    var primarySat = s;
    var secondaryShift = 24;
    var secondarySat = s * 0.48;
    var tertiaryShift = 118;
    var tertiarySat = Math.max(46, s * 0.92);
    var surfaceSat = clamp(s * 0.22, 4, 22);

    if (scheme === 'expressive') {
      primarySat = s < 14 ? s : clamp(s * 1.15, 58, 92);
      secondaryShift = 26;
      secondarySat = s < 14 ? s * 0.6 : clamp(s * 0.42, 18, 48);
      tertiaryShift = 122;
      tertiarySat = s < 14 ? 32 : clamp(s * 1.05, 54, 92);
      surfaceSat = s < 12 ? 6 : clamp(s * 0.26, 10, 26);
    } else if (scheme === 'vibrant') {
      primarySat = s < 14 ? s : clamp(s * 1.25, 68, 96);
      secondaryShift = 42;
      secondarySat = s < 14 ? s * 0.7 : clamp(s * 0.68, 34, 68);
      tertiaryShift = 152;
      tertiarySat = s < 14 ? 40 : clamp(s * 1.12, 62, 96);
      surfaceSat = s < 12 ? 8 : clamp(s * 0.30, 12, 28);
    } else if (scheme === 'tonal-spot') {
      primarySat = clamp(s, 20, 74);
      secondaryShift = 8;
      secondarySat = clamp(s * 0.36, 12, 36);
      tertiaryShift = 60;
      tertiarySat = clamp(s * 0.58, 22, 56);
      surfaceSat = clamp(s * 0.16, 4, 16);
    } else if (scheme === 'fidelity') {
      primarySat = s;
      secondaryShift = 0;
      secondarySat = clamp(s * 0.45, 10, 48);
      tertiaryShift = 45;
      tertiarySat = clamp(s * 0.72, 18, 72);
      surfaceSat = clamp(s * 0.14, 4, 16);
    }

    var primary = isDark ? hslToRgb(h, primarySat, 74) : hslToRgb(h, clamp(primarySat, 32, 92), 44);
    var primaryContainer = isDark ? hslToRgb(h, clamp(primarySat * 0.75, 18, 70), 28) : hslToRgb(h, clamp(primarySat * 0.75, 22, 82), 86);
    var onPrimary = contrastRatio(primary, [16, 14, 24]) >= 4.5 ? [16, 14, 24] : [255, 255, 255];
    var onPrimaryContainer = isDark ? hslToRgb(h, clamp(primarySat * 0.6, 15, 70), 92) : hslToRgb(h, clamp(primarySat * 0.8, 20, 80), 18);

    var secondary = isDark ? hslToRgb(h + secondaryShift, secondarySat, 78) : hslToRgb(h + secondaryShift, secondarySat, 38);
    var tertiary = customTertiaryRgb
      ? (isDark ? mixRgb(customTertiaryRgb, [255, 255, 255], 0.18) : mixRgb(customTertiaryRgb, [0, 0, 0], 0.16))
      : (isDark ? hslToRgb(h + tertiaryShift, tertiarySat, 74) : hslToRgb(h + tertiaryShift, tertiarySat, 46));

    var surfaceLowest = isDark ? hslToRgb(h, surfaceSat, 7) : hslToRgb(h, surfaceSat * 0.7, 96);
    var surface = isDark ? hslToRgb(h, surfaceSat, 11) : hslToRgb(h, surfaceSat * 0.65, 93);
    var surfaceHigh = isDark ? hslToRgb(h, surfaceSat * 1.05, 17) : hslToRgb(h, surfaceSat * 0.6, 98);

    var onSurface = isDark ? hslToRgb(h, clamp(surfaceSat * 0.5, 4, 18), 94) : hslToRgb(h, clamp(surfaceSat * 0.6, 8, 24), 14);
    var onSurfaceMuted = isDark ? hslToRgb(h, clamp(surfaceSat * 0.45, 4, 16), 74) : hslToRgb(h, clamp(surfaceSat * 0.5, 6, 20), 38);

    var auroraSurfaceSat = (isDark && h >= 75 && h <= 195) ? Math.min(surfaceSat, 11) : surfaceSat;
    var auroraBase = isDark ? hslToRgb(h, auroraSurfaceSat, 6) : surfaceLowest;
    var aurC1, aurC2, aurC3;
    var seedIsGreen = h >= 75 && h <= 175;

    if (Array.isArray(coverAccents) && coverAccents.length >= 2) {
      aurC1 = normalizeAuroraRgb(coverAccents[0], isDark);
      aurC2 = normalizeAuroraRgb(coverAccents[1], isDark);
      if (coverAccents.length >= 3 && coverAccents[2]) {
        aurC3 = normalizeAuroraRgb(coverAccents[2], isDark);
      } else {
        var c1Hsl = rgbToHsl(aurC1);
        var c2Hue = rgbToHsl(aurC2)[0];
        var candA = normalizeDeg(c1Hsl[0] - 52);
        var candB = normalizeDeg(c1Hsl[0] + 52);
        var c1IsGreen = c1Hsl[0] >= 75 && c1Hsl[0] <= 175;
        var aGreen = !c1IsGreen && candA >= 85 && candA <= 155;
        var bGreen = !c1IsGreen && candB >= 85 && candB <= 155;
        var chosenC3Hue = (aGreen !== bGreen)
          ? (aGreen ? candB : candA)
          : (hueDistance(candA, c2Hue) >= hueDistance(candB, c2Hue) ? candA : candB);
        var c3Sat = c1Hsl[1] >= 14 ? clamp(c1Hsl[1], isDark ? 56 : 42, isDark ? 86 : 78) : c1Hsl[1];
        aurC3 = hslToRgb(chosenC3Hue, c3Sat, isDark ? 64 : 52);
      }
    } else {
      aurC1 = primary;
      if (customTertiaryRgb) {
        aurC2 = tertiary;
      } else {
        var tHue = normalizeDeg(h + tertiaryShift);
        if (!seedIsGreen && tHue >= 80 && tHue <= 160) {
          aurC2 = hslToRgb(h - 58, tertiarySat, isDark ? 68 : 46);
        } else {
          aurC2 = tertiary;
        }
      }
      var aurC2Hue = rgbToHsl(aurC2)[0];
      var c3Hue = normalizeDeg(h - 48);
      if (hueDistance(c3Hue, aurC2Hue) < 32 || (!seedIsGreen && c3Hue >= 80 && c3Hue <= 160)) {
        var altHue = normalizeDeg(h + 54);
        if (hueDistance(altHue, aurC2Hue) >= hueDistance(c3Hue, aurC2Hue) && (seedIsGreen || altHue < 80 || altHue > 160)) {
          c3Hue = altHue;
        } else if (hueDistance(c3Hue, aurC2Hue) < 32) {
          c3Hue = altHue;
        }
      }
      aurC3 = hslToRgb(c3Hue, s >= 14 ? clamp(primarySat * 0.82, 36, 82) : primarySat * 0.8, isDark ? 64 : 44);
    }

    return {
      mode: isDark ? 'dark' : 'light',
      scheme: scheme,
      seed: seedRgb,
      primary: primary,
      onPrimary: onPrimary,
      primaryContainer: primaryContainer,
      onPrimaryContainer: onPrimaryContainer,
      secondary: secondary,
      tertiary: tertiary,
      surfaceLowest: surfaceLowest,
      surface: surface,
      surfaceHigh: surfaceHigh,
      onSurface: onSurface,
      onSurfaceMuted: onSurfaceMuted,
      auroraBase: auroraBase,
      auroraColors: [aurC1, aurC2, aurC3]
    };
  }

  /**
   * Extract multi-hue vibrant cover accents + dominant color via reusable 24x24 Canvas quantization.
   */
  function extractCoverPaletteFromImage(img) {
    try {
      if (!img) return null;
      var w = img.naturalWidth || img.videoWidth || img.width || 0;
      var h = img.naturalHeight || img.videoHeight || img.height || 0;
      if (w === 0 || h === 0) return null;

      if (!quantCanvas) {
        quantCanvas = document.createElement('canvas');
        quantCanvas.width = 24;
        quantCanvas.height = 24;
        quantCtx = quantCanvas.getContext('2d');
      }
      if (!quantCtx) return null;
      quantCtx.clearRect(0, 0, 24, 24);
      quantCtx.drawImage(img, 0, 0, 24, 24);
      var data = quantCtx.getImageData(0, 0, 24, 24).data;

      var buckets = Object.create(null);
      for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        var r = data[i];
        var g = data[i + 1];
        var b = data[i + 2];
        var qr = r >> 3;
        var qg = g >> 3;
        var qb = b >> 3;
        var key = (qr << 10) | (qg << 5) | qb;
        if (!buckets[key]) {
          buckets[key] = { count: 0, rSum: 0, gSum: 0, bSum: 0 };
        }
        buckets[key].count++;
        buckets[key].rSum += r;
        buckets[key].gSum += g;
        buckets[key].bSum += b;
      }

      var candidates = [];
      var keys = Object.keys(buckets);
      for (var k = 0; k < keys.length; k++) {
        var bucket = buckets[keys[k]];
        var avg = [
          Math.round(bucket.rSum / bucket.count),
          Math.round(bucket.gSum / bucket.count),
          Math.round(bucket.bSum / bucket.count)
        ];
        var hsl = rgbToHsl(avg);
        var sat = hsl[1];
        var lig = hsl[2];
        var lumaPenalty = (lig < 12 || lig > 92) ? 0.28 : 1.0;
        var chromaWeight = sat > 18 ? (0.45 + (sat / 100) * 1.45) : 0.18;
        var score = bucket.count * chromaWeight * lumaPenalty;
        candidates.push({ rgb: avg, hue: hsl[0], sat: sat, lig: lig, score: score });
      }
      if (!candidates.length) return null;

      candidates.sort(function (a, b) {
        return b.score - a.score;
      });

      var dominant = candidates[0].rgb;
      var accents = [dominant];
      var accentHues = [candidates[0].hue];

      for (var ci = 1; ci < candidates.length && accents.length < 3; ci++) {
        var cand = candidates[ci];
        if (cand.sat < 20 || cand.lig < 14 || cand.lig > 90) continue;
        var farEnough = true;
        for (var ai = 0; ai < accentHues.length; ai++) {
          if (hueDistance(cand.hue, accentHues[ai]) < 34) {
            farEnough = false;
            break;
          }
        }
        if (farEnough) {
          accents.push(cand.rgb);
          accentHues.push(cand.hue);
        }
      }

      return { dominant: dominant, accents: accents };
    } catch (e) {
      return null;
    }
  }

  function extractDominantColorFromImage(img) {
    var pal = extractCoverPaletteFromImage(img);
    return pal ? pal.dominant : null;
  }

  function extractDominantColorFromUrl(url) {
    return new Promise(function (resolve) {
      if (!url) return resolve(null);
      var img = new Image();
      if (!url.startsWith('blob:') && !url.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = function () {
        resolve(extractDominantColorFromImage(img));
      };
      img.onerror = function () {
        resolve(null);
      };
      img.src = url;
    });
  }

  function ensureStyleEl() {
    if (!styleEl || !document.head.contains(styleEl)) {
      styleEl = document.getElementById('md3e-token-override');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'md3e-token-override';
        document.head.appendChild(styleEl);
      }
    }
    return styleEl;
  }

  function buildNcmVarsCss(pal, cfg) {
    var isDark = pal.mode === 'dark';
    var primary = pal.primary;
    var fg = pal.onSurface;
    var fgMuted = pal.onSurfaceMuted;
    var white = [255, 255, 255];
    var surfaceAlpha = clamp((cfg.glassOpacity || 52) / 100, 0.10, 0.92);
    var rimVal = cfg.glassRim != null ? cfg.glassRim : 28;
    var borderAlpha = clamp((rimVal / 100) * 0.13, 0, 0.14);
    var specAlpha = clamp((rimVal / 100) * 0.17, 0, 0.18);
    var tintAlpha = clamp((cfg.glassTint != null ? cfg.glassTint : 16) / 100, 0, 0.55);
    var isImageBg = Boolean(cfg && cfg.bgMode && cfg.bgMode !== 'aurora');
    var rawSidebarOpacity = isImageBg
      ? (cfg.sidebarCustomOpacity != null ? Number(cfg.sidebarCustomOpacity) : 24)
      : (cfg.sidebarOpacity != null ? Number(cfg.sidebarOpacity) : 0);
    var sidebarAlpha = clamp(rawSidebarOpacity / 100, 0, 0.85);
    var sidebarBri = clamp(cfg.sidebarBrightness != null ? Number(cfg.sidebarBrightness) : 100, 50, 150);
    var sidebarLift = 'rgba(255, 255, 255, 0)';
    if (sidebarBri > 100) {
      sidebarLift = 'rgba(255, 255, 255, ' + (((sidebarBri - 100) / 50) * (isDark ? 0.24 : 0.45)).toFixed(3) + ')';
    } else if (sidebarBri < 100) {
      sidebarLift = 'rgba(0, 0, 0, ' + (((100 - sidebarBri) / 50) * (isDark ? 0.34 : 0.16)).toFixed(3) + ')';
    }

    var lines = [];
    // MD3E tokens
    lines.push('--md3e-primary-rgb: ' + rgbStr(primary) + ';');
    lines.push('--md3e-primary: rgb(' + rgbStr(primary) + ');');
    lines.push('--md3e-on-primary-rgb: ' + rgbStr(pal.onPrimary) + ';');
    lines.push('--md3e-on-primary: rgb(' + rgbStr(pal.onPrimary) + ');');
    lines.push('--md3e-primary-container-rgb: ' + rgbStr(pal.primaryContainer) + ';');
    lines.push('--md3e-primary-container: rgb(' + rgbStr(pal.primaryContainer) + ');');
    lines.push('--md3e-on-primary-container-rgb: ' + rgbStr(pal.onPrimaryContainer) + ';');
    lines.push('--md3e-on-primary-container: rgb(' + rgbStr(pal.onPrimaryContainer) + ');');
    lines.push('--md3e-secondary-rgb: ' + rgbStr(pal.secondary) + ';');
    lines.push('--md3e-secondary: rgb(' + rgbStr(pal.secondary) + ');');
    lines.push('--md3e-tertiary-rgb: ' + rgbStr(pal.tertiary) + ';');
    lines.push('--md3e-tertiary: rgb(' + rgbStr(pal.tertiary) + ');');
    lines.push('--md3e-surface-lowest-rgb: ' + rgbStr(pal.surfaceLowest) + ';');
    lines.push('--md3e-surface-rgb: ' + rgbStr(pal.surface) + ';');
    lines.push('--md3e-surface-high-rgb: ' + rgbStr(pal.surfaceHigh) + ';');
    lines.push('--md3e-on-surface-rgb: ' + rgbStr(fg) + ';');
    lines.push('--md3e-on-surface: rgb(' + rgbStr(fg) + ');');
    lines.push('--md3e-on-surface-muted-rgb: ' + rgbStr(fgMuted) + ';');

    // Glass & background vars
    var baseBlur = clamp(cfg.glassBlur != null ? Number(cfg.glassBlur) : 10, 0, 28);
    var useFastBlurTier = Boolean(cfg && cfg.perfBoost !== false && cfg.glassQuality === 'balanced');
    var blurSm = useFastBlurTier ? Math.max(0, Math.min(6, Math.round(baseBlur * 0.6))) : (baseBlur + 2);
    var blurMd = useFastBlurTier ? Math.max(0, Math.min(8, Math.round(baseBlur * 0.8))) : (baseBlur + 4);
    var blurLg = useFastBlurTier ? Math.max(0, Math.min(10, baseBlur)) : (baseBlur + 6);
    var blurXl = useFastBlurTier ? Math.max(0, Math.min(12, baseBlur + 2)) : (baseBlur + 8);
    lines.push('--md3e-glass-blur: ' + baseBlur + 'px;');
    lines.push('--md3e-glass-blur-sm: ' + blurSm + 'px;');
    lines.push('--md3e-glass-blur-md: ' + blurMd + 'px;');
    lines.push('--md3e-glass-blur-lg: ' + blurLg + 'px;');
    lines.push('--md3e-glass-blur-xl: ' + blurXl + 'px;');
    lines.push('--md3e-glass-alpha: ' + surfaceAlpha.toFixed(2) + ';');
    lines.push('--md3e-glass-alpha-high: ' + clamp(surfaceAlpha + 0.16, 0.18, 0.96).toFixed(2) + ';');
    lines.push('--md3e-glass-alpha-low: ' + clamp(surfaceAlpha - 0.18, 0.08, 0.72).toFixed(2) + ';');
    lines.push('--md3e-glass-saturate: 1.15;');
    lines.push('--md3e-glass-border-alpha: ' + borderAlpha.toFixed(3) + ';');
    lines.push('--md3e-glass-specular-alpha: ' + specAlpha.toFixed(3) + ';');
    lines.push('--md3e-glass-tint-alpha: ' + tintAlpha.toFixed(3) + ';');
    lines.push('--md3e-sidebar-alpha: ' + sidebarAlpha.toFixed(3) + ';');
    lines.push('--md3e-sidebar-lift: ' + sidebarLift + ';');

    // NCM v3 native token overrides
    var primaryAlphas = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05];
    for (var i = 0; i < primaryAlphas.length; i++) {
      lines.push('--colorPrimary' + (i + 1) + ': ' + rgbaStr(primary, primaryAlphas[i]) + ' !important;');
    }
    var fgAlphas = [1, 0.85, 0.72, 0.58, 0.45, 0.34, 0.24, 0.16, 0.10, 0.06, 0.035, 0.045];
    for (var j = 0; j < fgAlphas.length; j++) {
      lines.push('--colorBlack' + (j + 1) + ': ' + rgbaStr(fg, fgAlphas[j]) + ' !important;');
      lines.push('--colorWhite' + (j + 1) + ': ' + rgbaStr(white, fgAlphas[j]) + ' !important;');
    }
    for (var s = 0; s < 7; s++) {
      lines.push('--colorSidebar' + (s + 1) + ': ' + rgbaStr(fg, fgAlphas[s]) + ' !important;');
    }
    lines.push('--colorSidebar8: ' + rgbaStr(pal.surfaceHigh, 0.65) + ' !important;');
    lines.push('--colorSidebar9: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar10: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar11: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar12: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar13: ' + rgbaStr(pal.onPrimary, 1) + ' !important;');

    lines.push('--colorSecondary1_1: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSecondary1_2: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSecondary2_1: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSecondary3_1: ' + rgbaStr(pal.tertiary, 1) + ' !important;');
    lines.push('--colorSecondary3_2: ' + rgbaStr(pal.primaryContainer, 0.75) + ' !important;');

    lines.push('--colorBackground: ' + rgbaStr(pal.surface, isDark ? 0.24 : 0.48) + ' !important;');
    lines.push('--colorBackgroundWhite: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.46, 0.12, 0.50)) + ' !important;');

    lines.push('--colorFunction1: ' + rgbaStr(fg, 0.56) + ' !important;');
    lines.push('--colorFunction2: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.48, 0.14, 0.52)) + ' !important;');
    lines.push('--colorFunction3: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.42, 0.12, 0.46)) + ' !important;');
    lines.push('--colorFunction4: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha + 0.24, 0.56, 0.86)) + ' !important;');
    lines.push('--colorFunction5: ' + rgbaStr(fg, 0.08) + ' !important;');
    lines.push('--colorFunction6: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.52, 0.16, 0.54)) + ' !important;');
    lines.push('--colorFunction7: ' + rgbaStr(fg, 0.82) + ' !important;');
    lines.push('--colorFunction8: ' + rgbaStr(fg, 1) + ' !important;');
    lines.push('--colorFunction9: ' + rgbaStr(fg, 0.07) + ' !important;');
    lines.push('--colorFunction10: ' + rgbaStr(fg, 0.12) + ' !important;');
    lines.push('--colorFunction11: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorFunction15: ' + rgbaStr(pal.surfaceHigh, 0.88) + ' !important;');
    lines.push('--colorFunction16: ' + rgbaStr(pal.surfaceLowest, 0.92) + ' !important;');
    lines.push('--colorFunction17: ' + rgbaStr(pal.surface, clamp(surfaceAlpha, 0.14, 0.85)) + ' !important;');

    lines.push('--colorMask1: rgba(0, 0, 0, 0.65) !important;');
    lines.push('--colorMask2: rgba(0, 0, 0, 0.30) !important;');
    lines.push('--colorMask3: rgba(0, 0, 0, 0.22) !important;');
    lines.push('--colorMask4: rgba(0, 0, 0, 0.10) !important;');
    lines.push('--colorMask5: rgba(0, 0, 0, 0) !important;');
    lines.push('--skin-blur: none !important;');
    lines.push('--minibar-hover--mask-bg: transparent !important;');

    lines.push('--reset-white: ' + rgbStr(pal.surfaceHigh) + ' !important;');
    lines.push('--reset-black: ' + rgbStr(fg) + ' !important;');

    var greyLevels = { 0: 249, 1: 230, 2: 198, 3: 167, 5: 107, 6: 85, 7: 65, 8: 46, 9: 28 };
    var gKeys = Object.keys(greyLevels);
    for (var g = 0; g < gKeys.length; g++) {
      var gk = gKeys[g];
      var t = (249 - greyLevels[gk]) / 221;
      var mixed = isDark ? mixRgb(pal.surfaceHigh, fg, t) : mixRgb(pal.surfaceHigh, fg, t);
      lines.push('--reset-grey-' + gk + ': ' + rgbStr(mixed) + ' !important;');
    }

    // RNP compatibility tokens
    lines.push('--rnp-accent-color: rgb(' + rgbStr(primary) + ');');
    lines.push('--rnp-accent-color-rgb: ' + rgbStr(primary) + ';');
    lines.push('--rnp-accent-color-on-primary: rgb(' + rgbStr(pal.onPrimary) + ');');
    lines.push('--rnp-accent-color-shade-2: rgb(' + rgbStr(fg) + ');');
    lines.push('--rnp-accent-color-shade-1: ' + rgbaStr(fg, 0.78) + ';');

    return ':root, html.md3e-glass-active {\n  ' + lines.join('\n  ') + '\n}';
  }

  function writePaletteNow(palette, cfg) {
    var cssText = buildNcmVarsCss(palette, cfg);
    if (cssText !== lastWrittenPaletteCss) {
      var el = ensureStyleEl();
      if (el.textContent !== cssText) {
        el.textContent = cssText;
      }
      lastWrittenPaletteCss = cssText;
    }
    currentRenderedPalette = palette;
    var wantDark = palette.mode === 'dark';
    var wantLight = palette.mode === 'light';
    if (document.body.classList.contains('md3e-dark') !== wantDark) {
      document.body.classList.toggle('md3e-dark', wantDark);
    }
    if (document.body.classList.contains('md3e-light') !== wantLight) {
      document.body.classList.toggle('md3e-light', wantLight);
    }
  }

  function applyPalette(palette, cfg) {
    writePaletteNow(palette, cfg);
    return palette;
  }

  function getPresetById(id) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].id === id) return PRESETS[i];
    }
    return PRESETS[0];
  }

  return {
    PRESETS: PRESETS,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    rgbToHsl: rgbToHsl,
    hslToRgb: hslToRgb,
    contrastRatio: contrastRatio,
    generatePalette: generatePalette,
    extractCoverPaletteFromImage: extractCoverPaletteFromImage,
    extractDominantColorFromImage: extractDominantColorFromImage,
    extractDominantColorFromUrl: extractDominantColorFromUrl,
    applyPalette: applyPalette,
    getPresetById: getPresetById
  };
})();
