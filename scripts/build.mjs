import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const CORE_ORDER = [
  'config.js',
  'i18n.js',
  'color-engine.js',
  'bg-manager.js',
  'cover-tracker.js',
  'motion-engine.js',
  'lyric-engine.js',
  'context-menu.js',
  'studio-ui.js',
  'main.js'
];

// Precompute CRC32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf, { level: 9 });
    const crc = crc32(rawBuf);

    // Local File Header (30 bytes)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);           // version needed
    lfh.writeUInt16LE(0x0800, 6);       // UTF-8 flag
    lfh.writeUInt16LE(8, 8);            // deflate
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compBuf);

    // Central Directory Header (46 bytes)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);           // version made by
    cdh.writeUInt16LE(20, 6);           // version needed
    cdh.writeUInt16LE(0x0800, 8);       // UTF-8 flag
    cdh.writeUInt16LE(8, 10);           // deflate
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function build() {
  fs.mkdirSync(DIST, { recursive: true });

  const manifestRaw = fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  const previewName = manifest.preview || 'preview.jpg';
  const previewBytes = fs.readFileSync(path.join(SRC, previewName));

  // Remove stale alternate preview files in dist/ so Plugin Store syncs cleanly
  for (const stalePreview of ['preview.svg', 'preview.jpg', 'preview.png', 'preview.webp']) {
    if (stalePreview !== previewName) {
      const stalePath = path.join(DIST, stalePreview);
      if (fs.existsSync(stalePath)) fs.rmSync(stalePath);
    }
  }

  // Bundle CSS files in lexical order
  const stylesDir = path.join(SRC, 'styles');
  const cssFiles = fs.readdirSync(stylesDir)
    .filter((f) => f.endsWith('.css'))
    .sort();

  const cssBundle = cssFiles
    .map((f) => `/* --- ${f} --- */\n` + fs.readFileSync(path.join(stylesDir, f), 'utf8'))
    .join('\n\n');

  // Bundle JS modules
  const coreDir = path.join(SRC, 'core');
  const coreParts = CORE_ORDER.map((f) => {
    const filePath = path.join(coreDir, f);
    let code = fs.readFileSync(filePath, 'utf8');
    if (f === 'main.js') {
      code = code
        .replace('__MD3E_CSS_BUNDLE__', JSON.stringify(cssBundle))
        .replace('__MD3E_VERSION__', JSON.stringify(manifest.version));
    }
    return `  // === ${f} ===\n${code}`;
  });

  const bundledJs = [
    '/*!',
    ` * ${manifest.name} v${manifest.version}`,
    ' * BetterNCM Theme Plugin for NetEase CloudMusic v3 (Chromium 91+)',
    ' */',
    '(function () {',
    '  "use strict";',
    '  var MD3E = {};',
    '',
    ...coreParts,
    '})();',
    ''
  ].join('\n');

  fs.writeFileSync(path.join(DIST, 'main.js'), bundledJs, 'utf8');
  fs.writeFileSync(path.join(DIST, 'manifest.json'), manifestRaw, 'utf8');
  fs.writeFileSync(path.join(DIST, previewName), previewBytes);
  fs.writeFileSync(path.join(DIST, '.betterncm-ignore'), '*.plugin\n', 'utf8');

  const pluginZip = createZipBuffer([
    { name: 'manifest.json', data: Buffer.from(manifestRaw, 'utf8') },
    { name: 'main.js', data: Buffer.from(bundledJs, 'utf8') },
    { name: previewName, data: previewBytes }
  ]);

  const pluginOutPath = path.join(DIST, `${manifest.slug}.plugin`);
  fs.writeFileSync(pluginOutPath, pluginZip);

  console.log(`[build] CSS modules: ${cssFiles.length} (${(cssBundle.length / 1024).toFixed(1)} KB)`);
  console.log(`[build] dist/main.js: ${(Buffer.byteLength(bundledJs) / 1024).toFixed(1)} KB`);
  console.log(`[build] dist/${manifest.slug}.plugin: ${(pluginZip.length / 1024).toFixed(1)} KB`);
}

build();
