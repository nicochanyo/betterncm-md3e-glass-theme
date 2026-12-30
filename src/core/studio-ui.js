/* ==========================================================================
   MD3E Expressive Glass Control Center — Drawer, Nav Trigger, Quick Config & Toast
   ========================================================================== */

MD3E.StudioUI = (function () {
  var activeTab = 'bg';
  var panelEl = null;
  var btnEl = null;
  var quickConfigEl = null;
  var toastEl = null;
  var toastTimer = null;
  var conflictDetected = false;
  var isSelfConfigWrite = false;
  var navObsAttached = false;
  var fileInputEl = null;
  var importInputEl = null;
  var REPO_URL = 'https://github.com/nicochanyo/betterncm-md3e-glass-theme';
  var ISSUES_URL = 'https://github.com/nicochanyo/betterncm-md3e-glass-theme/issues';

  function openExternalUrl(url) {
    if (!url) return;
    try {
      if (typeof betterncm !== 'undefined' && betterncm && betterncm.ncm && typeof betterncm.ncm.openUrl === 'function') {
        betterncm.ncm.openUrl(url);
        return;
      }
    } catch (e) {}
    try {
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(url, '_blank', 'noopener');
      }
    } catch (e) {}
  }

  function t(key, params) {
    return (MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t(key, params) : String(key);
  }

  function setConfigFromUi(patch) {
    isSelfConfigWrite = true;
    try {
      MD3E.Config.set(patch);
    } finally {
      isSelfConfigWrite = false;
    }
  }

  var PALETTE_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/>' +
    '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/>' +
    '<circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/>' +
    '<circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/>' +
    '<circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/>' +
    '</svg>';

  var RESET_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>' +
    '<path d="M3 3v5h5"/>' +
    '</svg>';

  var RESET_SM_ICON_SVG =
    '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>' +
    '<path d="M3 3v5h5"/>' +
    '</svg>';

  var SECTION_RESET_MAP = {
    'bg-source': { labelKey: 'section.bg-source', keys: ['bgMode', 'bgCustomId', 'bgUrl'] },
    'bg-aurora': { labelKey: 'section.bg-aurora', keys: ['auroraDynamic', 'auroraBrightness', 'auroraContrast', 'auroraSpeed', 'auroraFps'] },
    'bg-player': { labelKey: 'section.bg-player', keys: ['playerCustomBg', 'playerBgMode', 'playerBgBrightness', 'playerBgContrast', 'playerBgScrim'] },
    'bg-blur-scrim': { labelKey: 'section.bg-blur-scrim', keys: ['bgBlur', 'bgScrimOpacity', 'bgScrimStyle', 'bgBrightness', 'bgSaturate'] },
    'bg-display': { labelKey: 'section.bg-display', keys: ['bgFit', 'bgPosition', 'bgParallax', 'bgKenBurns'] },
    'color-appearance': { labelKey: 'section.color-appearance', keys: ['themeAppearance'] },
    'color-theme': { labelKey: 'section.color-theme', keys: ['colorSource', 'colorScheme'] },
    'color-presets': { labelKey: 'section.color-presets', keys: ['presetId', 'customSeedHex'] },
    'color-system': { labelKey: 'section.color-system', keys: ['nativeMenuTint'] },
    'glass-quality': { labelKey: 'section.glass-quality', keys: ['glassQuality'] },
    'glass-material': { labelKey: 'section.glass-material', keys: ['glassBlur', 'glassOpacity', 'glassRim', 'glassTint'] },
    'glass-sidebar': { labelKey: 'section.glass-sidebar', keys: ['sidebarCustomOpacity', 'sidebarOpacity', 'sidebarBrightness'] },
    'glass-corner': { labelKey: 'section.glass-corner', keys: ['cornerStyle'] },
    'glass-layout': { labelKey: 'section.glass-layout', keys: ['perfBoost', 'floatingPlaybar', 'vinylGlass', 'lyricBlur', 'lyricShadow', 'lyricAmllTtml', 'lyricDuetAlign', 'lyricBgVocals', 'lyricRomaji', 'filmGrain', 'hideLogo'] },
    'motion-intensity': { labelKey: 'section.motion-intensity', keys: ['motionIntensity'] },
    'motion-effects': { labelKey: 'section.motion-effects', keys: ['enableFlowProgress', 'enableShapeMorph', 'enableSlidingPill', 'enableGlare', 'enableRipple'] }
  };

  var CLOSE_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<path d="M18 6L6 18M6 6l12 12"/>' +
    '</svg>';

  var WARN_ICON_SVG =
    '<svg class="md3e-banner-warn-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="12" cy="12" r="10"/>' +
    '<line x1="12" y1="8" x2="12" y2="12"/>' +
    '<line x1="12" y1="16" x2="12.01" y2="16"/>' +
    '</svg>';

  function showToast(message) {
    if (!toastEl || !document.body.contains(toastEl)) {
      toastEl = document.getElementById('md3e-toast');
      if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.id = 'md3e-toast';
        document.body.appendChild(toastEl);
      }
    }
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2400);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function calcSliderPct(val, min, max) {
    var span = Number(max) - Number(min);
    if (!span || span <= 0) return '0';
    var pct = ((Number(val) - Number(min)) / span) * 100;
    pct = Math.min(100, Math.max(0, pct));
    return pct.toFixed(1);
  }

  function makeSlider(id, label, min, max, step, val, unit) {
    var pct = calcSliderPct(val, min, max);
    return (
      '<div class="md3e-slider-row">' +
        '<div class="md3e-slider-head">' +
          '<span>' + escapeHtml(label) + '</span>' +
          '<span class="md3e-slider-val" data-val-for="' + id + '">' + val + (unit || '') + '</span>' +
        '</div>' +
        '<input class="md3e-range" type="range" data-cfg="' + id + '" data-unit="' + (unit || '') + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" value="' + val + '" style="--md3e-pct:' + pct + '%">' +
      '</div>'
    );
  }

  function makeSwitch(id, label, desc, checked) {
    return (
      '<div class="md3e-switch-row">' +
        '<div>' +
          '<div class="md3e-switch-label">' + escapeHtml(label) + '</div>' +
          (desc ? '<div class="md3e-switch-desc">' + escapeHtml(desc) + '</div>' : '') +
        '</div>' +
        '<input class="md3e-switch" type="checkbox" data-cfg="' + id + '"' + (checked ? ' checked' : '') + '>' +
      '</div>'
    );
  }

  function makeSegGroup(key, options, current) {
    return (
      '<div class="md3e-seg-row">' +
        options.map(function (opt) {
          var cls = 'md3e-seg-btn' + (opt.value === current ? ' is-active' : '');
          return '<button type="button" class="' + cls + '" data-seg="' + key + '" data-value="' + opt.value + '">' + escapeHtml(opt.label) + '</button>';
        }).join('') +
      '</div>'
    );
  }

  function makeCardTitle(title, sectionId) {
    var resetBtn = sectionId
      ? '<button type="button" class="md3e-section-reset" data-reset-section="' + sectionId + '" title="' + escapeHtml(t('section.resetTitle', { name: title })) + '">' + RESET_SM_ICON_SVG + '<span>' + escapeHtml(t('section.reset')) + '</span></button>'
      : '';
    return '<div class="md3e-card-title"><span>' + escapeHtml(title) + '</span>' + resetBtn + '</div>';
  }

  function syncConditionalSections() {
    if (!panelEl) return;
    var cfg = MD3E.Config.get();
    var customPanel = panelEl.querySelector('#md3e-bg-custom-panel');
    var urlPanel = panelEl.querySelector('#md3e-bg-url-panel');
    var customColorRow = panelEl.querySelector('#md3e-custom-color-row');
    var auroraMotionWrap = panelEl.querySelector('#md3e-aurora-motion-wrap');
    if (customPanel) customPanel.classList.toggle('is-hidden', cfg.bgMode !== 'custom');
    if (urlPanel) urlPanel.classList.toggle('is-hidden', cfg.bgMode !== 'url');
    if (customColorRow) customColorRow.classList.toggle('is-active', cfg.colorSource === 'custom');
    if (auroraMotionWrap) auroraMotionWrap.classList.toggle('is-disabled', !cfg.auroraDynamic);
  }

  function openWallpaperPicker() {
    if (!fileInputEl) {
      fileInputEl = document.createElement('input');
      fileInputEl.type = 'file';
      fileInputEl.accept = 'image/*';
      fileInputEl.style.display = 'none';
      document.body.appendChild(fileInputEl);
      fileInputEl.addEventListener('change', function () {
        if (fileInputEl.files && fileInputEl.files.length) {
          handleFiles(fileInputEl.files);
          fileInputEl.value = '';
        }
      });
    }
    fileInputEl.click();
  }

  function updatePreviewBox() {
    if (!panelEl || !panelEl.classList.contains('is-open')) return;
    var previewImg = panelEl.querySelector('.md3e-bg-preview-img');
    var previewScrim = panelEl.querySelector('.md3e-bg-preview-scrim');
    var previewChip = panelEl.querySelector('#md3e-preview-status');
    if (!previewImg || !previewScrim) return;

    var cfg = MD3E.Config.get();
    var url = MD3E.BgManager.getCurrentUrl();
    if (url) {
      previewImg.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
      previewImg.style.filter = '';
    } else {
      previewImg.style.backgroundImage =
        'radial-gradient(circle at 25% 30%, rgba(var(--md3e-primary-rgb), 0.72), transparent 60%),' +
        'radial-gradient(circle at 80% 75%, rgba(var(--md3e-tertiary-rgb), 0.60), transparent 60%)';
      var aurBriRatio = ((cfg.auroraBrightness != null ? cfg.auroraBrightness : 100) / 100).toFixed(2);
      var aurConRatio = ((cfg.auroraContrast != null ? cfg.auroraContrast : 100) / 100).toFixed(2);
      previewImg.style.filter = 'brightness(' + aurBriRatio + ') contrast(' + aurConRatio + ')';
    }

    var alpha = (cfg.bgScrimOpacity / 100).toFixed(2);
    if (cfg.bgScrimStyle === 'solid') {
      previewScrim.style.background = 'rgba(6, 8, 14, ' + alpha + ')';
    } else if (cfg.bgScrimStyle === 'tonal') {
      previewScrim.style.background = 'linear-gradient(145deg, rgba(var(--md3e-surface-lowest-rgb), ' + alpha + '), rgba(var(--md3e-primary-container-rgb), ' + alpha + '))';
    } else {
      previewScrim.style.background = 'radial-gradient(ellipse at center, rgba(6,8,14,' + (cfg.bgScrimOpacity * 0.55 / 100).toFixed(2) + ') 0%, rgba(6,8,14,' + Math.min(0.95, cfg.bgScrimOpacity * 1.25 / 100).toFixed(2) + ') 100%)';
    }

    if (previewChip) {
      if (url) {
        previewChip.textContent = t('bg.previewStatusImage', { blur: cfg.bgBlur, scrim: cfg.bgScrimOpacity });
      } else {
        var aurBri = cfg.auroraBrightness != null ? cfg.auroraBrightness : 100;
        var aurSpd = cfg.auroraSpeed != null ? cfg.auroraSpeed : 100;
        var aurFps = cfg.auroraFps != null ? cfg.auroraFps : 24;
        var detail = cfg.auroraDynamic ? (aurSpd + '% · ' + aurFps + ' FPS') : t('bg.previewStatic');
        previewChip.textContent = t('bg.previewStatusAurora', { brightness: aurBri, detail: detail });
      }
    }
  }

  async function renderGallery() {
    if (!panelEl) return;
    var grid = panelEl.querySelector('#md3e-gallery-grid');
    if (!grid) return;
    var cfg = MD3E.Config.get();
    var gallery = MD3E.BgManager.loadGalleryMeta();
    if (!gallery.length) {
      grid.innerHTML = '<div class="md3e-gallery-empty">' + escapeHtml(t('bg.galleryEmpty')) + '</div>';
      return;
    }

    grid.innerHTML = '';
    for (var i = 0; i < gallery.length; i++) {
      (function (item) {
        var el = document.createElement('div');
        el.className = 'md3e-gallery-item' + (cfg.bgMode === 'custom' && cfg.bgCustomId === item.id ? ' is-active' : '');
        el.title = item.name;
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'md3e-gallery-del';
        del.textContent = '×';
        del.title = t('bg.removeImgTitle');
        del.addEventListener('click', async function (ev) {
          ev.stopPropagation();
          var remaining = await MD3E.BgManager.removeWallpaper(item.id);
          if (MD3E.Config.get().bgCustomId === item.id) {
            MD3E.Config.set({
              bgCustomId: remaining.length ? remaining[0].id : '',
              bgMode: remaining.length ? 'custom' : 'aurora'
            });
          }
          await renderGallery();
          syncConditionalSections();
          updatePreviewBox();
          showToast(t('toast.removedImg'));
        });
        el.appendChild(del);

        el.addEventListener('click', function () {
          MD3E.Config.set({ bgMode: 'custom', bgCustomId: item.id });
          renderGallery();
          updatePreviewBox();
        });

        grid.appendChild(el);
        MD3E.BgManager.resolveWallpaperBlobUrl(item).then(function (blobUrl) {
          if (blobUrl) el.style.backgroundImage = 'url("' + blobUrl + '")';
        });
      })(gallery[i]);
    }
  }

  function renderPanelContent() {
    if (!panelEl) return;
    var cfg = MD3E.Config.get();

    var conflictHtml = conflictDetected
      ? '<div class="md3e-banner-warn">' + WARN_ICON_SVG + '<div>' + t('studio.conflictBanner') + '</div></div>'
      : '';

    var presetHtml = MD3E.ColorEngine.PRESETS.map(function (p) {
      var active = cfg.colorSource === 'preset' && cfg.presetId === p.id;
      return (
        '<button type="button" class="md3e-preset-card' + (active ? ' is-active' : '') + '" data-preset="' + p.id + '">' +
          '<span class="md3e-preset-swatch" style="background:linear-gradient(135deg,' + p.hex + ',' + p.tertiaryHex + ')"></span>' +
          '<span class="md3e-preset-name">' + escapeHtml(t('preset.' + p.id)) + '</span>' +
        '</button>'
      );
    }).join('');

    var html =
      '<div class="md3e-studio-header">' +
        '<div class="md3e-studio-brand">' +
          '<div class="md3e-studio-logo">' + PALETTE_ICON_SVG + '</div>' +
          '<div>' +
            '<div class="md3e-studio-title">' + escapeHtml(t('studio.title')) + '</div>' +
            '<div class="md3e-studio-subtitle">' + escapeHtml(t('studio.subtitle')) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="md3e-studio-header-actions">' +
          '<button type="button" class="md3e-icon-btn" id="md3e-reset-btn" title="' + escapeHtml(t('studio.resetAll')) + '">' + RESET_ICON_SVG + '</button>' +
          '<button type="button" class="md3e-icon-btn" id="md3e-close-btn" title="' + escapeHtml(t('studio.close')) + '">' + CLOSE_ICON_SVG + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="md3e-studio-tabs">' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'bg' ? ' is-active' : '') + '" data-tab="bg">' + escapeHtml(t('tab.bg')) + '</button>' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'color' ? ' is-active' : '') + '" data-tab="color">' + escapeHtml(t('tab.color')) + '</button>' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'glass' ? ' is-active' : '') + '" data-tab="glass">' + escapeHtml(t('tab.glass')) + '</button>' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'motion' ? ' is-active' : '') + '" data-tab="motion">' + escapeHtml(t('tab.motion')) + '</button>' +
      '</div>' +

      '<div class="md3e-studio-body">' +
        conflictHtml +

        /* ---------------- TAB 1 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'bg' ? ' is-active' : '') + '" data-pane="bg">' +
          '<div class="md3e-bg-preview-box">' +
            '<div class="md3e-bg-preview-img"></div>' +
            '<div class="md3e-bg-preview-scrim"></div>' +
            '<div class="md3e-bg-preview-mock">' +
              '<span class="md3e-bg-preview-chip">' + escapeHtml(t('bg.previewChip')) + '</span>' +
              '<span class="md3e-bg-preview-chip" id="md3e-preview-status"></span>' +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-source'), 'bg-source') +
            makeSegGroup('bgMode', [
              { value: 'custom', label: t('bg.modeCustom') },
              { value: 'cover', label: t('bg.modeCover') },
              { value: 'aurora', label: t('bg.modeAurora') },
              { value: 'url', label: t('bg.modeUrl') }
            ], cfg.bgMode) +
            '<div class="md3e-subpanel" id="md3e-bg-custom-panel">' +
              '<div class="md3e-dropzone" id="md3e-dropzone">' +
                '<div class="md3e-dropzone-title">' + escapeHtml(t('bg.dropzoneTitle')) + '</div>' +
                '<div class="md3e-dropzone-hint">' + escapeHtml(t('bg.dropzoneHint')) + '</div>' +
              '</div>' +
              '<div class="md3e-gallery-grid" id="md3e-gallery-grid"></div>' +
            '</div>' +
            '<div class="md3e-subpanel" id="md3e-bg-url-panel">' +
              '<div class="md3e-input-row">' +
                '<input class="md3e-input" id="md3e-url-input" type="text" placeholder="' + escapeHtml(t('bg.urlPlaceholder')) + '" value="' + escapeHtml(cfg.bgUrl) + '">' +
                '<button type="button" class="md3e-btn md3e-btn-primary" id="md3e-url-apply">' + escapeHtml(t('bg.apply')) + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-aurora'), 'bg-aurora') +
            '<div class="md3e-switch-list" style="margin-bottom:8px;">' +
              makeSwitch('auroraDynamic', t('bg.auroraDynamic'), t('bg.auroraDynamicDesc'), cfg.auroraDynamic) +
            '</div>' +
            makeSlider('auroraBrightness', t('bg.auroraBrightness'), 40, 160, 1, cfg.auroraBrightness, '%') +
            makeSlider('auroraContrast', t('bg.auroraContrast'), 50, 160, 1, cfg.auroraContrast != null ? cfg.auroraContrast : 100, '%') +
            '<div class="md3e-slider-group" id="md3e-aurora-motion-wrap">' +
              makeSlider('auroraSpeed', t('bg.auroraSpeed'), 20, 300, 10, cfg.auroraSpeed, '%') +
              makeSlider('auroraFps', t('bg.auroraFps'), 10, 60, 1, cfg.auroraFps, ' FPS') +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-player'), 'bg-player') +
            '<div class="md3e-switch-list" style="margin-bottom:10px;">' +
              makeSwitch('playerCustomBg', t('bg.playerCustomBg'), t('bg.playerCustomBgDesc'), cfg.playerCustomBg !== false) +
            '</div>' +
            '<div class="md3e-field-block" style="margin-top:0;">' +
              '<div class="md3e-field-label" style="margin-top:0;">' + escapeHtml(t('bg.playerBgMode')) + '</div>' +
              makeSegGroup('playerBgMode', [
                { value: 'cover-mesh', label: t('bg.playerCoverMesh') },
                { value: 'theme-bg', label: t('bg.playerThemeBg') }
              ], cfg.playerBgMode) +
            '</div>' +
            makeSlider('playerBgBrightness', t('bg.playerBgBrightness'), 40, 160, 1, cfg.playerBgBrightness, '%') +
            makeSlider('playerBgContrast', t('bg.playerBgContrast'), 50, 160, 1, cfg.playerBgContrast != null ? cfg.playerBgContrast : 100, '%') +
            makeSlider('playerBgScrim', t('bg.playerBgScrim'), 0, 85, 1, cfg.playerBgScrim, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-blur-scrim'), 'bg-blur-scrim') +
            makeSlider('bgBlur', t('bg.blurRadius'), 0, 60, 1, cfg.bgBlur, 'px') +
            makeSlider('bgScrimOpacity', t('bg.scrimOpacity'), 0, 90, 1, cfg.bgScrimOpacity, '%') +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('bg.scrimStyle')) + '</div>' +
              makeSegGroup('bgScrimStyle', [
                { value: 'vignette', label: t('bg.scrimVignette') },
                { value: 'tonal', label: t('bg.scrimTonal') },
                { value: 'solid', label: t('bg.scrimSolid') }
              ], cfg.bgScrimStyle) +
            '</div>' +
            makeSlider('bgBrightness', t('bg.brightness'), 30, 130, 1, cfg.bgBrightness, '%') +
            makeSlider('bgSaturate', t('bg.saturate'), 50, 180, 1, cfg.bgSaturate, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-display'), 'bg-display') +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('bg.fit')) + '</div>' +
              makeSegGroup('bgFit', [
                { value: 'cover', label: t('bg.fitCover') },
                { value: 'contain', label: t('bg.fitContain') }
              ], cfg.bgFit) +
            '</div>' +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('bg.position')) + '</div>' +
              makeSegGroup('bgPosition', [
                { value: 'top', label: t('bg.posTop') },
                { value: 'center', label: t('bg.posCenter') },
                { value: 'bottom', label: t('bg.posBottom') }
              ], cfg.bgPosition) +
            '</div>' +
            '<div class="md3e-switch-list">' +
              makeSwitch('bgParallax', t('bg.parallax'), t('bg.parallaxDesc'), cfg.bgParallax) +
              makeSwitch('bgKenBurns', t('bg.kenBurns'), t('bg.kenBurnsDesc'), cfg.bgKenBurns) +
            '</div>' +
          '</div>' +
        '</div>' +

        /* ---------------- TAB 2 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'color' ? ' is-active' : '') + '" data-pane="color">' +
          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-appearance'), 'color-appearance') +
            makeSegGroup('themeAppearance', [
              { value: 'auto', label: t('color.modeAuto') },
              { value: 'dark', label: t('color.modeDark') },
              { value: 'light', label: t('color.modeLight') }
            ], cfg.themeAppearance) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-theme'), 'color-theme') +
            '<div class="md3e-field-block" style="margin-top:0;">' +
              '<div class="md3e-field-label" style="margin-top:0;">' + escapeHtml(t('color.source')) + '</div>' +
              makeSegGroup('colorSource', [
                { value: 'cover', label: t('color.sourceCover') },
                { value: 'wallpaper', label: t('color.sourceWallpaper') },
                { value: 'preset', label: t('color.sourcePreset') },
                { value: 'custom', label: t('color.sourceCustom') }
              ], cfg.colorSource) +
            '</div>' +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('color.scheme')) + '</div>' +
              makeSegGroup('colorScheme', [
                { value: 'expressive', label: t('color.schemeExpressive') },
                { value: 'vibrant', label: t('color.schemeVibrant') },
                { value: 'tonal-spot', label: t('color.schemeTonal') },
                { value: 'fidelity', label: t('color.schemeFidelity') }
              ], cfg.colorScheme) +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-presets'), 'color-presets') +
            '<div class="md3e-preset-grid">' + presetHtml + '</div>' +
            '<div class="md3e-color-picker-row" id="md3e-custom-color-row">' +
              '<span class="md3e-color-picker-label">' + escapeHtml(t('color.customSeed')) + '</span>' +
              '<div class="md3e-color-picker-controls">' +
                '<input type="color" class="md3e-color-input" id="md3e-custom-color" value="' + escapeHtml(cfg.customSeedHex) + '">' +
                '<span class="md3e-color-hex" id="md3e-custom-color-hex">' + escapeHtml(cfg.customSeedHex) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-system'), 'color-system') +
            '<div class="md3e-switch-list">' +
              makeSwitch('nativeMenuTint', t('color.nativeMenuTint'), t('color.nativeMenuTintDesc'), cfg.nativeMenuTint) +
            '</div>' +
          '</div>' +
        '</div>' +

        /* ---------------- TAB 3 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'glass' ? ' is-active' : '') + '" data-pane="glass">' +
          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-quality'), 'glass-quality') +
            makeSegGroup('glassQuality', [
              { value: 'ultra-fast', label: t('glass.qualityFast') },
              { value: 'balanced', label: t('glass.qualityBalanced') },
              { value: 'deep-frost', label: t('glass.qualityDeep') }
            ], cfg.glassQuality) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-material'), 'glass-material') +
            makeSlider('glassBlur', t('glass.blur'), 0, 28, 1, cfg.glassBlur, 'px') +
            makeSlider('glassOpacity', t('glass.opacity'), 10, 92, 1, cfg.glassOpacity, '%') +
            makeSlider('glassRim', t('glass.rim'), 0, 100, 1, cfg.glassRim, '%') +
            makeSlider('glassTint', t('glass.tint'), 0, 50, 1, cfg.glassTint, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-sidebar'), 'glass-sidebar') +
            makeSlider('sidebarCustomOpacity', t('glass.sidebarCustomOpacity'), 0, 85, 1, cfg.sidebarCustomOpacity, '%') +
            makeSlider('sidebarOpacity', t('glass.sidebarOpacity'), 0, 80, 1, cfg.sidebarOpacity, '%') +
            makeSlider('sidebarBrightness', t('glass.sidebarBrightness'), 50, 150, 1, cfg.sidebarBrightness, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-corner'), 'glass-corner') +
            makeSegGroup('cornerStyle', [
              { value: 'compact', label: t('glass.cornerCompact') },
              { value: 'expressive', label: t('glass.cornerExpressive') },
              { value: 'ultra', label: t('glass.cornerUltra') }
            ], cfg.cornerStyle) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-layout'), 'glass-layout') +
            '<div class="md3e-switch-list">' +
              makeSwitch('perfBoost', t('glass.perfBoost'), t('glass.perfBoostDesc'), cfg.perfBoost) +
              makeSwitch('floatingPlaybar', t('glass.floatingPlaybar'), t('glass.floatingPlaybarDesc'), cfg.floatingPlaybar) +
              makeSwitch('vinylGlass', t('glass.vinylGlass'), t('glass.vinylGlassDesc'), cfg.vinylGlass) +
              makeSwitch('lyricBlur', t('glass.lyricBlur'), t('glass.lyricBlurDesc'), cfg.lyricBlur) +
              makeSwitch('lyricShadow', t('glass.lyricShadow'), t('glass.lyricShadowDesc'), cfg.lyricShadow !== false) +
              makeSwitch('lyricAmllTtml', t('stagePanel.amllTtml'), t('stagePanel.amllTtmlDesc'), cfg.lyricAmllTtml) +
              makeSwitch('lyricDuetAlign', t('stagePanel.duetAlign'), t('stagePanel.duetAlignDesc'), cfg.lyricDuetAlign !== false) +
              makeSwitch('lyricBgVocals', t('stagePanel.bgVocals'), t('stagePanel.bgVocalsDesc'), cfg.lyricBgVocals !== false) +
              makeSwitch('lyricRomaji', t('stagePanel.romaji'), t('stagePanel.romajiDesc'), cfg.lyricRomaji) +
              makeSwitch('filmGrain', t('glass.filmGrain'), t('glass.filmGrainDesc'), cfg.filmGrain) +
              makeSwitch('hideLogo', t('glass.hideLogo'), t('glass.hideLogoDesc'), cfg.hideLogo) +
            '</div>' +
          '</div>' +
        '</div>' +

        /* ---------------- TAB 4 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'motion' ? ' is-active' : '') + '" data-pane="motion">' +
          '<div class="md3e-card">' +
            makeCardTitle(t('section.motion-intensity'), 'motion-intensity') +
            makeSegGroup('motionIntensity', [
              { value: 'expressive', label: t('motion.intensityExpressive') },
              { value: 'balanced', label: t('motion.intensityBalanced') },
              { value: 'reduced', label: t('motion.intensityReduced') }
            ], cfg.motionIntensity) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.motion-effects'), 'motion-effects') +
            '<div class="md3e-switch-list">' +
              makeSwitch('enableFlowProgress', t('motion.flowProgress'), t('motion.flowProgressDesc'), cfg.enableFlowProgress) +
              makeSwitch('enableShapeMorph', t('motion.shapeMorph'), t('motion.shapeMorphDesc'), cfg.enableShapeMorph) +
              makeSwitch('enableSlidingPill', t('motion.slidingPill'), t('motion.slidingPillDesc'), cfg.enableSlidingPill) +
              makeSwitch('enableGlare', t('motion.glare'), t('motion.glareDesc'), cfg.enableGlare) +
              makeSwitch('enableRipple', t('motion.ripple'), t('motion.rippleDesc'), cfg.enableRipple) +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            '<div class="md3e-card-title"><span>' + escapeHtml(t('section.config-mgmt')) + '</span></div>' +
            '<div class="md3e-action-row">' +
              '<button type="button" class="md3e-btn" id="md3e-export-btn">' + escapeHtml(t('motion.exportBtn')) + '</button>' +
              '<button type="button" class="md3e-btn" id="md3e-import-btn">' + escapeHtml(t('motion.importBtn')) + '</button>' +
            '</div>' +
            '<div class="md3e-export-path-hint" id="md3e-export-path-hint" style="display:none;margin-top:8px;font-size:11px;line-height:1.45;opacity:0.78;word-break:break-all;user-select:text;"></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    panelEl.innerHTML = html;
    bindPanelEvents();
    syncConditionalSections();
    updatePreviewBox();
    renderGallery();
  }

  async function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    var file = fileList[0];
    if (!file.type || !file.type.startsWith('image/')) {
      showToast(t('toast.selectImageFile'));
      return;
    }
    try {
      var res = await MD3E.BgManager.saveWallpaperFile(file);
      MD3E.Config.set({
        bgMode: 'custom',
        bgCustomId: res.item.id
      });
      if (panelEl) {
        panelEl.querySelectorAll('[data-seg="bgMode"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'custom');
        });
      }
      syncConditionalSections();
      await renderGallery();
      updatePreviewBox();
      showToast(t('toast.appliedLocalBg'));
    } catch (e) {
      console.error('[MD3E] Wallpaper upload error:', e);
      showToast(t('toast.bgLoadFailed'));
    }
  }

  function bindPanelEvents() {
    if (!panelEl) return;

    // Close & Reset
    var closeBtn = panelEl.querySelector('#md3e-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', function () { togglePanel(false); });

    var resetBtn = panelEl.querySelector('#md3e-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        MD3E.Config.reset();
        renderPanelContent();
        showToast(t('toast.resetAll'));
      });
    }

    // Per-section reset buttons
    panelEl.querySelectorAll('[data-reset-section]').forEach(function (secBtn) {
      secBtn.addEventListener('click', function () {
        var secId = secBtn.getAttribute('data-reset-section');
        var entry = SECTION_RESET_MAP[secId];
        if (!entry) return;
        var bodyEl = panelEl.querySelector('.md3e-studio-body');
        var prevScroll = bodyEl ? bodyEl.scrollTop : 0;
        MD3E.Config.resetKeys(entry.keys);
        renderPanelContent();
        var nextBodyEl = panelEl.querySelector('.md3e-studio-body');
        if (nextBodyEl) nextBodyEl.scrollTop = prevScroll;
        showToast(t('toast.resetSection', { name: t(entry.labelKey) }));
      });
    });

    // Tabs
    panelEl.querySelectorAll('[data-tab]').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        activeTab = tabBtn.getAttribute('data-tab');
        panelEl.querySelectorAll('[data-tab]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-tab') === activeTab);
        });
        panelEl.querySelectorAll('[data-pane]').forEach(function (p) {
          p.classList.toggle('is-active', p.getAttribute('data-pane') === activeTab);
        });
        if (activeTab === 'bg') {
          updatePreviewBox();
        }
      });
    });

    // Segmented controls
    panelEl.querySelectorAll('[data-seg]').forEach(function (segBtn) {
      segBtn.addEventListener('click', function () {
        var key = segBtn.getAttribute('data-seg');
        var value = segBtn.getAttribute('data-value');
        var patch = {};
        patch[key] = value;
        if (key === 'playerBgMode') {
          patch.playerCustomBg = true;
          var playerCustomSw = panelEl.querySelector('.md3e-switch[data-cfg="playerCustomBg"]');
          if (playerCustomSw) playerCustomSw.checked = true;
        }
        setConfigFromUi(patch);
        panelEl.querySelectorAll('[data-seg="' + key + '"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === value);
        });
        if (key === 'colorSource') {
          panelEl.querySelectorAll('[data-preset]').forEach(function (c) {
            c.classList.toggle('is-active', value === 'preset' && c.getAttribute('data-preset') === MD3E.Config.get().presetId);
          });
        }
        syncConditionalSections();
        updatePreviewBox();
        renderGallery();
      });
    });

    // Range sliders
    panelEl.querySelectorAll('.md3e-range[data-cfg]').forEach(function (range) {
      range.addEventListener('input', function () {
        var key = range.getAttribute('data-cfg');
        var unit = range.getAttribute('data-unit') || '';
        var num = Number(range.value);
        range.style.setProperty('--md3e-pct', calcSliderPct(num, Number(range.min), Number(range.max)) + '%');
        var valEl = panelEl.querySelector('[data-val-for="' + key + '"]');
        if (valEl) valEl.textContent = num + unit;
        var patch = {};
        patch[key] = num;
        setConfigFromUi(patch);
        updatePreviewBox();
      });
    });

    // Switches
    panelEl.querySelectorAll('.md3e-switch[data-cfg]').forEach(function (sw) {
      sw.addEventListener('change', function () {
        var key = sw.getAttribute('data-cfg');
        var patch = {};
        patch[key] = Boolean(sw.checked);
        setConfigFromUi(patch);
        syncConditionalSections();
        updatePreviewBox();
      });
    });

    // Presets
    panelEl.querySelectorAll('[data-preset]').forEach(function (card) {
      card.addEventListener('click', function () {
        var id = card.getAttribute('data-preset');
        setConfigFromUi({ colorSource: 'preset', presetId: id });
        panelEl.querySelectorAll('[data-preset]').forEach(function (c) {
          c.classList.toggle('is-active', c.getAttribute('data-preset') === id);
        });
        panelEl.querySelectorAll('[data-seg="colorSource"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'preset');
        });
        syncConditionalSections();
      });
    });

    // Custom color picker
    var colorPicker = panelEl.querySelector('#md3e-custom-color');
    var colorHexEl = panelEl.querySelector('#md3e-custom-color-hex');
    if (colorPicker) {
      colorPicker.addEventListener('input', function () {
        setConfigFromUi({ colorSource: 'custom', customSeedHex: colorPicker.value });
        if (colorHexEl) colorHexEl.textContent = colorPicker.value;
        panelEl.querySelectorAll('[data-seg="colorSource"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'custom');
        });
        panelEl.querySelectorAll('[data-preset]').forEach(function (c) {
          c.classList.remove('is-active');
        });
        syncConditionalSections();
      });
    }

    // URL wallpaper
    var urlApply = panelEl.querySelector('#md3e-url-apply');
    var urlInput = panelEl.querySelector('#md3e-url-input');
    if (urlApply && urlInput) {
      urlApply.addEventListener('click', function () {
        var u = urlInput.value.trim();
        if (!u) {
          showToast(t('toast.invalidUrl'));
          return;
        }
        setConfigFromUi({ bgMode: 'url', bgUrl: u });
        panelEl.querySelectorAll('[data-seg="bgMode"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'url');
        });
        syncConditionalSections();
        updatePreviewBox();
        showToast(t('toast.appliedUrl'));
      });
    }

    // Dropzone & file input
    var dz = panelEl.querySelector('#md3e-dropzone');
    if (dz) {
      dz.addEventListener('click', openWallpaperPicker);

      dz.addEventListener('dragover', function (ev) {
        ev.preventDefault();
        dz.classList.add('is-dragover');
      });
      dz.addEventListener('dragleave', function () {
        dz.classList.remove('is-dragover');
      });
      dz.addEventListener('drop', function (ev) {
        ev.preventDefault();
        dz.classList.remove('is-dragover');
        if (ev.dataTransfer && ev.dataTransfer.files) {
          handleFiles(ev.dataTransfer.files);
        }
      });
    }

    // Export / Import JSON
    var exportBtn = panelEl.querySelector('#md3e-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var json = MD3E.Config.exportJson();
        exportConfigFile('md3e-glass-config.json', json);
      });
    }

    var importBtn = panelEl.querySelector('#md3e-import-btn');
    if (importBtn) {
      importBtn.addEventListener('click', function () {
        if (!importInputEl) {
          importInputEl = document.createElement('input');
          importInputEl.type = 'file';
          importInputEl.accept = '.json,application/json';
          importInputEl.style.display = 'none';
          document.body.appendChild(importInputEl);
          importInputEl.addEventListener('change', function () {
            var f = importInputEl.files && importInputEl.files[0];
            if (!f) return;
            var reader = new FileReader();
            reader.onload = function () {
              try {
                MD3E.Config.importJson(String(reader.result || '{}'));
                renderPanelContent();
                showToast(t('toast.imported'));
              } catch (e) {
                showToast(t('toast.importFailed'));
              }
            };
            reader.readAsText(f);
            importInputEl.value = '';
          });
        }
        importInputEl.click();
      });
    }
  }

  function showExportPathHint(savedPath) {
    if (!panelEl || !savedPath) return;
    var hintEl = panelEl.querySelector('#md3e-export-path-hint');
    if (!hintEl) return;
    hintEl.textContent = t('motion.exportPathHint', { path: savedPath });
    hintEl.style.display = 'block';
  }

  async function exportConfigFile(filename, text) {
    // 1. Native Save As dialog (Chromium 86+): lets the user choose exact directory & filename
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        var handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{
            description: 'JSON Config',
            accept: { 'application/json': ['.json'] }
          }]
        });
        var writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        var pickedName = (handle && handle.name) ? handle.name : filename;
        showExportPathHint(pickedName);
        showToast(t('toast.exportedFile', { filename: pickedName }));
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }

    // 2. BetterNCM native filesystem write: guaranteed real file on disk with visible full path
    var bncm = (typeof betterncm !== 'undefined' && betterncm) || window.betterncm;
    if (bncm && bncm.fs && typeof bncm.fs.writeFile === 'function') {
      try {
        var relDir = 'md3e-glass-theme';
        var relPath = relDir + '/' + filename;
        if (typeof bncm.fs.exists === 'function' && typeof bncm.fs.mkdir === 'function') {
          var dirExists = await bncm.fs.exists(relDir);
          if (!dirExists) {
            await bncm.fs.mkdir(relDir);
          }
        }
        await bncm.fs.writeFile(relPath, text);
        var fullPath = relPath;
        if (bncm.app && typeof bncm.app.getDataPath === 'function') {
          try {
            var baseDir = await bncm.app.getDataPath();
            if (baseDir) {
              var cleanBase = String(baseDir).replace(/[\\/]+$/, '');
              fullPath = cleanBase + '\\' + relDir + '\\' + filename;
            }
          } catch (dpErr) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(function () {});
        }
        showExportPathHint(fullPath);
        showToast(t('toast.exportedPath', { path: fullPath }));
        return;
      } catch (fsErr) {}
    }

    // 3. Fallback: mounted anchor download + clipboard copy
    downloadText(filename, text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
  }

  function downloadText(filename, text) {
    var blob = new Blob([text], { type: 'application/json' });
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 2000);
    showExportPathHint(filename);
    showToast(t('toast.exportedFile', { filename: filename }));
  }

  function ensurePanel() {
    if (!panelEl || !document.body.contains(panelEl)) {
      panelEl = document.getElementById('md3e-studio-panel');
      if (!panelEl) {
        panelEl = document.createElement('aside');
        panelEl.id = 'md3e-studio-panel';
        panelEl.className = 'md3e-glare-target';
        document.body.appendChild(panelEl);
      }
      renderPanelContent();
    }
    return panelEl;
  }

  function syncControlsFromConfig() {
    if (!panelEl || !MD3E.Config) return;
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    panelEl.querySelectorAll('.md3e-switch[data-cfg]').forEach(function (sw) {
      var key = sw.getAttribute('data-cfg');
      sw.checked = Boolean(cfg[key]);
    });
    panelEl.querySelectorAll('[data-seg]').forEach(function (btn) {
      var key = btn.getAttribute('data-seg');
      var val = btn.getAttribute('data-value');
      btn.classList.toggle('is-active', String(cfg[key]) === String(val));
    });
    panelEl.querySelectorAll('.md3e-range[data-cfg]').forEach(function (range) {
      var key = range.getAttribute('data-cfg');
      if (document.activeElement === range || cfg[key] == null) return;
      var num = Number(cfg[key]);
      var unit = range.getAttribute('data-unit') || '';
      range.value = String(num);
      range.style.setProperty('--md3e-pct', calcSliderPct(num, Number(range.min), Number(range.max)) + '%');
      var valEl = panelEl.querySelector('[data-val-for="' + key + '"]');
      if (valEl) valEl.textContent = num + unit;
    });
    syncConditionalSections();
  }

  function togglePanel(forceOpen) {
    var panel = ensurePanel();
    var willOpen = typeof forceOpen === 'boolean' ? forceOpen : !panel.classList.contains('is-open');
    panel.classList.toggle('is-open', willOpen);
    if (btnEl) btnEl.classList.toggle('is-active', willOpen);
    if (willOpen) {
      syncControlsFromConfig();
      updatePreviewBox();
      renderGallery();
    }
  }

  function injectHeaderButton() {
    var nav = document.querySelector('#page_pc_main_nav');
    if (!nav) return false;
    var iconBar = nav.querySelector('[class*="IconBar_"]') || nav;
    var divider = iconBar.querySelector('[class*="Divider_"]');
    var winOps = iconBar.querySelector('[class*="WindowOpBarContainer_"]');
    var anchor = (divider && divider.parentElement === iconBar) ? divider : ((winOps && winOps.parentElement === iconBar) ? winOps : null);

    var wrap = document.getElementById('md3e-studio-btn-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'md3e-studio-btn-wrap';
      wrap.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      wrap.addEventListener('dblclick', function (e) { e.stopPropagation(); });

      btnEl = document.createElement('button');
      btnEl.id = 'md3e-studio-btn';
      btnEl.type = 'button';
      btnEl.title = t('studio.navTooltip');
      btnEl.innerHTML = PALETTE_ICON_SVG;
      btnEl.addEventListener('click', function (e) {
        e.stopPropagation();
        togglePanel();
      });
      wrap.appendChild(btnEl);
    } else {
      btnEl = document.getElementById('md3e-studio-btn');
    }

    if (wrap.parentElement !== iconBar || (anchor && wrap.nextElementSibling !== anchor)) {
      iconBar.insertBefore(wrap, anchor);
    }
    if (!navObsAttached && typeof MutationObserver !== 'undefined') {
      navObsAttached = true;
      var navDebounce = null;
      var navObs = new MutationObserver(function (mutations) {
        if (document.getElementById('md3e-studio-btn-wrap')) return;
        for (var i = 0; i < mutations.length; i++) {
          var tNode = mutations[i].target;
          if (!tNode || !tNode.closest || !tNode.closest('#md3e-studio-btn-wrap')) {
            if (navDebounce === null) {
              navDebounce = setTimeout(function () {
                navDebounce = null;
                injectHeaderButton();
              }, 120);
            }
            return;
          }
        }
      });
      navObs.observe(nav, { childList: true, subtree: true });
    }
    return true;
  }

  function renderQuickConfigView(box) {
    if (!box) return;
    var cfg = MD3E.Config.get();
    var locales = (MD3E.I18n && MD3E.I18n.LOCALES) ? MD3E.I18n.LOCALES : [
      { id: 'zh-TW', label: '繁體中文' },
      { id: 'zh-CN', label: '简体中文' },
      { id: 'en', label: 'English' }
    ];
    var langButtons = locales.map(function (loc) {
      var active = cfg.language === loc.id;
      var style = active
        ? 'padding:10px 20px;border-radius:12px;border:1px solid rgb(var(--md3e-primary-rgb));background:rgb(var(--md3e-primary-rgb));color:var(--md3e-on-primary);font-size:15px;font-weight:600;cursor:pointer;line-height:1.3;'
        : 'padding:10px 20px;border-radius:12px;border:1px solid rgba(var(--md3e-specular-rgb),.20);background:rgba(var(--md3e-specular-rgb),.08);color:inherit;font-size:15px;font-weight:600;cursor:pointer;line-height:1.3;';
      return '<button type="button" data-qc-lang="' + loc.id + '" style="' + style + '">' + escapeHtml(loc.label) + '</button>';
    }).join('');

    box.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;margin-bottom:22px;padding-bottom:18px;border-bottom:1px solid rgba(var(--md3e-specular-rgb),.12);">' +
        '<div style="min-width:0;">' +
          '<div style="font-size:22px;font-weight:700;line-height:1.3;">' + escapeHtml(t('qc.title')) + '</div>' +
          '<div style="font-size:14.5px;opacity:.78;margin-top:6px;line-height:1.5;">' + escapeHtml(t('qc.subtitle')) + '</div>' +
        '</div>' +
        '<button type="button" id="md3e-qc-open" style="padding:11px 22px;border-radius:12px;border:none;background:rgb(var(--md3e-primary-rgb));color:var(--md3e-on-primary);font-size:15px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;">' + escapeHtml(t('qc.openBtn')) + '</button>' +
      '</div>' +
      '<div style="padding:18px 20px;border-radius:16px;background:rgba(var(--md3e-specular-rgb),.05);border:1px solid rgba(var(--md3e-specular-rgb),.10);">' +
        '<div style="font-size:16px;font-weight:600;line-height:1.4;">' + escapeHtml(t('qc.langTitle')) + '</div>' +
        '<div style="font-size:14px;opacity:.74;margin-top:4px;margin-bottom:14px;line-height:1.45;">' + escapeHtml(t('qc.langDesc')) + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;">' + langButtons + '</div>' +
      '</div>' +
      '<div style="margin-top:14px;padding:18px 20px;border-radius:16px;background:rgba(var(--md3e-specular-rgb),.05);border:1px solid rgba(var(--md3e-specular-rgb),.10);">' +
        '<div style="font-size:16px;font-weight:600;line-height:1.4;">' + escapeHtml(t('qc.linksTitle')) + '</div>' +
        '<div style="font-size:14px;opacity:.74;margin-top:4px;margin-bottom:14px;line-height:1.45;">' + escapeHtml(t('qc.linksDesc')) + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;">' +
          '<button type="button" id="md3e-qc-repo" style="padding:10px 18px;border-radius:12px;border:1px solid rgba(var(--md3e-specular-rgb),.20);background:rgba(var(--md3e-specular-rgb),.08);color:inherit;font-size:14.5px;font-weight:600;cursor:pointer;line-height:1.3;">' + escapeHtml(t('qc.repoBtn')) + '</button>' +
          '<button type="button" id="md3e-qc-issues" style="padding:10px 18px;border-radius:12px;border:1px solid rgba(var(--md3e-primary-rgb),.45);background:rgba(var(--md3e-primary-rgb),.16);color:inherit;font-size:14.5px;font-weight:600;cursor:pointer;line-height:1.3;">' + escapeHtml(t('qc.issuesBtn')) + '</button>' +
        '</div>' +
      '</div>';

    var openBtn = box.querySelector('#md3e-qc-open');
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        togglePanel(true);
      });
    }
    var repoBtn = box.querySelector('#md3e-qc-repo');
    if (repoBtn) {
      repoBtn.addEventListener('click', function () {
        openExternalUrl(REPO_URL);
      });
    }
    var issuesBtn = box.querySelector('#md3e-qc-issues');
    if (issuesBtn) {
      issuesBtn.addEventListener('click', function () {
        openExternalUrl(ISSUES_URL);
      });
    }
    var langBtns = box.querySelectorAll('[data-qc-lang]');
    for (var i = 0; i < langBtns.length; i++) {
      langBtns[i].addEventListener('click', function () {
        var nextLang = this.getAttribute('data-qc-lang');
        MD3E.Config.set({ language: nextLang });
        renderQuickConfigView(box);
      });
    }
  }

  function createQuickConfigView() {
    var box = document.createElement('div');
    box.className = 'md3e-qc-root';
    box.style.cssText = 'padding:26px 28px;font-family:"Segoe UI Variable Text","Segoe UI","Microsoft JhengHei",sans-serif;color:inherit;max-width:660px;font-size:15px;';
    quickConfigEl = box;
    renderQuickConfigView(box);
    return box;
  }

  function refreshLocale() {
    if (btnEl) {
      btnEl.title = t('studio.navTooltip');
    }
    if (quickConfigEl && quickConfigEl.isConnected !== false) {
      renderQuickConfigView(quickConfigEl);
    }
    if (panelEl) {
      var bodyEl = panelEl.querySelector('.md3e-studio-body');
      var prevScroll = bodyEl ? bodyEl.scrollTop : 0;
      renderPanelContent();
      var nextBodyEl = panelEl.querySelector('.md3e-studio-body');
      if (nextBodyEl) nextBodyEl.scrollTop = prevScroll;
    }
  }

  function start(opts) {
    conflictDetected = Boolean(opts && opts.hasMaterialYouConflict);

    // Lazy Control Center panel construction; inject header trigger cleanly when nav mounts
    if (!injectHeaderButton()) {
      var retry = setInterval(function () {
        if (injectHeaderButton()) clearInterval(retry);
      }, 250);
    }

    if (MD3E.Config && typeof MD3E.Config.subscribe === 'function') {
      MD3E.Config.subscribe(function () {
        if (isSelfConfigWrite) return;
        if (panelEl && panelEl.classList.contains('is-open')) {
          syncControlsFromConfig();
        }
      });
    }

    // Keyboard shortcuts & outside click
    window.addEventListener('keydown', function (ev) {
      if (ev.ctrlKey && ev.shiftKey && (ev.key === 'M' || ev.key === 'm')) {
        ev.preventDefault();
        togglePanel();
      } else if (ev.key === 'Escape' && panelEl && panelEl.classList.contains('is-open')) {
        togglePanel(false);
      }
    });

    document.addEventListener('mousedown', function (ev) {
      if (!panelEl || !panelEl.classList.contains('is-open')) return;
      if (panelEl.contains(ev.target)) return;
      if (btnEl && btnEl.contains(ev.target)) return;
      togglePanel(false);
    });

    // Clipboard image paste while Control Center is open
    window.addEventListener('paste', function (ev) {
      if (!panelEl || !panelEl.classList.contains('is-open')) return;
      var items = ev.clipboardData && ev.clipboardData.items;
      if (!items) return;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var blob = items[i].getAsFile();
          if (blob) handleFiles([blob]);
          break;
        }
      }
    });
  }

  return {
    start: start,
    togglePanel: togglePanel,
    updatePreviewBox: updatePreviewBox,
    showToast: showToast,
    createQuickConfigView: createQuickConfigView,
    refreshLocale: refreshLocale,
    setConflictDetected: function (flag) {
      if (Boolean(flag) !== conflictDetected) {
        conflictDetected = Boolean(flag);
        if (panelEl) renderPanelContent();
      }
    }
  };
})();
