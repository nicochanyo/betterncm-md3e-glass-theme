import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

function stripComments(str) {
  return str
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function checkChromium91Compat() {
  const forbiddenCss = [
    { name: 'color-mix()', re: /color-mix\s*\(/i },
    { name: ':has()', re: /:has\s*\(/i },
    { name: 'oklch()/oklab()', re: /\bokl(?:ch|ab)\s*\(/i },
    { name: '@layer', re: /@layer\b/i },
    { name: '@container', re: /@container\b/i },
    { name: 'linear() easing', re: /cubic-bezier|(?<![a-z-])linear\s*\([^)]*,/i },
    { name: 'dvh/svh/lvh units', re: /\b\d+(?:\.\d+)?(?:dvh|svh|lvh)\b/i },
    { name: 'blur(calc(...))', re: /blur\s*\(\s*calc\s*\(/i },
    { name: 'contain-intrinsic-size: auto', re: /contain-intrinsic-size\s*:\s*auto\b/i }
  ];

  const stylesDir = path.join(SRC, 'styles');
  for (const file of fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'))) {
    const clean = stripComments(fs.readFileSync(path.join(stylesDir, file), 'utf8'));
    for (const rule of forbiddenCss) {
      if (rule.name === 'linear() easing') {
        const linearMatch = clean.match(/(?<![a-z-])linear\s*\(/i);
        assert.equal(linearMatch, null, `${file} uses unsupported CSS ${rule.name}`);
      } else {
        assert.equal(clean.match(rule.re), null, `${file} uses unsupported CSS ${rule.name}`);
      }
    }
    // Check backdrop-filter always paired with -webkit-backdrop-filter
    const lines = clean.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (/(?<![a-z-])backdrop-filter\s*:/.test(lines[i]) && !lines[i].includes('-webkit-backdrop-filter')) {
        const prev = lines[i - 1] || '';
        assert.ok(
          prev.includes('-webkit-backdrop-filter'),
          `${file}:${i + 1} has backdrop-filter without -webkit-backdrop-filter`
        );
      }
    }
  }

  const forbiddenJs = [
    { name: 'Object.hasOwn', re: /\bObject\.hasOwn\b/ },
    { name: 'structuredClone', re: /\bstructuredClone\b/ },
    { name: 'crypto.randomUUID', re: /\brandomUUID\b/ },
    { name: 'Array.prototype.at', re: /\.at\s*\(/ },
    { name: 'findLast', re: /\.findLast(?:Index)?\s*\(/ }
  ];

  const coreDir = path.join(SRC, 'core');
  for (const file of fs.readdirSync(coreDir).filter((f) => f.endsWith('.js'))) {
    const clean = stripComments(fs.readFileSync(path.join(coreDir, file), 'utf8'));
    for (const rule of forbiddenJs) {
      assert.equal(clean.match(rule.re), null, `${file} uses unsupported JS ${rule.name}`);
    }
  }
  console.log('[verify] Chromium 91 CSS/JS compatibility: PASS');
}

function checkBundleSyntaxAndZip() {
  const mainJsPath = path.join(DIST, 'main.js');
  const mainJs = fs.readFileSync(mainJsPath, 'utf8');
  new vm.Script(mainJs, { filename: 'dist/main.js' });
  console.log('[verify] dist/main.js VM syntax check: PASS');

  const pluginPath = path.join(DIST, 'md3e-glass-theme.plugin');
  const buf = fs.readFileSync(pluginPath);
  assert.equal(buf.readUInt32LE(0), 0x04034b50, 'Invalid ZIP signature');

  // Parse all local file headers and inflate each entry to verify archive integrity
  let pos = 0;
  const foundNames = [];
  let manifestObj = null;
  while (pos + 30 <= buf.length && buf.readUInt32LE(pos) === 0x04034b50) {
    const compSize = buf.readUInt32LE(pos + 18);
    const uncompSize = buf.readUInt32LE(pos + 22);
    const nameLen = buf.readUInt16LE(pos + 26);
    const extraLen = buf.readUInt16LE(pos + 28);
    const name = buf.slice(pos + 30, pos + 30 + nameLen).toString('utf8');
    const dataStart = pos + 30 + nameLen + extraLen;
    const compData = buf.slice(dataStart, dataStart + compSize);
    const inflated = zlib.inflateRawSync(compData);
    assert.equal(inflated.length, uncompSize, `Size mismatch for ${name}`);
    if (name === 'manifest.json') {
      const m = JSON.parse(inflated.toString('utf8'));
      manifestObj = m;
      assert.equal(m['ncm3-compatible'], true);
      assert.equal(m.slug, 'md3e-glass-theme');
      assert.equal(m.author, 'nicochanyo');
      assert.equal(m.author_link, 'https://github.com/nicochanyo');
      const semverRe = /^[v^~<>=]*?(\d+)(?:\.([x*]|\d+)(?:\.([x*]|\d+)(?:\.([x*]|\d+))?(?:-([\da-z\-]+(?:\.[\da-z\-]+)*))?(?:\+[\da-z\-]+(?:\.[\da-z\-]+)*)?)?)?$/i;
      assert.ok(semverRe.test(m.version), `manifest.version "${m.version}" must be valid SemVer for BetterNCM-Plugins compare-versions`);
    }
    foundNames.push(name);
    pos = dataStart + compSize;
  }
  assert.ok(manifestObj && manifestObj.preview, 'manifest.json must declare preview file');
  assert.deepEqual(foundNames.sort(), ['main.js', 'manifest.json', manifestObj.preview].sort());
  console.log('[verify] dist/md3e-glass-theme.plugin ZIP integrity: PASS', foundNames);
}

function unitTestColorEngine() {
  const code = fs.readFileSync(path.join(SRC, 'core', 'color-engine.js'), 'utf8');
  const styleNode = { id: 'md3e-token-override', textContent: '' };
  const bodyClasses = new Set();
  const rafQueue = [];
  const sandbox = {
    MD3E: {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    document: {
      head: { contains: () => true, appendChild: () => {} },
      body: {
        classList: {
          toggle: (cls, force) => {
            if (force) bodyClasses.add(cls);
            else bodyClasses.delete(cls);
          },
          contains: (cls) => bodyClasses.has(cls)
        }
      },
      getElementById: () => styleNode,
      createElement: () => styleNode
    }
  };
  vm.runInNewContext(code, sandbox);
  const CE = sandbox.MD3E.ColorEngine;
  assert.ok(CE.PRESETS.length >= 8, 'Expected at least 8 presets');

  for (const scheme of ['expressive', 'vibrant', 'tonal-spot', 'fidelity']) {
    for (const mode of ['dark', 'light']) {
      const pal = CE.generatePalette([155, 124, 255], scheme, mode);
      const crText = CE.contrastRatio(pal.onSurface, pal.surface);
      const crBtn = CE.contrastRatio(pal.onPrimary, pal.primary);
      assert.ok(crText >= 7.0, `Expected high text contrast for ${scheme}/${mode}, got ${crText.toFixed(2)}`);
      assert.ok(crBtn >= 4.5, `Expected WCAG AA button contrast for ${scheme}/${mode}, got ${crBtn.toFixed(2)}`);
    }
  }

  // Verify --colorBlack12 / --colorWhite12, low dark --colorBackground alpha (< 0.5),
  // synchronous single-write applyPalette (zero rAF style-recalc churn), and sync md3e-light class toggle
  const palA = CE.generatePalette([155, 124, 255], 'expressive', 'dark');
  const cfg = { glassOpacity: 52, glassBlur: 10, glassRim: 28, glassTint: 16, motionIntensity: 'expressive' };
  CE.applyPalette(palA, cfg);
  assert.ok(styleNode.textContent.includes('--colorBlack12:'), 'Missing --colorBlack12 override');
  assert.ok(styleNode.textContent.includes('--colorWhite12:'), 'Missing --colorWhite12 override');
  const bgMatch = styleNode.textContent.match(/--colorBackground:\s*rgba\([^,]+,\s*[^,]+,\s*[^,]+,\s*([\d.]+)\)/);
  assert.ok(bgMatch && parseFloat(bgMatch[1]) < 0.5, 'Expected --colorBackground alpha < 0.5 in dark mode');
  assert.equal(bodyClasses.has('md3e-dark'), true, 'Expected md3e-dark active synchronously');

  const palB = CE.generatePalette([56, 189, 248], 'expressive', 'light');
  CE.applyPalette(palB, cfg);
  assert.equal(rafQueue.length, 0, 'Expected zero rAF loop style rewrites in applyPalette');
  assert.ok(styleNode.textContent.includes(`--md3e-primary-rgb: ${palB.primary.join(', ')};`), 'Expected target palette written synchronously');
  assert.equal(bodyClasses.has('md3e-light'), true, 'Expected md3e-light toggled synchronously before scrim update');

  // Verify pink/red seed never injects synthetic green (80..160deg) into auroraColors
  const pinkPal = CE.generatePalette([245, 92, 148], 'expressive', 'dark');
  assert.ok(Array.isArray(pinkPal.auroraColors) && pinkPal.auroraColors.length === 3, 'Expected 3 auroraColors entries');
  for (const aurRgb of pinkPal.auroraColors) {
    const h = CE.rgbToHsl(aurRgb)[0];
    assert.equal(h >= 80 && h <= 160, false, `Pink seed must not generate synthetic green aurora hue (${h.toFixed(1)}deg)`);
  }

  // Verify multi-hue cover palette extraction preserves distinct vibrant accents
  const mockPixels = new Uint8ClampedArray(24 * 24 * 4);
  for (let i = 0; i < 24 * 24; i++) {
    const o = i * 4;
    if (i < 300) {
      mockPixels[o] = 240; mockPixels[o + 1] = 85; mockPixels[o + 2] = 175; mockPixels[o + 3] = 255; // magenta-pink
    } else if (i < 480) {
      mockPixels[o] = 75; mockPixels[o + 1] = 110; mockPixels[o + 2] = 245; mockPixels[o + 3] = 255; // indigo-blue
    } else {
      mockPixels[o] = 250; mockPixels[o + 1] = 170; mockPixels[o + 2] = 75; mockPixels[o + 3] = 255; // warm gold
    }
  }
  const quantCtxMock = {
    clearRect: () => {},
    drawImage: () => {},
    getImageData: () => ({ data: mockPixels })
  };
  const ceSandbox2 = {
    MD3E: {},
    document: {
      createElement: () => ({ width: 24, height: 24, getContext: () => quantCtxMock }),
      head: { contains: () => true, appendChild: () => {} },
      body: { classList: { toggle: () => {}, contains: () => false } },
      getElementById: () => null
    }
  };
  vm.runInNewContext(code, ceSandbox2);
  const CE2 = ceSandbox2.MD3E.ColorEngine;
  const extracted = CE2.extractCoverPaletteFromImage({ naturalWidth: 200, naturalHeight: 200 });
  assert.ok(extracted && Array.isArray(extracted.accents) && extracted.accents.length === 3, 'Expected extractCoverPaletteFromImage to extract 3 multi-hue cover accents');
  const multiPal = CE2.generatePalette(extracted.dominant, 'expressive', 'dark', null, extracted.accents);
  assert.ok(Array.isArray(multiPal.auroraColors) && multiPal.auroraColors.length === 3, 'Expected multi-hue coverAccents to populate auroraColors');
  const aurHues = multiPal.auroraColors.map((c) => CE2.rgbToHsl(c)[0]);
  const dist01 = Math.min(Math.abs(aurHues[0] - aurHues[1]), 360 - Math.abs(aurHues[0] - aurHues[1]));
  const dist02 = Math.min(Math.abs(aurHues[0] - aurHues[2]), 360 - Math.abs(aurHues[0] - aurHues[2]));
  assert.ok(dist01 >= 30 && dist02 >= 30, 'Expected extracted multi-hue auroraColors to preserve distinct hues');
  console.log('[verify] ColorEngine unit tests (palettes + tokens + multi-hue auroraColors + instant CSS transitions): PASS');
}

function checkRegressionGuards() {
  const tokensCss = fs.readFileSync(path.join(SRC, 'styles', '00-tokens.css'), 'utf8');
  const bgCss = fs.readFileSync(path.join(SRC, 'styles', '01-background.css'), 'utf8');
  const shellCss = fs.readFileSync(path.join(SRC, 'styles', '02-glass-shell.css'), 'utf8');
  const playbarCss = fs.readFileSync(path.join(SRC, 'styles', '03-glass-playbar.css'), 'utf8');
  const contentCss = fs.readFileSync(path.join(SRC, 'styles', '04-glass-content.css'), 'utf8');
  const vinylCss = fs.readFileSync(path.join(SRC, 'styles', '05-vinyl-stage.css'), 'utf8');
  const animCss = fs.readFileSync(path.join(SRC, 'styles', '06-animations.css'), 'utf8');
  const studioCss = fs.readFileSync(path.join(SRC, 'styles', '07-studio-ui.css'), 'utf8');
  const buildMjs = fs.readFileSync(path.join(ROOT, 'scripts', 'build.mjs'), 'utf8');
  const i18nJs = fs.readFileSync(path.join(SRC, 'core', 'i18n.js'), 'utf8');
  const bgMgrJs = fs.readFileSync(path.join(SRC, 'core', 'bg-manager.js'), 'utf8');
  const coverJs = fs.readFileSync(path.join(SRC, 'core', 'cover-tracker.js'), 'utf8');
  const colorJs = fs.readFileSync(path.join(SRC, 'core', 'color-engine.js'), 'utf8');
  const configJs = fs.readFileSync(path.join(SRC, 'core', 'config.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(SRC, 'core', 'main.js'), 'utf8');
  const motionJs = fs.readFileSync(path.join(SRC, 'core', 'motion-engine.js'), 'utf8');
  const lyricJs = fs.readFileSync(path.join(SRC, 'core', 'lyric-engine.js'), 'utf8');
  const ctxJs = fs.readFileSync(path.join(SRC, 'core', 'context-menu.js'), 'utf8');
  const studioJs = fs.readFileSync(path.join(SRC, 'core', 'studio-ui.js'), 'utf8');

  assert.equal(bgCss.includes('animation: md3e-aurora-drift-1'), false, '01-background.css must not run infinite 144Hz #md3e-bg-aurora drift animation');
  assert.ok(shellCss.includes('#page_pc_main_nav') && shellCss.includes('background: transparent !important;'), '02-glass-shell.css must keep #page_pc_main_nav transparent');
  assert.ok(/HeaderRow_[\s\S]{0,160}auto\s+24px\s+min-content/i.test(shellCss), '02-glass-shell.css must keep 24px gap between user profile pill and right-side header icons');
  assert.equal(shellCss.includes('margin-bottom: 98px') || shellCss.includes('margin-bottom: 76px'), false, '02-glass-shell.css must keep full-bleed scroll behind floating/docked playbar');
  assert.ok(shellCss.includes('padding-bottom: var(--md3e-bottombar-clearance) !important;'), '02-glass-shell.css must restore bottombar-clearance padding inside scrollCss_');
  assert.equal(/scrollCss_[\s\S]{0,120}(translateZ\s*\(|contain:\s*(?:layout|paint))/i.test(shellCss), false, '02-glass-shell.css must not put translateZ(0) or contain: layout/paint on scrollCss_ (traps fixed StyledStickyOper_)');
  assert.equal(shellCss.includes('body.md3e-glass-theme.md3e-light [class*="RightContainer_"] .ka-content'), false, '02-glass-shell.css must not put an inset veil on .ka-content / KeepAliveWrapper_');
  assert.ok(shellCss.includes('[class*="StyledBackground_"]'), '02-glass-shell.css must hide NCM StyledBackground_ skin layer');
  assert.equal(shellCss.includes('[class*="VinylPageContainer_"] *'), false, '02-glass-shell.css must not use universal [class*="VinylPageContainer_"] * selector');
  assert.ok(configJs.includes('peek: peek'), 'config.js must expose zero-allocation peek() accessor');
  assert.ok(colorJs.includes('--md3e-glass-blur-sm') && colorJs.includes('--md3e-glass-blur-md') && colorJs.includes('--md3e-glass-blur-lg') && colorJs.includes('--md3e-glass-blur-xl'), 'color-engine.js must emit pre-computed plain px blur tokens');
  assert.equal(colorJs.includes('nextElementSibling'), false, 'color-engine.js must not reorder styleEl in <head> via nextElementSibling');
  assert.ok(bgMgrJs.includes("isLight ? '246, 248, 255' : '6, 8, 14'"), 'bg-manager.js must set bright scrim RGB for all scrim styles in light mode');
  assert.ok(bgMgrJs.includes("md3e-bg-vars"), 'bg-manager.js must persist bg/scrim CSS variables in #md3e-bg-vars style tag');
  assert.ok(bgMgrJs.includes('lastVisualFilterKey'), 'bg-manager.js must cache visual filter updates via lastVisualFilterKey');
  assert.equal(bgMgrJs.includes('!curCfg.bgKenBurns && !curCfg.bgParallax'), false, 'bg-manager.js must not skip baking when KenBurns/Parallax is enabled');
  assert.ok(mainJs.includes('scheduleApplyThemeState') && mainJs.includes('lastNativeSkinCallAt'), 'main.js must coalesce theme rebuilds and suppress native skin feedback loop');
  assert.equal(playbarCss.includes('.cmd-button-surface-pri'), false, '03-glass-playbar.css must not target .cmd-button-surface-pri');
  assert.ok(playbarCss.includes('border-radius: 50% !important;'), '03-glass-playbar.css must keep center play button circular');
  assert.equal(/\[class\*="VinylPageContainer_"\]\s+\.page-footer\s*\{[^}]*display:\s*none/i.test(playbarCss), false, '03-glass-playbar.css must not set display: none on .page-footer (breaks Sound Quality popover)');
  assert.ok(playbarCss.includes('--colorBlack1: rgba(255, 255, 255, 0.96) !important;'), '03-glass-playbar.css must remap --colorBlack1 to white in player footer');
  assert.equal(/footer\b[\s\S]{0,400}isolation:\s*isolate/i.test(playbarCss), false, '03-glass-playbar.css must not use isolation: isolate on footer (suppresses child backdrop-filter in Chromium 91)');
  assert.ok(playbarCss.includes('calc(var(--md3e-radius-xl) + 4px)'), '03-glass-playbar.css must inset SpaceContainer_ inside pill corner radius');
  assert.equal(contentCss.includes('[class*="containerCls"]'), false, '04-glass-content.css must not use broad [class*="containerCls"] wildcard');
  assert.equal(contentCss.includes('[class^="CardWrapper_"]'), false, '04-glass-content.css must not use broad [class^="CardWrapper_"] wildcard');
  assert.equal(contentCss.includes('[class*="StyledHeader_"]'), false, '04-glass-content.css must not use broad [class*="StyledHeader_"] wildcard');
  assert.equal(contentCss.includes('overflow: visible !important'), false, '04-glass-content.css must not force overflow: visible !important on cards');
  assert.equal(/\.IncludeSongCardContainer_i1ky83x[^}]*overflow:\s*hidden/i.test(contentCss), false, '04-glass-content.css must not put overflow: hidden on IncludeSongCardContainer_i1ky83x (collapses flex card)');
  assert.equal(/\.tbody\s+\.tr\s*\{[^}]*(margin:\s*3px|contain:\s*layout)/i.test(contentCss), false, '04-glass-content.css must keep .tbody .tr free of margin/contain overrides that perturb virtualized rows');
  assert.ok(contentCss.includes('.containerCls_c1ii1sfs') && contentCss.includes('.containerCls_c1l5x0a1'), '04-glass-content.css must keep 精選 page wrappers transparent');
  assert.ok(contentCss.includes('.EventCardWrapper_e11gtqbl[style*="--e11gtqbl-2: none"]'), '04-glass-content.css must preserve transparent detail-mode EventCardWrapper_e11gtqbl');
  assert.ok(contentCss.includes('.CardWrapper_c9y033y') && contentCss.includes(':not(.frcard)'), '04-glass-content.css must preserve CardWrapper_c9y033y and exclude .frcard from white card override');
  assert.equal(contentCss.includes('inset 3px 0 0'), false, '04-glass-content.css must not add curved left bracket inset shadow to .tr.selected');
  assert.equal(contentCss.includes('isolation: isolate'), false, '04-glass-content.css must not use isolation: isolate (creates Chromium 91 Backdrop Root suppressing blur)');
  assert.equal(contentCss.includes(':not(.tbody *)'), false, '04-glass-content.css must not use ancestor wildcard :not(.tbody *) selectors');
  assert.ok(contentCss.includes('[class*="StyledStickyMask_"]') && contentCss.includes('[class*="StyledStickyOper_"]') && contentCss.includes('[class*="SortHeader_"]') && contentCss.includes('border-radius: 18px !important;'), '04-glass-content.css must hide StyledStickyMask_ and style StyledStickyOper_ + SortHeader_ with floating rounded frosted glass');
  assert.ok(contentCss.includes('[class*="CommentTextAreaWrapper_"]') && contentCss.includes('backdrop-filter: blur(var(--md3e-glass-blur-md))'), '04-glass-content.css must apply direct frosted blur onto [class*="CommentTextAreaWrapper_"]');
  assert.equal(contentCss.includes('[class*="CommentTextAreaWrapper_"]::before'), false, '04-glass-content.css must not use ::before on CommentTextAreaWrapper_');
  assert.ok(contentCss.includes('.cmd-popover-wrapper') && contentCss.includes('blur(var(--md3e-glass-blur-lg))') && contentCss.includes('.CardWrapper_c1ml921j'), '04-glass-content.css must apply direct Chromium-91-safe frosted blur onto .cmd-popover-wrapper');
  assert.equal(contentCss.includes('.cmd-popover-content::before'), false, '04-glass-content.css must not use ::before on .cmd-popover-content');
  assert.ok(contentCss.includes('[class*="SideSheetWrapper_"] .cmd-sidesheet-inner') && contentCss.includes('blur(var(--md3e-glass-blur-sm))') && contentCss.includes('.CurPlayingListTrackWrapper_cnkt7y4') && contentCss.includes('[class*="MessageWrapper_"]') && contentCss.includes('[class*="ModeSwitcherSideContainer_"]'), '04-glass-content.css must apply direct frosted blur onto .cmd-sidesheet-inner and adapt SideSheet drawers');
  assert.ok(contentCss.includes('md3e-vinyl-open') && contentCss.includes('blur(14px) saturate(1.24)') && contentCss.includes('rgba(var(--md3e-primary-rgb), 0.08) !important') && contentCss.includes('#page_pc_playlist') && contentCss.includes('--colorFunction17: transparent !important;') && contentCss.includes('transform: translate3d(0, 0, 0);') && !contentCss.includes('right: 14px;') && !/CurPlayingListTrackWrapper_cnkt7y4[\s\S]{0,160}mask-image/i.test(contentCss) && /CurPlayingListTrackWrapper_cnkt7y4[\s\S]{0,120}contain:\s*layout\s+style/i.test(contentCss), '04-glass-content.css must keep SideSheet steady-composited flush-docked with playbar-matched blur(14px), strip #page_pc_playlist opaque --colorFunction17, avoid costly scroll mask-image, and keep queue layout containment');
  assert.equal(contentCss.includes('.cmd-sidesheet-inner::before'), false, '04-glass-content.css must not use ::before on .cmd-sidesheet-inner');
  assert.ok(contentCss.includes('border-radius: 22px 0 0 22px !important;'), '04-glass-content.css must flush-dock right SideSheet inner with zero right-side border radius');
  assert.equal(/\.cmd-sidesheet-right\s+\.cmd-sidesheet-inner[\s\S]{0,160}right:\s*0\s*!important/i.test(contentCss), false, '04-glass-content.css must not use !important on right: 0 (blocks md3e-sheet-in-right animation)');
  assert.ok(contentCss.includes('overflow-y: overlay !important;') && contentCss.includes('width: calc(100% - 10px) !important;') && contentCss.includes('border-radius: 14px 0 0 14px !important;'), '04-glass-content.css must make hovered queue song rows touch right edge cleanly');
  assert.equal(/SideSheetWrapper_[^\n>]*\.cmd-sidesheet-inner\s*\{[^}]*position:\s*relative/i.test(contentCss), false, '04-glass-content.css must not put position: relative directly on .cmd-sidesheet-inner');
  assert.ok(contentCss.includes('.md3e-ctx-menu') && contentCss.includes('[class*="StyledMenu_"]') && contentCss.includes('[class*="SelectPopoverWrapper_"]'), '04-glass-content.css must apply direct frosted glass to MD3E context menus, StyledMenu_, and SelectPopoverWrapper_');
  assert.equal(contentCss.includes('.md3e-ctx-menu::before'), false, '04-glass-content.css must not use ::before on .md3e-ctx-menu');
  assert.ok(animCss.includes('@keyframes md3e-pop-in') && animCss.includes('@keyframes md3e-modal-in') && animCss.includes('@keyframes md3e-sheet-in-right'), '06-animations.css must define md3e-pop-in, md3e-modal-in, and md3e-sheet-in-right popup animations');
  for (const kf of ['md3e-pop-in', 'md3e-modal-in', 'md3e-playbar-rise', 'md3e-playbar-rise-docked']) {
    const m = animCss.match(new RegExp('@keyframes\\s+' + kf + '\\s*\\{([\\s\\S]*?)\\n\\}'));
    assert.ok(m, `Missing @keyframes ${kf}`);
    assert.equal(/(?:opacity|transform)\s*:/.test(m[1]), false, `06-animations.css ${kf} must not animate opacity or transform (breaks live Chromium 91 backdrop-filter)`);
  }
  for (const kf of ['md3e-sheet-in-right', 'md3e-sheet-out-right']) {
    const m = animCss.match(new RegExp('@keyframes\\s+' + kf + '\\s*\\{([\\s\\S]*?)\\n\\}'));
    assert.ok(m, `Missing @keyframes ${kf}`);
    assert.ok(m[1].includes('translate3d('), `06-animations.css ${kf} must use GPU-composited translate3d()`);
    assert.equal(/(?:opacity|right)\s*:/.test(m[1]), false, `06-animations.css ${kf} must not animate opacity or layout right property`);
  }
  assert.ok(/\.cmd-sidesheet-animation-content_show_right\s*\{[^}]*both\s*!important/i.test(animCss) && !/cmd-sidesheet-animation-content_(?:show|hide)_right[\s\S]{0,140}will-change:\s*transform/i.test(animCss), '06-animations.css SideSheet entrance must use both fill-mode without will-change: transform flash');
  assert.equal(/md3e-has-minibar\.md3e-floating-playbar[\s\S]{0,360}footer[^{]*\{[^}]*bottom:\s*14px\s*!important/i.test(playbarCss), false, '03-glass-playbar.css must not put !important on floating footer bottom: 14px (blocks md3e-playbar-rise animation)');
  assert.ok(playbarCss.includes('md3e-playbar-entering') && playbarCss.includes('md3e-img-pending'), '03-glass-playbar.css must style md3e-playbar-entering entrance and md3e-img-pending fade');
  assert.ok(vinylCss.includes('.lyric .line.current'), '05-vinyl-stage.css must style .lyric .line.current');
  assert.ok(vinylCss.includes('* 1.26'), '05-vinyl-stage.css must enlarge active lyrics (* 1.26)');
  assert.equal(/\.lyric\s+\.line,\s*\n[\s\S]{0,180}filter:\s*blur\(/i.test(vinylCss), false, '05-vinyl-stage.css must keep base offscreen .line unblurred');
  assert.ok(
    vinylCss.includes('md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-6') &&
    vinylCss.includes('md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-5') &&
    vinylCss.includes('.md3e-near-3') &&
    vinylCss.includes('blur(1.5px)') &&
    !vinylCss.includes('blur(6.6px)') &&
    !vinylCss.includes('blur(7.4px)') &&
    vinylCss.includes('scale(0.76)') &&
    vinylCss.includes('.lyric:hover .line:not(.current):not(.selected)'),
    '05-vinyl-stage.css must gate uniform soft blur(1.5px) to open vinyl + .md3e-near-1..6 with uniform scale(0.76) and hover de-blur'
  );
  assert.ok(vinylCss.includes('.is-long-hold') && !/\.md3e-yrc-word\.is-singing\s*\{[^}]*transition:\s*none/i.test(vinylCss), '05-vinyl-stage.css must style .is-long-hold and preserve smooth compositor float transitions on .is-singing');
  assert.ok(vinylCss.includes('[class*="LyricOperatorContainer_"]') && vinylCss.includes('padding-right: 54px !important;'), '05-vinyl-stage.css must float LyricOperatorContainer out of flex flow so hover icons never wrap lines');
  assert.ok(vinylCss.includes('.page-header .right .vertical-line') && vinylCss.includes('DidplayModeEntryStyle'), '05-vinyl-stage.css must add breathing room before vertical-line divider in player header');
  assert.ok(vinylCss.includes('[class*="VinylCoverContainer_"].md3e-am-active > *:not(.md3e-am-cover-stage)') && vinylCss.includes('body:not(.md3e-am-cover-active) .md3e-am-cover-stage'), '05-vinyl-stage.css must cleanly isolate Large Cover Stage to NCM Album Cover mode without blocking other player styles');
  assert.ok(vinylCss.includes('padding-left: 26px !important;') && vinylCss.includes('margin-left: -26px !important;'), '05-vinyl-stage.css must apply 26px horizontal glow buffer to avoid edge clipping');
  assert.ok(vinylCss.includes('overflow: visible !important;'), '05-vinyl-stage.css must keep .display and LyricDisplayInnerContainer_ overflow visible');
  assert.equal(/\.line\.current\s+span\s*\{[^}]*color:\s*#ffffff/i.test(vinylCss), false, '05-vinyl-stage.css must not force solid white color onto .line.current span (breaks YRC sweep)');
  assert.ok(vinylCss.includes('.md3e-yrc-word.is-singing::after') && vinylCss.includes('.md3e-yrc-word.is-sung::after'), '05-vinyl-stage.css must use two-layer ::after glow for YRC words');
  assert.ok(vinylCss.includes('-webkit-mask-position: var(--md3e-mp') && !vinylCss.includes('var(--md3e-wp)'), '05-vinyl-stage.css must use static mask gradient + mask-position: var(--md3e-mp) instead of per-frame gradient recompilation');
  assert.equal(/\.lyric\s+\.line[\s\S]{0,420}transition:[\s\S]{0,120}filter\s+\d+ms/i.test(vinylCss), false, '05-vinyl-stage.css must not transition filter: blur on .lyric .line');
  assert.ok(vinylCss.includes('.lyric.md3e-no-transition') && vinylCss.includes('.md3e-lyric-back-btn'), '05-vinyl-stage.css must style .lyric.md3e-no-transition and .md3e-lyric-back-btn');
  assert.ok(/IncludeSongCardContainer_i1ky83x[^}]*flex-shrink:\s*0\s*!important/i.test(vinylCss), '05-vinyl-stage.css must enforce flex-shrink: 0 !important on IncludeSongCardContainer_i1ky83x');
  assert.equal(vinylCss.includes('drop-shadow('), false, '05-vinyl-stage.css must not use filter: drop-shadow on YRC words');
  assert.equal(/\[class\*="VinylPageLayoutContainer_"\]\s*\{[^}]*height:\s*calc\(100vh/.test(vinylCss), false, '05-vinyl-stage.css must not override VinylPageLayoutContainer_ 100vh height');
  assert.equal(motionJs.includes('.cmd-button-surface-pri'), false, 'motion-engine.js must not match .cmd-button-surface-pri');
  assert.equal(motionJs.includes('md3e-is-scrolling'), false, 'motion-engine.js must not toggle md3e-is-scrolling on scroll');
  assert.ok(motionJs.includes('ev.stopPropagation()'), 'motion-engine.js must stopPropagation on cover art clicks');
  assert.ok(motionJs.includes('tid_playbar_comment_btn') && motionJs.includes('classicModeTab'), 'motion-engine.js must toggle Player View classicModeTab on comment click inside vinyl mode');
  assert.ok(motionJs.includes('tid_btn_pc_minibar_vinyl') && motionJs.includes('tid_vinyl_unfold_btn') && motionJs.includes('mouseup') && motionJs.includes('rect.top'), 'motion-engine.js must intercept mouseup+click and use rect.top + tid_vinyl_unfold_btn for playbar open/collapse toggle');
  assert.ok(motionJs.includes('page:vinylEffect') && motionJs.includes('md3e-am-cover-active') && motionJs.includes('md3e-player-native-bg-yield'), 'motion-engine.js must track page:vinylEffect for Large Cover Card replacement and special-background auto-yield');
  assert.ok(motionJs.includes("type: 'playing/setPlayingPosition'"), 'motion-engine.js must dispatch playing/setPlayingPosition on lyric click');
  assert.ok(motionJs.includes('initPopupToggleGuards') && motionJs.includes('onVinylOpening'), 'motion-engine.js must wire popup toggle-close guards and lyric pre-positioning');
  assert.ok(!motionJs.includes('trackImgCache') && !motionJs.includes('onImgLoadCapture'), 'motion-engine.js must rely on Chromium MemoryCache without global img load interception');
  assert.ok(motionJs.includes('revealPlaybarSmoothly') && motionJs.includes('playbarRevealPending') && motionJs.includes('md3e-playbar-entering') && motionJs.includes('md3e-img-pending'), 'motion-engine.js must reveal minibar smoothly with image pre-check and zero broken-icon flash');
  assert.ok(lyricJs.includes('parseYrc') && lyricJs.includes('__md3eScrollPatched') && lyricJs.includes("'wheel'") && lyricJs.includes("data-text") && lyricJs.includes('md3e-near-3') && lyricJs.includes('md3e-near-4') && lyricJs.includes('md3e-near-5') && lyricJs.includes('md3e-near-6') && lyricJs.includes('ACTIVE_LINE_ANCHOR_RATIO') && lyricJs.includes('onVinylOpening') && lyricJs.includes('snapToActiveLine') && lyricJs.includes('syncActiveLineFromClock') && lyricJs.includes('restoreLyricInstant') && lyricJs.includes('md3e-lyric-back-btn') && lyricJs.includes('scrollBackToPlaying') && lyricJs.includes('activePlayId') && lyricJs.includes('isLiveClockActive') && lyricJs.includes('is-long-hold') && lyricJs.includes('webpackJsonp') && lyricJs.includes('isReduxPlayingCode') && lyricJs.includes('ulStyleObserver') && lyricJs.includes('recenterActiveLineInstant') && lyricJs.includes('getBoundingClientRect') && lyricJs.includes('Math.min(1100') && lyricJs.includes('lastWordTickPerf') && lyricJs.includes('forceWordTick') && lyricJs.includes('lrcOffsetMs') && lyricJs.includes('getLiveLyricUl') && lyricJs.includes('progressGetter') && lyricJs.includes('pollLiveProgressGetter') && lyricJs.includes('activeLineActivatedPerf') && lyricJs.includes('lastReduxStatePerf') && lyricJs.includes('__md3eLastPaddingKey') && lyricJs.includes('__md3eIsGliding'), 'lyric-engine.js must include pause runaway guard, 1100ms extrapolation cap, 60fps word-tick throttle, lrcOffsetMs handling, getLiveLyricUl, progressGetter stream fallback, activeLineActivatedPerf zero-grey guard, ulStyleObserver padding key check, glide protection, getBoundingClientRect centering with ACTIVE_LINE_ANCHOR_RATIO, webpackJsonp Bridge, md3e-near-6, and YRC clock sync');
  assert.equal(/^\s*\.md3e-yrc-word\s*\{[^}]*will-change:\s*transform/im.test(vinylCss), false, '05-vinyl-stage.css must not put will-change: transform on base .md3e-yrc-word');
  assert.equal(/\.lyric\s+\.line\.current\s+\.md3e-yrc-word,\s*\n\.lyric\s+\.line\.selected\s+\.md3e-yrc-word\s*\{[^}]*will-change:\s*transform/im.test(vinylCss), false, '05-vinyl-stage.css must not put will-change: transform on all .line.current .md3e-yrc-word spans (only on .is-singing)');
  assert.ok(/\.lyric\s+\.line\.current\s+\.md3e-yrc-word\.is-singing[^}]*will-change:\s*transform/i.test(vinylCss) && /\.md3e-near-1[^{]*\{[^}]*filter:\s*blur\(1\.5px\)[\s\S]{0,120}scale\(0\.76\)/i.test(vinylCss) && /\.md3e-near-6[^{]*\{[^}]*filter:\s*blur\(1\.5px\)[\s\S]{0,120}scale\(0\.76\)/i.test(vinylCss) && !/\.lyric\s+\.line\s*\{[^}]*transition:[^}]*text-shadow/i.test(vinylCss), '05-vinyl-stage.css must scope will-change: transform to .is-singing only, apply uniform blur(1.5px) + scale(0.76) on .md3e-near-1..6, and remove text-shadow transition on .lyric .line');
  assert.ok(/if\s*\(\s*ps\s*!==\s*lastPageState\s*\)\s*\{[\s\S]{0,1600}detectVinylOpen\(\)[\s\S]{0,220}onVinylOpening\(\)/.test(motionJs), 'motion-engine.js must call detectVinylOpen() before onVinylOpening() in ensureStoreSubscription');
  assert.equal(mainJs.includes('onPlayingStateChange(isPlaying ? 1 : 2)'), false, 'main.js must pass Boolean(isPlaying) instead of ambiguous 1/2 code');
  assert.ok(mainJs.includes('onPlayingStateChange(Boolean(isPlaying))'), 'main.js must pass Boolean(isPlaying) to LyricEngine.onPlayingStateChange');
  assert.ok(ctxJs.includes('winhelper.popupMenu') && ctxJs.includes('appMode') && ctxJs.includes('cb()') && ctxJs.includes('async:action/doAction') && ctxJs.includes('suppressedUntil'), 'context-menu.js must intercept winhelper.popupMenu for appMode 0, resolve cb() immediately, dispatch async:action/doAction, and suppress second-click reopen');
  assert.equal(/function\s+start\s*\([^)]*\)\s*\{[^}]{0,220}ensurePanel\s*\(\)/.test(studioJs), false, 'studio-ui.js start() must defer ensurePanel() lazily instead of building hidden panel on cold start');
  assert.ok(/function\s+updatePreviewBox\s*\([^)]*\)\s*\{[\s\S]{0,120}is-open/.test(studioJs), 'studio-ui.js updatePreviewBox() must early-return when studio drawer is closed');
  assert.equal(/onPlayStateChange[\s\S]{0,200}MotionEngine\.scanDom/.test(mainJs), false, 'main.js onPlayStateChange must not trigger full MotionEngine.scanDom()');
  assert.ok(mainJs.includes('coverPaletteTimer') && mainJs.includes('setExclusiveBodyClass'), 'main.js must debounce cover palette rebuilds and avoid body class churn');
  assert.ok(bgMgrJs.includes('size = 160') && bgMgrJs.includes('playerMeshCache') && bgMgrJs.includes('flushPendingPlayerBg'), 'bg-manager.js must bake compact 160px dithered PNG cached player mesh lazily when vinyl is closed');
  assert.ok(bgMgrJs.includes('shrinkBakeCanvas') && bgMgrJs.includes('wallpaperBakeCanvas.width = 1'), 'bg-manager.js must release wallpaperBakeCanvas buffer back to 1x1 after baking');
  assert.ok(animCss.includes('md3e-page-hidden') && animCss.includes('animation-play-state: paused'), '06-animations.css must pause animations when body has md3e-page-hidden');
  assert.ok(bgCss.includes('md3e-vinyl-settled') && bgCss.includes('not(.md3e-grain-enabled) #md3e-bg-grain'), '01-background.css must cull #md3e-bg-stage when vinyl settles and disable grain when turned off');
  assert.ok(/CoverBackgroundContainer_[\s\S]{0,220}opacity:\s*0\s*!important/i.test(vinylCss) && /CoverBackgroundContainer_[\s\S]{0,220}visibility:\s*hidden\s*!important/i.test(vinylCss) && !/CoverBackgroundContainer_[\s\S]{0,220}display:\s*none\s*!important/i.test(vinylCss) && /\.md3e-lyric-back-btn\s*\{[\s\S]{0,650}visibility:\s*hidden;/i.test(vinylCss), '05-vinyl-stage.css must hide NCM CoverBackgroundContainer_ canvas via opacity:0 + visibility:hidden (preserving layout size) and base .md3e-lyric-back-btn via visibility:hidden');
  assert.ok(motionJs.includes('bindGlareTarget') && motionJs.includes('syncGlareListeners') && !motionJs.includes("window.addEventListener('pointermove'") && !motionJs.includes('MAX_TRACK_IMG_CACHE') && motionJs.includes('md3e-vinyl-settled'), 'motion-engine.js must toggle glare listeners dynamically, track md3e-vinyl-settled, and avoid trackImgCache');
  assert.ok(lyricJs.includes('activeLineAllSung') && lyricJs.includes('onVisibilityChange') && lyricJs.includes('lastScrollBtnCheckPerf'), 'lyric-engine.js must include all-sung O(1) fast path, visibilitychange pause, and throttled scroll button checks');
  assert.ok(
    vinylCss.includes('.md3e-yrc-clip') &&
    vinylCss.includes('.md3e-yrc-fill') &&
    vinylCss.includes('.md3e-waapi-sweep::after') &&
    vinylCss.includes('.md3e-lyric-scrolling') &&
    /\.CommentCardWrapper_ck1ls5x[\s\S]{0,420}content-visibility:\s*auto;\s*contain-intrinsic-size:\s*0 112px;/i.test(vinylCss),
    '05-vinyl-stage.css must include WAAPI .md3e-yrc-clip/.md3e-yrc-fill, md3e-lyric-scrolling blur suspension, and content-visibility: auto on comment cards'
  );
  assert.ok(
    contentCss.includes('contain: layout paint style;') &&
    /\.CommentCardWrapper_ck1ls5x[\s\S]{0,420}content-visibility:\s*auto;\s*contain-intrinsic-size:\s*0 112px;/i.test(contentCss) &&
    contentCss.includes('md3e-perf-boost.md3e-vinyl-open'),
    '04-glass-content.css must include contain: layout paint style, content-visibility: auto, and Vinyl pseudo-frosted SideSheet under perf-boost'
  );
  assert.ok(
    studioCss.includes('#md3e-studio-panel:not(.is-open)') &&
    studioCss.includes('contain: layout paint style;') &&
    studioCss.includes('md3e-perf-boost.md3e-vinyl-open'),
    '07-studio-ui.css must strip backdrop-filter when closed/in Vinyl perf-boost and isolate damage rects via contain: layout paint style'
  );
  assert.ok(
    bgMgrJs.includes('windowUnfocusedHibernated') &&
    bgMgrJs.includes('onWindowFocusChange') &&
    mainJs.includes('onWindowFocusChange'),
    'bg-manager.js and main.js must support delayed unfocused window hibernation'
  );
  assert.ok(
    /md3e-window-unfocused\.md3e-flow-enabled\.md3e-is-playing\s+\.md3e-flow-beam\s*\{\s*animation-play-state:\s*paused\s*!important;/i.test(playbarCss),
    '03-glass-playbar.css must pause .md3e-flow-beam when window is unfocused under perf-boost'
  );
  assert.ok(colorJs.includes('quantCanvas') && colorJs.includes('width = 24'), 'color-engine.js must reuse a single 24x24 quantCanvas for dominant color extraction');
  assert.ok(
    studioCss.includes('body.md3e-light #md3e-studio-panel') &&
    studioCss.includes('body:not(.md3e-light).md3e-vinyl-open #md3e-studio-panel') &&
    studioCss.includes('body.md3e-glass-ultra-fast #md3e-studio-panel'),
    '07-studio-ui.css must style Light, Vinyl Stage ambient, and Ultra-fast modes for Control Center'
  );
  assert.ok(
    studioJs.includes('syncConditionalSections') &&
    studioJs.includes('md3e-bg-custom-panel') &&
    studioJs.includes('md3e-bg-url-panel') &&
    studioJs.includes('--md3e-pct'),
    'studio-ui.js must include conditional bgMode subpanels and slider progress fill'
  );
  for (const banned of ['毛玻璃主題工作台', '深色琉璃', '淺色晨霧', '極致圓潤', '極致流暢', '專輯流光融合', '玻璃島', '⚠️']) {
    assert.equal(studioJs.includes(banned), false, `studio-ui.js must not contain unformalized copy: ${banned}`);
  }
  for (const bannedPreset of ['電光幻紫', '櫻吹霓虹', '賽博冰青', '琥珀鎏金']) {
    assert.equal(colorJs.includes(bannedPreset), false, `color-engine.js must not contain unformalized preset name: ${bannedPreset}`);
  }
  assert.ok(
    configJs.includes('sidebarOpacity') &&
    configJs.includes('sidebarBrightness') &&
    configJs.includes('auroraDynamic') &&
    configJs.includes('auroraBrightness') &&
    configJs.includes('auroraFps') &&
    configJs.includes('resetKeys'),
    'config.js must define sidebarOpacity/sidebarBrightness, auroraDynamic/auroraBrightness/auroraFps, and resetKeys()'
  );
  assert.ok(
    shellCss.includes('--md3e-sidebar-alpha') &&
    shellCss.includes('--md3e-sidebar-lift') &&
    !shellCss.includes('calc(var(--md3e-glass-alpha) + 0.08)') &&
    !shellCss.includes('rgba(255, 255, 255, 0.54)'),
    '02-glass-shell.css must use configurable --md3e-sidebar-alpha and --md3e-sidebar-lift instead of opaque fixed sidebar slab'
  );
  assert.ok(
    configJs.includes('auroraSpeed') &&
    configJs.includes('auroraFps') &&
    configJs.includes('playerBgBrightness') &&
    configJs.includes('playerBgScrim'),
    'config.js must define auroraSpeed, auroraFps, playerBgBrightness, and playerBgScrim'
  );
  assert.ok(
    bgCss.includes('.md3e-aurora-orb') &&
    bgCss.includes('ellipse closest-side') &&
    !/\.md3e-aurora-orb\s*\{[^}]*border-radius\s*:\s*50%/.test(bgCss) &&
    vinylCss.includes('#md3e-player-bg-aurora') &&
    vinylCss.includes('ellipse closest-side') &&
    vinylCss.includes('--md3e-player-bg-brightness') &&
    vinylCss.includes('--md3e-player-scrim-outer') &&
    !bgCss.includes('#md3e-bg-aurora-canvas') &&
    !vinylCss.includes('#md3e-player-bg-canvas') &&
    !vinylCss.includes(':not(.md3e-vinyl-open):not(.vinyl-mode) #md3e-player-bg'),
    '01-background.css and 05-vinyl-stage.css must use unclipped ellipse closest-side DOM aurora orbs, independent player brightness/scrim vars, and keep #md3e-player-bg visible during collapse'
  );
  assert.ok(
    bgMgrJs.includes('syncAuroraAnimationState') &&
    bgMgrJs.includes('auroraFps') &&
    bgMgrJs.includes('auroraSpeed') &&
    bgMgrJs.includes('mainAuroraPhase') &&
    bgMgrJs.includes('playerAuroraPhase') &&
    bgMgrJs.includes('auroraVelocity') &&
    bgMgrJs.includes('--md3e-player-bg-brightness') &&
    bgMgrJs.includes('--md3e-player-scrim-outer') &&
    bgMgrJs.includes('playerBakeTimer') &&
    bgMgrJs.includes('md3e-vinyl-transitioning') &&
    bgMgrJs.includes('md3e-player-bg-aurora') &&
    !bgMgrJs.includes('drawLiquidMeshFrame'),
    'bg-manager.js must maintain independent main/player aurora phases with velocity easing, emit player vars, debounce bake, and run 3-orb DOM aurora'
  );
  assert.ok(
    coverJs.includes('scheduleRgbExtract') &&
    coverJs.includes('paletteOnly: true') &&
    mainJs.includes('paletteOnly') &&
    mainJs.includes('360') &&
    !contentCss.includes('inset 0 0 0 1px rgba(var(--md3e-specular-rgb), 0.05)') &&
    playbarCss.includes('var(--md3e-glass-alpha-high)') &&
    !playbarCss.includes('rgba(var(--md3e-surface-rgb), calc(var(--md3e-glass-alpha) + 0.14))') &&
    playbarCss.includes('box-shadow var(--md3e-vinyl-motion-dur, 320ms) var(--md3e-vinyl-motion-ease, ease)') &&
    tokensCss.includes('--md3e-vinyl-motion-dur: 320ms;') &&
    tokensCss.includes('--md3e-vinyl-motion-ease: ease;') &&
    !vinylCss.includes('md3e-vinyl-transitioning .lyric .line') &&
    !/md3e-vinyl-transitioning\s+\.VinylPageContainer[\s\S]{0,160}contain:\s*layout/i.test(vinylCss) &&
    motionJs.includes('beginVinylTransition') &&
    motionJs.includes('endVinylTransition') &&
    motionJs.includes("preloader.decoding = 'async'") &&
    motionJs.includes('512y512'),
    'cover-tracker.js, main.js, motion-engine.js, and playbar/vinyl CSS must offload track-switch/transition work, use 512px async decode, keep continuous blur on slide, and keep footer::before transitions smooth'
  );
  assert.ok(
    contentCss.includes('body.md3e-glass-theme.md3e-perf-boost') &&
    contentCss.includes('.TagWrapper_tjhc9wr') &&
    !/\.StyledRankCard_[\s\S]{0,400}content-visibility:\s*auto/i.test(contentCss) &&
    !/\.CardWrapper_[\s\S]{0,400}content-visibility:\s*auto/i.test(contentCss) &&
    !contentCss.includes('rgba(16, 18, 28, 0.56)') &&
    /body\.md3e-glass-theme\.md3e-perf-boost\s+\.StyledRankCard_sb4p4u0:hover[\s\S]{0,900}inset 0 1px 0/.test(contentCss) &&
    shellCss.includes('body.md3e-glass-theme.md3e-vinyl-settled') &&
    shellCss.includes('.KeepAliveWrapper_kut5be8') &&
    motionJs.includes('vinylClosingUntil') &&
    motionJs.includes('scheduleVinylSettled(') &&
    motionJs.includes("currentVinylEffectKind === 'special-bg' ? 600 : 1200") &&
    motionJs.includes('onVinylClosing'),
    'CSS and motion-engine.js must keep perimeter glow under perf-boost, cull settled stages smoothly, eagerly clear settled state on close, and debounce vinyl settle/closing'
  );
  assert.ok(
    studioJs.includes('SECTION_RESET_MAP') &&
    studioJs.includes('data-reset-section') &&
    studioJs.includes('bg-player') &&
    studioJs.includes('playerBgBrightness') &&
    studioJs.includes('playerBgScrim') &&
    studioJs.includes('sidebarOpacity') &&
    studioJs.includes('sidebarBrightness') &&
    studioJs.includes('auroraDynamic') &&
    studioJs.includes('auroraBrightness') &&
    studioJs.includes('auroraSpeed') &&
    studioJs.includes('auroraFps'),
    'studio-ui.js must expose per-section reset buttons, independent player background controls, sidebar controls, and aurora speed/brightness/fps controls'
  );
  assert.ok(
    lyricJs.includes('onTrackChange') &&
    lyricJs.includes('computeTextSimilarity') &&
    lyricJs.includes('__md3eYrcLineKey') &&
    lyricJs.includes('buildLiveUsedMap') &&
    lyricJs.includes('trackSwitchPending') &&
    lyricJs.includes('__md3eHydratedSig') &&
    lyricJs.includes('onVinylClosing') &&
    lyricJs.includes('watchForLyricMount') &&
    lyricJs.includes('stalePlayId') &&
    lyricJs.includes('lastSelfHealPerf') &&
    lyricJs.includes('scheduleOperatorRecenter') &&
    lyricJs.includes('__md3eLastScrollHeight') &&
    motionJs.includes('MD3E.LyricEngine.onTrackChange'),
    'lyric-engine.js and motion-engine.js must cache hydrated YRC, reject stalePlayId tail packets, self-heal every 250ms, recenter on lyric operator clicks/scrollHeight changes, and guard track-switch sync'
  );
  assert.ok(
    /\.CommentCardWrapper_ck1ls5x[\s\S]{0,300}background:\s*transparent\s*!important/i.test(contentCss) &&
    /\.CommentCardWrapper_ck1ls5x[\s\S]{0,350}box-shadow:\s*none\s*!important/i.test(contentCss) &&
    !/body\.md3e-glass-theme\.md3e-perf-boost[\s\S]{0,600}\.CommentCardWrapper_ck1ls5x[\s\S]{0,300}box-shadow:\s*\n?\s*0\s+5px/i.test(contentCss) &&
    /\[class\*="CommentAreaContainer_"\]\s+\.comment-count[\s\S]{0,500}display:\s*block\s*!important/i.test(contentCss) &&
    /\[class\*="ButtonWrapper_"\]\s+\.comment-count[\s\S]{0,420}display:\s*inline\s*!important/i.test(contentCss) &&
    /md3e-perf-boost:not\(\.md3e-glass-ultra-fast\)\s+(?:div)?\[class\*="CommentTextAreaWrapper_"\]/.test(contentCss) &&
    /\.VinylPageContainer_v1ep2mqc\s+\.CommentCardWrapper_ck1ls5x[\s\S]{0,300}background:\s*transparent\s*!important/i.test(vinylCss) &&
    /\.VinylPageContainer_v1ep2mqc\s+\.CommentCardWrapper_ck1ls5x[\s\S]{0,350}box-shadow:\s*none\s*!important/i.test(vinylCss) &&
    /\[class\*="CommentAreaContainer_"\]\s+\.comment-count[\s\S]{0,260}display:\s*block\s*!important/i.test(vinylCss) &&
    /\[class\*="CommentAreaContainer_"\]\s+\.comment-count[\s\S]{0,300}margin-bottom:\s*16px\s*!important/i.test(vinylCss) &&
    coverJs.includes('CommentAreaContainer_'),
    '04-glass-content.css, 05-vinyl-stage.css, and cover-tracker.js must keep comment items transparent without box-shadow, space .comment-count headings cleanly while protecting ButtonWrapper badges, and ignore comment mutations in cover-tracker'
  );
  assert.ok(
    /\[class\*="ScrollableTabContainer_"\]\s*\{[^}]*padding-right:\s*26px\s*!important/i.test(vinylCss) &&
    /md3e-perf-boost:not\(\.md3e-glass-ultra-fast\)\s+(?:div)?\[class\*="SortHeader_"\]/i.test(contentCss) &&
    !/scrollCss_[\s\S]{0,120}contain:\s*layout/i.test(shellCss) &&
    lyricJs.includes('baseLyricOffsetMs') &&
    lyricJs.includes('activeUserOffsetMs') &&
    lyricJs.includes('normalizeOffsetToMs'),
    'Must add right scrollbar clearance to ScrollableTabContainer_, avoid trapping fixed StyledStickyOper_ inside scrollCss_, and track user lyric offset deltas cleanly'
  );
  assert.ok(
    !/\.CardWrapper_c1uukv92\.cmd-card\s+img\b/i.test(contentCss) &&
    !/\.CardWrapper_c1uukv92\.cmd-card:hover\s+img\b/i.test(contentCss) &&
    /\.CardWrapper_c1uukv92\.cmd-card\.playlist-card\s+\.cover-wrapper[\s\S]{0,280}overflow:\s*hidden\s*!important/i.test(contentCss) &&
    /\.CardWrapper_c1uukv92\.cmd-card\.playlist-card\.frcard\s+\.cover-wrapper\s+img[\s\S]{0,80}border-radius:\s*0\s*!important/i.test(contentCss) &&
    /@property\s+--colorSecondary1_1[\s\S]{0,100}syntax:\s*'<color>'/i.test(tokensCss) &&
    /@property\s+--colorSecondary1_2[\s\S]{0,100}syntax:\s*'<color>'/i.test(tokensCss) &&
    /\.ButtonWrapper_b9k7ons\.cmd-button-surface-pri\s*\{[\s\S]{0,360}--colorSecondary1_1\s+480ms[\s\S]{0,120}--colorSecondary1_2\s+480ms/i.test(contentCss) &&
    !/\.ButtonWrapper_b9k7ons\.cmd-button-surface-pri[\s\S]{0,280}background-color:\s*var\(--colorPrimary1\)/i.test(contentCss) &&
    /md3e-is-playing\.md3e-vinyl-open:not\(\.md3e-page-hidden\)\s+footer\s+\.miniVinylWrapper[\s\S]{0,700}animation-play-state:\s*running\s*!important/i.test(playbarCss) &&
    playbarCss.includes('box-shadow 480ms var(--md3e-ease-effects)') &&
    /#md3e-bg-stage\s*\{[\s\S]{0,180}transform:\s*translate3d\(0,\s*0,\s*0\)/i.test(bgCss) &&
    /\.md3e-bg-layer\.is-baked\s*\{[\s\S]{0,160}transform:\s*translate3d\(0,\s*0,\s*0\)/i.test(bgCss) &&
    bgMgrJs.includes('prevLayerClearTimer'),
    'Must keep playlist-card/frcard hover masks aligned, interpolate --colorSecondary1_1/--colorSecondary1_2 via @property without overriding icon button backgrounds, keep playbar CD spinning in vinyl mode, GPU-promote baked wallpapers, and release inactive wallpaper layers'
  );
  assert.ok(
    buildMjs.includes("'i18n.js'") &&
    configJs.includes("language: 'zh-TW'") &&
    studioJs.includes('data-qc-lang') &&
    studioJs.includes('md3e-qc-open') &&
    studioJs.includes('22px') &&
    studioJs.includes('15px') &&
    !studioJs.includes('md3e-qc-upload') &&
    !studioJs.includes('md3e-qc-blur') &&
    !studioJs.includes('md3e-qc-scrim') &&
    i18nJs.includes("'zh-TW'") &&
    i18nJs.includes("'zh-CN'") &&
    i18nJs.includes("'en'"),
    'Must include i18n.js in build order, support zh-TW/zh-CN/en language config, and render simplified enlarged BetterNCM settings with ONLY Open Control Center and Language Switcher'
  );
  assert.ok(
    configJs.includes('sidebarCustomOpacity') &&
    configJs.includes('lyricBlur') &&
    mainJs.includes('md3e-bg-image') &&
    mainJs.includes('md3e-sidebar-glass') &&
    mainJs.includes('md3e-lyric-blur-off') &&
    shellCss.includes('body.md3e-glass-theme.md3e-bg-image.md3e-sidebar-glass:not(.md3e-glass-ultra-fast)') &&
    vinylCss.includes('md3e-lyric-blur-off') &&
    !vinylCss.includes('.md3e-lyric-veil') &&
    !vinylCss.includes('.md3e-lyric-spinner') &&
    vinylCss.includes(':not(.md3e-lyric-positioned)') &&
    !vinylCss.includes('padding-top: 34vh') &&
    !vinylCss.includes('padding-bottom: 58vh') &&
    vinylCss.includes('-webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 10%, #000 86%, transparent 100%) !important') &&
    bgCss.includes('background-size: 100% 100% !important') &&
    vinylCss.includes('background-size: 100% 100% !important') &&
    vinylCss.includes('text-shadow: 0 0 3.8px rgba(255, 255, 255, 0.94) !important') &&
    playbarCss.includes('steps(36, end)') &&
    lyricJs.includes('prepareForVinylOpen') &&
    lyricJs.includes('md3e-lyric-positioned') &&
    lyricJs.includes('setUlScrollTop') &&
    lyricJs.includes('anchorBefore') &&
    motionJs.includes('prepareForVinylOpen()') &&
    studioJs.includes('sidebarCustomOpacity') &&
    studioJs.includes('lyricBlur'),
    'Must support custom-background frosted glass sidebar, toggleable lyricBlur, constant lyric mask, non-tiling static aurora, glyph-atlas blur, stepped flow sweep, and zero-flash pre-slide positioning'
  );
  assert.ok(
    /\[class\*="GridCarouselWrapper_"\]\s+\.content[\s\S]{0,220}padding-top:\s*4px\s*!important[\s\S]{0,160}margin-top:\s*0\s*!important/i.test(contentCss) &&
    !contentCss.includes('margin-top: -8px') &&
    /\[class\*="TextAreaWrapper_"\]\.cmd-input-textarea-wrapper:focus-within[\s\S]{0,320}inset\s+0\s+0\s+0\s+1\.5px/i.test(contentCss) &&
    /body\.md3e-glass-theme\.md3e-perf-boost\.md3e-light[\s\S]*\.cmd-modal\s+\[class\*="SortHeader_"\]/i.test(contentCss) &&
    /\.cmd-modal-content\s+\[class\*="SortHeader_"\][\s\S]{0,900}background:\s*transparent\s*!important/i.test(contentCss),
    '04-glass-content.css must add carousel top headroom, use inset focus rings on modal textareas, and strip SortHeader_ background inside modals after md3e-perf-boost'
  );
  assert.ok(
    bgMgrJs.includes('bakeSidebarFrostToCanvas') &&
    bgMgrJs.includes('md3e-sidebar-baked') &&
    bgMgrJs.includes('--md3e-aurora-filter') &&
    bgMgrJs.includes('--md3e-player-bg-filter') &&
    bgMgrJs.includes('auroraTimerId') &&
    bgMgrJs.includes('lastUserScrollPerf') &&
    bgMgrJs.includes('is-gpu-scaled') &&
    bgMgrJs.includes('bakeOrbTexture') &&
    bgCss.includes('var(--md3e-aurora-filter') &&
    bgCss.includes('.md3e-aurora-orb.is-gpu-scaled') &&
    vinylCss.includes('var(--md3e-player-bg-filter') &&
    vinylCss.includes('#md3e-player-bg-aurora .md3e-aurora-orb.is-gpu-scaled') &&
    shellCss.includes('md3e-sidebar-baked') &&
    shellCss.includes('--md3e-sidebar-frost-img') &&
    /md3e-perf-boost\.md3e-has-minibar\.md3e-vinyl-open:not\(\.md3e-glass-deep-frost\)[\s\S]{0,500}backdrop-filter:\s*none/i.test(playbarCss) &&
    /md3e-perf-boost:not\(\.md3e-glass-deep-frost\):not\(\.md3e-glass-ultra-fast\)\s+\.md3e-studio-header[\s\S]{0,160}backdrop-filter:\s*none/i.test(studioCss) &&
    lyricJs.includes('wordTimerId') &&
    lyricJs.includes('lastWrittenScrollTop'),
    'iGPU zero-compromise optimization guards must remain active (pre-baked sidebar frost, GPU-scaled dithered aurora, zero no-op filter RenderSurfaces, non-redundant vinyl playbar blur, and adaptive lyric loop)'
  );
  assert.ok(
    /body\.md3e-glass-theme\.md3e-perf-boost\.md3e-vinyl-glass:not\(\.md3e-glass-deep-frost\):not\(\.md3e-motion-reduced\):not\(\.rnp-lyric-page-open\)\s+\.lyric\s+\.line\.current\s+\.md3e-yrc-word\.is-sung::after[^{]*\{[^}]*content:\s*none\s*!important[^}]*display:\s*none\s*!important/i.test(vinylCss) &&
    vinylCss.includes('0 0 12px rgba(255, 255, 255, 0.42)') &&
    vinylCss.includes('.lyric.md3e-clock-driven .line.current:not(.md3e-active)') &&
    vinylCss.includes('.line.md3e-active') &&
    /md3e-perf-boost\.md3e-vinyl-glass[\s\S]{0,1600}will-change:\s*auto\s*!important/i.test(vinylCss) &&
    !playbarCss.includes('steps(180, end)') &&
    playbarCss.includes('contain: layout paint style;') &&
    /md3e-perf-boost\.md3e-is-playing\s+(?:footer:not\(\.page-footer\)\s+)?#page_pc_mini_bar\s+img[\s\S]{0,120}box-shadow:\s*none\s*!important/i.test(playbarCss) &&
    !/md3e-perf-boost:not\(\.md3e-glass-ultra-fast\)[\s\S]{0,200}\[class\*="StyledStickyOper_"\]/i.test(contentCss) &&
    /\[class\*="StyledStickyOper_"\][\s\S]{0,260}contain:\s*layout\s+paint\s+style;/i.test(contentCss) &&
    bgMgrJs.includes('drawDownsampledBlur') &&
    bgMgrJs.includes('scheduleReleaseSourceImg') &&
    bgMgrJs.includes('applyTriangularDither') &&
    bgMgrJs.includes('preDecodeImageUrl') &&
    bgMgrJs.includes('playerPrevHideTimer') &&
    bgMgrJs.includes('bakeFloatGaussianMesh') &&
    /function\s+bakeFloatGaussianMesh[\s\S]{0,4200}playerMeshCanvas\.width\s*=\s*sizeW;/i.test(bgMgrJs) &&
    /function\s+bakeFloatGaussianMesh[\s\S]{0,7200}'image\/png'/i.test(bgMgrJs) &&
    bgMgrJs.includes('playerStableIdx') &&
    bgMgrJs.includes('playerIncomingIdx') &&
    bgMgrJs.includes('playerQueuedUrl') &&
    bgMgrJs.includes('ensureDitherTileUrl') &&
    bgMgrJs.includes('commitMainLayerSwap') &&
    bgMgrJs.includes('is-orb-swapping') &&
    !/fallbackFetchAndBake[\s\S]{0,900}swapPlayerBgLayer\(\s*''\s*\)/.test(bgMgrJs) &&
    bgMgrJs.includes("mode: 'player-mesh'") &&
    bgMgrJs.includes('ign(x + 17, y + 31)') &&
    bgMgrJs.includes('Math.min(baseFps, 8)') &&
    bgCss.includes('#md3e-bg-dither') &&
    bgCss.includes('#md3e-bg-aurora.is-orb-swapping') &&
    vinylCss.includes('#md3e-player-bg .md3e-bg-dither') &&
    vinylCss.includes('#md3e-player-bg.is-cover-mesh') &&
    vinylCss.includes('[data-md3e-active="1"]') &&
    vinylCss.includes('[data-md3e-near="1"]') &&
    vinylCss.includes('transform: scale(0.76) !important;') &&
    vinylCss.includes('transform: translateY(-3.6px);') &&
    vinylCss.includes('contain: style;') &&
    /\.md3e-lyric-back-btn\.is-visible[\s\S]{0,200}backdrop-filter:/i.test(vinylCss) &&
    !/CoverBackgroundContainer_[\s\S]{0,60}\bimg\s*[,{]/.test(vinylCss) &&
    vinylCss.includes('img[class*="bg"]') &&
    bgCss.includes('width: 160px;') &&
    vinylCss.includes('width: 160px;') &&
    vinylCss.includes('#md3e-player-bg-aurora.is-orb-swapping') &&
    vinylCss.includes('background-size: 128px 128px;') &&
    bgCss.includes('background-size: 128px 128px;') &&
    shellCss.includes('md3e-demo-sidebar') &&
    playbarCss.includes('md3e-window-unfocused') &&
    /\.cmd-popover-wrapper:not\(\.cmd-popover-wrapper-show\)[\s\S]{0,120}-webkit-backdrop-filter:\s*none/i.test(contentCss) &&
    mainJs.includes('md3e-window-unfocused') &&
    motionJs.includes('scheduleSidebarPillUpdate') &&
    contentCss.includes('contain: layout style;') &&
    lyricJs.includes('setLineActiveMark') &&
    lyricJs.includes('data-md3e-near') &&
    lyricJs.includes('lastMpStr') &&
    lyricJs.includes('__md3eLastScrolledLineEl') &&
    lyricJs.includes('observedLyricUl.isConnected !== false'),
    'CPU/RAM/Float32 384x240 Gaussian mesh blur, visible album cover, TPDF IGN dither, zero-flash single-transition background, React-safe data-md3e-active/near, collapsed lyric GPU layers, and window focus throttling must remain active'
  );
  assert.ok(
    bgMgrJs.includes('createDualKawaseEngine') &&
    bgMgrJs.includes("getContext('webgl2'") &&
    bgMgrJs.includes('#version 300 es') &&
    bgMgrJs.includes('gl_VertexID') &&
    bgMgrJs.includes('oklabToSrgb') &&
    bgMgrJs.includes('srgbToOklab') &&
    bgMgrJs.includes('premultipliedAlpha: false') &&
    bgMgrJs.includes("powerPreference: 'low-power'") &&
    bgMgrJs.includes('preserveDrawingBuffer: false') &&
    bgMgrJs.includes('[128, 64, 32]') &&
    bgMgrJs.includes('OUT_W = 640') &&
    bgMgrJs.includes('OUT_H = 360') &&
    bgMgrJs.includes('gl_FragCoord.xy') &&
    bgMgrJs.includes('onPlayStateChange') &&
    mainJs.includes('MD3E.BgManager.onPlayStateChange') &&
    bgMgrJs.includes('md3e-player-fluid') &&
    bgMgrJs.includes('md3e-bg-fluid') &&
    bgMgrJs.includes('webglcontextlost') &&
    bgCss.includes('.md3e-fluid-canvas') &&
    bgCss.includes('#md3e-bg-aurora.is-webgl-fluid') &&
    !bgCss.includes('#md3e-bg-aurora-canvas') &&
    vinylCss.includes('#md3e-player-fluid') &&
    vinylCss.includes('#md3e-player-bg.is-webgl-fluid') &&
    !vinylCss.includes('#md3e-player-bg-canvas'),
    'WebGL 2 #version 300 es Oklab MD3E Aurora + 4-stage Dual Kawase (128->64->32->64->128->640x360 IGN) must be wired with low-power context, pause freeze, and CSS canvas switches without legacy banned IDs'
  );
  assert.ok(
    configJs.includes('persistTimer') &&
    configJs.includes('flushPersist') &&
    configJs.includes('beforeunload') &&
    mainJs.includes('KEY_GROUP_AURORA') &&
    mainJs.includes('KEY_GROUP_MOTION') &&
    mainJs.includes('lastAppliedPalette') &&
    motionJs.includes("removeEventListener('mousemove'") &&
    motionJs.includes('__md3ePosChecked') &&
    lyricJs.includes('prepareLineWaapiSpans') &&
    lyricJs.includes('activeFirstUnsungIdx') &&
    lyricJs.includes('disconnectRootLyricMountObserver') &&
    lyricJs.includes('isColdInit') &&
    bgMgrJs.includes('gl.deleteShader(vs)') &&
    bgMgrJs.includes('lastCssVarsKey') &&
    !bgMgrJs.includes("stageEl.style.setProperty('--md3e-bg-blur'") &&
    bgCss.includes('#md3e-bg-aurora.is-webgl-fluid ~ #md3e-bg-dither'),
    'Debounced config save, granular changedKeys dispatch, dynamic playbar mousemove teardown, cached ripple pos, line-scoped YRC spans, dynamic root observer, cold-start pause zero-twitch, shader delete, and lazy dither guards must remain active'
  );
  assert.ok(
    configJs.includes('auroraContrast') &&
    configJs.includes('playerBgContrast') &&
    i18nJs.includes('bg.auroraContrast') &&
    i18nJs.includes('bg.playerBgContrast') &&
    studioJs.includes('auroraContrast') &&
    studioJs.includes('playerBgContrast') &&
    mainJs.includes('auroraContrast') &&
    mainJs.includes('playerBgContrast') &&
    colorJs.includes('extractCoverPaletteFromImage') &&
    colorJs.includes('auroraColors') &&
    coverJs.includes('coverAccents') &&
    bgMgrJs.includes('FS_COVER_MESH') &&
    bgMgrJs.includes('setCoverImage') &&
    vinylCss.includes('data-md3e-has-yrc') &&
    vinylCss.includes('data-md3e-positioned') &&
    lyricJs.includes('data-md3e-positioned') &&
    lyricJs.includes('ensureUlVerticalPadding') &&
    lyricJs.includes('isTrackSwitchFirstSnap') &&
    lyricJs.includes('isMd3eOwnedNode') &&
    lyricJs.includes('inStaleWindow') &&
    lyricJs.includes('isNewActiveLine') &&
    lyricJs.includes('waapiDrift') &&
    vinylCss.includes('.lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active="1"]):not(.md3e-duet-overlap):not([data-md3e-overlap="1"]) .md3e-yrc-word') &&
    vinylCss.includes('.lyric .line.md3e-active .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip') &&
    vinylCss.includes('.lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active="1"]):not(.md3e-duet-overlap):not([data-md3e-overlap="1"]) .md3e-yrc-word > .md3e-yrc-clip') &&
    bgMgrJs.includes('isCrossfadeActive') &&
    bgMgrJs.includes('stepSec / 0.80'),
    'Must include auroraContrast/playerBgContrast settings, multi-hue coverAccents/auroraColors, WebGL2 FS_COVER_MESH with 0.80s 60fps crossfade, data-md3e-has-yrc/stale-window stall/flicker guards, and end-of-line zero-twitch WAAPI/scroll guards'
  );
  assert.ok(
    bgMgrJs.includes('isScrollingNow && !isCrossfadeActive') &&
    bgMgrJs.includes("document.body.classList.add('md3e-scrolling')") &&
    shellCss.includes('will-change: scroll-position;') &&
    playbarCss.includes('box-shadow: inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.14), 0 8px 18px -6px rgba(0, 0, 0, 0.34);') &&
    contentCss.includes('body.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .tbody .tr') &&
    contentCss.includes('div[class*="StyledStickyOper_"]') &&
    contentCss.includes('background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.56)) !important;') &&
    animCss.includes('.MenuContainer_mofvt3d') &&
    studioCss.includes('#md3e-toast:not(.is-visible)') &&
    studioJs.includes('betterncm.ncm.openUrl') &&
    studioJs.includes('md3e-qc-repo') &&
    studioJs.includes('md3e-qc-issues') &&
    shellCss.includes('@media (max-width: 1180px)') &&
    shellCss.includes('@media (max-width: 1060px)') &&
    /SearchWrapper_[\s\S]{0,180}max-width:\s*100%\s*!important;[\s\S]{0,80}min-width:\s*0\s*!important;/i.test(shellCss) &&
    !(/\[class\^="Bar_"\]:not\(\[class\*="IconBar_"\]\):not\(\[class\*="SearchWrapper_"\]\)\s*\{[^}]*(?:max-width|box-sizing:\s*border-box)/i.test(shellCss)) &&
    shellCss.includes('auto 20px min-content !important;') &&
    motionJs.includes('.md3e-am-cover-stage') &&
    !motionJs.includes('renderStageOptionsBanner') &&
    !contentCss.includes('.md3e-stage-opt-row') &&
    configJs.includes('playerCustomBg') &&
    studioJs.includes('playerCustomBg') &&
    !studioJs.includes('bgAudioReactive') &&
    !studioJs.includes('appleMusicPlayer') &&
    studioJs.includes('lyricAmllTtml') &&
    studioJs.includes('lyricDuetAlign') &&
    studioJs.includes('lyricBgVocals') &&
    studioJs.includes('lyricRomaji') &&
    bgMgrJs.includes('isPlayerCustomBgAllowed') &&
    vinylCss.includes('md3e-player-native-bg-yield') &&
    vinylCss.includes('md3e-player-bg-native') &&
    /body\.md3e-glass-theme\.md3e-vinyl-glass:not\(\.rnp-lyric-page-open\):not\(\.apb-active\)\s+#page_pc_songplay,[\s\S]{0,600}z-index:\s*990\s*!important;/.test(vinylCss) &&
    /\.page-header\s*\{[^}]*z-index:\s*50\s*!important;/i.test(vinylCss) &&
    !/\.page-header\s*\{[^}]*position:\s*relative/i.test(vinylCss) &&
    !bgMgrJs.includes("document.documentElement.style.setProperty('--md3e-audio-pulse'") &&
    bgCss.includes('not(.md3e-vinyl-transitioning)') &&
    shellCss.includes('not(.md3e-vinyl-transitioning)') &&
    !vinylCss.includes('#md3e-player-bg.is-theme-transparent') &&
    vinylCss.includes('.line.md3e-duet-overlap .md3e-yrc-word') &&
    motionJs.includes('var lastResourceId = null;') &&
    motionJs.includes("var lastTrackId = '';") &&
    !/function ensureStoreSubscription[\s\S]{0,400}var (lastResourceId|lastTrackId)\b/.test(motionJs) &&
    !motionJs.includes("pageState: 'closing'") &&
    motionJs.includes('findVinylCloseButton') &&
    motionJs.includes('findPlaybarCoverTrigger') &&
    !motionJs.includes('installWebglPreserveBufferHook') &&
    !motionJs.includes('preserveDrawingBuffer = true') &&
    !motionJs.includes('getImageData') &&
    !motionJs.includes('captureNativeStageCanvas') &&
    !motionJs.includes('isLiveNativeStageReady') &&
    !vinylCss.includes('.md3e-stage-freeze') &&
    !vinylCss.includes('.md3e-has-stage-freeze') &&
    !vinylCss.includes('md3e-stage-keepalive-parked [class*="VinylPageContainer_"] *') &&
    motionJs.includes('if (!isNativePlayerBgShowing()) return false;') &&
    motionJs.includes('if (!ve && !vinylRoot)') &&
    motionJs.includes('STAGE_CFG_KEYS') &&
    motionJs.includes('collapseKeepAliveStage') &&
    motionJs.includes('expandKeepAliveStage') &&
    motionJs.includes('vinyl.animate(') &&
    motionJs.includes('md3e-stage-keepalive-parked') &&
    motionJs.includes('readNativeVinylMotion') &&
    motionJs.includes('captureNativeVinylMotion') &&
    motionJs.includes('applyVinylMotionCssVars') &&
    motionJs.includes('keepAliveExpandRaf') &&
    !motionJs.includes('restoreNcmVinylShellClassesFromKeepAlive(false)') &&
    !/md3e-stage-keepalive-parked\s*\[class\*="VinylPageContainer_"\]\s*,[\s\S]{0,160}content-visibility:\s*hidden/i.test(vinylCss) &&
    vinylCss.includes('.md3e-stage-keepalive-hidden') &&
    vinylCss.includes('.md3e-stage-keepalive-parked') &&
    vinylCss.includes('.md3e-stage-keepalive-animating') &&
    lyricJs.includes('md3e-stage-keepalive-hidden') &&
    bgMgrJs.includes('md3e-stage-keepalive-hidden') &&
    configJs.includes('nativeMenuTint: false') &&
    mainJs.includes("localStorage.getItem('currentTheme')") &&
    !/onNativeStyleChange[\s\S]{0,220}\bremaining\b/.test(mainJs) &&
    coverJs.includes('--md3e-') &&
    bgMgrJs.includes('WEBGL_lose_context') &&
    bgMgrJs.includes('playerFluidEngine.destroy()') &&
    bgMgrJs.includes('if (!isPlayerCustomBgAllowed(cfg)) return null;') &&
    playbarCss.includes('md3e-player-native-bg-yield.md3e-vinyl-open') &&
    playbarCss.includes('footer .md3e-flow-beam') &&
    vinylCss.includes('body.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-yrc-clip') &&
    motionJs.includes('rect.top <= 4 && rect.height >= ((window.innerHeight || 600) - 16)') &&
    motionJs.includes('installKeepAliveParkGuard') &&
    motionJs.includes('DRAWER_CFG_KEYS') &&
    motionJs.includes('hasDrawerCfgChange') &&
    !motionJs.includes('data-toggle="bgAudioReactive"') &&
    !motionJs.includes('data-toggle="appleMusicPlayer"') &&
    motionJs.includes('md3e-drawer-group is-separated') &&
    configJs.includes('next.appleMusicPlayer = true;') &&
    configJs.includes('next.bgAudioReactive = false;') &&
    motionJs.includes('lyricRomaji: 1') &&
    !motionJs.includes('preserveDrawingBuffer = true') &&
    vinylCss.includes('.lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-1') &&
    vinylCss.includes('body.md3e-audio-reactive.md3e-is-playing .md3e-am-cover-glow {\n  transition: none;') &&
    !/window\.addEventListener\('keydown'[\s\S]{0,400}MD3E\.Config\.subscribe/.test(studioJs) &&
    lyricJs.includes('syncExternalLyricSources(targetUl)') &&
    contentCss.includes('body.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-open') &&
    studioCss.includes('body.md3e-player-native-bg-yield.md3e-vinyl-open #md3e-studio-panel') &&
    bgMgrJs.includes('if (uMix >= 0.999)') &&
    bgMgrJs.includes('coverUploadCanvas') &&
    bgMgrJs.includes('cachedCoverGlowEl') &&
    bgMgrJs.includes('syncParallaxListeners') &&
    mainJs.includes("remaining.indexOf('bgAudioReactive') !== -1") &&
    motionJs.includes('cachedInVinyl') &&
    motionJs.includes('syncGlareListeners') &&
    motionJs.includes('nextKind !== prevKind') &&
    bgMgrJs.includes('uploadSrc === coverUploadCanvas') &&
    bgMgrJs.includes('resolveDarkStagePalette(lastPaletteCache, cfg)') &&
    !bgMgrJs.includes('isLightStage') &&
    motionJs.includes('keepAliveShellClassesStripped') &&
    motionJs.includes('MD3E.LyricEngine.onVinylClosing()') &&
    motionJs.includes('infoDown.isCoverExpand') &&
    studioJs.includes('isSelfConfigWrite') &&
    studioJs.includes('navObsAttached') &&
    vinylCss.includes('.lyric.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling)') &&
    vinylCss.includes('body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-lyric-scrolling') &&
    vinylCss.includes('body.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-lyric-back-btn.is-visible') &&
    vinylCss.includes('body.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*="TrackInfoContainer_"]') &&
    !motionJs.includes('playerForceCustomOnSpecial') &&
    !vinylCss.includes('[class*="CoverBackgroundContainer_"] *') &&
    !vinylCss.includes('[class*="BackgroundContainer_"]') &&
    !/\[class\*="CoverBackgroundContainer_"\]\s*(?:,|\{)[^}]*opacity:\s*0/i.test(vinylCss) &&
    lyricJs.includes('getElementUlBounds') &&
    lyricJs.includes('__md3eOverlapClamped') &&
    motionJs.includes('LAST_VINYL_KIND_KEY') &&
    motionJs.includes("vp.pageState === 'closing'") &&
    vinylCss.indexOf('Keep active overlapping duet lines') > vinylCss.indexOf('Zero-RenderSurface glyph-atlas soft blur') &&
    vinylCss.includes('.line.md3e-near-1:not(.md3e-duet-overlap):not([data-md3e-overlap="1"])') &&
    lyricJs.includes('TTML_LINE_LEAD_MS') &&
    lyricJs.includes('pendingSeekTargetMs') &&
    lyricJs.includes('pendingSeekUntilPerf') &&
    lyricJs.includes('isSeekJump') &&
    lyricJs.includes('lastBridgeProgressPerf') &&
    lyricJs.includes('preSeekProgressMs') &&
    lyricJs.includes('seekConfirmPending') &&
    lyricJs.includes('forceSeekResync') &&
    lyricJs.includes('activeTtmlData.hasBgVocals') &&
    lyricJs.includes('keepPrevAsOverlap') &&
    lyricJs.includes('hasOverlap') &&
    lyricJs.includes("li.classList.contains('md3e-ttml-line')") &&
    motionJs.includes('syncModeDrawerStagePanel') &&
    !motionJs.includes('syncModeSwitcherShieldBanner') &&
    motionJs.includes("panel.querySelector('.effect-wrapper')") &&
    /var\s+vinylHost\s*=\s*\(vinylEl\s*&&/.test(motionJs) &&
    vinylCss.includes('body:not(.md3e-am-cover-active) .md3e-am-cover-stage') &&
    vinylCss.includes(':not(.md3e-ttml-line) > p:first-of-type') &&
    vinylCss.includes('.lyric.md3e-ttml-stage .line.is-duet') &&
    vinylCss.includes('.md3e-bg-vocal-line') &&
    vinylCss.includes('.md3e-roma-line') &&
    lyricJs.includes('collectDirectVocalText') &&
    lyricJs.includes("li.querySelector('.md3e-yrc-line')") &&
    lyricJs.includes('https://amll-ttml-db.gbclstudio.cn/ncm-lyrics/') &&
    fs.existsSync(path.join(ROOT, 'scripts', 'release.mjs')) &&
    fs.existsSync(path.join(ROOT, 'LICENSE')) &&
    fs.existsSync(path.join(DIST, '.betterncm-ignore')) &&
    mainJs.includes('window.__advancedPlayBar.state') &&
    playbarCss.includes(':not(.apb-active)') &&
    playbarCss.includes(':not(.rnp-lyric-page-open):not(.apb-active) [class*="VinylPageContainer_"] .page-footer') &&
    !lyricJs.includes("contains('refined-now-playing')") &&
    !bgMgrJs.includes("contains('refined-now-playing')") &&
    !motionJs.includes("contains('refined-now-playing')") &&
    !vinylCss.includes('scale(1.10)') &&
    vinylCss.includes('.md3e-ttml-trans') &&
    vinylCss.includes('rgba(255, 255, 255, 0.50)') &&
    !contentCss.includes('[class*="Comment"] .comment-count') &&
    /body\.md3e-glass-theme\s+\.cmd-tooltip-inner\s*\{[\s\S]{0,400}-webkit-backdrop-filter:\s*none\s*!important;\s*\n\s*backdrop-filter:\s*none\s*!important;/i.test(contentCss) &&
    playbarCss.includes('body.md3e-glass-theme:not(.apb-active) footer [class*="DefaultBarWrapper_"]') &&
    playbarCss.includes('body.md3e-glass-theme.apb-active .md3e-flow-beam') &&
    !playbarCss.includes('filter: brightness(1.06)') &&
    motionJs.includes("classList.contains('apb-active')") &&
    vinylCss.includes('body.md3e-glass-theme.md3e-vinyl-glass.apb-active:not(.rnp-lyric-page-open) #page_pc_songplay') &&
    configJs.includes('lyricShadow: true') &&
    mainJs.includes('md3e-lyric-shadow-off') &&
    motionJs.includes('data-toggle="lyricShadow"') &&
    motionJs.includes('lyricShadow: 1') &&
    studioJs.includes('lyricShadow') &&
    vinylCss.includes('md3e-lyric-shadow-off') &&
    vinylCss.includes('text-shadow: 0 1px 4px rgba(0, 0, 0, 0.28) !important;') &&
    vinylCss.includes('.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-bg-vocal-trans') &&
    lyricJs.includes('function bindActiveWords') &&
    lyricJs.includes('words[startIdx - 1].state !== 2') &&
    vinylCss.includes('translate3d(0, -3.6px, 0)') &&
    !vinylCss.includes('scale(1.028)') &&
    lyricJs.includes('(curIdx - targetIdx) <= 2') &&
    lyricJs.includes('!ul.__md3eIsGliding && Math.abs(delta)') &&
    lyricJs.includes('wk.cachedW = wk.el.offsetWidth') &&
    !lyricJs.includes('var longHoldAt =') &&
    lyricJs.includes('function drainOwnLyricMutations') &&
    lyricJs.includes('hasUlChildList') &&
    lyricJs.includes("stateCode === ''") &&
    vinylCss.includes('#mod_pc_lyric_record .line[data-md3e-active="1"]') &&
    vinylCss.includes('text-shadow: inherit !important;') &&
    vinylCss.includes('.lyric .line:not(.current):not(.selected):not(.md3e-active):not([data-md3e-active="1"]):not(.md3e-duet-overlap):not([data-md3e-overlap="1"]):hover') &&
    !playbarCss.includes('contain: strict;') &&
    playbarCss.includes('contain: layout paint style;') &&
    playbarCss.includes('min-height: 3px !important;') &&
    !playbarCss.includes('body.md3e-glass-theme.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode') &&
    playbarCss.includes('body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode') &&
    studioJs.includes('window.showSaveFilePicker') &&
    studioJs.includes('bncm.fs.writeFile') &&
    studioJs.includes('md3e-export-path-hint') &&
    motionJs.includes('Date.now() - lastPlaybarToggleAt < 420') &&
    lyricJs.includes('lastWordLoopTickPerf') &&
    lyricJs.includes('var reachedUl = false;') &&
    lyricJs.includes('drift <= -350') &&
    !contentCss.includes('[class*="CommentList"] .comment-count') &&
    contentCss.includes('[class*="CommentListContainer_"] .comment-count') &&
    contentCss.includes('body.md3e-glass-theme .RightContainer_r8p6pvv .KeepAliveWrapper_kut5be8 .comment-count:not(.def)') &&
    !contentCss.includes('body.md3e-glass-theme .RightContainer_r8p6pvv .comment-count') &&
    !contentCss.includes('body.md3e-glass-theme .page-footer .comment-count') &&
    playbarCss.includes('html.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden)') &&
    playbarCss.includes('body.md3e-glass-theme:not(.md3e-vinyl-glass) [class*="VinylPageContainer_"] footer::before') &&
    playbarCss.includes('footer:not(.page-footer) [class*="StyledSliderContainer_"] .track::after') &&
    playbarCss.includes('footer:not(.page-footer) [class*="MinibarHoverMask_"]') &&
    playbarCss.includes('footer:not(.page-footer) .curtime-thumb .cmd-button') &&
    vinylCss.includes('body:not(.md3e-vinyl-glass) #md3e-player-bg') &&
    /body\.md3e-glass-theme:not\(\.md3e-vinyl-glass\):not\(\.rnp-lyric-page-open\)\s+\[class\*="VinylPageContainer_"\]\s+\[class\*="VinylPageBarWrapper_"\]\s*\{[^}]*backdrop-filter:\s*none\s*!important/i.test(playbarCss) &&
    !/\.page-footer[\s\S]{0,120}translate3d\(0,\s*0,\s*0\)/i.test(playbarCss) &&
    !/VinylPageBarWrapper_[\s\S]{0,120}translate3d\(0,\s*0,\s*0\)/i.test(playbarCss) &&
    shellCss.includes('html.md3e-glass-active body.md3e-glass-theme:not(.md3e-vinyl-glass).md3e-vinyl-open:not(.rnp-lyric-page-open)') &&
    shellCss.includes('isolation: auto;') &&
    animCss.includes('body.md3e-glass-theme:not(.md3e-vinyl-glass).md3e-vinyl-open .cmd-tooltip-animation-show') &&
    bgMgrJs.includes('#mod_pc_lyric_record, .lyric') &&
    mainJs.includes('MD3E.LyricEngine.onWindowFocus()') &&
    motionJs.includes('peekCfg().vinylGlass && MD3E.LyricEngine') &&
    lyricJs.includes('function onWindowFocus()') &&
    lyricJs.includes('function teardownLyricUl(ul)') &&
    lyricJs.includes('function hasClockGraceAuthority()') &&
    lyricJs.includes('function withSuppressedLyricObserver(fn)') &&
    lyricJs.includes('updateLineFocusClasses(ul, targetEl)') &&
    lyricJs.includes('__md3eResetTimer') &&
    vinylCss.includes('#mod_pc_lyric_record .line,') &&
    vinylCss.includes('will-change: auto !important;') &&
    vinylCss.includes('[data-md3e-near="1"]:not(.md3e-active)') &&
    stripComments(vinylCss).split('\n').every((ln) => {
      if (!/\.md3e-yrc-line\b|\.lyric\s+\.line\.current\s+\.md3e-yrc-word\b/.test(ln)) return true;
      return ln.includes('.md3e-vinyl-glass');
    }) &&
    bgCss.includes('body.md3e-glass-theme.md3e-vinyl-settled:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) #md3e-bg-stage') &&
    motionJs.includes('var canCheckDomGeometry =') &&
    lyricJs.includes('function onVinylGlassChange') &&
    lyricJs.includes('visibilityResumeTimer') &&
    lyricJs.includes('function canSafelyAppendLegacyEvent') &&
    lyricJs.includes('function isNcmV3Host') &&
    motionJs.includes('playbarDownInteractive'),
    'Must pause WebGL during scroll, toggle body.md3e-scrolling, hint scroll-position on scrollCss_, preserve slim live blur on playbar & sticky bar, preserve perf-boost hover lift, narrow fixed-hash selectors, suspend scroll-time hover paints, disable blur on hidden toast, clamp narrow-window header/search layout, keep stage z-index 990 unconditional and page-header z-index 20, mount drawer controls in .effect-wrapper without shield banner, prefer .vinyl for cover stage, include release.mjs, and include Plugin Store repo/issues links + GPL LICENSE + dist/.betterncm-ignore'
  );
  console.log('[verify] All regression guards: PASS');
}

function unitTestContextMenu() {
  const code = fs.readFileSync(path.join(SRC, 'core', 'context-menu.js'), 'utf8');
  const dispatched = [];
  const docListeners = {};
  const makeNode = (tag, cls) => {
    const children = [];
    const classes = new Set(cls ? [cls] : []);
    return {
      tagName: tag || 'DIV',
      className: cls || '',
      style: {},
      children,
      offsetWidth: 200,
      offsetHeight: 160,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      setAttribute: () => {},
      addEventListener: () => {},
      contains: (other) => other === this || children.indexOf(other) !== -1,
      appendChild: (c) => { children.push(c); c.parentNode = this; return c; },
      removeChild: (c) => { const idx = children.indexOf(c); if (idx !== -1) children.splice(idx, 1); },
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 160 })
    };
  };
  const bodyNode = makeNode('BODY', '');
  const triggerBtn = {
    tagName: 'BUTTON',
    closest: (sel) => (sel.indexOf('button') !== -1 ? triggerBtn : null),
    contains: (el) => el === triggerBtn
  };
  const sandbox = {
    MD3E: {
      MotionEngine: {
        getReduxStore: () => ({
          dispatch: (action) => dispatched.push(action)
        })
      }
    },
    document: {
      body: bodyNode,
      createElement: (tag) => makeNode(tag, ''),
      addEventListener: (ev, fn) => { docListeners[ev] = fn; },
      querySelector: () => null
    },
    window: { addEventListener: () => {}, innerWidth: 1320, innerHeight: 820, channel: { call: () => {} } },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval
  };
  vm.runInNewContext(code, sandbox);
  const CM = sandbox.MD3E.ContextMenu;
  CM.start();

  const rawItems = JSON.stringify([
    { separator: true },
    { text: '隱藏項', menu: false, menu_id: 'hidden' },
    { text: '下載', menu_id: 'download', enable: true },
    { separator: true },
    { separator: true },
    { text: '分享', menu_id: 'share', enable: true },
    { separator: true }
  ]);
  const parsed = CM.parseMenuContent(rawItems);
  assert.equal(parsed.length, 3, 'Expected leading/trailing/duplicate separators and menu:false items stripped');
  assert.equal(parsed[0].text, '下載');
  assert.equal(parsed[1].separator, true);
  assert.equal(parsed[2].text, '分享');

  // Verify 2nd click on same trigger closes menu & suppresses immediate re-open
  docListeners.mousedown({ button: 0, target: triggerBtn, clientX: 500, clientY: 700 });
  sandbox.window.channel.call('winhelper.popupMenu', () => {}, [{ content: rawItems }, 0]);
  assert.equal(CM.isOpen(), true, 'Expected 1st trigger click to open context menu');
  docListeners.mousedown({ button: 0, target: triggerBtn, clientX: 500, clientY: 700 });
  assert.equal(CM.isOpen(), false, 'Expected 2nd trigger mousedown to close context menu');
  sandbox.window.channel.call('winhelper.popupMenu', () => {}, [{ content: rawItems }, 0]);
  assert.equal(CM.isOpen(), false, 'Expected immediate re-open on 2nd trigger click to be suppressed');

  CM.executeMenuAction('download');
  CM.executeMenuAction(JSON.stringify({
    actionId: 'addToPlayList',
    menuPayload: { actionData: { to: { linkPath: '/playlist/batch/42' } }, extra: 1 }
  }));

  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[0].type, 'async:action/doAction');
  assert.equal(dispatched[0].payload.actionId, 'download');
  assert.equal(dispatched[0].payload.isMenuTrigger, true);
  assert.equal(dispatched[1].payload.actionId, 'addToPlayList');
  assert.deepEqual(
    JSON.parse(JSON.stringify(dispatched[1].payload.data)),
    { to: { linkPath: '/playlist/batch/42' }, menuPayload: { extra: 1 } }
  );
  console.log('[verify] ContextMenu unit tests (parseMenuContent + second-click close + action dispatch): PASS');
}

function unitTestLyricEngine() {
  const code = fs.readFileSync(path.join(SRC, 'core', 'lyric-engine.js'), 'utf8');
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...xs) => xs.forEach((x) => set.add(x)),
      remove: (...xs) => xs.forEach((x) => set.delete(x)),
      contains: (x) => set.has(x),
      toggle: (x, force) => {
        if (force === undefined) {
          if (set.has(x)) { set.delete(x); return false; }
          set.add(x); return true;
        }
        if (force) set.add(x); else set.delete(x);
        return Boolean(force);
      }
    };
  };
  const backBtn = {
    type: '',
    className: '',
    classList: makeClassList(),
    setAttribute: () => {},
    addEventListener: () => {}
  };
  const line0 = {
    offsetTop: 40,
    offsetHeight: 44,
    classList: makeClassList(),
    getAttribute: (a) => (a === 'data-time' ? '1.0' : null),
    querySelector: () => null
  };
  const lineTarget = {
    offsetTop: 320,
    offsetHeight: 56,
    classList: makeClassList(['current']),
    getAttribute: (a) => (a === 'data-time' ? '12.5' : null),
    querySelector: () => null
  };
  const lineNext = {
    offsetTop: 620,
    offsetHeight: 56,
    classList: makeClassList(),
    getAttribute: (a) => (a === 'data-time' ? '28.0' : null),
    querySelector: () => null
  };
  const ulListeners = {};
  const ulClassList = makeClassList();
  const mockHost = {
    querySelector: (sel) => (sel.indexOf('md3e-lyric-back-btn') !== -1 ? backBtn : null),
    appendChild: () => {}
  };
  const mockUl = {
    scrollTop: 0,
    clientHeight: 360,
    parentElement: mockHost,
    style: {},
    classList: ulClassList,
    addEventListener: (ev, fn) => { ulListeners[ev] = fn; },
    querySelector: (sel) => {
      if (sel.indexOf('current') !== -1) {
        if (lineNext.classList.contains('current')) return lineNext;
        if (lineTarget.classList.contains('current')) return lineTarget;
        if (line0.classList.contains('current')) return line0;
      }
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1 || sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('line') !== -1) return [line0, lineTarget, lineNext];
      return [];
    },
    scrollTo: () => {}
  };
  let rafCalled = false;
  const sandbox = {
    MD3E: {},
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: () => backBtn,
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? mockUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: { addEventListener: () => {} },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: () => { rafCalled = true; return 1; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, sandbox);
  const LE = sandbox.MD3E.LyricEngine;
  const sampleYrc = [
    '{"t":0,"c":[{"tx":"作词: テスト"}]}',
    '[12500,3200](12500,450,0)愛(12950,350,0)を(13300,900,0)ひろい',
    '[28000,2400](28000,600,0)今(28600,800,0)も'
  ].join('\n');
  const parsed = LE.parseYrc(sampleYrc);
  assert.equal(parsed.length, 2, 'Expected 2 parsed YRC lyric lines (JSON metadata skipped)');
  assert.equal(parsed[0].startMs, 12500);
  assert.equal(parsed[0].durMs, 3200);
  assert.equal(parsed[0].text, '愛をひろい');
  assert.equal(parsed[0].words.length, 3);
  assert.deepEqual({ ...parsed[0].words[1] }, { startMs: 12950, durMs: 350, endMs: 13300, text: 'を' });
  assert.equal(parsed[1].startMs, 28000);
  assert.equal(parsed[1].words.length, 2);

  // 1. Verify onVinylOpening() / restoreLyricInstant() snaps immediately & adds md3e-no-transition
  LE.onVinylOpening();
  const expectedTop = Math.round(lineTarget.offsetTop + lineTarget.offsetHeight / 2 - mockUl.clientHeight * 0.36);
  assert.equal(mockUl.scrollTop, expectedTop, 'Expected onVinylOpening() to snap lyric scrollTop synchronously');
  assert.equal(ulClassList.contains('md3e-no-transition'), true, 'Expected restoreLyricInstant to suppress transitions during snap');
  rafCalled = false;
  mockUl.scrollTo({ behavior: 'smooth', top: expectedTop + 40 });
  assert.equal(rafCalled, false, 'Expected scrollTo({behavior: smooth}) inside opening window to snap without glide');
  assert.equal(mockUl.scrollTop, expectedTop + 40);

  // 2. Verify restoreLyricInstant on newly mounted ul (simulates switching back from 百科/相似推薦)
  mockUl.scrollTop = 0;
  LE.restoreLyricInstant(mockUl);
  assert.equal(mockUl.scrollTop, expectedTop, 'Expected restoreLyricInstant(ul) to snap immediately from 0 to active line');

  // 3. Verify real-time syncActiveLineFromClock moves .current immediately at exact timestamp
  const changed = LE.syncActiveLineFromClock(mockUl, { timeMs: 28020, instant: true });
  assert.equal(changed, true, 'Expected syncActiveLineFromClock to advance .current at exact line timestamp');
  assert.equal(lineNext.classList.contains('current'), true, 'Expected lineNext to have .current at 28020ms');
  assert.equal(lineTarget.classList.contains('current'), false, 'Expected previous lineTarget to lose .current');
  const nextTop = Math.round(lineNext.offsetTop + lineNext.offsetHeight / 2 - mockUl.clientHeight * 0.36);
  assert.equal(mockUl.scrollTop, nextTop, 'Expected scrollTop snapped to active line at 28020ms');

  // 4. Verify manual scroll shows back-to-playing button and scrollBackToPlaying() hides it & returns
  ulListeners.wheel();
  mockUl.scrollTop = 0;
  ulListeners.scroll();
  assert.equal(backBtn.classList.contains('is-visible'), true, 'Expected .md3e-lyric-back-btn to become visible when scrolled away');
  rafCalled = false;
  LE.scrollBackToPlaying(mockUl);
  assert.equal(backBtn.classList.contains('is-visible'), false, 'Expected scrollBackToPlaying() to hide .md3e-lyric-back-btn');
  assert.equal(rafCalled, true, 'Expected scrollBackToPlaying() to start smooth glide back to active line');

  // 5. Verify parseYrc handles literal parentheses inside lyric text
  const parenParsed = LE.parseYrc('[1000,1500](1000,600,0)君(wow)(1600,900,0)が好き');
  assert.equal(parenParsed.length, 1);
  assert.equal(parenParsed[0].text, '君(wow)が好き');
  assert.equal(parenParsed[0].words.length, 2);

  // 6. Verify 600ms LRC/YRC drift hydration, multi-track PlayState guard, native scrollTo suppression & zero-inline-transform word sweep
  const regCalls = {};
  let nativeScrollCalled = false;
  let yrcRafCb = null;
  const makeSpan = () => ({
    className: '',
    textContent: '',
    attributes: {},
    classList: makeClassList(),
    setAttribute: function (k, v) { this.attributes[k] = v; },
    style: {
      props: {},
      transform: '',
      setProperty: function (k, v) { this.props[k] = v; },
      removeProperty: function (k) { delete this.props[k]; }
    }
  });
  const makeDiv = () => {
    const cls = makeClassList();
    return {
      className: '',
      children: [],
      attributes: {},
      classList: cls,
      setAttribute: function (k, v) { this.attributes[k] = v; },
      appendChild: function (c) { this.children.push(c); return c; }
    };
  };
  const driftLine = {
    offsetTop: 180,
    offsetHeight: 50,
    classList: makeClassList(),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: '星の囁き' };
      if (sel === '.md3e-yrc-line') return driftLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = driftLine; driftLine.appended.push(c); return c; },
    removeChild: function (c) { const idx = driftLine.appended.indexOf(c); if (idx !== -1) driftLine.appended.splice(idx, 1); return c; }
  };
  const driftUl = {
    scrollTop: 0,
    clientHeight: 360,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 && driftLine.classList.contains('current') ? driftLine : null),
    querySelectorAll: (sel) => (sel.indexOf('line') !== -1 && sel.indexOf('has-yrc') === -1 ? [driftLine] : []),
    scrollTo: () => { nativeScrollCalled = true; }
  };
  const yrcSandbox = {
    MD3E: {},
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? driftUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10600,2200](10600,900,0)星の(11500,500,0)囁き',
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { regCalls[ns + '.' + evt] = fn; }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { yrcRafCb = cb; return 1; },
    cancelAnimationFrame: () => { yrcRafCb = null; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, yrcSandbox);
  const LE2 = yrcSandbox.MD3E.LyricEngine;
  LE2.start();
  assert.equal(driftLine.classList.contains('md3e-has-yrc'), true, 'Expected +/-1800ms YRC matcher to hydrate 600ms-drifted line');
  assert.equal(driftLine.__md3eYrcWords[0].startMs, 10600, 'Expected exact YRC start timestamp to be preserved');

  // Stale PlayState from track_1 must NOT pause track_2, and advancing PlayProgress self-heals running state
  regCalls['audioplayer.PlayProgress']('track_2', 10.60);
  regCalls['audioplayer.PlayState']('track_1', 'rp1', 2);
  assert.equal(LE2.isPlaybackRunning(), true, 'Expected stale track_1 pause not to stop track_2');
  assert.equal(LE2.isLiveClockActive(), true, 'Expected live clock active immediately after PlayProgress');

  // NCM delayed scrollTo should be suppressed while live clock is active
  nativeScrollCalled = false;
  driftUl.scrollTo({ behavior: 'smooth', top: 40 });
  assert.equal(nativeScrollCalled, false, 'Expected NCM delayed smooth scrollTo to be suppressed during live clock');

  // Check active word highlight & float without inline transform override
  assert.equal(driftLine.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected first YRC word to enter is-singing');
  assert.equal(driftLine.__md3eYrcWords[0].el.style.transform, '', 'Expected word sweep not to overwrite CSS compositor float transform');
  assert.ok(parseFloat(driftLine.__md3eYrcWords[0].el.style.props['--md3e-mp']) <= 86, 'Expected --md3e-mp to start sweeping immediately at <= 86%');

  regCalls['audioplayer.PlayProgress']('track_2', 11.65);
  if (typeof yrcRafCb === 'function') yrcRafCb();
  assert.equal(driftLine.__md3eYrcWords[0].el.classList.contains('is-sung'), true, 'Expected finished YRC word to settle into is-sung');
  assert.equal(driftLine.__md3eYrcWords[1].el.classList.contains('is-singing'), true, 'Expected second YRC word to enter is-singing');

  // 7. Verify track switch (high timestamp -> lower timestamp 12.1s on new playId), onLyricDataChange re-bind,
  //    .current priority over stale .selected, and duplicate .current cleanup
  regCalls['audioplayer.PlayProgress']('track_2', 210.0);
  regCalls['audioplayer.PlayState']('track_2', 'rp2', 2);
  assert.equal(LE2.isPlaybackRunning(), false, 'Expected matching track_2 PlayState=2 to pause');
  yrcSandbox.window.__MD3E_DEMO_YRC__ = '[12000,1500](12000,800,0)星';
  driftLine.classList.remove('md3e-has-yrc', 'current');
  driftLine.classList.add('selected');
  const track3Current = {
    offsetTop: 260,
    offsetHeight: 50,
    classList: makeClassList(['current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '12.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: '星' };
      if (sel === '.md3e-yrc-line') return track3Current.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = track3Current; track3Current.appended.push(c); return c; },
    removeChild: function (c) { const idx = track3Current.appended.indexOf(c); if (idx !== -1) track3Current.appended.splice(idx, 1); }
  };
  const origQueryAll = driftUl.querySelectorAll;
  driftUl.querySelectorAll = (sel) => (sel.indexOf('line') !== -1 && sel.indexOf('has-yrc') === -1 ? [driftLine, track3Current] : []);
  driftUl.querySelector = (sel) => (sel.indexOf('current') !== -1 && track3Current.classList.contains('current') ? track3Current : null);

  LE2.onLyricDataChange();
  assert.equal(track3Current.classList.contains('md3e-has-yrc'), true, 'Expected onLyricDataChange to hydrate new track line');
  assert.equal(track3Current.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected .current after stale .selected to take focus and start singing immediately');

  // Switch playId from track_2 (210s) to track_3 (12.1s) and inject duplicate .current on driftLine
  driftLine.classList.add('current');
  regCalls['audioplayer.PlayProgress']('track_3', 12.10);
  assert.equal(LE2.isPlaybackRunning(), true, 'Expected new playId PlayProgress (even at 12.1s < 210s) to self-heal running state');
  assert.equal(driftLine.classList.contains('current'), false, 'Expected duplicate .current on earlier line to be stripped');
  assert.equal(track3Current.classList.contains('current'), true, 'Expected target track3 line to remain .current');

  // Test C: hydrateYrcLines / onLyricDataChange >500ms after PlayProgress preserves live native clock
  yrcSandbox.window.__MD3E_DEMO_YRC__ = '[12000,1500](12000,700,0)星(12700,800,0)空';
  track3Current.classList.remove('md3e-has-yrc');
  track3Current.__md3eYrcSig = '';
  LE2.onLyricDataChange();
  assert.equal(LE2.isLiveClockActive(), true, 'Expected onLyricDataChange to preserve live native clock instead of resetting it');
  driftUl.querySelectorAll = origQueryAll;

  // Test A: NCM Redux playingState === 2 (Playing) & zero-freeze free-running rAF fallback
  let reduxNow = 1000;
  let reduxRafQueue = [];
  let mockReduxStateVal = 2; // NCM PlayingState.Playing === 2
  const flushReduxRaf = () => {
    const batch = reduxRafQueue.splice(0, reduxRafQueue.length);
    for (let idx = 0; idx < batch.length; idx++) batch[idx]();
  };
  const freeLine = {
    offsetTop: 180,
    offsetHeight: 50,
    classList: makeClassList(['current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: 'This is' };
      if (sel === '.md3e-yrc-line') return freeLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = freeLine; freeLine.appended.push(c); return c; }
  };
  const freeUl = {
    scrollTop: 0,
    clientHeight: 360,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 && freeLine.classList.contains('current') ? freeLine : null),
    querySelectorAll: (sel) => (sel.indexOf('line') !== -1 && sel.indexOf('has-yrc') === -1 ? [freeLine] : []),
    scrollTo: () => {}
  };
  const reduxSandbox = {
    MD3E: {
      MotionEngine: {
        getReduxStore: () => ({
          getState: () => ({ playing: { playingState: mockReduxStateVal } })
        })
      }
    },
    performance: { now: () => reduxNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? freeUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,1400](10000,250,0)This(10250,350,0) is',
      addEventListener: () => {}
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { reduxRafQueue.push(cb); return reduxRafQueue.length; },
    cancelAnimationFrame: () => { reduxRafQueue.length = 0; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, reduxSandbox);
  const LE3 = reduxSandbox.MD3E.LyricEngine;
  LE3.start();
  assert.equal(LE3.isPlaybackRunning(), true, 'Expected NCM Redux playingState === 2 to evaluate as running');
  assert.equal(freeLine.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected first word to enter is-singing at 10110ms');
  reduxNow += 280;
  assert.ok(reduxRafQueue.length > 0, 'Expected rAF word loop to stay scheduled while playingState === 2');
  flushReduxRaf();
  assert.equal(freeLine.__md3eYrcWords[0].el.classList.contains('is-sung'), true, 'Expected zero-freeze rAF fallback to finish word 1');
  assert.equal(freeLine.__md3eYrcWords[1].el.classList.contains('is-singing'), true, 'Expected zero-freeze rAF fallback to advance to word 2');
  LE3.onPlayingStateChange(1); // NCM PlayingState.Pause === 1
  assert.equal(LE3.isPlaybackRunning(), false, 'Expected NCM Redux playingState === 1 (Pause) to pause');
  LE3.onPlayingStateChange(2);
  assert.equal(LE3.isPlaybackRunning(), true, 'Expected onPlayingStateChange(2) to resume');
  LE3.onPlayingStateChange(false);
  assert.equal(LE3.isPlaybackRunning(), false, 'Expected boolean false to pause');
  LE3.onPlayingStateChange(true);
  assert.equal(LE3.isPlaybackRunning(), true, 'Expected boolean true to resume');

  // Test B: NCM v3 Internal webpackJsonp Bridge (Nt) Discovery avoids clobbering legacyNativeCmder
  const wpCalls = {};
  const decoyCalls = {};
  const internalBridgeObj = {
    appendRegisterCall: (evt, ns, fn) => { wpCalls[ns + '.' + evt] = fn; }
  };
  const wpLine = {
    offsetTop: 180,
    offsetHeight: 50,
    classList: makeClassList(),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '20.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: 'SUMMERGIC' };
      if (sel === '.md3e-yrc-line') return wpLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = wpLine; wpLine.appended.push(c); return c; }
  };
  const wpUl = {
    scrollTop: 0,
    clientHeight: 360,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 && wpLine.classList.contains('current') ? wpLine : null),
    querySelectorAll: (sel) => (sel.indexOf('line') !== -1 && sel.indexOf('has-yrc') === -1 ? [wpLine] : []),
    scrollTo: () => {}
  };
  const wpReq = {
    c: {
      4: { exports: { Bridge: internalBridgeObj, AudioPlayer: { subscribePlayStatus: () => {} } } }
    }
  };
  const wpSandbox = {
    MD3E: {},
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? wpUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[20000,1000](20000,500,0)SUMMER(20500,500,0)GIC',
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { decoyCalls[ns + '.' + evt] = fn; }
      },
      webpackJsonp: {
        push: (chunk) => {
          const mods = chunk[1];
          const entries = chunk[2][0];
          for (let idx = 0; idx < entries.length; idx++) {
            mods[entries[idx]]({}, {}, wpReq);
          }
        }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, wpSandbox);
  const LE4 = wpSandbox.MD3E.LyricEngine;
  LE4.start();
  assert.equal(LE4.getNativeBridgeMode(), 'internal-bridge', 'Expected LyricEngine to bind internal webpack Bridge (Nt)');
  assert.equal(Object.keys(decoyCalls).length, 0, 'Expected decoy legacyNativeCmder NOT to be called when internal Bridge exists');
  wpCalls['audioplayer.PlayProgress']('wp_track_1', 20.10);
  assert.equal(LE4.isLiveClockActive(), true, 'Expected internal Bridge PlayProgress to activate live clock');
  assert.equal(wpLine.classList.contains('current'), true, 'Expected internal Bridge PlayProgress to set .current');
  assert.equal(wpLine.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected internal Bridge PlayProgress to drive word sweep');

  // Test D: Pause freezes clock (even with trailing PlayProgress flush) + 450ms extrapolation cap + delayed padding-top + non-smooth scrollTo guard + getBoundingClientRect centering
  let dNow = 5000;
  let dLineTop = 600;
  let dUlRectTop = 100;
  let dLineRectTop = 650; // relativeDelta = 650 + 30 - (100 + 230) = 350 if scrollTop is shifted
  let dUseRect = false;
  let dStyleCb = null;
  const dReg = {};
  const dUlListeners = {};
  const dLine = {
    get offsetTop() { return dLineTop; },
    offsetHeight: 60,
    classList: makeClassList(['current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '15.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: 'テスト行' };
      if (sel === '.md3e-yrc-line') return dLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = dLine; dLine.appended.push(c); return c; },
    getBoundingClientRect: () => (dUseRect ? { top: dLineRectTop, height: 60 } : { top: 0, height: 0 })
  };
  const dUl = {
    scrollTop: 0,
    clientHeight: 460,
    parentElement: mockHost,
    style: { paddingTop: '', cssText: '' },
    classList: makeClassList(),
    addEventListener: (evt, fn) => { dUlListeners[evt] = fn; },
    querySelector: (sel) => (sel.indexOf('current') !== -1 && dLine.classList.contains('current') ? dLine : null),
    querySelectorAll: (sel) => (sel.indexOf('line') !== -1 && sel.indexOf('has-yrc') === -1 ? [dLine] : []),
    getBoundingClientRect: () => (dUseRect ? { top: dUlRectTop, height: 460 } : { top: 0, height: 0 }),
    scrollTo: () => {}
  };
  dLine.parentElement = dUl;
  const dSandbox = {
    MD3E: {},
    performance: { now: () => dNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? dUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[15000,1500](15000,700,0)テスト(15700,800,0)行',
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { dReg[ns + '.' + evt] = fn; }
      }
    },
    MutationObserver: function (cb) {
      this._cb = cb;
      this.observe = (target, opts) => {
        if (target === dUl && opts && opts.attributeFilter && opts.attributeFilter[0] === 'style' && opts.subtree === false) {
          dStyleCb = cb;
        }
      };
      this.disconnect = () => {};
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, dSandbox);
  const LE5 = dSandbox.MD3E.LyricEngine;
  LE5.start();
  dReg['audioplayer.PlayProgress']('d_track_1', 15.10);

  // Dead-man extrapolation cap: 4000ms stall without ticks stays bounded in [16100, 16200] (1100ms cap)
  dNow += 4000;
  const cappedMs = LE5.getCurrentTimeMs();
  assert.ok(cappedMs >= 16100 && cappedMs <= 16200, 'Expected dead-man cap to clamp native progress stall to 1100ms');
  dReg['audioplayer.PlayProgress']('d_track_1', 16.0);

  // Pause stops clock immediately, and trailing post-pause PlayProgress tick must NOT restart playback
  const pausedAtMs = LE5.getCurrentTimeMs();
  LE5.onPlayingStateChange(1); // NCM PlayingState.Pause === 1
  assert.equal(LE5.isPlaybackRunning(), false, 'Expected onPlayingStateChange(1) to stop playback immediately');
  dReg['audioplayer.PlayProgress']('d_track_1', 16.02); // Trailing audio flush tick within 600ms of pause
  assert.equal(LE5.isPlaybackRunning(), false, 'Expected trailing post-pause PlayProgress flush NOT to resume lyrics');
  dNow += 3000;
  assert.equal(LE5.getCurrentTimeMs(), 16020, 'Expected paused lyric time to stay frozen instead of advancing');
  assert.ok(Math.abs(pausedAtMs - 16000) < 200);

  // Tab-return delayed padding-top shift works even WHILE PAUSED (>3s since last PlayProgress)
  dUl.scrollTop = 0;
  dLineTop = 600;
  dUl.style.paddingTop = '';
  // Simulate NCM 60ms-debounced se() changing padding-top from pre-seed (210px -> 220px)
  LE5.restoreLyricInstant(dUl);
  assert.equal(dUl.scrollTop, 464, 'Expected restoreLyricInstant to snap initially to unpadded offsetTop focal anchor even while paused');
  assert.equal(typeof dStyleCb, 'function', 'Expected subtree:false style MutationObserver on lyric ul');

  // Simulate NCM 60ms-debounced se() changing padding-top from pre-seed (210px -> 220px)
  dUl.style.paddingTop = '220px';
  dUl.style.paddingBottom = '240px';
  dUl.style.cssText = 'padding: 220px 0 240px';
  dLineTop = 820;
  dStyleCb();
  assert.equal(dUl.scrollTop, 684, 'Expected ulStyleObserver to re-center immediately after delayed padding-top shift');

  // Resume playback (live clock active again) and verify non-smooth stale scrollTo({ top: 50 }) from NCM W(true) is intercepted
  LE5.onPlayingStateChange(2);
  dReg['audioplayer.PlayProgress']('d_track_1', 16.05);
  dUl.scrollTo({ top: 50 });
  assert.equal(dUl.scrollTop, 684, 'Expected non-smooth stale ul.scrollTo({ top }) not to knock lyric out of center');

  // getBoundingClientRect visual centering accounts for parent transform translation
  dUseRect = true;
  dUl.scrollTop = 410;
  dUlRectTop = 520;
  dLineRectTop = 920; // line center = 950, ul anchor (0.36) = 685.6 => delta = +264.4 => target scrollTop = 674
  dUl.scrollTo({ top: 50 });
  assert.equal(dUl.scrollTop, 674, 'Expected getBoundingClientRect visual centering to cancel parent translateY offset');
  dUseRect = false;

  // Manual user scroll prevents ulStyleObserver from hijacking scrollTop
  dUlListeners.wheel();
  dUl.scrollTop = 120;
  dUl.style.paddingTop = '240px';
  dLineTop = 840;
  dStyleCb();
  assert.equal(dUl.scrollTop, 120, 'Expected ulStyleObserver NOT to override manual user scrollTop');

  // Test E: No teleport when NCM updates --top/--bottom in ul.style.cssText or during an active line glide
  let eNow = 1000;
  let eStyleCb = null;
  const eReg = {};
  const eLine1 = {
    offsetTop: 810,
    offsetHeight: 60,
    classList: makeClassList(['current']),
    getAttribute: (a) => (a === 'data-time' ? '15.0' : null),
    querySelector: () => null
  };
  const eLine2 = {
    offsetTop: 950,
    offsetHeight: 60,
    classList: makeClassList(),
    getAttribute: (a) => (a === 'data-time' ? '20.0' : null),
    querySelector: () => null
  };
  const eUl = {
    scrollTop: 0,
    clientHeight: 460,
    parentElement: mockHost,
    style: { paddingTop: '210px', paddingBottom: '230px', cssText: 'padding: 210px 0px 230px;' },
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? (eLine2.classList.contains('current') ? eLine2 : eLine1) : null),
    querySelectorAll: (sel) => (sel.indexOf('line') !== -1 && sel.indexOf('has-yrc') === -1 ? [eLine1, eLine2] : []),
    scrollTo: () => {}
  };
  eLine1.parentElement = eUl;
  eLine2.parentElement = eUl;
  const eSandbox = {
    MD3E: {},
    performance: { now: () => eNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: () => makeDiv(),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? eUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { eReg[ns + '.' + evt] = fn; }
      }
    },
    MutationObserver: function (cb) {
      this.observe = (target, opts) => {
        if (target === eUl && opts && opts.attributeFilter && opts.attributeFilter[0] === 'style' && opts.subtree === false) {
          eStyleCb = cb;
        }
      };
      this.disconnect = () => {};
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, eSandbox);
  const LE6 = eSandbox.MD3E.LyricEngine;
  LE6.start();
  eReg['audioplayer.PlayProgress']('e_track_1', 15.10);
  assert.equal(eUl.scrollTop, 674, 'Expected line 1 anchored at 674');
  eNow += 1500; // Past opening window so line 2 must smoothly glide rather than snap
  eReg['audioplayer.PlayProgress']('e_track_1', 20.10);
  assert.equal(eLine2.classList.contains('current'), true, 'Expected line 2 to become .current');
  assert.equal(eUl.__md3eIsGliding, true, 'Expected line 2 change to start smooth spring glide');
  assert.equal(eUl.scrollTop, 674, 'Expected glide not to teleport immediately to targetTop (814)');
  // Simulate NCM startScroll() mutating --top/--bottom in ul.style.cssText without changing padding
  eUl.style.cssText = 'padding: 210px 0px 230px; --top: 190px; --bottom: 290px;';
  eStyleCb();
  assert.equal(eUl.scrollTop, 674, 'Expected --top/--bottom cssText update NOT to cancel glide or teleport scrollTop');
  assert.equal(eUl.__md3eIsGliding, true, 'Expected smooth glide to stay active across NCM cssText mutation');

  // Test F: Lead-in YRC anchor prevents grey early activation, instant auto-next nativePlaying recovery, and 60fps word-tick throttling
  let fNow = 1000;
  let fRafCb = null;
  const fReg = {};
  const fLine0 = {
    offsetTop: 120,
    offsetHeight: 50,
    classList: makeClassList(['current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    querySelector: (sel) => (sel === 'p' ? { textContent: '前奏' } : (sel === '.md3e-yrc-line' ? fLine0.appended[0] || null : null)),
    appendChild: function (c) { c.parentNode = fLine0; fLine0.appended.push(c); return c; }
  };
  const fLineLeadIn = {
    offsetTop: 220,
    offsetHeight: 50,
    classList: makeClassList(),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '20.0' : null),
    querySelector: (sel) => (sel === 'p' ? { textContent: '感觉' } : (sel === '.md3e-yrc-line' ? fLineLeadIn.appended[0] || null : null)),
    appendChild: function (c) { c.parentNode = fLineLeadIn; fLineLeadIn.appended.push(c); return c; }
  };
  const fUl = {
    scrollTop: 0,
    clientHeight: 360,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? (fLineLeadIn.classList.contains('current') ? fLineLeadIn : fLine0) : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1 || sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('line') !== -1) return [fLine0, fLineLeadIn];
      return [];
    },
    scrollTo: () => {}
  };
  const fSandbox = {
    MD3E: {},
    performance: { now: () => fNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? fUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,3000](10000,1000,0)前(11000,1000,0)奏\n[20000,4000](21500,500,0)感(22000,600,0)觉',
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { fReg[ns + '.' + evt] = fn; }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { fRafCb = cb; return 1; },
    cancelAnimationFrame: () => { fRafCb = null; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, fSandbox);
  const LE7 = fSandbox.MD3E.LyricEngine;
  LE7.start();
  assert.equal(fLineLeadIn.__md3eYrcStartMs, 21500, 'Expected YRC line with 1.5s lead-in to anchor startMs at words[0].startMs');

  // Auto-next rapid pause->play within 80ms must immediately restore playback
  fReg['audioplayer.PlayProgress']('f_track_1', 10.10);
  fNow += 20;
  fReg['audioplayer.PlayState']('f_track_1', 'rp', 2);
  assert.equal(LE7.isPlaybackRunning(), false);
  fNow += 80;
  LE7.onPlayingStateChange(2);
  assert.equal(LE7.isPlaybackRunning(), true, 'Expected onPlayingStateChange(2) to recover playback unconditionally within <250ms');

  // At 20.5s (inside 1.5s lead-in before 21500ms word 0), line 0 stays active instead of turning line 1 grey early
  fNow += 50;
  fReg['audioplayer.PlayProgress']('f_track_1', 20.50);
  assert.equal(fLineLeadIn.classList.contains('current'), false, 'Expected lead-in line NOT to become grey .current before word 0');

  // 60fps word-tick throttle skips redundant writes at +8ms and advances cleanly at +16ms
  fNow += 100;
  fReg['audioplayer.PlayProgress']('f_track_1', 21.60);
  if (typeof fRafCb === 'function') fRafCb();
  const mpBefore = fLineLeadIn.__md3eYrcWords[0].el.style.props['--md3e-mp'];
  assert.ok(mpBefore, 'Expected first word in line 1 to be sweeping after word 0 start');
  fNow += 8;
  if (typeof fRafCb === 'function') fRafCb();
  assert.equal(fLineLeadIn.__md3eYrcWords[0].el.style.props['--md3e-mp'], mpBefore, 'Expected 60fps word-tick throttle to skip redundant DOM write at +8ms');
  fNow += 40;
  if (typeof fRafCb === 'function') fRafCb();
  assert.notEqual(fLineLeadIn.__md3eYrcWords[0].el.style.props['--md3e-mp'], mpBefore, 'Expected 60fps word-tick throttle to advance sweep cleanly after >= 15ms');

  // Test G: Stale reduxPlaying=false self-healing >= 600ms, progressGetter + progressObs fallback, and corrupt mis-timed zero-grey guard
  let gNow = 2000;
  let gRafCb = null;
  let gObsCb = null;
  let gSnap = { current: 10.20, cacheProgress: 0.4, force: false, playId: 'g_track_1' };
  const gLine = {
    offsetTop: 140,
    offsetHeight: 50,
    classList: makeClassList(['current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    querySelector: (sel) => (sel === 'p' ? { textContent: '魂の在処' } : (sel === '.md3e-yrc-line' ? gLine.appended[0] || null : null)),
    appendChild: function (c) { c.parentNode = gLine; gLine.appended.push(c); return c; },
    removeChild: function (c) { const idx = gLine.appended.indexOf(c); if (idx !== -1) gLine.appended.splice(idx, 1); return c; }
  };
  const gUl = {
    scrollTop: 0,
    clientHeight: 360,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 && gLine.classList.contains('current') ? gLine : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1 || sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('line') !== -1) return [gLine];
      return [];
    },
    scrollTo: () => {}
  };
  const gModProgress = {
    b: () => gSnap,
    e: {
      subscribe: (fn) => { gObsCb = fn; return { unsubscribe: () => {} }; },
      pipe: () => ({})
    },
    d: { subscribe: () => ({}), pipe: () => ({}) }
  };
  const gSandbox = {
    MD3E: {},
    performance: { now: () => gNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? gUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,3000](10000,1000,0)魂の(11000,1000,0)在処',
      addEventListener: () => {},
      webpackJsonp: {
        push: (entry) => {
          const id = entry[0][0];
          const fakeReq = { c: { progMod: { exports: gModProgress } } };
          entry[1][id]({}, {}, fakeReq);
        }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { gRafCb = cb; return 1; },
    cancelAnimationFrame: () => { gRafCb = null; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, gSandbox);
  const LE8 = gSandbox.MD3E.LyricEngine;
  LE8.start();
  assert.equal(LE8.getNativeBridgeMode(), 'progress-stream', 'Expected webpack progressGetter/progressObs discovery without Bridge');
  assert.equal(typeof gObsCb, 'function', 'Expected subscription to progressObs (u)');
  gObsCb(gSnap);
  if (typeof gRafCb === 'function') gRafCb();
  assert.equal(gLine.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected progressObs to drive YRC sweep without Bridge');

  // Stale reduxPlaying=false: pause within <600ms stays paused, genuine advance >30ms after >=600ms self-heals via pollLiveProgressGetter
  LE8.onPlayingStateChange(false);
  gNow += 200;
  gSnap = { current: 10.22, cacheProgress: 0.4, force: false, playId: 'g_track_1' };
  gObsCb(gSnap);
  assert.equal(LE8.isPlaybackRunning(), false, 'Expected <600ms trailing tick to stay paused');
  gNow += 800;
  gSnap = { current: 11.15, cacheProgress: 0.5, force: false, playId: 'g_track_1' };
  gObsCb(gSnap);
  assert.equal(LE8.isPlaybackRunning(), true, 'Expected >=600ms genuine advance >30ms to self-heal stale reduxPlaying=false');

  // Poll fallback advances cleanly when native ticks stop for >350ms
  gNow += 500;
  gSnap = { current: 11.70, cacheProgress: 0.5, force: false, playId: 'g_track_1' };
  if (typeof gRafCb === 'function') gRafCb();
  assert.equal(gLine.__md3eYrcWords[0].el.classList.contains('is-sung'), true, 'Expected pollLiveProgressGetter inside tickWordProgress to advance sung state');

  // Zero-grey safeguard: corrupt YRC line whose words start +5s ahead of live audio drops md3e-has-yrc after >1200ms active
  gSandbox.window.__MD3E_DEMO_YRC__ = '[10000,3000](17000,1000,0)魂の(18000,1000,0)在処';
  gLine.classList.remove('md3e-has-yrc');
  LE8.onLyricDataChange();
  gNow += 1350;
  gSnap = { current: 11.75, cacheProgress: 0.5, force: false, playId: 'g_track_1' };
  gObsCb(gSnap);
  if (typeof gRafCb === 'function') gRafCb();
  assert.equal(gLine.classList.contains('md3e-has-yrc'), false, 'Expected severely mis-timed >1.5s-ahead YRC line after >1.2s active to drop md3e-has-yrc instead of staying grey');

  // Test H: Track-switch metadata isolation, pre-React commit race, transient pause clearing, zero fake drift & in-place <li> reuse
  let hNow = 3000;
  const hRafQueue = [];
  const hReg = {};
  let hMutCb = null;
  const makeHLine = (dtStr, textStr, initCls) => {
    const pNode = { textContent: textStr };
    const liNode = {
      offsetTop: 120,
      offsetHeight: 50,
      isConnected: true,
      _dt: dtStr,
      _p: pNode,
      classList: makeClassList(initCls || []),
      appended: [],
      getAttribute: (a) => (a === 'data-time' ? liNode._dt : null),
      querySelector: (sel) => (sel === 'p' ? pNode : (sel === '.md3e-yrc-line' ? liNode.appended.find((c) => c.className === 'md3e-yrc-line') || null : null)),
      appendChild: function (c) { c.parentNode = liNode; liNode.appended.push(c); return c; },
      removeChild: function (c) { const idx = liNode.appended.indexOf(c); if (idx !== -1) liNode.appended.splice(idx, 1); return c; }
    };
    return liNode;
  };
  let hLines = [makeHLine('42.0', 'Old Song Line', ['current'])];
  const hUl = {
    scrollTop: 0,
    clientHeight: 360,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? hLines.find((l) => l.classList.contains('current')) || null : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1) return hLines.filter((l) => l.classList.contains('md3e-has-yrc'));
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('line') !== -1) return hLines;
      return [];
    },
    scrollTo: () => {}
  };
  const hSandbox = {
    MD3E: {},
    performance: { now: () => hNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? hUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[42000,2000](42000,1000,0)Old(43000,1000,0)Song',
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { hReg[ns + '.' + evt] = fn; }
      }
    },
    MutationObserver: function (cb) {
      this.observe = (target, opts) => {
        if (target === hUl && opts && opts.attributeFilter && opts.attributeFilter.includes('data-time')) {
          hMutCb = cb;
        }
      };
      this.disconnect = () => {};
    },
    requestAnimationFrame: (cb) => { hRafQueue.push(cb); return hRafQueue.length; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, hSandbox);
  const LE9 = hSandbox.MD3E.LyricEngine;
  LE9.start();
  hReg['audioplayer.PlayProgress']('song_A', 42.20);
  hNow += 950; // Simulate 950ms elapsed before user skips to song_B

  // Skip to song_B: onTrackChange + pre-React onLyricDataChange + transient pause + React DOM swap + PlayProgress('song_B', 1.35)
  LE9.onTrackChange('song_B');
  hSandbox.window.__MD3E_DEMO_YRC__ = '[1200,2000](1200,800,0)花びら(2000,1000,0)舞い上がる\n[4000,1500](4000,700,0)打ち(4700,800,0)明けよう';
  LE9.onLyricDataChange(); // Runs while hUl still holds Old Song Line!
  LE9.onPlayingStateChange(1); // Transient loading pause

  const metaLine = makeHLine('0.0', '作词: Goose house', ['current']);
  const songBLine0 = makeHLine('1.2', '花びら舞い上がる空の下', []);
  metaLine.parentElement = hUl;
  songBLine0.parentElement = hUl;
  hLines = [metaLine, songBLine0];
  if (typeof hMutCb === 'function') {
    hMutCb([
      { type: 'attributes', attributeName: 'class', target: metaLine },
      { type: 'childList', target: hUl }
    ]);
  }

  hNow += 40; // <600ms after transient pause!
  hReg['audioplayer.PlayProgress']('song_B', 1.35);
  assert.equal(LE9.isPlaybackRunning(), true, 'Expected PlayProgress on new playId to clear transient loading pause');
  const tAfterSwitch = LE9.getCurrentTimeMs();
  assert.ok(tAfterSwitch >= 1350 && tAfterSwitch < 1500, 'Expected zero fake drift on new track PlayProgress');

  // Drain 2 waves of post-React rAF sync callbacks cleanly without looping on recurring word rAF
  for (let w = 0; w < 2; w++) {
    const batch = hRafQueue.splice(0, hRafQueue.length);
    for (const fn of batch) {
      if (typeof fn === 'function') fn();
    }
  }
  assert.equal(metaLine.classList.contains('md3e-has-yrc'), false, 'Expected metadata line NOT to steal first YRC line');
  assert.equal(songBLine0.classList.contains('md3e-has-yrc'), true, 'Expected first singing line of song_B to hydrate YRC cleanly');
  assert.equal(songBLine0.classList.contains('current'), true, 'Expected first singing line of song_B to become .current');
  assert.equal(songBLine0.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected first word of first line after track switch to start sweeping immediately');

  // Verify in-place <li> reuse invalidates via __md3eYrcLineKey even with identical activeYrcSig
  songBLine0._dt = '4.0';
  songBLine0._p.textContent = '打ち明けよう';
  songBLine0.classList.remove('current');
  songBLine0.__md3eYrcStartMs = undefined;
  hLines = [songBLine0];
  LE9.onLyricDataChange();
  assert.equal(songBLine0.__md3eYrcWords[0].el.textContent, '打ち', 'Expected in-place <li> reuse to re-hydrate new words via __md3eYrcLineKey');

  // Verify rapid Vinyl toggle cycle preserves hydrated YRC without re-stripping and resumes word ticks cleanly
  const songBYrcSaved = hSandbox.window.__MD3E_DEMO_YRC__;
  const firstWordSpanRef = songBLine0.__md3eYrcWords[0].el;
  LE9.onVinylOpening();
  assert.equal(hUl.__md3eHydratedCount, 1, 'Expected __md3eHydratedCount fast-path cache to be populated');
  hSandbox.document.body.classList.remove('md3e-vinyl-open');
  hSandbox.window.__MD3E_DEMO_YRC__ = '';
  LE9.onVinylClosing();
  LE9.scanNow(); // Closing with transient empty YRC must NOT strip or wipe parsed YRC cache
  assert.equal(songBLine0.classList.contains('md3e-has-yrc'), true, 'Expected rapid close not to strip hydrated YRC');
  assert.equal(songBLine0.__md3eYrcWords[0].el, firstWordSpanRef, 'Expected closing scan not to rebuild word spans');

  hSandbox.document.body.classList.add('md3e-vinyl-open');
  hSandbox.window.__MD3E_DEMO_YRC__ = songBYrcSaved;
  hNow += 220;
  LE9.onVinylOpening();
  assert.equal(songBLine0.__md3eYrcWords[0].el, firstWordSpanRef, 'Expected rapid reopen on same ul to hit O(1) fast path without re-hydrating DOM spans');
  hReg['audioplayer.PlayProgress']('song_B', 4.35);
  for (let w = 0; w < 2; w++) {
    const batch = hRafQueue.splice(0, hRafQueue.length);
    for (const fn of batch) {
      if (typeof fn === 'function') fn();
    }
  }
  assert.equal(songBLine0.__md3eYrcWords[0].el.classList.contains('is-singing') || songBLine0.__md3eYrcWords[0].el.classList.contains('is-sung'), true, 'Expected word animation to resume immediately after rapid reopen without stalling');

  // Verify async remount watch: onVinylOpening when ul has 0 lines waits and hydrates when lines arrive
  hLines = [];
  songBLine0.classList.remove('md3e-has-yrc');
  songBLine0.__md3eYrcSig = '';
  songBLine0.__md3eYrcWords = null;
  hUl.__md3eHydratedSig = '';
  hUl.__md3eHydratedCount = 0;
  LE9.onVinylClosing();
  hNow += 120;
  LE9.onVinylOpening();
  assert.ok(hRafQueue.length >= 1, 'Expected watchForLyricMount() to schedule rAF polling when lyric lines are not yet mounted');
  hLines = [songBLine0];
  hNow += 32;
  for (let w = 0; w < 3; w++) {
    const batch = hRafQueue.splice(0, hRafQueue.length);
    for (const fn of batch) {
      if (typeof fn === 'function') fn();
    }
  }
  assert.equal(songBLine0.classList.contains('md3e-has-yrc'), true, 'Expected watchForLyricMount() to hydrate async-mounted lyric lines once available');

  // Verify stale previous-track tail PlayProgress is rejected after onTrackChange without poisoning new clock
  LE9.onTrackChange('song_C');
  hReg['audioplayer.PlayProgress']('song_B', 184.2);
  assert.ok(LE9.getCurrentTimeMs() < 1000, 'Expected stale song_B tail packet (184.2s) after track switch to be rejected cleanly');
  hSandbox.window.__MD3E_DEMO_YRC__ = '[1000,2000](1000,800,0)Brand(1800,1000,0)New';
  songBLine0._dt = '1.0';
  songBLine0._p.textContent = 'BrandNew';
  hUl.scrollHeight = 1200;
  hUl.scrollTop = 260;
  LE9.onLyricDataChange();
  hReg['audioplayer.PlayProgress']('song_C', 1.25);
  assert.equal(songBLine0.classList.contains('md3e-has-yrc'), true, 'Expected song_C first line to hydrate immediately after rejecting stale song_B tail');
  assert.equal(songBLine0.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected song_C first word to sweep cleanly after stale tail rejection');

  // Verify scrollHeight drift guard recenters active line when translation / font size changes ul height
  hUl.__md3eLastScrollHeight = 1200;
  hUl.scrollHeight = 1520;
  hUl.scrollTop = 400; // shifted off center (offsetTop=120, offsetHeight=50, clientHeight=360 => center target = 0)
  hNow += 280;
  hReg['audioplayer.PlayProgress']('song_C', 1.45);
  for (let w = 0; w < 2; w++) {
    const batch = hRafQueue.splice(0, hRafQueue.length);
    for (const fn of batch) {
      if (typeof fn === 'function') fn();
    }
  }
  assert.equal(hUl.scrollTop, 15, 'Expected self-heal scrollHeight drift guard to recenter knocked-off lyric scrollTop');

  // Verify user lyric offset (+0.5s / -0.5s) shifts both LRC & YRC without mutating DOM data-time AND when DOM data-time shifts
  let mockAsyncLyric = {
    currentUsedLyric: 'lrc',
    offset: 0,
    yrcInfo: { yrc: '[1000,1500](1000,700,0)First(1700,800,0)Line\n[4000,2000](4000,1000,0)Second(5000,1000,0)Line' }
  };
  hSandbox.MD3E.MotionEngine = {
    getReduxStore: () => ({ getState: () => ({ 'async:lyric': mockAsyncLyric }) })
  };
  LE9.onTrackChange('song_D');
  hSandbox.window.__MD3E_DEMO_YRC__ = '';
  const lineD0 = makeHLine('1.0', 'FirstLine', ['current']);
  const lineD1 = makeHLine('4.0', 'SecondLine', []);
  lineD0.parentElement = hUl;
  lineD1.parentElement = hUl;
  hLines = [lineD0, lineD1];
  LE9.onLyricDataChange();
  hNow += 300;
  hReg['audioplayer.PlayProgress']('song_D', 3.55); // 3550 + 180 = 3730 < 4000 -> lineD0 still current
  for (let w = 0; w < 2; w++) {
    const batch = hRafQueue.splice(0, hRafQueue.length);
    for (const fn of batch) {
      if (typeof fn === 'function') fn();
    }
  }
  assert.equal(lineD0.classList.contains('current'), true, 'Expected lineD0 active at 3.55s before +0.5s offset');
  assert.equal(lineD1.classList.contains('current'), false, 'Expected lineD1 inactive at 3.55s before +0.5s offset');

  // Case 1: User clicks +0.5s (Redux updates async:lyric.offset to 500ms without mutating data-time)
  mockAsyncLyric.offset = 500;
  LE9.onLyricDataChange();
  assert.equal(lineD1.classList.contains('current'), true, 'Expected +0.5s offset to advance lineD1 to .current at 3.55s');
  assert.equal(lineD1.__md3eYrcWords[0].el.classList.contains('is-singing'), true, 'Expected +0.5s offset to start sweeping lineD1 YRC word immediately');

  // User clicks -0.5s twice (net -0.5s) at 4.10s -> 4100 - 500 + 180 = 3780 < 4000 -> falls back to lineD0
  mockAsyncLyric.offset = -500;
  hNow += 100;
  hReg['audioplayer.PlayProgress']('song_D', 4.10);
  LE9.onLyricDataChange();
  assert.equal(lineD0.classList.contains('current'), true, 'Expected -0.5s offset at 4.10s to delay lineD1 and keep lineD0 current');
  assert.equal(lineD1.classList.contains('current'), false, 'Expected -0.5s offset at 4.10s not to activate lineD1 yet');

  // Case 2: NCM shifts DOM data-time by -0.5s alongside offset = +0.5s (must shift YRC timestamps once, zero double shift)
  mockAsyncLyric.offset = 500;
  lineD0._dt = '0.5';
  lineD1._dt = '3.5';
  hNow += 100;
  hReg['audioplayer.PlayProgress']('song_D', 3.05); // 3050 + 180 = 3230 < 3500 -> still lineD0 (proves zero double shift)
  LE9.onLyricDataChange();
  assert.equal(lineD1.__md3eYrcStartMs, 3500, 'Expected DOM-shifted +0.5s offset to shift lineD1 YRC start to 3500ms');
  assert.equal(lineD1.__md3eYrcWords[0].startMs, 3500, 'Expected DOM-shifted +0.5s offset to shift lineD1 first YRC word start to 3500ms');
  assert.equal(lineD0.classList.contains('current'), true, 'Expected zero double-shift so lineD1 does not activate early at 3.05s');

  // Test K: Monotonic forward hysteresis, clock-driven scroll even when .current arrives externally, and click non-blocking scroll
  let kNow = 4000;
  const kReg = {};
  const kListeners = {};
  const makeKLine = (dtStr, topPx) => ({
    offsetTop: topPx,
    offsetHeight: 60,
    isConnected: true,
    classList: makeClassList(topPx === 200 ? ['current'] : []),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? dtStr : null),
    querySelector: (sel) => (sel === 'p' ? { textContent: 'Line ' + dtStr } : null),
    appendChild: function (c) { c.parentNode = this; this.appended.push(c); return c; }
  });
  const lineK0 = makeKLine('1.0', 200);
  const lineK1 = makeKLine('5.0', 420);
  const lineK2 = makeKLine('10.0', 640);
  const kLines = [lineK0, lineK1, lineK2];
  lineK0.parentElement = null;
  lineK1.parentElement = null;
  lineK2.parentElement = null;
  const kUl = {
    scrollTop: 50,
    clientHeight: 360,
    clientWidth: 500,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: (evt, fn) => { kListeners[evt] = fn; },
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? kLines.find((l) => l.classList.contains('current')) || null : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('line') !== -1) return kLines;
      return [];
    },
    scrollTo: () => {}
  };
  lineK0.parentElement = kUl;
  lineK1.parentElement = kUl;
  lineK2.parentElement = kUl;
  const kSandbox = {
    MD3E: {},
    performance: { now: () => kNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? kUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '',
      addEventListener: () => {},
      legacyNativeCmder: {
        appendRegisterCall: (evt, ns, fn) => { kReg[ns + '.' + evt] = fn; }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, kSandbox);
  const LEK = kSandbox.MD3E.LyricEngine;
  LEK.start();

  // Advance to lineK1 (5.0s) after React externally toggles .current early -> scroll STILL runs
  lineK0.classList.remove('current');
  lineK1.classList.add('current');
  kNow += 100;
  kReg['audioplayer.PlayProgress']('k_song', 5.05);
  LEK.syncActiveLineFromClock(kUl, { instant: true });
  assert.equal(lineK1.classList.contains('md3e-active'), true, 'Expected lineK1 to gain authoritative .md3e-active');
  assert.equal(kUl.__md3eLastScrolledLineEl, lineK1, 'Expected auto-scroll to run even if .current arrived externally beforehand');
  assert.ok(kUl.scrollTop > 200, 'Expected kUl.scrollTop to center lineK1 (420 + 30 - 137 = 313)');

  // Extrapolation backward jitter (-150ms -> 4850 < 5000) holds lineK1 monotonically
  kNow += 50;
  kReg['audioplayer.PlayProgress']('k_song', 4.70); // 4700 + 180 = 4880ms -> diff 120ms < 500ms
  LEK.syncActiveLineFromClock(kUl);
  assert.equal(lineK1.classList.contains('md3e-active'), true, 'Expected forward hysteresis to hold lineK1 during small clock jitter');

  // Real backward seek (-800ms -> 4.0s -> 4180 < 5000 by 820ms > 500ms) jumps back cleanly to lineK0
  kNow += 50;
  kReg['audioplayer.PlayProgress']('k_song', 4.00);
  LEK.syncActiveLineFromClock(kUl, { instant: true });
  assert.equal(lineK0.classList.contains('md3e-active'), true, 'Expected real backward seek >= 500ms to jump back to lineK0');

  // Clicking inside lyrics (pointerdown with offsetX < clientWidth) must NOT block subsequent auto-scroll
  if (typeof kListeners.pointerdown === 'function') {
    kListeners.pointerdown({ offsetX: 180, target: lineK1 });
  }
  kNow += 100;
  kReg['audioplayer.PlayProgress']('k_song', 10.10);
  LEK.syncActiveLineFromClock(kUl, { instant: true });
  assert.equal(lineK2.classList.contains('md3e-active'), true, 'Expected lineK2 to become active after normal lyric click');
  assert.equal(kUl.__md3eLastScrolledLineEl, lineK2, 'Expected auto-scroll to keep working after normal pointerdown inside ul');
  assert.ok(kUl.scrollTop > 450, 'Expected kUl.scrollTop to advance to center lineK2');

  // Test L: React className wipe resilience (data-md3e-active + syncActiveLineFromClock class repair)
  const makeReactLine = (sec, activeInit) => {
    const attrs = { 'data-time': String(sec) };
    const cls = makeClassList(activeInit ? ['line', 'current'] : ['line']);
    return {
      offsetTop: sec * 40,
      offsetHeight: 50,
      classList: cls,
      getAttribute: (a) => (Object.prototype.hasOwnProperty.call(attrs, a) ? attrs[a] : null),
      setAttribute: (a, v) => { attrs[a] = String(v); },
      removeAttribute: (a) => { delete attrs[a]; },
      querySelector: () => null
    };
  };
  const rLine0 = makeReactLine(1, true);
  const rLine1 = makeReactLine(5, false);
  const rLines = [rLine0, rLine1];
  const rReg = {};
  const rUl = {
    scrollTop: 0,
    clientHeight: 380,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? rLines.find((l) => l.classList.contains('current')) || null : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('line') !== -1) return rLines;
      return [];
    },
    scrollTo: () => {}
  };
  rLine0.parentElement = rUl;
  rLine1.parentElement = rUl;
  const rSandbox = {
    MD3E: {},
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? rUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '',
      addEventListener: () => {},
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { rReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, rSandbox);
  const LER = rSandbox.MD3E.LyricEngine;
  LER.start();
  rReg['audioplayer.PlayProgress']('r_song', 5.05);
  LER.syncActiveLineFromClock(rUl, { instant: true });
  assert.equal(rLine1.classList.contains('md3e-active'), true);
  assert.equal(rLine1.getAttribute('data-md3e-active'), '1', 'Expected data-md3e-active="1" on active line');
  assert.equal(rLine0.getAttribute('data-md3e-near'), '1', 'Expected data-md3e-near="1" on adjacent line');

  // Simulate React overwriting className (strips .md3e-active and .md3e-near-1 while leaving .current)
  rLine1.classList.remove('md3e-active');
  rLine0.classList.remove('md3e-near-1');
  assert.equal(rLine1.getAttribute('data-md3e-active'), '1', 'Expected data-md3e-active="1" to survive React className wipe');
  assert.equal(rLine0.getAttribute('data-md3e-near'), '1', 'Expected data-md3e-near="1" to survive React className wipe');
  LER.syncActiveLineFromClock(rUl, { instant: false });
  assert.equal(rLine1.classList.contains('md3e-active'), true, 'Expected syncActiveLineFromClock to repair stripped .md3e-active');
  assert.equal(rLine0.classList.contains('md3e-near-1'), true, 'Expected updateLineFocusClasses to repair stripped .md3e-near-1');

  // Test M: Zero-paint WAAPI dual-layer counter-translating YRC word sweep (start/pause/resume/cleanup)
  let mNow = 5000;
  let mRafCb = null;
  const makeWaapiSpan = () => {
    const cls = makeClassList();
    const attrs = {};
    const props = {};
    const children = [];
    const anims = [];
    const node = {
      className: '',
      textContent: '',
      parentNode: null,
      children,
      classList: cls,
      style: {
        props,
        setProperty: (k, v) => { props[k] = v; },
        removeProperty: (k) => { delete props[k]; },
        transform: ''
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      appendChild: (c) => { c.parentNode = node; children.push(c); return c; },
      removeChild: (c) => {
        const idx = children.indexOf(c);
        if (idx !== -1) children.splice(idx, 1);
        c.parentNode = null;
        return c;
      },
      animate: (keyframes, opts) => {
        const anim = {
          keyframes,
          opts,
          currentTime: 0,
          playState: 'running',
          cancelled: false,
          pause: function () { this.playState = 'paused'; },
          play: function () { this.playState = 'running'; },
          cancel: function () { this.cancelled = true; this.playState = 'idle'; }
        };
        anims.push(anim);
        return anim;
      },
      _anims: anims
    };
    return node;
  };
  const mLine = {
    offsetTop: 120,
    offsetHeight: 52,
    isConnected: true,
    classList: makeClassList(['line', 'current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: '星屑のメロディ' };
      if (sel === '.md3e-yrc-line') return mLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = mLine; mLine.appended.push(c); return c; },
    removeChild: function (c) { const idx = mLine.appended.indexOf(c); if (idx !== -1) mLine.appended.splice(idx, 1); return c; }
  };
  const mUl = {
    scrollTop: 0,
    clientHeight: 380,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? mLine : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('has-yrc') !== -1) return mLine.classList.contains('md3e-has-yrc') ? [mLine] : [];
      if (sel.indexOf('line') !== -1) return [mLine];
      return [];
    },
    scrollTo: () => {}
  };
  mLine.parentElement = mUl;
  const mReg = {};
  const mSandbox = {
    MD3E: {},
    performance: { now: () => mNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-perf-boost', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeWaapiSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? mUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,2000](10000,800,0)星屑の(10800,1200,0)メロディ',
      addEventListener: () => {},
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { mReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { mRafCb = cb; return 1; },
    cancelAnimationFrame: () => { mRafCb = null; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, mSandbox);
  const LEM = mSandbox.MD3E.LyricEngine;
  LEM.start();
  mReg['audioplayer.PlayProgress']('m_track', 10.29); // 10290 + 110 (WORD_LEAD_MS) = 10400 -> 400ms into first 800ms word
  if (typeof mRafCb === 'function') mRafCb();
  const mWord0 = mLine.__md3eYrcWords[0];
  assert.equal(mWord0.el.classList.contains('is-singing'), true, 'Expected Test M word 0 to be singing');
  assert.equal(mWord0.el.classList.contains('md3e-waapi-sweep'), true, 'Expected Test M word 0 to use WAAPI sweep');
  assert.equal(mWord0.el.style.props['--md3e-mp'], undefined, 'Expected WAAPI sweep not to set main-thread --md3e-mp mask position');
  assert.ok(mWord0.clipEl && mWord0.fillEl && mWord0.clipEl.children[0] === mWord0.fillEl, 'Expected .md3e-yrc-clip > .md3e-yrc-fill pair');
  assert.equal(mWord0.clipAnim.keyframes[0].transform, 'translate3d(-100%, 0, 0)');
  assert.equal(mWord0.fillAnim.keyframes[0].transform, 'translate3d(100%, 0, 0)');
  assert.ok(mWord0.clipAnim.currentTime >= 350 && mWord0.clipAnim.currentTime <= 450, 'Expected WAAPI currentTime to align mid-word elapsed ms');

  // Pause must immediately pause both clip and fill animations
  LEM.onPlayingStateChange(false);
  assert.equal(mWord0.clipAnim.playState, 'paused', 'Expected pause to pause clip WAAPI animation');
  assert.equal(mWord0.fillAnim.playState, 'paused', 'Expected pause to pause fill WAAPI animation');

  // Resume + advance past word 0 endMs stops animations cleanly and marks .is-sung (keeping pooled DOM span until line exit)
  mNow += 20;
  LEM.onPlayingStateChange(true);
  mNow += 500;
  mReg['audioplayer.PlayProgress']('m_track', 10.95);
  assert.equal(mWord0.el.classList.contains('is-sung'), true, 'Expected Test M word 0 to transition cleanly to .is-sung');
  assert.equal(mWord0.el.classList.contains('md3e-waapi-sweep'), false, 'Expected Test M word 0 to remove md3e-waapi-sweep on finish');
  assert.equal(mWord0.clipAnim, null, 'Expected Test M word 0 to cancel clipAnim on finish');
  assert.equal(mWord0.el.children.length, 1, 'Expected line-scoped .md3e-yrc-clip span to remain pooled while line is active');

  // Song change strips old YRC host and cleanly detaches pooled spans
  mSandbox.window.__MD3E_DEMO_YRC__ = '[20000,1000](20000,500,0)新曲';
  LEM.onTrackChange('m_track_2');
  LEM.onLyricDataChange();
  assert.equal(mWord0.el.children.length, 0, 'Expected pooled .md3e-yrc-clip span to detach on line reset/track change');

  // Test N: Cold-start paused vinyl stage must NOT twitch YRC glow or run playback loop
  let nNow = 8000;
  const nRafCbs = [];
  let nSnap = { current: 10.29, cacheProgress: 0.4, force: false, playId: 'n_track_1' };
  const nLine = {
    offsetTop: 120,
    offsetHeight: 52,
    isConnected: true,
    classList: makeClassList(['line', 'current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: '冷啟動歌詞' };
      if (sel === '.md3e-yrc-line') return nLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = nLine; nLine.appended.push(c); return c; },
    removeChild: function (c) { const idx = nLine.appended.indexOf(c); if (idx !== -1) nLine.appended.splice(idx, 1); return c; }
  };
  const nUl = {
    scrollTop: 0,
    clientHeight: 380,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? nLine : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1 || sel.indexOf('has-yrc') !== -1) return [];
      if (sel.indexOf('line') !== -1) return [nLine];
      return [];
    },
    scrollTo: () => {}
  };
  nLine.parentElement = nUl;
  const nSandbox = {
    MD3E: {
      MotionEngine: {
        getReduxStore: () => ({ getState: () => ({ playing: { playingState: 1 } }) }) // 1 = Paused in NCM
      }
    },
    performance: { now: () => nNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-perf-boost']) },
      createElement: (tag) => (tag === 'span' ? makeWaapiSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? nUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,2000](10000,800,0)冷啟動(10800,1200,0)歌詞',
      addEventListener: () => {},
      webpackJsonp: {
        push: (entry) => {
          const id = entry[0][0];
          entry[1][id]({}, {}, { c: { progMod: { exports: { b: () => nSnap } } } });
        }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { nRafCbs.push(cb); return nRafCbs.length; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, nSandbox);
  const LEN = nSandbox.MD3E.LyricEngine;
  LEN.start();
  LEN.onVinylOpening();
  const nWord0 = nLine.__md3eYrcWords[0];
  assert.equal(LEN.isPlaybackRunning(), false, 'Expected cold-start paused redux state to keep isPlaybackRunning() === false');
  assert.ok(nWord0.clipAnim && nWord0.clipAnim.playState === 'paused', 'Expected cold-start paused YRC sweep animation to start in paused state');
  const frozenTimeBefore = nWord0.clipAnim.currentTime;
  nNow += 200;
  LEN.scanNow();
  while (nRafCbs.length > 0) {
    const fn = nRafCbs.shift();
    if (typeof fn === 'function') fn();
  }
  assert.equal(LEN.isPlaybackRunning(), false, 'Expected repeated cold-start poll while paused NOT to flip playing to true');
  assert.equal(nWord0.clipAnim.playState, 'paused', 'Expected YRC animation to remain paused without twitch');
  assert.equal(nWord0.clipAnim.currentTime, frozenTimeBefore, 'Expected YRC sweep position to stay frozen with zero jitter');
  assert.equal(nRafCbs.length, 0, 'Expected zero recurring word-loop rAF frames rescheduled while paused');

  // Test O: StallAndFlickerGuards (dual-hook playId alternation, expired trackSwitchPending, silent clock handoff, React class wipe repair)
  let oNow = 10000;
  const oReg = {};
  const makeOLine = (dtStr, topPx, text, initCurrent) => {
    const attrs = { 'data-time': dtStr };
    return {
      offsetTop: topPx,
      offsetHeight: 52,
      isConnected: true,
      classList: makeClassList(initCurrent ? ['line', 'current'] : ['line']),
      appended: [],
      getAttribute: (a) => (Object.prototype.hasOwnProperty.call(attrs, a) ? attrs[a] : null),
      setAttribute: (a, v) => { attrs[a] = String(v); },
      removeAttribute: (a) => { delete attrs[a]; },
      querySelector: function (sel) {
        if (sel === 'p') return { textContent: text };
        if (sel === '.md3e-yrc-line') return this.appended.find((c) => c.className === 'md3e-yrc-line') || null;
        return null;
      },
      appendChild: function (c) { c.parentNode = this; this.appended.push(c); return c; },
      removeChild: function (c) { const idx = this.appended.indexOf(c); if (idx !== -1) this.appended.splice(idx, 1); return c; }
    };
  };
  const oLine0 = makeOLine('10.0', 120, '星屑のメロディ', true);
  const oLine1 = makeOLine('20.0', 220, '夜の光', false);
  const oLines = [oLine0, oLine1];
  const oUl = {
    scrollTop: 0,
    clientHeight: 380,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? (oLines.find((l) => l.classList.contains('current')) || null) : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1) return oLines.filter((l) => l.classList.contains('md3e-has-yrc') || l.getAttribute('data-md3e-has-yrc') === '1');
      if (sel.indexOf('line') !== -1) return oLines;
      return [];
    },
    scrollTo: () => {}
  };
  oLine0.parentElement = oUl;
  oLine1.parentElement = oUl;
  const oSandbox = {
    MD3E: {},
    performance: { now: () => oNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-perf-boost', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeWaapiSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? oUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,3000](10000,1500,0)星屑の(11500,1500,0)メロディ\n[20000,2000](20000,2000,0)夜の光',
      addEventListener: () => {},
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { oReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, oSandbox);
  const LEO = oSandbox.MD3E.LyricEngine;
  LEO.start();
  assert.equal(oLine0.getAttribute('data-md3e-has-yrc'), '1', 'Expected Test O hydrated line to carry React-immune data-md3e-has-yrc="1"');

  // 1) Alternating playId strings on continuous progress ticks must NOT clear word states
  oReg['audioplayer.PlayProgress']('pid_format_A', 10.60);
  const oWord0 = oLine0.__md3eYrcWords[0];
  assert.equal(oWord0.el.classList.contains('is-singing'), true);
  oNow += 300;
  oReg['audioplayer.PlayProgress']('pid_format_B', 10.90);
  assert.equal(oWord0.el.classList.contains('is-singing'), true, 'Expected alternating playId during continuous progress NOT to reset YRC singing state');
  oNow += 700;
  oReg['audioplayer.PlayProgress']('pid_format_A', 11.60);
  assert.equal(oWord0.el.classList.contains('is-sung'), true, 'Expected alternating playId NOT to interrupt advancing word to .is-sung');

  // 2) React wiping className on active line preserves data-md3e-has-yrc & restores .md3e-has-yrc on sync
  oLine0.classList.remove('md3e-has-yrc');
  assert.equal(oLine0.getAttribute('data-md3e-has-yrc'), '1');
  LEO.syncActiveLineFromClock(oUl, { checkStray: true });
  assert.equal(oLine0.classList.contains('md3e-has-yrc'), true, 'Expected syncActiveLineFromClock to repair React-wiped .md3e-has-yrc');

  // 3) Expired trackSwitchPending (>1800ms) must clear cleanly and accept matching playId packets
  LEO.onTrackChange('o_track_2');
  oNow += 2200;
  oReg['audioplayer.PlayProgress']('pid_format_A', 10.50);
  assert.equal(LEO.isLiveClockActive(), true, 'Expected expired trackSwitchPending not to deadlock progress events');

  // 4) Silent native progress stream (>1800ms) cleanly relinquishes md3e-clock-driven authority to NCM .current
  assert.equal(oUl.classList.contains('md3e-clock-driven'), true);
  oNow += 2000;
  oLine0.classList.remove('current');
  oLine1.classList.add('current');
  const silentSync = LEO.syncActiveLineFromClock(oUl);
  assert.equal(silentSync, false, 'Expected expired live clock not to fight NCM .current line');
  assert.equal(oUl.classList.contains('md3e-clock-driven'), false, 'Expected md3e-clock-driven to clear cleanly when native progress stream goes silent');

  // 5) React className wipe on ul preserves data-md3e-positioned="1" and track-switch replacement ul is immediately revealed
  const oUlAttrs = {};
  oUl.setAttribute = (a, v) => { oUlAttrs[a] = String(v); };
  oUl.getAttribute = (a) => (Object.prototype.hasOwnProperty.call(oUlAttrs, a) ? oUlAttrs[a] : null);
  LEO.restoreLyricInstant(oUl);
  assert.equal(oUl.classList.contains('md3e-lyric-positioned'), true);
  assert.equal(oUl.getAttribute('data-md3e-positioned'), '1');
  oUl.classList.remove('md3e-lyric-positioned');
  assert.equal(oUl.getAttribute('data-md3e-positioned'), '1', 'Expected React className wipe on ul to keep data-md3e-positioned="1"');

  const freshUlAttrs = {};
  const freshLine0 = makeOLine('1.0', 320, '新歌第一行', true);
  const freshUl = {
    scrollTop: 0,
    clientHeight: 380,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    setAttribute: (a, v) => { freshUlAttrs[a] = String(v); },
    getAttribute: (a) => (Object.prototype.hasOwnProperty.call(freshUlAttrs, a) ? freshUlAttrs[a] : null),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? freshLine0 : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1) return [];
      if (sel.indexOf('line') !== -1) return [freshLine0];
      return [];
    },
    scrollTo: () => {}
  };
  freshLine0.parentElement = freshUl;
  oSandbox.document.getElementById = (id) => (id === 'mod_pc_lyric_record' ? freshUl : null);
  oSandbox.window.__MD3E_DEMO_YRC__ = '[1000,1500](1000,700,0)新歌(1700,800,0)第一行';
  LEO.onTrackChange('o_track_3');
  LEO.onLyricDataChange();
  assert.equal(freshUl.classList.contains('md3e-lyric-positioned'), true, 'Expected newly mounted track-switch ul to receive .md3e-lyric-positioned immediately');
  assert.equal(freshUl.getAttribute('data-md3e-positioned'), '1', 'Expected newly mounted track-switch ul to receive data-md3e-positioned="1"');
  const expectedTrackSwitchTop = Math.round(320 + 26 - 380 * 0.36);
  assert.equal(freshUl.scrollTop, expectedTrackSwitchTop, 'Expected newly switched track first line to snap immediately to 36% focal anchor without starting low');

  // 6) Premature stray .current on k+1 must NOT trigger re-glide/scroll when k is already active & scrolled
  const eolLine0 = makeOLine('10.0', 220, '星屑のメロディ', true);
  const eolLine1 = makeOLine('13.5', 300, '夜の光', false);
  const eolLines = [eolLine0, eolLine1];
  let eolGlideCalls = 0;
  let eolNativeScrollTop = 0;
  const eolUlAttrs = {};
  const eolUl = {
    clientHeight: 380,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(),
    setAttribute: (a, v) => { eolUlAttrs[a] = String(v); },
    getAttribute: (a) => (Object.prototype.hasOwnProperty.call(eolUlAttrs, a) ? eolUlAttrs[a] : null),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? (eolLines.find((l) => l.classList.contains('current')) || null) : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('has-yrc') !== -1) return eolLines.filter((l) => l.classList.contains('md3e-has-yrc') || l.getAttribute('data-md3e-has-yrc') === '1');
      if (sel.indexOf('line') !== -1) return eolLines;
      return [];
    },
    scrollTo: () => {}
  };
  Object.defineProperty(eolUl, 'scrollTop', {
    configurable: true,
    get: () => eolNativeScrollTop,
    set: (v) => { eolNativeScrollTop = v; }
  });
  eolLine0.parentElement = eolUl;
  eolLine1.parentElement = eolUl;
  oSandbox.document.getElementById = (id) => (id === 'mod_pc_lyric_record' ? eolUl : null);
  oSandbox.window.__MD3E_DEMO_YRC__ = '[10000,3000](10000,1500,0)星屑の(11500,1500,0)メロディ\n[13500,2000](13500,2000,0)夜の光';
  LEO.onTrackChange('o_track_4');
  LEO.onLyricDataChange();
  oNow += 2000; // exceed 1100ms vinylOpenedAt & trackSwitch window
  oReg['audioplayer.PlayProgress']('pid_format_E', 10.60);
  const origEolGlide = eolUl.__md3eGlideTo;
  eolUl.__md3eGlideTo = (...args) => {
    eolGlideCalls++;
    return origEolGlide ? origEolGlide.apply(eolUl, args) : undefined;
  };
  const settledTop = eolUl.scrollTop;
  eolLine0.classList.remove('current');
  eolLine1.classList.add('current');
  LEO.syncActiveLineFromClock(eolUl, { instant: false, checkStray: true });
  assert.equal(eolLine1.classList.contains('current'), false, 'Expected stray .current on next line to be stripped while clock remains on k');
  assert.equal(eolLine0.classList.contains('current'), true, 'Expected active line k to keep .current');
  assert.equal(eolGlideCalls, 0, 'Expected stray .current cleanup on active line k NOT to re-trigger scroll glide');
  assert.equal(eolUl.scrollTop, settledTop, 'Expected scrollTop to remain completely stable during stray .current cleanup');

  // 7) NCM ul.scrollTo() pre-scroll at line end must NOT jump scrollTop when live clock already centered activeLineEl
  eolNativeScrollTop += 30; // simulate small subpixel/layout drift (>24px) that old scrollTo interceptor would snap
  const beforeNcmScroll = eolUl.scrollTop;
  eolUl.scrollTo({ top: 999 });
  assert.equal(eolUl.scrollTop, beforeNcmScroll, 'Expected NCM ul.scrollTo during active live clock NOT to snap scrollTop when activeLineEl is already scrolled');
  eolNativeScrollTop = settledTop;

  // 8) End-of-line backward PlayProgress jitter keeps final .is-sung word & WAAPI sweep monotonic, while large real seek resets
  oNow += 2500;
  oReg['audioplayer.PlayProgress']('pid_format_E', 13.10); // past eolLine0 word1 endMs (13000) -> all sung
  const eolWord1 = eolLine0.__md3eYrcWords[1];
  assert.equal(eolWord1.el.classList.contains('is-sung'), true, 'Expected final word of line to be .is-sung at 13.10s');
  oNow += 100;
  oReg['audioplayer.PlayProgress']('pid_format_E', 12.98); // -120ms backward jitter right before next line
  assert.equal(eolWord1.el.classList.contains('is-sung'), true, 'Expected small -120ms backward progress jitter NOT to revert final .is-sung word');
  // Mid-word WAAPI sweep jitter check (seek back >450ms to 12.10s, advance WAAPI clipAnim.currentTime, then inject -90ms jitter)
  oNow += 100;
  oReg['audioplayer.PlayProgress']('pid_format_E', 12.10);
  assert.equal(eolWord1.el.classList.contains('is-singing'), true, 'Expected real -880ms seek back into word1 to restore .is-singing');
  assert.ok(eolWord1.clipAnim, 'Expected WAAPI clipAnim on singing word1');
  eolWord1.clipAnim.currentTime = 700;
  oNow += 100;
  oReg['audioplayer.PlayProgress']('pid_format_E', 12.05); // elapsed=550ms, drift=550-700=-150ms (within -180ms guard)
  assert.equal(eolWord1.clipAnim.currentTime, 700, 'Expected small backward jitter NOT to snap WAAPI clipAnim.currentTime backward');

  // 9) Advancing to next line immediately clears leaving line's singing/WAAPI sweep state so last word dims cleanly
  assert.equal(eolWord1.el.classList.contains('is-singing'), true);
  assert.equal(eolWord1.el.classList.contains('md3e-waapi-sweep'), true);
  assert.ok(eolWord1.clipAnim, 'Expected leaving line last word to have active clipAnim right before switch');
  oNow += 1550;
  oReg['audioplayer.PlayProgress']('pid_format_E', 13.60); // past eolLine1 startMs (13500)
  assert.equal(eolLine1.classList.contains('md3e-active'), true, 'Expected next line eolLine1 to become active at 13.60s');
  assert.equal(eolLine0.classList.contains('md3e-active'), false, 'Expected previous line eolLine0 to lose .md3e-active immediately');
  assert.equal(eolWord1.el.classList.contains('is-singing'), false, 'Expected previous line final word to clear .is-singing synchronously on line advance');
  assert.equal(eolWord1.el.classList.contains('md3e-waapi-sweep'), false, 'Expected previous line final word to clear .md3e-waapi-sweep synchronously on line advance');
  assert.equal(eolWord1.clipAnim, null, 'Expected previous line final word clipAnim to cancel synchronously on line advance');

  // 10) AMLL TTML Parser (duet agents + inter-span whitespace + x-bg word timings + x-translation + x-roman) + Romaji LRC/YRC
  const sampleTtml =
    '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">' +
      '<head><metadata><ttm:agent type="person" xml:id="v1"/><ttm:agent type="other" xml:id="v2"/></metadata></head>' +
      '<body><div>' +
        '<p begin="00:05.100" end="00:08.900" ttm:agent="v1">' +
          '<span begin="00:05.100" end="00:05.400">To</span> <span begin="00:05.400" end="00:05.700">the</span> <span begin="00:05.700" end="00:06.200">bride</span>' +
          '<span ttm:role="x-bg" begin="00:06.300" end="00:07.600">(<span begin="00:06.350" end="00:06.700">To</span> <span begin="00:06.700" end="00:07.000">the</span> <span begin="00:07.000" end="00:07.500">bride</span>)<span ttm:role="x-translation" xml:lang="zh-CN">敬新娘</span></span>' +
          '<span ttm:role="x-roman" xml:lang="ja-Latn">tu ze buraido</span>' +
          '<span ttm:role="x-translation" xml:lang="zh-CN">给新娘</span>' +
        '</p>' +
        '<p begin="00:09.000" end="00:11.500" ttm:agent="v2">' +
          '<span begin="00:09.000" end="00:09.800">From</span> <span begin="00:09.800" end="00:11.200">sister</span>' +
          '<span ttm:role="x-translation" xml:lang="zh-CN">来自姐姐</span>' +
        '</p>' +
        '<p begin="00:12.000" end="00:14.000" ttm:agent="v1">Plain line<span ttm:role="x-translation" xml:lang="zh-CN">纯文本行</span></p>' +
      '</div></body>' +
    '</tt>';
  const ttmlParsed = LEO.parseTtml(sampleTtml);
  assert.ok(ttmlParsed && ttmlParsed.lines.length === 3, 'Expected parseTtml to return 3 sorted lines');
  assert.equal(ttmlParsed.hasDuet, true, 'Expected v1 + v2 to enable hasDuet');
  assert.equal(ttmlParsed.hasBgVocals, true, 'Expected x-bg span to set hasBgVocals');
  assert.equal(ttmlParsed.hasRoman, true, 'Expected x-roman span to set hasRoman');
  assert.equal(ttmlParsed.lines[0].isDuet, false, 'Expected v1 primary line not marked isDuet');
  assert.equal(ttmlParsed.lines[1].isDuet, true, 'Expected v2 secondary line marked isDuet');
  assert.equal(ttmlParsed.lines[0].text, 'To the bride', 'Expected inter-span spaces preserved in main text');
  assert.equal(ttmlParsed.lines[0].words[0].text, 'To ', 'Expected trailing space preserved on word token');
  assert.equal(ttmlParsed.lines[0].roman, 'tu ze buraido', 'Expected x-roman text extracted');
  assert.equal(ttmlParsed.lines[0].translation, '给新娘', 'Expected x-translation text extracted');
  assert.equal(ttmlParsed.lines[0].bgVocals.length, 1, 'Expected 1 nested x-bg vocal item');
  assert.equal(ttmlParsed.lines[0].bgVocals[0].words.length, 3, 'Expected nested word timings inside x-bg');
  assert.equal(ttmlParsed.lines[0].bgVocals[0].translation, '敬新娘', 'Expected nested translation inside x-bg');
  assert.equal(ttmlParsed.lines[2].text, 'Plain line', 'Expected plain <p> line NOT to duplicate x-translation into mainText');
  assert.equal(ttmlParsed.lines[2].translation, '纯文本行');

  const parsedRomaLrc = LEO.parseRomaLrc('[00:05.10]ki mi ga\n[00:09.00]yo bu koe');
  assert.equal(parsedRomaLrc.length, 2);
  assert.equal(parsedRomaLrc[0].startMs, 5100);
  assert.equal(parsedRomaLrc[0].text, 'ki mi ga');
  const parsedYroma = LEO.parseRomaLrc('', '[5100,1200](5100,300,0)ki(5400,400,0)mi');
  assert.equal(parsedYroma.length, 1);
  assert.equal(parsedYroma[0].text, 'kimi');

  // 11) Namespace-prefixed m:role="x-bg" / m:role="x-roman", nested wrapper timed <span>, standalone <p ttm:role="x-bg">, x-bg tail extension, and YRC protection on .md3e-ttml-line
  const edgeTtml =
    '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:m="http://www.w3.org/ns/ttml#metadata">' +
      '<body><div>' +
        '<p begin="00:01.000" end="00:03.000" m:agent="v1">' +
          '<span begin="00:01.000" end="00:02.800">' +
            '<span begin="00:01.000" end="00:01.500">Boku</span> <span begin="00:01.500" end="00:02.500">no</span>' +
          '</span>' +
          '<span m:role="x-roman">boku no</span>' +
          '<span m:role="x-bg" begin="00:02.400" end="00:04.200">(<span begin="00:02.450" end="00:04.100">yeah</span>)</span>' +
        '</p>' +
        '<p begin="00:04.500" end="00:06.000" m:role="x-bg">' +
          '<span begin="00:04.550" end="00:05.900">ahhh</span>' +
        '</p>' +
      '</div></body>' +
    '</tt>';
  const parsedEdge = LEO.parseTtml(edgeTtml);
  assert.ok(parsedEdge && parsedEdge.lines.length === 2, 'Expected edge TTML with m:role & wrapper span to parse 2 lines');
  assert.equal(parsedEdge.lines[0].words.length, 2, 'Expected nested wrapper <span> NOT to swallow syllable spans');
  assert.equal(parsedEdge.lines[0].roman, 'boku no', 'Expected custom prefix m:role="x-roman" to resolve');
  assert.equal(parsedEdge.lines[0].bgVocals.length, 1, 'Expected custom prefix m:role="x-bg" to resolve');
  assert.equal(parsedEdge.lines[0].endMs, 4200, 'Expected line endMs to extend when x-bg ends after <p end>');
  assert.equal(parsedEdge.lines[1].text, '', 'Expected standalone <p m:role="x-bg"> to empty main text');
  assert.equal(parsedEdge.lines[1].bgVocals.length, 1, 'Expected standalone <p m:role="x-bg"> to populate bgVocals');

  const fakeYrcDiv = { classList: makeClassList(['md3e-yrc-line']), parentNode: null };
  const fakeTtmlLi = {
    classList: makeClassList(['line', 'md3e-ttml-line']),
    getAttribute: (a) => (a === 'data-time' ? '1.000' : null),
    querySelector: (sel) => (sel === '.md3e-yrc-line' ? fakeYrcDiv : null),
    removeChild: (child) => { if (child === fakeYrcDiv) fakeYrcDiv.removed = true; }
  };
  fakeYrcDiv.parentNode = fakeTtmlLi;
  const resGuard = LEO._hydrateSingleLine(fakeTtmlLi, 'sig_test', 0, {}, 0, 0);
  assert.equal(resGuard.hydrated, false, 'Expected hydrateSingleLine to skip .md3e-ttml-line');
  assert.equal(Boolean(fakeYrcDiv.removed), false, 'Expected .md3e-yrc-line on TTML line NEVER to be removed by YRC fallback');

  // 12) Simultaneous duet overlap detection & 3-part mm:ss:mmm colon timestamp parsing & track-change offset reset
  const overlapTtml =
    '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">' +
      '<body><div>' +
        '<p begin="01:02:250" end="01:08:500" ttm:agent="v1"><span begin="01:02:250" end="01:08:500">Primary vocal</span></p>' +
        '<p begin="01:04:000" end="01:09:000" ttm:agent="v2"><span begin="01:04:000" end="01:09:000">Simultaneous duet</span></p>' +
      '</div></body>' +
    '</tt>';
  const parsedOverlap = LEO.parseTtml(overlapTtml);
  assert.ok(parsedOverlap && parsedOverlap.lines.length === 2);
  assert.equal(parsedOverlap.lines[0].startMs, 62250, 'Expected mm:ss:mmm 3-part colon timestamp 01:02:250 -> 62250ms');
  assert.equal(parsedOverlap.lines[1].startMs, 64000, 'Expected mm:ss:mmm 3-part colon timestamp 01:04:000 -> 64000ms');
  assert.equal(parsedOverlap.hasDuet, true);
  assert.equal(parsedOverlap.hasOverlap, true, 'Expected simultaneous duet lines to set hasOverlap = true');
  LEO.onTrackChange('o_track_overlap_reset');
  assert.ok(code.includes('TTML_LINE_LEAD_MS') && code.includes('TTML_WORD_LEAD_MS'), 'Expected separate crisp TTML clock lead constants');

  // 13) Seek desync guards: md3e:lyric-seek stale pre-seek rejection + progress-stream seek jump + pre-first-line seek
  let seekNow = 50000;
  const seekRafCbs = [];
  const seekWinHandlers = {};
  const seekReg = {};
  const makeSeekLine = (dtStr, topPx, words) => {
    const attrs = { 'data-time': dtStr };
    return {
      offsetTop: topPx,
      offsetHeight: 50,
      isConnected: true,
      __md3eYrcWords: words,
      __md3eYrcStartMs: parseFloat(dtStr) * 1000,
      classList: makeClassList(['line', 'md3e-ttml-line', 'md3e-has-yrc']),
      getAttribute: (a) => (Object.prototype.hasOwnProperty.call(attrs, a) ? attrs[a] : null),
      setAttribute: (a, v) => { attrs[a] = String(v); },
      removeAttribute: (a) => { delete attrs[a]; },
      querySelector: () => null,
      querySelectorAll: () => []
    };
  };
  const sWords0 = [{ el: makeWaapiSpan(), text: 'Alpha', startMs: 10000, durMs: 3000, endMs: 13000, state: 0, lastP: -1, lastMpStr: '', lastLong: false }];
  const sWords1 = [{ el: makeWaapiSpan(), text: 'Beta', startMs: 15000, durMs: 3000, endMs: 18000, state: 0, lastP: -1, lastMpStr: '', lastLong: false }];
  const sLine0 = makeSeekLine('10.000', 100, sWords0);
  const sLine1 = makeSeekLine('15.000', 220, sWords1);
  const sLines = [sLine0, sLine1];
  const sUl = {
    scrollTop: 0,
    clientHeight: 360,
    isConnected: true,
    parentElement: mockHost,
    style: {},
    classList: makeClassList(['lyric', 'md3e-clock-driven', 'md3e-lyric-positioned']),
    addEventListener: () => {},
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? (sLines.find((l) => l.classList.contains('current')) || null) : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('has-yrc') !== -1) return sLines.filter((l) => l.classList.contains('md3e-has-yrc'));
      if (sel.indexOf('line') !== -1) return sLines;
      return [];
    },
    scrollTo: (opts) => { sUl.scrollTop = opts && typeof opts.top === 'number' ? opts.top : 0; }
  };
  sLine0.parentElement = sUl;
  sLine1.parentElement = sUl;
  let seekReduxState = 2;
  const seekSandbox = {
    MD3E: {
      Config: { get: () => ({ vinylGlass: true, perfBoost: true, lyricAmllTtml: true, lyricBgVocals: true, lyricDuetAlign: true }) },
      MotionEngine: { getReduxStore: () => ({ getState: () => ({ playing: { playingState: seekReduxState } }) }) }
    },
    performance: { now: () => seekNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-perf-boost', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeWaapiSpan() : makeDiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? sUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      addEventListener: (evt, fn) => { seekWinHandlers[evt] = fn; },
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { seekReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { seekRafCbs.push(cb); return seekRafCbs.length; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, seekSandbox);
  const LES = seekSandbox.MD3E.LyricEngine;
  LES.start();
  seekNow += 1500;
  seekReg['audioplayer.PlayProgress']('seek_pid', 10.60);
  assert.equal(sLine0.classList.contains('md3e-active'), true, 'Expected line 0 active at 10.60s');
  // Click-to-seek to 15.50s via md3e:lyric-seek
  assert.equal(typeof seekWinHandlers['md3e:lyric-seek'], 'function');
  seekWinHandlers['md3e:lyric-seek']({ detail: { time: 15.50 } });
  assert.equal(sLine1.classList.contains('md3e-active'), true, 'Expected md3e:lyric-seek to activate line 1 at 15.50s');
  // Stale pre-seek packet at 10.70s arriving 100ms later MUST be ignored
  seekNow += 100;
  seekReg['audioplayer.PlayProgress']('seek_pid', 10.70);
  assert.equal(sLine1.classList.contains('md3e-active'), true, 'Expected stale pre-seek PlayProgress packet NOT to snap back to line 0');
  // Advance past pendingSeekUntilPerf, then simulate progress-stream jump (>700ms) with no Seek event back to 10.50s
  seekNow += 700;
  seekReg['audioplayer.PlayProgress']('seek_pid', 10.50);
  assert.equal(sLine0.classList.contains('md3e-active'), true, 'Expected progress-stream seek jump >700ms to jump back to line 0');
  // Seek before first lyric line (0.50s < 10.00s) clears active state & resets scroll to top
  sUl.scrollTop = 180;
  seekNow += 200;
  seekReg['audioplayer.Seek']('seek_pid', 0, 0, 0.50);
  for (let sr = 0; sr < 120 && seekRafCbs.length > 0; sr++) {
    seekNow += 16;
    const sCb = seekRafCbs.shift();
    if (typeof sCb === 'function') sCb(seekNow);
  }
  assert.equal(sLine0.classList.contains('md3e-active'), false, 'Expected seek before first lyric line to clear active highlight');
  assert.equal(sUl.scrollTop, 0, 'Expected seek before first lyric line to scroll back to 0');

  // 13b) Seek buffer overshoot hold + backward keyframe alignment + failed Seek + rapid seek + paused forward seek + dual-source priority
  seekReg['audioplayer.Seek']('seek_pid', 0, 0, 15.05);
  assert.equal(sLine1.classList.contains('md3e-active'), true, 'Expected Seek(15.05) to activate line 1');
  seekNow += 300;
  assert.equal(LES.getCurrentTimeMs(), 15050, 'Expected seek confirm window to hold clock steady instead of racing during audio buffer seek');
  // Post-seek frame-aligned PlayProgress 300ms earlier crosses back over 15.00s boundary -> must snap back to line 0 without hysteresis trap
  seekReg['audioplayer.PlayProgress']('seek_pid', 14.75);
  assert.equal(sLine0.classList.contains('md3e-active'), true, 'Expected post-seek keyframe alignment (-300ms) to snap back cleanly to line 0');
  assert.equal(sLine1.classList.contains('md3e-active'), false, 'Expected line 1 to deactivate on post-seek backward keyframe alignment');
  assert.equal(LES.getCurrentTimeMs(), 14750, 'Expected getCurrentTimeMs to reflect confirmed post-seek audio timestamp');

  // Failed Bridge.Seek callback with non-zero error code must be ignored
  seekReg['audioplayer.Seek']('seek_pid', 1, -1, 0.0);
  assert.equal(sLine0.classList.contains('md3e-active'), true, 'Expected failed Seek with non-zero error code not to clear active line');
  assert.equal(LES.getCurrentTimeMs(), 14750, 'Expected failed Seek not to overwrite clockBaseMs');

  // Rapid consecutive seek: Seek(10.60) -> Seek(15.50) -> stale 10.70 rejected -> rapid second jump 18.20 accepted immediately
  seekReg['audioplayer.Seek']('seek_pid', 0, 0, 10.60);
  seekNow += 40;
  seekReg['audioplayer.Seek']('seek_pid', 0, 0, 15.50);
  seekNow += 100;
  seekReg['audioplayer.PlayProgress']('seek_pid', 10.70);
  assert.equal(sLine1.classList.contains('md3e-active'), true, 'Expected stale pre-seek PlayProgress (10.70) to remain blocked');
  seekNow += 50;
  seekReg['audioplayer.PlayProgress']('seek_pid', 18.20);
  assert.equal(LES.getCurrentTimeMs(), 18200, 'Expected rapid consecutive seek packet far from both old and prior target to apply immediately');

  // Small stream-only backward seek (-500ms, previously missed by -650ms threshold) from 15.30 -> 14.80 triggers backward snap across boundary
  seekReg['audioplayer.Seek']('seek_pid', 0, 0, 15.30);
  seekNow += 30;
  seekReg['audioplayer.PlayProgress']('seek_pid', 15.30);
  seekNow += 200;
  seekReg['audioplayer.PlayProgress']('seek_pid', 14.80);
  assert.equal(sLine0.classList.contains('md3e-active'), true, 'Expected stream-only backward seek (-500ms) to cross back to line 0 cleanly');
  assert.equal(sWords0[0].state, 2, 'Expected words on earlier line to reflect backward target time cleanly');

  // Forward seek while paused (>1000ms after pause) updates highlight WITHOUT resuming playback
  seekReduxState = 1;
  LES.onPlayingStateChange(1);
  assert.equal(LES.isPlaybackRunning(), false, 'Expected pause to stop playback');
  seekNow += 1200;
  seekReg['audioplayer.PlayProgress']('seek_pid', 15.50);
  assert.equal(LES.isPlaybackRunning(), false, 'Expected forward seek while paused NOT to falsely resume playback');
  assert.equal(sLine1.classList.contains('md3e-active'), true, 'Expected forward seek while paused to update active lyric line');

  // Dual-source priority: Bridge.PlayProgress suppresses lagging RxJS progressObs duplicates while active
  let dualNow = 60000;
  const dualCalls = {};
  let dualObsCb = null;
  const dualBridge = { appendRegisterCall: (evt, ns, fn) => { dualCalls[ns + '.' + evt] = fn; } };
  const dualReq = {
    c: {
      4: {
        exports: {
          Bridge: dualBridge,
          o1: { subscribe: () => {}, pipe: () => {} },
          e: { subscribe: (fn) => { dualObsCb = fn; }, pipe: () => {} },
          getSnap: () => ({ current: 20.5, cacheProgress: 1, playId: 'dp1' })
        }
      }
    }
  };
  const dualSandbox = {
    MD3E: {
      Config: { get: () => ({ vinylGlass: true, perfBoost: true }) },
      MotionEngine: { getReduxStore: () => ({ getState: () => ({ playing: { playingState: 2 } }) }) }
    },
    performance: { now: () => dualNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeWaapiSpan() : makeDiv()),
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      addEventListener: () => {},
      webpackJsonp: {
        push: (chunk) => {
          const mods = chunk[1];
          const entries = chunk[2][0];
          for (let idx = 0; idx < entries.length; idx++) mods[entries[idx]]({}, {}, dualReq);
        }
      }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, dualSandbox);
  const LED = dualSandbox.MD3E.LyricEngine;
  LED.start();
  assert.equal(typeof dualObsCb, 'function', 'Expected RxJS progressObs subscription to attach');
  assert.equal(typeof dualCalls['audioplayer.PlayProgress'], 'function', 'Expected internal Bridge PlayProgress hook');
  dualCalls['audioplayer.PlayProgress']('dp1', 20.50);
  dualNow += 40;
  dualObsCb({ playId: 'dp1', current: 20.10 });
  assert.ok(LED.getCurrentTimeMs() >= 20500, 'Expected live Bridge.PlayProgress to suppress stale RxJS progressObs backward drag');
  dualNow += 1300;
  dualObsCb({ playId: 'dp1', current: 21.80 });
  assert.equal(LED.getCurrentTimeMs(), 21800, 'Expected RxJS progressObs fallback to resume after Bridge goes quiet >1200ms');

  // 14) TTML duet + ongoing x-bg overlap retention across line advance
  const makeFullNode = (tag) => {
    const attrs = {};
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      classList: null,
      children,
      parentElement: null,
      parentNode: null,
      isConnected: true,
      style: {
        setProperty: (k, v) => { node.style[k] = v; },
        removeProperty: (k) => { delete node.style[k]; }
      },
      textContent: '',
      offsetTop: 0,
      offsetHeight: 52,
      animate: (kf, opts) => ({
        currentTime: 0,
        playState: 'running',
        cancel: () => {},
        pause: () => { node._paused = true; },
        play: () => {},
        effect: { getTiming: () => opts }
      }),
      appendChild: (ch) => {
        if (ch && ch.tagName === 'FRAG') {
          for (const fc of ch.children.slice()) node.appendChild(fc);
          return ch;
        }
        ch.parentElement = node;
        ch.parentNode = node;
        children.push(ch);
        if (children.length === 1) node.firstChild = ch;
        return ch;
      },
      insertBefore: (ch, ref) => {
        ch.parentElement = node;
        ch.parentNode = node;
        const idx = children.indexOf(ref);
        if (idx === -1) children.push(ch);
        else children.splice(idx, 0, ch);
        return ch;
      },
      removeChild: (ch) => {
        const idx = children.indexOf(ch);
        if (idx !== -1) children.splice(idx, 1);
        return ch;
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      removeAttribute: (k) => { delete attrs[k]; },
      addEventListener: () => {},
      querySelector: (sel) => node.querySelectorAll(sel)[0] || null,
      querySelectorAll: (sel) => {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (
              (sel.indexOf('li.line') !== -1 && c.tagName === 'LI') ||
              (sel.indexOf('current') !== -1 && c.classList && c.classList.contains('current')) ||
              (sel.indexOf('has-yrc') !== -1 && c.classList && c.classList.contains('md3e-has-yrc')) ||
              (sel.indexOf('selected') !== -1 && c.classList && c.classList.contains('selected'))
            ) {
              out.push(c);
            }
            walk(c);
          }
        };
        walk(node);
        return out;
      },
      scrollTo: (opts) => { node.scrollTop = opts && typeof opts.top === 'number' ? opts.top : 0; }
    };
    const clsBacking = new Set();
    Object.defineProperty(node, 'className', {
      get: () => Array.from(clsBacking).join(' '),
      set: (v) => { clsBacking.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => clsBacking.add(c)); }
    });
    node.classList = {
      add: (...c) => c.forEach((x) => clsBacking.add(x)),
      remove: (...c) => c.forEach((x) => clsBacking.delete(x)),
      toggle: (x, f) => { const on = f === undefined ? !clsBacking.has(x) : Boolean(f); if (on) clsBacking.add(x); else clsBacking.delete(x); },
      contains: (x) => clsBacking.has(x)
    };
    return node;
  };
  let ttmlNow = 80000;
  const ttmlRafCbs = [];
  const ttmlReg = {};
  const tHost = makeFullNode('div');
  tHost.clientHeight = 400;
  const tNativeUl = makeFullNode('ul');
  tNativeUl.className = 'lyric';
  tHost.appendChild(tNativeUl);
  const ttmlSandbox = {
    MD3E: {
      Config: { get: () => ({ vinylGlass: true, perfBoost: true, lyricAmllTtml: true, lyricBgVocals: true, lyricDuetAlign: true }) },
      MotionEngine: { getReduxStore: () => ({ getState: () => ({ playing: { playingState: 2 } }) }) }
    },
    performance: { now: () => ttmlNow },
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-perf-boost', 'md3e-is-playing']) },
      createElement: (tag) => makeFullNode(tag),
      createDocumentFragment: () => makeFullNode('frag'),
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      addEventListener: () => {},
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { ttmlReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { ttmlRafCbs.push(cb); return ttmlRafCbs.length; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, ttmlSandbox);
  const LET = ttmlSandbox.MD3E.LyricEngine;
  LET.start();
  const bgDuetTtmlXml =
    '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">' +
      '<head><metadata><ttm:agent type="person" xml:id="v1"/><ttm:agent type="other" xml:id="v2"/></metadata></head>' +
      '<body><div>' +
        '<p begin="00:01.000" end="00:02.400" ttm:agent="v1">' +
          '<span begin="00:01.000" end="00:02.400">Main</span>' +
          '<span ttm:role="x-bg" begin="00:02.500" end="00:05.800">(<span begin="00:02.600" end="00:05.600">Harmony</span>)</span>' +
        '</p>' +
        '<p begin="00:03.200" end="00:07.000" ttm:agent="v2">' +
          '<span begin="00:03.200" end="00:07.000">DuetReply</span>' +
        '</p>' +
      '</div></body>' +
    '</tt>';
  const bgDuetData = LET.parseTtml(bgDuetTtmlXml);
  assert.ok(bgDuetData && bgDuetData.lines.length === 2);
  assert.equal(bgDuetData.lines[0].endMs, 5800, 'Expected x-bg endMs 5800 to extend line 0 endMs past <p end>');
  const mountedUl = LET._ensureTtmlStage(tNativeUl, bgDuetData, [], 'duet_bg_overlap_song');
  assert.ok(mountedUl && mountedUl.children.length === 2);
  const tLi0 = mountedUl.children[0];
  const tLi1 = mountedUl.children[1];
  tLi0.offsetTop = 120;
  tLi0.offsetHeight = 130;
  tLi1.offsetTop = 260;
  tLi1.offsetHeight = 80;
  mountedUl.clientHeight = 360;
  mountedUl.scrollTop = 0;
  const flushTtmlRaf = () => {
    for (let tr = 0; tr < 120 && ttmlRafCbs.length > 0; tr++) {
      ttmlNow += 16;
      const fn = ttmlRafCbs.shift();
      if (typeof fn === 'function') fn(ttmlNow);
    }
  };
  ttmlNow += 200;
  ttmlReg['audioplayer.PlayProgress']('ttml_pid', 1.20);
  flushTtmlRaf();
  assert.equal(tLi0.classList.contains('md3e-active'), true, 'Expected TTML line 0 active at 1.20s');
  // Advance to 3.60s: duet line 1 is active while line 0 x-bg (2.5s..5.8s) is still mid-singing!
  ttmlNow += 2400;
  ttmlReg['audioplayer.PlayProgress']('ttml_pid', 3.60);
  flushTtmlRaf();
  assert.equal(tLi1.classList.contains('md3e-active'), true, 'Expected TTML duet line 1 to become active at 3.60s');
  assert.equal(tLi0.classList.contains('md3e-duet-overlap'), true, 'Expected line 0 with active x-bg to keep .md3e-duet-overlap');
  assert.equal(tLi0.getAttribute('data-md3e-overlap'), '1', 'Expected line 0 with active x-bg to carry data-md3e-overlap="1"');
  assert.equal(tLi0.__md3eBgWords[0].el.classList.contains('is-singing'), true, 'Expected ongoing x-bg word to keep sweeping while overlap is active');
  assert.equal(mountedUl.__md3eOverlapClamped, true, 'Expected scroll clamp to engage when upper overlap line would be pushed above top mask');
  assert.ok(tLi0.offsetTop - mountedUl.scrollTop >= Math.round(360 * 0.14) - 2, 'Expected upper still-singing duet line NOT to be pushed into top fade mask');
  // Advance past 5.80s (line 0 + x-bg finished) -> overlap clears & clamp releases
  ttmlNow += 2800;
  ttmlReg['audioplayer.PlayProgress']('ttml_pid', 6.40);
  flushTtmlRaf();
  assert.equal(tLi0.classList.contains('md3e-duet-overlap'), false, 'Expected line 0 .md3e-duet-overlap to clear once x-bg ends');
  assert.equal(mountedUl.__md3eOverlapClamped, false, 'Expected __md3eOverlapClamped to clear once overlap finishes');

  // Test U: Mid-line re-hydration & pixel-calibrated WAAPI sweep never leave leading words stuck gray
  let uNow = 10000;
  let uRafCb = null;
  const uReg = {};
  const makeUaapiSpan = () => {
    const classes = new Set();
    const el = {
      tagName: 'SPAN',
      className: '',
      children: [],
      attributes: {},
      offsetWidth: 0,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (c) => classes.has(c),
        toggle: (c, f) => (f ? classes.add(c) : classes.delete(c))
      },
      style: { props: {}, setProperty: function (k, v) { this.props[k] = v; }, removeProperty: function (k) { delete this.props[k]; } },
      setAttribute: function (k, v) { this.attributes[k] = String(v); },
      getAttribute: function (k) { return this.attributes[k] || null; },
      removeAttribute: function (k) { delete this.attributes[k]; },
      appendChild: function (c) { c.parentNode = el; el.children.push(c); return c; },
      removeChild: function (c) { const ix = el.children.indexOf(c); if (ix !== -1) el.children.splice(ix, 1); },
      animate: (kf, opts) => ({
        keyframes: kf,
        options: opts,
        currentTime: 0,
        playState: 'running',
        pause: function () { this.playState = 'paused'; },
        play: function () { this.playState = 'running'; },
        cancel: function () { this.playState = 'idle'; }
      })
    };
    return el;
  };
  const makeUdiv = () => {
    const el = makeUaapiSpan();
    el.tagName = 'DIV';
    return el;
  };
  const uLine = {
    offsetTop: 120,
    offsetHeight: 52,
    isConnected: true,
    classList: makeClassList(['line', 'current']),
    appended: [],
    getAttribute: (a) => (a === 'data-time' ? '10.0' : null),
    setAttribute: () => {},
    removeAttribute: () => {},
    querySelector: (sel) => {
      if (sel === 'p') return { textContent: '二人の距離を' };
      if (sel === '.md3e-yrc-line') return uLine.appended.find((c) => c.className === 'md3e-yrc-line') || null;
      return null;
    },
    appendChild: function (c) { c.parentNode = uLine; uLine.appended.push(c); return c; },
    removeChild: function (c) { const ix = uLine.appended.indexOf(c); if (ix !== -1) uLine.appended.splice(ix, 1); }
  };
  const uUl = {
    isConnected: true,
    scrollTop: 0,
    scrollHeight: 800,
    clientHeight: 400,
    children: [uLine],
    classList: makeClassList(['lyric']),
    style: {},
    addEventListener: () => {},
    scrollTo: () => {},
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('has-yrc') !== -1) return uLine.classList.contains('md3e-has-yrc') ? [uLine] : [];
      if (sel.indexOf('line') !== -1) return [uLine];
      return [];
    },
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? uLine : null),
    getBoundingClientRect: () => ({ top: 0, left: 0, height: 400 })
  };
  uLine.parentElement = uUl;
  const uSandbox = {
    MD3E: { Config: { peek: () => ({ vinylGlass: true, perfBoost: true, lyricDuetAlign: true, lyricBgVocals: true, motionIntensity: 'expressive' }) } },
    performance: { now: () => uNow },
    Date: { now: () => uNow },
    console,
    document: {
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-perf-boost', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeUaapiSpan() : makeUdiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? uUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,2400](10000,400,0)二人(10400,400,0)の(10800,600,0)距離を',
      addEventListener: () => {},
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { uReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    requestAnimationFrame: (cb) => { uRafCb = cb; return 1; },
    cancelAnimationFrame: () => { uRafCb = null; },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, uSandbox);
  const LEU = uSandbox.MD3E.LyricEngine;
  LEU.start();
  uReg['audioplayer.PlayProgress']('u_track', 10.95); // advances past word 0 & 1 -> activeFirstUnsungIdx = 2
  if (typeof uRafCb === 'function') uRafCb();
  assert.equal(uLine.__md3eYrcWords[0].el.classList.contains('is-sung'), true);
  assert.equal(uLine.__md3eYrcWords[1].el.classList.contains('is-sung'), true);
  assert.equal(uLine.__md3eYrcWords[2].el.classList.contains('is-singing'), true);

  // Simulate mid-line re-hydration (e.g. AMLL load / React DOM swap replacing __md3eYrcWords with fresh state=0 spans)
  const freshHost = makeUdiv();
  freshHost.className = 'md3e-yrc-line';
  const freshSpans = ['二人', 'の', '距離を'].map((txt) => {
    const sp = makeUaapiSpan();
    sp.className = 'md3e-yrc-word';
    sp.setAttribute('data-text', txt);
    sp.offsetWidth = 32;
    freshHost.appendChild(sp);
    return sp;
  });
  const freshWords = [
    { el: freshSpans[0], text: '二人', startMs: 10000, durMs: 400, endMs: 10400, state: 0, lastP: -1, lastMpStr: '', lastLong: false, clipEl: null, fillEl: null, clipAnim: null, fillAnim: null, waapiActive: false },
    { el: freshSpans[1], text: 'の', startMs: 10400, durMs: 400, endMs: 10800, state: 0, lastP: -1, lastMpStr: '', lastLong: false, clipEl: null, fillEl: null, clipAnim: null, fillAnim: null, waapiActive: false },
    { el: freshSpans[2], text: '距離を', startMs: 10800, durMs: 600, endMs: 11400, state: 0, lastP: -1, lastMpStr: '', lastLong: false, clipEl: null, fillEl: null, clipAnim: null, fillAnim: null, waapiActive: false }
  ];
  uLine.appended = [freshHost];
  uLine.__md3eYrcWords = freshWords;
  uNow += 45;
  uReg['audioplayer.PlayProgress']('u_track', 11.00);
  if (typeof uRafCb === 'function') uRafCb();
  assert.equal(freshWords[0].el.classList.contains('is-sung'), true, 'Expected leading word 0 after mid-line re-hydrate to mark .is-sung instead of staying gray');
  assert.equal(freshWords[1].el.classList.contains('is-sung'), true, 'Expected leading word 1 after mid-line re-hydrate to mark .is-sung instead of staying gray');
  assert.equal(freshWords[2].el.classList.contains('is-singing'), true, 'Expected word 2 to continue sweeping');
  assert.equal(freshWords[2].clipAnim.keyframes[0].transform, 'translate3d(-52px, 0, 0)', 'Expected pixel-calibrated WAAPI clip start for 32px word');
  assert.equal(freshWords[2].fillAnim.keyframes[0].transform, 'translate3d(52px, 0, 0)', 'Expected pixel-calibrated WAAPI fill start for 32px word');

  // Test V: NCM 3.x LegacyHacker websdk-slot protection — NEVER clobber NCM Nt via empty legacyNativeCmder,
  // and ONLY append to events already owned by legacyNativeCmder's registerCallMap array.
  let vNow = 1000;
  let vTimerSeq = 1;
  const vTimeouts = [];
  const vIntervals = [];
  const vBridgeReg = {};
  const vWebsdkSlots = {};
  const vChannelRegisterCall = (ev, fn) => {
    vWebsdkSlots[ev] = fn;
  };
  vChannelRegisterCall.__HACKED__ = true;
  const vInternalBridge = {
    appendRegisterCall: (evt, ns, fn) => {
      const ev = ns + '.on' + evt;
      if (!vBridgeReg[ev]) {
        vBridgeReg[ev] = [];
        vChannelRegisterCall(ev, (...args) => vBridgeReg[ev].forEach((cb) => cb(...args)));
      }
      vBridgeReg[ev].push(fn);
    }
  };
  // Pre-register NCM's own PlayProgress & Seek handlers on Nt (just like AudioPlayer.subscribePlayStatus)
  let vNcmProgressSeen = 0;
  let vNcmSeekSeen = 0;
  vInternalBridge.appendRegisterCall('PlayProgress', 'audioplayer', () => { vNcmProgressSeen++; });
  vInternalBridge.appendRegisterCall('Seek', 'audioplayer', () => { vNcmSeekSeen++; });
  const vNtProgressStub = vWebsdkSlots['audioplayer.onPlayProgress'];
  const vNtSeekStub = vWebsdkSlots['audioplayer.onSeek'];

  let vPollCurrentSec = 2.0;
  const vReq = {
    c: {
      mBridge: {
        exports: {
          Bridge: vInternalBridge,
          AudioPlayer: { subscribePlayStatus: () => {} },
          getPlayProgress: () => ({ current: vPollCurrentSec, playId: 'v_song' })
        }
      }
    }
  };
  const vCmderMap = {};
  let vCmderRegisterCalls = 0;
  const vLegacyCmder = {
    _envAdapter: { registerCallMap: vCmderMap },
    appendRegisterCall: (evt, ns, fn) => {
      const ev = ns + '.on' + evt;
      vCmderRegisterCalls++;
      if (!Array.isArray(vCmderMap[ev])) {
        vCmderMap[ev] = [];
        // Mimic real OrpheusCommand EnvAdapter overwriting LegacyHacker websdk slot!
        vChannelRegisterCall(ev, (...args) => vCmderMap[ev].forEach((cb) => cb(...args)));
      }
      vCmderMap[ev].push(fn);
    }
  };
  const vSandbox = {
    MD3E: { Config: { peek: () => ({ vinylGlass: true, perfBoost: true, motionIntensity: 'expressive' }) } },
    performance: { now: () => vNow },
    Date: { now: () => vNow },
    console,
    document: {
      hidden: false,
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeUaapiSpan() : makeUdiv()),
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '',
      addEventListener: () => {},
      channel: { registerCall: vChannelRegisterCall },
      webpackJsonp: {
        push: (item) => {
          const mods = item && item[1];
          const entry = item && item[2] && item[2][0] && item[2][0][0];
          if (mods && entry && typeof mods[entry] === 'function') {
            mods[entry]({}, {}, vReq);
          }
        }
      },
      legacyNativeCmder: vLegacyCmder
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; this.takeRecords = () => []; },
    setTimeout: (fn, ms) => {
      const id = vTimerSeq++;
      vTimeouts.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const hit = vTimeouts.find((t) => t.id === id);
      if (hit) hit.cleared = true;
    },
    setInterval: (fn, ms) => {
      vIntervals.push({ fn, ms });
      return vIntervals.length;
    }
  };
  vReq.c.mBridge.exports.getProgress = () => ({ current: vPollCurrentSec, playId: 'v_song' });
  vm.runInNewContext(code, vSandbox);
  const LEV = vSandbox.MD3E.LyricEngine;
  LEV.start();
  assert.equal(LEV.getNativeBridgeMode(), 'internal-bridge', 'Expected internal-bridge to be chosen first');
  // Emit 1 early packet through NCM's Nt websdk slot, then go silent for >1800ms (simulating buffering/track-load)
  vWebsdkSlots['audioplayer.onPlayProgress']('v_song', 1.0);
  assert.equal(vNcmProgressSeen, 1, 'Expected NCM Nt PlayProgress listener to receive native tick');
  vNow += 2000;
  assert.ok(vIntervals.length >= 1, 'Expected start() heartbeat interval');
  vIntervals[0].fn();
  const vFallbackTask1 = vTimeouts.slice().reverse().find((t) => !t.cleared && t.ms === 1500);
  assert.ok(vFallbackTask1, 'Expected scheduleBridgeFallbackCheck 1500ms timer to be armed');
  vNow += 1550;
  vFallbackTask1.fn();
  // CRITICAL: legacyNativeCmder had empty registerCallMap, so it MUST NOT be called and MUST NOT overwrite NCM's Nt websdk slot!
  assert.equal(vCmderRegisterCalls, 0, 'Expected empty legacyNativeCmder NOT to be called on NCM 3.x (would clobber NCM Nt websdk slot)');
  assert.equal(vWebsdkSlots['audioplayer.onPlayProgress'], vNtProgressStub, 'Expected NCM Nt PlayProgress websdk slot to remain intact');
  assert.equal(vWebsdkSlots['audioplayer.onSeek'], vNtSeekStub, 'Expected NCM Nt Seek websdk slot to remain intact');
  // NCM's own PlayProgress & Seek still fire normally after buffering finishes
  vWebsdkSlots['audioplayer.onPlayProgress']('v_song', 5.0);
  vWebsdkSlots['audioplayer.onSeek']('v_song', 'seek_1', 0, 5.0);
  assert.equal(vNcmProgressSeen, 2, 'Expected NCM Nt PlayProgress to stay alive (no frozen progress bar)');
  assert.equal(vNcmSeekSeen, 1, 'Expected NCM Nt Seek to stay alive (no stuck loadingSeekDuration)');
  // PlayState & Seek payload guards still hold on internal-bridge
  vWebsdkSlots['audioplayer.onPlayState']('v_song', '', 'resume');
  vWebsdkSlots['audioplayer.onPlayState']('v_song', '', '');
  vWebsdkSlots['audioplayer.onPlayState']('v_song', '', null);
  assert.equal(LEV.isPlaybackRunning(), true, 'Expected string/empty/null PlayState payloads not to latch paused');
  vWebsdkSlots['audioplayer.onSeek']('v_song', 1, 99, 0.0);
  vWebsdkSlots['audioplayer.onSeek']('v_song', 2, 0);
  assert.ok(Math.abs(LEV.getCurrentTimeMs() - 5000) < 50, 'Expected failed/positionless Seek not to zero clock');

  // Now simulate another plugin already owning legacyNativeCmder's PlayProgress array (while Seek stays on Nt)
  const otherPluginCb = () => {};
  vCmderMap['audioplayer.onPlayProgress'] = [otherPluginCb];
  vChannelRegisterCall('audioplayer.onPlayProgress', (...args) => vCmderMap['audioplayer.onPlayProgress'].forEach((cb) => cb(...args)));
  vNow += 2200; // Nt silent again because another plugin took PlayProgress
  vIntervals[0].fn();
  const vFallbackTask2 = vTimeouts.slice().reverse().find((t) => !t.cleared && t.ms === 1500);
  assert.ok(vFallbackTask2, 'Expected heartbeat to re-arm fallback check when Nt stays silent');
  vNow += 1550;
  vFallbackTask2.fn();
  assert.equal(vCmderMap['audioplayer.onPlayProgress'].length, 2, 'Expected safe in-place append to already-populated legacyNativeCmder PlayProgress array');
  assert.equal(vCmderMap['audioplayer.onSeek'], undefined, 'Expected unowned legacyNativeCmder Seek slot NOT to be touched');
  assert.equal(vWebsdkSlots['audioplayer.onSeek'], vNtSeekStub, 'Expected NCM Nt Seek websdk slot to remain untouched');
  vWebsdkSlots['audioplayer.onPlayProgress']('v_song', 12.5);
  assert.ok(Math.abs(LEV.getCurrentTimeMs() - 12500) < 50, 'Expected safe cmder PlayProgress append to update lyric clock');

  // Test W: NCM 3.1.44 inner-line childList + className wipe resilience (playing + paused frozen)
  let wNow = 5000;
  const wObservers = [];
  const wReg = {};
  const makeWLine = (sec, text) => {
    const attrs = { 'data-time': String(sec) };
    const cls = makeClassList(['line']);
    const lineObj = {
      offsetTop: sec * 40,
      offsetHeight: 50,
      isConnected: true,
      classList: cls,
      appended: [],
      getAttribute: (a) => (Object.prototype.hasOwnProperty.call(attrs, a) ? attrs[a] : null),
      setAttribute: (a, v) => { attrs[a] = String(v); },
      removeAttribute: (a) => { delete attrs[a]; },
      querySelector: (sel) => {
        if (sel === 'p') return { textContent: text };
        if (sel === '.md3e-yrc-line') return lineObj.appended.find((c) => c.className === 'md3e-yrc-line') || null;
        return null;
      },
      appendChild: (c) => { c.parentNode = lineObj; lineObj.appended.push(c); return c; },
      removeChild: (c) => { const ix = lineObj.appended.indexOf(c); if (ix !== -1) lineObj.appended.splice(ix, 1); },
      closest: () => null
    };
    return lineObj;
  };
  const wLine0 = makeWLine(2, '前句');
  const wLine1 = makeWLine(10, '二人距離');
  const wLine2 = makeWLine(16, '後句');
  const wLines = [wLine0, wLine1, wLine2];
  const wUl = {
    isConnected: true,
    scrollTop: 0,
    scrollHeight: 800,
    clientHeight: 400,
    children: wLines,
    classList: makeClassList(['lyric']),
    style: {},
    parentElement: mockHost,
    listeners: {},
    addEventListener: (ev, fn) => {
      if (!wUl.listeners[ev]) wUl.listeners[ev] = [];
      wUl.listeners[ev].push(fn);
    },
    scrollTo: () => {},
    closest: () => null,
    querySelectorAll: (sel) => {
      if (sel.indexOf('selected') !== -1) return [];
      if (sel.indexOf('has-yrc') !== -1) return wLines.filter((l) => l.classList.contains('md3e-has-yrc'));
      if (sel.indexOf('line') !== -1) return wLines;
      return [];
    },
    querySelector: (sel) => (sel.indexOf('current') !== -1 ? (wLines.find((l) => l.classList.contains('current')) || null) : null),
    getBoundingClientRect: () => ({ top: 0, left: 0, height: 400 })
  };
  wLine0.parentElement = wUl;
  wLine1.parentElement = wUl;
  wLine2.parentElement = wUl;
  const wSandbox = {
    MD3E: { Config: { peek: () => ({ vinylGlass: true, perfBoost: true, motionIntensity: 'expressive' }) } },
    performance: { now: () => wNow },
    Date: { now: () => wNow },
    console,
    document: {
      hidden: false,
      body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-is-playing']) },
      createElement: (tag) => (tag === 'span' ? makeUaapiSpan() : makeUdiv()),
      getElementById: (id) => (id === 'mod_pc_lyric_record' ? wUl : null),
      querySelector: () => null,
      addEventListener: () => {}
    },
    window: {
      __MD3E_DEMO_YRC__: '[10000,2400](10000,400,0)二(10400,400,0)人(10800,800,0)距離',
      addEventListener: () => {},
      legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { wReg[ns + '.' + evt] = fn; } }
    },
    MutationObserver: function (cb) {
      const rec = { cb, target: null, opts: null };
      wObservers.push(rec);
      this.observe = (target, opts) => { rec.target = target; rec.opts = opts; };
      this.disconnect = () => {};
      this.takeRecords = () => [];
    },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, wSandbox);
  const LEW = wSandbox.MD3E.LyricEngine;
  LEW.start();
  wReg['audioplayer.PlayProgress']('w_song', 10.6);
  assert.equal(wUl.__md3eClockIdx, 1, 'Expected clock idx 1 on active line');
  assert.equal(wLine1.classList.contains('md3e-active'), true);
  assert.equal(wLine1.getAttribute('data-md3e-active'), '1');
  assert.equal(wLine1.__md3eYrcWords[0].el.classList.contains('is-sung'), true);

  const wLyricObs = wObservers.find((o) => o.target === wUl && o.opts && o.opts.subtree === true);
  assert.ok(wLyricObs, 'Expected subtree lyricObserver bound to wUl');

  // Simulate NCM 3.1.44 inner-line DOM rewrite + class wipe in the same mutation batch
  wLine1.classList.remove('current', 'md3e-active', 'md3e-has-yrc');
  wLine1.appended.length = 0;
  wLyricObs.cb([
    { type: 'childList', target: wLine1, addedNodes: [{ classList: makeClassList() }], removedNodes: [] },
    { type: 'attributes', target: wLine1, attributeName: 'class' }
  ]);
  assert.equal(wUl.__md3eClockIdx, 1, 'Inner li childList mutation must NOT reset __md3eClockIdx to -1');
  assert.equal(wUl.__md3eEntriesDirty, false, 'Inner li childList mutation must NOT dirty whole list entries');
  assert.equal(wLine1.classList.contains('md3e-active'), true, 'Expected synchronous .md3e-active restore in same MO callback');
  assert.equal(wLine1.classList.contains('current'), true, 'Expected synchronous .current restore in same MO callback');
  assert.equal(wLine1.getAttribute('data-md3e-active'), '1');
  assert.equal(wLine1.classList.contains('md3e-has-yrc'), true, 'Expected synchronous YRC re-hydration on inner line wipe');
  assert.equal(wLine1.__md3eYrcWords[0].el.classList.contains('is-sung'), true, 'Expected frozen sung state preserved after inner YRC re-hydrate');

  // Simulate paused state (> 1800ms stale clock) + React className wipe
  wReg['audioplayer.PlayState']('w_song', '', 0);
  wNow += 3000;
  wLine1.classList.remove('current', 'md3e-active');
  wLyricObs.cb([{ type: 'attributes', target: wLine1, attributeName: 'class' }]);
  assert.equal(wLine1.classList.contains('md3e-active'), true, 'Expected synchronous .md3e-active restore while paused');
  assert.equal(wLine1.classList.contains('current'), true, 'Expected synchronous .current restore while paused');
  assert.equal(wUl.classList.contains('md3e-clock-driven'), true, 'Expected md3e-clock-driven preserved while paused');

  // Transform-immune scroll bounds (scaled inactive line must compute identical scroll target before & after activation)
  wReg['audioplayer.PlayState']('w_song', '', 1);
  wLine1.offsetParent = wUl;
  wLine1.offsetTop = 420;
  wLine1.offsetHeight = 80;
  wLine1.getBoundingClientRect = () => ({ top: 432, bottom: 492.8, height: 60.8 }); // simulated scale(0.76) rect
  wUl.scrollTop = 0;
  wUl.clientHeight = 600;
  wUl.getBoundingClientRect = () => ({ top: 0, bottom: 600, height: 600 });
  wUl.__md3eLastScrolledLineEl = null;
  LEW.syncActiveLineFromClock(wUl, { timeMs: 10600, instant: true });
  const expectedLayoutCenter = Math.max(0, Math.round(420 + 80 / 2 - 600 * 0.36));
  assert.equal(wUl.scrollTop, expectedLayoutCenter, 'Expected getElementUlBounds to use transform-immune layout offsetTop/offsetHeight instead of scale(0.76) bounding rect');

  // Long-session track change must reset userScrollActive lock so lyrics resume scrolling on next song
  if (wUl.listeners && wUl.listeners.wheel) {
    for (const fn of wUl.listeners.wheel) fn({ deltaY: 60 });
  }
  wUl.scrollTop = 0;
  wUl.__md3eLastScrolledLineEl = null;
  LEW.syncActiveLineFromClock(wUl, { timeMs: 10600, instant: true });
  assert.equal(wUl.scrollTop, 0, 'Expected wheel gesture to engage userScrollActive lock before track change');
  LEW.onTrackChange('w_song_next');
  wUl.__md3eLastScrolledLineEl = null;
  LEW.syncActiveLineFromClock(wUl, { timeMs: 10600, instant: true });
  assert.equal(wUl.scrollTop, expectedLayoutCenter, 'Expected onTrackChange to clear userScrollActive lock and restore auto-scroll');

  // Rapid minimize -> restore cycle with transient 0px viewport height must recover active line & scrollTop once layout restores
  LEW.onVisibilityChange(true);
  wUl.clientHeight = 0;
  wLine2.offsetParent = wUl;
  wLine2.offsetTop = 620;
  wLine2.offsetHeight = 80;
  wNow += 12000;
  wReg['audioplayer.PlayProgress']('w_song_next', 16.5);
  LEW.onVisibilityChange(false);
  // Restore viewport height right before deferred wake sync runs
  wUl.clientHeight = 600;
  LEW.onVisibilityChange(false);
  const expectedLine2Center = Math.max(0, Math.round(620 + 80 / 2 - 600 * 0.36));
  assert.equal(wLine2.classList.contains('md3e-active'), true, 'Expected visibility restore to catch up to line 2 after minimize/restore');
  assert.equal(wUl.scrollTop, expectedLine2Center, 'Expected visibility restore to snap scrollTop once viewport height recovers from 0');

  // Test G: vinylGlass: false complete isolation & live true -> false teardown
  {
    let vgVinylGlass = false;
    let vgObserveCount = 0;
    let vgDisconnectCount = 0;
    const vgReg = {};
    const vgRemovedListeners = [];
    const vgBackBtnChildren = [];
    const vgHost = {
      querySelector: (sel) => (sel === '.md3e-lyric-back-btn' ? vgBackBtnChildren.find((c) => c.className === 'md3e-lyric-back-btn') || null : null),
      appendChild: (c) => { c.parentElement = vgHost; c.parentNode = vgHost; vgBackBtnChildren.push(c); return c; },
      removeChild: (c) => { const idx = vgBackBtnChildren.indexOf(c); if (idx >= 0) vgBackBtnChildren.splice(idx, 1); }
    };
    const vgLine = {
      offsetTop: 400,
      offsetHeight: 60,
      classList: makeClassList(['current']),
      appended: [],
      attrs: { 'data-time': '10.0' },
      getAttribute(a) { return this.attrs[a] || null; },
      setAttribute(a, v) { this.attrs[a] = String(v); },
      removeAttribute(a) { delete this.attrs[a]; },
      querySelector(sel) {
        if (sel === 'p') return { textContent: '測試行' };
        if (sel === '.md3e-yrc-line') return this.appended.find((c) => c.className === 'md3e-yrc-line') || null;
        return null;
      },
      appendChild(c) { c.parentNode = this; this.appended.push(c); return c; },
      removeChild(c) { const idx = this.appended.indexOf(c); if (idx >= 0) this.appended.splice(idx, 1); }
    };
    const vgOrigScrollTo = () => {};
    const vgUl = {
      scrollTop: 0,
      clientHeight: 460,
      scrollHeight: 900,
      parentElement: vgHost,
      style: { paddingTop: '', paddingBottom: '', cssText: '' },
      classList: makeClassList(),
      isConnected: true,
      scrollTo: vgOrigScrollTo,
      addEventListener() {},
      removeEventListener(evt) { vgRemovedListeners.push(evt); },
      getBoundingClientRect: () => ({ top: 0, height: 460 }),
      querySelector(sel) { return sel.indexOf('current') !== -1 && vgLine.classList.contains('current') ? vgLine : null; },
      querySelectorAll(sel) {
        if (sel.indexOf('md3e-has-yrc') !== -1 || sel.indexOf('data-md3e-has-yrc') !== -1) {
          return (vgLine.classList.contains('md3e-has-yrc') || vgLine.attrs['data-md3e-has-yrc'] === '1') ? [vgLine] : [];
        }
        if (sel.indexOf('md3e-roma-line') !== -1) return [];
        if (sel.indexOf('line') !== -1) return [vgLine];
        return [];
      },
      removeAttribute() {}
    };
    vgLine.parentElement = vgUl;
    const vgSandbox = {
      MD3E: { Config: { get: () => ({ vinylGlass: vgVinylGlass }) } },
      performance: { now: () => 2000 },
      document: {
        body: { classList: makeClassList(['md3e-vinyl-open']) },
        createElement: (tag) => (tag === 'button'
          ? { type: '', className: '', textContent: '', classList: makeClassList(), setAttribute: () => {}, addEventListener: () => {} }
          : (tag === 'span' ? makeSpan() : makeDiv())),
        getElementById: (id) => (id === 'mod_pc_lyric_record' ? vgUl : null),
        querySelector: () => null,
        addEventListener: () => {}
      },
      window: {
        __MD3E_DEMO_YRC__: '[10000,1500](10000,700,0)測試(10700,800,0)行',
        addEventListener: () => {},
        legacyNativeCmder: {
          appendRegisterCall: (evt, ns, fn) => { vgReg[ns + '.' + evt] = fn; }
        }
      },
      MutationObserver: function () {
        this.observe = () => { vgObserveCount++; };
        this.disconnect = () => { vgDisconnectCount++; };
        this.takeRecords = () => [];
      },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 0
    };
    vm.runInNewContext(code, vgSandbox);
    const LEVG = vgSandbox.MD3E.LyricEngine;
    LEVG.start();
    LEVG.prepareForVinylOpen();
    LEVG.onVinylOpening();
    LEVG.scanNow();
    LEVG.onLyricDataChange();
    LEVG.restoreLyricInstant(vgUl);
    LEVG.onTrackChange('vg_track_2');
    LEVG.onStageOptionsChange();
    assert.equal(vgObserveCount, 0, 'Expected vinylGlass:false NOT to attach any MutationObserver');
    assert.equal(vgLine.appended.length, 0, 'Expected vinylGlass:false NOT to inject YRC nodes');
    assert.equal(vgUl.classList.contains('md3e-lyric-positioned'), false, 'Expected vinylGlass:false NOT to add md3e-lyric-positioned');
    assert.equal(Boolean(vgUl.__md3eScrollPatched), false, 'Expected vinylGlass:false NOT to patch scroll');
    assert.equal(vgUl.scrollTo, vgOrigScrollTo, 'Expected vinylGlass:false to leave ul.scrollTo untouched');

    vgVinylGlass = true;
    LEVG.onVinylGlassChange(true);
    assert.ok(vgObserveCount > 0, 'Expected toggling vinylGlass true to attach observers');
    assert.equal(vgUl.__md3eScrollPatched, true, 'Expected toggling vinylGlass true to patch scroll');
    assert.equal(vgLine.classList.contains('md3e-has-yrc'), true, 'Expected toggling vinylGlass true to hydrate YRC');
    assert.equal(vgUl.classList.contains('md3e-lyric-positioned'), true, 'Expected toggling vinylGlass true to mark positioned');
    assert.ok(vgUl.style.paddingTop.length > 0, 'Expected toggling vinylGlass true to inject paddingTop');
    assert.equal(vgBackBtnChildren.length, 1, 'Expected toggling vinylGlass true to mount back button');

    vgVinylGlass = false;
    LEVG.onVinylGlassChange(false);
    assert.ok(vgDisconnectCount > 0, 'Expected toggling vinylGlass false to disconnect observers');
    assert.equal(vgUl.__md3eScrollPatched, false, 'Expected teardown to clear __md3eScrollPatched');
    assert.equal(vgUl.scrollTo, vgOrigScrollTo, 'Expected teardown to restore original ul.scrollTo');
    assert.equal(vgLine.appended.length, 0, 'Expected teardown to strip .md3e-yrc-line nodes');
    assert.equal(vgLine.classList.contains('md3e-has-yrc'), false, 'Expected teardown to strip md3e-has-yrc');
    assert.equal(vgLine.classList.contains('md3e-active'), false, 'Expected teardown to strip md3e-active');
    assert.equal(vgUl.classList.contains('md3e-clock-driven'), false, 'Expected teardown to strip md3e-clock-driven');
    assert.equal(vgUl.classList.contains('md3e-lyric-positioned'), false, 'Expected teardown to strip md3e-lyric-positioned');
    assert.equal(vgUl.style.paddingTop, '', 'Expected teardown to clear injected paddingTop');
    assert.equal(vgBackBtnChildren.length, 0, 'Expected teardown to remove back button');
    assert.ok(vgRemovedListeners.includes('wheel') && vgRemovedListeners.includes('scroll'), 'Expected teardown to remove scroll listeners');
  }

  // Test H: Next-line transition hydration recompute, healthy onWindowFocus, and mid-glide scrollHeight/childList guards
  {
    let trNow = 1000;
    let trRafQueue = [];
    let trNextRafId = 1;
    let trUlChildCb = null;
    const trReg = {};
    const trLine1 = {
      offsetTop: 810,
      offsetHeight: 60,
      classList: makeClassList(['current']),
      appended: [],
      attrs: { 'data-time': '15.0' },
      getAttribute(a) { return this.attrs[a] || null; },
      setAttribute(a, v) { this.attrs[a] = String(v); },
      removeAttribute(a) { delete this.attrs[a]; },
      querySelector(sel) {
        if (sel === 'p') return { textContent: '第一行' };
        if (sel === '.md3e-yrc-line') return this.appended.find((c) => c.className === 'md3e-yrc-line') || null;
        return null;
      },
      appendChild(c) { c.parentNode = this; this.appended.push(c); return c; }
    };
    const trLine2 = {
      offsetTop: 950,
      offsetHeight: 40,
      classList: makeClassList(),
      appended: [],
      attrs: { 'data-time': '20.0' },
      getAttribute(a) { return this.attrs[a] || null; },
      setAttribute(a, v) { this.attrs[a] = String(v); },
      removeAttribute(a) { delete this.attrs[a]; },
      querySelector(sel) {
        if (sel === 'p') return { textContent: '第二行' };
        if (sel === '.md3e-yrc-line') return this.appended.find((c) => c.className === 'md3e-yrc-line') || null;
        return null;
      },
      appendChild(c) {
        c.parentNode = this;
        this.appended.push(c);
        if (c.className === 'md3e-yrc-line') {
          this.offsetHeight = 96; // Simulate wrapped YRC line expanding on activation hydration
          trUl.scrollHeight = 1400;
        }
        return c;
      }
    };
    const trUl = {
      scrollTop: 0,
      clientHeight: 460,
      scrollHeight: 1344,
      parentElement: mockHost,
      style: { paddingTop: '210px', paddingBottom: '230px', cssText: 'padding: 210px 0px 230px;' },
      classList: makeClassList(),
      isConnected: true,
      addEventListener() {},
      querySelector(sel) {
        if (sel.indexOf('current') !== -1) return trLine2.classList.contains('current') ? trLine2 : trLine1;
        return null;
      },
      querySelectorAll(sel) {
        if (sel.indexOf('md3e-has-yrc') !== -1) {
          return [trLine1, trLine2].filter((l) => l.classList.contains('md3e-has-yrc'));
        }
        if (sel.indexOf('line') !== -1) return [trLine1, trLine2];
        return [];
      },
      scrollTo() {}
    };
    trLine1.parentElement = trUl;
    trLine2.parentElement = trUl;
    const trSandbox = {
      MD3E: {},
      performance: { now: () => trNow },
      document: {
        hidden: false,
        body: { classList: makeClassList(['md3e-vinyl-open']) },
        createElement: (tag) => (tag === 'button'
          ? { type: '', className: '', textContent: '', classList: makeClassList(), setAttribute: () => {}, addEventListener: () => {} }
          : (tag === 'span' ? makeSpan() : makeDiv())),
        getElementById: (id) => (id === 'mod_pc_lyric_record' ? trUl : null),
        querySelector: () => null,
        addEventListener: () => {}
      },
      window: {
        __MD3E_DEMO_YRC__: '[15000,1500](15000,700,0)第(15700,800,0)一行\n[20000,1500](20000,700,0)第(20700,800,0)二行',
        addEventListener: () => {},
        legacyNativeCmder: {
          appendRegisterCall: (evt, ns, fn) => { trReg[ns + '.' + evt] = fn; }
        }
      },
      MutationObserver: function (cb) {
        this.observe = (target, opts) => {
          if (target === trUl && opts && opts.childList) trUlChildCb = cb;
        };
        this.disconnect = () => {};
        this.takeRecords = () => [];
      },
      requestAnimationFrame: (cb) => {
        const id = trNextRafId++;
        trRafQueue.push({ id, cb });
        return id;
      },
      cancelAnimationFrame: (id) => {
        trRafQueue = trRafQueue.filter((item) => item.id !== id);
      },
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 0
    };
    vm.runInNewContext(code, trSandbox);
    const LETR = trSandbox.MD3E.LyricEngine;
    LETR.start();
    // Strip line2 hydration to simulate a late/unhydrated line expanding when activated
    trLine2.appended.length = 0;
    trLine2.__md3eYrcWords = null;
    trLine2.__md3eYrcSig = '';
    trLine2.offsetHeight = 40;
    trUl.scrollHeight = 1344;
    trReg['audioplayer.PlayProgress']('tr_track_1', 15.10);
    // Drain opening rAFs
    trRafQueue = [];
    trNow += 1500;
    const glideCalls = [];
    const origGlideTo = trUl.__md3eGlideTo;
    trUl.__md3eGlideTo = function (toTop, dur, force) {
      glideCalls.push({ toTop, dur, force });
      return origGlideTo.call(this, toTop, dur, force);
    };
    trReg['audioplayer.PlayProgress']('tr_track_1', 20.10);
    assert.equal(trLine2.classList.contains('current'), true, 'Expected line 2 active on transition');
    assert.equal(trLine2.offsetHeight, 96, 'Expected line 2 hydrated and expanded during transition');
    const expectedPostHydrateTop = Math.max(0, Math.round(950 + 96 / 2 - 460 * 0.36));
    assert.equal(glideCalls.length, 1, 'Expected single glide call on line 2 transition');
    assert.equal(glideCalls[0].toTop, expectedPostHydrateTop, 'Expected glide target recomputed after hydration height change');
    assert.equal(trUl.__md3eIsGliding, true, 'Expected glide active after line 2 transition');

    // Fire hasUlChildList mutation + rAF while gliding: must NOT start a second glide
    if (typeof trUlChildCb === 'function') {
      const prevCount = trRafQueue.length;
      trUlChildCb([{ type: 'childList', target: trUl, addedNodes: [{}], removedNodes: [] }]);
      const childRafs = trRafQueue.splice(prevCount);
      for (const item of childRafs) {
        if (typeof item.cb === 'function') item.cb();
      }
    }
    assert.equal(glideCalls.length, 1, 'Expected hasUlChildList rAF NOT to re-glide mid-glide');

    // Simulate a healthy word loop tick then window focus: must NOT cancel glide or clear lastScrolledLineEl
    trNow += 40;
    const scrollBeforeFocus = trUl.scrollTop;
    LETR.onWindowFocus();
    assert.equal(trUl.__md3eIsGliding, true, 'Expected healthy onWindowFocus NOT to cancel active glide');
    assert.equal(trUl.__md3eLastScrolledLineEl, trLine2, 'Expected healthy onWindowFocus NOT to clear __md3eLastScrolledLineEl');
    assert.equal(trUl.scrollTop, scrollBeforeFocus, 'Expected healthy onWindowFocus NOT to snap scrollTop');

    // Simulate scrollHeight jump inside the 900ms post-glide cooldown after glide finishes: must NOT re-glide
    trUl.__md3eCancelScroll();
    trNow += 550;
    trUl.scrollHeight = 1650;
    const wordRafs = trRafQueue.splice(0);
    for (const item of wordRafs) {
      if (typeof item.cb === 'function') item.cb();
    }
    assert.equal(glideCalls.length, 1, 'Expected scrollHeight self-heal to stay suppressed during 900ms post-glide cooldown');
  }

  // Test I: TransitionFlickerHardening (clearAllWordStates data-md3e-active, 4s grace authority, recovered curIdx hysteresis, targetEl priority & reset timer cancel)
  {
    let fhNow = 1000;
    let fhObsCb = null;
    let fhClearedTimers = [];
    let fhTimerSeq = 10;
    const fhReg = {};
    const makeFhLine = (dtStr, topPx, text, initCls) => {
      const attrs = { 'data-time': dtStr };
      const node = {
        offsetTop: topPx,
        offsetHeight: 60,
        isConnected: true,
        classList: makeClassList(initCls || ['line']),
        appended: [],
        getAttribute: (a) => (Object.prototype.hasOwnProperty.call(attrs, a) ? attrs[a] : null),
        setAttribute: (a, v) => { attrs[a] = String(v); },
        removeAttribute: (a) => { delete attrs[a]; },
        querySelector: (sel) => {
          if (sel === 'p') return { textContent: text };
          if (sel === '.md3e-yrc-line') return node.appended.find((c) => c.className === 'md3e-yrc-line') || null;
          return null;
        },
        appendChild: (c) => { c.parentNode = node; node.appended.push(c); return c; },
        removeChild: (c) => { const idx = node.appended.indexOf(c); if (idx !== -1) node.appended.splice(idx, 1); },
        closest: () => null
      };
      return node;
    };
    const fhLine0 = makeFhLine('10.0', 200, '第一句', ['line', 'current']);
    const fhLine1 = makeFhLine('15.0', 300, '第二句', ['line']);
    const fhLine2 = makeFhLine('20.0', 400, '第三句', ['line']);
    const fhLines = [fhLine0, fhLine1, fhLine2];
    const fhUl = {
      scrollTop: 0,
      clientHeight: 460,
      scrollHeight: 900,
      isConnected: true,
      children: fhLines,
      parentElement: mockHost,
      style: { paddingTop: '210px', paddingBottom: '230px', cssText: 'padding: 210px 0px 230px;' },
      classList: makeClassList(['lyric']),
      addEventListener: () => {},
      querySelector: (sel) => (sel.indexOf('current') !== -1 ? (fhLines.find((l) => l.classList.contains('current')) || null) : null),
      querySelectorAll: (sel) => {
        if (sel.indexOf('selected') !== -1) return [];
        if (sel.indexOf('has-yrc') !== -1) return fhLines.filter((l) => l.classList.contains('md3e-has-yrc'));
        if (sel.indexOf('line') !== -1) return fhLines;
        return [];
      },
      scrollTo: () => {}
    };
    fhLine0.parentElement = fhUl;
    fhLine1.parentElement = fhUl;
    fhLine2.parentElement = fhUl;
    const fhSandbox = {
      MD3E: { Config: { peek: () => ({ vinylGlass: true, perfBoost: true, motionIntensity: 'expressive' }) } },
      performance: { now: () => fhNow },
      document: {
        hidden: false,
        body: { classList: makeClassList(['md3e-vinyl-open', 'md3e-is-playing']) },
        createElement: (tag) => (tag === 'button'
          ? { type: '', className: '', textContent: '', classList: makeClassList(), setAttribute: () => {}, addEventListener: () => {} }
          : (tag === 'span' ? makeSpan() : makeDiv())),
        getElementById: (id) => (id === 'mod_pc_lyric_record' ? fhUl : null),
        querySelector: () => null,
        addEventListener: () => {}
      },
      window: {
        __MD3E_DEMO_YRC__: '[10000,2000](10000,1000,0)第一句\n[15000,2000](15000,1000,0)第二句\n[20000,2000](20000,1000,0)第三句',
        addEventListener: () => {},
        legacyNativeCmder: { appendRegisterCall: (evt, ns, fn) => { fhReg[ns + '.' + evt] = fn; } }
      },
      MutationObserver: function (cb) {
        this.observe = (target, opts) => {
          if (target === fhUl && opts && opts.subtree) fhObsCb = cb;
        };
        this.disconnect = () => {};
        this.takeRecords = () => [];
      },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setTimeout: () => fhTimerSeq++,
      clearTimeout: (id) => { fhClearedTimers.push(id); },
      setInterval: () => 0
    };
    vm.runInNewContext(code, fhSandbox);
    const LEFH = fhSandbox.MD3E.LyricEngine;
    LEFH.start();
    fhReg['audioplayer.PlayProgress']('fh_song', 10.2);
    assert.equal(fhLine0.getAttribute('data-md3e-active'), '1', 'Expected line 0 active initially');

    // 1) Seek jump invokes clearAllWordStates which must strip data-md3e-active from old line 0
    fhNow += 1000;
    fhReg['audioplayer.Seek']('fh_song', 0, 0, 15.2);
    assert.equal(fhLine0.getAttribute('data-md3e-active'), null, 'Expected clearAllWordStates/seek to strip stale data-md3e-active from line 0');
    assert.equal(fhLine1.getAttribute('data-md3e-active'), '1', 'Expected line 1 active after seek');
    assert.ok(fhLine0.__md3eResetTimer, 'Expected leaving line 0 to record __md3eResetTimer');

    // 2) Stale data-md3e-active on earlier line 0 must NOT hijack syncActiveLineFromClock targetEl (line 1)
    fhLine0.setAttribute('data-md3e-active', '1');
    fhLine0.classList.add('current');
    LEFH.syncActiveLineFromClock(fhUl, { timeMs: 15500, instant: false, checkStray: true });
    assert.equal(fhLine0.getAttribute('data-md3e-active'), null, 'Expected stray data-md3e-active on line 0 to be cleared');
    assert.equal(fhLine1.classList.contains('md3e-active'), true, 'Expected targetEl (line 1) to stay active');

    // 3) Advance to line 2 then reset __md3eClockIdx = -1 (simulating hasUlChildList) and feed slight backward jitter (<750ms): must NOT snap back to line 1
    fhNow += 100;
    fhReg['audioplayer.PlayProgress']('fh_song', 20.1);
    assert.equal(fhLine2.classList.contains('md3e-active'), true, 'Expected line 2 active');
    const prevResetTimer = fhLine1.__md3eResetTimer;
    fhUl.__md3eClockIdx = -1;
    fhNow += 120;
    LEFH.syncActiveLineFromClock(fhUl, { timeMs: 19600, instant: false });
    assert.equal(fhLine2.classList.contains('md3e-active'), true, 'Expected recovered curIdx hysteresis to keep line 2 active against backward jitter');
    assert.equal(fhLine1.classList.contains('md3e-active'), false, 'Expected line 1 NOT to bounce active');

    // 4) While paused after >1800ms, hasClockGraceAuthority() keeps md3e-clock-driven AND synchronously repairs premature NCM .current
    LEFH.onPlayingStateChange(1);
    fhNow += 2500; // past 1800ms live window while paused
    assert.equal(LEFH.isLiveClockActive(), false, 'Expected live clock to be past 1800ms window while paused');
    fhLine2.classList.remove('current', 'md3e-active');
    fhLine1.classList.add('current');
    assert.equal(typeof fhObsCb, 'function', 'Expected subtree lyricObserver bound');
    fhObsCb([{ type: 'attributes', target: fhLine1, attributeName: 'class' }]);
    assert.equal(fhUl.classList.contains('md3e-clock-driven'), true, 'Expected paused clock grace authority to keep md3e-clock-driven');
    assert.equal(fhLine2.classList.contains('md3e-active'), true, 'Expected synchronous repair of line 2 active state while paused');
    assert.equal(fhLine1.classList.contains('current'), false, 'Expected premature NCM .current on line 1 cleared synchronously while paused');

    // While playing inside live window, lyricObserver synchronously repairs premature NCM .current without dropping md3e-clock-driven
    LEFH.onPlayingStateChange(2);
    fhNow += 300;
    fhReg['audioplayer.PlayProgress']('fh_song', 20.3);
    fhLine2.classList.remove('current', 'md3e-active');
    fhLine1.classList.add('current');
    fhObsCb([{ type: 'attributes', target: fhLine1, attributeName: 'class' }]);
    assert.equal(fhUl.classList.contains('md3e-clock-driven'), true, 'Expected live playback to keep md3e-clock-driven');
    assert.equal(fhLine2.classList.contains('md3e-active'), true, 'Expected synchronous repair of line 2 active state while playing');
    assert.equal(fhLine1.classList.contains('current'), false, 'Expected premature NCM .current on line 1 cleared synchronously while playing');

    // 5) Re-activating leaving line 1 before 700ms via seek cancels its pending __md3eResetTimer
    fhLine1.__md3eResetTimer = prevResetTimer || 999;
    fhNow += 100;
    fhReg['audioplayer.Seek']('fh_song', 0, 0, 15.2);
    assert.ok(fhClearedTimers.includes(prevResetTimer || 999), 'Expected re-activation/clear to cancel pending __md3eResetTimer');
    assert.equal(fhLine1.__md3eResetTimer, null, 'Expected __md3eResetTimer nulled after cancellation');
  }

  console.log('[verify] LyricEngine unit tests (YRC + Playing===2 + Nt Bridge + Pause freeze + Tab padding race + Zero teleport + Lead-in & 60fps + ProgressStream & Zero-grey + TrackSwitch + RapidToggle + StaleTail & Recenter + UserOffset + HysteresisScroll + ReactClassResilience + WaapiZeroPaintSweep + ColdStartPausedZeroTwitch + StallAndFlickerGuards + EndOfLineZeroTwitch + AmllTtmlDuetBgRomaji + SeekStaleGuard + DuetBgOverlap + MidLineRehydrateWaapi + SilentBridgeFallback + Ncm3144InnerChildClassResilience + TransformImmuneBoundsAndTrackReset + MinimizeRestoreResync + VinylGlassIsolationTeardown + TransitionHydrateRecomputeFocusGuard + TransitionFlickerHardening): PASS');
}

function unitTestCoverTracker() {
  const code = fs.readFileSync(path.join(SRC, 'core', 'cover-tracker.js'), 'utf8');
  const sandbox = {
    MD3E: {},
    document: { documentElement: {} },
    window: {}
  };
  vm.runInNewContext(code, sandbox);
  const CT = sandbox.MD3E.CoverTracker;
  assert.equal(
    CT.toHighResCoverUrl('https://p1.music.126.net/abc.jpg?param=60y60'),
    'https://p1.music.126.net/abc.jpg?param=800y800'
  );
  assert.equal(
    CT.toHighResCoverUrl('https://p1.music.126.net/abc.jpg?imageView=1&thumbnail=64y64'),
    'https://p1.music.126.net/abc.jpg?imageView=1&thumbnail=800y800'
  );
  assert.equal(
    CT.toHighResCoverUrl('orpheus://cache/?https://p1.music.126.net/a.jpg?imageView&thumbnail=48y48'),
    'https://p1.music.126.net/a.jpg?imageView&thumbnail=800y800'
  );
  assert.equal(
    CT.toHighResCoverUrl('https://p1.music.126.net/a.jpg'),
    'https://p1.music.126.net/a.jpg?param=800y800'
  );
  assert.equal(
    CT.toHighResCoverUrl('data:image/png;base64,AAA'),
    'data:image/png;base64,AAA'
  );

  // Simulate track-change cover update even while img.complete is false
  let currentCover = 'https://p1.music.126.net/song1.jpg?param=60y60';
  let changes = [];
  const mockImg = {
    get src() { return currentCover; },
    complete: false,
    naturalWidth: 0,
    addEventListener: () => {},
    getBoundingClientRect: () => ({ width: 41.25, height: 41.25 })
  };
  const mockFooter = { querySelector: () => null };
  const trackSandbox = {
    MD3E: {
      ColorEngine: { extractDominantColorFromImage: () => [120, 90, 220] }
    },
    document: {
      documentElement: { getAttribute: () => '' },
      body: { classList: { contains: () => false, toggle: () => {} } },
      getElementById: () => null,
      querySelector: (sel) => (sel.indexOf('footer') !== -1 ? mockFooter : null),
      querySelectorAll: (sel) => (sel === '#page_pc_mini_bar img' ? [mockImg] : [])
    },
    window: {},
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    setTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(code, trackSandbox);
  trackSandbox.MD3E.CoverTracker.start({
    onCoverChange: (payload) => changes.push(payload.highResUrl)
  });
  currentCover = 'https://p1.music.126.net/song2.jpg?param=60y60';
  trackSandbox.MD3E.CoverTracker.scanNow();
  assert.deepEqual(changes, [
    'https://p1.music.126.net/song1.jpg?param=800y800',
    'https://p1.music.126.net/song2.jpg?param=800y800'
  ]);
  console.log('[verify] CoverTracker unit tests (high-res URL upgrade + track switch): PASS');
}

function unitTestI18n() {
  const cfgCode = fs.readFileSync(path.join(SRC, 'core', 'config.js'), 'utf8');
  const i18nCode = fs.readFileSync(path.join(SRC, 'core', 'i18n.js'), 'utf8');
  const storage = {};
  const sandbox = {
    MD3E: {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); }
    }
  };
  vm.runInNewContext(cfgCode, sandbox);
  vm.runInNewContext(i18nCode, sandbox);
  const { Config, I18n } = sandbox.MD3E;

  assert.deepEqual(Array.from(I18n.LOCALES, (l) => l.id), ['zh-TW', 'zh-CN', 'en']);
  assert.equal(I18n.getLocale(), 'zh-TW');

  const baseKeys = Array.from(Object.keys(I18n.DICT['zh-TW'])).sort();
  assert.ok(baseKeys.length >= 90, 'Expected full translation dictionary');
  for (const loc of ['zh-CN', 'en']) {
    const locKeys = Array.from(Object.keys(I18n.DICT[loc])).sort();
    assert.deepEqual(locKeys, baseKeys, `Key parity mismatch for locale ${loc}`);
    for (const k of baseKeys) {
      assert.ok(typeof I18n.DICT[loc][k] === 'string' && I18n.DICT[loc][k].length > 0, `Empty translation ${loc}.${k}`);
    }
  }

  Config.set({ language: 'zh-CN' });
  assert.equal(I18n.getLocale(), 'zh-CN');
  assert.equal(I18n.t('qc.openBtn'), '打开控制中心');
  assert.equal(I18n.t('toast.resetSection', { name: '背景来源' }), '已重置“背景来源”设置');

  Config.set({ language: 'en' });
  assert.equal(I18n.getLocale(), 'en');
  assert.equal(I18n.t('qc.openBtn'), 'Open Control Center');
  assert.equal(I18n.t('bg.previewStatusImage', { blur: 14, scrim: 46 }), 'Blur 14px · Scrim 46%');

  // Config.reset() must preserve user language
  Config.set({ bgBlur: 32, language: 'en' });
  Config.reset();
  assert.equal(Config.get().bgBlur, Config.DEFAULT_CONFIG.bgBlur);
  assert.equal(Config.get().language, 'en');
  console.log('[verify] I18n + Config language preservation unit tests: PASS');
}

function unitTestDualKawaseFluid() {
  const code = fs.readFileSync(path.join(SRC, 'core', 'bg-manager.js'), 'utf8');
  let capturedCtxOpts = null;
  const allocatedFboSizes = [];
  const drawCalls = [];
  let currentBoundFbo = null;
  let currentViewport = null;
  let vaoCreated = false;
  let lastUniformColors = {};
  let lastUniformFloats = {};

  let nextId = 1;
  const mockGl2 = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1,
    RGBA: 0x1908,
    RGBA8: 0x8058,
    UNSIGNED_BYTE: 0x1401,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    TEXTURE0: 0x84c0,
    TRIANGLES: 0x0004,
    createShader: (t) => ({ id: nextId++, t }),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    deleteShader: () => {},
    createProgram: () => ({ id: nextId++ }),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    deleteProgram: () => { mockGl2._deletedPrograms++; },
    createVertexArray: () => { vaoCreated = true; return { id: nextId++ }; },
    deleteVertexArray: () => { mockGl2._deletedVaos++; },
    deleteFramebuffer: () => { mockGl2._deletedFbos++; },
    deleteTexture: () => { mockGl2._deletedTex++; },
    _deletedPrograms: 0,
    _deletedVaos: 0,
    _deletedFbos: 0,
    _deletedTex: 0,
    _loseCalls: 0,
    getExtension: (name) => (name === 'WEBGL_lose_context' ? { loseContext: () => { mockGl2._loseCalls++; } } : null),
    bindVertexArray: () => {},
    getUniformLocation: (prog, name) => ({ prog, name }),
    createTexture: () => ({ id: nextId++, size: 0 }),
    bindTexture: (target, tex) => { mockGl2._boundTex = tex; },
    texParameteri: () => {},
    texImage2D: (target, level, ifmt, w, h) => {
      if (typeof w === 'number' && typeof h === 'number' && mockGl2._boundTex && w === h) {
        mockGl2._boundTex.size = w;
      }
    },
    createFramebuffer: () => ({ id: nextId++, texSize: 0 }),
    bindFramebuffer: (t, fbo) => { currentBoundFbo = fbo; },
    framebufferTexture2D: (t, att, tt, tex) => {
      if (currentBoundFbo && tex) {
        currentBoundFbo.texSize = tex.size;
        allocatedFboSizes.push(tex.size);
      }
    },
    checkFramebufferStatus: () => 0x8cd5,
    useProgram: () => {},
    activeTexture: () => {},
    uniform1i: () => {},
    uniform1f: (loc, val) => {
      if (loc && loc.name) lastUniformFloats[loc.name] = val;
    },
    uniform2f: () => {},
    uniform3f: (loc, x, y, z) => {
      if (loc && loc.name) lastUniformColors[loc.name] = [x, y, z];
    },
    viewport: (x, y, w, h) => { currentViewport = w + 'x' + h; },
    drawArrays: (mode, first, count) => {
      drawCalls.push({
        mode,
        first,
        count,
        fboSize: currentBoundFbo ? currentBoundFbo.texSize : null,
        viewport: currentViewport
      });
    }
  };

  const sandbox = {
    MD3E: { Config: { peek: () => ({}) } },
    performance: { now: () => 1000 },
    Float32Array,
    document: {
      body: { classList: { contains: () => false, toggle: () => {} } }
    },
    window: { devicePixelRatio: 2.0 }
  };
  vm.runInNewContext(code, sandbox);
  const factory = sandbox.MD3E.BgManager._createDualKawaseEngine;
  const srgbToOklab = sandbox.MD3E.BgManager._srgbToOklab;
  assert.equal(typeof factory, 'function', 'Expected _createDualKawaseEngine export');
  assert.equal(typeof srgbToOklab, 'function', 'Expected _srgbToOklab export');

  // Verify Oklab perceptual conversion sanity (white -> L≈1, green a<0)
  const whiteLab = srgbToOklab([255, 255, 255]);
  assert.ok(Math.abs(whiteLab[0] - 1.0) < 0.01 && Math.abs(whiteLab[1]) < 0.01 && Math.abs(whiteLab[2]) < 0.01, 'Expected white sRGB -> Oklab [1, 0, 0]');
  const greenLab = srgbToOklab([0, 220, 80]);
  assert.ok(greenLab[1] < -0.1, 'Expected vibrant green -> negative Oklab a*');

  // 1. Null WebGL2 context cleanly returns null (triggers 2D fallback)
  assert.equal(factory({ width: 0, height: 0, getContext: () => null }), null, 'Expected null WebGL2 context to return null cleanly');

  // 2. Active WebGL2 context locks 640x360 (ignoring DPR=2), binds VAO, allocates 128/64/32 POT FBOs
  const canvas = {
    width: 0,
    height: 0,
    addEventListener: () => {},
    getContext: (type, opts) => {
      if (type === 'webgl2') {
        capturedCtxOpts = opts;
        return mockGl2;
      }
      return null;
    }
  };
  const engine = factory(canvas);
  assert.ok(engine && engine.isReady(), 'Expected WebGL2 Oklab MD3E Aurora engine to initialize');
  assert.equal(canvas.width, 640);
  assert.equal(canvas.height, 360);
  assert.equal(vaoCreated, true, 'Expected gl_VertexID empty VAO setup');
  assert.deepEqual(Object.assign({}, capturedCtxOpts), {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power'
  }, 'Expected low-power minimal WebGL 2 context flags');
  assert.deepEqual(Array.from(allocatedFboSizes), [128, 64, 32], 'Expected 3-level POT FBO pyramid [128, 64, 32]');

  // 3. First setPalette seeds without morphing; second setPalette triggers zero-alloc Oklab morphing
  const palA = { mode: 'dark', surfaceLowest: [10, 12, 24], primary: [150, 120, 255], tertiary: [240, 120, 200], secondary: [90, 180, 255] };
  const palB = { mode: 'dark', surfaceLowest: [22, 10, 14], primary: [255, 110, 130], tertiary: [255, 195, 100], secondary: [220, 90, 160] };
  assert.equal(engine.setPalette(palA, false), true);
  assert.equal(engine.isMorphing(), false, 'First seed must snap immediately');
  assert.equal(engine.setPalette(palB, false), true);
  assert.equal(engine.isMorphing(), true, 'Track palette change must start smooth Oklab morph');

  // 4. Each render() executes exact 6 draws: 128(aurora) -> 64(down) -> 32(down) -> 64(up) -> 128(up) -> 640x360(final IGN)
  drawCalls.length = 0;
  lastUniformColors = {};
  const stillMorphing = engine.render(1.0, 0.04, { brightness: 1.0, scrimAlpha: 0.25 });
  assert.equal(stillMorphing, true);
  assert.equal(drawCalls.length, 6, 'Expected exact 6-draw Oklab Aurora + 4-stage Dual Kawase + Final Pass pipeline');
  assert.deepEqual(
    drawCalls.map((d) => (d.fboSize === null ? 'screen:' + d.viewport : 'fbo:' + d.fboSize)),
    ['fbo:128', 'fbo:64', 'fbo:32', 'fbo:64', 'fbo:128', 'screen:640x360'],
    'Expected 128 -> 64 -> 32 -> 64 -> 128 -> 640x360(screen) pass sequence'
  );
  assert.ok(drawCalls.every((d) => d.count === 3 && d.first === 0), 'Expected single gl_VertexID fullscreen triangle (3 vertices) on every pass');
  assert.ok(Array.isArray(lastUniformColors.uColor1) && lastUniformColors.uColor1[0] > 0, 'Expected Oklab uniforms pushed to Pass 0');

  // Exponential smoothing converges currLab -> targetLab and settles isMorphing() = false
  for (let s = 0; s < 60; s++) {
    engine.render(1.0 + s * 0.04, 0.04, { brightness: 1.0, scrimAlpha: 0.25 });
  }
  assert.equal(engine.isMorphing(), false, 'Expected Oklab color morph to converge cleanly to target');

  // 5. Cover-Mesh mode: 1st setCoverImage snaps; 2nd starts smooth GPU crossfade; 6-pass + uContrast/scrim uniforms
  const mockImg1 = { complete: true, naturalWidth: 200, naturalHeight: 200, src: 'cover1.jpg' };
  const mockImg2 = { complete: true, naturalWidth: 200, naturalHeight: 200, src: 'cover2.jpg' };
  assert.equal(engine.setCoverImage(mockImg1, false), true);
  assert.equal(engine.hasCover(), true, 'Expected first cover upload to mark hasCover() === true');
  assert.equal(engine.isCrossfading(), false, 'Expected first cover upload to snap with zero crossfade');
  assert.equal(engine.setCoverImage(mockImg2, false), true);
  assert.equal(engine.isCrossfading(), true, 'Expected second cover upload to start GPU cover crossfade');

  drawCalls.length = 0;
  lastUniformFloats = {};
  const stillCrossfading = engine.render(2.0, 0.04, {
    mode: 'cover-mesh',
    blurOffset: 1.85,
    audioPulse: 0.72,
    brightness: 0.88,
    contrast: 1.25,
    contrastPivot: 0.36,
    saturate: 1.62,
    scrimInner: 0.11,
    scrimOuter: 0.35
  });
  assert.equal(stillCrossfading, true);
  assert.equal(drawCalls.length, 6, 'Expected cover-mesh mode to run exact 6 draws on [128, 64, 32] -> 640x360');
  assert.deepEqual(
    drawCalls.map((d) => (d.fboSize === null ? 'screen:' + d.viewport : 'fbo:' + d.fboSize)),
    ['fbo:128', 'fbo:64', 'fbo:32', 'fbo:64', 'fbo:128', 'screen:640x360']
  );
  assert.ok(Math.abs(lastUniformFloats.uAudioPulse - 0.72) < 0.001, 'Expected uAudioPulse uniform forwarded to Pass 0');
  assert.ok(Math.abs(lastUniformFloats.uContrast - 1.25) < 0.001, 'Expected uContrast uniform forwarded to Final Pass');
  assert.ok(Math.abs(lastUniformFloats.uScrimInner - 0.11) < 0.001, 'Expected uScrimInner uniform forwarded to Final Pass');
  assert.ok(Math.abs(lastUniformFloats.uScrimOuter - 0.35) < 0.001, 'Expected uScrimOuter uniform forwarded to Final Pass');
  sandbox.MD3E.BgManager.pulseAudioImpulse(0.8);
  assert.equal(typeof sandbox.MD3E.BgManager.getAudioReactiveMode, 'function');
  assert.equal(typeof sandbox.MD3E.BgManager.syncAudioReactive, 'function');

  for (let c = 0; c < 28; c++) {
    engine.render(2.1 + c * 0.04, 0.04, { mode: 'cover-mesh', brightness: 0.88, contrast: 1.0, scrimInner: 0.1, scrimOuter: 0.3 });
  }
  assert.equal(engine.isCrossfading(), false, 'Expected cover crossfade to converge cleanly to target');

  engine.destroy();
  assert.equal(engine.isReady(), false, 'Expected destroy() to mark WebGL engine inactive');
  assert.equal(mockGl2._deletedFbos, 3, 'Expected destroy() to delete all 3 Dual-Kawase FBOs');
  assert.equal(mockGl2._deletedTex, 5, 'Expected destroy() to delete 3 FBO textures + 2 cover textures');
  assert.equal(mockGl2._deletedPrograms, 5, 'Expected destroy() to delete all 5 GLSL programs');
  assert.equal(mockGl2._loseCalls, 1, 'Expected destroy() to release context via WEBGL_lose_context');

  console.log('[verify] DualKawaseFluid unit tests (WebGL2 Oklab Aurora + Cover-Mesh + gl_VertexID 6-pass 128/64/32 + zero-alloc morph + uContrast + destroy + 640x360 IGN): PASS');
}

async function unitTestMotionPlaybarSpecialBg() {
  const code = fs.readFileSync(path.join(SRC, 'core', 'motion-engine.js'), 'utf8');
  const docListeners = {};
  const cfgSubCallbacks = [];
  let closeClicks = 0;
  let parentCloseClicks = 0;
  let openClicks = 0;
  let prepareOpenCalls = 0;
  let onVinylOpeningCalls = 0;
  let onVinylClosingCalls = 0;
  let scanNowCalls = 0;
  let flushPendingBgCalls = 0;
  let pageState = 'opened';
  let displayMode = 'creative_special';
  let resourceId = 'res_monet';
  let savedKind = 'special-bg';
  const curCfg = {
    vinylGlass: true,
    appleMusicPlayer: true,
    perfBoost: true,
    motionIntensity: 'expressive',
    glare: false,
    playerCustomBg: true,
    playerBgMode: 'cover-mesh'
  };

  let mockNow = 10000;
  let nextTimerId = 1;
  const mockTimers = new Map();
  const rafQueue = [];
  const storeSubCallbacks = [];
  let currentTrackId = 'trk_monet';
  const MockDate = class extends Date {
    static now() { return mockNow; }
  };
  const advanceMockClock = (ms) => {
    mockNow += ms;
    let safety = 0;
    while (safety++ < 64) {
      let ran = false;
      for (const [id, entry] of Array.from(mockTimers.entries())) {
        if (entry.runAt <= mockNow) {
          mockTimers.delete(id);
          entry.fn();
          ran = true;
        }
      }
      if (!ran) break;
    }
  };
  const flushRafTicks = (count = 1, stepMs = 16) => {
    for (let i = 0; i < count; i++) {
      mockNow += stepMs;
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const cb of batch) cb(mockNow);
    }
  };

  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (x, force) => {
        const next = force === undefined ? !set.has(x) : Boolean(force);
        if (next) set.add(x); else set.delete(x);
        return next;
      },
      contains: (x) => set.has(x)
    };
  };

  const parentCloseEl = {
    click: () => {
      parentCloseClicks++;
    }
  };
  const closeBtnEl = {
    click: () => {
      closeClicks++;
      pageState = 'closed';
    }
  };
  const coverTriggerEl = {
    click: () => {
      openClicks++;
      pageState = 'opened';
    }
  };
  const hiddenParent = {
    __mockStyle: { display: 'block', visibility: 'visible', opacity: '0', transform: 'none', position: 'relative' },
    parentElement: null
  };
  const ghostAvatarImg = {
    tagName: 'IMG',
    width: 48,
    height: 48,
    naturalWidth: 48,
    naturalHeight: 48,
    complete: true,
    parentElement: hiddenParent,
    __mockStyle: { display: 'block', visibility: 'visible', opacity: '1', transform: 'none', backgroundImage: 'none' },
    classList: makeClassList(),
    closest: () => null,
    getBoundingClientRect: () => ({ left: 260, top: 200, width: 48, height: 48, right: 308, bottom: 248 })
  };
  const coverBgHostEl = {
    tagName: 'DIV',
    className: 'CoverBackgroundContainer_demo',
    classList: makeClassList(['CoverBackgroundContainer_demo']),
    __mockStyle: { display: 'block', visibility: 'visible', opacity: '1', transform: 'none', backgroundImage: 'none', backgroundColor: 'rgba(0, 0, 0, 0)' },
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 })
  };
  const liveMonetCanvas = {
    tagName: 'CANVAS',
    id: '',
    className: 'monet-bg-canvas',
    classList: makeClassList(['monet-bg-canvas']),
    width: 1280,
    height: 720,
    __pixelMode: 'artwork',
    parentElement: coverBgHostEl,
    __mockStyle: { display: 'block', visibility: 'visible', opacity: '1', transform: 'none', backgroundImage: 'none' },
    closest: (sel) => (sel && sel.indexOf('CoverBackgroundContainer_') !== -1 ? coverBgHostEl : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 })
  };
  const largeFallbackImg = {
    tagName: 'IMG',
    id: '',
    className: 'bg-fallback-img',
    classList: makeClassList(['bg-fallback-img']),
    width: 1280,
    height: 720,
    naturalWidth: 1280,
    naturalHeight: 720,
    complete: true,
    __pixelMode: 'artwork',
    parentElement: coverBgHostEl,
    __mockStyle: { display: 'block', visibility: 'visible', opacity: '1', transform: 'none', backgroundImage: 'none' },
    closest: (sel) => (sel && sel.indexOf('CoverBackgroundContainer_') !== -1 ? coverBgHostEl : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 })
  };
  let vinylStageFreezeEl = null;
  let mockVinylTopOverride = null;
  const keepAliveAnims = [];
  const vinylEl = {
    isConnected: true,
    firstChild: coverBgHostEl,
    classList: makeClassList(['VinylPageContainer_demo']),
    __mockStyle: {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      transform: 'none',
      backgroundColor: 'rgb(30, 74, 103)',
      transitionProperty: 'opacity, transform',
      transitionDuration: '0.2s, 0.32s',
      transitionTimingFunction: 'linear, cubic-bezier(0.4, 0, 0.2, 1)'
    },
    getBoundingClientRect: () => ({
      left: 0,
      top: mockVinylTopOverride !== null ? mockVinylTopOverride : (pageState === 'opened' ? 0 : 720),
      width: 1280,
      height: 720,
      right: 1280,
      bottom: 720
    }),
    animate: (keyframes, opts) => {
      const anim = {
        keyframes,
        opts,
        cancelled: false,
        onfinish: null,
        cancel: () => { anim.cancelled = true; }
      };
      keepAliveAnims.push(anim);
      return anim;
    },
    querySelector: (sel) => {
      if (sel.indexOf('CoverPageContainer_') !== -1) return displayMode === 'creative_special' ? {} : null;
      if (sel.indexOf('CoverBackgroundContainer_') !== -1) return coverBgHostEl;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '*') return [coverBgHostEl, liveMonetCanvas, largeFallbackImg, ghostAvatarImg];
      if (sel === 'canvas, video, img') return [liveMonetCanvas, largeFallbackImg];
      return [];
    },
    closest: () => null,
    addEventListener: () => {},
    insertBefore: (el) => {
      el.parentNode = vinylEl;
      el.isConnected = true;
      vinylStageFreezeEl = el;
    },
    appendChild: (el) => {
      el.parentNode = vinylEl;
      el.isConnected = true;
      vinylStageFreezeEl = el;
    },
    removeChild: (el) => {
      el.parentNode = null;
      el.isConnected = false;
      if (vinylStageFreezeEl === el) vinylStageFreezeEl = null;
    }
  };
  coverBgHostEl.parentElement = vinylEl;
  hiddenParent.parentElement = vinylEl;
  const footerEl = {
    isConnected: true,
    classList: makeClassList(),
    querySelector: (sel) => (sel.indexOf('miniVinylWrapper') !== -1 || sel.indexOf('tid_btn_pc_minibar_vinyl') !== -1 ? coverTriggerEl : null),
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 640, width: 1280, height: 80 }),
    addEventListener: () => {}
  };
  const barTarget = {
    closest: (sel) => {
      if (sel === 'footer') return footerEl;
      return null;
    }
  };

  let vinylNullQuery = false;
  let effectNullState = false;
  const store = {
    subscribe: (cb) => {
      storeSubCallbacks.push(cb);
      return () => {};
    },
    dispatch: () => {},
    getState: () => ({
      'page:vinylPage': { pageState },
      'page:vinylEffect': effectNullState ? null : { displayMode, currentResourceId: resourceId },
      playing: { curTrack: { id: currentTrackId } }
    })
  };
  const notifyStoreState = (nextState, nextTrackId, nextDm, nextRid) => {
    pageState = nextState;
    if (nextTrackId) currentTrackId = nextTrackId;
    if (nextDm !== undefined) displayMode = nextDm;
    if (nextRid !== undefined) resourceId = nextRid;
    for (const cb of storeSubCallbacks) cb();
  };
  footerEl.__reactFiber$test = { memoizedProps: { store }, return: { memoizedProps: { store } } };

  const snapCtxDrawCalls = [];
  const glCalls = [];
  function createMock2DCanvas() {
    let drawnMedia = null;
    return {
      className: '',
      classList: makeClassList(),
      style: {},
      getAttribute: () => null,
      getContext: () => ({
        scale: () => {},
        drawImage: (media) => {
          snapCtxDrawCalls.push(media);
          drawnMedia = media;
        },
        getImageData: (x, y, w, h) => {
          const mode = (drawnMedia && drawnMedia.__pixelMode) || (drawnMedia && drawnMedia.__mockMode) || 'empty';
          const len = Math.max(1, (w || 1) * (h || 1));
          const data = new Uint8ClampedArray(len * 4);
          for (let i = 0; i < len; i++) {
            const off = i * 4;
            if (mode === 'teal') {
              // Flat #1e4a67 teal clear frame: variance === 0, avgLuma === 69
              data[off] = 30;
              data[off + 1] = 74;
              data[off + 2] = 103;
              data[off + 3] = 255;
            } else if (mode === 'artwork') {
              const isWarm = (w > 1) ? (i % 2 === 0) : (x > 500);
              data[off] = isWarm ? 230 : 45;
              data[off + 1] = isWarm ? 165 : 130;
              data[off + 2] = isWarm ? 120 : 175;
              data[off + 3] = 255;
            }
          }
          return { data };
        },
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        closePath: () => {},
        clip: () => {},
        arc: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        fillRect: () => {},
        clearRect: () => {}
      }),
      appendChild: () => {}
    };
  }
  function MockHTMLCanvasElement() {}
  MockHTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
      const counters = { clear: 0, draw: 0 };
      glCalls.push({ id: this.id || '', type, attrs: attrs ? Object.assign({}, attrs) : null, counters });
      return {
        __counters: counters,
        clear: () => { counters.clear++; },
        drawArrays: () => { counters.draw++; },
        drawElements: () => { counters.draw++; },
        blitFramebuffer: () => { counters.draw++; }
      };
    }
    return createMock2DCanvas().getContext('2d');
  };

  const rootVars = {};
  const htmlClassList = makeClassList(['vinyl-mode', 'vinyl-mainpage-hidden']);
  const bodyClassList = makeClassList(['md3e-glass-theme', 'md3e-vinyl-glass', 'md3e-vinyl-open', 'vinyl-mode', 'vinyl-mainpage-hidden']);
  const sandbox = {
    HTMLCanvasElement: MockHTMLCanvasElement,
    MD3E: {
      Config: {
        get: () => curCfg,
        set: (patch) => {
          Object.assign(curCfg, patch);
          for (const cb of cfgSubCallbacks) cb(curCfg);
        },
        subscribe: (cb) => {
          cfgSubCallbacks.push(cb);
          return () => {};
        }
      },
      I18n: { t: (k) => k },
      CoverTracker: { getState: () => ({ highResCover: 'https://p1.music.126.net/a.jpg', coverSrc: 'https://p1.music.126.net/a.jpg' }) },
      LyricEngine: {
        prepareForVinylOpen: () => { prepareOpenCalls++; },
        onVinylOpening: () => { onVinylOpeningCalls++; },
        onVinylClosing: () => { onVinylClosingCalls++; },
        scanNow: () => { scanNowCalls++; }
      },
      BgManager: {
        syncPlayerStageBackground: () => {},
        syncAuroraAnimationState: () => {},
        flushPendingPlayerBg: () => { flushPendingBgCalls++; }
      }
    },
    localStorage: { getItem: () => savedKind, setItem: () => {} },
    navigator: { hardwareConcurrency: 8 },
    document: {
      hidden: false,
      images: [],
      body: { classList: bodyClassList },
      documentElement: { classList: htmlClassList, style: { setProperty: (k, v) => { rootVars[k] = v; } } },
      getElementById: (id) => (id === 'root' ? footerEl : null),
      addEventListener: (evt, fn) => {
        if (!docListeners[evt]) docListeners[evt] = [];
        docListeners[evt].push(fn);
      },
      removeEventListener: () => {},
      createElement: () => {
        const c = createMock2DCanvas();
        c.__mockMode = 'artwork';
        return c;
      },
      querySelector: (sel) => {
        if (sel.indexOf('VinylPageContainer_') !== -1 && sel.indexOf('tid_vinyl_unfold_btn') === -1 && sel.indexOf('.page-footer') === -1 && sel.indexOf('.close') === -1) return vinylNullQuery ? null : vinylEl;
        if (sel.indexOf('tid_vinyl_unfold_btn') !== -1) return closeBtnEl;
        if (sel.indexOf('.page-header .left .close') !== -1) return parentCloseEl;
        if (sel === 'footer') return footerEl;
        return null;
      },
      querySelectorAll: (sel) => (sel === '.md3e-stage-freeze' && vinylStageFreezeEl ? [vinylStageFreezeEl] : [])
    },
    window: {
      innerHeight: 720,
      innerWidth: 1280,
      addEventListener: () => {},
      getComputedStyle: (el) => {
        if (el === vinylEl && bodyClassList.contains('md3e-stage-keepalive-animating')) {
          return {
            display: 'block',
            visibility: 'visible',
            opacity: '1',
            transform: 'none',
            transitionProperty: 'none',
            transitionDuration: '0s',
            transitionTimingFunction: 'ease'
          };
        }
        return (el && el.__mockStyle) ? el.__mockStyle : { display: 'block', visibility: 'visible', opacity: '1', transform: 'none', position: 'relative' };
      },
      getSelection: () => ''
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    Image: function () { this.complete = false; this.naturalWidth = 0; },
    CustomEvent: function (t, init) { this.type = t; this.detail = init && init.detail; },
    Promise,
    Date: MockDate,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    Set,
    Map,
    WeakMap,
    requestAnimationFrame: (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, delay) => {
      const id = nextTimerId++;
      mockTimers.set(id, { fn, runAt: mockNow + (delay || 0) });
      return id;
    },
    clearTimeout: (id) => { mockTimers.delete(id); },
    setInterval: () => 0
  };
  sandbox.window.document = sandbox.document;
  vm.runInNewContext(code, sandbox);
  sandbox.MD3E.MotionEngine.start();

  // Verify MotionEngine does NOT force preserveDrawingBuffer:true, and ONLY hibernates parked Keep-Alive stage canvases
  assert.equal(sandbox.HTMLCanvasElement.prototype.__md3ePreserveHooked, undefined, 'Expected HTMLCanvasElement.prototype.getContext NOT to be preserveBuffer-monkey-patched');
  assert.equal(sandbox.HTMLCanvasElement.prototype.__md3eParkGuarded, true, 'Expected Keep-Alive park guard to wrap HTMLCanvasElement.prototype.getContext');

  const stageAttrs = { alpha: true };
  const stageCanvas = Object.create(sandbox.HTMLCanvasElement.prototype);
  stageCanvas.id = '';
  stageCanvas.isConnected = true;
  stageCanvas.parentNode = vinylEl;
  stageCanvas.closest = (sel) => (sel && sel.indexOf('VinylPageContainer_') !== -1 ? vinylEl : null);
  const stageGl = stageCanvas.getContext('webgl2', stageAttrs);

  const md3eCanvas = Object.create(sandbox.HTMLCanvasElement.prototype);
  md3eCanvas.id = 'md3e-bg-fluid';
  md3eCanvas.isConnected = true;
  md3eCanvas.closest = () => null;
  const md3eGl = md3eCanvas.getContext('webgl2', { alpha: true });

  assert.equal(glCalls[0].attrs.preserveDrawingBuffer, undefined, 'Expected getContext NOT to inject preserveDrawingBuffer: true');
  stageGl.clear();
  stageGl.drawArrays();
  assert.equal(stageGl.__counters.clear, 1);
  assert.equal(stageGl.__counters.draw, 1);

  // Initially under special-bg -> auto-yield active cleanly
  assert.equal(bodyClassList.contains('md3e-player-native-bg-yield'), true);

  // When Redux page:vinylEffect and VinylPageContainer_ are momentarily unavailable, existing effect kind MUST NOT be overwritten
  effectNullState = true;
  vinylNullQuery = true;
  sandbox.MD3E.MotionEngine.syncVinylEffectState();
  assert.equal(bodyClassList.contains('md3e-player-native-bg-yield'), true, 'Expected detectVinylEffectKind NOT to overwrite special-bg while Redux/DOM unready');
  effectNullState = false;
  vinylNullQuery = false;

  // Part 1: Special-bg Keep-Alive collapse & park (ZERO unmount clicks, synchronous WAAPI slide, videos paused cleanly)
  const coverBarTarget = {
    closest: (sel) => {
      if (sel === 'footer') return footerEl;
      if (sel && (sel.indexOf('miniVinylWrapper') !== -1 || sel.indexOf('tid_btn_pc_minibar_vinyl') !== -1)) return coverTriggerEl;
      return null;
    }
  };
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 48, clientY: 680, target: coverBarTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 48, clientY: 680, target: coverBarTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  // Browser always fires a click immediately after mouseup on the same cover element; it MUST NOT re-expand the just-collapsed stage
  let clickStopped = false;
  for (const fn of docListeners.click || []) {
    fn({
      button: 0,
      clientX: 48,
      clientY: 680,
      target: coverBarTarget,
      stopPropagation: () => { clickStopped = true; },
      stopImmediatePropagation: () => { clickStopped = true; },
      preventDefault: () => {}
    });
  }
  assert.equal(clickStopped, true, 'Expected trailing click after cover mouseup collapse to be intercepted');
  assert.equal(closeClicks, 0, 'Expected special-bg collapse to use Keep-Alive slide-down instead of native close/unmount');
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), true, 'Expected trailing click NOT to immediately re-expand Keep-Alive stage');
  assert.equal(bodyClassList.contains('vinyl-mode'), false, 'Expected Keep-Alive collapse to temporarily restore playbar main-page mode');
  assert.equal(htmlClassList.contains('vinyl-mainpage-hidden'), false, 'Expected Keep-Alive collapse to restore main shell visibility');
  assert.equal(keepAliveAnims.length, 1, 'Expected Keep-Alive collapse to drive GPU WAAPI slide animation');
  assert.equal(keepAliveAnims[0].keyframes[0].transform, 'translate3d(0, 0px, 0)');
  assert.equal(keepAliveAnims[0].keyframes[1].transform, 'translate3d(0, 100%, 0)');
  assert.equal(keepAliveAnims[0].opts.duration, 320);
  assert.equal(keepAliveAnims[0].opts.easing, 'cubic-bezier(0.4, 0, 0.2, 1)');
  assert.equal(rootVars['--md3e-vinyl-motion-dur'], '320ms');
  assert.equal(rootVars['--md3e-vinyl-motion-ease'], 'cubic-bezier(0.4, 0, 0.2, 1)');

  advanceMockClock(370);
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-parked'), true, 'Expected Keep-Alive stage parked after 320ms native-matched slide-down');

  stageGl.clear();
  stageGl.drawArrays();
  md3eGl.drawArrays();
  assert.equal(stageGl.__counters.clear, 1, 'Expected parked Keep-Alive stage WebGL clear() to be skipped');
  assert.equal(stageGl.__counters.draw, 1, 'Expected parked Keep-Alive stage WebGL drawArrays() to be skipped');
  assert.equal(md3eGl.__counters.draw, 1, 'Expected MD3E own WebGL canvas NOT to be affected by park guard');

  // Expand Keep-Alive stage back from footer click (ZERO reload/remount, synchronous WAAPI slide-up matching native curve)
  const prevPrepareCalls = prepareOpenCalls;
  const prevOpeningCalls = onVinylOpeningCalls;
  const prevScanCalls = scanNowCalls;
  const prevFlushCalls = flushPendingBgCalls;
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(openClicks, 0, 'Expected special-bg expand from Keep-Alive NOT to trigger NCM native reload');
  assert.equal(prepareOpenCalls, prevPrepareCalls, 'Expected Keep-Alive expand NOT to run synchronous prepareForVinylOpen before WAAPI start');
  assert.equal(keepAliveAnims.length, 2, 'Expected Keep-Alive expand to start synchronous GPU WAAPI slide-up');
  assert.equal(keepAliveAnims[1].keyframes[0].transform, 'translate3d(0, 100%, 0)');
  assert.equal(keepAliveAnims[1].keyframes[1].transform, 'translate3d(0, 0, 0)');
  assert.equal(keepAliveAnims[1].opts.duration, 320);
  assert.equal(keepAliveAnims[1].opts.easing, 'cubic-bezier(0.4, 0, 0.2, 1)');
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), false);
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-parked'), false);
  assert.equal(bodyClassList.contains('md3e-vinyl-open'), true);
  assert.equal(bodyClassList.contains('vinyl-mode'), false, 'Expected vinyl-mode deferred until expand finishes so nav bar & shell do not hitch mid-slide');
  assert.equal(htmlClassList.contains('vinyl-mainpage-hidden'), false, 'Expected main shell to stay visible behind rising stage during WAAPI expand');

  flushRafTicks(1);
  assert.equal(onVinylOpeningCalls, prevOpeningCalls + 1, 'Expected Keep-Alive expand post-commit rAF to sync active lyric line via onVinylOpening');
  assert.equal(scanNowCalls, prevScanCalls, 'Expected Keep-Alive expand NOT to re-run redundant scanNow');
  assert.equal(flushPendingBgCalls, prevFlushCalls + 1, 'Expected Keep-Alive expand to flush pending player bg updates');
  advanceMockClock(370);
  assert.equal(bodyClassList.contains('vinyl-mode'), true, 'Expected vinyl-mode restored once Keep-Alive expand finishes');
  assert.equal(htmlClassList.contains('vinyl-mainpage-hidden'), true, 'Expected vinyl-mainpage-hidden restored once Keep-Alive expand finishes');

  stageGl.drawArrays();
  assert.equal(stageGl.__counters.draw, 2, 'Expected expanded stage WebGL drawArrays() to resume immediately');

  // Mid-flight reversal: start collapse, reverse to expand at y=360 -> scaled 160ms duration
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(keepAliveAnims.length, 3);
  advanceMockClock(160);
  mockVinylTopOverride = 360;
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(keepAliveAnims.length, 4);
  assert.equal(keepAliveAnims[3].keyframes[0].transform, 'translate3d(0, 360px, 0)');
  assert.equal(keepAliveAnims[3].opts.duration, 160);
  assert.equal(keepAliveAnims[3].opts.easing, 'cubic-bezier(0.4, 0, 0.2, 1)');
  mockVinylTopOverride = null;
  flushRafTicks(1);
  advanceMockClock(220);
  assert.equal(bodyClassList.contains('vinyl-mode'), true);

  // Rapid triple reversal (collapse -> mid-flight expand -> mid-flight collapse BEFORE finish -> expand to finish)
  // MUST NOT overwrite keepAliveSaved* with false
  const closingBeforeRapid = onVinylClosingCalls;
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(onVinylClosingCalls, closingBeforeRapid + 1, 'Expected Keep-Alive collapse to notify LyricEngine.onVinylClosing');
  advanceMockClock(160);
  mockVinylTopOverride = 360;
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  // Reverse back to collapse BEFORE expand finishes (vinyl-mode is not restored yet)
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  advanceMockClock(160);
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  mockVinylTopOverride = null;
  flushRafTicks(1);
  advanceMockClock(260);
  assert.equal(bodyClassList.contains('vinyl-mode'), true, 'Expected rapid triple reversal NOT to lose saved vinyl-mode');
  assert.equal(htmlClassList.contains('vinyl-mainpage-hidden'), true, 'Expected rapid triple reversal NOT to lose saved vinyl-mainpage-hidden');

  // Forced Redux closing -> closed exits Keep-Alive cleanly
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), true);
  notifyStoreState('closed');
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), false, 'Expected Redux closed transition to exit Keep-Alive cleanly');

  // Part 2: Classic-vinyl with playerCustomBg: false (Theme Native mode) ALSO uses Keep-Alive (zero unmount/reload)
  savedKind = 'classic-vinyl';
  advanceMockClock(1000);
  sandbox.MD3E.Config.set({ playerCustomBg: false });
  notifyStoreState('opened', 'trk_monet', 'classic', 'classic');
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(closeClicks, 0, 'Expected playerCustomBg:false native mode to ALSO use Keep-Alive without unmounting');
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), true);
  notifyStoreState('closed');

  // Part 3: Classic-vinyl with playerCustomBg: true (MD3E custom bg) uses priority native close/open lookup
  advanceMockClock(1000);
  sandbox.MD3E.Config.set({ playerCustomBg: true, playerBgMode: 'cover-mesh' });
  notifyStoreState('opened', 'trk_monet', 'classic', 'classic');
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(closeClicks, 1, 'Expected custom-bg classic playbar mouseup when opened to click tid_vinyl_unfold_btn');
  assert.equal(parentCloseClicks, 0, 'Expected priority lookup NOT to click outer .close div before tid_vinyl_unfold_btn');
  notifyStoreState('closed');

  // Changing back to special-bg + cover-mesh MUST auto-yield safely with no leaked classes
  savedKind = 'special-bg';
  advanceMockClock(1000);
  notifyStoreState('opened', 'trk_other', 'creative_special', 'res_monet');
  sandbox.MD3E.Config.set({ playerCustomBg: true, playerBgMode: 'cover-mesh' });
  mockTimers.clear();
  assert.equal(bodyClassList.contains('md3e-player-native-bg-yield'), true, 'Expected special-bg theme to always auto-yield safely even when cover-mesh is selected');
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), false, 'Expected no leaked md3e-stage-keepalive-hidden class');

  // Window minimize (document.hidden = true, innerHeight = 0) must NOT falsely clear md3e-vinyl-open or fire onVinylClosing
  const closingBeforeMin = onVinylClosingCalls;
  const origInnerHeight = sandbox.window.innerHeight;
  sandbox.document.hidden = true;
  sandbox.window.innerHeight = 0;
  assert.equal(sandbox.MD3E.MotionEngine.detectVinylOpen(), true, 'Expected minimized window with Redux pageState=opened to keep vinyl state open');
  assert.equal(bodyClassList.contains('md3e-vinyl-open'), true, 'Expected minimized window NOT to drop md3e-vinyl-open');
  assert.equal(onVinylClosingCalls, closingBeforeMin, 'Expected minimized window NOT to trigger LyricEngine.onVinylClosing');
  sandbox.document.hidden = false;
  sandbox.window.innerHeight = origInnerHeight;

  // Toggling vinylGlass:false while collapsed in Keep-Alive must exit Keep-Alive and trigger native close
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({ button: 0, clientX: 200, clientY: 680, target: barTarget, stopPropagation: () => {}, stopImmediatePropagation: () => {}, preventDefault: () => {} });
  }
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), true);
  const closeBeforeDisable = closeClicks;
  curCfg.vinylGlass = false;
  sandbox.MD3E.MotionEngine.syncBodyClasses(curCfg);
  assert.equal(bodyClassList.contains('md3e-stage-keepalive-hidden'), false, 'Expected vinylGlass:false while collapsed to exit Keep-Alive');
  assert.equal(closeClicks, closeBeforeDisable + 1, 'Expected vinylGlass:false while collapsed to trigger native close');
  curCfg.vinylGlass = true;
  notifyStoreState('closed');
  sandbox.MD3E.MotionEngine.syncBodyClasses(curCfg);

  // Mousedown starting on the progress slider and releasing <=6px away on non-interactive footer must NOT swallow mouseup or toggle vinyl
  notifyStoreState('opened', 'trk_monet', 'classic', 'classic');
  const sliderTarget = {
    closest: (sel) => {
      if (sel === 'footer') return footerEl;
      if (sel && sel.indexOf('StyledSliderContainer_') !== -1) return {};
      return null;
    }
  };
  let sliderMouseupStopped = false;
  const closeBeforeSlider = closeClicks;
  for (const fn of docListeners.mousedown || []) {
    fn({ button: 0, clientX: 300, clientY: 642, target: sliderTarget });
  }
  for (const fn of docListeners.mouseup || []) {
    fn({
      button: 0,
      clientX: 302,
      clientY: 645,
      target: barTarget,
      stopPropagation: () => { sliderMouseupStopped = true; },
      stopImmediatePropagation: () => { sliderMouseupStopped = true; },
      preventDefault: () => { sliderMouseupStopped = true; }
    });
  }
  assert.equal(sliderMouseupStopped, false, 'Expected mouseup after slider mousedown NOT to be swallowed on footer');
  assert.equal(closeClicks, closeBeforeSlider, 'Expected slider nudge release on footer NOT to toggle vinyl page');
  notifyStoreState('closed');

  console.log('[verify] MotionEngine Keep-Alive takeover, WebGL clean-hook & special-bg yield unit test: PASS');
}

checkChromium91Compat();
checkBundleSyntaxAndZip();
unitTestColorEngine();
unitTestI18n();
unitTestCoverTracker();
unitTestDualKawaseFluid();
unitTestLyricEngine();
await unitTestMotionPlaybarSpecialBg();
unitTestContextMenu();
checkRegressionGuards();
console.log('[verify] All checks passed.');
